import { Inject, Injectable, InjectionToken, OnDestroy, WritableSignal, signal } from '@angular/core'
import { createClient, SupabaseClient, Subscription } from '@supabase/supabase-js'
import { environment } from 'src/environments/environment'
import { appUser, result, tree, userProfile } from 'src/app/core/interfaces/interfaces'
import { StoryOverview } from 'src/app/core/interfaces/story-overview'
import { withRetryableRefreshErrors } from './supabase-fetch'

interface StoryOverviewRow {
  id: string
  name: string
  custom_id: string | null
  tracking: boolean | null
  updated_at: string | null
  plays: { count: number }[] | null
  recent: { count: number }[] | null
  last: { created_at: string }[] | null
}

export const SUPABASE_CLIENT = new InjectionToken<SupabaseClient>('Supabase client', {
  providedIn: 'root',
  factory: () => createClient(environment.apiUrl, environment.apiAnonKey, {
    auth: { autoRefreshToken: true, persistSession: true },
    global: { fetch: withRetryableRefreshErrors(environment.apiUrl) },
  }),
})

@Injectable({
  providedIn: 'root',
})
export class DatabaseService implements OnDestroy {
  user: WritableSignal<appUser | null> = signal(null)
  readonly authenticationRequired = signal(false)
  private readonly authSubscription: Subscription

  constructor(@Inject(SUPABASE_CLIENT) public supabase: SupabaseClient) {
    const { data } = this.supabase.auth.onAuthStateChange((event, session) => {
      // Keep this callback synchronous: awaiting auth calls here can deadlock
      // Supabase's session lock. Never clear the editor on session changes.
      if (session) {
        this.authenticationRequired.set(false)
        const current = this.user()
        if (current?.id === session.user.id) {
          this.user.set({ ...session.user, profile: current.profile })
        } else if (current) {
          this.user.set(null)
        }
      } else if (event === 'SIGNED_OUT') {
        this.user.set(null)
        this.authenticationRequired.set(true)
      }
    })
    this.authSubscription = data.subscription
  }

  ngOnDestroy() {
    this.authSubscription.unsubscribe()
  }

  async getUser() {
    try {
      let fetchUser = await this.supabase.auth.getUser()
      if (fetchUser.error?.status === 401) {
        const refreshed = await this.supabase.auth.refreshSession()
        if (refreshed.error || !refreshed.data.session) return false
        fetchUser = await this.supabase.auth.getUser()
      }
      const authUser = fetchUser.data.user
      if (!authUser) return false

      const profileInfo = await this.getUserProfile(authUser.id)
      const { data, error } = await this.supabase.auth.getSession()
      // A profile request must not resurrect a user who signed out or switched
      // accounts while it was in flight. Network errors don't revoke a session.
      if (error || data.session?.user.id !== authUser.id || !profileInfo) return false
      this.user.set({ ...authUser, profile: profileInfo })
      this.authenticationRequired.set(false)

      return this.user()
    } catch {
      return false
    }
  }

  public userPlanIs(plan: string) {
    const user = this.user()
    if (!user) return false

    const nextPaymentDate = new Date(user.profile.next_payment)
    const dateOfNow = new Date(Date.now())

    if (
      user.profile.subscription_status === 'canceled' &&
      nextPaymentDate > dateOfNow
    ) {
      if (user.profile.plan.includes(plan)) return true
    }
    if (user.profile.subscription_status === 'active') {
      if (user.profile.plan.includes(plan)) return true
    }
    return false
  }

  private async getUserProfile(userId: string): Promise<userProfile> {
    if (!environment.production)
      console.log(
        '%cdb call to get the profile of the active user',
        'color: #9999ff'
      )

    const { data, error } = await this.supabase
      .from('profiles')
      .select('subscription_status, plan, user_name, next_payment')
      .eq('id', userId)

    return data?.[0] as userProfile
  }

  async getAllTreesForUser(userId: string) {
    if (!environment.production)
      console.log(
        '%cdb call to get all the stories id and name for the active user',
        'color: #9999ff'
      )

    const { data: stories, error } = await this.supabase
      .from('stories')
      .select('id,name')
      .eq('profile_id', userId)
      .order('created_at', { ascending: false })

    return stories
  }

  /**
   * Every story of the author, newest first, with its plays: all of them, those since
   * `recentSince` and the date of the last one. Counted in the database, not downloaded.
   * Only stories with tracking on record plays, and RLS only lets authors read their own.
   */
  async getStoriesOverview(userId: string, recentSince: Date): Promise<StoryOverview[] | null> {
    const { data, error } = await this.supabase
      .from('stories')
      .select('id, name, custom_id, tracking, updated_at, plays:games(count), recent:games(count), last:games(created_at)')
      .eq('profile_id', userId)
      .gte('recent.created_at', recentSince.toISOString())
      .order('updated_at', { ascending: false })
      .order('created_at', { referencedTable: 'last', ascending: false })
      .limit(1, { referencedTable: 'last' })

    if (error || !data) {
      console.error('Could not load the overview of the stories', error)
      return null
    }

    return (data as unknown as StoryOverviewRow[]).map((row) => ({
      id: row.id,
      name: row.name,
      slug: row.custom_id,
      tracking: !!row.tracking,
      plays: row.plays?.[0]?.count ?? 0,
      recentPlays: row.recent?.[0]?.count ?? 0,
      lastPlayedAt: row.last?.[0]?.created_at ?? null,
      editedAt: row.updated_at ?? null,
    }))
  }

  /**
   * When each play of these stories since `since` happened, newest first, for the dashboard's
   * strip of days. Capped, so an author with very many plays sees the most recent ones.
   */
  async getRecentPlayDates(storyIds: string[], since: Date, cap = 5000): Promise<string[] | null> {
    if (!storyIds.length) return []
    const { data, error } = await this.supabase
      .from('games')
      .select('created_at')
      .in('story', storyIds)
      .gte('created_at', since.toISOString())
      .order('created_at', { ascending: false })
      .limit(cap)

    if (error || !data) {
      console.error('Could not load the recent plays', error)
      return null
    }
    return data.map((row) => row.created_at as string)
  }

  /** Whether the author has a story with more than three nodes; undefined if it could not be read. */
  async hasDevelopedStory(): Promise<boolean | undefined> {
    const userId = this.user()?.id
    if (!userId) return undefined
    const { data, error } = await this.supabase
      .from('stories')
      .select('id')
      .eq('profile_id', userId)
      // Its fourth node, so no story has to be downloaded to count them.
      .not('tree->nodes->3', 'is', null)
      .limit(1)

    if (error || !data) {
      console.error('Could not check the stories of the author', error)
      return undefined
    }
    return data.length > 0
  }

  async getStoryWithID(storyId: string, basicInfo = false) {
    if (!environment.production)
      console.log(
        basicInfo
          ? '%cdb call to get everything about a story with a normal id'
          : '%cdb call to get basic info about a story with a normal id',
        'color: #9999ff'
      )
    const infoToGet = basicInfo ? 'name' : '*'
    // Can't limit to stories of a user because the stories are PUBLIC and can be fetched by everyone to play them
    const { data: stories, error } = await this.supabase
      .from('stories')
      .select(infoToGet)
      .eq('id', storyId)

    if (error || !stories?.[0]) {
      return false
    }
    return stories[0]
  }
  async getNewestStory() {
    // Gets the most recently updated story, and the newest if there are multiple
    if (!environment.production)
      console.log(
        '%cdb call to get everyting about THE NEWEST story of the user',
        'color: #9999ff'
      )

    const userId = this.user()?.id
    if (!userId) return false

    const { data: stories, error } = await this.supabase
      .from('stories')
      .select('*')
      .order('updated_at', { ascending: false })
      .limit(1)
      .eq('profile_id', userId)

    if (!stories || stories.length === 0) {
      return false
    }
    return stories[0]
  }

  async removeImage() {}

  async createNewTree(story: object) {
    if (!environment.production)
      console.log('%cdb call to create a new story', 'color: #9999ff')
    const { data, error } = await this.supabase
      .from('stories')
      .insert(story)
      .select()

    if (error) return false
    return data
  }

  /** A blank story for the signed-in author, ready to open in the editor. */
  async createEmptyStory(name: string): Promise<{ id: string; name: string } | null> {
    const created = await this.createNewTree([{
      name,
      tree: { nodes: [], refs: {}, entryPoint: { left: 5000, top: 5000 } },
      profile_id: this.user()?.id,
    }])
    return created ? { id: created[0].id, name: created[0].name } : null
  }

  /** Stores a story the author has only had in memory, under the id it already uses. */
  async createStoryWithID(id: string, name: string, storyTree: tree): Promise<boolean> {
    const userId = this.user()?.id
    if (!userId) return false
    const { error } = await this.supabase.from('stories').insert({ id, name, tree: storyTree, profile_id: userId })
    // A retry after a lost response finds the row already created.
    if (error && error.code !== '23505') console.error(error)
    return !error || error.code === '23505'
  }

  async saveTreeToDB(treeId: string, treeContent: tree): Promise<boolean> {
    const userId = this.user()?.id
    if (!userId) return false

    const controller = new AbortController()
    let timeout: ReturnType<typeof setTimeout> | undefined
    const expired = new Promise<boolean>((resolve) => {
      timeout = setTimeout(() => {
        controller.abort()
        resolve(false)
      }, 15000)
    })

    try {
      // The deadline includes session recovery, not only the PATCH. Auth calls
      // cannot take this signal, so check it before any subsequent write.
      return await Promise.race([
        this.saveTreeWithSession(treeId, treeContent, userId, controller.signal),
        expired,
      ])
    } catch (error: unknown) {
      console.error('Could not save the story', error)
      return false
    } finally {
      clearTimeout(timeout)
    }
  }

  private async saveTreeWithSession(treeId: string, treeContent: tree, userId: string, signal: AbortSignal): Promise<boolean> {
    // getSession already refreshes an expiring JWT through the SDK. Do not
    // send an anonymous PATCH when the refresh token is no longer available.
    const sessionResult = await this.supabase.auth.getSession()
    if (signal.aborted || sessionResult.error) return false
    if (!sessionResult.data.session) {
      this.user.set(null)
      this.authenticationRequired.set(true)
      return false
    }
    if (sessionResult.data.session.user.id !== userId || this.user()?.id !== userId) return false

    for (let attempt = 0; attempt < 2; attempt++) {
      const { data, error, status } = await this.supabase
        .from('stories')
        .update({ tree: treeContent })
        .eq('id', treeId)
        .select('id')
        .abortSignal(signal)
        .single()

      if (status === 401 && attempt === 0 && !signal.aborted) {
        const refreshed = await this.supabase.auth.refreshSession()
        if (signal.aborted || refreshed.error) return false
        if (!refreshed.data.session) {
          this.user.set(null)
          this.authenticationRequired.set(true)
          return false
        }
        // Never replay one author's snapshot under another account.
        if (refreshed.data.session.user.id !== userId || this.user()?.id !== userId) return false
        continue
      }

      // Permission/zero-row errors are not evidence of an expired JWT. Only
      // acknowledge a positively confirmed update; do not refresh for RLS.
      if (signal.aborted || error || data?.id !== treeId) {
        console.error('Story save was not confirmed by the database', error?.code ?? 'no updated row')
        return false
      }
      return true
    }
    return false
  }

  async getConfigurationOf(storyId: string) {
    if (!environment.production)
      console.log(
        '%cdb call to get the configuration of the story ' + storyId,
        'color: #9999ff'
      )
    const { data, error } = await this.supabase
      .from('stories')
      .select('custom_id, tracking, sharing, tapLink, cumulativeMode, footer')
      .eq('id', storyId)

    if (error) {
      console.error(error)
      return null
    }

    return data?.[0]
  }

  async setTrackingOf(storyId: string, tracking: boolean) {
    if (!environment.production)
      console.log(
        '%cdb call to set the tracking status of a story',
        'color: #9999ff'
      )
    const { data, error } = await this.supabase
      .from('stories')
      .update({ tracking: tracking })
      .eq('id', storyId)

    if (error) return false
    return true
  }

  async setTapLinkOf(storyId: string, tapLink: boolean) {
    if (!environment.production)
      console.log(
        '%cdb call to hide the textandplay link from the story',
        'color: #9999ff'
      )
    const { data, error } = await this.supabase
      .from('stories')
      .update({ tapLink: tapLink })
      .eq('id', storyId)

    if (error) return false
    return true
  }

  async setSharingOf(storyId: string, sharing: boolean): Promise<boolean> {
    const userId = this.user()?.id
    if (!userId) return false
    try {
      const { data, error } = await this.supabase
        .from('stories')
        .update({ sharing })
        .eq('id', storyId)
        .eq('profile_id', userId)
        .select('id, sharing')
        .single()
      return !error && data?.id === storyId && data.sharing === sharing
    } catch {
      return false
    }
  }

  async setCumulativeModeOf(storyId: string, cumulativeMode: boolean) {
    if (!environment.production)
      console.log(
        '%cdb call to toggle cumulative mode of a story',
        'color: #9999ff'
      )
    const { data, error } = await this.supabase
      .from('stories')
      .update({ cumulativeMode: cumulativeMode })
      .eq('id', storyId)

    if (error) return false
    return true
  }

  async updateCustomIdOf(storyId: string, customId: string | null): Promise<'saved' | 'taken' | 'unauthorized' | 'error'> {
    const userId = this.user()?.id
    if (!userId) return 'unauthorized'
    try {
      const { data, error, status } = await this.supabase
        .from('stories')
        .update({ custom_id: customId })
        .eq('id', storyId)
        .eq('profile_id', userId)
        .select('id, custom_id')
        .single()
      if (error?.code === '23505') return 'taken'
      if (status === 401 || status === 403) return 'unauthorized'
      if (error || data?.id !== storyId || data.custom_id !== customId) return 'error'
      return 'saved'
    } catch {
      return 'error'
    }
  }

  async updateFooterOf(
    storyId: string,
    footer: {
      text: string
      link: string
    }
  ) {
    if (!environment.production)
      console.log(
        '%cdb call to set the footer options of a story',
        'color: #9999ff'
      )
    const { data, error } = await this.supabase
      .from('stories')
      .update({ footer: footer })
      .eq('id', storyId)

    if (error) return false
    return true
  }

  async saveNewStoryName(storyId: string, name: string) {
    if (!environment.production)
      console.log('%cdb call to set a new name for a story', 'color: #9999ff')
    const { data, error } = await this.supabase
      .from('stories')
      .update({ name: name })
      .eq('id', storyId)

    if (error) return false
    return true
  }

  async getStadisticsOfTree(storyId: string, withPath: boolean = false) {
    if (!environment.production)
      console.log(
        '%cdb call to get the stadistics of a story',
        'color: #9999ff'
      )

    const { data, error } = await this.supabase
      .from('games')
      .select(`id, created_at, result, user_name${withPath ? ', path' : ''}`)
      .eq('story', storyId)

    if (error) return false

    return data
  }

  async getRefsOfTree(storyId: string) {
    if (!environment.production)
      console.log('%cdb call to get only the refs of a story', 'color: #9999ff')

    const { data, error } = await this.supabase
      .from('stories')
      .select(`refs: tree->refs`)
      .eq('id', storyId)

    if (error) {
      console.log(error)
      return
    }

    const refs = (data?.[0] as any)?.refs ?? {}
    const arrayOfRefs = Object.keys(refs).map((ref: any) => {
      return {
        ...refs[ref],
        id: ref,
      }
    })

    return arrayOfRefs
  }

  // Anonymous record of a game start, for the public statistics. It counts
  // every story, with or without tracking, and keeps no player data.
  async registerPlayStart(storyId: string) {
    const { error } = await this.supabase.schema('stats').rpc('start_play', { story_id: storyId })
    if (error) console.error(error)
  }

  async saveNewGameTo(
    id: string,
    username: string,
    story: string,
    path: Array<any>,
    result: result
  ) {
    if (!environment.production)
      console.log('%cdb call to save a new anonymous game', 'color: #9999ff')
    // Players cannot write to the games table: the function creates the game
    // and later updates it, as long as it is called with the same game id.
    const { error } = await this.supabase.rpc('save_game', {
      game_id: id,
      story_id: story,
      player_name: username,
      game_path: path,
      game_result: result,
    })
    if (error) {
      console.error(error)
      return false
    }

    return true
  }

  async deleteStory(storyId: string) {
    console.log('deleting ' + storyId)

    try {
      const { data, error } = await this.supabase
        .from('stories')
        .delete()
        .eq('id', storyId)

      if (error) throw error
      return data
    } catch (err) {
      console.error('error deleting the story:', err)
      throw err
    }
  }

  /**
   * Asks Stripe, through the edge function, to cancel the person's subscription. The client sends
   * the session itself, so nothing about it is read from storage here.
   */
  async cancelSubscription(): Promise<boolean> {
    const { error } = await this.supabase.functions.invoke('cancel-subscription-request', { method: 'POST' })
    if (error) {
      console.error('Could not cancel the subscription', error)
      return false
    }
    const user = this.user()
    if (user) this.user.set({ ...user, profile: { ...user.profile, subscription_status: 'canceled' } })
    return true
  }

  /**
   * Stores a message from the feedback dialog. The `feedback` table only accepts inserts from
   * signed-in authors, in their own name (its `profile_id` defaults to `auth.uid()`), and nobody can
   * read it back through the API, so the row is not selected after inserting it.
   */
  async sendFeedback(feedback: FeedbackMessage): Promise<boolean> {
    if (!this.user()) return false
    const { error } = await this.supabase.from('feedback').insert({
      kind: feedback.kind,
      message: feedback.message,
      page: feedback.page.slice(0, 500),
      lang: feedback.lang,
      user_agent: navigator.userAgent.slice(0, 500),
    })
    if (error) console.error('Could not send the feedback', error)
    return !error
  }
}

export type FeedbackKind = 'idea' | 'problem' | 'other'

export interface FeedbackMessage {
  kind: FeedbackKind
  message: string
  page: string
  lang: string
}

import { TestBed } from '@angular/core/testing'
import { signal } from '@angular/core'
import { appUser } from '../interfaces/interfaces'
import { DatabaseService } from './database.service'
import {
  ANALYTICS_CONSENT_KEY,
  ANALYTICS_CONSENT_LIFETIME_MS,
  AnalyticsService,
  POSTHOG,
  PostHogClient,
} from './analytics.service'

describe('AnalyticsService', () => {
  let posthog: jasmine.SpyObj<PostHogClient>
  let user: ReturnType<typeof signal<appUser | null>>

  const author = { id: 'author-1', profile: { plan: 'creator' } } as appUser

  function create() {
    TestBed.configureTestingModule({
      providers: [
        { provide: DatabaseService, useValue: { user } },
        { provide: POSTHOG, useValue: () => posthog },
      ],
    })
    return TestBed.inject(AnalyticsService)
  }

  function store(consent: string, at: number) {
    localStorage.setItem(ANALYTICS_CONSENT_KEY, JSON.stringify({ consent, at }))
  }

  beforeEach(() => {
    localStorage.removeItem(ANALYTICS_CONSENT_KEY)
    posthog = jasmine.createSpyObj<PostHogClient>('PostHog', [
      'opt_in_capturing',
      'opt_out_capturing',
      'identify',
      'capture',
      'reset',
    ])
    user = signal<appUser | null>(null)
  })

  afterEach(() => localStorage.removeItem(ANALYTICS_CONSENT_KEY))

  it('asks only signed-in authors who have not answered', () => {
    const analytics = create()
    expect(analytics.askConsent()).toBeFalse()
    user.set(author)
    expect(analytics.askConsent()).toBeTrue()
    analytics.decide('denied')
    expect(analytics.askConsent()).toBeFalse()
  })

  it('never identifies without consent', () => {
    create()
    user.set(author)
    TestBed.flushEffects()
    expect(posthog.identify).not.toHaveBeenCalled()
  })

  it('opts in, remembers the choice and identifies the author once', () => {
    const analytics = create()
    user.set(author)
    analytics.decide('granted')
    TestBed.flushEffects()
    user.set({ ...author })
    TestBed.flushEffects()

    expect(posthog.opt_in_capturing).toHaveBeenCalledTimes(1)
    expect(posthog.identify).toHaveBeenCalledOnceWith('author-1', { plan: 'creator' })
    expect(JSON.parse(localStorage.getItem(ANALYTICS_CONSENT_KEY)!).consent).toBe('granted')
  })

  it('goes back to cookieless counting when the author withdraws consent', () => {
    const analytics = create()
    analytics.decide('granted')
    analytics.decide('denied')
    expect(posthog.opt_out_capturing).toHaveBeenCalledTimes(1)
    expect(analytics.consent()).toBe('denied')
  })

  it('keeps a recent answer and identifies on the next visit', () => {
    store('granted', Date.now() - 1000)
    user.set(author)
    const analytics = create()
    TestBed.flushEffects()
    expect(analytics.consent()).toBe('granted')
    expect(posthog.identify).toHaveBeenCalledWith('author-1', { plan: 'creator' })
  })

  it('asks again after 24 months, cookieless meanwhile', () => {
    store('granted', Date.now() - ANALYTICS_CONSENT_LIFETIME_MS - 1000)
    user.set(author)
    const analytics = create()
    TestBed.flushEffects()
    expect(analytics.consent()).toBeNull()
    expect(analytics.askConsent()).toBeTrue()
    expect(posthog.opt_out_capturing).toHaveBeenCalled()
    expect(posthog.identify).not.toHaveBeenCalled()
    expect(localStorage.getItem(ANALYTICS_CONSENT_KEY)).toBeNull()
  })

  it('tells what the author does only while they consent', () => {
    const analytics = create()
    analytics.track('guide_shown')
    analytics.decide('granted')
    analytics.track('guide_shown', { guide: 'basics' })
    analytics.decide('denied')
    analytics.track('guide_closed')
    expect(posthog.capture).toHaveBeenCalledOnceWith('guide_shown', { guide: 'basics' })
  })

  it('forgets the identified author on sign-out', () => {
    const analytics = create()
    user.set(author)
    analytics.decide('granted')
    TestBed.flushEffects()
    analytics.reset()
    expect(posthog.reset).toHaveBeenCalledTimes(1)
  })

  it('ignores a malformed stored answer', () => {
    localStorage.setItem(ANALYTICS_CONSENT_KEY, '{"consent":"maybe"}')
    expect(create().consent()).toBeNull()
  })
})

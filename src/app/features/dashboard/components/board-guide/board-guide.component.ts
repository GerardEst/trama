import { Component, ElementRef, afterNextRender, Injector, computed, effect, inject, output, signal, untracked } from '@angular/core'
import { TranslatePipe } from 'src/app/core/i18n/translate.pipe'
import { I18nService } from 'src/app/core/i18n/i18n.service'
import { AnalyticsService } from 'src/app/core/services/analytics.service'
import { ModalService } from 'src/app/core/services/modal.service'
import { BasicButtonComponent } from 'src/app/shared/components/ui/basic-button/basic-button.component'
import type { TranslationKey } from 'src/app/core/i18n/i18n.types'
import { SITE_PAGES, siteUrl } from 'src/app/core/site-links'
import { ActiveStoryService } from 'src/app/shared/services/active-story.service'
import { ThemeService } from 'src/app/shared/services/theme.service'
import { LogicWindowService } from 'src/app/shared/services/logic-window.service'
import { BoardTourComponent } from './board-tour/board-tour.component'
import { castFor, TOURS, TourStep } from './board-tour/board-tours'
import { BoardGuideProgressService, Guide, GUIDES, GuideStep } from './board-guide-progress.service'

interface StepInfo {
  /** The chapter of the docs that explains it. */
  docs?: string
  tip?: TranslationKey
  /** What `{icon}` stands for in its text or its tip. */
  icon?: string
}

const STEPS: Record<GuideStep, StepInfo> = {
  start: { docs: 'connections' },
  text: { docs: 'content-nodes', tip: 'dashboard.boardGuide.steps.text.tip', icon: 'maximize' },
  answers: { docs: 'content-nodes' },
  join: { docs: 'connections', tip: 'dashboard.boardGuide.steps.join.tip' },
  preview: {},
  share: { docs: 'share-node' },
  events: { docs: 'events', tip: 'dashboard.boardGuide.steps.events.tip', icon: 'more-options' },
  requirements: { docs: 'requirements', tip: 'dashboard.boardGuide.steps.requirements.tip', icon: 'more-options' },
  toAnswers: { docs: 'connections' },
  merge: { docs: 'connections' },
  nodeTypes: { docs: 'distributors' },
}

const NODE_TYPES = ['content', 'text', 'distributor', 'end'] as const
const GUIDE_KEY = 'polo-board-guide-level'

function savedGuide(): Guide {
  try {
    return localStorage.getItem(GUIDE_KEY) === 'advanced' ? 'advanced' : 'basics'
  } catch {
    return 'basics'
  }
}

/**
 * The first steps of a story, under its actions at the top right of the board: what to do now, with
 * a video of it. It moves on by itself as the author does each step, and any step opens with a
 * click. An advanced guide follows it, whose steps can also be explained over the board itself, one
 * thing at a time, and after that the docs. The videos show the board in the
 * author's language and theme; scripts/capture-board-guide records them.
 */
@Component({
  selector: 'polo-board-guide',
  standalone: true,
  imports: [TranslatePipe, BasicButtonComponent, BoardTourComponent],
  templateUrl: './board-guide.component.html',
  styleUrl: './board-guide.component.css',
})
export class BoardGuideComponent {
  private readonly i18n = inject(I18nService)
  private readonly theme = inject(ThemeService)
  private readonly activeStory = inject(ActiveStoryService)
  private readonly logicWindow = inject(LogicWindowService)
  private readonly modal = inject(ModalService)
  private readonly analytics = inject(AnalyticsService)
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef)
  private readonly injector = inject(Injector)
  readonly progress = inject(BoardGuideProgressService)

  readonly closed = output<void>()
  /** A node the tour talks about and the author does not see. */
  readonly nodeRequested = output<string>()
  readonly info = STEPS
  readonly nodeTypes = NODE_TYPES
  /** Authors who ask for less motion play the video themselves. */
  readonly autoplay = !window.matchMedia('(prefers-reduced-motion: reduce)').matches

  /** The guide the author is following, as they last left it. */
  readonly guide = signal<Guide>(savedGuide())
  readonly steps = computed<readonly GuideStep[]>(() => GUIDES[this.guide()])
  readonly current = computed(() => this.progress.current(this.guide()))
  readonly doneCount = computed(() => this.stepsDone(this.guide()))

  /** What the author opened, or closed, by hand. It counts until the story reaches another step. */
  private readonly chosen = signal<{ step?: GuideStep; during: string } | undefined>(undefined)
  private readonly moment = computed(() => `${this.activeStory.storyId()}/${this.guide()}/${this.current()}`)
  readonly opened = computed(() => {
    const chosen = this.chosen()
    return chosen?.during === this.moment() ? chosen.step : this.current()
  })

  /** The step being explained over the board. */
  readonly tour = signal<TourStep | undefined>(undefined)
  /** The author left these, so they only come back if asked for. */
  private readonly leftTours = new Set<TourStep>()
  /** The steps already done in the open story, so only the ones done from then on are counted. */
  private counted?: { storyId: string; steps: Set<GuideStep> }

  constructor() {
    // Opening one of these windows for the first time is when its explanation is needed.
    effect(() => {
      const step = this.logicWindow.open()
      if (!step) return
      untracked(() => {
        if (this.guide() !== 'advanced' || this.tour() === step || this.leftTours.has(step) || this.progress.done().has(step)) return
        this.startTour(step, true)
      })
    }, { allowSignalWrites: true })
    // New authors see the guide before they answer about analytics, so it also counts once they accept.
    effect(() => {
      const guide = this.guide()
      if (this.analytics.consent() !== 'granted') return
      untracked(() => this.analytics.track('guide_shown', { guide, steps_done: this.stepsDone(guide) }))
    })
    effect(() => {
      const storyId = this.activeStory.storyId()
      const done = this.progress.done()
      untracked(() => this.countSteps(storyId, done))
    })
    // A tour is over everything, so it would cover the modal.
    effect(() => {
      if (this.modal.isOpen()) this.tour.set(undefined)
    }, { allowSignalWrites: true })
  }

  readonly docsHome = computed(() => siteUrl(this.i18n.lang(), SITE_PAGES.features))

  private stepsDone(guide: Guide) {
    return GUIDES[guide].filter((step) => this.progress.done().has(step)).length
  }

  private countSteps(storyId: string, done: ReadonlySet<GuideStep>) {
    if (this.counted?.storyId !== storyId) {
      this.counted = { storyId, steps: new Set(done) }
      return
    }
    for (const guide of Object.keys(GUIDES) as Guide[]) {
      const steps = GUIDES[guide].filter((step) => done.has(step) && !this.counted?.steps.has(step))
      for (const step of steps) {
        this.counted.steps.add(step)
        this.analytics.track('guide_step_completed', { guide, step, steps_done: this.stepsDone(guide) })
      }
      if (steps.length && !this.progress.current(guide)) this.analytics.track('guide_completed', { guide })
    }
  }

  close() {
    this.analytics.track('guide_closed', { guide: this.guide(), step: this.current() ?? null, steps_done: this.doneCount() })
    this.closed.emit()
  }

  startTour(step: TourStep, automatic = false) {
    this.tour.set(step)
    this.analytics.track('guide_tour_started', { step, automatic })
  }

  toggle(step: GuideStep) {
    this.chosen.set({ step: this.opened() === step ? undefined : step, during: this.moment() })
  }

  follow(guide: Guide) {
    this.guide.set(guide)
    this.tour.set(undefined)
    try {
      localStorage.setItem(GUIDE_KEY, guide)
    } catch {
      // It starts from the first guide again after a reload.
    }
  }

  tourOf(step: GuideStep): TourStep | undefined {
    return step in TOURS ? step as TourStep : undefined
  }

  /** Whether the story has what the tour of a step points at. */
  canTour(step: TourStep) {
    return !!castFor(step, this.activeStory.entireTree().nodes)
  }

  endTour(step: TourStep, how: 'finished' | 'left' | 'gone') {
    this.tour.set(undefined)
    this.analytics.track('guide_tour_ended', { step, how })
    if (how === 'left') this.leftTours.add(step)
    // Reading these to the end is enough to go on to the next step.
    if (how === 'finished' && (step === 'nodeTypes' || step === 'merge') && !this.progress.done().has(step)) this.progress.complete(step)
    if (how === 'gone') return
    afterNextRender(() => {
      // The card had the focus. With a window open, the author goes on there.
      if (this.logicWindow.open()) return
      this.host.nativeElement.querySelector<HTMLElement>(`#board-guide-${step}`)?.focus({ preventScroll: true })
    }, { injector: this.injector })
  }

  videoUrl(step: GuideStep) {
    return `/assets/videos/guide/${step}-${this.i18n.lang()}-${this.theme.dark() ? 'dark' : 'light'}.webm`
  }

  docsUrl(step: GuideStep) {
    const chapter = STEPS[step].docs
    return chapter && siteUrl(this.i18n.lang(), SITE_PAGES.features, chapter)
  }

  titleKey(step: GuideStep) {
    return `dashboard.boardGuide.steps.${step}.title` as const
  }

  bodyKey(step: GuideStep) {
    return `dashboard.boardGuide.steps.${step}.body` as const
  }

  videoKey(step: GuideStep) {
    return `dashboard.boardGuide.steps.${step}.video` as const
  }

  typeKey(type: (typeof NODE_TYPES)[number], text: 'name' | 'description') {
    return `board.create.types.${type}.${text}` as const
  }

  /** The text before and after its `{icon}`, if it has one. */
  parts(key: TranslationKey) {
    return this.i18n.t(key).split('{icon}')
  }
}

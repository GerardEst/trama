import { Component, signal } from '@angular/core'
import { ComponentFixture, TestBed } from '@angular/core/testing'

import { BoardGuideComponent } from './board-guide.component'
import { BoardGuideProgressService, Guide, GUIDES, GuideStep } from './board-guide-progress.service'
import { AnalyticsConsent, AnalyticsService } from 'src/app/core/services/analytics.service'
import { ModalService } from 'src/app/core/services/modal.service'
import { I18nService } from 'src/app/core/i18n/i18n.service'
import { ActiveStoryService } from 'src/app/shared/services/active-story.service'
import { LogicWindowService } from 'src/app/shared/services/logic-window.service'
import { ThemeService } from 'src/app/shared/services/theme.service'

@Component({ standalone: true, template: '<p>Dialog</p>' })
class TestDialogComponent {}

describe('BoardGuideComponent', () => {
  let fixture: ComponentFixture<BoardGuideComponent>
  const dark = signal(false)
  const done = signal<ReadonlySet<GuideStep>>(new Set())
  const current = (guide: Guide) => GUIDES[guide].find((name) => !done().has(name))
  const complete = jasmine.createSpy('complete')
  const consent = signal<AnalyticsConsent | null>('granted')
  const track = jasmine.createSpy('track')
  let previousGuide: string | null
  const host = () => fixture.nativeElement as HTMLElement
  const step = (name: GuideStep) => host().querySelector<HTMLElement>(`[data-step="${name}"]`)!
  const toggle = (name: GuideStep) => {
    step(name).querySelector('button')!.click()
    fixture.detectChanges()
  }
  const opened = () => Array.from(host().querySelectorAll<HTMLElement>('.step:has(.step__content)')).map((item) => item.dataset['step'])
  const reach = (count: number) => {
    done.set(new Set([...GUIDES.basics, ...GUIDES.advanced].slice(0, count)))
    fixture.detectChanges()
  }

  beforeEach(() => {
    dark.set(false)
    done.set(new Set())
    consent.set('granted')
    track.calls.reset()
    previousGuide = localStorage.getItem('polo-board-guide-level')
    localStorage.removeItem('polo-board-guide-level')
    TestBed.configureTestingModule({
      imports: [BoardGuideComponent],
      providers: [
        { provide: ThemeService, useValue: { dark } },
        { provide: AnalyticsService, useValue: { consent, track } },
        { provide: BoardGuideProgressService, useValue: { done, current, complete } },
      ],
    })
    fixture = TestBed.createComponent(BoardGuideComponent)
    fixture.detectChanges()
  })

  afterEach(() => {
    if (previousGuide === null) localStorage.removeItem('polo-board-guide-level')
    else localStorage.setItem('polo-board-guide-level', previousGuide)
  })

  it('opens on connecting Start and only names the steps after it', () => {
    expect(opened()).toEqual(['start'])
    expect(step('start').getAttribute('aria-current')).toBe('step')
    expect(step('start').querySelector('.step__body')?.textContent).toContain('Start marks where your story begins')
    expect(step('start').querySelector('a')?.getAttribute('href')).toBe('/docs/features#connections')
    expect(Array.from(host().querySelectorAll('.step__toggle')).map((button) => button.textContent?.trim())).toEqual([
      'Connect Start to a node', 'Add text', 'Add answers', 'Connect an answer to the next node', 'Preview', 'Share',
    ])
  })

  it('moves on by itself as each step is done', () => {
    reach(1)
    expect(opened()).toEqual(['text'])
    expect(step('start').classList).toContain('step--done')
    expect(step('start').querySelector('.step__done')?.textContent).toContain('Done')
    expect(host().querySelector('[role="status"]')?.textContent).toBe('1 of 6 done')
    reach(6)
    expect(opened()).toEqual([])
    expect(host().querySelector('.foot__done')?.textContent).toContain('That’s it!')
  })

  it('leads from the first guide to the advanced one, which it remembers, and from there to the docs', () => {
    const next = () => host().querySelector<HTMLElement>('.foot__next')!
    expect(next().textContent).toContain('Go to the advanced guide')
    next().click()
    fixture.detectChanges()
    expect(host().querySelector('h2')?.textContent).toBe('Advanced guide')
    expect(opened()).toEqual(['nodeTypes'])
    expect(host().querySelector('[role="status"]')?.textContent).toBe('0 of 5 done')
    expect(next().getAttribute('href')).toBe('/docs/features')
    const later = TestBed.createComponent(BoardGuideComponent)
    later.detectChanges()
    expect(later.componentInstance.guide()).toBe('advanced')
    host().querySelector<HTMLButtonElement>('.foot .link')!.click()
    fixture.detectChanges()
    expect(opened()).toEqual(['start'])
  })

  it('adds a pro tip to some steps, with the icon it talks about', () => {
    expect(step('start').querySelector('.step__tip')).toBeNull()
    toggle('text')
    const tip = step('text').querySelector('.step__tip')!
    expect(tip.textContent?.replace(/\u2060/g, '').replace(/\s+/g, ' ').trim()).toBe('Pro tip: Open focus mode () to concentrate on writing and format your text.')
    expect(tip.querySelector('img')?.getAttribute('src')).toBe('/assets/icons/maximize.svg')
  })

  it('opens and closes any step with a click, until the story reaches another one', () => {
    toggle('share')
    expect(opened()).toEqual(['share'])
    expect(step('share').querySelector('button')!.getAttribute('aria-expanded')).toBe('true')
    expect(step('start').getAttribute('aria-current')).toBe('step')
    toggle('share')
    expect(opened()).toEqual([])
    reach(1)
    expect(opened()).toEqual(['text'])
  })

  it('shows the board in the author’s language and theme, muted so it can play by itself', () => {
    const video = host().querySelector('video')!
    const lang = TestBed.inject(I18nService).lang()
    expect(video.muted).toBeTrue()
    expect(video.getAttribute('src')).toBe(`/assets/videos/guide/start-${lang}-light.webm`)
    dark.set(true)
    fixture.detectChanges()
    expect(video.getAttribute('src')).toBe(`/assets/videos/guide/start-${lang}-dark.webm`)
  })

  describe('tours', () => {
    const follow = () => {
      fixture.componentInstance.follow('advanced')
      fixture.detectChanges()
    }
    const load = (answers: { id: string }[]) => {
      TestBed.inject(ActiveStoryService).load('tour-story', 'Story', { nodes: [{ id: 'node_0', type: 'content', left: 0, top: 0, answers }] })
      fixture.detectChanges()
    }
    const open = (window: 'events' | 'requirements' | undefined) => {
      TestBed.inject(LogicWindowService).open.set(window)
      fixture.detectChanges()
    }

    it('offers them in the advanced guide, or says what the story lacks for them', () => {
      load([])
      expect(step('start').querySelector('.step__tour, .step__needs')).toBeNull()
      follow()
      expect(step('nodeTypes').querySelector('.step__tour')).not.toBeNull()
      toggle('events')
      expect(step('events').querySelector('.step__tour')).toBeNull()
      expect(step('events').querySelector('.step__needs')?.textContent).toContain('first add an answer')
      load([{ id: 'answer_0_0' }])
      for (const name of ['toAnswers', 'merge'] as const) {
        toggle(name)
        expect(step(name).querySelector('.step__tour, .step__needs')).toBeNull()
      }
      toggle('events')
      step('events').querySelector<HTMLButtonElement>('.step__tour')!.click()
      expect(fixture.componentInstance.tour()).toBe('events')
    })

    it('move the guide on once read to the end, when the story does not show it', () => {
      complete.calls.reset()
      const guide = fixture.componentInstance
      guide.endTour('nodeTypes', 'left')
      guide.endTour('events', 'finished')
      expect(complete).not.toHaveBeenCalled()
      guide.endTour('nodeTypes', 'finished')
      expect(complete).toHaveBeenCalledOnceWith('nodeTypes')
      done.set(new Set<GuideStep>(['merge']))
      guide.endTour('merge', 'finished')
      expect(complete).toHaveBeenCalledTimes(1)
    })

    it('start by themselves with the window they explain, until the step is done or the author leaves them', () => {
      const guide = fixture.componentInstance
      load([{ id: 'answer_0_0' }])
      open('events')
      expect(guide.tour()).toBeUndefined()
      open(undefined)
      follow()
      open('events')
      expect(guide.tour()).toBe('events')
      guide.endTour('events', 'left')
      open(undefined)
      open('events')
      expect(guide.tour()).toBeUndefined()
      open(undefined)
      done.set(new Set<GuideStep>(['requirements']))
      open('requirements')
      expect(guide.tour()).toBeUndefined()
    })
  })

  describe('what it tells analytics', () => {
    const told = (event: string) => track.calls.allArgs().filter(([name]) => name === event).map(([, properties]) => properties)

    it('counts each step as it is done, and the end of the guide, once', () => {
      expect(told('guide_shown')).toEqual([{ guide: 'basics', steps_done: 0 }])
      reach(1)
      reach(0)
      reach(1)
      expect(told('guide_step_completed')).toEqual([{ guide: 'basics', step: 'start', steps_done: 1 }])
      reach(5)
      expect(told('guide_completed')).toEqual([])
      reach(6)
      expect(told('guide_step_completed').map(({ step }) => step)).toEqual([...GUIDES.basics])
      expect(told('guide_completed')).toEqual([{ guide: 'basics' }])
    })

    it('does not count what another story already had done', () => {
      TestBed.inject(ActiveStoryService).load('finished-story', 'Story', { nodes: [] })
      reach(6)
      expect(told('guide_step_completed')).toEqual([])
      expect(told('guide_completed')).toEqual([])
    })

    it('says where the author closes it', () => {
      reach(2)
      host().querySelector<HTMLButtonElement>('.close')!.click()
      expect(told('guide_closed')).toEqual([{ guide: 'basics', step: 'answers', steps_done: 2 }])
    })

    it('counts the guide as shown once an author who is looking at it consents', () => {
      consent.set(null)
      track.calls.reset()
      const later = TestBed.createComponent(BoardGuideComponent)
      later.detectChanges()
      expect(told('guide_shown')).toEqual([])
      later.destroy()
      consent.set('granted')
      fixture.detectChanges()
      expect(told('guide_shown')).toEqual([{ guide: 'basics', steps_done: 0 }])
    })

    it('tells how a tour starts and ends', () => {
      fixture.componentInstance.startTour('merge')
      fixture.componentInstance.endTour('merge', 'left')
      expect(told('guide_tour_started')).toEqual([{ step: 'merge', automatic: false }])
      expect(told('guide_tour_ended')).toEqual([{ step: 'merge', how: 'left' }])
    })
  })

  it('ends the tour when a modal opens, which it would cover', () => {
    const modal = TestBed.inject(ModalService)
    fixture.componentInstance.tour.set('nodeTypes')
    fixture.detectChanges()
    modal.launch(TestDialogComponent)
    fixture.detectChanges()
    expect(fixture.componentInstance.tour()).toBeUndefined()
    modal.close()
  })

  it('asks to be closed', () => {
    const closed = spyOn(fixture.componentInstance.closed, 'emit')
    host().querySelector<HTMLButtonElement>('.close')!.click()
    expect(closed).toHaveBeenCalledTimes(1)
  })
})

import { Component, ElementRef, NgZone, OnDestroy, afterNextRender, computed, inject, input, output, signal, viewChild } from '@angular/core'
import { TranslatePipe } from 'src/app/core/i18n/translate.pipe'
import { I18nService } from 'src/app/core/i18n/i18n.service'
import { LogicWindowService } from 'src/app/shared/services/logic-window.service'
import { BasicButtonComponent } from 'src/app/shared/components/ui/basic-button/basic-button.component'
import { ActiveStoryService } from 'src/app/shared/services/active-story.service'
import { BoardGuideProgressService } from '../board-guide-progress.service'
import { castFor, TourCast, TOURS, TourStep, TourStop, TourText } from './board-tours'
import { Box, placeCard } from './place-card'

/** What a click takes to bring its menu or window, or the board to bring a node, at most. */
const PATIENCE = 800
/** How long something that was not on screen is taken as still missing, instead of searching the whole board every frame. */
const SEARCH_EVERY = 100
/** Space between an element and the line around it. */
const RING_GAP = 4

const isShown = (element: HTMLElement) => element.getClientRects().length > 0

/**
 * A step of the advanced guide explained over the board itself: a card beside each thing it is
 * about, one after another. It opens the menus and windows it talks about, and moves on when the
 * author opens them. What to write is always left to the author; finishing only saves it.
 */
@Component({
  selector: 'polo-board-tour',
  standalone: true,
  imports: [TranslatePipe, BasicButtonComponent],
  templateUrl: './board-tour.component.html',
  styleUrl: './board-tour.component.css',
})
export class BoardTourComponent implements OnDestroy {
  private readonly zone = inject(NgZone)
  private readonly i18n = inject(I18nService)
  private readonly logicWindow = inject(LogicWindowService)
  private readonly activeStory = inject(ActiveStoryService)
  private readonly progress = inject(BoardGuideProgressService)

  readonly step = input.required<TourStep>()
  /** It is over, because the author finished it, left it or closed what it explained. */
  readonly tourEnded = output<'finished' | 'left' | 'gone'>()
  readonly nodeRequested = output<string>()

  private readonly layer = viewChild.required<ElementRef<HTMLElement>>('layer')
  private readonly card = viewChild.required<ElementRef<HTMLElement>>('card')
  private readonly ring = viewChild.required<ElementRef<HTMLElement>>('ring')
  private readonly otherRing = viewChild.required<ElementRef<HTMLElement>>('otherRing')
  private readonly nextButton = viewChild.required<string, ElementRef<HTMLElement>>('nextButton', { read: ElementRef })

  readonly stops = computed(() => TOURS[this.step()])
  readonly index = signal(0)
  readonly text = signal<TourText | undefined>(undefined)
  readonly last = computed(() => this.index() === this.stops().length - 1)
  /** Not back to a menu that is closed by now. */
  readonly canGoBack = computed(() => this.index() > 0 && !this.stops()[this.index() - 1].opens)

  private cast: TourCast = {}
  private frame?: number
  private spot?: HTMLElement
  /** What each selector found last, and when. */
  private readonly found = new Map<string, { element?: HTMLElement; at: number }>()
  private missingSince?: number
  private doneBefore = false
  /** The window takes the focus as it opens; the card asks for it back if the author was using it. */
  private focusAt?: number

  constructor() {
    afterNextRender(() => {
      const nodes = this.activeStory.entireTree().nodes
      const visible = new Set(Array.from(document.querySelectorAll<HTMLElement>('polo-board .node[data-board-join-node]'))
        .filter((element) => this.inView(element)).map((element) => element.dataset['boardJoinNode']))
      this.cast = castFor(this.step(), nodes, (id) => visible.has(id)) ?? {}
      this.doneBefore = this.progress.done().has(this.step())
      // An author who opened the window is about to use it, so it starts there and the board stays still.
      const inWindow = this.logicWindow.open() === this.step()
      if (!inWindow) this.focusAt = 0
      this.zone.run(() => this.arrive(inWindow ? this.stops().findIndex((stop) => stop.inWindow) : 0))
      this.zone.runOutsideAngular(() => {
        const follow = (now: number) => {
          this.frame = requestAnimationFrame(follow)
          this.follow(now)
        }
        this.frame = requestAnimationFrame(follow)
      })
    })
  }

  ngOnDestroy() {
    if (this.frame !== undefined) cancelAnimationFrame(this.frame)
    this.frame = undefined
  }

  next() {
    const stop = this.stops()[this.index()]
    this.focusAt = performance.now() + 120
    // What it opens is what moves the tour on.
    if (stop.opens) this.spot?.click()
    else if (!this.last()) this.arrive(this.index() + 1)
    else if (stop.saves && (this.spot as HTMLButtonElement).disabled) this.askForMissing(stop)
    else {
      if (stop.saves) this.spot?.click()
      this.tourEnded.emit('finished')
    }
  }

  back() {
    this.focusAt = performance.now() + 120
    this.arrive(this.index() - 1)
  }

  /** The window cannot be saved yet: back to the field it waits for, its name or its value. */
  private askForMissing(stop: TourStop) {
    // Its summary only shows once it has a name.
    this.arrive(this.index() - (this.onScreen(`${stop.beside} .eventDetail__summary`) ? 1 : 2))
    this.focusAt = undefined
    const field = this.spot?.matches('input') ? this.spot : this.spot?.querySelector<HTMLElement>('button, input')
    field?.focus({ preventScroll: true })
  }

  onKeydown(event: KeyboardEvent) {
    // The board and the window have shortcuts of their own, such as Escape.
    event.stopPropagation()
    if (event.key === 'Escape') this.tourEnded.emit('left')
  }

  titleKey(text: TourText) {
    return `dashboard.boardGuide.tour.${text}.title` as const
  }

  /** Each line is a paragraph, and what goes between `**` in it, in bold. */
  paragraphs(text: TourText): string[][] {
    return this.i18n.t(`dashboard.boardGuide.tour.${text}.text`).split('\n').map((paragraph) => paragraph.split('**'))
  }

  private arrive(index: number) {
    const stop = this.stops()[index]
    // A list left open in the window would cover the next field. It closes with a click outside it.
    if (stop.inWindow && this.spot && stop.beside) this.spot.closest<HTMLElement>(stop.beside)?.click()
    this.index.set(index)
    this.missingSince = undefined
    this.found.clear()
    this.look(stop)
    const nodeId = stop.node && this.cast[stop.node]
    if (nodeId && !this.inView(this.spot)) this.nodeRequested.emit(nodeId)
    // Over whatever opened last.
    const layer = this.layer().nativeElement
    if (layer.matches(':popover-open')) layer.hidePopover()
    layer.showPopover()
  }

  /** The first of them on screen. */
  private onScreen(selector: string): HTMLElement | undefined {
    const known = this.found.get(selector)
    const now = performance.now()
    if (known?.element ? known.element.isConnected && isShown(known.element) : known && now - known.at < SEARCH_EVERY) return known?.element
    const element = Array.from(document.querySelectorAll<HTMLElement>(selector)).find(isShown)
    this.found.set(selector, { element, at: now })
    return element
  }

  /** Finds what the stop points at, and what it has to say about it. */
  private look(stop: TourStop): boolean {
    for (const { at, text } of stop.spots) {
      const spot = this.onScreen(at(this.cast))
      if (!spot) continue
      this.spot = spot
      if (this.text() !== text) this.zone.run(() => this.text.set(text))
      return true
    }
    return false
  }

  /** On every frame while the tour is open: the board pans, zooms and opens windows meanwhile. */
  private follow(now: number) {
    // The guide hides where the board is too narrow for it, and its tour with it.
    if (!isShown(this.card().nativeElement)) return this.end('gone')
    const stops = this.stops()
    const index = this.index()
    for (let ahead = index + 1; stops[ahead - 1]?.opens; ahead++) {
      if (stops[ahead].spots.some(({ at }) => this.onScreen(at(this.cast)))) return this.zone.run(() => this.arrive(ahead))
    }
    // Doing what it asks for at the end is another way of finishing it.
    if (this.last() && !this.doneBefore && this.progress.done().has(this.step())) return this.end('finished')

    if (!this.look(stops[index])) {
      this.missingSince ??= now
      if (now - this.missingSince < PATIENCE) return
      // The author closed the menu: back to the button that opens it.
      if (index > 0 && stops[0].opens && !stops[index].inWindow) this.zone.run(() => this.arrive(0))
      else this.end('gone')
      return
    }
    this.missingSince = undefined
    this.place(stops[index])
    if (this.focusAt !== undefined && now >= this.focusAt) {
      this.focusAt = undefined
      this.nextButton().nativeElement.querySelector('button')?.focus({ preventScroll: true })
    }
  }

  private end(how: 'finished' | 'gone') {
    this.ngOnDestroy()
    this.zone.run(() => this.tourEnded.emit(how))
  }

  private place(stop: TourStop) {
    const spot = this.spot
    if (!spot) return
    const card = this.card().nativeElement
    const box = spot.getBoundingClientRect()
    const beside = stop.beside ? spot.closest(stop.beside)?.getBoundingClientRect() : undefined
    const and = stop.and && this.onScreen(stop.and(this.cast))?.getBoundingClientRect()
    const { top, left } = placeCard(
      box, beside ?? box, { width: card.offsetWidth, height: card.offsetHeight },
      { width: window.innerWidth, height: window.innerHeight }, { and: and || undefined, above: stop.above }
    )
    card.style.translate = `${Math.round(left)}px ${Math.round(top)}px`
    this.surround(this.ring().nativeElement, box)
    this.surround(this.otherRing().nativeElement, and || undefined)
    // Out of the way while the author drags an arrow.
    this.layer().nativeElement.classList.toggle('tour--aside', !!this.onScreen('polo-board .board')?.classList.contains('isJoining'))
  }

  private surround(ring: HTMLElement, box?: Box) {
    ring.hidden = !box
    if (!box) return
    ring.style.translate = `${box.left - RING_GAP}px ${box.top - RING_GAP}px`
    ring.style.width = `${box.width + RING_GAP * 2}px`
    ring.style.height = `${box.height + RING_GAP * 2}px`
  }

  /** Whether the author can see all of it, clear of the panels along the edges of the board. */
  private inView(element?: HTMLElement) {
    if (!element) return false
    const { top, left, right, bottom } = element.getBoundingClientRect()
    const guide = document.querySelector('polo-board-guide')?.getBoundingClientRect().left || window.innerWidth
    return top >= 80 && left >= 16 && bottom <= window.innerHeight - 72 && right <= guide
  }
}

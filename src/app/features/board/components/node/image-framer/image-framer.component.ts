import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  NgZone,
  Output,
  ViewChild,
  inject,
} from '@angular/core'
import { BasicButtonComponent } from 'src/app/shared/components/ui/basic-button/basic-button.component'
import { TranslatePipe } from 'src/app/core/i18n/translate.pipe'
import {
  Framing,
  MAX_FRAMING_ZOOM,
  constrainFraming,
  drawFramed,
  framedSize,
  initialFraming,
  turnFraming,
} from 'src/app/shared/utils/image-framing'

const KEY_STEP = 0.05
const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
}

/** Lets the author move, zoom and rotate a picture inside the frame before it is uploaded. */
@Component({
  selector: 'polo-image-framer',
  standalone: true,
  imports: [BasicButtonComponent, TranslatePipe],
  templateUrl: './image-framer.component.html',
  styleUrl: './image-framer.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(keydown)': 'onKeydown($event)' },
})
export class ImageFramerComponent implements AfterViewInit {
  @Input({ required: true })
  set picture(picture: HTMLCanvasElement) {
    this.source = picture
    this.framing = initialFraming(picture)
    this.draw()
  }

  @Output() framed = new EventEmitter<Framing>()
  @Output() cancelled = new EventEmitter<void>()

  @ViewChild('frame', { static: true }) private frame!: ElementRef<HTMLButtonElement>
  @ViewChild('preview', { static: true }) private preview!: ElementRef<HTMLCanvasElement>
  @ViewChild('zoom', { static: true }) private zoom!: ElementRef<HTMLInputElement>

  readonly maxZoom = MAX_FRAMING_ZOOM
  private readonly zone = inject(NgZone)
  private source!: HTMLCanvasElement
  private framing!: Framing
  private lastPoint = { x: 0, y: 0 }

  ngAfterViewInit() {
    const frame = this.frame.nativeElement
    // Nothing Angular renders changes while the picture moves, so the board is left alone.
    this.zone.runOutsideAngular(() => {
      frame.addEventListener('pointerdown', event => this.startDrag(event))
      frame.addEventListener('pointermove', event => this.drag(event))
      frame.addEventListener('lostpointercapture', () => frame.classList.remove('framer__frame--dragging'))
      frame.addEventListener('wheel', event => this.zoomWithWheel(event), { passive: false })
    })
    frame.focus({ preventScroll: true })
    this.draw()
  }

  setZoom(zoom: number) {
    this.update({ ...this.framing, zoom })
  }

  rotate() {
    this.framing = turnFraming(this.source, this.framing)
    this.draw()
  }

  confirm() {
    this.framed.emit(this.framing)
  }

  /** The board's shortcuts, such as Delete, must not act on the node while its picture is framed. */
  onKeydown(event: KeyboardEvent) {
    event.stopPropagation()
    if (event.key === 'Escape') {
      this.cancelled.emit()
      return
    }
    const arrow = ARROWS[event.key]
    if (!arrow || event.target !== this.frame.nativeElement) return
    event.preventDefault()
    this.moveBy(arrow[0] * KEY_STEP, arrow[1] * KEY_STEP)
  }

  private startDrag(event: PointerEvent) {
    if (event.button !== 0 || !event.isPrimary) return
    const frame = this.frame.nativeElement
    this.lastPoint = { x: event.clientX, y: event.clientY }
    frame.setPointerCapture(event.pointerId)
    frame.classList.add('framer__frame--dragging')
  }

  private drag(event: PointerEvent) {
    const frame = this.frame.nativeElement
    if (!frame.hasPointerCapture(event.pointerId)) return
    // Measured on screen, where the board's own zoom already counts.
    const { width, height } = frame.getBoundingClientRect()
    const { x, y } = this.lastPoint
    this.lastPoint = { x: event.clientX, y: event.clientY }
    this.moveBy((x - event.clientX) / width, (y - event.clientY) / height)
  }

  private zoomWithWheel(event: WheelEvent) {
    event.preventDefault()
    event.stopPropagation()
    this.setZoom(this.framing.zoom * Math.exp(-event.deltaY * 0.002))
  }

  /** Moves the frame over the picture by a fraction of the frame's own size. */
  private moveBy(x: number, y: number) {
    const { width, height } = framedSize(this.source, this.framing)
    this.update({ ...this.framing, x: this.framing.x + x * width, y: this.framing.y + y * height })
  }

  private update(framing: Framing) {
    this.framing = constrainFraming(this.source, framing)
    this.draw()
  }

  private draw() {
    const context = this.preview.nativeElement.getContext('2d')
    if (context) drawFramed(context, this.source, this.framing)
    this.zoom.nativeElement.value = String(this.framing.zoom)
  }
}

import { ComponentFixture, TestBed } from '@angular/core/testing'
import { Framing } from 'src/app/shared/utils/image-framing'
import { ImageFramerComponent } from './image-framer.component'

describe('ImageFramerComponent', () => {
  let fixture: ComponentFixture<ImageFramerComponent>
  let host: HTMLElement
  let framed: Framing | undefined
  let cancelled: number

  beforeEach(() => {
    const picture = document.createElement('canvas')
    picture.width = 1600
    picture.height = 1200
    fixture = TestBed.createComponent(ImageFramerComponent)
    host = fixture.nativeElement
    host.style.width = '400px'
    framed = undefined
    cancelled = 0
    fixture.componentInstance.framed.subscribe(framing => { framed = framing })
    fixture.componentInstance.cancelled.subscribe(() => cancelled++)
    fixture.componentRef.setInput('picture', picture)
    fixture.detectChanges()
  })

  const frame = () => host.querySelector<HTMLButtonElement>('.framer__frame')!
  const zoom = () => host.querySelector<HTMLInputElement>('input[type="range"]')!
  const press = (name: string) => Array.from(host.querySelectorAll('button'))
    .find(button => (button.getAttribute('aria-label') ?? button.textContent)?.trim() === name)!.click()
  const result = () => {
    press('Use image')
    return framed!
  }
  const zoomTo = (value: number) => {
    zoom().value = String(value)
    zoom().dispatchEvent(new Event('input'))
  }
  const key = (name: string, target: Element = frame()) => {
    const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true })
    target.dispatchEvent(event)
    return event
  }

  it('gives the whole picture, as it came, when nothing is changed', () => {
    expect(result()).toEqual({ turns: 0, zoom: 1, x: 800, y: 600 })
  })

  it('zooms with the slider and the wheel, without the board zooming too', () => {
    zoomTo(2)
    expect(result().zoom).toBe(2)
    const boardWheel = jasmine.createSpy('boardWheel')
    host.parentElement!.addEventListener('wheel', boardWheel, { once: true })
    const wheel = new WheelEvent('wheel', { deltaY: -100, bubbles: true, cancelable: true })
    frame().dispatchEvent(wheel)
    expect(wheel.defaultPrevented).toBeTrue()
    expect(boardWheel).not.toHaveBeenCalled()
    expect(result().zoom).toBeGreaterThan(2)
    expect(zoom().valueAsNumber).toBeCloseTo(result().zoom, 5)
  })

  it('moves the picture with the pointer that pressed it, and only while pressed', () => {
    zoomTo(2)
    const drag = (type: string, clientX: number, clientY: number) => frame().dispatchEvent(
      new PointerEvent(type, { pointerId: 1, isPrimary: true, button: 0, clientX, clientY })
    )
    let captured = false
    spyOn(frame(), 'setPointerCapture').and.callFake(() => { captured = true })
    spyOn(frame(), 'hasPointerCapture').and.callFake(() => captured)
    drag('pointermove', 50, 50)
    expect(result().x).toBe(800)
    drag('pointerdown', 100, 100)
    drag('pointermove', 60, 100)
    // 40 of 400 pixels on screen: a tenth of the 800 the frame shows.
    expect(result().x).toBeCloseTo(880, 0)
    expect(result().y).toBeCloseTo(600, 0)
  })

  it('rotates by quarter turns', () => {
    press('Rotate')
    expect(result().turns).toBe(1)
    press('Rotate')
    expect(result().turns).toBe(2)
  })

  it('moves with the arrow keys and keeps every key from the board', () => {
    zoomTo(2)
    const boardKey = jasmine.createSpy('boardKey')
    document.addEventListener('keydown', boardKey)
    expect(key('ArrowRight').defaultPrevented).toBeTrue()
    expect(result().x).toBeGreaterThan(800)
    // On the slider the arrows belong to the zoom.
    expect(key('ArrowRight', zoom()).defaultPrevented).toBeFalse()
    key('Delete')
    key('Escape')
    document.removeEventListener('keydown', boardKey)
    expect(boardKey).not.toHaveBeenCalled()
    expect(cancelled).toBe(1)
  })

  it('cancels without framing anything', () => {
    press('Cancel')
    expect(cancelled).toBe(1)
    expect(framed).toBeUndefined()
  })
})

import { placeCard } from './place-card'

describe('placeCard', () => {
  const card = { width: 300, height: 200 }
  const screen = { width: 1400, height: 900 }
  const box = (left: number, top: number, width: number, height: number) => ({ left, top, width, height })

  it('stays beside the whole frame and level with the spot, on the side where it fits', () => {
    expect(placeCard(box(450, 400, 50, 30), box(400, 200, 500, 500), card, screen)).toEqual({ left: 914, top: 392 })
    expect(placeCard(box(850, 400, 50, 30), box(800, 200, 500, 500), card, screen)).toEqual({ left: 486, top: 392 })
  })

  it('goes over a spot with others beside it', () => {
    expect(placeCard(box(600, 840, 90, 30), box(600, 840, 90, 30), card, screen, { above: true })).toEqual({ left: 600, top: 626 })
  })

  it('keeps clear of where an arrow has to be dropped', () => {
    const frame = box(200, 200, 280, 300)
    const target = box(600, 150, 280, 300)
    expect(placeCard(box(470, 350, 20, 20), frame, card, screen).left).toBe(494)
    const { left, top } = placeCard(box(470, 350, 20, 20), frame, card, screen, { and: target })
    expect(left + card.width <= target.left || top >= target.top + target.height).toBeTrue()
  })

  it('never leaves the screen, however little room there is', () => {
    const { left, top } = placeCard(box(20, 20, 560, 360), box(20, 20, 560, 360), card, { width: 600, height: 400 })
    expect(left).toBe(288)
    expect(top).toBe(12)
  })
})

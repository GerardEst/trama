import { Framing, constrainFraming, drawFramed, framedSize, initialFraming, turnFraming } from './image-framing'

/** Red, green, blue and white quarters: top left, top right, bottom left and bottom right. */
function quarters(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')!
  const colours = ['#f00', '#0f0', '#00f', '#fff']
  colours.forEach((colour, index) => {
    context.fillStyle = colour
    context.fillRect((index % 2) * width / 2, Math.floor(index / 2) * height / 2, width / 2, height / 2)
  })
  return canvas
}

/** The colours in the corners of the frame, in the same order. */
function corners(picture: HTMLCanvasElement, framing: Framing): string {
  const canvas = document.createElement('canvas')
  canvas.width = 80
  canvas.height = 60
  const context = canvas.getContext('2d')!
  drawFramed(context, picture, framing)
  return [[5, 5], [75, 5], [5, 55], [75, 55]].map(([x, y]) => {
    const [red, green, , alpha] = context.getImageData(x, y, 1, 1).data
    if (alpha < 255) return 'empty'
    return red && green ? 'white' : red ? 'red' : green ? 'green' : 'blue'
  }).join(' ')
}

describe('image framing', () => {
  it('starts centred and filling the frame, for wide and tall pictures', () => {
    expect(framedSize({ width: 1600, height: 900 }, { turns: 0, zoom: 1 })).toEqual({ width: 1200, height: 900 })
    expect(framedSize({ width: 900, height: 1600 }, { turns: 0, zoom: 1 })).toEqual({ width: 900, height: 675 })
    expect(corners(quarters(160, 90), initialFraming({ width: 160, height: 90 }))).toBe('red green blue white')
  })

  it('turns the picture clockwise and comes back after four turns', () => {
    const picture = quarters(160, 90)
    let framing = initialFraming(picture)
    const seen = [1, 2, 3, 4].map(() => corners(picture, framing = turnFraming(picture, framing)))
    expect(seen).toEqual([
      'blue red white green',
      'white blue green red',
      'green white red blue',
      'red green blue white',
    ])
  })

  it('keeps the same point in the middle when it turns', () => {
    const picture = quarters(400, 400)
    const framing = constrainFraming(picture, { turns: 0, zoom: 4, x: 60, y: 100 })
    expect(corners(picture, framing)).toBe('red red red red')
    expect(corners(picture, turnFraming(picture, framing))).toBe('red red red red')
  })

  it('never leaves an empty edge, however far it is moved or zoomed', () => {
    const picture = quarters(160, 90)
    for (const turns of [0, 1, 2, 3]) {
      for (const [x, y] of [[-999, -999], [999, 999]]) {
        for (const zoom of [0, 1, 99]) {
          const framing = constrainFraming(picture, { turns, zoom, x, y })
          expect(framing.zoom).toBeGreaterThanOrEqual(1)
          expect(framing.zoom).toBeLessThanOrEqual(4)
          expect(corners(picture, framing)).not.toContain('empty')
        }
      }
    }
  })
})

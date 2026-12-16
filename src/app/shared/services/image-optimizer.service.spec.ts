import { initialFraming } from 'src/app/shared/utils/image-framing'
import { ImageOptimizerService } from './image-optimizer.service'

// A 64x32 picture, red on the left and blue on the right.
const HEIC = 'AAAAHGZ0eXBoZWljAAAAAG1pZjFoZWljbWlhZgAAAX1tZXRhAAAAAAAAACFoZGxyAAAAAAAAAABwaWN0AAAAAAAAAAAAAAAAAAAAACJpbG9jAAAAAERAAAEAAQAAAAABoQABAAAAAAAAAIUAAAAjaWluZgAAAAAAAQAAABVpbmZlAgAAAAABAABodmMxAAAAAA5waXRtAAAAAAABAAAA/WlwcnAAAADdaXBjbwAAAHZodmNDAQNwAAAAkAAAAAAAHvAA/P34+AAADwNgAAEAGEABDAH//wNwAAADAJAAAAMAAAMAHroCQGEAAQAqQgEBA3AAAAMAkAAAAwAAAwAeoCCBBZbq5Ka5uAhoMCAAAAMDIAAAAwAhYgABAAZEAcFzwIkAAAATY29scm5jbHgAAQANAAaAAAAAFGlzcGUAAAAAAAAAQAAAAEAAAAAoY2xhcAAAAEAAAAABAAAAIAAAAAEAAAAAAAAAAv///+AAAAACAAAAEHBpeGkAAAAAAwgICAAAABhpcG1hAAAAAAAAAAEAAQWBAgMFhAAAAI1tZGF0AAAAgSgBrwngOSMkv//6ZP//+RbuQ/jDkcF//kbVff5I5v/+83XURjWLKbUUn9Rn1fo85xViMcx1TQzHo5ZSM8UOMAKcZUQrIeVIwJBbKGjmwAHb4pnfya0pWsD287mtfDWciLacYdsuoiZO90wIrkQpMpR1j7QwupZ0awmEz3vA+FfkGA=='

const bytes = (base64: string) => Uint8Array.from(atob(base64), char => char.charCodeAt(0))

function paint(width: number, height: number, type: string, colour = 'rgb(220, 20, 20)'): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')!
  context.fillStyle = colour
  context.fillRect(0, 0, width, height)
  return new Promise(resolve => canvas.toBlob(blob => resolve(blob!), type))
}

async function size(blob: Blob) {
  const bitmap = await createImageBitmap(blob)
  return { width: bitmap.width, height: bitmap.height }
}

/** Safari ignores the WebP request and writes a PNG. */
function withoutWebpEncoder() {
  const toBlob = HTMLCanvasElement.prototype.toBlob
  spyOn(HTMLCanvasElement.prototype, 'toBlob').and.callFake(function (this: HTMLCanvasElement, done, type, quality) {
    toBlob.call(this, done, type === 'image/webp' ? 'image/png' : type, quality)
  })
}

describe('ImageOptimizerService', () => {
  let optimizer: ImageOptimizerService

  beforeEach(() => {
    optimizer = new ImageOptimizerService()
    spyOn(console, 'warn')
  })

  async function optimize(file: Blob) {
    const picture = (await optimizer.open(file))!
    return (await optimizer.encode(picture, initialFraming(picture)))!
  }

  it('stores a large picture as a 600 pixels wide WebP with the shape of the frame', async () => {
    const result = await optimize(await paint(1200, 800, 'image/png'))
    expect(result.type).toBe('image/webp')
    const { width, height } = await size(result)
    expect([width, height]).toEqual([600, 450])
  })

  it('does not enlarge a small picture', async () => {
    const { width, height } = await size(await optimize(await paint(40, 60, 'image/png')))
    expect([width, height]).toEqual([40, 30])
  })

  it('opens huge pictures at a size that is light to edit, in proportion', async () => {
    const picture = (await optimizer.open(await paint(4000, 3000, 'image/jpeg')))!
    expect(picture.width * picture.height).toBeLessThan(4_010_000)
    expect(picture.width / picture.height).toBeCloseTo(4 / 3, 2)
  })

  it('opens the HEIC photos of an iPhone, whatever type the system gives the file', async () => {
    for (const type of ['image/heic', '']) {
      const picture = (await optimizer.open(new File([bytes(HEIC)], 'IMG_0001.HEIC', { type })))!
      expect([picture.width, picture.height]).toEqual([64, 32])
      const context = picture.getContext('2d')!
      const [left, right] = [context.getImageData(10, 16, 1, 1).data, context.getImageData(54, 16, 1, 1).data]
      expect(left[0]).toBeGreaterThan(left[2] + 100)
      expect(right[2]).toBeGreaterThan(right[0] + 100)
    }
  })

  it('writes JPEG where the browser cannot write WebP, or PNG to keep transparency', async () => {
    const opaque = await paint(100, 100, 'image/png')
    const translucent = await paint(100, 100, 'image/png', 'rgba(220, 20, 20, 0.5)')
    withoutWebpEncoder()
    expect((await optimize(opaque)).type).toBe('image/jpeg')
    expect((await optimize(translucent)).type).toBe('image/png')
  })

  it('opens nothing for files that are not readable pictures', async () => {
    expect(await optimizer.open(new Blob(['not a picture'], { type: 'image/png' }))).toBeUndefined()
    expect(await optimizer.open(new Blob([]))).toBeUndefined()
    expect(await optimizer.open(new Blob([bytes(HEIC).slice(0, 200)], { type: 'image/heic' }))).toBeUndefined()
  })
})

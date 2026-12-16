import { Injectable } from '@angular/core'
import { FRAME_RATIO, Framing, drawFramed, framedSize } from 'src/app/shared/utils/image-framing'

/** The heaviest file an author can choose, 25 MB: the error message and the docs say so too. */
export const MAX_IMAGE_BYTES = 25_000_000

const MAX_WIDTH = 600
const QUALITY = 0.8
// Enough to zoom in without losing detail, and light enough to redraw while it is dragged.
const MAX_WORKING_PIXELS = 4_000_000
// Major brands of the HEIF family that carry HEVC pictures (AVIF has its own, and browsers open it).
const HEIC_BRANDS = ['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'hevm', 'hevs', 'mif1', 'msf1']

/** Opens the pictures authors choose and shrinks the part they frame, all in their own browser. */
@Injectable({ providedIn: 'root' })
export class ImageOptimizerService {
  /**
   * The picture, upright as its file says, ready to be framed. Resolves to undefined when the file
   * is not a picture that can be read.
   */
  async open(file: Blob): Promise<HTMLCanvasElement | undefined> {
    const native = await this.decodeNatively(file)
    if (native) return this.workingCopy(native, native.naturalWidth, native.naturalHeight)
    if (!await this.isHeic(file)) return undefined
    const heic = await this.decodeHeic(file)
    if (!heic) return undefined
    try {
      return this.workingCopy(heic, heic.width, heic.height)
    } finally {
      heic.close()
    }
  }

  /** The framed part of the picture, small enough to be stored. */
  async encode(picture: HTMLCanvasElement, framing: Framing): Promise<Blob | undefined> {
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(Math.min(MAX_WIDTH, framedSize(picture, framing).width)))
    canvas.height = Math.max(1, Math.round(canvas.width / FRAME_RATIO))
    const context = canvas.getContext('2d')
    if (!context) return undefined
    drawFramed(context, picture, framing)

    const webp = await this.toBlob(canvas, 'image/webp')
    if (webp?.type === 'image/webp') return webp
    // Browsers that cannot write WebP (Safari) answer with a PNG, too heavy for a photo.
    return this.toBlob(canvas, this.hasTransparency(context) ? 'image/png' : 'image/jpeg')
  }

  private async decodeNatively(file: Blob): Promise<HTMLImageElement | undefined> {
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.src = url
    try {
      await image.decode()
      return image.naturalWidth && image.naturalHeight ? image : undefined
    } catch {
      return undefined
    } finally {
      URL.revokeObjectURL(url)
    }
  }

  private async isHeic(file: Blob): Promise<boolean> {
    const header = new TextDecoder('latin1').decode(await file.slice(4, 12).arrayBuffer())
    return header.startsWith('ftyp') && HEIC_BRANDS.includes(header.slice(4))
  }

  /** Only Safari opens iPhone photos. The decoder is heavy, so it is downloaded when one needs it. */
  private async decodeHeic(file: Blob): Promise<ImageBitmap | undefined> {
    const { heicTo } = await import('heic-to')
    try {
      return await heicTo({ blob: file, type: 'bitmap' })
    } catch (error: unknown) {
      console.warn('Could not decode a HEIC image', error)
      return undefined
    }
  }

  private workingCopy(source: CanvasImageSource, width: number, height: number): HTMLCanvasElement | undefined {
    const scale = Math.min(1, Math.sqrt(MAX_WORKING_PIXELS / (width * height)))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(width * scale))
    canvas.height = Math.max(1, Math.round(height * scale))
    const context = canvas.getContext('2d')
    if (!context) return undefined
    context.imageSmoothingQuality = 'high'
    context.drawImage(source, 0, 0, canvas.width, canvas.height)
    return canvas
  }

  private toBlob(canvas: HTMLCanvasElement, type: string): Promise<Blob | undefined> {
    return new Promise(resolve => canvas.toBlob(blob => resolve(blob ?? undefined), type, QUALITY))
  }

  private hasTransparency(context: CanvasRenderingContext2D): boolean {
    const { data } = context.getImageData(0, 0, context.canvas.width, context.canvas.height)
    for (let alpha = 3; alpha < data.length; alpha += 4) {
      if (data[alpha] < 255) return true
    }
    return false
  }
}

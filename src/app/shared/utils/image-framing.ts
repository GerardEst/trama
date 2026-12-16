/** Every story image has this shape, which the board and the playground show whole. */
export const FRAME_RATIO = 4 / 3
export const MAX_FRAMING_ZOOM = 4

/** The part of a picture the author chose to show. */
export interface Framing {
  /** Clockwise quarter turns, from 0 to 3. */
  turns: number
  /** 1 fills the frame with as much of the picture as fits. */
  zoom: number
  /** The middle of the frame, in pixels of the picture once turned. */
  x: number
  y: number
}

interface Size {
  width: number
  height: number
}

function turnedSize({ width, height }: Size, turns: number): Size {
  return turns % 2 ? { width: height, height: width } : { width, height }
}

/** How much of the turned picture is inside the frame, in its own pixels. */
export function framedSize(picture: Size, { turns, zoom }: Pick<Framing, 'turns' | 'zoom'>): Size {
  const turned = turnedSize(picture, turns)
  const width = Math.min(turned.width, turned.height * FRAME_RATIO) / zoom
  return { width, height: width / FRAME_RATIO }
}

export function initialFraming({ width, height }: Size): Framing {
  return { turns: 0, zoom: 1, x: width / 2, y: height / 2 }
}

/** Keeps the zoom in range and the frame full: no empty edges. */
export function constrainFraming(picture: Size, framing: Framing): Framing {
  const zoom = clamp(framing.zoom, 1, MAX_FRAMING_ZOOM)
  const turned = turnedSize(picture, framing.turns)
  const framed = framedSize(picture, { turns: framing.turns, zoom })
  return {
    turns: framing.turns,
    zoom,
    x: clamp(framing.x, framed.width / 2, turned.width - framed.width / 2),
    y: clamp(framing.y, framed.height / 2, turned.height - framed.height / 2),
  }
}

/** A quarter turn clockwise that keeps the same point of the picture in the middle. */
export function turnFraming(picture: Size, framing: Framing): Framing {
  const { height } = turnedSize(picture, framing.turns)
  return constrainFraming(picture, {
    ...framing,
    turns: (framing.turns + 1) % 4,
    x: height - framing.y,
    y: framing.x,
  })
}

/** Fills the canvas, which must have the shape of the frame, with the framed picture. */
export function drawFramed(context: CanvasRenderingContext2D, picture: HTMLCanvasElement, framing: Framing) {
  const { width, height } = context.canvas
  const turned = turnedSize(picture, framing.turns)
  const scale = width / framedSize(picture, framing).width
  context.resetTransform()
  context.clearRect(0, 0, width, height)
  context.imageSmoothingQuality = 'high'
  context.translate(width / 2, height / 2)
  context.scale(scale, scale)
  context.translate(turned.width / 2 - framing.x, turned.height / 2 - framing.y)
  context.rotate(framing.turns * Math.PI / 2)
  context.drawImage(picture, -picture.width / 2, -picture.height / 2)
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

export interface Box {
  top: number
  left: number
  width: number
  height: number
}
interface Size {
  width: number
  height: number
}

const GAP = 14
const MARGIN = 12

const overlaps = (a: Box, b: Box) =>
  a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height

/**
 * Where a card fits on screen without covering what it talks about: beside `frame` and level with
 * `spot`, or else over or under it. `and` is something else that should stay in sight.
 */
export function placeCard(spot: Box, frame: Box, card: Size, viewport: Size, { and, above }: { and?: Box; above?: boolean } = {}): { top: number; left: number } {
  const clamp = (value: number, size: number, limit: number) => Math.max(MARGIN, Math.min(value, limit - MARGIN - size))
  const level = clamp(spot.top - 8, card.height, viewport.height)
  const along = clamp(spot.left, card.width, viewport.width)
  const backwards = clamp(spot.left + spot.width - card.width, card.width, viewport.width)
  const over = { top: frame.top - GAP - card.height, left: along }
  const under = { top: frame.top + frame.height + GAP, left: along }
  const places = [
    ...(above ? [over] : []),
    { top: level, left: frame.left + frame.width + GAP },
    { top: level, left: frame.left - GAP - card.width },
    over,
    under,
    { ...over, left: backwards },
    { ...under, left: backwards },
    { top: spot.top + spot.height + GAP, left: along },
    { top: spot.top - GAP - card.height, left: along },
  ].filter(({ top, left }) =>
    top >= MARGIN && left >= MARGIN && top + card.height <= viewport.height - MARGIN && left + card.width <= viewport.width - MARGIN)
  return places.find((place) => !and || !overlaps({ ...place, ...card }, and)) ?? places[0] ??
    { top: level, left: clamp(frame.left + frame.width + GAP, card.width, viewport.width) }
}

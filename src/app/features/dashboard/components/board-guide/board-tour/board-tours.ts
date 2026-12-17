import type { TranslationKey } from 'src/app/core/i18n/i18n.types'
import type { node } from 'src/app/core/interfaces/interfaces'
import type { GUIDES } from '../board-guide-progress.service'

/** The step that links to the answers needs no more than its text and its video. */
export type TourStep = Exclude<(typeof GUIDES)['advanced'][number], 'toAnswers'>
type TextOf<K> = K extends `dashboard.boardGuide.tour.${infer Text}.title` ? Text : never
export type TourText = TextOf<TranslationKey>

/** What a tour points at in the open story. */
export interface TourCast {
  /** The node an arrow has to reach. */
  target?: string
  /** The answer the author works on, and the node it is in. */
  answer?: string
  answerNode?: string
  /** An answer that already reaches the target, and its node. */
  joined?: string
  joinedNode?: string
}

export interface TourStop {
  /** Where it points and what it says there: the first one on screen counts. */
  spots: readonly { at: (cast: TourCast) => string; text: TourText }[]
  /** The node it is in, which the board brings into view. */
  node?: keyof TourCast
  /** What the card stays beside, so it leaves all of it in sight. Without it, only its spot. */
  beside?: string
  /** Over its spot rather than beside it, where its neighbours are. */
  above?: boolean
  /** Something else to mark: where an arrow has to be dropped. */
  and?: (cast: TourCast) => string
  /** Clicking its spot is what brings the next stop, so the author or the tour can do it. */
  opens?: boolean
  /** It explains a window, and means nothing once that closes. */
  inWindow?: boolean
  /** Its spot is the button that saves the window, which finishing the tour clicks too. */
  saves?: boolean
}

const targetNode = ({ target }: TourCast) => `polo-board .node[data-board-join-node="${target}"]`
const arrowOf = (answer?: string) => `polo-board [data-board-origin="${answer}"]`
const answerArrow = ({ answer }: TourCast) => arrowOf(answer)
const to = (selector: string) => () => selector

function windowStops(step: 'events' | 'requirements', item: 'event' | 'requirement', frame: string): TourStop[] {
  const inWindow = { beside: frame, inWindow: true }
  return [
    {
      spots: [{ at: ({ answer }) => `polo-board polo-answer:has([data-board-origin="${answer}"]) .answer__menuTrigger`, text: `${step}.options` }],
      node: 'answerNode', beside: '.node', opens: true,
    },
    { spots: [{ at: to(`polo-board [data-tour="${item}"]`), text: `${step}.add` }], beside: '.answer__menu', opens: true },
    { spots: [{ at: to(`${frame} ${frame}__typeOptions`), text: `${step}.type` }], ...inWindow },
    { spots: [{ at: to(`${frame} polo-selector`), text: `${step}.which` }], ...inWindow },
    {
      // What is asked here depends on the type the author chose.
      spots: [
        { at: to(`${frame} .eventDetail__input[type="number"]`), text: `${step}.amount` },
        { at: to(`${frame} .eventDetail__switchRow`), text: `${step}.state` },
        ...(step === 'events' ? [{ at: to(`${frame} .eventDetail__input[type="text"]`), text: 'events.property' as const }] : []),
      ],
      ...inWindow,
    },
    { spots: [{ at: to(`${frame} ${frame}__button--primary`), text: `${step}.save` }], ...inWindow, saves: true },
  ]
}

/** A narrow board hides these buttons and keeps one that lists the same nodes. */
const nodeTypeStop = (type: 'content' | 'text' | 'distributor' | 'end'): TourStop => ({
  spots: [
    { at: to(`polo-board-controls .create[data-node-type="${type}"]`), text: `nodeTypes.${type}` },
    { at: to('polo-board-controls polo-basic-button.createMenu'), text: `nodeTypes.${type}` },
  ],
  above: true,
})

/** The steps of the advanced guide, one thing at a time and over the board itself. */
export const TOURS: Record<TourStep, readonly TourStop[]> = {
  nodeTypes: [nodeTypeStop('content'), nodeTypeStop('text'), nodeTypeStop('distributor'), nodeTypeStop('end')],
  events: windowStops('events', 'event', '.addEvent'),
  requirements: windowStops('requirements', 'requirement', '.addRequirement'),
  merge: [
    { spots: [{ at: ({ joined }) => arrowOf(joined), text: 'merge.origin' }], node: 'joinedNode', beside: '.node' },
    { spots: [{ at: targetNode, text: 'merge.target' }], node: 'target' },
    { spots: [{ at: answerArrow, text: 'merge.drag' }], node: 'answerNode', beside: '.node', and: targetNode },
  ],
}

/**
 * What a tour can point at in this story, starting with the nodes in view. Nothing while the story
 * lacks what the step is about.
 */
export function castFor(step: TourStep, nodes: readonly node[], inView: (nodeId: string) => boolean = () => false): TourCast | undefined {
  if (step === 'nodeTypes') return {}
  const answers = nodes
    .flatMap(({ id, type, answers }) => (type === 'content' ? answers ?? [] : []).map(({ id: answer, join = [] }) => ({ answer, node: id, join })))
    .sort((a, b) => Number(inView(b.node)) - Number(inView(a.node)))
  if (step === 'merge') {
    // An arrow nobody has used yet is the natural one to drag.
    const free = [...answers].sort((a, b) => Number(!!a.join.length) - Number(!!b.join.length))
    for (const { answer: joined, node: joinedNode, join } of answers) {
      const target = join.find(({ node: id }) => id !== joinedNode && nodes.some((node) => node.id === id))?.node
      const other = target && free.find(({ answer, node, join }) => answer !== joined && node !== target && !join.some(({ node }) => node === target))
      if (other) return { target, joined, joinedNode, answer: other.answer, answerNode: other.node }
    }
    return undefined
  }
  return answers.length ? { answer: answers[0].answer, answerNode: answers[0].node } : undefined
}

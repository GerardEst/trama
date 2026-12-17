import { Injectable, computed, inject, signal } from '@angular/core'
import { ActiveStoryService } from 'src/app/shared/services/active-story.service'
import { storyPlainText } from 'src/app/shared/utils/story-html'
import type { node, tree } from 'src/app/core/interfaces/interfaces'

/** The steps of each guide: a first story, in the order it is made, and what makes it react to the player. */
export const GUIDES = {
  basics: ['start', 'text', 'answers', 'join', 'preview', 'share'],
  advanced: ['nodeTypes', 'events', 'requirements', 'toAnswers', 'merge'],
} as const
export type Guide = keyof typeof GUIDES
export type GuideStep = (typeof GUIDES)[Guide][number]
/** What the story itself does not show, such as an explanation already read, so it is remembered for each story. */
export type RememberedStep = Extract<GuideStep, 'preview' | 'share' | 'nodeTypes' | 'merge'>

const REMEMBERED_KEY = 'polo-board-guide-steps'

const hasText = (html?: string) => !!html && !!storyPlainText(html).trim()

function readRemembered(): Record<string, RememberedStep[]> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(REMEMBERED_KEY) ?? '{}')
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
    return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, RememberedStep[]] => Array.isArray(entry[1])))
  } catch {
    return {}
  }
}

/** Whether two connections lead to the same node, whatever they come from. Start does not count. */
function pathsMeet(nodes: readonly node[]): boolean {
  const reached = new Set<string>()
  return nodes
    .flatMap((node) => [node, ...(node.answers ?? []), ...(node.conditions ?? []), ...(node.fallbackCondition ? [node.fallbackCondition] : [])])
    .flatMap((origin) => origin.join ?? [])
    .some(({ node }) => reached.has(node) || !reached.add(node))
}

function stepsInTree({ nodes }: tree): GuideStep[] {
  const answers = nodes.flatMap((node) => node.answers ?? [])
  const found: Partial<Record<GuideStep, boolean>> = {
    text: nodes.some((node) => node.type !== 'group' && hasText(node.text)),
    answers: answers.some((answer) => hasText(answer.text)),
    join: answers.some((answer) => answer.join?.length),
    events: [...nodes, ...answers].some((item) => item.events?.length),
    requirements: answers.some((answer) => answer.requirements?.length),
    toAnswers: [...nodes, ...answers].some((origin) => origin.join?.some((join) => join.toAnswer)),
    merge: pathsMeet(nodes),
    nodeTypes: nodes.some((node) => node.type === 'text' || node.type === 'distributor' || node.type === 'end'),
  }
  return (Object.keys(found) as GuideStep[]).filter((step) => found[step])
}

/** How far the open story has got in the guides: read from the story, so undoing a step undoes it here too. */
@Injectable({ providedIn: 'root' })
export class BoardGuideProgressService {
  private readonly activeStory = inject(ActiveStoryService)
  private readonly remembered = signal(readRemembered())

  readonly done = computed<ReadonlySet<GuideStep>>(() => new Set<GuideStep>([
    ...(this.activeStory.initialNode() ? ['start' as const] : []),
    ...stepsInTree(this.activeStory.entireTree()),
    ...(this.remembered()[this.activeStory.storyId()] ?? []),
  ]))

  /** The first step left to do in a guide; none once it is finished. */
  current(guide: Guide): GuideStep | undefined {
    return GUIDES[guide].find((step) => !this.done().has(step))
  }

  complete(step: RememberedStep) {
    const storyId = this.activeStory.storyId()
    const steps = this.remembered()[storyId] ?? []
    if (!storyId || steps.includes(step)) return
    const remembered = { ...this.remembered(), [storyId]: [...steps, step] }
    this.remembered.set(remembered)
    try {
      localStorage.setItem(REMEMBERED_KEY, JSON.stringify(remembered))
    } catch {
      // The step stays done until the page is reloaded.
    }
  }
}

import { castFor, TOURS, TourStep } from './board-tours'
import { GUIDES } from '../board-guide-progress.service'
import type { node } from 'src/app/core/interfaces/interfaces'

describe('castFor', () => {
  const content = (id: string, ...joins: (string | undefined)[]): node => ({
    id, type: 'content', left: 0, top: 0,
    answers: joins.map((join, index) => ({ id: `${id}_answer_${index}`, ...(join ? { join: [{ node: join }] } : {}) })),
  })

  const steps = Object.keys(TOURS) as TourStep[]

  it('has a tour for the steps of the advanced guide, except the link to the answers', () => {
    expect(steps).toEqual(GUIDES.advanced.filter((step) => step !== 'toAnswers') as TourStep[])
  })

  it('finds nothing to point at in a story without answers, except the buttons that create nodes', () => {
    const nodes = [content('node_0')]
    expect(steps.filter((step) => castFor(step, nodes))).toEqual(['nodeTypes'])
  })

  it('prefers an answer in view', () => {
    const nodes = [content('node_0', undefined), content('node_1', undefined)]
    expect(castFor('events', nodes)?.answer).toBe('node_0_answer_0')
    expect(castFor('events', nodes, (id) => id === 'node_1')).toEqual({ answer: 'node_1_answer_0', answerNode: 'node_1' })
  })

  it('joins a second path only where a first one arrives', () => {
    expect(castFor('merge', [content('node_0', undefined, undefined)])).toBeUndefined()
    expect(castFor('merge', [content('node_0', 'node_1'), content('node_1')])).toBeUndefined()
    // A connection to a node that no longer exists is not a path.
    expect(castFor('merge', [content('node_0', 'node_9', undefined)])).toBeUndefined()
    // An arrow still free goes before one in use.
    expect(castFor('merge', [content('node_0', 'node_1', 'node_2', undefined), content('node_1'), content('node_2')])?.answer).toBe('node_0_answer_2')
    expect(castFor('merge', [content('node_0', 'node_1', undefined), content('node_1', undefined)])).toEqual({
      target: 'node_1', joined: 'node_0_answer_0', joinedNode: 'node_0', answer: 'node_0_answer_1', answerNode: 'node_0',
    })
  })
})

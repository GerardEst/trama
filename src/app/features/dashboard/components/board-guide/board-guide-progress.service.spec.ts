import { TestBed } from '@angular/core/testing'

import { BoardGuideProgressService } from './board-guide-progress.service'
import { ActiveStoryService } from 'src/app/shared/services/active-story.service'
import type { node } from 'src/app/core/interfaces/interfaces'

const KEY = 'polo-board-guide-steps'

describe('BoardGuideProgressService', () => {
  let previous: string | null
  const load = (id: string, nodes: node[] = [], targetNodeId?: string) =>
    TestBed.inject(ActiveStoryService).load(id, 'Story', { nodes, entryPoint: { left: 0, top: 0, targetNodeId } })
  const content = (extra: Partial<node> = {}): node => ({ id: 'node_0', type: 'content', left: 0, top: 0, ...extra })
  const done = () => Array.from(TestBed.inject(BoardGuideProgressService).done()).sort()

  beforeEach(() => {
    previous = localStorage.getItem(KEY)
    localStorage.removeItem(KEY)
  })

  afterEach(() => {
    if (previous === null) localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, previous)
  })

  it('follows the story from an empty board to a connected answer, and back when a step is undone', () => {
    const progress = TestBed.inject(BoardGuideProgressService)
    load('story-1')
    expect(progress.current('basics')).toBe('start')
    load('story-1', [content()], 'node_0')
    expect(progress.current('basics')).toBe('text')
    // What an emptied editor leaves behind is not text yet, nor is an answer nobody has written.
    load('story-1', [content({ text: '<p> </p>', answers: [{ id: 'answer_0_0', text: '' }] })], 'node_0')
    expect(progress.current('basics')).toBe('text')
    load('story-1', [content({ text: '<p>Dawn</p>', answers: [{ id: 'answer_0_0', text: '' }] })], 'node_0')
    expect(progress.current('basics')).toBe('answers')
    load('story-1', [content({ text: '<p>Dawn</p>', answers: [{ id: 'answer_0_0', text: 'Go' }] })], 'node_0')
    expect(progress.current('basics')).toBe('join')
    load('story-1', [content({ text: '<p>Dawn</p>', answers: [{ id: 'answer_0_0', text: 'Go', join: [{ node: 'node_1' }] }] })], 'node_0')
    expect(progress.current('basics')).toBe('preview')
    load('story-1', [content()], 'node_0')
    expect(progress.current('basics')).toBe('text')
  })

  it('keeps a step done ahead of its turn without skipping the ones before it', () => {
    load('story-1', [content({ text: 'Dawn' })])
    expect(done()).toEqual(['text'])
    expect(TestBed.inject(BoardGuideProgressService).current('basics')).toBe('start')
  })

  it('finds in the story what the advanced guide asks for', () => {
    const answer = (index: number, extra = {}) => ({ id: `answer_0_${index}`, ...extra })
    load('story-1', [content({ answers: [answer(0, { join: [{ node: 'node_1' }] })] })])
    expect(done()).toEqual(['join'])
    const progress = TestBed.inject(BoardGuideProgressService)
    expect(progress.current('advanced')).toBe('nodeTypes')
    // Reading about the kinds of node counts, though the story has none of them.
    progress.complete('nodeTypes')
    expect(progress.current('advanced')).toBe('events')
    load('story-2', [content({ events: [{ action: 'alterStat', target: 'stat_1', amount: '1' }] as node['events'] })])
    expect(done()).toEqual(['events'])
    load('story-2', [content({ answers: [answer(0, { requirements: [{ target: 'stat_1', type: 'stat', amount: 1 }] })] })])
    expect(done()).toEqual(['requirements'])
    load('story-2', [content({ answers: [answer(0, { join: [{ node: 'node_1', toAnswer: true }] })] })])
    expect(done()).toEqual(['join', 'toAnswers'])
    // Two answers that meet, but not one that leads to two places.
    load('story-2', [content({ answers: [answer(0, { join: [{ node: 'node_1' }, { node: 'node_2' }] })] })])
    expect(done()).toEqual(['join'])
    load('story-2', [content({ answers: [answer(0, { join: [{ node: 'node_1' }] }), answer(1, { join: [{ node: 'node_1' }] })] })])
    expect(done()).toEqual(['join', 'merge'])
    load('story-2', [content(), { id: 'node_1', type: 'end', left: 0, top: 0 }])
    expect(done()).toEqual(['nodeTypes'])
  })

  it('remembers previewing and sharing for each story', () => {
    const progress = TestBed.inject(BoardGuideProgressService)
    load('story-1')
    progress.complete('preview')
    progress.complete('preview')
    progress.complete('share')
    expect(done()).toEqual(['preview', 'share'])
    load('story-2')
    expect(done()).toEqual([])
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual({ 'story-1': ['preview', 'share'] })
  })

  it('starts from nothing when what was stored is not readable', () => {
    localStorage.setItem(KEY, '{broken')
    load('story-1')
    expect(done()).toEqual([])
  })
})

import { expect, Page, test } from '@playwright/test'
import { environment } from '../../src/environments/environment'
import { consentAnswered } from '../consent-answered'

// Synthetic credentials and intercepted requests only; no real project writes.
const [{ origin, localStorage: answered }] = consentAnswered.origins
test.use({
  storageState: {
    cookies: [],
    origins: [{ origin, localStorage: answered.filter(({ name }) => name !== 'polo-board-guide') }],
  },
})

async function openStory(page: Page, { nodes = [], guide, developed = false }: { nodes?: { id: string }[]; guide?: string; developed?: boolean } = {}) {
  const storyId = '00000000-0000-4000-8000-000000000082'
  const user = { id: '00000000-0000-4000-8000-000000000081', email: 'guide-test@example.com', aud: 'authenticated', role: 'authenticated' }
  const authKey = `sb-${new URL(environment.apiUrl).hostname.split('.')[0]}-auth-token`
  await page.addInitScript(({ authKey, user, storyId, guide }) => {
    const expiresAt = Math.floor(Date.now() / 1000) + 3600
    const token = `${btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))}.${btoa(JSON.stringify({ sub: user.id, exp: expiresAt, role: 'authenticated' }))}.invalid-test-signature`
    localStorage.setItem(authKey, JSON.stringify({
      access_token: token, refresh_token: 'guide-test-refresh', token_type: 'bearer',
      expires_at: expiresAt, expires_in: 3600, user,
    }))
    localStorage.setItem('polo-id', storyId)
    localStorage.setItem('polo-lang', 'en')
    localStorage.setItem('polo-theme', 'light')
    if (guide) localStorage.setItem('polo-board-guide-level', guide)
  }, { authKey, user, storyId, guide })
  await page.route(`${environment.apiUrl}/**`, async route => {
    const request = route.request()
    const { pathname: path, searchParams } = new URL(request.url())
    if (path === '/auth/v1/user') await route.fulfill({ json: user })
    else if (path === '/rest/v1/profiles') await route.fulfill({ json: [{ subscription_status: 'active', plan: 'pro', user_name: 'Test author' }] })
    else if (searchParams.has('tree->nodes->3')) await route.fulfill({ json: developed ? [{ id: storyId }] : [] })
    else if (path === '/rest/v1/stories' && request.method() === 'PATCH') await route.fulfill({ json: { id: storyId } })
    else if (path === '/rest/v1/stories') await route.fulfill({ json: [{
      id: storyId, name: 'New story', tree: { nodes, refs: {}, entryPoint: { left: 5000, top: 5000, targetNodeId: nodes[0]?.id } },
      tracking: false, sharing: false, tapLink: false, cumulativeMode: false, footer: {}, custom_id: null,
    }] })
    else await route.abort()
  })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/board')
}

test('a new story opens with the guide under its actions and the project closed, and the guide follows the author to the end (mocked backend)', async ({ page }) => {
  await openStory(page)

  const guide = page.getByRole('region', { name: 'Getting started', exact: true })
  await expect(guide).toBeVisible()
  await expect(page.locator('#story-panel')).toBeHidden()
  const box = (await guide.boundingBox())!
  const actions = (await page.locator('polo-board-actions .actions').boundingBox())!
  const view = (await page.locator('polo-board-controls .controls--end').boundingBox())!
  expect(box.y).toBeGreaterThan(actions.y + actions.height)
  // Exactly as wide as the menu above it.
  expect(box.x).toBeCloseTo(actions.x, 0)
  expect(box.width).toBeCloseTo(actions.width, 0)
  expect(box.y + box.height).toBeLessThan(view.y)
  // The video is there and plays by itself.
  await expect.poll(() => guide.locator('video').evaluate((video: HTMLVideoElement) => !video.paused && video.currentTime > 0)).toBe(true)

  // Doing what it says, with the guide open, gives the story its first node.
  const port = (await page.locator('polo-entry-point [data-board-origin]').boundingBox())!
  await page.mouse.move(port.x + port.width / 2, port.y + port.height / 2)
  await page.mouse.down()
  await page.mouse.move(port.x + 60, port.y + 150, { steps: 10 })
  await page.mouse.up()
  await expect(page.locator('polo-node')).toHaveCount(1)
  await expect(page.locator('polo-entry-point').getByRole('status')).toHaveCount(0)

  // It moves on by itself with the story, and any step opens with a click.
  const open = guide.locator('button[aria-expanded="true"]')
  await expect(open).toHaveText('Add text')
  await guide.getByRole('button', { name: 'Share', exact: true }).click()
  await expect(open).toHaveText('Share')
  const node = page.locator('polo-node')
  await node.locator('polo-rich-text-field').first().click()
  await page.keyboard.type('You reach the island at dawn.')
  // It does not change while they write: leaving the field is what saves the text and moves it on.
  await page.mouse.click(300, 600)
  await expect(open).toHaveText('Add answers')
  await node.getByRole('button', { name: 'Add answer', exact: true }).click()
  await node.locator('polo-answer polo-rich-text-field').click()
  await page.keyboard.type('Explore the beach')
  await page.mouse.click(300, 600)
  await expect(open).toHaveText('Connect an answer to the next node')
  const answer = (await node.locator('[data-board-origin^="answer"]').boundingBox())!
  await page.mouse.move(answer.x + answer.width / 2, answer.y + answer.height / 2)
  await page.mouse.down()
  await page.mouse.move(400, 500, { steps: 10 })
  await page.mouse.up()
  await expect(node).toHaveCount(2)
  await expect(open).toHaveText('Preview')
  await page.locator('polo-board-actions').getByRole('button', { name: 'Preview', exact: true }).click()
  await page.getByRole('button', { name: 'Close preview', exact: true }).click()
  await expect(open).toHaveText('Share')
  await page.locator('polo-board-actions').getByRole('button', { name: 'Share', exact: true }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(guide.getByRole('status')).toHaveText('6 of 6 done')
  await expect(guide).toContainText('That’s it!')
  // The advanced guide follows, and the docs after it.
  await guide.getByRole('button', { name: 'Go to the advanced guide' }).click()
  const advanced = page.getByRole('region', { name: 'Advanced guide', exact: true })
  await expect(advanced.locator('button[aria-expanded="true"]')).toHaveText('Get to know the kinds of node')
  await page.locator('polo-board-controls').getByRole('button', { name: 'End', exact: true }).click()
  await expect(advanced.getByRole('status')).toHaveText('1 of 5 done')
  await expect(advanced.locator('button[aria-expanded="true"]')).toHaveText('Remember with events')
  await expect(advanced.getByRole('link', { name: /Documentation/ })).toHaveAttribute('href', /docs\/features$/)
  await advanced.getByRole('button', { name: /Getting started/ }).click()

  // Closed, it stays closed until the help brings it back.
  await guide.getByRole('button', { name: 'Close the guide', exact: true }).click()
  await expect(guide).toHaveCount(0)
  await page.reload()
  await expect(page.locator('polo-entry-point')).toBeVisible()
  await expect(guide).toHaveCount(0)
  await page.getByRole('button', { name: 'Keyboard shortcuts', exact: true }).click()
  await page.getByRole('button', { name: 'Getting started', exact: true }).click()
  await expect(guide).toBeVisible()
  await expect(page.locator('.shortcuts')).toBeHidden()
})

test('authors with a developed story start without the guide (mocked backend)', async ({ page }) => {
  await openStory(page, { developed: true })
  await expect(page.locator('polo-entry-point')).toBeVisible()
  await expect.poll(() => page.evaluate(() => localStorage.getItem('polo-board-guide'))).toBe('closed')
  await expect(page.locator('polo-board-guide')).toHaveCount(0)
})

// Playwright scrolls the whole app to reach a button that is still sliding in.
const withoutMotion = (page: Page) => page.emulateMedia({ reducedMotion: 'reduce' })

const ISLAND = [
  { id: 'node_0', type: 'content', left: 5200, top: 5000, text: '<p>You reach the island.</p>', answers: [
    { id: 'answer_0_0', text: 'Explore the beach', join: [{ node: 'node_1' }] },
    { id: 'answer_0_1', text: 'Enter the cave' },
  ] },
  { id: 'node_1', type: 'content', left: 5650, top: 5080, text: '<p>The sand is cold.</p>', answers: [{ id: 'answer_1_0', text: 'Go back' }] },
]

test('the advanced guide explains the event window over it, field by field, and saves the event at the end (mocked backend)', async ({ page }) => {
  await withoutMotion(page)
  await openStory(page, { nodes: ISLAND, guide: 'advanced' })
  const guide = page.getByRole('region', { name: 'Advanced guide', exact: true })
  const card = page.locator('polo-board-tour').getByRole('dialog')
  const next = card.getByRole('button', { name: 'Next', exact: true })
  const eventWindow = page.getByRole('dialog', { name: 'Add event', exact: true }).and(page.locator('.addEvent'))

  // First the kinds of node. Reading about them to the end is enough to go on.
  const done = card.getByRole('button', { name: 'Got it', exact: true })
  await guide.getByRole('button', { name: 'Do it step by step' }).click()
  for (const kind of ['Choice', 'Free text', 'Distributor']) {
    await expect(card.getByRole('heading')).toHaveText(kind)
    await next.click()
  }
  await expect(card).toContainText('right-click the board')
  await done.click()
  await expect(guide.locator('button[aria-expanded="true"]')).toHaveText('Remember with events')
  await expect(guide.getByRole('status')).toHaveText('1 of 5 done')

  await guide.getByRole('button', { name: 'Do it step by step' }).click()
  await expect(card).toContainText('The options of the answer')
  await expect(next).toBeFocused()
  // It opens the menu and the window it talks about, which stay open behind the card.
  await next.click()
  await expect(card).toContainText('2 of 6')
  await expect(page.getByRole('menuitem', { name: 'Add event' })).toBeVisible()
  await next.click()
  await expect(card).toContainText('First, what to remember')
  await expect(eventWindow).toBeVisible()
  await expect(next).toBeFocused()
  const box = (await card.boundingBox())!
  const frame = (await eventWindow.boundingBox())!
  expect(box.x + box.width <= frame.x || box.x >= frame.x + frame.width).toBe(true)

  await next.click()
  await expect(card).toContainText('Give it a name')
  const search = page.locator('#option-search')
  const selector = eventWindow.locator('polo-selector button').first()
  await selector.click()
  await expect(search).toBeVisible()
  // Going on closes the list, which would cover the next field, but not the window.
  await next.click()
  await expect(search).toBeHidden()
  await expect(eventWindow).toBeVisible()
  await expect(card).toContainText('With 1, the player gets a coin')
  // It explains the field of the type the author chooses.
  await eventWindow.getByRole('button', { name: /^Condition/ }).click()
  await expect(card).toContainText('Give it or take it away')
  await eventWindow.getByRole('button', { name: /^Property/ }).click()
  await expect(card).toContainText('Which text is saved')
  await eventWindow.getByRole('button', { name: /^Stat/ }).click()
  await card.getByRole('button', { name: 'Back', exact: true }).click()
  await expect(card).toContainText('Give it a name')

  // Finishing saves the event. Until it can be saved, it goes back to what is missing.
  await next.click()
  await next.click()
  await expect(card).toContainText('Save it')
  await done.click()
  await expect(card).toContainText('Give it a name')
  await expect(selector).toBeFocused()
  await selector.click()
  await search.fill('coins')
  await search.press('Enter')
  await next.click()
  await next.click()
  await done.click()
  await expect(card).toContainText('With 1, the player gets a coin')
  await expect(eventWindow.locator('input[type="number"]')).toBeFocused()
  await page.keyboard.type('1')
  await next.click()
  await expect(page.locator('polo-node-event')).toHaveCount(0)
  await done.click()
  await expect(page.locator('polo-node-event')).toHaveCount(1)
  await expect(eventWindow).toHaveCount(0)
  await expect(card).toHaveCount(0)
  await expect(guide.locator('button[aria-expanded="true"]')).toHaveText('Ask for requirements')
})

test('the explanation comes by itself when the author opens the window, and not again once they leave it (mocked backend)', async ({ page }) => {
  await withoutMotion(page)
  await openStory(page, { nodes: ISLAND, guide: 'advanced' })
  const card = page.locator('polo-board-tour').getByRole('dialog')
  const eventWindow = page.locator('.addEvent')
  const openWindow = async () => {
    await page.locator('polo-answer .answer__menuTrigger').first().click()
    await page.getByRole('menuitem', { name: 'Add event' }).click()
    await expect(eventWindow).toBeVisible()
  }
  await openWindow()
  await expect(card).toContainText('First, what to remember')
  // Closing the window takes its explanation away.
  await eventWindow.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(card).toHaveCount(0)
  await openWindow()
  await card.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(card).toContainText('Give it a name')
  // Escape in the card leaves the explanation, not the window.
  await page.keyboard.press('Escape')
  await expect(card).toHaveCount(0)
  await expect(eventWindow).toBeVisible()
  await eventWindow.getByRole('button', { name: 'Cancel', exact: true }).click()
  await openWindow()
  await page.waitForTimeout(300)
  await expect(card).toHaveCount(0)
})

test('the board stays still when the author opens the window of a node and the answers are elsewhere (mocked backend)', async ({ page }) => {
  await withoutMotion(page)
  await openStory(page, { guide: 'advanced', nodes: [
    { id: 'node_0', type: 'content', left: 5200, top: 5000, text: '<p>You reach the island.</p>', answers: [] },
    { id: 'node_1', type: 'content', left: 8000, top: 8000, text: '<p>The sand is cold.</p>', answers: [{ id: 'answer_1_0', text: 'Go back' }] },
  ] as { id: string }[] })
  const card = page.locator('polo-board-tour').getByRole('dialog')
  const node = page.locator('.node[data-board-join-node="node_0"]')
  await node.locator('polo-anchored-popover button').first().click()
  const before = (await node.boundingBox())!
  await page.locator('polo-node-options').getByText('Add event').click()
  await expect(card).toContainText('First, what to remember')
  await page.waitForTimeout(500)
  expect(await node.boundingBox()).toEqual(before)
  await expect(page.locator('.addEvent')).toBeInViewport()
})

test('the tour leaves when a modal opens (mocked backend)', async ({ page }) => {
  await withoutMotion(page)
  await openStory(page, { nodes: ISLAND, guide: 'advanced' })
  await page.getByRole('button', { name: 'Do it step by step' }).click()
  await expect(page.locator('polo-board-tour .card')).toBeVisible()
  await page.locator('polo-board-actions').getByRole('button', { name: 'Share', exact: true }).click()
  await expect(page.locator('polo-board-tour')).toHaveCount(0)
})

test('the advanced guide points at the arrow to drag and where to drop it, and ends when it is done (mocked backend)', async ({ page }) => {
  await withoutMotion(page)
  await openStory(page, { nodes: ISLAND, guide: 'advanced' })
  const guide = page.getByRole('region', { name: 'Advanced guide', exact: true })
  const card = page.locator('polo-board-tour').getByRole('dialog')
  const step = guide.locator('[data-step="merge"]')
  await step.getByRole('button', { name: 'Join paths in one node' }).click()
  await step.getByRole('button', { name: 'Do it step by step' }).click()
  await expect(card).toContainText('A path you already have')
  await card.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(card).toContainText('Where they meet')
  await card.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(card).toContainText('Now, join another path')

  // The board brings the arrow into view before it can be dragged.
  const arrow = page.locator('[data-board-origin="answer_0_1"]')
  let last = ''
  await expect.poll(async () => {
    const now = JSON.stringify(await arrow.boundingBox())
    const still = now === last
    last = now
    return still
  }).toBe(true)
  const from = (await arrow.boundingBox())!
  const to = (await page.locator('.node[data-board-join-node="node_1"]').boundingBox())!
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 10 })
  await page.mouse.up()
  await expect(card).toHaveCount(0)
  await expect(step).toHaveClass(/step--done/)
})

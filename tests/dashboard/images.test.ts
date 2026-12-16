import { expect, Page, test } from '@playwright/test'
import { environment } from '../../src/environments/environment'
import { consentAnswered } from '../consent-answered'

// All Supabase requests are mocked; no real account is required.
test.use({ storageState: consentAnswered })

const apiUrl = environment.apiUrl
const authorId = '00000000-0000-4000-8000-000000000033'
const storyId = '00000000-0000-4000-8000-000000000034'
const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64')

// What an iPhone takes: Chrome cannot open it by itself.
const heicImage = Buffer.from('AAAAHGZ0eXBoZWljAAAAAG1pZjFoZWljbWlhZgAAAX1tZXRhAAAAAAAAACFoZGxyAAAAAAAAAABwaWN0AAAAAAAAAAAAAAAAAAAAACJpbG9jAAAAAERAAAEAAQAAAAABoQABAAAAAAAAAIUAAAAjaWluZgAAAAAAAQAAABVpbmZlAgAAAAABAABodmMxAAAAAA5waXRtAAAAAAABAAAA/WlwcnAAAADdaXBjbwAAAHZodmNDAQNwAAAAkAAAAAAAHvAA/P34+AAADwNgAAEAGEABDAH//wNwAAADAJAAAAMAAAMAHroCQGEAAQAqQgEBA3AAAAMAkAAAAwAAAwAeoCCBBZbq5Ka5uAhoMCAAAAMDIAAAAwAhYgABAAZEAcFzwIkAAAATY29scm5jbHgAAQANAAaAAAAAFGlzcGUAAAAAAAAAQAAAAEAAAAAoY2xhcAAAAEAAAAABAAAAIAAAAAEAAAAAAAAAAv///+AAAAACAAAAEHBpeGkAAAAAAwgICAAAABhpcG1hAAAAAAAAAAEAAQWBAgMFhAAAAI1tZGF0AAAAgSgBrwngOSMkv//6ZP//+RbuQ/jDkcF//kbVff5I5v/+83XURjWLKbUUn9Rn1fo85xViMcx1TQzHo5ZSM8UOMAKcZUQrIeVIwJBbKGjmwAHb4pnfya0pWsD287mtfDWciLacYdsuoiZO90wIrkQpMpR1j7QwupZ0awmEz3vA+FfkGA==', 'base64')

type ImageTree = { entryPoint?: unknown; nodes: { id: string; image?: { path: string }; [key: string]: unknown }[] }

async function mockImagesBackend(page: Page, holdUpload = false) {
  const user = { id: authorId, aud: 'authenticated', role: 'authenticated', email: 'images@example.com' }
  let savedTree: ImageTree = { entryPoint: { left: 4820, top: 4900, targetNodeId: 'node_0' }, nodes: [
    { id: 'node_0', type: 'content', text: 'Start', top: 5000, left: 5000 },
    { id: 'node_1', type: 'content', text: 'Illustrated node', top: 5000, left: 5340 },
  ] }
  const uploaded: string[] = []
  const uploadedBodies: string[] = []
  const removed: string[] = []
  let releaseUpload: () => void = () => undefined
  const uploadGate = new Promise<void>(resolve => { releaseUpload = resolve })

  await page.addInitScript(({ apiUrl, user, storyId }) => {
    const project = new URL(apiUrl).hostname.split('.')[0]
    const expiresAt = Math.floor(Date.now() / 1000) + 3600
    const token = `${btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))}.${btoa(JSON.stringify({ sub: user.id, exp: expiresAt, role: 'authenticated' }))}.test-signature`
    localStorage.setItem(`sb-${project}-auth-token`, JSON.stringify({
      access_token: token, refresh_token: 'images-refresh-token', token_type: 'bearer',
      expires_in: 3600, expires_at: expiresAt, user,
    }))
    localStorage.setItem('polo-id', storyId)
  }, { apiUrl, user, storyId })

  await page.route(`${apiUrl}/**`, async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.pathname === '/auth/v1/user') {
      await route.fulfill({ json: user })
    } else if (url.pathname === '/rest/v1/profiles') {
      await route.fulfill({ json: [{ subscription_status: 'active', plan: 'pro', user_name: 'Image author' }] })
    } else if (url.pathname === '/rest/v1/projects') {
      await route.fulfill({ json: [] })
    } else if (url.pathname === '/rest/v1/stories') {
      if (request.method() === 'PATCH') {
        const body = request.postDataJSON() as { tree?: ImageTree }
        if (body.tree) savedTree = body.tree
        await route.fulfill({ json: { id: storyId } })
      } else {
        await route.fulfill({ json: [{ id: storyId, author: authorId, name: 'Image story', tree: savedTree, modified: '2026-01-01T00:00:00Z' }] })
      }
    } else if (request.method() === 'POST' && url.pathname.startsWith('/storage/v1/object/images/')) {
      const path = url.pathname.replace('/storage/v1/object/images/', '')
      uploaded.push(path)
      uploadedBodies.push(request.postDataBuffer()?.toString('latin1') ?? '')
      if (holdUpload) await uploadGate
      await route.fulfill({ json: { Key: `images/${path}`, Id: 'mock-image' } })
    } else if (request.method() === 'DELETE' && url.pathname === '/storage/v1/object/images') {
      removed.push(...(request.postDataJSON() as { prefixes: string[] }).prefixes)
      await route.fulfill({ json: [] })
    } else if (url.pathname.startsWith('/storage/v1/object/public/images/')) {
      await route.fulfill({ contentType: 'image/png', body: image })
    } else {
      await route.abort()
    }
  })
  await page.setViewportSize({ width: 1600, height: 1000 })

  return { uploaded, uploadedBodies, removed, tree: () => savedTree, releaseUpload: () => releaseUpload() }
}

async function selectImage(page: Page, file = { name: 'illustration.png', mimeType: 'image/png', buffer: image }) {
  const node = page.locator('polo-node').filter({ has: page.locator('.node[data-board-join-node="node_1"]') })
  await node.getByLabel('Add image', { exact: true }).setInputFiles(file)
  await node.getByRole('button', { name: 'Use image', exact: true }).click()
}

test.describe('Story image lifecycle', () => {
  test('an iPhone photo is converted in the browser and stored as WebP', async ({ page }) => {
    const backend = await mockImagesBackend(page)
    await page.goto('/board')
    await selectImage(page, { name: 'IMG_0001.HEIC', mimeType: 'image/heic', buffer: heicImage })
    const node = page.locator('.node[data-board-join-node="node_1"]')
    await expect(node.getByRole('img', { name: 'Node illustration', exact: true })).toBeVisible()
    await expect.poll(() => backend.tree().nodes[1].image?.path).toBe(backend.uploaded[0])
    expect(backend.uploadedBodies[0]).toContain('Content-Type: image/webp')
  })

  test('framing a picture leaves the board and the node alone, and cancelling uploads nothing', async ({ page }) => {
    const backend = await mockImagesBackend(page)
    await page.goto('/board')
    const node = page.locator('.node[data-board-join-node="node_1"]')
    await page.getByLabel('Add image', { exact: true }).last().setInputFiles({ name: 'illustration.png', mimeType: 'image/png', buffer: image })
    const frame = node.getByRole('button', { name: 'Drag to move the image, or use the arrow keys', exact: true })
    await expect(frame).toBeFocused()
    const position = await node.boundingBox()
    const box = (await frame.boundingBox())!
    await page.mouse.move(box.x + 200, box.y + 100)
    await page.mouse.wheel(0, -300)
    await expect.poll(() => node.getByRole('slider', { name: 'Zoom', exact: true }).inputValue().then(Number)).toBeGreaterThan(1.5)
    await page.mouse.down()
    await page.mouse.move(box.x + 100, box.y + 50, { steps: 5 })
    await page.mouse.up()
    await page.keyboard.press('Delete')
    expect(await node.boundingBox()).toEqual(position)
    await node.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(frame).toHaveCount(0)
    expect(backend.uploaded).toEqual([])
    expect(backend.tree().nodes).toHaveLength(2)
  })

  test('a picture being framed does not follow the author to a node with the same id in another story', async ({ page }) => {
    const backend = await mockImagesBackend(page)
    const current = { id: storyId, author: authorId, name: 'Image story', tree: backend.tree(), modified: '2026-01-01T00:00:00Z' }
    const other = { ...current, id: '00000000-0000-4000-8000-000000000035', name: 'Other story', tree: {
      ...current.tree, nodes: current.tree.nodes.map(node => ({ ...node, text: `Other ${node.id}` })),
    } }
    await page.route(`${apiUrl}/rest/v1/stories?**`, async route => {
      if (route.request().method() !== 'GET') return route.fallback()
      const id = new URL(route.request().url()).searchParams.get('id')
      await route.fulfill({ json: [current, other].filter(story => !id || id === `eq.${story.id}`) })
    })
    await page.goto('/board')
    const node = page.locator('.node[data-board-join-node="node_1"]')
    await page.getByLabel('Add image', { exact: true }).last().setInputFiles({ name: 'illustration.png', mimeType: 'image/png', buffer: image })
    const useImage = page.getByRole('button', { name: 'Use image', exact: true })
    await expect(useImage).toBeVisible()
    await page.getByRole('button', { name: 'Switch project', exact: true }).click()
    await page.getByRole('link', { name: 'Other story', exact: true }).click()
    await expect(node).toContainText('Other node_1')
    await expect(useImage).toHaveCount(0)
    expect(backend.uploaded).toEqual([])
  })

  test('upload, removal, undo and redo preserve the file until the saved deletion leaves history', async ({ page }) => {
    const backend = await mockImagesBackend(page)
    await page.goto('/board')
    const node = page.locator('.node[data-board-join-node="node_1"]')
    await expect(node).toBeVisible()
    await selectImage(page)
    const preview = node.getByRole('img', { name: 'Node illustration', exact: true })
    await expect(preview).toBeVisible()
    await expect.poll(() => backend.tree().nodes[1].image?.path).toBe(backend.uploaded[0])
    const uploadedPath = backend.uploaded[0]
    expect(uploadedPath).toMatch(new RegExp(`^${authorId}/${storyId}/node_1-`))
    await node.getByRole('button', { name: 'Remove', exact: true }).click()
    await expect(preview).toHaveCount(0)
    await expect.poll(() => backend.tree().nodes[1].image).toBeUndefined()
    expect(backend.removed).toEqual([])
    await page.getByRole('button', { name: 'Undo', exact: true }).click()
    await expect(preview).toBeVisible()
    await expect(preview).toHaveAttribute('src', `${apiUrl}/storage/v1/object/public/images/${uploadedPath}`)
    await page.getByRole('button', { name: 'Redo', exact: true }).click()
    await expect(preview).toHaveCount(0)
    await expect.poll(() => backend.tree().nodes[1].image).toBeUndefined()
    expect(backend.removed).toEqual([])
    await expect(page.locator('polo-board-header [role="status"]')).toContainText('Saved')
    await page.locator('polo-board-header').getByRole('link', { name: 'Home', exact: true }).click()
    await expect(page).toHaveURL(/\/dashboard$/)
    await expect.poll(() => backend.removed).toEqual([uploadedPath])
  })

  test('selecting the current story preserves an in-flight upload and earlier undo steps', async ({ page }) => {
    const backend = await mockImagesBackend(page, true)
    try {
      await page.goto('/board')
      const start = page.locator('.node[data-board-join-node="node_0"]')
      const node = page.locator('.node[data-board-join-node="node_1"]')
      await start.getByRole('textbox', { name: 'Node text', exact: true }).click()
      await start.locator('[contenteditable="true"]').fill('Earlier text edit')
      await start.locator('.node__header').focus()
      await expect.poll(() => backend.tree().nodes[0].text).toBe('<p>Earlier text edit</p>')
      await selectImage(page)
      await expect.poll(() => backend.uploaded.length).toBe(1)
      await page.getByRole('button', { name: 'Switch project', exact: true }).click()
      await page.getByRole('link', { name: 'Image story', exact: true }).click()
      backend.releaseUpload()
      await expect(node.getByRole('img', { name: 'Node illustration', exact: true })).toBeVisible()
      await expect.poll(() => backend.tree().nodes[1].image?.path).toBe(backend.uploaded[0])
      await page.getByRole('button', { name: 'Undo', exact: true }).click()
      await expect(node.getByRole('img', { name: 'Node illustration', exact: true })).toHaveCount(0)
      await expect(start.getByRole('textbox', { name: 'Node text', exact: true })).toHaveText('Earlier text edit')
      await page.getByRole('button', { name: 'Undo', exact: true }).click()
      await expect(start.getByRole('textbox', { name: 'Node text', exact: true })).toHaveText('Start')
      expect(backend.removed).toEqual([])
    } finally {
      backend.releaseUpload()
    }
  })

  test('an upload finishing after node deletion cannot attach to the node restored by undo', async ({ page }) => {
    const backend = await mockImagesBackend(page, true)
    try {
      await page.goto('/board')
      const node = page.locator('.node[data-board-join-node="node_1"]')
      await expect(node).toBeVisible()
      await selectImage(page)
      await expect.poll(() => backend.uploaded.length).toBe(1)
      await node.getByRole('button', { name: 'Node options', exact: true }).click()
      await node.getByRole('button', { name: 'Delete', exact: true }).click()
      await expect(node).toHaveCount(0)
      await expect.poll(() => backend.tree().nodes.length).toBe(1)
      await page.getByRole('button', { name: 'Undo', exact: true }).click()
      await expect(node).toBeVisible()
      backend.releaseUpload()
      await expect.poll(() => backend.removed).toEqual(backend.uploaded)
      await expect(node.getByRole('img', { name: 'Node illustration', exact: true })).toHaveCount(0)
      await expect.poll(() => backend.tree().nodes[1].image).toBeUndefined()
    } finally {
      backend.releaseUpload()
    }
  })
})

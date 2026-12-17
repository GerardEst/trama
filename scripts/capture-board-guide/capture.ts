import { test, expect, type Locator, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { tree } from '../../src/app/core/interfaces/interfaces'
import { environment } from '../../src/environments/environment'

// The real board with a fictional author and story. Every backend request is intercepted.
const FPS = 25
/** What every video is written at, about twice its size in the guide. Each clip keeps its shape. */
const OUTPUT = { width: 640, height: 354 }
const assets = resolve(__dirname, '../../src/assets/videos/guide')

type Point = { x: number; y: number }
type Clip = Point & { width: number; height: number }
/** A part of the screen as wide as asked, in the shape of the videos. */
const clip = (x: number, y: number, width: number): Clip => ({ x, y, width, height: Math.round(width * OUTPUT.height / OUTPUT.width) })

const COPY = {
  ca: { name: 'L’illa', passage: 'Arribes a l’illa a trenc d’alba.', add: 'Afegeix una resposta', answer: 'Explora la platja', other: 'Segueix el fum', next: 'La platja és deserta, però hi ha petjades.', copy: 'Copia l’enllaç', back: 'Torna enrere', coins: 'Monedes', pick: 'Agafa la moneda', buy: 'Compra el mapa', beach: 'A la sorra brilla una moneda.', shop: 'El venedor té un mapa.' },
  es: { name: 'La isla', passage: 'Llegas a la isla al amanecer.', add: 'Añadir respuesta', answer: 'Explora la playa', other: 'Sigue el humo', next: 'La playa está desierta, pero hay huellas.', copy: 'Copia el enlace', back: 'Vuelve atrás', coins: 'Monedas', pick: 'Coge la moneda', buy: 'Compra el mapa', beach: 'En la arena brilla una moneda.', shop: 'El vendedor tiene un mapa.' },
  en: { name: 'The island', passage: 'You reach the island at dawn.', add: 'Add answer', answer: 'Explore the beach', other: 'Follow the smoke', next: 'The beach is deserted, but there are footprints.', copy: 'Copy link', back: 'Go back', coins: 'Coins', pick: 'Pick up the coin', buy: 'Buy the map', beach: 'A coin shines in the sand.', shop: 'The trader has a map.' },
}
type Lang = keyof typeof COPY

/** A pointer the screenshots can show: headless browsers draw none. */
async function addPointer(page: Page) {
  await page.evaluate(() => {
    const pointer = document.createElement('div')
    pointer.id = 'capture-pointer'
    pointer.style.cssText = 'position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;transform-origin:4px 3px'
    // The disc shows while the button is down, so a drag does not look like a plain move.
    pointer.innerHTML = '<i style="position:absolute;left:-14px;top:-15px;width:36px;height:36px;border-radius:50%;background:#f3c24c;opacity:0"></i><svg style="position:relative" width="38" height="38" viewBox="0 0 24 24"><path d="M3 2l7 19 3-8 8-3z" fill="#17191d" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>'
    document.body.append(pointer)
  })
}

/** Takes the video frame by frame, so it moves evenly however long each screenshot takes. */
class Recorder {
  private frame = 0
  private at: Point

  constructor(private page: Page, private directory: string, private area: Clip, start: Point) {
    this.at = start
  }

  async shoot() {
    const path = join(this.directory, `${String(this.frame++).padStart(4, '0')}.png`)
    await this.page.screenshot({ path, clip: this.area, caret: 'initial' })
  }

  async hold(seconds: number) {
    for (let i = 0; i < seconds * FPS; i++) await this.shoot()
  }

  async place(point: Point, pressed = false) {
    this.at = point
    await this.page.mouse.move(point.x, point.y)
    await this.page.evaluate(({ x, y, pressed }) => {
      const pointer = document.getElementById('capture-pointer')!
      pointer.style.transform = `translate(${x - 4}px, ${y - 3}px)`
      pointer.querySelector('i')!.style.opacity = pressed ? '0.5' : '0'
    }, { ...point, pressed })
  }

  async moveTo(to: Point, seconds: number, pressed = false) {
    const from = this.at
    const frames = Math.round(seconds * FPS)
    for (let i = 1; i <= frames; i++) {
      const t = i / frames
      const eased = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2
      await this.place({ x: from.x + (to.x - from.x) * eased, y: from.y + (to.y - from.y) * eased }, pressed)
      await this.shoot()
    }
  }

  async press(point: Point, button: 'left' | 'right' = 'left') {
    await this.page.mouse.down({ button })
    await this.place(point, true)
    await this.hold(0.2)
  }

  async click(point: Point, button: 'left' | 'right' = 'left') {
    await this.press(point, button)
    await this.page.mouse.up({ button })
    await this.place(point)
  }

  async type(text: string) {
    for (const character of text) {
      await this.page.keyboard.type(character)
      await this.shoot()
      await this.shoot()
    }
  }
}

async function openStory(page: Page, lang: Lang, theme: string, nodes: tree['nodes']) {
  const storyId = '00000000-0000-4000-8000-000000000072'
  const user = { id: '00000000-0000-4000-8000-000000000071', email: 'author@example.invalid', aud: 'authenticated', role: 'authenticated' }
  let savedTree: tree = { nodes, refs: { stat_coins: { type: 'stat', name: COPY[lang].coins } }, categories: [], entryPoint: { left: 4780, top: 5000, targetNodeId: nodes[0]?.id } }
  const authKey = `sb-${new URL(environment.apiUrl).hostname.split('.')[0]}-auth-token`
  await page.addInitScript(({ authKey, user, storyId, lang, theme }) => {
    const expiresAt = Math.floor(Date.now() / 1000) + 3600
    const token = `${btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))}.${btoa(JSON.stringify({ sub: user.id, exp: expiresAt, role: 'authenticated' }))}.invalid-test-signature`
    localStorage.setItem(authKey, JSON.stringify({ access_token: token, refresh_token: 'invalid-test-refresh', token_type: 'bearer', expires_at: expiresAt, expires_in: 3600, user }))
    localStorage.setItem('polo-id', storyId)
    localStorage.setItem('polo-lang', lang)
    localStorage.setItem('polo-theme', theme)
    localStorage.setItem('polo-board-panel', 'closed')
    localStorage.setItem('polo-board-guide', 'closed')
    localStorage.setItem('polo-analytics-consent', JSON.stringify({ consent: 'denied', at: Date.now() }))
  }, { authKey, user, storyId, lang, theme })
  await page.route(`${environment.apiUrl}/**`, async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (path === '/auth/v1/user') await route.fulfill({ json: user })
    else if (path === '/rest/v1/profiles') await route.fulfill({ json: [{ subscription_status: 'active', plan: 'creator', user_name: 'Author' }] })
    else if (path === '/rest/v1/stories' && request.method() === 'PATCH') {
      savedTree = request.postDataJSON().tree ?? savedTree
      await route.fulfill({ json: { id: storyId } })
    }
    else if (path === '/rest/v1/stories') await route.fulfill({ json: [{ id: storyId, name: COPY[lang].name, tree: savedTree, tracking: false, sharing: false, tapLink: false, cumulativeMode: false, footer: {}, custom_id: null }] })
    else await route.abort()
  })
  await page.goto('/board')
  await expect(page.locator('polo-entry-point')).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
}

const centre = async (locator: Locator): Promise<Point> => {
  const box = (await locator.boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}
const near = (point: Point, x: number, y: number): Point => ({ x: point.x + x, y: point.y + y })

const scene = (text: string, answers: string[] = []): tree['nodes'] => [{
  id: 'node_0', type: 'content', left: 5000, top: 5000, text,
  answers: answers.map((text, index) => ({ id: `answer_0_${index}`, text })),
}]

/** A story with nothing left to connect. */
const finishedStory = (copy: (typeof COPY)[Lang]): tree['nodes'] => {
  const [first] = scene(copy.passage, [copy.answer, copy.other])
  first.answers!.forEach((answer) => { answer.join = [{ node: 'node_1' }] })
  return [first, { id: 'node_1', type: 'end', left: 5400, top: 5000, text: copy.next }]
}

type Scene = { page: Page; lang: Lang; record: (area: Clip, start: Point) => Promise<Recorder> }
type Step = {
  name: string
  viewport?: { width: number; height: number }
  nodes: (copy: (typeof COPY)[Lang]) => tree['nodes']
  film: (scene: Scene) => Promise<void>
}

/** Drags an arrow to somewhere that already exists. */
async function dragAcross(recorder: Recorder, page: Page, from: Point, to: Point) {
  await recorder.hold(0.4)
  await recorder.moveTo(from, 0.7)
  await recorder.hold(0.15)
  await recorder.press(from)
  await recorder.moveTo(to, 1.2, true)
  await recorder.hold(0.3)
  await page.mouse.up()
  await recorder.place(to)
  await recorder.hold(0.5)
}

/** Opens an answer's options and adds an event or a requirement with the coins the story already counts. */
async function fillAnswerPanel({ page, lang, record }: Scene, item: number, amount: string) {
  const options = await centre(page.locator('polo-answer .answer__menuTrigger'))
  const recorder = await record(clip(0, 0, 1000), near(options, 120, 110))
  const go = async (locator: Locator) => {
    const at = await centre(locator)
    await recorder.moveTo(at, 0.7)
    await recorder.hold(0.1)
    await recorder.click(at)
    await recorder.hold(0.4)
  }
  await recorder.hold(0.5)
  await recorder.moveTo(options, 0.8)
  await recorder.click(options)
  await recorder.hold(0.5)
  await go(page.getByRole('menuitem').nth(item + 1))
  const panel = page.locator('.anchoredAddEvent, .anchoredAddRequirement')
  await go(panel.locator('[id$="-target"]'))
  await go(page.getByRole('option', { name: COPY[lang].coins }))
  await go(panel.locator('input[type="number"]'))
  await recorder.type(amount)
  await go(panel.locator('.addEvent__button--primary, .addRequirement__button--primary'))
  await recorder.hold(1.6)
}

const STEPS: Step[] = [
  {
    name: 'start',
    nodes: () => [],
    async film({ page, record }) {
      const area = clip(400, 290, 560)
      // Start moves to the left of the frame, so the node has room beside it.
      const handle = (await page.locator('.entryPoint__handle').boundingBox())!
      await page.mouse.move(handle.x + 20, handle.y + 20)
      await page.mouse.down()
      await page.mouse.move(area.x + 44, area.y + 92, { steps: 12 })
      await page.mouse.up()
      const from = await centre(page.locator('polo-entry-point [data-board-origin]'))
      const to = { x: area.x + 238, y: area.y + 78 }
      const recorder = await record(area, near(from, 90, 150))
      await recorder.hold(0.6)
      await recorder.moveTo(from, 0.8)
      await recorder.hold(0.2)
      await recorder.press(from)
      await recorder.moveTo(to, 1.3, true)
      await recorder.hold(0.25)
      await page.mouse.up()
      await recorder.place(to)
      await expect(page.locator('polo-node')).toHaveCount(1)
      await recorder.hold(0.4)
      await recorder.moveTo(near(to, -60, 180), 0.7)
      await recorder.hold(1.4)
    },
  },
  {
    name: 'text',
    nodes: () => scene(''),
    async film({ page, lang, record }) {
      const node = (await page.locator('polo-node .node').boundingBox())!
      const area = clip(node.x - 60, node.y - 22, node.width + 120)
      const field = near(await centre(page.locator('polo-node polo-rich-text-field')), -60, -8)
      const recorder = await record(area, near(field, 130, 120))
      await recorder.hold(0.5)
      await recorder.moveTo(field, 0.8)
      await recorder.click(field)
      await expect(page.locator('polo-node [contenteditable="true"]')).toBeFocused()
      await recorder.moveTo(near(field, 40, 110), 0.5)
      await recorder.type(COPY[lang].passage)
      await recorder.hold(0.4)
      // Leaving the field is what saves it, and what moves the guide on.
      const outside = { x: area.x + area.width - 24, y: area.y + area.height - 40 }
      await recorder.moveTo(outside, 0.6)
      await recorder.click(outside)
      await recorder.hold(1.2)
    },
  },
  {
    name: 'answers',
    nodes: (copy) => scene(copy.passage),
    async film({ page, lang, record }) {
      const node = (await page.locator('polo-node .node').boundingBox())!
      const area = clip(node.x - 130, node.y - 12, node.width + 260)
      const add = await centre(page.locator('polo-node').getByRole('button', { name: COPY[lang].add, exact: true }))
      const recorder = await record(area, near(add, 160, -60))
      await recorder.hold(0.5)
      await recorder.moveTo(add, 0.8)
      await recorder.click(add)
      const field = page.locator('polo-answer polo-rich-text-field')
      await expect(field).toBeVisible()
      await recorder.hold(0.3)
      if (!await field.locator('[contenteditable="true"]').count()) {
        const at = near(await centre(field), -40, 0)
        await recorder.moveTo(at, 0.5)
        await recorder.click(at)
      }
      await expect(field.locator('[contenteditable="true"]')).toBeFocused()
      await recorder.moveTo(near(add, 150, 70), 0.5)
      await recorder.type(COPY[lang].answer)
      await recorder.hold(0.4)
      // Leaving the field is what saves it, and what moves the guide on.
      const outside = { x: area.x + area.width - 24, y: area.y + area.height - 40 }
      await recorder.moveTo(outside, 0.6)
      await recorder.click(outside)
      await recorder.hold(1.2)
    },
  },
  {
    name: 'join',
    nodes: (copy) => scene(copy.passage, [copy.answer]),
    async film({ page, record }) {
      const node = (await page.locator('polo-node .node').boundingBox())!
      const area = clip(node.x - 20, node.y - 60, node.width * 2 + 130)
      const from = await centre(page.locator('[data-board-origin="answer_0_0"]'))
      const to = { x: node.x + node.width + 90, y: node.y + 40 }
      const recorder = await record(area, near(from, 130, 90))
      await recorder.hold(0.6)
      await recorder.moveTo(from, 0.8)
      await recorder.hold(0.2)
      await recorder.press(from)
      await recorder.moveTo(to, 1.3, true)
      await recorder.hold(0.25)
      await page.mouse.up()
      await recorder.place(to)
      await expect(page.locator('polo-node')).toHaveCount(2)
      await recorder.hold(0.4)
      await recorder.moveTo(near(to, -30, 200), 0.7)
      await recorder.hold(1.4)
    },
  },
  {
    name: 'preview',
    viewport: { width: 1280, height: 620 },
    nodes: finishedStory,
    async film({ page, lang, record }) {
      // Down to the answers, at the foot of the preview.
      const area = clip(1280 - 1120, 0, 1120)
      const button = await centre(page.locator('polo-board-actions button').first())
      const recorder = await record(area, near(button, -120, 200))
      await recorder.hold(0.5)
      await recorder.moveTo(button, 0.8)
      await recorder.click(button)
      await recorder.hold(0.9)
      const choice = page.locator('polo-linear-editor').getByRole('button', { name: COPY[lang].answer })
      await choice.scrollIntoViewIfNeeded()
      const answer = await centre(choice)
      expect(answer.y).toBeLessThan(area.height)
      await recorder.moveTo(answer, 0.9)
      await recorder.hold(0.2)
      await recorder.click(answer)
      await recorder.hold(1.8)
    },
  },
  {
    name: 'share',
    viewport: { width: 1000, height: 553 },
    nodes: finishedStory,
    async film({ page, lang, record }) {
      const button = await centre(page.locator('polo-board-actions .share button'))
      const recorder = await record(clip(0, 0, 1000), near(button, -160, 240))
      await recorder.hold(0.5)
      await recorder.moveTo(button, 0.8)
      await recorder.click(button)
      const copy = page.locator('polo-share-story').getByRole('button', { name: COPY[lang].copy, exact: true })
      await expect(copy).toBeVisible()
      // The address readers get, not the one of the local application.
      await page.locator('polo-share-story').evaluate((dialog) => {
        const local = /http:\/\/localhost:\d+/
        for (const input of Array.from(dialog.querySelectorAll('input'))) {
          input.value = input.value.replace(local, 'https://trama.app')
          input.placeholder = input.placeholder.replace(local, 'https://trama.app')
        }
        const texts = document.createTreeWalker(dialog, NodeFilter.SHOW_TEXT)
        while (texts.nextNode()) texts.currentNode.nodeValue = texts.currentNode.nodeValue!.replace(local, 'https://trama.app')
      })
      await recorder.hold(0.8)
      const at = await centre(copy)
      await recorder.moveTo(at, 0.9)
      await recorder.hold(0.2)
      await recorder.click(at)
      await recorder.hold(1.8)
    },
  },
  {
    name: 'events',
    viewport: { width: 1000, height: 553 },
    nodes: (copy) => scene(copy.beach, [copy.pick]),
    film: (scene) => fillAnswerPanel(scene, 1, '1'),
  },
  {
    name: 'requirements',
    viewport: { width: 1000, height: 553 },
    nodes: (copy) => scene(copy.shop, [copy.buy]),
    film: (scene) => fillAnswerPanel(scene, 0, '3'),
  },
  {
    name: 'toAnswers',
    nodes: (copy) => {
      const [first] = scene(copy.passage, [copy.answer, copy.other])
      return [first, { id: 'node_1', type: 'content', left: 5000 - 380, top: 5085, text: copy.next, answers: [{ id: 'answer_1_0', text: copy.back }] }]
    },
    async film({ page, record }) {
      const node = (await page.locator('[data-board-join-node="node_0"].node').boundingBox())!
      const before = (await page.locator('[data-board-join-node="node_1"].node').boundingBox())!
      const area = clip(before.x - 20, node.y - 14, node.x + node.width - before.x + 40)
      const from = await centre(page.locator('[data-board-origin="answer_1_0"]'))
      const to = near(await centre(page.locator('[data-board-join-node="node_0"] .joiner--answers')), 14, 0)
      const recorder = await record(area, near(from, 60, 60))
      await dragAcross(recorder, page, from, to)
      await recorder.moveTo(near(to, -70, 150), 0.7)
      await recorder.hold(1.4)
    },
  },
  {
    name: 'merge',
    nodes: (copy) => [...scene(copy.passage, [copy.answer, copy.other]), { id: 'node_1', type: 'content', left: 5420, top: 5060, text: copy.next }],
    async film({ page, record }) {
      const node = (await page.locator('[data-board-join-node="node_0"].node').boundingBox())!
      const next = (await page.locator('[data-board-join-node="node_1"].node').boundingBox())!
      const area = clip(node.x - 20, node.y - 20, next.x + next.width - node.x + 40)
      const to = near(next, 60, 34)
      const first = await centre(page.locator('[data-board-origin="answer_0_0"]'))
      const second = await centre(page.locator('[data-board-origin="answer_0_1"]'))
      const recorder = await record(area, near(first, 70, 110))
      await dragAcross(recorder, page, first, to)
      await dragAcross(recorder, page, second, to)
      await recorder.moveTo(near(to, -20, 150), 0.6)
      await recorder.hold(1.4)
    },
  },
  {
    name: 'nodeTypes',
    viewport: { width: 1100, height: 609 },
    nodes: () => [],
    async film({ page, record }) {
      const create = (type: string) => centre(page.locator(`polo-board-controls .create[data-node-type="${type}"]`))
      const distributor = await create('distributor')
      const recorder = await record(clip(0, 0, 1100), near(distributor, 60, -120))
      await recorder.hold(0.5)
      await recorder.moveTo(distributor, 0.8)
      await recorder.click(distributor)
      await expect(page.locator('polo-node')).toHaveCount(1)
      await recorder.hold(0.6)
      // A right click on the board lists them too, and creates the node right there.
      const spot = { x: 90, y: 150 }
      await recorder.moveTo(spot, 0.9)
      await recorder.hold(0.2)
      await recorder.click(spot, 'right')
      const end = page.locator('.contextMenu__item[data-node-type="end"] .contextMenu__create')
      await expect(end).toBeVisible()
      await recorder.hold(0.8)
      const at = await centre(end)
      await recorder.moveTo(at, 0.8)
      await recorder.hold(0.2)
      await recorder.click(at)
      await expect(page.locator('polo-node')).toHaveCount(2)
      await recorder.hold(1.8)
    },
  },
]

for (const step of STEPS) {
  for (const lang of Object.keys(COPY) as Lang[]) {
    for (const theme of ['light', 'dark']) {
      test(`${step.name} ${lang} ${theme}`, async ({ page }) => {
        const name = `${step.name}-${lang}-${theme}`
        const frames = join(tmpdir(), 'trama-board-guide', name)
        await rm(frames, { recursive: true, force: true })
        await mkdir(frames, { recursive: true })
        await mkdir(assets, { recursive: true })
        if (step.viewport) await page.setViewportSize(step.viewport)
        await page.addInitScript(() => {
          Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.resolve() } })
        })
        await openStory(page, lang, theme, step.nodes(COPY[lang]))
        await step.film({
          page,
          lang,
          record: async (area, start) => {
            await addPointer(page)
            const recorder = new Recorder(page, frames, area, start)
            await recorder.place(start)
            return recorder
          },
        })
        execFileSync('ffmpeg', [
          '-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', join(frames, '%04d.png'),
          '-vf', `scale=${OUTPUT.width}:${OUTPUT.height}:flags=lanczos`, '-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', '36',
          '-row-mt', '1', '-pix_fmt', 'yuv420p', '-an', join(assets, `${name}.webm`),
        ])
      })
    }
  }
}

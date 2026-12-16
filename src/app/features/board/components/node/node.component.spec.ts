import { By } from '@angular/platform-browser'
import { NodeAddEventComponent } from './context-menus/node-add-event/node-add-event.component'
import { ComponentFixture, DeferBlockState, TestBed } from '@angular/core/testing'

import { NodeComponent } from './node.component'
import { BoardAnchorRegistryService } from '../../services/board-anchor-registry.service'
import { PanzoomService } from '../../services/panzoom.service'
import { DatabaseService } from 'src/app/core/services/database.service'
import { StoryEditorService } from '../../services/story-editor.service'
import { ImageOptimizerService } from 'src/app/shared/services/image-optimizer.service'
import { ContextHelpService } from 'src/app/shared/context-help/context-help.service'

describe('NodeComponent', () => {
  let component: NodeComponent
  let fixture: ComponentFixture<NodeComponent>

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [NodeComponent],
      providers: [BoardAnchorRegistryService, PanzoomService],
    })
    fixture = TestBed.createComponent(NodeComponent)
    component = fixture.componentInstance
    fixture.detectChanges()
  })

  it('reorders only from answer handles, refreshes joins and retains keyboard focus', () => {
    const editor = TestBed.inject(StoryEditorService)
    const reorder = spyOn(editor, 'reorderAnswer').and.returnValue(true)
    const refresh = spyOn(TestBed.inject(BoardAnchorRegistryService), 'invalidate')
    fixture.componentRef.setInput('nodeId', 'node_7')
    const answers = [{ id: 'answer_7_0', text: 'First' }, { id: 'answer_7_1', text: 'Second' }]
    fixture.componentRef.setInput('answers', answers)
    fixture.detectChanges()
    const host = fixture.nativeElement as HTMLElement
    const handle = host.querySelector<HTMLButtonElement>('[data-sortable-handle]')!
    handle.focus()
    handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    expect(reorder).toHaveBeenCalledOnceWith('node_7', 'answer_7_0', 1)
    expect(refresh).toHaveBeenCalled()
    fixture.componentRef.setInput('answers', [...answers].reverse())
    fixture.detectChanges()
    expect(document.activeElement).toBe(handle)
    expect(host.querySelector('[role="status"]')?.textContent).toContain('position 2 of 2')
    expect(host.querySelector('polo-answer')?.getAttribute('data-sortable-id')).toBe('answer_7_1')

    fixture.componentRef.setInput('answers', [answers[0]])
    fixture.detectChanges()
    expect(host.querySelector('[data-sortable-handle]')).toBeNull()
  })

  it('redraws its connections once its image has loaded', () => {
    const refresh = spyOn(TestBed.inject(BoardAnchorRegistryService), 'invalidate')
    fixture.componentRef.setInput('nodeId', 'node_7')
    fixture.componentRef.setInput('type', 'content')
    fixture.componentRef.setInput('image', 'user/scene.webp')
    fixture.detectChanges()
    refresh.calls.reset()
    const image = (fixture.nativeElement as HTMLElement).querySelector('polo-image .image__preview')!
    image.dispatchEvent(new Event('load'))
    expect(refresh).toHaveBeenCalledOnceWith(['node_7'])
  })

  it('reorders distributor routes, updates numbering and keeps the fallback outside the sortable list', () => {
    const reorder = spyOn(TestBed.inject(StoryEditorService), 'reorderCondition').and.returnValue(true)
    const refresh = spyOn(TestBed.inject(BoardAnchorRegistryService), 'invalidate')
    fixture.componentRef.setInput('nodeId', 'node_7')
    fixture.componentRef.setInput('type', 'distributor')
    const conditions = [{ id: 'condition_7_0', value: 1 }, { id: 'condition_7_1', value: 2 }]
    fixture.componentRef.setInput('conditions', conditions)
    fixture.detectChanges()
    const host = fixture.nativeElement as HTMLElement
    const handle = host.querySelector<HTMLButtonElement>('[data-sortable-handle]')!
    handle.focus()
    handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }))
    expect(reorder).toHaveBeenCalledOnceWith('node_7', 'condition_7_0', 1)
    expect(refresh).toHaveBeenCalled()
    fixture.componentRef.setInput('conditions', [...conditions].reverse())
    fixture.detectChanges()
    expect(document.activeElement).toBe(handle)
    const routes = host.querySelectorAll('[data-sortable-id]')
    expect(routes[0].getAttribute('data-sortable-id')).toBe('condition_7_1')
    expect(routes[0].querySelector('strong')?.textContent).toBe('Route 1')
    expect(routes[1].querySelector('strong')?.textContent).toBe('Route 2')
    expect(host.querySelector('[role="status"]')?.textContent).toContain('position 2 of 2')
    const fallback = host.querySelector('.condition--fallback')!.parentElement!
    expect(fallback.closest('[poloSortableList]')).toBeNull()
    expect(fallback.querySelector('[data-sortable-handle]')).toBeNull()
    fixture.componentRef.setInput('conditions', [conditions[0]])
    fixture.detectChanges()
    expect(host.querySelector('[data-sortable-handle]')).toBeNull()
  })

  it('should create', () => {
    expect(component).toBeTruthy()
  })

  it('allows external ending links without an active subscription', () => {
    TestBed.inject(DatabaseService).user.set(null)
    const update = spyOn(TestBed.inject(StoryEditorService), 'updateNodeLinks')
    fixture.componentRef.setInput('nodeId', 'node_7')
    fixture.componentRef.setInput('type', 'end')
    fixture.detectChanges()
    const host = fixture.nativeElement as HTMLElement
    const add = host.querySelector<HTMLButtonElement>('.node__linkoptions button')!
    expect(add).toBeDefined()
    expect(add.disabled).toBeFalse()
    add.click()
    fixture.detectChanges()
    const inputs = host.querySelectorAll<HTMLInputElement>('.node__linkoptions input')
    expect(inputs.length).toBe(2)
    inputs[0].value = 'My website'
    inputs[0].dispatchEvent(new Event('input'))
    inputs[0].dispatchEvent(new Event('change'))
    expect(update).toHaveBeenCalledWith('node_7', [{ name: 'My website', url: '' }])
  })

  it('shows a saved name above the node type, drags from the name and edits on click', () => {
    const editor = TestBed.inject(StoryEditorService)
    const update = spyOn(editor, 'updateNodeName')
    fixture.componentRef.setInput('nodeId', 'node_7')
    fixture.componentRef.setInput('name', 'The crossroads')
    fixture.componentRef.setInput('type', 'end')
    fixture.detectChanges()

    const host = fixture.nativeElement as HTMLElement
    const input = host.querySelector<HTMLInputElement>('.node__name input')!
    expect(input.value).toBe('The crossroads')
    expect(host.querySelector('.node__type')?.textContent).toBe('End node')
    const pointerDown = jasmine.createSpy('pointerDown')
    host.addEventListener('pointerdown', pointerDown)
    input.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    expect(pointerDown).toHaveBeenCalledTimes(1)
    input.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    fixture.detectChanges()
    expect(document.activeElement).toBe(input)
    expect(input.readOnly).toBeFalse()

    input.value = 'A new ending'
    input.dispatchEvent(new Event('change'))
    expect(update).toHaveBeenCalledOnceWith('node_7', 'A new ending')

    fixture.componentRef.setInput('name', undefined)
    fixture.detectChanges()
    expect(input.placeholder).toBe('node_7')
    expect(getComputedStyle(input, '::placeholder').color).not.toBe(getComputedStyle(input).color)
    fixture.componentRef.setInput('name', 'node_7')
    fixture.detectChanges()
    expect(input.value).toBe('')
    expect(host.querySelector('.node__footer')?.textContent).not.toContain('node_7')
  })

  it('explains content nodes next to their type without triggering the drag handle', async () => {
    const key = 'polo-context-help'
    const previous = localStorage.getItem(key)
    const host = fixture.nativeElement as HTMLElement
    try {
      TestBed.inject(ContextHelpService).setEnabled(true)
      fixture.componentRef.setInput('type', 'content')
      fixture.detectChanges()
      const row = host.querySelector('.node__typeRow')!
      expect(row.querySelector('.node__type')?.textContent).toBe('Content node - Selection')
      const trigger = row.querySelector<HTMLButtonElement>('polo-context-help button')!
      expect(trigger.getAttribute('aria-label')).toBe('Help: Content node - Selection')
      expect(getComputedStyle(row).alignItems).toBe('center')
      const typeRect = row.querySelector('.node__type')!.getBoundingClientRect()
      const triggerRect = trigger.getBoundingClientRect()
      expect(typeRect.top + typeRect.height / 2).toBeCloseTo(triggerRect.top + triggerRect.height / 2, 1)
      const pointerDown = jasmine.createSpy('pointerDown')
      const mouseDown = jasmine.createSpy('mouseDown')
      host.addEventListener('pointerdown', pointerDown)
      host.addEventListener('mousedown', mouseDown)
      trigger.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
      trigger.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
      expect(pointerDown).not.toHaveBeenCalled()
      expect(mouseDown).not.toHaveBeenCalled()
      trigger.click()
      fixture.detectChanges()
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
      const panel = row.querySelector<HTMLElement>('.contextHelp__panel')!
      expect(panel.matches(':popover-open')).toBeTrue()
      expect(panel.textContent).toContain('A content node is a scene')
      expect(panel.querySelector('a')?.getAttribute('href')).toBe('/docs/features#content-nodes')
      expect(host.querySelector('.node__options')).toBeNull()
      TestBed.inject(ContextHelpService).setEnabled(false)
      fixture.detectChanges()
      expect(row.querySelector('button')).toBeNull()
      expect(row.querySelector('.node__type')?.textContent).toBe('Content node - Selection')
    } finally {
      if (previous === null) localStorage.removeItem(key)
      else localStorage.setItem(key, previous)
    }
  })

  it('uses the matching explanation and canonical name for every node type', async () => {
    const key = 'polo-context-help'
    const previous = localStorage.getItem(key)
    try {
      TestBed.inject(ContextHelpService).setEnabled(true)
      for (const [type, name, fragment, description] of [
        ['text', 'Content node - Free text', 'player-input', 'open-ended question'],
        ['content', 'Content node - Selection', 'content-nodes', 'a scene in your story'],
        ['distributor', 'Distributor node', 'distributors', 'first matching route'],
        ['end', 'End node', 'share-node', 'end of a story path'],
      ]) {
        fixture.componentRef.setInput('type', type)
        fixture.detectChanges()
        const row = fixture.nativeElement.querySelector('.node__typeRow') as HTMLElement
        expect(row.querySelector('.node__type')?.textContent).toBe(name)
        const trigger = row.querySelector<HTMLButtonElement>('button')!
        expect(trigger.getAttribute('aria-label')).toBe(`Help: ${name}`)
        trigger.click()
        fixture.detectChanges()
        await new Promise<void>(resolve => setTimeout(resolve, 0))
        const panel = row.querySelector('.contextHelp__panel')!
        expect(panel.querySelector('strong')?.textContent).toBe(name)
        expect(panel.textContent).toContain(description)
        expect(panel.querySelector('a')?.getAttribute('href')).toBe(`/docs/features#${fragment}`)
        TestBed.inject(ContextHelpService).close(panel.id)
        fixture.detectChanges()
      }
    } finally {
      if (previous === null) localStorage.removeItem(key)
      else localStorage.setItem(key, previous)
    }
  })

  it('opens the shortcut image input through the existing upload handler', () => {
    const host = fixture.nativeElement as HTMLElement
    const input = host.querySelector<HTMLInputElement>('.node__shortcutImageInput')!
    const picker = spyOn(input, 'click')
    const upload = spyOn(component, 'onAddImage').and.resolveTo()
    expect(component.openImagePicker()).toBeTrue()
    expect(picker).toHaveBeenCalledTimes(1)
    const change = new Event('change')
    input.dispatchEvent(change)
    expect(upload).toHaveBeenCalledWith(change)

    fixture.componentRef.setInput('type', 'distributor')
    fixture.detectChanges()
    expect(component.openImagePicker()).toBeFalse()
    expect(host.querySelector('.node__shortcutImageInput')).toBeNull()
  })

  it('keeps the options menu out of the header drag handle', () => {
    const host = fixture.nativeElement as HTMLElement
    host.querySelector('.node__menuButton')!.dispatchEvent(
      new MouseEvent('click', { bubbles: true })
    )
    fixture.detectChanges()
    const pointerDown = jasmine.createSpy('pointerDown')
    host.addEventListener('pointerdown', pointerDown)

    host.querySelector('.node__header')!.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true })
    )
    expect(pointerDown).toHaveBeenCalledTimes(1)

    host.querySelector('.node__options polo-basic-button')!.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true })
    )
    expect(pointerDown).toHaveBeenCalledTimes(1)
  })

  it('adds node events from the node menu and hides the empty event row', async () => {
    const save = spyOn(TestBed.inject(StoryEditorService), 'upsertNodeEvent')
    fixture.componentRef.setInput('nodeId', 'node_7')
    fixture.detectChanges()
    const host = fixture.nativeElement as HTMLElement
    expect(host.querySelector('.node__events polo-contextual-button')).toBeNull()
    expect(getComputedStyle(host.querySelector('.node__events')!).display).toBe('none')
    host.querySelector<HTMLButtonElement>('.node__menuButton button')!.click()
    fixture.detectChanges()
    Array.from(host.querySelectorAll<HTMLButtonElement>('.node__options button'))
      .find(button => button.textContent?.includes('Add event'))!.click()
    fixture.detectChanges()
    await new Promise<void>(resolve => setTimeout(resolve, 0))
    expect(host.querySelector('.node__options')).toBeNull()
    const panel = host.querySelector<HTMLElement>('.anchoredPopover__panel')!
    expect(panel.matches(':popover-open')).toBeTrue()
    expect(getComputedStyle(panel.querySelector('.addEvent')!).position).toBe('relative')
    expect(panel.getBoundingClientRect().height).toBeGreaterThan(0)
    const editor = fixture.debugElement.query(By.directive(NodeAddEventComponent)).componentInstance as NodeAddEventComponent
    editor.target = 'stat_gold'
    editor.amount = 2
    editor.saveEvent()
    fixture.detectChanges()
    expect(save).toHaveBeenCalledOnceWith('node_7', { target: 'stat_gold', previousTarget: undefined, type: 'stat', amount: 2, property: undefined })
    expect(host.querySelector('.anchoredPopover__panel')).toBeNull()
    fixture.componentRef.setInput('events', [{ id: 'event_stat_gold', target: 'stat_gold', type: 'stat', amount: '2', action: 'alterStat' }])
    fixture.detectChanges()
    expect(host.querySelector('.node__event')).not.toBeNull()
    expect(getComputedStyle(host.querySelector('.node__events')!).display).toBe('flex')
  })

  it('centers directional connection tabs on the edge for nodes, answers and routes', () => {
    fixture.componentRef.setInput('nodeId', 'node_7')
    const host = fixture.nativeElement as HTMLElement
    const checkPorts = () => {
      const node = host.querySelector<HTMLElement>('.node')!
      const edge = node.getBoundingClientRect().right - parseFloat(getComputedStyle(node).borderRightWidth) / 2
      const ports = Array.from(host.querySelectorAll<HTMLElement>('.union_point'))
      expect(ports.length).toBeGreaterThan(0)
      for (const port of ports) {
        const rect = port.getBoundingClientRect()
        expect(rect.width).toBeCloseTo(rect.height, 1)
        expect(rect.left + rect.width / 2).toBeCloseTo(edge, 1)
        const radius = parseFloat(getComputedStyle(port).borderTopLeftRadius)
        expect(radius).toBeGreaterThan(0)
        expect(radius).toBeLessThan(rect.width / 2)
        expect(getComputedStyle(port, '::after').getPropertyValue('mask-image')).toContain('arrow-right.svg')
        expect(getComputedStyle(port, '::before').left).toBe('0px')
        expect(parseFloat(getComputedStyle(port, '::before').right)).toBeLessThan(0)
        expect(port.title).toBe('Click or drag to connect to a node or create one')
      }
      const incomingEdge = node.getBoundingClientRect().left + parseFloat(getComputedStyle(node).borderLeftWidth) / 2
      for (const port of Array.from(host.querySelectorAll<HTMLElement>('.joiner'))) {
        const rect = port.getBoundingClientRect()
        expect(rect.left + rect.width / 2).toBeCloseTo(incomingEdge, 1)
        expect(rect.width).toBeLessThan(rect.height)
      }
    }
    fixture.detectChanges()
    checkPorts()
    fixture.componentRef.setInput('type', 'text')
    fixture.detectChanges()
    checkPorts()
    fixture.componentRef.setInput('type', 'content')
    fixture.componentRef.setInput('answers', [{ id: 'answer_7_0', text: 'Continue' }])
    fixture.detectChanges()
    checkPorts()
    fixture.componentRef.setInput('type', 'distributor')
    fixture.componentRef.setInput('conditions', [{ id: 'condition_7_0' }])
    fixture.detectChanges()
    checkPorts()
  })

  it('opens a large focus editor and saves the draft when dismissed', async () => {
    const editor = TestBed.inject(StoryEditorService)
    const update = spyOn(editor, 'updateNodeText')
    fixture.componentRef.setInput('nodeId', 'node_7')
    fixture.componentRef.setInput('text', 'Original passage')
    fixture.detectChanges()

    const host = fixture.nativeElement as HTMLElement
    const preview = host.querySelector('.richTextField__preview') as HTMLElement
    expect(preview.textContent).toBe('Original passage')
    const focusButton = host.querySelector('.richTextField__button button') as HTMLButtonElement
    expect(focusButton.title).toBe('Focus on Node text (Ctrl+F / ⌘F)')
    expect(focusButton.querySelector('img')?.getAttribute('src')).toBe('/assets/icons/maximize.svg')
    focusButton.click()
    fixture.detectChanges()
    const [block] = await fixture.getDeferBlocks()
    await block.render(DeferBlockState.Complete)
    fixture.detectChanges()

    const panel = host.querySelector('.focusEditor') as HTMLDialogElement
    const content = panel.querySelector('[contenteditable]') as HTMLElement
    expect(panel.open).toBeTrue()
    expect(content.textContent).toBe('Original passage')
    expect(getComputedStyle(panel).width).toBe(`${window.innerWidth}px`)
    expect(getComputedStyle(panel).height).toBe(`${window.innerHeight}px`)
    content.focus()
    content.textContent = 'A longer passage'
    content.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }))
    const closed = new Promise<void>((resolve) => {
      panel.addEventListener('close', () => resolve(), { once: true })
    })
    const closeButton = panel.querySelector('button') as HTMLButtonElement
    closeButton.click()
    await closed
    fixture.detectChanges()
    expect(host.querySelector('.focusEditor')).toBeNull()
    expect(update).toHaveBeenCalledOnceWith('node_7', '<p>A longer passage</p>')
  })

  it('opens focus on Ctrl+F from the read-only preview', async () => {
    fixture.componentRef.setInput('type', 'text')
    fixture.detectChanges()
    const host = fixture.nativeElement as HTMLElement
    const preview = host.querySelector('.richTextField__preview') as HTMLElement
    const shortcut = new KeyboardEvent('keydown', {
      key: 'f', ctrlKey: true, bubbles: true, cancelable: true,
    })

    preview.focus()
    preview.dispatchEvent(shortcut)
    fixture.detectChanges()
    const [block] = await fixture.getDeferBlocks()
    await block.render(DeferBlockState.Complete)
    fixture.detectChanges()
    expect(shortcut.defaultPrevented).toBeTrue()
    expect(host.querySelector('.focusEditor')).not.toBeNull()
  })

  it('keeps the text-node description a plain text area without focus mode', () => {
    fixture.componentRef.setInput('nodeId', 'node_7')
    fixture.componentRef.setInput('type', 'text')
    fixture.detectChanges()
    const host = fixture.nativeElement as HTMLElement
    const description = host.querySelector('#node_7-description') as HTMLTextAreaElement
    description.focus()
    const shortcut = new KeyboardEvent('keydown', {
      key: 'f', ctrlKey: true, bubbles: true, cancelable: true,
    })
    description.dispatchEvent(shortcut)
    fixture.detectChanges()

    expect(description.tagName).toBe('TEXTAREA')
    expect(shortcut.defaultPrevented).toBeFalse()
    expect(host.querySelector('.focusEditor')).toBeNull()
    expect(description.closest('.formField__control')?.querySelector('polo-basic-button')).toBeNull()
  })

  it('does not offer focus mode for distributor nodes without text', () => {
    fixture.componentRef.setInput('type', 'distributor')
    fixture.detectChanges()
    expect((fixture.nativeElement as HTMLElement).querySelector('.richTextField__button')).toBeNull()
  })

  it('uses labeled form fields for text node settings and saves changes', () => {
    const editor = TestBed.inject(StoryEditorService)
    fixture.componentRef.setInput('nodeId', 'node_7')
    fixture.componentRef.setInput('type', 'text')
    fixture.componentRef.setInput('text', 'What is your name?')
    fixture.componentRef.setInput('userTextOptions', {
      property: 'name',
      placeholder: 'Your name',
      buttonText: 'Continue',
      description: 'Enter a name',
    })
    fixture.detectChanges()

    const fields = [
      { label: 'Property', id: 'property', value: 'alias', method: 'updateNodeProperty' },
      {
        label: 'Placeholder', id: 'placeholder', value: 'Your alias', method: 'updateNodePlaceholder',
      },
      { label: 'Button text', id: 'buttonText', value: 'Next', method: 'updateNodeButtonText' },
      {
        label: 'Description', id: 'description', value: 'A short hint', method: 'updateNodeDescription',
      },
    ] as const

    const descriptions: Record<string, string> = {
      property: "Stores the player's answer under this property for use later in the story.",
      placeholder: "Shown inside the player's text box before they type.",
      buttonText: 'Saved for this node, but the playground currently uses a fixed Continue button.',
      description: 'Saved as extra guidance for this input; not currently shown in the playground.',
    }

    const promptField = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('.formField'))
      .find(formField => formField.querySelector('.formField__label')?.textContent?.trim() === 'Prompt')
    const prompt = promptField?.querySelector('.formField__control .richTextField__preview')
    expect(prompt?.textContent).toBe('What is your name?')
    expect(prompt?.getAttribute('aria-label')).toBe('Prompt')
    for (const field of fields) {
      const control = fixture.nativeElement.querySelector(
        `#node_7-${field.id}`
      ) as HTMLInputElement | HTMLTextAreaElement
      const label = fixture.nativeElement.querySelector(
        `label[for="node_7-${field.id}"]`
      ) as HTMLLabelElement
      expect(control).withContext(field.label).not.toBeNull()
      expect(label.textContent?.trim()).toBe(field.label)
      if (field.id in descriptions) {
        const descriptionId = control.getAttribute('aria-describedby')
        expect(descriptionId).toBeTruthy()
        const hint = fixture.nativeElement.querySelector(`#${descriptionId}`) as HTMLElement
        expect(hint?.textContent?.trim()).toBe(descriptions[field.id])
      }

      const update = spyOn(editor, field.method)
      control.value = field.value
      control.dispatchEvent(new Event('change'))
      expect(update).toHaveBeenCalledOnceWith('node_7', field.value)
    }
  })

  describe('adding an image', () => {
    const canvas = document.createElement('canvas')
    const framing = { turns: 0, zoom: 1, x: 150, y: 75 }
    let optimizer: ImageOptimizerService
    let upload: jasmine.Spy

    const chosenFile = (file = new File(['image'], 'image.png', { type: 'image/png' })) => {
      const input = document.createElement('input')
      input.type = 'file'
      Object.defineProperty(input, 'files', { value: [file] })
      return { target: input } as unknown as Event
    }
    const framer = () => (fixture.nativeElement as HTMLElement).querySelector('polo-image-framer')

    beforeEach(() => {
      optimizer = TestBed.inject(ImageOptimizerService)
      upload = spyOn(TestBed.inject(StoryEditorService), 'uploadImageToNode').and.resolveTo({ status: 'cancelled' })
      spyOn(console, 'error')
      fixture.componentRef.setInput('nodeId', 'node_7')
    })

    it('opens the file, lets the author frame it and uploads only the framed part', async () => {
      const image = new Blob(['framed'], { type: 'image/webp' })
      spyOn(optimizer, 'open').and.resolveTo(canvas)
      const encode = spyOn(optimizer, 'encode').and.resolveTo(image)
      const opening = component.onAddImage(chosenFile())
      fixture.detectChanges()
      expect(fixture.nativeElement.textContent).toContain('Opening image')
      await opening
      fixture.detectChanges()
      expect(framer()).not.toBeNull()
      expect(upload).not.toHaveBeenCalled()

      const uploading = component.uploadFramedImage(framing)
      fixture.detectChanges()
      expect(framer()).toBeNull()
      expect(fixture.nativeElement.textContent).toContain('Uploading image')
      await uploading
      expect(encode).toHaveBeenCalledOnceWith(canvas, framing)
      expect(upload).toHaveBeenCalledOnceWith('node_7', image)
      expect(component.loading()).toBeFalse()
      expect(component.loadingMessage()).toBeUndefined()
    })

    it('uploads nothing when the framing is cancelled', async () => {
      spyOn(optimizer, 'open').and.resolveTo(canvas)
      await component.onAddImage(chosenFile())
      component.cancelFraming()
      await component.uploadFramedImage(framing)
      fixture.detectChanges()
      expect(framer()).toBeNull()
      expect(upload).not.toHaveBeenCalled()
    })

    it('explains why an image could not be added', async () => {
      const open = spyOn(optimizer, 'open').and.resolveTo(undefined)
      await component.onAddImage(chosenFile())
      fixture.detectChanges()
      expect(component.loading()).toBeFalse()
      expect(fixture.nativeElement.textContent).toContain('This image could not be opened')

      open.and.rejectWith(new Error('Offline'))
      await component.onAddImage(chosenFile())
      expect(component.loadingMessage()).toBe('Error uploading the image')

      open.and.resolveTo(canvas)
      spyOn(optimizer, 'encode').and.resolveTo(new Blob(['framed']))
      upload.and.resolveTo({ status: 'upload-failed' })
      await component.onAddImage(chosenFile())
      expect(component.loadingMessage()).toBeUndefined()
      await component.uploadFramedImage(framing)
      expect(component.loadingMessage()).toBe('Error uploading the image')
    })

    it('rejects a file over 25 MB without opening it', async () => {
      const open = spyOn(optimizer, 'open').and.resolveTo(canvas)
      const file = new File(['image'], 'image.png', { type: 'image/png' })
      let size = 25_000_001
      Object.defineProperty(file, 'size', { get: () => size })
      await component.onAddImage(chosenFile(file))
      fixture.detectChanges()
      expect(open).not.toHaveBeenCalled()
      expect(framer()).toBeNull()
      expect(component.loading()).toBeFalse()
      expect(fixture.nativeElement.textContent).toContain('This image is too big')

      size = 25_000_000
      await component.onAddImage(chosenFile(file))
      expect(component.picture()).toBe(canvas)
    })

    it('frames only the latest file when an earlier one opens later', async () => {
      const latest = document.createElement('canvas')
      let openFirst: (picture: HTMLCanvasElement) => void = () => undefined
      spyOn(optimizer, 'open').and.returnValues(
        new Promise(resolve => { openFirst = resolve }),
        Promise.resolve(latest)
      )
      const first = component.onAddImage(chosenFile())
      await component.onAddImage(chosenFile())
      openFirst(canvas)
      await first
      expect(component.picture()).toBe(latest)
      expect(component.loading()).toBeFalse()
    })
  })
})

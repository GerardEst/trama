import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  Input,
  ViewChild,
  ViewChildren,
  QueryList,
  HostListener,
  OnInit,
  AfterViewInit,
  OnDestroy,
  computed,
  inject,
  signal,
} from '@angular/core'
import { NodeComponent } from './components/node/node.component'
import {
  CdkDrag,
  CdkDragEnd,
  CdkDragHandle,
  CdkDragMove,
  CdkDragStart,
  DragRef,
  Point,
} from '@angular/cdk/drag-drop'
import { BoardFlowsComponent } from './components/board-flows/board-flows.component'
import { ActiveStoryService } from 'src/app/shared/services/active-story.service'
import { boardFrame, node, storyEntryPoint } from 'src/app/core/interfaces/interfaces'
import { BoardBounds, BoardInsets, PanzoomService } from 'src/app/features/board/services/panzoom.service'
import { BoardDragAutoPanService } from './services/board-drag-auto-pan.service'
import { generateIDForNewNode } from 'src/app/shared/utils/tree-searching'
import { StoryEditorService } from './services/story-editor.service'
import { BoardAnchorRegistryService } from './services/board-anchor-registry.service'
import { BoardPreferencesService } from './services/board-preferences.service'
import { BoardJoinStroke, BoardPoint, ENTRY_POINT_ORIGIN, isBoardControl } from './board-interactions'
import { EntryPointComponent } from './components/entry-point/entry-point.component'
import { FrameColorsService } from './services/frame-colors.service'
import { FrameColorPickerComponent } from './components/frame-color-picker/frame-color-picker.component'
import { BasicButtonComponent } from 'src/app/shared/components/ui/basic-button/basic-button.component'
import { projectBoardJoins } from './board-join-projection'
import { BoardAnchorDirective } from './directives/board-anchor.directive'
import { EditableNameComponent } from 'src/app/shared/components/ui/editable-name/editable-name.component'
import { Subscription } from 'rxjs'
import { MobileModalDirective } from 'src/app/shared/directives/mobile-modal.directive'
import { LongPress } from './utils/long-press'
import { ViewportService } from 'src/app/core/services/viewport.service'

interface JoinCounts {
  incoming: number
  outgoing: number
}

const EMPTY_JOIN_COUNTS: JoinCounts = { incoming: 0, outgoing: 0 }

interface BoardOrigin {
  left: number
  top: number
  scale: number
}

interface SelectionTarget {
  nodeId: string
  left: number
  right: number
  top: number
  bottom: number
}

interface NodeSize {
  width: number
  height: number
}

interface FrameBounds {
  left: number
  top: number
  width: number
  height: number
}

interface BoardJoinTarget {
  nodeId: string
  toAnswer: boolean
  anchor: HTMLElement
}

interface JoinPress {
  pointerId: number
  storyId: string
  start: BoardPoint
  moved: boolean
  placing: boolean
}

import { TranslatePipe } from 'src/app/core/i18n/translate.pipe'
import { I18nService } from 'src/app/core/i18n/i18n.service'
import { ContextHelpComponent } from 'src/app/shared/context-help/context-help.component'
import { NODE_CONTEXT_HELP_TOPICS } from 'src/app/shared/context-help/context-help.topics'
import { elementAt } from 'src/app/shared/utils/dom'
import type { TranslationKey } from 'src/app/core/i18n/i18n.types'

export type CreatableNodeType = 'text' | 'content' | 'distributor' | 'end'

/** A new node's size before it is measured, to centre it where it is created. */
const NEW_NODE_SIZE = { width: 260, height: 160 }
const JOIN_CLICK_TOLERANCE_PX = 5

@Component({
  selector: 'polo-board',
  standalone: true,
  imports: [
    NodeComponent,
    EntryPointComponent,
    CdkDrag,
    CdkDragHandle,
    BoardFlowsComponent,
    BoardAnchorDirective,
    EditableNameComponent,
    TranslatePipe,
    ContextHelpComponent,
    FrameColorPickerComponent,
    MobileModalDirective,
    BasicButtonComponent,
  ],
  templateUrl: './board.component.html',
  styleUrls: ['./board.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [PanzoomService, BoardAnchorRegistryService, BoardDragAutoPanService],
})
export class BoardComponent implements OnInit, AfterViewInit, OnDestroy {
  @ViewChild('board') boardElement?: ElementRef<HTMLElement>
  @ViewChild(BoardFlowsComponent) boardFlows?: BoardFlowsComponent
  @ViewChildren('nodeDrag') nodeDrags?: QueryList<CdkDrag<string>>
  @ViewChildren(NodeComponent) nodeComponents?: QueryList<NodeComponent>

  @Input() playingNodeId?: string
  @Input() embedded = false
  private revealFrame?: number

  @Input() grid?: boolean
  @Input() groupControls = false
  @Input() initialZoom?: number
  @Input() focusElements: boolean = true
  @Input() initialPosition: { x: number; y: number } = { x: 0, y: 0 }
  @Input() zoomable: boolean = true
  /** Dragging near an edge moves the board; off for the small boards of the public site. */
  @Input() edgePan: boolean = true

  // Context menu: the most used kind first, in the same order as the creation buttons.
  readonly creatableNodeTypes: readonly CreatableNodeType[] = ['content', 'text', 'distributor', 'end']
  readonly nodeHelpTopics = NODE_CONTEXT_HELP_TOPICS
  contextMenuPosition = { x: 0, y: 0 }
  contextMenuActive = false
  /** The zoom when the menu opened: the menu undoes it, so it reads at full size on a small board. */
  contextMenuScale = 1
  /** The board's zoom as a percentage, for the controls that show it. */
  readonly zoomPercent = computed(() => Math.round(this.panzoom.scale() * 100))
  // Touch has no right click, so holding still on the board opens the same menu.
  private readonly changeDetector = inject(ChangeDetectorRef)
  readonly viewport = inject(ViewportService)
  private readonly longPress = new LongPress((event) => {
    this.openContextMenu(event)
    this.changeDetector.markForCheck()
  })
  joinStroke?: BoardJoinStroke
  private joinPress?: JoinPress
  private joinPlacement?: AbortController
  private readonly groupNavigation = signal<
    { storyId: string; groupId?: string } | undefined
  >(undefined)
  get currentGroupId(): string | undefined {
    const navigation = this.groupNavigation()
    return navigation?.storyId === this.activeStory.storyId()
      ? navigation.groupId
      : undefined
  }
  set currentGroupId(groupId: string | undefined) {
    this.groupNavigation.set({ storyId: this.activeStory.storyId(), groupId })
  }

  readonly entryOrigin = ENTRY_POINT_ORIGIN
  readonly projectedJoins = computed(() => {
    const tree = this.activeStory.entireTree()
    return projectBoardJoins(tree.nodes, this.currentGroupId, tree.entryPoint)
  })

  readonly visibleFrames = computed(() => {
    const visibleIds = new Set(this.visibleBoardNodes().map((node) => node.id))
    return (this.activeStory.entireTree().frames ?? []).filter(
      (frame) => frame.groupId === this.currentGroupId &&
        frame.nodeIds.some((id) => visibleIds.has(id))
    )
  })

  /**
   * Rendered node sizes. A ResizeObserver keeps them current so change
   * detection never has to read layout from the DOM.
   */
  private readonly nodeSizes = signal(new Map<string, NodeSize>())
  private nodeResize?: ResizeObserver
  private nodeResizeChanges?: Subscription
  private readonly observedNodes = new Map<Element, string>()

  // Template bindings run on every check of the board (each pointer move over
  // it), so frame geometry is derived once per tree, frame or size change.
  private readonly frameBoundsById = computed(() => {
    const nodes = new Map(
      this.visibleBoardNodes().map((storyNode) => [storyNode.id, storyNode])
    )
    const sizes = this.nodeSizes()
    const bounds = new Map<string, FrameBounds>()
    for (const frame of this.visibleFrames()) {
      bounds.set(frame.id, measureFrame(frame, nodes, sizes))
    }
    return bounds
  })

  private readonly frameByNode = computed(() => {
    const frames = new Map<string, boardFrame>()
    for (const frame of this.visibleFrames()) {
      for (const nodeId of frame.nodeIds) {
        if (!frames.has(nodeId)) frames.set(nodeId, frame)
      }
    }
    return frames
  })

  private readonly visibleBoardNodes = computed(() =>
    this.activeStory.entireTree().nodes.filter(
      (storyNode) => storyNode.groupId === this.currentGroupId
    )
  )

  private readonly boundaryPositions = computed(() => {
    const nodes = this.visibleBoardNodes()
    const group = this.currentGroup()
    const lefts = nodes.map((storyNode) => Number(storyNode.left) || 0)
    const tops = nodes.map((storyNode) => Number(storyNode.top) || 0)
    const top = Math.min(...tops, Number(group?.top) || 0)
    return {
      in: { left: Math.min(...lefts, Number(group?.left) || 0) - 280, top },
      out: { left: Math.max(...lefts, Number(group?.left) || 0) + 380, top },
    }
  })

  private readonly childCounts = computed(() => {
    const counts = new Map<string, number>()
    for (const storyNode of this.activeStory.entireTree().nodes) {
      if (storyNode.groupId) {
        counts.set(storyNode.groupId, (counts.get(storyNode.groupId) ?? 0) + 1)
      }
    }
    return counts
  })

  readonly joinCounts = computed(() => {
    const groups = new Map<string, JoinCounts>()
    const boundary: JoinCounts = { incoming: 0, outgoing: 0 }
    for (const storyJoin of this.projectedJoins()) {
      if (storyJoin.fromBoundary) boundary.incoming++
      if (storyJoin.toBoundary) boundary.outgoing++
      if (storyJoin.toAnchor.endsWith('_group-entry')) {
        const groupId = storyJoin.toAnchor.slice(0, -'_group-entry'.length)
        const counts = groups.get(groupId) ?? { incoming: 0, outgoing: 0 }
        counts.incoming++
        groups.set(groupId, counts)
      }
      if (storyJoin.fromAnchor.endsWith('_group-exit')) {
        const groupId = storyJoin.fromAnchor.slice(0, -'_group-exit'.length)
        const counts = groups.get(groupId) ?? { incoming: 0, outgoing: 0 }
        counts.outgoing++
        groups.set(groupId, counts)
      }
    }
    return { groups, boundary }
  })
  private readonly activeNodeSelection = signal<
    { storyId: string; nodeId: string } | undefined
  >(undefined)
  readonly activeNodeId = computed(() => {
    const selection = this.activeNodeSelection()
    return selection?.storyId === this.activeStory.storyId()
      ? selection.nodeId
      : undefined
  })
  selectedNodeIds = new Set<string>()
  selectionBox?: { left: number; top: number; width: number; height: number }
  private selectionPointerId?: number
  private selectionStart?: BoardPoint
  private selectionScreenStart?: BoardPoint
  // Measured once per marquee: panzoom is paused, so nothing moves meanwhile
  // and pointer moves can hit-test without forcing a layout.
  private selectionOrigin?: BoardOrigin
  private selectionTargets: SelectionTarget[] = []
  private nodeDragging = false
  private groupDrag?: {
    sourceId: string
    positions: Map<string, Point>
    origin: Point
  }
  private readonly frameDragPositions = new Map<
    string,
    { x: number; y: number; position: Point }
  >()
  private readonly nodeDragPositions = new Map<
    string,
    { left: number; top: number; position: Point }
  >()

  get isDrawingJoin() {
    return !!this.joinStroke
  }

  readonly constrainNodePosition = (
    pointerPosition: Point,
    dragRef: DragRef,
    dimensions: DOMRect,
    pickupPosition: Point
  ): Point => {
    const constrained = this.dragAutoPan.constrainPosition(pointerPosition, dragRef, dimensions, pickupPosition)
    if (constrained) return constrained
    const scale = this.panzoom.getScale()
    const initialPointerX = dimensions.left + pickupPosition.x
    const initialPointerY = dimensions.top + pickupPosition.y

    return {
      x: dimensions.left + (pointerPosition.x - initialPointerX) / scale,
      y: dimensions.top + (pointerPosition.y - initialPointerY) / scale,
    }
  }

  @HostListener('document:pointerdown', ['$event'])
  handleDocumentPointerDown(event: PointerEvent) {
    const target = event.target
    if (target instanceof Element &&
      this.boardElement?.nativeElement.contains(target.closest('polo-node, .groupNode'))) return
    this.clearActiveNode()
  }

  @HostListener('document:keydown', ['$event'])
  handleBoardKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape' && !event.altKey && !event.ctrlKey &&
      !event.metaKey && !event.shiftKey) {
      this.handleEscape()
      return
    }

    const target = event.target
    // A split workspace has other keyboard controls: board shortcuts must not
    // act on an editing selection while focus is in the linear view or menus.
    if (target instanceof Element && target !== document.body &&
      !this.boardElement?.nativeElement.parentElement?.contains(target)) return
    if (
      event.repeat || event.altKey || event.shiftKey ||
      this.isDrawingJoin || this.selectionPointerId !== undefined ||
      (target instanceof Element && target.closest(
        'input, textarea, select, [contenteditable], [role="textbox"], dialog, [role="dialog"]'
      ))
    ) return

    const modifier = event.ctrlKey || event.metaKey
    const key = event.key.toLowerCase()
    if (modifier && this.groupControls && key === 'g' && this.canGroupSelection()) {
      event.preventDefault()
      this.groupSelection()
      return
    }
    if (modifier && this.groupControls && key === 'f' && this.canFrameSelection()) {
      event.preventDefault()
      this.frameSelection()
      return
    }

    const nodeId = this.activeNodeId()
    const storyNode = this.visibleNodes().find((node) => node.id === nodeId)
    if (!storyNode) return
    if (key === 'delete' && !modifier) {
      event.preventDefault()
      if (storyNode.type === 'group') this.ungroup(storyNode.id)
      else {
        this.clearActiveNode()
        void this.removeNode({ nodeId: storyNode.id })
      }
    } else if (modifier && key === 'u' && this.frameForNode(storyNode.id)) {
      event.preventDefault()
      this.removeNodeFromFrame(storyNode.id)
    } else if (modifier && key === 'd' && storyNode.type !== 'group') {
      event.preventDefault()
      this.duplicateNode(storyNode.id)
    } else if (modifier && key === 'i' && storyNode.type !== 'group' && storyNode.type !== 'distributor') {
      const nodeComponent = this.nodeComponents?.find((component) => component.nodeId === storyNode.id)
      if (nodeComponent?.openImagePicker()) event.preventDefault()
    }
  }

  handleEscape() {
    this.dragAutoPan.stop()
    this.stopJoin()
    if (this.selectionPointerId !== undefined) {
      this.stopSelection()
      this.panzoom.resumeDrag()
    }
    this.selectedNodeIds = new Set()
  }

  @HostListener('contextmenu', ['$event'])
  handleRightClick(event: MouseEvent) {
    const target = event.target as HTMLElement
    if (!target) return

    if (target.classList.contains('board')) {
      event.preventDefault() // Prevent the default context menu from appearing
      // On macOS, Ctrl+click is a right click: the marquee it starts is not a request for the menu.
      if (this.selectionPointerId !== undefined) return
      if (this.isDrawingJoin) {
        this.stopJoin()
      } else {
        this.openContextMenu(event)
      }
    }
  }

  constructor(
    public panzoom: PanzoomService,
    private dragAutoPan: BoardDragAutoPanService,
    public activeStory: ActiveStoryService,
    private storyEditor: StoryEditorService,
    private preferences: BoardPreferencesService,
    private anchorRegistry: BoardAnchorRegistryService,
    private i18n: I18nService,
    public frameColors: FrameColorsService
  ) {}

  ngOnInit() {
    // Sets if the board elements should focus on create or not (for the landing page)
    this.panzoom.focusElements = this.focusElements
    this.dragAutoPan.edgePan = this.edgePan
  }

  ngAfterViewInit(): void {
    this.panzoom.createPanzoomBoard(this.boardElement?.nativeElement, {
      initialPosition: this.initialPosition,
      initialZoom: this.initialZoom,
      zoomable: this.zoomable,
    })
    if (typeof ResizeObserver !== 'undefined') {
      this.nodeResize = new ResizeObserver((entries) => this.measureNodes(entries))
      this.observeNodes()
      this.nodeResizeChanges = this.nodeDrags?.changes.subscribe(() => this.observeNodes())
    }
  }

  ngOnDestroy() {
    this.longPress.cancel()
    this.stopJoin()
    this.cancelNodeReveal()
    this.dragAutoPan.destroy()
    this.panzoom.destroy()
    this.nodeResizeChanges?.unsubscribe()
    this.nodeResize?.disconnect()
  }

  private observeNodes() {
    const current = new Map<Element, string>(
      (this.nodeDrags?.toArray() ?? []).map((drag) => [drag.element.nativeElement, drag.data])
    )
    let removed = false
    for (const element of this.observedNodes.keys()) {
      if (!current.has(element)) {
        this.nodeResize?.unobserve(element)
        this.observedNodes.delete(element)
        removed = true
      }
    }
    for (const [element, nodeId] of current) {
      if (this.observedNodes.get(element) === nodeId) continue
      this.observedNodes.set(element, nodeId)
      // Observing reports the initial size, so new nodes get measured too.
      this.nodeResize?.observe(element)
    }
    if (removed) {
      const ids = new Set(current.values())
      this.nodeSizes.update((sizes) =>
        new Map([...sizes].filter(([nodeId]) => ids.has(nodeId)))
      )
    }
  }

  private measureNodes(entries: ResizeObserverEntry[]) {
    let sizes: Map<string, NodeSize> | undefined
    for (const entry of entries) {
      const nodeId = this.observedNodes.get(entry.target)
      if (!nodeId) continue
      // Layout is already fresh when observers run, so this read is cheap.
      const element = entry.target as HTMLElement
      const width = element.offsetWidth
      const height = element.offsetHeight
      const previous = (sizes ?? this.nodeSizes()).get(nodeId)
      if (previous?.width === width && previous.height === height) continue
      sizes ??= new Map(this.nodeSizes())
      sizes.set(nodeId, { width, height })
    }
    if (sizes) this.nodeSizes.set(sizes)
  }

  /** Reveal a playthrough node without changing the author's editing selection. */
  public revealNode(nodeId: string, insets?: BoardInsets) {
    const node = this.activeStory.entireTree().nodes.find(node => node.id === nodeId)
    if (!node) return
    this.cancelNodeReveal()
    this.currentGroupId = node.groupId
    this.revealFrame = requestAnimationFrame(() => {
      this.revealFrame = undefined
      const current = this.activeStory.entireTree().nodes.find(node => node.id === nodeId)
      if (current) this.panzoom.centerToNode(current, true, insets)
      this.refreshFlows()
    })
  }

  public cancelNodeReveal() {
    if (this.revealFrame !== undefined) cancelAnimationFrame(this.revealFrame)
    this.revealFrame = undefined
    this.panzoom.stopCentering()
  }

  public centerToNode(node: node | undefined) {
    if (!node) return

    this.clearActiveNode()
    this.currentGroupId = node.groupId
    this.selectedNodeIds = new Set()
    this.panzoom.centerToNode(node)
  }

  public centerToEntryPoint() {
    const entry = this.activeStory.entireTree().entryPoint
    if (!entry) return
    this.currentGroupId = undefined
    this.selectedNodeIds = new Set()
    this.clearActiveNode()
    this.panzoom.centerToNode(entry)
  }

  public goTo(x: number, y: number) {
    this.panzoom.goTo(x, y)
  }

  public refreshFlows() {
    this.boardFlows?.scheduleRefresh()
  }

  commitEdits() {
    this.nodeComponents?.forEach(component => component.commitEdits())
  }

  historyRestored() {
    if (this.currentGroupId && !this.currentGroup()) this.currentGroupId = undefined
    const visibleIds = new Set(this.visibleNodes().map(node => node.id))
    this.selectedNodeIds = new Set([...this.selectedNodeIds].filter(id => visibleIds.has(id)))
    if (!visibleIds.has(this.activeNodeId() ?? '')) this.clearActiveNode()
    this.refreshFlows()
  }

  get isInteracting(): boolean {
    return this.isDrawingJoin || this.selectionPointerId !== undefined ||
      !!this.groupDrag || this.nodeDragging
  }

  visibleNodes(): node[] {
    return this.visibleBoardNodes()
  }

  boundaryPosition(side: 'in' | 'out') {
    return this.boundaryPositions()[side]
  }

  groupPortCounts(groupId: string): JoinCounts {
    return this.joinCounts().groups.get(groupId) ?? EMPTY_JOIN_COUNTS
  }

  nodeChildCount(groupId: string): number {
    return this.childCounts().get(groupId) ?? 0
  }

  currentGroup(): node | undefined {
    return this.activeStory.entireTree().nodes.find(
      (storyNode) =>
        storyNode.id === this.currentGroupId && storyNode.type === 'group'
    )
  }

  canFrameSelection(): boolean {
    return (
      this.selectedNodeIds.size >= 2 &&
      this.visibleNodes().filter((storyNode) => this.selectedNodeIds.has(storyNode.id))
        .length === this.selectedNodeIds.size
    )
  }

  frameSelection() {
    if (!this.canFrameSelection()) return
    if (this.storyEditor.frameNodes(this.selectedNodeIds, this.currentGroupId)) {
      this.selectedNodeIds = new Set()
      this.closeContextMenu()
    }
  }

  renameFrame(frameId: string, event: Event) {
    this.storyEditor.renameFrame(frameId, (event.target as HTMLInputElement).value)
  }

  removeFrame(frameId: string) {
    this.storyEditor.removeFrame(frameId)
  }

  frameForNode(nodeId: string): boardFrame | undefined {
    return this.frameByNode().get(nodeId)
  }

  removeNodeFromFrame(nodeId: string) {
    const frame = this.frameForNode(nodeId)
    const storyNode = this.visibleNodes().find((node) => node.id === nodeId)
    if (!frame || !storyNode) return
    const bounds = this.frameBounds(frame)
    this.storyEditor.removeNodeFromFrame(nodeId, {
      x: bounds.left + bounds.width + 48,
      y: Number(storyNode.top) || 0,
    })
    this.refreshFlows()
  }

  frameBounds(frame: boardFrame): FrameBounds {
    return this.frameBoundsById().get(frame.id) ?? measureFrame(
      frame,
      new Map(this.visibleNodes().map((storyNode) => [storyNode.id, storyNode])),
      this.nodeSizes()
    )
  }

  getFrameDragPosition(frame: boardFrame): Point {
    const { left: x, top: y } = this.frameBounds(frame)
    const cached = this.frameDragPositions.get(frame.id)
    if (cached?.x === x && cached.y === y) return cached.position
    const position = { x, y }
    this.frameDragPositions.set(frame.id, { x, y, position })
    return position
  }

  canGroupSelection(): boolean {
    return (
      this.selectedNodeIds.size >= 2 &&
      this.visibleNodes().filter((storyNode) => this.selectedNodeIds.has(storyNode.id))
        .length === this.selectedNodeIds.size
    )
  }

  groupSelection() {
    if (!this.canGroupSelection()) return
    const groupId = this.storyEditor.groupNodes(
      this.selectedNodeIds,
      this.currentGroupId
    )
    if (groupId) {
      this.selectedNodeIds = new Set()
      this.closeContextMenu()
      this.refreshFlows()
    }
  }

  enterGroup(groupId: string) {
    const group = this.visibleNodes().find(
      (storyNode) => storyNode.id === groupId && storyNode.type === 'group'
    )
    if (!group) return
    this.currentGroupId = groupId
    this.selectedNodeIds = new Set()
    this.clearActiveNode()
    this.closeContextMenu()
    const first = this.visibleNodes()[0]
    if (first) this.panzoom.centerToNode(first)
    this.refreshFlows()
  }

  leaveGroup() {
    const group = this.currentGroup()
    if (!group) return
    this.currentGroupId = group.groupId
    this.selectedNodeIds = new Set()
    this.clearActiveNode()
    this.closeContextMenu()
    this.panzoom.centerToNode(group)
    this.refreshFlows()
  }

  ungroup(groupId: string) {
    this.storyEditor.ungroupNodes(groupId)
    this.selectedNodeIds = new Set()
    this.clearActiveNode()
    this.refreshFlows()
  }

  renameGroup(groupId: string, value: string) {
    this.storyEditor.updateNodeText(groupId, value.trim() || this.i18n.t('board.groups.defaultName'))
    this.activeStory.endHistoryCoalescing()
  }

  nodeTypeName(type: CreatableNodeType) {
    return this.i18n.t(`board.node.types.${type}`)
  }

  nodeTypeDescription(type: CreatableNodeType): TranslationKey {
    return `board.create.types.${type}.description`
  }

  openContextMenu(event: MouseEvent) {
    event.preventDefault()

    this.contextMenuPosition = this.getBoardPosition(event)
    this.contextMenuScale = this.panzoom.getScale()

    this.contextMenuActive = true
  }

  /** The creation menu from a button, as a right click in the middle of the visible board. */
  openCreateMenu() {
    this.contextMenuPosition = this.visibleCenter()
    this.contextMenuScale = this.panzoom.getScale()
    this.contextMenuActive = true
    this.changeDetector.markForCheck()
  }

  /**
   * A node of a kind in the middle of the visible board, or, on the spot of a node created there
   * before, a little further down and right so it is not hidden behind it.
   */
  createNodeInView(type: CreatableNodeType) {
    this.closeContextMenu()
    const center = this.visibleCenter()
    const position = { left: Math.round(center.x - NEW_NODE_SIZE.width / 2), top: Math.round(center.y - NEW_NODE_SIZE.height / 2) }
    const taken = (left: number, top: number) => this.visibleNodes().some((storyNode) =>
      Math.abs((Number(storyNode.left) || 0) - left) < 24 && Math.abs((Number(storyNode.top) || 0) - top) < 24)
    while (taken(position.left, position.top)) {
      position.left += 40
      position.top += 40
    }
    const created = this.createNode(position, type)
    this.activateNode(created.id)
    this.changeDetector.markForCheck()
    return created
  }

  zoomBy(factor: number) {
    this.panzoom.zoomBy(factor)
  }

  zoomTo(scale: number) {
    this.panzoom.zoomTo(scale)
  }

  /** Show every node and Start of the open level at once, clear of the panels over the board. */
  fitToView(insets: BoardInsets) {
    const sizes = this.nodeSizes()
    const items: { left: number; top: number; width: number; height: number }[] = this.visibleNodes().map((storyNode) => ({
      left: Number(storyNode.left) || 0,
      top: Number(storyNode.top) || 0,
      ...(sizes.get(storyNode.id) ?? NEW_NODE_SIZE),
    }))
    const entry = this.currentGroupId ? undefined : this.activeStory.entireTree().entryPoint
    if (entry) items.push({ left: Number(entry.left) || 0, top: Number(entry.top) || 0, width: 140, height: 60 })
    if (!items.length) return
    const bounds: BoardBounds = {
      left: Math.min(...items.map((item) => item.left)),
      top: Math.min(...items.map((item) => item.top)),
      right: Math.max(...items.map((item) => item.left + item.width)),
      bottom: Math.max(...items.map((item) => item.top + item.height)),
    }
    this.panzoom.fitBounds(bounds, insets)
    this.refreshFlows()
  }

  /** The middle of the part of the board on screen, in board coordinates. */
  private visibleCenter(): BoardPoint {
    const viewport = this.boardElement?.nativeElement.parentElement?.getBoundingClientRect()
    if (!viewport) return { x: 0, y: 0 }
    return this.getBoardPosition({ x: viewport.left + viewport.width / 2, y: viewport.top + viewport.height / 2 })
  }

  closeContextMenu() {
    this.contextMenuActive = false
  }

  checkDragStart(event: PointerEvent) {
    // Any new press, such as a second finger for a pinch, ends the previous one.
    this.longPress.cancel()
    if (event.button !== 0 || this.joinPress || this.selectionPointerId !== undefined) return
    this.dragAutoPan.prepare(event)

    const board = this.boardElement?.nativeElement
    if (event.target === board) {
      // Shift, Ctrl or Cmd: Shift is what other canvases use, and Ctrl+click is a right click on macOS.
      if (event.shiftKey || event.ctrlKey || event.metaKey) {
        this.selectionPointerId = event.pointerId
        this.selectionOrigin = this.getBoardOrigin()
        this.selectionTargets = this.measureSelectionTargets()
        this.selectionStart = this.getBoardPosition(event, this.selectionOrigin)
        this.selectionScreenStart = { x: event.clientX, y: event.clientY }
        this.selectedNodeIds = new Set()
        this.selectionBox = {
          left: this.selectionStart.x,
          top: this.selectionStart.y,
          width: 0,
          height: 0,
        }
        board.setPointerCapture(event.pointerId)
        this.panzoom.pauseDrag()
        event.preventDefault()
      } else {
        this.selectedNodeIds = new Set()
        this.longPress.down(event)
      }
      this.clearActiveNode()
      return
    }

    const target = event.target
    if (!(target instanceof HTMLElement)) return

    const origin = target.closest<HTMLElement>('[data-board-origin]')
    const originId = origin?.dataset['boardOrigin']
    if (!origin || !originId || !board?.contains(origin)) return

    this.closeContextMenu()
    this.joinStroke = {
      originId,
      from: origin,
      to: { x: event.clientX, y: event.clientY },
    }
    this.captureJoinPress(board, event, false)
  }

  private captureJoinPress(board: HTMLElement, event: PointerEvent, placing: boolean) {
    this.joinPress = {
      pointerId: event.pointerId,
      storyId: this.activeStory.storyId(),
      start: { x: event.clientX, y: event.clientY },
      moved: false,
      placing,
    }
    board.setPointerCapture(event.pointerId)
    this.panzoom.pauseDrag()
  }

  checkDrag(event: PointerEvent) {
    this.longPress.move(event)
    if (event.pointerId === this.selectionPointerId && this.selectionStart) {
      const position = this.getBoardPosition(event, this.selectionOrigin)
      this.selectionBox = {
        left: Math.min(this.selectionStart.x, position.x),
        top: Math.min(this.selectionStart.y, position.y),
        width: Math.abs(position.x - this.selectionStart.x),
        height: Math.abs(position.y - this.selectionStart.y),
      }
      this.updateSelection(event)
      return
    }
    const press = this.joinPress
    if (!this.joinStroke || (press && event.pointerId !== press.pointerId)) return
    if (press) press.moved ||= this.joinPressMoved(press, event)

    const joinTarget = this.getJoinTarget(this.getElementAtPointer(event))
    const to = joinTarget
      ? this.getElementCenter(joinTarget.anchor)
      : { x: event.clientX, y: event.clientY }

    this.joinStroke = { ...this.joinStroke, to }
  }

  checkDragStop(event: PointerEvent) {
    this.longPress.cancel()
    if (event.pointerId === this.selectionPointerId) {
      this.checkDrag(event)
      this.stopSelection()
      this.panzoom.resumeDrag()
      return
    }
    if (event.button !== 0) return

    const press = this.joinPress
    if (press && event.pointerId !== press.pointerId) return
    const stroke = this.joinStroke
    if (!stroke || !press) {
      this.panzoom.resumeDrag()
      return
    }
    const board = this.boardElement?.nativeElement
    if (!board?.contains(stroke.from) || press.storyId !== this.activeStory.storyId()) {
      this.stopJoin()
      return
    }

    const elementAtPointer = this.getElementAtPointer(event)
    const returnedToOrigin = stroke.from.contains(elementAtPointer ?? null)
    const moved = press.moved || this.joinPressMoved(press, event)
    if (!press.placing && !moved && returnedToOrigin) {
      this.waitForJoinPlacement(board, stroke, press.storyId)
      return
    }

    if (!returnedToOrigin && (!press.placing || !moved)) {
      const joinTarget = this.getJoinTarget(elementAtPointer)
      if (joinTarget) {
        this.storyEditor.updateJoinOfOption(
          stroke.originId,
          joinTarget.nodeId,
          joinTarget.toAnswer
        )
      } else if (
        this.isInsideBoard(elementAtPointer) &&
        !elementAtPointer?.closest('polo-node, polo-entry-point, .groupNode, .boundaryNode')
      ) {
        this.addNode(event, 'content')
      }
    }

    this.stopJoin()
  }

  private joinPressMoved(press: JoinPress, event: BoardPoint) {
    return Math.hypot(event.x - press.start.x, event.y - press.start.y) >= JOIN_CLICK_TOLERANCE_PX
  }

  private waitForJoinPlacement(board: HTMLElement, stroke: BoardJoinStroke, storyId: string) {
    this.releaseJoinPress()
    stroke.from.classList.add('union_point--joining')
    this.joinStroke = { ...stroke, to: this.getElementCenter(stroke.from) }
    const placement = new AbortController()
    this.joinPlacement = placement
    // Capture the next press before node controls can edit, focus or start a drag.
    board.ownerDocument.addEventListener('pointerdown', (event) => {
      if (!event.composedPath().includes(board) || !board.contains(stroke.from) || storyId !== this.activeStory.storyId()) {
        this.stopJoin()
        this.changeDetector.markForCheck()
        return
      }
      if (event.button !== 0) return
      placement.abort()
      event.preventDefault()
      event.stopPropagation()
      this.captureJoinPress(board, event, true)
    }, { capture: true, signal: placement.signal })
  }

  cancelJoin(event: PointerEvent) {
    this.longPress.cancel()
    if (event.pointerId === this.selectionPointerId) {
      this.stopSelection()
      this.selectedNodeIds = new Set()
      this.panzoom.resumeDrag()
      return
    }
    if (event.pointerId === this.joinPress?.pointerId) this.stopJoin()
  }

  private stopJoin() {
    this.joinPlacement?.abort()
    this.joinPlacement = undefined
    this.joinStroke?.from.classList.remove('union_point--joining')
    this.joinStroke = undefined
    this.releaseJoinPress()
  }

  private releaseJoinPress() {
    if (!this.joinPress) return
    const board = this.boardElement?.nativeElement
    const { pointerId } = this.joinPress
    this.joinPress = undefined
    if (board?.hasPointerCapture(pointerId)) board.releasePointerCapture(pointerId)
    this.panzoom.resumeDrag()
  }

  private stopSelection() {
    const board = this.boardElement?.nativeElement
    const pointerId = this.selectionPointerId
    this.selectionPointerId = undefined
    this.selectionStart = undefined
    this.selectionScreenStart = undefined
    this.selectionOrigin = undefined
    this.selectionTargets = []
    this.selectionBox = undefined
    if (
      board &&
      pointerId !== undefined &&
      board.hasPointerCapture(pointerId)
    ) {
      board.releasePointerCapture(pointerId)
    }
  }

  private updateSelection(event: PointerEvent) {
    const start = this.selectionScreenStart
    if (!start) return
    const left = Math.min(start.x, event.clientX)
    const right = Math.max(start.x, event.clientX)
    const top = Math.min(start.y, event.clientY)
    const bottom = Math.max(start.y, event.clientY)
    const selected = new Set<string>()

    for (const target of this.selectionTargets) {
      if (
        target.left <= right &&
        target.right >= left &&
        target.top <= bottom &&
        target.bottom >= top
      ) {
        selected.add(target.nodeId)
      }
    }
    this.selectedNodeIds = selected
  }

  private measureSelectionTargets(): SelectionTarget[] {
    return (this.nodeDrags?.toArray() ?? []).map((drag) => {
      const rect = drag.element.nativeElement.getBoundingClientRect()
      return {
        nodeId: drag.data,
        left: rect.left,
        right: rect.right,
        top: rect.top,
        bottom: rect.bottom,
      }
    })
  }

  nodePointerDown(nodeId: string, event?: PointerEvent) {
    if (!this.selectedNodeIds.has(nodeId)) this.selectedNodeIds = new Set()
    const target = event?.target
    if (target instanceof Element && !isBoardControl(target)) {
      (event?.currentTarget as HTMLElement | null)?.querySelector<HTMLElement>(
        '.node__header, .groupNode__header'
      )?.focus({ preventScroll: true })
    }
    this.activateNode(nodeId)
    this.panzoom.pauseDrag()
  }

  activateNode(nodeId: string) {
    this.activeNodeSelection.set({ storyId: this.activeStory.storyId(), nodeId })
  }

  private clearActiveNode() {
    this.activeNodeSelection.set(undefined)
  }

  focusNode(event: MouseEvent) {
    this.setNodeZIndex(event.currentTarget, 1)
  }
  blurNode(event: MouseEvent) {
    this.setNodeZIndex(event.currentTarget, 0)
  }
  nodeDragStarted(event: CdkDragStart<string>) {
    this.nodeDragging = true
    this.activateNode(event.source.data)
    this.setNodeZIndex(event.source.element.nativeElement, 1)
    const storyNode = this.visibleNodes().find((node) => node.id === event.source.data)
    if (!storyNode) return
    const origin = this.getNodeDragPosition(storyNode)
    if (
      !this.selectedNodeIds.has(event.source.data) ||
      this.selectedNodeIds.size < 2
    ) {
      this.startDragAutoPan(event, origin)
      return
    }

    const positions = new Map<string, Point>()
    const storyNodes = new Map(
      this.visibleNodes().map((node) => [node.id, node])
    )
    for (const drag of this.nodeDrags ?? []) {
      const storyNode = storyNodes.get(drag.data)
      if (storyNode && this.selectedNodeIds.has(drag.data)) {
        positions.set(drag.data, {
          x: Number(storyNode.left) || 0,
          y: Number(storyNode.top) || 0,
        })
      }
    }
    if (positions.size > 1) {
      this.groupDrag = {
        sourceId: event.source.data,
        positions,
        origin: positions.get(event.source.data)!,
      }
    }
    this.startDragAutoPan(event, origin)
  }

  private startDragAutoPan(event: CdkDragStart<string>, origin: Point) {
    const source = event.source
    const viewport = this.boardElement?.nativeElement.parentElement
    if (!viewport) return
    const followers = []
    for (const drag of this.nodeDrags ?? []) {
      const position = this.groupDrag?.positions.get(drag.data)
      if (position && drag !== source) followers.push({ source: drag, origin: position })
    }
    this.dragAutoPan.start(source, origin, viewport, followers, () => this.refreshDragFlows(source), event.event)
  }

  private refreshDragFlows(source: CdkDrag<string>) {
    this.boardFlows?.scheduleRefresh(this.groupDrag?.positions.keys() ?? [source.data])
  }

  entryDragStarted(event: CdkDragStart<string>) {
    this.nodeDragging = true
    const entry = this.activeStory.entireTree().entryPoint
    if (entry) this.startDragAutoPan(event, this.getNodeDragPosition(entry))
  }

  frameDragStarted(event: CdkDragStart<string>, frame: boardFrame) {
    this.clearActiveNode()
    this.panzoom.pauseDrag()
    const members = new Set(frame.nodeIds)
    const positions = new Map<string, Point>()
    for (const storyNode of this.visibleNodes()) {
      if (members.has(storyNode.id)) {
        positions.set(storyNode.id, {
          x: Number(storyNode.left) || 0,
          y: Number(storyNode.top) || 0,
        })
      }
    }
    this.groupDrag = {
      sourceId: event.source.data,
      positions,
      origin: this.getFrameDragPosition(frame),
    }
    this.startDragAutoPan(event, this.groupDrag.origin)
  }

  frameDragEnded(event: CdkDragEnd<string>) {
    this.dragAutoPan.finish(event.source)
    this.commitGroupDrag(event.source)
    this.groupDrag = undefined
    this.panzoom.resumeDrag()
    this.refreshFlows()
  }

  private frameAtDropPoint(dropPoint?: Point): boardFrame | undefined {
    if (!dropPoint || !this.boardElement) return undefined
    const point = this.getBoardPosition(dropPoint)
    // Frames later in the tree are painted above earlier frames.
    return [...this.visibleFrames()].reverse().find((frame) => {
      const bounds = this.frameBounds(frame)
      return point.x >= bounds.left && point.x <= bounds.left + bounds.width &&
        point.y >= bounds.top && point.y <= bounds.top + bounds.height
    })
  }

  private commitGroupDrag(source: CdkDrag<string>, frameId?: string) {
    const drag = this.groupDrag
    if (!drag || drag.sourceId !== source.data) return false
    const current = source.getFreeDragPosition()
    const dx = current.x - drag.origin.x
    const dy = current.y - drag.origin.y
    const positions = new Map<string, Point>()
    for (const [id, position] of drag.positions) {
      positions.set(id, { x: position.x + dx, y: position.y + dy })
    }
    this.storyEditor.updateNodePositions(
      positions,
      frameId ? { frameId, nodeIds: new Set(positions.keys()) } : undefined
    )
    return true
  }

  entryDragEnded(event: CdkDragEnd<string>) {
    this.dragAutoPan.finish(event.source)
    this.nodeDragging = false
    const position = event.source.getFreeDragPosition()
    this.storyEditor.updateNodePosition(ENTRY_POINT_ORIGIN, position.x, position.y)
    this.panzoom.resumeDrag()
    this.refreshFlows()
  }

  nodeDragEnded(event: CdkDragEnd<string>, storyNode: node) {
    this.dragAutoPan.finish(event.source)
    this.nodeDragging = false
    const dragPosition = event.source.getFreeDragPosition()
    const frame = this.frameAtDropPoint(event.dropPoint)
    if (!this.commitGroupDrag(event.source, frame?.id)) {
      if (frame) {
        this.storyEditor.updateNodePositions(
          new Map([[storyNode.id, dragPosition]]),
          { frameId: frame.id, nodeIds: new Set([storyNode.id]) }
        )
      } else {
        this.storyEditor.updateNodePosition(
          storyNode.id,
          dragPosition.x,
          dragPosition.y
        )
      }
    }
    this.groupDrag = undefined
    this.panzoom.resumeDrag()
    this.boardFlows?.scheduleRefresh()
  }
  nodeDragCheck(event: CdkDragMove<string>) {
    this.dragAutoPan.moved(event.source)
    this.refreshDragFlows(event.source)
  }

  getNodeDragPosition(storyNode: node | storyEntryPoint): Point {
    const id = 'id' in storyNode ? storyNode.id : ENTRY_POINT_ORIGIN
    const left = Number(storyNode.left) || 0
    const top = Number(storyNode.top) || 0
    const cached = this.nodeDragPositions.get(id)

    if (cached && cached.left === left && cached.top === top) {
      return cached.position
    }

    const position = { x: left, y: top }
    this.nodeDragPositions.set(id, { left, top, position })

    return position
  }

  setActiveNode(nodeId: string, storyId: string) {
    this.activateNode(nodeId)
    this.preferences.setActiveNode(storyId, nodeId)
  }

  addNode(
    event: MouseEvent,
    type: CreatableNodeType
  ): void {
    if (this.contextMenuActive) {
      this.contextMenuActive = false
      this.createNode(
        {
          top: this.contextMenuPosition.y,
          left: this.contextMenuPosition.x,
        },
        type
      )

      return
    }

    const stroke = this.joinStroke
    if (stroke) {
      const position = this.getBoardPosition(event)
      this.storyEditor.batch(() => {
        const newNodeInfo = this.createNode(
          { top: position.y, left: position.x },
          type
        )
        this.storyEditor.updateJoinOfOption(stroke.originId, newNodeInfo.id)
      })
    }
  }

  createNode(
    position: { top: string | number; left: string | number },
    type: CreatableNodeType
  ) {
    const newNodeInfo: node = {
      id: generateIDForNewNode(this.activeStory.entireTree().nodes),
      type,
      top: position.top,
      left: position.left,
      groupId: this.currentGroupId,
    }
    this.storyEditor.createNode(newNodeInfo)
    this.focusNewNode(newNodeInfo.id)

    return newNodeInfo
  }

  duplicateNode(nodeId: string) {
    const idForNewNode = generateIDForNewNode(
      this.activeStory.entireTree().nodes
    )
    this.storyEditor.duplicateNode(nodeId, idForNewNode)
    this.focusNewNode(idForNewNode)
  }

  private focusNewNode(nodeId: string) {
    if (!this.panzoom.focusElements) return
    setTimeout(() => this.nodeComponents?.find(component => component.nodeId === nodeId)?.richTextField?.focusPreview(), 0)
  }

  removeNode(event: { nodeId: string }) {
    this.storyEditor.removeNode(event.nodeId)
    this.selectedNodeIds.delete(event.nodeId)
    if (this.activeNodeId() === event.nodeId) this.clearActiveNode()

    const storyId = this.activeStory.storyId()
    if (this.preferences.getActiveNode(storyId) === event.nodeId) {
      this.preferences.setActiveNode(storyId, this.activeStory.initialNode()?.id ?? '')
    }
  }

  private getBoardPosition(event: BoardPoint, origin = this.getBoardOrigin()) {
    if (!origin) return { x: 0, y: 0 }

    return {
      x: (event.x - origin.left) / origin.scale,
      y: (event.y - origin.top) / origin.scale,
    }
  }

  private getBoardOrigin(): BoardOrigin | undefined {
    const boardElement = this.boardElement?.nativeElement
    if (!boardElement) return undefined

    const boardRect = boardElement.getBoundingClientRect()
    return {
      left: boardRect.left,
      top: boardRect.top,
      scale: boardRect.width / boardElement.offsetWidth || 1,
    }
  }

  private isInsideBoard(target: EventTarget | null | undefined) {
    return (
      target instanceof Node &&
      !!this.boardElement?.nativeElement.contains(target)
    )
  }

  private getJoinTarget(elementAtPointer: Element | undefined): BoardJoinTarget | undefined {
    const targetArea = elementAtPointer?.closest<HTMLElement>(
      '[data-board-join-node]'
    )
    const board = this.boardElement?.nativeElement
    if (!targetArea || !board?.contains(targetArea)) return undefined

    const nodeId = targetArea.dataset['boardJoinNode']
    const anchorId = targetArea.dataset['boardJoinAnchor']
    if (!nodeId || !anchorId) return undefined
    if (this.joinStroke?.originId === ENTRY_POINT_ORIGIN &&
      targetArea.dataset['boardJoinToAnswers'] === 'true') return undefined

    const anchor = this.anchorRegistry.get(anchorId)
    if (!anchor) return undefined

    return {
      nodeId,
      toAnswer: targetArea.dataset['boardJoinToAnswers'] === 'true',
      anchor,
    }
  }

  private getElementAtPointer(event: BoardPoint) {
    const board = this.boardElement?.nativeElement
    const element = board ? elementAt(board, event.x, event.y) : document.elementFromPoint(event.x, event.y)
    return element ?? undefined
  }

  private getElementCenter(element: HTMLElement): BoardPoint {
    const rect = element.getBoundingClientRect()
    return {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
    }
  }

  private setNodeZIndex(target: EventTarget | null, zIndex: number) {
    if (target instanceof HTMLElement) target.style.zIndex = String(zIndex)
  }
}

function measureFrame(
  frame: boardFrame,
  nodes: ReadonlyMap<string, node>,
  sizes: ReadonlyMap<string, NodeSize>
): FrameBounds {
  const members = frame.nodeIds.flatMap((nodeId) => nodes.get(nodeId) ?? [])
  const left = Math.min(...members.map((member) => Number(member.left) || 0)) - 32
  const top = Math.min(...members.map((member) => Number(member.top) || 0)) - 56
  const right = Math.max(...members.map((member) =>
    (Number(member.left) || 0) + (sizes.get(member.id)?.width || 260)
  )) + 32
  const bottom = Math.max(...members.map((member) =>
    (Number(member.top) || 0) + (sizes.get(member.id)?.height || 160)
  )) + 32
  return { left, top, width: right - left, height: bottom - top }
}

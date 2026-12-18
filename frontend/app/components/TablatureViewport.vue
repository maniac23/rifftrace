<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  LoaderCircle,
  MousePointerClick,
  OctagonAlert,
  RefreshCw,
  ScrollText,
} from 'lucide-vue-next'
import {
  alphaTabModelStringForProjectString,
  alphaTabPlaybackRangeForLoop,
  findNoteForAlphaTabNote,
  projectToAlphaTex,
  roundBeatToAlphaTexGrid,
} from '~/lib/alphatex'
import { formatMeasureCountLabel } from '~/lib/notes'
import {
  PRINT_DIALOG_FAILED_MESSAGE,
  PRINT_POPUP_BLOCKED_MESSAGE,
  printScoreResources,
  registerScorePrinter,
  SCORE_PRINT_NOT_READY_MESSAGE,
  ScorePrintError,
  type ScorePrintCallbacks,
} from '~/lib/score-print'
import type { Project } from '~/lib/schemas'
import { observeThemeChange, readCssToken } from '~/lib/theme'
import { TICKS_PER_QUARTER as ALPHATAB_TICKS_PER_QUARTER } from '~/lib/transport'
import { useTransportStore } from '~/stores/transport'
import type { SynthTransportEngine } from '~/stores/transport'

const props = withDefaults(
  defineProps<{
    project: Project
    selectedNoteId?: string | null
  }>(),
  { selectedNoteId: null },
)

const emit = defineEmits<{ 'select-note': [noteId: string] }>()

const transport = useTransportStore()

interface AlphaTabRect {
  x: number
  y: number
  w: number
  h: number
}

interface AlphaTabNoteBoundsLike {
  noteHeadBounds?: AlphaTabRect
  note?: {
    string?: number
    fret?: number
  }
}

interface AlphaTabBeatBoundsLike {
  visualBounds?: AlphaTabRect
  notes?: AlphaTabNoteBoundsLike[] | null
  beat?: {
    absolutePlaybackStart?: number
  }
}

interface AlphaTabLookupLike {
  staffSystems?: Array<{
    visualBounds?: AlphaTabRect
    bars?: Array<{
      bars?: Array<{
        beats?: AlphaTabBeatBoundsLike[]
      }>
    }>
  }>
}

interface NoteGeometry {
  beat: number
  rect: AlphaTabRect
  string: number | undefined
  fret: number | undefined
}

interface SelectionRect {
  left: number
  top: number
  width: number
  height: number
}

interface AnnotationLayout {
  planeWidth: number
  planeHeight: number
  scrollLeft: number
  scrollTop: number
  selectedRect: SelectionRect | null
}

const EMPTY_ANNOTATIONS: AnnotationLayout = {
  planeWidth: 0,
  planeHeight: 0,
  scrollLeft: 0,
  scrollTop: 0,
  selectedRect: null,
}

const RESIZE_DEBOUNCE_MS = 160
const TEX_DEBOUNCE_MS = 70
const NOTE_SELECTION_PADDING = 4
const NOTE_SELECTION_MIN_WIDTH = 14
const NOTE_SELECTION_MIN_HEIGHT = 18
const SCROLL_REVEAL_MARGIN_PX = 24
const SCROLL_REVEAL_VERTICAL_MARGIN_PX = 16
const SCROLL_SETTLE_EPSILON_PX = 1
const SCORE_DISPLAY_STRETCH_FORCE = 0.86
const NOTE_SELECTION_PADDING_TOTAL = NOTE_SELECTION_PADDING * 2
const SCROLL_CENTER_DIVISOR = 2
// Tick/second conversions can introduce tiny float noise in rendered beat positions.
const BEAT_MATCH_EPSILON = 0.01

const host = ref<HTMLDivElement | null>(null)
const scrollContainer = ref<HTMLDivElement | null>(null)
const isLoading = ref(true)
const isRendering = ref(false)
const renderError = ref<string | null>(null)
const annotations = ref<AnnotationLayout>(EMPTY_ANNOTATIONS)

const texResult = computed(() => projectToAlphaTex(props.project))
const omittedNotes = computed(() => texResult.value.omittedNotes)
const omittedCount = computed(() => omittedNotes.value.length)
const measureCount = computed(() => texResult.value.measureCount)
const selectedNote = computed(
  () => props.project.notes.find((note) => note.id === props.selectedNoteId) ?? null,
)
const isShowingAnnotations = computed(
  () => !isLoading.value && !isRendering.value && !renderError.value,
)
const omittedNotice = computed(() => {
  const count = omittedCount.value
  if (count === 1) {
    return {
      title: '1 note cannot be shown in the tablature',
      message:
        'It has no playable string and fret in the current tuning. It was omitted from the Score Surface but remains in the Note List and Inspector.',
    }
  }
  return {
    title: `${count} notes cannot be shown in the tablature`,
    message:
      'They have no playable string and fret in the current tuning. They were omitted from the Score Surface but remain in the Note List and Inspector.',
  }
})

type AlphaTabModule = typeof import('@coderline/alphatab')
type AlphaTabApiInstance = InstanceType<AlphaTabModule['AlphaTabApi']>
type AlphaTabSettings = import('@coderline/alphatab').json.SettingsJson
type AlphaTabScoreResources = NonNullable<NonNullable<AlphaTabSettings['display']>['resources']>
type AlphaTabScrollHandler = NonNullable<AlphaTabApiInstance['customScrollHandler']>
type AlphaTabBeatBounds = Parameters<AlphaTabScrollHandler['forceScrollTo']>[0]

let api: AlphaTabApiInstance | null = null
let isDisposed = false
let initSequence = 0
let pendingPlaybackTime: number | null = null
let synthAdapter: SynthTransportEngine | null = null
let applyTimer: ReturnType<typeof setTimeout> | null = null
let resizeTimer: ReturnType<typeof setTimeout> | null = null
let resizeObserver: ResizeObserver | null = null
let stopThemeObserver: (() => void) | null = null
let unregisterScorePrinter: (() => void) | null = null
let cursorRevealFrame: number | null = null
let lastHostWidth = 0

function scoreResources(): AlphaTabScoreResources {
  const resources: AlphaTabScoreResources = {}
  const entries = [
    ['staffLineColor', '--rt-score-line'],
    ['barSeparatorColor', '--rt-score-line'],
    ['barNumberColor', '--rt-score-ink-muted'],
    ['mainGlyphColor', '--rt-score-ink'],
    ['secondaryGlyphColor', '--rt-score-ink-muted'],
    ['scoreInfoColor', '--rt-score-ink'],
  ] as const
  for (const [resource, token] of entries) {
    const value = readCssToken(token)
    if (value.length > 0) resources[resource] = value
  }
  return resources
}

function buildSettings(alphaTab: AlphaTabModule): AlphaTabSettings {
  return {
    core: {
      fontDirectory: '/font/',
      useWorkers: false,
      includeNoteBounds: true,
    },
    display: {
      layoutMode: alphaTab.LayoutMode.Page,
      scale: 1,
      stretchForce: SCORE_DISPLAY_STRETCH_FORCE,
      resources: scoreResources(),
    },
    player: {
      playerMode: alphaTab.PlayerMode.EnabledSynthesizer,
      soundFont: '/soundfont/sonivox.sf2',
      enableCursor: true,
      enableUserInteraction: false,
      scrollMode: alphaTab.ScrollMode.Off,
    },
  }
}

function createScoreScrollHandler(): AlphaTabScrollHandler {
  let lastSystemTop = -1

  function revealSystem(beatBounds: AlphaTabBeatBounds, isForced: boolean): void {
    const system = beatBounds.barBounds.masterBarBounds.visualBounds
    const scroller = scrollContainer.value?.closest<HTMLElement>(
      '[data-testid="editor-scroll"]',
    )
    const hostElement = host.value
    if (!scroller || !hostElement || !system) return

    const hostRect = hostElement.getBoundingClientRect()
    const scrollerRect = scroller.getBoundingClientRect()
    const hostContentTop = hostRect.top - scrollerRect.top + scroller.scrollTop
    const systemTop = hostContentTop + system.y
    const systemBottom = systemTop + system.h
    const viewportTop = scroller.scrollTop
    const viewportBottom = viewportTop + scroller.clientHeight
    const margin = SCROLL_REVEAL_VERTICAL_MARGIN_PX
    if (
      !isForced &&
      systemTop >= viewportTop + margin &&
      systemBottom <= viewportBottom - margin
    ) {
      return
    }

    let target = scroller.scrollTop
    if (systemTop < viewportTop + margin) {
      target = systemTop - margin
    } else if (systemBottom > viewportBottom - margin) {
      target = systemBottom - scroller.clientHeight + margin
    }
    const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight)
    target = Math.max(0, Math.min(target, maxScroll))
    if (Math.abs(target - scroller.scrollTop) > SCROLL_SETTLE_EPSILON_PX) {
      scroller.scrollTo({ top: target, behavior: 'auto' })
    }
  }

  return {
    forceScrollTo(beatBounds) {
      lastSystemTop = -1
      revealSystem(beatBounds, true)
    },
    onBeatCursorUpdating(startBeat) {
      const systemTop = startBeat.barBounds.masterBarBounds.visualBounds.y
      if (systemTop === lastSystemTop) return
      lastSystemTop = systemTop
      revealSystem(startBeat, false)
    },
    [Symbol.dispose]() {},
  }
}

function scheduleRevealCursor(instance: AlphaTabApiInstance): void {
  if (typeof window === 'undefined') return
  if (cursorRevealFrame !== null) window.cancelAnimationFrame(cursorRevealFrame)
  cursorRevealFrame = window.requestAnimationFrame(() => {
    cursorRevealFrame = window.requestAnimationFrame(() => {
      cursorRevealFrame = null
      if (api !== instance) return
      instance.scrollToCursor()
    })
  })
}

function clearApplyTimer(): void {
  if (!applyTimer) return
  clearTimeout(applyTimer)
  applyTimer = null
}

function capturePlaybackTime(): number | null {
  if (!api) return null
  try {
    const time = api.timePosition
    return Number.isFinite(time) && time > 0 ? time : null
  } catch {
    return null
  }
}

function restorePlaybackTime(): void {
  if (!api || pendingPlaybackTime === null) return
  const savedTime = pendingPlaybackTime
  try {
    const endTime = api.endTime
    if (Number.isFinite(endTime) && endTime > 0) {
      const target = Math.min(savedTime, Math.max(0, endTime - 1))
      if (target > 0) api.timePosition = target
    }
  } catch {
    // Restoring a position racing with a fresh render is non-fatal.
  }
}

function publishSynthTiming(
  currentTimeMs: number,
  durationMs: number,
  currentTick: number,
  isSeek = false,
): void {
  transport.handleSynthPosition({ currentTimeMs, durationMs, currentTick, isSeek })
}

function publishSynthPosition(instance: AlphaTabApiInstance, isSeek = false): void {
  try {
    publishSynthTiming(
      instance.timePosition,
      instance.endTime,
      instance.tickPosition,
      isSeek,
    )
  } catch {
    // Position reads racing with a render/teardown are non-fatal.
  }
}

function expandRect(rect: AlphaTabRect): SelectionRect {
  return {
    left: rect.x - NOTE_SELECTION_PADDING,
    top: rect.y - NOTE_SELECTION_PADDING,
    width: Math.max(rect.w, NOTE_SELECTION_MIN_WIDTH) + NOTE_SELECTION_PADDING_TOTAL,
    height: Math.max(rect.h, NOTE_SELECTION_MIN_HEIGHT) + NOTE_SELECTION_PADDING_TOTAL,
  }
}

function updateAnnotations(): void {
  if (!api || !isShowingAnnotations.value) {
    annotations.value = EMPTY_ANNOTATIONS
    return
  }
  const lookup = api.boundsLookup as unknown as AlphaTabLookupLike | null
  if (!lookup?.staffSystems || lookup.staffSystems.length === 0) {
    annotations.value = EMPTY_ANNOTATIONS
    return
  }

  let planeWidth = 0
  let planeHeight = 0
  const notes: NoteGeometry[] = []

  for (const system of lookup.staffSystems) {
    if (system.visualBounds) {
      planeWidth = Math.max(planeWidth, system.visualBounds.x + system.visualBounds.w)
      planeHeight = Math.max(planeHeight, system.visualBounds.y + system.visualBounds.h)
    }
    for (const masterBar of system.bars ?? []) {
      for (const bar of masterBar.bars ?? []) {
        for (const beatBounds of bar.beats ?? []) {
          const rect = beatBounds.visualBounds
          if (!rect) continue
          planeWidth = Math.max(planeWidth, rect.x + rect.w)
          planeHeight = Math.max(planeHeight, rect.y + rect.h)
          const ticks = beatBounds.beat?.absolutePlaybackStart
          if (ticks == null) continue
          const beat = ticks / ALPHATAB_TICKS_PER_QUARTER
          for (const noteBounds of beatBounds.notes ?? []) {
            const noteRect = noteBounds.noteHeadBounds
            if (!noteRect) continue
            planeWidth = Math.max(planeWidth, noteRect.x + noteRect.w)
            planeHeight = Math.max(planeHeight, noteRect.y + noteRect.h)
            notes.push({
              beat,
              rect: noteRect,
              string: noteBounds.note?.string,
              fret: noteBounds.note?.fret,
            })
          }
        }
      }
    }
  }

  let selectedRect: SelectionRect | null = null
  const selected = selectedNote.value
  const selectedPosition = selected?.position
  if (selected && selectedPosition) {
    const modelString = alphaTabModelStringForProjectString(selectedPosition.string)
    const targetBeat = roundBeatToAlphaTexGrid(
      selected.startBeat,
      props.project.quantization,
    )
    const match = notes.find(
      (candidate) =>
        candidate.string === modelString &&
        candidate.fret === selectedPosition.fret &&
        Math.abs(candidate.beat - targetBeat) < BEAT_MATCH_EPSILON,
    )
    if (match) selectedRect = expandRect(match.rect)
  }

  annotations.value = {
    planeWidth,
    planeHeight,
    scrollLeft: scrollContainer.value?.scrollLeft ?? 0,
    scrollTop: scrollContainer.value?.scrollTop ?? 0,
    selectedRect,
  }
}

function setRenderError(error: unknown): void {
  const objectMessage =
    typeof error === 'object' && error !== null && 'message' in error
      ? String(error.message)
      : ''
  const message =
    error instanceof Error ? error.message : objectMessage || String(error || 'Unknown alphaTab error')
  renderError.value = message || 'alphaTab could not render this score.'
  pendingPlaybackTime = null
  isLoading.value = false
  isRendering.value = false
  annotations.value = EMPTY_ANNOTATIONS
}

function applyTex(): void {
  if (!api) return
  const savedTime = capturePlaybackTime()
  if (savedTime !== null) pendingPlaybackTime = savedTime
  transport.expectPausedSynthPosition(savedTime ?? transport.currentTimeMs)
  renderError.value = null
  try {
    api.tex(texResult.value.tex)
  } catch (error) {
    setRenderError(error)
  }
}

function scheduleTex(): void {
  if (!api) return
  clearApplyTimer()
  isRendering.value = true
  applyTimer = setTimeout(() => {
    applyTimer = null
    applyTex()
  }, TEX_DEBOUNCE_MS)
}

function teardownApi(): void {
  clearApplyTimer()
  annotations.value = EMPTY_ANNOTATIONS
  if (cursorRevealFrame !== null && typeof window !== 'undefined') {
    window.cancelAnimationFrame(cursorRevealFrame)
    cursorRevealFrame = null
  }
  if (synthAdapter) {
    transport.unregisterSynth(synthAdapter)
    synthAdapter = null
  }
  if (!api) return
  try {
    api.destroy()
  } catch {
    // Teardown of an already-failed renderer is harmless.
  }
  api = null
}

function watchPrintPreview(
  previewWindow: Window,
  callbacks: ScorePrintCallbacks,
): () => void {
  let hasFailed = false
  let hasOpenedPrint = false
  const fail = (): void => {
    if (hasFailed) return
    hasFailed = true
    callbacks.onPrintFailed?.()
  }
  const ready = (): void => {
    if (hasFailed || hasOpenedPrint) return
    hasOpenedPrint = true
    callbacks.onPreviewReady?.()
  }
  const handleWindowError = (event: ErrorEvent): void => {
    if (event.error || event.message) fail()
  }
  const handleUnload = (): void => {
    if (!hasOpenedPrint) fail()
  }
  const attachListeners = (): void => {
    try {
      previewWindow.addEventListener('alphaTab.error', fail, true)
      previewWindow.addEventListener('error', handleWindowError)
      previewWindow.addEventListener('unhandledrejection', fail)
      previewWindow.addEventListener('unload', handleUnload)
      previewWindow.document.addEventListener('alphaTab.error', fail, true)
    } catch {
      // If the preview document is unavailable, the print wrapper still reports dialog failures.
    }
  }
  try {
    const originalPrint = previewWindow.print
    previewWindow.print = () => {
      if (hasFailed) return
      ready()
      try {
        originalPrint.call(previewWindow)
      } catch {
        fail()
      }
    }
  } catch {
    // If the preview print method cannot be wrapped, the native print call remains available.
  }
  try {
    const previewDocument = previewWindow.document
    const originalWrite = previewDocument.write.bind(previewDocument)
    previewDocument.write = ((...args: Parameters<Document['write']>) => {
      originalWrite(...args)
      attachListeners()
    }) as typeof previewDocument.write
  } catch {
    // The listener attachment below still covers popups whose document cannot be wrapped.
  }
  attachListeners()
  return attachListeners
}

function printCurrentScore(callbacks?: ScorePrintCallbacks): void {
  const instance = api
  if (!instance || !instance.score || isLoading.value || isRendering.value) {
    throw new ScorePrintError(SCORE_PRINT_NOT_READY_MESSAGE)
  }

  const printCallbacks = callbacks ?? {}
  const originalWindowOpen = window.open
  const previewState: {
    window: Window | null
    refreshListeners: (() => void) | null
  } = { window: null, refreshListeners: null }
  const getPreviewWindow = (): Window | null => previewState.window
  const getRefreshListeners = (): (() => void) | null => previewState.refreshListeners
  window.open = function (
    ...args: Parameters<Window['open']>
  ): Window | null {
    const openedWindow = originalWindowOpen.apply(window, args)
    previewState.window = openedWindow
    if (openedWindow) {
      previewState.refreshListeners = watchPrintPreview(openedWindow, printCallbacks)
    }
    return openedWindow
  } as typeof window.open

  try {
    instance.print(undefined, {
      core: { useWorkers: false },
      display: { resources: printScoreResources() },
    })
  } catch {
    const failedPreview = getPreviewWindow()
    if (failedPreview) {
      try {
        failedPreview.close()
      } catch {
        // Closing a failed preview window is best-effort.
      }
    }
    if (!failedPreview) throw new ScorePrintError(PRINT_POPUP_BLOCKED_MESSAGE)
    throw new ScorePrintError(PRINT_DIALOG_FAILED_MESSAGE)
  } finally {
    window.open = originalWindowOpen
  }

  if (!getPreviewWindow()) throw new ScorePrintError(PRINT_DIALOG_FAILED_MESSAGE)
  getRefreshListeners()?.()
}

function syncScorePrinterRegistration(): void {
  unregisterScorePrinter?.()
  unregisterScorePrinter = registerScorePrinter(props.project.id, printCurrentScore)
}

function onHostResize(): void {
  const width = Math.round(host.value?.clientWidth ?? 0)
  if (!width || width === lastHostWidth) return
  if (resizeTimer) clearTimeout(resizeTimer)
  const nextWidth = width
  resizeTimer = setTimeout(() => {
    resizeTimer = null
    if (isDisposed || Math.round(host.value?.clientWidth ?? 0) !== nextWidth) return
    void initApi()
  }, RESIZE_DEBOUNCE_MS)
}

async function initApi(): Promise<void> {
  if (!host.value || isDisposed) return
  const sequence = ++initSequence
  const savedTime = capturePlaybackTime()
  if (savedTime !== null) pendingPlaybackTime = savedTime
  lastHostWidth = Math.round(host.value.clientWidth)
  teardownApi()
  isLoading.value = true
  isRendering.value = false
  renderError.value = null
  host.value.replaceChildren()

  try {
    const alphaTab = await import('@coderline/alphatab')
    if (isDisposed || sequence !== initSequence || !host.value) return
    const instance = new alphaTab.AlphaTabApi(host.value, buildSettings(alphaTab))
    api = instance
    instance.customScrollHandler = createScoreScrollHandler()
    const adapter: SynthTransportEngine = {
      play: () => instance.play(),
      pause: () => instance.pause(),
      stop: () => instance.stop(),
      getTimeMs: () => instance.timePosition,
      setTimeMs: (timeMs) => {
        instance.timePosition = timeMs
      },
      getDurationMs: () => instance.endTime,
      getTick: () => instance.tickPosition,
      setTickPosition: (tick) => {
        instance.tickPosition = tick
      },
      setLooping: (isLooping) => {
        instance.isLooping = isLooping
      },
      setPlaybackRange: (range) => {
        instance.playbackRange = range
          ? alphaTabPlaybackRangeForLoop(range, props.project.tempo.bpm, instance.endTick)
          : null
      },
      setMuted: (isMuted) => {
        instance.masterVolume = isMuted ? 0 : 1
      },
    }
    synthAdapter = adapter
    transport.registerSynth(adapter)
    transport.expectPausedSynthPosition(savedTime ?? 0)
    instance.playerReady.on(() => {
      if (api !== instance) return
      transport.markSynthReady()
      transport.applyLoopState()
      publishSynthPosition(instance, true)
    })
    instance.playerStateChanged.on((args) => {
      if (api !== instance) return
      transport.handleSynthStateChanged(
        args.state === alphaTab.synth.PlayerState.Playing,
        args.stopped,
      )
    })
    instance.playerPositionChanged.on((args) => {
      if (api !== instance) return
      publishSynthTiming(
        args.currentTime,
        args.endTime,
        args.currentTick,
        args.isSeek,
      )
      if (!transport.isPlaying || args.isSeek) scheduleRevealCursor(instance)
    })
    instance.beatMouseDown.on((beat) => {
      if (api !== instance || !isShowingAnnotations.value) return
      const ticks = beat.absolutePlaybackStart
      if (typeof ticks === 'number') transport.seekToTick(ticks)
    })
    instance.renderStarted.on(() => {
      isRendering.value = true
    })
    instance.renderFinished.on(() => {
      if (api !== instance) return
      restorePlaybackTime()
      pendingPlaybackTime = null
      isRendering.value = false
      isLoading.value = false
      renderError.value = null
      updateAnnotations()
      scheduleRevealCursor(instance)
    })
    instance.scoreLoaded.on(() => {
      if (api !== instance) return
      restorePlaybackTime()
      transport.applyLoopState()
      publishSynthPosition(instance, true)
      scheduleRevealCursor(instance)
    })
    instance.error.on((error) => {
      setRenderError(error)
    })
    instance.noteMouseDown.on((note) => {
      if (!isShowingAnnotations.value) return
      const ticks = note.beat?.absolutePlaybackStart
      if (typeof ticks !== 'number') return
      const matched = findNoteForAlphaTabNote(props.project, {
        string: note.string,
        fret: note.fret,
        beat: ticks / ALPHATAB_TICKS_PER_QUARTER,
        isTieDestination: note.isTieDestination,
      })
      if (matched) emit('select-note', matched.id)
    })
    applyTex()
  } catch (error) {
    console.error('[RiffTrace] alphaTab failed to initialize', error)
    setRenderError(error)
  }
}

watch(
  () => texResult.value.tex,
  () => {
    scheduleTex()
  },
)

function revealSelectedNote(): void {
  const rect = annotations.value.selectedRect
  const hostElement = host.value
  if (!rect || !hostElement) return
  const shouldReduceMotion =
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const behavior: ScrollBehavior = shouldReduceMotion ? 'auto' : 'smooth'
  const horizontalScroller = scrollContainer.value
  if (horizontalScroller) {
    const margin = SCROLL_REVEAL_MARGIN_PX
    const viewportLeft = horizontalScroller.scrollLeft
    const viewportRight = viewportLeft + horizontalScroller.clientWidth
    if (
      rect.left < viewportLeft + margin ||
      rect.left + rect.width > viewportRight - margin
    ) {
      const targetLeft = Math.max(
        0,
        Math.min(
          rect.left -
            horizontalScroller.clientWidth / SCROLL_CENTER_DIVISOR +
            rect.width / SCROLL_CENTER_DIVISOR,
          Math.max(0, horizontalScroller.scrollWidth - horizontalScroller.clientWidth),
        ),
      )
      horizontalScroller.scrollTo({ left: targetLeft, behavior })
    }
  }
  const verticalScroller = horizontalScroller?.closest<HTMLElement>(
    '[data-testid="editor-scroll"]',
  )
  if (!verticalScroller) return
  const hostRect = hostElement.getBoundingClientRect()
  const scrollerRect = verticalScroller.getBoundingClientRect()
  const hostContentTop = hostRect.top - scrollerRect.top + verticalScroller.scrollTop
  const selectionTop = hostContentTop + rect.top
  const selectionBottom = selectionTop + rect.height
  const viewportTop = verticalScroller.scrollTop
  const viewportBottom = viewportTop + verticalScroller.clientHeight
  const margin = SCROLL_REVEAL_VERTICAL_MARGIN_PX
  if (
    selectionTop >= viewportTop + margin &&
    selectionBottom <= viewportBottom - margin
  ) {
    return
  }
  let target = verticalScroller.scrollTop
  if (selectionTop < viewportTop + margin) {
    target = selectionTop - margin
  } else if (selectionBottom > viewportBottom - margin) {
    target = selectionBottom - verticalScroller.clientHeight + margin
  }
  const maxScroll = Math.max(0, verticalScroller.scrollHeight - verticalScroller.clientHeight)
  verticalScroller.scrollTo({ top: Math.max(0, Math.min(target, maxScroll)), behavior })
}

watch(
  () => props.selectedNoteId,
  () => {
    if (!isShowingAnnotations.value) return
    updateAnnotations()
    void nextTick(revealSelectedNote)
  },
)

watch(
  () => props.project.id,
  () => {
    syncScorePrinterRegistration()
  },
)

onMounted(() => {
  syncScorePrinterRegistration()
  void initApi()
  if (host.value && typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(onHostResize)
    resizeObserver.observe(host.value)
  }
  if (typeof MutationObserver !== 'undefined') {
    // Theme switches change root data-theme tokens, so rebuild alphaTab with fresh resources.
    stopThemeObserver = observeThemeChange(() => {
      void initApi()
    })
  }
})

onBeforeUnmount(() => {
  isDisposed = true
  unregisterScorePrinter?.()
  unregisterScorePrinter = null
  resizeObserver?.disconnect()
  resizeObserver = null
  stopThemeObserver?.()
  stopThemeObserver = null
  if (resizeTimer) clearTimeout(resizeTimer)
  resizeTimer = null
  teardownApi()
})
</script>

<template>
  <section
    class="min-w-0 max-w-full overflow-hidden rounded-[var(--rt-radius-lg)] border border-border-subtle bg-surface-default shadow-[var(--rt-shadow-panel)]"
    aria-labelledby="tablature-heading"
    data-testid="tablature-viewport"
    :data-selected-note-id="props.selectedNoteId ?? undefined"
  >
    <header
      class="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle bg-surface-raised px-3 py-2"
    >
      <div class="flex min-w-0 items-center gap-2">
        <span
          class="flex h-6 w-6 shrink-0 items-center justify-center rounded-[var(--rt-radius-sm)] border border-border-subtle bg-surface-sunken text-score-cursor"
        >
          <Icon :icon="ScrollText" :size="16" />
        </span>
        <h2
          id="tablature-heading"
          class="truncate text-[11px] font-semibold uppercase tracking-[0.12em] text-text-secondary"
        >
          Tablature
        </h2>
        <span class="hidden truncate text-[11px] text-text-muted sm:inline">
          {{ formatMeasureCountLabel(measureCount) }} · Single voice
        </span>
      </div>
      <span
        v-if="isRendering && !isLoading"
        class="inline-flex items-center gap-1 text-[11px] text-text-muted"
        role="status"
      >
        <Icon :icon="LoaderCircle" :size="16" class="animate-spin" />
        Updating
      </span>
    </header>

    <ErrorBanner
      v-if="omittedCount > 0"
      class="m-3 mb-0"
      tone="warning"
      :title="omittedNotice.title"
      :message="omittedNotice.message"
      data-testid="score-omitted-warning"
    />

    <div class="rt-score-surface relative min-w-0 max-w-full">
      <div
        ref="scrollContainer"
        class="rt-scrollbar max-w-full overflow-x-auto"
        @scroll="updateAnnotations"
      >
        <div ref="host" class="tab-host min-h-[240px] w-full min-w-0" />
      </div>

      <div v-if="isShowingAnnotations" class="rt-score-annotations">
        <div
          class="rt-score-annotation-plane"
          :style="{
            width: `${annotations.planeWidth}px`,
            height: `${annotations.planeHeight}px`,
            transform: `translate(${-annotations.scrollLeft}px, ${-annotations.scrollTop}px)`,
          }"
        >
          <div
            v-if="annotations.selectedRect"
            class="rt-score-selection"
            aria-hidden="true"
            data-testid="score-selection"
            :data-note-id="props.selectedNoteId ?? undefined"
            :style="{
              left: `${annotations.selectedRect.left}px`,
              top: `${annotations.selectedRect.top}px`,
              width: `${annotations.selectedRect.width}px`,
              height: `${annotations.selectedRect.height}px`,
            }"
          />
        </div>
      </div>

      <div
        v-if="isLoading && !renderError"
        class="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-score-surface"
        role="status"
      >
        <Icon :icon="LoaderCircle" :size="20" class="animate-spin text-score-cursor" />
        <p class="text-xs font-medium text-score-ink">Engraving tablature…</p>
        <p class="text-[11px] text-score-ink-muted">Preparing the Score Surface</p>
      </div>

      <div
        v-if="renderError"
        class="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-score-surface px-6 text-center"
        role="alert"
      >
        <span
          class="flex h-9 w-9 items-center justify-center rounded-full border border-flag-out-base/40 bg-flag-out-subtle text-flag-out-text"
        >
          <Icon :icon="OctagonAlert" :size="20" />
        </span>
        <div class="space-y-1">
          <p class="text-[13px] font-semibold text-score-ink">
            The tablature could not be rendered
          </p>
          <p class="max-w-md text-helper text-score-ink-muted">{{ renderError }}</p>
        </div>
        <Button variant="secondary" size="sm" @click="initApi">
          <Icon :icon="RefreshCw" :size="16" />
          Try again
        </Button>
      </div>
    </div>

    <footer
      class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-border-subtle bg-surface-default px-3 py-2 text-helper text-text-muted"
    >
      <span class="inline-flex items-center gap-1.5">
        <Icon :icon="MousePointerClick" :size="16" />
        Click a note in the score to select it for Inspector review
      </span>
    </footer>
  </section>
</template>

<style scoped>
.tab-host :deep(.at-surface) {
  background: transparent !important;
}
</style>

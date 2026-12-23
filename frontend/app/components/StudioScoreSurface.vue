<script setup lang="ts">
import * as alphaTab from '@coderline/alphatab'
import { FileMusic, ShieldCheck, Upload } from 'lucide-vue-next'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { formatTempo } from '~/lib/format'
import {
  LOOP_MODES,
  formatLoopHandleAriaLabel,
  formatLoopHandleLabel,
  loopFreeKeyNudgeStepBeats,
  measureLoopBoundStepIndex,
  scoreBeatAtRowPosition,
  type LoopScoreRow,
} from '~/lib/practice-loop'
import { buildStudioScore } from '~/lib/practice-score'
import type { PracticeProject } from '~/lib/practice-schemas'
import { usePracticeStore, type LoopMarkerSide } from '~/stores/practice'
import {
  formatStudioSelection,
  rationalToNumber,
  studioTimelineRange,
  type StudioSelection,
} from '~/lib/studio-timeline'
import { observeThemeChange, readCssToken } from '~/lib/theme'

const props = defineProps<{
  project: PracticeProject
  selection: StudioSelection
}>()

const emit = defineEmits<{
  'select-beat': [scoreBeat: number]
  'select-measure': [measureIndex: number]
  'replace-tab': []
}>()

const ALPHATAB_TICKS_PER_BEAT = 960
const SCORE_DISPLAY_STRETCH_FORCE = 1
const SCORE_DISPLAY_LAST_SYSTEM_FILL_THRESHOLD = 0
const BEAT_EPSILON = 1e-6
const SCORE_RENDER_FALLBACK_ERROR = 'The read-only score could not be rendered.'
const TEMPO_AUTOMATION_REFERENCE = 2
const SCORE_RESIZE_MIN_DELTA = 1
const LOOP_HANDLE_TOP_OFFSET_PX = -6
const LOOP_KEY_BACK = -1
const LOOP_KEY_FORWARD = 1
const MIN_LOOP_HANDLE_TOP_PX = 4
const MIN_LOOP_SEGMENT_WIDTH_PX = 2
const HIDDEN_SCORE_NOTATION_ELEMENTS = [
  alphaTab.NotationElement.ScoreTitle,
  alphaTab.NotationElement.ScoreSubTitle,
  alphaTab.NotationElement.ScoreArtist,
  alphaTab.NotationElement.ScoreAlbum,
  alphaTab.NotationElement.ScoreWords,
  alphaTab.NotationElement.ScoreMusic,
  alphaTab.NotationElement.ScoreWordsAndMusic,
  alphaTab.NotationElement.ScoreCopyright,
  alphaTab.NotationElement.GuitarTuning,
  alphaTab.NotationElement.TrackNames,
  alphaTab.NotationElement.ChordDiagrams,
] as const
const RENDERING_RESOURCE_TOKENS = [
  ['staffLineColor', '--rt-score-line'],
  ['barSeparatorColor', '--rt-score-line'],
  ['barNumberColor', '--rt-score-ink-muted'],
  ['mainGlyphColor', '--rt-score-ink'],
  ['secondaryGlyphColor', '--rt-score-ink-muted'],
  ['scoreInfoColor', '--rt-score-ink'],
] as const

interface RectLike {
  x: number
  y: number
  w: number
  h: number
}

interface BeatBoundsLike {
  realBounds: RectLike
}

interface MasterBarBoundsLike {
  visualBounds: RectLike
}

interface BoundsLookupLike {
  findBeat: (beat: alphaTab.model.Beat) => BeatBoundsLike | null
  findMasterBarByIndex: (index: number) => MasterBarBoundsLike | null
  getBeatAtPos: (x: number, y: number) => alphaTab.model.Beat | null
}

interface BeatPoint {
  scoreBeat: number
  x: number
  measureIndex: number
}

interface ScoreOverlay {
  left: number
  top: number
  width: number
  height: number
  cursorLeft: number
}

interface ScoreLoopSegment {
  key: string
  left: number
  top: number
  width: number
  height: number
}

interface ScoreLoopHandlePoint {
  x: number
  y: number
}

interface ScoreLoopOverlay {
  segments: ScoreLoopSegment[]
  startHandle: ScoreLoopHandlePoint
  endHandle: ScoreLoopHandlePoint
}

const view = computed(() => buildStudioScore(props.project))
const measures = computed(() => props.project.importedTab.measures)
const scoreSurfaceLabel = computed(
  () =>
    `Read-only score. Selected ${formatStudioSelection(props.selection)}. ` +
    'Press Left or Right to move by beat. Press Shift plus Left or Right, or Up and Down, to move by measure. Home and End select the first and last measure.',
)

const store = usePracticeStore()
const scoreHost = ref<HTMLElement | null>(null)
const isScoreLoading = ref(true)
const scoreError = ref('')
const overlay = ref<ScoreOverlay | null>(null)
const loopOverlay = ref<ScoreLoopOverlay | null>(null)

let api: alphaTab.AlphaTabApi | null = null
let stopThemeObserver: (() => void) | null = null
let resizeObserver: ResizeObserver | null = null
let resizeRenderFrame: number | null = null
let observedHostWidth = 0
let isDisposed = false
let cachedBeatPointsByMeasure: Map<number, BeatPoint[]> | null = null
let cachedBeatPointsScore: alphaTab.model.Score | null = null
let cachedBeatPointsLookup: BoundsLookupLike | null = null

function applyTempoChanges(score: alphaTab.model.Score): void {
  for (const masterBar of score.masterBars) {
    const changes = view.value.tempoChanges.filter(
      (change) => change.measureIndex === masterBar.index,
    )
    if (changes.length === 0) continue
    masterBar.tempoAutomations = changes.map((change) =>
      alphaTab.model.Automation.buildTempoAutomation(
        false,
        change.ratioPosition,
        change.bpm,
        TEMPO_AUTOMATION_REFERENCE,
      ),
    )
  }
}

function scoreErrorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : SCORE_RENDER_FALLBACK_ERROR
}

function scoreResources(): Record<string, string> {
  const resources: Record<string, string> = {}
  for (const [resource, token] of RENDERING_RESOURCE_TOKENS) {
    const value = readCssToken(token)
    if (value.length > 0) resources[resource] = value
  }
  return resources
}

function scoreSettings() {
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
      lastSystemFillThreshold: SCORE_DISPLAY_LAST_SYSTEM_FILL_THRESHOLD,
      resources: scoreResources(),
    },
    notation: {
      elements: new Map(HIDDEN_SCORE_NOTATION_ELEMENTS.map((element) => [element, false])),
    },
    player: {
      playerMode: alphaTab.PlayerMode.Disabled,
      enableCursor: false,
      enableSeekToClick: false,
      enablePlaybackRangeSelection: false,
      scrollMode: alphaTab.ScrollMode.Off,
    },
  }
}

function stopResizeObserver(): void {
  resizeObserver?.disconnect()
  resizeObserver = null
  if (resizeRenderFrame !== null) {
    cancelAnimationFrame(resizeRenderFrame)
    resizeRenderFrame = null
  }
  observedHostWidth = 0
}

function observeScoreHost(host: HTMLElement, instance: alphaTab.AlphaTabApi): void {
  stopResizeObserver()
  if (typeof ResizeObserver === 'undefined') return
  observedHostWidth = Math.round(host.getBoundingClientRect().width)
  resizeObserver = new ResizeObserver((entries) => {
    const width = Math.round(entries[0]?.contentRect.width ?? observedHostWidth)
    if (Math.abs(width - observedHostWidth) < SCORE_RESIZE_MIN_DELTA) return
    observedHostWidth = width
    if (api !== instance || isScoreLoading.value) return
    if (resizeRenderFrame !== null) cancelAnimationFrame(resizeRenderFrame)
    resizeRenderFrame = requestAnimationFrame(() => {
      resizeRenderFrame = null
      if (api !== instance) return
      instance.render()
    })
  })
  resizeObserver.observe(host)
}

function destroyScore(): void {
  stopScoreLoopHandleDrag()
  stopResizeObserver()
  if (!api) return
  const previous = api
  api = null
  try {
    previous.destroy()
  } catch {
    // Teardown of a failed or already-destroyed renderer is harmless.
  }
}

function collectBeatPoints(
  score: alphaTab.model.Score,
  lookup: BoundsLookupLike,
): BeatPoint[] {
  const points: BeatPoint[] = []
  for (const track of score.tracks) {
    for (const staff of track.staves) {
      for (const bar of staff.bars) {
        const measureIndex = bar.masterBar.index
        for (const voice of bar.voices) {
          for (const beat of voice.beats) {
            const bounds = lookup.findBeat(beat)
            if (!bounds) continue
            const ticks = beat.absoluteDisplayStart
            if (!Number.isFinite(ticks)) continue
            points.push({
              scoreBeat: ticks / ALPHATAB_TICKS_PER_BEAT,
              x: bounds.realBounds.x,
              measureIndex,
            })
          }
        }
      }
    }
  }
  return points.sort((left, right) => left.scoreBeat - right.scoreBeat)
}

function measureBeatPoints(
  score: alphaTab.model.Score,
  lookup: BoundsLookupLike,
  measureIndex: number,
): BeatPoint[] {
  if (
    !cachedBeatPointsByMeasure
    || cachedBeatPointsScore !== score
    || cachedBeatPointsLookup !== lookup
  ) {
    const grouped = new Map<number, BeatPoint[]>()
    for (const point of collectBeatPoints(score, lookup)) {
      const existing = grouped.get(point.measureIndex)
      if (existing) existing.push(point)
      else grouped.set(point.measureIndex, [point])
    }
    cachedBeatPointsByMeasure = grouped
    cachedBeatPointsScore = score
    cachedBeatPointsLookup = lookup
  }
  return cachedBeatPointsByMeasure.get(measureIndex) ?? []
}

function invalidateBeatPointsCache(): void {
  cachedBeatPointsByMeasure = null
  cachedBeatPointsScore = null
  cachedBeatPointsLookup = null
}

function interpolateCursorX(
  scoreBeat: number,
  measureStartBeat: number,
  measureDuration: number,
  masterRect: RectLike,
  points: BeatPoint[],
): number {
  const measureEndBeat = measureStartBeat + measureDuration
  const exact = points.find((point) => Math.abs(point.scoreBeat - scoreBeat) < BEAT_EPSILON)
  if (exact) return exact.x

  for (let index = 0; index < points.length - 1; index += 1) {
    const current = points[index]!
    const next = points[index + 1]!
    if (scoreBeat >= current.scoreBeat && scoreBeat <= next.scoreBeat) {
      const delta = next.scoreBeat - current.scoreBeat
      if (delta <= BEAT_EPSILON) return current.x
      const fraction = (scoreBeat - current.scoreBeat) / delta
      return current.x + fraction * (next.x - current.x)
    }
  }

  if (points.length === 0) {
    if (measureDuration <= 0) return masterRect.x
    const fraction = (scoreBeat - measureStartBeat) / measureDuration
    return masterRect.x + Math.min(1, Math.max(0, fraction)) * masterRect.w
  }

  const first = points[0]!
  const last = points[points.length - 1]!
  if (scoreBeat <= first.scoreBeat) return first.x
  if (scoreBeat >= last.scoreBeat) {
    if (scoreBeat >= measureEndBeat - BEAT_EPSILON) return masterRect.x + masterRect.w
    const tail = measureEndBeat - last.scoreBeat
    if (tail <= BEAT_EPSILON) return last.x
    const fraction = Math.min(1, (scoreBeat - last.scoreBeat) / tail)
    return last.x + fraction * (masterRect.x + masterRect.w - last.x)
  }
  return last.x
}

function pointsInMeasure(
  score: alphaTab.model.Score,
  lookup: BoundsLookupLike,
  measureIndex: number,
  startBeat: number,
  durationBeats: number,
): BeatPoint[] {
  return measureBeatPoints(score, lookup, measureIndex).filter(
    (point) =>
      point.scoreBeat >= startBeat - BEAT_EPSILON
      && point.scoreBeat <= startBeat + durationBeats + BEAT_EPSILON,
  )
}

function measureIndexContainingBeat(scoreBeat: number, isForEnd: boolean): number | null {
  const ordered = measures.value
  if (ordered.length === 0) return null
  const first = ordered[0]!
  if (scoreBeat <= rationalToNumber(first.startBeat) + BEAT_EPSILON) return first.index
  for (const measure of ordered) {
    const start = rationalToNumber(measure.startBeat)
    const end = start + rationalToNumber(measure.durationBeats)
    const isInside = isForEnd
      ? scoreBeat > start + BEAT_EPSILON && scoreBeat <= end + BEAT_EPSILON
      : scoreBeat >= start - BEAT_EPSILON && scoreBeat < end - BEAT_EPSILON
    if (isInside) return measure.index
  }
  return ordered[ordered.length - 1]!.index
}

function handlePointForBeat(
  lookup: BoundsLookupLike,
  score: alphaTab.model.Score,
  scoreBeat: number,
  isForEnd: boolean,
): ScoreLoopHandlePoint | null {
  const measureIndex = measureIndexContainingBeat(scoreBeat, isForEnd)
  if (measureIndex === null) return null
  const measure = measures.value.find((item) => item.index === measureIndex)
  const master = lookup.findMasterBarByIndex(measureIndex)
  if (!measure || !master) return null
  const start = rationalToNumber(measure.startBeat)
  const durationBeats = rationalToNumber(measure.durationBeats)
  const x = interpolateCursorX(
    scoreBeat,
    start,
    durationBeats,
    master.visualBounds,
    pointsInMeasure(score, lookup, measureIndex, start, durationBeats),
  )
  return { x, y: Math.max(MIN_LOOP_HANDLE_TOP_PX, master.visualBounds.y + LOOP_HANDLE_TOP_OFFSET_PX) }
}

function updateLoopOverlay(): void {
  const region = store.loopRegion
  const instance = api
  if (!region || !instance || isScoreLoading.value) {
    loopOverlay.value = null
    return
  }
  const score = instance.score
  const lookup = instance.renderer?.boundsLookup as unknown as BoundsLookupLike | null
  if (!score || !lookup) {
    loopOverlay.value = null
    return
  }
  const startBeat = rationalToNumber(region.startBeat)
  const endBeat = rationalToNumber(region.endBeat)
  const segments: ScoreLoopSegment[] = []
  for (const measure of measures.value) {
    const mStart = rationalToNumber(measure.startBeat)
    const mDuration = rationalToNumber(measure.durationBeats)
    const segStart = Math.max(mStart, startBeat)
    const segEnd = Math.min(mStart + mDuration, endBeat)
    if (segEnd - segStart <= BEAT_EPSILON) continue
    const master = lookup.findMasterBarByIndex(measure.index)
    if (!master) continue
    const points = pointsInMeasure(score, lookup, measure.index, mStart, mDuration)
    const left = interpolateCursorX(segStart, mStart, mDuration, master.visualBounds, points)
    const right = interpolateCursorX(segEnd, mStart, mDuration, master.visualBounds, points)
    segments.push({
      key: `loop-segment-${measure.index}`,
      left,
      top: master.visualBounds.y,
      width: Math.max(MIN_LOOP_SEGMENT_WIDTH_PX, right - left),
      height: master.visualBounds.h,
    })
  }
  const startHandle = handlePointForBeat(lookup, score, startBeat, false)
  const endHandle = handlePointForBeat(lookup, score, endBeat, true)
  if (!startHandle || !endHandle) {
    loopOverlay.value = null
    return
  }
  loopOverlay.value = { segments, startHandle, endHandle }
}

let scoreDragPointerId: number | null = null
let scoreDragSide: LoopMarkerSide | null = null

function scoreLoopHandleLabel(side: LoopMarkerSide): string {
  return formatLoopHandleLabel(side, store.loopRegion, store.measureLoopRange)
}

function scoreLoopHandleAriaLabel(side: LoopMarkerSide): string {
  return formatLoopHandleAriaLabel(side, store.loopRegion, store.measureLoopRange)
}

function scoreLayoutRows(score: alphaTab.model.Score, lookup: BoundsLookupLike): LoopScoreRow[] {
  const items = measures.value
    .map((measure) => {
      const master = lookup.findMasterBarByIndex(measure.index)
      if (!master) return null
      const startBeat = rationalToNumber(measure.startBeat)
      const durationBeats = rationalToNumber(measure.durationBeats)
      return {
        measure: {
          measureIndex: measure.index,
          startBeat,
          durationBeats,
          left: master.visualBounds.x,
          right: master.visualBounds.x + master.visualBounds.w,
          points: pointsInMeasure(score, lookup, measure.index, startBeat, durationBeats).map(
            (point) => ({ scoreBeat: point.scoreBeat, x: point.x }),
          ),
        },
        top: master.visualBounds.y,
        bottom: master.visualBounds.y + master.visualBounds.h,
      }
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
    .sort((a, b) => (Math.abs(a.top - b.top) > BEAT_EPSILON ? a.top - b.top : a.measure.left - b.measure.left))

  const rows: LoopScoreRow[] = []
  for (const item of items) {
    const currentRow = rows[rows.length - 1]
    if (currentRow && Math.abs(item.top - currentRow.top) <= BEAT_EPSILON) {
      currentRow.measures.push(item.measure)
      currentRow.bottom = Math.max(currentRow.bottom, item.bottom)
      continue
    }
    rows.push({
      top: item.top,
      bottom: item.bottom,
      measures: [item.measure],
    })
  }
  return rows
}

function scoreBeatAtClientPosition(clientX: number, clientY: number): number | null {
  const instance = api
  const host = scoreHost.value
  if (!instance || !host || isScoreLoading.value) return null
  const score = instance.score
  const lookup = instance.renderer?.boundsLookup as unknown as BoundsLookupLike | null
  if (!score || !lookup) return null
  const rect = host.getBoundingClientRect()
  return scoreBeatAtRowPosition(
    scoreLayoutRows(score, lookup),
    clientX - rect.left,
    clientY - rect.top,
  )
}

function applyScoreHandlePosition(side: LoopMarkerSide, clientX: number, clientY: number): void {
  const scoreBeat = scoreBeatAtClientPosition(clientX, clientY)
  if (scoreBeat === null) return
  if (store.loopRegion?.mode === LOOP_MODES.MEASURE) {
    const targetMeasure = measureIndexContainingBeat(scoreBeat, side === 'end')
    if (targetMeasure !== null) store.setMeasureLoopBound(side, targetMeasure)
    return
  }
  store.setFreeLoopBound(side, scoreBeat)
}

function stopScoreLoopHandleDrag(): void {
  scoreDragPointerId = null
  scoreDragSide = null
  if (typeof window === 'undefined') return
  window.removeEventListener('pointermove', handleScoreLoopDragMove)
  window.removeEventListener('pointerup', handleScoreLoopDragEnd)
  window.removeEventListener('pointercancel', handleScoreLoopDragEnd)
}

function handleScoreLoopDragMove(event: PointerEvent): void {
  if (scoreDragPointerId === null || event.pointerId !== scoreDragPointerId) return
  if (!scoreDragSide) return
  applyScoreHandlePosition(scoreDragSide, event.clientX, event.clientY)
}

function handleScoreLoopDragEnd(event: PointerEvent): void {
  if (scoreDragPointerId !== null && event.pointerId !== scoreDragPointerId) return
  stopScoreLoopHandleDrag()
}

function handleScoreLoopPointerDown(side: LoopMarkerSide, event: PointerEvent): void {
  if (event.button !== 0) return
  event.stopPropagation()
  stopScoreLoopHandleDrag()
  store.setSelectedLoopMarker(side)
  if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus()
  scoreDragPointerId = event.pointerId
  scoreDragSide = side
  window.addEventListener('pointermove', handleScoreLoopDragMove)
  window.addEventListener('pointerup', handleScoreLoopDragEnd)
  window.addEventListener('pointercancel', handleScoreLoopDragEnd)
}

function handleScoreLoopHandleKeydown(side: LoopMarkerSide, event: KeyboardEvent): void {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
  event.preventDefault()
  event.stopPropagation()
  const direction = event.key === 'ArrowRight' ? LOOP_KEY_FORWARD : LOOP_KEY_BACK
  if (store.loopRegion?.mode === LOOP_MODES.MEASURE) {
    const nextIndex = measureLoopBoundStepIndex(
      measures.value,
      store.measureLoopRange,
      side,
      direction,
    )
    if (nextIndex !== null) store.setMeasureLoopBound(side, nextIndex)
    return
  }
  const step = loopFreeKeyNudgeStepBeats({
    isAltKey: event.altKey,
    isShiftKey: event.shiftKey,
  })
  store.nudgeFreeLoopBound(side, direction * step)
}

function updateOverlay(): void {
  updateLoopOverlay()
  const instance = api
  if (!instance || isScoreLoading.value) {
    overlay.value = null
    return
  }
  const score = instance.score
  const lookup = instance.renderer?.boundsLookup as unknown as BoundsLookupLike | null
  if (!score || !lookup) {
    overlay.value = null
    return
  }
  const selectedMeasure = props.project.importedTab.measures.find(
    (measure) => measure.index === props.selection.measureIndex,
  )
  const master = lookup.findMasterBarByIndex(props.selection.measureIndex)
  if (!selectedMeasure || !master) {
    overlay.value = null
    return
  }
  const masterRect = master.visualBounds
  const measureStart = rationalToNumber(selectedMeasure.startBeat)
  const measureDuration = rationalToNumber(selectedMeasure.durationBeats)
  const points = measureBeatPoints(score, lookup, props.selection.measureIndex).filter(
    (point) =>
      point.scoreBeat >= measureStart - BEAT_EPSILON &&
      point.scoreBeat <= measureStart + measureDuration + BEAT_EPSILON,
  )
  const cursorX = interpolateCursorX(
    props.selection.scoreBeat,
    measureStart,
    measureDuration,
    masterRect,
    points,
  )
  overlay.value = {
    left: masterRect.x,
    top: masterRect.y,
    width: masterRect.w,
    height: masterRect.h,
    cursorLeft: cursorX,
  }
}

function refreshOverlayAfterLayout(): void {
  void nextTick(() => {
    updateOverlay()
    updateLoopOverlay()
  })
}

function mountScore(): void {
  destroyScore()
  overlay.value = null
  loopOverlay.value = null
  scoreError.value = ''
  const host = scoreHost.value
  if (!host) return
  if (view.value.measureCount === 0) {
    isScoreLoading.value = false
    scoreError.value = 'This project has no unrolled measures to display.'
    return
  }
  isScoreLoading.value = true
  try {
    const instance = new alphaTab.AlphaTabApi(host, scoreSettings())
    api = instance
    instance.renderStarted.on(() => {
      if (api !== instance) return
      invalidateBeatPointsCache()
      isScoreLoading.value = true
    })
    instance.renderFinished.on(() => {
      if (api !== instance) return
      invalidateBeatPointsCache()
      isScoreLoading.value = false
      refreshOverlayAfterLayout()
    })
    instance.postRenderFinished.on(() => {
      if (api !== instance) return
      invalidateBeatPointsCache()
      isScoreLoading.value = false
      refreshOverlayAfterLayout()
    })
    instance.scoreLoaded.on((score) => {
      if (api !== instance) return
      applyTempoChanges(score)
      invalidateBeatPointsCache()
      refreshOverlayAfterLayout()
    })
    instance.error.on((error) => {
      if (api !== instance) return
      isScoreLoading.value = false
      scoreError.value = scoreErrorMessage(error)
      overlay.value = null
    })
    observeScoreHost(host, instance)
    instance.tex(view.value.tex)
  } catch (error) {
    isScoreLoading.value = false
    scoreError.value = scoreErrorMessage(error)
    destroyScore()
  }
}

function beatFromClick(event: MouseEvent): alphaTab.model.Beat | null {
  const instance = api
  const host = scoreHost.value
  if (!instance || !host || isScoreLoading.value) return null
  const lookup = instance.renderer?.boundsLookup as unknown as BoundsLookupLike | null
  if (!lookup) return null
  const rect = host.getBoundingClientRect()
  return lookup.getBeatAtPos(event.clientX - rect.left, event.clientY - rect.top)
}

function handleScoreClick(event: MouseEvent): void {
  const beat = beatFromClick(event)
  if (!beat) return
  const scoreBeat = beat.absoluteDisplayStart / ALPHATAB_TICKS_PER_BEAT
  if (!Number.isFinite(scoreBeat)) return
  emit('select-beat', scoreBeat)
}

function moveMeasure(offset: number): void {
  const ordered = measures.value
  if (ordered.length === 0) return
  const currentPosition = Math.max(
    0,
    ordered.findIndex((measure) => measure.index === props.selection.measureIndex),
  )
  const targetPosition = Math.min(ordered.length - 1, Math.max(0, currentPosition + offset))
  emit('select-measure', ordered[targetPosition]!.index)
}

function moveBeat(direction: -1 | 1): void {
  const current = props.selection.scoreBeat
  const next =
    direction > 0
      ? Math.floor(current + BEAT_EPSILON) + 1
      : Math.ceil(current - BEAT_EPSILON) - 1
  const range = studioTimelineRange(props.project)
  const clamped = Math.min(range.lastBeat, Math.max(range.firstBeat, next))
  emit('select-beat', clamped)
}

function handleScoreKeydown(event: KeyboardEvent): void {
  if (store.loopScorePickTarget) {
    if (event.key === 'Enter') {
      event.preventDefault()
      emit('select-beat', props.selection.scoreBeat)
    }
    return
  }
  if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
    event.preventDefault()
    if (event.shiftKey) {
      moveMeasure(event.key === 'ArrowRight' ? 1 : -1)
    } else {
      moveBeat(event.key === 'ArrowRight' ? 1 : -1)
    }
    return
  }
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    moveMeasure(event.key === 'ArrowDown' ? 1 : -1)
    return
  }
  if (event.key === 'PageDown' || event.key === 'PageUp') {
    event.preventDefault()
    moveMeasure(event.key === 'PageDown' ? 1 : -1)
    return
  }
  if (event.key === 'Home' || event.key === 'End') {
    if (measures.value.length === 0) return
    event.preventDefault()
    const target = event.key === 'Home' ? measures.value[0]! : measures.value[measures.value.length - 1]!
    emit('select-measure', target.index)
  }
}

watch(
  () => props.selection.scoreBeat,
  () => refreshOverlayAfterLayout(),
)
watch(
  () => props.selection.measureIndex,
  () => refreshOverlayAfterLayout(),
)
watch(
  () => store.loopRegion,
  () => updateLoopOverlay(),
  { deep: true, flush: 'post' },
)
watch(
  () => [props.project.id, view.value.tex] as const,
  () => {
    if (!isDisposed) mountScore()
  },
)

onMounted(() => {
  isDisposed = false
  mountScore()
  stopThemeObserver = observeThemeChange(() => {
    if (!isDisposed) mountScore()
  })
})

onBeforeUnmount(() => {
  isDisposed = true
  stopThemeObserver?.()
  stopThemeObserver = null
  destroyScore()
})
</script>

<template>
  <section
    class="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-surface-canvas"
    aria-labelledby="studio-score-heading"
    data-testid="studio-score"
  >
    <header class="shrink-0 border-b border-border-subtle bg-score-surface px-4 pb-2.5 pt-3 text-score-ink sm:px-5">
      <div class="flex flex-wrap items-start justify-between gap-x-5 gap-y-2.5">
        <div class="min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-2">
            <Icon :icon="FileMusic" :size="16" class="text-accent" />
            <span
              class="font-mono text-small font-semibold uppercase tracking-[0.08em] text-score-ink-muted"
            >
              Imported Tab
            </span>
            <span
              class="inline-flex items-center gap-1 rounded-[var(--rt-radius-sm)] border border-accent/40 bg-accent/10 px-2 py-0.5 text-small font-medium text-accent"
            >
              <Icon :icon="ShieldCheck" :size="16" />
              Authoritative
            </span>
          </div>
          <div class="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
            <h2
              id="studio-score-heading"
              class="min-w-0 truncate text-display font-bold leading-tight tracking-[-0.03em] text-score-ink"
              data-testid="studio-score-title"
            >
              {{ view.title }}
            </h2>
            <p class="text-small text-score-ink-muted">
              Active track:
              <span class="font-semibold text-score-ink" data-testid="studio-active-track">
                {{ view.trackName }}
              </span>
            </p>
          </div>
        </div>

        <div class="flex shrink-0 flex-wrap items-center justify-end gap-2">
          <span
            class="rt-numeric rounded-[var(--rt-radius-sm)] border border-border-default bg-score-surface px-2 py-1 font-mono text-small font-medium text-score-ink"
            data-testid="studio-score-selection"
          >
            {{ formatStudioSelection(selection) }}
          </span>
          <Button
            variant="secondary"
            size="sm"
            data-testid="studio-replace-tab"
            @click="emit('replace-tab')"
          >
            <Icon :icon="Upload" :size="16" />
            Replace tab
          </Button>
        </div>
      </div>

      <dl
        class="mt-2 flex flex-wrap items-start gap-x-3 gap-y-2 text-small"
        aria-label="Written score metadata"
      >
        <div class="min-w-0 border-l border-border-subtle pl-3 first:border-l-0 first:pl-0">
          <dt class="font-mono text-micro font-semibold uppercase tracking-[0.05em] text-score-ink-muted">
            Tuning
          </dt>
          <dd class="mt-0.5 text-helper font-medium text-score-ink" data-testid="studio-score-tuning">
            {{ view.tuningName }} · {{ view.tuningLabels.join(' ') }}
          </dd>
        </div>
        <div class="border-l border-border-subtle pl-3">
          <dt class="font-mono text-micro font-semibold uppercase tracking-[0.05em] text-score-ink-muted">
            Written tempo
          </dt>
          <dd
            class="rt-numeric mt-0.5 text-helper font-medium text-score-ink"
            data-testid="studio-score-tempo"
            :title="view.tempoSummary"
          >
            <span data-testid="studio-score-tempo-value">{{ formatTempo(view.initialBpm) }}</span>
            <span
              v-if="view.tempoChanges.length > 1"
              class="ml-1 text-small font-normal text-score-ink-muted"
              data-testid="studio-score-tempo-changes"
            >
              · {{ view.tempoChanges.length }} changes
            </span>
          </dd>
        </div>
        <div class="border-l border-border-subtle pl-3">
          <dt class="font-mono text-micro font-semibold uppercase tracking-[0.05em] text-score-ink-muted">
            Meter
          </dt>
          <dd
            class="rt-numeric mt-0.5 text-helper font-medium text-score-ink"
            data-testid="studio-score-meter"
            :title="view.timeSignatureSummary"
          >
            {{ view.initialTimeSignature }}
          </dd>
        </div>
        <div class="border-l border-border-subtle pl-3">
          <dt class="font-mono text-micro font-semibold uppercase tracking-[0.05em] text-score-ink-muted">
            Measures
          </dt>
          <dd
            class="rt-numeric mt-0.5 text-helper font-medium text-score-ink"
            data-testid="studio-score-measures"
          >
            {{ view.measureCount }} unrolled
          </dd>
        </div>
      </dl>

      <div class="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-2">
        <span
          class="font-mono text-micro font-semibold uppercase tracking-[0.06em] text-score-ink-muted"
        >
          Unrolled measures
        </span>
        <nav aria-label="Score measures" class="flex flex-wrap items-center gap-1.5">
          <Button
            v-for="measure in measures"
            :key="measure.index"
            class="font-mono tabular-nums"
            size="sm"
            :variant="selection.measureIndex === measure.index ? 'accent-outline' : 'secondary'"
            :pressed="selection.measureIndex === measure.index"
            :aria-label="`Select measure ${measure.index + 1}`"
            :data-testid="`studio-measure-${measure.index + 1}`"
            @click="emit('select-measure', measure.index)"
          >
            M{{ measure.index + 1 }}
          </Button>
        </nav>
      </div>
    </header>

    <div
      class="rt-scrollbar min-h-0 flex-1 overflow-auto px-1 pb-24 pt-0"
      data-testid="studio-score-scroll"
    >
      <div
        class="rt-score-surface relative min-h-[360px] w-full overflow-hidden border-y border-border-subtle"
        data-testid="studio-score-card"
      >
        <div v-if="scoreError" class="p-4">
          <ErrorBanner title="Score could not be rendered" :message="scoreError">
            <Button size="sm" variant="secondary" @click="mountScore()">Retry score render</Button>
          </ErrorBanner>
        </div>

        <div
          v-show="!scoreError"
          class="relative min-h-[360px] w-full"
          tabindex="0"
          role="group"
          :aria-label="scoreSurfaceLabel"
          data-testid="studio-score-surface"
          @click="handleScoreClick"
          @keydown="handleScoreKeydown"
        >
          <div
            ref="scoreHost"
            class="min-h-[360px] w-full"
            data-testid="studio-score-renderer"
          />

          <div
            v-if="overlay"
            class="pointer-events-none absolute rounded-[var(--rt-radius-sm)]"
            :style="{
              left: `${overlay.left}px`,
              top: `${overlay.top}px`,
              width: `${overlay.width}px`,
              height: `${overlay.height}px`,
              backgroundColor: 'var(--rt-score-selection-bg)',
            }"
            aria-hidden="true"
            data-testid="studio-score-measure-highlight"
          />
          <div
            v-if="overlay"
            class="pointer-events-none absolute w-[2px] -translate-x-1/2"
            :style="{
              left: `${overlay.cursorLeft}px`,
              top: `${overlay.top}px`,
              height: `${overlay.height}px`,
              backgroundColor: 'var(--rt-score-cursor)',
            }"
            aria-hidden="true"
            data-testid="studio-score-cursor"
          >
            <span
              class="absolute left-1/2 top-0 block h-2 w-2 -translate-x-1/2"
              :style="{ backgroundColor: 'var(--rt-score-cursor)' }"
              aria-hidden="true"
              data-testid="studio-score-cursor-cap"
            />
          </div>
          <div
            v-if="loopOverlay"
            class="pointer-events-none absolute inset-0 z-10"
            data-testid="studio-score-loop-region"
          >
            <div
              v-for="segment in loopOverlay.segments"
              :key="segment.key"
              class="absolute rounded-[var(--rt-radius-sm)] border-y-2 bg-accent/10"
              :class="store.isLoopEnabled ? 'border-accent/60' : 'border-border-strong'"
              :style="{
                left: `${segment.left}px`,
                top: `${segment.top}px`,
                width: `${segment.width}px`,
                height: `${segment.height}px`,
              }"
            />
          </div>
          <template v-if="loopOverlay">
            <button
              v-for="side in (['start', 'end'] as const)"
              :key="`score-loop-${side}`"
              type="button"
              class="group absolute z-20 flex h-7 w-6 -translate-x-1/2 cursor-ew-resize items-center justify-center rounded-[var(--rt-radius-sm)] bg-transparent p-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              :style="{
                left: `${(side === 'start' ? loopOverlay.startHandle : loopOverlay.endHandle).x}px`,
                top: `${(side === 'start' ? loopOverlay.startHandle : loopOverlay.endHandle).y}px`,
              }"
              :aria-label="scoreLoopHandleAriaLabel(side)"
              :aria-pressed="store.selectedLoopMarker === side"
              :data-testid="`studio-score-loop-handle-${side}`"
              @pointerdown="handleScoreLoopPointerDown(side, $event)"
              @click.stop="store.setSelectedLoopMarker(side)"
              @keydown="handleScoreLoopHandleKeydown(side, $event)"
            >
              <span
                class="h-5 w-1.5 rounded-[var(--rt-radius-pill)]"
                :class="store.isLoopEnabled ? 'bg-accent-fill' : 'bg-text-muted'"
                aria-hidden="true"
              />
              <span
                class="pointer-events-none absolute -top-6 left-1/2 z-10 -translate-x-1/2 whitespace-nowrap rounded-[var(--rt-radius-sm)] border border-border-subtle bg-surface-overlay px-1.5 py-0.5 text-micro text-text-primary transition-opacity duration-[var(--rt-motion-fast)] group-hover:opacity-100 group-focus:opacity-100"
                :class="store.selectedLoopMarker === side ? 'opacity-100' : 'opacity-0'"
                :data-testid="`studio-score-loop-handle-label-${side}`"
              >
                {{ scoreLoopHandleLabel(side) }}
              </span>
            </button>
          </template>
        </div>

        <div
          v-if="isScoreLoading && !scoreError"
          class="pointer-events-none absolute right-3 top-3 rounded-[var(--rt-radius-pill)] border border-border-subtle bg-surface-raised px-2.5 py-1 text-small text-text-secondary shadow-sm"
          role="status"
          data-testid="studio-score-loading"
        >
          Rendering score…
        </div>
      </div>
    </div>
  </section>
</template>

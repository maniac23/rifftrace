<script setup lang="ts">
import { AudioLines, PanelRight, PanelRightClose, Pin, Upload } from 'lucide-vue-next'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { formatRational } from '~/lib/practice'
import type { PracticeProject } from '~/lib/practice-schemas'
import { rationalToNumber } from '~/lib/practice-rational'
import { LOOP_MODES, LOOP_UI_TICKS_PER_BEAT } from '~/lib/practice-loop'
import {
  formatStudioSelection,
  formatStudioSourceClock,
  formatStudioTime,
  sourceTimeAtScoreBeat,
  type StudioSelection,
} from '~/lib/studio-timeline'
import { observeThemeChange, readCssToken } from '~/lib/theme'
import {
  TRANSPORT_POPOVERS,
  usePracticeStore,
  type LoopMarkerSide,
} from '~/stores/practice'
import StudioSyncControls from './StudioSyncControls.vue'

const props = defineProps<{
  project: PracticeProject
  selection: StudioSelection
  isInspectorOpen: boolean
  waveformPeaks?: readonly number[]
}>()

const emit = defineEmits<{
  seek: [sourceSeconds: number]
  'toggle-inspector': []
  'replace-audio': []
}>()

const MAX_PERCENT = 100
const KEY_SEEK_STEP_SECONDS = 0.25
const BAR_PITCH_PIXELS = 4
const BAR_WIDTH_PIXELS = 2
const MIN_BAR_HEIGHT_PIXELS = 2
const WAVEFORM_HEIGHT_PIXELS = 48
const MAX_DEVICE_PIXEL_RATIO = 2
const HALF_FACTOR = 2
const WAVEFORM_VERTICAL_PADDING_PIXELS = 8
const EMPTY_WAVEFORM_ALPHA = 0.45
const FLAT_LINE_HEIGHT_PIXELS = 2
const BAR_CENTER_OFFSET = 0.5
const BEAT_MATCH_EPSILON = 0.001
const FREE_LOOP_KEY_NUDGE_BEATS = 1 / 16
const KEY_DIRECTION_BACK = -1
const KEY_DIRECTION_FORWARD = 1

const store = usePracticeStore()
const waveHost = ref<HTMLElement | null>(null)
const waveCanvas = ref<HTMLCanvasElement | null>(null)
const inspectorToggle = ref<{ $el: HTMLButtonElement } | null>(null)
const waveformError = ref('')
let dragPointerId: number | null = null

let stopThemeObserver: (() => void) | null = null
let resizeObserver: ResizeObserver | null = null
let drawFrame: number | null = null
let cachedBars: {
  width: number
  height: number
  peaks: readonly number[]
  heights: number[]
} | null = null

const duration = computed(() => Math.max(0, props.project.sourceAudio.durationSec))
const anchorCount = computed(() => props.project.alignment.anchors.length)
const anchorSummary = computed(() => {
  if (anchorCount.value === 0) return 'provisional Beat 0 → 0:00.00'
  return `${anchorCount.value} ${anchorCount.value === 1 ? 'anchor' : 'anchors'}`
})
const playheadPercent = computed(() => {
  if (duration.value <= 0) return 0
  return Math.min(MAX_PERCENT, Math.max(0, (props.selection.sourceSeconds / duration.value) * MAX_PERCENT))
})
const waveformValueText = computed(
  () =>
    `${formatStudioSourceClock(props.selection.sourceSeconds)} Source Time · ${formatStudioSelection(props.selection)}`,
)
const anchorMarkers = computed(() => {
  if (duration.value <= 0) return []
  const hasManualAnchor = props.project.alignment.anchors.length > 0
  const anchors = hasManualAnchor
    ? props.project.alignment.anchors
    : [{ scoreBeat: { numerator: 0, denominator: 1 }, sourceSeconds: 0, id: null }]
  const markers = anchors.map((anchor, index) => ({
    key: anchor.id ?? `anchor-${index}`,
    leftPercent: Math.min(MAX_PERCENT, Math.max(0, (anchor.sourceSeconds / duration.value) * MAX_PERCENT)),
    sourceSeconds: anchor.sourceSeconds,
    label: hasManualAnchor
      ? `Beat ${formatRational(anchor.scoreBeat)} ↔ ${formatStudioSourceClock(anchor.sourceSeconds)}`
      : 'Provisional · Beat 0 ↔ 00:00.00',
    beat: rationalToNumber(anchor.scoreBeat),
  }))
  return markers.map((marker) => ({
    ...marker,
    selected: Math.abs(marker.beat - props.selection.scoreBeat) <= BEAT_MATCH_EPSILON,
  }))
})

const isSyncPopoverOpen = computed({
  get: () => store.activeTransportPopover === TRANSPORT_POPOVERS.SYNC,
  set: (isOpen: boolean) => {
    if (isOpen) store.setActiveTransportPopover(TRANSPORT_POPOVERS.SYNC)
    else if (store.activeTransportPopover === TRANSPORT_POPOVERS.SYNC) {
      store.setActiveTransportPopover(null)
    }
  },
})

const measureSourceStarts = computed(() => {
  const starts = props.project.importedTab.measures.map((measure) => ({
    index: measure.index,
    sourceSeconds: Math.min(
      duration.value,
      Math.max(0, sourceTimeAtScoreBeat(props.project, rationalToNumber(measure.startBeat))),
    ),
  }))
  return starts
})

function nearestMeasureIndex(sourceSeconds: number): number {
  let bestIndex = measureSourceStarts.value[0]?.index ?? 0
  let bestDistance = Infinity
  for (const item of measureSourceStarts.value) {
    const distance = Math.abs(item.sourceSeconds - sourceSeconds)
    if (distance < bestDistance) {
      bestDistance = distance
      bestIndex = item.index
    }
  }
  return bestIndex
}

const loopSpan = computed(() => {
  const region = store.loopRegion
  if (!region || duration.value <= 0) return null
  const startRaw = sourceTimeAtScoreBeat(props.project, rationalToNumber(region.startBeat))
  const endRaw = sourceTimeAtScoreBeat(props.project, rationalToNumber(region.endBeat))
  const startSeconds = Math.min(duration.value, Math.max(0, startRaw))
  const endSeconds = Math.min(duration.value, Math.max(0, endRaw))
  const leftPercent = Math.min(MAX_PERCENT, Math.max(0, (startSeconds / duration.value) * MAX_PERCENT))
  const rightPercent = Math.min(MAX_PERCENT, Math.max(0, (endSeconds / duration.value) * MAX_PERCENT))
  return {
    leftPercent,
    rightPercent,
    widthPercent: Math.max(0, rightPercent - leftPercent),
  }
})

const loopPreRollSpan = computed(() => {
  const resolution = store.resolvedLoop
  if (!resolution || !resolution.isValid || !store.isPreRollEnabled || duration.value <= 0) return null
  const { bounds } = resolution
  if (!bounds.hasPreRollContext) return null
  const leftPercent = (bounds.preRollStartSeconds / duration.value) * MAX_PERCENT
  const rightPercent = (bounds.startSeconds / duration.value) * MAX_PERCENT
  return { leftPercent, widthPercent: Math.max(0, rightPercent - leftPercent) }
})

function isLoopSideSelected(side: LoopMarkerSide): boolean {
  return store.selectedLoopMarker === side
}

function loopHandleLabel(side: LoopMarkerSide): string {
  const region = store.loopRegion
  if (!region) return ''
  const name = side === 'start' ? 'Loop start' : 'Loop end'
  if (region.mode === LOOP_MODES.MEASURE && store.measureLoopRange) {
    const measureNumber = side === 'start'
      ? store.measureLoopRange.startMeasureIndex + 1
      : store.measureLoopRange.endMeasureIndex + 1
    return `${name} · Measure ${measureNumber}`
  }
  const beat = side === 'start' ? region.startBeat : region.endBeat
  return `${name} · Beat ${formatRational(beat)}`
}

function loopHandleAriaLabel(side: LoopMarkerSide): string {
  const base = loopHandleLabel(side)
  return `${base}. Drag or use Left and Right arrows to adjust the Loop Region ${side}.`
}

function sourceSecondsAtClientX(clientX: number): number | null {
  const host = waveHost.value
  if (!host || duration.value <= 0) return null
  const rect = host.getBoundingClientRect()
  if (rect.width <= 0) return null
  const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width))
  return ratio * duration.value
}

function applyHandleSourcePosition(side: LoopMarkerSide, sourceSeconds: number): void {
  if (store.loopRegion?.mode === LOOP_MODES.MEASURE) {
    store.setMeasureLoopBound(side, nearestMeasureIndex(sourceSeconds))
    return
  }
  store.setFreeLoopBoundFromSource(side, sourceSeconds)
}

function stopLoopHandleDrag(): void {
  dragPointerId = null
  if (typeof window === 'undefined') return
  window.removeEventListener('pointermove', handleLoopDragMove)
  window.removeEventListener('pointerup', handleLoopDragEnd)
  window.removeEventListener('pointercancel', handleLoopDragEnd)
}

function handleLoopDragMove(event: PointerEvent): void {
  if (dragPointerId === null || event.pointerId !== dragPointerId) return
  const side = store.selectedLoopMarker
  if (!side) return
  const sourceSeconds = sourceSecondsAtClientX(event.clientX)
  if (sourceSeconds === null) return
  applyHandleSourcePosition(side, sourceSeconds)
}

function handleLoopDragEnd(event: PointerEvent): void {
  if (dragPointerId !== null && event.pointerId !== dragPointerId) return
  stopLoopHandleDrag()
}

function handleLoopPointerDown(side: LoopMarkerSide, event: PointerEvent): void {
  if (event.button !== 0) return
  event.stopPropagation()
  stopLoopHandleDrag()
  store.setSelectedLoopMarker(side)
  if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus()
  dragPointerId = event.pointerId
  window.addEventListener('pointermove', handleLoopDragMove)
  window.addEventListener('pointerup', handleLoopDragEnd)
  window.addEventListener('pointercancel', handleLoopDragEnd)
}

function nudgeLoopHandleByKeyboard(side: LoopMarkerSide, direction: number, event: KeyboardEvent): void {
  if (store.loopRegion?.mode === LOOP_MODES.MEASURE) {
    const range = store.measureLoopRange
    if (!range) return
    const currentIndex = side === 'start' ? range.startMeasureIndex : range.endMeasureIndex
    const position = measuresPositionForIndex(currentIndex)
    const nextPosition = Math.min(
      props.project.importedTab.measures.length - 1,
      Math.max(0, position + direction),
    )
    const target = props.project.importedTab.measures[nextPosition]
    if (target) store.setMeasureLoopBound(side, target.index)
    return
  }
  const step = event.altKey
    ? 1 / LOOP_UI_TICKS_PER_BEAT
    : event.shiftKey
      ? 1
      : FREE_LOOP_KEY_NUDGE_BEATS
  store.nudgeFreeLoopBound(side, direction * step)
}

function measuresPositionForIndex(measureIndex: number): number {
  const found = props.project.importedTab.measures.findIndex((item) => item.index === measureIndex)
  return found >= 0 ? found : 0
}

function handleLoopHandleKeydown(side: LoopMarkerSide, event: KeyboardEvent): void {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
  event.preventDefault()
  event.stopPropagation()
  const direction = event.key === 'ArrowRight' ? KEY_DIRECTION_FORWARD : KEY_DIRECTION_BACK
  nudgeLoopHandleByKeyboard(side, direction, event)
}

function scheduleDraw(): void {
  if (typeof requestAnimationFrame === 'undefined') return
  if (drawFrame !== null) cancelAnimationFrame(drawFrame)
  drawFrame = requestAnimationFrame(() => {
    drawFrame = null
    drawWaveform()
  })
}

function drawWaveform(): void {
  const canvas = waveCanvas.value
  const host = waveHost.value
  if (!canvas || !host) return
  const width = Math.max(1, Math.round(host.clientWidth))
  const height = Math.max(1, Math.round(host.clientHeight || WAVEFORM_HEIGHT_PIXELS))
  const ratio = Math.min(MAX_DEVICE_PIXEL_RATIO, window.devicePixelRatio || 1)
  const pixelWidth = Math.round(width * ratio)
  const pixelHeight = Math.round(height * ratio)
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth
    canvas.height = pixelHeight
  }
  const context = canvas.getContext('2d')
  if (!context) return
  context.setTransform(ratio, 0, 0, ratio, 0, 0)
  context.clearRect(0, 0, width, height)

  const idleColor = readCssToken('--rt-border-strong')
  const playedColor = readCssToken('--rt-accent')
  if (!idleColor || !playedColor) {
    waveformError.value =
      'The source waveform theme colors are unavailable. Source Time selection is still available.'
    return
  }
  waveformError.value = ''
  const peaks = props.waveformPeaks ?? []
  const barCount = Math.max(1, Math.floor(width / BAR_PITCH_PIXELS))
  const centerY = height / HALF_FACTOR
  const maxBarHeight = Math.max(
    MIN_BAR_HEIGHT_PIXELS,
    height - WAVEFORM_VERTICAL_PADDING_PIXELS,
  )
  const playedFraction = duration.value > 0 ? props.selection.sourceSeconds / duration.value : 0

  if (peaks.length === 0) {
    context.fillStyle = idleColor
    context.globalAlpha = EMPTY_WAVEFORM_ALPHA
    context.fillRect(0, centerY - 1, width, FLAT_LINE_HEIGHT_PIXELS)
    context.globalAlpha = 1
    return
  }

  const barHeights = cachedBarHeights(width, height, peaks, barCount, maxBarHeight)
  for (let bar = 0; bar < barHeights.length; bar += 1) {
    const barHeight = barHeights[bar]
    if (barHeight === undefined) continue
    const x = bar * BAR_PITCH_PIXELS
    context.fillStyle = (bar + BAR_CENTER_OFFSET) / barHeights.length <= playedFraction
      ? playedColor
      : idleColor
    context.fillRect(x, centerY - barHeight / HALF_FACTOR, BAR_WIDTH_PIXELS, barHeight)
  }
}

function cachedBarHeights(
  width: number,
  height: number,
  peaks: readonly number[],
  barCount: number,
  maxBarHeight: number,
): readonly number[] {
  if (
    cachedBars
    && cachedBars.width === width
    && cachedBars.height === height
    && cachedBars.peaks === peaks
    && cachedBars.heights.length === barCount
  ) {
    return cachedBars.heights
  }
  const heights = new Array<number>(barCount)
  for (let bar = 0; bar < barCount; bar += 1) {
    const start = Math.floor((bar / barCount) * peaks.length)
    const end = Math.max(start + 1, Math.ceil(((bar + 1) / barCount) * peaks.length))
    let peak = 0
    for (let index = start; index < end && index < peaks.length; index += 1) {
      const sample = peaks[index]
      if (sample !== undefined && sample > peak) peak = sample
    }
    heights[bar] = Math.max(MIN_BAR_HEIGHT_PIXELS, peak * maxBarHeight)
  }
  cachedBars = { width, height, peaks, heights }
  return heights
}

function emitSeek(sourceSeconds: number): void {
  const next = Math.min(duration.value, Math.max(0, sourceSeconds))
  emit('seek', next)
}

function handlePointerSeek(event: MouseEvent): void {
  const host = waveHost.value
  if (!host || duration.value <= 0) return
  const rect = host.getBoundingClientRect()
  if (rect.width <= 0) return
  const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width))
  emitSeek(ratio * duration.value)
}

function handleKeydown(event: KeyboardEvent): void {
  if (duration.value <= 0) return
  const step = event.shiftKey ? 1 : KEY_SEEK_STEP_SECONDS
  let next: number | null = null
  switch (event.key) {
    case 'ArrowLeft':
    case 'ArrowDown':
      next = props.selection.sourceSeconds - step
      break
    case 'ArrowRight':
    case 'ArrowUp':
      next = props.selection.sourceSeconds + step
      break
    case 'PageDown':
      next = props.selection.sourceSeconds - 1
      break
    case 'PageUp':
      next = props.selection.sourceSeconds + 1
      break
    case 'Home':
      next = 0
      break
    case 'End':
      next = duration.value
      break
    default:
      return
  }
  event.preventDefault()
  emitSeek(next)
}

function focusInspectorToggle(): void {
  inspectorToggle.value?.$el.focus()
}

defineExpose({ focusInspectorToggle })

watch(
  () => props.selection.sourceSeconds,
  () => scheduleDraw(),
)
watch(
  () => props.waveformPeaks,
  () => {
    void nextTick(scheduleDraw)
  },
  { deep: false },
)
watch(
  () => [props.project.id, props.project.sourceAudio] as const,
  () => {
    void nextTick(scheduleDraw)
  },
)

onMounted(() => {
  scheduleDraw()
  stopThemeObserver = observeThemeChange(() => scheduleDraw())
  if (typeof ResizeObserver !== 'undefined' && waveHost.value) {
    resizeObserver = new ResizeObserver(() => scheduleDraw())
    resizeObserver.observe(waveHost.value)
  }
})

onBeforeUnmount(() => {
  stopThemeObserver?.()
  stopThemeObserver = null
  resizeObserver?.disconnect()
  resizeObserver = null
  if (drawFrame !== null) cancelAnimationFrame(drawFrame)
  drawFrame = null
  stopLoopHandleDrag()
})
</script>

<template>
  <section
    class="shrink-0 border-b border-border-subtle bg-surface-default px-4 py-2.5"
    aria-labelledby="studio-source-audio-heading"
    data-testid="studio-source-audio"
  >
    <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
      <div class="flex items-center gap-2">
        <Icon :icon="AudioLines" :size="16" class="text-accent" />
        <h2
          id="studio-source-audio-heading"
          class="text-[11px] font-semibold uppercase tracking-[0.08em] text-text-secondary"
        >
          Source Audio
        </h2>
        <span class="rt-numeric text-xs text-text-muted" data-testid="studio-audio-duration">
          {{ formatStudioTime(duration) }}
        </span>
      </div>

      <div class="flex items-center gap-2">
        <span class="text-[11px] font-medium uppercase tracking-[0.06em] text-text-muted">
          Source Time
        </span>
        <output
          class="rt-numeric rounded-[var(--rt-radius-sm)] border border-border-subtle bg-surface-sunken px-2 py-0.5 text-xs font-semibold text-text-primary"
          data-testid="studio-source-time"
        >
          {{ formatStudioSourceClock(selection.sourceSeconds) }}
        </output>
      </div>

      <div class="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
        <Button
          variant="secondary"
          size="sm"
          :disabled="store.isReplacingFile"
          data-testid="studio-replace-audio"
          @click="emit('replace-audio')"
        >
          <Icon :icon="Upload" :size="16" />
          Replace audio
        </Button>
        <span
          v-if="store.isSyncMode"
          class="inline-flex items-center gap-1 rounded-[var(--rt-radius-pill)] border border-accent/40 bg-accent/10 px-2 py-1 text-[11px] font-medium text-accent"
          data-testid="studio-sync-mode-indicator"
        >
          <Icon :icon="Pin" :size="16" />
          Sync mode
        </span>
        <Popover
          :is-open="isSyncPopoverOpen"
          label="Sync Map controls"
          content-class="w-[min(340px,calc(100vw-2rem))] max-h-[min(75vh,660px)] overflow-y-auto p-0"
          @update:open="isSyncPopoverOpen = $event"
        >
          <template #trigger>
            <Button
              variant="secondary"
              size="sm"
              :aria-label="`Sync Map controls: ${anchorSummary}, revision ${project.alignment.anchorRevision}`"
              :aria-expanded="isSyncPopoverOpen"
              data-testid="studio-sync-popover-trigger"
            >
              <Icon :icon="Pin" :size="16" class="text-text-muted" />
              <span class="rt-numeric" data-testid="studio-sync-marker">
                Sync Map r{{ project.alignment.anchorRevision }} · {{ anchorSummary }}
              </span>
            </Button>
          </template>
          <StudioSyncControls :project="project" :selection="selection" context="popover" />
        </Popover>
        <Button
          ref="inspectorToggle"
          variant="secondary"
          size="sm"
          :aria-expanded="isInspectorOpen"
          aria-controls="studio-inspector"
          data-testid="studio-inspector-toggle"
          @click="emit('toggle-inspector')"
        >
          <Icon :icon="isInspectorOpen ? PanelRightClose : PanelRight" :size="16" />
          {{ isInspectorOpen ? 'Hide Inspector' : 'Show Inspector' }}
        </Button>
      </div>
    </div>

    <div class="mt-2.5">
      <div class="relative">
        <div
          class="relative h-14 w-full overflow-hidden rounded-[var(--rt-radius-md)] border border-border-subtle bg-surface-sunken focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          :class="store.isSyncMode ? 'cursor-crosshair' : 'cursor-pointer'"
          role="slider"
          tabindex="0"
          aria-label="Source Time waveform"
          aria-orientation="horizontal"
          :aria-valuemin="0"
          :aria-valuemax="duration"
          :aria-valuenow="selection.sourceSeconds"
          :aria-valuetext="waveformValueText"
          data-testid="studio-waveform"
          @click="handlePointerSeek"
          @keydown="handleKeydown"
        >
          <div ref="waveHost" class="pointer-events-none absolute inset-x-1 inset-y-1" aria-hidden="true">
            <canvas ref="waveCanvas" class="block h-full w-full" />
          </div>
        </div>

        <div class="pointer-events-none absolute inset-x-1 inset-y-0">
          <div
            v-if="loopPreRollSpan"
            class="pointer-events-none absolute inset-y-0.5 border-l border-dashed border-text-muted/60 bg-accent/5"
            :style="{ left: `${loopPreRollSpan.leftPercent}%`, width: `${loopPreRollSpan.widthPercent}%` }"
            aria-hidden="true"
            data-testid="studio-waveform-preroll-region"
          />
          <div
            v-if="loopSpan"
            class="pointer-events-none absolute inset-y-0.5 rounded-[var(--rt-radius-sm)] border-y-2 bg-accent/10"
            :class="store.isLoopEnabled ? 'border-accent/60' : 'border-border-strong'"
            :style="{ left: `${loopSpan.leftPercent}%`, width: `${loopSpan.widthPercent}%` }"
            aria-hidden="true"
            data-testid="studio-waveform-loop-region"
          />
          <button
            v-for="marker in anchorMarkers"
            :key="marker.key"
            type="button"
            class="group pointer-events-auto absolute inset-y-0 w-6 -translate-x-1/2 cursor-pointer rounded-[var(--rt-radius-sm)] bg-transparent p-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            :style="{ left: `${marker.leftPercent}%` }"
            :aria-label="marker.label"
            data-testid="studio-sync-anchor-marker"
            @click.stop="emitSeek(marker.sourceSeconds)"
          >
            <span
              class="absolute inset-y-0 left-1/2 w-0 -translate-x-1/2 border-l border-dashed group-focus-visible:border-accent"
              :class="marker.selected ? 'border-accent' : 'border-text-muted'"
            />
            <span
              class="pointer-events-none absolute left-1/2 top-1.5 -translate-x-1/2 whitespace-nowrap rounded-[var(--rt-radius-sm)] border border-border-subtle bg-surface-overlay px-1.5 py-0.5 text-[10px] text-text-primary transition-opacity duration-[var(--rt-motion-fast)] group-hover:opacity-100 group-focus:opacity-100"
              :class="marker.selected ? 'opacity-100' : 'opacity-0'"
            >
              {{ marker.label }}
            </span>
          </button>
          <template v-if="store.loopRegion">
            <button
              v-for="side in (['start', 'end'] as const)"
              :key="side"
              type="button"
              class="group pointer-events-auto absolute inset-y-0 flex w-6 -translate-x-1/2 cursor-ew-resize items-center justify-center rounded-[var(--rt-radius-sm)] bg-transparent p-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              :style="{ left: `${side === 'start' ? loopSpan?.leftPercent ?? 0 : loopSpan?.rightPercent ?? 0}%` }"
              :aria-label="loopHandleAriaLabel(side)"
              :aria-pressed="isLoopSideSelected(side)"
              :data-testid="`studio-loop-handle-${side}`"
              @pointerdown="handleLoopPointerDown(side, $event)"
              @click.stop="store.setSelectedLoopMarker(side)"
              @keydown="handleLoopHandleKeydown(side, $event)"
            >
              <span
                class="h-8 w-1.5 rounded-[var(--rt-radius-pill)] border border-surface-default"
                :class="store.isLoopEnabled ? 'bg-accent' : 'bg-text-muted'"
                aria-hidden="true"
              />
              <span
                class="pointer-events-none absolute bottom-1 left-1/2 whitespace-nowrap rounded-[var(--rt-radius-sm)] border border-border-subtle bg-surface-overlay px-1.5 py-0.5 text-[10px] text-text-primary transition-opacity duration-[var(--rt-motion-fast)] group-hover:opacity-100 group-focus:opacity-100"
                :class="isLoopSideSelected(side) ? 'opacity-100' : 'opacity-0'"
                :data-testid="`studio-loop-handle-label-${side}`"
              >
                {{ loopHandleLabel(side) }}
              </span>
            </button>
          </template>
          <span
            class="absolute inset-y-0.5 w-0.5 -translate-x-1/2 rounded-[var(--rt-radius-pill)] bg-accent"
            :style="{ left: `${playheadPercent}%` }"
            aria-hidden="true"
            data-testid="studio-waveform-playhead"
          />
        </div>
      </div>

      <div class="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-text-muted">
        <p>
          <template v-if="store.isSyncMode">
            Sync mode is on. Click the waveform to seek and pin the selected beat to that Source Time.
          </template>
          <template v-else>
            Click the waveform or use Left/Right to seek the shared selection.
          </template>
          <span v-if="store.loopRegion" data-testid="studio-waveform-loop-summary">
            Loop Region {{ store.isLoopEnabled ? 'on' : 'off' }}; drag handles or adjust them in the Loop popover.
          </span>
        </p>
        <p v-if="waveformError" class="text-flag-out-text" role="status">
          {{ waveformError }}
        </p>
        <p v-else class="rt-numeric">Selected beat: {{ formatStudioSelection(selection) }}</p>
      </div>
    </div>
  </section>
</template>

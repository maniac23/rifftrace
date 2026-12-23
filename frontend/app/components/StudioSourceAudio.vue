<script setup lang="ts">
import { ChevronDown, Link2, PanelRight, PanelRightClose, Upload } from 'lucide-vue-next'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { formatRational } from '~/lib/practice'
import type { PracticeProject } from '~/lib/practice-schemas'
import { rationalToNumber } from '~/lib/practice-rational'
import {
  LOOP_MODES,
  formatLoopHandleAriaLabel,
  formatLoopHandleLabel,
  loopFreeKeyNudgeStepBeats,
  measureLoopBoundStepIndex,
  measureLoopHandleTargetIndex,
} from '~/lib/practice-loop'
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
const TARGET_BAR_PITCH_PIXELS = 8
const BAR_GAP_PIXELS = 2
const MIN_BAR_WIDTH_PIXELS = 1
const MIN_BAR_HEIGHT_PIXELS = 3
const WAVEFORM_HEIGHT_PIXELS = 54
const MAX_DEVICE_PIXEL_RATIO = 2
const HALF_FACTOR = 2
const WAVEFORM_VERTICAL_PADDING_PIXELS = 6
const IDLE_WAVEFORM_ALPHA = 0.72
const EMPTY_WAVEFORM_ALPHA = 0.45
const FLAT_LINE_HEIGHT_PIXELS = 2
const BAR_CENTER_OFFSET = 0.5
const BEAT_MATCH_EPSILON = 0.001
const KEY_DIRECTION_BACK = -1
const KEY_DIRECTION_FORWARD = 1

const store = usePracticeStore()
const waveHost = ref<HTMLElement | null>(null)
const waveCanvas = ref<HTMLCanvasElement | null>(null)
const inspectorToggle = ref<{ $el: HTMLButtonElement } | null>(null)
const waveformError = ref('')
let dragPointerId: number | null = null
let dragHandleSide: LoopMarkerSide | null = null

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
const FIRST_TICK_POSITION = 0
const LAST_TICK_POSITION = 1
const TICK_COUNT = 3
const SECOND_STEP_MULTIPLIER = 2
const SECONDS_PER_MINUTE = 60
const SECONDS_PAD_LENGTH = 2

function formatTickClock(seconds: number): string {
  const wholeSeconds = Math.floor(seconds)
  const minutes = Math.floor(wholeSeconds / SECONDS_PER_MINUTE)
  const remainder = wholeSeconds % SECONDS_PER_MINUTE
  return `${minutes}:${String(remainder).padStart(SECONDS_PAD_LENGTH, '0')}`
}

const timeTicks = computed(() => {
  if (duration.value <= 0) return []
  const stepSeconds = Math.max(1, Math.floor(duration.value / TICK_COUNT))
  const offsets = [FIRST_TICK_POSITION, stepSeconds, stepSeconds * SECOND_STEP_MULTIPLIER]
  return [...offsets, LAST_TICK_POSITION * duration.value].map((seconds) => ({
    ratio: seconds / duration.value,
    leftPercent: (seconds / duration.value) * MAX_PERCENT,
    label: formatTickClock(seconds),
  }))
})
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

function applyLoopHandlePosition(side: LoopMarkerSide, sourceSeconds: number): void {
  if (store.loopRegion?.mode === LOOP_MODES.MEASURE) {
    const targetMeasure = measureLoopHandleTargetIndex(props.project, side, sourceSeconds)
    if (targetMeasure !== null) store.setMeasureLoopBound(side, targetMeasure)
    return
  }
  store.setFreeLoopBoundFromSource(side, sourceSeconds)
}

function loopHandleLabel(side: LoopMarkerSide): string {
  return formatLoopHandleLabel(side, store.loopRegion, store.measureLoopRange)
}

function loopHandleAriaLabel(side: LoopMarkerSide): string {
  return formatLoopHandleAriaLabel(side, store.loopRegion, store.measureLoopRange)
}

function sourceSecondsAtClientX(clientX: number): number | null {
  const host = waveHost.value
  if (!host || duration.value <= 0) return null
  const rect = host.getBoundingClientRect()
  if (rect.width <= 0) return null
  const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width))
  return ratio * duration.value
}

function stopLoopHandleDrag(): void {
  dragPointerId = null
  dragHandleSide = null
  if (typeof window === 'undefined') return
  window.removeEventListener('pointermove', handleLoopDragMove)
  window.removeEventListener('pointerup', handleLoopDragEnd)
  window.removeEventListener('pointercancel', handleLoopDragEnd)
}

function handleLoopDragMove(event: PointerEvent): void {
  if (dragPointerId === null || event.pointerId !== dragPointerId) return
  const side = dragHandleSide
  if (!side) return
  const sourceSeconds = sourceSecondsAtClientX(event.clientX)
  if (sourceSeconds === null) return
  applyLoopHandlePosition(side, sourceSeconds)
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
  dragHandleSide = side
  window.addEventListener('pointermove', handleLoopDragMove)
  window.addEventListener('pointerup', handleLoopDragEnd)
  window.addEventListener('pointercancel', handleLoopDragEnd)
}

function nudgeLoopHandleByKeyboard(side: LoopMarkerSide, direction: -1 | 1, event: KeyboardEvent): void {
  if (store.loopRegion?.mode === LOOP_MODES.MEASURE) {
    const nextIndex = measureLoopBoundStepIndex(
      props.project.importedTab.measures,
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

  const idleColor = readCssToken('--rt-wave-idle')
  const playedColor = readCssToken('--rt-accent-fill')
  if (!idleColor || !playedColor) {
    waveformError.value =
      'The source waveform theme colors are unavailable. Source Time selection is still available.'
    return
  }
  waveformError.value = ''
  const peaks = props.waveformPeaks ?? []
  const barCount = Math.max(
    1,
    Math.floor((width + BAR_GAP_PIXELS) / (TARGET_BAR_PITCH_PIXELS + BAR_GAP_PIXELS)),
  )
  const barWidth = Math.max(
    MIN_BAR_WIDTH_PIXELS,
    (width - BAR_GAP_PIXELS * (barCount - 1)) / barCount,
  )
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
    const x = bar * (barWidth + BAR_GAP_PIXELS)
    const isPlayed = (bar + BAR_CENTER_OFFSET) / barHeights.length <= playedFraction
    context.fillStyle = isPlayed ? playedColor : idleColor
    context.globalAlpha = isPlayed ? 1 : IDLE_WAVEFORM_ALPHA
    context.beginPath()
    context.roundRect(x, centerY - barHeight / HALF_FACTOR, barWidth, barHeight, 1)
    context.fill()
  }
  context.globalAlpha = 1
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
  let maxPeak = 0
  for (const sample of peaks) {
    if (sample > maxPeak) maxPeak = sample
  }
  for (let bar = 0; bar < barCount; bar += 1) {
    const start = Math.floor((bar / barCount) * peaks.length)
    const end = Math.max(start + 1, Math.ceil(((bar + 1) / barCount) * peaks.length))
    let peak = 0
    for (let index = start; index < end && index < peaks.length; index += 1) {
      const sample = peaks[index]
      if (sample !== undefined && sample > peak) peak = sample
    }
    const normalizedPeak = maxPeak > 0 ? peak / maxPeak : 0
    heights[bar] = Math.max(MIN_BAR_HEIGHT_PIXELS, normalizedPeak * maxBarHeight)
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
    class="rt-source shrink-0"
    aria-labelledby="studio-source-audio-heading"
    data-testid="studio-source-audio"
  >
    <div class="rt-source__head">
      <div class="min-w-0">
        <h2 id="studio-source-audio-heading" class="rt-source__title">Source Audio</h2>
        <p class="rt-source__file">
          {{ project.sourceAudio.originalFilename }}
          <span aria-hidden="true">·</span>
          <span class="rt-numeric" data-testid="studio-audio-duration">
            {{ formatStudioTime(duration) }}
          </span>
        </p>
      </div>

      <div class="rt-source__tools">
        <span
          v-if="store.isSyncMode"
          class="rt-source__status"
          data-testid="studio-sync-mode-indicator"
        >
          Sync mode
        </span>
        <Popover
          :is-open="isSyncPopoverOpen"
          label="Sync Map controls"
          content-class="rt-hardware-popover w-[min(340px,calc(100vw-2rem))] max-h-[min(75vh,660px)] overflow-y-auto p-3"
          @update:open="isSyncPopoverOpen = $event"
        >
          <template #trigger>
            <button
              type="button"
              class="rt-source__tool"
              :class="{ 'is-active': isSyncPopoverOpen }"
              :aria-label="`Sync Map controls: ${anchorSummary}, revision ${project.alignment.anchorRevision}`"
              :aria-expanded="isSyncPopoverOpen"
              data-testid="studio-sync-popover-trigger"
            >
              <Icon :icon="Link2" :size="16" />
              <span>Sync Map</span>
              <strong class="rt-source__summary rt-numeric" data-testid="studio-sync-marker">
                <span class="sr-only">Sync Map </span>r{{ project.alignment.anchorRevision }} · {{ anchorSummary }}
              </strong>
              <Icon :icon="ChevronDown" :size="16" class="rt-source__chevron" />
            </button>
          </template>
          <StudioSyncControls :project="project" :selection="selection" context="popover" />
        </Popover>
        <Button
          variant="secondary"
          size="sm"
          class="rt-source__tool"
          :disabled="store.isReplacingFile"
          data-testid="studio-replace-audio"
          @click="emit('replace-audio')"
        >
          <Icon :icon="Upload" :size="16" />
          Replace audio
        </Button>
        <Button
          ref="inspectorToggle"
          variant="secondary"
          size="sm"
          class="rt-source__tool"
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

    <div class="rt-source__timeline">
      <div class="rt-source__clock">
        <span class="rt-source__clock-label">Source Time</span>
        <output
          class="rt-source__clock-value rt-numeric"
          data-testid="studio-source-time"
        >
          {{ formatStudioSourceClock(selection.sourceSeconds) }}
        </output>
      </div>

      <div class="min-w-0 flex-1">
        <div class="rt-source__wave-wrap">
          <div class="rt-source__ticks" aria-hidden="true">
            <span
              v-for="(tick, tickIndex) in timeTicks"
              :key="`${tickIndex}-${tick.label}`"
              :class="tick.ratio === 0 ? 'is-first' : tick.ratio === 1 ? 'is-last' : ''"
              :style="{ left: `${tick.leftPercent}%` }"
            >
              {{ tick.label }}
            </span>
          </div>
          <div class="relative">
          <div
            class="rt-source__wave"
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
            <div ref="waveHost" class="pointer-events-none absolute inset-x-1 inset-y-0" aria-hidden="true">
              <canvas ref="waveCanvas" class="block h-full w-full" />
            </div>
          </div>

          <div class="pointer-events-none absolute inset-x-1 inset-y-0">
            <div
              v-if="loopPreRollSpan"
              class="rt-source__preroll"
              :style="{ left: `${loopPreRollSpan.leftPercent}%`, width: `${loopPreRollSpan.widthPercent}%` }"
              aria-hidden="true"
              data-testid="studio-waveform-preroll-region"
            />
            <div
              v-if="loopSpan"
              class="rt-source__loop"
              :class="store.isLoopEnabled ? 'is-enabled' : 'is-disabled'"
              :style="{ left: `${loopSpan.leftPercent}%`, width: `${loopSpan.widthPercent}%` }"
              aria-hidden="true"
              data-testid="studio-waveform-loop-region"
            />
            <button
              v-for="marker in anchorMarkers"
              :key="marker.key"
              type="button"
              class="rt-source__anchor group"
              :class="{ 'is-selected': marker.selected }"
              :style="{ left: `${marker.leftPercent}%` }"
              :aria-label="marker.label"
              data-testid="studio-sync-anchor-marker"
              @click.stop="emitSeek(marker.sourceSeconds)"
            >
              <span class="rt-source__anchor-line" />
              <span class="rt-source__anchor-pin" />
              <span class="rt-source__anchor-tag">{{ marker.label }}</span>
            </button>
            <template v-if="store.loopRegion">
              <button
                v-for="side in (['start', 'end'] as const)"
                :key="side"
                type="button"
                class="rt-source__handle group"
                :style="{ left: `${side === 'start' ? loopSpan?.leftPercent ?? 0 : loopSpan?.rightPercent ?? 0}%` }"
                :aria-label="loopHandleAriaLabel(side)"
                :aria-pressed="isLoopSideSelected(side)"
                :data-testid="`studio-loop-handle-${side}`"
                @pointerdown="handleLoopPointerDown(side, $event)"
                @click.stop="store.setSelectedLoopMarker(side)"
                @keydown="handleLoopHandleKeydown(side, $event)"
              >
                <span
                  class="rt-source__handle-bar"
                  :class="store.isLoopEnabled ? 'is-enabled' : 'is-disabled'"
                  aria-hidden="true"
                />
                <span
                  class="rt-source__handle-label"
                  :class="isLoopSideSelected(side) ? 'is-active' : ''"
                  :data-testid="`studio-loop-handle-label-${side}`"
                >
                  {{ loopHandleLabel(side) }}
                </span>
              </button>
            </template>
            <span
              class="rt-source__playhead"
              :style="{ left: `${playheadPercent}%` }"
              aria-hidden="true"
              data-testid="studio-waveform-playhead"
            >
              <span class="rt-source__playhead-cap" />
            </span>
          </div>
          </div>
        </div>

        <div class="rt-source__foot">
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
          <p v-else class="rt-source__selected rt-numeric">
            Selected beat: {{ formatStudioSelection(selection) }}
          </p>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.rt-source {
  position: relative;
  border-left: 4px solid var(--rt-accent-fill);
  border-bottom: 1px solid var(--rt-border-field);
  background: var(--rt-surface-default);
  padding: 13px 22px 11px 22px;
}

.rt-source__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 14px;
}

.rt-source__title {
  margin: 0;
  color: var(--rt-text-primary);
  font-family: var(--rt-font-display);
  font-size: var(--rt-text-ui);
  font-weight: 700;
  letter-spacing: 0.01em;
  line-height: 1.2;
}

.rt-source__file {
  display: flex;
  align-items: center;
  gap: 5px;
  margin: 3px 0 0;
  color: var(--rt-text-muted);
  font-family: var(--rt-font-mono);
  font-size: var(--rt-text-micro);
  font-weight: 500;
  line-height: 1.3;
}

.rt-source__tools {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
  margin-left: auto;
}

.rt-source__tool {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 28px;
  padding: 0 9px;
  border: 1px solid var(--rt-border-field);
  border-radius: var(--rt-radius-sm);
  background: transparent;
  color: var(--rt-text-primary);
  font-family: var(--rt-font-mono);
  font-size: var(--rt-text-compact);
  font-weight: 600;
  letter-spacing: 0.01em;
  line-height: 1;
  white-space: nowrap;
  box-shadow: none;
  transition:
    background-color 140ms ease,
    border-color 140ms ease,
    color 140ms ease;
}

.rt-source__tool:hover:not(:disabled),
.rt-source__tool:focus-visible {
  border-color: var(--rt-text-primary);
  background: var(--rt-text-primary);
  color: var(--rt-surface-canvas);
}

.rt-source__tool:hover:not(:disabled) :deep(svg),
.rt-source__tool:focus-visible :deep(svg) {
  color: var(--rt-surface-canvas);
}

.rt-source__tool:disabled {
  opacity: 0.45;
}

.rt-source__status {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 28px;
  padding: 0 9px;
  border: 1px solid var(--rt-accent);
  border-radius: var(--rt-radius-sm);
  background: transparent;
  color: var(--rt-accent);
  font-family: var(--rt-font-mono);
  font-size: var(--rt-text-compact);
  font-weight: 600;
  line-height: 1;
  white-space: nowrap;
}

.rt-source__summary {
  color: var(--rt-text-primary);
  font-weight: 650;
}

.rt-source__tool:hover .rt-source__summary,
.rt-source__tool:focus-visible .rt-source__summary {
  color: var(--rt-surface-canvas);
}

.rt-source__chevron {
  color: var(--rt-text-muted);
}

.rt-source__tool.is-active {
  border-color: var(--rt-accent-fill);
  color: var(--rt-accent-fill);
}

.rt-source__tool.is-active .rt-source__chevron {
  color: var(--rt-accent-fill);
  transform: rotate(180deg);
}

.rt-source__timeline {
  display: flex;
  align-items: center;
  gap: 16px;
  margin-top: 10px;
}

.rt-source__clock {
  display: flex;
  flex: none;
  flex-direction: column;
  gap: 2px;
  width: 88px;
  min-width: 88px;
}

.rt-source__clock-label {
  color: var(--rt-text-muted);
  font-family: var(--rt-font-mono);
  font-size: var(--rt-text-tiny);
  font-weight: 600;
  letter-spacing: 0.07em;
  line-height: 1.2;
  text-transform: uppercase;
}

.rt-source__clock-value {
  color: var(--rt-text-primary);
  font-family: var(--rt-font-mono);
  font-size: var(--rt-text-readout);
  font-variant-numeric: tabular-nums;
  font-weight: 650;
  letter-spacing: -0.04em;
  line-height: 1.05;
}

.rt-source__wave-wrap {
  position: relative;
  min-width: 0;
  flex: 1;
}

.rt-source__ticks {
  position: relative;
  height: 13px;
  color: var(--rt-text-muted);
  font-family: var(--rt-font-mono);
  font-size: var(--rt-text-tiny);
  font-variant-numeric: tabular-nums;
  font-weight: 500;
  line-height: 1;
  opacity: 0.72;
}

.rt-source__ticks span {
  position: absolute;
  top: 0;
  transform: translateX(-50%);
  white-space: nowrap;
}

.rt-source__ticks span.is-first {
  transform: none;
}

.rt-source__ticks span.is-last {
  transform: translateX(-100%);
}

.rt-source__wave {
  position: relative;
  height: 54px;
  margin-top: 3px;
  border-top: 1px solid var(--rt-border-subtle);
  border-bottom: 1px solid var(--rt-border-subtle);
  border-radius: 3px;
  outline: none;
}

.rt-source__wave:focus-visible {
  outline: 2px solid var(--rt-focus);
  outline-offset: 2px;
}

.rt-source__preroll {
  pointer-events: none;
  position: absolute;
  top: 0;
  bottom: 0;
  border-left: 1px dashed var(--rt-border-default);
  background: color-mix(in srgb, var(--rt-accent-fill) 5%, transparent);
}

.rt-source__loop {
  pointer-events: none;
  position: absolute;
  top: -2px;
  bottom: -2px;
  border-left: 2px solid var(--rt-accent-fill);
  border-right: 2px solid var(--rt-accent-fill);
  border-radius: 2px;
  background: color-mix(in srgb, var(--rt-accent-fill) 14%, transparent);
}

.rt-source__loop.is-disabled {
  border-color: var(--rt-border-default);
  background: color-mix(in srgb, var(--rt-text-muted) 10%, transparent);
}

.rt-source__anchor {
  pointer-events: auto;
  position: absolute;
  top: 0;
  bottom: 0;
  width: 24px;
  margin-left: -12px;
  padding: 0;
  border: 0;
  border-radius: 2px;
  background: transparent;
  color: var(--rt-accent-fill);
  cursor: pointer;
  z-index: 4;
}

.rt-source__anchor.is-selected {
  color: var(--rt-accent-fill);
}

.rt-source__anchor-line {
  position: absolute;
  top: 2px;
  bottom: 0;
  left: 50%;
  border-left: 1px dashed currentColor;
  opacity: 0.9;
}

.rt-source__anchor.is-selected .rt-source__anchor-line {
  border-color: var(--rt-accent-fill);
}

.rt-source__anchor-pin {
  position: absolute;
  top: 0;
  left: 50%;
  width: 9px;
  height: 9px;
  border: 1.5px solid currentColor;
  background: var(--rt-surface-default);
  transform: translate(-50%, -2px) rotate(45deg);
  transition:
    background-color 140ms ease,
    transform 140ms ease;
}

.rt-source__anchor:hover .rt-source__anchor-pin,
.rt-source__anchor:focus .rt-source__anchor-pin,
.rt-source__anchor:focus-visible .rt-source__anchor-pin {
  background: currentColor;
  transform: translate(-50%, -2px) rotate(45deg) scale(1.1);
}

.rt-source__anchor-tag {
  pointer-events: none;
  position: absolute;
  bottom: calc(100% + 7px);
  left: 50%;
  transform: translateX(-50%);
  padding: 4px 6px;
  border: 1px solid var(--rt-border-field);
  border-radius: var(--rt-radius-sm);
  background: var(--rt-text-primary);
  color: var(--rt-surface-canvas);
  font-family: var(--rt-font-mono);
  font-size: var(--rt-text-tiny);
  font-weight: 500;
  line-height: 1.2;
  white-space: nowrap;
  opacity: 0;
  transition: opacity 120ms ease;
}

.rt-source__anchor:hover .rt-source__anchor-tag,
.rt-source__anchor:focus .rt-source__anchor-tag,
.rt-source__anchor:focus-visible .rt-source__anchor-tag {
  opacity: 1;
}

.rt-source__anchor:focus-visible {
  outline: 2px solid var(--rt-focus);
  outline-offset: 2px;
}

.rt-source__handle {
  pointer-events: auto;
  position: absolute;
  top: 0;
  bottom: 0;
  width: 24px;
  margin-left: -12px;
  padding: 0;
  border: 0;
  background: transparent;
  cursor: ew-resize;
  z-index: 5;
}

.rt-source__handle:focus-visible {
  outline: 2px solid var(--rt-focus);
  outline-offset: 2px;
}

.rt-source__handle-bar {
  position: absolute;
  top: 24%;
  bottom: 24%;
  left: 50%;
  width: 4px;
  border-radius: 2px;
  background: var(--rt-accent-fill);
  transform: translateX(-50%);
  transition:
    width 120ms ease,
    background-color 120ms ease;
}

.rt-source__handle-bar.is-disabled {
  background: var(--rt-text-muted);
}

.rt-source__handle:hover .rt-source__handle-bar,
.rt-source__handle:focus-visible .rt-source__handle-bar {
  width: 6px;
  background: var(--rt-text-primary);
}

.rt-source__handle-label {
  pointer-events: none;
  position: absolute;
  bottom: 4px;
  left: 50%;
  transform: translateX(-50%);
  padding: 3px 6px;
  border: 1px solid var(--rt-border-field);
  border-radius: 3px;
  background: var(--rt-surface-overlay);
  color: var(--rt-text-primary);
  font-family: var(--rt-font-mono);
  font-size: var(--rt-text-tiny);
  line-height: 1.2;
  white-space: nowrap;
  opacity: 0;
  transition: opacity 120ms ease;
}

.rt-source__handle:hover .rt-source__handle-label,
.rt-source__handle:focus-visible .rt-source__handle-label,
.rt-source__handle-label.is-active {
  opacity: 1;
}

.rt-source__playhead {
  pointer-events: none;
  position: absolute;
  top: -7px;
  bottom: -5px;
  width: 2px;
  margin-left: -1px;
  background: var(--rt-accent-fill);
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--rt-accent-fill) 24%, transparent);
  z-index: 6;
}

.rt-source__playhead-cap {
  position: absolute;
  top: 0;
  left: 50%;
  width: 8px;
  height: 8px;
  background: var(--rt-accent-fill);
  transform: translate(-50%, -50%);
}

.rt-source__foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px 16px;
  margin-top: 7px;
  color: var(--rt-text-muted);
  font-size: var(--rt-text-meta);
  line-height: 1.4;
}

.rt-source__selected {
  flex: none;
  color: var(--rt-text-primary);
  font-family: var(--rt-font-mono);
  font-size: var(--rt-text-micro);
  font-variant-numeric: tabular-nums;
  font-weight: 550;
}

@media (max-width: 639px) {
  .rt-source {
    padding: 10px 16px 10px 12px;
    border-left-width: 4px;
  }

  .rt-source__timeline {
    align-items: stretch;
    flex-direction: column;
    gap: 8px;
  }

  .rt-source__clock {
    flex-direction: row;
    align-items: baseline;
    gap: 8px;
  }

  .rt-source__tool {
    flex: 0 1 auto;
  }
}
</style>

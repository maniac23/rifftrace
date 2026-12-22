<script setup lang="ts">
import { AudioLines, PanelRight, PanelRightClose, Pin } from 'lucide-vue-next'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { PracticeProject } from '~/lib/practice-schemas'
import {
  formatStudioSelection,
  formatStudioSourceClock,
  formatStudioTime,
  type StudioSelection,
} from '~/lib/studio-timeline'
import { observeThemeChange, readCssToken } from '~/lib/theme'

const props = defineProps<{
  project: PracticeProject
  selection: StudioSelection
  isInspectorOpen: boolean
  waveformPeaks?: readonly number[]
}>()

const emit = defineEmits<{
  seek: [sourceSeconds: number]
  'toggle-inspector': []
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

const waveHost = ref<HTMLElement | null>(null)
const waveCanvas = ref<HTMLCanvasElement | null>(null)
const inspectorToggle = ref<{ $el: HTMLButtonElement } | null>(null)
const waveformError = ref('')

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
  const anchors =
    props.project.alignment.anchors.length > 0
      ? props.project.alignment.anchors
      : [{ scoreBeat: { numerator: 0, denominator: 1 }, sourceSeconds: 0, id: null }]
  return anchors.map((anchor, index) => ({
    key: anchor.id ?? `anchor-${index}`,
    leftPercent: Math.min(MAX_PERCENT, Math.max(0, (anchor.sourceSeconds / duration.value) * MAX_PERCENT)),
  }))
})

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
  () => props.project.id,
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
        <span
          class="inline-flex items-center gap-1.5 rounded-[var(--rt-radius-pill)] border border-border-subtle bg-surface-sunken px-2 py-1 text-[11px] text-text-secondary"
          data-testid="studio-sync-marker"
        >
          <Icon :icon="Pin" :size="16" class="text-text-muted" />
          <span class="rt-numeric">
            Sync Map r{{ project.alignment.anchorRevision }} ·
            {{ anchorSummary }}
          </span>
        </span>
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
      <div
        class="relative h-14 w-full cursor-pointer overflow-hidden rounded-[var(--rt-radius-md)] border border-border-subtle bg-surface-sunken focus-visible:border-accent"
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

        <span
          class="pointer-events-none absolute inset-y-1.5 left-0.5 w-1 rounded-[var(--rt-radius-pill)] border border-border-default bg-surface-raised"
          aria-hidden="true"
          data-testid="studio-loop-handle-start"
        />
        <span
          class="pointer-events-none absolute inset-y-1.5 right-0.5 w-1 rounded-[var(--rt-radius-pill)] border border-border-default bg-surface-raised"
          aria-hidden="true"
          data-testid="studio-loop-handle-end"
        />

        <div class="pointer-events-none absolute inset-x-1 inset-y-0" aria-hidden="true">
          <span
            v-for="marker in anchorMarkers"
            :key="marker.key"
            class="absolute inset-y-0 w-0 border-l border-dashed border-text-muted"
            :style="{ left: `${marker.leftPercent}%` }"
            data-testid="studio-sync-anchor-marker"
          />
          <span
            class="absolute inset-y-0.5 w-0.5 -translate-x-1/2 rounded-[var(--rt-radius-pill)] bg-accent"
            :style="{ left: `${playheadPercent}%` }"
            data-testid="studio-waveform-playhead"
          />
        </div>
      </div>

      <div class="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-text-muted">
        <p>
          Click the waveform or use Left/Right to seek the shared selection.
          <span class="sr-only">Loop Region handles are placeholders in this workspace.</span>
        </p>
        <p v-if="waveformError" class="text-flag-out-text" role="status">
          {{ waveformError }}
        </p>
        <p v-else class="rt-numeric">Selected beat: {{ formatStudioSelection(selection) }}</p>
      </div>
    </div>
  </section>
</template>

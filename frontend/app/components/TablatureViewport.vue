<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  LoaderCircle,
  MousePointerClick,
  OctagonAlert,
  RefreshCw,
  ScrollText,
} from 'lucide-vue-next'
import { findNoteForAlphaTabNote, projectToAlphaTex } from '~/lib/alphatex'
import { formatMeasureCountLabel } from '~/lib/notes'
import type { Project } from '~/lib/schemas'
import { useStudioStore } from '~/stores/studio'

const props = withDefaults(
  defineProps<{
    project: Project
    selectedNoteId?: string | null
  }>(),
  { selectedNoteId: null },
)

const emit = defineEmits<{ 'select-note': [noteId: string] }>()

const store = useStudioStore()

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

interface BeatGeometry {
  beat: number
  rect: AlphaTabRect
}

interface NoteGeometry extends BeatGeometry {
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

const ALPHATAB_TICKS_PER_QUARTER = 960
const ALPHATAB_STRING_NUMBER_SUM = 7
const RESIZE_DEBOUNCE_MS = 160
const TEX_DEBOUNCE_MS = 70
const NOTE_SELECTION_PADDING = 4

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
const voiceCount = computed(() => texResult.value.voiceCount)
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

let api: AlphaTabApiInstance | null = null
let isDisposed = false
let initSequence = 0
let latestTex = texResult.value.tex
let pendingPlaybackTime: number | null = null
let applyTimer: ReturnType<typeof setTimeout> | null = null
let resizeTimer: ReturnType<typeof setTimeout> | null = null
let resizeObserver: ResizeObserver | null = null
let lastHostWidth = 0

function readToken(name: string): string {
  if (typeof document === 'undefined') return ''
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim()
}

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
    const value = readToken(token)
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
      stretchForce: 0.86,
      resources: scoreResources(),
    },
    player: {
      playerMode: alphaTab.PlayerMode.Disabled,
      enableCursor: true,
      enableUserInteraction: false,
      scrollMode: alphaTab.ScrollMode.Off,
    },
  }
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
  pendingPlaybackTime = null
  try {
    const endTime = api.endTime
    if (Number.isFinite(endTime) && savedTime < endTime) {
      api.timePosition = savedTime
    }
  } catch {
    // Restoring a position racing with a fresh render is non-fatal.
  }
}

function expandRect(rect: AlphaTabRect): SelectionRect {
  return {
    left: rect.x - NOTE_SELECTION_PADDING,
    top: rect.y - NOTE_SELECTION_PADDING,
    width: Math.max(rect.w, 14) + NOTE_SELECTION_PADDING * 2,
    height: Math.max(rect.h, 18) + NOTE_SELECTION_PADDING * 2,
  }
}

function updateAnnotations(): void {
  if (!api || isLoading.value || isRendering.value || renderError.value) {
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
  const beats: BeatGeometry[] = []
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
          const ticks = beatBounds.beat?.absolutePlaybackStart
          if (!rect) continue
          planeWidth = Math.max(planeWidth, rect.x + rect.w)
          planeHeight = Math.max(planeHeight, rect.y + rect.h)
          if (ticks == null) continue
          const beat = ticks / ALPHATAB_TICKS_PER_QUARTER
          beats.push({ beat, rect })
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
  if (selected?.position) {
    const modelString = ALPHATAB_STRING_NUMBER_SUM - selected.position.string
    const targetBeat = Math.round(selected.startBeat * 4) / 4
    const match =
      notes.find(
        (candidate) =>
          candidate.string === modelString &&
          candidate.fret === selected.position!.fret &&
          Math.abs(candidate.beat - targetBeat) < 0.01,
      ) ??
      notes.find(
        (candidate) =>
          candidate.string === modelString &&
          candidate.fret === selected.position!.fret &&
          Math.abs(candidate.beat - targetBeat) <= 0.26,
      )
    if (match) {
      selectedRect = expandRect(match.rect)
    } else {
      let nearest: BeatGeometry | null = null
      let nearestDistance = Number.POSITIVE_INFINITY
      for (const candidate of beats) {
        const distance = Math.abs(candidate.beat - targetBeat)
        if (distance < nearestDistance) {
          nearest = candidate
          nearestDistance = distance
        }
      }
      if (nearest && nearestDistance <= 0.5) {
        selectedRect = expandRect(nearest.rect)
      }
    }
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
  isLoading.value = false
  isRendering.value = false
  annotations.value = EMPTY_ANNOTATIONS
}

function applyTex(): void {
  if (!api) return
  const savedTime = capturePlaybackTime()
  if (savedTime !== null) pendingPlaybackTime = savedTime
  renderError.value = null
  try {
    api.tex(latestTex)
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
  if (!api) return
  try {
    api.destroy()
  } catch {
    // Teardown of an already-failed renderer is harmless.
  }
  api = null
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
  latestTex = texResult.value.tex

  try {
    const alphaTab = await import('@coderline/alphatab')
    if (isDisposed || sequence !== initSequence || !host.value) return
    const instance = new alphaTab.AlphaTabApi(host.value, buildSettings(alphaTab))
    api = instance
    instance.renderStarted.on(() => {
      isRendering.value = true
    })
    instance.renderFinished.on(() => {
      isRendering.value = false
      isLoading.value = false
      renderError.value = null
      updateAnnotations()
    })
    instance.scoreLoaded.on(() => {
      restorePlaybackTime()
    })
    instance.error.on((error) => {
      setRenderError(error)
    })
    instance.noteMouseDown.on((note) => {
      if (isLoading.value || isRendering.value || renderError.value) return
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
  (nextTex) => {
    latestTex = nextTex
    scheduleTex()
  },
)

watch(
  () => props.selectedNoteId,
  () => {
    if (isShowingAnnotations.value) updateAnnotations()
  },
)

// Theme switches change CSS variable values, so rebuild the renderer with fresh resources.
watch(
  () => store.theme,
  () => {
    void initApi()
  },
)

onMounted(() => {
  void initApi()
  if (host.value && typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(onHostResize)
    resizeObserver.observe(host.value)
  }
})

onBeforeUnmount(() => {
  isDisposed = true
  resizeObserver?.disconnect()
  resizeObserver = null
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
          {{ formatMeasureCountLabel(measureCount) }} · {{ voiceCount }}
          {{ voiceCount === 1 ? 'voice' : 'voices' }}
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

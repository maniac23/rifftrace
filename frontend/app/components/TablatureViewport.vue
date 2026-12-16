<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  LoaderCircle,
  MousePointerClick,
  OctagonAlert,
  RefreshCw,
  ScrollText,
  TriangleAlert,
} from 'lucide-vue-next'
import { useStudioStore } from '~/stores/studio'
import { projectToAlphaTex } from '~/lib/alphatex'
import { FLAG_META, type FlagType } from '~/types/project'
import { midiToNoteName } from '~/lib/music'
import { FLAG_ICONS } from '~/lib/flags'

interface AlphaTabBeatLike {
  absolutePlaybackStart: number
  notes?: Array<{ string: number; fret: number }>
}

interface AlphaTabRect {
  x: number
  y: number
  w: number
  h: number
}

interface AlphaTabBeatBoundsLike {
  visualBounds: AlphaTabRect
  onNotesX?: number
  notes?: Array<{ note: unknown }> | null
  beat?: { absolutePlaybackStart: number }
}

interface AlphaTabLookupLike {
  staffSystems?: Array<{
    visualBounds: AlphaTabRect
    bars?: Array<{
      bars?: Array<{
        beats?: AlphaTabBeatBoundsLike[]
      }>
    }>
  }>
}

interface BeatGeometry {
  beat: number
  x: number
  y: number
  w: number
  h: number
  cursorX: number
  systemY: number
  systemH: number
  hasNotes: boolean
}

interface HighlightRect {
  left: number
  top: number
  width: number
  height: number
}

interface ScoreFlagMarker extends HighlightRect {
  id: string
  noteId: string
  flag: FlagType
  label: string
}

interface AnnotationLayout {
  planeWidth: number
  planeHeight: number
  scrollLeft: number
  scrollTop: number
  cursorLine: { left: number; top: number; height: number } | null
  selectedRect: HighlightRect | null
  flagMarkers: ScoreFlagMarker[]
}

const EMPTY_ANNOTATIONS: AnnotationLayout = {
  planeWidth: 0,
  planeHeight: 0,
  scrollLeft: 0,
  scrollTop: 0,
  cursorLine: null,
  selectedRect: null,
  flagMarkers: [],
}

const store = useStudioStore()
const host = ref<HTMLDivElement | null>(null)
const loading = ref(true)
const rendering = ref(false)
const renderError = ref<string | null>(null)
const annotations = ref<AnnotationLayout>(EMPTY_ANNOTATIONS)

const texResult = computed(() => {
  const project = store.activeProject
  return project ? projectToAlphaTex(project) : null
})
const omitted = computed(() => texResult.value?.omittedNotes ?? [])
const omittedNotice = computed(() => {
  const count = omitted.value.length
  if (count === 1) {
    return {
      heading: '1 note cannot be shown in the tablature.',
      body: 'It has no playable string and fret in this tuning. It is still kept in the note list and Inspector.',
    }
  }
  return {
    heading: `${count} notes cannot be shown in the tablature.`,
    body: 'They have no playable string and fret in this tuning. They are still kept in the note list and Inspector.',
  }
})
const measureCount = computed(() => texResult.value?.measureCount ?? 0)
const voiceCount = computed(() => texResult.value?.voiceCount ?? 0)
const showAnnotations = computed(() => !loading.value && !rendering.value && !renderError.value)

type AlphaTabModule = typeof import('@coderline/alphatab')
type AlphaTabApiInstance = InstanceType<AlphaTabModule['AlphaTabApi']>

let api: AlphaTabApiInstance | null = null
let disposed = false
let latestTex = texResult.value?.tex ?? ''
let applyTimer: ReturnType<typeof setTimeout> | null = null
let resizeTimer: ReturnType<typeof setTimeout> | null = null
let resizeObserver: ResizeObserver | null = null
let lastHostWidth = 0
let boundViewport: HTMLElement | null = null

function readToken(name: string, fallback: string) {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  return value || fallback
}

function scoreResources() {
  const ink = readToken('--rt-score-ink', '#EDE8DF')
  const inkMuted = readToken('--rt-score-ink-muted', '#A39A8B')
  const line = readToken('--rt-score-line', '#6F675B')
  const cursor = readToken('--rt-score-cursor', '#2FA39A')
  const surface = readToken('--rt-score-surface', '#191714')
  return {
    staffLineColor: line,
    barSeparatorColor: line,
    barNumberColor: inkMuted,
    mainGlyphColor: ink,
    secondaryGlyphColor: inkMuted,
    scoreInfoColor: ink,
    scoreTitleColor: ink,
    scoreSubTitleColor: inkMuted,
    scoreArtistColor: inkMuted,
    scoreAlbumColor: inkMuted,
    scoreWordsColor: inkMuted,
    scoreMusicColor: ink,
    scoreCopyrightColor: inkMuted,
    backgroundColor: surface,
  }
}

function buildSettings(alphaTab: AlphaTabModule) {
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

function clearApplyTimer() {
  if (applyTimer) {
    clearTimeout(applyTimer)
    applyTimer = null
  }
}

function getViewport(): HTMLElement | null {
  return host.value?.querySelector<HTMLElement>('.at-viewport') ?? null
}

function onViewportScroll() {
  updateAnnotations()
}

function bindViewport() {
  const viewport = getViewport()
  if (boundViewport === viewport) return
  boundViewport?.removeEventListener('scroll', onViewportScroll)
  boundViewport = viewport
  boundViewport?.addEventListener('scroll', onViewportScroll, { passive: true })
}

function unbindViewport() {
  boundViewport?.removeEventListener('scroll', onViewportScroll)
  boundViewport = null
}

function collectBeats(): BeatGeometry[] {
  const lookup = api?.boundsLookup as unknown as AlphaTabLookupLike | null
  if (!lookup?.staffSystems) return []
  const result: BeatGeometry[] = []
  for (const system of lookup.staffSystems) {
    const systemRect = system.visualBounds
    if (!systemRect) continue
    for (const master of system.bars ?? []) {
      for (const bar of master.bars ?? []) {
        for (const beatBounds of bar.beats ?? []) {
          const rect = beatBounds.visualBounds
          const ticks = beatBounds.beat?.absolutePlaybackStart
          if (!rect || ticks == null) continue
          result.push({
            beat: ticks / 960,
            x: rect.x,
            y: rect.y,
            w: rect.w,
            h: rect.h,
            cursorX: beatBounds.onNotesX ?? rect.x + rect.w / 2,
            systemY: systemRect.y,
            systemH: systemRect.h,
            hasNotes: Boolean(beatBounds.notes && beatBounds.notes.length > 0),
          })
        }
      }
    }
  }
  return result.sort((a, b) => a.beat - b.beat)
}

function nearestBeat(beats: BeatGeometry[], targetBeat: number): BeatGeometry | null {
  let best: BeatGeometry | null = null
  let bestDistance = Number.POSITIVE_INFINITY
  for (const candidate of beats) {
    if (!candidate.hasNotes) continue
    const distance = Math.abs(candidate.beat - targetBeat)
    if (distance < bestDistance) {
      best = candidate
      bestDistance = distance
    }
  }
  if (best && bestDistance <= 0.5) return best
  // Fallback for renderers that do not emit note bounds.
  for (const candidate of beats) {
    const distance = Math.abs(candidate.beat - targetBeat)
    if (distance < bestDistance) {
      best = candidate
      bestDistance = distance
    }
  }
  return best && bestDistance <= 0.5 ? best : null
}

function flagTone(flag: FlagType): string {
  if (flag === 'out-of-range') return 'text-flag-out-base'
  if (flag === 'string-overlap') return 'text-flag-overlap-base'
  return 'text-flag-low-base'
}

function flagTextTone(flag: FlagType): string {
  if (flag === 'out-of-range') return 'text-flag-out-text'
  if (flag === 'string-overlap') return 'text-flag-overlap-text'
  return 'text-flag-low-text'
}

function updateAnnotations() {
  if (!api || loading.value || rendering.value || renderError.value) {
    annotations.value = EMPTY_ANNOTATIONS
    return
  }
  const lookup = api.boundsLookup as unknown as AlphaTabLookupLike | null
  if (!lookup?.staffSystems || lookup.staffSystems.length === 0) {
    annotations.value = EMPTY_ANNOTATIONS
    return
  }
  const beats = collectBeats()
  if (beats.length === 0) {
    annotations.value = EMPTY_ANNOTATIONS
    return
  }
  let planeWidth = 0
  let planeHeight = 0
  for (const system of lookup.staffSystems) {
    const rect = system.visualBounds
    if (!rect) continue
    planeWidth = Math.max(planeWidth, rect.x + rect.w)
    planeHeight = Math.max(planeHeight, rect.y + rect.h)
  }
  for (const beat of beats) {
    planeWidth = Math.max(planeWidth, beat.x + beat.w)
    planeHeight = Math.max(planeHeight, beat.y + beat.h)
  }

  const viewport = getViewport()
  const currentBeat = store.currentBeat
  let before: BeatGeometry | null = null
  let after: BeatGeometry | null = null
  for (const beat of beats) {
    if (beat.beat <= currentBeat + 0.0001) before = beat
    else if (!after) after = beat
  }
  before ??= beats[0] ?? null
  after ??= before
  let cursorLine: AnnotationLayout['cursorLine'] = null
  if (before) {
    let cursorX = before.cursorX
    if (after && after !== before && after.systemY === before.systemY && after.beat > before.beat) {
      const progress = Math.min(
        1,
        Math.max(0, (currentBeat - before.beat) / (after.beat - before.beat)),
      )
      cursorX = before.cursorX + (after.cursorX - before.cursorX) * progress
    } else if (after === before && currentBeat > before.beat) {
      cursorX = before.cursorX
    }
    cursorLine = {
      left: cursorX,
      top: before.systemY,
      height: Math.max(before.systemH, before.h),
    }
  }

  let selectedRect: AnnotationLayout['selectedRect'] = null
  const selected = store.selectedNote
  if (selected?.position) {
    const geometry = nearestBeat(beats, selected.startBeat)
    if (geometry) {
      selectedRect = {
        left: geometry.x - 4,
        top: geometry.y - 4,
        width: Math.max(geometry.w, 14) + 8,
        height: Math.max(geometry.h, 18) + 8,
      }
    }
  }

  const flagMarkers: ScoreFlagMarker[] = []
  const occupied = new Set<string>()
  for (const note of store.flaggedNotes) {
    if (!note.position) continue
    const flag = note.flags[0]
    if (!flag) continue
    const geometry = nearestBeat(beats, note.startBeat)
    if (!geometry) continue
    const markerKey = geometry.beat.toFixed(2)
    if (occupied.has(markerKey)) continue
    occupied.add(markerKey)
    flagMarkers.push({
      id: `score-flag-${note.id}`,
      noteId: note.id,
      flag,
      label: `${FLAG_META[flag].label} · ${midiToNoteName(note.pitch)} · beat ${note.startBeat}`,
      left: geometry.x + Math.max(0, geometry.w) / 2,
      top: geometry.y + Math.max(geometry.h, 16) + 2,
      width: 24,
      height: 24,
    })
  }

  annotations.value = {
    planeWidth,
    planeHeight,
    scrollLeft: viewport?.scrollLeft ?? 0,
    scrollTop: viewport?.scrollTop ?? 0,
    cursorLine,
    selectedRect,
    flagMarkers,
  }
}

function syncCursor() {
  if (!api) return
  try {
    api.timePosition = Math.max(0, Math.round(store.playheadSeconds * 1000))
  } catch {
    // A cursor update racing with a re-render is harmless.
  }
  updateAnnotations()
}

function setRenderError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error || 'Unknown alphaTab error')
  renderError.value = message || 'alphaTab could not render this score.'
  loading.value = false
  rendering.value = false
  annotations.value = EMPTY_ANNOTATIONS
}

function applyTex() {
  if (!api) return
  renderError.value = null
  try {
    api.tex(latestTex)
  } catch (error) {
    setRenderError(error)
  }
}

function scheduleTex() {
  if (!api) return
  clearApplyTimer()
  rendering.value = true
  applyTimer = setTimeout(() => {
    applyTimer = null
    applyTex()
  }, 70)
}

function onBeatMouseDown(beat: AlphaTabBeatLike) {
  const project = store.activeProject
  if (!project) return
  const beatBeats = beat.absolutePlaybackStart / 960
  const active = new Set((beat.notes ?? []).map((note) => `${note.string}:${note.fret}`))
  const candidates = project.notes
    .filter((note) => note.position && active.has(`${note.position.string}:${note.position.fret}`))
    .sort(
      (a, b) =>
        Math.abs(a.startBeat - beatBeats) - Math.abs(b.startBeat - beatBeats) ||
        b.pitch - a.pitch,
    )
  const match = candidates.find((note) => Math.abs(note.startBeat - beatBeats) < 0.08)
  if (match) store.selectNote(match.id, { seek: true })
  else store.seekToBeat(beatBeats)
}

function onScoreFlagClick(noteId: string) {
  store.selectNote(noteId, { seek: true })
}

function teardownApi() {
  clearApplyTimer()
  unbindViewport()
  annotations.value = EMPTY_ANNOTATIONS
  if (!api) return
  try {
    api.destroy()
  } catch {
    // Ignore teardown failures from an already-failed renderer.
  }
  api = null
}

function onHostResize() {
  const width = Math.round(host.value?.clientWidth ?? 0)
  if (!width || width === lastHostWidth) return
  if (resizeTimer) clearTimeout(resizeTimer)
  const nextWidth = width
  resizeTimer = setTimeout(() => {
    resizeTimer = null
    if (disposed || Math.round(host.value?.clientWidth ?? 0) !== nextWidth) return
    void initApi()
  }, 180)
}

async function initApi() {
  if (!host.value || disposed) return
  lastHostWidth = Math.round(host.value.clientWidth)
  teardownApi()
  loading.value = true
  rendering.value = false
  renderError.value = null
  host.value.replaceChildren()
  latestTex = texResult.value?.tex ?? ''

  try {
    const alphaTab = await import('@coderline/alphatab')
    if (disposed || !host.value) return
    const instance = new alphaTab.AlphaTabApi(host.value, buildSettings(alphaTab) as never)
    api = instance
    instance.renderStarted.on(() => {
      rendering.value = true
    })
    instance.renderFinished.on(() => {
      rendering.value = false
      loading.value = false
      renderError.value = null
      bindViewport()
      syncCursor()
    })
    instance.error.on((error) => {
      setRenderError(error)
    })
    instance.beatMouseDown.on(onBeatMouseDown)
    applyTex()
  } catch (error) {
    console.error('[RiffTrace prototype] alphaTab failed to initialize', error)
    setRenderError(error)
  }
}

watch(
  () => texResult.value?.tex,
  (tex) => {
    latestTex = tex ?? ''
    scheduleTex()
  },
)

// Theme changes recolor the notation glyphs; re-creating the renderer guarantees
// alphaTab reads the updated CSS variables on the next frame.
watch(
  () => store.theme,
  async () => {
    if (!api || !host.value) return
    await initApi()
  },
)

watch(
  () => store.flaggedNotes.map((note) => `${note.id}:${note.flags.join(',')}`).join('|'),
  () => {
    if (!rendering.value && !loading.value) updateAnnotations()
  },
)

watch(
  () => [store.playheadSeconds, store.selectedNoteId, store.scenario] as const,
  () => {
    if (!rendering.value && !loading.value) syncCursor()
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
  disposed = true
  resizeObserver?.disconnect()
  resizeObserver = null
  if (resizeTimer) clearTimeout(resizeTimer)
  resizeTimer = null
  teardownApi()
})
</script>

<template>
  <section
    class="overflow-hidden rounded-[var(--rt-radius-lg)] border border-border-subtle bg-surface-default shadow-[var(--rt-shadow-panel)]"
    aria-label="Tablature score"
  >
    <header
      class="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle bg-surface-raised px-3 py-2"
    >
      <div class="flex min-w-0 items-center gap-2">
        <span
          class="flex h-6 w-6 shrink-0 items-center justify-center rounded-[var(--rt-radius-sm)] border border-border-subtle bg-surface-sunken text-score-cursor"
          aria-hidden="true"
        >
          <ScrollText :size="13" :stroke-width="2" />
        </span>
        <h2 class="truncate text-[11px] font-semibold uppercase tracking-[0.12em] text-text-secondary">
          Tablature
        </h2>
        <span class="hidden truncate text-[11px] text-text-muted sm:inline">
          {{ measureCount }} bars · {{ voiceCount }} part{{ voiceCount === 1 ? '' : 's' }}
        </span>
      </div>
      <div class="flex shrink-0 items-center gap-2">
        <span
          v-if="rendering && !loading"
          class="inline-flex items-center gap-1 text-[11px] text-text-muted"
        >
          <LoaderCircle :size="12" class="animate-spin" aria-hidden="true" />
          Updating
        </span>
      </div>
    </header>

    <div
      v-if="omitted.length"
      class="flex items-start gap-2 border-b border-flag-out-base/35 bg-flag-out-subtle px-3 py-2 text-helper text-flag-out-text"
      role="status"
    >
      <TriangleAlert :size="14" class="mt-px shrink-0" :stroke-width="2" aria-hidden="true" />
      <p>
        <span class="font-semibold">{{ omittedNotice.heading }}</span>
        {{ omittedNotice.body }}
      </p>
    </div>

    <div class="rt-score-surface relative">
      <div ref="host" class="tab-host min-h-[240px] w-full" />

      <div v-if="showAnnotations" class="rt-score-annotations">
        <div
          class="rt-score-annotation-plane"
          :style="{
            width: `${annotations.planeWidth}px`,
            height: `${annotations.planeHeight}px`,
            transform: `translate(${-annotations.scrollLeft}px, ${-annotations.scrollTop}px)`,
          }"
        >
          <div
            v-if="annotations.cursorLine"
            class="rt-score-cursor-line"
            aria-hidden="true"
            :style="{
              left: `${annotations.cursorLine.left}px`,
              top: `${annotations.cursorLine.top}px`,
              height: `${annotations.cursorLine.height}px`,
            }"
          />
          <div
            v-if="annotations.selectedRect"
            class="rt-score-selection"
            aria-hidden="true"
            :style="{
              left: `${annotations.selectedRect.left}px`,
              top: `${annotations.selectedRect.top}px`,
              width: `${annotations.selectedRect.width}px`,
              height: `${annotations.selectedRect.height}px`,
            }"
          />
          <Tooltip
            v-for="marker in annotations.flagMarkers"
            :key="marker.id"
            :content="marker.label"
          >
            <button
              type="button"
              class="rt-score-flag"
              :class="flagTone(marker.flag)"
              :data-flag="marker.flag"
              :data-active="marker.noteId === store.selectedNoteId ? 'true' : 'false'"
              :style="{
                left: `${marker.left}px`,
                top: `${marker.top}px`,
                height: `${marker.height}px`,
              }"
              :aria-label="`${marker.label}. Select this note.`"
              :aria-pressed="marker.noteId === store.selectedNoteId"
              @click.stop="onScoreFlagClick(marker.noteId)"
            >
              <component
                :is="FLAG_ICONS[marker.flag]"
                :size="12"
                :stroke-width="2.2"
                aria-hidden="true"
              />
              <span class="rt-score-flag__label" :class="flagTextTone(marker.flag)">
                {{ FLAG_META[marker.flag].shortLabel }}
              </span>
            </button>
          </Tooltip>
        </div>
      </div>

      <div
        v-if="loading && !renderError"
        class="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-score-surface"
        role="status"
      >
        <LoaderCircle :size="20" class="animate-spin text-score-cursor" aria-hidden="true" />
        <p class="text-[12px] font-medium text-score-ink">Engraving tablature…</p>
        <p class="text-[11px] text-score-ink-muted">Preparing the tablature score</p>
      </div>

      <div
        v-if="renderError"
        class="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-score-surface px-6 text-center"
        role="alert"
      >
        <span
          class="flex h-9 w-9 items-center justify-center rounded-full border border-flag-out-base/40 bg-flag-out-subtle text-flag-out-text"
        >
          <OctagonAlert :size="18" :stroke-width="2" aria-hidden="true" />
        </span>
        <div class="space-y-1">
          <p class="text-[13px] font-semibold text-score-ink">
            The tablature could not be rendered
          </p>
          <p class="max-w-md text-helper text-score-ink-muted">
            {{ renderError }}
          </p>
        </div>
        <button
          type="button"
          class="inline-flex h-8 items-center gap-1.5 rounded-[var(--rt-radius-md)] border border-border-strong bg-surface-raised px-3 text-[12px] font-medium text-text-primary transition-colors hover:bg-surface-overlay focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
          @click="initApi"
        >
          <RefreshCw :size="13" aria-hidden="true" />
          Try again
        </button>
      </div>
    </div>

    <footer
      class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-border-subtle bg-surface-default px-3 py-2 text-helper text-text-muted"
    >
      <span class="inline-flex items-center gap-1.5">
        <MousePointerClick :size="12" aria-hidden="true" />
        Click a beat or flag to select a note and move the playhead
      </span>
      <span v-if="store.flags.total > 0" class="rt-numeric hidden sm:inline">
        J / K next and previous flagged note
      </span>
    </footer>
  </section>
</template>

<style scoped>
.tab-host :deep(.at-viewport) {
  height: auto !important;
  min-height: 240px;
  overflow: visible;
}

.tab-host :deep(.at-surface) {
  background: transparent !important;
}
</style>

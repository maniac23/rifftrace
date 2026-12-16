<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { LoaderCircle, MousePointerClick, OctagonAlert, RefreshCw, ScrollText, TriangleAlert } from 'lucide-vue-next'
import { useStudioStore } from '~/stores/studio'
import { projectToAlphaTex } from '~/lib/alphatex'

interface AlphaTabBeatLike {
  absolutePlaybackStart: number
  notes?: Array<{ string: number; fret: number }>
}

const store = useStudioStore()
const host = ref<HTMLDivElement | null>(null)
const loading = ref(true)
const rendering = ref(false)
const renderError = ref<string | null>(null)

const texResult = computed(() => {
  const project = store.activeProject
  return project ? projectToAlphaTex(project) : null
})
const omitted = computed(() => texResult.value?.omittedNotes ?? [])
const measureCount = computed(() => texResult.value?.measureCount ?? 0)
const voiceCount = computed(() => texResult.value?.voiceCount ?? 0)

type AlphaTabModule = typeof import('@coderline/alphatab')
type AlphaTabApiInstance = InstanceType<AlphaTabModule['AlphaTabApi']>

let api: AlphaTabApiInstance | null = null
let disposed = false
let latestTex = texResult.value?.tex ?? ''
let applyTimer: ReturnType<typeof setTimeout> | null = null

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
    scoreInfoColor: inkMuted,
    scoreTitleColor: ink,
    scoreSubTitleColor: inkMuted,
    scoreArtistColor: inkMuted,
    scoreAlbumColor: inkMuted,
    scoreWordsColor: inkMuted,
    scoreMusicColor: ink,
    scoreCopyrightColor: inkMuted,
    // AlphaTab paints the canvas background from the surface tokens via CSS;
    // an opaque background here would hide the themed surface.
    backgroundColor: surface,
  }
}

function buildSettings(alphaTab: AlphaTabModule) {
  return {
    core: {
      fontDirectory: '/font/',
      useWorkers: false,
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

function syncCursor() {
  if (!api) return
  try {
    api.timePosition = Math.max(0, Math.round(store.playheadSeconds * 1000))
  } catch {
    // A cursor update racing with a re-render is harmless.
  }
}

function setRenderError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error || 'Unknown alphaTab error')
  renderError.value = message || 'alphaTab could not render this score.'
  loading.value = false
  rendering.value = false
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

function teardownApi() {
  clearApplyTimer()
  if (!api) return
  try {
    api.destroy()
  } catch {
    // Ignore teardown failures from an already-failed renderer.
  }
  api = null
}

async function initApi() {
  if (!host.value || disposed) return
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
  () => store.playheadSeconds,
  () => {
    if (!rendering.value && !loading.value) syncCursor()
  },
)

onMounted(() => {
  void initApi()
})

onBeforeUnmount(() => {
  disposed = true
  teardownApi()
})
</script>

<template>
  <section
    class="overflow-hidden rounded-[var(--rt-radius-lg)] border border-border-subtle bg-surface-default shadow-[var(--rt-shadow-panel)]"
    aria-label="Score surface"
  >
    <header
      class="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle bg-surface-raised px-3 py-2"
    >
      <div class="flex min-w-0 items-center gap-2">
        <span
          class="flex h-6 w-6 shrink-0 items-center justify-center rounded-[var(--rt-radius-sm)] border border-border-subtle bg-surface-sunken text-score-cursor"
        >
          <ScrollText :size="13" :stroke-width="2" />
        </span>
        <h2
          class="truncate text-[11px] font-semibold uppercase tracking-[0.12em] text-text-secondary"
        >
          Score Surface
        </h2>
        <span class="hidden truncate text-[11px] text-text-muted sm:inline">
          Tablature · {{ measureCount }} bars · {{ voiceCount }} voice{{ voiceCount === 1 ? '' : 's' }}
        </span>
      </div>
      <div class="flex shrink-0 items-center gap-2">
        <span
          v-if="rendering && !loading"
          class="inline-flex items-center gap-1 text-[10.5px] text-text-muted"
        >
          <LoaderCircle :size="11" class="animate-spin" />
          Updating
        </span>
        <span
          class="rounded-[var(--rt-radius-xs)] border border-border-subtle bg-surface-sunken px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-[0.1em] text-text-muted"
        >
          alphaTex
        </span>
      </div>
    </header>

    <div
      v-if="omitted.length"
      class="flex items-start gap-2 border-b border-flag-out-base/35 bg-flag-out-subtle px-3 py-2 text-[11.5px] text-flag-out-text"
      role="status"
    >
      <TriangleAlert :size="14" class="mt-px shrink-0" :stroke-width="2" />
      <p class="leading-snug">
        <span class="font-semibold">
          {{ omitted.length }} unplayable note{{ omitted.length === 1 ? '' : 's' }} omitted from
          the tablature.
        </span>
        Out-of-range notes have no fret position to engrave. They remain in the Transcription and
        are listed in the Inspector.
      </p>
    </div>

    <div class="rt-score-surface relative">
      <div ref="host" class="tab-host h-[320px] w-full overflow-hidden" />

      <div
        v-if="loading && !renderError"
        class="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-score-surface"
        role="status"
      >
        <LoaderCircle :size="20" class="animate-spin text-score-cursor" />
        <p class="text-[12px] font-medium text-score-ink">Engraving tablature…</p>
        <p class="text-[11px] text-score-ink-muted">alphaTab is laying out the Score Surface</p>
      </div>

      <div
        v-if="renderError"
        class="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-score-surface px-6 text-center"
        role="alert"
      >
        <span
          class="flex h-9 w-9 items-center justify-center rounded-full border border-flag-out-base/40 bg-flag-out-subtle text-flag-out-text"
        >
          <OctagonAlert :size="18" :stroke-width="2" />
        </span>
        <div class="space-y-1">
          <p class="text-[13px] font-semibold text-score-ink">
            The tablature could not be rendered
          </p>
          <p class="max-w-md text-[11.5px] leading-relaxed text-score-ink-muted">
            {{ renderError }}
          </p>
        </div>
        <button
          type="button"
          class="inline-flex h-8 items-center gap-1.5 rounded-[var(--rt-radius-md)] border border-border-strong bg-surface-raised px-3 text-[12px] font-medium text-text-primary transition-colors hover:bg-surface-overlay"
          @click="initApi"
        >
          <RefreshCw :size="13" />
          Retry render
        </button>
      </div>
    </div>

    <footer
      class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-border-subtle bg-surface-default px-3 py-1.5 text-[10.5px] text-text-muted"
    >
      <span class="inline-flex items-center gap-1.5">
        <MousePointerClick :size="12" />
        Click a beat to select its note and move the playhead
      </span>
      <span class="rt-numeric hidden sm:inline">
        {{ voiceCount }} voice{{ voiceCount === 1 ? '' : 's' }} · {{ measureCount }} bars
      </span>
    </footer>
  </section>
</template>

<style scoped>
.tab-host :deep(.at-viewport) {
  height: 100%;
  overflow: auto;
}

.tab-host :deep(.at-surface) {
  background: transparent !important;
}
</style>

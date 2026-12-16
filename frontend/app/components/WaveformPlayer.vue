<script setup lang="ts">
import { computed, ref } from 'vue'
import { AudioWaveform, Flag, MousePointerClick } from 'lucide-vue-next'
import { useStudioStore } from '~/stores/studio'
import { generateWaveform } from '~/data/mock'
import { beatsToSeconds, clamp, formatClock } from '~/lib/music'
import { FLAG_META, type FlagType, type Note } from '~/types/project'

const store = useStudioStore()
const tapArea = ref<HTMLDivElement | null>(null)

const BAR_COUNT = 176
const waveform = computed(() => {
  const seed = store.activeProject?.waveformSeed ?? 1
  return generateWaveform(seed, BAR_COUNT).map((value) => Math.max(0.06, value))
})

const progressPercent = computed(() => {
  const total = store.totalBeats
  return total > 0 ? clamp((store.currentBeat / total) * 100, 0, 100) : 0
})

const durationSeconds = computed(() => {
  const project = store.activeProject
  if (!project) return 0
  return beatsToSeconds(store.totalBeats, project.tempo)
})

const flagOrder: FlagType[] = ['out-of-range', 'string-overlap', 'low-confidence']
const markerOffsets = [-17, -6, 5, 16]

const markers = computed(() => {
  const total = store.totalBeats || 1
  return store.flaggedNotes.slice(0, 10).map((note, index) => {
    const flag = flagOrder.find((type) => note.flags.includes(type)) ?? note.flags[0] ?? 'low-confidence'
    return {
      id: note.id,
      left: clamp((note.startBeat / total) * 100, 0, 100),
      flag,
      meta: FLAG_META[flag],
      note,
      offset: markerOffsets[index % markerOffsets.length],
      vertical: 14 + (index % 2) * 18,
    }
  })
})

function barClass(value: number, index: number): string {
  const before = index / BAR_COUNT <= progressPercent.value / 100
  return before ? 'opacity-90' : 'opacity-45'
}

function markerTone(flag: FlagType): string {
  if (flag === 'out-of-range') return 'text-flag-out-base'
  if (flag === 'string-overlap') return 'text-flag-overlap-base'
  return 'text-flag-low-base'
}

function onMarkerClick(note: Note) {
  store.selectNote(note.id, { seek: true })
}

function seekFromPointer(event: PointerEvent) {
  const element = tapArea.value
  if (!element) return
  const rect = element.getBoundingClientRect()
  if (rect.width <= 0) return
  const ratio = clamp((event.clientX - rect.left) / rect.width, 0, 1)
  store.seekToBeat(ratio * store.totalBeats)
}
</script>

<template>
  <section
    class="overflow-hidden rounded-[var(--rt-radius-lg)] border border-border-subtle bg-score-surface shadow-[var(--rt-shadow-panel)]"
    aria-label="Waveform player"
  >
    <header class="flex h-8 items-center justify-between gap-3 px-3">
      <div class="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-score-ink">
        <AudioWaveform :size="14" class="text-score-cursor" :stroke-width="2" />
        Source Audio
      </div>
      <div class="flex items-center gap-2 text-[10.5px] text-score-ink-muted">
        <span class="hidden sm:inline">Mock waveform</span>
        <span class="rounded-[var(--rt-radius-xs)] border border-score-line/40 px-1.5 py-0.5 text-[9.5px] uppercase tracking-[0.1em]">
          Simulated
        </span>
      </div>
    </header>

    <div
      ref="tapArea"
      class="relative h-[112px] cursor-crosshair select-none overflow-hidden border-y border-score-line/25"
      role="slider"
      aria-label="Seek within Source Audio"
      :aria-valuemin="0"
      :aria-valuemax="Math.round(durationSeconds * 1000)"
      :aria-valuenow="Math.round(store.playheadSeconds * 1000)"
      :aria-valuetext="`${formatClock(store.playheadSeconds, true)} of ${formatClock(durationSeconds, true)}`"
      tabindex="0"
      @pointerdown="seekFromPointer"
      @keydown.left.prevent="store.nudgePlayhead(-0.5)"
      @keydown.right.prevent="store.nudgePlayhead(0.5)"
    >
      <div
        v-if="store.loopEnabled"
        class="pointer-events-none absolute inset-y-0 z-[1] border-x border-score-cursor/45 bg-score-cursor/10"
        :style="{
          left: `${store.loopRegion?.startPercent ?? 0}%`,
          width: `${(store.loopRegion?.endPercent ?? 0) - (store.loopRegion?.startPercent ?? 0)}%`,
        }"
      />

      <svg
        class="pointer-events-none absolute inset-0 h-full w-full px-2 py-2"
        :viewBox="`0 0 ${BAR_COUNT} 100`"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <rect
          v-for="(value, index) in waveform"
          :key="index"
          :x="index + 0.18"
          :y="50 - value * 43"
          width="0.64"
          :height="value * 86"
          rx="0.3"
          fill="currentColor"
          class="text-score-line"
          :class="barClass(value, index)"
        />
      </svg>

      <div
        class="pointer-events-none absolute inset-y-0 z-[2] w-px bg-score-cursor"
        :style="{ left: `${progressPercent}%` }"
      >
        <span
          class="absolute -top-px left-1/2 h-2.5 w-2.5 -translate-x-1/2 rotate-45 rounded-[1px] bg-score-cursor"
        />
        <span class="absolute inset-y-0 -left-[3px] w-[7px] bg-score-cursor/15" />
      </div>

      <div class="absolute inset-0 z-[3]">
        <Tooltip
          v-for="marker in markers"
          :key="marker.id"
          :content="`${marker.meta.label} · ${marker.note.pitch} at beat ${marker.note.startBeat}`"
          side="top"
          align="center"
        >
          <button
            type="button"
            class="absolute flex h-5 w-5 -translate-x-1/2 items-center justify-center rounded-full border border-score-line/50 bg-score-surface/90 shadow-sm transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-score-cursor"
            :class="[markerTone(marker.flag), store.selectedNoteId === marker.id ? 'ring-2 ring-score-cursor' : '']"
            :style="{ left: `${marker.left}%`, top: `${marker.vertical}px` }"
            :aria-label="`${marker.meta.label} note at beat ${marker.note.startBeat}`"
            @pointerdown.stop
            @click.stop="onMarkerClick(marker.note)"
          >
            <Flag :size="10" :stroke-width="2.4" />
          </button>
        </Tooltip>
      </div>
    </div>

    <footer
      class="flex h-8 items-center justify-between gap-3 px-3 text-[10.5px] text-score-ink-muted"
    >
      <span class="inline-flex items-center gap-1.5">
        <MousePointerClick :size="12" />
        <span class="hidden sm:inline">Click to seek ·</span>
        <kbd class="rt-kbd">Space</kbd>
        <span>play</span>
      </span>
      <span class="rt-numeric shrink-0">
        {{ formatClock(store.playheadSeconds, true) }} / {{ formatClock(durationSeconds, true) }}
      </span>
    </footer>
  </section>
</template>

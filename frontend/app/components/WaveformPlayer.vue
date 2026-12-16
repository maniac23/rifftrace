<script setup lang="ts">
import { computed, ref } from 'vue'
import { AudioWaveform, MousePointerClick } from 'lucide-vue-next'
import { useStudioStore } from '~/stores/studio'
import { FLAG_ICONS } from '~/lib/flags'
import { generateWaveform } from '~/data/mock'
import { beatsToSeconds, clamp, formatBeat, formatClock, midiToNoteName } from '~/lib/music'
import { FLAG_META, type FlagType, type Note } from '~/types/project'

const store = useStudioStore()
const tapArea = ref<HTMLDivElement | null>(null)

const BAR_COUNT = 176
const CLUSTER_GAP_PERCENT = 3.2
const MARKER_LANES = [8, 34, 60]

interface WaveformMarker {
  key: string
  left: number
  lastLeft: number
  flag: FlagType
  notes: Note[]
}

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

function primaryFlag(note: Note): FlagType {
  return flagOrder.find((type) => note.flags.includes(type)) ?? note.flags[0] ?? 'low-confidence'
}

function flagPriority(flag: FlagType): number {
  return flagOrder.indexOf(flag)
}

const markerClusters = computed(() => {
  const total = store.totalBeats || 1
  const notes = [...store.flaggedNotes].sort(
    (a, b) => a.startBeat - b.startBeat || b.pitch - a.pitch || a.id.localeCompare(b.id),
  )
  const clusters: WaveformMarker[] = []
  for (const note of notes) {
    const left = clamp((note.startBeat / total) * 100, 1.2, 98.8)
    const flag = primaryFlag(note)
    const previous = clusters[clusters.length - 1]
    if (previous && left - previous.lastLeft < CLUSTER_GAP_PERCENT) {
      previous.notes.push(note)
      previous.lastLeft = left
      if (flagPriority(flag) < flagPriority(previous.flag)) previous.flag = flag
    } else {
      clusters.push({ key: note.id, left, lastLeft: left, flag, notes: [note] })
    }
  }
  return clusters.map((cluster, index) => ({
    ...cluster,
    top: MARKER_LANES[index % MARKER_LANES.length] ?? MARKER_LANES[0]!,
    selected: cluster.notes.some((note) => note.id === store.selectedNoteId),
  }))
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

function markerTextTone(flag: FlagType): string {
  if (flag === 'out-of-range') return 'text-flag-out-text'
  if (flag === 'string-overlap') return 'text-flag-overlap-text'
  return 'text-flag-low-text'
}

function markerShape(flag: FlagType): string {
  if (flag === 'out-of-range') return 'rounded-[3px] border-solid'
  if (flag === 'string-overlap') return 'rounded-[6px] border-dotted'
  return 'rounded-full border-dashed'
}

function onMarkerClick(cluster: WaveformMarker) {
  if (cluster.notes.length === 1) {
    const only = cluster.notes[0]
    if (only) store.selectNote(only.id, { seek: true })
    return
  }
  const selectedIndex = cluster.notes.findIndex((note) => note.id === store.selectedNoteId)
  const next = cluster.notes[(selectedIndex + 1) % cluster.notes.length] ?? cluster.notes[0]
  if (next) store.selectNote(next.id, { seek: true })
}

function markerLabel(cluster: WaveformMarker): string {
  if (cluster.notes.length === 1) {
    const note = cluster.notes[0]
    if (!note) return FLAG_META[cluster.flag].label
    return `${FLAG_META[cluster.flag].label} · ${midiToNoteName(note.pitch)} · beat ${formatBeat(note.startBeat)}`
  }
  const first = cluster.notes[0]
  const last = cluster.notes[cluster.notes.length - 1]
  return `${cluster.notes.length} flagged notes · beats ${formatBeat(first?.startBeat ?? 0)}–${formatBeat(last?.startBeat ?? 0)} · click to select the next one`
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
    aria-label="Source Audio waveform"
  >
    <header class="flex h-9 items-center justify-between gap-3 px-3">
      <div class="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-score-ink">
        <AudioWaveform :size="14" class="text-score-cursor" :stroke-width="2" aria-hidden="true" />
        <h2>Source Audio</h2>
      </div>
      <div class="flex items-center gap-2 text-[11px] text-score-ink-muted">
        <span class="hidden sm:inline">Simulated waveform</span>
        <span
          class="rounded-[var(--rt-radius-xs)] border border-score-line/40 px-1.5 py-0.5 text-[11px] uppercase tracking-[0.08em]"
        >
          Prototype
        </span>
      </div>
    </header>

    <div
      ref="tapArea"
      class="relative h-[116px] cursor-crosshair select-none overflow-hidden border-y border-score-line/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-score-cursor"
      role="slider"
      aria-label="Seek within Source Audio"
      aria-orientation="horizontal"
      :aria-valuemin="0"
      :aria-valuemax="Math.round(durationSeconds * 1000)"
      :aria-valuenow="Math.round(store.playheadSeconds * 1000)"
      :aria-valuetext="`${formatClock(store.playheadSeconds, true)} of ${formatClock(durationSeconds, true)}`"
      tabindex="0"
      @pointerdown="seekFromPointer"
      @keydown.left.prevent="store.nudgePlayhead(-0.5)"
      @keydown.right.prevent="store.nudgePlayhead(0.5)"
      @keydown.home.prevent="store.seekToBeat(0)"
      @keydown.end.prevent="store.seekToBeat(store.totalBeats)"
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
          v-for="cluster in markerClusters"
          :key="cluster.key"
          :content="markerLabel(cluster)"
          side="top"
          align="center"
        >
          <button
            type="button"
            class="rt-numeric group absolute flex h-6 min-w-6 -translate-x-1/2 items-center justify-center gap-1 border-2 border-current bg-score-surface/95 px-1.5 text-[11px] font-semibold shadow-sm transition-[transform,box-shadow] duration-[var(--rt-motion-fast)] hover:z-20 hover:scale-105 focus-visible:z-20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-score-cursor"
            :class="[
              markerTone(cluster.flag),
              markerShape(cluster.flag),
              cluster.selected ? 'z-10 ring-2 ring-score-cursor' : '',
            ]"
            :style="{ left: `${cluster.left}%`, top: `${cluster.top}px` }"
            :aria-label="markerLabel(cluster)"
            :aria-pressed="cluster.selected"
            :data-flag="cluster.flag"
            @pointerdown.stop
            @click.stop="onMarkerClick(cluster)"
          >
            <component
              :is="FLAG_ICONS[cluster.flag]"
              :size="12"
              :stroke-width="2.2"
              aria-hidden="true"
            />
            <span v-if="cluster.notes.length > 1" class="rt-numeric">{{ cluster.notes.length }}</span>
            <span
              class="whitespace-nowrap pr-0.5 leading-none"
              :class="[
                markerTextTone(cluster.flag),
                cluster.selected ? '' : 'hidden group-hover:inline group-focus-visible:inline',
              ]"
            >
              {{ FLAG_META[cluster.flag].shortLabel }}
            </span>
          </button>
        </Tooltip>
      </div>
    </div>

    <footer
      class="flex h-9 items-center justify-between gap-3 px-3 text-helper text-score-ink-muted"
    >
      <span class="inline-flex items-center gap-1.5">
        <MousePointerClick :size="12" aria-hidden="true" />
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

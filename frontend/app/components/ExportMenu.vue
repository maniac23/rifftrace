<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  PopoverContent,
  PopoverPortal,
  PopoverRoot,
  PopoverTrigger,
} from 'reka-ui'
import {
  ChevronDown,
  Download,
  FileCode2,
  FileJson,
  FileMusic,
  FileText,
  LoaderCircle,
  Music2,
  ScrollText,
} from 'lucide-vue-next'
import { useStudioStore } from '~/stores/studio'
import { midiToNoteName } from '~/lib/music'
import type { ExportFormat } from '~/types/project'

const store = useStudioStore()

interface ExportItem {
  format: ExportFormat
  label: string
  description: string
  ext: string
  icon: typeof Download
}

const GROUPS: Array<{ title: string; hint: string; items: ExportItem[] }> = [
  {
    title: 'Score & tablature',
    hint: 'For reading, printing, or editing the tab',
    items: [
      {
        format: 'pdf',
        label: 'PDF',
        description: 'For printing or sharing a clean score',
        ext: '.pdf',
        icon: FileText,
      },
      {
        format: 'gp7',
        label: 'Guitar Pro 7',
        description: 'For editing the tab further in Guitar Pro',
        ext: '.gp',
        icon: FileCode2,
      },
      {
        format: 'musicxml',
        label: 'MusicXML',
        description: 'For opening the score in notation software',
        ext: '.musicxml',
        icon: FileMusic,
      },
      {
        format: 'ascii',
        label: 'ASCII tablature',
        description: 'For pasting into a message, doc, or forum',
        ext: '.txt',
        icon: ScrollText,
      },
    ],
  },
  {
    title: 'Data & interchange',
    hint: 'For other audio tools or keeping a backup',
    items: [
      {
        format: 'midi',
        label: 'MIDI',
        description: 'For loading notes and timing into a DAW',
        ext: '.mid',
        icon: Music2,
      },
      {
        format: 'json',
        label: 'Project JSON',
        description: 'For backing up the full project and its edits',
        ext: '.json',
        icon: FileJson,
      },
    ],
  },
]

const project = computed(() => store.activeProject)
const open = ref(false)
const isExporting = computed(() => store.exportFormat !== null)
const activeExportLabel = computed(() =>
  store.exportFormat ? store.EXPORT_LABELS[store.exportFormat].label : '',
)

watch(
  () => store.exportFormat,
  (current, previous) => {
    if (current) open.value = true
    else if (previous) open.value = false
  },
)

function onOpenChange(next: boolean): void {
  if (isExporting.value) {
    open.value = true
    return
  }
  open.value = next
}

function chooseFormat(format: ExportFormat): void {
  if (isExporting.value) return
  store.mockExport(format)
}

const editedCount = computed(
  () => project.value?.notes.filter((note) => note.editedByUser).length ?? 0,
)
const omittedNames = computed(() =>
  store.omittedNotes.map((note) => `${midiToNoteName(note.pitch)} at beat ${note.startBeat}`),
)
const omittedSummary = computed(() => {
  const names = omittedNames.value
  if (names.length <= 3) return names.join(', ')
  return `${names.slice(0, 3).join(', ')} and ${names.length - 3} more`
})
</script>

<template>
  <PopoverRoot :open="open" @update:open="onOpenChange">
    <PopoverTrigger as-child>
      <Button
        variant="secondary"
        size="sm"
        :aria-label="`Export ${project?.title ?? 'project'}`"
      >
        <Download :size="14" :stroke-width="2" aria-hidden="true" />
        <span>Export</span>
        <ChevronDown :size="13" :stroke-width="2" class="-mr-0.5 text-text-muted" aria-hidden="true" />
      </Button>
    </PopoverTrigger>
    <PopoverPortal>
      <PopoverContent
        align="end"
        :side-offset="8"
        :collision-padding="12"
        class="rt-scrollbar z-[85] max-h-[min(78dvh,680px)] w-[min(372px,calc(100vw-24px))] overflow-y-auto rounded-[var(--rt-radius-lg)] border border-border-default bg-surface-overlay p-1.5 shadow-[var(--rt-shadow-overlay)] focus:outline-none"
      >
        <div class="px-2 pb-2 pt-1.5">
          <p class="text-[11px] font-semibold uppercase tracking-[0.12em] text-text-muted">
            Export project
          </p>
          <p class="mt-1 text-helper text-text-muted">
            Pick a format for what you want to do next. Downloads are simulated in this prototype.
          </p>
        </div>

        <div
          v-if="isExporting"
          class="mx-1 mb-1 flex items-center gap-2 rounded-[var(--rt-radius-sm)] border border-accent/40 bg-surface-sunken px-2.5 py-2 text-[12px] font-medium text-text-secondary"
          role="status"
          aria-live="polite"
        >
          <LoaderCircle :size="14" class="animate-spin text-accent" aria-hidden="true" />
          Preparing {{ activeExportLabel }} export…
        </div>

        <div
          v-if="project"
          class="mx-1 mb-1 rounded-[var(--rt-radius-md)] border border-border-subtle bg-surface-sunken px-2.5 py-2"
          aria-label="Export manifest"
        >
          <p class="text-[11px] font-semibold uppercase tracking-[0.1em] text-text-secondary">
            What this export includes
          </p>
          <ul class="mt-1.5 space-y-1 text-[11px] leading-snug text-text-muted">
            <li>
              <span class="font-medium text-text-secondary">{{ project.title }}</span>
              · {{ project.artist }} · {{ project.tempo }} BPM ·
              {{ project.timeSignature.numerator }}/{{ project.timeSignature.denominator }} ·
              {{ project.tuning.name }}
            </li>
            <li class="rt-numeric">
              {{ project.notes.length }} notes · {{ store.flags.total }} flagged ·
              {{ editedCount }} edited by you
            </li>
            <li v-if="omittedNames.length" class="text-flag-out-text">
              Not in tablature exports: {{ omittedSummary }}. No playable string and fret in this
              tuning.
            </li>
            <li>No file is written in this prototype.</li>
          </ul>
        </div>

        <div
          v-for="group in GROUPS"
          :key="group.title"
          class="border-t border-border-subtle pt-1"
          role="group"
          :aria-label="group.title"
        >
          <div class="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 px-2 pb-0.5 pt-1.5">
            <span class="text-[11px] font-semibold uppercase tracking-[0.08em] text-text-muted">
              {{ group.title }}
            </span>
            <span class="text-helper text-text-muted">{{ group.hint }}</span>
          </div>
          <button
            v-for="item in group.items"
            :key="item.format"
            type="button"
            class="flex w-full items-start gap-2.5 rounded-[var(--rt-radius-md)] px-2 py-2 text-left transition-colors duration-[var(--rt-motion-fast)] hover:bg-surface-raised focus-visible:bg-surface-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:cursor-wait"
            :class="isExporting && store.exportFormat !== item.format ? 'opacity-55' : ''"
            :disabled="isExporting"
            :aria-busy="store.exportFormat === item.format || undefined"
            :aria-label="
              store.exportFormat === item.format
                ? `Preparing ${item.label} export (simulated)`
                : `Export ${item.label} (simulated). ${item.description}`
            "
            @click="chooseFormat(item.format)"
          >
            <span
              class="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--rt-radius-sm)] border border-border-subtle bg-surface-sunken text-text-secondary"
            >
              <LoaderCircle
                v-if="store.exportFormat === item.format"
                :size="15"
                :stroke-width="2"
                class="animate-spin text-accent"
                aria-hidden="true"
              />
              <component :is="item.icon" v-else :size="15" :stroke-width="1.9" aria-hidden="true" />
            </span>
            <span class="min-w-0 flex-1">
              <span class="flex items-center justify-between gap-2">
                <span class="text-[12.5px] font-medium text-text-primary">{{ item.label }}</span>
                <span class="rt-numeric text-[11px] text-text-muted">{{ item.ext }}</span>
              </span>
              <span class="mt-0.5 block text-helper text-text-muted">
                {{ store.exportFormat === item.format ? 'Preparing export…' : item.description }}
              </span>
            </span>
          </button>
        </div>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>

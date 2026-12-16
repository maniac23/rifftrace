<script setup lang="ts">
import {
  PopoverClose,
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
import type { ExportFormat } from '~/types/project'

const store = useStudioStore()

const ITEMS: Array<{
  format: ExportFormat
  label: string
  description: string
  ext: string
  icon: typeof Download
}> = [
  {
    format: 'midi',
    label: 'MIDI',
    description: 'Notes and timing for your DAW',
    ext: '.mid',
    icon: Music2,
  },
  {
    format: 'musicxml',
    label: 'MusicXML',
    description: 'Interchange tablature with notation apps',
    ext: '.musicxml',
    icon: FileMusic,
  },
  {
    format: 'ascii',
    label: 'ASCII tablature',
    description: 'Plain-text six-line tablature',
    ext: '.txt',
    icon: ScrollText,
  },
  {
    format: 'json',
    label: 'Project JSON',
    description: 'Full RiffTrace project data',
    ext: '.json',
    icon: FileJson,
  },
  {
    format: 'pdf',
    label: 'PDF',
    description: 'Print-ready tablature via print view',
    ext: '.pdf',
    icon: FileText,
  },
  {
    format: 'gp7',
    label: 'Guitar Pro 7',
    description: 'Editable tab with positions and tuning',
    ext: '.gp',
    icon: FileCode2,
  },
]
</script>

<template>
  <PopoverRoot>
    <PopoverTrigger as-child>
      <Button variant="secondary" size="sm" :aria-label="`Export ${store.activeProject?.title ?? 'project'}`">
        <Download :size="14" :stroke-width="2" aria-hidden="true" />
        <span>Export</span>
        <ChevronDown :size="13" :stroke-width="2" class="-mr-0.5 text-text-muted" aria-hidden="true" />
      </Button>
    </PopoverTrigger>
    <PopoverPortal>
      <PopoverContent
        align="end"
        :side-offset="8"
        class="z-[85] w-[312px] rounded-[var(--rt-radius-lg)] border border-border-default bg-surface-overlay p-1.5 shadow-[var(--rt-shadow-overlay)] focus:outline-none"
      >
        <div class="px-2 pb-2 pt-1.5">
          <p class="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-text-muted">
            Export project
          </p>
          <p class="mt-1 text-[11px] leading-relaxed text-text-muted">
            Simulated in this prototype — no file is written to disk.
          </p>
        </div>
        <div class="border-t border-border-subtle pt-1">
          <PopoverClose
            v-for="item in ITEMS"
            :key="item.format"
            as-child
          >
            <button
              type="button"
              class="flex w-full items-start gap-2.5 rounded-[var(--rt-radius-md)] px-2 py-2 text-left transition-colors duration-[var(--rt-motion-fast)] hover:bg-surface-raised focus-visible:bg-surface-raised"
              :aria-label="`Export ${item.label} (simulated)`"
              @click="store.mockExport(item.format)"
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
                  <span class="text-[13px] font-medium text-text-primary">{{ item.label }}</span>
                  <span class="rt-numeric text-[10.5px] text-text-muted">{{ item.ext }}</span>
                </span>
                <span class="mt-0.5 block text-[11px] leading-snug text-text-muted">
                  {{ item.description }}
                </span>
              </span>
            </button>
          </PopoverClose>
        </div>
        <p class="mt-1 border-t border-border-subtle px-2 pb-1 pt-2 text-[10.5px] leading-relaxed text-text-muted">
          Out-of-range notes are omitted from tablature exports and listed in the export manifest.
        </p>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>

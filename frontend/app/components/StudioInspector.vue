<script setup lang="ts">
import { Link2, Moon, Sun, X } from 'lucide-vue-next'
import { computed } from 'vue'
import { formatRationalNumber } from '~/lib/practice'
import { usePracticeStore } from '~/stores/practice'
import type { PracticeProject } from '~/lib/practice-schemas'
import {
  formatStudioSelection,
  formatStudioSourceClock,
  formatStudioTime,
  type StudioSelection,
} from '~/lib/studio-timeline'

const props = defineProps<{
  project: PracticeProject
  selection: StudioSelection
}>()

defineEmits<{
  close: []
}>()

const SINGLE_ANCHOR_LIMIT = 1
const SELECTION_ROUNDING_FACTOR = 100
const SELECTION_DECIMAL_PLACES = 2

const store = usePracticeStore()
const anchors = computed(() => props.project.alignment.anchors)
const themeLabel = computed(() =>
  store.theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme',
)
const alignmentModel = computed(() =>
  anchors.value.length <= SINGLE_ANCHOR_LIMIT ? 'Single-anchor affine' : 'Piecewise linear',
)
const selectionBeat = computed(() => {
  const rounded = Math.round(props.selection.scoreBeat * SELECTION_ROUNDING_FACTOR) / SELECTION_ROUNDING_FACTOR
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(SELECTION_DECIMAL_PLACES).replace(/0+$/, '')
})
</script>

<template>
  <div
    class="flex h-full min-h-0 min-w-0 flex-col bg-surface-default"
    data-testid="studio-inspector"
  >
    <header
      class="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-border-subtle px-4"
    >
      <div class="flex items-center gap-2">
        <Icon :icon="Link2" :size="16" class="text-accent" />
        <h2 class="text-[13px] font-semibold text-text-primary">Inspector</h2>
      </div>
      <div class="flex items-center gap-1">
        <Tooltip :content="themeLabel" side="bottom">
          <IconButton
            :label="themeLabel"
            size="sm"
            variant="ghost"
            data-testid="studio-theme-toggle"
            @click="store.toggleTheme()"
          >
            <Icon :icon="store.theme === 'dark' ? Sun : Moon" :size="16" />
          </IconButton>
        </Tooltip>
        <IconButton label="Close Inspector" size="sm" variant="ghost" @click="$emit('close')">
          <Icon :icon="X" :size="16" />
        </IconButton>
      </div>
    </header>

    <div class="rt-scrollbar min-h-0 flex-1 overflow-auto p-4">
      <section
        class="rounded-[var(--rt-radius-md)] border border-border-subtle bg-surface-sunken p-3"
        aria-labelledby="studio-sync-heading"
        data-testid="studio-inspector-sync"
      >
        <div class="flex items-center justify-between gap-2">
          <h3 id="studio-sync-heading" class="text-xs font-semibold text-text-primary">Sync</h3>
          <span class="rounded-[var(--rt-radius-pill)] border border-border-subtle px-2 py-0.5 text-[11px] text-text-muted">
            Read-only
          </span>
        </div>
        <p class="mt-1.5 text-xs leading-relaxed text-text-muted">
          Provisional shared timeline between the read-only score and the Source Time waveform.
        </p>

        <dl class="mt-3 space-y-3 text-xs">
          <div>
            <dt class="text-[11px] font-medium text-text-muted">Shared selection</dt>
            <dd class="mt-0.5 text-text-primary" data-testid="studio-inspector-selection">
              {{ formatStudioSelection(selection) }}
            </dd>
          </div>
          <div>
            <dt class="text-[11px] font-medium text-text-muted">Source Time</dt>
            <dd
              class="rt-numeric mt-0.5 text-text-primary"
              data-testid="studio-inspector-source-time"
            >
              {{ formatStudioSourceClock(selection.sourceSeconds) }}
              <span class="text-text-muted">({{ formatStudioTime(selection.sourceSeconds) }})</span>
            </dd>
          </div>
          <div>
            <dt class="text-[11px] font-medium text-text-muted">Score position</dt>
            <dd class="rt-numeric mt-0.5 text-text-primary" data-testid="studio-inspector-beat">
              Beat {{ selectionBeat }}
              <span v-if="selection.clamped" class="text-text-secondary">
                · Clamped to {{ selection.clamped === 'start' ? 'first' : 'last' }} beat
              </span>
            </dd>
          </div>
          <div>
            <dt class="text-[11px] font-medium text-text-muted">Alignment model</dt>
            <dd class="mt-0.5 text-text-primary">{{ alignmentModel }}</dd>
          </div>
          <div>
            <dt class="text-[11px] font-medium text-text-muted">Sync Map</dt>
            <dd
              class="rt-numeric mt-0.5 text-text-primary"
              data-testid="studio-inspector-sync-revision"
            >
              Revision {{ project.alignment.anchorRevision }} ·
              {{ anchors.length }} {{ anchors.length === 1 ? 'anchor' : 'anchors' }}
            </dd>
          </div>
          <div>
            <dt class="text-[11px] font-medium text-text-muted">Tempo Scale</dt>
            <dd class="rt-numeric mt-0.5 text-text-primary" data-testid="studio-inspector-tempo-scale">
              {{ formatRationalNumber(project.alignment.tempoScale) }}
            </dd>
          </div>
        </dl>

        <div class="mt-3 border-t border-border-subtle pt-3">
          <h4 class="text-[11px] font-medium text-text-muted">Anchors</h4>
          <ul class="mt-1.5 space-y-1.5 text-xs text-text-secondary" data-testid="studio-sync-anchors">
            <li
              v-for="(anchor, index) in anchors"
              :key="anchor.id ?? `${anchor.scoreBeat.numerator}-${anchor.scoreBeat.denominator}-${index}`"
              class="rt-numeric flex flex-wrap items-center gap-1.5"
            >
              <span>Beat {{ formatRationalNumber(anchor.scoreBeat) }}</span>
              <span aria-hidden="true">↔</span>
              <span>{{ formatStudioSourceClock(anchor.sourceSeconds) }} Source Time</span>
            </li>
            <li v-if="anchors.length === 0" class="text-text-muted">No anchors recorded.</li>
          </ul>
        </div>
      </section>
    </div>
  </div>
</template>

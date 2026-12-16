<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import {
  CheckCircle2,
  ChevronDown,
  Flag,
  PanelRightOpen,
  SlidersHorizontal,
  TriangleAlert,
} from 'lucide-vue-next'
import { useStudioStore } from '~/stores/studio'
import { formatClock } from '~/lib/music'
import { SCENARIO_META } from '~/types/project'

const store = useStudioStore()
const project = computed(() => store.activeProject)
const scenarioMeta = computed(() => SCENARIO_META[store.scenario])
const timeSignature = computed(() => {
  const signature = project.value?.timeSignature
  return signature ? `${signature.numerator}/${signature.denominator}` : '4/4'
})
const settingsCollapsed = ref(false)
const settingsSummary = computed(() => {
  const active = project.value
  if (!active) return ''
  const quantize = active.quantization.enabled ? active.quantization.grid : 'off'
  return `${active.tuning.name} · ${active.tempo} BPM · ${timeSignature.value} · Quantize ${quantize}`
})

function expandInspector() {
  store.inspectorCollapsed = false
  nextTick(() => document.getElementById('collapse-inspector-button')?.focus())
}
</script>

<template>
  <div v-if="project" class="rt-scrollbar min-h-0 flex-1 overflow-y-auto">
    <div class="mx-auto w-full max-w-[1680px] px-4 pb-24 pt-3 sm:px-5">
      <div
        class="rt-editor-layout grid gap-3"
        :data-inspector-collapsed="store.inspectorCollapsed ? 'true' : 'false'"
      >
        <div class="min-w-0 space-y-3">
          <header class="flex flex-wrap items-start justify-between gap-2">
            <div class="min-w-0">
              <div class="flex min-w-0 flex-wrap items-center gap-2">
                <h1
                  class="truncate text-[19px] font-semibold leading-6 tracking-[-0.015em] text-text-primary"
                  :title="project.title"
                >
                  {{ project.title }}
                </h1>
                <span
                  class="inline-flex h-5 shrink-0 items-center rounded-[var(--rt-radius-sm)] border px-1.5 text-[10px] font-medium"
                  :class="
                    store.flags.total > 0
                      ? 'border-flag-low-base bg-flag-low-subtle text-flag-low-text'
                      : 'border-border-subtle bg-surface-sunken text-text-muted'
                  "
                >
                  <component
                    :is="store.flags.total > 0 ? TriangleAlert : CheckCircle2"
                    :size="11"
                    class="mr-1"
                    aria-hidden="true"
                  />
                  {{ store.flags.total > 0 ? (store.flags.total === 1 ? '1 flag to review' : `${store.flags.total} flags to review`) : 'Clean transcription' }}
                </span>
              </div>
              <p class="mt-0.5 truncate text-[11.5px] text-text-muted">
                {{ project.artist }}
                <span class="text-text-disabled">·</span>
                {{ project.audioFile }} ({{ project.audioFormat }})
                <span class="text-text-disabled">·</span>
                {{ formatClock(project.durationSeconds) }}
                <span class="text-text-disabled">·</span>
                {{ project.tempo }} BPM {{ timeSignature }}
              </p>
            </div>

            <div class="flex shrink-0 flex-wrap items-center justify-end gap-2">
              <span
                class="inline-flex h-7 items-center gap-1.5 rounded-[var(--rt-radius-sm)] border border-border-subtle bg-surface-default px-2 text-[10.5px] text-text-secondary"
                :title="scenarioMeta.description"
              >
                <Flag :size="11" :stroke-width="2" class="text-text-muted" aria-hidden="true" />
                Mock state:
                <span class="font-medium text-text-primary">{{ scenarioMeta.label }}</span>
              </span>
              <span
                v-if="store.inspectorCollapsed"
                class="rt-reveal hidden xl:inline-flex"
              >
                <Button
                  id="expand-inspector-button"
                  variant="secondary"
                  size="sm"
                  aria-label="Expand Inspector"
                  aria-controls="inspector-panel"
                  :aria-expanded="false"
                  @click="expandInspector"
                >
                  <PanelRightOpen :size="14" :stroke-width="2" aria-hidden="true" />
                  Inspector
                  <span
                    v-if="store.flags.total > 0"
                    class="rt-numeric ml-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-flag-low-subtle px-1 text-[9.5px] font-semibold text-flag-low-text"
                  >
                    {{ store.flags.total }}
                  </span>
                </Button>
              </span>
              <Button
                class="xl:hidden"
                variant="secondary"
                size="sm"
                aria-label="Open Inspector"
                aria-controls="inspector-panel"
                :aria-expanded="store.inspectorOpen"
                @click="store.inspectorOpen = true"
              >
                <PanelRightOpen :size="14" :stroke-width="2" aria-hidden="true" />
                Inspector
                <span
                  v-if="store.flags.total > 0"
                  class="rt-numeric ml-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-flag-low-subtle px-1 text-[9.5px] font-semibold text-flag-low-text"
                >
                  {{ store.flags.total }}
                </span>
              </Button>
            </div>
          </header>

          <WaveformPlayer />

          <TransportControls />

          <TablatureViewport />

          <section
            class="rounded-[var(--rt-radius-lg)] border border-border-subtle bg-surface-default p-3.5 shadow-[var(--rt-shadow-panel)]"
            aria-label="Transcription settings"
          >
            <button
              type="button"
              class="group flex w-full items-center justify-between gap-3 rounded-[var(--rt-radius-md)] text-left outline-none focus-visible:ring-2 focus-visible:ring-focus/70 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-default"
              :aria-expanded="!settingsCollapsed"
              aria-controls="transcription-settings-body"
              @click="settingsCollapsed = !settingsCollapsed"
            >
              <span class="flex min-w-0 items-center gap-2">
                <span
                  class="flex h-6 w-6 shrink-0 items-center justify-center rounded-[var(--rt-radius-sm)] border border-border-subtle bg-surface-sunken text-text-secondary"
                  aria-hidden="true"
                >
                  <SlidersHorizontal :size="13" :stroke-width="2" />
                </span>
                <span class="flex min-w-0 flex-col">
                  <span class="text-[11px] font-semibold uppercase tracking-[0.12em] text-text-secondary">
                    Transcription settings
                  </span>
                  <span class="hidden text-[10.5px] text-text-muted sm:inline">
                    Mock edits apply to this project immediately
                  </span>
                </span>
              </span>
              <span class="flex shrink-0 items-center gap-2">
                <span class="rt-numeric hidden text-[10.5px] text-text-muted lg:inline">
                  {{ settingsSummary }}
                </span>
                <span
                  class="flex h-7 w-7 items-center justify-center rounded-[var(--rt-radius-sm)] border border-border-subtle bg-surface-raised text-text-muted transition-colors duration-[var(--rt-motion-fast)] group-hover:border-border-strong group-hover:text-text-primary"
                  aria-hidden="true"
                >
                  <ChevronDown
                    :size="15"
                    :stroke-width="2"
                    class="rt-chevron"
                    :class="settingsCollapsed ? '-rotate-90' : ''"
                  />
                </span>
              </span>
            </button>

            <div
              id="transcription-settings-body"
              class="rt-collapse"
              :class="{ 'is-collapsed': settingsCollapsed }"
              :inert="settingsCollapsed || undefined"
              :aria-hidden="settingsCollapsed || undefined"
            >
              <div class="rt-collapse__inner">
                <div class="mt-3 border-t border-border-subtle pt-3">
                  <div class="grid gap-x-6 gap-y-5 lg:grid-cols-2">
                    <TuningPicker />

                    <div class="space-y-4">
                      <TempoControl />
                      <div class="h-px bg-border-subtle" />
                      <TimeSignatureControl />
                    </div>

                    <QuantizationControl />

                    <AnalysisSettingsPanel />
                  </div>
                </div>
              </div>
            </div>
          </section>
        </div>

        <InspectorPanel />
      </div>
    </div>
  </div>

  <EmptyState
    v-else
    :icon="Flag"
    title="No project is open"
    description="The library does not have an active project in this session."
  >
    <Button variant="primary" size="sm" @click="store.goToLibrary()">Back to Library</Button>
  </EmptyState>
</template>

<style scoped>
@media (min-width: 1280px) {
  .rt-editor-layout {
    grid-template-columns: minmax(0, 1fr) 360px;
    column-gap: 1rem;
    transition:
      grid-template-columns var(--rt-motion-collapse) var(--rt-ease-collapse),
      column-gap var(--rt-motion-collapse) var(--rt-ease-collapse);
  }

  .rt-editor-layout[data-inspector-collapsed='true'] {
    grid-template-columns: minmax(0, 1fr) 0px;
    column-gap: 0px;
  }
}
</style>

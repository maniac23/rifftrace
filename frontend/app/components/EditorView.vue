<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import {
  ChevronDown,
  Flag,
  FlaskConical,
  PanelRightOpen,
  SlidersHorizontal,
} from 'lucide-vue-next'
import { useStudioStore } from '~/stores/studio'
import { formatClock } from '~/lib/music'
import { SCENARIO_META } from '~/types/project'

const store = useStudioStore()
const project = computed(() => store.activeProject)
const scenarioMeta = computed(() => SCENARIO_META[store.scenario])
const settingsCollapsed = ref(false)
const commandLayout = computed(() => store.commandBarPrototype === 'command')
const settingsSummary = computed(() => {
  const active = project.value
  if (!active) return ''
  const quantize = active.quantization.enabled ? `Quantize ${active.quantization.grid}` : 'Quantize off'
  return `${active.tuning.name} · ${active.tempo} BPM · ${active.timeSignature.numerator}/${active.timeSignature.denominator} · ${quantize}`
})
const analysisSummary = computed(() => {
  const active = project.value
  if (!active) return ''
  return `Confidence ${Math.round(active.analysis.confidenceThreshold * 100)}% · shortest ${active.analysis.minNoteMs} ms`
})

function expandInspector() {
  store.inspectorCollapsed = false
  nextTick(() => document.getElementById('collapse-inspector-button')?.focus())
}
</script>

<template>
  <div v-if="project" class="rt-scrollbar min-h-0 flex-1 overflow-y-auto">
    <div class="mx-auto w-full max-w-[1680px] px-4 pt-3 sm:px-5">
      <div
        class="rt-editor-layout grid gap-3"
        :data-inspector-collapsed="store.inspectorCollapsed ? 'true' : 'false'"
      >
        <div class="min-w-0 space-y-3 pb-6">
          <header v-if="!commandLayout" class="flex flex-wrap items-start justify-between gap-2">
            <div class="min-w-0">
              <h1
                class="truncate text-[19px] font-semibold leading-6 tracking-[-0.015em] text-text-primary"
                :title="project.title"
              >
                {{ project.title }}
              </h1>
              <p class="mt-0.5 truncate text-helper text-text-muted">
                {{ project.artist }}
                <span aria-hidden="true">·</span>
                {{ project.audioFile }}
                <span aria-hidden="true">·</span>
                {{ formatClock(project.durationSeconds) }}
              </p>
            </div>

            <div class="flex shrink-0 flex-wrap items-center justify-end gap-2">
              <span
                class="inline-flex h-7 items-center gap-1.5 rounded-[var(--rt-radius-sm)] border border-border-subtle bg-surface-default px-2 text-[11px] text-text-secondary"
                :title="scenarioMeta.description"
              >
                <FlaskConical :size="12" :stroke-width="2" class="text-text-muted" aria-hidden="true" />
                <span class="text-text-muted">Prototype state:</span>
                <span class="font-medium text-text-primary">{{ scenarioMeta.label }}</span>
              </span>
              <span v-if="store.inspectorCollapsed" class="rt-reveal hidden xl:inline-flex">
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
                    class="rt-numeric ml-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-surface-raised px-1 text-[11px] font-semibold text-text-secondary"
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
                  class="rt-numeric ml-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-surface-raised px-1 text-[11px] font-semibold text-text-secondary"
                >
                  {{ store.flags.total }}
                </span>
              </Button>
            </div>
          </header>

          <template v-else>
            <div v-if="store.inspectorCollapsed" class="rt-reveal hidden justify-end xl:flex">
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
                  class="rt-numeric ml-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-surface-raised px-1 text-[11px] font-semibold text-text-secondary"
                >
                  {{ store.flags.total }}
                </span>
              </Button>
            </div>
            <div class="flex justify-end xl:hidden">
              <Button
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
                  class="rt-numeric ml-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-surface-raised px-1 text-[11px] font-semibold text-text-secondary"
                >
                  {{ store.flags.total }}
                </span>
              </Button>
            </div>
          </template>

          <WaveformPlayer />

          <TransportControls v-if="!commandLayout" />

          <TablatureViewport />

          <section
            class="rounded-[var(--rt-radius-lg)] border border-border-subtle bg-surface-default p-3.5 shadow-[var(--rt-shadow-panel)]"
            aria-labelledby="transcription-settings-heading"
          >
            <div
              class="sticky top-0 z-20 -mx-3.5 -mt-3.5 flex flex-wrap items-center justify-between gap-3 rounded-t-[var(--rt-radius-lg)] border-b border-border-subtle bg-surface-default px-3.5 py-3"
              :class="settingsCollapsed ? 'rounded-b-[var(--rt-radius-lg)] border-b-transparent' : ''"
            >
              <h2
                id="transcription-settings-heading"
                class="flex min-w-0 items-center gap-2"
              >
                <span
                  class="flex h-6 w-6 shrink-0 items-center justify-center rounded-[var(--rt-radius-sm)] border border-border-subtle bg-surface-sunken text-text-secondary"
                  aria-hidden="true"
                >
                  <SlidersHorizontal :size="13" :stroke-width="2" />
                </span>
                <span class="flex min-w-0 flex-col">
                  <span class="text-[11px] font-semibold uppercase tracking-[0.12em] text-text-secondary">
                    {{ commandLayout ? 'Analysis settings' : 'Transcription settings' }}
                  </span>
                  <span class="text-helper font-normal normal-case tracking-normal text-text-muted">
                    Changes apply to this prototype immediately
                  </span>
                </span>
              </h2>
              <div class="flex items-center gap-2">
                <span class="rt-numeric hidden text-[11px] text-text-muted lg:inline">
                  {{ commandLayout ? analysisSummary : settingsSummary }}
                </span>
                <button
                  type="button"
                  class="group inline-flex h-8 items-center gap-1.5 rounded-[var(--rt-radius-md)] border border-border-subtle bg-surface-raised px-2 text-[11px] font-medium text-text-secondary transition-colors duration-[var(--rt-motion-fast)] hover:border-border-strong hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                  :aria-expanded="!settingsCollapsed"
                  aria-controls="transcription-settings-body"
                  :aria-label="
                    settingsCollapsed
                      ? `Show ${commandLayout ? 'analysis' : 'transcription'} settings`
                      : `Hide ${commandLayout ? 'analysis' : 'transcription'} settings`
                  "
                  @click="settingsCollapsed = !settingsCollapsed"
                >
                  {{ settingsCollapsed ? 'Show' : 'Hide' }}
                  <ChevronDown
                    :size="15"
                    :stroke-width="2"
                    class="rt-chevron"
                    :class="settingsCollapsed ? '-rotate-90' : ''"
                    aria-hidden="true"
                  />
                </button>
              </div>
            </div>

            <div
              id="transcription-settings-body"
              class="rt-collapse"
              :class="{ 'is-collapsed': settingsCollapsed }"
              :inert="settingsCollapsed || undefined"
              :aria-hidden="settingsCollapsed || undefined"
            >
              <div class="rt-collapse__inner">
                <div :class="commandLayout ? 'max-w-xl pt-3' : 'pt-3 lg:columns-2 lg:gap-x-6'">
                  <template v-if="!commandLayout">
                    <div class="mb-5 break-inside-avoid">
                      <TuningPicker />
                    </div>

                    <div class="mb-5 break-inside-avoid space-y-4">
                      <TempoControl />
                      <div class="h-px bg-border-subtle" />
                      <TimeSignatureControl />
                    </div>

                    <div class="mb-5 break-inside-avoid">
                      <QuantizationControl />
                    </div>
                  </template>

                  <div class="break-inside-avoid">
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

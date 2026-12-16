<script setup lang="ts">
import {
  CheckCircle2,
  ChevronUp,
  ChevronsDown,
  FlaskConical,
  Layers,
  OctagonAlert,
  Palette,
  TriangleAlert,
} from 'lucide-vue-next'
import { useStudioStore } from '~/stores/studio'
import type { LibraryState, ScenarioId, UploadState } from '~/types/project'

const store = useStudioStore()

const libraryStates: Array<{ value: LibraryState; label: string }> = [
  { value: 'ready', label: 'Ready' },
  { value: 'loading', label: 'Loading' },
  { value: 'empty', label: 'Empty' },
  { value: 'error', label: 'Error' },
]

const uploadStates: Array<{ value: Exclude<UploadState, 'idle'> | 'idle'; label: string }> = [
  { value: 'idle', label: 'Idle' },
  { value: 'uploading', label: 'Uploading' },
  { value: 'analyzing', label: 'Analyzing' },
  { value: 'failed', label: 'Failed' },
]

const scenarios: Array<{
  value: ScenarioId
  label: string
  icon: typeof CheckCircle2
  tone: string
}> = [
  { value: 'default', label: 'Default', icon: CheckCircle2, tone: 'text-accent' },
  { value: 'low-confidence', label: 'Low confidence', icon: TriangleAlert, tone: 'text-flag-low-base' },
  { value: 'out-of-range', label: 'Out of range', icon: OctagonAlert, tone: 'text-flag-out-base' },
  { value: 'string-overlap', label: 'String overlap', icon: Layers, tone: 'text-flag-overlap-base' },
]

function setLibrary(next: LibraryState) {
  store.setLibraryState(next)
}

function setUpload(next: UploadState) {
  store.forceUploadState(next)
}

function setScenario(next: ScenarioId) {
  store.setScenario(next)
}
</script>

<template>
  <div
    v-if="store.prototypeBarCollapsed"
    class="flex h-11 shrink-0 items-center border-t border-border-subtle bg-surface-default px-3"
  >
    <button
      type="button"
      class="inline-flex h-7 items-center gap-1.5 rounded-[var(--rt-radius-sm)] border border-border-subtle bg-surface-raised px-2 text-[11px] font-medium text-text-secondary transition-colors hover:border-border-strong hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
      aria-label="Show prototype state controls"
      data-prototype-bar-toggle
      @click="store.prototypeBarCollapsed = false"
    >
      <FlaskConical :size="13" :stroke-width="2" class="text-accent" aria-hidden="true" />
      Prototype controls
      <ChevronUp :size="12" :stroke-width="2.2" aria-hidden="true" />
    </button>
  </div>

  <div
    v-else
    class="rt-prototype-bar flex min-h-11 shrink-0 items-center border-t border-border-subtle bg-surface-default px-3 py-1.5"
    :data-inspector-open="store.inspectorOpen ? 'true' : 'false'"
  >
    <div
      class="rt-prototype-panel flex w-full flex-wrap items-center justify-start gap-x-2 gap-y-1.5"
      role="region"
      aria-label="Prototype state controls"
      data-prototype-bar
    >
      <span
        class="inline-flex items-center gap-1.5 pl-0.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-text-muted"
      >
        <FlaskConical :size="12" :stroke-width="2" class="text-accent" aria-hidden="true" />
        Prototype
      </span>

      <template v-if="store.view === 'library'">
        <div
          class="inline-flex items-center gap-0.5 rounded-[var(--rt-radius-sm)] border border-border-subtle bg-surface-sunken p-0.5"
          role="group"
          aria-label="Library state"
        >
          <span class="px-1.5 text-[11px] uppercase tracking-[0.06em] text-text-muted">Library</span>
          <button
            v-for="item in libraryStates"
            :key="item.value"
            type="button"
            class="inline-flex h-7 items-center rounded-[3px] px-2 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-focus"
            :class="
              store.libraryState === item.value
                ? 'bg-accent text-on-accent'
                : 'text-text-secondary hover:bg-surface-raised hover:text-text-primary'
            "
            :aria-pressed="store.libraryState === item.value"
            @click="setLibrary(item.value)"
          >
            {{ item.label }}
          </button>
        </div>

        <div
          class="inline-flex items-center gap-0.5 rounded-[var(--rt-radius-sm)] border border-border-subtle bg-surface-sunken p-0.5"
          role="group"
          aria-label="Upload state"
        >
          <span class="px-1.5 text-[11px] uppercase tracking-[0.06em] text-text-muted">Upload</span>
          <button
            v-for="item in uploadStates"
            :key="item.value"
            type="button"
            class="inline-flex h-7 items-center rounded-[3px] px-2 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-focus"
            :class="
              store.uploadState === item.value
                ? 'bg-accent text-on-accent'
                : 'text-text-secondary hover:bg-surface-raised hover:text-text-primary'
            "
            :aria-pressed="store.uploadState === item.value"
            @click="setUpload(item.value)"
          >
            {{ item.label }}
          </button>
        </div>
      </template>

      <template v-else>
        <div
          class="inline-flex flex-wrap items-center gap-0.5 rounded-[var(--rt-radius-sm)] border border-border-subtle bg-surface-sunken p-0.5"
          role="group"
          aria-label="Editor mock scenario"
        >
          <span class="px-1.5 text-[11px] uppercase tracking-[0.06em] text-text-muted">Editor</span>
          <button
            v-for="item in scenarios"
            :key="item.value"
            type="button"
            class="inline-flex h-7 items-center gap-1 rounded-[3px] px-2 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-focus"
            :class="
              store.scenario === item.value
                ? 'bg-accent text-on-accent'
                : 'text-text-secondary hover:bg-surface-raised hover:text-text-primary'
            "
            :aria-pressed="store.scenario === item.value"
            @click="setScenario(item.value)"
          >
            <component
              :is="item.icon"
              :size="12"
              :stroke-width="2.2"
              :class="store.scenario === item.value ? '' : item.tone"
              aria-hidden="true"
            />
            {{ item.label }}
          </button>
        </div>
      </template>

      <span class="hidden h-4 w-px bg-border-default sm:block" aria-hidden="true" />

      <div
        v-if="store.view === 'editor'"
        class="inline-flex items-center gap-0.5 rounded-[var(--rt-radius-sm)] border border-border-subtle bg-surface-sunken p-0.5"
        role="group"
        aria-label="Editor chrome prototype"
      >
        <span class="px-1.5 text-[11px] uppercase tracking-[0.06em] text-text-muted">Chrome</span>
        <button
          type="button"
          class="inline-flex h-7 items-center rounded-[3px] px-2 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-focus"
          :class="
            store.commandBarPrototype === 'panel'
              ? 'bg-accent text-on-accent'
              : 'text-text-secondary hover:bg-surface-raised hover:text-text-primary'
          "
          :aria-pressed="store.commandBarPrototype === 'panel'"
          @click="store.commandBarPrototype = 'panel'"
        >
          Settings panel
        </button>
        <button
          type="button"
          class="inline-flex h-7 items-center rounded-[3px] px-2 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-focus"
          :class="
            store.commandBarPrototype === 'command'
              ? 'bg-accent text-on-accent'
              : 'text-text-secondary hover:bg-surface-raised hover:text-text-primary'
          "
          :aria-pressed="store.commandBarPrototype === 'command'"
          @click="store.commandBarPrototype = 'command'"
        >
          Docs Command Bar
        </button>
      </div>

      <button
        type="button"
        class="inline-flex h-7 items-center gap-1.5 rounded-[var(--rt-radius-sm)] px-2 text-[11px] font-medium text-text-secondary transition-colors hover:bg-surface-raised hover:text-text-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-focus"
        @click="store.styleguideOpen = true"
      >
        <Palette :size="12" :stroke-width="2" aria-hidden="true" />
        Design system
      </button>

      <Tooltip content="Collapse prototype state bar">
        <button
          type="button"
          class="inline-flex h-7 w-7 items-center justify-center rounded-[var(--rt-radius-sm)] text-text-muted transition-colors hover:bg-surface-raised hover:text-text-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-focus"
          aria-label="Collapse prototype state bar"
          @click="store.prototypeBarCollapsed = true"
        >
          <ChevronsDown :size="13" :stroke-width="2" aria-hidden="true" />
        </button>
      </Tooltip>
    </div>
  </div>
</template>

<style scoped>
.rt-prototype-bar {
  transition:
    opacity var(--rt-motion-panel) var(--rt-ease-out),
    transform var(--rt-motion-panel) var(--rt-ease-out),
    visibility var(--rt-motion-panel) var(--rt-ease-out);
}

@media (max-width: 1279.98px) {
  .rt-prototype-bar[data-inspector-open='true'] {
    visibility: hidden;
    opacity: 0;
    transform: translateY(8px);
  }
}
</style>

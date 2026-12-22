<script setup lang="ts">
import { onBeforeUnmount, onMounted, computed, nextTick, ref, watch } from 'vue'
import type { PracticeProject } from '~/lib/practice-schemas'
import { STUDIO_INSPECTOR_DOCK_QUERY } from '~/lib/constants'
import {
  formatStudioSelection,
  formatStudioSourceClock,
  resolveStudioSelectionAtMeasure,
  resolveStudioSelectionAtScoreBeat,
  resolveStudioSelectionAtSource,
  type StudioSelection,
} from '~/lib/studio-timeline'
import { PROJECT_STATUS, usePracticeStore } from '~/stores/practice'
import StudioSourceAudio from './StudioSourceAudio.vue'

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ')

const store = usePracticeStore()
const studioRoot = ref<HTMLElement | null>(null)
const drawerPanel = ref<HTMLElement | null>(null)
const sourceAudio = ref<InstanceType<typeof StudioSourceAudio> | null>(null)
const isWideViewport = ref(
  typeof window === 'undefined' ? true : window.matchMedia(STUDIO_INSPECTOR_DOCK_QUERY).matches,
)
const selection = ref<StudioSelection | null>(null)
let wideQuery: MediaQueryList | null = null

const project = computed<PracticeProject | null>(() => store.activeProject)
const isInspectorOpen = computed(() => store.isStudioInspectorOpen === true)
const activeError = computed(() => store.activeError?.message ?? 'The project could not be opened.')
const liveStatus = computed(() => {
  if (!selection.value) return ''
  return `Selected ${formatStudioSelection(selection.value)} at Source Time ${formatStudioSourceClock(selection.value.sourceSeconds)}.`
})

watch(
  () => project.value?.id,
  () => {
    const current = project.value
    if (!current) {
      selection.value = null
      return
    }
    const firstMeasure = current.importedTab.measures[0]
    selection.value = resolveStudioSelectionAtMeasure(current, firstMeasure?.index ?? 0)
  },
  { immediate: true },
)

watch([isWideViewport, isInspectorOpen], async ([wide, open]) => {
  if (!wide && open) {
    await nextTick()
    drawerPanel.value?.focus()
  }
})

function handleWaveformSeek(sourceSeconds: number): void {
  const current = project.value
  if (!current) return
  selection.value = resolveStudioSelectionAtSource(current, sourceSeconds)
}

function handleScoreBeatSelect(scoreBeat: number): void {
  const current = project.value
  if (!current) return
  selection.value = resolveStudioSelectionAtScoreBeat(current, scoreBeat)
}

function handleMeasureSelect(measureIndex: number): void {
  const current = project.value
  if (!current) return
  selection.value = resolveStudioSelectionAtMeasure(current, measureIndex)
}

function focusInspectorToggle(): void {
  sourceAudio.value?.focusInspectorToggle()
}

async function toggleInspector(): Promise<void> {
  const isNextOpen = !isInspectorOpen.value
  store.setStudioInspectorOpen(isNextOpen)
  if (!isWideViewport.value) {
    if (isNextOpen) {
      await nextTick()
      drawerPanel.value?.focus()
    } else {
      await nextTick()
      focusInspectorToggle()
    }
  }
}

async function closeInspector(): Promise<void> {
  if (!isInspectorOpen.value) return
  store.setStudioInspectorOpen(false)
  await nextTick()
  focusInspectorToggle()
}

function handleDrawerKeydown(event: KeyboardEvent): void {
  if (isWideViewport.value || !isInspectorOpen.value) return
  if (event.key !== 'Tab') return
  const panel = drawerPanel.value
  if (!panel) return
  const focusable = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (element) => element.offsetParent !== null,
  )
  if (focusable.length === 0) {
    event.preventDefault()
    panel.focus()
    return
  }
  const first = focusable[0]!
  const last = focusable[focusable.length - 1]!
  if (event.shiftKey && (document.activeElement === first || document.activeElement === panel)) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault()
    first.focus()
  }
}

function handleDocumentKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape') return
  if (isWideViewport.value || !isInspectorOpen.value) return
  event.preventDefault()
  void closeInspector()
}

function syncWideViewport(event: MediaQueryListEvent): void {
  isWideViewport.value = event.matches
}

onMounted(() => {
  store.ensureStudioInspectorDefault()
  if (typeof window === 'undefined') return
  wideQuery = window.matchMedia(STUDIO_INSPECTOR_DOCK_QUERY)
  isWideViewport.value = wideQuery.matches
  wideQuery.addEventListener('change', syncWideViewport)
  document.addEventListener('keydown', handleDocumentKeydown)
})

onBeforeUnmount(() => {
  wideQuery?.removeEventListener('change', syncWideViewport)
  wideQuery = null
  if (typeof document !== 'undefined') {
    document.removeEventListener('keydown', handleDocumentKeydown)
  }
})
</script>

<template>
  <section
    ref="studioRoot"
    class="relative flex min-h-0 flex-1 overflow-hidden bg-surface-canvas"
    aria-label="Studio Desk"
    data-testid="studio-desk"
  >
    <template v-if="project && selection">
      <div
        class="flex min-h-0 min-w-0 flex-1 overflow-hidden"
        :inert="!isWideViewport && isInspectorOpen ? true : undefined"
      >
        <div class="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <StudioSourceAudio
            ref="sourceAudio"
            :project="project"
            :selection="selection"
            :is-inspector-open="isInspectorOpen"
            @seek="handleWaveformSeek"
            @toggle-inspector="toggleInspector"
          />
          <StudioScoreSurface
            :project="project"
            :selection="selection"
            @select-beat="handleScoreBeatSelect"
            @select-measure="handleMeasureSelect"
          />
        </div>

        <aside
          v-if="isWideViewport"
          id="studio-inspector"
          class="rt-inspector-panel min-h-0 shrink-0 overflow-hidden border-l border-border-subtle bg-surface-default transition-[width] duration-[var(--rt-motion-collapse)] ease-[var(--rt-ease-collapse)]"
          :class="isInspectorOpen ? 'w-[360px]' : 'w-0 border-l-0'"
          :data-collapsed="isInspectorOpen ? 'false' : 'true'"
          :inert="!isInspectorOpen ? true : undefined"
          :aria-hidden="isInspectorOpen ? undefined : 'true'"
          aria-label="Studio Inspector"
          data-testid="studio-inspector-dock"
        >
          <div v-if="isInspectorOpen" class="rt-inspector-inner h-full">
            <StudioInspector
              :project="project"
              :selection="selection"
              @close="closeInspector"
            />
          </div>
        </aside>
      </div>

      <template v-if="!isWideViewport && isInspectorOpen">
        <div
          class="absolute inset-0 z-30 bg-surface-canvas/80"
          aria-hidden="true"
          data-testid="studio-inspector-backdrop"
          @click="closeInspector"
        />
        <aside
          id="studio-inspector"
          ref="drawerPanel"
          class="rt-reveal absolute inset-y-0 right-0 z-40 w-[min(360px,100vw)] border-l border-border-default bg-surface-default shadow-2xl focus-visible:outline-none"
          role="dialog"
          aria-modal="true"
          aria-label="Studio Inspector"
          tabindex="-1"
          data-testid="studio-inspector-drawer"
          @keydown="handleDrawerKeydown"
        >
          <StudioInspector :project="project" :selection="selection" @close="closeInspector" />
        </aside>
      </template>

      <p
        class="sr-only"
        role="status"
        aria-live="polite"
        aria-atomic="true"
        data-testid="studio-selection-status"
      >
        {{ liveStatus }}
      </p>
    </template>

    <div
      v-else-if="store.activeStatus === PROJECT_STATUS.ERROR"
      class="flex min-h-0 flex-1 items-start justify-center p-6"
      data-testid="studio-project-error"
    >
      <div class="w-full max-w-xl">
        <ErrorBanner title="Project could not be opened" :message="activeError">
          <Button size="sm" variant="secondary" @click="store.retryActiveProject()">
            Retry project load
          </Button>
          <Button size="sm" variant="ghost" @click="store.goToLibrary()">Back to library</Button>
        </ErrorBanner>
      </div>
    </div>

    <div
      v-else
      class="flex min-h-0 flex-1 items-center justify-center p-6"
      data-testid="studio-project-loading"
    >
      <p role="status" class="text-sm text-text-secondary">Loading Studio Desk…</p>
    </div>
  </section>
</template>

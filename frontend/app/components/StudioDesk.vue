<script setup lang="ts">
import { onBeforeUnmount, onMounted, computed, nextTick, ref, watch } from 'vue'
import {
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogOverlay,
  AlertDialogPortal,
  AlertDialogRoot,
  AlertDialogTitle,
} from 'reka-ui'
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
import { practiceAudioUrl } from '~/lib/practice-api'
import { LOOP_PLAYBACK_PHASE, type LoopPlaybackPhase } from '~/lib/practice-loop'
import {
  createPracticeTransport,
  type PracticeTransport,
  type PracticeTransportView,
} from '~/lib/practice-transport'
import { formatPlaybackSpeed, type PlaybackSpeed } from '~/lib/practice-speed'
import { copyPocketEqSettings } from '~/lib/audio/pocket-eq'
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
const PRACTICE_AUDIO_CACHE_BUST_PARAM = 'generation'
const INSPECTOR_UNMOUNT_FALLBACK_MS = 400

const store = usePracticeStore()
const studioRoot = ref<HTMLElement | null>(null)
const drawerPanel = ref<HTMLElement | null>(null)
const sourceAudio = ref<InstanceType<typeof StudioSourceAudio> | null>(null)
const isWideViewport = ref(
  typeof window === 'undefined' ? true : window.matchMedia(STUDIO_INSPECTOR_DOCK_QUERY).matches,
)
const selection = ref<StudioSelection | null>(null)
const transportView = ref<PracticeTransportView | null>(null)
const isInspectorContentMounted = ref(
  isWideViewport.value && store.isStudioInspectorOpen === true,
)
const liveStatus = ref('')
let transport: PracticeTransport | null = null
let playbackFrame: number | null = null
let seekRevision = 0
let previousLoopPhase: LoopPlaybackPhase | null = null
let wideQuery: MediaQueryList | null = null
let inspectorUnmountTimer: ReturnType<typeof setTimeout> | null = null

const project = computed<PracticeProject | null>(() => store.displayedProject)
const isInspectorOpen = computed(() => store.isStudioInspectorOpen === true)
const activeError = computed(() => store.activeError?.message ?? 'The project could not be opened.')

function describeSelection(): string {
  if (!selection.value) return ''
  return `Selected ${formatStudioSelection(selection.value)} at Source Time ${formatStudioSourceClock(selection.value.sourceSeconds)}.`
}

function announceSelection(): void {
  liveStatus.value = describeSelection()
}

function cancelPlaybackFrame(): void {
  if (playbackFrame === null || typeof cancelAnimationFrame === 'undefined') return
  cancelAnimationFrame(playbackFrame)
  playbackFrame = null
}

function syncSelectionFromTransport(): void {
  const current = project.value
  if (!current || !transport) return
  const sourceSeconds = transport.tick()
  selection.value = resolveStudioSelectionAtSource(current, sourceSeconds)
}

function playbackFrameStep(): void {
  playbackFrame = null
  if (!transport || transport.view.status !== 'ready' || transport.view.playback !== 'playing') {
    return
  }
  syncSelectionFromTransport()
  const currentPhase = transport?.view.loopPhase ?? null
  if (
    currentPhase === LOOP_PLAYBACK_PHASE.LOOP
    && previousLoopPhase === LOOP_PLAYBACK_PHASE.PRE_ROLL
  ) {
    liveStatus.value = 'Pre-roll finished. Repeating the Loop Region.'
  }
  previousLoopPhase = currentPhase
  if (
    transport?.view.status === 'ready'
    && transport.view.playback === 'playing'
    && typeof requestAnimationFrame !== 'undefined'
  ) {
    playbackFrame = requestAnimationFrame(playbackFrameStep)
  }
}

function startPlaybackFrames(): void {
  if (playbackFrame !== null || typeof requestAnimationFrame === 'undefined') return
  playbackFrame = requestAnimationFrame(playbackFrameStep)
}

function disposeTransport(): void {
  cancelPlaybackFrame()
  transport?.dispose()
  transport = null
  transportView.value = null
  previousLoopPhase = null
}

watch(
  [() => project.value?.id, () => store.sourceAudioGeneration],
  () => {
    disposeTransport()
    const current = project.value
    if (!current) {
      selection.value = null
      liveStatus.value = ''
      return
    }
    const firstMeasure = current.importedTab.measures[0]
    selection.value = resolveStudioSelectionAtMeasure(current, firstMeasure?.index ?? 0)
    announceSelection()
    let previousPlayback: PracticeTransportView['playback'] = 'stopped'
    let previousEngineMode: PracticeTransportView['engineMode'] = null
    const baseAudioUrl = practiceAudioUrl(store.apiBase, current.id)
    const audioUrl =
      store.sourceAudioGeneration > 0
        ? `${baseAudioUrl}?${PRACTICE_AUDIO_CACHE_BUST_PARAM}=${store.sourceAudioGeneration}`
        : baseAudioUrl
    const controller = createPracticeTransport(
      audioUrl,
      current.id,
      {
        durationSeconds: current.sourceAudio.durationSec,
        startSeconds: 0,
        onSnapshot: (snapshot) => {
          if (transport !== controller) return
          transportView.value = controller.view
          if (snapshot.status === 'unavailable') {
            previousPlayback = snapshot.playback
            previousEngineMode = snapshot.engineMode
            cancelPlaybackFrame()
            liveStatus.value = snapshot.message ?? 'Audio playback is unavailable in this browser.'
            return
          }
          if (
            snapshot.engineMode === 'compatibility'
            && previousEngineMode !== 'compatibility'
            && snapshot.compatibilityNotice
          ) {
            liveStatus.value = snapshot.compatibilityNotice
          }
          if (snapshot.status === 'ready' && snapshot.playback === 'playing') {
            startPlaybackFrames()
          }
          if (previousPlayback === 'playing' && snapshot.playback === 'paused') {
            cancelPlaybackFrame()
            if (project.value) {
              selection.value = resolveStudioSelectionAtSource(project.value, snapshot.sourceSeconds)
            }
            liveStatus.value = `Paused at Source Time ${formatStudioSourceClock(snapshot.sourceSeconds)}.`
          }
          previousPlayback = snapshot.playback
          previousEngineMode = snapshot.engineMode
        },
      },
    )
    transport = controller
    transportView.value = controller.view
    previousLoopPhase = null
    void controller.setPocketEq(copyPocketEqSettings(store.pocketEq))
    void controller.setLoopPlayback(store.loopPlaybackConfig)
    void controller.initialize()
  },
  { immediate: true },
)

watch(
  () => store.alignmentDraft,
  () => {
    const current = project.value
    if (!current || !selection.value) return
    selectAndSeek(resolveStudioSelectionAtScoreBeat(current, selection.value.scoreBeat))
  },
  { deep: true },
)

watch(
  () => store.loopPlaybackConfig,
  (config) => {
    void transport?.setLoopPlayback(config)
  },
  { deep: true },
)

watch(
  () => store.pocketEq,
  (settings) => {
    void transport?.setPocketEq(copyPocketEqSettings(settings))
  },
  { deep: true },
)

watch(
  () => project.value?.importedTab.sourceSha256,
  () => {
    const current = project.value
    if (!current || !selection.value) return
    selectAndSeek(resolveStudioSelectionAtScoreBeat(current, selection.value.scoreBeat))
  },
)

function handlePendingReplacementOpenChange(isNextOpen: boolean): void {
  if (!isNextOpen) store.cancelPendingReplacement()
}

function cancelInspectorUnmount(): void {
  if (inspectorUnmountTimer === null) return
  clearTimeout(inspectorUnmountTimer)
  inspectorUnmountTimer = null
}

function finishInspectorCollapse(): void {
  cancelInspectorUnmount()
  if (!isInspectorOpen.value) isInspectorContentMounted.value = false
}

function handleInspectorDockTransitionEnd(event: TransitionEvent): void {
  if (event.target !== event.currentTarget || event.propertyName !== 'width') return
  finishInspectorCollapse()
}

watch(
  [isWideViewport, isInspectorOpen],
  async ([wide, open]) => {
    cancelInspectorUnmount()
    if (wide && open) {
      isInspectorContentMounted.value = true
      return
    }
    if (!wide) {
      isInspectorContentMounted.value = false
      if (open) {
        await nextTick()
        drawerPanel.value?.focus()
      }
      return
    }
    if (!isInspectorContentMounted.value) return
    inspectorUnmountTimer = setTimeout(finishInspectorCollapse, INSPECTOR_UNMOUNT_FALLBACK_MS)
  },
  { immediate: true },
)

async function seekTransport(sourceSeconds: number): Promise<void> {
  const controller = transport
  if (!controller) return
  const revision = ++seekRevision
  await controller.seek(sourceSeconds)
  if (transport !== controller || revision !== seekRevision) return
  transportView.value = controller.view
  const current = project.value
  if (current) {
    selection.value = resolveStudioSelectionAtSource(current, controller.view.sourceSeconds)
  }
  if (controller.view.status === 'ready' && controller.view.playback === 'playing') {
    startPlaybackFrames()
  } else {
    cancelPlaybackFrame()
  }
  announceSelection()
}

function selectAndSeek(next: StudioSelection): void {
  if (!transport || transport.view.status === 'unavailable') return
  selection.value = next
  announceSelection()
  void seekTransport(next.sourceSeconds)
}

function handleWaveformSeek(sourceSeconds: number): void {
  const current = project.value
  if (!current) return
  if (!transport || transport.view.status === 'unavailable') return
  if (store.isSyncMode && selection.value) {
    const isPinned = store.pinSelectedBeat(selection.value.scoreBeat, sourceSeconds)
    if (isPinned) {
      const updated = project.value
      if (updated) {
        selectAndSeek(resolveStudioSelectionAtSource(updated, sourceSeconds))
        return
      }
    }
  }
  selectAndSeek(resolveStudioSelectionAtSource(current, sourceSeconds))
}

function handleScoreBeatSelect(scoreBeat: number): void {
  const current = project.value
  if (!current) return
  if (store.loopScorePickTarget) {
    const side = store.loopScorePickTarget
    store.applyLoopScorePick(scoreBeat)
    const region = store.loopRegion
    if (region) {
      const beat = side === 'start' ? region.startBeat : region.endBeat
      liveStatus.value = `Loop Region ${side} set to Beat ${formatLoopBeatForStatus(beat)}.`
    }
    return
  }
  selectAndSeek(resolveStudioSelectionAtScoreBeat(current, scoreBeat))
}

function formatLoopBeatForStatus(beat: { numerator: number; denominator: number }): string {
  return beat.denominator === 1 ? String(beat.numerator) : `${beat.numerator}/${beat.denominator}`
}

function handleMeasureSelect(measureIndex: number): void {
  const current = project.value
  if (!current) return
  selectAndSeek(resolveStudioSelectionAtMeasure(current, measureIndex))
}

async function togglePlayback(): Promise<void> {
  const controller = transport
  const current = project.value
  if (!controller) return
  await controller.togglePlayback()
  if (transport !== controller) return
  transportView.value = controller.view
  const view = controller.view
  if (current && view.status === 'ready') {
    if (view.playback === 'playing') {
      selection.value = resolveStudioSelectionAtSource(current, view.sourceSeconds)
      previousLoopPhase = view.loopPhase
      liveStatus.value = view.loopPhase === LOOP_PLAYBACK_PHASE.PRE_ROLL
        ? `Playing Loop Region Pre-roll from Source Time ${formatStudioSourceClock(view.sourceSeconds)}.`
        : `Playing from Source Time ${formatStudioSourceClock(view.sourceSeconds)}.`
      startPlaybackFrames()
    } else {
      cancelPlaybackFrame()
      selection.value = resolveStudioSelectionAtSource(current, view.sourceSeconds)
      liveStatus.value = `Paused at Source Time ${formatStudioSourceClock(view.sourceSeconds)}.`
    }
  } else if (view.status === 'unavailable') {
    cancelPlaybackFrame()
    liveStatus.value = view.message ?? 'Audio playback is unavailable in this browser.'
  }
}

async function changePlaybackSpeed(speed: PlaybackSpeed): Promise<void> {
  const controller = transport
  if (!controller) return
  await controller.setPlaybackSpeed(speed)
  if (transport !== controller) return
  transportView.value = controller.view
  liveStatus.value = `Playback Speed ${formatPlaybackSpeed(speed)}.`
}

async function stopPlayback(): Promise<void> {
  const controller = transport
  const current = project.value
  if (!controller) return
  await controller.stop()
  if (transport !== controller) return
  previousLoopPhase = null
  transportView.value = controller.view
  cancelPlaybackFrame()
  const view = controller.view
  if (current && view.status === 'ready') {
    selection.value = resolveStudioSelectionAtSource(current, view.sourceSeconds)
    liveStatus.value = `Stopped at Source Time ${formatStudioSourceClock(view.sourceSeconds)}.`
  }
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

function isTextEntryTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  if (target instanceof HTMLElement && target.isContentEditable) return true
  return target.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]') !== null
}

function handleDocumentKeydown(event: KeyboardEvent): void {
  if (store.activeReplacementKind !== null || store.pendingReplacementKind !== null) return
  if (event.key === 'Escape') {
    if (store.loopScorePickTarget !== null && store.activeTransportPopover === null) {
      event.preventDefault()
      store.clearLoopScorePick()
      liveStatus.value = 'Loop Region score pick cancelled.'
      return
    }
    if (store.activeTransportPopover !== null) return
    if (isWideViewport.value || !isInspectorOpen.value) return
    event.preventDefault()
    void closeInspector()
    return
  }
  if (event.code !== 'Space' && event.key !== ' ') return
  if (event.altKey || event.ctrlKey || event.metaKey) return
  if (store.activeTransportPopover !== null) return
  if (store.loopScorePickTarget !== null) return
  if (isTextEntryTarget(event.target)) return
  if (event.target instanceof Element && event.target.closest('[role="dialog"]')) return
  if (
    event.target instanceof Element
    && event.target.closest(
      'button, a[href], summary, [role="button"], [role="checkbox"], [role="link"], ' +
      '[role="menuitem"], [role="option"], [role="radio"], [role="switch"]',
    )
  ) {
    return
  }
  event.preventDefault()
  if (event.repeat) return
  void togglePlayback()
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
  disposeTransport()
  cancelInspectorUnmount()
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
        <div class="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <StudioSourceAudio
            ref="sourceAudio"
            :project="project"
            :selection="selection"
            :waveform-peaks="transportView?.waveformPeaks"
            :is-inspector-open="isInspectorOpen"
            @seek="handleWaveformSeek"
            @toggle-inspector="toggleInspector"
            @replace-audio="store.requestFileReplacement('audio')"
          />
          <StudioScoreSurface
            :project="project"
            :selection="selection"
            @select-beat="handleScoreBeatSelect"
            @select-measure="handleMeasureSelect"
            @replace-tab="store.requestFileReplacement('tab')"
          />
          <StudioTransportBar
            v-if="transportView"
            :project="project"
            :status="transportView.status"
            :playback="transportView.playback"
            :source-seconds="selection.sourceSeconds"
            :duration-seconds="transportView.durationSeconds"
            :selection="selection"
            :message="transportView.message"
            :playback-speed="transportView.playbackSpeed"
            :engine-mode="transportView.engineMode"
            :compatibility-notice="transportView.compatibilityNotice"
            :can-play="transportView.canPlay"
            :can-stop="transportView.canStop"
            :loop-phase="transportView.loopPhase"
            :loop-wrap-count="transportView.loopWrapCount"
            @toggle-play="togglePlayback"
            @stop="stopPlayback"
            @change-speed="changePlaybackSpeed"
          />
        </div>

        <aside
          v-if="isWideViewport"
          id="studio-inspector"
          class="rt-inspector-panel min-h-0 shrink-0 overflow-hidden border-l border-border-hardware bg-surface-hardware transition-[width] duration-[var(--rt-motion-collapse)] ease-[var(--rt-ease-collapse)]"
          :class="isInspectorOpen ? 'w-[340px]' : 'w-0 border-l-0'"
          :data-collapsed="isInspectorOpen ? 'false' : 'true'"
          :inert="!isInspectorOpen ? true : undefined"
          :aria-hidden="isInspectorOpen ? undefined : 'true'"
          aria-label="Studio Inspector"
          data-testid="studio-inspector-dock"
          @transitionend="handleInspectorDockTransitionEnd"
        >
          <div v-if="isInspectorContentMounted" class="rt-inspector-inner h-full">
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
          class="rt-reveal absolute inset-y-0 right-0 z-40 w-[min(360px,calc(100vw-30px))] border-l border-border-hardware bg-surface-hardware text-text-on-hardware shadow-2xl"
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

    <ReplaceProjectFileDialog
      v-if="store.activeReplacementKind"
      :kind="store.activeReplacementKind"
      @close="store.cancelActiveReplacement()"
    />

    <AlertDialogRoot
      :open="store.pendingReplacementKind !== null"
      @update:open="handlePendingReplacementOpenChange"
    >
      <AlertDialogPortal>
        <AlertDialogOverlay class="rt-dialog-overlay fixed inset-0 z-50" />
        <AlertDialogContent
          class="rt-dialog-frame rt-dialog-surface w-[min(calc(100vw-2rem),440px)]"
          data-testid="replace-dirty-dialog"
        >
          <div class="rt-dialog-header">
            <AlertDialogTitle class="rt-dialog-title">
              Unsaved Sync Map edits
            </AlertDialogTitle>
            <AlertDialogDescription class="rt-dialog-description">
              Save or discard your unsaved Sync Map changes before replacing project files. Cancel keeps your edits without starting a replacement.
            </AlertDialogDescription>
          </div>
          <div class="rt-dialog-footer">
            <Button
              variant="secondary"
              size="md"
              :disabled="store.isSavingAlignment"
              data-testid="replace-dirty-cancel"
              @click="store.cancelPendingReplacement()"
            >
              Cancel
            </Button>
            <Button
              variant="secondary"
              size="md"
              :disabled="store.isSavingAlignment"
              data-testid="replace-dirty-discard"
              @click="store.confirmDiscardPendingReplacement()"
            >
              Discard changes
            </Button>
            <Button
              variant="primary"
              size="md"
              :loading="store.isSavingAlignment"
              data-testid="replace-dirty-save"
              @click="void store.confirmSavePendingReplacement()"
            >
              Save Sync Map
            </Button>
          </div>
        </AlertDialogContent>
      </AlertDialogPortal>
    </AlertDialogRoot>
  </section>
</template>

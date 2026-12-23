<script setup lang="ts">
import { Info, Repeat, Trash2 } from 'lucide-vue-next'
import { computed, nextTick, ref, watch } from 'vue'
import { formatRational } from '~/lib/practice'
import type { PracticeProject } from '~/lib/practice-schemas'
import { rationalToNumber } from '~/lib/practice-rational'
import {
  LOOP_MODES,
  type LoopMarkerSide,
  type LoopMode,
} from '~/lib/practice-loop'
import { formatStudioSourceClock, type StudioSelection } from '~/lib/studio-timeline'
import { usePracticeStore } from '~/stores/practice'

const props = defineProps<{
  project: PracticeProject
  selection: StudioSelection
}>()

const DECIMAL_PLACES = 9
const HIGHEST_DECIMAL_PLACES = 10 ** DECIMAL_PLACES
const END_BOUND_DATA_VALUE = 'end'
const FIRST_OPTION_OFFSET = 0
const HOME_KEY = 'Home'
const END_KEY = 'End'

const store = usePracticeStore()
const startDraft = ref('')
const endDraft = ref('')

const measures = computed(() => props.project.importedTab.measures)
const currentMode = computed<LoopMode>(() => store.loopRegion?.mode ?? LOOP_MODES.MEASURE)
const currentMeasureRange = computed(() => store.measureLoopRange ?? {
  startMeasureIndex: props.selection.measureIndex,
  endMeasureIndex: props.selection.measureIndex,
})
const bounds = computed(() => (
  store.resolvedLoop?.isValid ? store.resolvedLoop.bounds : null
))
const modeOptions = [
  { value: LOOP_MODES.MEASURE, label: 'Measure' },
  { value: LOOP_MODES.FREE, label: 'Free' },
] as const

const inputClass =
  'h-8 w-full rounded-[var(--rt-radius-sm)] border border-border-default bg-surface-raised px-2 text-xs text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus'
const labelClass = 'block text-small font-medium text-text-secondary'

function decimalForBeat(beat: { numerator: number; denominator: number }): string {
  const value = Math.round(rationalToNumber(beat) * HIGHEST_DECIMAL_PLACES) / HIGHEST_DECIMAL_PLACES
  return String(Number(value.toFixed(DECIMAL_PLACES)))
}

watch(
  () => [store.loopRegion?.startBeat.numerator, store.loopRegion?.startBeat.denominator],
  () => {
    startDraft.value = store.loopRegion ? decimalForBeat(store.loopRegion.startBeat) : ''
  },
  { immediate: true },
)

watch(
  () => [store.loopRegion?.endBeat.numerator, store.loopRegion?.endBeat.denominator],
  () => {
    endDraft.value = store.loopRegion ? decimalForBeat(store.loopRegion.endBeat) : ''
  },
  { immediate: true },
)

function chooseMode(mode: LoopMode): void {
  store.setLoopMode(mode, {
    measureIndex: props.selection.measureIndex,
    scoreBeat: props.selection.scoreBeat,
  })
}

function handleModeOptionKeydown(event: KeyboardEvent, index: number): void {
  const optionCount = modeOptions.length
  let nextIndex: number | null = null
  if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
    nextIndex = (index + 1) % optionCount
  } else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
    nextIndex = (index - 1 + optionCount) % optionCount
  } else if (event.key === HOME_KEY) {
    nextIndex = FIRST_OPTION_OFFSET
  } else if (event.key === END_KEY) {
    nextIndex = optionCount - 1
  }
  if (nextIndex === null) return
  event.preventDefault()
  const nextOption = modeOptions[nextIndex]
  if (!nextOption) return
  chooseMode(nextOption.value)
  const group = (event.currentTarget as HTMLElement).parentElement
  void nextTick(() => {
    group?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[nextIndex]?.focus()
  })
}

function handleMeasureStartChange(event: Event): void {
  const value = Number((event.target as HTMLSelectElement).value)
  const end = store.measureLoopRange?.endMeasureIndex ?? value
  store.setLoopMeasureRange(value, Math.max(value, end))
}

function handleMeasureEndChange(event: Event): void {
  const value = Number((event.target as HTMLSelectElement).value)
  const start = store.measureLoopRange?.startMeasureIndex ?? value
  store.setLoopMeasureRange(Math.min(start, value), value)
}

function commitFreeDraft(bound: LoopMarkerSide): void {
  const raw = (bound === 'start' ? startDraft.value : endDraft.value).trim()
  if (raw === '') {
    startDraft.value = store.loopRegion ? decimalForBeat(store.loopRegion.startBeat) : ''
    endDraft.value = store.loopRegion ? decimalForBeat(store.loopRegion.endBeat) : ''
    return
  }
  const value = Number(raw)
  if (!Number.isFinite(value)) return
  store.setFreeLoopBound(bound, value)
}

function handleFreeDraftKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Enter') return
  event.preventDefault()
  const bound = (event.currentTarget as HTMLInputElement).dataset.bound === END_BOUND_DATA_VALUE
    ? 'end'
    : 'start'
  commitFreeDraft(bound)
}

function handleScorePick(side: LoopMarkerSide): void {
  const isStartingPick = store.loopScorePickTarget !== side
  store.startLoopScorePick(side, {
    measureIndex: props.selection.measureIndex,
    scoreBeat: props.selection.scoreBeat,
  })
  if (isStartingPick) store.setActiveTransportPopover(null)
}
</script>

<template>
  <div
    class="rt-loop flex flex-col gap-3 p-3 text-xs"
    data-testid="studio-loop-popover"
  >
    <div class="flex items-center justify-between gap-2">
      <div class="flex items-center gap-1.5">
        <Icon :icon="Repeat" :size="16" class="text-accent" />
        <p class="text-small font-semibold uppercase tracking-[0.08em] text-text-secondary">
          Loop Region
        </p>
      </div>
      <button
        type="button"
        role="switch"
        :aria-checked="store.isLoopEnabled"
        aria-label="Enable looping"
        data-testid="studio-loop-enabled"
        class="inline-flex h-7 min-w-14 cursor-pointer items-center justify-center rounded-[var(--rt-radius-pill)] border px-2.5 text-xs font-medium transition-colors duration-[var(--rt-motion-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        :class="store.isLoopEnabled
          ? 'border-accent bg-accent/15 text-accent'
          : 'border-border-default bg-surface-raised text-text-secondary hover:border-border-strong'"
        @click="store.setLoopEnabled(!store.isLoopEnabled, selection.measureIndex)"
      >
        {{ store.isLoopEnabled ? 'On' : 'Off' }}
      </button>
    </div>

    <div>
      <p id="studio-loop-mode-label" class="mb-1.5 text-small font-medium text-text-secondary">Mode</p>
      <div
        role="radiogroup"
        aria-labelledby="studio-loop-mode-label"
        class="grid grid-cols-2 gap-1 rounded-[var(--rt-radius-md)] border border-border-subtle bg-surface-sunken p-0.5"
        data-testid="studio-loop-mode-group"
      >
        <button
          v-for="(option, index) in modeOptions"
          :key="option.value"
          type="button"
          role="radio"
          :aria-checked="currentMode === option.value"
          :tabindex="currentMode === option.value ? 0 : -1"
          :data-testid="`studio-loop-mode-${option.value}`"
          class="h-7 cursor-pointer rounded-[var(--rt-radius-sm)] text-xs font-medium transition-colors duration-[var(--rt-motion-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          :class="currentMode === option.value
            ? 'bg-surface-overlay text-text-primary shadow-sm'
            : 'text-text-muted hover:text-text-primary'"
          @click="chooseMode(option.value)"
          @keydown="handleModeOptionKeydown($event, index)"
        >
          {{ option.label }}
        </button>
      </div>
    </div>

    <div v-if="currentMode === LOOP_MODES.MEASURE" class="flex flex-col gap-2" data-testid="studio-loop-measure-fields">
      <div class="grid grid-cols-2 gap-2">
        <div>
          <label for="studio-loop-measure-start" :class="labelClass">Start Measure</label>
          <select
            id="studio-loop-measure-start"
            :value="currentMeasureRange.startMeasureIndex"
            :class="inputClass"
            class="mt-1"
            data-testid="studio-loop-measure-start"
            @change="handleMeasureStartChange"
          >
            <option v-for="measure in measures" :key="measure.index" :value="measure.index">
              Measure {{ measure.index + 1 }}
            </option>
          </select>
        </div>
        <div>
          <label for="studio-loop-measure-end" :class="labelClass">End Measure</label>
          <select
            id="studio-loop-measure-end"
            :value="currentMeasureRange.endMeasureIndex"
            :class="inputClass"
            class="mt-1"
            data-testid="studio-loop-measure-end"
            @change="handleMeasureEndChange"
          >
            <option v-for="measure in measures" :key="measure.index" :value="measure.index">
              Measure {{ measure.index + 1 }}
            </option>
          </select>
        </div>
      </div>
      <Button
        size="sm"
        variant="secondary"
        data-testid="studio-loop-selected-measure"
        @click="store.setLoopMeasureRange(selection.measureIndex, selection.measureIndex)"
      >
        Loop selected Measure (Measure {{ selection.measureIndex + 1 }})
      </Button>
    </div>

    <div v-else class="flex flex-col gap-2" data-testid="studio-loop-free-fields">
      <div class="grid grid-cols-2 gap-2">
        <NumberField
          id="studio-loop-free-start"
          label="Start Beat"
          input-mode="decimal"
          step="any"
          :model-value="startDraft"
          data-bound="start"
          data-testid="studio-loop-free-start"
          @update:model-value="startDraft = $event"
          @change="commitFreeDraft('start')"
          @keydown="handleFreeDraftKeydown"
        />
        <NumberField
          id="studio-loop-free-end"
          label="End Beat"
          input-mode="decimal"
          step="any"
          :model-value="endDraft"
          data-bound="end"
          data-testid="studio-loop-free-end"
          @update:model-value="endDraft = $event"
          @change="commitFreeDraft('end')"
          @keydown="handleFreeDraftKeydown"
        />
      </div>
      <div class="grid grid-cols-2 gap-2">
        <Button
          size="sm"
          variant="secondary"
          data-testid="studio-loop-set-start-from-playhead"
          @click="store.setFreeLoopBoundFromSource('start', selection.sourceSeconds)"
        >
          Start at playhead
        </Button>
        <Button
          size="sm"
          variant="secondary"
          data-testid="studio-loop-set-end-from-playhead"
          @click="store.setFreeLoopBoundFromSource('end', selection.sourceSeconds)"
        >
          End at playhead
        </Button>
      </div>
      <div class="grid grid-cols-2 gap-2">
        <Button
          size="sm"
          variant="secondary"
          :pressed="store.loopScorePickTarget === 'start'"
          data-testid="studio-loop-pick-start-on-score"
          @click="handleScorePick('start')"
        >
          Pick Start on score
        </Button>
        <Button
          size="sm"
          variant="secondary"
          :pressed="store.loopScorePickTarget === 'end'"
          data-testid="studio-loop-pick-end-on-score"
          @click="handleScorePick('end')"
        >
          Pick End on score
        </Button>
      </div>
      <p v-if="store.loopRegion" class="rt-numeric text-small text-text-muted" data-testid="studio-loop-exact-bounds">
        Exact Beats: {{ formatRational(store.loopRegion.startBeat) }} → {{ formatRational(store.loopRegion.endBeat) }}
      </p>
    </div>

    <div class="rounded-[var(--rt-radius-md)] border border-border-subtle bg-surface-sunken px-2.5 py-2" data-testid="studio-loop-bounds-summary">
      <p class="text-small text-text-secondary" data-testid="studio-loop-bounds-readout">
        <span v-if="store.loopRegion">
          Beat {{ formatRational(store.loopRegion.startBeat) }} → {{ formatRational(store.loopRegion.endBeat) }}
        </span>
        <span v-else>No Loop Region set</span>
      </p>
      <p v-if="bounds" class="rt-numeric mt-0.5 text-small text-text-primary" data-testid="studio-loop-source-bounds">
        Source {{ formatStudioSourceClock(bounds.startSeconds) }} → {{ formatStudioSourceClock(bounds.endSeconds) }}
      </p>
    </div>

    <div class="flex flex-col gap-1.5 border-t border-border-subtle pt-2.5">
      <div class="flex items-center justify-between gap-2">
        <label for="studio-loop-pre-roll-toggle" class="text-xs font-medium text-text-primary">Pre-roll</label>
        <button
          id="studio-loop-pre-roll-toggle"
          type="button"
          role="switch"
          :aria-checked="store.isPreRollEnabled"
          data-testid="studio-loop-pre-roll"
          class="inline-flex h-7 min-w-14 cursor-pointer items-center justify-center rounded-[var(--rt-radius-pill)] border px-2.5 text-xs font-medium transition-colors duration-[var(--rt-motion-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          :class="store.isPreRollEnabled
            ? 'border-accent bg-accent/15 text-accent'
            : 'border-border-default bg-surface-raised text-text-secondary hover:border-border-strong'"
          @click="store.setPreRollEnabled(!store.isPreRollEnabled)"
        >
          {{ store.isPreRollEnabled ? 'On' : 'Off' }}
        </button>
      </div>
      <p class="text-small text-text-muted">
        Plays one Measure before the loop once on entry, then loops without replaying it.
      </p>
      <p v-if="bounds" class="rt-numeric text-small text-text-secondary" data-testid="studio-loop-pre-roll-context">
        <template v-if="store.isPreRollEnabled && bounds.hasPreRollContext">
          Entry Pre-roll: Source {{ formatStudioSourceClock(bounds.preRollStartSeconds) }} → {{ formatStudioSourceClock(bounds.startSeconds) }}
        </template>
        <template v-else-if="store.isPreRollEnabled">
          Entry Pre-roll omitted: no context before loop start
        </template>
        <template v-else>
          Pre-roll is off; entry starts at loop start or current position.
        </template>
      </p>
    </div>

    <p
      v-if="store.loopNotice"
      class="flex items-start gap-1.5 rounded-[var(--rt-radius-sm)] border border-border-default bg-surface-sunken px-2 py-1.5 text-small text-text-primary"
      data-testid="studio-loop-popover-notice"
    >
      <Icon :icon="Info" :size="16" class="mt-px shrink-0 text-text-muted" />
      <span>{{ store.loopNotice }}</span>
    </p>

    <div class="flex justify-end">
      <Button
        size="sm"
        variant="ghost"
        :disabled="!store.loopRegion"
        data-testid="studio-loop-clear"
        @click="store.clearLoop()"
      >
        <Icon :icon="Trash2" :size="16" />
        Clear Loop Region
      </Button>
    </div>
  </div>
</template>

<style scoped>
.rt-loop {
  color: var(--rt-text-on-hardware);
  font-family: var(--rt-font-display);
}

.rt-loop :deep(.text-accent),
.rt-loop :deep(.text-text-primary) {
  color: var(--rt-text-on-hardware);
}

.rt-loop :deep(.text-text-secondary) {
  color: var(--rt-text-on-hardware-muted);
}

.rt-loop :deep(.text-text-muted) {
  color: var(--rt-text-on-hardware-muted);
}

.rt-loop :deep(p),
.rt-loop :deep(label) {
  font-family: var(--rt-font-display);
}

.rt-loop > div:first-child p {
  color: var(--rt-text-on-hardware-muted);
  font-family: var(--rt-font-mono);
  font-size: var(--rt-text-micro);
  letter-spacing: 0.06em;
}

.rt-loop > div:first-child :deep(svg) {
  color: var(--rt-accent-fill);
}

.rt-loop :deep(button) {
  height: 30px;
  border: 1px solid var(--rt-border-hardware);
  border-radius: 4px;
  background: var(--rt-surface-hardware-raised);
  color: var(--rt-text-on-hardware);
  font-family: var(--rt-font-display);
  font-size: var(--rt-text-meta);
  font-weight: 600;
  box-shadow: none;
}

.rt-loop :deep(button:hover:not(:disabled)) {
  border-color: var(--rt-accent-fill);
  background: var(--rt-surface-hardware-overlay);
  color: var(--rt-text-on-hardware);
}

.rt-loop :deep(button:focus-visible) {
  outline: 2px solid var(--rt-focus-on-hardware);
  outline-offset: 2px;
}

.rt-loop :deep(button[aria-checked='true']),
.rt-loop :deep(button[aria-pressed='true']),
.rt-loop :deep(button.border-accent) {
  border-color: var(--rt-accent-fill);
  background: var(--rt-surface-hardware-overlay);
  color: var(--rt-text-on-hardware-accent);
}

.rt-loop :deep(button:disabled) {
  opacity: 0.42;
}

.rt-loop :deep(select),
.rt-loop :deep(input) {
  height: 32px;
  border: 1px solid var(--rt-border-hardware);
  border-radius: 4px;
  background: var(--rt-surface-hardware-raised);
  color: var(--rt-text-on-hardware);
  font-family: var(--rt-font-mono);
  font-size: var(--rt-text-micro);
}

.rt-loop :deep(select:focus-visible),
.rt-loop :deep(input:focus-visible) {
  outline: 2px solid var(--rt-focus-on-hardware);
  outline-offset: 2px;
}

.rt-loop :deep(.rt-field-label) {
  color: var(--rt-text-on-hardware-muted);
  font-family: var(--rt-font-mono);
  font-size: var(--rt-text-tiny);
  font-weight: 600;
  letter-spacing: 0.05em;
  text-transform: uppercase;
}

.rt-loop :deep(.bg-surface-sunken),
.rt-loop :deep(.bg-surface-raised) {
  border-color: var(--rt-border-hardware-subtle);
  background: var(--rt-surface-hardware-raised);
}

.rt-loop :deep(.bg-surface-overlay) {
  background: var(--rt-surface-hardware-overlay);
  color: var(--rt-text-on-hardware);
}

.rt-loop :deep(.border-border-subtle) {
  border-color: var(--rt-border-hardware-subtle);
}

.rt-loop :deep(.border-border-default) {
  border-color: var(--rt-border-hardware);
}

.rt-loop :deep([role='radiogroup']) {
  border-color: var(--rt-border-hardware-subtle);
  background: var(--rt-surface-hardware-raised);
}

.rt-loop :deep([role='radiogroup'] button) {
  height: 28px;
  border: 0;
  background: transparent;
  color: var(--rt-text-on-hardware-muted);
}

.rt-loop :deep([role='radiogroup'] button[aria-checked='true']) {
  background: var(--rt-surface-hardware-overlay);
  color: var(--rt-text-on-hardware);
}
</style>

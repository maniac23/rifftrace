<script setup lang="ts">
import { AlertTriangle, Check, Gauge, Info, Pause, Play, Repeat, SlidersHorizontal, Square } from 'lucide-vue-next'
import { computed, nextTick } from 'vue'
import type { PracticeProject } from '~/lib/practice-schemas'
import { LOOP_PLAYBACK_PHASE, type LoopPlaybackPhase } from '~/lib/practice-loop'
import { TRANSPORT_POPOVERS, usePracticeStore } from '~/stores/practice'
import StudioLoopControls from './StudioLoopControls.vue'
import StudioPocketEqControls from './StudioPocketEqControls.vue'
import {
  formatPocketEqHighCut,
  formatPocketEqLowCut,
  formatPocketEqMidGain,
} from '~/lib/audio/pocket-eq'
import type {
  PracticeTransportEngineMode,
  PracticeTransportPlayback,
  PracticeTransportStatus,
} from '~/lib/practice-transport'
import {
  formatPlaybackSpeed,
  PLAYBACK_SPEED_OPTIONS,
  type PlaybackSpeed,
} from '~/lib/practice-speed'
import {
  formatStudioSelection,
  formatStudioSourceClock,
  formatStudioTime,
  type StudioSelection,
} from '~/lib/studio-timeline'

const props = defineProps<{
  project: PracticeProject
  status: PracticeTransportStatus
  playback: PracticeTransportPlayback
  sourceSeconds: number
  durationSeconds: number
  selection: StudioSelection
  message: string | null
  playbackSpeed: PlaybackSpeed
  engineMode: PracticeTransportEngineMode | null
  compatibilityNotice: string | null
  canPlay: boolean
  canStop: boolean
  loopPhase?: LoopPlaybackPhase | null
  loopWrapCount?: number
}>()

const emit = defineEmits<{
  'toggle-play': []
  stop: []
  'change-speed': [speed: PlaybackSpeed]
}>()

const store = usePracticeStore()
const playLabel = computed(() => {
  if (props.playback === 'playing') return 'Pause'
  if (props.playback === 'paused') return 'Resume'
  return 'Play'
})
const playIcon = computed(() => (props.playback === 'playing' ? Pause : Play))
const isLoading = computed(() => props.status === 'idle' || props.status === 'loading')
const isUnavailable = computed(() => props.status === 'unavailable')
const unavailableMessage = computed(
  () => props.message || 'Audio playback is unavailable in this browser.',
)
const speedLabel = computed(() => formatPlaybackSpeed(props.playbackSpeed))
const isSpeedPopoverOpen = computed({
  get: () => store.activeTransportPopover === TRANSPORT_POPOVERS.SPEED,
  set: (isOpen: boolean) => {
    if (isOpen) store.setActiveTransportPopover(TRANSPORT_POPOVERS.SPEED)
    else if (store.activeTransportPopover === TRANSPORT_POPOVERS.SPEED) {
      store.setActiveTransportPopover(null)
    }
  },
})
const isLoopPopoverOpen = computed({
  get: () => store.activeTransportPopover === TRANSPORT_POPOVERS.LOOP,
  set: (isOpen: boolean) => {
    if (isOpen) store.setActiveTransportPopover(TRANSPORT_POPOVERS.LOOP)
    else if (store.activeTransportPopover === TRANSPORT_POPOVERS.LOOP) {
      store.setActiveTransportPopover(null)
    }
  },
})
const isEqPopoverOpen = computed({
  get: () => store.activeTransportPopover === TRANSPORT_POPOVERS.EQ,
  set: (isOpen: boolean) => {
    if (isOpen) store.setActiveTransportPopover(TRANSPORT_POPOVERS.EQ)
    else if (store.activeTransportPopover === TRANSPORT_POPOVERS.EQ) {
      store.setActiveTransportPopover(null)
    }
  },
})
const eqTriggerLabel = computed(() => {
  const status = store.pocketEq.isBypassed ? 'bypassed' : 'active'
  return `Pocket EQ: ${status}, low-cut ${formatPocketEqLowCut(store.pocketEq.lowCutHz)}, mid focus ${formatPocketEqMidGain(store.pocketEq.midGainDb)}, high-cut ${formatPocketEqHighCut(store.pocketEq.highCutHz)}`
})
const loopTriggerLabel = computed(() => {
  if (!store.isLoopEnabled) return 'Loop Region: off'
  if (props.loopPhase === LOOP_PLAYBACK_PHASE.PRE_ROLL) return 'Loop Region: on, playing Pre-roll'
  if (props.loopPhase === LOOP_PLAYBACK_PHASE.LOOP) return 'Loop Region: on, looping'
  return 'Loop Region: on'
})
const loopScorePickHint = computed(() => {
  const target = store.loopScorePickTarget
  if (!target) return null
  return `Click the score to set the Loop Region ${target} Beat. Press Escape to cancel.`
})
const isCompatibilityMode = computed(
  () => props.engineMode === 'compatibility' && props.compatibilityNotice !== null,
)

function handleSpeedPopoverOpen(isOpen: boolean): void {
  isSpeedPopoverOpen.value = isOpen
}

function handleLoopPopoverOpen(isOpen: boolean): void {
  isLoopPopoverOpen.value = isOpen
}

function handleEqPopoverOpen(isOpen: boolean): void {
  isEqPopoverOpen.value = isOpen
}

function selectSpeed(speed: PlaybackSpeed): void {
  emit('change-speed', speed)
  store.setActiveTransportPopover(null)
}

function handleSpeedOptionKeydown(event: KeyboardEvent, index: number): void {
  const optionCount = PLAYBACK_SPEED_OPTIONS.length
  let nextIndex: number | null = null
  if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
    nextIndex = (index + 1) % optionCount
  } else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
    nextIndex = (index - 1 + optionCount) % optionCount
  } else if (event.key === 'Home') {
    nextIndex = 0
  } else if (event.key === 'End') {
    nextIndex = optionCount - 1
  }
  if (nextIndex === null) return
  event.preventDefault()
  const nextOption = PLAYBACK_SPEED_OPTIONS[nextIndex]
  if (!nextOption) return
  emit('change-speed', nextOption.value)
  const group = (event.currentTarget as HTMLElement).parentElement
  void nextTick(() => {
    group?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[nextIndex]?.focus()
  })
}
</script>

<template>
  <section
    class="rt-transport pointer-events-auto absolute bottom-[14px] left-1/2 z-20 -translate-x-1/2"
    aria-label="Practice Transport"
    data-testid="studio-transport"
    :data-loop-enabled="store.isLoopEnabled"
    :data-loop-phase="loopPhase ?? ''"
    :data-loop-wrap-count="loopWrapCount ?? 0"
    :data-eq-bypassed="store.pocketEq.isBypassed"
  >
    <div class="rt-transport__panel" data-testid="studio-transport-bar">
      <div class="rt-transport__row">
        <div class="rt-transport__play-group">
          <Button
            class="rt-transport__play"
            size="md"
            variant="primary"
            :disabled="!canPlay || isUnavailable"
            :aria-label="playLabel"
            aria-keyshortcuts="Space"
            data-testid="studio-transport-play"
            @click="emit('toggle-play')"
          >
            <Icon :icon="playIcon" :size="16" />
            {{ playLabel }}
          </Button>
          <IconButton
            class="rt-transport__stop"
            label="Stop"
            size="md"
            variant="secondary"
            :disabled="!canStop || isUnavailable || isLoading"
            data-testid="studio-transport-stop"
            @click="emit('stop')"
          >
            <Icon :icon="Square" :size="16" />
          </IconButton>
        </div>

        <div class="rt-transport__readouts">
          <div class="rt-transport__readout">
            <span class="rt-transport__label">Source Time</span>
            <span class="rt-transport__value">
              <output class="rt-transport__strong rt-numeric" data-testid="studio-transport-source-time">
                {{ formatStudioSourceClock(sourceSeconds) }}
              </output>
              <span class="rt-transport__small rt-numeric">
                / {{ formatStudioTime(durationSeconds) }}
              </span>
            </span>
          </div>
          <div class="rt-transport__readout rt-transport__readout--score">
            <span class="rt-transport__label">Score</span>
            <span
              class="rt-transport__value rt-transport__score-value rt-numeric"
              data-testid="studio-transport-score-position"
            >
              {{ formatStudioSelection(selection) }}
            </span>
          </div>
        </div>

        <div class="rt-transport__controls">
          <Popover
            :is-open="isEqPopoverOpen"
            label="Pocket EQ"
            side="top"
            align="center"
            content-class="rt-hardware-popover w-[min(280px,calc(100vw-2rem))] p-0"
            @update:open="handleEqPopoverOpen"
          >
            <template #trigger>
              <button
                type="button"
                class="rt-transport__btn"
                :class="{ 'is-active': !store.pocketEq.isBypassed }"
                :disabled="isUnavailable"
                :aria-label="eqTriggerLabel"
                :aria-expanded="isEqPopoverOpen"
                data-testid="studio-eq-trigger"
              >
                <Icon :icon="SlidersHorizontal" :size="16" />
                <span>EQ</span>
              </button>
            </template>
            <StudioPocketEqControls />
          </Popover>

          <Popover
            :is-open="isLoopPopoverOpen"
            label="Loop Region"
            side="top"
            align="center"
            content-class="rt-hardware-popover w-[min(340px,calc(100vw-2rem))] max-h-[min(75vh,660px)] overflow-y-auto p-3"
            @update:open="handleLoopPopoverOpen"
          >
            <template #trigger>
              <button
                type="button"
                class="rt-transport__btn"
                :class="{ 'is-active': store.isLoopEnabled }"
                :disabled="isUnavailable"
                :aria-label="loopTriggerLabel"
                :aria-expanded="isLoopPopoverOpen"
                data-testid="studio-loop-trigger"
              >
                <Icon :icon="Repeat" :size="16" />
                <span>Loop</span>
              </button>
            </template>
            <StudioLoopControls :project="project" :selection="selection" />
          </Popover>

          <Popover
            :is-open="isSpeedPopoverOpen"
            label="Playback Speed"
            side="top"
            content-class="rt-hardware-popover w-[188px] p-1.5"
            @update:open="handleSpeedPopoverOpen"
          >
            <template #trigger>
              <button
                type="button"
                class="rt-transport__btn rt-transport__speed"
                :disabled="isUnavailable"
                :aria-label="`Playback Speed: ${speedLabel}`"
                :aria-expanded="isSpeedPopoverOpen"
                data-testid="studio-speed-trigger"
              >
                <Icon :icon="Gauge" :size="16" />
                <span class="rt-transport__speed-label">Speed</span>
                <strong class="rt-transport__speed-value rt-numeric" data-testid="studio-speed-value">
                  {{ speedLabel }}
                </strong>
              </button>
            </template>
            <p id="studio-speed-title" class="rt-transport__popover-title">Playback Speed</p>
            <div
              role="radiogroup"
              aria-labelledby="studio-speed-title"
              class="rt-transport__speed-options"
              data-testid="studio-speed-popover"
            >
              <button
                v-for="(option, index) in PLAYBACK_SPEED_OPTIONS"
                :key="option.value"
                type="button"
                role="radio"
                :aria-checked="option.value === playbackSpeed ? 'true' : 'false'"
                :tabindex="option.value === playbackSpeed ? 0 : -1"
                :data-testid="`studio-speed-option-${option.value}`"
                class="rt-transport__speed-option"
                :class="{ 'is-selected': option.value === playbackSpeed }"
                @click="selectSpeed(option.value)"
                @keydown="handleSpeedOptionKeydown($event, index)"
              >
                <span class="rt-numeric">{{ option.label }}</span>
                <Icon
                  v-if="option.value === playbackSpeed"
                  :icon="Check"
                  :size="16"
                  class="rt-transport__speed-check"
                />
              </button>
            </div>
          </Popover>

          <kbd class="rt-transport__kbd" aria-hidden="true">Space</kbd>
        </div>
      </div>

      <p
        v-if="store.loopNotice"
        class="rt-transport__status"
        role="status"
        data-testid="studio-loop-notice"
      >
        <Icon :icon="Info" :size="16" class="mt-px shrink-0" />
        <span>{{ store.loopNotice }}</span>
      </p>
      <p
        v-if="loopScorePickHint"
        class="rt-transport__status"
        role="status"
        data-testid="studio-loop-score-pick-status"
      >
        <Icon :icon="Info" :size="16" class="mt-px shrink-0" />
        <span>{{ loopScorePickHint }}</span>
      </p>

      <p
        v-if="isCompatibilityMode"
        class="rt-transport__status"
        role="status"
        data-testid="studio-transport-compatibility"
      >
        <Icon :icon="Info" :size="16" class="mt-px shrink-0 text-accent-fill" />
        <span>{{ compatibilityNotice }}</span>
      </p>

      <p
        v-if="isLoading"
        class="rt-transport__status flex items-center"
        role="status"
        data-testid="studio-transport-loading"
      >
        Preparing source audio…
      </p>
      <p
        v-else-if="isUnavailable"
        class="rt-transport__status rt-transport__status--error"
        role="alert"
        data-testid="studio-transport-unavailable"
      >
        <Icon :icon="AlertTriangle" :size="16" class="mt-px shrink-0" />
        <span>{{ unavailableMessage }}</span>
      </p>
    </div>
  </section>
</template>

<style scoped>
.rt-transport {
  width: min(748px, calc(100% - 28px));
  color: var(--rt-text-on-hardware);
}

.rt-transport__panel {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-height: 58px;
  padding: 8px 12px;
  border: 1px solid var(--rt-border-hardware);
  border-radius: 5px;
  background: var(--rt-surface-hardware);
  color: var(--rt-text-on-hardware);
  box-shadow: var(--rt-shadow-panel);
}

.rt-transport__row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
}

.rt-transport__play-group {
  display: flex;
  flex: none;
  align-items: center;
  gap: 5px;
}

.rt-transport__play {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  height: 40px;
  min-width: 88px;
  padding: 0 12px;
  border: 1px solid transparent;
  border-radius: 4px;
  background: var(--rt-accent-fill);
  color: var(--rt-on-accent);
  font-family: var(--rt-font-display);
  font-size: var(--rt-text-helper);
  font-weight: 700;
  line-height: 1;
  box-shadow: none;
}

.rt-transport__play :deep(svg) {
  fill: currentColor;
}

.rt-transport__play:hover:not(:disabled),
.rt-transport__play:focus-visible {
  border-color: var(--rt-accent-fill-hover);
  background: var(--rt-accent-fill-hover);
  color: var(--rt-on-accent);
}

.rt-transport__play:focus-visible {
  outline-color: var(--rt-focus-on-hardware);
}

.rt-transport__stop {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  padding: 0;
  border: 1px solid var(--rt-border-hardware);
  border-radius: 4px;
  background: transparent;
  color: var(--rt-text-on-hardware);
}

.rt-transport__stop:hover:not(:disabled),
.rt-transport__stop:focus-visible {
  border-color: var(--rt-text-on-hardware-muted);
  background: var(--rt-surface-hardware-raised);
  color: var(--rt-text-on-hardware);
}

.rt-transport__stop:focus-visible {
  outline-color: var(--rt-focus-on-hardware);
}

.rt-transport__readouts {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 14px;
  min-width: 0;
  padding-left: 10px;
  border-left: 1px solid var(--rt-border-hardware-subtle);
}

.rt-transport__readout {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.rt-transport__readout--score {
  padding-left: 14px;
  border-left: 1px solid var(--rt-border-hardware-subtle);
}

.rt-transport__label {
  color: var(--rt-text-on-hardware-muted);
  font-family: var(--rt-font-mono);
  font-size: var(--rt-text-nano);
  font-weight: 600;
  letter-spacing: 0.055em;
  line-height: 1.2;
  text-transform: uppercase;
  white-space: nowrap;
}

.rt-transport__value {
  display: flex;
  align-items: baseline;
  gap: 4px;
  color: var(--rt-text-on-hardware);
  font-family: var(--rt-font-mono);
  font-size: var(--rt-text-meta);
  font-variant-numeric: tabular-nums;
  font-weight: 550;
  line-height: 1.25;
  white-space: nowrap;
}

.rt-transport__strong {
  font-size: var(--rt-text-body);
  font-weight: 650;
  letter-spacing: -0.02em;
}

.rt-transport__small {
  color: var(--rt-text-on-hardware-muted);
  font-size: var(--rt-text-compact);
  font-weight: 500;
}

.rt-transport__score-value {
  font-family: var(--rt-font-mono);
  font-size: var(--rt-text-meta);
  font-weight: 550;
}

.rt-transport__controls {
  display: flex;
  flex: none;
  align-items: center;
  gap: 4px;
}

.rt-transport__btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 32px;
  padding: 0 8px;
  border: 1px solid var(--rt-border-hardware);
  border-radius: 4px;
  background: transparent;
  color: var(--rt-text-on-hardware);
  font-family: var(--rt-font-mono);
  font-size: var(--rt-text-compact);
  font-weight: 600;
  line-height: 1;
  white-space: nowrap;
  transition:
    background-color 120ms ease,
    border-color 120ms ease,
    color 120ms ease;
}

.rt-transport__btn:hover:not(:disabled),
.rt-transport__btn:focus-visible {
  border-color: var(--rt-text-on-hardware-muted);
  background: var(--rt-surface-hardware-raised);
  color: var(--rt-text-on-hardware);
}

.rt-transport__btn.is-active {
  border-color: var(--rt-accent-fill);
  background: var(--rt-surface-hardware-raised);
  color: var(--rt-accent-fill);
}

.rt-transport__btn:focus-visible {
  outline: 2px solid var(--rt-focus-on-hardware);
  outline-offset: 2px;
}

.rt-transport__btn:disabled {
  cursor: not-allowed;
  opacity: 0.45;
}

.rt-transport__speed-value {
  color: var(--rt-accent-fill);
  font-family: var(--rt-font-mono);
  font-size: var(--rt-text-micro);
  font-weight: 650;
}

.rt-transport__kbd {
  display: inline-block;
  margin-left: 2px;
  padding: 3px 5px;
  border: 1px solid var(--rt-border-hardware-subtle);
  border-radius: 3px;
  background: transparent;
  color: var(--rt-text-on-hardware-muted);
  font-family: var(--rt-font-mono);
  font-size: var(--rt-text-nano);
  line-height: 1;
}

.rt-transport__popover-title {
  margin: 0;
  padding: 4px 8px 6px;
  color: var(--rt-text-on-hardware-muted);
  font-family: var(--rt-font-mono);
  font-size: var(--rt-text-tiny);
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.rt-transport__speed-options {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.rt-transport__speed-option {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 6px 8px;
  border: 1px solid transparent;
  border-radius: 4px;
  background: transparent;
  color: var(--rt-text-on-hardware-muted);
  font-family: var(--rt-font-mono);
  font-size: var(--rt-text-micro);
  font-weight: 500;
  text-align: left;
  cursor: pointer;
}

.rt-transport__speed-option::before {
  content: '';
  flex: none;
  width: 7px;
  height: 7px;
  border: 1px solid var(--rt-border-hardware);
  border-radius: 999px;
}

.rt-transport__speed-option:hover {
  border-color: var(--rt-border-hardware);
  background: var(--rt-surface-hardware-raised);
  color: var(--rt-text-on-hardware);
}

.rt-transport__speed-option.is-selected {
  border-color: var(--rt-accent-fill);
  background: var(--rt-surface-hardware-raised);
  color: var(--rt-text-on-hardware);
}

.rt-transport__speed-option.is-selected::before {
  border-color: var(--rt-accent-fill);
  background: var(--rt-accent-fill);
}

.rt-transport__speed-option:focus-visible {
  outline: 2px solid var(--rt-focus-on-hardware);
  outline-offset: 2px;
}

.rt-transport__speed-check {
  margin-left: auto;
  color: var(--rt-accent-fill);
}

.rt-transport__status {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin: 0;
  padding: 0 2px;
  color: var(--rt-text-on-hardware-muted);
  font-size: var(--rt-text-micro);
  line-height: 1.4;
}

.rt-transport__status--error {
  color: var(--rt-text-on-hardware-error);
}

@media (max-width: 639px) {
  .rt-transport {
    bottom: 10px;
    width: calc(100% - 20px);
  }

  .rt-transport__panel {
    min-height: 0;
    padding: 6px 8px;
  }

  .rt-transport__row {
    gap: 6px;
  }

  .rt-transport__play {
    min-width: 68px;
    height: 36px;
  }

  .rt-transport__stop {
    width: 32px;
    height: 32px;
  }

  .rt-transport__readouts {
    order: 3;
    flex-basis: 100%;
    gap: 10px;
    padding-left: 0;
    border-left: 0;
  }

  .rt-transport__readout--score {
    padding-left: 10px;
  }

  .rt-transport__controls {
    margin-left: auto;
  }

  .rt-transport__speed-label,
  .rt-transport__kbd {
    display: none;
  }
}
</style>

<script setup lang="ts">
import { RotateCcw, SlidersHorizontal } from 'lucide-vue-next'
import {
  POCKET_EQ_RANGES,
  formatPocketEqHighCut,
  formatPocketEqLowCut,
  formatPocketEqMidGain,
} from '~/lib/audio/pocket-eq'
import { usePracticeStore } from '~/stores/practice'

const store = usePracticeStore()

interface EqBandDefinition {
  field: 'lowCutHz' | 'midGainDb' | 'highCutHz'
  id: string
  label: string
  range: { min: number; max: number; step: number }
  format: (value: number) => string
  update: (value: number) => void
}

const bands: EqBandDefinition[] = [
  {
    field: 'lowCutHz',
    id: 'studio-eq-low-cut',
    label: 'Low-cut',
    range: POCKET_EQ_RANGES.lowCutHz,
    format: formatPocketEqLowCut,
    update: (value) => store.setPocketEqLowCut(value),
  },
  {
    field: 'midGainDb',
    id: 'studio-eq-mid-gain',
    label: 'Mid focus',
    range: POCKET_EQ_RANGES.midGainDb,
    format: formatPocketEqMidGain,
    update: (value) => store.setPocketEqMidGain(value),
  },
  {
    field: 'highCutHz',
    id: 'studio-eq-high-cut',
    label: 'High-cut',
    range: POCKET_EQ_RANGES.highCutHz,
    format: formatPocketEqHighCut,
    update: (value) => store.setPocketEqHighCut(value),
  },
]

const labelClass = 'text-small font-medium text-text-secondary'
const valueClass = 'rt-numeric text-small text-text-primary'

function handleBandInput(band: EqBandDefinition, event: Event): void {
  band.update(Number((event.target as HTMLInputElement).value))
}
</script>

<template>
  <div
    class="rt-eq flex flex-col gap-3 p-3 text-xs"
    data-testid="studio-eq-popover"
  >
    <div class="flex items-center justify-between gap-2">
      <div class="flex items-center gap-1.5">
        <Icon :icon="SlidersHorizontal" :size="16" class="text-accent" />
        <p class="text-small font-semibold uppercase tracking-[0.08em] text-text-secondary">
          Pocket EQ
        </p>
      </div>
      <button
        type="button"
        role="switch"
        :aria-checked="store.pocketEq.isBypassed"
        aria-label="Bypass Pocket EQ"
        data-testid="studio-eq-bypass"
        class="inline-flex h-7 min-w-16 cursor-pointer items-center justify-center rounded-[var(--rt-radius-pill)] border px-2.5 text-xs font-medium transition-colors duration-[var(--rt-motion-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        :class="store.pocketEq.isBypassed
          ? 'border-border-default bg-surface-sunken text-text-secondary hover:border-border-strong'
          : 'border-accent bg-accent/15 text-accent'"
        @click="store.setPocketEqBypassed(!store.pocketEq.isBypassed)"
      >
        {{ store.pocketEq.isBypassed ? 'Bypassed' : 'Active' }}
      </button>
    </div>

    <div
      v-for="band in bands"
      :key="band.id"
      class="flex flex-col gap-1"
    >
      <div class="flex items-baseline justify-between gap-2">
        <label :for="band.id" :class="labelClass">{{ band.label }}</label>
        <output
          :for="band.id"
          :class="valueClass"
          :data-testid="`${band.id}-value`"
        >
          {{ band.format(store.pocketEq[band.field]) }}
        </output>
      </div>
      <input
        :id="band.id"
        type="range"
        :min="band.range.min"
        :max="band.range.max"
        :step="band.range.step"
        :value="store.pocketEq[band.field]"
        :aria-valuetext="band.format(store.pocketEq[band.field])"
        class="h-6 w-full cursor-pointer accent-accent-fill focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        :data-testid="band.id"
        @input="handleBandInput(band, $event)"
      >
    </div>

    <p class="text-small text-text-muted">
      Session-only listening curve. Does not change stored audio or timeline data.
    </p>

    <div class="flex justify-end border-t border-border-subtle pt-2.5">
      <Button
        size="sm"
        variant="secondary"
        data-testid="studio-eq-reset"
        @click="store.resetPocketEq()"
      >
        <Icon :icon="RotateCcw" :size="16" />
        Reset
      </Button>
    </div>
  </div>
</template>

<style scoped>
.rt-eq {
  color: var(--rt-text-on-hardware);
  font-family: var(--rt-font-display);
}

.rt-eq :deep(.text-text-secondary),
.rt-eq :deep(.text-text-muted) {
  color: var(--rt-text-on-hardware-muted);
}

.rt-eq :deep(.text-text-primary) {
  color: var(--rt-text-on-hardware);
}

.rt-eq :deep(.text-accent),
.rt-eq :deep(svg.text-accent) {
  color: var(--rt-accent-fill);
}

.rt-eq > div:first-child p {
  color: var(--rt-text-on-hardware-muted);
  font-family: var(--rt-font-mono);
  font-size: var(--rt-text-micro);
  letter-spacing: 0.06em;
}

.rt-eq :deep(button) {
  height: 30px;
  border: 1px solid var(--rt-border-hardware);
  border-radius: 4px;
  background: var(--rt-surface-hardware-raised);
  color: var(--rt-text-on-hardware);
  font-family: var(--rt-font-display);
  font-size: var(--rt-text-meta);
  font-weight: 600;
}

.rt-eq :deep(button[aria-checked='false']) {
  border-color: var(--rt-accent-fill);
  background: var(--rt-surface-hardware-overlay);
  color: var(--rt-text-on-hardware-accent);
}

.rt-eq :deep(button:hover:not(:disabled)) {
  border-color: var(--rt-accent-fill);
  background: var(--rt-surface-hardware-overlay);
  color: var(--rt-text-on-hardware);
}

.rt-eq :deep(button:focus-visible) {
  outline: 2px solid var(--rt-focus-on-hardware);
  outline-offset: 2px;
}

.rt-eq :deep(input[type='range']) {
  accent-color: var(--rt-accent-fill);
}

.rt-eq :deep(input[type='range']:focus-visible) {
  outline: 2px solid var(--rt-focus-on-hardware);
  outline-offset: 2px;
}

.rt-eq :deep(.border-border-subtle) {
  border-color: var(--rt-border-hardware-subtle);
}
</style>

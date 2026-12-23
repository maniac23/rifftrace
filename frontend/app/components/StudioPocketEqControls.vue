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

const sliderClass =
  'h-6 w-full cursor-pointer accent-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus'
const labelClass = 'text-[11px] font-medium text-text-secondary'
const valueClass = 'rt-numeric text-[11px] text-text-primary'

function handleBandInput(band: EqBandDefinition, event: Event): void {
  band.update(Number((event.target as HTMLInputElement).value))
}
</script>

<template>
  <div
    class="flex flex-col gap-3 p-3 text-xs"
    data-testid="studio-eq-popover"
  >
    <div class="flex items-center justify-between gap-2">
      <div class="flex items-center gap-1.5">
        <Icon :icon="SlidersHorizontal" :size="16" class="text-accent" />
        <p class="text-[11px] font-semibold uppercase tracking-[0.08em] text-text-secondary">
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
        :class="sliderClass"
        :data-testid="band.id"
        @input="handleBandInput(band, $event)"
      >
    </div>

    <p class="text-[11px] text-text-muted">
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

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

const sliderClass =
  'h-2 w-full cursor-pointer accent-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus'
const labelClass = 'text-[11px] font-medium text-text-secondary'
const valueClass = 'rt-numeric text-[11px] text-text-primary'

function handleLowCutInput(event: Event): void {
  store.setPocketEqLowCut(Number((event.target as HTMLInputElement).value))
}

function handleMidGainInput(event: Event): void {
  store.setPocketEqMidGain(Number((event.target as HTMLInputElement).value))
}

function handleHighCutInput(event: Event): void {
  store.setPocketEqHighCut(Number((event.target as HTMLInputElement).value))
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

    <div class="flex flex-col gap-1">
      <div class="flex items-baseline justify-between gap-2">
        <label for="studio-eq-low-cut" :class="labelClass">Low-cut</label>
        <output
          for="studio-eq-low-cut"
          :class="valueClass"
          data-testid="studio-eq-low-cut-value"
        >
          {{ formatPocketEqLowCut(store.pocketEq.lowCutHz) }}
        </output>
      </div>
      <input
        id="studio-eq-low-cut"
        type="range"
        :min="POCKET_EQ_RANGES.lowCutHz.min"
        :max="POCKET_EQ_RANGES.lowCutHz.max"
        :step="POCKET_EQ_RANGES.lowCutHz.step"
        :value="store.pocketEq.lowCutHz"
        :aria-valuetext="formatPocketEqLowCut(store.pocketEq.lowCutHz)"
        :class="sliderClass"
        data-testid="studio-eq-low-cut"
        @input="handleLowCutInput"
      >
    </div>

    <div class="flex flex-col gap-1">
      <div class="flex items-baseline justify-between gap-2">
        <label for="studio-eq-mid-gain" :class="labelClass">Mid focus</label>
        <output
          for="studio-eq-mid-gain"
          :class="valueClass"
          data-testid="studio-eq-mid-gain-value"
        >
          {{ formatPocketEqMidGain(store.pocketEq.midGainDb) }}
        </output>
      </div>
      <input
        id="studio-eq-mid-gain"
        type="range"
        :min="POCKET_EQ_RANGES.midGainDb.min"
        :max="POCKET_EQ_RANGES.midGainDb.max"
        :step="POCKET_EQ_RANGES.midGainDb.step"
        :value="store.pocketEq.midGainDb"
        :aria-valuetext="formatPocketEqMidGain(store.pocketEq.midGainDb)"
        :class="sliderClass"
        data-testid="studio-eq-mid-gain"
        @input="handleMidGainInput"
      >
    </div>

    <div class="flex flex-col gap-1">
      <div class="flex items-baseline justify-between gap-2">
        <label for="studio-eq-high-cut" :class="labelClass">High-cut</label>
        <output
          for="studio-eq-high-cut"
          :class="valueClass"
          data-testid="studio-eq-high-cut-value"
        >
          {{ formatPocketEqHighCut(store.pocketEq.highCutHz) }}
        </output>
      </div>
      <input
        id="studio-eq-high-cut"
        type="range"
        :min="POCKET_EQ_RANGES.highCutHz.min"
        :max="POCKET_EQ_RANGES.highCutHz.max"
        :step="POCKET_EQ_RANGES.highCutHz.step"
        :value="store.pocketEq.highCutHz"
        :aria-valuetext="formatPocketEqHighCut(store.pocketEq.highCutHz)"
        :class="sliderClass"
        data-testid="studio-eq-high-cut"
        @input="handleHighCutInput"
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

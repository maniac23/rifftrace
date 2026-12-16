<script setup lang="ts">
import { computed } from 'vue'
import { useStudioStore } from '~/stores/studio'
import { formatBeat, measureDurationBeats } from '~/lib/music'

const store = useStudioStore()
const project = computed(() => store.activeProject)

const numeratorOptions = [2, 3, 4, 5, 6, 7].map((value) => ({ value, label: String(value) }))
const denominatorOptions = [4, 8].map((value) => ({ value, label: String(value) }))

const measureBeats = computed(() => {
  const signature = project.value?.timeSignature
  return signature ? measureDurationBeats(signature.numerator, signature.denominator) : 4
})

function update(next: Partial<{ numerator: number; denominator: number }>) {
  const current = project.value?.timeSignature
  if (!current) return
  const numerator = next.numerator ?? current.numerator
  const denominator = next.denominator ?? current.denominator
  if (numerator === current.numerator && denominator === current.denominator) return
  store.setTimeSignature({ numerator, denominator })
  const rebuilt = store.activeProject?.measures.length ?? 0
  store.showToast({
    title: `Time signature set to ${numerator}/${denominator}`,
    message: `${rebuilt} measures rebuilt · ${formatBeat(measureBeats.value)} beats per bar. Notes keep their beat timing.`,
    tone: 'neutral',
  })
}
</script>

<template>
  <section v-if="project" class="space-y-2" aria-label="Time signature control">
    <div class="flex items-center justify-between gap-2">
      <div class="text-[10.5px] font-medium uppercase tracking-[0.1em] text-text-muted">
        Time signature
      </div>
      <span class="rt-numeric text-[10.5px] text-text-muted">
        {{ project.measures.length }} measures
      </span>
    </div>

    <div class="flex items-center gap-2">
      <Select
        :model-value="project.timeSignature.numerator"
        :options="numeratorOptions"
        aria-label="Time signature numerator"
        @update:model-value="update({ numerator: Number($event) })"
      />
      <span class="text-sm text-text-muted" aria-hidden="true">/</span>
      <Select
        :model-value="project.timeSignature.denominator"
        :options="denominatorOptions"
        aria-label="Time signature denominator"
        @update:model-value="update({ denominator: Number($event) })"
      />
      <span class="rt-numeric rounded-[var(--rt-radius-sm)] border border-border-subtle bg-surface-sunken px-2 py-1 text-[11px] font-medium text-text-secondary">
        {{ formatBeat(measureBeats) }} beats / bar
      </span>
    </div>
    <p class="text-[10.5px] leading-snug text-text-muted">
      Rebuilding measures re-solves unlocked positions without moving notes on the beat axis.
    </p>
  </section>
</template>

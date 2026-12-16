<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { SlidersHorizontal } from 'lucide-vue-next'
import { useStudioStore } from '~/stores/studio'

type Grid = '1/8' | '1/16'

const store = useStudioStore()
const project = computed(() => store.activeProject)
const selectedGrid = ref<Grid>('1/16')
const confirmOpen = ref(false)

const gridOptions = [
  { value: '1/16', label: '1/16 grid · 0.25 beat' },
  { value: '1/8', label: '1/8 grid · 0.5 beat' },
]

watch(
  () => project.value?.quantization.grid,
  (grid) => {
    if (grid) selectedGrid.value = grid
  },
  { immediate: true },
)

// Keep the prototype scenario swap in sync with the new project's grid.
watch(
  () => project.value?.id,
  () => {
    const grid = project.value?.quantization.grid
    if (grid) selectedGrid.value = grid
  },
)

const preview = computed(() => store.quantizationPreview(selectedGrid.value))

const confirmDescription = computed(() => {
  const counts = preview.value
  if (counts.affectedNotes === 0) {
    return `No starts or durations are off the ${selectedGrid.value} grid. Confirming records this grid preference and leaves every note where it is.`
  }
  const notes = `${counts.affectedNotes} ${counts.affectedNotes === 1 ? 'note' : 'notes'}`
  const starts = `${counts.movedStarts} ${counts.movedStarts === 1 ? 'start' : 'starts'}`
  const durations = `${counts.movedDurations} ${counts.movedDurations === 1 ? 'duration' : 'durations'}`
  return `${notes} will snap to the ${selectedGrid.value} grid: ${starts} and ${durations} move. Pitches stay the same, and any automatic string and fret choices are made again.`
})

function onGridChange(value: string | number) {
  selectedGrid.value = value === '1/8' ? '1/8' : '1/16'
}

function onToggle(enabled: boolean) {
  if (enabled) {
    confirmOpen.value = true
    return
  }
  store.disableQuantization()
}

function confirmQuantize() {
  confirmOpen.value = false
  store.applyQuantization(selectedGrid.value)
}
</script>

<template>
  <section v-if="project" class="space-y-2.5" aria-labelledby="quantization-heading">
    <div class="flex items-center justify-between gap-2">
      <h3
        id="quantization-heading"
        class="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-text-secondary"
      >
        <SlidersHorizontal :size="13" aria-hidden="true" />
        Quantization
      </h3>
      <span
        class="rt-numeric rounded-[var(--rt-radius-sm)] border px-1.5 py-0.5 text-[11px] font-medium"
        :class="
          project.quantization.enabled
            ? 'border-accent/50 bg-surface-sunken text-accent'
            : 'border-border-subtle bg-surface-sunken text-text-muted'
        "
      >
        {{ project.quantization.enabled ? `On · ${project.quantization.grid}` : 'Off' }}
      </span>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      <Switch
        :model-value="project.quantization.enabled"
        label="Enable quantization"
        size="sm"
        @update:model-value="onToggle"
      />
      <span class="text-[11px] font-medium text-text-secondary">Snap note timing</span>
      <Select
        class="ml-auto"
        :model-value="selectedGrid"
        :options="gridOptions"
        size="sm"
        aria-label="Quantization grid"
        @update:model-value="onGridChange"
      />
      <Button variant="secondary" size="sm" @click="confirmOpen = true">
        Quantize…
      </Button>
    </div>

    <div
      class="rounded-[var(--rt-radius-sm)] border border-border-subtle bg-surface-sunken px-2.5 py-2 text-helper text-text-muted"
      aria-live="polite"
    >
      <div class="rt-numeric text-text-secondary">
        <span class="font-semibold text-text-primary">{{ preview.affectedNotes }}</span>
        {{ preview.affectedNotes === 1 ? 'note' : 'notes' }} affected on the {{ selectedGrid }} grid
        <span class="text-text-muted" aria-hidden="true">·</span>
        {{ preview.movedStarts }} start{{ preview.movedStarts === 1 ? '' : 's' }} /
        {{ preview.movedDurations }} duration{{ preview.movedDurations === 1 ? '' : 's' }}
      </div>
      <p class="mt-0.5">
        <template v-if="project.quantization.enabled">
          Timing uses the {{ project.quantization.grid }} grid. Changing it needs confirmation.
        </template>
        <template v-else>
          Timing is unsnapped. Nothing moves until you confirm Quantize.
        </template>
      </p>
    </div>

    <ConfirmDialog
      :open="confirmOpen"
      :title="`Quantize timing to ${selectedGrid}?`"
      :description="confirmDescription"
      confirm-label="Quantize notes"
      @update:open="confirmOpen = $event"
      @confirm="confirmQuantize"
      @cancel="confirmOpen = false"
    />
  </section>
</template>

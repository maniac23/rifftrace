<script setup lang="ts">
import { SlidersHorizontal } from 'lucide-vue-next'
import { computed } from 'vue'
import {
  previewQuantize,
  QUANTIZATION_GRIDS,
  type QuantizationGrid,
} from '~/lib/quantization'
import { useStudioStore } from '~/stores/studio'

const props = withDefaults(
  defineProps<{
    isSaving?: boolean
    statusMessage?: string | null
  }>(),
  { isSaving: false, statusMessage: null },
)

const emit = defineEmits<{
  'update-enabled': [enabled: boolean]
  'update-grid': [grid: QuantizationGrid]
  quantize: []
}>()

const store = useStudioStore()
const project = computed(() => store.activeProject)
const quantization = computed(() => project.value?.quantization ?? { enabled: true, grid: '1/16' as const })
const quantizationStatus = computed(
  () => `${quantization.value.enabled ? 'On' : 'Off'} · ${quantization.value.grid}`,
)
const preview = computed(() =>
  previewQuantize(project.value?.notes ?? [], quantization.value.grid),
)
const previewSummary = computed(() => {
  const counts = preview.value
  const notes = `${counts.affectedNotes} ${counts.affectedNotes === 1 ? 'note' : 'notes'}`
  const starts = `${counts.movedStarts} ${counts.movedStarts === 1 ? 'start' : 'starts'}`
  const durations = `${counts.movedDurations} ${counts.movedDurations === 1 ? 'duration' : 'durations'}`
  return `${notes} affected on the ${quantization.value.grid} grid · ${starts} / ${durations}`
})

function handleGridChange(event: Event): void {
  const target = event.target
  if (!(target instanceof HTMLSelectElement)) return
  const value = target.value
  target.value = quantization.value.grid
  if (value === quantization.value.grid) return
  if (value !== '1/8' && value !== '1/16') return
  emit('update-grid', value)
}
</script>

<template>
  <section class="space-y-2.5" aria-labelledby="quantization-heading">
    <div class="flex items-center justify-between gap-2">
      <h3
        id="quantization-heading"
        class="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-text-secondary"
      >
        <Icon :icon="SlidersHorizontal" :size="16" aria-hidden="true" />
        Quantization
      </h3>
      <span
        class="rt-numeric rounded-[var(--rt-radius-sm)] border px-1.5 py-0.5 text-[11px] font-medium"
        :class="
          quantization.enabled
            ? 'border-accent/50 bg-surface-sunken text-accent'
            : 'border-border-subtle bg-surface-sunken text-text-muted'
        "
        data-testid="quantization-status-badge"
      >
        {{ quantizationStatus }}
      </span>
    </div>

    <div class="flex items-start justify-between gap-3">
      <div class="min-w-0">
        <p id="quantization-enable-label" class="text-xs font-medium text-text-primary">
          Enable quantization
        </p>
        <p class="mt-0.5 text-helper text-text-muted">
          Applies to manual note edits. Existing notes stay put until you confirm Quantize.
        </p>
      </div>
      <button
        type="button"
        role="switch"
        :aria-checked="quantization.enabled ? 'true' : 'false'"
        aria-labelledby="quantization-enable-label"
        :disabled="props.isSaving"
        class="relative mt-0.5 inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border border-border-default transition-colors duration-[var(--rt-motion-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-60"
        :class="quantization.enabled ? 'bg-accent' : 'bg-surface-sunken'"
        data-testid="quantization-enabled"
        @click="emit('update-enabled', !quantization.enabled)"
      >
        <span
          class="inline-block h-4 w-4 rounded-full bg-surface-overlay shadow-[var(--rt-shadow-panel)] transition-transform duration-[var(--rt-motion-fast)]"
          :class="quantization.enabled ? 'translate-x-[22px]' : 'translate-x-1'"
          aria-hidden="true"
        />
      </button>
    </div>

    <div class="flex items-center justify-between gap-3">
      <label for="quantization-grid" class="text-xs font-medium text-text-secondary">
        Grid
      </label>
      <select
        id="quantization-grid"
        :value="quantization.grid"
        :disabled="props.isSaving"
        class="rt-numeric h-8 min-w-0 flex-1 cursor-pointer rounded-[var(--rt-radius-sm)] border border-border-default bg-surface-sunken px-2 text-xs text-text-primary outline-none transition-colors duration-[var(--rt-motion-fast)] focus:border-accent disabled:cursor-not-allowed disabled:opacity-60"
        data-testid="quantization-grid"
        @change="handleGridChange"
      >
        <option v-for="option in QUANTIZATION_GRIDS" :key="option.value" :value="option.value">
          {{ option.label }}
        </option>
      </select>
    </div>

    <div
      class="rounded-[var(--rt-radius-sm)] border border-border-subtle bg-surface-sunken px-2.5 py-2 text-helper text-text-muted"
      aria-live="polite"
      data-testid="quantization-preview"
    >
      <div class="rt-numeric text-text-secondary">{{ previewSummary }}</div>
      <p class="mt-0.5">
        <template v-if="quantization.enabled">
          Timing uses the {{ quantization.grid }} grid. Changing it needs confirmation.
        </template>
        <template v-else>
          Timing is unsnapped. Nothing moves until you confirm Quantize.
        </template>
      </p>
    </div>

    <Button
      variant="secondary"
      size="md"
      class="w-full"
      :disabled="props.isSaving"
      data-testid="quantization-quantize"
      @click="emit('quantize')"
    >
      Quantize…
    </Button>

    <p
      v-if="props.statusMessage"
      role="status"
      class="rounded-[var(--rt-radius-sm)] border border-accent/40 bg-surface-sunken px-2.5 py-2 text-helper text-text-primary"
      data-testid="quantization-status"
    >
      {{ props.statusMessage }}
    </p>
  </section>
</template>

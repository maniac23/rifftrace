<script setup lang="ts">
import { computed } from 'vue'
import { SlidersHorizontal } from 'lucide-vue-next'
import { useStudioStore } from '~/stores/studio'
import type { AnalysisSettings } from '~/types/project'

const store = useStudioStore()
const project = computed(() => store.activeProject)
const analysis = computed<AnalysisSettings | null>(() => project.value?.analysis ?? null)

const thresholdPercent = computed(() =>
  analysis.value ? Math.round(analysis.value.confidenceThreshold * 100) : 60,
)

function setOption<K extends keyof AnalysisSettings>(key: K, value: AnalysisSettings[K]) {
  store.setAnalysisSetting(key, value)
}

function setThresholdPercent(percent: number) {
  const clean = Math.min(95, Math.max(30, percent))
  setOption('confidenceThreshold', Math.round(clean) / 100)
}
</script>

<template>
  <section
    v-if="project && analysis"
    class="space-y-3"
    aria-labelledby="analysis-settings-heading"
  >
    <div class="flex items-center justify-between gap-2">
      <h3
        id="analysis-settings-heading"
        class="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-text-secondary"
      >
        <SlidersHorizontal :size="13" aria-hidden="true" />
        Analysis settings
      </h3>
      <span class="text-[11px] text-text-muted">Applies instantly</span>
    </div>

    <div class="space-y-1.5">
      <div class="flex items-center justify-between gap-2">
        <label class="text-[12px] font-medium text-text-secondary">Noise gate</label>
        <NumberInput
          :model-value="analysis.noiseGateDb"
          :min="-60"
          :max="-12"
          :step="1"
          controls
          suffix="dB"
          width-class="w-12"
          aria-label="Noise gate in decibels"
          @update:model-value="setOption('noiseGateDb', $event)"
        />
      </div>
      <Slider
        :model-value="analysis.noiseGateDb"
        :min="-60"
        :max="-12"
        :step="1"
        label="Noise gate in decibels"
        @update:model-value="setOption('noiseGateDb', $event)"
      />
      <p class="text-helper text-text-muted">
        Sounds quieter than this are ignored before notes are picked out.
      </p>
    </div>

    <div class="space-y-1.5">
      <div class="flex items-center justify-between gap-2">
        <label class="text-[12px] font-medium text-text-secondary">Shortest note</label>
        <NumberInput
          :model-value="analysis.minNoteMs"
          :min="30"
          :max="500"
          :step="10"
          controls
          suffix="ms"
          width-class="w-12"
          aria-label="Shortest note in milliseconds"
          @update:model-value="setOption('minNoteMs', $event)"
        />
      </div>
      <Slider
        :model-value="analysis.minNoteMs"
        :min="30"
        :max="500"
        :step="10"
        label="Shortest note in milliseconds"
        @update:model-value="setOption('minNoteMs', $event)"
      />
      <p class="text-helper text-text-muted">
        Very short sounds are skipped so they do not become extra notes.
      </p>
    </div>

    <div class="space-y-1.5">
      <div class="flex items-center justify-between gap-2">
        <label class="text-[12px] font-medium text-text-secondary">Confidence threshold</label>
        <NumberInput
          :model-value="thresholdPercent"
          :min="30"
          :max="95"
          :step="5"
          controls
          suffix="%"
          width-class="w-11"
          aria-label="Confidence threshold percent"
          @update:model-value="setThresholdPercent($event)"
        />
      </div>
      <Slider
        :model-value="analysis.confidenceThreshold"
        :min="0.3"
        :max="0.95"
        :step="0.05"
        label="Confidence threshold"
        @update:model-value="setOption('confidenceThreshold', $event)"
      />
      <p class="text-helper text-text-muted">
        Notes scoring below this are marked
        <span class="font-medium text-flag-low-text">Low confidence</span> for you to check.
        <span class="rt-numeric font-medium text-text-secondary">
          {{ store.flags['low-confidence'] }}
        </span>
        waiting now.
      </p>
    </div>

    <div
      class="flex items-start justify-between gap-3 rounded-[var(--rt-radius-sm)] border border-border-subtle bg-surface-sunken px-2.5 py-2"
    >
      <div class="min-w-0">
        <div class="text-[12px] font-medium text-text-secondary">Prefer open strings</div>
        <p class="mt-0.5 text-helper text-text-muted">
          When choosing where to play a note, try open strings and low frets first.
        </p>
      </div>
      <Switch
        :model-value="analysis.preferOpenStrings"
        label="Prefer open strings"
        size="sm"
        @update:model-value="setOption('preferOpenStrings', $event)"
      />
    </div>
  </section>
</template>

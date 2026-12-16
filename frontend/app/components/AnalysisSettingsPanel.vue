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
</script>

<template>
  <section v-if="project && analysis" class="space-y-3" aria-label="Analysis settings">
    <div class="flex items-center justify-between gap-2">
      <div class="flex items-center gap-1.5 text-[10.5px] font-medium uppercase tracking-[0.1em] text-text-muted">
        <SlidersHorizontal :size="12" />
        Analysis settings
      </div>
      <span class="text-[10px] text-text-disabled">Instant mock re-solve</span>
    </div>

    <div class="space-y-1">
      <div class="flex items-center justify-between gap-2 text-[11px]">
        <span class="font-medium text-text-secondary">Noise gate</span>
        <span class="rt-numeric text-[10.5px] text-text-primary">{{ analysis.noiseGateDb }} dB</span>
      </div>
      <Slider
        :model-value="analysis.noiseGateDb"
        :min="-60"
        :max="-12"
        :step="1"
        label="Noise gate in decibels"
        @update:model-value="setOption('noiseGateDb', $event)"
      />
      <p class="text-[10px] leading-snug text-text-muted">
        Gates quieter source-audio material before note detection.
      </p>
    </div>

    <div class="space-y-1">
      <div class="flex items-center justify-between gap-2 text-[11px]">
        <span class="font-medium text-text-secondary">Minimum note length</span>
        <span class="rt-numeric text-[10.5px] text-text-primary">{{ analysis.minNoteMs }} ms</span>
      </div>
      <Slider
        :model-value="analysis.minNoteMs"
        :min="30"
        :max="500"
        :step="10"
        label="Minimum note length in milliseconds"
        @update:model-value="setOption('minNoteMs', $event)"
      />
      <p class="text-[10px] leading-snug text-text-muted">
        Shorter transient blips are ignored during detection.
      </p>
    </div>

    <div class="space-y-1">
      <div class="flex items-center justify-between gap-2 text-[11px]">
        <span class="font-medium text-text-secondary">Confidence threshold</span>
        <span class="rt-numeric text-[10.5px] text-text-primary">{{ thresholdPercent }}%</span>
      </div>
      <Slider
        :model-value="analysis.confidenceThreshold"
        :min="0.3"
        :max="0.95"
        :step="0.05"
        label="Confidence threshold"
        @update:model-value="setOption('confidenceThreshold', $event)"
      />
      <p class="text-[10px] leading-snug text-text-muted">
        Detected notes below this score are flagged
        <span class="font-medium text-flag-low-text">Low confidence</span>.
        <span class="rt-numeric">{{ store.flags['low-confidence'] }}</span>
        flagged now.
      </p>
    </div>

    <div class="flex items-start justify-between gap-3 rounded-[var(--rt-radius-sm)] border border-border-subtle bg-surface-sunken px-2.5 py-2">
      <div class="min-w-0">
        <div class="text-[11px] font-medium text-text-secondary">Prefer open strings</div>
        <p class="mt-0.5 text-[10px] leading-snug text-text-muted">
          Favour open strings and lower frets when resolving playable positions.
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

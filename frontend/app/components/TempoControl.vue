<script setup lang="ts">
import { computed } from 'vue'
import { Gauge } from 'lucide-vue-next'
import { useStudioStore } from '~/stores/studio'

const store = useStudioStore()
const project = computed(() => store.activeProject)

const secondsPerBeat = computed(() =>
  project.value ? (60 / project.value.tempo).toFixed(2) : '0.00',
)
</script>

<template>
  <section v-if="project" class="space-y-2" aria-labelledby="tempo-heading">
    <div class="flex items-center justify-between gap-2">
      <h3
        id="tempo-heading"
        class="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-text-secondary"
      >
        <Gauge :size="13" aria-hidden="true" />
        Tempo
      </h3>
      <span class="rt-numeric text-[11px] text-text-muted">{{ secondsPerBeat }} s / beat</span>
    </div>
    <div class="flex items-center gap-2">
      <NumberInput
        :model-value="project.tempo"
        :min="40"
        :max="240"
        :step="1"
        controls
        suffix="BPM"
        width-class="w-12"
        aria-label="Tempo in beats per minute"
        @update:model-value="store.setTempo($event)"
      />
      <Slider
        class="flex-1"
        :model-value="project.tempo"
        :min="40"
        :max="240"
        :step="1"
        label="Tempo in beats per minute"
        @update:model-value="store.setTempo($event)"
      />
    </div>
    <div class="rt-numeric flex justify-between text-[11px] text-text-muted" aria-hidden="true">
      <span>40</span>
      <span>240</span>
    </div>
    <p class="text-helper text-text-muted">
      Beat positions stay put when tempo changes; only the seconds between beats change.
    </p>
  </section>
</template>

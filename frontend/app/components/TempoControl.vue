<script setup lang="ts">
import { computed } from 'vue'
import { Gauge } from 'lucide-vue-next'
import { useStudioStore } from '~/stores/studio'

const store = useStudioStore()
const project = computed(() => store.activeProject)
const secondsPerBeat = computed(() => {
  const tempo = project.value?.tempo ?? 120
  return (60 / tempo).toFixed(2)
})
</script>

<template>
  <section v-if="project" class="space-y-2" aria-label="Tempo control">
    <div class="flex items-center justify-between gap-2">
      <div class="flex items-center gap-1.5 text-[10.5px] font-medium uppercase tracking-[0.1em] text-text-muted">
        <Gauge :size="12" />
        Tempo
      </div>
      <span class="rt-numeric text-[10.5px] text-text-muted">{{ secondsPerBeat }} s / beat</span>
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
      <span class="text-[10.5px] leading-snug text-text-muted">
        Beat positions stay fixed when tempo changes.
      </span>
    </div>

    <Slider
      :model-value="project.tempo"
      :min="40"
      :max="240"
      :step="1"
      label="Tempo in beats per minute"
      @update:model-value="store.setTempo($event)"
    />
    <div class="rt-numeric flex justify-between text-[10px] text-text-disabled">
      <span>40</span>
      <span>240</span>
    </div>
  </section>
</template>

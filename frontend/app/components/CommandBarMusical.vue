<script setup lang="ts">
import { computed } from 'vue'
import { Pause, Play, Repeat2, SkipBack, Square } from 'lucide-vue-next'
import { useStudioStore } from '~/stores/studio'
import { formatClock, measureDurationBeats } from '~/lib/music'

const store = useStudioStore()
const project = computed(() => store.activeProject)

const barBeat = computed(() => {
  const signature = project.value?.timeSignature ?? { numerator: 4, denominator: 4 }
  const measureLength = measureDurationBeats(signature.numerator, signature.denominator)
  const beat = Math.max(0, store.currentBeat)
  const bar = Math.floor(beat / measureLength) + 1
  const inBar = beat - (bar - 1) * measureLength
  const countedBeat = Math.min(
    signature.numerator,
    Math.floor(inBar / (4 / signature.denominator)) + 1,
  )
  return `${bar}.${countedBeat}`
})

const timeSignatureValue = computed(() => {
  const signature = project.value?.timeSignature
  return signature ? `${signature.numerator}/${signature.denominator}` : '4/4'
})

const timeSignatureOptions = computed(() => {
  const options: Array<{ value: string; label: string }> = []
  for (const denominator of [4, 8]) {
    for (const numerator of [2, 3, 4, 5, 6, 7]) {
      options.push({ value: `${numerator}/${denominator}`, label: `${numerator}/${denominator}` })
    }
  }
  return options.sort((a, b) => {
    const [an, ad] = a.value.split('/').map(Number)
    const [bn, bd] = b.value.split('/').map(Number)
    return (ad ?? 4) - (bd ?? 4) || (an ?? 4) - (bn ?? 4)
  })
})

function setTimeSignature(value: string | number) {
  const [numerator, denominator] = String(value).split('/').map(Number)
  if (!numerator || !denominator) return
  store.setTimeSignature({ numerator, denominator })
}
</script>

<template>
  <div
    v-if="project"
    class="order-3 flex w-full flex-wrap items-center gap-1.5 border-t border-border-subtle pt-1.5 min-[1280px]:order-2 min-[1280px]:w-auto min-[1280px]:flex-nowrap min-[1280px]:border-0 min-[1280px]:pt-0"
    role="group"
    aria-label="Musical controls"
  >
    <div class="flex items-center gap-0.5" role="group" aria-label="Transport controls">
      <Tooltip content="Skip to start" shortcut="Home" side="bottom">
        <IconButton label="Skip to start" size="sm" @click="store.seekToBeat(0)">
          <SkipBack :size="14" :stroke-width="2" aria-hidden="true" />
        </IconButton>
      </Tooltip>
      <Tooltip
        :content="store.isPlaying ? 'Pause playback' : 'Play simulated transport'"
        shortcut="Space"
        side="bottom"
      >
        <Button
          variant="primary"
          size="sm"
          class="min-w-[66px]"
          :aria-label="store.isPlaying ? 'Pause simulated transport' : 'Play simulated transport'"
          @click="store.togglePlay"
        >
          <component
            :is="store.isPlaying ? Pause : Play"
            :size="13"
            :stroke-width="2.2"
            :fill="store.isPlaying ? 'currentColor' : 'none'"
            aria-hidden="true"
          />
          {{ store.isPlaying ? 'Pause' : 'Play' }}
        </Button>
      </Tooltip>
      <Tooltip content="Stop and return to start" side="bottom">
        <IconButton label="Stop and return to start" size="sm" @click="store.stopPlayback">
          <Square :size="12" :stroke-width="2.2" aria-hidden="true" />
        </IconButton>
      </Tooltip>
      <Tooltip content="Loop the selected practice region" shortcut="L" side="bottom">
        <IconButton
          label="Loop the selected practice region"
          size="sm"
          :active="store.loopEnabled"
          :class="store.loopEnabled ? '!bg-surface-sunken !text-accent' : ''"
          @click="store.toggleLoop"
        >
          <Repeat2 :size="14" :stroke-width="2" aria-hidden="true" />
        </IconButton>
      </Tooltip>
      <div
        class="rt-numeric ml-1 flex min-w-[46px] flex-col justify-center leading-tight"
        :title="`Playhead ${formatClock(store.playheadSeconds, true)} · Bar ${barBeat}`"
      >
        <span class="text-[12px] font-semibold text-text-primary">
          {{ formatClock(store.playheadSeconds, true) }}
        </span>
        <span class="text-[11px] text-text-muted">Bar {{ barBeat }}</span>
      </div>
    </div>

    <span class="h-5 w-px bg-border-subtle" aria-hidden="true" />

    <Tooltip content="Tempo in BPM (40–240)" side="bottom">
      <NumberInput
        :model-value="project.tempo"
        :min="40"
        :max="240"
        :step="1"
        controls
        size="sm"
        suffix="BPM"
        width-class="w-7"
        aria-label="Tempo in beats per minute"
        @update:model-value="store.setTempo($event)"
      />
    </Tooltip>

    <Tooltip :content="`Time signature · ${project.measures.length} measures`" side="bottom">
      <Select
        class="w-[56px]"
        :model-value="timeSignatureValue"
        :options="timeSignatureOptions"
        size="sm"
        aria-label="Time signature"
        @update:model-value="setTimeSignature"
      />
    </Tooltip>

    <QuantizationMenu />

    <div class="w-[122px] shrink-0">
      <TuningPicker compact />
    </div>
  </div>
</template>

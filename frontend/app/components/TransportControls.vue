<script setup lang="ts">
import { computed } from 'vue'
import { Pause, Play, Repeat2, SkipBack, Square } from 'lucide-vue-next'
import { useStudioStore } from '~/stores/studio'
import { beatLabel, formatBeat, formatClock, measureDurationBeats } from '~/lib/music'

const store = useStudioStore()

const timeSignature = computed(() => store.activeProject?.timeSignature ?? { numerator: 4, denominator: 4 })
const barBeat = computed(() => {
  const { numerator, denominator } = timeSignature.value
  const measureLength = measureDurationBeats(numerator, denominator)
  const beat = Math.max(0, store.currentBeat)
  const bar = Math.floor(beat / measureLength) + 1
  const inBar = beat - (bar - 1) * measureLength
  const countedBeat = Math.min(numerator, Math.floor(inBar / (4 / denominator)) + 1)
  return `${bar}.${countedBeat}`
})
const loopRange = computed(() => {
  const numerator = timeSignature.value.numerator
  const denominator = timeSignature.value.denominator
  return `${beatLabel(store.loopStartBeat, numerator, denominator)} – ${beatLabel(store.loopEndBeat, numerator, denominator)}`
})
</script>

<template>
  <section
    class="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[var(--rt-radius-lg)] border border-border-subtle bg-surface-default px-3 py-2 shadow-[var(--rt-shadow-panel)]"
    aria-label="Transport controls"
  >
    <div class="flex items-center gap-1">
      <Tooltip content="Skip to start" shortcut="Home">
        <IconButton label="Skip to start" @click="store.seekToBeat(0)">
          <SkipBack :size="15" />
        </IconButton>
      </Tooltip>

      <Tooltip :content="store.isPlaying ? 'Pause playback' : 'Play simulated transport'" shortcut="Space">
        <Button
          variant="primary"
          size="md"
          class="min-w-[82px]"
          :aria-label="store.isPlaying ? 'Pause simulated transport' : 'Play simulated transport'"
          @click="store.togglePlay"
        >
          <component
            :is="store.isPlaying ? Pause : Play"
            :size="14"
            :stroke-width="2.2"
            :fill="store.isPlaying ? 'currentColor' : 'none'"
          />
          {{ store.isPlaying ? 'Pause' : 'Play' }}
        </Button>
      </Tooltip>

      <Tooltip content="Stop and return to start">
        <IconButton label="Stop and return to start" @click="store.stopPlayback">
          <Square :size="13" :stroke-width="2.2" />
        </IconButton>
      </Tooltip>
    </div>

    <div class="flex min-w-[134px] flex-col justify-center leading-tight">
      <span class="rt-numeric text-[13px] font-semibold text-text-primary">
        {{ formatClock(store.playheadSeconds, true) }}
      </span>
      <span class="rt-numeric text-[10.5px] text-text-muted">
        Bar {{ barBeat }}
      </span>
    </div>

    <div class="ml-auto flex flex-wrap items-center gap-2">
      <span
        v-if="store.loopEnabled"
        class="rt-numeric hidden items-center gap-1 rounded-[var(--rt-radius-sm)] border border-border-subtle bg-surface-sunken px-2 py-1 text-[10.5px] text-text-muted md:inline-flex"
      >
        Loop {{ formatBeat(store.loopStartBeat) }} – {{ formatBeat(store.loopEndBeat) }}
        <span class="text-text-disabled">({{ loopRange }})</span>
      </span>
      <Tooltip content="Loop the selected practice region" shortcut="L">
        <Button
          variant="secondary"
          size="sm"
          :active="store.loopEnabled"
          :class="store.loopEnabled ? 'border-accent bg-surface-sunken text-accent' : ''"
          :aria-pressed="store.loopEnabled"
          @click="store.toggleLoop"
        >
          <Repeat2 :size="14" />
          Loop
        </Button>
      </Tooltip>
    </div>
  </section>
</template>

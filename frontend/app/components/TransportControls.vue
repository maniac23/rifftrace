<script setup lang="ts">
import { computed } from 'vue'
import { Pause, Play, Repeat, SkipBack, Square, Volume2, VolumeX } from 'lucide-vue-next'
import { formatTransportClock } from '~/lib/transport'
import { useTransportStore } from '~/stores/transport'

const transport = useTransportStore()

const currentClock = computed(() => formatTransportClock(transport.currentTimeMs))
const totalClock = computed(() => formatTransportClock(transport.durationMs))
const loopLabel = computed(() =>
  transport.isLooping ? 'Turn loop off' : 'Turn loop on',
)
const synthMuteLabel = computed(() =>
  transport.isSynthMuted ? 'Unmute synthesized Tab' : 'Mute synthesized Tab',
)
const transportTimeLabel = computed(
  () => `Time ${currentClock.value} of ${totalClock.value}, bar ${transport.barBeat.bar} beat ${transport.barBeat.beat}`,
)
</script>

<template>
  <div
    class="flex items-center gap-1 rounded-lg border border-[var(--rt-border-subtle)] bg-[var(--rt-surface-sunken)] px-1.5 py-1"
    role="group"
    aria-label="Playback transport"
    data-testid="transport-controls"
    :data-playing="transport.isPlaying"
    :data-looping="transport.isLooping"
    :data-synth-ready="transport.isSynthReady"
    :data-synth-muted="transport.isSynthMuted"
    :data-current-time-ms="Math.round(transport.currentTimeMs)"
    :data-duration-ms="Math.round(transport.durationMs)"
  >
    <Tooltip content="Skip to start">
      <IconButton
        label="Skip to start"
        :disabled="!transport.isSynthReady"
        data-testid="transport-skip-start"
        @click="transport.skipToStart"
      >
        <Icon :icon="SkipBack" :size="16" />
      </IconButton>
    </Tooltip>

    <Tooltip :content="transport.isPlaying ? 'Pause' : 'Play'">
      <IconButton
        :label="transport.isPlaying ? 'Pause playback' : 'Play playback'"
        variant="primary"
        :disabled="!transport.isSynthReady"
        data-testid="transport-play-pause"
        @click="transport.togglePlayPause"
      >
        <Icon :icon="transport.isPlaying ? Pause : Play" :size="16" />
      </IconButton>
    </Tooltip>

    <Tooltip content="Stop">
      <IconButton
        label="Stop playback"
        :disabled="!transport.isSynthReady"
        data-testid="transport-stop"
        @click="transport.stop"
      >
        <Icon :icon="Square" :size="16" />
      </IconButton>
    </Tooltip>

    <Tooltip :content="loopLabel">
      <IconButton
        :label="loopLabel"
        :pressed="transport.isLooping"
        :disabled="!transport.isSynthReady"
        data-testid="transport-loop"
        @click="transport.toggleLooping"
      >
        <Icon :icon="Repeat" :size="16" />
      </IconButton>
    </Tooltip>

    <div
      class="mx-1 flex items-center gap-2 border-l border-[var(--rt-border-subtle)] pl-2"
      :aria-label="transportTimeLabel"
      role="status"
      aria-live="off"
    >
      <span
        class="rt-numeric whitespace-nowrap text-xs font-medium text-[var(--rt-text-primary)]"
        data-testid="transport-time"
      >
        <span data-testid="transport-current-time">{{ currentClock }}</span>
        <span class="text-[var(--rt-text-muted)]"> / </span>
        <span class="text-[var(--rt-text-muted)]" data-testid="transport-duration">{{ totalClock }}</span>
      </span>
      <span
        class="rt-numeric whitespace-nowrap rounded border border-[var(--rt-border-subtle)] bg-[var(--rt-surface-default)] px-1.5 py-0.5 text-xs text-[var(--rt-text-secondary)]"
        :title="`Bar ${transport.barBeat.bar}, beat ${transport.barBeat.beat}`"
        data-testid="transport-bar-beat"
      >{{ transport.barBeat.label }}</span>
    </div>

    <Tooltip :content="synthMuteLabel">
      <IconButton
        :label="synthMuteLabel"
        :pressed="transport.isSynthMuted"
        :disabled="!transport.isSynthReady"
        data-testid="synth-mute-toggle"
        @click="transport.toggleSynthMute"
      >
        <Icon
          :icon="transport.isSynthMuted ? VolumeX : Volume2"
          :size="16"
        />
      </IconButton>
    </Tooltip>
    <span class="sr-only" role="status" data-testid="synth-mute-state">
      {{ transport.isSynthMuted ? 'Synthesized Tab muted' : 'Synthesized Tab unmuted' }}
    </span>
  </div>
</template>

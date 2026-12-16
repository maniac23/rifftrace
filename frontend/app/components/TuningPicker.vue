<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  PopoverArrow,
  PopoverContent,
  PopoverPortal,
  PopoverRoot,
  PopoverTrigger,
} from 'reka-ui'
import { Check, ChevronDown, SlidersHorizontal } from 'lucide-vue-next'
import { useStudioStore } from '~/stores/studio'
import { BUILTIN_TUNINGS } from '~/lib/fretboard'
import { tuningSequence } from '~/lib/music'
import type { Tuning } from '~/types/project'

const store = useStudioStore()
const props = withDefaults(defineProps<{ compact?: boolean }>(), { compact: false })
const open = ref(false)
const customOpen = ref(false)

const project = computed(() => store.activeProject)
const tuning = computed<Tuning | null>(() => project.value?.tuning ?? null)

function isActive(candidate: Tuning): boolean {
  const current = tuning.value
  if (!current) return false
  return (
    current.openPitches.length === candidate.openPitches.length &&
    current.openPitches.every((pitch, index) => pitch === candidate.openPitches[index])
  )
}

function sequence(tuningOption: Tuning): string {
  return tuningSequence(tuningOption.openPitches)
}

function choose(next: Tuning) {
  open.value = false
  if (!isActive(next)) store.changeTuning(next)
}

function openCustom() {
  open.value = false
  customOpen.value = true
}

function applyCustom(next: Tuning) {
  customOpen.value = false
  store.changeTuning(next)
}
</script>

<template>
  <div v-if="tuning" :class="props.compact ? '' : 'space-y-2'">
    <div v-if="!props.compact" class="flex items-center justify-between gap-2">
      <h3 class="text-[11px] font-semibold uppercase tracking-[0.1em] text-text-secondary">
        Tuning
      </h3>
      <span class="text-[11px] text-text-muted">Strings 6 → 1 · low to high</span>
    </div>

    <PopoverRoot v-model:open="open">
      <PopoverTrigger as-child>
        <button
          type="button"
          class="flex w-full items-center justify-between gap-2 rounded-[var(--rt-radius-md)] border border-border-default bg-surface-sunken text-left transition-colors hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus data-[state=open]:border-accent"
          :class="props.compact ? 'h-7 rounded-[var(--rt-radius-sm)] px-2' : 'h-8 px-2.5'"
          :aria-label="`Tuning: ${tuning.name}, ${sequence(tuning)}. Change tuning`"
          :title="props.compact ? `${tuning.name} · ${sequence(tuning)}` : undefined"
        >
          <span class="flex min-w-0 items-center gap-2">
            <span
              class="truncate font-medium text-text-primary"
              :class="props.compact ? 'text-xs' : 'text-[12.5px]'"
            >{{ tuning.name }}</span>
            <span
              v-if="!props.compact"
              class="rt-numeric hidden truncate text-[11px] text-text-muted sm:inline"
            >
              {{ sequence(tuning) }}
            </span>
          </span>
          <ChevronDown :size="13" class="shrink-0 text-text-muted" />
        </button>
      </PopoverTrigger>

      <PopoverPortal>
        <PopoverContent
          side="bottom"
          align="start"
          :side-offset="6"
          :collision-padding="12"
          class="rt-popover z-[70] w-[var(--reka-popover-trigger-width)] min-w-[272px] rounded-[var(--rt-radius-lg)] border border-border-strong bg-surface-overlay p-1.5 shadow-[var(--rt-shadow-overlay)] focus:outline-none"
          data-prototype-overlay
        >
          <div class="px-2 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-text-muted">
            Select tuning
          </div>
          <div class="space-y-0.5" role="group" aria-label="Built-in tunings">
            <button
              v-for="option in BUILTIN_TUNINGS"
              :key="option.id"
              type="button"
              class="flex w-full items-center gap-2 rounded-[var(--rt-radius-sm)] px-2 py-1.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-focus"
              :class="isActive(option) ? 'bg-surface-raised text-text-primary' : 'text-text-secondary hover:bg-surface-raised hover:text-text-primary'"
              :aria-pressed="isActive(option)"
              @click="choose(option)"
            >
              <span
                class="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border"
                :class="isActive(option) ? 'border-accent bg-accent text-on-accent' : 'border-border-strong bg-surface-sunken'"
                aria-hidden="true"
              >
                <Check v-if="isActive(option)" :size="10" :stroke-width="2.8" />
              </span>
              <span class="min-w-0 flex-1">
                <span class="block truncate text-[12px] font-medium">{{ option.name }}</span>
                <span class="rt-numeric block truncate text-[11px] text-text-muted">
                  {{ sequence(option) }}
                </span>
              </span>
            </button>
          </div>
          <div class="my-1 h-px bg-border-subtle" />
          <button
            type="button"
            class="flex w-full items-center gap-2 rounded-[var(--rt-radius-sm)] px-2 py-1.5 text-left text-[12px] font-medium text-text-secondary transition-colors hover:bg-surface-raised hover:text-text-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-focus"
            @click="openCustom"
          >
            <SlidersHorizontal :size="14" class="shrink-0 text-text-muted" />
            Custom tuning…
          </button>
          <PopoverArrow class="fill-surface-overlay" :width="10" :height="5" />
        </PopoverContent>
      </PopoverPortal>
    </PopoverRoot>

    <p v-if="!props.compact" class="text-helper text-text-muted">
      Changing tuning keeps each note's pitch and timing. Locked positions that no longer fit are
      unlocked, and automatic string and fret choices are made again.
    </p>

    <CustomTuningDialog
      :open="customOpen"
      :initial="tuning"
      @update:open="customOpen = $event"
      @apply="applyCustom"
    />
  </div>
</template>

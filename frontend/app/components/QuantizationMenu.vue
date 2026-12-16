<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  PopoverContent,
  PopoverPortal,
  PopoverRoot,
  PopoverTrigger,
} from 'reka-ui'
import { SlidersHorizontal } from 'lucide-vue-next'
import { useStudioStore } from '~/stores/studio'

const store = useStudioStore()
const open = ref(false)
const project = computed(() => store.activeProject)
</script>

<template>
  <PopoverRoot v-model:open="open">
    <PopoverTrigger as-child>
      <button
        v-if="project"
        type="button"
        class="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-[var(--rt-radius-sm)] border bg-surface-sunken px-2 text-xs font-medium transition-colors hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus data-[state=open]:border-accent"
        :class="
          project.quantization.enabled
            ? 'border-accent/50 text-accent'
            : 'border-border-default text-text-secondary'
        "
        :aria-label="`Quantization: ${project.quantization.enabled ? `on, ${project.quantization.grid} grid` : 'off'}. Open quantization controls`"
        :title="`Quantization: ${project.quantization.enabled ? `On · ${project.quantization.grid}` : 'Off'}`"
      >
        <SlidersHorizontal :size="13" :stroke-width="2" aria-hidden="true" />
        <span class="rt-numeric">{{ project.quantization.enabled ? project.quantization.grid : 'Off' }}</span>
      </button>
    </PopoverTrigger>
    <PopoverPortal>
      <PopoverContent
        side="bottom"
        align="end"
        :side-offset="6"
        :collision-padding="12"
        class="rt-popover z-[70] w-[380px] max-w-[calc(100vw-24px)] rounded-[var(--rt-radius-lg)] border border-border-strong bg-surface-overlay p-3 shadow-[var(--rt-shadow-overlay)] focus:outline-none"
        data-prototype-overlay
      >
        <QuantizationControl />
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>

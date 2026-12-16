<script setup lang="ts">
import { CircleAlert, Info, TriangleAlert, X } from 'lucide-vue-next'
import { computed } from 'vue'

const props = withDefaults(
  defineProps<{
    title: string
    message?: string
    tone?: 'error' | 'warning' | 'info'
    dismissible?: boolean
  }>(),
  { tone: 'error', dismissible: false },
)

const emit = defineEmits<{ dismiss: [] }>()

const icon = computed(() => {
  if (props.tone === 'warning') return TriangleAlert
  if (props.tone === 'info') return Info
  return CircleAlert
})

const toneClasses = computed(() => {
  if (props.tone === 'warning') return 'border-flag-low-base bg-flag-low-subtle text-flag-low-text'
  if (props.tone === 'info') return 'border-border-default bg-surface-sunken text-text-primary'
  return 'border-flag-out-base bg-flag-out-subtle text-flag-out-text'
})
</script>

<template>
  <div
    role="alert"
    class="flex items-start gap-2.5 rounded-[var(--rt-radius-md)] border px-3 py-2.5"
    :class="toneClasses"
  >
    <component :is="icon" :size="16" :stroke-width="2" class="mt-0.5 shrink-0" aria-hidden="true" />
    <div class="min-w-0 flex-1">
      <p class="text-[13px] font-medium leading-5">{{ props.title }}</p>
      <p v-if="props.message" class="mt-0.5 text-xs leading-relaxed opacity-90">{{ props.message }}</p>
      <div v-if="$slots.default" class="mt-2 flex flex-wrap items-center gap-2">
        <slot />
      </div>
    </div>
    <button
      v-if="props.dismissible"
      type="button"
      class="-mr-1 -mt-1 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[var(--rt-radius-sm)] opacity-70 transition-opacity hover:opacity-100"
      aria-label="Dismiss"
      @click="emit('dismiss')"
    >
      <X :size="14" :stroke-width="2" aria-hidden="true" />
    </button>
  </div>
</template>

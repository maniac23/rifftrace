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
  { tone: 'error', dismissible: false, message: '' },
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
    class="flex min-w-0 items-start gap-2.5 rounded-[var(--rt-radius-md)] border px-3 py-2.5"
    :class="toneClasses"
  >
    <Icon :icon="icon" :size="16" class="mt-0.5" />
    <div class="min-w-0 flex-1">
      <p class="break-words text-[13px] font-medium leading-5">{{ props.title }}</p>
      <p v-if="props.message" class="mt-0.5 break-words text-xs leading-relaxed opacity-90">
        {{ props.message }}
      </p>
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
      <Icon :icon="X" :size="16" />
    </button>
  </div>
</template>

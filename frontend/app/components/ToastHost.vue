<script setup lang="ts">
import { CheckCircle2, CircleAlert, Info, X } from 'lucide-vue-next'
import { useStudioStore } from '~/stores/studio'

const store = useStudioStore()

const ICONS = {
  neutral: Info,
  success: CheckCircle2,
  error: CircleAlert,
} as const

const ICON_CLASSES = {
  neutral: 'text-text-muted',
  success: 'text-accent',
  error: 'text-flag-out-text',
} as const
</script>

<template>
  <div
    class="pointer-events-none fixed bottom-[76px] right-4 z-[95] flex w-[min(360px,calc(100vw-32px))] flex-col gap-2"
    aria-live="polite"
    aria-atomic="false"
  >
    <TransitionGroup name="toast">
      <div
        v-for="toast in store.toasts"
        :key="toast.id"
        class="pointer-events-auto flex items-start gap-2.5 rounded-[var(--rt-radius-md)] border border-border-default bg-surface-overlay p-3 shadow-[var(--rt-shadow-overlay)]"
      >
        <component
          :is="ICONS[toast.tone]"
          :size="16"
          :stroke-width="2"
          class="mt-0.5 shrink-0"
          :class="ICON_CLASSES[toast.tone]"
          aria-hidden="true"
        />
        <div class="min-w-0 flex-1">
          <p class="text-[13px] font-medium leading-5 text-text-primary">{{ toast.title }}</p>
          <p v-if="toast.message" class="mt-0.5 text-xs leading-relaxed text-text-secondary">
            {{ toast.message }}
          </p>
        </div>
        <button
          type="button"
          class="-mr-1 -mt-1 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[var(--rt-radius-sm)] text-text-muted transition-colors hover:bg-surface-raised hover:text-text-primary"
          aria-label="Dismiss notification"
          @click="store.removeToast(toast.id)"
        >
          <X :size="14" :stroke-width="2" aria-hidden="true" />
        </button>
      </div>
    </TransitionGroup>
  </div>
</template>

<style scoped>
.toast-enter-active,
.toast-leave-active {
  transition:
    opacity var(--rt-motion-panel) var(--rt-ease-out),
    transform var(--rt-motion-panel) var(--rt-ease-out);
}
.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translateY(6px);
}
</style>

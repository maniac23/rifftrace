<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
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

const GAP = 12
const BASE_MARGIN = 16
const hostOffset = ref({ right: BASE_MARGIN, bottom: BASE_MARGIN })
const hostStyle = computed(() => ({
  right: `${hostOffset.value.right}px`,
  bottom: `${hostOffset.value.bottom}px`,
}))

let resizeObserver: ResizeObserver | null = null
let settleTimer: ReturnType<typeof setTimeout> | undefined

function isVisible(element: HTMLElement): boolean {
  const style = getComputedStyle(element)
  return style.visibility !== 'hidden' && style.opacity !== '0'
}

function updateToastPosition(): void {
  let right = BASE_MARGIN
  let bottom = BASE_MARGIN

  if (store.view === 'editor') {
    if (window.innerWidth >= 1280 && !store.inspectorCollapsed) {
      const inspector = document.getElementById('inspector-panel')
      const rect = inspector?.getBoundingClientRect()
      if (rect && rect.width > 0) {
        right = Math.max(BASE_MARGIN, window.innerWidth - rect.left + GAP)
      }
    } else if (window.innerWidth < 1280 && store.inspectorOpen) {
      const drawer = document.querySelector<HTMLElement>(
        '[role="dialog"][data-prototype-overlay]',
      )
      const rect = drawer?.getBoundingClientRect()
      if (rect && rect.width > 0) {
        right = Math.max(BASE_MARGIN, window.innerWidth - rect.left + GAP)
      }
    }
  }

  const panel = document.querySelector<HTMLElement>('[data-prototype-bar]')
  const toggle = document.querySelector<HTMLElement>('[data-prototype-bar-toggle]')
  const bar = panel ?? toggle
  if (bar) {
    resizeObserver?.observe(bar)
    const barParent = bar.closest<HTMLElement>('.rt-prototype-bar')
    const rect = bar.getBoundingClientRect()
    const visible = rect.height > 0 && isVisible(bar) && (!barParent || isVisible(barParent))
    if (visible) {
      bottom = Math.max(BASE_MARGIN, window.innerHeight - rect.top + GAP)
    }
  }

  hostOffset.value = { right: Math.round(right), bottom: Math.round(bottom) }
}

function schedulePositionUpdate(): void {
  void nextTick(updateToastPosition)
  if (settleTimer) clearTimeout(settleTimer)
  settleTimer = setTimeout(updateToastPosition, 340)
}

watch(
  () => [
    store.view,
    store.inspectorCollapsed,
    store.inspectorOpen,
    store.prototypeBarCollapsed,
    store.toasts.length,
  ],
  schedulePositionUpdate,
)

onMounted(() => {
  resizeObserver = new ResizeObserver(updateToastPosition)
  const inspector = document.getElementById('inspector-panel')
  if (inspector) resizeObserver.observe(inspector)
  window.addEventListener('resize', updateToastPosition)
  schedulePositionUpdate()
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  resizeObserver = null
  if (settleTimer) clearTimeout(settleTimer)
  window.removeEventListener('resize', updateToastPosition)
})
</script>

<template>
  <div
    v-if="!store.styleguideOpen"
    class="pointer-events-none fixed z-[95] flex w-[min(360px,calc(100vw-24px))] flex-col gap-2"
    :style="hostStyle"
    aria-live="polite"
    aria-atomic="false"
    data-toast-host
  >
    <TransitionGroup name="toast">
      <div
        v-for="toast in store.toasts"
        :key="toast.id"
        class="pointer-events-auto flex items-start gap-2.5 rounded-[var(--rt-radius-md)] border border-border-default bg-surface-overlay p-3 shadow-[var(--rt-shadow-overlay)]"
        role="status"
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
          <p v-if="toast.message" class="mt-0.5 text-helper text-text-secondary">
            {{ toast.message }}
          </p>
          <button
            v-if="toast.action"
            type="button"
            class="mt-2 inline-flex h-7 items-center rounded-[var(--rt-radius-sm)] border border-border-default bg-surface-raised px-2.5 text-[11px] font-semibold text-accent transition-colors hover:bg-surface-overlay hover:text-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
            @click="store.runToastAction(toast.id)"
          >
            {{ toast.action.label }}
          </button>
        </div>
        <button
          type="button"
          class="-mr-1 -mt-1 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[var(--rt-radius-sm)] text-text-muted transition-colors hover:bg-surface-raised hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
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
.toast-leave-active,
.toast-move {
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

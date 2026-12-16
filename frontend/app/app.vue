<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue'
import { TooltipProvider } from 'reka-ui'
import { Monitor } from 'lucide-vue-next'
import { useStudioStore } from '~/stores/studio'
import { beatsToSeconds } from '~/lib/music'

const store = useStudioStore()

useHead({
  title: 'RiffTrace — Guitar Transcription Prototype',
})

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  return ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
}

function isActivatableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return Boolean(
    target.closest(
      'button, a[href], [role="button"], [role="switch"], [role="slider"], [role="tab"], [role="menuitem"], [role="option"]',
    ),
  )
}

function hasOpenModal(): boolean {
  return Boolean(
    document.querySelector(
      '[role="alertdialog"][data-state="open"], [role="dialog"][data-state="open"]',
    ),
  )
}

function onKeydown(event: KeyboardEvent) {
  if (event.metaKey || event.ctrlKey || event.altKey) return
  if (isTypingTarget(event.target)) return
  if (hasOpenModal()) return

  if (event.key === 'Escape' && store.inspectorOpen) {
    event.preventDefault()
    store.inspectorOpen = false
    return
  }

  if (store.view !== 'editor' || !store.activeProject) return

  if (event.code === 'Space') {
    if (isActivatableTarget(event.target)) return
    event.preventDefault()
    store.togglePlay()
    return
  }

  switch (event.key) {
    case 'ArrowLeft': {
      event.preventDefault()
      store.nudgePlayhead(-beatsToSeconds(1, store.activeProject.tempo))
      break
    }
    case 'ArrowRight': {
      event.preventDefault()
      store.nudgePlayhead(beatsToSeconds(1, store.activeProject.tempo))
      break
    }
    case 'l':
    case 'L': {
      event.preventDefault()
      store.toggleLoop()
      break
    }
    case 'Home': {
      event.preventDefault()
      store.seekToBeat(0)
      break
    }
  }
}

onMounted(() => {
  store.initTheme()
  window.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <TooltipProvider :delay-duration="250">
    <AppShell>
    <template #bar>
      <CommandBar />
    </template>

    <LibraryView v-if="store.view === 'library'" />
    <EditorView v-else />

    <template #overlay>
      <PrototypeBar />
      <ToastHost />
      <StyleguideOverlay />

      <!-- Explicit desktop-viewport requirement (<1024px) -->
      <div
        class="fixed inset-0 z-[140] flex items-center justify-center bg-surface-canvas px-6 lg:hidden"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="viewport-notice-title"
        aria-describedby="viewport-notice-desc"
      >
        <div
          class="w-full max-w-[400px] rounded-[var(--rt-radius-lg)] border border-border-default bg-surface-default p-5 text-center shadow-[var(--rt-shadow-overlay)]"
        >
          <span
            class="mx-auto flex h-11 w-11 items-center justify-center rounded-[var(--rt-radius-md)] border border-border-subtle bg-surface-sunken text-accent"
          >
            <Monitor :size="21" :stroke-width="1.9" aria-hidden="true" />
          </span>
          <h2 id="viewport-notice-title" class="mt-3 text-[16px] font-semibold tracking-[-0.01em] text-text-primary">
            This prototype needs a desktop viewport
          </h2>
          <p
            id="viewport-notice-desc"
            class="mt-1.5 text-[12.5px] leading-relaxed text-text-secondary"
          >
            RiffTrace is a dense studio instrument panel for desktop review. Widen this window to at
            least 1024px to explore the library and editor flows. At 1024–1279px the Inspector opens
            as a drawer; from 1280px it docks beside the score.
          </p>
        </div>
      </div>
    </template>
    </AppShell>
  </TooltipProvider>
</template>

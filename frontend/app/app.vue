<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { TooltipProvider } from 'reka-ui'
import { useStudioStore } from '~/stores/studio'
import { beatsToSeconds, formatBeat, midiToNoteName } from '~/lib/music'

const store = useStudioStore()
const reviewAnnouncement = ref('')

useHead({
  title: 'RiffTrace — Guitar Transcription Prototype',
})

function isRangeInput(target: EventTarget | null): boolean {
  return target instanceof HTMLInputElement && target.type === 'range'
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  return ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
}

function isActivatableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return Boolean(
    target.closest(
      'button, a[href], [role="button"], [role="switch"], [role="tab"], [role="menuitem"], [role="option"]',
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

async function selectFlaggedByKeyboard(direction: 1 | -1): Promise<void> {
  store.selectAdjacentFlag(direction)
  const note = store.selectedNote
  if (!note) return
  if (window.innerWidth < 1280 && !store.inspectorOpen) store.inspectorOpen = true
  await nextTick()
  await nextTick()
  const id = store.selectedNoteId
  const row =
    id != null
      ? document.querySelector<HTMLElement>(`[data-note-id="${CSS.escape(id)}"]`)
      : null
  row?.focus({ preventScroll: true })
  row?.scrollIntoView({ block: 'nearest' })
  const flagText = note.flags.length
    ? `, flagged ${note.flags.join(' and ')}`
    : ''
  reviewAnnouncement.value = `Selected ${midiToNoteName(note.pitch)} at beat ${formatBeat(note.startBeat)}${flagText}.`
}

function onKeydown(event: KeyboardEvent) {
  const target = event.target
  const range = isRangeInput(target)
  const typing = isTypingTarget(target) && !range
  const mod = event.metaKey || event.ctrlKey

  // Undo / redo (⌘Z / Ctrl+Z) — skip while editing text fields so native undo works.
  if (mod && !event.altKey && !typing && !hasOpenModal()) {
    if (event.key.toLowerCase() === 'z') {
      event.preventDefault()
      if (event.shiftKey) store.redo()
      else store.undo()
    } else if (event.key.toLowerCase() === 'y') {
      event.preventDefault()
      store.redo()
    }
    return
  }

  if (mod || event.altKey) return
  if (typing) return
  if (hasOpenModal()) return
  if (event.defaultPrevented) return

  if (event.key === 'Escape' && store.inspectorOpen) {
    event.preventDefault()
    store.inspectorOpen = false
    return
  }

  if (store.view !== 'editor' || !store.activeProject) return

  if (event.code === 'Space') {
    // Range inputs have no native Space action; use it for transport instead of dead keys.
    if (range) {
      event.preventDefault()
      store.togglePlay()
      return
    }
    if (isActivatableTarget(target)) return
    event.preventDefault()
    store.togglePlay()
    return
  }

  // Let a focused slider keep its native arrow/Home/End behaviour.
  if (range) return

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
    case 'Home': {
      event.preventDefault()
      store.seekToBeat(0)
      break
    }
    case 'l':
    case 'L': {
      event.preventDefault()
      store.toggleLoop()
      break
    }
    case 'j':
    case 'J': {
      event.preventDefault()
      void selectFlaggedByKeyboard(1)
      break
    }
    case 'k':
    case 'K': {
      event.preventDefault()
      void selectFlaggedByKeyboard(-1)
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

      <template #footer>
        <PrototypeBar />
      </template>

      <template #overlay>
        <ToastHost />
        <StyleguideOverlay />
        <p class="sr-only" role="status" aria-live="polite">{{ reviewAnnouncement }}</p>
      </template>
    </AppShell>
  </TooltipProvider>
</template>

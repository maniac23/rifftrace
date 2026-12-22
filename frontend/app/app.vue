<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue'
import { TooltipProvider } from 'reka-ui'
import { usePracticeStore, VIEWS } from '~/stores/practice'

const store = usePracticeStore()

useHead({
  title: 'RiffTrace — Guitar Practice',
})

function handleBeforeUnload(event: BeforeUnloadEvent): void {
  if (!store.isAlignmentDirty) return
  event.preventDefault()
  event.returnValue = ''
}

function handleLeaveDialogOpen(isOpen: boolean): void {
  if (!isOpen) store.cancelPendingLeave()
}

function handleResetDialogOpen(isOpen: boolean): void {
  if (!isOpen) store.cancelResetAlignment()
}

onMounted(() => {
  store.initTheme()
  void store.loadProjects()
  if (typeof window !== 'undefined') {
    window.addEventListener('beforeunload', handleBeforeUnload)
  }
})

onBeforeUnmount(() => {
  if (typeof window !== 'undefined') {
    window.removeEventListener('beforeunload', handleBeforeUnload)
  }
})
</script>

<template>
  <TooltipProvider :delay-duration="250">
    <AppShell>
      <template #bar>
        <CommandBar />
      </template>

      <LibraryView v-if="store.view === VIEWS.LIBRARY" />
      <StudioDesk v-else />
    </AppShell>

    <ConfirmDialog
      :is-open="store.pendingLeaveAction !== null"
      title="Discard unsaved Sync changes?"
      description="This workspace has unsaved Sync Map edits. Leave and discard them?"
      confirm-label="Discard changes"
      cancel-label="Stay"
      is-destructive
      test-id="alignment-leave-dialog"
      confirm-test-id="alignment-leave-confirm"
      cancel-test-id="alignment-leave-cancel"
      @update:open="handleLeaveDialogOpen"
      @confirm="store.confirmPendingLeave()"
    />

    <ConfirmDialog
      :is-open="store.isResetAlignmentConfirmOpen"
      title="Reset alignment to the provisional map?"
      description="This removes the manual anchor and returns Tempo Scale to 1. Unsaved alignment edits will be replaced."
      confirm-label="Reset alignment"
      cancel-label="Cancel"
      is-destructive
      test-id="alignment-reset-dialog"
      confirm-test-id="studio-sync-reset-confirm"
      cancel-test-id="studio-sync-reset-cancel"
      @update:open="handleResetDialogOpen"
      @confirm="store.confirmResetAlignment()"
    />
  </TooltipProvider>
</template>

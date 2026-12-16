<script setup lang="ts">
import {
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
} from 'reka-ui'
import { useStudioStore } from '~/stores/studio'
import InspectorBody from '~/components/InspectorBody.vue'

const store = useStudioStore()
</script>

<template>
  <aside
    id="inspector-panel"
    class="rt-inspector-panel sticky top-3 hidden h-[calc(100dvh-6rem)] max-h-[880px] min-h-[560px] min-w-0 overflow-hidden rounded-[var(--rt-radius-lg)] shadow-[var(--rt-shadow-panel)] xl:block"
    :data-collapsed="store.inspectorCollapsed ? 'true' : 'false'"
    :aria-hidden="store.inspectorCollapsed || undefined"
    :inert="store.inspectorCollapsed || undefined"
    aria-label="Inspector"
  >
    <div
      class="rt-inspector-inner flex h-full flex-col overflow-hidden rounded-[var(--rt-radius-lg)] border border-border-subtle bg-surface-default"
    >
      <InspectorBody show-collapse />
    </div>
  </aside>

  <DialogRoot :open="store.inspectorOpen" @update:open="store.inspectorOpen = $event">
    <DialogPortal>
      <DialogOverlay
        class="fixed inset-0 z-40 bg-black/55 backdrop-blur-[1px] xl:hidden"
        data-prototype-overlay
      />
      <DialogContent
        class="fixed inset-y-0 right-0 z-50 flex w-[min(400px,calc(100vw-2rem))] flex-col overflow-hidden border-l border-border-strong bg-surface-default shadow-2xl focus:outline-none xl:hidden"
        data-prototype-overlay
      >
        <DialogTitle class="sr-only">Inspector</DialogTitle>
        <DialogDescription class="sr-only">
          Review transcription notes, edit the selected note, and resolve flags.
        </DialogDescription>
        <div class="min-h-0 flex-1">
          <InspectorBody show-close />
        </div>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>

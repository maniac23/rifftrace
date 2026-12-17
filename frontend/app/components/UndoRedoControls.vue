<script setup lang="ts">
import { Redo2, Undo2 } from 'lucide-vue-next'
import { computed } from 'vue'
import { useApiErrorMeta } from '~/composables/useApiErrorMeta'
import { formatApiError } from '~/lib/api'
import { useStudioStore } from '~/stores/studio'

const store = useStudioStore()
const historyErrorMeta = useApiErrorMeta(() => store.historyError)

const historyErrorMessage = computed(() =>
  store.historyError ? formatApiError(store.historyError, historyErrorMeta.value) : '',
)

async function restore(direction: 'undo' | 'redo'): Promise<void> {
  try {
    await (direction === 'undo' ? store.undo() : store.redo())
  } catch {
    // The store exposes the restore error for the inline banner.
  }
}
</script>

<template>
  <div class="relative flex items-center gap-0.5" role="group" aria-label="Edit history" data-testid="undo-redo-controls">
    <Tooltip content="Undo last edit" shortcut="Cmd/Ctrl+Z">
      <IconButton
        label="Undo"
        :disabled="!store.canUndo"
        data-testid="undo-button"
        @click="restore('undo')"
      >
        <Icon :icon="Undo2" :size="16" />
      </IconButton>
    </Tooltip>
    <Tooltip content="Redo last edit" shortcut="Shift+Cmd/Ctrl+Z">
      <IconButton
        label="Redo"
        :disabled="!store.canRedo"
        data-testid="redo-button"
        @click="restore('redo')"
      >
        <Icon :icon="Redo2" :size="16" />
      </IconButton>
    </Tooltip>
    <div
      v-if="store.historyError"
      class="absolute right-0 top-[calc(100%+0.375rem)] z-40 w-72 max-w-[calc(100vw-1rem)]"
    >
      <ErrorBanner
        title="Couldn't restore project"
        :message="historyErrorMessage"
        dismissible
        data-testid="undo-redo-error"
        @dismiss="store.clearHistoryError()"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'
import {
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogOverlay,
  AlertDialogPortal,
  AlertDialogRoot,
  AlertDialogTitle,
} from 'reka-ui'
import { useActionError } from '~/composables/useActionError'
import { useDialogFocusReturn } from '~/composables/useDialogFocusReturn'
import type { PracticeProjectSummary } from '~/lib/practice-schemas'
import { usePracticeStore } from '~/stores/practice'

const props = defineProps<{
  isOpen: boolean
  project: PracticeProjectSummary | null
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
}>()

const store = usePracticeStore()
useDialogFocusReturn(() => props.isOpen)
const isDeleting = ref(false)
const { error, errorMessage, isNotFound, clearError, setError } = useActionError(
  'Could not delete the project.',
)

watch(
  () => [props.isOpen, props.project?.id] as const,
  ([isOpen]) => {
    if (!isOpen) return
    isDeleting.value = false
    clearError()
  },
  { immediate: true },
)

function handleOpenChange(isNextOpen: boolean): void {
  if (isDeleting.value && !isNextOpen) return
  emit('update:open', isNextOpen)
}

function cancel(): void {
  if (isDeleting.value) return
  emit('update:open', false)
}

function refreshLibrary(): void {
  emit('update:open', false)
  void store.loadProjects()
}

async function confirmDelete(): Promise<void> {
  if (!props.project || isDeleting.value) return
  isDeleting.value = true
  clearError()
  try {
    await store.deleteProject(props.project.id)
    emit('update:open', false)
  } catch (caught) {
    setError(caught)
  } finally {
    isDeleting.value = false
  }
}
</script>

<template>
  <AlertDialogRoot :open="props.isOpen" @update:open="handleOpenChange">
    <AlertDialogPortal>
      <AlertDialogOverlay class="rt-dialog-overlay fixed inset-0 z-50" />
      <AlertDialogContent
        class="rt-dialog-surface fixed left-1/2 top-1/2 z-50 w-[min(calc(100vw-2rem),440px)] -translate-x-1/2 -translate-y-1/2 overflow-hidden outline-none"
        data-testid="delete-dialog"
      >
        <div class="rt-dialog-header px-5 py-4">
          <AlertDialogTitle class="text-[17px] font-semibold leading-tight tracking-[-0.02em] text-text-primary">
            Delete this project?
          </AlertDialogTitle>
          <AlertDialogDescription class="mt-1.5 text-helper text-text-muted">
            <template v-if="props.project">
              “{{ props.project.name }}” and its audio, tab snapshot, and project document will be
              permanently deleted. This can't be undone.
            </template>
            <template v-else>
              This project and its audio, tab snapshot, and project document will be permanently
              deleted.
            </template>
          </AlertDialogDescription>
        </div>

        <div v-if="error" class="px-5 py-4">
          <ErrorBanner
            title="Couldn't delete project"
            :message="errorMessage"
            data-testid="delete-error"
          >
            <Button v-if="isNotFound" variant="secondary" size="sm" @click="refreshLibrary">
              Refresh Library
            </Button>
          </ErrorBanner>
        </div>

        <div class="rt-dialog-footer flex flex-wrap justify-end gap-2 px-5 py-3.5">
          <Button
            variant="secondary"
            size="md"
            :disabled="isDeleting"
            data-testid="delete-cancel"
            @click="cancel"
          >
            Cancel
          </Button>
          <Button
            variant="danger"
            size="md"
            :loading="isDeleting"
            data-testid="delete-confirm"
            @click="confirmDelete"
          >
            {{ isDeleting ? 'Deleting…' : 'Delete project' }}
          </Button>
        </div>
      </AlertDialogContent>
    </AlertDialogPortal>
  </AlertDialogRoot>
</template>

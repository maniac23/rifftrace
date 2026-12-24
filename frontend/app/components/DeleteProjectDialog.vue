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
  returnFocus?: HTMLElement | null
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
}>()

const store = usePracticeStore()
useDialogFocusReturn(() => props.isOpen, () => props.returnFocus ?? null)
const isDeleting = ref(false)
const { error, errorMessage, isNotFound, clearError, setError } = useActionError(
  'Could not delete the practice project.',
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
        class="rt-dialog-frame rt-dialog-surface w-[min(calc(100vw-2rem),440px)]"
        data-testid="delete-dialog"
        aria-modal="true"
      >
        <div class="rt-dialog-header">
          <div class="min-w-0">
            <AlertDialogTitle class="rt-dialog-title">
              Delete this practice project?
            </AlertDialogTitle>
            <AlertDialogDescription class="rt-dialog-description">
              <template v-if="props.project">
                “{{ props.project.name }}” will be permanently removed from this computer, along
                with its riff audio, imported tab, and practice data. This can't be undone.
              </template>
              <template v-else>
                This practice project's riff audio, imported tab, and practice data will be
                permanently removed from this computer. This can't be undone.
              </template>
            </AlertDialogDescription>
          </div>
        </div>

        <div v-if="error" class="p-4">
          <ErrorBanner
            title="Couldn't delete practice project"
            :message="errorMessage"
            data-testid="delete-error"
          >
            <Button v-if="isNotFound" variant="secondary" size="sm" @click="refreshLibrary">
              Refresh Library
            </Button>
          </ErrorBanner>
        </div>

        <div class="rt-dialog-footer">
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
            {{ isDeleting ? 'Deleting…' : 'Delete practice project' }}
          </Button>
        </div>
      </AlertDialogContent>
    </AlertDialogPortal>
  </AlertDialogRoot>
</template>

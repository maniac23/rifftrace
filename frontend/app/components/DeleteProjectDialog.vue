<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogOverlay,
  AlertDialogPortal,
  AlertDialogRoot,
  AlertDialogTitle,
} from 'reka-ui'
import { useApiErrorMeta } from '~/composables/useApiErrorMeta'
import { ApiRequestError } from '~/lib/api'
import { ERROR_CODES } from '~/lib/constants'
import type { ProjectSummary } from '~/lib/schemas'
import { useStudioStore } from '~/stores/studio'

const props = defineProps<{
  open: boolean
  project: ProjectSummary | null
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
}>()

const store = useStudioStore()
const deleting = ref(false)
const error = ref<ApiRequestError | null>(null)
const errorMeta = useApiErrorMeta(() => error.value)

watch(
  () => [props.open, props.project?.id] as const,
  ([isOpen]) => {
    if (!isOpen) return
    deleting.value = false
    error.value = null
  },
  { immediate: true },
)

const isNotFound = computed(() => error.value?.code === ERROR_CODES.PROJECT_NOT_FOUND)
const errorMessage = computed(() => {
  const value = error.value
  if (!value) return ''
  const details = value.details?.length ? ` ${value.details.join(' ')}` : ''
  return `${value.message}${details}${errorMeta.value ? ` (${errorMeta.value})` : ''}`
})

function handleOpenChange(nextOpen: boolean): void {
  if (deleting.value && !nextOpen) return
  emit('update:open', nextOpen)
}

function cancel(): void {
  if (deleting.value) return
  emit('update:open', false)
}

function refreshLibrary(): void {
  emit('update:open', false)
  void store.loadProjects()
}

async function confirmDelete(): Promise<void> {
  if (!props.project || deleting.value) return
  deleting.value = true
  error.value = null
  try {
    await store.deleteProject(props.project.id)
    emit('update:open', false)
  } catch (caught) {
    error.value =
      caught instanceof ApiRequestError
        ? caught
        : new ApiRequestError(
            0,
            ERROR_CODES.INTERNAL_ERROR,
            caught instanceof Error ? caught.message : 'Could not delete the project.',
          )
  } finally {
    deleting.value = false
  }
}
</script>

<template>
  <AlertDialogRoot :open="props.open" @update:open="handleOpenChange">
    <AlertDialogPortal>
      <AlertDialogOverlay class="fixed inset-0 z-50 bg-surface-sunken/80" />
      <AlertDialogContent
        class="fixed left-1/2 top-1/2 z-50 w-[min(calc(100vw-2rem),420px)] -translate-x-1/2 -translate-y-1/2 rounded-[var(--rt-radius-lg)] border border-border-default bg-surface-default p-4 shadow-[var(--rt-shadow-overlay)] outline-none"
        data-testid="delete-dialog"
      >
        <AlertDialogTitle class="text-sm font-semibold text-text-primary">
          Delete this project?
        </AlertDialogTitle>
        <AlertDialogDescription class="mt-1 text-helper text-text-muted">
          <template v-if="props.project">
            “{{ props.project.title }}” and its audio file will be permanently deleted. This can't be
            undone.
          </template>
          <template v-else>This project and its audio file will be permanently deleted.</template>
        </AlertDialogDescription>

        <ErrorBanner
          v-if="error"
          class="mt-3"
          title="Couldn't delete project"
          :message="errorMessage"
          data-testid="delete-error"
        >
          <Button v-if="isNotFound" variant="secondary" size="sm" @click="refreshLibrary">
            Refresh Library
          </Button>
        </ErrorBanner>

        <div class="mt-4 flex flex-wrap justify-end gap-2">
          <Button
            variant="secondary"
            size="md"
            :disabled="deleting"
            data-testid="delete-cancel"
            @click="cancel"
          >
            Cancel
          </Button>
          <Button
            variant="danger"
            size="md"
            :loading="deleting"
            data-testid="delete-confirm"
            @click="confirmDelete"
          >
            {{ deleting ? 'Deleting…' : 'Delete project' }}
          </Button>
        </div>
      </AlertDialogContent>
    </AlertDialogPortal>
  </AlertDialogRoot>
</template>

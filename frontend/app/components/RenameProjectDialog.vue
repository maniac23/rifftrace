<script setup lang="ts">
import { X } from 'lucide-vue-next'
import { computed, nextTick, ref, watch } from 'vue'
import {
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
} from 'reka-ui'
import { useActionError } from '~/composables/useActionError'
import { useDialogFocusReturn } from '~/composables/useDialogFocusReturn'
import { PROJECT_TITLE_MAX_LENGTH, validateProjectTitle } from '~/lib/project'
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
const nameInput = ref<HTMLInputElement | null>(null)
const initialName = ref('')
const name = ref('')
const isValidationActive = ref(false)
const isSaving = ref(false)
const { error, errorMessage, isNotFound, clearError, setError } = useActionError(
  'Could not rename the practice project.',
)

watch(
  () => [props.isOpen, props.project?.id] as const,
  ([isOpen]) => {
    if (!isOpen) return
    initialName.value = props.project?.name ?? ''
    name.value = initialName.value
    isValidationActive.value = false
    isSaving.value = false
    clearError()
  },
  { immediate: true },
)

watch(name, clearError)

const validation = computed(() => validateProjectTitle(name.value))
const shouldShowValidation = computed(() => isValidationActive.value && !validation.value.ok)
const validationMessage = computed(() => (validation.value.ok ? '' : validation.value.message))

function handleOpenChange(isNextOpen: boolean): void {
  if (isSaving.value && !isNextOpen) return
  emit('update:open', isNextOpen)
}

function handleOpenAutoFocus(event: Event): void {
  event.preventDefault()
  void nextTick(() => {
    nameInput.value?.focus()
    nameInput.value?.select()
  })
}

function refreshLibrary(): void {
  emit('update:open', false)
  void store.loadProjects()
}

async function submit(): Promise<void> {
  isValidationActive.value = true
  if (!props.project || isSaving.value || !validation.value.ok) return
  if (validation.value.value === initialName.value) {
    emit('update:open', false)
    return
  }

  isSaving.value = true
  clearError()
  try {
    await store.renameProject(props.project.id, validation.value.value)
    emit('update:open', false)
  } catch (caught) {
    setError(caught)
  } finally {
    isSaving.value = false
  }
}
</script>

<template>
  <DialogRoot :open="props.isOpen" @update:open="handleOpenChange">
    <DialogPortal>
      <DialogOverlay class="rt-dialog-overlay fixed inset-0 z-50" />
      <DialogContent
        class="rt-dialog-frame rt-dialog-surface w-[min(calc(100vw-2rem),440px)]"
        data-testid="rename-dialog"
        aria-modal="true"
        @open-auto-focus="handleOpenAutoFocus"
      >
        <div class="rt-dialog-header">
          <div class="min-w-0">
            <DialogTitle class="rt-dialog-title">
              Rename practice project
            </DialogTitle>
            <DialogDescription class="rt-dialog-description">
              Update the name shown in the Library.
            </DialogDescription>
          </div>
          <DialogClose as-child>
            <IconButton label="Close rename dialog" variant="ghost" size="sm">
              <Icon :icon="X" :size="16" />
            </IconButton>
          </DialogClose>
        </div>

        <form class="flex min-h-0 flex-1 flex-col" @submit.prevent="submit">
          <div class="rt-scrollbar rt-dialog-body">
            <label class="rt-field-label block text-text-secondary" for="rename-project-input">
              Practice project name
            </label>
            <input
              id="rename-project-input"
              ref="nameInput"
              v-model="name"
              type="text"
              :maxlength="PROJECT_TITLE_MAX_LENGTH"
              class="mt-1 h-9 w-full rounded-[var(--rt-radius-xs)] border border-border-default bg-surface-default px-2.5 text-ui text-text-primary transition-colors placeholder:text-text-muted focus:border-accent"
              placeholder="Practice project name"
              :aria-invalid="shouldShowValidation ? 'true' : undefined"
              :aria-describedby="shouldShowValidation ? 'rename-project-validation' : undefined"
              data-testid="rename-input"
              @input="isValidationActive = true"
            >
            <p
              v-if="shouldShowValidation"
              id="rename-project-validation"
              class="mt-1 text-xs text-danger-text"
              role="alert"
              data-testid="rename-validation"
            >
              {{ validationMessage }}
            </p>

            <ErrorBanner
              v-if="error"
              class="mt-3"
              title="Couldn't rename practice project"
              :message="errorMessage"
              data-testid="rename-error"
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
              :disabled="isSaving"
              data-testid="rename-cancel"
              @click="emit('update:open', false)"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="md"
              :disabled="isSaving || !validation.ok"
              :loading="isSaving"
              data-testid="rename-submit"
            >
              {{ isSaving ? 'Saving…' : 'Save name' }}
            </Button>
          </div>
        </form>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>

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
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
}>()

const store = usePracticeStore()
useDialogFocusReturn(() => props.isOpen)
const nameInput = ref<HTMLInputElement | null>(null)
const initialName = ref('')
const name = ref('')
const isTouched = ref(false)
const isSaving = ref(false)
const { error, errorMessage, isNotFound, clearError, setError } = useActionError(
  'Could not rename the project.',
)

watch(
  () => [props.isOpen, props.project?.id] as const,
  ([isOpen]) => {
    if (!isOpen) return
    initialName.value = props.project?.name ?? ''
    name.value = initialName.value
    isTouched.value = false
    isSaving.value = false
    clearError()
  },
  { immediate: true },
)

watch(name, clearError)

const validation = computed(() => validateProjectTitle(name.value))
const shouldShowValidation = computed(() => isTouched.value && !validation.value.ok)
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
  isTouched.value = true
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
      <DialogOverlay class="fixed inset-0 z-50 bg-surface-sunken/80" />
      <DialogContent
        class="fixed left-1/2 top-1/2 z-50 w-[min(calc(100vw-2rem),420px)] -translate-x-1/2 -translate-y-1/2 rounded-[var(--rt-radius-lg)] border border-border-default bg-surface-overlay p-4 shadow-[var(--rt-shadow-overlay)] outline-none"
        data-testid="rename-dialog"
        @open-auto-focus="handleOpenAutoFocus"
      >
        <div class="flex items-start justify-between gap-3">
          <div class="min-w-0">
            <DialogTitle class="text-sm font-semibold text-text-primary">
              Rename project
            </DialogTitle>
            <DialogDescription class="mt-1 text-helper text-text-muted">
              Update the name shown in the Library.
            </DialogDescription>
          </div>
          <DialogClose as-child>
            <IconButton label="Close rename dialog" variant="ghost" size="sm">
              <Icon :icon="X" :size="16" />
            </IconButton>
          </DialogClose>
        </div>

        <form class="mt-4" @submit.prevent="submit">
          <label class="block text-xs font-medium text-text-secondary" for="rename-project-input">
            Project name
          </label>
          <input
            id="rename-project-input"
            ref="nameInput"
            v-model="name"
            type="text"
            :maxlength="PROJECT_TITLE_MAX_LENGTH"
            class="mt-1.5 h-9 w-full rounded-[var(--rt-radius-sm)] border border-border-default bg-surface-sunken px-2.5 text-[13px] text-text-primary outline-none transition-colors placeholder:text-text-muted focus:border-accent"
            placeholder="Project name"
            data-testid="rename-input"
            @blur="isTouched = true"
          >
          <p
            v-if="shouldShowValidation"
            class="mt-1.5 text-xs text-flag-out-text"
            role="alert"
            data-testid="rename-validation"
          >
            {{ validationMessage }}
          </p>

          <ErrorBanner
            v-if="error"
            class="mt-3"
            title="Couldn't rename project"
            :message="errorMessage"
            data-testid="rename-error"
          >
            <Button v-if="isNotFound" variant="secondary" size="sm" @click="refreshLibrary">
              Refresh Library
            </Button>
          </ErrorBanner>

          <div class="mt-4 flex flex-wrap justify-end gap-2">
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

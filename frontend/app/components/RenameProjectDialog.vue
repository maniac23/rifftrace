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
import { PROJECT_TITLE_MAX_LENGTH, validateProjectTitle } from '~/lib/project'
import type { ProjectSummary } from '~/lib/schemas'
import { useStudioStore } from '~/stores/studio'

const props = defineProps<{
  isOpen: boolean
  project: ProjectSummary | null
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
}>()

const store = useStudioStore()
const titleInput = ref<HTMLInputElement | null>(null)
const initialTitle = ref('')
const title = ref('')
const isTouched = ref(false)
const isSaving = ref(false)
const { error, errorMessage, isNotFound, clearError, setError } = useActionError(
  'Could not rename the project.',
)

watch(
  () => [props.isOpen, props.project?.id] as const,
  ([isOpen]) => {
    if (!isOpen) return
    initialTitle.value = props.project?.title ?? ''
    title.value = initialTitle.value
    isTouched.value = false
    isSaving.value = false
    clearError()
  },
  { immediate: true },
)

watch(title, clearError)

const validation = computed(() => validateProjectTitle(title.value))
const trimmedTitle = computed(() => title.value.trim())
const shouldShowValidation = computed(() => isTouched.value && !validation.value.ok)
const validationMessage = computed(() => (validation.value.ok ? '' : validation.value.message))

function handleOpenChange(isNextOpen: boolean): void {
  if (isSaving.value && !isNextOpen) return
  emit('update:open', isNextOpen)
}

function handleOpenAutoFocus(event: Event): void {
  event.preventDefault()
  void nextTick(() => {
    titleInput.value?.focus()
    titleInput.value?.select()
  })
}

function refreshLibrary(): void {
  emit('update:open', false)
  void store.loadProjects()
}

async function submit(): Promise<void> {
  isTouched.value = true
  if (!props.project || isSaving.value || !validation.value.ok) return
  if (validation.value.value === initialTitle.value) {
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
              Choose a short name for this riff. Leading and trailing spaces are removed.
            </DialogDescription>
          </div>
          <DialogClose as-child>
            <IconButton
              label="Close rename dialog"
              variant="ghost"
              size="sm"
              :disabled="isSaving"
            >
              <Icon :icon="X" :size="16" />
            </IconButton>
          </DialogClose>
        </div>

        <form class="mt-4 flex flex-col gap-3" novalidate @submit.prevent="submit">
          <div class="min-w-0">
            <label
              for="rename-project-title"
              class="mb-1 block text-xs font-medium text-text-secondary"
            >
              Project title
            </label>
            <input
              id="rename-project-title"
              ref="titleInput"
              v-model="title"
              type="text"
              autocomplete="off"
              spellcheck="false"
              :disabled="isSaving"
              :aria-invalid="shouldShowValidation || undefined"
              :aria-describedby="
                shouldShowValidation ? 'rename-project-title-error' : 'rename-project-title-hint'
              "
              class="h-8 w-full rounded-[var(--rt-radius-sm)] border bg-surface-sunken px-2.5 text-[13px] text-text-primary outline-none transition-colors placeholder:text-text-muted disabled:cursor-not-allowed disabled:opacity-60"
              :class="
                shouldShowValidation
                  ? 'border-flag-out-base focus:border-flag-out-base'
                  : 'border-border-default focus:border-accent'
              "
              data-testid="rename-input"
            >
            <div class="mt-1 flex items-start justify-between gap-2">
              <p
                v-if="shouldShowValidation"
                id="rename-project-title-error"
                role="alert"
                class="text-xs text-flag-out-text"
                data-testid="rename-validation"
              >
                {{ validationMessage }}
              </p>
              <p v-else id="rename-project-title-hint" class="text-helper text-text-muted">
                Enter 1–{{ PROJECT_TITLE_MAX_LENGTH }} characters.
              </p>
              <span
                class="rt-numeric shrink-0 text-[11px] text-text-muted"
                :class="shouldShowValidation ? 'text-flag-out-text' : ''"
              >
                {{ trimmedTitle.length }}/{{ PROJECT_TITLE_MAX_LENGTH }}
              </span>
            </div>
          </div>

          <ErrorBanner
            v-if="error"
            title="Couldn't rename project"
            :message="errorMessage"
            data-testid="rename-error"
          >
            <Button v-if="isNotFound" variant="secondary" size="sm" @click="refreshLibrary">
              Refresh Library
            </Button>
          </ErrorBanner>

          <div class="flex justify-end gap-2">
            <DialogClose as-child>
              <Button
                variant="secondary"
                size="md"
                :disabled="isSaving"
                data-testid="rename-cancel"
              >
                Cancel
              </Button>
            </DialogClose>
            <Button
              variant="primary"
              size="md"
              type="submit"
              :loading="isSaving"
              data-testid="rename-submit"
            >
              {{ isSaving ? 'Saving…' : 'Save title' }}
            </Button>
          </div>
        </form>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>

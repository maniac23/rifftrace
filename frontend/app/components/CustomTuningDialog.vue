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
import {
  CUSTOM_TUNING_NAME_MAX_LENGTH,
  CUSTOM_TUNING_STRING_NUMBERS,
  draftFromTuning,
  emptyCustomTuningDraft,
  formatOpenPitchPreview,
  validateCustomTuning,
} from '~/lib/tunings'
import { useStudioStore } from '~/stores/studio'

const props = defineProps<{
  isOpen: boolean
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
}>()

const store = useStudioStore()
const nameInput = ref<HTMLInputElement | null>(null)
const name = ref('')
const openPitches = ref<Record<number, string>>({})
const isTouched = ref(false)
const isSaving = ref(false)
const { error, errorMessage, clearError, setError } = useActionError(
  'Could not save the custom tuning.',
)

watch(
  () => props.isOpen,
  (isOpen) => {
    if (!isOpen) return
    const tuning = store.activeProject?.tuning
    const draft = tuning ? draftFromTuning(tuning) : emptyCustomTuningDraft()
    name.value = draft.name
    openPitches.value = { ...draft.openPitches }
    isTouched.value = false
    isSaving.value = false
    clearError()
  },
  { immediate: true },
)

watch([name, openPitches], clearError, { deep: true })

const validation = computed(() =>
  validateCustomTuning({ name: name.value, openPitches: openPitches.value }),
)
const trimmedName = computed(() => name.value.trim())
const shouldShowValidation = computed(() => isTouched.value && !validation.value.ok)
const nameError = computed(() => {
  if (!shouldShowValidation.value || validation.value.ok) return ''
  return validation.value.errors.name ?? ''
})
const hasOpenPitchError = computed(
  () => !validation.value.ok && Object.keys(validation.value.errors.openPitches).length > 0,
)

function openPitchError(stringNumber: number): string {
  if (!shouldShowValidation.value || validation.value.ok) return ''
  return validation.value.errors.openPitches[stringNumber] ?? ''
}

function handleOpenChange(nextOpen: boolean): void {
  if (isSaving.value && !nextOpen) return
  emit('update:open', nextOpen)
}

function handleOpenAutoFocus(event: Event): void {
  event.preventDefault()
  void nextTick(() => {
    nameInput.value?.focus()
    nameInput.value?.select()
  })
}

async function submit(): Promise<void> {
  isTouched.value = true
  if (isSaving.value || !validation.value.ok) return

  isSaving.value = true
  clearError()
  try {
    await store.changeTuning({ tuning: validation.value.tuning })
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
        class="rt-scrollbar fixed left-1/2 top-1/2 z-50 max-h-[calc(100vh-2rem)] w-[min(calc(100vw-2rem),460px)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-[var(--rt-radius-lg)] border border-border-default bg-surface-overlay p-4 shadow-[var(--rt-shadow-overlay)] outline-none"
        data-testid="custom-tuning-dialog"
        @open-auto-focus="handleOpenAutoFocus"
      >
        <div class="flex items-start justify-between gap-3">
          <div class="min-w-0">
            <DialogTitle class="text-sm font-semibold text-text-primary">
              Custom tuning
            </DialogTitle>
            <DialogDescription class="mt-1 text-helper text-text-muted">
              Name the tuning and set each string's open MIDI pitch, from String 6 (low) to
              String 1 (high).
            </DialogDescription>
          </div>
          <DialogClose as-child>
            <IconButton
              label="Close custom tuning dialog"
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
              for="custom-tuning-name"
              class="mb-1 block text-xs font-medium text-text-secondary"
            >
              Tuning name
            </label>
            <input
              id="custom-tuning-name"
              ref="nameInput"
              v-model="name"
              type="text"
              autocomplete="off"
              spellcheck="false"
              :disabled="isSaving"
              :aria-invalid="Boolean(nameError) || undefined"
              :aria-describedby="nameError ? 'custom-tuning-name-error' : undefined"
              class="h-8 w-full rounded-[var(--rt-radius-sm)] border bg-surface-sunken px-2.5 text-[13px] text-text-primary outline-none transition-colors placeholder:text-text-muted disabled:cursor-not-allowed disabled:opacity-60"
              :class="
                nameError
                  ? 'border-flag-out-base focus:border-flag-out-base'
                  : 'border-border-default focus:border-accent'
              "
              data-testid="custom-tuning-name"
            >
            <div class="mt-1 flex items-start justify-between gap-2">
              <p
                v-if="nameError"
                id="custom-tuning-name-error"
                role="alert"
                class="text-xs text-flag-out-text"
                data-testid="custom-tuning-name-error"
              >
                {{ nameError }}
              </p>
              <p v-else class="text-helper text-text-muted">Enter 1–80 characters.</p>
              <span
                class="rt-numeric shrink-0 text-[11px] text-text-muted"
                :class="nameError ? 'text-flag-out-text' : ''"
              >
                {{ trimmedName.length }}/{{ CUSTOM_TUNING_NAME_MAX_LENGTH }}
              </span>
            </div>
          </div>

          <fieldset class="min-w-0">
            <legend class="mb-1.5 block text-xs font-medium text-text-secondary">
              Open pitches
            </legend>
            <div class="grid min-w-0 grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div
                v-for="stringNumber in CUSTOM_TUNING_STRING_NUMBERS"
                :key="stringNumber"
                class="min-w-0 rounded-[var(--rt-radius-md)] border border-border-subtle bg-surface-sunken p-2"
              >
                <div class="flex items-center justify-between gap-2">
                  <label
                    :for="`custom-tuning-pitch-${stringNumber}`"
                    class="text-xs font-medium text-text-secondary"
                  >
                    String {{ stringNumber }}
                  </label>
                  <span
                    class="rt-numeric text-[11px] text-text-muted"
                    aria-hidden="true"
                    :data-testid="`custom-tuning-preview-${stringNumber}`"
                  >
                    {{ formatOpenPitchPreview(openPitches[stringNumber] ?? '') }}
                  </span>
                </div>
                <input
                  :id="`custom-tuning-pitch-${stringNumber}`"
                  v-model="openPitches[stringNumber]"
                  type="text"
                  inputmode="numeric"
                  autocomplete="off"
                  spellcheck="false"
                  :disabled="isSaving"
                  :aria-label="`String ${stringNumber} open pitch`"
                  :aria-invalid="Boolean(openPitchError(stringNumber)) || undefined"
                  :aria-describedby="
                    openPitchError(stringNumber)
                      ? `custom-tuning-pitch-${stringNumber}-error`
                      : undefined
                  "
                  class="rt-numeric mt-1 h-8 w-full rounded-[var(--rt-radius-sm)] border bg-surface-default px-2 text-[13px] text-text-primary outline-none transition-colors disabled:cursor-not-allowed disabled:opacity-60"
                  :class="
                    openPitchError(stringNumber)
                      ? 'border-flag-out-base focus:border-flag-out-base'
                      : 'border-border-default focus:border-accent'
                  "
                  :data-testid="`custom-tuning-open-pitch-${stringNumber}`"
                >
                <p
                  v-if="openPitchError(stringNumber)"
                  :id="`custom-tuning-pitch-${stringNumber}-error`"
                  role="alert"
                  class="mt-1 text-[11px] leading-snug text-flag-out-text"
                  :data-testid="`custom-tuning-pitch-error-${stringNumber}`"
                >
                  {{ openPitchError(stringNumber) }}
                </p>
              </div>
            </div>
            <p
              v-if="hasOpenPitchError"
              class="mt-1.5 text-helper text-text-muted"
              data-testid="custom-tuning-pitch-hint"
            >
              Use whole-number MIDI pitches from 0 to 127. Middle C is 60.
            </p>
          </fieldset>

          <ErrorBanner
            v-if="error"
            title="Couldn't save custom tuning"
            :message="errorMessage"
            data-testid="custom-tuning-error"
          />

          <div class="flex justify-end gap-2">
            <DialogClose as-child>
              <Button
                variant="secondary"
                size="md"
                :disabled="isSaving"
                data-testid="custom-tuning-cancel"
              >
                Cancel
              </Button>
            </DialogClose>
            <Button
              variant="primary"
              size="md"
              type="submit"
              :loading="isSaving"
              data-testid="custom-tuning-submit"
            >
              {{ isSaving ? 'Saving…' : 'Save tuning' }}
            </Button>
          </div>
        </form>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>

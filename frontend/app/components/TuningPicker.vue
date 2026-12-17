<script setup lang="ts">
import { Pencil } from 'lucide-vue-next'
import { computed, ref } from 'vue'
import { useActionError } from '~/composables/useActionError'
import {
  BUILTIN_TUNINGS,
  CUSTOM_TUNING_ID,
  isBuiltinTuningId,
} from '~/lib/tunings'
import { useStudioStore } from '~/stores/studio'

const store = useStudioStore()
const isSwitching = ref(false)
const isCustomDialogOpen = ref(false)
const { error, errorMessage, clearError, setError } = useActionError('Could not change the tuning.')

const project = computed(() => store.activeProject)

const selectedValue = computed(() => {
  const tuning = project.value?.tuning
  if (!tuning) return ''
  return isBuiltinTuningId(tuning.id) ? tuning.id : CUSTOM_TUNING_ID
})

const customOptionLabel = computed(() => {
  const tuning = project.value?.tuning
  if (tuning?.id === CUSTOM_TUNING_ID) return tuning.name
  return 'Custom tuning…'
})

const isCustomTuningActive = computed(() => project.value?.tuning.id === CUSTOM_TUNING_ID)

function openCustomDialog(): void {
  clearError()
  isCustomDialogOpen.value = true
}

async function handleChange(event: Event): Promise<void> {
  const target = event.target
  if (!(target instanceof HTMLSelectElement)) return
  const value = target.value
  clearError()

  if (value === CUSTOM_TUNING_ID) {
    target.value = selectedValue.value
    openCustomDialog()
    return
  }
  if (!isBuiltinTuningId(value)) {
    target.value = selectedValue.value
    return
  }
  if (project.value?.tuning.id === value) return

  isSwitching.value = true
  try {
    await store.changeTuning({ tuningId: value })
  } catch (caught) {
    setError(caught)
    target.value = selectedValue.value
  } finally {
    isSwitching.value = false
  }
}
</script>

<template>
  <div class="relative flex items-center gap-1">
    <label for="tuning-picker" class="sr-only">Tuning</label>
    <select
      id="tuning-picker"
      :value="selectedValue"
      :disabled="isSwitching"
      class="h-8 w-[7.25rem] cursor-pointer truncate rounded-[var(--rt-radius-sm)] border border-border-default bg-surface-sunken px-2 text-xs text-text-primary outline-none transition-colors duration-[var(--rt-motion-fast)] focus:border-accent disabled:cursor-not-allowed disabled:opacity-60 sm:w-[9.5rem]"
      data-testid="tuning-picker"
      @change="handleChange"
    >
      <option v-for="tuning in BUILTIN_TUNINGS" :key="tuning.id" :value="tuning.id">
        {{ tuning.name }}
      </option>
      <option :value="CUSTOM_TUNING_ID">{{ customOptionLabel }}</option>
    </select>
    <Tooltip v-if="isCustomTuningActive" content="Edit custom tuning" side="bottom">
      <IconButton
        label="Edit custom tuning"
        variant="secondary"
        size="sm"
        data-testid="tuning-edit-custom"
        @click="openCustomDialog()"
      >
        <Icon :icon="Pencil" :size="16" />
      </IconButton>
    </Tooltip>

    <div
      v-if="error"
      class="absolute right-0 top-[calc(100%+0.375rem)] z-40 w-72 max-w-[calc(100vw-1rem)]"
    >
      <ErrorBanner
        title="Couldn't change the tuning"
        :message="errorMessage"
        dismissible
        data-testid="tuning-error"
        @dismiss="clearError()"
      />
    </div>
  </div>

  <CustomTuningDialog
    :is-open="isCustomDialogOpen"
    @update:open="isCustomDialogOpen = $event"
  />
</template>

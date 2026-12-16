<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import {
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
} from 'reka-ui'
import { PencilLine } from 'lucide-vue-next'
import { useStudioStore } from '~/stores/studio'

const props = defineProps<{
  open: boolean
  projectId: string
  initialTitle: string
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
}>()

const store = useStudioStore()
const draft = ref('')
const error = ref('')
const inputEl = ref<HTMLInputElement | null>(null)

watch(
  () => props.open,
  async (open) => {
    if (!open) return
    draft.value = props.initialTitle
    error.value = ''
    await nextTick()
    inputEl.value?.focus()
    inputEl.value?.select()
  },
)

function close(): void {
  emit('update:open', false)
}

function submit(): void {
  const title = draft.value.trim().replace(/\s+/g, ' ')
  if (!title) {
    error.value = 'Enter a project name before saving.'
    inputEl.value?.focus()
    return
  }
  if (title.length > 80) {
    error.value = 'Keep the project name to 80 characters or fewer.'
    inputEl.value?.focus()
    return
  }
  if (!store.renameProject(props.projectId, title)) {
    error.value = 'That name could not be saved. Try again.'
    return
  }
  emit('update:open', false)
}
</script>

<template>
  <DialogRoot :open="props.open" @update:open="emit('update:open', $event)">
    <DialogPortal>
      <DialogOverlay class="fixed inset-0 z-[70] bg-surface-sunken/75" />
      <DialogContent
        class="fixed left-1/2 top-1/2 z-[80] w-[min(420px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 rounded-[var(--rt-radius-lg)] border border-border-default bg-surface-overlay p-4 shadow-[var(--rt-shadow-overlay)] focus:outline-none"
      >
        <form @submit.prevent="submit">
          <div class="flex items-start gap-3">
            <span
              class="flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--rt-radius-md)] border border-border-subtle bg-surface-default text-accent"
              aria-hidden="true"
            >
              <PencilLine :size="15" :stroke-width="2" />
            </span>
            <div class="min-w-0 flex-1">
              <DialogTitle class="text-[15px] font-semibold leading-6 text-text-primary">
                Rename project
              </DialogTitle>
              <DialogDescription class="mt-1 text-[12px] leading-relaxed text-text-secondary">
                This changes the title shown in your library and in export filenames.
              </DialogDescription>
            </div>
          </div>

          <div class="mt-4">
            <label
              for="rename-project-input"
              class="text-[11px] font-semibold uppercase tracking-[0.1em] text-text-muted"
            >
              Project name
            </label>
            <input
              id="rename-project-input"
              ref="inputEl"
              v-model="draft"
              type="text"
              maxlength="80"
              autocomplete="off"
              class="mt-1.5 h-9 w-full rounded-[var(--rt-radius-md)] border border-border-default bg-surface-sunken px-2.5 text-[13px] text-text-primary outline-none transition-colors placeholder:text-text-muted focus:border-accent focus-visible:ring-2 focus-visible:ring-focus"
              :aria-invalid="error ? 'true' : undefined"
              aria-describedby="rename-project-help"
              @input="error = ''"
            />
            <div
              id="rename-project-help"
              class="mt-1.5 flex items-start justify-between gap-3 text-[11px] leading-4"
            >
              <span v-if="error" class="text-flag-out-text" role="alert">{{ error }}</span>
              <span v-else class="text-text-muted">Up to 80 characters. You can rename it again later.</span>
              <span class="rt-numeric shrink-0 text-text-muted">{{ draft.length }}/80</span>
            </div>
          </div>

          <div class="mt-4 flex items-center justify-end gap-2">
            <DialogClose as-child>
              <Button size="sm" variant="secondary" @click="close">Cancel</Button>
            </DialogClose>
            <Button type="submit" size="sm" variant="primary">Save name</Button>
          </div>
        </form>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>

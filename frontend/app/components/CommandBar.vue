<script setup lang="ts">
import { AudioWaveform, ChevronLeft, LayoutGrid, Moon, Pencil, Sun, Trash2 } from 'lucide-vue-next'
import { computed, ref } from 'vue'
import { usePracticeStore, VIEWS } from '~/stores/practice'

const store = usePracticeStore()
const isRenameOpen = ref(false)
const isDeleteOpen = ref(false)

const themeLabel = computed(() =>
  store.theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme',
)
const activeSummary = computed(() => {
  if (!store.activeProjectId) return null
  return store.projects.find((project) => project.id === store.activeProjectId) ?? null
})
</script>

<template>
  <header
    class="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-border-subtle bg-surface-default px-2.5 sm:px-3"
  >
    <div class="flex min-w-0 items-center gap-1.5">
      <button
        type="button"
        class="flex h-8 shrink-0 items-center gap-2 rounded-[var(--rt-radius-md)] px-1.5 transition-colors duration-[var(--rt-motion-fast)] hover:bg-surface-raised"
        aria-label="RiffTrace — back to library"
        @click="store.goToLibrary()"
      >
        <span
          class="flex h-7 w-7 items-center justify-center rounded-[var(--rt-radius-sm)] bg-accent text-on-accent shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]"
        >
          <Icon :icon="AudioWaveform" :size="16" />
        </span>
        <span
          class="brand-wordmark hidden text-[13px] font-semibold tracking-[-0.01em] text-text-primary sm:inline"
        >
          RiffTrace
        </span>
      </button>

      <span class="mx-0.5 h-5 w-px bg-border-subtle sm:mx-1" aria-hidden="true" />

      <template v-if="store.view === VIEWS.LIBRARY">
        <span class="flex min-w-0 items-center gap-1.5 text-[13px] text-text-secondary">
          <Icon :icon="LayoutGrid" :size="16" class="text-text-muted" />
          <span class="truncate">Library</span>
        </span>
      </template>

      <template v-else>
        <button
          type="button"
          class="inline-flex h-8 shrink-0 items-center gap-1 rounded-[var(--rt-radius-sm)] px-1.5 text-xs text-text-muted transition-colors duration-[var(--rt-motion-fast)] hover:bg-surface-raised hover:text-text-primary"
          aria-label="Back to library"
          data-testid="back-to-library"
          @click="store.goToLibrary()"
        >
          <Icon :icon="ChevronLeft" :size="16" />
          <span class="hidden md:inline">Library</span>
        </button>
        <span class="hidden text-text-muted md:inline" aria-hidden="true">/</span>
        <span
          v-if="store.activeProject"
          class="min-w-0 truncate text-[13px] font-medium text-text-primary"
          data-testid="command-bar-project-name"
        >
          {{ store.activeProject.name }}
        </span>
        <span v-else class="min-w-0 truncate text-[13px] text-text-muted">Project</span>
      </template>
    </div>

    <div class="flex min-w-0 items-center gap-1.5">
      <template v-if="store.view === VIEWS.PROJECT">
        <Button
          size="sm"
          variant="secondary"
          :disabled="!activeSummary"
          aria-label="Rename project"
          data-testid="command-bar-rename-project"
          @click="isRenameOpen = true"
        >
          <Icon :icon="Pencil" :size="16" />
          <span class="hidden sm:inline">Rename</span>
        </Button>
        <Button
          size="sm"
          variant="ghost"
          :disabled="!activeSummary"
          aria-label="Delete project"
          data-testid="command-bar-delete-project"
          @click="isDeleteOpen = true"
        >
          <Icon :icon="Trash2" :size="16" />
          <span class="hidden sm:inline">Delete</span>
        </Button>
      </template>

      <template v-else>
        <Tooltip :content="themeLabel" side="bottom">
          <IconButton :label="themeLabel" variant="secondary" @click="store.toggleTheme()">
            <Icon :icon="store.theme === 'dark' ? Sun : Moon" :size="16" />
          </IconButton>
        </Tooltip>
      </template>
    </div>

    <RenameProjectDialog
      :is-open="isRenameOpen"
      :project="activeSummary"
      @update:open="isRenameOpen = $event"
    />
    <DeleteProjectDialog
      :is-open="isDeleteOpen"
      :project="activeSummary"
      @update:open="isDeleteOpen = $event"
    />
  </header>
</template>

<style scoped>
@media (min-width: 1280px) and (max-width: 1359px) {
  .brand-wordmark {
    display: none;
  }
}
</style>

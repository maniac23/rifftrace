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
    class="flex shrink-0 items-center border-b bg-surface-canvas"
    :class="
      store.view === VIEWS.LIBRARY
        ? 'h-[62px] border-border-default'
        : 'h-[58px] border-border-field'
    "
    data-testid="command-bar"
  >
    <div
      class="mx-auto flex h-full w-full max-w-[1440px] min-w-0 items-center justify-between gap-3 px-4"
      :class="store.view === VIEWS.PROJECT ? 'sm:px-[22px]' : 'sm:px-6'"
    >
      <div class="flex min-w-0 items-center" :class="store.view === VIEWS.PROJECT ? 'gap-2.5' : 'gap-2 sm:gap-3'">
        <button
          v-if="store.view === VIEWS.PROJECT"
          type="button"
          class="group flex h-8 shrink-0 items-center gap-2 rounded-[var(--rt-radius-md)] px-0 focus-visible:bg-surface-raised"
          aria-label="RiffTrace — back to library"
          @click="store.goToLibrary()"
        >
          <span
            class="flex h-7 w-7 items-center justify-center rounded-[var(--rt-radius-md)] bg-text-primary text-accent-fill transition-transform duration-[var(--rt-motion-base)] group-hover:-rotate-[4deg] group-hover:scale-[1.04]"
          >
            <Icon :icon="AudioWaveform" :size="16" />
          </span>
          <span class="brand-wordmark hidden text-body font-bold tracking-[-0.025em] text-text-primary sm:inline">
            RiffTrace
          </span>
        </button>
        <div
          v-else
          class="flex h-9 shrink-0 items-center gap-2.5 px-1"
          data-testid="command-bar-brand"
        >
          <span
            class="flex h-7 w-7 items-center justify-center rounded-[var(--rt-radius-md)] bg-text-primary text-surface-canvas"
          >
            <Icon :icon="AudioWaveform" :size="16" />
          </span>
          <span class="brand-wordmark hidden text-title font-semibold tracking-[-0.025em] text-text-primary sm:inline">
            RiffTrace
          </span>
        </div>

        <span
          class="w-px"
          :class="store.view === VIEWS.PROJECT ? 'mx-0.5 h-[18px] bg-border-field' : 'h-5 bg-border-default'"
          aria-hidden="true"
        />

        <template v-if="store.view === VIEWS.LIBRARY">
          <span class="flex min-w-0 items-center gap-1.5">
            <Icon :icon="LayoutGrid" :size="16" class="text-accent" />
            <span class="rt-field-label rt-cmd-breadcrumb truncate uppercase tracking-[0.1em] text-text-secondary">Library</span>
          </span>
        </template>

        <template v-else>
          <button
            type="button"
            class="inline-flex h-7 shrink-0 items-center gap-0.5 rounded-[var(--rt-radius-md)] px-1.5 font-mono text-micro font-semibold uppercase tracking-[0.02em] text-text-secondary transition-colors duration-[var(--rt-motion-fast)] hover:bg-surface-raised hover:text-text-primary"
            aria-label="Back to library"
            data-testid="back-to-library"
            @click="store.goToLibrary()"
          >
            <Icon :icon="ChevronLeft" :size="16" />
            <span class="hidden md:inline">Library</span>
          </button>
          <span class="hidden text-helper text-text-muted md:inline" aria-hidden="true">/</span>
          <span
            v-if="store.activeProject"
            class="min-w-0 truncate text-ui font-semibold tracking-[-0.015em] text-text-primary"
            data-testid="command-bar-project-name"
          >
            {{ store.activeProject.name }}
          </span>
          <span v-else class="min-w-0 truncate text-ui text-text-muted">Project</span>
        </template>
      </div>

      <div class="flex min-w-0 items-center" :class="store.view === VIEWS.PROJECT ? 'gap-1' : 'gap-1.5'">
        <template v-if="store.view === VIEWS.PROJECT">
          <Button
            size="sm"
            variant="secondary"
            class="rt-cmd-action"
            :disabled="!activeSummary"
            aria-label="Rename practice project"
            data-testid="command-bar-rename-project"
            @click="isRenameOpen = true"
          >
            <Icon :icon="Pencil" :size="16" />
            <span class="hidden sm:inline">Rename</span>
          </Button>
          <Button
            size="sm"
            variant="ghost"
            class="rt-cmd-quiet"
            :disabled="!activeSummary"
            aria-label="Delete practice project"
            data-testid="command-bar-delete-project"
            @click="isDeleteOpen = true"
          >
            <Icon :icon="Trash2" :size="16" />
            <span class="hidden sm:inline">Delete</span>
          </Button>
        </template>

        <template v-else>
          <Tooltip :content="themeLabel" side="bottom">
            <IconButton
              :label="themeLabel"
              variant="secondary"
              data-testid="command-bar-theme-toggle"
              @click="store.toggleTheme()"
            >
              <Icon :icon="store.theme === 'dark' ? Sun : Moon" :size="16" />
            </IconButton>
          </Tooltip>
        </template>
      </div>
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
.rt-cmd-breadcrumb {
  font-size: var(--rt-text-label);
}

.rt-cmd-action {
  height: 30px;
  gap: 6px;
  padding: 0 9px;
  border: 1px solid var(--rt-border-field);
  border-radius: var(--rt-radius-md);
  background: transparent;
  color: var(--rt-text-primary);
  font-size: var(--rt-text-small);
  font-weight: 600;
}

.rt-cmd-action:hover {
  border-color: var(--rt-border-field);
  background: var(--rt-surface-sunken);
}

.rt-cmd-quiet {
  height: 30px;
  gap: 6px;
  padding: 0 6px;
  border: 1px solid transparent;
  border-radius: var(--rt-radius-md);
  background: transparent;
  color: var(--rt-text-secondary);
  font-size: var(--rt-text-small);
  font-weight: 600;
}

.rt-cmd-quiet:hover {
  border-color: var(--rt-border-field);
  background: transparent;
  color: var(--rt-text-primary);
}
</style>

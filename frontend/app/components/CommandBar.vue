<script setup lang="ts">
import { AudioWaveform, ChevronLeft, Keyboard, LayoutGrid, Moon, Sun } from 'lucide-vue-next'
import { computed, ref, watch } from 'vue'
import {
  PopoverContent,
  PopoverPortal,
  PopoverRoot,
  PopoverTrigger,
} from 'reka-ui'
import { hasActiveFlags } from '~/lib/notes'
import { SHORTCUT_DEFINITIONS } from '~/lib/shortcuts'
import { useStudioStore } from '~/stores/studio'

const store = useStudioStore()
const isHelpOpen = ref(false)

const themeLabel = computed(() =>
  store.theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme',
)
const editorNotes = computed(() =>
  store.view === 'editor' && store.activeProject && store.activeProject.notes.length > 0
    ? store.activeProject.notes
    : null,
)
const hasFlaggedNotes = computed(
  () => store.activeProject?.notes.some(hasActiveFlags) ?? false,
)
const visibleShortcuts = computed(() =>
  SHORTCUT_DEFINITIONS.filter(
    (definition) => !definition.hasFlaggedNotesRequirement || hasFlaggedNotes.value,
  ),
)

watch(
  () => [store.view, store.activeProject?.id] as const,
  () => {
    isHelpOpen.value = false
  },
)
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

      <template v-if="store.view === 'library'">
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
          @click="store.goToLibrary()"
        >
          <Icon :icon="ChevronLeft" :size="16" />
          <span class="hidden md:inline">Library</span>
        </button>
        <span class="hidden text-text-muted md:inline" aria-hidden="true">/</span>
        <span
          v-if="store.activeProject"
          class="min-w-0 truncate text-[13px] font-medium text-text-primary"
          :title="store.activeProject.title"
        >
          {{ store.activeProject.title }}
        </span>
        <span v-else class="truncate text-[13px] text-text-muted">Project</span>
      </template>
    </div>

    <div class="flex shrink-0 items-center gap-1">
      <template v-if="store.view === 'editor' && store.activeProject">
        <UndoRedoControls />
        <TransportControls />
        <TempoControl />
        <TimeSignatureControl />
        <QuantizationMenu />
        <TuningPicker />
        <ExportMenu />
        <PopoverRoot :open="isHelpOpen" @update:open="isHelpOpen = $event">
          <PopoverTrigger as-child>
            <IconButton
              label="Keyboard shortcuts"
              variant="secondary"
              data-testid="shortcuts-help-trigger"
            >
              <Icon :icon="Keyboard" :size="16" />
            </IconButton>
          </PopoverTrigger>
          <PopoverPortal>
            <PopoverContent
              side="bottom"
              align="end"
              :side-offset="6"
              aria-label="Keyboard shortcuts"
              class="z-50 w-[min(calc(100vw-1rem),22rem)] rounded-[var(--rt-radius-lg)] border border-border-default bg-surface-overlay p-3 shadow-[var(--rt-shadow-panel)] outline-none"
              data-testid="shortcuts-help"
            >
              <h2 class="mb-2 text-sm font-semibold text-text-primary">Keyboard shortcuts</h2>
              <ul class="flex flex-col gap-1.5">
                <li
                  v-for="definition in visibleShortcuts"
                  :key="definition.action"
                  class="flex items-center justify-between gap-4 text-xs text-text-secondary"
                  :data-shortcut-action="definition.action"
                >
                  <span>{{ definition.label }}</span>
                  <span class="flex shrink-0 items-center gap-1">
                    <kbd
                      v-for="key in definition.keys"
                      :key="key"
                      class="rt-kbd"
                    >{{ key }}</kbd>
                  </span>
                </li>
              </ul>
              <p
                class="mt-3 border-t border-border-subtle pt-2 text-[11px] leading-4 text-text-muted"
                data-testid="shortcuts-help-conflicts"
              >
                Shortcuts are ignored while typing or when a dialog, menu, or popover is open.
                Focused buttons keep Space, the waveform keeps its arrow-key seeking, and
                Cmd/Ctrl+L remains the browser address bar. Undo and Redo use Cmd/Ctrl+Z,
                Shift+Cmd/Ctrl+Z, and Ctrl+Y outside editable fields.
              </p>
            </PopoverContent>
          </PopoverPortal>
        </PopoverRoot>
      </template>
      <div
        v-if="editorNotes"
        class="hidden max-w-md min-w-0 items-center 2xl:flex"
        data-testid="command-bar-flag-summary"
      >
        <FlagSummary :notes="editorNotes" />
      </div>
      <Tooltip :content="themeLabel" side="bottom">
        <IconButton :label="themeLabel" variant="secondary" @click="store.toggleTheme()">
          <Icon :icon="store.theme === 'dark' ? Sun : Moon" :size="16" />
        </IconButton>
      </Tooltip>
    </div>
  </header>
</template>

<style scoped>
@media (min-width: 1280px) and (max-width: 1359px) {
  .brand-wordmark {
    display: none;
  }
}
</style>

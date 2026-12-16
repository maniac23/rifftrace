<script setup lang="ts">
import {
  PopoverContent,
  PopoverPortal,
  PopoverRoot,
  PopoverTrigger,
} from 'reka-ui'
import {
  AudioWaveform,
  ChevronLeft,
  CircleHelp,
  LayoutGrid,
  Moon,
  Palette,
  Redo2,
  Sun,
  Undo2,
} from 'lucide-vue-next'
import { computed } from 'vue'
import { useStudioStore } from '~/stores/studio'
import { SHORTCUT_GROUPS } from '~/lib/shortcuts'

const store = useStudioStore()
const commandLayout = computed(
  () => store.view === 'editor' && !!store.activeProject && store.commandBarPrototype === 'command',
)

const themeLabel = computed(() =>
  store.theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme',
)

const undoLabel = computed(() =>
  store.undoLabel ? `Undo ${store.undoLabel}` : 'Nothing to undo yet',
)
const redoLabel = computed(() =>
  store.redoLabel ? `Redo ${store.redoLabel}` : 'Nothing to redo yet',
)

const visibleShortcutGroups = computed(() =>
  SHORTCUT_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => !item.requiresFlagged || store.flags.total > 0),
  })).filter((group) => group.items.length > 0),
)
</script>

<template>
  <header
    class="flex shrink-0 items-center justify-between gap-x-2 gap-y-1 border-b border-border-subtle bg-surface-default px-2.5 sm:px-3"
    :class="
      commandLayout
        ? 'min-h-12 flex-wrap py-1.5 min-[1280px]:h-12 min-[1280px]:flex-nowrap min-[1280px]:py-0'
        : 'h-12 gap-3'
    "
  >
    <div class="order-1 flex min-w-0 items-center gap-1.5">
      <button
        id="command-bar-home"
        type="button"
        class="flex h-8 shrink-0 items-center gap-2 rounded-[var(--rt-radius-md)] px-1.5 transition-colors duration-[var(--rt-motion-fast)] hover:bg-surface-raised"
        aria-label="RiffTrace — back to library"
        @click="store.goToLibrary()"
      >
        <span
          class="flex h-7 w-7 items-center justify-center rounded-[var(--rt-radius-sm)] bg-accent text-on-accent shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]"
        >
          <AudioWaveform :size="16" :stroke-width="2.2" aria-hidden="true" />
        </span>
        <span
          class="font-semibold tracking-[-0.01em] text-text-primary"
          :class="commandLayout ? 'hidden text-[13px] min-[1360px]:inline' : 'hidden text-[13px] sm:inline'"
        >
          RiffTrace
        </span>
      </button>

      <span
        v-if="!commandLayout"
        class="hidden h-5 items-center rounded-[var(--rt-radius-sm)] border border-border-default bg-surface-sunken px-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-text-muted md:inline-flex"
      >
        Prototype
      </span>

      <span
        class="mx-1 h-5 w-px bg-border-subtle"
        :class="commandLayout ? 'hidden min-[1360px]:block' : 'hidden sm:block'"
        aria-hidden="true"
      />

      <template v-if="store.view === 'library'">
        <span class="flex items-center gap-1.5 text-[13px] text-text-secondary">
          <LayoutGrid :size="14" :stroke-width="2" class="text-text-muted" aria-hidden="true" />
          Library
        </span>
      </template>

      <template v-else-if="store.activeProject">
        <button
          type="button"
          class="hidden h-8 items-center gap-1 rounded-[var(--rt-radius-sm)] px-1.5 text-xs text-text-muted transition-colors duration-[var(--rt-motion-fast)] hover:bg-surface-raised hover:text-text-primary lg:inline-flex"
          :aria-label="commandLayout ? 'Back to library' : undefined"
          @click="store.goToLibrary()"
        >
          <ChevronLeft :size="13" :stroke-width="2" aria-hidden="true" />
          <span v-if="!commandLayout">Library</span>
        </button>
        <span class="hidden text-text-muted lg:inline" aria-hidden="true">/</span>
        <span
          class="truncate text-[13px] font-medium text-text-primary"
          :class="commandLayout ? 'max-w-[140px] min-[1360px]:max-w-[170px]' : ''"
          :title="
            commandLayout
              ? `${store.activeProject.title} · ${store.activeProject.artist} · ${store.activeProject.audioFile} · ${Math.round(store.activeProject.durationSeconds)}s`
              : store.activeProject.title
          "
        >
          {{ store.activeProject.title }}
        </span>

        <!-- One global transcription status: type-aware chips (never a single amber blob). -->
        <span
          class="ml-1"
          :class="commandLayout ? 'hidden min-[1536px]:flex' : 'hidden sm:flex'"
        >
          <FlagSummary />
        </span>
      </template>
    </div>

    <CommandBarMusical v-if="commandLayout" />

    <div
      class="flex shrink-0 items-center gap-1 sm:gap-1.5"
      :class="commandLayout ? 'order-2 min-[1280px]:order-3' : ''"
    >
      <template v-if="store.view === 'editor' && store.activeProject">
        <Tooltip :content="undoLabel" side="bottom">
          <IconButton
            :label="undoLabel"
            variant="ghost"
            :disabled="!store.canUndo"
            @click="store.undo()"
          >
            <Undo2 :size="15" :stroke-width="2" aria-hidden="true" />
          </IconButton>
        </Tooltip>
        <Tooltip :content="redoLabel" side="bottom">
          <IconButton
            :label="redoLabel"
            variant="ghost"
            :disabled="!store.canRedo"
            @click="store.redo()"
          >
            <Redo2 :size="15" :stroke-width="2" aria-hidden="true" />
          </IconButton>
        </Tooltip>
      </template>

      <ExportMenu v-if="store.view === 'editor' && store.activeProject" />

      <Tooltip content="Open the design system reference" side="bottom">
        <Button
          variant="ghost"
          size="sm"
          aria-label="Open design system"
          @click="store.styleguideOpen = true"
        >
          <Palette :size="15" :stroke-width="2" aria-hidden="true" />
          <span :class="commandLayout ? 'hidden' : 'hidden xl:inline'">Design system</span>
        </Button>
      </Tooltip>

      <PopoverRoot>
        <PopoverTrigger as-child>
          <IconButton label="Keyboard shortcuts" variant="ghost">
            <CircleHelp :size="16" :stroke-width="2" aria-hidden="true" />
          </IconButton>
        </PopoverTrigger>
        <PopoverPortal>
          <PopoverContent
            align="end"
            :side-offset="8"
            class="rt-scrollbar z-[85] max-h-[min(70dvh,520px)] w-[min(360px,calc(100vw-24px))] overflow-y-auto rounded-[var(--rt-radius-lg)] border border-border-default bg-surface-overlay p-3 shadow-[var(--rt-shadow-overlay)] focus:outline-none"
          >
            <p class="text-[11px] font-semibold uppercase tracking-[0.12em] text-text-muted">
              Keyboard shortcuts
            </p>
            <div v-for="group in visibleShortcutGroups" :key="group.title" class="mt-3">
              <p class="text-[11px] font-semibold uppercase tracking-[0.1em] text-text-secondary">
                {{ group.title }}
              </p>
              <ul class="mt-1.5 space-y-2">
                <li
                  v-for="item in group.items"
                  :key="`${group.title}-${item.label}`"
                  class="flex items-start justify-between gap-3 text-xs leading-snug text-text-secondary"
                >
                  <span>{{ item.label }}</span>
                  <span class="flex shrink-0 items-center gap-1">
                    <template v-for="(key, index) in item.keys" :key="key">
                      <span v-if="index > 0" class="text-[11px] text-text-muted">+</span>
                      <kbd class="rt-kbd">{{ key }}</kbd>
                    </template>
                  </span>
                </li>
              </ul>
            </div>
            <p class="mt-3 border-t border-border-subtle pt-2 text-helper text-text-muted">
              Shortcuts pause while typing in a field or while a dialog is open. Focused sliders keep
              their arrow keys; Space still plays from a slider.
            </p>
          </PopoverContent>
        </PopoverPortal>
      </PopoverRoot>

      <Tooltip :content="themeLabel" side="bottom">
        <IconButton
          :label="themeLabel"
          variant="secondary"
          :aria-label="themeLabel"
          @click="store.toggleTheme()"
        >
          <Sun v-if="store.theme === 'dark'" :size="15" :stroke-width="2" aria-hidden="true" />
          <Moon v-else :size="15" :stroke-width="2" aria-hidden="true" />
        </IconButton>
      </Tooltip>
    </div>
  </header>
</template>

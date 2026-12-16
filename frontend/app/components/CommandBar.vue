<script setup lang="ts">
import {
  PopoverContent,
  PopoverPortal,
  PopoverRoot,
  PopoverTrigger,
} from 'reka-ui'
import {
  AudioWaveform,
  CheckCircle2,
  CircleHelp,
  LayoutGrid,
  Moon,
  Palette,
  Sun,
  TriangleAlert,
  Undo2,
} from 'lucide-vue-next'
import { computed } from 'vue'
import { useStudioStore } from '~/stores/studio'

const store = useStudioStore()

const totalFlags = computed(() => store.flags.total)

const themeLabel = computed(() =>
  store.theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme',
)

const SHORTCUTS = [
  { keys: ['Space'], label: 'Play / pause simulated transport' },
  { keys: ['←', '→'], label: 'Step playhead one beat' },
  { keys: ['L'], label: 'Toggle loop' },
  { keys: ['Esc'], label: 'Close inspector drawer or overlay' },
]
</script>

<template>
  <header
    class="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-border-subtle bg-surface-default px-2.5 sm:px-3"
  >
    <div class="flex min-w-0 items-center gap-1.5">
      <button
        type="button"
        class="flex h-8 shrink-0 items-center gap-2 rounded-[var(--rt-radius-md)] px-1.5 transition-colors hover:bg-surface-raised"
        aria-label="RiffTrace — back to library"
        @click="store.goToLibrary()"
      >
        <span
          class="flex h-7 w-7 items-center justify-center rounded-[var(--rt-radius-sm)] bg-accent text-on-accent shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]"
        >
          <AudioWaveform :size="16" :stroke-width="2.2" aria-hidden="true" />
        </span>
        <span class="hidden text-[13px] font-semibold tracking-[-0.01em] text-text-primary sm:inline">
          RiffTrace
        </span>
      </button>

      <span
        class="hidden h-5 items-center rounded-[var(--rt-radius-sm)] border border-border-default bg-surface-sunken px-1.5 text-[9.5px] font-semibold uppercase tracking-[0.14em] text-text-muted md:inline-flex"
      >
        Prototype
      </span>

      <span class="mx-1 hidden h-5 w-px bg-border-subtle sm:block" aria-hidden="true" />

      <template v-if="store.view === 'library'">
        <span class="flex items-center gap-1.5 text-[13px] text-text-secondary">
          <LayoutGrid :size="14" :stroke-width="2" class="text-text-muted" aria-hidden="true" />
          Library
        </span>
      </template>

      <template v-else-if="store.activeProject">
        <button
          type="button"
          class="hidden h-8 items-center gap-1 rounded-[var(--rt-radius-sm)] px-1.5 text-xs text-text-muted transition-colors hover:bg-surface-raised hover:text-text-primary lg:inline-flex"
          @click="store.goToLibrary()"
        >
          <Undo2 :size="13" :stroke-width="2" aria-hidden="true" />
          Library
        </button>
        <span class="hidden text-text-disabled lg:inline" aria-hidden="true">/</span>
        <span class="truncate text-[13px] font-medium text-text-primary" :title="store.activeProject.title">
          {{ store.activeProject.title }}
        </span>

        <span
          v-if="totalFlags > 0"
          class="ml-1 hidden h-6 shrink-0 items-center gap-1 rounded-[var(--rt-radius-sm)] border border-flag-low-base bg-flag-low-subtle px-1.5 text-[11px] font-medium text-flag-low-text sm:inline-flex"
        >
          <TriangleAlert :size="12" :stroke-width="2" aria-hidden="true" />
          {{ totalFlags }} flagged
        </span>
        <span
          v-else
          class="ml-1 hidden h-6 shrink-0 items-center gap-1 rounded-[var(--rt-radius-sm)] border border-border-subtle bg-surface-sunken px-1.5 text-[11px] font-medium text-text-muted sm:inline-flex"
        >
          <CheckCircle2 :size="12" :stroke-width="2" class="text-accent" aria-hidden="true" />
          Clean
        </span>
      </template>
    </div>

    <div class="flex shrink-0 items-center gap-1 sm:gap-1.5">
      <ExportMenu v-if="store.view === 'editor' && store.activeProject" />

      <Tooltip content="Open the design system reference" side="bottom">
        <Button
          variant="ghost"
          size="sm"
          aria-label="Open design system"
          @click="store.styleguideOpen = true"
        >
          <Palette :size="15" :stroke-width="2" aria-hidden="true" />
          <span class="hidden xl:inline">Design system</span>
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
            class="z-[85] w-[286px] rounded-[var(--rt-radius-lg)] border border-border-default bg-surface-overlay p-3 shadow-[var(--rt-shadow-overlay)] focus:outline-none"
          >
            <p class="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-text-muted">
              Keyboard shortcuts
            </p>
            <ul class="mt-2.5 space-y-2">
              <li
                v-for="item in SHORTCUTS"
                :key="item.label"
                class="flex items-center justify-between gap-3 text-xs text-text-secondary"
              >
                <span>{{ item.label }}</span>
                <span class="flex shrink-0 items-center gap-1">
                  <template v-for="(key, index) in item.keys" :key="key">
                    <span v-if="index > 0" class="text-text-disabled">/</span>
                    <kbd class="rt-kbd">{{ key }}</kbd>
                  </template>
                </span>
              </li>
            </ul>
            <p class="mt-3 border-t border-border-subtle pt-2 text-[11px] leading-relaxed text-text-muted">
              Shortcuts pause while typing in a field or while a dialog is open.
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

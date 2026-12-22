<script setup lang="ts">
import { Link2, Moon, Sun, X } from 'lucide-vue-next'
import { computed } from 'vue'
import { usePracticeStore } from '~/stores/practice'
import type { PracticeProject } from '~/lib/practice-schemas'
import type { StudioSelection } from '~/lib/studio-timeline'
import StudioSyncControls from './StudioSyncControls.vue'

const props = defineProps<{
  project: PracticeProject
  selection: StudioSelection
}>()

defineEmits<{
  close: []
}>()

const store = usePracticeStore()
const themeLabel = computed(() =>
  store.theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme',
)
</script>

<template>
  <div
    class="flex h-full min-h-0 min-w-0 flex-col bg-surface-default"
    data-testid="studio-inspector"
  >
    <header
      class="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-border-subtle px-4"
    >
      <div class="flex items-center gap-2">
        <Icon :icon="Link2" :size="16" class="text-accent" />
        <h2 class="text-[13px] font-semibold text-text-primary">Inspector</h2>
      </div>
      <div class="flex items-center gap-1">
        <Tooltip :content="themeLabel" side="bottom">
          <IconButton
            :label="themeLabel"
            size="sm"
            variant="ghost"
            data-testid="studio-theme-toggle"
            @click="store.toggleTheme()"
          >
            <Icon :icon="store.theme === 'dark' ? Sun : Moon" :size="16" />
          </IconButton>
        </Tooltip>
        <IconButton label="Close Inspector" size="sm" variant="ghost" @click="$emit('close')">
          <Icon :icon="X" :size="16" />
        </IconButton>
      </div>
    </header>

    <div class="rt-scrollbar min-h-0 flex-1 overflow-auto p-4">
      <StudioSyncControls
        :project="props.project"
        :selection="props.selection"
        context="inspector"
      />
    </div>
  </div>
</template>

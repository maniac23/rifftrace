<script setup lang="ts">
import { Moon, SlidersHorizontal, Sun, X } from 'lucide-vue-next'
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
    class="rt-inspector flex h-full min-h-0 min-w-0 flex-col"
    data-testid="studio-inspector"
  >
    <header class="rt-inspector__head shrink-0">
      <div class="rt-inspector__title">
        <Icon :icon="SlidersHorizontal" :size="16" class="rt-inspector__icon" />
        <h2>Inspector</h2>
      </div>
      <div class="flex items-center gap-1">
        <Tooltip :content="themeLabel" side="bottom">
          <IconButton
            :label="themeLabel"
            size="sm"
            variant="ghost"
            class="rt-inspector__btn"
            data-testid="studio-theme-toggle"
            @click="store.toggleTheme()"
          >
            <Icon :icon="store.theme === 'dark' ? Sun : Moon" :size="16" />
          </IconButton>
        </Tooltip>
        <IconButton
          label="Close Inspector"
          size="sm"
          variant="ghost"
          class="rt-inspector__btn"
          @click="$emit('close')"
        >
          <Icon :icon="X" :size="16" />
        </IconButton>
      </div>
    </header>

    <div class="rt-inspector__body rt-scrollbar min-h-0 flex-1 overflow-auto">
      <StudioSyncControls
        :project="props.project"
        :selection="props.selection"
        context="inspector"
      />
    </div>
  </div>
</template>

<style scoped>
.rt-inspector {
  background: var(--rt-surface-hardware);
  color: var(--rt-text-on-hardware);
}

.rt-inspector__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  height: 44px;
  padding: 0 12px 0 16px;
  border-bottom: 1px solid var(--rt-border-hardware-subtle);
  background: var(--rt-surface-hardware);
}

.rt-inspector__title {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.rt-inspector__title h2 {
  margin: 0;
  color: var(--rt-text-on-hardware);
  font-family: var(--rt-font-display);
  font-size: var(--rt-text-label);
  font-weight: 700;
  letter-spacing: 0.05em;
  line-height: 1;
  text-transform: uppercase;
}

.rt-inspector__icon {
  color: var(--rt-accent-fill);
}

.rt-inspector__btn {
  border-color: transparent;
  background: transparent;
  color: var(--rt-text-on-hardware-muted);
}

.rt-inspector__btn:hover,
.rt-inspector__btn:focus-visible {
  border-color: var(--rt-border-hardware-subtle);
  background: var(--rt-surface-hardware-raised);
  color: var(--rt-text-on-hardware);
}

.rt-inspector__btn:focus-visible {
  outline-color: var(--rt-focus-on-hardware);
}

.rt-inspector__body {
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow-y: auto;
  padding: 14px 16px 28px;
}
</style>

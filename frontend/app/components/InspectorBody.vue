<script setup lang="ts">
import { computed, nextTick } from 'vue'
import { PanelRightClose, Plus, SlidersHorizontal, X } from 'lucide-vue-next'
import { useStudioStore } from '~/stores/studio'
import { FLAG_TYPES, flagLabel } from '~/lib/fretboard'
import type { FlagType } from '~/types/project'

withDefaults(defineProps<{ showClose?: boolean; showCollapse?: boolean }>(), {
  showClose: false,
  showCollapse: false,
})

const store = useStudioStore()
const project = computed(() => store.activeProject)
const activeFlags = computed(() =>
  FLAG_TYPES.filter((flag) => store.flags[flag] > 0).map((flag) => ({
    flag: flag as FlagType,
    label: flagLabel(flag),
    count: store.flags[flag],
  })),
)

function collapseInspector() {
  store.inspectorCollapsed = true
  nextTick(() => document.getElementById('expand-inspector-button')?.focus())
}
</script>

<template>
  <div class="flex h-full min-h-0 flex-col overflow-hidden bg-surface-default">
    <header
      class="flex shrink-0 items-center justify-between gap-2 border-b border-border-subtle bg-surface-raised px-3 py-2.5"
    >
      <div class="flex min-w-0 items-center gap-2">
        <span
          class="flex h-6 w-6 shrink-0 items-center justify-center rounded-[var(--rt-radius-sm)] border border-border-subtle bg-surface-sunken text-text-secondary"
        >
          <SlidersHorizontal :size="13" />
        </span>
        <div class="min-w-0">
          <h2 class="truncate text-[12.5px] font-semibold text-text-primary">Inspector</h2>
          <p class="rt-numeric truncate text-[11px] text-text-muted">
            {{ project?.notes.length ?? 0 }} notes · {{ store.flaggedNotes.length }} flagged
          </p>
        </div>
      </div>
      <div class="flex shrink-0 items-center gap-1">
        <Button variant="secondary" size="sm" @click="store.addNote()">
          <Plus :size="13" :stroke-width="2.2" />
          Add note
        </Button>
        <Tooltip v-if="showCollapse" content="Collapse Inspector">
          <IconButton
            id="collapse-inspector-button"
            label="Collapse Inspector"
            variant="ghost"
            size="sm"
            aria-controls="inspector-panel"
            aria-expanded="true"
            @click="collapseInspector"
          >
            <PanelRightClose :size="15" :stroke-width="1.9" aria-hidden="true" />
          </IconButton>
        </Tooltip>
        <IconButton
          v-if="showClose"
          label="Close inspector"
          variant="ghost"
          size="sm"
          @click="store.inspectorOpen = false"
        >
          <X :size="15" />
        </IconButton>
      </div>
    </header>

    <div
      v-if="activeFlags.length > 0"
      class="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-border-subtle bg-surface-default px-3 py-2"
      aria-label="Flag summary"
    >
      <span
        v-for="item in activeFlags"
        :key="item.flag"
        class="inline-flex items-center gap-1"
        :title="`${item.label}: ${item.count}`"
      >
        <FlagBadge :type="item.flag" size="sm" />
        <span class="rt-numeric text-[11px] font-medium text-text-secondary">
          ×{{ item.count }}
        </span>
      </span>
    </div>

    <div class="flex max-h-[38%] min-h-[132px] flex-initial flex-col overflow-hidden">
      <NoteList />
    </div>

    <div
      class="flex min-h-0 flex-1 flex-col overflow-hidden border-t border-border-strong bg-surface-default"
    >
      <NoteEditor v-if="store.selectedNote" :key="store.selectedNote.id" :note="store.selectedNote" />
      <div v-else class="p-3">
        <EmptyState
          compact
          title="Nothing selected"
          description="Select a note in the list or click a beat on the Score Surface to inspect its pitch, position, and flags."
        />
      </div>
    </div>
  </div>
</template>

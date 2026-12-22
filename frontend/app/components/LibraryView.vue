<script setup lang="ts">
import { Plus } from 'lucide-vue-next'
import { ref } from 'vue'
import ProjectImportDialog from '~/components/ProjectImportDialog.vue'
import ProjectList from '~/components/ProjectList.vue'

const isImportOpen = ref(false)
</script>

<template>
  <section class="rt-scrollbar min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-4 py-5 sm:px-6">
    <div class="mx-auto flex w-full max-w-6xl min-w-0 flex-col gap-4">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="min-w-0">
          <h1 class="text-lg font-semibold tracking-[-0.01em] text-text-primary">Library</h1>
          <p class="mt-1 max-w-[640px] text-[13px] leading-relaxed text-text-muted">
            Create Practice Projects from normalized Source Audio and a MIDI tab, then reopen,
            rename, or delete them here.
          </p>
        </div>
        <Button
          variant="primary"
          size="md"
          data-testid="new-project-button"
          @click="isImportOpen = true"
        >
          <Icon :icon="Plus" :size="16" />
          New project
        </Button>
      </div>

      <div class="grid min-w-0 grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <ProjectList />
        <aside class="rt-panel min-w-0 rounded-[var(--rt-radius-md)] p-4">
          <h2 class="text-sm font-semibold text-text-primary">Audio + MIDI import</h2>
          <ol class="mt-2 list-decimal space-y-1.5 pl-5 text-xs leading-relaxed text-text-secondary">
            <li>Choose an audio file (WAV, MP3, M4A, OGG, or FLAC up to 60 seconds and 20 MB).</li>
            <li>Choose a Standard MIDI File type 0 or type 1 tab.</li>
            <li>Select a six-string tuning and review the derived MIDI mapping.</li>
            <li>Confirm the preview and commit an atomic local project bundle.</li>
          </ol>
          <p class="mt-3 text-[11px] leading-4 text-text-muted">
            MIDI preview is pitch-only. Unmapped notes block commit until you change tuning or
            explicitly exclude them into the loss report.
          </p>
          <Button
            class="mt-3"
            variant="secondary"
            size="sm"
            data-testid="new-project-secondary-button"
            @click="isImportOpen = true"
          >
            <Icon :icon="Plus" :size="16" />
            Create Practice Project
          </Button>
        </aside>
      </div>
    </div>

    <ProjectImportDialog :is-open="isImportOpen" @update:open="isImportOpen = $event" />
  </section>
</template>

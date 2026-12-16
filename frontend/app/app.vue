<script setup lang="ts">
import { onMounted } from 'vue'
import { TooltipProvider } from 'reka-ui'
import { useStudioStore } from '~/stores/studio'

const store = useStudioStore()

useHead({
  title: 'RiffTrace — Guitar Transcription',
})

onMounted(() => {
  store.initTheme()
  void store.loadProjects()
})
</script>

<template>
  <TooltipProvider :delay-duration="250">
    <AppShell>
      <template #bar>
        <CommandBar />
      </template>

      <LibraryView v-if="store.view === 'library'" />
      <EditorView v-else />
    </AppShell>
  </TooltipProvider>
</template>

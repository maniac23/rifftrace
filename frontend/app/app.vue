<script setup lang="ts">
import { onMounted } from 'vue'
import { TooltipProvider } from 'reka-ui'
import { usePracticeStore, VIEWS } from '~/stores/practice'

const store = usePracticeStore()

useHead({
  title: 'RiffTrace — Guitar Practice',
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

      <LibraryView v-if="store.view === VIEWS.LIBRARY" />
      <ProjectLanding v-else />
    </AppShell>
  </TooltipProvider>
</template>

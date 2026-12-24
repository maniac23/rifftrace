<script setup lang="ts">
import { ArrowRight, Plus } from 'lucide-vue-next'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import ProjectImportDialog from '~/components/ProjectImportDialog.vue'
import ProjectList from '~/components/ProjectList.vue'
import { PRACTICE_AUDIO_FORMATS, PRACTICE_IMPORT_SUMMARY } from '~/lib/practice'
import type { PracticeProject } from '~/lib/practice-schemas'
import { usePracticeStore } from '~/stores/practice'

const METER_BAR_COUNT = 5
const RIFF_LINE_COUNT = 6
const RIFF_BAR_COUNT = 3
const RIFF_NOTE_COUNT = 7
const RIFF_STRINGS = ['E', 'B', 'G', 'D', 'A', 'E'] as const
const IMPORT_FORMATS = [...PRACTICE_AUDIO_FORMATS.split(', '), 'MIDI', 'Guitar Pro'] as const

const store = usePracticeStore()
const isImportOpen = ref(false)
const libraryView = ref<HTMLElement | null>(null)
const heroReadout = ref<HTMLElement | null>(null)
const liveAnnouncement = ref('')
const pendingCreatedProject = ref<PracticeProject | null>(null)
let dialogCloseTimer: number | null = null
const hasSavedProjects = computed(() => store.projects.length > 0)

function openCreate(): void {
  isImportOpen.value = true
}

function findProjectOpenButton(projectId: string): HTMLButtonElement | null {
  const buttons = libraryView.value?.querySelectorAll<HTMLButtonElement>('[data-project-id]')
  if (!buttons) return null
  return Array.from(buttons).find((button) => button.dataset.projectId === projectId) ?? null
}

function focusCreateButton(): void {
  const button = heroReadout.value?.querySelector<HTMLButtonElement>(
    '[data-testid="new-project-button"]',
  )
  if (button && !button.disabled) button.focus()
}

function focusFirstProjectOpenButton(): boolean {
  const button = libraryView.value?.querySelector<HTMLButtonElement>('[data-project-id]')
  if (!button || button.disabled) return false
  button.focus()
  return document.activeElement === button
}

function focusProjectsHeading(): void {
  libraryView.value?.querySelector<HTMLElement>('#projects-heading')?.focus()
}

function handleRetrySucceeded(projectCount: number): void {
  const noun = projectCount === 1 ? 'project' : 'projects'
  announce(`Projects loaded. ${projectCount} ${noun}.`)
  void nextTick(() => {
    if (focusFirstProjectOpenButton()) return
    focusProjectsHeading()
  })
}

function announce(message: string): void {
  liveAnnouncement.value = ''
  void nextTick(() => {
    liveAnnouncement.value = message
  })
}

function handleProjectCreated(project: PracticeProject): void {
  pendingCreatedProject.value = project
}

function afterDialogClose(callback: () => void): void {
  if (dialogCloseTimer !== null) window.clearTimeout(dialogCloseTimer)
  void nextTick(() => {
    if (!libraryView.value) return
    dialogCloseTimer = window.setTimeout(() => {
      dialogCloseTimer = null
      if (!libraryView.value) return
      callback()
    }, 0)
  })
}

// Reka restores dialog focus during unmount, so move focus after that cleanup completes.
watch(isImportOpen, (isOpen) => {
  if (isOpen) return
  const project = pendingCreatedProject.value
  if (!project) return
  pendingCreatedProject.value = null
  afterDialogClose(() => {
    announce(`Practice project “${project.name}” created.`)
    const target = findProjectOpenButton(project.id)
    if (target && !target.disabled) {
      target.focus()
      return
    }
    focusCreateButton()
  })
})

watch(
  () => store.pendingLibraryDeleteNotice,
  (notice) => {
    if (!notice) return
    store.clearLibraryDeleteNotice()
    const { project, nextProjectIds } = notice
    afterDialogClose(() => {
      announce(`Practice project “${project.name}” deleted.`)
      const target = nextProjectIds
        .map((projectId) => findProjectOpenButton(projectId))
        .find((button): button is HTMLButtonElement => button !== null)
      if (target && !target.disabled) {
        target.focus()
        return
      }
      focusCreateButton()
    })
  },
  { immediate: true },
)

function isTypingTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && Boolean(
    target.closest('input, textarea, select, [contenteditable="true"]'),
  )
}

function handleGlobalKeydown(event: KeyboardEvent): void {
  if (
    event.key.toLowerCase() !== 'n'
    || event.metaKey
    || event.ctrlKey
    || event.altKey
    || isTypingTarget(event.target)
    || isImportOpen.value
    || document.querySelector('[role="dialog"], [role="alertdialog"]')
  ) {
    return
  }
  event.preventDefault()
  openCreate()
}

onMounted(() => window.addEventListener('keydown', handleGlobalKeydown))
onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleGlobalKeydown)
  if (dialogCloseTimer !== null) {
    window.clearTimeout(dialogCloseTimer)
    dialogCloseTimer = null
  }
})
</script>

<template>
  <section
    ref="libraryView"
    class="rt-scrollbar min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-4 py-5 sm:px-5 lg:px-8"
    data-testid="library-view"
  >
    <p
      class="sr-only"
      role="status"
      aria-live="polite"
      aria-atomic="true"
      data-testid="library-announcement"
    >
      {{ liveAnnouncement }}
    </p>
    <div class="rt-lib-main min-w-0">
      <header
        class="rt-lib-hero min-w-0"
        :class="{ 'rt-lib-hero--has-projects': hasSavedProjects }"
        data-testid="library-hero"
      >
        <div class="rt-lib-hero__copy min-w-0">
          <h1 class="rt-lib-hero__title">
            <span>Library</span>
            <span class="rt-lib-hero__dot" aria-hidden="true" />
          </h1>
          <p class="rt-lib-hero__tagline">
            Turn a recorded riff and a tab into a practice project you can play along with.
          </p>
          <div class="rt-lib-riff" aria-hidden="true" data-testid="library-riff-motif">
            <div class="rt-lib-riff__names">
              <i v-for="(label, labelIndex) in RIFF_STRINGS" :key="`${label}-${labelIndex}`">
                {{ label }}
              </i>
            </div>
            <div class="rt-lib-riff__track">
              <div class="rt-lib-riff__strings">
                <span v-for="line in RIFF_LINE_COUNT" :key="line" />
              </div>
              <div class="rt-lib-riff__bars">
                <span v-for="bar in RIFF_BAR_COUNT" :key="bar" />
              </div>
              <div class="rt-lib-riff__notes">
                <span v-for="note in RIFF_NOTE_COUNT" :key="note" />
              </div>
              <span class="rt-lib-riff__head" />
            </div>
          </div>
        </div>

        <div ref="heroReadout" class="rt-lib-hero__readout min-w-0">
          <Button
            variant="primary"
            size="lg"
            class="rt-lib-primary"
            data-testid="new-project-button"
            aria-keyshortcuts="N"
            @click="openCreate()"
          >
            <Icon :icon="Plus" :size="16" />
            New practice project
            <Icon :icon="ArrowRight" :size="16" class="rt-lib-cta-arrow" />
          </Button>
        </div>
      </header>

      <div class="rt-lib-grid min-w-0" data-testid="library-grid">
        <ProjectList @retry-succeeded="handleRetrySucceeded" />

        <aside
          class="rt-on-hardware rt-lib-import min-w-0 rounded-[var(--rt-radius-lg)] border border-border-hardware p-4 sm:p-5"
          aria-labelledby="import-module-heading"
          data-testid="library-import-module"
        >
          <div class="rt-lib-import__top">
            <span class="rt-lib-import__idx" aria-hidden="true">R/01</span>
            <span class="rt-lib-eq rt-lib-eq--hardware" aria-hidden="true">
              <span v-for="bar in METER_BAR_COUNT" :key="bar" />
            </span>
          </div>
          <span class="rt-lib-import__kicker" aria-hidden="true">Import guide</span>
          <h2 id="import-module-heading" class="rt-lib-import__title">Audio + tab import</h2>
          <p class="rt-lib-import__summary">{{ PRACTICE_IMPORT_SUMMARY }}</p>
          <p class="rt-lib-import__note">
            MIDI tabs need a tuning to place notes on strings and frets. Guitar Pro tabs are read in
            your browser. Saved on this computer.
          </p>
          <div class="rt-lib-import__foot" aria-hidden="true">
            <span v-for="format in IMPORT_FORMATS" :key="format">{{ format }}</span>
          </div>
        </aside>
      </div>

      <p class="sr-only">
        Press N to create a practice project. Press slash or Command K to search projects. Use
        arrow keys to move between projects, F2 to rename, Delete to remove, and Right Arrow for
        project actions.
      </p>
    </div>

    <ProjectImportDialog
      :is-open="isImportOpen"
      @update:open="isImportOpen = $event"
      @created="handleProjectCreated"
    />
  </section>
</template>

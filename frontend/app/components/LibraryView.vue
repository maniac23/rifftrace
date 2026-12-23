<script setup lang="ts">
import { ArrowRight, Plus } from 'lucide-vue-next'
import { computed, ref } from 'vue'
import ProjectImportDialog from '~/components/ProjectImportDialog.vue'
import ProjectList from '~/components/ProjectList.vue'
import { PRACTICE_AUDIO_FORMATS, PRACTICE_AUDIO_LIMITS } from '~/lib/practice'
import { usePracticeStore, LIBRARY_STATUS } from '~/stores/practice'

const MIN_COUNT_DIGITS = 2
const METER_BAR_COUNT = 5
const RIFF_LINE_COUNT = 6
const RIFF_BAR_COUNT = 3
const RIFF_NOTE_COUNT = 7
const RIFF_STRINGS = ['E', 'B', 'G', 'D', 'A', 'E'] as const
const AUDIO_FORMAT_CHOICES = PRACTICE_AUDIO_FORMATS.replace(/, ([^,]+)$/, ', or $1')
const AUDIO_FORMAT_STEP = `Choose an audio file (${AUDIO_FORMAT_CHOICES} ${PRACTICE_AUDIO_LIMITS}).`
const IMPORT_FORMATS = [...PRACTICE_AUDIO_FORMATS.split(', '), 'MIDI', 'GP'] as const

const store = usePracticeStore()
const isImportOpen = ref(false)

const savedCountLabel = computed(() => {
  if (store.libraryStatus === LIBRARY_STATUS.LOADING) return '--'
  if (store.libraryStatus === LIBRARY_STATUS.ERROR) return '!!'
  if (store.libraryStatus === LIBRARY_STATUS.EMPTY) return '00'
  return String(store.projects.length).padStart(MIN_COUNT_DIGITS, '0')
})
</script>

<template>
  <section
    class="rt-scrollbar min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-4 py-5 sm:px-5 lg:px-8"
    data-testid="library-view"
  >
    <div class="rt-lib-main min-w-0">
      <header class="rt-lib-hero min-w-0" data-testid="library-hero">
        <div class="rt-lib-hero__copy min-w-0">
          <h1 class="rt-lib-hero__title">
            <span>Library</span>
            <span class="rt-lib-hero__dot" aria-hidden="true" />
          </h1>
          <p class="rt-lib-hero__tagline">
            Create Practice Projects from normalized Source Audio and a MIDI tab, then reopen,
            rename, or delete them here.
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

        <div class="rt-lib-hero__readout min-w-0">
          <div class="min-w-0">
            <div class="rt-lib-kicker">
              <span>Saved projects</span>
              <span class="rt-lib-eq" aria-hidden="true">
                <span v-for="bar in METER_BAR_COUNT" :key="bar" />
              </span>
            </div>
            <span class="rt-lib-bigcount rt-numeric" data-testid="library-saved-count">
              {{ savedCountLabel }}
            </span>
          </div>
          <Button
            variant="primary"
            size="lg"
            class="rt-lib-primary"
            data-testid="new-project-button"
            @click="isImportOpen = true"
          >
            <Icon :icon="Plus" :size="16" />
            New project
            <Icon :icon="ArrowRight" :size="16" class="rt-lib-cta-arrow" />
          </Button>
        </div>
      </header>

      <div class="rt-lib-grid min-w-0" data-testid="library-grid">
        <ProjectList />

        <aside
          class="rt-on-hardware rt-lib-import min-w-0 rounded-[var(--rt-radius-lg)] border border-border-hardware p-4 sm:p-6"
          aria-labelledby="import-module-heading"
          data-testid="library-import-module"
        >
          <div class="rt-lib-import__top">
            <span class="rt-lib-import__idx" aria-hidden="true">R/01</span>
            <span class="rt-lib-eq rt-lib-eq--hardware" aria-hidden="true">
              <span v-for="bar in METER_BAR_COUNT" :key="bar" />
            </span>
          </div>
          <span class="rt-lib-import__kicker" aria-hidden="true">Import module</span>
          <h2 id="import-module-heading" class="rt-lib-import__title">Audio + MIDI import</h2>
          <ol class="rt-lib-import__steps">
            <li>{{ AUDIO_FORMAT_STEP }}</li>
            <li>Choose a Standard MIDI File type 0 or type 1 tab.</li>
            <li>Select a six-string tuning and review the derived MIDI mapping.</li>
            <li>Confirm the preview and commit an atomic local project bundle.</li>
          </ol>
          <p class="rt-lib-import__note">
            MIDI preview is pitch-only. Unmapped notes block commit until you change tuning or
            explicitly exclude them into the loss report.
          </p>
          <Button
            class="rt-lib-import__cta w-full"
            variant="secondary"
            size="lg"
            data-testid="new-project-secondary-button"
            @click="isImportOpen = true"
          >
            <Icon :icon="Plus" :size="16" />
            Create Practice Project
          </Button>
          <div class="rt-lib-import__foot" aria-hidden="true">
            <span v-for="format in IMPORT_FORMATS" :key="format">{{ format }}</span>
          </div>
        </aside>
      </div>
    </div>

    <ProjectImportDialog :is-open="isImportOpen" @update:open="isImportOpen = $event" />
  </section>
</template>

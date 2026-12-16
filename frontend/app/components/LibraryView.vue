<script setup lang="ts">
import { Info } from 'lucide-vue-next'
import { useStudioStore } from '~/stores/studio'

const store = useStudioStore()
</script>

<template>
  <div class="min-h-0 flex-1 overflow-y-auto rt-scrollbar">
    <div class="mx-auto w-full max-w-[1480px] px-4 py-5 sm:px-5">
      <div
        class="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_372px] xl:gap-5"
      >
        <div class="order-2 min-w-0 lg:order-1">
          <ProjectList />
        </div>

        <aside class="order-1 flex min-w-0 flex-col gap-3 lg:order-2">
          <UploadDropzone />

          <div class="rounded-[var(--rt-radius-lg)] border border-border-subtle bg-surface-default p-3">
            <p class="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-text-muted">
              <Info :size="13" :stroke-width="2" aria-hidden="true" />
              Prototype notes
            </p>
            <ul class="mt-2 space-y-1.5 text-[11.5px] leading-relaxed text-text-secondary">
              <li class="flex gap-2">
                <span class="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-accent" aria-hidden="true" />
                <span>Projects and uploads are mock data. There is no audio pipeline yet.</span>
              </li>
              <li class="flex gap-2">
                <span class="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-accent" aria-hidden="true" />
                <span>Edits live in this browser session only. Theme persists locally.</span>
              </li>
              <li class="flex gap-2">
                <span class="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-accent" aria-hidden="true" />
                <span>
                  Use the
                  <span class="font-medium text-text-primary">Prototype state</span>
                  bar at the bottom to switch library, upload, and editor states.
                </span>
              </li>
            </ul>
          </div>
        </aside>
      </div>
    </div>
  </div>
</template>

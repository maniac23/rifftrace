<script setup lang="ts">
import { Info } from 'lucide-vue-next'
</script>

<template>
  <div class="min-h-0 flex-1 overflow-y-auto rt-scrollbar">
    <div class="mx-auto w-full max-w-[1480px] px-4 pb-6 pt-5 sm:px-5">
      <div
        class="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_372px] xl:gap-5"
      >
        <div class="min-w-0">
          <ProjectList />
        </div>

        <aside class="flex min-w-0 flex-col gap-3">
          <UploadDropzone />

          <div class="rounded-[var(--rt-radius-lg)] border border-border-subtle bg-surface-default p-3">
            <p class="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-text-muted">
              <Info :size="13" :stroke-width="2" aria-hidden="true" />
              Prototype notes
            </p>
            <ul class="mt-2 space-y-1.5 text-helper text-text-secondary">
              <li class="flex gap-2">
                <span class="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-accent" aria-hidden="true" />
                <span>Projects, uploads, and edits stay in this browser only. There is no audio pipeline yet.</span>
              </li>
              <li class="flex gap-2">
                <span class="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-accent" aria-hidden="true" />
                <span>Rename or delete a project from its card. After deleting, use the Undo action in the message to restore it.</span>
              </li>
              <li class="flex gap-2">
                <span class="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-accent" aria-hidden="true" />
                <span>
                  Use the
                  <span class="font-medium text-text-primary">Prototype state</span>
                  bar in the footer to switch library, upload, and editor states.
                </span>
              </li>
            </ul>
          </div>
        </aside>
      </div>
    </div>
  </div>
</template>

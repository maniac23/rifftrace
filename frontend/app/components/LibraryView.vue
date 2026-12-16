<script setup lang="ts">
import ProjectList from '~/components/ProjectList.vue'
import UploadDropzone from '~/components/UploadDropzone.vue'
</script>

<template>
  <section class="rt-scrollbar min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-4 py-5 sm:px-6">
    <div class="mx-auto flex w-full max-w-6xl min-w-0 flex-col gap-4">
      <div class="min-w-0">
        <h1 class="text-lg font-semibold tracking-[-0.01em] text-text-primary">Library</h1>
        <p class="mt-1 max-w-[640px] text-[13px] leading-relaxed text-text-muted">
          Upload a riff to normalize the source audio, detect tempo, and open a saved project in the
          editor.
        </p>
      </div>

      <div class="grid min-w-0 grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <ProjectList />
        <UploadDropzone />
      </div>
    </div>
  </section>
</template>

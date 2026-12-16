<template>
  <div class="flex h-dvh min-h-0 flex-col overflow-hidden bg-surface-canvas text-text-primary">
    <slot name="bar" />
    <main class="flex min-h-0 flex-1 flex-col overflow-hidden">
      <slot />
    </main>
    <slot name="footer" />
    <slot name="overlay" />
  </div>
</template>

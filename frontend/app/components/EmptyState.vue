<script setup lang="ts">
import type { Component } from 'vue'

const props = withDefaults(
  defineProps<{
    icon?: Component
    title: string
    description?: string
    compact?: boolean
  }>(),
  { icon: undefined, compact: false, description: '' },
)
</script>

<template>
  <div
    class="rt-lib-state flex min-w-0 flex-col items-start text-left"
    :class="props.compact ? 'gap-1 px-4 py-6' : 'gap-1.5 px-6 py-12 sm:px-7'"
    data-testid="empty-state"
  >
    <div
      v-if="props.icon"
      class="rt-lib-state__icon mb-3 flex shrink-0 items-center justify-center rounded-[var(--rt-radius-sm)] border border-border-default bg-surface-default text-text-primary"
      :class="props.compact ? 'h-8 w-8' : 'h-11 w-11'"
    >
      <Icon :icon="props.icon" :size="props.compact ? 16 : 20" />
    </div>
    <p class="text-display font-semibold tracking-[-0.03em] text-text-primary">{{ props.title }}</p>
    <p
      v-if="props.description"
      class="max-w-[54ch] text-ui leading-relaxed text-text-muted"
    >
      {{ props.description }}
    </p>
    <div v-if="$slots.default" class="mt-3 flex flex-wrap items-center gap-2">
      <slot />
    </div>
  </div>
</template>

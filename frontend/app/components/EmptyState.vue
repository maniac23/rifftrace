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
    class="flex min-w-0 flex-col items-center justify-center text-center"
    :class="props.compact ? 'px-4 py-6' : 'px-6 py-14'"
  >
    <div
      v-if="props.icon"
      class="mb-3 flex items-center justify-center rounded-[var(--rt-radius-md)] border border-border-subtle bg-surface-sunken text-text-muted"
      :class="props.compact ? 'h-8 w-8' : 'h-11 w-11'"
    >
      <Icon :icon="props.icon" :size="props.compact ? 16 : 20" />
    </div>
    <p class="text-sm font-medium text-text-primary">{{ props.title }}</p>
    <p v-if="props.description" class="mt-1 max-w-[420px] text-[13px] leading-relaxed text-text-muted">
      {{ props.description }}
    </p>
    <div v-if="$slots.default" class="mt-4 flex flex-wrap items-center justify-center gap-2">
      <slot />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, type Component } from 'vue'

const DEFAULT_ICON_SIZE = 16

const props = withDefaults(
  defineProps<{
    icon: Component
    size?: 16 | 20 | 24
  }>(),
  { size: DEFAULT_ICON_SIZE },
)

const tokenSize = computed(() => props.size)
</script>

<template>
  <component
    :is="props.icon"
    :size="tokenSize"
    :stroke-width="2"
    class="shrink-0"
    aria-hidden="true"
  />
</template>

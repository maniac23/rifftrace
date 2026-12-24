<script setup lang="ts">
import { ChevronRight, Ellipsis, Eye, Pencil, Trash2 } from 'lucide-vue-next'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuRoot,
  DropdownMenuTrigger,
} from 'reka-ui'
import { formatDuration, formatTimestamp } from '~/lib/format'
import { formatMeasureCount, formatNoteCount, formatTuningDisplay } from '~/lib/practice'
import type { PracticeProjectSummary } from '~/lib/practice-schemas'
import { usePracticeStore } from '~/stores/practice'

const INDEX_DIGITS = 2

const props = defineProps<{
  project: PracticeProjectSummary
  index: number
  rowIndex?: number
}>()
const emit = defineEmits<{
  rename: [project: PracticeProjectSummary, returnFocus: HTMLElement | null]
  delete: [project: PracticeProjectSummary, returnFocus: HTMLElement | null]
}>()

const store = usePracticeStore()
const row = ref<HTMLLIElement | null>(null)
const openButton = ref<HTMLButtonElement | null>(null)
const tools = ref<HTMLDivElement | null>(null)
const actionsTrigger = ref<HTMLButtonElement | null>(null)
const title = ref<HTMLSpanElement | null>(null)
const isTitleTruncated = ref(false)
const isNameRevealed = ref(false)
const isActionsMenuOpen = ref(false)
let titleObserver: ResizeObserver | null = null

const noteLabel = computed(() => formatNoteCount(props.project.noteCount))
const measureLabel = computed(() => formatMeasureCount(props.project.measureCount))
const tuningDisplay = computed(() => formatTuningDisplay(props.project.tuningName))
const channelLabel = computed(() => String(props.index + 1).padStart(INDEX_DIGITS, '0'))
const titleId = computed(() => `project-title-${props.project.id}`)
const fullNameId = computed(() => `project-full-name-${props.project.id}`)
const openActionId = computed(() => `project-open-${props.project.id}`)
const animationIndex = computed(() => props.rowIndex ?? props.index)
const actionsTriggerId = computed(() => `project-actions-${props.project.id}`)
const actionsLabel = computed(() => `Project actions for ${props.project.name}`)

function listOpenButtons(): HTMLButtonElement[] {
  const list = row.value?.closest('ul')
  return list ? Array.from(list.querySelectorAll<HTMLButtonElement>('[data-project-id]')) : []
}

function measureTitle(): void {
  const element = title.value
  if (!element) return
  isTitleTruncated.value =
    element.scrollWidth > element.clientWidth + 1 ||
    element.scrollHeight > element.clientHeight + 1
}

function handleOpenFocus(): void {
  measureTitle()
}

function toggleNameReveal(): void {
  isNameRevealed.value = !isNameRevealed.value
}

function handleOpenKeydown(event: KeyboardEvent): void {
  if (event.altKey || event.metaKey || event.ctrlKey) return
  if (event.key === 'F2') {
    event.preventDefault()
    emit('rename', props.project, openButton.value)
    return
  }
  if (event.key === 'Delete') {
    event.preventDefault()
    emit('delete', props.project, openButton.value)
    return
  }
  if (event.key === 'ArrowRight') {
    const firstAction = tools.value?.querySelector<HTMLButtonElement>('button')
    if (!firstAction) return
    event.preventDefault()
    firstAction.focus()
    return
  }
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
  const buttons = listOpenButtons()
  if (buttons.length === 0 || !openButton.value) return
  const currentIndex = buttons.indexOf(openButton.value)
  let nextIndex = currentIndex
  if (event.key === 'ArrowDown') nextIndex = (currentIndex + 1) % buttons.length
  if (event.key === 'ArrowUp') nextIndex = (currentIndex - 1 + buttons.length) % buttons.length
  if (event.key === 'Home') nextIndex = 0
  if (event.key === 'End') nextIndex = buttons.length - 1
  const target = buttons[nextIndex]
  if (!target) return
  event.preventDefault()
  target.focus()
}

function handleToolsKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    event.preventDefault()
    openButton.value?.focus()
    return
  }
  if (event.key === 'ArrowLeft') {
    event.preventDefault()
    openButton.value?.focus()
  }
}

watch(
  () => props.project.name,
  () => {
    isNameRevealed.value = false
    void nextTick(measureTitle)
  },
)

onMounted(() => {
  void nextTick(() => {
    measureTitle()
    if (typeof ResizeObserver !== 'undefined' && title.value) {
      titleObserver = new ResizeObserver(measureTitle)
      titleObserver.observe(title.value)
    }
  })
})

onBeforeUnmount(() => {
  titleObserver?.disconnect()
})
</script>

<template>
  <li
    ref="row"
    class="rt-project-row"
    :class="{
      'rt-project-row--truncated': isTitleTruncated,
      'rt-project-row--menu-open': isActionsMenuOpen,
    }"
    data-testid="project-row"
    :style="{ '--rt-row-index': animationIndex }"
  >
    <button
      ref="openButton"
      type="button"
      class="rt-project-row__open"
      :data-project-id="props.project.id"
      :aria-labelledby="`${titleId} ${openActionId}`"
      aria-keyshortcuts="F2 Delete ArrowRight"
      @pointerenter="measureTitle"
      @focus="handleOpenFocus"
      @keydown="handleOpenKeydown"
      @click="store.openProject(props.project.id)"
    >
      <span class="rt-project-row__idx rt-numeric" aria-hidden="true">{{ channelLabel }}</span>
      <span class="rt-project-row__main">
        <Tooltip
          :content="props.project.name"
          side="bottom"
          align="start"
          :delay="300"
          :disabled="!isTitleTruncated"
        >
          <span
            :id="titleId"
            ref="title"
            class="rt-project-row__title"
            role="heading"
            aria-level="3"
          >
            {{ props.project.name }}
          </span>
        </Tooltip>
        <span
          v-if="isNameRevealed"
          :id="fullNameId"
          class="rt-project-row__full-name"
          data-testid="project-full-name"
        >
          {{ props.project.name }}
        </span>
        <span class="rt-project-row__sub">
          {{ props.project.tabTitle }} · {{ props.project.tabFormat.toUpperCase() }}
        </span>
        <span class="rt-project-row__updated">
          Updated {{ formatTimestamp(props.project.updatedAt) }}
        </span>
      </span>
      <span class="rt-project-row__meta">
        <span>
          <b class="rt-numeric">{{ formatDuration(props.project.audioDurationSec) }}</b>
          <small>Duration</small>
        </span>
        <span>
          <b class="rt-numeric">{{ measureLabel }}</b>
          <small>Measures</small>
        </span>
        <span>
          <b
            class="rt-tuning"
            :title="tuningDisplay.fullName"
            data-testid="project-row-tuning"
          >
            <span class="rt-tuning__name">{{ tuningDisplay.name }}</span>
            <span v-if="tuningDisplay.detail" class="rt-tuning__detail">
              {{ tuningDisplay.detail }}
            </span>
          </b>
          <small>Tuning</small>
        </span>
        <span>
          <b>{{ noteLabel }}</b>
          <small>Notes</small>
        </span>
      </span>
      <span class="rt-project-row__go" aria-hidden="true">
        <span class="rt-project-row__go-label">Open</span>
        <Icon :icon="ChevronRight" :size="16" />
      </span>
      <span :id="openActionId" class="sr-only">Open project</span>
    </button>

    <div
      ref="tools"
      class="rt-project-row__tools"
      @keydown="handleToolsKeydown"
    >
      <button
        v-if="isTitleTruncated"
        type="button"
        class="rt-project-row__name-trigger"
        :data-testid="`project-name-toggle-${props.project.id}`"
        :aria-label="`Show full project name for ${props.project.name}`"
        :aria-expanded="isNameRevealed"
        :aria-controls="fullNameId"
        @click="toggleNameReveal"
      >
        <Icon :icon="Eye" :size="16" />
      </button>
      <DropdownMenuRoot
        :open="isActionsMenuOpen"
        @update:open="isActionsMenuOpen = $event"
      >
        <DropdownMenuTrigger as-child>
          <button
            :id="actionsTriggerId"
            ref="actionsTrigger"
            type="button"
            class="rt-project-row__menu-trigger"
            :data-testid="`project-actions-${props.project.id}`"
            :aria-label="actionsLabel"
          >
            <Icon :icon="Ellipsis" :size="16" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuPortal>
          <DropdownMenuContent
            class="rt-project-menu z-[80] min-w-[172px]"
            align="end"
            :side-offset="6"
            :collision-padding="8"
            :aria-label="actionsLabel"
          >
            <DropdownMenuItem
              class="rt-project-menu__item"
              :data-testid="`rename-project-${props.project.id}`"
              @select="emit('rename', props.project, actionsTrigger)"
            >
              <Icon :icon="Pencil" :size="16" />
              Rename practice project
            </DropdownMenuItem>
            <DropdownMenuItem
              class="rt-project-menu__item rt-project-menu__item--danger"
              :data-testid="`delete-project-${props.project.id}`"
              @select="emit('delete', props.project, actionsTrigger)"
            >
              <Icon :icon="Trash2" :size="16" />
              Delete practice project
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenuPortal>
      </DropdownMenuRoot>
    </div>
  </li>
</template>

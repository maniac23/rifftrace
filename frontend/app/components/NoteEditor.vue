<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  BadgeCheck,
  Check,
  CheckCircle2,
  ChevronDown,
  Minus,
  PencilLine,
  Plus,
  Trash2,
  UserRound,
} from 'lucide-vue-next'
import { useStudioStore } from '~/stores/studio'
import { formatBeat, formatBeats, midiToNoteName } from '~/lib/music'
import { FLAG_ICONS } from '~/lib/flags'
import { FLAG_META, type FlagType, type Note } from '~/types/project'

const props = defineProps<{
  note: Note
}>()

const store = useStudioStore()
const confirmDeleteOpen = ref(false)

const project = computed(() => store.activeProject)
const confidencePercent = computed(() => Math.round(props.note.confidence * 100))
const thresholdPercent = computed(() =>
  Math.round((project.value?.analysis.confidenceThreshold ?? 0.6) * 100),
)
const isLowConfidence = computed(() => props.note.flags.includes('low-confidence'))
const canLower = computed(() => props.note.pitch > 24)
const canRaise = computed(() => props.note.pitch < 108)

const overlapPartners = computed(() =>
  props.note.position ? store.getOverlapPartners(props.note.id) : [],
)

function guidanceTone(flag: FlagType): string {
  if (flag === 'low-confidence') return 'border-flag-low-base/50 bg-flag-low-subtle text-flag-low-text'
  if (flag === 'out-of-range') return 'border-flag-out-base/45 bg-flag-out-subtle text-flag-out-text'
  return 'border-flag-overlap-base/50 bg-flag-overlap-subtle text-flag-overlap-text'
}

const originMeta = computed(() => {
  if (props.note.editedByUser) {
    return { icon: PencilLine, label: 'Edited by you' }
  }
  if (props.note.source === 'detected') {
    return { icon: BadgeCheck, label: 'Detected' }
  }
  return { icon: UserRound, label: 'Added by you' }
})

watch(
  () => props.note.id,
  () => {
    confirmDeleteOpen.value = false
  },
)

function confirmDelete() {
  confirmDeleteOpen.value = false
  store.deleteNote(props.note.id)
}
</script>

<template>
  <section class="flex min-h-0 flex-1 flex-col" aria-label="Selected note editor">
    <div class="rt-scrollbar min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
    <header class="flex flex-wrap items-center justify-between gap-2">
      <h3 class="text-[11px] font-semibold uppercase tracking-[0.1em] text-text-muted">
        Selected note
      </h3>
      <div class="flex flex-wrap items-center gap-1.5">
        <span
          v-if="note.reviewStatus === 'confirmed'"
          class="inline-flex h-6 items-center gap-1 rounded-[var(--rt-radius-sm)] border border-accent/40 bg-surface-sunken px-1.5 text-[11px] font-medium text-text-secondary"
        >
          <CheckCircle2 :size="12" aria-hidden="true" />
          Confirmed
        </span>
        <span
          class="inline-flex h-6 items-center gap-1 rounded-[var(--rt-radius-sm)] border border-border-subtle bg-surface-raised px-1.5 text-[11px] font-medium text-text-secondary"
        >
          <component :is="originMeta.icon" :size="12" aria-hidden="true" />
          {{ originMeta.label }}
        </span>
      </div>
    </header>

    <div
      v-if="note.flags.length"
      class="space-y-1.5"
      aria-label="Why this note needs review"
    >
      <div
        v-for="flag in note.flags"
        :key="flag"
        class="flex items-start gap-2 rounded-[var(--rt-radius-md)] border px-2.5 py-2 text-helper"
        :class="guidanceTone(flag)"
      >
        <component
          :is="FLAG_ICONS[flag]"
          :size="14"
          :stroke-width="2"
          class="mt-0.5 shrink-0"
          aria-hidden="true"
        />
        <div class="min-w-0 flex-1">
          <p>
            <span class="font-semibold">{{ FLAG_META[flag].label }}.</span>
            {{ FLAG_META[flag].description }}
          </p>
          <div
            v-if="flag === 'string-overlap' && overlapPartners.length"
            class="mt-1.5 flex flex-wrap items-center gap-1.5"
          >
            <span class="text-[11px] font-medium">Overlaps with:</span>
            <button
              v-for="partner in overlapPartners"
              :key="partner.id"
              type="button"
              class="rt-numeric inline-flex h-7 items-center rounded-[var(--rt-radius-sm)] border border-border-default bg-surface-raised px-2 text-[11px] font-medium text-text-primary transition-colors hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
              @click="store.selectNote(partner.id, { seek: true })"
            >
              {{ midiToNoteName(partner.pitch) }} · beat {{ formatBeat(partner.startBeat) }}
            </button>
          </div>
        </div>
      </div>
    </div>

    <div
      class="space-y-2.5 rounded-[var(--rt-radius-md)] border border-border-subtle bg-surface-sunken p-2.5"
    >
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0">
          <span class="text-[11px] text-text-muted">Pitch</span>
          <div class="mt-0.5 flex items-baseline gap-2">
            <span class="rt-numeric text-xl font-semibold leading-none text-text-primary">
              {{ midiToNoteName(note.pitch) }}
            </span>
            <span class="text-[11px] text-text-muted">concert pitch</span>
          </div>
        </div>
        <div class="flex shrink-0 items-center gap-1">
          <Tooltip content="Lower pitch by one semitone">
            <IconButton
              label="Lower pitch by one semitone"
              variant="secondary"
              size="sm"
              :disabled="!canLower"
              @click="store.stepPitch(note.id, -1)"
            >
              <Minus :size="14" aria-hidden="true" />
            </IconButton>
          </Tooltip>
          <Tooltip content="Raise pitch by one semitone">
            <IconButton
              label="Raise pitch by one semitone"
              variant="secondary"
              size="sm"
              :disabled="!canRaise"
              @click="store.stepPitch(note.id, 1)"
            >
              <Plus :size="14" aria-hidden="true" />
            </IconButton>
          </Tooltip>
        </div>
      </div>

      <div class="grid grid-cols-2 gap-3 border-t border-border-subtle pt-2">
        <div>
          <div class="text-[11px] text-text-muted">Starts at</div>
          <div class="rt-numeric mt-0.5 text-[12px] font-medium text-text-primary">
            beat {{ formatBeat(note.startBeat) }}
          </div>
        </div>
        <div>
          <div class="text-[11px] text-text-muted">Lasts</div>
          <div class="rt-numeric mt-0.5 text-[12px] font-medium text-text-primary">
            {{ formatBeats(note.durationBeats) }}
          </div>
        </div>
      </div>
    </div>

    <PositionControl :key="note.id" :note="note" />

    <div
      class="space-y-1.5 rounded-[var(--rt-radius-md)] border border-border-subtle bg-surface-sunken px-2.5 py-2 text-[11px] text-text-muted"
    >
      <div class="flex items-center justify-between gap-2">
        <span class="flex items-center gap-1.5 text-helper">
          <CheckCircle2
            v-if="note.reviewStatus === 'confirmed'"
            :size="13"
            class="shrink-0 text-accent"
            aria-hidden="true"
          />
          {{
            note.reviewStatus === 'confirmed'
              ? 'Confirmed by you'
              : 'Detection confidence'
          }}
        </span>
        <span class="rt-numeric shrink-0 font-medium text-text-secondary">
          {{ confidencePercent }}%
          <span class="font-normal text-text-muted">/ {{ thresholdPercent }}% threshold</span>
        </span>
      </div>
      <div
        class="relative h-1.5 overflow-hidden rounded-full bg-surface-overlay"
        role="meter"
        aria-label="Detection confidence"
        :aria-valuenow="confidencePercent"
        aria-valuemin="0"
        aria-valuemax="100"
        :aria-valuetext="`${confidencePercent}% confidence, threshold ${thresholdPercent}%`"
      >
        <div
          class="h-full rounded-full transition-[width] duration-[var(--rt-motion-base)]"
          :class="isLowConfidence ? 'bg-flag-low-base' : 'bg-accent'"
          :style="{ width: `${Math.max(0, Math.min(100, confidencePercent))}%` }"
        />
        <span
          class="absolute inset-y-0 w-px bg-text-secondary/70"
          :style="{ left: `${thresholdPercent}%` }"
          aria-hidden="true"
        />
      </div>
    </div>

    <details
      class="group rounded-[var(--rt-radius-md)] border border-border-subtle bg-surface-sunken text-[11px] text-text-muted"
    >
      <summary
        class="flex h-8 cursor-pointer list-none items-center justify-between gap-2 rounded-[var(--rt-radius-md)] px-2.5 font-medium text-text-secondary transition-colors hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
      >
        Technical details
        <ChevronDown
          :size="14"
          class="transition-[rotate] duration-[var(--rt-motion-fast)] group-open:rotate-180"
          aria-hidden="true"
        />
      </summary>
      <dl class="grid grid-cols-2 gap-x-3 gap-y-1.5 border-t border-border-subtle px-2.5 py-2">
        <div>
          <dt class="text-text-muted">Note ID</dt>
          <dd class="rt-numeric mt-0.5 text-text-secondary">{{ note.id }}</dd>
        </div>
        <div>
          <dt class="text-text-muted">MIDI number</dt>
          <dd class="rt-numeric mt-0.5 text-text-secondary">{{ note.pitch }}</dd>
        </div>
        <div>
          <dt class="text-text-muted">Played velocity</dt>
          <dd class="rt-numeric mt-0.5 text-text-secondary">{{ note.velocity }}</dd>
        </div>
        <div>
          <dt class="text-text-muted">Origin</dt>
          <dd class="mt-0.5 text-text-secondary">
            {{ note.source === 'detected' ? 'Detected from audio' : 'Added by hand' }}
          </dd>
        </div>
      </dl>
    </details>
    </div>

    <footer
      class="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border-strong bg-surface-default px-3 py-2.5"
    >
      <p class="text-helper text-text-muted">Every change can be undone.</p>
      <div class="flex flex-wrap items-center gap-1.5">
        <Button
          v-if="isLowConfidence"
          variant="primary"
          size="sm"
          @click="store.confirmNote(note.id)"
        >
          <Check :size="13" aria-hidden="true" />
          Confirm note
        </Button>
        <Button variant="danger" size="sm" @click="confirmDeleteOpen = true">
          <Trash2 :size="13" aria-hidden="true" />
          Remove note
        </Button>
      </div>
    </footer>

    <ConfirmDialog
      :open="confirmDeleteOpen"
      title="Remove this note?"
      :description="`${midiToNoteName(note.pitch)} at beat ${formatBeat(note.startBeat)} will be removed from the Transcription. Use the message after removal, the Command Bar Undo button, or ⌘Z / Ctrl+Z to restore it.`"
      confirm-label="Remove note"
      tone="danger"
      @update:open="confirmDeleteOpen = $event"
      @confirm="confirmDelete"
      @cancel="confirmDeleteOpen = false"
    />
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { Crosshair, LockKeyhole, UnlockKeyhole } from 'lucide-vue-next'
import { useStudioStore } from '~/stores/studio'
import { midiToNoteName } from '~/lib/music'
import { openPitchForString } from '~/lib/fretboard'
import { FLAG_META, type Note } from '~/types/project'

const props = defineProps<{
  note: Note
}>()

const store = useStudioStore()

const tuning = computed(() => store.activeProject?.tuning ?? null)

const stringOptions = computed(() => {
  const current = tuning.value
  return [1, 2, 3, 4, 5, 6].map((stringNumber) => {
    const open = current ? openPitchForString(current, stringNumber) : null
    return {
      value: stringNumber,
      label: `String ${stringNumber} · ${open != null ? midiToNoteName(open) : '—'}`,
    }
  })
})

const candidates = computed(() => {
  const list = store.getCandidatesForNote(props.note.id)
  return [...list].sort((a, b) => a.fret - b.fret || a.string - b.string).slice(0, 5)
})

const overlapPartners = computed(() => {
  if (!props.note.position) return []
  return store.getOverlapPartners(props.note.id)
})

const overlapFlagged = computed(() => props.note.flags.includes('string-overlap'))

function setString(value: string | number) {
  const stringNumber = Number(value)
  if (!Number.isInteger(stringNumber) || !props.note.position) return
  store.setNotePosition(props.note.id, stringNumber, props.note.position.fret)
}

function setFret(value: number) {
  if (!props.note.position) return
  store.setNotePosition(props.note.id, props.note.position.string, value)
}

function setLocked(locked: boolean) {
  store.setPositionLock(props.note.id, locked)
}

function applyCandidate(stringNumber: number, fret: number) {
  store.setNotePosition(props.note.id, stringNumber, fret)
}
</script>

<template>
  <section class="space-y-2.5" aria-label="Position control">
    <header class="flex items-center justify-between gap-2">
      <h4 class="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-text-muted">
        Position
      </h4>
      <FlagBadge v-if="note.flags.includes('string-overlap')" type="string-overlap" size="sm" />
    </header>

    <template v-if="note.position">
      <div class="grid grid-cols-[minmax(0,1fr)_88px] gap-2">
        <label class="flex flex-col gap-1">
          <span class="text-[10.5px] text-text-muted">String &amp; tuning</span>
          <Select
            class="w-full"
            aria-label="String"
            :model-value="note.position.string"
            :options="stringOptions"
            @update:model-value="setString"
          />
        </label>
        <label class="flex flex-col gap-1">
          <span class="text-[10.5px] text-text-muted">Fret</span>
          <NumberInput
            :model-value="note.position.fret"
            :min="0"
            :max="24"
            :step="1"
            controls
            width-class="w-full"
            aria-label="Fret"
            @update:model-value="setFret"
          />
        </label>
      </div>

      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0">
          <div class="flex items-center gap-2">
            <Switch
              :model-value="note.position.locked"
              label="Lock position"
              size="sm"
              @update:model-value="setLocked"
            />
            <span class="text-[11px] font-medium text-text-secondary">Lock position</span>
          </div>
          <p class="mt-1 flex items-center gap-1 text-[10.5px] leading-snug text-text-muted">
            <component :is="note.position.locked ? LockKeyhole : UnlockKeyhole" :size="11" class="shrink-0" />
            <span v-if="note.position.locked">Kept during re-solves; this note is now edited by hand.</span>
            <span v-else>Auto-placed by the solver. Edit string or fret to lock it.</span>
          </p>
        </div>
        <span
          class="rt-numeric shrink-0 rounded-[var(--rt-radius-sm)] border border-border-subtle bg-surface-sunken px-2 py-1 text-[11px] font-medium text-text-secondary"
        >
          {{ midiToNoteName(note.pitch) }} · S{{ note.position.string }} F{{ note.position.fret }}
        </span>
      </div>

      <div class="space-y-1.5">
        <div class="flex items-center gap-1.5 text-[10.5px] text-text-muted">
          <Crosshair :size="11" />
          Quick placements in {{ tuning?.name ?? 'current tuning' }}
        </div>
        <div class="flex flex-wrap gap-1.5">
          <button
            v-for="candidate in candidates"
            :key="`${candidate.string}:${candidate.fret}`"
            type="button"
            class="rt-numeric inline-flex h-6 items-center rounded-[var(--rt-radius-sm)] border px-2 text-[10.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-focus"
            :class="
              note.position.string === candidate.string && note.position.fret === candidate.fret
                ? 'border-accent bg-surface-overlay text-accent'
                : 'border-border-default bg-surface-raised text-text-secondary hover:border-border-strong hover:text-text-primary'
            "
            :aria-pressed="note.position.string === candidate.string && note.position.fret === candidate.fret"
            @click="applyCandidate(candidate.string, candidate.fret)"
          >
            S{{ candidate.string }} · F{{ candidate.fret }}
          </button>
          <span v-if="candidates.length === 0" class="text-[11px] text-text-muted">
            No playable position for this pitch in the current tuning.
          </span>
        </div>
      </div>

      <div
        v-if="overlapPartners.length"
        class="rounded-[var(--rt-radius-md)] border px-2.5 py-2 text-[11px] leading-relaxed"
        :class="
          overlapFlagged
            ? 'border-flag-overlap-base/50 bg-flag-overlap-subtle text-flag-overlap-text'
            : 'border-border-subtle bg-surface-sunken text-text-muted'
        "
      >
        <p class="font-medium">
          {{ overlapFlagged ? FLAG_META['string-overlap'].description : 'Overlapping on this string:' }}
        </p>
        <div class="mt-1.5 flex flex-wrap gap-1.5">
          <button
            v-for="partner in overlapPartners"
            :key="partner.id"
            type="button"
            class="rt-numeric inline-flex h-6 items-center rounded-[var(--rt-radius-sm)] border border-border-default bg-surface-raised px-2 text-[10.5px] font-medium text-text-primary transition-colors hover:border-border-strong"
            @click="store.selectNote(partner.id, { seek: true })"
          >
            {{ midiToNoteName(partner.pitch) }} · beat {{ partner.startBeat }}
          </button>
        </div>
      </div>
    </template>

    <div
      v-else
      class="rounded-[var(--rt-radius-md)] border border-flag-out-base/45 bg-flag-out-subtle px-2.5 py-2 text-[11px] leading-relaxed text-flag-out-text"
    >
      <p class="font-semibold">No playable string position</p>
      <p class="mt-1">
        {{ midiToNoteName(note.pitch) }} is above the highest fret in
        {{ tuning?.name ?? 'this tuning' }}. Its timing is preserved, but it is omitted from the
        tablature. Lower the pitch, or switch to a tuning that can reach it.
      </p>
    </div>
  </section>
</template>

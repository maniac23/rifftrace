<script setup lang="ts">
import { AlertTriangle, Check, Pin, RotateCcw, Save } from 'lucide-vue-next'
import { computed } from 'vue'
import { formatRational } from '~/lib/practice'
import { formatDecimal } from '~/lib/format'
import { ERROR_CODES } from '~/lib/constants'
import type { PracticeProject } from '~/lib/practice-schemas'
import {
  alignmentWarnings,
  OFFSET_NUDGES,
  performedTempoAtBeat,
  TEMPO_SCALE_NUDGES,
} from '~/lib/sync-alignment'
import {
  formatStudioSelection,
  formatStudioSourceClock,
  formatStudioTime,
  type StudioSelection,
} from '~/lib/studio-timeline'
import { usePracticeStore } from '~/stores/practice'

const props = defineProps<{
  project: PracticeProject
  selection: StudioSelection
  context: 'inspector' | 'popover'
}>()

const SCALE_PRECISION = 4

const store = usePracticeStore()
const isInspector = computed(() => props.context === 'inspector')
const idPrefix = computed(() => (isInspector.value ? 'studio-sync' : 'studio-sync-popover'))
const headingId = computed(() => `${idPrefix.value}-heading`)
const rootTestId = computed(() =>
  isInspector.value ? 'studio-inspector-sync' : 'studio-sync-popover',
)

const testIds = computed(() => {
  const control = (key: string) => `${idPrefix.value}-${key}`
  if (isInspector.value) {
    return {
      selection: 'studio-inspector-selection',
      sourceTime: 'studio-inspector-source-time',
      beat: 'studio-inspector-beat',
      syncRevision: 'studio-inspector-sync-revision',
      tempoScale: 'studio-inspector-tempo-scale',
      anchors: 'studio-sync-anchors',
      control,
    }
  }
  return {
    selection: 'studio-sync-popover-selection',
    sourceTime: 'studio-sync-popover-source-time',
    beat: 'studio-sync-popover-beat',
    syncRevision: 'studio-sync-popover-sync-revision',
    tempoScale: 'studio-sync-popover-tempo-scale',
    anchors: 'studio-sync-popover-anchors',
    control,
  }
})

const alignment = computed(() => props.project.alignment)
const anchors = computed(() => alignment.value.anchors)
const hasAnchor = computed(() => anchors.value.length > 0)
const stateLabel = computed(() => (hasAnchor.value ? 'Pinned' : 'Provisional'))
const selectionBeat = computed(() => formatDecimal(props.selection.scoreBeat))
const tempo = computed(() =>
  performedTempoAtBeat(props.project, alignment.value, props.selection.scoreBeat),
)
const warnings = computed(() =>
  alignmentWarnings(props.project, alignment.value, props.selection.scoreBeat),
)
const tempoScaleText = computed(() => {
  const value = tempo.value.tempoScale
  if (!Number.isFinite(value) || value <= 0) return '—'
  return value.toFixed(SCALE_PRECISION).replace(/\.?0+$/, '')
})
const performedBpmText = computed(() => formatBpm(tempo.value.performedBpm))
const writtenBpmText = computed(() => formatBpm(tempo.value.writtenBpm))
const scaleRationalText = computed(() => {
  const scale = alignment.value.tempoScale
  if (scale.denominator === 1) return ''
  return `(${formatRational(scale)})`
})
const saveErrorTitle = computed(() =>
  store.alignmentSaveError?.code === ERROR_CODES.ALIGNMENT_CONFLICT
    ? 'Sync Map changed elsewhere'
    : 'Could not save Sync Map',
)
const saveErrorMessage = computed(() => {
  const error = store.alignmentSaveError
  if (!error) return ''
  const details = error.details?.length ? ` ${error.details.join(' ')}` : ''
  return `${error.message}${details}`
})
const canReset = computed(() => hasAnchor.value || store.isAlignmentDirty)
const isNudgeDisabled = computed(() => !hasAnchor.value || store.isSavingAlignment)

function formatBpm(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '—'
  return value.toFixed(1).replace(/\.?0+$/, '')
}

function toggleSyncMode(): void {
  store.toggleSyncMode()
}

function pinMeasureOne(): void {
  store.pinMeasureOne(props.selection.sourceSeconds)
}

function pinSelectedBeat(): void {
  store.pinSelectedBeat(props.selection.scoreBeat, props.selection.sourceSeconds)
}

function nudgeOffset(deltaSeconds: number): void {
  store.nudgeAlignmentOffset(deltaSeconds)
}

function nudgeScale(factor: { numerator: number; denominator: number }): void {
  store.nudgeAlignmentTempoScale(factor)
}
</script>

<template>
  <section
    :class="
      isInspector
        ? 'rounded-[var(--rt-radius-md)] border border-border-subtle bg-surface-sunken p-3'
        : 'p-3'
    "
    :aria-labelledby="headingId"
    :data-testid="rootTestId"
  >
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="flex items-center gap-2">
        <Icon :icon="Pin" :size="16" class="text-accent" />
        <h3 :id="headingId" class="text-xs font-semibold text-text-primary">Sync</h3>
      </div>
      <div class="flex items-center gap-1.5">
        <span
          class="inline-flex items-center gap-1 rounded-[var(--rt-radius-pill)] border px-2 py-0.5 text-[11px] font-medium"
          :class="
            hasAnchor
              ? 'border-accent/40 bg-accent/10 text-accent'
              : 'border-border-default bg-surface-raised text-text-secondary'
          "
          :data-testid="testIds.control('state')"
        >
          <Icon :icon="hasAnchor ? Check : Pin" :size="16" />
          {{ stateLabel }}
        </span>
        <span
          class="rounded-[var(--rt-radius-pill)] border px-2 py-0.5 text-[11px]"
          :class="
            store.isAlignmentDirty
              ? 'border-flag-low-base bg-flag-low-subtle text-flag-low-text'
              : 'border-border-subtle text-text-muted'
          "
          :data-testid="testIds.control('dirty')"
        >
          {{ store.isAlignmentDirty ? 'Unsaved' : 'Saved' }}
        </span>
      </div>
    </div>

    <p class="mt-1.5 text-xs leading-relaxed text-text-muted">
      <template v-if="hasAnchor">
        Pinned alignment maps the score through one manual anchor and the Tempo Scale.
      </template>
      <template v-else>
        Provisional map starts Beat 0 at Source Time 0:00.00 without a manual anchor.
      </template>
    </p>

    <div class="mt-3">
      <Button
        size="sm"
        :variant="store.isSyncMode ? 'accent-outline' : 'secondary'"
        :pressed="store.isSyncMode"
        :disabled="store.isSavingAlignment"
        :data-testid="testIds.control('sync-mode')"
        @click="toggleSyncMode"
      >
        <Icon :icon="Pin" :size="16" />
        {{ store.isSyncMode ? 'Sync mode: on' : 'Sync mode: off' }}
      </Button>
      <p class="mt-1.5 text-[11px] leading-relaxed text-text-muted" aria-live="polite">
        <template v-if="store.isSyncMode">
          Sync mode is on. Click the waveform to seek and pin the selected Beat to that Source Time.
        </template>
        <template v-else>
          Turn on Sync mode to pin the selected Beat while clicking the waveform.
        </template>
      </p>
    </div>

    <dl class="mt-3 space-y-3 text-xs">
      <div>
        <dt class="text-[11px] font-medium text-text-muted">Shared selection</dt>
        <dd class="mt-0.5 text-text-primary" :data-testid="testIds.selection">
          {{ formatStudioSelection(selection) }}
        </dd>
      </div>
      <div>
        <dt class="text-[11px] font-medium text-text-muted">Source Time</dt>
        <dd class="rt-numeric mt-0.5 text-text-primary" :data-testid="testIds.sourceTime">
          {{ formatStudioSourceClock(selection.sourceSeconds) }}
          <span class="text-text-muted">({{ formatStudioTime(selection.sourceSeconds) }})</span>
        </dd>
      </div>
      <div>
        <dt class="text-[11px] font-medium text-text-muted">Score position</dt>
        <dd class="rt-numeric mt-0.5 text-text-primary" :data-testid="testIds.beat">
          Beat {{ selectionBeat }}
          <span v-if="selection.clamped" class="text-text-secondary">
            · Clamped to {{ selection.clamped === 'start' ? 'first' : 'last' }} beat
          </span>
        </dd>
      </div>
      <div>
        <dt class="text-[11px] font-medium text-text-muted">Alignment model</dt>
        <dd class="mt-0.5 text-text-primary">Single-anchor affine</dd>
      </div>
      <div>
        <dt class="text-[11px] font-medium text-text-muted">Sync Map</dt>
        <dd class="rt-numeric mt-0.5 text-text-primary" :data-testid="testIds.syncRevision">
          Revision {{ alignment.anchorRevision }} ·
          {{ anchors.length }} {{ anchors.length === 1 ? 'anchor' : 'anchors' }}
        </dd>
      </div>
      <div>
        <dt class="text-[11px] font-medium text-text-muted">Tempo Scale</dt>
        <dd class="rt-numeric mt-0.5 text-text-primary" :data-testid="testIds.tempoScale">
          {{ tempoScaleText }}
          <span v-if="scaleRationalText" class="text-text-muted">{{ scaleRationalText }}</span>
        </dd>
      </div>
    </dl>

    <div class="mt-3 rounded-[var(--rt-radius-sm)] border border-border-subtle bg-surface-raised px-2.5 py-2">
      <p class="text-[11px] font-medium text-text-muted">Derived local performed tempo</p>
      <p
        class="rt-numeric mt-0.5 text-sm font-semibold text-text-primary"
        :data-testid="testIds.control('performed-bpm')"
      >
        {{ performedBpmText }} BPM
      </p>
      <p class="rt-numeric mt-0.5 text-[11px] text-text-muted">
        Written {{ writtenBpmText }} BPM ÷ {{ tempoScaleText }} Tempo Scale
      </p>
    </div>

    <div class="mt-3 flex flex-wrap gap-2">
      <Button
        size="sm"
        variant="secondary"
        :disabled="store.isSavingAlignment"
        :data-testid="testIds.control('pin-measure-1')"
        @click="pinMeasureOne"
      >
        Pin Measure 1
      </Button>
      <Button
        size="sm"
        variant="secondary"
        :disabled="store.isSavingAlignment"
        :data-testid="testIds.control('pin-selected')"
        @click="pinSelectedBeat"
      >
        Pin selected beat
      </Button>
    </div>
    <p class="mt-1.5 text-[11px] text-text-muted">
      Pins at the current Source Time
      <span class="rt-numeric">{{ formatStudioSourceClock(selection.sourceSeconds) }}</span>.
    </p>

    <div v-if="store.alignmentEditError" class="mt-3">
      <ErrorBanner
        title="Alignment not updated"
        :message="store.alignmentEditError"
        tone="error"
        :data-testid="testIds.control('edit-error')"
      />
    </div>

    <div v-if="store.alignmentSaveError" class="mt-3">
      <ErrorBanner
        :title="saveErrorTitle"
        :message="saveErrorMessage"
        tone="error"
        :data-testid="testIds.control('save-error')"
      >
        <Button
          size="sm"
          variant="secondary"
          :loading="store.isSavingAlignment"
          :disabled="!store.isAlignmentDirty || store.isSavingAlignment"
          :data-testid="testIds.control('retry-save')"
          @click="store.saveAlignment()"
        >
          Retry save
        </Button>
        <Button
          size="sm"
          variant="ghost"
          :disabled="store.isSavingAlignment"
          :data-testid="testIds.control('reload-alignment')"
          @click="store.reloadActiveAlignment()"
        >
          Reload saved alignment
        </Button>
      </ErrorBanner>
    </div>

    <div v-if="warnings.length > 0" class="mt-3" role="status">
      <div
        class="rounded-[var(--rt-radius-sm)] border border-flag-low-base bg-flag-low-subtle px-2.5 py-2 text-flag-low-text"
        :data-testid="testIds.control('warnings')"
      >
        <p class="flex items-center gap-1.5 text-[11px] font-semibold">
          <Icon :icon="AlertTriangle" :size="16" />
          Alignment warnings
        </p>
        <ul class="mt-1 list-disc space-y-1 pl-4 text-[11px] leading-relaxed">
          <li v-for="warning in warnings" :key="warning.code">{{ warning.message }}</li>
        </ul>
      </div>
    </div>

    <div class="mt-3 border-t border-border-subtle pt-3">
      <div class="flex items-baseline justify-between gap-2">
        <h4 class="text-[11px] font-medium text-text-muted">Anchor offset</h4>
        <span class="rt-numeric text-[11px] text-text-muted">
          {{ hasAnchor ? formatStudioSourceClock(anchors[0]!.sourceSeconds) : 'Requires anchor' }}
        </span>
      </div>
      <div class="mt-1.5 grid grid-cols-4 gap-1">
        <Button
          v-for="nudge in OFFSET_NUDGES"
          :key="nudge.key"
          size="sm"
          variant="secondary"
          :disabled="isNudgeDisabled"
          :aria-label="nudge.ariaLabel"
          :data-testid="testIds.control(`offset-${nudge.key}`)"
          @click="nudgeOffset(nudge.deltaSeconds)"
        >
          {{ nudge.label }}
        </Button>
      </div>
      <p class="mt-1 text-[11px] text-text-muted">
        Moves the anchor Source Time directly; not saved as a separate offset.
      </p>
    </div>

    <div class="mt-3">
      <div class="flex items-baseline justify-between gap-2">
        <h4 class="text-[11px] font-medium text-text-muted">Tempo Scale</h4>
        <span class="rt-numeric text-[11px] text-text-muted">{{ tempoScaleText }}</span>
      </div>
      <div class="mt-1.5 grid grid-cols-4 gap-1">
        <Button
          v-for="nudge in TEMPO_SCALE_NUDGES"
          :key="nudge.key"
          size="sm"
          variant="secondary"
          :disabled="isNudgeDisabled"
          :aria-label="nudge.ariaLabel"
          :data-testid="testIds.control(`scale-${nudge.key}`)"
          @click="nudgeScale(nudge.factor)"
        >
          {{ nudge.label }}
        </Button>
      </div>
      <p class="mt-1 text-[11px] text-text-muted">
        Multiplies Tempo Scale around the fixed manual anchor.
      </p>
    </div>

    <div class="mt-3 border-t border-border-subtle pt-3">
      <h4 class="text-[11px] font-medium text-text-muted">Anchors</h4>
      <ul class="mt-1.5 space-y-1.5 text-xs text-text-secondary" :data-testid="testIds.anchors">
        <li
          v-for="(anchor, index) in anchors"
          :key="anchor.id ?? `${anchor.scoreBeat.numerator}-${anchor.scoreBeat.denominator}-${index}`"
          class="rt-numeric flex flex-wrap items-center gap-1.5"
        >
          <span>Beat {{ formatRational(anchor.scoreBeat) }}</span>
          <span aria-hidden="true">↔</span>
          <span>{{ formatStudioSourceClock(anchor.sourceSeconds) }} Source Time</span>
        </li>
        <li v-if="anchors.length === 0" class="text-text-muted">
          Provisional · Beat 0 ↔ 00:00.00. No manual anchor recorded.
        </li>
      </ul>
    </div>

    <div class="mt-3 flex flex-wrap gap-2 border-t border-border-subtle pt-3">
      <Button
        size="sm"
        variant="primary"
        :loading="store.isSavingAlignment"
        :disabled="!store.isAlignmentDirty || store.isSavingAlignment"
        :data-testid="testIds.control('save')"
        @click="store.saveAlignment()"
      >
        <Icon :icon="Save" :size="16" />
        {{ store.isSavingAlignment ? 'Saving…' : 'Save Sync Map' }}
      </Button>
      <Button
        size="sm"
        variant="secondary"
        :disabled="!canReset || store.isSavingAlignment"
        :data-testid="testIds.control('reset')"
        @click="store.requestResetAlignment()"
      >
        <Icon :icon="RotateCcw" :size="16" />
        Reset
      </Button>
    </div>
  </section>
</template>

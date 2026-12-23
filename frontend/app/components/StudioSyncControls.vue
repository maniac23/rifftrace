<script setup lang="ts">
import { AlertTriangle, RotateCcw, Save } from 'lucide-vue-next'
import { computed } from 'vue'
import { formatRational } from '~/lib/practice'
import { formatDecimal } from '~/lib/format'
import { ERROR_CODES } from '~/lib/constants'
import type { PracticeProject } from '~/lib/practice-schemas'
import {
  alignmentWarnings,
  formatBpm,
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
  <section class="rt-sync" :aria-labelledby="headingId" :data-testid="rootTestId">
    <div class="rt-sync__head">
      <div class="min-w-0">
        <h3 :id="headingId" class="rt-sync__title">Sync</h3>
      </div>
      <div class="rt-sync__badges">
        <span
          class="rt-sync__badge"
          :class="hasAnchor ? 'is-on' : 'is-off'"
          :data-testid="testIds.control('state')"
        >
          {{ stateLabel }}
        </span>
        <span
          class="rt-sync__badge"
          :class="store.isAlignmentDirty ? 'is-unsaved' : 'is-off'"
          :data-testid="testIds.control('dirty')"
        >
          {{ store.isAlignmentDirty ? 'Unsaved' : 'Saved' }}
        </span>
      </div>
    </div>

    <p class="rt-sync__desc">
      <template v-if="hasAnchor">
        Pinned alignment maps the score through one manual anchor and the Tempo Scale.
      </template>
      <template v-else>
        Provisional map starts Beat 0 at Source Time 0:00.00 without a manual anchor.
      </template>
    </p>

    <div class="rt-sync__mode-wrap">
      <Button
        class="rt-sync__mode"
        :variant="store.isSyncMode ? 'accent-outline' : 'secondary'"
        :pressed="store.isSyncMode"
        :disabled="store.isSavingAlignment"
        :data-testid="testIds.control('sync-mode')"
        @click="toggleSyncMode"
      >
        <span class="rt-sync__switch" :class="{ 'is-on': store.isSyncMode }" aria-hidden="true">
          <span />
        </span>
        <strong>{{ store.isSyncMode ? 'Sync mode: on' : 'Sync mode: off' }}</strong>
      </Button>
      <p class="rt-sync__note rt-sync__mode-note" aria-live="polite">
        <template v-if="store.isSyncMode">
          Sync mode is on. Click the waveform to seek and pin the selected Beat to that Source Time.
        </template>
        <template v-else>
          Turn on Sync mode to pin the selected Beat while clicking the waveform.
        </template>
      </p>
    </div>

    <dl class="rt-sync__readout">
      <div>
        <dt>Shared selection</dt>
        <dd :data-testid="testIds.selection">
          {{ formatStudioSelection(selection) }}
        </dd>
      </div>
      <div>
        <dt>Source Time</dt>
        <dd class="rt-numeric" :data-testid="testIds.sourceTime">
          {{ formatStudioSourceClock(selection.sourceSeconds) }}
          <span>({{ formatStudioTime(selection.sourceSeconds) }})</span>
        </dd>
      </div>
      <div>
        <dt>Score position</dt>
        <dd class="rt-numeric" :data-testid="testIds.beat">
          Beat {{ selectionBeat }}
          <span v-if="selection.clamped">
            · Clamped to {{ selection.clamped === 'start' ? 'first' : 'last' }} beat
          </span>
        </dd>
      </div>
      <div>
        <dt>Alignment model</dt>
        <dd>Single-anchor affine</dd>
      </div>
      <div>
        <dt>Sync Map</dt>
        <dd class="rt-numeric" :data-testid="testIds.syncRevision">
          Revision {{ alignment.anchorRevision }} ·
          {{ anchors.length }} {{ anchors.length === 1 ? 'anchor' : 'anchors' }}
        </dd>
      </div>
      <div>
        <dt>Tempo Scale</dt>
        <dd class="rt-numeric" :data-testid="testIds.tempoScale">
          {{ tempoScaleText }}
          <span v-if="scaleRationalText">{{ scaleRationalText }}</span>
        </dd>
      </div>
    </dl>

    <div class="rt-sync__tempo">
      <p class="rt-sync__tempo-label">Derived local performed tempo</p>
      <p
        class="rt-sync__tempo-value rt-numeric"
        :data-testid="testIds.control('performed-bpm')"
      >
        {{ performedBpmText }} BPM
      </p>
      <p class="rt-sync__tempo-formula rt-numeric">
        Written {{ writtenBpmText }} BPM ÷ {{ tempoScaleText }} Tempo Scale
      </p>
    </div>

    <div class="rt-sync__pin-row">
      <Button
        class="rt-sync__btn"
        size="sm"
        variant="secondary"
        :disabled="store.isSavingAlignment"
        :data-testid="testIds.control('pin-measure-1')"
        @click="pinMeasureOne"
      >
        Pin Measure 1
      </Button>
      <Button
        class="rt-sync__btn"
        size="sm"
        variant="secondary"
        :disabled="store.isSavingAlignment"
        :data-testid="testIds.control('pin-selected')"
        @click="pinSelectedBeat"
      >
        Pin selected beat
      </Button>
    </div>
    <p class="rt-sync__note">
      Pins at the current Source Time
      <span class="rt-numeric">{{ formatStudioSourceClock(selection.sourceSeconds) }}</span>.
    </p>

    <div v-if="store.alignmentEditError" class="rt-sync__section">
      <ErrorBanner
        title="Alignment not updated"
        :message="store.alignmentEditError"
        tone="error"
        :data-testid="testIds.control('edit-error')"
      />
    </div>

    <div v-if="store.alignmentSaveError" class="rt-sync__section">
      <ErrorBanner
        :title="saveErrorTitle"
        :message="saveErrorMessage"
        tone="error"
        :data-testid="testIds.control('save-error')"
      >
        <Button
          class="rt-sync__btn"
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
          class="rt-sync__btn"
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

    <div v-if="warnings.length > 0" class="rt-sync__section" role="status">
      <div class="rt-sync__warning" :data-testid="testIds.control('warnings')">
        <p class="rt-sync__warning-title">
          <Icon :icon="AlertTriangle" :size="16" />
          Alignment warnings
        </p>
        <ul class="rt-sync__warning-list">
          <li v-for="warning in warnings" :key="warning.code">{{ warning.message }}</li>
        </ul>
      </div>
    </div>

    <div class="rt-sync__section rt-sync__rule">
      <div class="rt-sync__section-head">
        <h4>Anchor offset</h4>
        <span class="rt-numeric">
          {{ hasAnchor ? formatStudioSourceClock(anchors[0]!.sourceSeconds) : 'Requires anchor' }}
        </span>
      </div>
      <div class="rt-sync__grid">
        <Button
          v-for="nudge in OFFSET_NUDGES"
          :key="nudge.key"
          class="rt-sync__btn"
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
      <p class="rt-sync__note">
        Moves the anchor Source Time directly; not saved as a separate offset.
      </p>
    </div>

    <div class="rt-sync__section">
      <div class="rt-sync__section-head">
        <h4>Tempo Scale</h4>
        <span class="rt-numeric">{{ tempoScaleText }}</span>
      </div>
      <div class="rt-sync__grid">
        <Button
          v-for="nudge in TEMPO_SCALE_NUDGES"
          :key="nudge.key"
          class="rt-sync__btn"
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
      <p class="rt-sync__note">
        Multiplies Tempo Scale around the fixed manual anchor.
      </p>
    </div>

    <div class="rt-sync__section rt-sync__rule">
      <h4 class="rt-sync__heading">Anchors</h4>
      <ul class="rt-sync__anchors rt-numeric" :data-testid="testIds.anchors">
        <li
          v-for="(anchor, index) in anchors"
          :key="anchor.id ?? `${anchor.scoreBeat.numerator}-${anchor.scoreBeat.denominator}-${index}`"
        >
          <span class="rt-sync__dot" aria-hidden="true" />
          <span>Beat {{ formatRational(anchor.scoreBeat) }}</span>
          <span aria-hidden="true">↔</span>
          <span>{{ formatStudioSourceClock(anchor.sourceSeconds) }} Source Time</span>
        </li>
        <li v-if="anchors.length === 0" class="rt-sync__empty">
          Provisional · Beat 0 ↔ 00:00.00. No manual anchor recorded.
        </li>
      </ul>
    </div>

    <div class="rt-sync__actions">
      <Button
        class="rt-sync__btn rt-sync__save"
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
        class="rt-sync__btn rt-sync__reset"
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

<style scoped>
.rt-sync {
  color: var(--rt-text-on-hardware);
  font-family: var(--rt-font-display);
}

.rt-sync__head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.rt-sync__title {
  margin: 0;
  color: var(--rt-text-on-hardware);
  font-size: var(--rt-text-subtitle);
  font-weight: 700;
  letter-spacing: -0.02em;
  line-height: 1.2;
}

.rt-sync__badges {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 4px;
  padding-top: 2px;
}

.rt-sync__badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 19px;
  padding: 0 6px;
  border: 1px solid var(--rt-border-hardware);
  border-radius: 3px;
  background: transparent;
  color: var(--rt-text-on-hardware-muted);
  font-family: var(--rt-font-mono);
  font-size: var(--rt-text-nano);
  font-weight: 600;
  letter-spacing: 0.04em;
  line-height: 1;
  text-transform: uppercase;
}

.rt-sync__badge.is-on {
  border-color: var(--rt-accent-fill);
  color: var(--rt-accent-fill);
}

.rt-sync__badge.is-unsaved {
  border-color: var(--rt-accent-fill);
  color: var(--rt-accent-fill);
}

.rt-sync__desc {
  margin: 6px 0 0;
  color: var(--rt-text-on-hardware-muted);
  font-size: var(--rt-text-meta);
  line-height: 1.5;
}

.rt-sync__mode-wrap {
  margin-top: 12px;
}

.rt-sync__mode {
  display: flex;
  align-items: center;
  justify-content: flex-start;
  gap: 10px;
  width: 100%;
  height: auto;
  padding: 9px 10px;
  border: 1px solid var(--rt-border-hardware);
  border-radius: 5px;
  background: var(--rt-surface-hardware-raised);
  color: var(--rt-text-on-hardware);
  text-align: left;
  box-shadow: none;
}

.rt-sync__mode:hover,
.rt-sync__mode:focus-visible {
  border-color: var(--rt-accent-fill);
  background: var(--rt-surface-hardware-raised);
  color: var(--rt-text-on-hardware);
}

.rt-sync__mode:focus-visible {
  outline-color: var(--rt-focus-on-hardware);
}

.rt-sync__mode strong {
  font-family: var(--rt-font-display);
  font-size: var(--rt-text-label);
  font-weight: 650;
  line-height: 1.3;
}

.rt-sync__switch {
  position: relative;
  display: inline-flex;
  flex: none;
  width: 28px;
  height: 16px;
  padding: 2px;
  border-radius: 999px;
  background: var(--rt-border-hardware);
  transition: background-color 140ms ease;
}

.rt-sync__switch span {
  display: block;
  width: 12px;
  height: 12px;
  border-radius: 999px;
  background: var(--rt-text-on-hardware-muted);
  transition: transform 140ms ease;
}

.rt-sync__switch.is-on {
  background: var(--rt-accent-fill);
}

.rt-sync__switch.is-on span {
  background: var(--rt-text-on-hardware);
  transform: translateX(12px);
}

.rt-sync__note {
  margin: 6px 0 0;
  color: var(--rt-text-on-hardware-muted);
  font-size: var(--rt-text-micro);
  line-height: 1.45;
}

.rt-sync__mode-note {
  font-size: var(--rt-text-micro);
}

.rt-sync__readout {
  margin: 12px 0 0;
  border-top: 1px solid var(--rt-border-hardware-subtle);
}

.rt-sync__readout > div {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  padding: 6px 0;
  border-bottom: 1px solid var(--rt-border-hardware-subtle);
}

.rt-sync__readout dt {
  color: var(--rt-text-on-hardware-muted);
  font-size: var(--rt-text-meta);
  font-weight: 500;
  line-height: 1.4;
}

.rt-sync__readout dd {
  margin: 0;
  color: var(--rt-text-on-hardware);
  font-family: var(--rt-font-mono);
  font-size: var(--rt-text-micro);
  font-variant-numeric: tabular-nums;
  font-weight: 550;
  line-height: 1.4;
  text-align: right;
}

.rt-sync__readout dd span {
  color: var(--rt-text-on-hardware-muted);
  font-weight: 400;
}

.rt-sync__tempo {
  margin-top: 12px;
  padding: 9px 10px;
  border: 1px solid var(--rt-accent-fill);
  border-radius: 5px;
  background: var(--rt-surface-hardware-raised);
}

.rt-sync__tempo-label {
  margin: 0;
  color: var(--rt-text-on-hardware-muted);
  font-family: var(--rt-font-mono);
  font-size: var(--rt-text-nano);
  font-weight: 600;
  letter-spacing: 0.05em;
  line-height: 1.3;
  text-transform: uppercase;
}

.rt-sync__tempo-value {
  margin: 4px 0 0;
  color: var(--rt-accent-fill);
  font-family: var(--rt-font-mono);
  font-size: var(--rt-text-metric);
  font-variant-numeric: tabular-nums;
  font-weight: 650;
  letter-spacing: -0.03em;
  line-height: 1.05;
}

.rt-sync__tempo-formula {
  margin: 4px 0 0;
  color: var(--rt-text-on-hardware-muted);
  font-family: var(--rt-font-mono);
  font-size: var(--rt-text-tiny);
  line-height: 1.35;
}

.rt-sync__pin-row {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 5px;
  margin-top: 10px;
}

.rt-sync__btn {
  height: 29px;
  padding: 0 9px;
  border: 1px solid var(--rt-border-hardware);
  border-radius: 4px;
  background: var(--rt-surface-hardware-raised);
  color: var(--rt-text-on-hardware);
  font-family: var(--rt-font-display);
  font-size: var(--rt-text-meta);
  font-weight: 600;
  box-shadow: none;
}

.rt-sync__btn:hover:not(:disabled),
.rt-sync__btn:focus-visible {
  border-color: var(--rt-accent-fill);
  background: var(--rt-surface-hardware-overlay);
  color: var(--rt-text-on-hardware);
}

.rt-sync__btn:focus-visible {
  outline-color: var(--rt-focus-on-hardware);
}

.rt-sync__btn:disabled {
  opacity: 0.42;
}

.rt-sync__section {
  margin-top: 12px;
}

.rt-sync__rule {
  padding-top: 12px;
  border-top: 1px solid var(--rt-border-hardware-subtle);
}

.rt-sync__section-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  color: var(--rt-text-on-hardware-muted);
}

.rt-sync__section-head h4,
.rt-sync__heading {
  margin: 0;
  color: var(--rt-text-on-hardware-muted);
  font-family: var(--rt-font-mono);
  font-size: var(--rt-text-tiny);
  font-weight: 600;
  letter-spacing: 0.055em;
  line-height: 1.3;
  text-transform: uppercase;
}

.rt-sync__section-head span {
  color: var(--rt-text-on-hardware-muted);
  font-family: var(--rt-font-mono);
  font-size: var(--rt-text-tiny);
}

.rt-sync__grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 4px;
  margin-top: 6px;
}

.rt-sync__grid .rt-sync__btn {
  padding: 0 4px;
  font-family: var(--rt-font-mono);
  font-size: var(--rt-text-tiny);
}

.rt-sync__heading {
  margin-bottom: 6px;
}

.rt-sync__anchors {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-height: 34px;
  margin: 0;
  padding: 8px 9px;
  border: 1px solid var(--rt-border-hardware-subtle);
  border-radius: 4px;
  background: var(--rt-surface-hardware-raised);
  list-style: none;
  color: var(--rt-text-on-hardware);
  font-family: var(--rt-font-mono);
  font-size: var(--rt-text-micro);
  font-weight: 500;
  line-height: 1.5;
}

.rt-sync__anchors li {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.rt-sync__dot {
  display: inline-block;
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: var(--rt-accent-fill);
}

.rt-sync__empty {
  color: var(--rt-text-on-hardware-muted);
  font-family: var(--rt-font-mono);
  font-size: var(--rt-text-compact);
}

.rt-sync__warning {
  padding: 8px 10px;
  border: 1px solid var(--rt-border-hardware);
  border-radius: 4px;
  background: var(--rt-surface-hardware-raised);
  color: var(--rt-text-on-hardware);
}

.rt-sync__warning-title {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  font-size: var(--rt-text-meta);
  font-weight: 600;
}

.rt-sync__warning-list {
  margin: 4px 0 0;
  padding-left: 16px;
  color: var(--rt-text-on-hardware-muted);
  font-size: var(--rt-text-micro);
  line-height: 1.45;
}

.rt-sync__actions {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 5px;
  margin-top: 14px;
}

.rt-sync__save {
  border-color: var(--rt-accent-fill);
  background: var(--rt-accent-fill);
  color: var(--rt-on-accent);
  font-weight: 650;
}

.rt-sync__save:hover:not(:disabled),
.rt-sync__save:focus-visible {
  border-color: var(--rt-accent-fill-hover);
  background: var(--rt-accent-fill-hover);
  color: var(--rt-on-accent);
}

.rt-sync :deep([role='alert']) {
  font-size: var(--rt-text-meta);
}
</style>

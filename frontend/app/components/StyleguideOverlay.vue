<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
  PopoverContent,
  PopoverPortal,
  PopoverRoot,
  PopoverTrigger,
} from 'reka-ui'
import {
  CheckCircle2,
  CircleAlert,
  Layers,
  LoaderCircle,
  Minus,
  Moon,
  OctagonAlert,
  Palette,
  Plus,
  SkipBack,
  Sun,
  TriangleAlert,
  X,
} from 'lucide-vue-next'
import { useStudioStore } from '~/stores/studio'
import { BUILTIN_TUNINGS } from '~/lib/fretboard'
import { tuningSequence } from '~/lib/music'
import { FLAG_TYPES } from '~/lib/fretboard'
import { FLAG_META, SCENARIO_META, type ScenarioId, type Tuning } from '~/types/project'

const store = useStudioStore()

const demoSelect = ref<string | number>('1/16')
const demoNumber = ref(96)
const demoSwitch = ref(true)
const demoSlider = ref(60)
const popoverOpen = ref(false)
const demoConfirmOpen = ref(false)
const demoCustomOpen = ref(false)
const toastDemo = ref<'idle' | 'shown' | 'undone'>('idle')
const demoCustomInitial = BUILTIN_TUNINGS[0]!

const themeLabel = computed(() =>
  store.theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme',
)

const swatchGroups = [
  {
    title: 'Surfaces',
    items: [
      { label: 'Canvas', cssVar: '--rt-surface-canvas' },
      { label: 'Default', cssVar: '--rt-surface-default' },
      { label: 'Raised', cssVar: '--rt-surface-raised' },
      { label: 'Overlay', cssVar: '--rt-surface-overlay' },
      { label: 'Sunken', cssVar: '--rt-surface-sunken' },
    ],
  },
  {
    title: 'Borders & text',
    items: [
      { label: 'Border subtle', cssVar: '--rt-border-subtle' },
      { label: 'Border default', cssVar: '--rt-border-default' },
      { label: 'Border strong', cssVar: '--rt-border-strong' },
      { label: 'Text primary', cssVar: '--rt-text-primary' },
      { label: 'Text secondary', cssVar: '--rt-text-secondary' },
      { label: 'Text muted', cssVar: '--rt-text-muted' },
      { label: 'Text disabled', cssVar: '--rt-text-disabled' },
    ],
  },
  {
    title: 'Accent',
    items: [
      { label: 'Accent', cssVar: '--rt-accent' },
      { label: 'Accent hover', cssVar: '--rt-accent-hover' },
      { label: 'Accent active', cssVar: '--rt-accent-active' },
      { label: 'On accent', cssVar: '--rt-on-accent' },
      { label: 'Focus ring', cssVar: '--rt-focus' },
    ],
  },
  {
    title: 'Flags',
    items: [
      { label: 'Low base', cssVar: '--rt-flag-low-base' },
      { label: 'Low subtle', cssVar: '--rt-flag-low-subtle' },
      { label: 'Low text', cssVar: '--rt-flag-low-text' },
      { label: 'Out base', cssVar: '--rt-flag-out-base' },
      { label: 'Out subtle', cssVar: '--rt-flag-out-subtle' },
      { label: 'Out text', cssVar: '--rt-flag-out-text' },
      { label: 'Overlap base', cssVar: '--rt-flag-overlap-base' },
      { label: 'Overlap subtle', cssVar: '--rt-flag-overlap-subtle' },
      { label: 'Overlap text', cssVar: '--rt-flag-overlap-text' },
    ],
  },
  {
    title: 'Score surface',
    items: [
      { label: 'Surface', cssVar: '--rt-score-surface' },
      { label: 'Ink', cssVar: '--rt-score-ink' },
      { label: 'Ink muted', cssVar: '--rt-score-ink-muted' },
      { label: 'Line', cssVar: '--rt-score-line' },
      { label: 'Cursor', cssVar: '--rt-score-cursor' },
      { label: 'Selection', cssVar: '--rt-score-selection-bg' },
    ],
  },
]

const spacingScale = [
  { label: '4', size: 4 },
  { label: '8', size: 8 },
  { label: '12', size: 12 },
  { label: '16', size: 16 },
  { label: '24', size: 24 },
  { label: '32', size: 32 },
  { label: '48', size: 48 },
]

const primaryButtonIcon = Plus

function confirmDemo() {
  store.showToast({
    title: 'Confirmed in the styleguide',
    message: 'ConfirmDialog returns focus to its trigger and closes cleanly.',
    tone: 'success',
  })
}

function applyDemoCustom(tuning: Tuning) {
  demoCustomOpen.value = false
  store.showToast({
    title: 'Custom tuning previewed',
    message: `${tuning.name} · ${tuningSequence(tuning.openPitches)}. The styleguide does not change the open project.`,
    tone: 'neutral',
  })
}

function setScenarioDemo(scenario: ScenarioId) {
  store.closeStyleguide()
  if (store.view === 'editor') store.setScenario(scenario)
}
</script>

<template>
  <DialogRoot :open="store.styleguideOpen" @update:open="store.styleguideOpen = $event">
    <DialogPortal>
      <DialogOverlay class="fixed inset-0 z-[100] bg-black/65" />
      <DialogContent
        class="fixed left-1/2 top-1/2 z-[110] flex h-[min(900px,calc(100vh-32px))] w-[min(1240px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[var(--rt-radius-lg)] border border-border-strong bg-surface-canvas shadow-[var(--rt-shadow-overlay)] focus:outline-none"
      >
        <header
          class="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-border-subtle bg-surface-default px-4 py-3"
        >
          <div class="flex min-w-0 items-center gap-3">
            <span
              class="flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--rt-radius-md)] border border-border-subtle bg-surface-sunken text-accent"
            >
              <Palette :size="18" :stroke-width="1.9" aria-hidden="true" />
            </span>
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-2">
                <DialogTitle class="text-[16px] font-semibold leading-6 tracking-[-0.01em] text-text-primary">
                  Verdigris Studio · Design System
                </DialogTitle>
                <span
                  class="inline-flex h-5 items-center rounded-[var(--rt-radius-sm)] border border-border-subtle bg-surface-sunken px-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-text-muted"
                >
                  Prototype reference
                </span>
              </div>
              <DialogDescription class="mt-0.5 text-helper text-text-muted">
                Studio instrument panel, not a SaaS dashboard — semantic tokens, dense desktop
                controls, and flags that always pair color with an icon and label.
              </DialogDescription>
            </div>
          </div>
          <div class="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              class="inline-flex h-8 items-center gap-1.5 rounded-[var(--rt-radius-md)] border border-border-default bg-surface-raised px-2.5 text-xs font-medium text-text-secondary transition-colors hover:border-border-strong hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
              @click="store.toggleTheme()"
            >
              <component :is="store.theme === 'dark' ? Sun : Moon" :size="14" :stroke-width="2" aria-hidden="true" />
              {{ store.theme === 'dark' ? 'Light theme' : 'Dark theme' }}
            </button>
            <DialogClose as-child>
              <button
                type="button"
                class="inline-flex h-8 w-8 items-center justify-center rounded-[var(--rt-radius-md)] text-text-muted transition-colors hover:bg-surface-raised hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                aria-label="Close design system reference"
              >
                <X :size="16" :stroke-width="2" />
              </button>
            </DialogClose>
          </div>
        </header>

        <div class="rt-scrollbar min-h-0 flex-1 overflow-y-auto">
          <div class="space-y-7 px-4 py-5 sm:px-5">
            <!-- Tokens -->
            <section aria-labelledby="sg-tokens">
              <div class="mb-3 flex flex-wrap items-end justify-between gap-2">
                <div>
                  <p class="text-[11px] font-semibold uppercase tracking-[0.16em] text-text-muted">
                    01 / Foundations
                  </p>
                  <h3 id="sg-tokens" class="mt-0.5 text-[15px] font-semibold text-text-primary">
                    Semantic tokens
                  </h3>
                </div>
                <p class="max-w-[560px] text-helper text-text-muted">
                  Components consume semantic tokens only. Theme changes remap the same semantic
                  names on the root <code class="rt-kbd">data-theme</code> attribute; no component
                  hard-codes a raw palette value. Current mode:
                  <span class="font-medium text-text-secondary">{{ store.theme }}</span>.
                </p>
              </div>

              <div class="space-y-3">
                <div v-for="group in swatchGroups" :key="group.title">
                  <div class="mb-1.5 text-[11px] font-medium uppercase tracking-[0.1em] text-text-muted">
                    {{ group.title }}
                  </div>
                  <div class="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
                    <div
                      v-for="swatch in group.items"
                      :key="swatch.cssVar"
                      class="flex min-w-0 items-center gap-2 rounded-[var(--rt-radius-sm)] border border-border-subtle bg-surface-default p-1.5"
                    >
                      <span
                        class="h-7 w-7 shrink-0 rounded-[3px] border border-border-strong"
                        :style="{ backgroundColor: `var(${swatch.cssVar})` }"
                        aria-hidden="true"
                      />
                      <span class="min-w-0">
                        <span class="block truncate text-[11px] font-medium text-text-primary">
                          {{ swatch.label }}
                        </span>
                        <span class="rt-numeric block truncate text-[11px] text-text-muted">
                          {{ swatch.cssVar }}
                        </span>
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            <!-- Typography and spacing -->
            <section aria-labelledby="sg-type" class="grid gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
              <div class="rounded-[var(--rt-radius-lg)] border border-border-subtle bg-surface-default p-3.5">
                <p class="text-[11px] font-semibold uppercase tracking-[0.16em] text-text-muted">
                  02 / Typography
                </p>
                <h3 id="sg-type" class="mt-0.5 text-[15px] font-semibold text-text-primary">
                  System sans, tabular numerals
                </h3>
                <div class="mt-3 space-y-2.5">
                  <div class="flex items-baseline justify-between gap-3 border-b border-border-subtle pb-2">
                    <span class="text-[19px] font-semibold leading-6 tracking-[-0.015em] text-text-primary">
                      Neon Tide — Hook Idea
                    </span>
                    <span class="rt-numeric text-[11px] text-text-muted">19 / semibold / title</span>
                  </div>
                  <div class="flex items-baseline justify-between gap-3 border-b border-border-subtle pb-2">
                    <span class="text-[13px] leading-5 text-text-secondary">
                      Review the transcription note by note before exporting.
                    </span>
                    <span class="rt-numeric text-[11px] text-text-muted">13 / regular / body</span>
                  </div>
                  <div class="flex items-center justify-between gap-3 border-b border-border-subtle pb-2">
                    <span class="text-[11px] font-semibold uppercase tracking-[0.12em] text-text-muted">
                      Score surface
                    </span>
                    <span class="rt-numeric text-[11px] text-text-muted">11 / semibold / label</span>
                  </div>
                  <div class="flex items-center justify-between gap-3">
                    <span class="rt-numeric text-[22px] font-semibold tracking-[-0.02em] text-text-primary">
                      01:24.8
                      <span class="ml-2 text-[12px] font-normal text-text-muted">90 BPM · 4/4 · 0.5 beat</span>
                    </span>
                    <span class="rt-numeric text-[11px] text-text-muted">tabular transport readout</span>
                  </div>
                </div>
              </div>

              <div class="rounded-[var(--rt-radius-lg)] border border-border-subtle bg-surface-default p-3.5">
                <p class="text-[11px] font-semibold uppercase tracking-[0.16em] text-text-muted">
                  03 / Density & motion
                </p>
                <h3 class="mt-0.5 text-[15px] font-semibold text-text-primary">
                  4px grid, compact controls
                </h3>
                <div class="mt-3 space-y-3">
                  <div class="flex flex-wrap items-end gap-2">
                    <div
                      v-for="step in spacingScale"
                      :key="step.label"
                      class="flex flex-col items-center gap-1"
                    >
                      <span
                        class="rounded-[2px] border border-accent/50 bg-accent/25"
                        :style="{ width: `${step.size}px`, height: `${step.size}px` }"
                        aria-hidden="true"
                      />
                      <span class="rt-numeric text-[11px] text-text-muted">{{ step.label }}px</span>
                    </div>
                  </div>
                  <ul class="space-y-1.5 text-helper text-text-secondary">
                    <li class="flex gap-2">
                      <span class="mt-[6px] h-1 w-1 shrink-0 rounded-full bg-accent" aria-hidden="true" />
                      <span>Controls 28–32px tall; Inspector rows 24–28px; panel padding 12–16px.</span>
                    </li>
                    <li class="flex gap-2">
                      <span class="mt-[6px] h-1 w-1 shrink-0 rounded-full bg-accent" aria-hidden="true" />
                      <span>Radius 4px small controls · 6px inputs/cards · 10px panels &amp; popovers.</span>
                    </li>
                    <li class="flex gap-2">
                      <span class="mt-[6px] h-1 w-1 shrink-0 rounded-full bg-accent" aria-hidden="true" />
                      <span>Motion 120–160ms ease; reduced-motion preference collapses animation.</span>
                    </li>
                  </ul>
                </div>
              </div>
            </section>

            <!-- Components -->
            <section aria-labelledby="sg-components">
              <div class="mb-3">
                <p class="text-[11px] font-semibold uppercase tracking-[0.16em] text-text-muted">
                  04 / Components
                </p>
                <h3 id="sg-components" class="mt-0.5 text-[15px] font-semibold text-text-primary">
                  Core controls &amp; feedback
                </h3>
              </div>

              <div class="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                <!-- Buttons -->
                <div class="rounded-[var(--rt-radius-lg)] border border-border-subtle bg-surface-default p-3.5">
                  <h4 class="text-[11px] font-semibold uppercase tracking-[0.1em] text-text-muted">
                    Buttons &amp; icon buttons
                  </h4>
                  <div class="mt-3 flex flex-wrap items-center gap-2">
                    <Button variant="primary" size="sm">
                      <component :is="primaryButtonIcon" :size="13" :stroke-width="2.2" />
                      Primary
                    </Button>
                    <Button variant="secondary" size="sm">Secondary</Button>
                    <Button variant="ghost" size="sm">Ghost</Button>
                    <Button variant="danger" size="sm">Danger</Button>
                    <Button variant="accent-outline" size="sm">Accent outline</Button>
                    <Button variant="secondary" size="sm" disabled>Disabled</Button>
                  </div>
                  <div class="mt-3 flex flex-wrap items-center gap-2 border-t border-border-subtle pt-3">
                    <IconButton label="Decrease value" variant="secondary" size="sm">
                      <Minus :size="14" />
                    </IconButton>
                    <IconButton label="Increase value" variant="secondary" size="sm">
                      <Plus :size="14" />
                    </IconButton>
                    <IconButton label="Active toggle" variant="secondary" size="sm" :active="true">
                      <Layers :size="14" />
                    </IconButton>
                    <span class="text-[11px] text-text-muted">28–32px targets · 2px icon stroke</span>
                  </div>
                </div>

                <!-- Form controls -->
                <div class="rounded-[var(--rt-radius-lg)] border border-border-subtle bg-surface-default p-3.5">
                  <h4 class="text-[11px] font-semibold uppercase tracking-[0.1em] text-text-muted">
                    Select, number, switch &amp; slider
                  </h4>
                  <div class="mt-3 space-y-3">
                    <div class="flex flex-wrap items-center gap-2">
                      <Select
                        :model-value="demoSelect"
                        :options="[
                          { value: '1/16', label: '1/16 grid · 0.25 beat' },
                          { value: '1/8', label: '1/8 grid · 0.5 beat' },
                        ]"
                        size="sm"
                        aria-label="Demo quantization grid"
                        @update:model-value="demoSelect = $event"
                      />
                      <NumberInput
                        :model-value="demoNumber"
                        :min="40"
                        :max="240"
                        :step="1"
                        controls
                        suffix="BPM"
                        width-class="w-12"
                        aria-label="Demo tempo"
                        @update:model-value="demoNumber = $event"
                      />
                    </div>
                    <div class="flex items-center gap-2">
                      <Switch v-model="demoSwitch" label="Prefer open strings" size="sm" />
                      <span class="text-[11.5px] text-text-secondary">Prefer open strings</span>
                      <span class="rt-numeric ml-auto text-[11px] text-text-muted">
                        {{ demoSwitch ? 'On' : 'Off' }}
                      </span>
                    </div>
                    <div class="space-y-1">
                      <div class="flex items-center justify-between gap-2 text-[11px] text-text-muted">
                        <span>Confidence threshold</span>
                        <span class="rt-numeric text-text-primary">{{ demoSlider }}%</span>
                      </div>
                      <Slider
                        v-model="demoSlider"
                        :min="30"
                        :max="95"
                        :step="5"
                        label="Demo confidence threshold"
                      />
                    </div>
                  </div>
                </div>

                <!-- Tooltip & popover -->
                <div class="rounded-[var(--rt-radius-lg)] border border-border-subtle bg-surface-default p-3.5">
                  <h4 class="text-[11px] font-semibold uppercase tracking-[0.1em] text-text-muted">
                    Tooltip &amp; popover
                  </h4>
                  <p class="mt-1.5 text-[11px] leading-relaxed text-text-muted">
                    Pointer and focus affordances stay subtle; kbd hints use the keycap token.
                  </p>
                  <div class="mt-3 flex flex-wrap items-center gap-2">
                    <Tooltip content="Tooltips never hide required meaning" shortcut="T" side="top">
                      <Button variant="secondary" size="sm">Hover or focus tooltip</Button>
                    </Tooltip>
                    <Tooltip content="Skip to start" shortcut="Home" side="top">
                      <IconButton label="Skip to start demo" variant="secondary" size="sm">
                        <SkipBack :size="14" />
                      </IconButton>
                    </Tooltip>
                  </div>
                  <div class="mt-3 border-t border-border-subtle pt-3">
                    <PopoverRoot v-model:open="popoverOpen">
                      <PopoverTrigger as-child>
                        <Button variant="secondary" size="sm">Open popover</Button>
                      </PopoverTrigger>
                      <PopoverPortal>
                        <PopoverContent
                          side="top"
                          :side-offset="8"
                          class="z-[130] w-[250px] rounded-[var(--rt-radius-md)] border border-border-strong bg-surface-overlay p-3 text-[11.5px] leading-relaxed text-text-secondary shadow-[var(--rt-shadow-overlay)] focus:outline-none"
                        >
                          <p class="font-medium text-text-primary">Transient panel</p>
                          <p class="mt-1">
                            Popovers hold shortcuts, export options, and tuning lists without
                            shifting the layout.
                          </p>
                        </PopoverContent>
                      </PopoverPortal>
                    </PopoverRoot>
                  </div>
                </div>

                <!-- Flags -->
                <div class="rounded-[var(--rt-radius-lg)] border border-border-subtle bg-surface-default p-3.5 md:col-span-2 xl:col-span-3">
                  <div class="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h4 class="text-[11px] font-semibold uppercase tracking-[0.1em] text-text-muted">
                        Presentation flags — color + icon + label
                      </h4>
                      <p class="mt-1 text-[11px] leading-relaxed text-text-muted">
                        Never communicate a flag by color alone. Each badge names the issue and
                        carries a distinct icon; the subtle fill preserves the dark studio surface.
                      </p>
                    </div>
                  </div>
                  <div class="mt-3 grid gap-2.5 md:grid-cols-3">
                    <div
                      v-for="flag in FLAG_TYPES"
                      :key="flag"
                      class="rounded-[var(--rt-radius-md)] border border-border-subtle bg-surface-sunken p-3"
                    >
                      <FlagBadge :type="flag" size="md" />
                      <p class="mt-2 text-[11.5px] leading-relaxed text-text-secondary">
                        {{ FLAG_META[flag].description }}
                      </p>
                      <p class="mt-2 flex flex-wrap gap-1.5 text-[11px] text-text-muted">
                        <span class="rounded-[3px] border border-border-subtle bg-surface-default px-1.5 py-0.5">
                          icon token: {{ FLAG_META[flag].icon }}
                        </span>
                        <span v-if="flag === 'low-confidence'">triangle-alert · confidence below threshold</span>
                        <span v-else-if="flag === 'out-of-range'">octagon-alert · no playable string</span>
                        <span v-else>layers · colliding positions on one string</span>
                      </p>
                    </div>
                  </div>
                </div>

                <!-- Dialogs and states -->
                <div class="rounded-[var(--rt-radius-lg)] border border-border-subtle bg-surface-default p-3.5">
                  <h4 class="text-[11px] font-semibold uppercase tracking-[0.1em] text-text-muted">
                    Destructive confirmation
                  </h4>
                  <p class="mt-1.5 text-[11px] leading-relaxed text-text-muted">
                    Timing quantization and note deletion ask before changing notes, and the
                    confirmation can be undone.
                  </p>
                  <div class="mt-2.5">
                    <Button variant="danger" size="sm" @click="demoConfirmOpen = true">
                      Open ConfirmDialog
                    </Button>
                  </div>
                  <ConfirmDialog
                    :open="demoConfirmOpen"
                    title="Remove this note?"
                    description="E4 at beat 2.5 will be removed from the Transcription. Every destructive edit can be undone."
                    confirm-label="Remove note"
                    tone="danger"
                    @update:open="demoConfirmOpen = $event"
                    @confirm="demoConfirmOpen = false; confirmDemo()"
                    @cancel="demoConfirmOpen = false"
                  />
                </div>

                <div class="rounded-[var(--rt-radius-lg)] border border-border-subtle bg-surface-default p-3.5">
                  <h4 class="text-[11px] font-semibold uppercase tracking-[0.1em] text-text-muted">
                    Custom tuning dialog
                  </h4>
                  <p class="mt-1.5 text-[11px] leading-relaxed text-text-muted">
                    Six open-string pitch inputs, live low→high preview, and a reset-to-current
                    action. Applying in the editor keeps every note and chooses positions again.
                  </p>
                  <div class="mt-2.5">
                    <Button variant="secondary" size="sm" @click="demoCustomOpen = true">
                      Preview CustomTuningDialog
                    </Button>
                  </div>
                  <CustomTuningDialog
                    :open="demoCustomOpen"
                    :initial="demoCustomInitial"
                    @update:open="demoCustomOpen = $event"
                    @apply="applyDemoCustom"
                  />
                </div>

                <div class="rounded-[var(--rt-radius-lg)] border border-border-subtle bg-surface-default p-3.5">
                  <h4 class="text-[11px] font-semibold uppercase tracking-[0.1em] text-text-muted">
                    Feedback &amp; states
                  </h4>
                  <div class="mt-2.5 space-y-2">
                    <div class="flex items-center gap-2 text-[11.5px] text-text-secondary">
                      <LoaderCircle :size="14" class="animate-spin text-accent" aria-hidden="true" />
                      Rendering tablature… (loading uses icon + text, never color alone)
                    </div>
                    <div
                      class="flex items-center gap-2 rounded-[var(--rt-radius-sm)] border border-flag-out-base/45 bg-flag-out-subtle px-2.5 py-2 text-[11px] text-flag-out-text"
                    >
                      <OctagonAlert :size="13" aria-hidden="true" />
                      Error state: source audio could not be read.
                    </div>
                    <div
                      class="flex items-center gap-2 rounded-[var(--rt-radius-sm)] border border-border-subtle bg-surface-sunken px-2.5 py-2 text-[11px] text-text-muted"
                    >
                      <CircleAlert :size="13" aria-hidden="true" />
                      Empty state: no projects yet — upload or use the sample take in New transcription.
                    </div>
                    <div
                      v-if="toastDemo !== 'idle'"
                      class="flex items-start gap-2.5 rounded-[var(--rt-radius-md)] border border-border-default bg-surface-overlay p-2.5 shadow-[var(--rt-shadow-overlay)]"
                      role="status"
                    >
                      <CheckCircle2 :size="15" class="mt-0.5 shrink-0 text-accent" aria-hidden="true" />
                      <div class="min-w-0 flex-1">
                        <p class="text-[12.5px] font-medium text-text-primary">
                          {{ toastDemo === 'shown' ? 'Example undo' : 'Undone' }}
                        </p>
                        <p class="mt-0.5 text-helper text-text-secondary">
                          {{
                            toastDemo === 'shown'
                              ? 'The edit can be undone from this action. Real toasts sit bottom-right and stay inside this dialog preview.'
                              : 'The note returned to its previous state.'
                          }}
                        </p>
                        <button
                          v-if="toastDemo === 'shown'"
                          type="button"
                          class="mt-2 inline-flex h-7 items-center rounded-[var(--rt-radius-sm)] border border-border-default bg-surface-raised px-2.5 text-[11px] font-semibold text-accent hover:text-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                          @click="toastDemo = 'undone'"
                        >
                          Undo
                        </button>
                      </div>
                      <button
                        type="button"
                        class="-mr-1 -mt-1 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[var(--rt-radius-sm)] text-text-muted hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                        aria-label="Dismiss toast example"
                        @click="toastDemo = 'idle'"
                      >
                        <X :size="13" aria-hidden="true" />
                      </button>
                    </div>
                    <button
                      type="button"
                      class="inline-flex h-7 items-center gap-1.5 rounded-[var(--rt-radius-sm)] border border-border-default bg-surface-raised px-2.5 text-[11px] font-medium text-text-secondary transition-colors hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                      @click="toastDemo = 'shown'"
                    >
                      <CheckCircle2 :size="13" aria-hidden="true" />
                      Trigger toast
                    </button>
                  </div>
                </div>
              </div>
            </section>

            <!-- Mock scenario shortcuts -->
            <section
              class="rounded-[var(--rt-radius-lg)] border border-border-subtle bg-surface-default p-3.5"
              aria-labelledby="sg-scenarios"
            >
              <div class="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <p class="text-[11px] font-semibold uppercase tracking-[0.16em] text-text-muted">
                    05 / Prototype scenarios
                  </p>
                  <h3 id="sg-scenarios" class="mt-0.5 text-[15px] font-semibold text-text-primary">
                    Jump directly into an editor mock state
                  </h3>
                </div>
                <p class="text-[11px] text-text-muted">
                  Scenarios are mock datasets; they never touch real audio.
                </p>
              </div>
              <div class="mt-3 flex flex-wrap gap-2">
                <button
                  v-for="(meta, scenario) in SCENARIO_META"
                  :key="scenario"
                  type="button"
                  class="flex min-w-[190px] flex-1 flex-col rounded-[var(--rt-radius-md)] border border-border-subtle bg-surface-sunken px-3 py-2 text-left transition-colors hover:border-border-strong hover:bg-surface-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                  @click="setScenarioDemo(scenario as ScenarioId)"
                >
                  <span class="text-[12px] font-medium text-text-primary">{{ meta.label }}</span>
                  <span class="mt-0.5 text-[11px] leading-snug text-text-muted">
                    {{ meta.description }}
                  </span>
                </button>
              </div>
              <p class="mt-2.5 text-[11px] leading-relaxed text-text-muted">
                In the editor, the floating Prototype bar switches scenarios and moves the playhead
                to any flagged note. You can collapse or hide the bar when it is in the way. In the
                Library, it switches library and upload states.
              </p>
            </section>
          </div>
        </div>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>

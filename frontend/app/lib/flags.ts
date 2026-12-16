import type { Component } from 'vue'
import { Layers, OctagonAlert, TriangleAlert } from 'lucide-vue-next'
import type { FlagType } from '~/types/project'

/** One icon vocabulary for flag badges, waveform markers and score markers. */
export const FLAG_ICONS: Record<FlagType, Component> = {
  'low-confidence': TriangleAlert,
  'out-of-range': OctagonAlert,
  'string-overlap': Layers,
}

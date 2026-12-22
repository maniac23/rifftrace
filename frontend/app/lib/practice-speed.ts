export const PLAYBACK_SPEED_OPTIONS = [
  { value: 0.5, label: '50%' },
  { value: 0.65, label: '65%' },
  { value: 0.8, label: '80%' },
  { value: 1, label: '100%' },
] as const

export type PlaybackSpeed = (typeof PLAYBACK_SPEED_OPTIONS)[number]['value']

export const DEFAULT_PLAYBACK_SPEED: PlaybackSpeed = 1

const PERCENT_SCALE = 100

function findPlaybackSpeedOption(value: number) {
  return PLAYBACK_SPEED_OPTIONS.find((candidate) => candidate.value === value)
}

export function normalizePlaybackSpeed(value: number): PlaybackSpeed {
  const option = findPlaybackSpeedOption(value)
  if (!option) {
    throw new RangeError(`Unsupported playback speed: ${value}`)
  }
  return option.value
}

export function formatPlaybackSpeed(value: number): string {
  const option = findPlaybackSpeedOption(value)
  if (option) return option.label
  return `${Math.round(value * PERCENT_SCALE)}%`
}

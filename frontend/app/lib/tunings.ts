export const BUILTIN_TUNINGS = [
  { id: 'standard', name: 'Standard E' },
  { id: 'drop-d', name: 'Drop D' },
  { id: 'half-step-down', name: 'Half-step down' },
  { id: 'dadgad', name: 'DADGAD' },
  { id: 'open-g', name: 'Open G' },
] as const satisfies readonly { id: string; name: string }[]

export type BuiltinTuningId = (typeof BUILTIN_TUNINGS)[number]['id']

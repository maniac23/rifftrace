export const EXPORT_FORMATS = ['musicxml', 'ascii', 'mid', 'json'] as const

export type ProjectExportFormat = (typeof EXPORT_FORMATS)[number]

export interface ProjectExportOption {
  format: ProjectExportFormat
  label: string
  extension: string
  mediaType: string
  description: string
}

export type ProjectExportGroupId = 'score' | 'data'

export interface ProjectExportGroup {
  id: ProjectExportGroupId
  label: string
  hasNotationOmissionWarning: boolean
  options: readonly ProjectExportOption[]
}

export const EXPORT_OPTIONS: readonly ProjectExportOption[] = [
  {
    format: 'musicxml',
    label: 'MusicXML',
    extension: '.musicxml',
    mediaType: 'application/vnd.recordare.musicxml+xml',
    description:
      'MusicXML 4.0 tablature with tuning, measures, and all notes including unpositioned pitches.',
  },
  {
    format: 'ascii',
    label: 'ASCII tablature',
    extension: '.txt',
    mediaType: 'text/plain',
    description: 'Deterministic six-line tablature with an unpositioned-notes footer.',
  },
  {
    format: 'mid',
    label: 'MIDI',
    extension: '.mid',
    mediaType: 'audio/midi',
    description: 'Standard MIDI file with tempo, meter, and every note.',
  },
  {
    format: 'json',
    label: 'Project JSON',
    extension: '.json',
    mediaType: 'application/json',
    description: 'Canonical project document with exact timing and metadata.',
  },
]

export const EXPORT_GROUPS: readonly ProjectExportGroup[] = [
  {
    id: 'score',
    label: 'Score & tablature',
    hasNotationOmissionWarning: true,
    options: EXPORT_OPTIONS.filter((option) =>
      option.format === 'musicxml' || option.format === 'ascii',
    ),
  },
  {
    id: 'data',
    label: 'Data & interchange',
    hasNotationOmissionWarning: false,
    options: EXPORT_OPTIONS.filter((option) =>
      option.format === 'mid' || option.format === 'json',
    ),
  },
]

export function exportOption(format: ProjectExportFormat): ProjectExportOption {
  const option = EXPORT_OPTIONS.find((candidate) => candidate.format === format)
  if (!option) throw new Error(`Unknown export format: ${format}`)
  return option
}

export function fallbackExportFilename(format: ProjectExportFormat): string {
  return `project${exportOption(format).extension}`
}

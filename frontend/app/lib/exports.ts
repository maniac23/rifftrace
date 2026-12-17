export const EXPORT_FORMATS = ['mid', 'json'] as const

export type ProjectExportFormat = (typeof EXPORT_FORMATS)[number]

export interface ProjectExportOption {
  format: ProjectExportFormat
  label: string
  extension: string
  mediaType: string
  description: string
}

export const EXPORT_GROUP_LABEL = 'Data & interchange'

export const EXPORT_OPTIONS: readonly ProjectExportOption[] = [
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

export function exportOption(format: ProjectExportFormat): ProjectExportOption {
  const option = EXPORT_OPTIONS.find((candidate) => candidate.format === format)
  if (!option) throw new Error(`Unknown export format: ${format}`)
  return option
}

export function fallbackExportFilename(format: ProjectExportFormat): string {
  return `project.${format}`
}

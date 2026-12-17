export const SERVER_EXPORT_FORMATS = ['musicxml', 'ascii', 'mid', 'json'] as const

export type ServerExportFormat = (typeof SERVER_EXPORT_FORMATS)[number]

export const CLIENT_EXPORT_FORMATS = ['pdf', 'gp7'] as const

export type ClientExportFormat = (typeof CLIENT_EXPORT_FORMATS)[number]

export const EXPORT_FORMATS = [
  'musicxml',
  'ascii',
  'pdf',
  'gp7',
  'mid',
  'json',
] as const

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
    format: 'pdf',
    label: 'Print / Save as PDF',
    extension: '.pdf',
    mediaType: 'application/pdf',
    description:
      'Print-optimized tablature score for the browser print dialog or saving as PDF. Unpositioned notes are omitted.',
  },
  {
    format: 'gp7',
    label: 'Guitar Pro 7',
    extension: '.gp',
    mediaType: 'application/octet-stream',
    description:
      'Guitar Pro 7 file with tuning, measures, tempo, time signature, ties, and locked positions. Unpositioned notes are omitted.',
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
      ['musicxml', 'ascii', 'pdf', 'gp7'].includes(option.format),
    ),
  },
  {
    id: 'data',
    label: 'Data & interchange',
    hasNotationOmissionWarning: false,
    options: EXPORT_OPTIONS.filter((option) =>
      ['mid', 'json'].includes(option.format),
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

const FALLBACK_FILENAME_STEM = 'project'
const MAX_FILENAME_STEM_LENGTH = 80
const UNSAFE_FILENAME_CHARACTERS = /[<>:"/\\|?*]/g
const COLLAPSIBLE_WHITESPACE = /\s+/g
const EDGE_PUNCTUATION = /^[ .]+|[ .]+$/g
const WINDOWS_RESERVED_NAME = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i

function stripControlCharacters(value: string): string {
  let result = ''
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0
    result += code <= 0x1f || code === 0x7f ? ' ' : character
  }
  return result
}

function toAsciiTitle(value: string): string {
  let result = ''
  for (const character of value.normalize('NFKD')) {
    const code = character.codePointAt(0) ?? 0
    if (code <= 0x7f) result += character
  }
  return result
}

function trimFilenameStem(value: string): string {
  return value.replace(EDGE_PUNCTUATION, '')
}

export function exportFilename(title: string, format: ProjectExportFormat): string {
  let stem = stripControlCharacters(toAsciiTitle(title))
    .replace(UNSAFE_FILENAME_CHARACTERS, ' ')
    .replace(COLLAPSIBLE_WHITESPACE, ' ')
  stem = trimFilenameStem(stem).slice(0, MAX_FILENAME_STEM_LENGTH)
  stem = trimFilenameStem(stem)
  if (!stem) stem = FALLBACK_FILENAME_STEM

  const reservedBase = stem.split('.')[0] ?? ''
  if (WINDOWS_RESERVED_NAME.test(reservedBase)) stem = `_${stem}`

  return `${stem}${exportOption(format).extension}`
}

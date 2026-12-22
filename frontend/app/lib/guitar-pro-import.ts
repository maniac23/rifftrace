import { ApiRequestError } from '~/lib/api'
import { ERROR_CODES, HTTP_STATUS } from '~/lib/constants'
import type {
  PracticeImportLoss,
  PracticeImportWarning,
  PracticeGuitarProDraft,
  PracticeNoteNotation,
  PracticePosition,
} from '~/lib/practice-schemas'
import { tuningSchema } from '~/lib/schemas'

export type GuitarProSourceFormat = 'gp3' | 'gp4' | 'gp5' | 'gp6' | 'gp7' | 'gp8'
export type GuitarProEncoding = 'windows-1252' | 'utf-8' | 'iso-8859-1' | 'shift_jis'
export const PRACTICE_GP_EXTENSIONS = new Set(['gp', 'gp3', 'gp4', 'gp5', 'gpx'])
export const PRACTICE_TAB_ACCEPT = '.mid,.midi,.gp,.gp3,.gp4,.gp5,.gpx'
export const PRACTICE_MAX_TAB_BYTES = 5 * 1024 * 1024
export const GP_LEGACY_ENCODINGS: readonly GuitarProEncoding[] = [
  'windows-1252',
  'utf-8',
  'iso-8859-1',
  'shift_jis',
]
export const GP_PARSER_NAME = 'alphatab'
export const GP_PARSER_VERSION = '1.9.0'
const GP_TICKS_PER_QUARTER = 960
const STRING_NUMBER_SUM = 7
const MAX_FRET = 24
const BPM_DECIMAL_SCALE = 1_000
const LEADING_BYTE_HEADER = 'FICHIER GUITAR PRO v'
const ZIP_LOCAL_HEADER = 0x04034b50
const ZIP_METHOD_STORED = 0
const ZIP_METHOD_DEFLATE = 8
const ZIP_ENTRY_NAME = 'Content/score.gpif'
const GP_LEGACY_BY_MAJOR: Readonly<Record<string, GuitarProSourceFormat>> = {
  '3': 'gp3',
  '4': 'gp4',
  '5': 'gp5',
}
const DYNAMIC_VELOCITIES: readonly number[] = [
  16, 32, 48, 64, 80, 96, 112, 127, 8, 4, 1, 120, 123, 126, 112, 96, 88, 80, 112, 108,
  112, 120, 104, 64, 80, 112,
]
const DEFAULT_DYNAMIC_VELOCITY = 80
const TEMPO_AUTOMATION_TYPE = 0
const NONE_ENUM_NAME = 'none'
const TEMPO_KEYS: readonly string[] = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']

export interface ParsedGuitarPro {
  draft: PracticeGuitarProDraft
  encoding: GuitarProEncoding
  sourceFormat: GuitarProSourceFormat
  sourceSha256: string
}

export interface GuitarProParseOptions {
  encoding?: GuitarProEncoding
  maxTabBytes?: number
}

interface RationalParts {
  numerator: number
  denominator: number
}

function gcd(left: number, right: number): number {
  let a = Math.abs(left)
  let b = Math.abs(right)
  while (b !== 0) {
    const remainder = a % b
    a = b
    b = remainder
  }
  return a === 0 ? 1 : a
}

function rational(numerator: number, denominator: number): RationalParts {
  if (denominator === 0) return { numerator, denominator: 1 }
  const sign = denominator < 0 ? -1 : 1
  const numeratorScaled = Math.round(numerator) * sign
  const denominatorScaled = Math.round(Math.abs(denominator))
  const divisor = gcd(numeratorScaled, denominatorScaled)
  return {
    numerator: numeratorScaled / divisor,
    denominator: denominatorScaled / divisor,
  }
}

function ticksToRational(ticks: number): RationalParts {
  return rational(Math.round(ticks), GP_TICKS_PER_QUARTER)
}

function decimalToRational(value: number): RationalParts {
  if (!Number.isFinite(value)) return { numerator: 0, denominator: 1 }
  return rational(Math.round(value * BPM_DECIMAL_SCALE), BPM_DECIMAL_SCALE)
}

function compareRational(left: RationalParts, right: RationalParts): number {
  return left.numerator * right.denominator - right.numerator * left.denominator
}

function addRational(left: RationalParts, right: RationalParts): RationalParts {
  return rational(
    left.numerator * right.denominator + right.numerator * left.denominator,
    left.denominator * right.denominator,
  )
}

function hexDigest(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as unknown as BufferSource)
  return hexDigest(digest)
}

function asciiSearch(bytes: Uint8Array, needle: string): number {
  const pattern = Array.from(needle).map((char) => char.charCodeAt(0))
  for (let index = 0; index <= bytes.length - pattern.length; index += 1) {
    let isMatched = true
    for (let offset = 0; offset < pattern.length; offset += 1) {
      if (bytes[index + offset] !== pattern[offset]) {
        isMatched = false
        break
      }
    }
    if (isMatched) return index
  }
  return -1
}

function decodeAscii(bytes: Uint8Array, start: number, length: number): string {
  return String.fromCharCode(...bytes.slice(start, start + length))
}

function detectLegacyFormat(bytes: Uint8Array): GuitarProSourceFormat | null {
  const position = asciiSearch(bytes, LEADING_BYTE_HEADER)
  if (position < 0) return null
  const versionStart = position + LEADING_BYTE_HEADER.length
  const versionText = decodeAscii(bytes, versionStart, 8)
  const match = /^(\d+)\./.exec(versionText)
  if (!match) return null
  const major = match[1]
  return major ? (GP_LEGACY_BY_MAJOR[major] ?? null) : null
}

function supportDecompression(): boolean {
  return typeof DecompressionStream !== 'undefined'
}

async function inflateRaw(compressed: Uint8Array, maxBytes: number): Promise<Uint8Array | null> {
  if (!supportDecompression()) return null
  try {
    const stream = new DecompressionStream('deflate-raw')
    const writer = stream.writable.getWriter()
    const reader = stream.readable.getReader()
    const writePromise = writer
      .write(compressed as unknown as BufferSource)
      .then(() => writer.close())
    const chunks: Uint8Array[] = []
    let total = 0
    for (;;) {
      const result = await reader.read()
      if (result.done) break
      if (result.value instanceof Uint8Array) {
        total += result.value.length
        if (total > maxBytes) {
          await reader.cancel()
          throw new ApiRequestError(
            HTTP_STATUS.PAYLOAD_TOO_LARGE,
            ERROR_CODES.REQUEST_TOO_LARGE,
            'Guitar Pro metadata exceeds the configured decoding buffer cap.',
          )
        }
        chunks.push(result.value)
      }
    }
    await writePromise
    const combined = new Uint8Array(total)
    let offset = 0
    for (const chunk of chunks) {
      combined.set(chunk, offset)
      offset += chunk.length
    }
    return combined
  } catch (caught) {
    if (caught instanceof ApiRequestError) throw caught
    return null
  }
}

async function readGpifXml(bytes: Uint8Array, maxBytes: number): Promise<string | null> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  for (let offset = 0; offset + 30 <= bytes.length; offset += 1) {
    if (view.getUint32(offset, true) !== ZIP_LOCAL_HEADER) continue
    const method = view.getUint16(offset + 8, true)
    const compressedSize = view.getUint32(offset + 18, true)
    const uncompressedSize = view.getUint32(offset + 22, true)
    const nameLength = view.getUint16(offset + 26, true)
    const extraLength = view.getUint16(offset + 28, true)
    const nameStart = offset + 30
    if (nameStart + nameLength > bytes.length) continue
    const name = decodeAscii(bytes, nameStart, nameLength)
    if (name !== ZIP_ENTRY_NAME) continue
    if (uncompressedSize > maxBytes) {
      throw new ApiRequestError(
        HTTP_STATUS.PAYLOAD_TOO_LARGE,
        ERROR_CODES.REQUEST_TOO_LARGE,
        'Guitar Pro metadata exceeds the configured decoding buffer cap.',
      )
    }
    const dataStart = nameStart + nameLength + extraLength
    const dataEnd = dataStart + compressedSize
    if (dataEnd > bytes.length) {
      if (uncompressedSize === 0) continue
      return null
    }
    const chunk = bytes.slice(dataStart, dataEnd)
    if (method === ZIP_METHOD_STORED) return new TextDecoder('utf-8').decode(chunk)
    if (method === ZIP_METHOD_DEFLATE) {
      const inflated = await inflateRaw(chunk, maxBytes)
      return inflated ? new TextDecoder('utf-8').decode(inflated) : null
    }
  }
  return null
}

function detectModernFormat(
  xml: string | null,
  filename: string,
): GuitarProSourceFormat {
  if (xml) {
    const versionMatch = /<GPVersion>([^<]*)<\/GPVersion>/i.exec(xml)
    const encodingMatch = /<EncodingDescription>([^<]*)<\/EncodingDescription>/i.exec(xml)
    const version = versionMatch?.[1]?.trim() ?? ''
    const encodingDescription = encodingMatch?.[1]?.trim() ?? ''
    if (version === '6' || encodingDescription.toUpperCase() === 'GP6') return 'gp6'
    if (version.startsWith('8') || encodingDescription.toUpperCase().includes('GP8')) {
      return 'gp8'
    }
    if (version.startsWith('7')) return 'gp7'
  }
  const lower = filename.toLowerCase()
  return lower.endsWith('.gpx') ? 'gp6' : 'gp7'
}

export function isGuitarProFilename(filename: string): boolean {
  const dot = filename.lastIndexOf('.')
  if (dot < 0) return false
  return PRACTICE_GP_EXTENSIONS.has(filename.slice(dot + 1).toLowerCase())
}

export function validateGuitarProFile(file: File): ApiRequestError | null {
  if (!isGuitarProFilename(file.name) || file.size === 0) {
    return new ApiRequestError(
      HTTP_STATUS.BAD_REQUEST,
      ERROR_CODES.IMPORT_PARSE_ERROR,
      'Guitar Pro import accepts GP3–GP8 files (.gp3, .gp4, .gp5, .gpx, .gp).',
    )
  }
  if (file.size > PRACTICE_MAX_TAB_BYTES) {
    return new ApiRequestError(
      HTTP_STATUS.PAYLOAD_TOO_LARGE,
      ERROR_CODES.REQUEST_TOO_LARGE,
      `Tab files must be ${PRACTICE_MAX_TAB_BYTES / (1024 * 1024)} MB or smaller.`,
    )
  }
  return null
}

function enumName(enumObject: Record<string, unknown> | undefined, value: number): string | null {
  if (!enumObject) return null
  const name = enumObject[value]
  if (typeof name !== 'string') return null
  const normalized = name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()
  return normalized === NONE_ENUM_NAME ? null : normalized
}

function noteTieRole(note: {
  isTieOrigin?: boolean
  isTieDestination?: boolean
}): PracticeNoteNotation['tieRole'] {
  const isOrigin = Boolean(note.isTieOrigin)
  const isDestination = Boolean(note.isTieDestination)
  if (isOrigin && isDestination) return 'middle'
  if (isOrigin) return 'origin'
  if (isDestination) return 'destination'
  return 'none'
}

function noteHammerPull(note: {
  isHammerPullOrigin?: boolean
  isHammerPullDestination?: boolean
}): PracticeNoteNotation['hammerPull'] {
  const isOrigin = Boolean(note.isHammerPullOrigin)
  const isDestination = Boolean(note.isHammerPullDestination)
  if (isOrigin && isDestination) return 'both'
  if (isOrigin) return 'origin'
  if (isDestination) return 'destination'
  return 'none'
}

function dynamicVelocity(value: number): number {
  return DYNAMIC_VELOCITIES[value] ?? DEFAULT_DYNAMIC_VELOCITY
}

function pitchName(openPitch: number): string {
  const tone = openPitch % 12
  const octave = Math.floor(openPitch / 12) - 1
  return `${TEMPO_KEYS[tone]}${octave}`
}

function safeSlug(value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return slug.slice(0, 30) || 'track'
}

function buildTuning(
  trackIndex: number,
  tuningPitches: readonly number[],
  tuningName: string,
): { id: string; name: string; strings: Array<{ string: number; openPitch: number }> } {
  const name = tuningName.trim() || 'Custom tuning'
  const strings = [6, 5, 4, 3, 2, 1].map((string) => ({
    string,
    openPitch: tuningPitches[string - 1] ?? 0,
  }))
  const displayName = strings
    .map((entry) => pitchName(entry.openPitch))
    .join(' ')
  const parsed = tuningSchema.parse({
    id: `gp-t${trackIndex}-${safeSlug(name)}`.slice(0, 80),
    name: `${name} (${displayName})`.slice(0, 80),
    strings,
  })
  return parsed
}

type AlphaTabModule = typeof import('@coderline/alphatab')
type AlphaTabScore = import('@coderline/alphatab').model.Score
type AlphaTabMasterBar = import('@coderline/alphatab').model.MasterBar
type AlphaTabTrack = import('@coderline/alphatab').model.Track
type AlphaTabNote = import('@coderline/alphatab').model.Note

function makeNoteNotation(
  alphaTab: AlphaTabModule,
  note: AlphaTabNote,
  beat: import('@coderline/alphatab').model.Beat,
): PracticeNoteNotation {
  const model = alphaTab.model
  const durationName = enumName(model.Duration as unknown as Record<string, unknown>, beat.duration)
  const dynamicsName = enumName(
    model.DynamicValue as unknown as Record<string, unknown>,
    note.dynamics ?? beat.dynamics,
  )
  const tuplet = beat.hasTuplet
    ? { numerator: beat.tupletNumerator, denominator: beat.tupletDenominator }
    : null
  const bendType = enumName(
    model.BendType as unknown as Record<string, unknown>,
    note.bendType,
  )
  const bendPoints = (note.bendPoints ?? []).map((point) => ({
    offset: point.offset,
    value: point.value,
  }))
  const slideInType = enumName(
    model.SlideInType as unknown as Record<string, unknown>,
    note.slideInType,
  )
  const slideOutType = enumName(
    model.SlideOutType as unknown as Record<string, unknown>,
    note.slideOutType,
  )
  const harmonicType = enumName(
    model.HarmonicType as unknown as Record<string, unknown>,
    note.harmonicType,
  )
  const noteVibrato = note.vibrato ?? model.VibratoType.None
  const vibrato = enumName(
    model.VibratoType as unknown as Record<string, unknown>,
    noteVibrato !== model.VibratoType.None ? noteVibrato : beat.vibrato,
  )
  return {
    duration: durationName,
    dynamics: dynamicsName,
    tieRole: noteTieRole(note),
    tuplet,
    palmMute: Boolean(note.isPalmMute || beat.isPalmMute),
    letRing: Boolean(note.isLetRing || beat.isLetRing),
    hammerPull: noteHammerPull(note),
    bendType,
    bendPoints,
    slideInType,
    slideOutType,
    harmonicType,
    harmonicValue: harmonicType ? note.harmonicValue : null,
    vibrato,
    isStaccato: Boolean(note.isStaccato),
    isDead: Boolean(note.isDead),
    isGhost: Boolean(note.isGhost),
    isAccentuated: note.accentuated !== model.AccentuationType.None,
  }
}

interface DraftBuildResult {
  draft: PracticeGuitarProDraft
  sourceFormat: GuitarProSourceFormat
}

interface TempoEvent {
  offsetTicks: number
  bpm: RationalParts
}

function collectMeasureTempos(masterBar: AlphaTabMasterBar, durationTicks: number): TempoEvent[] {
  const events: TempoEvent[] = []
  for (const automation of masterBar.tempoAutomations) {
    if (automation.type !== TEMPO_AUTOMATION_TYPE) continue
    const ratio = Math.min(Math.max(automation.ratioPosition, 0), 1)
    events.push({
      offsetTicks: Math.round(ratio * durationTicks),
      bpm: decimalToRational(automation.value),
    })
  }
  events.sort((left, right) => left.offsetTicks - right.offsetTicks)
  return events
}

function extractTrack(
  alphaTab: AlphaTabModule,
  track: AlphaTabTrack,
  trackIndex: number,
  masterBars: readonly AlphaTabMasterBar[],
  losses: PracticeImportLoss[],
  outOfRange: { count: number; ids: string[] },
): {
  id: string
  name: string
  sourceChannel: number | null
  tuning: ReturnType<typeof buildTuning>
  notes: PracticeGuitarProDraft['tracks'][number]['notes']
} | null {
  const staff = track.staves[0]
  if (!staff || !staff.isStringed || staff.tuning.length !== 6) return null
  const trackId = `track-${trackIndex + 1}`
  const tuning = buildTuning(trackIndex + 1, staff.tuning, staff.stringTuning?.name ?? '')
  const notes: PracticeGuitarProDraft['tracks'][number]['notes'] = []
  const noteIdsForLoss: string[] = []

  masterBars.forEach((masterBar, barIndex) => {
    const bar = staff.bars[barIndex]
    if (!bar) return
    const barStartTicks = masterBar.start
    for (const voice of bar.voices) {
      for (const beat of voice.beats) {
        if (beat.isRest || beat.notes.length === 0) continue
        if (beat.playbackDuration <= 0) {
          noteIdsForLoss.push(`${trackId}-bar${barIndex}-beat${beat.index}`)
          continue
        }
        if (beat.whammyBarPoints && beat.whammyBarPoints.length > 0) {
          losses.push({
            code: 'whammy-bar',
            message: 'Beat-level whammy bar curves are approximated and not persisted.',
            count: 1,
            noteIds: [],
          })
        }
        const startBeat = ticksToRational(barStartTicks + beat.playbackStart)
        const durationBeats = ticksToRational(beat.playbackDuration)
        for (const note of beat.notes) {
          const projectString = STRING_NUMBER_SUM - note.string
          const noteId = `${trackId}-bar${barIndex}-v${voice.index}-b${beat.index}-n${note.index}`
          if (
            projectString < 1 ||
            projectString > 6 ||
            note.fret < 0 ||
            note.fret > MAX_FRET
          ) {
            outOfRange.count += 1
            outOfRange.ids.push(noteId)
            continue
          }
          const position: PracticePosition = { string: projectString, fret: note.fret }
          notes.push({
            id: noteId,
            position,
            startBeat,
            durationBeats,
            velocity: dynamicVelocity(note.dynamics ?? beat.dynamics),
            notation: makeNoteNotation(alphaTab, note, beat),
          })
        }
      }
    }
  })

  if (noteIdsForLoss.length > 0) {
    losses.push({
      code: 'zero-duration-beat',
      message: 'Grace or zero-duration beats are approximated and skipped.',
      count: noteIdsForLoss.length,
      noteIds: noteIdsForLoss,
    })
  }
  return {
    id: trackId,
    name: track.name.trim() || `Track ${trackIndex + 1}`,
    sourceChannel: null,
    tuning,
    notes,
  }
}

function buildDraftFromScore(
  alphaTab: AlphaTabModule,
  score: AlphaTabScore,
  sourceFormat: GuitarProSourceFormat,
  encoding: GuitarProEncoding,
): DraftBuildResult {
  const masterBars = score.masterBars
  const warnings: PracticeImportWarning[] = []
  const losses: PracticeImportLoss[] = []
  const measures: PracticeGuitarProDraft['measures'] = []
  const writtenTempoMap: Array<{ beat: RationalParts; bpm: RationalParts }> = []
  let sourceTicks = 0

  masterBars.forEach((masterBar, index) => {
    const durationTicks = masterBar.calculateDuration(true)
    const fullDurationTicks = masterBar.calculateDuration(false)
    const startBeat = ticksToRational(sourceTicks)
    const durationBeats = ticksToRational(durationTicks)
    const numerator = masterBar.timeSignatureNumerator
    const denominator = masterBar.timeSignatureDenominator
    if (![2, 4, 8, 16].includes(denominator)) {
      throw new ApiRequestError(
        HTTP_STATUS.BAD_REQUEST,
        ERROR_CODES.IMPORT_PARSE_ERROR,
        `Unsupported time signature denominator ${denominator} in measure ${index + 1}.`,
      )
    }
    if (numerator < 1 || numerator > 16) {
      throw new ApiRequestError(
        HTTP_STATUS.BAD_REQUEST,
        ERROR_CODES.IMPORT_PARSE_ERROR,
        `Unsupported time signature numerator ${numerator} in measure ${index + 1}.`,
      )
    }
    let events = collectMeasureTempos(masterBar, fullDurationTicks)
    if (index === 0 && !events.some((event) => event.offsetTicks === 0)) {
      events = [{ offsetTicks: 0, bpm: decimalToRational(score.tempo) }, ...events]
    }
    const tempoChanges = events.map((event) => {
      const beat = addRational(
        { numerator: sourceTicks, denominator: GP_TICKS_PER_QUARTER },
        ticksToRational(event.offsetTicks),
      )
      writtenTempoMap.push({ beat, bpm: event.bpm })
      return {
        beatOffset: ticksToRational(event.offsetTicks),
        bpm: event.bpm,
      }
    })
    measures.push({
      index,
      startBeat,
      durationBeats,
      timeSignature: {
        numerator,
        denominator: denominator as 2 | 4 | 8 | 16,
      },
      isAnacrusis: Boolean(masterBar.isAnacrusis),
      isRepeatStart: Boolean(masterBar.isRepeatStart),
      isRepeatEnd: Boolean(masterBar.isRepeatEnd),
      repeatCount: Math.max(1, masterBar.repeatCount),
      alternateEndings: masterBar.alternateEndings,
      tempoChanges,
    })
    sourceTicks += durationTicks
  })

  if (writtenTempoMap.length === 0) {
    writtenTempoMap.push({ beat: rational(0, 1), bpm: decimalToRational(score.tempo) })
  }
  writtenTempoMap.sort((left, right) => compareRational(left.beat, right.beat))
  const dedupedTempoMap: typeof writtenTempoMap = []
  for (const entry of writtenTempoMap) {
    const last = dedupedTempoMap[dedupedTempoMap.length - 1]
    if (last && compareRational(last.beat, entry.beat) === 0) {
      dedupedTempoMap[dedupedTempoMap.length - 1] = entry
    } else {
      dedupedTempoMap.push(entry)
    }
  }

  const tracks: PracticeGuitarProDraft['tracks'] = []
  const outOfRange = { count: 0, ids: [] as string[] }
  score.tracks.forEach((track, trackIndex) => {
    const trackId = `track-${trackIndex + 1}`
    const staff = track.staves[0]
    const isSupported =
      !track.isPercussion &&
      Boolean(staff) &&
      Boolean(staff?.isStringed) &&
      staff?.tuning.length === 6
    if (!isSupported) {
      const reason = track.isPercussion
        ? 'percussion tracks are not supported'
        : !staff?.isStringed
          ? 'non-guitar tracks are not supported'
          : `unsupported string count (${staff?.tuning.length ?? 0}; only six-string guitars are supported)`
      warnings.push({
        code: 'track-skipped',
        message: `Skipped track "${track.name || trackId}": ${reason}.`,
        count: 1,
        trackId,
        noteIds: [],
      })
      return
    }
    if (track.staves.length > 1) {
      warnings.push({
        code: 'track-staves-skipped',
        message: `Skipped ${track.staves.length - 1} additional stave(s) on track "${track.name || trackId}"; only the first six-string stave is imported.`,
        count: track.staves.length - 1,
        trackId,
        noteIds: [],
      })
    }
    const extracted = extractTrack(alphaTab, track, trackIndex, masterBars, losses, outOfRange)
    if (extracted) tracks.push(extracted)
  })

  if (outOfRange.count > 0) {
    losses.push({
      code: 'position-out-of-range',
      message: 'Notes outside project string 1-6 or fret 0-24 were skipped.',
      count: outOfRange.count,
      noteIds: outOfRange.ids,
    })
  }
  if (tracks.length === 0) {
    throw new ApiRequestError(
      HTTP_STATUS.BAD_REQUEST,
      ERROR_CODES.IMPORT_PARSE_ERROR,
      'No supported six-string guitar tracks were found in the Guitar Pro file.',
    )
  }

  const mergedLosses = new Map<string, PracticeImportLoss>()
  for (const loss of losses) {
    const existing = mergedLosses.get(loss.code)
    if (!existing) {
      mergedLosses.set(loss.code, { ...loss, noteIds: [...loss.noteIds] })
    } else {
      existing.count += loss.count
      existing.noteIds.push(...loss.noteIds)
    }
  }

  const draft: PracticeGuitarProDraft = {
    schemaVersion: 1,
    sourceFormat,
    parser: GP_PARSER_NAME,
    parserVersion: GP_PARSER_VERSION,
    title: score.title.trim() || 'Untitled Guitar Pro tab',
    encoding,
    writtenTempoMap: dedupedTempoMap,
    measures,
    tracks,
    suggestedActiveTrackId: tracks[0]?.id ?? null,
    warnings,
    losses: Array.from(mergedLosses.values()),
  }
  return { draft, sourceFormat }
}

export async function parseGuitarProFile(
  file: File,
  options: GuitarProParseOptions = {},
): Promise<ParsedGuitarPro> {
  const maxTabBytes = options.maxTabBytes ?? PRACTICE_MAX_TAB_BYTES
  if (file.size > maxTabBytes) {
    throw new ApiRequestError(
      HTTP_STATUS.PAYLOAD_TOO_LARGE,
      ERROR_CODES.REQUEST_TOO_LARGE,
      `Tab files must be ${Math.round(maxTabBytes / (1024 * 1024))} MB or smaller.`,
    )
  }
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (bytes.length > maxTabBytes) {
    throw new ApiRequestError(
      HTTP_STATUS.PAYLOAD_TOO_LARGE,
      ERROR_CODES.REQUEST_TOO_LARGE,
      'Tab file exceeds the configured decoding buffer cap.',
    )
  }
  const sourceSha256 = await sha256Hex(bytes)
  const legacyFormat = detectLegacyFormat(bytes)
  let sourceFormat: GuitarProSourceFormat
  if (legacyFormat) {
    sourceFormat = legacyFormat
  } else {
    const gpifXml = await readGpifXml(bytes, maxTabBytes)
    sourceFormat = detectModernFormat(gpifXml, file.name)
  }
  const isLegacy = ['gp3', 'gp4', 'gp5'].includes(sourceFormat)
  const encoding: GuitarProEncoding = isLegacy
    ? (options.encoding ?? 'windows-1252')
    : 'utf-8'
  if (isLegacy && !GP_LEGACY_ENCODINGS.includes(encoding)) {
    throw new ApiRequestError(
      HTTP_STATUS.BAD_REQUEST,
      ERROR_CODES.IMPORT_PARSE_ERROR,
      `Unsupported legacy encoding ${encoding}.`,
    )
  }

  const alphaTab = await import('@coderline/alphatab')
  const settings = new alphaTab.Settings()
  settings.importer.maxDecodingBufferSize = maxTabBytes
  if (isLegacy) {
    settings.importer.gp3To5encoding = encoding
  } else {
    settings.importer.encoding = 'utf-8'
  }
  let score: AlphaTabScore
  try {
    score = alphaTab.importer.ScoreLoader.loadScoreFromBytes(bytes, settings)
  } catch {
    throw new ApiRequestError(
      HTTP_STATUS.BAD_REQUEST,
      ERROR_CODES.IMPORT_PARSE_ERROR,
      'The Guitar Pro file could not be parsed. It may be corrupted or unsupported.',
    )
  }
  const { draft } = buildDraftFromScore(alphaTab, score, sourceFormat, encoding)
  return { draft, encoding, sourceFormat, sourceSha256 }
}



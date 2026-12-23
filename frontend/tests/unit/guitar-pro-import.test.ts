import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  isGuitarProFilename,
  parseGuitarProFile,
  validateGuitarProFile,
} from '~/lib/guitar-pro-import'

const fixtureDir = fileURLToPath(new URL('../fixtures/guitar-pro/', import.meta.url))
const EXPECTED_FIXTURES = {
  'complex-gp8.gp': { sourceFormat: 'gp8', title: 'Complex Fixture' },
  'legacy-gp3.gp3': { sourceFormat: 'gp3', title: 'Café GP3' },
  'legacy-gp4.gp4': { sourceFormat: 'gp4', title: 'Café GP4' },
  'legacy-gp5.gp5': { sourceFormat: 'gp5', title: 'Café GP5' },
  'malformed-repeat-gpx.gpx': { sourceFormat: 'gp6', title: 'Malformed Repeat GPX' },
  'multi-track-gpx.gpx': { sourceFormat: 'gp6', title: 'Multi Track GPX' },
  'over-limit-gp8.gp': { sourceFormat: 'gp8', title: 'Over Limit GP8' },
  'pickup-tempo-gp8.gp': { sourceFormat: 'gp8', title: 'Pickup Tempo GP8' },
  'practice-journey-gp8.gp': { sourceFormat: 'gp8', title: 'Practice Journey' },
  'standard-gp7.gp': { sourceFormat: 'gp7', title: 'Standard GP7' },
} as const

function fixtureFile(name: string): File {
  const bytes = readFileSync(`${fixtureDir}${name}`)
  return new File([bytes], name)
}

describe('Guitar Pro browser import', () => {
  it('parses every checked-in fixture with its expected detected format', async () => {
    const fixtureNames = readdirSync(fixtureDir)
      .filter((name) => isGuitarProFilename(name))
      .sort()
    expect(fixtureNames).toEqual(Object.keys(EXPECTED_FIXTURES).sort())
    for (const name of fixtureNames) {
      const expected = EXPECTED_FIXTURES[name as keyof typeof EXPECTED_FIXTURES]
      const parsed = await parseGuitarProFile(fixtureFile(name))
      expect(parsed.sourceFormat).toBe(expected.sourceFormat)
      expect(parsed.draft.title).toBe(expected.title)
      expect(parsed.draft.measures.length).toBeGreaterThan(0)
      expect(parsed.draft.tracks.length).toBeGreaterThan(0)
    }
  })

  it('recognizes Guitar Pro extensions and rejects empty or oversized files', () => {
    for (const ext of ['gp3', 'gp4', 'gp5', 'gpx', 'gp']) {
      expect(isGuitarProFilename(`tab.${ext}`)).toBe(true)
      expect(validateGuitarProFile(new File([new Uint8Array(1)], `tab.${ext}`))).toBeNull()
    }
    expect(isGuitarProFilename('tab.mid')).toBe(false)
    expect(validateGuitarProFile(new File([], 'empty.gp5'))?.code).toBe('IMPORT_PARSE_ERROR')
    expect(validateGuitarProFile(new File([new Uint8Array(1)], 'tab.txt'))?.code).toBe(
      'IMPORT_PARSE_ERROR',
    )
  })

  it.each([
    ['legacy-gp3.gp3', 'gp3', 'Café GP3'],
    ['legacy-gp4.gp4', 'gp4', 'Café GP4'],
    ['legacy-gp5.gp5', 'gp5', 'Café GP5'],
  ] as const)('parses %s with windows-1252 default and legacy override', async (name, format, title) => {
    const parsed = await parseGuitarProFile(fixtureFile(name))
    expect(parsed.sourceFormat).toBe(format)
    expect(parsed.encoding).toBe('windows-1252')
    expect(parsed.draft.encoding).toBe('windows-1252')
    expect(parsed.draft.parser).toBe('alphatab')
    expect(parsed.draft.parserVersion).toBe('1.9.0')
    expect(parsed.draft.title).toBe(title)
    expect(parsed.draft.tracks).toHaveLength(1)
    expect(parsed.draft.tracks[0]?.tuning.strings).toEqual([
      { string: 6, openPitch: 40 },
      { string: 5, openPitch: 45 },
      { string: 4, openPitch: 50 },
      { string: 3, openPitch: 55 },
      { string: 2, openPitch: 59 },
      { string: 1, openPitch: 64 },
    ])

    const override = await parseGuitarProFile(fixtureFile(name), { encoding: 'utf-8' })
    expect(override.encoding).toBe('utf-8')
    expect(override.draft.encoding).toBe('utf-8')
    expect(override.draft.title).not.toBe(title)
    expect(override.draft.title).toContain(format.toUpperCase())
  })

  it('parses GP8 repeats, alternate endings, pickup, mid-measure tempo and notation', async () => {
    const parsed = await parseGuitarProFile(fixtureFile('complex-gp8.gp'))
    expect(parsed.sourceFormat).toBe('gp8')
    expect(parsed.encoding).toBe('utf-8')
    const { draft } = parsed
    expect(draft.title).toBe('Complex Fixture')
    expect(draft.measures).toHaveLength(5)

    const [pickup, repeatStart, repeatEnd, alternateEnding, meterChange] = draft.measures
    expect(pickup?.isAnacrusis).toBe(true)
    expect(pickup?.durationBeats).toEqual({ numerator: 1, denominator: 1 })
    expect(repeatStart?.isRepeatStart).toBe(true)
    expect(repeatStart?.tempoChanges).toEqual([
      { beatOffset: { numerator: 2, denominator: 1 }, bpm: { numerator: 265, denominator: 2 } },
    ])
    expect(repeatEnd?.isRepeatEnd).toBe(true)
    expect(repeatEnd?.repeatCount).toBe(2)
    expect(repeatEnd?.alternateEndings).toBe(1)
    expect(alternateEnding?.alternateEndings).toBe(2)
    expect(meterChange?.timeSignature).toEqual({ numerator: 3, denominator: 4 })
    expect(draft.writtenTempoMap).toEqual([
      { beat: { numerator: 0, denominator: 1 }, bpm: { numerator: 120, denominator: 1 } },
      { beat: { numerator: 3, denominator: 1 }, bpm: { numerator: 265, denominator: 2 } },
    ])

    expect(draft.tracks).toHaveLength(1)
    const track = draft.tracks[0]!
    expect(track.tuning.strings).toEqual([
      { string: 6, openPitch: 40 },
      { string: 5, openPitch: 45 },
      { string: 4, openPitch: 50 },
      { string: 3, openPitch: 55 },
      { string: 2, openPitch: 59 },
      { string: 1, openPitch: 64 },
    ])
    expect(track.notes[0]?.position).toEqual({ string: 6, fret: 0 })
    expect(track.notes[0]?.notation.palmMute).toBe(true)
    expect(track.notes[0]?.notation.letRing).toBe(true)
    expect(track.notes[0]?.velocity).toBe(80)
    expect(track.notes[0]?.notation.tieRole).toBe('origin')
    expect(track.notes.some((note) => note.notation.tieRole === 'destination')).toBe(true)
    expect(track.notes.some((note) => note.notation.tuplet !== null)).toBe(true)
    expect(track.notes.some((note) => note.notation.bendPoints.length > 0)).toBe(true)
    expect(track.notes.some((note) => note.notation.slideOutType === 'legato')).toBe(true)
    expect(track.notes.some((note) => note.notation.hammerPull === 'origin')).toBe(true)
    expect(track.notes.some((note) => note.notation.hammerPull === 'destination')).toBe(true)
    expect(track.notes.some((note) => note.notation.harmonicType === 'natural')).toBe(true)
    expect(track.notes.some((note) => note.notation.vibrato !== null)).toBe(true)
    const beatVibrato = track.notes.find(
      (note) => note.position.string === 4 && note.position.fret === 7,
    )
    expect(beatVibrato?.notation.vibrato).toBe('slight')
    expect(draft.losses.some((loss) => loss.code === 'whammy-bar')).toBe(true)
  })

  it('parses GP7 and GP6 fixtures with separate source formats', async () => {
    const gp7 = await parseGuitarProFile(fixtureFile('standard-gp7.gp'))
    expect(gp7.sourceFormat).toBe('gp7')
    expect(gp7.draft.title).toBe('Standard GP7')
    expect(gp7.draft.tracks[0]?.tuning.strings.find((entry) => entry.string === 6)?.openPitch).toBe(
      38,
    )

    const gp6 = await parseGuitarProFile(fixtureFile('multi-track-gpx.gpx'))
    expect(gp6.sourceFormat).toBe('gp6')
    expect(gp6.encoding).toBe('utf-8')
  })

  it('warns about skipped non-guitar tracks and keeps six-string tracks', async () => {
    const { draft } = await parseGuitarProFile(fixtureFile('multi-track-gpx.gpx'))
    expect(draft.tracks).toHaveLength(2)
    expect(draft.tracks.map((track) => track.name)).toEqual(['Lead Guitar', 'Rhythm Guitar'])
    expect(draft.suggestedActiveTrackId).toBe('track-1')
    const warning = draft.warnings.find((entry) => entry.code === 'track-skipped')
    expect(warning).toBeDefined()
    expect(warning?.message).toContain('Bass')
    expect(warning?.message).toContain('unsupported string count')
  })

  it('maps pickup mid-measure tempo offsets against full meter duration', async () => {
    const { draft } = await parseGuitarProFile(fixtureFile('pickup-tempo-gp8.gp'))
    expect(draft.measures[0]?.isAnacrusis).toBe(true)
    expect(draft.measures[0]?.durationBeats).toEqual({ numerator: 2, denominator: 1 })
    expect(draft.measures[0]?.tempoChanges).toEqual([
      { beatOffset: { numerator: 0, denominator: 1 }, bpm: { numerator: 120, denominator: 1 } },
      { beatOffset: { numerator: 1, denominator: 1 }, bpm: { numerator: 140, denominator: 1 } },
    ])
    expect(draft.writtenTempoMap).toEqual([
      { beat: { numerator: 0, denominator: 1 }, bpm: { numerator: 120, denominator: 1 } },
      { beat: { numerator: 1, denominator: 1 }, bpm: { numerator: 140, denominator: 1 } },
    ])
  })

  it('preserves malformed repeat metadata for backend fallback handling', async () => {
    const { draft } = await parseGuitarProFile(fixtureFile('malformed-repeat-gpx.gpx'))
    expect(draft.measures[1]?.isRepeatEnd).toBe(true)
    expect(draft.measures.some((measure) => measure.isRepeatStart)).toBe(false)
  })

  it('enforces upload and decompression decoding buffer caps', async () => {
    const fixture = fixtureFile('complex-gp8.gp')
    await expect(
      parseGuitarProFile(fixtureFile('complex-gp8.gp'), { maxTabBytes: 128 }),
    ).rejects.toMatchObject({ code: 'REQUEST_TOO_LARGE' })
    await expect(
      parseGuitarProFile(fixture, { maxTabBytes: fixture.size }),
    ).rejects.toMatchObject({ code: 'REQUEST_TOO_LARGE' })
  })

  it('rejects corrupt files and invalid legacy encodings', async () => {
    await expect(
      parseGuitarProFile(new File([new Uint8Array([1, 2, 3, 4])], 'broken.gp5')),
    ).rejects.toMatchObject({ code: 'IMPORT_PARSE_ERROR' })
    await expect(
      parseGuitarProFile(fixtureFile('legacy-gp5.gp5'), { encoding: 'utf-8x' as 'utf-8' }),
    ).rejects.toMatchObject({ code: 'IMPORT_PARSE_ERROR' })
  })
})

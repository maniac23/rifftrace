import { BUILTIN_TUNINGS, recalculateProject } from '~/lib/fretboard'
import { mulberry32 } from '~/lib/music'
import type { Note, Project, ScenarioId, Tuning } from '~/types/project'

export function tuningById(id: string): Tuning {
  const found = BUILTIN_TUNINGS.find((tuning) => tuning.id === id)
  return structuredClone(found ?? BUILTIN_TUNINGS[0]!)
}

interface RawNoteInput {
  startBeat: number
  durationBeats: number
  pitches: number[]
  velocity?: number
}

function createBaseNotes(): Note[] {
  const inputs: RawNoteInput[] = []
  const chord = (
    startBeat: number,
    durationBeats: number,
    pitches: number[],
    velocity = 102,
  ) => {
    inputs.push({ startBeat, durationBeats, pitches, velocity })
  }
  const single = (startBeat: number, durationBeats: number, pitch: number, velocity = 90) => {
    inputs.push({ startBeat, durationBeats, pitches: [pitch], velocity })
  }

  const riffA = (base: number) => {
    chord(base + 0, 1, [40, 47, 52], 106) // E5
    single(base + 1, 0.5, 52, 94)
    single(base + 1.5, 0.5, 55, 88)
    chord(base + 2, 1, [52, 59], 98) // E3 + B3 dyad
    single(base + 3, 0.5, 57, 90)
    single(base + 3.5, 0.5, 55, 86)

    chord(base + 4, 1, [43, 50, 55], 104) // G5
    single(base + 5, 0.5, 55, 92)
    single(base + 5.5, 0.5, 57, 88)
    chord(base + 6, 1, [47, 54, 59], 100) // B5
    single(base + 7, 0.5, 59, 92)
    single(base + 7.5, 0.5, 57, 86)
  }

  riffA(0)
  riffA(16)

  // Bars 3–4: Am – C – D – Em
  chord(8, 1, [45, 52, 57], 104) // A5
  single(9, 0.5, 57, 92)
  single(9.5, 0.5, 59, 88)
  chord(10, 1, [48, 55, 60], 102) // C5
  single(11, 0.5, 62, 92)
  single(11.5, 0.5, 59, 88)
  chord(12, 1, [50, 57, 62], 104) // D5
  single(13, 0.5, 62, 92)
  single(13.5, 0.5, 60, 88)
  chord(14, 2, [40, 47, 52, 59, 64], 108) // open E minor

  // Bars 7–8: resolution variation
  chord(24, 1, [45, 52, 57], 104) // A5
  single(25, 0.5, 57, 92)
  single(25.5, 0.5, 59, 88)
  chord(26, 1, [48, 55, 60], 102) // C5
  single(27, 0.5, 60, 92)
  single(27.5, 0.5, 62, 90)
  chord(28, 1, [50, 57, 62], 104) // D5
  single(29, 0.5, 64, 94)
  single(29.5, 0.5, 62, 90)
  chord(30, 2, [40, 47, 52, 55, 59, 64], 110) // full open Em

  const notes: Note[] = []
  let counter = 0
  const sorted = [...inputs].sort(
    (a, b) => a.startBeat - b.startBeat || (b.pitches[0] ?? 0) - (a.pitches[0] ?? 0),
  )
  for (const input of sorted) {
    for (const pitch of input.pitches) {
      counter += 1
      const wobble = ((counter * 37) % 9) / 100
      notes.push({
        id: `n-${String(counter).padStart(3, '0')}`,
        pitch,
        startBeat: input.startBeat,
        durationBeats: input.durationBeats,
        velocity: input.velocity ?? 92,
        confidence: Math.min(0.99, 0.88 + wobble),
        source: 'detected',
        position: null,
        flags: [],
      })
    }
  }
  // Simulate slight detector timing drift on the two long final chords so the
  // quantization preview and confirm flow have visible work to demonstrate.
  for (const note of notes) {
    if ((note.startBeat === 14 || note.startBeat === 30) && note.durationBeats === 2) {
      note.durationBeats = 1.88
    }
  }
  return notes
}

function applyScenario(notes: Note[], scenario: ScenarioId): Note[] {
  const result: Note[] = notes.map((note) => ({
    ...note,
    position: null,
    flags: [],
  }))

  if (scenario === 'low-confidence') {
    for (const note of result) {
      if (note.startBeat === 10 && note.pitch === 60) note.confidence = 0.56
      if (note.startBeat === 26 && note.pitch === 60) note.confidence = 0.64
    }
  }

  if (scenario === 'out-of-range') {
    result.push({
      id: 'n-out-001',
      pitch: 91, // G6 — above the highest fret of every string in standard tuning
      startBeat: 12.5,
      durationBeats: 0.25,
      velocity: 84,
      confidence: 0.9,
      source: 'detected',
      position: null,
      flags: [],
    })
  }

  if (scenario === 'string-overlap') {
    // Replace the two 8th-note pickup notes in bar 2 with two locked notes on string 3.
    const kept = result.filter(
      (note) =>
        !(note.startBeat === 7 && note.pitch === 59) &&
        !(note.startBeat === 7.5 && note.pitch === 57),
    )
    kept.push(
      {
        id: 'n-ov-a',
        pitch: 62, // string 3 fret 7 (55 + 7)
        startBeat: 6.5,
        durationBeats: 1.25,
        velocity: 96,
        confidence: 1,
        source: 'user',
        position: { string: 3, fret: 7, locked: true },
        flags: [],
      },
      {
        id: 'n-ov-b',
        pitch: 64, // string 3 fret 9 (55 + 9) — collides with n-ov-a
        startBeat: 7,
        durationBeats: 0.75,
        velocity: 96,
        confidence: 1,
        source: 'user',
        position: { string: 3, fret: 9, locked: true },
        flags: [],
      },
    )
    result.splice(0, result.length, ...kept)
    result.sort(
      (a, b) => a.startBeat - b.startBeat || b.pitch - a.pitch || a.id.localeCompare(b.id),
    )
  }

  return result
}

interface DemoProjectConfig {
  id: string
  title: string
  artist: string
  audioFile: string
  audioFormat: string
  tempo: number
  timeSignature: { numerator: number; denominator: number }
  tuningId: string
  key: string
  updatedLabel: string
  waveformSeed: number
  quantizationGrid?: '1/8' | '1/16'
}

const DEMO_CONFIGS: DemoProjectConfig[] = [
  {
    id: 'neon-tide',
    title: 'Neon Tide — Hook Idea',
    artist: 'Mara Voss',
    audioFile: 'neon-tide-hook.wav',
    audioFormat: 'WAV · 48 kHz · Mono',
    tempo: 92,
    timeSignature: { numerator: 4, denominator: 4 },
    tuningId: 'standard',
    key: 'E minor',
    updatedLabel: '12 min ago',
    waveformSeed: 92,
  },
  {
    id: 'glasshouse',
    title: 'Glasshouse',
    artist: 'Pale Arcade',
    audioFile: 'glasshouse-demo.wav',
    audioFormat: 'WAV · 44.1 kHz · Stereo',
    tempo: 108,
    timeSignature: { numerator: 4, denominator: 4 },
    tuningId: 'drop-d',
    key: 'D minor',
    updatedLabel: 'Yesterday',
    waveformSeed: 41,
  },
  {
    id: 'low-tide',
    title: 'Low Tide Riff',
    artist: 'Mara Voss',
    audioFile: 'low-tide-riff.wav',
    audioFormat: 'WAV · 48 kHz · Mono',
    tempo: 84,
    timeSignature: { numerator: 3, denominator: 4 },
    tuningId: 'dadgad',
    key: 'D modal',
    updatedLabel: 'Mon',
    waveformSeed: 18,
  },
]

export function totalBeatsForProject(project: Pick<Project, 'notes' | 'measures'>): number {
  const noteEnd = project.notes.reduce(
    (max, note) => Math.max(max, note.startBeat + note.durationBeats),
    0,
  )
  const lastMeasure = project.measures[project.measures.length - 1]
  const measureEnd = lastMeasure
    ? lastMeasure.startBeat + lastMeasure.durationBeats
    : 0
  return Math.max(noteEnd, measureEnd, 4)
}

function buildProject(config: DemoProjectConfig, scenario: ScenarioId): Project {
  const notes = applyScenario(createBaseNotes(), scenario)
  const project: Project = {
    id: config.id,
    title: config.title,
    artist: config.artist,
    audioFile: config.audioFile,
    audioFormat: config.audioFormat,
    durationSeconds: 0,
    tempo: config.tempo,
    timeSignature: { ...config.timeSignature },
    tuning: tuningById(config.tuningId),
    quantization: { enabled: true, grid: config.quantizationGrid ?? '1/16' },
    analysis: {
      noiseGateDb: -58,
      minNoteMs: 60,
      confidenceThreshold: 0.7,
      preferOpenStrings: true,
    },
    measures: [],
    notes,
    key: config.key,
    updatedLabel: config.updatedLabel,
    status: 'transcribed',
    waveformSeed: config.waveformSeed,
  }
  recalculateProject(project)
  const beats = totalBeatsForProject(project)
  project.durationSeconds = (beats * 60) / project.tempo
  return project
}

export function buildDemoProject(scenario: ScenarioId = 'default', baseIndex = 0): Project {
  const config = DEMO_CONFIGS[baseIndex] ?? DEMO_CONFIGS[0]!
  return buildProject(config, scenario)
}

export function buildMockProjects(): Project[] {
  return DEMO_CONFIGS.map((_, index) => buildDemoProject('default', index))
}

export function buildUploadedProject(fileName: string, index: number): Project {
  const cleanName = fileName.replace(/\.[^./\\]+$/, '').replace(/[_-]+/g, ' ').trim()
  const title = cleanName ? cleanName.replace(/\b\w/g, (c) => c.toUpperCase()) : 'Untitled Take'
  const config: DemoProjectConfig = {
    id: `upload-${Date.now()}-${index}`,
    title,
    artist: 'Local file',
    audioFile: fileName,
    audioFormat: 'WAV · 48 kHz · Mono',
    tempo: 100,
    timeSignature: { numerator: 4, denominator: 4 },
    tuningId: 'standard',
    key: 'E minor',
    updatedLabel: 'Just now',
    waveformSeed: 100 + index * 17,
  }
  return buildProject(config, 'default')
}

export interface WaveformData {
  points: number[]
  seed: number
}

export function generateWaveform(seed: number, count = 280): number[] {
  const rand = mulberry32(seed * 7919 + 13)
  const points: number[] = []
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1)
    // Intro swell, busy middle, breakdown, loud outro
    const section =
      0.32 +
      0.3 * Math.sin(t * Math.PI * 2.2 + 0.4) ** 2 +
      0.22 * Math.sin(t * Math.PI * 7.3 + seed * 0.1) ** 2
    const transient = i % 5 === 0 ? 0.24 : 0
    const value = Math.min(1, Math.max(0.05, section * (0.42 + 0.58 * rand()) + transient))
    points.push(value)
  }
  return points
}

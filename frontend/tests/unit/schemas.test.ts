import { describe, expect, it } from 'vitest'
import {
  errorEnvelopeSchema,
  healthSchema,
  projectListSchema,
  projectSchema,
  type Project,
} from '../../app/lib/schemas'

const validProject: Project = {
  id: 'proj_123',
  title: 'E minor riff',
  createdAt: '2026-12-16T10:00:00.000Z',
  updatedAt: '2026-12-16T10:00:00.000Z',
  audio: {
    originalFilename: 'riff.wav',
    mimeType: 'audio/wav',
    durationSec: 1.5,
    sampleRate: 44100,
    channels: 1,
    storedFile: 'source.wav',
  },
  tempo: { bpm: 120, source: 'detected', confidence: 0.9 },
  timeSignature: { numerator: 4, denominator: 4 },
  tuning: {
    id: 'standard',
    name: 'Standard E',
    strings: [
      { string: 6, openPitch: 40 },
      { string: 5, openPitch: 45 },
      { string: 4, openPitch: 50 },
      { string: 3, openPitch: 55 },
      { string: 2, openPitch: 59 },
      { string: 1, openPitch: 64 },
    ],
  },
  quantization: { enabled: true, grid: '1/16' },
  analysis: {
    onsetThreshold: 0.5,
    frameThreshold: 0.3,
    minimumNoteLengthMs: 125,
    lowConfidenceThreshold: 0.5,
    modelVersion: 'basic-pitch-0.4.0',
  },
  measures: [{ index: 0, startBeat: 0, durationBeats: 4 }],
  notes: [
    {
      id: 'note_1',
      pitch: 64,
      startBeat: 0,
      durationBeats: 1,
      velocity: 100,
      confidence: 0.8,
      source: 'detected',
      reviewStatus: 'unreviewed',
      editedByUser: false,
      position: { string: 1, fret: 0, locked: false },
      bend: null,
      flags: ['low-confidence'],
    },
  ],
}

describe('canonical Project Zod schemas', () => {
  it('parses a canonical project including notes, positions, and flags', () => {
    expect(projectSchema.parse(validProject)).toEqual(validProject)
  })

  it('parses nullable bend curves and rejects invalid bend offsets or semitones', () => {
    const withBend: Project = {
      ...validProject,
      notes: [
        {
          ...validProject.notes[0]!,
          bend: {
            points: [
              { offsetBeats: 0, semitones: 0 },
              { offsetBeats: 0.5, semitones: 1 },
              { offsetBeats: 1, semitones: 0.25 },
            ],
          },
        },
      ],
    }
    expect(projectSchema.parse(withBend)).toEqual(withBend)

    const invalidBends = [
      {
        points: [
          { offsetBeats: 0.25, semitones: 0 },
          { offsetBeats: 1, semitones: 1 },
        ],
      },
      {
        points: [
          { offsetBeats: 0, semitones: 0 },
          { offsetBeats: 0.5, semitones: 1 },
          { offsetBeats: 0.5, semitones: 0 },
          { offsetBeats: 1, semitones: 0 },
        ],
      },
      {
        points: [
          { offsetBeats: 0, semitones: 0 },
          { offsetBeats: 0.5, semitones: 1 },
        ],
      },
      {
        points: [
          { offsetBeats: 0, semitones: 0 },
          { offsetBeats: 1, semitones: 12.5 },
        ],
      },
      { points: [{ offsetBeats: 0, semitones: 0 }] },
    ]
    for (const bend of invalidBends) {
      expect(
        projectSchema.safeParse({
          ...validProject,
          notes: [{ ...validProject.notes[0]!, bend }],
        }).success,
      ).toBe(false)
    }
  })

  it('accepts all straight and triplet quantization grids and rejects unsupported values', () => {
    for (const grid of ['1/8', '1/16', '1/8T', '1/16T']) {
      expect(
        projectSchema.parse({
          ...validProject,
          quantization: { enabled: true, grid },
        }).quantization.grid,
      ).toBe(grid)
    }
    for (const grid of ['1/4', '1/32', '1/8T ']) {
      expect(
        projectSchema.safeParse({
          ...validProject,
          quantization: { enabled: true, grid },
        }).success,
      ).toBe(false)
    }
  })

  it('rejects prototype-only fields and invalid canonical values', () => {
    expect(projectSchema.safeParse({ ...validProject, artist: 'Mock Artist' }).success).toBe(false)
    expect(
      projectSchema.safeParse({
        ...validProject,
        audio: { ...validProject.audio, sampleRate: 48000 },
      }).success,
    ).toBe(false)
    expect(
      projectSchema.safeParse({
        ...validProject,
        notes: [{ ...validProject.notes[0], flags: ['placeholder-flag'] }],
      }).success,
    ).toBe(false)
    expect(
      projectSchema.safeParse({
        ...validProject,
        analysis: { ...validProject.analysis, modelVersion: 'other' },
      }).success,
    ).toBe(false)
    expect(
      projectSchema.safeParse({
        ...validProject,
        title: ' E minor riff ',
      }).success,
    ).toBe(false)
    expect(
      projectSchema.safeParse({
        ...validProject,
        tuning: {
          ...validProject.tuning,
          strings: [...validProject.tuning.strings].reverse(),
        },
      }).success,
    ).toBe(false)
  })

  it('parses canonical project summaries, health, and error envelopes', () => {
    expect(
      projectListSchema.parse([
        {
          id: 'proj_123',
          title: 'E minor riff',
          createdAt: validProject.createdAt,
          updatedAt: validProject.updatedAt,
          originalFilename: 'riff.wav',
          format: 'wav',
          durationSec: 1.5,
          tempoBpm: 120,
          tuningName: 'Standard E',
          noteCount: 0,
        },
      ]),
    ).toHaveLength(1)

    expect(
      healthSchema.parse({
        status: 'ok',
        ffmpeg: true,
        transcriptionRuntime: 'coreml',
        version: '0.1.0',
      }),
    ).toEqual({
      status: 'ok',
      ffmpeg: true,
      transcriptionRuntime: 'coreml',
      version: '0.1.0',
    })

    expect(
      errorEnvelopeSchema.parse({
        error: {
          code: 'AUDIO_TOO_LONG',
          message: 'Audio must be 60 seconds or shorter.',
        },
      }),
    ).toEqual({
      error: { code: 'AUDIO_TOO_LONG', message: 'Audio must be 60 seconds or shorter.' },
    })
  })
})

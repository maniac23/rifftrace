import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import type { Project } from '../../app/lib/schemas'
import { DADGAD_TUNING } from '../fixtures/projects'
import {
  BACKEND_URL,
  expectMinimumPointerTargets,
  makeWavBuffer,
  openProjectFromLibrary,
  replaceProjectNotes,
  startBackend,
  stopBackend,
  uploadFixture,
  waitForHealth,
  waitForPrintPreviewRendered,
  waitForScoreRendered,
} from './support'

const PROJECT_TITLE = 'Café Riff'
const ALPHATAB_BROWSER_BUNDLE = resolve(
  process.cwd(),
  'node_modules/@coderline/alphatab/dist/alphaTab.min.js',
)

interface ImportedGp7Note {
  string: number
  fret: number
  realValue: number
  isTieOrigin: boolean
  isTieDestination: boolean
  bendType?: number
  bendPoints?: Array<{ offset: number; value: number }> | null
}

interface ImportedGp7Beat {
  isRest: boolean
  playbackDuration: number
  notes: ImportedGp7Note[]
}

interface ImportedGp7Bar {
  voices: Array<{ beats: ImportedGp7Beat[] }>
}

interface ImportedGp7Score {
  title: string
  tempo: number
  masterBars: Array<{
    timeSignatureNumerator: number
    timeSignatureDenominator: number
  }>
  tracks: Array<{
    staves: Array<{
      tuning: number[]
      bars: ImportedGp7Bar[]
    }>
  }>
}

interface PrintTestWindow extends Window {
  __rifftraceNativeOpen?: typeof window.open
  __rifftracePrintCalls?: number
  __rifftracePrintBusyStatus?: string | null
  __rifftracePrintBusyDisabled?: boolean
  __rifftraceCreateObjectURL?: typeof URL.createObjectURL
}

async function startExportFixture(page: Page, dataDirPrefix: string, fixtureName: string) {
  const dataDir = mkdtempSync(join(tmpdir(), dataDirPrefix))
  writeFileSync(join(dataDir, fixtureName), makeWavBuffer(1.0, 220))
  const backend = startBackend(dataDir)
  try {
    await waitForHealth()
    await uploadFixture(page, fixtureName)
    const summariesResponse = await page.request.get(`${BACKEND_URL}/api/projects`)
    const summaries = (await summariesResponse.json()) as Array<{ id: string }>
    const projectId = summaries[0]?.id
    expect(projectId).toBeTruthy()
    return { backend, projectId: projectId! }
  } catch (error) {
    await stopBackend(backend)
    throw error
  }
}

async function openCustomScoreFixture(
  page: Page,
  dataDirPrefix: string,
  fixtureName: string,
) {
  const { backend, projectId } = await startExportFixture(page, dataDirPrefix, fixtureName)
  try {
    const renameResponse = await page.request.patch(`${BACKEND_URL}/api/projects/${projectId}`, {
      data: { title: PROJECT_TITLE },
    })
    expect(renameResponse.ok()).toBe(true)
    await replaceProjectNotes(page, projectId, [
      { pitch: 57, startBeat: 0, durationBeats: 1 },
      { pitch: 62, startBeat: 2, durationBeats: 2 },
      { pitch: 38, startBeat: 2, durationBeats: 2 },
      { pitch: 0, startBeat: 0, durationBeats: 1 },
    ])
    const storedProject = (await (
      await page.request.get(`${BACKEND_URL}/api/projects/${projectId}`)
    ).json()) as Project
    const customNotes = storedProject.notes.map((note) => {
      if (note.pitch === 57 && note.startBeat === 0) {
        return { ...note, position: { string: 2, fret: 0, locked: true } }
      }
      if (note.pitch === 62 && note.startBeat === 2) {
        return { ...note, position: { string: 1, fret: 0, locked: true } }
      }
      if (note.pitch === 38 && note.startBeat === 2) {
        return { ...note, position: { string: 6, fret: 0, locked: true } }
      }
      return { ...note, position: null }
    })
    const restoreResponse = await page.request.put(`${BACKEND_URL}/api/projects/${projectId}`, {
      data: {
        ...storedProject,
        tuning: DADGAD_TUNING,
        tempo: { bpm: 132, source: 'manual', confidence: null },
        timeSignature: { numerator: 3, denominator: 4 },
        notes: customNotes,
      },
    })
    expect(restoreResponse.ok()).toBe(true)
    await page.reload()
    await openProjectFromLibrary(page, projectId)
    const viewport = page.getByTestId('tablature-viewport')
    await waitForScoreRendered(viewport, 1)
    return { backend, projectId }
  } catch (error) {
    await stopBackend(backend)
    throw error
  }
}

test('downloads score, tablature, MIDI, and canonical Project JSON from the Command Bar export menu', async ({
  page,
}) => {
  const { backend, projectId } = await startExportFixture(
    page,
    'rifftrace-e2e-exports-',
    'exports-fixture.wav',
  )

  try {
    const renameResponse = await page.request.patch(`${BACKEND_URL}/api/projects/${projectId}`, {
      data: { title: PROJECT_TITLE },
    })
    expect(renameResponse.ok()).toBe(true)

    const seededProject = await replaceProjectNotes(page, projectId, [
      { pitch: 64, startBeat: 0.25, durationBeats: 0.5 },
      { pitch: 67, startBeat: 1.25, durationBeats: 0.5 },
    ])
    const restoreResponse = await page.request.put(`${BACKEND_URL}/api/projects/${projectId}`, {
      data: {
        ...seededProject,
        notes: seededProject.notes.map((note) =>
          note.pitch === 64
            ? { ...note, startBeat: 0.25, durationBeats: 0.3125 }
            : { ...note, startBeat: 1.125, durationBeats: 0.375 },
        ),
      },
    })
    expect(restoreResponse.ok()).toBe(true)

    await page.reload()
    await openProjectFromLibrary(page, projectId)
    const viewport = page.getByTestId('tablature-viewport')
    await waitForScoreRendered(viewport, 1)

    const header = page.locator('header')
    await expectMinimumPointerTargets(header)

    const trigger = page.getByTestId('export-menu-trigger')
    await trigger.click()
    const menu = page.getByTestId('export-menu')
    await expect(menu).toBeVisible()
    await expect(menu.getByRole('heading', { name: 'Score & tablature' })).toBeVisible()
    await expect(menu.getByRole('heading', { name: 'Data & interchange' })).toBeVisible()
    await expect(menu.getByTestId('export-musicxml')).toContainText('MusicXML (.musicxml)')
    await expect(menu.getByTestId('export-ascii')).toContainText('ASCII tablature (.txt)')
    await expect(menu.getByTestId('export-pdf')).toContainText('Print / Save as PDF (.pdf)')
    await expect(menu.getByTestId('export-gp7')).toContainText('Guitar Pro 7 (.gp)')
    await expect(menu.getByTestId('export-mid')).toContainText('MIDI (.mid)')
    await expect(menu.getByTestId('export-json')).toContainText('Project JSON (.json)')
    await expect(menu.getByTestId('export-omitted-warning')).toHaveCount(0)

    const exportPattern = `**/api/projects/${projectId}/export*`
    let markExportRequested: () => void = () => undefined
    const exportRequested = new Promise<void>((resolve) => {
      markExportRequested = resolve
    })
    let releaseExportResponse: () => void = () => undefined
    const exportResponseGate = new Promise<void>((resolve) => {
      releaseExportResponse = resolve
    })
    await page.route(exportPattern, async (route) => {
      markExportRequested()
      await exportResponseGate
      await route.continue()
    })

    const status = menu.getByRole('status')
    const midiDownloadPromise = page.waitForEvent('download')
    await menu.getByTestId('export-mid').click()
    await exportRequested
    try {
      await expect(status).toContainText('Preparing MIDI (.mid) download')
      await expect(menu.getByTestId('export-mid')).toHaveAttribute('aria-busy', 'true')
      await expect(menu.getByTestId('export-json')).toBeDisabled()
    } finally {
      releaseExportResponse()
    }

    const midiDownload = await midiDownloadPromise
    expect(midiDownload.suggestedFilename()).toBe('Cafe Riff.mid')
    const midiPath = await midiDownload.path()
    expect(midiPath).toBeTruthy()
    const midiBytes = readFileSync(midiPath!)
    expect(midiBytes.subarray(0, 4).toString('ascii')).toBe('MThd')
    await expect(status).toContainText('Downloaded Cafe Riff.mid.')
    await expect(menu.getByTestId('export-mid')).not.toHaveAttribute('aria-busy', 'true')
    await expect(menu.getByTestId('export-json')).toBeEnabled()

    await page.unroute(exportPattern)

    const jsonDownloadPromise = page.waitForEvent('download')
    await menu.getByTestId('export-json').click()
    const jsonDownload = await jsonDownloadPromise
    expect(jsonDownload.suggestedFilename()).toBe('Cafe Riff.json')
    await expect(status).toContainText('Downloaded Cafe Riff.json.')

    const jsonPath = await jsonDownload.path()
    expect(jsonPath).toBeTruthy()
    const downloadedProject = JSON.parse(readFileSync(jsonPath!, 'utf8')) as Project
    const storedProject = (await (
      await page.request.get(`${BACKEND_URL}/api/projects/${projectId}`)
    ).json()) as Project

    expect(downloadedProject).toEqual(storedProject)
    expect(downloadedProject.id).toBe(projectId)
    expect(downloadedProject.title).toBe(PROJECT_TITLE)
    const notesByPitch = new Map(downloadedProject.notes.map((note) => [note.pitch, note]))
    expect(notesByPitch.get(64)?.startBeat).toBe(0.25)
    expect(notesByPitch.get(64)?.durationBeats).toBe(0.3125)
    expect(notesByPitch.get(67)?.startBeat).toBe(1.125)
    expect(notesByPitch.get(67)?.durationBeats).toBe(0.375)
    expect(downloadedProject.notes.every((note) => note.position !== null)).toBe(true)
    expect(downloadedProject.flags).toEqual(storedProject.flags)
    expect(downloadedProject.measures).toEqual(storedProject.measures)

    const musicxmlDownloadPromise = page.waitForEvent('download')
    await menu.getByTestId('export-musicxml').click()
    const musicxmlDownload = await musicxmlDownloadPromise
    expect(musicxmlDownload.suggestedFilename()).toBe('Cafe Riff.musicxml')
    const musicxmlPath = await musicxmlDownload.path()
    expect(musicxmlPath).toBeTruthy()
    const musicxmlText = readFileSync(musicxmlPath!, 'utf8')
    expect(musicxmlText).toContain('<score-partwise version="4.0">')
    expect(musicxmlText).toContain('<work-title>Café Riff</work-title>')
    expect(musicxmlText).toContain('<technical>')
    await expect(status).toContainText('Downloaded Cafe Riff.musicxml.')

    const asciiDownloadPromise = page.waitForEvent('download')
    await menu.getByTestId('export-ascii').click()
    const asciiDownload = await asciiDownloadPromise
    expect(asciiDownload.suggestedFilename()).toBe('Cafe Riff.txt')
    const asciiPath = await asciiDownload.path()
    expect(asciiPath).toBeTruthy()
    const asciiText = readFileSync(asciiPath!, 'utf8')
    expect(asciiText).toContain('Title: Café Riff')
    expect(asciiText).toContain('Measure 1')
    expect(asciiText).toContain('1|')
    expect(asciiText).toContain('6|')
    await expect(status).toContainText('Downloaded Cafe Riff.txt.')
  } finally {
    await stopBackend(backend)
  }
})

test('warns about out-of-range notes in the export menu and keeps them in exports', async ({
  page,
}) => {
  const { backend, projectId } = await startExportFixture(
    page,
    'rifftrace-e2e-export-warning-',
    'export-warning-fixture.wav',
  )

  try {
    const renameResponse = await page.request.patch(`${BACKEND_URL}/api/projects/${projectId}`, {
      data: { title: PROJECT_TITLE },
    })
    expect(renameResponse.ok()).toBe(true)
    await replaceProjectNotes(page, projectId, [
      { pitch: 64, startBeat: 0.0, durationBeats: 0.5 },
      { pitch: 0, startBeat: 1.0, durationBeats: 0.25 },
    ])

    await page.reload()
    await openProjectFromLibrary(page, projectId)
    const viewport = page.getByTestId('tablature-viewport')
    await waitForScoreRendered(viewport, 1)

    await page.getByTestId('export-menu-trigger').click()
    const menu = page.getByTestId('export-menu')
    await expect(menu).toBeVisible()
    const warning = menu.getByTestId('export-omitted-warning')
    await expect(warning).toBeVisible()
    await expect(warning).toContainText('1 out-of-range note omitted from positioned tablature')
    await expect(warning).toContainText('unpositioned-notes footer')
    await expect(warning).toContainText('PDF and Guitar Pro 7 omit it')

    const musicxmlDownloadPromise = page.waitForEvent('download')
    await menu.getByTestId('export-musicxml').click()
    const musicxmlDownload = await musicxmlDownloadPromise
    expect(musicxmlDownload.suggestedFilename()).toBe('Cafe Riff.musicxml')
    const musicxmlPath = await musicxmlDownload.path()
    expect(musicxmlPath).toBeTruthy()
    const musicxmlText = readFileSync(musicxmlPath!, 'utf8')
    expect(musicxmlText).toContain('<score-partwise version="4.0">')
    expect(musicxmlText).toContain('<step>C</step>')
    expect(musicxmlText).toContain('<octave>-1</octave>')

    const asciiDownloadPromise = page.waitForEvent('download')
    await menu.getByTestId('export-ascii').click()
    const asciiDownload = await asciiDownloadPromise
    expect(asciiDownload.suggestedFilename()).toBe('Cafe Riff.txt')
    const asciiPath = await asciiDownload.path()
    expect(asciiPath).toBeTruthy()
    const asciiText = readFileSync(asciiPath!, 'utf8')
    expect(asciiText).toContain('Unpositioned / out of range notes')
    expect(asciiText).toContain('Beat: 1 | Pitch: 0 (C-1) | Flag: out-of-range')
  } finally {
    await stopBackend(backend)
  }
})

test('shows export errors in the menu when the server rejects a download', async ({ page }) => {
  const { backend, projectId } = await startExportFixture(
    page,
    'rifftrace-e2e-export-errors-',
    'exports-error-fixture.wav',
  )

  try {
    await page.reload()
    await openProjectFromLibrary(page, projectId)
    const viewport = page.getByTestId('tablature-viewport')
    await waitForScoreRendered(viewport, 1)

    await page.route(`**/api/projects/${projectId}/export*`, async (route) => {
      await route.fulfill({
        status: 422,
        contentType: 'application/json',
        body: JSON.stringify({
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Invalid project settings.',
            details: ['format: rejected by test.'],
          },
        }),
      })
    })

    await page.getByTestId('export-menu-trigger').click()
    const menu = page.getByTestId('export-menu')
    await expect(menu).toBeVisible()
    await menu.getByTestId('export-json').click()

    const errorBanner = menu.getByTestId('export-error')
    await expect(errorBanner).toBeVisible()
    await expect(errorBanner).toContainText("Couldn't export project")
    await expect(errorBanner).toContainText('Invalid project settings.')
    await expect(errorBanner).toContainText('format: rejected by test.')
    await expect(errorBanner).toContainText('VALIDATION_ERROR')
    await expect(menu.getByTestId('export-status')).toHaveCount(0)
    await expect(menu.getByTestId('export-musicxml')).toBeEnabled()
    await expect(menu.getByTestId('export-ascii')).toBeEnabled()
    await expect(menu.getByTestId('export-pdf')).toBeEnabled()
    await expect(menu.getByTestId('export-gp7')).toBeEnabled()
    await expect(menu.getByTestId('export-json')).toBeEnabled()
    await expect(menu.getByTestId('export-mid')).toBeEnabled()
  } finally {
    await stopBackend(backend)
  }
})

test('downloads a Guitar Pro 7 file that re-imports with tuning, timing, ties, and locked positions', async ({
  page,
}) => {
  const { backend } = await openCustomScoreFixture(
    page,
    'rifftrace-e2e-export-gp7-',
    'export-gp7-fixture.wav',
  )

  try {
    await page.getByTestId('export-menu-trigger').click()
    const menu = page.getByTestId('export-menu')
    await expect(menu).toBeVisible()
    await expect(menu.getByTestId('export-omitted-warning')).toContainText(
      'PDF and Guitar Pro 7 omit it',
    )

    const downloadPromise = page.waitForEvent('download')
    await menu.getByTestId('export-gp7').click()
    const download = await downloadPromise
    expect(download.suggestedFilename()).toBe('Cafe Riff.gp')
    const path = await download.path()
    expect(path).toBeTruthy()
    const bytes = readFileSync(path!)
    expect(Array.from(bytes.subarray(0, 2))).toEqual([0x50, 0x4b])

    const status = menu.getByRole('status')
    await expect(status).toContainText('Downloaded Cafe Riff.gp.')
    await expect(menu.getByTestId('export-gp7')).not.toHaveAttribute('aria-busy', 'true')
    await expect(menu.getByTestId('export-pdf')).toBeEnabled()

    await page.addScriptTag({ path: ALPHATAB_BROWSER_BUNDLE })
    const imported = await page.evaluate((base64) => {
      const alphaTab = (
        window as unknown as {
          alphaTab: {
            importer: {
              ScoreLoader: { loadScoreFromBytes: (data: Uint8Array) => ImportedGp7Score }
            }
          }
        }
      ).alphaTab
      const binary = atob(base64)
      const data = Uint8Array.from(binary, (character) => character.charCodeAt(0))
      const score = alphaTab.importer.ScoreLoader.loadScoreFromBytes(data)
      const staff = score.tracks[0]!.staves[0]!
      return {
        title: score.title,
        tempo: score.tempo,
        timeSignatures: score.masterBars.map((bar) => [
          bar.timeSignatureNumerator,
          bar.timeSignatureDenominator,
        ]),
        tuning: staff.tuning,
        bars: staff.bars.map((bar) => ({
          voiceCount: bar.voices.length,
          beats: bar.voices[0]!.beats.map((beat) => ({
            isRest: beat.isRest,
            playbackDuration: beat.playbackDuration,
            notes: beat.notes.map((note) => ({
              string: note.string,
              fret: note.fret,
              realValue: note.realValue,
              isTieOrigin: note.isTieOrigin,
              isTieDestination: note.isTieDestination,
              ...(note.hasBend
                ? {
                    bendType: note.bendType,
                    bendPoints:
                      note.bendPoints?.map((point) => ({
                        offset: point.offset,
                        value: point.value,
                      })) ?? null,
                  }
                : {}),
            })),
          })),
        })),
      }
    }, bytes.toString('base64'))

    expect(imported.title).toBe(PROJECT_TITLE)
    expect(imported.tempo).toBe(132)
    expect(imported.timeSignatures).toEqual([
      [3, 4],
      [3, 4],
    ])
    expect(imported.tuning).toEqual([62, 57, 55, 50, 45, 38])
    expect(imported.bars.map((bar) => bar.voiceCount)).toEqual([1, 1])
    expect(imported.bars[0]!.beats).toEqual([
      {
        isRest: false,
        playbackDuration: 960,
        notes: [
          {
            string: 5,
            fret: 0,
            realValue: 57,
            isTieOrigin: false,
            isTieDestination: false,
          },
        ],
      },
      { isRest: true, playbackDuration: 960, notes: [] },
      {
        isRest: false,
        playbackDuration: 960,
        notes: [
          {
            string: 6,
            fret: 0,
            realValue: 62,
            isTieOrigin: true,
            isTieDestination: false,
          },
          {
            string: 1,
            fret: 0,
            realValue: 38,
            isTieOrigin: true,
            isTieDestination: false,
          },
        ],
      },
    ])
    expect(imported.bars[1]!.beats).toEqual([
      {
        isRest: false,
        playbackDuration: 960,
        notes: [
          {
            string: 6,
            fret: 0,
            realValue: 62,
            isTieOrigin: false,
            isTieDestination: true,
          },
          {
            string: 1,
            fret: 0,
            realValue: 38,
            isTieOrigin: false,
            isTieDestination: true,
          },
        ],
      },
      { isRest: true, playbackDuration: 1920, notes: [] },
    ])
    expect(
      imported.bars.flatMap((bar) => bar.beats).flatMap((beat) => beat.notes),
    ).not.toContainEqual(expect.objectContaining({ realValue: 0 }))

    await page.evaluate(() => {
      const testWindow = window as unknown as PrintTestWindow
      testWindow.__rifftraceCreateObjectURL = URL.createObjectURL
      URL.createObjectURL = () => {
        throw new Error('Simulated download failure')
      }
    })
    await menu.getByTestId('export-gp7').click()
    const errorBanner = menu.getByTestId('export-error')
    await expect(errorBanner).toBeVisible()
    await expect(errorBanner).toContainText('Could not create the Guitar Pro 7 file. Try again.')
    await expect(errorBanner).not.toContainText('Simulated download failure')
    await expect(menu.getByTestId('export-status')).toHaveCount(0)
    await expect(menu.getByTestId('export-gp7')).toBeEnabled()
    await expect(menu.getByTestId('export-pdf')).toBeEnabled()
    await page.evaluate(() => {
      const testWindow = window as unknown as PrintTestWindow
      if (testWindow.__rifftraceCreateObjectURL) {
        URL.createObjectURL = testWindow.__rifftraceCreateObjectURL
      }
    })
  } finally {
    await stopBackend(backend)
  }
})

test('exports tuplet-timed bends to MusicXML, MIDI, and Guitar Pro 7 while leaving bend-free notes unchanged', async ({
  page,
}) => {
  const { backend, projectId } = await startExportFixture(
    page,
    'rifftrace-e2e-export-bends-',
    'export-bends-fixture.wav',
  )

  try {
    const renameResponse = await page.request.patch(
      `${BACKEND_URL}/api/projects/${projectId}`,
      { data: { title: PROJECT_TITLE } },
    )
    expect(renameResponse.ok()).toBe(true)

    const seededProject = await replaceProjectNotes(page, projectId, [
      { pitch: 64, startBeat: 0, durationBeats: 1 / 3 },
      { pitch: 59, startBeat: 1, durationBeats: 1 },
    ])
    const restoreResponse = await page.request.put(
      `${BACKEND_URL}/api/projects/${projectId}`,
      {
        data: {
          ...seededProject,
          quantization: { enabled: true, grid: '1/8T' },
          notes: seededProject.notes.map((note) =>
            note.pitch === 64
              ? {
                  ...note,
                  position: { string: 1, fret: 0, locked: true },
                  bend: {
                    points: [
                      { offsetBeats: 0, semitones: 0 },
                      { offsetBeats: note.durationBeats / 2, semitones: 2 },
                      { offsetBeats: note.durationBeats, semitones: 0 },
                    ],
                  },
                }
              : {
                  ...note,
                  position: { string: 2, fret: 0, locked: true },
                },
          ),
        },
      },
    )
    if (!restoreResponse.ok()) {
      throw new Error(await restoreResponse.text())
    }

    await page.reload()
    await openProjectFromLibrary(page, projectId)
    const viewport = page.getByTestId('tablature-viewport')
    await waitForScoreRendered(viewport, 1)

    await page.getByTestId('export-menu-trigger').click()
    const menu = page.getByTestId('export-menu')
    await expect(menu).toBeVisible()

    const musicxmlDownloadPromise = page.waitForEvent('download')
    await menu.getByTestId('export-musicxml').click()
    const musicxmlDownload = await musicxmlDownloadPromise
    const musicxmlPath = await musicxmlDownload.path()
    expect(musicxmlPath).toBeTruthy()
    const musicxmlText = readFileSync(musicxmlPath!, 'utf8')
    expect(musicxmlText).toContain('<time-modification>')
    expect(musicxmlText).toContain('<bend shape="curved" first-beat="0" last-beat="50">')
    expect(musicxmlText).toContain('<bend-alter>2</bend-alter>')
    expect(musicxmlText).toContain('<release offset="4" />')
    expect(musicxmlText.match(/<bend /g)).toHaveLength(2)

    const midiDownloadPromise = page.waitForEvent('download')
    await menu.getByTestId('export-mid').click()
    const midiDownload = await midiDownloadPromise
    const midiPath = await midiDownload.path()
    expect(midiPath).toBeTruthy()
    const midiBytes = readFileSync(midiPath!)
    expect(midiBytes.subarray(0, 4).toString('ascii')).toBe('MThd')
    expect(midiBytes.length).toBeGreaterThan(100)

    const gp7DownloadPromise = page.waitForEvent('download')
    await menu.getByTestId('export-gp7').click()
    const gp7Download = await gp7DownloadPromise
    const gp7Path = await gp7Download.path()
    expect(gp7Path).toBeTruthy()
    const gp7Bytes = readFileSync(gp7Path!)
    expect(Array.from(gp7Bytes.subarray(0, 2))).toEqual([0x50, 0x4b])

    await page.addScriptTag({ path: ALPHATAB_BROWSER_BUNDLE })
    const imported = await page.evaluate((base64) => {
      const alphaTab = (
        window as unknown as {
          alphaTab: {
            importer: {
              ScoreLoader: { loadScoreFromBytes: (data: Uint8Array) => ImportedGp7Score }
            }
          }
        }
      ).alphaTab
      const binary = atob(base64)
      const data = Uint8Array.from(binary, (character) => character.charCodeAt(0))
      const score = alphaTab.importer.ScoreLoader.loadScoreFromBytes(data)
      const staff = score.tracks[0]!.staves[0]!
      return staff.bars.flatMap((bar) =>
        bar.voices[0]!.beats.flatMap((beat) =>
          beat.notes.map((note) => ({
            string: note.string,
            fret: note.fret,
            realValue: note.realValue,
            bendPoints:
              note.bendPoints?.map((point) => ({
                offset: point.offset,
                value: point.value,
              })) ?? null,
          })),
        ),
      )
    }, gp7Bytes.toString('base64'))

    const bentNote = imported.find((note) => note.realValue === 64)
    if (!bentNote) {
      throw new Error(JSON.stringify(imported))
    }
    expect(bentNote.bendPoints).toBeTruthy()
    expect(bentNote.bendPoints?.map((point) => point.offset)).toEqual(
      expect.arrayContaining([0, 60]),
    )
    expect(bentNote.bendPoints?.some((point) => point.value === 4)).toBe(true)
    const plainNote = imported.find((note) => note.realValue === 59)
    expect(plainNote?.bendPoints).toBeNull()
  } finally {
    await stopBackend(backend)
  }
})

test('hands Print / Save as PDF to a print-optimized popup and reports blocked or failed dialogs', async ({
  page,
}) => {
  const { backend } = await openCustomScoreFixture(
    page,
    'rifftrace-e2e-export-pdf-',
    'export-pdf-fixture.wav',
  )

  try {
    await page.getByTestId('export-menu-trigger').click()
    const menu = page.getByTestId('export-menu')
    await expect(menu).toBeVisible()
    await expect(menu.getByTestId('export-omitted-warning')).toContainText(
      'PDF and Guitar Pro 7 omit it',
    )

    await page.evaluate(() => {
      const testWindow = window as unknown as PrintTestWindow
      const nativeOpen = window.open.bind(window)
      testWindow.__rifftraceNativeOpen = nativeOpen as typeof window.open
      testWindow.__rifftracePrintCalls = 0
      window.open = function (...args: Parameters<Window['open']>) {
        const preview = nativeOpen(...args)
        if (preview) {
          preview.print = () => {
            const statusElement = document.querySelector('[data-testid="export-status"]')
            testWindow.__rifftracePrintBusyStatus = statusElement?.textContent ?? null
            const pdfButton = document.querySelector('[data-testid="export-pdf"]')
            testWindow.__rifftracePrintBusyDisabled =
              pdfButton instanceof HTMLButtonElement && pdfButton.disabled
            testWindow.__rifftracePrintCalls = (testWindow.__rifftracePrintCalls ?? 0) + 1
          }
        }
        return preview
      } as typeof window.open
    })

    const popupPromise = page.waitForEvent('popup')
    await menu.getByTestId('export-pdf').click()
    const popup = await popupPromise
    await waitForPrintPreviewRendered(popup)
    await expect(popup).toHaveTitle(PROJECT_TITLE)
    await expect(popup.locator('div[style*="210mm"]')).toHaveCount(1)
    await expect
      .poll(
        () =>
          page.evaluate(
            () => (window as unknown as PrintTestWindow).__rifftracePrintCalls ?? 0,
          ),
        { timeout: 30000 },
      )
      .toBe(1)
    await expect
      .poll(() =>
        page.evaluate(
          () => (window as unknown as PrintTestWindow).__rifftracePrintBusyStatus ?? '',
        ),
      )
      .toContain('Preparing Print / Save as PDF print preview…')
    expect(
      await page.evaluate(
        () => (window as unknown as PrintTestWindow).__rifftracePrintBusyDisabled,
      ),
    ).toBe(true)
    const status = menu.getByRole('status')
    await expect(status).toContainText('Print preview opened for Café Riff.')
    await expect(status).toContainText('Use the browser print dialog to print or save as PDF.')
    await expect(menu.getByTestId('export-error')).toHaveCount(0)
    await expect(menu.getByTestId('export-gp7')).toBeEnabled()
    await popup.close()

    await page.evaluate(() => {
      window.open = (() => null) as typeof window.open
    })
    await menu.getByTestId('export-pdf').click()
    const errorBanner = menu.getByTestId('export-error')
    await expect(errorBanner).toBeVisible()
    await expect(errorBanner).toContainText("Couldn't export project")
    await expect(errorBanner).toContainText('The print window was blocked.')
    await expect(errorBanner).toContainText('Allow pop-ups for RiffTrace')
    await expect(menu.getByTestId('export-status')).toHaveCount(0)
    await expect(menu.getByTestId('export-pdf')).toBeEnabled()
    await expect(menu.getByTestId('export-gp7')).toBeEnabled()

    await page.evaluate(() => {
      const testWindow = window as unknown as PrintTestWindow
      const nativeOpen = testWindow.__rifftraceNativeOpen
      if (!nativeOpen) throw new Error('Native window.open was not saved')
      window.open = function (...args: Parameters<Window['open']>) {
        const preview = nativeOpen.apply(window, args)
        if (preview) {
          preview.print = () => {
            throw new Error('Simulated print failure')
          }
        }
        return preview
      } as typeof window.open
    })
    const failurePopupPromise = page.waitForEvent('popup')
    await menu.getByTestId('export-pdf').click()
    const failurePopup = await failurePopupPromise
    await expect(errorBanner).toContainText('The print dialog could not be opened.')
    await expect(errorBanner).toContainText('Check your browser pop-up and print settings')
    await expect(menu.getByTestId('export-status')).toHaveCount(0)
    await expect(menu.getByTestId('export-pdf')).toBeEnabled()
    await expect(menu.getByTestId('export-gp7')).toBeEnabled()
    await failurePopup.close()

    await page.evaluate(() => {
      const testWindow = window as unknown as PrintTestWindow
      const nativeOpen = testWindow.__rifftraceNativeOpen
      if (!nativeOpen) throw new Error('Native window.open was not saved')
      window.open = function (...args: Parameters<Window['open']>) {
        const preview = nativeOpen.apply(window, args)
        if (preview) preview.print = () => undefined
        return preview
      } as typeof window.open
    })
    const errorPopupPromise = page.waitForEvent('popup')
    await menu.getByTestId('export-pdf').click()
    const errorPopup = await errorPopupPromise
    await waitForPrintPreviewRendered(errorPopup)
    await errorPopup.evaluate(() => {
      const container = document.querySelector('div[style*="210mm"]')
      container?.dispatchEvent(
        new CustomEvent('alphaTab.error', {
          detail: new Error('Simulated preview render failure'),
        }),
      )
    })
    await expect(errorBanner).toContainText('The print dialog could not be opened.')
    await expect(errorBanner).toContainText('Check your browser pop-up and print settings')
    await expect(menu.getByTestId('export-status')).toHaveCount(0)
    await expect(menu.getByTestId('export-pdf')).toBeEnabled()
    await expect(menu.getByTestId('export-gp7')).toBeEnabled()
    await errorPopup.close()
  } finally {
    await stopBackend(backend)
  }
})

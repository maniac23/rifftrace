import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { BACKEND_URL, makeWavBuffer, startBackend, stopBackend, waitForHealth } from './support'

test('uploads audio, opens it in the Editor, and survives a backend restart', async ({ page }) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'rifftrace-e2e-'))
  const wavPath = join(dataDir, 'e2e-riff.wav')
  writeFileSync(wavPath, makeWavBuffer(1.0, 220))

  let backend = startBackend(dataDir)
  try {
    await waitForHealth()
    await page.goto('/')

    await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible()
    await expect(page.getByText('No projects yet')).toBeVisible()

    await page.locator('input[type="file"]').setInputFiles(wavPath)

    await expect(page.getByTestId('editor-title')).toHaveText('e2e-riff', { timeout: 30_000 })
    await expect(page.getByTestId('editor-source-audio')).toContainText('e2e-riff.wav')
    await expect(page.getByTestId('editor-normalized-audio')).toContainText(
      '44.1 kHz · Mono · source.wav',
    )
    await expect(page.getByTestId('editor-duration')).toContainText('s')
    await expect(page.getByTestId('editor-tempo')).toContainText('BPM')
    await expect(page.getByTestId('editor-time-signature')).toHaveText('4/4')
    await expect(page.getByTestId('editor-tuning')).toContainText('Standard E')
    await expect(page.getByTestId('editor-quantization')).toContainText('On · 1/16 grid')
    await expect(page.getByTestId('editor-measures')).toHaveText('1')
    await expect(page.getByTestId('editor-notes')).toHaveText('1')
    await expect(page.getByTestId('inspector-panel')).toBeVisible()
    const firstNote = page.getByTestId('note-row').first()
    await expect(firstNote).toContainText('A3')
    await expect(firstNote.getByTestId('note-origin')).toHaveText('Detected')
    await expect(firstNote.getByTestId('note-review')).toHaveText('Unreviewed')
    await expect(firstNote.getByTestId('note-confidence')).toHaveText(/\d+%/)

    await stopBackend(backend)
    backend = startBackend(dataDir)
    await waitForHealth()

    await page.reload()
    const projectCard = page.locator('[data-project-id]').first()
    await expect(projectCard).toContainText('e2e-riff')
    await projectCard.click()
    await expect(page.getByTestId('editor-title')).toHaveText('e2e-riff')
    await expect(page.getByTestId('editor-source-audio')).toContainText('e2e-riff.wav')
  } finally {
    await stopBackend(backend)
    backend.kill('SIGKILL')
  }
})

test('shows analysis failure in the upload error state and keeps the library empty', async ({
  page,
}) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'rifftrace-e2e-analysis-failure-'))
  const backend = startBackend(dataDir)
  try {
    await waitForHealth()
    await page.route('**/api/projects', async (route) => {
      if (route.request().method() !== 'POST') {
        await route.continue()
        return
      }
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({
          error: { code: 'ANALYSIS_FAILED', message: 'Audio analysis failed.' },
        }),
      })
    })
    await page.goto('/')

    await page.locator('input[type="file"]').setInputFiles({
      name: 'failure.wav',
      mimeType: 'audio/wav',
      buffer: makeWavBuffer(0.5, 220),
    })

    const errorBanner = page.getByTestId('upload-error')
    await expect(errorBanner).toContainText('Audio analysis failed.')
    await expect(errorBanner).toContainText('ANALYSIS_FAILED · HTTP 500')
    await expect(page.getByTestId('upload-retry')).toBeVisible()
    await expect(page.getByText('No projects yet')).toBeVisible()
  } finally {
    await stopBackend(backend)
  }
})

test('shows canonical Note fields, Flags, and an out-of-range warning in the Inspector', async ({
  page,
}) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'rifftrace-e2e-inspector-'))
  const wavPath = join(dataDir, 'flag-source.wav')
  writeFileSync(wavPath, makeWavBuffer(1.0, 220))

  const backend = startBackend(dataDir)
  try {
    await waitForHealth()
    await page.goto('/')

    await page.locator('input[type="file"]').setInputFiles(wavPath)
    await expect(page.getByTestId('editor-title')).toHaveText('flag-source', { timeout: 30_000 })
    await page.getByRole('button', { name: 'Back to Library', exact: true }).click()

    const summaries = await (await page.request.get(`${BACKEND_URL}/api/projects`)).json()
    const projectId = summaries[0].id
    const project = await (
      await page.request.get(`${BACKEND_URL}/api/projects/${projectId}`)
    ).json()
    project.notes = [
      {
        id: 'note_low',
        pitch: 60,
        startBeat: 0,
        durationBeats: 1,
        velocity: 100,
        confidence: 0.25,
        source: 'detected',
        reviewStatus: 'unreviewed',
        editedByUser: false,
        position: { string: 5, fret: 15, locked: false },
        flags: ['low-confidence'],
      },
      {
        id: 'note_out',
        pitch: 24,
        startBeat: 1,
        durationBeats: 1,
        velocity: 100,
        confidence: 0.9,
        source: 'detected',
        reviewStatus: 'unreviewed',
        editedByUser: false,
        position: null,
        flags: ['out-of-range'],
      },
      {
        id: 'note_overlap',
        pitch: 64,
        startBeat: 2,
        durationBeats: 1,
        velocity: 100,
        confidence: 0.8,
        source: 'user',
        reviewStatus: 'confirmed',
        editedByUser: true,
        position: { string: 1, fret: 0, locked: false },
        flags: ['string-overlap'],
      },
    ]
    await page.route(`**/api/projects/${projectId}`, async (route) => {
      if (route.request().method() !== 'GET') {
        await route.continue()
        return
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(project),
      })
    })

    await page.locator(`[data-project-id="${projectId}"]`).click()

    const inspector = page.getByTestId('inspector-panel')
    await expect(inspector).toBeVisible()
    await expect(page.getByTestId('inspector-out-of-range-warning')).toContainText(
      'Some notes are outside the current tuning',
    )
    await expect(
      inspector.locator('[data-testid="flag-badge"][data-flag="low-confidence"]'),
    ).toContainText('Low confidence')
    await expect(
      inspector.locator('[data-testid="flag-badge"][data-flag="out-of-range"]'),
    ).toContainText('Out of range')
    await expect(
      inspector.locator('[data-testid="flag-badge"][data-flag="string-overlap"]'),
    ).toContainText('String overlap')

    const lowRow = inspector.locator('[data-note-id="note_low"]')
    await expect(lowRow).toContainText('C4')
    await expect(lowRow).toContainText('25%')
    await expect(lowRow).toContainText('Detected')
    await expect(lowRow).toContainText('Unreviewed')

    const outRow = inspector.locator('[data-note-id="note_out"]')
    await expect(outRow).toContainText('Unpositioned')
    await expect(outRow).toContainText('90%')

    const overlapRow = inspector.locator('[data-note-id="note_overlap"]')
    await expect(overlapRow).toContainText('E4')
    await expect(overlapRow).toContainText('Added by you')
    await expect(overlapRow).toContainText('Confirmed')
  } finally {
    await stopBackend(backend)
  }
})

test('shows the canonical rejection message and lets the player choose another file', async ({
  page,
}) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'rifftrace-e2e-error-'))
  const backend = startBackend(dataDir)
  try {
    await waitForHealth()
    await page.goto('/')

    await page.locator('input[type="file"]').setInputFiles({
      name: 'notes.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('not audio'),
    })

    const errorBanner = page.getByTestId('upload-error')
    await expect(errorBanner).toContainText(
      'The audio file is unsupported, empty, corrupted, or cannot be decoded.',
    )
    await expect(errorBanner).toContainText('INVALID_AUDIO · HTTP 400')
    await expect(page.getByTestId('upload-retry')).toBeVisible()

    const chooserPromise = page.waitForEvent('filechooser')
    await page.getByTestId('upload-choose-another').click()
    const chooser = await chooserPromise
    await chooser.setFiles({
      name: 'fixed-take.wav',
      mimeType: 'audio/wav',
      buffer: makeWavBuffer(0.5, 330),
    })

    await expect(page.getByTestId('editor-title')).toHaveText('fixed-take', { timeout: 30_000 })
  } finally {
    await stopBackend(backend)
  }
})

test('rejects corrupt, empty, too-large, and too-long audio through the browser UI', async ({
  page,
}) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'rifftrace-e2e-limits-'))
  const backend = startBackend(dataDir)
  try {
    await waitForHealth()
    await page.goto('/')

    const input = page.locator('input[type="file"]')
    const errorBanner = page.getByTestId('upload-error')

    await input.setInputFiles({
      name: 'broken.wav',
      mimeType: 'audio/wav',
      buffer: Buffer.from('not real audio'),
    })
    await expect(errorBanner).toContainText('INVALID_AUDIO · HTTP 400')
    await expect(errorBanner).toContainText(
      'The audio file is unsupported, empty, corrupted, or cannot be decoded.',
    )

    await input.setInputFiles({
      name: 'empty.wav',
      mimeType: 'audio/wav',
      buffer: Buffer.alloc(0),
    })
    await expect(errorBanner).toContainText('INVALID_AUDIO · HTTP 400')

    await input.setInputFiles({
      name: 'huge.wav',
      mimeType: 'audio/wav',
      buffer: Buffer.alloc(25 * 1024 * 1024 + 1),
    })
    await expect(errorBanner).toContainText('AUDIO_TOO_LARGE · HTTP 413')
    await expect(errorBanner).toContainText('Audio files must be 25 MB or smaller.')

    await input.setInputFiles({
      name: 'long.wav',
      mimeType: 'audio/wav',
      buffer: makeWavBuffer(61, 110),
    })
    await expect(errorBanner).toContainText('AUDIO_TOO_LONG · HTTP 413', { timeout: 30_000 })
    await expect(errorBanner).toContainText('Audio must be 60 seconds or shorter.')
  } finally {
    await stopBackend(backend)
  }
})

import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { makeWavBuffer, startBackend, stopBackend, waitForHealth } from './support'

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
    await expect(page.getByTestId('editor-notes')).toHaveText('0')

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

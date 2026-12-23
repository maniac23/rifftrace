import { expect, test, type Page } from '@playwright/test'
import {
  deleteProjectFromLibrary,
  fetchPracticeProjectSnapshot,
  importMidiAndOpenStudioProject,
  openStudioProject,
  startTestBackend,
  stopTestBackend,
  type TestBackend,
} from './support'

let backend: TestBackend

const AUDIO_DURATION_SECONDS = 24
const NOTE_COUNT = 32
const EQ_MIDI_NOTES = Array.from({ length: NOTE_COUNT }, (_, index) => 60 + (index % 12))

test.beforeAll(async () => {
  backend = await startTestBackend()
})

test.afterAll(async () => {
  await stopTestBackend(backend)
})

function trackProjectMutations(page: Page): string[] {
  const mutations: string[] = []
  page.on('request', (request) => {
    const url = request.url()
    if (!url.includes('/api/v2/')) return
    const method = request.method()
    if (method !== 'GET' && method !== 'HEAD') {
      mutations.push(`${method} ${url}`)
    }
  })
  return mutations
}

async function expectStudioNotDirty(page: Page): Promise<void> {
  await expect(page.getByTestId('studio-sync-dirty')).toHaveText('Saved')
}

test('Pocket EQ popover shapes session-only practice audio, resets on bypass/reset and reopen, and is accessible', async ({
  page,
}) => {
  const firstName = 'Pocket EQ Session'
  const secondName = 'Pocket EQ Second Project'
  const firstId = await importMidiAndOpenStudioProject(
    page,
    firstName,
    EQ_MIDI_NOTES,
    AUDIO_DURATION_SECONDS,
  )
  await expect(page.getByTestId('studio-measure-5')).toBeVisible()

  const savedBefore = await fetchPracticeProjectSnapshot(page, firstId)
  expect(JSON.stringify(savedBefore)).not.toMatch(/pocketEq|lowCutHz|midGainDb|highCutHz|bypass/i)
  const mutations = trackProjectMutations(page)

  const trigger = page.getByTestId('studio-eq-trigger')
  const transport = page.getByTestId('studio-transport')
  const popover = page.getByTestId('studio-eq-popover')
  const lowCut = page.getByTestId('studio-eq-low-cut')
  const midGain = page.getByTestId('studio-eq-mid-gain')
  const highCut = page.getByTestId('studio-eq-high-cut')
  const bypass = page.getByRole('switch', { name: 'Bypass Pocket EQ' })

  await expect(transport).toHaveAttribute('data-eq-bypassed', 'false')
  await expect(trigger).toHaveAttribute(
    'aria-label',
    'Pocket EQ: active, low-cut 90 Hz, mid focus +2.5 dB, high-cut 6.5 kHz',
  )

  await trigger.click()
  await expect(popover).toBeVisible()
  await expect(page.locator('label[for="studio-eq-low-cut"]')).toHaveText('Low-cut')
  await expect(page.locator('label[for="studio-eq-mid-gain"]')).toHaveText('Mid focus')
  await expect(page.locator('label[for="studio-eq-high-cut"]')).toHaveText('High-cut')

  await expect(lowCut).toHaveAttribute('min', '0')
  await expect(lowCut).toHaveAttribute('max', '200')
  await expect(lowCut).toHaveAttribute('step', '5')
  await expect(lowCut).toHaveValue('90')
  await expect(lowCut).toHaveAttribute('aria-valuetext', '90 Hz')
  await expect(page.getByTestId('studio-eq-low-cut-value')).toHaveText('90 Hz')

  await expect(midGain).toHaveAttribute('min', '-6')
  await expect(midGain).toHaveAttribute('max', '6')
  await expect(midGain).toHaveAttribute('step', '0.5')
  await expect(midGain).toHaveValue('2.5')
  await expect(midGain).toHaveAttribute('aria-valuetext', '+2.5 dB')
  await expect(page.getByTestId('studio-eq-mid-gain-value')).toHaveText('+2.5 dB')

  await expect(highCut).toHaveAttribute('min', '2500')
  await expect(highCut).toHaveAttribute('max', '12000')
  await expect(highCut).toHaveAttribute('step', '250')
  await expect(highCut).toHaveValue('6500')
  await expect(highCut).toHaveAttribute('aria-valuetext', '6.5 kHz')
  await expect(page.getByTestId('studio-eq-high-cut-value')).toHaveText('6.5 kHz')

  await expect(bypass).toHaveAttribute('aria-checked', 'false')
  await expect(bypass).toHaveText('Active')

  // All three bands are keyboard-adjustable with step and unit semantics.
  await lowCut.focus()
  await page.keyboard.press('ArrowRight')
  await expect(lowCut).toHaveValue('95')
  await expect(lowCut).toHaveAttribute('aria-valuetext', '95 Hz')
  await expect(page.getByTestId('studio-eq-low-cut-value')).toHaveText('95 Hz')

  await midGain.focus()
  await page.keyboard.press('ArrowRight')
  await expect(midGain).toHaveValue('3')
  await expect(midGain).toHaveAttribute('aria-valuetext', '+3.0 dB')
  await expect(page.getByTestId('studio-eq-mid-gain-value')).toHaveText('+3.0 dB')

  await highCut.focus()
  await page.keyboard.press('ArrowLeft')
  await expect(highCut).toHaveValue('6250')
  await expect(highCut).toHaveAttribute('aria-valuetext', '6.25 kHz')
  await expect(page.getByTestId('studio-eq-high-cut-value')).toHaveText('6.25 kHz')
  await expect(trigger).toHaveAttribute(
    'aria-label',
    'Pocket EQ: active, low-cut 95 Hz, mid focus +3.0 dB, high-cut 6.25 kHz',
  )

  // Low-cut at 0 Hz is allowed and represented in the session control.
  await lowCut.focus()
  await page.keyboard.press('Home')
  await expect(lowCut).toHaveValue('0')
  await expect(page.getByTestId('studio-eq-low-cut-value')).toHaveText('0 Hz')
  await page.keyboard.press('ArrowRight')

  // Bypass disables the effect without losing current control values.
  await bypass.click()
  await expect(bypass).toHaveAttribute('aria-checked', 'true')
  await expect(bypass).toHaveText('Bypassed')
  await expect(transport).toHaveAttribute('data-eq-bypassed', 'true')
  await expect(trigger).toHaveAttribute(
    'aria-label',
    'Pocket EQ: bypassed, low-cut 5 Hz, mid focus +3.0 dB, high-cut 6.25 kHz',
  )
  await expect(lowCut).toHaveValue('5')
  await expect(midGain).toHaveValue('3')
  await expect(highCut).toHaveValue('6250')

  // Reset restores the default active curve, including from bypassed state.
  await page.getByTestId('studio-eq-reset').click()
  await expect(bypass).toHaveAttribute('aria-checked', 'false')
  await expect(bypass).toHaveText('Active')
  await expect(transport).toHaveAttribute('data-eq-bypassed', 'false')
  await expect(lowCut).toHaveValue('90')
  await expect(lowCut).toHaveAttribute('aria-valuetext', '90 Hz')
  await expect(midGain).toHaveValue('2.5')
  await expect(midGain).toHaveAttribute('aria-valuetext', '+2.5 dB')
  await expect(highCut).toHaveValue('6500')
  await expect(highCut).toHaveAttribute('aria-valuetext', '6.5 kHz')
  await expect(trigger).toHaveAttribute(
    'aria-label',
    'Pocket EQ: active, low-cut 90 Hz, mid focus +2.5 dB, high-cut 6.5 kHz',
  )

  // Only one transport popover is open at a time, and Escape closes EQ returning focus.
  await page.getByTestId('studio-loop-trigger').click()
  await expect(page.getByTestId('studio-loop-popover')).toBeVisible()
  await expect(popover).toHaveCount(0)

  await page.getByTestId('studio-eq-trigger').click()
  await expect(popover).toBeVisible()
  await expect(page.getByTestId('studio-loop-popover')).toHaveCount(0)

  await page.getByTestId('studio-speed-trigger').click()
  await expect(page.getByTestId('studio-speed-popover')).toBeVisible()
  await expect(popover).toHaveCount(0)

  await page.getByTestId('studio-eq-trigger').click()
  await expect(popover).toBeVisible()
  await expect(page.getByTestId('studio-speed-popover')).toHaveCount(0)

  await page.getByTestId('studio-sync-popover-trigger').click()
  await expect(page.getByTestId('studio-sync-popover')).toBeVisible()
  await expect(popover).toHaveCount(0)

  await page.getByTestId('studio-eq-trigger').click()
  await expect(popover).toBeVisible()
  await expect(page.getByTestId('studio-sync-popover')).toHaveCount(0)

  await page.keyboard.press('Escape')
  await expect(popover).toHaveCount(0)
  await expect(trigger).toBeFocused()

  // Session-only changes never dirty, persist, or write project data.
  await trigger.click()
  await lowCut.focus()
  await page.keyboard.press('ArrowRight')
  await bypass.click()
  await page.keyboard.press('Escape')
  await expectStudioNotDirty(page)
  expect(mutations).toEqual([])
  expect(await fetchPracticeProjectSnapshot(page, firstId)).toEqual(savedBefore)

  // Reopening resets to the default active curve.
  await page.getByTestId('back-to-library').click()
  await expect(page.getByTestId('studio-desk')).toHaveCount(0)
  await openStudioProject(page, firstName)
  await expect(transport).toHaveAttribute('data-eq-bypassed', 'false')
  await expect(trigger).toHaveAttribute(
    'aria-label',
    'Pocket EQ: active, low-cut 90 Hz, mid focus +2.5 dB, high-cut 6.5 kHz',
  )
  await trigger.click()
  await expect(lowCut).toHaveAttribute('aria-valuetext', '90 Hz')
  await expect(midGain).toHaveAttribute('aria-valuetext', '+2.5 dB')
  await expect(highCut).toHaveAttribute('aria-valuetext', '6.5 kHz')
  await expect(bypass).toHaveAttribute('aria-checked', 'false')
  await page.keyboard.press('Escape')

  // Switching projects also starts each project with default Pocket EQ values.
  await page.getByTestId('back-to-library').click()
  await importMidiAndOpenStudioProject(
    page,
    secondName,
    EQ_MIDI_NOTES,
    AUDIO_DURATION_SECONDS,
  )
  await expect(trigger).toHaveAttribute(
    'aria-label',
    'Pocket EQ: active, low-cut 90 Hz, mid focus +2.5 dB, high-cut 6.5 kHz',
  )
  await trigger.click()
  await lowCut.focus()
  await page.keyboard.press('ArrowRight')
  await expect(lowCut).toHaveValue('95')
  await page.keyboard.press('Escape')

  await page.getByTestId('back-to-library').click()
  await openStudioProject(page, firstName)
  await expect(trigger).toHaveAttribute(
    'aria-label',
    'Pocket EQ: active, low-cut 90 Hz, mid focus +2.5 dB, high-cut 6.5 kHz',
  )
  expect(await fetchPracticeProjectSnapshot(page, firstId)).toEqual(savedBefore)

  await page.getByTestId('back-to-library').click()
  await deleteProjectFromLibrary(page, secondName)
  await deleteProjectFromLibrary(page, firstName)
})

import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import type { Project } from '../../app/lib/schemas'
import {
  BACKEND_URL,
  expectMinimumPointerTargets,
  expectScoreRefreshed,
  expectScoreUnchanged,
  makeWavBuffer,
  replaceProjectNotes,
  scoreMarkup,
  startBackend,
  stopBackend,
  waitForHealth,
  waitForScoreRendered,
} from './support'

test('manages quantization settings and confirms snapping from the Command Bar', async ({
  page,
}) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'rifftrace-e2e-quantization-'))
  const wavPath = join(dataDir, 'quantization-fixture.wav')
  writeFileSync(wavPath, makeWavBuffer(1.0, 220))
  const backend = startBackend(dataDir)

  try {
    await waitForHealth()
    await page.goto('/')

    await page.locator('input[type="file"]').setInputFiles(wavPath)
    await expect(page.getByTestId('editor-title')).toHaveText('quantization-fixture', {
      timeout: 30_000,
    })

    const summariesResponse = await page.request.get(`${BACKEND_URL}/api/projects`)
    const summaries = (await summariesResponse.json()) as Array<{ id: string }>
    const projectId = summaries[0]?.id
    expect(projectId).toBeTruthy()

    const autoSelectedProject = (await (
      await page.request.get(`${BACKEND_URL}/api/projects/${projectId}`)
    ).json()) as Project
    expect(autoSelectedProject.quantization).toEqual({ enabled: true, grid: '1/8' })
    await expect(page.getByTestId('editor-quantization')).toContainText('On · 1/8 grid')

    const overrideResponse = await page.request.patch(
      `${BACKEND_URL}/api/projects/${projectId}`,
      { data: { quantization: { enabled: true, grid: '1/16' } } },
    )
    expect(overrideResponse.ok(), await overrideResponse.text()).toBe(true)
    const baselineProject = await replaceProjectNotes(page, projectId, [
      { pitch: 64, startBeat: 0.25, durationBeats: 0.25 },
      { pitch: 60, startBeat: 3.75, durationBeats: 0.25 },
    ])
    expect(baselineProject.quantization).toEqual({ enabled: true, grid: '1/16' })
    expect(baselineProject.notes).toHaveLength(2)
    expect(baselineProject.measures).toHaveLength(1)

    await page.reload()
    await page.locator(`[data-project-id="${projectId}"]`).click()
    await expect(page.getByTestId('editor-title')).toHaveText('quantization-fixture')

    const viewport = page.getByTestId('tablature-viewport')
    await waitForScoreRendered(viewport, 1)

    const header = page.locator('header')
    await expectMinimumPointerTargets(header)

    const trigger = page.getByTestId('quantization-menu-trigger')
    await expect(trigger).toBeVisible()
    await expect(trigger).toContainText('On · 1/16')
    await trigger.click()

    const menu = page.getByTestId('quantization-menu')
    await expect(menu).toBeVisible()
    const enableSwitch = menu.getByRole('switch', { name: 'Enable quantization' })
    const gridSelect = menu.getByLabel('Grid')
    const preview = menu.getByTestId('quantization-preview')
    await expect(enableSwitch).toHaveAttribute('aria-checked', 'true')
    await expect(gridSelect).toHaveValue('1/16')
    await expect(gridSelect.locator('option')).toHaveText([
      '1/16 grid · 0.25 beat',
      '1/8 grid · 0.5 beat',
      '1/8T grid · 1/3 beat',
      '1/16T grid · 1/6 beat',
    ])
    await expect(preview).toContainText('0 notes affected on the 1/16 grid · 0 starts / 0 durations')
    await expect(page.getByTestId('editor-quantization')).toContainText('On · 1/16 grid')
    const scoreBeforeGridChange = await scoreMarkup(viewport)

    await gridSelect.selectOption('1/8')
    await expect(trigger).toContainText('On · 1/8')
    await expect(gridSelect).toHaveValue('1/8')
    await expect(preview).toContainText('2 notes affected on the 1/8 grid · 2 starts / 2 durations')
    await expect(preview).toContainText('Timing uses the 1/8 grid. Changing it needs confirmation.')
    await expect(page.getByTestId('editor-quantization')).toContainText('On · 1/8 grid')
    await expectScoreRefreshed(viewport, scoreBeforeGridChange)

    const afterGridChange = (await (
      await page.request.get(`${BACKEND_URL}/api/projects/${projectId}`)
    ).json()) as Project
    expect(afterGridChange.quantization).toEqual({ enabled: true, grid: '1/8' })
    expect(afterGridChange.notes).toEqual(baselineProject.notes)
    expect(afterGridChange.measures).toEqual(baselineProject.measures)
    expect(Date.parse(afterGridChange.updatedAt)).toBeGreaterThan(
      Date.parse(baselineProject.updatedAt),
    )

    const scoreBeforeConfirm = await scoreMarkup(viewport)
    await menu.getByTestId('quantization-quantize').click()
    const confirmDialog = page.getByTestId('quantize-dialog')
    await expect(confirmDialog).toBeVisible()
    await expect(confirmDialog.getByRole('heading')).toHaveText('Quantize timing to 1/8?')
    await expect(page.getByTestId('quantize-preview')).toContainText(
      '2 notes will snap to the 1/8 grid: 2 starts and 2 durations move. Pitches stay the same, and any automatic string and fret choices are made again.',
    )

    await page.getByTestId('quantization-cancel').click()
    await expect(confirmDialog).toHaveCount(0)
    await expect(menu).toBeVisible()
    const afterCancel = (await (
      await page.request.get(`${BACKEND_URL}/api/projects/${projectId}`)
    ).json()) as Project
    expect(afterCancel).toEqual(afterGridChange)
    await expectScoreUnchanged(viewport, scoreBeforeConfirm)

    await menu.getByTestId('quantization-quantize').click()
    await expect(confirmDialog).toBeVisible()
    await expect(page.getByTestId('quantize-preview')).toContainText(
      '2 notes will snap to the 1/8 grid: 2 starts and 2 durations move.',
    )
    await page.getByTestId('quantization-confirm').click()
    await expect(confirmDialog).toHaveCount(0)
    const status = menu.getByRole('status')
    await expect(status).toBeVisible()
    await expect(status).toContainText('Quantized to 1/8 grid')
    await expect(status).toContainText('2 starts and 2 durations snapped across 2 notes')
    await expect(page.getByTestId('editor-quantization')).toContainText('On · 1/8 grid')
    await expect(page.getByTestId('editor-measures')).toHaveText('2')
    await expectScoreUnchanged(viewport, scoreBeforeConfirm)

    const afterQuantize = (await (
      await page.request.get(`${BACKEND_URL}/api/projects/${projectId}`)
    ).json()) as Project
    expect(afterQuantize.quantization).toEqual({ enabled: true, grid: '1/8' })
    const snappedByPitch = new Map(
      afterQuantize.notes.map((note) => [note.pitch, { start: note.startBeat, duration: note.durationBeats }]),
    )
    expect(snappedByPitch.get(64)).toEqual({ start: 0.5, duration: 0.5 })
    expect(snappedByPitch.get(60)).toEqual({ start: 4, duration: 0.5 })
    expect(afterQuantize.notes.every((note) => note.position !== null)).toBe(true)
    expect(afterQuantize.measures).toHaveLength(2)
    expect(afterQuantize.measures[0]).toEqual({ index: 0, startBeat: 0, durationBeats: 4 })
    expect(Date.parse(afterQuantize.updatedAt)).toBeGreaterThan(
      Date.parse(afterGridChange.updatedAt),
    )

    await enableSwitch.click()
    await expect(enableSwitch).toHaveAttribute('aria-checked', 'false')
    await expect(trigger).toContainText('Off · 1/8')
    await expect(preview).toContainText('Timing is unsnapped. Nothing moves until you confirm Quantize.')
    await expect(page.getByTestId('editor-quantization')).toContainText('Off · 1/8 grid')

    const afterDisable = (await (
      await page.request.get(`${BACKEND_URL}/api/projects/${projectId}`)
    ).json()) as Project
    expect(afterDisable.quantization).toEqual({ enabled: false, grid: '1/8' })
    expect(afterDisable.notes).toEqual(afterQuantize.notes)
    expect(afterDisable.measures).toEqual(afterQuantize.measures)

    await enableSwitch.click()
    await expect(enableSwitch).toHaveAttribute('aria-checked', 'true')
    await expect(trigger).toContainText('On · 1/8')
    const afterReenable = (await (
      await page.request.get(`${BACKEND_URL}/api/projects/${projectId}`)
    ).json()) as Project
    expect(afterReenable.quantization).toEqual({ enabled: true, grid: '1/8' })
    expect(afterReenable.notes).toEqual(afterQuantize.notes)

    await gridSelect.selectOption('1/8T')
    await expect(gridSelect).toHaveValue('1/8T')
    await expect(trigger).toContainText('On · 1/8T')
    await expect(preview).toContainText(
      '2 notes affected on the 1/8T grid · 1 start / 2 durations',
    )
    await expect(preview).toContainText(
      'Timing uses the 1/8T grid. Changing it needs confirmation.',
    )
    await expect(page.getByTestId('editor-quantization')).toContainText('On · 1/8T grid')
    const beforeTripletQuantize = (await (
      await page.request.get(`${BACKEND_URL}/api/projects/${projectId}`)
    ).json()) as Project
    expect(beforeTripletQuantize.quantization).toEqual({ enabled: true, grid: '1/8T' })
    expect(beforeTripletQuantize.notes).toEqual(afterQuantize.notes)

    await menu.getByTestId('quantization-quantize').click()
    await expect(confirmDialog).toBeVisible()
    await expect(confirmDialog.getByRole('heading')).toHaveText('Quantize timing to 1/8T?')
    await expect(page.getByTestId('quantize-preview')).toContainText(
      '2 notes will snap to the 1/8T grid: 1 start and 2 durations move. Pitches stay the same, and any automatic string and fret choices are made again.',
    )
    await page.getByTestId('quantization-confirm').click()
    await expect(confirmDialog).toHaveCount(0)
    await expect(menu.getByRole('status')).toContainText('Quantized to 1/8T grid')
    await expect(menu.getByRole('status')).toContainText(
      '1 start and 2 durations snapped across 2 notes',
    )

    const afterTripletQuantize = (await (
      await page.request.get(`${BACKEND_URL}/api/projects/${projectId}`)
    ).json()) as Project
    expect(afterTripletQuantize.quantization).toEqual({ enabled: true, grid: '1/8T' })
    const tripletByPitch = new Map(
      afterTripletQuantize.notes.map((note) => [
        note.pitch,
        { start: note.startBeat, duration: note.durationBeats },
      ]),
    )
    expect(tripletByPitch.get(64)!.start).toBeCloseTo(2 / 3, 10)
    expect(tripletByPitch.get(64)!.duration).toBeCloseTo(2 / 3, 10)
    expect(tripletByPitch.get(60)!.start).toBeCloseTo(4, 10)
    expect(tripletByPitch.get(60)!.duration).toBeCloseTo(2 / 3, 10)

    await gridSelect.selectOption('1/16T')
    await expect(gridSelect).toHaveValue('1/16T')
    await expect(preview).toContainText(
      '0 notes affected on the 1/16T grid · 0 starts / 0 durations',
    )
    const afterSixteenthTripletSelect = (await (
      await page.request.get(`${BACKEND_URL}/api/projects/${projectId}`)
    ).json()) as Project
    expect(afterSixteenthTripletSelect.quantization).toEqual({
      enabled: true,
      grid: '1/16T',
    })
    expect(afterSixteenthTripletSelect.notes).toEqual(afterTripletQuantize.notes)
  } finally {
    await stopBackend(backend)
  }
})

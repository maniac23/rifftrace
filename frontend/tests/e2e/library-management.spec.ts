import { existsSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import {
  BACKEND_URL,
  makeWavBuffer,
  startBackend,
  stopBackend,
  waitForHealth,
} from './support'

async function uploadAndReturnToLibrary(
  page: Page,
  name: string,
  frequency: number,
): Promise<void> {
  await page.locator('input[type="file"]').setInputFiles({
    name,
    mimeType: 'audio/wav',
    buffer: makeWavBuffer(1, frequency),
  })
  await expect(page.getByTestId('editor-title')).toHaveText(name.replace(/\.wav$/, ''), {
    timeout: 30_000,
  })
  await page.getByRole('button', { name: 'Back to Library', exact: true }).click()
  await expect(page.getByTestId('project-list')).toBeVisible()
}

test('searches, renames with validation, reorders, persists, and updates the editor title', async ({
  page,
  request,
}) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'rifftrace-e2e-rename-'))
  const backend = startBackend(dataDir)
  try {
    await waitForHealth()
    await page.goto('/')

    await uploadAndReturnToLibrary(page, 'alpha-take.wav', 220)
    await uploadAndReturnToLibrary(page, 'beta-take.wav', 330)
    await expect(page.getByTestId('project-list').locator('article')).toHaveCount(2)

    const search = page.getByTestId('project-search')
    const list = page.getByTestId('project-list')
    const alphaCard = list.locator('article').filter({ hasText: 'alpha-take' })
    const betaCard = list.locator('article').filter({ hasText: 'beta-take' })

    await search.fill('alpha-take')
    await expect(alphaCard).toBeVisible()
    await expect(betaCard).toHaveCount(0)

    await search.fill('beta-take.wav')
    await expect(betaCard).toBeVisible()
    await expect(alphaCard).toHaveCount(0)

    await search.fill('Standard E')
    await expect(list.locator('article')).toHaveCount(2)

    await search.fill('WAV')
    await expect(list.locator('article')).toHaveCount(2)

    await search.fill('no-such-riff')
    await expect(page.getByText('No matching projects')).toBeVisible()
    await expect(page.getByText('No projects yet')).toHaveCount(0)
    await page.getByTestId('search-clear').click()
    await expect(search).toHaveValue('')
    await expect(list.locator('article')).toHaveCount(2)
    await expect(page.getByTestId('search-clear')).toHaveCount(0)

    const before = (await (await request.get(`${BACKEND_URL}/api/projects`)).json()) as Array<{
      id: string
      title: string
      updatedAt: string
    }>
    const alphaBefore = before.find((project) => project.title === 'alpha-take')
    expect(alphaBefore).toBeDefined()

    await page.getByRole('button', { name: 'Rename alpha-take' }).click()
    const renameDialog = page.getByTestId('rename-dialog')
    const renameInput = page.getByTestId('rename-input')
    await expect(renameDialog).toBeVisible()
    await expect(renameInput).toHaveValue('alpha-take')
    await expect(renameInput).toBeFocused()

    await renameInput.fill('   ')
    await page.getByTestId('rename-submit').click()
    await expect(page.getByTestId('rename-validation')).toHaveText('Enter a project title.')
    await expect(renameDialog).toBeVisible()

    await renameInput.fill('x'.repeat(81))
    await page.getByTestId('rename-submit').click()
    await expect(page.getByTestId('rename-validation')).toHaveText(
      'Title must be 80 characters or fewer.',
    )
    await expect(renameDialog).toBeVisible()

    await renameInput.fill('  Renamed take  ')
    await page.getByTestId('rename-submit').click()
    await expect(renameDialog).toBeHidden()
    await expect(list.locator('article').first()).toContainText('Renamed take')
    const renamedCard = list.locator('article').filter({ hasText: 'Renamed take' })
    await expect(renamedCard.locator('[data-project-id]')).toHaveAttribute(
      'aria-label',
      'Open Renamed take',
    )
    await expect(renamedCard).toContainText('alpha-take.wav · WAV')
    await expect(renamedCard).toContainText('Standard E')
    await expect(renamedCard).toContainText('0 notes')
    await expect(renamedCard).toContainText('BPM')
    await expect(renamedCard).toContainText('s')

    const projectsResponse = await request.get(`${BACKEND_URL}/api/projects`)
    const projects = (await projectsResponse.json()) as Array<{
      id: string
      title: string
      updatedAt: string
    }>
    expect(projects.map((project) => project.title)).toEqual(['Renamed take', 'beta-take'])
    const alphaAfter = projects.find((project) => project.id === alphaBefore?.id)
    expect(alphaAfter?.updatedAt > (alphaBefore?.updatedAt ?? '')).toBe(true)

    await page.locator(`[data-project-id="${alphaBefore?.id}"]`).click()
    await expect(page.getByTestId('editor-title')).toHaveText('Renamed take')

    await page.reload()
    await expect(page.getByTestId('project-list').locator('article').first()).toContainText(
      'Renamed take',
    )
  } finally {
    await stopBackend(backend)
  }
})

test('requires confirmation, allows cancellation, and permanently deletes project assets', async ({
  page,
  request,
}) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'rifftrace-e2e-delete-'))
  const backend = startBackend(dataDir)
  try {
    await waitForHealth()
    await page.goto('/')

    await uploadAndReturnToLibrary(page, 'delete-me.wav', 220)
    const openButton = page.locator('[data-project-id]').first()
    const projectId = await openButton.getAttribute('data-project-id')
    expect(projectId).toBeTruthy()
    const projectDir = join(dataDir, 'projects', projectId ?? '')
    expect(existsSync(join(projectDir, 'source.wav'))).toBe(true)

    const deleteButton = page.getByRole('button', { name: 'Delete delete-me' })
    await deleteButton.click()
    const deleteDialog = page.getByTestId('delete-dialog')
    await expect(deleteDialog).toBeVisible()
    await expect(deleteDialog).toContainText('Delete this project?')
    await expect(deleteDialog).toContainText(
      '“delete-me” and its audio file will be permanently deleted. This can\'t be undone.',
    )
    expect((await request.get(`${BACKEND_URL}/api/projects/${projectId}`)).status()).toBe(200)

    await page.keyboard.press('Escape')
    await expect(deleteDialog).toBeHidden()
    await expect(deleteButton).toBeFocused()
    await expect(openButton).toBeVisible()

    await deleteButton.click()
    await page.getByTestId('delete-cancel').click()
    await expect(deleteDialog).toBeHidden()
    await expect(openButton).toBeVisible()
    expect((await request.get(`${BACKEND_URL}/api/projects/${projectId}`)).status()).toBe(200)

    await deleteButton.click()
    await page.getByTestId('delete-confirm').click()
    await expect(deleteDialog).toBeHidden()
    await expect(page.getByText('No projects yet')).toBeVisible()
    await expect(page.getByText('No matching projects')).toHaveCount(0)
    await expect(page.getByRole('button', { name: /undo/i })).toHaveCount(0)
    expect(existsSync(projectDir)).toBe(false)

    const missing = await request.get(`${BACKEND_URL}/api/projects/${projectId}`)
    expect(missing.status()).toBe(404)
    expect(await missing.json()).toEqual({
      error: { code: 'PROJECT_NOT_FOUND', message: 'Project not found.' },
    })
    expect(await (await request.get(`${BACKEND_URL}/api/projects`)).json()).toEqual([])

    await page.reload()
    await expect(page.getByText('No projects yet')).toBeVisible()
  } finally {
    await stopBackend(backend)
  }
})

test('shows actionable API and network errors without corrupting the project list', async ({
  page,
  request,
}) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'rifftrace-e2e-errors-'))
  let backend = startBackend(dataDir)
  try {
    await waitForHealth()
    await page.goto('/')

    await uploadAndReturnToLibrary(page, 'keep-me.wav', 220)
    const card = page.locator('[data-project-id]').first()
    const projectId = await card.getAttribute('data-project-id')

    await page.route('**/api/projects/*', async (route) => {
      if (route.request().method() === 'PATCH') {
        await route.fulfill({
          status: 404,
          contentType: 'application/json',
          body: JSON.stringify({
            error: { code: 'PROJECT_NOT_FOUND', message: 'Project not found.' },
          }),
        })
        return
      }
      await route.continue()
    })
    await page.getByRole('button', { name: 'Rename keep-me' }).click()
    await page.getByTestId('rename-input').fill('Missing project')
    await page.getByTestId('rename-submit').click()
    const renameError = page.getByTestId('rename-error')
    await expect(renameError).toContainText('Project not found.')
    await expect(renameError).toContainText('PROJECT_NOT_FOUND · HTTP 404')
    await expect(renameError).toContainText('Refresh Library')
    await page.getByTestId('rename-cancel').click()
    await expect(page.getByTestId('rename-dialog')).toBeHidden()
    await expect(card).toContainText('keep-me')
    await page.unroute('**/api/projects/*')

    await page.route('**/api/projects/*', async (route) => {
      if (route.request().method() === 'DELETE') {
        await route.fulfill({
          status: 404,
          contentType: 'application/json',
          body: JSON.stringify({
            error: { code: 'PROJECT_NOT_FOUND', message: 'Project not found.' },
          }),
        })
        return
      }
      await route.continue()
    })
    await page.getByRole('button', { name: 'Delete keep-me' }).click()
    await page.getByTestId('delete-confirm').click()
    const deleteError = page.getByTestId('delete-error')
    await expect(deleteError).toContainText('Project not found.')
    await expect(deleteError).toContainText('PROJECT_NOT_FOUND · HTTP 404')
    await page.getByTestId('delete-cancel').click()
    await expect(page.getByTestId('delete-dialog')).toBeHidden()
    await expect(card).toContainText('keep-me')
    await page.unroute('**/api/projects/*')

    await stopBackend(backend)

    await page.getByRole('button', { name: 'Rename keep-me' }).click()
    await page.getByTestId('rename-input').fill('Offline rename')
    await page.getByTestId('rename-submit').click()
    await expect(renameError).toContainText(
      'Could not reach the RiffTrace server. Check that it is running and try again.',
    )
    await page.getByTestId('rename-cancel').click()
    await expect(page.getByTestId('rename-dialog')).toBeHidden()
    await expect(card).toContainText('keep-me')
    await expect(card).not.toContainText('Offline rename')

    await page.getByRole('button', { name: 'Delete keep-me' }).click()
    await page.getByTestId('delete-confirm').click()
    await expect(deleteError).toContainText(
      'Could not reach the RiffTrace server. Check that it is running and try again.',
    )
    await page.getByTestId('delete-cancel').click()
    await expect(page.getByTestId('delete-dialog')).toBeHidden()
    await expect(card).toContainText('keep-me')

    backend = startBackend(dataDir)
    await waitForHealth()
    const persisted = await request.get(`${BACKEND_URL}/api/projects/${projectId}`)
    expect(persisted.status()).toBe(200)
    expect(((await persisted.json()) as { title: string }).title).toBe('keep-me')
    await page.reload()
    await expect(page.locator('[data-project-id]').first()).toContainText('keep-me')
  } finally {
    await stopBackend(backend)
  }
})

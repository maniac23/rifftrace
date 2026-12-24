import { expect, test } from '@playwright/test'
import { makeMidiBuffer, makeWavBuffer } from '../e2e/support'

const TOKEN_META_SELECTOR = 'meta[name="rifftrace-api-token"]'
const TOKEN_HEADER = 'X-RiffTrace-Token'

test('serves the generated app and token-guarded API from one local origin', async ({ page }) => {
  const prodUrl = process.env.RIFFTRACE_PROD_URL
  if (!prodUrl) throw new Error('RIFFTRACE_PROD_URL is required')
  const origin = new URL(prodUrl).origin
  const requestUrls: string[] = []
  const pageErrors: string[] = []
  const audioResponseStatuses: number[] = []
  page.on('request', (request) => {
    requestUrls.push(request.url())
  })
  page.on('response', (response) => {
    if (response.url().includes('/api/v2/projects/') && response.url().includes('/audio')) {
      audioResponseStatuses.push(response.status())
    }
  })
  page.on('pageerror', (error) => {
    pageErrors.push(error.message)
  })

  const indexResponse = await page.request.get(`${origin}/`)
  expect(indexResponse.status()).toBe(200)
  expect(indexResponse.headers()['cache-control']).toBe('no-store')
  const indexHtml = await indexResponse.text()
  expect(indexHtml).toContain('<meta name="rifftrace-api-token" content="')
  expect(indexHtml).not.toContain('127.0.0.1:8000')
  expect(indexHtml).not.toContain('127.0.0.1:8123')

  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Library', level: 1 })).toBeVisible()
  const token = await page.locator(TOKEN_META_SELECTOR).getAttribute('content')
  if (!token) throw new Error('Served bootstrap token meta tag is empty')

  for (const assetPath of [
    '/font/Bravura.woff2',
    '/soundfont/sonivox.sf2',
    '/worklets/safety-limiter.js',
  ]) {
    const assetResponse = await page.request.get(`${origin}${assetPath}`)
    expect(assetResponse.status(), assetPath).toBe(200)
  }

  const unauthorized = await page.request.get(`${origin}/api/v2/projects`)
  expect(unauthorized.status()).toBe(401)
  expect((await unauthorized.json()).error.code).toBe('AUTH_REQUIRED')

  const authorized = await page.request.get(`${origin}/api/v2/projects`, {
    headers: { [TOKEN_HEADER]: token },
  })
  expect(authorized.status()).toBe(200)

  const crossOrigin = await page.request.get(`${origin}/api/v2/projects`, {
    headers: { Origin: 'http://evil.test', [TOKEN_HEADER]: token },
  })
  expect(crossOrigin.status()).toBe(403)
  const crossOriginText = await crossOrigin.text()
  expect(JSON.parse(crossOriginText).error.code).toBe('INVALID_ORIGIN')
  expect(crossOriginText).not.toContain(token)

  await page.getByTestId('new-project-button').click()
  await expect(page.getByTestId('import-dialog')).toBeVisible()
  await page.getByTestId('import-name-input').fill('Production Smoke')
  await page.getByTestId('import-audio-input').setInputFiles({
    name: 'prod-smoke.wav',
    mimeType: 'audio/wav',
    buffer: makeWavBuffer(2, 220),
  })
  await page.getByTestId('import-tab-input').setInputFiles({
    name: 'prod-smoke.mid',
    mimeType: 'audio/midi',
    buffer: makeMidiBuffer(),
  })
  await page.getByTestId('import-tuning-select').selectOption('standard')
  await page.getByTestId('import-preview-button').click()
  await expect(page.getByTestId('import-preview')).toBeVisible()
  await page.getByTestId('import-confirm-mapping').check()
  await page.getByTestId('import-commit-button').click()
  await expect(page.getByTestId('import-dialog')).toBeHidden()

  const card = page.locator('[data-project-id]').filter({ hasText: 'Production Smoke' }).first()
  await expect(card).toBeVisible()
  const projectId = await card.getAttribute('data-project-id')
  expect(projectId).toBeTruthy()

  await card.click()
  await expect(page.getByTestId('studio-desk')).toBeVisible()
  await expect(page.getByTestId('command-bar-project-name')).toHaveText('Production Smoke')
  await expect(page.getByTestId('studio-score-loading')).toHaveCount(0)

  await page.getByTestId('studio-transport-play').click()
  await expect(page.getByTestId('studio-source-time')).not.toHaveText('0:00.00')
  await page.getByTestId('studio-transport-stop').click()
  expect(audioResponseStatuses).toContain(200)

  const createdProject = await page.request.get(`${origin}/api/v2/projects/${projectId}`, {
    headers: { [TOKEN_HEADER]: token },
  })
  expect(createdProject.status()).toBe(200)
  expect((await createdProject.json()).name).toBe('Production Smoke')

  await page.getByTestId('command-bar-delete-project').click()
  await expect(page.getByTestId('delete-dialog')).toBeVisible()
  await page.getByTestId('delete-confirm').click()
  await expect(page.getByTestId('studio-desk')).toHaveCount(0)
  await expect(card).toHaveCount(0)
  const deletedProject = await page.request.get(`${origin}/api/v2/projects/${projectId}`, {
    headers: { [TOKEN_HEADER]: token },
  })
  expect(deletedProject.status()).toBe(404)

  expect(pageErrors).toEqual([])
  const externalUrls = requestUrls.filter((url) => {
    if (url.startsWith('data:') || url.startsWith('blob:')) return false
    return new URL(url).origin !== origin
  })
  expect(externalUrls).toEqual([])
  expect(requestUrls.some((url) => url.includes(':3123') || url.includes(':8123'))).toBe(false)
})

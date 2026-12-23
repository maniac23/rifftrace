import { expect, test, type Locator, type Page } from '@playwright/test'
import { THEME_STORAGE_KEY } from '../../app/lib/constants'
import {
  expectFieldDeskChromeAbsent,
  importAndOpenStudioProject,
  readFieldDeskTokens,
  startTestBackend,
  stopTestBackend,
  type TestBackend,
} from './support'

let backend: TestBackend

test.beforeAll(async () => {
  backend = await startTestBackend()
})

test.afterAll(async () => {
  await stopTestBackend(backend)
})

async function recordBootTheme(page: Page): Promise<void> {
  await page.addInitScript(() => {
    document.addEventListener('readystatechange', () => {
      if (document.readyState === 'interactive') {
        document.documentElement.dataset.bootTheme =
          document.documentElement.getAttribute('data-theme') ?? 'missing'
      }
    })
  })
}

async function readVisibleFocus(
  locator: Locator,
  expectedOutlineColor: string,
): Promise<{
  outlineStyle: string
  outlineWidth: string
  outlineColor: string
}> {
  await expect
    .poll(() => locator.evaluate((element) => getComputedStyle(element).outlineColor))
    .toBe(expectedOutlineColor)
  const locatorStyle = await locator.evaluate((element) => {
    const style = getComputedStyle(element)
    return {
      outlineStyle: style.outlineStyle,
      outlineWidth: style.outlineWidth,
      outlineColor: style.outlineColor,
    }
  })
  expect(locatorStyle.outlineStyle).toBe('solid')
  expect(Number.parseFloat(locatorStyle.outlineWidth)).toBeGreaterThanOrEqual(2)
  return locatorStyle
}

async function readHardwareFocus(page: Page): Promise<{
  outlineStyle: string
  outlineWidth: string
  outlineColor: string
  backgroundColor: string
  color: string
}> {
  await page.evaluate(() => {
    document.getElementById('field-desk-probe-before')?.remove()
    document.getElementById('field-desk-hardware-probe')?.remove()
    const before = document.createElement('button')
    before.id = 'field-desk-probe-before'
    before.type = 'button'
    before.textContent = 'Probe before'
    const probe = document.createElement('button')
    probe.id = 'field-desk-hardware-probe'
    probe.type = 'button'
    probe.className = 'rt-on-hardware'
    probe.textContent = 'Hardware probe'
    document.body.append(before, probe)
  })
  await page.locator('#field-desk-probe-before').focus()
  await page.keyboard.press('Tab')
  const probe = page.locator('#field-desk-hardware-probe')
  await expect(probe).toBeFocused()
  const probeStyle = await probe.evaluate((element) => {
    const style = getComputedStyle(element)
    return {
      outlineStyle: style.outlineStyle,
      outlineWidth: style.outlineWidth,
      outlineColor: style.outlineColor,
      backgroundColor: style.backgroundColor,
      color: style.color,
    }
  })
  await page.evaluate(() => {
    document.getElementById('field-desk-probe-before')?.remove()
    document.getElementById('field-desk-hardware-probe')?.remove()
  })
  expect(probeStyle.outlineStyle).toBe('solid')
  expect(Number.parseFloat(probeStyle.outlineWidth)).toBeGreaterThanOrEqual(2)
  return probeStyle
}

test('defaults to Field Desk light, wins with saved preference, and preserves pre-paint theme and tokens', async ({
  page,
}) => {
  await recordBootTheme(page)
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible()

  const html = page.locator('html')
  await expect(html).toHaveAttribute('data-theme', 'light')
  await expect(html).toHaveAttribute('data-boot-theme', 'light')
  await expect(page.locator('meta[name="color-scheme"]')).toHaveAttribute('content', 'light dark')
  await expect(html).toHaveCSS('color-scheme', 'light')

  const lightTokens = await readFieldDeskTokens(page)
  expect(lightTokens).toMatchObject({
    canvas: '#ece8df',
    surfaceDefault: '#f4f0e8',
    surfaceOverlay: '#f8f4ec',
    surfaceSunken: '#e4ded4',
    borderDefault: '#857d70',
    textMuted: '#686156',
    accent: '#933310',
    accentFill: '#f05a24',
    accentFillHover: '#ff6f3b',
    onAccent: '#17130f',
    focus: '#171614',
    focusOnHardware: '#ffb48f',
    hardware: '#171614',
    hardwareRaised: '#26231f',
    hardwareOverlay: '#34302a',
    borderHardware: '#3a342d',
    borderHardwareSubtle: '#2b2722',
    textOnHardware: '#f2eee5',
    textOnHardwareMuted: '#ada598',
    scoreSurface: '#f8f4ec',
    scoreInk: '#171614',
    scoreLine: '#8f8779',
    scoreCursor: '#c23d12',
    flagOutBase: '#a3281f',
    flagOutText: '#a3281f',
    fontUi: "'helvetica neue', helvetica, arial, sans-serif",
    fontMono: "'sf mono', ui-monospace, 'cascadia mono', menlo, monospace",
    radiusXs: '2px',
    radiusSm: '3px',
    radiusMd: '4px',
    radiusLg: '5px',
    space1: '4px',
    space2: '8px',
    space3: '12px',
    space4: '16px',
    space6: '24px',
    space8: '32px',
    space12: '48px',
    motionFast: '120ms',
    motionCollapse: '280ms',
  })

  const typography = await page.evaluate(() => {
    const bodyStyle = getComputedStyle(document.body)
    const label = document.querySelector('.rt-field-label')
    const labelStyle = label ? getComputedStyle(label) : null
    return {
      bodyFont: bodyStyle.fontFamily,
      labelFont: labelStyle?.fontFamily ?? '',
      labelTransform: labelStyle?.textTransform ?? '',
    }
  })
  expect(typography.bodyFont).toContain('Helvetica Neue')
  expect(typography.labelFont).toContain('SF Mono')
  expect(typography.labelTransform).toBe('uppercase')

  const themeToggle = page.getByTestId('command-bar-theme-toggle')
  await themeToggle.focus()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Tab')
  await expect(themeToggle).toBeFocused()
  const paperLightFocus = await readVisibleFocus(themeToggle, 'rgb(23, 22, 20)')
  expect(paperLightFocus.outlineColor).toBe('rgb(23, 22, 20)')
  const hardwareLightFocus = await readHardwareFocus(page)
  expect(hardwareLightFocus.outlineColor).toBe('rgb(255, 180, 143)')
  expect(hardwareLightFocus.backgroundColor).toBe('rgb(23, 22, 20)')
  expect(hardwareLightFocus.color).toBe('rgb(242, 238, 229)')

  await expectFieldDeskChromeAbsent(page)

  await themeToggle.click()
  await expect(html).toHaveAttribute('data-theme', 'dark')
  await expect(html).toHaveCSS('color-scheme', 'dark')
  expect(await page.evaluate((key) => localStorage.getItem(key), THEME_STORAGE_KEY)).toBe('dark')
  const darkTokens = await readFieldDeskTokens(page)
  expect(darkTokens).toMatchObject({
    canvas: '#141311',
    surfaceDefault: '#26221e',
    surfaceOverlay: '#2b2721',
    surfaceSunken: '#141311',
    borderDefault: '#7f776b',
    textMuted: '#999287',
    accent: '#ff9870',
    accentFill: '#ff6b2f',
    accentFillHover: '#ff834e',
    onAccent: '#17130f',
    focus: '#ffb694',
    focusOnHardware: '#ffb694',
    hardware: '#201d1a',
    hardwareRaised: '#2b2721',
    hardwareOverlay: '#38322b',
    borderHardware: '#403931',
    borderHardwareSubtle: '#322c26',
    textOnHardware: '#f1ece2',
    textOnHardwareMuted: '#aba295',
    scoreSurface: '#2b2721',
    scoreInk: '#f1ece2',
    scoreLine: '#4a443b',
    scoreCursor: '#ff6b2f',
    flagOutBase: '#e5534b',
    flagOutText: '#f08a84',
  })
  await themeToggle.focus()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Tab')
  const paperDarkFocus = await readVisibleFocus(themeToggle, 'rgb(255, 182, 148)')
  expect(paperDarkFocus.outlineColor).toBe('rgb(255, 182, 148)')
  const hardwareDarkFocus = await readHardwareFocus(page)
  expect(hardwareDarkFocus.outlineColor).toBe('rgb(255, 182, 148)')
  expect(hardwareDarkFocus.backgroundColor).toBe('rgb(32, 29, 26)')

  await page.reload()
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible()
  await expect(html).toHaveAttribute('data-theme', 'dark')
  await expect(html).toHaveAttribute('data-boot-theme', 'dark')
  await expect(html).toHaveCSS('color-scheme', 'dark')

  await page.getByTestId('command-bar-theme-toggle').click()
  await expect(html).toHaveAttribute('data-theme', 'light')
  expect(await page.evaluate((key) => localStorage.getItem(key), THEME_STORAGE_KEY)).toBe('light')
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible()
  await expect(html).toHaveAttribute('data-theme', 'light')
  await expect(html).toHaveAttribute('data-boot-theme', 'light')

  await page.evaluate((key) => localStorage.setItem(key, 'sepia'), THEME_STORAGE_KEY)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible()
  await expect(html).toHaveAttribute('data-theme', 'light')
  await expect(html).toHaveAttribute('data-boot-theme', 'light')
})

test('renders Field Desk shared chrome, numeric typography, and no preview-only state in Studio Desk', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible()
  const commandBar = page.getByTestId('command-bar')
  const libraryBarBox = await commandBar.boundingBox()
  expect(libraryBarBox).not.toBeNull()
  expect(Math.round(libraryBarBox!.height)).toBe(62)

  const projectName = 'Field Desk Foundation'
  await importAndOpenStudioProject(page, projectName, 'standard-gp7.gp')
  await expect(page.getByTestId('studio-desk')).toBeVisible()
  const studioBarBox = await commandBar.boundingBox()
  expect(studioBarBox).not.toBeNull()
  expect(Math.round(studioBarBox!.height)).toBe(58)
  const barBackground = await commandBar.evaluate(
    (element) => getComputedStyle(element).backgroundColor,
  )
  expect(barBackground).toBe('rgb(236, 232, 223)')

  const numericReadout = page.getByTestId('studio-source-time')
  const readoutStyle = await numericReadout.evaluate((element) => {
    const style = getComputedStyle(element)
    return {
      fontVariantNumeric: style.fontVariantNumeric,
    }
  })
  expect(readoutStyle.fontVariantNumeric).toContain('tabular-nums')

  await expectFieldDeskChromeAbsent(page)
  await expect(page.locator('body')).not.toContainText('Display scale')
  await expect(page.locator('body')).not.toContainText('Previous variant')
  await expect(page.getByRole('button', { name: 'Next variant' })).toHaveCount(0)
  await expect(page.getByTestId('studio-theme-toggle')).toBeVisible()
})

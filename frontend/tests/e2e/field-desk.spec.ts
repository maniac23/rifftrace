import { expect, test, type Locator, type Page } from '@playwright/test'
import { THEME_STORAGE_KEY } from '../../app/lib/constants'
import {
  cssHexToRgb,
  expectFieldDeskChromeAbsent,
  gpFixture,
  importAndOpenStudioProject,
  importGuitarProProject,
  makeWavBuffer,
  parseCssTimeToMs,
  readFieldDeskTokens,
  readRenderedScoreSurfaceWidth,
  startTestBackend,
  stopTestBackend,
  type TestBackend,
} from './support'

let backend: TestBackend

/** Prototype `.tab-surface` uses 4px horizontal padding on each side of the alphaTab surface. */
const SCORE_TAB_HORIZONTAL_INSET_PX = 8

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

async function readStudioDeskGeometry(page: Page) {
  return page.evaluate(() => {
    const query = (selector: string) => document.querySelector(selector) as HTMLElement
    const queryOptional = (selector: string) => document.querySelector<HTMLElement>(selector)
    const rect = (selector: string) => {
      const box = query(selector).getBoundingClientRect()
      return {
        left: box.left,
        top: box.top,
        right: box.right,
        bottom: box.bottom,
        width: box.width,
        height: box.height,
      }
    }
    const source = query('[data-testid="studio-source-audio"]')
    const score = query('[data-testid="studio-score"]')
    const scoreHeader = query('[data-testid="studio-score"] header')
    const scroll = query('[data-testid="studio-score-scroll"]')
    const card = query('[data-testid="studio-score-card"]')
    const desk = query('[data-testid="studio-desk"]')
    const dock = queryOptional('[data-testid="studio-inspector-dock"]')
    const cursor = queryOptional('[data-testid="studio-score-cursor"]')
    const cursorCap = queryOptional('[data-testid="studio-score-cursor-cap"]')
    const sourceStyle = getComputedStyle(source)
    const inspector = queryOptional('[data-testid="studio-inspector"]')
    const transportBar = query('[data-testid="studio-transport-bar"]')
    const cursorStyle = cursor ? getComputedStyle(cursor) : null
    const capStyle = cursorCap ? getComputedStyle(cursorCap) : null
    const dockBox = dock?.getBoundingClientRect()

    return {
      documentOverflow: document.documentElement.scrollWidth - window.innerWidth,
      deskOverflow: desk.scrollWidth - desk.clientWidth,
      bar: rect('[data-testid="command-bar"]'),
      source: rect('[data-testid="studio-source-audio"]'),
      score: rect('[data-testid="studio-score"]'),
      scroll: rect('[data-testid="studio-score-scroll"]'),
      card: rect('[data-testid="studio-score-card"]'),
      dock: dockBox ? { left: dockBox.left, width: dockBox.width } : null,
      scoreBackground: getComputedStyle(score).backgroundColor,
      sourceBackground: sourceStyle.backgroundColor,
      sourceAccentEdge: sourceStyle.borderLeftWidth,
      sourceAccentColor: sourceStyle.borderLeftColor,
      scoreHeaderBackground: getComputedStyle(scoreHeader).backgroundColor,
      scoreCardBackground: getComputedStyle(card).backgroundColor,
      scrollOverflowX: getComputedStyle(scroll).overflowX,
      scrollOverflowY: getComputedStyle(scroll).overflowY,
      scrollHeight: scroll.scrollHeight,
      scrollClientHeight: scroll.clientHeight,
      cursorBackground: cursorStyle?.backgroundColor ?? '',
      cursorWidth: cursor?.getBoundingClientRect().width ?? 0,
      cursorRadius: cursorStyle?.borderRadius ?? '',
      capWidth: cursorCap?.getBoundingClientRect().width ?? 0,
      capHeight: cursorCap?.getBoundingClientRect().height ?? 0,
      capBackground: capStyle?.backgroundColor ?? '',
      capRadius: capStyle?.borderRadius ?? '',
      inspectorBackground: inspector ? getComputedStyle(inspector).backgroundColor : '',
      inspectorColor: inspector ? getComputedStyle(inspector).color : '',
      transportBackground: getComputedStyle(transportBar).backgroundColor,
      transportColor: getComputedStyle(transportBar).color,
    }
  })
}

test('defaults to Field Desk light, wins with saved preference, and preserves pre-paint theme and tokens', async ({
  page,
}) => {
  await recordBootTheme(page)
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Library', level: 1 })).toBeVisible()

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

  const newProject = page.getByTestId('new-project-button')
  await expect(newProject).toHaveCSS('border-color', 'rgb(147, 51, 16)')
  await expect(newProject).toHaveCSS('background-color', 'rgb(240, 90, 36)')

  await expectFieldDeskChromeAbsent(page)

  await themeToggle.click()
  await expect(html).toHaveAttribute('data-theme', 'dark')
  await expect(html).toHaveCSS('color-scheme', 'dark')
  await expect(newProject).toHaveCSS('border-color', 'rgb(255, 152, 112)')
  await expect(newProject).toHaveCSS('background-color', 'rgb(255, 107, 47)')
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
  await expect(page.getByRole('heading', { name: 'Library', level: 1 })).toBeVisible()
  await expect(html).toHaveAttribute('data-theme', 'dark')
  await expect(html).toHaveAttribute('data-boot-theme', 'dark')
  await expect(html).toHaveCSS('color-scheme', 'dark')

  await page.getByTestId('command-bar-theme-toggle').click()
  await expect(html).toHaveAttribute('data-theme', 'light')
  expect(await page.evaluate((key) => localStorage.getItem(key), THEME_STORAGE_KEY)).toBe('light')
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Library', level: 1 })).toBeVisible()
  await expect(html).toHaveAttribute('data-theme', 'light')
  await expect(html).toHaveAttribute('data-boot-theme', 'light')

  await page.evaluate((key) => localStorage.setItem(key, 'sepia'), THEME_STORAGE_KEY)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Library', level: 1 })).toBeVisible()
  await expect(html).toHaveAttribute('data-theme', 'light')
  await expect(html).toHaveAttribute('data-boot-theme', 'light')
})

type AmbientMotion = {
  riffHead: { duration: string; iterations: string; name: string }
  riffNote: { duration: string; iterations: string; name: string }
  meter: { duration: string; iterations: string; name: string }
  rowTransition: string[]
}

function expectAmbientMotionStopped(motion: AmbientMotion): void {
  for (const animation of [motion.riffHead, motion.riffNote, motion.meter]) {
    expect(parseCssTimeToMs(animation.duration)).toBeLessThanOrEqual(0.01)
    expect(animation.iterations).toBe('1')
  }
  for (const transition of motion.rowTransition) {
    expect(parseCssTimeToMs(transition)).toBeLessThanOrEqual(0.01)
  }
}

async function readAmbientMotion(page: Page): Promise<AmbientMotion> {
  return page.evaluate(() => {
    const readAnimation = (element: Element | null) => {
      if (!element) return { duration: '', iterations: '', name: '' }
      const style = getComputedStyle(element)
      return {
        duration: style.animationDuration,
        iterations: style.animationIterationCount,
        name: style.animationName,
      }
    }
    return {
      riffHead: readAnimation(document.querySelector('.rt-lib-riff__head')),
      riffNote: readAnimation(document.querySelector('.rt-lib-riff__notes span')),
      meter: readAnimation(document.querySelector('.rt-lib-eq span')),
      rowTransition: Array.from(
        getComputedStyle(document.querySelector('.rt-project-row') ?? document.body).transitionDuration.split(
          ',',
        ),
      ).map((value) => value.trim()),
    }
  })
}

test('renders Field Desk Library hero, hardware import panel, channel rows, and responsive motion', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Library', level: 1 })).toBeVisible()
  await expect(page.getByTestId('library-hero')).toBeVisible()
  await expect(page.getByTestId('library-saved-count')).toHaveText('No saved projects')

  const libraryTitleStyle = await page
    .getByRole('heading', { name: 'Library', level: 1 })
    .evaluate((element) => {
      const style = getComputedStyle(element)
      return { fontSize: style.fontSize, fontFamily: style.fontFamily }
    })
  expect(Number.parseFloat(libraryTitleStyle.fontSize)).toBeGreaterThanOrEqual(52)
  expect(libraryTitleStyle.fontFamily).toContain('Helvetica Neue')

  const grid = page.getByTestId('library-grid')
  const gridColumns = await grid.evaluate((element) => getComputedStyle(element).gridTemplateColumns)
  expect(gridColumns.trim().split(/\s+/)).toHaveLength(2)

  const importModule = page.getByTestId('library-import-module')
  await expect(importModule).toHaveClass(/rt-on-hardware/)
  await expect(importModule.getByRole('heading', { name: 'Audio + tab import' })).toBeVisible()
  await expect(importModule.getByTestId('new-project-secondary-button')).toHaveCount(0)
  await expect(importModule.getByText('Guitar Pro 3–8')).toBeVisible()
  const importStyle = await importModule.evaluate((element) => {
    const style = getComputedStyle(element)
    return {
      backgroundColor: style.backgroundColor,
      color: style.color,
      position: style.position,
    }
  })
  expect(importStyle.backgroundColor).toBe('rgb(23, 22, 20)')
  expect(importStyle.color).toBe('rgb(242, 238, 229)')
  expect(importStyle.position).toBe('sticky')

  const riffMotif = page.getByTestId('library-riff-motif')
  await expect(riffMotif).toHaveAttribute('aria-hidden', 'true')
  const ambient = await readAmbientMotion(page)
  expect(ambient.riffHead.name).toContain('rt-lib-riff-play')
  expect(ambient.riffNote.name).toBe('none')
  expect(ambient.meter.name).toBe('none')

  const projectName = 'Library Field Desk Row'
  await importGuitarProProject(page, projectName, 'standard-gp7.gp')
  await expect(page.getByTestId('library-saved-count')).toHaveText('1 project')

  const search = page.getByTestId('project-search')
  await expect(search).toBeVisible()
  const searchStyle = await search.evaluate((element) => {
    const style = getComputedStyle(element)
    return {
      backgroundColor: style.backgroundColor,
      borderColor: style.borderColor,
      borderRadius: style.borderRadius,
      fontSize: style.fontSize,
    }
  })
  expect(searchStyle).toEqual({
    backgroundColor: 'rgb(244, 240, 232)',
    borderColor: 'rgb(133, 125, 112)',
    borderRadius: '2px',
    fontSize: '13px',
  })
  await search.focus()
  await expect(search).toHaveCSS('border-color', 'rgb(147, 51, 16)')

  await search.fill('field')
  await expect(page.getByTestId('project-row')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(search).toHaveValue('')
  await expect(search).toBeFocused()
  await expect(page.getByTestId('project-row')).toHaveCount(1)
  await search.fill('does not exist')
  await expect(page.getByTestId('project-list')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(search).toHaveValue('')
  await expect(search).toBeFocused()
  await expect(page.getByTestId('project-row')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(search).not.toBeFocused()

  const row = page.getByTestId('project-row').filter({ hasText: projectName }).first()
  await expect(row).toBeVisible()
  await expect(row.locator('.rt-project-row__idx')).toHaveText('01')
  const rowTools = row.locator('.rt-project-row__tools')
  await expect(rowTools).toHaveCSS('opacity', '1')
  await expect(row).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')

  await row.hover()
  await expect(row).toHaveCSS('background-color', 'rgb(23, 22, 20)')
  await expect(row).toHaveCSS('color', 'rgb(236, 232, 223)')
  await expect(rowTools).toHaveCSS('opacity', '1')

  await page.mouse.move(1, 1)
  await expect(row).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  const openButton = row.locator('[data-project-id]')
  await openButton.focus()
  await expect(row).toHaveCSS('background-color', 'rgb(23, 22, 20)')
  await expect.poll(() => openButton.evaluate((element) => getComputedStyle(element).outlineColor)).toBe(
    'rgb(236, 232, 223)',
  )
  const projectId = await openButton.getAttribute('data-project-id')
  await page.keyboard.press('ArrowRight')
  const actionsTrigger = row.getByTestId(`project-actions-${projectId}`)
  await expect(actionsTrigger).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByTestId(`rename-project-${projectId}`)).toBeFocused()
  await expect(row).toHaveClass(/rt-project-row--menu-open/)
  await expect(row).toHaveCSS('background-color', 'rgb(23, 22, 20)')
  await expect(row.locator('.rt-project-row__idx')).toHaveCSS('background-color', 'rgb(240, 90, 36)')
  await expect(actionsTrigger).toHaveCSS('background-color', 'rgb(240, 90, 36)')
  await page.keyboard.press('Escape')
  await expect(row).not.toHaveClass(/rt-project-row--menu-open/)
  await expect(actionsTrigger).toBeFocused()
  await expect(row).toHaveCSS('background-color', 'rgb(23, 22, 20)')
  await expect(rowTools).toHaveCSS('opacity', '1')

  const expectAmbientMotionStoppedInTheme = async () => {
    await page.evaluate(() => {
      document.documentElement.dataset.motion = 'off'
    })
    expectAmbientMotionStopped(await readAmbientMotion(page))
    await page.evaluate(() => {
      delete document.documentElement.dataset.motion
    })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    expectAmbientMotionStopped(await readAmbientMotion(page))
    await page.emulateMedia({ reducedMotion: 'no-preference' })
  }

  const expectLibraryNarrowLayout = async (width: 375 | 320) => {
    await page.setViewportSize({ width, height: width === 375 ? 812 : 720 })
    await expect(page.getByTestId('library-import-module')).toBeVisible()
    const narrowMetrics = await page.evaluate(() => {
      const view = document.querySelector('[data-testid="library-view"]') as HTMLElement
      const gridElement = document.querySelector('[data-testid="library-grid"]') as HTMLElement
      const importElement = document.querySelector(
        '[data-testid="library-import-module"]',
      ) as HTMLElement
      const projectsElement = document.querySelector('.rt-lib-projects') as HTMLElement
      const searchElement = document.querySelector('.rt-lib-search') as HTMLElement
      return {
        documentOverflow: document.documentElement.scrollWidth - window.innerWidth,
        viewOverflow: view.scrollWidth - view.clientWidth,
        gridColumns: getComputedStyle(gridElement).gridTemplateColumns,
        importRight: importElement.getBoundingClientRect().right,
        importTop: importElement.getBoundingClientRect().top,
        projectsTop: projectsElement.getBoundingClientRect().top,
        projectsBottom: projectsElement.getBoundingClientRect().bottom,
        riffDisplay: getComputedStyle(
          document.querySelector('.rt-lib-riff') as HTMLElement,
        ).display,
        searchWidth: searchElement.getBoundingClientRect().width,
        projectsWidth: projectsElement.getBoundingClientRect().width,
      }
    })
    expect(narrowMetrics.documentOverflow).toBeLessThanOrEqual(1)
    expect(narrowMetrics.viewOverflow).toBeLessThanOrEqual(1)
    expect(narrowMetrics.gridColumns.trim().split(/\s+/)).toHaveLength(1)
    expect(narrowMetrics.importRight).toBeLessThanOrEqual(width)
    expect(narrowMetrics.riffDisplay).toBe('none')
    expect(narrowMetrics.projectsTop).toBeLessThan(width === 375 ? 300 : 340)
    expect(narrowMetrics.importTop).toBeGreaterThanOrEqual(narrowMetrics.projectsBottom)
    expect(Math.abs(narrowMetrics.searchWidth - narrowMetrics.projectsWidth)).toBeLessThanOrEqual(2)
    if (width === 375) await expect(rowTools).toHaveCSS('opacity', '1')
  }

  await expectAmbientMotionStoppedInTheme()
  await expectLibraryNarrowLayout(375)
  await expectLibraryNarrowLayout(320)

  for (const width of [1280, 1359, 1360, 1440]) {
    await page.setViewportSize({ width, height: 800 })
    const brandWordmark = page.locator('.brand-wordmark')
    await expect(brandWordmark).toBeVisible()
    await expect(brandWordmark).toHaveText('RiffTrace')
    expect(await brandWordmark.evaluate((element) => element.getBoundingClientRect().width)).toBeGreaterThan(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1)
  }
  await page.setViewportSize({ width: 1280, height: 720 })

  await page.getByTestId('command-bar-theme-toggle').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await row.hover()
  await expect(row).toHaveCSS('background-color', 'rgb(241, 236, 226)')
  await expect(row).toHaveCSS('color', 'rgb(20, 19, 17)')

  await expectAmbientMotionStoppedInTheme()
  await expectLibraryNarrowLayout(375)
  await expectLibraryNarrowLayout(320)
  await expectFieldDeskChromeAbsent(page)
})

test('renders Field Desk Studio Desk layout, tablature-first score, cursor, and narrow widths', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Library', level: 1 })).toBeVisible()
  const commandBar = page.getByTestId('command-bar')
  const libraryBarBox = await commandBar.boundingBox()
  expect(libraryBarBox).not.toBeNull()
  expect(Math.round(libraryBarBox!.height)).toBe(62)

  const projectName = 'Field Desk Studio'
  await importAndOpenStudioProject(page, projectName, 'complex-gp8.gp', 30)
  await expect(page.getByTestId('studio-desk')).toBeVisible()
  await expect(page.locator('.brand-wordmark')).toBeVisible()
  await expect(page.locator('.brand-wordmark')).toHaveText('RiffTrace')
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
      fontFamily: style.fontFamily,
      fontVariantNumeric: style.fontVariantNumeric,
    }
  })
  expect(readoutStyle.fontVariantNumeric).toContain('tabular-nums')
  expect(readoutStyle.fontFamily).toContain('SF Mono')
  await expect(page.getByTestId('studio-score-cursor')).toBeVisible()
  await expect(page.getByTestId('studio-score-cursor-cap')).toBeVisible()

  const lightTokens = await readFieldDeskTokens(page)
  const lightSourceBackground = cssHexToRgb(lightTokens.surfaceDefault)
  const lightSourceAccent = cssHexToRgb(lightTokens.accentFill)
  const lightScoreSurface = cssHexToRgb(lightTokens.scoreSurface)
  const lightScoreCursor = cssHexToRgb(lightTokens.scoreCursor)
  const lightHardware = cssHexToRgb(lightTokens.hardware)
  const lightOnHardware = cssHexToRgb(lightTokens.textOnHardware)
  const wideLayout = await readStudioDeskGeometry(page)
  expect(wideLayout.bar.height).toBe(58)
  expect(wideLayout.sourceBackground).toBe(lightSourceBackground)
  expect(wideLayout.sourceAccentEdge).toBe('4px')
  expect(wideLayout.sourceAccentColor).toBe(lightSourceAccent)
  expect(wideLayout.source.left).toBe(0)
  expect(wideLayout.source.top).toBeGreaterThanOrEqual(wideLayout.bar.bottom - 1)
  expect(wideLayout.score.top).toBeGreaterThanOrEqual(wideLayout.source.bottom - 1)
  expect(wideLayout.dock).not.toBeNull()
  expect(Math.round(wideLayout.dock?.width ?? 0)).toBe(340)
  expect(wideLayout.score.right).toBeLessThanOrEqual((wideLayout.dock?.left ?? 0) + 1)
  expect(wideLayout.inspectorBackground).toBe(lightHardware)
  expect(wideLayout.inspectorColor).toBe(lightOnHardware)
  expect(wideLayout.transportBackground).toBe(lightHardware)
  expect(wideLayout.transportColor).toBe(lightOnHardware)
  expect(wideLayout.scoreBackground).toBe(lightScoreSurface)
  expect(wideLayout.scoreHeaderBackground).toBe(lightScoreSurface)
  expect(wideLayout.scoreCardBackground).toBe(lightScoreSurface)
  expect(wideLayout.scrollOverflowX).toBe('auto')
  expect(wideLayout.scrollOverflowY).toBe('auto')
  expect(wideLayout.card.width).toBeGreaterThanOrEqual(wideLayout.scroll.width * 0.98)
  const wideSurfaceWidth = await readRenderedScoreSurfaceWidth(page)
  expect(wideSurfaceWidth).toBeGreaterThanOrEqual(wideLayout.card.width - SCORE_TAB_HORIZONTAL_INSET_PX)
  expect(wideLayout.scrollHeight).toBeGreaterThan(wideLayout.scrollClientHeight)
  expect(wideLayout.cursorBackground).toBe(lightScoreCursor)
  expect(Math.round(wideLayout.cursorWidth)).toBe(2)
  expect(wideLayout.cursorRadius).toBe('0px')
  expect(wideLayout.capWidth).toBe(8)
  expect(wideLayout.capHeight).toBe(8)
  expect(wideLayout.capRadius).toBe('0px')
  expect(wideLayout.capBackground).toBe(lightScoreCursor)
  await expect(page.getByTestId('studio-score-measure-highlight')).toBeVisible()
  await expect(page.getByTestId('studio-measure-1')).toHaveAttribute('aria-pressed', 'true')
  const scrollable = await page.getByTestId('studio-score-scroll').evaluate((element) => {
    element.scrollTop = 24
    return element.scrollTop
  })
  expect(scrollable).toBeGreaterThan(0)

  const expectNarrowStudioLayout = async (width: 375 | 320) => {
    await page.setViewportSize({ width, height: width === 375 ? 812 : 720 })
    await expect(page.getByTestId('studio-inspector-drawer')).toHaveCount(0)
    await expect.poll(() => readRenderedScoreSurfaceWidth(page)).toBeLessThanOrEqual(width)
    const narrowLayout = await readStudioDeskGeometry(page)
    const narrowSurfaceWidth = await readRenderedScoreSurfaceWidth(page)
    expect(narrowLayout.documentOverflow).toBeLessThanOrEqual(1)
    expect(narrowLayout.deskOverflow).toBeLessThanOrEqual(1)
    expect(narrowLayout.source.right).toBeLessThanOrEqual(width)
    expect(narrowLayout.scroll.right).toBeLessThanOrEqual(width)
    expect(narrowLayout.card.width).toBeGreaterThanOrEqual(
      narrowLayout.scroll.width * (width === 375 ? 0.95 : 0.93),
    )
    expect(narrowSurfaceWidth).toBeGreaterThanOrEqual(
      narrowLayout.card.width - SCORE_TAB_HORIZONTAL_INSET_PX,
    )
  }

  await page.getByRole('button', { name: 'Close Inspector' }).click()
  await expect(page.getByTestId('studio-inspector')).toHaveCount(0)
  await expectNarrowStudioLayout(375)
  await expectNarrowStudioLayout(320)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.getByTestId('studio-inspector-toggle').click()
  await expect(page.getByTestId('studio-inspector')).toBeVisible()

  await expect(page.getByTestId('studio-theme-toggle')).toBeVisible()
  await page.getByTestId('studio-theme-toggle').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect
    .poll(() =>
      page.getByTestId('studio-score-cursor').evaluate((element) => getComputedStyle(element).backgroundColor),
    )
    .toBe('rgb(255, 107, 47)')
  const darkTokens = await readFieldDeskTokens(page)
  const darkScoreSurface = cssHexToRgb(darkTokens.scoreSurface)
  const darkScoreCursor = cssHexToRgb(darkTokens.scoreCursor)
  const darkHardware = cssHexToRgb(darkTokens.hardware)
  const darkOnHardware = cssHexToRgb(darkTokens.textOnHardware)
  const darkStudio = await readStudioDeskGeometry(page)
  expect(darkStudio.scoreBackground).toBe(darkScoreSurface)
  expect(darkStudio.scoreHeaderBackground).toBe(darkScoreSurface)
  expect(darkStudio.scoreCardBackground).toBe(darkScoreSurface)
  expect(darkStudio.cursorBackground).toBe(darkScoreCursor)
  expect(darkStudio.capBackground).toBe(darkScoreCursor)
  expect(darkStudio.inspectorBackground).toBe(darkHardware)
  expect(darkStudio.inspectorColor).toBe(darkOnHardware)
  expect(darkStudio.transportBackground).toBe(darkHardware)
  expect(darkStudio.transportColor).toBe(darkOnHardware)
  await expect(page.getByTestId('studio-theme-toggle')).toBeVisible()

  await page.getByRole('button', { name: 'Close Inspector' }).click()
  await expect(page.getByTestId('studio-inspector')).toHaveCount(0)
  await expectNarrowStudioLayout(375)
  await expectNarrowStudioLayout(320)

  await expectFieldDeskChromeAbsent(page)
  await expect(page.locator('body')).not.toContainText('Display scale')
  await expect(page.locator('body')).not.toContainText('Previous variant')
  await expect(page.getByRole('button', { name: 'Next variant' })).toHaveCount(0)
})

test('renders Field Desk Studio hardware popovers, replace dialogs, inspector drawer, and state-driven motion', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await importAndOpenStudioProject(page, 'Field Desk Hardware Studio', 'complex-gp8.gp', 30)
  const lightTokens = await readFieldDeskTokens(page)
  const lightHardware = cssHexToRgb(lightTokens.hardware)
  const lightOnHardware = cssHexToRgb(lightTokens.textOnHardware)
  const lightBorderHardware = cssHexToRgb(lightTokens.borderHardware)
  const lightSurfaceOverlay = cssHexToRgb(lightTokens.surfaceOverlay)
  const lightSurfaceRaised = cssHexToRgb(lightTokens.surfaceRaised)
  const lightSurfaceDefault = cssHexToRgb(lightTokens.surfaceDefault)
  const lightBorderDefault = cssHexToRgb(lightTokens.borderDefault)
  const replaceDialog = page.getByTestId('replace-dialog')

  const readPopoverStyle = (popover: Locator) =>
    popover.evaluate((element) => {
      const style = getComputedStyle(element)
      return {
        backgroundColor: style.backgroundColor,
        color: style.color,
        borderColor: style.borderColor,
        borderRadius: style.borderRadius,
      }
    })

  for (const [triggerTestId, popoverName] of [
    ['studio-eq-trigger', 'Pocket EQ'],
    ['studio-loop-trigger', 'Loop Region'],
    ['studio-speed-trigger', 'Playback Speed'],
  ] as const) {
    const trigger = page.getByTestId(triggerTestId)
    await trigger.click()
    const popover = page.getByRole('dialog', { name: popoverName })
    await expect(popover).toBeVisible()
    expect(await readPopoverStyle(popover)).toEqual({
      backgroundColor: lightHardware,
      color: lightOnHardware,
      borderColor: lightBorderHardware,
      borderRadius: '5px',
    })
    await page.keyboard.press('Escape')
    await expect(popover).toHaveCount(0)
    await expect(trigger).toBeFocused()
  }

  const dock = page.getByTestId('studio-inspector-dock')
  const dockTransition = await dock.evaluate((element) => {
    const style = getComputedStyle(element)
    return {
      duration: style.transitionDuration,
      timingFunction: style.transitionTimingFunction,
    }
  })
  expect(parseCssTimeToMs(dockTransition.duration)).toBe(280)
  expect(dockTransition.timingFunction).toBe('cubic-bezier(0.77, 0, 0.175, 1)')
  const collapseSnapshot = await page.evaluate(async () => {
    const close = document.querySelector<HTMLButtonElement>('button[aria-label="Close Inspector"]')
    close?.click()
    await new Promise(requestAnimationFrame)
    const dockElement = document.querySelector<HTMLElement>('[data-testid="studio-inspector-dock"]')
    const inner = dockElement?.querySelector('.rt-inspector-inner')
    return {
      collapsed: dockElement?.dataset.collapsed ?? '',
      innerMounted: Boolean(inner),
      width: dockElement ? getComputedStyle(dockElement).width : '',
    }
  })
  expect(collapseSnapshot.collapsed).toBe('true')
  expect(collapseSnapshot.innerMounted).toBe(true)
  expect(collapseSnapshot.width).not.toBe('0px')
  await expect(page.getByTestId('studio-inspector')).toHaveCount(0)
  await expect(dock).toHaveAttribute('data-collapsed', 'true')

  await page.setViewportSize({ width: 375, height: 812 })
  const inspectorToggle = page.getByTestId('studio-inspector-toggle')
  const drawer = page.getByTestId('studio-inspector-drawer')
  await inspectorToggle.click()
  await expect(drawer).toBeVisible()
  const drawerStyle = await drawer.evaluate((element) => {
    const style = getComputedStyle(element)
    return {
      backgroundColor: style.backgroundColor,
      color: style.color,
      borderLeftColor: style.borderLeftColor,
      animationName: style.animationName,
      animationDuration: style.animationDuration,
    }
  })
  expect(drawerStyle.backgroundColor).toBe(lightHardware)
  expect(drawerStyle.color).toBe(lightOnHardware)
  expect(drawerStyle.borderLeftColor).toBe(lightBorderHardware)
  expect(drawerStyle.animationName).toContain('rt-reveal')
  expect(parseCssTimeToMs(drawerStyle.animationDuration)).toBe(160)
  await page.keyboard.press('Escape')
  await expect(drawer).toHaveCount(0)
  await expect(inspectorToggle).toBeFocused()

  await page.evaluate(() => {
    document.documentElement.dataset.motion = 'off'
  })
  await inspectorToggle.click()
  await expect(drawer).toBeVisible()
  expect(
    parseCssTimeToMs(
      await drawer.evaluate((element) => getComputedStyle(element).animationDuration),
    ),
  ).toBeLessThanOrEqual(0.01)
  await page.keyboard.press('Escape')
  await expect(inspectorToggle).toBeFocused()
  await page.evaluate(() => {
    delete document.documentElement.dataset.motion
  })

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await inspectorToggle.click()
  await expect(drawer).toBeVisible()
  expect(
    parseCssTimeToMs(
      await drawer.evaluate((element) => getComputedStyle(element).animationDuration),
    ),
  ).toBeLessThanOrEqual(0.01)
  await page.keyboard.press('Escape')
  await expect(inspectorToggle).toBeFocused()
  await page.emulateMedia({ reducedMotion: 'no-preference' })

  await page.setViewportSize({ width: 1280, height: 800 })
  await page.evaluate(() => {
    document.documentElement.dataset.motion = 'off'
  })
  await inspectorToggle.click()
  await expect(page.getByTestId('studio-inspector')).toBeVisible()
  const motionOffDockDuration = await page
    .getByTestId('studio-inspector-dock')
    .evaluate((element) => getComputedStyle(element).transitionDuration)
  expect(parseCssTimeToMs(motionOffDockDuration)).toBeLessThanOrEqual(0.01)
  await page.getByRole('button', { name: 'Close Inspector' }).click()
  await expect(page.getByTestId('studio-inspector')).toHaveCount(0)
  await page.getByTestId('studio-replace-audio').click()
  await expect(replaceDialog).toBeVisible()
  const motionOffCardDuration = await page
    .locator('label.rt-replace-card', { has: page.getByTestId('replace-audio-input') })
    .evaluate((element) => getComputedStyle(element).transitionDuration)
  expect(parseCssTimeToMs(motionOffCardDuration)).toBeLessThanOrEqual(0.01)
  await page.getByTestId('replace-cancel-button').click()
  await expect(replaceDialog).toHaveCount(0)
  await page.evaluate(() => {
    delete document.documentElement.dataset.motion
  })

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await inspectorToggle.click()
  await expect(page.getByTestId('studio-inspector')).toBeVisible()
  const reducedMotionDockDuration = await page
    .getByTestId('studio-inspector-dock')
    .evaluate((element) => getComputedStyle(element).transitionDuration)
  expect(parseCssTimeToMs(reducedMotionDockDuration)).toBeLessThanOrEqual(0.01)
  await page.getByRole('button', { name: 'Close Inspector' }).click()
  await expect(page.getByTestId('studio-inspector')).toHaveCount(0)
  await page.emulateMedia({ reducedMotion: 'no-preference' })

  await page.getByTestId('studio-replace-audio').click()
  await expect(replaceDialog).toBeVisible()
  const audioDialogChrome = await replaceDialog.evaluate((element) => {
    const header = element.querySelector('.rt-dialog-header')
    const footer = element.querySelector('.rt-dialog-footer')
    const style = getComputedStyle(element)
    return {
      backgroundColor: style.backgroundColor,
      borderColor: style.borderColor,
      borderRadius: style.borderRadius,
      headerBackground: header ? getComputedStyle(header).backgroundColor : '',
      footerBackground: footer ? getComputedStyle(footer).backgroundColor : '',
    }
  })
  expect(audioDialogChrome).toEqual({
    backgroundColor: lightSurfaceOverlay,
    borderColor: lightBorderDefault,
    borderRadius: '5px',
    headerBackground: lightSurfaceRaised,
    footerBackground: lightSurfaceRaised,
  })
  const audioCard = page.locator('label.rt-replace-card', {
    has: page.getByTestId('replace-audio-input'),
  })
  const audioCardStyle = await audioCard.evaluate((element) => {
    const style = getComputedStyle(element)
    return {
      backgroundColor: style.backgroundColor,
      borderColor: style.borderColor,
      borderRadius: style.borderRadius,
      padding: style.padding,
    }
  })
  expect(audioCardStyle).toEqual({
    backgroundColor: lightSurfaceDefault,
    borderColor: lightBorderDefault,
    borderRadius: '5px',
    padding: '12px',
  })
  await page.getByTestId('replace-audio-input').setInputFiles({
    name: 'field-desk-replace.wav',
    mimeType: 'audio/wav',
    buffer: makeWavBuffer(7, 330),
  })
  const audioReview = page.getByTestId('replace-audio-review')
  await expect(audioReview).toBeVisible()
  const audioReviewStyle = await audioReview.evaluate((element) => {
    const style = getComputedStyle(element)
    return {
      backgroundColor: style.backgroundColor,
      borderRadius: style.borderRadius,
    }
  })
  expect(audioReviewStyle).toEqual({
    backgroundColor: lightSurfaceDefault,
    borderRadius: '5px',
  })
  await expect(page.getByTestId('replace-alignment-notice')).toHaveCSS(
    'background-color',
    lightSurfaceDefault,
  )
  await page.getByTestId('replace-cancel-button').click()
  await expect(replaceDialog).toHaveCount(0)

  await page.getByTestId('studio-replace-tab').click()
  await expect(replaceDialog).toBeVisible()
  const tabCard = page.locator('label.rt-replace-card', {
    has: page.getByTestId('replace-tab-input'),
  })
  await expect(tabCard).toHaveCSS('background-color', lightSurfaceDefault)
  await expect(tabCard).toHaveCSS('border-radius', '5px')
  await page.getByTestId('replace-tab-input').setInputFiles(gpFixture('legacy-gp5.gp5'))
  await page.getByTestId('replace-preview-button').click()
  const gpPreview = page.getByTestId('replace-gp-preview')
  await expect(gpPreview).toBeVisible()
  const gpPreviewStyle = await gpPreview.evaluate((element) => {
    const style = getComputedStyle(element)
    return {
      backgroundColor: style.backgroundColor,
      borderRadius: style.borderRadius,
    }
  })
  expect(gpPreviewStyle).toEqual({
    backgroundColor: lightSurfaceDefault,
    borderRadius: '5px',
  })
  const confirmLabel = gpPreview.locator('.rt-replace-confirm')
  await expect(confirmLabel).toHaveCSS('display', 'flex')
  await expect(confirmLabel).toHaveCSS('min-height', '24px')
  await page.getByTestId('replace-cancel-button').click()
  await expect(replaceDialog).toHaveCount(0)

  await page.getByTestId('studio-inspector-toggle').click()
  await expect(page.getByTestId('studio-inspector')).toBeVisible()
  await page.getByTestId('studio-sync-pin-measure-1').click()
  await expect(page.getByTestId('studio-sync-dirty')).toHaveText('Unsaved')
  await page.getByTestId('studio-replace-audio').click()
  const dirtyDialog = page.getByTestId('replace-dirty-dialog')
  await expect(dirtyDialog).toBeVisible()
  const dirtyDialogChrome = await dirtyDialog.evaluate((element) => {
    const header = element.querySelector('.rt-dialog-header')
    const footer = element.querySelector('.rt-dialog-footer')
    const style = getComputedStyle(element)
    return {
      backgroundColor: style.backgroundColor,
      borderColor: style.borderColor,
      borderRadius: style.borderRadius,
      width: element.getBoundingClientRect().width,
      headerBackground: header ? getComputedStyle(header).backgroundColor : '',
      footerBackground: footer ? getComputedStyle(footer).backgroundColor : '',
    }
  })
  expect(dirtyDialogChrome).toEqual({
    backgroundColor: lightSurfaceOverlay,
    borderColor: lightBorderDefault,
    borderRadius: '5px',
    width: 440,
    headerBackground: lightSurfaceRaised,
    footerBackground: lightSurfaceRaised,
  })
  await page.getByTestId('replace-dirty-discard').click()
  await expect(dirtyDialog).toHaveCount(0)
  await expect(replaceDialog).toBeVisible()
  await page.getByTestId('replace-cancel-button').click()
  await expect(replaceDialog).toHaveCount(0)

  await page.getByTestId('studio-theme-toggle').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  const darkTokens = await readFieldDeskTokens(page)
  const darkSurfaceOverlay = cssHexToRgb(darkTokens.surfaceOverlay)
  const darkSurfaceDefault = cssHexToRgb(darkTokens.surfaceDefault)
  await page.getByTestId('studio-replace-audio').click()
  await expect(replaceDialog).toBeVisible()
  await expect(replaceDialog).toHaveCSS('background-color', darkSurfaceOverlay)
  await expect(
    page.locator('label.rt-replace-card', { has: page.getByTestId('replace-audio-input') }),
  ).toHaveCSS('background-color', darkSurfaceDefault)
  await page.getByTestId('replace-cancel-button').click()
  await expect(replaceDialog).toHaveCount(0)

  const darkHardware = cssHexToRgb(darkTokens.hardware)
  const darkOnHardware = cssHexToRgb(darkTokens.textOnHardware)
  const darkBorderHardware = cssHexToRgb(darkTokens.borderHardware)
  await page.getByTestId('studio-eq-trigger').click()
  const darkPopover = page.getByRole('dialog', { name: 'Pocket EQ' })
  await expect(darkPopover).toBeVisible()
  expect(await readPopoverStyle(darkPopover)).toEqual({
    backgroundColor: darkHardware,
    color: darkOnHardware,
    borderColor: darkBorderHardware,
    borderRadius: '5px',
  })
  await page.keyboard.press('Escape')
  await expect(darkPopover).toHaveCount(0)
  await expect(page.getByTestId('studio-eq-trigger')).toBeFocused()

  await page.setViewportSize({ width: 375, height: 812 })
  const darkDrawer = page.getByTestId('studio-inspector-drawer')
  await expect(darkDrawer).toBeVisible()
  const darkDrawerStyle = await darkDrawer.evaluate((element) => {
    const style = getComputedStyle(element)
    return {
      backgroundColor: style.backgroundColor,
      color: style.color,
      borderLeftColor: style.borderLeftColor,
    }
  })
  expect(darkDrawerStyle).toEqual({
    backgroundColor: darkHardware,
    color: darkOnHardware,
    borderLeftColor: darkBorderHardware,
  })
  await page.keyboard.press('Escape')
  await expect(darkDrawer).toHaveCount(0)
  const darkInspectorToggle = page.getByTestId('studio-inspector-toggle')
  await expect(darkInspectorToggle).toBeFocused()

  await page.evaluate(() => {
    document.documentElement.dataset.motion = 'off'
  })
  await darkInspectorToggle.click()
  await expect(darkDrawer).toBeVisible()
  expect(
    parseCssTimeToMs(
      await darkDrawer.evaluate((element) => getComputedStyle(element).animationDuration),
    ),
  ).toBeLessThanOrEqual(0.01)
  await page.keyboard.press('Escape')
  await expect(darkInspectorToggle).toBeFocused()
  await page.evaluate(() => {
    delete document.documentElement.dataset.motion
  })

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await darkInspectorToggle.click()
  await expect(darkDrawer).toBeVisible()
  expect(
    parseCssTimeToMs(
      await darkDrawer.evaluate((element) => getComputedStyle(element).animationDuration),
    ),
  ).toBeLessThanOrEqual(0.01)
  await page.keyboard.press('Escape')
  await expect(darkInspectorToggle).toBeFocused()
  await page.emulateMedia({ reducedMotion: 'no-preference' })

  await expectFieldDeskChromeAbsent(page)
})

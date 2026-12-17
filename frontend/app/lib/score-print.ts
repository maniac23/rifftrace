import type { json } from '@coderline/alphatab'
import { readCssToken } from './theme'

type AlphaTabScoreResources = NonNullable<
  NonNullable<json.SettingsJson['display']>['resources']
>

const PRINT_SCORE_RESOURCE_TOKENS = [
  ['staffLineColor', '--rt-score-print-line'],
  ['barSeparatorColor', '--rt-score-print-line'],
  ['barNumberColor', '--rt-score-print-ink-muted'],
  ['mainGlyphColor', '--rt-score-print-ink'],
  ['secondaryGlyphColor', '--rt-score-print-ink-muted'],
  ['scoreInfoColor', '--rt-score-print-ink'],
] as const

export function printScoreResources(
  resolveToken: (name: string) => string = readCssToken,
): AlphaTabScoreResources {
  const resources: AlphaTabScoreResources = {}
  for (const [resource, token] of PRINT_SCORE_RESOURCE_TOKENS) {
    const value = resolveToken(token)
    if (value.length > 0) resources[resource] = value
  }
  return resources
}

export const PRINT_POPUP_BLOCKED_MESSAGE =
  'The print window was blocked. Allow pop-ups for RiffTrace in your browser, then choose Print / Save as PDF again.'
export const PRINT_DIALOG_FAILED_MESSAGE =
  'The print dialog could not be opened. Check your browser pop-up and print settings, then choose Print / Save as PDF again.'
export const SCORE_PRINT_NOT_READY_MESSAGE =
  'The tablature score is still updating. Wait for it to finish, then choose Print / Save as PDF again.'

export class ScorePrintError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ScorePrintError'
  }
}

export interface ScorePrintCallbacks {
  onPreviewReady?: () => void
  onPrintFailed?: () => void
}

export type ScorePrintHandler = (callbacks?: ScorePrintCallbacks) => void

interface RegisteredScorePrinter {
  projectId: string
  handler: ScorePrintHandler
}

let registeredPrinter: RegisteredScorePrinter | null = null

export function registerScorePrinter(
  projectId: string,
  handler: ScorePrintHandler,
): () => void {
  const entry: RegisteredScorePrinter = { projectId, handler }
  registeredPrinter = entry
  return () => {
    if (registeredPrinter === entry) registeredPrinter = null
  }
}

export function requestScorePrint(
  projectId: string,
  callbacks?: ScorePrintCallbacks,
): void {
  if (!registeredPrinter || registeredPrinter.projectId !== projectId) {
    throw new ScorePrintError(SCORE_PRINT_NOT_READY_MESSAGE)
  }
  registeredPrinter.handler(callbacks)
}

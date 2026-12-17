export const PRINT_SCORE_RESOURCES = {
  staffLineColor: '#6f675b',
  barSeparatorColor: '#6f675b',
  barNumberColor: '#4a453c',
  mainGlyphColor: '#1b1916',
  secondaryGlyphColor: '#4a453c',
  scoreInfoColor: '#1b1916',
} as const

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

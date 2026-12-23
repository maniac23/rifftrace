export class ApiRequestError extends Error {
  readonly status: number
  readonly code: string
  readonly details: string[] | undefined

  constructor(status: number, code: string, message: string, details?: string[]) {
    super(message)
    this.name = 'ApiRequestError'
    this.status = status
    this.code = code
    this.details = details
  }
}

export function formatApiError(error: ApiRequestError, meta?: string): string {
  const details = error.details?.length ? ` ${error.details.join(' ')}` : ''
  return `${error.message}${details}${meta ? ` (${meta})` : ''}`
}

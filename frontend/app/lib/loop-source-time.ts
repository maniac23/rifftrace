/**
 * Minimum playable source-time loop span. Signalsmith's worklet subtracts one
 * loop length per 128-sample render quantum, so loops shorter than a quantum's
 * source advance cannot wrap reliably on the audio thread.
 */
export const LOOP_MIN_SOURCE_SPAN_SECONDS = 0.01

/**
 * Folds an unwrapped source position into `[startSeconds, endSeconds)` while
 * leaving positions below `startSeconds` (Pre-roll context) untouched.
 */
export function wrapSourceTime(
  unwrappedSeconds: number,
  startSeconds: number,
  endSeconds: number,
): number {
  const span = endSeconds - startSeconds
  if (!Number.isFinite(unwrappedSeconds) || !Number.isFinite(span) || span <= 0) {
    return unwrappedSeconds
  }
  if (unwrappedSeconds < startSeconds) return unwrappedSeconds
  const remainder = (unwrappedSeconds - startSeconds) % span
  const positiveOffset = remainder < 0 ? remainder + span : remainder
  const wrapped = startSeconds + positiveOffset
  return wrapped >= endSeconds ? startSeconds : wrapped
}

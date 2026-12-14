/** Exponential backoff with an upper bound: 1s, 2s, 4s ... capped at maxMs. */
export function backoffDelay(attempt: number, baseMs = 1000, maxMs = 30_000): number {
  const exp = Math.min(maxMs, baseMs * 2 ** Math.max(0, attempt))
  return Math.round(exp)
}

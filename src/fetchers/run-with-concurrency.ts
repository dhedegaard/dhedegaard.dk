/**
 * Run tasks with at most `limit` in flight; results come back in task order.
 * Tasks unfinished at `deadline` (epoch ms) settle as rejected with Error('deadline'),
 * and the signal passed to every task aborts, so their work stops too.
 */
export const runWithConcurrency = async <T>(
  tasks: readonly ((signal: AbortSignal) => Promise<T>)[],
  limit: number,
  deadline?: number
): Promise<PromiseSettledResult<T>[]> => {
  if (!Number.isInteger(limit) || limit < 1) {
    throw new RangeError('Concurrency limit must be a positive integer')
  }
  const results: (PromiseSettledResult<T> | undefined)[] = tasks.map(() => undefined)
  const deadlineController = new AbortController()
  let next = 0
  let expired = false
  const worker = async () => {
    while (!expired && next < tasks.length) {
      const index = next++
      const task = tasks[index]
      if (task == null) {
        return
      }
      try {
        results[index] = { status: 'fulfilled', value: await task(deadlineController.signal) }
      } catch (reason) {
        results[index] = { status: 'rejected', reason }
      }
    }
  }
  const workers = Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker))
  let timer: ReturnType<typeof setTimeout> | undefined
  const expiry =
    deadline == null
      ? null
      : new Promise<void>((resolve) => {
          timer = setTimeout(resolve, Math.max(0, deadline - Date.now()))
        })
  await (expiry == null ? workers : Promise.race([workers, expiry]))
  clearTimeout(timer)
  expired = true
  deadlineController.abort(new Error('deadline'))
  // Copy, so a task finishing after the deadline can't change the returned results.
  return results.map(
    (result): PromiseSettledResult<T> =>
      result ?? { status: 'rejected', reason: new Error('deadline') }
  )
}

/**
 * Runs `worker` over `items` with at most `concurrency` in flight.
 * Stops scheduling new items once `signal` is aborted; in-flight work is
 * allowed to settle. The worker is responsible for handling its own errors.
 */
export async function runPool<T>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<void>,
  signal?: AbortSignal,
): Promise<void> {
  const limit = Math.max(1, Math.min(Math.floor(concurrency) || 1, items.length));
  let next = 0;

  const lane = async (): Promise<void> => {
    while (!signal?.aborted) {
      const index = next++;
      if (index >= items.length) return;
      await worker(items[index] as T, index);
    }
  };

  await Promise.all(Array.from({ length: limit }, lane));
}

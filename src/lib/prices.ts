/** Fetches USD prices for CoinGecko ids through our caching API route. */
export async function fetchPrices(
  ids: readonly string[],
  signal?: AbortSignal,
): Promise<Record<string, number>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return {};

  const res = await fetch(`/api/prices?ids=${encodeURIComponent(unique.join(","))}`, { signal });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? `Price request failed (${res.status})`);
  }

  const data = (await res.json()) as { prices?: Record<string, number> };
  return data.prices ?? {};
}

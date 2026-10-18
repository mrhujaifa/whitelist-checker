import { NextResponse, type NextRequest } from "next/server";

export const runtime = "nodejs";

const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;
const MAX_IDS = 60;
const FETCH_TIMEOUT_MS = 8_000;
const REVALIDATE_SECONDS = 60;

type PriceMap = Record<string, number>;

const isPrice = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v > 0;

async function fromDefiLlama(ids: string[]): Promise<PriceMap> {
  // ids are validated against ID_PATTERN, so they are safe to put in the path.
  const keys = ids.map((id) => `coingecko:${id}`).join(",");
  const res = await fetch(`https://coins.llama.fi/prices/current/${keys}`, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    next: { revalidate: REVALIDATE_SECONDS },
  });
  if (!res.ok) throw new Error(`DefiLlama responded ${res.status}`);

  const json = (await res.json()) as { coins?: Record<string, { price?: unknown }> };
  const out: PriceMap = {};
  for (const id of ids) {
    const price = json.coins?.[`coingecko:${id}`]?.price;
    if (isPrice(price)) out[id] = price;
  }
  return out;
}

async function fromCoinGecko(ids: string[]): Promise<PriceMap> {
  const headers: Record<string, string> = { accept: "application/json" };
  if (process.env.COINGECKO_API_KEY) headers["x-cg-demo-api-key"] = process.env.COINGECKO_API_KEY;

  const res = await fetch(
    `https://api.coingecko.com/api/v3/simple/price?ids=${ids.join(",")}&vs_currencies=usd`,
    { headers, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), next: { revalidate: REVALIDATE_SECONDS } },
  );
  if (!res.ok) throw new Error(`CoinGecko responded ${res.status}`);

  const json = (await res.json()) as Record<string, { usd?: unknown }>;
  const out: PriceMap = {};
  for (const id of ids) {
    const price = json[id]?.usd;
    if (isPrice(price)) out[id] = price;
  }
  return out;
}

export async function GET(request: NextRequest) {
  const raw = request.nextUrl.searchParams.get("ids") ?? "";
  const ids = [...new Set(raw.split(",").map((s) => s.trim()).filter(Boolean))];

  if (ids.length === 0) return NextResponse.json({ prices: {} });
  if (ids.length > MAX_IDS || ids.some((id) => !ID_PATTERN.test(id))) {
    return NextResponse.json({ error: "Invalid ids parameter" }, { status: 400 });
  }

  const prices: PriceMap = {};
  const errors: string[] = [];

  for (const source of [fromDefiLlama, fromCoinGecko]) {
    const missing = ids.filter((id) => !(id in prices));
    if (missing.length === 0) break;
    try {
      Object.assign(prices, await source(missing));
    } catch (error) {
      errors.push(error instanceof Error ? error.message : "price source failed");
    }
  }

  if (Object.keys(prices).length === 0) {
    return NextResponse.json({ error: `Price lookup failed: ${errors.join("; ")}` }, { status: 502 });
  }

  return NextResponse.json(
    { prices },
    { headers: { "Cache-Control": `public, s-maxage=${REVALIDATE_SECONDS}, stale-while-revalidate=300` } },
  );
}

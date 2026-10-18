import type { ChainConfig } from "./types";

export const SUPPORTED_CHAIN_IDS = [42161, 1, 4663, 8453, 10] as const;
const SUPPORTED_CHAIN_SET: ReadonlySet<number> = new Set(SUPPORTED_CHAIN_IDS);
const ALCHEMY_HOST_BY_CHAIN: Readonly<Record<number, string>> = {
  1: "eth-mainnet",
  10: "opt-mainnet",
  8453: "base-mainnet",
  42161: "arb-mainnet",
  4663: "robinhood-mainnet",
};

/**
 * CoinGecko ids for native tokens that are NOT ETH. Chains whose native token
 * is ETH are handled by symbol (mainnets only). Anything missing here has an
 * unknown price; the user can enter one manually.
 */
const PRICE_ID_BY_CHAIN: Readonly<Record<number, string>> = {
  1: "ethereum",
  56: "binancecoin",
  204: "binancecoin",
  137: "polygon-ecosystem-token",
  43114: "avalanche-2",
  250: "fantom",
  146: "sonic-3",
  100: "xdai",
  42220: "celo",
  5000: "mantle",
  1284: "moonbeam",
  1285: "moonriver",
  25: "crypto-com-chain",
  1088: "metis-token",
  8217: "kaia",
  80094: "berachain-bera",
  1329: "sei-network",
  999: "hyperliquid",
  747: "flow",
  2020: "ronin",
  1116: "coredaoorg",
};

function resolvePriceId(id: number, symbol: string, testnet: boolean): string | undefined {
  const mapped = PRICE_ID_BY_CHAIN[id];
  if (mapped) return mapped;
  return !testnet && symbol === "ETH" ? "ethereum" : undefined;
}

export function resolveRpcUrl(id: number, fallback: string, apiKey?: string): string {
  const host = ALCHEMY_HOST_BY_CHAIN[id];
  const key = apiKey?.trim();
  return host && key ? `https://${host}.g.alchemy.com/v2/${key}` : fallback;
}

interface ViemChainLike {
  id: number;
  name: string;
  testnet?: boolean;
  nativeCurrency: { symbol: string; decimals: number };
  rpcUrls: { default: { http: readonly string[] } };
}

function isChainLike(value: unknown): value is ViemChainLike {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Partial<ViemChainLike>;
  return (
    typeof v.id === "number" &&
    typeof v.name === "string" &&
    typeof v.nativeCurrency?.symbol === "string" &&
    typeof v.nativeCurrency?.decimals === "number" &&
    Array.isArray(v.rpcUrls?.default?.http)
  );
}

let cache: Promise<ChainConfig[]> | undefined;

/** Loads the five supported mainnets from viem, in the configured display order. */
export function loadChains(): Promise<ChainConfig[]> {
  cache ??= import("viem/chains").then((mod) => {
    const list = SUPPORTED_CHAIN_IDS.flatMap((id) => {
      const value = Object.values(mod).find((candidate) => isChainLike(candidate) && candidate.id === id);
      if (!value || !isChainLike(value)) return [];
      const testnet = Boolean(value.testnet);
      const symbol = value.nativeCurrency.symbol;
      return [{
        id: value.id,
        name: value.name,
        symbol,
        decimals: value.nativeCurrency.decimals,
        rpcUrl: resolveRpcUrl(
          value.id,
          value.rpcUrls.default.http[0] ?? "",
          process.env.NEXT_PUBLIC_ALCHEMY_API_KEY,
        ),
        testnet,
        priceId: resolvePriceId(value.id, symbol, testnet),
      }];
    });

    return list;
  });

  // Allow a retry after a failed dynamic import.
  cache.catch(() => {
    cache = undefined;
  });
  return cache;
}

export function isValidRpcUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

export function isSupportedChainId(id: number): boolean {
  return SUPPORTED_CHAIN_SET.has(id);
}

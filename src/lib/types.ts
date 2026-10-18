export type Mode = "any" | "all" | "sum";

export interface ChainConfig {
  id: number;
  name: string;
  symbol: string;
  decimals: number;
  /** Default public RPC. Empty string means the user must supply one. */
  rpcUrl: string;
  testnet: boolean;
  /** CoinGecko asset id used to price the native token. */
  priceId?: string;
}

export interface CheckCell {
  chainId: number;
  /** Native balance formatted in whole units (e.g. "0.0123"). */
  balance: string | null;
  usd: number | null;
  /** Outgoing transaction count (account nonce). */
  txCount: number | null;
  error?: string;
}

export interface Filters {
  minUsd: number;
  minTx: number;
  mode: Mode;
}

export interface WalletVerdict {
  passed: boolean;
  totalUsd: number;
  totalTx: number;
  matchedChainIds: number[];
  hasErrors: boolean;
  /** True when at least one successful cell had no known USD price. */
  hasUnpriced: boolean;
}

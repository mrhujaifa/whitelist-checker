import {
  createPublicClient,
  defineChain,
  formatUnits,
  http,
  type Address,
  type PublicClient,
} from "viem";
import { runPool } from "./pool";
import type { CheckCell } from "./types";

export interface ChainRun {
  id: number;
  name: string;
  symbol: string;
  decimals: number;
  rpcUrl: string;
  /** USD price of one native token, or null when unknown. */
  priceUsd: number | null;
}

export interface Pair {
  address: Address;
  chainId: number;
}

export interface RunOptions {
  pairs: readonly Pair[];
  chains: readonly ChainRun[];
  concurrency: number;
  signal: AbortSignal;
  onCell: (address: Address, cell: CheckCell) => void;
  onProgress: (done: number, total: number) => void;
}

const REQUEST_TIMEOUT_MS = 12_000;
const PREFLIGHT_CONCURRENCY = 8;

export function errorMessage(error: unknown): string {
  if (typeof error === "object" && error !== null && "shortMessage" in error) {
    const short = (error as { shortMessage: unknown }).shortMessage;
    if (typeof short === "string" && short) return short;
  }
  if (error instanceof Error) return error.message.split("\n")[0] || "Unknown error";
  return "Unknown error";
}

function makeClient(run: ChainRun): PublicClient {
  const chain = defineChain({
    id: run.id,
    name: run.name,
    nativeCurrency: { name: run.symbol, symbol: run.symbol, decimals: run.decimals },
    rpcUrls: { default: { http: [run.rpcUrl] } },
  });
  return createPublicClient({
    chain,
    transport: http(run.rpcUrl, { timeout: REQUEST_TIMEOUT_MS, retryCount: 2, retryDelay: 400 }),
  });
}

function failed(chainId: number, error: string): CheckCell {
  return { chainId, balance: null, usd: null, txCount: null, error };
}

/**
 * Reads native balance and outgoing tx count (nonce) for every address/chain
 * pair. Each chain's RPC is verified once up front (eth_chainId must match) so
 * a wrong or dead RPC fails fast instead of producing one error per wallet.
 * Results stream through `onCell`; nothing is emitted after `signal` aborts.
 */
export async function runChecks(options: RunOptions): Promise<void> {
  const { pairs, chains, concurrency, signal, onCell, onProgress } = options;
  const runs = new Map(chains.map((c) => [c.id, c]));
  const clients = new Map<number, PublicClient>();
  const badChains = new Map<number, string>();

  const chainIds = [...new Set(pairs.map((p) => p.chainId))];
  await runPool(
    chainIds,
    PREFLIGHT_CONCURRENCY,
    async (chainId) => {
      const run = runs.get(chainId);
      if (!run) {
        badChains.set(chainId, "Chain is not configured");
        return;
      }
      try {
        const client = makeClient(run);
        const remoteId = await client.getChainId();
        if (remoteId !== run.id) {
          throw new Error(`RPC returned chain id ${remoteId}, expected ${run.id}`);
        }
        clients.set(chainId, client);
      } catch (error) {
        badChains.set(chainId, errorMessage(error));
      }
    },
    signal,
  );

  const total = pairs.length;
  let done = 0;

  await runPool(
    pairs,
    concurrency,
    async ({ address, chainId }) => {
      const run = runs.get(chainId);
      const client = clients.get(chainId);
      let cell: CheckCell;

      if (!run || !client) {
        cell = failed(chainId, badChains.get(chainId) ?? "Chain is not available");
      } else {
        try {
          const [balance, txCount] = await Promise.all([
            client.getBalance({ address }),
            client.getTransactionCount({ address }),
          ]);
          const native = formatUnits(balance, run.decimals);
          cell = {
            chainId,
            balance: native,
            usd: run.priceUsd === null ? null : Number(native) * run.priceUsd,
            txCount,
          };
        } catch (error) {
          cell = failed(chainId, errorMessage(error));
        }
      }

      if (signal.aborted) return;
      onCell(address, cell);
      done += 1;
      onProgress(done, total);
    },
    signal,
  );
}

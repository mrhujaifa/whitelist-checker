import type { CheckCell, Filters, WalletVerdict } from "./types";

function cellPasses(cell: CheckCell, f: Filters): boolean {
  if (cell.error || cell.txCount === null) return false;
  // A chain with no known price can only satisfy a $0 minimum.
  const usdOk = f.minUsd <= 0 || (cell.usd !== null && cell.usd >= f.minUsd);
  return usdOk && cell.txCount >= f.minTx;
}

/**
 * Decides whether a wallet satisfies the filters.
 *  - any: at least one chain meets BOTH thresholds on its own
 *  - all: every checked chain meets both thresholds
 *  - sum: totals across all chains meet both thresholds
 * Errored cells never count toward a pass; `hasErrors` lets the UI flag
 * results that may be false negatives.
 */
export function evaluateWallet(cells: readonly CheckCell[], f: Filters): WalletVerdict {
  const ok = cells.filter((c) => !c.error && c.txCount !== null);

  const totalUsd = ok.reduce((sum, c) => sum + (c.usd ?? 0), 0);
  const totalTx = ok.reduce((sum, c) => sum + (c.txCount ?? 0), 0);
  const matchedChainIds = cells.filter((c) => cellPasses(c, f)).map((c) => c.chainId);

  let passed: boolean;
  switch (f.mode) {
    case "any":
      passed = matchedChainIds.length > 0;
      break;
    case "all":
      passed = cells.length > 0 && matchedChainIds.length === cells.length;
      break;
    case "sum":
      passed = ok.length > 0 && totalUsd >= f.minUsd && totalTx >= f.minTx;
      break;
  }

  return {
    passed,
    totalUsd,
    totalTx,
    matchedChainIds,
    hasErrors: cells.some((c) => Boolean(c.error)),
    hasUnpriced: ok.some((c) => c.usd === null),
  };
}

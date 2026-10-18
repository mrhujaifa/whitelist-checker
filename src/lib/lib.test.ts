import { describe, expect, it } from "vitest";
import { parseAddresses } from "./addresses";
import { loadChains, resolveRpcUrl } from "./chains";
import { toAddressList, toCsv, toDetailedCsv } from "./csv";
import { evaluateWallet } from "./evaluate";
import { runPool } from "./pool";
import { DEFAULT_SETTINGS } from "./settings";
import type { CheckCell, Filters } from "./types";

const cell = (chainId: number, usd: number | null, txCount: number | null, error?: string): CheckCell => ({
  chainId,
  balance: usd === null ? null : String(usd),
  usd,
  txCount,
  error,
});

describe("parseAddresses", () => {
  const a = "0x52908400098527886E0F7030069857D2E4169EE7"; // valid EIP-55 sample
  const lower = a.toLowerCase();

  it("accepts mixed separators, dedupes case-insensitively, and checksums output", () => {
    const r = parseAddresses(`${lower}, "${a}"; 0x0000000000000000000000000000000000000001\n`);
    expect(r.valid).toEqual([a, "0x0000000000000000000000000000000000000001"]);
    expect(r.duplicates).toBe(1);
    expect(r.invalid).toEqual([]);
  });

  it("rejects bad checksums, wrong lengths and junk", () => {
    const badChecksum = "0x52908400098527886E0F7030069857D2E4169Ee7";
    const r = parseAddresses(`${badChecksum} 0x123 hello`);
    expect(r.valid).toEqual([]);
    expect(r.invalid).toHaveLength(3);
  });
});

describe("evaluateWallet", () => {
  const f = (mode: Filters["mode"], minUsd = 5, minTx = 50): Filters => ({ mode, minUsd, minTx });

  it("any: needs one chain with BOTH thresholds", () => {
    const split = [cell(1, 10, 3), cell(8453, 0.5, 80)];
    expect(evaluateWallet(split, f("any")).passed).toBe(false);
    expect(evaluateWallet([...split, cell(10, 6, 51)], f("any"))).toMatchObject({
      passed: true,
      matchedChainIds: [10],
    });
  });

  it("all: every chain must pass", () => {
    expect(evaluateWallet([cell(1, 9, 60), cell(10, 5, 50)], f("all")).passed).toBe(true);
    expect(evaluateWallet([cell(1, 9, 60), cell(10, 4.99, 50)], f("all")).passed).toBe(false);
  });

  it("sum: totals across chains", () => {
    const v = evaluateWallet([cell(1, 3, 30), cell(10, 2, 20)], f("sum"));
    expect(v).toMatchObject({ passed: true, totalUsd: 5, totalTx: 50 });
  });

  it("boundaries are inclusive", () => {
    expect(evaluateWallet([cell(1, 5, 50)], f("any")).passed).toBe(true);
  });

  it("errors never pass and are flagged", () => {
    const v = evaluateWallet([cell(1, null, null, "rpc down")], f("any", 0, 0));
    expect(v).toMatchObject({ passed: false, hasErrors: true });
  });

  it("unpriced chains only satisfy a $0 minimum", () => {
    const unpriced = [cell(999999, null, 100)];
    expect(evaluateWallet(unpriced, f("any", 5, 50)).passed).toBe(false);
    expect(evaluateWallet(unpriced, f("any", 0, 50))).toMatchObject({ passed: true, hasUnpriced: true });
  });
});

describe("runPool", () => {
  it("never exceeds the concurrency limit and visits every item", async () => {
    let active = 0;
    let peak = 0;
    const seen: number[] = [];
    await runPool([...Array(25).keys()], 4, async (n) => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 2));
      seen.push(n);
      active -= 1;
    });
    expect(peak).toBeLessThanOrEqual(4);
    expect(seen.sort((x, y) => x - y)).toEqual([...Array(25).keys()]);
  });

  it("stops scheduling after abort", async () => {
    const controller = new AbortController();
    let ran = 0;
    await runPool(
      [...Array(100).keys()],
      2,
      async () => {
        ran += 1;
        if (ran === 5) controller.abort();
        await new Promise((r) => setTimeout(r, 1));
      },
      controller.signal,
    );
    expect(ran).toBeLessThan(10);
  });
});

describe("toCsv", () => {
  it("escapes quotes, commas, newlines and neutralises formulas", () => {
    expect(toCsv([["a,b", 'say "hi"', "=SUM(A1)", null, true, 3]])).toBe(
      `"a,b","say ""hi""",'=SUM(A1),,true,3`,
    );
  });

  it("exports a detail row for every configured chain and an address-only list", () => {
    const wallets = [
      {
        address: "0x1111111111111111111111111111111111111111",
        passed: true,
        totalUsd: 8.25,
        totalTx: 12,
        cells: [
          { chainId: 1, balance: "0.5", usd: 8.25, txCount: 12 },
          { chainId: 10, balance: null, usd: null, txCount: null, error: "RPC unavailable" },
        ],
      },
    ];
    const chains = [
      { id: 1, name: "Ethereum", symbol: "ETH" },
      { id: 10, name: "Optimism", symbol: "ETH" },
    ];

    expect(toDetailedCsv(wallets, chains)).toBe(
      "address,wallet_passed,total_usd,total_tx,1_ethereum_balance_eth,1_ethereum_balance_usd,1_ethereum_tx_count,1_ethereum_error,10_optimism_balance_eth,10_optimism_balance_usd,10_optimism_tx_count,10_optimism_error\r\n" +
        "0x1111111111111111111111111111111111111111,true,8.25,12,0.5,8.25,12,,,,,RPC unavailable",
    );
    expect(toAddressList(wallets)).toBe("0x1111111111111111111111111111111111111111");
  });
});

describe("chains", () => {
  it("builds the configured Alchemy mainnet endpoints without hardcoding credentials", () => {
    const key = "test-key";
    expect(resolveRpcUrl(4663, "fallback", key)).toBe(
      "https://robinhood-mainnet.g.alchemy.com/v2/test-key",
    );
    expect(resolveRpcUrl(1, "fallback", key)).toBe(
      "https://eth-mainnet.g.alchemy.com/v2/test-key",
    );
    expect(resolveRpcUrl(8453, "fallback", key)).toBe(
      "https://base-mainnet.g.alchemy.com/v2/test-key",
    );
    expect(resolveRpcUrl(10, "fallback", key)).toBe(
      "https://opt-mainnet.g.alchemy.com/v2/test-key",
    );
    expect(resolveRpcUrl(42161, "fallback", key)).toBe(
      "https://arb-mainnet.g.alchemy.com/v2/test-key",
    );
    expect(resolveRpcUrl(4663, "fallback", "  ")).toBe("fallback");
  });

  it("loads exactly the five supported mainnets in their configured order", async () => {
    const chains = await loadChains();
    const ids = chains.map((c) => c.id);
    expect(ids).toEqual([42161, 1, 4663, 8453, 10]);
    expect(new Set(ids).size).toBe(5);
    expect(chains.find((c) => c.id === 4663)?.name).toBe("Robinhood Chain");
    expect(chains.find((c) => c.id === 8453)?.priceId).toBe("ethereum");
    expect(chains.find((c) => c.id === 42161)?.priceId).toBe("ethereum");
    expect(chains.find((c) => c.id === 10)?.priceId).toBe("ethereum");
  });

  it("selects all five supported mainnets by default", () => {
    expect(DEFAULT_SETTINGS.selected).toEqual([42161, 1, 4663, 8453, 10]);
  });
});

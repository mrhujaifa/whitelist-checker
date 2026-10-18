import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getAddress, type Address } from "viem";
import { runChecks, type ChainRun } from "./checker";
import type { CheckCell } from "./types";

const RICH = getAddress("0x1111111111111111111111111111111111111111");
const POOR = getAddress("0x2222222222222222222222222222222222222222");
const BROKEN = getAddress("0x3333333333333333333333333333333333333333");

const ONE_ETH = 10n ** 18n;
const state: Record<string, { balance: bigint; nonce: number }> = {
  [RICH.toLowerCase()]: { balance: 3n * ONE_ETH, nonce: 120 },
  [POOR.toLowerCase()]: { balance: 0n, nonce: 0 },
};

function startRpc(chainId: number): Promise<{ server: Server; url: string }> {
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      const handle = (call: { id: number; method: string; params: unknown[] }) => {
        const base = { jsonrpc: "2.0", id: call.id };
        if (call.method === "eth_chainId") return { ...base, result: `0x${chainId.toString(16)}` };
        const address = String(call.params[0]).toLowerCase();
        if (address === BROKEN.toLowerCase()) return { ...base, error: { code: -32000, message: "boom" } };
        const account = state[address] ?? { balance: 0n, nonce: 0 };
        if (call.method === "eth_getBalance") return { ...base, result: `0x${account.balance.toString(16)}` };
        if (call.method === "eth_getTransactionCount") return { ...base, result: `0x${account.nonce.toString(16)}` };
        return { ...base, error: { code: -32601, message: "method not found" } };
      };
      const parsed = JSON.parse(body);
      const out = Array.isArray(parsed) ? parsed.map(handle) : handle(parsed);
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(out));
    });
  });
  return new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () =>
      resolve({ server, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` }),
    ),
  );
}

describe("runChecks (mock JSON-RPC)", () => {
  const servers: Server[] = [];
  let good: ChainRun;
  let mismatched: ChainRun;

  beforeAll(async () => {
    const a = await startRpc(777);
    const b = await startRpc(1); // claims to be chain 1 …
    servers.push(a.server, b.server);
    good = { id: 777, name: "Mock", symbol: "MCK", decimals: 18, rpcUrl: a.url, priceUsd: 2 };
    // … but we configure it as chain 888, so the preflight must reject it.
    mismatched = { id: 888, name: "Wrong", symbol: "WRG", decimals: 18, rpcUrl: b.url, priceUsd: 1 };
  });
  afterAll(() => Promise.all(servers.map((s) => new Promise((r) => s.close(r)))));

  it("reads balance, USD value and nonce; isolates per-wallet and per-chain failures", async () => {
    const cells = new Map<string, CheckCell>();
    const progress: number[] = [];
    const addresses: Address[] = [RICH, POOR, BROKEN];

    await runChecks({
      pairs: addresses.flatMap((address) => [good, mismatched].map((c) => ({ address, chainId: c.id }))),
      chains: [good, mismatched],
      concurrency: 4,
      signal: new AbortController().signal,
      onCell: (address, cell) => cells.set(`${address}:${cell.chainId}`, cell),
      onProgress: (done) => progress.push(done),
    });

    expect(cells.get(`${RICH}:777`)).toEqual({ chainId: 777, balance: "3", usd: 6, txCount: 120 });
    expect(cells.get(`${POOR}:777`)).toEqual({ chainId: 777, balance: "0", usd: 0, txCount: 0 });
    expect(cells.get(`${BROKEN}:777`)?.error).toBeTruthy();
    expect(cells.get(`${BROKEN}:777`)?.txCount).toBeNull();

    for (const address of addresses) {
      expect(cells.get(`${address}:888`)?.error).toMatch(/chain id 1, expected 888/);
    }
    expect(cells.size).toBe(6);
    expect(progress.at(-1)).toBe(6);
  });

  it("emits nothing once aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    const seen: unknown[] = [];
    await runChecks({
      pairs: [{ address: RICH, chainId: 777 }],
      chains: [good],
      concurrency: 1,
      signal: controller.signal,
      onCell: (_a, cell) => seen.push(cell),
      onProgress: () => undefined,
    });
    expect(seen).toEqual([]);
  });

  it("reports an unreachable RPC as an error instead of throwing", async () => {
    const dead: ChainRun = { ...good, rpcUrl: "http://127.0.0.1:1" };
    const cells: CheckCell[] = [];
    await runChecks({
      pairs: [{ address: RICH, chainId: 777 }],
      chains: [dead],
      concurrency: 1,
      signal: new AbortController().signal,
      onCell: (_a, cell) => cells.push(cell),
      onProgress: () => undefined,
    });
    expect(cells).toHaveLength(1);
    expect(cells[0]?.error).toBeTruthy();
  }, 30_000);
});

"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Address } from "viem";
import { parseAddresses } from "@/lib/addresses";
import { isValidRpcUrl, loadChains } from "@/lib/chains";
import { runChecks, type ChainRun, type Pair } from "@/lib/checker";
import { toAddressList, toDetailedCsv } from "@/lib/csv";
import { evaluateWallet } from "@/lib/evaluate";
import { fetchPrices } from "@/lib/prices";
import {
  DEFAULT_SETTINGS,
  MAX_CONCURRENCY,
  loadSettings,
  saveSettings,
  type Settings,
} from "@/lib/settings";
import type { ChainConfig, CheckCell, Mode } from "@/lib/types";
import { ChainPicker } from "./ChainPicker";
import { NumberInput } from "./NumberInput";
import { ResultsTable, type Row } from "./ResultsTable";

const MAX_ADDRESSES = 6_000;
const MAX_TASKS = 50_000;
const FLUSH_INTERVAL_MS = 120;

type Tab = "all" | "passed" | "failed" | "errors";
type Results = Record<string, Record<number, CheckCell>>;
type Notice = { kind: "error" | "warn" | "info"; text: string } | null;

const MODE_HELP: Record<Mode, string> = {
  any: "Pass if at least one chain meets both minimums on its own.",
  all: "Pass only if every selected chain meets both minimums.",
  sum: "Pass if the totals across all selected chains meet both minimums.",
};

export function Checker() {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [hydrated, setHydrated] = useState(false);
  const [builtin, setBuiltin] = useState<ChainConfig[]>([]);
  const [chainsError, setChainsError] = useState<string | null>(null);
  const [autoPrices, setAutoPrices] = useState<Record<string, number>>({});
  const [addressText, setAddressText] = useState("");
  const [order, setOrder] = useState<Address[]>([]);
  const [results, setResults] = useState<Results>({});
  const [runChainList, setRunChainList] = useState<ChainRun[]>([]);
  const [running, setRunning] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [notice, setNotice] = useState<Notice>(null);
  const [tab, setTab] = useState<Tab>("all");

  const abortRef = useRef<AbortController | null>(null);
  const bufferRef = useRef<Array<[Address, CheckCell]>>([]);

  // Settings: load once on the client, then persist on change.
  useEffect(() => {
    setSettings(loadSettings());
    setHydrated(true);
  }, []);
  useEffect(() => {
    if (hydrated) saveSettings(settings);
  }, [settings, hydrated]);

  useEffect(() => {
    loadChains().then(setBuiltin, (error: unknown) =>
      setChainsError(error instanceof Error ? error.message : "Failed to load chain list"),
    );
  }, []);

  useEffect(() => () => abortRef.current?.abort(), []);

  const patch = useCallback((partial: Partial<Settings>) => {
    setSettings((s) => ({ ...s, ...partial }));
  }, []);

  const allChains = builtin;
  const chainById = useMemo(() => new Map(allChains.map((c) => [c.id, c])), [allChains]);
  const selectedChains = useMemo(
    () =>
      settings.selected
        .map((id) => chainById.get(id))
        .filter((c): c is ChainConfig => c !== undefined),
    [settings.selected, chainById],
  );

  // Keep price hints for the selected chains fresh (the API route caches for 60s).
  const priceIdKey = useMemo(
    () => [...new Set(selectedChains.map((c) => c.priceId).filter(Boolean))].sort().join(","),
    [selectedChains],
  );
  useEffect(() => {
    if (!priceIdKey) return;
    const controller = new AbortController();
    fetchPrices(priceIdKey.split(","), controller.signal).then(
      (prices) => setAutoPrices((prev) => ({ ...prev, ...prices })),
      () => undefined, // hints only; the run itself re-fetches and reports failures
    );
    return () => controller.abort();
  }, [priceIdKey]);

  const parsed = useMemo(() => parseAddresses(addressText), [addressText]);

  const labels = useMemo(
    () => new Map(runChainList.map((c) => [c.id, { name: c.name, symbol: c.symbol }])),
    [runChainList],
  );

  const rows: Row[] = useMemo(
    () =>
      order.map((address) => {
        const cells = Object.values(results[address] ?? {});
        return { address, cells, verdict: evaluateWallet(cells, settings) };
      }),
    [order, results, settings],
  );

  const counts = useMemo(
    () => ({
      all: rows.length,
      passed: rows.filter((r) => r.verdict.passed).length,
      failed: rows.filter((r) => !r.verdict.passed).length,
      errors: rows.filter((r) => r.verdict.hasErrors).length,
    }),
    [rows],
  );

  const visibleRows = useMemo(() => {
    switch (tab) {
      case "passed":
        return rows.filter((r) => r.verdict.passed);
      case "failed":
        return rows.filter((r) => !r.verdict.passed);
      case "errors":
        return rows.filter((r) => r.verdict.hasErrors);
      default:
        return rows;
    }
  }, [rows, tab]);
  const matchedRows = useMemo(() => rows.filter((row) => row.verdict.passed), [rows]);

  const flush = useCallback(() => {
    const batch = bufferRef.current;
    if (batch.length === 0) return;
    bufferRef.current = [];
    setResults((prev) => {
      const next = { ...prev };
      for (const [address, cell] of batch) {
        next[address] = { ...next[address], [cell.chainId]: cell };
      }
      return next;
    });
  }, []);

  const execute = useCallback(
    async (pairs: Pair[], chains: ChainRun[]) => {
      const controller = new AbortController();
      abortRef.current = controller;
      setRunning(true);
      setStopping(false);
      setProgress({ done: 0, total: pairs.length });

      const timer = window.setInterval(flush, FLUSH_INTERVAL_MS);
      try {
        await runChecks({
          pairs,
          chains,
          concurrency: settings.concurrency,
          signal: controller.signal,
          onCell: (address, cell) => bufferRef.current.push([address, cell]),
          onProgress: (done, total) => setProgress({ done, total }),
        });
      } catch (error) {
        setNotice({
          kind: "error",
          text: error instanceof Error ? error.message : "Unexpected error during the check",
        });
      } finally {
        window.clearInterval(timer);
        flush();
        setRunning(false);
        setStopping(false);
        abortRef.current = null;
      }
    },
    [flush, settings.concurrency],
  );

  const start = useCallback(async () => {
    setNotice(null);

    if (parsed.valid.length === 0) {
      setNotice({ kind: "error", text: "Add at least one valid wallet address." });
      return;
    }
    if (parsed.valid.length > MAX_ADDRESSES) {
      setNotice({ kind: "error", text: `Too many addresses (max ${MAX_ADDRESSES}).` });
      return;
    }
    if (selectedChains.length === 0) {
      setNotice({ kind: "error", text: "Select at least one chain." });
      return;
    }
    const total = parsed.valid.length * selectedChains.length;
    if (total > MAX_TASKS) {
      setNotice({
        kind: "error",
        text: `${total.toLocaleString()} lookups is too many (max ${MAX_TASKS.toLocaleString()}). Reduce wallets or chains.`,
      });
      return;
    }

    const badRpc = selectedChains.find((c) => !isValidRpcUrl(settings.rpc[c.id] || c.rpcUrl));
    if (badRpc) {
      setNotice({ kind: "error", text: `${badRpc.name} needs a valid RPC URL (use the RPC override).` });
      return;
    }

    // Resolve prices fresh; a failure only means "unknown", never a hard stop.
    let prices: Record<string, number> = autoPrices;
    const ids = selectedChains.flatMap((c) => (c.priceId ? [c.priceId] : []));
    try {
      prices = { ...autoPrices, ...(await fetchPrices(ids)) };
      setAutoPrices(prices);
    } catch {
      // fall through with whatever prices we already have
    }

    const chains: ChainRun[] = selectedChains.map((c) => ({
      id: c.id,
      name: c.name,
      symbol: c.symbol,
      decimals: c.decimals,
      rpcUrl: settings.rpc[c.id] || c.rpcUrl,
      priceUsd: settings.price[c.id] ?? (c.priceId ? (prices[c.priceId] ?? null) : null),
    }));

    const unpriced = chains.filter((c) => c.priceUsd === null).map((c) => c.name);
    if (unpriced.length > 0 && settings.minUsd > 0) {
      setNotice({
        kind: "warn",
        text: `No USD price for ${unpriced.join(", ")} — those chains can't satisfy the USD minimum. Set a manual price to include them.`,
      });
    }

    const pairs: Pair[] = parsed.valid.flatMap((address) =>
      chains.map((c) => ({ address, chainId: c.id })),
    );

    bufferRef.current = [];
    setResults({});
    setOrder(parsed.valid);
    setRunChainList(chains);
    setTab("all");
    await execute(pairs, chains);
  }, [parsed.valid, selectedChains, settings.rpc, settings.price, settings.minUsd, autoPrices, execute]);

  const retryFailed = useCallback(async () => {
    setNotice(null);
    const pairs: Pair[] = order.flatMap((address) =>
      Object.values(results[address] ?? {})
        .filter((c) => c.error)
        .map((c) => ({ address, chainId: c.chainId })),
    );
    if (pairs.length === 0) return;
    await execute(pairs, runChainList);
  }, [order, results, runChainList, execute]);

  const stop = () => {
    setStopping(true);
    abortRef.current?.abort();
  };

  const copyPassed = async () => {
    const passed = matchedRows.map((r) => r.address);
    try {
      await navigator.clipboard.writeText(passed.join("\n"));
      setNotice({ kind: "info", text: `Copied ${passed.length} passing address(es).` });
    } catch {
      setNotice({ kind: "error", text: "Clipboard access was denied by the browser." });
    }
  };

  const downloadMatchedDetails = () => {
    const wallets = matchedRows.map(({ address, cells, verdict }) => ({
      address,
      cells,
      passed: verdict.passed,
      totalUsd: verdict.totalUsd,
      totalTx: verdict.totalTx,
    }));
    const csvChains = runChainList.map(({ id, name, symbol }) => ({ id, name, symbol }));
    downloadFile(
      toDetailedCsv(wallets, csvChains),
      "text/csv;charset=utf-8",
      `wallet-details-${new Date().toISOString().slice(0, 10)}.csv`,
    );
  };

  const downloadMatchedAddresses = () => {
    const addresses = toAddressList(matchedRows);
    downloadFile(
      addresses,
      "text/plain;charset=utf-8",
      `wallet-addresses-${new Date().toISOString().slice(0, 10)}.txt`,
    );
  };

  const toggleChain = (id: number) =>
    setSettings((s) => ({
      ...s,
      selected: s.selected.includes(id) ? s.selected.filter((x) => x !== id) : [...s.selected, id],
    }));

  const setRpc = (id: number, value: string) =>
    setSettings((s) => {
      const rpc = { ...s.rpc };
      if (value) rpc[id] = value;
      else delete rpc[id];
      return { ...s, rpc };
    });

  const setPrice = (id: number, value: number | undefined) =>
    setSettings((s) => {
      const price = { ...s.price };
      if (value === undefined) delete price[id];
      else price[id] = value;
      return { ...s, price };
    });

  const percent = progress.total ? Math.round((progress.done / progress.total) * 100) : 0;
  const hasResults = order.length > 0;
  const lookupCount = parsed.valid.length * selectedChains.length;

  return (
      <div className="stack gap">
        <section className="card stack" aria-labelledby="filters-title">
          <h2 id="filters-title">1. Filters</h2>
          <div className="grid-3">
            <label className="field">
              <span>Minimum balance (USD)</span>
              <NumberInput
                value={settings.minUsd}
                onCommit={(v) => patch({ minUsd: v ?? 0 })}
                placeholder="5"
              />
            </label>
            <label className="field">
              <span>Minimum transactions</span>
              <NumberInput
                integer
                value={settings.minTx}
                onCommit={(v) => patch({ minTx: v ?? 0 })}
                placeholder="50"
              />
            </label>
            <label className="field">
              <span>Match mode</span>
              <select
                className="input"
                value={settings.mode}
                onChange={(e) => patch({ mode: e.target.value as Mode })}
              >
                <option value="any">Any chain</option>
                <option value="all">Every chain</option>
                <option value="sum">Combined total</option>
              </select>
            </label>
          </div>
          <p className="muted small-text">
            {MODE_HELP[settings.mode]} Filters re-apply instantly to finished results — no re-scan needed.
            “Transactions” is the outgoing count (account nonce), the most reliable figure an RPC can give.
          </p>
        </section>

        <section className="card stack" aria-labelledby="chains-title">
          <h2 id="chains-title">2. Networks</h2>
          {chainsError ? <p className="error-text">{chainsError}</p> : null}
          {builtin.length === 0 && !chainsError ? <p className="muted">Loading networks…</p> : null}
          {builtin.length > 0 ? (
            <ChainPicker
              chains={allChains}
              selected={settings.selected}
              rpc={settings.rpc}
              price={settings.price}
              autoPrices={autoPrices}
              disabled={running}
              onToggle={toggleChain}
              onReplaceSelection={(ids) => patch({ selected: ids })}
              onRpc={setRpc}
              onPrice={setPrice}
            />
          ) : null}
          <p className="muted small-text">
            Default RPCs are public and rate-limited. For big lists, paste your own RPC (Alchemy, Infura, etc.) in the override field.
          </p>
        </section>

        <section className="card stack" aria-labelledby="wallets-title">
          <h2 id="wallets-title">3. Wallets</h2>
          <textarea
            className="input mono textarea"
            rows={7}
            spellCheck={false}
            placeholder={"0xabc…\n0xdef…\n(one per line, or comma / space separated)"}
            aria-label="Wallet addresses"
            value={addressText}
            onChange={(e) => setAddressText(e.target.value)}
            disabled={running}
          />
          <div className="row wrap muted small-text">
            <span>{parsed.valid.length.toLocaleString()} valid</span>
            {parsed.duplicates > 0 ? <span>· {parsed.duplicates} duplicate(s) removed</span> : null}
            {parsed.invalid.length > 0 ? (
              <span className="error-text" title={parsed.invalid.slice(0, 20).join("\n")}>
                · {parsed.invalid.length} invalid (ignored)
              </span>
            ) : null}
            {lookupCount > 0 ? <span>· {lookupCount.toLocaleString()} lookups</span> : null}
          </div>

          <div className="row wrap">
            <label className="field inline">
              <span>Parallel requests</span>
              <NumberInput
                integer
                min={1}
                max={MAX_CONCURRENCY}
                value={settings.concurrency}
                onCommit={(v) => patch({ concurrency: v ?? DEFAULT_SETTINGS.concurrency })}
              />
            </label>
            <span className="grow" />
            {running ? (
              <button type="button" className="btn danger" onClick={stop} disabled={stopping}>
                {stopping ? "Stopping…" : "Stop"}
              </button>
            ) : (
              <button type="button" className="btn primary" onClick={start} disabled={!hydrated}>
                Check wallets
              </button>
            )}
          </div>

          {running ? (
            <div className="progress" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
              <div className="progress-bar" style={{ width: `${percent}%` }} />
              <span className="progress-text">
                {progress.done.toLocaleString()} / {progress.total.toLocaleString()} ({percent}%)
              </span>
            </div>
          ) : null}
        </section>

        {notice ? (
          <p className={`notice ${notice.kind}`} role={notice.kind === "error" ? "alert" : "status"}>
            {notice.text}
          </p>
        ) : null}

        {hasResults ? (
          <section className="card stack" aria-labelledby="results-title">
            <div className="row wrap">
              <h2 id="results-title" className="grow">
                Results
              </h2>
              <button type="button" className="btn small" onClick={copyPassed} disabled={running || counts.passed === 0}>
                Copy passed ({counts.passed})
              </button>
              <button
                type="button"
                className="btn small"
                onClick={downloadMatchedDetails}
                disabled={running || counts.passed === 0}
              >
                Download matched details CSV
              </button>
              <button
                type="button"
                className="btn small"
                onClick={downloadMatchedAddresses}
                disabled={running || counts.passed === 0}
              >
                Download matched addresses TXT
              </button>
              {counts.errors > 0 ? (
                <button type="button" className="btn small" onClick={retryFailed} disabled={running}>
                  Retry failed
                </button>
              ) : null}
            </div>
            <p className="muted small-text">
              Downloads contain only {counts.passed.toLocaleString()} wallets that pass the current filters.
              Detailed CSV includes each checked chain&apos;s native balance, USD value, outgoing transaction count and any RPC error.
              Transaction counts are account nonces; this does not include incoming transfers or full transaction histories.
            </p>

            <div className="tabs" role="tablist">
              {(["all", "passed", "failed", "errors"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  role="tab"
                  aria-selected={tab === t}
                  className={tab === t ? "tab active" : "tab"}
                  onClick={() => setTab(t)}
                >
                  {t[0]?.toUpperCase()}
                  {t.slice(1)} ({counts[t]})
                </button>
              ))}
            </div>

            <ResultsTable key={tab} rows={visibleRows} labels={labels} />
          </section>
        ) : null}
      </div>
    );
}

function downloadFile(content: string, type: string, filename: string): void {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

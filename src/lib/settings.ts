import { isSupportedChainId, isValidRpcUrl, SUPPORTED_CHAIN_IDS } from "./chains";
import type { Mode } from "./types";

export interface Settings {
  minUsd: number;
  minTx: number;
  mode: Mode;
  concurrency: number;
  selected: number[];
  rpc: Record<number, string>;
  price: Record<number, number>;
}

export const MAX_CONCURRENCY = 32;

export const DEFAULT_SETTINGS: Settings = {
  minUsd: 5,
  minTx: 50,
  mode: "any",
  concurrency: 8,
  selected: [...SUPPORTED_CHAIN_IDS],
  rpc: {},
  price: {},
};

const STORAGE_KEY = "evm-wallet-checker:v1";

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function num(v: unknown, fallback: number, min: number, max: number): number {
  return typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
}

function sanitize(raw: unknown): Settings {
  if (!isRecord(raw)) return DEFAULT_SETTINGS;

  const mode: Mode = raw.mode === "all" || raw.mode === "sum" || raw.mode === "any" ? raw.mode : "any";

  const selected = Array.isArray(raw.selected)
    ? [...new Set(raw.selected.filter(
        (x): x is number => Number.isSafeInteger(x) && isSupportedChainId(x),
      ))]
    : DEFAULT_SETTINGS.selected;

  const rpc: Record<number, string> = {};
  if (isRecord(raw.rpc)) {
    for (const [k, v] of Object.entries(raw.rpc)) {
      if (typeof v === "string" && isValidRpcUrl(v)) rpc[Number(k)] = v;
    }
  }

  const price: Record<number, number> = {};
  if (isRecord(raw.price)) {
    for (const [k, v] of Object.entries(raw.price)) {
      if (typeof v === "number" && Number.isFinite(v) && v >= 0) price[Number(k)] = v;
    }
  }

  return {
    minUsd: num(raw.minUsd, DEFAULT_SETTINGS.minUsd, 0, 1e12),
    minTx: Math.floor(num(raw.minTx, DEFAULT_SETTINGS.minTx, 0, 1e9)),
    mode,
    concurrency: Math.floor(num(raw.concurrency, DEFAULT_SETTINGS.concurrency, 1, MAX_CONCURRENCY)),
    selected,
    rpc,
    price,
  };
}

export function loadSettings(): Settings {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? sanitize(JSON.parse(raw)) : DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: Settings): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Storage may be unavailable (private mode, quota); the app works without it.
  }
}

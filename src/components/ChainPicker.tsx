"use client";

import { useMemo } from "react";
import type { ChainConfig } from "@/lib/types";
import { NumberInput } from "./NumberInput";

interface Props {
  chains: ChainConfig[];
  selected: number[];
  rpc: Record<number, string>;
  price: Record<number, number>;
  autoPrices: Record<string, number>;
  disabled: boolean;
  onToggle: (id: number) => void;
  onReplaceSelection: (ids: number[]) => void;
  onRpc: (id: number, value: string) => void;
  onPrice: (id: number, value: number | undefined) => void;
}

export function ChainPicker({
  chains,
  selected,
  rpc,
  price,
  autoPrices,
  disabled,
  onToggle,
  onReplaceSelection,
  onRpc,
  onPrice,
}: Props) {
  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const byId = useMemo(() => new Map(chains.map((c) => [c.id, c])), [chains]);

  const selectedChains = selected
    .map((id) => byId.get(id))
    .filter((c): c is ChainConfig => c !== undefined);

  return (
    <div className="stack">
      <div className="row wrap">
        <button
          type="button"
          className="btn small"
          disabled={disabled}
          onClick={() => onReplaceSelection(chains.map((chain) => chain.id))}
        >
          Select all five
        </button>
        <button
          type="button"
          className="btn small"
          disabled={disabled || selected.length === 0}
          onClick={() => onReplaceSelection([])}
        >
          Clear
        </button>
        <span className="muted small-text">Only Arbitrum, Ethereum, Robinhood, Base and Optimism are available.</span>
      </div>

      <div className="chain-list" role="listbox" aria-label="Available chains" aria-multiselectable>
        {chains.map((c) => (
          <label key={c.id} className="chain-option">
            <input
              type="checkbox"
              checked={selectedSet.has(c.id)}
              disabled={disabled}
              onChange={() => onToggle(c.id)}
            />
            <span className="grow">
              {c.name}
            </span>
            <span className="muted mono">
              {c.symbol} · {c.id}
            </span>
          </label>
        ))}
      </div>

      {selectedChains.length > 0 ? (
        <div className="selected">
          <div className="selected-head muted">
            <span>Selected ({selectedChains.length})</span>
            <span>Price override (USD)</span>
            <span>RPC override</span>
          </div>
          {selectedChains.map((c) => {
            const auto = c.priceId ? autoPrices[c.priceId] : undefined;
            return (
              <div key={c.id} className="selected-row">
                <div className="row">
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label={`Remove ${c.name}`}
                    disabled={disabled}
                    onClick={() => onToggle(c.id)}
                  >
                    ×
                  </button>
                  <span>
                    {c.name} <span className="muted mono">{c.symbol}</span>
                  </span>
                </div>
                <NumberInput
                  ariaLabel={`${c.name} price override`}
                  value={price[c.id]}
                  disabled={disabled}
                  placeholder={auto !== undefined ? `auto: ${auto}` : "unknown"}
                  onCommit={(v) => onPrice(c.id, v)}
                />
                <input
                  className="input"
                  aria-label={`${c.name} RPC override`}
                  placeholder={c.rpcUrl || "RPC URL required"}
                  disabled={disabled}
                  value={rpc[c.id] ?? c.rpcUrl}
                  onChange={(e) => onRpc(c.id, e.target.value.trim())}
                />
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

"use client";

import { useState } from "react";
import { fmtBalance, fmtUsd } from "@/lib/format";
import type { CheckCell, WalletVerdict } from "@/lib/types";
import type { Address } from "viem";

export interface Row {
  address: Address;
  cells: CheckCell[];
  verdict: WalletVerdict;
}

export interface ChainLabel {
  name: string;
  symbol: string;
}

interface Props {
  rows: Row[];
  labels: ReadonlyMap<number, ChainLabel>;
}

const PAGE_SIZE = 200;

function Chip({ cell, label, matched }: { cell: CheckCell; label: ChainLabel; matched: boolean }) {
  if (cell.error) {
    return (
      <span className="chip bad" title={cell.error}>
        {label.name}: error
      </span>
    );
  }
  const amount =
    cell.usd !== null ? fmtUsd(cell.usd) : `${fmtBalance(cell.balance)} ${label.symbol}`;
  return (
    <span className={matched ? "chip good" : "chip"}>
      {label.name} · {amount} · {cell.txCount} tx
    </span>
  );
}

export function ResultsTable({ rows, labels }: Props) {
  const [limit, setLimit] = useState(PAGE_SIZE);

  if (rows.length === 0) return <p className="muted pad">Nothing to show here.</p>;

  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>Result</th>
            <th>Address</th>
            <th className="num">Total USD</th>
            <th className="num">Total tx</th>
            <th>Chains</th>
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, limit).map(({ address, cells, verdict }) => {
            const matched = new Set(verdict.matchedChainIds);
            const visible = cells
              .filter((c) => c.error || (c.usd ?? 0) > 0 || (c.txCount ?? 0) > 0 || Number(c.balance) > 0)
              .sort((a, b) => Number(matched.has(b.chainId)) - Number(matched.has(a.chainId)) || (b.usd ?? 0) - (a.usd ?? 0));
            const hidden = cells.length - visible.length;

            return (
              <tr key={address}>
                <td>
                  <span className={verdict.passed ? "badge good" : "badge"}>
                    {verdict.passed ? "Pass" : "Fail"}
                  </span>
                  {verdict.hasErrors ? (
                    <span className="badge warn" title="Some chains failed; the result may be incomplete.">
                      Incomplete
                    </span>
                  ) : null}
                </td>
                <td>
                  <code className="addr">{address}</code>
                </td>
                <td className="num">
                  {fmtUsd(verdict.totalUsd)}
                  {verdict.hasUnpriced ? <span title="Some chains have no price"> *</span> : null}
                </td>
                <td className="num">{verdict.totalTx}</td>
                <td>
                  <div className="chips">
                    {visible.map((cell) => (
                      <Chip
                        key={cell.chainId}
                        cell={cell}
                        label={labels.get(cell.chainId) ?? { name: `#${cell.chainId}`, symbol: "" }}
                        matched={matched.has(cell.chainId)}
                      />
                    ))}
                    {hidden > 0 ? <span className="muted small-text">+{hidden} empty</span> : null}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {rows.length > limit ? (
        <button type="button" className="btn small block" onClick={() => setLimit((l) => l + PAGE_SIZE)}>
          Show more ({rows.length - limit} left)
        </button>
      ) : null}
    </div>
  );
}

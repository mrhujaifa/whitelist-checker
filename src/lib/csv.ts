import type { CheckCell } from "./types";

export type CsvValue = string | number | boolean | null | undefined;

export interface DetailedCsvWallet {
  address: string;
  passed: boolean;
  totalUsd: number;
  totalTx: number;
  cells: readonly CheckCell[];
}

export interface CsvChain {
  id: number;
  name: string;
  symbol: string;
}

// Cells starting with these characters can be executed as formulas by
// spreadsheet apps (CSV injection); prefix them with a single quote.
const FORMULA_PREFIX = /^[=+\-@\t\r]/;

function escapeCell(value: CsvValue): string {
  if (value === null || value === undefined) return "";
  let text = String(value);
  if (typeof value === "string" && FORMULA_PREFIX.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(rows: readonly (readonly CsvValue[])[]): string {
  return rows.map((row) => row.map(escapeCell).join(",")).join("\r\n");
}

function chainKey(chain: CsvChain): string {
  const name = chain.name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
  return `${chain.id}_${name}`;
}

export function toDetailedCsv(
  wallets: readonly DetailedCsvWallet[],
  chains: readonly CsvChain[],
): string {
  const header: CsvValue[] = ["address", "wallet_passed", "total_usd", "total_tx"];
  for (const chain of chains) {
    const key = chainKey(chain);
    header.push(
      `${key}_balance_${chain.symbol.toLowerCase()}`,
      `${key}_balance_usd`,
      `${key}_tx_count`,
      `${key}_error`,
    );
  }

  const body = wallets.map((wallet) => {
    const cells = new Map(wallet.cells.map((cell) => [cell.chainId, cell]));
    const row: CsvValue[] = [
      wallet.address,
      wallet.passed,
      wallet.totalUsd.toFixed(2),
      wallet.totalTx,
    ];

    for (const chain of chains) {
      const cell = cells.get(chain.id);
      row.push(
        cell?.balance ?? "",
        cell?.usd === null || cell?.usd === undefined ? "" : cell.usd.toFixed(2),
        cell?.txCount ?? "",
        cell?.error ?? "",
      );
    }

    return row;
  });

  return toCsv([header, ...body]);
}

export function toAddressList(wallets: readonly Pick<DetailedCsvWallet, "address">[]): string {
  return wallets.map((wallet) => wallet.address).join("\n");
}

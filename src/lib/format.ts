const usdFormatter = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 2,
});

const balanceFormatter = new Intl.NumberFormat("en-US", { maximumFractionDigits: 6 });

export function fmtUsd(value: number | null): string {
  if (value === null) return "—";
  if (value > 0 && value < 0.01) return "<$0.01";
  return usdFormatter.format(value);
}

export function fmtBalance(balance: string | null): string {
  if (balance === null) return "—";
  const n = Number(balance);
  if (n === 0) return "0";
  if (n < 0.000001) return "<0.000001";
  return balanceFormatter.format(n);
}

export function shortAddress(address: string): string {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

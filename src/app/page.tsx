import { Checker } from "@/components/Checker";

export default function Page() {
  return (
    <main className="container">
      <header className="header">
        <h1>EVM Wallet Checker</h1>
        <p className="muted">
          Filter up to 6,000 wallets by balance and transaction count across Arbitrum, Ethereum, Robinhood, Base and Optimism.
          Download matching addresses or full per-chain details.
        </p>
      </header>
      <Checker />
    </main>
  );
}

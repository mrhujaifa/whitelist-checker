# EVM Wallet Checker

Next.js (App Router) + viem. Filter up to 6,000 wallets by minimum USD balance and transaction count across Arbitrum, Ethereum, Robinhood, Base and Optimism.

## Run

```bash
npm install
npm run dev        # http://localhost:3000
npm test           # unit + mock-RPC tests
npm run build && npm start
```

Optional: `COINGECKO_API_KEY` (free demo key) in `.env.local` for the CoinGecko price fallback.
Optional: set `NEXT_PUBLIC_ALCHEMY_API_KEY` in `.env.local` to prefill the five supported RPC fields with Alchemy endpoints. This key is sent from the browser with RPC requests, so restrict it to your app's allowed origins and usage limits. Never commit the value.

## How it works

- **RPC calls run in the browser** (viem `getBalance` + `getTransactionCount`), so there is no server-side proxy to abuse (no SSRF) and your custom RPC URLs never leave your machine.
- Each chain's RPC is verified once per run (`eth_chainId` must match) so a wrong/dead RPC fails fast.
- **Prices** come from `/api/prices` (DefiLlama, CoinGecko fallback, 60s cache). Unknown price → set a manual override per chain.
- **Match modes**: any chain · every chain · combined total. Filters re-apply to finished results instantly.
- **Downloads**: export filter-matched wallets as detailed per-chain CSV or address-only TXT.
- "Transactions" = outgoing tx count (account nonce). Incoming transfers are not counted — plain RPCs cannot list them.
- Balance is the **native token** only (ETH, BNB, POL…), not ERC-20s.
- Settings (filters, selected supported chains, RPC/price overrides) persist in `localStorage`.

## Limits

Public default RPCs are rate-limited. For large lists use your own RPC (Alchemy/Infura/etc.) in the per-chain override.
Caps: 6,000 wallets, 50,000 lookups per run. Selecting all five chains means 30,000 lookups for 6,000 wallets.

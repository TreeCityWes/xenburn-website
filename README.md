# XenBurner website

The source of [burnxen.com](https://burnxen.com), where people burn XEN to earn XBURN.

With a browser wallet connected, visitors can:

- burn XEN for a chosen term and receive a lock NFT
- burn XBURN
- run Swap & Burn once a network's XEN threshold is reached
- view their NFTs, claim matured rewards, or end a lock early
- see burn, supply and price statistics

Supported networks: Ethereum, Base, Optimism, Polygon, PulseChain, Avalanche and BNB Chain. The Sepolia test network is also configured.

## Run it

You need Node.js and npm.

```sh
npm ci
npm start        # development server at http://localhost:3000
npm test         # tests
npm run build    # production build in build/
```

On a shell where `CI` is set, build with `CI=false npm run build`, as `vercel.json` does. Otherwise lint warnings stop the build.

The app needs no API keys or environment variables. `.env.production` only holds build options.

## Where things are

| Path | Contents |
| --- | --- |
| `src/constants/addresses.js` | Contract addresses for each network |
| `src/constants/chains.js` | Network names, RPC endpoints and block explorers |
| `src/contracts/*.json` | Contract ABIs the site uses |
| `src/context/WalletContext.js` | Wallet connection, network switching and balances |
| `src/context/GlobalDataContext.js` | NFTs, statistics and prices |
| `src/components/` | Burn, NFT and statistics screens |
| `public/x1-metadata.json` | XBURN token metadata |

Balances, NFTs and statistics are read from the contracts through the visitor's wallet. Prices and liquidity value come from [DexScreener](https://dexscreener.com). When it has no price for a token, the site shows "Unavailable".

The Solidity files in `src/contracts` are for reference and are not used by the site. They differ from the deployed contracts, including in how rewards are calculated, so check the deployed contract on the network's block explorer before relying on them.

## Status

The site is live, and `multi-chain` is the current branch. The contracts were audited in April 2025: [audit report](public/XBurnAudit-April2025.pdf) and [response](public/XBurnAudit-Response.pdf).

XenBurner is an experimental protocol. Use it at your own risk.

## Links

- [Documentation](https://burnxen.gitbook.io/burnmorexen)
- [@BurnMoreXen on X](https://x.com/BurnMoreXen)
- [Telegram](https://t.me/BurnMoreXen)

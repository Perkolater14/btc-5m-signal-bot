# BTC 5-Minute iPhone Signal Bot

The GitHub Pages app is a browser-only BTC chart and public Polymarket market-verification dashboard. The dashboard uses the public Coinbase BTC-USD WebSocket ticker as a temporary price proxy and builds one-minute candles locally; this is not the official Polymarket US settlement benchmark (BRTI). It attempts automatic rollover to the next verified open BTC 5-minute event and overlays the Polymarket target only when public event metadata supplies `priceToBeat`; otherwise it displays “Official target pending / unavailable”. It must never contain API secrets.

## Polymarket US strategy bot (separate server-side Node process)

The strategy implementation is in `trader/`. It uses the official `polymarket-us` SDK. The approved market is the starting market; the bot automatically rolls forward only to the next verified open BTC 5-minute market:

- Market slug: `cpc-btc-updown-5m-2026-12-21-0825z`
- Buy YES when public best ask is at or below $0.40.
- Limit price: $0.40; limit IOC.
- Maximum 2 contracts per order; 5 orders per process run.
- Maximum cumulative spend reservation: $2.00, including a conservative fee reserve.
- Check every 30 seconds; minimum 60 seconds between order attempts.
- Approved tick: $0.01; approved minimum quantity: 0.01.
- `manualOrderIndicator`: `MANUAL_ORDER_INDICATOR_AUTOMATIC`.

**Market rollover:** when the active market closes, the bot searches public Polymarket US event data for the next later BTC 5-minute market, checks the market slug/time sequence, then fetches the selected market and BBO again. It switches only if the market is `MARKET_STATUS_OPEN`, the BBO is `MARKET_STATE_OPEN`, and tick/minimum values still match the approved $0.01 / 0.01 settings. If discovery is ambiguous, stale, unavailable, or limits differ, it stops instead of guessing. The persisted active slug is saved without resetting the spend ledger, last-order time, or order count.

### Safety design

- Dry run is the default. It logs a would-send decision and does not import the order adapter, load keys, preview, or submit.
- Live order code is isolated in `live-order-adapter.mjs` and imported only when the user explicitly sets `POLYMARKET_LIVE_TRADING=1`.
- All order creation passes through one order gateway. It previews every live order, reserves maximum cost to disk before create, and never retries.
- The persistent `trader/state.json` spend ledger only increases and also stores the current market slug. Rollover never resets spending or throttle state. If it exists but cannot be read, the bot stops.
- Create errors/timeouts create `trader/STOP` and halt. Do not restart or resubmit until the order has been reconciled.
- Create `trader/STOP` at any time to stop new order attempts. After any ambiguous create error, reconcile the order first; do not delete STOP or restart until the exchange state is known.
- Every decision and order response is written to `trader/audit.log`. Secrets and signing headers are never logged.
- No `.env` file is loaded by the code. Credentials are read only from process environment variables.
- Never deploy the Node bot or API keys to GitHub Pages, a browser, GitHub Actions, or a shared cloud environment. The iPhone PWA is not a secure trading runtime.

### Install and test (Node 20+)

From the repository root on a trusted computer/server:

```sh
npm install
npm test
```

The tests use a fake order client and never call Polymarket order endpoints.

### Dry run (no keys required)

```sh
npm run bot
```

This runs the strategy loop in dry mode. It uses public market data only and logs would-send decisions.

### Read-only current-market check (no keys; imports no order code)

```sh
npm run check
```

This discovers/verifies the current BTC 5-minute market, prints its status, BBO, tick, minimum quantity and what the strategy would do at current prices. It does not import any order-writing module.

### Live command (provided for the user; NOT run by the assistant)

Only if you independently decide to enable real-money trading, export your own credentials in your private shell and run:

```sh
export POLYMARKET_KEY_ID='(your Key ID)'
export POLYMARKET_SECRET_KEY='(your Secret Key)'
POLYMARKET_LIVE_TRADING=1 npm run bot
```

The assistant has not accessed credentials, previewed or submitted an order, or run the bot in live mode. Keys are created at https://polymarket.us/developer and must never be pasted into chat or committed. The `.env` pattern is ignored by Git, but this project deliberately does not load `.env` automatically.

### Fee reserve

For each buy, the strategy reserves quantity × the $0.40 limit plus a conservative fee reserve using the documented straight API taker formula `0.0695 × quantity × price × (1-price)`, rounded upward to the next cent. It does not subtract any API rebate. The actual fee is based on execution fills and may differ. Fee schedule: https://docs.polymarket.us/fees.md.

### iPhone limitation

GitHub Pages can host the visual dashboard only. The Node strategy bot requires a server-side Node runtime; it cannot safely run inside iPhone Safari or as a GitHub Pages static site. Keep all credentials server-side.

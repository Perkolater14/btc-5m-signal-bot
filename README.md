# BTC 5-Minute iPhone Signal Bot — starter

## What this starter does
- Reads BTC/USDT 1-minute candles from Binance's public REST endpoint.
- Calculates EMA 9/21, RSI(14), MACD histogram, short momentum and volume ratio.
- Produces UP / DOWN / WAIT from a simple rule score.
- Looks up a Polymarket US market using its public slug endpoint.
- Can show an iOS/browser notification while the dashboard page is active and permitted.
- Does not connect to your Polymarket account and cannot place trades.

## Important limitation: alerts while closed
This starter does **not** send notifications after the web app is closed. Reliable iPhone background push requires:
1. Hosting this PWA over HTTPS.
2. A backend that stores Web Push subscriptions and sends signed push messages.
3. A service worker push handler and VAPID keys.
4. The user adding the hosted site to the iPhone Home Screen and granting notification permission.

Do not put API secrets in the browser. This starter uses public market endpoints only.

## Run locally for development
A secure HTTPS host is required for service workers and notifications (localhost is okay for development). You can use any static HTTPS host:
- Upload `index.html`, `app.js`, `sw.js`, and `manifest.webmanifest` to a static site host.
- Open the HTTPS URL in Safari.
- Tap Share → Add to Home Screen → turn on Open as Web App → Add.
- Launch the Home Screen app and tap **Enable alerts**.

Apple's iOS web app notification guidance: https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers

## Polymarket market slug
Paste the current BTC 5-minute market slug from its URL in the Market Link box. A market slug expires as each five-minute window changes. The lookup endpoint used is:
`https://gateway.polymarket.us/v1/market/slug/{slug}`

## Signal logic
The setup score is an experimental rule-alignment score, not a probability:
- EMA 9 above/below EMA 21: ±1
- MACD histogram positive/negative: ±1
- RSI momentum zone: ±1
- 3-minute price change threshold: ±1
- Volume expansion aligned with price: ±1
- UP at +3 or more; DOWN at -3 or less; otherwise WAIT.

The current implementation uses one-minute BTC candles as a proxy for short-horizon momentum. It is not a backtested strategy and should not be treated as a trading edge. Validate with paper trading and record outcomes before using any signal.

## Sources
- Polymarket US market lookup: https://docs.polymarket.us/api-reference/markets/get-market-by-slug
- Polymarket US public data overview: https://docs.polymarket.us/data-guide/overview
- Apple web push requirements: https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers
- iPhone Add to Home Screen: https://support.apple.com/guide/iphone/open-as-web-app-iphea86e5236/27/ios/27
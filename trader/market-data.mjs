import { PolymarketUS } from "polymarket-us";
import { setTimeout as sleep } from "node:timers/promises";
import { CONFIG } from "./config.mjs";

const isBtcFiveMinuteSlug = slug => /^cpc-btc-updown-5m-\d{4}-\d{2}-\d{2}-\d{4}z$/i.test(String(slug || ""));
function startFromSlug(slug) {
  const m = String(slug || "").match(/(\d{4})-(\d{2})-(\d{2})-(\d{2})(\d{2})z$/i);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) : null;
}
async function retryPublicRead(fn) {
  for (let attempt = 0; ; attempt++) {
    try { return await fn(); }
    catch (error) {
      const status = Number(error?.status);
      if (status === 401 || status === 403) throw new Error("Polymarket public-data access denied; stopping.");
      const rateLimited = status === 429 || /429|too many requests/i.test(String(error?.message ?? ""));
      if (!rateLimited || attempt >= 5) throw error;
      await sleep(Math.min(30_000, 1_000 * (2 ** attempt)));
    }
  }
}
async function fetchOne(client, slug) {
  const marketResponse = await retryPublicRead(() => client.markets.retrieveBySlug(slug));
  const market = marketResponse.market ?? marketResponse;
  const bboResponse = await retryPublicRead(() => client.markets.bbo(slug));
  const bbo = bboResponse.marketData ?? bboResponse;
  return { market, bbo };
}
async function discoverNext(client, currentSlug) {
  if (!isBtcFiveMinuteSlug(currentSlug)) throw new Error("Current market slug cannot be safely ordered; automatic rollover stopped.");
  const currentStart = startFromSlug(currentSlug);
  const response = await retryPublicRead(() => client.search.query({ query: "BTC Up or Down 5m", limit: 50 }));
  const events = Array.isArray(response.events) ? response.events : [];
  const choices = [];
  for (const event of events) {
    if (event.active !== true || event.closed !== false) continue;
    for (const market of (Array.isArray(event.markets) ? event.markets : [])) {
      if (!isBtcFiveMinuteSlug(market.slug) || market.status !== "MARKET_STATUS_OPEN") continue;
      const start = startFromSlug(market.slug);
      if (start !== null && start > currentStart) choices.push({ market, start });
    }
  }
  choices.sort((a, b) => a.start - b.start);
  const next = choices[0]?.market;
  if (!next) throw new Error("No next open BTC 5-minute market was found. Bot stopped without guessing.");
  const fresh = await fetchOne(client, next.slug);
  if (fresh.market.status !== "MARKET_STATUS_OPEN" || fresh.bbo.state !== "MARKET_STATE_OPEN") {
    throw new Error("Next market failed fresh OPEN verification. Bot stopped.");
  }
  return fresh;
}

// Public-data client only: deliberately constructed without credentials.
export async function getPublicMarketSnapshot(currentSlug = CONFIG.marketSlug) {
  const client = new PolymarketUS();
  if (!isBtcFiveMinuteSlug(currentSlug)) throw new Error("Saved market slug is invalid; stopping.");
  const current = await fetchOne(client, currentSlug);
  if (current.market.status === "MARKET_STATUS_OPEN" && current.bbo.state === "MARKET_STATE_OPEN") {
    return { ...current, checkedAt: new Date().toISOString(), rolledOver: false };
  }
  const next = await discoverNext(client, currentSlug);
  return { ...next, checkedAt: new Date().toISOString(), rolledOver: true };
}

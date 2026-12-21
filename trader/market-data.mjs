import { PolymarketUS } from "polymarket-us";
import { CONFIG } from "./config.mjs";

// Public-data client only: deliberately constructed without credentials.
export async function getPublicMarketSnapshot() {
  const client = new PolymarketUS();
  const marketResponse = await client.markets.retrieveBySlug(CONFIG.marketSlug);
  const market = marketResponse.market ?? marketResponse;
  const bboResponse = await client.markets.bbo(CONFIG.marketSlug);
  // The SDK response is wrapped in marketData even though some SDK typings omit it.
  const bbo = bboResponse.marketData ?? bboResponse;
  return { market, bbo, checkedAt: new Date().toISOString() };
}

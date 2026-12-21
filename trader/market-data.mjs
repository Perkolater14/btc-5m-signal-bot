import { PolymarketUS } from "polymarket-us";
import { setTimeout as sleep } from "node:timers/promises";
import { CONFIG } from "./config.mjs";

// Public-data client only: deliberately constructed without credentials.
export async function getPublicMarketSnapshot() {
  const client = new PolymarketUS();
  for (let attempt = 0; ; attempt++) {
    try {
      const marketResponse = await client.markets.retrieveBySlug(CONFIG.marketSlug);
      const market = marketResponse.market ?? marketResponse;
      const bboResponse = await client.markets.bbo(CONFIG.marketSlug);
      // The SDK response is wrapped in marketData even though some SDK typings omit it.
      const bbo = bboResponse.marketData ?? bboResponse;
      return { market, bbo, checkedAt: new Date().toISOString() };
    } catch (error) {
      const rateLimited = Number(error?.status) === 429 || /429|too many requests/i.test(String(error?.message ?? ""));
      if (!rateLimited || attempt >= 5) throw error;
      await sleep(Math.min(30_000, 1_000 * (2 ** attempt)));
    }
  }
}

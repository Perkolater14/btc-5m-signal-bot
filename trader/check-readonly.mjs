// Keyless public-data check. This file imports no order-writing module.
import { getPublicMarketSnapshot } from "./market-data.mjs";
import { evaluateMarket } from "./strategy-core.mjs";

const { market, bbo, checkedAt, rolledOver } = await getPublicMarketSnapshot(CONFIG.marketSlug);
const decision = evaluateMarket({
  market, bbo, expectedMarketSlug: market.slug, spentUsd: 0, lastOrderAt: 0, ordersThisRun: 0, now: Date.now()
});
console.log(JSON.stringify({
  checkedAt,
  market: {
    slug: market.slug,
    status: market.status,
    tickSize: market.orderPriceMinTickSize,
    minimumTradeQty: market.minimumTradeQty
  },
  bbo: {
    state: bbo.state,
    bestBid: bbo.bestBid?.value ?? null,
    bestAsk: bbo.bestAsk?.value ?? null
  },
  wouldDo: decision.action,
  reason: decision.reason,
  wouldSendOrder: decision.order ?? null,
  maxCostIncludingConservativeFeeReserveUsd: decision.maxCostUsd ?? null,
  note: "Read-only check only. This script imports no order code and sends no orders."
}, null, 2));

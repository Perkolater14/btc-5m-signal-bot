import { CONFIG } from "./config.mjs";

const roundUpCent = value => Math.ceil((value - 1e-10) * 100) / 100;
const toNumber = value => {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};
const onStep = (value, step) => {
  if (!(step > 0)) return false;
  const units = value / step;
  return Math.abs(units - Math.round(units)) < 1e-7;
};

// Conservative reserve: full documented API taker fee, no rebate credited.
export function feeReserveUsd(quantity, yesPrice, coefficient = CONFIG.apiTakerFeeCoefficient) {
  return roundUpCent(coefficient * quantity * yesPrice * (1 - yesPrice));
}
export function maximumOrderCostUsd(quantity, yesPrice) {
  return Math.round((quantity * yesPrice + feeReserveUsd(quantity, yesPrice)) * 100) / 100;
}
export function affordableQuantity(remainingUsd, marketMinQty) {
  const step = marketMinQty;
  if (!(step > 0) || !onStep(CONFIG.limitPrice, CONFIG.tickSize)) return 0;
  const maxUnits = Math.floor((CONFIG.maxContractsPerOrder + 1e-8) / step);
  for (let units = maxUnits; units >= 1; units--) {
    const quantity = Number((units * step).toFixed(8));
    if (quantity + 1e-8 < marketMinQty) break;
    if (maximumOrderCostUsd(quantity, CONFIG.limitPrice) <= remainingUsd + 1e-8) return quantity;
  }
  return 0;
}

export function evaluateMarket({ market, bbo, spentUsd, expectedMarketSlug = CONFIG.marketSlug, lastOrderAt = 0, ordersThisRun = 0, now = Date.now() }) {
  const configIntact = CONFIG.side === "YES" && CONFIG.intent === "ORDER_INTENT_BUY_LONG" &&
    CONFIG.triggerBestAskMax === 0.40 && CONFIG.limitPrice === 0.40 &&
    CONFIG.maxContractsPerOrder === 2 && CONFIG.maxOrdersPerRun === 5 &&
    CONFIG.maxTotalSpendUsd === 2.00 && CONFIG.checkIntervalMs === 30_000 &&
    CONFIG.minOrderIntervalMs === 60_000 && CONFIG.tickSize === 0.01 &&
    CONFIG.minimumTradeQty === 0.01 && CONFIG.orderType === "ORDER_TYPE_LIMIT" &&
    CONFIG.tif === "TIME_IN_FORCE_IMMEDIATE_OR_CANCEL" &&
    CONFIG.manualOrderIndicator === "MANUAL_ORDER_INDICATOR_AUTOMATIC";
  if (!configIntact) return { action: "STOP", reason: "A user-approved strategy limit has changed." };
  if (!market || market.slug !== expectedMarketSlug || !/^cpc-btc-updown-5m-\\d{4}-\\d{2}-\\d{2}-\\d{4}z$/i.test(market.slug)) return { action: "STOP", reason: "Market slug does not match the verified BTC 5-minute rollover market." };
  if (market.status !== "MARKET_STATUS_OPEN" || bbo?.state !== "MARKET_STATE_OPEN") return { action: "STOP", reason: "Approved market is not open." };

  const tick = toNumber(market.orderPriceMinTickSize);
  const minQty = toNumber(market.minimumTradeQty);
  if (tick !== CONFIG.tickSize || minQty !== CONFIG.minimumTradeQty) {
    return { action: "STOP", reason: "Market tick size or minimum quantity changed from the approved values." };
  }
  if (!onStep(CONFIG.limitPrice, tick) || CONFIG.limitPrice < 0.01 || CONFIG.limitPrice > 0.99) {
    return { action: "STOP", reason: "Configured YES limit price is invalid or off tick." };
  }
  if (ordersThisRun >= CONFIG.maxOrdersPerRun) return { action: "STOP", reason: "Maximum orders per run reached." };
  if (spentUsd >= CONFIG.maxTotalSpendUsd - 1e-8) return { action: "STOP", reason: "Persistent spend cap reached." };
  if (now - lastOrderAt < CONFIG.minOrderIntervalMs) return { action: "WAIT", reason: "Minimum 60-second order spacing has not elapsed." };

  const bestAsk = toNumber(bbo?.bestAsk?.value);
  if (bestAsk === null) return { action: "WAIT", reason: "No best YES ask is available." };
  if (bestAsk > CONFIG.triggerBestAskMax + 1e-8) {
    return { action: "WAIT", reason: "Best YES ask is above the $0.40 trigger." };
  }

  const remaining = CONFIG.maxTotalSpendUsd - spentUsd;
  const quantity = affordableQuantity(remaining, minQty);
  if (quantity < minQty) return { action: "STOP", reason: "Remaining budget cannot cover the market minimum including the fee reserve." };

  const maxCostUsd = maximumOrderCostUsd(quantity, CONFIG.limitPrice);
  return {
    action: "ORDER",
    reason: "Market is open and best YES ask meets the entry condition.",
    bestAsk,
    quantity,
    maxCostUsd,
    order: {
      marketSlug: market.slug,
      intent: CONFIG.intent,
      type: CONFIG.orderType,
      price: { value: CONFIG.limitPrice.toFixed(2), currency: "USD" },
      quantity,
      tif: CONFIG.tif,
      manualOrderIndicator: CONFIG.manualOrderIndicator
    }
  };
}

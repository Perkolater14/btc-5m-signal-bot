// Fixed, user-approved strategy configuration. Do not silently edit these values.
export const CONFIG = Object.freeze({
  marketSlug: "cpc-btc-updown-5m-2026-12-21-0825z",
  side: "YES",
  intent: "ORDER_INTENT_BUY_LONG",
  triggerBestAskMax: 0.40,
  limitPrice: 0.40,
  maxContractsPerOrder: 2,
  maxOrdersPerRun: 5,
  maxTotalSpendUsd: 2.00,
  checkIntervalMs: 30_000,
  minOrderIntervalMs: 60_000,
  tickSize: 0.01,
  minimumTradeQty: 0.01,
  orderType: "ORDER_TYPE_LIMIT",
  tif: "TIME_IN_FORCE_IMMEDIATE_OR_CANCEL",
  manualOrderIndicator: "MANUAL_ORDER_INDICATOR_AUTOMATIC",
  apiTakerFeeCoefficient: 0.0695,
  stateFile: new URL("./state.json", import.meta.url),
  stopFile: new URL("./STOP", import.meta.url),
  auditFile: new URL("./audit.log", import.meta.url)
});

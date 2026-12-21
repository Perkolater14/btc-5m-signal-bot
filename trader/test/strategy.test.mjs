import test from "node:test";
import assert from "node:assert/strict";
import { CONFIG } from "../config.mjs";
import { evaluateMarket, feeReserveUsd, maximumOrderCostUsd } from "../strategy-core.mjs";
import { submitOrderWithClient } from "../order-flow.mjs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const market = {
  slug: CONFIG.marketSlug,
  status: "MARKET_STATUS_OPEN",
  orderPriceMinTickSize: "0.01",
  minimumTradeQty: "0.01"
};
const bbo = { state: "MARKET_STATE_OPEN", bestBid: { value: "0.03" }, bestAsk: { value: "0.04" } };

test("approved 4-cent ask creates a bounded YES limit IOC candidate", () => {
  const d = evaluateMarket({ market, bbo, spentUsd: 0, now: 100_000 });
  assert.equal(d.action, "ORDER");
  assert.equal(d.order.intent, "ORDER_INTENT_BUY_LONG");
  assert.equal(d.order.price.value, "0.40");
  assert.equal(d.order.tif, "TIME_IN_FORCE_IMMEDIATE_OR_CANCEL");
  assert.ok(d.order.quantity <= 2);
  assert.ok(d.maxCostUsd <= 2);
});

test("ask above 40 cents never creates a candidate", () => {
  const d = evaluateMarket({ market, bbo: { ...bbo, bestAsk: { value: "0.41" } }, spentUsd: 0, now: 100_000 });
  assert.equal(d.action, "WAIT");
});

test("closed market and changed market limits fail closed", () => {
  assert.equal(evaluateMarket({ market: { ...market, status: "MARKET_STATUS_RESOLVED" }, bbo, spentUsd: 0 }).action, "STOP");
  assert.equal(evaluateMarket({ market: { ...market, orderPriceMinTickSize: "0.005" }, bbo, spentUsd: 0 }).action, "STOP");
});

test("fee reserve uses the documented API taker coefficient conservatively", () => {
  assert.equal(feeReserveUsd(2, 0.40), 0.04);
  assert.equal(maximumOrderCostUsd(2, 0.40), 0.84);
});

test("order flow previews then uses only a fake order client", async () => {
  const dir = await mkdtemp(join(tmpdir(), "pm-fake-"));
  const stopPath = join(dir, "STOP");
  const auditPath = join(dir, "audit.log");
  const calls = [];
  const fakeClient = {
    orders: {
      preview: async ({ request }) => { calls.push(["preview", request]); return { order: { id: "FAKE-PREVIEW" } }; },
      create: async order => { calls.push(["create", order]); return { id: "FAKE-CREATED" }; }
    }
  };
  try {
    const result = await submitOrderWithClient(fakeClient, {
      marketSlug: CONFIG.marketSlug, intent: CONFIG.intent, type: CONFIG.orderType,
      price: { value: "0.40", currency: "USD" }, quantity: 2, tif: CONFIG.tif,
      manualOrderIndicator: CONFIG.manualOrderIndicator
    }, { beforeCreate: async () => calls.push(["reserve"]), stopPath, auditPath });
    assert.equal(result.result.id, "FAKE-CREATED");
    assert.deepEqual(calls.map(x => x[0]), ["preview", "reserve", "create"]);
    assert.ok((await readFile(auditPath, "utf8")).includes("FAKE-CREATED"));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("create error creates STOP and does not retry", async () => {
  const dir = await mkdtemp(join(tmpdir(), "pm-fake-error-"));
  const stopPath = join(dir, "STOP");
  const auditPath = join(dir, "audit.log");
  let creates = 0;
  const fakeClient = {
    orders: {
      preview: async () => ({ order: { id: "FAKE-PREVIEW" } }),
      create: async () => { creates += 1; throw new Error("simulated timeout"); }
    }
  };
  try {
    await assert.rejects(submitOrderWithClient(fakeClient, { marketSlug: CONFIG.marketSlug }, {
      beforeCreate: async () => {}, stopPath, auditPath
    }), /STOP file created/);
    assert.equal(creates, 1);
    assert.match(await readFile(stopPath, "utf8"), /Do not restart/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

import { access, appendFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { CONFIG } from "./config.mjs";
import { getPublicMarketSnapshot } from "./market-data.mjs";
import { evaluateMarket } from "./strategy-core.mjs";
import { loadState, reserveSpend, saveActiveMarket } from "./state-store.mjs";

const live = process.env.POLYMARKET_LIVE_TRADING === "1";
const stopPath = CONFIG.stopFile.pathname;
const auditPath = CONFIG.auditFile.pathname;
let ordersThisRun = 0;
let lastDryWouldOrderAt = 0;

async function stopped() {
  try { await access(stopPath); return true; } catch { return false; }
}
async function audit(event, details = {}) {
  await appendFile(auditPath, JSON.stringify({ at: new Date().toISOString(), event, ...details }) + "\n");
}
function inThursdayMaintenanceWindow(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", weekday: "short", hour: "2-digit", hourCycle: "h23"
  }).formatToParts(now);
  const weekday = parts.find(p => p.type === "weekday")?.value;
  const hour = Number(parts.find(p => p.type === "hour")?.value);
  return weekday === "Thu" && hour >= 6 && hour < 8;
}

// Single gateway for every order decision: dry mode logs only.
async function sendOrder(decision, state, now) {
  if (!live) {
    lastDryWouldOrderAt = now;
    ordersThisRun += 1;
    const message = {
      mode: "DRY_RUN_WOULD_SEND",
      marketSlug: decision.order.marketSlug,
      bestAsk: decision.bestAsk,
      order: decision.order,
      maxCostIncludingFeeReserveUsd: decision.maxCostUsd,
      persistentSpentUsdUnchanged: state.spentUsd,
      note: "No keys loaded; no order client imported; no order request sent."
    };
    console.log(JSON.stringify(message));
    await audit("dry_run_would_send", message);
    return;
  }

  // Order-capable module is not imported unless the user explicitly enables live mode.
  const { submitLiveOrder } = await import("./live-order-adapter.mjs");
  const hooks = {
    stopPath,
    auditPath,
    beforeCreate: async () => {
      if (await stopped()) throw new Error("STOP file appeared before order create.");
      // Recheck every approved market field and the BBO immediately before create.
      const fresh = await getPublicMarketSnapshot(latest.activeMarketSlug || CONFIG.marketSlug);
      const latest = await loadState();
      const finalCheck = evaluateMarket({
        market: fresh.market,
        bbo: fresh.bbo,
        spentUsd: latest.spentUsd,
        lastOrderAt: latest.lastOrderAt,
        ordersThisRun,
        now: Date.now()
      });
      if (finalCheck.action !== "ORDER" ||
          finalCheck.quantity < decision.order.quantity ||
          finalCheck.order.price.value !== decision.order.price.value) {
        throw new Error("Final pre-create market/limit validation failed. No order was created.");
      }
      if (await stopped()) throw new Error("STOP file appeared during final validation.");
      // Monotonic ledger reservation is written before the create request.
      const next = await reserveSpend(latest, decision.maxCostUsd, Date.now());
      state.spentUsd = next.spentUsd;
      state.lastOrderAt = next.lastOrderAt;
      ordersThisRun += 1;
    }
  };
  await submitLiveOrder(decision.order, hooks);
}

async function cycle() {
  if (inThursdayMaintenanceWindow()) {
    console.log("Thursday 6–8 AM ET maintenance window; pausing checks.");
    return true;
  }
  if (await stopped()) {
    console.error("STOP file is present. Bot halted.");
    process.exitCode = 1;
    return false;
  }
  const state = await loadState(); // Existing but unreadable ledger = fail closed.
  const { market, bbo, checkedAt } = await getPublicMarketSnapshot();
  const lastOrderAt = live ? state.lastOrderAt : Math.max(state.lastOrderAt, lastDryWouldOrderAt);
  const decision = evaluateMarket({
    market, bbo, spentUsd: state.spentUsd, expectedMarketSlug: state.activeMarketSlug, lastOrderAt, ordersThisRun, now: Date.now()
  });
  await audit("decision", {
    decision: decision.action, reason: decision.reason, checkedAt, marketSlug: market.slug
  });
  if (decision.action === "ORDER") await sendOrder(decision, state, Date.now());
  else console.log(new Date().toISOString(), decision.action, decision.reason);
  return decision.action !== "STOP";
}

console.log("BTC Polymarket strategy starting in", live ? "LIVE MODE (user opted in)" : "DRY RUN");
console.log("Server-side Node process only; not part of the GitHub Pages browser app.");
if (live) console.warn("LIVE MODE can place real-money orders. The assistant has not run this mode.");
while (true) {
  try {
    if (!(await cycle())) break;
  } catch (error) {
    console.error("Bot stopped:", error.message);
    await audit("fatal_stop", { error: error.message }).catch(() => {});
    break;
  }
  await sleep(CONFIG.checkIntervalMs);
}

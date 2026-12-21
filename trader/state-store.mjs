import { readFile, rename, writeFile } from "node:fs/promises";
import { CONFIG } from "./config.mjs";

const initialState = () => ({ spentUsd: 0, lastOrderAt: 0, activeMarketSlug: CONFIG.marketSlug, updatedAt: null });

async function persist(next) {
  const path = CONFIG.stateFile.pathname;
  const temp = path + ".tmp";
  await writeFile(temp, JSON.stringify(next, null, 2) + "\n", { flag: "wx" }).catch(error => {
    if (error.code === "EEXIST") throw new Error("State temporary file already exists; stopping for manual inspection.");
    throw error;
  });
  await rename(temp, path);
  return next;
}

export async function loadState() {
  try {
    const raw = await readFile(CONFIG.stateFile, "utf8");
    const state = JSON.parse(raw);
    if (!Number.isFinite(state.spentUsd) || state.spentUsd < 0 ||
        !Number.isFinite(state.lastOrderAt) || state.lastOrderAt < 0) {
      throw new Error("State ledger has invalid values.");
    }
    if (state.activeMarketSlug !== undefined &&
        !/^cpc-btc-updown-5m-\d{4}-\d{2}-\d{2}-\d{4}z$/i.test(state.activeMarketSlug)) {
      throw new Error("Saved active market slug is invalid.");
    }
    return { ...initialState(), ...state };
  } catch (error) {
    if (error.code === "ENOENT") return initialState();
    throw new Error("Persistent spend ledger cannot be read. Stopping without placing an order.");
  }
}

export async function saveActiveMarket(state, slug) {
  if (!/^cpc-btc-updown-5m-\d{4}-\d{2}-\d{2}-\d{4}z$/i.test(slug)) {
    throw new Error("Refusing to persist an unverified market slug.");
  }
  return persist({ ...state, activeMarketSlug: slug, updatedAt: new Date().toISOString() });
}

export async function reserveSpend(state, maxCostUsd, orderAt) {
  const nextSpent = Math.round((state.spentUsd + maxCostUsd) * 100) / 100;
  if (nextSpent > CONFIG.maxTotalSpendUsd + 1e-8) throw new Error("Spend cap would be exceeded.");
  const next = { ...state, spentUsd: nextSpent, lastOrderAt: orderAt, updatedAt: new Date(orderAt).toISOString() };
  return persist(next);
}

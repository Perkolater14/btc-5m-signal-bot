import { PolymarketUS } from "polymarket-us";
import { submitOrderWithClient } from "./order-flow.mjs";

export async function submitLiveOrder(order, hooks) {
  const keyId = process.env.POLYMARKET_KEY_ID;
  const secretKey = process.env.POLYMARKET_SECRET_KEY;
  if (!keyId || !secretKey) throw new Error("Live mode requires POLYMARKET_KEY_ID and POLYMARKET_SECRET_KEY in the environment.");
  const client = new PolymarketUS({ keyId, secretKey });
  return submitOrderWithClient(client, order, hooks);
}

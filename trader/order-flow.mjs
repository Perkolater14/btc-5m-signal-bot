import { appendFile, writeFile } from "node:fs/promises";

// No SDK import here: tests inject a fake client; live SDK is isolated elsewhere.
export async function submitOrderWithClient(client, order, { beforeCreate, stopPath, auditPath }) {
  let preview;
  try {
    const previewResponse = await client.orders.preview({ request: order });
    preview = previewResponse?.order ?? previewResponse;
    if (!preview) throw new Error("Order preview returned no order.");
    await appendFile(auditPath, JSON.stringify({
      at: new Date().toISOString(), event: "order_preview",
      marketSlug: order.marketSlug, previewId: preview?.id ?? null,
      previewState: preview?.state ?? null
    }) + "\n");
  } catch (error) {
    await appendFile(auditPath, JSON.stringify({
      at: new Date().toISOString(), event: "order_preview_skipped",
      marketSlug: order.marketSlug, error: String(error?.message ?? "unknown preview error")
    }) + "\n").catch(() => {});
    throw new Error("Order preview failed; create was skipped. No retry was made.");
  }

  // Performs final market/STOP checks and persists maximum cost before create.
  await beforeCreate(preview);

  let result;
  try {
    result = await client.orders.create(order);
  } catch (error) {
    await writeFile(stopPath, "Order create failed or had an ambiguous result. Do not restart or resubmit until reconciled.\n");
    await appendFile(auditPath, JSON.stringify({
      at: new Date().toISOString(), event: "order_create_error",
      marketSlug: order.marketSlug, error: String(error?.message ?? "unknown error")
    }) + "\n").catch(() => {});
    throw new Error("Order create failed or timed out. STOP file created; do not retry.");
  }

  try {
    await appendFile(auditPath, JSON.stringify({
      at: new Date().toISOString(), event: "order_create_response",
      marketSlug: order.marketSlug, orderId: result?.id ?? null, result: "returned"
    }) + "\n");
  } catch {
    await writeFile(stopPath, "Order returned but audit logging failed. Halt and reconcile before restarting.\n");
    throw new Error("Order returned, but audit logging failed. STOP file created; reconcile before restarting.");
  }
  return { preview, result };
}

import { appendFile, writeFile } from "node:fs/promises";

// This module has no SDK import. Tests inject a fake client here.
export async function submitOrderWithClient(client, order, { beforeCreate, stopPath, auditPath }) {
  const previewResponse = await client.orders.preview({ request: order });
  const preview = previewResponse?.order ?? previewResponse;
  if (!preview) throw new Error("Order preview returned no order; create was skipped.");

  await beforeCreate(preview);
  try {
    const result = await client.orders.create(order);
    await appendFile(auditPath, JSON.stringify({
      at: new Date().toISOString(),
      event: "order_create_response",
      marketSlug: order.marketSlug,
      orderId: result?.id ?? null,
      result: "returned"
    }) + "\n");
    return { preview, result };
  } catch (error) {
    await writeFile(stopPath, "Order create failed or had an ambiguous result. Do not restart or resubmit until reconciled.\n");
    await appendFile(auditPath, JSON.stringify({
      at: new Date().toISOString(),
      event: "order_create_error",
      marketSlug: order.marketSlug,
      error: String(error?.message ?? "unknown error")
    }) + "\n");
    throw new Error("Order create failed or timed out. STOP file created; do not retry.");
  }
}

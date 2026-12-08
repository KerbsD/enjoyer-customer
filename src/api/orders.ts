import { ApiError, publicRequest } from "@/api/public";
import {
  placementSchema,
  checkoutReviewSchema,
  tableOrderSchema,
  visitOrdersSchema,
} from "@/schemas/orders";
import { draftSelection } from "@/lib/local-draft";
import type { CartLine } from "@/types/cart";

const invalidResponse = () =>
  new ApiError("The shop returned an unexpected order response.", 0);

type Attempt = { sessionId: string; requestId: string };

export async function reviewOrder(token: string, sessionId: string, lines: CartLine[], signal: AbortSignal) {
  const items = lines.map(draftSelection);
  const response = await publicRequest<{ data?: unknown }>("/tables/checkout/review", {
    method: "POST", tableToken: token, body: { sessionId, items }, signal,
  });
  const parsed = checkoutReviewSchema.safeParse(response.data);
  if (!parsed.success || parsed.data.sessionId !== sessionId ||
      JSON.stringify(parsed.data.items.map(draftSelection)) !== JSON.stringify(items))
    throw invalidResponse();
  return parsed.data;
}

export function placeOrder(
  token: string,
  attempt: Attempt,
  lines: CartLine[],
  reviewToken: string,
  customerName: string,
  signal: AbortSignal,
) {
  const submission = {
    ...attempt, items: lines.map(draftSelection), reviewToken, customerName,
  };
  return checkout("/tables/checkout", token, submission, signal);
}

export const resolveOrder = (token: string, attempt: Attempt, signal: AbortSignal) =>
  checkout("/tables/checkout/resolve", token, attempt, signal);

async function checkout(path: string, token: string, body: Attempt, signal: AbortSignal) {
  const result = await publicRequest<{ data?: unknown }>(path, {
    method: "POST",
    tableToken: token,
    body,
    signal,
  });
  const parsed = placementSchema.safeParse(result.data);
  if (
    !parsed.success ||
    parsed.data.order.tableSessionId !== body.sessionId
  )
    throw invalidResponse();
  return parsed.data;
}

export async function getVisitOrders(
  token: string,
  sessionId: string,
  signal: AbortSignal,
) {
  const query = new URLSearchParams({ sessionId });
  const result = await publicRequest<{ data?: unknown }>(
    `/tables/orders?${query}`,
    {
      tableToken: token,
      signal,
    },
  );
  const parsed = visitOrdersSchema.safeParse(result.data);
  if (!parsed.success) throw invalidResponse();
  if (
    parsed.data.session.id !== sessionId ||
    parsed.data.orders.some((order) => order.tableSessionId !== sessionId)
  )
    throw new ApiError(
      "This table visit has ended.",
      409,
      "TABLE_SESSION_REQUIRED",
    );
  return parsed.data;
}

export async function cancelOrder(
  token: string,
  sessionId: string,
  id: string,
  signal: AbortSignal,
) {
  const query = new URLSearchParams({ sessionId });
  const result = await publicRequest<{ data?: unknown }>(
    `/tables/orders/${encodeURIComponent(id)}/cancel?${query}`,
    { method: "POST", tableToken: token, signal },
  );
  const parsed = tableOrderSchema.safeParse(result.data);
  if (
    !parsed.success ||
    parsed.data.id !== id ||
    parsed.data.tableSessionId !== sessionId ||
    parsed.data.status !== "cancelled"
  )
    throw invalidResponse();
  return parsed.data;
}

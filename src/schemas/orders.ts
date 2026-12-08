import { z } from "zod";

import { cartTotalsSchema, pricedLineSchema } from "@/schemas/cart";
import { ORDER_NAME_MAX_LENGTH } from "@/constants/orders";

const money = z.string().regex(/^\d+\.\d{2}$/);
const count = z.number().int().nonnegative();

export const orderNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(ORDER_NAME_MAX_LENGTH)
  .refine(
    (name) => !/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(name),
    "Enter a single-line name.",
  );

export const checkoutReviewSchema = z.object({
  sessionId: z.uuid(),
  items: z.array(pricedLineSchema).min(1),
  totals: cartTotalsSchema,
  reviewToken: z.string().regex(/^[0-9a-f]{64}$/),
});

const order = z.object({
  id: z.uuid(),
  tableSessionId: z.uuid(),
  orderNumber: z.string().min(1),
  status: z.enum([
    "pending_confirmation",
    "received",
    "preparing",
    "ready",
    "served",
    "rejected",
    "cancelled",
  ]),
  total: money,
});

const summary = z.object({ ordersRemaining: count });

export const placementSchema = z.object({
  order,
  summary,
});

export const tableOrderSchema = order.extend({
  createdAt: z.iso.datetime(),
  paymentStatus: z.enum(["paid", "unpaid"]),
  cancellationReason: z.string().nullable(),
  rejectionReason: z.string().nullable(),
  items: z.array(
    z.object({
      id: count,
      name: z.string(),
      quantity: z.number().int().positive(),
      note: z.string(),
      lineTotal: money,
      options: z.array(
        z.object({
          id: count,
          name: z.string(),
          groupName: z.string(),
          priceDelta: money,
        }),
      ),
    }),
  ),
});

export const visitOrdersSchema = z.object({
  session: z.object({ id: z.uuid(), status: z.enum(["pending", "open"]) }),
  orders: z.array(tableOrderSchema),
  summary: summary.extend({
    total: money,
    ordersUsed: count,
    awaitingConfirmation: z.boolean(),
  }),
});

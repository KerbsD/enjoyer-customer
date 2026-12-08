import type { Ref } from "react";
import type { z } from "zod";
import type {
  checkoutReviewSchema,
  placementSchema,
  tableOrderSchema,
  visitOrdersSchema,
} from "@/schemas/orders";
import type useTableOrders from "@/modules/Order/useTableOrders";

export type CheckoutReview = z.output<typeof checkoutReviewSchema>;
export type TableOrder = z.output<typeof tableOrderSchema>;
export type VisitOrders = z.output<typeof visitOrdersSchema>;

type Placement = z.output<typeof placementSchema>;

export type OrderReceipt = {
  order: Placement["order"];
  ordersRemaining: number;
};

export type OrderReviewProps = {
  cart: CheckoutReview;
  priceChanged: boolean;
  tableName: string;
  disabled: boolean;
  heading: Ref<HTMLHeadingElement>;
  onBack: () => void;
  onPlace: (customerName: string) => void;
};

export type OrderConfirmationProps = {
  receipt: OrderReceipt;
  onDismiss: () => void;
  heading: Ref<HTMLHeadingElement>;
};

export type TableOrderProps = {
  tableName: string;
  storeOpen: boolean;
  canOrder: boolean;
  orders: ReturnType<typeof useTableOrders>;
};

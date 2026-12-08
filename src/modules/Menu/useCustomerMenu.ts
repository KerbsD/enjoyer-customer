import { useEffect } from "react";
import useItemEditor from "./useItemEditor";
import usePublicMenu from "./usePublicMenu";
import useTableVisit from "./useTableVisit";
import useLocalCart from "@/modules/Cart/useLocalCart";
import useCheckout from "@/modules/Order/useCheckout";
import useTableOrders from "@/modules/Order/useTableOrders";
import useVisitRealtime from "./useVisitRealtime";

export function useCustomerMenu({
  mode,
  visit,
}: {
  mode: "browse" | "table";
  visit: ReturnType<typeof useTableVisit>;
}) {
  const { menu, store, retryPublic, refreshMenu, refreshStore } =
    usePublicMenu();
  const { table, retryTable, resetVisit, endVisit, updateTable } = visit;
  const sessionId = table.kind === "ready" ? table.sessionId : null;
  const cart = useLocalCart(sessionId, menu.kind === "ready" ? menu.data : undefined);
  const orders = useTableOrders(sessionId, endVisit);
  const realtimeStatus = useVisitRealtime({
    tableId: table.kind === "ready" ? table.table.id : null,
    sessionId,
    endVisit,
    updateTable,
    refreshOrders: orders.refresh,
    refreshMenu,
    refreshStore,
  });
  const checkout = useCheckout(cart, endVisit, retryPublic);
  const { refresh: refreshOrders } = orders;
  const placedOrderId = checkout.receipt?.order.id;
  useEffect(() => {
    if (sessionId) void refreshOrders();
  }, [sessionId, refreshOrders]);
  useEffect(() => {
    if (placedOrderId) void refreshOrders();
  }, [placedOrderId, refreshOrders]);

  const editor = useItemEditor();
  const canAdd =
    mode === "table" &&
    table.kind === "ready" &&
    store.kind === "ready" &&
    store.data.isOpen &&
    !checkout.activity &&
    !cart.draft?.requestId;

  return {
    table,
    store,
    retryPublic,
    cart,
    checkout,
    orders,
    realtimeStatus,
    menu,
    editor,
    canAdd,
    retryTable,
    resetVisit,
  };
}

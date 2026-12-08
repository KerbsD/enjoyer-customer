"use client";

import { Pencil, ShoppingCart, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import Drawer from "@/components/Drawer";
import { actionButton, primaryButton } from "@/components/button-styles";
import { peso } from "@/lib/shop-format";
import { OrderConfirmation, OrderReview } from "@/modules/Order/OrderReview";
import type useCheckout from "@/modules/Order/useCheckout";
import type { CartLine } from "@/types/cart";
import type { PublicItem, Table } from "@/types/public";
import type useLocalCart from "./useLocalCart";

type Props = {
  table: Table;
  cart: ReturnType<typeof useLocalCart>;
  checkout: ReturnType<typeof useCheckout>;
  storeOpen: boolean;
  onEdit: (item: PublicItem, line: CartLine) => void;
};

const activityMessage = {
  reviewing: "Checking current prices…",
  placing: "Placing your order…",
  checking: "Checking your order…",
};

export default function LocalCart({ table, cart, checkout, storeOpen, onEdit }: Props) {
  const [open, setOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const receiptHeading = useRef<HTMLHeadingElement>(null);
  const pendingEdit = useRef<(() => void) | null>(null);
  const { review, receipt, activity } = checkout;
  const pending = !!cart.draft?.requestId;
  const editingBlocked = pending || !!activity;
  const invalidDraft = cart.lines.some((line) => !!line.issue);
  const canReview = storeOpen && !editingBlocked && !invalidDraft;

  useEffect(() => {
    if (open && review) reviewHeading.current?.focus();
  }, [open, review]);
  useEffect(() => {
    if (open && receipt) receiptHeading.current?.focus();
  }, [open, receipt]);

  function closeDrawer() {
    setConfirmClear(false);
    checkout.discardReview();
    setOpen(false);
  }

  return (
    <>
      <Drawer
        open={open}
        onClose={closeDrawer}
        onClosed={() => {
          trigger.current?.focus({ preventScroll: true });
          const edit = pendingEdit.current;
          pendingEdit.current = null;
          edit?.();
        }}
        labelledBy="cart-title"
      >
        <section className="flex min-h-full flex-col px-4 pt-4 pb-[max(20px,env(safe-area-inset-bottom))] sm:px-6">
          <div className="mb-4 flex items-center justify-between gap-3 border-b border-line pb-3">
            <h2 id="cart-title" className="text-[clamp(24px,4vw,34px)] font-black tracking-tight">Your cart</h2>
            <button
              type="button"
              className="grid size-11 shrink-0 place-items-center rounded-md hover:bg-muted"
              aria-label="Close cart"
              ref={close}
              onClick={closeDrawer}
            >
              <X aria-hidden="true" size={20} />
            </button>
          </div>

          {receipt && (
            <OrderConfirmation receipt={receipt} heading={receiptHeading} onDismiss={() => {
              checkout.dismiss();
              close.current?.focus();
            }} />
          )}
          {activity && <p role="status" className="mb-4 text-sm font-bold">{activityMessage[activity]}</p>}
          {(checkout.notice || (pending && !activity)) && (
            <p role="status" className="mb-4 rounded-lg border border-line bg-muted p-4 text-sm">
              {checkout.notice || "An order submission is awaiting verification."}
            </p>
          )}
          {pending && !activity && (
            <button type="button" className={`${actionButton} mb-4 self-start`} onClick={checkout.check}>
              Check order status
            </button>
          )}

          {review ? (
            <OrderReview
              key={review.quote.reviewToken}
              cart={review.quote}
              priceChanged={review.priceChanged}
              tableName={table.name}
              heading={reviewHeading}
              disabled={!canReview}
              onBack={() => {
                checkout.discardReview();
                close.current?.focus();
              }}
              onPlace={(name) => {
                checkout.place(name);
                close.current?.focus();
              }}
            />
          ) : (
            <>
              {cart.lines.length === 0 && (
                <p className="border-t border-line py-8.75 text-secondary">
                  Nothing here yet. Find something good on the menu above.
                </p>
              )}
              {cart.lines.map((line) => {
                const item = cart.findItem(line.menuItem.id);
                return (
                  <article data-testid="cart-line" className="border-t border-line py-4.5" key={line.id}>
                    <div className="flex items-start gap-3">
                      <span className="min-w-7 shrink-0 font-mono font-medium">{line.quantity}×</span>
                      <div className="min-w-0 flex-1">
                        <strong>{line.menuItem.name}</strong>
                        {line.options.length > 0 && (
                          <p className="mt-1 text-xs text-secondary">{line.options.map((option) => option.name).join(" · ")}</p>
                        )}
                        {line.note && <p className="mt-1 text-xs text-secondary wrap-anywhere">Note: {line.note}</p>}
                        {line.issue && <p className="mt-1 text-sm font-bold text-danger">{line.issue}</p>}
                      </div>
                      <span className="shrink-0 font-mono text-sm">{peso(line.lineTotal)}</span>
                    </div>
                    <div className="flex justify-end gap-3 pt-2">
                      <button type="button" aria-label={`Edit ${line.menuItem.name}`}
                        className="grid size-11 place-items-center rounded-md"
                        disabled={editingBlocked || !item?.isAvailable}
                        onClick={() => {
                          if (item) {
                            pendingEdit.current = () => onEdit(item, line);
                            closeDrawer();
                          }
                        }}>
                        <Pencil aria-hidden="true" size={17} />
                      </button>
                      <button type="button" aria-label={`Remove ${line.menuItem.name}`}
                        className="grid size-11 place-items-center rounded-md text-danger"
                        disabled={editingBlocked} onClick={() => cart.removeItem(line.id)}>
                        <Trash2 aria-hidden="true" size={18} />
                      </button>
                    </div>
                  </article>
                );
              })}
              {cart.lines.length > 0 && (
                <>
                  <div data-testid="cart-total" className="flex justify-between gap-3 border-y border-control py-4 font-bold">
                    <span>Estimated total · {cart.totals.itemCount} {cart.totals.itemCount === 1 ? "item" : "items"}</span>
                    <strong className="font-mono text-xl">{peso(cart.totals.total)}</strong>
                  </div>
                  <div className="mt-3 grid gap-2">
                    {confirmClear ? (
                      <div className="flex flex-wrap gap-2" role="group" aria-label="Clear cart confirmation">
                        <p className="w-full text-sm">Remove everything from your cart?</p>
                        <button type="button" className={actionButton} onClick={() => setConfirmClear(false)}>Keep items</button>
                        <button type="button" className={`${actionButton} text-danger`} disabled={editingBlocked}
                          onClick={() => { cart.clearItems(); setConfirmClear(false); }}>
                          Yes, clear cart
                        </button>
                      </div>
                    ) : (
                      <button type="button" className={actionButton} disabled={editingBlocked}
                        onClick={() => setConfirmClear(true)}>Clear cart</button>
                    )}
                    <button type="button" className={primaryButton} disabled={!canReview || confirmClear}
                      onClick={checkout.requestReview}>
                      Review order
                    </button>
                  </div>
                </>
              )}
            </>
          )}
          <p className="mt-4 border-t border-line pt-3 text-sm text-secondary">
            Pay at the counter when your order is served.
          </p>
        </section>
      </Drawer>
      <div data-testid="cart-dock" role="region" className="min-w-0" aria-label="Your cart summary">
        <button
          ref={trigger}
          id="cart-trigger"
          type="button"
          className={`${primaryButton} relative flex-wrap gap-x-2 shadow-lg ring-1 ring-ink/15`}
          onClick={() => setOpen(true)}
        >
          <span className="sr-only">{pending ? "Check pending order" : "View cart"}</span>
          <strong className="font-mono">{peso(cart.totals.total)}</strong>
          {cart.totals.itemCount > 0 && (
            <span className="absolute -top-2 -left-1.5 min-w-5 rounded-full bg-ink px-1 text-center font-mono text-xs leading-5 text-paper">
              {cart.totals.itemCount}
              <span className="sr-only">{cart.totals.itemCount === 1 ? " item" : " items"}</span>
            </span>
          )}
          <ShoppingCart aria-hidden="true" size={18} />
        </button>
      </div>
    </>
  );
}

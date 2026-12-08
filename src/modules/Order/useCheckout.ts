import { useEffect, useRef, useState } from "react";
import { placeOrder, resolveOrder, reviewOrder } from "@/api/orders";
import { ApiError } from "@/api/public";
import { messageFor, visitAccessLost } from "@/lib/public-error";
import { tableTokenFromHash } from "@/lib/table-token";
import type useLocalCart from "@/modules/Cart/useLocalCart";
import type { CartLine } from "@/types/cart";
import type { CheckoutReview, OrderReceipt } from "@/types/orders";

function newRequestId() {
  // getRandomValues is available on local HTTP test origins too.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

type CheckoutActivity = "reviewing" | "placing" | "checking";

export default function useCheckout(
  cart: ReturnType<typeof useLocalCart>,
  endVisit: (error?: ApiError) => void,
  refreshPublic: () => void,
) {
  const [review, setReview] = useState<{ quote: CheckoutReview; lines: CartLine[]; priceChanged: boolean } | null>(null);
  const [activity, setActivity] = useState<CheckoutActivity | null>(null);
  const [notice, setNotice] = useState("");
  const [receipt, setReceipt] = useState<OrderReceipt | null>(null);
  const inFlight = useRef(false);
  const lifetime = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    return () => controller.abort();
  }, []);

  async function run(
    next: CheckoutActivity,
    action: (token: string, signal: AbortSignal, active: () => boolean) => Promise<void>,
  ) {
    const token = tableTokenFromHash(window.location.hash);
    const signal = lifetime.current?.signal;
    if (!token || !signal || signal.aborted || inFlight.current) return;
    const active = () => !signal.aborted && tableTokenFromHash(window.location.hash) === token;
    inFlight.current = true;
    setActivity(next);
    setNotice("");
    try {
      await action(token, signal, active);
    } finally {
      inFlight.current = false;
      if (active()) setActivity(null);
    }
  }

  function finish(requestId: string, result: Awaited<ReturnType<typeof placeOrder>>) {
    cart.finishAttempt(requestId, true);
    setReceipt({ order: result.order, ordersRemaining: result.summary.ordersRemaining });
  }

  function refreshIfChanged(error: ApiError) {
    if (error.code === "STORE_CLOSED" || error.code === "CHECKOUT_REVIEW_REQUIRED" ||
        error.code?.startsWith("MENU_ITEM_") || error.code?.startsWith("OPTION_"))
      refreshPublic();
  }

  function requestReview() {
    const draft = cart.draft;
    if (!draft?.lines.length || draft.requestId) return;
    setReview(null);
    void run("reviewing", async (token, signal, active) => {
      try {
        const quote = await reviewOrder(token, draft.sessionId, draft.lines, signal);
        if (active()) setReview({
          quote,
          lines: draft.lines,
          priceChanged: quote.totals.total !== cart.totals.total ||
            quote.items.some((item, index) => {
              const estimate = cart.lines[index];
              return !estimate || item.menuItem.price !== estimate.menuItem.price ||
                item.options.some((option) =>
                  option.priceDelta !== estimate.options.find((previous) => previous.id === option.id)?.priceDelta);
            }),
        });
      } catch (error) {
        if (!active()) return;
        if (visitAccessLost(error)) return endVisit(error);
        if (error instanceof ApiError) refreshIfChanged(error);
        setNotice(messageFor(error));
      }
    });
  }

  function place(customerName: string) {
    const draft = cart.draft;
    if (!draft || !review || draft.requestId || draft.lines !== review.lines) return;
    void run("placing", async (token, signal, active) => {
      const requestId = newRequestId();
      if (!cart.startAttempt(requestId)) return;
      setReview(null);
      try {
        const result = await placeOrder(token, { sessionId: draft.sessionId, requestId },
          review.lines, review.quote.reviewToken, customerName, signal);
        if (active()) finish(requestId, result);
      } catch (error) {
        if (!active()) return;
        if (visitAccessLost(error)) return endVisit(error);
        if (error instanceof ApiError && error.status > 0 &&
          error.status < 500 && error.status !== 429 && error.code !== "CHECKOUT_REQUEST_CONFLICT") {
          cart.finishAttempt(requestId, false);
          refreshIfChanged(error);
          setNotice(messageFor(error));
        } else {
          setNotice("We couldn't confirm whether the order was placed. Check its status before ordering again.");
        }
      }
    });
  }

  function check() {
    const draft = cart.draft;
    if (!draft?.requestId) return;
    const { requestId, sessionId } = draft;
    void run("checking", async (token, signal, active) => {
      try {
        const result = await resolveOrder(token, { sessionId, requestId }, signal);
        if (active()) finish(requestId, result);
      } catch (error) {
        if (!active()) return;
        if (visitAccessLost(error)) return endVisit(error);
        if (error instanceof ApiError && error.code === "ORDER_ATTEMPT_CLOSED") {
          cart.finishAttempt(requestId, false);
          setNotice("This order wasn't placed. Your draft is still here; review it to try again.");
        } else {
          setNotice("We couldn't verify your order. Try checking again when you're connected.");
        }
      }
    });
  }

  return {
    review: review?.lines === cart.draft?.lines ? review : null,
    activity, notice, receipt, requestReview, place, check,
    discardReview: () => setReview(null),
    dismiss: () => setReceipt(null),
  };
}

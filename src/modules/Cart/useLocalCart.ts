import { useRef, useState } from "react";
import { CART_MAX_QUANTITY } from "@/constants/cart";
import { fromCentavos, toCentavos } from "@/lib/money";
import { displayDraftLine, draftSelection, makeDraftLine, maxDraftLines, readDraft, saveDraft } from "@/lib/local-draft";
import type { LocalDraft } from "@/lib/local-draft";
import type { CartCustomization } from "@/schemas/cart";
import { customizationSchema } from "@/schemas/cart";
import type { PublicCategory, PublicItem } from "@/types/public";

export default function useLocalCart(sessionId: string | null, menu: PublicCategory[] | undefined) {
  // The visit-keyed parent only mounts a non-null session in the browser.
  const [draft, setDraft] = useState<LocalDraft | null>(() => sessionId ? readDraft(sessionId) : null);
  const current = useRef(draft);
  const menuById = new Map(menu?.flatMap(({ items }) => items.map((item) => [item.id, item] as const)));
  const findItem = (id: number) => menuById.get(id);
  const lines = (draft?.lines ?? []).map((line) => displayDraftLine(line, findItem(line.menuItem.id), !!menu));
  const totals = {
    itemCount: lines.reduce((sum, line) => sum + line.quantity, 0),
    total: fromCentavos(lines.reduce((sum, line) => sum + toCentavos(line.lineTotal), 0)),
  };

  function write(next: LocalDraft) {
    current.current = next;
    saveDraft(next);
    setDraft(next);
  }

  function saveItem(item: PublicItem, value: CartCustomization, lineId?: number) {
    const previous = current.current;
    if (!previous || previous.requestId) return "Check your pending order before editing.";
    // Revalidate against the current menu if an update arrived while editing.
    const latest = findItem(item.id);
    if (!latest?.isAvailable) return "This item is no longer available.";
    const validated = customizationSchema(latest).safeParse(value);
    if (!validated.success) return validated.error.issues[0]?.message ?? "Review your choices.";
    const match = lineId === undefined
      ? previous.lines.find((line) => {
        const selection = draftSelection(line);
        return selection.menuItemId === item.id &&
          selection.note === value.note &&
          selection.optionIds.join(",") === [...value.optionIds].sort((a, b) => a - b).join(",");
      })
      : previous.lines.find((line) => line.id === lineId);
    if (lineId !== undefined && !match) return "This item is no longer in your cart.";
    if (!match && previous.lines.length >= maxDraftLines)
      return `Your draft can contain up to ${maxDraftLines} separate items.`;
    const quantity = validated.data.quantity + (lineId === undefined ? (match?.quantity ?? 0) : 0);
    if (quantity > CART_MAX_QUANTITY) return `You can add up to ${CART_MAX_QUANTITY} of the same item.`;
    const id = match?.id ?? (Math.max(0, ...previous.lines.map((line) => line.id)) + 1);
    const priced = makeDraftLine(id, latest, { ...validated.data, quantity });
    const items = match ? previous.lines.map((line) => line.id === id ? priced : line) : [...previous.lines, priced];
    write({ ...previous, lines: items });
  }

  function removeItem(id: number) {
    const previous = current.current;
    if (previous && !previous.requestId)
      write({ ...previous, lines: previous.lines.filter((line) => line.id !== id) });
  }

  function clearItems() {
    const previous = current.current;
    if (previous && !previous.requestId) write({ ...previous, lines: [] });
  }

  function startAttempt(requestId: string) {
    const previous = current.current;
    if (!previous || previous.requestId) return false;
    write({ ...previous, requestId });
    return true;
  }

  function finishAttempt(requestId: string, placed: boolean) {
    const previous = current.current;
    if (previous?.requestId !== requestId) return;
    write({ ...previous, requestId: null, lines: placed ? [] : previous.lines });
  }

  return { draft, lines, totals, findItem, saveItem, removeItem, clearItems, startAttempt, finishAttempt };
}

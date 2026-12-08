import { z } from "zod";
import { cartLineSchema, customizationSchema } from "@/schemas/cart";
import type { CartCustomization } from "@/schemas/cart";
import type { CartLine } from "@/types/cart";
import type { PublicItem } from "@/types/public";
import { fromCentavos, toCentavos } from "./money";

const key = "enjoyer:local-draft";
export const maxDraftLines = 50;
const draftSchema = z.object({
  sessionId: z.uuid(),
  lines: z.array(cartLineSchema).max(maxDraftLines),
  requestId: z.uuidv4().nullable(),
});
export type LocalDraft = z.infer<typeof draftSchema>;

export function readDraft(sessionId: string): LocalDraft {
  try {
    const parsed = draftSchema.safeParse(JSON.parse(sessionStorage.getItem(key) ?? "null"));
    if (parsed.success && parsed.data.sessionId === sessionId)
      return { ...parsed.data, lines: parsed.data.lines.map(pricedLine) };
  } catch {
    // Session storage is optional; the tab can still keep a draft in memory.
  }
  return { sessionId, lines: [], requestId: null };
}

export function saveDraft(draft: LocalDraft) {
  try {
    if (draft.lines.length || draft.requestId) sessionStorage.setItem(key, JSON.stringify(draft));
    else sessionStorage.removeItem(key);
  } catch {
    // A storage failure must not interrupt editing or placement.
  }
}

export function discardLocalDraft() {
  try {
    sessionStorage.removeItem(key);
  } catch {
    // Storage may be unavailable.
  }
}

export function draftSelection(line: Omit<CartLine, "id">) {
  return {
    menuItemId: line.menuItem.id,
    quantity: line.quantity,
    note: line.note,
    optionIds: line.options.map((option) => option.id).sort((a, b) => a - b),
  };
}

function pricedLine(line: CartLine): CartLine {
  const unit = toCentavos(line.menuItem.price) +
    line.options.reduce((sum, option) => sum + toCentavos(option.priceDelta), 0);
  return { ...line, unitPrice: fromCentavos(unit), lineTotal: fromCentavos(unit * line.quantity) };
}

function selectedOptions(item: PublicItem, selected: number[]) {
  return item.optionGroups.flatMap((group) =>
    group.options.filter((option) => selected.includes(option.id)).map((option) => ({
      ...option, groupId: group.id, groupName: group.name,
    })),
  );
}

const menuSnapshot = ({ id, name, price, isAvailable }: PublicItem) =>
  ({ id, name, price, isAvailable, isHidden: false });

export function makeDraftLine(id: number, item: PublicItem, value: CartCustomization): CartLine {
  return pricedLine({
    id, menuItem: menuSnapshot(item), quantity: value.quantity, note: value.note,
    options: selectedOptions(item, value.optionIds), unitPrice: "0.00", lineTotal: "0.00",
  });
}

export function displayDraftLine(line: CartLine, item: PublicItem | undefined, menuReady: boolean): DisplayDraftLine {
  if (!menuReady) return line;
  if (!item || !item.isAvailable)
    return { ...line, issue: "This item is no longer available. Remove it to continue." };
  const { quantity, optionIds, note } = draftSelection(line);
  const validation = customizationSchema(item).safeParse({ quantity, optionIds, note });
  if (!validation.success)
    return { ...line, issue: "An option has changed or sold out. Edit this item to continue." };
  return makeDraftLine(line.id, item, validation.data);
}

export type DisplayDraftLine = CartLine & { issue?: string };

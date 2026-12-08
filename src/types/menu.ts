import type { PublicCategory, PublicItem, Table } from "@/types/public";
import type { CartCustomization } from "@/schemas/cart";
import type { CartLine } from "@/types/cart";

export type LoadState<T> =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; data: T };

export type TableState =
  | { kind: "loading" }
  | { kind: "missing" }
  | { kind: "error"; message: string }
  | { kind: "ended"; table: Table }
  | { kind: "ready"; table: Table; sessionId: string };

export type ItemCustomizerProps = {
  item: PublicItem;
  line?: CartLine;
  onSave: (value: CartCustomization) => string | undefined;
  onClose: () => void;
};

export type MenuCategoriesProps = {
  categories: PublicCategory[];
  canAdd: boolean;
  onSelect: (item: PublicItem) => void;
};

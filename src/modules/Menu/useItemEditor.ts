import { useState } from "react";

import type { PublicItem } from "@/types/public";
import type { CartLine } from "@/types/cart";

export default function useItemEditor() {
  const [editing, setEditing] = useState<{
    item: PublicItem;
    line?: CartLine;
  } | null>(null);
  return {
    editing,
    openItem: (item: PublicItem) => setEditing({ item }),
    editLine: (item: PublicItem, line: CartLine) => setEditing({ item, line }),
    closeEditor: () => setEditing(null),
  };
}

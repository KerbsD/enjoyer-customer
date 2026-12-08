import type { z } from "zod";
import type { cartLineSchema } from "@/schemas/cart";

export type CartLine = z.output<typeof cartLineSchema>;

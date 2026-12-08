import assert from "node:assert/strict";
import { test } from "node:test";

import {
  cartCustomizationFields,
  customizationSchema,
} from "../src/schemas/cart.ts";
import { checkoutReviewSchema } from "../src/schemas/orders.ts";
import { fromCentavos, toCentavos } from "../src/lib/money.ts";
import { peso, shopClock, shopTime } from "../src/lib/shop-format.ts";

const item = {
  id: 7,
  name: "Latte",
  description: "",
  price: "120.00",
  isAvailable: true,
  isSpicy: false,
  sortOrder: 0,
  optionGroups: [
    {
      id: 2,
      name: "Temperature",
      minSelections: 1,
      maxSelections: 1,
      options: [
        {
          id: 11,
          name: "Iced",
          priceDelta: "0.00",
          isAvailable: true,
          sortOrder: 0,
        },
        {
          id: 12,
          name: "Hot",
          priceDelta: "0.00",
          isAvailable: false,
          sortOrder: 1,
        },
      ],
    },
    {
      id: 3,
      name: "Extras",
      minSelections: 0,
      maxSelections: 2,
      options: [
        {
          id: 13,
          name: "Oat",
          priceDelta: "30.00",
          isAvailable: true,
          sortOrder: 0,
        },
      ],
    },
  ],
};

test("item options, quantities and per-line notes follow the API rules", () => {
  const schema = customizationSchema(item);
  const value = { quantity: 2, note: "  light ice  ", optionIds: [11, 13] };
  assert.deepEqual(schema.parse(value), { ...value, note: "light ice" });
  for (const invalid of [
    { ...value, optionIds: [] },
    { ...value, optionIds: [11, 12] },
    { ...value, optionIds: [12] },
    { ...value, optionIds: [99] },
    { ...value, optionIds: [11, 11] },
    { ...value, quantity: 100 },
    { ...value, note: "x".repeat(501) },
  ])
    assert.equal(schema.safeParse(invalid).success, false);
  assert.equal(
    cartCustomizationFields.safeParse({ quantity: 1, note: "", optionIds: [] })
      .success,
    true,
  );
});

test("peso arithmetic uses exact centavos", () => {
  assert.equal(toCentavos("350.00"), 35000);
  assert.equal(toCentavos("0.29") + toCentavos("0.01"), 30);
  assert.equal(
    fromCentavos((toCentavos("350.00") + toCentavos("60.00")) * 2),
    "820.00",
  );
  assert.throws(() => toCentavos("5.009"));
});

test("customer receipts show pesos and shop-local dates and times", () => {
  assert.equal(peso("1234.50"), "₱1,234.50");
  assert.equal(shopClock("00:05"), "12:05 am");
  assert.equal(shopClock("12:00"), "12:00 pm");
  assert.match(shopTime("2026-12-03T16:05:00.000Z"), /Dec 4, 2026.*12:05/i);
});

test("checkout review validation rejects malformed lines and totals", () => {
  const line = {
    menuItem: { id: item.id, name: item.name, price: item.price, isAvailable: true, isHidden: false },
    quantity: 1,
    note: "",
    options: [],
    unitPrice: "120.00",
    lineTotal: "120.00",
  };
  const review = {
    sessionId: "22222222-2222-4222-8222-222222222222",
    reviewToken: "a".repeat(64),
    items: [line],
    totals: { itemCount: 1, subtotal: "120.00", total: "120.00" },
  };
  assert.equal(checkoutReviewSchema.safeParse(review).success, true);
  for (const invalid of [
    { ...review, reviewToken: "invalid" },
    { ...review, items: [] },
    { ...review, items: [{ ...line, options: null }] },
    { ...review, totals: { total: "120.00" } },
    { ...review, totals: { ...review.totals, total: "NaN" } },
  ]) assert.equal(checkoutReviewSchema.safeParse(invalid).success, false);
});

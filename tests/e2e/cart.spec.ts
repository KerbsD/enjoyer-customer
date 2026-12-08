import AxeBuilder from "@axe-core/playwright";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";

const token = "A".repeat(43);
const otherToken = "B".repeat(43);
const sessionId = "11111111-1111-4111-8111-111111111111";
const otherSessionId = "22222222-2222-4222-8222-222222222222";
const api = "http://localhost:4000";
const storageKey = "enjoyer:local-draft";
const latte = {
  id: 7, name: "Test Latte", description: "Smooth and warm.", price: "120.00",
  isAvailable: true, isSpicy: false, sortOrder: 0,
  optionGroups: [
    {
      id: 1, name: "Temperature", minSelections: 1, maxSelections: 1,
      options: [
        { id: 11, name: "Iced", priceDelta: "0.00", isAvailable: true, sortOrder: 0 },
        { id: 12, name: "Hot", priceDelta: "0.00", isAvailable: true, sortOrder: 1 },
      ],
    },
    {
      id: 2, name: "Milk", minSelections: 0, maxSelections: 1,
      options: [{ id: 13, name: "Oat milk", priceDelta: "30.00", isAvailable: true, sortOrder: 0 }],
    },
  ],
};
const pastry = { ...latte, id: 8, name: "Sold out pastry", isAvailable: false, optionGroups: [] };

type Selection = { menuItemId: number; quantity: number; note: string; optionIds: number[] };
type PricedItem = {
  menuItem: { id: number; name: string; price: string; isAvailable: boolean; isHidden: boolean };
  quantity: number; note: string; unitPrice: string; lineTotal: string;
  options: { id: number; name: string; priceDelta: string; isAvailable: boolean; groupId: number; groupName: string }[];
};
type TestOrder = {
  id: string; tableSessionId: string; orderNumber: string; status: string;
  createdAt: string; paymentStatus: string; rejectionReason: null; cancellationReason: null;
  total: string; items: { id: number; name: string; quantity: number; note: string; lineTotal: string; options: PricedItem["options"] }[];
};

function fixture() {
  const menu = structuredClone([{ id: 1, name: "Coffee", sortOrder: 0, items: [latte, pastry] }]);
  const table = { id: 42, name: "Test Table", orderLimit: 5 };
  const orders: TestOrder[] = [];
  let attempt: { requestId: string; order: TestOrder } | null = null;
  let reviewPrice = "120.00";
  let failure: "review" | "price" | "lost" | "uncommitted" | null = null;
  let visitEnded = false;
  let closed = false;
  let networkAllowed = true;
  let revision = 1;
  let menuRevision = 1;
  let orderRevision = 1;
  const methods: string[] = [];
  const placements: Record<string, unknown>[] = [];
  const resolutions: Record<string, unknown>[] = [];
  const visitRequests: Record<string, unknown>[] = [];
  const summary = () => {
    const used = orders.filter((order) => order.status !== "cancelled");
    return {
      ordersUsed: used.length, ordersRemaining: 5 - used.length,
      total: used.reduce((sum, order) => sum + Number(order.total), 0).toFixed(2),
      awaitingConfirmation: used.some((order) => order.status === "pending_confirmation"),
    };
  };
  const quote = (id: string, selections: Selection[]) => {
    const items = selections.map((line) => {
      expect(line.menuItemId).toBe(latte.id);
      const options = latte.optionGroups.flatMap((group) =>
        group.options.filter((option) => line.optionIds.includes(option.id)).map((option) => ({
          ...option, groupId: group.id, groupName: group.name,
        })),
      );
      const unit = Number(reviewPrice) + options.reduce((sum, option) => sum + Number(option.priceDelta), 0);
      return {
        menuItem: { id: latte.id, name: latte.name, price: reviewPrice, isAvailable: true, isHidden: false },
        quantity: line.quantity, note: line.note, options,
        unitPrice: unit.toFixed(2), lineTotal: (unit * line.quantity).toFixed(2),
      };
    });
    const total = items.reduce((sum, item) => sum + Number(item.lineTotal), 0).toFixed(2);
    return {
      sessionId: id, items, reviewToken: "a".repeat(64),
      totals: { total, subtotal: total, itemCount: items.reduce((sum, item) => sum + item.quantity, 0) },
    };
  };

  async function attach(context: BrowserContext) {
    await context.route(`${api}/**`, async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const path = url.pathname;
      const method = req.method();
      const headers = {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "Content-Type,X-Table-Token,Accept",
        "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
      };
      const send = (data: unknown, status = 200) =>
        route.fulfill({ status, headers, contentType: "application/json", json: data });
      const ok = (data: unknown, status = 200) => send({ success: true, data }, status);
      const bad = (code: string, message: string, status = 409) => send({ success: false, code, message }, status);
      if (method === "OPTIONS") return route.fulfill({ status: 204, headers });
      methods.push(`${method} ${path}`);
      expect(path.startsWith("/tables/cart"), "the browser never uses the legacy cart").toBe(false);
      const body = method === "POST" && req.postData() ? req.postDataJSON() : {};
      const credential = req.headers()["x-table-token"] ?? body.token;
      const scopedTable = credential === otherToken ? { ...table, id: 43, name: "Other Table" } : table;
      const id = credential === otherToken ? otherSessionId : sessionId;
      const visit = { id, status: orders.length ? "open" : "pending", createdAt: new Date().toISOString() };

      if (path === "/menu") return ok(menu);
      if (path === "/store/status") return ok({
        isOpen: !closed, today: { closed, openTime: null, closeTime: null }, nextOpen: null,
      });
      if (path === "/tables/resolve") {
        if (![token, otherToken].includes(credential))
          return bad("INVALID_TABLE_QR", "Invalid code", 404);
        return ok(scopedTable);
      }
      if (!networkAllowed)
        return bad("ORDERING_NETWORK_REQUIRED", "Connect to the café’s guest Wi-Fi to order.", 403);
      if (path === "/tables/open" || path === "/tables/resume") {
        visitRequests.push(body);
        expect(body).toEqual(path === "/tables/open" ? { token: credential } : { token: credential, sessionId: id });
        if (path.endsWith("/resume") && (visitEnded || body.sessionId !== id))
          return bad("TABLE_SESSION_REQUIRED", "This visit ended.");
        return ok({ table: scopedTable, session: visit, created: path.endsWith("/open") });
      }
      expect(req.headers()["x-table-token"]).toBe(credential);
      expect(url.href).not.toContain(credential);
      if (path.includes("/realtime/")) {
        expect(url.searchParams.get("sessionId")).toBe(id);
        if (visitEnded) return bad("TABLE_SESSION_REQUIRED", "This visit ended.");
        if (path.endsWith("/events")) return route.abort();
        return ok({
          revision: String(revision).padStart(64, "0"), scope: { kind: "table", tableId: scopedTable.id, sessionId: id },
          resources: { orders: String(orderRevision), tables: "1", menu: String(menuRevision), store: "1" },
        });
      }
      if (path === "/tables/orders") {
        expect(method).toBe("GET");
        expect(url.searchParams.get("sessionId")).toBe(id);
        return ok({ session: visit, orders, summary: summary() });
      }
      if (path.endsWith("/cancel")) {
        const order = orders.find((order) => path.includes(order.id))!;
        order.status = "cancelled";
        revision++;
        orderRevision++;
        return ok(order);
      }
      expect(body.sessionId).toBe(id);
      if (path === "/tables/checkout/review") {
        if (failure === "review") return route.abort();
        return ok(quote(id, body.items));
      }
      if (path === "/tables/checkout/resolve") {
        resolutions.push(body);
        if (attempt?.requestId === body.requestId) return ok({ order: attempt!.order, summary: summary() });
        return bad("ORDER_ATTEMPT_CLOSED", "This request did not place an order.");
      }
      if (path === "/tables/checkout") {
        placements.push(body);
        if (failure === "price") return bad("CHECKOUT_REVIEW_REQUIRED", "Review the latest prices before placing the order.");
        if (failure === "uncommitted") return route.abort();
        const priced = quote(id, body.items);
        const order = {
          id: "33333333-3333-4333-8333-333333333333", tableSessionId: id,
          orderNumber: "20261204-001", total: priced.totals.total, status: "received",
          createdAt: new Date().toISOString(), paymentStatus: "unpaid", rejectionReason: null, cancellationReason: null,
          items: priced.items.map((line, index) => ({ ...line, id: index + 1, name: line.menuItem.name })),
        };
        attempt = { requestId: body.requestId, order };
        orders.push(order);
        revision++;
        orderRevision++;
        if (failure === "lost") return route.abort();
        return ok({ order, summary: summary() }, 201);
      }
      throw new Error(`Unexpected test request: ${method} ${path}`);
    });
  }

  return {
    attach, methods, placements, resolutions, visitRequests,
    price: (value: string) => { reviewPrice = value; },
    fail: (value: typeof failure) => { failure = value; },
    expire: () => { visitEnded = true; },
    close: () => { closed = true; },
    network: (allowed: boolean) => { networkAllowed = allowed; },
    markSoldOut: () => { menu[0].items[0].isAvailable = false; menuRevision++; revision++; },
  };
}

async function openMenu(page: Page, qr = token, table = "Test Table") {
  await page.goto(`/order#table=${qr}`);
  await expect(page.getByText(table, { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "View menu" }).click();
  await expect(page.getByRole("main", { name: "Menu" })).toBeFocused();
}
const addButton = (page: Page) => page.getByRole("button", { name: "Add to Order" });
const dock = (page: Page) => page.getByTestId("cart-dock");
const drawer = (page: Page) => page.getByRole("dialog", { name: "Your cart", exact: true });
const review = (page: Page) => page.getByRole("form", { name: "Review your order" });
const openCart = (page: Page) => dock(page).getByRole("button").click();

async function addLatte(page: Page, temperature = "Iced", note = "less ice") {
  await addButton(page).click();
  const dialog = page.getByRole("dialog", { name: "Test Latte" });
  await dialog.getByRole("radio", { name: new RegExp(temperature) }).check();
  await dialog.getByRole("checkbox", { name: /Oat milk/ }).check();
  await dialog.getByLabel("Note for this item").fill(note);
  await dialog.getByRole("button", { name: /^Add to cart/ }).click();
  await expect(dialog).toHaveCount(0);
}

async function place(page: Page) {
  await drawer(page).getByRole("button", { name: "Review order" }).click();
  await review(page).getByLabel("First name or nickname").fill("Private nickname");
  await review(page).getByRole("button", { name: "Place order" }).click();
}

test("local edits are fast, exact and persisted across a same-tab reload", async ({ page, context }) => {
  const shop = fixture();
  await shop.attach(context);
  await page.setViewportSize({ width: 320, height: 700 });
  await openMenu(page);
  await context.setOffline(true);
  try {
    await addLatte(page);
    await expect(dock(page)).toContainText("₱150.00");
    await openCart(page);
    await drawer(page).getByRole("button", { name: "Edit Test Latte" }).click();
    const editor = page.getByRole("dialog", { name: "Test Latte" });
    await editor.getByRole("button", { name: "Increase quantity" }).click();
    await editor.getByRole("button", { name: /Update item/ }).click();
    await expect(dock(page)).toContainText("₱300.00");
    await openCart(page);
    await expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(dock(page).getByRole("button")).toBeFocused();
  } finally {
    await context.setOffline(false);
  }
  await page.reload();
  await expect(dock(page)).toContainText("₱300.00");
  expect(shop.visitRequests.at(-1)).toEqual({ token, sessionId });
  const saved = await page.evaluate((key) => sessionStorage.getItem(key), storageKey);
  expect(saved).toContain("less ice");
  expect(saved).not.toContain(token);
  await openCart(page);
  await drawer(page).getByRole("button", { name: "Remove Test Latte" }).click();
  await expect(dock(page)).toContainText("₱0.00");
  await drawer(page).getByRole("button", { name: "Close cart" }).click();
  await addLatte(page);
  await openCart(page);
  await drawer(page).getByRole("button", { name: "Clear cart", exact: true }).click();
  await drawer(page).getByRole("button", { name: "Yes, clear cart" }).click();
  await expect(dock(page)).toContainText("₱0.00");
  expect(shop.methods.filter((method) => /checkout|\/cart/.test(method))).toEqual([]);
  expect(await page.evaluate((key) => sessionStorage.getItem(key), storageKey)).toBeNull();
});

test("two phones keep separate drafts and share only placed orders and cancellation", async ({ page, context, browser }) => {
  const shop = fixture();
  await shop.attach(context);
  const second = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    await shop.attach(second);
    const phone = await second.newPage();
    await Promise.all([openMenu(page), openMenu(phone)]);
    await addLatte(page);
    await expect(dock(phone)).toContainText("₱0.00");
    await addLatte(phone, "Hot", "other phone");
    await openCart(page);
    await expect(drawer(page)).toContainText("less ice");
    await expect(drawer(page)).not.toContainText("other phone");
    await place(page);
    await expect(page.getByRole("heading", { name: "Order 20261204-001" })).toBeVisible();
    await expect(dock(page)).toContainText("₱0.00");
    await expect(dock(phone)).toContainText("₱150.00");
    await phone.getByRole("button", { name: "Table orders", exact: true }).click({ timeout: 15_000 });
    await phone.getByRole("button", { name: "Cancel order 20261204-001" }).click();
    await expect(phone.getByRole("button", { name: "Keep order" })).toBeFocused();
    await phone.getByRole("button", { name: "Yes, cancel order" }).click();
    await expect(phone.getByText("Cancelled", { exact: true })).toBeVisible();
    await expect(dock(phone)).toContainText("₱150.00");
  } finally {
    await second.close();
  }
});

test("server repricing requires another explicit confirmation and failures preserve the draft", async ({ page, context }) => {
  const shop = fixture();
  await shop.attach(context);
  await openMenu(page);
  await addLatte(page);
  await openCart(page);
  shop.fail("review");
  await drawer(page).getByRole("button", { name: "Review order" }).click();
  await expect(drawer(page)).toContainText("can't reach the shop");
  await expect(drawer(page).getByTestId("cart-line")).toContainText("less ice");
  expect(shop.placements).toHaveLength(0);
  shop.fail(null);
  shop.price("130.00");
  await drawer(page).getByRole("button", { name: "Review order" }).click();
  await expect(review(page)).toContainText("Prices changed from your cart estimate");
  await expect(review(page)).toContainText("₱160.00");
  expect(shop.placements).toHaveLength(0);
  shop.price("140.00");
  shop.fail("price");
  await review(page).getByLabel("First name or nickname").fill("Alex");
  await review(page).getByRole("button", { name: "Place order" }).click();
  await expect(drawer(page)).toContainText("Review the latest prices");
  await expect(drawer(page).getByTestId("cart-line")).toContainText("less ice");
  shop.fail(null);
  await drawer(page).getByRole("button", { name: "Review order" }).click();
  await expect(review(page)).toContainText("₱170.00");
  expect(shop.placements).toHaveLength(1);
  await review(page).getByLabel("First name or nickname").fill("Alex");
  await review(page).getByRole("button", { name: "Place order" }).click();
  await expect(page.getByRole("heading", { name: "Order 20261204-001" })).toBeVisible();
  expect(shop.placements).toHaveLength(2);
  expect(shop.placements[0].requestId).not.toBe(shop.placements[1].requestId);
});

for (const outcome of ["lost", "uncommitted"] as const) {
  test(`reload reconciles a ${outcome} placement without storing the nickname or resubmitting`, async ({ page, context }) => {
    const shop = fixture();
    await shop.attach(context);
    await openMenu(page);
    await addLatte(page);
    await openCart(page);
    shop.fail(outcome);
    await place(page);
    await expect(drawer(page)).toContainText("Check its status before ordering again");
    await expect(dock(page)).toContainText("₱150.00");
    const saved = await page.evaluate((key) => sessionStorage.getItem(key), storageKey);
    expect(saved).toContain(shop.placements[0].requestId);
    expect(saved).not.toContain("Private nickname");
    expect(saved).not.toContain(token);
    await page.reload();
    await expect(dock(page).getByRole("button")).toHaveAccessibleName(/Check pending order/);
    await openCart(page);
    await expect(drawer(page).getByRole("button", { name: "Remove Test Latte" })).toBeDisabled();
    await drawer(page).getByRole("button", { name: "Check order status" }).click();
    if (outcome === "lost") {
      await expect(page.getByRole("heading", { name: "Order 20261204-001" })).toBeVisible();
      await expect(dock(page)).toContainText("₱0.00");
    } else {
      await expect(drawer(page)).toContainText("This order wasn't placed. Your draft is still here");
      await expect(dock(page)).toContainText("₱150.00");
    }
    expect(shop.placements).toHaveLength(1);
    expect(shop.resolutions).toEqual([{ sessionId, requestId: shop.placements[0].requestId }]);
  });
}

test("menu updates flag unavailable lines without erasing the draft", async ({ page, context }) => {
  const shop = fixture();
  await shop.attach(context);
  await openMenu(page);
  await addLatte(page);
  await openCart(page);
  shop.markSoldOut();
  await expect(drawer(page)).toContainText("This item is no longer available", { timeout: 15_000 });
  await expect(drawer(page).getByTestId("cart-line")).toContainText("less ice");
  await expect(drawer(page).getByRole("button", { name: "Review order" })).toBeDisabled();
  await expect(drawer(page).getByRole("button", { name: "Remove Test Latte" })).toBeEnabled();
});

test("switching or expiring a visit discards its draft and never joins a replacement on reload", async ({ page, context }) => {
  const shop = fixture();
  await shop.attach(context);
  await openMenu(page);
  await addLatte(page);
  await openMenu(page, otherToken, "Other Table");
  await expect(dock(page)).toContainText("₱0.00");
  await addLatte(page);
  shop.expire();
  await page.reload();
  await expect(page.getByRole("button", { name: "Reset this visit" })).toBeVisible();
  await expect(dock(page)).toHaveCount(0);
  expect(shop.visitRequests.at(-1)).toMatchObject({ token: otherToken, sessionId: otherSessionId });
  expect(await page.evaluate((key) => sessionStorage.getItem(key), storageKey)).toBeNull();
  await page.getByRole("button", { name: "Reset this visit" }).click();
  expect(new URL(page.url()).hash).toBe("");
});

test("public, closed, invalid and off-network screens still allow browsing", async ({ page, context }) => {
  const shop = fixture();
  await shop.attach(context);
  await page.goto("/");
  await page.getByRole("button", { name: "View menu" }).click();
  await expect(page.getByText("SOLD OUT TODAY")).toBeVisible();
  await expect(addButton(page)).toHaveCount(0);
  await page.goto(`/order#table=${"C".repeat(43)}`);
  await expect(page.getByText(/This table code is invalid/)).toBeVisible();
  await page.getByRole("button", { name: "View menu" }).click();
  await expect(page.getByRole("heading", { name: "Test Latte" })).toBeVisible();
  shop.network(false);
  await page.goto(`/order#table=${token}`);
  await expect(page.getByText(/guest Wi-Fi to order/)).toBeVisible();
  shop.network(true);
  shop.close();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("We're closed right now")).toBeVisible();
  await page.getByRole("button", { name: "View menu" }).click();
  await expect(addButton(page)).toHaveCount(0);
});

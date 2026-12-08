import { randomBytes, randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, test as base, type Page } from "@playwright/test";

const api = new URL(process.env.LIVE_API_URL!).origin;
const customer = new URL(process.env.LIVE_CUSTOMER_URL!).origin;
const seededItem = "Crema Catalana Latte";

type Table = { id: number; name: string; qrToken: string; qrUrl: string };

const test = base.extend<{ shop: { table: Table; owner: Record<string, string> } }>({
  shop: async ({ request }, runTest) => {
    expect((await request.get(`${api}/health/ready`)).status()).toBe(200);
    const login = await request.post(`${api}/auth/login`, {
      headers: { Origin: customer },
      data: {
        email: process.env.LIVE_API_OWNER_EMAIL,
        pwd: process.env.LIVE_API_OWNER_PASSWORD,
      },
    });
    expect(login.status(), "disposable Owner login").toBe(200);
    const owner = { Authorization: `Bearer ${(await login.json()).accessToken}` };
    const created = await request.post(`${api}/admin/tables`, {
      headers: owner,
      data: { name: `Customer sign-off ${randomUUID().slice(0, 8)}` },
    });
    expect(created.status(), "create disposable table").toBe(201);
    const table: Table = (await created.json()).data;
    try {
      await runTest({ table, owner });
    } finally {
      const closed = await request.post(`${api}/staff/tables/${table.id}/close`, {
        headers: owner,
        data: { overrideUnpaid: true },
      });
      const deactivated = await request.patch(`${api}/admin/tables/${table.id}`, {
        headers: owner,
        data: { active: false },
      });
      if (closed.status() === 409) {
        expect((await closed.json()).code, "disposable table has no visit to close").toBe("TABLE_NOT_OPEN");
      } else {
        expect(closed.status(), "close disposable visit").toBe(200);
      }
      expect(deactivated.status(), "deactivate disposable table").toBe(200);
    }
  },
});

async function openMenu(page: Page, table: Table) {
  await page.goto(table.qrUrl);
  await expect(page.getByText(table.name, { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "View menu" }).click();
  await expect(page.getByRole("heading", { name: "Menu", exact: true })).toBeAttached();
}

function seededItemCard(page: Page) {
  return page.getByRole("article").filter({
    has: page.getByRole("heading", { name: seededItem, exact: true }),
  });
}

test("real QR entry, local drafts, SSE and polling, checkout, tracking and cancellation", async ({
  browser, request, shop,
}) => {
  const { table, owner } = shop;
  const url = new URL(table.qrUrl);
  expect(url.origin).toBe(customer);
  expect(`${url.pathname}${url.search}`).toBe("/order");
  expect(new URLSearchParams(url.hash.slice(1)).get("table") === table.qrToken).toBe(true);
  const store = await request.get(`${api}/store/status`);
  expect(store.status()).toBe(200);
  expect((await store.json()).data.isOpen, "run the live checkout while the test shop is open").toBe(true);

  const first = await browser.newContext({ viewport: { width: 320, height: 700 }, isMobile: true, hasTouch: true });
  const second = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  try {
    const [phone, other] = await Promise.all([first.newPage(), second.newPage()]);
    const pageErrors: string[] = [];
    const leaks: string[] = [];
    const legacyRequests: string[] = [];
    for (const page of [phone, other]) {
      page.on("pageerror", (error) => pageErrors.push(error.name));
      page.on("request", (req) => {
        const url = new URL(req.url());
        const headers = req.headers();
        const outsideApi = url.origin !== api;
        if (!outsideApi && (
          url.pathname.startsWith("/tables/cart") ||
          (url.pathname === "/tables/orders" && req.method() === "POST")
        )) legacyRequests.push(`${req.method()} ${url.pathname}`);
        if (
          `${url.origin}${url.pathname}${url.search}`.includes(table.qrToken) ||
          headers.referer?.includes(table.qrToken) ||
          (outsideApi && (headers["x-table-token"] || req.postData()?.includes(table.qrToken)))
        ) leaks.push(req.method());
      });
    }
    // Disable only the stream on one phone. Both the SSE stream on the first
    // phone and the periodic requests on the second hit the real API.
    await other.route(`${api}/tables/realtime/events?*`, (route) => route.abort());
    await Promise.all([openMenu(phone, table), openMenu(other, table)]);
    await expect(phone.getByText("Live updates", { exact: true })).toBeVisible();
    await expect(other.getByText("Checking for updates periodically")).toBeVisible();

    await seededItemCard(phone).getByRole("button", { name: "Add to Order" }).click();
    await phone.getByRole("radio", { name: /Iced/ }).check();
    await phone.getByRole("checkbox", { name: /Oat milk/ }).check();
    await phone.getByLabel("Note for this item").fill("Local sign-off note");
    await phone.getByRole("button", { name: /^Add to cart/ }).click();
    await expect(other.getByTestId("cart-dock")).toContainText("₱0.00");

    // The second browser keeps working locally through a connection loss.
    await second.setOffline(true);
    try {
      await seededItemCard(other).getByRole("button", { name: "Add to Order" }).click();
      await other.getByRole("radio", { name: /Hot/ }).check();
      await other.getByLabel("Note for this item").fill("Second browser only");
      await other.getByRole("button", { name: /^Add to cart/ }).click();
      await expect(other.getByRole("button", { name: /View cart.*1 item/ })).toBeVisible();
    } finally {
      await second.setOffline(false);
    }
    await other.reload();
    await other.getByRole("button", { name: /View cart.*1 item/ }).click();
    await expect(other.getByTestId("cart-line")).toContainText("Second browser only");
    await expect(other.getByTestId("cart-line")).not.toContainText("Local sign-off note");
    await other.getByRole("button", { name: "Close cart" }).click();

    await phone.getByRole("button", { name: /View cart/ }).click();
    await phone.getByRole("button", { name: "Review order" }).click();
    const review = phone.getByRole("form", { name: "Review your order" });
    await expect(review.getByText("Milk substitution: Oat milk", { exact: false })).toBeVisible();
    await expect(review.getByText("Note: Local sign-off note")).toBeVisible();
    const name = review.getByLabel("First name or nickname");
    await name.fill("QA Customer");
    await expect((await new AxeBuilder({ page: phone }).analyze()).violations).toEqual([]);
    await phone.getByRole("button", { name: "Place order" }).focus();
    const [placed] = await Promise.all([
      phone.waitForResponse((res) => res.url() === `${api}/tables/checkout` && res.request().method() === "POST"),
      phone.keyboard.press("Enter"),
    ]);
    expect(placed.status()).toBe(201);
    const placedOrder = (await placed.json()).data.order;
    const { id, orderNumber, status } = placedOrder;
    expect(status).toBe("pending_confirmation");
    expect(placedOrder).not.toHaveProperty("customerName");
    await expect(phone.getByRole("heading", { name: `Order ${orderNumber}` })).toBeVisible();
    await expect(phone.getByTestId("cart-dock")).toContainText("₱0.00");
    await expect(other.getByRole("button", { name: /View cart.*1 item/ })).toBeVisible();

    const staffOrder = await request.get(`${api}/staff/orders/${id}`, { headers: owner });
    expect(staffOrder.status()).toBe(200);
    expect((await staffOrder.json()).data).toMatchObject({
      customerName: "QA Customer",
      items: [{
        note: "Local sign-off note",
        options: expect.arrayContaining([
          expect.objectContaining({ name: "Oat milk", groupName: "Milk substitution" }),
        ]),
      }],
    });
    const confirmed = await request.post(`${api}/staff/orders/${id}/confirm`, { headers: owner });
    expect(confirmed.status()).toBe(200);
    await other.getByRole("button", { name: "Table orders" }).click();
    const tracked = other.getByRole("article").filter({ hasText: orderNumber });
    await expect(tracked.getByText("Received", { exact: true })).toBeVisible();
    await tracked.getByRole("button", { name: `Cancel order ${orderNumber}` }).click();
    await expect(tracked.getByRole("button", { name: "Keep order" })).toBeFocused();
    await tracked.getByRole("button", { name: "Yes, cancel order" }).click();
    await expect(tracked.getByText("Cancelled", { exact: true })).toBeVisible();

    for (const page of [phone, other]) {
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
    const staff = await other.evaluate(async ({ api, token }) => {
      const response = await fetch(`${api}/staff/orders`, { headers: { "X-Table-Token": token } });
      return response.status;
    }, { api, token: table.qrToken });
    expect(staff).toBe(401);
    expect(pageErrors).toEqual([]);
    expect(leaks).toEqual([]);
    expect(legacyRequests).toEqual([]);
  } finally {
    await Promise.all([first.close(), second.close()]);
  }
});

test("concurrent phone checkouts share the first-order gate and the last slot", async ({
  browser, request, shop,
}) => {
  const { table, owner } = shop;
  const limited = await request.patch(`${api}/admin/tables/${table.id}`, {
    headers: owner, data: { orderLimit: 2 },
  });
  expect(limited.status()).toBe(200);
  const contexts = await Promise.all([browser.newContext(), browser.newContext()]);
  try {
    const phones = await Promise.all(contexts.map((context) => context.newPage()));
    await Promise.all(phones.map(async (phone, index) => {
      await openMenu(phone, table);
      await seededItemCard(phone).getByRole("button", { name: "Add to Order" }).click();
      await phone.getByRole("radio", { name: /Iced/ }).check();
      await phone.getByLabel("Note for this item").fill(`Draft ${index + 1}`);
      await phone.getByRole("button", { name: /^Add to cart/ }).click();
      await phone.getByRole("button", { name: /View cart/ }).click();
      await expect(phone.getByTestId("cart-line")).toContainText(`Draft ${index + 1}`);
    }));

    async function submitTogether(conflictCode: string) {
      await Promise.all(phones.map(async (phone, index) => {
        await phone.getByRole("button", { name: "Review order" }).click();
        await phone.getByLabel("First name or nickname").fill(`Guest ${index + 1}`);
      }));
      const responses = await Promise.all(phones.map(async (phone) => {
        const [response] = await Promise.all([
          phone.waitForResponse((res) => res.url() === `${api}/tables/checkout` && res.request().method() === "POST"),
          phone.getByRole("button", { name: "Place order" }).click(),
        ]);
        return { status: response.status(), body: await response.json(), phone };
      }));
      const [placed, blocked] = responses.sort((a, b) => a.status - b.status);
      expect([placed.status, blocked.status]).toEqual([201, 409]);
      expect(blocked.body.code).toBe(conflictCode);
      await expect(placed.phone.getByTestId("cart-line")).toHaveCount(0);
      await expect(blocked.phone.getByTestId("cart-line")).toHaveCount(1);
      return { placed, blocked };
    }

    const { placed: first } = await submitTogether("ORDER_AWAITING_CONFIRMATION");
    const initialOrder = first.body.data.order;
    expect(initialOrder.status).toBe("pending_confirmation");
    expect(first.body.data.summary).toMatchObject({ ordersUsed: 1, ordersRemaining: 1 });
    const confirmed = await request.post(`${api}/staff/orders/${initialOrder.id}/confirm`, { headers: owner });
    expect(confirmed.status()).toBe(200);
    await first.phone.getByRole("button", { name: "Close cart" }).click();
    await seededItemCard(first.phone).getByRole("button", { name: "Add to Order" }).click();
    await first.phone.getByRole("radio", { name: /Hot/ }).check();
    await first.phone.getByRole("button", { name: /^Add to cart/ }).click();
    await first.phone.getByRole("button", { name: /View cart/ }).click();

    const { placed: last, blocked } = await submitTogether("ORDER_LIMIT_REACHED");
    expect(last.body.data.order.status).toBe("received");
    expect(last.body.data.summary).toMatchObject({ ordersUsed: 2, ordersRemaining: 0 });
    const history = await request.get(`${api}/tables/orders`, {
      headers: { "X-Table-Token": table.qrToken },
      params: { sessionId: initialOrder.tableSessionId },
    });
    expect(history.status()).toBe(200);
    const { orders, summary } = (await history.json()).data;
    expect(orders.map((order: { id: string }) => order.id).sort()).toEqual(
      [initialOrder.id, last.body.data.order.id].sort(),
    );
    expect(summary).toMatchObject({ ordersUsed: 2, ordersRemaining: 0 });

    const closed = await request.post(`${api}/staff/tables/${table.id}/close`, {
      headers: owner, data: { overrideUnpaid: true },
    });
    expect(closed.status()).toBe(200);
    await blocked.phone.reload();
    await expect(blocked.phone.getByRole("button", { name: "Reset this visit" })).toBeVisible();
    await expect(blocked.phone.getByTestId("cart-dock")).toHaveCount(0);
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});

test("an interrupted real placement is recovered after a same-tab reload", async ({ page, shop }) => {
  await openMenu(page, shop.table);
  await seededItemCard(page).getByRole("button", { name: "Add to Order" }).click();
  await page.getByRole("radio", { name: /Iced/ }).check();
  await page.getByRole("button", { name: /^Add to cart/ }).click();
  await page.getByRole("button", { name: /View cart/ }).click();
  await page.getByRole("button", { name: "Review order" }).click();
  await page.getByLabel("First name or nickname").fill("Recovery Guest");
  let orderNumber = "";
  let posts = 0;
  await page.route(`${api}/tables/checkout`, async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    posts++;
    const placed = await route.fetch();
    expect(placed.status()).toBe(201);
    orderNumber = (await placed.json()).data.order.orderNumber;
    await route.abort();
  });
  await page.getByRole("button", { name: "Place order" }).click();
  await expect(page.getByText(/Check its status before ordering again/)).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: /Check pending order/ }).click();
  await page.getByRole("button", { name: "Check order status" }).click();
  await expect(page.getByRole("heading", { name: `Order ${orderNumber}` })).toBeVisible();
  await expect(page.getByTestId("cart-dock")).toContainText("₱0.00");
  expect(posts).toBe(1);
});

test("live CORS, QR downloads, and public browsing with bad or inactive QR links", async ({
  page, request, shop,
}) => {
  const { table, owner } = shop;
  const cors = await request.fetch(`${api}/tables/checkout`, {
    method: "OPTIONS",
    headers: {
      Origin: customer,
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "x-table-token",
    },
  });
  expect(cors.ok()).toBe(true);
  expect(cors.headers()["access-control-allow-origin"]).toBe(customer);
  expect(cors.headers()["access-control-allow-headers"]).toMatch(/x-table-token/i);

  const [png, svg, print] = await Promise.all([
    request.get(`${api}/admin/tables/${table.id}/qr?format=png`, { headers: owner }),
    request.get(`${api}/admin/tables/${table.id}/qr?format=svg`, { headers: owner }),
    request.get(`${api}/admin/tables/qr-sheet`, { headers: owner }),
  ]);
  expect(png.status()).toBe(200);
  expect(png.headers()["content-type"]).toContain("image/png");
  expect(svg.status()).toBe(200);
  expect(print.status()).toBe(200);
  expect((await print.text()).includes(`data:image/svg+xml;base64,${(await svg.body()).toString("base64")}`)).toBe(true);

  const inactive = await request.patch(`${api}/admin/tables/${table.id}`, {
    headers: owner,
    data: { active: false },
  });
  expect(inactive.status()).toBe(200);
  for (const link of [table.qrUrl, `${customer}/order#table=${randomBytes(32).toString("base64url")}`]) {
    await page.goto(link);
    await expect(page.getByText(/This table code is invalid or no longer active/)).toBeVisible();
    await page.getByRole("button", { name: "View menu" }).click();
    await expect(seededItemCard(page)).toBeVisible();
    await expect(seededItemCard(page).getByRole("button", { name: "Add to Order" })).toHaveCount(0);
  }
});

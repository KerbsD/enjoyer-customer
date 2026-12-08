# Enjoyer customer menu

Customer menu and QR ordering with per-tab drafts, shared table orders, live updates, and in-shop ordering. See the [customer roadmap](CUSTOMER_ROADMAP.md) for implementation phases and [verification](#verification) for checks.

## Local setup

Use Node.js 22 or newer (verified with Node 24). Run the Enjoyer API separately, then configure its `CORS_ORIGINS` with this frontend's origin. From this directory:

```bash
npm install
cp .env.example .env.local
npm run dev
```

The customer app runs at `http://localhost:3000` by default. `.env.example` points to the API at `http://localhost:4000`; change `NEXT_PUBLIC_API_URL` if your API uses a different origin. The admin normally runs at `http://localhost:3001`. Do not assign the API and customer app the same port.

Browse the menu at `/`. To test a table, create an active table in the admin app, use its QR code (or its local test token), and visit `/order#table=TOKEN`. The token is a credential: keep it out of logs, URLs beyond the QR fragment, and shared screenshots. For printed QR codes, configure the API's `CUSTOMER_URL` to the **actual deployed customer origin**; otherwise it may fall back to the admin `CLIENT_URL`. Do not distribute codes for live ordering until later roadmap phases are complete.

To add an item, tap **Add to Order**, choose any required options, then tap
**Add to cart**. **View cart** opens your draft in a right-side drawer; Escape
or the close button dismisses it. Adding, editing, removing and clearing
items updates the local total immediately, including during a connection
loss. Other phones cannot see or edit your draft. Notes are per item (up to
500 characters).

The menu, item dialog, and cart drawer open without animation.

The draft is saved in `sessionStorage` for the exact visit and is restored on
same-tab refresh. Switching tables, resetting, or an expired visit discards
the draft. If a visit ends, tap **Reset this visit** and scan the QR again.
Menu changes can flag unavailable items or options without removing them.

**Review order** fetches the API-confirmed total. Check the table,
customizations and prices, enter a first name or nickname, and confirm with
**Place order**. If prices change again, review the updated total before
placing. The draft clears only when the API confirms placement. The first
order waits for staff confirmation; pay at the counter when served.

If placement is interrupted, open **Check pending order → Check order
status**. The API returns the original receipt or confirms that the attempt
can no longer place an order. In the latter case your draft stays available
for a new review. Recovery works after a same-tab reload; neither the
nickname nor the QR credential is stored with the draft.

Open **Table orders** to see the current visit’s orders, payment status, total
and remaining allowance. Status updates live when connected, and **Refresh
orders** remains available. Orders can be cancelled before preparation;
cancelling does not put items back into the cart. For later changes, ask staff.

If the Owner enables an ordering network, guests outside the approved network
can still browse. They must connect to the café’s guest Wi-Fi and tap **Try
again** to open or resume their visit.

This frontend needs the [local-draft checkout API](../api/README.md#checkout-from-a-local-draft).
Run the API migrations before starting it. Migration `0008_checkout_attempts.sql`
enables recovery; `0009_remove_shared_carts.sql` retires the old shared-cart tables.

For local phone testing, set `NEXT_PUBLIC_API_URL` to the PC's LAN API URL
in `.env.local` and, if Next.js blocks dev assets, set `NEXT_DEV_ORIGIN_HOST`
to the PC's LAN IP without a scheme or port. Restart with
`npm run dev -- --hostname 0.0.0.0` and allow the LAN customer origin in API CORS.

## Verification

Checks: `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, `npm run test:e2e`, and `npm audit --audit-level=high`. The mocked browser suite requires Chromium (`npx playwright install chromium` once). It builds and starts its own server on port 3103 and intercepts calls to `http://localhost:4000`.

`npm run test:live` exercises the running customer app and API. Use a disposable database with the API migrations and seed menu applied, a test Owner account, an open shop, and an ordering network that allows this browser (or is disabled in the test database). Configure the customer frontend's `NEXT_PUBLIC_API_URL`, the API's `CUSTOMER_URL`, and the API's `CORS_ORIGINS` for those running origins. Set these shell environment variables before running:

| Variable | Value |
| --- | --- |
| `LIVE_DISPOSABLE` | `1` to explicitly allow writes in the disposable environment |
| `LIVE_API_URL` | Running API origin |
| `LIVE_CUSTOMER_URL` | Running customer origin |
| `LIVE_API_OWNER_EMAIL`, `LIVE_API_OWNER_PASSWORD` | Credentials for the disposable Owner account |

The live suite creates its own tables and orders. It verifies that separate
browser drafts cause no API cart requests and that placed orders stay shared.
It also checks that simultaneous checkouts respect first-order confirmation
and the last available slot, that staff receive the handoff name and item notes,
and that a lost placement response can be resolved after a same-tab reload.
It closes its visits and deactivates its tables at the end; test order history
is retained. It does not capture traces, screenshots or video. See the
[Phase 10 release checks](CUSTOMER_ROADMAP.md#phase-10--cutover-cleanup-and-release-sign-off)
for on-device and deployment verification.

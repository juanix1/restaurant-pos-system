# Serviceflow — Restaurant POS

A restaurant point-of-sale and service workflow for outlets, menus, dining tables, waiter orders, kitchen progression, billing and receipts.

## Current capabilities
- Neon Auth sign-in and server-side JWT verification.
- Tenant-scoped outlets, menu items, tables and orders.
- Dining-table creation with database-generated, table-specific QR tokens.
- Public customer menu opened from a table QR code.
- QR orders validated against available items at that table's outlet.
- Waiter/counter order creation and a queue for submitted, accepted, preparing and ready orders.
- Controlled order progression through accepted, preparing, ready and served.
- Table occupancy updates and order event records.
- Bill creation from served orders using saved item snapshots.
- Full or partial cash payment recording and outstanding-balance calculation.
- Table moves to cleaning after full settlement.
- Recent bills, receipt preview and browser printing.
- Per-table QR throttle: up to eight QR-originated orders per rolling minute; excess submissions receive HTTP 429.

## QR-to-kitchen workflow
1. Each table has its own QR token.
2. A guest scans it and sees the menu for that table's outlet.
3. The guest selects items and quantities and submits.
4. The order appears as submitted in the waiter queue.
5. A waiter accepts it; authorised staff progress it through preparation and service.
6. Staff create the bill and record cash settlement.
7. A receipt can be previewed and printed.

QR submission does not charge the guest or claim a WhatsApp message was sent.

## Roles and security
Role checks distinguish owners/managers, waiters/cashiers and kitchen staff for relevant actions. Protected routes verify Neon Auth JWTs and scope data to the user's organisation. Multiple organisation memberships fail closed with HTTP 409 pending an explicit selector.

The public QR endpoint has a per-table throttle, but not IP-based or global edge rate limiting. Add those controls before broad public production exposure.

## Technology
React, TypeScript, Vite, serverless TypeScript API routes, Neon Postgres and Neon Auth. PostgreSQL row locks and transactional CTEs support table/order/bill consistency.

## Local development
Requirements: Node.js 22+ and npm.

```bash
git clone https://github.com/juanix1/restaurant-pos-system.git
cd restaurant-pos-system
npm install
npm run dev
npm run build
```

## Environment variables
- `VITE_NEON_AUTH_URL` — browser-facing Neon Auth endpoint.
- `DATABASE_URL` — server-only Neon Postgres connection string.
- `NEON_AUTH_JWKS_URL` — token verification JWKS URL.
- `NEON_AUTH_ISSUER` — expected JWT issuer.

Use this project's dedicated Neon development branch. Keep database credentials server-side.

## API overview
- `POST /api/create-record` — create supported outlet/menu records.
- `POST /api/create-table` — create a table and QR token.
- `GET /api/public-menu?table=...` — public menu for a table token.
- `POST /api/submit-qr-order` — submit a customer QR order.
- `POST /api/create-order` — create a waiter/counter order.
- `POST /api/update-order-status` — progress an order through permitted states.
- `POST /api/create-bill` — create a bill for a served order.
- `POST /api/record-bill-payment` — record confirmed cash payment.
- `GET /api/receipt?bill_id=...` — retrieve a tenant-scoped receipt.

Protected routes require a valid bearer token and role/tenant checks. Public menu and QR submission use the table token.

## Verification and limitations
The development branch passed TypeScript/Vite build checks. Selected SQL query plans were checked. This is not live authenticated browser testing, payment-provider testing or production monitoring.

## Planned work
M-Pesa/card payments with verified callbacks; WhatsApp receipt delivery and status webhook; IP/global QR abuse protection; configurable taxes/service charges and split bills; receipt numbering/branding; organisation selector; automated tenant-isolation tests and end-to-end workflow testing.

## Project status
Active development on `development`. No live payment or WhatsApp integration is claimed; deployment is pending.

## Workspace selection and automated checks

After sign-in, the application loads the user's workspace memberships and displays a workspace selector with each workspace name and role. Protected interface requests send the active workspace in the `x-workspace-id` header. Protected API handlers verify the bearer token, require exactly one membership matching the selected workspace, and use the verified membership scope for tenant-owned data operations. Missing or non-member workspace selections fail closed.

GitHub Actions runs on pushes to `development` and pull requests targeting `development`. It runs the workspace security regression checks, the TypeScript/Vite production build, and a local built-application HTTP smoke test. These automated checks do not replace authenticated end-to-end tests against a live Neon database.

## Payments and customer receipts

- Bills can be settled by an authorised cashier with a recorded cash payment.
- M-Pesa STK Push is implemented through the shared `POST /api/billing?action=mpesa-stk` handler. It remains disabled until the Safaricom Daraja consumer key, consumer secret, shortcode, passkey, and environment are configured in Vercel.
- Safaricom callbacks use the token-protected `/api/billing?action=mpesa-callback` URL. A bill is updated only when the callback matches a pending checkout request, merchant request, amount, and customer phone number.
- When a bill is fully paid and a customer WhatsApp number is present, the system queues a receipt and sends it through WhatsApp Cloud API when `WHATSAPP_PHONE_NUMBER_ID` and `WHATSAPP_ACCESS_TOKEN` are configured. Without Meta credentials, the receipt remains queued; no delivery is claimed.
- Keep all provider secrets server-side. Never commit live credentials or add a `VITE_` prefix to them.

Required provider variables are listed in `.env.example`. The callback URL also needs to be registered with the Daraja application before live STK payments can work.

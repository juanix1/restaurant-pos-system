# Development database inventory

**Environment:** Neon development branch `restaurant-pos-system-dev`  
**Database:** `neondb`  
**Status:** Existing schema inspected; no schema changes made during this inventory.

## Existing application tables

- `audit_events`
- `bill_orders`
- `bill_payments`
- `bills`
- `dining_tables`
- `memberships`
- `menu_items`
- `order_events`
- `order_items`
- `organisations`
- `outlets`
- `restaurant_orders`
- `whatsapp_receipts`

## Membership roles observed

`owner`, `manager`, `waiter`, `kitchen`, `cashier`.

## Verified order model details

- `restaurant_orders` has an outlet, optional dining table, order number, source, customer name, WhatsApp number, status, and creation timestamp.
- Sources currently constrained to `qr`, `waiter`, `counter`, `delivery`.
- Statuses currently constrained to `submitted`, `accepted`, `preparing`, `ready`, `served`, `partially_paid`, `paid`, `cancelled`.
- The order table has foreign keys to `outlets` and `dining_tables`, plus an index on `(table_id, status)`.

## Baseline notes

- The schema provides a starting point for table QR ordering, waiter acceptance, kitchen progression, bill settlement, and WhatsApp receipts.
- Payment-provider webhooks, actual WhatsApp delivery, and table-release rules still require implementation and verification; their presence must not be inferred from table names.
- Managed Auth tables live in `neon_auth`; do not manually alter them.
- This is an observed baseline, not a migration. Make future changes additive and versioned.

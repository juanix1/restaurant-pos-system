# Restaurant POS — Technical Architecture

## Architecture decision
Standalone React + Vite + TypeScript frontend, Supabase Auth/PostgreSQL, and server-side Edge Functions for privileged workflows. Dedicated Supabase and Vercel projects.

## Application modules
Restaurant setup and staff; menu and modifiers; floor/table management; order entry; kitchen display/tickets; bill settlement and split bills; shifts and reports.

## Core data domains
Organisations, memberships/roles, outlets, dining_areas, tables, menu_categories, menu_items, modifiers, orders, order_items, order_events, kitchen_tickets, bills, bill_payments, shifts, and audit_events.

## Key rules
- Keep an immutable order event history for status changes and kitchen routing.
- A table may have multiple orders only if the configured service workflow permits it.
- Split bills allocate line items or amounts without duplicating revenue.
- Prices and tax/service-charge calculations are snapshotted on order lines at sale time.
- Kitchen staff see only operational order information they need.
- Tenant and outlet access is enforced by RLS and server-side validation.

## Integrations
Kitchen display in browser first; printer support through browser print. Delivery-platform and payment-provider integrations are later adapters, not hard-coded dependencies.

## Quality gates
Test order state transitions, voids, transfers, split/combined bills, duplicate payment submission, shift closeout, and outlet isolation.

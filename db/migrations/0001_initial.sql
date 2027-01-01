-- Initial domain schema. Applied only to the isolated development branch.
CREATE TABLE organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(trim(name)) > 0),
  slug text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE organization_members (
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id text NOT NULL,
  role text NOT NULL CHECK (role IN ('owner','admin','manager','staff','viewer')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('invited','active','suspended')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id,user_id)
);
CREATE TABLE audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  actor_user_id text,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_events_org_created_idx ON audit_events(organization_id,created_at DESC);

CREATE TABLE venues (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES organizations(id), name text NOT NULL, timezone text NOT NULL DEFAULT 'Africa/Nairobi');
CREATE TABLE dining_areas (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), venue_id uuid NOT NULL REFERENCES venues(id) ON DELETE CASCADE, name text NOT NULL);
CREATE TABLE dining_tables (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), venue_id uuid NOT NULL REFERENCES venues(id), area_id uuid REFERENCES dining_areas(id), table_number text NOT NULL, capacity integer NOT NULL DEFAULT 2 CHECK(capacity>0), status text NOT NULL DEFAULT 'available' CHECK(status IN ('available','occupied','reserved','cleaning')), UNIQUE(venue_id,table_number));
CREATE TABLE table_qr_tokens (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), table_id uuid NOT NULL UNIQUE REFERENCES dining_tables(id), token_hash text NOT NULL UNIQUE, active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE menu_categories (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), venue_id uuid NOT NULL REFERENCES venues(id), name text NOT NULL, sort_order integer NOT NULL DEFAULT 0);
CREATE TABLE menu_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), venue_id uuid NOT NULL REFERENCES venues(id), category_id uuid REFERENCES menu_categories(id), name text NOT NULL, description text, price numeric(14,2) NOT NULL CHECK(price>=0), available boolean NOT NULL DEFAULT true);
CREATE TABLE guest_sessions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), venue_id uuid NOT NULL REFERENCES venues(id), table_id uuid NOT NULL REFERENCES dining_tables(id), guest_name text, whatsapp_phone text, started_at timestamptz NOT NULL DEFAULT now(), ended_at timestamptz);
CREATE TABLE restaurant_orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), venue_id uuid NOT NULL REFERENCES venues(id), table_id uuid NOT NULL REFERENCES dining_tables(id), guest_session_id uuid REFERENCES guest_sessions(id), order_number text NOT NULL, channel text NOT NULL CHECK(channel IN ('qr','waiter','takeaway','delivery')), status text NOT NULL DEFAULT 'submitted' CHECK(status IN ('submitted','accepted','preparing','ready','delivered','cancelled','settled')), waiter_user_id text, accepted_at timestamptz, delivered_at timestamptz, subtotal numeric(14,2) NOT NULL DEFAULT 0, total numeric(14,2) NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(venue_id,order_number));
CREATE TABLE restaurant_order_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL REFERENCES restaurant_orders(id) ON DELETE CASCADE, menu_item_id uuid NOT NULL REFERENCES menu_items(id), quantity integer NOT NULL CHECK(quantity>0), unit_price numeric(14,2) NOT NULL CHECK(unit_price>=0), notes text);
CREATE TABLE kitchen_tickets (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL REFERENCES restaurant_orders(id), station text NOT NULL DEFAULT 'kitchen', status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','preparing','ready','served','cancelled')), created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE restaurant_payments (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL REFERENCES restaurant_orders(id), method text NOT NULL, amount numeric(14,2) NOT NULL CHECK(amount>0), provider_reference text, status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','confirmed','failed','refunded')), confirmed_by text, confirmed_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE receipt_deliveries (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL REFERENCES restaurant_orders(id), channel text NOT NULL DEFAULT 'whatsapp', destination text NOT NULL, provider_message_id text, status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','sent','failed')), sent_at timestamptz);
CREATE INDEX restaurant_orders_table_status_idx ON restaurant_orders(table_id,status);

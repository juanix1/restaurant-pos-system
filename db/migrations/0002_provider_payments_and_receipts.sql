ALTER TABLE public.bill_payments
  ADD COLUMN IF NOT EXISTS checkout_request_id text,
  ADD COLUMN IF NOT EXISTS merchant_request_id text,
  ADD COLUMN IF NOT EXISTS mpesa_receipt_number text,
  ADD COLUMN IF NOT EXISTS phone_number text,
  ADD COLUMN IF NOT EXISTS transaction_date timestamptz,
  ADD COLUMN IF NOT EXISTS callback_payload jsonb;

CREATE UNIQUE INDEX IF NOT EXISTS bill_payments_checkout_request_uq
  ON public.bill_payments(checkout_request_id)
  WHERE checkout_request_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS bill_payments_bill_status_idx
  ON public.bill_payments(bill_id, status, created_at);

ALTER TABLE public.whatsapp_receipts
  ADD COLUMN IF NOT EXISTS last_error text,
  ADD COLUMN IF NOT EXISTS sent_at timestamptz;

CREATE INDEX IF NOT EXISTS whatsapp_receipts_bill_created_idx
  ON public.whatsapp_receipts(bill_id, created_at DESC);

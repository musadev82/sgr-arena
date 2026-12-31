-- =========================================================
-- SGR ARENA: PARTNER REQUEST REGISTRATION FEES
-- - Adds immutable `payment_amount` column (in PKR) to
--   public.partner_requests:
--     * ads       -> Rs. 500
--     * affiliate -> Rs. 1,000
-- - Validates and enforces amounts server-side via both a
--   CHECK constraint and a BEFORE INSERT OR UPDATE trigger.
-- - Preserves all existing RLS policies and Super Admin
--   approval security.
-- =========================================================

-- 1. Add column if missing and backfill any existing rows.
alter table public.partner_requests
  add column if not exists payment_amount integer;

update public.partner_requests
set payment_amount = case
  when request_type = 'ads' then 500
  when request_type = 'affiliate' then 1000
end
where payment_amount is null;

alter table public.partner_requests
  alter column payment_amount set not null;

-- 2. Enforce valid fee per request type at the constraint level.
alter table public.partner_requests
  drop constraint if exists partner_requests_payment_amount_check;

alter table public.partner_requests
  add constraint partner_requests_payment_amount_check
  check (
    (request_type = 'ads' and payment_amount = 500)
    or (request_type = 'affiliate' and payment_amount = 1000)
  );

-- 3. Enforce canonical fee on insert (rejecting tampered values)
--    and make request_type & payment_amount immutable on update.
create or replace function public.enforce_partner_request_payment_amount()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  expected_amount integer;
begin
  expected_amount := case
    when new.request_type = 'ads' then 500
    when new.request_type = 'affiliate' then 1000
    else null
  end;

  if expected_amount is null then
    raise exception 'Invalid partner request type: %', new.request_type;
  end if;

  if tg_op = 'INSERT' then
    if new.payment_amount is not null and new.payment_amount <> expected_amount then
      raise exception 'Invalid payment amount for % request. Expected Rs. %.', new.request_type, expected_amount;
    end if;
    new.payment_amount := expected_amount;
  elsif tg_op = 'UPDATE' then
    if new.request_type is distinct from old.request_type then
      raise exception 'Partner request type cannot be changed.';
    end if;
    if new.payment_amount is distinct from old.payment_amount then
      raise exception 'Payment amount cannot be modified.';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists enforce_partner_request_payment_amount
  on public.partner_requests;

create trigger enforce_partner_request_payment_amount
  before insert or update on public.partner_requests
  for each row
  execute function public.enforce_partner_request_payment_amount();

-- 4. Keep column-level privileges unchanged: users can SELECT/INSERT
--    (payment_amount is enforced server-side) and cannot UPDATE it.
revoke update (payment_amount) on public.partner_requests from anon, authenticated;

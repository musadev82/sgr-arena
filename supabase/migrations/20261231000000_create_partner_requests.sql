-- =========================================================
-- SGR ARENA: ADS & AFFILIATE PARTNER REQUESTS
-- - Approved business accounts can submit requests for Ads
--   or Affiliate Marketing along with business details and
--   a payment screenshot stored in the private
--   'partner-proofs' bucket.
-- - Only Super Admins can approve or decline requests.
-- - Approved requests grant partner badge status on the
--   business user's profile.
-- =========================================================

-- 1. Preflight check for required existing objects.
do $preflight$
begin
  if to_regclass('auth.users') is null
     or to_regclass('public.user_registrations') is null
     or to_regclass('storage.buckets') is null
     or to_regclass('storage.objects') is null
     or to_regprocedure('public.is_super_admin()') is null
     or to_regprocedure('auth.uid()') is null
     or to_regprocedure('storage.foldername(text)') is null
  then
    raise exception
      'Required Supabase Auth, Storage, or registration objects are missing.';
  end if;

  if exists (
    select 1
    from storage.buckets
    where id = 'partner-proofs'
      and (
        public is distinct from false
        or file_size_limit is distinct from 5242880
        or allowed_mime_types is distinct from
          array['image/jpeg', 'image/png', 'image/webp']::text[]
      )
  ) then
    raise exception
      'The partner-proofs bucket already exists with different settings. Review it before proceeding.';
  end if;
end;
$preflight$;

-- 2. Partner requests table.
create table if not exists public.partner_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  request_type text not null
    check (request_type in ('ads', 'affiliate')),
  business_name text not null,
  contact_email text not null,
  phone_number text,
  business_website text,
  business_information text not null,
  payment_screenshot_path text not null,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected')),
  submitted_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users (id) on delete set null,
  admin_note text
);

create index if not exists partner_requests_type_status_submitted_idx
  on public.partner_requests (request_type, status, submitted_at desc);

create index if not exists partner_requests_user_id_idx
  on public.partner_requests (user_id, submitted_at desc);

-- Prevent duplicate pending or approved requests of the same type per user,
-- while allowing resubmission after a rejected request.
create unique index if not exists partner_requests_active_unique_idx
  on public.partner_requests (user_id, request_type)
  where status in ('pending', 'approved');

-- 3. Protect review fields & require valid proof screenshot before approval.
create or replace function public.protect_partner_request_review_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status is distinct from old.status
     or new.reviewed_at is distinct from old.reviewed_at
     or new.reviewed_by is distinct from old.reviewed_by
     or new.admin_note is distinct from old.admin_note
  then
    if current_user not in ('postgres', 'service_role') and not public.is_super_admin() then
      raise exception 'Only a Super Admin can change partner request review fields.';
    end if;
  end if;

  if old.status <> 'approved'
     and new.status = 'approved'
     and (
       new.payment_screenshot_path is null
       or new.payment_screenshot_path not like old.user_id::text || '/%'
       or not exists (
         select 1
         from storage.objects
         where storage.objects.bucket_id = 'partner-proofs'
           and storage.objects.name = new.payment_screenshot_path
       )
     )
  then
    raise exception 'A valid payment screenshot is required to approve this partner request.';
  end if;

  return new;
end;
$$;

drop trigger if exists protect_partner_request_review_fields
  on public.partner_requests;

create trigger protect_partner_request_review_fields
  before update on public.partner_requests
  for each row
  execute function public.protect_partner_request_review_fields();

-- 4. Enable table RLS and configure least-privilege grants.
alter table public.partner_requests enable row level security;

revoke all on public.partner_requests from anon, authenticated;

grant select, insert on public.partner_requests to authenticated;

grant update (
  status,
  reviewed_at,
  reviewed_by,
  admin_note
) on public.partner_requests to authenticated;

drop policy if exists partner_requests_read_owner_or_admin
  on public.partner_requests;

create policy partner_requests_read_owner_or_admin
  on public.partner_requests
  for select
  to authenticated
  using (
    auth.uid() = user_id
    or public.is_super_admin()
  );

drop policy if exists partner_requests_owner_insert
  on public.partner_requests;

create policy partner_requests_owner_insert
  on public.partner_requests
  for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and status = 'pending'
    and reviewed_at is null
    and reviewed_by is null
    and admin_note is null
    and exists (
      select 1
      from public.user_registrations
      where user_registrations.user_id = auth.uid()
        and user_registrations.registration_type = 'business'
        and user_registrations.status = 'approved'
    )
    and payment_screenshot_path like auth.uid()::text || '/%'
    and array_length(storage.foldername(payment_screenshot_path), 1) = 1
    and (storage.foldername(payment_screenshot_path))[1] = auth.uid()::text
    and exists (
      select 1
      from storage.objects
      where storage.objects.bucket_id = 'partner-proofs'
        and storage.objects.name = payment_screenshot_path
    )
  );

drop policy if exists partner_requests_admin_review
  on public.partner_requests;

create policy partner_requests_admin_review
  on public.partner_requests
  for update
  to authenticated
  using (public.is_super_admin())
  with check (public.is_super_admin());

-- 5. Create private storage bucket for ads & affiliate payment screenshots.
insert into storage.buckets (
  id, name, public, file_size_limit, allowed_mime_types
)
values (
  'partner-proofs',
  'partner-proofs',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do nothing;

drop policy if exists partner_proofs_owner_or_admin_read
  on storage.objects;

create policy partner_proofs_owner_or_admin_read
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'partner-proofs'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or public.is_super_admin()
    )
  );

drop policy if exists partner_proofs_owner_insert
  on storage.objects;

create policy partner_proofs_owner_insert
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'partner-proofs'
    and array_length(storage.foldername(name), 1) = 1
    and (storage.foldername(name))[1] = auth.uid()::text
    and exists (
      select 1
      from public.user_registrations
      where user_registrations.user_id = auth.uid()
        and user_registrations.registration_type = 'business'
        and user_registrations.status = 'approved'
    )
  );

drop policy if exists partner_proofs_owner_delete
  on storage.objects;

create policy partner_proofs_owner_delete
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'partner-proofs'
    and (storage.foldername(name))[1] = auth.uid()::text
    and not exists (
      select 1
      from public.partner_requests
      where partner_requests.payment_screenshot_path = name
    )
  );

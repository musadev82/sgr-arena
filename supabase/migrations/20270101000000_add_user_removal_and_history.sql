-- =========================================================
-- SGR ARENA: SAFE USER REMOVAL & USER HISTORY ARCHIVE
-- - Adds soft-removal columns to public.user_registrations
--   without dropping or altering existing data.
-- - Adds immutable public.user_history_events audit table
--   (Super Admin SELECT only).
-- - Extends public.partner_requests status to include
--   'revoked' so removed business accounts lose active
--   Ads / Affiliate Partner status while keeping full
--   payment and request history.
-- - Provides Super Admin-only SECURITY DEFINER RPCs:
--     * public.admin_remove_user(uuid, text)
--     * public.admin_reactivate_user(uuid)
-- - Blocks self-removal and removal of super_admin users.
-- - Ensures removed users cannot regain access via ordinary
--   login, email sync, or profile updates.
-- =========================================================

-- 1. Extend public.user_registrations status constraint to allow 'removed'.
do $status_constraint$
declare
  existing_constraint text;
begin
  select c.conname
    into existing_constraint
  from pg_constraint c
  join pg_class t on t.oid = c.conrelid
  join pg_namespace n on n.oid = t.relnamespace
  where n.nspname = 'public'
    and t.relname = 'user_registrations'
    and c.contype = 'c'
    and pg_get_constraintdef(c.oid) ilike '%status%'
    and pg_get_constraintdef(c.oid) ilike '%pending%'
    and pg_get_constraintdef(c.oid) ilike '%approved%'
    and pg_get_constraintdef(c.oid) ilike '%rejected%';

  if existing_constraint is not null then
    execute format('alter table public.user_registrations drop constraint %I', existing_constraint);
  end if;
end;
$status_constraint$;

alter table public.user_registrations
  add constraint user_registrations_status_check
  check (status in ('pending', 'approved', 'rejected', 'removed'));

-- 2. Add soft-removal / history columns to public.user_registrations.
alter table public.user_registrations
  add column if not exists previous_status text,
  add column if not exists removed_at timestamptz,
  add column if not exists removed_by uuid references auth.users (id) on delete set null,
  add column if not exists removed_by_email text,
  add column if not exists removal_reason text,
  add column if not exists reactivated_at timestamptz,
  add column if not exists reactivated_by uuid references auth.users (id) on delete set null;

alter table public.user_registrations
  drop constraint if exists user_registrations_previous_status_check;

alter table public.user_registrations
  add constraint user_registrations_previous_status_check
  check (
    previous_status is null
    or previous_status in ('pending', 'approved', 'rejected')
  );

create index if not exists user_registrations_status_removed_at_idx
  on public.user_registrations (status, removed_at desc);

-- Ensure ordinary users cannot directly modify removal/history columns.
revoke update (
  previous_status,
  removed_at,
  removed_by,
  removed_by_email,
  removal_reason,
  reactivated_at,
  reactivated_by
) on public.user_registrations from anon, authenticated;

-- 3. Update protection trigger on public.user_registrations.
create or replace function public.protect_registration_review_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status is distinct from old.status
     or new.reviewed_at is distinct from old.reviewed_at
     or new.reviewed_by is distinct from old.reviewed_by
     or new.admin_note is distinct from old.admin_note
     or new.previous_status is distinct from old.previous_status
     or new.removed_at is distinct from old.removed_at
     or new.removed_by is distinct from old.removed_by
     or new.removed_by_email is distinct from old.removed_by_email
     or new.removal_reason is distinct from old.removal_reason
     or new.reactivated_at is distinct from old.reactivated_at
     or new.reactivated_by is distinct from old.reactivated_by
  then
    if current_user not in ('postgres', 'service_role') and not public.is_super_admin() then
      raise exception 'Only a Super Admin can change registration review or removal fields.';
    end if;
  end if;

  if old.status = 'removed'
     and new.status is distinct from 'removed'
     and current_user not in ('postgres', 'service_role')
     and not public.is_super_admin()
  then
    raise exception 'Removed accounts can only be reactivated by a Super Admin.';
  end if;

  if old.registration_type = 'business'
     and old.status <> 'approved'
     and new.status = 'approved'
     and (
       new.payment_screenshot_path is null
       or new.payment_screenshot_path not like old.user_id::text || '/%'
       or not exists (
         select 1
         from storage.objects
         where storage.objects.bucket_id = 'registration-proofs'
           and storage.objects.name = new.payment_screenshot_path
       )
     )
  then
    raise exception 'A valid payment screenshot is required to approve a business registration.';
  end if;

  return new;
end;
$$;

-- 4. Keep email verification sync from ever restoring a removed account.
create or replace function public.sync_registration_email_verification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.email_confirmed_at is null then
    return new;
  end if;

  update public.user_registrations
  set
    email_verified_at = new.email_confirmed_at,
    status = case
      when registration_type = 'personal' and status = 'pending' then 'approved'
      else status
    end
  where user_id = new.id
    and status <> 'removed'
    and (
      email_verified_at is distinct from new.email_confirmed_at
      or (registration_type = 'personal' and status = 'pending')
    );

  return new;
end;
$$;

-- 5. Extend public.partner_requests status constraint to allow 'revoked'
--    (so removed business accounts lose active partner badges without
--    deleting any request or payment proof records).
do $partner_status_constraint$
declare
  existing_constraint text;
begin
  if to_regclass('public.partner_requests') is not null then
    select c.conname
      into existing_constraint
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'partner_requests'
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ilike '%status%'
      and pg_get_constraintdef(c.oid) ilike '%pending%'
      and pg_get_constraintdef(c.oid) ilike '%approved%'
      and pg_get_constraintdef(c.oid) ilike '%rejected%';

    if existing_constraint is not null then
      execute format('alter table public.partner_requests drop constraint %I', existing_constraint);
    end if;

    alter table public.partner_requests
      add constraint partner_requests_status_check
      check (status in ('pending', 'approved', 'rejected', 'revoked'));

    alter table public.partner_requests
      add column if not exists revoked_at timestamptz,
      add column if not exists revoked_by uuid references auth.users (id) on delete set null;
  end if;
end;
$partner_status_constraint$;

-- 6. Immutable User History audit events table (Super Admin read-only).
create table if not exists public.user_history_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  action text not null check (action in ('removed', 'reactivated')),
  user_name text,
  user_email text not null,
  registration_type text not null check (registration_type in ('personal', 'business')),
  previous_status text,
  new_status text not null,
  performed_by uuid references auth.users (id) on delete set null,
  performed_by_email text,
  reason text,
  performed_at timestamptz not null default now()
);

create index if not exists user_history_events_performed_at_idx
  on public.user_history_events (performed_at desc);

create index if not exists user_history_events_user_id_idx
  on public.user_history_events (user_id, performed_at desc);

alter table public.user_history_events enable row level security;

revoke all on public.user_history_events from anon, authenticated;
grant select on public.user_history_events to authenticated;

drop policy if exists user_history_events_admin_read
  on public.user_history_events;

create policy user_history_events_admin_read
  on public.user_history_events
  for select
  to authenticated
  using (public.is_super_admin());

-- 7. Explicitly ensure removed users are blocked by member access check.
create or replace function public.has_approved_registration()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    public.is_super_admin()
    or (
      auth.uid() is not null
      and (
        not exists (
          select 1
          from public.user_registrations
          where user_registrations.user_id = auth.uid()
        )
        or exists (
          select 1
          from public.user_registrations
          where user_registrations.user_id = auth.uid()
            and user_registrations.status = 'approved'
        )
      )
    );
$$;

-- 8. Super Admin RPC: safely archive/remove a Personal or Business account.
create or replace function public.admin_remove_user(
  target_user_id uuid,
  removal_reason_input text default null
)
returns public.user_registrations
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid;
  actor_email text;
  target_role text;
  reg_row public.user_registrations;
  cleaned_reason text;
begin
  if not public.is_super_admin() then
    raise exception 'Only a Super Admin can remove user accounts.';
  end if;

  actor_id := auth.uid();
  actor_email := auth.jwt() ->> 'email';

  if target_user_id is null then
    raise exception 'Target user ID is required.';
  end if;

  if target_user_id = actor_id then
    raise exception 'You cannot remove your own Super Admin account.';
  end if;

  select raw_app_meta_data ->> 'role'
    into target_role
  from auth.users
  where id = target_user_id;

  if target_role = 'super_admin' then
    raise exception 'Super Admin accounts cannot be removed.';
  end if;

  select *
    into reg_row
  from public.user_registrations
  where user_id = target_user_id
  for update;

  if not found then
    raise exception 'User registration record was not found.';
  end if;

  if reg_row.status = 'removed' then
    raise exception 'This user account has already been removed.';
  end if;

  cleaned_reason := nullif(trim(coalesce(removal_reason_input, '')), '');

  update public.user_registrations
  set
    previous_status = reg_row.status,
    status = 'removed',
    removed_at = now(),
    removed_by = actor_id,
    removed_by_email = actor_email,
    removal_reason = cleaned_reason
  where user_id = target_user_id
  returning * into reg_row;

  -- Revoke active/pending Ads & Affiliate partner privileges without deleting history.
  if to_regclass('public.partner_requests') is not null then
    update public.partner_requests
    set
      status = 'revoked',
      revoked_at = now(),
      revoked_by = actor_id,
      admin_note = case
        when cleaned_reason is not null
          then 'Revoked due to account removal: ' || cleaned_reason
        else 'Revoked due to account removal by Super Admin.'
      end
    where user_id = target_user_id
      and status in ('pending', 'approved');
  end if;

  insert into public.user_history_events (
    user_id,
    action,
    user_name,
    user_email,
    registration_type,
    previous_status,
    new_status,
    performed_by,
    performed_by_email,
    reason
  )
  values (
    target_user_id,
    'removed',
    coalesce(reg_row.business_name, reg_row.full_name, reg_row.email),
    reg_row.email,
    reg_row.registration_type,
    reg_row.previous_status,
    'removed',
    actor_id,
    actor_email,
    cleaned_reason
  );

  return reg_row;
end;
$$;

revoke all on function public.admin_remove_user(uuid, text) from public;
grant execute on function public.admin_remove_user(uuid, text) to authenticated;

-- 9. Super Admin RPC: safely reactivate a previously removed account.
--    Does NOT restore revoked partner approvals or badges.
create or replace function public.admin_reactivate_user(
  target_user_id uuid
)
returns public.user_registrations
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid;
  actor_email text;
  reg_row public.user_registrations;
  next_status text;
  has_proof boolean;
begin
  if not public.is_super_admin() then
    raise exception 'Only a Super Admin can reactivate user accounts.';
  end if;

  actor_id := auth.uid();
  actor_email := auth.jwt() ->> 'email';

  if target_user_id is null then
    raise exception 'Target user ID is required.';
  end if;

  select *
    into reg_row
  from public.user_registrations
  where user_id = target_user_id
  for update;

  if not found then
    raise exception 'User registration record was not found.';
  end if;

  if reg_row.status <> 'removed' then
    raise exception 'Only removed accounts can be reactivated.';
  end if;

  if reg_row.registration_type = 'personal' then
    next_status := 'approved';
  else
    has_proof := (
      reg_row.payment_screenshot_path is not null
      and reg_row.payment_screenshot_path like reg_row.user_id::text || '/%'
      and exists (
        select 1
        from storage.objects
        where storage.objects.bucket_id = 'registration-proofs'
          and storage.objects.name = reg_row.payment_screenshot_path
      )
    );
    if reg_row.previous_status = 'approved' and has_proof then
      next_status := 'approved';
    else
      next_status := 'pending';
    end if;
  end if;

  update public.user_registrations
  set
    status = next_status,
    reactivated_at = now(),
    reactivated_by = actor_id
  where user_id = target_user_id
  returning * into reg_row;

  insert into public.user_history_events (
    user_id,
    action,
    user_name,
    user_email,
    registration_type,
    previous_status,
    new_status,
    performed_by,
    performed_by_email,
    reason
  )
  values (
    target_user_id,
    'reactivated',
    coalesce(reg_row.business_name, reg_row.full_name, reg_row.email),
    reg_row.email,
    reg_row.registration_type,
    'removed',
    next_status,
    actor_id,
    actor_email,
    'Account reactivated by Super Admin. Previous partner badges were not restored.'
  );

  return reg_row;
end;
$$;

revoke all on function public.admin_reactivate_user(uuid) from public;
grant execute on function public.admin_reactivate_user(uuid) to authenticated;

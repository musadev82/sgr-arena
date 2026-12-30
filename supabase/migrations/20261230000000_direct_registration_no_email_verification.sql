-- =========================================================
-- SGR ARENA: DIRECT REGISTRATION (NO EMAIL CONFIRMATION)
-- - Personal accounts are activated immediately ('approved').
-- - Business accounts stay 'pending' until Super Admin approves
--   after verifying the uploaded payment screenshot.
-- - Email confirmation is no longer required for upload,
--   approval, or member access.
-- =========================================================

-- 1. Approve any existing personal accounts still waiting in 'pending'.
update public.user_registrations
set status = 'approved'
where registration_type = 'personal'
  and status = 'pending';

-- 2. Trigger: create registration row on signup.
--    Personal -> 'approved' immediately.
--    Business -> 'pending' until Super Admin approves.
create or replace function public.create_user_registration()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  selected_type text;
  selected_business_name text;
  selected_business_information text;
begin
  selected_type := new.raw_user_meta_data ->> 'registration_type';
  selected_business_name := nullif(trim(new.raw_user_meta_data ->> 'business_name'), '');
  selected_business_information := nullif(trim(new.raw_user_meta_data ->> 'business_information'), '');

  if selected_type is null and new.raw_app_meta_data ->> 'role' = 'super_admin' then
    return new;
  end if;

  if selected_type is null or selected_type not in ('personal', 'business') then
    raise exception 'A valid registration type is required.';
  end if;

  if selected_type = 'business'
     and (selected_business_name is null or selected_business_information is null)
  then
    raise exception 'Business name and business information are required.';
  end if;

  insert into public.user_registrations (
    user_id,
    full_name,
    email,
    registration_type,
    business_name,
    business_information,
    email_verified_at,
    status
  )
  values (
    new.id,
    nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
    coalesce(new.email, ''),
    selected_type,
    selected_business_name,
    selected_business_information,
    coalesce(new.email_confirmed_at, now()),
    case
      when selected_type = 'personal' then 'approved'
      else 'pending'
    end
  )
  on conflict (user_id) do nothing;

  return new;
end;
$$;

-- 3. Trigger: protect review fields & keep screenshot requirement for business approval,
--    but remove the email_verified_at requirement.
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
  then
    if current_user not in ('postgres', 'service_role') and not public.is_super_admin() then
      raise exception 'Only a Super Admin can change registration review fields.';
    end if;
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

-- 4. Storage RLS: allow pending business owners to upload payment proof without email verification.
drop policy if exists registration_proofs_owner_insert
  on storage.objects;

create policy registration_proofs_owner_insert
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'registration-proofs'
    and array_length(storage.foldername(name), 1) = 1
    and (storage.foldername(name))[1] = auth.uid()::text
    and exists (
      select 1
      from public.user_registrations
      where user_id = auth.uid()
        and registration_type = 'business'
        and status = 'pending'
    )
  );

-- 5. Member access helper: do not require auth.users.email_confirmed_at.
--    Personal (approved) and legacy users (no row) have access.
--    Business accounts stay blocked while 'pending' or 'rejected'.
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

revoke all on function public.has_approved_registration() from public;
grant execute on function public.has_approved_registration() to authenticated;

-- Add account types without changing existing registration statuses or proof paths.
alter table public.user_registrations
  add column registration_type text,
  add column business_name text,
  add column business_information text,
  add column email_verified_at timestamptz;

alter table public.user_registrations
  alter column full_name drop not null;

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
     and new.email_verified_at is null
  then
    raise exception 'Business email must be verified before approval.';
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

-- Populate email verification before using it to classify legacy registrations.
update public.user_registrations as registrations
set email_verified_at = users.email_confirmed_at
from auth.users as users
where registrations.user_id = users.id
  and registrations.email_verified_at is null
  and users.email_confirmed_at is not null;

-- Classify verified, pending legacy rows without proof as Personal and approve them.
update public.user_registrations as registrations
set
  registration_type = case
    when registrations.status = 'pending'
      and registrations.payment_screenshot_path is null
      and registrations.email_verified_at is not null
      then 'personal'
    when registrations.status in ('pending', 'rejected')
      or registrations.payment_screenshot_path is not null
      then 'business'
    else 'personal'
  end,
  status = case
    when registrations.status = 'pending'
      and registrations.payment_screenshot_path is null
      and registrations.email_verified_at is not null
      then 'approved'
    else registrations.status
  end
where registrations.registration_type is null;

alter table public.user_registrations
  alter column registration_type set not null,
  add constraint user_registrations_registration_type_check
    check (registration_type in ('personal', 'business'));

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
    new.email_confirmed_at,
    case
      when selected_type = 'personal' and new.email_confirmed_at is not null then 'approved'
      else 'pending'
    end
  )
  on conflict (user_id) do nothing;

  return new;
end;
$$;

drop trigger if exists create_user_registration_after_signup on auth.users;
create trigger create_user_registration_after_signup
  after insert on auth.users
  for each row
  execute function public.create_user_registration();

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
    and (
      email_verified_at is distinct from new.email_confirmed_at
      or (registration_type = 'personal' and status = 'pending')
    );

  return new;
end;
$$;

drop trigger if exists sync_registration_email_verification on auth.users;
create trigger sync_registration_email_verification
  after insert or update of email_confirmed_at on auth.users
  for each row
  execute function public.sync_registration_email_verification();

drop trigger if exists protect_registration_review_fields
  on public.user_registrations;
create trigger protect_registration_review_fields
  before update on public.user_registrations
  for each row
  execute function public.protect_registration_review_fields();

drop policy if exists user_registrations_owner_upload_path
  on public.user_registrations;
create policy user_registrations_owner_upload_path
  on public.user_registrations
  for update
  to authenticated
  using (
    auth.uid() = user_id
    and registration_type = 'business'
    and status = 'pending'
  )
  with check (
    auth.uid() = user_id
    and registration_type = 'business'
    and status = 'pending'
    and (
      payment_screenshot_path is null
      or (
        payment_screenshot_path like auth.uid()::text || '/%'
        and array_length(storage.foldername(payment_screenshot_path), 1) = 1
        and (storage.foldername(payment_screenshot_path))[1] = auth.uid()::text
        and exists (
          select 1
          from storage.objects
          where storage.objects.bucket_id = 'registration-proofs'
            and storage.objects.name = payment_screenshot_path
        )
      )
    )
  );

drop policy if exists user_registrations_admin_review
  on public.user_registrations;
create policy user_registrations_admin_review
  on public.user_registrations
  for update
  to authenticated
  using (public.is_super_admin())
  with check (public.is_super_admin());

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
        and email_verified_at is not null
    )
  );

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
      and exists (
        select 1
        from auth.users
        where auth.users.id = auth.uid()
          and auth.users.email_confirmed_at is not null
      )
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

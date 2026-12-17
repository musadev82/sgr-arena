
-- =========================================================
-- SGR ARENA: REGISTRATION APPROVAL WORKFLOW
-- Existing users without registration records remain approved.
-- New users are pending until reviewed by a Super Admin.
-- =========================================================

-- 1. Check required existing objects before making changes.
do $preflight$
begin
  if to_regclass('auth.users') is null
     or to_regclass('public.blog_posts') is null
     or to_regclass('public.blog_images') is null
     or to_regclass('public.blog_comments') is null
     or to_regclass('public.community_questions') is null
     or to_regclass('public.community_replies') is null
     or to_regclass('public.community_votes') is null
     or to_regclass('storage.buckets') is null
     or to_regclass('storage.objects') is null
     or to_regprocedure('public.is_blog_owner(uuid)') is null
     or to_regprocedure('auth.uid()') is null
     or to_regprocedure('auth.jwt()') is null
     or to_regprocedure('storage.foldername(text)') is null
  then
    raise exception
      'Required Supabase Auth, Storage, blog, or community objects are missing.';
  end if;

  if exists (
    select 1
    from storage.buckets
    where id = 'registration-proofs'
      and (
        public is distinct from false
        or file_size_limit is distinct from 5242880
        or allowed_mime_types is distinct from
          array['image/jpeg', 'image/png', 'image/webp']::text[]
      )
  ) then
    raise exception
      'The registration-proofs bucket already exists with different settings. Review it before proceeding.';
  end if;
end;
$preflight$;

-- 2. Registration table.
create table if not exists public.user_registrations (
  user_id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null,
  email text not null,
  payment_screenshot_path text,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected')),
  submitted_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users (id) on delete set null,
  admin_note text
);

create index if not exists user_registrations_status_submitted_at_idx
  on public.user_registrations (status, submitted_at desc);

-- 3. Super Admin check.
create or replace function public.is_super_admin()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(
    auth.jwt() -> 'app_metadata' ->> 'role' = 'super_admin',
    false
  );
$$;

-- 4. Create a pending registration for every new signup.
create or replace function public.create_user_registration()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.user_registrations (
    user_id, full_name, email, status
  )
  values (
    new.id,
    coalesce(
      nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
      nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
      'SGR Arena User'
    ),
    coalesce(new.email, ''),
    'pending'
  )
  on conflict (user_id) do nothing;

  return new;
end;
$$;

drop trigger if exists create_user_registration_after_signup
  on auth.users;

create trigger create_user_registration_after_signup
  after insert on auth.users
  for each row
  execute function public.create_user_registration();

-- IMPORTANT:
-- There is intentionally NO backfill of existing users.
-- Existing users without a registration row are treated as approved.

-- 5. Protect review fields from ordinary users.
create or replace function public.protect_registration_review_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not public.is_super_admin() then
    if new.status is distinct from old.status
       or new.reviewed_at is distinct from old.reviewed_at
       or new.reviewed_by is distinct from old.reviewed_by
       or new.admin_note is distinct from old.admin_note
    then
      raise exception 'Only a Super Admin can change registration review fields.';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists protect_registration_review_fields
  on public.user_registrations;

create trigger protect_registration_review_fields
  before update on public.user_registrations
  for each row
  execute function public.protect_registration_review_fields();

-- 6. Enable registration table security.
alter table public.user_registrations enable row level security;

revoke all on public.user_registrations from anon, authenticated;

grant select on public.user_registrations to authenticated;

grant update (
  payment_screenshot_path,
  status,
  reviewed_at,
  reviewed_by,
  admin_note
) on public.user_registrations to authenticated;

drop policy if exists user_registrations_read_owner_or_admin
  on public.user_registrations;

create policy user_registrations_read_owner_or_admin
  on public.user_registrations
  for select
  to authenticated
  using (
    auth.uid() = user_id
    or public.is_super_admin()
  );

drop policy if exists user_registrations_owner_upload_path
  on public.user_registrations;

create policy user_registrations_owner_upload_path
  on public.user_registrations
  for update
  to authenticated
  using (
    auth.uid() = user_id
    and status = 'pending'
  )
  with check (
    auth.uid() = user_id
    and status = 'pending'
    and (
      payment_screenshot_path is null
      or payment_screenshot_path like auth.uid()::text || '/%'
    )
  );

drop policy if exists user_registrations_admin_review
  on public.user_registrations;

create policy user_registrations_admin_review
  on public.user_registrations
  for update
  to authenticated
  using (public.is_super_admin())
  with check (
    public.is_super_admin()
    and (
      status <> 'approved'
      or (
        payment_screenshot_path is not null
        and exists (
          select 1
          from storage.objects
          where storage.objects.bucket_id = 'registration-proofs'
            and storage.objects.name = payment_screenshot_path
        )
      )
    )
  );

-- 7. Create the private payment-proof storage bucket.
insert into storage.buckets (
  id, name, public, file_size_limit, allowed_mime_types
)
values (
  'registration-proofs',
  'registration-proofs',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do nothing;

drop policy if exists registration_proofs_owner_or_admin_read
  on storage.objects;

create policy registration_proofs_owner_or_admin_read
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'registration-proofs'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or public.is_super_admin()
    )
  );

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
        and status = 'pending'
    )
  );

-- 8. Approval check.
-- Existing users without a registration record remain approved.
create or replace function public.has_approved_registration()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    public.is_super_admin()
    or not exists (
      select 1
      from public.user_registrations
      where user_id = auth.uid()
    )
    or exists (
      select 1
      from public.user_registrations
      where user_id = auth.uid()
        and status = 'approved'
    );
$$;

revoke all on function public.has_approved_registration() from public;
grant execute on function public.has_approved_registration()
  to authenticated;

-- 9. Blog post permissions.
drop policy if exists blog_posts_authenticated_insert
  on public.blog_posts;

create policy blog_posts_authenticated_insert
  on public.blog_posts
  for insert
  to authenticated
  with check (
    auth.uid() = author_id
    and public.has_approved_registration()
  );

drop policy if exists blog_posts_authenticated_update
  on public.blog_posts;

create policy blog_posts_authenticated_update
  on public.blog_posts
  for update
  to authenticated
  using (
    auth.uid() = author_id
    and public.has_approved_registration()
  )
  with check (
    auth.uid() = author_id
    and public.has_approved_registration()
  );

drop policy if exists blog_posts_authenticated_delete
  on public.blog_posts;

create policy blog_posts_authenticated_delete
  on public.blog_posts
  for delete
  to authenticated
  using (
    auth.uid() = author_id
    and public.has_approved_registration()
  );

-- 10. Blog image permissions.
drop policy if exists blog_images_authenticated_insert
  on public.blog_images;

create policy blog_images_authenticated_insert
  on public.blog_images
  for insert
  to authenticated
  with check (
    public.is_blog_owner(blog_id)
    and public.has_approved_registration()
  );

drop policy if exists blog_images_authenticated_update
  on public.blog_images;

create policy blog_images_authenticated_update
  on public.blog_images
  for update
  to authenticated
  using (
    public.is_blog_owner(blog_id)
    and public.has_approved_registration()
  )
  with check (
    public.is_blog_owner(blog_id)
    and public.has_approved_registration()
  );

drop policy if exists blog_images_authenticated_delete
  on public.blog_images;

create policy blog_images_authenticated_delete
  on public.blog_images
  for delete
  to authenticated
  using (
    public.is_blog_owner(blog_id)
    and public.has_approved_registration()
  );

-- 11. Blog comment permissions.
drop policy if exists blog_comments_authenticated_insert
  on public.blog_comments;

create policy blog_comments_authenticated_insert
  on public.blog_comments
  for insert
  to authenticated
  with check (
    auth.uid() = author_id
    and public.has_approved_registration()
  );

drop policy if exists blog_comments_authenticated_update
  on public.blog_comments;

create policy blog_comments_authenticated_update
  on public.blog_comments
  for update
  to authenticated
  using (
    auth.uid() = author_id
    and public.has_approved_registration()
  )
  with check (
    auth.uid() = author_id
    and public.has_approved_registration()
  );

drop policy if exists blog_comments_authenticated_delete
  on public.blog_comments;

create policy blog_comments_authenticated_delete
  on public.blog_comments
  for delete
  to authenticated
  using (
    auth.uid() = author_id
    and public.has_approved_registration()
  );

-- 12. Community question permissions.
drop policy if exists community_questions_authenticated_insert
  on public.community_questions;

create policy community_questions_authenticated_insert
  on public.community_questions
  for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and status = 'published'
    and public.has_approved_registration()
  );

drop policy if exists community_questions_owner_delete
  on public.community_questions;

create policy community_questions_owner_delete
  on public.community_questions
  for delete
  to authenticated
  using (
    auth.uid() = user_id
    and public.has_approved_registration()
  );

-- 13. Community reply permissions.
drop policy if exists community_replies_authenticated_insert
  on public.community_replies;

create policy community_replies_authenticated_insert
  on public.community_replies
  for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and public.has_approved_registration()
    and exists (
      select 1
      from public.community_questions
      where community_questions.id = community_replies.question_id
        and community_questions.status = 'published'
    )
  );

drop policy if exists community_replies_owner_delete
  on public.community_replies;

create policy community_replies_owner_delete
  on public.community_replies
  for delete
  to authenticated
  using (
    auth.uid() = user_id
    and public.has_approved_registration()
  );

-- 14. Community voting permissions.
drop policy if exists community_votes_authenticated_insert
  on public.community_votes;

create policy community_votes_authenticated_insert
  on public.community_votes
  for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and public.has_approved_registration()
    and exists (
      select 1
      from public.community_questions
      where community_questions.id = community_votes.question_id
        and community_questions.status = 'published'
    )
  );

drop policy if exists community_votes_owner_delete
  on public.community_votes;

create policy community_votes_owner_delete
  on public.community_votes
  for delete
  to authenticated
  using (
    auth.uid() = user_id
    and public.has_approved_registration()
  );

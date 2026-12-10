create extension if not exists pgcrypto;

create table if not exists public.community_questions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null check (char_length(title) between 10 and 140),
  content text not null check (char_length(content) between 20 and 4000),
  category text not null check (char_length(category) between 1 and 40),
  phone_name text check (phone_name is null or char_length(phone_name) <= 100),
  status text not null default 'published' check (status = 'published'),
  created_at timestamptz not null default now()
);

create table if not exists public.community_replies (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.community_questions (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  content text not null check (char_length(content) between 1 and 1500),
  created_at timestamptz not null default now()
);

create table if not exists public.community_votes (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.community_questions (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint community_votes_question_user_unique unique (question_id, user_id)
);

create index if not exists community_questions_created_at_idx on public.community_questions (created_at desc);
create index if not exists community_questions_user_id_idx on public.community_questions (user_id);
create index if not exists community_replies_question_created_at_idx on public.community_replies (question_id, created_at);
create index if not exists community_replies_user_id_idx on public.community_replies (user_id);
create index if not exists community_votes_question_id_idx on public.community_votes (question_id);
create index if not exists community_votes_user_id_idx on public.community_votes (user_id);

alter table public.community_questions enable row level security;
alter table public.community_replies enable row level security;
alter table public.community_votes enable row level security;

grant select on public.community_questions, public.community_replies to anon, authenticated;
grant insert, delete on public.community_questions, public.community_replies, public.community_votes to authenticated;
grant select on public.community_votes to authenticated;

drop policy if exists community_questions_public_read on public.community_questions;
create policy community_questions_public_read
  on public.community_questions
  for select
  to anon, authenticated
  using (status = 'published');

drop policy if exists community_questions_authenticated_insert on public.community_questions;
create policy community_questions_authenticated_insert
  on public.community_questions
  for insert
  to authenticated
  with check (auth.uid() = user_id and status = 'published');

drop policy if exists community_questions_owner_delete on public.community_questions;
create policy community_questions_owner_delete
  on public.community_questions
  for delete
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists community_replies_public_read on public.community_replies;
create policy community_replies_public_read
  on public.community_replies
  for select
  to anon, authenticated
  using (
    exists (
      select 1
      from public.community_questions
      where community_questions.id = community_replies.question_id
        and community_questions.status = 'published'
    )
  );

drop policy if exists community_replies_authenticated_insert on public.community_replies;
create policy community_replies_authenticated_insert
  on public.community_replies
  for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and exists (
      select 1
      from public.community_questions
      where community_questions.id = community_replies.question_id
        and community_questions.status = 'published'
    )
  );

drop policy if exists community_replies_owner_delete on public.community_replies;
create policy community_replies_owner_delete
  on public.community_replies
  for delete
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists community_votes_owner_read on public.community_votes;
create policy community_votes_owner_read
  on public.community_votes
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists community_votes_authenticated_insert on public.community_votes;
create policy community_votes_authenticated_insert
  on public.community_votes
  for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and exists (
      select 1
      from public.community_questions
      where community_questions.id = community_votes.question_id
        and community_questions.status = 'published'
    )
  );

drop policy if exists community_votes_owner_delete on public.community_votes;
create policy community_votes_owner_delete
  on public.community_votes
  for delete
  to authenticated
  using (auth.uid() = user_id);

create or replace function public.get_community_vote_counts(question_ids uuid[])
returns table (question_id uuid, vote_count bigint, has_voted boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select requested.id,
         count(votes.id),
         coalesce(bool_or(votes.user_id = auth.uid()), false)
  from (select distinct unnest(question_ids) as id) as requested
  left join public.community_votes as votes on votes.question_id = requested.id
  group by requested.id;
$$;

revoke all on function public.get_community_vote_counts(uuid[]) from public;
grant execute on function public.get_community_vote_counts(uuid[]) to anon, authenticated;

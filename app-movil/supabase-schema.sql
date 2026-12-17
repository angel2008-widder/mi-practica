create table if not exists public.practice_entries (
  user_id uuid not null references auth.users(id) on delete cascade,
  id text not null,
  work_date date not null,
  minutes integer not null check (minutes > 0 and minutes <= 1440),
  note text not null default '',
  start_time text,
  end_time text,
  break_minutes integer not null default 0 check (break_minutes >= 0 and break_minutes < 1440),
  created_at timestamptz not null default now(),
  primary key (user_id, id)
);

alter table public.practice_entries enable row level security;

create policy "Users can read their own practice entries"
  on public.practice_entries for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can insert their own practice entries"
  on public.practice_entries for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users can update their own practice entries"
  on public.practice_entries for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users can delete their own practice entries"
  on public.practice_entries for delete
  to authenticated
  using ((select auth.uid()) = user_id);

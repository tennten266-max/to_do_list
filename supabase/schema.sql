create extension if not exists "pgcrypto";

create table if not exists public.todos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null,
  is_completed boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists todos_user_id_created_at_idx
on public.todos (user_id, created_at desc);

alter table public.todos enable row level security;

create policy "Users can view their own todos"
on public.todos for select
using (
  auth.uid() = user_id
  and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false
);

create policy "Users can insert their own todos"
on public.todos for insert
with check (
  auth.uid() = user_id
  and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false
);

create policy "Users can update their own todos"
on public.todos for update
using (
  auth.uid() = user_id
  and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false
)
with check (
  auth.uid() = user_id
  and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false
);

create policy "Users can delete their own todos"
on public.todos for delete
using (
  auth.uid() = user_id
  and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false
);

create table if not exists public.ai_rate_limits (
  bucket_key text primary key,
  request_count integer not null check (request_count > 0),
  window_started_at timestamptz not null
);

create index if not exists ai_rate_limits_window_started_at_idx
on public.ai_rate_limits (window_started_at);

alter table public.ai_rate_limits enable row level security;
revoke all on table public.ai_rate_limits from public, anon, authenticated;
grant all on table public.ai_rate_limits to service_role;

create or replace function public.consume_rate_limit(
  p_bucket_key text,
  p_max_requests integer,
  p_window_seconds integer,
  p_cost integer default 1
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_request_count integer;
begin
  if p_max_requests < 1 or p_window_seconds < 1 or p_cost < 1 then
    raise exception 'Rate limit parameters must be positive';
  end if;

  if pg_catalog.random() < 0.02 then
    delete from public.ai_rate_limits
    where window_started_at < pg_catalog.now() - '2 days'::pg_catalog.interval;
  end if;

  insert into public.ai_rate_limits as rate_limit (
    bucket_key,
    request_count,
    window_started_at
  )
  values (p_bucket_key, p_cost, pg_catalog.now())
  on conflict (bucket_key) do update
  set request_count = case
        when rate_limit.window_started_at <= pg_catalog.now() - pg_catalog.make_interval(secs => p_window_seconds) then p_cost
        else least(rate_limit.request_count + p_cost, p_max_requests + p_cost)
      end,
      window_started_at = case
        when rate_limit.window_started_at <= pg_catalog.now() - pg_catalog.make_interval(secs => p_window_seconds) then pg_catalog.now()
        else rate_limit.window_started_at
      end
  returning request_count into current_request_count;

  return current_request_count <= p_max_requests;
end;
$$;

revoke execute on function public.consume_rate_limit(text, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_rate_limit(text, integer, integer, integer) to service_role;

create or replace function public.consume_ai_rate_limit(
  p_bucket_key text,
  p_max_requests integer,
  p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  return public.consume_rate_limit(p_bucket_key, p_max_requests, p_window_seconds, 1);
end;
$$;

revoke execute on function public.consume_ai_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_ai_rate_limit(text, integer, integer) to service_role;

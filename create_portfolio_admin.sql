create table if not exists public.portfolio_admin (
  id int primary key default 1 check (id = 1),
  pw_hash text,
  pw_salt text,
  pw_version int not null default 0,
  gh_token_enc text,
  updated_at timestamptz not null default now()
);
create table if not exists public.portfolio_login_attempts (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  ip_hash text check (ip_hash is null or char_length(ip_hash) <= 64),
  kind text check (kind in ('login', 'setup', 'change')),
  success boolean not null
);
-- RLS on with no policies: only the portfolio-admin edge function (server side) can use these tables.
alter table public.portfolio_admin enable row level security;
alter table public.portfolio_login_attempts enable row level security;
revoke all on public.portfolio_admin from anon, authenticated;
revoke all on public.portfolio_login_attempts from anon, authenticated;
create index if not exists portfolio_login_attempts_idx on public.portfolio_login_attempts (created_at desc, ip_hash);

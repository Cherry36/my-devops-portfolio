create table if not exists public.contact_messages (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  name text not null check (char_length(name) between 1 and 100),
  contact text check (contact is null or char_length(contact) <= 150),
  message text not null check (char_length(message) between 1 and 2000),
  ip_hash text check (ip_hash is null or char_length(ip_hash) <= 64),
  read boolean not null default false
);
-- Row level security on, with no policies: nobody can read or write it with the public key.
-- Only the portfolio-messages edge function (server side) touches this table.
alter table public.contact_messages enable row level security;
revoke all on public.contact_messages from anon, authenticated;
create index if not exists contact_messages_created_idx on public.contact_messages (created_at desc);
create index if not exists contact_messages_ip_idx on public.contact_messages (ip_hash, created_at desc);

create table if not exists public.exchange_keys (
  telegram_id text not null references public.users (telegram_id) on delete cascade,
  mode text not null check (mode in ('testnet','live')),
  api_key_enc text not null,
  secret_key_enc text not null,
  updated_at timestamptz not null default now(),
  primary key (telegram_id, mode)
);
alter table public.exchange_keys enable row level security;
revoke all on public.exchange_keys from anon, authenticated;
grant all on public.exchange_keys to service_role;
notify pgrst, 'reload schema';
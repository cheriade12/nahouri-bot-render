-- =====================================================================
-- Nahouri Bot — Supabase / PostgreSQL — migration 001 (Lot 0)
-- Idempotent. Accès UNIQUEMENT via le backend (clé service_role).
-- RLS activée partout, aucune policy = accès refusé par défaut.
-- A EXECUTER UNIQUEMENT DANS LE PROJET DEDIE AU BOT (jamais dans celui des licences).
-- =====================================================================
create extension if not exists pgcrypto;

-- ── Utilisateurs ────────────────────────────────────────────────────
create table if not exists public.users (
  id              uuid primary key default gen_random_uuid(),
  telegram_id     text not null unique,
  plan            text not null default 'gratuit',
  is_blocked      boolean not null default false,
  trading_enabled boolean not null default false,
  trading_active  boolean not null default false,
  data            jsonb not null default '{}'::jsonb,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists users_plan_idx    on public.users (plan);
create index if not exists users_trading_idx on public.users (trading_enabled, is_blocked) where trading_enabled;

-- ── Clés exchange (isolées, jamais exposées au navigateur) ──────────
create table if not exists public.exchange_credentials (
  telegram_id    text primary key references public.users (telegram_id) on delete cascade,
  exchange       text not null default 'binance',
  api_key_enc    text,
  secret_key_enc text,
  key_version    int  not null default 1,
  updated_at     timestamptz not null default now()
);

-- ── Trades ──────────────────────────────────────────────────────────
create table if not exists public.trades (
  id               text primary key,
  user_telegram_id text not null,
  symbol text, side text, strategy text,
  amount      numeric(30,12),
  entry_price numeric(30,12),
  close_price numeric(30,12),
  stop_loss   numeric(30,12),
  take_profit numeric(30,12),
  pnl_usdt    numeric(30,12),
  pnl_pct     numeric(14,6),
  commission  numeric(30,12) default 0,
  net_pnl     numeric(30,12),
  status      text not null default 'open',
  order_id    text,
  opened_at   timestamptz not null default now(),
  closed_at   timestamptz,
  data        jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists trades_user_status on public.trades (user_telegram_id, status);
create index if not exists trades_user_closed on public.trades (user_telegram_id, closed_at desc);

-- ── Commissions ─────────────────────────────────────────────────────
create table if not exists public.commissions (
  id text primary key,
  user_telegram_id text,
  status text not null default 'pending',
  commission_amount numeric(30,12),
  trade_id text,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists commissions_status  on public.commissions (status);
create index if not exists commissions_created on public.commissions (created_at desc);

-- ── Paiements (abonnements, services) ───────────────────────────────
create table if not exists public.payments (
  id text primary key,
  user_telegram_id text,
  status text not null default 'pending',
  plan text, type text, provider text,
  amount numeric(30,12), currency text,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists payments_user   on public.payments (user_telegram_id, created_at desc);
create index if not exists payments_status on public.payments (status, created_at desc);

-- ── Retraits ────────────────────────────────────────────────────────
create table if not exists public.withdrawals (
  id text primary key,
  user_telegram_id text,
  status text not null default 'pending',
  amount     numeric(30,12),
  fee        numeric(30,12),
  commission numeric(30,12),
  net_amount numeric(30,12),
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists withdrawals_status on public.withdrawals (status, created_at desc);
create index if not exists withdrawals_user   on public.withdrawals (user_telegram_id, created_at desc);

-- ── Affiliation / tournois ──────────────────────────────────────────
create table if not exists public.referrals_v2 (
  id text primary key,
  referrer_id text not null,
  referred_id text not null,
  level int,
  commission_earned numeric(30,12) default 0,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists referrals_referrer on public.referrals_v2 (referrer_id);

create table if not exists public.affiliate_stats (
  telegram_id text primary key,
  pending_payout numeric(30,12) not null default 0,
  total_earned   numeric(30,12) not null default 0,
  level1_count int not null default 0,
  level2_count int not null default 0,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.tournament_rankings (
  id text primary key,
  week text,
  rank int,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists tournament_week_rank on public.tournament_rankings (week, rank);

-- ── Paramètres, logs, scanner ───────────────────────────────────────
create table if not exists public.settings (
  key text primary key,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.error_logs (
  id text primary key default gen_random_uuid()::text,
  source text, type text, telegram_id text, message text, stack text,
  admin_details text, critical boolean, update_type text,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists error_logs_created on public.error_logs (created_at desc);

create table if not exists public.scanner_history (
  id text primary key default gen_random_uuid()::text,
  opportunities jsonb not null default '[]'::jsonb,
  stats jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists scanner_history_created on public.scanner_history (created_at desc);

-- ── Stockage générique TRANSITOIRE (collections à tables dédiées plus tard) ──
create table if not exists public.documents (
  collection text not null,
  id text not null,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (collection, id)
);
create index if not exists documents_created on public.documents (collection, created_at desc);
create index if not exists documents_tg      on public.documents (collection, (data->>'telegramId'));

-- ── Fonctions (appelées uniquement par le backend) ──────────────────
create or replace function public.user_apply(
  p_tid  text,
  p_cols jsonb default '{}'::jsonb,
  p_data jsonb default '{}'::jsonb,
  p_inc  jsonb default '{}'::jsonb,
  p_cred jsonb default '{}'::jsonb
) returns void language plpgsql as $$
declare
  k text;
  v numeric;
begin
  insert into public.users (telegram_id) values (p_tid) on conflict (telegram_id) do nothing;

  update public.users set
    plan            = coalesce(p_cols->>'plan', plan),
    is_blocked      = case when p_cols ? 'is_blocked'      then (p_cols->>'is_blocked')::boolean      else is_blocked      end,
    trading_enabled = case when p_cols ? 'trading_enabled' then (p_cols->>'trading_enabled')::boolean else trading_enabled end,
    trading_active  = case when p_cols ? 'trading_active'  then (p_cols->>'trading_active')::boolean  else trading_active  end,
    data            = data || coalesce(p_data, '{}'::jsonb),
    updated_at      = now()
  where telegram_id = p_tid;

  for k, v in select e.key, e.value::numeric from jsonb_each_text(coalesce(p_inc, '{}'::jsonb)) e loop
    update public.users
       set data = jsonb_set(data, array[k], to_jsonb(coalesce((data->>k)::numeric, 0) + v), true)
     where telegram_id = p_tid;
  end loop;

  if p_cred is not null and p_cred <> '{}'::jsonb then
    insert into public.exchange_credentials (telegram_id, api_key_enc, secret_key_enc)
    values (p_tid, p_cred->>'api_key_enc', p_cred->>'secret_key_enc')
    on conflict (telegram_id) do update set
      api_key_enc    = case when p_cred ? 'api_key_enc'    then p_cred->>'api_key_enc'    else public.exchange_credentials.api_key_enc    end,
      secret_key_enc = case when p_cred ? 'secret_key_enc' then p_cred->>'secret_key_enc' else public.exchange_credentials.secret_key_enc end,
      updated_at     = now();
  end if;
end $$;

create or replace function public.doc_apply(
  p_collection text, p_id text,
  p_data jsonb default '{}'::jsonb,
  p_inc  jsonb default '{}'::jsonb,
  p_replace boolean default false
) returns void language plpgsql as $$
declare
  k text;
  v numeric;
begin
  insert into public.documents (collection, id, data)
  values (p_collection, p_id, coalesce(p_data, '{}'::jsonb))
  on conflict (collection, id) do update set
    data = case when p_replace then coalesce(p_data, '{}'::jsonb)
                else public.documents.data || coalesce(p_data, '{}'::jsonb) end,
    updated_at = now();

  for k, v in select e.key, e.value::numeric from jsonb_each_text(coalesce(p_inc, '{}'::jsonb)) e loop
    update public.documents
       set data = jsonb_set(data, array[k], to_jsonb(coalesce((data->>k)::numeric, 0) + v), true)
     where collection = p_collection and id = p_id;
  end loop;
end $$;

create or replace function public.row_data_merge(p_table text, p_id text, p_patch jsonb)
returns void language plpgsql as $$
begin
  if p_table not in ('trades','payments','withdrawals','commissions','referrals_v2','tournament_rankings') then
    raise exception 'table non autorisée: %', p_table;
  end if;
  execute format('update public.%I set data = data || $1, updated_at = now() where id = $2', p_table)
    using coalesce(p_patch, '{}'::jsonb), p_id;
end $$;

create or replace function public.admin_stats() returns jsonb language sql stable as $$
  select jsonb_build_object(
    'totalUsers',    (select count(*) from public.users),
    'activeTrading', (select count(*) from public.users where trading_active),
    'totalTrades',   (select count(*) from public.trades),
    'totalRevenue',  (select coalesce(sum(amount), 0) from public.payments where status in ('finished','confirmed')),
    'totalComm',     (select coalesce(sum(commission_amount), 0) from public.commissions),
    'totalFees',     (select coalesce(sum(fee), 0) from public.withdrawals where status = 'completed'),
    'planCounts',    (select coalesce(jsonb_object_agg(plan, c), '{}'::jsonb)
                        from (select plan, count(*) c from public.users group by plan) s)
  );
$$;

create or replace function public.migration_checks() returns jsonb language sql stable as $$
  select jsonb_build_object(
    'users',               jsonb_build_object('count', (select count(*) from public.users)),
    'trades',              jsonb_build_object('count', (select count(*) from public.trades),
                             'pnl', (select coalesce(sum(pnl_usdt),0) from public.trades),
                             'commission', (select coalesce(sum(commission),0) from public.trades)),
    'payments',            jsonb_build_object('count', (select count(*) from public.payments),
                             'amount', (select coalesce(sum(amount),0) from public.payments)),
    'withdrawals',         jsonb_build_object('count', (select count(*) from public.withdrawals),
                             'amount', (select coalesce(sum(amount),0) from public.withdrawals),
                             'fee', (select coalesce(sum(fee),0) from public.withdrawals),
                             'net', (select coalesce(sum(net_amount),0) from public.withdrawals)),
    'commissions',         jsonb_build_object('count', (select count(*) from public.commissions),
                             'amount', (select coalesce(sum(commission_amount),0) from public.commissions)),
    'referrals_v2',        jsonb_build_object('count', (select count(*) from public.referrals_v2)),
    'affiliate_stats',     jsonb_build_object('count', (select count(*) from public.affiliate_stats),
                             'pending', (select coalesce(sum(pending_payout),0) from public.affiliate_stats),
                             'earned',  (select coalesce(sum(total_earned),0) from public.affiliate_stats)),
    'tournament_rankings', jsonb_build_object('count', (select count(*) from public.tournament_rankings)),
    'error_logs',          jsonb_build_object('count', (select count(*) from public.error_logs)),
    'scanner_history',     jsonb_build_object('count', (select count(*) from public.scanner_history)),
    'settings',            jsonb_build_object('count', (select count(*) from public.settings)),
    'documents',           (select coalesce(jsonb_object_agg(collection, c), '{}'::jsonb)
                              from (select collection, count(*) c from public.documents group by collection) s)
  );
$$;

create or replace function public.purge_old_logs(p_days int default 30) returns jsonb language plpgsql as $$
declare a int; b int;
begin
  delete from public.error_logs      where created_at < now() - make_interval(days => p_days); get diagnostics a = row_count;
  delete from public.scanner_history where created_at < now() - make_interval(days => p_days); get diagnostics b = row_count;
  return jsonb_build_object('error_logs', a, 'scanner_history', b);
end $$;

-- ── Sécurité : RLS deny-by-default + droits retirés à anon/authenticated ──
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
  end loop;
end $$;

revoke all on function public.user_apply(text, jsonb, jsonb, jsonb, jsonb)           from public, anon, authenticated;
revoke all on function public.doc_apply(text, text, jsonb, jsonb, boolean)           from public, anon, authenticated;
revoke all on function public.row_data_merge(text, text, jsonb)                      from public, anon, authenticated;
revoke all on function public.admin_stats()                                          from public, anon, authenticated;
revoke all on function public.migration_checks()                                     from public, anon, authenticated;
revoke all on function public.purge_old_logs(int)                                    from public, anon, authenticated;
grant execute on function public.user_apply(text, jsonb, jsonb, jsonb, jsonb)        to service_role;
grant execute on function public.doc_apply(text, text, jsonb, jsonb, boolean)        to service_role;
grant execute on function public.row_data_merge(text, text, jsonb)                   to service_role;
grant execute on function public.admin_stats()                                       to service_role;
grant execute on function public.migration_checks()                                  to service_role;
grant execute on function public.purge_old_logs(int)                                 to service_role;

-- Recharge le cache de l'API Supabase pour voir les nouvelles tables immédiatement
notify pgrst, 'reload schema';
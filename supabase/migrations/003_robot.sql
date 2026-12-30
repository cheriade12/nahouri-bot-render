create table if not exists public.robots (
  telegram_id text primary key,
  symbol text not null,
  profile text not null,
  running boolean not null default false,
  state jsonb not null,
  version int not null default 0,
  updated_at timestamptz not null default now()
);
create table if not exists public.robot_trades (
  id bigint generated always as identity primary key,
  telegram_id text not null,
  symbol text not null,
  side text not null,
  price numeric not null,
  qty numeric not null,
  fee numeric not null,
  pnl numeric,
  reason text,
  created_at timestamptz not null default now()
);
create index if not exists robot_trades_user on public.robot_trades (telegram_id, created_at desc);

create or replace function public.rb_apply(p_tid text, p_version int, p_running boolean, p_state jsonb, p_trades jsonb)
returns boolean language plpgsql as $$
begin
  update public.robots set running = p_running, state = p_state, version = version + 1, updated_at = now()
   where telegram_id = p_tid and version = p_version;
  if not found then return false; end if;
  insert into public.robot_trades (telegram_id, symbol, side, price, qty, fee, pnl, reason)
  select p_tid, t->>'symbol', t->>'side', (t->>'price')::numeric, (t->>'qty')::numeric,
         (t->>'fee')::numeric, (t->>'pnl')::numeric, t->>'reason'
    from jsonb_array_elements(coalesce(p_trades, '[]'::jsonb)) t;
  return true;
end $$;

alter table public.robots enable row level security;
alter table public.robot_trades enable row level security;
revoke all on public.robots, public.robot_trades from anon, authenticated;
grant all on public.robots, public.robot_trades to service_role;
revoke all on function public.rb_apply(text,int,boolean,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.rb_apply(text,int,boolean,jsonb,jsonb) to service_role;
notify pgrst, 'reload schema';
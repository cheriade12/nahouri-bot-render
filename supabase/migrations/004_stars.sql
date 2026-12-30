create or replace function public.stars_activate(p_tid text, p_charge text, p_plan text, p_amount numeric, p_days int)
returns void language plpgsql as $$
declare
  now_ms bigint := (extract(epoch from now()) * 1000)::bigint;
  base bigint;
begin
  insert into public.payments (id, user_telegram_id, status, plan, type, provider, amount, currency)
  values (p_charge, p_tid, 'paid', p_plan, 'subscription', 'stars', p_amount, 'XTR')
  on conflict (id) do nothing;
  if not found then return; end if;
  select case when plan = p_plan then greatest(coalesce((data->>'planExpiresAt')::bigint, 0), now_ms) else now_ms end
    into base from public.users where telegram_id = p_tid for update;
  if not found then raise exception 'utilisateur inconnu'; end if;
  update public.users set plan = p_plan, updated_at = now(),
    data = data || jsonb_build_object('planExpiresAt', base + p_days * 86400000::bigint)
    where telegram_id = p_tid;
end $$;

create or replace function public.stars_refund(p_tid text, p_charge text)
returns void language plpgsql as $$
begin
  update public.payments set status = 'refunded', updated_at = now() where id = p_charge and user_telegram_id = p_tid;
  if found then
    update public.users set data = data || '{"planExpiresAt": 1}'::jsonb where telegram_id = p_tid;
  end if;
end $$;

create or replace function public.stars_expire()
returns void language plpgsql as $$
begin
  with x as (
    update public.users set plan = 'gratuit', data = data - 'planExpiresAt', updated_at = now()
     where data ? 'planExpiresAt' and (data->>'planExpiresAt')::bigint < (extract(epoch from now()) * 1000)::bigint
     returning telegram_id)
  update public.robots r set running = false, version = version + 1 from x
   where r.telegram_id = x.telegram_id and (r.symbol <> 'BTC' or coalesce(r.state->>'strategy', 'dca') <> 'dca');
end $$;

revoke all on function public.stars_activate(text,text,text,numeric,int) from public, anon, authenticated;
revoke all on function public.stars_refund(text,text) from public, anon, authenticated;
revoke all on function public.stars_expire() from public, anon, authenticated;
grant execute on function public.stars_activate(text,text,text,numeric,int) to service_role;
grant execute on function public.stars_refund(text,text) to service_role;
grant execute on function public.stars_expire() to service_role;
notify pgrst, 'reload schema';
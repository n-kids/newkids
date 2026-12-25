-- Replace order_submit conversion metric with order-app membership signup requests (app_signup)
-- Counts atomically inside public.nk_signup() and backfills current-month nk_members rows.

create or replace function public.record_site_event(p_event_key text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_today date := (now() at time zone 'Asia/Seoul')::date;
  v_key text := lower(trim(coalesce(p_event_key, '')));
begin
  if v_key not in ('phone_call', 'app_banner', 'quote_submit', 'app_signup', 'file_download', 'form_submit') then
    return;
  end if;
  insert into public.site_daily_events (visit_date, event_key, event_count, updated_at)
  values (v_today, v_key, 1, now())
  on conflict (visit_date, event_key) do update set
    event_count = public.site_daily_events.event_count + 1,
    updated_at = now();
end;
$$;
revoke all on function public.record_site_event(text) from public;
grant execute on function public.record_site_event(text) to anon, authenticated;

create or replace function public.nk_signup(p_kg text, p_name text, p_phone text, p_region text, p_pin text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  m public.nk_members;
  ph text := public.nk_digits(p_phone);
  h text;
begin
  if length(trim(coalesce(p_kg, ''))) = 0 or length(trim(coalesce(p_name, ''))) = 0 then
    raise exception '원 이름과 성함을 적어주세요.';
  end if;
  if length(ph) not between 10 and 11 then
    raise exception '휴대폰 번호를 확인해 주세요.';
  end if;
  if p_pin !~ '^[0-9a-f]{64}$' then
    raise exception '앱을 새로 고침한 뒤 다시 시도해 주세요.';
  end if;
  h := public.nk_phone_hash(ph);
  if exists (select 1 from public.nk_members where phone_hash = h) then
    raise exception '이미 가입한 번호예요. 로그인해 주세요.';
  end if;
  insert into public.nk_members (kg, name, phone_enc, phone_hash, region, pin_hash, pin_ver)
  values (trim(p_kg), trim(p_name), public.nk_phone_enc(ph), h, p_region, crypt(p_pin, gen_salt('bf')), 2)
  returning * into m;
  begin
    insert into public.site_daily_events (visit_date, event_key, event_count, updated_at)
    values ((now() at time zone 'Asia/Seoul')::date, 'app_signup', 1, now())
    on conflict (visit_date, event_key) do update set
      event_count = public.site_daily_events.event_count + 1,
      updated_at = now();
  exception when undefined_table then null;
  end;
  return public.nk_member_json(m);
end;
$$;
revoke all on function public.nk_signup(text, text, text, text, text) from public;
grant execute on function public.nk_signup(text, text, text, text, text) to anon, authenticated;

-- Remove legacy order_submit rows and backfill current-month app_signup counts from nk_members
delete from public.site_daily_events where event_key = 'order_submit';

insert into public.site_daily_events (visit_date, event_key, event_count, updated_at)
select
  (created_at at time zone 'Asia/Seoul')::date as visit_date,
  'app_signup' as event_key,
  count(*)::integer as event_count,
  now() as updated_at
from public.nk_members
where (created_at at time zone 'Asia/Seoul')::date >= date_trunc('month', (now() at time zone 'Asia/Seoul')::date)::date
group by 1
on conflict (visit_date, event_key) do update set
  event_count = greatest(public.site_daily_events.event_count, excluded.event_count),
  updated_at = now();

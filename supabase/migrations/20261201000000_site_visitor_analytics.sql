-- 홈페이지 자체 방문자 통계 (일별 전체 + 일별/페이지별 집계, 개인정보 미저장)
-- Supabase SQL Editor에서 1회 실행하면 관리자 대시보드에 방문자 통계가 자동으로 표시됩니다.

create or replace function public.is_nk_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    lower(coalesce(auth.jwt() ->> 'email', '')) in (
      'wjsrlfdnd@gmail.com',
      'hkdongsim@naver.com',
      'newkids331@gmail.com'
    )
    or coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'admin';
$$;

create table if not exists public.site_daily_totals (
  visit_date date primary key,
  unique_visitors integer not null default 0,
  page_views integer not null default 0,
  mobile_visitors integer not null default 0,
  desktop_visitors integer not null default 0,
  updated_at timestamptz not null default now()
);

create table if not exists public.site_daily_visits (
  visit_date date not null,
  page_key text not null,
  unique_visitors integer not null default 0,
  page_views integer not null default 0,
  mobile_views integer not null default 0,
  desktop_views integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (visit_date, page_key)
);

create index if not exists idx_site_daily_visits_date on public.site_daily_visits (visit_date desc);

alter table public.site_daily_totals enable row level security;
alter table public.site_daily_visits enable row level security;

drop policy if exists "Admins can read site_daily_totals" on public.site_daily_totals;
create policy "Admins can read site_daily_totals"
  on public.site_daily_totals for select to authenticated
  using (public.is_nk_admin());

drop policy if exists "Admins can read site_daily_visits" on public.site_daily_visits;
create policy "Admins can read site_daily_visits"
  on public.site_daily_visits for select to authenticated
  using (public.is_nk_admin());

create or replace function public.record_site_visit(
  p_page_key text default 'index',
  p_is_mobile boolean default false,
  p_is_new_site_visitor boolean default false,
  p_is_new_page_visitor boolean default false
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'Asia/Seoul')::date;
  v_page text := left(regexp_replace(lower(coalesce(p_page_key, 'index')), '[^a-z0-9_/-]', '', 'g'), 48);
  v_site_u integer := case when coalesce(p_is_new_site_visitor, false) then 1 else 0 end;
  v_page_u integer := case when coalesce(p_is_new_page_visitor, false) then 1 else 0 end;
  v_mob_u integer := case when coalesce(p_is_new_site_visitor, false) and coalesce(p_is_mobile, false) then 1 else 0 end;
  v_pc_u integer := case when coalesce(p_is_new_site_visitor, false) and not coalesce(p_is_mobile, false) then 1 else 0 end;
  v_mob_v integer := case when coalesce(p_is_mobile, false) then 1 else 0 end;
  v_pc_v integer := case when not coalesce(p_is_mobile, false) then 1 else 0 end;
begin
  if v_page = '' then
    v_page := 'index';
  end if;

  insert into public.site_daily_totals (
    visit_date, unique_visitors, page_views, mobile_visitors, desktop_visitors, updated_at
  )
  values (v_today, v_site_u, 1, v_mob_u, v_pc_u, now())
  on conflict (visit_date) do update set
    unique_visitors = public.site_daily_totals.unique_visitors + excluded.unique_visitors,
    page_views = public.site_daily_totals.page_views + 1,
    mobile_visitors = public.site_daily_totals.mobile_visitors + excluded.mobile_visitors,
    desktop_visitors = public.site_daily_totals.desktop_visitors + excluded.desktop_visitors,
    updated_at = now();

  insert into public.site_daily_visits (
    visit_date, page_key, unique_visitors, page_views, mobile_views, desktop_views, updated_at
  )
  values (v_today, v_page, v_page_u, 1, v_mob_v, v_pc_v, now())
  on conflict (visit_date, page_key) do update set
    unique_visitors = public.site_daily_visits.unique_visitors + excluded.unique_visitors,
    page_views = public.site_daily_visits.page_views + 1,
    mobile_views = public.site_daily_visits.mobile_views + excluded.mobile_views,
    desktop_views = public.site_daily_visits.desktop_views + excluded.desktop_views,
    updated_at = now();
end;
$$;

revoke all on function public.record_site_visit(text, boolean, boolean, boolean) from public;
grant execute on function public.record_site_visit(text, boolean, boolean, boolean) to anon, authenticated;

create or replace function public.get_site_visit_stats(p_days integer default 14)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_days integer := greatest(7, least(90, coalesce(p_days, 14)));
  v_today date := (now() at time zone 'Asia/Seoul')::date;
  v_month_start date := date_trunc('month', (now() at time zone 'Asia/Seoul'))::date;
  v_start date := v_today - (v_days - 1);
  v_is_admin boolean := public.is_nk_admin();
  v_result jsonb;
begin
  if not v_is_admin and to_regprocedure('public.page_editor_is_admin()') is not null then
    v_is_admin := public.page_editor_is_admin();
  end if;
  if not v_is_admin then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'today_date', v_today,
    'period_days', v_days,
    'today_visitors', coalesce((select unique_visitors from public.site_daily_totals where visit_date = v_today), 0),
    'today_views', coalesce((select page_views from public.site_daily_totals where visit_date = v_today), 0),
    'yesterday_visitors', coalesce((select unique_visitors from public.site_daily_totals where visit_date = v_today - 1), 0),
    'yesterday_views', coalesce((select page_views from public.site_daily_totals where visit_date = v_today - 1), 0),
    'month_visitors', coalesce((select sum(unique_visitors) from public.site_daily_totals where visit_date >= v_month_start), 0),
    'month_views', coalesce((select sum(page_views) from public.site_daily_totals where visit_date >= v_month_start), 0),
    'total_visitors', coalesce((select sum(unique_visitors) from public.site_daily_totals), 0),
    'total_views', coalesce((select sum(page_views) from public.site_daily_totals), 0),
    'period_visitors', coalesce((select sum(unique_visitors) from public.site_daily_totals where visit_date >= v_start), 0),
    'period_views', coalesce((select sum(page_views) from public.site_daily_totals where visit_date >= v_start), 0),
    'mobile_visitors', coalesce((select sum(mobile_visitors) from public.site_daily_totals where visit_date >= v_start), 0),
    'desktop_visitors', coalesce((select sum(desktop_visitors) from public.site_daily_totals where visit_date >= v_start), 0),
    'daily', coalesce((
      select jsonb_agg(jsonb_build_object(
        'date', gs.d::date::text,
        'visitors', coalesce(t.unique_visitors, 0),
        'views', coalesce(t.page_views, 0),
        'mobile', coalesce(t.mobile_visitors, 0),
        'desktop', coalesce(t.desktop_visitors, 0)
      ) order by gs.d asc)
      from generate_series(v_start, v_today, interval '1 day') as gs(d)
      left join public.site_daily_totals t on t.visit_date = gs.d::date
    ), '[]'::jsonb),
    'top_pages', coalesce((
      select jsonb_agg(row_to_json(p))
      from (
        select page_key, sum(page_views)::integer as views, sum(unique_visitors)::integer as visitors
        from public.site_daily_visits
        where visit_date >= v_start
        group by page_key
        order by views desc, visitors desc
        limit 8
      ) p
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function public.get_site_visit_stats(integer) from public;
grant execute on function public.get_site_visit_stats(integer) to authenticated;

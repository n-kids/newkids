-- 홈페이지 방문자 통계 확장 패키지 v2 (기존 데이터 100% 유지 · 멱등 실행 안전)
-- 포함 항목:
--   1. 핵심 행동(전환) 통계 (전화 클릭·주문앱 배너·견적 제출·발주 제출·자료 다운로드·설문 제출)
--   2. 시간대별 접속 분포 (KST 0~23시)
--   3. 유입 경로 분석 (카카오톡·네이버·구글·SNS·직접 접속·기타)
--   4. 과목·메뉴별 관심도 분포
--   5. 사이트 내 인기 검색어 TOP 10
--   6. 신규 방문자 vs 재방문자 비율
--   7. 요일별 평균 접속 패턴 (월~일)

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
  new_visitors integer not null default 0,
  returning_visitors integer not null default 0,
  updated_at timestamptz not null default now()
);

alter table public.site_daily_totals add column if not exists new_visitors integer not null default 0;
alter table public.site_daily_totals add column if not exists returning_visitors integer not null default 0;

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

create table if not exists public.site_hourly_visits (
  visit_date date not null,
  visit_hour smallint not null check (visit_hour between 0 and 23),
  page_views integer not null default 0,
  unique_visitors integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (visit_date, visit_hour)
);
create index if not exists idx_site_hourly_visits_date on public.site_hourly_visits (visit_date desc);

create table if not exists public.site_daily_referrers (
  visit_date date not null,
  source_key text not null,
  visitors integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (visit_date, source_key)
);
create index if not exists idx_site_daily_referrers_date on public.site_daily_referrers (visit_date desc);

create table if not exists public.site_daily_events (
  visit_date date not null,
  event_key text not null,
  event_count integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (visit_date, event_key)
);
create index if not exists idx_site_daily_events_date on public.site_daily_events (visit_date desc);

create table if not exists public.site_daily_searches (
  visit_date date not null,
  keyword text not null,
  search_count integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (visit_date, keyword)
);
create index if not exists idx_site_daily_searches_date on public.site_daily_searches (visit_date desc);

alter table public.site_daily_totals enable row level security;
alter table public.site_daily_visits enable row level security;
alter table public.site_hourly_visits enable row level security;
alter table public.site_daily_referrers enable row level security;
alter table public.site_daily_events enable row level security;
alter table public.site_daily_searches enable row level security;

drop policy if exists "Admins can read site_daily_totals" on public.site_daily_totals;
create policy "Admins can read site_daily_totals" on public.site_daily_totals for select to authenticated using (public.is_nk_admin());

drop policy if exists "Admins can read site_daily_visits" on public.site_daily_visits;
create policy "Admins can read site_daily_visits" on public.site_daily_visits for select to authenticated using (public.is_nk_admin());

drop policy if exists "Admins can read site_hourly_visits" on public.site_hourly_visits;
create policy "Admins can read site_hourly_visits" on public.site_hourly_visits for select to authenticated using (public.is_nk_admin());

drop policy if exists "Admins can read site_daily_referrers" on public.site_daily_referrers;
create policy "Admins can read site_daily_referrers" on public.site_daily_referrers for select to authenticated using (public.is_nk_admin());

drop policy if exists "Admins can read site_daily_events" on public.site_daily_events;
create policy "Admins can read site_daily_events" on public.site_daily_events for select to authenticated using (public.is_nk_admin());

drop policy if exists "Admins can read site_daily_searches" on public.site_daily_searches;
create policy "Admins can read site_daily_searches" on public.site_daily_searches for select to authenticated using (public.is_nk_admin());

-- 기존 4파라미터 시그니처 제거 후 6파라미터(기본값 포함)로 통합
drop function if exists public.record_site_visit(text, boolean, boolean, boolean);

create or replace function public.record_site_visit(
  p_page_key text default 'index',
  p_is_mobile boolean default false,
  p_is_new_site_visitor boolean default false,
  p_is_new_page_visitor boolean default false,
  p_is_returning boolean default false,
  p_referrer_source text default ''
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_kst timestamp := now() at time zone 'Asia/Seoul';
  v_today date := v_kst::date;
  v_hour smallint := extract(hour from v_kst)::smallint;
  v_page text := left(regexp_replace(lower(coalesce(p_page_key, 'index')), '[^a-z0-9_/-]', '', 'g'), 48);
  v_site_u integer := case when coalesce(p_is_new_site_visitor, false) then 1 else 0 end;
  v_page_u integer := case when coalesce(p_is_new_page_visitor, false) then 1 else 0 end;
  v_mob_u integer := case when coalesce(p_is_new_site_visitor, false) and coalesce(p_is_mobile, false) then 1 else 0 end;
  v_pc_u integer := case when coalesce(p_is_new_site_visitor, false) and not coalesce(p_is_mobile, false) then 1 else 0 end;
  v_new_u integer := case when coalesce(p_is_new_site_visitor, false) and not coalesce(p_is_returning, false) then 1 else 0 end;
  v_ret_u integer := case when coalesce(p_is_new_site_visitor, false) and coalesce(p_is_returning, false) then 1 else 0 end;
  v_mob_v integer := case when coalesce(p_is_mobile, false) then 1 else 0 end;
  v_pc_v integer := case when not coalesce(p_is_mobile, false) then 1 else 0 end;
  v_ref text := lower(trim(coalesce(p_referrer_source, '')));
begin
  if v_page = '' then v_page := 'index'; end if;

  insert into public.site_daily_totals (
    visit_date, unique_visitors, page_views, mobile_visitors, desktop_visitors, new_visitors, returning_visitors, updated_at
  )
  values (v_today, v_site_u, 1, v_mob_u, v_pc_u, v_new_u, v_ret_u, now())
  on conflict (visit_date) do update set
    unique_visitors = public.site_daily_totals.unique_visitors + excluded.unique_visitors,
    page_views = public.site_daily_totals.page_views + 1,
    mobile_visitors = public.site_daily_totals.mobile_visitors + excluded.mobile_visitors,
    desktop_visitors = public.site_daily_totals.desktop_visitors + excluded.desktop_visitors,
    new_visitors = public.site_daily_totals.new_visitors + excluded.new_visitors,
    returning_visitors = public.site_daily_totals.returning_visitors + excluded.returning_visitors,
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

  insert into public.site_hourly_visits (
    visit_date, visit_hour, page_views, unique_visitors, updated_at
  )
  values (v_today, v_hour, 1, v_site_u, now())
  on conflict (visit_date, visit_hour) do update set
    page_views = public.site_hourly_visits.page_views + 1,
    unique_visitors = public.site_hourly_visits.unique_visitors + excluded.unique_visitors,
    updated_at = now();

  if v_ref in ('kakao', 'naver', 'google', 'social', 'direct', 'other') then
    insert into public.site_daily_referrers (visit_date, source_key, visitors, updated_at)
    values (v_today, v_ref, 1, now())
    on conflict (visit_date, source_key) do update set
      visitors = public.site_daily_referrers.visitors + 1,
      updated_at = now();
  end if;
end;
$$;

revoke all on function public.record_site_visit(text, boolean, boolean, boolean, boolean, text) from public;
grant execute on function public.record_site_visit(text, boolean, boolean, boolean, boolean, text) to anon, authenticated;

create or replace function public.record_site_event(p_event_key text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'Asia/Seoul')::date;
  v_key text := lower(trim(coalesce(p_event_key, '')));
begin
  if v_key not in ('phone_call', 'app_banner', 'quote_submit', 'order_submit', 'file_download', 'form_submit') then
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

create or replace function public.record_site_search(p_keyword text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'Asia/Seoul')::date;
  v_kw text := left(trim(regexp_replace(coalesce(p_keyword, ''), '[<>&"''\r\n\t]+', ' ', 'g')), 40);
begin
  v_kw := regexp_replace(v_kw, '\s+', ' ', 'g');
  if char_length(v_kw) < 2 then return; end if;
  -- 개인정보 보호: 전화번호·이메일 형태 제외
  if v_kw ~ '[@]|01[016789][-\s]?\d{3,4}[-\s]?\d{4}' then return; end if;

  insert into public.site_daily_searches (visit_date, keyword, search_count, updated_at)
  values (v_today, lower(v_kw), 1, now())
  on conflict (visit_date, keyword) do update set
    search_count = public.site_daily_searches.search_count + 1,
    updated_at = now();
end;
$$;

revoke all on function public.record_site_search(text) from public;
grant execute on function public.record_site_search(text) to anon, authenticated;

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
    'suite_version', 2,
    'today_date', v_today::text,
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
    'new_visitors', coalesce((select sum(new_visitors) from public.site_daily_totals where visit_date >= v_start), 0),
    'returning_visitors', coalesce((select sum(returning_visitors) from public.site_daily_totals where visit_date >= v_start), 0),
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
    ), '[]'::jsonb),
    'hourly', coalesce((
      select jsonb_agg(jsonb_build_object(
        'hour', h.hr,
        'views', coalesce(hv.views, 0),
        'visitors', coalesce(hv.visitors, 0)
      ) order by h.hr asc)
      from generate_series(0, 23) as h(hr)
      left join (
        select visit_hour, sum(page_views)::integer as views, sum(unique_visitors)::integer as visitors
        from public.site_hourly_visits
        where visit_date >= v_start
        group by visit_hour
      ) hv on hv.visit_hour = h.hr
    ), '[]'::jsonb),
    'referrers', coalesce((
      select jsonb_agg(row_to_json(r))
      from (
        select source_key, sum(visitors)::integer as visitors
        from public.site_daily_referrers
        where visit_date >= v_start
        group by source_key
        order by visitors desc
      ) r
    ), '[]'::jsonb),
    'events', coalesce((
      select jsonb_agg(row_to_json(e))
      from (
        select event_key, sum(event_count)::integer as count
        from public.site_daily_events
        where visit_date >= v_start
        group by event_key
        order by count desc
      ) e
    ), '[]'::jsonb),
    'events_today', coalesce((
      select jsonb_agg(row_to_json(et))
      from (
        select event_key, event_count as count
        from public.site_daily_events
        where visit_date = v_today
      ) et
    ), '[]'::jsonb),
    'top_searches', coalesce((
      select jsonb_agg(row_to_json(s))
      from (
        select keyword, sum(search_count)::integer as count
        from public.site_daily_searches
        where visit_date >= v_start
        group by keyword
        order by count desc, keyword asc
        limit 10
      ) s
    ), '[]'::jsonb),
    'category_breakdown', coalesce((
      select jsonb_agg(row_to_json(c))
      from (
        select
          case
            when page_key like 'view/%' or page_key like 'form/%' then page_key
            else split_part(page_key, '/', 1)
          end as group_key,
          sum(page_views)::integer as views,
          sum(unique_visitors)::integer as visitors
        from public.site_daily_visits
        where visit_date >= v_start
        group by 1
        order by views desc
        limit 12
      ) c
    ), '[]'::jsonb),
    'top_subjects', coalesce((
      select jsonb_agg(row_to_json(sub))
      from (
        select page_key, sum(page_views)::integer as views, sum(unique_visitors)::integer as visitors
        from public.site_daily_visits
        where visit_date >= v_start
          and (page_key like 'child/%' or page_key like 'program/%' or page_key like 'notice/%')
        group by page_key
        order by views desc
        limit 8
      ) sub
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function public.get_site_visit_stats(integer) from public;
grant execute on function public.get_site_visit_stats(integer) to authenticated;

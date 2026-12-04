-- 홈페이지 방문자 통계 확장 패키지 v3 (기존 데이터 100% 유지 · 멱등 실행 안전)
-- 추가 기능:
--   1. 하루 단위(특정 날짜) 정밀 통계 조회: get_site_visit_stats(p_days, p_target_date)
--   2. 월별 아카이브 테이블(site_monthly_archives) + 자동 저장/삭제 함수(archive_and_prune_site_analytics)
--      · 완료된 지난 달 데이터를 월별 요약(방문자·조회수·시간대·유입·전환·인기 페이지·검색어)으로 저장
--      · 저장 완료 후 1개월이 지난 일별 상세 데이터(6개 테이블)를 자동 삭제하여 DB 용량 최적화
--      · 전체 누적 방문자/조회수는 월별 아카이브 + 일별 잔여 데이터를 합산해 영구 보존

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

create table if not exists public.site_monthly_archives (
  archive_month date primary key,
  unique_visitors integer not null default 0,
  page_views integer not null default 0,
  mobile_visitors integer not null default 0,
  desktop_visitors integer not null default 0,
  new_visitors integer not null default 0,
  returning_visitors integer not null default 0,
  hourly_summary jsonb not null default '[]'::jsonb,
  referrers_summary jsonb not null default '[]'::jsonb,
  events_summary jsonb not null default '[]'::jsonb,
  top_pages_summary jsonb not null default '[]'::jsonb,
  top_searches_summary jsonb not null default '[]'::jsonb,
  archived_at timestamptz not null default now()
);

alter table public.site_monthly_archives enable row level security;

drop policy if exists "Admins can read site_monthly_archives" on public.site_monthly_archives;
create policy "Admins can read site_monthly_archives"
  on public.site_monthly_archives for select to authenticated
  using (public.is_nk_admin());

-- 완료된 지난 달을 월별 아카이브에 저장하고, 1개월이 지난 일별 상세 데이터를 안전하게 삭제
create or replace function public.archive_and_prune_site_analytics()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'Asia/Seoul')::date;
  v_current_month date := date_trunc('month', v_today)::date;
  v_prune_before date := (v_current_month - interval '1 month')::date;
  v_m date;
  v_m_end date;
  v_archived_count integer := 0;
  v_del_totals integer := 0;
  v_del_visits integer := 0;
  v_del_hourly integer := 0;
  v_del_ref integer := 0;
  v_del_events integer := 0;
  v_del_searches integer := 0;
begin
  -- 1) 완료된 지난 달(v_current_month 이전) 모두 월별 요약으로 저장/갱신
  for v_m in
    select distinct date_trunc('month', visit_date)::date as m
    from (
      select visit_date from public.site_daily_totals where visit_date < v_current_month
      union
      select visit_date from public.site_daily_visits where visit_date < v_current_month
      union
      select visit_date from public.site_hourly_visits where visit_date < v_current_month
    ) src
    order by m asc
  loop
    v_m_end := (v_m + interval '1 month')::date;

    insert into public.site_monthly_archives (
      archive_month,
      unique_visitors,
      page_views,
      mobile_visitors,
      desktop_visitors,
      new_visitors,
      returning_visitors,
      hourly_summary,
      referrers_summary,
      events_summary,
      top_pages_summary,
      top_searches_summary,
      archived_at
    )
    values (
      v_m,
      coalesce((select sum(unique_visitors) from public.site_daily_totals where visit_date >= v_m and visit_date < v_m_end), 0),
      coalesce((select sum(page_views) from public.site_daily_totals where visit_date >= v_m and visit_date < v_m_end), 0),
      coalesce((select sum(mobile_visitors) from public.site_daily_totals where visit_date >= v_m and visit_date < v_m_end), 0),
      coalesce((select sum(desktop_visitors) from public.site_daily_totals where visit_date >= v_m and visit_date < v_m_end), 0),
      coalesce((select sum(new_visitors) from public.site_daily_totals where visit_date >= v_m and visit_date < v_m_end), 0),
      coalesce((select sum(returning_visitors) from public.site_daily_totals where visit_date >= v_m and visit_date < v_m_end), 0),
      coalesce((
        select jsonb_agg(jsonb_build_object('hour', h.hr, 'views', coalesce(hv.views, 0), 'visitors', coalesce(hv.visitors, 0)) order by h.hr asc)
        from generate_series(0, 23) as h(hr)
        left join (
          select visit_hour, sum(page_views)::integer as views, sum(unique_visitors)::integer as visitors
          from public.site_hourly_visits
          where visit_date >= v_m and visit_date < v_m_end
          group by visit_hour
        ) hv on hv.visit_hour = h.hr
      ), '[]'::jsonb),
      coalesce((
        select jsonb_agg(row_to_json(r)) from (
          select source_key, sum(visitors)::integer as visitors
          from public.site_daily_referrers
          where visit_date >= v_m and visit_date < v_m_end
          group by source_key order by visitors desc
        ) r
      ), '[]'::jsonb),
      coalesce((
        select jsonb_agg(row_to_json(e)) from (
          select event_key, sum(event_count)::integer as count
          from public.site_daily_events
          where visit_date >= v_m and visit_date < v_m_end
          group by event_key order by count desc
        ) e
      ), '[]'::jsonb),
      coalesce((
        select jsonb_agg(row_to_json(p)) from (
          select page_key, sum(page_views)::integer as views, sum(unique_visitors)::integer as visitors
          from public.site_daily_visits
          where visit_date >= v_m and visit_date < v_m_end
          group by page_key order by views desc, visitors desc limit 15
        ) p
      ), '[]'::jsonb),
      coalesce((
        select jsonb_agg(row_to_json(s)) from (
          select keyword, sum(search_count)::integer as count
          from public.site_daily_searches
          where visit_date >= v_m and visit_date < v_m_end
          group by keyword order by count desc, keyword asc limit 10
        ) s
      ), '[]'::jsonb),
      now()
    )
    on conflict (archive_month) do update set
      unique_visitors = excluded.unique_visitors,
      page_views = excluded.page_views,
      mobile_visitors = excluded.mobile_visitors,
      desktop_visitors = excluded.desktop_visitors,
      new_visitors = excluded.new_visitors,
      returning_visitors = excluded.returning_visitors,
      hourly_summary = excluded.hourly_summary,
      referrers_summary = excluded.referrers_summary,
      events_summary = excluded.events_summary,
      top_pages_summary = excluded.top_pages_summary,
      top_searches_summary = excluded.top_searches_summary,
      archived_at = now();

    v_archived_count := v_archived_count + 1;
  end loop;

  -- 2) 아카이브 저장이 완료된 1개월 이전(v_prune_before 미만) 일별 상세 행 삭제
  delete from public.site_daily_totals
  where visit_date < v_prune_before
    and exists (select 1 from public.site_monthly_archives a where a.archive_month = date_trunc('month', visit_date)::date);
  get diagnostics v_del_totals = row_count;

  delete from public.site_daily_visits
  where visit_date < v_prune_before
    and exists (select 1 from public.site_monthly_archives a where a.archive_month = date_trunc('month', visit_date)::date);
  get diagnostics v_del_visits = row_count;

  delete from public.site_hourly_visits
  where visit_date < v_prune_before
    and exists (select 1 from public.site_monthly_archives a where a.archive_month = date_trunc('month', visit_date)::date);
  get diagnostics v_del_hourly = row_count;

  delete from public.site_daily_referrers
  where visit_date < v_prune_before
    and exists (select 1 from public.site_monthly_archives a where a.archive_month = date_trunc('month', visit_date)::date);
  get diagnostics v_del_ref = row_count;

  delete from public.site_daily_events
  where visit_date < v_prune_before
    and exists (select 1 from public.site_monthly_archives a where a.archive_month = date_trunc('month', visit_date)::date);
  get diagnostics v_del_events = row_count;

  delete from public.site_daily_searches
  where visit_date < v_prune_before
    and exists (select 1 from public.site_monthly_archives a where a.archive_month = date_trunc('month', visit_date)::date);
  get diagnostics v_del_searches = row_count;

  return jsonb_build_object(
    'archived_months', v_archived_count,
    'pruned_before', v_prune_before::text,
    'deleted_rows', v_del_totals + v_del_visits + v_del_hourly + v_del_ref + v_del_events + v_del_searches
  );
end;
$$;

revoke all on function public.archive_and_prune_site_analytics() from public;

-- 관리자 수동 실행용 래퍼 RPC
create or replace function public.run_site_analytics_maintenance()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_is_admin boolean := public.is_nk_admin();
begin
  if not v_is_admin and to_regprocedure('public.page_editor_is_admin()') is not null then
    v_is_admin := public.page_editor_is_admin();
  end if;
  if not v_is_admin then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  return public.archive_and_prune_site_analytics();
end;
$$;

revoke all on function public.run_site_analytics_maintenance() from public;
grant execute on function public.run_site_analytics_maintenance() to authenticated;

-- 기존 1파라미터 get_site_visit_stats 제거 후 하루 단위(p_target_date) + 기간 단위 통합 지원
drop function if exists public.get_site_visit_stats(integer);

create or replace function public.get_site_visit_stats(
  p_days integer default 14,
  p_target_date date default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'Asia/Seoul')::date;
  v_current_month date := date_trunc('month', v_today)::date;
  v_is_day_mode boolean := (p_target_date is not null or coalesce(p_days, 14) = 1);
  v_days integer := case when v_is_day_mode then 1 else greatest(7, least(90, coalesce(p_days, 14))) end;
  v_selected_date date := case when v_is_day_mode then least(v_today, coalesce(p_target_date, v_today)) else null end;
  v_start date := case when v_is_day_mode then v_selected_date else v_today - (v_days - 1) end;
  v_end date := case when v_is_day_mode then v_selected_date else v_today end;
  v_daily_start date := case when v_is_day_mode then v_today - 13 else v_today - (v_days - 1) end;
  v_is_admin boolean := public.is_nk_admin();
  v_result jsonb;
begin
  if not v_is_admin and to_regprocedure('public.page_editor_is_admin()') is not null then
    v_is_admin := public.page_editor_is_admin();
  end if;
  if not v_is_admin then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;

  -- 완료된 지난 달 중 미아카이브 월이 있거나 1개월 경과 삭제 대상이 있으면 자동 저장·정리 수행
  if exists (
    select 1
    from public.site_daily_totals t
    where t.visit_date < (v_current_month - interval '1 month')::date
       or (
         t.visit_date < v_current_month
         and not exists (
           select 1 from public.site_monthly_archives a
           where a.archive_month = date_trunc('month', t.visit_date)::date
         )
       )
    limit 1
  ) then
    perform public.archive_and_prune_site_analytics();
  end if;

  select jsonb_build_object(
    'suite_version', 3,
    'view_mode', case when v_is_day_mode then 'day' else 'range' end,
    'selected_date', case when v_is_day_mode then v_selected_date::text else null end,
    'range_start', v_start::text,
    'range_end', v_end::text,
    'today_date', v_today::text,
    'period_days', v_days,
    'today_visitors', coalesce((select unique_visitors from public.site_daily_totals where visit_date = v_today), 0),
    'today_views', coalesce((select page_views from public.site_daily_totals where visit_date = v_today), 0),
    'yesterday_visitors', coalesce((select unique_visitors from public.site_daily_totals where visit_date = v_today - 1), 0),
    'yesterday_views', coalesce((select page_views from public.site_daily_totals where visit_date = v_today - 1), 0),
    'month_visitors', coalesce((select sum(unique_visitors) from public.site_daily_totals where visit_date >= v_current_month), 0),
    'month_views', coalesce((select sum(page_views) from public.site_daily_totals where visit_date >= v_current_month), 0),
    'total_visitors',
      coalesce((select sum(unique_visitors) from public.site_daily_totals), 0)
      + coalesce((
        select sum(a.unique_visitors)
        from public.site_monthly_archives a
        where not exists (
          select 1 from public.site_daily_totals t
          where date_trunc('month', t.visit_date)::date = a.archive_month
        )
      ), 0),
    'total_views',
      coalesce((select sum(page_views) from public.site_daily_totals), 0)
      + coalesce((
        select sum(a.page_views)
        from public.site_monthly_archives a
        where not exists (
          select 1 from public.site_daily_totals t
          where date_trunc('month', t.visit_date)::date = a.archive_month
        )
      ), 0),
    'period_visitors', coalesce((select sum(unique_visitors) from public.site_daily_totals where visit_date >= v_start and visit_date <= v_end), 0),
    'period_views', coalesce((select sum(page_views) from public.site_daily_totals where visit_date >= v_start and visit_date <= v_end), 0),
    'mobile_visitors', coalesce((select sum(mobile_visitors) from public.site_daily_totals where visit_date >= v_start and visit_date <= v_end), 0),
    'desktop_visitors', coalesce((select sum(desktop_visitors) from public.site_daily_totals where visit_date >= v_start and visit_date <= v_end), 0),
    'new_visitors', coalesce((select sum(new_visitors) from public.site_daily_totals where visit_date >= v_start and visit_date <= v_end), 0),
    'returning_visitors', coalesce((select sum(returning_visitors) from public.site_daily_totals where visit_date >= v_start and visit_date <= v_end), 0),
    'daily', coalesce((
      select jsonb_agg(jsonb_build_object(
        'date', gs.d::date::text,
        'visitors', coalesce(t.unique_visitors, 0),
        'views', coalesce(t.page_views, 0),
        'mobile', coalesce(t.mobile_visitors, 0),
        'desktop', coalesce(t.desktop_visitors, 0)
      ) order by gs.d asc)
      from generate_series(v_daily_start, v_today, interval '1 day') as gs(d)
      left join public.site_daily_totals t on t.visit_date = gs.d::date
    ), '[]'::jsonb),
    'top_pages', coalesce((
      select jsonb_agg(row_to_json(p)) from (
        select page_key, sum(page_views)::integer as views, sum(unique_visitors)::integer as visitors
        from public.site_daily_visits
        where visit_date >= v_start and visit_date <= v_end
        group by page_key order by views desc, visitors desc limit 8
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
        where visit_date >= v_start and visit_date <= v_end
        group by visit_hour
      ) hv on hv.visit_hour = h.hr
    ), '[]'::jsonb),
    'referrers', coalesce((
      select jsonb_agg(row_to_json(r)) from (
        select source_key, sum(visitors)::integer as visitors
        from public.site_daily_referrers
        where visit_date >= v_start and visit_date <= v_end
        group by source_key order by visitors desc
      ) r
    ), '[]'::jsonb),
    'events', coalesce((
      select jsonb_agg(row_to_json(e)) from (
        select event_key, sum(event_count)::integer as count
        from public.site_daily_events
        where visit_date >= v_start and visit_date <= v_end
        group by event_key order by count desc
      ) e
    ), '[]'::jsonb),
    'events_today', coalesce((
      select jsonb_agg(row_to_json(et)) from (
        select event_key, event_count as count
        from public.site_daily_events
        where visit_date = v_today
      ) et
    ), '[]'::jsonb),
    'top_searches', coalesce((
      select jsonb_agg(row_to_json(s)) from (
        select keyword, sum(search_count)::integer as count
        from public.site_daily_searches
        where visit_date >= v_start and visit_date <= v_end
        group by keyword order by count desc, keyword asc limit 10
      ) s
    ), '[]'::jsonb),
    'category_breakdown', coalesce((
      select jsonb_agg(row_to_json(c)) from (
        select
          case
            when page_key like 'view/%' or page_key like 'form/%' then page_key
            else split_part(page_key, '/', 1)
          end as group_key,
          sum(page_views)::integer as views,
          sum(unique_visitors)::integer as visitors
        from public.site_daily_visits
        where visit_date >= v_start and visit_date <= v_end
        group by 1 order by views desc limit 12
      ) c
    ), '[]'::jsonb),
    'top_subjects', coalesce((
      select jsonb_agg(row_to_json(sub)) from (
        select page_key, sum(page_views)::integer as views, sum(unique_visitors)::integer as visitors
        from public.site_daily_visits
        where visit_date >= v_start and visit_date <= v_end
          and (page_key like 'child/%' or page_key like 'program/%')
        group by page_key order by views desc limit 8
      ) sub
    ), '[]'::jsonb),
    'monthly_archives', coalesce((
      select jsonb_agg(row_to_json(ma)) from (
        select
          archive_month::text as archive_month,
          unique_visitors,
          page_views,
          mobile_visitors,
          desktop_visitors,
          new_visitors,
          returning_visitors,
          hourly_summary,
          referrers_summary,
          events_summary,
          top_pages_summary,
          top_searches_summary,
          archived_at
        from public.site_monthly_archives
        order by archive_month desc
        limit 24
      ) ma
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function public.get_site_visit_stats(integer, date) from public;
grant execute on function public.get_site_visit_stats(integer, date) to authenticated;

-- pg_cron 확장이 활성화된 프로젝트라면 매월 1일 새벽 3시(KST = UTC 18:00 전날) 자동 실행 등록
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    begin
      perform cron.unschedule('nk_monthly_analytics_archive');
    exception when others then
      null;
    end;
    perform cron.schedule(
      'nk_monthly_analytics_archive',
      '0 18 1 * *',
      'select public.archive_and_prune_site_analytics();'
    );
  end if;
exception when others then
  null;
end $$;

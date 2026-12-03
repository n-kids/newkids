/* =========================================
   뉴키즈 관리자 방문자 통계 & 외부 애널리틱스 연동 (admin-analytics.js)
   - Supabase 자체 집계 RPC (get_site_visit_stats v2) 대시보드 시각화
     · 일별 추이 / 모바일·PC / 신규·재방문 / 인기 페이지(실제 제목+링크)
     · 핵심 전환(전화·견적·발주·앱배너·다운로드·설문)
     · 시간대별(0~23시) / 요일별(월~일) / 유입 경로 / 메뉴·과목 관심도 / 인기 검색어
   - Google Analytics 4 (GA4) · 네이버 애널리틱스 ID 관리
   ========================================= */
(() => {
    'use strict';

    const getSb = () => window.sb;
    const esc = (v) => (typeof window.escapeHtml === 'function'
        ? window.escapeHtml(v)
        : String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;'));

    let currentPeriodDays = 14;
    let cachedAnalyticsIds = { gaMeasurementId: '', naverAnalyticsId: '' };
    let lastLoadedReport = null;

    const PAGE_LABELS = {
        index: '메인 홈',
        child: '교육 프로그램 전체',
        program: '행사 프로그램 전체',
        notice: '알림·게시판',
        view: '게시글 상세',
        order: '교재 발주',
        proposal: '견적 요청',
        'app-install': '주문앱 설치 안내',
        page: '고정 페이지',
        write: '글쓰기',
        form: '설문 · 투표 폼'
    };

    const GROUP_LABELS = {
        index: '🏠 메인 홈',
        child: '📚 교육 프로그램',
        program: '🎉 행사 프로그램',
        notice: '📢 게시판 · 자료실',
        view: '📄 게시글 상세',
        order: '📦 교재 발주',
        proposal: '📋 견적 요청',
        form: '📝 설문 · 투표',
        'app-install': '📱 주문앱 안내',
        page: '📃 고정 페이지'
    };

    const REFERRER_META = {
        kakao: { label: '💬 카카오톡', color: '#ca8a04' },
        naver: { label: '🟢 네이버', color: '#16a34a' },
        google: { label: '🔍 구글', color: '#2563eb' },
        social: { label: '📣 SNS · 밴드', color: '#db2777' },
        direct: { label: '🔗 직접 접속 · QR', color: '#172451' },
        other: { label: '🌐 기타 외부', color: '#64748b' }
    };

    const EVENT_META = [
        { key: 'phone_call', icon: '📞', label: '전화 상담 클릭' },
        { key: 'quote_submit', icon: '📋', label: '견적 요청 제출' },
        { key: 'order_submit', icon: '📦', label: '교재 발주 제출' },
        { key: 'app_banner', icon: '📱', label: '주문앱 배너 클릭' },
        { key: 'file_download', icon: '📥', label: '자료 다운로드' },
        { key: 'form_submit', icon: '📝', label: '설문·투표 제출' }
    ];

    const SETUP_SQL_SNIPPET = `-- supabase/migrations/20261202000000_site_analytics_suite.sql (기존 데이터 100% 유지)
create or replace function public.is_nk_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select lower(coalesce(auth.jwt() ->> 'email', '')) in ('wjsrlfdnd@gmail.com','hkdongsim@naver.com','newkids331@gmail.com')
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
  visit_date date not null, page_key text not null,
  unique_visitors integer not null default 0, page_views integer not null default 0,
  mobile_views integer not null default 0, desktop_views integer not null default 0,
  updated_at timestamptz not null default now(), primary key (visit_date, page_key)
);
create table if not exists public.site_hourly_visits (
  visit_date date not null, visit_hour smallint not null check (visit_hour between 0 and 23),
  page_views integer not null default 0, unique_visitors integer not null default 0,
  updated_at timestamptz not null default now(), primary key (visit_date, visit_hour)
);
create table if not exists public.site_daily_referrers (
  visit_date date not null, source_key text not null,
  visitors integer not null default 0, updated_at timestamptz not null default now(),
  primary key (visit_date, source_key)
);
create table if not exists public.site_daily_events (
  visit_date date not null, event_key text not null,
  event_count integer not null default 0, updated_at timestamptz not null default now(),
  primary key (visit_date, event_key)
);
create table if not exists public.site_daily_searches (
  visit_date date not null, keyword text not null,
  search_count integer not null default 0, updated_at timestamptz not null default now(),
  primary key (visit_date, keyword)
);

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

drop function if exists public.record_site_visit(text, boolean, boolean, boolean);
create or replace function public.record_site_visit(
  p_page_key text default 'index', p_is_mobile boolean default false,
  p_is_new_site_visitor boolean default false, p_is_new_page_visitor boolean default false,
  p_is_returning boolean default false, p_referrer_source text default ''
) returns void language plpgsql security definer set search_path = public as $$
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
  insert into public.site_daily_totals (visit_date, unique_visitors, page_views, mobile_visitors, desktop_visitors, new_visitors, returning_visitors, updated_at)
  values (v_today, v_site_u, 1, v_mob_u, v_pc_u, v_new_u, v_ret_u, now())
  on conflict (visit_date) do update set
    unique_visitors = public.site_daily_totals.unique_visitors + excluded.unique_visitors,
    page_views = public.site_daily_totals.page_views + 1,
    mobile_visitors = public.site_daily_totals.mobile_visitors + excluded.mobile_visitors,
    desktop_visitors = public.site_daily_totals.desktop_visitors + excluded.desktop_visitors,
    new_visitors = public.site_daily_totals.new_visitors + excluded.new_visitors,
    returning_visitors = public.site_daily_totals.returning_visitors + excluded.returning_visitors,
    updated_at = now();
  insert into public.site_daily_visits (visit_date, page_key, unique_visitors, page_views, mobile_views, desktop_views, updated_at)
  values (v_today, v_page, v_page_u, 1, v_mob_v, v_pc_v, now())
  on conflict (visit_date, page_key) do update set
    unique_visitors = public.site_daily_visits.unique_visitors + excluded.unique_visitors,
    page_views = public.site_daily_visits.page_views + 1,
    mobile_views = public.site_daily_visits.mobile_views + excluded.mobile_views,
    desktop_views = public.site_daily_visits.desktop_views + excluded.desktop_views,
    updated_at = now();
  insert into public.site_hourly_visits (visit_date, visit_hour, page_views, unique_visitors, updated_at)
  values (v_today, v_hour, 1, v_site_u, now())
  on conflict (visit_date, visit_hour) do update set
    page_views = public.site_hourly_visits.page_views + 1,
    unique_visitors = public.site_hourly_visits.unique_visitors + excluded.unique_visitors,
    updated_at = now();
  if v_ref in ('kakao', 'naver', 'google', 'social', 'direct', 'other') then
    insert into public.site_daily_referrers (visit_date, source_key, visitors, updated_at)
    values (v_today, v_ref, 1, now())
    on conflict (visit_date, source_key) do update set
      visitors = public.site_daily_referrers.visitors + 1, updated_at = now();
  end if;
end;
$$;
revoke all on function public.record_site_visit(text, boolean, boolean, boolean, boolean, text) from public;
grant execute on function public.record_site_visit(text, boolean, boolean, boolean, boolean, text) to anon, authenticated;

create or replace function public.record_site_event(p_event_key text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_today date := (now() at time zone 'Asia/Seoul')::date;
  v_key text := lower(trim(coalesce(p_event_key, '')));
begin
  if v_key not in ('phone_call', 'app_banner', 'quote_submit', 'order_submit', 'file_download', 'form_submit') then return; end if;
  insert into public.site_daily_events (visit_date, event_key, event_count, updated_at)
  values (v_today, v_key, 1, now())
  on conflict (visit_date, event_key) do update set
    event_count = public.site_daily_events.event_count + 1, updated_at = now();
end;
$$;
revoke all on function public.record_site_event(text) from public;
grant execute on function public.record_site_event(text) to anon, authenticated;

create or replace function public.record_site_search(p_keyword text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_today date := (now() at time zone 'Asia/Seoul')::date;
  v_kw text := left(trim(regexp_replace(coalesce(p_keyword, ''), '[<>&"''\\r\\n\\t]+', ' ', 'g')), 40);
begin
  v_kw := regexp_replace(v_kw, '\\s+', ' ', 'g');
  if char_length(v_kw) < 2 then return; end if;
  if v_kw ~ '[@]|01[016789][-\\s]?\\d{3,4}[-\\s]?\\d{4}' then return; end if;
  insert into public.site_daily_searches (visit_date, keyword, search_count, updated_at)
  values (v_today, lower(v_kw), 1, now())
  on conflict (visit_date, keyword) do update set
    search_count = public.site_daily_searches.search_count + 1, updated_at = now();
end;
$$;
revoke all on function public.record_site_search(text) from public;
grant execute on function public.record_site_search(text) to anon, authenticated;

create or replace function public.get_site_visit_stats(p_days integer default 14)
returns jsonb language plpgsql security definer set search_path = public as $$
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
  if not v_is_admin then raise exception 'Administrator access required' using errcode = '42501'; end if;
  select jsonb_build_object(
    'suite_version', 2, 'today_date', v_today::text, 'period_days', v_days,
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
      select jsonb_agg(jsonb_build_object('date', gs.d::date::text, 'visitors', coalesce(t.unique_visitors, 0), 'views', coalesce(t.page_views, 0), 'mobile', coalesce(t.mobile_visitors, 0), 'desktop', coalesce(t.desktop_visitors, 0)) order by gs.d asc)
      from generate_series(v_start, v_today, interval '1 day') as gs(d)
      left join public.site_daily_totals t on t.visit_date = gs.d::date
    ), '[]'::jsonb),
    'top_pages', coalesce((
      select jsonb_agg(row_to_json(p)) from (
        select page_key, sum(page_views)::integer as views, sum(unique_visitors)::integer as visitors
        from public.site_daily_visits where visit_date >= v_start
        group by page_key order by views desc, visitors desc limit 8
      ) p
    ), '[]'::jsonb),
    'hourly', coalesce((
      select jsonb_agg(jsonb_build_object('hour', h.hr, 'views', coalesce(hv.views, 0), 'visitors', coalesce(hv.visitors, 0)) order by h.hr asc)
      from generate_series(0, 23) as h(hr)
      left join (select visit_hour, sum(page_views)::integer as views, sum(unique_visitors)::integer as visitors from public.site_hourly_visits where visit_date >= v_start group by visit_hour) hv on hv.visit_hour = h.hr
    ), '[]'::jsonb),
    'referrers', coalesce((
      select jsonb_agg(row_to_json(r)) from (
        select source_key, sum(visitors)::integer as visitors
        from public.site_daily_referrers where visit_date >= v_start
        group by source_key order by visitors desc
      ) r
    ), '[]'::jsonb),
    'events', coalesce((
      select jsonb_agg(row_to_json(e)) from (
        select event_key, sum(event_count)::integer as count
        from public.site_daily_events where visit_date >= v_start
        group by event_key order by count desc
      ) e
    ), '[]'::jsonb),
    'events_today', coalesce((
      select jsonb_agg(row_to_json(et)) from (
        select event_key, event_count as count from public.site_daily_events where visit_date = v_today
      ) et
    ), '[]'::jsonb),
    'top_searches', coalesce((
      select jsonb_agg(row_to_json(s)) from (
        select keyword, sum(search_count)::integer as count
        from public.site_daily_searches where visit_date >= v_start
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
        from public.site_daily_visits where visit_date >= v_start
        group by 1 order by views desc limit 12
      ) c
    ), '[]'::jsonb),
    'top_subjects', coalesce((
      select jsonb_agg(row_to_json(sub)) from (
        select page_key, sum(page_views)::integer as views, sum(unique_visitors)::integer as visitors
        from public.site_daily_visits where visit_date >= v_start and (page_key like 'child/%' or page_key like 'program/%')
        group by page_key order by views desc limit 8
      ) sub
    ), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;
revoke all on function public.get_site_visit_stats(integer) from public;
grant execute on function public.get_site_visit_stats(integer) to authenticated;`;

    function getCategoryDisplayName(code) {
        if (!code) return '';
        const cat = (window.GLOBAL_CATEGORIES || []).find(c => String(c.code || '').toLowerCase() === String(code).toLowerCase());
        return cat ? String(cat.name || code).replace(/^[^\wㄱ-ㅎ가-힣]+\s*/, '').trim() : String(code);
    }

    function buildPageHref(pageKey) {
        const key = String(pageKey || '').trim();
        if (!key || key === 'index') return 'index.html';
        if (['child', 'program', 'notice', 'order', 'proposal', 'app-install'].includes(key)) return `${key}.html`;
        const parts = key.split('/');
        if (parts.length !== 2) return '';
        const [base, id] = parts;
        if (['child', 'program', 'notice'].includes(base) && /^[a-z0-9_-]+$/i.test(id)) {
            return `${base}.html#${encodeURIComponent(id)}`;
        }
        if (base === 'view' && /^\d{1,12}$/.test(id)) {
            return `view.html?id=${encodeURIComponent(id)}`;
        }
        if (base === 'form' && /^[a-z0-9_-]{1,36}$/i.test(id)) {
            return `form.html?id=${encodeURIComponent(id)}`;
        }
        if (base === 'page' && /^[a-z0-9_-]+$/i.test(id)) {
            return `page.html?id=${encodeURIComponent(id)}`;
        }
        return '';
    }

    const DEFAULT_EDU_EVENT_CODES = new Set([
        'korean', 'reading', 'english', 'math', 'science', 'art', 'coding',
        'environment', 'nuri', 'infant', 'special', 'season', 'culture', 'performance'
    ]);

    function isEduOrEventCategory(code, metaCategories) {
        const clean = String(code || '').trim().toLowerCase();
        if (!clean) return false;
        const globalCats = Array.isArray(window.GLOBAL_CATEGORIES) ? window.GLOBAL_CATEGORIES : [];
        const extraCats = Array.isArray(metaCategories) ? metaCategories : [];
        const found = globalCats.find(c => String(c?.code || '').toLowerCase() === clean)
            || extraCats.find(c => String(c?.code || '').toLowerCase() === clean);
        if (found) {
            const t = String(found.type || '').toUpperCase();
            return t === 'EDU' || t === 'EVENT';
        }
        return DEFAULT_EDU_EVENT_CODES.has(clean);
    }

    function isEduOrEventGroupKey(groupKey, meta) {
        const key = String(groupKey || '').trim();
        if (!key) return false;
        if (key === 'child' || key.startsWith('child/')) return true;
        if (key === 'program' || key.startsWith('program/')) return true;
        if (key.startsWith('view/')) {
            const id = key.slice(5);
            const post = meta?.posts?.[String(id)];
            if (!post || !post.category) return false;
            return isEduOrEventCategory(post.category, meta?.categories);
        }
        return false;
    }

    async function resolveTopPageMetadata(sb, topPages) {
        const meta = { posts: {}, forms: {}, categories: [] };
        if (!sb || !Array.isArray(topPages) || !topPages.length) return meta;
        const postIds = [];
        const formIds = [];
        topPages.forEach(p => {
            const k = String(p?.page_key || '').trim();
            const pm = k.match(/^view\/(\d{1,12})$/);
            if (pm) postIds.push(Number(pm[1]));
            const fm = k.match(/^form\/([a-z0-9_-]{1,36})$/i);
            if (fm) formIds.push(fm[1]);
        });

        const jobs = [];
        if (postIds.length) {
            jobs.push(
                sb.from('total_posts').select('id, title, category').in('id', [...new Set(postIds)])
                    .then(({ data }) => {
                        (data || []).forEach(row => {
                            if (row && row.id !== undefined) meta.posts[String(row.id)] = row;
                        });
                    }).catch(() => {})
            );
            if (!Array.isArray(window.GLOBAL_CATEGORIES) || !window.GLOBAL_CATEGORIES.length) {
                jobs.push(
                    sb.from('program_categories').select('code, name, type')
                        .then(({ data }) => {
                            if (Array.isArray(data)) meta.categories = data;
                        }).catch(() => {})
                );
            }
        }
        if (formIds.length) {
            jobs.push(
                sb.from('custom_forms').select('id, title').in('id', [...new Set(formIds)])
                    .then(({ data }) => {
                        (data || []).forEach(row => {
                            if (row && row.id !== undefined) meta.forms[String(row.id).toLowerCase()] = row;
                        });
                    }).catch(() => {})
            );
        }
        if (jobs.length) await Promise.all(jobs);
        return meta;
    }

    function formatPageLabel(pageKey, meta) {
        const key = String(pageKey || 'index').trim();
        if (key === 'view') return '게시글 상세 (이전 통합 집계)';
        if (key === 'form') return '설문 · 투표 폼 (이전 통합 집계)';
        if (PAGE_LABELS[key]) return PAGE_LABELS[key];
        const parts = key.split('/');
        if (parts.length === 2) {
            const [base, code] = parts;
            if (base === 'view') {
                const post = meta?.posts?.[String(code)];
                if (post) {
                    const catName = getCategoryDisplayName(post.category);
                    const prefix = catName ? `[${catName}] ` : '게시글 · ';
                    return `${prefix}${post.title || `#${code}`}`;
                }
                return `게시글 #${code}`;
            }
            if (base === 'form') {
                const form = meta?.forms?.[String(code).toLowerCase()];
                if (form && form.title) return `설문 · ${form.title}`;
                return `설문 · 투표 폼 #${code.slice(0, 8)}`;
            }
            const cleanName = getCategoryDisplayName(code);
            const prefix = base === 'child' ? '교육' : base === 'program' ? '행사' : base === 'notice' ? '게시판' : base === 'page' ? '페이지' : base;
            return `${prefix} · ${cleanName}`;
        }
        return key;
    }

    function toCategoryGroupKey(pageKey) {
        const key = String(pageKey || 'index').trim();
        if (key.startsWith('view/') || key.startsWith('form/')) return key;
        return key.split('/')[0] || 'index';
    }

    function formatGroupLabel(groupKey, meta) {
        const key = String(groupKey || 'index').trim();
        if (key === 'view') return '📄 게시글 상세 (이전 통합 집계)';
        if (key === 'form') return '📝 설문 · 투표 (이전 통합 집계)';
        if (key.startsWith('view/')) return `📄 ${formatPageLabel(key, meta)}`;
        if (key.startsWith('form/')) return `📝 ${formatPageLabel(key, meta)}`;
        return GROUP_LABELS[key] || formatPageLabel(key, meta);
    }

    function computePeriodStartIso(todayRaw, periodDays) {
        const clean = formatIsoDate(todayRaw);
        const m = clean.match(/^(\d{4})-(\d{2})-(\d{2})$/);
        const days = Math.max(1, Number(periodDays || 14));
        const baseMs = m
            ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
            : (Date.now() + 9 * 3600 * 1000);
        const start = new Date(baseMs - (days - 1) * 86400000);
        const y = start.getUTCFullYear();
        const mo = String(start.getUTCMonth() + 1).padStart(2, '0');
        const d = String(start.getUTCDate()).padStart(2, '0');
        return `${y}-${mo}-${d}`;
    }

    async function fetchPeriodVisitRows(sb, startIso) {
        if (!sb || typeof sb.from !== 'function' || !startIso) return [];
        try {
            const q = sb.from('site_daily_visits').select('page_key, page_views, unique_visitors');
            if (!q || typeof q.gte !== 'function') return [];
            const { data, error } = await q.gte('visit_date', startIso).limit(5000);
            if (error || !Array.isArray(data)) return [];
            return data;
        } catch (_) {
            return [];
        }
    }

    function buildCategoryBreakdown(visitRows, rpcBreakdown, topPages) {
        if (Array.isArray(visitRows) && visitRows.length) {
            const acc = {};
            visitRows.forEach(r => {
                const gk = toCategoryGroupKey(r?.page_key);
                if (!acc[gk]) acc[gk] = { group_key: gk, views: 0, visitors: 0 };
                acc[gk].views += Number(r?.page_views ?? r?.views ?? 0);
                acc[gk].visitors += Number(r?.unique_visitors ?? r?.visitors ?? 0);
            });
            return Object.values(acc).filter(c => c.views > 0).sort((a, b) => b.views - a.views);
        }

        if (Array.isArray(rpcBreakdown) && rpcBreakdown.length) {
            const hasGranular = rpcBreakdown.some(c => {
                const k = String(c?.group_key || '');
                return k.startsWith('view/') || k.startsWith('form/');
            });
            if (hasGranular) return rpcBreakdown;

            const merged = rpcBreakdown.map(c => ({
                group_key: String(c?.group_key || 'index'),
                views: Number(c?.views || 0),
                visitors: Number(c?.visitors || 0)
            }));
            ['view', 'form'].forEach(prefix => {
                const singles = (Array.isArray(topPages) ? topPages : []).filter(p => String(p?.page_key || '').startsWith(prefix + '/'));
                if (!singles.length) return;
                const bucketIdx = merged.findIndex(c => c.group_key === prefix);
                let singleViews = 0;
                let singleVisitors = 0;
                singles.forEach(s => {
                    const vw = Number(s.views || 0);
                    const vs = Number(s.visitors || 0);
                    singleViews += vw;
                    singleVisitors += vs;
                    merged.push({ group_key: String(s.page_key), views: vw, visitors: vs });
                });
                if (bucketIdx >= 0) {
                    const remViews = merged[bucketIdx].views - singleViews;
                    const remVisitors = Math.max(0, merged[bucketIdx].visitors - singleVisitors);
                    if (remViews > 0) {
                        merged[bucketIdx].views = remViews;
                        merged[bucketIdx].visitors = remVisitors;
                    } else {
                        merged.splice(bucketIdx, 1);
                    }
                }
            });
            return merged.filter(c => c.views > 0).sort((a, b) => b.views - a.views);
        }

        return Object.values((Array.isArray(topPages) ? topPages : []).reduce((acc, p) => {
            const gk = toCategoryGroupKey(p?.page_key);
            if (!acc[gk]) acc[gk] = { group_key: gk, views: 0, visitors: 0 };
            acc[gk].views += Number(p?.views || 0);
            acc[gk].visitors += Number(p?.visitors || 0);
            return acc;
        }, {})).filter(c => c.views > 0).sort((a, b) => b.views - a.views);
    }

    function formatNum(n) {
        const num = Number(n || 0);
        return Number.isFinite(num) ? num.toLocaleString('ko-KR') : '0';
    }

    function formatIsoDate(raw) {
        const m = String(raw || '').match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
        if (!m) return String(raw || '').trim();
        return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    }

    function formatShortDate(raw) {
        const m = String(raw || '').match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
        if (m) return `${Number(m[2])}/${Number(m[3])}`;
        return String(raw || '').trim();
    }

    function formatKstTimeNow() {
        try {
            return new Intl.DateTimeFormat('ko-KR', {
                timeZone: 'Asia/Seoul',
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
                hour12: false
            }).format(new Date());
        } catch (_) {
            return new Date().toTimeString().slice(0, 8);
        }
    }

    function computeWeekdayStats(daily) {
        const labels = ['월', '화', '수', '목', '금', '토', '일'];
        const buckets = labels.map(label => ({ label, visitors: 0, views: 0, days: 0 }));
        (daily || []).forEach(d => {
            const iso = formatIsoDate(d.date);
            const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
            if (!m) return;
            const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
            const idx = (dt.getUTCDay() + 6) % 7; // Mon=0 .. Sun=6
            buckets[idx].visitors += Number(d.visitors || 0);
            buckets[idx].views += Number(d.views || 0);
            buckets[idx].days += 1;
        });
        return buckets.map(b => ({
            label: b.label,
            avgVisitors: b.days > 0 ? Math.round((b.visitors / b.days) * 10) / 10 : 0,
            avgViews: b.days > 0 ? Math.round((b.views / b.days) * 10) / 10 : 0,
            totalVisitors: b.visitors
        }));
    }

    function validateAnalyticsIds(gaRaw, naverRaw) {
        const ga = String(gaRaw || '').trim().toUpperCase();
        const naver = String(naverRaw || '').trim();
        if (ga && !/^G-[A-Z0-9]{6,15}$/.test(ga)) {
            return { ok: false, message: 'Google Analytics 4 측정 ID 형식이 올바르지 않습니다. (예: G-ABCD1234EF)' };
        }
        if (naver && !/^[a-zA-Z0-9]{8,32}$/.test(naver)) {
            return { ok: false, message: '네이버 애널리틱스 사이트 ID는 영문·숫자 8~32자리여야 합니다.' };
        }
        return { ok: true, ga, naver };
    }
    window.validateNkAnalyticsIds = validateAnalyticsIds;

    async function fetchExternalIds() {
        const sb = getSb();
        if (!sb) return cachedAnalyticsIds;
        try {
            const { data } = await sb.from('site_config').select('popup_link').eq('id', 1).maybeSingle();
            const extra = typeof window.parseNkHeroExtraStyle === 'function'
                ? window.parseNkHeroExtraStyle(data?.popup_link)
                : {};
            cachedAnalyticsIds = {
                gaMeasurementId: String(extra.gaMeasurementId || '').trim(),
                naverAnalyticsId: String(extra.naverAnalyticsId || '').trim()
            };
        } catch (_) {}
        return cachedAnalyticsIds;
    }

    function renderExternalStatusPills(ids) {
        const adminBadge = `<span class="nk-vis-pill is-on" title="관리자 로그인 브라우저의 방문·클릭·검색은 접속 통계에서 자동 제외됩니다.">🛡️ 관리자 집계 제외됨</span>`;
        const gaBadge = ids.gaMeasurementId
            ? `<span class="nk-vis-pill is-on">GA4 연동됨 (${esc(ids.gaMeasurementId)})</span>`
            : `<span class="nk-vis-pill">GA4 미설정</span>`;
        const naverBadge = ids.naverAnalyticsId
            ? `<span class="nk-vis-pill is-on">네이버 애널리틱스 연동됨</span>`
            : `<span class="nk-vis-pill">네이버 애널리틱스 미설정</span>`;
        return `
            <div class="nk-vis-ext-bar">
                <div class="nk-vis-ext-pills">${adminBadge}${gaBadge}${naverBadge}</div>
                <div class="nk-vis-ext-actions">
                    ${ids.gaMeasurementId ? '<a href="https://analytics.google.com/" target="_blank" rel="noopener noreferrer" class="adm-btn adm-btn-secondary adm-btn-sm" style="text-decoration:none;">GA4 열기 ↗</a>' : ''}
                    ${ids.naverAnalyticsId ? '<a href="https://analytics.naver.com/" target="_blank" rel="noopener noreferrer" class="adm-btn adm-btn-secondary adm-btn-sm" style="text-decoration:none;">네이버 열기 ↗</a>' : ''}
                    <button type="button" class="adm-btn adm-btn-secondary adm-btn-sm" onclick="nkJumpToAnalyticsSettings()">연동 설정</button>
                </div>
            </div>
        `;
    }

    window.nkJumpToAnalyticsSettings = function () {
        const nav = document.querySelector(".nav-item[onclick*=\"'settings'\"]") || document.querySelectorAll('.nav-item')[5];
        if (typeof window.switchTab === 'function' && nav) window.switchTab('settings', nav);
        setTimeout(() => {
            const box = document.getElementById('settings-analytics-box');
            if (box) box.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 80);
    };

    window.nkCopyVisitorSql = async function () {
        try {
            await navigator.clipboard.writeText(SETUP_SQL_SNIPPET);
            if (typeof window.showToast === 'function') window.showToast('확장 방문자 통계 v2 SQL이 복사되었습니다! Supabase SQL Editor에 붙여넣고 Run을 눌러주세요. (기존 데이터 유지)', 'success');
        } catch (_) {
            const ta = document.getElementById('nk-visitor-sql-preview');
            if (ta) {
                ta.style.display = 'block';
                ta.select();
            }
            if (typeof window.showToast === 'function') window.showToast('아래 SQL을 직접 복사해 Supabase SQL Editor에서 실행해주세요.', 'info');
        }
    };

    window.nkSetVisitorPeriod = function (days) {
        currentPeriodDays = Number(days) || 14;
        window.loadVisitorAnalytics(currentPeriodDays);
    };

    window.saveAnalyticsIdsOnly = async function () {
        const sb = getSb();
        if (!sb) return;
        const gaInput = document.getElementById('conf-ga-id');
        const naverInput = document.getElementById('conf-naver-analytics-id');
        const check = validateAnalyticsIds(gaInput?.value, naverInput?.value);
        if (!check.ok) {
            if (typeof window.showToast === 'function') window.showToast(check.message, 'error');
            return;
        }
        try {
            const { data, error: readErr } = await sb.from('site_config').select('popup_link').eq('id', 1).maybeSingle();
            if (readErr) throw readErr;
            const prev = typeof window.parseNkHeroExtraStyle === 'function'
                ? window.parseNkHeroExtraStyle(data?.popup_link)
                : {};
            const next = Object.assign({}, prev, {
                gaMeasurementId: check.ga,
                naverAnalyticsId: check.naver
            });
            const { error } = await sb.from('site_config').update({
                popup_link: JSON.stringify(next),
                updated_at: new Date()
            }).eq('id', 1);
            if (error) throw error;
            if (gaInput) gaInput.value = check.ga;
            if (naverInput) naverInput.value = check.naver;
            cachedAnalyticsIds = { gaMeasurementId: check.ga, naverAnalyticsId: check.naver };
            if (typeof window.showToast === 'function') {
                window.showToast('방문자 분석 연동 ID가 저장되었습니다. 이제 홈페이지 접속 시 자동 반영됩니다.', 'success');
            }
            window.loadVisitorAnalytics(currentPeriodDays);
        } catch (err) {
            if (typeof window.showToast === 'function') window.showToast('분석 ID 저장 실패: ' + (err?.message || err), 'error');
        }
    };

    window.loadVisitorAnalytics = async function (days) {
        const container = document.getElementById('dashboard-visitors');
        if (!container) return;
        const sb = getSb();
        if (!sb) return;
        try { localStorage.setItem('nk_analytics_exclude_admin', '1'); } catch (_) {}
        const period = Number(days) || currentPeriodDays || 14;
        currentPeriodDays = period;

        container.innerHTML = `
            <div class="nk-vis-card">
                <div class="nk-vis-head">
                    <h2 class="nk-vis-title">📊 홈페이지 접속자 통계</h2>
                    <span class="nk-vis-sub">불러오는 중...</span>
                </div>
            </div>
        `;

        const [extIds, rpcRes] = await Promise.all([
            fetchExternalIds(),
            (typeof sb.rpc === 'function'
                ? sb.rpc('get_site_visit_stats', { p_days: period }).then(r => r).catch(error => ({ data: null, error }))
                : Promise.resolve({ data: null, error: { message: 'RPC unavailable' } }))
        ]);

        const { data, error } = rpcRes || {};
        if (error || !data) {
            const msg = String(error?.message || '');
            const needsSetup = /get_site_visit_stats|does not exist|Could not find the function|404|PGRST202/i.test(msg);
            container.innerHTML = `
                <div class="nk-vis-card">
                    <div class="nk-vis-head">
                        <div>
                            <h2 class="nk-vis-title">📊 홈페이지 접속자 통계</h2>
                            <p class="nk-vis-sub">자체 집계(Supabase) + Google Analytics 4 / 네이버 애널리틱스 통합 현황</p>
                        </div>
                        <button type="button" class="adm-btn adm-btn-secondary adm-btn-sm" onclick="loadVisitorAnalytics(${period})">새로고침</button>
                    </div>
                    ${renderExternalStatusPills(extIds)}
                    <div class="nk-vis-setup-box">
                        <strong>${needsSetup ? '⚙️ 자체 방문자 통계 초기 설정이 필요합니다 (1회만 실행)' : '방문자 통계를 불러오지 못했습니다.'}</strong>
                        <p>${needsSetup
                            ? '아래 버튼을 눌러 SQL을 복사한 뒤 <b>Supabase → SQL Editor</b>에 붙여넣고 <b>Run</b>을 누르면 일별 추이·시간대·유입 경로·전환·검색어 통계가 자동으로 집계됩니다.'
                            : esc(msg || '잠시 후 새로고침해 주세요.')}</p>
                        <div class="nk-vis-setup-actions">
                            <button type="button" class="adm-btn adm-btn-primary adm-btn-sm" onclick="nkCopyVisitorSql()">📋 방문자 통계 SQL 복사</button>
                            <button type="button" class="adm-btn adm-btn-secondary adm-btn-sm" onclick="nkJumpToAnalyticsSettings()">GA4 · 네이버 ID 입력하기</button>
                        </div>
                        <textarea id="nk-visitor-sql-preview" readonly style="display:none;width:100%;height:140px;margin-top:10px;font-family:monospace;font-size:12px;padding:8px;border:1px solid #cbd5e1;border-radius:8px;">${esc(SETUP_SQL_SNIPPET)}</textarea>
                    </div>
                </div>
            `;
            return;
        }

        const isV2 = Number(data.suite_version || 1) >= 2;
        const todayV = Number(data.today_visitors || 0);
        const todayPV = Number(data.today_views || 0);
        const yestV = Number(data.yesterday_visitors || 0);
        const yestPV = Number(data.yesterday_views || 0);
        const monthV = Number(data.month_visitors || 0);
        const monthPV = Number(data.month_views || 0);
        const totalV = Number(data.total_visitors || 0);
        const totalPV = Number(data.total_views || 0);
        const mobV = Number(data.mobile_visitors || 0);
        const pcV = Number(data.desktop_visitors || 0);
        const devTotal = mobV + pcV;
        const mobPct = devTotal > 0 ? Math.round((mobV / devTotal) * 100) : 0;
        const pcPct = devTotal > 0 ? (100 - mobPct) : 0;

        const newV = Number(data.new_visitors || 0);
        const retV = Number(data.returning_visitors || 0);
        const nrTotal = newV + retV;
        const newPct = nrTotal > 0 ? Math.round((newV / nrTotal) * 100) : 0;
        const retPct = nrTotal > 0 ? (100 - newPct) : 0;

        const diffYest = todayV - yestV;
        const diffBadge = yestV === 0 && todayV === 0
            ? ''
            : diffYest > 0
                ? `<span class="nk-vis-delta is-up">▲ 어제보다 +${formatNum(diffYest)}</span>`
                : diffYest < 0
                    ? `<span class="nk-vis-delta is-down">▼ 어제보다 ${formatNum(diffYest)}</span>`
                    : `<span class="nk-vis-delta">어제와 동일</span>`;

        const daily = Array.isArray(data.daily) ? data.daily : [];
        const maxVal = Math.max(1, ...daily.map(d => Math.max(Number(d.visitors || 0), Number(d.views || 0))));
        const labelStep = daily.length > 20 ? 5 : daily.length > 10 ? 2 : 1;

        const barsHtml = daily.map((d, i) => {
            const v = Number(d.visitors || 0);
            const pv = Number(d.views || 0);
            const vH = Math.max(v > 0 ? 6 : 2, Math.round((v / maxVal) * 100));
            const pvH = Math.max(pv > 0 ? 6 : 2, Math.round((pv / maxVal) * 100));
            const showDate = (i === 0 || i === daily.length - 1 || i % labelStep === 0);
            const isToday = i === daily.length - 1;
            const cleanDate = formatIsoDate(d.date);
            const titleAttr = `${esc(cleanDate)} · 방문자 ${formatNum(v)}명 / 조회수 ${formatNum(pv)}회 (모바일 ${formatNum(d.mobile || 0)} · PC ${formatNum(d.desktop || 0)})`;
            return `
                <div class="nk-vis-bar-col${isToday ? ' is-today' : ''}" title="${titleAttr}">
                    <span class="nk-vis-bar-num">${v > 0 ? formatNum(v) : ''}</span>
                    <div class="nk-vis-bar-pair">
                        <span class="nk-vis-bar-pv" style="height:${pvH}%"></span>
                        <span class="nk-vis-bar-uv" style="height:${vH}%"></span>
                    </div>
                    <span class="nk-vis-bar-lbl">${showDate ? esc(formatShortDate(d.date)) : ''}</span>
                </div>
            `;
        }).join('');

        const topPages = Array.isArray(data.top_pages) ? data.top_pages : [];
        const periodStartIso = computePeriodStartIso(data.today_date, period);
        const periodVisitRows = await fetchPeriodVisitRows(sb, periodStartIso);
        const rawCats = buildCategoryBreakdown(periodVisitRows, data.category_breakdown, topPages);
        const metaTargets = [
            ...topPages,
            ...rawCats.map(c => ({ page_key: c.group_key }))
        ];
        const topPageMeta = await resolveTopPageMetadata(sb, metaTargets);
        const topPagesHtml = topPages.length === 0
            ? '<li style="color:#64748b;text-align:center;padding:18px 0;">아직 집계된 페이지 방문 기록이 없습니다.</li>'
            : topPages.map((p, idx) => {
                const label = formatPageLabel(p.page_key, topPageMeta);
                const href = buildPageHref(p.page_key);
                const titleEl = href
                    ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer" class="t nk-vis-page-link" title="${esc(label)}">${esc(label)}</a>`
                    : `<span class="t" title="${esc(label)}">${esc(label)}</span>`;
                return `
                <li>
                    <span style="display:flex;align-items:center;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                        <span class="rank">${idx + 1}</span>
                        ${titleEl}
                    </span>
                    <span class="v">${formatNum(p.views)}회 <small style="color:#64748b;font-weight:500;">(${formatNum(p.visitors)}명)</small></span>
                </li>
            `;
            }).join('');

        /* 1. 핵심 행동(전환) 통계 */
        const evPeriodMap = {};
        (Array.isArray(data.events) ? data.events : []).forEach(e => { evPeriodMap[e.event_key] = Number(e.count || 0); });
        const evTodayMap = {};
        (Array.isArray(data.events_today) ? data.events_today : []).forEach(e => { evTodayMap[e.event_key] = Number(e.count || 0); });
        const eventsHtml = EVENT_META.map(em => {
            const cnt = evPeriodMap[em.key] || 0;
            const todayCnt = evTodayMap[em.key] || 0;
            return `
                <div class="nk-vis-evt-card">
                    <div class="nk-vis-evt-lbl">${em.icon} ${esc(em.label)}</div>
                    <div class="nk-vis-evt-val">${formatNum(cnt)}<span>회</span>${todayCnt > 0 ? `<em class="nk-vis-evt-today">오늘 +${formatNum(todayCnt)}</em>` : ''}</div>
                </div>
            `;
        }).join('');

        /* 2. 시간대별 접속 분포 (0~23시) */
        const hourly = Array.isArray(data.hourly) && data.hourly.length === 24
            ? data.hourly
            : Array.from({ length: 24 }, (_, hour) => ({ hour, views: 0, visitors: 0 }));
        const maxHourVal = Math.max(1, ...hourly.map(h => Number(h.views || 0)));
        const peakHour = hourly.reduce((best, cur) => (Number(cur.views || 0) > Number(best.views || 0) ? cur : best), { hour: 0, views: 0 });
        const hourlyBarsHtml = hourly.map(h => {
            const hr = Number(h.hour || 0);
            const vw = Number(h.views || 0);
            const pct = Math.max(vw > 0 ? 8 : 3, Math.round((vw / maxHourVal) * 100));
            const isPeak = vw > 0 && hr === Number(peakHour.hour);
            const showLbl = (hr % 3 === 0 || hr === 23);
            return `
                <div class="nk-vis-hr-col${isPeak ? ' is-peak' : ''}" title="${hr}시~${hr + 1}시 · 조회 ${formatNum(vw)}회 / 방문 ${formatNum(h.visitors || 0)}명">
                    <div class="nk-vis-hr-bar-wrap"><span class="nk-vis-hr-bar" style="height:${pct}%"></span></div>
                    <span class="nk-vis-hr-lbl">${showLbl ? `${hr}` : ''}</span>
                </div>
            `;
        }).join('');

        /* 3. 요일별 평균 접속 패턴 (월~일) */
        const weekdays = computeWeekdayStats(daily);
        const maxWd = Math.max(1, ...weekdays.map(w => w.avgVisitors));
        const peakWd = weekdays.reduce((best, cur) => (cur.avgVisitors > best.avgVisitors ? cur : best), { label: '', avgVisitors: 0 });
        const weekdayBarsHtml = weekdays.map(w => {
            const pct = Math.max(w.avgVisitors > 0 ? 10 : 4, Math.round((w.avgVisitors / maxWd) * 100));
            const isPeak = w.avgVisitors > 0 && w.label === peakWd.label;
            return `
                <div class="nk-vis-wd-col${isPeak ? ' is-peak' : ''}" title="${w.label}요일 평균 방문자 ${w.avgVisitors}명 · 평균 조회수 ${w.avgViews}회">
                    <span class="nk-vis-bar-num">${w.avgVisitors > 0 ? w.avgVisitors : ''}</span>
                    <div class="nk-vis-hr-bar-wrap"><span class="nk-vis-wd-bar" style="height:${pct}%"></span></div>
                    <span class="nk-vis-hr-lbl">${w.label}</span>
                </div>
            `;
        }).join('');

        /* 4. 유입 경로 분석 */
        const referrers = Array.isArray(data.referrers) ? data.referrers : [];
        const refTotal = referrers.reduce((sum, r) => sum + Number(r.visitors || 0), 0);
        const refHtml = referrers.length === 0
            ? '<p class="nk-vis-empty">아직 집계된 유입 경로 데이터가 없습니다.</p>'
            : referrers.map(r => {
                const m = REFERRER_META[r.source_key] || REFERRER_META.other;
                const cnt = Number(r.visitors || 0);
                const pct = refTotal > 0 ? Math.round((cnt / refTotal) * 100) : 0;
                return `
                    <div class="nk-vis-hrow">
                        <div class="nk-vis-hrow-top"><span>${m.label}</span><strong>${pct}% <small>(${formatNum(cnt)}명)</small></strong></div>
                        <div class="nk-vis-htrack"><span style="width:${pct}%;background:${m.color}"></span></div>
                    </div>
                `;
            }).join('');

        /* 5. 행사 · 교재별 관심도 (교육·행사 메뉴 및 해당 카테고리 게시글만 집계) */
        const filteredCats = rawCats.filter(c => isEduOrEventGroupKey(c.group_key, topPageMeta));
        const catTotal = filteredCats.reduce((sum, c) => sum + Number(c.views || 0), 0);
        const catHtml = filteredCats.length === 0
            ? '<p class="nk-vis-empty">아직 집계된 행사 · 교재 데이터가 없습니다.</p>'
            : filteredCats.slice(0, 8).map(c => {
                const lbl = formatGroupLabel(c.group_key, topPageMeta);
                const href = buildPageHref(c.group_key);
                const labelEl = href && String(c.group_key || '').startsWith('view/')
                    ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer" class="nk-vis-page-link" title="${esc(lbl)}">${esc(lbl)}</a>`
                    : `<span title="${esc(lbl)}">${esc(lbl)}</span>`;
                const vw = Number(c.views || 0);
                const pct = catTotal > 0 ? Math.round((vw / catTotal) * 100) : 0;
                return `
                    <div class="nk-vis-hrow">
                        <div class="nk-vis-hrow-top">${labelEl}<strong>${pct}% <small>(${formatNum(vw)}회)</small></strong></div>
                        <div class="nk-vis-htrack"><span style="width:${pct}%;background:#172451"></span></div>
                    </div>
                `;
            }).join('');

        const rawSubjectsSource = Array.isArray(data.top_subjects) && data.top_subjects.length
            ? data.top_subjects
            : topPages;
        const rawSubjects = rawSubjectsSource.filter(p => /^(child|program)\//.test(String(p?.page_key || '')));
        const subjectChipsHtml = rawSubjects.length
            ? `<div class="nk-vis-sub-chips">${rawSubjects.slice(0, 6).map(s => `<span class="nk-vis-sub-chip">${esc(formatPageLabel(s.page_key, topPageMeta))} <b>${formatNum(s.views)}</b></span>`).join('')}</div>`
            : '';

        /* 6. 인기 검색어 TOP 10 */
        const searches = Array.isArray(data.top_searches) ? data.top_searches : [];
        const searchHtml = searches.length === 0
            ? '<p class="nk-vis-empty">아직 집계된 사이트 내 검색어가 없습니다.</p>'
            : `<ul class="stat-list nk-vis-top-list">${searches.map((s, idx) => `
                <li>
                    <span style="display:flex;align-items:center;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                        <span class="rank">${idx + 1}</span>
                        <span class="t">${esc(s.keyword)}</span>
                    </span>
                    <span class="v">${formatNum(s.count)}회</span>
                </li>
            `).join('')}</ul>`;

        const periodBtns = [7, 14, 30].map(d => `
            <button type="button" class="nk-vis-tab${period === d ? ' is-active' : ''}" onclick="nkSetVisitorPeriod(${d})">${d}일</button>
        `).join('');

        const todayLabel = formatIsoDate(data.today_date) || '';
        const refreshedTime = formatKstTimeNow();

        const v2UpgradeBanner = !isV2 ? `
            <div class="nk-vis-upgrade-bar">
                <div>
                    <strong>✨ 확장 통계 v2 (시간대·유입경로·전환·검색어·신규/재방문) 활성화 안내</strong>
                    <span>아래 버튼으로 SQL을 복사해 <b>Supabase → SQL Editor</b>에서 1회 실행하면 기존 데이터를 유지한 채 모든 확장 통계가 자동 집계됩니다.</span>
                </div>
                <button type="button" class="adm-btn adm-btn-primary adm-btn-sm" onclick="nkCopyVisitorSql()">📋 확장 통계 v2 SQL 복사</button>
                <textarea id="nk-visitor-sql-preview" readonly style="display:none;width:100%;height:120px;margin-top:8px;font-family:monospace;font-size:12px;padding:8px;border:1px solid #cbd5e1;border-radius:8px;">${esc(SETUP_SQL_SNIPPET)}</textarea>
            </div>
        ` : '';

        const nrRowHtml = nrTotal > 0 ? `
            <div class="nk-vis-device-row" style="margin-top:8px;">
                <span>🆕 신규 <b>${newPct}%</b> (${formatNum(newV)}명)</span>
                <div class="nk-vis-device-track" aria-hidden="true">
                    <span style="width:${newPct}%;background:#0284c7"></span>
                </div>
                <span>🔄 재방문 <b>${retPct}%</b> (${formatNum(retV)}명)</span>
            </div>
        ` : '';

        lastLoadedReport = {
            period,
            todayLabel: todayLabel || formatIsoDate(new Date().toISOString()),
            refreshedTime,
            todayV, todayPV, yestV, yestPV, monthV, monthPV, totalV, totalPV,
            mobV, pcV, mobPct, pcPct, newV, retV, newPct, retPct,
            daily,
            topPages: topPages.map(p => ({ label: formatPageLabel(p.page_key, topPageMeta), views: Number(p.views || 0), visitors: Number(p.visitors || 0) })),
            events: EVENT_META.map(em => ({ label: em.label, count: evPeriodMap[em.key] || 0, today: evTodayMap[em.key] || 0 })),
            referrers: referrers.map(r => ({ label: (REFERRER_META[r.source_key] || REFERRER_META.other).label.replace(/^[^\p{L}\p{N}]+/u, '').trim(), visitors: Number(r.visitors || 0) })),
            interestCats: filteredCats.slice(0, 8).map(c => ({ label: formatGroupLabel(c.group_key, topPageMeta).replace(/^[^\p{L}\p{N}\[]+/u, '').trim(), views: Number(c.views || 0), pct: catTotal > 0 ? Math.round((Number(c.views || 0) / catTotal) * 100) : 0 })),
            searches: searches.map(s => ({ keyword: s.keyword, count: Number(s.count || 0) }))
        };

        container.innerHTML = `
            <div class="nk-vis-card">
                <div class="nk-vis-head">
                    <div>
                        <h2 class="nk-vis-title">📊 홈페이지 접속자 통계</h2>
                        <p class="nk-vis-sub">${todayLabel ? `기준일 ${esc(todayLabel)} · ` : ''}조회 시각 ${esc(refreshedTime)} (KST) · 순 방문자(브라우저 1일 1회) &amp; 페이지뷰</p>
                    </div>
                    <div class="nk-vis-controls">
                        <div class="nk-vis-tabs" role="group" aria-label="조회 기간">${periodBtns}</div>
                        <button type="button" id="btn-copy-visitor-report" class="adm-btn adm-btn-secondary adm-btn-sm" onclick="nkCopyVisitorReport()">📋 요약 복사</button>
                        <button type="button" id="btn-export-visitor-csv" class="adm-btn adm-btn-secondary adm-btn-sm" onclick="nkDownloadVisitorCsv()">📥 CSV 저장</button>
                        <button type="button" class="adm-btn adm-btn-secondary adm-btn-sm" onclick="loadVisitorAnalytics(${period})">새로고침</button>
                    </div>
                </div>

                ${renderExternalStatusPills(extIds)}
                ${v2UpgradeBanner}

                <div class="nk-vis-kpis">
                    <div class="nk-vis-kpi is-primary">
                        <div class="nk-vis-kpi-label">오늘 방문자</div>
                        <div class="nk-vis-kpi-val">${formatNum(todayV)}<span>명</span></div>
                        <div class="nk-vis-kpi-meta">조회수 ${formatNum(todayPV)}회 ${diffBadge}</div>
                    </div>
                    <div class="nk-vis-kpi">
                        <div class="nk-vis-kpi-label">어제 방문자</div>
                        <div class="nk-vis-kpi-val">${formatNum(yestV)}<span>명</span></div>
                        <div class="nk-vis-kpi-meta">조회수 ${formatNum(yestPV)}회</div>
                    </div>
                    <div class="nk-vis-kpi">
                        <div class="nk-vis-kpi-label">이번 달 방문자</div>
                        <div class="nk-vis-kpi-val">${formatNum(monthV)}<span>명</span></div>
                        <div class="nk-vis-kpi-meta">조회수 ${formatNum(monthPV)}회</div>
                    </div>
                    <div class="nk-vis-kpi">
                        <div class="nk-vis-kpi-label">전체 누적 방문자</div>
                        <div class="nk-vis-kpi-val">${formatNum(totalV)}<span>명</span></div>
                        <div class="nk-vis-kpi-meta">누적 조회수 ${formatNum(totalPV)}회</div>
                    </div>
                </div>

                <div class="nk-vis-grid">
                    <div class="nk-vis-panel">
                        <div class="nk-vis-panel-head">
                            <strong>최근 ${period}일 일별 접속 추이</strong>
                            <span class="nk-vis-legend">
                                <span><i class="is-uv"></i>순 방문자</span>
                                <span><i class="is-pv"></i>페이지뷰</span>
                            </span>
                        </div>
                        <div class="nk-vis-bars" role="img" aria-label="최근 ${period}일 방문자 추이 차트">${barsHtml}</div>
                        <div class="nk-vis-device-row">
                            <span>📱 모바일 <b>${mobPct}%</b> (${formatNum(mobV)}명)</span>
                            <div class="nk-vis-device-track" aria-hidden="true">
                                <span style="width:${mobPct}%"></span>
                            </div>
                            <span>💻 PC <b>${pcPct}%</b> (${formatNum(pcV)}명)</span>
                        </div>
                        ${nrRowHtml}
                    </div>
                    <div class="nk-vis-panel">
                        <div class="nk-vis-panel-head">
                            <strong>최근 ${period}일 인기 페이지</strong>
                            <span style="font-size:0.78rem;color:#64748b;">조회수(방문자)</span>
                        </div>
                        <ul class="stat-list nk-vis-top-list">${topPagesHtml}</ul>
                    </div>
                </div>

                <div class="nk-vis-section-block">
                    <div class="nk-vis-panel-head" style="margin-bottom:10px;">
                        <strong>🎯 최근 ${period}일 핵심 행동(전환) 통계</strong>
                        <span style="font-size:0.78rem;color:#64748b;">클릭 · 제출 기준</span>
                    </div>
                    <div class="nk-vis-evt-grid">${eventsHtml}</div>
                </div>

                <div class="nk-vis-grid nk-vis-section-block">
                    <div class="nk-vis-panel">
                        <div class="nk-vis-panel-head">
                            <strong>⏰ 시간대별 접속 분포 (0~23시 KST)</strong>
                            <span style="font-size:0.78rem;color:#64748b;">${Number(peakHour.views || 0) > 0 ? `피크 ${peakHour.hour}시~${Number(peakHour.hour) + 1}시 (${formatNum(peakHour.views)}회)` : '데이터 수집 중'}</span>
                        </div>
                        <div class="nk-vis-hr-bars" role="img" aria-label="시간대별 접속 분포">${hourlyBarsHtml}</div>
                    </div>
                    <div class="nk-vis-panel">
                        <div class="nk-vis-panel-head">
                            <strong>📅 요일별 평균 방문자 (월~일)</strong>
                            <span style="font-size:0.78rem;color:#64748b;">${peakWd.avgVisitors > 0 ? `최다: ${peakWd.label}요일 (평균 ${peakWd.avgVisitors}명)` : '데이터 수집 중'}</span>
                        </div>
                        <div class="nk-vis-wd-bars" role="img" aria-label="요일별 평균 방문자">${weekdayBarsHtml}</div>
                    </div>
                </div>

                <div class="nk-vis-grid-3 nk-vis-section-block">
                    <div class="nk-vis-panel">
                        <div class="nk-vis-panel-head">
                            <strong>🔗 유입 경로 분석</strong>
                            <span style="font-size:0.78rem;color:#64748b;">${refTotal > 0 ? `총 ${formatNum(refTotal)}세션` : ''}</span>
                        </div>
                        ${refHtml}
                    </div>
                    <div class="nk-vis-panel">
                        <div class="nk-vis-panel-head">
                            <strong>📚 행사 · 교재별 관심도</strong>
                            <span style="font-size:0.78rem;color:#64748b;">조회 비중</span>
                        </div>
                        ${catHtml}
                        ${subjectChipsHtml}
                    </div>
                    <div class="nk-vis-panel">
                        <div class="nk-vis-panel-head">
                            <strong>🔍 사이트 내 인기 검색어 TOP 10</strong>
                            <span style="font-size:0.78rem;color:#64748b;">최근 ${period}일</span>
                        </div>
                        ${searchHtml}
                    </div>
                </div>
            </div>
        `;
    };

    function csvSafeCell(val) {
        let s = String(val ?? '');
        if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
        return '"' + s.replace(/"/g, '""') + '"';
    }

    window.nkBuildVisitorReportText = function () {
        const r = lastLoadedReport;
        if (!r) return '';
        const lines = [
            `[뉴키즈 홈페이지 접속 통계 리포트 · 최근 ${r.period}일]`,
            `기준일: ${r.todayLabel} (${r.refreshedTime} KST)`,
            '',
            `■ 방문자 현황`,
            `- 오늘: ${formatNum(r.todayV)}명 (조회 ${formatNum(r.todayPV)}회)`,
            `- 어제: ${formatNum(r.yestV)}명 (조회 ${formatNum(r.yestPV)}회)`,
            `- 이번 달: ${formatNum(r.monthV)}명 (조회 ${formatNum(r.monthPV)}회)`,
            `- 전체 누적: ${formatNum(r.totalV)}명 (조회 ${formatNum(r.totalPV)}회)`,
            `- 기기 비중: 모바일 ${r.mobPct}% / PC ${r.pcPct}%`,
            r.newV + r.retV > 0 ? `- 방문 유형: 신규 ${r.newPct}% / 재방문 ${r.retPct}%` : '',
            '',
            `■ 핵심 행동(전환) TOP`,
            ...r.events.map(e => `- ${e.label}: ${formatNum(e.count)}회${e.today > 0 ? ` (오늘 +${formatNum(e.today)})` : ''}`),
            '',
            `■ 행사 · 교재별 관심도 TOP`,
            ...(r.interestCats.length
                ? r.interestCats.slice(0, 6).map((c, i) => `${i + 1}. ${c.label} — ${c.pct}% (${formatNum(c.views)}회)`)
                : ['- 집계된 데이터 없음']),
            '',
            `■ 인기 검색어 TOP`,
            ...(r.searches.length
                ? r.searches.slice(0, 5).map((s, i) => `${i + 1}. ${s.keyword} (${formatNum(s.count)}회)`)
                : ['- 집계된 검색어 없음'])
        ];
        return lines.filter(l => l !== null && l !== undefined).join('\n');
    };

    window.nkCopyVisitorReport = async function () {
        const text = window.nkBuildVisitorReportText();
        if (!text) {
            if (typeof window.showToast === 'function') window.showToast('복사할 통계 데이터가 아직 로드되지 않았습니다.', 'error');
            return;
        }
        try {
            await navigator.clipboard.writeText(text);
            if (typeof window.showToast === 'function') window.showToast('접속 통계 요약이 클립보드에 복사되었습니다. 카톡·웍스에 바로 붙여넣기 하세요!', 'success');
        } catch (_) {
            const ta = document.createElement('textarea');
            ta.value = text;
            ta.style.cssText = 'position:fixed;opacity:0;left:-9999px';
            document.body.appendChild(ta);
            ta.select();
            try { document.execCommand('copy'); } catch (__) {}
            document.body.removeChild(ta);
            if (typeof window.showToast === 'function') window.showToast('접속 통계 요약이 복사되었습니다.', 'success');
        }
    };

    window.nkDownloadVisitorCsv = function () {
        const r = lastLoadedReport;
        if (!r) {
            if (typeof window.showToast === 'function') window.showToast('저장할 통계 데이터가 아직 로드되지 않았습니다.', 'error');
            return;
        }
        const rows = [];
        rows.push(['구분', '항목', '수치1(방문자/건수)', '수치2(조회수/비율)']);
        rows.push(['요약', '오늘', r.todayV, r.todayPV]);
        rows.push(['요약', '어제', r.yestV, r.yestPV]);
        rows.push(['요약', '이번 달', r.monthV, r.monthPV]);
        rows.push(['요약', '전체 누적', r.totalV, r.totalPV]);
        rows.push(['요약', '모바일 비중(%)', r.mobV, r.mobPct + '%']);
        rows.push(['요약', 'PC 비중(%)', r.pcV, r.pcPct + '%']);
        (r.daily || []).forEach(d => {
            rows.push(['일별 추이', formatIsoDate(d.date), Number(d.visitors || 0), Number(d.views || 0)]);
        });
        (r.events || []).forEach(e => {
            rows.push(['핵심 전환', e.label, e.count, `오늘 +${e.today}`]);
        });
        (r.referrers || []).forEach(ref => {
            rows.push(['유입 경로', ref.label, ref.visitors, '']);
        });
        (r.interestCats || []).forEach(c => {
            rows.push(['행사·교재 관심도', c.label, c.views, c.pct + '%']);
        });
        (r.searches || []).forEach(s => {
            rows.push(['인기 검색어', s.keyword, s.count, '']);
        });

        const csv = '\uFEFF' + rows.map(line => line.map(csvSafeCell).join(',')).join('\r\n');
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `newkids-visitor-stats-${r.todayLabel || 'report'}.csv`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        if (typeof window.showToast === 'function') window.showToast('접속 통계 CSV 파일이 다운로드되었습니다.', 'success');
    };
})();

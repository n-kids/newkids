/* =========================================
   뉴키즈 관리자 방문자 통계 & 외부 애널리틱스 연동 (admin-analytics.js)
   - Supabase 자체 집계 RPC (get_site_visit_stats) 대시보드 시각화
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

    const SETUP_SQL_SNIPPET = `-- supabase/migrations/20261201000000_site_visitor_analytics.sql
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

alter table public.site_daily_totals enable row level security;
alter table public.site_daily_visits enable row level security;

drop policy if exists "Admins can read site_daily_totals" on public.site_daily_totals;
create policy "Admins can read site_daily_totals" on public.site_daily_totals for select to authenticated using (public.is_nk_admin());
drop policy if exists "Admins can read site_daily_visits" on public.site_daily_visits;
create policy "Admins can read site_daily_visits" on public.site_daily_visits for select to authenticated using (public.is_nk_admin());

create or replace function public.record_site_visit(
  p_page_key text default 'index',
  p_is_mobile boolean default false,
  p_is_new_site_visitor boolean default false,
  p_is_new_page_visitor boolean default false
) returns void language plpgsql security definer set search_path = public as $$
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
  if v_page = '' then v_page := 'index'; end if;
  insert into public.site_daily_totals (visit_date, unique_visitors, page_views, mobile_visitors, desktop_visitors, updated_at)
  values (v_today, v_site_u, 1, v_mob_u, v_pc_u, now())
  on conflict (visit_date) do update set
    unique_visitors = public.site_daily_totals.unique_visitors + excluded.unique_visitors,
    page_views = public.site_daily_totals.page_views + 1,
    mobile_visitors = public.site_daily_totals.mobile_visitors + excluded.mobile_visitors,
    desktop_visitors = public.site_daily_totals.desktop_visitors + excluded.desktop_visitors,
    updated_at = now();
  insert into public.site_daily_visits (visit_date, page_key, unique_visitors, page_views, mobile_views, desktop_views, updated_at)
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
    'today_date', v_today, 'period_days', v_days,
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

    async function resolveTopPageMetadata(sb, topPages) {
        const meta = { posts: {}, forms: {} };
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
        const gaBadge = ids.gaMeasurementId
            ? `<span class="nk-vis-pill is-on">GA4 연동됨 (${esc(ids.gaMeasurementId)})</span>`
            : `<span class="nk-vis-pill">GA4 미설정</span>`;
        const naverBadge = ids.naverAnalyticsId
            ? `<span class="nk-vis-pill is-on">네이버 애널리틱스 연동됨</span>`
            : `<span class="nk-vis-pill">네이버 애널리틱스 미설정</span>`;
        return `
            <div class="nk-vis-ext-bar">
                <div class="nk-vis-ext-pills">${gaBadge}${naverBadge}</div>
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
            if (typeof window.showToast === 'function') window.showToast('방문자 통계 SQL이 클립보드에 복사되었습니다! Supabase SQL Editor에 붙여넣고 Run을 눌러주세요.', 'success');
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
                            ? '아래 버튼을 눌러 SQL을 복사한 뒤 <b>Supabase → SQL Editor</b>에 붙여넣고 <b>Run</b>을 누르면 지금부터 일별 방문자·조회수·인기 페이지가 자동으로 집계됩니다.'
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
        const topPageMeta = await resolveTopPageMetadata(sb, topPages);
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

        const periodBtns = [7, 14, 30].map(d => `
            <button type="button" class="nk-vis-tab${period === d ? ' is-active' : ''}" onclick="nkSetVisitorPeriod(${d})">${d}일</button>
        `).join('');

        const todayLabel = formatIsoDate(data.today_date) || '';
        const refreshedTime = formatKstTimeNow();

        container.innerHTML = `
            <div class="nk-vis-card">
                <div class="nk-vis-head">
                    <div>
                        <h2 class="nk-vis-title">📊 홈페이지 접속자 통계</h2>
                        <p class="nk-vis-sub">${todayLabel ? `기준일 ${esc(todayLabel)} · ` : ''}조회 시각 ${esc(refreshedTime)} (KST) · 순 방문자(브라우저 1일 1회) &amp; 페이지뷰</p>
                    </div>
                    <div class="nk-vis-controls">
                        <div class="nk-vis-tabs" role="group" aria-label="조회 기간">${periodBtns}</div>
                        <button type="button" class="adm-btn adm-btn-secondary adm-btn-sm" onclick="loadVisitorAnalytics(${period})">새로고침</button>
                    </div>
                </div>

                ${renderExternalStatusPills(extIds)}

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
                    </div>
                    <div class="nk-vis-panel">
                        <div class="nk-vis-panel-head">
                            <strong>최근 ${period}일 인기 페이지</strong>
                            <span style="font-size:0.78rem;color:#64748b;">조회수(방문자)</span>
                        </div>
                        <ul class="stat-list nk-vis-top-list">${topPagesHtml}</ul>
                    </div>
                </div>
            </div>
        `;
    };
})();

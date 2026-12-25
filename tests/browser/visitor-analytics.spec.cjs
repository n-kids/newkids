const { test, expect } = require('@playwright/test');

const REAL_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function buildMockSupabaseScript(opts = {}) {
  const cfg = JSON.stringify({
    popupLink: opts.popupLink || '',
    statsMissing: Boolean(opts.statsMissing),
    v2OnlyRpc: Boolean(opts.v2OnlyRpc),
    statsData: opts.statsData || {
      suite_version: opts.suiteVersion ?? 3,
      view_mode: 'day',
      selected_date: '2026-12-01',
      range_start: '2026-12-01',
      range_end: '2026-12-01',
      today_date: '2026-12-01',
      period_days: 1,
      today_visitors: 27,
      today_views: 64,
      yesterday_visitors: 21,
      yesterday_views: 52,
      month_visitors: 342,
      month_views: 810,
      total_visitors: 1280,
      total_views: 3920,
      period_visitors: 27,
      period_views: 64,
      mobile_visitors: 147,
      desktop_visitors: 63,
      new_visitors: 130,
      returning_visitors: 80,
      daily: [
        { date: '2026-11-29 00:00:00', visitors: 15, views: 34, mobile: 10, desktop: 5 },
        { date: '2026-11-30 00:00:00', visitors: 21, views: 52, mobile: 14, desktop: 7 },
        { date: '2026-12-01 00:00:00', visitors: 27, views: 64, mobile: 19, desktop: 8 }
      ],
      top_pages: [
        { page_key: 'index', views: 210, visitors: 130 },
        { page_key: 'view/42', views: 98, visitors: 70 },
        { page_key: 'form/survey-1', views: 60, visitors: 42 },
        { page_key: 'child/korean', views: 95, visitors: 62 },
        { page_key: 'order', views: 44, visitors: 31 }
      ],
      hourly: Array.from({ length: 24 }, (_, hour) => ({
        hour,
        views: hour === 14 ? 48 : (hour === 10 ? 22 : 0),
        visitors: hour === 14 ? 20 : (hour === 10 ? 9 : 0)
      })),
      referrers: [
        { source_key: 'kakao', visitors: 95 },
        { source_key: 'naver', visitors: 60 },
        { source_key: 'direct', visitors: 55 }
      ],
      events: [
        { event_key: 'phone_call', count: 14 },
        { event_key: 'quote_submit', count: 9 },
        { event_key: 'app_signup', count: 18 },
        { event_key: 'app_banner', count: 23 },
        { event_key: 'file_download', count: 77 },
        { event_key: 'form_submit', count: 31 }
      ],
      events_today: [
        { event_key: 'quote_submit', count: 2 },
        { event_key: 'file_download', count: 11 }
      ],
      top_searches: [
        { keyword: '어린이날', count: 19 },
        { keyword: '연간계획안', count: 12 }
      ],
      category_breakdown: [
        { group_key: 'child', views: 180, visitors: 90 },
        { group_key: 'view', views: 120, visitors: 70 },
        { group_key: 'index', views: 210, visitors: 130 }
      ],
      top_subjects: [
        { page_key: 'child/korean', views: 95, visitors: 62 },
        { page_key: 'program/season', views: 45, visitors: 30 },
        { page_key: 'notice/reference', views: 30, visitors: 20 }
      ],
      monthly_archives: [
        {
          archive_month: '2026-11-01',
          unique_visitors: 612,
          page_views: 1890,
          mobile_visitors: 420,
          desktop_visitors: 192,
          new_visitors: 380,
          returning_visitors: 232,
          hourly_summary: [{ hour: 16, views: 215, visitors: 84 }],
          referrers_summary: [{ source_key: 'kakao', visitors: 310 }],
          events_summary: [{ event_key: 'quote_submit', count: 24 }],
          top_pages_summary: [{ page_key: 'view/42', views: 320, visitors: 180 }],
          top_searches_summary: [{ keyword: '크리스마스', count: 31 }],
          archived_at: '2026-12-01T00:05:00Z'
        }
      ]
    }
  });

  return `(() => {
    const CFG = ${cfg};
    window.__NK_RECORDED_VISITS = [];
    window.__NK_RECORDED_EVENTS = [];
    window.__NK_RECORDED_SEARCHES = [];
    window.__NK_DOWNLOAD_COUNTS = [];
    window.__NK_STATS_CALLS = [];
    window.__NK_MAINTENANCE_CALLS = 0;
    window.__NK_SAVED_CONFIGS = [];
    let currentPopupLink = CFG.popupLink;

    function makeQuery(table) {
      const state = { table, patch: null };
      const q = {
        select() { return q; },
        eq() { return q; },
        neq() { return q; },
        or() { return q; },
        in() { return q; },
        gte() { return q; },
        lte() { return q; },
        order() { return q; },
        limit() { return q; },
        update(patch) {
          state.patch = patch;
          if (table === 'site_config' && patch) {
            window.__NK_SAVED_CONFIGS.push(patch);
            if (patch.popup_link !== undefined) currentPopupLink = patch.popup_link;
          }
          return q;
        },
        insert() { return Promise.resolve({ data: [], error: null }); },
        upsert() { return Promise.resolve({ data: [], error: null }); },
        single() {
          if (table === 'site_config') {
            return Promise.resolve({
              data: { id: 1, company_name: '뉴키즈', popup_link: currentPopupLink },
              error: null
            });
          }
          return Promise.resolve({ data: null, error: null });
        },
        maybeSingle() {
          if (table === 'site_config') {
            return Promise.resolve({
              data: { id: 1, company_name: '뉴키즈', popup_link: currentPopupLink },
              error: null
            });
          }
          return Promise.resolve({ data: null, error: null });
        },
        then(resolve, reject) {
          if (table === 'site_daily_visits') {
            return Promise.resolve({
              data: [
                { page_key: 'index', page_views: 210, unique_visitors: 130 },
                { page_key: 'child/korean', page_views: 180, unique_visitors: 90 },
                { page_key: 'program/season', page_views: 45, unique_visitors: 30 },
                { page_key: 'notice/reference', page_views: 30, unique_visitors: 20 },
                { page_key: 'view/42', page_views: 98, unique_visitors: 70 },
                { page_key: 'view/1', page_views: 22, unique_visitors: 15 },
                { page_key: 'form/survey-1', page_views: 60, unique_visitors: 42 }
              ],
              error: null
            }).then(resolve, reject);
          }
          if (table === 'total_posts') {
            return Promise.resolve({
              data: [
                { id: 1, title: '안내 자료', category: 'notice', download_count: 12 },
                { id: 42, title: '2027 신학기 한글 교재 안내', category: 'korean', download_count: 5 }
              ],
              count: 2,
              error: null
            }).then(resolve, reject);
          }
          if (table === 'custom_forms') {
            return Promise.resolve({
              data: [{ id: 'survey-1', title: '학부모 참여 행사 신청서' }],
              error: null
            }).then(resolve, reject);
          }
          if (table === 'program_categories') {
            return Promise.resolve({
              data: [
                { code: 'korean', name: '🇰🇷 한글', type: 'EDU', is_visible: true, order_num: 1 },
                { code: 'season', name: '🎉 시즌 테마 행사', type: 'EVENT', is_visible: true, order_num: 2 },
                { code: 'notice', name: '📢 공지사항', type: 'BOARD', is_visible: true, order_num: 3 }
              ],
              error: null
            }).then(resolve, reject);
          }
          return Promise.resolve({ data: [], count: 0, error: null }).then(resolve, reject);
        }
      };
      return q;
    }

    window.supabase = {
      createClient() {
        return {
          auth: {
            getSession: () => Promise.resolve({
              data: { session: { user: { id: 'admin-1', email: 'wjsrlfdnd@gmail.com' } } },
              error: null
            }),
            signInWithPassword: () => Promise.resolve({
              data: { session: { user: { id: 'admin-1', email: 'wjsrlfdnd@gmail.com' } } },
              error: null
            }),
            signOut: () => Promise.resolve({ error: null })
          },
          from: (table) => makeQuery(table),
          rpc(fn, args) {
            if (fn === 'record_site_visit') {
              window.__NK_RECORDED_VISITS.push(args);
              return Promise.resolve({ data: null, error: null });
            }
            if (fn === 'record_site_event') {
              window.__NK_RECORDED_EVENTS.push(args);
              return Promise.resolve({ data: null, error: null });
            }
            if (fn === 'record_site_search') {
              window.__NK_RECORDED_SEARCHES.push(args);
              return Promise.resolve({ data: null, error: null });
            }
            if (fn === 'increment_download_count') {
              window.__NK_DOWNLOAD_COUNTS.push(args);
              return Promise.resolve({ data: 6, error: null });
            }
            if (fn === 'run_site_analytics_maintenance') {
              window.__NK_MAINTENANCE_CALLS += 1;
              return Promise.resolve({ data: { archived_months: 1, pruned_before: '2026-11-01', deleted_rows: 42 }, error: null });
            }
            if (fn === 'get_site_visit_stats') {
              window.__NK_STATS_CALLS.push(args);
              if (CFG.statsMissing) {
                return Promise.resolve({ data: null, error: { message: 'Could not find the function public.get_site_visit_stats' } });
              }
              if (CFG.v2OnlyRpc && args && Object.prototype.hasOwnProperty.call(args, 'p_target_date')) {
                return Promise.resolve({ data: null, error: { message: 'Could not find the function public.get_site_visit_stats(p_days, p_target_date) in the schema cache (PGRST202)' } });
              }
              const isDay = !CFG.v2OnlyRpc && (Boolean(args?.p_target_date) || Number(args?.p_days) === 1);
              const selected = isDay ? (args?.p_target_date || CFG.statsData.today_date) : null;
              return Promise.resolve({
                data: {
                  ...CFG.statsData,
                  suite_version: CFG.v2OnlyRpc ? 2 : (CFG.statsData.suite_version ?? 3),
                  view_mode: isDay ? 'day' : 'range',
                  selected_date: selected,
                  period_days: args?.p_days || 14
                },
                error: null
              });
            }
            return Promise.resolve({ data: null, error: null });
          },
          storage: {
            from: () => ({
              upload: () => Promise.resolve({ data: { path: 'test.webp' }, error: null }),
              getPublicUrl: () => ({ data: { publicUrl: 'https://example.com/test.webp' } })
            })
          }
        };
      }
    };
  })();`;
}

async function setupMockRoutes(context, opts = {}) {
  const gaRequests = [];
  const naverRequests = [];
  const sbScript = buildMockSupabaseScript(opts);

  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin === 'http://127.0.0.1:8765') return route.continue();
    if (url.hostname === 'cdn.jsdelivr.net' && url.pathname.includes('@supabase/supabase-js')) {
      return route.fulfill({ status: 200, contentType: 'application/javascript', body: sbScript });
    }
    if (url.hostname === 'www.googletagmanager.com') {
      gaRequests.push(url.href);
      return route.fulfill({ status: 200, contentType: 'application/javascript', body: '/* ga mock */' });
    }
    if (url.hostname === 'wcs.naver.net') {
      naverRequests.push(url.href);
      return route.fulfill({ status: 200, contentType: 'application/javascript', body: 'window.wcs_do = function(){ window.__NK_NAVER_WCS_CALLED = true; };' });
    }
    if (url.hostname === 'cdn.jsdelivr.net' && url.pathname.includes('sortablejs')) {
      return route.fulfill({ status: 200, contentType: 'application/javascript', body: 'window.Sortable = { create: function(){ return { destroy(){} }; } };' });
    }
    if (url.hostname === 'cdnjs.cloudflare.com' && url.pathname.includes('html2canvas')) {
      return route.fulfill({ status: 200, contentType: 'application/javascript', body: 'window.html2canvas = function(){ return Promise.resolve(document.createElement("canvas")); };' });
    }
    if (url.hostname === 'cdn.quilljs.com' && url.pathname.endsWith('.js')) {
      return route.fulfill({ status: 200, contentType: 'application/javascript', body: 'window.QuillBlotFormatter = { default: function(){} }; window.Quill = function(){ this.root=document.createElement("div"); this.on=()=>{}; this.getSelection=()=>({index:0}); this.getLength=()=>0; this.getText=()=>""; this.getModule=()=>({addHandler:()=>{}}); }; window.Quill.import=()=>({whitelist:[]}); window.Quill.register=()=>{};' });
    }
    if (url.hostname === 'cdn.quilljs.com' && url.pathname.endsWith('.css')) {
      return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
    }
    return route.abort();
  });

  return { gaRequests, naverRequests };
}

test('public homepage records visit once per cooldown, loads configured GA4 & Naver Analytics, and skips preview mode', async ({ browser }) => {
  const context = await browser.newContext({ userAgent: REAL_UA });
  const { gaRequests, naverRequests } = await setupMockRoutes(context, {
    popupLink: JSON.stringify({
      nkHeroStyleV1: true,
      gaMeasurementId: 'G-TEST123456',
      naverAnalyticsId: 'ab12cd34ef56'
    })
  });
  const page = await context.newPage();

  await page.goto('/index.html?utm_source=kakao');
  await expect.poll(() => page.evaluate(() => window.__NK_RECORDED_VISITS.length)).toBe(1);
  const firstVisit = await page.evaluate(() => window.__NK_RECORDED_VISITS[0]);
  expect(firstVisit).toMatchObject({
    p_page_key: 'index',
    p_is_new_site_visitor: true,
    p_is_new_page_visitor: true,
    p_is_returning: false,
    p_referrer_source: 'kakao'
  });

  // Track conversion event & search keyword (and verify phone number PII is ignored)
  await page.evaluate(() => {
    window.nkTrackSiteEvent('app_banner');
    window.nkTrackSiteSearch('어린이날 행사');
    window.nkTrackSiteSearch('010-1234-5678');
  });
  await expect.poll(() => page.evaluate(() => window.__NK_RECORDED_EVENTS.length)).toBe(1);
  expect(await page.evaluate(() => window.__NK_RECORDED_EVENTS[0].p_event_key)).toBe('app_banner');
  await expect.poll(() => page.evaluate(() => window.__NK_RECORDED_SEARCHES.length)).toBe(1);
  expect(await page.evaluate(() => window.__NK_RECORDED_SEARCHES[0].p_keyword)).toBe('어린이날 행사');

  await expect.poll(() => gaRequests.length).toBe(1);
  expect(gaRequests[0]).toContain('id=G-TEST123456');
  await expect.poll(() => naverRequests.length).toBe(1);
  await expect.poll(() => page.evaluate(() => Boolean(window.__NK_NAVER_WCS_CALLED))).toBe(true);

  // Immediate reload within 30s should not duplicate the pageview RPC
  await page.reload();
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => window.__NK_RECORDED_VISITS.length)).toBe(0);

  // Preview mode (?nkpreview=1) must never record visits or load external analytics
  const gaBeforePreview = gaRequests.length;
  const naverBeforePreview = naverRequests.length;
  const previewPage = await context.newPage();
  await previewPage.goto('/index.html?nkpreview=1');
  await previewPage.waitForTimeout(400);
  expect(await previewPage.evaluate(() => window.__NK_RECORDED_VISITS.length)).toBe(0);
  expect(gaRequests.length).toBe(gaBeforePreview);
  expect(naverRequests.length).toBe(naverBeforePreview);

  // Visiting a specific post detail page records view/<id>
  const viewPage = await context.newPage();
  await viewPage.goto('/view.html?id=42');
  await expect.poll(() => viewPage.evaluate(() => window.__NK_RECORDED_VISITS.length)).toBe(1);
  expect(await viewPage.evaluate(() => window.__NK_RECORDED_VISITS[0].p_page_key)).toBe('view/42');

  await context.close();
});

test('admin dashboard renders visitor KPIs, chart, top pages, period switcher, and saves GA4/Naver IDs', async ({ browser }) => {
  const context = await browser.newContext({ userAgent: REAL_UA });
  await setupMockRoutes(context, {
    popupLink: JSON.stringify({
      nkHeroStyleV1: true,
      badgeBgColor: '#ffffff',
      gaMeasurementId: 'G-INIT998877',
      naverAnalyticsId: ''
    })
  });
  const page = await context.newPage();

  await page.goto('/admin.html');
  await expect(page.locator('#dashboard-visitors')).toContainText('홈페이지 접속자 통계');
  await expect(page.locator('#dashboard-visitors')).toContainText('27');
  await expect(page.locator('#dashboard-visitors')).toContainText('1,280');
  await expect(page.locator('#dashboard-visitors')).toContainText('GA4 연동됨 (G-INIT998877)');
  await expect(page.locator('#dashboard-visitors')).toContainText('메인 홈');
  await expect(page.locator('#dashboard-visitors')).toContainText('[한글] 2027 신학기 한글 교재 안내');
  await expect(page.locator('#dashboard-visitors .nk-vis-top-list a[href="view?id=42"]')).toBeVisible();
  await expect(page.locator('#dashboard-visitors .nk-vis-grid-3')).toContainText('행사 · 교재별 관심도');
  await expect(page.locator('#dashboard-visitors .nk-vis-grid-3')).toContainText('교육 프로그램');
  await expect(page.locator('#dashboard-visitors .nk-vis-grid-3')).toContainText('행사 프로그램');
  await expect(page.locator('#dashboard-visitors .nk-vis-grid-3 a[href="view?id=42"]')).toBeVisible();
  await expect(page.locator('#dashboard-visitors .nk-vis-grid-3 a[href="view?id=1"]')).toHaveCount(0);
  await expect(page.locator('#dashboard-visitors .nk-vis-grid-3')).not.toContainText('안내 자료');
  await expect(page.locator('#dashboard-visitors .nk-vis-grid-3')).not.toContainText('메인 홈');
  await expect(page.locator('#dashboard-visitors .nk-vis-grid-3')).not.toContainText('게시판 · 자료실');
  await expect(page.locator('#dashboard-visitors .nk-vis-grid-3')).not.toContainText('📄 게시글 상세');
  await expect(page.locator('#dashboard-visitors')).toContainText('설문 · 학부모 참여 행사 신청서');
  await expect(page.locator('#dashboard-visitors .nk-vis-top-list a[href="form?id=survey-1"]')).toBeVisible();
  await expect(page.locator('#dashboard-visitors .nk-vis-grid-3 a[href="form?id=survey-1"]')).toHaveCount(0);
  await expect(page.locator('#dashboard-visitors .nk-vis-grid-3')).toContainText('교육 · 한글');
  await expect(page.locator('#dashboard-visitors .nk-vis-grid-3')).toContainText('행사 · 시즌 테마 행사');
  await expect(page.locator('#dashboard-visitors')).toContainText('교재 발주');
  await expect(page.locator('#dashboard-visitors .nk-vis-bars')).toContainText('11/29');
  await expect(page.locator('#dashboard-visitors .nk-vis-bars')).toContainText('12/1');
  await expect(page.locator('#dashboard-visitors .nk-vis-bars')).not.toContainText('NaN');

  // Verify v3 analytics suite widgets (default single-day mode + hourly baseline/peak + monthly archive)
  await expect(page.locator('#dashboard-visitors .nk-vis-tab.is-active')).toHaveText('하루');
  await expect(page.locator('#nk-vis-date-picker')).toHaveValue('2026-12-01');
  await expect(page.locator('#btn-vis-next-day')).toBeDisabled();
  await expect(page.locator('#dashboard-visitors .nk-vis-bar-col.is-selected')).toHaveCount(1);
  await expect(page.locator('#dashboard-visitors')).toContainText('신규 62%');
  await expect(page.locator('#dashboard-visitors')).toContainText('재방문 38%');
  await expect(page.locator('#dashboard-visitors')).toContainText('핵심 행동(전환) 통계');
  await expect(page.locator('#dashboard-visitors')).toContainText('전화 상담 클릭');
  await expect(page.locator('#dashboard-visitors')).toContainText('주문앱 회원가입 요청');
  await expect(page.locator('#dashboard-visitors .nk-vis-evt-grid')).toContainText('18회');
  await expect(page.locator('#dashboard-visitors .nk-vis-evt-grid')).not.toContainText('교재 발주 제출');
  await expect(page.locator('#dashboard-visitors')).toContainText('피크 14시~15시');
  await expect(page.locator('#dashboard-visitors .nk-vis-hr-col.is-zero')).toHaveCount(22);
  await expect(page.locator('#dashboard-visitors .nk-vis-hr-col.is-peak .nk-vis-hr-num')).toHaveText('48');
  await expect(page.locator('#dashboard-visitors .nk-vis-hr-col.is-peak .nk-vis-hr-lbl')).toHaveText('14시');
  await expect(page.locator('#dashboard-visitors .nk-vis-hr-bars')).toContainText('22');
  await expect(page.locator('#dashboard-visitors')).toContainText('요일별 평균 방문자');
  await expect(page.locator('#dashboard-visitors')).toContainText('카카오톡');
  await expect(page.locator('#dashboard-visitors')).toContainText('어린이날');
  await expect(page.locator('#dashboard-visitors')).toContainText('연간계획안');
  await expect(page.locator('#dashboard-visitors')).toContainText('월별 아카이브');
  await expect(page.locator('#dashboard-visitors .nk-vis-archive-item')).toContainText('2026년 11월');
  await expect(page.locator('#dashboard-visitors .nk-vis-archive-item')).toContainText('612명');
  await expect(page.locator('#dashboard-visitors .nk-vis-upgrade-bar')).toHaveCount(0);
  await expect(page.locator('#tab-dashboard .dash-grid')).toHaveCount(0);
  expect(await page.evaluate(() => {
    const tasks = document.getElementById('dashboard-tasks');
    const visitors = document.getElementById('dashboard-visitors');
    return Boolean(tasks && visitors && (tasks.compareDocumentPosition(visitors) & Node.DOCUMENT_POSITION_FOLLOWING));
  })).toBe(true);

  // Step back one day using ◀ button -> calls get_site_visit_stats with p_days: 1, p_target_date: '2026-11-30'
  await page.locator('#btn-vis-prev-day').click();
  await expect.poll(() => page.evaluate(() => window.__NK_STATS_CALLS.at(-1))).toMatchObject({ p_days: 1, p_target_date: '2026-11-30' });
  await expect(page.locator('#nk-vis-date-picker')).toHaveValue('2026-11-30');
  await expect(page.locator('#btn-vis-next-day')).toBeEnabled();

  // Trigger manual monthly archive & prune maintenance RPC
  await page.locator('#btn-run-monthly-archive').click();
  await expect.poll(() => page.evaluate(() => window.__NK_MAINTENANCE_CALLS)).toBe(1);

  // Switch period to 30 days (multi-day mode also shows 오늘 +2 badge)
  await page.locator('#dashboard-visitors .nk-vis-tab', { hasText: '30일' }).click();
  await expect.poll(() => page.evaluate(() => window.__NK_STATS_CALLS.at(-1)?.p_days)).toBe(30);
  await expect(page.locator('#dashboard-visitors')).toContainText('오늘 +2');

  // Jump to analytics settings and save updated IDs while preserving hero extra style
  await page.locator('#dashboard-visitors button', { hasText: '연동 설정' }).click();
  await expect(page.locator('#conf-ga-id')).toHaveValue('G-INIT998877');
  await page.locator('#conf-ga-id').fill('G-NEW556677');
  await page.locator('#conf-naver-analytics-id').fill('99aa88bb77cc');
  await page.locator('#btn-save-analytics-only').click();

  await expect.poll(() => page.evaluate(() => window.__NK_SAVED_CONFIGS.length)).toBe(1);
  const savedExtra = await page.evaluate(() => JSON.parse(window.__NK_SAVED_CONFIGS[0].popup_link));
  expect(savedExtra.gaMeasurementId).toBe('G-NEW556677');
  expect(savedExtra.naverAnalyticsId).toBe('99aa88bb77cc');
  expect(savedExtra.badgeBgColor).toBe('#ffffff');

  await context.close();
});

test('admin dashboard falls back gracefully to v2 1-param RPC and shows v3 upgrade banner before v3 SQL is run', async ({ browser }) => {
  const context = await browser.newContext({ userAgent: REAL_UA });
  await setupMockRoutes(context, { v2OnlyRpc: true });
  const page = await context.newPage();

  await page.goto('/admin.html');
  await expect(page.locator('#dashboard-visitors')).toContainText('홈페이지 접속자 통계');
  await expect(page.locator('#dashboard-visitors .nk-vis-upgrade-bar')).toBeVisible();
  await expect(page.locator('#dashboard-visitors .nk-vis-upgrade-bar')).toContainText('확장 통계 v3 SQL 복사');
  await expect(page.locator('#dashboard-visitors .nk-vis-hr-col.is-zero')).toHaveCount(22);

  await context.close();
});

test('admin dashboard shows 1-click SQL setup guide when visitor RPC is not installed yet', async ({ browser }) => {
  const context = await browser.newContext({ userAgent: REAL_UA });
  await setupMockRoutes(context, { statsMissing: true });
  const page = await context.newPage();

  await page.goto('/admin.html');
  await expect(page.locator('#dashboard-visitors .nk-vis-setup-box')).toBeVisible();
  await expect(page.locator('#dashboard-visitors .nk-vis-setup-box')).toContainText('자체 방문자 통계 초기 설정');
  await expect(page.locator('#dashboard-visitors button', { hasText: '방문자 통계 SQL 복사' })).toBeVisible();

  await context.close();
});

test('admin browsers and active Supabase admin sessions are excluded from visitor, event, search, and external analytics', async ({ browser }) => {
  const context = await browser.newContext({ userAgent: REAL_UA });
  const { gaRequests, naverRequests } = await setupMockRoutes(context, {
    popupLink: JSON.stringify({
      nkHeroStyleV1: true,
      gaMeasurementId: 'G-ADMINEXCL1',
      naverAnalyticsId: 'ab12cd34ef56'
    })
  });

  // 1. Visiting admin.html marks this browser as an admin browser
  const adminPage = await context.newPage();
  await adminPage.goto('/admin.html');
  await expect(adminPage.locator('#dashboard-visitors')).toContainText('관리자 집계 제외됨');
  expect(await adminPage.evaluate(() => localStorage.getItem('nk_analytics_exclude_admin'))).toBe('1');

  // 2. Subsequent public visits, events, and searches in the same browser must be completely skipped
  const pubPage = await context.newPage();
  await pubPage.goto('/index.html?utm_source=kakao');
  await pubPage.waitForTimeout(500);
  await pubPage.evaluate(() => {
    window.nkTrackSiteEvent('app_banner');
    window.nkTrackSiteSearch('한글 교재');
  });
  await pubPage.waitForTimeout(300);
  expect(await pubPage.evaluate(() => window.__NK_RECORDED_VISITS.length)).toBe(0);
  expect(await pubPage.evaluate(() => window.__NK_RECORDED_EVENTS.length)).toBe(0);
  expect(await pubPage.evaluate(() => window.__NK_RECORDED_SEARCHES.length)).toBe(0);
  expect(gaRequests.length).toBe(0);
  expect(naverRequests.length).toBe(0);
  await context.close();

  // 3. Even without the flag, an active Supabase auth token in sessionStorage/localStorage excludes tracking
  const tokenCtx = await browser.newContext({ userAgent: REAL_UA });
  await setupMockRoutes(tokenCtx);
  const tokenPage = await tokenCtx.newPage();
  await tokenPage.addInitScript(() => {
    sessionStorage.setItem('sb-jmdyqdckclgfyimqpqce-auth-token', JSON.stringify({ access_token: 'fake-admin-jwt' }));
  });
  await tokenPage.goto('/view.html?id=42');
  await tokenPage.waitForTimeout(500);
  expect(await tokenPage.evaluate(() => window.__NK_RECORDED_VISITS.length)).toBe(0);
  await tokenPage.evaluate(() => {
    if (typeof executeDownload === 'function') {
      postDataCache = { id: 42, download_count: 5 };
      executeDownload('data:text/plain,ok', 'test.txt');
    }
  });
  await tokenPage.waitForTimeout(200);
  expect(await tokenPage.evaluate(() => window.__NK_DOWNLOAD_COUNTS.length)).toBe(0);
  await tokenCtx.close();
});


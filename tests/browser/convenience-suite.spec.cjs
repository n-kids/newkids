const { test, expect } = require('@playwright/test');

const REAL_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function buildMockSupabaseScript() {
  return `(() => {
    const db = {
      program_categories: [
        { code: 'korean', name: '🇰🇷 한글', type: 'EDU', is_visible: true, order_num: 1 },
        { code: 'science', name: '🔬 과학', type: 'EDU', is_visible: true, order_num: 2 },
        { code: 'season', name: '🎉 시즌 테마 행사', type: 'EVENT', is_visible: true, order_num: 3 },
        { code: 'notice', name: '📢 공지사항', type: 'BOARD', is_visible: true, order_num: 4 }
      ],
      total_posts: [
        { id: 101, title: '즐거운 한글 첫걸음', category: 'korean', is_visible: true, is_draft: false, video_url: 'ORDER_ALL|', order_num: 1, created_at: '2026-12-01T00:00:00Z', content: '<p>한글 본문</p>' },
        { id: 102, title: '신나는 과학 탐구', category: 'science', is_visible: true, is_draft: false, video_url: '', order_num: 2, created_at: '2026-12-01T00:00:00Z', content: '<p>과학 본문</p>' },
        { id: 103, title: '크리스마스 특별 행사', category: 'season', is_visible: true, is_draft: false, video_url: '', order_num: 1, created_at: '2026-12-01T00:00:00Z', content: '<p>행사 본문</p>' },
        { id: 104, title: '숨김 테스트 글', category: 'korean', is_visible: false, is_draft: false, video_url: '', order_num: 3, created_at: '2026-12-01T00:00:00Z', content: '<p>숨김</p>' },
        { id: 105, title: '비밀 테스트 글', category: 'notice', is_visible: true, is_draft: false, is_secret: true, password: '123', video_url: '', order_num: 4, created_at: '2026-12-01T00:00:00Z', content: '<p>비밀</p>' }
      ],
      site_popups: [
        { id: 1, image_url: '/m-hero.jpg', link_url: 'notice.html#notice', is_visible: true, order_num: 0 },
        { id: 2, image_url: '/m-ev-culture.jpg', link_url: '', is_visible: true, order_num: 1 }
      ],
      site_config: [
        { id: 1, company_name: '뉴키즈', popup_link: JSON.stringify({ nkHeroStyleV1: true, popupSchedules: { '1': { start: '2026-01-01', end: '2099-12-31' }, '2': { start: '2020-01-01', end: '2020-01-02' } } }) }
      ],
      post_comments: [],
      post_revisions: [],
      admin_activity_logs: [],
      custom_forms: [],
      form_responses: []
    };
    window.__NK_CONV_DB = db;

    function makeQuery(table) {
      let op = 'select', payload = null;
      const filters = [];
      const chain = {
        select() { return chain; },
        eq(col, val) { filters.push(r => String(r[col]) === String(val)); return chain; },
        neq(col, val) { filters.push(r => r[col] !== val); return chain; },
        in(col, vals) { const s = new Set((vals || []).map(String)); filters.push(r => s.has(String(r[col]))); return chain; },
        ilike(col, pat) { const q = String(pat).replace(/%/g, '').toLowerCase(); filters.push(r => String(r[col] || '').toLowerCase().includes(q)); return chain; },
        like(col, pat) { const q = String(pat).replace(/%/g, ''); filters.push(r => String(r[col] || '').startsWith(q)); return chain; },
        or() { return chain; },
        gte() { return chain; },
        lte() { return chain; },
        order() { return chain; },
        limit() { return chain; },
        insert(rows) { op = 'insert'; payload = Array.isArray(rows) ? rows : [rows]; return chain; },
        update(patch) { op = 'update'; payload = patch; return chain; },
        delete() { op = 'delete'; return chain; },
        single() { return chain.then(r => ({ data: Array.isArray(r.data) ? (r.data[0] || null) : r.data, error: r.error })); },
        maybeSingle() { return chain.then(r => ({ data: Array.isArray(r.data) ? (r.data[0] || null) : r.data, error: r.error })); },
        then(resolve, reject) {
          const rows = db[table] || [];
          if (op === 'select') {
            const out = rows.filter(r => filters.every(fn => fn(r)));
            return Promise.resolve({ data: out, count: out.length, error: null }).then(resolve, reject);
          }
          if (op === 'insert') {
            const added = payload.map((r, i) => Object.assign({ id: Date.now() + i }, r));
            rows.push(...added);
            return Promise.resolve({ data: added, error: null }).then(resolve, reject);
          }
          if (op === 'update') {
            rows.filter(r => filters.every(fn => fn(r))).forEach(r => Object.assign(r, payload));
            return Promise.resolve({ data: [], error: null }).then(resolve, reject);
          }
          if (op === 'delete') {
            db[table] = rows.filter(r => !filters.every(fn => fn(r)));
            return Promise.resolve({ data: [], error: null }).then(resolve, reject);
          }
          return Promise.resolve({ data: [], error: null }).then(resolve, reject);
        }
      };
      return chain;
    }

    window.supabase = {
      createClient() {
        return {
          auth: {
            getSession: () => Promise.resolve({ data: { session: { user: { id: 'adm', email: 'admin@test.kr' } } }, error: null }),
            onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } })
          },
          from: makeQuery,
          rpc(fn) {
            if (fn === 'get_site_visit_stats') {
              return Promise.resolve({
                data: {
                  suite_version: 2, today_date: '2026-12-03', period_days: 14,
                  today_visitors: 12, today_views: 30, yesterday_visitors: 10, yesterday_views: 25,
                  month_visitors: 100, month_views: 250, total_visitors: 500, total_views: 1500,
                  mobile_visitors: 70, desktop_visitors: 30, new_visitors: 60, returning_visitors: 40,
                  daily: [{ date: '2026-12-03', visitors: 12, views: 30 }],
                  top_pages: [{ page_key: 'child/korean', views: 20, visitors: 10 }],
                  hourly: Array.from({ length: 24 }, (_, hour) => ({ hour, views: 1, visitors: 1 })),
                  referrers: [{ source_key: 'kakao', visitors: 10 }],
                  events: [{ event_key: 'quote_submit', count: 3 }],
                  events_today: [],
                  top_searches: [{ keyword: '한글', count: 5 }],
                  category_breakdown: [{ group_key: 'child', views: 20, visitors: 10 }],
                  top_subjects: [{ page_key: 'child/korean', views: 20, visitors: 10 }]
                },
                error: null
              });
            }
            return Promise.resolve({ data: null, error: null });
          },
          storage: {
            from: () => ({
              upload: () => Promise.resolve({ data: { path: 'x.webp' }, error: null }),
              getPublicUrl: () => ({ data: { publicUrl: 'https://example.com/x.webp' } })
            })
          }
        };
      }
    };
  })();`;
}

async function setupRoutes(context) {
  const sbScript = buildMockSupabaseScript();
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin === 'http://127.0.0.1:8765') return route.continue();
    if (url.hostname === 'cdn.jsdelivr.net' && url.pathname.includes('@supabase/supabase-js')) {
      return route.fulfill({ status: 200, contentType: 'application/javascript', body: sbScript });
    }
    if (url.hostname === 'cdn.jsdelivr.net' && url.pathname.includes('sortablejs')) {
      return route.fulfill({ status: 200, contentType: 'application/javascript', body: 'window.Sortable = function(){ this.destroy = function(){}; }; window.Sortable.create = function(){ return { destroy(){} }; };' });
    }
    if (url.hostname === 'cdn.quilljs.com' && url.pathname.endsWith('.js')) {
      return route.fulfill({ status: 200, contentType: 'application/javascript', body: 'window.QuillBlotFormatter={default:function(){}};window.Quill=function(){this.root=document.createElement("div");this.on=()=>{};this.getSelection=()=>({index:0});this.getLength=()=>0;this.getText=()=>"";this.getModule=()=>({addHandler:()=>{}});};window.Quill.import=()=>({whitelist:[]});window.Quill.register=()=>{};' });
    }
    if (url.hostname === 'cdn.quilljs.com' && url.pathname.endsWith('.css')) {
      return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
    }
    if (url.hostname === 'script.google.com') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{"result":"success"}' });
    }
    return route.abort();
  });
}

test('public convenience features: global search, scheduled popup filter, catalog scraps, view quote CTA, org autofill & receipt', async ({ browser }) => {
  const context = await browser.newContext({ userAgent: REAL_UA });
  await setupRoutes(context);
  const page = await context.newPage();

  // 1. Index: popup schedule hides expired popup #2, global search hides unpublished posts
  await page.goto('/index.html');
  await expect(page.locator('#slider-content .popup-slide')).toHaveCount(1);
  await page.locator('#nkGlobalSearchBtn').click();
  await page.locator('#nk-gsearch-input').fill('한글');
  await expect(page.locator('#nk-gsearch-results')).toContainText('즐거운 한글 첫걸음');
  await expect(page.locator('#nk-gsearch-results')).not.toContainText('숨김 테스트 글');

  // 2. Catalog scrap bar & batch quote link
  await page.goto('/child.html#korean');
  await page.locator('.catalog-scrap-btn').first().click();
  await expect(page.locator('#nk-catalog-scrap-bar')).toBeVisible();
  await expect(page.locator('#nk-catalog-scrap-bar')).toContainText('찜한 프로그램 1개');

  // 3. View detail one-click quote CTA
  await page.goto('/view.html?id=101');
  await expect(page.locator('#nk-view-quote-cta')).toBeVisible();
  await expect(page.locator('#nk-view-quote-link')).toHaveAttribute('href', /proposal\?pickIds=101/);

  // 4. Proposal URL preselection + org profile remember + privacy consent + receipt card + autofill in order.html
  await page.goto('/proposal.html?pickIds=101&pickCat=korean');
  await expect(page.locator('#proposal-pick-banner')).toBeVisible();
  await expect(page.locator('input[name="items"][data-post-id="101"]')).toBeChecked();
  await page.fill('input[name="wonName"]', '해바라기어린이집');
  await page.fill('input[name="manager"]', '김원장');
  await page.fill('input[name="phone"]', '010-1111-2222');
  await page.fill('input[name="region"]', '김포시');
  await page.locator('#nk-privacy-agree').check();
  await page.locator('#proposalForm button[type="submit"]').click();
  await expect(page.locator('#proposal-receipt-area')).toBeVisible();
  await expect(page.locator('#proposal-receipt-text')).toContainText('해바라기어린이집');

  await page.goto('/order.html');
  await expect(page.locator('input[name="wonName"]')).toHaveValue('해바라기어린이집');
  await expect(page.locator('#nk-org-autofill-note')).toBeVisible();

  await context.close();
});

test('admin convenience features: analytics report copy/CSV, quick status filters, bulk category move, popup schedule, shortcuts & mobile tabbar', async ({ browser }) => {
  const context = await browser.newContext({ userAgent: REAL_UA });
  await setupRoutes(context);
  const page = await context.newPage();
  page.on('dialog', d => d.accept());

  await page.goto('/admin.html');
  await expect(page.locator('#btn-copy-visitor-report')).toBeVisible();
  await expect(page.locator('#btn-export-visitor-csv')).toBeVisible();
  const reportText = await page.evaluate(() => window.nkBuildVisitorReportText());
  expect(reportText).toContain('뉴키즈 홈페이지 접속 통계 리포트');
  expect(reportText).toContain('행사 · 교재별 관심도');

  // Posts tab: hidden/secret filters + bulk category move + keyboard shortcuts
  await page.locator('.nav-item', { hasText: '게시글 관리' }).click();
  await expect(page.locator('#nk-hidden-filter')).toBeVisible();
  await page.locator('#nk-hidden-filter').click();
  await expect(page.locator('#manage-list')).toContainText('숨김 테스트 글');
  await page.locator('#nk-secret-filter').click();
  await expect(page.locator('#manage-list')).toContainText('비밀 테스트 글');
  await page.locator('#nk-all-filter').click();
  await expect(page.locator('#manage-list')).toContainText('즐거운 한글 첫걸음');

  await page.locator('.post-check[value="101"]').check();
  await page.locator('#bulk-move-category').selectOption('science');
  await page.locator('#btn-bulk-move-cat').click();
  await expect.poll(() => page.evaluate(() => window.__NK_CONV_DB.total_posts.find(p => p.id === 101)?.category)).toBe('science');

  await page.fill('#post-title', '단축키 테스트 제목');
  await page.keyboard.press('Control+s');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('nk_admin_draft') || '')).toContain('단축키 테스트 제목');
  await page.keyboard.press('Control+Shift+P');
  await expect(page.locator('#nk-preview-modal')).toBeVisible();
  await page.locator('#nk-preview-modal [data-modal-close]').click();

  // Settings tab: popup schedule status badge
  await page.locator('.nav-item', { hasText: '환경 설정' }).click();
  await expect(page.locator('#popup-start-1')).toBeVisible();
  await expect(page.locator('.popup-list-item[data-popup-id="1"]')).toContainText('기간 노출 중');

  // Mobile viewport: bottom quick tabbar works
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('#adm-mobile-tabbar')).toBeVisible();
  await page.locator('#adm-mobile-tabbar button[data-tab="dashboard"]').click();
  await expect(page.locator('#tab-dashboard')).toHaveClass(/active/);

  await context.close();
});

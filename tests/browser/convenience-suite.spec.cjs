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
      form_responses: [],
      proposal_requests: [],
      nk_proposal_requests: []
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
        gte(col, val) { filters.push(r => { const a = r[col]; if (a == null) return false; const da = Date.parse(a), dv = Date.parse(val); return !Number.isNaN(da) && !Number.isNaN(dv) ? da >= dv : String(a) >= String(val); }); return chain; },
        lt(col, val) { filters.push(r => { const a = r[col]; if (a == null) return false; const da = Date.parse(a), dv = Date.parse(val); return !Number.isNaN(da) && !Number.isNaN(dv) ? da < dv : String(a) < String(val); }); return chain; },
        lte(col, val) { filters.push(r => { const a = r[col]; if (a == null) return false; const da = Date.parse(a), dv = Date.parse(val); return !Number.isNaN(da) && !Number.isNaN(dv) ? da <= dv : String(a) <= String(val); }); return chain; },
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
          rpc(fn, args = {}) {
            if (fn === 'nk_create_proposal_request') {
              const digits = String(args.p_phone || '').replace(/[^0-9]/g, '');
              const idx = db.proposal_requests.length + 1;
              const code = 'NKQ-20261222-TEST' + idx;
              const now = new Date().toISOString();
              const row = {
                id: 500 + idx,
                receipt_code: code,
                won_name: String(args.p_won_name || '').trim(),
                manager_name: String(args.p_manager_name || '').trim(),
                phone: String(args.p_phone || '').trim(),
                phone_digits: digits,
                email: args.p_email || null,
                region: String(args.p_region || '').trim(),
                visit_date: args.p_visit_date || null,
                items_text: String(args.p_items_text || ''),
                item_post_ids: Array.isArray(args.p_item_post_ids) ? args.p_item_post_ids : [],
                inquiry: args.p_inquiry || null,
                _password: String(args.p_password || ''),
                status: '접수',
                revision_count: 0,
                created_at: now,
                updated_at: now
              };
              db.proposal_requests.push(row);
              const { _password, phone_digits, ...pub } = row;
              return Promise.resolve({ data: pub, error: null });
            }
            if (fn === 'nk_lookup_proposal_requests') {
              const ident = String(args.p_identifier || '').trim();
              const pw = String(args.p_password || '').trim();
              const isCode = /^NKQ-/i.test(ident) || /[A-Za-z]/.test(ident);
              const digits = ident.replace(/[^0-9]/g, '');
              const matched = db.proposal_requests
                .filter(r => (isCode ? r.receipt_code.toUpperCase() === ident.toUpperCase() : r.phone_digits === digits) && r._password === pw)
                .map(({ _password, phone_digits, ...pub }) => pub);
              if (matched.length === 0) {
                return Promise.resolve({ data: null, error: { message: '일치하는 견적 요청 내역이 없습니다. 접수번호(또는 연락처)와 비밀번호를 확인해 주세요.' } });
              }
              return Promise.resolve({ data: matched, error: null });
            }
            if (fn === 'nk_update_proposal_request') {
              const row = db.proposal_requests.find(r => r.id === Number(args.p_id) && r.receipt_code.toUpperCase() === String(args.p_receipt_code || '').toUpperCase());
              if (!row || row._password !== String(args.p_current_password || '')) {
                return Promise.resolve({ data: null, error: { message: '접수번호 또는 비밀번호가 일치하지 않습니다.' } });
              }
              if (row.status === '완료' || row.status === '취소') {
                return Promise.resolve({ data: null, error: { message: '이미 ' + row.status + '된 견적 요청은 수정할 수 없습니다.' } });
              }
              Object.assign(row, {
                won_name: String(args.p_won_name || '').trim(),
                manager_name: String(args.p_manager_name || '').trim(),
                phone: String(args.p_phone || '').trim(),
                phone_digits: String(args.p_phone || '').replace(/[^0-9]/g, ''),
                email: args.p_email || null,
                region: String(args.p_region || '').trim(),
                visit_date: args.p_visit_date || null,
                items_text: String(args.p_items_text || ''),
                item_post_ids: Array.isArray(args.p_item_post_ids) ? args.p_item_post_ids : [],
                inquiry: args.p_inquiry || null,
                revision_count: (row.revision_count || 0) + 1,
                updated_at: new Date().toISOString()
              });
              if (args.p_new_password) row._password = String(args.p_new_password).trim();
              const { _password, phone_digits, ...pub } = row;
              return Promise.resolve({ data: pub, error: null });
            }
            if (fn === 'nk_admin_reset_proposal_password') {
              const row = db.nk_proposal_requests.find(r => r.id === Number(args.p_id));
              if (!row) return Promise.resolve({ data: null, error: { message: '해당 견적 요청을 찾을 수 없습니다.' } });
              const tempPw = 'TMP23456';
              row._password = tempPw;
              row.updated_at = new Date().toISOString();
              return Promise.resolve({
                data: {
                  id: row.id,
                  receipt_code: row.receipt_code,
                  won_name: row.won_name,
                  temp_password: tempPw,
                  lookup_url: 'https://n-kids.github.io/newkids/proposal?mode=lookup&code=' + row.receipt_code,
                  updated_at: row.updated_at
                },
                error: null
              });
            }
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
    if (url.hostname === 'newkids-bot.onrender.com' && url.pathname === '/app/proposals/notify') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true,"queued":true}' });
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
  await page.fill('#proposal-lookup-pw', '1234');
  await page.fill('#proposal-lookup-pw-confirm', '1234');
  await page.locator('#nk-privacy-agree').check();
  await page.locator('#proposalForm button[type="submit"]').click();
  await expect(page.locator('#proposal-receipt-area')).toBeVisible();
  await expect(page.locator('#proposal-receipt-text')).toContainText('해바라기어린이집');
  await expect(page.locator('.nk-receipt-code-card .nk-code-value')).toContainText('NKQ-');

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

test('admin posts same-day filter: KST day bounds, today quick button, KST display date & range validation', async ({ browser }) => {
  const context = await browser.newContext({ userAgent: REAL_UA });
  await setupRoutes(context);
  const page = await context.newPage();

  const todayKst = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
  const [y, m, d] = todayKst.split('-').map(Number);
  const kstStartMs = Date.UTC(y, m - 1, d) - 9 * 3600 * 1000;
  const kstNextStartMs = Date.UTC(y, m - 1, d + 1) - 9 * 3600 * 1000;
  const yesterdayKst = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date(kstStartMs - 1000));

  await page.goto('/admin.html');
  await page.locator('.nav-item', { hasText: '게시글 관리' }).click();

  await page.evaluate(({ startMs, nextMs }) => {
    window.__NK_CONV_DB.total_posts.push(
      { id: 201, title: '어제 마지막 글', category: 'notice', is_visible: true, is_draft: false, video_url: '', order_num: 1, created_at: new Date(startMs - 1).toISOString(), content: '<p>어제</p>' },
      { id: 202, title: '오늘 자정 글', category: 'notice', is_visible: true, is_draft: false, video_url: '', order_num: 2, created_at: new Date(startMs).toISOString(), content: '<p>오늘0시</p>' },
      { id: 203, title: '오늘 새벽 글', category: 'notice', is_visible: true, is_draft: false, video_url: '', order_num: 3, created_at: new Date(startMs + 8.5 * 3600 * 1000).toISOString(), content: '<p>오늘새벽</p>' },
      { id: 204, title: '오늘 마감 글', category: 'notice', is_visible: true, is_draft: false, video_url: '', order_num: 4, created_at: new Date(nextMs - 1).toISOString(), content: '<p>오늘끝</p>' },
      { id: 205, title: '내일 자정 글', category: 'notice', is_visible: true, is_draft: false, video_url: '', order_num: 5, created_at: new Date(nextMs).toISOString(), content: '<p>내일0시</p>' }
    );
  }, { startMs: kstStartMs, nextMs: kstNextStartMs });

  const todayBtn = page.locator('#btn-filter-today');
  await expect(todayBtn).toBeVisible();
  await expect(todayBtn).toHaveAttribute('aria-pressed', 'false');

  await todayBtn.click();
  await expect(page.locator('#filter-start-date')).toHaveValue(todayKst);
  await expect(page.locator('#filter-end-date')).toHaveValue(todayKst);
  await expect(todayBtn).toHaveAttribute('aria-pressed', 'true');
  await expect(todayBtn).toHaveClass(/is-active/);

  const list = page.locator('#manage-list');
  await expect(list).toContainText('오늘 자정 글');
  await expect(list).toContainText('오늘 새벽 글');
  await expect(list).toContainText('오늘 마감 글');
  await expect(list).not.toContainText('어제 마지막 글');
  await expect(list).not.toContainText('내일 자정 글');
  await expect(list).not.toContainText('즐거운 한글 첫걸음');

  // Verify early-morning KST post shows KST registration date (not previous UTC day)
  await expect(page.locator('.post-manage-card[data-id="202"] .pm-info')).toContainText(`등록: ${todayKst}`);
  await expect(page.locator('.post-manage-card[data-id="203"] .pm-info')).toContainText(`등록: ${todayKst}`);

  // Changing end date manually clears active state on 오늘 button
  await page.fill('#filter-end-date', yesterdayKst);
  await expect(todayBtn).toHaveAttribute('aria-pressed', 'false');
  await expect(todayBtn).not.toHaveClass(/is-active/);

  // Inverted range shows clear warning
  await page.locator('#tab-posts .filter-search-bar button', { hasText: '검색' }).click();
  await expect(list).toContainText('시작일은 종료일보다 이후일 수 없습니다.');

  // Reset restores full list
  await page.locator('#tab-posts .filter-search-bar button', { hasText: '초기화' }).click();
  await expect(page.locator('#filter-start-date')).toHaveValue('');
  await expect(page.locator('#filter-end-date')).toHaveValue('');
  await expect(list).toContainText('즐거운 한글 첫걸음');
  await expect(list).toContainText('어제 마지막 글');

  await context.close();
});

test('proposal quote request lookup and edit: receipt code, wrong password denied, phone lookup, edit revision & locked state', async ({ browser }) => {
  const context = await browser.newContext({ userAgent: REAL_UA });
  await setupRoutes(context);
  const page = await context.newPage();

  // 1. Submit new quote request with password (notifies Naver Works, NOT Google Sheet/mail)
  const notifyPayloads = [];
  const sheetRequests = [];
  await page.route('https://newkids-bot.onrender.com/app/proposals/notify', async route => {
    notifyPayloads.push(route.request().postDataJSON());
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true,"queued":true}' });
  });
  await page.route('https://script.google.com/**', async route => {
    sheetRequests.push(route.request().url());
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{"result":"success"}' });
  });

  await page.goto('/proposal.html?pickIds=101&pickCat=korean');
  await expect(page.locator('#proposal-edit-banner')).toBeHidden();
  await expect(page.locator('input[name="items"][data-post-id="101"]')).toBeChecked();
  await page.fill('input[name="wonName"]', '햇살유치원');
  await page.fill('input[name="manager"]', '박선생');
  await page.fill('input[name="phone"]', '010-5555-6666');
  await page.fill('input[name="email"]', 'teacher@haessal.kr');
  await page.fill('input[name="region"]', '서울 강서구');
  await page.fill('textarea[name="inquiry"]', '초기 문의 내용');
  await page.fill('#proposal-lookup-pw', '4321');
  await page.fill('#proposal-lookup-pw-confirm', '4321');
  await page.locator('#nk-privacy-agree').check();
  await page.locator('#btn-proposal-submit').click();

  await expect(page.locator('#proposal-receipt-area')).toBeVisible();
  const receiptCode = (await page.locator('.nk-receipt-code-card .nk-code-value').textContent() || '').trim();
  expect(receiptCode).toMatch(/^NKQ-/);
  await expect.poll(() => notifyPayloads.length).toBe(1);
  expect(notifyPayloads[0]).toMatchObject({ receipt_code: receiptCode, is_edit: false, revision_count: 0 });
  expect(sheetRequests.length).toBe(0);

  // 2. Navigate to lookup screen via button; wrong password is rejected
  await page.locator('#btn-go-lookup-after-submit').click();
  await expect(page.locator('#tab-proposal-lookup')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#lookup-identifier')).toHaveValue(receiptCode);
  await page.fill('#lookup-password', '9999');
  await page.locator('#btn-proposal-lookup').click();
  await expect(page.locator('#proposal-lookup-error')).toContainText('일치하는 견적 요청 내역이 없습니다');

  // 3. Lookup by phone number with valid password succeeds
  await page.fill('#lookup-identifier', '010-5555-6666');
  await page.fill('#lookup-password', '4321');
  await page.locator('#btn-proposal-lookup').click();
  const card = page.locator('.nk-lookup-card');
  await expect(card).toContainText(receiptCode);
  await expect(card).toContainText('햇살유치원');
  await expect(card).toContainText('초기 문의 내용');

  // 4. Enter edit mode, verify fields & selection restored, edit content + change password
  await card.locator('button', { hasText: '내용 수정하기' }).click();
  await expect(page.locator('#proposal-edit-banner')).toBeVisible();
  await expect(page.locator('input[name="wonName"]')).toHaveValue('햇살유치원');
  await expect(page.locator('input[name="items"][data-post-id="101"]')).toBeChecked();

  await page.fill('input[name="wonName"]', '햇살병설유치원');
  await page.fill('textarea[name="inquiry"]', '수정된 문의 내용입니다.');
  await page.fill('#proposal-lookup-pw', '7788');
  await page.fill('#proposal-lookup-pw-confirm', '7788');
  await page.locator('#btn-proposal-submit').click();

  await expect(page.locator('#proposal-receipt-area')).toContainText('견적 요청 내용이 수정되었습니다');
  await expect(page.locator('#proposal-receipt-text')).toContainText('햇살병설유치원');
  await expect(page.locator('#proposal-receipt-text')).toContainText('수정 횟수: 1회');
  await expect.poll(() => notifyPayloads.length).toBe(2);
  expect(notifyPayloads[1]).toMatchObject({ receipt_code: receiptCode, is_edit: true, revision_count: 1 });
  expect(sheetRequests.length).toBe(0);

  // 5. Verify old password no longer works, new password works and shows updated revision
  await page.locator('#btn-go-lookup-after-submit').click();
  await page.fill('#lookup-identifier', receiptCode);
  await page.fill('#lookup-password', '4321');
  await page.locator('#btn-proposal-lookup').click();
  await expect(page.locator('#proposal-lookup-error')).toBeVisible();

  await page.fill('#lookup-password', '7788');
  await page.locator('#btn-proposal-lookup').click();
  await expect(page.locator('.nk-lookup-card')).toContainText('햇살병설유치원');
  await expect(page.locator('.nk-lookup-card')).toContainText('수정 1회');
  await expect(page.locator('.nk-lookup-card')).toContainText('수정된 문의 내용입니다.');

  // 6. Completed request disables editing
  await page.evaluate(() => { window.__NK_CONV_DB.proposal_requests[0].status = '완료'; });
  await page.locator('#btn-proposal-lookup').click();
  await expect(page.locator('.nk-lookup-card button', { hasText: '내용 수정하기' })).toBeDisabled();
  await expect(page.locator('.nk-lookup-card')).toContainText('이미 완료된 견적 요청은 수정할 수 없습니다');

  await context.close();
});

test('admin quote request management: status chips, KST today filter, status/note update & delete', async ({ browser }) => {
  const context = await browser.newContext({ userAgent: REAL_UA });
  await setupRoutes(context);
  const page = await context.newPage();
  page.on('dialog', d => d.accept());

  const todayKst = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
  const [y, m, d] = todayKst.split('-').map(Number);
  const kstStartMs = Date.UTC(y, m - 1, d) - 9 * 3600 * 1000;

  await page.goto('/admin.html');
  await page.evaluate(({ startMs }) => {
    window.__NK_CONV_DB.nk_proposal_requests.push(
      {
        id: 701,
        receipt_code: 'NKQ-20261222-ADM1',
        won_name: '무지개어린이집',
        manager_name: '김선생',
        phone: '010-2222-3333',
        email: 'rainbow@test.kr',
        region: '서울 송파구',
        visit_date: '2026-12-28',
        items_text: '[한글] 즐거운 한글 첫걸음',
        item_post_ids: [101],
        inquiry: '오전 상담 희망합니다.',
        status: '접수',
        admin_note: '',
        revision_count: 1,
        created_at: new Date(startMs + 3600 * 1000).toISOString(),
        updated_at: new Date(startMs + 7200 * 1000).toISOString()
      },
      {
        id: 702,
        receipt_code: 'NKQ-20261201-OLD2',
        won_name: '솔잎유치원',
        manager_name: '이원장',
        phone: '010-4444-5555',
        email: null,
        region: '경기 김포시',
        visit_date: null,
        items_text: '[과학] 신나는 과학 탐구',
        item_post_ids: [102],
        inquiry: '지난 견적 요청',
        status: '완료',
        admin_note: '발송 완료',
        revision_count: 0,
        created_at: new Date(startMs - 5 * 86400 * 1000).toISOString(),
        updated_at: new Date(startMs - 4 * 86400 * 1000).toISOString()
      }
    );
  }, { startMs: kstStartMs });

  await page.locator('.nav-item', { hasText: '신청서 확인' }).click();
  await expect(page.locator('#prop-adm-list')).toContainText('NKQ-20261222-ADM1');
  await expect(page.locator('#prop-adm-list')).toContainText('무지개어린이집');
  await expect(page.locator('#prop-detail-701')).toBeHidden();
  await expect(page.locator('#prop-adm-status-chips')).toContainText('전체 (2)');
  await expect(page.locator('#prop-adm-status-chips')).toContainText('접수 (1)');
  await expect(page.locator('#prop-adm-status-chips')).toContainText('완료 (1)');

  // Opening one card automatically collapses the previously opened card (single-open accordion)
  await page.locator('.nk-prop-card[data-id="701"] .nk-prop-summary').click();
  await expect(page.locator('#prop-detail-701')).toBeVisible();
  await expect(page.locator('#prop-detail-702')).toBeHidden();
  await page.locator('.nk-prop-card[data-id="702"] .nk-prop-summary').click();
  await expect(page.locator('#prop-detail-702')).toBeVisible();
  await expect(page.locator('#prop-detail-701')).toBeHidden();
  await expect(page.locator('.nk-prop-card[data-id="701"] .nk-prop-summary')).toHaveAttribute('aria-expanded', 'false');

  // KST today button filters to today's request only
  await page.locator('#btn-prop-adm-today').click();
  await expect(page.locator('#prop-adm-list')).toContainText('무지개어린이집');
  await expect(page.locator('#prop-adm-list')).not.toContainText('솔잎유치원');

  // Reset restores both; status chip filters
  await page.locator('#btn-prop-adm-reset').click();
  await expect(page.locator('#prop-adm-list')).toContainText('솔잎유치원');
  await page.locator('#prop-adm-status-chips button[data-status="접수"]').click();
  await expect(page.locator('#prop-adm-list')).not.toContainText('솔잎유치원');

  // Expand card to inspect details, issue temp password, update status & internal memo
  const card = page.locator('.nk-prop-card[data-id="701"]');
  await card.locator('.nk-prop-summary').click();
  await expect(page.locator('#prop-detail-701')).toBeVisible();
  await expect(card).toContainText('요청자 수정 1회');
  await card.locator('button', { hasText: '임시 비밀번호 발급' }).click();
  await expect(card.locator('.nk-prop-temp-pw-box')).toBeVisible();
  await expect(card.locator('.nk-prop-temp-pw-value')).toHaveText('TMP23456');
  await card.locator('.nk-prop-temp-pw-close').click();
  await expect(card.locator('.nk-prop-temp-pw-box')).toHaveCount(0);
  await card.locator('.nk-prop-status-select').selectOption('완료');
  await card.locator('.nk-prop-admin-note').fill('견적서 이메일 발송함');
  await card.locator('button', { hasText: '상태·메모 저장' }).click();
  await expect.poll(() => page.evaluate(() => window.__NK_CONV_DB.nk_proposal_requests.find(r => r.id === 701)?.status)).toBe('완료');
  await expect.poll(() => page.evaluate(() => window.__NK_CONV_DB.nk_proposal_requests.find(r => r.id === 701)?.admin_note)).toBe('견적서 이메일 발송함');
  // While still on the '접수' chip, the card moved to '완료' so it leaves this filtered view
  await expect(page.locator('#prop-detail-701')).toHaveCount(0);

  // Switch to 완료 chip: card stays expanded (expandedIds preserved) and delete button is clickable
  await page.locator('#prop-adm-status-chips button[data-status="완료"]').click();
  await expect(page.locator('#prop-adm-list')).toContainText('무지개어린이집');
  await expect(page.locator('#prop-detail-701')).toBeVisible();
  await page.locator('.nk-prop-card[data-id="701"] button', { hasText: '삭제' }).click();
  await expect.poll(() => page.evaluate(() => window.__NK_CONV_DB.nk_proposal_requests.some(r => r.id === 701))).toBe(false);

  await context.close();
});

test('admin dashboard unanswered card: 1 post navigates directly to view?id, 2+ opens picker modal', async ({ browser }) => {
  const context = await browser.newContext({ userAgent: REAL_UA });
  await setupRoutes(context);
  const page = await context.newPage();

  await page.goto('/admin.html');
  await expect(page.locator('#dashboard-tasks')).toContainText('답변 대기 게시글');

  // 1) 답변 대기 문의글이 2건일 때: 선택 모달이 열리고 각 항목이 view?id=로 연결됨
  await page.evaluate(async () => {
    window.__NK_CONV_DB.total_posts = [
      { id: 901, title: '첫 번째 문의글', category: 'qna', link_url: '김원장', is_draft: false, is_visible: true, created_at: '2026-12-27T01:00:00Z' },
      { id: 902, title: '두 번째 문의글', category: 'qna', link_url: '이선생', is_draft: false, is_visible: true, created_at: '2026-12-27T02:00:00Z' }
    ];
    window.__NK_CONV_DB.post_comments = [];
    await window.nkRefreshDashboardTasks();
  });

  const unansweredCard = page.locator('#dashboard-tasks button', { hasText: '답변 대기 게시글' });
  await expect(unansweredCard).toContainText('2');
  await expect(unansweredCard).toContainText('눌러서 문의글 선택');
  await unansweredCard.click();

  const modal = page.locator('#nk-unanswered-modal');
  await expect(modal).toBeVisible();
  await expect(modal.locator('a.nk-unanswered-link[data-post-id="902"]')).toHaveAttribute('href', 'view?id=902');
  await expect(modal.locator('a.nk-unanswered-link[data-post-id="901"]')).toHaveAttribute('href', 'view?id=901');
  await modal.locator('[data-modal-close]').click();
  await expect(modal).toBeHidden();

  // 2) 답변 대기 문의글이 1건일 때: 클릭 즉시 view?id=901로 이동
  await page.evaluate(async () => {
    window.__NK_CONV_DB.total_posts = [
      { id: 901, title: '단독 문의글', category: 'qna', link_url: '김원장', is_draft: false, is_visible: true, created_at: '2026-12-27T01:00:00Z' }
    ];
    window.__NK_CONV_DB.post_comments = [];
    await window.nkRefreshDashboardTasks();
  });

  await expect(unansweredCard).toContainText('1');
  await expect(unansweredCard).toContainText('눌러서 해당 문의글 바로 보기');
  await Promise.all([
    page.waitForURL(/view\?id=901/),
    unansweredCard.click()
  ]);

  await context.close();
});

test('proposal category accordion supports select-all and clear-all checkboxes', async ({ browser }) => {
  const context = await browser.newContext({ userAgent: REAL_UA });
  await setupRoutes(context);
  const page = await context.newPage();

  await page.goto('/proposal.html');
  // 한글 카테고리에 2개 항목이 보이도록 보강 후 리로드 대신 기존 샘플에 추가
  const koreanWrapper = page.locator('.sub-cat-wrapper[data-cat-code="korean"]');
  await expect(koreanWrapper).toBeVisible();
  await koreanWrapper.locator('.sub-cat-header').click();

  const selectAllBtn = koreanWrapper.locator('.proposal-panel-select-all');
  const clearAllBtn = koreanWrapper.locator('.proposal-panel-clear-all');
  await expect(selectAllBtn).toBeVisible();
  await expect(selectAllBtn).toBeEnabled();
  await expect(clearAllBtn).toBeDisabled();

  // 전체 선택 클릭
  await selectAllBtn.click();
  const checkboxes = koreanWrapper.locator('input[name="items"]');
  const totalCount = await checkboxes.count();
  expect(totalCount).toBeGreaterThan(0);
  for (let i = 0; i < totalCount; i++) {
    await expect(checkboxes.nth(i)).toBeChecked();
  }
  await expect(koreanWrapper.locator('.sub-cat-count')).toHaveText(`${totalCount}개 선택`);
  await expect(selectAllBtn).toBeDisabled();
  await expect(clearAllBtn).toBeEnabled();
  await expect(page.locator('#nk-proposal-summary')).toContainText(`${totalCount}개`);

  // 선택 취소 클릭
  await clearAllBtn.click();
  for (let i = 0; i < totalCount; i++) {
    await expect(checkboxes.nth(i)).not.toBeChecked();
  }
  await expect(koreanWrapper.locator('.sub-cat-count')).toHaveText(`${totalCount}개`);
  await expect(selectAllBtn).toBeEnabled();
  await expect(clearAllBtn).toBeDisabled();

  // 안 B: 소개 보기 링크가 새 탭 view?id=로 연결되고, 카드 클릭 시 체크 토글 확인
  const firstCard = koreanWrapper.locator('.proposal-item').first();
  const introLink = firstCard.locator('a.proposal-item-link');
  await expect(introLink).toHaveAttribute('target', '_blank');
  await expect(introLink).toHaveAttribute('href', /view\?id=/);
  await firstCard.locator('.proposal-item-name').click();
  await expect(checkboxes.first()).toBeChecked();

  await context.close();
});




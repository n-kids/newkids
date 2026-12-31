const { test, expect } = require('@playwright/test');
const fs = require('fs');
const zlib = require('zlib');

const DB_KEY = '__nk_video_editor_e2e_db_v1';

// CRC32 계산 (의존성 없이 원하는 크기의 유효 PNG 버퍼 생성)
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function createSolidPng(width, height, rgba) {
  const [r, g, b, a = 255] = rgba;
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const rowLen = 1 + width * 4;
  const raw = Buffer.alloc(rowLen * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * rowLen;
    raw[rowStart] = 0; // filter: None
    for (let x = 0; x < width; x += 1) {
      const p = rowStart + 1 + x * 4;
      raw[p] = r;
      raw[p + 1] = g;
      raw[p + 2] = b;
      raw[p + 3] = a;
    }
  }
  const compressed = zlib.deflateSync(raw, { level: 1 });
  return Buffer.concat([
    sig,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', compressed),
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);
}

const PORTRAIT_PNG_1 = createSolidPng(360, 640, [26, 60, 110, 255]);
const PORTRAIT_PNG_2 = createSolidPng(360, 640, [184, 90, 23, 255]);
const TINY_THUMB_PNG = createSolidPng(16, 9, [23, 36, 81, 255]);

function makeSeedDb() {
  const pastIso = '2026-12-01T09:00:00.000Z';
  return {
    seq: 500,
    uploads: [],
    removedPaths: [],
    rpcCalls: [],
    program_categories: [
      { code: 'culture', name: '원어민 행사', type: 'EVENT', hero_title: '원어민 행사', hero_desc: '세계 문화 체험 프로그램', is_visible: true, order_num: 0 },
      { code: 'season', name: '시즌 테마 행사', type: 'EVENT', hero_title: '시즌 테마 행사', hero_desc: '계절 테마 행사', is_visible: true, order_num: 1 },
      { code: 'play', name: '놀이행사', type: 'EVENT', hero_title: '놀이행사', hero_desc: '신나는 놀이행사', is_visible: true, order_num: 2 },
      { code: 'korean', name: '한글', type: 'EDU', hero_title: '한글', hero_desc: '뉴키즈 한글 교재', is_visible: true, order_num: 3 },
      { code: 'notice', name: '공지사항', type: 'BOARD', hero_title: '공지사항', hero_desc: '새 소식', is_visible: true, order_num: 4 },
    ],
    total_posts: [
      {
        id: 11,
        title: '마술사 체험',
        content: '<p>아이들이 신나는 마술사 체험 현장입니다.</p>',
        category: 'culture',
        order_num: 1,
        video_url: '',
        link_url: '',
        thumbnail_url: 'https://jmdyqdckclgfyimqpqce.supabase.co/storage/v1/object/public/images/old_magic_thumb.webp',
        image_url: null,
        password: '',
        download_password: '',
        is_notice: false,
        is_draft: false,
        is_visible: true,
        publish_at: pastIso,
        created_at: '2026-12-10T09:00:00.000Z',
        download_count: 0,
      },
      {
        id: 12,
        title: '통합 한글 1단계',
        content: '<p>통합 교재 소개</p>',
        category: 'EDU',
        order_num: 2,
        video_url: 'ORDER_ALL|https://youtu.be/oldVideo1234',
        link_url: '',
        thumbnail_url: 'https://jmdyqdckclgfyimqpqce.supabase.co/storage/v1/object/public/images/edu_old_thumb.webp',
        image_url: null,
        password: '',
        download_password: '',
        is_notice: false,
        is_draft: false,
        is_visible: true,
        publish_at: pastIso,
        created_at: '2026-12-09T09:00:00.000Z',
        download_count: 0,
      },
      {
        id: 13,
        title: '발주 전용 교재 항목',
        content: '',
        category: 'korean',
        order_num: 3,
        video_url: 'ORDER_ITEM',
        link_url: '',
        thumbnail_url: null,
        image_url: null,
        password: '',
        download_password: '',
        is_notice: false,
        is_draft: false,
        is_visible: true,
        publish_at: pastIso,
        created_at: '2026-12-08T09:00:00.000Z',
        download_count: 0,
      },
      {
        id: 14,
        title: '원어민 세계축제 하이라이트',
        content: '<p>커스텀 썸네일과 유튜브 링크가 함께 있는 행사 카드</p>',
        category: 'culture',
        order_num: 2,
        video_url: 'https://youtu.be/dQw4w9WgXcQ',
        link_url: '',
        thumbnail_url: 'https://jmdyqdckclgfyimqpqce.supabase.co/storage/v1/object/public/images/custom_culture_thumb.webp',
        image_url: null,
        password: '',
        download_password: '',
        is_notice: false,
        is_draft: false,
        is_visible: true,
        publish_at: pastIso,
        created_at: '2026-12-07T09:00:00.000Z',
        download_count: 0,
      },
      {
        id: 15,
        title: '원어민 사진 전용 체험',
        content: '<p>영상 없이 사진만 있는 행사 카드</p>',
        category: 'culture',
        order_num: 3,
        video_url: '',
        link_url: '',
        thumbnail_url: 'https://jmdyqdckclgfyimqpqce.supabase.co/storage/v1/object/public/images/photo_only_thumb.webp',
        image_url: null,
        password: '',
        download_password: '',
        is_notice: false,
        is_draft: false,
        is_visible: true,
        publish_at: pastIso,
        created_at: '2026-12-06T09:00:00.000Z',
        download_count: 0,
      },
    ],
    post_revisions: [],
    post_comments: [],
    admin_activity_logs: [],
    site_popups: [],
    custom_forms: [],
    form_responses: [],
    page_editor_publications: [],
  };
}

function buildSupabaseMockScript(seedJson) {
  return `(() => {
    const KEY = ${JSON.stringify(DB_KEY)};
    const copy = (v) => JSON.parse(JSON.stringify(v));

    function readDb() {
      try {
        const raw = localStorage.getItem(KEY);
        if (raw) return JSON.parse(raw);
      } catch (_) {}
      const init = ${seedJson};
      try { localStorage.setItem(KEY, JSON.stringify(init)); } catch (_) {}
      return init;
    }
    function writeDb(db) {
      try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (_) {}
    }

    function evalOrCondition(row, condStr) {
      const clauses = String(condStr || '').split(',').map(s => s.trim()).filter(Boolean);
      if (!clauses.length) return true;
      return clauses.some(clause => {
        const parts = clause.split('.');
        if (parts.length < 3) return true;
        const col = parts[0];
        const op = parts[1];
        const val = parts.slice(2).join('.');
        const cell = row[col];
        if (op === 'is' && val === 'null') return cell === null || cell === undefined;
        if (op === 'lte') return cell != null && String(cell) <= val;
        if (op === 'gte') return cell != null && String(cell) >= val;
        if (op === 'eq') return String(cell) === val;
        if (op === 'neq') return String(cell) !== val;
        if (op === 'ilike') {
          const needle = val.replace(/^%|%$/g, '').toLowerCase();
          return String(cell || '').toLowerCase().includes(needle);
        }
        return true;
      });
    }

    function createClientInstance() {
      const startLoggedOut = new URLSearchParams(location.search).has('test_logged_out');
      let signedIn = !startLoggedOut;

      function query(table) {
        const filters = [];
        let op = 'select';
        let payload = null;
        let wantSingle = false;
        let allowNullSingle = false;
        let orders = [];
        let limitNum = null;
        let rangeBounds = null;

        const chain = {
          select() { return chain; },
          insert(rows) { op = 'insert'; payload = Array.isArray(rows) ? rows : [rows]; return chain; },
          update(patch) { op = 'update'; payload = patch; return chain; },
          delete() { op = 'delete'; return chain; },
          eq(k, v) { filters.push(row => String(row[k]) === String(v)); return chain; },
          neq(k, v) { filters.push(row => row[k] !== v); return chain; },
          in(k, vals) { filters.push(row => vals.map(String).includes(String(row[k]))); return chain; },
          or(cond) { filters.push(row => evalOrCondition(row, cond)); return chain; },
          ilike(k, pat) {
            const raw = String(pat || '');
            const startsWild = raw.startsWith('%');
            const endsWild = raw.endsWith('%');
            const needle = raw.replace(/^%|%$/g, '').toLowerCase();
            filters.push(row => {
              const s = String(row[k] || '').toLowerCase();
              if (!startsWild && !endsWild) return s === needle;
              return s.includes(needle);
            });
            return chain;
          },
          gte(k, v) { filters.push(row => row[k] != null && String(row[k]) >= String(v)); return chain; },
          lte(k, v) { filters.push(row => row[k] != null && String(row[k]) <= String(v)); return chain; },
          is(k, v) { filters.push(row => v === null ? row[k] == null : row[k] === v); return chain; },
          order(col, opts) { orders.push({ col, asc: !opts || opts.ascending !== false }); return chain; },
          limit(n) { limitNum = n; return chain; },
          range(from, to) { rangeBounds = [from, to]; return chain; },
          single() { wantSingle = true; allowNullSingle = false; return chain; },
          maybeSingle() { wantSingle = true; allowNullSingle = true; return chain; },
          then(resolve, reject) {
            const db = readDb();
            if (table === 'site_config') {
              const row = { id: 1, company_name: '뉴키즈', primary_color: '#1a3c6e', accent_color: '#b85a17' };
              return Promise.resolve({ data: wantSingle ? row : [row], error: null }).then(resolve, reject);
            }
            const arr = db[table] || [];
            if (op === 'insert') {
              const inserted = payload.map(item => {
                db.seq = (db.seq || 500) + 1;
                return {
                  id: item.id ?? db.seq,
                  created_at: item.created_at || new Date().toISOString(),
                  ...copy(item)
                };
              });
              arr.push(...inserted);
              db[table] = arr;
              writeDb(db);
              return Promise.resolve({ data: copy(wantSingle ? inserted[0] : inserted), error: null }).then(resolve, reject);
            }
            if (op === 'update') {
              const updated = [];
              arr.forEach((row, idx) => {
                if (filters.every(fn => fn(row))) {
                  arr[idx] = { ...row, ...copy(payload) };
                  updated.push(arr[idx]);
                }
              });
              db[table] = arr;
              writeDb(db);
              return Promise.resolve({ data: copy(wantSingle ? (updated[0] || null) : updated), error: null }).then(resolve, reject);
            }
            if (op === 'delete') {
              const deleted = [];
              const kept = [];
              arr.forEach(row => {
                if (filters.every(fn => fn(row))) deleted.push(row);
                else kept.push(row);
              });
              db[table] = kept;
              writeDb(db);
              return Promise.resolve({ data: copy(deleted), error: null }).then(resolve, reject);
            }

            let matched = arr.filter(row => filters.every(fn => fn(row)));
            if (orders.length) {
              matched.sort((a, b) => {
                for (const o of orders) {
                  const av = a[o.col] ?? '';
                  const bv = b[o.col] ?? '';
                  if (av === bv) continue;
                  if (typeof av === 'number' && typeof bv === 'number') return o.asc ? av - bv : bv - av;
                  return o.asc ? String(av).localeCompare(String(bv)) : String(bv).localeCompare(String(av));
                }
                return 0;
              });
            }
            const totalCount = matched.length;
            if (rangeBounds) matched = matched.slice(rangeBounds[0], rangeBounds[1] + 1);
            if (limitNum !== null) matched = matched.slice(0, limitNum);
            return Promise.resolve({
              data: copy(wantSingle ? (matched[0] || null) : matched),
              count: totalCount,
              error: wantSingle && !allowNullSingle && !matched.length ? { message: 'Row not found' } : null
            }).then(resolve, reject);
          }
        };
        return chain;
      }

      const sessionObj = () => signedIn ? { user: { id: 'admin-1', email: 'admin@newkids.test' } } : null;

      return {
        from: query,
        storage: {
          from: (bucket) => ({
            upload: async (path, file, opts) => {
              const db = readDb();
              db.uploads = db.uploads || [];
              db.uploads.push({
                bucket,
                path,
                size: file && typeof file.size === 'number' ? file.size : 0,
                type: (file && file.type) || (opts && opts.contentType) || ''
              });
              writeDb(db);
              return { data: { path }, error: null };
            },
            getPublicUrl: (p) => ({
              data: { publicUrl: 'https://jmdyqdckclgfyimqpqce.supabase.co/storage/v1/object/public/' + bucket + '/' + p }
            }),
            remove: async (paths) => {
              const list = Array.isArray(paths) ? paths : [paths];
              const db = readDb();
              db.removedPaths = db.removedPaths || [];
              db.removedPaths.push(...list);
              writeDb(db);
              return { data: list.map(name => ({ name })), error: null };
            },
            list: async () => ({ data: [], error: null })
          })
        },
        auth: {
          getSession: async () => ({ data: { session: sessionObj() }, error: null }),
          signInWithPassword: async ({ email, password }) => {
            if (!email || !password) return { data: { session: null }, error: { message: '이메일과 비밀번호를 입력하세요.' } };
            signedIn = true;
            return { data: { session: sessionObj() }, error: null };
          },
          signOut: async () => { signedIn = false; return { error: null }; },
          onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } })
        },
        rpc: async (name, params) => {
          const db = readDb();
          db.rpcCalls = db.rpcCalls || [];
          db.rpcCalls.push({ name, params: params || null });
          if (name === 'is_nk_admin' || name === 'page_editor_is_admin') {
            writeDb(db);
            return { data: signedIn, error: null };
          }
          if (name === 'nk_find_unreferenced_image_paths') {
            const reqPaths = Array.isArray(params && params.p_paths) ? params.p_paths : [];
            const used = new Set();
            (db.total_posts || []).forEach(p => {
              ['thumbnail_url', 'image_url', 'video_url', 'content'].forEach(col => {
                const text = String(p[col] || '');
                reqPaths.forEach(rp => {
                  if (text.includes('/public/images/' + rp)) used.add(rp);
                });
              });
            });
            const unreferenced = reqPaths.filter(rp => !used.has(rp));
            writeDb(db);
            return { data: unreferenced, error: null };
          }
          writeDb(db);
          return { data: { count: 0, tallies: {} }, error: null };
        }
      };
    }

    window.__nkReadTestDb = readDb;
    window.supabase = { createClient: () => createClientInstance() };
  })();`;
}

async function setupRoutes(context, seedDb) {
  const sbMock = buildSupabaseMockScript(JSON.stringify(seedDb));
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname === '127.0.0.1' || url.hostname === 'localhost') {
      return route.continue();
    }
    if (url.hostname === 'cdn.jsdelivr.net' && url.pathname.includes('@supabase/supabase-js')) {
      return route.fulfill({ status: 200, contentType: 'application/javascript', body: sbMock });
    }
    if (
      url.hostname === 'fonts.googleapis.com' ||
      url.hostname === 'fonts.gstatic.com' ||
      (url.hostname === 'cdn.jsdelivr.net' && url.pathname.endsWith('.css')) ||
      (url.hostname === 'cdn.quilljs.com' && url.pathname.endsWith('.css'))
    ) {
      return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
    }
    if (url.hostname === 'cdn.quilljs.com' && url.pathname.endsWith('.js')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/javascript',
        body: `(() => {
          class MockQuill {
            constructor(selector) {
              const c = typeof selector === 'string' ? document.querySelector(selector) : selector;
              this.root = document.createElement('div');
              this.root.className = 'ql-editor';
              if (c) { c.innerHTML = ''; c.appendChild(this.root); }
            }
            static import() { return { whitelist: [] }; }
            static register() {}
            static find() { return null; }
            on() {}
            getText() { return ''; }
            getLength() { return 1; }
            getSelection() { return { index: 0, length: 0 }; }
            setSelection() {}
            blur() {}
            update() {}
            getModule() { return { hide() {} }; }
            setContents() {}
          }
          window.Quill = MockQuill;
        })();`
      });
    }
    if (url.hostname === 'unpkg.com' && url.pathname.includes('quill-blot-formatter')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/javascript',
        body: 'window.QuillBlotFormatter = { default: function() {} };'
      });
    }
    if (url.hostname === 'cdn.jsdelivr.net' && url.pathname.includes('sortablejs')) {
      return route.fulfill({ status: 200, contentType: 'application/javascript', body: 'window.Sortable = function(){};' });
    }
    if (url.hostname === 'cdnjs.cloudflare.com' || url.hostname === 'unpkg.com') {
      return route.fulfill({ status: 200, contentType: 'application/javascript', body: '' });
    }
    if (url.hostname.endsWith('supabase.co') && url.pathname.includes('/storage/v1/object/public/images/')) {
      return route.fulfill({ status: 200, contentType: 'image/png', body: TINY_THUMB_PNG });
    }
    if (url.hostname.endsWith('supabase.co')) {
      throw new Error('Production Supabase request blocked in test: ' + url.pathname);
    }
    if (url.hostname === 'via.placeholder.com' || url.hostname === 'img.youtube.com') {
      return route.fulfill({ status: 200, contentType: 'image/png', body: TINY_THUMB_PNG });
    }
    return route.fulfill({ status: 200, contentType: 'text/plain', body: '' });
  });
}

function attachErrorCollector(page) {
  const errors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      errors.push('console.error: ' + msg.text());
    }
  });
  page.on('pageerror', (err) => {
    errors.push('pageerror: ' + (err && err.message ? err.message : String(err)));
  });
  return errors;
}

test('1. 비로그인 게이트: ?test_logged_out=1 로그인 폼 표시 및 로그인 후 워크스페이스 진입', async ({ context, page }) => {
  await setupRoutes(context, makeSeedDb());
  const errors = attachErrorCollector(page);

  await page.goto('/video-editor?test_logged_out=1');
  await expect(page.locator('#ve-login-section')).toBeVisible();
  await expect(page.locator('#ve-login-form')).toBeVisible();
  await expect(page.locator('#ve-workspace')).toBeHidden();

  await page.locator('#ve-email').fill('admin@newkids.test');
  await page.locator('#ve-password').fill('secret-pass');
  await page.locator('#ve-login-submit').click();

  await expect(page.locator('#ve-workspace')).toBeVisible();
  await expect(page.locator('#ve-login-section')).toBeHidden();
  expect(errors).toEqual([]);
});

test('2. ?postId=11 자동 연동 & 원클릭 브랜드 템플릿 적용 확인', async ({ context, page }) => {
  await setupRoutes(context, makeSeedDb());
  const errors = attachErrorCollector(page);

  await page.goto('/video-editor?postId=11');
  await expect(page.locator('#ve-workspace')).toBeVisible();

  await expect(page.locator('#ve-post-picker-label')).toHaveText('마술사 체험');
  await expect(page.locator('#ve-project-name')).toHaveValue('마술사 체험 홍보영상');

  const initialState = await page.evaluate(() => window.__nkVideoEditor.getState());
  expect(initialState.linkedPost.id).toBe(11);
  expect(initialState.linkedPost.category).toBe('culture');
  expect(initialState.brand.templateKey).toBe('culture');
  expect(initialState.brand.intro.title).toBe('마술사 체험');

  // 브랜드 탭에서 원클릭 템플릿 전환 확인
  await page.locator('#ve-tab-btn-brand').click();
  await expect(page.locator('#ve-intro-title')).toHaveValue('마술사 체험');
  await page.locator('.ve-tpl-card[data-template="season"]').click();
  await expect(page.locator('.ve-tpl-card[data-template="season"]')).toHaveClass(/active/);

  const afterTemplate = await page.evaluate(() => window.__nkVideoEditor.getState());
  expect(afterTemplate.brand.templateKey).toBe('season');
  expect(afterTemplate.brand.intro.title).toBe('마술사 체험');
  expect(errors).toEqual([]);
});

test('3. 미디어 추가 · 트림 · 분할 · 16:9↔9:16 전환 · 클립 고정 마스크 좌표 유지', async ({ context, page }) => {
  await setupRoutes(context, makeSeedDb());
  const errors = attachErrorCollector(page);

  await page.goto('/video-editor');
  await expect(page.locator('#ve-workspace')).toBeVisible();

  // 세로(360×640) PNG 2장 업로드
  await page.locator('#ve-media-input').setInputFiles([
    { name: 'portrait-1.png', mimeType: 'image/png', buffer: PORTRAIT_PNG_1 },
    { name: 'portrait-2.png', mimeType: 'image/png', buffer: PORTRAIT_PNG_2 },
  ]);

  await expect(page.locator('#ve-media-count')).toHaveText('2');
  // 첫 번째 사진은 자동 타임라인 추가됨 → 두 번째 사진도 타임라인 추가
  await page.locator('#ve-media-list .ve-list-card').nth(1).locator('[data-add-asset]').click();

  await expect.poll(async () => page.evaluate(() => window.__nkVideoEditor.getState().clips.length)).toBe(2);

  // 첫 번째 클립 선택 후 표시 길이(트림) 조정 (4.0s -> 5.0s)
  await page.locator('#ve-track-clips .ve-tl-clip-image').first().click();
  await expect(page.locator('#ve-insp-img-dur')).toBeVisible();
  await page.locator('#ve-insp-img-dur').fill('5');
  await page.locator('#ve-insp-img-dur').dispatchEvent('change');

  // 재생 헤드를 첫 번째 클립 구간(인트로 2.5초 이후 -> 4.0초)으로 이동 후 초상권 모자이크 마스크 추가
  await page.evaluate(() => window.__nkVideoEditor.setCurrentTime(4.0));
  await page.locator('#ve-tab-btn-mask').click();
  await page.locator('#ve-add-mask-btn').click();

  await expect(page.locator('#ve-mask-count')).toHaveText('1');

  const beforeAspect = await page.evaluate(() => {
    const s = window.__nkVideoEditor.getState();
    return {
      firstClipId: s.clips[0].id,
      clipDuration: s.clips[0].duration,
      mask: s.masks[0],
    };
  });
  expect(beforeAspect.clipDuration).toBe(5);
  expect(beforeAspect.mask.clipId).toBe(beforeAspect.firstClipId);
  expect(beforeAspect.mask.mode).toBe('mosaic');
  const origNorm = {
    x: beforeAspect.mask.keyframes[0].x,
    y: beforeAspect.mask.keyframes[0].y,
    w: beforeAspect.mask.keyframes[0].w,
    h: beforeAspect.mask.keyframes[0].h,
  };

  // 16:9 -> 9:16 -> 16:9 전환 후에도 마스크 clipId 및 원본 프레임 정규화 좌표 보존
  await page.locator('#ve-aspect-9-16').click();
  await expect(page.locator('#ve-aspect-9-16')).toHaveClass(/active/);
  const at916 = await page.evaluate(() => window.__nkVideoEditor.getState());
  expect(at916.settings.aspect).toBe('9:16');
  expect(at916.masks[0].clipId).toBe(beforeAspect.firstClipId);
  expect(at916.masks[0].keyframes[0]).toMatchObject(origNorm);

  await page.locator('#ve-aspect-16-9').click();
  await expect(page.locator('#ve-aspect-16-9')).toHaveClass(/active/);

  // 첫 번째 클립 중간(타임라인 4.5초 = 클립 내 2.0초)에서 분할
  await page.evaluate(() => window.__nkVideoEditor.setCurrentTime(4.5));
  await page.locator('#ve-btn-split').click();

  const afterSplit = await page.evaluate(() => window.__nkVideoEditor.getState());
  expect(afterSplit.clips.length).toBe(3);
  const leftClipId = afterSplit.clips[0].id;
  const rightClipId = afterSplit.clips[1].id;
  expect(leftClipId).toBe(beforeAspect.firstClipId);
  expect(rightClipId).not.toBe(leftClipId);

  // 분할된 양쪽 클립에 마스크가 clipId 고정 + 정규화 좌표 동일하게 유지됨
  expect(afterSplit.masks.length).toBe(2);
  const leftMask = afterSplit.masks.find((m) => m.clipId === leftClipId);
  const rightMask = afterSplit.masks.find((m) => m.clipId === rightClipId);
  expect(leftMask).toBeTruthy();
  expect(rightMask).toBeTruthy();
  expect(leftMask.keyframes[0]).toMatchObject(origNorm);
  expect(rightMask.keyframes[0]).toMatchObject(origNorm);
  expect(errors).toEqual([]);
});

test('4. 배속 변경 자동 음소거 & 내장 BGM 프리셋 추가', async ({ context, page }) => {
  await setupRoutes(context, makeSeedDb());
  const errors = attachErrorCollector(page);

  await page.goto('/video-editor');
  await expect(page.locator('#ve-workspace')).toBeVisible();

  // 브라우저 내 MediaRecorder로 짧은 실제 WebM 영상 파일 생성 후 #ve-media-input에 주입
  const videoInjected = await page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 160;
    c.height = 90;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#1a3c6e';
    ctx.fillRect(0, 0, 160, 90);
    const stream = c.captureStream(10);
    const rec = new MediaRecorder(stream, { mimeType: 'video/webm' });
    const chunks = [];
    rec.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunks.push(e.data); };
    const done = new Promise((resolve) => { rec.onstop = resolve; });
    rec.start();
    await new Promise((r) => setTimeout(r, 350));
    ctx.fillStyle = '#b85a17';
    ctx.fillRect(20, 20, 120, 50);
    await new Promise((r) => setTimeout(r, 350));
    rec.stop();
    await done;
    stream.getTracks().forEach((t) => t.stop());

    const blob = new Blob(chunks, { type: 'video/webm' });
    const file = new File([blob], 'sample-clip.webm', { type: 'video/webm' });
    const dt = new DataTransfer();
    dt.items.add(file);
    const input = document.getElementById('ve-media-input');
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return blob.size;
  });
  expect(videoInjected).toBeGreaterThan(0);

  await expect.poll(async () => page.evaluate(() => window.__nkVideoEditor.getState().clips.length)).toBe(1);
  // 영상 클립 인스펙터에서 배속을 1.5x로 변경 -> 자동 음소거 확인
  await expect(page.locator('#ve-insp-muted')).not.toBeChecked();
  await page.locator('[data-clip-speed="1.5"]').click();
  await expect(page.locator('#ve-insp-muted')).toBeChecked();

  const clipState = await page.evaluate(() => window.__nkVideoEditor.getState().clips[0]);
  expect(clipState.speed).toBe(1.5);
  expect(clipState.muted).toBe(true);

  // 내장 BGM 프리셋 추가
  await page.locator('#ve-tab-btn-audio').click();
  await page.locator('#ve-bgm-presets [data-add-bgm]').first().click();
  await expect(page.locator('#ve-audio-count')).toHaveText('1');

  const audioTrack = await page.evaluate(() => window.__nkVideoEditor.getState().audioTracks[0]);
  expect(audioTrack.role).toBe('bgm');
  expect(audioTrack.sourceType).toBe('builtin');
  expect(audioTrack.loop).toBe(true);
  expect(errors).toEqual([]);
});

test('5. IndexedDB 자동 임시저장 → 새로고침 복구 배너 → 복구하기 시 클립·자막·마스크·연결 게시글 복원', async ({ context, page }) => {
  await setupRoutes(context, makeSeedDb());
  const errors = attachErrorCollector(page);
  page.on('dialog', (d) => d.accept());

  await page.goto('/video-editor');
  await expect(page.locator('#ve-workspace')).toBeVisible();

  // 게시글 연결 (#11 마술사 체험)
  await page.locator('#ve-post-picker-btn').click();
  await expect(page.locator('#ve-post-list [data-pick-post-id="11"]')).toBeVisible();
  await page.locator('#ve-post-list [data-pick-post-id="11"]').click();
  await expect(page.locator('#ve-post-picker-label')).toHaveText('마술사 체험');

  // 사진 업로드 (자동 클립 추가)
  await page.locator('#ve-media-input').setInputFiles([
    { name: 'restore-photo.png', mimeType: 'image/png', buffer: PORTRAIT_PNG_1 },
  ]);
  await expect.poll(async () => page.evaluate(() => window.__nkVideoEditor.getState().clips.length)).toBe(1);

  // 클립 구간으로 이동 후 자막 + 마스크 추가
  await page.evaluate(() => window.__nkVideoEditor.setCurrentTime(3.2));
  await page.locator('#ve-tab-btn-subtitle').click();
  await page.locator('#ve-add-subtitle-btn').click();
  await page.locator('#ve-insp-sub-text').fill('복구 테스트 자막');
  await page.locator('#ve-insp-sub-text').dispatchEvent('change');

  await page.locator('#ve-tab-btn-mask').click();
  await page.locator('#ve-add-mask-btn').click();

  // 명시적 자동저장 트리거 완료 대기
  const savedMeta = await page.evaluate(() => window.__nkVideoEditor.triggerAutosave());
  expect(savedMeta && savedMeta.id).toBeTruthy();

  // 새로고침 후 복구 배너 표시 & 복구하기 클릭
  await page.reload();
  await expect(page.locator('#ve-workspace')).toBeVisible();
  await expect(page.locator('#ve-restore-banner')).toBeVisible();
  await page.locator('#ve-restore-btn').click();
  await expect(page.locator('#ve-restore-banner')).toBeHidden();

  await expect.poll(async () => page.evaluate(() => {
    const s = window.__nkVideoEditor.getState();
    return {
      clips: s.clips.length,
      subtitles: s.subtitles.map((x) => x.text),
      masks: s.masks.length,
      linkedPostId: s.linkedPost ? s.linkedPost.id : null,
      linkedPostTitle: s.linkedPost ? s.linkedPost.title : null,
    };
  })).toEqual({
    clips: 1,
    subtitles: ['복구 테스트 자막'],
    masks: 1,
    linkedPostId: 11,
    linkedPostTitle: '마술사 체험',
  });
  expect(errors).toEqual([]);
});

test('6. 대표 썸네일 WebP 업로드 & total_posts 반영 + 구 썸네일 정리 + ORDER_ALL| 유튜브 URL 보존', async ({ context, page }) => {
  await setupRoutes(context, makeSeedDb());
  const errors = attachErrorCollector(page);

  // 1) 행사 게시글 #11에 대표 썸네일 WebP 업로드 및 반영
  await page.goto('/video-editor?postId=11');
  await expect(page.locator('#ve-workspace')).toBeVisible();
  await expect(page.locator('#ve-post-picker-label')).toHaveText('마술사 체험');

  await page.locator('#ve-thumb-btn').click();
  await expect(page.locator('#ve-thumb-modal')).toBeVisible();
  await expect(page.locator('#ve-thumb-publish-post')).toBeEnabled();
  await page.locator('#ve-thumb-publish-post').click();

  await expect.poll(async () => page.evaluate(() => {
    const db = window.__nkReadTestDb();
    const post = db.total_posts.find((p) => p.id === 11);
    return {
      uploadCount: db.uploads.length,
      uploadPath: db.uploads[0] ? db.uploads[0].path : '',
      thumbUrl: post ? post.thumbnail_url : '',
      removedPaths: db.removedPaths,
    };
  })).toMatchObject({
    uploadCount: 1,
    removedPaths: ['old_magic_thumb.webp'],
  });

  const dbAfterThumb = await page.evaluate(() => window.__nkReadTestDb());
  expect(dbAfterThumb.uploads[0].path).toMatch(/^vid_thumb_11_\d+\.webp$/);
  expect(dbAfterThumb.total_posts.find((p) => p.id === 11).thumbnail_url).toContain('/storage/v1/object/public/images/vid_thumb_11_');
  expect(dbAfterThumb.rpcCalls.some((c) => c.name === 'nk_find_unreferenced_image_paths')).toBe(true);

  // 2) ORDER_ALL| 통합 게시글 #12에 유튜브 URL 저장 시 ORDER_ALL| 접두사 보존 확인
  await page.goto('/video-editor?postId=12');
  await expect(page.locator('#ve-workspace')).toBeVisible();
  await expect(page.locator('#ve-post-picker-label')).toHaveText('통합 한글 1단계');

  await page.locator('#ve-thumb-btn').click();
  await expect(page.locator('#ve-thumb-modal')).toBeVisible();
  await page.locator('#ve-thumb-youtube-url').fill('https://www.youtube.com/watch?v=9bZkp7q19f0');
  await page.locator('#ve-thumb-save-youtube').click();

  await expect.poll(async () => page.evaluate(() => {
    const p = window.__nkReadTestDb().total_posts.find((x) => x.id === 12);
    return p ? p.video_url : '';
  })).toBe('ORDER_ALL|https://www.youtube.com/watch?v=9bZkp7q19f0');
  expect(errors).toEqual([]);
});

test('7. 빈 타임라인 내보내기 차단 & 1초 타임라인 MP4/WebM 내보내기 완주', async ({ context, page }) => {
  test.setTimeout(60000);
  await setupRoutes(context, makeSeedDb());
  const errors = attachErrorCollector(page);

  await page.goto('/video-editor');
  await expect(page.locator('#ve-workspace')).toBeVisible();

  // 1) 인트로·아웃트로 모두 끄고 빈 타임라인 내보내기 차단 확인
  await page.locator('#ve-tab-btn-brand').click();
  await page.locator('#ve-intro-enabled').uncheck();
  await page.locator('#ve-outro-enabled').uncheck();

  await page.locator('#ve-export-btn').click();
  await expect(page.locator('#ve-export-modal')).toBeVisible();
  await expect(page.locator('#ve-export-warnings')).toBeVisible();
  await expect(page.locator('#ve-export-warnings')).toContainText('내보낼');
  await expect(page.locator('#ve-export-start')).toBeDisabled();
  await page.locator('#ve-export-close').click();

  // 2) 인트로 1초만 활성화해 짧은 타임라인(1.0s) 구성 후 720p 내보내기 완주
  await page.locator('#ve-intro-enabled').check();
  await page.locator('#ve-intro-duration').fill('1');
  await page.locator('#ve-intro-duration').dispatchEvent('change');

  await page.locator('#ve-export-btn').click();
  await expect(page.locator('#ve-export-modal')).toBeVisible();
  await page.locator('#ve-export-quality').selectOption('720p');
  await expect(page.locator('#ve-export-start')).toBeEnabled();

  const downloadPromise = page.waitForEvent('download', { timeout: 45000 });
  await page.locator('#ve-export-start').click();
  const download = await downloadPromise;

  const suggested = download.suggestedFilename();
  expect(suggested).toMatch(/\.(mp4|webm)$/i);
  const downloadedPath = await download.path();
  expect(downloadedPath).toBeTruthy();
  const fileSize = fs.statSync(downloadedPath).size;
  expect(fileSize).toBeGreaterThan(0);

  await expect(page.locator('#ve-export-result-box')).toBeVisible();
  await expect(page.locator('#ve-export-result-text')).toContainText('저장 완료');
  expect(errors).toEqual([]);
});

test('8. program#culture 커스텀 WebP 썸네일+video_url ▶ 배지 표시 & admin.html 진입 링크 확인', async ({ context, page }) => {
  await setupRoutes(context, makeSeedDb());
  const errors = attachErrorCollector(page);

  // 1) program#culture 커스텀 WebP 썸네일 + video_url 카드에 .catalog-play(▶) 표시
  await page.goto('/program#culture');
  const videoCard = page.locator('#post-list .catalog-card', { hasText: '원어민 세계축제 하이라이트' });
  const photoOnlyCard = page.locator('#post-list .catalog-card', { hasText: '원어민 사진 전용 체험' });
  await expect(videoCard).toBeVisible();
  await expect(photoOnlyCard).toBeVisible();

  await expect(videoCard.locator('img.card-img')).toHaveAttribute('src', /custom_culture_thumb\.webp$/);
  await expect(videoCard.locator('.catalog-play')).toBeVisible();
  await expect(videoCard.locator('.catalog-play')).toHaveText('▶');
  await expect(photoOnlyCard.locator('.catalog-play')).toHaveCount(0);

  // 2) admin.html 사이드바 '홍보 영상 편집' 메뉴 및 게시글 카드 '영상' 버튼 (ORDER_ITEM 제외)
  await page.goto('/admin');
  await expect(page.locator('#admin-layout')).toBeVisible();
  const sidebarVideoNav = page.locator('.sidebar .nav-item', { hasText: '홍보 영상 편집' });
  await expect(sidebarVideoNav).toBeVisible();
  await expect(sidebarVideoNav).toHaveAttribute('onclick', /video-editor/);

  await page.locator('.sidebar .nav-item', { hasText: '게시글 관리' }).click();
  await expect(page.locator('#tab-posts')).toBeVisible();

  const card11 = page.locator('.post-manage-card[data-id="11"]');
  const card12 = page.locator('.post-manage-card[data-id="12"]');
  const card13 = page.locator('.post-manage-card[data-id="13"]');
  await expect(card11).toBeVisible();
  await expect(card11.locator('.pm-actions a[href="video-editor?postId=11"]')).toHaveText('영상');
  await expect(card12.locator('.pm-actions a[href="video-editor?postId=12"]')).toHaveText('영상');
  await expect(card13.locator('.pm-actions a[href^="video-editor"]')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('9. PC(1440×900) 및 좁은 화면(1024×768) 가로 오버플로 0건 & 콘솔/페이지 에러 0건', async ({ context, page }) => {
  await setupRoutes(context, makeSeedDb());
  const errors = attachErrorCollector(page);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/video-editor?postId=11');
  await expect(page.locator('#ve-workspace')).toBeVisible();

  const overflow1440 = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(overflow1440.scrollWidth).toBeLessThanOrEqual(overflow1440.innerWidth);

  await page.setViewportSize({ width: 1024, height: 768 });
  await page.waitForTimeout(150);
  const overflow1024 = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(overflow1024.scrollWidth).toBeLessThanOrEqual(overflow1024.innerWidth);
  expect(errors).toEqual([]);
});

test('10. .nkvid.json 경량 백업 복원 → 동일 파일명 PNG 재업로드 시 기존 assetId로 자동 재연결', async ({ context, page }) => {
  await setupRoutes(context, makeSeedDb());
  const errors = attachErrorCollector(page);

  await page.goto('/video-editor');
  await expect(page.locator('#ve-workspace')).toBeVisible();

  const backupPayload = {
    format: 'nkvid-json-v1',
    version: 1,
    project: {
      id: 'proj_relink_e2e',
      name: '경량 백업 재연결 테스트',
      settings: { aspect: '16:9', width: 1920, height: 1080, fps: 30, quality: '1080p' },
      brand: {
        templateKey: 'culture',
        showWatermark: false,
        intro: { enabled: false, duration: 2.5, badge: '', title: '', subtitle: '' },
        outro: { enabled: false, duration: 3.0, headline: '', phone: '', cta: '' },
      },
      assets: [
        {
          id: 'ast_relink_orig',
          kind: 'image',
          name: 'relink-photo.png',
          mime: 'image/png',
          size: PORTRAIT_PNG_1.length,
          width: 360,
          height: 640,
          duration: 4.0,
        },
      ],
      clips: [
        {
          id: 'clp_relink_1',
          assetId: 'ast_relink_orig',
          kind: 'image',
          name: 'relink-photo.png',
          trimStart: 0,
          trimEnd: 4.0,
          duration: 4.0,
          speed: 1,
          muted: false,
          volume: 1,
          fitMode: 'cover',
        },
      ],
      subtitles: [],
      masks: [],
      audioTracks: [],
      linkedPost: null,
    },
  };

  // 1) .nkvid.json 경량 백업 불러오기
  await page.locator('#ve-backup-file').setInputFiles([
    {
      name: 'relink-backup.nkvid.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(backupPayload), 'utf-8'),
    },
  ]);

  const assetCard = page.locator('#ve-media-list .ve-list-card[data-asset-id="ast_relink_orig"]');
  await expect(assetCard).toBeVisible();
  await expect(assetCard).toContainText('원본 미연결');

  // 2) 동일 파일명의 PNG를 미디어 업로드로 다시 투입 -> 새 assetId 발급 없이 기존 assetId 자동 재연결
  await page.locator('#ve-media-input').setInputFiles([
    { name: 'relink-photo.png', mimeType: 'image/png', buffer: PORTRAIT_PNG_1 },
  ]);

  await expect(page.locator('#ve-toast-container .ve-toast', { hasText: '기존 미연결 미디어 1건 자동 재연결됨' })).toBeVisible();
  await expect(assetCard).not.toContainText('원본 미연결');

  const relinkedState = await page.evaluate(() => {
    const s = window.__nkVideoEditor.getState();
    return {
      assetIds: s.assets.map((a) => a.id),
      clipAssetIds: s.clips.map((c) => c.assetId),
    };
  });
  expect(relinkedState.assetIds).toEqual(['ast_relink_orig']);
  expect(relinkedState.clipAssetIds).toEqual(['ast_relink_orig']);

  // 3) 프리뷰 캔버스에 검은 화면이 아닌 실제 재연결된 PNG 색상([26, 60, 110])이 렌더링되는지 확인
  await page.evaluate(() => window.__nkVideoEditor.setCurrentTime(0.5));
  await expect.poll(async () => page.evaluate(() => {
    const canvas = document.getElementById('ve-preview-canvas');
    if (!canvas) return null;
    const ctx = canvas.getContext('2d');
    const px = ctx.getImageData(Math.floor(canvas.width / 2), Math.floor(canvas.height / 2), 1, 1).data;
    return [px[0], px[1], px[2]];
  })).toEqual([26, 60, 110]);
  expect(errors).toEqual([]);
});

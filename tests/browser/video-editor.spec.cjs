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

  // 첫 번째 클립을 선택한 뒤 중간(타임라인 4.5초 = 클립 내 2.0초)에서 분할
  await page.locator('#ve-track-clips .ve-tl-clip-image').first().click();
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

test('9. PC(1440×900) · 좁은 화면(1024×768) · 모바일(390×844) 가로 오버플로 0건 & 콘솔/페이지 에러 0건', async ({ context, page }) => {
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

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(150);
  const overflow390 = await page.evaluate(() => {
    const header = document.querySelector('.ve-header');
    const canvas = document.getElementById('ve-preview-canvas');
    const cRect = canvas ? canvas.getBoundingClientRect() : { width: 0, height: 0 };
    return {
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      headerScrollWidth: header ? header.scrollWidth : 0,
      headerClientWidth: header ? header.clientWidth : 0,
      canvasWidth: cRect.width,
      canvasHeight: cRect.height,
    };
  });
  expect(overflow390.scrollWidth).toBeLessThanOrEqual(overflow390.innerWidth);
  expect(overflow390.headerScrollWidth).toBeLessThanOrEqual(overflow390.headerClientWidth);
  expect(overflow390.canvasWidth).toBeGreaterThan(200);
  expect(overflow390.canvasHeight).toBeGreaterThan(100);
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

test('11. 프로 단축키 & 도움말 모달: 한글 IME 안전 단축키(T/B/F/S/I/O/M/1~5/+/-/0/화살표/Ctrl+C·V·D·S/?/Esc)', async ({ context, page }) => {
  await setupRoutes(context, makeSeedDb());
  const errors = attachErrorCollector(page);

  await page.goto('/video-editor');
  await expect(page.locator('#ve-workspace')).toBeVisible();

  // 사진 클립 1개 추가 (인트로 2.5s 이후 2.5~6.5s 구간)
  await page.locator('#ve-media-input').setInputFiles([
    { name: 'shortcut-photo.png', mimeType: 'image/png', buffer: PORTRAIT_PNG_1 },
  ]);
  await expect.poll(async () => page.evaluate(() => window.__nkVideoEditor.getState().clips.length)).toBe(1);

  // 클립 인스펙터 입력창에서 포커스 제거
  await page.evaluate(() => {
    if (document.activeElement && typeof document.activeElement.blur === 'function') {
      document.activeElement.blur();
    }
  });

  // 1) 헤더 버튼 클릭으로 단축키 모달 열기 -> Esc로 닫기
  await page.locator('#ve-shortcuts-btn').click();
  await expect(page.locator('#ve-shortcuts-modal')).toBeVisible();
  await expect(page.locator('#ve-shortcuts-grid .ve-shortcut-group')).toHaveCount(4);
  await page.keyboard.press('Escape');
  await expect(page.locator('#ve-shortcuts-modal')).toBeHidden();

  // 2) '?' 키로 단축키 모달 열기/닫기 토글
  await page.keyboard.press('?');
  await expect(page.locator('#ve-shortcuts-modal')).toBeVisible();
  await page.keyboard.press('?');
  await expect(page.locator('#ve-shortcuts-modal')).toBeHidden();

  // 3) 입력창 포커스 중에는 일반 단축키(T) 무시, Ctrl+S는 저장 허용
  await page.locator('#ve-project-name').focus();
  await page.evaluate(() => {
    document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ㅅ', code: 'KeyT', bubbles: true, cancelable: true }));
  });
  expect(await page.evaluate(() => window.__nkVideoEditor.getState().subtitles.length)).toBe(0);
  await page.evaluate(() => {
    document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ㄴ', code: 'KeyS', ctrlKey: true, bubbles: true, cancelable: true }));
  });
  await expect(page.locator('#ve-toast-container .ve-toast', { hasText: '임시저장' }).first()).toBeVisible();
  await page.evaluate(() => document.activeElement && document.activeElement.blur());

  // 헬퍼: 한글 IME 상태에서 영문 물리 키(code)로 단축키 디스패치
  const pressIme = async (opts) => {
    await page.evaluate((evOpts) => {
      document.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...evOpts }));
    }, opts);
  };

  // 4) 숫자 1~5로 좌측 도구 탭 전환
  const tabPairs = [
    ['Digit2', '2', 'brand'],
    ['Digit3', '3', 'subtitle'],
    ['Digit4', '4', 'mask'],
    ['Digit5', '5', 'audio'],
    ['Digit1', '1', 'media'],
  ];
  for (const [code, key, tab] of tabPairs) {
    await pressIme({ code, key });
    await expect(page.locator(`#ve-tab-btn-${tab}`)).toHaveClass(/active/);
    await expect(page.locator(`#ve-tab-${tab}`)).toBeVisible();
  }

  // 5) 타임라인 줌 (+ / - / 0)
  const initialZoom = await page.locator('#ve-zoom-label').textContent();
  await pressIme({ code: 'Equal', key: '+' });
  await expect(page.locator('#ve-zoom-label')).toHaveText('75px/s');
  await pressIme({ code: 'Minus', key: '-' });
  await expect(page.locator('#ve-zoom-label')).toHaveText(initialZoom);
  await pressIme({ code: 'Digit0', key: '0' });
  const fitZoomText = await page.locator('#ve-zoom-label').textContent();
  expect(fitZoomText).toMatch(/^\d+px\/s$/);

  // 6) ArrowRight (1프레임 = 1/30s) & Shift+ArrowRight (1초) 이동
  await page.evaluate(() => window.__nkVideoEditor.setCurrentTime(3.0));
  await page.keyboard.press('ArrowRight');
  const tAfterFrame = await page.evaluate(() => window.__nkVideoEditor.getCurrentTime());
  expect(tAfterFrame).toBeCloseTo(3.0 + 1 / 30, 3);
  await page.keyboard.press('Shift+ArrowRight');
  const tAfterSec = await page.evaluate(() => window.__nkVideoEditor.getCurrentTime());
  expect(tAfterSec).toBeCloseTo(tAfterFrame + 1.0, 3);

  // 7) T(한글 'ㅅ'): 현재 위치(3.0s)에 자막 추가 -> S(한글 'ㄴ')로 자막 스마트 분할
  await page.evaluate(() => window.__nkVideoEditor.setCurrentTime(3.0));
  await pressIme({ code: 'KeyT', key: 'ㅅ' });
  await expect.poll(async () => page.evaluate(() => window.__nkVideoEditor.getState().subtitles.length)).toBe(1);
  // 자막 범위(3.0 ~ 6.0) 중간인 4.5s로 이동 후 S -> 선택 자막 분할 (클립은 그대로 1개)
  await page.evaluate(() => window.__nkVideoEditor.setCurrentTime(4.5));
  await pressIme({ code: 'KeyS', key: 'ㄴ' });
  const afterSubSplit = await page.evaluate(() => {
    const s = window.__nkVideoEditor.getState();
    return { subs: s.subtitles.map((x) => ({ start: x.start, end: x.end })), clips: s.clips.length };
  });
  expect(afterSubSplit.subs.length).toBe(2);
  expect(afterSubSplit.subs[0]).toEqual({ start: 3, end: 4.5 });
  expect(afterSubSplit.subs[1]).toEqual({ start: 4.5, end: 6 });
  expect(afterSubSplit.clips).toBe(1);

  // 8) I(한글 'ㅑ') / O(한글 'ㅐ'): 선택된 오른쪽 자막(4.5~6.0) 시작/끝 트림
  await page.evaluate(() => window.__nkVideoEditor.setCurrentTime(4.8));
  await pressIme({ code: 'KeyI', key: 'ㅑ' });
  await page.evaluate(() => window.__nkVideoEditor.setCurrentTime(5.6));
  await pressIme({ code: 'KeyO', key: 'ㅐ' });
  const afterTrim = await page.evaluate(() => {
    const sel = window.__nkVideoEditor.getSelection();
    return window.__nkVideoEditor.getState().subtitles.find((x) => x.id === sel.id);
  });
  expect(afterTrim.start).toBeCloseTo(4.8, 2);
  expect(afterTrim.end).toBeCloseTo(5.6, 2);

  // 9) Ctrl+C / Ctrl+V / Ctrl+D: 자막 복사·붙여넣기·복제
  await pressIme({ code: 'KeyC', key: 'ㅊ', ctrlKey: true });
  await page.evaluate(() => window.__nkVideoEditor.setCurrentTime(1.0));
  await pressIme({ code: 'KeyV', key: 'ㅍ', ctrlKey: true });
  await expect.poll(async () => page.evaluate(() => window.__nkVideoEditor.getState().subtitles.length)).toBe(3);
  const pastedSub = await page.evaluate(() => {
    const sel = window.__nkVideoEditor.getSelection();
    return window.__nkVideoEditor.getState().subtitles.find((x) => x.id === sel.id);
  });
  expect(pastedSub.start).toBeCloseTo(1.0, 2);

  await pressIme({ code: 'KeyD', key: 'ㅇ', ctrlKey: true });
  await expect.poll(async () => page.evaluate(() => window.__nkVideoEditor.getState().subtitles.length)).toBe(4);

  // 10) B(한글 'ㅠ'): 활성 클립에 초상권 모자이크 추가 -> F(한글 'ㄹ'): 다른 시점에 키프레임 기록
  await page.evaluate(() => window.__nkVideoEditor.setCurrentTime(3.2));
  await pressIme({ code: 'KeyB', key: 'ㅠ' });
  await expect.poll(async () => page.evaluate(() => window.__nkVideoEditor.getState().masks.length)).toBe(1);
  await page.evaluate(() => window.__nkVideoEditor.setCurrentTime(4.2));
  await pressIme({ code: 'KeyF', key: 'ㄹ' });
  const kfCount = await page.evaluate(() => window.__nkVideoEditor.getState().masks[0].keyframes.length);
  expect(kfCount).toBe(2);

  // 11) 클립 선택 상태에서 S(한글 'ㄴ') -> 클립 스마트 분할
  await page.locator('#ve-track-clips .ve-tl-clip-image').first().click();
  await page.evaluate(() => window.__nkVideoEditor.setCurrentTime(4.5));
  await pressIme({ code: 'KeyS', key: 'ㄴ' });
  await expect.poll(async () => page.evaluate(() => window.__nkVideoEditor.getState().clips.length)).toBe(2);

  // 12) M(한글 'ㅡ'): 오디오 트랙 추가 후 음소거 토글
  await pressIme({ code: 'Digit5', key: '5' });
  await page.locator('#ve-bgm-presets [data-add-bgm]').first().click();
  await expect.poll(async () => page.evaluate(() => window.__nkVideoEditor.getState().audioTracks.length)).toBe(1);
  expect(await page.evaluate(() => window.__nkVideoEditor.getState().audioTracks[0].muted)).toBe(false);
  await pressIme({ code: 'KeyM', key: 'ㅡ' });
  expect(await page.evaluate(() => window.__nkVideoEditor.getState().audioTracks[0].muted)).toBe(true);
  await pressIme({ code: 'KeyM', key: 'ㅡ' });
  expect(await page.evaluate(() => window.__nkVideoEditor.getState().audioTracks[0].muted)).toBe(false);

  expect(errors).toEqual([]);
});

test('12. 업그레이드 자막: 프리셋 · **강조** · 전체 적용 · 대본 일괄 입력 · SRT 왕복 · 타임라인 드래그/리사이즈 1스텝 Undo', async ({ context, page }) => {
  await setupRoutes(context, makeSeedDb());
  const errors = attachErrorCollector(page);

  await page.goto('/video-editor');
  await expect(page.locator('#ve-workspace')).toBeVisible();

  // 사진 클립 추가 (타임라인 길이 확보)
  await page.locator('#ve-media-input').setInputFiles([
    { name: 'sub-bg.png', mimeType: 'image/png', buffer: PORTRAIT_PNG_1 },
  ]);
  await expect.poll(async () => page.evaluate(() => window.__nkVideoEditor.getState().clips.length)).toBe(1);

  // 자막 탭으로 이동 -> 대본 일괄 입력 모달로 다중 자막 생성
  await page.locator('#ve-tab-btn-subtitle').click();
  await page.locator('#ve-sub-batch-btn').click();
  await expect(page.locator('#ve-script-modal')).toBeVisible();

  await page.locator('#ve-script-text').fill('안녕하세요! **뉴키즈**입니다.\n\n아이들과 함께하는 즐거운 체험!\n지금 바로 확인해 보세요.');
  await expect(page.locator('#ve-script-line-count')).toContainText('3줄');
  await page.locator('#ve-script-dur').fill('2');
  await page.locator('#ve-script-gap').fill('0.2');
  await page.locator('#ve-script-start-mode').selectOption('zero');
  await page.locator('#ve-script-preset').selectOption('clean-bar');
  await page.locator('#ve-script-apply').click();

  await expect(page.locator('#ve-script-modal')).toBeHidden();
  await expect(page.locator('#ve-subtitle-count')).toHaveText('3');

  const afterBatch = await page.evaluate(() => window.__nkVideoEditor.getState().subtitles);
  expect(afterBatch.map((s) => s.text)).toEqual([
    '안녕하세요! **뉴키즈**입니다.',
    '아이들과 함께하는 즐거운 체험!',
    '지금 바로 확인해 보세요.',
  ]);
  expect(afterBatch[0].start).toBeCloseTo(0, 2);
  expect(afterBatch[0].end).toBeCloseTo(2.0, 2);
  expect(afterBatch[1].start).toBeCloseTo(2.2, 2);
  expect(afterBatch[1].end).toBeCloseTo(4.2, 2);

  // 첫 번째 자막에 'youtube' 프리셋 적용 + 세부 스타일 변경
  await page.locator('[data-sub-preset="youtube"]').click();
  await expect(page.locator('[data-sub-preset="youtube"]')).toHaveClass(/active/);

  await page.locator('#ve-insp-sub-text').fill('**원어민 마술쇼** 하이라이트!');
  await page.locator('#ve-insp-sub-text').dispatchEvent('change');
  await page.locator('#ve-insp-sub-align').selectOption('left');
  await page.locator('#ve-insp-sub-shadow').uncheck();
  // youtube 프리셋은 기본 투명 배경이므로 배경 투명을 해제한 뒤 불투명도 조절 검증
  await expect(page.locator('#ve-insp-sub-bg-none')).toBeChecked();
  await page.locator('#ve-insp-sub-bg-none').uncheck();
  await expect(page.locator('#ve-insp-sub-bg-opacity')).toBeEnabled();
  await page.locator('#ve-insp-sub-bg-opacity').fill('70');
  await page.locator('#ve-insp-sub-bg-opacity').dispatchEvent('change');
  await page.locator('#ve-insp-sub-anim').selectOption('typewriter');
  await page.locator('#ve-insp-sub-out-anim').selectOption('fade');

  const styledFirst = await page.evaluate(() => window.__nkVideoEditor.getState().subtitles[0]);
  expect(styledFirst.presetKey).toBe('youtube');
  expect(styledFirst.text).toBe('**원어민 마술쇼** 하이라이트!');
  expect(styledFirst.align).toBe('left');
  expect(styledFirst.shadowEnabled).toBe(false);
  expect(styledFirst.bgOpacity).toBeCloseTo(0.7, 2);
  expect(styledFirst.animation).toBe('typewriter');
  expect(styledFirst.outAnimation).toBe('fade');

  // '모든 자막에 스타일 적용' 클릭 -> 나머지 자막도 스타일 동기화(텍스트·시간 보존)
  await page.locator('#ve-insp-sub-apply-all').click();
  const afterApplyAll = await page.evaluate(() => window.__nkVideoEditor.getState().subtitles);
  expect(afterApplyAll[1].presetKey).toBe('youtube');
  expect(afterApplyAll[1].align).toBe('left');
  expect(afterApplyAll[1].shadowEnabled).toBe(false);
  expect(afterApplyAll[1].animation).toBe('typewriter');
  expect(afterApplyAll[1].outAnimation).toBe('fade');
  expect(afterApplyAll[1].text).toBe('아이들과 함께하는 즐거운 체험!');
  expect(afterApplyAll[2].animation).toBe('typewriter');

  // SRT 내보내기 -> 다운로드된 SRT 텍스트 검증 -> SRT 재가져오기 왕복 확인
  const srtDownloadPromise = page.waitForEvent('download');
  await page.locator('#ve-sub-export-btn').click();
  const srtDownload = await srtDownloadPromise;
  expect(srtDownload.suggestedFilename()).toMatch(/\.srt$/i);
  const srtPath = await srtDownload.path();
  const srtContent = fs.readFileSync(srtPath, 'utf-8');
  expect(srtContent).toContain('00:00:00,000 --> 00:00:02,000');
  expect(srtContent).toContain('**원어민 마술쇼** 하이라이트!');

  await page.locator('#ve-sub-import-file').setInputFiles([
    { name: 'roundtrip.srt', mimeType: 'text/plain', buffer: Buffer.from(srtContent, 'utf-8') },
  ]);
  await expect(page.locator('#ve-subtitle-count')).toHaveText('6');

  // 중복 가져온 3개를 Undo로 정리해 자막 블록 겹침 없이 타임라인 드래그/리사이즈 검증
  await page.locator('#ve-undo').click();
  await expect(page.locator('#ve-subtitle-count')).toHaveText('3');

  // 타임라인 첫 번째 자막 드래그 이동(오른쪽 60px = +1.0s) -> 1스텝 Undo 복원
  const firstSubBlock = page.locator('#ve-track-subtitles .ve-tl-subtitle').first();
  const beforeMove = await page.evaluate(() => {
    const s = window.__nkVideoEditor.getState().subtitles[0];
    return { id: s.id, start: s.start, end: s.end };
  });
  const box = await firstSubBlock.boundingBox();
  expect(box).toBeTruthy();

  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2, { steps: 6 });
  await page.mouse.up();

  const afterMove = await page.evaluate((id) => {
    const s = window.__nkVideoEditor.getState().subtitles.find((x) => x.id === id);
    return { start: s.start, end: s.end };
  }, beforeMove.id);
  expect(afterMove.start).toBeGreaterThan(beforeMove.start + 0.5);
  expect(afterMove.end - afterMove.start).toBeCloseTo(beforeMove.end - beforeMove.start, 1);

  // Undo 1회로 정확히 이동 전 상태로 복귀
  await page.locator('#ve-undo').click();
  const afterUndoMove = await page.evaluate((id) => {
    const s = window.__nkVideoEditor.getState().subtitles.find((x) => x.id === id);
    return { start: s.start, end: s.end };
  }, beforeMove.id);
  expect(afterUndoMove.start).toBeCloseTo(beforeMove.start, 2);
  expect(afterUndoMove.end).toBeCloseTo(beforeMove.end, 2);

  // 타임라인 오른쪽 핸들 리사이즈(+60px = end +1.0s) -> 1스텝 Undo 복원
  const rightHandle = page.locator(`#ve-track-subtitles .ve-tl-subtitle[data-tl-id="${beforeMove.id}"] .ve-tl-handle-right`);
  const hBox = await rightHandle.boundingBox();
  expect(hBox).toBeTruthy();

  await page.mouse.move(hBox.x + hBox.width / 2, hBox.y + hBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(hBox.x + hBox.width / 2 + 60, hBox.y + hBox.height / 2, { steps: 6 });
  await page.mouse.up();

  const afterResize = await page.evaluate((id) => {
    const s = window.__nkVideoEditor.getState().subtitles.find((x) => x.id === id);
    return { start: s.start, end: s.end };
  }, beforeMove.id);
  expect(afterResize.start).toBeCloseTo(beforeMove.start, 2);
  expect(afterResize.end).toBeGreaterThan(beforeMove.end + 0.5);

  await page.locator('#ve-undo').click();
  const afterUndoResize = await page.evaluate((id) => {
    const s = window.__nkVideoEditor.getState().subtitles.find((x) => x.id === id);
    return { start: s.start, end: s.end };
  }, beforeMove.id);
  expect(afterUndoResize.end).toBeCloseTo(beforeMove.end, 2);
  expect(errors).toEqual([]);
});

test('13. 초상권 얼굴 자동 찾기 & 자동 따라가기 추적 (사진 안내 · 영상 앞으로/양방향 추적 · 1스텝 Undo)', async ({ context, page }) => {
  test.setTimeout(60000);
  await setupRoutes(context, makeSeedDb());
  const errors = attachErrorCollector(page);

  // 브라우저 내장 FaceDetector 모킹 (2명의 얼굴 후보 반환)
  await page.addInitScript(() => {
    window.FaceDetector = class MockFaceDetector {
      async detect(source) {
        const w = (source && (source.videoWidth || source.naturalWidth || source.width)) || 360;
        const h = (source && (source.videoHeight || source.naturalHeight || source.height)) || 640;
        return [
          { boundingBox: { x: w * 0.16, y: h * 0.2, width: w * 0.22, height: h * 0.2 } },
          { boundingBox: { x: w * 0.6, y: h * 0.3, width: w * 0.2, height: h * 0.18 } },
        ];
      }
    };
  });

  await page.goto('/video-editor');
  await expect(page.locator('#ve-workspace')).toBeVisible();

  // 1) 사진 클립 추가 -> 얼굴 자동 찾기 -> 캔버스 후보 클릭 & '전체 추가' -> 사진 클립 추적 안내 확인
  await page.locator('#ve-media-input').setInputFiles([
    { name: 'face-photo.png', mimeType: 'image/png', buffer: PORTRAIT_PNG_1 },
  ]);
  await expect.poll(async () => page.evaluate(() => window.__nkVideoEditor.getState().clips.length)).toBe(1);

  await page.evaluate(() => window.__nkVideoEditor.setCurrentTime(3.2));
  await page.locator('#ve-tab-btn-mask').click();
  await page.locator('#ve-detect-faces-btn').click();

  await expect(page.locator('#ve-face-detect-bar')).toBeVisible();
  await expect(page.locator('#ve-face-detect-meta')).toContainText('얼굴 2명 감지됨');

  // 캔버스 위 첫 번째 얼굴 후보(#1)를 클릭해 마스크 1개 추가 후, 나머지는 '전체 추가'로 추가
  const canvasBox = await page.locator('#ve-preview-canvas').boundingBox();
  expect(canvasBox).toBeTruthy();
  const face1ClientPt = await page.evaluate(() => {
    const canvas = document.getElementById('ve-preview-canvas');
    const cRect = canvas.getBoundingClientRect();
    const s = window.__nkVideoEditor.getState();
    const drawRect = window.NKVideoState.computeMediaDrawRect(360, 640, canvas.width, canvas.height, s.clips[0].fitMode || 'blur-bg');
    const expanded = window.NKVideoTracker.expandFaceRect({ x: 0.16, y: 0.2, w: 0.22, h: 0.2 });
    const proj = window.NKVideoState.projectMaskToCanvas(expanded, drawRect, 360, 640);
    return {
      x: cRect.left + ((proj.x + proj.w / 2) / canvas.width) * cRect.width,
      y: cRect.top + ((proj.y + proj.h / 2) / canvas.height) * cRect.height,
    };
  });
  await page.mouse.click(face1ClientPt.x, face1ClientPt.y);
  await expect(page.locator('#ve-mask-count')).toHaveText('1');
  await expect(page.locator('#ve-face-detect-meta')).toContainText('얼굴 1명 감지됨');

  // 남은 후보를 '전체 추가' 버튼으로 일괄 생성
  await page.locator('#ve-face-add-all').click();
  await expect(page.locator('#ve-face-detect-bar')).toBeHidden();
  await expect(page.locator('#ve-mask-count')).toHaveText('2');

  // 사진 클립에서는 자동 추적 섹션에 정지 이미지 안내 표시
  await expect(page.locator('#ve-mask-track-section')).toBeVisible();
  await expect(page.locator('#ve-mask-track-section')).toContainText('사진 클립은 정지 이미지이므로 자동 추적이 필요하지 않습니다.');
  await expect(page.locator('#ve-mask-track-fwd')).toHaveCount(0);

  // 2) 움직이는 대상이 담긴 합성 WebM 영상 생성·추가 -> 영상 클립 마스크 자동 추적(앞으로 + 양방향) 검증
  const videoSize = await page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 240;
    c.height = 135;
    const ctx = c.getContext('2d');
    const stream = c.captureStream(15);
    const rec = new MediaRecorder(stream, { mimeType: 'video/webm' });
    const chunks = [];
    rec.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunks.push(e.data); };
    const done = new Promise((resolve) => { rec.onstop = resolve; });
    rec.start();
    for (let i = 0; i < 12; i += 1) {
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(0, 0, c.width, c.height);
      const bx = 36 + i * 8;
      const by = 42 + i * 2;
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(bx, by, 44, 44);
      ctx.fillStyle = '#172451';
      ctx.fillRect(bx + 10, by + 12, 8, 8);
      ctx.fillRect(bx + 26, by + 12, 8, 8);
      await new Promise((r) => setTimeout(r, 65));
    }
    rec.stop();
    await done;
    stream.getTracks().forEach((t) => t.stop());

    const blob = new Blob(chunks, { type: 'video/webm' });
    const file = new File([blob], 'moving-target.webm', { type: 'video/webm' });
    const dt = new DataTransfer();
    dt.items.add(file);
    const input = document.getElementById('ve-media-input');
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return blob.size;
  });
  expect(videoSize).toBeGreaterThan(0);

  // 미디어 탭으로 돌아가 보관함에서 두 번째 미디어(영상)를 타임라인에 추가
  await page.locator('#ve-tab-btn-media').click();
  await expect(page.locator('#ve-media-count')).toHaveText('2');
  await page.locator('#ve-media-list .ve-list-card').nth(1).locator('[data-add-asset]').click();
  await expect.poll(async () => page.evaluate(() => window.__nkVideoEditor.getState().clips.length)).toBe(2);

  // 영상 클립 구간(인트로 2.5 + 사진 4.0 = 6.5s 시작)으로 이동 후 마스크 추가
  const videoSegStart = await page.evaluate(() => {
    const s = window.__nkVideoEditor.getState();
    const tl = window.NKVideoState.computeTimeline(s);
    const seg = tl.segments.find((x) => x.kind === 'clip' && x.clipId === s.clips[1].id);
    return seg ? seg.start : 6.5;
  });
  await page.evaluate((t) => window.__nkVideoEditor.setCurrentTime(t + 0.1), videoSegStart);
  await page.locator('#ve-tab-btn-mask').click();
  await page.locator('#ve-add-mask-btn').click();
  await expect(page.locator('#ve-mask-count')).toHaveText('3');

  // 영상 클립 마스크 인스펙터에 자동 추적 버튼 및 개선된 AI 얼굴 보조 옵션(감도·여백·ROI·엔진 배지) 노출 확인
  await expect(page.locator('#ve-mask-track-fwd')).toBeVisible();
  await expect(page.locator('#ve-mask-track-both')).toBeVisible();
  await expect(page.locator('#ve-mask-track-back')).toBeVisible();
  await expect(page.locator('#ve-face-tiled-scan')).toBeVisible();
  await expect(page.locator('#ve-mask-track-sensitivity')).toBeVisible();
  await expect(page.locator('#ve-mask-track-padding')).toBeVisible();
  await expect(page.locator('#ve-mask-track-face-only')).toBeChecked();
  await expect(page.locator('#ve-mask-track-roi')).toBeChecked();
  await expect(page.locator('#ve-track-ai-badge')).toContainText('AI');

  // AI 감도 '민감', 가림 여백 '넉넉(0.3)' 설정 후 빠름 프리셋으로 '앞으로 ▶' 추적 실행
  await page.locator('#ve-mask-track-sensitivity').selectOption('sensitive');
  await page.locator('#ve-mask-track-padding').selectOption('0.3');
  await page.locator('#ve-mask-track-preset').selectOption('fast');
  await page.locator('#ve-mask-track-fwd').click();

  await expect(page.locator('#ve-toast-container .ve-toast', { hasText: '자동 추적 완료' }).first()).toBeVisible({ timeout: 25000 });
  const afterFwdTrack = await page.evaluate(() => {
    const sel = window.__nkVideoEditor.getSelection();
    const m = window.__nkVideoEditor.getState().masks.find((x) => x.id === sel.id);
    return { kfCount: m.keyframes.length, keyframes: m.keyframes };
  });
  expect(afterFwdTrack.kfCount).toBeGreaterThanOrEqual(2);

  // 1스텝 Undo로 추적 이전 상태(키프레임 1개)로 복원 확인
  await page.locator('#ve-undo').click();
  const afterUndoTrack = await page.evaluate(() => {
    const sel = window.__nkVideoEditor.getSelection();
    const m = window.__nkVideoEditor.getState().masks.find((x) => x.id === sel.id);
    return m ? m.keyframes.length : 0;
  });
  expect(afterUndoTrack).toBe(1);

  // 중간 지점으로 이동 후 '↔ 양방향' 추적 실행
  await page.evaluate((t) => window.__nkVideoEditor.setCurrentTime(t + 0.4), videoSegStart);
  await page.locator('#ve-mask-track-preset').selectOption('fast');
  await page.locator('#ve-mask-track-both').click();
  await expect.poll(async () => page.evaluate(() => {
    const sel = window.__nkVideoEditor.getSelection();
    const m = window.__nkVideoEditor.getState().masks.find((x) => x.id === sel.id);
    return m ? m.keyframes.length : 0;
  }), { timeout: 25000 }).toBeGreaterThanOrEqual(2);
  expect(errors).toEqual([]);
});

test('14. 타임라인 전 트랙 직접 리사이즈·드래그(인트로·아웃트로·사진·영상·가림·오디오), 툴팁, 1스텝 Undo, 패널 높이 & 5~240px/s 줌', async ({ context, page }) => {
  test.setTimeout(60000);
  await setupRoutes(context, makeSeedDb());
  const errors = attachErrorCollector(page);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/video-editor');
  await expect(page.locator('#ve-workspace')).toBeVisible();

  // 드래그 유틸 (드래그 중 플로팅 툴팁 가시성 여부도 함께 반환)
  const dragLocatorBy = async (locator, dx, dy = 0) => {
    await locator.scrollIntoViewIfNeeded();
    const box = await locator.boundingBox();
    expect(box).toBeTruthy();
    const sx = box.x + box.width / 2;
    const sy = box.y + box.height / 2;
    await page.mouse.move(sx, sy);
    await page.mouse.down();
    await page.mouse.move(sx + dx, sy + dy, { steps: 6 });
    const tooltipVisible = await page.locator('#ve-tl-drag-tooltip').isVisible();
    const tooltipText = tooltipVisible ? await page.locator('#ve-tl-drag-tooltip').textContent() : '';
    await page.mouse.up();
    return { tooltipVisible, tooltipText };
  };

  // 사진 1장 + 합성 영상 1개 업로드 후 타임라인에 추가
  await page.locator('#ve-media-input').setInputFiles([
    { name: 'tl-photo.png', mimeType: 'image/png', buffer: PORTRAIT_PNG_1 },
  ]);
  await expect.poll(async () => page.evaluate(() => window.__nkVideoEditor.getState().clips.length)).toBe(1);

  await page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 160;
    c.height = 90;
    const ctx = c.getContext('2d');
    const stream = c.captureStream(10);
    const rec = new MediaRecorder(stream, { mimeType: 'video/webm' });
    const chunks = [];
    rec.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunks.push(e.data); };
    const done = new Promise((r) => { rec.onstop = r; });
    rec.start();
    ctx.fillStyle = '#1a3c6e';
    ctx.fillRect(0, 0, 160, 90);
    await new Promise((r) => setTimeout(r, 900));
    rec.stop();
    await done;
    stream.getTracks().forEach((t) => t.stop());
    const file = new File([new Blob(chunks, { type: 'video/webm' })], 'tl-video.webm', { type: 'video/webm' });
    const dt = new DataTransfer();
    dt.items.add(file);
    const input = document.getElementById('ve-media-input');
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await expect(page.locator('#ve-media-count')).toHaveText('2');
  await page.locator('#ve-media-list .ve-list-card').nth(1).locator('[data-add-asset]').click();
  await expect.poll(async () => page.evaluate(() => window.__nkVideoEditor.getState().clips.length)).toBe(2);

  // 1) 인트로 우측 핸들 드래그 (+60px = +1.0s) -> 툴팁 표시 & 1스텝 Undo
  const introDrag = await dragLocatorBy(page.locator('#ve-track-clips .ve-tl-intro .ve-tl-handle-right'), 60);
  expect(introDrag.tooltipVisible).toBe(true);
  expect(introDrag.tooltipText).toContain('인트로');
  expect(await page.evaluate(() => window.__nkVideoEditor.getState().brand.intro.duration)).toBeCloseTo(3.5, 1);
  await page.locator('#ve-undo').click();
  expect(await page.evaluate(() => window.__nkVideoEditor.getState().brand.intro.duration)).toBeCloseTo(2.5, 1);

  // 2) 아웃트로 좌측 핸들 드래그 (-60px = +1.0s) -> 1스텝 Undo
  const outroDrag = await dragLocatorBy(page.locator('#ve-track-clips .ve-tl-outro .ve-tl-handle-left'), -60);
  expect(outroDrag.tooltipVisible).toBe(true);
  expect(outroDrag.tooltipText).toContain('아웃트로');
  expect(await page.evaluate(() => window.__nkVideoEditor.getState().brand.outro.duration)).toBeCloseTo(4.0, 1);
  await page.locator('#ve-undo').click();
  expect(await page.evaluate(() => window.__nkVideoEditor.getState().brand.outro.duration)).toBeCloseTo(3.0, 1);

  // 3) 사진 클립 우측 핸들 드래그 (+90px = +1.5s) -> 드래그 중 후속 블록 실시간 밀림(겹침 0) & 1스텝 Undo
  const imgHandle = page.locator('#ve-track-clips .ve-tl-clip-image .ve-tl-handle-right').first();
  await imgHandle.scrollIntoViewIfNeeded();
  const imgHBox = await imgHandle.boundingBox();
  expect(imgHBox).toBeTruthy();
  const outroLeftBeforeDrag = await page.locator('#ve-track-clips .ve-tl-outro').evaluate((el) => parseFloat(el.style.left) || 0);
  await page.mouse.move(imgHBox.x + imgHBox.width / 2, imgHBox.y + imgHBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(imgHBox.x + imgHBox.width / 2 + 90, imgHBox.y + imgHBox.height / 2, { steps: 6 });
  const liveDragCheck = await page.evaluate(() => {
    const imgEl = document.querySelector('#ve-track-clips .ve-tl-clip-image');
    const vidEl = document.querySelector('#ve-track-clips .ve-tl-clip-video');
    const outroEl = document.querySelector('#ve-track-clips .ve-tl-outro');
    const tipEl = document.getElementById('ve-tl-drag-tooltip');
    return {
      tooltipVisible: Boolean(tipEl && !tipEl.hidden),
      tooltipText: tipEl ? tipEl.textContent : '',
      imgRight: (parseFloat(imgEl.style.left) || 0) + (parseFloat(imgEl.style.width) || 0),
      vidLeft: parseFloat(vidEl.style.left) || 0,
      outroLeft: parseFloat(outroEl.style.left) || 0,
    };
  });
  await page.mouse.up();
  expect(liveDragCheck.tooltipVisible).toBe(true);
  expect(liveDragCheck.tooltipText).toContain('사진 길이');
  expect(liveDragCheck.vidLeft).toBeGreaterThanOrEqual(liveDragCheck.imgRight - 1);
  expect(liveDragCheck.outroLeft).toBeGreaterThan(outroLeftBeforeDrag + 60);
  expect(await page.evaluate(() => window.__nkVideoEditor.getState().clips[0].duration)).toBeCloseTo(5.5, 1);
  await page.locator('#ve-undo').click();
  expect(await page.evaluate(() => window.__nkVideoEditor.getState().clips[0].duration)).toBeCloseTo(4.0, 1);

  // 4) 영상 클립 좌측·우측 핸들 트림 (배속 1.0x -> 좌측 trimStart 증가, 우측 trimEnd 감소, 각 1스텝 Undo)
  const vidBefore = await page.evaluate(() => {
    const c = window.__nkVideoEditor.getState().clips[1];
    return { trimStart: c.trimStart, trimEnd: c.trimEnd, duration: c.duration };
  });
  const vidLeftDrag = await dragLocatorBy(page.locator('#ve-track-clips .ve-tl-clip-video .ve-tl-handle-left').first(), 30);
  expect(vidLeftDrag.tooltipVisible).toBe(true);
  const vidAfterLeft = await page.evaluate(() => {
    const c = window.__nkVideoEditor.getState().clips[1];
    return { trimStart: c.trimStart, trimEnd: c.trimEnd, duration: c.duration };
  });
  expect(vidAfterLeft.trimStart).toBeGreaterThan(vidBefore.trimStart + 0.2);
  expect(vidAfterLeft.duration).toBeCloseTo(vidAfterLeft.trimEnd - vidAfterLeft.trimStart, 2);
  await page.locator('#ve-undo').click();
  expect(await page.evaluate(() => window.__nkVideoEditor.getState().clips[1].trimStart)).toBeCloseTo(vidBefore.trimStart, 2);

  const vidRightDrag = await dragLocatorBy(page.locator('#ve-track-clips .ve-tl-clip-video .ve-tl-handle-right').first(), -30);
  expect(vidRightDrag.tooltipVisible).toBe(true);
  const vidAfterRight = await page.evaluate(() => {
    const c = window.__nkVideoEditor.getState().clips[1];
    return { trimStart: c.trimStart, trimEnd: c.trimEnd, duration: c.duration };
  });
  expect(vidAfterRight.trimEnd).toBeLessThan(vidBefore.trimEnd - 0.2);
  expect(vidAfterRight.duration).toBeCloseTo(vidAfterRight.trimEnd - vidAfterRight.trimStart, 2);
  await page.locator('#ve-undo').click();
  expect(await page.evaluate(() => window.__nkVideoEditor.getState().clips[1].trimEnd)).toBeCloseTo(vidBefore.trimEnd, 2);

  // 5) 초상권 가림(마스크) 우측 리사이즈 + 본체 평행 이동 + 1스텝 Undo
  await page.evaluate(() => window.__nkVideoEditor.setCurrentTime(3.0));
  await page.locator('#ve-tab-btn-mask').click();
  await page.locator('#ve-add-mask-btn').click();
  await expect(page.locator('#ve-mask-count')).toHaveText('1');

  await dragLocatorBy(page.locator('#ve-track-masks .ve-tl-mask .ve-tl-handle-right').first(), -60);
  const maskAfterResize = await page.evaluate(() => {
    const m = window.__nkVideoEditor.getState().masks[0];
    return { localStart: m.localStart, localEnd: m.localEnd };
  });
  expect(maskAfterResize.localEnd).toBeCloseTo(3.0, 1);

  await dragLocatorBy(page.locator('#ve-track-masks .ve-tl-mask').first(), 30);
  const maskAfterMove = await page.evaluate(() => {
    const m = window.__nkVideoEditor.getState().masks[0];
    return { localStart: m.localStart, localEnd: m.localEnd };
  });
  expect(maskAfterMove.localStart).toBeCloseTo(0.5, 1);
  expect(maskAfterMove.localEnd).toBeCloseTo(3.5, 1);

  await page.locator('#ve-undo').click();
  expect(await page.evaluate(() => window.__nkVideoEditor.getState().masks[0].localStart)).toBeCloseTo(0, 1);

  // 6) 오디오 트랙 우측 리사이즈(loop: true -> false 자동 전환 + 길이 축소) & 본체 이동 + 1스텝 Undo
  await page.locator('#ve-tab-btn-audio').click();
  await page.locator('#ve-bgm-presets [data-add-bgm]').first().click();
  await expect(page.locator('#ve-audio-count')).toHaveText('1');
  expect(await page.evaluate(() => window.__nkVideoEditor.getState().audioTracks[0].loop)).toBe(true);

  await dragLocatorBy(page.locator('#ve-track-audio .ve-tl-audio .ve-tl-handle-right').first(), -120);
  const audAfterResize = await page.evaluate(() => {
    const t = window.__nkVideoEditor.getState().audioTracks[0];
    return { loop: t.loop, duration: t.duration, start: t.start };
  });
  expect(audAfterResize.loop).toBe(false);
  expect(audAfterResize.duration).toBeGreaterThanOrEqual(0.3);

  await dragLocatorBy(page.locator('#ve-track-audio .ve-tl-audio').first(), 60);
  expect(await page.evaluate(() => window.__nkVideoEditor.getState().audioTracks[0].start)).toBeCloseTo(1.0, 1);
  await page.locator('#ve-undo').click();
  expect(await page.evaluate(() => window.__nkVideoEditor.getState().audioTracks[0].start)).toBeCloseTo(0, 1);

  // 7) 타임라인 패널 상단 경계 높이 리사이저 (180px ~ 460px)
  const hBefore = await page.locator('#ve-timeline').evaluate((el) => el.getBoundingClientRect().height);
  const resizerBox = await page.locator('#ve-timeline-resizer').boundingBox();
  expect(resizerBox).toBeTruthy();
  await page.mouse.move(resizerBox.x + resizerBox.width / 2, resizerBox.y + resizerBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(resizerBox.x + resizerBox.width / 2, resizerBox.y - 90, { steps: 5 });
  await page.mouse.up();
  const hAfterUp = await page.locator('#ve-timeline').evaluate((el) => el.getBoundingClientRect().height);
  expect(hAfterUp).toBeGreaterThan(hBefore + 50);
  expect(hAfterUp).toBeLessThanOrEqual(460);

  // 아래로 크게 내려도 최소 180px 클램핑 확인
  const resizerBox2 = await page.locator('#ve-timeline-resizer').boundingBox();
  await page.mouse.move(resizerBox2.x + resizerBox2.width / 2, resizerBox2.y + resizerBox2.height / 2);
  await page.mouse.down();
  await page.mouse.move(resizerBox2.x + resizerBox2.width / 2, resizerBox2.y + 320, { steps: 5 });
  await page.mouse.up();
  const hAfterDown = await page.locator('#ve-timeline').evaluate((el) => el.getBoundingClientRect().height);
  expect(hAfterDown).toBeGreaterThanOrEqual(180);

  // 8) 확장 줌 범위 (5 ~ 240px/s) 검증
  await expect(page.locator('#ve-timeline-zoom')).toHaveAttribute('min', '5');
  await expect(page.locator('#ve-timeline-zoom')).toHaveAttribute('max', '240');
  await page.locator('#ve-timeline-zoom').fill('5');
  await page.locator('#ve-timeline-zoom').dispatchEvent('input');
  await expect(page.locator('#ve-zoom-label')).toHaveText('5px/s');

  await page.locator('#ve-timeline-zoom').fill('240');
  await page.locator('#ve-timeline-zoom').dispatchEvent('input');
  await expect(page.locator('#ve-zoom-label')).toHaveText('240px/s');

  // 툴팁 숨김 및 에러 0건 확인
  await expect(page.locator('#ve-tl-drag-tooltip')).toBeHidden();
  expect(errors).toEqual([]);
});

test('15. 4개 트랙(클립·자막·초상권 가림·오디오) 개별 분할(S) & 인접 합치기(G) + 범위 밖 보호 + Undo + 오디오 sourceOffset', async ({ context, page }) => {
  await setupRoutes(context, makeSeedDb());
  const errors = attachErrorCollector(page);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/video-editor');
  await expect(page.locator('#ve-workspace')).toBeVisible();

  const pressIme = async (opts) => {
    await page.evaluate((evOpts) => {
      document.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...evOpts }));
    }, opts);
  };

  // 사진 클립 1개 추가 (인트로 2.5s 이후 2.5~6.5s, 길이 4.0s)
  await page.locator('#ve-media-input').setInputFiles([
    { name: 'split-merge-photo.png', mimeType: 'image/png', buffer: PORTRAIT_PNG_1 },
  ]);
  await expect.poll(async () => page.evaluate(() => window.__nkVideoEditor.getState().clips.length)).toBe(1);

  // 초상권 가림 1개 추가 (클립 전체 0~4.0s)
  await page.evaluate(() => window.__nkVideoEditor.setCurrentTime(3.0));
  await page.locator('#ve-tab-btn-mask').click();
  await page.locator('#ve-add-mask-btn').click();
  await expect(page.locator('#ve-mask-count')).toHaveText('1');

  // 1) 마스크 선택 시 트랜스포트 라벨/비활성화 및 개별 분할(클립은 1개 유지!) -> 인접 합치기 -> Undo
  await expect(page.locator('#ve-btn-split')).toHaveText('✂ 가림 분할');
  await expect(page.locator('#ve-btn-merge')).toHaveText('🔗 가림 합치기');
  await expect(page.locator('#ve-btn-merge')).toBeDisabled();
  await expect(page.locator('#ve-insp-mask-split')).toBeVisible();
  await expect(page.locator('#ve-insp-mask-merge')).toBeDisabled();

  // 범위 밖(인트로 1.0s)에서 분할 클릭 시 타 트랙(클립)을 실수로 자르지 않고 차단
  await page.evaluate(() => window.__nkVideoEditor.setCurrentTime(1.0));
  await page.locator('#ve-btn-split').click();
  expect(await page.evaluate(() => ({
    clips: window.__nkVideoEditor.getState().clips.length,
    masks: window.__nkVideoEditor.getState().masks.length,
  }))).toEqual({ clips: 1, masks: 1 });

  // 마스크 내부(4.5s = 로컬 2.0s)에서 개별 분할 -> 클립 1개 유지, 마스크만 2개로 분할
  await page.evaluate(() => window.__nkVideoEditor.setCurrentTime(4.5));
  await page.locator('#ve-insp-mask-split').click();
  const afterMaskSplit = await page.evaluate(() => {
    const s = window.__nkVideoEditor.getState();
    return {
      clips: s.clips.length,
      masks: s.masks.map((m) => ({ localStart: m.localStart, localEnd: m.localEnd })),
    };
  });
  expect(afterMaskSplit.clips).toBe(1);
  expect(afterMaskSplit.masks.length).toBe(2);
  expect(afterMaskSplit.masks[0]).toEqual({ localStart: 0, localEnd: 2 });
  expect(afterMaskSplit.masks[1]).toEqual({ localStart: 2, localEnd: 4 });

  // 마스크 인접 합치기 활성화 확인 -> 합치기 -> 1개로 복원 -> Undo로 다시 2개 -> 다시 합치기
  await expect(page.locator('#ve-btn-merge')).toBeEnabled();
  await expect(page.locator('#ve-insp-mask-merge')).toBeEnabled();
  await page.locator('#ve-insp-mask-merge').click();
  expect(await page.evaluate(() => {
    const ms = window.__nkVideoEditor.getState().masks;
    return ms.length === 1 ? { localStart: ms[0].localStart, localEnd: ms[0].localEnd } : null;
  })).toEqual({ localStart: 0, localEnd: 4 });

  await page.locator('#ve-undo').click();
  expect(await page.evaluate(() => window.__nkVideoEditor.getState().masks.length)).toBe(2);
  await page.locator('#ve-btn-merge').click();
  expect(await page.evaluate(() => window.__nkVideoEditor.getState().masks.length)).toBe(1);

  // 2) 클립 분할(S) -> 클립 2개 + 종속 마스크 2개 분할 -> 단축키 G(한글 'ㅎ')로 합치기 -> 클립 1개 + 마스크 1개 자동 복원 + Undo
  await page.locator('#ve-track-clips .ve-tl-clip-image').first().click();
  await expect(page.locator('#ve-btn-split')).toHaveText('✂ 클립 분할');
  await expect(page.locator('#ve-btn-merge')).toHaveText('🔗 클립 합치기');
  await expect(page.locator('#ve-btn-merge')).toBeDisabled();
  await expect(page.locator('#ve-insp-clip-split')).toBeVisible();
  await expect(page.locator('#ve-insp-clip-merge')).toBeDisabled();

  await page.evaluate(() => window.__nkVideoEditor.setCurrentTime(4.5));
  await pressIme({ code: 'KeyS', key: 'ㄴ' });
  expect(await page.evaluate(() => ({
    clips: window.__nkVideoEditor.getState().clips.length,
    masks: window.__nkVideoEditor.getState().masks.length,
  }))).toEqual({ clips: 2, masks: 2 });

  await expect(page.locator('#ve-btn-merge')).toBeEnabled();
  await expect(page.locator('#ve-insp-clip-merge')).toBeEnabled();
  await pressIme({ code: 'KeyG', key: 'ㅎ' });
  const afterClipMerge = await page.evaluate(() => {
    const s = window.__nkVideoEditor.getState();
    return {
      clips: s.clips.length,
      clipDur: s.clips[0].duration,
      masks: s.masks.length,
      maskSpan: s.masks[0] ? [s.masks[0].localStart, s.masks[0].localEnd] : null,
    };
  });
  expect(afterClipMerge).toEqual({ clips: 1, clipDur: 4, masks: 1, maskSpan: [0, 4] });

  await page.locator('#ve-undo').click();
  expect(await page.evaluate(() => window.__nkVideoEditor.getState().clips.length)).toBe(2);
  await page.locator('#ve-insp-clip-merge').click();
  expect(await page.evaluate(() => window.__nkVideoEditor.getState().clips.length)).toBe(1);

  // 3) 자막 개별 분할 & 인접 합치기 (다른 문구 \n 결합 확인) + Undo
  await page.evaluate(() => window.__nkVideoEditor.setCurrentTime(3.0));
  await page.locator('#ve-tab-btn-subtitle').click();
  await page.locator('#ve-add-subtitle-btn').click();
  await expect(page.locator('#ve-btn-split')).toHaveText('✂ 자막 분할');
  await expect(page.locator('#ve-btn-merge')).toHaveText('🔗 자막 합치기');
  await expect(page.locator('#ve-insp-sub-merge')).toBeDisabled();

  await page.locator('#ve-insp-sub-text').fill('첫 번째 문구');
  await page.locator('#ve-insp-sub-text').dispatchEvent('change');
  await page.evaluate(() => window.__nkVideoEditor.setCurrentTime(4.5));
  await page.locator('#ve-insp-sub-split').click();
  expect(await page.evaluate(() => window.__nkVideoEditor.getState().subtitles.length)).toBe(2);

  await page.locator('#ve-insp-sub-text').fill('두 번째 문구');
  await page.locator('#ve-insp-sub-text').dispatchEvent('change');
  await expect(page.locator('#ve-insp-sub-merge')).toBeEnabled();
  await page.locator('#ve-insp-sub-merge').click();

  const mergedSub = await page.evaluate(() => window.__nkVideoEditor.getState().subtitles);
  expect(mergedSub.length).toBe(1);
  expect(mergedSub[0].text).toBe('첫 번째 문구\n두 번째 문구');
  expect(mergedSub[0].start).toBeCloseTo(3.0, 2);
  expect(mergedSub[0].end).toBeCloseTo(6.0, 2);

  await page.locator('#ve-undo').click();
  expect(await page.evaluate(() => window.__nkVideoEditor.getState().subtitles.length)).toBe(2);

  // 4) 오디오 개별 분할(loop 해제 + 우측 sourceOffset 누적) & 인접 합치기(G) + Undo
  await page.locator('#ve-tab-btn-audio').click();
  await page.locator('#ve-bgm-presets [data-add-bgm]').first().click();
  await expect(page.locator('#ve-btn-split')).toHaveText('✂ 오디오 분할');
  await expect(page.locator('#ve-btn-merge')).toHaveText('🔗 오디오 합치기');
  await expect(page.locator('#ve-insp-aud-split')).toBeVisible();
  await expect(page.locator('#ve-insp-aud-merge')).toBeDisabled();

  await page.evaluate(() => window.__nkVideoEditor.setCurrentTime(4.0));
  await page.locator('#ve-btn-split').click();
  const afterAudSplit = await page.evaluate(() =>
    window.__nkVideoEditor.getState().audioTracks.map((t) => ({
      start: t.start,
      duration: t.duration,
      sourceOffset: t.sourceOffset || 0,
      loop: t.loop,
    }))
  );
  expect(afterAudSplit.length).toBe(2);
  expect(afterAudSplit[0].start).toBeCloseTo(0, 2);
  expect(afterAudSplit[0].duration).toBeCloseTo(4.0, 2);
  expect(afterAudSplit[0].loop).toBe(false);
  expect(afterAudSplit[1].start).toBeCloseTo(4.0, 2);
  expect(afterAudSplit[1].sourceOffset).toBeCloseTo(4.0, 2);
  expect(afterAudSplit[1].loop).toBe(false);

  // 오디오 합치기 (단축키 G) -> 단일 트랙 복원 + sourceOffset 0 복원 + Undo
  await expect(page.locator('#ve-btn-merge')).toBeEnabled();
  await expect(page.locator('#ve-insp-aud-merge')).toBeEnabled();
  await pressIme({ code: 'KeyG', key: 'ㅎ' });
  const afterAudMerge = await page.evaluate(() => window.__nkVideoEditor.getState().audioTracks);
  expect(afterAudMerge.length).toBe(1);
  expect(afterAudMerge[0].start).toBeCloseTo(0, 2);
  expect(afterAudMerge[0].sourceOffset || 0).toBeCloseTo(0, 2);
  expect(afterAudMerge[0].duration).toBeCloseTo(afterAudSplit[0].duration + afterAudSplit[1].duration, 2);

  await page.locator('#ve-undo').click();
  expect(await page.evaluate(() => window.__nkVideoEditor.getState().audioTracks.length)).toBe(2);
  expect(errors).toEqual([]);
});

test('16. 겹치는 타임라인 멀티 서브레인 선택 · 초상권 목록 순서 변경(▲/▼ & 드래그) · 프레임 전환 효과 13종(클립·일괄적용·미리보기·아웃트로 배지)', async ({ context, page }) => {
  await setupRoutes(context, makeSeedDb());
  const errors = attachErrorCollector(page);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/video-editor');
  await expect(page.locator('#ve-workspace')).toBeVisible();

  // 사진 클립 2개 추가 (전환 일괄 적용 및 겹치는 가림 영역 테스트용)
  await page.locator('#ve-media-input').setInputFiles([
    { name: 'tr-photo-1.png', mimeType: 'image/png', buffer: PORTRAIT_PNG_1 },
    { name: 'tr-photo-2.png', mimeType: 'image/png', buffer: PORTRAIT_PNG_2 },
  ]);
  await expect(page.locator('#ve-media-count')).toHaveText('2');
  await page.locator('#ve-media-list .ve-list-card').nth(1).locator('[data-add-asset]').click();
  await expect.poll(async () => page.evaluate(() => window.__nkVideoEditor.getState().clips.length)).toBe(2);

  // 1) 첫 번째 클립에 시간이 겹치는 초상권 가림 3개 추가 (모자이크, 블러, 스티커)
  await page.evaluate(() => window.__nkVideoEditor.setCurrentTime(3.0));
  await page.locator('#ve-tab-btn-mask').click();
  await page.locator('[data-add-mask-mode="mosaic"]').click();
  await page.locator('[data-add-mask-mode="blur"]').click();
  await page.locator('[data-add-mask-mode="sticker"]').click();
  await expect(page.locator('#ve-mask-count')).toHaveText('3');

  // 멀티 서브레인: 3개 블록이 서로 다른 top(4, 36, 68px)에 분산 배치되고 헤더·레인 높이가 일치
  const subrowCheck = await page.evaluate(() => {
    const blocks = Array.from(document.querySelectorAll('#ve-track-masks .ve-tl-mask'));
    const lane = document.getElementById('ve-track-masks');
    const header = document.querySelector('.ve-track-header[data-track-header="masks"]');
    return {
      count: blocks.length,
      tops: blocks.map((b) => parseFloat(b.style.top) || 0),
      labels: blocks.map((b) => b.textContent.trim()),
      ids: blocks.map((b) => b.dataset.tlId),
      laneHeight: lane ? Math.round(lane.getBoundingClientRect().height) : 0,
      headerHeight: header ? Math.round(header.getBoundingClientRect().height) : 0,
    };
  });
  expect(subrowCheck.count).toBe(3);
  expect(subrowCheck.tops).toEqual([4, 36, 68]);
  expect(subrowCheck.labels[0]).toContain('#1');
  expect(subrowCheck.labels[1]).toContain('#2');
  expect(subrowCheck.labels[2]).toContain('#3');
  expect(subrowCheck.laneHeight).toBeGreaterThanOrEqual(100);
  expect(Math.abs(subrowCheck.laneHeight - subrowCheck.headerHeight)).toBeLessThanOrEqual(1);

  // 겹치는 3개 블록 모두 타임라인에서 직접 클릭해 정확히 선택 가능한지 확인
  for (let i = 0; i < 3; i += 1) {
    const blk = page.locator(`#ve-track-masks .ve-tl-mask[data-tl-id="${subrowCheck.ids[i]}"]`);
    await blk.scrollIntoViewIfNeeded();
    await blk.click();
    const sel = await page.evaluate(() => window.__nkVideoEditor.getSelection());
    expect(sel).toEqual({ type: 'mask', id: subrowCheck.ids[i] });
  }

  // 2) 좌측 초상권 목록 ▲/▼ 순서 변경 + HTML5 드래그 앤 드롭 + 1스텝 Undo
  const maskCards = page.locator('#ve-mask-list .ve-list-card');
  await expect(maskCards).toHaveCount(3);
  await expect(maskCards.nth(0).locator('[data-move-mask-up]')).toBeDisabled();
  await expect(maskCards.nth(2).locator('[data-move-mask-down]')).toBeDisabled();

  const origOrder = await page.evaluate(() => window.__nkVideoEditor.getState().masks.map((m) => m.id));
  // 2번 카드를 위로 이동 -> [orig[1], orig[0], orig[2]]
  await maskCards.nth(1).locator('[data-move-mask-up]').click();
  expect(await page.evaluate(() => window.__nkVideoEditor.getState().masks.map((m) => m.id))).toEqual([
    origOrder[1],
    origOrder[0],
    origOrder[2],
  ]);

  // 1스텝 Undo로 원래 순서 복원
  await page.locator('#ve-undo').click();
  expect(await page.evaluate(() => window.__nkVideoEditor.getState().masks.map((m) => m.id))).toEqual(origOrder);

  // HTML5 드래그 앤 드롭으로 3번 카드를 1번 카드 상단으로 이동
  await page.evaluate(() => {
    const cards = Array.from(document.querySelectorAll('#ve-mask-list .ve-list-card'));
    const dt = new DataTransfer();
    cards[2].dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }));
    const r0 = cards[0].getBoundingClientRect();
    cards[0].dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, clientY: r0.top + 2, dataTransfer: dt }));
    cards[0].dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, clientY: r0.top + 2, dataTransfer: dt }));
    cards[2].dispatchEvent(new DragEvent('dragend', { bubbles: true, cancelable: true, dataTransfer: dt }));
  });
  expect(await page.evaluate(() => window.__nkVideoEditor.getState().masks.map((m) => m.id))).toEqual([
    origOrder[2],
    origOrder[0],
    origOrder[1],
  ]);
  await page.locator('#ve-undo').click();
  expect(await page.evaluate(() => window.__nkVideoEditor.getState().masks.map((m) => m.id))).toEqual(origOrder);

  // 3) 프레임 전환 효과 13종(총 14옵션): 클립 선택 · 타임라인 배지 · 일괄 적용 · 미리보기 · 아웃트로 전환
  await page.locator('#ve-track-clips .ve-tl-clip-image').first().click();
  await expect(page.locator('#ve-insp-tr-type option')).toHaveCount(14);
  await page.locator('#ve-insp-tr-type').selectOption('circle-open');
  await page.locator('#ve-insp-tr-dur').fill('0.6');
  await page.locator('#ve-insp-tr-dur').dispatchEvent('change');

  await expect(page.locator('#ve-track-clips .ve-tl-clip-image').first().locator('.ve-tl-tr-badge')).toHaveText('✦ 원형');

  // 모든 클립에 전환 일괄 적용 -> 두 번째 클립에도 circle-open(0.6s) 적용 + 1스텝 Undo 복원
  await page.locator('#ve-insp-tr-apply-all').click();
  const afterApplyAll = await page.evaluate(() =>
    window.__nkVideoEditor.getState().clips.map((c) => c.transitionIn)
  );
  expect(afterApplyAll).toEqual([
    { type: 'circle-open', duration: 0.6 },
    { type: 'circle-open', duration: 0.6 },
  ]);
  await expect(page.locator('#ve-track-clips .ve-tl-clip-image').nth(1).locator('.ve-tl-tr-badge')).toHaveText('✦ 원형');

  // 전환 미리보기 버튼 실행 확인
  await page.locator('#ve-insp-tr-preview').click();
  await page.waitForTimeout(200);
  await page.locator('#ve-btn-play').click();

  await page.locator('#ve-undo').click();
  expect(await page.evaluate(() => window.__nkVideoEditor.getState().clips[1].transitionIn.type)).toBe('fade');

  // 브랜드 탭 아웃트로 입장 전환 14옵션 + 선택 시 타임라인 아웃트로 배지 확인
  await page.locator('#ve-tab-btn-brand').click();
  await expect(page.locator('#ve-outro-tr-type option')).toHaveCount(14);
  await page.locator('#ve-outro-tr-type').selectOption('fade-black');
  await page.locator('#ve-outro-tr-dur').fill('0.8');
  await page.locator('#ve-outro-tr-dur').dispatchEvent('change');

  const outroTr = await page.evaluate(() => window.__nkVideoEditor.getState().brand.outro.transitionIn);
  expect(outroTr).toEqual({ type: 'fade-black', duration: 0.8 });
  await expect(page.locator('#ve-track-clips .ve-tl-outro .ve-tl-tr-badge')).toHaveText('✦ 암전');
  expect(errors).toEqual([]);
});

// -----------------------------------------------------------------------------
// 17. 다중 선택 (Ctrl/Shift+클릭, 타임라인 드래그 박스 선택, Ctrl+A, 다중 이동·합치기·일괄 서식·일괄 삭제)
// -----------------------------------------------------------------------------
test('17. 다중 선택(Ctrl/Shift/박스 선택/Ctrl+A) 및 일괄 이동·스타일·합치기·삭제', async ({ context, page }) => {
  await setupRoutes(context, makeSeedDb());
  const errors = attachErrorCollector(page);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/video-editor');
  await expect(page.locator('#ve-workspace')).toBeVisible();

  // 사진 클립 1개 추가 (인트로 2.5s + 클립 4s = 2.5~6.5s)
  await page.locator('#ve-media-input').setInputFiles([
    { name: 'multi-stage.png', mimeType: 'image/png', buffer: PORTRAIT_PNG_1 },
  ]);
  await expect(page.locator('#ve-track-clips .ve-tl-clip-image')).toHaveCount(1);

  // 자막 3개 생성 (대본 일괄 입력으로 2.5s부터 3줄)
  await page.evaluate(() => window.__nkVideoEditor.setCurrentTime(2.5));
  await page.locator('#ve-tab-btn-subtitle').click();
  await page.locator('#ve-sub-batch-btn').click();
  await page.locator('#ve-script-text').fill('첫째 줄\n둘째 줄\n셋째 줄');
  await page.locator('#ve-script-dur').fill('1.0');
  await page.locator('#ve-script-gap').fill('0.1');
  await page.locator('#ve-script-apply').click();
  await expect(page.locator('#ve-track-subtitles .ve-tl-subtitle')).toHaveCount(3);

  // 1) 좌측 목록 Ctrl+클릭으로 1번 + 3번 다중 선택
  const subCards = page.locator('#ve-subtitle-list .ve-list-card');
  await subCards.nth(0).click();
  await subCards.nth(2).click({ modifiers: ['Control'] });
  let sel = await page.evaluate(() => window.__nkVideoEditor.getSelectedItems());
  expect(sel.length).toBe(2);
  await expect(page.locator('#ve-inspector-title')).toContainText('다중 선택 (2개)');
  await expect(page.locator('#ve-timeline-selection-info')).toContainText('2개 선택됨');

  // 2) 좌측 목록 Shift+클릭으로 1번~3번 범위 선택 (3개)
  await subCards.nth(0).click();
  await subCards.nth(2).click({ modifiers: ['Shift'] });
  sel = await page.evaluate(() => window.__nkVideoEditor.getSelectedItems());
  expect(sel.length).toBe(3);

  // 다중 선택 인스펙터에서 선택한 자막 3개에 스타일 프리셋 일괄 적용
  await page.locator('[data-multi-sub-preset="youtube"]').click();
  const presetKeys = await page.evaluate(() =>
    window.__nkVideoEditor.getState().subtitles.map((s) => s.presetKey)
  );
  expect(presetKeys).toEqual(['youtube', 'youtube', 'youtube']);

  // 3) 다중 선택 상태에서 타임라인 1번 자막 드래그 이동 -> 3개 자막 모두 함께 평행 이동 + 1스텝 Undo
  const beforeStarts = await page.evaluate(() =>
    window.__nkVideoEditor.getState().subtitles.map((s) => s.start)
  );
  const firstSubBox = await page.locator('#ve-track-subtitles .ve-tl-subtitle').nth(0).boundingBox();
  await page.mouse.move(firstSubBox.x + firstSubBox.width / 2, firstSubBox.y + firstSubBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(firstSubBox.x + firstSubBox.width / 2 + 60, firstSubBox.y + firstSubBox.height / 2, { steps: 5 });
  await page.mouse.up();

  const afterStarts = await page.evaluate(() =>
    window.__nkVideoEditor.getState().subtitles.map((s) => s.start)
  );
  expect(afterStarts[0]).toBeGreaterThan(beforeStarts[0] + 0.5);
  expect(afterStarts[1]).toBeGreaterThan(beforeStarts[1] + 0.5);
  expect(afterStarts[2]).toBeGreaterThan(beforeStarts[2] + 0.5);
  await page.locator('#ve-undo').click();
  expect(await page.evaluate(() => window.__nkVideoEditor.getState().subtitles.map((s) => s.start))).toEqual(beforeStarts);

  // 4) 다중 선택 합치기 (G / #ve-btn-merge) -> 자막 3개가 1개로 병합 + Undo 복원
  await subCards.nth(0).click();
  await subCards.nth(2).click({ modifiers: ['Shift'] });
  await expect(page.locator('#ve-btn-merge')).toBeEnabled();
  await expect(page.locator('#ve-btn-merge')).toContainText('3개 합치기');
  await page.locator('#ve-insp-multi-merge').click();
  await expect(page.locator('#ve-track-subtitles .ve-tl-subtitle')).toHaveCount(1);
  const mergedText = await page.evaluate(() => window.__nkVideoEditor.getState().subtitles[0].text);
  expect(mergedText).toBe('첫째 줄\n둘째 줄\n셋째 줄');
  await page.locator('#ve-undo').click();
  await expect(page.locator('#ve-track-subtitles .ve-tl-subtitle')).toHaveCount(3);

  // 5) 타임라인 빈 공간 드래그 박스 선택 (Marquee)으로 자막 여러 개 선택
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => window.__nkVideoEditor.getSelectedItems().length)).toBe(0);
  const subLaneBox = await page.locator('#ve-track-subtitles').boundingBox();
  const s0Box = await page.locator('#ve-track-subtitles .ve-tl-subtitle').nth(0).boundingBox();
  const s2Box = await page.locator('#ve-track-subtitles .ve-tl-subtitle').nth(2).boundingBox();
  await page.mouse.move(s0Box.x - 16, subLaneBox.y + subLaneBox.height - 2);
  await page.mouse.down();
  await page.mouse.move(s2Box.x + s2Box.width + 10, subLaneBox.y + 4, { steps: 6 });
  await page.mouse.up();
  sel = await page.evaluate(() => window.__nkVideoEditor.getSelectedItems());
  expect(sel.filter((it) => it.type === 'subtitle').length).toBe(3);

  // 6) Ctrl+A 전체 선택 -> Esc 해제
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => window.__nkVideoEditor.getSelectedItems().length)).toBe(0);
  await page.keyboard.press('Control+a');
  sel = await page.evaluate(() => window.__nkVideoEditor.getSelectedItems());
  expect(sel.length).toBe(4); // 클립 1 + 자막 3

  // 7) 초상권 마스크 2개 추가 후 다중 선택 -> 일괄 가림 방식 변경 + 일괄 삭제 + Undo 복원
  await page.evaluate(() => window.__nkVideoEditor.setCurrentTime(3.0));
  await page.locator('#ve-tab-btn-mask').click();
  await page.locator('#ve-add-mask-btn').click();
  await page.locator('#ve-add-mask-btn').click();
  const maskBlocks = page.locator('#ve-track-masks .ve-tl-mask');
  await expect(maskBlocks).toHaveCount(2);

  await maskBlocks.nth(0).click();
  await maskBlocks.nth(1).click({ modifiers: ['Control'] });
  await expect(page.locator('#ve-inspector-title')).toContainText('다중 선택 (2개)');
  await page.locator('[data-multi-mask-mode="blur"]').click();
  expect(await page.evaluate(() => window.__nkVideoEditor.getState().masks.map((m) => m.mode))).toEqual(['blur', 'blur']);

  await page.keyboard.press('Delete');
  await expect(page.locator('#ve-track-masks .ve-tl-mask')).toHaveCount(0);
  await page.locator('#ve-undo').click();
  await expect(page.locator('#ve-track-masks .ve-tl-mask')).toHaveCount(2);

  expect(errors).toEqual([]);
});

test('18. 얼굴 겹침 교차 영상 모자이크 실전 추적: 두 얼굴 정면 교차·부분 가림 통과 후 원래 얼굴 유지', async ({ context, page }) => {
  test.setTimeout(60000);
  await setupRoutes(context, makeSeedDb());
  const errors = attachErrorCollector(page);

  // 두 아이가 교차하는 실제 비디오 프레임 시각에 맞춘 모의 FaceDetector (부분 가림 축소·완전 가림 시 B만 감지)
  await page.addInitScript(() => {
    function getPairAtProgress(p) {
      const clamped = Math.max(0, Math.min(1, p));
      return {
        a: { x: 0.14 + clamped * 0.56, y: 0.26, w: 0.16, h: 0.28 },
        b: { x: 0.70 - clamped * 0.56, y: 0.28, w: 0.16, h: 0.28 },
      };
    }
    function iou(r1, r2) {
      const x1 = Math.max(r1.x, r2.x);
      const y1 = Math.max(r1.y, r2.y);
      const x2 = Math.min(r1.x + r1.w, r2.x + r2.w);
      const y2 = Math.min(r1.y + r1.h, r2.y + r2.h);
      const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
      const u = r1.w * r1.h + r2.w * r2.h - inter;
      return u > 0 ? inter / u : 0;
    }
    window.__nkOverlapProgress = (src) => {
      if (src && typeof src.currentTime === 'number' && typeof src.duration === 'number' && isFinite(src.duration) && src.duration > 0) {
        return src.currentTime / src.duration;
      }
      return 0;
    };
    window.FaceDetector = class CrossingMockFaceDetector {
      async detect(src) {
        const w = (src && (src.videoWidth || src.naturalWidth || src.width)) || 320;
        const h = (src && (src.videoHeight || src.naturalHeight || src.height)) || 180;
        const p = window.__nkOverlapProgress(src);
        const { a, b } = getPairAtProgress(p);
        const ov = iou(a, b);
        const out = [
          { boundingBox: { x: b.x * w, y: b.y * h, width: b.w * w, height: b.h * h } },
        ];
        if (ov < 0.05) {
          out.unshift({ boundingBox: { x: a.x * w, y: a.y * h, width: a.w * w, height: a.h * h } });
        } else if (ov < 0.45) {
          // 부분 가림: A의 박스가 B 경계에서 잘려 축소됨
          if (a.x < b.x) {
            const visW = Math.max(0.055, b.x - a.x + 0.015);
            out.push({ boundingBox: { x: a.x * w, y: a.y * h, width: visW * w, height: a.h * h } });
          } else {
            const vl = Math.min(a.x + a.w - 0.055, b.x + b.w - 0.015);
            const visW = Math.max(0.055, a.x + a.w - vl);
            out.push({ boundingBox: { x: vl * w, y: a.y * h, width: visW * w, height: a.h * h } });
          }
        }
        return out;
      }
    };
  });

  await page.goto('/video-editor');
  await expect(page.locator('#ve-workspace')).toBeVisible();

  // 두 아이 얼굴이 정면 교차하는 실제 WebM 영상 생성 및 업로드 (약 1.8초)
  const created = await page.evaluate(async () => {
    const W = 320;
    const H = 180;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const ctx = c.getContext('2d');
    const stream = c.captureStream(20);
    const rec = new MediaRecorder(stream, { mimeType: 'video/webm' });
    const chunks = [];
    rec.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunks.push(e.data); };
    const done = new Promise((resolve) => { rec.onstop = resolve; });

    function drawKidFace(rect, skin, hair) {
      const rx = rect.x * W;
      const ry = rect.y * H;
      const rw = rect.w * W;
      const rh = rect.h * H;
      const cx = rx + rw * 0.5;
      const cy = ry + rh * 0.5;
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(cx, cy, rw * 0.46, rh * 0.48, 0, 0, Math.PI * 2);
      ctx.fillStyle = skin;
      ctx.fill();
      ctx.clip();
      ctx.fillStyle = hair;
      ctx.fillRect(rx, ry, rw, rh * 0.34);
      ctx.fillStyle = '#182034';
      ctx.beginPath();
      ctx.arc(cx - rw * 0.16, cy - rh * 0.04, rw * 0.07, 0, Math.PI * 2);
      ctx.arc(cx + rw * 0.16, cy - rh * 0.04, rw * 0.07, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#c4484c';
      ctx.fillRect(cx - rw * 0.14, cy + rh * 0.16, rw * 0.28, rh * 0.08);
      ctx.restore();
    }

    rec.start();
    const totalFrames = 26;
    for (let i = 0; i < totalFrames; i += 1) {
      const p = i / (totalFrames - 1);
      ctx.fillStyle = '#dce6f2';
      ctx.fillRect(0, 0, W, H);
      // 교실 배경 격자
      ctx.fillStyle = '#cfdbe8';
      for (let gx = 0; gx < W; gx += 32) {
        ctx.fillRect(gx, 0, 14, H);
      }
      const a = { x: 0.14 + p * 0.56, y: 0.26, w: 0.16, h: 0.28 };
      const b = { x: 0.70 - p * 0.56, y: 0.28, w: 0.16, h: 0.28 };
      drawKidFace(a, '#f2c4a2', '#3a2418'); // 뒤 아이 A (왼쪽 -> 오른쪽)
      drawKidFace(b, '#e4b292', '#16161c'); // 앞 아이 B (오른쪽 -> 왼쪽)
      await new Promise((r) => setTimeout(r, 65));
    }
    rec.stop();
    await done;
    stream.getTracks().forEach((t) => t.stop());

    const blob = new Blob(chunks, { type: 'video/webm' });
    const file = new File([blob], 'crossing-kids.webm', { type: 'video/webm' });
    const dt = new DataTransfer();
    dt.items.add(file);
    const input = document.getElementById('ve-media-input');
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return blob.size;
  });
  expect(created).toBeGreaterThan(0);

  // 첫 업로드 미디어는 자동으로 타임라인에 추가됨 -> 클립 1개 확인 후 시작 지점으로 이동
  await expect(page.locator('#ve-media-count')).toHaveText('1');
  await expect.poll(async () => page.evaluate(() => window.__nkVideoEditor.getState().clips.length)).toBe(1);

  const clipMeta = await page.evaluate(() => {
    const s = window.__nkVideoEditor.getState();
    const tl = window.NKVideoState.computeTimeline(s);
    const seg = tl.segments.find((x) => x.kind === 'clip');
    return { segStart: seg.start, clipDur: seg.duration, clipId: seg.clipId };
  });
  await page.evaluate((t) => window.__nkVideoEditor.setCurrentTime(t + 0.02), clipMeta.segStart);

  // 초상권 탭 -> 얼굴 자동 찾기 -> 2명 감지 확인 -> 전체 추가 (A, B 각 모자이크 생성)
  await page.locator('#ve-tab-btn-mask').click();
  await page.locator('#ve-detect-faces-btn').click();
  await expect(page.locator('#ve-face-detect-bar')).toBeVisible();
  await expect(page.locator('#ve-face-detect-meta')).toContainText('얼굴 2명 감지됨');
  await page.locator('#ve-face-add-all').click();
  await expect(page.locator('#ve-mask-count')).toHaveText('2');

  // 왼쪽 아이 A(#1 마스크)만 선택해 '보통(0.15초)' + AI 얼굴 보조 + 사물 차단 모드로 앞으로 자동 추적 실행
  const maskAId = await page.evaluate(() => {
    const masks = window.__nkVideoEditor.getState().masks;
    const sorted = masks.slice().sort((m1, m2) => m1.keyframes[0].x - m2.keyframes[0].x);
    return sorted[0].id;
  });
  await page.locator(`#ve-mask-list [data-select-id="${maskAId}"]`).click();
  await page.locator('#ve-mask-track-preset').selectOption('balanced');
  await page.locator('#ve-mask-track-padding').selectOption('0.1');
  await page.locator('#ve-mask-track-fwd').click();
  await expect(page.locator('#ve-toast-container .ve-toast', { hasText: '자동 추적 완료' }).first()).toBeVisible({ timeout: 30000 });

  // 교차 전(15%) · 교차 겹침 중(50%) · 교차 후(85%)에서 모자이크 A가 아이 A를 따라 오른쪽으로 통과했는지 검증
  const evalResult = await page.evaluate(({ id }) => {
    const s = window.__nkVideoEditor.getState();
    const m = s.masks.find((x) => x.id === id);
    const clip = s.clips[0];
    const dur = (clip.trimEnd || clip.duration || 1.6) - (clip.trimStart || 0);
    const tEarly = dur * 0.15;
    const tMid = dur * 0.5;
    const tLate = dur * 0.85;
    return {
      dur,
      kfCount: m.keyframes.length,
      early: window.NKVideoState.evaluateMaskAt(m, tEarly),
      mid: window.NKVideoState.evaluateMaskAt(m, tMid),
      late: window.NKVideoState.evaluateMaskAt(m, tLate),
    };
  }, { id: maskAId });

  if (process.env.VE_CAPTURE_DIR) {
    const fs = require('fs');
    const path = require('path');
    fs.mkdirSync(process.env.VE_CAPTURE_DIR, { recursive: true });
    const points = [
      ['01-before-overlap.png', clipMeta.segStart + evalResult.dur * 0.15],
      ['02-during-overlap.png', clipMeta.segStart + evalResult.dur * 0.5],
      ['03-after-overlap.png', clipMeta.segStart + evalResult.dur * 0.85],
    ];
    for (const [fname, ts] of points) {
      await page.evaluate((t) => window.__nkVideoEditor.setCurrentTime(t), ts);
      await page.waitForTimeout(220);
      await page.locator('#ve-preview-canvas').screenshot({ path: path.join(process.env.VE_CAPTURE_DIR, fname) });
    }
  }

  expect(evalResult.kfCount).toBeGreaterThanOrEqual(2);
  // 아이 A는 왼쪽(x≈0.14) -> 중앙(x≈0.42) -> 오른쪽(x≈0.70)으로 이동해야 함 (옆 아이 B로 튀면 x가 왼쪽으로 역행!)
  expect(evalResult.mid.x).toBeGreaterThan(evalResult.early.x + 0.1);
  expect(evalResult.late.x).toBeGreaterThan(evalResult.mid.x + 0.1);
  expect(evalResult.late.x).toBeGreaterThan(0.5);

  // 머리 전체(head) 범위 선택 동기화 · 1클릭 머리 전체 확장 버튼 · Undo 및 머리 전체 모드 추적 검증
  await page.locator('#ve-mask-track-target-mode').selectOption('head');
  await expect(page.locator('#ve-face-target-mode')).toHaveValue('head');

  const beforeExpand = await page.evaluate(({ id }) => {
    const m = window.__nkVideoEditor.getState().masks.find((x) => x.id === id);
    return { ...m.keyframes[0] };
  }, { id: maskAId });
  await page.evaluate((t) => window.__nkVideoEditor.setCurrentTime(t + 0.02), clipMeta.segStart);
  await page.locator('#ve-mask-expand-head-btn').click();
  const afterExpand = await page.evaluate(({ id }) => {
    const m = window.__nkVideoEditor.getState().masks.find((x) => x.id === id);
    return window.NKVideoState.evaluateMaskAt(m, 0.02);
  }, { id: maskAId });
  expect(afterExpand.h).toBeGreaterThan(beforeExpand.h * 1.25);
  expect(afterExpand.y).toBeLessThan(beforeExpand.y);

  // 머리 전체 모드로 '앞으로 ▶' 추적 실행 -> 머리 전체 크기 유지하며 오른쪽 끝까지 추적 확인
  await page.locator('#ve-mask-track-preset').selectOption('fast');
  await page.locator('#ve-mask-track-fwd').click();
  await expect(page.locator('#ve-toast-container .ve-toast', { hasText: /자동 추적 완료.*머리 전체/ }).first()).toBeVisible({ timeout: 30000 });
  const headTrackEval = await page.evaluate(({ id }) => {
    const s = window.__nkVideoEditor.getState();
    const m = s.masks.find((x) => x.id === id);
    const dur = (s.clips[0].trimEnd || s.clips[0].duration || 1.6) - (s.clips[0].trimStart || 0);
    return {
      early: window.NKVideoState.evaluateMaskAt(m, dur * 0.15),
      late: window.NKVideoState.evaluateMaskAt(m, dur * 0.85),
    };
  }, { id: maskAId });
  expect(headTrackEval.late.x).toBeGreaterThan(headTrackEval.early.x + 0.25);
  expect(headTrackEval.late.h).toBeGreaterThan(0.36);

  expect(errors).toEqual([]);
});

test('19. 원본 영상 그림(프레임·무음 영상) & 음성(타임라인 분리·WAV 저장) 개별 추출 전 과정 검증', async ({ context, page }) => {
  test.setTimeout(60000);
  await setupRoutes(context, makeSeedDb());
  const errors = attachErrorCollector(page);

  await page.goto('/video-editor');
  await expect(page.locator('#ve-workspace')).toBeVisible();

  // 실제 영상(캔버스) + 실제 음성(440Hz 오실레이터)이 함께 들어있는 WebM 영상 생성·업로드
  const createdSize = await page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 320;
    c.height = 180;
    const ctx = c.getContext('2d');
    const videoStream = c.captureStream(15);

    const ac = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.frequency.value = 440;
    gain.gain.value = 0.2;
    const dest = ac.createMediaStreamDestination();
    osc.connect(gain);
    gain.connect(dest);
    osc.start();

    const combined = new MediaStream([
      ...videoStream.getVideoTracks(),
      ...dest.stream.getAudioTracks(),
    ]);
    const rec = new MediaRecorder(combined, { mimeType: 'video/webm' });
    const chunks = [];
    rec.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunks.push(e.data); };
    const done = new Promise((resolve) => { rec.onstop = resolve; });
    rec.start();
    for (let i = 0; i < 12; i += 1) {
      ctx.fillStyle = '#172451';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(40 + i * 16, 45, 70, 70);
      await new Promise((r) => setTimeout(r, 65));
    }
    rec.stop();
    await done;
    osc.stop();
    combined.getTracks().forEach((t) => t.stop());
    await ac.close().catch(() => {});

    const blob = new Blob(chunks, { type: 'video/webm' });
    const file = new File([blob], 'kids-event-av.webm', { type: 'video/webm' });
    const dt = new DataTransfer();
    dt.items.add(file);
    const input = document.getElementById('ve-media-input');
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return blob.size;
  });
  expect(createdSize).toBeGreaterThan(0);

  await expect.poll(async () => page.evaluate(() => window.__nkVideoEditor.getState().clips.length)).toBe(1);

  // 클립 선택 -> 영상·음성 분리 및 추출 버튼 노출 확인
  await page.locator('#ve-track-clips .ve-tl-clip-video').first().click();
  await expect(page.locator('#ve-insp-detach-audio')).toBeVisible();
  await expect(page.locator('#ve-insp-extract-wav')).toBeVisible();
  await expect(page.locator('#ve-insp-export-mute-video')).toBeVisible();
  await expect(page.locator('#ve-insp-capture-raw-frame')).toBeVisible();
  await expect(page.locator('#ve-insp-capture-edited-frame')).toBeVisible();

  // 1) 타임라인에 음성 분리 -> 원본 클립 자동 음소거 + 하단 오디오 트랙 생성 + 1스텝 Undo 복원
  await page.locator('#ve-insp-detach-audio').click();
  await expect(page.locator('#ve-toast-container .ve-toast', { hasText: '음성' }).first()).toBeVisible({ timeout: 15000 });
  const afterDetach = await page.evaluate(() => {
    const s = window.__nkVideoEditor.getState();
    return {
      clipMuted: s.clips[0].muted,
      audioCount: s.audioTracks.length,
      audioName: s.audioTracks[0] && s.audioTracks[0].name,
    };
  });
  expect(afterDetach.clipMuted).toBe(true);
  expect(afterDetach.audioCount).toBe(1);
  expect(afterDetach.audioName).toContain('_음성.wav');

  // Undo 시 분리 전(음소거 해제 + 오디오 트랙 0개)으로 복원
  await page.locator('#ve-undo').click();
  const afterUndo = await page.evaluate(() => {
    const s = window.__nkVideoEditor.getState();
    return { clipMuted: s.clips[0].muted, audioCount: s.audioTracks.length };
  });
  expect(afterUndo.clipMuted).toBe(false);
  expect(afterUndo.audioCount).toBe(0);

  // 2) 클립 음성 WAV 다운로드
  await page.locator('#ve-track-clips .ve-tl-clip-video').first().click();
  const [wavDl] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#ve-insp-extract-wav').click(),
  ]);
  expect(wavDl.suggestedFilename()).toContain('_음성.wav');

  // 3) 원본 프레임 PNG & 편집 화면 PNG 다운로드
  const [rawPngDl] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#ve-insp-capture-raw-frame').click(),
  ]);
  expect(rawPngDl.suggestedFilename()).toContain('_원본프레임_');
  expect(rawPngDl.suggestedFilename().endsWith('.png')).toBe(true);

  const [editedPngDl] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#ve-insp-capture-edited-frame').click(),
  ]);
  expect(editedPngDl.suggestedFilename()).toContain('_편집화면_');
  expect(editedPngDl.suggestedFilename().endsWith('.png')).toBe(true);

  // 4) 무음 영상 내보내기 모달 진입(체크박스 자동 활성화 + 요약 표시) & 전체 음성 WAV만 저장
  await page.locator('#ve-insp-export-mute-video').click();
  await expect(page.locator('#ve-export-modal')).toBeVisible();
  await expect(page.locator('#ve-export-video-only')).toBeChecked();
  await expect(page.locator('#ve-export-summary')).toContainText('무음(그림만)');

  const [mixWavDl] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#ve-export-audio-only-btn').click(),
  ]);
  expect(mixWavDl.suggestedFilename()).toContain('_전체음성.wav');

  expect(errors).toEqual([]);
});

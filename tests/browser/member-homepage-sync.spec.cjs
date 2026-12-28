const { test, expect } = require('@playwright/test');

const APPROVED_MEMBER = {
  id: 'mem-approved-1',
  token: '11111111-1111-4111-8111-111111111111',
  kg: '해바라기어린이집',
  name: '김원장',
  phone: '01012345678',
  region: '김포',
  status: 'approved',
  email: 'sun@example.kr',
  pin: '1234',
  pin_ver: 2
};

const PENDING_MEMBER = {
  id: 'mem-pending-1',
  token: '22222222-2222-4222-8222-222222222222',
  kg: '무지개유치원',
  name: '박선생',
  phone: '01022223333',
  region: '고양',
  status: 'pending',
  email: '',
  pin: '1234',
  pin_ver: 2
};

const REJECTED_MEMBER = {
  id: 'mem-rejected-1',
  token: '33333333-3333-4333-8333-333333333333',
  kg: '별님어린이집',
  name: '이원장',
  phone: '01044445555',
  region: '파주',
  status: 'rejected',
  email: '',
  pin: '1234',
  pin_ver: 2
};

const LEGACY_MEMBER = {
  id: 'mem-legacy-1',
  token: '44444444-4444-4444-8444-444444444444',
  kg: '새싹어린이집',
  name: '최원장',
  phone: '01077778888',
  region: '강화',
  status: 'approved',
  email: 'sprout@example.kr',
  pin: '5678',
  pin_ver: 1
};

function buildMockSupabaseScript(seedOptions = {}) {
  const seedJson = JSON.stringify({
    members: seedOptions.members || [APPROVED_MEMBER, PENDING_MEMBER, REJECTED_MEMBER, LEGACY_MEMBER],
    posts: seedOptions.posts || [],
    proposals: seedOptions.proposals || [],
    failGetPublicPost: Boolean(seedOptions.failGetPublicPost),
    failListBoardPosts: Boolean(seedOptions.failListBoardPosts),
    meErrorMessage: seedOptions.meErrorMessage || null,
    forceSessionInvalidOnWrite: Boolean(seedOptions.forceSessionInvalidOnWrite),
    adminSignedIn: Boolean(seedOptions.adminSignedIn)
  });

  return `(() => {
    const seed = ${seedJson};
    const db = {
      program_categories: [
        { code: 'notice', name: '📢 공지사항', type: 'BOARD', hero_title: '공지사항', hero_desc: '공지 안내', is_visible: true, order_num: 1 },
        { code: 'reference', name: '📁 자료실', type: 'BOARD', hero_title: '자료실', hero_desc: '연간계획안 및 OT자료', is_visible: true, order_num: 2 },
        { code: 'qna', name: '💬 문의사항', type: 'BOARD', hero_title: '문의사항', hero_desc: '궁금한 점을 남겨주세요', is_visible: true, order_num: 3 },
        { code: 'korean', name: '한글', type: 'EDU', hero_title: '한글', hero_desc: '교재 안내', is_visible: true, order_num: 4 },
        { code: 'season', name: '시즌 행사', type: 'EVENT', hero_title: '시즌 행사', hero_desc: '행사 안내', is_visible: true, order_num: 5 }
      ],
      total_posts: seed.posts.slice(),
      site_popups: [],
      site_config: [{ id: 1, company_name: '뉴키즈' }],
      post_comments: [],
      nk_members: seed.members.slice(),
      nk_proposal_requests: seed.proposals.slice()
    };
    const rpcLog = [];
    const recordRpc = entry => {
      rpcLog.push(entry);
      try {
        const prev = JSON.parse(sessionStorage.getItem('__nk_rpc_log') || '[]');
        prev.push(entry);
        sessionStorage.setItem('__nk_rpc_log', JSON.stringify(prev));
      } catch (_) {}
    };
    window.__NK_TEST_DB = db;
    window.__NK_RPC_LOG = rpcLog;
    window.__NK_GET_RPC_LOG = () => {
      try { return JSON.parse(sessionStorage.getItem('__nk_rpc_log') || '[]'); } catch (_) { return rpcLog; }
    };
    window.__NK_FORCE_SESSION_INVALID = seed.forceSessionInvalidOnWrite;

    const digits = s => String(s || '').replace(/\\D/g, '');
    const approvedMember = token => db.nk_members.find(m => token && m.token === token && m.status === 'approved') || null;
    const memberJson = m => ({
      token: m.token, kg: m.kg, name: m.name, phone: m.phone, region: m.region,
      status: m.status, email: m.email || '',
      member_tier: m.member_tier || 'client',
      client_requested: Boolean(m.client_requested),
      scraps: Array.isArray(m.scraps) ? m.scraps : []
    });
    const sha256Hex = async (str) => {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
      return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
    };

    function makeQuery(table) {
      let op = 'select', payload = null;
      const filters = [];
      const chain = {
        select() { return chain; },
        eq(col, val) { filters.push(r => String(r[col]) === String(val)); return chain; },
        neq(col, val) { filters.push(r => r[col] !== val); return chain; },
        in(col, vals) { const s = new Set((vals || []).map(String)); filters.push(r => s.has(String(r[col]))); return chain; },
        ilike(col, pat) { const q = String(pat).replace(/%/g, '').toLowerCase(); filters.push(r => String(r[col] || '').toLowerCase().includes(q)); return chain; },
        or() { return chain; },
        order() { return chain; },
        limit() { return chain; },
        range(from, to) { chain._range = [from, to]; return chain; },
        insert(rows) { op = 'insert'; payload = Array.isArray(rows) ? rows : [rows]; return chain; },
        update(patch) { op = 'update'; payload = patch; return chain; },
        delete() { op = 'delete'; return chain; },
        single() { return chain.then(r => ({ data: Array.isArray(r.data) ? (r.data[0] || null) : r.data, error: r.error })); },
        maybeSingle() { return chain.then(r => ({ data: Array.isArray(r.data) ? (r.data[0] || null) : r.data, error: r.error })); },
        then(resolve, reject) {
          const rows = db[table] || [];
          if (op === 'select') {
            let out = rows.filter(r => filters.every(fn => fn(r)));
            if (table === 'total_posts' && !seed.adminSignedIn) {
              out = out.map(r => {
                const copy = {
                  ...r,
                  has_post_lock: Boolean(String(r.password || '').trim()),
                  has_dl_lock: Boolean(String(r.download_password || '').trim())
                };
                delete copy.password;
                delete copy.download_password;
                delete copy.member_id;
                return copy;
              });
            }
            const count = out.length;
            if (chain._range) out = out.slice(chain._range[0], chain._range[1] + 1);
            return Promise.resolve({ data: out, count, error: null }).then(resolve, reject);
          }
          if (op === 'insert') {
            const added = payload.map((r, i) => ({ id: Date.now() + i, ...r }));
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

    async function rpc(name, args = {}) {
      recordRpc({ name, args: JSON.parse(JSON.stringify(args || {})) });
      if (name === 'nk_me') {
        if (seed.meErrorMessage) return { data: null, error: { message: seed.meErrorMessage } };
        const m = db.nk_members.find(x => x.token === args.p_token);
        if (!m) return { data: null, error: { message: '다시 로그인해 주세요.' } };
        return { data: memberJson(m), error: null };
      }
      if (name === 'nk_login') {
        const ph = digits(args.p_phone);
        const m = db.nk_members.find(x => digits(x.phone) === ph);
        if (!m) return { data: null, error: { message: '번호나 비밀번호가 맞지 않아요.' } };
        if (m.pin_ver < 2) return { data: null, error: { message: 'NK_UPGRADE' } };
        const expected = await sha256Hex('nk-order|' + ph + '|' + m.pin);
        if (args.p_pin !== expected) return { data: null, error: { message: '번호나 비밀번호가 맞지 않아요.' } };
        return { data: memberJson(m), error: null };
      }
      if (name === 'nk_login_upgrade') {
        const ph = digits(args.p_phone);
        const m = db.nk_members.find(x => digits(x.phone) === ph && x.pin_ver < 2);
        const expected = m ? await sha256Hex('nk-order|' + ph + '|' + m.pin) : '';
        if (!m || args.p_pin_old !== m.pin || args.p_pin !== expected) {
          return { data: null, error: { message: '번호나 비밀번호가 맞지 않아요.' } };
        }
        m.pin_ver = 2;
        return { data: memberJson(m), error: null };
      }
      if (name === 'nk_logout') {
        return { data: null, error: null };
      }
      if (name === 'nk_homepage_signup') {
        if (!args.p_privacy_agreed) return { data: null, error: { message: '개인정보 수집·이용에 동의해 주세요.' } };
        const ph = digits(args.p_phone);
        if (db.nk_members.some(x => digits(x.phone) === ph)) {
          return { data: null, error: { message: '이미 가입한 번호예요. 로그인해 주세요.' } };
        }
        const created = {
          id: 'mem-new-' + (db.nk_members.length + 1),
          token: '99999999-9999-4999-8999-' + String(db.nk_members.length + 1).padStart(12, '0'),
          kg: args.p_kg,
          name: args.p_name,
          phone: ph,
          region: args.p_region,
          status: 'approved',
          member_tier: 'prospect',
          client_requested: Boolean(args.p_want_client),
          scraps: [],
          pin: '',
          pin_ver: 2
        };
        db.nk_members.push(created);
        return { data: memberJson(created), error: null };
      }
      if (name === 'nk_request_client_upgrade') {
        const mem = approvedMember(args.p_token);
        if (!mem) return { data: null, error: { message: 'NK_MEMBER_SESSION_INVALID' } };
        mem.client_requested = true;
        return { data: memberJson(mem), error: null };
      }
      if (name === 'nk_save_member_scraps') {
        const mem = approvedMember(args.p_token);
        if (!mem) return { data: null, error: { message: 'NK_MEMBER_SESSION_INVALID' } };
        mem.scraps = Array.isArray(args.p_scraps) ? args.p_scraps : [];
        return { data: mem.scraps, error: null };
      }
      if (name === 'nk_member_drawer_summary') {
        const mem = approvedMember(args.p_token);
        if (!mem) return { data: null, error: { message: 'NK_MEMBER_SESSION_INVALID' } };
        const qna = db.total_posts.filter(p => p.category === 'qna' && p.member_id === mem.id).map(p => ({
          id: p.id, title: p.title, created_at: p.created_at, reply_count: 0, latest_reply: null, latest_reply_at: null
        }));
        const proposals = db.nk_proposal_requests.filter(r => r.member_id === mem.id);
        return { data: { scraps: mem.scraps || [], qna, proposals }, error: null };
      }
      if (name === 'nk_create_sample_request') {
        const mem = approvedMember(args.p_member_token);
        if (!mem) return { data: null, error: { message: 'NK_MEMBER_SESSION_INVALID' } };
        const row = {
          id: Date.now(),
          receipt_code: 'NKS-20261228-ABCD',
          request_type: 'sample',
          won_name: mem.kg,
          manager_name: mem.name,
          phone: mem.phone,
          region: mem.region,
          items_text: args.p_items_text,
          item_post_ids: args.p_item_post_ids || [],
          inquiry: args.p_inquiry || '홈페이지 간편 샘플 요청',
          status: '접수',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          member_id: mem.id
        };
        db.nk_proposal_requests.unshift(row);
        return { data: row, error: null };
      }
      if (name === 'is_nk_admin') {
        return { data: seed.adminSignedIn, error: null };
      }
      if (name === 'record_site_visit' || name === 'record_site_event' || name === 'record_site_search') {
        return { data: null, error: null };
      }
      if (name === 'nk_list_board_posts') {
        if (seed.failListBoardPosts) return { data: null, error: { message: 'RPC unavailable' } };
        const mem = approvedMember(args.p_member_token);
        if (args.p_mine_only && !mem) return { data: { data: [], count: 0 }, error: null };
        let rows = db.total_posts.filter(p => p.is_visible !== false && p.is_draft !== true);
        if (args.p_category) rows = rows.filter(p => p.category === args.p_category);
        if (args.p_keyword) rows = rows.filter(p => String(p.title || '').includes(args.p_keyword));
        if (args.p_mine_only) rows = rows.filter(p => mem && p.member_id === mem.id);
        const mapped = rows.map(p => ({
          id: p.id, title: p.title, category: p.category, created_at: p.created_at,
          link_url: p.link_url, is_secret: !!p.is_secret, download_count: p.download_count || 0,
          is_notice: !!p.is_notice, is_mine: Boolean(mem && p.member_id === mem.id)
        }));
        const off = args.p_offset || 0, lim = args.p_limit || 10;
        return { data: { data: mapped.slice(off, off + lim), count: mapped.length }, error: null };
      }
      if (name === 'nk_get_public_post') {
        if (seed.failGetPublicPost) return { data: null, error: { message: 'RPC unavailable' } };
        const p = db.total_posts.find(x => Number(x.id) === Number(args.p_post_id));
        if (!p) return { data: { not_found: true }, error: null };
        const mem = approvedMember(args.p_member_token);
        const isOwner = Boolean(mem && p.member_id === mem.id);
        const isMemberQna = Boolean(p.member_id && p.category === 'qna' && !p.is_notice);
        const hasPw = Boolean(String(p.password || '').trim());
        const hasDl = Boolean(String(p.download_password || '').trim());
        const pwGiven = Boolean(String(args.p_password || '').trim());
        const pwOk = seed.adminSignedIn || isOwner || (!p.member_id && hasPw && pwGiven && String(args.p_password).trim() === String(p.password).trim());
        const dlUnlocked = seed.adminSignedIn || Boolean(mem) || !hasDl;
        const isVisitorQna = !p.member_id && p.category === 'qna' && !p.is_notice && hasPw && !hasDl && !String(p.video_url || '').trim();
        if (p.is_secret && !pwOk) {
          return {
            data: {
              id: p.id, created_at: p.created_at, title: p.title, content: null, image_url: null,
              category: p.category, thumbnail_url: null, link_url: p.link_url, order_num: p.order_num || 0,
              video_url: null, is_visible: p.is_visible !== false, is_secret: true,
              download_count: p.download_count || 0, is_notice: !!p.is_notice, publish_at: null, is_draft: false,
              has_post_lock: hasPw, has_dl_lock: hasDl, dl_unlocked: dlUnlocked,
              is_visitor_qna: isVisitorQna, is_member_qna: isMemberQna, is_mine: isOwner,
              locked: true, pw_verified: false, pw_mismatch: !p.member_id && pwGiven
            },
            error: null
          };
        }
        return {
          data: {
            id: p.id, created_at: p.created_at, title: p.title, content: p.content, image_url: p.image_url || null,
            category: p.category, thumbnail_url: p.thumbnail_url || null, link_url: p.link_url, order_num: p.order_num || 0,
            video_url: p.video_url || null, is_visible: p.is_visible !== false, is_secret: !!p.is_secret,
            download_count: p.download_count || 0, is_notice: !!p.is_notice, publish_at: null, is_draft: false,
            has_post_lock: hasPw, has_dl_lock: hasDl, dl_unlocked: dlUnlocked,
            is_visitor_qna: isVisitorQna, is_member_qna: isMemberQna, is_mine: isOwner,
            locked: false, pw_verified: pwOk, pw_mismatch: !p.member_id && pwGiven && !pwOk
          },
          error: null
        };
      }
      if (name === 'nk_verify_download_password') {
        const p = db.total_posts.find(x => Number(x.id) === Number(args.p_post_id));
        if (!p) return { data: false, error: null };
        if (seed.adminSignedIn || approvedMember(args.p_member_token)) return { data: true, error: null };
        if (!String(p.download_password || '').trim()) return { data: true, error: null };
        return { data: String(args.p_password || '').trim() === String(p.download_password).trim(), error: null };
      }
      if (name === 'nk_create_qna_post') {
        if (window.__NK_FORCE_SESSION_INVALID && args.p_member_token) {
          return { data: null, error: { message: 'NK_MEMBER_SESSION_INVALID' } };
        }
        const mem = args.p_member_token ? approvedMember(args.p_member_token) : null;
        if (args.p_member_token && !mem) return { data: null, error: { message: 'NK_MEMBER_SESSION_INVALID' } };
        if (!mem && !String(args.p_password || '').trim()) return { data: null, error: { message: '비밀번호를 입력해주세요.' } };
        const id = 900 + db.total_posts.length;
        db.total_posts.push({
          id, title: args.p_title, content: args.p_content, category: 'qna', link_url: args.p_author,
          password: mem ? null : args.p_password, member_id: mem ? mem.id : null, is_secret: !!args.p_is_secret,
          image_url: args.p_image_url, thumbnail_url: args.p_thumbnail_url, is_visible: true, is_draft: false,
          is_notice: false, created_at: new Date().toISOString()
        });
        return { data: id, error: null };
      }
      if (name === 'nk_update_qna_post') {
        if (window.__NK_FORCE_SESSION_INVALID && args.p_member_token) {
          return { data: null, error: { message: 'NK_MEMBER_SESSION_INVALID' } };
        }
        const mem = args.p_member_token ? approvedMember(args.p_member_token) : null;
        if (args.p_member_token && !mem) return { data: null, error: { message: 'NK_MEMBER_SESSION_INVALID' } };
        const p = db.total_posts.find(x => Number(x.id) === Number(args.p_post_id));
        if (!p) return { data: null, error: { message: '게시글을 찾을 수 없습니다.' } };
        const isOwner = Boolean(mem && p.member_id === mem.id);
        if (!isOwner && (p.member_id || String(args.p_current_password || '') !== String(p.password || ''))) {
          return { data: null, error: { message: '수정 권한이 없는 게시글입니다.' } };
        }
        p.title = args.p_title; p.content = args.p_content; p.link_url = args.p_author;
        p.is_secret = !!args.p_is_secret; if (!isOwner) p.password = args.p_new_password;
        return { data: true, error: null };
      }
      if (name === 'nk_delete_qna_post') {
        if (window.__NK_FORCE_SESSION_INVALID && args.p_member_token) {
          return { data: null, error: { message: 'NK_MEMBER_SESSION_INVALID' } };
        }
        const mem = args.p_member_token ? approvedMember(args.p_member_token) : null;
        if (args.p_member_token && !mem) return { data: null, error: { message: 'NK_MEMBER_SESSION_INVALID' } };
        const p = db.total_posts.find(x => Number(x.id) === Number(args.p_post_id));
        if (!p) return { data: null, error: { message: '게시글을 찾을 수 없습니다.' } };
        const isOwner = Boolean(mem && p.member_id === mem.id);
        if (!isOwner && (p.member_id || String(args.p_password || '') !== String(p.password || ''))) {
          return { data: null, error: { message: '삭제 권한이 없는 게시글입니다.' } };
        }
        db.total_posts = db.total_posts.filter(x => x.id !== p.id);
        return { data: true, error: null };
      }
      if (name === 'nk_create_proposal_request') {
        if (window.__NK_FORCE_SESSION_INVALID && args.p_member_token) {
          return { data: null, error: { message: 'NK_MEMBER_SESSION_INVALID' } };
        }
        const mem = args.p_member_token ? approvedMember(args.p_member_token) : null;
        if (args.p_member_token && !mem) return { data: null, error: { message: 'NK_MEMBER_SESSION_INVALID' } };
        if (!mem && String(args.p_password || '').trim().length < 4) {
          return { data: null, error: { message: '조회·수정용 비밀번호는 4~64자로 입력해 주세요.' } };
        }
        const id = 500 + db.nk_proposal_requests.length;
        const reqType = (args.p_request_type === 'sample' || args.p_request_type === 'both') ? args.p_request_type : 'proposal';
        const prefix = reqType === 'sample' ? 'NKS' : reqType === 'both' ? 'NKB' : 'NKQ';
        const row = {
          id, receipt_code: prefix + '-20261224-M' + String(id).slice(-3),
          request_type: reqType,
          won_name: args.p_won_name, manager_name: args.p_manager_name, phone: args.p_phone,
          email: args.p_email, region: args.p_region, visit_date: args.p_visit_date,
          items_text: args.p_items_text, item_post_ids: args.p_item_post_ids || [],
          inquiry: args.p_inquiry, status: '접수', revision_count: 0,
          member_id: mem ? mem.id : null, created_at: new Date().toISOString(), updated_at: new Date().toISOString()
        };
        db.nk_proposal_requests.push(row);
        const pub = { ...row }; delete pub.member_id;
        return { data: pub, error: null };
      }
      if (name === 'nk_my_proposal_requests') {
        const mem = approvedMember(args.p_member_token);
        if (!mem) return { data: [], error: null };
        const rows = db.nk_proposal_requests.filter(r => r.member_id === mem.id).map(r => { const c = { ...r }; delete c.member_id; return c; });
        return { data: rows, error: null };
      }
      if (name === 'nk_update_proposal_request') {
        if (window.__NK_FORCE_SESSION_INVALID && args.p_member_token) {
          return { data: null, error: { message: 'NK_MEMBER_SESSION_INVALID' } };
        }
        const mem = args.p_member_token ? approvedMember(args.p_member_token) : null;
        if (args.p_member_token && !mem) return { data: null, error: { message: 'NK_MEMBER_SESSION_INVALID' } };
        const row = db.nk_proposal_requests.find(r => Number(r.id) === Number(args.p_id));
        if (!row) return { data: null, error: { message: '일치하는 견적 요청 내역이 없습니다.' } };
        if (!(mem && row.member_id === mem.id)) return { data: null, error: { message: '접수번호 또는 비밀번호가 일치하지 않습니다.' } };
        Object.assign(row, {
          request_type: args.p_request_type || row.request_type || 'proposal',
          won_name: args.p_won_name, manager_name: args.p_manager_name, phone: args.p_phone,
          email: args.p_email, region: args.p_region, visit_date: args.p_visit_date,
          items_text: args.p_items_text, item_post_ids: args.p_item_post_ids || [],
          inquiry: args.p_inquiry, revision_count: (row.revision_count || 0) + 1,
          updated_at: new Date().toISOString()
        });
        const pub = { ...row }; delete pub.member_id;
        return { data: pub, error: null };
      }
      return { data: null, error: { message: 'Unexpected RPC: ' + name } };
    }

    window.supabase = {
      createClient() {
        return {
          auth: {
            getSession: () => Promise.resolve({ data: { session: seed.adminSignedIn ? { user: { id: 'adm', email: 'admin@test.kr' } } : null }, error: null }),
            onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } })
          },
          storage: {
            from() {
              return {
                upload: async (k) => ({ data: { path: k }, error: null }),
                getPublicUrl: (k) => ({ data: { publicUrl: 'https://example.invalid/' + k } })
              };
            }
          },
          from: makeQuery,
          rpc
        };
      }
    };
  })();`;
}

async function setupRoutes(page, seedOptions = {}) {
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.hostname === 'cdn.jsdelivr.net' && url.pathname.includes('supabase-js')) {
      return route.fulfill({ contentType: 'application/javascript', body: buildMockSupabaseScript(seedOptions) });
    }
    if (url.hostname === 'cdn.quilljs.com' && url.pathname.endsWith('.js')) {
      return route.fulfill({
        contentType: 'application/javascript',
        body: `window.Quill = class MockQuill {
          constructor(sel) {
            const host = typeof sel === 'string' ? document.querySelector(sel) : sel;
            const ed = document.createElement('div');
            ed.className = 'ql-editor';
            ed.contentEditable = 'true';
            host.appendChild(ed);
            this.root = ed;
          }
          static import() { return null; }
          static register() {}
          getText() { return this.root.textContent || ''; }
          getFormat() { return {}; }
          getSelection() { return { index: 0, length: 0 }; }
          setSelection() {}
          getLength() { return (this.root.textContent || '').length + 1; }
          on() {}
        };`
      });
    }
    if (url.hostname === 'cdn.quilljs.com' && url.pathname.endsWith('.css')) {
      return route.fulfill({ contentType: 'text/css', body: '' });
    }
    if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
      return route.fulfill({ contentType: 'text/css', body: '' });
    }
    if (url.hostname === 'newkids-bot.onrender.com') {
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true }) });
    }
    if (url.hostname === '127.0.0.1' || url.hostname === 'localhost') {
      return route.continue();
    }
    return route.abort();
  });
}

test.describe('주문 앱 회원 공통 인증 모듈', () => {
  test('승인 회원 로그인 시 2중 해시(SHA-256)로 nk_login 호출 및 헤더 전환, 로컬 전용 로그아웃', async ({ page }) => {
    await setupRoutes(page);
    await page.goto('/notice.html#reference');

    const authBtn = page.locator('#nkMemberAuthBtn');
    await expect(authBtn).toBeVisible();
    await expect(authBtn).toContainText('로그인');

    await authBtn.click();
    const modal = page.locator('#nk-member-login-modal');
    await expect(modal).toBeVisible();

    await page.fill('#nk-member-phone', '01012345678');
    await page.fill('#nk-member-pin', '1234');
    await page.click('#nk-member-login-submit');

    await expect(modal).toBeHidden();
    await expect(authBtn).toContainText('해바라기어린이집');

    const token = await page.evaluate(() => localStorage.getItem('nk-order-token'));
    expect(token).toBe(APPROVED_MEMBER.token);

    const loginCall = await page.evaluate(() => window.__NK_RPC_LOG.find(c => c.name === 'nk_login'));
    expect(loginCall.args.p_pin).toMatch(/^[0-9a-f]{64}$/);

    // 로그아웃은 로컬 토큰만 제거하고 서버 nk_logout은 호출하지 않음
    await authBtn.click();
    await page.click('#nkMemberLogoutBtn');
    await expect(authBtn).toContainText('로그인');
    expect(await page.evaluate(() => localStorage.getItem('nk-order-token'))).toBeNull();
    expect(await page.evaluate(() => window.__NK_RPC_LOG.some(c => c.name === 'nk_logout'))).toBe(false);
  });

  test('레거시 회원(pin_ver < 2)은 NK_UPGRADE 수신 후 nk_login_upgrade로 자동 전환', async ({ page }) => {
    await setupRoutes(page);
    await page.goto('/notice.html#reference');

    await page.click('#nkMemberAuthBtn');
    await page.fill('#nk-member-phone', '01077778888');
    await page.fill('#nk-member-pin', '5678');
    await page.click('#nk-member-login-submit');

    await expect(page.locator('#nkMemberAuthBtn')).toContainText('새싹어린이집');
    expect(await page.evaluate(() => window.__NK_RPC_LOG.some(c => c.name === 'nk_login_upgrade'))).toBe(true);
  });

  test('승인 대기(pending) 및 반려(rejected) 계정은 로그인 차단 및 안내 표시', async ({ page }) => {
    await setupRoutes(page);
    await page.goto('/notice.html#reference');

    await page.click('#nkMemberAuthBtn');
    await page.fill('#nk-member-phone', '01022223333');
    await page.fill('#nk-member-pin', '1234');
    await page.click('#nk-member-login-submit');
    await expect(page.locator('#nk-member-login-error')).toContainText('관리자 승인 대기 중인 계정입니다.');
    expect(await page.evaluate(() => localStorage.getItem('nk-order-token'))).toBeNull();

    await page.fill('#nk-member-phone', '01044445555');
    await page.fill('#nk-member-pin', '1234');
    await page.click('#nk-member-login-submit');
    await expect(page.locator('#nk-member-login-error')).toContainText('승인이 반려된 계정입니다.');
    expect(await page.evaluate(() => localStorage.getItem('nk-order-token'))).toBeNull();
  });

  test('이미 pending 토큰이 저장된 브라우저에서는 비로그인으로 취급하되 토큰을 삭제하지 않음', async ({ page }) => {
    await setupRoutes(page);
    await page.addInitScript(t => localStorage.setItem('nk-order-token', t), PENDING_MEMBER.token);
    await page.goto('/notice.html#reference');

    await expect(page.locator('#nkMemberAuthBtn')).toContainText('로그인');
    expect(await page.evaluate(() => window.NKMemberAuth.isApproved())).toBe(false);
    expect(await page.evaluate(() => localStorage.getItem('nk-order-token'))).toBe(PENDING_MEMBER.token);
  });

  test('데스크톱 헤더에서 회원 버튼은 검색 버튼 다음(order: 4)에 배치됨', async ({ page }) => {
    await setupRoutes(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/notice.html#reference');
    const orders = await page.evaluate(() => ({
      search: Number(getComputedStyle(document.querySelector('#nkGlobalSearchBtn')).order) || 0,
      member: Number(getComputedStyle(document.querySelector('#nkMemberAuthWrap')).order) || 0
    }));
    expect(orders.member).toBeGreaterThan(orders.search);
  });

  test('일시적 네트워크 오류로 nk_me 실패 시 공유 토큰을 삭제하지 않음', async ({ page }) => {
    await setupRoutes(page, { meErrorMessage: 'Failed to fetch' });
    await page.addInitScript(t => localStorage.setItem('nk-order-token', t), APPROVED_MEMBER.token);
    await page.goto('/notice.html#reference');
    await page.evaluate(() => window.NKMemberAuthReady);

    expect(await page.evaluate(() => localStorage.getItem('nk-order-token'))).toBe(APPROVED_MEMBER.token);
    await expect(page.locator('#nkMemberAuthBtn')).toContainText('로그인');
  });
});

test.describe('자료실 및 게시글 상세 회원 연동', () => {
  const SAMPLE_POSTS = [
    {
      id: 201, title: '[한글] 2027 연간계획안', category: 'reference', link_url: '관리자',
      content: '<p>연간계획안 안내입니다.</p>', image_url: 'https://example.invalid/plan.pdf@@plan.pdf',
      download_password: '9999', is_visible: true, is_draft: false, is_secret: false, is_notice: false,
      download_count: 5, created_at: '2026-12-10T00:00:00Z'
    },
    {
      id: 202, title: '해바라기 비밀 문의', category: 'qna', link_url: '해바라기어린이집 (김원장)',
      content: '<p>내 비밀 문의 본문입니다.</p>', member_id: APPROVED_MEMBER.id, password: null,
      is_visible: true, is_draft: false, is_secret: true, is_notice: false,
      download_count: 0, created_at: '2026-12-11T00:00:00Z'
    },
    {
      id: 203, title: '타인 회원 공개 문의', category: 'qna', link_url: '다른어린이집',
      content: '<p>타인 공개 문의입니다.</p>', member_id: 'mem-other-99', password: null,
      is_visible: true, is_draft: false, is_secret: false, is_notice: false,
      download_count: 0, created_at: '2026-12-12T00:00:00Z'
    },
    {
      id: 204, title: '타인 회원 비밀 문의', category: 'qna', link_url: '다른어린이집',
      content: '<p>타인 비밀 본문</p>', member_id: 'mem-other-99', password: null,
      is_visible: true, is_draft: false, is_secret: true, is_notice: false,
      download_count: 0, created_at: '2026-12-13T00:00:00Z'
    }
  ];

  test('자료실 안내 패널 로그인 유도/상태 표시 및 QnA 내 글 필터·배지', async ({ page }) => {
    await setupRoutes(page, { posts: SAMPLE_POSTS });
    await page.goto('/notice.html#reference');

    await expect(page.locator('#btn-ref-member-login')).toBeVisible();
    await page.click('#btn-ref-member-login');
    await page.fill('#nk-member-phone', '01012345678');
    await page.fill('#nk-member-pin', '1234');
    await page.click('#nk-member-login-submit');

    await expect(page.locator('#reference-help-panel')).toContainText('해바라기어린이집 회원님으로 로그인되어 제한 자료를 비밀번호 없이 다운로드할 수 있습니다.');

    await page.goto('/notice.html#qna');
    const mineBtn = page.locator('#btn-my-posts-mode');
    await expect(mineBtn).toBeVisible();
    await expect(page.locator('.board-mine-badge')).toHaveCount(1);

    await mineBtn.click();
    await expect(page.locator('.board-list-row')).toHaveCount(1);
    await expect(page.locator('.board-list-row')).toContainText('해바라기 비밀 문의');
  });

  test('자료실 잠금 파일: 비로그인 비밀번호 다운로드와 회원 로그인 즉시 해제 모두 지원', async ({ page }) => {
    await setupRoutes(page, { posts: SAMPLE_POSTS });
    await page.goto('/view.html?id=201');

    const dlBtn = page.locator('.nk-file-dl-btn').first();
    await expect(dlBtn).toContainText('🔒 제한됨');
    await dlBtn.click();

    const dlModal = page.locator('#download-auth-modal');
    await expect(dlModal).toBeVisible();
    await expect(page.locator('#btn-dl-member-login')).toBeVisible();

    // 모달에서 비밀번호 입력으로도 해제 가능
    await page.fill('#dl-pw-input', '9999');
    page.once('dialog', d => d.accept());
    await dlModal.locator('button:has-text("확인")').click();
    await expect(page.locator('.nk-file-dl-btn').first()).toContainText('다운로드');

    // 새로고침 후 모달에서 승인 회원 로그인으로 해제
    await page.goto('/view.html?id=201');
    await expect(page.locator('.nk-file-dl-btn').first()).toContainText('🔒 제한됨');
    await page.locator('.nk-file-dl-btn').first().click();
    await page.click('#btn-dl-member-login');
    await page.fill('#nk-member-phone', '01012345678');
    await page.fill('#nk-member-pin', '1234');
    await page.click('#nk-member-login-submit');

    await expect(page.locator('.nk-file-dl-btn').first()).toContainText('다운로드');
    await expect(page.locator('.nk-file-preview-btn').first()).toBeVisible();
  });

  test('본인 회원 비밀글 무비밀번호 열람·삭제 및 타인 회원 글 차단', async ({ page }) => {
    await setupRoutes(page, { posts: SAMPLE_POSTS });

    // 타인 회원 공개 글: 수정/삭제 버튼 숨김
    await page.goto('/view.html?id=203');
    await expect(page.locator('#v-content')).toContainText('타인 공개 문의입니다.');
    await expect(page.locator('#author-actions-area')).toBeHidden();

    // 타인 회원 비밀 글: 비밀번호 입력창 대신 로그인 안내
    await page.goto('/view.html?id=204');
    await expect(page.locator('#secret-lock-box')).toBeVisible();
    await expect(page.locator('#secret-lock-box')).toContainText('작성자 회원 계정으로 로그인해야 열람할 수 있는 비밀글입니다.');
    await expect(page.locator('#secret-pw-input')).toBeHidden();
    await expect(page.locator('#btn-secret-member-login')).toBeVisible();

    // 본인 회원 비밀 글: 로그인 후 바로 열람 및 무비밀번호 삭제
    await page.addInitScript(t => localStorage.setItem('nk-order-token', t), APPROVED_MEMBER.token);
    await page.goto('/view.html?id=202');
    await expect(page.locator('#v-content')).toContainText('내 비밀 문의 본문입니다.');
    await expect(page.locator('#author-actions-area')).toBeVisible();

    page.on('dialog', d => d.accept());
    await page.click('#btn-post-delete');
    await page.waitForURL(/notice/);
    const delCall = await page.evaluate(() => window.__NK_GET_RPC_LOG().find(c => c.name === 'nk_delete_qna_post'));
    expect(delCall?.args?.p_member_token).toBe(APPROVED_MEMBER.token);
  });

  test('nk_get_public_post 실패 폴백 시 승인 회원이어도 dl_unlocked는 잠금 유지(fail-closed)', async ({ page }) => {
    await setupRoutes(page, { posts: SAMPLE_POSTS, failGetPublicPost: true });
    await page.addInitScript(t => localStorage.setItem('nk-order-token', t), APPROVED_MEMBER.token);
    await page.goto('/view.html?id=201');

    await expect(page.locator('.nk-file-dl-btn').first()).toContainText('🔒 제한됨');
  });

  test('QnA 내 글 필터 활성 상태에서 nk_list_board_posts 실패 시 타인 글로 폴백하지 않음', async ({ page }) => {
    await setupRoutes(page, { posts: SAMPLE_POSTS, failListBoardPosts: true });
    await page.addInitScript(t => localStorage.setItem('nk-order-token', t), APPROVED_MEMBER.token);
    await page.goto('/notice.html#qna');

    await page.click('#btn-my-posts-mode');
    await expect(page.locator('.board-list-row')).toHaveCount(0);
    await expect(page.locator('#board-list-wrapper')).toContainText('불러오지 못했습니다');
  });
});

test.describe('문의글 작성·수정 회원 연동', () => {
  const MEMBER_POST = {
    id: 301, title: '기존 회원 문의 제목', category: 'qna', link_url: '해바라기어린이집 (김원장)',
    content: '<p>기존 본문 내용</p>', member_id: APPROVED_MEMBER.id, password: null,
    is_visible: true, is_draft: false, is_secret: true, is_notice: false,
    download_count: 0, created_at: '2026-12-15T00:00:00Z'
  };

  test('승인 회원 신규 작성 시 작성자 자동 입력, 비밀번호 숨김, p_member_token 전달', async ({ page }) => {
    await setupRoutes(page, { posts: [MEMBER_POST] });
    await page.addInitScript(t => localStorage.setItem('nk-order-token', t), APPROVED_MEMBER.token);
    await page.goto('/write.html#qna');

    await expect(page.locator('#write-member-banner')).toBeVisible();
    await expect(page.locator('#write-member-banner')).toContainText('해바라기어린이집 회원 계정으로 작성됩니다.');
    await expect(page.locator('#write-link')).toHaveValue('해바라기어린이집 (김원장)');
    await expect(page.locator('#write-password-group')).toBeHidden();

    await page.fill('#write-title', '회원 새 문의글');
    await page.locator('.ql-editor').fill('문의 내용입니다.');
    page.on('dialog', d => d.accept());
    await page.click('button[onclick="submitPost()"]');
    await page.waitForURL(/notice/);

    const createCall = await page.evaluate(() => window.__NK_GET_RPC_LOG().find(c => c.name === 'nk_create_qna_post'));
    expect(createCall?.args?.p_member_token).toBe(APPROVED_MEMBER.token);
    expect(createCall?.args?.p_password).toBe('');
  });

  test('본인 회원 글 수정 시 비밀번호 프롬프트 없이 로드 및 저장', async ({ page }) => {
    await setupRoutes(page, { posts: [MEMBER_POST] });
    await page.addInitScript(t => localStorage.setItem('nk-order-token', t), APPROVED_MEMBER.token);
    await page.goto('/write.html?edit=301#qna');

    await expect(page.locator('#write-title')).toHaveValue('기존 회원 문의 제목');
    await expect(page.locator('#write-password-group')).toBeHidden();

    await page.fill('#write-title', '수정된 회원 문의 제목');
    page.on('dialog', d => d.accept());
    await page.click('button[onclick="submitPost()"]');
    await page.waitForURL(/notice/);

    const updateCall = await page.evaluate(() => window.__NK_GET_RPC_LOG().find(c => c.name === 'nk_update_qna_post'));
    expect(updateCall?.args?.p_member_token).toBe(APPROVED_MEMBER.token);
    expect(updateCall?.args?.p_title).toBe('수정된 회원 문의 제목');
  });

  test('작성 중 세션 만료(NK_MEMBER_SESSION_INVALID) 시 본문 유지 및 재로그인 모달 오픈', async ({ page }) => {
    await setupRoutes(page, { posts: [MEMBER_POST], forceSessionInvalidOnWrite: true });
    await page.addInitScript(t => localStorage.setItem('nk-order-token', t), APPROVED_MEMBER.token);
    await page.goto('/write.html#qna');

    await expect(page.locator('#write-member-banner')).toBeVisible();
    await page.fill('#write-title', '유지되어야 할 제목');
    await page.locator('.ql-editor').fill('유지되어야 할 본문');
    await page.click('button[onclick="submitPost()"]');

    await expect(page.locator('#nk-member-login-modal')).toBeVisible();
    await expect(page.locator('#write-title')).toHaveValue('유지되어야 할 제목');
    await expect(page.locator('.ql-editor')).toContainText('유지되어야 할 본문');
  });
});

test.describe('견적 요청서 회원 연동', () => {
  const PROPOSAL_POSTS = [
    {
      id: 401, title: '쏙쏙 한글 프로그램', category: 'korean', link_url: '관리자',
      content: '<p>한글 프로그램</p>', is_visible: true, is_draft: false, video_url: '', order_num: 1,
      created_at: '2026-12-01T00:00:00Z'
    }
  ];

  test('과거 NKOrgProfile보다 승인 회원 정보 우선 적용, 기억하기 스킵, 무비밀번호 접수·수정 재진입', async ({ page }) => {
    await setupRoutes(page, { posts: PROPOSAL_POSTS });
    await page.addInitScript(t => {
      localStorage.setItem('nk_org_profile_v1', JSON.stringify({
        wonName: '옛날어린이집', manager: '박옛날', phone: '010-9999-9999', email: 'old@example.kr', region: '파주'
      }));
      localStorage.setItem('nk-order-token', t);
    }, APPROVED_MEMBER.token);

    await page.goto('/proposal.html?pickIds=401&pickCat=korean');

    await expect(page.locator('#proposal-member-banner')).toBeVisible();
    await expect(page.locator('#proposal-won-name')).toHaveValue('해바라기어린이집');
    await expect(page.locator('#proposal-phone')).toHaveValue('010-1234-5678');
    await expect(page.locator('#nk-org-remember-bar')).toBeHidden();
    await expect(page.locator('#proposal-pw-fields')).toBeHidden();
    await expect(page.locator('#proposal-member-pw-note')).toBeVisible();

    // 사용자가 직접 수정한 원명은 auth-change 재발생 시에도 덮어쓰지 않음
    await page.fill('#proposal-won-name', '해바라기 분원');
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('nk-member-auth-change', { detail: { member: window.NKMemberAuth.getMember() } })));
    await expect(page.locator('#proposal-won-name')).toHaveValue('해바라기 분원');

    await page.check('#nk-privacy-agree');
    await page.click('#btn-proposal-submit');
    await expect(page.locator('#proposal-receipt-area')).toBeVisible();

    const createCall = await page.evaluate(() => window.__NK_GET_RPC_LOG().find(c => c.name === 'nk_create_proposal_request'));
    expect(createCall?.args?.p_member_token).toBe(APPROVED_MEMBER.token);
    expect(createCall?.args?.p_password).toBe('');

    // 공용 PC 보호: NKOrgProfile에 회원 정보가 새로 저장되지 않음
    const savedOrg = await page.evaluate(() => JSON.parse(localStorage.getItem('nk_org_profile_v1') || '{}'));
    expect(savedOrg.wonName).toBe('옛날어린이집');
    expect(savedOrg.phone).toBe('010-9999-9999');

    // 영수증에서 비밀번호 없이 바로 수정 모드 진입
    await page.click('#btn-edit-this-proposal');
    await expect(page.locator('#proposal-edit-banner')).toBeVisible();
    await expect(page.locator('#proposal-pw-fields')).toBeHidden();
  });

  test('내 견적 요청 조회·수정 탭에서 회원 견적 자동 조회 및 무비밀번호 수정 저장', async ({ page }) => {
    const existingProposal = {
      id: 701, receipt_code: 'NKQ-20261224-MEM1', won_name: '해바라기어린이집', manager_name: '김원장',
      phone: '010-1234-5678', email: 'sun@example.kr', region: '김포', visit_date: null,
      items_text: '[한글] 쏙쏙 한글 프로그램', item_post_ids: [401], inquiry: '초기 문의',
      status: '접수', revision_count: 0, member_id: APPROVED_MEMBER.id,
      created_at: '2026-12-20T00:00:00Z', updated_at: '2026-12-20T00:00:00Z'
    };
    await setupRoutes(page, { posts: PROPOSAL_POSTS, proposals: [existingProposal] });
    await page.addInitScript(t => localStorage.setItem('nk-order-token', t), APPROVED_MEMBER.token);
    await page.goto('/proposal.html?mode=lookup');

    await expect(page.locator('#proposal-member-lookup-section')).toBeVisible();
    await expect(page.locator('#proposal-member-results')).toContainText('NKQ-20261224-MEM1');

    await page.locator('#proposal-member-results button:has-text("내용 수정하기")').click();
    await expect(page.locator('#proposal-edit-banner')).toBeVisible();
    await page.fill('#proposal-inquiry', '수정된 견적 문의');
    await page.click('#btn-proposal-submit');
    await expect(page.locator('#proposal-receipt-area')).toBeVisible();

    const updateCall = await page.evaluate(() => window.__NK_GET_RPC_LOG().find(c => c.name === 'nk_update_proposal_request'));
    expect(updateCall?.args?.p_member_token).toBe(APPROVED_MEMBER.token);
    expect(updateCall?.args?.p_inquiry).toBe('수정된 견적 문의');
  });

  test('견적 제출 중 세션 만료(NK_MEMBER_SESSION_INVALID) 시 입력값과 선택 항목 유지 및 재로그인 후 제출 버튼 재활성화', async ({ page }) => {
    await setupRoutes(page, { posts: PROPOSAL_POSTS, forceSessionInvalidOnWrite: true });
    await page.addInitScript(t => localStorage.setItem('nk-order-token', t), APPROVED_MEMBER.token);
    await page.goto('/proposal.html?pickIds=401&pickCat=korean');

    await expect(page.locator('#proposal-member-banner')).toBeVisible();
    await page.fill('#proposal-inquiry', '유지될 견적 비고');
    await page.check('#nk-privacy-agree');
    await page.click('#btn-proposal-submit');

    await expect(page.locator('#nk-member-login-modal')).toBeVisible();
    await expect(page.locator('#proposal-inquiry')).toHaveValue('유지될 견적 비고');
    await expect(page.locator('#proposalForm input[name="items"][data-post-id="401"]')).toBeChecked();
    await expect(page.locator('#btn-proposal-submit')).toBeEnabled();
    await expect(page.locator('#btn-proposal-submit')).toHaveText('견적 요청하기');
  });

  test('회원 이메일이 비어 있으면 이전 NKOrgProfile 이메일을 덮어쓰고, 로그아웃 시 자동 입력 정보와 회원 수정 모드를 초기화', async ({ page }) => {
    const noEmailMember = { ...APPROVED_MEMBER, email: '' };
    await setupRoutes(page, { members: [noEmailMember], posts: PROPOSAL_POSTS });
    await page.addInitScript(t => {
      localStorage.setItem('nk_org_profile_v1', JSON.stringify({
        wonName: '옛날어린이집', manager: '박옛날', phone: '010-9999-9999', email: 'old@example.kr', region: '파주'
      }));
      localStorage.setItem('nk-order-token', t);
    }, APPROVED_MEMBER.token);

    await page.goto('/proposal.html?pickIds=401&pickCat=korean');
    await expect(page.locator('#proposal-won-name')).toHaveValue('해바라기어린이집');
    await expect(page.locator('#proposal-email')).toHaveValue('');

    await page.click('#nkMemberAuthBtn');
    await page.click('#nkMemberLogoutBtn');
    await expect(page.locator('#proposal-won-name')).toHaveValue('');
    await expect(page.locator('#proposal-phone')).toHaveValue('');
    await expect(page.locator('#nk-org-remember-bar')).toBeVisible();
  });
});

test.describe('문의사항 삭제 후 목록 즉시 반영 (bfcache / 최근·찜 정리)', () => {
  test('문의사항 목록에서 글 진입 후 삭제 시 목록에서 즉시 사라지고 최근·찜 기록도 정리됨', async ({ page }) => {
    const initialPosts = [
      {
        id: 801, title: '삭제 테스트 문의글', category: 'qna', link_url: '해바라기어린이집 (김원장)',
        content: '<p>곧 삭제될 문의글입니다.</p>', member_id: APPROVED_MEMBER.id, password: null,
        is_visible: true, is_draft: false, is_secret: false, is_notice: false,
        download_count: 0, created_at: '2026-12-27T00:00:00Z'
      }
    ];
    // 페이지 이동 간 삭제 상태가 유지되도록 sessionStorage 기반 상태 공유 (최초 1회만 초기화)
    await page.addInitScript(({ token, posts }) => {
      if (!sessionStorage.getItem('__nk_test_inited')) {
        sessionStorage.setItem('__nk_test_inited', '1');
        localStorage.setItem('nk-order-token', token);
        localStorage.setItem('nk_scraps', JSON.stringify([801]));
        sessionStorage.setItem('__nk_test_posts', JSON.stringify(posts));
      }
    }, { token: APPROVED_MEMBER.token, posts: initialPosts });

    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.hostname === 'cdn.jsdelivr.net' && url.pathname.includes('supabase-js')) {
        const baseScript = buildMockSupabaseScript({ posts: initialPosts });
        const statefulPatch = `
          (() => {
            const syncLoad = () => {
              try {
                const raw = sessionStorage.getItem('__nk_test_posts');
                if (raw) window.__NK_TEST_DB.total_posts = JSON.parse(raw);
              } catch (_) {}
            };
            const syncSave = () => {
              try { sessionStorage.setItem('__nk_test_posts', JSON.stringify(window.__NK_TEST_DB.total_posts)); } catch (_) {}
            };
            syncLoad();
            const origCreateClient = window.supabase.createClient;
            window.supabase.createClient = function (...args) {
              const client = origCreateClient.apply(this, args);
              const origRpc = client.rpc;
              client.rpc = async function (name, rpcArgs) {
                syncLoad();
                const res = await origRpc.call(this, name, rpcArgs);
                syncSave();
                return res;
              };
              return client;
            };
          })();
        `;
        return route.fulfill({ contentType: 'application/javascript', body: baseScript + '\n' + statefulPatch });
      }
      if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
        return route.fulfill({ contentType: 'text/css', body: '' });
      }
      if (url.hostname === '127.0.0.1' || url.hostname === 'localhost') {
        return route.continue();
      }
      return route.abort();
    });

    // 1) 문의사항 목록 진입 및 글 클릭 → view?id=801 이동
    await page.goto('/notice.html#qna');
    await expect(page.locator('.board-list-row')).toHaveCount(1);
    await expect(page.locator('.board-list-row')).toContainText('삭제 테스트 문의글');

    await page.locator('.board-list-row a[data-post-id="801"]').click();
    await page.waitForURL(/view\?id=801/);
    await expect(page.locator('#v-title')).toContainText('삭제 테스트 문의글');

    // view에서 삭제 시 history.back() 대신 목록 직접 이동이 호출되는지 감시
    await page.evaluate(() => {
      sessionStorage.removeItem('__nk_back_called');
      const origBack = history.back.bind(history);
      history.back = () => { sessionStorage.setItem('__nk_back_called', '1'); return origBack(); };
    });

    page.on('dialog', d => d.accept());
    await page.click('#btn-post-delete');
    await page.waitForURL(/notice/);

    expect(await page.evaluate(() => sessionStorage.getItem('__nk_back_called'))).toBeNull();

    // 삭제된 글이 목록에서 즉시 사라져야 함
    await expect(page.locator('.board-list-row')).toHaveCount(0);
    await expect(page.locator('#board-list-wrapper')).toContainText('등록되거나 조건에 맞는 글이 없습니다.');

    // 최근 본 글 / 찜 목록에서도 삭제된 글 ID(801)가 정리되어야 함
    const storageState = await page.evaluate(() => ({
      recent: JSON.parse(localStorage.getItem('nk_recent') || '[]').map(String),
      scraps: JSON.parse(localStorage.getItem('nk_scraps') || '[]').map(String)
    }));
    expect(storageState.recent).not.toContain('801');
    expect(storageState.scraps).not.toContain('801');
    await expect(page.locator('#btn-recent-mode')).toContainText('최근 (0)');
    await expect(page.locator('#btn-scrap-mode')).toContainText('찜 (0)');
  });

  test('bfcache(pageshow persisted) 복원 시 문의사항 목록을 서버에서 재조회해 삭제된 글을 제거함', async ({ page }) => {
    const post = {
      id: 802, title: 'bfcache 테스트 문의글', category: 'qna', link_url: '김원장',
      content: '<p>본문</p>', password: '1234',
      is_visible: true, is_draft: false, is_secret: false, is_notice: false,
      download_count: 0, created_at: '2026-12-27T00:00:00Z'
    };
    await setupRoutes(page, { posts: [post] });
    await page.goto('/notice.html#qna');
    await expect(page.locator('.board-list-row')).toHaveCount(1);
    await expect(page.locator('.board-list-row')).toContainText('bfcache 테스트 문의글');

    // 서버 DB에서 해당 글이 삭제된 뒤 브라우저가 bfcache(pageshow persisted=true)로 목록을 복원한 상황 시뮬레이션
    await page.evaluate(() => {
      window.__NK_TEST_DB.total_posts = [];
      const evt = new PageTransitionEvent('pageshow', { persisted: true });
      window.dispatchEvent(evt);
    });

    await expect(page.locator('.board-list-row')).toHaveCount(0);
    await expect(page.locator('#board-list-wrapper')).toContainText('등록되거나 조건에 맞는 글이 없습니다.');
  });
});

test.describe('관리자 로그인 시 문의글 직접 답변', () => {
  const ADMIN_REPLY_POSTS = [
    {
      id: 851, title: '비밀 문의글 테스트', category: 'qna', link_url: '무지개어린이집',
      content: '<p>교재 견적과 배송 일정이 궁금합니다.</p>', password: '4321',
      is_visible: true, is_draft: false, is_secret: true, is_notice: false,
      download_count: 0, created_at: '2026-12-27T01:00:00Z'
    },
    {
      id: 852, title: '[과학] 도대체과학연구소 OT자료', category: 'reference', link_url: '관리자',
      content: '<p>자료 안내</p>', password: '',
      is_visible: true, is_draft: false, is_secret: false, is_notice: false,
      download_count: 3, created_at: '2026-12-27T02:00:00Z'
    }
  ];

  test('localStorage에 관리자 세션이 저장되어 있으면 공개 페이지에서도 localStorage 스토리지를 선택함', async ({ page }) => {
    await setupRoutes(page, { posts: ADMIN_REPLY_POSTS, adminSignedIn: true });
    await page.addInitScript(() => {
      localStorage.setItem('newkids_admin_auto_login', 'true');
      localStorage.setItem('sb-jmdyqdckclgfyimqpqce-auth-token', JSON.stringify({ access_token: 'adm-token', user: { id: 'adm' } }));
    });
    await page.goto('/view.html?id=851');

    const pickedLocal = await page.evaluate(() => window.__nkResolveSupabaseAuthStorage() === window.localStorage);
    expect(pickedLocal).toBe(true);
  });

  test('관리자 로그인 상태에서 문의글(비밀글 포함)에 들어가면 비밀번호 없이 바로 답변 작성·삭제 가능', async ({ page }) => {
    await setupRoutes(page, { posts: ADMIN_REPLY_POSTS, adminSignedIn: true });
    await page.goto('/view.html?id=851');

    // 관리자는 비밀 문의글도 비밀번호 입력 없이 즉시 본문 열람
    await expect(page.locator('#v-content')).toContainText('교재 견적과 배송 일정이 궁금합니다.');
    await expect(page.locator('#admin-reply-area')).toBeVisible();
    await expect(page.locator('#admin-reply-mode-badge')).toBeVisible();
    await expect(page.locator('#admin-reply-status-badge')).toHaveText('답변대기');
    await expect(page.locator('#admin-reply-form')).toBeVisible();

    // 답변 직접 등록
    await page.fill('#new-reply-input', '안녕하세요 원장님! 내일 오전 중으로 발송 예정입니다.');
    await page.click('#btn-submit-admin-reply');

    await expect(page.locator('#admin-reply-content')).toContainText('안녕하세요 원장님! 내일 오전 중으로 발송 예정입니다.');
    await expect(page.locator('#admin-reply-status-badge')).toHaveText('답변완료');
    await expect(page.locator('#new-reply-input')).toHaveValue('');

    // 등록한 답변 바로 삭제
    page.on('dialog', d => d.accept());
    await page.locator('#admin-reply-content button:has-text("삭제")').click();
    await expect(page.locator('#admin-reply-content')).toBeHidden();
    await expect(page.locator('#admin-reply-status-badge')).toHaveText('답변대기');
  });

  test('관리자 로그인 시에도 자료실 글에는 빈 답변 입력창이 표시되지 않고, 비로그인 사용자는 문의글 답변 폼을 볼 수 없음', async ({ page }) => {
    await setupRoutes(page, { posts: ADMIN_REPLY_POSTS, adminSignedIn: true });
    await page.goto('/view.html?id=852');
    await expect(page.locator('#v-title')).toContainText('도대체과학연구소');
    await expect(page.locator('#admin-reply-area')).toBeHidden();
    await expect(page.locator('#admin-reply-form')).toBeHidden();

    // 비로그인 사용자는 공개 문의글에서도 답변 폼 숨김
    const publicQna = { ...ADMIN_REPLY_POSTS[0], id: 853, is_secret: false };
    await setupRoutes(page, { posts: [publicQna], adminSignedIn: false });
    await page.goto('/view.html?id=853');
    await expect(page.locator('#v-content')).toContainText('교재 견적과 배송 일정이 궁금합니다.');
    await expect(page.locator('#admin-reply-form')).toBeHidden();
    await expect(page.locator('#admin-reply-area')).toBeHidden();
  });
});

test.describe('홈페이지 30초 간단 가입 · 등급 분리(방식 A) · 간편 샘플 · 우리 원 서랍', () => {
  const HOME_EDU_POSTS = [
    { id: 901, title: '톡톡 한글 플러스', category: 'korean', is_visible: true, is_draft: false, order_num: 1, created_at: '2026-12-20T01:00:00Z' },
    { id: 902, title: '한글 놀이방', category: 'korean', is_visible: true, is_draft: false, order_num: 2, created_at: '2026-12-19T01:00:00Z' },
    { id: 903, title: '두잉과학 탐구', category: 'korean', is_visible: true, is_draft: false, order_num: 3, created_at: '2026-12-18T01:00:00Z' },
    { id: 904, title: '펀잉글리쉬 스타터', category: 'korean', is_visible: true, is_draft: false, order_num: 4, created_at: '2026-12-17T01:00:00Z' }
  ];

  test('30초 간단 가입: 비밀번호 2회 확인·개인정보 동의 검증 후 비거래 원 즉시 승인 및 거래 원 전환 신청', async ({ page }) => {
    await setupRoutes(page, { posts: HOME_EDU_POSTS });
    await page.goto('/');

    // 상단 통합 회원 배너 버튼 클릭 → 가입 탭 열림
    await page.click('#btn-home-signup');
    const modal = page.locator('#nk-member-login-modal');
    await expect(modal).toBeVisible();
    await expect(page.locator('#nk-member-signup-form')).toBeVisible();

    await page.fill('#nk-signup-kg', '꽃잎어린이집');
    await page.fill('#nk-signup-name', '박원장');
    await page.fill('#nk-signup-phone', '01098765432');

    // 비밀번호 불일치 차단 확인
    await page.fill('#nk-signup-pin', '1234');
    await page.fill('#nk-signup-pin-confirm', '1235');
    await expect(page.locator('#nk-signup-pin-msg')).toContainText('비밀번호가 일치하지 않습니다');
    await page.click('#nk-member-signup-submit');
    await expect(modal).toBeVisible();

    // 비밀번호 일치 + 개인정보 미동의 차단 확인
    await page.fill('#nk-signup-pin-confirm', '1234');
    await expect(page.locator('#nk-signup-pin-msg')).toContainText('비밀번호가 일치합니다');
    await page.click('#nk-member-signup-submit');
    await expect(page.locator('#nk-member-signup-error')).toContainText('개인정보 수집·이용에 동의해 주세요.');
    await expect(modal).toBeVisible();

    // 개인정보 동의 후 제출 → 비거래 원 즉시 승인
    await page.check('#nk-signup-privacy');
    await page.click('#nk-member-signup-submit');
    await expect(modal).toBeHidden();
    await expect(page.locator('#nkMemberAuthBtn')).toContainText('꽃잎어린이집');

    // 우리 원 서랍 열고 거래 원 전환 신청
    await page.click('#nkMemberAuthBtn');
    const drawer = page.locator('#nk-member-drawer');
    await expect(drawer).toBeVisible();
    await expect(page.locator('#nk-drawer-tier-pill')).toContainText('비거래 회원');
    await page.click('#nk-drawer-req-client');
    await expect(page.locator('#nk-drawer-tier-pill')).toContainText('거래 원 확인 대기');
  });

  test('메인 페이지 교재 찜 동기화·비교표 인쇄 모달 확인 및 중복 샘플 섹션 제거 확인', async ({ page }) => {
    await setupRoutes(page, { posts: HOME_EDU_POSTS });
    await page.addInitScript(t => localStorage.setItem('nk-order-token', t), APPROVED_MEMBER.token);
    await page.goto('/');

    // 메인 페이지에는 별도 샘플 섹션(#m-sample-sec)이 노출되지 않음 (견적 요청 페이지에 통합)
    await expect(page.locator('#m-sample-sec')).toHaveCount(0);

    // 교재 찜 및 회의용 비교표 인쇄 모달 확인
    const firstScrap = page.locator('#m-edu-cards .m-edu-scrap-btn').first();
    await firstScrap.click();
    await expect(firstScrap).toContainText('찜됨');
    await page.click('#btn-home-edu-print');
    await expect(page.locator('#nk-compare-print-modal')).toBeVisible();
    await expect(page.locator('#nk-compare-print-body')).toContainText('해바라기어린이집');
  });

  test('견적 요청 페이지에서 견적 / 샘플 / 견적+샘플 함께 선택 및 접수(NKB-...) · 수정 유형 유지', async ({ page }) => {
    await setupRoutes(page, { posts: HOME_EDU_POSTS });
    await page.addInitScript(t => localStorage.setItem('nk-order-token', t), APPROVED_MEMBER.token);
    await page.goto('/proposal.html');

    // 기본: 견적 요청
    await expect(page.locator('#btn-proposal-submit')).toContainText('견적 요청하기');

    // 샘플 요청 선택 시 버튼 변경
    await page.click('#nk-req-type-group .nk-req-type-card[data-req-type="sample"]');
    await expect(page.locator('#btn-proposal-submit')).toContainText('샘플 요청하기');

    // 견적 + 샘플 함께 선택 시 버튼 변경
    await page.click('#nk-req-type-group .nk-req-type-card[data-req-type="both"]');
    await expect(page.locator('#btn-proposal-submit')).toContainText('견적 + 샘플 함께 요청하기');

    // 프로그램 1개 선택 후 제출
    await page.locator('#proposal-grid-area .sub-cat-header').first().click();
    await page.locator('#proposal-grid-area .proposal-item').first().click();
    await page.check('#nk-privacy-agree');
    await page.click('#btn-proposal-submit');

    await expect(page.locator('#proposal-receipt-area')).toBeVisible();
    await expect(page.locator('#proposal-receipt-area')).toContainText('견적 + 샘플 요청이 접수되었습니다!');
    await expect(page.locator('#proposal-receipt-area')).toContainText('NKB-');

    const createCall = await page.evaluate(() => window.__NK_RPC_LOG.find(c => c.name === 'nk_create_proposal_request'));
    expect(createCall.args.p_request_type).toBe('both');

    // 다시 수정하기 진입 시 both 선택 유지 확인
    await page.click('#btn-edit-this-proposal');
    await expect(page.locator('#nk-req-type-group input[value="both"]')).toBeChecked();
  });

  test('비회원은 견적 요청 페이지에서 샘플/견적+샘플 카드가 잠기고 클릭 시 30초 간단 가입 모달이 열림', async ({ page }) => {
    await setupRoutes(page, { posts: HOME_EDU_POSTS });
    await page.goto('/proposal.html');

    await expect(page.locator('#nk-req-type-group .nk-req-type-card[data-req-type="sample"]')).toHaveClass(/is-member-locked/);
    await expect(page.locator('#nk-req-type-group .nk-req-type-card[data-req-type="both"]')).toHaveClass(/is-member-locked/);
    await expect(page.locator('#nk-req-member-note')).toBeVisible();

    // 잠긴 샘플 요청 클릭 시 가입 모달 오픈 및 견적 요청 선택 유지
    await page.click('#nk-req-type-group .nk-req-type-card[data-req-type="sample"]');
    await expect(page.locator('#nk-member-login-modal')).toBeVisible();
    await expect(page.locator('#nk-member-signup-form')).toBeVisible();
    await expect(page.locator('#nk-req-type-group input[value="proposal"]')).toBeChecked();
  });
});

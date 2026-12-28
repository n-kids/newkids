/* notice.html controller. No global page functions or inline event handlers. */
(() => {
    'use strict';
    if (!document.body.classList.contains('board-page')) return;
    const $ = id => document.getElementById(id);
    const pageSize = 10;
    const list = $('board-list-wrapper');
    const more = $('load-more-box');
    const modal = $('download-guide-modal');
    let categories = [];
    let category = '';
    let keyword = '';
    let mode = '';
    let mineOnly = false;
    let page = 1;
    let generation = 0;
    let tagGeneration = 0;
    let tagsExpanded = false;
    let busy = false;
    let ready = false;
    let returnFocus = null;

    function node(tag, className, text) {
        const el = document.createElement(tag);
        if (className) el.className = className;
        if (text !== undefined) el.textContent = text;
        return el;
    }
    function readIds(key) {
        try {
            const value = JSON.parse(localStorage.getItem(key) || '[]');
            return Array.isArray(value) ? [...new Set(value.filter(id => typeof id === 'number' || typeof id === 'string').map(String))] : [];
        } catch (_) { return []; }
    }
    function saveIds(key, ids) {
        try {
            localStorage.setItem(key, JSON.stringify(ids.map(id => /^\d+$/.test(String(id)) && Number.isSafeInteger(Number(id)) ? Number(id) : id)));
            return true;
        } catch (_) { alert('브라우저 저장 공간에 기록을 저장할 수 없습니다.'); return false; }
    }
    function message(text) { list.replaceChildren(node('p', 'board-state', text)); }
    function isApprovedMember() {
        return Boolean(window.NKMemberAuth && typeof window.NKMemberAuth.isApproved === 'function' && window.NKMemberAuth.isApproved());
    }
    function isClientMember() {
        return Boolean(window.NKMemberAuth && typeof window.NKMemberAuth.isClient === 'function' && window.NKMemberAuth.isClient());
    }
    function isClientPendingMember() {
        return Boolean(window.NKMemberAuth && typeof window.NKMemberAuth.isClientPending === 'function' && window.NKMemberAuth.isClientPending());
    }
    function syncReferenceAuthPanel() {
        const statusText = $('ref-auth-status-text');
        const loginBtn = $('btn-ref-member-login');
        const joinLink = $('btn-ref-app-join');
        const member = isApprovedMember() ? window.NKMemberAuth.getMember() : null;
        if (statusText) {
            if (member && isClientMember()) {
                statusText.textContent = `${member.kg} 회원님으로 로그인되어 제한 자료를 비밀번호 없이 다운로드할 수 있습니다. (거래 원 인증 완료)`;
            } else if (member && isClientPendingMember()) {
                statusText.textContent = `${member.kg} 거래 원 확인 대기 중입니다. 관리자 확인 완료 시 비밀번호 없이 다운로드할 수 있습니다. (안내받은 비밀번호 입력도 가능)`;
            } else if (member) {
                statusText.innerHTML = `<strong>${member.kg}</strong> 비거래 회원입니다. 거래 원 전환 승인 시 비밀번호 없이 모든 자료를 바로 다운로드할 수 있어요! (안내받은 비밀번호 입력도 가능)`;
            } else {
                statusText.innerHTML = '매번 비밀번호 입력하기 번거로우셨죠? 홈페이지에서 <strong>거래 원 30초 간단 가입</strong> 후 확인되면 비밀번호 없이 모든 자료를 바로 다운로드할 수 있어요! (안내받은 비밀번호 입력도 가능)';
            }
        }
        if (loginBtn) loginBtn.hidden = Boolean(member);
        if (joinLink) {
            if (!member) {
                joinLink.hidden = false;
                joinLink.textContent = '30초 간단 가입하기 →';
                joinLink.dataset.action = 'member-signup';
            } else if (!isClientMember() && !isClientPendingMember()) {
                joinLink.hidden = false;
                joinLink.textContent = '🔵 거래 원 전환 신청 →';
                joinLink.dataset.action = 'client-upgrade';
            } else {
                joinLink.hidden = true;
            }
        }
    }
    function syncButtons() {
        const scrapCount = readIds('nk_scraps').length;
        const recentCount = readIds('nk_recent').slice(0, 20).length;
        [['btn-scrap-mode', 'scraps', `⭐ 찜 (${scrapCount})`], ['btn-recent-mode', 'recent', `🕒 최근 (${recentCount})`]].forEach(([id, value, label]) => {
            const btn = $(id);
            if (!btn) return;
            const active = mode === value;
            btn.setAttribute('aria-pressed', String(active));
            btn.classList.toggle('active', active);
            btn.textContent = label;
        });
        const mineBtn = $('btn-my-posts-mode');
        if (mineBtn) {
            const showMine = category === 'qna' && isApprovedMember();
            mineBtn.hidden = !showMine;
            if (!showMine && mineOnly) mineOnly = false;
            mineBtn.setAttribute('aria-pressed', String(mineOnly));
            mineBtn.classList.toggle('active', mineOnly);
        }
        document.querySelectorAll('#hashtag-area button').forEach(button => button.classList.toggle('active', button.dataset.keyword === keyword));
        syncReferenceAuthPanel();
    }
    function cleanLabel(name) {
        return typeof window.nkCleanMenuName === 'function'
            ? window.nkCleanMenuName(name)
            : (String(name || '').replace(/^[^\p{L}\p{N}(]+/u, '').trim() || String(name || ''));
    }
    function renderCategoryTabs() {
        const bar = $('board-category-tabs');
        if (!bar) return;
        const frag = document.createDocumentFragment();
        categories.forEach(c => {
            const safeCode = typeof window.safeCategoryCode === 'function' ? window.safeCategoryCode(c.code) : String(c.code || '');
            if (!safeCode) return;
            const active = safeCode === category;
            const label = cleanLabel(c.name || safeCode);
            const tab = node('a', 'board-cat-tab' + (active ? ' is-active' : ''));
            tab.href = 'notice#' + safeCode;
            if (active) tab.setAttribute('aria-current', 'page');
            if (typeof window.nkMenuIcon === 'function') {
                const ic = node('span', 'nk-chip-icon');
                ic.setAttribute('aria-hidden', 'true');
                ic.innerHTML = window.nkMenuIcon(safeCode, { name: label, type: 'BOARD' });
                tab.appendChild(ic);
            }
            tab.appendChild(node('span', 'nk-chip-label', label));
            frag.appendChild(tab);
        });
        bar.replaceChildren(frag);
    }
    function updateHeader() {
        const info = categories.find(item => item.code === category);
        if (info) {
            const label = cleanLabel(info.name);
            $('board-title').textContent = label;
            $('board-desc').textContent = info.hero_desc || '뉴키즈의 게시판입니다.';
            document.title = '뉴키즈 - ' + label;
        }
        renderCategoryTabs();
        $('btn-user-write').hidden = category !== 'qna';
        const resource = category === 'reference';
        document.body.classList.toggle('is-resource-board', resource);
        $('reference-help-panel').hidden = !resource;
        $('mobile-resource-actions').hidden = !resource;
        syncReferenceAuthPanel();
    }
    function syncTagCollapse() {
        const area = $('hashtag-area');
        if (!area) return;
        const chips = [...area.querySelectorAll('button.hashtag-btn[data-action="tag"]')];
        const toggle = area.querySelector('button.hashtag-more-btn');
        const isMobile = window.matchMedia('(max-width: 768px)').matches;
        const limit = 7;
        if (!isMobile || chips.length <= limit) {
            chips.forEach(btn => { btn.hidden = false; });
            if (toggle) toggle.hidden = true;
            return;
        }
        const activeIdx = chips.findIndex(btn => btn.dataset.keyword === keyword);
        if (activeIdx >= limit) tagsExpanded = true;
        chips.forEach((btn, idx) => { btn.hidden = !tagsExpanded && idx >= limit; });
        if (toggle) {
            const hiddenCount = chips.length - limit;
            toggle.hidden = false;
            toggle.setAttribute('aria-expanded', String(tagsExpanded));
            toggle.textContent = tagsExpanded ? '접기 ▴' : `+${hiddenCount} 더보기 ▾`;
        }
    }
    async function tags() {
        const request = ++tagGeneration;
        const area = $('hashtag-area');
        area.replaceChildren();
        tagsExpanded = false;
        try {
            const nowIso = new Date().toISOString();
            const { data, error } = await window.sb.from('total_posts').select('title').eq('category', category).neq('is_visible', false).neq('is_draft', true).or(`publish_at.is.null,publish_at.lte.${nowIso}`);
            if (request !== tagGeneration || error) return;
            const values = new Set();
            (data || []).forEach(item => {
                const match = String(item.title || '').match(/\[(.*?)\]/);
                if (match) match[1].split(/[,-]/).forEach(value => { if (value.trim()) values.add(value.trim()); });
            });
            if (!values.size) return;
            ['', ...Array.from(values).sort()].forEach(value => {
                const button = node('button', 'hashtag-btn', value ? '#' + value : '전체');
                button.type = 'button'; button.dataset.action = 'tag'; button.dataset.keyword = value;
                area.appendChild(button);
            });
            if (values.size + 1 > 7) {
                const moreBtn = node('button', 'hashtag-btn hashtag-more-btn', '');
                moreBtn.type = 'button';
                moreBtn.dataset.action = 'tag-toggle';
                moreBtn.setAttribute('aria-expanded', 'false');
                area.appendChild(moreBtn);
            }
            syncButtons();
            syncTagCollapse();
        } catch (error) { console.error('태그 로드 오류:', error); }
    }
    function row(item, index, count, offset, answered, scraps) {
        const id = String(item.id);
        const pinned = item.is_notice === true;
        const isScrapped = scraps.includes(id);
        const el = node('div', 'board-list-row' + (pinned ? ' board-notice-row' : ''));
        const number = node('div', 'board-col-number');
        if (mode === 'recent' || mode === 'scraps') {
            const info = categories.find(c => c.code === item.category);
            number.appendChild(node('span', 'badge board-category', info ? cleanLabel(info.name) : item.category));
        } else if (pinned) number.appendChild(node('span', 'board-notice-label', '공지'));
        else number.textContent = Math.max(0, count - offset - index);
        let author = typeof item.link_url === 'string' ? item.link_url.trim() : '';
        if (item.category === 'notice' || category === 'notice' || !author || author === '익명' || /^https?:\/\//.test(author)) author = '관리자';
        const authorCell = node('div', 'board-col-author');
        authorCell.appendChild(node('span', 'badge board-author', author));
        const title = node('div', 'board-col-title');
        const star = node('button', 'scrap-btn' + (isScrapped ? ' is-scrapped' : ''), isScrapped ? '★' : '☆');
        star.type = 'button'; star.dataset.action = 'scrap'; star.dataset.id = id;
        star.setAttribute('aria-label', '찜하기: ' + String(item.title || ''));
        star.setAttribute('aria-pressed', String(isScrapped));
        title.appendChild(star);
        const link = node('a', 'board-post-link');
        link.href = 'view?id=' + encodeURIComponent(id); link.dataset.postId = id;
        if (author !== '관리자') link.appendChild(node('span', 'badge board-status ' + (answered.has(id) ? 'board-status-done' : 'board-status-wait'), answered.has(id) ? '답변완료' : '답변대기'));
        if (item.is_mine === true) link.appendChild(node('span', 'board-mine-badge', '내 글'));
        const prefix = String(item.is_secret) === 'true' ? '🔒 ' : '';
        link.appendChild(node('span', 'board-post-text', prefix + String(item.title || '')));
        title.appendChild(link);
        if (category === 'reference' || item.category === 'reference') {
            const prevBtn = node('button', 'board-ref-preview-btn', '👀 구성 미리보기');
            prevBtn.type = 'button';
            prevBtn.dataset.action = 'ref-preview';
            prevBtn.dataset.title = String(item.title || '');
            prevBtn.dataset.url = 'view?id=' + encodeURIComponent(id);
            prevBtn.style.cssText = 'margin-left:8px;padding:3px 9px;border-radius:999px;border:1px solid #cdd6e6;background:#f8faff;color:#172451;font-size:0.75rem;font-weight:700;cursor:pointer;white-space:nowrap;';
            title.appendChild(prevBtn);
        }
        const meta = node('div', 'board-col-meta');
        const date = new Date(item.created_at);
        meta.appendChild(node('span', 'board-date', Number.isNaN(date.getTime()) ? '' : date.toISOString().split('T')[0]));
        const dlCount = Number(item.download_count) || 0;
        if (category === 'reference' || item.category === 'reference' || dlCount > 0) {
            meta.appendChild(node('span', 'board-downloads', '📥 ' + dlCount));
        }
        el.append(number, authorCell, title, meta);
        return el;
    }
    async function load(nextPage = 1, append = false) {
        if (!ready || (append && busy)) return;
        const request = ++generation;
        busy = true; more.hidden = true; list.setAttribute('aria-busy', 'true');
        if (!append) message('데이터를 불러오는 중입니다...');
        try {
            const scraps = readIds('nk_scraps');
            const recent = readIds('nk_recent').slice(0, 20);
            if ((mode === 'scraps' && !scraps.length) || (mode === 'recent' && !recent.length)) {
                message(mode === 'scraps' ? '찜해둔 자료가 없습니다.' : '최근 본 자료가 없습니다.'); page = 1; return;
            }
            const offset = (nextPage - 1) * pageSize;
            const nowIso = new Date().toISOString();
            const toNumericIds = arr => arr.map(v => Number(v)).filter(v => Number.isSafeInteger(v));
            let data = null;
            let count = 0;
            const crossCategory = mode === 'recent' || mode === 'scraps';
            const memberToken = window.NKMemberAuth && typeof window.NKMemberAuth.getApprovedToken === 'function'
                ? window.NKMemberAuth.getApprovedToken()
                : null;
            const rpcRes = await window.sb.rpc('nk_list_board_posts', {
                p_category: crossCategory ? null : category,
                p_ids: mode === 'recent' ? toNumericIds(recent) : (mode === 'scraps' ? toNumericIds(scraps) : null),
                p_keyword: keyword || null,
                p_offset: mode === 'recent' ? 0 : offset,
                p_limit: mode === 'recent' ? 20 : pageSize,
                p_member_token: memberToken,
                p_mine_only: Boolean(mineOnly && !crossCategory)
            });
            if (request !== generation) return;
            if (!rpcRes.error && rpcRes.data && Array.isArray(rpcRes.data.data)) {
                data = rpcRes.data.data;
                count = Number(rpcRes.data.count) || 0;
            } else if (mineOnly && !crossCategory) {
                message('내 글 목록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.');
                return;
            } else {
                let query = window.sb.from('total_posts').select('id, title, category, created_at, link_url, is_secret, download_count, is_notice', { count: 'exact' }).neq('is_visible', false).neq('is_draft', true).or(`publish_at.is.null,publish_at.lte.${nowIso}`);
                query = crossCategory ? query.in('id', mode === 'recent' ? recent : scraps) : query.eq('category', category);
                if (keyword) query = query.ilike('title', '%' + keyword + '%');
                query = query.order('is_notice', { ascending: false, nullsFirst: false });
                query = category === 'reference' ? query.order('title', { ascending: true }).order('created_at', { ascending: false }) : query.order('created_at', { ascending: false });
                const result = await query.range(mode === 'recent' ? 0 : offset, mode === 'recent' ? 19 : offset + pageSize - 1);
                if (request !== generation) return;
                if (result.error) throw result.error;
                data = result.data || [];
                count = result.count || 0;
            }
            if (mode === 'recent') data = data.sort((a,b) => recent.indexOf(String(a.id)) - recent.indexOf(String(b.id))).slice(offset, offset + pageSize);
            if (!data.length) { if (!append) message('등록되거나 조건에 맞는 글이 없습니다.'); return; }
            const answered = new Set();
            const comments = await window.sb.from('post_comments').select('post_id').in('post_id', data.map(item => item.id));
            if (request !== generation) return;
            (comments.data || []).forEach(item => answered.add(String(item.post_id)));
            const fragment = document.createDocumentFragment();
            data.forEach((item,index) => fragment.appendChild(row(item,index,count,offset,answered,scraps)));
            if (!append) list.replaceChildren();
            list.appendChild(fragment); page = nextPage;
            more.hidden = count <= offset + pageSize;
        } catch (error) {
            if (request === generation) {
                console.error('게시판 로드 오류:', error);
                if (append) { more.hidden = false; alert('목록을 더 불러오지 못했습니다. 다시 시도해 주세요.'); }
                else message('데이터를 불러오지 못했습니다. 페이지를 새로고침해 주세요.');
            }
        } finally { if (request === generation) { busy = false; list.setAttribute('aria-busy', 'false'); } }
    }
    function selectCategory() {
        if (!ready) return;
        const code = location.hash.slice(1);
        const nextCat = categories.some(c => c.code === code) ? code : categories[0].code;
        if (category && category !== nextCat && window.scrollY > 80) window.scrollTo(0, 0);
        category = nextCat;
        mode = ''; mineOnly = false; keyword = ''; page = 1;
        updateHeader(); syncButtons(); tags(); load();
    }
    function guide(open) {
        if (open) { returnFocus = document.activeElement; modal.hidden = false; modal.querySelector('button').focus(); }
        else { modal.hidden = true; if (returnFocus && returnFocus.isConnected) returnFocus.focus(); }
    }
    async function share() {
        const data = { title: '뉴키즈 자료실', text: '뉴키즈 자료실에서 교육 자료를 확인해 보세요.', url: location.href };
        if (navigator.share) { try { await navigator.share(data); return; } catch (error) { if (error.name === 'AbortError') return; } }
        try { if (!navigator.clipboard || !window.isSecureContext) throw new Error('clipboard unavailable'); await navigator.clipboard.writeText(location.href); alert('자료실 주소를 복사했습니다.'); }
        catch (_) { prompt('아래 주소를 복사해 주세요.', location.href); }
    }
    document.addEventListener('click', event => {
        const joinAction = event.target.closest('a[data-action="member-signup"], a[data-action="client-upgrade"]');
        if (joinAction) {
            event.preventDefault();
            if (joinAction.dataset.action === 'client-upgrade') {
                if (window.NKMemberAuth && typeof window.NKMemberAuth.requestClientUpgrade === 'function') {
                    window.NKMemberAuth.requestClientUpgrade();
                }
            } else if (window.NKMemberAuth && typeof window.NKMemberAuth.openSignupModal === 'function') {
                window.NKMemberAuth.openSignupModal({ defaultTier: 'client', notice: '거래 원 선택 시 확인 후 자료실 전체를 비밀번호 없이 받으실 수 있습니다.' });
            }
            return;
        }
        const link = event.target.closest('a[data-post-id]');
        if (link) { const id = link.dataset.postId; saveIds('nk_recent', [id, ...readIds('nk_recent').filter(value => value !== id)].slice(0,20)); syncButtons(); return; }
        const button = event.target.closest('button[data-action]');
        if (!button) {
            const rowCard = event.target.closest('.board-list-row');
            if (rowCard && !event.target.closest('a, button')) {
                const postLink = rowCard.querySelector('a[data-post-id]');
                if (postLink) postLink.click();
            }
            return;
        }
        const action = button.dataset.action;
        if (action === 'ref-preview') {
            if (window.NKMemberAuth && typeof window.NKMemberAuth.openResourcePreviewModal === 'function') {
                window.NKMemberAuth.openResourcePreviewModal({ title: button.dataset.title, url: button.dataset.url });
            }
            return;
        }
        if (action === 'guide-open') { guide(true); return; }
        if (action === 'guide-close') { guide(false); return; }
        if (action === 'share') { share(); return; }
        if (action === 'member-login') {
            if (window.NKMemberAuth && typeof window.NKMemberAuth.openLoginModal === 'function') {
                window.NKMemberAuth.openLoginModal({ notice: '거래 회원으로 로그인하면 제한된 자료를 비밀번호 없이 내려받을 수 있습니다.' });
            }
            return;
        }
        if (!ready) return;
        if (action === 'write') location.href = 'write#' + encodeURIComponent(category);
        else if (action === 'mine') { mineOnly = !mineOnly; mode = ''; syncButtons(); load(); }
        else if (action === 'scraps' || action === 'recent') { mode = mode === action ? '' : action; if (mode) mineOnly = false; syncButtons(); load(); }
        else if (action === 'tag-toggle') { tagsExpanded = !tagsExpanded; syncTagCollapse(); }
        else if (action === 'tag') { keyword = button.dataset.keyword; syncButtons(); syncTagCollapse(); load(); }
        else if (action === 'more') load(page + 1, true);
        else if (action === 'scrap') {
            const id = button.dataset.id; const ids = readIds('nk_scraps'); const selected = !ids.includes(id);
            if (saveIds('nk_scraps', selected ? [...ids,id] : ids.filter(value => value !== id))) {
                button.textContent = selected ? '★' : '☆';
                button.classList.toggle('is-scrapped', selected);
                button.setAttribute('aria-pressed', String(selected));
                syncButtons();
                if (mode === 'scraps') load();
            }
        }
    });
    window.addEventListener('hashchange', selectCategory);
    window.addEventListener('resize', syncTagCollapse);
    window.addEventListener('pageshow', event => {
        if (!event.persisted || !ready) return;
        syncButtons();
        tags();
        load();
    });
    window.addEventListener('nk-member-auth-change', () => {
        if (!isApprovedMember()) mineOnly = false;
        syncButtons();
        if (ready) load();
    });
    document.addEventListener('keydown', event => {
        if (modal.hidden) return;
        if (event.key === 'Escape') guide(false);
        if (event.key === 'Tab') {
            const items = [...modal.querySelectorAll('button,a[href]')]; const first = items[0]; const last = items[items.length - 1];
            if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
            else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
        }
    });
    function start() {
        const deadline = Date.now() + 10000;
        const timer = setInterval(async () => {
            if (window.sb && Array.isArray(window.GLOBAL_CATEGORIES) && window.GLOBAL_CATEGORIES.length) {
                clearInterval(timer); categories = window.GLOBAL_CATEGORIES.filter(item => item.type === 'BOARD');
                if (!categories.length) { message('생성된 게시판이 없습니다.'); return; }
                try { await window.NKMemberAuthReady; } catch (_) {}
                ready = true; selectCategory();
            } else if (Date.now() >= deadline) { clearInterval(timer); message('게시판 초기화가 지연되고 있습니다. 페이지를 새로고침해 주세요.'); }
        }, 100);
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
    else start();
})();

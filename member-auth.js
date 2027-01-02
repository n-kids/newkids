/* 뉴키즈 통합 회원 공통 인증 · 30초 간단 가입 · 우리 원 서랍 · 클라우드 찜 동기화 모듈 */
(() => {
    'use strict';

    const TOKEN_KEY = 'nk-order-token';
    const SCRAP_KEY = 'nk_catalog_scraps_v1';
    const SEEN_REPLIES_KEY = 'nk_seen_qna_replies_v1';
    const USER_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7"/></svg>';

    let currentMember = null;   // 승인 완료('approved') 회원 정보 (prospect 또는 client)
    let initPromise = null;
    let refreshSeq = 0;
    let modalSuccessCallback = null;
    let toastTimer = null;
    let returnFocusEl = null;
    let drawerTab = 'qna';
    let drawerCache = { qna: [], proposals: [], scraps: [], loaded: false };
    let unreadReplyCount = 0;

    const digits = s => String(s || '').replace(/\D/g, '');
    const escapeHtml = s => typeof window.escapeHtml === 'function'
        ? window.escapeHtml(s)
        : String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

    function formatPhone(p) {
        const d = digits(p);
        if (d.startsWith('02')) {
            if (d.length < 3) return d;
            if (d.length < 6) return `${d.slice(0, 2)}-${d.slice(2)}`;
            return `${d.slice(0, 2)}-${d.slice(2, d.length - 4)}-${d.slice(-4)}`;
        }
        if (d.length === 11) return `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}`;
        if (d.length === 10) return `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
        if (d.length < 4) return d;
        if (d.length < 7) return `${d.slice(0, 3)}-${d.slice(3)}`;
        return `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7, 11)}`;
    }

    function formatShortDate(iso) {
        if (!iso) return '-';
        try {
            const d = new Date(iso);
            if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
            return new Intl.DateTimeFormat('ko-KR', {
                timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit'
            }).format(d);
        } catch (_) {
            return String(iso).slice(0, 10);
        }
    }

    function readStoredToken() {
        try { return localStorage.getItem(TOKEN_KEY) || null; } catch (_) { return null; }
    }

    function writeStoredToken(token) {
        try {
            if (token) localStorage.setItem(TOKEN_KEY, token);
            else localStorage.removeItem(TOKEN_KEY);
        } catch (_) {}
    }

    function readLocalScraps() {
        try {
            const raw = JSON.parse(localStorage.getItem(SCRAP_KEY) || '[]');
            return Array.isArray(raw) ? raw.filter(x => x && x.id).map(x => ({
                id: String(x.id),
                title: String(x.title || ''),
                cat: String(x.cat || x.category || '교재')
            })) : [];
        } catch (_) { return []; }
    }

    function writeLocalScraps(list) {
        try {
            const clean = (Array.isArray(list) ? list : []).slice(0, 50).map(x => ({
                id: String(x.id),
                title: String(x.title || ''),
                category: String(x.cat || x.category || '교재'),
                cat: String(x.cat || x.category || '교재')
            }));
            localStorage.setItem(SCRAP_KEY, JSON.stringify(clean));
        } catch (_) {}
    }

    function mergeScrapLists(a, b) {
        const map = new Map();
        [...(a || []), ...(b || [])].forEach(item => {
            if (!item || !item.id) return;
            const id = String(item.id);
            if (!map.has(id)) {
                map.set(id, { id, title: String(item.title || ''), cat: String(item.cat || item.category || '교재') });
            }
        });
        return Array.from(map.values()).slice(0, 50);
    }

    function readSeenReplies() {
        try {
            const raw = JSON.parse(localStorage.getItem(SEEN_REPLIES_KEY) || '{}');
            return (raw && typeof raw === 'object') ? raw : {};
        } catch (_) { return {}; }
    }

    function writeSeenReplies(map) {
        try { localStorage.setItem(SEEN_REPLIES_KEY, JSON.stringify(map || {})); } catch (_) {}
    }

    function getMemberTier(m = currentMember) {
        if (!m || m.status !== 'approved') return null;
        return m.member_tier === 'prospect' ? 'prospect' : 'client';
    }

    function isApproved() {
        return Boolean(currentMember && currentMember.status === 'approved');
    }

    function isClient() {
        return isApproved() && getMemberTier(currentMember) === 'client';
    }

    function isProspect() {
        return isApproved() && getMemberTier(currentMember) === 'prospect';
    }

    function isClientPending() {
        return isProspect() && Boolean(currentMember.client_requested);
    }

    async function pinHash(phone, pin) {
        const data = new TextEncoder().encode(`nk-order|${digits(phone)}|${pin}`);
        const buf = await crypto.subtle.digest('SHA-256', data);
        return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
    }

    function statusMessage(status) {
        if (status === 'pending') {
            return '관리자 승인 대기 중인 계정입니다. 승인 완료 후 홈페이지에서 이용하실 수 있습니다.';
        }
        if (status === 'rejected') {
            return '승인이 반려된 계정입니다. 뉴키즈 사무실(010-2333-2563)로 문의해 주세요.';
        }
        return '승인된 회원만 이용할 수 있습니다.';
    }

    function isSessionInvalidError(err) {
        const msg = String(err?.message || err || '');
        return /NK_MEMBER_SESSION_INVALID/i.test(msg);
    }

    function showToast(msg) {
        let el = document.getElementById('nk-member-toast');
        if (!el) {
            el = document.createElement('div');
            el.id = 'nk-member-toast';
            el.className = 'nk-member-toast';
            el.setAttribute('role', 'status');
            el.setAttribute('aria-live', 'polite');
            document.body.appendChild(el);
        }
        el.textContent = msg;
        el.hidden = false;
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => { el.hidden = true; }, 3400);
    }

    function emitChange() {
        syncUI();
        window.dispatchEvent(new CustomEvent('nk-member-auth-change', {
            detail: {
                member: currentMember,
                token: currentMember ? currentMember.token : null,
                tier: getMemberTier(currentMember)
            }
        }));
    }

    function waitForSupabase(timeoutMs = 8000) {
        if (window.sb && typeof window.sb.rpc === 'function') return Promise.resolve(window.sb);
        return new Promise(resolve => {
            const start = Date.now();
            const timer = setInterval(() => {
                if (window.sb && typeof window.sb.rpc === 'function') {
                    clearInterval(timer);
                    resolve(window.sb);
                } else if (Date.now() - start >= timeoutMs) {
                    clearInterval(timer);
                    resolve(null);
                }
            }, 50);
        });
    }

    async function syncScrapsToCloud(list) {
        if (!isApproved()) return list;
        const sb = await waitForSupabase(3000);
        if (!sb) return list;
        try {
            const { data, error } = await sb.rpc('nk_save_member_scraps', {
                p_token: currentMember.token,
                p_scraps: list
            });
            if (!error && Array.isArray(data)) {
                currentMember.scraps = data;
                writeLocalScraps(data);
                return data;
            }
        } catch (_) {}
        return list;
    }

    function getScraps() {
        const local = readLocalScraps();
        if (isApproved() && Array.isArray(currentMember.scraps)) {
            return mergeScrapLists(currentMember.scraps, local);
        }
        return local;
    }

    async function toggleScrap(item) {
        if (!item || !item.id) return getScraps();
        const cur = getScraps();
        const idStr = String(item.id);
        const exists = cur.some(x => String(x.id) === idStr);
        const next = exists
            ? cur.filter(x => String(x.id) !== idStr)
            : [{ id: idStr, title: String(item.title || ''), cat: String(item.cat || item.category || '교재') }, ...cur].slice(0, 50);
        writeLocalScraps(next);
        if (isApproved()) {
            currentMember.scraps = next;
            await syncScrapsToCloud(next);
        }
        window.dispatchEvent(new CustomEvent('nk-member-scraps-change', { detail: { scraps: next } }));
        if (document.getElementById('nk-member-drawer') && !document.getElementById('nk-member-drawer').hidden) {
            renderDrawerContent();
        }
        return next;
    }

    async function loadDrawerSummary(silent = false) {
        if (!isApproved()) {
            drawerCache = { qna: [], proposals: [], scraps: [], loaded: false };
            unreadReplyCount = 0;
            return drawerCache;
        }
        const sb = await waitForSupabase(3000);
        if (!sb) return drawerCache;
        try {
            const { data, error } = await sb.rpc('nk_member_drawer_summary', { p_token: currentMember.token });
            if (error || !data) return drawerCache;
            drawerCache = {
                qna: Array.isArray(data.qna) ? data.qna : [],
                proposals: Array.isArray(data.proposals) ? data.proposals : [],
                scraps: Array.isArray(data.scraps) ? data.scraps : [],
                loaded: true
            };
            const seen = readSeenReplies();
            unreadReplyCount = drawerCache.qna.filter(q => q.reply_count > 0 && q.latest_reply_at && seen[String(q.id)] !== q.latest_reply_at).length;
            syncUI();
            if (!silent && document.getElementById('nk-member-drawer') && !document.getElementById('nk-member-drawer').hidden) {
                renderDrawerContent();
            }
        } catch (_) {}
        return drawerCache;
    }

    async function refresh() {
        const seq = ++refreshSeq;
        const sb = await waitForSupabase();
        if (seq !== refreshSeq) return currentMember;
        const storedToken = readStoredToken();
        if (!sb || !storedToken) {
            const changed = Boolean(currentMember);
            currentMember = null;
            unreadReplyCount = 0;
            if (changed) emitChange();
            else syncUI();
            return null;
        }
        try {
            const { data, error } = await sb.rpc('nk_me', { p_token: storedToken });
            if (seq !== refreshSeq || readStoredToken() !== storedToken) return currentMember;
            if (error || !data) {
                const errMsg = String(error?.message || '');
                const isExplicitInvalidToken = /다시 로그인해 주세요|invalid input syntax for type uuid|PGRST202/i.test(errMsg) && !/Failed to fetch|NetworkError|timeout/i.test(errMsg);
                if (isExplicitInvalidToken) {
                    writeStoredToken(null);
                    currentMember = null;
                    unreadReplyCount = 0;
                    emitChange();
                } else {
                    currentMember = null;
                    syncUI();
                }
                return null;
            }
            if (data.status === 'approved') {
                currentMember = data;
                if (Array.isArray(data.scraps)) {
                    const merged = mergeScrapLists(data.scraps, readLocalScraps());
                    writeLocalScraps(merged);
                    currentMember.scraps = merged;
                }
                emitChange();
                loadDrawerSummary(true);
                return currentMember;
            }
            // pending / rejected 회원은 홈페이지에서 비로그인으로 취급하되 주문 앱 토큰은 보존
            currentMember = null;
            unreadReplyCount = 0;
            emitChange();
            return null;
        } catch (_) {
            if (seq !== refreshSeq) return currentMember;
            currentMember = null;
            syncUI();
            return null;
        }
    }

    function ready() {
        if (!initPromise) initPromise = refresh();
        return initPromise;
    }

    function logout(opts = {}) {
        refreshSeq++;
        writeStoredToken(null);
        currentMember = null;
        unreadReplyCount = 0;
        drawerCache = { qna: [], proposals: [], scraps: [], loaded: false };
        closePopover();
        closeDrawer();
        if (typeof window.closeMobileMenu === 'function') window.closeMobileMenu(false);
        emitChange();
        if (!opts.silent) showToast('로그아웃되었습니다. (주문 앱 세션은 유지됩니다)');
    }

    function handleSessionInvalid(opts = {}) {
        writeStoredToken(null);
        currentMember = null;
        unreadReplyCount = 0;
        closeDrawer();
        emitChange();
        openLoginModal({
            notice: opts.notice || '로그인 상태가 만료되었거나 승인 정보가 변경되었습니다. 다시 로그인해 주세요.',
            onSuccess: opts.onSuccess
        });
    }

    function closePopover() {
        const pop = document.getElementById('nkMemberPopover');
        const btn = document.getElementById('nkMemberAuthBtn');
        if (pop) pop.hidden = true;
        if (btn) btn.setAttribute('aria-expanded', 'false');
    }

    function syncUI() {
        const btn = document.getElementById('nkMemberAuthBtn');
        const pop = document.getElementById('nkMemberPopover');
        const drawerSlot = document.getElementById('nkMemberDrawerSlot');

        if (btn) {
            btn.classList.remove('is-logged-in', 'is-prospect', 'is-client-pending');
            if (isApproved()) {
                const badge = unreadReplyCount > 0 ? `<span class="nk-member-badge-dot" aria-label="새 답변 ${unreadReplyCount}건">${unreadReplyCount}</span>` : '';
                if (isClient()) {
                    btn.classList.add('is-logged-in');
                    btn.setAttribute('aria-label', `${currentMember.kg} 거래 회원 서랍 열기`);
                    btn.innerHTML = `<span class="nk-ma-label">🔵 ${escapeHtml(currentMember.kg || currentMember.name || '회원')}</span>${badge}`;
                } else if (isClientPending()) {
                    btn.classList.add('is-client-pending');
                    btn.setAttribute('aria-label', `${currentMember.kg} 거래 원 확인 대기 · 서랍 열기`);
                    btn.innerHTML = `<span class="nk-ma-label">⏳ ${escapeHtml(currentMember.kg || currentMember.name || '회원')}</span>${badge}`;
                } else {
                    btn.classList.add('is-prospect');
                    btn.setAttribute('aria-label', `${currentMember.kg} 비거래 회원 서랍 열기`);
                    btn.innerHTML = `<span class="nk-ma-label">🟢 ${escapeHtml(currentMember.kg || currentMember.name || '회원')}</span>${badge}`;
                }
            } else {
                btn.setAttribute('aria-label', '뉴키즈 회원 로그인 또는 30초 간단 가입');
                btn.setAttribute('aria-expanded', 'false');
                btn.innerHTML = `${USER_ICON}<span class="nk-ma-label">로그인</span>`;
            }
        }

        if (pop) {
            pop.hidden = true;
            pop.innerHTML = '';
        }

        if (drawerSlot) {
            if (isApproved()) {
                const tierLabel = isClient() ? '🔵 거래 회원' : (isClientPending() ? '⏳ 거래 확인 대기' : '🟢 비거래 회원');
                drawerSlot.innerHTML = `
                    <div class="nk-member-drawer-card">
                        <div class="nk-member-drawer-info">
                            <strong>${escapeHtml(currentMember.kg)}</strong>
                            <small>${escapeHtml(currentMember.name)} · ${tierLabel}</small>
                        </div>
                        <button type="button" class="nk-member-drawer-btn" data-nk-member-action="drawer">우리 원 서랍</button>
                    </div>`;
            } else {
                drawerSlot.innerHTML = `
                    <div class="nk-member-drawer-card">
                        <div class="nk-member-drawer-info">
                            <strong>뉴키즈 통합 회원</strong>
                            <small>30초 간단 가입 · 자료실 · 찜 동기화</small>
                        </div>
                        <button type="button" class="nk-member-drawer-btn" data-nk-member-action="login">로그인·가입</button>
                    </div>`;
            }
        }
    }

    // ===== 통합 로그인 / 30초 간단 가입 모달 =====
    function validateSignupPins(modal) {
        const p1 = modal.querySelector('#nk-signup-pin');
        const p2 = modal.querySelector('#nk-signup-pin-confirm');
        const msg = modal.querySelector('#nk-signup-pin-msg');
        if (!p1 || !p2 || !msg) return false;
        const v1 = String(p1.value || '');
        const v2 = String(p2.value || '');
        p1.classList.remove('is-err', 'is-ok');
        p2.classList.remove('is-err', 'is-ok');
        if (!v1 && !v2) { msg.hidden = true; return false; }
        if (!/^\d{4,6}$/.test(v1)) {
            p1.classList.add('is-err');
            msg.className = 'nk-member-pin-msg is-err';
            msg.textContent = '비밀번호는 숫자 4~6자리로 입력해 주세요.';
            msg.hidden = false;
            return false;
        }
        if (!v2) { msg.hidden = true; return false; }
        if (v1 !== v2) {
            p2.classList.add('is-err');
            msg.className = 'nk-member-pin-msg is-err';
            msg.textContent = '비밀번호가 일치하지 않습니다. 다시 확인해 주세요.';
            msg.hidden = false;
            return false;
        }
        p1.classList.add('is-ok');
        p2.classList.add('is-ok');
        msg.className = 'nk-member-pin-msg is-ok';
        msg.textContent = '✓ 비밀번호가 일치합니다.';
        msg.hidden = false;
        return true;
    }

    function syncSignupTierHint(modal) {
        const tier = modal.querySelector('.nk-member-tier-btn.is-active')?.dataset.tier || 'prospect';
        const hint = modal.querySelector('#nk-signup-tier-hint');
        const btn = modal.querySelector('#nk-member-signup-submit');
        if (!hint || !btn) return;
        if (tier === 'client') {
            hint.innerHTML = '<span class="nk-tier-dot is-client" aria-hidden="true"></span><span><strong>거래 원 신청</strong>: 일반 기능 즉시 이용 + 관리자 확인 후 <strong>자료실·주문앱</strong> 열림</span>';
            btn.textContent = '30초 간단 가입 · 거래 원 확인 신청';
        } else {
            hint.innerHTML = '<span class="nk-tier-dot is-prospect" aria-hidden="true"></span><span><strong>비거래 원 신청</strong>: 가입 즉시 자동 승인 · 찜·비교표·샘플·견적 바로 이용</span>';
            btn.textContent = '30초 간단 가입 · 바로 시작하기';
        }
    }

    function setAuthModalTab(modal, tab) {
        const isLogin = tab !== 'signup';
        modal.querySelector('#nk-auth-tab-login').classList.toggle('is-active', isLogin);
        modal.querySelector('#nk-auth-tab-signup').classList.toggle('is-active', !isLogin);
        modal.querySelector('#nk-member-login-form').hidden = !isLogin;
        modal.querySelector('#nk-member-signup-form').hidden = isLogin;
        modal.querySelector('#nk-member-login-title').textContent = isLogin ? '뉴키즈 통합 회원 로그인' : '30초 간단 회원 가입';
    }

    function ensureLoginModal() {
        let modal = document.getElementById('nk-member-login-modal');
        if (modal) return modal;

        modal = document.createElement('div');
        modal.id = 'nk-member-login-modal';
        modal.className = 'nk-member-modal-overlay is-sheet';
        modal.setAttribute('role', 'dialog');
        modal.setAttribute('aria-modal', 'true');
        modal.setAttribute('aria-labelledby', 'nk-member-login-title');
        modal.hidden = true;
        modal.innerHTML = `
            <div class="nk-member-modal-card is-sheet">
                <div class="nk-member-modal-top">
                    <div class="nk-sheet-handle" aria-hidden="true"></div>
                    <div class="nk-member-modal-head">
                        <h2 id="nk-member-login-title">뉴키즈 통합 회원 로그인</h2>
                        <button type="button" class="nk-member-modal-close" aria-label="로그인 창 닫기" data-nk-modal-close>×</button>
                    </div>
                    <div class="nk-member-modal-seg" role="tablist">
                        <button type="button" id="nk-auth-tab-login" class="is-active" data-nk-auth-tab="login">회원 로그인</button>
                        <button type="button" id="nk-auth-tab-signup" data-nk-auth-tab="signup">30초 간단 가입</button>
                    </div>
                    <p id="nk-member-login-notice" class="nk-member-modal-notice" hidden></p>
                </div>

                <div class="nk-member-modal-body">
                    <!-- 로그인 탭 -->
                    <form id="nk-member-login-form" class="nk-member-auth-form" novalidate>
                        <p class="nk-member-modal-desc">가입된 회원은 교재 찜 동기화, 간편 샘플 요청, 견적·문의 관리 및 (거래 원) 자료실 잠금 해제를 바로 이용하실 수 있습니다.</p>
                        <div class="nk-member-modal-field">
                            <label for="nk-member-phone">휴대폰 번호</label>
                            <input type="tel" id="nk-member-phone" name="memberPhone" placeholder="010-0000-0000" maxlength="13" autocomplete="username" inputmode="tel" enterkeyhint="next" required>
                        </div>
                        <div class="nk-member-modal-field">
                            <label for="nk-member-pin">비밀번호 (주문 앱 PIN)</label>
                            <input type="password" id="nk-member-pin" name="memberPin" placeholder="숫자 비밀번호 입력" maxlength="20" autocomplete="current-password" inputmode="numeric" enterkeyhint="done" required>
                        </div>
                        <p id="nk-member-login-error" class="nk-member-modal-error" role="alert" hidden></p>
                        <div class="nk-member-form-sticky-foot">
                            <button type="submit" id="nk-member-login-submit" class="nk-member-modal-submit">로그인</button>
                            <div class="nk-member-modal-foot">
                                아직 회원이 아니신가요? <button type="button" data-nk-auth-tab="signup" class="nk-member-foot-link">30초 간단 가입하기</button>
                            </div>
                        </div>
                    </form>

                    <!-- 30초 간단 가입 탭 (방식 A 하이브리드 + 비밀번호 2회 + 개인정보 동의) -->
                    <form id="nk-member-signup-form" class="nk-member-auth-form" novalidate hidden>
                        <div class="nk-member-modal-field">
                            <label>현재 뉴키즈 거래 여부</label>
                            <div class="nk-member-tier-grid">
                                <button type="button" class="nk-member-tier-btn is-active" data-tier="prospect">
                                    <strong><span class="nk-tier-dot is-prospect" aria-hidden="true"></span>아직 거래 전이에요</strong>
                                    <small>즉시 승인 · 찜/샘플/견적</small>
                                </button>
                                <button type="button" class="nk-member-tier-btn" data-tier="client">
                                    <strong><span class="nk-tier-dot is-client" aria-hidden="true"></span>현재 거래 원이에요</strong>
                                    <small>확인 후 자료실·주문앱</small>
                                </button>
                            </div>
                            <div id="nk-signup-tier-hint" class="nk-member-tier-hint"></div>
                        </div>
                        <div class="nk-member-modal-field">
                            <label>지역 선택</label>
                            <div class="nk-member-region-grid">
                                <button type="button" class="nk-member-region-btn is-active" data-region="김포">김포</button>
                                <button type="button" class="nk-member-region-btn" data-region="고양">고양</button>
                                <button type="button" class="nk-member-region-btn" data-region="파주">파주</button>
                                <button type="button" class="nk-member-region-btn" data-region="강화">강화</button>
                                <button type="button" class="nk-member-region-btn" data-region="기타">기타</button>
                            </div>
                        </div>
                        <div class="nk-member-field-row">
                            <div class="nk-member-modal-field">
                                <label for="nk-signup-kg">어린이집 / 유치원명</label>
                                <input type="text" id="nk-signup-kg" placeholder="예: 해바라기 어린이집" maxlength="120" enterkeyhint="next" required>
                            </div>
                            <div class="nk-member-modal-field">
                                <label for="nk-signup-name">담당자 성함·직책</label>
                                <input type="text" id="nk-signup-name" placeholder="예: 홍길동 원장" maxlength="80" enterkeyhint="next" required>
                            </div>
                        </div>
                        <div class="nk-member-modal-field">
                            <label for="nk-signup-phone">휴대폰 번호</label>
                            <input type="tel" id="nk-signup-phone" placeholder="010-0000-0000" maxlength="13" inputmode="tel" enterkeyhint="next" required>
                        </div>
                        <div class="nk-member-field-row nk-member-pin-row">
                            <div class="nk-member-modal-field">
                                <label for="nk-signup-pin">간편 비밀번호 <span class="nk-label-sub">(숫자 4~6)</span></label>
                                <input type="password" id="nk-signup-pin" placeholder="예: 1234" maxlength="6" inputmode="numeric" autocomplete="new-password" enterkeyhint="next" required>
                            </div>
                            <div class="nk-member-modal-field">
                                <label for="nk-signup-pin-confirm">비밀번호 확인</label>
                                <input type="password" id="nk-signup-pin-confirm" placeholder="한 번 더 입력" maxlength="6" inputmode="numeric" autocomplete="new-password" enterkeyhint="done" required>
                            </div>
                        </div>
                        <p id="nk-signup-pin-msg" class="nk-member-pin-msg" role="alert" aria-live="polite" hidden></p>

                        <div class="nk-member-privacy-box" id="nk-signup-privacy-box">
                            <div class="nk-member-privacy-top">
                                <label class="nk-member-privacy-check" for="nk-signup-privacy">
                                    <input type="checkbox" id="nk-signup-privacy" required>
                                    <span>[필수] 개인정보 수집·이용 동의</span>
                                </label>
                                <button type="button" class="nk-member-privacy-toggle" id="nk-signup-privacy-toggle" aria-expanded="false">내용 보기</button>
                            </div>
                            <div class="nk-member-privacy-detail" id="nk-signup-privacy-detail" hidden>
                                <p><strong>수집 항목:</strong> 지역, 어린이집·유치원명, 담당자 성함·직책, 휴대폰 번호</p>
                                <p><strong>수집·이용 목적:</strong> 회원 본인 확인, 찜·견적·문의 계정 연동, 간편 샘플 요청 접수, 거래 원 확인 시 자료실 및 주문앱 서비스 제공</p>
                                <p><strong>보유 및 이용 기간:</strong> 회원 탈퇴 요청 시 즉시 파기 (관계 법령에 따라 보존이 필요한 경우 해당 기간 동안 보관)</p>
                            </div>
                        </div>

                        <p id="nk-member-signup-error" class="nk-member-modal-error" role="alert" hidden></p>
                        <div class="nk-member-form-sticky-foot">
                            <button type="submit" id="nk-member-signup-submit" class="nk-member-modal-submit is-accent">30초 간단 가입 · 바로 시작하기</button>
                        </div>
                    </form>
                </div>
            </div>`;

        modal.addEventListener('click', e => {
            if (e.target === modal || e.target.closest('[data-nk-modal-close]')) { closeLoginModal(); return; }
            const tabBtn = e.target.closest('[data-nk-auth-tab]');
            if (tabBtn) {
                setAuthModalTab(modal, tabBtn.dataset.nkAuthTab);
                const body = modal.querySelector('.nk-member-modal-body');
                if (body) body.scrollTop = 0;
                return;
            }
            const tierBtn = e.target.closest('.nk-member-tier-btn');
            if (tierBtn) {
                modal.querySelectorAll('.nk-member-tier-btn').forEach(b => b.classList.toggle('is-active', b === tierBtn));
                syncSignupTierHint(modal);
                return;
            }
            const regBtn = e.target.closest('.nk-member-region-btn');
            if (regBtn) {
                modal.querySelectorAll('.nk-member-region-btn').forEach(b => b.classList.toggle('is-active', b === regBtn));
                return;
            }
        });

        const phoneInput = modal.querySelector('#nk-member-phone');
        phoneInput.addEventListener('input', e => { e.target.value = formatPhone(e.target.value); });

        const sPhoneInput = modal.querySelector('#nk-signup-phone');
        sPhoneInput.addEventListener('input', e => { e.target.value = formatPhone(e.target.value); });

        modal.querySelector('#nk-signup-pin').addEventListener('input', () => validateSignupPins(modal));
        modal.querySelector('#nk-signup-pin-confirm').addEventListener('input', () => validateSignupPins(modal));

        modal.querySelector('#nk-signup-privacy').addEventListener('change', e => {
            if (e.target.checked) modal.querySelector('#nk-signup-privacy-box').classList.remove('is-err');
        });
        // 모바일 키보드 '다음' 버튼으로 연속 입력창 이동
        const bindEnterNext = (selectors) => {
            selectors.forEach((sel, idx) => {
                if (idx >= selectors.length - 1) return;
                const el = modal.querySelector(sel);
                const nextEl = modal.querySelector(selectors[idx + 1]);
                if (!el || !nextEl) return;
                el.addEventListener('keydown', e => {
                    if (e.key !== 'Enter') return;
                    e.preventDefault();
                    nextEl.focus();
                });
            });
        };
        bindEnterNext(['#nk-member-phone', '#nk-member-pin']);
        bindEnterNext(['#nk-signup-kg', '#nk-signup-name', '#nk-signup-phone', '#nk-signup-pin', '#nk-signup-pin-confirm']);

        modal.querySelector('#nk-signup-privacy-toggle').addEventListener('click', e => {
            const detail = modal.querySelector('#nk-signup-privacy-detail');
            const open = detail.hidden;
            detail.hidden = !open;
            e.target.setAttribute('aria-expanded', String(open));
            e.target.textContent = open ? '접기' : '내용 보기';
            if (open) {
                const body = modal.querySelector('.nk-member-modal-body');
                if (body) setTimeout(() => { body.scrollTop = body.scrollHeight; }, 30);
            }
        });

        // 로그인 제출
        modal.querySelector('#nk-member-login-form').addEventListener('submit', async e => {
            e.preventDefault();
            const errEl = modal.querySelector('#nk-member-login-error');
            const submitBtn = modal.querySelector('#nk-member-login-submit');
            const phone = digits(phoneInput.value);
            const pin = String(modal.querySelector('#nk-member-pin').value || '').trim();

            errEl.hidden = true;
            errEl.textContent = '';

            if (phone.length < 10 || phone.length > 11) {
                errEl.textContent = '휴대폰 번호를 확인해 주세요.';
                errEl.hidden = false;
                phoneInput.focus();
                return;
            }
            if (!pin) {
                errEl.textContent = '비밀번호를 입력해 주세요.';
                errEl.hidden = false;
                modal.querySelector('#nk-member-pin').focus();
                return;
            }

            const sb = await waitForSupabase();
            if (!sb) {
                errEl.textContent = '서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.';
                errEl.hidden = false;
                return;
            }

            submitBtn.disabled = true;
            submitBtn.textContent = '확인 중...';
            try {
                const hash = await pinHash(phone, pin);
                const getErr = r => (r && r.error && r.error.message) || (r && r.data && typeof r.data === 'object' && !Array.isArray(r.data) ? r.data._nk_err : '') || '';
                let loginRes = await sb.rpc('nk_login', { p_phone: phone, p_pin: hash });
                if (/NK_UPGRADE/i.test(String(getErr(loginRes)))) {
                    loginRes = await sb.rpc('nk_login_upgrade', { p_phone: phone, p_pin_old: pin, p_pin: hash });
                }
                const loginErr = getErr(loginRes);
                if (loginErr || !loginRes.data) {
                    throw new Error(loginErr || '번호나 비밀번호가 맞지 않아요.');
                }
                const member = loginRes.data;
                if (member.status !== 'approved') {
                    errEl.textContent = statusMessage(member.status);
                    errEl.hidden = false;
                    return;
                }

                refreshSeq++;
                writeStoredToken(member.token);
                currentMember = member;
                const mergedScraps = mergeScrapLists(member.scraps || [], readLocalScraps());
                writeLocalScraps(mergedScraps);
                currentMember.scraps = mergedScraps;

                modal.querySelector('#nk-member-pin').value = '';
                const cb = modalSuccessCallback;
                modalSuccessCallback = null;
                closeLoginModal();
                emitChange();
                syncScrapsToCloud(mergedScraps);
                loadDrawerSummary(true);
                showToast(`${member.kg} 회원님, 환영합니다.`);
                if (typeof cb === 'function') cb(member);
            } catch (err) {
                errEl.textContent = err?.message || '로그인에 실패했습니다. 다시 시도해 주세요.';
                errEl.hidden = false;
            } finally {
                submitBtn.disabled = false;
                submitBtn.textContent = '로그인';
            }
        });

        // 30초 간단 가입 제출
        modal.querySelector('#nk-member-signup-form').addEventListener('submit', async e => {
            e.preventDefault();
            const errEl = modal.querySelector('#nk-member-signup-error');
            const submitBtn = modal.querySelector('#nk-member-signup-submit');
            const kgEl = modal.querySelector('#nk-signup-kg');
            const nameEl = modal.querySelector('#nk-signup-name');
            const p1El = modal.querySelector('#nk-signup-pin');
            const p2El = modal.querySelector('#nk-signup-pin-confirm');
            const privEl = modal.querySelector('#nk-signup-privacy');
            const privBox = modal.querySelector('#nk-signup-privacy-box');

            errEl.hidden = true;
            errEl.textContent = '';

            const kg = kgEl.value.trim();
            const name = nameEl.value.trim();
            const phone = digits(sPhoneInput.value);
            const region = modal.querySelector('.nk-member-region-btn.is-active')?.dataset.region || '김포';
            const wantClient = (modal.querySelector('.nk-member-tier-btn.is-active')?.dataset.tier || 'prospect') === 'client';
            const pin1 = String(p1El.value || '').trim();
            const pin2 = String(p2El.value || '').trim();

            if (!kg) { errEl.textContent = '어린이집 / 유치원명을 입력해 주세요.'; errEl.hidden = false; kgEl.focus(); return; }
            if (!name) { errEl.textContent = '담당자 성함을 입력해 주세요.'; errEl.hidden = false; nameEl.focus(); return; }
            if (phone.length < 10 || phone.length > 11) { errEl.textContent = '휴대폰 번호를 정확히 입력해 주세요.'; errEl.hidden = false; sPhoneInput.focus(); return; }
            if (!/^\d{4,6}$/.test(pin1)) {
                validateSignupPins(modal);
                errEl.textContent = '간편 비밀번호는 숫자 4~6자리로 입력해 주세요.';
                errEl.hidden = false;
                p1El.focus();
                return;
            }
            if (pin1 !== pin2) {
                validateSignupPins(modal);
                errEl.textContent = '비밀번호가 일치하지 않습니다. 두 번 동일하게 입력해 주세요.';
                errEl.hidden = false;
                p2El.focus();
                return;
            }
            if (!privEl.checked) {
                privBox.classList.add('is-err');
                errEl.textContent = '개인정보 수집·이용에 동의해 주세요.';
                errEl.hidden = false;
                privEl.focus();
                return;
            }

            const sb = await waitForSupabase();
            if (!sb) {
                errEl.textContent = '서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.';
                errEl.hidden = false;
                return;
            }

            const origLabel = submitBtn.textContent;
            submitBtn.disabled = true;
            submitBtn.textContent = '가입 처리 중...';
            try {
                const hash = await pinHash(phone, pin1);
                const { data, error } = await sb.rpc('nk_homepage_signup', {
                    p_kg: kg,
                    p_name: name,
                    p_phone: phone,
                    p_region: region,
                    p_pin: hash,
                    p_want_client: wantClient,
                    p_privacy_agreed: true
                });
                if (error || !data) {
                    throw new Error(error?.message || '가입 처리에 실패했습니다. 잠시 후 다시 시도해 주세요.');
                }
                refreshSeq++;
                writeStoredToken(data.token);
                currentMember = data;
                const localScraps = readLocalScraps();
                if (localScraps.length) {
                    currentMember.scraps = localScraps;
                    syncScrapsToCloud(localScraps);
                }

                p1El.value = '';
                p2El.value = '';
                const cb = modalSuccessCallback;
                modalSuccessCallback = null;
                closeLoginModal();
                emitChange();
                loadDrawerSummary(true);
                showToast(wantClient
                    ? `⏳ ${data.kg} 가입 완료! 일반 기능은 바로 이용 가능하며, 관리자 거래 확인 후 자료실·주문앱이 열립니다.`
                    : `🟢 ${data.kg} 가입이 완료되었습니다! 찜 동기화·간편 샘플 요청·견적 관리를 바로 이용해 보세요.`
                );
                if (typeof cb === 'function') cb(data);
            } catch (err) {
                errEl.textContent = err?.message || '가입 처리에 실패했습니다.';
                errEl.hidden = false;
            } finally {
                submitBtn.disabled = false;
                submitBtn.textContent = origLabel;
            }
        });

        syncSignupTierHint(modal);
        document.body.appendChild(modal);
        return modal;
    }

    // ===== 모바일 가상 키보드 가림 방지 (visualViewport 연동 + 입력창 중앙 스크롤) =====
    let modalKbCleanup = null;
    function isSmallOrTouchViewport() {
        try {
            return window.matchMedia('(max-width: 640px)').matches
                || window.matchMedia('(pointer: coarse)').matches;
        } catch (_) {
            return (window.innerWidth || 1024) <= 640;
        }
    }

    function scrollModalFieldIntoView(modal, target) {
        if (!modal || modal.hidden || !target) return;
        const scroller = modal.querySelector('.nk-member-modal-body') || modal.querySelector('.nk-member-modal-card');
        if (!scroller || !scroller.contains(target)) return;
        const field = target.closest('.nk-member-modal-field') || target;
        const scrollerRect = scroller.getBoundingClientRect();
        const fieldRect = field.getBoundingClientRect();
        const topMargin = 12;
        const bottomMargin = 20;
        const isOutOfView = fieldRect.top < scrollerRect.top + topMargin
            || fieldRect.bottom > scrollerRect.bottom - bottomMargin;
        if (!isOutOfView) return;
        const desiredTop = scroller.scrollTop
            + (fieldRect.top - scrollerRect.top)
            - Math.max(topMargin, Math.round((scrollerRect.height - fieldRect.height) * 0.32));
        const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
        scroller.scrollTop = Math.max(0, Math.min(maxScroll, desiredTop));
    }

    function bindModalKeyboardSupport(modal) {
        if (modalKbCleanup) { modalKbCleanup(); modalKbCleanup = null; }
        const vv = window.visualViewport;
        let baselineHeight = Math.max(window.innerHeight || 0, vv ? vv.height : 0);
        const timers = [];
        const clearTimers = () => { while (timers.length) clearTimeout(timers.pop()); };

        const syncViewport = () => {
            if (!modal || modal.hidden) return;
            const mobile = (window.innerWidth || 1024) <= 640;
            const active = document.activeElement;
            const inputFocused = Boolean(active && modal.contains(active) && /^(INPUT|TEXTAREA|SELECT)$/i.test(active.tagName) && active.type !== 'checkbox' && active.type !== 'radio');
            if (!mobile || !vv) {
                modal.classList.remove('is-kb-open');
                modal.style.removeProperty('--nk-vv-height');
                modal.style.removeProperty('--nk-vv-top');
                return;
            }
            if (!inputFocused) {
                baselineHeight = Math.max(window.innerHeight || 0, vv.height);
            }
            const refHeight = window.innerHeight || baselineHeight;
            const kbOpen = inputFocused && ((baselineHeight - vv.height > 110) || (vv.height < refHeight * 0.86));
            if (kbOpen) {
                modal.classList.add('is-kb-open');
                modal.style.setProperty('--nk-vv-height', `${Math.max(200, Math.round(vv.height))}px`);
                modal.style.setProperty('--nk-vv-top', `${Math.max(0, Math.round(vv.offsetTop || 0))}px`);
                if (inputFocused) scrollModalFieldIntoView(modal, active);
            } else {
                modal.classList.remove('is-kb-open');
                modal.style.removeProperty('--nk-vv-height');
                modal.style.removeProperty('--nk-vv-top');
            }
        };

        const onFocusIn = (e) => {
            const target = e.target;
            if (!target || !/^(INPUT|TEXTAREA|SELECT)$/i.test(target.tagName) || target.type === 'checkbox' || target.type === 'radio') return;
            if ((window.innerWidth || 1024) > 640) return;
            clearTimers();
            syncViewport();
            scrollModalFieldIntoView(modal, target);
            // 삼성 인터넷/Android Chrome·iOS Safari의 키보드 슬라이드 애니메이션 완료 시점 재보정
            timers.push(setTimeout(() => { syncViewport(); scrollModalFieldIntoView(modal, target); }, 140));
            timers.push(setTimeout(() => { syncViewport(); scrollModalFieldIntoView(modal, target); }, 340));
        };

        const onFocusOut = () => {
            clearTimers();
            timers.push(setTimeout(syncViewport, 160));
        };

        modal.addEventListener('focusin', onFocusIn);
        modal.addEventListener('focusout', onFocusOut);
        if (vv) {
            vv.addEventListener('resize', syncViewport);
            vv.addEventListener('scroll', syncViewport);
        }
        window.addEventListener('orientationchange', syncViewport);
        syncViewport();

        modalKbCleanup = () => {
            clearTimers();
            modal.removeEventListener('focusin', onFocusIn);
            modal.removeEventListener('focusout', onFocusOut);
            if (vv) {
                vv.removeEventListener('resize', syncViewport);
                vv.removeEventListener('scroll', syncViewport);
            }
            window.removeEventListener('orientationchange', syncViewport);
            modal.classList.remove('is-kb-open');
            modal.style.removeProperty('--nk-vv-height');
            modal.style.removeProperty('--nk-vv-top');
        };
    }

    function openLoginModal(opts = {}) {
        closePopover();
        closeDrawer();
        if (typeof window.closeMobileMenu === 'function') window.closeMobileMenu(false);
        const modal = ensureLoginModal();
        returnFocusEl = document.activeElement;
        modalSuccessCallback = typeof opts.onSuccess === 'function' ? opts.onSuccess : null;

        const noticeEl = modal.querySelector('#nk-member-login-notice');
        const loginErrEl = modal.querySelector('#nk-member-login-error');
        const signupErrEl = modal.querySelector('#nk-member-signup-error');
        if (opts.notice) {
            noticeEl.textContent = opts.notice;
            noticeEl.hidden = false;
        } else {
            noticeEl.textContent = '';
            noticeEl.hidden = true;
        }
        loginErrEl.textContent = '';
        loginErrEl.hidden = true;
        signupErrEl.textContent = '';
        signupErrEl.hidden = true;

        const targetTab = opts.tab === 'signup' ? 'signup' : 'login';
        setAuthModalTab(modal, targetTab);
        if (opts.defaultTier) {
            modal.querySelectorAll('.nk-member-tier-btn').forEach(b => b.classList.toggle('is-active', b.dataset.tier === opts.defaultTier));
            syncSignupTierHint(modal);
        }

        modal.hidden = false;
        const bodyEl = modal.querySelector('.nk-member-modal-body');
        if (bodyEl) bodyEl.scrollTop = 0;
        const cardEl = modal.querySelector('.nk-member-modal-card');
        if (cardEl) cardEl.scrollTop = 0;
        bindModalKeyboardSupport(modal);
        // 모바일/터치 기기에서는 모달 오픈 직후 키보드가 올라와 상단 선택 항목을 가리지 않도록 자동 포커스 생략
        if (!isSmallOrTouchViewport()) {
            setTimeout(() => {
                const focusEl = targetTab === 'signup' ? modal.querySelector('#nk-signup-kg') : modal.querySelector('#nk-member-phone');
                if (focusEl) focusEl.focus();
            }, 20);
        }
    }

    function openSignupModal(opts = {}) {
        openLoginModal({ ...opts, tab: 'signup' });
    }

    function closeLoginModal() {
        if (modalKbCleanup) { modalKbCleanup(); modalKbCleanup = null; }
        const modal = document.getElementById('nk-member-login-modal');
        if (modal) modal.hidden = true;
        if (returnFocusEl && returnFocusEl.isConnected && typeof returnFocusEl.focus === 'function') {
            returnFocusEl.focus();
        }
        returnFocusEl = null;
    }

    // ===== 거래 원 전환 신청 =====
    async function requestClientUpgrade() {
        if (!isApproved()) {
            openSignupModal({ defaultTier: 'client', notice: '거래 원으로 가입하시면 관리자 확인 후 자료실과 주문앱을 이용하실 수 있습니다.' });
            return null;
        }
        if (isClient()) {
            showToast('이미 거래 회원으로 승인되어 있습니다.');
            return currentMember;
        }
        const sb = await waitForSupabase();
        if (!sb) { showToast('서버 연결을 확인해 주세요.'); return null; }
        try {
            const { data, error } = await sb.rpc('nk_request_client_upgrade', { p_token: currentMember.token });
            if (error || !data) throw new Error(error?.message || '신청에 실패했습니다.');
            currentMember = data;
            emitChange();
            if (document.getElementById('nk-member-drawer') && !document.getElementById('nk-member-drawer').hidden) {
                renderDrawerContent();
            }
            showToast('⏳ 거래 원 전환 신청이 접수되었습니다. 담당자 확인 후 자료실과 주문앱이 열립니다.');
            return data;
        } catch (err) {
            if (isSessionInvalidError(err)) { handleSessionInvalid(); return null; }
            showToast(err?.message || '전환 신청 중 오류가 발생했습니다.');
            return null;
        }
    }

    // ===== 간편 샘플 요청 RPC (선택 제한 없음) =====
    async function submitSampleRequest(items, inquiry = '') {
        if (!isApproved()) {
            openSignupModal({ defaultTier: 'prospect', notice: '30초 간단 가입 시 선택하신 샘플을 바로 요청하실 수 있습니다.' });
            return null;
        }
        const arr = Array.isArray(items) ? items : [];
        if (!arr.length) {
            showToast('요청할 샘플 교재를 1종 이상 선택해 주세요.');
            return null;
        }
        const sb = await waitForSupabase();
        if (!sb) { showToast('서버 연결을 확인해 주세요.'); return null; }
        const itemsText = arr.map(it => it.cat ? `[${it.cat}] ${it.title || it.name}` : String(it.title || it.name || '')).filter(Boolean).join('\n');
        const postIds = arr.map(it => Number(it.postId || it.id)).filter(n => Number.isSafeInteger(n) && n > 0);
        try {
            const { data, error } = await sb.rpc('nk_create_sample_request', {
                p_member_token: currentMember.token,
                p_items_text: itemsText,
                p_item_post_ids: postIds,
                p_inquiry: inquiry || '홈페이지 간편 샘플 요청'
            });
            if (error || !data) throw new Error(error?.message || '샘플 요청 접수에 실패했습니다.');
            loadDrawerSummary(true);
            return data;
        } catch (err) {
            if (isSessionInvalidError(err)) { handleSessionInvalid(); return null; }
            showToast(err?.message || '샘플 요청 중 오류가 발생했습니다.');
            return null;
        }
    }

    // ===== 우측 슬라이드 '우리 원 서랍' 드로어 =====
    function ensureDrawer() {
        let el = document.getElementById('nk-member-drawer');
        if (el) return el;
        el = document.createElement('div');
        el.id = 'nk-member-drawer';
        el.className = 'nk-drawer-overlay';
        el.setAttribute('role', 'dialog');
        el.setAttribute('aria-modal', 'true');
        el.setAttribute('aria-labelledby', 'nk-drawer-title');
        el.hidden = true;
        el.innerHTML = `
            <div class="nk-drawer-panel">
                <div class="nk-drawer-head">
                    <div class="nk-drawer-head-top">
                        <span id="nk-drawer-tier-pill" class="nk-drawer-tier-pill">회원</span>
                        <button type="button" class="nk-member-modal-close" data-nk-drawer-close style="background:rgba(255,255,255,0.16);color:#ffffff;" aria-label="서랍 닫기">×</button>
                    </div>
                    <h2 id="nk-drawer-title">우리 원 서랍</h2>
                    <p id="nk-drawer-sub"></p>
                </div>
                <div class="nk-drawer-tabs" role="tablist">
                    <button type="button" data-nk-dtab="qna" class="is-active">💬 문의 답변 <span id="nk-drawer-qna-dot" class="nk-member-badge-dot" hidden>0</span></button>
                    <button type="button" data-nk-dtab="quote">📋 견적·샘플</button>
                    <button type="button" data-nk-dtab="scraps">⭐ 찜·자료</button>
                </div>
                <div class="nk-drawer-body" id="nk-drawer-body"></div>
                <div class="nk-drawer-foot" id="nk-drawer-foot"></div>
            </div>`;
        el.addEventListener('click', e => {
            if (e.target === el || e.target.closest('[data-nk-drawer-close]')) { closeDrawer(); return; }
            const tBtn = e.target.closest('[data-nk-dtab]');
            if (tBtn) { drawerTab = tBtn.dataset.nkDtab; renderDrawerContent(); return; }
        });
        document.body.appendChild(el);
        return el;
    }

    function renderDrawerContent() {
        const el = document.getElementById('nk-member-drawer');
        if (!el || !isApproved()) return;

        const pill = el.querySelector('#nk-drawer-tier-pill');
        pill.className = 'nk-drawer-tier-pill ' + (isClient() ? 'is-client' : isClientPending() ? 'is-pending' : 'is-prospect');
        pill.textContent = isClient()
            ? '🔵 거래 승인 회원 · 전체 혜택'
            : isClientPending()
                ? '⏳ 거래 원 확인 대기 · 일반 기능 활성'
                : '🟢 비거래 회원 · 홈페이지 편의 활성';

        el.querySelector('#nk-drawer-title').textContent = `${currentMember.kg} · 우리 원 서랍`;
        el.querySelector('#nk-drawer-sub').textContent = `${currentMember.name} · ${currentMember.region || ''}${isClient() ? ' · 주문앱 연동됨' : ''}`;

        const dot = el.querySelector('#nk-drawer-qna-dot');
        dot.hidden = unreadReplyCount <= 0;
        dot.textContent = String(unreadReplyCount);

        el.querySelectorAll('[data-nk-dtab]').forEach(b => b.classList.toggle('is-active', b.dataset.nkDtab === drawerTab));

        const body = el.querySelector('#nk-drawer-body');
        if (drawerTab === 'qna') {
            const qnaList = drawerCache.qna || [];
            const seen = readSeenReplies();
            if (!drawerCache.loaded) {
                body.innerHTML = '<div class="nk-drawer-card" style="text-align:center;color:#64748b;font-size:0.86rem;">내 문의 내역을 불러오는 중입니다...</div>';
            } else if (!qnaList.length) {
                body.innerHTML = `
                    <div class="nk-drawer-card" style="text-align:center;color:#64748b;font-size:0.86rem;">
                        아직 작성하신 문의글이 없습니다.<br>
                        <a href="notice#qna" class="nk-drawer-btn is-outline" style="margin-top:10px;">문의사항 게시판 가기 →</a>
                    </div>`;
            } else {
                body.innerHTML = qnaList.map(q => {
                    const hasReply = Number(q.reply_count) > 0;
                    const isUnread = hasReply && q.latest_reply_at && seen[String(q.id)] !== q.latest_reply_at;
                    return `
                        <div class="nk-drawer-card ${isUnread ? 'is-unread' : ''}">
                            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:6px;">
                                <span class="nk-tag-pill ${isUnread ? 'is-navy' : hasReply ? 'is-ok' : 'is-warn'}">${isUnread ? '🔔 새 답변 도착' : hasReply ? '✅ 답변 완료' : '⏳ 답변 대기'}</span>
                                <span style="font-size:0.75rem;color:#64748b;">${escapeHtml(formatShortDate(q.created_at))}</span>
                            </div>
                            <a href="view?id=${encodeURIComponent(q.id)}" style="display:block;color:#172451;font-weight:800;font-size:0.9rem;text-decoration:none;margin-bottom:4px;">${escapeHtml(q.title)}</a>
                            ${hasReply && q.latest_reply ? `<div class="nk-drawer-reply"><strong style="color:#1a3c6e;">↳ 뉴키즈 답변:</strong>\n${escapeHtml(q.latest_reply)}</div>` : ''}
                            ${isUnread ? `<button type="button" class="nk-drawer-btn is-navy" data-nk-mark-qna="${escapeHtml(q.id)}" data-nk-reply-at="${escapeHtml(q.latest_reply_at)}" style="margin-top:8px;min-height:34px;font-size:0.8rem;">답변 확인 완료 표시</button>` : ''}
                        </div>`;
                }).join('') + '<a href="notice#qna" class="nk-drawer-btn is-outline">문의사항 게시판 전체 보기 →</a>';

                body.querySelectorAll('[data-nk-mark-qna]').forEach(btn => {
                    btn.addEventListener('click', () => {
                        const map = readSeenReplies();
                        map[btn.dataset.nkMarkQna] = btn.dataset.nkReplyAt;
                        writeSeenReplies(map);
                        unreadReplyCount = (drawerCache.qna || []).filter(q => q.reply_count > 0 && q.latest_reply_at && map[String(q.id)] !== q.latest_reply_at).length;
                        syncUI();
                        renderDrawerContent();
                    });
                });
            }
        } else if (drawerTab === 'quote') {
            const props = drawerCache.proposals || [];
            if (!drawerCache.loaded) {
                body.innerHTML = '<div class="nk-drawer-card" style="text-align:center;color:#64748b;font-size:0.86rem;">견적·샘플 내역을 불러오는 중입니다...</div>';
            } else if (!props.length) {
                body.innerHTML = `
                    <div class="nk-drawer-card" style="text-align:center;color:#64748b;font-size:0.86rem;">
                        아직 접수된 견적·샘플 요청이 없습니다.<br>
                        <a href="proposal" class="nk-drawer-btn is-outline" style="margin-top:10px;">새 견적 요청하기 →</a>
                    </div>`;
            } else {
                body.innerHTML = props.map(p => {
                    const typeTag = p.request_type === 'sample'
                        ? '<span class="nk-tag-pill is-sample">📦 샘플</span>'
                        : p.request_type === 'both'
                            ? '<span class="nk-tag-pill" style="background:#ede9fe;color:#4c1d95;">✨ 견적+샘플</span>'
                            : '<span class="nk-tag-pill is-navy">📋 견적</span>';
                    const step2 = p.status === '확인중' || p.status === '완료';
                    const step3 = p.status === '완료';
                    return `
                        <div class="nk-drawer-card">
                            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
                                <strong style="font-size:0.86rem;color:#172451;">${escapeHtml(p.receipt_code)}</strong>
                                <div style="display:flex;gap:4px;">
                                    ${typeTag}
                                    <span class="nk-tag-pill ${p.status === '완료' ? 'is-ok' : 'is-warn'}">${escapeHtml(p.status || '접수')}</span>
                                </div>
                            </div>
                            <div class="nk-drawer-steps">
                                <div class="nk-drawer-step is-done">1. 접수</div>
                                <div class="nk-drawer-step ${step3 ? 'is-done' : step2 ? 'is-curr' : ''}">2. 확인 중</div>
                                <div class="nk-drawer-step ${step3 ? 'is-done' : ''}">3. 완료</div>
                            </div>
                            <div style="font-size:0.8rem;color:#475569;line-height:1.45;white-space:pre-line;">${escapeHtml(p.items_text || '-')}</div>
                            <div style="font-size:0.74rem;color:#94a3b8;margin-top:6px;">접수일: ${escapeHtml(formatShortDate(p.created_at))}</div>
                        </div>`;
                }).join('') + '<a href="proposal?mode=lookup" class="nk-drawer-btn is-outline">내 견적 요청 조회 · 수정 →</a>';
            }
        } else {
            const scraps = getScraps();
            body.innerHTML = `
                <div class="nk-drawer-card" style="background:#f8fafc;">
                    <strong style="display:block;font-size:0.9rem;color:#172451;margin-bottom:4px;">☁️ 우리 원 검토 찜 목록 (${scraps.length}개 동기화됨)</strong>
                    <p style="margin:0 0 10px;font-size:0.8rem;color:#64748b;">PC에서 고른 교재를 휴대폰·회의실에서 그대로 확인하고 한 장으로 인쇄할 수 있습니다.</p>
                    <button type="button" class="nk-drawer-btn is-accent" id="nk-drawer-open-print">🖨️ 회의용 비교표 한 장 인쇄 / PDF</button>
                </div>
                ${scraps.length ? scraps.slice(0, 10).map(s => `
                    <div class="nk-drawer-card" style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:10px 12px;">
                        <div style="min-width:0;">
                            <span class="nk-tag-pill is-navy" style="margin-bottom:3px;">${escapeHtml(s.cat || '교재')}</span>
                            <strong style="display:block;font-size:0.85rem;color:#172451;">${escapeHtml(s.title)}</strong>
                        </div>
                        <button type="button" class="nk-member-inline-btn" style="background:#fff;color:#64748b;border-color:#cbd5e1;" data-nk-rm-scrap="${escapeHtml(s.id)}">해제</button>
                    </div>`).join('') : '<div class="nk-drawer-card" style="text-align:center;color:#64748b;font-size:0.84rem;">찜한 교재가 없습니다. 메인·교재소개에서 ☆ 찜을 눌러보세요.</div>'}
                <a href="notice#reference" class="nk-drawer-btn is-outline">📁 수업 자료실 바로가기 →</a>`;
            const pBtn = body.querySelector('#nk-drawer-open-print');
            if (pBtn) pBtn.addEventListener('click', () => { closeDrawer(); openComparePrintModal(); });
            body.querySelectorAll('[data-nk-rm-scrap]').forEach(rb => {
                rb.addEventListener('click', () => toggleScrap({ id: rb.dataset.nkRmScrap }));
            });
        }

        const foot = el.querySelector('#nk-drawer-foot');
        if (isClient()) {
            foot.innerHTML = `
                <a href="app/" class="nk-drawer-btn is-accent">📱 뉴키즈 주문앱 열기 (추가 발주 · A/S · 거래명세서)</a>
                <button type="button" id="nkMemberLogoutBtn" class="nk-drawer-btn is-logout">로그아웃</button>`;
        } else if (isClientPending()) {
            foot.innerHTML = `
                <div class="nk-drawer-note is-warn">⏳ <strong>거래 원 확인 대기 중</strong>입니다. 관리자 확인 완료 시 자료실 무비밀번호 다운로드 및 주문앱 발주가 바로 열립니다.</div>
                <button type="button" id="nkMemberLogoutBtn" class="nk-drawer-btn is-logout">로그아웃</button>`;
        } else {
            foot.innerHTML = `
                <div class="nk-drawer-note is-info">🔵 뉴키즈와 거래 중이신가요? <strong>거래 원 전환</strong> 시 자료실 잠금 해제와 주문앱 발주를 함께 이용하실 수 있습니다.</div>
                <button type="button" id="nk-drawer-req-client" class="nk-drawer-btn is-navy">🔵 거래 원 전환 신청하기</button>
                <button type="button" id="nkMemberLogoutBtn" class="nk-drawer-btn is-logout">로그아웃</button>`;
            foot.querySelector('#nk-drawer-req-client').addEventListener('click', () => requestClientUpgrade());
        }
        foot.querySelector('#nkMemberLogoutBtn').addEventListener('click', () => logout());
    }

    function openDrawer() {
        if (!isApproved()) { openLoginModal(); return; }
        closePopover();
        if (typeof window.closeMobileMenu === 'function') window.closeMobileMenu(false);
        const el = ensureDrawer();
        el.hidden = false;
        renderDrawerContent();
        loadDrawerSummary(false);
    }

    function closeDrawer() {
        const el = document.getElementById('nk-member-drawer');
        if (el) el.hidden = true;
    }

    // ===== 회의용 교재 비교표 한 장 인쇄 모달 =====
    function openComparePrintModal() {
        let modal = document.getElementById('nk-compare-print-modal');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'nk-compare-print-modal';
            modal.className = 'nk-member-modal-overlay';
            modal.setAttribute('role', 'dialog');
            modal.setAttribute('aria-modal', 'true');
            modal.hidden = true;
            modal.innerHTML = `
                <div class="nk-member-modal-card is-wide">
                    <div class="nk-member-modal-head nk-no-print">
                        <div>
                            <span class="nk-tag-pill is-navy" style="margin-bottom:5px;">🖨️ 교사 회의 · 운영위원회 제출용</span>
                            <h2>우리 원 검토 교재 비교표</h2>
                        </div>
                        <button type="button" class="nk-member-modal-close" data-nk-close-compare aria-label="닫기">×</button>
                    </div>
                    <div id="nk-compare-print-body"></div>
                    <div class="nk-no-print" id="nk-compare-print-foot" style="display:flex;justify-content:flex-end;gap:8px;margin-top:14px;flex-wrap:wrap;align-items:center;"></div>
                </div>`;
            modal.addEventListener('click', e => {
                if (e.target === modal || e.target.closest('[data-nk-close-compare]')) modal.hidden = true;
            });
            document.body.appendChild(modal);
        }

        const scraps = getScraps();
        const rows = scraps.length ? scraps : [{ cat: '안내', title: '찜한 교재가 없습니다. 교재 카드의 ☆ 찜 버튼을 눌러 담아보세요.' }];
        const orgTitle = isApproved() ? `${currentMember.kg} (${currentMember.region || ''})` : '우리 원 (비회원 임시 문서)';
        const today = formatShortDate(new Date().toISOString());

        modal.querySelector('#nk-compare-print-body').innerHTML = `
            <div class="nk-compare-sheet" style="border:2px solid #172451;border-radius:14px;padding:16px;background:#ffffff;">
                <div style="display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid #172451;padding-bottom:8px;margin-bottom:10px;flex-wrap:wrap;gap:8px;">
                    <div>
                        <div style="font-size:0.76rem;color:#b85a17;font-weight:800;">(주)뉴키즈 교육 프로그램 검토서</div>
                        <strong style="font-size:1.08rem;color:#172451;">${escapeHtml(orgTitle)} 후보 교재 비교표</strong>
                    </div>
                    <span style="font-size:0.78rem;color:#64748b;">작성일: ${escapeHtml(today)}</span>
                </div>
                <table class="nk-print-table">
                    <thead><tr><th>과목</th><th>프로그램</th><th>자료실 제공 자료</th><th style="width:92px;">원내 평가</th><th>검토 메모</th></tr></thead>
                    <tbody id="nk-compare-tbody">
                        ${rows.map(r => `<tr data-scrap-id="${escapeHtml(r.id || '')}"><td data-label="과목" data-cmp-cat>${escapeHtml(r.cat || '교재')}</td><td data-label="프로그램" data-cmp-title><strong>${escapeHtml(r.title)}</strong></td><td data-label="자료실 제공 자료" data-cmp-ref style="font-size:0.78rem;color:#64748b;">${r.id ? '확인 중…' : '-'}</td><td data-label="원내 평가" data-cmp-eval style="color:#94a3b8;white-space:nowrap;">◯ △ ✕</td><td data-label="검토 메모" data-cmp-memo style="color:#94a3b8;">[ &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; ]</td></tr>`).join('')}
                    </tbody>
                </table>
                <div style="font-size:0.78rem;color:#475569;">상담 문의: (주)뉴키즈 010-2333-2563 · 김포·고양·파주·강화 어린이집·유치원 전담</div>
            </div>`;

        const foot = modal.querySelector('#nk-compare-print-foot');
        if (isApproved()) {
            foot.innerHTML = `
                <button type="button" class="nk-member-inline-btn" style="background:#fff;color:#172451;" data-nk-close-compare>닫기</button>
                <button type="button" class="nk-member-inline-btn" id="nk-do-print-compare">🖨️ 지금 바로 인쇄 / PDF 저장</button>`;
        } else {
            foot.innerHTML = `
                <span style="font-size:0.8rem;color:#b85a17;font-weight:700;margin-right:auto;">💡 30초 간단 가입 시 원명이 자동 기입되고 PC↔모바일에 저장됩니다.</span>
                <button type="button" class="nk-member-inline-btn" style="background:#b85a17;border-color:#b85a17;" id="nk-compare-go-signup">30초 간단 가입하고 저장</button>
                <button type="button" class="nk-member-inline-btn" id="nk-do-print-compare">인쇄 미리보기</button>`;
            foot.querySelector('#nk-compare-go-signup').addEventListener('click', () => {
                modal.hidden = true;
                openSignupModal({ defaultTier: 'prospect', notice: '가입 즉시 비교표가 우리 원 계정에 자동 저장됩니다.' });
            });
        }
        foot.querySelector('#nk-do-print-compare').addEventListener('click', () => {
            document.body.classList.add('nk-printing-compare');
            window.print();
            setTimeout(() => document.body.classList.remove('nk-printing-compare'), 500);
        });
        modal.hidden = false;
        enrichCompareRows(modal, scraps);
    }

    // 찜한 교재와 제목이 일치하는 자료실 게시글(연간·월간계획안 등)의 실제 첨부파일을 비교표에 함께 표시
    async function enrichCompareRows(modal, scraps) {
        if (!window.sb || !scraps.length || !scraps.some(s => s.id)) return;
        try {
            const { data } = await window.sb.from('total_posts')
                .select('id,title,image_url')
                .eq('category', 'reference').eq('is_visible', true).neq('is_draft', true)
                .order('id', { ascending: false }).limit(400);
            if (!modal.isConnected || !Array.isArray(data)) return;
            // 과목 코드(korean 등)로 저장된 찜 항목은 한글 과목명으로 변환
            try {
                const catRes = await window.sb.from('program_categories').select('code,name');
                const catNames = new Map((catRes.data || []).map(c => [String(c.code), typeof window.nkCleanMenuName === 'function' ? window.nkCleanMenuName(c.name) : String(c.name || '')]));
                scraps.forEach(s => {
                    const cell = modal.querySelector(`tr[data-scrap-id="${CSS.escape(String(s.id))}"] [data-cmp-cat]`);
                    const mapped = catNames.get(String(s.cat));
                    if (cell && mapped) cell.textContent = mapped;
                });
            } catch (_) {}
            const norm = s => String(s || '').toLowerCase().replace(/[^0-9a-z\u3131-\u318e\uac00-\ud7a3]/g, '');
            const GENERIC = new Set(['클래스', 'class', '플러스', 'plus', 'lite', '라이트', '기본', '시리즈', '교재', '탐구']);
            const matchRef = title => {
                const whole = norm(title);
                const tokens = String(title || '').split(/[\s\u00b7,/]+/).map(norm).filter(t => t.length >= 2 && !GENERIC.has(t));
                return data.filter(p => {
                    const ref = norm(String(p.title || '').replace(/^\[[^\]]*\]/, ''));
                    if (whole.length >= 2 && ref.includes(whole)) return true;
                    return tokens.length > 0 && tokens.every(t => ref.includes(t));
                });
            };
            scraps.forEach(s => {
                const row = modal.querySelector(`tr[data-scrap-id="${CSS.escape(String(s.id))}"] [data-cmp-ref]`);
                if (!row) return;
                const matched = matchRef(s.title);
                if (!matched.length) { row.textContent = '자료실 등록 자료 없음'; return; }
                const files = matched.flatMap(p => parseAttachmentList(p.image_url)).map(f => f.name);
                const shown = files.slice(0, 4).map(n => `• ${escapeHtml(n)}`).join('<br>');
                row.innerHTML = `<strong style="color:#172451;">자료 ${files.length}개</strong><br>${shown}${files.length > 4 ? `<br>… 외 ${files.length - 4}개` : ''}`;
            });
        } catch (_) {
            modal.querySelectorAll('[data-cmp-ref]').forEach(el => { el.textContent = '-'; });
        }
    }

    // ===== 자료실 게시글의 실제 본문·첨부파일 구성 조회 =====
    function parseAttachmentList(raw) {
        const text = String(raw || '').trim();
        if (!text || text === 'null') return [];
        return text.split('||').map(s => s.trim()).filter(Boolean).map(item => {
            let name;
            if (item.includes('@@')) name = item.split('@@')[1];
            else {
                name = item.split('/').pop().split('?')[0];
                try { name = decodeURIComponent(name); } catch (_) {}
                if (name.includes('___')) name = name.split('___').pop();
            }
            name = String(name || '파일').replace(/[\r\n]+/g, ' ').trim();
            const ext = (name.split('.').pop() || '').toLowerCase();
            return { name, ext: ext.length <= 5 ? ext : '' };
        });
    }

    function htmlToPlainText(html, limit = 240) {
        try {
            const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
            const text = (doc.body.textContent || '').replace(/\s+/g, ' ').trim();
            return text.length > limit ? text.slice(0, limit) + '…' : text;
        } catch (_) { return ''; }
    }

    async function fetchPublicPostForPreview(postId) {
        if (!window.sb) return null;
        try {
            const rpc = await window.sb.rpc('nk_get_public_post', {
                p_post_id: postId,
                p_password: null,
                p_member_token: readStoredToken()
            });
            if (!rpc.error && rpc.data && !rpc.data.not_found && !rpc.data.unpublished) return rpc.data;
        } catch (_) {}
        try {
            const fb = await window.sb.from('total_posts')
                .select('id,title,content,image_url,category')
                .eq('id', postId).eq('is_visible', true).neq('is_draft', true).maybeSingle();
            return fb.data || null;
        } catch (_) { return null; }
    }

    async function renderRealResourcePreview(container, postId) {
        const post = await fetchPublicPostForPreview(postId);
        if (!container.isConnected) return;
        if (!post) {
            container.innerHTML = '<div style="color:#b45309;">자료 구성을 불러오지 못했습니다. 아래 버튼으로 자료 페이지에서 직접 확인해 주세요.</div>';
            return;
        }
        const summary = htmlToPlainText(post.content);
        const files = parseAttachmentList(post.image_url);
        const renderFileIcon = f => {
            if (typeof window.nkFileIcon === 'function') {
                return window.nkFileIcon(f.ext || f.name, { className: 'nk-doc-file-svg' });
            }
            return escapeHtml((f.ext || 'FILE').toUpperCase().slice(0, 4));
        };
        const fileRows = files.length
            ? `<ul class="nk-doc-file-list">${files.map(f => `<li class="nk-doc-file-item"><span class="nk-doc-file-icon" aria-hidden="true">${renderFileIcon(f)}</span><span class="nk-doc-file-name">${escapeHtml(f.name)}</span>${f.ext ? `<span class="nk-doc-file-ext">${escapeHtml(f.ext)}</span>` : ''}</li>`).join('')}</ul>`
            : '<div style="margin-top:6px;color:#64748b;">등록된 첨부파일이 없습니다.</div>';
        const folderIcon = typeof window.nkMenuIcon === 'function'
            ? window.nkMenuIcon('reference', { className: 'nk-doc-count-svg' })
            : '';
        container.innerHTML = `
            ${summary ? `<div style="padding:10px 12px;border-radius:10px;background:#fff7ed;border:1px solid #fed7aa;color:#7c2d12;">${escapeHtml(summary)}</div>` : ''}
            <div class="nk-doc-prev-count">${folderIcon}<span>제공 자료 ${files.length}개</span></div>
            ${fileRows}`;
    }

    // ===== 자료실 1p 미리보기 모달 =====
    function openResourcePreviewModal(opts = {}) {
        let modal = document.getElementById('nk-doc-preview-modal');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'nk-doc-preview-modal';
            modal.className = 'nk-member-modal-overlay';
            modal.setAttribute('role', 'dialog');
            modal.setAttribute('aria-modal', 'true');
            modal.hidden = true;
            modal.innerHTML = `
                <div class="nk-member-modal-card is-wide">
                    <div class="nk-member-modal-head">
                        <div>
                            <span class="nk-tag-pill is-navy" style="margin-bottom:5px;">👀 수업 자료실 구성 미리보기</span>
                            <h2 id="nk-doc-prev-title">자료 미리보기</h2>
                        </div>
                        <button type="button" class="nk-member-modal-close" data-nk-close-doc aria-label="닫기">×</button>
                    </div>
                    <div style="border:1.5px solid #cbd5e1;border-radius:14px;overflow:hidden;background:#ffffff;">
                        <div style="padding:16px;border-bottom:1px dashed #cbd5e1;">
                            <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #172451;padding-bottom:7px;margin-bottom:10px;gap:8px;flex-wrap:wrap;">
                                <strong id="nk-doc-prev-sub" style="color:#172451;font-size:0.94rem;"></strong>
                                <span style="font-size:0.78rem;color:#64748b;">포함 구성 안내</span>
                            </div>
                            <div id="nk-doc-prev-body" style="font-size:0.88rem;color:#334155;line-height:1.6;"></div>
                        </div>
                        <div id="nk-doc-prev-gate" style="padding:18px;background:#f8fafc;text-align:center;"></div>
                    </div>
                </div>`;
            modal.addEventListener('click', e => {
                if (e.target === modal || e.target.closest('[data-nk-close-doc]')) modal.hidden = true;
            });
            document.body.appendChild(modal);
        }

        const title = opts.title || '연간·월간계획안 및 OT 수업 자료';
        const postUrl = opts.url || 'notice#reference';
        modal.querySelector('#nk-doc-prev-title').textContent = title;
        modal.querySelector('#nk-doc-prev-sub').textContent = title;
        const gate = modal.querySelector('#nk-doc-prev-gate');

        // 실제 게시글(본문·첨부파일명)을 조회해 구성 안내를 표시한다. (고정 문구 금지)
        const prevBody = modal.querySelector('#nk-doc-prev-body');
        const idMatch = String(postUrl).match(/[?&]id=(\d+)/);
        if (idMatch) {
            prevBody.innerHTML = '<div style="color:#64748b;">실제 자료 구성을 불러오는 중입니다…</div>';
            renderRealResourcePreview(prevBody, Number(idMatch[1]));
        } else {
            prevBody.innerHTML = '<div>수업 자료실에서 교재별 <strong>연간·월간계획안, OT·설명회 자료</strong>를 확인하실 수 있습니다. 각 게시글의 <strong>👀 구성 미리보기</strong>를 누르면 해당 자료의 실제 안내문과 첨부파일 목록을 보실 수 있습니다.</div>';
        }

        if (isClient()) {
            gate.innerHTML = `
                <strong style="display:block;color:#15803d;margin-bottom:10px;font-size:0.92rem;">🔓 거래 회원 로그인됨 · 비밀번호 없이 원본 파일을 바로 내려받으실 수 있습니다</strong>
                <a href="${escapeHtml(postUrl)}" class="nk-member-inline-btn" style="text-decoration:none;display:inline-flex;align-items:center;">📥 자료실 원본 보러 가기 →</a>`;
        } else if (isClientPending()) {
            gate.innerHTML = `
                <strong style="display:block;color:#92400e;margin-bottom:6px;font-size:0.92rem;">⏳ 거래 원 확인 대기 중입니다</strong>
                <p style="margin:0 0 12px;font-size:0.82rem;color:#64748b;">관리자 확인이 완료되면 비밀번호 없이 바로 다운로드하실 수 있습니다. (안내받은 비밀번호 입력도 가능)</p>
                <a href="${escapeHtml(postUrl)}" class="nk-member-inline-btn" style="text-decoration:none;display:inline-flex;align-items:center;">자료 페이지로 이동 →</a>`;
        } else if (isProspect()) {
            gate.innerHTML = `
                <strong style="display:block;color:#172451;margin-bottom:6px;font-size:0.92rem;">🔒 원본 파일 무비밀번호 다운로드는 거래 회원 전용입니다</strong>
                <p style="margin:0 0 12px;font-size:0.82rem;color:#64748b;">뉴키즈와 거래 중이시라면 거래 원 전환 신청 후 비밀번호 없이 바로 받으실 수 있습니다.</p>
                <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;">
                    <button type="button" class="nk-member-inline-btn" style="background:#b85a17;border-color:#b85a17;" id="nk-doc-prev-upgrade">🔵 거래 원 전환 신청</button>
                    <a href="${escapeHtml(postUrl)}" class="nk-member-inline-btn" style="background:#fff;color:#172451;text-decoration:none;">비밀번호로 받기 →</a>
                </div>`;
            gate.querySelector('#nk-doc-prev-upgrade').addEventListener('click', () => {
                modal.hidden = true;
                requestClientUpgrade();
            });
        } else {
            gate.innerHTML = `
                <strong style="display:block;color:#172451;margin-bottom:6px;font-size:0.92rem;">🔒 전체 계획안 및 원본(HWP/PDF/PPT)은 거래 회원 확인 후 비밀번호 없이 받으실 수 있습니다</strong>
                <p style="margin:0 0 12px;font-size:0.82rem;color:#64748b;">거래 원 30초 간단 가입 후 확인되면 매번 비밀번호를 입력하지 않으셔도 됩니다.</p>
                <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;">
                    <button type="button" class="nk-member-inline-btn" style="background:#b85a17;border-color:#b85a17;" id="nk-doc-prev-signup">30초 간단 가입하기</button>
                    <a href="${escapeHtml(postUrl)}" class="nk-member-inline-btn" style="background:#fff;color:#172451;text-decoration:none;">자료 페이지로 이동 →</a>
                </div>`;
            gate.querySelector('#nk-doc-prev-signup').addEventListener('click', () => {
                modal.hidden = true;
                openSignupModal({ defaultTier: 'client', notice: '거래 원 선택 시 확인 후 자료실 전체를 비밀번호 없이 받으실 수 있습니다.' });
            });
        }
        modal.hidden = false;
    }

    // 전역 클릭·키보드 위임
    document.addEventListener('click', e => {
        if (e.target.closest('#nkMemberAuthBtn')) {
            e.preventDefault();
            if (isApproved()) openDrawer();
            else openLoginModal();
            return;
        }
        const actionBtn = e.target.closest('[data-nk-member-action]');
        if (actionBtn) {
            const act = actionBtn.dataset.nkMemberAction;
            if (act === 'login') openLoginModal();
            else if (act === 'signup') openSignupModal();
            else if (act === 'drawer') openDrawer();
            else if (act === 'logout') logout();
            return;
        }
    });

    document.addEventListener('keydown', e => {
        if (e.key !== 'Escape') return;
        const modal = document.getElementById('nk-member-login-modal');
        if (modal && !modal.hidden) { closeLoginModal(); return; }
        const drawer = document.getElementById('nk-member-drawer');
        if (drawer && !drawer.hidden) { closeDrawer(); return; }
        const printM = document.getElementById('nk-compare-print-modal');
        if (printM && !printM.hidden) { printM.hidden = true; return; }
        const docM = document.getElementById('nk-doc-preview-modal');
        if (docM && !docM.hidden) { docM.hidden = true; return; }
    });

    window.addEventListener('storage', e => {
        if (e.key === TOKEN_KEY) refresh();
    });

    window.NKMemberAuth = {
        TOKEN_KEY,
        getToken: readStoredToken,
        getApprovedToken: () => (isApproved() ? currentMember.token : null),
        getClientToken: () => (isClient() ? currentMember.token : null),
        getMember: () => (currentMember ? { ...currentMember } : null),
        getTier: () => getMemberTier(currentMember),
        isApproved,
        isClient,
        isProspect,
        isClientPending,
        ready,
        openLoginModal,
        openSignupModal,
        closeLoginModal,
        openDrawer,
        closeDrawer,
        requestClientUpgrade,
        submitSampleRequest,
        getScraps,
        toggleScrap,
        syncScrapsToCloud,
        openComparePrintModal,
        openResourcePreviewModal,
        logout,
        refresh,
        formatPhone,
        pinHash,
        isSessionInvalidError,
        handleSessionInvalid,
        syncUI
    };

    syncUI();
    ready();
})();

/* 뉴키즈 주문 앱 회원 공통 인증 모듈 (localStorage 'nk-order-token' 공유) */
(() => {
    'use strict';

    const TOKEN_KEY = 'nk-order-token';
    const USER_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7"/></svg>';

    let currentMember = null;   // 승인 완료('approved') 회원 정보만 유지
    let initPromise = null;
    let refreshSeq = 0;
    let modalSuccessCallback = null;
    let toastTimer = null;
    let returnFocusEl = null;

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

    function readStoredToken() {
        try { return localStorage.getItem(TOKEN_KEY) || null; } catch (_) { return null; }
    }

    function writeStoredToken(token) {
        try {
            if (token) localStorage.setItem(TOKEN_KEY, token);
            else localStorage.removeItem(TOKEN_KEY);
        } catch (_) {}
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
        toastTimer = setTimeout(() => { el.hidden = true; }, 3200);
    }

    function emitChange() {
        syncUI();
        window.dispatchEvent(new CustomEvent('nk-member-auth-change', {
            detail: { member: currentMember, token: currentMember ? currentMember.token : null }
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

    async function refresh() {
        const seq = ++refreshSeq;
        const sb = await waitForSupabase();
        if (seq !== refreshSeq) return currentMember;
        const storedToken = readStoredToken();
        if (!sb || !storedToken) {
            const changed = Boolean(currentMember);
            currentMember = null;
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
                    emitChange();
                } else {
                    currentMember = null;
                    syncUI();
                }
                return null;
            }
            if (data.status === 'approved') {
                currentMember = data;
                emitChange();
                return currentMember;
            }
            // pending / rejected 회원은 홈페이지에서 비로그인으로 취급하되,
            // 주문 앱 대기 화면 유지를 위해 nk-order-token은 삭제하지 않는다.
            currentMember = null;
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
        if (!initPromise) {
            initPromise = refresh();
        }
        return initPromise;
    }

    function logout(opts = {}) {
        // 진행 중인 이전 nk_me 응답이 로그아웃을 덮어쓰지 않도록 순번을 증가시킨다.
        refreshSeq++;
        // PC 홈페이지 로그아웃으로 휴대폰 주문 앱 세션이 끊기지 않도록 로컬 토큰만 삭제한다.
        writeStoredToken(null);
        currentMember = null;
        closePopover();
        if (typeof window.closeMobileMenu === 'function') window.closeMobileMenu(false);
        emitChange();
        if (!opts.silent) showToast('로그아웃되었습니다. (주문 앱 세션은 유지됩니다)');
    }

    function handleSessionInvalid(opts = {}) {
        writeStoredToken(null);
        currentMember = null;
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

    function togglePopover() {
        if (!currentMember) {
            openLoginModal();
            return;
        }
        const pop = document.getElementById('nkMemberPopover');
        const btn = document.getElementById('nkMemberAuthBtn');
        if (!pop || !btn) return;
        const willOpen = pop.hidden;
        pop.hidden = !willOpen;
        btn.setAttribute('aria-expanded', String(willOpen));
    }

    function syncUI() {
        const btn = document.getElementById('nkMemberAuthBtn');
        const pop = document.getElementById('nkMemberPopover');
        const drawerSlot = document.getElementById('nkMemberDrawerSlot');

        if (btn) {
            if (currentMember) {
                btn.classList.add('is-logged-in');
                btn.setAttribute('aria-label', `${currentMember.kg} 회원 메뉴 열기`);
                btn.innerHTML = `${USER_ICON}<span class="nk-ma-label">${escapeHtml(currentMember.kg || currentMember.name || '회원')}</span>`;
            } else {
                btn.classList.remove('is-logged-in');
                btn.setAttribute('aria-label', '주문 앱 회원 로그인');
                btn.setAttribute('aria-expanded', 'false');
                btn.innerHTML = `${USER_ICON}<span class="nk-ma-label">로그인</span>`;
            }
        }

        if (pop) {
            if (currentMember) {
                pop.innerHTML = `
                    <div class="nk-member-pop-head">
                        <strong>${escapeHtml(currentMember.kg)}</strong>
                        <span>${escapeHtml(currentMember.name)} · ${escapeHtml(currentMember.region || '')}</span>
                    </div>
                    <div class="nk-member-pop-links">
                        <a href="notice#reference"><span>자료실 바로가기</span><span aria-hidden="true">→</span></a>
                        <a href="notice#qna"><span>문의사항 게시판</span><span aria-hidden="true">→</span></a>
                        <a href="proposal?mode=lookup"><span>내 견적 요청</span><span aria-hidden="true">→</span></a>
                        <a href="app/"><span>주문 앱 열기</span><span aria-hidden="true">↗</span></a>
                        <button type="button" id="nkMemberLogoutBtn" class="is-logout">로그아웃</button>
                    </div>`;
                const logoutBtn = pop.querySelector('#nkMemberLogoutBtn');
                if (logoutBtn) logoutBtn.addEventListener('click', () => logout());
            } else {
                pop.hidden = true;
                pop.innerHTML = '';
            }
        }

        if (drawerSlot) {
            if (currentMember) {
                drawerSlot.innerHTML = `
                    <div class="nk-member-drawer-card">
                        <div class="nk-member-drawer-info">
                            <strong>${escapeHtml(currentMember.kg)}</strong>
                            <small>${escapeHtml(currentMember.name)} · 승인 회원</small>
                        </div>
                        <button type="button" class="nk-member-drawer-btn is-outline" data-nk-member-action="logout">로그아웃</button>
                    </div>`;
            } else {
                drawerSlot.innerHTML = `
                    <div class="nk-member-drawer-card">
                        <div class="nk-member-drawer-info">
                            <strong>주문 앱 회원 로그인</strong>
                            <small>자료실 · 문의 · 견적 자동 연동</small>
                        </div>
                        <button type="button" class="nk-member-drawer-btn" data-nk-member-action="login">로그인</button>
                    </div>`;
            }
        }
    }

    function ensureLoginModal() {
        let modal = document.getElementById('nk-member-login-modal');
        if (modal) return modal;

        modal = document.createElement('div');
        modal.id = 'nk-member-login-modal';
        modal.className = 'nk-member-modal-overlay';
        modal.setAttribute('role', 'dialog');
        modal.setAttribute('aria-modal', 'true');
        modal.setAttribute('aria-labelledby', 'nk-member-login-title');
        modal.hidden = true;
        modal.innerHTML = `
            <div class="nk-member-modal-card">
                <div class="nk-member-modal-head">
                    <h2 id="nk-member-login-title">주문 앱 회원 로그인</h2>
                    <button type="button" class="nk-member-modal-close" aria-label="로그인 창 닫기" data-nk-modal-close>×</button>
                </div>
                <p class="nk-member-modal-desc">승인된 주문 앱 회원은 자료실 잠금 해제, 문의글·견적서 계정 연동을 바로 이용하실 수 있습니다.</p>
                <p id="nk-member-login-notice" class="nk-member-modal-notice" hidden></p>
                <form id="nk-member-login-form" novalidate>
                    <div class="nk-member-modal-field">
                        <label for="nk-member-phone">휴대폰 번호</label>
                        <input type="tel" id="nk-member-phone" name="memberPhone" placeholder="010-0000-0000" maxlength="13" autocomplete="username" inputmode="tel" required>
                    </div>
                    <div class="nk-member-modal-field">
                        <label for="nk-member-pin">비밀번호 (주문 앱 PIN)</label>
                        <input type="password" id="nk-member-pin" name="memberPin" placeholder="숫자 비밀번호 입력" maxlength="20" autocomplete="current-password" inputmode="numeric" required>
                    </div>
                    <p id="nk-member-login-error" class="nk-member-modal-error" role="alert" hidden></p>
                    <button type="submit" id="nk-member-login-submit" class="nk-member-modal-submit">로그인</button>
                </form>
                <div class="nk-member-modal-foot">
                    아직 회원이 아니신가요? <a href="app/">주문 앱에서 가입 신청</a>
                </div>
            </div>`;

        modal.addEventListener('click', e => {
            if (e.target === modal || e.target.closest('[data-nk-modal-close]')) closeLoginModal();
        });

        const phoneInput = modal.querySelector('#nk-member-phone');
        phoneInput.addEventListener('input', e => {
            e.target.value = formatPhone(e.target.value);
        });

        const form = modal.querySelector('#nk-member-login-form');
        form.addEventListener('submit', async e => {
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
                let loginRes = await sb.rpc('nk_login', { p_phone: phone, p_pin: hash });
                if (loginRes.error && /NK_UPGRADE/i.test(String(loginRes.error.message || ''))) {
                    loginRes = await sb.rpc('nk_login_upgrade', { p_phone: phone, p_pin_old: pin, p_pin: hash });
                }
                if (loginRes.error || !loginRes.data) {
                    throw new Error(loginRes.error?.message || '번호나 비밀번호가 맞지 않아요.');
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
                modal.querySelector('#nk-member-pin').value = '';
                const cb = modalSuccessCallback;
                modalSuccessCallback = null;
                closeLoginModal();
                emitChange();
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

        document.body.appendChild(modal);
        return modal;
    }

    function openLoginModal(opts = {}) {
        closePopover();
        if (typeof window.closeMobileMenu === 'function') window.closeMobileMenu(false);
        const modal = ensureLoginModal();
        returnFocusEl = document.activeElement;
        modalSuccessCallback = typeof opts.onSuccess === 'function' ? opts.onSuccess : null;

        const noticeEl = modal.querySelector('#nk-member-login-notice');
        const errEl = modal.querySelector('#nk-member-login-error');
        if (opts.notice) {
            noticeEl.textContent = opts.notice;
            noticeEl.hidden = false;
        } else {
            noticeEl.textContent = '';
            noticeEl.hidden = true;
        }
        errEl.textContent = '';
        errEl.hidden = true;

        modal.hidden = false;
        setTimeout(() => {
            const phoneEl = modal.querySelector('#nk-member-phone');
            if (phoneEl) phoneEl.focus();
        }, 20);
    }

    function closeLoginModal() {
        const modal = document.getElementById('nk-member-login-modal');
        if (modal) modal.hidden = true;
        if (returnFocusEl && returnFocusEl.isConnected && typeof returnFocusEl.focus === 'function') {
            returnFocusEl.focus();
        }
        returnFocusEl = null;
    }

    // 전역 클릭·키보드 위임
    document.addEventListener('click', e => {
        if (e.target.closest('#nkMemberAuthBtn')) {
            e.preventDefault();
            togglePopover();
            return;
        }
        const actionBtn = e.target.closest('[data-nk-member-action]');
        if (actionBtn) {
            const act = actionBtn.dataset.nkMemberAction;
            if (act === 'login') openLoginModal();
            else if (act === 'logout') logout();
            return;
        }
        const pop = document.getElementById('nkMemberPopover');
        const wrap = document.getElementById('nkMemberAuthWrap');
        if (pop && !pop.hidden && wrap && !wrap.contains(e.target)) {
            closePopover();
        }
    });

    document.addEventListener('keydown', e => {
        if (e.key !== 'Escape') return;
        const modal = document.getElementById('nk-member-login-modal');
        if (modal && !modal.hidden) {
            closeLoginModal();
            return;
        }
        closePopover();
    });

    // 다른 탭에서 주문 앱 로그인/로그아웃 시 즉시 반영
    window.addEventListener('storage', e => {
        if (e.key === TOKEN_KEY) {
            refresh();
        }
    });

    window.NKMemberAuth = {
        TOKEN_KEY,
        getToken: readStoredToken,
        getApprovedToken: () => (currentMember && currentMember.status === 'approved' ? currentMember.token : null),
        getMember: () => (currentMember ? { ...currentMember } : null),
        isApproved: () => Boolean(currentMember && currentMember.status === 'approved'),
        ready,
        openLoginModal,
        closeLoginModal,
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

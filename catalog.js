/* Shared catalog lifecycle; page-specific rendering stays inside this closure. */
(() => {
    'use strict';
    const mode = document.body.dataset.catalog;
    if (mode !== 'events' && mode !== 'education') return;
    const isEvents = mode === 'events';
    const list = document.getElementById('post-list');
    const loading = document.getElementById('loading');
    const fallback = 'https://placehold.co/400x300/e0e0e0/666666?text=No+Image';
    let revision = 0;
    let ready = false;
    let currentItems = [];
    let searchQuery = '';
    let scrapOnly = false;
    let chipBar = null;
    let searchInput = null;
    let scrapFilterBtn = null;
    let scrapBar = null;
    const SCRAP_KEY = 'nk_catalog_scraps_v1';
    const extras = {
        culture: {
            heading: '📸 체험 활동 현장',
            get intro() {
                const ic = typeof window.nkMenuIcon === 'function' ? window.nkMenuIcon('culture', { className: 'nk-inline-icon' }) : '';
                return `<h3>${ic}<span>글로벌 리더로 자라나는 첫걸음</span></h3><p>매달 새로운 나라의 문화를 체험하며, 아이들의 시야를 넓혀줍니다.<br>원어민 선생님과 함께하는 즐거운 놀이 활동을 통해<br>자연스럽게 영어를 접하고 다문화 감수성을 키울 수 있습니다.</p>`;
            }
        }
    };

    function readScraps() {
        try {
            const raw = localStorage.getItem(SCRAP_KEY);
            const parsed = JSON.parse(raw || '[]');
            return Array.isArray(parsed) ? parsed.filter(x => x && x.id) : [];
        } catch (_) { return []; }
    }

    function writeScraps(items) {
        try {
            localStorage.setItem(SCRAP_KEY, JSON.stringify((items || []).slice(0, 30)));
        } catch (_) {}
    }

    function isScrapped(id) {
        return readScraps().some(x => String(x.id) === String(id));
    }

    function toggleScrap(item, code) {
        const listData = readScraps();
        const idStr = String(item.id);
        const exists = listData.some(x => String(x.id) === idStr);
        const next = exists
            ? listData.filter(x => String(x.id) !== idStr)
            : [{ id: idStr, title: String(item.title || ''), category: String(code || ''), type: isEvents ? 'EVENT' : 'EDU' }, ...listData];
        writeScraps(next);
        syncScrapUI();
        renderCards();
    }

    function ensureScrapBar() {
        if (scrapBar) return scrapBar;
        scrapBar = element('div', 'nk-sticky-summary catalog-scrap-bar');
        scrapBar.id = 'nk-catalog-scrap-bar';
        scrapBar.hidden = true;
        scrapBar.setAttribute('aria-live', 'polite');
        scrapBar.innerHTML = `
            <div class="nk-summary-bar">
                <div class="nk-summary-info">
                    <span class="nk-summary-badge">⭐ 찜 비교함</span>
                    <strong class="nk-summary-count" id="nk-cat-scrap-count">찜한 프로그램 0개</strong>
                </div>
                <div class="nk-summary-actions">
                    <button type="button" class="nk-summary-toggle" id="nk-cat-scrap-toggle" aria-expanded="false">목록 보기</button>
                    <button type="button" class="nk-summary-toggle" id="nk-cat-scrap-clear">비우기</button>
                    <button type="button" class="nk-summary-submit" id="nk-cat-scrap-quote">한 번에 견적 요청 →</button>
                </div>
            </div>
            <div class="nk-summary-detail" id="nk-cat-scrap-detail" hidden>
                <div class="nk-summary-chips" id="nk-cat-scrap-chips"></div>
            </div>`;
        document.body.appendChild(scrapBar);

        const toggleBtn = scrapBar.querySelector('#nk-cat-scrap-toggle');
        const detailEl = scrapBar.querySelector('#nk-cat-scrap-detail');
        toggleBtn.addEventListener('click', () => {
            const nextOpen = detailEl.hidden;
            detailEl.hidden = !nextOpen;
            toggleBtn.setAttribute('aria-expanded', String(nextOpen));
            toggleBtn.textContent = nextOpen ? '목록 닫기' : '목록 보기';
        });
        scrapBar.querySelector('#nk-cat-scrap-clear').addEventListener('click', () => {
            writeScraps([]);
            scrapOnly = false;
            syncScrapUI();
            renderCards();
        });
        scrapBar.querySelector('#nk-cat-scrap-quote').addEventListener('click', () => {
            const scraps = readScraps();
            if (!scraps.length) return;
            const ids = scraps.map(s => encodeURIComponent(s.id)).join(',');
            const cats = [...new Set(scraps.map(s => s.category).filter(Boolean))].map(c => encodeURIComponent(c)).join(',');
            location.href = `proposal?pickIds=${ids}${cats ? '&pickCat=' + cats : ''}`;
        });
        return scrapBar;
    }

    function syncScrapUI() {
        const scraps = readScraps();
        if (scrapFilterBtn) {
            scrapFilterBtn.textContent = `⭐ 찜 (${scraps.length})`;
            scrapFilterBtn.classList.toggle('is-active', scrapOnly);
            scrapFilterBtn.setAttribute('aria-pressed', String(scrapOnly));
        }
        const bar = ensureScrapBar();
        const countEl = bar.querySelector('#nk-cat-scrap-count');
        const chipsEl = bar.querySelector('#nk-cat-scrap-chips');
        const detailEl = bar.querySelector('#nk-cat-scrap-detail');
        const toggleBtn = bar.querySelector('#nk-cat-scrap-toggle');
        if (!scraps.length) {
            bar.hidden = true;
            if (detailEl) detailEl.hidden = true;
            if (toggleBtn) { toggleBtn.setAttribute('aria-expanded', 'false'); toggleBtn.textContent = '목록 보기'; }
            document.body.classList.remove('nk-has-summary');
            if (chipsEl) chipsEl.replaceChildren();
            return;
        }
        bar.hidden = false;
        document.body.classList.add('nk-has-summary');
        if (countEl) countEl.textContent = `찜한 프로그램 ${scraps.length}개`;
        if (chipsEl) {
            const frag = document.createDocumentFragment();
            scraps.forEach(s => {
                const chip = element('button', 'nk-summary-chip', `${s.title} ×`);
                chip.type = 'button';
                chip.setAttribute('aria-label', `${s.title} 찜 해제`);
                chip.addEventListener('click', () => {
                    writeScraps(readScraps().filter(x => String(x.id) !== String(s.id)));
                    syncScrapUI();
                    renderCards();
                });
                frag.appendChild(chip);
            });
            chipsEl.replaceChildren(frag);
        }
    }

    function element(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    }

    function categoryCode() {
        const hash = location.hash.slice(1);
        if (hash) return hash;
        if (!isEvents) return 'korean';
        const first = window.GLOBAL_CATEGORIES.find(category => category.type === 'EVENT');
        return first ? first.code : 'season';
    }

    function ensureControls() {
        if (chipBar || !list || !list.parentNode) return;
        const bar = element('div', 'catalog-controls');
        chipBar = element('nav', 'catalog-chip-bar');
        chipBar.setAttribute('aria-label', isEvents ? '행사 프로그램 분류' : '교육 프로그램 분류');

        const searchWrap = element('div', 'catalog-search-wrap');
        searchInput = element('input', 'catalog-search-input');
        searchInput.type = 'search';
        searchInput.placeholder = isEvents ? '행사명 빠른 검색...' : '교재명 빠른 검색...';
        searchInput.setAttribute('aria-label', searchInput.placeholder);
        searchInput.addEventListener('input', () => {
            searchQuery = searchInput.value.trim().toLowerCase();
            renderCards();
        });
        scrapFilterBtn = element('button', 'catalog-scrap-filter', '⭐ 찜 (0)');
        scrapFilterBtn.type = 'button';
        scrapFilterBtn.setAttribute('aria-pressed', 'false');
        scrapFilterBtn.addEventListener('click', () => {
            scrapOnly = !scrapOnly;
            syncScrapUI();
            renderCards();
        });
        searchWrap.append(searchInput, scrapFilterBtn);

        bar.append(chipBar, searchWrap);
        list.parentNode.insertBefore(bar, list);
        syncScrapUI();
    }

    function syncChips(code) {
        ensureControls();
        if (!chipBar) return;
        const targetType = isEvents ? 'EVENT' : 'EDU';
        const cats = (window.GLOBAL_CATEGORIES || []).filter(c => c.type === targetType);
        const frag = document.createDocumentFragment();
        cats.forEach(c => {
            const safeCode = typeof window.safeCategoryCode === 'function' ? window.safeCategoryCode(c.code) : String(c.code || '');
            if (!safeCode) return;
            const active = safeCode === code;
            const label = typeof window.nkCleanMenuName === 'function'
                ? window.nkCleanMenuName(c.name || safeCode)
                : (String(c.name || safeCode).replace(/^[^\p{L}\p{N}(]+/u, '').trim() || String(c.name || safeCode));
            const btn = element('button', 'catalog-chip' + (active ? ' is-active' : ''));
            btn.type = 'button';
            btn.dataset.code = safeCode;
            btn.setAttribute('aria-pressed', String(active));
            if (typeof window.nkMenuIcon === 'function') {
                const iconSpan = element('span', 'nk-chip-icon');
                iconSpan.setAttribute('aria-hidden', 'true');
                iconSpan.innerHTML = window.nkMenuIcon(safeCode, { name: label, type: targetType });
                btn.appendChild(iconSpan);
            }
            btn.appendChild(element('span', 'nk-chip-label', label));
            btn.addEventListener('click', () => {
                if (categoryCode() === safeCode) return;
                if (searchInput && searchInput.value) {
                    searchInput.value = '';
                    searchQuery = '';
                }
                scrapOnly = false;
                syncScrapUI();
                try {
                    const nextUrl = new URL('#' + safeCode, location.href);
                    history.replaceState(null, '', nextUrl.href);
                    window.dispatchEvent(new HashChangeEvent('hashchange'));
                } catch (_) {
                    location.hash = '#' + safeCode;
                }
            });
            frag.appendChild(btn);
        });
        chipBar.replaceChildren(frag);
        const activeBtn = chipBar.querySelector('.catalog-chip.is-active');
        if (activeBtn && chipBar.scrollWidth > chipBar.clientWidth) {
            const targetLeft = activeBtn.offsetLeft - (chipBar.clientWidth - activeBtn.offsetWidth) / 2;
            chipBar.scrollLeft = Math.max(0, targetLeft);
        }
    }

    function state(kind) {
        const box = element('div', 'catalog-state' + (kind === 'error' ? ' catalog-state-error' : ''));
        if (kind === 'error') {
            box.textContent = '데이터를 불러오는 중 오류가 발생했습니다. 페이지를 새로고침해 주세요.';
        } else if (kind === 'no-scrap') {
            box.append(element('div', 'catalog-state-icon', '⭐'), element('h3', '', '이 과목에서 찜한 항목이 없습니다.'), element('p', '', '마음에 드는 카드 우측 상단의 ☆ 버튼을 눌러 찜해 보세요.'));
        } else if (kind === 'no-match') {
            box.append(element('div', 'catalog-state-icon', '🔍'), element('h3', '', '검색 결과가 없습니다.'), element('p', '', '다른 검색어로 다시 찾아보시거나 검색어를 지워주세요.'));
        } else {
            box.append(element('div', 'catalog-state-icon', '📭'), element('h3', '', '현재 준비 중인 프로그램입니다.'), element('p', '', '새로운 콘텐츠가 곧 업데이트될 예정입니다. 조금만 기다려주세요!'));
        }
        list.replaceChildren(box);
    }

    function syncPage(code) {
        syncChips(code);
        const category = window.GLOBAL_CATEGORIES.find(item => item.code === code);
        const hero = document.getElementById('view-hero');
        if (category && hero) {
            if (category.hero_title) hero.querySelector('h1').innerHTML = window.sanitizeRichText(category.hero_title);
            if (category.hero_desc) hero.querySelector('p').innerHTML = window.sanitizeRichText(category.hero_desc);
        }
        if (!isEvents) return;
        const extra = extras[code] || {};
        const intro = document.getElementById('intro-section');
        intro.hidden = !extra.intro;
        document.getElementById('intro-box').innerHTML = extra.intro || '';
        document.getElementById('gallery-heading').textContent = extra.heading || '📸 활동 갤러리';
    }

    function imageSource(item) {
        let raw = isEvents ? (item.thumbnail_url || item.image_url) : item.thumbnail_url;
        if (isEvents) {
            try {
                const parsed = JSON.parse(raw);
                if (Array.isArray(parsed) && parsed.length) raw = parsed[0];
            } catch (_) {}
        }
        raw = typeof raw === 'string' ? raw : '';
        const youtube = isEvents ? window.getYoutubeId(raw) : null;
        if (youtube) return { src: `https://img.youtube.com/vi/${youtube}/hqdefault.jpg`, video: true };
        if (!raw) return { src: fallback, video: false };
        const src = isEvents && !/^https?:/i.test(raw) ? `${CONFIG.SUPABASE_URL}/storage/v1/object/public/post_images/${raw}` : raw;
        try {
            const url = new URL(src, location.href);
            if (url.protocol !== 'http:' && url.protocol !== 'https:') return { src: fallback, video: false };
            return { src: url.href, video: false };
        } catch (_) { return { src: fallback, video: false }; }
    }

    function card(item) {
        const code = categoryCode();
        const link = element('a', 'card catalog-card' + (isEvents ? '' : ' post-card'));
        link.href = `view?id=${encodeURIComponent(item.id)}`;
        if (isEvents && typeof item.link_url === 'string' && item.link_url.trim()) {
            const raw = item.link_url.trim();
            try {
                const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : 'https://' + raw);
                if (url.protocol === 'http:' || url.protocol === 'https:') {
                    link.href = url.href; link.target = '_blank'; link.rel = 'noopener noreferrer';
                    const icon = element('div', 'link-icon', '🔗');
                    icon.setAttribute('aria-hidden', 'true');
                    link.appendChild(icon);
                }
            } catch (_) {}
        }
        const scrapped = isScrapped(item.id);
        const scrapBtn = element('button', 'catalog-scrap-btn' + (scrapped ? ' is-scrapped' : ''), scrapped ? '★' : '☆');
        scrapBtn.type = 'button';
        scrapBtn.dataset.scrapId = String(item.id);
        scrapBtn.setAttribute('aria-pressed', String(scrapped));
        scrapBtn.setAttribute('aria-label', `${String(item.title || '프로그램')} ${scrapped ? '찜 해제' : '찜하기'}`);
        scrapBtn.title = scrapped ? '찜 해제' : '견적 비교함에 찜하기';
        scrapBtn.addEventListener('click', e => {
            e.preventDefault();
            e.stopPropagation();
            toggleScrap(item, code);
        });
        link.appendChild(scrapBtn);

        const source = imageSource(item);
        const frame = element('div', 'card-img-wrap' + (isEvents ? '' : ' post-thumb'));
        const image = element('img', 'card-img');
        image.src = source.src; image.alt = String(item.title || ''); image.loading = 'lazy';
        image.addEventListener('error', () => { image.src = fallback; }, { once: true });
        frame.appendChild(image);
        if (source.video) {
            const play = element('span', 'catalog-play', '▶');
            play.setAttribute('aria-hidden', 'true'); frame.appendChild(play);
        }
        const body = element('div', 'card-body catalog-card-body' + (isEvents ? '' : ' post-info'));
        body.appendChild(element(isEvents ? 'div' : 'h3', 'card-title catalog-card-title' + (isEvents ? '' : ' post-title'), String(item.title || '')));
        link.append(frame, body);
        return link;
    }

    function renderCards() {
        if (!currentItems.length) { state('empty'); return; }
        let filtered = currentItems;
        if (scrapOnly) {
            const ids = new Set(readScraps().map(s => String(s.id)));
            filtered = filtered.filter(it => ids.has(String(it.id)));
            if (!filtered.length) { state('no-scrap'); return; }
        }
        if (searchQuery) {
            filtered = filtered.filter(it => String(it.title || '').toLowerCase().includes(searchQuery));
        }
        if (!filtered.length) { state('no-match'); return; }
        const fragment = document.createDocumentFragment();
        filtered.forEach(item => fragment.appendChild(card(item)));
        list.replaceChildren(fragment);
    }

    async function load() {
        if (!ready) return;
        const request = ++revision;
        const code = categoryCode();
        syncPage(code);
        loading.classList.add('is-loading');
        list.setAttribute('aria-busy', 'true');
        list.replaceChildren();
        currentItems = [];
        try {
            const nowIso = new Date().toISOString();
            let query = window.sb.from('total_posts')
                .select(isEvents
                    ? 'id, title, thumbnail_url, image_url, link_url, created_at, publish_at, is_draft'
                    : 'id, title, thumbnail_url, created_at, video_url, publish_at, is_draft')
                .eq('category', code).eq('is_visible', true).neq('is_draft', true);
            if (!isEvents) query = query.or('video_url.neq.ORDER_ITEM,video_url.is.null');
            else query = query.or(`publish_at.is.null,publish_at.lte.${nowIso}`);
            const { data, error } = await query.order('order_num', { ascending: true }).order('created_at', { ascending: false });
            if (request !== revision) return;
            if (error) throw error;
            const nowMs = Date.now();
            currentItems = (data || []).filter(item => item.is_draft !== true && (!item.publish_at || new Date(item.publish_at).getTime() <= nowMs));
            syncScrapUI();
            renderCards();
        } catch (error) {
            if (request === revision) { console.error('목록 로드 오류:', error); state('error'); }
        } finally {
            if (request === revision) { loading.classList.remove('is-loading'); list.setAttribute('aria-busy', 'false'); }
        }
    }

    function start() {
        const deadline = Date.now() + 10000;
        const timer = setInterval(() => {
            if (window.sb && Array.isArray(window.GLOBAL_CATEGORIES) && window.GLOBAL_CATEGORIES.length) {
                clearInterval(timer); ready = true; load();
            } else if (Date.now() >= deadline) {
                clearInterval(timer); loading.classList.remove('is-loading'); state('error');
            }
        }, 100);
        window.addEventListener('hashchange', load);
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
    else start();
})();

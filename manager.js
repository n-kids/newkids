/* =========================================
   뉴키즈(New Kids) 프로젝트 코어 관리 파일 (manager.js)
   ========================================= */

// 1. 페이지 새로고침 시 스크롤 최상단 고정
if ('scrollRestoration' in history) {
    history.scrollRestoration = 'manual';
}
window.scrollTo(0, 0);
window.addEventListener('beforeunload', () => {
    if (window.__nkSuppressUnloadScroll) return;
    window.scrollTo(0, 0);
});

function getNkPageSlug(pathname) {
    const raw = (String(pathname ?? location.pathname).split('/').pop() || '').toLowerCase();
    return raw.replace(/\.html$/i, '') || 'index';
}
window.getNkPageSlug = getNkPageSlug;

// 1-2. 같은 페이지 내 카테고리(해시) 전환은 히스토리에 새 항목을 만들지 않고 현재 항목을 교체
//      (게시판을 여러 번 바꿔도 뒤로가기 시 직전 페이지로 바로 돌아가도록 하기 위함)
document.addEventListener('click', function (e) {
    const a = e.target.closest && e.target.closest('a[href]');
    if (!a) return;
    const href = a.getAttribute('href') || '';
    // 대상: notice/program/child 페이지 + 해시 조합 링크(카테고리 전환)
    if (!/^(?:\/|\.\/)?(notice|program|child)(?:\.html)?#.+/i.test(href)) return;
    try {
        const target = new URL(href, location.href);
        if (target.origin !== location.origin || getNkPageSlug(target.pathname) !== getNkPageSlug(location.pathname)) return; // 다른 페이지로의 이동은 정상 처리
        if (target.hash === location.hash) return;
        e.preventDefault();
        const cleanPathname = target.pathname.replace(/\/index\.html$/i, '/').replace(/\.html$/i, '');
        history.replaceState(null, '', cleanPathname + target.search + target.hash);
        window.dispatchEvent(new HashChangeEvent('hashchange'));
    } catch (err) { /* URL 파싱 실패 시 기본 동작 유지 */ }
});

// 2. 전역 변수 및 기본 카테고리 정의
window.GLOBAL_CATEGORIES = [];
window.NO_IMAGE_URL = "https://placehold.co/400x300/e0e0e0/666666?text=No+Image";

const DEFAULT_CATEGORIES = [
    { code: 'korean', name: '한글', type: 'EDU' },
    { code: 'reading', name: '독서', type: 'EDU' },
    { code: 'english', name: '영어', type: 'EDU' },
    { code: 'math', name: '수학', type: 'EDU' },
    { code: 'science', name: '과학', type: 'EDU' },
    { code: 'art', name: '미술', type: 'EDU' },
    { code: 'environment', name: '환경', type: 'EDU' },
    { code: 'nuri', name: '누리과정', type: 'EDU' },
    { code: 'infant', name: '영아', type: 'EDU' },
    { code: 'special', name: '기타(특색)', type: 'EDU' },
    { code: 'culture', name: '원어민 행사', type: 'EVENT' },
    { code: 'season', name: '시즌 테마 행사', type: 'EVENT' },
    { code: 'play', name: '놀이행사', type: 'EVENT' },
    { code: 'notice', name: '공지사항', type: 'BOARD' },
    { code: 'qna', name: '문의사항', type: 'BOARD' },
    { code: 'reference', name: '자료실', type: 'BOARD' },
    { code: 'proposal', name: '견적 요청', type: 'PAGE' }
];

// 2-2. 홈페이지 전체 메뉴 통일 아이콘 시스템 (업로드된 메인 아이콘 세트 기준)
const NK_ICON_DOT = 'stroke="none" fill="#172451"';
const NK_MENU_ICONS = {
    korean: `<rect x="8" y="8" width="32" height="32" rx="9" fill="#FFD9C4"/><path d="M26.91 16.88L29.06 16.88L29.06 22.59L31.22 22.59L31.13 24.38L29.06 24.38L29.06 31.78L26.91 31.78ZM18 18.38L25.13 18.38L24.75 21.84L24.19 23.53L23.44 24.94L21.66 27.09L18.47 29.25L17.25 27.56L19.22 26.44L21.19 24.56L22.41 22.41L22.78 21.19L22.88 20.06L18 20.06Z" fill="#172451" fill-rule="evenodd" stroke="none"/>`,
    reading: `<path d="M24 14c-4-3-10-4-16-3v24c6-1 12 0 16 3 4-3 10-4 16-3V11c-6-1-12 0-16 3z" fill="#FFE9A8"/><path d="M24 14v24"/>`,
    english: `<path d="M9 10h30a4 4 0 0 1 4 4v15a4 4 0 0 1-4 4H22l-8 7v-7H9a4 4 0 0 1-4-4V14a4 4 0 0 1 4-4z" fill="#CFE2F7"/><path d="M30.66 18.47L32.16 18.56L33.28 19.31L32.72 20.25L31.5 19.69L30.38 19.88L29.81 20.34L29.34 21.38L29.34 23.06L29.63 23.91L30.09 24.47L30.66 24.75L31.78 24.75L32.81 24.09L33.47 24.84L32.72 25.69L31.59 26.06L30.19 25.97L28.97 25.31L28.41 24.66L27.84 23.16L27.84 21.38L28.31 20.06L29.25 19.03ZM16.5 18.56L18.28 18.66L20.53 25.88L19.03 25.88L18.47 24L16.13 24L15.66 25.88L14.16 25.88ZM21.47 18.56L24.94 18.66L25.59 18.84L26.34 19.5L26.53 20.06L26.34 21.28L25.88 21.84L25.5 21.94L26.25 22.31L26.81 23.06L26.81 24.47L26.25 25.31L24.94 25.88L21.47 25.88ZM22.97 19.69L22.88 21.56L24.38 21.56L25.03 21.09L25.13 20.44L24.75 19.88L24.19 19.69ZM17.34 19.78L16.5 22.88L18.19 22.88ZM23.06 22.59L22.88 22.69L22.88 24.75L24.66 24.75L25.22 24.47L25.5 23.53L25.13 22.88L24.75 22.69Z" fill="#172451" fill-rule="evenodd" stroke="none"/>`,
    math: `<rect x="7" y="7" width="15" height="15" rx="4" fill="#FFD9C4"/><rect x="26" y="7" width="15" height="15" rx="4" fill="#FFE9A8"/><rect x="7" y="26" width="15" height="15" rx="4" fill="#D3EBDC"/><rect x="26" y="26" width="15" height="15" rx="4" fill="#CFE2F7"/><path d="M14.5 11.5v6M11.5 14.5h6M30 14.5h7M11.8 30.8l5.4 5.4M17.2 30.8l-5.4 5.4M30 31.5h7M30 35.5h7"/>`,
    science: `<path d="M21 8v11L10.5 36.5A3 3 0 0 0 13.1 41h21.8a3 3 0 0 0 2.6-4.5L27 19V8" fill="#fff"/><path d="M14.6 30h18.8l3.3 5.6a2.4 2.4 0 0 1-2.1 3.6H13.4a2.4 2.4 0 0 1-2.1-3.6z" fill="#A9D6BA" stroke="none"/><path d="M21 8v11L10.5 36.5A3 3 0 0 0 13.1 41h21.8a3 3 0 0 0 2.6-4.5L27 19V8M18 8h12"/><circle cx="21" cy="35" r="1.6" ${NK_ICON_DOT}/><circle cx="27" cy="33" r="1.3" ${NK_ICON_DOT}/>`,
    art: `<path d="M24 7C14 7 7 14.5 7 23.5S14 41 23 41c3 0 4-2 3-4.5s0-4.5 3-4.5h4c4.5 0 8-3 8-8C41 14 33.5 7 24 7z" fill="#FFE9A8"/><circle cx="16" cy="21" r="2.8" fill="#E8956B" stroke="none"/><circle cx="23" cy="14.5" r="2.8" fill="#7FA7D9" stroke="none"/><circle cx="31" cy="17.5" r="2.8" fill="#8DB8A0" stroke="none"/><circle cx="16" cy="30" r="2.8" fill="#F29BB0" stroke="none"/>`,
    environment: `<path d="M24 41V22"/><path d="M24 25c0-8-6-13-15-13 0 9 6 13 15 13z" fill="#D3EBDC"/><path d="M24 21c0-7 5-12 14-12 0 8-5 12-14 12z" fill="#A9D6BA"/><path d="M14 41h20"/>`,
    nuri: `<path d="M6 36a18 18 0 0 1 36 0" stroke="#E8956B" stroke-width="5"/><path d="M12.5 36a11.5 11.5 0 0 1 23 0" stroke="#F2C14E" stroke-width="5"/><path d="M19 36a5 5 0 0 1 10 0" stroke="#8DB8A0" stroke-width="5"/>`,
    infant: `<circle cx="13" cy="14" r="5" fill="#F3D2B3"/><circle cx="35" cy="14" r="5" fill="#F3D2B3"/><circle cx="24" cy="26" r="15" fill="#F3D2B3"/><ellipse cx="24" cy="31" rx="6" ry="4.5" fill="#fff"/><circle cx="18.5" cy="23" r="1.7" ${NK_ICON_DOT}/><circle cx="29.5" cy="23" r="1.7" ${NK_ICON_DOT}/><path d="M22.5 29.5h3M24 29.5v2.5"/>`,
    special: `<path d="M24 6l5.3 11 12 1.6-8.8 8.3 2.2 11.9L24 33l-10.7 5.8 2.2-11.9-8.8-8.3 12-1.6z" fill="#FFE08A"/>`,
    coding: `<path d="M24 15V10"/><circle cx="24" cy="8" r="2.6" fill="#E8956B"/><rect x="10" y="15" width="28" height="22" rx="7" fill="#CFE2F7"/><circle cx="18" cy="25" r="2.4" ${NK_ICON_DOT}/><circle cx="30" cy="25" r="2.4" ${NK_ICON_DOT}/><path d="M20 31h8M6 23v8M42 23v8"/>`,
    culture: `<circle cx="24" cy="24" r="16" fill="#CFE2F7"/><path d="M8 24h32M24 8c5 4.5 7 10 7 16s-2 11.5-7 16c-5-4.5-7-10-7-16s2-11.5 7-16z"/>`,
    season: `<path d="M18 29c0 5 4 6 5 12M31 31c0 4-3 6-6 10"/><path d="M18 8c-5.5 0-9 4.4-9 9.5C9 24 14 28 18 29c4-1 9-5 9-11.5C27 12.4 23.5 8 18 8z" fill="#FFC7B0"/><path d="M31 14c-4.4 0-7.5 3.6-7.5 7.8 0 5.2 4 8.5 7.5 9.2 3.5-.7 7.5-4 7.5-9.2C38.5 17.6 35.4 14 31 14z" fill="#FFE08A"/>`,
    performance: `<path d="M24 40S7 30 7 18.5A8.5 8.5 0 0 1 24 14a8.5 8.5 0 0 1 17 4.5C41 30 24 40 24 40z" fill="#FFC9D4"/>`,
    reference: `<path d="M6 15a4 4 0 0 1 4-4h8l4 4h16a4 4 0 0 1 4 4v16a4 4 0 0 1-4 4H10a4 4 0 0 1-4-4z" fill="#FFE08A"/><path d="M6 21h36M24 25v10M19.5 30.5 24 35l4.5-4.5"/>`,
    notice: `<path d="M9 20v8a2 2 0 0 0 2 2h5l14 8V10L16 18h-5a2 2 0 0 0-2 2z" fill="#FFD9C4"/><path d="M16 30l2 9h4l-2-8.5M36 19a6 6 0 0 1 0 10"/>`,
    qna: `<path d="M24 8c9.4 0 17 6.3 17 14s-7.6 14-17 14c-2 0-4-.3-5.7-.8L10 40l1.6-7.6C8.7 29.9 7 26.1 7 22 7 14.3 14.6 8 24 8z" fill="#D3EBDC"/><path d="M20 19a4 4 0 1 1 5.5 3.7c-1 .4-1.5 1.2-1.5 2.3v1"/><circle cx="24" cy="30.5" r="1.5" ${NK_ICON_DOT}/>`,
    home: `<path d="M8 22 24 9l16 13v17a2 2 0 0 1-2 2h-9V30h-10v11H10a2 2 0 0 1-2-2z" fill="#FFD9C4"/><path d="M5 24.5 24 9l19 15.5"/>`,
    proposal: `<rect x="10" y="9" width="28" height="32" rx="5" fill="#FFE9A8"/><rect x="17" y="6" width="14" height="6" rx="3" fill="#FFD9C4"/><path d="M16 20h16M16 27h16M16 34h10"/>`,
    order: `<path d="M8 17 24 9l16 8v15l-16 8-16-8z" fill="#FFD9C4"/><path d="M8 17l16 8 16-8M24 25v15M16 13l16 8"/>`
};
window.NK_MENU_ICONS = NK_MENU_ICONS;

const NK_UPLOADED_ICON_KEYS = new Set([
    'korean', 'reading', 'english', 'math', 'science', 'art', 'environment',
    'nuri', 'infant', 'special', 'coding', 'culture', 'season', 'performance',
    'reference', 'notice', 'qna'
]);

window.nkCleanMenuName = function (rawName) {
    const str = String(rawName || '').trim();
    if (!str) return '';
    return str.replace(/^[^\p{L}\p{N}(]+/u, '').trim() || str;
};

window.nkResolveMenuIconKey = function (code, rawName, type) {
    const c = String(code || '').trim().toLowerCase();
    if (c && Object.prototype.hasOwnProperty.call(NK_MENU_ICONS, c)) return c;
    const aliasMap = {
        play: 'performance',
        edu: 'reading',
        child: 'reading',
        curriculum: 'reading',
        event: 'season',
        events: 'season',
        program: 'season',
        board: 'notice',
        ref: 'reference',
        inquiry: 'qna',
        quote: 'proposal'
    };
    if (c && aliasMap[c]) return aliasMap[c];

    const label = window.nkCleanMenuName(rawName);
    if (label) {
        if (/한글/.test(label)) return 'korean';
        if (/독서|교재/.test(label)) return 'reading';
        if (/영어/.test(label)) return 'english';
        if (/수학/.test(label)) return 'math';
        if (/과학/.test(label)) return 'science';
        if (/미술/.test(label)) return 'art';
        if (/환경|생태/.test(label)) return 'environment';
        if (/누리/.test(label)) return 'nuri';
        if (/영아/.test(label)) return 'infant';
        if (/코딩/.test(label)) return 'coding';
        if (/특색|기타/.test(label)) return 'special';
        if (/원어민|문화/.test(label)) return 'culture';
        if (/부모|참여|공연|놀이/.test(label)) return 'performance';
        if (/시즌|테마|행사/.test(label)) return 'season';
        if (/자료/.test(label)) return 'reference';
        if (/공지|알림|소식/.test(label)) return 'notice';
        if (/문의|질문|상담|qna/i.test(label)) return 'qna';
        if (/견적|제안/.test(label)) return 'proposal';
        if (/발주|주문/.test(label)) return 'order';
        if (/^홈$/.test(label)) return 'home';
    }

    const t = String(type || '').toUpperCase();
    if (t === 'EDU') return 'special';
    if (t === 'EVENT') return 'season';
    if (t === 'BOARD') return 'notice';
    if (t === 'PAGE') return 'proposal';
    return 'special';
};

window.nkMenuIconUrl = function (code, opts) {
    const options = opts || {};
    let key = window.nkResolveMenuIconKey(code, options.name, options.type);
    if (!NK_UPLOADED_ICON_KEYS.has(key)) key = 'special';
    const isPng = options.format === 'png';
    const folder = isPng ? (options.withBg ? 'png-bg' : 'png') : (options.withBg ? 'svg-bg' : 'svg');
    return `icons/${folder}/${key}.${isPng ? 'png' : 'svg'}`;
};

window.nkMenuIcon = function (code, opts) {
    const options = opts || {};
    const key = window.nkResolveMenuIconKey(code, options.name, options.type);
    const inner = NK_MENU_ICONS[key] || NK_MENU_ICONS.special;
    const cls = options.className ? ` class="${String(options.className).replace(/[^a-zA-Z0-9_ -]/g, '')}"` : '';
    if (options.withBg) {
        return `<svg${cls} viewBox="0 0 80 80" aria-hidden="true" focusable="false"><rect x="0" y="0" width="80" height="80" rx="24" fill="#eef1f8"/><g transform="translate(12, 12) scale(1.166667)" fill="none" stroke="#172451" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${inner}</g></svg>`;
    }
    return `<svg${cls} viewBox="0 0 48 48" fill="none" stroke="#172451" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${inner}</svg>`;
};

// 2-3. 첨부파일 확장자별 통일 SVG 아이콘 시스템 (자료실 미리보기 · 게시글 상세 공통)
const NK_FILE_ICON_TYPES = {
    pdf: {
        label: 'PDF', bg: '#FFF1F1', fold: '#FFD6D6', badge: '#DC4C4C',
        mark: '<path d="M15 16h9M15 20.5h14" stroke="#B85353" stroke-width="2.1"/>'
    },
    hwp: {
        label: 'HWP', bg: '#EEF6FF', fold: '#CFE3FF', badge: '#2B6CE6',
        mark: '<path d="M15 16h8M15 20.5h15" stroke="#4D7AC9" stroke-width="2.1"/>'
    },
    ppt: {
        label: 'PPT', bg: '#FFF3E8', fold: '#FFDCC2', badge: '#D6631E',
        mark: '<rect x="15" y="13.5" width="4" height="7" rx="1" fill="#F19B62" stroke="none"/><rect x="21" y="11.5" width="4" height="9" rx="1" fill="#E17736" stroke="none"/><rect x="27" y="15.5" width="4" height="5" rx="1" fill="#F5B58A" stroke="none"/>'
    },
    xls: {
        label: 'XLS', bg: '#EDFBF3', fold: '#C8F0D8', badge: '#1E8E5A',
        mark: '<rect x="15" y="12.5" width="14" height="8" rx="1.5" fill="#BFE8CF" stroke="#2A7B55" stroke-width="1.5"/><path d="M22 12.5v8M15 16.5h14" stroke="#2A7B55" stroke-width="1.5"/>'
    },
    doc: {
        label: 'DOC', bg: '#EEF2FF', fold: '#D3DCFF', badge: '#3A56C5',
        mark: '<path d="M15 15.5h9M15 20h15" stroke="#536BC4" stroke-width="2.1"/>'
    },
    zip: {
        label: 'ZIP', bg: '#FFF9E0', fold: '#FFEBA8', badge: '#C07D0E',
        mark: '<path d="M20 9.5h4M20 13.5h4M20 17.5h4" stroke="#A66D0B" stroke-width="2.2"/><circle cx="22" cy="21" r="1.5" fill="#A66D0B" stroke="none"/>'
    },
    img: {
        label: 'IMG', bg: '#EDF9F8', fold: '#C5ECE9', badge: '#158287',
        mark: '<circle cx="18" cy="14" r="2.2" fill="#F2B84B" stroke="none"/><path d="M14.5 21l4.8-4.5 3.6 3.2 2.4-2.1 3.7 3.4z" fill="#63B8B4" stroke="none"/>'
    },
    video: {
        label: 'MP4', bg: '#F3F0FF', fold: '#DDD5FF', badge: '#6941C6',
        mark: '<path d="M19.5 11.8l8.2 4.7-8.2 4.7z" fill="#7C5CD6" stroke="#172451" stroke-width="1.6"/>'
    },
    audio: {
        label: 'MP3', bg: '#FFF0F6', fold: '#FFD1E4', badge: '#C63B74',
        mark: '<path d="M20 19.5v-6.8l7-1.7v6.8" stroke="#C63B74" stroke-width="1.9"/><circle cx="18.2" cy="20" r="2" fill="#C63B74" stroke="none"/><circle cx="25.2" cy="18.3" r="2" fill="#C63B74" stroke="none"/>'
    },
    file: {
        label: 'FILE', bg: '#F4F6FA', fold: '#DDE3EE', badge: '#4E6280',
        mark: '<path d="M15 15.5h9M15 20h14" stroke="#64748B" stroke-width="2.1"/>'
    }
};

window.nkResolveFileIconSpec = function (filenameOrExt) {
    const raw = String(filenameOrExt || '').trim().toLowerCase();
    const parts = raw.split('.');
    const ext = (parts.length > 1 ? parts.pop() : raw).replace(/[^a-z0-9]/g, '');
    if (ext === 'pdf') return Object.assign({ ext, key: 'pdf' }, NK_FILE_ICON_TYPES.pdf);
    if (ext === 'hwp' || ext === 'hwpx') return Object.assign({ ext, key: 'hwp' }, NK_FILE_ICON_TYPES.hwp);
    if (ext === 'ppt' || ext === 'pptx') return Object.assign({ ext, key: 'ppt' }, NK_FILE_ICON_TYPES.ppt);
    if (ext === 'xls' || ext === 'xlsx' || ext === 'csv') return Object.assign({ ext, key: 'xls' }, NK_FILE_ICON_TYPES.xls);
    if (ext === 'doc' || ext === 'docx') return Object.assign({ ext, key: 'doc' }, NK_FILE_ICON_TYPES.doc);
    if (ext === 'zip' || ext === 'rar' || ext === '7z' || ext === 'tar' || ext === 'gz') return Object.assign({ ext, key: 'zip' }, NK_FILE_ICON_TYPES.zip);
    if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg'].includes(ext)) return Object.assign({ ext, key: 'img' }, NK_FILE_ICON_TYPES.img);
    if (['mp4', 'avi', 'mov', 'webm', 'mkv', 'wmv'].includes(ext)) {
        return Object.assign({ ext, key: 'video' }, NK_FILE_ICON_TYPES.video, { label: ext === 'mp4' ? 'MP4' : 'VID' });
    }
    if (['mp3', 'wav', 'm4a', 'ogg', 'flac', 'aac'].includes(ext)) {
        return Object.assign({ ext, key: 'audio' }, NK_FILE_ICON_TYPES.audio, { label: ext === 'mp3' ? 'MP3' : 'AUD' });
    }
    return Object.assign({ ext, key: 'file' }, NK_FILE_ICON_TYPES.file);
};

window.nkFileIcon = function (filenameOrExt, opts) {
    const options = opts || {};
    const spec = window.nkResolveFileIconSpec(filenameOrExt);
    const cls = options.className ? ` class="${String(options.className).replace(/[^a-zA-Z0-9_ -]/g, '')}"` : ' class="nk-file-svg"';
    const fontSize = spec.label.length >= 4 ? '10.2' : '11.4';
    return `<svg${cls} viewBox="0 0 48 48" fill="none" stroke="#172451" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">`
        + `<path d="M12 5.5h17l10 10V40a3.5 3.5 0 0 1-3.5 3.5h-23.5A3.5 3.5 0 0 1 8.5 40V9A3.5 3.5 0 0 1 12 5.5z" fill="${spec.bg}" stroke-width="2.2"/>`
        + `<path d="M29 5.5v7a3 3 0 0 0 3 3h7z" fill="${spec.fold}" stroke-width="2"/>`
        + spec.mark
        + `<rect x="4.5" y="25" width="39" height="15.5" rx="4.5" fill="${spec.badge}" stroke="#172451" stroke-width="2"/>`
        + `<text x="24" y="36.8" text-anchor="middle" fill="#FFFFFF" stroke="none" font-family="Pretendard, system-ui, -apple-system, sans-serif" font-size="${fontSize}" font-weight="900" letter-spacing="0.4">${spec.label}</text>`
        + `</svg>`;
};

// 3. 유틸리티 함수 (색상 변환, HTML 이스케이프)
function hexToRgba(hex, opacity) {
    if (!hex) return `rgba(26, 60, 110, ${opacity})`;
    hex = hex.replace('#', '');
    if (hex.length === 3) hex = hex.split('').map(c => c + c).join('');
    const r = parseInt(hex.substring(0, 2), 16);
    const g = parseInt(hex.substring(2, 4), 16);
    const b = parseInt(hex.substring(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${opacity})`;
}

window.escapeHtml = function (text) {
    if (text === null || text === undefined) return "";
    return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;");
};
window.loadPostCustomFonts = function (html) {
    const str = String(html || "");
    const m = str.match(/<!--\s*NK_CUSTOM_FONTS_V1:([\s\S]*?)\s*-->/);
    if (!m) return;
    let list = [];
    try {
        const parsed = JSON.parse(decodeURIComponent(m[1].trim()));
        if (Array.isArray(parsed)) list = parsed;
    } catch (_) {
        return;
    }
    const loaded = new Set(
        Array.from(document.querySelectorAll("[data-nk-font-url]")).map(el => el.getAttribute("data-nk-font-url"))
    );
    list.forEach(item => {
        if (!item || !item.url) return;
        let parsedUrl;
        try {
            parsedUrl = new URL(String(item.url).trim());
        } catch (_) {
            return;
        }
        if (parsedUrl.protocol !== "https:") return;
        const safeHref = parsedUrl.href;
        if (loaded.has(safeHref)) return;
        loaded.add(safeHref);

        if (/\.(?:woff2|woff|ttf|otf)(?:[?#].*)?$/i.test(safeHref)) {
            const rawName = String(item.cssName || item.family || "")
                .split(",")[0]
                .replace(/['"\\;{}<>\r\n]/g, "")
                .trim();
            if (!rawName) return;
            const style = document.createElement("style");
            style.setAttribute("data-nk-font-url", safeHref);
            style.textContent = `@font-face { font-family: '${rawName}'; src: url('${safeHref}'); font-display: swap; }`;
            document.head.appendChild(style);
        } else {
            const link = document.createElement("link");
            link.rel = "stylesheet";
            link.href = safeHref;
            link.setAttribute("data-nk-font-url", safeHref);
            document.head.appendChild(link);
        }
    });
};

window.sanitizeHtml = function (html) {
    if (typeof window.loadPostCustomFonts === "function") { window.loadPostCustomFonts(html); }
    const allowedTags = new Set(["A","B","BLOCKQUOTE","BR","CODE","DIV","EM","FIGCAPTION","FIGURE","H1","H2","H3","H4","H5","H6","HR","I","IFRAME","IMG","LI","OL","P","PRE","S","SPAN","STRONG","SUB","SUP","TABLE","TBODY","TD","TFOOT","TH","THEAD","TR","U","UL"]);
    const allowedAttrs = new Set(["alt","colspan","height","href","src","title","width","rowspan","class","style"]);
    const safeUrl = (value, image) => {
        const v = String(value || "").trim();
        if (/^\s*(?:javascript|data|vbscript):/i.test(v)) return false;
        if (/^(?:https?:|mailto:|tel:)/i.test(v)) return !image || /^https?:/i.test(v);
        return !/^[a-z][a-z0-9+.-]*:/i.test(v) && !v.startsWith("//");
    };
    const clean = node => {
        if (node.nodeType === Node.TEXT_NODE) return document.createTextNode(node.nodeValue);
        if (node.nodeType !== Node.ELEMENT_NODE) return document.createDocumentFragment();
        if (!allowedTags.has(node.tagName)) {
            const fragment = document.createDocumentFragment();
            Array.from(node.childNodes).forEach(child => fragment.appendChild(clean(child)));
            return fragment;
        }
        if (node.tagName === "IFRAME") {
            const src = node.getAttribute("src") || "";
            const match = src.match(/^https:\/\/www\.youtube(?:-nocookie)?\.com\/embed\/([A-Za-z0-9_-]{11})(?:[?#][A-Za-z0-9_=&%-]*)?$/i);
            if (!match) return document.createDocumentFragment();
            const iframe = document.createElement("iframe");
            iframe.setAttribute("src", "https://www.youtube.com/embed/" + match[1]);
            iframe.setAttribute("title", "YouTube 동영상");
            iframe.setAttribute("loading", "lazy");
            iframe.setAttribute("allowfullscreen", "");
            iframe.setAttribute("referrerpolicy", "strict-origin-when-cross-origin");
            iframe.setAttribute("class", "ql-video");
            return iframe;
        }
        const out = document.createElement(node.tagName.toLowerCase());
        Array.from(node.attributes).forEach(attr => {
            const name = attr.name.toLowerCase(), value = attr.value;
            if (name === "target") {
                if (out.tagName === "A" && value === "_blank") {
                    out.setAttribute("target", "_blank");
                    out.setAttribute("rel", "noopener noreferrer");
                }
                return;
            }
            if (!allowedAttrs.has(name) || name.startsWith("on")) return;
            if ((name === "href" || name === "src") && !safeUrl(value, name === "src")) return;
            if (name === "style") {
                const declarations = value.split(";").map(x => x.trim()).filter(Boolean).filter(x =>
                    /^(?:color|background-color|text-align|font-size|font-family|font-weight|font-style|text-decoration|margin(?:-top|-right|-bottom|-left)?|padding(?:-top|-right|-bottom|-left)?|width|max-width|height|border(?:-radius|-[a-z-]+)?|display|list-style-type|background|line-height|letter-spacing|gap|row-gap|column-gap|grid-template-columns|grid-column|flex|flex-direction|flex-wrap|justify-content|align-items|box-shadow|overflow|overflow-x|object-fit|box-sizing|min-width|min-height|vertical-align|white-space|word-break|opacity|border-collapse)\s*:\s*[^;<>]+$/i.test(x) &&
                    !/(?:url\s*\(|expression\s*\(|javascript:|@import|behavior\s*:)/i.test(x));
                if (declarations.length) out.setAttribute("style", declarations.join("; "));
                return;
            }
            out.setAttribute(name, value);
        });
        Array.from(node.childNodes).forEach(child => out.appendChild(clean(child)));
        if (out.tagName === "IMG" && !String(out.getAttribute("src") || "").trim()) {
            return document.createDocumentFragment();
        }
        if (out.tagName === "A" && out.getAttribute("target") === "_blank") out.setAttribute("rel", "noopener noreferrer");
        return out;
    };
    const doc = new DOMParser().parseFromString(String(html || ""), "text/html");
    const fragment = document.createDocumentFragment();
    Array.from(doc.body.childNodes).forEach(child => fragment.appendChild(clean(child)));
    const holder = document.createElement("div");
    holder.appendChild(fragment);
    return holder.innerHTML;
};
window.sanitizeRichText = function (text) { return window.escapeHtml(text).replace(/&lt;br\s*\/?&gt;/gi, "<br>"); };
window.safeCategoryCode = function (code) {
    const value = String(code || "");
    return /^[a-z0-9_-]+$/i.test(value) ? value : "";
};
window.safeColor = function (value) {
    return /^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i.test(String(value || "")) ? value : "";
};

// ★ 유튜브 쇼츠(shorts/), 라이브(live/) 및 다양한 URL 형식을 완벽하게 지원하도록 개선된 파싱 함수 ★
window.getYoutubeId = function (url) {
    if (!url) return null;
    const regExp = /^.*(youtu\.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=|shorts\/|live\/)([^#&?]*).*/;
    const match = String(url).match(regExp);
    return (match && match[2].length === 11) ? match[2] : null;
};

window.formatDate = function (dateStr) {
    return dateStr ? dateStr.split('T')[0] : '';
};

// 4. Supabase 초기화 및 설정/카테고리 로드
(function initSystem() {
    let attempts = 0;
    const waitForReady = setInterval(() => {
        if (typeof supabase !== 'undefined' && typeof CONFIG !== 'undefined') {
            clearInterval(waitForReady);
            startSupabase();
        } else {
            attempts++;
            if (attempts > 200) {
                clearInterval(waitForReady);
                console.error("Supabase 로드 실패: CDN 또는 config.js 확인 필요");
                document.querySelectorAll('.hero, .sub-hero').forEach(el => el.classList.add('loaded'));
            }
        }
    }, 50);
})();

function resolveSupabaseAuthStorage() {
    if (window.ADMIN_PERSIST_SESSION === true) return window.localStorage;
    if (window.ADMIN_PERSIST_SESSION === false) return window.sessionStorage;
    try {
        let projectRef = 'jmdyqdckclgfyimqpqce';
        if (typeof CONFIG !== 'undefined' && CONFIG.SUPABASE_URL) {
            try { projectRef = new URL(CONFIG.SUPABASE_URL).hostname.split('.')[0] || projectRef; } catch (_) {}
        }
        const tokenKey = `sb-${projectRef}-auth-token`;
        if (window.sessionStorage && window.sessionStorage.getItem(tokenKey)) {
            return window.sessionStorage;
        }
        if (window.localStorage && (
            window.localStorage.getItem(tokenKey) ||
            window.localStorage.getItem('newkids_admin_auto_login') === 'true'
        )) {
            return window.localStorage;
        }
    } catch (_) {}
    return window.sessionStorage;
}
window.__nkResolveSupabaseAuthStorage = resolveSupabaseAuthStorage;

function startSupabase() {
    try {
        window.sb = supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_KEY, {
            auth: { persistSession: true, storage: resolveSupabaseAuthStorage() }
        });
        loadSiteConfig();
        loadCategories();
        trackSiteVisit();
    } catch (e) {
        console.error("Supabase Init Error:", e);
    }
}

function isAdminBrowserExcluded() {
    try {
        if (localStorage.getItem('nk_analytics_exclude_admin') === '1') return true;
    } catch (_) {}
    try {
        let projectRef = 'jmdyqdckclgfyimqpqce';
        if (typeof CONFIG !== 'undefined' && CONFIG.SUPABASE_URL) {
            try { projectRef = new URL(CONFIG.SUPABASE_URL).hostname.split('.')[0] || projectRef; } catch (_) {}
        }
        const tokenKey = `sb-${projectRef}-auth-token`;
        for (const store of [window.localStorage, window.sessionStorage]) {
            if (!store) continue;
            const raw = store.getItem(tokenKey);
            if (!raw) continue;
            try {
                const parsed = JSON.parse(raw);
                if (parsed && (parsed.access_token || parsed.currentSession?.access_token || parsed.user?.id)) {
                    return true;
                }
            } catch (_) {}
        }
    } catch (_) {}
    return false;
}
window.isNkAdminBrowserExcluded = isAdminBrowserExcluded;

function isTrackablePublicPage() {
    try {
        const pageSlug = getNkPageSlug();
        if (pageSlug === 'admin' || pageSlug === 'page-editor') return false;
        if (isAdminBrowserExcluded()) return false;
        const params = new URLSearchParams(location.search);
        if (params.get('nkpreview') === '1' || params.get('preview') === '1' || params.has('nk_verify') || params.has('nk_status_check')) return false;
        if (window.parent !== window && params.get('nkpreview')) return false;
        const ua = navigator.userAgent || '';
        if (/bot|crawl|spider|slurp|lighthouse|headless|prerender/i.test(ua)) return false;
        return true;
    } catch (_) {
        return false;
    }
}

function getVisitPageKey() {
    const base = getNkPageSlug();
    const hash = window.safeCategoryCode ? window.safeCategoryCode(location.hash.replace(/^#/, '')) : '';
    if (base === 'child' || base === 'program' || base === 'notice') {
        return hash ? `${base}/${hash.toLowerCase()}` : base;
    }
    const params = new URLSearchParams(location.search);
    if (base === 'view') {
        const pid = String(params.get('id') || '').trim();
        return /^\d{1,12}$/.test(pid) ? `view/${pid}` : 'view';
    }
    if (base === 'form') {
        const fid = String(params.get('id') || '').trim();
        return /^[a-z0-9_-]{1,36}$/i.test(fid) ? `form/${fid.toLowerCase()}` : 'form';
    }
    if (base === 'page') {
        const pid = window.safeCategoryCode ? window.safeCategoryCode(params.get('id') || params.get('c') || '') : '';
        return pid ? `page/${pid.toLowerCase()}` : 'page';
    }
    return base.replace(/[^a-z0-9_-]/g, '') || 'index';
}

function getKstDateString() {
    try {
        return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date());
    } catch (_) {
        return new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
    }
}

function detectReferrerSource() {
    try {
        if (sessionStorage.getItem('nk_visit_ref_logged')) return '';
        let source = 'direct';
        const params = new URLSearchParams(location.search);
        const utm = String(params.get('utm_source') || params.get('from') || '').toLowerCase();
        const ua = navigator.userAgent || '';
        const ref = String(document.referrer || '').trim();

        if (/kakao|kakaotalk/.test(utm) || /KAKAOTALK/i.test(ua)) {
            source = 'kakao';
        } else if (/naver/.test(utm)) {
            source = 'naver';
        } else if (/google/.test(utm)) {
            source = 'google';
        } else if (/insta|facebook|youtube|band|twitter|x\.com/.test(utm)) {
            source = 'social';
        } else if (ref) {
            try {
                const u = new URL(ref);
                const host = u.hostname.toLowerCase();
                if (host === location.hostname.toLowerCase()) {
                    source = u.pathname.includes('/go/') ? 'kakao' : 'direct';
                } else if (/kakao\.com|daum\.net/.test(host)) {
                    source = 'kakao';
                } else if (/naver\.com/.test(host)) {
                    source = 'naver';
                } else if (/google\./.test(host)) {
                    source = 'google';
                } else if (/instagram\.com|facebook\.com|fb\.com|youtube\.com|youtu\.be|band\.us|t\.co|x\.com/.test(host)) {
                    source = 'social';
                } else {
                    source = 'other';
                }
            } catch (_) {
                source = 'direct';
            }
        }
        sessionStorage.setItem('nk_visit_ref_logged', source);
        return source;
    } catch (_) {
        return '';
    }
}

function trackSiteVisit() {
    if (!window.sb || typeof window.sb.rpc !== 'function' || !isTrackablePublicPage()) return;
    try {
        const pageKey = getVisitPageKey();
        const today = getKstDateString();
        const isMobile = window.innerWidth <= 768 || /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent || '');

        let isNewSiteVisitor = true;
        let isNewPageVisitor = true;
        let isReturning = false;
        let skipDuplicate = false;

        try {
            const firstDay = localStorage.getItem('nk_visit_first_day');
            if (!firstDay) {
                localStorage.setItem('nk_visit_first_day', today);
                isReturning = false;
            } else {
                isReturning = firstDay !== today;
            }

            if (localStorage.getItem('nk_visit_site_day') === today) isNewSiteVisitor = false;
            const pageDayKey = 'nk_visit_page_day_' + pageKey;
            if (localStorage.getItem(pageDayKey) === today) isNewPageVisitor = false;

            const pvKey = 'nk_visit_pv_' + pageKey;
            const lastTs = Number(sessionStorage.getItem(pvKey) || '0');
            if (!isNewSiteVisitor && !isNewPageVisitor && lastTs > 0 && (Date.now() - lastTs) < 30000) {
                skipDuplicate = true;
            }
            if (!skipDuplicate) {
                localStorage.setItem('nk_visit_site_day', today);
                localStorage.setItem(pageDayKey, today);
                sessionStorage.setItem(pvKey, String(Date.now()));
            }
        } catch (_) {}

        if (skipDuplicate) return;

        const refSource = detectReferrerSource();
        const basePayload = {
            p_page_key: pageKey,
            p_is_mobile: Boolean(isMobile),
            p_is_new_site_visitor: Boolean(isNewSiteVisitor),
            p_is_new_page_visitor: Boolean(isNewPageVisitor)
        };
        const fullPayload = Object.assign({}, basePayload, {
            p_is_returning: Boolean(isReturning),
            p_referrer_source: refSource
        });

        Promise.resolve(window.sb.rpc('record_site_visit', fullPayload))
            .then(res => {
                if (res && res.error) {
                    return window.sb.rpc('record_site_visit', basePayload).catch(() => {});
                }
            })
            .catch(() => {
                try { window.sb.rpc('record_site_visit', basePayload).catch(() => {}); } catch (_) {}
            });
    } catch (_) {}
}

window.nkTrackSiteEvent = function (eventKey) {
    if (!window.sb || typeof window.sb.rpc !== 'function' || !isTrackablePublicPage()) return;
    const key = String(eventKey || '').trim().toLowerCase();
    if (!['phone_call', 'app_banner', 'quote_submit', 'app_signup', 'file_download', 'form_submit'].includes(key)) return;
    try {
        const dedupKey = 'nk_evt_' + key;
        const lastTs = Number(sessionStorage.getItem(dedupKey) || '0');
        if (lastTs > 0 && (Date.now() - lastTs) < 10000) return;
        sessionStorage.setItem(dedupKey, String(Date.now()));
    } catch (_) {}
    try {
        Promise.resolve(window.sb.rpc('record_site_event', { p_event_key: key })).catch(() => {});
        if (window.__nkGaLoaded && typeof window.gtag === 'function') {
            window.gtag('event', key, { page_path: location.pathname + location.hash });
        }
    } catch (_) {}
};

window.nkTrackSiteSearch = function (rawKeyword) {
    if (!window.sb || typeof window.sb.rpc !== 'function' || !isTrackablePublicPage()) return;
    const kw = String(rawKeyword || '').replace(/[<>&"'\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (kw.length < 2) return;
    if (/[@]|01[016789][-\s]?\d{3,4}[-\s]?\d{4}/.test(kw)) return;
    try {
        const dedupKey = 'nk_srch_' + kw.toLowerCase();
        const lastTs = Number(sessionStorage.getItem(dedupKey) || '0');
        if (lastTs > 0 && (Date.now() - lastTs) < 15000) return;
        sessionStorage.setItem(dedupKey, String(Date.now()));
    } catch (_) {}
    try {
        Promise.resolve(window.sb.rpc('record_site_search', { p_keyword: kw })).catch(() => {});
    } catch (_) {}
};

function initAnalyticsBehaviorTracking() {
    if (!isTrackablePublicPage() || window.__nkBehaviorTrackingBound) return;
    window.__nkBehaviorTrackingBound = true;

    document.addEventListener('click', function (e) {
        const target = e.target && e.target.closest ? e.target : null;
        if (!target) return;
        if (target.closest('a[href^="tel:"]')) {
            window.nkTrackSiteEvent('phone_call');
            return;
        }
        if (target.closest('.m-app, .app-banner, a[href*="app-install"], .ai-actions .ai-btn')) {
            window.nkTrackSiteEvent('app_banner');
            return;
        }
        if (target.closest('.nk-file-dl-btn, a[download]')) {
            window.nkTrackSiteEvent('file_download');
        }
    }, true);

    document.addEventListener('submit', function (e) {
        const form = e.target;
        if (!form || !form.id) return;
        if (form.id === 'proposalForm') window.nkTrackSiteEvent('quote_submit');
        else if (form.id === 'customForm') window.nkTrackSiteEvent('form_submit');
    }, true);
}

function initExternalAnalytics(siteData) {
    if (!siteData || !isTrackablePublicPage()) return;
    try {
        const extra = typeof window.parseNkHeroExtraStyle === 'function'
            ? window.parseNkHeroExtraStyle(siteData.popup_link)
            : {};
        const rawGa = String(siteData.ga_measurement_id || extra.gaMeasurementId || '').trim().toUpperCase();
        const rawNaver = String(siteData.naver_analytics_id || extra.naverAnalyticsId || '').trim();

        if (/^G-[A-Z0-9]{6,15}$/.test(rawGa) && !window.__nkGaLoaded) {
            window.__nkGaLoaded = rawGa;
            window.dataLayer = window.dataLayer || [];
            window.gtag = function () { window.dataLayer.push(arguments); };
            window.gtag('js', new Date());
            window.gtag('config', rawGa, { anonymize_ip: true });
            const gaScript = document.createElement('script');
            gaScript.async = true;
            gaScript.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(rawGa);
            document.head.appendChild(gaScript);
        }

        if (/^[a-zA-Z0-9]{8,32}$/.test(rawNaver) && !window.__nkNaverAnalyticsLoaded) {
            window.__nkNaverAnalyticsLoaded = rawNaver;
            window.wcs_add = window.wcs_add || {};
            window.wcs_add.wa = rawNaver;
            const naverScript = document.createElement('script');
            naverScript.async = true;
            naverScript.src = 'https://wcs.naver.net/wcslog.js';
            naverScript.onload = function () {
                try { if (typeof window.wcs_do === 'function') window.wcs_do(); } catch (_) {}
            };
            document.head.appendChild(naverScript);
        }
    } catch (_) {}
}

function isValidHeroImageUrl(url) {
    if (!url || typeof url !== 'string') return false;
    const trimmed = url.trim();
    if (!trimmed || /^data:image\/(gif|svg\+xml)/i.test(trimmed) || /^blob:/i.test(trimmed)) return false;
    if (/via\.placeholder\.com/i.test(trimmed)) return false;
    return /^(https?:\/\/|\/|\.\/)/i.test(trimmed);
}
window.isValidHeroImageUrl = isValidHeroImageUrl;

window.parseNkHeroExtraStyle = function (raw) {
    if (!raw || typeof raw !== 'string') return {};
    const trimmed = raw.trim();
    if (!trimmed.startsWith('{')) return {};
    try {
        const parsed = JSON.parse(trimmed);
        return (parsed && typeof parsed === 'object') ? parsed : {};
    } catch (_) {
        return {};
    }
};

window.deriveNkHeroCircleColor = function (bgHex) {
    const s = String(bgHex || '').trim().toLowerCase();
    if (!/^#[0-9a-f]{6}$/i.test(s) || s === '#fbf6ee' || s === '#f7f0e4') return '#f3eadb';
    const r = parseInt(s.slice(1, 3), 16);
    const g = parseInt(s.slice(3, 5), 16);
    const b = parseInt(s.slice(5, 7), 16);
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    const adjust = (c) => lum > 0.5
        ? Math.max(0, Math.round(c * 0.93))
        : Math.min(255, Math.round(c + (255 - c) * 0.14));
    const toHex = (n) => n.toString(16).padStart(2, '0');
    return '#' + toHex(adjust(r)) + toHex(adjust(g)) + toHex(adjust(b));
};

window.applyNkHeroVisuals = function (mainHero, data) {
    if (!mainHero || !data) return;
    const fixedHero = mainHero.hasAttribute('data-fixed-design');
    const titleEl = mainHero.querySelector('h1, .hero-legacy-title');
    const descEl = mainHero.querySelector('p');
    if (titleEl && data.main_hero_title) titleEl.innerHTML = window.sanitizeRichText(data.main_hero_title);
    if (descEl && data.main_hero_desc) descEl.innerHTML = window.sanitizeRichText(data.main_hero_desc);

    const hasHeroImage = isValidHeroImageUrl(data.main_hero_image);
    const bg = window.safeColor(String(data.main_hero_bg_color || '').trim().toLowerCase());
    const tc = window.safeColor(String(data.main_hero_title_color || '').trim().toLowerCase());
    const dc = window.safeColor(String(data.main_hero_desc_color || '').trim().toLowerCase());
    const extra = window.parseNkHeroExtraStyle(data.popup_link);

    const isLegacyUntouchedV1 = !hasHeroImage && !extra.nkHeroStyleV1 && (!bg || bg === '#1a3c6e') && (!tc || tc === '#ffffff') && (!dc || dc === '#ffffff');
    const shouldApplyCustomVisuals = !fixedHero || hasHeroImage || !isLegacyUntouchedV1;

    const safeCssUrl = u => String(u || '').trim().replace(/['"()\\\r\n{}<>]/g, '');
    if (shouldApplyCustomVisuals) {
        if (hasHeroImage) {
            const overlayColor = data.main_hero_overlay_color || '#1a3c6e';
            const overlayOpacity = data.main_hero_overlay_opacity !== undefined ? data.main_hero_overlay_opacity : 0.4;
            const rgba = hexToRgba(overlayColor, overlayOpacity);
            const bgValue = `linear-gradient(${rgba}, ${rgba}), url('${safeCssUrl(data.main_hero_image)}') center / cover no-repeat`;
            mainHero.style.setProperty('background', bgValue, 'important');
        } else if (bg) {
            mainHero.style.setProperty('background', bg, 'important');
        }
        if (titleEl && tc) titleEl.style.setProperty('color', tc, 'important');
        if (descEl && dc) descEl.style.setProperty('color', dc, 'important');
    }

    const eyebrowEl = mainHero.querySelector('.hero-eyebrow');
    const badgeBg = window.safeColor(extra.badgeBgColor);
    const badgeTxt = window.safeColor(extra.badgeTextColor);
    if (eyebrowEl) {
        if (badgeBg) eyebrowEl.style.setProperty('background', badgeBg, 'important');
        if (badgeTxt) {
            eyebrowEl.style.setProperty('color', badgeTxt, 'important');
            eyebrowEl.style.setProperty('border-color', hexToRgba(badgeTxt, 0.28), 'important');
        }
    }

    const btnEl = mainHero.querySelector('.hero-v2-actions .btn');
    const ghostBtnEl = mainHero.querySelector('.hero-v2-actions .btn-ghost');
    const btnBg = window.safeColor(extra.btnBgColor);
    const btnTxt = window.safeColor(extra.btnTextColor);
    if (btnEl) {
        if (btnBg) btnEl.style.setProperty('background', btnBg, 'important');
        if (btnTxt) btnEl.style.setProperty('color', btnTxt, 'important');
    }
    if (ghostBtnEl && btnBg) {
        ghostBtnEl.style.setProperty('border-color', btnBg, 'important');
        ghostBtnEl.style.setProperty('color', btnBg, 'important');
    }

    const tagsEl = mainHero.querySelector('.hero-v2-tags');
    const tagCol = window.safeColor(extra.tagColor);
    if (tagsEl && tagCol) {
        tagsEl.style.setProperty('color', tagCol, 'important');
    }

    const circleEl = mainHero.querySelector('.hero-v2-art svg circle');
    if (circleEl) {
        const rawCircle = window.safeColor(extra.circleColor);
        let circleCol = rawCircle;
        if (!circleCol || (circleCol.toLowerCase() === '#f3eadb' && !extra.circleCustom && bg && bg !== '#fbf6ee' && bg !== '#f7f0e4' && shouldApplyCustomVisuals)) {
            circleCol = (bg && shouldApplyCustomVisuals) ? window.deriveNkHeroCircleColor(bg) : '#f3eadb';
        }
        if (circleCol) {
            circleEl.setAttribute('fill', circleCol);
            circleEl.style.setProperty('fill', circleCol, 'important');
        }
    }

    // 메인 A안(.m-hero) 히어로 카드도 site_config 설정과 동기화 (구버전 기본 문구는 새 기본 카피를 덮어쓰지 않음)
    const isLegacyHeroTitle = v => /^우리 원에 필요한 모든 즐거움\s*(?:<br\s*\/?>|\r?\n)\s*뉴키즈\s*\(New Kids\)\s*$/i.test(String(v || '').trim());
    const isLegacyHeroDesc = v => /^검증된 영유아 교재부터 특별한 원어민 행사까지,\s*(?:<br\s*\/?>|\r?\n)?\s*선생님과 아이들이 모두 행복한 교육 파트너\s*$/i.test(String(v || '').trim());
    const mHero = document.querySelector('#m-home .m-hero');
    if (mHero) {
        const mTitle = mHero.querySelector('.m-hero-body h1');
        const mDesc = mHero.querySelector('.m-hero-body p');
        const mEyebrow = mHero.querySelector('.m-hero-body > span');
        const mImg = mHero.querySelector('img');
        if (mTitle && data.main_hero_title && !isLegacyHeroTitle(data.main_hero_title)) mTitle.innerHTML = window.sanitizeRichText(data.main_hero_title);
        if (mDesc && data.main_hero_desc && !isLegacyHeroDesc(data.main_hero_desc)) mDesc.innerHTML = window.sanitizeRichText(data.main_hero_desc);
        if (shouldApplyCustomVisuals) {
            if (bg) mHero.style.setProperty('background', bg, 'important');
            if (mTitle && tc) mTitle.style.setProperty('color', tc, 'important');
            if (mDesc && dc) mDesc.style.setProperty('color', dc, 'important');
        }
        if (mEyebrow) {
            if (badgeTxt) mEyebrow.style.setProperty('color', badgeTxt, 'important');
            if (badgeBg) {
                mEyebrow.style.setProperty('background', badgeBg, 'important');
                mEyebrow.style.setProperty('padding', '3px 10px', 'important');
                mEyebrow.style.setProperty('border-radius', '99px', 'important');
                mEyebrow.style.setProperty('width', 'fit-content', 'important');
            }
        }
        if (mImg && hasHeroImage) {
            if (!mImg.dataset.origSrc) mImg.dataset.origSrc = mImg.getAttribute('src') || 'm-hero.jpg';
            mImg.setAttribute('src', data.main_hero_image);
        }
    }
};

async function loadSiteConfig() {
    if (!window.sb) return;
    const mainHero = document.querySelector('.hero');

    try {
        const { data } = await window.sb.from('site_config').select('*').eq('id', 1).single();
        if (data) {
            window.__nkSiteConfig = data;
            if (data.company_name) CONFIG.COMPANY.NAME = data.company_name;
            if (data.ceo_name) CONFIG.COMPANY.CEO = data.ceo_name;
            if (data.address) CONFIG.COMPANY.ADDRESS = data.address;
            if (data.phone) CONFIG.COMPANY.PHONE = data.phone;

            const root = document.documentElement;
            if (data.primary_color) root.style.setProperty('--primary-color', data.primary_color);
            if (data.accent_color) root.style.setProperty('--accent-color', data.accent_color);

            const isPreviewOrVerify = (window.parent !== window && new URLSearchParams(location.search).get('nkpreview') === '1') || new URLSearchParams(location.search).has('nk_verify');
            if (mainHero && !isPreviewOrVerify) {
                if (window.NKPageDesign && typeof window.NKPageDesign.refreshFromSiteConfig === 'function') {
                    window.NKPageDesign.refreshFromSiteConfig();
                } else {
                    window.applyNkHeroVisuals(mainHero, data);
                }
            }
            loadFooter();
            initExternalAnalytics(data);
        }
    } catch (e) { console.error("사이트 설정 로드 실패:", e); }
    if (mainHero) mainHero.classList.add('loaded');
}

async function loadCategories() {
    if (!window.sb) return;
    try {
        const { data } = await window.sb.from('program_categories').select('*').eq('is_visible', true).order('order_num', { ascending: true });
        window.GLOBAL_CATEGORIES = (data && data.length > 0) ? data : DEFAULT_CATEGORIES;
    } catch (e) {
        window.GLOBAL_CATEGORIES = DEFAULT_CATEGORIES;
    }
    loadHeader();
    if (typeof window.applySubPageHero === 'function') window.applySubPageHero();
}

// 5. 컴포넌트 렌더링 함수 (헤더, 푸터, 히어로 배너)
window.applySubPageHero = function () {
    const hero = document.getElementById('view-hero') || document.querySelector('.sub-hero');
    if (!hero) return;

    let currentCode = '';
    const pageSlug = getNkPageSlug();
    const hash = location.hash.replace('#', '');

    if (pageSlug === 'child') currentCode = hash || 'korean';
    else if (pageSlug === 'program') currentCode = hash;
    else if (pageSlug === 'proposal') currentCode = 'proposal';
    else if (pageSlug === 'order') currentCode = 'order';
    else if (pageSlug === 'page') {
        currentCode = new URLSearchParams(window.location.search).get('id') || new URLSearchParams(window.location.search).get('c');
    } else {
        currentCode = pageSlug;
    }

    const category = window.GLOBAL_CATEGORIES.find(c => c.code === currentCode);
    if (category) {
        if (category.hero_image) {
            const overlayColor = category.hero_overlay_color || '#1a3c6e';
            const overlayOpacity = category.hero_overlay_opacity !== undefined ? category.hero_overlay_opacity : 0.8;
            const rgba = hexToRgba(overlayColor, overlayOpacity);
            const safeHeroImg = String(category.hero_image || '').trim().replace(/['"()\\\r\n{}<>]/g, '');
            hero.style.backgroundImage = `linear-gradient(${rgba}, ${rgba}), url('${safeHeroImg}')`;
            hero.style.backgroundSize = 'cover';
            hero.style.backgroundPosition = 'center';
            hero.style.backgroundColor = 'transparent';
        } else {
            hero.style.backgroundImage = 'none';
            hero.style.backgroundColor = category.hero_bg_color || '#1a3c6e';
        }

        if (category.hero_title_color) hero.querySelector('h1').style.color = category.hero_title_color;
        if (category.hero_desc_color) hero.querySelector('p').style.color = category.hero_desc_color;

        const titleEl = hero.querySelector('h1');
        const descEl = hero.querySelector('p');
        if (titleEl && category.hero_title) {
            const cleanTitle = typeof window.nkCleanMenuName === 'function' ? window.nkCleanMenuName(category.hero_title) : category.hero_title;
            const shouldUseIcon = (category.type === 'EDU' || category.type === 'EVENT') && typeof window.nkMenuIcon === 'function';
            if (shouldUseIcon) {
                const iconHtml = `<span class="nk-hero-icon" aria-hidden="true">${window.nkMenuIcon(category.code, { name: cleanTitle, type: category.type })}</span>`;
                titleEl.innerHTML = `${iconHtml}<span>${window.sanitizeRichText(cleanTitle)}</span>`;
            } else {
                titleEl.innerHTML = window.sanitizeRichText(cleanTitle);
            }
        }
        if (descEl && category.hero_desc) descEl.innerHTML = window.sanitizeRichText(category.hero_desc);
    }
    hero.classList.add('loaded');
};

function getNkAssetBaseUrl() {
    try {
        const s = document.currentScript;
        if (s && s.src) return new URL('.', s.src);
    } catch (_) {}
    return new URL('./', location.href);
}
const NK_ASSET_BASE = getNkAssetBaseUrl();

function loadMemberAuthAssets() {
    const pageSlug = getNkPageSlug();
    if (pageSlug === 'admin' || pageSlug === 'page-editor' || pageSlug === 'form') {
        window.NKMemberAuthReady = Promise.resolve(null);
        return;
    }
    if (!document.getElementById('nk-member-auth-css')) {
        const link = document.createElement('link');
        link.id = 'nk-member-auth-css';
        link.rel = 'stylesheet';
        link.href = new URL('member-auth.css?v=20270102-1', NK_ASSET_BASE).href;
        document.head.appendChild(link);
    }
    if (window.NKMemberAuth && typeof window.NKMemberAuth.ready === 'function') {
        window.NKMemberAuthReady = window.NKMemberAuth.ready();
        return;
    }
    if (!document.getElementById('nk-member-auth-js')) {
        window.NKMemberAuthReady = new Promise(resolve => {
            const script = document.createElement('script');
            script.id = 'nk-member-auth-js';
            script.src = new URL('member-auth.js?v=20270102-1', NK_ASSET_BASE).href;
            script.onload = () => {
                if (window.NKMemberAuth && typeof window.NKMemberAuth.ready === 'function') {
                    window.NKMemberAuth.ready().then(resolve, () => resolve(null));
                } else {
                    resolve(null);
                }
            };
            script.onerror = () => resolve(null);
            document.head.appendChild(script);
        });
    }
}
loadMemberAuthAssets();

function loadHeader() {
    const headerEl = document.querySelector('header');
    if (!headerEl) return;

    const categories = (window.GLOBAL_CATEGORIES && window.GLOBAL_CATEGORIES.length > 0) ? window.GLOBAL_CATEGORIES : DEFAULT_CATEGORIES;
    const groupNames = {
        'EDU': `${window.nkMenuIcon('reading', { className: 'nk-nav-icon' })}<span>교재소개</span>`,
        'EVENT': `${window.nkMenuIcon('season', { className: 'nk-nav-icon' })}<span>행사프로그램</span>`,
        'BOARD': `${window.nkMenuIcon('notice', { className: 'nk-nav-icon' })}<span>알림/소식</span>`
    };
    const groupHtml = {};

    categories.forEach(c => {
        if (!groupHtml[c.type]) groupHtml[c.type] = '';
        const menuColor = window.safeColor(c.menu_text_color);
        const colorStyle = menuColor ? `style="color:${menuColor}"` : '';
        const cleanName = window.nkCleanMenuName(c.name);
        const subIcon = window.nkMenuIcon(c.code, { name: c.name, type: c.type, className: 'nk-nav-sub-icon' });

        if (c.type === 'EDU') {
            const code = window.safeCategoryCode(c.code);
            if (code) groupHtml[c.type] += `<li><a href="child#${code}" ${colorStyle}>${subIcon}<span>${window.escapeHtml(cleanName)}</span></a></li>`;
        } else if (c.type === 'EVENT') {
            const code = window.safeCategoryCode(c.code);
            if (code) {
                groupHtml[c.type] += `<li><a href="program#${code}" ${colorStyle}>${subIcon}<span>${window.escapeHtml(cleanName)}</span></a></li>`;
            }
        } else if (c.type === 'BOARD') {
            const code = window.safeCategoryCode(c.code);
            if (code) groupHtml[c.type] += `<li><a href="notice#${code}" ${colorStyle}>${subIcon}<span>${window.escapeHtml(cleanName)}</span></a></li>`;
        } else if (c.type === 'PAGE') {
            const code = window.safeCategoryCode(c.code);
            if (code) {
                const href = (code === 'order' || code === 'proposal') ? `${code}` : `page?id=${encodeURIComponent(code)}`;
                const topIcon = window.nkMenuIcon(code, { name: c.name, type: 'PAGE', className: 'nk-nav-icon' });
                groupHtml[c.type] += `<li><a href="${href}" ${colorStyle}>${topIcon}<span>${window.escapeHtml(cleanName)}</span></a></li>`;
            }
        }
    });

    const mainOrder = [];
    categories.forEach(c => { if (!mainOrder.includes(c.type)) mainOrder.push(c.type); });

    let navHtml = '';
    mainOrder.forEach(type => {
        if (type === 'PAGE') {
            navHtml += groupHtml[type];
        } else if (groupHtml[type]) {
            const isDouble = (type === 'EDU') ? 'double-col' : '';
            navHtml += `
                <li class="has-sub">
                    <a href="javascript:void(0)" onclick="window.toggleSubMenu(this)">${groupNames[type]} <span class="arrow">▼</span></a>
                    <ul class="dropdown ${isDouble}">${groupHtml[type]}</ul>
                </li>`;
        }
    });

    headerEl.innerHTML = `
        <a href="#nk-main-content" class="nk-skip-link">본문 바로가기</a>
        <div class="header-inner">
            <a href="./" class="logo-link"><img src="${CONFIG.LOGO_URL}" alt="뉴키즈 로고" class="logo-img logo-mark"><span class="logo-text"><strong>뉴키즈</strong><small>어린이집 · 유치원 파트너</small></span></a>
            <button type="button" class="nk-header-search-btn" id="nkGlobalSearchBtn" aria-label="통합 검색 열기" title="통합 검색 (Ctrl+K)" onclick="window.openNkGlobalSearch()"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><span class="nk-hs-lbl">검색</span></button>
            <div class="nk-member-auth-wrap" id="nkMemberAuthWrap">
                <button type="button" class="nk-member-auth-btn" id="nkMemberAuthBtn" aria-label="주문 앱 회원 로그인" aria-expanded="false" aria-controls="nkMemberPopover"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7"/></svg><span class="nk-ma-label">로그인</span></button>
                <div class="nk-member-popover" id="nkMemberPopover" role="menu" hidden></div>
            </div>
            <button type="button" class="mobile-btn" id="nkMobileMenuBtn" aria-label="전체 메뉴 열기" aria-expanded="false" aria-controls="navMenu" onclick="window.toggleMenu()">☰</button>
            <ul class="nav-menu" id="navMenu">
                <li class="nk-drawer-head">
                    <span class="nk-drawer-title">뉴키즈 메뉴</span>
                    <button type="button" class="nk-drawer-close" aria-label="메뉴 닫기" onclick="window.closeMobileMenu()">✕</button>
                </li>
                <li class="nk-member-drawer-slot" id="nkMemberDrawerSlot"></li>
                ${navHtml}
                <li><a href="https://www.kookminbooks.co.kr/" target="_blank" rel="noopener noreferrer" class="nk-ext-link" aria-label="국민서관 (새 창에서 열림)"><span>국민서관</span><svg class="nk-ext-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 4h5v5"/><path d="M16 4 9 11"/><path d="M15 11v4a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h4"/></svg></a></li>
            </ul>
        </div>
        <div id="nk-nav-backdrop" class="nk-nav-backdrop" aria-hidden="true" onclick="window.closeMobileMenu()"></div>`;
    window.nkMarkHeaderNav();
    ensureMainSkipTarget();
    if (window.NKMemberAuth && typeof window.NKMemberAuth.syncUI === 'function') {
        window.NKMemberAuth.syncUI();
    }
    if (window.NKPageDesign && typeof window.NKPageDesign.refreshChrome === 'function') {
        window.NKPageDesign.refreshChrome();
    }
}

function ensureMainSkipTarget() {
    if (document.getElementById('nk-main-content')) return;
    const candidate = document.querySelector('#m-home, main, .view-box-wrapper, #view-hero, section');
    if (candidate && !candidate.id) {
        candidate.id = 'nk-main-content';
    } else if (candidate) {
        const skipLink = document.querySelector('.nk-skip-link');
        if (skipLink) skipLink.setAttribute('href', '#' + candidate.id);
    }
}

window.nkMarkHeaderNav = function () {
    const pageSlug = getNkPageSlug();
    const hash = location.hash || '';
    document.querySelectorAll('#navMenu > li.has-sub').forEach(li => li.classList.remove('is-current-group'));
    document.querySelectorAll('#navMenu a[href]').forEach(a => {
        const rawHref = a.getAttribute('href') || '';
        if (!rawHref || rawHref.startsWith('javascript:') || /^https?:/i.test(rawHref)) return;
        try {
            const url = new URL(rawHref, location.href);
            const targetSlug = getNkPageSlug(url.pathname);
            const targetHash = url.hash || '';
            const match = targetSlug === pageSlug && (!targetHash || targetHash === hash);
            if (match) {
                a.setAttribute('aria-current', 'page');
                const parentGroup = a.closest('li.has-sub');
                if (parentGroup) parentGroup.classList.add('is-current-group');
            } else {
                a.removeAttribute('aria-current');
            }
        } catch (_) {}
    });
};

function loadFooter() {
    const footerEl = document.querySelector('footer');
    if (footerEl) {
        footerEl.innerHTML = `
            <div class="container">
                <p>${window.escapeHtml(CONFIG.COMPANY.NAME)} | 대표: <span>${window.escapeHtml(CONFIG.COMPANY.CEO)}</span></p>
                <p>주소: <span>${window.escapeHtml(CONFIG.COMPANY.ADDRESS)}</span></p>
                <p>문의: <span>${window.escapeHtml(CONFIG.COMPANY.PHONE)}</span></p>
                <br>
                <p><a href="admin" style="color:inherit; text-decoration:none;">&copy; 2026 New Kids. All rights reserved.</a></p>
            </div>`;
        if (window.NKPageDesign && typeof window.NKPageDesign.refreshChrome === 'function') {
            window.NKPageDesign.refreshChrome();
        }
    }
}

// 6. 전역 네비게이션 및 스크롤 헬퍼
window.closeMobileMenu = function (restoreFocus) {
    const navMenu = document.getElementById('navMenu');
    const backdrop = document.getElementById('nk-nav-backdrop');
    const mobileBtn = document.getElementById('nkMobileMenuBtn') || document.querySelector('.mobile-btn');
    if (navMenu) navMenu.classList.remove('active');
    if (backdrop) {
        backdrop.classList.remove('active');
        backdrop.setAttribute('aria-hidden', 'true');
    }
    document.body.classList.remove('nk-nav-open');
    document.querySelectorAll('.nav-menu li.has-sub').forEach(li => li.classList.remove('sub-open'));
    if (mobileBtn) {
        mobileBtn.setAttribute('aria-expanded', 'false');
        mobileBtn.setAttribute('aria-label', '전체 메뉴 열기');
        if (restoreFocus) mobileBtn.focus();
    }
};

window.toggleMenu = function () {
    const navMenu = document.getElementById('navMenu');
    const backdrop = document.getElementById('nk-nav-backdrop');
    const mobileBtn = document.getElementById('nkMobileMenuBtn') || document.querySelector('.mobile-btn');
    if (!navMenu) return;
    const willOpen = !navMenu.classList.contains('active');
    if (!willOpen) {
        window.closeMobileMenu(false);
        return;
    }
    navMenu.classList.add('active');
    if (backdrop) {
        backdrop.classList.add('active');
        backdrop.setAttribute('aria-hidden', 'false');
    }
    document.body.classList.add('nk-nav-open');
    if (mobileBtn) {
        mobileBtn.setAttribute('aria-expanded', 'true');
        mobileBtn.setAttribute('aria-label', '전체 메뉴 닫기');
    }
    const closeBtn = navMenu.querySelector('.nk-drawer-close');
    if (closeBtn) closeBtn.focus();
};

window.toggleSubMenu = function (el) {
    if (window.innerWidth <= 768) {
        const parent = el.parentElement;
        const isOpen = parent.classList.contains('sub-open');
        document.querySelectorAll('.nav-menu li.has-sub').forEach(li => li.classList.remove('sub-open'));
        if (!isOpen) parent.classList.add('sub-open');
    }
};

function addScrollButtons() {
    if (document.querySelector('.scroll-btns')) return;
    document.body.insertAdjacentHTML('beforeend', `
        <div class="scroll-btns">
            <button type="button" class="btn-scroll" aria-label="맨 위로 이동" title="맨 위로" onclick="window.scrollToTop()">▲</button>
            <button type="button" class="btn-scroll" aria-label="맨 아래로 이동" title="맨 아래로" onclick="window.scrollToBottom()">▼</button>
        </div>`);
    const syncScrollState = () => {
        document.body.classList.toggle('nk-scrolled', (window.scrollY || document.documentElement.scrollTop || 0) > 220);
    };
    syncScrollState();
    window.addEventListener('scroll', syncScrollState, { passive: true });
}

window.scrollToTop = () => window.scrollTo({ top: 0, behavior: 'smooth' });
window.scrollToBottom = () => window.scrollTo({ top: Math.max(document.body.scrollHeight, document.documentElement.scrollHeight), behavior: 'smooth' });


// 8. [2026.11] A안 공통 디자인: 공개 페이지 body에 nk-a 클래스 + 휴대폰 아래 메뉴
const NK_A_SLUGS = ['index', 'child', 'program', 'notice', 'view', 'proposal', 'page', 'order', 'app-install'];
const NK_TABBAR_SLUGS = ['child', 'program', 'notice', 'proposal', 'page', 'order', 'app-install'];
const NK_TAB_ICON_MAP = {
    home: 'home',
    edu: 'reading',
    event: 'season',
    ref: 'reference',
    qna: 'qna'
};
function nkMarkTab() {
    const pageSlug = getNkPageSlug();
    const hash = location.hash.replace('#', '');
    let current = '';
    if (pageSlug === 'child') current = 'edu';
    else if (pageSlug === 'program') current = 'event';
    else if (pageSlug === 'notice' && hash === 'reference') current = 'ref';
    else if (pageSlug === 'notice' && hash === 'qna') current = 'qna';
    document.querySelectorAll('.m-tabbar a[data-tab]').forEach(a => {
        if (a.dataset.tab === current) a.setAttribute('aria-current', 'page');
        else a.removeAttribute('aria-current');
    });
}
function applyThemeA() {
    if (window !== window.parent) return; // 다른 글 안에 끼워 넣은 화면(투표 등)은 제외
    const pageSlug = getNkPageSlug();
    if (!NK_A_SLUGS.includes(pageSlug)) return;
    document.body.classList.add('nk-a');
    if (!NK_TABBAR_SLUGS.includes(pageSlug) || document.querySelector('.m-tabbar')) return;
    const tabs = [
        ['home', './', '홈'], ['edu', 'child', '교재'], ['event', 'program#culture', '행사'],
        ['ref', 'notice#reference', '자료실'], ['qna', 'notice#qna', '문의']
    ];
    const links = tabs.map(([key, href, label]) => `<a href="${href}" data-tab="${key}">${window.nkMenuIcon(NK_TAB_ICON_MAP[key] || key, { className: 'nk-tab-icon' })}${label}</a>`).join('');
    document.body.insertAdjacentHTML('beforeend', `<nav class="m-tabbar" aria-label="아래 메뉴">${links}</nav>`);
    document.body.classList.add('nk-has-tabbar');
    nkMarkTab();
    window.addEventListener('hashchange', nkMarkTab);
}

// 7. 페이지 초기화 및 보안 이벤트
(() => {
    const pageSlug = getNkPageSlug();
    if (pageSlug === 'admin' || pageSlug === 'page-editor') return;
    document.addEventListener('contextmenu', function (e) {
        e.preventDefault();
    }, true);
})();

document.addEventListener("DOMContentLoaded", function () {
    loadHeader();
    loadFooter();
    addScrollButtons();
    applyThemeA();
    initAnalyticsBehaviorTracking();

    // 연락처 자동 하이픈 포맷팅 공통 적용
    document.querySelectorAll('input[name="phone"]').forEach(input => {
        input.addEventListener('input', function (e) {
            let num = e.target.value.replace(/[^0-9]/g, "");
            let tel = "";
            if (num.startsWith('02')) {
                if (num.length < 3) tel = num;
                else if (num.length < 6) tel = num.substr(0, 2) + "-" + num.substr(2);
                else tel = num.substr(0, 2) + "-" + num.substr(2, 4) + "-" + num.substr(6, 4);
            } else {
                if (num.length < 4) tel = num;
                else if (num.length < 7) tel = num.substr(0, 3) + "-" + num.substr(3);
                else tel = num.substr(0, 3) + "-" + num.substr(3, 4) + "-" + num.substr(7, 4);
            }
            e.target.value = tel;
        });
    });

    // ★ 모바일 환경에서 드롭다운(하위 메뉴) 링크를 클릭했을 때 메뉴 창 자동 닫기 처리 ★
    document.addEventListener('click', e => {
        const navMenu = document.getElementById('navMenu');
        const mobileBtn = document.getElementById('nkMobileMenuBtn') || document.querySelector('.mobile-btn');

        if (e.target.closest('#navMenu .dropdown a') || (e.target.closest('#navMenu > li:not(.has-sub) > a') && window.innerWidth <= 768)) {
            window.closeMobileMenu(false);
            return;
        }

        // 모바일 외부 영역 클릭 시 메뉴 닫기
        if (navMenu && navMenu.classList.contains('active') && !navMenu.contains(e.target) && (!mobileBtn || !mobileBtn.contains(e.target))) {
            window.closeMobileMenu(false);
        }
    });

    document.addEventListener('keydown', e => {
        if ((e.ctrlKey || e.metaKey) && String(e.key || '').toLowerCase() === 'k') {
            const pageSlug = getNkPageSlug();
            if (pageSlug !== 'admin' && pageSlug !== 'page-editor') {
                e.preventDefault();
                window.openNkGlobalSearch();
                return;
            }
        }
        if (e.key === 'Escape') {
            const searchModal = document.getElementById('nk-global-search-modal');
            if (searchModal && !searchModal.hidden) {
                window.closeNkGlobalSearch();
                return;
            }
            const navMenu = document.getElementById('navMenu');
            if (navMenu && navMenu.classList.contains('active')) {
                window.closeMobileMenu(true);
            }
        }
    });

    window.addEventListener('hashchange', () => {
        if (typeof window.nkMarkHeaderNav === 'function') window.nkMarkHeaderNav();
        const pageSlug = getNkPageSlug();
        if (pageSlug === 'child' || pageSlug === 'program') {
            window.applySubPageHero();
        }
        trackSiteVisit();
        if (window.__nkGaLoaded && typeof window.gtag === 'function') {
            try {
                window.gtag('event', 'page_view', {
                    page_path: location.pathname + location.search + location.hash
                });
            } catch (_) {}
        }
    });

});

// 9. 전역 통합 검색 모달 (교재 · 행사 · 공지/자료실)
(() => {
    let searchTimer = null;
    let searchSeq = 0;

    function getCategoryMetaMap() {
        const list = (window.GLOBAL_CATEGORIES && window.GLOBAL_CATEGORIES.length > 0) ? window.GLOBAL_CATEGORIES : DEFAULT_CATEGORIES;
        const map = {};
        list.forEach(c => {
            if (!c || !c.code) return;
            map[String(c.code)] = {
                code: String(c.code),
                name: String(c.name || c.code).replace(/^[^\p{L}\p{N}]+/u, '').trim() || String(c.name || c.code),
                type: String(c.type || 'BOARD').toUpperCase()
            };
        });
        return map;
    }

    function ensureSearchModal() {
        let modal = document.getElementById('nk-global-search-modal');
        if (modal) return modal;
        modal = document.createElement('div');
        modal.id = 'nk-global-search-modal';
        modal.className = 'nk-gsearch-overlay';
        modal.setAttribute('role', 'dialog');
        modal.setAttribute('aria-modal', 'true');
        modal.setAttribute('aria-labelledby', 'nk-gsearch-title');
        modal.hidden = true;
        modal.innerHTML = `
            <div class="nk-gsearch-card">
                <div class="nk-gsearch-head">
                    <h2 id="nk-gsearch-title">🔍 뉴키즈 통합 검색</h2>
                    <button type="button" class="nk-gsearch-close" aria-label="검색 창 닫기" onclick="window.closeNkGlobalSearch()">✕</button>
                </div>
                <div class="nk-gsearch-input-wrap">
                    <input type="search" id="nk-gsearch-input" class="nk-gsearch-input" placeholder="교재명, 행사명, 자료실 제목을 입력하세요..." autocomplete="off">
                    <button type="button" id="nk-gsearch-clear" class="nk-gsearch-clear" hidden aria-label="검색어 지우기">지우기</button>
                </div>
                <div class="nk-gsearch-quick">
                    <button type="button" data-q="한글">${window.nkMenuIcon('korean', { className: 'nk-gsearch-icon' })}<span>한글</span></button>
                    <button type="button" data-q="과학">${window.nkMenuIcon('science', { className: 'nk-gsearch-icon' })}<span>과학</span></button>
                    <button type="button" data-q="독서">${window.nkMenuIcon('reading', { className: 'nk-gsearch-icon' })}<span>독서</span></button>
                    <button type="button" data-q="원어민">${window.nkMenuIcon('culture', { className: 'nk-gsearch-icon' })}<span>원어민</span></button>
                    <button type="button" data-q="연간계획안">${window.nkMenuIcon('reference', { className: 'nk-gsearch-icon' })}<span>연간계획안</span></button>
                </div>
                <div id="nk-gsearch-results" class="nk-gsearch-results" aria-live="polite">
                    <p class="nk-gsearch-empty">검색어를 입력하면 교육 프로그램, 행사, 자료실·공지글을 한 번에 찾아드립니다.</p>
                </div>
            </div>`;
        modal.addEventListener('click', e => {
            if (e.target === modal) window.closeNkGlobalSearch();
        });
        modal.querySelectorAll('.nk-gsearch-quick button').forEach(btn => {
            btn.addEventListener('click', () => {
                const inp = document.getElementById('nk-gsearch-input');
                if (!inp) return;
                inp.value = btn.dataset.q || '';
                inp.focus();
                runGlobalSearch(inp.value);
            });
        });
        const inp = modal.querySelector('#nk-gsearch-input');
        const clr = modal.querySelector('#nk-gsearch-clear');
        inp.addEventListener('input', () => {
            const val = inp.value.trim();
            clr.hidden = !val;
            clearTimeout(searchTimer);
            searchTimer = setTimeout(() => runGlobalSearch(val), 240);
        });
        inp.addEventListener('keydown', e => {
            if (e.key === 'Enter') {
                e.preventDefault();
                clearTimeout(searchTimer);
                runGlobalSearch(inp.value.trim());
            }
        });
        clr.addEventListener('click', () => {
            inp.value = '';
            clr.hidden = true;
            inp.focus();
            runGlobalSearch('');
        });
        document.body.appendChild(modal);
        return modal;
    }

    async function runGlobalSearch(rawQuery) {
        const box = document.getElementById('nk-gsearch-results');
        if (!box) return;
        const kw = String(rawQuery || '').trim();
        if (kw.length < 1) {
            box.innerHTML = '<p class="nk-gsearch-empty">검색어를 입력하면 교육 프로그램, 행사, 자료실·공지글을 한 번에 찾아드립니다.</p>';
            return;
        }
        const seq = ++searchSeq;
        box.innerHTML = '<p class="nk-gsearch-empty">검색 중...</p>';

        const catMap = getCategoryMetaMap();
        const lowerKw = kw.toLowerCase();
        const matchedMenus = Object.values(catMap).filter(c =>
            c.name.toLowerCase().includes(lowerKw) || c.code.toLowerCase().includes(lowerKw)
        );

        let matchedPosts = [];
        if (window.sb && kw.length >= 1) {
            try {
                const nowIso = new Date().toISOString();
                const safeKw = kw.replace(/[%_,()]/g, ' ').trim();
                const matchedCatCodes = matchedMenus
                    .filter(m => m.type === 'EDU' || m.type === 'EVENT' || m.type === 'BOARD')
                    .map(m => m.code);
                const queries = [];
                if (safeKw) {
                    queries.push(
                        window.sb.from('total_posts')
                            .select('id, title, category, created_at, publish_at, is_draft, is_visible, video_url, link_url')
                            .neq('is_visible', false)
                            .neq('is_draft', true)
                            .or(`publish_at.is.null,publish_at.lte.${nowIso}`)
                            .ilike('title', `%${safeKw}%`)
                            .order('created_at', { ascending: false })
                            .limit(24)
                    );
                }
                if (matchedCatCodes.length > 0) {
                    queries.push(
                        window.sb.from('total_posts')
                            .select('id, title, category, created_at, publish_at, is_draft, is_visible, video_url, link_url')
                            .neq('is_visible', false)
                            .neq('is_draft', true)
                            .or(`publish_at.is.null,publish_at.lte.${nowIso}`)
                            .in('category', matchedCatCodes)
                            .order('order_num', { ascending: true })
                            .order('created_at', { ascending: false })
                            .limit(24)
                    );
                }
                if (queries.length > 0) {
                    const results = await Promise.all(queries);
                    const nowMs = Date.now();
                    const seenIds = new Set();
                    results.forEach(res => {
                        (res?.data || []).forEach(it => {
                            const key = String(it.id);
                            if (seenIds.has(key)) return;
                            if (it.is_visible === false || it.is_draft === true || it.video_url === 'ORDER_ITEM') return;
                            if (it.publish_at && new Date(it.publish_at).getTime() > nowMs) return;
                            seenIds.add(key);
                            matchedPosts.push(it);
                        });
                    });
                }
            } catch (_) {}
        }
        if (seq !== searchSeq) return;

        if (kw.length >= 2 && typeof window.nkTrackSiteSearch === 'function') {
            window.nkTrackSiteSearch(kw);
        }

        if (!matchedMenus.length && !matchedPosts.length) {
            box.innerHTML = `<p class="nk-gsearch-empty">"${window.escapeHtml(kw)}"에 대한 검색 결과가 없습니다.<br>다른 키워드로 검색해 보세요.</p>`;
            return;
        }

        let html = '';
        if (matchedMenus.length) {
            html += '<div class="nk-gsearch-group"><div class="nk-gsearch-group-title">바로가기 메뉴</div><div class="nk-gsearch-menu-chips">';
            matchedMenus.slice(0, 8).forEach(m => {
                const safeCode = window.safeCategoryCode ? window.safeCategoryCode(m.code) : m.code;
                let href = `notice#${safeCode}`;
                let badge = '메뉴';
                if (m.type === 'EDU') { href = `child#${safeCode}`; badge = '교재'; }
                else if (m.type === 'EVENT') { href = `program#${safeCode}`; badge = '행사'; }
                else if (m.type === 'PAGE') { href = (safeCode === 'order' || safeCode === 'proposal') ? `${safeCode}` : `page?id=${encodeURIComponent(safeCode)}`; badge = '안내'; }
                html += `<a class="nk-gsearch-menu-chip" href="${window.escapeHtml(href)}">${window.nkMenuIcon(safeCode, { name: m.name, type: m.type, className: 'nk-gsearch-icon' })}<span class="nk-gsearch-badge is-${m.type.toLowerCase()}">${badge}</span><span>${window.escapeHtml(m.name)}</span></a>`;
            });
            html += '</div></div>';
        }

        if (matchedPosts.length) {
            html += `<div class="nk-gsearch-group"><div class="nk-gsearch-group-title">교재 · 행사 · 게시글 (${matchedPosts.length}건)</div><ul class="nk-gsearch-list">`;
            matchedPosts.slice(0, 15).forEach(p => {
                const cm = catMap[String(p.category || '')];
                const typeKey = cm ? cm.type.toLowerCase() : 'board';
                const catLabel = cm ? cm.name : (p.category === 'notice' ? '공지사항' : p.category === 'reference' ? '자료실' : p.category === 'qna' ? '문의사항' : String(p.category || '게시글'));
                const href = `view?id=${encodeURIComponent(p.id)}`;
                const iconHtml = window.nkMenuIcon(p.category, { name: catLabel, type: cm ? cm.type : 'BOARD', className: 'nk-gsearch-icon' });
                html += `<li><a href="${href}">${iconHtml}<span class="nk-gsearch-badge is-${typeKey}">${window.escapeHtml(catLabel)}</span><span class="nk-gsearch-item-title">${window.escapeHtml(p.title || '')}</span><span class="nk-gsearch-arrow">→</span></a></li>`;
            });
            html += '</ul></div>';
        }
        box.innerHTML = html;
    }

    window.openNkGlobalSearch = function () {
        if (typeof window.closeMobileMenu === 'function') window.closeMobileMenu(false);
        const modal = ensureSearchModal();
        modal.hidden = false;
        document.body.classList.add('nk-gsearch-open');
        const inp = document.getElementById('nk-gsearch-input');
        if (inp) setTimeout(() => { inp.focus(); inp.select(); }, 30);
    };

    window.closeNkGlobalSearch = function () {
        const modal = document.getElementById('nk-global-search-modal');
        if (modal) modal.hidden = true;
        document.body.classList.remove('nk-gsearch-open');
    };
})();

// 10. 원 정보 기억하기 공통 헬퍼 (발주서 · 견적서 공유)
window.NKOrgProfile = {
    STORAGE_KEY: 'nk_org_profile_v1',
    FIELDS: ['wonName', 'manager', 'phone', 'email', 'region'],
    load() {
        try {
            const raw = localStorage.getItem(this.STORAGE_KEY);
            if (!raw) return null;
            const parsed = JSON.parse(raw);
            return parsed && typeof parsed === 'object' ? parsed : null;
        } catch (_) { return null; }
    },
    save(profile) {
        try {
            const clean = {};
            this.FIELDS.forEach(k => { clean[k] = String(profile?.[k] || '').trim().slice(0, 120); });
            if (!clean.wonName && !clean.manager && !clean.phone) return false;
            localStorage.setItem(this.STORAGE_KEY, JSON.stringify(clean));
            return true;
        } catch (_) { return false; }
    },
    clear() {
        try { localStorage.removeItem(this.STORAGE_KEY); } catch (_) {}
    },
    applyToForm(formEl) {
        if (!formEl) return false;
        const data = this.load();
        if (!data) return false;
        let filled = false;
        this.FIELDS.forEach(k => {
            const el = formEl.querySelector(`[name="${k}"]`);
            if (el && !el.value && data[k]) {
                el.value = data[k];
                filled = true;
            }
        });
        return filled;
    }
};


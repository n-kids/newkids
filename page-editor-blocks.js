/* Visual granular block-by-block page editor studio.
   Supports unified (PC+Mobile together) and per-device (PC-only / Mobile-only) editing
   for block ordering, visibility, and active toggles while preserving configured ratios.
   Uses window.__nkEditorBridge and nk-editor-state without altering legacy editor contracts. */
(() => {
 'use strict';
 const bridge = () => window.__nkEditorBridge;
 const $ = id => document.getElementById(id);
 const DEFAULT_ORDER = ['quick', 'app', 'hero', 'cols', 'edu'];
 const DEFAULT_MOBILE_ORDER = ['hero', 'quick', 'app', 'cols', 'edu'];
 let activeBlock = 'hero';
 let studioCollapsed = false;
 const initScopeParam = new URLSearchParams(location.search).get('scope');
 let editScope = ['both', 'pc', 'mobile'].includes(initScopeParam) ? initScopeParam : 'both'; // 'both' | 'pc' | 'mobile'

 const getPath = (obj, path) => path.split('.').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), obj);
 function setPath(obj, path, val) {
  const keys = path.split('.');
  let cur = obj;
  for (let i = 0; i < keys.length - 1; i++) {
   if (!cur[keys[i]] || typeof cur[keys[i]] !== 'object') cur[keys[i]] = {};
   cur = cur[keys[i]];
  }
  if (val === undefined) delete cur[keys[keys.length - 1]];
  else cur[keys[keys.length - 1]] = val;
 }

 function pruneDeviceOverrides(doc) {
  if (!doc || !doc.deviceOverrides || typeof doc.deviceOverrides !== 'object') return;
  ['pc', 'mobile'].forEach(dev => {
   const cfg = doc.deviceOverrides[dev];
   if (!cfg || typeof cfg !== 'object') { delete doc.deviceOverrides[dev]; return; }
   if (cfg.visibility && typeof cfg.visibility === 'object' && !Object.keys(cfg.visibility).length) delete cfg.visibility;
   if (Array.isArray(cfg.blockOrder) && !cfg.blockOrder.length) delete cfg.blockOrder;
   if (!Object.keys(cfg).length) delete doc.deviceOverrides[dev];
  });
  if (!Object.keys(doc.deviceOverrides).length) delete doc.deviceOverrides;
 }

 function getSectionVisible(doc, secId) {
  const s = (doc.sections || []).find(x => x.id === secId);
  return !s || s.visible !== false;
 }
 function setSectionVisible(doc, secId, visible) {
  doc.sections = Array.isArray(doc.sections) ? doc.sections.slice() : [];
  const s = doc.sections.find(x => x.id === secId);
  if (s) s.visible = visible;
  else doc.sections.push({ id: secId, visible });
 }

 function highlightPreview(selector, label) {
  try {
   const frame = $('preview');
   if (frame && frame.contentWindow) {
    frame.contentWindow.postMessage({ type: 'nk-page-editor-highlight', selector: selector || '', label: label || '' }, location.origin);
   }
  } catch (_) {}
 }

 function updateDoc(mutator, opts = {}) {
  const b = bridge();
  if (!b) return;
  const st = b.getState();
  if (!st || st.busy || !st.allowed || !st.pageLoaded) return;
  if (opts.fast && typeof b.patchDoc === 'function') {
   b.patchDoc(d => {
    mutator(d, st);
    pruneDeviceOverrides(d);
   }, { dirty: true, reason: 'block-studio' });
   return;
  }
  const next = JSON.parse(JSON.stringify(st.doc || {}));
  mutator(next, st);
  pruneDeviceOverrides(next);
  b.applyDoc(next, { dirty: true, reason: 'block-studio' });
 }

 function normalizeOrder(raw, fallback = DEFAULT_ORDER) {
  const arr = Array.isArray(raw) ? raw : [];
  const out = [];
  [...arr, ...fallback].forEach(id => { if (fallback.includes(id) && !out.includes(id)) out.push(id); });
  return out;
 }

 function getMainOrder(doc, scope = editScope) {
  if (scope === 'pc' && Array.isArray(doc?.deviceOverrides?.pc?.blockOrder)) {
   return normalizeOrder(doc.deviceOverrides.pc.blockOrder, DEFAULT_ORDER);
  }
  if (scope === 'mobile' && Array.isArray(doc?.deviceOverrides?.mobile?.blockOrder)) {
   return normalizeOrder(doc.deviceOverrides.mobile.blockOrder, DEFAULT_MOBILE_ORDER);
  }
  if (Array.isArray(doc?.blockStyles?.blockOrder) && doc.blockStyles.blockOrder.length) {
   return normalizeOrder(doc.blockStyles.blockOrder, DEFAULT_ORDER);
  }
  return scope === 'mobile' ? DEFAULT_MOBILE_ORDER.slice() : DEFAULT_ORDER.slice();
 }

 function hasOrderDivergence(doc) {
  const pcOrd = getMainOrder(doc, 'pc');
  const mobOrd = getMainOrder(doc, 'mobile');
  return JSON.stringify(pcOrd) !== JSON.stringify(mobOrd);
 }

 function hasDeviceOverride(doc, dev) {
  const cfg = doc?.deviceOverrides?.[dev];
  if (!cfg || typeof cfg !== 'object') return false;
  return Boolean((Array.isArray(cfg.blockOrder) && cfg.blockOrder.length) || (cfg.visibility && Object.keys(cfg.visibility).length));
 }

 function moveMainBlock(orderKey, dir) {
  updateDoc(doc => {
   const order = getMainOrder(doc, editScope);
   const i = order.indexOf(orderKey);
   const j = i + dir;
   if (i < 0 || j < 0 || j >= order.length) return;
   [order[i], order[j]] = [order[j], order[i]];
   if (editScope === 'both') {
    setPath(doc, 'blockStyles.blockOrder', order);
    if (doc.deviceOverrides?.pc) delete doc.deviceOverrides.pc.blockOrder;
    if (doc.deviceOverrides?.mobile) delete doc.deviceOverrides.mobile.blockOrder;
   } else {
    setPath(doc, `deviceOverrides.${editScope}.blockOrder`, order);
   }
  });
 }

 function getDeviceVisibilityOverride(doc, dev, visKey) {
  const v = doc?.deviceOverrides?.[dev]?.visibility?.[visKey];
  return typeof v === 'boolean' ? v : undefined;
 }

 function setScopedVisibility(doc, visKey, val, baseSetter) {
  const nextVal = Boolean(val);
  if (editScope === 'both') {
   if (typeof baseSetter === 'function') baseSetter(doc, nextVal);
   if (doc.deviceOverrides?.pc?.visibility) delete doc.deviceOverrides.pc.visibility[visKey];
   if (doc.deviceOverrides?.mobile?.visibility) delete doc.deviceOverrides.mobile.visibility[visKey];
  } else {
   setPath(doc, `deviceOverrides.${editScope}.visibility.${visKey}`, nextVal);
  }
 }

 function getScopedVisibility(doc, visKey, baseVal, deviceOverrideDefaultPc) {
  const pcOv = getDeviceVisibilityOverride(doc, 'pc', visKey);
  const mobOv = getDeviceVisibilityOverride(doc, 'mobile', visKey);
  const pcBase = deviceOverrideDefaultPc !== undefined ? deviceOverrideDefaultPc : baseVal;
  const pcVal = pcOv !== undefined ? pcOv : pcBase;
  const mobVal = mobOv !== undefined ? mobOv : baseVal;
  if (editScope === 'pc') return { value: pcVal, pcVal, mobVal, overridden: pcOv !== undefined, differs: pcVal !== mobVal };
  if (editScope === 'mobile') return { value: mobVal, pcVal, mobVal, overridden: mobOv !== undefined, differs: pcVal !== mobVal };
  return { value: baseVal, pcVal, mobVal, overridden: pcOv !== undefined || mobOv !== undefined, differs: pcVal !== mobVal };
 }

 function setEditScope(nextScope, opts = {}) {
  if (!['both', 'pc', 'mobile'].includes(nextScope)) return;
  editScope = nextScope;
  if (typeof window.__nkSyncUrlParam === 'function') window.__nkSyncUrlParam('scope', editScope);
  if (!opts.silentPreview && !document.body.classList.contains('nk-dual-preview')) {
   if (nextScope === 'pc') document.querySelector('[data-width="1280"]')?.click();
   else if (nextScope === 'mobile') document.querySelector('[data-width="390"]')?.click();
  }
  renderStudio();
 }
 window.__nkGetEditScope = () => editScope;
 window.__nkSetEditScope = setEditScope;

 function getSubpageKind(st) {
  const k = st.key || '';
  if (k === 'page:order') return 'order';
  if (k === 'page:proposal') return 'proposal';
  if (k === 'page:app-install') return 'app-install';
  const code = k.replace(/^page:/, '');
  const row = (st.catRows || []).find(r => r.code === code);
  if (row && (row.type === 'EDU' || row.type === 'EVENT')) return row.type === 'EVENT' ? 'event' : 'edu';
  if (row && row.type === 'BOARD') return 'board';
  return 'static';
 }

 function getBlocks(st) {
  const doc = st.doc || {};
  if (st.key === 'main') {
   const order = getMainOrder(doc, editScope);
   const quickBase = getSectionVisible(doc, 'quick-links') && getPath(doc, 'mainSections.quickLinks.showRef') !== false;
   const quickVis = getScopedVisibility(doc, 'quick', quickBase, false);
   const appBase = getSectionVisible(doc, 'quick-links') && getPath(doc, 'mainSections.quickLinks.showApp') !== false;
   const appVis = getScopedVisibility(doc, 'app', appBase);
   const heroBase = getPath(doc, 'blockStyles.heroVisible') !== false;
   const heroVis = getScopedVisibility(doc, 'hero', heroBase);
   const noticeBase = getPath(doc, 'mainSections.notices.visible') !== false;
   const noticeVis = getScopedVisibility(doc, 'notice', noticeBase);
   const eventsBase = getSectionVisible(doc, 'events');
   const eventsVis = getScopedVisibility(doc, 'events', eventsBase);
   const eduBase = getSectionVisible(doc, 'curriculum');
   const eduVis = getScopedVisibility(doc, 'edu', eduBase);
   const eduPreviewBase = getPath(doc, 'mainSections.curriculum.showPreview') !== false;
   const eduPreviewVis = getScopedVisibility(doc, 'edu-preview', eduPreviewBase);

   const byOrder = {
    quick: {
     id: 'quick', orderKey: 'quick', icon: '⚡', name: '바로가기', sel: '#m-quick-sec',
     visible: quickVis.value,
     visState: quickVis,
     hasExplicitDiff: (getDeviceVisibilityOverride(doc, 'pc', 'quick') !== undefined || getDeviceVisibilityOverride(doc, 'mobile', 'quick') !== undefined) && quickVis.differs,
     toggle: (d, v) => setScopedVisibility(d, 'quick', v, (dd, val) => {
      if (val && !getSectionVisible(dd, 'quick-links')) {
       setSectionVisible(dd, 'quick-links', true);
       if (getPath(dd, 'mainSections.quickLinks.showApp') === undefined) setPath(dd, 'mainSections.quickLinks.showApp', false);
      }
      setPath(dd, 'mainSections.quickLinks.showRef', val);
     })
    },
    app: {
     id: 'app', orderKey: 'app', icon: '📱', name: '주문앱 배너', sel: '#m-home .m-app',
     visible: appVis.value,
     visState: appVis,
     hasExplicitDiff: appVis.differs,
     toggle: (d, v) => setScopedVisibility(d, 'app', v, (dd, val) => {
      if (val && !getSectionVisible(dd, 'quick-links')) {
       setSectionVisible(dd, 'quick-links', true);
       if (getPath(dd, 'mainSections.quickLinks.showRef') === undefined) setPath(dd, 'mainSections.quickLinks.showRef', false);
      }
      setPath(dd, 'mainSections.quickLinks.showApp', val);
     })
    },
    hero: {
     id: 'hero', orderKey: 'hero', icon: '🖼️', name: '메인 히어로', sel: '#m-home .m-hero',
     visible: heroVis.value,
     visState: heroVis,
     hasExplicitDiff: heroVis.differs,
     toggle: (d, v) => setScopedVisibility(d, 'hero', v, (dd, val) => setPath(dd, 'blockStyles.heroVisible', val))
    },
    cols: [
     {
      id: 'notice', orderKey: 'cols', icon: '📢', name: '공지사항', sel: '#m-notice-sec',
      visible: noticeVis.value,
      visState: noticeVis,
      hasExplicitDiff: noticeVis.differs,
      toggle: (d, v) => setScopedVisibility(d, 'notice', v, (dd, val) => setPath(dd, 'mainSections.notices.visible', val))
     },
     {
      id: 'events', orderKey: 'cols', icon: '🎉', name: '행사 프로그램', sel: '#m-events-sec',
      visible: eventsVis.value,
      visState: eventsVis,
      hasExplicitDiff: eventsVis.differs,
      toggle: (d, v) => setScopedVisibility(d, 'events', v, (dd, val) => setSectionVisible(dd, 'events', val))
     }
    ],
    edu: [
     {
      id: 'edu', orderKey: 'edu', icon: '📚', name: '교육·과목 칩', sel: '#m-edu-sec',
      visible: eduVis.value,
      visState: eduVis,
      hasExplicitDiff: eduVis.differs,
      toggle: (d, v) => setScopedVisibility(d, 'edu', v, (dd, val) => setSectionVisible(dd, 'curriculum', val))
     },
     {
      id: 'edu-preview', icon: '🧩', name: '교재 미리보기', sel: '#m-edu-preview',
      visible: eduPreviewVis.value,
      visState: eduPreviewVis,
      hasExplicitDiff: eduPreviewVis.differs,
      toggle: (d, v) => setScopedVisibility(d, 'edu-preview', v, (dd, val) => setPath(dd, 'mainSections.curriculum.showPreview', val))
     }
    ]
   };
   const list = [];
   order.forEach(k => {
    const item = byOrder[k];
    if (Array.isArray(item)) list.push(...item);
    else if (item) list.push(item);
   });
   const contactBase = getSectionVisible(doc, 'contact');
   const contactVis = getScopedVisibility(doc, 'contact', contactBase);
   list.push({
    id: 'contact', icon: '📞', name: '상담 안내', sel: '#contact',
    visible: contactVis.value,
    visState: contactVis,
    hasExplicitDiff: contactVis.differs,
    toggle: (d, v) => setScopedVisibility(d, 'contact', v, (dd, val) => setSectionVisible(dd, 'contact', val))
   });
   list.push({ id: 'chrome', icon: '🧭', name: '헤더 · 푸터', sel: 'header' });
   return list;
  }

  const kind = getSubpageKind(st);
  const isDefaults = st.key === 'page:defaults';
  const filterLabel = kind === 'board' ? '태그 · 도구' : kind === 'order' || kind === 'proposal' ? '요약 바 · 섹션' : kind === 'app-install' ? 'QR · 설치 안내' : kind === 'static' ? '페이지 폭 · 히어로' : '필터 칩 · 찜';
  const subHeroBase = kind === 'static'
   ? getPath(doc, 'pageCustom.pgShowHero') !== false
   : getPath(doc, 'pageCustom.showHero') !== false;
  const subHeroVis = getScopedVisibility(doc, 'sub-hero', subHeroBase);
  const subNoticeBase = getPath(doc, 'pageCustom.showNotice') !== false;
  const subNoticeVis = getScopedVisibility(doc, 'sub-notice', subNoticeBase);
  const subControlsBase = (kind === 'edu' || kind === 'event') ? getPath(doc, 'pageCustom.catShowControls') !== false : kind === 'order' ? getPath(doc, 'pageCustom.ordShowSummary') !== false : kind === 'proposal' ? getPath(doc, 'pageCustom.prpShowSummary') !== false : true;
  const subControlsVis = getScopedVisibility(doc, 'sub-controls', subControlsBase);

  const subBlocks = [
   {
    id: 'sub-hero', icon: '🖼️', name: '상단 배너', sel: '#view-hero, #page-hero, .ai-hero',
    visible: subHeroVis.value, visState: subHeroVis, hasExplicitDiff: subHeroVis.differs,
    toggle: (d, v) => setScopedVisibility(d, 'sub-hero', v, (dd, val) => {
     if (kind === 'static') setPath(dd, 'pageCustom.pgShowHero', val);
     else setPath(dd, 'pageCustom.showHero', val);
    })
   }
  ];
  if (!isDefaults) {
   subBlocks.push(
    {
     id: 'sub-notice', icon: '📣', name: '개별 안내 배너', sel: '#nk-page-custom-notice',
     visible: subNoticeVis.value, visState: subNoticeVis, hasExplicitDiff: subNoticeVis.differs,
     toggle: (d, v) => setScopedVisibility(d, 'sub-notice', v, (dd, val) => setPath(dd, 'pageCustom.showNotice', val))
    },
    {
     id: 'sub-controls', icon: '🎛️', name: filterLabel, sel: '.catalog-controls, .board-controls, .board-cat-tabs, #hashtag-area, #nk-order-summary, #nk-proposal-summary, .ai-qr',
     ...(kind === 'edu' || kind === 'event' || kind === 'order' || kind === 'proposal' ? {
      visible: subControlsVis.value, visState: subControlsVis, hasExplicitDiff: subControlsVis.differs,
      toggle: (d, v) => setScopedVisibility(d, 'sub-controls', v, (dd, val) => {
       if (kind === 'edu' || kind === 'event') setPath(dd, 'pageCustom.catShowControls', val);
       else if (kind === 'order') setPath(dd, 'pageCustom.ordShowSummary', val);
       else if (kind === 'proposal') setPath(dd, 'pageCustom.prpShowSummary', val);
      })
     } : {})
    }
   );
  }
  subBlocks.push(
   { id: 'sub-cards', icon: '🗂️', name: '카드 · 글자 · 여백', sel: '#post-list, #board-list-wrapper, .proposal-box, .ai-feats' },
   { id: 'sub-buttons', icon: '🔘', name: '버튼 · 하단 CTA', sel: '#nk-page-custom-cta, .btn-action, .ai-btn' },
   { id: 'chrome', icon: '🧭', name: '헤더 · 푸터', sel: 'header' }
  );
  return subBlocks;
 }

 /* Control builders */
 function makeRange(label, path, min, max, defVal, unit = 'px', doc) {
  const wrap = document.createElement('label');
  wrap.className = 'nk-bs-range';
  const cur = getPath(doc, path);
  const numVal = cur !== '' && cur !== undefined && cur !== null && Number.isFinite(Number(cur)) ? Number(cur) : defVal;
  const top = document.createElement('span');
  top.className = 'nk-bs-range-top';
  const lbl = document.createElement('span'); lbl.textContent = label;
  const out = document.createElement('strong'); out.textContent = (cur === '' || cur === undefined) ? `기본 (${defVal}${unit})` : `${numVal}${unit}`;
  top.append(lbl, out);
  const inp = document.createElement('input');
  inp.type = 'range'; inp.min = String(min); inp.max = String(max); inp.value = String(numVal);
  inp.dataset.bsPath = path;
  inp.addEventListener('input', () => {
   out.textContent = inp.value + unit;
   updateDoc(d => setPath(d, path, Number(inp.value)), { fast: true });
  });
  wrap.append(top, inp);
  return wrap;
 }

 function makeText(label, path, placeholder, maxLen, doc) {
  const wrap = document.createElement('label');
  wrap.textContent = label;
  const inp = document.createElement('input');
  inp.type = 'text'; inp.maxLength = maxLen || 120; inp.placeholder = placeholder || '';
  inp.value = getPath(doc, path) ?? '';
  inp.dataset.bsPath = path;
  inp.addEventListener('input', () => updateDoc(d => setPath(d, path, inp.value), { fast: true }));
  wrap.append(inp);
  return wrap;
 }

 function makeDeviceCheck(label, path, defaultTrue, doc, visKey, pcDefault) {
  const wrap = document.createElement('label');
  wrap.className = 'check nk-bs-dev-check';
  const inp = document.createElement('input');
  inp.type = 'checkbox';
  const cur = getPath(doc, path);
  const baseVal = defaultTrue ? cur !== false : cur === true;
  const keyName = visKey || path.split('.').pop();
  const vs = getScopedVisibility(doc, keyName, baseVal, pcDefault);
  inp.checked = vs.value;
  inp.dataset.bsPath = path;
  inp.dataset.bsVisKey = keyName;
  inp.addEventListener('change', () => {
   updateDoc(d => setScopedVisibility(d, keyName, inp.checked, (dd, val) => setPath(dd, path, val)));
  });
  wrap.append(inp, document.createTextNode(label));
  if (editScope === 'pc' || editScope === 'mobile') {
   const tag = document.createElement('span');
   tag.className = 'nk-device-pill ' + (editScope === 'pc' ? 'is-pc' : 'is-mob');
   tag.textContent = editScope === 'pc' ? 'PC' : '모바일';
   wrap.append(tag);
  } else if (vs.differs && !(keyName === 'quick' && getDeviceVisibilityOverride(doc, 'pc', 'quick') === undefined && getDeviceVisibilityOverride(doc, 'mobile', 'quick') === undefined)) {
   const tag = document.createElement('span');
   tag.className = 'nk-device-pill is-diff';
   tag.textContent = `PC ${vs.pcVal ? 'ON' : 'OFF'} · 모바일 ${vs.mobVal ? 'ON' : 'OFF'}`;
   wrap.append(tag);
  }
  return wrap;
 }

 function makeScopeDivider() {
  if (editScope === 'both') return null;
  const div = document.createElement('div');
  div.className = 'nk-bs-scope-divider';
  div.textContent = '아래 비율·크기·색상·문구는 현재 설정된 공통 비율 그대로 유지됩니다.';
  return div;
 }

 function makeSelect(label, path, choices, doc) {
  const wrap = document.createElement('label');
  wrap.textContent = label;
  const sel = document.createElement('select');
  sel.dataset.bsPath = path;
  const cur = String(getPath(doc, path) ?? '');
  choices.forEach(([val, txt]) => {
   const o = document.createElement('option');
   o.value = val; o.textContent = txt;
   if (cur === val) o.selected = true;
   sel.append(o);
  });
  sel.addEventListener('change', () => updateDoc(d => setPath(d, path, sel.value)));
  wrap.append(sel);
  return wrap;
 }

 function makeColor(label, path, defHex, doc) {
  const wrap = document.createElement('label');
  wrap.textContent = label;
  const inp = document.createElement('input');
  inp.type = 'color';
  const cur = String(getPath(doc, path) || '');
  inp.value = /^#[0-9a-f]{6}$/i.test(cur) ? cur : defHex;
  inp.dataset.bsPath = path;
  inp.addEventListener('input', () => updateDoc(d => setPath(d, path, inp.value), { fast: true }));
  wrap.append(inp);
  return wrap;
 }

 function makePair(a, b) {
  const d = document.createElement('div');
  d.className = 'pair';
  d.append(a, b);
  return d;
 }

 function renderInspector(st, block) {
  const box = $('nk-block-inspector');
  if (!box || !block) return;
  const doc = st.doc || {};
  box.replaceChildren();

  const head = document.createElement('div');
  head.className = 'nk-bs-ins-head';
  const title = document.createElement('strong');
  const scopeTag = editScope === 'pc' ? ' [PC 전용]' : editScope === 'mobile' ? ' [모바일 전용]' : '';
  title.textContent = `${block.icon} ${block.name} 세분화 편집${scopeTag}`;
  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'nk-reset-btn';
  resetBtn.textContent = '↺ 이 블록 초기화';
  head.append(title, resetBtn);
  box.append(head);

  const body = document.createElement('div');
  body.className = 'nk-bs-ins-body';
  const resetPaths = [];
  const resetVisKeys = [];
  const add = (...nodes) => nodes.forEach(n => {
   if (!n) return;
   n.querySelectorAll?.('[data-bs-path]').forEach(el => resetPaths.push(el.dataset.bsPath));
   if (n.dataset?.bsPath) resetPaths.push(n.dataset.bsPath);
   n.querySelectorAll?.('[data-bs-vis-key]').forEach(el => resetVisKeys.push(el.dataset.bsVisKey));
   if (n.dataset?.bsVisKey) resetVisKeys.push(n.dataset.bsVisKey);
   body.append(n);
  });

  if (block.id === 'quick') {
   const note = document.createElement('div');
   note.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:8px 10px;border-radius:8px;background:#f8fafc;border:1px solid #e2e8f0;font-size:12px;color:#475569;';
   const txt = document.createElement('span');
   txt.textContent = editScope === 'pc'
    ? '🖥️ PC 화면은 기본 숨김이지만, PC만 따로 편집에서 활성화하면 PC에도 표시할 수 있어요.'
    : '📱 기본은 모바일(768px 이하) 표시입니다. PC·모바일 따로 편집에서 기기별 표시를 지정할 수 있어요.';
   const mobBtn = document.createElement('button');
   mobBtn.type = 'button';
   mobBtn.className = 'nk-reset-btn';
   mobBtn.textContent = editScope === 'pc' ? 'PC 미리보기' : '모바일 미리보기';
   mobBtn.addEventListener('click', () => {
    document.querySelector(editScope === 'pc' ? '[data-width="1280"]' : '[data-width="390"]')?.click();
    setTimeout(() => highlightPreview('#m-quick-sec', '바로가기'), 120);
   });
   note.append(txt, mobBtn);
   add(
    note,
    makeDeviceCheck('바로가기 섹션 표시', 'mainSections.quickLinks.showRef', true, doc, 'quick', false),
    makeDeviceCheck('카드 아이콘 표시', 'blockStyles.quickShowIcon', true, doc, 'quickShowIcon'),
    makeScopeDivider(),
    makeText('섹션 제목', 'blockStyles.quickTitle', '바로가기', 40, doc),
    makeSelect('한 줄 버튼 수', 'blockStyles.quickCols', [['', '3열 (기본)'], ['2', '2열 (크게)'], ['3', '3열'], ['4', '4열 (콤팩트)']], doc),
    makePair(
     makeRange('카드 모서리 둥글기', 'blockStyles.quickRadius', 0, 28, 16, 'px', doc),
     makeRange('카드 글자 크기', 'blockStyles.quickFontSize', 11, 18, 14, 'px', doc)
    ),
    makePair(
     makeColor('카드 배경색', 'mainSections.quickLinks.refBgColor', '#ffffff', doc),
     makeColor('카드 글자·아이콘색', 'mainSections.quickLinks.refTextColor', '#1b2433', doc)
    )
   );
  } else if (block.id === 'app') {
   add(
    makeDeviceCheck('주문 앱 배너 표시', 'mainSections.quickLinks.showApp', true, doc, 'app'),
    makeDeviceCheck('오른쪽 QR 코드 표시', 'blockStyles.appShowQr', true, doc, 'appShowQr'),
    makeScopeDivider(),
    makeText('배너 제목', 'mainSections.quickLinks.appTitle', '뉴키즈 주문앱 설치하기', 80, doc),
    makeText('배너 설명', 'mainSections.quickLinks.appDesc', '교재 주문·견적서 요청을 휴대폰으로 간편하게', 120, doc),
    makeText('클릭 이동 주소', 'mainSections.quickLinks.appUrl', 'app-install', 120, doc),
    makePair(makeColor('배경색', 'mainSections.quickLinks.appBgColor', '#172451', doc), makeColor('글자색', 'mainSections.quickLinks.appTextColor', '#ffffff', doc)),
    makePair(makeRange('제목 크기', 'blockStyles.appTitleSize', 13, 24, 17, 'px', doc), makeRange('모서리 둥글기', 'blockStyles.appRadius', 0, 32, 16, 'px', doc)),
    makeRange('상하 여백', 'blockStyles.appPadY', 8, 36, 18, 'px', doc)
   );
  } else if (block.id === 'hero') {
   add(
    makeDeviceCheck('메인 히어로 카드 표시', 'blockStyles.heroVisible', true, doc, 'hero'),
    makeDeviceCheck('상단 배지 표시', 'hero.showEyebrow', true, doc, 'heroShowEyebrow'),
    makeDeviceCheck('일러스트 이미지 표시', 'hero.showArt', true, doc, 'heroShowArt'),
    makeScopeDivider(),
    makeText('상단 배지 문구', 'hero.eyebrowText', '김포 · 고양 · 파주 어린이집·유치원 교육 파트너', 80, doc),
    makeText('히어로 제목', 'title', '우리 원에 필요한 모든 즐거움, 뉴키즈', 200, doc),
    makeText('히어로 설명', 'description', '교재부터 원어민·시즌 행사까지 한곳에서 고르고 주문하세요.', 300, doc),
    makePair(makeSelect('이미지 위치 (PC)', 'blockStyles.heroImgPos', [['', '왼쪽 (기본)'], ['right', '오른쪽'], ['top', '위쪽 (세로형)']], doc), makeSelect('텍스트 정렬', 'hero.heroAlign', [['', '기본'], ['left', '왼쪽 정렬'], ['center', '가운데 정렬']], doc)),
    makePair(makeRange('제목 크기', 'blockStyles.heroTitleSize', 20, 46, 32, 'px', doc), makeRange('설명 크기', 'blockStyles.heroDescSize', 12, 22, 15, 'px', doc)),
    makeRange('카드 모서리 둥글기', 'blockStyles.heroRadius', 0, 36, 20, 'px', doc),
    makePair(makeColor('카드 배경색', 'hero.background', '#f7f0e4', doc), makeColor('제목 글자색', 'hero.titleColor', '#172451', doc)),
    makePair(makeColor('설명 글자색', 'hero.descriptionColor', '#545b6e', doc), makeColor('배지 글자색', 'hero.badgeTextColor', '#9a6b3c', doc)),
    makeText('배경/일러스트 이미지 URL', 'hero.backgroundImage', 'https://... (비우면 기본 일러스트)', 400, doc),
    makePair(
     makeSelect('이미지 초점 위치', 'hero.objectPosition', [['', '기본'], ['center top', '상단 (머리 우선)'], ['center 25%', '상단 25%'], ['center center', '정중앙'], ['center 75%', '하단 75%'], ['center bottom', '하단'], ['left center', '좌측'], ['right center', '우측']], doc),
     makeText('이미지 대체 텍스트 (alt)', 'hero.imageAlt', '예: 선생님과 아이들 교실 일러스트', 140, doc)
    ),
    makeDeviceCheck('핵심 지원 체크리스트 표시', 'hero.showPoints', true, doc, 'heroShowPoints'),
    makeText('핵심 지원 항목 (쉼표로 구분)', 'hero.pointsText', '원 규모별 맞춤 견적, 연간계획안 · 수업 자료 제공', 200, doc),
    makeDeviceCheck('보조 버튼(두 번째 버튼) 표시', 'ghostButton.visible', true, doc, 'ghostButtonVisible'),
    makePair(makeText('보조 버튼 문구', 'ghostButton.text', '교육 프로그램 보기', 80, doc), makeText('보조 버튼 주소', 'ghostButton.url', '#curriculum', 120, doc))
   );
  } else if (block.id === 'contact') {
   const contactWrap = document.createElement('label');
   contactWrap.className = 'check nk-bs-dev-check';
   const contactChk = document.createElement('input');
   contactChk.type = 'checkbox';
   const cVs = getScopedVisibility(doc, 'contact', getSectionVisible(doc, 'contact'));
   contactChk.checked = cVs.value;
   contactChk.dataset.bsVisKey = 'contact';
   contactChk.addEventListener('change', () => {
    updateDoc(d => setScopedVisibility(d, 'contact', contactChk.checked, (dd, val) => setSectionVisible(dd, 'contact', val)));
   });
   contactWrap.append(contactChk, document.createTextNode('상담 안내 섹션 표시'));
   if (editScope === 'pc' || editScope === 'mobile') {
    const tag = document.createElement('span');
    tag.className = 'nk-device-pill ' + (editScope === 'pc' ? 'is-pc' : 'is-mob');
    tag.textContent = editScope === 'pc' ? 'PC' : '모바일';
    contactWrap.append(tag);
   }
   add(
    contactWrap,
    makeScopeDivider(),
    makeText('상담 섹션 제목', 'mainSections.contact.title', '궁금하신 점이 있으신가요?', 100, doc),
    makeText('상담 섹션 설명', 'mainSections.contact.description', '아래 번호로 전화주시면 자세한 상담을 도와드리겠습니다.', 200, doc),
    makePair(makeText('상담 1 라벨', 'mainSections.contact.phone1Label', '상담문의 1', 40, doc), makeText('상담 1 전화번호', 'mainSections.contact.phone1', '010-2333-2563', 30, doc)),
    makePair(makeText('상담 2 라벨', 'mainSections.contact.phone2Label', '상담문의 2', 40, doc), makeText('상담 2 전화번호', 'mainSections.contact.phone2', '010-5522-8109', 30, doc)),
    makePair(makeColor('섹션 배경색', 'mainSections.contact.bgColor', '#172451', doc), makeColor('제목 글자색', 'mainSections.contact.titleColor', '#ffffff', doc)),
    makePair(makeColor('전화 버튼 배경색', 'mainSections.contact.cardBgColor', '#ffffff', doc), makeColor('전화 버튼 글자색', 'mainSections.contact.cardTextColor', '#172451', doc))
   );
  } else if (block.id === 'notice') {
   add(
    makeDeviceCheck('공지사항 섹션 표시', 'mainSections.notices.visible', true, doc, 'notice'),
    makeDeviceCheck('공지 · 행사 위치 바꾸기 (좌우/상하 반전)', 'blockStyles.colsSwap', false, doc, 'colsSwap'),
    makePair(makeDeviceCheck('전체보기 링크 표시', 'blockStyles.noShowMore', true, doc, 'noShowMore'), makeDeviceCheck('작성 날짜 표시', 'blockStyles.noShowDate', true, doc, 'noShowDate')),
    makeScopeDivider(),
    makePair(makeText('섹션 제목', 'mainSections.notices.title', '공지사항', 50, doc), makeText('전체보기 링크 문구', 'blockStyles.noMoreText', '전체보기', 30, doc)),
    makePair(makeRange('제목 크기', 'blockStyles.noTitleSize', 15, 28, 20, 'px', doc), makeRange('공지 글자 크기', 'blockStyles.noItemSize', 12, 18, 15, 'px', doc)),
    makeRange('공지 카드 둥글기', 'blockStyles.noCardRadius', 0, 28, 16, 'px', doc),
    makePair(makeColor('섹션 배경색', 'mainSections.notices.bgColor', '#ffffff', doc), makeColor('제목 글자색', 'mainSections.notices.titleColor', '#172451', doc)),
    makeColor('공지 목록 카드 배경색', 'mainSections.notices.cardBgColor', '#ffffff', doc)
   );
  } else if (block.id === 'events') {
   add(
    makeDeviceCheck('카드 한 줄 설명 표시', 'blockStyles.evShowDesc', true, doc, 'evShowDesc'),
    makeScopeDivider(),
    makeText('섹션 제목', 'mainSections.events.title', '행사 프로그램', 60, doc),
    makePair(makeRange('섹션 제목 크기', 'blockStyles.evTitleSize', 15, 28, 20, 'px', doc), makeRange('카드 모서리 둥글기', 'blockStyles.evCardRadius', 0, 28, 16, 'px', doc)),
    makeRange('행사 썸네일 너비', 'blockStyles.evThumbW', 80, 180, 120, 'px', doc),
    makePair(makeColor('섹션 배경색', 'mainSections.events.bgColor', '#ffffff', doc), makeColor('카드 배경색', 'mainSections.events.cardBgColor', '#ffffff', doc)),
    makePair(makeColor('카드 테두리색', 'mainSections.events.cardBorderColor', '#e6dfd3', doc), makeColor('카드 제목색', 'mainSections.events.cardTitleColor', '#172451', doc))
   );
  } else if (block.id === 'edu') {
   add(
    makeDeviceCheck('오른쪽 전체보기 링크 표시', 'blockStyles.cuShowMore', true, doc, 'cuShowMore'),
    makeScopeDivider(),
    makePair(makeText('섹션 제목', 'mainSections.curriculum.title', '교육 프로그램', 60, doc), makeText('전체보기 링크 문구', 'blockStyles.cuMoreLinkText', '전체보기', 30, doc)),
    makeRange('섹션 제목 크기', 'blockStyles.cuTitleSize', 15, 28, 20, 'px', doc),
    makePair(
     makeSelect('과목 칩 크기', 'blockStyles.cuChipSize', [['', '보통 (기본)'], ['sm', '작게 (콤팩트)'], ['lg', '크게 (강조)']], doc),
     makeSelect('과목 칩 모양', 'blockStyles.cuChipShape', [['', '알약형 (기본)'], ['rounded', '둥근 사각형'], ['square', '각진 사각형']], doc)
    ),
    makePair(makeColor('선택된 칩 배경색', 'mainSections.curriculum.chipActiveBg', '#172451', doc), makeColor('선택된 칩 글자색', 'mainSections.curriculum.chipActiveText', '#ffffff', doc)),
    makePair(makeColor('기본 칩 배경색', 'mainSections.curriculum.cardBgColor', '#ffffff', doc), makeColor('기본 칩 테두리색', 'mainSections.curriculum.cardBorderColor', '#dce2ee', doc))
   );
  } else if (block.id === 'edu-preview') {
   const eduOpts = [['', '첫 번째 과목 (자동)'], ...(st.catRows || []).filter(r => r.type === 'EDU').map(r => [r.code, String(r.name || r.code).replace(/^[^\wㄱ-ㅎ가-힣]+\s*/, '') || r.code])];
   add(
    makeDeviceCheck('과목 칩 클릭 시 교재 미리보기 패널 표시', 'mainSections.curriculum.showPreview', true, doc, 'edu-preview'),
    makePair(makeDeviceCheck('과목 아이콘 표시', 'blockStyles.cuShowIcon', true, doc, 'cuShowIcon'), makeDeviceCheck('견적 요청 버튼 표시', 'mainSections.curriculum.quoteVisible', true, doc, 'cuQuoteVisible')),
    makeScopeDivider(),
    makePair(makeSelect('처음 선택할 과목', 'mainSections.curriculum.defaultCode', eduOpts, doc), makeSelect('미리보기 교재 수', 'mainSections.curriculum.previewCount', [['', '4권 (기본)'], ['2', '2권'], ['4', '4권'], ['6', '6권'], ['8', '8권']], doc)),
    makePair(makeSelect('PC 한 줄 카드 수', 'blockStyles.cuColsPc', [['', '4열 (기본)'], ['2', '2열'], ['3', '3열'], ['4', '4열']], doc), makeSelect('모바일 한 줄 카드 수', 'blockStyles.cuColsMob', [['', '2열 (기본)'], ['1', '1열'], ['2', '2열']], doc)),
    makePair(makeText('견적 버튼 문구', 'mainSections.curriculum.quoteText', '📋 견적 요청', 30, doc), makeText('전체 보기 문구 ({과목})', 'mainSections.curriculum.moreText', '{과목} 전체 교재 보기 →', 40, doc)),
    makePair(makeRange('패널 둥글기', 'blockStyles.cuPanelRadius', 0, 32, 18, 'px', doc), makeRange('교재 카드 둥글기', 'blockStyles.cuCardRadius', 0, 24, 14, 'px', doc)),
    makeRange('교재 제목 크기', 'blockStyles.cuCardFontSize', 11, 18, 13, 'px', doc),
    makePair(makeColor('패널 배경색', 'mainSections.curriculum.previewBgColor', '#ffffff', doc), makeColor('전체 보기 버튼색', 'mainSections.curriculum.moreBtnBg', '#172451', doc)),
    makeSelect('메인 버튼 질감 스타일', 'blockStyles.btnStyle', [['', '소프트 3D (기본)'], ['flat', '모던 플랫'], ['pill', '알약 캡슐']], doc)
   );
  } else if (block.id === 'sub-hero') {
   add(
    makeScopeDivider(),
    makeText('배너 제목', 'title', '페이지 제목', 200, doc),
    makeText('배너 설명', 'description', '페이지 설명 문구', 300, doc),
    makePair(makeRange('PC 배너 높이', 'hero.desktopHeight', 120, 480, 220, 'px', doc), makeRange('모바일 배너 높이', 'hero.mobileHeight', 100, 380, 180, 'px', doc)),
    makePair(makeColor('배너 배경색', 'hero.background', '#f7f0e4', doc), makeColor('제목 색', 'hero.titleColor', '#172451', doc)),
    makePair(makeColor('설명 색', 'hero.descriptionColor', '#545b6e', doc), makeSelect('텍스트 정렬', 'hero.heroAlign', [['', '기본'], ['left', '왼쪽'], ['center', '가운데']], doc))
   );
  } else if (block.id === 'sub-notice') {
   add(
    makeScopeDivider(),
    makeText('상단 개별 안내 배너 문구 (비우면 숨김)', 'pageCustom.noticeBanner', '예: 신학기 교재 신청 안내 · 문의 010-2333-2563', 200, doc),
    makeColor('안내 배너 배경색', 'pageCustom.noticeBg', '#f7f0e4', doc)
   );
  } else if (block.id === 'sub-controls') {
   const kind = getSubpageKind(st);
   if (kind === 'edu' || kind === 'event') {
    add(
     makeDeviceCheck('상단 카테고리 칩 · 찜 필터바 표시', 'pageCustom.catShowControls', true, doc, 'catShowControls'),
     makeDeviceCheck('카테고리 칩 표시', 'pageCustom.catShowChips', true, doc, 'catShowChips'),
     kind === 'event' ? makeScopeDivider() : null,
     kind === 'event' ? makeText('활동 갤러리 제목', 'pageCustom.catGalleryTitle', '📸 활동 갤러리', 60, doc) : null
    );
   } else if (kind === 'board') {
    add(
     makeDeviceCheck('해시태그 필터 표시', 'pageCustom.brdShowTags', true, doc, 'brdShowTags'),
     makePair(makeDeviceCheck('찜·최근본글 버튼 표시', 'pageCustom.brdShowTools', true, doc, 'brdShowTools'), makeDeviceCheck('글쓰기 버튼 표시', 'pageCustom.brdShowWrite', true, doc, 'brdShowWrite')),
     makeDeviceCheck('하단 자료 다운로드 안내 박스 표시', 'subpage.showHelpPanel', true, doc, 'subShowHelpPanel'),
     makeScopeDivider(),
     makePair(makeText('글쓰기 버튼 문구', 'pageCustom.brdWriteText', '글쓰기', 30, doc), makeText('자료실 안내 제목', 'pageCustom.brdHelpTitle', '자료 다운로드 안내', 50, doc))
    );
   } else if (kind === 'order') {
    add(
     makeDeviceCheck('하단 실시간 주문 요약 바 표시', 'pageCustom.ordShowSummary', true, doc, 'ordShowSummary'),
     makeScopeDivider(),
     makeText('요약 바 제출 버튼 문구', 'pageCustom.ordSummarySubmit', '발주서 제출 →', 30, doc),
     makePair(makeText('섹션 1 제목', 'subpage.section1Title', '주문자 정보', 60, doc), makeText('섹션 2 제목', 'subpage.section2Title', '교재 선택', 60, doc))
    );
   } else if (kind === 'proposal') {
    add(
     makeDeviceCheck('하단 실시간 견적 요약 바 표시', 'pageCustom.prpShowSummary', true, doc, 'prpShowSummary'),
     makePair(makeDeviceCheck('교육 프로그램 선택 표시', 'pageCustom.prpShowEdu', true, doc, 'prpShowEdu'), makeDeviceCheck('행사 프로그램 선택 표시', 'pageCustom.prpShowEvent', true, doc, 'prpShowEvent')),
     makeScopeDivider(),
     makePair(makeText('교육 섹션 제목', 'subpage.section2Title', '관심 교육 프로그램 선택', 60, doc), makeText('행사 섹션 제목', 'subpage.section3Title', '관심 행사 프로그램 선택', 60, doc))
    );
   } else if (kind === 'app-install') {
    add(
     makePair(makeDeviceCheck('상단 QR 코드 표시', 'pageCustom.appShowQr', true, doc, 'appShowQr'), makeDeviceCheck('설치 안내 단계 표시', 'pageCustom.appShowGuide', true, doc, 'appShowGuide')),
     makeScopeDivider(),
     makeText('앱 열기 버튼 문구', 'pageCustom.appBtnText', '앱 열기 →', 30, doc)
    );
   } else {
    add(
     makeDeviceCheck('상단 히어로 배너 표시', 'pageCustom.pgShowHero', true, doc, 'pgShowHero'),
     makeScopeDivider(),
     makeSelect('본문 카드 최대 너비', 'pageCustom.pgMaxWidth', [['', '기본 (자동)'], ['780', '780px (읽기 중심)'], ['960', '960px (표준)'], ['1180', '1180px (와이드)']], doc)
    );
   }
  } else if (block.id === 'sub-cards') {
   const kind = getSubpageKind(st);
   add(makeScopeDivider());
   if (kind === 'edu' || kind === 'event') {
    add(
     makePair(makeSelect('PC 한 줄 카드 수', 'pageCustom.catColsPc', [['', '자동 (기본)'], ['2', '2열'], ['3', '3열'], ['4', '4열']], doc), makeSelect('모바일 한 줄 카드 수', 'pageCustom.catColsMob', [['', '2열 (기본)'], ['1', '1열'], ['2', '2열']], doc)),
     makeSelect('카드 썸네일 비율', 'pageCustom.catThumbRatio', [['', '4:3 (기본)'], ['1/1', '1:1 정사각'], ['16/9', '16:9 와이드']], doc)
    );
   }
   add(
    makePair(makeRange('카드 제목 크기', 'blockStyles.subTitleSize', 14, 26, 17, 'px', doc), makeRange('본문 글자 크기', 'blockStyles.subBodySize', 12, 20, 15, 'px', doc)),
    makePair(makeRange('카드 모서리 둥글기', 'subpage.cardRadius', 0, 36, 14, 'px', doc), makeRange('카드 내부 여백', 'blockStyles.subCardPad', 6, 32, 16, 'px', doc)),
    makePair(makeColor('본문 배경색', 'subpage.bodyBgColor', '#f8f9fa', doc), makeColor('카드 배경색', 'subpage.cardBgColor', '#ffffff', doc)),
    makePair(makeColor('카드 테두리색', 'subpage.cardBorderColor', '#e2e8f0', doc), makeColor('제목 글자색', 'subpage.headingColor', '#172451', doc))
   );
  } else if (block.id === 'sub-buttons') {
   const kind = getSubpageKind(st);
   add(
    (kind === 'edu' || kind === 'event') ? makeDeviceCheck('하단 견적 요청 유도 배너 표시', 'pageCustom.catShowCta', false, doc, 'catShowCta') : null,
    makeScopeDivider(),
    makePair(
     makeSelect('버튼 디자인 스타일', 'blockStyles.subBtnStyle', [['', '소프트 3D (기본)'], ['flat', '모던 플랫'], ['pill', '알약 캡슐']], doc),
     makeRange('버튼 모서리 둥글기', 'blockStyles.subBtnRadius', 4, 99, 14, 'px', doc)
    ),
    makePair(makeColor('포인트 버튼 배경색', 'subpage.accentBgColor', '#172451', doc), makeColor('포인트 버튼 글자색', 'subpage.accentTextColor', '#ffffff', doc)),
    makeText('주요 버튼 문구 (제출)', 'subpage.submitText', '견적 요청하기 / 발주하기', 40, doc),
    (kind === 'edu' || kind === 'event') ? makeText('하단 견적 유도 버튼 문구', 'pageCustom.catCtaText', '이 프로그램으로 견적 요청하기 →', 60, doc) : null
   );
  } else if (block.id === 'chrome') {
   add(
    makeScopeDivider(),
    makePair(makeText('상단 로고 제목', 'layout.logoTitle', '뉴키즈', 40, doc), makeText('상단 로고 부제', 'layout.logoSub', '어린이집 · 유치원 파트너', 60, doc)),
    makePair(makeColor('상단 헤더 배경색', 'layout.headerBgColor', '#ffffff', doc), makeColor('상단 메뉴 글자색', 'layout.headerTextColor', '#172451', doc)),
    makePair(makeColor('하단 푸터 배경색', 'layout.footerBgColor', '#1b2a55', doc), makeColor('하단 푸터 글자색', 'layout.footerTextColor', '#c9d2e8', doc)),
    makePair(makeColor('브랜드 메인 컬러', 'layout.primaryColor', '#1b2a55', doc), makeColor('브랜드 강조 컬러', 'layout.accentColor', '#b85a17', doc))
   );
  }

  resetBtn.addEventListener('click', () => {
   resetBtn.blur();
   if (!confirm(`'${block.name}' 블록의 설정을 기본값으로 되돌릴까요?`)) return;
   updateDoc(d => {
    if (editScope === 'both') {
     resetPaths.filter(p => p !== 'title' && p !== 'description').forEach(p => setPath(d, p, undefined));
     resetVisKeys.forEach(vk => {
      if (d.deviceOverrides?.pc?.visibility) delete d.deviceOverrides.pc.visibility[vk];
      if (d.deviceOverrides?.mobile?.visibility) delete d.deviceOverrides.mobile.visibility[vk];
     });
    } else {
     resetVisKeys.forEach(vk => {
      if (d.deviceOverrides?.[editScope]?.visibility) delete d.deviceOverrides[editScope].visibility[vk];
     });
     if (d.deviceOverrides?.[editScope]?.visibility && block.id) {
      delete d.deviceOverrides[editScope].visibility[block.id];
     }
    }
   });
  });

  const detailHint = document.createElement('div');
  detailHint.className = 'nk-bs-detail-hint';
  const detailBtn = document.createElement('button');
  detailBtn.type = 'button';
  detailBtn.textContent = '상세 폼에서 전체 옵션 보기 ↓';
  detailBtn.addEventListener('click', () => {
   const targetMap = {
    hero: ['banner', '#title'],
    quick: ['body', '#qlRefTitle'],
    app: ['body', '#qlAppTitle'],
    notice: ['body', '#noTitle'],
    events: ['body', '#evTitle'],
    edu: ['body', '#cuTitle'],
    'edu-preview': ['body', '#cuPreviewCount'],
    contact: ['body', '#ctTitle'],
    chrome: ['layout', '#layLogoTitle'],
    'sub-hero': ['banner', '#title'],
    'sub-notice': ['body', '#pcNoticeBanner'],
    'sub-controls': ['body', '#subpage-design-card'],
    'sub-cards': ['body', '#subCardBgColor'],
    'sub-buttons': ['body', '#subSubmitText']
   };
   const t = targetMap[block.id];
   if (!t) return;
   if (typeof window.__nkSetEditorView === 'function') window.__nkSetEditorView(t[0]);
   const el = document.querySelector(t[1]);
   if (el) {
    const det = el.closest('details');
    if (det) det.open = true;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (el.focus) el.focus({ preventScroll: true });
   }
  });
  detailHint.append(detailBtn);
  body.append(detailHint);

  box.append(body);
 }

 function syncScopeBar(st) {
  const bar = $('nk-device-scope-bar');
  if (!bar) return;
  const doc = st.doc || {};
  bar.querySelectorAll('[data-edit-scope]').forEach(btn => {
   const on = btn.dataset.editScope === editScope;
   btn.classList.toggle('is-active', on);
   btn.setAttribute('aria-pressed', String(on));
  });
  const hint = $('nk-device-scope-hint');
  if (hint) {
   if (editScope === 'pc') {
    hint.textContent = '🖥️ PC 화면(769px 이상)의 순서 정렬·숨김·활성만 따로 편집 중 · 비율은 기존 설정 유지';
   } else if (editScope === 'mobile') {
    hint.textContent = '📱 모바일 화면(768px 이하)의 순서 정렬·숨김·활성만 따로 편집 중 · 비율은 기존 설정 유지';
   } else {
    const orderDiff = st.key === 'main' && hasOrderDivergence(doc);
    hint.textContent = orderDiff
     ? '🔗 PC·모바일 함께 편집 중 (현재 PC/모바일 순서가 다르게 설정되어 있으며, 여기서 이동하면 함께 동기화됩니다)'
     : '🔗 순서 정렬·숨김·활성 변경 시 PC와 모바일에 함께 적용됩니다. · 비율은 기존 설정 유지';
   }
  }
  const resetDevBtn = $('nk-device-scope-reset');
  if (resetDevBtn) {
   if (editScope === 'pc' && hasDeviceOverride(doc, 'pc')) {
    resetDevBtn.hidden = false;
    resetDevBtn.textContent = '↺ PC 개별 설정 초기화';
   } else if (editScope === 'mobile' && hasDeviceOverride(doc, 'mobile')) {
    resetDevBtn.hidden = false;
    resetDevBtn.textContent = '↺ 모바일 개별 설정 초기화';
   } else if (editScope === 'both' && (hasDeviceOverride(doc, 'pc') || hasDeviceOverride(doc, 'mobile'))) {
    resetDevBtn.hidden = false;
    resetDevBtn.textContent = '↺ 기기별 개별 설정 모두 통합';
   } else {
    resetDevBtn.hidden = true;
   }
  }
 }

 function renderStudio() {
  const b = bridge();
  const studio = $('nk-block-studio');
  if (!b || !studio) return;
  const st = b.getState();
  if (!st || !st.pageLoaded) return;
  syncScopeBar(st);
  const blocks = getBlocks(st);
  if (!blocks.some(x => x.id === activeBlock)) activeBlock = blocks[0]?.id || '';
  const mapEl = $('nk-block-map');
  if (!mapEl) return;
  mapEl.replaceChildren();

  const mainOrder = st.key === 'main' ? getMainOrder(st.doc, editScope) : [];
  const seenOrder = new Set();

  blocks.forEach(blk => {
   const row = document.createElement('div');
   row.className = 'nk-bm-item' + (blk.id === activeBlock ? ' is-active' : '') + (blk.visible === false ? ' is-off' : '');
   row.dataset.blockId = blk.id;

   const selectBtn = document.createElement('button');
   selectBtn.type = 'button';
   selectBtn.className = 'nk-bm-select';
   const nameSpan = document.createElement('span');
   nameSpan.textContent = `${blk.icon} ${blk.name}`;
   selectBtn.append(nameSpan);
   if (editScope === 'both' && blk.hasExplicitDiff && blk.visState) {
    const diffBadge = document.createElement('span');
    diffBadge.className = 'nk-device-pill is-diff';
    diffBadge.textContent = `PC ${blk.visState.pcVal ? '표시' : '숨김'} · 모바일 ${blk.visState.mobVal ? '표시' : '숨김'}`;
    selectBtn.append(diffBadge);
   } else if ((editScope === 'pc' || editScope === 'mobile') && blk.visState?.overridden) {
    const ovBadge = document.createElement('span');
    ovBadge.className = 'nk-device-pill ' + (editScope === 'pc' ? 'is-pc' : 'is-mob');
    ovBadge.textContent = editScope === 'pc' ? 'PC 개별' : '모바일 개별';
    selectBtn.append(ovBadge);
   }
   selectBtn.addEventListener('click', () => {
    activeBlock = blk.id;
    studioCollapsed = false;
    renderStudio();
    highlightPreview(blk.sel, blk.name);
   });
   row.append(selectBtn);

   const tools = document.createElement('div');
   tools.className = 'nk-bm-tools';
   if (typeof blk.toggle === 'function') {
    const eye = document.createElement('button');
    eye.type = 'button';
    eye.className = 'nk-bm-icon';
    const scopeLabel = editScope === 'pc' ? 'PC에서 ' : editScope === 'mobile' ? '모바일에서 ' : '';
    eye.title = scopeLabel + (blk.visible === false ? '표시로 전환' : '숨기기로 전환');
    eye.textContent = blk.visible === false ? '숨김' : '표시';
    eye.dataset.blockToggle = blk.id;
    eye.addEventListener('click', e => {
     e.stopPropagation();
     updateDoc(d => blk.toggle(d, blk.visible === false));
    });
    tools.append(eye);
   }
   if (blk.orderKey && !seenOrder.has(blk.orderKey)) {
    seenOrder.add(blk.orderKey);
    const idx = mainOrder.indexOf(blk.orderKey);
    const scopePrefix = editScope === 'pc' ? 'PC 순서 ' : editScope === 'mobile' ? '모바일 순서 ' : '';
    const up = document.createElement('button');
    up.type = 'button'; up.className = 'nk-bm-icon'; up.textContent = '▲'; up.title = scopePrefix + '위로 이동';
    up.disabled = idx <= 0; up.dataset.blockUp = blk.orderKey;
    up.addEventListener('click', e => { e.stopPropagation(); moveMainBlock(blk.orderKey, -1); });
    const dn = document.createElement('button');
    dn.type = 'button'; dn.className = 'nk-bm-icon'; dn.textContent = '▼'; dn.title = scopePrefix + '아래로 이동';
    dn.disabled = idx < 0 || idx >= mainOrder.length - 1; dn.dataset.blockDown = blk.orderKey;
    dn.addEventListener('click', e => { e.stopPropagation(); moveMainBlock(blk.orderKey, 1); });
    tools.append(up, dn);
   }
   row.append(tools);
   mapEl.append(row);
  });

  const ins = $('nk-block-inspector');
  if (ins) ins.hidden = studioCollapsed;
  const toggleBtn = $('nk-studio-toggle');
  if (toggleBtn) toggleBtn.textContent = studioCollapsed ? '세분화 편집 펼치기' : '접기';
  if (!studioCollapsed) {
   renderInspector(st, blocks.find(x => x.id === activeBlock));
  }
 }

 function mount() {
  const picker = document.querySelector('.page-picker');
  if (!picker || $('nk-block-studio')) return;
  const card = document.createElement('section');
  card.id = 'nk-block-studio';
  card.className = 'editor-card nk-block-studio';
  card.setAttribute('data-view-group', 'banner body layout');
  card.innerHTML = `
   <div class="nk-bs-top">
    <div>
     <h2>📍 화면 블록별 세분화 편집</h2>
     <p class="muted">편집할 블록을 고르거나 오른쪽 미리보기를 클릭하면 해당 영역만 바로 정밀 편집할 수 있어요.</p>
    </div>
    <button type="button" id="nk-studio-toggle" class="nk-reset-btn">접기</button>
   </div>
   <div id="nk-device-scope-bar" class="nk-device-scope-bar">
    <div class="nk-device-scope-seg" role="group" aria-label="PC·모바일 편집 범위">
     <button type="button" class="is-active" data-edit-scope="both" aria-pressed="true">🔗 함께 편집</button>
     <button type="button" data-edit-scope="pc" aria-pressed="false">🖥️ PC만 편집</button>
     <button type="button" data-edit-scope="mobile" aria-pressed="false">📱 모바일만 편집</button>
    </div>
    <div class="nk-device-scope-meta">
     <span id="nk-device-scope-hint" class="muted"></span>
     <button type="button" id="nk-device-scope-reset" class="nk-reset-btn" hidden></button>
    </div>
   </div>
   <div id="nk-block-map" class="nk-bm-grid" role="list"></div>
   <div id="nk-block-inspector" class="nk-bs-inspector"></div>
  `;
  picker.insertAdjacentElement('afterend', card);
  $('nk-studio-toggle').addEventListener('click', () => {
   studioCollapsed = !studioCollapsed;
   renderStudio();
  });
  $('nk-device-scope-bar').addEventListener('click', e => {
   const btn = e.target.closest('button[data-edit-scope]');
   if (btn) setEditScope(btn.dataset.editScope);
  });
  $('nk-device-scope-reset').addEventListener('click', () => {
   const msg = editScope === 'both' ? 'PC·모바일 개별 설정을 모두 통합할까요?' : `${editScope === 'pc' ? 'PC' : '모바일'} 개별 설정을 초기화할까요?`;
   if (!confirm(msg)) return;
   updateDoc(d => {
    if (!d.deviceOverrides) return;
    if (editScope === 'both') delete d.deviceOverrides;
    else delete d.deviceOverrides[editScope];
   });
  });

  /* Chain with preview click-to-edit so clicking preview selects the exact block & switches tab cleanly */
  const prevClick = window.__nkOnPreviewClick;
  window.__nkOnPreviewClick = target => {
   if (target && typeof target.closest === 'function') {
    const st = bridge()?.getState();
    if (st) {
     const isMain = st.key === 'main';
     let hit = '';
     let tab = '';
     if (target.closest('header, footer')) { hit = 'chrome'; tab = 'layout'; }
     else if (isMain) {
      if (target.closest('#m-edu-preview')) { hit = 'edu-preview'; tab = 'body'; }
      else if (target.closest('#m-edu-sec, #m-edu')) { hit = 'edu'; tab = 'body'; }
      else if (target.closest('#m-events-sec, #events')) { hit = 'events'; tab = 'body'; }
      else if (target.closest('#m-notice-sec, #m-notices')) { hit = 'notice'; tab = 'body'; }
      else if (target.closest('#m-quick-sec, #quick-links')) { hit = 'quick'; tab = 'body'; }
      else if (target.closest('#m-home .m-app')) { hit = 'app'; tab = 'body'; }
      else if (target.closest('#contact')) { hit = 'contact'; tab = 'body'; }
      else if (target.closest('#m-home .m-hero, .hero')) { hit = 'hero'; tab = 'banner'; }
     } else {
      if (target.closest('#nk-page-custom-notice')) { hit = 'sub-notice'; tab = 'body'; }
      else if (target.closest('#nk-page-custom-cta, .btn-action, .ai-btn')) { hit = 'sub-buttons'; tab = 'body'; }
      else if (target.closest('.catalog-controls, .board-controls, .board-cat-tabs, #hashtag-area, #nk-order-summary, #nk-proposal-summary, .ai-qr')) { hit = 'sub-controls'; tab = 'body'; }
      else if (target.closest('#post-list, #board-list-wrapper, .proposal-box, .ai-feats')) { hit = 'sub-cards'; tab = 'body'; }
      else if (target.closest('#view-hero, #page-hero, .ai-hero')) { hit = 'sub-hero'; tab = 'banner'; }
     }
     if (hit) {
      activeBlock = hit;
      studioCollapsed = false;
      if (tab && typeof window.__nkSetEditorView === 'function') window.__nkSetEditorView(tab);
      const legacyDetailsIdx = { app: 0, events: 1, edu: 2, 'edu-preview': 2, contact: 3, notice: 4, quick: 5 };
      if (Object.prototype.hasOwnProperty.call(legacyDetailsIdx, hit)) {
       const detList = document.querySelectorAll('#main-sections-design details');
       if (detList[legacyDetailsIdx[hit]]) detList[legacyDetailsIdx[hit]].open = true;
      }
      if (typeof window.__nkSetPreviewOpen === 'function' && document.body.classList.contains('nk-preview-open')) {
       window.__nkSetPreviewOpen(false);
      }
      renderStudio();
      const blk = getBlocks(st).find(x => x.id === hit);
      if (blk) highlightPreview(blk.sel, blk.name);
      const studioEl = $('nk-block-studio');
      if (studioEl) studioEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      const ps = $('preview-status');
      if (ps) ps.textContent = `'${blk?.name || hit}' 블록 편집 영역을 선택했습니다.`;
      return;
     }
    }
   }
   if (typeof prevClick === 'function') prevClick(target);
  };

  window.addEventListener('nk-editor-state', e => {
   const ins = $('nk-block-inspector');
   const editingInside = ins && document.activeElement && ins.contains(document.activeElement);
   if (e?.detail?.reason === 'block-studio' && editingInside && document.activeElement.type !== 'checkbox') return;
   renderStudio();
  });
  renderStudio();
 }

 if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true });
 else mount();
})();

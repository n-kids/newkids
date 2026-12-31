/**
 * 뉴키즈 홍보 동영상 편집기 — 키보드 단축키 레지스트리 · IME 안전 매처 · J/K/L 셔틀 · 스마트 편집 헬퍼
 * 순수 Vanilla JS (UMD-lite: 브라우저 window.NKVideoShortcuts / Node CommonJS 공용)
 */
(function (root, factory) {
  'use strict';
  const stateApi =
    typeof module === 'object' && module.exports && typeof require === 'function'
      ? require('./video-editor-state.js')
      : root && root.NKVideoState;
  const api = factory(root, stateApi);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.NKVideoShortcuts = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root, stateApi) {
  'use strict';

  const MIN_SPAN = 0.1;
  const CUT_EPSILON = 0.02;
  const ZOOM_MIN_PX = 5;
  const ZOOM_MAX_PX = 240;
  const ZOOM_DEFAULT_PX = 60;

  /** 숫자키 1~5와 좌측 도구 탭 ID 매핑 */
  const TAB_SHORTCUT_MAP = Object.freeze({
    1: 'media',
    2: 'brand',
    3: 'subtitle',
    4: 'mask',
    5: 'audio',
  });

  /**
   * 단축키 도움말 모달(?) 및 툴팁용 카탈로그
   * 모든 라벨과 설명은 한국어 기준
   */
  const SHORTCUT_GROUPS = Object.freeze([
    Object.freeze({
      id: 'playback',
      title: '재생 · 이동',
      items: Object.freeze([
        Object.freeze({
          id: 'togglePlay',
          actions: Object.freeze(['togglePlay']),
          keys: Object.freeze(['Space']),
          label: '재생 / 일시정지',
          description: '현재 재생 헤드 위치에서 영상을 재생하거나 멈춥니다.',
        }),
        Object.freeze({
          id: 'shuttle',
          actions: Object.freeze(['shuttleReverse', 'shuttlePause', 'shuttleForward']),
          keys: Object.freeze(['J', 'K', 'L']),
          label: '셔틀 제어 (뒤로·감속 / 정지 / 앞으로·배속)',
          description: 'J 뒤로 이동·감속, K 정지, L 앞으로 재생 및 1x→2x 배속 전환',
        }),
        Object.freeze({
          id: 'stepFrame',
          actions: Object.freeze(['stepFramePrev', 'stepFrameNext']),
          keys: Object.freeze(['←', '→']),
          label: '1프레임 뒤 / 앞 이동',
          description: '프로젝트 FPS 기준으로 1프레임씩 미세 이동합니다.',
        }),
        Object.freeze({
          id: 'stepSec',
          actions: Object.freeze(['stepSecPrev', 'stepSecNext']),
          keys: Object.freeze(['Shift + ←', 'Shift + →']),
          label: '1초 뒤 / 앞 이동',
          description: '재생 헤드를 1초 단위로 빠르게 이동합니다.',
        }),
        Object.freeze({
          id: 'jumpEnds',
          actions: Object.freeze(['jumpStart', 'jumpEnd']),
          keys: Object.freeze(['Home', 'End']),
          label: '영상 처음 / 끝으로 이동',
          description: '타임라인 시작(0초) 또는 끝 지점으로 즉시 이동합니다.',
        }),
        Object.freeze({
          id: 'jumpCut',
          actions: Object.freeze(['jumpPrevCut', 'jumpNextCut']),
          keys: Object.freeze(['[', ']']),
          label: '이전 / 다음 클립 경계로 이동',
          description: '인트로·클립·아웃트로의 편집점(컷 경계)으로 이동합니다.',
        }),
      ]),
    }),
    Object.freeze({
      id: 'editing',
      title: '편집 · 트림',
      items: Object.freeze([
        Object.freeze({
          id: 'smartSplit',
          actions: Object.freeze(['smartSplit']),
          keys: Object.freeze(['S']),
          label: '선택 항목 개별 분할',
          description: '선택한 항목(클립·자막·가림·오디오) 개별 분할 (선택 없음 시 현재 클립 분할)',
        }),
        Object.freeze({
          id: 'mergeSelection',
          actions: Object.freeze(['mergeSelection']),
          keys: Object.freeze(['G']),
          label: '인접 항목 합치기',
          description: '분할된 인접 클립·자막·초상권 가림·오디오를 하나로 병합합니다.',
        }),
        Object.freeze({
          id: 'trimInOut',
          actions: Object.freeze(['trimIn', 'trimOut']),
          keys: Object.freeze(['I', 'O']),
          label: '선택 항목 시작(In) / 끝(Out) 맞추기',
          description: '현재 재생 헤드 위치에 맞춰 클립·자막·초상권·오디오의 시작 또는 끝을 조절합니다.',
        }),
        Object.freeze({
          id: 'copyPaste',
          actions: Object.freeze(['copySelection', 'pasteSelection']),
          keys: Object.freeze(['Ctrl + C', 'Ctrl + V']),
          label: '선택 항목 복사 / 현재 시점에 붙여넣기',
          description: '선택한 자막·초상권·오디오 트랙을 복사해 재생 헤드 위치에 붙여넣습니다.',
        }),
        Object.freeze({
          id: 'duplicateSelection',
          actions: Object.freeze(['duplicateSelection']),
          keys: Object.freeze(['Ctrl + D']),
          label: '선택 항목 복제',
          description: '선택한 자막·초상권·오디오 항목을 바로 복제합니다.',
        }),
        Object.freeze({
          id: 'deleteSelection',
          actions: Object.freeze(['deleteSelection']),
          keys: Object.freeze(['Delete', 'Backspace']),
          label: '선택 항목 삭제',
          description: '선택한 클립·자막·초상권·오디오 트랙을 삭제합니다.',
        }),
        Object.freeze({
          id: 'toggleMute',
          actions: Object.freeze(['toggleMute']),
          keys: Object.freeze(['M']),
          label: '선택 클립 · 오디오 음소거 토글',
          description: '선택한 영상 클립 또는 오디오 트랙의 음소거를 켜거나 끕니다.',
        }),
        Object.freeze({
          id: 'moveClip',
          actions: Object.freeze(['moveClipPrev', 'moveClipNext']),
          keys: Object.freeze(['Alt + ←', 'Alt + →']),
          label: '선택한 클립 순서 앞 / 뒤 이동',
          description: '타임라인에서 선택한 클립의 재생 순서를 좌우로 옮깁니다.',
        }),
        Object.freeze({
          id: 'selectAll',
          actions: Object.freeze(['selectAll']),
          keys: Object.freeze(['Ctrl + A']),
          label: '전체 다중 선택',
          description: '현재 트랙 또는 타임라인의 모든 항목을 다중 선택합니다. (Ctrl/Shift+클릭·빈 공간 드래그 박스 선택 지원)',
        }),
        Object.freeze({
          id: 'undoRedo',
          actions: Object.freeze(['undo', 'redo']),
          keys: Object.freeze(['Ctrl + Z', 'Ctrl + Shift + Z', 'Ctrl + Y']),
          label: '실행취소 / 다시실행',
          description: '최근 편집 작업을 되돌리거나 다시 적용합니다.',
        }),
      ]),
    }),
    Object.freeze({
      id: 'quick-add',
      title: '빠른 추가 · 도구 탭',
      items: Object.freeze([
        Object.freeze({
          id: 'addSubtitle',
          actions: Object.freeze(['addSubtitle']),
          keys: Object.freeze(['T']),
          label: '현재 시점에 자막 추가',
          description: '재생 헤드 위치에 새 자막을 추가합니다.',
        }),
        Object.freeze({
          id: 'addMask',
          actions: Object.freeze(['addMask']),
          keys: Object.freeze(['B']),
          label: '현재 클립에 초상권 모자이크 추가',
          description: '현재 재생 중인 클립에 초상권 보호 영역을 추가합니다.',
        }),
        Object.freeze({
          id: 'addMaskKeyframe',
          actions: Object.freeze(['addMaskKeyframe']),
          keys: Object.freeze(['F']),
          label: '초상권 영역 현재 시점 키프레임 기록',
          description: '선택한 초상권 가림 영역의 현재 위치·크기를 키프레임으로 기록합니다.',
        }),
        Object.freeze({
          id: 'switchTab',
          actions: Object.freeze(['switchTab']),
          keys: Object.freeze(['1', '2', '3', '4', '5']),
          label: '좌측 도구 탭 전환',
          description: '1:미디어, 2:브랜드, 3:자막, 4:초상권, 5:BGM',
        }),
      ]),
    }),
    Object.freeze({
      id: 'view-system',
      title: '타임라인 · 저장 · 창',
      items: Object.freeze([
        Object.freeze({
          id: 'zoom',
          actions: Object.freeze(['zoomIn', 'zoomOut']),
          keys: Object.freeze(['+', '-']),
          label: '타임라인 확대 / 축소',
          description: '+ (=) 키로 확대, - 키로 타임라인을 축소합니다.',
        }),
        Object.freeze({
          id: 'zoomFit',
          actions: Object.freeze(['zoomFit']),
          keys: Object.freeze(['0']),
          label: '타임라인 전체 맞춤 줌',
          description: '전체 영상 길이가 한눈에 들어오도록 타임라인 배율을 맞춥니다.',
        }),
        Object.freeze({
          id: 'saveNow',
          actions: Object.freeze(['saveNow']),
          keys: Object.freeze(['Ctrl + S']),
          label: '즉시 임시저장',
          description: '입력 중에도 브라우저 저장 창 대신 편집 프로젝트를 즉시 저장합니다.',
        }),
        Object.freeze({
          id: 'openThumbnail',
          actions: Object.freeze(['openThumbnail']),
          keys: Object.freeze(['Shift + T']),
          label: '썸네일 스튜디오 열기',
          description: '유튜브·홈페이지용 썸네일 제작 창을 엽니다.',
        }),
        Object.freeze({
          id: 'openExport',
          actions: Object.freeze(['openExport']),
          keys: Object.freeze(['Ctrl + E']),
          label: 'MP4 내보내기 창 열기',
          description: '완성 영상 인코딩 및 MP4 저장 창을 엽니다.',
        }),
        Object.freeze({
          id: 'toggleHelp',
          actions: Object.freeze(['toggleHelp']),
          keys: Object.freeze(['?']),
          label: '단축키 안내 열기 / 닫기',
          description: '이 단축키 안내 창을 열거나 닫습니다.',
        }),
        Object.freeze({
          id: 'escape',
          actions: Object.freeze(['escape']),
          keys: Object.freeze(['Esc']),
          label: '열린 창 · 선택 닫기',
          description: '열린 모달이나 팝오버를 닫고, 선택 상태를 해제합니다.',
        }),
      ]),
    }),
  ]);

  /** 개별 액션별 기본 표시 키(툴팁용) */
  const ACTION_KEY_HINTS = Object.freeze({
    togglePlay: 'Space',
    shuttleReverse: 'J',
    shuttlePause: 'K',
    shuttleForward: 'L',
    stepFramePrev: '←',
    stepFrameNext: '→',
    stepSecPrev: 'Shift + ←',
    stepSecNext: 'Shift + →',
    jumpStart: 'Home',
    jumpEnd: 'End',
    jumpPrevCut: '[',
    jumpNextCut: ']',
    smartSplit: 'S',
    mergeSelection: 'G',
    trimIn: 'I',
    trimOut: 'O',
    copySelection: 'Ctrl + C',
    pasteSelection: 'Ctrl + V',
    duplicateSelection: 'Ctrl + D',
    deleteSelection: 'Delete',
    selectAll: 'Ctrl + A',
    toggleMute: 'M',
    moveClipPrev: 'Alt + ←',
    moveClipNext: 'Alt + →',
    undo: 'Ctrl + Z',
    redo: 'Ctrl + Shift + Z',
    addSubtitle: 'T',
    addMask: 'B',
    addMaskKeyframe: 'F',
    switchTab: '1~5',
    zoomIn: '+',
    zoomOut: '-',
    zoomFit: '0',
    saveNow: 'Ctrl + S',
    openThumbnail: 'Shift + T',
    openExport: 'Ctrl + E',
    toggleHelp: '?',
    escape: 'Esc',
  });

  // ---------------------------------------------------------------------------
  // 내부 유틸리티
  // ---------------------------------------------------------------------------
  function round3(value) {
    if (!Number.isFinite(value)) return 0;
    return Math.round(value * 1000) / 1000;
  }

  function round6(value) {
    if (!Number.isFinite(value)) return 0;
    return Math.round(value * 1e6) / 1e6;
  }

  function clamp(value, min, max) {
    if (!Number.isFinite(value)) return min;
    return Math.min(max, Math.max(min, value));
  }

  function deepClone(value) {
    if (value === null || typeof value !== 'object') return value;
    if (typeof structuredClone === 'function') {
      try {
        return structuredClone(value);
      } catch (_) {
        // 직렬화 불가능한 필드가 섞여 있으면 JSON 폴백 사용
      }
    }
    return JSON.parse(JSON.stringify(value));
  }

  let fallbackIdSeq = 0;

  function defaultMakeId(prefix) {
    fallbackIdSeq += 1;
    const rand = Math.random().toString(36).slice(2, 6);
    const ts = Date.now().toString(36);
    return `${prefix}_${ts}_${fallbackIdSeq.toString(36)}${rand}`;
  }

  function getStateApi() {
    if (stateApi && typeof stateApi.computeTimeline === 'function') {
      return stateApi;
    }
    if (root && root.NKVideoState && typeof root.NKVideoState.computeTimeline === 'function') {
      return root.NKVideoState;
    }
    throw new Error('[NKVideoShortcuts] NKVideoState를 찾을 수 없습니다.');
  }

  function getComputeTimeline() {
    return getStateApi().computeTimeline;
  }

  function getClipSpan(clip, seg) {
    if (Number.isFinite(clip.trimStart) && Number.isFinite(clip.trimEnd)) {
      return Math.max(0, clip.trimEnd - clip.trimStart);
    }
    if (Number.isFinite(clip.duration)) {
      return Math.max(0, clip.duration);
    }
    if (seg && Number.isFinite(seg.duration)) {
      const speed = Number.isFinite(clip.speed) && clip.speed > 0 ? clamp(clip.speed, 0.5, 2.0) : 1.0;
      return Math.max(0, seg.duration * speed);
    }
    return 0;
  }

  function findActiveSegmentAt(tl, time) {
    const segs = (tl && Array.isArray(tl.segments)) ? tl.segments : [];
    for (let i = 0; i < segs.length; i += 1) {
      const s = segs[i];
      const isLast = i === segs.length - 1;
      if (time >= s.start - 1e-6 && (isLast ? time <= s.end + 1e-6 : time < s.end)) {
        return s;
      }
    }
    return null;
  }

  // ---------------------------------------------------------------------------
  // 표시 키 포맷 & 요소 입력 판별 헬퍼
  // ---------------------------------------------------------------------------

  /**
   * 플랫폼(Mac/Win)에 맞게 단축키 표기 변환
   * @param {string} keyLabel
   * @param {boolean} [isMac]
   * @returns {string}
   */
  function formatKeyLabel(keyLabel, isMac) {
    const raw = String(keyLabel || '');
    if (!isMac) return raw;
    return raw.replace(/\bCtrl\b/g, '⌘').replace(/\bAlt\b/g, '⌥');
  }

  /**
   * 액션 이름으로 기본 단축키 힌트 문자열 조회 (툴팁용)
   * @param {string} action
   * @param {boolean} [isMac]
   * @returns {string}
   */
  function getShortcutHint(action, isMac) {
    const raw = ACTION_KEY_HINTS[action] || '';
    return formatKeyLabel(raw, isMac);
  }

  /**
   * 포커스된 요소가 텍스트/폼 입력 중인지 판별
   * @param {Element | null | undefined} el
   * @returns {boolean}
   */
  function isEditableElement(el) {
    if (!el) return false;
    const tag = String(el.tagName || '').toUpperCase();
    if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (tag === 'INPUT') {
      const type = String(el.type || 'text').toLowerCase();
      return type !== 'button' && type !== 'submit' && type !== 'reset' && type !== 'file';
    }
    return Boolean(el.isContentEditable);
  }

  // ---------------------------------------------------------------------------
  // IME 안전 키보드 단축키 매처 (e.code 우선, 합성 테스트용 e.key 폴백)
  // ---------------------------------------------------------------------------
  function resolveEventCode(event) {
    if (event && typeof event.code === 'string' && event.code.trim()) {
      return event.code.trim();
    }
    const key = event && typeof event.key === 'string' ? event.key : '';
    if (!key) return '';
    if (key === ' ') return 'Space';
    if (key === 'Escape' || key === 'Esc') return 'Escape';
    if (key === 'ArrowLeft' || key === 'Left') return 'ArrowLeft';
    if (key === 'ArrowRight' || key === 'Right') return 'ArrowRight';
    if (key === 'Home') return 'Home';
    if (key === 'End') return 'End';
    if (key === 'Delete' || key === 'Del') return 'Delete';
    if (key === 'Backspace') return 'Backspace';
    if (key === '[') return 'BracketLeft';
    if (key === ']') return 'BracketRight';
    if (key === '=' || key === '+') return 'Equal';
    if (key === '-' || key === '_') return 'Minus';
    if (key === '?' || key === '/') return 'Slash';
    if (/^[0-9]$/.test(key)) return `Digit${key}`;
    if (/^[a-zA-Z]$/.test(key)) return `Key${key.toUpperCase()}`;
    return '';
  }

  /**
   * 키보드 이벤트를 편집기 단축키 액션으로 매칭 (한글 IME 활성 상태에서도 e.code로 동일 동작)
   * @param {KeyboardEvent | object} event
   * @param {{ isTyping?: boolean, anyModalOpen?: boolean, helpModalOpen?: boolean }} [context]
   * @returns {{ action: string, payload: object | null, preventDefault: boolean } | null}
   */
  function matchShortcut(event, context) {
    if (!event || typeof event !== 'object') return null;

    const ctx = context && typeof context === 'object' ? context : {};
    const isTyping = Boolean(ctx.isTyping);
    const anyModalOpen = Boolean(ctx.anyModalOpen);
    const helpModalOpen = Boolean(ctx.helpModalOpen);

    const hasCode = typeof event.code === 'string' && event.code.trim().length > 0;
    const code = resolveEventCode(event);
    const key = typeof event.key === 'string' ? event.key : '';

    const mod = Boolean(event.ctrlKey || event.metaKey);
    const shift = Boolean(event.shiftKey);
    const alt = Boolean(event.altKey);

    // 1. Escape: 모달·도움말이 열려 있거나 입력 중이 아닐 때 항상 허용
    if (code === 'Escape' && !mod && !alt) {
      if (anyModalOpen || helpModalOpen || !isTyping) {
        return { action: 'escape', payload: null, preventDefault: false };
      }
      return null;
    }

    // 2. Ctrl+S / Cmd+S: 텍스트 입력 중에도 임시저장 허용 (브라우저 페이지 저장 대화상자 방지)
    if (code === 'KeyS' && mod && !alt && !shift) {
      if (!anyModalOpen && !helpModalOpen) {
        return { action: 'saveNow', payload: null, preventDefault: true };
      }
      return null;
    }

    // 3. ? (Shift + / 또는 가상·비미국 키보드의 key === '?'): 입력 중이 아니고 다른 모달이 없을 때(또는 도움말 창 닫기 토글) 허용
    const isHelpKey = ((code === 'Slash' && shift) || key === '?') && !mod && !alt;
    if (isHelpKey) {
      if (!isTyping && (!anyModalOpen || helpModalOpen)) {
        return { action: 'toggleHelp', payload: null, preventDefault: true };
      }
      return null;
    }

    // 4. 입력 중이거나 모달이 열려 있으면 나머지 모든 단축키 차단
    if (isTyping || anyModalOpen || helpModalOpen) {
      return null;
    }

    // 5. Ctrl / Cmd 조합 단축키
    if (mod && !alt) {
      if (code === 'KeyZ') {
        return { action: shift ? 'redo' : 'undo', payload: null, preventDefault: true };
      }
      if (code === 'KeyY' && !shift) {
        return { action: 'redo', payload: null, preventDefault: true };
      }
      if (code === 'KeyC' && !shift) {
        return { action: 'copySelection', payload: null, preventDefault: true };
      }
      if (code === 'KeyV' && !shift) {
        return { action: 'pasteSelection', payload: null, preventDefault: true };
      }
      if (code === 'KeyD' && !shift) {
        return { action: 'duplicateSelection', payload: null, preventDefault: true };
      }
      if (code === 'KeyE' && !shift) {
        return { action: 'openExport', payload: null, preventDefault: true };
      }
      if (code === 'KeyA' && !shift) {
        return { action: 'selectAll', payload: null, preventDefault: true };
      }
      return null;
    }

    // 6. Alt 조합 단축키 (클립 순서 이동)
    if (alt && !mod && !shift) {
      if (code === 'ArrowLeft') {
        return { action: 'moveClipPrev', payload: { direction: -1 }, preventDefault: true };
      }
      if (code === 'ArrowRight') {
        return { action: 'moveClipNext', payload: { direction: 1 }, preventDefault: true };
      }
      return null;
    }

    // 7. Shift 조합 단축키 (1초 이동, 썸네일 스튜디오, + 줌인)
    if (shift && !mod && !alt) {
      if (code === 'ArrowLeft') {
        return { action: 'stepSecPrev', payload: { seconds: -1 }, preventDefault: true };
      }
      if (code === 'ArrowRight') {
        return { action: 'stepSecNext', payload: { seconds: 1 }, preventDefault: true };
      }
      if (code === 'KeyT') {
        return { action: 'openThumbnail', payload: null, preventDefault: true };
      }
      if (code === 'Equal' || code === 'NumpadAdd') {
        return { action: 'zoomIn', payload: null, preventDefault: true };
      }
      return null;
    }

    // 8. 단일 키 단축키 (수정자 없음)
    if (!mod && !alt && !shift) {
      switch (code) {
        case 'Space':
          return { action: 'togglePlay', payload: null, preventDefault: true };
        case 'KeyJ':
          return { action: 'shuttleReverse', payload: null, preventDefault: true };
        case 'KeyK':
          return { action: 'shuttlePause', payload: null, preventDefault: true };
        case 'KeyL':
          return { action: 'shuttleForward', payload: null, preventDefault: true };
        case 'ArrowLeft':
          return { action: 'stepFramePrev', payload: { frames: -1 }, preventDefault: true };
        case 'ArrowRight':
          return { action: 'stepFrameNext', payload: { frames: 1 }, preventDefault: true };
        case 'Home':
          return { action: 'jumpStart', payload: null, preventDefault: true };
        case 'End':
          return { action: 'jumpEnd', payload: null, preventDefault: true };
        case 'BracketLeft':
          return { action: 'jumpPrevCut', payload: null, preventDefault: true };
        case 'BracketRight':
          return { action: 'jumpNextCut', payload: null, preventDefault: true };
        case 'KeyS':
          return { action: 'smartSplit', payload: null, preventDefault: true };
        case 'KeyG':
          return { action: 'mergeSelection', payload: null, preventDefault: true };
        case 'KeyI':
          return { action: 'trimIn', payload: { edge: 'in' }, preventDefault: true };
        case 'KeyO':
          return { action: 'trimOut', payload: { edge: 'out' }, preventDefault: true };
        case 'Delete':
        case 'Backspace':
          return { action: 'deleteSelection', payload: null, preventDefault: true };
        case 'KeyM':
          return { action: 'toggleMute', payload: null, preventDefault: true };
        case 'KeyT':
          return { action: 'addSubtitle', payload: null, preventDefault: true };
        case 'KeyB':
          return { action: 'addMask', payload: null, preventDefault: true };
        case 'KeyF':
          return { action: 'addMaskKeyframe', payload: null, preventDefault: true };
        case 'Equal':
        case 'NumpadAdd':
          return { action: 'zoomIn', payload: null, preventDefault: true };
        case 'Minus':
        case 'NumpadSubtract':
          return { action: 'zoomOut', payload: null, preventDefault: true };
        case 'Digit0':
        case 'Numpad0':
          return { action: 'zoomFit', payload: null, preventDefault: true };
        case 'Digit1':
        case 'Digit2':
        case 'Digit3':
        case 'Digit4':
        case 'Digit5': {
          const idx = Number(code.slice(5));
          return {
            action: 'switchTab',
            payload: { index: idx, tab: TAB_SHORTCUT_MAP[idx] },
            preventDefault: true,
          };
        }
        default:
          // 합성 테스트에서 key: '+'만 넘긴 경우 지원
          if (!hasCode && key === '+') {
            return { action: 'zoomIn', payload: null, preventDefault: true };
          }
          return null;
      }
    }

    return null;
  }

  // ---------------------------------------------------------------------------
  // J / K / L 셔틀 컨트롤러
  // ---------------------------------------------------------------------------

  /**
   * J/K/L 셔틀 상태 머신 생성
   * - L(forward): 정지/역방향 -> 1x, 1x -> 2x
   * - J(reverse): 2x -> 1x 감속, 1x/정지 -> -1x 역방향, -1x -> -2x 빠른 역방향
   * - K(pause): 즉시 정지 (0x)
   * @param {{ speeds?: number[] }} [options]
   */
  function createShuttleController(options) {
    const opts = options && typeof options === 'object' ? options : {};
    const speeds = Array.isArray(opts.speeds) && opts.speeds.length > 0
      ? opts.speeds.filter((n) => Number.isFinite(n) && n > 0).sort((a, b) => a - b)
      : [1, 2];
    const minSpeed = speeds[0] || 1;
    const maxSpeed = speeds[speeds.length - 1] || 2;

    let rate = 0;

    function buildLabel(r) {
      if (r === 0) return '정지';
      if (r > 0) return `${r}x 앞으로 재생`;
      return `${Math.abs(r)}x 뒤로 이동`;
    }

    function snapshot() {
      return {
        rate,
        isPlaying: rate !== 0,
        direction: rate > 0 ? 1 : rate < 0 ? -1 : 0,
        speed: Math.abs(rate),
        label: buildLabel(rate),
      };
    }

    function forward() {
      if (rate <= 0) {
        rate = minSpeed;
      } else {
        const idx = speeds.findIndex((s) => s > rate);
        rate = idx >= 0 ? speeds[idx] : maxSpeed;
      }
      return snapshot();
    }

    function reverse() {
      if (rate > minSpeed) {
        // 고속 정방향 재생 중 J를 누르면 한 단계 감속 (예: 2x -> 1x)
        const lower = speeds.filter((s) => s < rate);
        rate = lower.length > 0 ? lower[lower.length - 1] : minSpeed;
      } else if (rate >= 0) {
        // 정지 또는 1x 재생 중 J를 누르면 -1x 역방향 셔틀 시작
        rate = -minSpeed;
      } else {
        // 이미 역방향이면 한 단계 더 빠르게 (-1x -> -2x)
        const absRate = Math.abs(rate);
        const idx = speeds.findIndex((s) => s > absRate);
        rate = -(idx >= 0 ? speeds[idx] : maxSpeed);
      }
      return snapshot();
    }

    function pause() {
      rate = 0;
      return snapshot();
    }

    function reset() {
      rate = 0;
      return snapshot();
    }

    /** 외부 재생/일시정지 버튼이나 Space와 셔틀 상태 동기화 */
    function syncExternalPlayState(playing) {
      if (!playing) {
        rate = 0;
      } else if (rate === 0) {
        rate = minSpeed;
      }
      return snapshot();
    }

    /**
     * 애니메이션 프레임(dt 초)당 다음 재생 헤드 시간 계산
     * @param {number} dtSec
     * @param {number} currentTime
     * @param {number} totalDuration
     * @returns {{ time: number, stopped: boolean, rate: number }}
     */
    function step(dtSec, currentTime, totalDuration) {
      const safeDur = Math.max(0, Number.isFinite(totalDuration) ? totalDuration : 0);
      const cur = clamp(Number.isFinite(currentTime) ? currentTime : 0, 0, safeDur);
      if (rate === 0) {
        return { time: cur, stopped: true, rate: 0 };
      }
      const dt = Math.max(0, Number.isFinite(dtSec) ? dtSec : 0);
      const nextTime = cur + dt * rate;
      if (rate > 0 && nextTime >= safeDur) {
        rate = 0;
        return { time: safeDur, stopped: true, rate: 0 };
      }
      if (rate < 0 && nextTime <= 0) {
        rate = 0;
        return { time: 0, stopped: true, rate: 0 };
      }
      return { time: nextTime, stopped: false, rate };
    }

    return {
      forward,
      reverse,
      pause,
      reset,
      syncExternalPlayState,
      step,
      getState: snapshot,
    };
  }

  // ---------------------------------------------------------------------------
  // 순수 컨텍스트 인식 편집 헬퍼
  // ---------------------------------------------------------------------------

  /**
   * 4개 트랙 개별 분할 대상 결정 (S)
   * - 선택 항목이 있으면 반드시 해당 트랙(clip | subtitle | mask | audio)만 대상으로 범위 판정
   *   (범위 밖일 때도 다른 트랙 클립을 실수로 자르지 않도록 inRange: false 반환)
   * - 선택이 없을 때만 현재 재생 헤드 위치의 활성 클립 반환
   * @param {object} project
   * @param {{ type: string | null, id: string | null } | null} selection
   * @param {number} currentTime
   * @returns {{ kind: 'clip' | 'subtitle' | 'mask' | 'audio', id: string, inRange: boolean } | null}
   */
  function resolveSplitTarget(project, selection, currentTime) {
    if (!project || typeof project !== 'object' || !Number.isFinite(currentTime)) {
      return null;
    }

    const t = round6(currentTime);
    const computeTimeline = getComputeTimeline();

    if (selection && selection.type && selection.id) {
      const selType = selection.type;
      const selId = selection.id;

      if (selType === 'clip') {
        const tl = computeTimeline(project);
        const seg = tl.segments.find((s) => s.kind === 'clip' && s.clipId === selId);
        const inRange = Boolean(
          seg && t > round6(seg.start + MIN_SPAN) && t < round6(seg.end - MIN_SPAN)
        );
        return { kind: 'clip', id: selId, inRange };
      }

      if (selType === 'subtitle') {
        const sub = (Array.isArray(project.subtitles) ? project.subtitles : []).find(
          (s) => s && s.id === selId
        );
        const inRange = Boolean(
          sub &&
            Number.isFinite(sub.start) &&
            Number.isFinite(sub.end) &&
            t > round6(sub.start + MIN_SPAN) &&
            t < round6(sub.end - MIN_SPAN)
        );
        return { kind: 'subtitle', id: selId, inRange };
      }

      if (selType === 'mask') {
        const mask = (Array.isArray(project.masks) ? project.masks : []).find(
          (m) => m && m.id === selId
        );
        if (!mask) return { kind: 'mask', id: selId, inRange: false };
        const clip = (Array.isArray(project.clips) ? project.clips : []).find(
          (c) => c && c.id === mask.clipId
        );
        const tl = computeTimeline(project);
        const seg = tl.segments.find((s) => s.kind === 'clip' && s.clipId === mask.clipId);
        if (!clip || !seg) return { kind: 'mask', id: selId, inRange: false };

        const speed = Number.isFinite(clip.speed) && clip.speed > 0 ? clamp(clip.speed, 0.5, 2.0) : 1.0;
        const trimStart = Number.isFinite(clip.trimStart) ? clip.trimStart : 0;
        const trimEnd = Number.isFinite(clip.trimEnd)
          ? clip.trimEnd
          : round3(trimStart + getClipSpan(clip, seg));
        const localStart = Number.isFinite(mask.localStart) ? mask.localStart : trimStart;
        const localEnd = Number.isFinite(mask.localEnd) ? mask.localEnd : trimEnd;
        const localTime = round6(trimStart + (currentTime - seg.start) * speed);

        const inClip = t >= round6(seg.start) && t <= round6(seg.end);
        const inRange = Boolean(
          inClip &&
            localTime > round6(localStart + MIN_SPAN) &&
            localTime < round6(localEnd - MIN_SPAN)
        );
        return { kind: 'mask', id: selId, inRange };
      }

      if (selType === 'audio') {
        const track = (Array.isArray(project.audioTracks) ? project.audioTracks : []).find(
          (tr) => tr && tr.id === selId
        );
        if (!track) return { kind: 'audio', id: selId, inRange: false };
        const tl = computeTimeline(project);
        const start = Number.isFinite(track.start) ? track.start : 0;
        const dur = Number.isFinite(track.duration) && track.duration > 0 ? track.duration : 0;
        const end = track.loop ? Math.max(tl.totalDuration, start + dur) : start + dur;
        const inRange = Boolean(t > round6(start + MIN_SPAN) && t < round6(end - MIN_SPAN));
        return { kind: 'audio', id: selId, inRange };
      }

      return null;
    }

    const tl = computeTimeline(project);
    for (let i = 0; i < tl.segments.length; i += 1) {
      const seg = tl.segments[i];
      if (
        seg.kind === 'clip' &&
        t > round6(seg.start + MIN_SPAN) &&
        t < round6(seg.end - MIN_SPAN)
      ) {
        return { kind: 'clip', id: seg.clipId, inRange: true };
      }
    }

    return null;
  }

  /**
   * 선택된 자막을 지정 시점에서 앞/뒤 두 개로 분할
   * @param {object} project
   * @param {string} subtitleId
   * @param {number} splitTime
   * @param {(prefix: string) => string} [makeIdFn]
   * @returns {{ project: object, changed: boolean, leftId: string | null, rightId: string | null, message: string }}
   */
  function splitSubtitle(project, subtitleId, splitTime, makeIdFn) {
    const next = deepClone(project || {});
    if (!Array.isArray(next.subtitles)) next.subtitles = [];

    const idx = next.subtitles.findIndex((s) => s && s.id === subtitleId);
    if (idx === -1 || !Number.isFinite(splitTime)) {
      return {
        project: next,
        changed: false,
        leftId: null,
        rightId: null,
        message: '분할할 자막을 찾을 수 없습니다.',
      };
    }

    const orig = next.subtitles[idx];
    const t = round6(splitTime);
    if (
      !Number.isFinite(orig.start) ||
      !Number.isFinite(orig.end) ||
      t <= round6(orig.start + MIN_SPAN) ||
      t >= round6(orig.end - MIN_SPAN)
    ) {
      return {
        project: next,
        changed: false,
        leftId: null,
        rightId: null,
        message: '자막의 시작/끝에서 0.1초 이상 떨어진 지점에서 분할할 수 있습니다.',
      };
    }

    const makeId = typeof makeIdFn === 'function' ? makeIdFn : defaultMakeId;
    const cutAt = round3(splitTime);
    const rightId = makeId('sub');

    const leftSub = Object.assign(deepClone(orig), { end: cutAt });
    const rightSub = Object.assign(deepClone(orig), { id: rightId, start: cutAt });

    next.subtitles.splice(idx, 1, leftSub, rightSub);
    return {
      project: next,
      changed: true,
      leftId: leftSub.id,
      rightId,
      message: '현재 위치에서 자막을 분할했습니다.',
    };
  }

  /**
   * 초상권 가림 영역(마스크)을 현재 재생 헤드 위치에서 좌/우 2개로 개별 분할 (클립은 유지)
   * @param {object} project
   * @param {string} maskId
   * @param {number} timelineTimeSec
   * @param {(prefix: string) => string} [makeIdFn]
   * @returns {{ project: object, changed: boolean, leftId: string | null, rightId: string | null, message: string }}
   */
  function splitMask(project, maskId, timelineTimeSec, makeIdFn) {
    const next = deepClone(project || {});
    if (!Array.isArray(next.masks)) next.masks = [];

    const idx = next.masks.findIndex((m) => m && m.id === maskId);
    if (idx === -1 || !Number.isFinite(timelineTimeSec)) {
      return {
        project: next,
        changed: false,
        leftId: null,
        rightId: null,
        message: '분할할 초상권 가림 영역을 찾을 수 없습니다.',
      };
    }

    const orig = next.masks[idx];
    const clip = (Array.isArray(next.clips) ? next.clips : []).find(
      (c) => c && c.id === orig.clipId
    );
    const sApi = getStateApi();
    const tl = sApi.computeTimeline(next);
    const seg = tl.segments.find((s) => s.kind === 'clip' && s.clipId === orig.clipId);
    if (!clip || !seg) {
      return {
        project: next,
        changed: false,
        leftId: null,
        rightId: null,
        message: '초상권 가림 영역이 연결된 클립을 찾을 수 없습니다.',
      };
    }

    const speed = Number.isFinite(clip.speed) && clip.speed > 0 ? clamp(clip.speed, 0.5, 2.0) : 1.0;
    const trimStart = Number.isFinite(clip.trimStart) ? clip.trimStart : 0;
    const trimEnd = Number.isFinite(clip.trimEnd)
      ? clip.trimEnd
      : round3(trimStart + getClipSpan(clip, seg));
    const localStart = Number.isFinite(orig.localStart) ? orig.localStart : trimStart;
    const localEnd = Number.isFinite(orig.localEnd) ? orig.localEnd : trimEnd;

    const t = round6(timelineTimeSec);
    const rawLocalTime = trimStart + (timelineTimeSec - seg.start) * speed;
    const localTimeCheck = round6(rawLocalTime);

    if (
      t < round6(seg.start) ||
      t > round6(seg.end) ||
      localTimeCheck <= round6(localStart + MIN_SPAN) ||
      localTimeCheck >= round6(localEnd - MIN_SPAN)
    ) {
      return {
        project: next,
        changed: false,
        leftId: null,
        rightId: null,
        message: '초상권 가림 영역의 시작/끝에서 0.1초 이상 떨어진 지점에서 분할할 수 있습니다.',
      };
    }

    const splitLocalTime = round3(rawLocalTime);
    const boundaryRect =
      typeof sApi.evaluateMaskAt === 'function' ? sApi.evaluateMaskAt(orig, splitLocalTime) : null;

    const sortedKfs = Array.isArray(orig.keyframes)
      ? orig.keyframes
          .filter((kf) => kf && Number.isFinite(kf.t))
          .slice()
          .sort((a, b) => a.t - b.t)
      : [];

    const exactKf = sortedKfs.find((kf) => Math.abs(kf.t - splitLocalTime) <= 1e-4);
    const boundaryKf = exactKf
      ? deepClone(exactKf)
      : boundaryRect
        ? {
            t: splitLocalTime,
            x: round3(boundaryRect.x),
            y: round3(boundaryRect.y),
            w: round3(boundaryRect.w),
            h: round3(boundaryRect.h),
          }
        : null;

    const leftKfs = sortedKfs
      .filter((kf) => kf.t < splitLocalTime - 1e-4)
      .map(deepClone);
    if (boundaryKf) leftKfs.push(deepClone(boundaryKf));

    const rightKfs = [];
    if (boundaryKf) rightKfs.push(deepClone(boundaryKf));
    sortedKfs
      .filter((kf) => kf.t > splitLocalTime + 1e-4)
      .forEach((kf) => rightKfs.push(deepClone(kf)));

    const makeId = typeof makeIdFn === 'function' ? makeIdFn : defaultMakeId;
    const rightId = makeId('msk');

    const leftMask = Object.assign(deepClone(orig), {
      localStart,
      localEnd: splitLocalTime,
      keyframes: leftKfs,
    });
    const rightMask = Object.assign(deepClone(orig), {
      id: rightId,
      localStart: splitLocalTime,
      localEnd,
      keyframes: rightKfs,
    });

    next.masks.splice(idx, 1, leftMask, rightMask);
    return {
      project: next,
      changed: true,
      leftId: leftMask.id,
      rightId,
      message: '현재 위치에서 초상권 가림 영역을 분할했습니다.',
    };
  }

  /**
   * 오디오 트랙을 현재 재생 헤드 위치에서 좌/우 2개로 개별 분할
   * - 반복(loop) 트랙도 실제 표시 끝 기준으로 분할 후 양쪽 loop=false 전환 및 우측 sourceOffset 기록
   * @param {object} project
   * @param {string} trackId
   * @param {number} timelineTimeSec
   * @param {(prefix: string) => string} [makeIdFn]
   * @returns {{ project: object, changed: boolean, leftId: string | null, rightId: string | null, message: string }}
   */
  function splitAudioTrack(project, trackId, timelineTimeSec, makeIdFn) {
    const next = deepClone(project || {});
    if (!Array.isArray(next.audioTracks)) next.audioTracks = [];

    const idx = next.audioTracks.findIndex((tr) => tr && tr.id === trackId);
    if (idx === -1 || !Number.isFinite(timelineTimeSec)) {
      return {
        project: next,
        changed: false,
        leftId: null,
        rightId: null,
        message: '분할할 오디오 트랙을 찾을 수 없습니다.',
      };
    }

    const orig = next.audioTracks[idx];
    const tl = getComputeTimeline()(next);
    const start = Number.isFinite(orig.start) ? orig.start : 0;
    const dur = Number.isFinite(orig.duration) && orig.duration > 0 ? orig.duration : 0;
    const end = orig.loop ? Math.max(tl.totalDuration, start + dur) : start + dur;

    const t = round6(timelineTimeSec);
    if (t <= round6(start + MIN_SPAN) || t >= round6(end - MIN_SPAN)) {
      return {
        project: next,
        changed: false,
        leftId: null,
        rightId: null,
        message: '오디오 트랙의 시작/끝에서 0.1초 이상 떨어진 지점에서 분할할 수 있습니다.',
      };
    }

    const makeId = typeof makeIdFn === 'function' ? makeIdFn : defaultMakeId;
    const splitTime = round3(timelineTimeSec);
    const baseOffset =
      Number.isFinite(orig.sourceOffset) && orig.sourceOffset >= 0 ? orig.sourceOffset : 0;
    const rightId = makeId('aud');

    const leftTrack = Object.assign(deepClone(orig), {
      loop: false,
      duration: round3(splitTime - start),
      fadeOut: 0,
    });
    const rightTrack = Object.assign(deepClone(orig), {
      id: rightId,
      loop: false,
      start: splitTime,
      duration: round3(end - splitTime),
      sourceOffset: round3(baseOffset + (splitTime - start)),
      fadeIn: 0,
    });

    next.audioTracks.splice(idx, 1, leftTrack, rightTrack);
    return {
      project: next,
      changed: true,
      leftId: leftTrack.id,
      rightId,
      message: '현재 위치에서 오디오 트랙을 분할했습니다.',
    };
  }

  /**
   * 4개 트랙(클립·자막·초상권 가림·오디오) 개별 분할 통합 진입점
   * @param {object} project
   * @param {'clip' | 'subtitle' | 'mask' | 'audio'} type
   * @param {string} id
   * @param {number} timelineTimeSec
   * @param {(prefix: string) => string} [makeIdFn]
   * @returns {{ project: object, changed: boolean, kind: string | null, leftId: string | null, rightId: string | null, message: string }}
   */
  function splitItem(project, type, id, timelineTimeSec, makeIdFn) {
    if (!project || !type || !id || !Number.isFinite(timelineTimeSec)) {
      return {
        project: deepClone(project || {}),
        changed: false,
        kind: type || null,
        leftId: null,
        rightId: null,
        message: '분할할 항목을 먼저 선택해 주세요.',
      };
    }

    if (type === 'clip') {
      const sApi = getStateApi();
      const origClips = Array.isArray(project.clips) ? project.clips : [];
      const origIdx = origClips.findIndex((c) => c && c.id === id);
      if (origIdx === -1 || typeof sApi.splitClip !== 'function') {
        return {
          project: deepClone(project),
          changed: false,
          kind: 'clip',
          leftId: null,
          rightId: null,
          message: '분할할 클립을 찾을 수 없습니다.',
        };
      }
      const after = sApi.splitClip(project, id, timelineTimeSec);
      const afterClips = Array.isArray(after.clips) ? after.clips : [];
      if (afterClips.length === origClips.length + 1 && afterClips[origIdx + 1]) {
        return {
          project: after,
          changed: true,
          kind: 'clip',
          leftId: afterClips[origIdx].id,
          rightId: afterClips[origIdx + 1].id,
          message: '현재 위치에서 클립을 분할했습니다.',
        };
      }
      return {
        project: after,
        changed: false,
        kind: 'clip',
        leftId: null,
        rightId: null,
        message: '클립의 시작/끝에서 0.1초 이상 떨어진 지점에서 분할할 수 있습니다.',
      };
    }

    if (type === 'subtitle') {
      const res = splitSubtitle(project, id, timelineTimeSec, makeIdFn);
      return Object.assign({ kind: 'subtitle' }, res);
    }

    if (type === 'mask') {
      const res = splitMask(project, id, timelineTimeSec, makeIdFn);
      return Object.assign({ kind: 'mask' }, res);
    }

    if (type === 'audio') {
      const res = splitAudioTrack(project, id, timelineTimeSec, makeIdFn);
      return Object.assign({ kind: 'audio' }, res);
    }

    return {
      project: deepClone(project),
      changed: false,
      kind: null,
      leftId: null,
      rightId: null,
      message: '지원하지 않는 분할 항목 유형입니다.',
    };
  }

  // ---------------------------------------------------------------------------
  // 4개 트랙 인접 항목 합치기(병합) 헬퍼
  // ---------------------------------------------------------------------------
  function mergeKeyframes(kfsA, kfsB) {
    const combined = []
      .concat(Array.isArray(kfsA) ? kfsA : [])
      .concat(Array.isArray(kfsB) ? kfsB : [])
      .filter((kf) => kf && Number.isFinite(kf.t))
      .map((kf) => ({
        t: round3(kf.t),
        x: kf.x,
        y: kf.y,
        w: kf.w,
        h: kf.h,
      }))
      .sort((a, b) => a.t - b.t);

    const deduped = [];
    for (let i = 0; i < combined.length; i += 1) {
      const cur = combined[i];
      if (deduped.length === 0 || Math.abs(cur.t - deduped[deduped.length - 1].t) > 0.05) {
        deduped.push(cur);
      }
    }
    return deduped;
  }

  function getAudioSourceKey(track) {
    if (!track || typeof track !== 'object') return '';
    const srcType = String(track.sourceType || '').trim();
    const srcId =
      srcType === 'builtin'
        ? String(track.presetId || '').trim()
        : String(track.assetId || track.presetId || '').trim();
    if (!srcId) return '';
    return `${srcType}::${srcId}`;
  }

  function pickNeighborByDirection(list, idx, preferredDir, matchFn) {
    const order = preferredDir === 'prev' ? ['prev', 'next'] : ['next', 'prev'];
    for (let i = 0; i < order.length; i += 1) {
      const dir = order[i];
      const neighborIdx = dir === 'next' ? idx + 1 : idx - 1;
      if (neighborIdx < 0 || neighborIdx >= list.length) continue;
      const cur = list[idx];
      const neighbor = list[neighborIdx];
      if (!matchFn || matchFn(cur, neighbor)) {
        return {
          leftId: dir === 'next' ? cur.id : neighbor.id,
          rightId: dir === 'next' ? neighbor.id : cur.id,
          targetId: neighbor.id,
          direction: dir,
        };
      }
    }
    return null;
  }

  /**
   * 선택 항목과 병합 가능한 인접 후보 탐색 (G)
   * @param {object} project
   * @param {{ type: string | null, id: string | null } | null} selection
   * @param {'next' | 'prev'} [preferredDir='next']
   * @returns {{ type: 'clip' | 'subtitle' | 'mask' | 'audio', leftId: string, rightId: string, targetId: string, direction: 'next' | 'prev' } | null}
   */
  function findMergeCandidate(project, selection, preferredDir) {
    if (!project || !selection || !selection.type || !selection.id) return null;
    const pref = preferredDir === 'prev' ? 'prev' : 'next';
    const { type, id } = selection;

    if (type === 'clip') {
      const clips = Array.isArray(project.clips) ? project.clips : [];
      const idx = clips.findIndex((c) => c && c.id === id);
      if (idx === -1) return null;
      const hit = pickNeighborByDirection(clips, idx, pref, (a, b) => {
        if (!a || !b) return false;
        return Boolean(a.assetId && a.assetId === b.assetId && a.kind === b.kind);
      });
      return hit ? Object.assign({ type: 'clip' }, hit) : null;
    }

    if (type === 'subtitle') {
      const subs = (Array.isArray(project.subtitles) ? project.subtitles : [])
        .map((s, index) => ({ item: s, index }))
        .filter((e) => e.item && e.item.id)
        .sort((a, b) => {
          const ds = (Number(a.item.start) || 0) - (Number(b.item.start) || 0);
          if (ds !== 0) return ds;
          const de = (Number(a.item.end) || 0) - (Number(b.item.end) || 0);
          return de !== 0 ? de : a.index - b.index;
        })
        .map((e) => e.item);
      const idx = subs.findIndex((s) => s.id === id);
      if (idx === -1) return null;
      const hit = pickNeighborByDirection(subs, idx, pref);
      return hit ? Object.assign({ type: 'subtitle' }, hit) : null;
    }

    if (type === 'mask') {
      const masks = Array.isArray(project.masks) ? project.masks : [];
      const sel = masks.find((m) => m && m.id === id);
      if (!sel || !sel.clipId) return null;
      const sameClip = masks
        .map((m, index) => ({ item: m, index }))
        .filter((e) => e.item && e.item.id && e.item.clipId === sel.clipId)
        .sort((a, b) => {
          const ds = (Number(a.item.localStart) || 0) - (Number(b.item.localStart) || 0);
          if (ds !== 0) return ds;
          const de = (Number(a.item.localEnd) || 0) - (Number(b.item.localEnd) || 0);
          return de !== 0 ? de : a.index - b.index;
        })
        .map((e) => e.item);
      const idx = sameClip.findIndex((m) => m.id === id);
      if (idx === -1) return null;
      const hit = pickNeighborByDirection(sameClip, idx, pref);
      return hit ? Object.assign({ type: 'mask' }, hit) : null;
    }

    if (type === 'audio') {
      const tracks = Array.isArray(project.audioTracks) ? project.audioTracks : [];
      const sel = tracks.find((t) => t && t.id === id);
      const selKey = getAudioSourceKey(sel);
      if (!sel || !selKey) return null;
      const sameSource = tracks
        .map((t, index) => ({ item: t, index }))
        .filter((e) => e.item && e.item.id && getAudioSourceKey(e.item) === selKey)
        .sort((a, b) => {
          const ds = (Number(a.item.start) || 0) - (Number(b.item.start) || 0);
          if (ds !== 0) return ds;
          const dd = (Number(a.item.duration) || 0) - (Number(b.item.duration) || 0);
          return dd !== 0 ? dd : a.index - b.index;
        })
        .map((e) => e.item);
      const idx = sameSource.findIndex((t) => t.id === id);
      if (idx === -1) return null;
      const hit = pickNeighborByDirection(sameSource, idx, pref);
      return hit ? Object.assign({ type: 'audio' }, hit) : null;
    }

    return null;
  }

  function boundaryKeyframeDistance(leftMask, rightMask) {
    const lkfs = Array.isArray(leftMask.keyframes) ? leftMask.keyframes : [];
    const rkfs = Array.isArray(rightMask.keyframes) ? rightMask.keyframes : [];
    if (lkfs.length === 0 || rkfs.length === 0) return 0;
    const lastL = lkfs.slice().sort((a, b) => a.t - b.t)[lkfs.length - 1];
    const firstR = rkfs.slice().sort((a, b) => a.t - b.t)[0];
    return (
      Math.abs((lastL.x || 0) - (firstR.x || 0)) +
      Math.abs((lastL.y || 0) - (firstR.y || 0)) +
      Math.abs((lastL.w || 0) - (firstR.w || 0)) +
      Math.abs((lastL.h || 0) - (firstR.h || 0))
    );
  }

  /**
   * 4개 트랙 인접 항목 합치기(병합)
   * @param {object} project
   * @param {'clip' | 'subtitle' | 'mask' | 'audio'} type
   * @param {string} id
   * @param {'next' | 'prev'} [preferredDir='next']
   * @returns {{ project: object, changed: boolean, kind: string | null, mergedId: string | null, removedId: string | null, message: string }}
   */
  function mergeAdjacentItem(project, type, id, preferredDir) {
    const next = deepClone(project || {});
    const candidate = findMergeCandidate(next, { type, id }, preferredDir);
    if (!candidate) {
      const noCandidateMsg = {
        clip: '합칠 수 있는 같은 원본의 인접 클립이 없습니다.',
        subtitle: '합칠 수 있는 인접 자막이 없습니다.',
        mask: '합칠 수 있는 같은 클립의 인접 초상권 가림 영역이 없습니다.',
        audio: '합칠 수 있는 같은 소스의 인접 오디오 트랙이 없습니다.',
      };
      return {
        project: next,
        changed: false,
        kind: type || null,
        mergedId: null,
        removedId: null,
        message: noCandidateMsg[type] || '합칠 수 있는 인접 항목이 없습니다.',
      };
    }

    const { leftId, rightId } = candidate;

    // 1. 클립 병합 (+ 분할 경계 연속 마스크 자동 복원)
    if (type === 'clip') {
      const leftIdx = (next.clips || []).findIndex((c) => c && c.id === leftId);
      const rightIdx = (next.clips || []).findIndex((c) => c && c.id === rightId);
      if (leftIdx === -1 || rightIdx === -1) {
        return {
          project: next,
          changed: false,
          kind: 'clip',
          mergedId: null,
          removedId: null,
          message: '병합 대상 클립을 찾을 수 없습니다.',
        };
      }

      const l = next.clips[leftIdx];
      const r = next.clips[rightIdx];

      if (l.kind === 'image') {
        const lDur = Number.isFinite(l.duration) ? l.duration : getClipSpan(l);
        const rDur = Number.isFinite(r.duration) ? r.duration : getClipSpan(r);
        const totalDur = round3(Math.max(MIN_SPAN, lDur + rDur));
        l.trimStart = 0;
        l.trimEnd = totalDur;
        l.duration = totalDur;
      } else {
        const lStart = Number.isFinite(l.trimStart) ? l.trimStart : 0;
        const lEnd = Number.isFinite(l.trimEnd) ? l.trimEnd : round3(lStart + getClipSpan(l));
        const rStart = Number.isFinite(r.trimStart) ? r.trimStart : 0;
        const rEnd = Number.isFinite(r.trimEnd) ? r.trimEnd : round3(rStart + getClipSpan(r));
        const mergedStart = round3(Math.min(lStart, rStart));
        const mergedEnd = round3(Math.max(lEnd, rEnd));
        l.trimStart = mergedStart;
        l.trimEnd = mergedEnd;
        l.duration = round3(Math.max(MIN_SPAN, mergedEnd - mergedStart));
      }

      next.clips.splice(rightIdx, 1);

      // 우측 클립에 속했던 마스크를 좌측 클립으로 귀속 및 분할 경계 연속 쌍 자동 재병합
      if (Array.isArray(next.masks) && next.masks.length > 0) {
        const leftMasks = next.masks.filter((m) => m && m.clipId === leftId);
        const rightMasks = next.masks.filter((m) => m && m.clipId === rightId);
        const consumedRightIds = new Set();
        const matchedLeftIds = new Set();

        for (let i = 0; i < rightMasks.length; i += 1) {
          const rm = rightMasks[i];
          rm.clipId = leftId;

          let bestLm = null;
          let bestScore = Infinity;
          for (let j = 0; j < leftMasks.length; j += 1) {
            const lm = leftMasks[j];
            if (matchedLeftIds.has(lm.id)) continue;
            const gap = Math.abs((Number(lm.localEnd) || 0) - (Number(rm.localStart) || 0));
            const sameStyle =
              (lm.mode || 'mosaic') === (rm.mode || 'mosaic') &&
              (lm.shape || 'ellipse') === (rm.shape || 'ellipse') &&
              (lm.sticker || '') === (rm.sticker || '');
            if (gap <= 0.05 && sameStyle) {
              const score = gap + boundaryKeyframeDistance(lm, rm);
              if (score < bestScore) {
                bestScore = score;
                bestLm = lm;
              }
            }
          }

          if (bestLm) {
            bestLm.localStart = round3(Math.min(Number(bestLm.localStart) || 0, Number(rm.localStart) || 0));
            bestLm.localEnd = round3(Math.max(Number(bestLm.localEnd) || 0, Number(rm.localEnd) || 0));
            bestLm.keyframes = mergeKeyframes(bestLm.keyframes, rm.keyframes);
            matchedLeftIds.add(bestLm.id);
            consumedRightIds.add(rm.id);
          }
        }

        if (consumedRightIds.size > 0) {
          next.masks = next.masks.filter((m) => !m || !consumedRightIds.has(m.id));
        }
      }

      return {
        project: next,
        changed: true,
        kind: 'clip',
        mergedId: leftId,
        removedId: rightId,
        message: '인접 클립을 하나로 합쳤습니다.',
      };
    }

    // 2. 자막 병합
    if (type === 'subtitle') {
      const l = (next.subtitles || []).find((s) => s && s.id === leftId);
      const rIdx = (next.subtitles || []).findIndex((s) => s && s.id === rightId);
      if (!l || rIdx === -1) {
        return {
          project: next,
          changed: false,
          kind: 'subtitle',
          mergedId: null,
          removedId: null,
          message: '병합 대상 자막을 찾을 수 없습니다.',
        };
      }
      const r = next.subtitles[rIdx];
      l.start = round3(Math.min(Number(l.start) || 0, Number(r.start) || 0));
      l.end = round3(Math.max(Number(l.end) || 0, Number(r.end) || 0));

      const lText = String(l.text || '').trim();
      const rText = String(r.text || '').trim();
      if (lText === rText) {
        l.text = lText || String(l.text || '');
      } else if (!lText) {
        l.text = String(r.text || '');
      } else if (rText) {
        l.text = `${lText}\n${rText}`;
      }

      next.subtitles.splice(rIdx, 1);
      return {
        project: next,
        changed: true,
        kind: 'subtitle',
        mergedId: leftId,
        removedId: rightId,
        message: '인접 자막을 하나로 합쳤습니다.',
      };
    }

    // 3. 초상권 가림 영역(마스크) 병합
    if (type === 'mask') {
      const l = (next.masks || []).find((m) => m && m.id === leftId);
      const rIdx = (next.masks || []).findIndex((m) => m && m.id === rightId);
      if (!l || rIdx === -1) {
        return {
          project: next,
          changed: false,
          kind: 'mask',
          mergedId: null,
          removedId: null,
          message: '병합 대상 초상권 가림 영역을 찾을 수 없습니다.',
        };
      }
      const r = next.masks[rIdx];
      l.localStart = round3(Math.min(Number(l.localStart) || 0, Number(r.localStart) || 0));
      l.localEnd = round3(Math.max(Number(l.localEnd) || 0, Number(r.localEnd) || 0));
      l.keyframes = mergeKeyframes(l.keyframes, r.keyframes);

      next.masks.splice(rIdx, 1);
      return {
        project: next,
        changed: true,
        kind: 'mask',
        mergedId: leftId,
        removedId: rightId,
        message: '인접 초상권 가림 영역을 하나로 합쳤습니다.',
      };
    }

    // 4. 오디오 트랙 병합
    if (type === 'audio') {
      const l = (next.audioTracks || []).find((tr) => tr && tr.id === leftId);
      const rIdx = (next.audioTracks || []).findIndex((tr) => tr && tr.id === rightId);
      if (!l || rIdx === -1) {
        return {
          project: next,
          changed: false,
          kind: 'audio',
          mergedId: null,
          removedId: null,
          message: '병합 대상 오디오 트랙을 찾을 수 없습니다.',
        };
      }
      const r = next.audioTracks[rIdx];
      const lStart = Number.isFinite(l.start) ? l.start : 0;
      const lDur = Number.isFinite(l.duration) && l.duration > 0 ? l.duration : 0;
      const rStart = Number.isFinite(r.start) ? r.start : 0;
      const rDur = Number.isFinite(r.duration) && r.duration > 0 ? r.duration : 0;
      const mergedStart = round3(Math.min(lStart, rStart));
      const mergedEnd = round3(Math.max(lStart + lDur, rStart + rDur));

      l.start = mergedStart;
      l.duration = round3(Math.max(MIN_SPAN, mergedEnd - mergedStart));
      l.sourceOffset = Number.isFinite(l.sourceOffset) && l.sourceOffset >= 0 ? round3(l.sourceOffset) : 0;
      l.loop = Boolean(r.loop);
      l.fadeOut = r.fadeOut;

      next.audioTracks.splice(rIdx, 1);
      return {
        project: next,
        changed: true,
        kind: 'audio',
        mergedId: leftId,
        removedId: rightId,
        message: '인접 오디오 트랙을 하나로 합쳤습니다.',
      };
    }

    return {
      project: next,
      changed: false,
      kind: null,
      mergedId: null,
      removedId: null,
      message: '지원하지 않는 병합 항목 유형입니다.',
    };
  }

  /**
   * 다중 선택 목록 정규화 (중복 제거)
   * @param {Array<{ type: string, id: string }>} items
   * @returns {Array<{ type: string, id: string }>}
   */
  function normalizeSelectionItems(items) {
    if (!Array.isArray(items)) return [];
    const seen = new Set();
    const out = [];
    for (let i = 0; i < items.length; i += 1) {
      const it = items[i];
      if (!it || !it.type || !it.id) continue;
      const key = `${it.type}:${it.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ type: String(it.type), id: String(it.id) });
    }
    return out;
  }

  /**
   * 다중 선택 항목(2개 이상)을 하나로 병합할 수 있는지 사전 판별
   * @param {object} project
   * @param {Array<{ type: string, id: string }>} items
   * @returns {{ ok: boolean, type: string | null, count: number, reason: string }}
   */
  function canMergeSelectedItems(project, items) {
    const list = normalizeSelectionItems(items);
    if (list.length < 2) {
      return { ok: false, type: list[0] ? list[0].type : null, count: list.length, reason: '합칠 항목을 2개 이상 선택해 주세요.' };
    }
    const type = list[0].type;
    if (!list.every((it) => it.type === type)) {
      return { ok: false, type: null, count: list.length, reason: '같은 종류(트랙)의 항목들만 하나로 합칠 수 있습니다.' };
    }
    const p = project || {};
    const idSet = new Set(list.map((it) => it.id));

    if (type === 'clip') {
      const clips = (Array.isArray(p.clips) ? p.clips : []).filter((c) => c && idSet.has(c.id));
      if (clips.length < 2) return { ok: false, type, count: clips.length, reason: '합칠 클립을 찾을 수 없습니다.' };
      const base = clips[0];
      const sameSource = clips.every((c) => c.kind === base.kind && c.assetId === base.assetId);
      if (!sameSource) {
        return { ok: false, type, count: clips.length, reason: '같은 원본에서 분할된 클립들만 하나로 합칠 수 있습니다.' };
      }
      return { ok: true, type, count: clips.length, reason: '' };
    }

    if (type === 'subtitle') {
      const subs = (Array.isArray(p.subtitles) ? p.subtitles : []).filter((s) => s && idSet.has(s.id));
      if (subs.length < 2) return { ok: false, type, count: subs.length, reason: '합칠 자막을 찾을 수 없습니다.' };
      return { ok: true, type, count: subs.length, reason: '' };
    }

    if (type === 'mask') {
      const masks = (Array.isArray(p.masks) ? p.masks : []).filter((m) => m && idSet.has(m.id));
      if (masks.length < 2) return { ok: false, type, count: masks.length, reason: '합칠 초상권 가림 영역을 찾을 수 없습니다.' };
      const baseClipId = masks[0].clipId;
      if (!masks.every((m) => m.clipId === baseClipId)) {
        return { ok: false, type, count: masks.length, reason: '같은 클립에 속한 초상권 가림 영역만 합칠 수 있습니다.' };
      }
      return { ok: true, type, count: masks.length, reason: '' };
    }

    if (type === 'audio') {
      const tracks = (Array.isArray(p.audioTracks) ? p.audioTracks : []).filter((t) => t && idSet.has(t.id));
      if (tracks.length < 2) return { ok: false, type, count: tracks.length, reason: '합칠 오디오 트랙을 찾을 수 없습니다.' };
      const baseKey = getAudioSourceKey(tracks[0]);
      if (!tracks.every((t) => getAudioSourceKey(t) === baseKey)) {
        return { ok: false, type, count: tracks.length, reason: '같은 오디오 소스에서 분할된 트랙만 합칠 수 있습니다.' };
      }
      return { ok: true, type, count: tracks.length, reason: '' };
    }

    return { ok: false, type: null, count: list.length, reason: '지원하지 않는 병합 항목 유형입니다.' };
  }

  /**
   * 다중 선택된 같은 종류의 2개 이상 항목을 하나로 병합
   * @param {object} project
   * @param {Array<{ type: string, id: string }>} items
   * @returns {{ project: object, changed: boolean, kind: string | null, mergedId: string | null, removedIds: string[], message: string }}
   */
  function mergeSelectedItems(project, items) {
    const next = deepClone(project || {});
    const check = canMergeSelectedItems(next, items);
    if (!check.ok) {
      return {
        project: next,
        changed: false,
        kind: check.type,
        mergedId: null,
        removedIds: [],
        message: check.reason,
      };
    }

    const list = normalizeSelectionItems(items);
    const type = check.type;
    const idSet = new Set(list.map((it) => it.id));

    if (type === 'clip') {
      const ordered = (next.clips || []).filter((c) => c && idSet.has(c.id));
      const first = ordered[0];
      const removedIds = ordered.slice(1).map((c) => c.id);
      const removedSet = new Set(removedIds);

      if (first.kind === 'image') {
        const totalDur = round3(
          ordered.reduce((acc, c) => acc + (Number.isFinite(c.duration) ? c.duration : 0), 0)
        );
        first.trimStart = 0;
        first.trimEnd = totalDur;
        first.duration = totalDur;
      } else {
        const minStart = round3(Math.min(...ordered.map((c) => (Number.isFinite(c.trimStart) ? c.trimStart : 0))));
        const maxEnd = round3(
          Math.max(
            ...ordered.map((c) =>
              Number.isFinite(c.trimEnd) ? c.trimEnd : (Number(c.trimStart) || 0) + (Number(c.duration) || 0)
            )
          )
        );
        first.trimStart = minStart;
        first.trimEnd = maxEnd;
        first.duration = round3(Math.max(MIN_SPAN, maxEnd - minStart));
      }

      next.clips = (next.clips || []).filter((c) => !c || !removedSet.has(c.id));

      // 제거된 클립의 마스크를 첫 클립으로 귀속 및 연속 경계 마스크 자동 병합
      if (Array.isArray(next.masks) && next.masks.length > 0) {
        const affected = [];
        const unaffected = [];
        for (let i = 0; i < next.masks.length; i += 1) {
          const m = next.masks[i];
          if (!m) continue;
          if (m.clipId === first.id || removedSet.has(m.clipId)) {
            m.clipId = first.id;
            affected.push(m);
          } else {
            unaffected.push(m);
          }
        }
        affected.sort((a, b) => (Number(a.localStart) || 0) - (Number(b.localStart) || 0));
        const mergedMasks = [];
        for (let i = 0; i < affected.length; i += 1) {
          const cur = affected[i];
          const prev = mergedMasks.find(
            (pm) =>
              Math.abs((Number(pm.localEnd) || 0) - (Number(cur.localStart) || 0)) <= 0.05 &&
              pm.mode === cur.mode &&
              pm.shape === cur.shape &&
              (pm.sticker || '') === (cur.sticker || '')
          );
          if (prev) {
            prev.localStart = round3(Math.min(Number(prev.localStart) || 0, Number(cur.localStart) || 0));
            prev.localEnd = round3(Math.max(Number(prev.localEnd) || 0, Number(cur.localEnd) || 0));
            prev.keyframes = mergeKeyframes(prev.keyframes, cur.keyframes);
          } else {
            mergedMasks.push(cur);
          }
        }
        next.masks = unaffected.concat(mergedMasks);
      }

      return {
        project: next,
        changed: true,
        kind: 'clip',
        mergedId: first.id,
        removedIds,
        message: `선택한 클립 ${ordered.length}개를 하나로 합쳤습니다.`,
      };
    }

    if (type === 'subtitle') {
      const ordered = (next.subtitles || [])
        .filter((s) => s && idSet.has(s.id))
        .sort((a, b) => (Number(a.start) || 0) - (Number(b.start) || 0));
      const first = ordered[0];
      const removedIds = ordered.slice(1).map((s) => s.id);
      const removedSet = new Set(removedIds);

      first.start = round3(Math.min(...ordered.map((s) => Number(s.start) || 0)));
      first.end = round3(Math.max(...ordered.map((s) => Number(s.end) || 0)));
      const parts = [];
      for (let i = 0; i < ordered.length; i += 1) {
        const txt = String(ordered[i].text || '').trim();
        if (!txt) continue;
        if (parts.length === 0 || parts[parts.length - 1] !== txt) {
          parts.push(txt);
        }
      }
      first.text = parts.length > 0 ? parts.join('\n') : String(first.text || '');

      next.subtitles = (next.subtitles || []).filter((s) => !s || !removedSet.has(s.id));
      return {
        project: next,
        changed: true,
        kind: 'subtitle',
        mergedId: first.id,
        removedIds,
        message: `선택한 자막 ${ordered.length}개를 하나로 합쳤습니다.`,
      };
    }

    if (type === 'mask') {
      const ordered = (next.masks || [])
        .filter((m) => m && idSet.has(m.id))
        .sort((a, b) => (Number(a.localStart) || 0) - (Number(b.localStart) || 0));
      const first = ordered[0];
      const removedIds = ordered.slice(1).map((m) => m.id);
      const removedSet = new Set(removedIds);

      first.localStart = round3(Math.min(...ordered.map((m) => Number(m.localStart) || 0)));
      first.localEnd = round3(Math.max(...ordered.map((m) => Number(m.localEnd) || 0)));
      let kfs = Array.isArray(first.keyframes) ? first.keyframes : [];
      for (let i = 1; i < ordered.length; i += 1) {
        kfs = mergeKeyframes(kfs, ordered[i].keyframes);
      }
      first.keyframes = kfs;

      next.masks = (next.masks || []).filter((m) => !m || !removedSet.has(m.id));
      return {
        project: next,
        changed: true,
        kind: 'mask',
        mergedId: first.id,
        removedIds,
        message: `선택한 초상권 가림 영역 ${ordered.length}개를 하나로 합쳤습니다.`,
      };
    }

    if (type === 'audio') {
      const ordered = (next.audioTracks || [])
        .filter((t) => t && idSet.has(t.id))
        .sort((a, b) => (Number(a.start) || 0) - (Number(b.start) || 0));
      const first = ordered[0];
      const last = ordered[ordered.length - 1];
      const removedIds = ordered.slice(1).map((t) => t.id);
      const removedSet = new Set(removedIds);

      const minStart = round3(Math.min(...ordered.map((t) => (Number.isFinite(t.start) ? t.start : 0))));
      const maxEnd = round3(
        Math.max(
          ...ordered.map((t) => {
            const st = Number.isFinite(t.start) ? t.start : 0;
            const d = Number.isFinite(t.duration) && t.duration > 0 ? t.duration : 0;
            return st + d;
          })
        )
      );
      first.start = minStart;
      first.duration = round3(Math.max(MIN_SPAN, maxEnd - minStart));
      first.sourceOffset = Number.isFinite(first.sourceOffset) && first.sourceOffset >= 0 ? round3(first.sourceOffset) : 0;
      first.loop = Boolean(last.loop);
      first.fadeOut = last.fadeOut;

      next.audioTracks = (next.audioTracks || []).filter((t) => !t || !removedSet.has(t.id));
      return {
        project: next,
        changed: true,
        kind: 'audio',
        mergedId: first.id,
        removedIds,
        message: `선택한 오디오 트랙 ${ordered.length}개를 하나로 합쳤습니다.`,
      };
    }

    return {
      project: next,
      changed: false,
      kind: null,
      mergedId: null,
      removedIds: [],
      message: '지원하지 않는 병합 항목 유형입니다.',
    };
  }

  /**
   * 다중 선택 항목 일괄 삭제 (클립 삭제 시 종속 마스크 포함 정리)
   * @param {object} project
   * @param {Array<{ type: string, id: string }>} items
   * @returns {{ project: object, deletedCount: number, message: string }}
   */
  function deleteSelectedItems(project, items) {
    const next = deepClone(project || {});
    const list = normalizeSelectionItems(items);
    if (list.length === 0) {
      return { project: next, deletedCount: 0, message: '삭제할 항목을 먼저 선택해 주세요.' };
    }

    const clipIds = new Set(list.filter((i) => i.type === 'clip').map((i) => i.id));
    const subIds = new Set(list.filter((i) => i.type === 'subtitle').map((i) => i.id));
    const maskIds = new Set(list.filter((i) => i.type === 'mask').map((i) => i.id));
    const audIds = new Set(list.filter((i) => i.type === 'audio').map((i) => i.id));

    let deletedCount = 0;
    if (Array.isArray(next.clips) && clipIds.size > 0) {
      const before = next.clips.length;
      next.clips = next.clips.filter((c) => !c || !clipIds.has(c.id));
      deletedCount += before - next.clips.length;
    }
    if (Array.isArray(next.subtitles) && subIds.size > 0) {
      const before = next.subtitles.length;
      next.subtitles = next.subtitles.filter((s) => !s || !subIds.has(s.id));
      deletedCount += before - next.subtitles.length;
    }
    if (Array.isArray(next.masks) && (maskIds.size > 0 || clipIds.size > 0)) {
      const beforeDirect = next.masks.filter((m) => m && maskIds.has(m.id)).length;
      next.masks = next.masks.filter((m) => !m || (!maskIds.has(m.id) && !clipIds.has(m.clipId)));
      deletedCount += beforeDirect;
    }
    if (Array.isArray(next.audioTracks) && audIds.size > 0) {
      const before = next.audioTracks.length;
      next.audioTracks = next.audioTracks.filter((t) => !t || !audIds.has(t.id));
      deletedCount += before - next.audioTracks.length;
    }

    return {
      project: next,
      deletedCount,
      message:
        deletedCount > 1
          ? `선택한 항목 ${deletedCount}개를 삭제했습니다.`
          : deletedCount === 1
            ? '선택한 항목을 삭제했습니다.'
            : '삭제할 항목을 찾을 수 없습니다.',
    };
  }

  /**
   * 다중 선택된 클립·오디오 일괄 음소거 토글 (하나라도 켜져 있으면 일괄 음소거, 모두 음소거면 일괄 해제)
   * @param {object} project
   * @param {Array<{ type: string, id: string }>} items
   * @returns {{ project: object, changed: boolean, muted: boolean | null, count: number, message: string }}
   */
  function toggleMultiMute(project, items) {
    const next = deepClone(project || {});
    const list = normalizeSelectionItems(items);
    const clipIds = new Set(list.filter((i) => i.type === 'clip').map((i) => i.id));
    const audIds = new Set(list.filter((i) => i.type === 'audio').map((i) => i.id));

    const targets = [];
    (next.clips || []).forEach((c) => {
      if (c && clipIds.has(c.id) && c.kind !== 'image') targets.push(c);
    });
    (next.audioTracks || []).forEach((t) => {
      if (t && audIds.has(t.id)) targets.push(t);
    });

    if (targets.length === 0) {
      return {
        project: next,
        changed: false,
        muted: null,
        count: 0,
        message: '음소거할 영상 클립이나 오디오 트랙을 선택해 주세요.',
      };
    }

    const shouldMute = targets.some((t) => !t.muted);
    targets.forEach((t) => { t.muted = shouldMute; });
    return {
      project: next,
      changed: true,
      muted: shouldMute,
      count: targets.length,
      message: shouldMute
        ? `선택한 오디오/클립 ${targets.length}개를 음소거했습니다.`
        : `선택한 오디오/클립 ${targets.length}개의 음소거를 해제했습니다.`,
    };
  }

  /**
   * 이전/다음 클립 경계(컷 포인트) 시각 탐색 ([ / ])
   * @param {object} project
   * @param {number} currentTime
   * @param {'prev' | 'next'} direction
   * @returns {number}
   */
  function findCutJumpTime(project, currentTime, direction) {
    const computeTimeline = getComputeTimeline();
    const tl = computeTimeline(project || {});
    const raw = [0, tl.totalDuration];
    for (let i = 0; i < tl.segments.length; i += 1) {
      raw.push(tl.segments[i].start, tl.segments[i].end);
    }

    const boundaries = Array.from(
      new Set(
        raw
          .filter((v) => Number.isFinite(v) && v >= 0)
          .map((v) => round6(v))
      )
    ).sort((a, b) => a - b);

    const t = Number.isFinite(currentTime) ? currentTime : 0;

    if (direction === 'prev') {
      const limit = round6(t - CUT_EPSILON);
      for (let i = boundaries.length - 1; i >= 0; i -= 1) {
        if (boundaries[i] < limit) {
          return boundaries[i];
        }
      }
      return 0;
    }

    if (direction === 'next') {
      const limit = round6(t + CUT_EPSILON);
      for (let i = 0; i < boundaries.length; i += 1) {
        if (boundaries[i] > limit) {
          return boundaries[i];
        }
      }
      return round6(tl.totalDuration);
    }

    return clamp(round6(t), 0, round6(tl.totalDuration));
  }

  /**
   * 현재 재생 헤드 위치로 선택 항목의 시작(In) 또는 끝(Out) 트림 적용 (I / O)
   * @param {object} project
   * @param {{ type: string | null, id: string | null } | null} selection
   * @param {number} currentTime
   * @param {'in' | 'out'} edge
   * @returns {{ project: object, changed: boolean, message: string }}
   */
  function applyTrimInOut(project, selection, currentTime, edge) {
    const next = deepClone(project || {});
    if (edge !== 'in' && edge !== 'out') {
      return { project: next, changed: false, message: '올바르지 않은 트림 방향입니다.' };
    }
    if (!selection || !selection.type || !selection.id) {
      return { project: next, changed: false, message: '트림할 항목을 먼저 선택해 주세요.' };
    }
    if (!Number.isFinite(currentTime)) {
      return { project: next, changed: false, message: '유효하지 않은 재생 위치입니다.' };
    }

    const t = Math.max(0, round3(currentTime));

    // 1. 자막 트림
    if (selection.type === 'subtitle') {
      const sub = (Array.isArray(next.subtitles) ? next.subtitles : []).find(
        (s) => s && s.id === selection.id
      );
      if (!sub) {
        return { project: next, changed: false, message: '선택한 자막을 찾을 수 없습니다.' };
      }
      const curStart = Number.isFinite(sub.start) ? sub.start : 0;
      const curEnd = Number.isFinite(sub.end) ? sub.end : curStart + 1;

      if (edge === 'in') {
        const newStart = round3(clamp(t, 0, Math.max(0, curEnd - MIN_SPAN)));
        if (Math.abs(newStart - curStart) < 1e-4) {
          return { project: next, changed: false, message: '자막 시작 시점이 이미 현재 위치입니다.' };
        }
        sub.start = newStart;
        return { project: next, changed: true, message: '자막 시작(In)을 현재 시점에 맞췄습니다.' };
      }

      const newEnd = round3(Math.max(curStart + MIN_SPAN, t));
      if (Math.abs(newEnd - curEnd) < 1e-4) {
        return { project: next, changed: false, message: '자막 끝 시점이 이미 현재 위치입니다.' };
      }
      sub.end = newEnd;
      return { project: next, changed: true, message: '자막 끝(Out)을 현재 시점에 맞췄습니다.' };
    }

    // 2. 클립 트림
    if (selection.type === 'clip') {
      const clip = (Array.isArray(next.clips) ? next.clips : []).find(
        (c) => c && c.id === selection.id
      );
      if (!clip) {
        return { project: next, changed: false, message: '선택한 클립을 찾을 수 없습니다.' };
      }

      const computeTimeline = getComputeTimeline();
      const tl = computeTimeline(next);
      const seg = tl.segments.find((s) => s.kind === 'clip' && s.clipId === clip.id);
      if (!seg) {
        return { project: next, changed: false, message: '타임라인에서 선택한 클립을 찾을 수 없습니다.' };
      }

      const speed = Number.isFinite(clip.speed) && clip.speed > 0 ? clamp(clip.speed, 0.5, 2.0) : 1.0;
      const trimStart = Number.isFinite(clip.trimStart) ? clip.trimStart : 0;
      const trimEnd = Number.isFinite(clip.trimEnd)
        ? clip.trimEnd
        : round3(trimStart + getClipSpan(clip, seg));

      const asset = (Array.isArray(next.assets) ? next.assets : []).find(
        (a) => a && a.id === clip.assetId
      );
      const assetDuration =
        clip.kind === 'image'
          ? Math.max(60, trimEnd)
          : asset && Number.isFinite(asset.duration) && asset.duration > 0
            ? Math.max(asset.duration, trimEnd)
            : Math.max(trimEnd, Number.isFinite(clip.duration) ? clip.duration : trimEnd);

      const localTime = trimStart + (currentTime - seg.start) * speed;

      if (edge === 'in') {
        const newStart = round3(clamp(localTime, 0, Math.max(0, trimEnd - MIN_SPAN)));
        if (Math.abs(newStart - trimStart) < 1e-4) {
          return { project: next, changed: false, message: '클립 시작 시점이 이미 해당 위치입니다.' };
        }
        clip.trimStart = newStart;
        clip.trimEnd = round3(trimEnd);
        clip.duration = round3(clip.trimEnd - clip.trimStart);
        return { project: next, changed: true, message: '클립 시작(In)을 현재 시점에 맞췄습니다.' };
      }

      const minEnd = Math.min(assetDuration, trimStart + MIN_SPAN);
      const newEnd = round3(clamp(localTime, minEnd, assetDuration));
      if (newEnd < trimStart + MIN_SPAN - 1e-6 || Math.abs(newEnd - trimEnd) < 1e-4) {
        return { project: next, changed: false, message: '클립 끝 시점이 이미 해당 위치입니다.' };
      }
      clip.trimStart = round3(trimStart);
      clip.trimEnd = newEnd;
      clip.duration = round3(clip.trimEnd - clip.trimStart);
      return { project: next, changed: true, message: '클립 끝(Out)을 현재 시점에 맞췄습니다.' };
    }

    // 3. 초상권 보호 영역(마스크) 트림
    if (selection.type === 'mask') {
      const mask = (Array.isArray(next.masks) ? next.masks : []).find(
        (m) => m && m.id === selection.id
      );
      if (!mask) {
        return { project: next, changed: false, message: '선택한 초상권 영역을 찾을 수 없습니다.' };
      }
      const clip = (Array.isArray(next.clips) ? next.clips : []).find(
        (c) => c && c.id === mask.clipId
      );
      const computeTimeline = getComputeTimeline();
      const tl = computeTimeline(next);
      const seg = tl.segments.find((s) => s.kind === 'clip' && s.clipId === mask.clipId);
      if (!clip || !seg) {
        return { project: next, changed: false, message: '초상권 영역이 연결된 클립을 찾을 수 없습니다.' };
      }

      const speed = Number.isFinite(clip.speed) && clip.speed > 0 ? clamp(clip.speed, 0.5, 2.0) : 1.0;
      const trimStart = Number.isFinite(clip.trimStart) ? clip.trimStart : 0;
      const trimEnd = Number.isFinite(clip.trimEnd)
        ? clip.trimEnd
        : round3(trimStart + getClipSpan(clip, seg));

      const localTime = trimStart + (currentTime - seg.start) * speed;
      const curStart = Number.isFinite(mask.localStart) ? mask.localStart : trimStart;
      const curEnd = Number.isFinite(mask.localEnd) ? mask.localEnd : trimEnd;

      if (edge === 'in') {
        const maxStart = Math.max(trimStart, curEnd - MIN_SPAN);
        const newStart = round3(clamp(localTime, trimStart, maxStart));
        if (Math.abs(newStart - curStart) < 1e-4) {
          return { project: next, changed: false, message: '초상권 시작 시점이 이미 해당 위치입니다.' };
        }
        mask.localStart = newStart;
        return { project: next, changed: true, message: '초상권 영역 시작(In)을 현재 시점에 맞췄습니다.' };
      }

      const minEnd = Math.min(trimEnd, curStart + MIN_SPAN);
      const newEnd = round3(clamp(localTime, minEnd, trimEnd));
      if (Math.abs(newEnd - curEnd) < 1e-4) {
        return { project: next, changed: false, message: '초상권 끝 시점이 이미 해당 위치입니다.' };
      }
      mask.localEnd = newEnd;
      return { project: next, changed: true, message: '초상권 영역 끝(Out)을 현재 시점에 맞췄습니다.' };
    }

    // 4. 오디오 트랙 트림
    if (selection.type === 'audio') {
      const track = (Array.isArray(next.audioTracks) ? next.audioTracks : []).find(
        (tr) => tr && tr.id === selection.id
      );
      if (!track) {
        return { project: next, changed: false, message: '선택한 오디오 트랙을 찾을 수 없습니다.' };
      }
      const curStart = Number.isFinite(track.start) ? track.start : 0;
      const curDur = Number.isFinite(track.duration) && track.duration > 0 ? track.duration : 1.0;
      const curEnd = round3(curStart + curDur);

      if (edge === 'in') {
        const newStart = round3(clamp(t, 0, Math.max(0, curEnd - MIN_SPAN)));
        const newDur = round3(Math.max(MIN_SPAN, curEnd - newStart));
        if (Math.abs(newStart - curStart) < 1e-4 && Math.abs(newDur - curDur) < 1e-4) {
          return { project: next, changed: false, message: '오디오 시작 시점이 이미 현재 위치입니다.' };
        }
        track.start = newStart;
        track.duration = newDur;
        return { project: next, changed: true, message: '오디오 시작(In)을 현재 시점에 맞췄습니다.' };
      }

      const newDur = round3(Math.max(MIN_SPAN, t - curStart));
      if (Math.abs(newDur - curDur) < 1e-4) {
        return { project: next, changed: false, message: '오디오 끝 시점이 이미 현재 위치입니다.' };
      }
      track.duration = newDur;
      return { project: next, changed: true, message: '오디오 끝(Out)을 현재 시점에 맞췄습니다.' };
    }

    return { project: next, changed: false, message: '지원하지 않는 항목 유형입니다.' };
  }

  /**
   * 현재 선택 항목을 클립보드 페이로드({ type, data })로 추출 (자막·초상권·오디오)
   * @param {object} project
   * @param {{ type: string | null, id: string | null } | null} selection
   * @returns {{ type: 'subtitle' | 'mask' | 'audio', data: object } | null}
   */
  function createClipboardPayload(project, selection) {
    if (!project || !selection || !selection.type || !selection.id) return null;
    if (selection.type === 'subtitle') {
      const sub = (project.subtitles || []).find((s) => s && s.id === selection.id);
      return sub ? { type: 'subtitle', data: deepClone(sub) } : null;
    }
    if (selection.type === 'mask') {
      const mask = (project.masks || []).find((m) => m && m.id === selection.id);
      return mask ? { type: 'mask', data: deepClone(mask) } : null;
    }
    if (selection.type === 'audio') {
      const track = (project.audioTracks || []).find((t) => t && t.id === selection.id);
      return track ? { type: 'audio', data: deepClone(track) } : null;
    }
    return null;
  }

  /**
   * 복사된 항목(자막·초상권·오디오)을 지정 시점에 복제·배치 (Ctrl+V / Ctrl+D)
   * - 초상권 마스크는 targetTime에 활성화된 클립으로 자동 재바인딩
   * @param {{ type: 'subtitle' | 'mask' | 'audio', data?: object, item?: object } | null} copiedItem
   * @param {number} targetTime
   * @param {object} project
   * @param {(prefix: string) => string} [makeIdFn]
   * @returns {{ project: object, type: string | null, id?: string, message?: string, error?: string }}
   */
  function cloneItemForPaste(copiedItem, targetTime, project, makeIdFn) {
    const next = deepClone(project || {});
    if (!Array.isArray(next.subtitles)) next.subtitles = [];
    if (!Array.isArray(next.masks)) next.masks = [];
    if (!Array.isArray(next.audioTracks)) next.audioTracks = [];

    if (!copiedItem || typeof copiedItem !== 'object' || !copiedItem.type) {
      return { project: next, type: null, error: '붙여넣을 복사 항목이 없습니다.' };
    }

    const type = copiedItem.type;
    const rawData = copiedItem.data || copiedItem.item || copiedItem;
    if (!rawData || typeof rawData !== 'object') {
      return { project: next, type: null, error: '복사 항목 데이터가 올바르지 않습니다.' };
    }

    const makeId = typeof makeIdFn === 'function' ? makeIdFn : defaultMakeId;
    const t = Math.max(0, round3(Number.isFinite(targetTime) ? targetTime : 0));

    // 1. 자막 붙여넣기
    if (type === 'subtitle') {
      const origStart = Number.isFinite(rawData.start) ? rawData.start : 0;
      const origEnd = Number.isFinite(rawData.end) ? rawData.end : origStart + 2.0;
      const span = round3(Math.max(MIN_SPAN, origEnd - origStart));
      const newId = makeId('sub');

      const cloned = deepClone(rawData);
      if (rawData === copiedItem) delete cloned.type;
      cloned.id = newId;
      cloned.start = t;
      cloned.end = round3(t + span);

      next.subtitles.push(cloned);
      return {
        project: next,
        type: 'subtitle',
        id: newId,
        message: '자막을 현재 시점에 붙여넣었습니다.',
      };
    }

    // 2. 초상권 보호 영역(마스크) 붙여넣기 -> 대상 시점의 활성 클립에 재연결
    if (type === 'mask') {
      const computeTimeline = getComputeTimeline();
      const tl = computeTimeline(next);
      const activeSeg = findActiveSegmentAt(tl, t);
      if (!activeSeg || activeSeg.kind !== 'clip') {
        return {
          project: next,
          type: null,
          error: '초상권 영역은 영상 또는 사진 클립 구간 위에서만 붙여넣을 수 있습니다.',
        };
      }

      const clip = (Array.isArray(next.clips) ? next.clips : []).find(
        (c) => c && c.id === activeSeg.clipId
      );
      if (!clip) {
        return {
          project: next,
          type: null,
          error: '대상 클립을 찾을 수 없습니다.',
        };
      }

      const speed = Number.isFinite(clip.speed) && clip.speed > 0 ? clamp(clip.speed, 0.5, 2.0) : 1.0;
      const trimStart = Number.isFinite(clip.trimStart) ? clip.trimStart : 0;
      const trimEnd = Number.isFinite(clip.trimEnd)
        ? clip.trimEnd
        : round3(trimStart + getClipSpan(clip, activeSeg));

      const localTime = round3(clamp(trimStart + (t - activeSeg.start) * speed, trimStart, trimEnd));
      const origStart = Number.isFinite(rawData.localStart) ? rawData.localStart : 0;
      const origEnd = Number.isFinite(rawData.localEnd) ? rawData.localEnd : origStart + (trimEnd - trimStart);
      const origSpan = Math.max(MIN_SPAN, origEnd - origStart);

      const newLocalStart = round3(clamp(localTime, trimStart, Math.max(trimStart, trimEnd - MIN_SPAN)));
      const newLocalEnd = round3(clamp(newLocalStart + origSpan, Math.min(trimEnd, newLocalStart + MIN_SPAN), trimEnd));
      const delta = newLocalStart - origStart;

      const srcKfs = Array.isArray(rawData.keyframes) ? rawData.keyframes : [];
      const shiftedKfs = srcKfs
        .filter((kf) => kf && Number.isFinite(kf.t))
        .map((kf) => ({
          t: round3(clamp(kf.t + delta, newLocalStart, newLocalEnd)),
          x: kf.x,
          y: kf.y,
          w: kf.w,
          h: kf.h,
        }))
        .sort((a, b) => a.t - b.t);

      if (shiftedKfs.length === 0) {
        shiftedKfs.push({ t: newLocalStart, x: 0.38, y: 0.28, w: 0.24, h: 0.24 });
      }

      const newId = makeId('msk');
      const cloned = deepClone(rawData);
      if (rawData === copiedItem) delete cloned.type;
      cloned.id = newId;
      cloned.clipId = clip.id;
      cloned.localStart = newLocalStart;
      cloned.localEnd = newLocalEnd;
      cloned.keyframes = shiftedKfs;

      next.masks.push(cloned);
      return {
        project: next,
        type: 'mask',
        id: newId,
        message: '초상권 영역을 현재 클립에 붙여넣었습니다.',
      };
    }

    // 3. 오디오 트랙 붙여넣기
    if (type === 'audio') {
      const newId = makeId('aud');
      const cloned = deepClone(rawData);
      if (rawData === copiedItem) delete cloned.type;
      cloned.id = newId;
      cloned.start = t;

      next.audioTracks.push(cloned);
      return {
        project: next,
        type: 'audio',
        id: newId,
        message: '오디오 트랙을 현재 시점에 붙여넣었습니다.',
      };
    }

    return {
      project: next,
      type: null,
      error: '자막, 초상권 영역, 오디오 트랙만 복사·붙여넣기할 수 있습니다.',
    };
  }

  /**
   * 선택된 클립 또는 오디오 트랙의 음소거 토글 (M)
   * @param {object} project
   * @param {{ type: string | null, id: string | null } | null} selection
   * @returns {{ project: object, changed: boolean, muted: boolean | null, message: string }}
   */
  function toggleSelectionMute(project, selection) {
    const next = deepClone(project || {});
    if (!selection || !selection.type || !selection.id) {
      return { project: next, changed: false, muted: null, message: '음소거할 클립이나 오디오 트랙을 선택해 주세요.' };
    }

    if (selection.type === 'clip') {
      const clip = (Array.isArray(next.clips) ? next.clips : []).find((c) => c && c.id === selection.id);
      if (!clip) {
        return { project: next, changed: false, muted: null, message: '선택한 클립을 찾을 수 없습니다.' };
      }
      if (clip.kind === 'image') {
        return { project: next, changed: false, muted: true, message: '사진 클립에는 오디오가 없습니다.' };
      }
      clip.muted = !clip.muted;
      return {
        project: next,
        changed: true,
        muted: clip.muted,
        message: clip.muted ? '선택한 클립을 음소거했습니다.' : '선택한 클립의 음소거를 해제했습니다.',
      };
    }

    if (selection.type === 'audio') {
      const track = (Array.isArray(next.audioTracks) ? next.audioTracks : []).find((t) => t && t.id === selection.id);
      if (!track) {
        return { project: next, changed: false, muted: null, message: '선택한 오디오 트랙을 찾을 수 없습니다.' };
      }
      track.muted = !track.muted;
      return {
        project: next,
        changed: true,
        muted: track.muted,
        message: track.muted ? '선택한 오디오 트랙을 음소거했습니다.' : '선택한 오디오 트랙의 음소거를 해제했습니다.',
      };
    }

    return { project: next, changed: false, muted: null, message: '클립 또는 오디오 트랙을 선택한 상태에서 음소거할 수 있습니다.' };
  }

  /**
   * 선택한 클립 순서를 앞/뒤로 한 칸 이동 (Alt + ← / Alt + →)
   * @param {object} project
   * @param {string} clipId
   * @param {'prev' | 'next' | -1 | 1} direction
   * @returns {{ project: object, changed: boolean, fromIndex: number, toIndex: number, message: string }}
   */
  function moveClipOrder(project, clipId, direction) {
    const next = deepClone(project || {});
    if (!Array.isArray(next.clips)) next.clips = [];
    const idx = next.clips.findIndex((c) => c && c.id === clipId);
    if (idx === -1) {
      return { project: next, changed: false, fromIndex: -1, toIndex: -1, message: '이동할 클립을 먼저 선택해 주세요.' };
    }

    const delta = direction === 'prev' || direction === -1 ? -1 : direction === 'next' || direction === 1 ? 1 : 0;
    const targetIdx = idx + delta;
    if (delta === 0 || targetIdx < 0 || targetIdx >= next.clips.length) {
      return {
        project: next,
        changed: false,
        fromIndex: idx,
        toIndex: idx,
        message: delta < 0 ? '이미 맨 앞 클립입니다.' : '이미 맨 뒤 클립입니다.',
      };
    }

    const [moved] = next.clips.splice(idx, 1);
    next.clips.splice(targetIdx, 0, moved);
    return {
      project: next,
      changed: true,
      fromIndex: idx,
      toIndex: targetIdx,
      message: delta < 0 ? '클립을 앞으로 이동했습니다.' : '클립을 뒤로 이동했습니다.',
    };
  }

  /**
   * 전체 타임라인이 뷰포트 너비에 맞게 들어오는 이상적 pxPerSec 계산 ([5, 240] 클램프)
   * @param {number} totalDuration
   * @param {number} viewportWidth
   * @returns {number}
   */
  function computeFitZoomPxPerSec(totalDuration, viewportWidth) {
    if (!Number.isFinite(totalDuration) || totalDuration <= 0) {
      return ZOOM_DEFAULT_PX;
    }
    if (!Number.isFinite(viewportWidth) || viewportWidth <= 0) {
      return ZOOM_DEFAULT_PX;
    }
    const padding = Math.min(48, Math.max(16, viewportWidth * 0.05));
    const usable = Math.max(80, viewportWidth - padding);
    const raw = usable / totalDuration;
    return Math.round(clamp(raw, ZOOM_MIN_PX, ZOOM_MAX_PX));
  }

  return {
    SHORTCUT_GROUPS,
    TAB_SHORTCUT_MAP,
    ACTION_KEY_HINTS,
    formatKeyLabel,
    getShortcutHint,
    isEditableElement,
    matchShortcut,
    createShuttleController,
    resolveSplitTarget,
    splitSubtitle,
    splitMask,
    splitAudioTrack,
    splitItem,
    findMergeCandidate,
    mergeAdjacentItem,
    canMergeSelectedItems,
    mergeSelectedItems,
    deleteSelectedItems,
    toggleMultiMute,
    findCutJumpTime,
    applyTrimInOut,
    createClipboardPayload,
    cloneItemForPaste,
    toggleSelectionMute,
    moveClipOrder,
    computeFitZoomPxPerSec,
  };
});

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const stateApi = require('../../video-editor-state.js');
const shortcutsApi = require('../../video-editor-shortcuts.js');

const { createEmptyProject, computeTimeline } = stateApi;
const {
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
} = shortcutsApi;

function createSampleProject() {
  return createEmptyProject({
    brand: {
      intro: { enabled: true, duration: 2.5 },
      outro: { enabled: true, duration: 3.0 },
    },
    assets: [
      { id: 'ast_v1', kind: 'video', name: '행사1.mp4', duration: 15.0 },
      { id: 'ast_v2', kind: 'video', name: '행사2.mp4', duration: 10.0 },
      { id: 'ast_img', kind: 'image', name: '단체사진.jpg', duration: 4.0 },
    ],
    clips: [
      {
        id: 'clp_1',
        assetId: 'ast_v1',
        kind: 'video',
        name: '행사1.mp4',
        trimStart: 2.0,
        trimEnd: 10.0,
        duration: 8.0,
        speed: 1.0,
        muted: false,
        volume: 1.0,
      },
      {
        id: 'clp_2',
        assetId: 'ast_v2',
        kind: 'video',
        name: '행사2.mp4',
        trimStart: 0.0,
        trimEnd: 8.0,
        duration: 8.0,
        speed: 2.0, // 타임라인 길이 4.0초 (10.5 ~ 14.5)
        muted: true,
        volume: 0.8,
      },
      {
        id: 'clp_3',
        assetId: 'ast_img',
        kind: 'image',
        name: '단체사진.jpg',
        trimStart: 0.0,
        trimEnd: 4.0,
        duration: 4.0,
        speed: 1.0,
        muted: true,
        volume: 0,
      },
    ],
    subtitles: [
      {
        id: 'sub_1',
        text: '원어민 선생님과 즐거운 시간',
        start: 4.0,
        end: 8.0,
        x: 0.5,
        y: 0.85,
        fontSize: 52,
      },
    ],
    masks: [
      {
        id: 'msk_1',
        clipId: 'clp_1',
        mode: 'mosaic',
        shape: 'ellipse',
        strength: 16,
        localStart: 3.0,
        localEnd: 8.0,
        keyframes: [
          { t: 3.0, x: 0.3, y: 0.2, w: 0.2, h: 0.2 },
          { t: 6.0, x: 0.4, y: 0.25, w: 0.2, h: 0.2 },
        ],
      },
    ],
    audioTracks: [
      {
        id: 'aud_1',
        role: 'bgm',
        sourceType: 'builtin',
        presetId: 'bright-kids-marimba',
        name: '밝은 유치원 마림바',
        start: 1.0,
        duration: 8.0,
        volume: 0.35,
        muted: false,
      },
    ],
  });
}

// -----------------------------------------------------------------------------
// 1. 카탈로그(SHORTCUT_GROUPS) 완전성 · 라벨 포맷
// -----------------------------------------------------------------------------
test('SHORTCUT_GROUPS: 4개 한국어 그룹 및 모든 필수 액션 포함', () => {
  assert.equal(SHORTCUT_GROUPS.length, 4);
  assert.deepEqual(
    SHORTCUT_GROUPS.map((g) => g.title),
    ['재생 · 이동', '편집 · 트림', '빠른 추가 · 도구 탭', '타임라인 · 저장 · 창']
  );

  const catalogActions = new Set();
  for (const group of SHORTCUT_GROUPS) {
    assert.ok(Array.isArray(group.items) && group.items.length > 0);
    for (const item of group.items) {
      assert.ok(typeof item.label === 'string' && item.label.length > 0);
      assert.ok(Array.isArray(item.keys) && item.keys.length > 0);
      assert.ok(Array.isArray(item.actions) && item.actions.length > 0);
      item.actions.forEach((a) => catalogActions.add(a));
    }
  }

  const expectedActions = [
    'togglePlay',
    'shuttleReverse',
    'shuttlePause',
    'shuttleForward',
    'stepFramePrev',
    'stepFrameNext',
    'stepSecPrev',
    'stepSecNext',
    'jumpStart',
    'jumpEnd',
    'jumpPrevCut',
    'jumpNextCut',
    'smartSplit',
    'mergeSelection',
    'trimIn',
    'trimOut',
    'copySelection',
    'pasteSelection',
    'duplicateSelection',
    'deleteSelection',
    'toggleMute',
    'moveClipPrev',
    'moveClipNext',
    'undo',
    'redo',
    'addSubtitle',
    'addMask',
    'addMaskKeyframe',
    'switchTab',
    'zoomIn',
    'zoomOut',
    'zoomFit',
    'saveNow',
    'openThumbnail',
    'openExport',
    'toggleHelp',
    'escape',
  ];

  for (const action of expectedActions) {
    assert.ok(catalogActions.has(action), `SHORTCUT_GROUPS에 누락된 액션: ${action}`);
    assert.ok(typeof ACTION_KEY_HINTS[action] === 'string' && ACTION_KEY_HINTS[action].length > 0);
  }

  assert.deepEqual(TAB_SHORTCUT_MAP, {
    1: 'media',
    2: 'brand',
    3: 'subtitle',
    4: 'mask',
    5: 'audio',
  });
});

test('formatKeyLabel & getShortcutHint: Win/Mac 표기 변환', () => {
  assert.equal(formatKeyLabel('Ctrl + S', false), 'Ctrl + S');
  assert.equal(formatKeyLabel('Ctrl + S', true), '⌘ + S');
  assert.equal(formatKeyLabel('Alt + ←', true), '⌥ + ←');
  assert.equal(getShortcutHint('saveNow', false), 'Ctrl + S');
  assert.equal(getShortcutHint('saveNow', true), '⌘ + S');
  assert.equal(getShortcutHint('unknownAction', false), '');
});

// -----------------------------------------------------------------------------
// 2. IME 안전 매처 (한글 입력기 활성 상태 e.code 우선 + e.key 폴백)
// -----------------------------------------------------------------------------
test('matchShortcut: 한글 IME 활성 상태(e.key가 한글/Process)에서도 e.code로 정확히 매칭', () => {
  const imeCases = [
    [{ key: 'ㄴ', code: 'KeyS' }, 'smartSplit'],
    [{ key: 'ㅎ', code: 'KeyG' }, 'mergeSelection'],
    [{ key: 'ㅅ', code: 'KeyT' }, 'addSubtitle'],
    [{ key: 'ㅠ', code: 'KeyB' }, 'addMask'],
    [{ key: 'ㄹ', code: 'KeyF' }, 'addMaskKeyframe'],
    [{ key: 'ㅓ', code: 'KeyJ' }, 'shuttleReverse'],
    [{ key: 'ㅏ', code: 'KeyK' }, 'shuttlePause'],
    [{ key: 'ㅣ', code: 'KeyL' }, 'shuttleForward'],
    [{ key: 'ㅑ', code: 'KeyI' }, 'trimIn'],
    [{ key: 'ㅐ', code: 'KeyO' }, 'trimOut'],
    [{ key: 'ㅡ', code: 'KeyM' }, 'toggleMute'],
    [{ key: 'ㅅ', code: 'KeyT', shiftKey: true }, 'openThumbnail'],
    [{ key: 'Process', code: 'KeyS', ctrlKey: true }, 'saveNow'],
    [{ key: 'ㅋ', code: 'KeyZ', ctrlKey: true }, 'undo'],
    [{ key: 'ㅋ', code: 'KeyZ', ctrlKey: true, shiftKey: true }, 'redo'],
    [{ key: 'ㅛ', code: 'KeyY', ctrlKey: true }, 'redo'],
    [{ key: 'ㅊ', code: 'KeyC', ctrlKey: true }, 'copySelection'],
    [{ key: 'ㅍ', code: 'KeyV', ctrlKey: true }, 'pasteSelection'],
    [{ key: 'ㅇ', code: 'KeyD', ctrlKey: true }, 'duplicateSelection'],
    [{ key: 'ㄷ', code: 'KeyE', ctrlKey: true }, 'openExport'],
    [{ key: 'Process', code: 'Slash', shiftKey: true }, 'toggleHelp'],
  ];

  for (const [ev, expectedAction] of imeCases) {
    const matched = matchShortcut(ev);
    assert.ok(matched, `매칭 실패: ${JSON.stringify(ev)}`);
    assert.equal(matched.action, expectedAction);
    assert.equal(matched.preventDefault, true);
  }
});

test('matchShortcut: Mac metaKey 및 Windows ctrlKey 동일 동작 + 브라우저 기본 단축키 비간섭', () => {
  assert.equal(matchShortcut({ code: 'KeyZ', metaKey: true }).action, 'undo');
  assert.equal(matchShortcut({ code: 'KeyZ', metaKey: true, shiftKey: true }).action, 'redo');
  assert.equal(matchShortcut({ code: 'KeyY', metaKey: true }).action, 'redo');
  assert.equal(matchShortcut({ code: 'KeyC', metaKey: true }).action, 'copySelection');
  assert.equal(matchShortcut({ code: 'KeyV', metaKey: true }).action, 'pasteSelection');
  assert.equal(matchShortcut({ code: 'KeyD', metaKey: true }).action, 'duplicateSelection');
  assert.equal(matchShortcut({ code: 'KeyS', metaKey: true }).action, 'saveNow');
  assert.equal(matchShortcut({ code: 'KeyE', metaKey: true }).action, 'openExport');
  assert.equal(matchShortcut({ code: 'KeyA', metaKey: true }).action, 'selectAll');

  // 브라우저 기본 단축키(새로고침·탭 닫기·인쇄·새 탭 등)는 가로채지 않음
  assert.equal(matchShortcut({ code: 'KeyR', ctrlKey: true }), null);
  assert.equal(matchShortcut({ code: 'KeyW', metaKey: true }), null);
  assert.equal(matchShortcut({ code: 'KeyP', ctrlKey: true }), null);
  assert.equal(matchShortcut({ code: 'KeyT', ctrlKey: true }), null);
});

test('matchShortcut: 이동·편집·도구 탭(1~5)·줌 및 e.code 없는 합성 이벤트 폴백', () => {
  assert.equal(matchShortcut({ code: 'Space' }).action, 'togglePlay');
  assert.deepEqual(matchShortcut({ code: 'ArrowLeft' }), {
    action: 'stepFramePrev',
    payload: { frames: -1 },
    preventDefault: true,
  });
  assert.deepEqual(matchShortcut({ code: 'ArrowRight' }), {
    action: 'stepFrameNext',
    payload: { frames: 1 },
    preventDefault: true,
  });
  assert.deepEqual(matchShortcut({ code: 'ArrowLeft', shiftKey: true }), {
    action: 'stepSecPrev',
    payload: { seconds: -1 },
    preventDefault: true,
  });
  assert.deepEqual(matchShortcut({ code: 'ArrowRight', shiftKey: true }), {
    action: 'stepSecNext',
    payload: { seconds: 1 },
    preventDefault: true,
  });
  assert.equal(matchShortcut({ code: 'Home' }).action, 'jumpStart');
  assert.equal(matchShortcut({ code: 'End' }).action, 'jumpEnd');
  assert.equal(matchShortcut({ code: 'BracketLeft' }).action, 'jumpPrevCut');
  assert.equal(matchShortcut({ code: 'BracketRight' }).action, 'jumpNextCut');
  assert.equal(matchShortcut({ code: 'AltLeft' }), null);
  assert.equal(matchShortcut({ code: 'ArrowLeft', altKey: true }).action, 'moveClipPrev');
  assert.equal(matchShortcut({ code: 'ArrowRight', altKey: true }).action, 'moveClipNext');
  assert.equal(matchShortcut({ code: 'Delete' }).action, 'deleteSelection');
  assert.equal(matchShortcut({ code: 'Backspace' }).action, 'deleteSelection');

  // 도구 탭 1~5
  assert.deepEqual(matchShortcut({ code: 'Digit1' }).payload, { index: 1, tab: 'media' });
  assert.deepEqual(matchShortcut({ code: 'Digit2' }).payload, { index: 2, tab: 'brand' });
  assert.deepEqual(matchShortcut({ code: 'Digit3' }).payload, { index: 3, tab: 'subtitle' });
  assert.deepEqual(matchShortcut({ code: 'Digit4' }).payload, { index: 4, tab: 'mask' });
  assert.deepEqual(matchShortcut({ code: 'Digit5' }).payload, { index: 5, tab: 'audio' });

  // 줌 단축키 (+, Shift+=, NumpadAdd, -, NumpadSubtract, 0)
  assert.equal(matchShortcut({ code: 'Equal' }).action, 'zoomIn');
  assert.equal(matchShortcut({ code: 'Equal', shiftKey: true }).action, 'zoomIn');
  assert.equal(matchShortcut({ code: 'NumpadAdd' }).action, 'zoomIn');
  assert.equal(matchShortcut({ code: 'Minus' }).action, 'zoomOut');
  assert.equal(matchShortcut({ code: 'NumpadSubtract' }).action, 'zoomOut');
  assert.equal(matchShortcut({ code: 'Digit0' }).action, 'zoomFit');

  // e.code 없는 합성 이벤트 폴백 및 Playwright/가상 키보드(code: 'Slash', key: '?', shiftKey: false)
  assert.equal(matchShortcut({ key: ' ' }).action, 'togglePlay');
  assert.equal(matchShortcut({ key: 's' }).action, 'smartSplit');
  assert.equal(matchShortcut({ key: 'g' }).action, 'mergeSelection');
  assert.equal(matchShortcut({ code: 'KeyG' }).action, 'mergeSelection');
  assert.equal(matchShortcut({ key: '?' }).action, 'toggleHelp');
  assert.equal(matchShortcut({ code: 'Slash', key: '?', shiftKey: false }).action, 'toggleHelp');
  assert.equal(matchShortcut({ key: '+' }).action, 'zoomIn');
  assert.equal(matchShortcut({ key: '-' }).action, 'zoomOut');
  assert.deepEqual(matchShortcut({ key: '3' }).payload, { index: 3, tab: 'subtitle' });
  assert.equal(matchShortcut({ key: 'Escape' }).action, 'escape');
});

test('matchShortcut: 입력 중 가드(Ctrl+S 예외) · 모달 가드 · 도움말(?) · Escape 처리', () => {
  // 텍스트 입력 중: 일반 단축키 차단, Ctrl+S / Cmd+S만 허용
  const typingCtx = { isTyping: true, anyModalOpen: false, helpModalOpen: false };
  assert.equal(matchShortcut({ code: 'Space' }, typingCtx), null);
  assert.equal(matchShortcut({ code: 'KeyS' }, typingCtx), null);
  assert.equal(matchShortcut({ code: 'KeyZ', ctrlKey: true }, typingCtx), null);
  assert.equal(matchShortcut({ code: 'Slash', shiftKey: true }, typingCtx), null);
  assert.equal(matchShortcut({ code: 'Slash', key: '?', shiftKey: false }, typingCtx), null);
  assert.equal(matchShortcut({ code: 'Escape' }, typingCtx), null);
  assert.deepEqual(matchShortcut({ code: 'KeyS', ctrlKey: true }, typingCtx), {
    action: 'saveNow',
    payload: null,
    preventDefault: true,
  });
  assert.deepEqual(matchShortcut({ code: 'KeyS', metaKey: true, key: 'ㄴ' }, typingCtx), {
    action: 'saveNow',
    payload: null,
    preventDefault: true,
  });

  // 다른 모달 열림: Escape만 허용, 나머지와 ? 차단
  const modalCtx = { isTyping: false, anyModalOpen: true, helpModalOpen: false };
  assert.equal(matchShortcut({ code: 'Space' }, modalCtx), null);
  assert.equal(matchShortcut({ code: 'KeyS', ctrlKey: true }, modalCtx), null);
  assert.equal(matchShortcut({ code: 'Slash', shiftKey: true }, modalCtx), null);
  assert.equal(matchShortcut({ code: 'Slash', key: '?', shiftKey: false }, modalCtx), null);
  assert.deepEqual(matchShortcut({ code: 'Escape' }, modalCtx), {
    action: 'escape',
    payload: null,
    preventDefault: false,
  });

  // 모달 열림 + 입력 중에도 Escape는 모달 닫기 허용
  assert.equal(
    matchShortcut({ code: 'Escape' }, { isTyping: true, anyModalOpen: true, helpModalOpen: false }).action,
    'escape'
  );

  // 도움말 모달 열림: ? 토글 닫기와 Escape 허용, 편집 단축키 차단
  const helpCtx = { isTyping: false, anyModalOpen: true, helpModalOpen: true };
  assert.equal(matchShortcut({ code: 'Slash', shiftKey: true }, helpCtx).action, 'toggleHelp');
  assert.equal(matchShortcut({ code: 'Slash', key: '?', shiftKey: false }, helpCtx).action, 'toggleHelp');
  assert.equal(matchShortcut({ code: 'Escape' }, helpCtx).action, 'escape');
  assert.equal(matchShortcut({ code: 'Space' }, helpCtx), null);
  assert.equal(matchShortcut({ code: 'KeyS' }, helpCtx), null);

  // isEditableElement 체크
  assert.equal(isEditableElement({ tagName: 'INPUT', type: 'text' }), true);
  assert.equal(isEditableElement({ tagName: 'TEXTAREA' }), true);
  assert.equal(isEditableElement({ tagName: 'SELECT' }), true);
  assert.equal(isEditableElement({ tagName: 'DIV', isContentEditable: true }), true);
  assert.equal(isEditableElement({ tagName: 'INPUT', type: 'button' }), false);
  assert.equal(isEditableElement({ tagName: 'BUTTON' }), false);
  assert.equal(isEditableElement(null), false);
});

// -----------------------------------------------------------------------------
// 3. J / K / L 셔틀 컨트롤러
// -----------------------------------------------------------------------------
test('createShuttleController: L(1x→2x) · J(감속→역방향 -1x→-2x) · K(정지) · step 경계 처리', () => {
  const shuttle = createShuttleController();
  assert.equal(shuttle.getState().rate, 0);
  assert.equal(shuttle.getState().isPlaying, false);

  // L: 0 -> 1 -> 2 -> 2
  assert.equal(shuttle.forward().rate, 1);
  assert.equal(shuttle.forward().rate, 2);
  assert.equal(shuttle.forward().rate, 2);

  // J: 2 -> 1(감속) -> -1(역방향) -> -2(빠른 역방향) -> -2
  assert.equal(shuttle.reverse().rate, 1);
  assert.equal(shuttle.reverse().rate, -1);
  assert.equal(shuttle.reverse().rate, -2);
  assert.equal(shuttle.reverse().rate, -2);

  // 역방향 중 L: 즉시 +1x 정방향 전환
  assert.equal(shuttle.forward().rate, 1);

  // K: 즉시 정지
  assert.equal(shuttle.pause().rate, 0);
  assert.equal(shuttle.getState().isPlaying, false);

  // 외부 재생 동기화
  assert.equal(shuttle.syncExternalPlayState(true).rate, 1);
  assert.equal(shuttle.syncExternalPlayState(false).rate, 0);

  // step() 정방향 끝 도달 자동 정지
  shuttle.forward(); // 1x
  shuttle.forward(); // 2x
  const s1 = shuttle.step(0.5, 9.5, 10.0);
  assert.equal(s1.time, 10.0);
  assert.equal(s1.stopped, true);
  assert.equal(shuttle.getState().rate, 0);

  // step() 역방향 시작 도달 자동 정지
  shuttle.reverse(); // -1x
  const s2 = shuttle.step(0.5, 0.3, 10.0);
  assert.equal(s2.time, 0);
  assert.equal(s2.stopped, true);
  assert.equal(shuttle.getState().rate, 0);
});

// -----------------------------------------------------------------------------
// 4. 4개 트랙 개별 분할 (resolveSplitTarget + splitSubtitle + splitMask + splitAudioTrack + splitItem)
// -----------------------------------------------------------------------------
test('resolveSplitTarget: 선택 우선 규칙(클립·자막·가림·오디오) 및 선택 없음 시 활성 클립 폴백', () => {
  const project = createSampleProject();
  // 타임라인: intro [0, 2.5], clp_1 [2.5, 10.5], clp_2 [10.5, 14.5], clp_3 [14.5, 18.5], outro [18.5, 21.5]
  // sub_1: [4.0, 8.0], msk_1 on clp_1 (trimStart=2.0): local [3.0, 8.0] -> 타임라인 [3.5, 8.5], aud_1: [1.0, 9.0]

  // 1) 선택된 자막 내부(6.0초) -> inRange: true
  assert.deepEqual(
    resolveSplitTarget(project, { type: 'subtitle', id: 'sub_1' }, 6.0),
    { kind: 'subtitle', id: 'sub_1', inRange: true }
  );

  // 2) 선택된 자막 범위 밖/가장자리(4.05초, 12.0초) -> 엉뚱한 클립으로 폴백하지 않고 inRange: false 반환!
  assert.deepEqual(
    resolveSplitTarget(project, { type: 'subtitle', id: 'sub_1' }, 4.05),
    { kind: 'subtitle', id: 'sub_1', inRange: false }
  );
  assert.deepEqual(
    resolveSplitTarget(project, { type: 'subtitle', id: 'sub_1' }, 12.0),
    { kind: 'subtitle', id: 'sub_1', inRange: false }
  );

  // 3) 선택된 초상권 가림 영역: 내부(6.0초 -> local 5.5) vs 범위 밖(3.0초 -> local 2.5)
  assert.deepEqual(
    resolveSplitTarget(project, { type: 'mask', id: 'msk_1' }, 6.0),
    { kind: 'mask', id: 'msk_1', inRange: true }
  );
  assert.deepEqual(
    resolveSplitTarget(project, { type: 'mask', id: 'msk_1' }, 3.0),
    { kind: 'mask', id: 'msk_1', inRange: false }
  );

  // 4) 선택된 오디오 트랙: 내부(5.0초) vs 범위 밖(12.0초)
  assert.deepEqual(
    resolveSplitTarget(project, { type: 'audio', id: 'aud_1' }, 5.0),
    { kind: 'audio', id: 'aud_1', inRange: true }
  );
  assert.deepEqual(
    resolveSplitTarget(project, { type: 'audio', id: 'aud_1' }, 12.0),
    { kind: 'audio', id: 'aud_1', inRange: false }
  );

  // 5) 선택된 클립: 내부(12.0초) vs 범위 밖(5.0초)
  assert.deepEqual(
    resolveSplitTarget(project, { type: 'clip', id: 'clp_2' }, 12.0),
    { kind: 'clip', id: 'clp_2', inRange: true }
  );
  assert.deepEqual(
    resolveSplitTarget(project, { type: 'clip', id: 'clp_2' }, 5.0),
    { kind: 'clip', id: 'clp_2', inRange: false }
  );

  // 6) 미선택 상태에서 clp_2 내부(12.0초) -> 활성 클립 반환
  assert.deepEqual(
    resolveSplitTarget(project, { type: null, id: null }, 12.0),
    { kind: 'clip', id: 'clp_2', inRange: true }
  );

  // 7) 미선택 + 인트로(1.0초) / 아웃트로(20.0초) / 클립 경계 0.1초 이내(2.55초) -> null
  assert.equal(resolveSplitTarget(project, null, 1.0), null);
  assert.equal(resolveSplitTarget(project, null, 20.0), null);
  assert.equal(resolveSplitTarget(project, null, 2.55), null);
});

test('splitItem / splitSubtitle / splitMask / splitAudioTrack: 4개 트랙 개별 분할 검증', () => {
  const project = createSampleProject();

  // 1) 클립 개별 분할 (splitItem -> NKVideoState.splitClip 연동)
  const clipRes = splitItem(project, 'clip', 'clp_1', 6.5);
  assert.equal(clipRes.changed, true);
  assert.equal(clipRes.kind, 'clip');
  assert.equal(clipRes.leftId, 'clp_1');
  assert.ok(clipRes.rightId && clipRes.rightId !== 'clp_1');
  assert.equal(clipRes.project.clips.length, 4);
  assert.equal(clipRes.project.clips[0].trimEnd, 6.0);
  assert.equal(clipRes.project.clips[1].trimStart, 6.0);
  assert.equal(project.clips.length, 3); // 원본 불변

  // 2) 자막 개별 분할
  const subRes = splitItem(project, 'subtitle', 'sub_1', 6.25, () => 'sub_right');
  assert.equal(subRes.changed, true);
  assert.equal(subRes.kind, 'subtitle');
  assert.equal(subRes.leftId, 'sub_1');
  assert.equal(subRes.rightId, 'sub_right');
  assert.equal(subRes.project.subtitles.length, 2);
  assert.equal(subRes.project.subtitles[0].end, 6.25);
  assert.equal(subRes.project.subtitles[1].start, 6.25);
  assert.equal(project.subtitles.length, 1);

  // 3) 초상권 가림 영역 개별 분할 (클립은 분할되지 않고 경계 보간 키프레임 삽입)
  // clp_1: seg [2.5, 10.5], trimStart=2.0, speed=1.0 -> timeline 5.0초 = localTime 4.5초
  // msk_1: local [3.0, 8.0], kf (3.0 -> x:0.3, y:0.2), (6.0 -> x:0.4, y:0.25) -> 4.5초 보간값 x:0.35, y:0.225
  const maskRes = splitMask(project, 'msk_1', 5.0, () => 'msk_right');
  assert.equal(maskRes.changed, true);
  assert.equal(maskRes.leftId, 'msk_1');
  assert.equal(maskRes.rightId, 'msk_right');
  assert.equal(maskRes.project.clips.length, 3); // 클립 유지!
  assert.equal(maskRes.project.masks.length, 2);
  const lm = maskRes.project.masks[0];
  const rm = maskRes.project.masks[1];
  assert.equal(lm.localStart, 3.0);
  assert.equal(lm.localEnd, 4.5);
  assert.equal(rm.localStart, 4.5);
  assert.equal(rm.localEnd, 8.0);
  assert.equal(lm.keyframes[lm.keyframes.length - 1].t, 4.5);
  assert.equal(lm.keyframes[lm.keyframes.length - 1].x, 0.35);
  assert.equal(rm.keyframes[0].t, 4.5);
  assert.equal(rm.keyframes[0].y, 0.225);

  // 경계 0.1초 이내는 분할 거부
  assert.equal(splitMask(project, 'msk_1', 3.55).changed, false);

  // 4) 오디오 트랙 개별 분할 (일반 트랙 + 반복 loop 트랙 + sourceOffset 누적)
  const audRes = splitAudioTrack(project, 'aud_1', 4.5, () => 'aud_right');
  assert.equal(audRes.changed, true);
  assert.equal(audRes.leftId, 'aud_1');
  assert.equal(audRes.rightId, 'aud_right');
  assert.equal(audRes.project.audioTracks.length, 2);
  const la = audRes.project.audioTracks[0];
  const ra = audRes.project.audioTracks[1];
  assert.equal(la.start, 1.0);
  assert.equal(la.duration, 3.5);
  assert.equal(la.loop, false);
  assert.equal(la.fadeOut, 0);
  assert.equal(ra.start, 4.5);
  assert.equal(ra.duration, 4.5);
  assert.equal(ra.loop, false);
  assert.equal(ra.sourceOffset, 3.5);
  assert.equal(ra.fadeIn, 0);

  // 분할된 뒤쪽 오디오를 한 번 더 분할하면 sourceOffset 누적 (3.5 + 2.0 = 5.5)
  const audRes2 = splitItem(audRes.project, 'audio', 'aud_right', 6.5, () => 'aud_right2');
  assert.equal(audRes2.changed, true);
  assert.equal(audRes2.kind, 'audio');
  assert.equal(audRes2.project.audioTracks[2].sourceOffset, 5.5);

  // loop: true 오디오 트랙은 타임라인 전체 길이(21.5초) 기준으로 분할
  const loopProj = createSampleProject();
  loopProj.audioTracks[0].start = 0;
  loopProj.audioTracks[0].duration = 8.0;
  loopProj.audioTracks[0].loop = true;
  assert.deepEqual(resolveSplitTarget(loopProj, { type: 'audio', id: 'aud_1' }, 15.0), {
    kind: 'audio',
    id: 'aud_1',
    inRange: true,
  });
  const loopSplit = splitAudioTrack(loopProj, 'aud_1', 15.0, () => 'aud_loop_r');
  assert.equal(loopSplit.changed, true);
  assert.equal(loopSplit.project.audioTracks[0].duration, 15.0);
  assert.equal(loopSplit.project.audioTracks[0].loop, false);
  assert.equal(loopSplit.project.audioTracks[1].start, 15.0);
  assert.equal(loopSplit.project.audioTracks[1].duration, 6.5);
  assert.equal(loopSplit.project.audioTracks[1].sourceOffset, 15.0);
});

// -----------------------------------------------------------------------------
// 4-2. 4개 트랙 인접 항목 합치기 (findMergeCandidate + mergeAdjacentItem)
// -----------------------------------------------------------------------------
test('findMergeCandidate & mergeAdjacentItem: 클립 분할→합치기 시 마스크 복원 및 4종 병합 검증', () => {
  const project = createSampleProject();

  // 1) 영상 클립 분할 후 합치기: 클립 길이 복원 + 분할되었던 마스크 자동 재병합!
  // clp_1 [2.5, 10.5] 위에 msk_1 (local [3.0, 8.0])이 걸린 상태에서 6.5초(local 6.0초)로 분할
  const splitClipRes = splitItem(project, 'clip', 'clp_1', 6.5);
  assert.equal(splitClipRes.project.clips.length, 4);
  assert.equal(splitClipRes.project.masks.length, 2); // msk_1이 좌/우 클립으로 쪼개짐

  const clipCand = findMergeCandidate(splitClipRes.project, { type: 'clip', id: 'clp_1' });
  assert.deepEqual(clipCand, {
    type: 'clip',
    leftId: 'clp_1',
    rightId: splitClipRes.rightId,
    targetId: splitClipRes.rightId,
    direction: 'next',
  });

  // 우측 클립을 선택한 상태에서 합치기(이전 클립 자동 탐색)도 동일하게 병합
  const clipMerge = mergeAdjacentItem(splitClipRes.project, 'clip', splitClipRes.rightId);
  assert.equal(clipMerge.changed, true);
  assert.equal(clipMerge.kind, 'clip');
  assert.equal(clipMerge.mergedId, 'clp_1');
  assert.equal(clipMerge.removedId, splitClipRes.rightId);
  assert.equal(clipMerge.project.clips.length, 3);
  assert.equal(clipMerge.project.clips[0].trimStart, 2.0);
  assert.equal(clipMerge.project.clips[0].trimEnd, 10.0);
  assert.equal(clipMerge.project.clips[0].duration, 8.0);
  // 쪼개졌던 마스크가 하나의 연속 마스크로 복원되고 중복 키프레임 제거!
  assert.equal(clipMerge.project.masks.length, 1);
  assert.equal(clipMerge.project.masks[0].clipId, 'clp_1');
  assert.equal(clipMerge.project.masks[0].localStart, 3.0);
  assert.equal(clipMerge.project.masks[0].localEnd, 8.0);
  assert.equal(clipMerge.project.masks[0].keyframes.length, 2);

  // 다른 원본(assetId) 인접 클립끼리는 병합 불가
  assert.equal(findMergeCandidate(project, { type: 'clip', id: 'clp_1' }), null);
  assert.equal(mergeAdjacentItem(project, 'clip', 'clp_1').changed, false);

  // 사진 클립 분할 후 합치기: duration 합산
  const imgSplit = splitItem(project, 'clip', 'clp_3', 16.5);
  assert.equal(imgSplit.changed, true);
  const imgMerge = mergeAdjacentItem(imgSplit.project, 'clip', 'clp_3');
  assert.equal(imgMerge.changed, true);
  assert.equal(imgMerge.project.clips[2].trimStart, 0);
  assert.equal(imgMerge.project.clips[2].duration, 4.0);
  assert.equal(imgMerge.project.clips[2].trimEnd, 4.0);

  // 2) 자막 합치기: 동일 텍스트 중복 제거 vs 다른 텍스트 줄바꿈 연결
  const subSplit = splitItem(project, 'subtitle', 'sub_1', 6.0, () => 'sub_2');
  const subMergeSame = mergeAdjacentItem(subSplit.project, 'subtitle', 'sub_1');
  assert.equal(subMergeSame.changed, true);
  assert.equal(subMergeSame.project.subtitles.length, 1);
  assert.equal(subMergeSame.project.subtitles[0].start, 4.0);
  assert.equal(subMergeSame.project.subtitles[0].end, 8.0);
  assert.equal(subMergeSame.project.subtitles[0].text, '원어민 선생님과 즐거운 시간');

  const diffSubProj = createSampleProject();
  diffSubProj.subtitles.push({ id: 'sub_next', text: '다음 자막입니다', start: 8.0, end: 11.0, x: 0.5, y: 0.85 });
  const subMergeDiff = mergeAdjacentItem(diffSubProj, 'subtitle', 'sub_1');
  assert.equal(subMergeDiff.changed, true);
  assert.equal(subMergeDiff.project.subtitles[0].text, '원어민 선생님과 즐거운 시간\n다음 자막입니다');
  assert.equal(subMergeDiff.project.subtitles[0].end, 11.0);

  // 3) 초상권 가림 영역 합치기: 같은 clipId 병합 + 0.05s 중복 키프레임 정리
  const maskSplit = splitMask(project, 'msk_1', 5.0, () => 'msk_2');
  const maskMerge = mergeAdjacentItem(maskSplit.project, 'mask', 'msk_1');
  assert.equal(maskMerge.changed, true);
  assert.equal(maskMerge.project.masks.length, 1);
  assert.equal(maskMerge.project.masks[0].localStart, 3.0);
  assert.equal(maskMerge.project.masks[0].localEnd, 8.0);
  assert.equal(maskMerge.project.masks[0].keyframes.length, 3); // 3.0, 4.5(중복 1개만), 6.0

  // 다른 clipId 마스크와는 병합 불가
  const diffClipMaskProj = createSampleProject();
  diffClipMaskProj.masks.push({
    id: 'msk_other',
    clipId: 'clp_2',
    mode: 'mosaic',
    localStart: 0,
    localEnd: 4,
    keyframes: [{ t: 0, x: 0.2, y: 0.2, w: 0.2, h: 0.2 }],
  });
  assert.equal(findMergeCandidate(diffClipMaskProj, { type: 'mask', id: 'msk_1' }), null);

  // 4) 오디오 트랙 합치기: 같은 소스만 병합 + sourceOffset/fadeIn/fadeOut/loop 복원
  const audProj = createSampleProject();
  audProj.audioTracks[0].fadeIn = 0.8;
  audProj.audioTracks[0].fadeOut = 1.2;
  const audSplit = splitAudioTrack(audProj, 'aud_1', 4.5, () => 'aud_2');
  const audMerge = mergeAdjacentItem(audSplit.project, 'audio', 'aud_1');
  assert.equal(audMerge.changed, true);
  assert.equal(audMerge.project.audioTracks.length, 1);
  assert.equal(audMerge.project.audioTracks[0].start, 1.0);
  assert.equal(audMerge.project.audioTracks[0].duration, 8.0);
  assert.equal(audMerge.project.audioTracks[0].sourceOffset, 0);
  assert.equal(audMerge.project.audioTracks[0].fadeIn, 0.8);
  assert.equal(audMerge.project.audioTracks[0].fadeOut, 1.2);

  // 다른 프리셋 오디오 트랙과는 병합 불가
  const diffAudProj = createSampleProject();
  diffAudProj.audioTracks.push({
    id: 'aud_other',
    role: 'bgm',
    sourceType: 'builtin',
    presetId: 'warm-piano',
    start: 9.0,
    duration: 5.0,
  });
  assert.equal(findMergeCandidate(diffAudProj, { type: 'audio', id: 'aud_1' }), null);
});

// -----------------------------------------------------------------------------
// 5. 클립 경계 점프 (findCutJumpTime)
// -----------------------------------------------------------------------------
test('findCutJumpTime: 모든 세그먼트 경계([ / ]) 및 0.02초 히스테리시스 동작', () => {
  const project = createSampleProject();
  // 경계 목록: [0, 2.5, 10.5, 14.5, 18.5, 21.5]
  const tl = computeTimeline(project);
  assert.equal(tl.totalDuration, 21.5);

  assert.equal(findCutJumpTime(project, 6.0, 'prev'), 2.5);
  assert.equal(findCutJumpTime(project, 6.0, 'next'), 10.5);

  // 정확히 경계(10.5)에 있을 때 이전/다음으로 넘어가기
  assert.equal(findCutJumpTime(project, 10.5, 'prev'), 2.5);
  assert.equal(findCutJumpTime(project, 10.5, 'next'), 14.5);

  // 경계에서 0.01초 지난 위치(10.51)에서 prev 시 10.5에 걸리지 않고 2.5로 이동
  assert.equal(findCutJumpTime(project, 10.51, 'prev'), 2.5);
  assert.equal(findCutJumpTime(project, 10.49, 'next'), 14.5);

  // 양 끝 클램핑
  assert.equal(findCutJumpTime(project, 0, 'prev'), 0);
  assert.equal(findCutJumpTime(project, 21.5, 'next'), 21.5);

  // 빈 프로젝트 안전성
  const empty = createEmptyProject({
    brand: { intro: { enabled: false, duration: 0 }, outro: { enabled: false, duration: 0 } },
  });
  assert.equal(findCutJumpTime(empty, 0, 'prev'), 0);
  assert.equal(findCutJumpTime(empty, 0, 'next'), 0);
});

// -----------------------------------------------------------------------------
// 6. 시작/끝 트림 (applyTrimInOut: subtitle / clip / mask / audio)
// -----------------------------------------------------------------------------
test('applyTrimInOut: 자막 In/Out 트림 및 0.1초 최소 길이 클램프', () => {
  const project = createSampleProject();

  const resIn = applyTrimInOut(project, { type: 'subtitle', id: 'sub_1' }, 5.2, 'in');
  assert.equal(resIn.changed, true);
  assert.equal(resIn.project.subtitles[0].start, 5.2);
  assert.equal(resIn.project.subtitles[0].end, 8.0);
  assert.equal(project.subtitles[0].start, 4.0); // 원본 불변

  // 끝 시점 너머로 In 요청 시 end - 0.1로 클램프
  const resInClamp = applyTrimInOut(project, { type: 'subtitle', id: 'sub_1' }, 9.5, 'in');
  assert.equal(resInClamp.changed, true);
  assert.equal(resInClamp.project.subtitles[0].start, 7.9);

  const resOut = applyTrimInOut(project, { type: 'subtitle', id: 'sub_1' }, 6.5, 'out');
  assert.equal(resOut.changed, true);
  assert.equal(resOut.project.subtitles[0].end, 6.5);

  // 시작 시점 이전으로 Out 요청 시 start + 0.1로 클램프
  const resOutClamp = applyTrimInOut(project, { type: 'subtitle', id: 'sub_1' }, 1.0, 'out');
  assert.equal(resOutClamp.changed, true);
  assert.equal(resOutClamp.project.subtitles[0].end, 4.1);
});

test('applyTrimInOut: 클립 In/Out 트림 (배속 로컬 시각 변환 및 assetDuration 범위 준수)', () => {
  const project = createSampleProject();
  // clp_1: seg [2.5, 10.5], trim [2.0, 10.0], speed 1.0, assetDuration 15.0
  const r1 = applyTrimInOut(project, { type: 'clip', id: 'clp_1' }, 4.5, 'in');
  assert.equal(r1.changed, true);
  // localTime = 2.0 + (4.5 - 2.5) * 1.0 = 4.0
  assert.equal(r1.project.clips[0].trimStart, 4.0);
  assert.equal(r1.project.clips[0].trimEnd, 10.0);
  assert.equal(r1.project.clips[0].duration, 6.0);

  // clp_2: seg [10.5, 14.5], trim [0.0, 8.0], speed 2.0, assetDuration 10.0
  // currentTime = 13.0 -> localTime = 0 + (13.0 - 10.5) * 2.0 = 5.0
  const r2 = applyTrimInOut(project, { type: 'clip', id: 'clp_2' }, 13.0, 'out');
  assert.equal(r2.changed, true);
  assert.equal(r2.project.clips[1].trimStart, 0.0);
  assert.equal(r2.project.clips[1].trimEnd, 5.0);
  assert.equal(r2.project.clips[1].duration, 5.0);

  // assetDuration(10.0)을 초과하는 Out 요청은 10.0으로 클램프
  const r3 = applyTrimInOut(project, { type: 'clip', id: 'clp_2' }, 30.0, 'out');
  assert.equal(r3.changed, true);
  assert.equal(r3.project.clips[1].trimEnd, 10.0);
});

test('applyTrimInOut: 초상권 마스크 및 오디오 트랙 In/Out 트림', () => {
  const project = createSampleProject();
  // msk_1 on clp_1 (seg [2.5, 10.5], trim [2.0, 10.0], speed 1.0), mask local [3.0, 8.0]
  // currentTime = 5.5 -> localTime = 2.0 + (5.5 - 2.5) = 5.0
  const rmIn = applyTrimInOut(project, { type: 'mask', id: 'msk_1' }, 5.5, 'in');
  assert.equal(rmIn.changed, true);
  assert.equal(rmIn.project.masks[0].localStart, 5.0);
  assert.equal(rmIn.project.masks[0].localEnd, 8.0);

  const rmOut = applyTrimInOut(project, { type: 'mask', id: 'msk_1' }, 7.0, 'out');
  assert.equal(rmOut.changed, true);
  assert.equal(rmOut.project.masks[0].localEnd, 6.5);

  // aud_1: start 1.0, duration 8.0 (end 9.0)
  const raIn = applyTrimInOut(project, { type: 'audio', id: 'aud_1' }, 3.0, 'in');
  assert.equal(raIn.changed, true);
  assert.equal(raIn.project.audioTracks[0].start, 3.0);
  assert.equal(raIn.project.audioTracks[0].duration, 6.0);

  const raOut = applyTrimInOut(project, { type: 'audio', id: 'aud_1' }, 5.5, 'out');
  assert.equal(raOut.changed, true);
  assert.equal(raOut.project.audioTracks[0].start, 1.0);
  assert.equal(raOut.project.audioTracks[0].duration, 4.5);

  // 선택 없음 처리
  const noneRes = applyTrimInOut(project, { type: null, id: null }, 3.0, 'in');
  assert.equal(noneRes.changed, false);
});

// -----------------------------------------------------------------------------
// 7. 복사 / 붙여넣기 (createClipboardPayload & cloneItemForPaste)
// -----------------------------------------------------------------------------
test('cloneItemForPaste: 자막 · 초상권(대상 클립 재바인딩) · 오디오 붙여넣기 및 비클립 차단', () => {
  const project = createSampleProject();

  // 1) 자막 복사 & 12.0초에 붙여넣기 (원래 길이 4.0초 유지 -> 12.0 ~ 16.0)
  const copiedSub = createClipboardPayload(project, { type: 'subtitle', id: 'sub_1' });
  assert.equal(copiedSub.type, 'subtitle');
  const pasteSub = cloneItemForPaste(copiedSub, 12.0, project, () => 'sub_pasted');
  assert.equal(pasteSub.type, 'subtitle');
  assert.equal(pasteSub.id, 'sub_pasted');
  assert.equal(pasteSub.project.subtitles.length, 2);
  assert.equal(pasteSub.project.subtitles[1].start, 12.0);
  assert.equal(pasteSub.project.subtitles[1].end, 16.0);
  assert.equal(pasteSub.project.subtitles[1].text, '원어민 선생님과 즐거운 시간');

  // 2) 초상권 마스크 복사 -> clp_2 구간(11.5초, 2x 배속 -> localTime = 2.0)에 붙여넣기
  const copiedMask = createClipboardPayload(project, { type: 'mask', id: 'msk_1' });
  const pasteMask = cloneItemForPaste(copiedMask, 11.5, project, () => 'msk_pasted');
  assert.equal(pasteMask.type, 'mask');
  assert.equal(pasteMask.id, 'msk_pasted');
  const pastedM = pasteMask.project.masks.find((m) => m.id === 'msk_pasted');
  assert.ok(pastedM);
  assert.equal(pastedM.clipId, 'clp_2'); // 활성 클립 clp_2로 재바인딩!
  assert.equal(pastedM.localStart, 2.0);
  assert.equal(pastedM.localEnd, 7.0); // 원래 길이 5.0초 유지 (trimEnd=8.0 범위 내)
  assert.equal(pastedM.keyframes.length, 2);
  assert.equal(pastedM.keyframes[0].t, 2.0);
  assert.equal(pastedM.keyframes[1].t, 5.0);

  // 3) 초상권 마스크를 인트로(1.0초)에 붙여넣으면 거부
  const pasteMaskOnIntro = cloneItemForPaste(copiedMask, 1.0, project, () => 'msk_fail');
  assert.equal(pasteMaskOnIntro.type, null);
  assert.ok(typeof pasteMaskOnIntro.error === 'string' && pasteMaskOnIntro.error.length > 0);
  assert.equal(pasteMaskOnIntro.project.masks.length, 1);

  // 4) 오디오 복사 & 10.0초에 붙여넣기
  const copiedAudio = createClipboardPayload(project, { type: 'audio', id: 'aud_1' });
  const pasteAudio = cloneItemForPaste(copiedAudio, 10.0, project, () => 'aud_pasted');
  assert.equal(pasteAudio.type, 'audio');
  assert.equal(pasteAudio.id, 'aud_pasted');
  assert.equal(pasteAudio.project.audioTracks.length, 2);
  assert.equal(pasteAudio.project.audioTracks[1].start, 10.0);
  assert.equal(pasteAudio.project.audioTracks[1].duration, 8.0);

  // 5) 빈 클립보드 붙여넣기
  const pasteEmpty = cloneItemForPaste(null, 5.0, project);
  assert.equal(pasteEmpty.type, null);
  assert.ok(pasteEmpty.error);
});

// -----------------------------------------------------------------------------
// 8. 음소거 토글 · 클립 순서 이동 · 전체 맞춤 줌
// -----------------------------------------------------------------------------
test('toggleSelectionMute & moveClipOrder & computeFitZoomPxPerSec', () => {
  const project = createSampleProject();

  // 영상 클립 음소거 토글
  const m1 = toggleSelectionMute(project, { type: 'clip', id: 'clp_1' });
  assert.equal(m1.changed, true);
  assert.equal(m1.muted, true);
  assert.equal(m1.project.clips[0].muted, true);

  // 사진 클립은 음소거 토글 불가
  const mImg = toggleSelectionMute(project, { type: 'clip', id: 'clp_3' });
  assert.equal(mImg.changed, false);

  // 오디오 트랙 음소거 토글
  const mAud = toggleSelectionMute(project, { type: 'audio', id: 'aud_1' });
  assert.equal(mAud.changed, true);
  assert.equal(mAud.muted, true);
  assert.equal(mAud.project.audioTracks[0].muted, true);

  // 클립 순서 이동
  const mvNext = moveClipOrder(project, 'clp_1', 'next');
  assert.equal(mvNext.changed, true);
  assert.deepEqual(mvNext.project.clips.map((c) => c.id), ['clp_2', 'clp_1', 'clp_3']);

  const mvPrev = moveClipOrder(project, 'clp_2', 'prev');
  assert.equal(mvPrev.changed, true);
  assert.deepEqual(mvPrev.project.clips.map((c) => c.id), ['clp_2', 'clp_1', 'clp_3']);

  // 맨 앞/뒤 경계에서 이동 불가
  assert.equal(moveClipOrder(project, 'clp_1', 'prev').changed, false);
  assert.equal(moveClipOrder(project, 'clp_3', 'next').changed, false);

  // 전체 맞춤 줌 계산 ([5, 240] 클램프 — 1~5분 긴 영상 포함)
  const midZoom = computeFitZoomPxPerSec(15, 1000);
  assert.ok(midZoom >= 5 && midZoom <= 240);
  const longZoom = computeFitZoomPxPerSec(120, 1000);
  assert.ok(longZoom >= 5 && longZoom < 20);
  assert.equal(computeFitZoomPxPerSec(300, 1000), 5);
  assert.equal(computeFitZoomPxPerSec(1, 1000), 240);
  assert.equal(computeFitZoomPxPerSec(0, 1000), 60);
  assert.equal(computeFitZoomPxPerSec(10, 0), 60);
});

// -----------------------------------------------------------------------------
// 9. 다중 선택 (Ctrl+A, 다중 병합, 다중 삭제, 다중 음소거)
// -----------------------------------------------------------------------------
test('다중 선택: Ctrl+A 매칭 및 다중 선택 병합·삭제·음소거', () => {
  // Ctrl+A / Cmd+A (한글 IME 포함)
  assert.deepEqual(
    matchShortcut({ code: 'KeyA', key: 'ㅁ', ctrlKey: true }, { isTyping: false, anyModalOpen: false }),
    { action: 'selectAll', payload: null, preventDefault: true }
  );
  assert.deepEqual(
    matchShortcut({ code: 'KeyA', key: 'a', metaKey: true }, { isTyping: false, anyModalOpen: false }),
    { action: 'selectAll', payload: null, preventDefault: true }
  );
  assert.equal(
    matchShortcut({ code: 'KeyA', key: 'a', ctrlKey: true }, { isTyping: true, anyModalOpen: false }),
    null
  );

  const project = createSampleProject();
  project.subtitles.push(
    { id: 'sub_2', text: '두 번째 자막', start: 8.2, end: 10.0 },
    { id: 'sub_3', text: '두 번째 자막', start: 10.2, end: 12.0 }
  );
  project.masks.push({
    id: 'msk_2',
    clipId: 'clp_1',
    mode: 'mosaic',
    shape: 'ellipse',
    localStart: 8.0,
    localEnd: 10.0,
    keyframes: [{ t: 9.0, x: 0.4, y: 0.3, w: 0.2, h: 0.2 }],
  });

  // 서로 다른 타입 혼합 시 병합 불가
  const mixedCheck = canMergeSelectedItems(project, [
    { type: 'subtitle', id: 'sub_1' },
    { type: 'mask', id: 'msk_1' },
  ]);
  assert.equal(mixedCheck.ok, false);

  // 자막 3개 다중 선택 병합 (중복 문구 제거 + 시간 범위 통합)
  const subMerge = mergeSelectedItems(project, [
    { type: 'subtitle', id: 'sub_3' },
    { type: 'subtitle', id: 'sub_1' },
    { type: 'subtitle', id: 'sub_2' },
  ]);
  assert.equal(subMerge.changed, true);
  assert.equal(subMerge.mergedId, 'sub_1');
  assert.equal(subMerge.project.subtitles.length, 1);
  assert.equal(subMerge.project.subtitles[0].start, 4.0);
  assert.equal(subMerge.project.subtitles[0].end, 12.0);
  assert.equal(subMerge.project.subtitles[0].text, '원어민 선생님과 즐거운 시간\n두 번째 자막');

  // 같은 클립의 마스크 2개 다중 선택 병합
  const maskMerge = mergeSelectedItems(project, [
    { type: 'mask', id: 'msk_1' },
    { type: 'mask', id: 'msk_2' },
  ]);
  assert.equal(maskMerge.changed, true);
  assert.equal(maskMerge.project.masks.length, 1);
  assert.equal(maskMerge.project.masks[0].localStart, 3.0);
  assert.equal(maskMerge.project.masks[0].localEnd, 10.0);
  assert.equal(maskMerge.project.masks[0].keyframes.length, 3);

  // 다중 음소거 토글 (clp_1 + aud_1 일괄 음소거 -> 일괄 해제)
  const multiMuteOn = toggleMultiMute(project, [
    { type: 'clip', id: 'clp_1' },
    { type: 'audio', id: 'aud_1' },
  ]);
  assert.equal(multiMuteOn.changed, true);
  assert.equal(multiMuteOn.muted, true);
  assert.equal(multiMuteOn.count, 2);
  assert.equal(multiMuteOn.project.clips[0].muted, true);
  assert.equal(multiMuteOn.project.audioTracks[0].muted, true);

  const multiMuteOff = toggleMultiMute(multiMuteOn.project, [
    { type: 'clip', id: 'clp_1' },
    { type: 'audio', id: 'aud_1' },
  ]);
  assert.equal(multiMuteOff.changed, true);
  assert.equal(multiMuteOff.muted, false);

  // 다중 삭제 (자막 2개 + 마스크 1개 일괄 삭제)
  const delRes = deleteSelectedItems(project, [
    { type: 'subtitle', id: 'sub_1' },
    { type: 'subtitle', id: 'sub_2' },
    { type: 'mask', id: 'msk_2' },
  ]);
  assert.equal(delRes.deletedCount, 3);
  assert.equal(delRes.project.subtitles.length, 1);
  assert.equal(delRes.project.masks.length, 1);
});

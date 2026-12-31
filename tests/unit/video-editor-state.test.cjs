'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const stateApi = require('../../video-editor-state.js');

const {
  BRAND_TEMPLATES,
  createEmptyProject,
  createStore,
  computeTimeline,
  splitClip,
  setClipSpeed,
  applyBrandTemplate,
  setAspect,
  computeMediaDrawRect,
  evaluateMaskAt,
  projectMaskToCanvas,
  unprojectCanvasToMask,
  extractYoutubeId,
  mergePostVideoUrl,
} = stateApi;

test('BRAND_TEMPLATES: 4종 브랜드 프리셋 및 뉴키즈 기본 토큰 제공', () => {
  assert.deepEqual(Object.keys(BRAND_TEMPLATES).sort(), ['culture', 'edu', 'play', 'season']);
  assert.equal(BRAND_TEMPLATES.culture.badge, '원어민 행사');
  assert.equal(BRAND_TEMPLATES.culture.subtitle, '원어민 선생님과 함께하는 특별한 하루');
  assert.equal(BRAND_TEMPLATES.culture.bgColor, '#fbf6ee');
  assert.equal(BRAND_TEMPLATES.culture.primaryColor, '#172451');
  assert.equal(BRAND_TEMPLATES.culture.accentColor, '#b85a17');
  assert.match(BRAND_TEMPLATES.culture.titleFont, /Jua/);
  assert.match(BRAND_TEMPLATES.culture.bodyFont, /Pretendard/);

  assert.equal(BRAND_TEMPLATES.season.badge, '시즌 테마 행사');
  assert.equal(BRAND_TEMPLATES.play.badge, '놀이행사');
  assert.equal(BRAND_TEMPLATES.edu.badge, '교재소개');
  assert.equal(BRAND_TEMPLATES.edu.primaryColor, '#1a3c6e');
});

test('createEmptyProject: 스펙 5.3 기본 스키마 및 Node 환경 CONFIG 폴백', () => {
  const project = createEmptyProject({ name: '마술사 체험 홍보영상' });
  assert.equal(project.version, 1);
  assert.ok(project.id.startsWith('proj_'));
  assert.equal(project.name, '마술사 체험 홍보영상');
  assert.deepEqual(project.settings, {
    aspect: '16:9',
    width: 1920,
    height: 1080,
    fps: 30,
    quality: '1080p',
  });
  assert.equal(project.linkedPost, null);
  assert.equal(project.brand.templateKey, 'culture');
  assert.equal(project.brand.showWatermark, true);
  assert.equal(project.brand.watermarkPosition, 'top-right');
  assert.equal(project.brand.watermarkOpacity, 0.85);
  assert.equal(project.brand.intro.enabled, true);
  assert.equal(project.brand.intro.duration, 2.5);
  assert.equal(project.brand.outro.enabled, true);
  assert.equal(project.brand.outro.duration, 3.0);
  assert.match(project.brand.outro.phone, /010-2333-2563/);
  assert.deepEqual(project.assets, []);
  assert.deepEqual(project.clips, []);
  assert.deepEqual(project.subtitles, []);
  assert.deepEqual(project.masks, []);
  assert.deepEqual(project.audioTracks, []);
});

test('computeTimeline: 인트로 + 배속 클립 + 일반 클립 + 아웃트로 비중첩 타임라인 계산', () => {
  const project = createEmptyProject({
    clips: [
      {
        id: 'clp_1',
        assetId: 'ast_1',
        kind: 'video',
        trimStart: 0,
        trimEnd: 10,
        duration: 10,
        speed: 2.0,
        volume: 0.6,
        muted: true,
        fitMode: 'blur-bg',
        color: { brightness: 100, contrast: 100, sharpness: 0 },
        transitionIn: { type: 'fade', duration: 0.5 },
      },
      {
        id: 'clp_2',
        assetId: 'ast_2',
        kind: 'image',
        trimStart: 0,
        trimEnd: 4,
        duration: 4,
        speed: 1.0,
        volume: 0,
        muted: true,
        fitMode: 'blur-bg',
        color: { brightness: 100, contrast: 100, sharpness: 0 },
        transitionIn: { type: 'none', duration: 0 },
      },
    ],
  });

  const tl = computeTimeline(project);
  assert.equal(tl.totalDuration, 14.5);
  assert.equal(tl.segments.length, 4);

  assert.deepEqual(tl.segments[0], {
    id: 'seg_intro',
    kind: 'intro',
    start: 0,
    end: 2.5,
    duration: 2.5,
    speed: 1,
    transitionIn: { type: 'none', duration: 0 },
  });
  assert.deepEqual(tl.segments[1], {
    id: 'seg_clp_1',
    kind: 'clip',
    clipId: 'clp_1',
    start: 2.5,
    end: 7.5,
    duration: 5.0,
    speed: 2.0,
    transitionIn: { type: 'fade', duration: 0.5 },
  });
  assert.deepEqual(tl.segments[2], {
    id: 'seg_clp_2',
    kind: 'clip',
    clipId: 'clp_2',
    start: 7.5,
    end: 11.5,
    duration: 4.0,
    speed: 1.0,
    transitionIn: { type: 'none', duration: 0 },
  });
  assert.deepEqual(tl.segments[3], {
    id: 'seg_outro',
    kind: 'outro',
    start: 11.5,
    end: 14.5,
    duration: 3.0,
    speed: 1,
    transitionIn: { type: 'none', duration: 0 },
  });

  // 최소 0.1초 길이 가드
  const tinyProject = createEmptyProject({
    brand: { intro: { enabled: false }, outro: { enabled: false } },
    clips: [
      { id: 'clp_tiny', assetId: 'ast_1', kind: 'video', trimStart: 1.0, trimEnd: 1.02, speed: 2.0 },
    ],
  });
  const tinyTl = computeTimeline(tinyProject);
  assert.equal(tinyTl.segments[0].duration, 0.1);
  assert.equal(tinyTl.totalDuration, 0.1);
});

test('splitClip + 클립 고정 masks: 0.5s~5.0s 걸친 마스크가 localTime=2.0s 분할 시 보간 경계 키프레임으로 정확히 분할', () => {
  const project = createEmptyProject({
    brand: { intro: { enabled: true, duration: 2.5 }, outro: { enabled: false } },
    clips: [
      {
        id: 'clp_1',
        assetId: 'ast_1',
        kind: 'video',
        trimStart: 0.0,
        trimEnd: 6.0,
        duration: 6.0,
        speed: 1.0,
        volume: 0.8,
        muted: false,
        fitMode: 'blur-bg',
        color: { brightness: 100, contrast: 100, sharpness: 0 },
        transitionIn: { type: 'fade', duration: 0.5 },
      },
    ],
    masks: [
      {
        id: 'msk_span',
        clipId: 'clp_1',
        localStart: 0.5,
        localEnd: 5.0,
        mode: 'mosaic',
        shape: 'ellipse',
        strength: 16,
        keyframes: [
          { t: 0.5, x: 0.2, y: 0.3, w: 0.1, h: 0.1 },
          { t: 5.0, x: 0.65, y: 0.75, w: 0.1, h: 0.1 },
        ],
      },
      {
        id: 'msk_left_only',
        clipId: 'clp_1',
        localStart: 0.2,
        localEnd: 1.5,
        mode: 'blur',
        shape: 'rect',
        strength: 12,
        keyframes: [{ t: 0.2, x: 0.1, y: 0.1, w: 0.2, h: 0.2 }],
      },
      {
        id: 'msk_right_only',
        clipId: 'clp_1',
        localStart: 3.0,
        localEnd: 5.5,
        mode: 'sticker',
        shape: 'ellipse',
        sticker: '😊',
        keyframes: [{ t: 3.0, x: 0.5, y: 0.5, w: 0.15, h: 0.15 }],
      },
    ],
  });

  // 인트로 2.5s + 클립 로컬 2.0s => 타임라인 4.5s
  const splitProject = splitClip(project, 'clp_1', 4.5);
  assert.equal(splitProject.clips.length, 2);

  const [leftClip, rightClip] = splitProject.clips;
  assert.equal(leftClip.id, 'clp_1');
  assert.equal(leftClip.trimStart, 0.0);
  assert.equal(leftClip.trimEnd, 2.0);
  assert.equal(rightClip.trimStart, 2.0);
  assert.equal(rightClip.trimEnd, 6.0);
  assert.notEqual(rightClip.id, leftClip.id);
  assert.deepEqual(leftClip.transitionIn, { type: 'fade', duration: 0.5 });
  assert.deepEqual(rightClip.transitionIn, { type: 'none', duration: 0 });

  const leftSpanMask = splitProject.masks.find((m) => m.id === 'msk_span');
  const rightSpanMask = splitProject.masks.find(
    (m) => m.clipId === rightClip.id && m.mode === 'mosaic'
  );
  assert.ok(leftSpanMask, '앞 클립에 분할된 마스크가 있어야 함');
  assert.ok(rightSpanMask, '뒤 클립에 복제된 마스크가 있어야 함');
  assert.equal(leftSpanMask.localStart, 0.5);
  assert.equal(leftSpanMask.localEnd, 2.0);
  assert.equal(rightSpanMask.localStart, 2.0);
  assert.equal(rightSpanMask.localEnd, 5.0);

  // 보간 비율: (2.0 - 0.5) / (5.0 - 0.5) = 1.5 / 4.5 = 1/3
  // expected x = 0.2 + (0.65 - 0.2) * (1/3) = 0.35
  // expected y = 0.3 + (0.75 - 0.3) * (1/3) = 0.45
  const leftBoundaryEval = evaluateMaskAt(leftSpanMask, 2.0);
  const rightBoundaryEval = evaluateMaskAt(rightSpanMask, 2.0);
  assert.ok(Math.abs(leftBoundaryEval.x - 0.35) < 1e-6);
  assert.ok(Math.abs(leftBoundaryEval.y - 0.45) < 1e-6);
  assert.ok(Math.abs(rightBoundaryEval.x - 0.35) < 1e-6);
  assert.ok(Math.abs(rightBoundaryEval.y - 0.45) < 1e-6);

  // 범위 밖 마스크는 null
  assert.equal(evaluateMaskAt(leftSpanMask, 2.01), null);
  assert.equal(evaluateMaskAt(rightSpanMask, 1.99), null);

  // 앞/뒤 전용 마스크 소속 검증
  const leftOnly = splitProject.masks.find((m) => m.id === 'msk_left_only');
  const rightOnly = splitProject.masks.find((m) => m.id === 'msk_right_only');
  assert.equal(leftOnly.clipId, leftClip.id);
  assert.equal(rightOnly.clipId, rightClip.id);

  // 경계 0.1초 미만 지점은 분할하지 않음
  const unchanged = splitClip(project, 'clp_1', 2.55);
  assert.equal(unchanged.clips.length, 1);
});

test('computeMediaDrawRect + projectMaskToCanvas / unprojectCanvasToMask: 세로 영상 투영·역투영 오차 1e-4 이내', () => {
  const normRect = { x: 0.42, y: 0.38, w: 0.16, h: 0.14 };
  const srcW = 1080;
  const srcH = 1920;

  // 1) 16:9 (1920x1080) blur-bg
  const rect16Blur = computeMediaDrawRect(srcW, srcH, 1920, 1080, 'blur-bg');
  assert.ok(Math.abs(rect16Blur.dx - 656.25) < 1e-4);
  assert.ok(Math.abs(rect16Blur.dw - 607.5) < 1e-4);
  assert.equal(rect16Blur.dy, 0);
  assert.equal(rect16Blur.dh, 1080);

  const canvas16Blur = projectMaskToCanvas(normRect, rect16Blur, srcW, srcH);
  assert.ok(canvas16Blur.x >= rect16Blur.dx && canvas16Blur.x + canvas16Blur.w <= rect16Blur.dx + rect16Blur.dw);
  const back16Blur = unprojectCanvasToMask(canvas16Blur, rect16Blur, srcW, srcH);
  for (const k of ['x', 'y', 'w', 'h']) {
    assert.ok(Math.abs(back16Blur[k] - normRect[k]) < 1e-4);
  }

  // 2) 9:16 (1080x1920) blur-bg
  const rect9Blur = computeMediaDrawRect(srcW, srcH, 1080, 1920, 'blur-bg');
  assert.equal(rect9Blur.dx, 0);
  assert.equal(rect9Blur.dw, 1080);
  const canvas9Blur = projectMaskToCanvas(normRect, rect9Blur, srcW, srcH);
  const back9Blur = unprojectCanvasToMask(canvas9Blur, rect9Blur, srcW, srcH);
  for (const k of ['x', 'y', 'w', 'h']) {
    assert.ok(Math.abs(back9Blur[k] - normRect[k]) < 1e-4);
  }

  // 3) 16:9 (1920x1080) cover
  const rect16Cover = computeMediaDrawRect(srcW, srcH, 1920, 1080, 'cover');
  assert.equal(rect16Cover.dx, 0);
  assert.equal(rect16Cover.dy, 0);
  assert.equal(rect16Cover.dw, 1920);
  assert.equal(rect16Cover.dh, 1080);
  assert.equal(rect16Cover.sx, 0);
  assert.equal(rect16Cover.sw, 1080);
  assert.ok(Math.abs(rect16Cover.sh - 607.5) < 1e-4);
  assert.ok(Math.abs(rect16Cover.sy - 656.25) < 1e-4);

  const canvas16Cover = projectMaskToCanvas(normRect, rect16Cover, srcW, srcH);
  const back16Cover = unprojectCanvasToMask(canvas16Cover, rect16Cover, srcW, srcH);
  for (const k of ['x', 'y', 'w', 'h']) {
    assert.ok(Math.abs(back16Cover[k] - normRect[k]) < 1e-4);
  }
});

test('setClipSpeed: 배속 1.5 자동 음소거, 수동 해제 유지, 1.0 복구 및 클램핑', () => {
  const base = createEmptyProject({
    clips: [
      { id: 'clp_1', assetId: 'ast_1', kind: 'video', trimStart: 0, trimEnd: 6, speed: 1.0, muted: false },
    ],
  });

  const fast = setClipSpeed(base, 'clp_1', 1.5);
  assert.equal(fast.clips[0].speed, 1.5);
  assert.equal(fast.clips[0].muted, true);

  // 사용자가 수동으로 음소거 해제
  const manualUnmuted = {
    ...fast,
    clips: fast.clips.map((c) => (c.id === 'clp_1' ? { ...c, muted: false } : c)),
  };
  assert.equal(manualUnmuted.clips[0].muted, false);

  // 1.0 복구 시 정상 동작 및 클램핑 확인
  const restored = setClipSpeed(manualUnmuted, 'clp_1', 1.0);
  assert.equal(restored.clips[0].speed, 1.0);
  assert.equal(restored.clips[0].muted, false);

  const clampedLow = setClipSpeed(base, 'clp_1', 0.1);
  assert.equal(clampedLow.clips[0].speed, 0.5);
  const clampedHigh = setClipSpeed(base, 'clp_1', 4.0);
  assert.equal(clampedHigh.clips[0].speed, 2.0);
});

test('회귀(Fix Round 1): trimStart/trimEnd 없는 클립에서 배속 이중 나눗셈 방지 및 1.0x 복구 보존', () => {
  const noTrim = createEmptyProject({
    brand: { intro: { enabled: false }, outro: { enabled: false } },
    clips: [{ id: 'c1', assetId: 'ast_1', kind: 'video', duration: 10, speed: 1.0, muted: false }],
  });

  const doubled = setClipSpeed(noTrim, 'c1', 2.0);
  assert.equal(doubled.clips[0].duration, 10);
  assert.equal(doubled.clips[0].trimStart, 0);
  assert.equal(doubled.clips[0].trimEnd, 10);
  const tlDoubled = computeTimeline(doubled);
  assert.equal(tlDoubled.segments[0].duration, 5.0);
  assert.equal(tlDoubled.totalDuration, 5.0);

  const restored = setClipSpeed(doubled, 'c1', 1.0);
  assert.equal(restored.clips[0].duration, 10);
  const tlRestored = computeTimeline(restored);
  assert.equal(tlRestored.segments[0].duration, 10.0);
  assert.equal(tlRestored.totalDuration, 10.0);
});

test('applyBrandTemplate & setAspect: 비율·화질 전환 및 템플릿 적용', () => {
  let project = createEmptyProject();
  project = setAspect(project, '9:16', '720p');
  assert.deepEqual(project.settings, {
    aspect: '9:16',
    width: 720,
    height: 1280,
    fps: 30,
    quality: '720p',
  });

  project = setAspect(project, '9:16', '1080p');
  assert.equal(project.settings.width, 1080);
  assert.equal(project.settings.height, 1920);

  project = applyBrandTemplate(project, 'edu', {
    id: 42,
    title: '파닉스 점프 1단계',
    category: 'EDU',
    thumbnailUrl: 'https://example.com/thumb.webp',
    videoUrl: '',
  });
  assert.equal(project.brand.templateKey, 'edu');
  assert.equal(project.brand.intro.badge, '교재소개');
  assert.equal(project.brand.intro.title, '파닉스 점프 1단계');
  assert.equal(project.linkedPost.id, 42);
});

test('회귀(Fix Round 1): applyBrandTemplate 전환 시 기본 아웃트로 문구 갱신 및 사용자 커스텀 문구 보존', () => {
  // 1) 기본 culture 프로젝트에서 edu -> play 전환 시 기본 headline/cta 함께 갱신
  let project = createEmptyProject();
  assert.equal(project.brand.outro.headline, BRAND_TEMPLATES.culture.outroHeadline);
  assert.equal(project.brand.outro.cta, BRAND_TEMPLATES.culture.outroCta);

  project = applyBrandTemplate(project, 'edu');
  assert.equal(project.brand.outro.headline, BRAND_TEMPLATES.edu.outroHeadline);
  assert.equal(project.brand.outro.cta, BRAND_TEMPLATES.edu.outroCta);

  project = applyBrandTemplate(project, 'play');
  assert.equal(project.brand.outro.headline, BRAND_TEMPLATES.play.outroHeadline);
  assert.equal(project.brand.outro.cta, BRAND_TEMPLATES.play.outroCta);

  // 2) 사용자가 직접 수정한 커스텀 headline은 보존, 수정하지 않은 기본 cta만 새 템플릿으로 갱신
  project.brand.outro.headline = '우리 원 맞춤 특별 문의';
  project = applyBrandTemplate(project, 'season');
  assert.equal(project.brand.outro.headline, '우리 원 맞춤 특별 문의');
  assert.equal(project.brand.outro.cta, BRAND_TEMPLATES.season.outroCta);
});

test('extractYoutubeId & mergePostVideoUrl: ORDER_ITEM 거부, ORDER_ALL| 접두사 보존, 비유튜브 거부', () => {
  assert.equal(extractYoutubeId('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(extractYoutubeId('https://youtu.be/newId123456?si=abc'), 'newId123456');
  assert.equal(extractYoutubeId('https://youtube.com/shorts/shortId1234'), 'shortId1234');
  assert.equal(extractYoutubeId('https://example.com/watch?v=dQw4w9WgXcQ'), null);

  const blocked = mergePostVideoUrl('ORDER_ITEM', 'https://youtu.be/newId123456');
  assert.equal(blocked.ok, false);
  assert.match(blocked.reason, /발주 전용/);

  const mergedOrderAll = mergePostVideoUrl('ORDER_ALL|https://youtu.be/oldId123456', 'https://youtu.be/newId123456');
  assert.deepEqual(mergedOrderAll, {
    ok: true,
    value: 'ORDER_ALL|https://www.youtube.com/watch?v=newId123456',
  });

  const mergedOrderAllBare = mergePostVideoUrl('ORDER_ALL', 'https://youtu.be/newId123456');
  assert.deepEqual(mergedOrderAllBare, {
    ok: true,
    value: 'ORDER_ALL|https://www.youtube.com/watch?v=newId123456',
  });

  const mergedNormal = mergePostVideoUrl('', 'https://youtu.be/newId123456');
  assert.deepEqual(mergedNormal, {
    ok: true,
    value: 'https://www.youtube.com/watch?v=newId123456',
  });

  const badUrl = mergePostVideoUrl('', 'https://vimeo.com/12345678901');
  assert.equal(badUrl.ok, false);
});

test('createStore: Undo/Redo 3단계 복원, 불변 스냅샷 및 40스텝 상한', () => {
  const store = createStore(createEmptyProject({ name: 'v0' }));
  let notifiedCount = 0;
  const unsub = store.subscribe(() => {
    notifiedCount += 1;
  });

  store.dispatch((p) => ({ ...p, name: 'v1' }));
  store.dispatch({ name: 'v2' });
  store.dispatch((p) => ({ ...p, name: 'v3' }));

  assert.equal(store.getState().name, 'v3');
  assert.equal(store.canUndo(), true);
  assert.equal(store.canRedo(), false);

  // 스냅샷 불변성 확인
  const snap = store.getState();
  snap.name = 'mutated-externally';
  assert.equal(store.getState().name, 'v3');

  assert.equal(store.undo(), true);
  assert.equal(store.undo(), true);
  assert.equal(store.getState().name, 'v1');
  assert.equal(store.canRedo(), true);

  assert.equal(store.redo(), true);
  assert.equal(store.getState().name, 'v2');

  // serialize / load 검증
  const json = store.serialize();
  const store2 = createStore();
  store2.load(json);
  assert.equal(store2.getState().name, 'v2');
  assert.equal(store2.canUndo(), false);

  // 40스텝 상한 검증
  const storeCap = createStore(createEmptyProject({ name: 'step-0' }));
  for (let i = 1; i <= 45; i += 1) {
    storeCap.dispatch({ name: `step-${i}` });
  }
  let undoSteps = 0;
  while (storeCap.undo()) {
    undoSteps += 1;
  }
  assert.equal(undoSteps, 40);
  assert.equal(storeCap.getState().name, 'step-5');

  unsub();
  assert.ok(notifiedCount >= 6);
});

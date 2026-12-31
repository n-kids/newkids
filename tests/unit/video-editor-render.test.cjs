'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const stateApi = require('../../video-editor-state.js');
const renderApi = require('../../video-editor-render.js');

const { createEmptyProject } = stateApi;
const {
  computeTransitionState,
  wrapTextLines,
  renderFrame,
  renderThumbnail,
} = renderApi;

function createMockContext(width = 1920, height = 1080) {
  const calls = [];
  const stateStack = [];
  const ctx = {
    canvas: { width, height },
    fillStyle: '#000000',
    strokeStyle: '#000000',
    lineWidth: 1,
    font: '16px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    globalAlpha: 1,
    filter: 'none',
    imageSmoothingEnabled: true,
    shadowColor: 'transparent',
    shadowBlur: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    setLineDash(dash) {
      calls.push({ op: 'setLineDash', dash: [...dash] });
    },
    save() {
      stateStack.push({
        fillStyle: ctx.fillStyle,
        strokeStyle: ctx.strokeStyle,
        lineWidth: ctx.lineWidth,
        font: ctx.font,
        textAlign: ctx.textAlign,
        textBaseline: ctx.textBaseline,
        globalAlpha: ctx.globalAlpha,
        filter: ctx.filter,
        imageSmoothingEnabled: ctx.imageSmoothingEnabled,
      });
      calls.push({ op: 'save' });
    },
    restore() {
      const prev = stateStack.pop();
      if (prev) Object.assign(ctx, prev);
      calls.push({ op: 'restore' });
    },
    translate(x, y) {
      calls.push({ op: 'translate', x, y });
    },
    scale(x, y) {
      calls.push({ op: 'scale', x, y });
    },
    beginPath() {
      calls.push({ op: 'beginPath' });
    },
    closePath() {
      calls.push({ op: 'closePath' });
    },
    clip() {
      calls.push({ op: 'clip' });
    },
    rect(x, y, w, h) {
      calls.push({ op: 'rect', x, y, w, h });
    },
    roundRect(x, y, w, h, r) {
      calls.push({ op: 'roundRect', x, y, w, h, r });
    },
    ellipse(x, y, rx, ry, rot, start, end) {
      calls.push({ op: 'ellipse', x, y, rx, ry, rot, start, end });
    },
    arc(x, y, r, start, end) {
      calls.push({ op: 'arc', x, y, r, start, end });
    },
    moveTo(x, y) {
      calls.push({ op: 'moveTo', x, y });
    },
    lineTo(x, y) {
      calls.push({ op: 'lineTo', x, y });
    },
    quadraticCurveTo(cpx, cpy, x, y) {
      calls.push({ op: 'quadraticCurveTo', cpx, cpy, x, y });
    },
    fill() {
      calls.push({ op: 'fill', fillStyle: ctx.fillStyle, globalAlpha: ctx.globalAlpha });
    },
    stroke() {
      calls.push({ op: 'stroke', strokeStyle: ctx.strokeStyle, globalAlpha: ctx.globalAlpha });
    },
    clearRect(x, y, w, h) {
      calls.push({ op: 'clearRect', x, y, w, h });
    },
    fillRect(x, y, w, h) {
      calls.push({
        op: 'fillRect',
        x,
        y,
        w,
        h,
        fillStyle: ctx.fillStyle,
        globalAlpha: ctx.globalAlpha,
      });
    },
    strokeRect(x, y, w, h) {
      calls.push({
        op: 'strokeRect',
        x,
        y,
        w,
        h,
        strokeStyle: ctx.strokeStyle,
        globalAlpha: ctx.globalAlpha,
      });
    },
    drawImage(...args) {
      calls.push({
        op: 'drawImage',
        args,
        filter: ctx.filter,
        globalAlpha: ctx.globalAlpha,
        imageSmoothingEnabled: ctx.imageSmoothingEnabled,
      });
    },
    fillText(text, x, y) {
      calls.push({
        op: 'fillText',
        text: String(text),
        x,
        y,
        font: ctx.font,
        fillStyle: ctx.fillStyle,
        globalAlpha: ctx.globalAlpha,
      });
    },
    strokeText(text, x, y) {
      calls.push({
        op: 'strokeText',
        text: String(text),
        x,
        y,
        font: ctx.font,
        strokeStyle: ctx.strokeStyle,
        globalAlpha: ctx.globalAlpha,
      });
    },
    measureText(text) {
      return { width: String(text).length * 16 };
    },
    createLinearGradient(x0, y0, x1, y1) {
      return {
        addColorStop() {},
      };
    },
    getCalls(op) {
      return op ? calls.filter((c) => c.op === op) : calls;
    },
  };
  return ctx;
}

test('computeTransitionState: fade 전환 구간 내 active/progress 계산 및 종료 후 비활성화', () => {
  const segFade = {
    id: 'seg_clp_1',
    kind: 'clip',
    start: 2.5,
    end: 7.5,
    duration: 5.0,
    transitionIn: { type: 'fade', duration: 0.5 },
  };

  const mid = computeTransitionState(segFade, 2.75);
  assert.equal(mid.active, true);
  assert.equal(mid.type, 'fade');
  assert.ok(Math.abs(mid.progress - 0.5) < 1e-6);

  const atStart = computeTransitionState(segFade, 2.5);
  assert.equal(atStart.active, true);
  assert.equal(atStart.progress, 0);
  assert.equal(atStart.type, 'fade');

  const after = computeTransitionState(segFade, 3.0);
  assert.deepEqual(after, { active: false, progress: 1, type: 'none' });

  const noneSeg = {
    id: 'seg_clp_2',
    kind: 'clip',
    start: 0,
    end: 4,
    transitionIn: { type: 'none', duration: 0.5 },
  };
  assert.deepEqual(computeTransitionState(noneSeg, 0.2), {
    active: false,
    progress: 1,
    type: 'none',
  });
});

test('wrapTextLines: 명시적 줄바꿈(\\n) 유지 및 maxWidth 초과 방지', () => {
  const ctx = createMockContext();
  const maxWidth = 160; // measureText 기준 10글자

  const lines = wrapTextLines(ctx, '뉴키즈 원어민 마술 체험\n모두 함께 즐겨요!', maxWidth);
  assert.ok(lines.length >= 3);
  for (const line of lines) {
    assert.ok(
      ctx.measureText(line).width <= maxWidth,
      `줄 "${line}" 너비(${ctx.measureText(line).width})가 maxWidth(${maxWidth})를 초과함`
    );
  }
  assert.equal(lines[lines.length - 1], '모두 함께 즐겨요!');

  // 공백 없는 긴 한글 문자열도 글자 단위로 줄바꿈
  const noSpaceLines = wrapTextLines(ctx, '가나다라마바사아자차카타파하', maxWidth);
  assert.equal(noSpaceLines.length, 2);
  assert.equal(noSpaceLines[0], '가나다라마바사아자차');
  assert.equal(noSpaceLines[1], '카타파하');
});

test('renderFrame: 세로 영상 16:9 blur-bg 레이어 순서 + 클립 고정 마스크 투영 + 다른 클립 격리', () => {
  const project = createEmptyProject({
    settings: { aspect: '16:9', width: 1920, height: 1080, fps: 30, quality: '1080p' },
    brand: {
      templateKey: 'culture',
      showWatermark: true,
      watermarkPosition: 'top-right',
      watermarkOpacity: 0.85,
      intro: { enabled: true, duration: 2.5, title: '원어민 마술쇼' },
      outro: { enabled: true, duration: 3.0 },
    },
    assets: [
      { id: 'ast_1', kind: 'video', name: 'v1.mp4', width: 1080, height: 1920 },
      { id: 'ast_2', kind: 'image', name: 'p2.jpg', width: 1920, height: 1080 },
    ],
    clips: [
      {
        id: 'clp_1',
        assetId: 'ast_1',
        kind: 'video',
        trimStart: 0,
        trimEnd: 5,
        duration: 5,
        speed: 1.0,
        fitMode: 'blur-bg',
        color: { brightness: 100, contrast: 100, sharpness: 0 },
        transitionIn: { type: 'none', duration: 0 },
      },
      {
        id: 'clp_2',
        assetId: 'ast_2',
        kind: 'image',
        trimStart: 0,
        trimEnd: 4,
        duration: 4,
        speed: 1.0,
        fitMode: 'cover',
        color: { brightness: 100, contrast: 100, sharpness: 0 },
        transitionIn: { type: 'none', duration: 0 },
      },
    ],
    masks: [
      {
        id: 'msk_1',
        clipId: 'clp_1',
        localStart: 0.5,
        localEnd: 4.0,
        mode: 'mosaic',
        shape: 'ellipse',
        strength: 16,
        keyframes: [{ t: 0.5, x: 0.4, y: 0.3, w: 0.2, h: 0.2 }],
      },
      {
        id: 'msk_sticker',
        clipId: 'clp_1',
        localStart: 1.0,
        localEnd: 3.0,
        mode: 'sticker',
        shape: 'ellipse',
        sticker: '⭐',
        keyframes: [{ t: 1.0, x: 0.1, y: 0.1, w: 0.15, h: 0.15 }],
      },
    ],
    subtitles: [
      {
        id: 'sub_1',
        start: 2.5,
        end: 6.5,
        text: '신나는 체험 시간!',
        x: 0.5,
        y: 0.86,
        fontSize: 52,
        animation: 'fade-up',
      },
    ],
  });

  const videoEl = { id: 'video_1', videoWidth: 1080, videoHeight: 1920 };
  const imageEl = { id: 'img_2', naturalWidth: 1920, naturalHeight: 1080 };
  const logoEl = { id: 'logo', width: 200, height: 80 };
  const offscreenCanvases = [];

  const sources = {
    getMediaElement(assetId) {
      return assetId === 'ast_1' ? videoEl : imageEl;
    },
    getLogoImage() {
      return logoEl;
    },
    createOffscreenCanvas(w, h) {
      const oc = {
        width: w,
        height: h,
        _ctx: createMockContext(w, h),
        getContext() {
          return this._ctx;
        },
      };
      offscreenCanvases.push(oc);
      return oc;
    },
  };

  // clp_1 구간 t = 4.0s => localTime = 1.5s (msk_1, msk_sticker 모두 활성)
  const ctx1 = createMockContext(1920, 1080);
  const res1 = renderFrame(ctx1, project, 4.0, sources, {
    showOverlayHandles: true,
    selectedMaskId: 'msk_1',
  });

  assert.equal(res1.activeSegment.id, 'seg_clp_1');
  assert.equal(res1.activeClip.id, 'clp_1');
  assert.ok(Math.abs(res1.drawRect.dx - 656.25) < 1e-4);
  assert.ok(Math.abs(res1.drawRect.dw - 607.5) < 1e-4);
  assert.equal(res1.maskHandles.length, 2);
  assert.equal(res1.subtitleHandles.length, 1);

  // 마스크가 drawRect 내부에 투영됐는지 검증
  for (const mh of res1.maskHandles) {
    assert.ok(mh.x >= res1.drawRect.dx - 1e-4);
    assert.ok(mh.x + mh.w <= res1.drawRect.dx + res1.drawRect.dw + 1e-4);
  }

  // 레이어 순서 검증:
  // 1) blur 배경 drawImage -> 2) 본체 영상 drawImage -> 3) 마스크(mosaic/sticker) -> 4) 워터마크(logo) -> 5) 자막(fillText)
  const drawCalls = ctx1.getCalls('drawImage');
  assert.ok(drawCalls.length >= 4, '배경 블러 + 본체 + 모자이크 + 워터마크 drawImage 호출 필요');
  assert.match(drawCalls[0].filter, /blur\(24px\)/);
  assert.equal(drawCalls[0].args[0], videoEl);
  assert.equal(drawCalls[1].filter, 'none');
  assert.equal(drawCalls[1].args[0], videoEl);
  assert.equal(drawCalls[1].args[5], res1.drawRect.dx);
  assert.equal(drawCalls[1].args[7], res1.drawRect.dw);

  // 모자이크 시 imageSmoothingEnabled = false 사용 확인
  const mosaicDraw = drawCalls.find((c) => c.imageSmoothingEnabled === false);
  assert.ok(mosaicDraw, '모자이크 재확대 시 imageSmoothingEnabled=false 여야 함');

  // 로고 워터마크가 모자이크 이후에 그려졌는지 확인
  const logoDrawIdx = ctx1.getCalls().findIndex((c) => c.op === 'drawImage' && c.args[0] === logoEl);
  const subtitleTextIdx = ctx1
    .getCalls()
    .findIndex((c) => c.op === 'fillText' && c.text.includes('신나는 체험 시간!'));
  assert.ok(logoDrawIdx > 0, '워터마크 로고 렌더 확인');
  assert.ok(subtitleTextIdx > logoDrawIdx, '자막이 워터마크 이후 최상단 레이어로 렌더되어야 함');

  // clp_2 구간 (t = 8.5s)에서는 clp_1 소속 마스크가 절대 렌더되지 않아야 함
  const ctx2 = createMockContext(1920, 1080);
  const res2 = renderFrame(ctx2, project, 8.5, sources);
  assert.equal(res2.activeClip.id, 'clp_2');
  assert.equal(res2.maskHandles.length, 0);
});

test('renderFrame: 인트로/아웃트로 브랜드 카드 + 회사 연락처 및 워터마크 On/Off', () => {
  const project = createEmptyProject({
    brand: {
      templateKey: 'edu',
      showWatermark: true,
      intro: { enabled: true, duration: 2.5, badge: '교재소개', title: '파닉스 점프' },
      outro: {
        enabled: true,
        duration: 3.0,
        headline: '교재 샘플 문의',
        phone: '010-2333-2563 / 010-5522-8109',
        cta: '뉴키즈 홈페이지에서 신청',
      },
    },
    assets: [{ id: 'ast_1', kind: 'image', width: 1920, height: 1080 }],
    clips: [
      {
        id: 'clp_1',
        assetId: 'ast_1',
        kind: 'image',
        trimStart: 0,
        trimEnd: 4,
        duration: 4,
        speed: 1.0,
        fitMode: 'cover',
      },
    ],
  });

  const logoEl = { id: 'logo', width: 200, height: 80 };
  const imgEl = { id: 'img', naturalWidth: 1920, naturalHeight: 1080 };
  const sources = {
    getMediaElement: () => imgEl,
    getLogoImage: () => logoEl,
  };

  // 인트로 (t = 1.0s)
  const introCtx = createMockContext(1920, 1080);
  const introRes = renderFrame(introCtx, project, 1.0, sources);
  assert.equal(introRes.activeSegment.kind, 'intro');
  const introTexts = introCtx.getCalls('fillText').map((c) => c.text);
  assert.ok(introTexts.some((t) => t.includes('교재소개')));
  assert.ok(introTexts.some((t) => t.includes('파닉스 점프')));

  // 아웃트로 (totalDuration = 2.5 + 4 + 3 = 9.5 -> t = 8.5s)
  const outroCtx = createMockContext(1920, 1080);
  const outroRes = renderFrame(outroCtx, project, 8.5, sources);
  assert.equal(outroRes.activeSegment.kind, 'outro');
  const outroTexts = outroCtx.getCalls('fillText').map((c) => c.text);
  assert.ok(outroTexts.some((t) => t.includes('010-2333-2563')));
  assert.ok(outroTexts.some((t) => t.includes('교재 샘플 문의')));

  // 워터마크 off 검증 (클립 구간 t = 4.0s)
  const noWmProject = { ...project, brand: { ...project.brand, showWatermark: false } };
  const noWmCtx = createMockContext(1920, 1080);
  renderFrame(noWmCtx, noWmProject, 4.0, sources);
  const logoCalls = noWmCtx.getCalls('drawImage').filter((c) => c.args[0] === logoEl);
  assert.equal(logoCalls.length, 0);
});

test('renderThumbnail: 1280x720 배경 + 제목 배지 + 로고 옵션별 렌더링', () => {
  const sourceImg = { naturalWidth: 1080, naturalHeight: 1920 };
  const logoEl = { width: 200, height: 80 };

  const ctx = createMockContext(1280, 720);
  renderThumbnail(ctx, sourceImg, {
    width: 1280,
    height: 720,
    fitMode: 'blur-bg',
    title: '우리 원 원어민 마술 체험!',
    badge: '원어민 행사',
    showTitle: true,
    showBadge: true,
    showLogo: true,
    badgeColor: '#b85a17',
    position: 'bottom-left',
    logoImage: logoEl,
  });

  const draws = ctx.getCalls('drawImage');
  assert.ok(draws.some((c) => c.args[0] === sourceImg && /blur\(24px\)/.test(c.filter)));
  assert.ok(draws.some((c) => c.args[0] === sourceImg && c.filter === 'none'));
  assert.ok(draws.some((c) => c.args[0] === logoEl));

  const texts = ctx.getCalls('fillText').map((c) => c.text);
  assert.ok(texts.some((t) => t.includes('원어민 행사')));
  assert.ok(texts.some((t) => t.includes('마술 체험')));

  // 옵션 Off 확인
  const ctxOff = createMockContext(1280, 720);
  renderThumbnail(ctxOff, sourceImg, {
    width: 1280,
    height: 720,
    fitMode: 'contain',
    title: '숨겨진 제목',
    badge: '숨겨진 배지',
    showTitle: false,
    showBadge: false,
    showLogo: false,
    logoImage: logoEl,
  });
  assert.equal(ctxOff.getCalls('fillText').length, 0);
  assert.equal(ctxOff.getCalls('drawImage').filter((c) => c.args[0] === logoEl).length, 0);
});

test('renderFrame: sharpness 0 바이패스 vs >0 언샤프 보정, Ken Burns 줌, 전환 경계 및 blur 마스크/워터마크 4모서리', () => {
  let offscreenCreated = 0;
  let putImageDataCalls = 0;

  function makeImageDataMock(w, h) {
    const data = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < data.length; i += 4) {
      data[i] = 100;
      data[i + 1] = 120;
      data[i + 2] = 140;
      data[i + 3] = 255;
    }
    return { width: w, height: h, data };
  }

  const sources = {
    getMediaElement: () => ({ naturalWidth: 1920, naturalHeight: 1080 }),
    getPrevFrameCanvas: () => ({ id: 'prev_frame', width: 1920, height: 1080 }),
    getLogoImage: () => ({ id: 'logo', width: 200, height: 80 }),
    createOffscreenCanvas(w, h) {
      offscreenCreated += 1;
      const ocCtx = createMockContext(w, h);
      ocCtx.getImageData = (_x, _y, iw, ih) => makeImageDataMock(iw, ih);
      ocCtx.putImageData = () => {
        putImageDataCalls += 1;
      };
      return { width: w, height: h, getContext: () => ocCtx };
    },
  };

  // 1) sharpness: 0 => 오프스크린 언샤프 바이패스
  const baseProj = createEmptyProject({
    brand: {
      intro: { enabled: false },
      outro: { enabled: true, duration: 2.0, transitionIn: { type: 'fade', duration: 0.5 } },
      watermarkPosition: 'bottom-left',
    },
    assets: [{ id: 'ast_1', kind: 'image', width: 1920, height: 1080 }],
    clips: [
      {
        id: 'clp_1',
        assetId: 'ast_1',
        kind: 'image',
        trimStart: 0,
        trimEnd: 4,
        duration: 4,
        speed: 1.0,
        fitMode: 'cover',
        kenBurns: true,
        color: { brightness: 110, contrast: 105, sharpness: 0 },
        transitionIn: { type: 'slide-left', duration: 0.5 },
      },
    ],
    masks: [
      {
        id: 'msk_blur',
        clipId: 'clp_1',
        localStart: 0,
        localEnd: 4,
        mode: 'blur',
        shape: 'rect',
        strength: 12,
        keyframes: [{ t: 0, x: 0.2, y: 0.2, w: 0.2, h: 0.2 }],
      },
    ],
  });

  // t = 2.0 (전환 이후, Ken Burns 절반 진행 = 1.03x)
  const ctxBypass = createMockContext(1920, 1080);
  renderFrame(ctxBypass, baseProj, 2.0, sources);
  assert.equal(offscreenCreated, 0, 'sharpness=0일 때 언샤프 오프스크린 생성이 없어야 함');
  const scaleCall = ctxBypass.getCalls('scale').find((c) => Math.abs(c.x - 1.03) < 1e-4);
  assert.ok(scaleCall, 'Ken Burns 1.0->1.06 중간 스케일(1.03) 적용 확인');
  assert.ok(
    ctxBypass.getCalls('drawImage').some((c) => /blur\(12px\)/.test(c.filter)),
    'blur 마스크가 blur(12px) 필터로 렌더되어야 함'
  );

  // 워터마크 bottom-left 좌표 검증 (4% 여백 => x = 77)
  const wmDraw = ctxBypass.getCalls('drawImage').find((c) => c.args[0]?.id === 'logo');
  assert.ok(wmDraw && wmDraw.args[1] === Math.round(1920 * 0.04));
  assert.ok(wmDraw && wmDraw.args[2] > 900);

  // 2) sharpness: 60 => 3x3 언샤프 보정 실행
  const sharpProj = createEmptyProject({
    ...baseProj,
    clips: [{ ...baseProj.clips[0], color: { brightness: 100, contrast: 100, sharpness: 60 }, transitionIn: { type: 'none', duration: 0 } }],
  });
  const ctxSharp = createMockContext(1920, 1080);
  renderFrame(ctxSharp, sharpProj, 2.0, sources);
  assert.ok(offscreenCreated >= 1 && putImageDataCalls >= 1, 'sharpness>0일 때 3x3 언샤프 보정 실행');

  // 3) 전환 경계: 인트로->첫 클립 slide-left 시작 (t = 1.25s) & 마지막 클립->아웃트로 fade 경계 (t = 5.25s)
  const boundaryProj = createEmptyProject({
    ...baseProj,
    brand: {
      ...baseProj.brand,
      intro: { enabled: true, duration: 1.0 },
      outro: { enabled: true, duration: 2.0 },
    },
  });
  boundaryProj.brand.outro.transitionIn = { type: 'fade', duration: 0.5 };
  const ctxSlide = createMockContext(1920, 1080);
  renderFrame(ctxSlide, boundaryProj, 1.25, sources);
  assert.ok(
    ctxSlide.getCalls('drawImage').some((c) => c.args[0]?.id === 'prev_frame' && c.args[1] < 0),
    '인트로->첫 클립 slide-left 전환 시 직전 프레임이 좌측으로 이동해야 함'
  );

  const ctxOutroFade = createMockContext(1920, 1080);
  const resOutro = renderFrame(ctxOutroFade, boundaryProj, 5.25, sources);
  assert.equal(resOutro.activeSegment.kind, 'outro');
  assert.ok(
    ctxOutroFade.getCalls('drawImage').some((c) => c.args[0]?.id === 'prev_frame'),
    '마지막 클립->아웃트로 전환 시 직전 클립 마지막 프레임 활용'
  );
});

test('회귀(Fix Round 1): 인트로 t=0 및 아웃트로 첫 프레임 가시성 보장 + 이중 페이드 방지', () => {
  const project = createEmptyProject({
    brand: {
      templateKey: 'culture',
      intro: { enabled: true, duration: 2.5, badge: '원어민 행사', title: '첫 프레임 테스트' },
      outro: { enabled: true, duration: 3.0, headline: '문의 안내' },
    },
    assets: [{ id: 'ast_1', kind: 'image', width: 1920, height: 1080 }],
    clips: [
      { id: 'clp_1', assetId: 'ast_1', kind: 'image', trimStart: 0, trimEnd: 4, duration: 4, speed: 1.0 },
    ],
  });

  const sources = {
    getMediaElement: () => ({ naturalWidth: 1920, naturalHeight: 1080 }),
    getLogoImage: () => ({ id: 'logo', width: 200, height: 80 }),
  };

  // 인트로 t = 0: 텍스트/로고가 globalAlpha = 0 으로 사라지지 않아야 함
  const introCtx0 = createMockContext(1920, 1080);
  renderFrame(introCtx0, project, 0, sources);
  const introTexts0 = introCtx0.getCalls('fillText');
  assert.ok(introTexts0.length >= 2);
  for (const call of introTexts0) {
    assert.ok(call.globalAlpha > 0, `인트로 t=0 텍스트 "${call.text}" globalAlpha > 0 이어야 함`);
  }

  // 아웃트로 시작(t = 6.5s, localElapsed = 0): 카드/텍스트가 globalAlpha > 0 이어야 함
  const outroCtx0 = createMockContext(1920, 1080);
  renderFrame(outroCtx0, project, 6.5, sources);
  const outroTexts0 = outroCtx0.getCalls('fillText');
  assert.ok(outroTexts0.length >= 2);
  for (const call of outroTexts0) {
    assert.ok(call.globalAlpha > 0, `아웃트로 시작 텍스트 "${call.text}" globalAlpha > 0 이어야 함`);
  }

  // 아웃트로에 fade 전환(0.5s)이 활성화된 경우 오프스크린 내부 카드가 이중 페이드되지 않아야 함
  project.brand.outro.transitionIn = { type: 'fade', duration: 0.5 };
  let capturedOffCtx = null;
  const fadeCtx = createMockContext(1920, 1080);
  renderFrame(fadeCtx, project, 6.75, {
    ...sources,
    getPrevFrameCanvas: () => ({ id: 'prev_clip', width: 1920, height: 1080 }),
    createOffscreenCanvas(w, h) {
      capturedOffCtx = createMockContext(w, h);
      return { width: w, height: h, getContext: () => capturedOffCtx };
    },
  });
  const offTexts = capturedOffCtx.getCalls('fillText');
  assert.ok(offTexts.length >= 2);
  for (const call of offTexts) {
    assert.equal(call.globalAlpha, 1, '외부 전환 활성 시 내부 아웃트로 카드가 1.0 불투명도로 그려져야 함');
  }
  const compositeDraw = fadeCtx.getCalls('drawImage').find((c) => c.args[0]?.getContext);
  assert.ok(compositeDraw && Math.abs(compositeDraw.globalAlpha - 0.5) < 1e-6);
});

test('회귀(Fix Round 1): 모자이크 경계 클램핑(x=0.9, w=0.3) 및 Ken Burns/색보정 마스크 동기화', () => {
  const offContexts = [];
  const project = createEmptyProject({
    brand: { intro: { enabled: false }, outro: { enabled: false } },
    assets: [{ id: 'ast_1', kind: 'image', width: 1000, height: 1000 }],
    clips: [
      {
        id: 'clp_1',
        assetId: 'ast_1',
        kind: 'image',
        trimStart: 0,
        trimEnd: 4,
        duration: 4,
        speed: 1.0,
        fitMode: 'contain',
        kenBurns: true,
        color: { brightness: 120, contrast: 110, sharpness: 0 },
      },
    ],
    masks: [
      {
        id: 'msk_edge',
        clipId: 'clp_1',
        localStart: 0,
        localEnd: 4,
        mode: 'mosaic',
        shape: 'rect',
        strength: 16,
        keyframes: [{ t: 0, x: 0.9, y: 0.85, w: 0.3, h: 0.3 }],
      },
      {
        id: 'msk_kb_blur',
        clipId: 'clp_1',
        localStart: 0,
        localEnd: 4,
        mode: 'blur',
        shape: 'ellipse',
        strength: 12,
        keyframes: [{ t: 0, x: 0.1, y: 0.1, w: 0.2, h: 0.2 }],
      },
    ],
  });

  const mediaEl = { naturalWidth: 1000, naturalHeight: 1000 };
  const ctx = createMockContext(1000, 1000);
  // t = 2.0s => segProgress = 0.5 => kbScale = 1.03
  const res = renderFrame(ctx, project, 2.0, {
    getMediaElement: () => mediaEl,
    createOffscreenCanvas(w, h) {
      const ocCtx = createMockContext(w, h);
      offContexts.push(ocCtx);
      return { width: w, height: h, getContext: () => ocCtx };
    },
  });

  // 모자이크 오프스크린 drawImage 소스 영역이 [0..1000] 경계를 넘지 않아야 함
  assert.ok(offContexts.length >= 1);
  const mosaicSrcDraw = offContexts[0].getCalls('drawImage')[0];
  assert.equal(mosaicSrcDraw.args[1], 900); // msx
  assert.equal(mosaicSrcDraw.args[2], 850); // msy
  assert.equal(mosaicSrcDraw.args[3], 100); // msw = min(1000, 1200) - 900
  assert.equal(mosaicSrcDraw.args[4], 150); // msh = min(1000, 1150) - 850
  assert.match(mosaicSrcDraw.filter, /brightness\(120%\)\s+contrast\(110%\)/);

  // Ken Burns 1.03x 확대가 마스크 핸들 및 blur 재드로우에 반영되어야 함
  const kbHandle = res.maskHandles.find((m) => m.id === 'msk_kb_blur');
  // x: 0.1 => 중심(500) 기준 (100 - 500) * 1.03 + 500 = 88, w: 200 * 1.03 = 206
  assert.ok(Math.abs(kbHandle.x - 88) < 1e-4);
  assert.ok(Math.abs(kbHandle.w - 206) < 1e-4);

  const blurDraw = ctx.getCalls('drawImage').find((c) => /blur\(12px\)/.test(c.filter));
  assert.ok(blurDraw, 'blur 마스크 drawImage 확인');
  assert.match(blurDraw.filter, /brightness\(120%\)\s+contrast\(110%\)\s+blur\(12px\)/);
  assert.ok(Math.abs(blurDraw.args[7] - 1030) < 1e-4, 'blur 재드로우도 Ken Burns 1.03x 크기를 따라야 함');
});

test('회귀(Fix Round 1): 미지원 transitionIn.type 화이트리스트 차단 및 프레임 정상 렌더', () => {
  const segInvalid = {
    id: 'seg_clp_1',
    kind: 'clip',
    start: 0,
    end: 4,
    transitionIn: { type: 'wipe-unknown', duration: 0.5 },
  };
  assert.deepEqual(computeTransitionState(segInvalid, 0.25), {
    active: false,
    progress: 1,
    type: 'none',
  });

  const project = createEmptyProject({
    brand: { intro: { enabled: false }, outro: { enabled: false } },
    assets: [{ id: 'ast_1', kind: 'image', width: 1280, height: 720 }],
    clips: [
      {
        id: 'clp_1',
        assetId: 'ast_1',
        kind: 'image',
        trimStart: 0,
        trimEnd: 4,
        duration: 4,
        speed: 1.0,
        fitMode: 'cover',
        transitionIn: { type: 'wipe-unknown', duration: 0.5 },
      },
    ],
  });

  const mediaEl = { naturalWidth: 1280, naturalHeight: 720 };
  const ctx = createMockContext(1280, 720);
  renderFrame(ctx, project, 0.25, {
    getMediaElement: () => mediaEl,
    createOffscreenCanvas(w, h) {
      return { width: w, height: h, getContext: () => createMockContext(w, h) };
    },
  });
  const drawnMain = ctx.getCalls('drawImage').some((c) => c.args[0] === mediaEl);
  assert.equal(drawnMain, true, '미지원 전환 타입이어도 본체 세그먼트가 누락되지 않고 렌더되어야 함');
});

test('회귀(UX 다듬기): 인트로 t=0 불투명도가 0.85 이상으로 또렷하게 시작', () => {
  const project = createEmptyProject({
    brand: { templateKey: 'culture', intro: { enabled: true, duration: 2.5, badge: '원어민 행사', title: '또렷한 시작' }, outro: { enabled: false } },
  });
  const ctx = createMockContext(1920, 1080);
  renderFrame(ctx, project, 0, { getLogoImage: () => ({ width: 200, height: 80 }) });
  const texts = ctx.getCalls('fillText');
  assert.ok(texts.length >= 2);
  for (const call of texts) {
    assert.ok(call.globalAlpha >= 0.85, `t=0 텍스트 "${call.text}" 불투명도 ${call.globalAlpha} >= 0.85`);
  }
});

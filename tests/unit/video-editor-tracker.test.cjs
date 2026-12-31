'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const tracker = require('../../video-editor-tracker.js');

const {
  TRACK_PRESETS,
  FACE_SENSITIVITY_PRESETS,
  TRACK_TARGET_MODES,
  detectFacesInSource,
  detectFacesInRoi,
  nmsFaces,
  validateFaceKeypoints,
  isValidFaceGeometry,
  analyzeFaceColorProfile,
  computeSkinToneRatio,
  computeHeadRegionScore,
  computeVisibleAppearanceSim,
  adjustOverlappingFaceRect,
  refineTrackedTrajectory,
  getFaceDetectorStatus,
  resetFaceDetectorCache,
  extractFrameFeatures,
  extractPatchTemplate,
  trackPatchBetweenFrames,
  trackFramesSequence,
  fuseFaceDetection,
  trackMaskInVideo,
  simplifyKeyframes,
  mergeTrackedKeyframes,
  computeIoU,
  expandFaceRect,
  expandFaceToHeadRect,
  clampRect,
} = tracker;

/**
 * 합성 RGBA 테스트 프레임 생성기
 * 배경(교실 느낌의 은은한 그라데이션 + 격자 패턴) 위에
 * 얼굴과 유사한 텍스처 대상(머리카락·피부·눈·볼·입)을 지정된 정규화 영역에 그린다.
 */
function renderSyntheticFaceFrame(width, height, normRect, opts) {
  const options = opts || {};
  const data = new Uint8ClampedArray(width * height * 4);
  const uniformBg = Boolean(options.uniformBg);
  const brightnessShift = Number.isFinite(options.brightnessShift) ? options.brightnessShift : 0;
  const occlude = Boolean(options.occlude);

  // 1) 배경 채우기
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 4;
      if (uniformBg) {
        data[idx] = 215;
        data[idx + 1] = 220;
        data[idx + 2] = 225;
        data[idx + 3] = 255;
      } else {
        const checker = ((Math.floor(x / 20) + Math.floor(y / 20)) % 2) * 8;
        data[idx] = Math.min(255, Math.max(0, 170 + Math.floor((x / width) * 35) + checker));
        data[idx + 1] = Math.min(255, Math.max(0, 190 + Math.floor((y / height) * 25) + checker));
        data[idx + 2] = Math.min(255, Math.max(0, 210 - Math.floor((x / width) * 20)));
        data[idx + 3] = 255;
      }
    }
  }

  if (!normRect || occlude) {
    return { data, width, height };
  }

  // 2) 얼굴 형태 텍스처 대상 그리기
  const rx = normRect.x * width;
  const ry = normRect.y * height;
  const rw = normRect.w * width;
  const rh = normRect.h * height;
  const cx = rx + rw * 0.5;
  const cy = ry + rh * 0.5;
  const radX = Math.max(1, rw * 0.46);
  const radY = Math.max(1, rh * 0.48);

  const minX = Math.max(0, Math.floor(rx));
  const maxX = Math.min(width - 1, Math.ceil(rx + rw));
  const minY = Math.max(0, Math.floor(ry));
  const maxY = Math.min(height - 1, Math.ceil(ry + rh));

  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const nx = (x - cx) / radX; // -1..1
      const ny = (y - cy) / radY; // -1..1
      const distSq = nx * nx + ny * ny;
      if (distSq > 1.0) continue;

      let r = 242;
      let g = 198;
      let b = 162;

      // 상단 머리카락 (진한 갈색)
      if (ny < -0.35 + 0.12 * Math.cos(nx * Math.PI)) {
        r = 52;
        g = 34;
        b = 24;
      } else {
        // 양쪽 눈 (진한 남색)
        const leftEye = Math.hypot((nx + 0.34) / 0.15, (ny + 0.08) / 0.13);
        const rightEye = Math.hypot((nx - 0.34) / 0.15, (ny + 0.08) / 0.13);
        // 양쪽 볼 (주황빛 홍조)
        const leftCheek = Math.hypot((nx + 0.46) / 0.2, (ny - 0.18) / 0.16);
        const rightCheek = Math.hypot((nx - 0.46) / 0.2, (ny - 0.18) / 0.16);
        // 입 (붉은 웃음 호)
        const isMouth = Math.abs(nx) < 0.32 && ny > 0.34 && ny < 0.52;

        if (leftEye < 1.0 || rightEye < 1.0) {
          r = 25;
          g = 32;
          b = 58;
        } else if (isMouth) {
          r = 198;
          g = 72;
          b = 76;
        } else if (leftCheek < 1.0 || rightCheek < 1.0) {
          r = 236;
          g = 148;
          b = 132;
        } else if (Math.abs(nx) < 0.1 && ny > 0.02 && ny < 0.24) {
          // 코 음영
          r = 216;
          g = 164;
          b = 132;
        }
      }

      const idx = (y * width + x) * 4;
      data[idx] = Math.min(255, Math.max(0, r + brightnessShift));
      data[idx + 1] = Math.min(255, Math.max(0, g + brightnessShift));
      data[idx + 2] = Math.min(255, Math.max(0, b + brightnessShift));
      data[idx + 3] = 255;
    }
  }

  return { data, width, height };
}

test('TRACK_PRESETS 및 기하 유틸리티(clampRect, expandFaceRect, computeIoU) 검증', () => {
  assert.equal(TRACK_PRESETS.fast.stepSec, 0.25);
  assert.equal(TRACK_PRESETS.balanced.stepSec, 0.15);
  assert.equal(TRACK_PRESETS.precise.stepSec, 0.08);

  const clamped = clampRect({ x: 0.95, y: -0.2, w: 0.2, h: 0.01 });
  assert.ok(clamped.x >= 0 && clamped.x + clamped.w <= 1 + 1e-9);
  assert.equal(clamped.y, 0);
  assert.equal(clamped.h, 0.03);

  // 기본 18% 패딩 확장 및 경계 클램핑 검증
  const expanded = expandFaceRect({ x: 0.4, y: 0.4, w: 0.2, h: 0.2 });
  assert.ok(Math.abs(expanded.w - 0.236) < 0.002);
  assert.ok(Math.abs(expanded.h - 0.236) < 0.002);
  assert.ok(Math.abs(expanded.x - 0.382) < 0.002);

  const edgeExpanded = expandFaceRect({ x: 0.01, y: 0.85, w: 0.2, h: 0.14 }, 0.2);
  assert.ok(edgeExpanded.x >= 0);
  assert.ok(edgeExpanded.y + edgeExpanded.h <= 1 + 1e-9);

  assert.equal(computeIoU({ x: 0.1, y: 0.1, w: 0.2, h: 0.2 }, { x: 0.1, y: 0.1, w: 0.2, h: 0.2 }), 1);
  assert.equal(computeIoU({ x: 0, y: 0, w: 0.1, h: 0.1 }, { x: 0.5, y: 0.5, w: 0.1, h: 0.1 }), 0);
});

test('extractFrameFeatures: 고해상도 프레임 다운샘플링(비율 유지) 및 휘도/RGB 추출', () => {
  const frame = renderSyntheticFaceFrame(480, 270, { x: 0.3, y: 0.3, w: 0.2, h: 0.3 });
  const feat = extractFrameFeatures(frame.data, frame.width, frame.height, { maxWorkWidth: 240 });

  assert.equal(feat.width, 240);
  assert.equal(feat.height, 135);
  assert.equal(feat.origWidth, 480);
  assert.equal(feat.origHeight, 270);
  assert.equal(feat.gray.length, 240 * 135);
  assert.equal(feat.r.length, 240 * 135);
  assert.equal(feat.g.length, 240 * 135);
  assert.equal(feat.b.length, 240 * 135);
});

test('trackFramesSequence: 15프레임 대각선 이동 + 점진적 확대 얼굴 패턴을 오차 < 0.03 이내로 정확 추적', () => {
  const W = 240;
  const H = 135;
  const frameCount = 15;
  const groundTruth = [];
  const frames = [];

  for (let i = 0; i < frameCount; i += 1) {
    const progress = i / (frameCount - 1);
    const w = 0.14 + progress * 0.042; // 0.14 -> 0.182 (약 1.3배 확대)
    const h = 0.22 + progress * 0.064; // 0.22 -> 0.284
    const cx = 0.2 + progress * 0.44;  // 대각선 이동 X
    const cy = 0.24 + progress * 0.36; // 대각선 이동 Y
    const rect = { x: cx - w / 2, y: cy - h / 2, w, h };
    groundTruth.push(rect);

    // 조명 변화(밝기 미세 변동)까지 포함해 ZNCC 강인성 검증
    const brightnessShift = Math.round(Math.sin(i * 0.7) * 10);
    const rendered = renderSyntheticFaceFrame(W, H, rect, { brightnessShift });
    frames.push({ t: i * 0.15, data: rendered.data, width: W, height: H });
  }

  const res = trackFramesSequence(frames, groundTruth[0], { useFaceAssist: false });
  assert.equal(res.keyframes.length, frameCount);
  assert.equal(res.usedFaceFusion, false);
  assert.ok(res.avgConfidence > 0.75, `평균 신뢰도 부족: ${res.avgConfidence}`);

  let maxCenterErr = 0;
  let maxSizeErr = 0;
  for (let i = 0; i < frameCount; i += 1) {
    const gt = groundTruth[i];
    const kf = res.keyframes[i];
    const gtCx = gt.x + gt.w / 2;
    const gtCy = gt.y + gt.h / 2;
    const kfCx = kf.x + kf.w / 2;
    const kfCy = kf.y + kf.h / 2;

    const centerErr = Math.hypot(kfCx - gtCx, kfCy - gtCy);
    const sizeErr = Math.max(Math.abs(kf.w - gt.w), Math.abs(kf.h - gt.h));
    if (centerErr > maxCenterErr) maxCenterErr = centerErr;
    if (sizeErr > maxSizeErr) maxSizeErr = sizeErr;

    assert.ok(
      centerErr < 0.03,
      `프레임 ${i} 중심 오차 초과: ${centerErr.toFixed(4)} (예측=${kfCx.toFixed(3)},${kfCy.toFixed(3)} / 정답=${gtCx.toFixed(3)},${gtCy.toFixed(3)})`
    );
    assert.ok(
      sizeErr < 0.03,
      `프레임 ${i} 크기 오차 초과: ${sizeErr.toFixed(4)} (예측=${kf.w.toFixed(3)}x${kf.h.toFixed(3)} / 정답=${gt.w.toFixed(3)}x${gt.h.toFixed(3)})`
    );
  }

  assert.ok(maxCenterErr < 0.025, `전체 최대 중심 오차=${maxCenterErr.toFixed(4)}`);
  assert.ok(maxSizeErr < 0.03, `전체 최대 크기 오차=${maxSizeErr.toFixed(4)}`);
});

test('trackPatchBetweenFrames: 균일 배경 위에서도 배경에 뺏기지 않고 이동 대상 추적', () => {
  const W = 200;
  const H = 120;
  const rect0 = { x: 0.2, y: 0.25, w: 0.16, h: 0.26 };
  const rect1 = { x: 0.28, y: 0.31, w: 0.16, h: 0.26 };
  const f0 = renderSyntheticFaceFrame(W, H, rect0, { uniformBg: true });
  const f1 = renderSyntheticFaceFrame(W, H, rect1, { uniformBg: true });

  const out = trackPatchBetweenFrames(f0, f1, rect0, { allowScale: false });
  assert.ok(out.confidence > 0.85, `신뢰도=${out.confidence}`);
  assert.ok(Math.abs(out.rect.x - rect1.x) < 0.015);
  assert.ok(Math.abs(out.rect.y - rect1.y) < 0.015);
  assert.ok(out.velocity.vx > 0.03);
  assert.ok(out.velocity.vy > 0.02);
});

test('하이브리드 얼굴 보조 융합: 일시적 가림/드리프트 보정 및 멀리 있는 타인 얼굴 무시', () => {
  // 1) 단일 융합 함수: 멀리 있는 타인 얼굴이나 크기 비율이 크게 다른 얼굴은 무시
  const pred = { x: 0.3, y: 0.3, w: 0.15, h: 0.2 };
  const init = { x: 0.3, y: 0.3, w: 0.15, h: 0.2 };
  const farFace = { x: 0.72, y: 0.3, w: 0.15, h: 0.2, score: 0.98 };
  const tinyFace = { x: 0.32, y: 0.32, w: 0.04, h: 0.05, score: 0.95 };

  const ignored = fuseFaceDetection(pred, [farFace, tinyFace], init, 0.7);
  assert.equal(ignored.fused, false);
  assert.deepEqual(ignored.rect, pred);

  // 2) 근접한 드리프트 얼굴은 부드럽게 보정
  const trueFace = { x: 0.34, y: 0.33, w: 0.15, h: 0.2, score: 0.94 };
  const corrected = fuseFaceDetection(pred, [farFace, trueFace], init, 0.5);
  assert.equal(corrected.fused, true);
  assert.ok(corrected.rect.x > 0.325 && corrected.rect.x <= 0.34);
  assert.ok(corrected.rect.y > 0.315 && corrected.rect.y <= 0.33);

  // 3) 다중 프레임 시퀀스: 중간 프레임 가림으로 패치가 멈췄다가 얼굴 보조로 복귀 + 후반부 뒤통수(얼굴 미감지) 패치 유지
  const W = 200;
  const H = 120;
  const truth = [];
  const frames = [];
  const facesByFrame = [];

  for (let i = 0; i < 8; i += 1) {
    const r = { x: 0.15 + i * 0.05, y: 0.25 + i * 0.02, w: 0.16, h: 0.24 };
    truth.push(r);
    // 2번 프레임은 일시 가림(occlude), 3번 프레임부터 다시 등장
    const f = renderSyntheticFaceFrame(W, H, r, { occlude: i === 2 });
    frames.push({ t: i * 0.2, data: f.data, width: W, height: H });
    // 3~4번 프레임에는 얼굴 감지 제공(드리프트 즉시 보정), 5~7번은 뒤통수 가정(빈 배열 -> 패치 계속 추적)
    facesByFrame.push(i === 3 || i === 4 ? [{ ...r, score: 0.95 }] : []);
  }

  const seqRes = trackFramesSequence(frames, truth[0], {
    useFaceAssist: true,
    facesByFrame,
    faceDetectInterval: 1,
    allowScale: false,
  });

  assert.equal(seqRes.usedFaceFusion, true);
  assert.ok(seqRes.faceFusionCount >= 1);
  // 4번(복귀 완료) 및 마지막 7번(얼굴 없이 패치 유지) 모두 정확히 따라가는지 검증
  for (const idx of [4, 6, 7]) {
    const err = Math.hypot(
      seqRes.keyframes[idx].x - truth[idx].x,
      seqRes.keyframes[idx].y - truth[idx].y
    );
    assert.ok(err < 0.03, `프레임 ${idx} 하이브리드 추적 오차 초과: ${err.toFixed(4)}`);
  }
});

test('detectFacesInSource: 주입 감지기(MediaPipe/Native/정규화 포맷) 18% 확장·클램핑 및 오프라인 안전 폴백', async () => {
  resetFaceDetectorCache();
  const mockSource = { width: 1000, height: 500 };

  // 1) MediaPipe 픽셀 포맷 + 저신뢰 필터링
  const mpRes = await detectFacesInSource(mockSource, {
    detector: {
      detect: async () => ({
        detections: [
          {
            boundingBox: { originX: 400, originY: 150, width: 100, height: 100 },
            categories: [{ score: 0.92 }],
          },
          {
            boundingBox: { originX: 50, originY: 50, width: 80, height: 80 },
            categories: [{ score: 0.15 }], // minScore 미만 제외
          },
        ],
      }),
    },
  });
  assert.equal(mpRes.engine, 'custom');
  assert.equal(mpRes.error, null);
  assert.equal(mpRes.faces.length, 1);
  // 원본 정규화 (0.4, 0.3, 0.1, 0.2) + 18% 패딩 -> (0.391, 0.282, 0.118, 0.236)
  assert.ok(Math.abs(mpRes.faces[0].x - 0.391) <= 0.002);
  assert.ok(Math.abs(mpRes.faces[0].y - 0.282) <= 0.002);
  assert.ok(Math.abs(mpRes.faces[0].w - 0.118) <= 0.002);
  assert.ok(Math.abs(mpRes.faces[0].h - 0.236) <= 0.002);

  // 2) 주입 감지기 오류 시 예외를 던지지 않고 unavailable 폴백
  const errRes = await detectFacesInSource(mockSource, {
    detector: async () => {
      throw new Error('WASM 초기화 실패');
    },
  });
  assert.equal(errRes.engine, 'unavailable');
  assert.deepEqual(errRes.faces, []);
  assert.match(errRes.error, /WASM 초기화 실패/);

  // 3) CDN 지연 로드 + 캐싱 검증 (2회 호출해도 cdnLoader 1회만 실행)
  resetFaceDetectorCache();
  let cdnCalls = 0;
  const fakeCdnLoader = async () => {
    cdnCalls += 1;
    return {
      FilesetResolver: {
        forVisionTasks: async () => ({ wasm: true }),
      },
      FaceDetector: {
        createFromOptions: async () => ({
          detect: () => ({
            detections: [
              {
                boundingBox: { originX: 200, originY: 100, width: 100, height: 100 },
                categories: [{ score: 0.88 }],
              },
            ],
          }),
        }),
      },
    };
  };

  const r1 = await detectFacesInSource(mockSource, { preferNative: false, cdnLoader: fakeCdnLoader });
  const r2 = await detectFacesInSource(mockSource, { preferNative: false, cdnLoader: fakeCdnLoader });
  assert.equal(r1.engine, 'mediapipe');
  assert.equal(r2.engine, 'mediapipe');
  assert.equal(cdnCalls, 1, 'MediaPipe 감지기가 캐시되어 1회만 로드되어야 함');
  assert.equal(getFaceDetectorStatus().ready, true);

  // 4) 오프라인/차단된 CDN 환경에서 절대 throw 없이 안전 폴백
  resetFaceDetectorCache();
  const offlineRes = await detectFacesInSource(mockSource, {
    preferNative: false,
    cdnLoader: async () => {
      throw new Error('net::ERR_INTERNET_DISCONNECTED');
    },
  });
  assert.equal(offlineRes.engine, 'unavailable');
  assert.deepEqual(offlineRes.faces, []);
  assert.match(offlineRes.error, /ERR_INTERNET_DISCONNECTED/);

  // 5) Chromium 네이티브 FaceDetector 지원 및 런타임 오류 시 MediaPipe 폴백 검증
  resetFaceDetectorCache();
  const origFaceDetector = globalThis.FaceDetector;
  try {
    globalThis.FaceDetector = class MockNativeFaceDetector {
      async detect() {
        return [{ boundingBox: { x: 100, y: 50, width: 100, height: 100 } }];
      }
    };
    const nativeRes = await detectFacesInSource(mockSource, { allowCdn: false });
    assert.equal(nativeRes.engine, 'native');
    assert.equal(nativeRes.faces.length, 1);

    // 네이티브가 NotSupportedError를 던지면 안전 폴백으로 이어짐
    resetFaceDetectorCache();
    globalThis.FaceDetector = class BrokenNativeFaceDetector {
      async detect() {
        throw new Error('NotSupportedError');
      }
    };
    const fallbackRes = await detectFacesInSource(mockSource, { allowCdn: false });
    assert.equal(fallbackRes.engine, 'unavailable');
    assert.deepEqual(fallbackRes.faces, []);
  } finally {
    if (origFaceDetector === undefined) {
      delete globalThis.FaceDetector;
    } else {
      globalThis.FaceDetector = origFaceDetector;
    }
    resetFaceDetectorCache();
  }
});

test('simplifyKeyframes: 4D Ramer-Douglas-Peucker 단순화 및 시작/끝 키프레임 보존', () => {
  // 1) 직선 경로 20개 -> 시작점/끝점 2개로 대폭 축소
  const linear = [];
  for (let i = 0; i < 20; i += 1) {
    const p = i / 19;
    linear.push({
      t: i * 0.1,
      x: 0.1 + p * 0.5,
      y: 0.2 + p * 0.3,
      w: 0.15,
      h: 0.2,
    });
  }
  const simplifiedLinear = simplifyKeyframes(linear, 0.008);
  assert.equal(simplifiedLinear.length, 2);
  assert.equal(simplifiedLinear[0].t, 0);
  assert.equal(simplifiedLinear[1].t, 1.9);

  // 2) 중간에 방향이 급격히 꺾이는 V자 경로 -> 꼭짓점 보존
  const vShape = [
    { t: 0.0, x: 0.1, y: 0.1, w: 0.15, h: 0.2 },
    { t: 0.5, x: 0.2, y: 0.2, w: 0.15, h: 0.2 },
    { t: 1.0, x: 0.3, y: 0.3, w: 0.15, h: 0.2 }, // 꼭짓점
    { t: 1.5, x: 0.4, y: 0.2, w: 0.15, h: 0.2 },
    { t: 2.0, x: 0.5, y: 0.1, w: 0.15, h: 0.2 },
  ];
  const simplifiedV = simplifyKeyframes(vShape, 0.008);
  assert.equal(simplifiedV.length, 3);
  assert.deepEqual(
    simplifiedV.map((k) => k.t),
    [0, 1, 2]
  );

  // 3) 2개 이하 경계 케이스
  assert.deepEqual(simplifyKeyframes([], 0.008), []);
  assert.equal(simplifyKeyframes([vShape[0]], 0.008).length, 1);
});

test('mergeTrackedKeyframes: forward / backward / both 방향별 병합 · 3자리 반올림 · [0,1] 클램핑', () => {
  const existing = [
    { t: 0.0, x: 0.1, y: 0.1, w: 0.15, h: 0.2 },
    { t: 1.0, x: 0.2, y: 0.2, w: 0.15, h: 0.2 },
    { t: 2.0, x: 0.3, y: 0.3, w: 0.15, h: 0.2 },
    { t: 3.0, x: 0.4, y: 0.4, w: 0.15, h: 0.2 },
    { t: 4.0, x: 0.5, y: 0.5, w: 0.15, h: 0.2 },
  ];

  // 1) forward: from=2.0 -> t < 1.98 보존, >= 1.98 교체
  const fwdTracked = [
    { t: 2.0, x: 0.31111, y: 0.32222, w: 0.16, h: 0.2 },
    { t: 3.5, x: 0.99, y: -0.1, w: 0.2, h: 0.2 }, // 클램핑 검증
  ];
  const fwdMerged = mergeTrackedKeyframes(existing, fwdTracked, 'forward', 2.0);
  assert.deepEqual(
    fwdMerged.map((k) => k.t),
    [0, 1, 2, 3.5]
  );
  assert.equal(fwdMerged[2].x, 0.311);
  assert.equal(fwdMerged[3].x, 0.8); // x + w <= 1 클램핑
  assert.equal(fwdMerged[3].y, 0);

  // 2) backward: from=2.0 -> t > 2.02 보존, <= 2.02 교체
  const bwdTracked = [
    { t: 0.5, x: 0.12, y: 0.12, w: 0.15, h: 0.2 },
    { t: 2.0, x: 0.32, y: 0.32, w: 0.15, h: 0.2 },
  ];
  const bwdMerged = mergeTrackedKeyframes(existing, bwdTracked, 'backward', 2.0);
  assert.deepEqual(
    bwdMerged.map((k) => k.t),
    [0.5, 2, 3, 4]
  );
  assert.equal(bwdMerged[1].x, 0.32);

  // 3) both: [trackedStart, trackedEnd] 구간만 교체하고 양 바깥 기존 키프레임 보존
  const bothTracked = [
    { t: 1.0, x: 0.25, y: 0.25, w: 0.15, h: 0.2 },
    { t: 2.5, x: 0.35, y: 0.35, w: 0.15, h: 0.2 },
    { t: 3.0, x: 0.45, y: 0.45, w: 0.15, h: 0.2 },
  ];
  const bothMerged = mergeTrackedKeyframes(existing, bothTracked, 'both', 2.0);
  assert.deepEqual(
    bothMerged.map((k) => k.t),
    [0, 1, 2.5, 3, 4]
  );
  assert.equal(bothMerged[0].x, 0.1);
  assert.equal(bothMerged[1].x, 0.25);
  assert.equal(bothMerged[4].x, 0.5);
});

test('trackMaskInVideo: 양방향 추적, 진행률, 얼굴 보조 폴백, 취소 및 finally currentTime 복원', async () => {
  const W = 200;
  const H = 120;
  // t in [0..2.0]에 따라 선형 이동하는 대상 함수
  const rectAtTime = (t) => ({
    x: 0.15 + t * 0.2,
    y: 0.2 + t * 0.1,
    w: 0.16,
    h: 0.24,
  });

  // 목 비디오 요소 (seeked 이벤트 시뮬레이션)
  function createMockVideo(initialTime) {
    let curTime = initialTime;
    const listeners = new Map();
    return {
      duration: 4.0,
      videoWidth: W,
      videoHeight: H,
      readyState: 4,
      paused: true,
      pause() {
        this.paused = true;
      },
      get currentTime() {
        return curTime;
      },
      set currentTime(val) {
        curTime = val;
        const list = (listeners.get('seeked') || []).slice();
        listeners.set('seeked', []);
        setTimeout(() => list.forEach((fn) => fn()), 0);
      },
      addEventListener(ev, fn) {
        if (!listeners.has(ev)) listeners.set(ev, []);
        listeners.get(ev).push(fn);
      },
      removeEventListener(ev, fn) {
        if (!listeners.has(ev)) return;
        listeners.set(
          ev,
          listeners.get(ev).filter((item) => item !== fn)
        );
      },
    };
  }

  const clip = { id: 'clp_1', trimStart: 0, trimEnd: 2.0, duration: 2.0 };
  const mask = {
    id: 'msk_1',
    clipId: 'clp_1',
    mode: 'mosaic',
    shape: 'oval',
    strength: 12,
    localStart: 0,
    localEnd: 2.0,
    keyframes: [{ t: 1.0, ...rectAtTime(1.0) }],
  };

  // 1) 양방향 추적 ('both') + 오프라인 얼굴 감지기 폴백 + currentTime 복원
  const video1 = createMockVideo(1.0);
  const progressEvents = [];
  const resBoth = await trackMaskInVideo(video1, clip, mask, {
    direction: 'both',
    fromLocalTime: 1.0,
    preset: 'fast', // step 0.25s
    useFaceAssist: true,
    preferNative: false,
    allowCdn: false, // 오프라인 폴백 검증
    captureFrame: async (v, t) => {
      v.currentTime = t; // 실제 시크로 currentTime 이동 시뮬레이션
      return renderSyntheticFaceFrame(W, H, rectAtTime(t));
    },
    onProgress: (info) => progressEvents.push(info),
  });

  assert.equal(resBoth.cancelled, false);
  assert.equal(resBoth.faceEngine, 'unavailable');
  assert.equal(resBoth.usedFaceAssist, false);
  assert.equal(video1.currentTime, 1.0, 'finally에서 fromLocalTime으로 복원되어야 함');
  assert.ok(resBoth.rawCount >= 9);
  assert.ok(resBoth.simplifiedCount <= resBoth.rawCount);
  assert.equal(resBoth.keyframes[0].t, 0);
  assert.equal(resBoth.keyframes[resBoth.keyframes.length - 1].t, 2);
  assert.ok(progressEvents.some((p) => p.phase === 'done' && p.percent === 100));

  // 시작점(t=0)과 끝점(t=2) 모두 실제 경로와 0.03 이내 일치 확인
  const startKf = resBoth.keyframes[0];
  const endKf = resBoth.keyframes[resBoth.keyframes.length - 1];
  assert.ok(Math.hypot(startKf.x - rectAtTime(0).x, startKf.y - rectAtTime(0).y) < 0.03);
  assert.ok(Math.hypot(endKf.x - rectAtTime(2).x, endKf.y - rectAtTime(2).y) < 0.03);

  // 2) 하이브리드 얼굴 보조 감지기 활성 시 end-to-end 융합 검증
  const videoAssist = createMockVideo(0);
  const resAssist = await trackMaskInVideo(videoAssist, clip, mask, {
    direction: 'forward',
    fromLocalTime: 0,
    initialRect: rectAtTime(0),
    preset: 'fast',
    useFaceAssist: true,
    faceDetectInterval: 2,
    facePaddingRatio: 0,
    detector: async (src) => {
      const r = rectAtTime(src.t);
      return [{ x: r.x, y: r.y, w: r.w, h: r.h, score: 0.96 }];
    },
    captureFrame: async (v, t) => {
      v.currentTime = t;
      const rendered = renderSyntheticFaceFrame(W, H, rectAtTime(t));
      return { ...rendered, t };
    },
  });
  assert.equal(resAssist.cancelled, false);
  assert.equal(resAssist.usedFaceAssist, true);
  assert.equal(resAssist.faceEngine, 'custom');
  assert.ok(resAssist.faceFusionCount >= 1);
  assert.equal(videoAssist.currentTime, 0);

  // 3) AbortSignal 즉시 취소 + finally currentTime 복원 검증
  const video2 = createMockVideo(0.5);
  const controller = new AbortController();
  let capturedCount = 0;
  const resCancel = await trackMaskInVideo(video2, clip, mask, {
    direction: 'forward',
    fromLocalTime: 0.5,
    preset: 'precise',
    useFaceAssist: false,
    signal: controller.signal,
    captureFrame: async (v, t) => {
      v.currentTime = t;
      capturedCount += 1;
      if (capturedCount === 3) {
        controller.abort();
      }
      return renderSyntheticFaceFrame(W, H, rectAtTime(t));
    },
  });

  assert.equal(resCancel.cancelled, true);
  assert.ok(capturedCount <= 4, `취소 후 즉시 중단되어야 함 (captured=${capturedCount})`);
  assert.equal(video2.currentTime, 0.5, '취소 시에도 fromLocalTime으로 복원되어야 함');
});

// -----------------------------------------------------------------------------
// 10. AI 얼굴 보조 고도화: 감도 프리셋, NMS 중복 제거, 내장 0건 -> MediaPipe 보강
// -----------------------------------------------------------------------------
test('AI 얼굴 보조 고도화: 감도 프리셋(sensitive/normal/strict), NMS, 내장 0건 시 MediaPipe 자동 보강', async () => {
  assert.equal(FACE_SENSITIVITY_PRESETS.sensitive.minScore, 0.35);
  assert.equal(FACE_SENSITIVITY_PRESETS.normal.minScore, 0.5);
  assert.equal(FACE_SENSITIVITY_PRESETS.strict.minScore, 0.65);

  const mockSource = { width: 640, height: 360 };
  const rawFaces = [
    { x: 0.2, y: 0.2, w: 0.14, h: 0.2, score: 0.42 }, // 작은/측면 얼굴 (sensitive만 통과)
    { x: 0.5, y: 0.2, w: 0.16, h: 0.22, score: 0.72 }, // 정면 확실 얼굴
  ];
  const sensRes = await detectFacesInSource(mockSource, {
    detector: async () => rawFaces,
    sensitivity: 'sensitive',
    paddingRatio: 0,
  });
  assert.equal(sensRes.faces.length, 2);

  const strictRes = await detectFacesInSource(mockSource, {
    detector: async () => rawFaces,
    sensitivity: 'strict',
    paddingRatio: 0,
  });
  assert.equal(strictRes.faces.length, 1);
  assert.equal(strictRes.faces[0].score, 0.72);

  // NMS: 거의 겹치는 중복 얼굴 박스 병합 (높은 score 유지)
  const deduped = nmsFaces(
    [
      { x: 0.3, y: 0.3, w: 0.2, h: 0.2, score: 0.92 },
      { x: 0.31, y: 0.31, w: 0.2, h: 0.2, score: 0.65 },
      { x: 0.7, y: 0.3, w: 0.15, h: 0.15, score: 0.8 },
    ],
    0.45
  );
  assert.equal(deduped.length, 2);
  assert.equal(deduped[0].score, 0.92);

  // 내장 FaceDetector가 0건 반환 시 자동으로 MediaPipe CDN 보강 시도
  resetFaceDetectorCache();
  const prevNative = globalThis.FaceDetector;
  let mpCalled = 0;
  try {
    globalThis.FaceDetector = class EmptyNativeFaceDetector {
      async detect() {
        return [];
      }
    };
    const fallbackRes = await detectFacesInSource(mockSource, {
      allowCdn: true,
      paddingRatio: 0,
      cdnLoader: async () => ({
        FilesetResolver: { forVisionTasks: async () => ({}) },
        FaceDetector: {
          createFromOptions: async () => ({
            detect: () => {
              mpCalled += 1;
              return {
                detections: [
                  {
                    boundingBox: { originX: 128, originY: 72, width: 96, height: 108 },
                    categories: [{ score: 0.81 }],
                  },
                ],
              };
            },
          }),
        },
      }),
    });
    assert.equal(mpCalled, 1);
    assert.equal(fallbackRes.engine, 'mediapipe');
    assert.equal(fallbackRes.faces.length, 1);
  } finally {
    globalThis.FaceDetector = prevNative;
    resetFaceDetectorCache();
  }
});

// -----------------------------------------------------------------------------
// 11. 외형 기반 ID-Lock (옆 아이 얼굴 튐 억제) & 가림 직후 재획득(lostFrames)
// -----------------------------------------------------------------------------
test('fuseFaceDetection: 외형 유사도 ID-Lock으로 다른 색감 얼굴 선택 방지 및 가림 직후 재획득', () => {
  const W = 200;
  const H = 120;
  const targetRect = { x: 0.2, y: 0.25, w: 0.2, h: 0.3 };
  const anchorFrame = renderSyntheticFaceFrame(W, H, targetRect);
  const anchorFeat = extractFrameFeatures(anchorFrame.data, W, H);
  const anchorTpl = extractPatchTemplate(anchorFeat, targetRect);

  // 현재 프레임: 원래 얼굴은 (0.28, 0.25)로 이동, 바로 옆 (0.14, 0.25)에는 완전히 다른 파란 단색 박스를 '다른 얼굴'로 가정
  const movedTarget = { x: 0.28, y: 0.25, w: 0.2, h: 0.3 };
  const currFrame = renderSyntheticFaceFrame(W, H, movedTarget);
  // (0.14, 0.25) 영역을 짙은 파란색 단색으로 덮어 전혀 다른 외형의 이웃 얼굴 시뮬레이션
  for (let y = Math.floor(0.25 * H); y < Math.floor(0.55 * H); y += 1) {
    for (let x = Math.floor(0.08 * W); x < Math.floor(0.24 * W); x += 1) {
      const p = (y * W + x) * 4;
      currFrame.data[p] = 15;
      currFrame.data[p + 1] = 40;
      currFrame.data[p + 2] = 220;
    }
  }
  const currFeat = extractFrameFeatures(currFrame.data, W, H);

  // 예측 위치가 두 얼굴의 중간(0.22, 0.25)에 놓였을 때 외형 ID-Lock이 진짜 대상(movedTarget)을 선택해야 함
  const pred = { x: 0.22, y: 0.25, w: 0.2, h: 0.3 };
  const wrongNeighbor = { x: 0.08, y: 0.25, w: 0.2, h: 0.3, score: 0.92 };
  const realFace = { x: 0.28, y: 0.25, w: 0.2, h: 0.3, score: 0.85 };

  const fused = fuseFaceDetection(pred, [wrongNeighbor, realFace], targetRect, 0.5, {
    currFeatures: currFeat,
    anchorTemplate: anchorTpl,
  });
  assert.equal(fused.fused, true);
  assert.equal(fused.matchedFace.x, realFace.x, '외형 유사도가 높은 원래 얼굴을 선택해야 함');

  // 가림 직후(lostFrames = 3)에는 거리가 조금 멀어져도 재획득(Re-ID) 허용
  const reidTarget = { x: 0.52, y: 0.25, w: 0.2, h: 0.3, score: 0.88 };
  const reidRes = fuseFaceDetection(pred, [reidTarget], targetRect, 0.35, { lostFrames: 3 });
  assert.equal(reidRes.fused, true, '가림 직후 lostFrames > 0 일 때 재획득 허용');
  assert.equal(typeof detectFacesInRoi, 'function');
});

// -----------------------------------------------------------------------------
// 12. 얼굴 외 사물 오탐지 4중 차단 (종횡비 · 랜드마크 기하 · YCbCr 피부톤 · faceOnlyMode)
// -----------------------------------------------------------------------------
test('얼굴 외 사물 차단: 종횡비·키포인트 기하·YCbCr 피부톤 필터로 비얼굴 사물 기각', async () => {
  // 1) 종횡비 검증: 정상 얼굴(100x110) 통과, 길쭉한 막대(30x180) 및 납작한 간판(240x50) 차단
  assert.equal(isValidFaceGeometry({ x: 0.2, y: 0.2, w: 100 / 640, h: 110 / 360 }, 640, 360), true);
  assert.equal(isValidFaceGeometry({ x: 0.2, y: 0.1, w: 30 / 640, h: 180 / 360 }, 640, 360), false);
  assert.equal(isValidFaceGeometry({ x: 0.2, y: 0.2, w: 240 / 640, h: 50 / 360 }, 640, 360), false);

  // 2) MediaPipe 6점 키포인트 기하 검증: 정상 눈-코-입 배치 통과 vs 입이 눈 위에 있는 사물 오탐 차단
  const box = { x: 0.3, y: 0.2, w: 0.2, h: 0.3 };
  const validKps = [
    { x: 0.36, y: 0.3 }, // 우안
    { x: 0.44, y: 0.3 }, // 좌안
    { x: 0.4, y: 0.36 }, // 코
    { x: 0.4, y: 0.43 }, // 입 (눈 아래)
  ];
  const invertedObjectKps = [
    { x: 0.36, y: 0.4 },
    { x: 0.44, y: 0.4 },
    { x: 0.4, y: 0.35 },
    { x: 0.4, y: 0.25 }, // 입이 눈보다 위 -> 사물 오탐!
  ];
  assert.equal(validateFaceKeypoints(validKps, box, 640, 360), true);
  assert.equal(validateFaceKeypoints(invertedObjectKps, box, 640, 360), false);

  // 3) YCbCr 피부톤 검증: 합성 얼굴은 높은 피부톤 비율 통과, 파란 사물 박스는 0%로 차단
  const W = 200;
  const H = 120;
  const faceRect = { x: 0.15, y: 0.2, w: 0.2, h: 0.35 };
  const blueObjRect = { x: 0.65, y: 0.2, w: 0.2, h: 0.35 };
  const frame = renderSyntheticFaceFrame(W, H, faceRect);
  for (let y = Math.floor(blueObjRect.y * H); y < Math.floor((blueObjRect.y + blueObjRect.h) * H); y += 1) {
    for (let x = Math.floor(blueObjRect.x * W); x < Math.floor((blueObjRect.x + blueObjRect.w) * W); x += 1) {
      const p = (y * W + x) * 4;
      frame.data[p] = 20;
      frame.data[p + 1] = 75;
      frame.data[p + 2] = 215;
    }
  }
  const feat = extractFrameFeatures(frame.data, W, H);
  assert.ok(computeSkinToneRatio(feat, faceRect) > 0.2, '합성 얼굴 영역은 피부톤 비율이 높아야 함');
  assert.equal(computeSkinToneRatio(feat, blueObjRect), 0, '파란 사물 영역은 피부톤 0%');

  const filtered = await detectFacesInSource(
    { width: W, height: H },
    {
      detector: async () => [
        { ...faceRect, score: 0.7 },
        { ...blueObjRect, score: 0.72 }, // 파란 사물 오탐 (score가 높아도 피부톤 0%로 차단)
      ],
      paddingRatio: 0,
      frameFeatures: feat,
      validateSkinTone: true,
    }
  );
  assert.equal(filtered.faces.length, 1, '비얼굴 파란 사물은 피부톤 필터에서 기각되어야 함');
  assert.ok(Math.abs(filtered.faces[0].x - faceRect.x) < 0.01);
});

// -----------------------------------------------------------------------------
// 13. 얼굴 겹침(교차·부분 가림) 위치 보정: 경계 복원 · 가시영역 ID-Lock · 형제 마스크 배타성 · 궤적 브리지
// -----------------------------------------------------------------------------
test('얼굴 겹침 위치 보정: 부분 가림 축소·합쳐짐 경계 복원 및 형제 마스크 배타성 검증', () => {
  // 1) 왼쪽에서 다른 얼굴이 겹쳐 오른쪽 절반만 감지된 경우 -> 오른쪽 비겹침 경계 고정 후 원래 폭/중심 복원
  const cleanRef = { x: 0.4, y: 0.3, w: 0.16, h: 0.24 };
  const occluderLeft = { x: 0.3, y: 0.3, w: 0.16, h: 0.24 }; // x: 0.30..0.46
  const shrunkRightHalf = { x: 0.45, y: 0.3, w: 0.11, h: 0.24 }; // right edge = 0.56 (원래와 동일)
  const adjLeft = adjustOverlappingFaceRect(shrunkRightHalf, [occluderLeft], cleanRef);
  assert.equal(adjLeft.adjusted, true);
  assert.ok(adjLeft.rect.w > 0.145, `원래 폭(0.16) 근처로 복원되어야 함: w=${adjLeft.rect.w}`);
  assert.ok(
    Math.abs(adjLeft.rect.x + adjLeft.rect.w - 0.56) < 0.005,
    `오른쪽 비겹침 경계(0.56)가 유지되어야 함: right=${adjLeft.rect.x + adjLeft.rect.w}`
  );
  assert.ok(adjLeft.rect.x < 0.42, `중심이 왼쪽 원래 얼굴 위치로 복원되어야 함: x=${adjLeft.rect.x}`);

  // 2) 아래쪽에서 앞 아이 머리가 턱을 가려 상단만 감지된 경우 -> 상단 경계 고정 후 높이 복원
  const occluderBottom = { x: 0.4, y: 0.44, w: 0.16, h: 0.24 };
  const shrunkTopHalf = { x: 0.4, y: 0.3, w: 0.16, h: 0.16 };
  const adjBottom = adjustOverlappingFaceRect(shrunkTopHalf, [occluderBottom], cleanRef);
  assert.equal(adjBottom.adjusted, true);
  assert.ok(Math.abs(adjBottom.rect.y - 0.3) < 0.005, '상단 비겹침 경계 유지');
  assert.ok(adjBottom.rect.h > 0.21, `원래 높이(0.24) 근처로 복원: h=${adjBottom.rect.h}`);

  // 3) 두 얼굴이 붙어 감지 박스가 비정상 확대(merged)된 경우 -> 기준 폭으로 수축 보정
  const mergedHuge = { x: 0.32, y: 0.3, w: 0.24, h: 0.24 };
  const adjHuge = adjustOverlappingFaceRect(mergedHuge, [occluderLeft], cleanRef);
  assert.equal(adjHuge.adjusted, true);
  assert.ok(adjHuge.rect.w < 0.19, `비정상 확대 폭이 기준 폭 근처로 복원되어야 함: w=${adjHuge.rect.w}`);
  assert.ok(Math.abs(adjHuge.rect.x + adjHuge.rect.w - 0.56) < 0.005);

  // 4) 형제 마스크 배타성: 옆 아이 얼굴이 이미 다른 마스크에 점유된 경우 내 얼굴 우선 매칭
  const pred = { x: 0.38, y: 0.3, w: 0.16, h: 0.24 };
  const siblingMask = { x: 0.26, y: 0.3, w: 0.16, h: 0.24 };
  const neighborFace = { x: 0.27, y: 0.3, w: 0.16, h: 0.24, score: 0.96 };
  const myPartialFace = { x: 0.42, y: 0.3, w: 0.12, h: 0.24, score: 0.82 };
  const fusedSib = fuseFaceDetection(pred, [neighborFace, myPartialFace], cleanRef, 0.55, {
    cleanRect: cleanRef,
    kinematicRect: pred,
    siblingMaskRects: [siblingMask],
  });
  assert.equal(fusedSib.fused, true);
  assert.equal(fusedSib.matchedFace.x, myPartialFace.x, '형제 마스크에 점유된 이웃 얼굴 대신 내 얼굴 선택');
  assert.equal(fusedSib.overlapDetected, true);
});

test('얼굴 겹침 교차 시퀀스: 정면 덮침 ID-Switch 차단 + 1프레임 스파이크 제거 + 가림 구간 궤적 보간', () => {
  const W = 200;
  const H = 120;
  const anchorRect = { x: 0.2, y: 0.28, w: 0.18, h: 0.28 };
  const anchorFrame = renderSyntheticFaceFrame(W, H, anchorRect);
  const anchorFeat = extractFrameFeatures(anchorFrame.data, W, H);
  const anchorTpl = extractPatchTemplate(anchorFeat, anchorRect);

  // 1) 정면 덮침(IoU > 0.6)이라도 완전히 다른 외형(파란 가림)이면 ID-Lock이 우회되지 않고 차단되어야 함
  const intruderFrame = renderSyntheticFaceFrame(W, H, null);
  for (let y = Math.floor(0.28 * H); y < Math.floor(0.56 * H); y += 1) {
    for (let x = Math.floor(0.21 * W); x < Math.floor(0.39 * W); x += 1) {
      const p = (y * W + x) * 4;
      intruderFrame.data[p] = 18;
      intruderFrame.data[p + 1] = 45;
      intruderFrame.data[p + 2] = 225;
    }
  }
  const intruderFeat = extractFrameFeatures(intruderFrame.data, W, H);
  const intruderFace = { x: 0.21, y: 0.28, w: 0.18, h: 0.28, score: 0.95 }; // pred와 IoU 매우 높음!
  const blocked = fuseFaceDetection(anchorRect, [intruderFace], anchorRect, 0.5, {
    currFeatures: intruderFeat,
    anchorTemplate: anchorTpl,
    cleanRect: anchorRect,
  });
  assert.equal(blocked.fused, false, '정면으로 덮친 전혀 다른 외형 대상은 높은 IoU여도 ID-Switch 차단');

  // 2) computeVisibleAppearanceSim: 왼쪽 40%가 파란 가림에 덮여도 비겹침 가시 영역으로 높은 유사도 유지
  const partialFrame = renderSyntheticFaceFrame(W, H, anchorRect);
  const leftOccluder = { x: 0.12, y: 0.28, w: 0.15, h: 0.28 }; // x: 0.12..0.27 (anchor의 왼쪽 ~39% 가림)
  for (let y = Math.floor(leftOccluder.y * H); y < Math.floor((leftOccluder.y + leftOccluder.h) * H); y += 1) {
    for (let x = Math.floor(leftOccluder.x * W); x < Math.floor((leftOccluder.x + leftOccluder.w) * W); x += 1) {
      const p = (y * W + x) * 4;
      partialFrame.data[p] = 10;
      partialFrame.data[p + 1] = 35;
      partialFrame.data[p + 2] = 230;
    }
  }
  const partialFeat = extractFrameFeatures(partialFrame.data, W, H);
  const visRes = computeVisibleAppearanceSim(partialFeat, anchorRect, [leftOccluder], anchorTpl);
  assert.ok(visRes.visibleRatio > 0.5 && visRes.visibleRatio < 0.75);
  assert.ok(visRes.sim > 0.85, `가시 영역만 비교하면 원래 얼굴과 높은 유사도(>0.85) 유지: sim=${visRes.sim}`);

  // 3) refineTrackedTrajectory: 1프레임 스파이크 제거 + 2프레임 겹침 가림 구간 양끝 앵커 선형 브리지
  const rawSamples = [
    { t: 0.0, x: 0.1, y: 0.3, w: 0.16, h: 0.24, reliable: true, overlap: false, occluded: false, confidence: 0.95, isAnchor: true },
    { t: 0.2, x: 0.15, y: 0.3, w: 0.16, h: 0.24, reliable: true, overlap: false, occluded: false, confidence: 0.92, isAnchor: false },
    // t=0.4: 1프레임 이웃 얼굴 튐 스파이크 (정답 0.20 대신 0.38로 튐)
    { t: 0.4, x: 0.38, y: 0.3, w: 0.16, h: 0.24, reliable: true, overlap: true, occluded: false, confidence: 0.7, isAnchor: false },
    { t: 0.6, x: 0.25, y: 0.3, w: 0.16, h: 0.24, reliable: true, overlap: false, occluded: false, confidence: 0.93, isAnchor: false },
    // t=0.8, 1.0: 완전 가림 구간 (정답 0.30, 0.35 인데 정체됨)
    { t: 0.8, x: 0.25, y: 0.3, w: 0.16, h: 0.24, reliable: false, overlap: true, occluded: true, confidence: 0.3, isAnchor: false },
    { t: 1.0, x: 0.25, y: 0.3, w: 0.16, h: 0.24, reliable: false, overlap: true, occluded: true, confidence: 0.28, isAnchor: false },
    { t: 1.2, x: 0.4, y: 0.3, w: 0.16, h: 0.24, reliable: true, overlap: false, occluded: false, confidence: 0.94, isAnchor: false },
  ];
  const refined = refineTrackedTrajectory(rawSamples);
  assert.ok(refined.refinedCount >= 3, `스파이크 1 + 가림 2프레임 이상 보정되어야 함: ${refined.refinedCount}`);
  assert.equal(refined.keyframes[0].x, 0.1, '기준 앵커 원본 보존');
  assert.ok(Math.abs(refined.keyframes[2].x - 0.2) < 0.015, `스파이크가 0.20으로 교정: got=${refined.keyframes[2].x}`);
  assert.ok(Math.abs(refined.keyframes[4].x - 0.3) < 0.015, `가림 프레임1이 0.30으로 보간: got=${refined.keyframes[4].x}`);
  assert.ok(Math.abs(refined.keyframes[5].x - 0.35) < 0.015, `가림 프레임2가 0.35로 보간: got=${refined.keyframes[5].x}`);
});

// -----------------------------------------------------------------------------
// 14. 두 사람 실제 교차(형제 마스크 유무)·정지 대상 앞 횡단·단독 유턴 회귀 검증
// -----------------------------------------------------------------------------
test('두 아이 얼굴 교차 통과 · 정지 대상 횡단 · 단독 유턴 회귀 안전성 검증', () => {
  const W = 240;
  const H = 135;

  function renderPairFrame(faceA, faceB) {
    const base = renderSyntheticFaceFrame(W, H, faceA);
    if (!faceB) return base;
    // 앞 사람 B를 faceA 위에 덧그려 실제 겹침 가림 구현 (약간 다른 톤/어두운 머리)
    const rx = faceB.x * W;
    const ry = faceB.y * H;
    const rw = faceB.w * W;
    const rh = faceB.h * H;
    const cx = rx + rw * 0.5;
    const cy = ry + rh * 0.5;
    const radX = Math.max(1, rw * 0.46);
    const radY = Math.max(1, rh * 0.48);
    for (let y = Math.max(0, Math.floor(ry)); y <= Math.min(H - 1, Math.ceil(ry + rh)); y += 1) {
      for (let x = Math.max(0, Math.floor(rx)); x <= Math.min(W - 1, Math.ceil(rx + rw)); x += 1) {
        const nx = (x - cx) / radX;
        const ny = (y - cy) / radY;
        if (nx * nx + ny * ny > 1.0) continue;
        let r = 228, g = 178, b = 146;
        if (ny < -0.32 + 0.1 * Math.cos(nx * Math.PI)) {
          r = 22; g = 22; b = 28;
        } else if (
          Math.hypot((nx + 0.32) / 0.15, (ny + 0.08) / 0.13) < 1 ||
          Math.hypot((nx - 0.32) / 0.15, (ny + 0.08) / 0.13) < 1
        ) {
          r = 20; g = 26; b = 46;
        } else if (Math.abs(nx) < 0.3 && ny > 0.34 && ny < 0.5) {
          r = 190; g = 68; b = 72;
        }
        const idx = (y * W + x) * 4;
        base.data[idx] = r;
        base.data[idx + 1] = g;
        base.data[idx + 2] = b;
        base.data[idx + 3] = 255;
      }
    }
    return base;
  }

  // 1) 형제 마스크 없이 두 아이 정면 교차 (부분 가림 + 완전 겹침 통과)
  const N = 17;
  const frames = [];
  const facesByFrame = [];
  const truthA = [];
  for (let i = 0; i < N; i += 1) {
    const p = i / (N - 1);
    const rA = { x: 0.14 + p * 0.56, y: 0.28, w: 0.16, h: 0.26 };
    const rB = { x: 0.7 - p * 0.56, y: 0.3, w: 0.16, h: 0.26 };
    truthA.push(rA);
    frames.push({ t: i * 0.15, ...renderPairFrame(rA, rB) });
    const iou = computeIoU(rA, rB);
    const dets = [{ ...rB, score: 0.93 }];
    if (iou < 0.05) {
      dets.push({ ...rA, score: 0.91 });
    } else if (iou < 0.45) {
      if (rA.x < rB.x) {
        dets.push({ x: rA.x, y: rA.y, w: Math.max(0.05, rB.x - rA.x + 0.02), h: rA.h, score: 0.76 });
      } else {
        const vl = Math.min(rA.x + rA.w - 0.05, rB.x + rB.w - 0.02);
        dets.push({ x: vl, y: rA.y, w: Math.max(0.05, rA.x + rA.w - vl), h: rA.h, score: 0.76 });
      }
    }
    facesByFrame.push(dets);
  }
  const crossRes = trackFramesSequence(frames, truthA[0], {
    useFaceAssist: true,
    facesByFrame,
    faceDetectInterval: 1,
    alwaysCheckFaces: true,
  });
  for (let i = 0; i < N; i += 1) {
    const gt = truthA[i];
    const kf = crossRes.keyframes[i];
    const err = Math.hypot((kf.x + kf.w / 2) - (gt.x + gt.w / 2), (kf.y + kf.h / 2) - (gt.y + gt.h / 2));
    assert.ok(err < 0.03, `교차 프레임 ${i} 중심 오차 초과(ID-Switch 의심): ${err.toFixed(4)}`);
  }

  // 2) 정지해 있는 뒷 아이 A 앞을 앞 아이 B가 횡단 -> B에게 끌려가지 않고 A 위치 고정 유지
  const statFrames = [];
  const statFaces = [];
  const rAStat = { x: 0.42, y: 0.28, w: 0.16, h: 0.26 };
  for (let i = 0; i < 15; i += 1) {
    const p = i / 14;
    const rB = { x: 0.72 - p * 0.6, y: 0.3, w: 0.17, h: 0.27 };
    statFrames.push({ t: i * 0.15, ...renderPairFrame(rAStat, rB) });
    const iou = computeIoU(rAStat, rB);
    const dets = [{ ...rB, score: 0.94 }];
    if (iou < 0.08) dets.push({ ...rAStat, score: 0.9 });
    else if (iou < 0.45) {
      if (rAStat.x < rB.x) dets.push({ x: rAStat.x, y: rAStat.y, w: Math.max(0.05, rB.x - rAStat.x + 0.015), h: rAStat.h, score: 0.75 });
      else {
        const vl = Math.min(rAStat.x + rAStat.w - 0.05, rB.x + rB.w - 0.015);
        dets.push({ x: vl, y: rAStat.y, w: Math.max(0.05, rAStat.x + rAStat.w - vl), h: rAStat.h, score: 0.75 });
      }
    }
    statFaces.push(dets);
  }
  const statRes = trackFramesSequence(statFrames, rAStat, {
    useFaceAssist: true,
    facesByFrame: statFaces,
    faceDetectInterval: 1,
    alwaysCheckFaces: true,
  });
  for (let i = 0; i < 15; i += 1) {
    const kf = statRes.keyframes[i];
    const err = Math.hypot((kf.x + kf.w / 2) - (rAStat.x + rAStat.w / 2), (kf.y + kf.h / 2) - (rAStat.y + rAStat.h / 2));
    assert.ok(err < 0.025, `정지 A 앞 횡단 프레임 ${i} 오차 초과: ${err.toFixed(4)}`);
  }

  // 3) 단독 아이 유턴(오른쪽 이동 -> 왼쪽 복귀) 회귀 검증
  const uturnFrames = [];
  const uturnFaces = [];
  const uturnTruth = [];
  for (let i = 0; i < 13; i += 1) {
    const x = i <= 6 ? 0.2 + i * 0.04 : 0.44 - (i - 6) * 0.04;
    const r = { x, y: 0.3, w: 0.16, h: 0.26 };
    uturnTruth.push(r);
    uturnFrames.push({ t: i * 0.15, ...renderSyntheticFaceFrame(W, H, r) });
    uturnFaces.push([{ ...r, score: 0.92 }]);
  }
  const uturnRes = trackFramesSequence(uturnFrames, uturnTruth[0], {
    useFaceAssist: true,
    facesByFrame: uturnFaces,
    faceDetectInterval: 1,
    alwaysCheckFaces: true,
  });
  for (let i = 0; i < 13; i += 1) {
    const err = Math.hypot(uturnRes.keyframes[i].x - uturnTruth[i].x, uturnRes.keyframes[i].y - uturnTruth[i].y);
    assert.ok(err < 0.02, `단독 유턴 프레임 ${i} 오차 초과: ${err.toFixed(4)}`);
  }
});

// -----------------------------------------------------------------------------
// 15. 머리 전체(targetMode: 'head') 비대칭 확장 · 피부톤 원박스 검증 · 뒤통수(고개 돌림) 연속 추적
// -----------------------------------------------------------------------------
test('머리 전체 모드(head): 비대칭 정수리·귀 확장, 피부톤 원박스 유지, 뒤통수 구간 연속 추적 검증', async () => {
  assert.equal(TRACK_TARGET_MODES.face.key, 'face');
  assert.equal(TRACK_TARGET_MODES.head.key, 'head');

  // 1) 비대칭 확장: 상단(정수리·머리카락)이 하단(턱)보다 크게 확장되고 좌우(귀)도 충분히 확장
  const rawFace = { x: 0.4, y: 0.35, w: 0.12, h: 0.18 };
  const headBox = expandFaceToHeadRect(rawFace, 0.18);
  const topAdded = rawFace.y - headBox.y;
  const bottomAdded = headBox.y + headBox.h - (rawFace.y + rawFace.h);
  const leftAdded = rawFace.x - headBox.x;
  assert.ok(topAdded > bottomAdded * 2.5, `상단 확장(${topAdded.toFixed(3)})이 하단(${bottomAdded.toFixed(3)})보다 충분히 커야 함`);
  assert.ok(leftAdded > rawFace.w * 0.25, `좌우 귀·옆머리 확장 확인: ${leftAdded.toFixed(3)}`);
  assert.ok(headBox.w > rawFace.w * 1.5 && headBox.h > rawFace.h * 1.55);

  // 2) 머리 전체 모드에서도 진짜 얼굴은 통과하고 파란 사물은 원박스 피부톤 검증으로 기각
  const W = 200;
  const H = 120;
  const faceR = { x: 0.2, y: 0.35, w: 0.14, h: 0.22 };
  const blueR = { x: 0.65, y: 0.35, w: 0.14, h: 0.22 };
  const frame = renderSyntheticFaceFrame(W, H, faceR);
  for (let y = Math.floor(blueR.y * H); y < Math.floor((blueR.y + blueR.h) * H); y += 1) {
    for (let x = Math.floor(blueR.x * W); x < Math.floor((blueR.x + blueR.w) * W); x += 1) {
      const p = (y * W + x) * 4;
      frame.data[p] = 15; frame.data[p + 1] = 65; frame.data[p + 2] = 220;
    }
  }
  const feat = extractFrameFeatures(frame.data, W, H);
  const headDet = await detectFacesInSource(
    { width: W, height: H },
    {
      detector: async () => [
        { ...faceR, score: 0.8 },
        { ...blueR, score: 0.82 },
      ],
      targetMode: 'head',
      paddingRatio: 0.18,
      frameFeatures: feat,
      validateSkinTone: true,
    }
  );
  assert.equal(headDet.faces.length, 1, '머리 전체 모드에서도 파란 사물은 기각되고 진짜 얼굴만 머리 크기로 확장');
  assert.ok(headDet.faces[0].y < faceR.y - 0.08, '머리 전체 박스는 얼굴 상단 위로 확장되어야 함');
  assert.ok(headDet.faces[0].h > faceR.h * 1.5);

  // 3) computeHeadRegionScore: 뒤통수(짙은 갈색 머리카락 타원, 피부 0%)는 유효한 머리로 인정 vs 평평한 파란 벽은 기각
  function renderBackOfHeadFrame(rect) {
    const data = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y += 1) {
      for (let x = 0; x < W; x += 1) {
        const idx = (y * W + x) * 4;
        const checker = ((Math.floor(x / 20) + Math.floor(y / 20)) % 2) * 8;
        data[idx] = 185 + checker; data[idx + 1] = 198 + checker; data[idx + 2] = 212; data[idx + 3] = 255;
      }
    }
    const rx = rect.x * W, ry = rect.y * H, rw = rect.w * W, rh = rect.h * H;
    const cx = rx + rw * 0.5, cy = ry + rh * 0.5;
    for (let y = Math.max(0, Math.floor(ry)); y <= Math.min(H - 1, Math.ceil(ry + rh)); y += 1) {
      for (let x = Math.max(0, Math.floor(rx)); x <= Math.min(W - 1, Math.ceil(rx + rw)); x += 1) {
        const nx = (x - cx) / (rw * 0.46);
        const ny = (y - cy) / (rh * 0.48);
        if (nx * nx + ny * ny > 1) continue;
        // 짙은 갈색~검정 머리카락 결(약간의 하이라이트 질감)
        const strand = ((x * 3 + y) % 5) * 6;
        const idx = (y * W + x) * 4;
        data[idx] = 44 + strand;
        data[idx + 1] = 30 + Math.floor(strand * 0.7);
        data[idx + 2] = 22 + Math.floor(strand * 0.5);
        data[idx + 3] = 255;
      }
    }
    return { data, width: W, height: H };
  }

  const backRect = { x: 0.35, y: 0.25, w: 0.2, h: 0.32 };
  const backFeat = extractFrameFeatures(renderBackOfHeadFrame(backRect).data, W, H);
  const backScore = computeHeadRegionScore(backFeat, backRect);
  assert.equal(backScore.isHeadLike, true, `뒤통수(머리카락 윤곽)는 유효한 머리 영역으로 인정되어야 함: ${JSON.stringify(backScore)}`);
  const wallScore = computeHeadRegionScore(feat, blueR);
  assert.equal(wallScore.isHeadLike, false, `파란 사물 영역은 머리 영역에서 기각되어야 함: ${JSON.stringify(wallScore)}`);

  // 4) trackMaskInVideo(targetMode: 'head', faceOnlyMode: true): 정면 -> 뒤통수(얼굴 미검출) 이동 구간 연속 추적 검증
  const headAtTime = (t) => ({ x: 0.16 + t * 0.22, y: 0.24, w: 0.2, h: 0.32 });
  const mockVideo = { duration: 2.0, videoWidth: W, videoHeight: H, readyState: 4, paused: true, currentTime: 0, pause() {} };
  const clip = { id: 'clp_head', trimStart: 0, trimEnd: 1.5, duration: 1.5 };
  const mask = { id: 'msk_head', clipId: 'clp_head', localStart: 0, localEnd: 1.5, keyframes: [{ t: 0, ...headAtTime(0) }] };

  const headTrackRes = await trackMaskInVideo(mockVideo, clip, mask, {
    direction: 'forward',
    fromLocalTime: 0,
    preset: 'fast',
    useFaceAssist: true,
    targetMode: 'head',
    faceOnlyMode: true,
    detector: async (src) => {
      // 초반(t<=0.3)만 얼굴이 보이고 이후(t>0.3)는 완전히 뒤돌아선 뒤통수(얼굴 0건!) 시뮬레이션
      if (src.t <= 0.3) {
        const h = headAtTime(src.t);
        // 얼굴 영역(머리 박스 내부 하단 중앙) 반환 -> tracker가 head로 비대칭 확장
        return [{ x: h.x + h.w * 0.18, y: h.y + h.h * 0.31, w: h.w * 0.64, h: h.h * 0.58, score: 0.94 }];
      }
      return [];
    },
    captureFrame: async (v, t) => {
      v.currentTime = t;
      const r = headAtTime(t);
      // t>0.3부터는 뒤통수(머리카락만 있는 머리) 렌더링
      const img = t <= 0.3 ? renderSyntheticFaceFrame(W, H, r) : renderBackOfHeadFrame(r);
      return { ...img, t };
    },
  });

  assert.equal(headTrackRes.targetMode, 'head');
  const endKf = headTrackRes.keyframes[headTrackRes.keyframes.length - 1];
  const expectedEnd = headAtTime(1.5);
  const endErr = Math.hypot(endKf.x - expectedEnd.x, endKf.y - expectedEnd.y);
  assert.ok(endErr < 0.045, `뒤통수 이동 구간에서도 머리 전체 추적이 따라가야 함 (end=${endKf.x.toFixed(3)}, expected=${expectedEnd.x.toFixed(3)}, err=${endErr.toFixed(3)})`);
});

// -----------------------------------------------------------------------------
// 16. 얼굴 색상 구분: 원형 흰색 공(실내 따뜻한 조명 미색 포함)·축구공·원색 공 차단 vs 밝은 아기 피부 통과
// -----------------------------------------------------------------------------
test('얼굴 색상 구분: 원형 흰색 공·미색 공·축구공·네온 공 오탐 차단 및 밝은 아기 피부 통과', async () => {
  const W = 240;
  const H = 135;
  const faceRect = { x: 0.1, y: 0.25, w: 0.18, h: 0.3 };
  const whiteBallRect = { x: 0.4, y: 0.25, w: 0.18, h: 0.3 }; // 실내 조명 아래 따뜻한 흰색 공 (246, 239, 229)
  const soccerBallRect = { x: 0.7, y: 0.25, w: 0.18, h: 0.3 }; // 흑백 축구공
  const frame = renderSyntheticFaceFrame(W, H, faceRect);

  function drawRoundBall(targetData, rect, colorFn) {
    const rx = rect.x * W, ry = rect.y * H, rw = rect.w * W, rh = rect.h * H;
    const cx = rx + rw / 2, cy = ry + rh / 2;
    for (let y = Math.max(0, Math.floor(ry)); y <= Math.min(H - 1, Math.ceil(ry + rh)); y += 1) {
      for (let x = Math.max(0, Math.floor(rx)); x <= Math.min(W - 1, Math.ceil(rx + rw)); x += 1) {
        const nx = (x - cx) / (rw * 0.48);
        const ny = (y - cy) / (rh * 0.48);
        if (nx * nx + ny * ny > 1) continue;
        const [r, g, b] = colorFn(nx, ny);
        const idx = (y * W + x) * 4;
        targetData[idx] = r; targetData[idx + 1] = g; targetData[idx + 2] = b; targetData[idx + 3] = 255;
      }
    }
  }

  // 따뜻한 실내 조명 아래 흰색 공 (기존 느슨한 Cr>=130 필터를 통과하던 케이스!)
  drawRoundBall(frame.data, whiteBallRect, (nx, ny) => {
    const shade = Math.max(0, Math.min(1, 1 - Math.hypot(nx + 0.2, ny + 0.2) * 0.35));
    return [
      Math.round(205 + shade * 41), // 205..246
      Math.round(199 + shade * 40), // 199..239
      Math.round(191 + shade * 38), // 191..229
    ];
  });
  // 흑백 축구공 (흰색 + 검정 오각형)
  drawRoundBall(frame.data, soccerBallRect, (nx, ny) => {
    const isPatch = (Math.abs(nx) < 0.25 && Math.abs(ny) < 0.25) || (Math.abs(nx - 0.55) < 0.2 && ny > 0.2);
    return isPatch ? [32, 34, 36] : [244, 242, 238];
  });

  const feat = extractFrameFeatures(frame.data, W, H);

  // 1) 색상 프로파일 분석 검증
  const faceProf = analyzeFaceColorProfile(feat, faceRect, 0.9);
  const whiteProf = analyzeFaceColorProfile(feat, whiteBallRect, 0.95);
  const soccerProf = analyzeFaceColorProfile(feat, soccerBallRect, 0.95);

  assert.equal(faceProf.isValidFaceColor, true, `진짜 얼굴은 통과해야 함: ${JSON.stringify(faceProf)}`);
  assert.equal(whiteProf.isValidFaceColor, false, `따뜻한 흰색 공은 차단되어야 함: ${JSON.stringify(whiteProf)}`);
  assert.equal(whiteProf.rejectReason, 'white_object');
  assert.equal(soccerProf.isValidFaceColor, false, `흑백 축구공은 차단되어야 함: ${JSON.stringify(soccerProf)}`);

  // 2) detectFacesInSource: 높은 점수로 들어온 흰색 공·축구공도 색상 필터에서 완전 제거
  const detRes = await detectFacesInSource(
    { width: W, height: H },
    {
      detector: async () => [
        { ...faceRect, score: 0.78 },
        { ...whiteBallRect, score: 0.96 },
        { ...soccerBallRect, score: 0.94 },
      ],
      paddingRatio: 0,
      frameFeatures: feat,
      validateSkinTone: true,
    }
  );
  assert.equal(detRes.faces.length, 1, '진짜 얼굴 1개만 남고 흰색 공·축구공은 모두 제거되어야 함');
  assert.ok(Math.abs(detRes.faces[0].x - faceRect.x) < 0.01);

  // 3) fuseFaceDetection: 추적 중 얼굴 보정 단계에서도 원형 흰색 공이 바로 앞에 나타나면 차단
  const anchorTpl = extractPatchTemplate(feat, faceRect);
  const fusedBall = fuseFaceDetection(whiteBallRect, [{ ...whiteBallRect, score: 0.97 }], whiteBallRect, 0.6, {
    currFeatures: feat,
    anchorTemplate: anchorTpl,
    anchorColorProfile: faceProf,
  });
  assert.equal(fusedBall.fused, false, '얼굴 보정 단계에서도 원형 흰색 공은 즉시 기각되어야 함');

  // 4) 머리 전체 모드 computeHeadRegionScore에서도 흰색 공은 머리로 오인하지 않음
  const whiteHeadCheck = computeHeadRegionScore(feat, whiteBallRect);
  assert.equal(whiteHeadCheck.isHeadLike, false, `흰색 공은 머리 영역에서도 차단되어야 함: ${JSON.stringify(whiteHeadCheck)}`);

  // 5) 매우 밝은 아기 피부(244, 214, 194)는 흰색 공으로 오차단되지 않고 정상 통과
  const babyFrame = renderSyntheticFaceFrame(W, H, null);
  drawRoundBall(babyFrame.data, faceRect, (nx, ny) => {
    if (ny < -0.35) return [48, 34, 26]; // 머리카락
    if (Math.hypot((nx + 0.3) / 0.14, (ny + 0.06) / 0.12) < 1 || Math.hypot((nx - 0.3) / 0.14, (ny + 0.06) / 0.12) < 1) {
      return [28, 30, 44]; // 눈
    }
    return [244, 214, 194]; // 밝은 아기 피부
  });
  const babyFeat = extractFrameFeatures(babyFrame.data, W, H);
  const babyProf = analyzeFaceColorProfile(babyFeat, faceRect, 0.85);
  assert.equal(babyProf.isValidFaceColor, true, `밝은 아기 피부는 정상 통과해야 함: ${JSON.stringify(babyProf)}`);
});

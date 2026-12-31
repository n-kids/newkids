/**
 * 뉴키즈 홍보 동영상 편집기 — 하이브리드 초상권 마스크 자동 추적 · 얼굴 감지 엔진
 * 순수 Vanilla JS (UMD-lite: 브라우저 window.NKVideoTracker / Node CommonJS 공용, 무번들러)
 *
 * 구성:
 * 1. 하이브리드 얼굴 감지 (Chromium Shape Detection API -> jsDelivr MediaPipe FaceDetector -> 오프라인 안전 폴백)
 * 2. 무의존 순수 JS 패치 추적기 (ZNCC 휘도 상관 + 64-bin RGB 히스토그램 Bhattacharyya + 다중 스케일 Coarse-to-Fine)
 * 3. 하이브리드 얼굴 보조 융합 (드리프트 보정 및 비얼굴/뒤통수 대상 무중단 패치 폴백)
 * 4. 비디오 시크 추적 오케스트레이터 (정방향/역방향/양방향, AbortSignal 취소, 진행률 콜백)
 * 5. 4D Ramer-Douglas-Peucker 키프레임 단순화 및 방향별 병합
 */
(function (root, factory) {
  'use strict';
  const api = factory(root);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.NKVideoTracker = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  const MEDIAPIPE_VISION_BUNDLE_URL =
    'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs';
  const MEDIAPIPE_VISION_FALLBACK_BUNDLE_URL =
    'https://unpkg.com/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs';
  const MEDIAPIPE_WASM_ROOT =
    'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm';
  const MEDIAPIPE_WASM_FALLBACK_ROOT =
    'https://unpkg.com/@mediapipe/tasks-vision@0.10.14/wasm';
  const MEDIAPIPE_FACE_MODEL_URL =
    'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite';

  const TRACK_PRESETS = Object.freeze({
    fast: Object.freeze({ key: 'fast', label: '빠름', stepSec: 0.25 }),
    balanced: Object.freeze({ key: 'balanced', label: '균형', stepSec: 0.15 }),
    precise: Object.freeze({ key: 'precise', label: '정밀', stepSec: 0.08 }),
  });

  const FACE_SENSITIVITY_PRESETS = Object.freeze({
    sensitive: Object.freeze({ key: 'sensitive', label: '민감 (작은·측면 얼굴)', minScore: 0.35 }),
    normal: Object.freeze({ key: 'normal', label: '기본 (권장 · 사물 오탐 억제)', minScore: 0.5 }),
    strict: Object.freeze({ key: 'strict', label: '엄격 (확실한 정면 얼굴만)', minScore: 0.65 }),
  });

  const DEFAULT_WORK_WIDTH = 240;
  const DEFAULT_SEARCH_RADIUS_RATIO = 0.18;
  const DEFAULT_FACE_PADDING = 0.18;
  const DEFAULT_SIMPLIFY_EPSILON = 0.008;
  const DEFAULT_MIN_SIZE = 0.03;
  const DEFAULT_MAX_SIZE = 0.85;
  const DEFAULT_SEEK_TIMEOUT_MS = 4000;
  const DEFAULT_FACE_INIT_TIMEOUT_MS = 12000;
  const MEDIAPIPE_RETRY_COOLDOWN_MS = 30000;
  const DEFAULT_SCALES = Object.freeze([0.94, 1.0, 1.06]);
  const HIST_BINS = 64; // 4 x 4 x 4 RGB 양자화 히스토그램

  // 얼굴 감지기 런타임 캐시
  let cachedNativeDetector = null;
  let nativeDetectorFailed = false;
  let cachedMediaPipeDetector = null;
  let mediaPipeInitPromise = null;
  let mediaPipeLastError = null;
  let mediaPipeFailedAt = 0;
  let activeFaceEngine = 'uninitialized';

  // ---------------------------------------------------------------------------
  // 공통 수학 · 좌표 · 보간 유틸리티
  // ---------------------------------------------------------------------------

  function clamp(value, min, max) {
    if (!Number.isFinite(value)) return min;
    return Math.min(max, Math.max(min, value));
  }

  function round3(value) {
    if (!Number.isFinite(value)) return 0;
    return Math.round(value * 1000) / 1000;
  }

  /**
   * 정규화 사각형(0..1)을 안전 범위 내로 클램핑
   * @param {{ x: number, y: number, w: number, h: number }} rect
   * @param {number} [minSize=0.03]
   * @param {number} [maxSize=0.85]
   * @returns {{ x: number, y: number, w: number, h: number }}
   */
  function clampRect(rect, minSize, maxSize) {
    const minS = Number.isFinite(minSize) ? clamp(minSize, 0.005, 0.5) : DEFAULT_MIN_SIZE;
    const maxS = Number.isFinite(maxSize) ? clamp(maxSize, minS, 1.0) : DEFAULT_MAX_SIZE;
    const src = rect && typeof rect === 'object' ? rect : {};
    const w = clamp(Number.isFinite(src.w) ? src.w : 0.16, minS, maxS);
    const h = clamp(Number.isFinite(src.h) ? src.h : 0.16, minS, maxS);
    const x = clamp(Number.isFinite(src.x) ? src.x : 0.42, 0, Math.max(0, 1 - w));
    const y = clamp(Number.isFinite(src.y) ? src.y : 0.42, 0, Math.max(0, 1 - h));
    return { x, y, w, h };
  }

  /**
   * 키프레임 객체를 3자리 반올림 및 [0, 1] 클램핑으로 정규화
   * @param {{ t: number, x: number, y: number, w: number, h: number }} kf
   * @returns {{ t: number, x: number, y: number, w: number, h: number }}
   */
  function normalizeKeyframe(kf) {
    const src = kf && typeof kf === 'object' ? kf : {};
    const w = round3(clamp(Number.isFinite(src.w) ? src.w : 0.16, 0.005, 1));
    const h = round3(clamp(Number.isFinite(src.h) ? src.h : 0.16, 0.005, 1));
    const x = round3(clamp(Number.isFinite(src.x) ? src.x : 0, 0, Math.max(0, round3(1 - w))));
    const y = round3(clamp(Number.isFinite(src.y) ? src.y : 0, 0, Math.max(0, round3(1 - h))));
    const t = round3(Math.max(0, Number.isFinite(src.t) ? src.t : 0));
    return { t, x, y, w, h };
  }

  /**
   * 두 정규화 사각형 간의 IoU(Intersection over Union) 계산
   */
  function computeIoU(a, b) {
    if (!a || !b) return 0;
    const x1 = Math.max(a.x, b.x);
    const y1 = Math.max(a.y, b.y);
    const x2 = Math.min(a.x + a.w, b.x + b.w);
    const y2 = Math.min(a.y + a.h, b.y + b.h);
    const interW = Math.max(0, x2 - x1);
    const interH = Math.max(0, y2 - y1);
    const interArea = interW * interH;
    if (interArea <= 0) return 0;
    const areaA = Math.max(0, a.w) * Math.max(0, a.h);
    const areaB = Math.max(0, b.w) * Math.max(0, b.h);
    const unionArea = areaA + areaB - interArea;
    return unionArea > 0 ? clamp(interArea / unionArea, 0, 1) : 0;
  }

  /**
   * 감지된 얼굴 박스를 패딩 비율만큼 확장하고 [0, 1]로 클램핑
   * 아이 얼굴 전체(이마·턱·양 볼)를 여유 있게 덮기 위해 기본 약 18% 확장
   */
  function expandFaceRect(rect, paddingRatio) {
    const pad = Number.isFinite(paddingRatio) ? Math.max(0, paddingRatio) : DEFAULT_FACE_PADDING;
    const rx = Number.isFinite(rect && rect.x) ? rect.x : 0;
    const ry = Number.isFinite(rect && rect.y) ? rect.y : 0;
    const rw = Number.isFinite(rect && rect.w) ? Math.max(0, rect.w) : 0;
    const rh = Number.isFinite(rect && rect.h) ? Math.max(0, rect.h) : 0;
    const padW = rw * pad;
    const padH = rh * pad;

    const x1 = clamp(rx - padW * 0.5, 0, 1);
    const y1 = clamp(ry - padH * 0.5, 0, 1);
    const x2 = clamp(rx + rw + padW * 0.5, 0, 1);
    const y2 = clamp(ry + rh + padH * 0.5, 0, 1);
    return {
      x: x1,
      y: y1,
      w: Math.max(0.01, x2 - x1),
      h: Math.max(0.01, y2 - y1),
    };
  }

  /**
   * NKVideoState 미로드 환경에서도 동작하는 자체 마스크 보간 평가 함수
   */
  function evaluateMaskFallback(mask, localTime) {
    if (root && root.NKVideoState && typeof root.NKVideoState.evaluateMaskAt === 'function') {
      const evaluated = root.NKVideoState.evaluateMaskAt(mask, localTime);
      if (evaluated) return evaluated;
    }
    if (!mask || !Array.isArray(mask.keyframes) || mask.keyframes.length === 0) return null;
    const sorted = mask.keyframes
      .filter((kf) => kf && Number.isFinite(kf.t))
      .slice()
      .sort((a, b) => a.t - b.t);
    if (sorted.length === 0) return null;
    if (!Number.isFinite(localTime) || localTime <= sorted[0].t) {
      return { x: sorted[0].x, y: sorted[0].y, w: sorted[0].w, h: sorted[0].h };
    }
    const last = sorted[sorted.length - 1];
    if (localTime >= last.t) {
      return { x: last.x, y: last.y, w: last.w, h: last.h };
    }
    for (let i = 0; i < sorted.length - 1; i += 1) {
      const a = sorted[i];
      const b = sorted[i + 1];
      if (localTime >= a.t && localTime <= b.t) {
        const span = b.t - a.t;
        if (span <= 0) return { x: a.x, y: a.y, w: a.w, h: a.h };
        const alpha = (localTime - a.t) / span;
        return {
          x: a.x + (b.x - a.x) * alpha,
          y: a.y + (b.y - a.y) * alpha,
          w: a.w + (b.w - a.w) * alpha,
          h: a.h + (b.h - a.h) * alpha,
        };
      }
    }
    return { x: last.x, y: last.y, w: last.w, h: last.h };
  }

  function withTimeout(promise, timeoutMs, timeoutMessage) {
    const ms = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : DEFAULT_FACE_INIT_TIMEOUT_MS;
    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        reject(new Error(timeoutMessage || '작업 제한 시간을 초과했습니다.'));
      }, ms);
      Promise.resolve(promise).then(
        (val) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(val);
        },
        (err) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          reject(err);
        }
      );
    });
  }

  // ---------------------------------------------------------------------------
  // 1. 하이브리드 얼굴 감지 (Native Shape Detection API -> MediaPipe -> 안전 폴백)
  // ---------------------------------------------------------------------------

  function getSourceDimensions(source) {
    if (!source || typeof source !== 'object') return { width: 0, height: 0 };
    const width =
      (Number.isFinite(source.videoWidth) && source.videoWidth > 0 && source.videoWidth) ||
      (Number.isFinite(source.naturalWidth) && source.naturalWidth > 0 && source.naturalWidth) ||
      (Number.isFinite(source.width) && source.width > 0 && source.width) ||
      0;
    const height =
      (Number.isFinite(source.videoHeight) && source.videoHeight > 0 && source.videoHeight) ||
      (Number.isFinite(source.naturalHeight) && source.naturalHeight > 0 && source.naturalHeight) ||
      (Number.isFinite(source.height) && source.height > 0 && source.height) ||
      0;
    return { width, height };
  }

  function resolveMinScore(options) {
    const opts = options || {};
    if (Number.isFinite(opts.minScore)) return clamp(opts.minScore, 0.05, 0.99);
    const key = opts.sensitivity || opts.faceSensitivity;
    if (key && FACE_SENSITIVITY_PRESETS[key]) {
      return FACE_SENSITIVITY_PRESETS[key].minScore;
    }
    return FACE_SENSITIVITY_PRESETS.normal.minScore;
  }

  /**
   * 겹치는 중복 얼굴 감지 박스 제거 (Non-Maximum Suppression)
   */
  function nmsFaces(faces, iouThreshold, maxFaces) {
    if (!Array.isArray(faces) || faces.length <= 1) return Array.isArray(faces) ? faces.slice() : [];
    const thresh = Number.isFinite(iouThreshold) ? iouThreshold : 0.45;
    const limit = Number.isFinite(maxFaces) && maxFaces > 0 ? maxFaces : 24;
    const sorted = faces
      .slice()
      .sort((a, b) => (b.score || 0) - (a.score || 0) || b.w * b.h - a.w * a.h);
    const kept = [];
    for (let i = 0; i < sorted.length; i += 1) {
      const cand = sorted[i];
      let dup = false;
      for (let j = 0; j < kept.length; j += 1) {
        if (computeIoU(cand, kept[j]) >= thresh) {
          dup = true;
          break;
        }
      }
      if (!dup) {
        kept.push(cand);
        if (kept.length >= limit) break;
      }
    }
    return kept;
  }

  /**
   * MediaPipe 6점 얼굴 랜드마크(우안, 좌안, 코끝, 입, 우귀, 좌귀) 기하 구조 검증
   * 풍선·인형·벽 장식·손·옷 패턴 등 사물 오탐지는 눈-코-입 수직/수평 배치가 깨져 있어 즉시 걸러진다.
   */
  function validateFaceKeypoints(keypoints, box, srcW, srcH) {
    if (!Array.isArray(keypoints) || keypoints.length < 4) return true;
    const pts = [];
    for (let i = 0; i < Math.min(4, keypoints.length); i += 1) {
      const kp = keypoints[i];
      if (!kp || !Number.isFinite(kp.x) || !Number.isFinite(kp.y)) return true;
      const kx = kp.x > 1.5 && srcW > 1 ? kp.x / srcW : kp.x;
      const ky = kp.y > 1.5 && srcH > 1 ? kp.y / srcH : kp.y;
      pts.push({ x: kx, y: ky });
    }
    const [rightEye, leftEye, nose, mouth] = pts;
    const padX = box.w * 0.28;
    const padY = box.h * 0.28;
    for (let i = 0; i < 4; i += 1) {
      const p = pts[i];
      if (
        p.x < box.x - padX ||
        p.x > box.x + box.w + padX ||
        p.y < box.y - padY ||
        p.y > box.y + box.h + padY
      ) {
        return false;
      }
    }
    // 양쪽 눈 간격이 지나치게 좁거나 박스 너비를 초과하면 사물 패턴으로 판정
    const eyeDist = Math.hypot(leftEye.x - rightEye.x, leftEye.y - rightEye.y);
    if (eyeDist < box.w * 0.1 || eyeDist > box.w * 0.9) {
      return false;
    }
    // 입(mouth)은 양쪽 눈 평균보다 아래쪽에 위치해야 함 (거꾸로 된 문양·배경 오탐 차단)
    const eyeMidY = (rightEye.y + leftEye.y) * 0.5;
    if (mouth.y <= eyeMidY + box.h * 0.06) {
      return false;
    }
    // 코는 입보다 지나치게 아래에 있을 수 없음
    if (nose.y > mouth.y + box.h * 0.12) {
      return false;
    }
    return true;
  }

  /**
   * 픽셀 종횡비 및 최소/최대 크기 검증 (길쭉한 팔·기둥, 납작한 간판·책상 등 비얼굴 박스 차단)
   */
  function isValidFaceGeometry(box, srcW, srcH) {
    if (!box || box.w <= 0 || box.h <= 0) return false;
    if (box.w > 0.9 || box.h > 0.9) return false;
    if (srcW > 1 && srcH > 1) {
      const pixW = box.w * srcW;
      const pixH = box.h * srcH;
      if (pixW < 10 || pixH < 10) return false;
      const aspect = pixW / pixH;
      if (aspect < 0.52 || aspect > 1.75) return false;
    }
    return true;
  }

  /**
   * 실제 픽셀 프레임/소스에서 감지된 박스 중앙 60% 영역의 YCbCr 피부톤 비율 계산
   * - 단색 합성 이미지(테스트 PNG 등 전체 분산이 거의 0)에서는 null을 반환해 오차단을 방지
   */
  function computeSkinToneRatio(features, normBox) {
    if (!features || !features.r || !features.g || !features.b || !features.width || !features.height) {
      return null;
    }
    const W = features.width;
    const H = features.height;

    // 전체 프레임이 단색(분산 < 2)이면 합성 테스트 이미지로 간주하고 피부톤 필터 생략
    const gray = features.gray;
    if (gray && gray.length > 0) {
      const step = Math.max(1, Math.floor(gray.length / 64));
      let minG = 255;
      let maxG = 0;
      for (let i = 0; i < gray.length; i += step) {
        if (gray[i] < minG) minG = gray[i];
        if (gray[i] > maxG) maxG = gray[i];
      }
      if (maxG - minG < 3) return null;
    }

    const x0 = clamp(Math.floor((normBox.x + normBox.w * 0.2) * W), 0, W - 1);
    const x1 = clamp(Math.ceil((normBox.x + normBox.w * 0.8) * W), x0 + 1, W);
    const y0 = clamp(Math.floor((normBox.y + normBox.h * 0.2) * H), 0, H - 1);
    const y1 = clamp(Math.ceil((normBox.y + normBox.h * 0.8) * H), y0 + 1, H);

    let total = 0;
    let skin = 0;
    for (let y = y0; y < y1; y += 1) {
      const row = y * W;
      for (let x = x0; x < x1; x += 1) {
        const idx = row + x;
        const r = features.r[idx];
        const g = features.g[idx];
        const b = features.b[idx];
        const Y = 0.299 * r + 0.587 * g + 0.114 * b;
        const Cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
        const Cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
        if (Y >= 35 && Cb >= 74 && Cb <= 132 && Cr >= 130 && Cr <= 178) {
          skin += 1;
        }
        total += 1;
      }
    }
    return total > 0 ? skin / total : null;
  }

  function extractFeaturesFromVisualSource(source, dims) {
    if (!source || !dims || dims.width < 16 || dims.height < 16) return null;
    const isDomDrawable =
      typeof HTMLVideoElement !== 'undefined' && source instanceof HTMLVideoElement
        ? source.videoWidth > 0
        : typeof HTMLImageElement !== 'undefined' && source instanceof HTMLImageElement
          ? source.naturalWidth > 0
          : typeof HTMLCanvasElement !== 'undefined' && source instanceof HTMLCanvasElement
            ? source.width > 0
            : typeof OffscreenCanvas !== 'undefined' && source instanceof OffscreenCanvas
              ? source.width > 0
              : false;
    if (!isDomDrawable) return null;

    const maxW = 160;
    const scale = dims.width > maxW ? maxW / dims.width : 1;
    const cw = Math.max(16, Math.round(dims.width * scale));
    const ch = Math.max(16, Math.round(dims.height * scale));
    const c = createScratchCanvas(cw, ch);
    const ctx = c && typeof c.getContext === 'function' ? c.getContext('2d', { willReadFrequently: true }) : null;
    if (!ctx || !c) return null;
    try {
      ctx.drawImage(source, 0, 0, cw, ch);
      const imgData = ctx.getImageData(0, 0, cw, ch);
      return extractFrameFeatures(imgData.data, cw, ch, { maxWorkWidth: maxW });
    } catch (_) {
      return null;
    }
  }

  function filterFacesBySkinTone(faces, features) {
    if (!Array.isArray(faces) || faces.length === 0 || !features) return faces;
    return faces.filter((f) => {
      const ratio = computeSkinToneRatio(features, f);
      if (ratio === null) return true;
      // 매우 높은 확신(>= 0.78)은 3% 이상, 일반 후보는 8% 이상 피부톤이 있어야 진짜 사람 얼굴로 채택
      const minRatio = (f.score || 0) >= 0.78 ? 0.03 : 0.08;
      return ratio >= minRatio;
    });
  }

  function normalizeRawDetections(rawResult, srcW, srcH, options) {
    const opts = options || {};
    const paddingRatio = Number.isFinite(opts.paddingRatio) ? opts.paddingRatio : DEFAULT_FACE_PADDING;
    const minScore = resolveMinScore(opts);
    const maxFaces = Number.isFinite(opts.maxFaces) && opts.maxFaces > 0 ? opts.maxFaces : 24;
    const validateGeometry = opts.validateGeometry !== false;
    const validateKeypoints = opts.validateKeypoints !== false;

    const list = Array.isArray(rawResult)
      ? rawResult
      : rawResult && Array.isArray(rawResult.detections)
        ? rawResult.detections
        : rawResult && Array.isArray(rawResult.faces)
          ? rawResult.faces
          : [];

    const out = [];
    for (let i = 0; i < list.length; i += 1) {
      const item = list[i];
      if (!item || typeof item !== 'object') continue;

      let x;
      let y;
      let w;
      let h;
      let score = 0.9;

      if (item.boundingBox && typeof item.boundingBox === 'object') {
        const bb = item.boundingBox;
        const bx = Number.isFinite(bb.originX) ? bb.originX : Number(bb.x);
        const by = Number.isFinite(bb.originY) ? bb.originY : Number(bb.y);
        const bw = Number.isFinite(bb.width) ? bb.width : Number(bb.w);
        const bh = Number.isFinite(bb.height) ? bb.height : Number(bb.h);
        if (!Number.isFinite(bx) || !Number.isFinite(by) || !Number.isFinite(bw) || !Number.isFinite(bh)) {
          continue;
        }
        // 픽셀 좌표인지 정규화 좌표인지 판별
        const isPixel =
          item.normalized !== true &&
          (bw > 1 || bh > 1 || bx > 1 || by > 1 || (srcW > 1 && srcH > 1 && bb.originX !== undefined));
        if (isPixel) {
          if (srcW <= 0 || srcH <= 0) continue;
          x = bx / srcW;
          y = by / srcH;
          w = bw / srcW;
          h = bh / srcH;
        } else {
          x = bx;
          y = by;
          w = bw;
          h = bh;
        }

        if (Array.isArray(item.categories) && item.categories[0] && Number.isFinite(item.categories[0].score)) {
          score = item.categories[0].score;
        } else if (Number.isFinite(item.score)) {
          score = item.score;
        }
      } else {
        const rx = Number(item.x);
        const ry = Number(item.y);
        const rw = Number.isFinite(item.w) ? Number(item.w) : Number(item.width);
        const rh = Number.isFinite(item.h) ? Number(item.h) : Number(item.height);
        if (!Number.isFinite(rx) || !Number.isFinite(ry) || !Number.isFinite(rw) || !Number.isFinite(rh)) {
          continue;
        }
        const isPixel = item.pixelCoords === true || rw > 1 || rh > 1 || rx > 1 || ry > 1;
        if (isPixel) {
          if (srcW <= 0 || srcH <= 0) continue;
          x = rx / srcW;
          y = ry / srcH;
          w = rw / srcW;
          h = rh / srcH;
        } else {
          x = rx;
          y = ry;
          w = rw;
          h = rh;
        }
        if (Number.isFinite(item.score)) {
          score = item.score;
        }
      }

      if (w <= 0 || h <= 0) continue;
      if (score < minScore) continue;
      if (validateGeometry && !isValidFaceGeometry({ x, y, w, h }, srcW, srcH)) continue;
      if (validateKeypoints && item.keypoints && !validateFaceKeypoints(item.keypoints, { x, y, w, h }, srcW, srcH)) {
        continue;
      }

      const expanded = expandFaceRect({ x, y, w, h }, paddingRatio);
      out.push({
        x: round3(expanded.x),
        y: round3(expanded.y),
        w: round3(expanded.w),
        h: round3(expanded.h),
        score: round3(clamp(score, 0, 1)),
      });
    }

    out.sort((a, b) => b.score - a.score || b.w * b.h - a.w * a.h);
    return out.slice(0, maxFaces);
  }

  async function initMediaPipeDetector(options) {
    const opts = options || {};
    if (cachedMediaPipeDetector) return cachedMediaPipeDetector;
    const withinCooldown =
      mediaPipeLastError &&
      mediaPipeFailedAt > 0 &&
      Date.now() - mediaPipeFailedAt < MEDIAPIPE_RETRY_COOLDOWN_MS;
    if (withinCooldown && !opts.retryInit) {
      throw mediaPipeLastError;
    }
    if (mediaPipeInitPromise) {
      return mediaPipeInitPromise;
    }

    const timeoutMs = Number.isFinite(opts.timeoutMs) ? opts.timeoutMs : DEFAULT_FACE_INIT_TIMEOUT_MS;
    const hasCustomLoader = typeof opts.cdnLoader === 'function';
    const loader = hasCustomLoader ? opts.cdnLoader : (url) => import(url);

    const cdnPairs = hasCustomLoader
      ? [[MEDIAPIPE_VISION_BUNDLE_URL, MEDIAPIPE_WASM_ROOT]]
      : [
          [MEDIAPIPE_VISION_BUNDLE_URL, MEDIAPIPE_WASM_ROOT],
          [MEDIAPIPE_VISION_FALLBACK_BUNDLE_URL, MEDIAPIPE_WASM_FALLBACK_ROOT],
        ];

    mediaPipeInitPromise = withTimeout(
      (async () => {
        let lastErr = null;
        for (let i = 0; i < cdnPairs.length; i += 1) {
          const [bundleUrl, wasmRoot] = cdnPairs[i];
          try {
            if (!hasCustomLoader && typeof fetch === 'function') {
              const probe = await fetch(bundleUrl, { method: 'HEAD' }).catch(() => null);
              if (probe && probe.status !== 405) {
                const ct = String((probe.headers && probe.headers.get && probe.headers.get('content-type')) || '').toLowerCase();
                if (!probe.ok || (ct && !ct.includes('javascript') && !ct.includes('ecmascript'))) {
                  throw new Error(`MediaPipe 번들 MIME/응답 오류(${probe.status}, ${ct || 'unknown'})`);
                }
              }
            }
            const visionMod = await loader(bundleUrl);
            if (!visionMod || !visionMod.FilesetResolver || !visionMod.FaceDetector) {
              throw new Error('MediaPipe FaceDetector 모듈 형식이 올바르지 않습니다.');
            }
            const vision = await visionMod.FilesetResolver.forVisionTasks(wasmRoot);
            let detector = null;
            try {
              detector = await visionMod.FaceDetector.createFromOptions(vision, {
                baseOptions: {
                  modelAssetPath: MEDIAPIPE_FACE_MODEL_URL,
                  delegate: 'GPU',
                },
                runningMode: 'IMAGE',
                minDetectionConfidence: 0.32,
              });
            } catch (_) {
              // GPU delegate 미지원 환경은 CPU delegate로 자동 폴백
              detector = await visionMod.FaceDetector.createFromOptions(vision, {
                baseOptions: {
                  modelAssetPath: MEDIAPIPE_FACE_MODEL_URL,
                  delegate: 'CPU',
                },
                runningMode: 'IMAGE',
                minDetectionConfidence: 0.32,
              });
            }
            cachedMediaPipeDetector = detector;
            mediaPipeLastError = null;
            mediaPipeFailedAt = 0;
            activeFaceEngine = 'mediapipe';
            return detector;
          } catch (err) {
            lastErr = err;
          }
        }
        throw lastErr || new Error('mediapipe_load_failed');
      })(),
      timeoutMs,
      'MediaPipe 얼굴 감지 모델 로드 시간이 초과되었습니다.'
    ).catch((err) => {
      mediaPipeInitPromise = null;
      mediaPipeLastError = err instanceof Error ? err : new Error(String(err || 'mediapipe_load_failed'));
      mediaPipeFailedAt = Date.now();
      throw mediaPipeLastError;
    });

    return mediaPipeInitPromise;
  }

  function createScratchCanvas(w, h) {
    if (root && root.document && typeof root.document.createElement === 'function') {
      const c = root.document.createElement('canvas');
      c.width = w;
      c.height = h;
      return c;
    }
    if (typeof OffscreenCanvas === 'function') {
      return new OffscreenCanvas(w, h);
    }
    return null;
  }

  /**
   * 단일 소스(전체 또는 크롭 캔버스)에 대해 1회 얼굴 감지 실행
   */
  async function detectSinglePass(source, dims, opts) {
    const applySkinFilterIfNeeded = (faces) => {
      if (opts.validateSkinTone === false || !Array.isArray(faces) || faces.length === 0) return faces;
      const feat = opts.frameFeatures || extractFeaturesFromVisualSource(source, dims);
      return feat ? filterFacesBySkinTone(faces, feat) : faces;
    };

    // 1) 테스트/외부 주입 감지기 우선 지원
    if (opts.detector) {
      try {
        const raw =
          typeof opts.detector === 'function'
            ? await opts.detector(source, dims)
            : typeof opts.detector.detect === 'function'
              ? await opts.detector.detect(source)
              : null;
        let faces = normalizeRawDetections(raw, dims.width, dims.height, opts);
        if (opts.validateSkinTone === true) {
          faces = applySkinFilterIfNeeded(faces);
        }
        return { faces, engine: 'custom', error: null };
      } catch (err) {
        return {
          faces: [],
          engine: 'unavailable',
          error: String((err && err.message) || err || '주입된 얼굴 감지기 실행에 실패했습니다.'),
        };
      }
    }

    let nativeTried = false;
    let nativeResult = null;

    // 2) 브라우저 내장 Chromium Shape Detection API 시도 (0바이트, 초고속)
    if (opts.preferNative !== false && !nativeDetectorFailed && root && typeof root.FaceDetector === 'function') {
      try {
        if (!cachedNativeDetector) {
          cachedNativeDetector = new root.FaceDetector({
            fastMode: false,
            maxDetectedFaces: Number.isFinite(opts.maxFaces) ? opts.maxFaces : 24,
          });
        }
        const rawNative = await cachedNativeDetector.detect(source);
        nativeTried = true;
        activeFaceEngine = 'native';
        const rawNormalized = normalizeRawDetections(rawNative, dims.width, dims.height, opts);
        const faces = applySkinFilterIfNeeded(rawNormalized);
        nativeResult = { faces, engine: 'native', error: null };
        // 내장 감지기가 결과를 반환했거나(사물 필터로 걸러진 경우 포함), CDN이 비활성화된 경우 즉시 반환
        if (faces.length > 0 || rawNormalized.length > 0 || opts.allowCdn === false) {
          return nativeResult;
        }
      } catch (_) {
        // 일부 브라우저에서는 생성자만 노출되고 런타임에 NotSupportedError 발생 -> MediaPipe로 폴백
        cachedNativeDetector = null;
        nativeDetectorFailed = true;
      }
    }

    // 3) jsDelivr/unpkg CDN MediaPipe FaceDetector 지연 로드 (내장 감지기가 없거나 0건일 때 정밀 보강)
    if (opts.allowCdn !== false) {
      try {
        const mpDetector = await initMediaPipeDetector(opts);
        const rawMp = await mpDetector.detect(source);
        const faces = applySkinFilterIfNeeded(normalizeRawDetections(rawMp, dims.width, dims.height, opts));
        return { faces, engine: 'mediapipe', error: null };
      } catch (err) {
        if (nativeTried && nativeResult) {
          return nativeResult;
        }
        activeFaceEngine = 'unavailable';
        return {
          faces: [],
          engine: 'unavailable',
          error: String((err && err.message) || err || '얼굴 감지 엔진을 불러올 수 없습니다.'),
        };
      }
    }

    if (nativeTried && nativeResult) {
      return nativeResult;
    }

    activeFaceEngine = 'unavailable';
    return {
      faces: [],
      engine: 'unavailable',
      error: '얼굴 감지를 사용할 수 없어 오프라인 패치 추적으로 동작합니다.',
    };
  }

  /**
   * 관심 영역(ROI)을 확대 크롭해 원거리·작은 아이 얼굴을 정밀 재감지하고 원본 정규화 좌표로 역투영
   * @param {HTMLVideoElement|HTMLCanvasElement|HTMLImageElement|object} source
   * @param {{ x: number, y: number, w: number, h: number }} focusRect - 원본 정규화 좌표(0..1)
   * @param {object} [options]
   */
  async function detectFacesInRoi(source, focusRect, options) {
    const opts = options && typeof options === 'object' ? options : {};
    const dims = getSourceDimensions(source);
    if (!source || !focusRect || dims.width < 16 || dims.height < 16) {
      return { faces: [], engine: 'unavailable', error: 'ROI 감지 대상이 유효하지 않습니다.', roi: null };
    }

    const expand = Number.isFinite(opts.roiExpand) ? clamp(opts.roiExpand, 1.8, 5.0) : 3.2;
    const cx = clamp((focusRect.x || 0) + (focusRect.w || 0.16) * 0.5, 0, 1);
    const cy = clamp((focusRect.y || 0) + (focusRect.h || 0.16) * 0.5, 0, 1);
    const roiW = clamp(Math.max(0.24, (focusRect.w || 0.16) * expand), 0.2, 0.9);
    const roiH = clamp(Math.max(0.24, (focusRect.h || 0.16) * expand), 0.2, 0.9);
    const rx = clamp(cx - roiW * 0.5, 0, Math.max(0, 1 - roiW));
    const ry = clamp(cy - roiH * 0.5, 0, Math.max(0, 1 - roiH));
    const roi = { x: rx, y: ry, w: roiW, h: roiH };

    const sx = Math.floor(rx * dims.width);
    const sy = Math.floor(ry * dims.height);
    const sw = Math.max(8, Math.round(roiW * dims.width));
    const sh = Math.max(8, Math.round(roiH * dims.height));

    const maxDim = Number.isFinite(opts.roiCanvasMaxDim) ? clamp(opts.roiCanvasMaxDim, 160, 512) : 320;
    const scale = Math.min(maxDim / sw, maxDim / sh, 2.0);
    const cw = Math.max(32, Math.round(sw * scale));
    const ch = Math.max(32, Math.round(sh * scale));

    const canvas = createScratchCanvas(cw, ch);
    const ctx = canvas && typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
    if (!ctx || !canvas) {
      return { faces: [], engine: 'unavailable', error: 'ROI 캔버스를 생성할 수 없습니다.', roi };
    }

    try {
      ctx.drawImage(source, sx, sy, sw, sh, 0, 0, cw, ch);
    } catch (err) {
      return {
        faces: [],
        engine: 'unavailable',
        error: String((err && err.message) || err || 'ROI 캡처에 실패했습니다.'),
        roi,
      };
    }

    // ROI 확대 크롭 재탐지는 배경 사물 오탐 위험이 높으므로 신뢰도 임계값을 상향(+0.12, 최소 0.55)
    const roiOpts = Object.assign({}, opts, {
      minScore: Math.max(resolveMinScore(opts) + 0.12, 0.55),
      frameFeatures: null,
    });
    const innerRes = await detectSinglePass(canvas, { width: cw, height: ch }, roiOpts);
    if (innerRes.engine === 'unavailable' || !Array.isArray(innerRes.faces) || innerRes.faces.length === 0) {
      return { faces: [], engine: innerRes.engine, error: innerRes.error, roi };
    }

    // ROI 정규화 좌표를 원본 프레임 정규화 좌표로 역투영
    const mapped = innerRes.faces.map((f) => ({
      x: round3(clamp(rx + f.x * roiW, 0, 1)),
      y: round3(clamp(ry + f.y * roiH, 0, 1)),
      w: round3(clamp(f.w * roiW, 0.01, 1)),
      h: round3(clamp(f.h * roiH, 0.01, 1)),
      score: f.score,
    }));

    return { faces: mapped, engine: innerRes.engine, error: null, roi };
  }

  /**
   * 이미지/비디오/캔버스 소스에서 얼굴 감지 (단체/원거리 타일 스캔 + 오프라인 안전 폴백)
   * @param {HTMLVideoElement|HTMLCanvasElement|HTMLImageElement|ImageBitmap|object} source
   * @param {object} [options]
   * @returns {Promise<{ faces: Array<{x:number,y:number,w:number,h:number,score:number}>, engine: string, error: string|null }>}
   */
  async function detectFacesInSource(source, options) {
    const opts = options && typeof options === 'object' ? options : {};
    const dims = getSourceDimensions(source);

    if (!source) {
      return {
        faces: [],
        engine: 'unavailable',
        error: '얼굴 감지를 수행할 영상 소스가 없습니다.',
      };
    }

    const baseRes = await detectSinglePass(source, dims, opts);
    if (baseRes.engine === 'unavailable' || !opts.tiled) {
      return baseRes;
    }

    // 단체·원거리 정밀 스캔(tiled: true): 2x2 겹침(20% 오버랩) 타일에서 작은 뒷줄 얼굴 추가 검출 후 NMS 병합
    if (dims.width < 200 || dims.height < 120) {
      return baseRes;
    }
    const tileCanvas = createScratchCanvas(320, Math.max(180, Math.round((dims.height / dims.width) * 320)));
    const tileCtx = tileCanvas && typeof tileCanvas.getContext === 'function' ? tileCanvas.getContext('2d') : null;
    if (!tileCtx || !tileCanvas) {
      return baseRes;
    }

    const tileRects = [
      { x: 0, y: 0, w: 0.6, h: 0.6 },
      { x: 0.4, y: 0, w: 0.6, h: 0.6 },
      { x: 0, y: 0.4, w: 0.6, h: 0.6 },
      { x: 0.4, y: 0.4, w: 0.6, h: 0.6 },
    ];
    const collected = baseRes.faces.slice();
    const tileDims = { width: tileCanvas.width, height: tileCanvas.height };

    for (let i = 0; i < tileRects.length; i += 1) {
      const tr = tileRects[i];
      try {
        tileCtx.clearRect(0, 0, tileDims.width, tileDims.height);
        tileCtx.drawImage(
          source,
          Math.floor(tr.x * dims.width),
          Math.floor(tr.y * dims.height),
          Math.round(tr.w * dims.width),
          Math.round(tr.h * dims.height),
          0,
          0,
          tileDims.width,
          tileDims.height
        );
        const tRes = await detectSinglePass(tileCanvas, tileDims, opts);
        if (tRes && Array.isArray(tRes.faces)) {
          tRes.faces.forEach((f) => {
            collected.push({
              x: round3(clamp(tr.x + f.x * tr.w, 0, 1)),
              y: round3(clamp(tr.y + f.y * tr.h, 0, 1)),
              w: round3(clamp(f.w * tr.w, 0.01, 1)),
              h: round3(clamp(f.h * tr.h, 0.01, 1)),
              score: f.score,
            });
          });
        }
      } catch (_) {
        // 개별 타일 실패 시 기존 감지 결과 보존
      }
    }

    return {
      faces: nmsFaces(collected, 0.42, opts.maxFaces || 24),
      engine: baseRes.engine,
      error: null,
    };
  }

  function getFaceDetectorStatus() {
    return {
      engine: activeFaceEngine,
      ready: Boolean(cachedNativeDetector || cachedMediaPipeDetector),
      error: mediaPipeLastError ? mediaPipeLastError.message : null,
    };
  }

  function resetFaceDetectorCache() {
    cachedNativeDetector = null;
    nativeDetectorFailed = false;
    cachedMediaPipeDetector = null;
    mediaPipeInitPromise = null;
    mediaPipeLastError = null;
    mediaPipeFailedAt = 0;
    activeFaceEngine = 'uninitialized';
  }

  // ---------------------------------------------------------------------------
  // 2. 무의존 순수 JS 패치 추적기 (다운샘플 특징 추출 + ZNCC + RGB 히스토그램)
  // ---------------------------------------------------------------------------

  /**
   * RGBA 픽셀 버퍼를 작업 해상도(기본 최대 너비 240px)로 다운샘플하고 휘도 + RGB 채널 추출
   * @param {Uint8ClampedArray|Uint8Array} rgbaData
   * @param {number} width
   * @param {number} height
   * @param {{ maxWorkWidth?: number }} [options]
   */
  function extractFrameFeatures(rgbaData, width, height, options) {
    const srcW = Math.max(1, Math.floor(Number(width) || 0));
    const srcH = Math.max(1, Math.floor(Number(height) || 0));
    const maxWorkW =
      options && Number.isFinite(options.maxWorkWidth) && options.maxWorkWidth >= 32
        ? Math.floor(options.maxWorkWidth)
        : DEFAULT_WORK_WIDTH;

    let workW = srcW;
    let workH = srcH;
    if (srcW > maxWorkW) {
      const ratio = maxWorkW / srcW;
      workW = maxWorkW;
      workH = Math.max(1, Math.round(srcH * ratio));
    }

    const total = workW * workH;
    const gray = new Float32Array(total);
    const r = new Uint8Array(total);
    const g = new Uint8Array(total);
    const b = new Uint8Array(total);

    if (!rgbaData || rgbaData.length < srcW * srcH * 4) {
      return { width: workW, height: workH, origWidth: srcW, origHeight: srcH, gray, r, g, b };
    }

    if (workW === srcW && workH === srcH) {
      for (let i = 0, p = 0; i < total; i += 1, p += 4) {
        const rv = rgbaData[p];
        const gv = rgbaData[p + 1];
        const bv = rgbaData[p + 2];
        r[i] = rv;
        g[i] = gv;
        b[i] = bv;
        gray[i] = 0.299 * rv + 0.587 * gv + 0.114 * bv;
      }
    } else {
      // 영역 평균 다운샘플링 (에일리어싱 억제)
      const scaleX = srcW / workW;
      const scaleY = srcH / workH;
      for (let wy = 0; wy < workH; wy += 1) {
        const sy0 = Math.floor(wy * scaleY);
        const sy1 = Math.min(srcH, Math.max(sy0 + 1, Math.ceil((wy + 1) * scaleY)));
        for (let wx = 0; wx < workW; wx += 1) {
          const sx0 = Math.floor(wx * scaleX);
          const sx1 = Math.min(srcW, Math.max(sx0 + 1, Math.ceil((wx + 1) * scaleX)));
          let sumR = 0;
          let sumG = 0;
          let sumB = 0;
          let count = 0;
          for (let sy = sy0; sy < sy1; sy += 1) {
            let offset = (sy * srcW + sx0) * 4;
            for (let sx = sx0; sx < sx1; sx += 1) {
              sumR += rgbaData[offset];
              sumG += rgbaData[offset + 1];
              sumB += rgbaData[offset + 2];
              offset += 4;
              count += 1;
            }
          }
          const inv = count > 0 ? 1 / count : 0;
          const rv = Math.round(sumR * inv);
          const gv = Math.round(sumG * inv);
          const bv = Math.round(sumB * inv);
          const idx = wy * workW + wx;
          r[idx] = rv;
          g[idx] = gv;
          b[idx] = bv;
          gray[idx] = 0.299 * rv + 0.587 * gv + 0.114 * bv;
        }
      }
    }

    return {
      width: workW,
      height: workH,
      origWidth: srcW,
      origHeight: srcH,
      gray,
      r,
      g,
      b,
    };
  }

  function ensureFrameFeatures(frame, maxWorkWidth) {
    if (!frame) return null;
    if (frame.gray instanceof Float32Array && frame.r instanceof Uint8Array && frame.width > 0 && frame.height > 0) {
      return frame;
    }
    if (frame.features && frame.features.gray instanceof Float32Array) {
      return frame.features;
    }
    if (frame.data && frame.width > 0 && frame.height > 0) {
      return extractFrameFeatures(frame.data, frame.width, frame.height, { maxWorkWidth });
    }
    return null;
  }

  /**
   * 프레임 특징에서 지정된 픽셀 영역을 고정 그리드(gridW x gridH)로 샘플링해 휘도 패치 + 64-bin 컬러 히스토그램 생성
   */
  function samplePatchGrid(features, px, py, pw, ph, gridW, gridH, outGray, outHist) {
    const W = features.width;
    const H = features.height;
    const gray = features.gray;
    const rCh = features.r;
    const gCh = features.g;
    const bCh = features.b;

    const total = gridW * gridH;
    const patchGray = outGray || new Float32Array(total);
    const hist = outHist || new Float32Array(HIST_BINS);
    hist.fill(0);

    const stepX = pw / gridW;
    const stepY = ph / gridH;
    const maxX = W - 1;
    const maxY = H - 1;

    let sum = 0;
    let idx = 0;

    for (let gy = 0; gy < gridH; gy += 1) {
      const fy = clamp(py + (gy + 0.5) * stepY, 0, maxY);
      const y0 = Math.floor(fy);
      const y1 = y0 < maxY ? y0 + 1 : y0;
      const wy = fy - y0;
      const row0 = y0 * W;
      const row1 = y1 * W;
      const nearY = Math.round(fy) * W;

      for (let gx = 0; gx < gridW; gx += 1) {
        const fx = clamp(px + (gx + 0.5) * stepX, 0, maxX);
        const x0 = Math.floor(fx);
        const x1 = x0 < maxX ? x0 + 1 : x0;
        const wx = fx - x0;

        // 쌍선형 보간 휘도
        const g00 = gray[row0 + x0];
        const g10 = gray[row0 + x1];
        const g01 = gray[row1 + x0];
        const g11 = gray[row1 + x1];
        const val = (g00 * (1 - wx) + g10 * wx) * (1 - wy) + (g01 * (1 - wx) + g11 * wx) * wy;
        patchGray[idx] = val;
        sum += val;
        idx += 1;

        // 최근접 픽셀의 4x4x4 RGB 빈 누적
        const nearIdx = nearY + Math.round(fx);
        const bin = ((rCh[nearIdx] >> 6) << 4) | ((gCh[nearIdx] >> 6) << 2) | (bCh[nearIdx] >> 6);
        hist[bin] += 1;
      }
    }

    const mean = sum / total;
    let varSum = 0;
    for (let i = 0; i < total; i += 1) {
      const d = patchGray[i] - mean;
      varSum += d * d;
    }

    const invTotal = 1 / total;
    for (let k = 0; k < HIST_BINS; k += 1) {
      hist[k] *= invTotal;
    }

    return {
      gray: patchGray,
      hist,
      mean,
      norm: Math.sqrt(varSum),
      std: Math.sqrt(varSum * invTotal),
      gridW,
      gridH,
    };
  }

  /**
   * 정규화 사각형 기준 템플릿 추출 (앵커 템플릿 생성 및 블렌딩에 사용)
   */
  function extractPatchTemplate(frameFeatures, normRect, options) {
    const feat = ensureFrameFeatures(frameFeatures, options && options.maxWorkWidth);
    if (!feat) return null;
    const rect = clampRect(normRect, 0.01, 1.0);
    const pw = Math.max(2, rect.w * feat.width);
    const ph = Math.max(2, rect.h * feat.height);
    const px = rect.x * feat.width;
    const py = rect.y * feat.height;

    const opts = options || {};
    const gridW = Number.isFinite(opts.gridW)
      ? clamp(Math.round(opts.gridW), 6, 20)
      : clamp(Math.round(pw), 8, 16);
    const gridH = Number.isFinite(opts.gridH)
      ? clamp(Math.round(opts.gridH), 6, 20)
      : clamp(Math.round(ph), 8, 16);

    return samplePatchGrid(feat, px, py, pw, ph, gridW, gridH);
  }

  /**
   * 직전 프레임 템플릿과 초기 앵커 템플릿을 가중 블렌딩 (장기 드리프트 억제)
   */
  function blendTemplates(prevTpl, anchorTpl, anchorWeight) {
    if (!anchorTpl || anchorTpl.gridW !== prevTpl.gridW || anchorTpl.gridH !== prevTpl.gridH) {
      return prevTpl;
    }
    const aw = clamp(Number.isFinite(anchorWeight) ? anchorWeight : 0.3, 0, 0.8);
    if (aw <= 0) return prevTpl;
    const pw = 1 - aw;
    const total = prevTpl.gray.length;
    const gray = new Float32Array(total);
    let sum = 0;
    for (let i = 0; i < total; i += 1) {
      const v = prevTpl.gray[i] * pw + anchorTpl.gray[i] * aw;
      gray[i] = v;
      sum += v;
    }
    const mean = sum / total;
    let varSum = 0;
    for (let i = 0; i < total; i += 1) {
      const d = gray[i] - mean;
      varSum += d * d;
    }
    const hist = new Float32Array(HIST_BINS);
    for (let k = 0; k < HIST_BINS; k += 1) {
      hist[k] = prevTpl.hist[k] * pw + anchorTpl.hist[k] * aw;
    }
    return {
      gray,
      hist,
      mean,
      norm: Math.sqrt(varSum),
      std: Math.sqrt(varSum / total),
      gridW: prevTpl.gridW,
      gridH: prevTpl.gridH,
    };
  }

  /**
   * 템플릿과 후보 패치 간의 복합 유사도 계산 (ZNCC 휘도 + Bhattacharyya 컬러 히스토그램)
   */
  function scoreCandidatePatch(template, candGray, candHist, candMean, candNorm) {
    const tGray = template.gray;
    const tHist = template.hist;
    const total = tGray.length;

    // 1) 컬러 히스토그램 Bhattacharyya 계수 [0..1]
    let bc = 0;
    for (let k = 0; k < HIST_BINS; k += 1) {
      const prod = tHist[k] * candHist[k];
      if (prod > 0) bc += Math.sqrt(prod);
    }
    bc = clamp(bc, 0, 1);

    // 2) 텍스처가 거의 없는 단색 대상(예: 단색 스티커)은 휘도 SAD + 컬러 히스토그램 사용
    if (template.std < 2.0) {
      let sad = 0;
      for (let i = 0; i < total; i += 1) {
        sad += Math.abs(tGray[i] - candGray[i]);
      }
      const sadSim = clamp(1 - sad / (total * 255), 0, 1);
      return 0.65 * bc + 0.35 * sadSim;
    }

    // 3) 텍스처가 있는 대상(얼굴·로고·이름표 등)은 ZNCC + 컬러 히스토그램 결합
    if (candNorm < 1e-4) {
      // 단색 배경이 텍스처 대상을 가로채지 못하도록 강한 페널티
      return 0.25 * bc;
    }

    let cross = 0;
    const tMean = template.mean;
    for (let i = 0; i < total; i += 1) {
      cross += (tGray[i] - tMean) * (candGray[i] - candMean);
    }
    const zncc = cross / (template.norm * candNorm + 1e-6);
    const nccPos = clamp(zncc, 0, 1);

    return 0.72 * nccPos + 0.28 * bc;
  }

  /**
   * 연속 두 프레임 사이에서 정규화 사각형 패치 추적 (Coarse-to-Fine + 다중 스케일)
   * @param {object} prevFrame - extractFrameFeatures 결과 또는 { data, width, height }
   * @param {object} currFrame - extractFrameFeatures 결과 또는 { data, width, height }
   * @param {{ x: number, y: number, w: number, h: number }} prevNormRect
   * @param {object} [options]
   * @returns {{ rect: {x:number,y:number,w:number,h:number}, confidence: number, velocity: {vx:number,vy:number}, scale: number }}
   */
  function trackPatchBetweenFrames(prevFrame, currFrame, prevNormRect, options) {
    const opts = options && typeof options === 'object' ? options : {};
    const maxWorkWidth = opts.maxWorkWidth || DEFAULT_WORK_WIDTH;
    const prevFeat = ensureFrameFeatures(prevFrame, maxWorkWidth);
    const currFeat = ensureFrameFeatures(currFrame, maxWorkWidth);

    const minSize = Number.isFinite(opts.minSize) ? opts.minSize : DEFAULT_MIN_SIZE;
    const maxSize = Number.isFinite(opts.maxSize) ? opts.maxSize : DEFAULT_MAX_SIZE;
    const safePrev = clampRect(prevNormRect, minSize, maxSize);
    const initRect = opts.initialRect ? clampRect(opts.initialRect, minSize, maxSize) : safePrev;

    if (!prevFeat || !currFeat) {
      return {
        rect: safePrev,
        confidence: 0,
        velocity: { vx: 0, vy: 0 },
        scale: 1,
      };
    }

    const W = currFeat.width;
    const H = currFeat.height;

    // 앵커 템플릿 그리드 크기 유지 (블렌딩 호환성 보장)
    const anchorTpl = opts.anchorTemplate || null;
    const gridW = anchorTpl ? anchorTpl.gridW : clamp(Math.round(safePrev.w * W), 8, 16);
    const gridH = anchorTpl ? anchorTpl.gridH : clamp(Math.round(safePrev.h * H), 8, 16);

    const prevTpl = extractPatchTemplate(prevFeat, safePrev, { gridW, gridH });
    const template = blendTemplates(prevTpl, anchorTpl, opts.anchorWeight !== undefined ? opts.anchorWeight : 0.3);

    const prevVel = opts.velocity && typeof opts.velocity === 'object' ? opts.velocity : { vx: 0, vy: 0 };
    const vxPrev = clamp(Number.isFinite(prevVel.vx) ? prevVel.vx : 0, -0.15, 0.15);
    const vyPrev = clamp(Number.isFinite(prevVel.vy) ? prevVel.vy : 0, -0.15, 0.15);

    const prevCx = safePrev.x + safePrev.w * 0.5;
    const prevCy = safePrev.y + safePrev.h * 0.5;
    const predCx = clamp(prevCx + vxPrev, safePrev.w * 0.5, 1 - safePrev.w * 0.5);
    const predCy = clamp(prevCy + vyPrev, safePrev.h * 0.5, 1 - safePrev.h * 0.5);

    const pw = Math.max(2, safePrev.w * W);
    const ph = Math.max(2, safePrev.h * H);
    const predPx = predCx * W - pw * 0.5;
    const predPy = predCy * H - ph * 0.5;
    const prevPx = safePrev.x * W;
    const prevPy = safePrev.y * H;

    // 이전 신뢰도가 낮으면 탐색 반경 자동 확장
    const baseRadiusRatio = Number.isFinite(opts.searchRadiusRatio)
      ? clamp(opts.searchRadiusRatio, 0.05, 0.45)
      : DEFAULT_SEARCH_RADIUS_RATIO;
    const prevConf = Number.isFinite(opts.prevConfidence) ? opts.prevConfidence : 1.0;
    const effRadiusRatio = prevConf < 0.55 ? Math.min(0.34, baseRadiusRatio * 1.45) : baseRadiusRatio;

    const radX = Math.max(6, Math.round(W * effRadiusRatio));
    const radY = Math.max(6, Math.round(H * effRadiusRatio));
    const maxPx = Math.max(0, W - pw);
    const maxPy = Math.max(0, H - ph);

    const searchMinX = clamp(Math.floor(predPx - radX), 0, maxPx);
    const searchMaxX = clamp(Math.ceil(predPx + radX), 0, maxPx);
    const searchMinY = clamp(Math.floor(predPy - radY), 0, maxPy);
    const searchMaxY = clamp(Math.ceil(predPy + radY), 0, maxPy);

    // 재사용 스크래치 버퍼 (GC 부담 최소화)
    const scratchGray = new Float32Array(gridW * gridH);
    const scratchHist = new Float32Array(HIST_BINS);
    const radNormSq = Math.max(1, radX * radX + radY * radY);

    function evaluateAt(cxPx, cyPx, boxW, boxH) {
      const clampedX = clamp(cxPx, 0, Math.max(0, W - boxW));
      const clampedY = clamp(cyPx, 0, Math.max(0, H - boxH));
      const sample = samplePatchGrid(currFeat, clampedX, clampedY, boxW, boxH, gridW, gridH, scratchGray, scratchHist);
      const rawScore = scoreCandidatePatch(template, sample.gray, sample.hist, sample.mean, sample.norm);
      const dx = clampedX - predPx;
      const dy = clampedY - predPy;
      const distPenalty = 0.025 * ((dx * dx + dy * dy) / radNormSq);
      return {
        x: clampedX,
        y: clampedY,
        w: boxW,
        h: boxH,
        rawScore,
        score: rawScore - distPenalty,
      };
    }

    // 1단계: Coarse 격자 탐색 (상위 3개 후보 보존)
    const coarseStep = Math.max(2, Math.round(Math.min(radX, radY) / 9));
    const topCandidates = [];

    function recordTop(cand) {
      if (topCandidates.length < 3) {
        topCandidates.push(cand);
        topCandidates.sort((a, b) => b.score - a.score);
        return;
      }
      if (cand.score > topCandidates[topCandidates.length - 1].score) {
        topCandidates[topCandidates.length - 1] = cand;
        topCandidates.sort((a, b) => b.score - a.score);
      }
    }

    // 예측 위치와 이전 위치를 최우선 후보에 포함 (정지/급정지 즉시 포착)
    recordTop(evaluateAt(predPx, predPy, pw, ph));
    if (Math.hypot(predPx - prevPx, predPy - prevPy) >= 1) {
      recordTop(evaluateAt(prevPx, prevPy, pw, ph));
    }

    for (let cy = searchMinY; cy <= searchMaxY; cy += coarseStep) {
      for (let cx = searchMinX; cx <= searchMaxX; cx += coarseStep) {
        recordTop(evaluateAt(cx, cy, pw, ph));
      }
    }

    // 2단계: 상위 후보 주변 1px 정밀 탐색
    let best = topCandidates[0];
    const visited = new Set();
    for (let k = 0; k < topCandidates.length; k += 1) {
      const base = topCandidates[k];
      const fMinX = clamp(Math.floor(base.x - coarseStep), 0, maxPx);
      const fMaxX = clamp(Math.ceil(base.x + coarseStep), 0, maxPx);
      const fMinY = clamp(Math.floor(base.y - coarseStep), 0, maxPy);
      const fMaxY = clamp(Math.ceil(base.y + coarseStep), 0, maxPy);
      for (let fy = fMinY; fy <= fMaxY; fy += 1) {
        for (let fx = fMinX; fx <= fMaxX; fx += 1) {
          const key = fy * (W + 2) + fx;
          if (visited.has(key)) continue;
          visited.add(key);
          const cand = evaluateAt(fx, fy, pw, ph);
          if (cand.score > best.score) {
            best = cand;
          }
        }
      }
    }

    // 2.5단계: 0.5px 서브픽셀 미세 보정 (느린 이동 시 계단 흔들림 억제)
    const baseSubX = best.x;
    const baseSubY = best.y;
    for (let dy = -0.5; dy <= 0.5; dy += 0.5) {
      for (let dx = -0.5; dx <= 0.5; dx += 0.5) {
        if (dx === 0 && dy === 0) continue;
        const cand = evaluateAt(baseSubX + dx, baseSubY + dy, pw, ph);
        if (cand.score > best.score) {
          best = cand;
        }
      }
    }

    // 3단계: 다중 스케일 검증 (0.94, 1.0, 1.06)
    let chosenScale = 1.0;
    if (opts.allowScale !== false) {
      const scales = Array.isArray(opts.scales) && opts.scales.length > 0 ? opts.scales : DEFAULT_SCALES;
      const bestCenterX = best.x + best.w * 0.5;
      const bestCenterY = best.y + best.h * 0.5;
      const minWBound = Math.max(minSize, initRect.w * 0.5);
      const maxWBound = Math.min(maxSize, initRect.w * 1.8);
      const minHBound = Math.max(minSize, initRect.h * 0.5);
      const maxHBound = Math.min(maxSize, initRect.h * 1.8);

      let bestScaleCand = best;
      for (let sIdx = 0; sIdx < scales.length; sIdx += 1) {
        const s = scales[sIdx];
        if (!Number.isFinite(s) || Math.abs(s - 1.0) < 1e-4) continue;
        const candNormW = clamp(safePrev.w * s, minWBound, maxWBound);
        const candNormH = clamp(safePrev.h * s, minHBound, maxHBound);
        const candW = candNormW * W;
        const candH = candNormH * H;
        const candX = bestCenterX - candW * 0.5;
        const candY = bestCenterY - candH * 0.5;
        const cand = evaluateAt(candX, candY, candW, candH);
        // 크기 변동 노이즈를 막기 위해 소폭의 개선 마진(+0.006) 요구
        if (cand.rawScore > bestScaleCand.rawScore + 0.006) {
          bestScaleCand = cand;
          chosenScale = s;
        }
      }
      best = bestScaleCand;
    }

    const confidence = clamp(best.rawScore, 0, 1);
    let nextRect = clampRect(
      {
        x: best.x / W,
        y: best.y / H,
        w: best.w / W,
        h: best.h / H,
      },
      minSize,
      maxSize
    );

    // 신뢰도가 극도로 낮으면(완전 가림 등) 프레임 튐 방지를 위해 직전 위치로 완만히 감쇠
    if (confidence < 0.25) {
      const keep = 0.7;
      nextRect = clampRect(
        {
          x: safePrev.x * keep + nextRect.x * (1 - keep),
          y: safePrev.y * keep + nextRect.y * (1 - keep),
          w: safePrev.w,
          h: safePrev.h,
        },
        minSize,
        maxSize
      );
    }

    const nextCx = nextRect.x + nextRect.w * 0.5;
    const nextCy = nextRect.y + nextRect.h * 0.5;
    const rawVx = nextCx - prevCx;
    const rawVy = nextCy - prevCy;
    const velSmooth = confidence >= 0.45 ? 0.65 : 0.3;

    return {
      rect: nextRect,
      confidence: round3(confidence),
      velocity: {
        vx: rawVx * velSmooth + vxPrev * (1 - velSmooth),
        vy: rawVy * velSmooth + vyPrev * (1 - velSmooth),
      },
      scale: chosenScale,
    };
  }

  // ---------------------------------------------------------------------------
  // 3. 하이브리드 얼굴 보조 융합 (드리프트 제거 + 비얼굴 대상 유지)
  // ---------------------------------------------------------------------------

  /**
   * 패치 예측 사각형과 감지된 얼굴 목록을 IoU/중심거리/크기비율 + 외형 유사도(ID-Lock)로 매칭해 드리프트 보정
   * - currFeatures + anchorTemplate가 전달되면 얼굴 내부 컬러·휘도 유사도를 계산해 옆 아이 얼굴로 튀는 현상(ID-Switch)을 억제
   * - lostFrames > 0(일시 가림 후 재등장)일 때는 탐색 거리 허용치를 자동 확장해 빠른 재획득(Re-ID) 지원
   * - 매칭되는 얼굴이 없으면(고개 돌림, 뒤통수, 비얼굴 물체) 패치 결과를 그대로 유지
   */
  function fuseFaceDetection(predictedRect, faces, initialRect, patchConfidence, options) {
    const opts = options && typeof options === 'object' ? options : {};
    const safePred = clampRect(predictedRect, opts.minSize, opts.maxSize);
    const safeInit = initialRect ? clampRect(initialRect, opts.minSize, opts.maxSize) : safePred;

    if (!Array.isArray(faces) || faces.length === 0) {
      return { rect: safePred, fused: false, matchedFace: null, confidence: patchConfidence, appearanceSim: null };
    }

    const lostFrames = Number.isFinite(opts.lostFrames) && opts.lostFrames > 0 ? opts.lostFrames : 0;
    const minIoU = Number.isFinite(opts.faceMinIoU) ? opts.faceMinIoU : (lostFrames > 0 ? 0.08 : 0.16);
    const maxDistRatio = Number.isFinite(opts.faceMaxCenterDistRatio)
      ? opts.faceMaxCenterDistRatio
      : clamp(0.92 + Math.min(lostFrames, 5) * 0.18, 0.92, 1.85);
    const baseBlend = Number.isFinite(opts.faceBlendAlpha) ? clamp(opts.faceBlendAlpha, 0.2, 1.0) : 0.7;

    const currFeat = opts.currFeatures ? ensureFrameFeatures(opts.currFeatures, opts.maxWorkWidth) : null;
    const anchorTpl = opts.anchorTemplate || null;
    const useAppearanceLock = Boolean(currFeat && anchorTpl && anchorTpl.gridW && anchorTpl.gridH);
    const minAppearanceSim = Number.isFinite(opts.minAppearanceSim) ? opts.minAppearanceSim : 0.26;
    const scratchGray = useAppearanceLock ? new Float32Array(anchorTpl.gridW * anchorTpl.gridH) : null;
    const scratchHist = useAppearanceLock ? new Float32Array(HIST_BINS) : null;

    const predCx = safePred.x + safePred.w * 0.5;
    const predCy = safePred.y + safePred.h * 0.5;
    const predDiag = Math.max(0.05, Math.hypot(safePred.w, safePred.h));

    let bestMatch = null;
    let bestScore = -Infinity;
    let bestAppSim = null;

    for (let i = 0; i < faces.length; i += 1) {
      const f = faces[i];
      if (!f || !Number.isFinite(f.x) || !Number.isFinite(f.y) || !Number.isFinite(f.w) || !Number.isFinite(f.h)) {
        continue;
      }
      // 초기 대상 크기 대비 비정상적으로 크거나 작은 다른 얼굴 차단
      const wRatio = f.w / Math.max(0.01, safeInit.w);
      const hRatio = f.h / Math.max(0.01, safeInit.h);
      if (wRatio < 0.45 || wRatio > 2.25 || hRatio < 0.45 || hRatio > 2.25) {
        continue;
      }

      const iou = computeIoU(safePred, f);
      const fCx = f.x + f.w * 0.5;
      const fCy = f.y + f.h * 0.5;
      const distRatio = Math.hypot(fCx - predCx, fCy - predCy) / predDiag;

      if (iou < minIoU && distRatio > maxDistRatio) {
        continue;
      }

      let appSim = null;
      if (useAppearanceLock) {
        const sample = samplePatchGrid(
          currFeat,
          f.x * currFeat.width,
          f.y * currFeat.height,
          Math.max(2, f.w * currFeat.width),
          Math.max(2, f.h * currFeat.height),
          anchorTpl.gridW,
          anchorTpl.gridH,
          scratchGray,
          scratchHist
        );
        appSim = scoreCandidatePatch(anchorTpl, sample.gray, sample.hist, sample.mean, sample.norm);
        // 위치가 크게 겹치지 않는데 외형까지 전혀 다른 얼굴이면 옆 아이 ID-Switch로 판단해 차단
        if (appSim < minAppearanceSim && iou < 0.45) {
          continue;
        }
      }

      const faceScore = Number.isFinite(f.score) ? f.score : 0.85;
      const sizePenalty = Math.abs(Math.log(Math.max(0.2, wRatio))) * 0.25 + Math.abs(Math.log(Math.max(0.2, hRatio))) * 0.25;
      const appBonus = appSim !== null ? appSim * 0.9 : 0;
      const matchScore = iou * 1.6 - distRatio * 0.55 + faceScore * 0.18 + appBonus - sizePenalty;
      if (matchScore > bestScore) {
        bestScore = matchScore;
        bestMatch = f;
        bestAppSim = appSim;
      }
    }

    if (!bestMatch) {
      return { rect: safePred, fused: false, matchedFace: null, confidence: patchConfidence, appearanceSim: null };
    }

    // 패치 신뢰도가 떨어졌을수록(또는 가림 직후 재획득일수록) 얼굴 감지 결과를 더 강하게 반영
    const confNum = Number.isFinite(patchConfidence) ? patchConfidence : 0.7;
    const lostBoost = lostFrames > 0 ? 0.12 : 0;
    const alpha = clamp(baseBlend + (1 - confNum) * 0.25 + lostBoost, 0.5, 0.95);
    const blended = clampRect(
      {
        x: safePred.x * (1 - alpha) + bestMatch.x * alpha,
        y: safePred.y * (1 - alpha) + bestMatch.y * alpha,
        w: safePred.w * (1 - alpha) + bestMatch.w * alpha,
        h: safePred.h * (1 - alpha) + bestMatch.h * alpha,
      },
      opts.minSize,
      opts.maxSize
    );

    return {
      rect: blended,
      fused: true,
      matchedFace: bestMatch,
      confidence: round3(Math.max(confNum, Math.min(0.98, Number.isFinite(bestMatch.score) ? bestMatch.score : 0.88))),
      appearanceSim: bestAppSim !== null ? round3(bestAppSim) : null,
    };
  }

  /**
   * 프레임 배열 기반 순수 결정적 다중 프레임 추적기 (단위 테스트 및 오프라인 시퀀스 추적 공용)
   * @param {Array<{ t: number, data?: Uint8ClampedArray|Uint8Array, width?: number, height?: number, features?: object }>} frames
   * @param {{ x: number, y: number, w: number, h: number }} initialRect
   * @param {object} [options]
   * @returns {{ keyframes: Array<object>, avgConfidence: number, usedFaceFusion: boolean, faceFusionCount: number }}
   */
  function trackFramesSequence(frames, initialRect, options) {
    const opts = options && typeof options === 'object' ? options : {};
    if (!Array.isArray(frames) || frames.length === 0) {
      return {
        keyframes: [],
        avgConfidence: 0,
        usedFaceFusion: false,
        faceFusionCount: 0,
      };
    }

    const minSize = Number.isFinite(opts.minSize) ? opts.minSize : DEFAULT_MIN_SIZE;
    const maxSize = Number.isFinite(opts.maxSize) ? opts.maxSize : DEFAULT_MAX_SIZE;
    const maxWorkWidth = opts.maxWorkWidth || DEFAULT_WORK_WIDTH;
    const anchorRect = clampRect(initialRect, minSize, maxSize);

    const firstFeat = ensureFrameFeatures(frames[0], maxWorkWidth);
    const anchorTemplate =
      opts.anchorTemplate ||
      (firstFeat ? extractPatchTemplate(firstFeat, anchorRect, { maxWorkWidth }) : null);

    const keyframes = [
      normalizeKeyframe({
        t: Number.isFinite(frames[0].t) ? frames[0].t : 0,
        x: anchorRect.x,
        y: anchorRect.y,
        w: anchorRect.w,
        h: anchorRect.h,
      }),
    ];

    if (frames.length === 1) {
      return {
        keyframes,
        avgConfidence: 1,
        usedFaceFusion: false,
        faceFusionCount: 0,
      };
    }

    const useFaceAssist = opts.useFaceAssist !== false;
    const facesByFrame = opts.facesByFrame || null;
    const faceDetectInterval =
      Number.isFinite(opts.faceDetectInterval) && opts.faceDetectInterval >= 1
        ? Math.floor(opts.faceDetectInterval)
        : 3;

    let prevFeat = firstFeat;
    let currRect = anchorRect;
    let velocity = { vx: 0, vy: 0 };
    let prevConfidence = 1.0;
    let lostFrames = 0;
    let adaptiveAnchor = anchorTemplate;
    let confSum = 0;
    let confCount = 0;
    let faceFusionCount = 0;

    for (let i = 1; i < frames.length; i += 1) {
      const frame = frames[i];
      const currFeat = ensureFrameFeatures(frame, maxWorkWidth);

      const stepRes = trackPatchBetweenFrames(prevFeat, currFeat, currRect, {
        anchorTemplate: adaptiveAnchor,
        anchorWeight: opts.anchorWeight !== undefined ? opts.anchorWeight : 0.3,
        velocity,
        initialRect: anchorRect,
        searchRadiusRatio: opts.searchRadiusRatio,
        prevConfidence,
        allowScale: opts.allowScale,
        scales: opts.scales,
        minSize,
        maxSize,
        maxWorkWidth,
      });

      let stepRect = stepRes.rect;
      let stepConf = stepRes.confidence;
      let stepVel = stepRes.velocity;
      let didFuse = false;

      // 하이브리드 얼굴 보조 융합 (주기적, 패치 신뢰도 저하, 또는 가림 직후 재획득)
      if (useFaceAssist && facesByFrame) {
        const frameFaces = Array.isArray(facesByFrame)
          ? facesByFrame[i]
          : facesByFrame instanceof Map
            ? facesByFrame.get(i)
            : facesByFrame[i];
        const shouldCheckFace =
          Array.isArray(frameFaces) &&
          frameFaces.length > 0 &&
          (opts.alwaysCheckFaces === true || lostFrames > 0 || i % faceDetectInterval === 0 || stepConf < 0.68);
        if (shouldCheckFace) {
          const fused = fuseFaceDetection(stepRect, frameFaces, anchorRect, stepConf, Object.assign({}, opts, {
            currFeatures: opts.disableAppearanceLock ? null : currFeat,
            anchorTemplate: opts.disableAppearanceLock ? null : adaptiveAnchor,
            lostFrames,
          }));
          if (fused.fused) {
            const oldCx = currRect.x + currRect.w * 0.5;
            const oldCy = currRect.y + currRect.h * 0.5;
            const newCx = fused.rect.x + fused.rect.w * 0.5;
            const newCy = fused.rect.y + fused.rect.h * 0.5;
            stepRect = fused.rect;
            stepConf = fused.confidence;
            stepVel = {
              vx: (newCx - oldCx) * 0.65 + velocity.vx * 0.35,
              vy: (newCy - oldCy) * 0.65 + velocity.vy * 0.35,
            };
            faceFusionCount += 1;
            didFuse = true;
            // 고신뢰 얼굴 재확인 시 적응형 앵커를 완만히 갱신(조명/각도 변화 대응)
            if (currFeat && adaptiveAnchor && stepConf >= 0.65) {
              const freshTpl = extractPatchTemplate(currFeat, stepRect, {
                gridW: adaptiveAnchor.gridW,
                gridH: adaptiveAnchor.gridH,
              });
              if (freshTpl) {
                adaptiveAnchor = blendTemplates(adaptiveAnchor, freshTpl, 0.15);
              }
            }
          }
        }
      }

      if (didFuse || stepConf >= 0.55) {
        lostFrames = 0;
      } else {
        lostFrames += 1;
      }

      currRect = stepRect;
      velocity = stepVel;
      prevConfidence = stepConf;
      prevFeat = currFeat;
      confSum += stepConf;
      confCount += 1;

      const kf = normalizeKeyframe({
        t: Number.isFinite(frame.t) ? frame.t : i,
        x: currRect.x,
        y: currRect.y,
        w: currRect.w,
        h: currRect.h,
      });
      keyframes.push(kf);

      if (typeof opts.onStep === 'function') {
        opts.onStep(i, frames.length - 1, kf, stepConf);
      }
    }

    return {
      keyframes,
      avgConfidence: confCount > 0 ? round3(confSum / confCount) : 1,
      usedFaceFusion: faceFusionCount > 0,
      faceFusionCount,
    };
  }

  // ---------------------------------------------------------------------------
  // 4. 키프레임 단순화 (4D Ramer-Douglas-Peucker) 및 방향별 병합
  // ---------------------------------------------------------------------------

  function rdpIndices4D(points, startIdx, endIdx, epsilon, keepSet) {
    if (endIdx <= startIdx + 1) return;
    const first = points[startIdx];
    const last = points[endIdx];
    const dt = last.t - first.t;

    let maxDist = -1;
    let maxIdx = -1;

    for (let i = startIdx + 1; i < endIdx; i += 1) {
      const p = points[i];
      const alpha = dt > 1e-9 ? (p.t - first.t) / dt : 0;
      const ix = first.x + (last.x - first.x) * alpha;
      const iy = first.y + (last.y - first.y) * alpha;
      const iw = first.w + (last.w - first.w) * alpha;
      const ih = first.h + (last.h - first.h) * alpha;

      // 4D (x, y, w, h) 유클리드 오차
      const dx = p.x - ix;
      const dy = p.y - iy;
      const dw = p.w - iw;
      const dh = p.h - ih;
      const dist = Math.sqrt(dx * dx + dy * dy + dw * dw + dh * dh);

      if (dist > maxDist) {
        maxDist = dist;
        maxIdx = i;
      }
    }

    if (maxDist > epsilon && maxIdx !== -1) {
      keepSet.add(maxIdx);
      rdpIndices4D(points, startIdx, maxIdx, epsilon, keepSet);
      rdpIndices4D(points, maxIdx, endIdx, epsilon, keepSet);
    }
  }

  /**
   * 시간 t 위의 4D (x, y, w, h) Ramer-Douglas-Peucker 키프레임 단순화
   * 시작점과 끝점은 항상 보존한다.
   * @param {Array<{t:number,x:number,y:number,w:number,h:number}>} keyframes
   * @param {number} [epsilon=0.008]
   * @returns {Array<{t:number,x:number,y:number,w:number,h:number}>}
   */
  function simplifyKeyframes(keyframes, epsilon) {
    if (!Array.isArray(keyframes) || keyframes.length === 0) return [];
    const sorted = keyframes
      .filter((kf) => kf && Number.isFinite(kf.t))
      .map(normalizeKeyframe)
      .sort((a, b) => a.t - b.t);

    if (sorted.length <= 2) return sorted;

    const eps = Number.isFinite(epsilon) && epsilon >= 0 ? epsilon : DEFAULT_SIMPLIFY_EPSILON;
    if (eps === 0) return sorted;

    const keep = new Set([0, sorted.length - 1]);
    rdpIndices4D(sorted, 0, sorted.length - 1, eps, keep);

    const indices = Array.from(keep).sort((a, b) => a - b);
    return indices.map((idx) => sorted[idx]);
  }

  /**
   * 기존 키프레임과 새로 추적된 키프레임을 방향(forward/backward/both)에 따라 병합
   * @param {Array<object>} existingKeyframes
   * @param {Array<object>} trackedKeyframes
   * @param {'forward'|'backward'|'both'} direction
   * @param {number} fromLocalTime
   * @returns {Array<{t:number,x:number,y:number,w:number,h:number}>}
   */
  function mergeTrackedKeyframes(existingKeyframes, trackedKeyframes, direction, fromLocalTime) {
    const existing = Array.isArray(existingKeyframes)
      ? existingKeyframes.filter((kf) => kf && Number.isFinite(kf.t)).map(normalizeKeyframe)
      : [];
    const tracked = Array.isArray(trackedKeyframes)
      ? trackedKeyframes.filter((kf) => kf && Number.isFinite(kf.t)).map(normalizeKeyframe).sort((a, b) => a.t - b.t)
      : [];

    if (tracked.length === 0) {
      return existing.sort((a, b) => a.t - b.t);
    }

    const dir = direction === 'backward' || direction === 'both' ? direction : 'forward';
    const anchorT = Number.isFinite(fromLocalTime) ? fromLocalTime : tracked[0].t;
    const MARGIN = 0.02;

    let preserved = [];
    if (dir === 'forward') {
      preserved = existing.filter((kf) => kf.t < anchorT - MARGIN);
    } else if (dir === 'backward') {
      preserved = existing.filter((kf) => kf.t > anchorT + MARGIN);
    } else {
      const trackedStart = tracked[0].t;
      const trackedEnd = tracked[tracked.length - 1].t;
      preserved = existing.filter((kf) => kf.t < trackedStart - 1e-6 || kf.t > trackedEnd + 1e-6);
    }

    // 중복 시각은 새로 추적된 키프레임 우선
    const combined = preserved.map((kf) => ({ kf, priority: 0 })).concat(tracked.map((kf) => ({ kf, priority: 1 })));
    combined.sort((a, b) => a.kf.t - b.kf.t || a.priority - b.priority);

    const deduped = [];
    for (let i = 0; i < combined.length; i += 1) {
      const cur = combined[i];
      if (deduped.length > 0 && Math.abs(deduped[deduped.length - 1].kf.t - cur.kf.t) <= 0.001) {
        if (cur.priority >= deduped[deduped.length - 1].priority) {
          deduped[deduped.length - 1] = cur;
        }
      } else {
        deduped.push(cur);
      }
    }

    return deduped.map((entry) => normalizeKeyframe(entry.kf));
  }

  // ---------------------------------------------------------------------------
  // 5. 비디오 추적 오케스트레이터 (seek + offscreen canvas + 하이브리드 추적)
  // ---------------------------------------------------------------------------

  function seekVideoTo(videoEl, targetTime, timeoutMs, signal) {
    if (signal && signal.aborted) {
      return Promise.resolve({ aborted: true, timedOut: false });
    }
    const safeDuration = Number.isFinite(videoEl.duration) && videoEl.duration > 0 ? videoEl.duration : Infinity;
    const clampedTarget = clamp(targetTime, 0, safeDuration);

    if (
      Number.isFinite(videoEl.currentTime) &&
      Math.abs(videoEl.currentTime - clampedTarget) < 0.004 &&
      (!Number.isFinite(videoEl.readyState) || videoEl.readyState >= 2)
    ) {
      return Promise.resolve({ aborted: false, timedOut: false });
    }

    return new Promise((resolve) => {
      let settled = false;
      const ms = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : DEFAULT_SEEK_TIMEOUT_MS;

      function cleanup() {
        clearTimeout(timer);
        if (typeof videoEl.removeEventListener === 'function') {
          videoEl.removeEventListener('seeked', onSeeked);
          videoEl.removeEventListener('error', onError);
        }
        if (signal && typeof signal.removeEventListener === 'function') {
          signal.removeEventListener('abort', onAbort);
        }
      }

      function finish(result) {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(result);
      }

      function onSeeked() {
        finish({ aborted: false, timedOut: false });
      }
      function onError() {
        finish({ aborted: false, timedOut: true });
      }
      function onAbort() {
        finish({ aborted: true, timedOut: false });
      }

      const timer = setTimeout(() => finish({ aborted: false, timedOut: true }), ms);

      if (typeof videoEl.addEventListener === 'function') {
        videoEl.addEventListener('seeked', onSeeked, { once: true });
        videoEl.addEventListener('error', onError, { once: true });
      }
      if (signal && typeof signal.addEventListener === 'function') {
        signal.addEventListener('abort', onAbort, { once: true });
      }

      try {
        videoEl.currentTime = clampedTarget;
      } catch (_) {
        finish({ aborted: false, timedOut: true });
        return;
      }

      // 이벤트 리스너가 없는 목(mock) 비디오 요소 호환
      if (typeof videoEl.addEventListener !== 'function') {
        finish({ aborted: false, timedOut: false });
      }
    });
  }

  function createCaptureHelper(videoEl, maxWorkWidth) {
    const dims = getSourceDimensions(videoEl);
    const srcW = dims.width || 320;
    const srcH = dims.height || 180;
    const scale = srcW > maxWorkWidth ? maxWorkWidth / srcW : 1;
    const workW = Math.max(16, Math.round(srcW * scale));
    const workH = Math.max(16, Math.round(srcH * scale));

    let canvas = null;
    if (root && root.document && typeof root.document.createElement === 'function') {
      canvas = root.document.createElement('canvas');
      canvas.width = workW;
      canvas.height = workH;
    } else if (typeof OffscreenCanvas === 'function') {
      canvas = new OffscreenCanvas(workW, workH);
    }

    const ctx = canvas ? canvas.getContext('2d', { willReadFrequently: true }) : null;

    return {
      canvas,
      workW,
      workH,
      capture() {
        if (!ctx || !canvas) return null;
        ctx.drawImage(videoEl, 0, 0, workW, workH);
        const imgData = ctx.getImageData(0, 0, workW, workH);
        return {
          features: extractFrameFeatures(imgData.data, workW, workH, { maxWorkWidth }),
          faceSource: videoEl && videoEl.videoWidth > 0 ? videoEl : canvas,
        };
      },
    };
  }

  function buildTimeSequence(startT, endT, stepSec, isBackward) {
    const list = [round3(startT)];
    const step = Math.max(0.03, stepSec);
    if (!isBackward) {
      let cur = startT + step;
      while (cur < endT - 0.005) {
        list.push(round3(cur));
        cur += step;
      }
      if (endT - list[list.length - 1] > 0.005) {
        list.push(round3(endT));
      }
    } else {
      let cur = startT - step;
      while (cur > endT + 0.005) {
        list.push(round3(cur));
        cur -= step;
      }
      if (list[list.length - 1] - endT > 0.005) {
        list.push(round3(endT));
      }
    }
    return list;
  }

  function yieldToUi() {
    return new Promise((resolve) => setTimeout(resolve, 0));
  }

  /**
   * HTMLVideoElement에서 마스크 영역을 자동 추적하고 키프레임 단순화 및 병합 결과를 반환
   * @param {HTMLVideoElement|object} videoEl
   * @param {object} clip
   * @param {object} mask
   * @param {object} [options]
   * @returns {Promise<{ keyframes: Array<object>, rawKeyframes: Array<object>, mergedKeyframes: Array<object>, rawCount: number, simplifiedCount: number, avgConfidence: number, usedFaceAssist: boolean, faceEngine: string, faceFusionCount: number, cancelled: boolean }>}
   */
  async function trackMaskInVideo(videoEl, clip, mask, options) {
    const opts = options && typeof options === 'object' ? options : {};
    const direction =
      opts.direction === 'backward' || opts.direction === 'both' ? opts.direction : 'forward';
    const presetEntry = TRACK_PRESETS[opts.preset] || TRACK_PRESETS.balanced;
    const stepSec =
      Number.isFinite(opts.stepSec) && opts.stepSec > 0
        ? clamp(opts.stepSec, 0.03, 2.0)
        : presetEntry.stepSec;
    const useFaceAssist = opts.useFaceAssist !== undefined ? Boolean(opts.useFaceAssist) : true;
    const useRoiAssist = opts.useRoiAssist !== undefined ? Boolean(opts.useRoiAssist) : true;
    const faceOnlyMode = Boolean(opts.faceOnlyMode);
    const faceSensitivity =
      opts.faceSensitivity && FACE_SENSITIVITY_PRESETS[opts.faceSensitivity]
        ? opts.faceSensitivity
        : 'normal';
    const faceMinScore = Number.isFinite(opts.faceMinScore)
      ? opts.faceMinScore
      : FACE_SENSITIVITY_PRESETS[faceSensitivity].minScore;
    const simplifyEpsilon =
      Number.isFinite(opts.simplifyEpsilon) && opts.simplifyEpsilon >= 0
        ? opts.simplifyEpsilon
        : DEFAULT_SIMPLIFY_EPSILON;
    const signal = opts.signal || null;
    const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : null;
    const seekTimeoutMs = Number.isFinite(opts.seekTimeoutMs) ? opts.seekTimeoutMs : DEFAULT_SEEK_TIMEOUT_MS;
    const maxWorkWidth = opts.maxWorkWidth || DEFAULT_WORK_WIDTH;
    const faceDetectInterval =
      Number.isFinite(opts.faceDetectInterval) && opts.faceDetectInterval >= 1
        ? Math.floor(opts.faceDetectInterval)
        : 2;

    const safeMask = mask && typeof mask === 'object' ? mask : { localStart: 0, localEnd: 0, keyframes: [] };
    const safeClip = clip && typeof clip === 'object' ? clip : {};

    const clipStart = Number.isFinite(safeClip.trimStart) ? safeClip.trimStart : 0;
    const clipEnd = Number.isFinite(safeClip.trimEnd)
      ? safeClip.trimEnd
      : Number.isFinite(safeClip.duration)
        ? clipStart + safeClip.duration
        : Number.isFinite(videoEl && videoEl.duration)
          ? videoEl.duration
          : Number.isFinite(safeMask.localEnd)
            ? safeMask.localEnd
            : clipStart;

    const maskStart = Number.isFinite(safeMask.localStart) ? safeMask.localStart : clipStart;
    const maskEnd = Number.isFinite(safeMask.localEnd) ? safeMask.localEnd : clipEnd;
    const rangeStart = Math.max(clipStart, maskStart);
    const rangeEnd = Math.max(rangeStart, Math.min(clipEnd, maskEnd));

    const requestedFrom = Number.isFinite(opts.fromLocalTime)
      ? opts.fromLocalTime
      : Number.isFinite(videoEl && videoEl.currentTime)
        ? videoEl.currentTime
        : rangeStart;
    const fromLocalTime = round3(clamp(requestedFrom, rangeStart, rangeEnd));

    const rawInitialRect =
      opts.initialRect ||
      evaluateMaskFallback(safeMask, fromLocalTime) ||
      (Array.isArray(safeMask.keyframes) && safeMask.keyframes[0]) || {
        x: 0.42,
        y: 0.42,
        w: 0.16,
        h: 0.16,
      };
    const anchorRect = clampRect(rawInitialRect, opts.minSize, opts.maxSize);

    const forwardTimes =
      direction === 'forward' || direction === 'both'
        ? buildTimeSequence(fromLocalTime, rangeEnd, stepSec, false)
        : [];
    const backwardTimes =
      direction === 'backward' || direction === 'both'
        ? buildTimeSequence(fromLocalTime, rangeStart, stepSec, true)
        : [];

    // 전체 처리 단계 수 (양방향 시 시작 프레임 1회만 카운트)
    const totalSteps = Math.max(
      1,
      (forwardTimes.length > 0 ? forwardTimes.length - 1 : 0) +
        (backwardTimes.length > 0 ? backwardTimes.length - 1 : 0) +
        1
    );

    if (videoEl && typeof videoEl.pause === 'function' && !videoEl.paused) {
      try {
        videoEl.pause();
      } catch (_) {
        // 일시정지 실패는 무시
      }
    }

    const captureHelper =
      typeof opts.captureFrame === 'function'
        ? null
        : createCaptureHelper(videoEl, maxWorkWidth);

    async function captureAt(localTime) {
      if (signal && signal.aborted) {
        return { aborted: true, features: null, faceSource: null };
      }
      if (typeof opts.captureFrame === 'function') {
        const customFrame = await opts.captureFrame(videoEl, localTime);
        if (signal && signal.aborted) {
          return { aborted: true, features: null, faceSource: null };
        }
        if (!customFrame) return { aborted: false, features: null, faceSource: null };
        const feat = ensureFrameFeatures(customFrame, maxWorkWidth);
        return {
          aborted: false,
          features: feat,
          faceSource: customFrame.faceSource || customFrame,
        };
      }

      const seekRes = await seekVideoTo(videoEl, localTime, seekTimeoutMs, signal);
      if (seekRes.aborted || (signal && signal.aborted)) {
        return { aborted: true, features: null, faceSource: null };
      }
      const snap = captureHelper ? captureHelper.capture() : null;
      return {
        aborted: false,
        features: snap ? snap.features : null,
        faceSource: snap ? snap.faceSource : videoEl,
      };
    }

    let completedSteps = 0;
    let cancelled = Boolean(signal && signal.aborted);
    let confSum = 0;
    let confCount = 0;
    let faceAssistAvailable = useFaceAssist;
    let usedFaceAssist = false;
    let faceEngine = useFaceAssist ? 'pending' : 'disabled';
    let faceFusionCount = 0;
    let roiFusionCount = 0;

    const anchorKf = normalizeKeyframe({
      t: fromLocalTime,
      x: anchorRect.x,
      y: anchorRect.y,
      w: anchorRect.w,
      h: anchorRect.h,
    });

    const forwardResults = [];
    const backwardResults = [];

    try {
      if (onProgress) {
        onProgress({
          current: 0,
          total: totalSteps,
          percent: 0,
          localTime: fromLocalTime,
          rect: anchorRect,
          phase: 'init',
        });
      }

      if (!cancelled) {
        // 기준(앵커) 프레임 캡처 및 템플릿 추출 (양방향 모두 동일 앵커 공유)
        const anchorSnap = await captureAt(fromLocalTime);
        if (anchorSnap.aborted) {
          cancelled = true;
        } else {
          const anchorFeatures = anchorSnap.features;
          const anchorTemplate = anchorFeatures
            ? extractPatchTemplate(anchorFeatures, anchorRect, { maxWorkWidth })
            : null;

          completedSteps = 1;
          if (onProgress) {
            onProgress({
              current: completedSteps,
              total: totalSteps,
              percent: Math.round((completedSteps / totalSteps) * 100),
              localTime: fromLocalTime,
              rect: anchorRect,
              phase: direction === 'backward' ? 'backward' : 'forward',
            });
          }

          // 단일 방향 추적 루프
          const runPass = async (times, phaseLabel, targetArray) => {
            let prevFeat = anchorFeatures;
            let currRect = anchorRect;
            let velocity = { vx: 0, vy: 0 };
            let prevConfidence = 1.0;
            let lostFrames = 0;
            let adaptiveAnchor = anchorTemplate;

            for (let i = 1; i < times.length; i += 1) {
              if (signal && signal.aborted) {
                cancelled = true;
                break;
              }
              const t = times[i];
              const snap = await captureAt(t);
              if (snap.aborted) {
                cancelled = true;
                break;
              }

              const stepRes = trackPatchBetweenFrames(prevFeat, snap.features, currRect, {
                anchorTemplate: adaptiveAnchor,
                anchorWeight:
                  opts.anchorWeight !== undefined
                    ? opts.anchorWeight
                    : faceOnlyMode
                      ? 0.45
                      : useFaceAssist
                        ? 0.38
                        : 0.3,
                velocity,
                initialRect: anchorRect,
                searchRadiusRatio: opts.searchRadiusRatio,
                prevConfidence: lostFrames > 0 ? Math.min(prevConfidence, 0.4) : prevConfidence,
                allowScale: opts.allowScale,
                scales: opts.scales,
                minSize: opts.minSize,
                maxSize: opts.maxSize,
                maxWorkWidth,
              });

              let stepRect = stepRes.rect;
              let stepConf = stepRes.confidence;
              let stepVel = stepRes.velocity;
              let didFuse = false;

              // 하이브리드 얼굴 보조 감지 (전체 프레임 + 원거리·작은 얼굴용 ROI 확대 재탐지 + 4중 사물 오탐 차단 + ID-Lock)
              if (faceAssistAvailable && snap.faceSource) {
                const needFaceCheck =
                  faceOnlyMode ||
                  lostFrames > 0 ||
                  i % faceDetectInterval === 0 ||
                  stepConf < 0.68 ||
                  opts.alwaysCheckFaces === true;
                if (needFaceCheck) {
                  const detectOpts = {
                    detector: opts.detector,
                    paddingRatio: opts.facePaddingRatio,
                    minScore: faceMinScore,
                    sensitivity: faceSensitivity,
                    preferNative: opts.preferNative,
                    allowCdn: opts.allowCdn,
                    cdnLoader: opts.cdnLoader,
                    timeoutMs: opts.faceTimeoutMs,
                    frameFeatures: snap.features,
                    validateSkinTone: opts.validateSkinTone,
                  };
                  const detectRes = await detectFacesInSource(snap.faceSource, detectOpts);
                  if (signal && signal.aborted) {
                    cancelled = true;
                    break;
                  }
                  faceEngine = detectRes.engine;
                  if (detectRes.engine === 'unavailable') {
                    // 오프라인/미지원 시 이후 프레임은 패치 추적만 즉시 실행
                    faceAssistAvailable = false;
                  } else {
                    usedFaceAssist = true;
                    const fuseOpts = Object.assign({}, opts, {
                      currFeatures: opts.disableAppearanceLock ? null : snap.features,
                      anchorTemplate: opts.disableAppearanceLock ? null : adaptiveAnchor,
                      lostFrames,
                    });
                    let fused =
                      detectRes.faces.length > 0
                        ? fuseFaceDetection(stepRect, detectRes.faces, anchorRect, stepConf, fuseOpts)
                        : { rect: stepRect, fused: false, matchedFace: null, confidence: stepConf };

                    // 전체 프레임에서 못 찾았거나 매칭 실패 시 ROI 확대 크롭 재탐지 (작은/원거리 아이 얼굴 포착)
                    if (!fused.fused && useRoiAssist && !opts.detector) {
                      const roiRes = await detectFacesInRoi(snap.faceSource, stepRect, detectOpts);
                      if (signal && signal.aborted) {
                        cancelled = true;
                        break;
                      }
                      if (roiRes && Array.isArray(roiRes.faces) && roiRes.faces.length > 0) {
                        const roiFused = fuseFaceDetection(stepRect, roiRes.faces, anchorRect, stepConf, fuseOpts);
                        if (roiFused.fused) {
                          fused = roiFused;
                          roiFusionCount += 1;
                        }
                      }
                    }

                    if (fused.fused) {
                      const oldCx = currRect.x + currRect.w * 0.5;
                      const oldCy = currRect.y + currRect.h * 0.5;
                      const newCx = fused.rect.x + fused.rect.w * 0.5;
                      const newCy = fused.rect.y + fused.rect.h * 0.5;
                      stepRect = fused.rect;
                      stepConf = fused.confidence;
                      stepVel = {
                        vx: (newCx - oldCx) * 0.65 + velocity.vx * 0.35,
                        vy: (newCy - oldCy) * 0.65 + velocity.vy * 0.35,
                      };
                      faceFusionCount += 1;
                      didFuse = true;
                      // 고신뢰(>= 0.72) 검증된 얼굴일 때만 적응형 앵커를 갱신하되 최초 앵커 비중을 보존해 배경 사물 오염 차단
                      if (snap.features && anchorTemplate && stepConf >= 0.72) {
                        const freshTpl = extractPatchTemplate(snap.features, stepRect, {
                          gridW: anchorTemplate.gridW,
                          gridH: anchorTemplate.gridH,
                        });
                        if (freshTpl) {
                          adaptiveAnchor = blendTemplates(freshTpl, anchorTemplate, 0.72);
                        }
                      }
                    }
                  }
                }
              }

              // 얼굴 전용 모드(faceOnlyMode): AI가 활성 상태인데 얼굴을 못 찾고 패치 신뢰도가 낮거나 피부톤이 전혀 없는 사물로 끌려가려 하면 위치 고정 대기
              if (faceOnlyMode && usedFaceAssist && !didFuse) {
                const skinRatio = snap.features ? computeSkinToneRatio(snap.features, stepRect) : null;
                const looksLikeNonFaceObject = skinRatio !== null && skinRatio < 0.05;
                if (stepConf < 0.64 || looksLikeNonFaceObject) {
                  stepRect = currRect;
                  stepVel = { vx: 0, vy: 0 };
                }
              }

              if (didFuse || stepConf >= 0.55) {
                lostFrames = 0;
              } else {
                lostFrames += 1;
              }

              currRect = stepRect;
              velocity = stepVel;
              prevConfidence = stepConf;
              prevFeat = snap.features;
              confSum += stepConf;
              confCount += 1;

              const kf = normalizeKeyframe({
                t,
                x: currRect.x,
                y: currRect.y,
                w: currRect.w,
                h: currRect.h,
              });
              targetArray.push(kf);

              completedSteps += 1;
              if (onProgress) {
                onProgress({
                  current: completedSteps,
                  total: totalSteps,
                  percent: Math.min(99, Math.round((completedSteps / totalSteps) * 100)),
                  localTime: t,
                  rect: currRect,
                  phase: phaseLabel,
                  faceFusionCount,
                  roiFusionCount,
                  faceEngine,
                  confidence: stepConf,
                });
              }

              // UI 응답성(취소 버튼/진행률 바) 유지를 위해 주기적 양보
              if (i % 4 === 0) {
                await yieldToUi();
              }
            }
          };

          if (!cancelled && forwardTimes.length > 1) {
            await runPass(forwardTimes, 'forward', forwardResults);
          }
          if (!cancelled && backwardTimes.length > 1) {
            await runPass(backwardTimes, 'backward', backwardResults);
          }
        }
      }
    } finally {
      // 추적 완료 또는 취소 시 항상 기준 시각으로 비디오 위치 복원
      if (videoEl && typeof videoEl === 'object') {
        try {
          await seekVideoTo(videoEl, fromLocalTime, Math.min(seekTimeoutMs, 1500), null);
        } catch (_) {
          // 복원 시크 오류 무시
        }
      }
    }

    // 시간 순 raw 키프레임 조립
    const rawKeyframes = backwardResults
      .slice()
      .reverse()
      .concat([anchorKf], forwardResults)
      .sort((a, b) => a.t - b.t);

    if (onProgress && !cancelled) {
      onProgress({
        current: totalSteps,
        total: totalSteps,
        percent: 99,
        localTime: fromLocalTime,
        rect: anchorRect,
        phase: 'simplify',
      });
    }

    const simplified = simplifyKeyframes(rawKeyframes, simplifyEpsilon);
    const mergedKeyframes = mergeTrackedKeyframes(
      safeMask.keyframes,
      simplified,
      direction,
      fromLocalTime
    );

    if (onProgress) {
      onProgress({
        current: completedSteps,
        total: totalSteps,
        percent: cancelled ? Math.round((completedSteps / totalSteps) * 100) : 100,
        localTime: fromLocalTime,
        rect: anchorRect,
        phase: cancelled ? 'cancelled' : 'done',
      });
    }

    return {
      keyframes: simplified,
      rawKeyframes,
      mergedKeyframes,
      rawCount: rawKeyframes.length,
      simplifiedCount: simplified.length,
      avgConfidence: confCount > 0 ? round3(confSum / confCount) : 1,
      usedFaceAssist,
      faceEngine,
      faceFusionCount,
      roiFusionCount,
      faceSensitivity,
      cancelled,
    };
  }

  return {
    TRACK_PRESETS,
    FACE_SENSITIVITY_PRESETS,
    MEDIAPIPE_VISION_BUNDLE_URL,
    MEDIAPIPE_VISION_FALLBACK_BUNDLE_URL,
    MEDIAPIPE_WASM_ROOT,
    MEDIAPIPE_FACE_MODEL_URL,
    detectFacesInSource,
    detectFacesInRoi,
    nmsFaces,
    validateFaceKeypoints,
    isValidFaceGeometry,
    computeSkinToneRatio,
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
    clampRect,
  };
});

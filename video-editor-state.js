/**
 * 뉴키즈 홍보 동영상 편집기 — 상태 스토어 · 타임라인 수학 · 클립 고정 마스크 좌표 투영
 * 순수 Vanilla JS (UMD-lite: 브라우저 window.NKVideoState / Node CommonJS 공용)
 */
(function (root, factory) {
  'use strict';
  const api = factory(root);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.NKVideoState = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  const MAX_HISTORY_STEPS = 40;
  const MIN_SEGMENT_DURATION = 0.1;
  const MIN_CLIP_SPEED = 0.5;
  const MAX_CLIP_SPEED = 2.0;

  /** 브라우저 CONFIG 미존재 환경(Node 테스트 등)용 기본 회사/로고 폴백 */
  function getDefaultConfig() {
    const cfg = (root && root.CONFIG) || {};
    const company = cfg.COMPANY || {};
    return {
      LOGO_URL: cfg.LOGO_URL || 'logo-n.png',
      COMPANY: {
        NAME: company.NAME || '(주)뉴키즈',
        PHONE: company.PHONE || '010-2333-2563 / 010-5522-8109',
      },
    };
  }

  /** 원클릭 브랜드 템플릿 4종 */
  const BRAND_TEMPLATES = Object.freeze({
    culture: Object.freeze({
      key: 'culture',
      label: '원어민 행사',
      badge: '원어민 행사',
      subtitle: '원어민 선생님과 함께하는 특별한 하루',
      bgColor: '#fbf6ee',
      primaryColor: '#172451',
      accentColor: '#b85a17',
      textColor: '#172451',
      titleFont: "'Jua', 'Pretendard', sans-serif",
      bodyFont: "'Pretendard', -apple-system, sans-serif",
      subtitleBgColor: 'rgba(23, 36, 81, 0.84)',
      subtitleStrokeColor: '#172451',
      outroHeadline: '우리 원에 딱 맞는 행사 문의',
      outroCta: '뉴키즈 홈페이지에서 간편 견적 요청',
    }),
    season: Object.freeze({
      key: 'season',
      label: '시즌 테마 행사',
      badge: '시즌 테마 행사',
      subtitle: '계절의 설렘을 담은 특별한 체험 프로그램',
      bgColor: '#fff7ed',
      primaryColor: '#9a3412',
      accentColor: '#ea580c',
      textColor: '#7c2d12',
      titleFont: "'Jua', 'Pretendard', sans-serif",
      bodyFont: "'Pretendard', -apple-system, sans-serif",
      subtitleBgColor: 'rgba(154, 52, 18, 0.84)',
      subtitleStrokeColor: '#7c2d12',
      outroHeadline: '시즌 행사 일정 · 견적 문의',
      outroCta: '뉴키즈 홈페이지에서 간편 견적 요청',
    }),
    play: Object.freeze({
      key: 'play',
      label: '놀이행사',
      badge: '놀이행사',
      subtitle: '아이들의 웃음이 터지는 신나는 체험 놀이',
      bgColor: '#ecfdf5',
      primaryColor: '#065f46',
      accentColor: '#0ea5e9',
      textColor: '#064e3b',
      titleFont: "'Jua', 'Pretendard', sans-serif",
      bodyFont: "'Pretendard', -apple-system, sans-serif",
      subtitleBgColor: 'rgba(6, 95, 70, 0.84)',
      subtitleStrokeColor: '#064e3b',
      outroHeadline: '우리 원 놀이행사 맞춤 상담',
      outroCta: '뉴키즈 홈페이지에서 간편 견적 요청',
    }),
    edu: Object.freeze({
      key: 'edu',
      label: '교재소개',
      badge: '교재소개',
      subtitle: '체계적인 커리큘럼과 즐거운 영어 학습',
      bgColor: '#eff6ff',
      primaryColor: '#1a3c6e',
      accentColor: '#b85a17',
      textColor: '#1a3c6e',
      titleFont: "'Pretendard', 'Noto Sans KR', sans-serif",
      bodyFont: "'Pretendard', -apple-system, sans-serif",
      subtitleBgColor: 'rgba(26, 60, 110, 0.86)',
      subtitleStrokeColor: '#172451',
      outroHeadline: '교재 샘플 · 도입 상담 문의',
      outroCta: '뉴키즈 홈페이지에서 샘플 · 견적 신청',
    }),
  });

  const ASPECT_RESOLUTIONS = Object.freeze({
    '16:9': Object.freeze({
      '1080p': Object.freeze({ width: 1920, height: 1080 }),
      '720p': Object.freeze({ width: 1280, height: 720 }),
    }),
    '9:16': Object.freeze({
      '1080p': Object.freeze({ width: 1080, height: 1920 }),
      '720p': Object.freeze({ width: 720, height: 1280 }),
    }),
  });

  function roundTime(value) {
    if (!Number.isFinite(value)) return 0;
    return Math.round(value * 1e6) / 1e6;
  }

  function clamp(value, min, max) {
    if (!Number.isFinite(value)) return min;
    return Math.min(max, Math.max(min, value));
  }

  function clampSpeed(speed) {
    const num = Number(speed);
    if (!Number.isFinite(num)) return 1.0;
    return clamp(num, MIN_CLIP_SPEED, MAX_CLIP_SPEED);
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

  let idCounter = 0;

  function generateId(prefix) {
    idCounter += 1;
    const rand = Math.random().toString(36).slice(2, 6);
    const ts = Date.now().toString(36);
    return `${prefix}_${ts}_${idCounter.toString(36)}${rand}`;
  }

  function createProjectId() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    const rand = Math.random().toString(36).slice(2, 6);
    return `proj_${y}${m}${d}_${rand}`;
  }

  function resolveResolution(aspect, quality) {
    const safeAspect = aspect === '9:16' ? '9:16' : '16:9';
    const safeQuality = quality === '720p' ? '720p' : '1080p';
    return {
      aspect: safeAspect,
      quality: safeQuality,
      ...ASPECT_RESOLUTIONS[safeAspect][safeQuality],
    };
  }

  /**
   * 스펙 5.3 스키마에 맞춘 기본 프로젝트 객체 생성
   * @param {object} [overrides]
   * @returns {object}
   */
  function createEmptyProject(overrides) {
    const cfg = getDefaultConfig();
    const ov = overrides && typeof overrides === 'object' ? overrides : {};
    const ovBrand = ov.brand && typeof ov.brand === 'object' ? ov.brand : {};
    const tplKey = BRAND_TEMPLATES[ovBrand.templateKey] ? ovBrand.templateKey : 'culture';
    const tpl = BRAND_TEMPLATES[tplKey];

    const ovSettings = ov.settings && typeof ov.settings === 'object' ? ov.settings : {};
    const res = resolveResolution(ovSettings.aspect || '16:9', ovSettings.quality || '1080p');

    const base = {
      version: 1,
      id: ov.id || createProjectId(),
      name: typeof ov.name === 'string' && ov.name.trim() ? ov.name : '새 홍보 영상',
      updatedAt: ov.updatedAt || new Date().toISOString(),
      settings: {
        aspect: res.aspect,
        width: Number.isFinite(ovSettings.width) ? ovSettings.width : res.width,
        height: Number.isFinite(ovSettings.height) ? ovSettings.height : res.height,
        fps: Number.isFinite(ovSettings.fps) ? ovSettings.fps : 30,
        quality: res.quality,
      },
      linkedPost: ov.linkedPost ? deepClone(ov.linkedPost) : null,
      brand: {
        templateKey: tplKey,
        showWatermark: ovBrand.showWatermark !== undefined ? Boolean(ovBrand.showWatermark) : true,
        watermarkPosition: ovBrand.watermarkPosition || 'top-right',
        watermarkOpacity:
          Number.isFinite(ovBrand.watermarkOpacity) ? clamp(ovBrand.watermarkOpacity, 0, 1) : 0.85,
        intro: {
          enabled: ovBrand.intro?.enabled !== undefined ? Boolean(ovBrand.intro.enabled) : true,
          duration:
            Number.isFinite(ovBrand.intro?.duration) && ovBrand.intro.duration >= 0
              ? ovBrand.intro.duration
              : 2.5,
          badge: ovBrand.intro?.badge ?? tpl.badge,
          title: ovBrand.intro?.title ?? (ov.linkedPost?.title || '뉴키즈 홍보 영상'),
          subtitle: ovBrand.intro?.subtitle ?? tpl.subtitle,
        },
        outro: {
          enabled: ovBrand.outro?.enabled !== undefined ? Boolean(ovBrand.outro.enabled) : true,
          duration:
            Number.isFinite(ovBrand.outro?.duration) && ovBrand.outro.duration >= 0
              ? ovBrand.outro.duration
              : 3.0,
          headline: ovBrand.outro?.headline ?? tpl.outroHeadline,
          phone: ovBrand.outro?.phone ?? cfg.COMPANY.PHONE,
          cta: ovBrand.outro?.cta ?? tpl.outroCta,
        },
      },
      assets: Array.isArray(ov.assets) ? deepClone(ov.assets) : [],
      clips: Array.isArray(ov.clips) ? deepClone(ov.clips) : [],
      subtitles: Array.isArray(ov.subtitles) ? deepClone(ov.subtitles) : [],
      masks: Array.isArray(ov.masks) ? deepClone(ov.masks) : [],
      audioTracks: Array.isArray(ov.audioTracks) ? deepClone(ov.audioTracks) : [],
    };

    return base;
  }

  /**
   * 최대 40스텝 Undo/Redo와 불변 스냅샷을 보장하는 상태 스토어
   * @param {object} [initialProject]
   */
  function createStore(initialProject) {
    let current = createEmptyProject(initialProject);
    let past = [];
    let future = [];
    const listeners = new Set();

    function notify() {
      const snapshot = deepClone(current);
      listeners.forEach((fn) => {
        try {
          fn(snapshot);
        } catch (err) {
          if (typeof console !== 'undefined' && console.error) {
            console.error('[NKVideoState] 구독자 콜백 오류:', err);
          }
        }
      });
    }

    function getState() {
      return deepClone(current);
    }

    function dispatch(updaterFnOrPatch) {
      const prev = deepClone(current);
      let next;

      if (typeof updaterFnOrPatch === 'function') {
        const draft = deepClone(current);
        const result = updaterFnOrPatch(draft);
        next = result && typeof result === 'object' ? deepClone(result) : draft;
      } else if (updaterFnOrPatch && typeof updaterFnOrPatch === 'object') {
        next = Object.assign(deepClone(current), deepClone(updaterFnOrPatch));
      } else {
        return getState();
      }

      next.updatedAt = new Date().toISOString();

      past.push(prev);
      if (past.length > MAX_HISTORY_STEPS) {
        past.shift();
      }
      future = [];
      current = next;
      notify();
      return getState();
    }

    function undo() {
      if (past.length === 0) return false;
      future.push(deepClone(current));
      if (future.length > MAX_HISTORY_STEPS) {
        future.shift();
      }
      current = past.pop();
      notify();
      return true;
    }

    function redo() {
      if (future.length === 0) return false;
      past.push(deepClone(current));
      if (past.length > MAX_HISTORY_STEPS) {
        past.shift();
      }
      current = future.pop();
      notify();
      return true;
    }

    function canUndo() {
      return past.length > 0;
    }

    function canRedo() {
      return future.length > 0;
    }

    function subscribe(listener) {
      if (typeof listener !== 'function') return function noop() {};
      listeners.add(listener);
      return function unsubscribe() {
        listeners.delete(listener);
      };
    }

    function serialize() {
      return JSON.stringify(current);
    }

    function load(jsonOrProject) {
      const raw = typeof jsonOrProject === 'string' ? JSON.parse(jsonOrProject) : jsonOrProject;
      current = createEmptyProject(raw);
      past = [];
      future = [];
      notify();
      return getState();
    }

    return {
      getState,
      dispatch,
      undo,
      redo,
      canUndo,
      canRedo,
      subscribe,
      serialize,
      load,
    };
  }

  function getClipSourceSpan(clip) {
    if (Number.isFinite(clip.trimStart) && Number.isFinite(clip.trimEnd)) {
      return Math.max(0, clip.trimEnd - clip.trimStart);
    }
    if (Number.isFinite(clip.duration)) {
      return Math.max(0, clip.duration);
    }
    return 0;
  }

  /**
   * 비중첩 타임라인 세그먼트 및 총 길이 계산
   * @param {object} project
   * @returns {{ totalDuration: number, segments: Array<object> }}
   */
  function computeTimeline(project) {
    const p = project || {};
    const segments = [];
    let cursor = 0;

    const intro = p.brand && p.brand.intro;
    if (intro && intro.enabled && Number(intro.duration) > 0) {
      const dur = roundTime(Math.max(MIN_SEGMENT_DURATION, Number(intro.duration)));
      segments.push({
        id: 'seg_intro',
        kind: 'intro',
        start: cursor,
        end: roundTime(cursor + dur),
        duration: dur,
        speed: 1,
        transitionIn: { type: 'none', duration: 0 },
      });
      cursor = roundTime(cursor + dur);
    }

    const clips = Array.isArray(p.clips) ? p.clips : [];
    for (let i = 0; i < clips.length; i += 1) {
      const clip = clips[i];
      if (!clip || !clip.id) continue;
      const speed = clampSpeed(clip.speed);
      const rawSpan = getClipSourceSpan(clip);
      const dur = roundTime(Math.max(MIN_SEGMENT_DURATION, rawSpan / speed));
      const tr = clip.transitionIn && typeof clip.transitionIn === 'object' ? clip.transitionIn : {};
      const trDuration = Number.isFinite(tr.duration) && tr.duration > 0 ? roundTime(tr.duration) : 0;

      segments.push({
        id: `seg_${clip.id}`,
        kind: 'clip',
        clipId: clip.id,
        start: cursor,
        end: roundTime(cursor + dur),
        duration: dur,
        speed,
        transitionIn: {
          type: tr.type || 'none',
          duration: trDuration,
        },
      });
      cursor = roundTime(cursor + dur);
    }

    const outro = p.brand && p.brand.outro;
    if (outro && outro.enabled && Number(outro.duration) > 0) {
      const dur = roundTime(Math.max(MIN_SEGMENT_DURATION, Number(outro.duration)));
      segments.push({
        id: 'seg_outro',
        kind: 'outro',
        start: cursor,
        end: roundTime(cursor + dur),
        duration: dur,
        speed: 1,
        transitionIn: { type: 'none', duration: 0 },
      });
      cursor = roundTime(cursor + dur);
    }

    return {
      totalDuration: cursor,
      segments,
    };
  }

  /**
   * 마스크 키프레임을 원본 클립 로컬 시각 기준으로 평가 (선형 보간)
   * @param {object} mask
   * @param {number} localTime
   * @returns {{ x: number, y: number, w: number, h: number } | null}
   */
  function evaluateMaskAt(mask, localTime) {
    if (!mask || !Number.isFinite(localTime)) return null;
    if (Number.isFinite(mask.localStart) && localTime < mask.localStart) return null;
    if (Number.isFinite(mask.localEnd) && localTime > mask.localEnd) return null;
    if (!Array.isArray(mask.keyframes) || mask.keyframes.length === 0) return null;

    const sorted = mask.keyframes
      .filter((kf) => kf && Number.isFinite(kf.t))
      .slice()
      .sort((a, b) => a.t - b.t);

    if (sorted.length === 0) return null;

    const pick = (kf) => ({ x: kf.x, y: kf.y, w: kf.w, h: kf.h });

    if (localTime <= sorted[0].t) {
      return pick(sorted[0]);
    }
    const last = sorted[sorted.length - 1];
    if (localTime >= last.t) {
      return pick(last);
    }

    for (let i = 0; i < sorted.length - 1; i += 1) {
      const a = sorted[i];
      const b = sorted[i + 1];
      if (localTime >= a.t && localTime <= b.t) {
        const span = b.t - a.t;
        if (span <= 0) return pick(a);
        const alpha = (localTime - a.t) / span;
        return {
          x: a.x + (b.x - a.x) * alpha,
          y: a.y + (b.y - a.y) * alpha,
          w: a.w + (b.w - a.w) * alpha,
          h: a.h + (b.h - a.h) * alpha,
        };
      }
    }

    return pick(last);
  }

  /**
   * 분할 지점 기준으로 클립과 클립 고정 마스크를 앞/뒤 두 개로 분할
   * @param {object} project
   * @param {string} clipId
   * @param {number} timelineTimeSec
   * @returns {object}
   */
  function splitClip(project, clipId, timelineTimeSec) {
    const next = deepClone(project);
    const tl = computeTimeline(next);
    const seg = tl.segments.find((s) => s.kind === 'clip' && s.clipId === clipId);
    if (!seg) return next;

    const margin = MIN_SEGMENT_DURATION - 1e-9;
    if (timelineTimeSec < seg.start + margin || timelineTimeSec > seg.end - margin) {
      return next;
    }

    const clipIdx = next.clips.findIndex((c) => c.id === clipId);
    if (clipIdx === -1) return next;

    const origClip = next.clips[clipIdx];
    const speed = clampSpeed(origClip.speed);
    const trimStart = Number.isFinite(origClip.trimStart) ? origClip.trimStart : 0;
    const trimEnd = Number.isFinite(origClip.trimEnd)
      ? origClip.trimEnd
      : trimStart + getClipSourceSpan(origClip);

    const offsetTimeline = timelineTimeSec - seg.start;
    const splitLocalTime = roundTime(trimStart + offsetTimeline * speed);

    if (splitLocalTime <= trimStart || splitLocalTime >= trimEnd) {
      return next;
    }

    const rightClipId = generateId('clp');
    const leftClip = Object.assign(deepClone(origClip), {
      trimStart,
      trimEnd: splitLocalTime,
      duration: roundTime(splitLocalTime - trimStart),
    });
    const rightClip = Object.assign(deepClone(origClip), {
      id: rightClipId,
      trimStart: splitLocalTime,
      trimEnd,
      duration: roundTime(trimEnd - splitLocalTime),
      transitionIn: { type: 'none', duration: 0 },
    });

    next.clips.splice(clipIdx, 1, leftClip, rightClip);

    // 클립 고정 마스크 분할·복제
    if (Array.isArray(next.masks) && next.masks.length > 0) {
      const updatedMasks = [];
      for (let i = 0; i < next.masks.length; i += 1) {
        const mask = next.masks[i];
        if (!mask || mask.clipId !== clipId) {
          updatedMasks.push(mask);
          continue;
        }

        const mStart = Number(mask.localStart);
        const mEnd = Number(mask.localEnd);

        if (mEnd <= splitLocalTime) {
          updatedMasks.push(mask);
        } else if (mStart >= splitLocalTime) {
          updatedMasks.push(Object.assign(deepClone(mask), { clipId: rightClipId }));
        } else {
          // 분할 시점에 걸친 마스크는 경계 보간 키프레임 삽입 후 앞/뒤 분할
          const boundaryRect = evaluateMaskAt(mask, splitLocalTime);
          const sortedKfs = Array.isArray(mask.keyframes)
            ? mask.keyframes.slice().sort((a, b) => a.t - b.t)
            : [];

          const boundaryKf = boundaryRect
            ? {
                t: splitLocalTime,
                x: boundaryRect.x,
                y: boundaryRect.y,
                w: boundaryRect.w,
                h: boundaryRect.h,
              }
            : null;

          const leftKfs = sortedKfs.filter((kf) => kf.t < splitLocalTime - 1e-6).map(deepClone);
          const exactKf = sortedKfs.find((kf) => Math.abs(kf.t - splitLocalTime) <= 1e-6);
          if (exactKf) {
            leftKfs.push(deepClone(exactKf));
          } else if (boundaryKf) {
            leftKfs.push(deepClone(boundaryKf));
          }

          const rightKfs = [];
          if (exactKf) {
            rightKfs.push(deepClone(exactKf));
          } else if (boundaryKf) {
            rightKfs.push(deepClone(boundaryKf));
          }
          sortedKfs
            .filter((kf) => kf.t > splitLocalTime + 1e-6)
            .forEach((kf) => rightKfs.push(deepClone(kf)));

          const leftMask = Object.assign(deepClone(mask), {
            clipId: leftClip.id,
            localStart: mStart,
            localEnd: splitLocalTime,
            keyframes: leftKfs,
          });
          const rightMask = Object.assign(deepClone(mask), {
            id: generateId('msk'),
            clipId: rightClipId,
            localStart: splitLocalTime,
            localEnd: mEnd,
            keyframes: rightKfs,
          });

          updatedMasks.push(leftMask, rightMask);
        }
      }
      next.masks = updatedMasks;
    }

    return next;
  }

  /**
   * 클립 배속 변경 (0.5~2.0 클램핑, 1.0 이외 배속 변경 시 자동 음소거)
   * @param {object} project
   * @param {string} clipId
   * @param {number} speed
   * @returns {object}
   */
  function setClipSpeed(project, clipId, speed) {
    const next = deepClone(project);
    const clip = Array.isArray(next.clips) ? next.clips.find((c) => c.id === clipId) : null;
    if (!clip) return next;

    const clamped = clampSpeed(speed);
    const span = getClipSourceSpan(clip);
    clip.speed = clamped;
    if (clamped !== 1.0) {
      clip.muted = true;
    }
    if (!Number.isFinite(clip.trimStart) || !Number.isFinite(clip.trimEnd)) {
      clip.trimStart = 0;
      clip.trimEnd = roundTime(span);
    }
    if (span > 0) {
      clip.duration = roundTime(span);
    }
    return next;
  }

  /**
   * 브랜드 템플릿(및 연결 게시글 정보) 적용
   * @param {object} project
   * @param {string} templateKey
   * @param {object} [postInfo]
   * @returns {object}
   */
  function applyBrandTemplate(project, templateKey, postInfo) {
    const next = deepClone(project);
    const tpl = BRAND_TEMPLATES[templateKey] || BRAND_TEMPLATES.culture;
    const cfg = getDefaultConfig();

    if (!next.brand) next.brand = {};
    if (!next.brand.intro) next.brand.intro = {};
    if (!next.brand.outro) next.brand.outro = {};

    const prevTpl = BRAND_TEMPLATES[next.brand.templateKey];

    next.brand.templateKey = tpl.key;
    next.brand.intro.badge = tpl.badge;
    next.brand.intro.subtitle = tpl.subtitle;

    if (postInfo && typeof postInfo === 'object') {
      if (postInfo.title) {
        next.brand.intro.title = postInfo.title;
      }
      if (postInfo.id !== undefined && postInfo.id !== null) {
        next.linkedPost = {
          id: postInfo.id,
          title: postInfo.title || '',
          category: postInfo.category || '',
          thumbnailUrl: postInfo.thumbnailUrl || '',
          videoUrl: postInfo.videoUrl || '',
        };
      }
    }

    const curHeadline = typeof next.brand.outro.headline === 'string' ? next.brand.outro.headline.trim() : '';
    if (!curHeadline || (prevTpl && curHeadline === prevTpl.outroHeadline)) {
      next.brand.outro.headline = tpl.outroHeadline;
    }
    if (!next.brand.outro.phone) next.brand.outro.phone = cfg.COMPANY.PHONE;
    const curCta = typeof next.brand.outro.cta === 'string' ? next.brand.outro.cta.trim() : '';
    if (!curCta || (prevTpl && curCta === prevTpl.outroCta)) {
      next.brand.outro.cta = tpl.outroCta;
    }

    return next;
  }

  /**
   * 캔버스 화면 비율 및 출력 해상도 변경
   * @param {object} project
   * @param {'16:9'|'9:16'} aspect
   * @param {'1080p'|'720p'} [quality]
   * @returns {object}
   */
  function setAspect(project, aspect, quality) {
    const next = deepClone(project);
    const currentQuality = (next.settings && next.settings.quality) || '1080p';
    const res = resolveResolution(aspect, quality || currentQuality);
    next.settings = Object.assign({}, next.settings || {}, {
      aspect: res.aspect,
      quality: res.quality,
      width: res.width,
      height: res.height,
    });
    return next;
  }

  /**
   * 미디어(원본 영상/사진)가 캔버스에 그려질 소스 크롭 및 대상 사각형 계산
   * @param {number} srcW
   * @param {number} srcH
   * @param {number} canvasW
   * @param {number} canvasH
   * @param {'blur-bg'|'contain'|'cover'} fitMode
   */
  function computeMediaDrawRect(srcW, srcH, canvasW, canvasH, fitMode) {
    if (
      !Number.isFinite(srcW) ||
      !Number.isFinite(srcH) ||
      !Number.isFinite(canvasW) ||
      !Number.isFinite(canvasH) ||
      srcW <= 0 ||
      srcH <= 0 ||
      canvasW <= 0 ||
      canvasH <= 0
    ) {
      return {
        dx: 0,
        dy: 0,
        dw: Math.max(0, canvasW || 0),
        dh: Math.max(0, canvasH || 0),
        sx: 0,
        sy: 0,
        sw: Math.max(0, srcW || 0),
        sh: Math.max(0, srcH || 0),
      };
    }

    if (fitMode === 'cover') {
      const srcAspect = srcW / srcH;
      const canvasAspect = canvasW / canvasH;
      let sx = 0;
      let sy = 0;
      let sw = srcW;
      let sh = srcH;

      if (srcAspect > canvasAspect) {
        sw = srcH * canvasAspect;
        sx = (srcW - sw) / 2;
      } else if (srcAspect < canvasAspect) {
        sh = srcW / canvasAspect;
        sy = (srcH - sh) / 2;
      }

      return {
        dx: 0,
        dy: 0,
        dw: canvasW,
        dh: canvasH,
        sx,
        sy,
        sw,
        sh,
      };
    }

    // 'blur-bg' 및 'contain': 본체는 원본 비율을 유지해 캔버스 중앙에 배치
    const scale = Math.min(canvasW / srcW, canvasH / srcH);
    const dw = srcW * scale;
    const dh = srcH * scale;
    const dx = (canvasW - dw) / 2;
    const dy = (canvasH - dh) / 2;

    return {
      dx,
      dy,
      dw,
      dh,
      sx: 0,
      sy: 0,
      sw: srcW,
      sh: srcH,
    };
  }

  function resolveSourceDims(drawRect, srcW, srcH) {
    const sx = Number.isFinite(drawRect.sx) ? drawRect.sx : 0;
    const sy = Number.isFinite(drawRect.sy) ? drawRect.sy : 0;
    const sw = Number.isFinite(drawRect.sw) && drawRect.sw > 0 ? drawRect.sw : drawRect.dw || 1;
    const sh = Number.isFinite(drawRect.sh) && drawRect.sh > 0 ? drawRect.sh : drawRect.dh || 1;
    const effectiveSrcW = Number.isFinite(srcW) && srcW > 0 ? srcW : sw + sx * 2;
    const effectiveSrcH = Number.isFinite(srcH) && srcH > 0 ? srcH : sh + sy * 2;
    return { sx, sy, sw, sh, effectiveSrcW, effectiveSrcH };
  }

  /**
   * 원본 프레임 정규화 좌표(0~1)를 현재 drawRect의 캔버스 픽셀 좌표로 투영
   */
  function projectMaskToCanvas(normRect, drawRect, srcW, srcH) {
    const { sx, sy, sw, sh, effectiveSrcW, effectiveSrcH } = resolveSourceDims(drawRect, srcW, srcH);
    const scaleX = drawRect.dw / sw;
    const scaleY = drawRect.dh / sh;

    const px = normRect.x * effectiveSrcW;
    const py = normRect.y * effectiveSrcH;
    const pw = normRect.w * effectiveSrcW;
    const ph = normRect.h * effectiveSrcH;

    return {
      x: drawRect.dx + (px - sx) * scaleX,
      y: drawRect.dy + (py - sy) * scaleY,
      w: pw * scaleX,
      h: ph * scaleY,
    };
  }

  /**
   * 캔버스 픽셀 좌표를 원본 프레임 정규화 좌표(0~1)로 역투영
   */
  function unprojectCanvasToMask(canvasRect, drawRect, srcW, srcH) {
    const { sx, sy, sw, sh, effectiveSrcW, effectiveSrcH } = resolveSourceDims(drawRect, srcW, srcH);
    const dw = drawRect.dw || 1;
    const dh = drawRect.dh || 1;

    const px = sx + ((canvasRect.x - drawRect.dx) / dw) * sw;
    const py = sy + ((canvasRect.y - drawRect.dy) / dh) * sh;
    const pw = (canvasRect.w / dw) * sw;
    const ph = (canvasRect.h / dh) * sh;

    return {
      x: px / effectiveSrcW,
      y: py / effectiveSrcH,
      w: pw / effectiveSrcW,
      h: ph / effectiveSrcH,
    };
  }

  /**
   * 유튜브 URL에서 11자리 영상 ID 추출 (유튜브 도메인 검증 포함)
   * @param {string} url
   * @returns {string | null}
   */
  function extractYoutubeId(url) {
    if (typeof url !== 'string') return null;
    const trimmed = url.trim();
    if (!trimmed) return null;

    let parsed;
    try {
      parsed = new URL(trimmed);
    } catch (_) {
      return null;
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }

    const host = parsed.hostname.toLowerCase();
    const isYoutubeHost =
      host === 'youtu.be' ||
      host === 'youtube.com' ||
      host.endsWith('.youtube.com') ||
      host === 'youtube-nocookie.com' ||
      host.endsWith('.youtube-nocookie.com');

    if (!isYoutubeHost) return null;

    let candidate = null;
    if (host === 'youtu.be') {
      candidate = parsed.pathname.replace(/^\/+/, '').split('/')[0];
    } else if (parsed.pathname === '/watch' || parsed.pathname.startsWith('/watch/')) {
      candidate = parsed.searchParams.get('v');
    } else {
      const match = parsed.pathname.match(/^\/(?:shorts|embed|live|v)\/([A-Za-z0-9_-]{11})(?:[/?#]|$)/);
      if (match) candidate = match[1];
    }

    if (!candidate || !/^[A-Za-z0-9_-]{11}$/.test(candidate)) {
      return null;
    }
    return candidate;
  }

  /**
   * 게시글 video_url 갱신 (ORDER_ITEM 차단, ORDER_ALL| 접두사 보존)
   * @param {string | null | undefined} existingVideoUrl
   * @param {string} newYoutubeUrl
   * @returns {{ ok: boolean, value?: string, reason?: string }}
   */
  function mergePostVideoUrl(existingVideoUrl, newYoutubeUrl) {
    const existing = typeof existingVideoUrl === 'string' ? existingVideoUrl.trim() : '';
    if (existing === 'ORDER_ITEM') {
      return {
        ok: false,
        reason: '발주 전용 게시글은 영상 링크를 수정할 수 없습니다.',
      };
    }

    const ytId = extractYoutubeId(newYoutubeUrl);
    if (!ytId) {
      return {
        ok: false,
        reason: '유효한 유튜브 영상 주소를 입력해 주세요.',
      };
    }

    const normalizedUrl = `https://www.youtube.com/watch?v=${ytId}`;
    if (existing === 'ORDER_ALL' || existing.startsWith('ORDER_ALL|')) {
      return {
        ok: true,
        value: `ORDER_ALL|${normalizedUrl}`,
      };
    }

    return {
      ok: true,
      value: normalizedUrl,
    };
  }

  return {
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
  };
});

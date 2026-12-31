/**
 * 뉴키즈 홍보 동영상 편집기 — Canvas 2D 단일 컴포지터 렌더러
 * 미리보기 재생, MP4/WebM 내보내기, 대표 썸네일 합성이 모두 동일한 renderFrame / renderThumbnail 경로를 사용한다.
 * 순수 Vanilla JS (UMD-lite: 브라우저 window.NKVideoRender / Node CommonJS 공용)
 */
(function (root, factory) {
  'use strict';
  const api = factory(root);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.NKVideoRender = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  const State =
    (root && root.NKVideoState) ||
    (typeof require === 'function' ? require('./video-editor-state.js') : null);

  if (!State) {
    throw new Error('NKVideoState 모듈이 필요합니다. video-editor-state.js를 먼저 로드하세요.');
  }

  let SubtitlesModule = (root && root.NKVideoSubtitles) || null;
  if (!SubtitlesModule && typeof require === 'function') {
    try {
      SubtitlesModule = require('./video-editor-subtitles.js');
    } catch (_) {
      SubtitlesModule = null;
    }
  }

  const {
    computeTimeline,
    computeMediaDrawRect,
    evaluateMaskAt,
    projectMaskToCanvas,
    BRAND_TEMPLATES,
  } = State;

  function clamp(value, min, max) {
    if (!Number.isFinite(value)) return min;
    return Math.min(max, Math.max(min, value));
  }

  function getCompanyName() {
    const cfg = (root && root.CONFIG) || {};
    const company = cfg.COMPANY || {};
    return company.NAME || '(주)뉴키즈';
  }

  function getDefaultPhone() {
    const cfg = (root && root.CONFIG) || {};
    const company = cfg.COMPANY || {};
    return company.PHONE || '010-2333-2563 / 010-5522-8109';
  }

  /** 프레임 전환 효과 목록 14종 (none + 13종 전환, UI·렌더러 공용 계약) */
  const TRANSITION_LIST = Object.freeze([
    Object.freeze({ key: 'none', label: '없음', shortLabel: '' }),
    Object.freeze({ key: 'fade', label: '디졸브 페이드', shortLabel: '페이드' }),
    Object.freeze({ key: 'fade-black', label: '암전 페이드 (블랙)', shortLabel: '암전' }),
    Object.freeze({ key: 'fade-white', label: '화이트 플래시', shortLabel: '화이트' }),
    Object.freeze({ key: 'slide-left', label: '왼쪽 밀기 (Slide Left)', shortLabel: '좌슬라이드' }),
    Object.freeze({ key: 'slide-right', label: '오른쪽 밀기 (Slide Right)', shortLabel: '우슬라이드' }),
    Object.freeze({ key: 'slide-up', label: '위로 밀기 (Slide Up)', shortLabel: '위슬라이드' }),
    Object.freeze({ key: 'slide-down', label: '아래로 밀기 (Slide Down)', shortLabel: '아래슬라이드' }),
    Object.freeze({ key: 'wipe-left', label: '왼쪽 와이프 커튼', shortLabel: '좌와이프' }),
    Object.freeze({ key: 'wipe-right', label: '오른쪽 와이프 커튼', shortLabel: '우와이프' }),
    Object.freeze({ key: 'zoom-in', label: '줌 인 (확대 등장)', shortLabel: '줌인' }),
    Object.freeze({ key: 'zoom-out', label: '줌 아웃 (축소 안착)', shortLabel: '줌아웃' }),
    Object.freeze({ key: 'circle-open', label: '원형 열림 (아이리스)', shortLabel: '원형' }),
    Object.freeze({ key: 'blur-dissolve', label: '블러 디졸브', shortLabel: '블러' }),
  ]);

  const VALID_TRANSITION_TYPES = new Set(
    TRANSITION_LIST.filter((item) => item.key !== 'none').map((item) => item.key)
  );

  function easeInOutCubic(t) {
    const p = clamp(t, 0, 1);
    return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
  }

  /**
   * 세그먼트 전환 상태 계산 (비중첩 전환)
   * @param {object} segment
   * @param {number} timeSec
   * @returns {{ active: boolean, progress: number, type: string }}
   */
  function computeTransitionState(segment, timeSec) {
    if (!segment || !Number.isFinite(timeSec) || !Number.isFinite(segment.start)) {
      return { active: false, progress: 1, type: 'none' };
    }
    const tr = segment.transitionIn;
    if (!tr || !VALID_TRANSITION_TYPES.has(tr.type)) {
      return { active: false, progress: 1, type: 'none' };
    }
    const duration = Number(tr.duration);
    if (!Number.isFinite(duration) || duration <= 0) {
      return { active: false, progress: 1, type: 'none' };
    }
    const elapsed = timeSec - segment.start;
    if (elapsed >= 0 && elapsed < duration) {
      return {
        active: true,
        progress: clamp(elapsed / duration, 0, 1),
        type: tr.type,
      };
    }
    return { active: false, progress: 1, type: 'none' };
  }

  function measureTextWidth(ctx, str) {
    if (ctx && typeof ctx.measureText === 'function') {
      const m = ctx.measureText(str);
      if (m && Number.isFinite(m.width)) return m.width;
    }
    return String(str).length * 16;
  }

  /**
   * 명시적 개행(\n) 보존 + 공백/글자 단위 자동 줄바꿈
   * @param {CanvasRenderingContext2D} ctx
   * @param {string} text
   * @param {number} maxWidth
   * @returns {string[]}
   */
  function wrapTextLines(ctx, text, maxWidth) {
    if (text === null || text === undefined) return [];
    const raw = String(text);
    if (!raw) return [];

    const limit = Number.isFinite(maxWidth) && maxWidth > 0 ? maxWidth : Infinity;
    const paragraphs = raw.split(/\r?\n/);
    const lines = [];

    for (let p = 0; p < paragraphs.length; p += 1) {
      const para = paragraphs[p];
      if (!para) {
        lines.push('');
        continue;
      }

      const words = para.split(/(\s+)/);
      let currentLine = '';

      for (let w = 0; w < words.length; w += 1) {
        const token = words[w];
        if (!token) continue;

        // 줄 첫머리의 단독 공백은 버림
        if (!currentLine && /^\s+$/.test(token)) continue;

        const candidate = currentLine + token;
        if (measureTextWidth(ctx, candidate) <= limit) {
          currentLine = candidate;
          continue;
        }

        if (currentLine.trimEnd()) {
          lines.push(currentLine.trimEnd());
          currentLine = '';
        }

        if (/^\s+$/.test(token)) continue;

        if (measureTextWidth(ctx, token) <= limit) {
          currentLine = token;
        } else {
          // 공백 없는 긴 토큰(한글 연속 문장 등)은 글자 단위로 분할
          let chunk = '';
          for (let c = 0; c < token.length; c += 1) {
            const ch = token[c];
            if (chunk && measureTextWidth(ctx, chunk + ch) > limit) {
              lines.push(chunk);
              chunk = ch;
            } else {
              chunk += ch;
            }
          }
          currentLine = chunk;
        }
      }

      if (currentLine.trimEnd()) {
        lines.push(currentLine.trimEnd());
      }
    }

    return lines;
  }

  function resolveMediaDimensions(mediaEl, asset, fallbackW, fallbackH) {
    if (mediaEl) {
      const w =
        mediaEl.videoWidth ||
        mediaEl.naturalWidth ||
        mediaEl.displayWidth ||
        mediaEl.codedWidth ||
        mediaEl.width;
      const h =
        mediaEl.videoHeight ||
        mediaEl.naturalHeight ||
        mediaEl.displayHeight ||
        mediaEl.codedHeight ||
        mediaEl.height;
      if (Number.isFinite(w) && w > 0 && Number.isFinite(h) && h > 0) {
        return { srcW: w, srcH: h };
      }
    }
    if (asset && Number.isFinite(asset.width) && asset.width > 0 && Number.isFinite(asset.height) && asset.height > 0) {
      return { srcW: asset.width, srcH: asset.height };
    }
    return { srcW: fallbackW, srcH: fallbackH };
  }

  function makeOffscreenCanvas(sources, width, height) {
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    if (sources && typeof sources.createOffscreenCanvas === 'function') {
      return sources.createOffscreenCanvas(w, h);
    }
    if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      return c;
    }
    if (typeof OffscreenCanvas === 'function') {
      return new OffscreenCanvas(w, h);
    }
    return null;
  }

  function traceRoundedRect(ctx, x, y, w, h, radius) {
    const r = clamp(radius || 0, 0, Math.min(w, h) / 2);
    ctx.beginPath();
    if (r <= 0) {
      ctx.rect(x, y, w, h);
      return;
    }
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function traceMaskShape(ctx, shape, x, y, w, h) {
    ctx.beginPath();
    if (shape === 'ellipse') {
      ctx.ellipse(x + w / 2, y + h / 2, Math.max(1, w / 2), Math.max(1, h / 2), 0, 0, Math.PI * 2);
    } else {
      ctx.rect(x, y, w, h);
    }
  }

  function fitLogoRect(logoImg, maxW, maxH) {
    if (!logoImg) return { w: maxW, h: maxH };
    const lw = logoImg.naturalWidth || logoImg.width || maxW;
    const lh = logoImg.naturalHeight || logoImg.height || maxH;
    if (!lw || !lh) return { w: maxW, h: maxH };
    const scale = Math.min(maxW / lw, maxH / lh);
    return { w: lw * scale, h: lh * scale };
  }

  /**
   * 레이어 1: fitMode(blur-bg / cover / contain) 배경 그리기
   */
  function drawBackgroundLayer(ctx, mediaEl, srcW, srcH, canvasW, canvasH, fitMode, bgColor, skipBlurFilter) {
    if (fitMode === 'blur-bg' && mediaEl) {
      const bgRect = computeMediaDrawRect(srcW, srcH, canvasW, canvasH, 'cover');
      ctx.save();
      if (!skipBlurFilter) {
        ctx.filter = 'blur(24px) brightness(0.7)';
        ctx.drawImage(
          mediaEl,
          bgRect.sx,
          bgRect.sy,
          bgRect.sw,
          bgRect.sh,
          -24,
          -24,
          canvasW + 48,
          canvasH + 48
        );
      } else {
        ctx.filter = 'none';
        ctx.drawImage(mediaEl, bgRect.sx, bgRect.sy, bgRect.sw, bgRect.sh, 0, 0, canvasW, canvasH);
        ctx.fillStyle = 'rgba(15, 23, 42, 0.35)';
        ctx.fillRect(0, 0, canvasW, canvasH);
      }
      ctx.restore();
      return;
    }

    ctx.save();
    ctx.fillStyle = bgColor || '#172451';
    ctx.fillRect(0, 0, canvasW, canvasH);
    ctx.restore();
  }

  /**
   * 경량 3x3 언샤프 보정 (sharpness > 0 일 때만 실행, 0이면 호출되지 않음)
   */
  function applySharpnessPass(ctx, mediaEl, drawRect, filterStr, sharpness, sources) {
    const amount = clamp(Number(sharpness) || 0, 0, 100);
    if (amount <= 0 || !mediaEl || drawRect.dw < 4 || drawRect.dh < 4) return false;

    const maxWorkDim = 960;
    const scale = Math.min(1, maxWorkDim / Math.max(drawRect.dw, drawRect.dh));
    const ww = Math.max(4, Math.round(drawRect.dw * scale));
    const wh = Math.max(4, Math.round(drawRect.dh * scale));
    const off = makeOffscreenCanvas(sources, ww, wh);
    if (!off || typeof off.getContext !== 'function') return false;

    const offCtx = off.getContext('2d');
    if (!offCtx || typeof offCtx.getImageData !== 'function' || typeof offCtx.putImageData !== 'function') {
      return false;
    }

    try {
      offCtx.save();
      offCtx.filter = filterStr;
      offCtx.drawImage(mediaEl, drawRect.sx, drawRect.sy, drawRect.sw, drawRect.sh, 0, 0, ww, wh);
      offCtx.restore();

      const imgData = offCtx.getImageData(0, 0, ww, wh);
      const src = imgData.data;
      const out = new Uint8ClampedArray(src.length);
      out.set(src);

      const k = (amount / 100) * 0.55;
      const centerWeight = 1 + 4 * k;
      const rowStride = ww * 4;

      for (let y = 1; y < wh - 1; y += 1) {
        const rowOffset = y * rowStride;
        for (let x = 1; x < ww - 1; x += 1) {
          const i = rowOffset + x * 4;
          for (let c = 0; c < 3; c += 1) {
            const idx = i + c;
            const sharpened =
              src[idx] * centerWeight -
              (src[idx - 4] + src[idx + 4] + src[idx - rowStride] + src[idx + rowStride]) * k;
            out[idx] = sharpened < 0 ? 0 : sharpened > 255 ? 255 : sharpened;
          }
          out[i + 3] = src[i + 3];
        }
      }

      imgData.data.set(out);
      offCtx.putImageData(imgData, 0, 0);

      ctx.save();
      ctx.filter = 'none';
      ctx.drawImage(off, 0, 0, ww, wh, drawRect.dx, drawRect.dy, drawRect.dw, drawRect.dh);
      ctx.restore();
      return true;
    } catch (_) {
      return false;
    }
  }

  function getClipVisualParams(clip, segProgress) {
    const color = (clip && clip.color) || {};
    const brightness = Number.isFinite(color.brightness) ? color.brightness : 100;
    const contrast = Number.isFinite(color.contrast) ? color.contrast : 100;
    const sharpness = Number.isFinite(color.sharpness) ? color.sharpness : 0;
    const filterStr =
      brightness !== 100 || contrast !== 100
        ? `brightness(${brightness}%) contrast(${contrast}%)`
        : 'none';
    const kbScale =
      clip && clip.kind === 'image' && clip.kenBurns === true
        ? 1.0 + 0.06 * clamp(segProgress, 0, 1)
        : 1.0;
    return { filterStr, sharpness, kbScale };
  }

  function scaleDrawRectForKenBurns(drawRect, kbScale) {
    if (!drawRect || !Number.isFinite(kbScale) || kbScale === 1.0) {
      return drawRect;
    }
    const cx = drawRect.dx + drawRect.dw / 2;
    const cy = drawRect.dy + drawRect.dh / 2;
    const dw = drawRect.dw * kbScale;
    const dh = drawRect.dh * kbScale;
    return {
      dx: cx - dw / 2,
      dy: cy - dh / 2,
      dw,
      dh,
      sx: drawRect.sx,
      sy: drawRect.sy,
      sw: drawRect.sw,
      sh: drawRect.sh,
    };
  }

  /**
   * 레이어 2: 본체 미디어 + 색보정 + Ken Burns
   */
  function drawMainClipMedia(ctx, clip, mediaEl, drawRect, visualParams, sources) {
    if (!mediaEl) {
      ctx.save();
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(drawRect.dx, drawRect.dy, drawRect.dw, drawRect.dh);
      ctx.restore();
      return;
    }

    const { filterStr, sharpness, kbScale } = visualParams;

    ctx.save();
    if (kbScale !== 1.0) {
      ctx.beginPath();
      ctx.rect(drawRect.dx, drawRect.dy, drawRect.dw, drawRect.dh);
      ctx.clip();
      const cx = drawRect.dx + drawRect.dw / 2;
      const cy = drawRect.dy + drawRect.dh / 2;
      ctx.translate(cx, cy);
      ctx.scale(kbScale, kbScale);
      ctx.translate(-cx, -cy);
    }

    const sharpenedApplied =
      sharpness > 0 ? applySharpnessPass(ctx, mediaEl, drawRect, filterStr, sharpness, sources) : false;

    if (!sharpenedApplied) {
      ctx.filter = filterStr;
      ctx.drawImage(
        mediaEl,
        drawRect.sx,
        drawRect.sy,
        drawRect.sw,
        drawRect.sh,
        drawRect.dx,
        drawRect.dy,
        drawRect.dw,
        drawRect.dh
      );
    }
    ctx.restore();
  }

  /**
   * 레이어 3: 클립 고정 초상권 보호 오버레이 렌더링
   */
  function drawMaskOverlay(
    ctx,
    mask,
    canvasRect,
    normRect,
    mediaEl,
    clipDrawRect,
    maskDrawRect,
    srcW,
    srcH,
    filterStr,
    sources,
    options
  ) {
    const mode = mask.mode || 'mosaic';
    const shape = mask.shape || 'ellipse';
    const { x, y, w, h } = canvasRect;
    if (w <= 0 || h <= 0) return;

    if (mode === 'mosaic') {
      const strength = clamp(Number(mask.strength) || 16, 4, 64);
      const smallW = Math.max(2, Math.round(w / strength));
      const smallH = Math.max(2, Math.round(h / strength));
      const off = makeOffscreenCanvas(sources, smallW, smallH);

      ctx.save();
      if (clipDrawRect) {
        ctx.beginPath();
        ctx.rect(clipDrawRect.dx, clipDrawRect.dy, clipDrawRect.dw, clipDrawRect.dh);
        ctx.clip();
      }
      traceMaskShape(ctx, shape, x, y, w, h);
      ctx.clip();

      if (off && typeof off.getContext === 'function' && mediaEl) {
        const offCtx = off.getContext('2d');
        const rawLeft = normRect.x * srcW;
        const rawTop = normRect.y * srcH;
        const rawRight = (normRect.x + normRect.w) * srcW;
        const rawBottom = (normRect.y + normRect.h) * srcH;
        const msx = clamp(rawLeft, 0, Math.max(0, srcW - 1));
        const msy = clamp(rawTop, 0, Math.max(0, srcH - 1));
        const msw = Math.max(1, Math.min(srcW, rawRight) - msx);
        const msh = Math.max(1, Math.min(srcH, rawBottom) - msy);
        if (filterStr && filterStr !== 'none') {
          offCtx.filter = filterStr;
        }
        offCtx.drawImage(mediaEl, msx, msy, msw, msh, 0, 0, smallW, smallH);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(off, 0, 0, smallW, smallH, x, y, w, h);
      } else {
        ctx.fillStyle = 'rgba(23, 36, 81, 0.72)';
        ctx.fillRect(x, y, w, h);
      }
      ctx.restore();
    } else if (mode === 'blur') {
      const blurPx = clamp(Number(mask.strength) || 14, 2, 48);
      ctx.save();
      if (clipDrawRect) {
        ctx.beginPath();
        ctx.rect(clipDrawRect.dx, clipDrawRect.dy, clipDrawRect.dw, clipDrawRect.dh);
        ctx.clip();
      }
      traceMaskShape(ctx, shape, x, y, w, h);
      ctx.clip();
      if (mediaEl && !(options && options.skipBlurFilter)) {
        ctx.filter =
          filterStr && filterStr !== 'none'
            ? `${filterStr} blur(${blurPx}px)`
            : `blur(${blurPx}px)`;
        ctx.drawImage(
          mediaEl,
          maskDrawRect.sx,
          maskDrawRect.sy,
          maskDrawRect.sw,
          maskDrawRect.sh,
          maskDrawRect.dx,
          maskDrawRect.dy,
          maskDrawRect.dw,
          maskDrawRect.dh
        );
      } else {
        ctx.fillStyle = 'rgba(226, 232, 240, 0.78)';
        ctx.fillRect(x, y, w, h);
      }
      ctx.restore();
    } else if (mode === 'sticker') {
      const sticker = (mask.sticker && String(mask.sticker).trim()) || '😊';
      ctx.save();
      traceMaskShape(ctx, shape, x, y, w, h);
      ctx.fillStyle = 'rgba(251, 246, 238, 0.92)';
      ctx.fill();
      ctx.lineWidth = Math.max(2, Math.min(w, h) * 0.04);
      ctx.strokeStyle = '#b85a17';
      ctx.stroke();

      const emojiSize = Math.max(16, Math.round(Math.min(w, h) * 0.66));
      ctx.font = `${emojiSize}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#172451';
      ctx.fillText(sticker, x + w / 2, y + h / 2);
      ctx.restore();
    }

    if (options && options.showOverlayHandles) {
      const selIds = options.selectedMaskIds;
      const inMulti =
        selIds instanceof Set
          ? selIds.has(mask.id)
          : Array.isArray(selIds)
            ? selIds.includes(mask.id)
            : false;
      const isSelected = options.selectedMaskId === mask.id || inMulti;
      ctx.save();
      ctx.strokeStyle = isSelected ? '#b85a17' : 'rgba(255, 255, 255, 0.85)';
      ctx.lineWidth = isSelected ? 3 : 1.5;
      if (typeof ctx.setLineDash === 'function') {
        ctx.setLineDash(isSelected ? [] : [6, 4]);
      }
      ctx.strokeRect(x, y, w, h);

      if (isSelected) {
        const dotSize = 10;
        const corners = [
          [x, y],
          [x + w, y],
          [x, y + h],
          [x + w, y + h],
        ];
        ctx.fillStyle = '#b85a17';
        for (let i = 0; i < corners.length; i += 1) {
          ctx.fillRect(
            corners[i][0] - dotSize / 2,
            corners[i][1] - dotSize / 2,
            dotSize,
            dotSize
          );
        }
      }
      ctx.restore();
    }
  }

  /**
   * 레이어 4a: 브랜드 인트로 카드
   */
  function drawIntroCard(ctx, project, tpl, canvasW, canvasH, localElapsed, logoImg, skipInternalFade) {
    const brand = project.brand || {};
    const intro = brand.intro || {};
    const unit = Math.min(canvasW, canvasH) / 1080;
    const animP = clamp(localElapsed / 0.5, 0, 1);
    const slideOffset = skipInternalFade ? 0 : (1 - animP) * 16 * unit;

    ctx.save();
    ctx.fillStyle = tpl.bgColor;
    ctx.fillRect(0, 0, canvasW, canvasH);

    // 상·하단 브랜드 라인 및 배경 장식
    ctx.fillStyle = tpl.primaryColor;
    ctx.fillRect(0, 0, canvasW, Math.round(14 * unit));
    ctx.fillStyle = tpl.accentColor;
    ctx.fillRect(0, canvasH - Math.round(10 * unit), canvasW, Math.round(10 * unit));

    ctx.globalAlpha = 0.08;
    ctx.fillStyle = tpl.accentColor;
    ctx.beginPath();
    ctx.arc(canvasW * 0.12, canvasH * 0.2, 160 * unit, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(canvasW * 0.88, canvasH * 0.82, 200 * unit, 0, Math.PI * 2);
    ctx.fill();
    // t = 0 정지·초기 화면에서도 또렷하게 보이도록 높은 최소 불투명도 유지
    ctx.globalAlpha = skipInternalFade ? 1 : 0.85 + 0.15 * animP;

    const badgeText = intro.badge || tpl.badge || '';
    const titleText = intro.title || project.name || '뉴키즈 홍보 영상';
    const subText = intro.subtitle || tpl.subtitle || '';

    const titleSize = Math.round(72 * unit);
    const subSize = Math.round(32 * unit);
    const badgeSize = Math.round(28 * unit);

    ctx.font = `700 ${titleSize}px ${tpl.titleFont}`;
    const titleLines = wrapTextLines(ctx, titleText, canvasW * 0.8);
    ctx.font = `500 ${subSize}px ${tpl.bodyFont}`;
    const subLines = wrapTextLines(ctx, subText, canvasW * 0.76);

    const logoDim = logoImg ? fitLogoRect(logoImg, 240 * unit, 92 * unit) : { w: 0, h: 0 };
    const badgeH = badgeText ? Math.round(52 * unit) : 0;
    const titleH = titleLines.length * Math.round(titleSize * 1.28);
    const subH = subLines.length * Math.round(subSize * 1.4);
    const gap = Math.round(26 * unit);

    let totalH = titleH;
    if (logoImg) totalH += logoDim.h + gap;
    if (badgeText) totalH += badgeH + gap;
    if (subLines.length > 0) totalH += subH + gap;

    let cursorY = (canvasH - totalH) / 2 + slideOffset;
    const centerX = canvasW / 2;

    if (logoImg) {
      ctx.drawImage(logoImg, centerX - logoDim.w / 2, cursorY, logoDim.w, logoDim.h);
      cursorY += logoDim.h + gap;
    }

    if (badgeText) {
      ctx.font = `700 ${badgeSize}px ${tpl.bodyFont}`;
      const bw = measureTextWidth(ctx, badgeText) + 56 * unit;
      traceRoundedRect(ctx, centerX - bw / 2, cursorY, bw, badgeH, badgeH / 2);
      ctx.fillStyle = tpl.accentColor;
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(badgeText, centerX, cursorY + badgeH / 2);
      cursorY += badgeH + gap;
    }

    ctx.font = `700 ${titleSize}px ${tpl.titleFont}`;
    ctx.fillStyle = tpl.primaryColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const titleStep = Math.round(titleSize * 1.28);
    for (let i = 0; i < titleLines.length; i += 1) {
      ctx.fillText(titleLines[i], centerX, cursorY + i * titleStep);
    }
    cursorY += titleH + (subLines.length > 0 ? gap : 0);

    if (subLines.length > 0) {
      ctx.font = `500 ${subSize}px ${tpl.bodyFont}`;
      ctx.fillStyle = tpl.textColor;
      const subStep = Math.round(subSize * 1.4);
      for (let i = 0; i < subLines.length; i += 1) {
        ctx.fillText(subLines[i], centerX, cursorY + i * subStep);
      }
    }

    ctx.restore();
  }

  /**
   * 레이어 4b: 브랜드 아웃트로 카드
   */
  function drawOutroCard(ctx, project, tpl, canvasW, canvasH, localElapsed, logoImg, skipInternalFade) {
    const brand = project.brand || {};
    const outro = brand.outro || {};
    const unit = Math.min(canvasW, canvasH) / 1080;
    const animP = clamp(localElapsed / 0.45, 0, 1);

    ctx.save();
    ctx.fillStyle = tpl.primaryColor;
    ctx.fillRect(0, 0, canvasW, canvasH);

    const cardW = canvasW * 0.84;
    const cardH = canvasH * 0.76;
    const cardX = (canvasW - cardW) / 2;
    const cardY = (canvasH - cardH) / 2;

    // 외부 전환이 활성화된 경우 이중 페이드 방지, 첫 프레임에서도 또렷한 가시성 유지
    ctx.globalAlpha = skipInternalFade ? 1 : 0.85 + 0.15 * animP;
    traceRoundedRect(ctx, cardX, cardY, cardW, cardH, 32 * unit);
    ctx.fillStyle = tpl.bgColor;
    ctx.fill();

    const headline = outro.headline || tpl.outroHeadline || '행사 · 교재 상담 문의';
    const phone = outro.phone || getDefaultPhone();
    const cta = outro.cta || tpl.outroCta || '뉴키즈 홈페이지에서 간편 견적 요청';
    const companyName = getCompanyName();

    const centerX = canvasW / 2;
    const headSize = Math.round(52 * unit);
    const phoneSize = Math.round(44 * unit);
    const ctaSize = Math.round(30 * unit);
    const compSize = Math.round(26 * unit);

    ctx.font = `700 ${headSize}px ${tpl.titleFont}`;
    const headLines = wrapTextLines(ctx, headline, cardW * 0.85);
    ctx.font = `500 ${ctaSize}px ${tpl.bodyFont}`;
    const ctaLines = wrapTextLines(ctx, cta, cardW * 0.85);

    const logoDim = logoImg ? fitLogoRect(logoImg, 220 * unit, 84 * unit) : { w: 0, h: 0 };
    const gap = Math.round(24 * unit);
    const phonePillH = Math.round(80 * unit);
    const headH = headLines.length * Math.round(headSize * 1.3);
    const ctaH = ctaLines.length * Math.round(ctaSize * 1.35);

    let totalH = compSize + gap + headH + gap + phonePillH + gap + ctaH;
    if (logoImg) totalH += logoDim.h + gap;

    let cursorY = (canvasH - totalH) / 2;

    if (logoImg) {
      ctx.drawImage(logoImg, centerX - logoDim.w / 2, cursorY, logoDim.w, logoDim.h);
      cursorY += logoDim.h + gap;
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = `700 ${compSize}px ${tpl.bodyFont}`;
    ctx.fillStyle = tpl.accentColor;
    ctx.fillText(companyName, centerX, cursorY);
    cursorY += compSize + gap;

    ctx.font = `700 ${headSize}px ${tpl.titleFont}`;
    ctx.fillStyle = tpl.primaryColor;
    for (let i = 0; i < headLines.length; i += 1) {
      ctx.fillText(headLines[i], centerX, cursorY + i * Math.round(headSize * 1.3));
    }
    cursorY += headH + gap;

    ctx.font = `700 ${phoneSize}px ${tpl.bodyFont}`;
    const phoneW = Math.min(cardW * 0.9, measureTextWidth(ctx, phone) + 84 * unit);
    traceRoundedRect(ctx, centerX - phoneW / 2, cursorY, phoneW, phonePillH, phonePillH / 2);
    ctx.fillStyle = tpl.accentColor;
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'middle';
    ctx.fillText(phone, centerX, cursorY + phonePillH / 2);
    cursorY += phonePillH + gap;

    ctx.textBaseline = 'top';
    ctx.font = `600 ${ctaSize}px ${tpl.bodyFont}`;
    ctx.fillStyle = tpl.textColor;
    for (let i = 0; i < ctaLines.length; i += 1) {
      ctx.fillText(ctaLines[i], centerX, cursorY + i * Math.round(ctaSize * 1.35));
    }

    ctx.restore();
  }

  /**
   * 레이어 4c: 상시 로고 워터마크 (4개 모서리 + 안전 영역 4%)
   */
  function drawWatermark(ctx, brand, canvasW, canvasH, logoImg) {
    if (!brand || brand.showWatermark === false) return;
    const opacity = clamp(
      Number.isFinite(brand.watermarkOpacity) ? brand.watermarkOpacity : 0.85,
      0,
      1
    );
    if (opacity <= 0) return;

    const unit = Math.min(canvasW, canvasH) / 1080;
    const marginX = Math.round(canvasW * 0.04);
    const marginY = Math.round(canvasH * 0.04);
    const pos = brand.watermarkPosition || 'top-right';

    const dim = logoImg
      ? fitLogoRect(logoImg, 180 * unit, 58 * unit)
      : { w: Math.round(140 * unit), h: Math.round(44 * unit) };

    const isLeft = pos === 'top-left' || pos === 'bottom-left';
    const isBottom = pos === 'bottom-left' || pos === 'bottom-right';
    const wx = isLeft ? marginX : canvasW - marginX - dim.w;
    const wy = isBottom ? canvasH - marginY - dim.h : marginY;

    ctx.save();
    ctx.globalAlpha = opacity;
    if (logoImg) {
      ctx.drawImage(logoImg, wx, wy, dim.w, dim.h);
    } else {
      traceRoundedRect(ctx, wx, wy, dim.w, dim.h, 12 * unit);
      ctx.fillStyle = 'rgba(23, 36, 81, 0.72)';
      ctx.fill();
      ctx.font = `700 ${Math.round(22 * unit)}px 'Pretendard', sans-serif`;
      ctx.fillStyle = '#fbf6ee';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(getCompanyName(), wx + dim.w / 2, wy + dim.h / 2);
    }
    ctx.restore();
  }

  /**
   * 자막 인라인 강조(`**강조**`) 폴백 파서 (NKVideoSubtitles 미로드 환경에서도 단독 동작 보장)
   */
  function parseSubtitleTokensFallback(text) {
    const str = text === null || text === undefined ? '' : String(text);
    if (!str) return [];
    const tokens = [];
    const pushToken = (segmentText, highlight) => {
      if (!segmentText) return;
      if (tokens.length > 0 && tokens[tokens.length - 1].highlight === highlight) {
        tokens[tokens.length - 1].text += segmentText;
      } else {
        tokens.push({ text: segmentText, highlight });
      }
    };
    let i = 0;
    while (i < str.length) {
      const openIdx = str.indexOf('**', i);
      if (openIdx === -1) {
        pushToken(str.slice(i), false);
        break;
      }
      if (openIdx > i) pushToken(str.slice(i, openIdx), false);
      const closeIdx = str.indexOf('**', openIdx + 2);
      if (closeIdx === -1) {
        pushToken(str.slice(openIdx), false);
        break;
      }
      if (closeIdx === openIdx + 2) {
        pushToken('****', false);
        i = closeIdx + 2;
        continue;
      }
      pushToken(str.slice(openIdx + 2, closeIdx), true);
      i = closeIdx + 2;
    }
    return tokens;
  }

  function parseSubtitleTokens(text) {
    const mod = (root && root.NKVideoSubtitles) || SubtitlesModule;
    if (mod && typeof mod.parseStyledTokens === 'function') {
      return mod.parseStyledTokens(text);
    }
    return parseSubtitleTokensFallback(text);
  }

  /**
   * HEX / RGB / RGBA 색상에 지정 투명도(0..1)를 적용한 CSS 색상 문자열 반환
   * @param {string} color
   * @param {number|undefined} opacity
   * @returns {{ fillStyle: string, extraAlpha: number }}
   */
  function resolveBgColorWithOpacity(color, opacity) {
    if (!color || color === 'transparent') {
      return { fillStyle: 'transparent', extraAlpha: 0 };
    }
    const raw = String(color).trim();
    if (opacity === undefined || opacity === null || !Number.isFinite(Number(opacity))) {
      return { fillStyle: raw, extraAlpha: 1 };
    }
    const a = clamp(Number(opacity), 0, 1);
    if (a <= 0) {
      return { fillStyle: 'transparent', extraAlpha: 0 };
    }

    // #RGB / #RRGGBB / #RRGGBBAA -> rgba(...)
    const hexShort = raw.match(/^#([0-9a-f]{3})$/i);
    if (hexShort) {
      const h = hexShort[1];
      const r = parseInt(h[0] + h[0], 16);
      const g = parseInt(h[1] + h[1], 16);
      const b = parseInt(h[2] + h[2], 16);
      return { fillStyle: `rgba(${r}, ${g}, ${b}, ${a})`, extraAlpha: 1 };
    }
    const hexFull = raw.match(/^#([0-9a-f]{6})([0-9a-f]{2})?$/i);
    if (hexFull) {
      const h = hexFull[1];
      const r = parseInt(h.slice(0, 2), 16);
      const g = parseInt(h.slice(2, 4), 16);
      const b = parseInt(h.slice(4, 6), 16);
      return { fillStyle: `rgba(${r}, ${g}, ${b}, ${a})`, extraAlpha: 1 };
    }

    // rgb(...) / rgba(...)
    const rgbMatch = raw.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*[\d.]+)?\s*\)$/i);
    if (rgbMatch) {
      return {
        fillStyle: `rgba(${rgbMatch[1]}, ${rgbMatch[2]}, ${rgbMatch[3]}, ${a})`,
        extraAlpha: 1,
      };
    }

    return { fillStyle: raw, extraAlpha: a };
  }

  function measureTextWithSpacing(ctx, str, letterSpacingPx) {
    if (!str) return 0;
    if (!letterSpacingPx) return measureTextWidth(ctx, str);
    const chars = Array.from(str);
    if (chars.length === 0) return 0;
    let total = 0;
    for (let i = 0; i < chars.length; i += 1) {
      total += measureTextWidth(ctx, chars[i]);
    }
    return total + letterSpacingPx * Math.max(0, chars.length - 1);
  }

  function measureStyledLineWidth(ctx, lineSegs, letterSpacingPx) {
    if (!Array.isArray(lineSegs) || lineSegs.length === 0) return 0;
    let total = 0;
    let totalChars = 0;
    for (let i = 0; i < lineSegs.length; i += 1) {
      const text = lineSegs[i].text || '';
      if (!text) continue;
      if (!letterSpacingPx) {
        total += measureTextWidth(ctx, text);
      } else {
        const chars = Array.from(text);
        for (let c = 0; c < chars.length; c += 1) {
          total += measureTextWidth(ctx, chars[c]);
        }
        totalChars += chars.length;
      }
    }
    if (letterSpacingPx && totalChars > 1) {
      total += letterSpacingPx * (totalChars - 1);
    }
    return total;
  }

  function pushStyledSegment(lineSegs, text, highlight) {
    if (!text) return;
    if (lineSegs.length > 0 && lineSegs[lineSegs.length - 1].highlight === highlight) {
      lineSegs[lineSegs.length - 1].text += text;
    } else {
      lineSegs.push({ text, highlight });
    }
  }

  function trimTrailingLineSpaces(lineSegs) {
    const out = lineSegs.map((seg) => ({ text: seg.text, highlight: seg.highlight }));
    while (out.length > 0) {
      const last = out[out.length - 1];
      const trimmed = last.text.replace(/\s+$/, '');
      if (!trimmed) {
        out.pop();
      } else {
        last.text = trimmed;
        break;
      }
    }
    return out;
  }

  /**
   * 인라인 강조 토큰을 보존하면서 개행(\n) 및 maxWidth·자간(letterSpacing) 기준으로 줄바꿈
   * @param {CanvasRenderingContext2D} ctx
   * @param {Array<{ text: string, highlight: boolean }>} tokens
   * @param {number} maxWidth
   * @param {number} letterSpacingPx
   * @returns {Array<Array<{ text: string, highlight: boolean }>>}
   */
  function wrapStyledTokens(ctx, tokens, maxWidth, letterSpacingPx) {
    if (!Array.isArray(tokens) || tokens.length === 0) return [];
    const limit = Number.isFinite(maxWidth) && maxWidth > 0 ? maxWidth : Infinity;

    // 1) 명시적 개행(\n) 기준 단락 분리
    const paragraphs = [[]];
    for (let i = 0; i < tokens.length; i += 1) {
      const tok = tokens[i];
      if (!tok || !tok.text) continue;
      const parts = String(tok.text).split(/\r?\n/);
      for (let p = 0; p < parts.length; p += 1) {
        if (p > 0) paragraphs.push([]);
        if (parts[p]) {
          pushStyledSegment(paragraphs[paragraphs.length - 1], parts[p], Boolean(tok.highlight));
        }
      }
    }

    // 2) 단락별 공백/글자 단위 줄바꿈 (하이라이트 플래그 유지)
    const lines = [];
    for (let p = 0; p < paragraphs.length; p += 1) {
      const paraSegs = paragraphs[p];
      if (paraSegs.length === 0) {
        lines.push([]);
        continue;
      }

      const pieces = [];
      for (let s = 0; s < paraSegs.length; s += 1) {
        const seg = paraSegs[s];
        const parts = seg.text.split(/(\s+)/);
        for (let k = 0; k < parts.length; k += 1) {
          if (parts[k]) {
            pieces.push({ text: parts[k], highlight: seg.highlight });
          }
        }
      }

      let currentLine = [];
      for (let k = 0; k < pieces.length; k += 1) {
        const piece = pieces[k];
        const isSpace = /^\s+$/.test(piece.text);

        if (currentLine.length === 0 && isSpace) continue;

        const candidate = currentLine.map((s) => ({ text: s.text, highlight: s.highlight }));
        pushStyledSegment(candidate, piece.text, piece.highlight);

        if (measureStyledLineWidth(ctx, candidate, letterSpacingPx) <= limit) {
          currentLine = candidate;
          continue;
        }

        const flushed = trimTrailingLineSpaces(currentLine);
        if (flushed.length > 0) {
          lines.push(flushed);
          currentLine = [];
        }

        if (isSpace) continue;

        const singleCand = [{ text: piece.text, highlight: piece.highlight }];
        if (measureStyledLineWidth(ctx, singleCand, letterSpacingPx) <= limit) {
          currentLine = singleCand;
        } else {
          // 공백 없는 긴 토큰(한글 연속 문장 등)은 글자 단위로 분할
          const chars = Array.from(piece.text);
          let chunk = '';
          for (let c = 0; c < chars.length; c += 1) {
            const ch = chars[c];
            const nextChunk = chunk + ch;
            if (chunk && measureTextWithSpacing(ctx, nextChunk, letterSpacingPx) > limit) {
              lines.push([{ text: chunk, highlight: piece.highlight }]);
              chunk = ch;
            } else {
              chunk = nextChunk;
            }
          }
          if (chunk) {
            currentLine = [{ text: chunk, highlight: piece.highlight }];
          }
        }
      }

      const finalFlushed = trimTrailingLineSpaces(currentLine);
      if (finalFlushed.length > 0) {
        lines.push(finalFlushed);
      }
    }

    return lines;
  }

  /**
   * 타자기(typewriter) 효과용으로 줄별 세그먼트를 앞에서 maxChars 글자까지만 잘라 반환
   */
  function sliceStyledLinesByCharLimit(wrappedLines, maxChars) {
    let remaining = Math.max(0, maxChars);
    const out = [];
    for (let l = 0; l < wrappedLines.length; l += 1) {
      const lineSegs = wrappedLines[l];
      if (remaining <= 0) {
        out.push([]);
        continue;
      }
      const slicedLine = [];
      for (let s = 0; s < lineSegs.length; s += 1) {
        if (remaining <= 0) break;
        const seg = lineSegs[s];
        const chars = Array.from(seg.text || '');
        if (chars.length <= remaining) {
          slicedLine.push({ text: seg.text, highlight: seg.highlight });
          remaining -= chars.length;
        } else {
          slicedLine.push({ text: chars.slice(0, remaining).join(''), highlight: seg.highlight });
          remaining = 0;
        }
      }
      out.push(slicedLine);
    }
    return out;
  }

  function easeOutCubic(t) {
    const p = clamp(t, 0, 1);
    return 1 - Math.pow(1 - p, 3);
  }

  function easeOutBack(t) {
    const p = clamp(t, 0, 1);
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2);
  }

  /**
   * 레이어 5: 자막 렌더링 + 핸들 반환
   * 기존 레거시 자막 객체({ id, text, start, end, x, y, fontFamily, fontSize, color, bgColor, strokeColor, animation })와
   * 신규 스타일/인라인 강조(`**강조**`)/애니메이션 필드를 100% 하위 호환으로 렌더링한다.
   */
  function drawSubtitles(ctx, project, tpl, timeSec, canvasW, canvasH, options) {
    const subtitles = Array.isArray(project.subtitles) ? project.subtitles : [];
    const handles = [];
    const unit = Math.min(canvasW, canvasH) / 1080;

    for (let i = 0; i < subtitles.length; i += 1) {
      const sub = subtitles[i];
      if (!sub || !Number.isFinite(sub.start) || !Number.isFinite(sub.end)) continue;
      if (timeSec < sub.start || timeSec > sub.end) continue;
      const text = typeof sub.text === 'string' ? sub.text.trim() : '';
      if (!text) continue;

      const baseFontSize = Number.isFinite(sub.fontSize) && sub.fontSize > 0 ? sub.fontSize : 52;
      const fontSize = Math.max(16, Math.round(baseFontSize * unit));
      const fontFamily = sub.fontFamily || tpl.bodyFont || "'Pretendard', sans-serif";
      const fontWeight =
        sub.fontWeight !== undefined && sub.fontWeight !== null && String(sub.fontWeight).trim()
          ? String(sub.fontWeight).trim()
          : '700';
      const italicPrefix = sub.italic ? 'italic ' : '';
      const fontStr = `${italicPrefix}${fontWeight} ${fontSize}px ${fontFamily}`;

      const align =
        sub.align === 'left' || sub.align === 'right' || sub.align === 'center' ? sub.align : 'center';
      const lineHeightMult = Number.isFinite(Number(sub.lineHeight))
        ? clamp(Number(sub.lineHeight), 0.9, 2.5)
        : 1.32;
      const letterSpacingPx = Number.isFinite(Number(sub.letterSpacing))
        ? Number(sub.letterSpacing) * unit
        : 0;

      ctx.save();
      ctx.font = fontStr;
      const maxWidth = canvasW * 0.86;
      const tokens = parseSubtitleTokens(text);
      const wrappedLines = wrapStyledTokens(ctx, tokens, maxWidth, letterSpacingPx);
      if (wrappedLines.length === 0) {
        ctx.restore();
        continue;
      }

      const lineHeight = Math.round(fontSize * lineHeightMult);
      const fullLineWidths = [];
      let maxLineW = 0;
      let totalChars = 0;
      for (let l = 0; l < wrappedLines.length; l += 1) {
        const lw = measureStyledLineWidth(ctx, wrappedLines[l], letterSpacingPx);
        fullLineWidths.push(lw);
        maxLineW = Math.max(maxLineW, lw);
        for (let s = 0; s < wrappedLines[l].length; s += 1) {
          totalChars += Array.from(wrappedLines[l][s].text || '').length;
        }
      }

      const padXMult = Number.isFinite(Number(sub.paddingX)) ? clamp(Number(sub.paddingX), 0, 3) : 0.52;
      const padYMult = Number.isFinite(Number(sub.paddingY)) ? clamp(Number(sub.paddingY), 0, 3) : 0.28;
      const padX = Math.round(fontSize * padXMult);
      const padY = Math.round(fontSize * padYMult);
      const boxW = Math.min(canvasW * 0.92, maxLineW + padX * 2);
      const boxH = wrappedLines.length * lineHeight + padY * 2;

      const normX = Number.isFinite(sub.x) ? clamp(sub.x, 0.05, 0.95) : 0.5;
      const normY = Number.isFinite(sub.y) ? clamp(sub.y, 0.05, 0.95) : 0.86;
      const cx = clamp(normX * canvasW, boxW / 2 + 12 * unit, canvasW - boxW / 2 - 12 * unit);
      const cy = clamp(normY * canvasH, boxH / 2 + 12 * unit, canvasH - boxH / 2 - 12 * unit);

      const boxX = cx - boxW / 2;
      const boxY = cy - boxH / 2;

      // 등장 및 퇴장 애니메이션 계산
      // 편집기 프리뷰 정지 시작 프레임(showOverlayHandles=true, elapsed < 0.001)에서는
      // 추가·선택·프리셋 변경 직후에도 자막 텍스트가 투명해지지 않도록 즉시 또렷하게 표시한다.
      const duration = Math.max(0.05, sub.end - sub.start);
      const elapsed = Math.max(0, timeSec - sub.start);
      const remaining = Math.max(0, sub.end - timeSec);
      const isPreviewStaticStart = Boolean(options && options.showOverlayHandles) && elapsed < 0.001;
      const animType = sub.animation || 'none';
      const outAnimType = sub.outAnimation || 'none';
      const animDur = Math.min(0.25, Math.max(0.05, duration * 0.3));
      const p = clamp(elapsed / animDur, 0, 1);

      let alpha = 1;
      let offsetX = 0;
      let offsetY = 0;
      let scale = 1;
      let linesToDraw = wrappedLines;
      let isTypewriterPartial = false;

      if (!isPreviewStaticStart) {
        if (animType === 'fade') {
          alpha = p;
        } else if (animType === 'fade-up') {
          alpha = p;
          offsetY = (1 - p) * fontSize * 0.45;
        } else if (animType === 'pop') {
          alpha = p;
          scale = p < 1 ? 0.78 + 0.28 * p : 1;
        } else if (animType === 'slide-left') {
          alpha = p;
          offsetX = (1 - easeOutCubic(p)) * Math.min(canvasW * 0.14, 160 * unit);
        } else if (animType === 'slide-right') {
          alpha = p;
          offsetX = -(1 - easeOutCubic(p)) * Math.min(canvasW * 0.14, 160 * unit);
        } else if (animType === 'bounce') {
          alpha = clamp(p * 1.6, 0, 1);
          scale = p < 1 ? 0.55 + 0.45 * easeOutBack(p) : 1;
        } else if (animType === 'typewriter' && totalChars > 0) {
          const typeDur = Math.max(0.1, duration * 0.6);
          const typeP = clamp(elapsed / typeDur, 0, 1);
          const visibleCount = Math.min(totalChars, Math.max(1, Math.ceil(typeP * totalChars)));
          if (visibleCount < totalChars) {
            linesToDraw = sliceStyledLinesByCharLimit(wrappedLines, visibleCount);
            isTypewriterPartial = true;
          }
        }
      }

      if (outAnimType === 'fade') {
        const outDur = Math.min(0.25, Math.max(0.05, duration * 0.3));
        if (remaining < outDur) {
          alpha *= clamp(remaining / outDur, 0, 1);
        }
      }

      ctx.globalAlpha = clamp(alpha, 0, 1);
      if (offsetX !== 0 || offsetY !== 0 || scale !== 1) {
        ctx.translate(cx + offsetX, cy + offsetY);
        if (scale !== 1) ctx.scale(scale, scale);
        ctx.translate(-cx, -cy);
      }

      // 배경 박스
      const rawBgColor = sub.bgColor !== undefined ? sub.bgColor : tpl.subtitleBgColor;
      const bgResolved = resolveBgColorWithOpacity(rawBgColor, sub.bgOpacity);
      if (bgResolved.fillStyle && bgResolved.fillStyle !== 'transparent' && bgResolved.extraAlpha > 0) {
        const radiusPx =
          (Number.isFinite(Number(sub.borderRadius)) ? Math.max(0, Number(sub.borderRadius)) : 16) * unit;
        if (bgResolved.extraAlpha < 1) {
          ctx.save();
          ctx.globalAlpha = clamp(ctx.globalAlpha * bgResolved.extraAlpha, 0, 1);
          traceRoundedRect(ctx, boxX, boxY, boxW, boxH, radiusPx);
          ctx.fillStyle = bgResolved.fillStyle;
          ctx.fill();
          ctx.restore();
        } else {
          traceRoundedRect(ctx, boxX, boxY, boxW, boxH, radiusPx);
          ctx.fillStyle = bgResolved.fillStyle;
          ctx.fill();
        }
      }

      // 텍스트 그림자 설정
      const shadowEnabled = sub.shadowEnabled !== false;
      if (shadowEnabled) {
        ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
        ctx.shadowBlur = 8 * unit;
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = 2 * unit;
      } else {
        ctx.shadowColor = 'transparent';
        ctx.shadowBlur = 0;
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = 0;
      }

      const strokeColor = sub.strokeColor !== undefined ? sub.strokeColor : tpl.subtitleStrokeColor;
      const strokeEnabled =
        sub.strokeEnabled !== undefined ? Boolean(sub.strokeEnabled) : Boolean(strokeColor);
      const computedStrokeWidth = Number.isFinite(Number(sub.strokeWidth))
        ? Number(sub.strokeWidth) > 0
          ? Math.max(1, Math.round(Number(sub.strokeWidth) * unit))
          : 0
        : Math.max(2, Math.round(fontSize * 0.1));
      const shouldStroke = strokeEnabled && Boolean(strokeColor) && computedStrokeWidth > 0;

      const textColor = sub.color || '#ffffff';
      const highlightColor = sub.highlightColor || '#fde047';
      const firstLineCenterY = boxY + padY + lineHeight / 2;
      const innerLeft = boxX + padX;
      const innerRight = boxX + boxW - padX;

      ctx.textBaseline = 'middle';
      if (shouldStroke) {
        ctx.lineWidth = computedStrokeWidth;
        ctx.strokeStyle = strokeColor;
        ctx.lineJoin = 'round';
        ctx.miterLimit = 2;
      }

      for (let l = 0; l < linesToDraw.length; l += 1) {
        const lineSegs = linesToDraw[l];
        if (!lineSegs || lineSegs.length === 0) continue;
        const ly = firstLineCenterY + l * lineHeight;

        // 단일 세그먼트 + 기본 자간 + 비부분 타자기인 경우 빠른 단일 호출 경로 (커닝 및 레거시 호환성 유지)
        if (lineSegs.length === 1 && letterSpacingPx === 0 && !isTypewriterPartial) {
          const seg = lineSegs[0];
          const segColor = seg.highlight ? highlightColor : textColor;
          let drawX = cx;
          if (align === 'left') {
            ctx.textAlign = 'left';
            drawX = innerLeft;
          } else if (align === 'right') {
            ctx.textAlign = 'right';
            drawX = innerRight;
          } else {
            ctx.textAlign = 'center';
            drawX = cx;
          }
          if (shouldStroke) {
            ctx.strokeText(seg.text, drawX, ly);
          }
          ctx.fillStyle = segColor;
          ctx.fillText(seg.text, drawX, ly);
          continue;
        }

        // 다중 토큰(**강조**), 자간(letterSpacing), 또는 타자기 부분 출력 경로
        const fullW = fullLineWidths[l] || 0;
        let cursorX = cx - fullW / 2;
        if (align === 'left') {
          cursorX = innerLeft;
        } else if (align === 'right') {
          cursorX = innerRight - fullW;
        }

        ctx.textAlign = 'left';
        for (let s = 0; s < lineSegs.length; s += 1) {
          const seg = lineSegs[s];
          if (!seg.text) continue;
          const segColor = seg.highlight ? highlightColor : textColor;

          if (letterSpacingPx === 0) {
            if (shouldStroke) {
              ctx.strokeText(seg.text, cursorX, ly);
            }
            ctx.fillStyle = segColor;
            ctx.fillText(seg.text, cursorX, ly);
            cursorX += measureTextWidth(ctx, seg.text);
          } else {
            const chars = Array.from(seg.text);
            for (let c = 0; c < chars.length; c += 1) {
              const ch = chars[c];
              if (shouldStroke) {
                ctx.strokeText(ch, cursorX, ly);
              }
              ctx.fillStyle = segColor;
              ctx.fillText(ch, cursorX, ly);
              cursorX += measureTextWidth(ctx, ch) + letterSpacingPx;
            }
          }
        }
      }

      ctx.restore();

      const handle = { id: sub.id, x: boxX, y: boxY, w: boxW, h: boxH, cx, cy };
      handles.push(handle);

      const selSubIds = options && options.selectedSubtitleIds;
      const inMultiSub =
        selSubIds instanceof Set
          ? selSubIds.has(sub.id)
          : Array.isArray(selSubIds)
            ? selSubIds.includes(sub.id)
            : false;
      if (options && options.showOverlayHandles && (options.selectedSubtitleId === sub.id || inMultiSub)) {
        ctx.save();
        ctx.strokeStyle = '#b85a17';
        ctx.lineWidth = 2.5;
        if (typeof ctx.setLineDash === 'function') {
          ctx.setLineDash([8, 4]);
        }
        ctx.strokeRect(boxX - 4, boxY - 4, boxW + 8, boxH + 8);
        ctx.restore();
      }
    }

    return handles;
  }

  /**
   * 자막 드래그 중앙(0.5) 스냅 가이드라인 렌더링
   * @param {CanvasRenderingContext2D} ctx
   * @param {number} canvasW
   * @param {number} canvasH
   * @param {{ vertical?: boolean, horizontal?: boolean }} [snapGuide]
   */
  function drawSnapGuides(ctx, canvasW, canvasH, snapGuide) {
    if (!snapGuide || (!snapGuide.vertical && !snapGuide.horizontal)) return;
    const unit = Math.min(canvasW, canvasH) / 1080;

    ctx.save();
    ctx.strokeStyle = 'rgba(234, 88, 12, 0.85)';
    ctx.lineWidth = Math.max(1.5, Math.round(2 * unit));
    if (typeof ctx.setLineDash === 'function') {
      ctx.setLineDash([10, 6]);
    }

    if (snapGuide.vertical) {
      const midX = canvasW / 2;
      ctx.beginPath();
      ctx.moveTo(midX, 0);
      ctx.lineTo(midX, canvasH);
      ctx.stroke();
    }

    if (snapGuide.horizontal) {
      const midY = canvasH / 2;
      ctx.beginPath();
      ctx.moveTo(0, midY);
      ctx.lineTo(canvasW, midY);
      ctx.stroke();
    }

    ctx.restore();
  }

  function findSegmentAtTime(segments, timeSec) {
    if (!Array.isArray(segments) || segments.length === 0) return { segment: null, index: -1 };
    for (let i = 0; i < segments.length; i += 1) {
      const seg = segments[i];
      const isLast = i === segments.length - 1;
      if (timeSec >= seg.start && (isLast ? timeSec <= seg.end : timeSec < seg.end)) {
        return { segment: seg, index: i };
      }
    }
    const lastIdx = segments.length - 1;
    return { segment: segments[lastIdx], index: lastIdx };
  }

  function findClipById(project, clipId) {
    const clips = Array.isArray(project.clips) ? project.clips : [];
    return clips.find((c) => c && c.id === clipId) || null;
  }

  function findAssetById(project, assetId) {
    const assets = Array.isArray(project.assets) ? project.assets : [];
    return assets.find((a) => a && a.id === assetId) || null;
  }

  /**
   * 단일 세그먼트 본체(레이어 1~4a/4b) 렌더링
   */
  function renderSegmentContent(
    targetCtx,
    project,
    tpl,
    seg,
    clip,
    timeSec,
    canvasW,
    canvasH,
    sources,
    options,
    skipCardFade
  ) {
    const logoImg = sources && typeof sources.getLogoImage === 'function' ? sources.getLogoImage() : null;
    const maskHandles = [];
    let drawRect = null;

    if (seg.kind === 'intro') {
      drawIntroCard(
        targetCtx,
        project,
        tpl,
        canvasW,
        canvasH,
        timeSec - seg.start,
        logoImg,
        Boolean(skipCardFade)
      );
      return { drawRect, maskHandles };
    }

    if (seg.kind === 'outro') {
      drawOutroCard(
        targetCtx,
        project,
        tpl,
        canvasW,
        canvasH,
        timeSec - seg.start,
        logoImg,
        Boolean(skipCardFade)
      );
      return { drawRect, maskHandles };
    }

    // seg.kind === 'clip'
    const asset = clip ? findAssetById(project, clip.assetId) : null;
    const mediaEl =
      clip && sources && typeof sources.getMediaElement === 'function'
        ? sources.getMediaElement(clip.assetId)
        : null;
    const { srcW, srcH } = resolveMediaDimensions(mediaEl, asset, canvasW, canvasH);
    const fitMode = (clip && clip.fitMode) || 'blur-bg';
    drawRect = computeMediaDrawRect(srcW, srcH, canvasW, canvasH, fitMode);

    // 레이어 1: 배경 & 비율 보정
    drawBackgroundLayer(
      targetCtx,
      mediaEl,
      srcW,
      srcH,
      canvasW,
      canvasH,
      fitMode,
      (clip && clip.bgColor) || '#172451',
      Boolean(options && options.skipBlurFilter)
    );

    // 레이어 2: 본체 영상/사진 + 색보정 + Ken Burns
    const segProgress = seg.duration > 0 ? clamp((timeSec - seg.start) / seg.duration, 0, 1) : 0;
    const visualParams = getClipVisualParams(clip, segProgress);
    drawMainClipMedia(targetCtx, clip, mediaEl, drawRect, visualParams, sources);

    // 레이어 3: 클립 고정 초상권 보호 오버레이 (Ken Burns 확대 및 색보정과 동기화)
    if (clip && Array.isArray(project.masks) && project.masks.length > 0) {
      const trimStart = Number.isFinite(clip.trimStart) ? clip.trimStart : 0;
      const localTime = trimStart + (timeSec - seg.start) * (seg.speed || 1);
      const maskDrawRect = scaleDrawRectForKenBurns(drawRect, visualParams.kbScale);

      for (let i = 0; i < project.masks.length; i += 1) {
        const mask = project.masks[i];
        if (!mask || mask.clipId !== clip.id) continue;
        const normRect = evaluateMaskAt(mask, localTime);
        if (!normRect) continue;

        const canvasRect = projectMaskToCanvas(normRect, maskDrawRect, srcW, srcH);
        maskHandles.push({
          id: mask.id,
          clipId: mask.clipId,
          mode: mask.mode || 'mosaic',
          shape: mask.shape || 'ellipse',
          x: canvasRect.x,
          y: canvasRect.y,
          w: canvasRect.w,
          h: canvasRect.h,
          normRect,
        });

        drawMaskOverlay(
          targetCtx,
          mask,
          canvasRect,
          normRect,
          mediaEl,
          drawRect,
          maskDrawRect,
          srcW,
          srcH,
          visualParams.filterStr,
          sources,
          options
        );
      }
    }

    return { drawRect, maskHandles };
  }

  /**
   * 5개 레이어 통합 프레임 렌더링 (미리보기 & 내보내기 공용)
   * @param {CanvasRenderingContext2D} ctx
   * @param {object} project
   * @param {number} timeSec
   * @param {object} [sources]
   * @param {object} [options]
   * @returns {{ activeSegment: object|null, activeClip: object|null, drawRect: object|null, maskHandles: Array, subtitleHandles: Array }}
   */
  function renderFrame(ctx, project, timeSec, sources, options) {
    const p = project || {};
    const settings = p.settings || {};
    const canvasW = (ctx && ctx.canvas && ctx.canvas.width) || settings.width || 1920;
    const canvasH = (ctx && ctx.canvas && ctx.canvas.height) || settings.height || 1080;
    const tplKey = p.brand && p.brand.templateKey;
    const tpl = BRAND_TEMPLATES[tplKey] || BRAND_TEMPLATES.culture;
    const tl = computeTimeline(p);
    const clampedTime = clamp(Number.isFinite(timeSec) ? timeSec : 0, 0, tl.totalDuration);

    const { segment: activeSegment, index: segIndex } = findSegmentAtTime(tl.segments, clampedTime);
    if (!activeSegment) {
      ctx.save();
      ctx.fillStyle = '#172451';
      ctx.fillRect(0, 0, canvasW, canvasH);
      ctx.restore();
      const subtitleHandles = drawSubtitles(ctx, p, tpl, clampedTime, canvasW, canvasH, options);
      if (options && options.snapGuide) {
        drawSnapGuides(ctx, canvasW, canvasH, options.snapGuide);
      }
      return {
        activeSegment: null,
        activeClip: null,
        drawRect: null,
        maskHandles: [],
        subtitleHandles,
      };
    }

    // 아웃트로 전환 설정 지원 (project.brand.outro.transitionIn)
    let effectiveSegment = activeSegment;
    if (
      activeSegment.kind === 'outro' &&
      (!activeSegment.transitionIn || activeSegment.transitionIn.type === 'none') &&
      p.brand &&
      p.brand.outro &&
      p.brand.outro.transitionIn
    ) {
      effectiveSegment = Object.assign({}, activeSegment, {
        transitionIn: p.brand.outro.transitionIn,
      });
    }

    const activeClip =
      activeSegment.kind === 'clip' ? findClipById(p, activeSegment.clipId) : null;
    const tr = computeTransitionState(effectiveSegment, clampedTime);
    const logoImg = sources && typeof sources.getLogoImage === 'function' ? sources.getLogoImage() : null;

    let segmentResult;

    if (tr.active) {
      const prevSeg = segIndex > 0 ? tl.segments[segIndex - 1] : null;
      const prevCanvas =
        prevSeg && sources && typeof sources.getPrevFrameCanvas === 'function'
          ? sources.getPrevFrameCanvas(prevSeg.id)
          : null;
      const skipBlur = Boolean(options && options.skipBlurFilter);
      const linP = tr.progress;
      const easedP = easeInOutCubic(linP);

      const drawPrevFrame = (offsetX, offsetY, blurPx) => {
        ctx.save();
        if (blurPx > 0.05 && !skipBlur) {
          ctx.filter = `blur(${blurPx.toFixed(2)}px)`;
        }
        if (prevCanvas) {
          ctx.drawImage(prevCanvas, offsetX, offsetY, canvasW, canvasH);
        } else if (prevSeg && prevSeg.kind === 'intro') {
          if (offsetX !== 0 || offsetY !== 0) ctx.translate(offsetX, offsetY);
          drawIntroCard(ctx, p, tpl, canvasW, canvasH, prevSeg.duration, logoImg);
        } else {
          ctx.fillStyle = '#172451';
          ctx.fillRect(offsetX, offsetY, canvasW, canvasH);
        }
        ctx.restore();
      };

      // 2단계 컬러 페이드 전환 (fade-black / fade-white)
      if (tr.type === 'fade-black' || tr.type === 'fade-white') {
        const veilColor = tr.type === 'fade-black' ? '#000000' : '#ffffff';
        if (linP < 0.5) {
          drawPrevFrame(0, 0, 0);
          ctx.save();
          ctx.globalAlpha = clamp(linP * 2, 0, 1);
          ctx.fillStyle = veilColor;
          ctx.fillRect(0, 0, canvasW, canvasH);
          ctx.restore();

          // 오프스크린 버퍼가 있으면 활성 세그먼트 메타(drawRect/maskHandles)만 계산
          const metaOff = makeOffscreenCanvas(sources, canvasW, canvasH);
          const metaCtx =
            metaOff && typeof metaOff.getContext === 'function' ? metaOff.getContext('2d') : null;
          if (metaCtx && typeof metaCtx.clearRect === 'function') {
            metaCtx.clearRect(0, 0, canvasW, canvasH);
            segmentResult = renderSegmentContent(
              metaCtx,
              p,
              tpl,
              activeSegment,
              activeClip,
              clampedTime,
              canvasW,
              canvasH,
              sources,
              options,
              true
            );
          } else {
            segmentResult = { drawRect: null, maskHandles: [] };
          }
        } else {
          segmentResult = renderSegmentContent(
            ctx,
            p,
            tpl,
            activeSegment,
            activeClip,
            clampedTime,
            canvasW,
            canvasH,
            sources,
            options,
            true
          );
          ctx.save();
          ctx.globalAlpha = clamp((1 - linP) * 2, 0, 1);
          ctx.fillStyle = veilColor;
          ctx.fillRect(0, 0, canvasW, canvasH);
          ctx.restore();
        }
      } else {
        // 나가는 직전 세그먼트 프레임 그리기
        let prevOffsetX = 0;
        let prevOffsetY = 0;
        let prevBlurPx = 0;
        if (tr.type === 'slide-left') prevOffsetX = -easedP * canvasW;
        else if (tr.type === 'slide-right') prevOffsetX = easedP * canvasW;
        else if (tr.type === 'slide-up') prevOffsetY = -easedP * canvasH;
        else if (tr.type === 'slide-down') prevOffsetY = easedP * canvasH;
        else if (tr.type === 'blur-dissolve' && !skipBlur) prevBlurPx = linP * 16;

        drawPrevFrame(prevOffsetX, prevOffsetY, prevBlurPx);

        const applyIncomingTransform = (targetCtx) => {
          if (tr.type === 'fade') {
            targetCtx.globalAlpha = linP;
          } else if (tr.type === 'blur-dissolve') {
            targetCtx.globalAlpha = linP;
            if (!skipBlur) {
              const inBlur = (1 - linP) * 16;
              if (inBlur > 0.05) {
                targetCtx.filter = `blur(${inBlur.toFixed(2)}px)`;
              }
            }
          } else if (tr.type === 'slide-left') {
            targetCtx.translate((1 - easedP) * canvasW, 0);
          } else if (tr.type === 'slide-right') {
            targetCtx.translate(-(1 - easedP) * canvasW, 0);
          } else if (tr.type === 'slide-up') {
            targetCtx.translate(0, (1 - easedP) * canvasH);
          } else if (tr.type === 'slide-down') {
            targetCtx.translate(0, -(1 - easedP) * canvasH);
          } else if (tr.type === 'wipe-left') {
            targetCtx.beginPath();
            targetCtx.rect((1 - easedP) * canvasW, 0, easedP * canvasW, canvasH);
            targetCtx.clip();
          } else if (tr.type === 'wipe-right') {
            targetCtx.beginPath();
            targetCtx.rect(0, 0, easedP * canvasW, canvasH);
            targetCtx.clip();
          } else if (tr.type === 'zoom-in') {
            const zScale = 0.85 + 0.15 * easedP;
            targetCtx.globalAlpha = linP;
            targetCtx.translate(canvasW / 2, canvasH / 2);
            targetCtx.scale(zScale, zScale);
            targetCtx.translate(-canvasW / 2, -canvasH / 2);
          } else if (tr.type === 'zoom-out') {
            const zScale = 1.18 - 0.18 * easedP;
            targetCtx.globalAlpha = linP;
            targetCtx.translate(canvasW / 2, canvasH / 2);
            targetCtx.scale(zScale, zScale);
            targetCtx.translate(-canvasW / 2, -canvasH / 2);
          } else if (tr.type === 'circle-open') {
            const maxR = Math.hypot(canvasW / 2, canvasH / 2);
            const radius = Math.max(0, easedP * maxR);
            targetCtx.beginPath();
            targetCtx.arc(canvasW / 2, canvasH / 2, radius, 0, Math.PI * 2);
            targetCtx.clip();
          }
        };

        // 들어오는 현재 세그먼트 합성 (가능하면 오프스크린 버퍼로 투명도 누수 방지)
        const incomingOff = makeOffscreenCanvas(sources, canvasW, canvasH);
        const offCtx =
          incomingOff && typeof incomingOff.getContext === 'function'
            ? incomingOff.getContext('2d')
            : null;

        if (offCtx && typeof offCtx.clearRect === 'function') {
          offCtx.clearRect(0, 0, canvasW, canvasH);
          segmentResult = renderSegmentContent(
            offCtx,
            p,
            tpl,
            activeSegment,
            activeClip,
            clampedTime,
            canvasW,
            canvasH,
            sources,
            options,
            true
          );
          ctx.save();
          applyIncomingTransform(ctx);
          ctx.drawImage(incomingOff, 0, 0, canvasW, canvasH);
          ctx.restore();
        } else {
          ctx.save();
          applyIncomingTransform(ctx);
          segmentResult = renderSegmentContent(
            ctx,
            p,
            tpl,
            activeSegment,
            activeClip,
            clampedTime,
            canvasW,
            canvasH,
            sources,
            options,
            true
          );
          ctx.restore();
        }
      }
    } else {
      segmentResult = renderSegmentContent(
        ctx,
        p,
        tpl,
        activeSegment,
        activeClip,
        clampedTime,
        canvasW,
        canvasH,
        sources,
        options,
        false
      );
    }

    // 레이어 4c: 클립 구간 상시 로고 워터마크
    if (activeSegment.kind === 'clip') {
      drawWatermark(ctx, p.brand, canvasW, canvasH, logoImg);
    }

    // 레이어 5: 자막 (최상단)
    const subtitleHandles = drawSubtitles(ctx, p, tpl, clampedTime, canvasW, canvasH, options);

    // 편집 보조: 자막 드래그 중앙 스냅 가이드라인
    if (options && options.snapGuide) {
      drawSnapGuides(ctx, canvasW, canvasH, options.snapGuide);
    }

    return {
      activeSegment,
      activeClip,
      drawRect: segmentResult.drawRect,
      maskHandles: segmentResult.maskHandles,
      subtitleHandles,
    };
  }

  /**
   * 1280x720 대표 썸네일 합성 렌더링
   * @param {CanvasRenderingContext2D} ctx
   * @param {CanvasImageSource|null} sourceImageOrVideo
   * @param {object} [options]
   */
  function renderThumbnail(ctx, sourceImageOrVideo, options) {
    const opt = options && typeof options === 'object' ? options : {};
    const width = (ctx && ctx.canvas && ctx.canvas.width) || opt.width || 1280;
    const height = (ctx && ctx.canvas && ctx.canvas.height) || opt.height || 720;
    const fitMode = opt.fitMode || 'blur-bg';
    const title = typeof opt.title === 'string' ? opt.title.trim() : '';
    const badge = typeof opt.badge === 'string' ? opt.badge.trim() : '';
    const showTitle = opt.showTitle !== undefined ? Boolean(opt.showTitle) : true;
    const showBadge = opt.showBadge !== undefined ? Boolean(opt.showBadge) : true;
    const showLogo = opt.showLogo !== undefined ? Boolean(opt.showLogo) : true;
    const badgeColor = opt.badgeColor || '#b85a17';
    const position = opt.position || 'bottom-left';
    const logoImage = opt.logoImage || null;
    const skipBlurFilter = Boolean(opt.skipBlurFilter);

    const { srcW, srcH } = resolveMediaDimensions(sourceImageOrVideo, null, width, height);
    const drawRect = computeMediaDrawRect(srcW, srcH, width, height, fitMode);

    drawBackgroundLayer(
      ctx,
      sourceImageOrVideo,
      srcW,
      srcH,
      width,
      height,
      fitMode,
      '#172451',
      skipBlurFilter
    );

    if (sourceImageOrVideo) {
      ctx.save();
      ctx.filter = 'none';
      ctx.drawImage(
        sourceImageOrVideo,
        drawRect.sx,
        drawRect.sy,
        drawRect.sw,
        drawRect.sh,
        drawRect.dx,
        drawRect.dy,
        drawRect.dw,
        drawRect.dh
      );
      ctx.restore();
    }

    const hasBadge = showBadge && Boolean(badge);
    const hasTitle = showTitle && Boolean(title);

    if (hasBadge || hasTitle) {
      const unit = Math.min(width, height) / 720;
      const isTop = position === 'top-left';
      const isCenter = position === 'bottom-center';

      // 가독성 확보용 그라데이션 스크림
      ctx.save();
      const grad = ctx.createLinearGradient(0, isTop ? 0 : height * 0.45, 0, isTop ? height * 0.55 : height);
      grad.addColorStop(isTop ? 0 : 1, 'rgba(15, 23, 42, 0.82)');
      grad.addColorStop(isTop ? 1 : 0, 'rgba(15, 23, 42, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, isTop ? 0 : height * 0.45, width, height * 0.55);
      ctx.restore();

      const marginX = Math.round(52 * unit);
      const marginY = Math.round(48 * unit);
      const badgeSize = Math.round(24 * unit);
      const badgeH = Math.round(46 * unit);
      const titleSize = Math.round(56 * unit);
      const titleLineH = Math.round(titleSize * 1.24);
      const gap = Math.round(16 * unit);

      ctx.save();
      ctx.font = `800 ${titleSize}px 'Jua', 'Pretendard', sans-serif`;
      const titleLines = hasTitle ? wrapTextLines(ctx, title, width - marginX * 2) : [];
      const blockH =
        (hasBadge ? badgeH : 0) +
        (hasBadge && titleLines.length > 0 ? gap : 0) +
        titleLines.length * titleLineH;

      let cursorY = isTop ? marginY : height - marginY - blockH;
      const anchorX = isCenter ? width / 2 : marginX;

      if (hasBadge) {
        ctx.font = `700 ${badgeSize}px 'Pretendard', sans-serif`;
        const bw = measureTextWidth(ctx, badge) + 40 * unit;
        const bx = isCenter ? anchorX - bw / 2 : anchorX;
        traceRoundedRect(ctx, bx, cursorY, bw, badgeH, badgeH / 2);
        ctx.fillStyle = badgeColor;
        ctx.fill();

        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(badge, bx + bw / 2, cursorY + badgeH / 2);
        cursorY += badgeH + gap;
      }

      if (titleLines.length > 0) {
        ctx.font = `800 ${titleSize}px 'Jua', 'Pretendard', sans-serif`;
        ctx.textAlign = isCenter ? 'center' : 'left';
        ctx.textBaseline = 'top';
        ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
        ctx.shadowBlur = 12 * unit;
        ctx.shadowOffsetY = 3 * unit;
        ctx.lineWidth = Math.max(2, Math.round(5 * unit));
        ctx.strokeStyle = '#172451';
        ctx.fillStyle = '#ffffff';

        for (let i = 0; i < titleLines.length; i += 1) {
          const ty = cursorY + i * titleLineH;
          ctx.strokeText(titleLines[i], anchorX, ty);
          ctx.fillText(titleLines[i], anchorX, ty);
        }
      }
      ctx.restore();
    }

    if (showLogo && logoImage) {
      const unit = Math.min(width, height) / 720;
      const dim = fitLogoRect(logoImage, 160 * unit, 52 * unit);
      const lx = width - Math.round(36 * unit) - dim.w;
      const ly = Math.round(36 * unit);
      ctx.save();
      ctx.globalAlpha = 0.92;
      ctx.drawImage(logoImage, lx, ly, dim.w, dim.h);
      ctx.restore();
    }
  }

  return {
    TRANSITION_LIST,
    computeTransitionState,
    wrapTextLines,
    renderFrame,
    renderThumbnail,
  };
});

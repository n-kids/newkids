/**
 * 뉴키즈 홍보 동영상 편집기 — 자막 프리셋 · 스타일 일괄 적용 · 분할/복제 · 대본/SRT/VTT 변환 · 인라인 강조 파서
 * 순수 Vanilla JS (UMD-lite: 브라우저 window.NKVideoSubtitles / Node CommonJS 공용)
 */
(function (root, factory) {
  'use strict';
  const api = factory(root);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.NKVideoSubtitles = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  const State =
    (root && root.NKVideoState) ||
    (typeof require === 'function' ? require('./video-editor-state.js') : null);

  const MIN_SUBTITLE_DURATION = 0.1;

  /** 프리셋 적용 및 전체 자막 스타일 일괄 적용 시 복사되는 시각 스타일 키 목록 (id/text/start/end/x/y 제외) */
  const STYLE_KEYS = Object.freeze([
    'presetKey',
    'fontFamily',
    'fontSize',
    'fontWeight',
    'italic',
    'color',
    'highlightColor',
    'bgColor',
    'bgOpacity',
    'borderRadius',
    'paddingX',
    'paddingY',
    'strokeEnabled',
    'strokeColor',
    'strokeWidth',
    'shadowEnabled',
    'align',
    'letterSpacing',
    'lineHeight',
    'animation',
    'outAnimation',
  ]);

  /** 지원 등장 애니메이션 목록 */
  const SUBTITLE_ANIMATIONS = Object.freeze([
    Object.freeze({ value: 'none', label: '없음' }),
    Object.freeze({ value: 'fade', label: '부드럽게 나타남 (Fade)' }),
    Object.freeze({ value: 'fade-up', label: '아래에서 올라옴 (Fade Up)' }),
    Object.freeze({ value: 'pop', label: '통통 튀기 (Pop)' }),
    Object.freeze({ value: 'typewriter', label: '타자기 효과 (Typewriter)' }),
    Object.freeze({ value: 'slide-left', label: '오른쪽에서 슬라이드 (Slide Left)' }),
    Object.freeze({ value: 'slide-right', label: '왼쪽에서 슬라이드 (Slide Right)' }),
    Object.freeze({ value: 'bounce', label: '탄성 바운스 (Bounce)' }),
  ]);

  /** 지원 퇴장 애니메이션 목록 */
  const SUBTITLE_OUT_ANIMATIONS = Object.freeze([
    Object.freeze({ value: 'none', label: '없음' }),
    Object.freeze({ value: 'fade', label: '부드럽게 사라짐 (Fade Out)' }),
  ]);

  /** 한국어 홍보·유튜브 영상용 원클릭 자막 프리셋 7종 */
  const SUBTITLE_PRESETS = Object.freeze({
    default: Object.freeze({
      key: 'default',
      presetKey: 'default',
      label: '기본 네이비바',
      description: '뉴키즈 브랜드 기본 남색 반투명 박스',
      fontFamily: "'Pretendard', 'Noto Sans KR', sans-serif",
      fontSize: 52,
      fontWeight: '700',
      italic: false,
      color: '#ffffff',
      highlightColor: '#fde047',
      bgColor: '#172451',
      bgOpacity: 0.86,
      borderRadius: 16,
      strokeEnabled: true,
      strokeColor: '#172451',
      strokeWidth: 4,
      shadowEnabled: true,
      align: 'center',
      letterSpacing: 0,
      lineHeight: 1.32,
      animation: 'fade-up',
      outAnimation: 'none',
    }),
    youtube: Object.freeze({
      key: 'youtube',
      presetKey: 'youtube',
      label: '유튜브 예능형 노랑강조',
      description: '두꺼운 외곽선과 시선 집중 노랑 자막',
      fontFamily: "'Jua', 'Pretendard', sans-serif",
      fontSize: 60,
      fontWeight: '800',
      italic: false,
      color: '#fde047',
      highlightColor: '#ffffff',
      bgColor: 'transparent',
      bgOpacity: 0,
      borderRadius: 12,
      strokeEnabled: true,
      strokeColor: '#0f172a',
      strokeWidth: 8,
      shadowEnabled: true,
      align: 'center',
      letterSpacing: 1,
      lineHeight: 1.28,
      animation: 'pop',
      outAnimation: 'none',
    }),
    'clean-bar': Object.freeze({
      key: 'clean-bar',
      presetKey: 'clean-bar',
      label: '깔끔 반투명바',
      description: '안내·설명 영상에 어울리는 차분한 다크 바',
      fontFamily: "'Pretendard', 'Noto Sans KR', sans-serif",
      fontSize: 48,
      fontWeight: '600',
      italic: false,
      color: '#f8fafc',
      highlightColor: '#38bdf8',
      bgColor: '#0f172a',
      bgOpacity: 0.68,
      borderRadius: 12,
      strokeEnabled: false,
      strokeColor: '#0f172a',
      strokeWidth: 0,
      shadowEnabled: false,
      align: 'center',
      letterSpacing: 0,
      lineHeight: 1.36,
      animation: 'fade',
      outAnimation: 'fade',
    }),
    badge: Object.freeze({
      key: 'badge',
      presetKey: 'badge',
      label: '포인트 배지형',
      description: '둥근 뉴키즈 오렌지 알약 배지 스타일',
      fontFamily: "'Do Hyeon', 'Pretendard', sans-serif",
      fontSize: 52,
      fontWeight: '700',
      italic: false,
      color: '#ffffff',
      highlightColor: '#fef08a',
      bgColor: '#b85a17',
      bgOpacity: 0.95,
      borderRadius: 999,
      strokeEnabled: false,
      strokeColor: '#7c2d12',
      strokeWidth: 0,
      shadowEnabled: true,
      align: 'center',
      letterSpacing: 1,
      lineHeight: 1.28,
      animation: 'bounce',
      outAnimation: 'fade',
    }),
    cinema: Object.freeze({
      key: 'cinema',
      presetKey: 'cinema',
      label: '시네마 외곽선 투명',
      description: '배경 없이 화면을 가리지 않는 감성 자막',
      fontFamily: "'Gowun Dodum', 'Pretendard', sans-serif",
      fontSize: 46,
      fontWeight: '500',
      italic: false,
      color: '#ffffff',
      highlightColor: '#fcd34d',
      bgColor: 'transparent',
      bgOpacity: 0,
      borderRadius: 0,
      strokeEnabled: true,
      strokeColor: '#000000',
      strokeWidth: 5,
      shadowEnabled: true,
      align: 'center',
      letterSpacing: 2,
      lineHeight: 1.4,
      animation: 'fade',
      outAnimation: 'fade',
    }),
    pastel: Object.freeze({
      key: 'pastel',
      presetKey: 'pastel',
      label: '따뜻 크림박스',
      description: '유치원·어린이집 감성의 크림 배경 + 남색 글자',
      fontFamily: "'Gowun Dodum', 'Pretendard', sans-serif",
      fontSize: 50,
      fontWeight: '700',
      italic: false,
      color: '#172451',
      highlightColor: '#b85a17',
      bgColor: '#fbf6ee',
      bgOpacity: 0.94,
      borderRadius: 20,
      strokeEnabled: false,
      strokeColor: '#fbf6ee',
      strokeWidth: 0,
      shadowEnabled: true,
      align: 'center',
      letterSpacing: 0,
      lineHeight: 1.34,
      animation: 'fade-up',
      outAnimation: 'fade',
    }),
    impact: Object.freeze({
      key: 'impact',
      presetKey: 'impact',
      label: '임팩트 대형강조',
      description: '핵심 멘트·이벤트 타이틀용 대형 검은고딕 강조',
      fontFamily: "'Black Han Sans', 'Pretendard', sans-serif",
      fontSize: 68,
      fontWeight: '900',
      italic: false,
      color: '#ffffff',
      highlightColor: '#fb923c',
      bgColor: 'transparent',
      bgOpacity: 0,
      borderRadius: 8,
      strokeEnabled: true,
      strokeColor: '#b85a17',
      strokeWidth: 9,
      shadowEnabled: true,
      align: 'center',
      letterSpacing: 1.5,
      lineHeight: 1.22,
      animation: 'pop',
      outAnimation: 'none',
    }),
  });

  /** UI 렌더링용 프리셋 정렬 배열 */
  const SUBTITLE_PRESET_LIST = Object.freeze(
    ['default', 'youtube', 'clean-bar', 'badge', 'cinema', 'pastel', 'impact'].map(
      (k) => SUBTITLE_PRESETS[k]
    )
  );

  function clamp(value, min, max) {
    if (!Number.isFinite(value)) return min;
    return Math.min(max, Math.max(min, value));
  }

  function round3(value) {
    if (!Number.isFinite(value)) return 0;
    return Math.round(value * 1000) / 1000;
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

  let subIdCounter = 0;

  function generateSubId(prefix) {
    subIdCounter += 1;
    const p = prefix || 'sub';
    const ts = Date.now().toString(36);
    const rand = Math.random().toString(36).slice(2, 6);
    return `${p}_${ts}_${subIdCounter.toString(36)}${rand}`;
  }

  /**
   * 객체에서 STYLE_KEYS에 해당하는 정의된 스타일 필드만 추출
   * @param {object} source
   * @returns {object}
   */
  function pickStyleFields(source) {
    const out = {};
    if (!source || typeof source !== 'object') return out;
    for (let i = 0; i < STYLE_KEYS.length; i += 1) {
      const key = STYLE_KEYS[i];
      if (Object.prototype.hasOwnProperty.call(source, key) && source[key] !== undefined) {
        out[key] = source[key];
      }
    }
    return out;
  }

  /**
   * 브랜드 템플릿 키에서 기본 자막 스타일 추출
   * @param {string} [templateKey]
   * @returns {object}
   */
  function resolveTemplateBaseStyle(templateKey) {
    const templates = State && State.BRAND_TEMPLATES;
    if (!templateKey || !templates || !templates[templateKey]) return {};
    const tpl = templates[templateKey];
    return {
      fontFamily: tpl.bodyFont || "'Pretendard', 'Noto Sans KR', sans-serif",
      bgColor: tpl.subtitleBgColor || 'rgba(23, 36, 81, 0.84)',
      strokeColor: tpl.subtitleStrokeColor || '#172451',
    };
  }

  /**
   * 자막 객체에 지정 프리셋을 적용한 새 자막 객체 반환 (원본 불변)
   * id, text, start, end, x, y 등 내용·위치·시간 필드는 그대로 유지한다.
   * @param {object} sub
   * @param {string} presetKey
   * @returns {object}
   */
  function applySubtitlePreset(sub, presetKey) {
    const base = sub && typeof sub === 'object' ? deepClone(sub) : {};
    const preset = SUBTITLE_PRESETS[presetKey] || SUBTITLE_PRESETS.default;
    const stylePatch = pickStyleFields(preset);
    stylePatch.presetKey = preset.key;
    return Object.assign(base, stylePatch);
  }

  /**
   * 기준 자막(id) 또는 스타일 객체(또는 프리셋 키)의 스타일을 프로젝트 전체 자막에 일괄 적용
   * 각 자막의 id, text, start, end, x, y는 절대 덮어쓰지 않는다.
   * @param {object} project
   * @param {string|object} sourceSubIdOrStyle
   * @returns {object}
   */
  function applyStyleToAllSubtitles(project, sourceSubIdOrStyle) {
    const next = deepClone(project || {});
    if (!Array.isArray(next.subtitles) || next.subtitles.length === 0) {
      return next;
    }

    let styleSource = null;
    if (typeof sourceSubIdOrStyle === 'string') {
      const found = next.subtitles.find((s) => s && s.id === sourceSubIdOrStyle);
      if (found) {
        styleSource = found;
      } else if (SUBTITLE_PRESETS[sourceSubIdOrStyle]) {
        styleSource = SUBTITLE_PRESETS[sourceSubIdOrStyle];
      }
    } else if (sourceSubIdOrStyle && typeof sourceSubIdOrStyle === 'object') {
      styleSource = sourceSubIdOrStyle;
    }

    if (!styleSource) return next;

    const stylePatch = pickStyleFields(styleSource);
    if (Object.keys(stylePatch).length === 0) return next;

    next.subtitles = next.subtitles.map((sub) => {
      if (!sub || typeof sub !== 'object') return sub;
      return Object.assign({}, sub, stylePatch);
    });
    return next;
  }

  /**
   * 옵션 splitText가 true일 때 텍스트를 줄바꿈 또는 가운데 공백 기준으로 안전 분할
   * @param {string} text
   * @returns {[string, string]}
   */
  function splitSubtitleTextCleanly(text) {
    const raw = typeof text === 'string' ? text : '';
    if (!raw.trim()) return [raw, raw];

    const lines = raw.split(/\r?\n/);
    if (lines.length >= 2) {
      const midLine = Math.ceil(lines.length / 2);
      const left = lines.slice(0, midLine).join('\n').trim();
      const right = lines.slice(midLine).join('\n').trim();
      if (left && right) return [left, right];
    }

    const mid = Math.floor(raw.length / 2);
    let bestSpace = -1;
    let bestDist = Infinity;
    for (let i = 1; i < raw.length - 1; i += 1) {
      if (/\s/.test(raw[i])) {
        const dist = Math.abs(i - mid);
        if (dist < bestDist) {
          bestDist = dist;
          bestSpace = i;
        }
      }
    }
    if (bestSpace > 0) {
      const left = raw.slice(0, bestSpace).trim();
      const right = raw.slice(bestSpace + 1).trim();
      if (left && right) return [left, right];
    }

    return [raw, raw];
  }

  /**
   * 자막을 지정 타임라인 시각에서 앞/뒤 두 개로 분할 (양쪽 최소 0.1초 여유 필요)
   * 기본 동작은 편집 안전성을 위해 양쪽 자막 모두 기존 텍스트를 유지한다(options.splitText=true 시 분할).
   * @param {object} project
   * @param {string} subId
   * @param {number} timelineTimeSec
   * @param {object} [options]
   * @returns {{ project: object, leftId: string|null, rightId: string|null, didSplit: boolean }}
   */
  function splitSubtitle(project, subId, timelineTimeSec, options) {
    const next = deepClone(project || {});
    const subs = Array.isArray(next.subtitles) ? next.subtitles : [];
    const idx = subs.findIndex((s) => s && s.id === subId);

    if (idx === -1) {
      return { project: next, leftId: null, rightId: null, didSplit: false };
    }

    const orig = subs[idx];
    const start = Number(orig.start);
    const end = Number(orig.end);
    const t = Number(timelineTimeSec);

    if (!Number.isFinite(start) || !Number.isFinite(end) || !Number.isFinite(t)) {
      return { project: next, leftId: orig.id, rightId: null, didSplit: false };
    }

    const margin = MIN_SUBTITLE_DURATION - 1e-9;
    if (t < start + margin || t > end - margin) {
      return { project: next, leftId: orig.id, rightId: null, didSplit: false };
    }

    const splitTime = clamp(round3(t), round3(start + MIN_SUBTITLE_DURATION), round3(end - MIN_SUBTITLE_DURATION));
    if (splitTime - start < margin || end - splitTime < margin) {
      return { project: next, leftId: orig.id, rightId: null, didSplit: false };
    }

    const opt = options && typeof options === 'object' ? options : {};
    const makeId = typeof opt.makeId === 'function' ? opt.makeId : generateSubId;
    const rightId = makeId('sub');

    let leftText = orig.text;
    let rightText = orig.text;
    if (opt.splitText === true) {
      const pair = splitSubtitleTextCleanly(orig.text);
      leftText = pair[0];
      rightText = pair[1];
    }

    const leftSub = Object.assign(deepClone(orig), {
      start: round3(start),
      end: splitTime,
      text: leftText,
    });
    const rightSub = Object.assign(deepClone(orig), {
      id: rightId,
      start: splitTime,
      end: round3(end),
      text: rightText,
    });

    subs.splice(idx, 1, leftSub, rightSub);
    next.subtitles = subs;

    return {
      project: next,
      leftId: leftSub.id,
      rightId,
      didSplit: true,
    };
  }

  /**
   * 자막을 복제해 원본 종료 직후(또는 지정 offset/start 위치)에 배치
   * @param {object} project
   * @param {string} subId
   * @param {object} [opts] - { gap?: number, offset?: number, start?: number, makeId?: Function }
   * @returns {{ project: object, newId: string|null }}
   */
  function duplicateSubtitle(project, subId, opts) {
    const next = deepClone(project || {});
    const subs = Array.isArray(next.subtitles) ? next.subtitles : [];
    const idx = subs.findIndex((s) => s && s.id === subId);

    if (idx === -1) {
      return { project: next, newId: null };
    }

    const orig = subs[idx];
    const opt = opts && typeof opts === 'object' ? opts : {};
    const makeId = typeof opt.makeId === 'function' ? opt.makeId : generateSubId;

    const origStart = Number.isFinite(Number(orig.start)) ? Number(orig.start) : 0;
    const origEnd = Number.isFinite(Number(orig.end)) ? Number(orig.end) : origStart + 2.5;
    const duration = Math.max(MIN_SUBTITLE_DURATION, round3(origEnd - origStart));

    let newStart;
    if (Number.isFinite(Number(opt.start)) && opt.start !== null && opt.start !== undefined) {
      newStart = Math.max(0, round3(Number(opt.start)));
    } else if (Number.isFinite(Number(opt.offset)) && opt.offset !== null && opt.offset !== undefined) {
      newStart = Math.max(0, round3(origStart + Number(opt.offset)));
    } else {
      const gap = Number.isFinite(Number(opt.gap)) ? Math.max(0, Number(opt.gap)) : 0;
      newStart = Math.max(0, round3(origEnd + gap));
    }

    const newEnd = round3(newStart + duration);
    const newId = makeId('sub');
    const cloned = Object.assign(deepClone(orig), {
      id: newId,
      start: newStart,
      end: newEnd,
    });

    subs.splice(idx + 1, 0, cloned);
    next.subtitles = subs;

    return { project: next, newId };
  }

  /**
   * 옵션(templateKey / presetKey / style)을 결합해 기본 스타일 객체 생성
   * @param {object} [options]
   * @returns {object}
   */
  function buildMergedStyle(options) {
    const opt = options && typeof options === 'object' ? options : {};
    let style = pickStyleFields(SUBTITLE_PRESETS.default);

    if (opt.templateKey) {
      style = Object.assign(style, resolveTemplateBaseStyle(opt.templateKey));
    }
    if (opt.presetKey && SUBTITLE_PRESETS[opt.presetKey]) {
      style = Object.assign(style, pickStyleFields(SUBTITLE_PRESETS[opt.presetKey]));
    }
    if (opt.style && typeof opt.style === 'object') {
      style = Object.assign(style, pickStyleFields(opt.style));
    }
    return style;
  }

  /**
   * 여러 줄의 한글 대본 텍스트를 시간 순 자막 항목 배열로 변환 (빈 줄 자동 건너뜀)
   * @param {string} scriptText
   * @param {object} [options]
   * @returns {Array<object>}
   */
  function parseScriptToSubtitles(scriptText, options) {
    if (typeof scriptText !== 'string' || !scriptText.trim()) return [];

    const opt = options && typeof options === 'object' ? options : {};
    const startTime = Number.isFinite(Number(opt.startTime)) ? Math.max(0, Number(opt.startTime)) : 0;
    const durationPerLine =
      Number.isFinite(Number(opt.durationPerLine)) && Number(opt.durationPerLine) > 0
        ? Math.max(MIN_SUBTITLE_DURATION, Number(opt.durationPerLine))
        : 2.5;
    const gap =
      Number.isFinite(Number(opt.gap)) && Number(opt.gap) >= 0 ? Number(opt.gap) : 0.1;
    const x = Number.isFinite(Number(opt.x)) ? clamp(Number(opt.x), 0.05, 0.95) : 0.5;
    const y = Number.isFinite(Number(opt.y)) ? clamp(Number(opt.y), 0.05, 0.95) : 0.86;
    const makeId = typeof opt.makeId === 'function' ? opt.makeId : generateSubId;
    const baseStyle = buildMergedStyle(opt);

    const rawLines = scriptText.replace(/^\uFEFF/, '').split(/\r?\n/);
    const result = [];
    let cursor = round3(startTime);

    for (let i = 0; i < rawLines.length; i += 1) {
      const text = rawLines[i].trim();
      if (!text) continue;

      const subStart = round3(cursor);
      const subEnd = round3(subStart + durationPerLine);
      result.push(
        Object.assign(
          {
            id: makeId('sub'),
            text,
            start: subStart,
            end: subEnd,
            x,
            y,
          },
          deepClone(baseStyle)
        )
      );
      cursor = round3(subEnd + gap);
    }

    return result;
  }

  /**
   * SRT / VTT 타임스탬프 문자열을 초(number)로 파싱
   * 지원 형식: HH:MM:SS,mmm / HH:MM:SS.mmm / MM:SS.mmm / MM:SS,mmm
   * @param {string} raw
   * @returns {number}
   */
  function parseTimestampSec(raw) {
    if (typeof raw !== 'string') return NaN;
    const s = raw.trim();
    const match = s.match(/^(?:(\d{1,3}):)?(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?$/);
    if (!match) return NaN;

    const hours = match[1] !== undefined ? parseInt(match[1], 10) : 0;
    const minutes = parseInt(match[2], 10);
    const seconds = parseInt(match[3], 10);
    let ms = 0;
    if (match[4] !== undefined) {
      ms = parseInt(match[4].padEnd(3, '0'), 10);
    }

    if (
      !Number.isFinite(hours) ||
      !Number.isFinite(minutes) ||
      !Number.isFinite(seconds) ||
      minutes >= 60 ||
      seconds >= 60
    ) {
      return NaN;
    }

    return round3(hours * 3600 + minutes * 60 + seconds + ms / 1000);
  }

  /**
   * 초(number)를 SRT(,) 또는 VTT(.) 타임스탬프 문자열(HH:MM:SS,mmm)로 포맷
   * @param {number} sec
   * @param {string} [decimalSep=',']
   * @returns {string}
   */
  function formatTimestamp(sec, decimalSep) {
    const sep = decimalSep === '.' ? '.' : ',';
    const safeSec = Math.max(0, Number.isFinite(Number(sec)) ? Number(sec) : 0);
    const totalMs = Math.round(safeSec * 1000);
    const hours = Math.floor(totalMs / 3600000);
    const rem1 = totalMs % 3600000;
    const minutes = Math.floor(rem1 / 60000);
    const rem2 = rem1 % 60000;
    const seconds = Math.floor(rem2 / 1000);
    const ms = rem2 % 1000;

    return (
      String(hours).padStart(2, '0') +
      ':' +
      String(minutes).padStart(2, '0') +
      ':' +
      String(seconds).padStart(2, '0') +
      sep +
      String(ms).padStart(3, '0')
    );
  }

  /**
   * SRT/VTT 큐 본문에서 기본 HTML·WebVTT 태그를 안전하게 제거하고 기본 엔티티를 복원
   * @param {string} rawText
   * @returns {string}
   */
  function sanitizeCueText(rawText) {
    return String(rawText || '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/?(?:i|b|u|s|em|strong|font|span|ruby|rt|rp|lang|c|v)(?:\.[^>\s]*)?(?:\s[^>]*)?>/gi, '')
      .replace(/<\d{1,2}:\d{2}(?::\d{2})?[.,]\d{1,3}>/g, '')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'")
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&amp;/gi, '&');
  }

  const TIMING_LINE_RE =
    /^((?:\d{1,3}:)?\d{1,2}:\d{1,2}(?:[.,]\d{1,3})?)\s*-->\s*((?:\d{1,3}:)?\d{1,2}:\d{1,2}(?:[.,]\d{1,3})?)(?:\s+.*)?$/;

  /**
   * .srt 또는 .vtt 자막 파일 텍스트를 프로젝트 자막 배열로 파싱
   * @param {string} text
   * @param {object} [options]
   * @returns {Array<object>}
   */
  function parseSrtVtt(text, options) {
    if (typeof text !== 'string' || !text.trim()) return [];

    const opt = options && typeof options === 'object' ? options : {};
    const x = Number.isFinite(Number(opt.x)) ? clamp(Number(opt.x), 0.05, 0.95) : 0.5;
    const y = Number.isFinite(Number(opt.y)) ? clamp(Number(opt.y), 0.05, 0.95) : 0.86;
    const makeId = typeof opt.makeId === 'function' ? opt.makeId : generateSubId;
    const baseStyle = buildMergedStyle(opt);

    const normalized = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const blocks = normalized.split(/\n{2,}/);
    const parsed = [];

    for (let b = 0; b < blocks.length; b += 1) {
      const rawBlock = blocks[b].trim();
      if (!rawBlock) continue;

      const lines = rawBlock.split('\n');
      const firstLine = lines[0].trim();

      // WebVTT 헤더/주석/스타일/리전 블록 건너뜀
      if (
        /^WEBVTT(?:\s|$)/i.test(firstLine) ||
        /^NOTE(?:\s|$)/i.test(firstLine) ||
        /^STYLE(?:\s|$)/i.test(firstLine) ||
        /^REGION(?:\s|$)/i.test(firstLine)
      ) {
        continue;
      }

      // 블록 안에서 타임스탬프 줄 탐색 (선택적 큐 ID 1줄 허용)
      let timingIdx = -1;
      let match = null;
      for (let i = 0; i < lines.length; i += 1) {
        const m = lines[i].trim().match(TIMING_LINE_RE);
        if (m) {
          timingIdx = i;
          match = m;
          break;
        }
      }

      if (timingIdx === -1 || !match) continue;

      const start = parseTimestampSec(match[1]);
      const endRaw = parseTimestampSec(match[2]);
      if (!Number.isFinite(start) || !Number.isFinite(endRaw)) continue;

      const end = endRaw > start ? endRaw : round3(start + MIN_SUBTITLE_DURATION);
      const cueBody = lines
        .slice(timingIdx + 1)
        .map((line) => sanitizeCueText(line).trim())
        .join('\n')
        .trim();

      if (!cueBody) continue;

      parsed.push(
        Object.assign(
          {
            id: makeId('sub'),
            text: cueBody,
            start: round3(start),
            end: round3(end),
            x,
            y,
          },
          deepClone(baseStyle)
        )
      );
    }

    // 시작 시각 기준 안정 정렬
    return parsed
      .map((item, index) => ({ item, index }))
      .sort((a, b) => (a.item.start !== b.item.start ? a.item.start - b.item.start : a.index - b.index))
      .map((entry) => entry.item);
  }

  function normalizeSubtitlesForExport(subtitles) {
    if (!Array.isArray(subtitles) || subtitles.length === 0) return [];
    return subtitles
      .map((sub, index) => ({ sub, index }))
      .filter(({ sub }) => {
        if (!sub || typeof sub !== 'object') return false;
        const text = typeof sub.text === 'string' ? sub.text.trim() : '';
        return Boolean(text) && Number.isFinite(Number(sub.start)) && Number.isFinite(Number(sub.end));
      })
      .sort((a, b) => {
        const sa = Number(a.sub.start);
        const sb = Number(b.sub.start);
        return sa !== sb ? sa - sb : a.index - b.index;
      })
      .map(({ sub }) => {
        const start = Math.max(0, round3(Number(sub.start)));
        const end = Math.max(round3(start + MIN_SUBTITLE_DURATION), round3(Number(sub.end)));
        const text = String(sub.text).replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
        return { start, end, text };
      });
  }

  /**
   * 자막 배열을 SubRip(.srt) 문자열로 내보내기 (쉼표 밀리초 00:00:01,500)
   * @param {Array<object>} subtitles
   * @returns {string}
   */
  function exportSrt(subtitles) {
    const items = normalizeSubtitlesForExport(subtitles);
    if (items.length === 0) return '';

    return (
      items
        .map((item, idx) => {
          const startStr = formatTimestamp(item.start, ',');
          const endStr = formatTimestamp(item.end, ',');
          return `${idx + 1}\n${startStr} --> ${endStr}\n${item.text}`;
        })
        .join('\n\n') + '\n'
    );
  }

  /**
   * 자막 배열을 WebVTT(.vtt) 문자열로 내보내기 (마침표 밀리초 00:00:01.500)
   * @param {Array<object>} subtitles
   * @returns {string}
   */
  function exportVtt(subtitles) {
    const items = normalizeSubtitlesForExport(subtitles);
    if (items.length === 0) return 'WEBVTT\n';

    const body = items
      .map((item) => {
        const startStr = formatTimestamp(item.start, '.');
        const endStr = formatTimestamp(item.end, '.');
        return `${startStr} --> ${endStr}\n${item.text}`;
      })
      .join('\n\n');

    return `WEBVTT\n\n${body}\n`;
  }

  /**
   * `**키워드**` 인라인 강조 문법을 토큰 배열로 파싱
   * 개행(\n)을 그대로 보존하며 닫히지 않은 `**`나 빈 `****`는 일반 문자로 안전 처리한다.
   * @param {string} text
   * @returns {Array<{ text: string, highlight: boolean }>}
   */
  function parseStyledTokens(text) {
    if (text === null || text === undefined) return [];
    const str = String(text);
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

      if (openIdx > i) {
        pushToken(str.slice(i, openIdx), false);
      }

      const closeIdx = str.indexOf('**', openIdx + 2);
      if (closeIdx === -1) {
        // 닫히지 않은 `**`는 리터럴 텍스트로 보존
        pushToken(str.slice(openIdx), false);
        break;
      }

      if (closeIdx === openIdx + 2) {
        // 빈 `****`는 리터럴 텍스트로 보존
        pushToken('****', false);
        i = closeIdx + 2;
        continue;
      }

      pushToken(str.slice(openIdx + 2, closeIdx), true);
      i = closeIdx + 2;
    }

    return tokens;
  }

  return {
    SUBTITLE_PRESETS,
    SUBTITLE_PRESET_LIST,
    STYLE_KEYS,
    SUBTITLE_ANIMATIONS,
    SUBTITLE_OUT_ANIMATIONS,
    applySubtitlePreset,
    applyStyleToAllSubtitles,
    splitSubtitle,
    duplicateSubtitle,
    parseScriptToSubtitles,
    parseSrtVtt,
    exportSrt,
    exportVtt,
    parseStyledTokens,
    formatTimestamp,
  };
});

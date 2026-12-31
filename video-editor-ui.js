/**
 * 뉴키즈 홍보 동영상 편집기 — 스튜디오 UI · 프리뷰 인터랙션 · 타임라인 · 모달 컨트롤러
 * 순수 Vanilla JS (window.NKVideoUI)
 */
(function (root) {
  'use strict';

  const STICKER_CHOICES = ['😊', '⭐', '🌈', '🐣', '🌻', '❤️'];
  const FALLBACK_TRANSITION_LIST = [
    { key: 'none', label: '없음', shortLabel: '' },
    { key: 'fade', label: '디졸브 페이드', shortLabel: '페이드' },
    { key: 'fade-black', label: '암전 페이드 (블랙)', shortLabel: '암전' },
    { key: 'fade-white', label: '화이트 플래시', shortLabel: '화이트' },
    { key: 'slide-left', label: '왼쪽 밀기 (Slide Left)', shortLabel: '좌슬라이드' },
    { key: 'slide-right', label: '오른쪽 밀기 (Slide Right)', shortLabel: '우슬라이드' },
    { key: 'slide-up', label: '위로 밀기 (Slide Up)', shortLabel: '위슬라이드' },
    { key: 'slide-down', label: '아래로 밀기 (Slide Down)', shortLabel: '아래슬라이드' },
    { key: 'wipe-left', label: '왼쪽 와이프 커튼', shortLabel: '좌와이프' },
    { key: 'wipe-right', label: '오른쪽 와이프 커튼', shortLabel: '우와이프' },
    { key: 'zoom-in', label: '줌 인 (확대 등장)', shortLabel: '줌인' },
    { key: 'zoom-out', label: '줌 아웃 (축소 안착)', shortLabel: '줌아웃' },
    { key: 'circle-open', label: '원형 열림 (아이리스)', shortLabel: '원형' },
    { key: 'blur-dissolve', label: '블러 디졸브', shortLabel: '블러' },
  ];

  function assignTrackSubRows(items) {
    const rowEnds = [];
    const list = Array.isArray(items) ? items : [];
    for (let i = 0; i < list.length; i += 1) {
      const item = list[i];
      const startPx = Number.isFinite(item.startPx) ? item.startPx : 0;
      const endPx = Number.isFinite(item.endPx) ? item.endPx : startPx + 24;
      let assigned = -1;
      for (let r = 0; r < rowEnds.length; r += 1) {
        if (startPx >= rowEnds[r] + 2) {
          assigned = r;
          rowEnds[r] = endPx;
          break;
        }
      }
      if (assigned === -1) {
        assigned = rowEnds.length;
        rowEnds.push(endPx);
      }
      item.row = assigned;
    }
    return { items: list, rowCount: Math.max(1, rowEnds.length) };
  }
  const FONT_CHOICES = [
    { label: 'Pretendard (기본 고딕)', value: "'Pretendard', 'Noto Sans KR', sans-serif" },
    { label: '주아체 (둥근 제목)', value: "'Jua', 'Pretendard', sans-serif" },
    { label: '도현체 (강조 제목)', value: "'Do Hyeon', 'Pretendard', sans-serif" },
    { label: '검은고딕 (임팩트)', value: "'Black Han Sans', 'Pretendard', sans-serif" },
    { label: '나눔고딕 (깔끔한 본문)', value: "'Nanum Gothic', 'Pretendard', sans-serif" },
    { label: '고운돋움 (따뜻한 감성)', value: "'Gowun Dodum', 'Pretendard', sans-serif" },
    { label: 'Noto Sans KR (표준)', value: "'Noto Sans KR', 'Pretendard', sans-serif" },
  ];

  const STAGE_LABELS = {
    audio: '오디오 트랙 믹싱 중...',
    video: '영상 프레임 렌더링 및 인코딩 중...',
    mux: 'MP4 컨테이너 패키징 중...',
    done: '내보내기 완료!',
  };

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function clamp(value, min, max) {
    if (!Number.isFinite(value)) return min;
    return Math.min(max, Math.max(min, value));
  }

  function round3(value) {
    return Math.round((Number(value) || 0) * 1000) / 1000;
  }

  function safeNum(value, fallback, min, max) {
    const n = value === null || value === undefined || value === '' ? NaN : Number(value);
    const base = Number.isFinite(n) ? n : fallback;
    if (min !== undefined && max !== undefined) return clamp(base, min, max);
    if (min !== undefined) return Math.max(min, base);
    if (max !== undefined) return Math.min(max, base);
    return base;
  }

  function formatTime(sec) {
    const s = Math.max(0, Number.isFinite(sec) ? sec : 0);
    const mins = Math.floor(s / 60);
    const rem = s - mins * 60;
    const whole = Math.floor(rem);
    const tenths = Math.floor((rem - whole) * 10);
    return `${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${tenths}`;
  }

  function formatDateShort(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${m}/${day} ${hh}:${mm}`;
  }

  function formatBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)}MB`;
    if (n >= 1024) return `${Math.round(n / 1024)}KB`;
    return `${n}B`;
  }

  function makeId(prefix) {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  }

  function mapPostCategoryToTemplate(category) {
    const c = String(category || '').trim().toLowerCase();
    if (c === 'culture') return 'culture';
    if (c === 'season') return 'season';
    if (c === 'play') return 'play';
    if (c === 'edu') return 'edu';
    return 'culture';
  }

  function categoryLabel(category) {
    const c = String(category || '').trim().toLowerCase();
    if (c === 'culture') return '원어민 행사';
    if (c === 'season') return '시즌 테마';
    if (c === 'play') return '놀이행사';
    if (c === 'edu') return '교재소개';
    if (c === 'performance') return '공연행사';
    return category || '게시글';
  }

  function triggerDownloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  function parseColorHexAndAlpha(rawColor, fallbackHex, explicitOpacity) {
    const fb = fallbackHex || '#172451';
    if (!rawColor || rawColor === 'transparent') {
      return {
        hex: fb,
        opacity: Number.isFinite(Number(explicitOpacity)) ? clamp(Number(explicitOpacity), 0, 1) : 0,
        isTransparent: true,
      };
    }
    const raw = String(rawColor).trim();
    const hexShort = raw.match(/^#([0-9a-f]{3})$/i);
    if (hexShort) {
      const h = hexShort[1];
      const hex = `#${h[0]}${h[0]}${h[1]}${h[1]}${h[2]}${h[2]}`.toLowerCase();
      const op = Number.isFinite(Number(explicitOpacity)) ? clamp(Number(explicitOpacity), 0, 1) : 1;
      return { hex, opacity: op, isTransparent: op <= 0 };
    }
    const hexFull = raw.match(/^#([0-9a-f]{6})/i);
    if (hexFull) {
      const hex = `#${hexFull[1]}`.toLowerCase();
      const op = Number.isFinite(Number(explicitOpacity)) ? clamp(Number(explicitOpacity), 0, 1) : 1;
      return { hex, opacity: op, isTransparent: op <= 0 };
    }
    const rgbaMatch = raw.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i);
    if (rgbaMatch) {
      const toHex = (n) => clamp(Math.round(Number(n) || 0), 0, 255).toString(16).padStart(2, '0');
      const hex = `#${toHex(rgbaMatch[1])}${toHex(rgbaMatch[2])}${toHex(rgbaMatch[3])}`;
      const parsedAlpha = rgbaMatch[4] !== undefined ? clamp(Number(rgbaMatch[4]), 0, 1) : 1;
      const op = Number.isFinite(Number(explicitOpacity)) ? clamp(Number(explicitOpacity), 0, 1) : parsedAlpha;
      return { hex, opacity: op, isTransparent: op <= 0 };
    }
    return {
      hex: fb,
      opacity: Number.isFinite(Number(explicitOpacity)) ? clamp(Number(explicitOpacity), 0, 1) : 0.86,
      isTransparent: false,
    };
  }

  function mount(rootEl, ctx) {
    const State = root.NKVideoState;
    const Subtitles = root.NKVideoSubtitles;
    const Render = root.NKVideoRender;
    const Audio = root.NKVideoAudio;
    const Export = root.NKVideoExport;
    const Storage = root.NKVideoStorage;
    const Tracker = root.NKVideoTracker;
    const Shortcuts = root.NKVideoShortcuts;

    const store = ctx.store;
    const mediaPool = ctx.mediaPool;
    const audioController = ctx.audioController;

    const $ = (id) => (rootEl && rootEl.querySelector ? rootEl.querySelector(`#${id}`) : null) || document.getElementById(id);

    const isMacPlatform =
      typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || '');

    // UI 내부 상태
    let currentTime = 0;
    let isPlaying = false;
    let rafId = 0;
    let lastFrameTs = 0;
    let pxPerSec = 60;
    let selection = { type: null, id: null }; // 'clip' | 'subtitle' | 'mask' | 'audio' (다중 선택 시 주 선택 항목)
    let selectedItems = []; // Array<{ type: 'clip'|'subtitle'|'mask'|'audio', id: string }>
    let lastRenderMeta = { activeSegment: null, activeClip: null, drawRect: null, maskHandles: [], subtitleHandles: [] };
    let lastSegmentId = null;
    let prevSnapshotSegmentId = null;
    const prevFrameCanvas = document.createElement('canvas');
    const prevFrameCtx = prevFrameCanvas.getContext('2d');

    // J/K/L 셔틀 컨트롤러 및 클립보드 상태
    const shuttle = Shortcuts && typeof Shortcuts.createShuttleController === 'function'
      ? Shortcuts.createShuttleController()
      : null;
    let clipboardItem = null;

    // 캔버스 드래그/리사이즈 및 스냅 가이드 상태 (pointerup 시 1회 커밋)
    let dragState = null;
    let activeSnapGuide = null;

    // 타임라인 드래그 이동 / 양끝 리사이즈 & 빈 공간 박스 선택(Marquee) 상태
    let tlDragState = null;
    let marqueeState = null;
    let suppressNextTrackClick = false;

    // 얼굴 감지 후보 박스 & 마스크 자동 추적 세션 & AI 보조 설정 & 전환 미리보기 타이머
    let detectedFaces = null; // { clipId, localTime, faces: Array, canvasRects: Array }
    let trackingSession = null; // { active, maskId, clipId, abortCtrl, liveRect, liveLocalTime, percent, phase, faceFusionCount }
    let trPreviewTimer = 0;
    const faceAssistPrefs = {
      enabled: true,
      targetMode: 'face',
      sensitivity: 'normal',
      padding: 0.18,
      roiAssist: true,
      faceOnlyMode: true,
    };

    function syncTargetModeSelects(mode) {
      const safeMode = mode === 'head' ? 'head' : 'face';
      faceAssistPrefs.targetMode = safeMode;
      const leftSel = $('ve-face-target-mode');
      const inspSel = $('ve-mask-track-target-mode');
      if (leftSel && leftSel.value !== safeMode) leftSel.value = safeMode;
      if (inspSel && inspSel.value !== safeMode) inspSel.value = safeMode;
    }

    function getFaceEngineBadgeInfo() {
      const st = Tracker && typeof Tracker.getFaceDetectorStatus === 'function'
        ? Tracker.getFaceDetectorStatus()
        : { engine: 'uninitialized', ready: false };
      if (st.engine === 'mediapipe') {
        return { text: '🟢 MediaPipe AI', cls: 'ready' };
      }
      if (st.engine === 'native') {
        return { text: '🟢 브라우저 AI', cls: 'ready' };
      }
      if (st.engine === 'unavailable') {
        return { text: '🟡 오프라인 패치', cls: 'fallback' };
      }
      return { text: '⚪ AI 대기', cls: '' };
    }

    function syncFaceEngineBadges() {
      const info = getFaceEngineBadgeInfo();
      ['ve-face-engine-badge', 've-track-ai-badge'].forEach((id) => {
        const el = $(id);
        if (!el) return;
        el.textContent = info.text;
        el.classList.remove('ready', 'fallback');
        if (info.cls) el.classList.add(info.cls);
      });
    }

    function getTransitionList() {
      return Render && Array.isArray(Render.TRANSITION_LIST) && Render.TRANSITION_LIST.length > 0
        ? Render.TRANSITION_LIST
        : FALLBACK_TRANSITION_LIST;
    }

    function getTransitionMeta(key) {
      const list = getTransitionList();
      return list.find((t) => t && t.key === key) || list[0] || { key: 'none', label: '없음', shortLabel: '' };
    }

    function populateTransitionSelect(selectEl, currentType) {
      if (!selectEl) return;
      const list = getTransitionList();
      if (selectEl.options.length !== list.length) {
        selectEl.innerHTML = list
          .map((t) => `<option value="${escapeHtml(t.key)}">${escapeHtml(t.label)}</option>`)
          .join('');
      }
      if (document.activeElement !== selectEl) {
        selectEl.value = currentType || 'none';
      }
    }

    // 내장 BGM/SFX 미리듣기 상태
    let presetPreviewCtx = null;
    let presetPreviewSrc = null;
    let presetPreviewId = null;

    // 내보내기 상태
    let isExporting = false;
    let exportAbortCtrl = null;
    let lastExportResult = null;
    let thumbFrameTime = 0;

    // -------------------------------------------------------------------------
    // 토스트 알림
    // -------------------------------------------------------------------------
    function showToast(message, type) {
      const box = $('ve-toast-container');
      if (!box) return;
      const el = document.createElement('div');
      el.className = `ve-toast ${type || 'info'}`;
      el.textContent = String(message || '');
      box.appendChild(el);
      setTimeout(() => {
        el.style.opacity = '0';
        el.style.transition = 'opacity 0.25s ease';
        setTimeout(() => el.remove(), 260);
      }, 3600);
    }

    // -------------------------------------------------------------------------
    // 프리뷰 소스 브리지
    // -------------------------------------------------------------------------
    function createRenderSources() {
      return {
        getMediaElement(assetId) {
          return mediaPool.getMediaElement(assetId);
        },
        getLogoImage() {
          return mediaPool.getLogoImage();
        },
        getPrevFrameCanvas(prevSegId) {
          return prevSegId && prevSegId === prevSnapshotSegmentId ? prevFrameCanvas : null;
        },
      };
    }

    function createAudioSources() {
      return {
        getTrackAudioBuffer(assetId) {
          return mediaPool.getAudioBuffer(assetId);
        },
      };
    }

    function getPreviewCanvasSize(project) {
      const aspect = (project && project.settings && project.settings.aspect) || '16:9';
      return aspect === '9:16' ? { width: 720, height: 1280 } : { width: 1280, height: 720 };
    }

    function syncPreviewCanvasDimensions(project) {
      const canvas = $('ve-preview-canvas');
      if (!canvas) return;
      const dim = getPreviewCanvasSize(project);
      if (canvas.width !== dim.width || canvas.height !== dim.height) {
        canvas.width = dim.width;
        canvas.height = dim.height;
        prevFrameCanvas.width = dim.width;
        prevFrameCanvas.height = dim.height;
        prevSnapshotSegmentId = null;
      }
    }

    function pauseAllVideos(exceptAssetId) {
      mediaPool.forEachVideo((videoEl, assetId) => {
        if (assetId === exceptAssetId) return;
        if (!videoEl.paused) {
          try { videoEl.pause(); } catch (_) {}
        }
      });
    }

    function applyVideoClipPlaybackProps(videoEl, clip, shuttleRate) {
      if (!videoEl || !clip) return;
      const baseSpeed = Number.isFinite(clip.speed) ? clip.speed : 1.0;
      const mult = Number.isFinite(shuttleRate) && shuttleRate > 0 ? shuttleRate : 1.0;
      const effectiveSpeed = clamp(baseSpeed * mult, 0.25, 4.0);
      const muted = Boolean(clip.muted) || (isPlaying && Number.isFinite(shuttleRate) && shuttleRate !== 1);
      const vol = clamp(clip.volume === undefined ? 1 : Number(clip.volume), 0, 1);

      if (Math.abs((videoEl.playbackRate || 1) - effectiveSpeed) > 0.001) {
        try { videoEl.playbackRate = effectiveSpeed; } catch (_) {}
      }
      videoEl.muted = muted;
      videoEl.volume = vol;

      // 배속 상태에서 수동 음소거 해제 시 출력(AudioBufferSourceNode.playbackRate)과 피치 동작 일치
      const preserve = effectiveSpeed === 1.0;
      if ('preservesPitch' in videoEl) videoEl.preservesPitch = preserve;
      if ('mozPreservesPitch' in videoEl) videoEl.mozPreservesPitch = preserve;
      if ('webkitPreservesPitch' in videoEl) videoEl.webkitPreservesPitch = preserve;
    }

    function buildRenderProjectWithDrag(state) {
      const hasCanvasDrag = Boolean(dragState && dragState.previewPatch);
      const hasTlDrag = Boolean(tlDragState && tlDragState.moved);
      if (!hasCanvasDrag && !hasTlDrag) return state;
      const copy = JSON.parse(JSON.stringify(state));
      if (hasCanvasDrag) {
        if (dragState.kind === 'subtitle') {
          const sub = (copy.subtitles || []).find((s) => s.id === dragState.itemId);
          if (sub) {
            sub.x = dragState.previewPatch.x;
            sub.y = dragState.previewPatch.y;
          }
        } else if (dragState.kind === 'mask-move' || dragState.kind === 'mask-resize') {
          const mask = (copy.masks || []).find((m) => m.id === dragState.itemId);
          if (mask && dragState.previewPatch.normRect) {
            upsertMaskKeyframe(mask, dragState.localTime, dragState.previewPatch.normRect);
          }
        }
      }
      if (hasTlDrag) {
        if (tlDragState.type === 'subtitle') {
          const sub = (copy.subtitles || []).find((s) => s.id === tlDragState.id);
          if (sub) {
            sub.start = tlDragState.nextStart;
            sub.end = tlDragState.nextEnd;
          }
        } else if (tlDragState.type === 'clip') {
          const clip = (copy.clips || []).find((c) => c.id === tlDragState.id);
          if (clip) {
            if (tlDragState.clipKind === 'video') {
              clip.trimStart = tlDragState.nextTrimStart;
              clip.trimEnd = tlDragState.nextTrimEnd;
              clip.duration = round3(tlDragState.nextTrimEnd - tlDragState.nextTrimStart);
            } else {
              clip.trimStart = 0;
              clip.trimEnd = tlDragState.nextDuration;
              clip.duration = tlDragState.nextDuration;
            }
          }
        } else if (tlDragState.type === 'intro') {
          if (copy.brand && copy.brand.intro) {
            copy.brand.intro.duration = tlDragState.nextDuration;
          }
        } else if (tlDragState.type === 'outro') {
          if (copy.brand && copy.brand.outro) {
            copy.brand.outro.duration = tlDragState.nextDuration;
          }
        } else if (tlDragState.type === 'mask') {
          const mask = (copy.masks || []).find((m) => m.id === tlDragState.id);
          if (mask) {
            mask.localStart = tlDragState.nextLocalStart;
            mask.localEnd = tlDragState.nextLocalEnd;
          }
        } else if (tlDragState.type === 'audio') {
          const track = (copy.audioTracks || []).find((t) => t.id === tlDragState.id);
          if (track) {
            track.start = tlDragState.nextStart;
            track.duration = tlDragState.nextDuration;
            track.loop = tlDragState.nextLoop;
          }
        }
        if (Array.isArray(tlDragState.multiPeers) && tlDragState.multiPeers.length > 0) {
          tlDragState.multiPeers.forEach((peer) => {
            if (peer.type === 'subtitle') {
              const s = (copy.subtitles || []).find((x) => x.id === peer.id);
              if (s) {
                s.start = peer.nextStart;
                s.end = peer.nextEnd;
              }
            } else if (peer.type === 'mask') {
              const m = (copy.masks || []).find((x) => x.id === peer.id);
              if (m) {
                m.localStart = peer.nextLocalStart;
                m.localEnd = peer.nextLocalEnd;
              }
            } else if (peer.type === 'audio') {
              const t = (copy.audioTracks || []).find((x) => x.id === peer.id);
              if (t) {
                t.start = peer.nextStart;
              }
            }
          });
        }
      }
      return copy;
    }

    function upsertMaskKeyframe(mask, localTime, normRect) {
      if (!Array.isArray(mask.keyframes)) mask.keyframes = [];
      const t = round3(localTime);
      const clean = {
        t,
        x: round3(clamp(normRect.x, 0, 0.97)),
        y: round3(clamp(normRect.y, 0, 0.97)),
        w: round3(clamp(normRect.w, 0.03, 1)),
        h: round3(clamp(normRect.h, 0.03, 1)),
      };
      clean.x = round3(Math.min(clean.x, 1 - clean.w));
      clean.y = round3(Math.min(clean.y, 1 - clean.h));

      const existingIdx = mask.keyframes.findIndex((kf) => Math.abs((kf.t || 0) - t) <= 0.08);
      if (existingIdx >= 0) {
        mask.keyframes[existingIdx] = clean;
      } else {
        mask.keyframes.push(clean);
      }
      mask.keyframes.sort((a, b) => a.t - b.t);
    }

    function renderPreviewFrame(seekVideos) {
      const canvas = $('ve-preview-canvas');
      if (!canvas) return;
      const ctx2d = canvas.getContext('2d');
      if (!ctx2d) return;

      const rawState = store.getState();
      const state = buildRenderProjectWithDrag(rawState);
      syncPreviewCanvasDimensions(state);

      const tl = State.computeTimeline(state);
      const emptyOverlay = $('ve-stage-empty');
      if (emptyOverlay) {
        emptyOverlay.hidden = tl.totalDuration > 0;
      }

      if (currentTime > tl.totalDuration) {
        currentTime = tl.totalDuration;
      }
      if (currentTime < 0) currentTime = 0;

      // 활성 세그먼트 파악 및 비디오 시크/동기화
      let activeSeg = null;
      for (let i = 0; i < tl.segments.length; i += 1) {
        const s = tl.segments[i];
        const isLast = i === tl.segments.length - 1;
        if (currentTime >= s.start && (isLast ? currentTime <= s.end : currentTime < s.end)) {
          activeSeg = s;
          break;
        }
      }

      if (activeSeg && lastSegmentId && activeSeg.id !== lastSegmentId && prevFrameCtx) {
        prevFrameCtx.clearRect(0, 0, prevFrameCanvas.width, prevFrameCanvas.height);
        prevFrameCtx.drawImage(canvas, 0, 0, prevFrameCanvas.width, prevFrameCanvas.height);
        prevSnapshotSegmentId = lastSegmentId;
      }
      if (activeSeg) lastSegmentId = activeSeg.id;

      const shuttleRate = shuttle ? shuttle.getState().rate : (isPlaying ? 1 : 0);

      if (activeSeg && activeSeg.kind === 'clip') {
        const clip = (state.clips || []).find((c) => c.id === activeSeg.clipId);
        if (clip && clip.kind === 'video') {
          const videoEl = mediaPool.getMediaElement(clip.assetId);
          pauseAllVideos(clip.assetId);
          if (videoEl && !(trackingSession && trackingSession.active && trackingSession.clipId === clip.id)) {
            applyVideoClipPlaybackProps(videoEl, clip, shuttleRate);
            const trimStart = Number.isFinite(clip.trimStart) ? clip.trimStart : 0;
            const trimEnd = Number.isFinite(clip.trimEnd) ? clip.trimEnd : trimStart + (clip.duration || activeSeg.duration);
            const localTime = clamp(trimStart + (currentTime - activeSeg.start) * (activeSeg.speed || 1), 0, trimEnd);
            if (isPlaying && shuttleRate > 0) {
              if (Math.abs((videoEl.currentTime || 0) - localTime) > 0.3) {
                try { videoEl.currentTime = localTime; } catch (_) {}
              }
              if (videoEl.paused) {
                videoEl.play().catch(() => {});
              }
            } else if (isPlaying && shuttleRate < 0) {
              // 역방향 셔틀 중에는 비디오를 일시정지한 채 프레임 단위로 시크
              if (!videoEl.paused) {
                try { videoEl.pause(); } catch (_) {}
              }
              if (Math.abs((videoEl.currentTime || 0) - localTime) > 0.04) {
                try { videoEl.currentTime = localTime; } catch (_) {}
              }
            } else if (seekVideos) {
              if (!videoEl.paused) {
                try { videoEl.pause(); } catch (_) {}
              }
              if (Math.abs((videoEl.currentTime || 0) - localTime) > 0.04) {
                const onSeeked = () => renderPreviewFrame(false);
                videoEl.addEventListener('seeked', onSeeked, { once: true });
                try { videoEl.currentTime = localTime; } catch (_) {}
              }
            }
          }
        } else {
          pauseAllVideos(null);
        }
      } else {
        pauseAllVideos(null);
      }

      const selectedMaskIds = new Set(
        selectedItems.filter((it) => it.type === 'mask').map((it) => it.id)
      );
      const selectedSubtitleIds = new Set(
        selectedItems.filter((it) => it.type === 'subtitle').map((it) => it.id)
      );
      lastRenderMeta = Render.renderFrame(ctx2d, state, currentTime, createRenderSources(), {
        showOverlayHandles: true,
        selectedMaskId: selection.type === 'mask' ? selection.id : null,
        selectedMaskIds,
        selectedSubtitleId: selection.type === 'subtitle' ? selection.id : null,
        selectedSubtitleIds,
        snapGuide: activeSnapGuide,
      });

      // 얼굴 자동 감지 후보 박스 오버레이
      if (detectedFaces && detectedFaces.faces && detectedFaces.faces.length > 0) {
        if (lastRenderMeta.activeClip && lastRenderMeta.activeClip.id === detectedFaces.clipId) {
          const proj = computeMaskDrawRectForActiveClip(state);
          if (proj) {
            const rects = [];
            const placedBadges = [];
            ctx2d.save();
            detectedFaces.faces.forEach((face) => {
              const r = State.projectMaskToCanvas(face, proj.maskDrawRect, proj.srcW, proj.srcH);
              if (!r || r.w <= 0 || r.h <= 0) return;
              rects.push({ face, rect: r });
              ctx2d.strokeStyle = '#fbbf24';
              ctx2d.lineWidth = 3;
              ctx2d.setLineDash([8, 5]);
              ctx2d.strokeRect(r.x, r.y, r.w, r.h);
              ctx2d.setLineDash([]);
              ctx2d.fillStyle = 'rgba(251, 191, 36, 0.16)';
              ctx2d.fillRect(r.x, r.y, r.w, r.h);
              // 번호 배지 (#1, #2...) — 겹치는 얼굴 배지가 서로 가리지 않도록 위치 자동 회피
              const tag = `#${face.num}`;
              ctx2d.font = '700 18px Pretendard, sans-serif';
              const tw = ctx2d.measureText(tag).width + 14;
              const th = 26;
              let tx = clamp(r.x, 4, canvas.width - tw - 4);
              let ty = r.y >= th + 4 ? r.y - th - 4 : r.y + 4;
              for (let tries = 0; tries < 4; tries += 1) {
                const collides = placedBadges.some(
                  (b) => tx < b.x + b.w + 2 && tx + tw + 2 > b.x && ty < b.y + b.h + 2 && ty + th + 2 > b.y
                );
                if (!collides) break;
                tx = clamp(tx + tw + 6, 4, canvas.width - tw - 4);
              }
              placedBadges.push({ x: tx, y: ty, w: tw, h: th });
              ctx2d.fillStyle = '#b85a17';
              ctx2d.fillRect(tx, ty, tw, th);
              ctx2d.fillStyle = '#ffffff';
              ctx2d.textBaseline = 'middle';
              ctx2d.fillText(tag, tx + 7, ty + th / 2);
            });
            ctx2d.restore();
            detectedFaces.canvasRects = rects;
          }
        } else {
          detectedFaces.canvasRects = [];
        }
      }

      // 마스크 자동 추적 실시간 박스 오버레이
      if (trackingSession && trackingSession.active && trackingSession.liveRect && lastRenderMeta.activeClip && lastRenderMeta.activeClip.id === trackingSession.clipId) {
        const proj = computeMaskDrawRectForActiveClip(state);
        if (proj) {
          const r = State.projectMaskToCanvas(trackingSession.liveRect, proj.maskDrawRect, proj.srcW, proj.srcH);
          if (r && r.w > 0 && r.h > 0) {
            ctx2d.save();
            ctx2d.strokeStyle = '#10b981';
            ctx2d.lineWidth = 3;
            ctx2d.setLineDash([6, 4]);
            ctx2d.strokeRect(r.x, r.y, r.w, r.h);
            ctx2d.setLineDash([]);
            ctx2d.fillStyle = 'rgba(16, 185, 129, 0.16)';
            ctx2d.fillRect(r.x, r.y, r.w, r.h);
            const label = `🎯 추적 중 ${trackingSession.percent || 0}%`;
            ctx2d.font = '700 16px Pretendard, sans-serif';
            const lw = ctx2d.measureText(label).width + 14;
            const lh = 24;
            const lx = clamp(r.x, 4, canvas.width - lw - 4);
            const ly = r.y >= lh + 4 ? r.y - lh - 4 : r.y + 4;
            ctx2d.fillStyle = '#059669';
            ctx2d.fillRect(lx, ly, lw, lh);
            ctx2d.fillStyle = '#ffffff';
            ctx2d.textBaseline = 'middle';
            ctx2d.fillText(label, lx + 7, ly + lh / 2);
            ctx2d.restore();
          }
        }
      }

      updateTimeAndPlayhead(tl.totalDuration);
    }

    function updateTimeAndPlayhead(totalDuration) {
      const timeDisp = $('ve-time-display');
      if (timeDisp) {
        timeDisp.textContent = `${formatTime(currentTime)} / ${formatTime(totalDuration)}`;
      }
      const playhead = $('ve-playhead');
      if (playhead) {
        playhead.style.left = `${Math.round(currentTime * pxPerSec)}px`;
      }
      const ruler = $('ve-timeline-ruler');
      if (ruler) {
        ruler.setAttribute('aria-valuemax', String(Math.max(1, Math.round(totalDuration))));
        ruler.setAttribute('aria-valuenow', String(Math.round(currentTime)));
      }
    }

    // -------------------------------------------------------------------------
    // 재생 루프 (J/K/L 셔틀 통합)
    // -------------------------------------------------------------------------
    function updatePlayButtonLabel() {
      const btn = $('ve-btn-play');
      if (!btn) return;
      if (!isPlaying) {
        btn.textContent = '▶ 재생';
        return;
      }
      const rate = shuttle ? shuttle.getState().rate : 1;
      if (rate === 1) {
        btn.textContent = '⏸ 일시정지';
      } else if (rate > 0) {
        btn.textContent = `⏸ 일시정지 (${rate}x)`;
      } else if (rate < 0) {
        btn.textContent = `⏸ 역재생 (${Math.abs(rate)}x)`;
      } else {
        btn.textContent = '▶ 재생';
      }
    }

    function stopPlayback() {
      clearTimeout(trPreviewTimer);
      trPreviewTimer = 0;
      isPlaying = false;
      if (shuttle) shuttle.pause();
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      pauseAllVideos(null);
      if (audioController) audioController.stop();
      updatePlayButtonLabel();
    }

    function startPlayback(fromShuttle) {
      const state = store.getState();
      const tl = State.computeTimeline(state);
      if (tl.totalDuration <= 0) {
        if (shuttle) shuttle.pause();
        showToast('재생할 클립이나 인트로/아웃트로가 없습니다.', 'warn');
        return;
      }
      if (shuttle && !fromShuttle) {
        shuttle.syncExternalPlayState(true);
      }
      const rate = shuttle ? shuttle.getState().rate : 1;
      if (rate === 0) {
        stopPlayback();
        return;
      }
      if (rate > 0 && currentTime >= tl.totalDuration - 0.05) {
        currentTime = 0;
      }
      if (rate < 0 && currentTime <= 0.02) {
        stopPlayback();
        showToast('이미 타임라인의 처음 위치입니다.', 'info');
        return;
      }
      stopPresetPreview();
      isPlaying = true;
      lastFrameTs = performance.now();
      updatePlayButtonLabel();

      if (audioController) {
        if (rate === 1) {
          audioController.start(state, currentTime, createAudioSources()).catch(() => {});
        } else {
          audioController.stop();
        }
      }

      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }

      const tick = (now) => {
        if (!isPlaying) return;
        const dt = Math.min(0.1, Math.max(0, (now - lastFrameTs) / 1000));
        lastFrameTs = now;
        const curState = store.getState();
        const curTl = State.computeTimeline(curState);
        if (shuttle) {
          const stepRes = shuttle.step(dt, currentTime, curTl.totalDuration);
          currentTime = stepRes.time;
          if (stepRes.stopped) {
            stopPlayback();
            renderPreviewFrame(true);
            return;
          }
          renderPreviewFrame(false);
          if (audioController && stepRes.rate === 1) {
            audioController.sync(curState, currentTime, true, createAudioSources()).catch(() => {});
          }
        } else {
          currentTime += dt;
          if (currentTime >= curTl.totalDuration) {
            currentTime = curTl.totalDuration;
            stopPlayback();
            renderPreviewFrame(true);
            return;
          }
          renderPreviewFrame(false);
          if (audioController) {
            audioController.sync(curState, currentTime, true, createAudioSources()).catch(() => {});
          }
        }
        rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);
    }

    function handleShuttleAction(dir) {
      if (!shuttle) return;
      if (dir === 'pause') {
        stopPlayback();
        return;
      }
      const st = dir === 'forward' ? shuttle.forward() : shuttle.reverse();
      if (!isPlaying) {
        startPlayback(true);
      } else {
        updatePlayButtonLabel();
        if (audioController) {
          if (st.rate === 1) {
            audioController.start(store.getState(), currentTime, createAudioSources()).catch(() => {});
          } else {
            audioController.stop();
          }
        }
      }
      if (st.rate !== 1 && st.rate !== 0) {
        showToast(`셔틀: ${st.label}`, 'info');
      }
    }

    function setCurrentTime(t) {
      const tl = State.computeTimeline(store.getState());
      currentTime = clamp(Number(t) || 0, 0, tl.totalDuration);
      if (isPlaying) {
        const state = store.getState();
        const rate = shuttle ? shuttle.getState().rate : 1;
        if (audioController && rate === 1) {
          audioController.start(state, currentTime, createAudioSources()).catch(() => {});
        }
      }
      renderPreviewFrame(true);
    }

    // -------------------------------------------------------------------------
    // 내장 BGM/SFX 미리듣기
    // -------------------------------------------------------------------------
    function stopPresetPreview() {
      if (presetPreviewSrc) {
        try { presetPreviewSrc.stop(0); } catch (_) {}
        try { presetPreviewSrc.disconnect(); } catch (_) {}
        presetPreviewSrc = null;
      }
      presetPreviewId = null;
      renderAudioPresets();
    }

    function togglePresetPreview(presetId, defaultDuration) {
      if (presetPreviewId === presetId) {
        stopPresetPreview();
        return;
      }
      stopPresetPreview();
      const AudioCtx = root.AudioContext || root.webkitAudioContext;
      if (typeof AudioCtx !== 'function') {
        showToast('이 브라우저에서는 Web Audio 미리듣기를 지원하지 않습니다.', 'warn');
        return;
      }
      try {
        if (!presetPreviewCtx) presetPreviewCtx = new AudioCtx();
        if (presetPreviewCtx.state === 'suspended') {
          presetPreviewCtx.resume().catch(() => {});
        }
        const dur = Math.min(4.0, Math.max(0.3, Number(defaultDuration) || 3.0));
        const pcm = Audio.synthesizePresetPcm(presetId, dur, presetPreviewCtx.sampleRate || 48000);
        const buf = Audio.pcmToAudioBuffer(presetPreviewCtx, pcm);
        const src = presetPreviewCtx.createBufferSource();
        src.buffer = buf;
        src.connect(presetPreviewCtx.destination);
        src.onended = () => {
          if (presetPreviewId === presetId) {
            presetPreviewSrc = null;
            presetPreviewId = null;
            renderAudioPresets();
          }
        };
        presetPreviewSrc = src;
        presetPreviewId = presetId;
        src.start(0);
        renderAudioPresets();
      } catch (err) {
        showToast(`미리듣기 재생 오류: ${err && err.message ? err.message : String(err)}`, 'error');
      }
    }

    // -------------------------------------------------------------------------
    // 단일 · 다중 선택 & 삭제 헬퍼
    // -------------------------------------------------------------------------
    function isItemSelected(type, id) {
      if (!type || !id) return false;
      return selectedItems.some((it) => it.type === type && it.id === id);
    }

    function applySelectionState(items, skipRender) {
      const seen = new Set();
      const cleaned = [];
      (Array.isArray(items) ? items : []).forEach((it) => {
        if (!it || !it.type || !it.id) return;
        const key = `${it.type}:${it.id}`;
        if (seen.has(key)) return;
        seen.add(key);
        cleaned.push({ type: it.type, id: it.id });
      });
      selectedItems = cleaned;
      selection = cleaned.length > 0
        ? { type: cleaned[cleaned.length - 1].type, id: cleaned[cleaned.length - 1].id }
        : { type: null, id: null };
      if (!skipRender) {
        renderInspector();
        renderTimeline();
        renderLeftLists();
        renderPreviewFrame(false);
      }
    }

    function selectItem(type, id) {
      applySelectionState(type && id ? [{ type, id }] : []);
    }

    function toggleSelectItem(type, id) {
      if (!type || !id) return;
      if (isItemSelected(type, id)) {
        applySelectionState(selectedItems.filter((it) => !(it.type === type && it.id === id)));
      } else {
        applySelectionState(selectedItems.concat([{ type, id }]));
      }
    }

    function selectRangeItems(type, id, orderedIds) {
      if (!type || !id) return;
      const list = Array.isArray(orderedIds) ? orderedIds : [];
      const anchor = selection && selection.type === type && selection.id ? selection.id : null;
      const fromIdx = anchor ? list.indexOf(anchor) : -1;
      const toIdx = list.indexOf(id);
      if (fromIdx < 0 || toIdx < 0) {
        selectItem(type, id);
        return;
      }
      const lo = Math.min(fromIdx, toIdx);
      const hi = Math.max(fromIdx, toIdx);
      const range = [];
      for (let i = lo; i <= hi; i += 1) {
        range.push({ type, id: list[i] });
      }
      // 클릭한 id를 마지막(주 선택)으로 두어 인스펙터·Shift 앵커 유지
      const withoutClicked = range.filter((it) => it.id !== id);
      withoutClicked.push({ type, id });
      applySelectionState(withoutClicked);
    }

    function clearSelection() {
      if (selectedItems.length === 0 && !selection.type) return;
      applySelectionState([]);
    }

    function getOrderedIdsForType(state, type) {
      if (type === 'clip') return (state.clips || []).map((c) => c.id);
      if (type === 'subtitle') return (state.subtitles || []).map((s) => s.id);
      if (type === 'mask') return (state.masks || []).map((m) => m.id);
      if (type === 'audio') return (state.audioTracks || []).map((t) => t.id);
      return [];
    }

    function selectAllItems() {
      const state = store.getState();
      const allByType = {
        clip: (state.clips || []).map((c) => ({ type: 'clip', id: c.id })),
        subtitle: (state.subtitles || []).map((s) => ({ type: 'subtitle', id: s.id })),
        mask: (state.masks || []).map((m) => ({ type: 'mask', id: m.id })),
        audio: (state.audioTracks || []).map((t) => ({ type: 'audio', id: t.id })),
      };
      const allCombined = [].concat(allByType.clip, allByType.subtitle, allByType.mask, allByType.audio);
      if (allCombined.length === 0) {
        showToast('선택할 타임라인 항목이 없습니다.', 'info');
        return;
      }

      // 특정 트랙 항목을 선택 중이고 아직 그 트랙 전체가 아니면 먼저 그 트랙 전체 선택, 이미 전체면 전체 타임라인 선택
      if (selection.type && allByType[selection.type] && allByType[selection.type].length > 0) {
        const sameTypeCount = selectedItems.filter((it) => it.type === selection.type).length;
        const onlyThatType = selectedItems.every((it) => it.type === selection.type);
        if (!onlyThatType || sameTypeCount < allByType[selection.type].length) {
          applySelectionState(allByType[selection.type]);
          showToast(`${SPLIT_TYPE_LABELS[selection.type] || selection.type} ${allByType[selection.type].length}개를 모두 선택했습니다.`, 'info');
          return;
        }
      }

      applySelectionState(allCombined);
      showToast(`타임라인 전체 항목 ${allCombined.length}개를 선택했습니다.`, 'info');
    }

    function validateSelection(state) {
      if (selectedItems.length === 0 && selection.type && selection.id) {
        selectedItems = [{ type: selection.type, id: selection.id }];
      }
      if (selectedItems.length === 0) {
        selection = { type: null, id: null };
        return;
      }
      const clipIds = new Set((state.clips || []).map((c) => c.id));
      const subIds = new Set((state.subtitles || []).map((s) => s.id));
      const maskIds = new Set((state.masks || []).map((m) => m.id));
      const audIds = new Set((state.audioTracks || []).map((t) => t.id));
      const valid = selectedItems.filter((it) => {
        if (it.type === 'clip') return clipIds.has(it.id);
        if (it.type === 'subtitle') return subIds.has(it.id);
        if (it.type === 'mask') return maskIds.has(it.id);
        if (it.type === 'audio') return audIds.has(it.id);
        return false;
      });
      selectedItems = valid;
      selection = valid.length > 0
        ? { type: valid[valid.length - 1].type, id: valid[valid.length - 1].id }
        : { type: null, id: null };
    }

    function deleteSelectedItem() {
      if (selectedItems.length === 0) {
        showToast('삭제할 항목을 먼저 타임라인이나 목록에서 선택해 주세요.', 'warn');
        return;
      }
      const targets = selectedItems.slice();
      if (Shortcuts && typeof Shortcuts.deleteSelectedItems === 'function') {
        const res = Shortcuts.deleteSelectedItems(store.getState(), targets);
        if (res.deletedCount > 0) {
          selectedItems = [];
          selection = { type: null, id: null };
          store.dispatch(() => res.project);
          showToast(res.message, 'ok');
        }
        return;
      }
      const { type, id } = selection;
      store.dispatch((draft) => {
        if (type === 'clip') {
          draft.clips = (draft.clips || []).filter((c) => c.id !== id);
          draft.masks = (draft.masks || []).filter((m) => m.clipId !== id);
        } else if (type === 'subtitle') {
          draft.subtitles = (draft.subtitles || []).filter((s) => s.id !== id);
        } else if (type === 'mask') {
          draft.masks = (draft.masks || []).filter((m) => m.id !== id);
        } else if (type === 'audio') {
          draft.audioTracks = (draft.audioTracks || []).filter((t) => t.id !== id);
        }
      });
      selectedItems = [];
      selection = { type: null, id: null };
      showToast('선택한 항목을 삭제했습니다.', 'ok');
    }

    function switchLeftTab(target) {
      if (!target) return;
      document.querySelectorAll('.ve-tab-btn[data-tab]').forEach((b) => {
        const active = b.dataset.tab === target;
        b.classList.toggle('active', active);
        b.setAttribute('aria-selected', String(active));
      });
      document.querySelectorAll('.ve-tab-pane').forEach((pane) => {
        const active = pane.id === `ve-tab-${target}`;
        pane.classList.toggle('active', active);
        pane.hidden = !active;
      });
    }

    const SPLIT_TYPE_LABELS = {
      clip: '클립',
      subtitle: '자막',
      mask: '가림 영역',
      audio: '오디오',
    };

    function syncTransportSplitMergeButtons(state) {
      const splitBtn = $('ve-btn-split');
      const mergeBtn = $('ve-btn-merge');
      const type = selection && selection.type;

      const splitLabels = {
        clip: '✂ 클립 분할',
        subtitle: '✂ 자막 분할',
        mask: '✂ 가림 분할',
        audio: '✂ 오디오 분할',
      };
      const mergeLabels = {
        clip: '🔗 클립 합치기',
        subtitle: '🔗 자막 합치기',
        mask: '🔗 가림 합치기',
        audio: '🔗 오디오 합치기',
      };

      if (splitBtn) {
        splitBtn.textContent = (type && splitLabels[type]) || '✂ 분할';
        splitBtn.title = type && SPLIT_TYPE_LABELS[type]
          ? `현재 재생 위치에서 선택한 ${SPLIT_TYPE_LABELS[type]} 분할 (S)`
          : '현재 재생 위치에서 클립 분할 (S)';
      }

      if (mergeBtn) {
        if (selectedItems.length > 1) {
          const check =
            Shortcuts && typeof Shortcuts.canMergeSelectedItems === 'function'
              ? Shortcuts.canMergeSelectedItems(state, selectedItems)
              : { ok: false, reason: '' };
          mergeBtn.textContent = check.ok ? `🔗 ${check.count}개 합치기` : '🔗 합치기';
          mergeBtn.disabled = !check.ok;
          mergeBtn.title = check.ok
            ? `선택한 ${SPLIT_TYPE_LABELS[check.type] || '항목'} ${check.count}개를 하나로 합치기 (G)`
            : check.reason || '같은 종류의 항목 2개 이상 선택 시 합치기 가능 (G)';
        } else {
          mergeBtn.textContent = (type && mergeLabels[type]) || '🔗 합치기';
          const cand =
            Shortcuts && typeof Shortcuts.findMergeCandidate === 'function'
              ? Shortcuts.findMergeCandidate(state, selection)
              : null;
          mergeBtn.disabled = !cand;
          if (cand) {
            const dirLabel = cand.direction === 'prev' ? '이전' : '다음';
            mergeBtn.title = `${dirLabel} 인접 ${SPLIT_TYPE_LABELS[type] || '항목'}과 합치기 (G)`;
          } else {
            mergeBtn.title = '분할된 인접 항목 합치기 (G)';
          }
        }
      }
    }

    function splitActiveClipAtCurrentTime(explicitType, explicitId) {
      const state = store.getState();
      const targetSel =
        explicitType && explicitId ? { type: explicitType, id: explicitId } : selection;

      if (
        Shortcuts &&
        typeof Shortcuts.resolveSplitTarget === 'function' &&
        typeof Shortcuts.splitItem === 'function'
      ) {
        const target = Shortcuts.resolveSplitTarget(state, targetSel, currentTime);
        if (!target) {
          showToast('현재 재생 위치에서 분할할 수 있는 클립이 없습니다. 클립 구간 안에 재생 헤드를 두세요.', 'warn');
          return;
        }
        if (target.inRange === false) {
          const label = SPLIT_TYPE_LABELS[target.kind] || '항목';
          showToast(`선택한 ${label}의 시작/끝에서 0.1초 이상 떨어진 위치에 재생 헤드를 두고 분할하세요.`, 'warn');
          return;
        }

        const res = Shortcuts.splitItem(state, target.kind, target.id, currentTime, makeId);
        if (!res || !res.changed) {
          showToast(
            (res && res.message) || '시작/끝에서 0.1초 이상 떨어진 지점에서 분할할 수 있습니다.',
            'warn'
          );
          return;
        }
        store.dispatch(() => res.project);
        if (res.kind && (res.rightId || res.leftId)) {
          selectItem(res.kind, res.rightId || res.leftId);
        }
        showToast(res.message || '현재 위치에서 분할했습니다.', 'ok');
        return;
      }

      const tl = State.computeTimeline(state);
      let seg = null;
      for (let i = 0; i < tl.segments.length; i += 1) {
        const s = tl.segments[i];
        if (s.kind === 'clip' && currentTime > s.start + 0.1 && currentTime < s.end - 0.1) {
          seg = s;
          break;
        }
      }
      if (!seg) {
        showToast('클립의 시작/끝에서 0.1초 이상 떨어진 지점에 재생 헤드를 두고 분할하세요.', 'warn');
        return;
      }
      store.dispatch((draft) => State.splitClip(draft, seg.clipId, currentTime));
      showToast('현재 위치에서 클립을 분할했습니다.', 'ok');
    }

    function mergeSelectedItem(explicitType, explicitId) {
      const state = store.getState();
      if (!explicitType && !explicitId && selectedItems.length > 1) {
        if (!Shortcuts || typeof Shortcuts.mergeSelectedItems !== 'function') {
          showToast('합치기 모듈이 로드되지 않았습니다.', 'warn');
          return;
        }
        const res = Shortcuts.mergeSelectedItems(state, selectedItems);
        if (!res || !res.changed) {
          showToast((res && res.message) || '선택한 항목들을 합칠 수 없습니다.', 'warn');
          return;
        }
        store.dispatch(() => res.project);
        if (res.kind && res.mergedId) {
          selectItem(res.kind, res.mergedId);
        }
        showToast(res.message || '선택한 항목을 하나로 합쳤습니다.', 'ok');
        return;
      }

      const targetType = explicitType || (selection && selection.type);
      const targetId = explicitId || (selection && selection.id);
      if (!targetType || !targetId) {
        showToast('합칠 항목을 타임라인이나 목록에서 먼저 선택해 주세요.', 'warn');
        return;
      }
      if (!Shortcuts || typeof Shortcuts.mergeAdjacentItem !== 'function') {
        showToast('합치기 모듈이 로드되지 않았습니다.', 'warn');
        return;
      }
      const res = Shortcuts.mergeAdjacentItem(state, targetType, targetId);
      if (!res || !res.changed) {
        showToast((res && res.message) || '합칠 수 있는 인접 항목이 없습니다.', 'warn');
        return;
      }
      store.dispatch(() => res.project);
      if (res.kind && res.mergedId) {
        selectItem(res.kind, res.mergedId);
      }
      showToast(res.message || '인접 항목을 하나로 합쳤습니다.', 'ok');
    }

    function duplicateSelectedItem() {
      if (selectedItems.length === 0) {
        showToast('복제할 항목을 먼저 선택해 주세요.', 'warn');
        return;
      }
      if (selectedItems.length > 1) {
        const targets = selectedItems.slice();
        const created = [];
        store.dispatch((draft) => {
          targets.forEach(({ type, id }) => {
            if (type === 'subtitle') {
              const orig = (draft.subtitles || []).find((s) => s.id === id);
              if (!orig) return;
              const newId = makeId('sub');
              const span = Math.max(0.1, (Number(orig.end) || 1) - (Number(orig.start) || 0));
              const cloned = JSON.parse(JSON.stringify(orig));
              cloned.id = newId;
              cloned.start = round3((Number(orig.end) || 0) + 0.1);
              cloned.end = round3(cloned.start + span);
              draft.subtitles.push(cloned);
              created.push({ type: 'subtitle', id: newId });
            } else if (type === 'mask') {
              const orig = (draft.masks || []).find((m) => m.id === id);
              if (!orig) return;
              const newId = makeId('msk');
              const cloned = JSON.parse(JSON.stringify(orig));
              cloned.id = newId;
              cloned.keyframes = (cloned.keyframes || []).map((kf) => ({
                t: kf.t,
                x: round3(clamp((kf.x || 0) + 0.03, 0, Math.max(0, 1 - (kf.w || 0.2)))),
                y: round3(clamp((kf.y || 0) + 0.03, 0, Math.max(0, 1 - (kf.h || 0.2)))),
                w: kf.w,
                h: kf.h,
              }));
              draft.masks.push(cloned);
              created.push({ type: 'mask', id: newId });
            } else if (type === 'audio') {
              const orig = (draft.audioTracks || []).find((t) => t.id === id);
              if (!orig) return;
              const newId = makeId('aud');
              const cloned = JSON.parse(JSON.stringify(orig));
              cloned.id = newId;
              cloned.start = round3((Number(orig.start) || 0) + 0.5);
              draft.audioTracks.push(cloned);
              created.push({ type: 'audio', id: newId });
            } else if (type === 'clip') {
              const idx = (draft.clips || []).findIndex((c) => c.id === id);
              if (idx < 0) return;
              const newId = makeId('clp');
              const cloned = JSON.parse(JSON.stringify(draft.clips[idx]));
              cloned.id = newId;
              draft.clips.splice(idx + 1, 0, cloned);
              created.push({ type: 'clip', id: newId });
            }
          });
        });
        if (created.length > 0) {
          applySelectionState(created);
          showToast(`선택한 항목 ${created.length}개를 일괄 복제했습니다.`, 'ok');
        }
        return;
      }
      const { type, id } = selection;
      if (type === 'subtitle' && Subtitles && typeof Subtitles.duplicateSubtitle === 'function') {
        let dupRes = null;
        store.dispatch((draft) => {
          const res = Subtitles.duplicateSubtitle(draft, id, { makeId });
          dupRes = res;
          return res.project;
        });
        if (dupRes && dupRes.newId) {
          selectItem('subtitle', dupRes.newId);
          showToast('선택한 자막을 복제했습니다.', 'ok');
        }
        return;
      }
      if (type === 'mask') {
        let newId = null;
        store.dispatch((draft) => {
          const orig = (draft.masks || []).find((m) => m.id === id);
          if (!orig) return;
          newId = makeId('msk');
          const cloned = JSON.parse(JSON.stringify(orig));
          cloned.id = newId;
          cloned.keyframes = (cloned.keyframes || []).map((kf) => ({
            t: kf.t,
            x: round3(clamp((kf.x || 0) + 0.03, 0, Math.max(0, 1 - (kf.w || 0.2)))),
            y: round3(clamp((kf.y || 0) + 0.03, 0, Math.max(0, 1 - (kf.h || 0.2)))),
            w: kf.w,
            h: kf.h,
          }));
          draft.masks.push(cloned);
        });
        if (newId) {
          selectItem('mask', newId);
          showToast('선택한 초상권 가림 영역을 복제했습니다.', 'ok');
        }
        return;
      }
      if (type === 'audio') {
        let newId = null;
        store.dispatch((draft) => {
          const orig = (draft.audioTracks || []).find((t) => t.id === id);
          if (!orig) return;
          newId = makeId('aud');
          const cloned = JSON.parse(JSON.stringify(orig));
          cloned.id = newId;
          cloned.start = round3((Number(orig.start) || 0) + 0.5);
          draft.audioTracks.push(cloned);
        });
        if (newId) {
          selectItem('audio', newId);
          showToast('선택한 오디오 트랙을 복제했습니다.', 'ok');
        }
        return;
      }
      if (type === 'clip') {
        let newId = null;
        store.dispatch((draft) => {
          const idx = (draft.clips || []).findIndex((c) => c.id === id);
          if (idx < 0) return;
          newId = makeId('clp');
          const cloned = JSON.parse(JSON.stringify(draft.clips[idx]));
          cloned.id = newId;
          draft.clips.splice(idx + 1, 0, cloned);
        });
        if (newId) {
          selectItem('clip', newId);
          showToast('선택한 클립을 복제했습니다.', 'ok');
        }
      }
    }

    function recordMaskKeyframeAtCurrentTime(maskId) {
      const state = store.getState();
      const mask = (state.masks || []).find((m) => m.id === maskId);
      if (!mask) return false;
      const tl = State.computeTimeline(state);
      const seg = tl.segments.find((s) => s.kind === 'clip' && s.clipId === mask.clipId);
      const clip = (state.clips || []).find((c) => c.id === mask.clipId);
      if (!seg || !clip) return false;
      const trimStart = Number.isFinite(clip.trimStart) ? clip.trimStart : 0;
      const localTime = clamp(trimStart + (currentTime - seg.start) * (seg.speed || 1), mask.localStart, mask.localEnd);
      const evaluated = State.evaluateMaskAt(mask, localTime) || (mask.keyframes && mask.keyframes[0]) || { x: 0.38, y: 0.28, w: 0.24, h: 0.24 };
      store.dispatch((draft) => {
        const m = (draft.masks || []).find((x) => x.id === maskId);
        if (m) upsertMaskKeyframe(m, localTime, evaluated);
      });
      showToast(`${round3(localTime).toFixed(2)}초 지점에 키프레임을 기록했습니다.`, 'ok');
      return true;
    }

    function getActiveClipContextAtCurrentTime() {
      const state = store.getState();
      const tl = State.computeTimeline(state);
      let activeSeg = null;
      for (let i = 0; i < tl.segments.length; i += 1) {
        const s = tl.segments[i];
        const isLast = i === tl.segments.length - 1;
        if (currentTime >= s.start && (isLast ? currentTime <= s.end : currentTime < s.end)) {
          activeSeg = s;
          break;
        }
      }
      if (!activeSeg || activeSeg.kind !== 'clip') return null;
      const clip = (state.clips || []).find((c) => c.id === activeSeg.clipId);
      if (!clip) return null;
      const trimStart = Number.isFinite(clip.trimStart) ? clip.trimStart : 0;
      const trimEnd = Number.isFinite(clip.trimEnd) ? clip.trimEnd : trimStart + (clip.duration || activeSeg.duration);
      const localTime = clamp(trimStart + (currentTime - activeSeg.start) * (activeSeg.speed || 1), trimStart, trimEnd);
      const mediaEl = mediaPool.getMediaElement(clip.assetId);
      return { seg: activeSeg, clip, trimStart, trimEnd, localTime, mediaEl };
    }

    function updateFaceDetectBar() {
      const bar = $('ve-face-detect-bar');
      const meta = $('ve-face-detect-meta');
      if (!bar) return;
      if (!detectedFaces || !detectedFaces.faces || detectedFaces.faces.length === 0) {
        bar.hidden = true;
        return;
      }
      bar.hidden = false;
      if (meta) {
        meta.textContent = `얼굴 ${detectedFaces.faces.length}명 감지됨 (화면 클릭 또는 전체 추가)`;
      }
    }

    function clearDetectedFaces() {
      detectedFaces = null;
      updateFaceDetectBar();
      renderPreviewFrame(false);
    }

    function addMaskForDetectedFace(face, clipId, localTime) {
      const state = store.getState();
      const clip = (state.clips || []).find((c) => c.id === clipId);
      if (!clip) return null;
      const trimStart = Number.isFinite(clip.trimStart) ? clip.trimStart : 0;
      const trimEnd = Number.isFinite(clip.trimEnd) ? clip.trimEnd : trimStart + (clip.duration || 4);
      const maskId = makeId('msk');
      store.dispatch((draft) => {
        draft.masks.push({
          id: maskId,
          clipId: clip.id,
          mode: 'mosaic',
          shape: 'ellipse',
          strength: 16,
          sticker: '😊',
          localStart: round3(trimStart),
          localEnd: round3(trimEnd),
          keyframes: [
            {
              t: round3(clamp(localTime, trimStart, trimEnd)),
              x: round3(face.x),
              y: round3(face.y),
              w: round3(face.w),
              h: round3(face.h),
            },
          ],
        });
      });
      return maskId;
    }

    async function runFaceDetection() {
      if (!Tracker || typeof Tracker.detectFacesInSource !== 'function') {
        showToast('얼굴 감지 모듈이 로드되지 않았습니다.', 'warn');
        return;
      }
      const active = getActiveClipContextAtCurrentTime();
      if (!active || !active.mediaEl) {
        showToast('얼굴 자동 찾기는 영상 또는 사진 클립 구간 위에서만 실행할 수 있습니다.', 'warn');
        return;
      }
      stopPlayback();
      const btn = $('ve-detect-faces-btn');
      if (btn) {
        btn.disabled = true;
        btn.textContent = '🔍 얼굴 찾는 중...';
      }
      try {
        const tiledEl = $('ve-face-tiled-scan');
        const useTiled = tiledEl ? Boolean(tiledEl.checked) : false;
        const leftTargetEl = $('ve-face-target-mode');
        const targetMode = (leftTargetEl && leftTargetEl.value === 'head') || faceAssistPrefs.targetMode === 'head' ? 'head' : 'face';
        syncTargetModeSelects(targetMode);
        const res = await Tracker.detectFacesInSource(active.mediaEl, {
          sensitivity: faceAssistPrefs.sensitivity,
          paddingRatio: faceAssistPrefs.padding,
          targetMode,
          tiled: useTiled,
          retryInit: true,
        });
        syncFaceEngineBadges();
        if (res.engine === 'unavailable') {
          clearDetectedFaces();
          showToast('오프라인 환경이거나 브라우저 얼굴 감지가 비활성화되어 있습니다. 수동 모자이크 배치 후 우측의 자동 따라가기(패치 추적)를 언제든 사용할 수 있습니다.', 'warn');
          return;
        }
        if (!res.faces || res.faces.length === 0) {
          clearDetectedFaces();
          showToast('현재 화면에서 얼굴을 찾지 못했습니다. 우측에서 AI 감도를 "민감"으로 높이거나 수동 모자이크 후 자동 따라가기를 사용해 보세요.', 'info');
          return;
        }
        detectedFaces = {
          clipId: active.clip.id,
          localTime: active.localTime,
          faces: res.faces.map((f, idx) => ({
            num: idx + 1,
            x: f.x,
            y: f.y,
            w: f.w,
            h: f.h,
            score: f.score,
          })),
          canvasRects: [],
        };
        updateFaceDetectBar();
        renderPreviewFrame(false);
        const engineName = res.engine === 'mediapipe' ? 'MediaPipe AI' : res.engine === 'native' ? '브라우저 AI' : 'AI';
        showToast(`${engineName}로 얼굴 ${res.faces.length}명을 찾았습니다. 화면의 번호 박스를 클릭하거나 '전체 추가'를 누르세요.`, 'ok');
      } catch (err) {
        clearDetectedFaces();
        showToast(`얼굴 감지 중 오류: ${err && err.message ? err.message : String(err)}`, 'error');
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = '🔍 현재 화면 얼굴 자동 찾기';
        }
      }
    }

    function addAllDetectedFaces() {
      if (!detectedFaces || !detectedFaces.faces || detectedFaces.faces.length === 0) return;
      const state = store.getState();
      const clip = (state.clips || []).find((c) => c.id === detectedFaces.clipId);
      if (!clip) {
        clearDetectedFaces();
        return;
      }
      const trimStart = Number.isFinite(clip.trimStart) ? clip.trimStart : 0;
      const trimEnd = Number.isFinite(clip.trimEnd) ? clip.trimEnd : trimStart + (clip.duration || 4);
      const t = round3(clamp(detectedFaces.localTime, trimStart, trimEnd));
      const facesToAdd = detectedFaces.faces.slice();
      let lastMaskId = null;

      store.dispatch((draft) => {
        facesToAdd.forEach((face) => {
          const id = makeId('msk');
          lastMaskId = id;
          draft.masks.push({
            id,
            clipId: clip.id,
            mode: 'mosaic',
            shape: 'ellipse',
            strength: 16,
            sticker: '😊',
            localStart: round3(trimStart),
            localEnd: round3(trimEnd),
            keyframes: [
              {
                t,
                x: round3(face.x),
                y: round3(face.y),
                w: round3(face.w),
                h: round3(face.h),
              },
            ],
          });
        });
      });

      clearDetectedFaces();
      if (lastMaskId) selectItem('mask', lastMaskId);
      showToast(`감지된 얼굴 ${facesToAdd.length}개를 모자이크 영역으로 일괄 추가했습니다.`, 'ok');
    }

    const TRACK_PHASE_LABELS = {
      init: '기준 프레임 분석 중...',
      forward: '앞으로 추적 중...',
      backward: '뒤로 추적 중...',
      simplify: '키프레임 최적화 중...',
      done: '추적 완료',
      cancelled: '취소됨',
    };

    async function startMaskTracking(maskId, direction) {
      if (!Tracker || typeof Tracker.trackMaskInVideo !== 'function') {
        showToast('자동 추적 모듈이 로드되지 않았습니다.', 'warn');
        return;
      }
      if (trackingSession && trackingSession.active) {
        showToast('이미 자동 추적이 진행 중입니다.', 'warn');
        return;
      }

      const state = store.getState();
      const mask = (state.masks || []).find((m) => m.id === maskId);
      if (!mask) return;
      const clip = (state.clips || []).find((c) => c.id === mask.clipId);
      if (!clip || clip.kind !== 'video') {
        showToast('자동 추적은 영상 클립에서만 사용할 수 있습니다.', 'warn');
        return;
      }
      const videoEl = mediaPool.getMediaElement(clip.assetId);
      if (!videoEl) {
        showToast('영상 파일이 준비되지 않았습니다. 원본 미디어 연결을 확인해 주세요.', 'warn');
        return;
      }

      stopPlayback();

      const tl = State.computeTimeline(state);
      const seg = tl.segments.find((s) => s.kind === 'clip' && s.clipId === clip.id);
      const trimStart = Number.isFinite(clip.trimStart) ? clip.trimStart : 0;
      const trimEnd = Number.isFinite(clip.trimEnd) ? clip.trimEnd : trimStart + (clip.duration || (seg ? seg.duration : 4));
      let fromLocalTime = mask.localStart;
      if (seg && currentTime >= seg.start && currentTime <= seg.end) {
        fromLocalTime = clamp(trimStart + (currentTime - seg.start) * (seg.speed || 1), mask.localStart, mask.localEnd);
      } else if (Array.isArray(mask.keyframes) && mask.keyframes.length > 0) {
        fromLocalTime = clamp(mask.keyframes[0].t, mask.localStart, mask.localEnd);
      } else {
        fromLocalTime = clamp(trimStart, mask.localStart, mask.localEnd);
      }

      const presetEl = $('ve-mask-track-preset');
      const faceAssistEl = $('ve-mask-track-face-assist');
      const targetModeEl = $('ve-mask-track-target-mode');
      const sensEl = $('ve-mask-track-sensitivity');
      const padEl = $('ve-mask-track-padding');
      const roiEl = $('ve-mask-track-roi');
      const faceOnlyEl = $('ve-mask-track-face-only');
      const preset = (presetEl && presetEl.value) || 'balanced';
      const useFaceAssist = faceAssistEl ? Boolean(faceAssistEl.checked) : faceAssistPrefs.enabled;
      const targetMode =
        targetModeEl && targetModeEl.value === 'head'
          ? 'head'
          : targetModeEl && targetModeEl.value === 'face'
            ? 'face'
            : faceAssistPrefs.targetMode;
      const faceSensitivity = (sensEl && sensEl.value) || faceAssistPrefs.sensitivity;
      const facePaddingRatio = padEl ? clamp(Number(padEl.value) || 0.18, 0.05, 0.45) : faceAssistPrefs.padding;
      const useRoiAssist = roiEl ? Boolean(roiEl.checked) : faceAssistPrefs.roiAssist;
      const faceOnlyMode = faceOnlyEl ? Boolean(faceOnlyEl.checked) : faceAssistPrefs.faceOnlyMode;

      faceAssistPrefs.enabled = useFaceAssist;
      syncTargetModeSelects(targetMode);
      faceAssistPrefs.sensitivity = faceSensitivity;
      faceAssistPrefs.padding = facePaddingRatio;
      faceAssistPrefs.roiAssist = useRoiAssist;
      faceAssistPrefs.faceOnlyMode = faceOnlyMode;

      const abortCtrl = new AbortController();
      trackingSession = {
        active: true,
        maskId,
        clipId: clip.id,
        abortCtrl,
        liveRect: null,
        liveLocalTime: fromLocalTime,
        percent: 0,
        phase: 'init',
        faceFusionCount: 0,
      };

      const setTrackUiBusy = (busy) => {
        [
          've-mask-track-back',
          've-mask-track-fwd',
          've-mask-track-both',
          've-mask-track-preset',
          've-mask-track-face-assist',
          've-mask-track-target-mode',
          've-mask-expand-head-btn',
          've-mask-track-sensitivity',
          've-mask-track-padding',
          've-mask-track-roi',
          've-mask-track-face-only',
        ].forEach((id) => {
          const el = $(id);
          if (el) el.disabled = busy;
        });
        const progBox = $('ve-mask-track-progress');
        if (progBox) progBox.hidden = !busy;
      };
      setTrackUiBusy(true);

      try {
        const otherMasks = (state.masks || []).filter((m) => m && m.id !== maskId && m.clipId === clip.id);
        const result = await Tracker.trackMaskInVideo(videoEl, clip, mask, {
          direction,
          fromLocalTime,
          preset,
          useFaceAssist,
          targetMode,
          faceSensitivity,
          facePaddingRatio,
          useRoiAssist,
          faceOnlyMode: useFaceAssist && faceOnlyMode,
          otherMasks,
          signal: abortCtrl.signal,
          onProgress(p) {
            if (!trackingSession) return;
            trackingSession.liveRect = p.rect || null;
            trackingSession.liveLocalTime = p.localTime;
            trackingSession.percent = clamp(Number(p.percent) || 0, 0, 100);
            trackingSession.phase = p.phase || 'forward';
            if (Number.isFinite(p.faceFusionCount)) {
              trackingSession.faceFusionCount = p.faceFusionCount;
            }

            const bar = $('ve-mask-track-bar');
            const pctEl = $('ve-mask-track-pct');
            const phaseEl = $('ve-mask-track-phase');
            if (bar) bar.style.width = `${trackingSession.percent}%`;
            if (pctEl) pctEl.textContent = `${trackingSession.percent}%`;
            if (phaseEl) {
              const baseLabel = TRACK_PHASE_LABELS[trackingSession.phase] || '추적 중...';
              const aiSuffix =
                useFaceAssist && trackingSession.faceFusionCount > 0
                  ? ` (AI 보정 ${trackingSession.faceFusionCount}회)`
                  : '';
              phaseEl.textContent = `${baseLabel}${aiSuffix}`;
            }
            renderPreviewFrame(false);
          },
        });

        trackingSession = null;
        setTrackUiBusy(false);
        syncFaceEngineBadges();

        if (result.cancelled) {
          showToast('자동 추적을 취소했습니다.', 'info');
          renderPreviewFrame(true);
          return;
        }

        store.dispatch((draft) => {
          const m = (draft.masks || []).find((x) => x.id === maskId);
          if (m && Array.isArray(result.mergedKeyframes) && result.mergedKeyframes.length > 0) {
            m.keyframes = result.mergedKeyframes;
          }
        });
        renderPreviewFrame(true);
        const overlapSuffix =
          result.overlapRefinedCount > 0 ? ` · 겹침 보정 ${result.overlapRefinedCount}회` : '';
        const scopeLabel = targetMode === 'head' ? '머리 전체 ' : '';
        const aiDetail = !useFaceAssist
          ? `${scopeLabel}패치 추적${overlapSuffix}`
          : result.faceEngine === 'unavailable'
            ? `${scopeLabel}오프라인 패치 폴백${overlapSuffix}`
            : result.faceFusionCount > 0
              ? `${scopeLabel}AI 보정 ${result.faceFusionCount}회${result.roiFusionCount > 0 ? ` · 확대 재탐지 ${result.roiFusionCount}회` : ''}${overlapSuffix}`
              : `${scopeLabel}패치 추적 (얼굴 미검출 구간)${overlapSuffix}`;
        showToast(
          `자동 추적 완료 (키프레임 ${result.mergedKeyframes.length}개 · ${aiDetail}). 어긋난 위치는 박스를 옮긴 뒤 '앞으로 ▶'로 재추적하세요.`,
          'ok'
        );
      } catch (err) {
        trackingSession = null;
        setTrackUiBusy(false);
        renderPreviewFrame(true);
        showToast(`자동 추적 오류: ${err && err.message ? err.message : String(err)}`, 'error');
      }
    }

    // -------------------------------------------------------------------------
    // 좌측 패널 렌더링
    // -------------------------------------------------------------------------
    function renderHeaderControls(state) {
      const nameInput = $('ve-project-name');
      if (nameInput && document.activeElement !== nameInput) {
        nameInput.value = state.name || '새 홍보 영상';
      }

      const aspect = (state.settings && state.settings.aspect) || '16:9';
      const btn169 = $('ve-aspect-16-9');
      const btn916 = $('ve-aspect-9-16');
      if (btn169) {
        btn169.classList.toggle('active', aspect === '16:9');
        btn169.setAttribute('aria-pressed', String(aspect === '16:9'));
      }
      if (btn916) {
        btn916.classList.toggle('active', aspect === '9:16');
        btn916.setAttribute('aria-pressed', String(aspect === '9:16'));
      }

      const undoBtn = $('ve-undo');
      const redoBtn = $('ve-redo');
      if (undoBtn) undoBtn.disabled = !store.canUndo();
      if (redoBtn) redoBtn.disabled = !store.canRedo();

      const postLabel = $('ve-post-picker-label');
      const postUnlink = $('ve-post-unlink');
      if (postLabel) {
        postLabel.textContent = state.linkedPost && state.linkedPost.title
          ? state.linkedPost.title
          : '게시글 연결';
      }
      if (postUnlink) {
        postUnlink.hidden = !(state.linkedPost && state.linkedPost.id);
      }
    }

    function renderBrandControls(state) {
      const brand = state.brand || {};
      const intro = brand.intro || {};
      const outro = brand.outro || {};

      document.querySelectorAll('.ve-tpl-card[data-template]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.template === brand.templateKey);
      });

      const setVal = (id, val) => {
        const el = $(id);
        if (!el || document.activeElement === el) return;
        if (el.type === 'checkbox') el.checked = Boolean(val);
        else el.value = val == null ? '' : String(val);
      };

      setVal('ve-intro-enabled', intro.enabled !== false);
      setVal('ve-intro-badge', intro.badge || '');
      setVal('ve-intro-title', intro.title || '');
      setVal('ve-intro-subtitle', intro.subtitle || '');
      setVal('ve-intro-duration', intro.duration != null ? intro.duration : 2.5);
      const introFields = $('ve-intro-fields');
      if (introFields) introFields.style.opacity = intro.enabled === false ? '0.5' : '1';

      setVal('ve-outro-enabled', outro.enabled !== false);
      setVal('ve-outro-headline', outro.headline || '');
      setVal('ve-outro-phone', outro.phone || '');
      setVal('ve-outro-cta', outro.cta || '');
      setVal('ve-outro-duration', outro.duration != null ? outro.duration : 3.0);
      const outroTr = outro.transitionIn || { type: 'none', duration: 0.4 };
      populateTransitionSelect($('ve-outro-tr-type'), outroTr.type || 'none');
      setVal('ve-outro-tr-dur', round3(safeNum(outroTr.duration, 0.4, 0.1, 2.0)));
      const outroFields = $('ve-outro-fields');
      if (outroFields) outroFields.style.opacity = outro.enabled === false ? '0.5' : '1';

      setVal('ve-wm-enabled', brand.showWatermark !== false);
      setVal('ve-wm-position', brand.watermarkPosition || 'top-right');
      const opPct = Math.round((Number.isFinite(brand.watermarkOpacity) ? brand.watermarkOpacity : 0.85) * 100);
      setVal('ve-wm-opacity', opPct);
      const opLbl = $('ve-wm-opacity-val');
      if (opLbl) opLbl.textContent = `${opPct}%`;
    }

    function renderMediaLibrary(state) {
      const listEl = $('ve-media-list');
      const countEl = $('ve-media-count');
      const assets = Array.isArray(state.assets) ? state.assets : [];
      if (countEl) countEl.textContent = String(assets.length);
      if (!listEl) return;

      if (assets.length === 0) {
        listEl.innerHTML = '<p class="ve-empty-hint">아직 추가된 미디어가 없습니다.</p>';
        return;
      }

      listEl.innerHTML = assets
        .map((a) => {
          const icon = a.kind === 'video' ? '🎞️' : a.kind === 'audio' ? '🎵' : '🖼️';
          const metaParts = [];
          if (a.kind === 'video' || a.kind === 'audio') {
            metaParts.push(`${round3(a.duration || 0).toFixed(1)}초`);
          } else {
            metaParts.push('사진 (4초)');
          }
          if (a.width && a.height) metaParts.push(`${a.width}×${a.height}`);
          if (a.size) metaParts.push(formatBytes(a.size));
          const missing = !mediaPool.hasAsset(a.id);
          return `
            <div class="ve-list-card" data-asset-id="${escapeHtml(a.id)}">
              <div class="ve-list-card-main">
                <span class="ve-list-card-title">${icon} ${escapeHtml(a.name || a.id)}</span>
                <span class="ve-list-card-meta">${escapeHtml(metaParts.join(' · '))}${missing ? ' · ⚠️ 원본 미연결' : ''}</span>
              </div>
              <div class="ve-list-card-actions">
                <button type="button" class="ve-btn ve-btn-outline ve-btn-xs" data-add-asset="${escapeHtml(a.id)}">+ 추가</button>
              </div>
            </div>
          `;
        })
        .join('');
    }

    function renderSubtitleList(state) {
      const listEl = $('ve-subtitle-list');
      const countEl = $('ve-subtitle-count');
      const subs = Array.isArray(state.subtitles) ? state.subtitles : [];
      if (countEl) countEl.textContent = String(subs.length);
      if (!listEl) return;

      if (subs.length === 0) {
        listEl.innerHTML = '<p class="ve-empty-hint">추가된 자막이 없습니다.</p>';
        return;
      }

      listEl.innerHTML = subs
        .map((s) => {
          const sel = isItemSelected('subtitle', s.id);
          return `
            <div class="ve-list-card ${sel ? 'selected' : ''}" data-select-type="subtitle" data-select-id="${escapeHtml(s.id)}">
              <div class="ve-list-card-main">
                <span class="ve-list-card-title">💬 ${escapeHtml(s.text || '(빈 자막)')}</span>
                <span class="ve-list-card-meta">${formatTime(s.start)} ~ ${formatTime(s.end)}</span>
              </div>
            </div>
          `;
        })
        .join('');
    }

    function renderMaskList(state) {
      const listEl = $('ve-mask-list');
      const countEl = $('ve-mask-count');
      const masks = Array.isArray(state.masks) ? state.masks : [];
      if (countEl) countEl.textContent = String(masks.length);
      if (!listEl) return;

      if (masks.length === 0) {
        listEl.innerHTML = '<p class="ve-empty-hint">추가된 초상권 보호 영역이 없습니다.</p>';
        return;
      }

      const modeNames = { mosaic: '모자이크', blur: '블러', sticker: '스티커' };
      listEl.innerHTML = masks
        .map((m, idx) => {
          const sel = isItemSelected('mask', m.id);
          const clipIdx = (state.clips || []).findIndex((c) => c.id === m.clipId);
          const clipLabel = clipIdx >= 0 ? `클립 #${clipIdx + 1}` : '클립';
          const kfCount = Array.isArray(m.keyframes) ? m.keyframes.length : 0;
          return `
            <div class="ve-list-card ve-mask-card ${sel ? 'selected' : ''}" draggable="true" data-select-type="mask" data-select-id="${escapeHtml(m.id)}" data-mask-index="${idx}">
              <div class="ve-list-card-main">
                <span class="ve-list-card-title"><span class="ve-order-badge">#${idx + 1}</span>🛡️ ${escapeHtml(modeNames[m.mode] || '모자이크')} ${m.mode === 'sticker' ? escapeHtml(m.sticker || '😊') : ''}</span>
                <span class="ve-list-card-meta">${escapeHtml(clipLabel)} · ${round3(m.localStart).toFixed(1)}~${round3(m.localEnd).toFixed(1)}s · 키프레임 ${kfCount}</span>
              </div>
              <div class="ve-list-card-actions ve-mask-reorder-actions">
                <button type="button" class="ve-btn ve-btn-outline ve-btn-xs ve-order-btn" data-move-mask-up="${escapeHtml(m.id)}" title="순서 위로 (뒤로 배치)" aria-label="위로 이동" ${idx === 0 ? 'disabled' : ''}>▲</button>
                <button type="button" class="ve-btn ve-btn-outline ve-btn-xs ve-order-btn" data-move-mask-down="${escapeHtml(m.id)}" title="순서 아래로 (앞에 표시)" aria-label="아래로 이동" ${idx === masks.length - 1 ? 'disabled' : ''}>▼</button>
              </div>
            </div>
          `;
        })
        .join('');
    }

    function reorderMask(fromIndex, toIndex) {
      const masks = (store.getState().masks || []);
      if (
        !Number.isInteger(fromIndex) ||
        !Number.isInteger(toIndex) ||
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= masks.length ||
        toIndex >= masks.length ||
        fromIndex === toIndex
      ) {
        return false;
      }
      store.dispatch((draft) => {
        if (!Array.isArray(draft.masks)) return;
        const [moved] = draft.masks.splice(fromIndex, 1);
        draft.masks.splice(toIndex, 0, moved);
      });
      return true;
    }

    function renderAudioPresets() {
      const bgmBox = $('ve-bgm-presets');
      const sfxBox = $('ve-sfx-presets');
      if (bgmBox) {
        bgmBox.innerHTML = Audio.BUILTIN_BGM_PRESETS.map((p) => {
          const playing = presetPreviewId === p.id;
          return `
            <div class="ve-list-card">
              <div class="ve-list-card-main">
                <span class="ve-list-card-title">🎶 ${escapeHtml(p.name)}</span>
                <span class="ve-list-card-meta">${escapeHtml(p.mood)}</span>
              </div>
              <div class="ve-list-card-actions">
                <button type="button" class="ve-btn ve-btn-outline ve-btn-xs" data-preview-preset="${escapeHtml(p.id)}" data-preview-dur="${p.defaultDuration}">${playing ? '⏹' : '▶'}</button>
                <button type="button" class="ve-btn ve-btn-primary ve-btn-xs" data-add-bgm="${escapeHtml(p.id)}">+ 추가</button>
              </div>
            </div>
          `;
        }).join('');
      }
      if (sfxBox) {
        sfxBox.innerHTML = Audio.BUILTIN_SFX_PRESETS.map((p) => {
          const playing = presetPreviewId === p.id;
          return `
            <div class="ve-list-card">
              <div class="ve-list-card-main">
                <span class="ve-list-card-title">✨ ${escapeHtml(p.name)}</span>
                <span class="ve-list-card-meta">${p.defaultDuration}초</span>
              </div>
              <div class="ve-list-card-actions">
                <button type="button" class="ve-btn ve-btn-outline ve-btn-xs" data-preview-preset="${escapeHtml(p.id)}" data-preview-dur="${p.defaultDuration}">${playing ? '⏹' : '▶'}</button>
                <button type="button" class="ve-btn ve-btn-outline ve-btn-xs" data-add-sfx="${escapeHtml(p.id)}">+ 추가</button>
              </div>
            </div>
          `;
        }).join('');
      }
    }

    function renderAudioTrackList(state) {
      const listEl = $('ve-audio-track-list');
      const countEl = $('ve-audio-count');
      const tracks = Array.isArray(state.audioTracks) ? state.audioTracks : [];
      if (countEl) countEl.textContent = String(tracks.length);
      if (!listEl) return;

      if (tracks.length === 0) {
        listEl.innerHTML = '<p class="ve-empty-hint">추가된 BGM/효과음이 없습니다.</p>';
        return;
      }

      listEl.innerHTML = tracks
        .map((t) => {
          const sel = isItemSelected('audio', t.id);
          const label = t.name || t.presetId || '오디오 트랙';
          const volPct = Math.round(safeNum(t.volume, 1, 0, 2) * 100);
          return `
            <div class="ve-list-card ${sel ? 'selected' : ''}" data-select-type="audio" data-select-id="${escapeHtml(t.id)}">
              <div class="ve-list-card-main">
                <span class="ve-list-card-title">${t.role === 'sfx' ? '✨' : '🎵'} ${escapeHtml(label)}</span>
                <span class="ve-list-card-meta">시작 ${formatTime(safeNum(t.start, 0, 0))} · 볼륨 ${volPct}%${t.loop ? ' · 반복' : ''}</span>
              </div>
            </div>
          `;
        })
        .join('');
    }

    function renderLeftLists() {
      const state = store.getState();
      renderMediaLibrary(state);
      renderSubtitleList(state);
      renderMaskList(state);
      renderAudioTrackList(state);
    }

    // -------------------------------------------------------------------------
    // 우측 컨텍스트 인스펙터 렌더링
    // -------------------------------------------------------------------------
    function renderInspector() {
      const titleEl = $('ve-inspector-title');
      const badgeEl = $('ve-inspector-badge');
      const bodyEl = $('ve-inspector-body');
      if (!bodyEl) return;

      const state = store.getState();
      const tl = State.computeTimeline(state);

      if (selectedItems.length > 1) {
        const countByType = { clip: 0, subtitle: 0, mask: 0, audio: 0 };
        selectedItems.forEach((it) => {
          if (countByType[it.type] !== undefined) countByType[it.type] += 1;
        });
        const badgeParts = [
          countByType.clip > 0 ? `<span class="ve-multi-badge">🎬 클립 ${countByType.clip}</span>` : '',
          countByType.subtitle > 0 ? `<span class="ve-multi-badge">💬 자막 ${countByType.subtitle}</span>` : '',
          countByType.mask > 0 ? `<span class="ve-multi-badge">🛡️ 가림 ${countByType.mask}</span>` : '',
          countByType.audio > 0 ? `<span class="ve-multi-badge">🎵 오디오 ${countByType.audio}</span>` : '',
        ].filter(Boolean);

        const mergeCheck =
          Shortcuts && typeof Shortcuts.canMergeSelectedItems === 'function'
            ? Shortcuts.canMergeSelectedItems(state, selectedItems)
            : { ok: false, reason: '' };
        const hasAudioOrClip = countByType.clip > 0 || countByType.audio > 0;
        const presetList =
          Subtitles && Array.isArray(Subtitles.SUBTITLE_PRESET_LIST) ? Subtitles.SUBTITLE_PRESET_LIST : [];

        if (titleEl) titleEl.textContent = `다중 선택 (${selectedItems.length}개)`;
        if (badgeEl) badgeEl.textContent = `${selectedItems.length}개 선택`;

        bodyEl.innerHTML = `
          <div class="ve-insp-section">
            <h4>선택된 항목</h4>
            <div class="ve-multi-badges">${badgeParts.join('')}</div>
            <p class="ve-help-note">Ctrl+클릭으로 추가/해제, Shift+클릭으로 범위 선택, 타임라인 빈 공간 드래그로 박스 선택할 수 있습니다. 선택한 자막·가림·오디오는 타임라인에서 함께 끌어 이동할 수 있습니다.</p>
          </div>

          <div class="ve-insp-section">
            <h4>일괄 작업</h4>
            <div class="ve-multi-actions-stack">
              <button type="button" id="ve-insp-multi-merge" class="ve-btn ve-btn-primary ve-btn-sm ve-btn-full" ${mergeCheck.ok ? '' : 'disabled'} title="${escapeHtml(mergeCheck.reason || '선택한 항목을 하나로 합치기 (G)')}">🔗 선택한 항목 하나로 합치기 (G)</button>
              <button type="button" id="ve-insp-multi-dup" class="ve-btn ve-btn-outline ve-btn-sm ve-btn-full">📋 선택한 ${selectedItems.length}개 일괄 복제 (Ctrl+D)</button>
              ${hasAudioOrClip ? `<button type="button" id="ve-insp-multi-mute" class="ve-btn ve-btn-outline ve-btn-sm ve-btn-full">🔇 선택 클립·오디오 일괄 음소거 토글 (M)</button>` : ''}
              <button type="button" id="ve-insp-multi-clear" class="ve-btn ve-btn-outline ve-btn-sm ve-btn-full">✖ 선택 해제 (Esc)</button>
              <button type="button" id="ve-insp-multi-delete" class="ve-btn ve-btn-danger-soft ve-btn-sm ve-btn-full">🗑 선택한 ${selectedItems.length}개 일괄 삭제 (Delete)</button>
            </div>
          </div>

          ${countByType.subtitle >= 2 && presetList.length > 0 ? `
          <div class="ve-insp-section">
            <h4>선택 자막(${countByType.subtitle}개) 스타일 일괄 적용</h4>
            <div class="ve-sub-preset-grid">
              ${presetList.map((p) => `<button type="button" class="ve-sub-preset-card" data-multi-sub-preset="${escapeHtml(p.key)}"><span class="ve-sub-preset-chip" style="color:${escapeHtml(p.color)};background:${p.bgColor === 'transparent' ? '#0f172a' : escapeHtml(p.bgColor)}">가나다</span><span class="ve-sub-preset-name">${escapeHtml(p.label)}</span></button>`).join('')}
            </div>
          </div>
          ` : ''}

          ${countByType.mask >= 2 ? `
          <div class="ve-insp-section">
            <h4>선택 초상권(${countByType.mask}개) 가림 방식 일괄 변경</h4>
            <div class="ve-quick-mask-row">
              <button type="button" class="ve-btn ve-btn-outline ve-btn-xs" data-multi-mask-mode="mosaic">▦ 모자이크</button>
              <button type="button" class="ve-btn ve-btn-outline ve-btn-xs" data-multi-mask-mode="blur">💧 블러</button>
              <button type="button" class="ve-btn ve-btn-outline ve-btn-xs" data-multi-mask-mode="sticker">😊 스티커</button>
            </div>
          </div>
          ` : ''}
        `;

        if ($('ve-insp-multi-merge')) $('ve-insp-multi-merge').addEventListener('click', () => mergeSelectedItem());
        if ($('ve-insp-multi-dup')) $('ve-insp-multi-dup').addEventListener('click', () => duplicateSelectedItem());
        if ($('ve-insp-multi-clear')) $('ve-insp-multi-clear').addEventListener('click', () => clearSelection());
        if ($('ve-insp-multi-delete')) $('ve-insp-multi-delete').addEventListener('click', () => deleteSelectedItem());
        if ($('ve-insp-multi-mute')) {
          $('ve-insp-multi-mute').addEventListener('click', () => {
            if (!Shortcuts || typeof Shortcuts.toggleMultiMute !== 'function') return;
            const res = Shortcuts.toggleMultiMute(store.getState(), selectedItems);
            if (res.changed) {
              store.dispatch(() => res.project);
              showToast(res.message, 'ok');
            } else {
              showToast(res.message, 'warn');
            }
          });
        }
        document.querySelectorAll('[data-multi-sub-preset]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const key = btn.dataset.multiSubPreset;
            if (!Subtitles || typeof Subtitles.applySubtitlePreset !== 'function') return;
            const subIdSet = new Set(selectedItems.filter((it) => it.type === 'subtitle').map((it) => it.id));
            store.dispatch((draft) => {
              draft.subtitles = (draft.subtitles || []).map((s) =>
                subIdSet.has(s.id) ? Subtitles.applySubtitlePreset(s, key) : s
              );
            });
            const preset = Subtitles.SUBTITLE_PRESETS && Subtitles.SUBTITLE_PRESETS[key];
            showToast(`선택한 자막 ${subIdSet.size}개에 '${preset ? preset.label : key}' 프리셋을 적용했습니다.`, 'ok');
          });
        });
        document.querySelectorAll('[data-multi-mask-mode]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const mode = btn.dataset.multiMaskMode;
            const maskIdSet = new Set(selectedItems.filter((it) => it.type === 'mask').map((it) => it.id));
            store.dispatch((draft) => {
              (draft.masks || []).forEach((m) => {
                if (maskIdSet.has(m.id)) m.mode = mode;
              });
            });
            const modeNames = { mosaic: '모자이크', blur: '블러', sticker: '스티커' };
            showToast(`선택한 초상권 가림 ${maskIdSet.size}개를 '${modeNames[mode] || mode}' 방식으로 변경했습니다.`, 'ok');
          });
        });
        return;
      }

      if (selection.type === 'clip') {
        const clipIdx = (state.clips || []).findIndex((c) => c.id === selection.id);
        const clip = clipIdx >= 0 ? state.clips[clipIdx] : null;
        if (!clip) {
          selection = { type: null, id: null };
        } else {
          const asset = (state.assets || []).find((a) => a.id === clip.assetId);
          const assetDur = safeNum(asset && asset.duration, 0, 0);
          const trimStart = round3(safeNum(clip.trimStart, 0, 0));
          const clipDur = round3(safeNum(clip.duration, 4, 0.1));
          const trimEnd = round3(safeNum(clip.trimEnd, clipDur, 0.1));
          const imgDur = round3(safeNum(clip.duration, 4, 0.5, 60));
          const maxDur = round3(assetDur > 0 ? assetDur : Math.max(trimEnd, 60));
          const color = clip.color || {};
          const tr = clip.transitionIn || { type: 'none', duration: 0.4 };
          const speed = round3(safeNum(clip.speed, 1.0, 0.5, 2.0));
          const volPct = Math.round(safeNum(clip.volume, 1, 0, 1.5) * 100);
          const trDur = round3(safeNum(tr.duration, 0.4, 0.1, 2.0));
          const brightness = Math.round(safeNum(color.brightness, 100, 50, 150));
          const contrast = Math.round(safeNum(color.contrast, 100, 50, 150));
          const sharpness = Math.round(safeNum(color.sharpness, 0, 0, 100));

          if (titleEl) titleEl.textContent = clip.name || (asset && asset.name) || `클립 #${clipIdx + 1}`;
          if (badgeEl) badgeEl.textContent = clip.kind === 'video' ? '영상 클립' : '사진 클립';

          bodyEl.innerHTML = `
            <div class="ve-insp-section">
              <h4>길이 · 트림</h4>
              ${clip.kind === 'video' ? `
                <div class="ve-pair">
                  <label class="ve-field"><span>시작 (초)</span><input type="number" id="ve-insp-trim-start" min="0" max="${maxDur}" step="0.1" value="${trimStart}"></label>
                  <label class="ve-field"><span>끝 (초)</span><input type="number" id="ve-insp-trim-end" min="0.1" max="${maxDur}" step="0.1" value="${trimEnd}"></label>
                </div>
              ` : `
                <label class="ve-field"><span>사진 표시 길이 (초)</span><input type="number" id="ve-insp-img-dur" min="0.5" max="60" step="0.5" value="${imgDur}"></label>
              `}
            </div>

            ${clip.kind === 'video' ? `
            <div class="ve-insp-section">
              <h4>배속 · 원본 소리</h4>
              <label class="ve-field">
                <span>재생 배속 (<strong id="ve-insp-speed-val">${speed.toFixed(1)}x</strong>)</span>
                <input type="range" id="ve-insp-speed" min="0.5" max="2.0" step="0.1" value="${speed}">
              </label>
              <div class="ve-quick-mask-row" style="grid-template-columns:repeat(4,1fr)">
                <button type="button" class="ve-btn ve-btn-outline ve-btn-xs" data-clip-speed="0.5">0.5x</button>
                <button type="button" class="ve-btn ve-btn-outline ve-btn-xs" data-clip-speed="1">1.0x</button>
                <button type="button" class="ve-btn ve-btn-outline ve-btn-xs" data-clip-speed="1.5">1.5x</button>
                <button type="button" class="ve-btn ve-btn-outline ve-btn-xs" data-clip-speed="2">2.0x</button>
              </div>
              <label class="ve-switch"><input type="checkbox" id="ve-insp-muted" ${clip.muted ? 'checked' : ''}><span>원본 소리 음소거</span></label>
              <label class="ve-field">
                <span>원본 볼륨 (${volPct}%)</span>
                <input type="range" id="ve-insp-vol" min="0" max="150" step="5" value="${volPct}" ${clip.muted ? 'disabled' : ''}>
              </label>
              ${speed !== 1.0 ? `<p class="ve-help-note">${clip.muted ? '배속 변경으로 자동 음소거되었습니다. 필요 시 위 체크를 해제할 수 있습니다.' : '배속 음소거 해제 상태입니다. 미리보기와 내보내기 모두 피치 동기화(preservesPitch=false)로 처리됩니다.'}</p>` : ''}
            </div>
            ` : ''}

            <div class="ve-insp-section">
              <h4>✂ 영상(그림) · 음성 분리 및 추출</h4>
              ${clip.kind === 'video' ? `
                <button type="button" id="ve-insp-detach-audio" class="ve-btn ve-btn-primary ve-btn-full ve-btn-xs" title="원본 영상은 자동 음소거하고, 소리를 하단 오디오 트랙으로 분리해 따로 편집합니다">🔊 타임라인에 음성 분리</button>
                <div class="ve-sub-quick-actions" style="margin-top:6px;">
                  <button type="button" id="ve-insp-extract-wav" class="ve-btn ve-btn-outline ve-btn-xs" title="이 클립 구간(트림 반영)의 음성만 WAV 파일로 저장합니다">🎵 음성 WAV 저장</button>
                  <button type="button" id="ve-insp-export-mute-video" class="ve-btn ve-btn-outline ve-btn-xs" title="음성을 빼고 화면(그림)만 무음 영상으로 내보냅니다">🔇 무음 영상 내보내기</button>
                </div>
              ` : ''}
              <div class="ve-sub-quick-actions" style="margin-top:6px;">
                <button type="button" id="ve-insp-capture-raw-frame" class="ve-btn ve-btn-outline ve-btn-xs" title="자막·로고·모자이크 없는 원본 화질 정지 이미지를 PNG로 저장합니다">📷 원본 프레임 PNG</button>
                <button type="button" id="ve-insp-capture-edited-frame" class="ve-btn ve-btn-outline ve-btn-xs" title="색보정·모자이크·자막이 반영된 현재 화면을 PNG로 저장합니다">🖼 편집 화면 PNG</button>
              </div>
            </div>

            <div class="ve-insp-section">
              <h4>화면 맞춤 · 전환</h4>
              <label class="ve-field">
                <span>비율 채우기</span>
                <select id="ve-insp-fit">
                  <option value="blur-bg" ${(clip.fitMode || 'blur-bg') === 'blur-bg' ? 'selected' : ''}>흐림 배경 채우기 (권장)</option>
                  <option value="cover" ${clip.fitMode === 'cover' ? 'selected' : ''}>화면 꽉 채우기 (크롭)</option>
                  <option value="contain" ${clip.fitMode === 'contain' ? 'selected' : ''}>원본 비율 유지 (여백)</option>
                </select>
              </label>
              ${clip.kind === 'image' ? `
                <label class="ve-switch"><input type="checkbox" id="ve-insp-kenburns" ${clip.kenBurns ? 'checked' : ''}><span>사진 서서히 확대 (Ken Burns)</span></label>
              ` : ''}
              <div class="ve-pair">
                <label class="ve-field">
                  <span>입장 전환</span>
                  <select id="ve-insp-tr-type">
                    ${getTransitionList().map((t) => `<option value="${escapeHtml(t.key)}" ${(tr.type || 'none') === t.key ? 'selected' : ''}>${escapeHtml(t.label)}</option>`).join('')}
                  </select>
                </label>
                <label class="ve-field">
                  <span>전환 길이 (초)</span>
                  <input type="number" id="ve-insp-tr-dur" min="0.1" max="2.0" step="0.1" value="${trDur}">
                </label>
              </div>
              <div class="ve-sub-quick-actions">
                <button type="button" id="ve-insp-tr-preview" class="ve-btn ve-btn-outline ve-btn-xs">▶ 전환 미리보기</button>
                <button type="button" id="ve-insp-tr-apply-all" class="ve-btn ve-btn-outline ve-btn-xs">✨ 모든 클립에 전환 적용</button>
              </div>
            </div>

            <div class="ve-insp-section">
              <h4>색감 보정</h4>
              <label class="ve-field"><span>밝기 (${brightness}%)</span><input type="range" id="ve-insp-bright" min="50" max="150" step="5" value="${brightness}"></label>
              <label class="ve-field"><span>대비 (${contrast}%)</span><input type="range" id="ve-insp-contrast" min="50" max="150" step="5" value="${contrast}"></label>
              <label class="ve-field"><span>선명도 (${sharpness})</span><input type="range" id="ve-insp-sharp" min="0" max="100" step="5" value="${sharpness}"></label>
            </div>

            <div class="ve-insp-section">
              <h4>분할 · 합치기 · 순서</h4>
              <div class="ve-sub-quick-actions">
                <button type="button" id="ve-insp-clip-split" class="ve-btn ve-btn-outline ve-btn-xs">✂ 현재 위치 분할 (S)</button>
                <button type="button" id="ve-insp-clip-merge" class="ve-btn ve-btn-outline ve-btn-xs" ${Shortcuts && Shortcuts.findMergeCandidate && Shortcuts.findMergeCandidate(state, { type: 'clip', id: clip.id }) ? '' : 'disabled'}>🔗 인접 클립 합치기 (G)</button>
              </div>
              <div class="ve-pair">
                <button type="button" id="ve-insp-clip-prev" class="ve-btn ve-btn-outline ve-btn-sm" ${clipIdx <= 0 ? 'disabled' : ''}>◀ 앞으로</button>
                <button type="button" id="ve-insp-clip-next" class="ve-btn ve-btn-outline ve-btn-sm" ${clipIdx >= state.clips.length - 1 ? 'disabled' : ''}>뒤로 ▶</button>
              </div>
              <button type="button" id="ve-insp-delete" class="ve-btn ve-btn-danger-soft ve-btn-full ve-btn-sm">🗑 이 클립 삭제</button>
            </div>
          `;
          bindClipInspectorEvents(clip.id);
          return;
        }
      }

      if (selection.type === 'subtitle') {
        const sub = (state.subtitles || []).find((s) => s.id === selection.id);
        if (sub) {
          if (titleEl) titleEl.textContent = '자막 편집';
          if (badgeEl) badgeEl.textContent = '자막';

          const bgInfo = parseColorHexAndAlpha(sub.bgColor, '#172451', sub.bgOpacity);
          const bgTransparent = sub.bgColor === 'transparent' || (sub.bgOpacity !== undefined && Number(sub.bgOpacity) <= 0);
          const bgHex = bgInfo.hex;
          const bgOpacityPct = Math.round((bgTransparent ? 0 : (bgInfo.opacity > 0 ? bgInfo.opacity : 0.86)) * 100);
          const strokeHex = parseColorHexAndAlpha(sub.strokeColor, '#172451').hex;
          const textHex = parseColorHexAndAlpha(sub.color, '#ffffff').hex;
          const highlightHex = parseColorHexAndAlpha(sub.highlightColor, '#fde047').hex;
          const subFontSize = Math.round(safeNum(sub.fontSize, 52, 24, 96));
          const subWeight = String(sub.fontWeight || '700');
          const subItalic = Boolean(sub.italic);
          const subAlign = sub.align || 'center';
          const subLetterSpacing = round3(safeNum(sub.letterSpacing, 0, -2, 12));
          const subLineHeight = round3(safeNum(sub.lineHeight, 1.32, 1.0, 2.0));
          const strokeEnabled = sub.strokeEnabled !== undefined ? Boolean(sub.strokeEnabled) : true;
          const strokeWidth = Math.round(safeNum(sub.strokeWidth, 4, 0, 16));
          const borderRadius = Math.round(safeNum(sub.borderRadius, 16, 0, 32));
          const shadowEnabled = sub.shadowEnabled !== undefined ? Boolean(sub.shadowEnabled) : true;
          const subStart = round3(safeNum(sub.start, 0, 0));
          const subEnd = round3(safeNum(sub.end, subStart + 1, 0.1));

          const presetList = (Subtitles && Subtitles.SUBTITLE_PRESET_LIST) || [];
          const animList = (Subtitles && Subtitles.SUBTITLE_ANIMATIONS) || [
            { value: 'none', label: '없음' },
            { value: 'fade', label: '부드럽게 나타남 (Fade)' },
            { value: 'fade-up', label: '아래에서 올라옴 (Fade Up)' },
            { value: 'pop', label: '통통 튀기 (Pop)' },
          ];
          const outAnimList = (Subtitles && Subtitles.SUBTITLE_OUT_ANIMATIONS) || [
            { value: 'none', label: '없음' },
            { value: 'fade', label: '부드럽게 사라짐 (Fade Out)' },
          ];

          bodyEl.innerHTML = `
            ${presetList.length > 0 ? `
            <div class="ve-insp-section">
              <h4>원클릭 스타일 프리셋</h4>
              <div class="ve-sub-preset-grid">
                ${presetList.map((p) => {
                  const active = sub.presetKey === p.key;
                  const swatchBg = p.bgColor && p.bgColor !== 'transparent' ? p.bgColor : '#1e293b';
                  return `
                    <button type="button" class="ve-sub-preset-btn ${active ? 'active' : ''}" data-sub-preset="${escapeHtml(p.key)}" title="${escapeHtml(p.description || p.label)}">
                      <span class="ve-sub-preset-swatch" style="background:${escapeHtml(swatchBg)};color:${escapeHtml(p.color || '#fff')};">가나다</span>
                      <span class="ve-sub-preset-name">${escapeHtml(p.label)}</span>
                    </button>
                  `;
                }).join('')}
              </div>
              <button type="button" id="ve-insp-sub-apply-all" class="ve-btn ve-btn-outline ve-btn-xs ve-btn-full">✨ 모든 자막에 스타일 적용</button>
            </div>
            ` : ''}

            <div class="ve-insp-section">
              <h4>내용 · 타이포그래피</h4>
              <label class="ve-field">
                <span>자막 문구 (줄바꿈 가능)</span>
                <textarea id="ve-insp-sub-text" rows="3" maxlength="300">${escapeHtml(sub.text || '')}</textarea>
                <span class="ve-inline-hint">**강조할 단어**로 감싸면 강조색이 적용됩니다.</span>
              </label>
              <label class="ve-field">
                <span>한글 폰트</span>
                <select id="ve-insp-sub-font">
                  ${FONT_CHOICES.map((f) => `<option value="${escapeHtml(f.value)}" ${sub.fontFamily === f.value ? 'selected' : ''}>${escapeHtml(f.label)}</option>`).join('')}
                </select>
              </label>
              <label class="ve-field">
                <span>글자 크기 (<strong id="ve-insp-sub-size-val">${subFontSize}px</strong>)</span>
                <input type="range" id="ve-insp-sub-size" min="24" max="96" step="2" value="${subFontSize}">
              </label>
              <div class="ve-pair">
                <label class="ve-field">
                  <span>글자 굵기</span>
                  <select id="ve-insp-sub-weight">
                    <option value="400" ${subWeight === '400' ? 'selected' : ''}>보통 (400)</option>
                    <option value="700" ${subWeight === '700' ? 'selected' : ''}>굵게 (700)</option>
                    <option value="800" ${subWeight === '800' ? 'selected' : ''}>더 굵게 (800)</option>
                    <option value="900" ${subWeight === '900' ? 'selected' : ''}>매우 굵게 (900)</option>
                  </select>
                </label>
                <label class="ve-field">
                  <span>정렬</span>
                  <select id="ve-insp-sub-align">
                    <option value="left" ${subAlign === 'left' ? 'selected' : ''}>왼쪽 정렬</option>
                    <option value="center" ${subAlign === 'center' ? 'selected' : ''}>가운데 정렬</option>
                    <option value="right" ${subAlign === 'right' ? 'selected' : ''}>오른쪽 정렬</option>
                  </select>
                </label>
              </div>
              <label class="ve-switch"><input type="checkbox" id="ve-insp-sub-italic" ${subItalic ? 'checked' : ''}><span>기울임 (Italic)</span></label>
              <div class="ve-pair">
                <label class="ve-field">
                  <span>자간 (<strong id="ve-insp-sub-ls-val">${subLetterSpacing}px</strong>)</span>
                  <input type="range" id="ve-insp-sub-letter-spacing" min="-2" max="12" step="0.5" value="${subLetterSpacing}">
                </label>
                <label class="ve-field">
                  <span>줄간격 (<strong id="ve-insp-sub-lh-val">${subLineHeight.toFixed(2)}</strong>)</span>
                  <input type="range" id="ve-insp-sub-line-height" min="1.0" max="2.0" step="0.05" value="${subLineHeight}">
                </label>
              </div>
            </div>

            <div class="ve-insp-section">
              <h4>색상 · 외곽선 · 배경</h4>
              <div class="ve-pair">
                <label class="ve-field"><span>글자색</span><input type="color" id="ve-insp-sub-color" value="${textHex}"></label>
                <label class="ve-field"><span>강조색 (**단어**)</span><input type="color" id="ve-insp-sub-highlight" value="${highlightHex}"></label>
              </div>
              <div class="ve-pair">
                <label class="ve-switch" style="align-self:end;padding-bottom:6px"><input type="checkbox" id="ve-insp-sub-stroke-enabled" ${strokeEnabled ? 'checked' : ''}><span>외곽선 사용</span></label>
                <label class="ve-field"><span>외곽선색</span><input type="color" id="ve-insp-sub-stroke" value="${strokeHex}" ${!strokeEnabled ? 'disabled' : ''}></label>
              </div>
              <label class="ve-field">
                <span>외곽선 두께 (<strong id="ve-insp-sub-sw-val">${strokeWidth}px</strong>)</span>
                <input type="range" id="ve-insp-sub-stroke-width" min="0" max="16" step="1" value="${strokeWidth}" ${!strokeEnabled ? 'disabled' : ''}>
              </label>
              <div class="ve-pair">
                <label class="ve-field"><span>배경색</span><input type="color" id="ve-insp-sub-bg" value="${bgHex}" ${bgTransparent ? 'disabled' : ''}></label>
                <label class="ve-switch" style="align-self:end;padding-bottom:6px"><input type="checkbox" id="ve-insp-sub-bg-none" ${bgTransparent ? 'checked' : ''}><span>배경 투명</span></label>
              </div>
              <div class="ve-pair">
                <label class="ve-field">
                  <span>배경 불투명도 (<strong id="ve-insp-sub-bgop-val">${bgOpacityPct}%</strong>)</span>
                  <input type="range" id="ve-insp-sub-bg-opacity" min="0" max="100" step="2" value="${bgOpacityPct}" ${bgTransparent ? 'disabled' : ''}>
                </label>
                <label class="ve-field">
                  <span>모서리 둥글기 (<strong id="ve-insp-sub-rad-val">${borderRadius}px</strong>)</span>
                  <input type="range" id="ve-insp-sub-radius" min="0" max="32" step="2" value="${borderRadius}" ${bgTransparent ? 'disabled' : ''}>
                </label>
              </div>
              <label class="ve-switch"><input type="checkbox" id="ve-insp-sub-shadow" ${shadowEnabled ? 'checked' : ''}><span>그림자 효과</span></label>
            </div>

            <div class="ve-insp-section">
              <h4>위치 · 애니메이션</h4>
              <div class="ve-sub-pos-row" role="group" aria-label="빠른 자막 위치">
                <button type="button" class="ve-btn ve-btn-outline ve-btn-xs" data-sub-pos="top">상단</button>
                <button type="button" class="ve-btn ve-btn-outline ve-btn-xs" data-sub-pos="middle">중앙</button>
                <button type="button" class="ve-btn ve-btn-outline ve-btn-xs" data-sub-pos="bottom">하단</button>
              </div>
              <label class="ve-field">
                <span>등장 효과</span>
                <select id="ve-insp-sub-anim">
                  ${animList.map((a) => `<option value="${escapeHtml(a.value)}" ${(sub.animation || 'none') === a.value ? 'selected' : ''}>${escapeHtml(a.label)}</option>`).join('')}
                </select>
              </label>
              <label class="ve-field">
                <span>퇴장 효과</span>
                <select id="ve-insp-sub-out-anim">
                  ${outAnimList.map((a) => `<option value="${escapeHtml(a.value)}" ${(sub.outAnimation || 'none') === a.value ? 'selected' : ''}>${escapeHtml(a.label)}</option>`).join('')}
                </select>
              </label>
            </div>

            <div class="ve-insp-section">
              <h4>표시 시간 (초) · 빠른 작업</h4>
              <div class="ve-pair">
                <label class="ve-field"><span>시작</span><input type="number" id="ve-insp-sub-start" min="0" step="0.1" value="${subStart}"></label>
                <label class="ve-field"><span>끝</span><input type="number" id="ve-insp-sub-end" min="0.1" step="0.1" value="${subEnd}"></label>
              </div>
              <div class="ve-sub-quick-actions">
                <button type="button" id="ve-insp-sub-split" class="ve-btn ve-btn-outline ve-btn-xs">✂ 현재 위치 분할 (S)</button>
                <button type="button" id="ve-insp-sub-merge" class="ve-btn ve-btn-outline ve-btn-xs" ${Shortcuts && Shortcuts.findMergeCandidate && Shortcuts.findMergeCandidate(state, { type: 'subtitle', id: sub.id }) ? '' : 'disabled'}>🔗 인접 자막 합치기 (G)</button>
              </div>
              <button type="button" id="ve-insp-sub-dup" class="ve-btn ve-btn-outline ve-btn-xs ve-btn-full">📋 자막 복제 (Ctrl+D)</button>
              <p class="ve-help-note">프리뷰 캔버스에서 드래그하면 중앙 정렬 스냅이 적용되며, 타임라인 양끝 핸들로 길이를 조절할 수 있습니다.</p>
              <button type="button" id="ve-insp-delete" class="ve-btn ve-btn-danger-soft ve-btn-full ve-btn-sm">🗑 이 자막 삭제</button>
            </div>
          `;
          bindSubtitleInspectorEvents(sub.id);
          return;
        }
      }

      if (selection.type === 'mask') {
        const mask = (state.masks || []).find((m) => m.id === selection.id);
        if (mask) {
          if (titleEl) titleEl.textContent = '초상권 보호 영역';
          if (badgeEl) badgeEl.textContent = '초상권';
          const parentClip = (state.clips || []).find((c) => c.id === mask.clipId);
          const isVideoClip = Boolean(parentClip && parentClip.kind === 'video');
          const isTrackingThis = Boolean(trackingSession && trackingSession.active && trackingSession.maskId === mask.id);
          const kfs = Array.isArray(mask.keyframes) ? mask.keyframes.slice().sort((a, b) => safeNum(a && a.t, 0) - safeNum(b && b.t, 0)) : [];
          const maskStrength = Math.round(safeNum(mask.strength, 16, 6, 44));
          const maskLocalStart = round3(safeNum(mask.localStart, 0, 0));
          const maskLocalEnd = round3(safeNum(mask.localEnd, maskLocalStart + 1, 0.1));
          bodyEl.innerHTML = `
            <div class="ve-insp-section">
              <h4>가림 방식 · 모양</h4>
              <div class="ve-pair">
                <label class="ve-field">
                  <span>효과 종류</span>
                  <select id="ve-insp-mask-mode">
                    <option value="mosaic" ${(mask.mode || 'mosaic') === 'mosaic' ? 'selected' : ''}>모자이크</option>
                    <option value="blur" ${mask.mode === 'blur' ? 'selected' : ''}>부드러운 블러</option>
                    <option value="sticker" ${mask.mode === 'sticker' ? 'selected' : ''}>이모지 스티커</option>
                  </select>
                </label>
                <label class="ve-field">
                  <span>모양</span>
                  <select id="ve-insp-mask-shape">
                    <option value="ellipse" ${(mask.shape || 'ellipse') === 'ellipse' ? 'selected' : ''}>원형/타원</option>
                    <option value="rect" ${mask.shape === 'rect' ? 'selected' : ''}>사각형</option>
                  </select>
                </label>
              </div>
              ${mask.mode !== 'sticker' ? `
                <label class="ve-field">
                  <span>가림 강도 (${maskStrength})</span>
                  <input type="range" id="ve-insp-mask-strength" min="6" max="44" step="2" value="${maskStrength}">
                </label>
              ` : `
                <div class="ve-field">
                  <span>스티커 선택</span>
                  <div class="ve-sticker-grid">
                    ${STICKER_CHOICES.map((st) => `<button type="button" class="ve-sticker-btn ${mask.sticker === st ? 'active' : ''}" data-mask-sticker="${escapeHtml(st)}">${escapeHtml(st)}</button>`).join('')}
                  </div>
                </div>
              `}
            </div>

            <div class="ve-insp-section" id="ve-mask-track-section">
              <h4>🎯 자동 따라가기</h4>
              ${isVideoClip ? `
                <div class="ve-track-dir-row">
                  <button type="button" id="ve-mask-track-back" class="ve-btn ve-btn-outline ve-btn-xs" ${isTrackingThis ? 'disabled' : ''}>◀ 뒤로</button>
                  <button type="button" id="ve-mask-track-fwd" class="ve-btn ve-btn-primary ve-btn-xs" ${isTrackingThis ? 'disabled' : ''}>앞으로 ▶</button>
                  <button type="button" id="ve-mask-track-both" class="ve-btn ve-btn-accent ve-btn-xs" ${isTrackingThis ? 'disabled' : ''}>↔ 양방향</button>
                </div>
                <label class="ve-field">
                  <span>추적 정밀도</span>
                  <select id="ve-mask-track-preset" ${isTrackingThis ? 'disabled' : ''}>
                    <option value="fast">빠름 (0.25초 간격)</option>
                    <option value="balanced" selected>보통 (0.15초 간격 · 권장)</option>
                    <option value="precise">정밀 (0.08초 간격)</option>
                  </select>
                </label>
                <div class="ve-track-ai-head">
                  <label class="ve-switch">
                    <input type="checkbox" id="ve-mask-track-face-assist" ${faceAssistPrefs.enabled ? 'checked' : ''} ${isTrackingThis ? 'disabled' : ''}>
                    <span>AI 얼굴 보조</span>
                  </label>
                  <span id="ve-track-ai-badge" class="ve-ai-badge ${escapeHtml(getFaceEngineBadgeInfo().cls)}">${escapeHtml(getFaceEngineBadgeInfo().text)}</span>
                </div>
                <div id="ve-mask-track-ai-opts" class="ve-track-ai-opts" ${faceAssistPrefs.enabled ? '' : 'hidden'}>
                  <label class="ve-field">
                    <span>가림·추적 범위</span>
                    <select id="ve-mask-track-target-mode" ${isTrackingThis ? 'disabled' : ''}>
                      <option value="face" ${faceAssistPrefs.targetMode !== 'head' ? 'selected' : ''}>🙂 얼굴 중심</option>
                      <option value="head" ${faceAssistPrefs.targetMode === 'head' ? 'selected' : ''}>🧒 머리 전체 (머리카락·뒤통수)</option>
                    </select>
                  </label>
                  <button type="button" id="ve-mask-expand-head-btn" class="ve-btn ve-btn-outline ve-btn-xs ve-btn-full" ${isTrackingThis ? 'disabled' : ''} title="현재 얼굴 크기의 모자이크 박스를 머리카락·귀·턱까지 덮는 머리 전체 크기로 즉시 확장합니다">🧒 현재 박스 → 머리 전체로 확장</button>
                  <div class="ve-pair">
                    <label class="ve-field">
                      <span>AI 감지 감도</span>
                      <select id="ve-mask-track-sensitivity" ${isTrackingThis ? 'disabled' : ''}>
                        <option value="sensitive" ${faceAssistPrefs.sensitivity === 'sensitive' ? 'selected' : ''}>민감 (작은·측면)</option>
                        <option value="normal" ${faceAssistPrefs.sensitivity === 'normal' ? 'selected' : ''}>기본 (권장)</option>
                        <option value="strict" ${faceAssistPrefs.sensitivity === 'strict' ? 'selected' : ''}>엄격 (정면만)</option>
                      </select>
                    </label>
                    <label class="ve-field">
                      <span>얼굴 가림 여백</span>
                      <select id="ve-mask-track-padding" ${isTrackingThis ? 'disabled' : ''}>
                        <option value="0.1" ${Math.abs(faceAssistPrefs.padding - 0.1) < 0.02 ? 'selected' : ''}>타이트 (10%)</option>
                        <option value="0.18" ${Math.abs(faceAssistPrefs.padding - 0.18) < 0.02 ? 'selected' : ''}>기본 (18%)</option>
                        <option value="0.3" ${Math.abs(faceAssistPrefs.padding - 0.3) < 0.02 ? 'selected' : ''}>넉넉 (30%)</option>
                      </select>
                    </label>
                  </div>
                  <label class="ve-switch ve-switch-compact" title="얼굴이 아닌 배경 사물·장난감·옷 패턴으로 모자이크가 튀어 나가는 현상을 차단합니다 (뒷모습·명찰 추적 시 해제)">
                    <input type="checkbox" id="ve-mask-track-face-only" ${faceAssistPrefs.faceOnlyMode ? 'checked' : ''} ${isTrackingThis ? 'disabled' : ''}>
                    <span>얼굴 외 사물 추적 차단</span>
                  </label>
                  <label class="ve-switch ve-switch-compact" title="전체 화면에서 작은 아이 얼굴이 안 잡힐 때 주변을 3배 확대 크롭해 AI 재탐지">
                    <input type="checkbox" id="ve-mask-track-roi" ${faceAssistPrefs.roiAssist ? 'checked' : ''} ${isTrackingThis ? 'disabled' : ''}>
                    <span>작은 얼굴 확대 재탐지 (ROI)</span>
                  </label>
                </div>
                <div id="ve-mask-track-progress" class="ve-track-progress" ${isTrackingThis ? '' : 'hidden'}>
                  <div class="ve-track-progress-top">
                    <span id="ve-mask-track-phase">${isTrackingThis ? escapeHtml(TRACK_PHASE_LABELS[trackingSession.phase] || '추적 중...') : '준비 중...'}</span>
                    <span id="ve-mask-track-pct">${isTrackingThis ? `${trackingSession.percent || 0}%` : '0%'}</span>
                  </div>
                  <div class="ve-track-progress-track">
                    <div id="ve-mask-track-bar" class="ve-track-progress-bar" style="width:${isTrackingThis ? `${trackingSession.percent || 0}%` : '0%'};"></div>
                  </div>
                  <button type="button" id="ve-mask-track-cancel" class="ve-btn ve-btn-danger-soft ve-btn-xs ve-btn-full">추적 취소</button>
                </div>
              ` : `
                <p class="ve-help-note" style="margin-top:0;">사진 클립은 정지 이미지이므로 자동 추적이 필요하지 않습니다.</p>
              `}
            </div>

            <div class="ve-insp-section">
              <h4>클립 내 노출 구간 (원본 초)</h4>
              <div class="ve-pair">
                <label class="ve-field"><span>로컬 시작</span><input type="number" id="ve-insp-mask-start" min="0" step="0.1" value="${maskLocalStart}"></label>
                <label class="ve-field"><span>로컬 끝</span><input type="number" id="ve-insp-mask-end" min="0.1" step="0.1" value="${maskLocalEnd}"></label>
              </div>
              <div class="ve-sub-quick-actions">
                <button type="button" id="ve-insp-mask-split" class="ve-btn ve-btn-outline ve-btn-xs">✂ 현재 위치 분할 (S)</button>
                <button type="button" id="ve-insp-mask-merge" class="ve-btn ve-btn-outline ve-btn-xs" ${Shortcuts && Shortcuts.findMergeCandidate && Shortcuts.findMergeCandidate(state, { type: 'mask', id: mask.id }) ? '' : 'disabled'}>🔗 인접 가림 합치기 (G)</button>
              </div>
            </div>

            <div class="ve-insp-section">
              <h4>움직임 추적 키프레임 (${kfs.length})</h4>
              <button type="button" id="ve-insp-mask-add-kf" class="ve-btn ve-btn-primary ve-btn-sm ve-btn-full">◆ 현재 시점 키프레임 추가/갱신 (F)</button>
              <div class="ve-kf-list">
                ${kfs.map((kf, idx) => `
                  <div class="ve-kf-item">
                    <span>#${idx + 1} · ${round3(safeNum(kf && kf.t, 0, 0)).toFixed(2)}s (${Math.round(safeNum(kf && kf.x, 0, 0, 1) * 100)}%, ${Math.round(safeNum(kf && kf.y, 0, 0, 1) * 100)}%)</span>
                    <div>
                      ${kfs.length > 1 ? `<button type="button" class="ve-btn ve-btn-danger-soft ve-btn-xs" data-del-kf="${idx}">삭제</button>` : ''}
                    </div>
                  </div>
                `).join('')}
              </div>
              <p class="ve-help-note">캔버스에서 박스를 드래그하거나 우하단 점을 끌어 크기를 바꾸면 현재 시점 키프레임이 자동 기록됩니다.</p>
              <button type="button" id="ve-insp-delete" class="ve-btn ve-btn-danger-soft ve-btn-full ve-btn-sm">🗑 이 가림 영역 삭제</button>
            </div>
          `;
          bindMaskInspectorEvents(mask.id);
          return;
        }
      }

      if (selection.type === 'audio') {
        const track = (state.audioTracks || []).find((t) => t.id === selection.id);
        if (track) {
          if (titleEl) titleEl.textContent = track.name || track.presetId || '오디오 트랙';
          if (badgeEl) badgeEl.textContent = track.role === 'sfx' ? '효과음' : 'BGM';
          const audVolPct = Math.round(safeNum(track.volume, 0.5, 0, 1.5) * 100);
          const audFadeIn = round3(safeNum(track.fadeIn, 0, 0, 10));
          const audFadeOut = round3(safeNum(track.fadeOut, 0, 0, 10));
          const audStart = round3(safeNum(track.start, 0, 0));
          bodyEl.innerHTML = `
            <div class="ve-insp-section">
              <h4>볼륨 · 페이드</h4>
              <label class="ve-switch"><input type="checkbox" id="ve-insp-aud-muted" ${track.muted ? 'checked' : ''}><span>음소거</span></label>
              <label class="ve-field">
                <span>볼륨 (${audVolPct}%)</span>
                <input type="range" id="ve-insp-aud-vol" min="0" max="150" step="5" value="${audVolPct}">
              </label>
              <div class="ve-pair">
                <label class="ve-field"><span>페이드 인 (초)</span><input type="number" id="ve-insp-aud-fi" min="0" max="10" step="0.2" value="${audFadeIn}"></label>
                <label class="ve-field"><span>페이드 아웃 (초)</span><input type="number" id="ve-insp-aud-fo" min="0" max="10" step="0.2" value="${audFadeOut}"></label>
              </div>
            </div>

            <div class="ve-insp-section">
              <h4>배치 · 반복 · 분할</h4>
              <label class="ve-field"><span>시작 시각 (초)</span><input type="number" id="ve-insp-aud-start" min="0" step="0.1" value="${audStart}"></label>
              <label class="ve-switch"><input type="checkbox" id="ve-insp-aud-loop" ${track.loop ? 'checked' : ''}><span>영상 끝까지 반복 재생</span></label>
              <div class="ve-sub-quick-actions">
                <button type="button" id="ve-insp-aud-split" class="ve-btn ve-btn-outline ve-btn-xs">✂ 현재 위치 분할 (S)</button>
                <button type="button" id="ve-insp-aud-merge" class="ve-btn ve-btn-outline ve-btn-xs" ${Shortcuts && Shortcuts.findMergeCandidate && Shortcuts.findMergeCandidate(state, { type: 'audio', id: track.id }) ? '' : 'disabled'}>🔗 인접 오디오 합치기 (G)</button>
              </div>
              <button type="button" id="ve-insp-delete" class="ve-btn ve-btn-danger-soft ve-btn-full ve-btn-sm">🗑 이 오디오 삭제</button>
            </div>
          `;
          bindAudioInspectorEvents(track.id);
          return;
        }
      }

      // 기본 상태: 프로젝트 요약 & 단축키 안내
      if (titleEl) titleEl.textContent = '프로젝트 요약';
      if (badgeEl) badgeEl.textContent = (state.settings && state.settings.aspect) || '16:9';
      const tpl = State.BRAND_TEMPLATES[state.brand && state.brand.templateKey] || State.BRAND_TEMPLATES.culture;
      const sumW = Math.round(safeNum(state.settings && state.settings.width, 1920, 1));
      const sumH = Math.round(safeNum(state.settings && state.settings.height, 1080, 1));
      const sumFps = Math.round(safeNum(state.settings && state.settings.fps, 30, 1, 60));
      bodyEl.innerHTML = `
        <div class="ve-insp-section">
          <h4>현재 구성</h4>
          <div class="ve-summary-box">
            <div><strong>해상도:</strong> ${sumW}×${sumH} (${sumFps}fps)</div>
            <div><strong>총 길이:</strong> ${formatTime(tl.totalDuration)}</div>
            <div><strong>브랜드 테마:</strong> ${escapeHtml(tpl.label)}</div>
            <div><strong>클립 / 자막 / 가림 / 오디오:</strong> ${(state.clips || []).length} / ${(state.subtitles || []).length} / ${(state.masks || []).length} / ${(state.audioTracks || []).length}</div>
            <div><strong>연결 게시글:</strong> ${state.linkedPost ? escapeHtml(state.linkedPost.title) : '없음'}</div>
          </div>
        </div>
        <div class="ve-insp-section">
          <h4>빠른 단축키</h4>
          <p class="ve-help-note">
            • <strong>Space / J·K·L</strong>: 재생 · 셔틀 (1x/2x/역재생)<br>
            • <strong>← / → (Shift)</strong>: 1프레임 / 1초 이동 · <strong>[ / ]</strong>: 컷 점프<br>
            • <strong>S / G</strong>: 선택 항목 개별 분할 / 인접 항목 합치기 · <strong>I / O</strong>: 시작/끝 트림<br>
            • <strong>T / B / F</strong>: 자막 / 모자이크 / 키프레임 추가<br>
            • <strong>1~5</strong>: 좌측 도구 탭 전환 · <strong>+ / - / 0</strong>: 줌<br>
            • <strong>Ctrl+C/V/D/S</strong>: 복사 · 붙여넣기 · 복제 · 저장<br>
            • <strong>?</strong>: 전체 단축키 안내 모달 열기
          </p>
        </div>
      `;
    }

    function bindClipInspectorEvents(clipId) {
      const updateClip = (mutator) => {
        store.dispatch((draft) => {
          const c = (draft.clips || []).find((x) => x.id === clipId);
          if (c) mutator(c, draft);
        });
      };

      const trimStartEl = $('ve-insp-trim-start');
      const trimEndEl = $('ve-insp-trim-end');
      if (trimStartEl && trimEndEl) {
        trimStartEl.addEventListener('change', () => {
          const v = Math.max(0, Number(trimStartEl.value) || 0);
          updateClip((c) => {
            const end = Number.isFinite(c.trimEnd) ? c.trimEnd : (c.duration || 4);
            c.trimStart = round3(Math.min(v, end - 0.1));
            c.duration = round3(end - c.trimStart);
          });
        });
        trimEndEl.addEventListener('change', () => {
          const v = Math.max(0.1, Number(trimEndEl.value) || 0.1);
          updateClip((c, draft) => {
            const start = Number.isFinite(c.trimStart) ? c.trimStart : 0;
            const asset = (draft.assets || []).find((a) => a && a.id === c.assetId);
            const assetDur = asset && Number.isFinite(asset.duration) && asset.duration > 0 ? asset.duration : 0;
            const maxEnd = assetDur > 0 ? Math.max(start + 0.1, assetDur) : Infinity;
            c.trimEnd = round3(clamp(v, start + 0.1, maxEnd));
            c.duration = round3(c.trimEnd - start);
          });
        });
      }

      const imgDurEl = $('ve-insp-img-dur');
      if (imgDurEl) {
        imgDurEl.addEventListener('change', () => {
          const v = clamp(Number(imgDurEl.value) || 4, 0.5, 60);
          updateClip((c) => {
            c.trimStart = 0;
            c.trimEnd = round3(v);
            c.duration = round3(v);
          });
        });
      }

      const applySpeed = (spd) => {
        const val = clamp(Number(spd) || 1.0, 0.5, 2.0);
        store.dispatch((draft) => State.setClipSpeed(draft, clipId, val));
        if (val !== 1.0) {
          showToast(`배속을 ${val.toFixed(1)}x로 변경하여 원본 소리를 자동 음소거했습니다.`, 'info');
        }
      };

      const speedEl = $('ve-insp-speed');
      if (speedEl) {
        speedEl.addEventListener('input', () => {
          const lbl = $('ve-insp-speed-val');
          if (lbl) lbl.textContent = `${Number(speedEl.value).toFixed(1)}x`;
        });
        speedEl.addEventListener('change', () => applySpeed(speedEl.value));
      }
      document.querySelectorAll('[data-clip-speed]').forEach((btn) => {
        btn.addEventListener('click', () => applySpeed(btn.dataset.clipSpeed));
      });

      const mutedEl = $('ve-insp-muted');
      if (mutedEl) {
        mutedEl.addEventListener('change', () => {
          updateClip((c) => { c.muted = mutedEl.checked; });
        });
      }

      const volEl = $('ve-insp-vol');
      if (volEl) {
        volEl.addEventListener('change', () => {
          updateClip((c) => { c.volume = round3((Number(volEl.value) || 0) / 100); });
        });
      }

      const fitEl = $('ve-insp-fit');
      if (fitEl) {
        fitEl.addEventListener('change', () => {
          updateClip((c) => { c.fitMode = fitEl.value; });
        });
      }

      const kbEl = $('ve-insp-kenburns');
      if (kbEl) {
        kbEl.addEventListener('change', () => {
          updateClip((c) => { c.kenBurns = kbEl.checked; });
        });
      }

      const trTypeEl = $('ve-insp-tr-type');
      const trDurEl = $('ve-insp-tr-dur');
      if (trTypeEl && trDurEl) {
        const saveTr = () => {
          updateClip((c) => {
            c.transitionIn = {
              type: trTypeEl.value,
              duration: clamp(Number(trDurEl.value) || 0.4, 0.1, 2.0),
            };
          });
        };
        trTypeEl.addEventListener('change', saveTr);
        trDurEl.addEventListener('change', saveTr);
      }

      const trPreviewBtn = $('ve-insp-tr-preview');
      if (trPreviewBtn) {
        trPreviewBtn.addEventListener('click', () => {
          const state = store.getState();
          const tl = State.computeTimeline(state);
          const seg = tl.segments.find((s) => s.kind === 'clip' && s.clipId === clipId);
          const clip = (state.clips || []).find((c) => c.id === clipId);
          if (!seg || !clip) return;
          const trDurVal = clamp(Number(clip.transitionIn && clip.transitionIn.duration) || 0.4, 0.1, 2.0);
          stopPlayback();
          const previewStart = Math.max(0, round3(seg.start - 0.4));
          setCurrentTime(previewStart);
          startPlayback();
          const playMs = Math.round(Math.max(1.5, trDurVal + 1.0) * 1000);
          trPreviewTimer = setTimeout(() => {
            if (isPlaying) stopPlayback();
          }, playMs);
        });
      }

      const trApplyAllBtn = $('ve-insp-tr-apply-all');
      if (trApplyAllBtn) {
        trApplyAllBtn.addEventListener('click', () => {
          const state = store.getState();
          const clip = (state.clips || []).find((c) => c.id === clipId);
          const clips = state.clips || [];
          if (!clip || clips.length === 0) return;
          const trToApply = {
            type: (clip.transitionIn && clip.transitionIn.type) || 'none',
            duration: clamp(Number(clip.transitionIn && clip.transitionIn.duration) || 0.4, 0.1, 2.0),
          };
          store.dispatch((draft) => {
            (draft.clips || []).forEach((c) => {
              c.transitionIn = { type: trToApply.type, duration: trToApply.duration };
            });
          });
          const meta = getTransitionMeta(trToApply.type);
          showToast(`'${meta.label}' 전환을 모든 클립(${clips.length}개)에 일괄 적용했습니다.`, 'ok');
        });
      }

      const brightEl = $('ve-insp-bright');
      const contrastEl = $('ve-insp-contrast');
      const sharpEl = $('ve-insp-sharp');
      const saveColor = () => {
        updateClip((c) => {
          c.color = {
            brightness: Number(brightEl.value) || 100,
            contrast: Number(contrastEl.value) || 100,
            sharpness: Number(sharpEl.value) || 0,
          };
        });
      };
      if (brightEl) brightEl.addEventListener('change', saveColor);
      if (contrastEl) contrastEl.addEventListener('change', saveColor);
      if (sharpEl) sharpEl.addEventListener('change', saveColor);

      const moveClip = (delta) => {
        store.dispatch((draft) => {
          const idx = (draft.clips || []).findIndex((c) => c.id === clipId);
          const target = idx + delta;
          if (idx < 0 || target < 0 || target >= draft.clips.length) return;
          const [moved] = draft.clips.splice(idx, 1);
          draft.clips.splice(target, 0, moved);
        });
      };
      const clipSplitBtn = $('ve-insp-clip-split');
      const clipMergeBtn = $('ve-insp-clip-merge');
      if (clipSplitBtn) clipSplitBtn.addEventListener('click', () => splitActiveClipAtCurrentTime('clip', clipId));
      if (clipMergeBtn) clipMergeBtn.addEventListener('click', () => mergeSelectedItem('clip', clipId));

      const prevBtn = $('ve-insp-clip-prev');
      const nextBtn = $('ve-insp-clip-next');
      if (prevBtn) prevBtn.addEventListener('click', () => moveClip(-1));
      if (nextBtn) nextBtn.addEventListener('click', () => moveClip(1));

      const delBtn = $('ve-insp-delete');
      if (delBtn) delBtn.addEventListener('click', deleteSelectedItem);

      const detachAudioBtn = $('ve-insp-detach-audio');
      if (detachAudioBtn) detachAudioBtn.addEventListener('click', () => detachClipAudioToTimeline(clipId, detachAudioBtn));
      const extractWavBtn = $('ve-insp-extract-wav');
      if (extractWavBtn) extractWavBtn.addEventListener('click', () => downloadClipAudioWav(clipId, extractWavBtn));
      const muteVideoBtn = $('ve-insp-export-mute-video');
      if (muteVideoBtn) {
        muteVideoBtn.addEventListener('click', () => {
          openExportModal({ videoOnly: true });
        });
      }
      const captureRawBtn = $('ve-insp-capture-raw-frame');
      if (captureRawBtn) captureRawBtn.addEventListener('click', () => captureClipFramePng(clipId, 'original', captureRawBtn));
      const captureEditedBtn = $('ve-insp-capture-edited-frame');
      if (captureEditedBtn) captureEditedBtn.addEventListener('click', () => captureClipFramePng(clipId, 'edited', captureEditedBtn));
    }

    function stripFileExtension(name) {
      return String(name || 'clip').replace(/\.[^/.]+$/, '').replace(/[\\/:*?"<>|]/g, '_') || 'clip';
    }

    async function detachClipAudioToTimeline(clipId, triggerBtn) {
      if (!Export || typeof Export.extractAudioWavFromAsset !== 'function') {
        showToast('오디오 분리 모듈이 로드되지 않았습니다.', 'warn');
        return;
      }
      const state = store.getState();
      const clip = (state.clips || []).find((c) => c.id === clipId);
      if (!clip || clip.kind !== 'video') {
        showToast('음성 분리는 영상 클립에서만 사용할 수 있습니다.', 'warn');
        return;
      }
      const file = mediaPool.getFile(clip.assetId);
      if (!file) {
        showToast('원본 영상 파일이 연결되어 있지 않습니다. 원본 미디어를 다시 연결해 주세요.', 'warn');
        return;
      }
      const prevLabel = triggerBtn ? triggerBtn.textContent : '';
      if (triggerBtn) {
        triggerBtn.disabled = true;
        triggerBtn.textContent = '🔊 음성 추출 중...';
      }
      try {
        stopPlayback();
        const asset = (state.assets || []).find((a) => a.id === clip.assetId);
        const trimStart = safeNum(clip.trimStart, 0, 0);
        const trimEnd = safeNum(clip.trimEnd, clip.duration || 0, 0);
        const extracted = await Export.extractAudioWavFromAsset(file, {
          trimStart,
          trimEnd: trimEnd > trimStart ? trimEnd : undefined,
        });
        if (!extracted || !extracted.ok || !extracted.blob) {
          showToast('이 영상에는 분리할 원본 음성(오디오 트랙)이 없습니다.', 'warn');
          return;
        }
        const baseName = stripFileExtension(clip.name || (asset && asset.name) || 'clip');
        const wavName = `${baseName}_음성.wav`;
        const wavFile = typeof File === 'function' ? new File([extracted.blob], wavName, { type: 'audio/wav' }) : extracted.blob;
        const newAssetId = makeId('ast');
        await mediaPool.registerBlob(newAssetId, wavFile, 'audio');

        const latestState = store.getState();
        const tl = State.computeTimeline(latestState);
        const seg = tl.segments.find((s) => s.kind === 'clip' && s.clipId === clipId);
        const newTrackId = makeId('aud');
        const trackStart = round3(seg ? seg.start : currentTime);
        const trackDur = round3(seg ? seg.duration : extracted.duration || 1);

        store.dispatch((draft) => {
          draft.assets.push({
            id: newAssetId,
            kind: 'audio',
            name: wavName,
            mime: 'audio/wav',
            size: extracted.byteLength || wavFile.size || 0,
            width: 0,
            height: 0,
            duration: round3(extracted.duration || trackDur),
          });
          const targetClip = (draft.clips || []).find((c) => c.id === clipId);
          if (targetClip) targetClip.muted = true;
          draft.audioTracks.push({
            id: newTrackId,
            role: 'bgm',
            sourceType: 'upload',
            assetId: newAssetId,
            name: wavName,
            start: trackStart,
            duration: trackDur,
            sourceOffset: 0,
            volume: safeNum(clip.volume, 1, 0, 1.5),
            fadeIn: 0,
            fadeOut: 0,
            loop: false,
            muted: false,
          });
        });

        selectItem('audio', newTrackId);
        showToast(`원본 영상에서 음성('${wavName}')을 분리했습니다. 영상은 음소거되었으며 하단 오디오 트랙에서 따로 편집할 수 있습니다.`, 'ok');
      } catch (err) {
        showToast(`음성 분리 실패: ${err && err.message ? err.message : String(err)}`, 'error');
      } finally {
        if (triggerBtn) {
          triggerBtn.disabled = false;
          triggerBtn.textContent = prevLabel || '🔊 타임라인에 음성 분리';
        }
      }
    }

    async function downloadClipAudioWav(clipId, triggerBtn) {
      if (!Export || typeof Export.extractAudioWavFromAsset !== 'function') {
        showToast('오디오 추출 모듈이 로드되지 않았습니다.', 'warn');
        return;
      }
      const state = store.getState();
      const clip = (state.clips || []).find((c) => c.id === clipId);
      if (!clip || clip.kind !== 'video') {
        showToast('음성 추출은 영상 클립에서만 사용할 수 있습니다.', 'warn');
        return;
      }
      const file = mediaPool.getFile(clip.assetId);
      if (!file) {
        showToast('원본 영상 파일이 연결되어 있지 않습니다.', 'warn');
        return;
      }
      const prevLabel = triggerBtn ? triggerBtn.textContent : '';
      if (triggerBtn) {
        triggerBtn.disabled = true;
        triggerBtn.textContent = '🎵 추출 중...';
      }
      try {
        const asset = (state.assets || []).find((a) => a.id === clip.assetId);
        const trimStart = safeNum(clip.trimStart, 0, 0);
        const trimEnd = safeNum(clip.trimEnd, clip.duration || 0, 0);
        const extracted = await Export.extractAudioWavFromAsset(file, {
          trimStart,
          trimEnd: trimEnd > trimStart ? trimEnd : undefined,
          volume: safeNum(clip.volume, 1, 0, 1.5),
        });
        if (!extracted || !extracted.ok || !extracted.blob) {
          showToast('이 영상에는 추출할 원본 음성(오디오 트랙)이 없습니다.', 'warn');
          return;
        }
        const baseName = stripFileExtension(clip.name || (asset && asset.name) || 'clip');
        const wavName = `${baseName}_음성.wav`;
        triggerDownloadBlob(extracted.blob, wavName);
        showToast(`음성 파일 '${wavName}' (${formatBytes(extracted.byteLength)}) 다운로드를 시작합니다.`, 'ok');
      } catch (err) {
        showToast(`음성 WAV 저장 실패: ${err && err.message ? err.message : String(err)}`, 'error');
      } finally {
        if (triggerBtn) {
          triggerBtn.disabled = false;
          triggerBtn.textContent = prevLabel || '🎵 음성 WAV 저장';
        }
      }
    }

    async function captureClipFramePng(clipId, mode, triggerBtn) {
      if (!Export || typeof Export.captureVisualFrameImage !== 'function') {
        showToast('프레임 이미지 캡처 모듈이 로드되지 않았습니다.', 'warn');
        return;
      }
      const state = store.getState();
      const clip = (state.clips || []).find((c) => c.id === clipId);
      if (!clip) return;
      const asset = (state.assets || []).find((a) => a.id === clip.assetId);
      const baseName = stripFileExtension(clip.name || (asset && asset.name) || state.name || 'frame');
      const timeTag = formatTime(currentTime).replace(/[:.]/g, '-');
      const prevLabel = triggerBtn ? triggerBtn.textContent : '';
      if (triggerBtn) {
        triggerBtn.disabled = true;
        triggerBtn.textContent = '📷 저장 중...';
      }
      try {
        stopPlayback();
        let captured = null;
        if (mode === 'original') {
          const mediaEl = mediaPool.getMediaElement(clip.assetId);
          if (!mediaEl) {
            showToast('원본 미디어가 준비되지 않았습니다.', 'warn');
            return;
          }
          if (clip.kind === 'video') {
            const tl = State.computeTimeline(state);
            const seg = tl.segments.find((s) => s.kind === 'clip' && s.clipId === clipId);
            const trimStart = safeNum(clip.trimStart, 0, 0);
            const localT = seg && currentTime >= seg.start && currentTime <= seg.end
              ? clamp(trimStart + (currentTime - seg.start) * (seg.speed || 1), trimStart, Math.max(trimStart, safeNum(clip.trimEnd, seg.duration, 0)))
              : trimStart;
            if (Math.abs((mediaEl.currentTime || 0) - localT) > 0.03) {
              await new Promise((resolve) => {
                const done = () => resolve();
                const timer = setTimeout(done, 1200);
                mediaEl.addEventListener('seeked', () => { clearTimeout(timer); done(); }, { once: true });
                try { mediaEl.currentTime = localT; } catch (_) { clearTimeout(timer); done(); }
              });
            }
          }
          captured = await Export.captureVisualFrameImage(mediaEl, { format: 'png' });
          const fname = `${baseName}_원본프레임_${timeTag}.png`;
          triggerDownloadBlob(captured.blob, fname);
          showToast(`원본 프레임 이미지 '${fname}' (${captured.width}×${captured.height}) 저장을 시작합니다.`, 'ok');
        } else {
          // 편집 적용 화면(색보정·모자이크·자막·워터마크 포함, 선택 핸들 제외)을 깨끗하게 렌더해 PNG 저장
          const outW = (state.settings && state.settings.width) || 1280;
          const outH = (state.settings && state.settings.height) || 720;
          const off = document.createElement('canvas');
          off.width = outW;
          off.height = outH;
          const offCtx = off.getContext('2d');
          Render.renderFrame(offCtx, state, currentTime, {
            getMediaElement: (id) => mediaPool.getMediaElement(id),
            getLogoImage: () => mediaPool.getLogoImage(),
          }, {
            width: outW,
            height: outH,
            showOverlayHandles: false,
          });
          captured = await Export.captureVisualFrameImage(off, { format: 'png', width: outW, height: outH });
          const fname = `${baseName}_편집화면_${timeTag}.png`;
          triggerDownloadBlob(captured.blob, fname);
          showToast(`편집 화면 이미지 '${fname}' (${captured.width}×${captured.height}) 저장을 시작합니다.`, 'ok');
        }
      } catch (err) {
        showToast(`프레임 이미지 저장 실패: ${err && err.message ? err.message : String(err)}`, 'error');
      } finally {
        if (triggerBtn) {
          triggerBtn.disabled = false;
          triggerBtn.textContent = prevLabel || (mode === 'original' ? '📷 원본 프레임 PNG' : '🖼 편집 화면 PNG');
        }
      }
    }

    function bindSubtitleInspectorEvents(subId) {
      const updateSub = (mutator) => {
        store.dispatch((draft) => {
          const s = (draft.subtitles || []).find((x) => x.id === subId);
          if (s) mutator(s);
        });
      };

      document.querySelectorAll('[data-sub-preset]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const key = btn.dataset.subPreset;
          if (!Subtitles || typeof Subtitles.applySubtitlePreset !== 'function') return;
          store.dispatch((draft) => {
            const idx = (draft.subtitles || []).findIndex((x) => x.id === subId);
            if (idx >= 0) {
              draft.subtitles[idx] = Subtitles.applySubtitlePreset(draft.subtitles[idx], key);
            }
          });
          const preset = Subtitles.SUBTITLE_PRESETS && Subtitles.SUBTITLE_PRESETS[key];
          showToast(`'${preset ? preset.label : key}' 자막 프리셋을 적용했습니다.`, 'ok');
        });
      });

      const applyAllBtn = $('ve-insp-sub-apply-all');
      if (applyAllBtn) {
        applyAllBtn.addEventListener('click', () => {
          if (!Subtitles || typeof Subtitles.applyStyleToAllSubtitles !== 'function') return;
          const count = (store.getState().subtitles || []).length;
          if (count <= 1) {
            showToast('적용할 다른 자막이 없습니다.', 'info');
            return;
          }
          store.dispatch((draft) => Subtitles.applyStyleToAllSubtitles(draft, subId));
          showToast(`현재 자막 스타일을 전체 자막 ${count}개에 일괄 적용했습니다.`, 'ok');
        });
      }

      const textEl = $('ve-insp-sub-text');
      if (textEl) textEl.addEventListener('change', () => updateSub((s) => { s.text = textEl.value; }));
      const fontEl = $('ve-insp-sub-font');
      if (fontEl) fontEl.addEventListener('change', () => updateSub((s) => { s.fontFamily = fontEl.value; }));
      const sizeEl = $('ve-insp-sub-size');
      if (sizeEl) {
        sizeEl.addEventListener('input', () => {
          const lbl = $('ve-insp-sub-size-val');
          if (lbl) lbl.textContent = `${sizeEl.value}px`;
        });
        sizeEl.addEventListener('change', () => updateSub((s) => { s.fontSize = Number(sizeEl.value) || 52; }));
      }
      const weightEl = $('ve-insp-sub-weight');
      if (weightEl) weightEl.addEventListener('change', () => updateSub((s) => { s.fontWeight = weightEl.value; }));
      const alignEl = $('ve-insp-sub-align');
      if (alignEl) alignEl.addEventListener('change', () => updateSub((s) => { s.align = alignEl.value; }));
      const italicEl = $('ve-insp-sub-italic');
      if (italicEl) italicEl.addEventListener('change', () => updateSub((s) => { s.italic = italicEl.checked; }));

      const lsEl = $('ve-insp-sub-letter-spacing');
      if (lsEl) {
        lsEl.addEventListener('input', () => {
          const lbl = $('ve-insp-sub-ls-val');
          if (lbl) lbl.textContent = `${lsEl.value}px`;
        });
        lsEl.addEventListener('change', () => updateSub((s) => { s.letterSpacing = Number(lsEl.value) || 0; }));
      }
      const lhEl = $('ve-insp-sub-line-height');
      if (lhEl) {
        lhEl.addEventListener('input', () => {
          const lbl = $('ve-insp-sub-lh-val');
          if (lbl) lbl.textContent = Number(lhEl.value).toFixed(2);
        });
        lhEl.addEventListener('change', () => updateSub((s) => { s.lineHeight = clamp(Number(lhEl.value) || 1.32, 1.0, 2.0); }));
      }

      const colorEl = $('ve-insp-sub-color');
      if (colorEl) colorEl.addEventListener('change', () => updateSub((s) => { s.color = colorEl.value; }));
      const hlEl = $('ve-insp-sub-highlight');
      if (hlEl) hlEl.addEventListener('change', () => updateSub((s) => { s.highlightColor = hlEl.value; }));

      const strokeEnEl = $('ve-insp-sub-stroke-enabled');
      if (strokeEnEl) strokeEnEl.addEventListener('change', () => updateSub((s) => { s.strokeEnabled = strokeEnEl.checked; }));
      const strokeEl = $('ve-insp-sub-stroke');
      if (strokeEl) strokeEl.addEventListener('change', () => updateSub((s) => { s.strokeColor = strokeEl.value; }));
      const swEl = $('ve-insp-sub-stroke-width');
      if (swEl) {
        swEl.addEventListener('input', () => {
          const lbl = $('ve-insp-sub-sw-val');
          if (lbl) lbl.textContent = `${swEl.value}px`;
        });
        swEl.addEventListener('change', () => updateSub((s) => { s.strokeWidth = clamp(Number(swEl.value) || 0, 0, 16); }));
      }

      const bgEl = $('ve-insp-sub-bg');
      const bgNoneEl = $('ve-insp-sub-bg-none');
      const bgOpEl = $('ve-insp-sub-bg-opacity');
      const radEl = $('ve-insp-sub-radius');
      if (bgEl) {
        bgEl.addEventListener('change', () => {
          updateSub((s) => {
            s.bgColor = bgEl.value;
            if (!Number.isFinite(Number(s.bgOpacity)) || Number(s.bgOpacity) <= 0) {
              s.bgOpacity = 0.86;
            }
          });
        });
      }
      if (bgNoneEl) {
        bgNoneEl.addEventListener('change', () => {
          updateSub((s) => {
            if (bgNoneEl.checked) {
              s.bgColor = 'transparent';
              s.bgOpacity = 0;
            } else {
              s.bgColor = bgEl ? bgEl.value : '#172451';
              const curOp = bgOpEl ? Number(bgOpEl.value) / 100 : 0.86;
              s.bgOpacity = curOp > 0 ? round3(curOp) : 0.86;
            }
          });
        });
      }
      if (bgOpEl) {
        bgOpEl.addEventListener('input', () => {
          const lbl = $('ve-insp-sub-bgop-val');
          if (lbl) lbl.textContent = `${bgOpEl.value}%`;
        });
        bgOpEl.addEventListener('change', () => {
          const op = round3(clamp((Number(bgOpEl.value) || 0) / 100, 0, 1));
          updateSub((s) => {
            s.bgOpacity = op;
            if (op > 0 && s.bgColor === 'transparent') {
              s.bgColor = bgEl ? bgEl.value : '#172451';
            }
          });
        });
      }
      if (radEl) {
        radEl.addEventListener('input', () => {
          const lbl = $('ve-insp-sub-rad-val');
          if (lbl) lbl.textContent = `${radEl.value}px`;
        });
        radEl.addEventListener('change', () => updateSub((s) => { s.borderRadius = clamp(Number(radEl.value) || 0, 0, 32); }));
      }
      const shadowEl = $('ve-insp-sub-shadow');
      if (shadowEl) shadowEl.addEventListener('change', () => updateSub((s) => { s.shadowEnabled = shadowEl.checked; }));

      const posMap = { top: 0.14, middle: 0.5, bottom: 0.86 };
      document.querySelectorAll('[data-sub-pos]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const yVal = posMap[btn.dataset.subPos];
          if (yVal === undefined) return;
          updateSub((s) => {
            s.x = 0.5;
            s.y = yVal;
          });
        });
      });

      const animEl = $('ve-insp-sub-anim');
      if (animEl) animEl.addEventListener('change', () => updateSub((s) => { s.animation = animEl.value; }));
      const outAnimEl = $('ve-insp-sub-out-anim');
      if (outAnimEl) outAnimEl.addEventListener('change', () => updateSub((s) => { s.outAnimation = outAnimEl.value; }));

      const startEl = $('ve-insp-sub-start');
      const endEl = $('ve-insp-sub-end');
      if (startEl) {
        startEl.addEventListener('change', () => {
          const v = Math.max(0, Number(startEl.value) || 0);
          updateSub((s) => {
            s.start = round3(Math.min(v, Math.max(0, s.end - 0.1)));
          });
        });
      }
      if (endEl) {
        endEl.addEventListener('change', () => {
          const v = Math.max(0.1, Number(endEl.value) || 0.1);
          updateSub((s) => {
            s.end = round3(Math.max(s.start + 0.1, v));
          });
        });
      }

      const splitBtn = $('ve-insp-sub-split');
      if (splitBtn) {
        splitBtn.addEventListener('click', () => splitActiveClipAtCurrentTime('subtitle', subId));
      }

      const mergeBtn = $('ve-insp-sub-merge');
      if (mergeBtn) {
        mergeBtn.addEventListener('click', () => mergeSelectedItem('subtitle', subId));
      }

      const dupBtn = $('ve-insp-sub-dup');
      if (dupBtn) {
        dupBtn.addEventListener('click', () => duplicateSelectedItem());
      }

      const delBtn = $('ve-insp-delete');
      if (delBtn) delBtn.addEventListener('click', deleteSelectedItem);
    }

    function bindMaskInspectorEvents(maskId) {
      const updateMask = (mutator) => {
        store.dispatch((draft) => {
          const m = (draft.masks || []).find((x) => x.id === maskId);
          if (m) mutator(m, draft);
        });
      };

      const modeEl = $('ve-insp-mask-mode');
      if (modeEl) modeEl.addEventListener('change', () => updateMask((m) => { m.mode = modeEl.value; }));
      const shapeEl = $('ve-insp-mask-shape');
      if (shapeEl) shapeEl.addEventListener('change', () => updateMask((m) => { m.shape = shapeEl.value; }));
      const strEl = $('ve-insp-mask-strength');
      if (strEl) strEl.addEventListener('change', () => updateMask((m) => { m.strength = Number(strEl.value) || 16; }));

      document.querySelectorAll('[data-mask-sticker]').forEach((btn) => {
        btn.addEventListener('click', () => updateMask((m) => { m.sticker = btn.dataset.maskSticker; }));
      });

      const trackBackBtn = $('ve-mask-track-back');
      const trackFwdBtn = $('ve-mask-track-fwd');
      const trackBothBtn = $('ve-mask-track-both');
      const trackCancelBtn = $('ve-mask-track-cancel');
      if (trackBackBtn) trackBackBtn.addEventListener('click', () => startMaskTracking(maskId, 'backward'));
      if (trackFwdBtn) trackFwdBtn.addEventListener('click', () => startMaskTracking(maskId, 'forward'));
      if (trackBothBtn) trackBothBtn.addEventListener('click', () => startMaskTracking(maskId, 'both'));
      const faceAssistEl = $('ve-mask-track-face-assist');
      const aiOptsEl = $('ve-mask-track-ai-opts');
      if (faceAssistEl) {
        faceAssistEl.addEventListener('change', () => {
          faceAssistPrefs.enabled = faceAssistEl.checked;
          if (aiOptsEl) aiOptsEl.hidden = !faceAssistEl.checked;
        });
      }
      const targetModeEl = $('ve-mask-track-target-mode');
      if (targetModeEl) targetModeEl.addEventListener('change', () => syncTargetModeSelects(targetModeEl.value));
      const expandHeadBtn = $('ve-mask-expand-head-btn');
      if (expandHeadBtn) {
        expandHeadBtn.addEventListener('click', () => {
          if (!Tracker || typeof Tracker.expandFaceToHeadRect !== 'function') return;
          const st = store.getState();
          const m = (st.masks || []).find((x) => x.id === maskId);
          if (!m) return;
          const tl = State.computeTimeline(st);
          const seg = tl.segments.find((s) => s.kind === 'clip' && s.clipId === m.clipId);
          const clip = (st.clips || []).find((c) => c.id === m.clipId);
          const trimStart = clip && Number.isFinite(clip.trimStart) ? clip.trimStart : 0;
          let localT = m.localStart;
          if (seg && currentTime >= seg.start && currentTime <= seg.end) {
            localT = clamp(trimStart + (currentTime - seg.start) * (seg.speed || 1), m.localStart, m.localEnd);
          } else if (Array.isArray(m.keyframes) && m.keyframes.length > 0) {
            localT = m.keyframes[0].t;
          }
          const curRect = State.evaluateMaskAt(m, localT) || (m.keyframes && m.keyframes[0]);
          if (!curRect) return;
          const headRect = Tracker.expandFaceToHeadRect(curRect, faceAssistPrefs.padding);
          syncTargetModeSelects('head');
          store.dispatch((draft) => {
            const target = (draft.masks || []).find((x) => x.id === maskId);
            if (!target) return;
            upsertMaskKeyframe(target, round3(localT), {
              x: round3(headRect.x),
              y: round3(headRect.y),
              w: round3(headRect.w),
              h: round3(headRect.h),
            });
          });
          showToast('현재 모자이크 박스를 머리 전체(머리카락·귀 포함) 크기로 확장했습니다.', 'ok');
        });
      }
      const sensEl = $('ve-mask-track-sensitivity');
      if (sensEl) sensEl.addEventListener('change', () => { faceAssistPrefs.sensitivity = sensEl.value; });
      const padEl = $('ve-mask-track-padding');
      if (padEl) padEl.addEventListener('change', () => { faceAssistPrefs.padding = clamp(Number(padEl.value) || 0.18, 0.05, 0.45); });
      const roiEl = $('ve-mask-track-roi');
      if (roiEl) roiEl.addEventListener('change', () => { faceAssistPrefs.roiAssist = roiEl.checked; });
      const faceOnlyEl = $('ve-mask-track-face-only');
      if (faceOnlyEl) faceOnlyEl.addEventListener('change', () => { faceAssistPrefs.faceOnlyMode = faceOnlyEl.checked; });
      if (trackCancelBtn) {
        trackCancelBtn.addEventListener('click', () => {
          if (trackingSession && trackingSession.active && trackingSession.abortCtrl) {
            trackingSession.abortCtrl.abort();
          }
        });
      }

      const startEl = $('ve-insp-mask-start');
      const endEl = $('ve-insp-mask-end');
      if (startEl) {
        startEl.addEventListener('change', () => {
          const v = Math.max(0, Number(startEl.value) || 0);
          updateMask((m) => { m.localStart = round3(Math.min(v, Math.max(0, m.localEnd - 0.1))); });
        });
      }
      if (endEl) {
        endEl.addEventListener('change', () => {
          const v = Math.max(0.1, Number(endEl.value) || 0.1);
          updateMask((m) => { m.localEnd = round3(Math.max(m.localStart + 0.1, v)); });
        });
      }

      const maskSplitBtn = $('ve-insp-mask-split');
      const maskMergeBtn = $('ve-insp-mask-merge');
      if (maskSplitBtn) maskSplitBtn.addEventListener('click', () => splitActiveClipAtCurrentTime('mask', maskId));
      if (maskMergeBtn) maskMergeBtn.addEventListener('click', () => mergeSelectedItem('mask', maskId));

      const addKfBtn = $('ve-insp-mask-add-kf');
      if (addKfBtn) {
        addKfBtn.addEventListener('click', () => recordMaskKeyframeAtCurrentTime(maskId));
      }

      document.querySelectorAll('[data-del-kf]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number(btn.dataset.delKf);
          updateMask((m) => {
            if (!Array.isArray(m.keyframes) || m.keyframes.length <= 1) return;
            const sorted = m.keyframes.slice().sort((a, b) => a.t - b.t);
            sorted.splice(idx, 1);
            m.keyframes = sorted;
          });
        });
      });

      const delBtn = $('ve-insp-delete');
      if (delBtn) delBtn.addEventListener('click', deleteSelectedItem);
    }

    function bindAudioInspectorEvents(trackId) {
      const updateTrack = (mutator) => {
        store.dispatch((draft) => {
          const t = (draft.audioTracks || []).find((x) => x.id === trackId);
          if (t) mutator(t);
        });
      };

      const mutedEl = $('ve-insp-aud-muted');
      if (mutedEl) mutedEl.addEventListener('change', () => updateTrack((t) => { t.muted = mutedEl.checked; }));
      const volEl = $('ve-insp-aud-vol');
      if (volEl) volEl.addEventListener('change', () => updateTrack((t) => { t.volume = round3((Number(volEl.value) || 0) / 100); }));
      const fiEl = $('ve-insp-aud-fi');
      if (fiEl) fiEl.addEventListener('change', () => updateTrack((t) => { t.fadeIn = Math.max(0, Number(fiEl.value) || 0); }));
      const foEl = $('ve-insp-aud-fo');
      if (foEl) foEl.addEventListener('change', () => updateTrack((t) => { t.fadeOut = Math.max(0, Number(foEl.value) || 0); }));
      const startEl = $('ve-insp-aud-start');
      if (startEl) startEl.addEventListener('change', () => updateTrack((t) => { t.start = Math.max(0, round3(Number(startEl.value) || 0)); }));
      const loopEl = $('ve-insp-aud-loop');
      if (loopEl) loopEl.addEventListener('change', () => updateTrack((t) => { t.loop = loopEl.checked; }));

      const audSplitBtn = $('ve-insp-aud-split');
      const audMergeBtn = $('ve-insp-aud-merge');
      if (audSplitBtn) audSplitBtn.addEventListener('click', () => splitActiveClipAtCurrentTime('audio', trackId));
      if (audMergeBtn) audMergeBtn.addEventListener('click', () => mergeSelectedItem('audio', trackId));

      const delBtn = $('ve-insp-delete');
      if (delBtn) delBtn.addEventListener('click', deleteSelectedItem);
    }

    // -------------------------------------------------------------------------
    // 하단 멀티트랙 타임라인 렌더링
    // -------------------------------------------------------------------------
    function renderTimeline() {
      const state = store.getState();
      const tl = State.computeTimeline(state);
      const totalDur = tl.totalDuration;
      const canvasW = Math.max(820, Math.ceil((Math.max(totalDur, 10) + 4) * pxPerSec));

      const tracksCanvas = $('ve-tracks-canvas');
      if (tracksCanvas) tracksCanvas.style.width = `${canvasW}px`;

      // 눈금자 (5px/s ~ 240px/s 넓은 줌 범위 대응)
      const ruler = $('ve-timeline-ruler');
      if (ruler) {
        const stepSec =
          pxPerSec >= 110 ? 1 : pxPerSec >= 55 ? 2 : pxPerSec >= 25 ? 5 : pxPerSec >= 12 ? 10 : 30;
        const maxSec = Math.ceil(canvasW / pxPerSec);
        const ticks = [];
        for (let s = 0; s <= maxSec; s += stepSec) {
          ticks.push(`<div class="ve-ruler-tick" style="left:${Math.round(s * pxPerSec)}px">${formatTime(s).slice(0, 5)}</div>`);
        }
        ruler.innerHTML = ticks.join('');
      }

      // 트랙 1: 영상/사진 (+ 인트로/아웃트로) — 양끝 트림·길이 조절 핸들 + 전환 배지 포함
      const clipsLane = $('ve-track-clips');
      const clipsLaneH = 38;
      if (clipsLane) {
        clipsLane.style.height = `${clipsLaneH}px`;
        clipsLane.innerHTML = tl.segments
          .map((seg) => {
            const segStart = round3(safeNum(seg.start, 0, 0));
            const segDur = round3(safeNum(seg.duration, 0.1, 0.1));
            const left = Math.round(segStart * pxPerSec);
            const width = Math.max(24, Math.round(segDur * pxPerSec));
            if (seg.kind === 'intro') {
              return `<div class="ve-tl-block ve-tl-intro" style="left:${left}px;width:${width}px" data-tl-type="intro" data-tl-id="intro" data-tl-jump="${segStart}"><span class="ve-tl-block-label">🎬 인트로 (${segDur.toFixed(1)}s)</span><span class="ve-tl-handle ve-tl-handle-right" data-tl-resize="right" title="인트로 길이 조절"></span></div>`;
            }
            if (seg.kind === 'outro') {
              const outroTrType = (state.brand && state.brand.outro && state.brand.outro.transitionIn && state.brand.outro.transitionIn.type) || 'none';
              const outroTrMeta = outroTrType !== 'none' ? getTransitionMeta(outroTrType) : null;
              const outroTrBadge = outroTrMeta && outroTrMeta.shortLabel
                ? `<span class="ve-tl-tr-badge" title="전환: ${escapeHtml(outroTrMeta.label)}">✦ ${escapeHtml(outroTrMeta.shortLabel)}</span>`
                : '';
              return `<div class="ve-tl-block ve-tl-outro" style="left:${left}px;width:${width}px" data-tl-type="outro" data-tl-id="outro" data-tl-jump="${segStart}"><span class="ve-tl-handle ve-tl-handle-left" data-tl-resize="left" title="아웃트로 길이 조절"></span>${outroTrBadge}<span class="ve-tl-block-label">🏁 아웃트로 (${segDur.toFixed(1)}s)</span><span class="ve-tl-handle ve-tl-handle-right" data-tl-resize="right" title="아웃트로 길이 조절"></span></div>`;
            }
            const clip = (state.clips || []).find((c) => c.id === seg.clipId);
            const sel = isItemSelected('clip', seg.clipId);
            const isImg = Boolean(clip && clip.kind === 'image');
            const kindClass = isImg ? 've-tl-clip-image' : 've-tl-clip-video';
            const speedBadge = seg.speed && seg.speed !== 1 ? ` · ${safeNum(seg.speed, 1, 0.5, 2).toFixed(1)}x` : '';
            const label = (clip && clip.name) || '클립';
            const leftTitle = isImg ? '표시 길이 조절' : '시작 트림 조절';
            const rightTitle = isImg ? '표시 길이 조절' : '끝 트림 조절';
            const trType = (clip && clip.transitionIn && clip.transitionIn.type) || 'none';
            const trMeta = trType !== 'none' ? getTransitionMeta(trType) : null;
            const trBadge = trMeta && trMeta.shortLabel
              ? `<span class="ve-tl-tr-badge" title="전환: ${escapeHtml(trMeta.label)}">✦ ${escapeHtml(trMeta.shortLabel)}</span>`
              : '';
            return `<div class="ve-tl-block ${kindClass} ${sel ? 'selected' : ''}" style="left:${left}px;width:${width}px" data-tl-type="clip" data-tl-id="${escapeHtml(seg.clipId)}" data-tl-start="${segStart}"><span class="ve-tl-handle ve-tl-handle-left" data-tl-resize="left" title="${leftTitle}"></span>${trBadge}<span class="ve-tl-block-label">${escapeHtml(label)}${escapeHtml(speedBadge)}</span><span class="ve-tl-handle ve-tl-handle-right" data-tl-resize="right" title="${rightTitle}"></span></div>`;
          })
          .join('');
      }

      // 트랙 2: 자막 (멀티 서브레인 배치 + 드래그 이동 + 양끝 리사이즈 핸들)
      const subsLane = $('ve-track-subtitles');
      let subsLaneH = 38;
      if (subsLane) {
        const subItems = (state.subtitles || []).map((s) => {
          const sStart = round3(safeNum(s.start, 0, 0));
          const sEnd = round3(safeNum(s.end, sStart + 0.2, 0));
          const left = Math.round(sStart * pxPerSec);
          const dur = Math.max(0.2, sEnd - sStart);
          const width = Math.max(24, Math.round(dur * pxPerSec));
          return { s, sStart, sEnd, left, width, startPx: left, endPx: left + width, row: 0 };
        });
        const subLayout = assignTrackSubRows(subItems);
        subsLaneH = Math.max(38, subLayout.rowCount * 32 + 6);
        subsLane.style.height = `${subsLaneH}px`;
        subsLane.innerHTML = subLayout.items
          .map(({ s, sStart, sEnd, left, width, row }) => {
            const top = 4 + row * 32;
            const sel = isItemSelected('subtitle', s.id);
            return `<div class="ve-tl-block ve-tl-subtitle ve-tl-draggable ${sel ? 'selected' : ''}" style="left:${left}px;width:${width}px;top:${top}px" data-tl-type="subtitle" data-tl-id="${escapeHtml(s.id)}" data-tl-start="${sStart}" data-tl-end="${sEnd}" data-tl-row="${row}"><span class="ve-tl-handle ve-tl-handle-left" data-tl-resize="left" title="시작 시간 조절"></span><span class="ve-tl-block-label">💬 ${escapeHtml(s.text || '자막')}</span><span class="ve-tl-handle ve-tl-handle-right" data-tl-resize="right" title="끝 시간 조절"></span></div>`;
          })
          .join('');
      }

      // 트랙 3: 초상권 가림 (멀티 서브레인 배치로 겹치는 구간 직접 클릭·선택 + 순번 라벨)
      const masksLane = $('ve-track-masks');
      let masksLaneH = 38;
      if (masksLane) {
        const segByClipId = new Map();
        tl.segments.forEach((seg) => {
          if (seg.kind === 'clip') segByClipId.set(seg.clipId, seg);
        });
        const modeNames = { mosaic: '모자이크', blur: '블러', sticker: '스티커' };
        const maskItems = [];
        (state.masks || []).forEach((m, idx) => {
          const seg = segByClipId.get(m.clipId);
          const clip = (state.clips || []).find((c) => c.id === m.clipId);
          if (!seg || !clip) return;
          const trimStart = safeNum(clip.trimStart, 0, 0);
          const trimEnd = safeNum(clip.trimEnd, trimStart + safeNum(clip.duration, seg.duration, 0.1), 0.1);
          const visStart = Math.max(trimStart, safeNum(m.localStart, 0, 0));
          const visEnd = Math.min(trimEnd, safeNum(m.localEnd, trimEnd, 0));
          if (visEnd <= visStart) return;
          const speed = safeNum(seg.speed, 1, 0.5, 2);
          const tlStart = round3(safeNum(seg.start, 0, 0) + (visStart - trimStart) / speed);
          const tlDur = (visEnd - visStart) / speed;
          const left = Math.round(tlStart * pxPerSec);
          const width = Math.max(22, Math.round(tlDur * pxPerSec));
          maskItems.push({ m, idx, tlStart, left, width, startPx: left, endPx: left + width, row: 0 });
        });
        const maskLayout = assignTrackSubRows(maskItems);
        masksLaneH = Math.max(38, maskLayout.rowCount * 32 + 6);
        masksLane.style.height = `${masksLaneH}px`;
        masksLane.innerHTML = maskLayout.items
          .map(({ m, idx, tlStart, left, width, row }) => {
            const top = 4 + row * 32;
            const sel = isItemSelected('mask', m.id);
            const modeLabel = modeNames[m.mode] || '모자이크';
            const stickerSuffix = m.mode === 'sticker' ? ` ${m.sticker || '😊'}` : '';
            return `<div class="ve-tl-block ve-tl-mask ve-tl-draggable ${sel ? 'selected' : ''}" style="left:${left}px;width:${width}px;top:${top}px" data-tl-type="mask" data-tl-id="${escapeHtml(m.id)}" data-tl-start="${tlStart}" data-tl-row="${row}"><span class="ve-tl-handle ve-tl-handle-left" data-tl-resize="left" title="가림 시작 조절"></span><span class="ve-tl-block-label">🛡️ #${idx + 1} ${escapeHtml(modeLabel)}${escapeHtml(stickerSuffix)}</span><span class="ve-tl-handle ve-tl-handle-right" data-tl-resize="right" title="가림 끝 조절"></span></div>`;
          })
          .join('');
      }

      // 트랙 4: 오디오 (멀티 서브레인 배치 + 드래그 이동 + 양끝 리사이즈)
      const audLane = $('ve-track-audio');
      let audLaneH = 38;
      if (audLane) {
        const audItems = (state.audioTracks || []).map((t) => {
          const start = round3(safeNum(t.start, 0, 0));
          const span = t.loop ? Math.max(1, totalDur - start) : Math.max(0.3, safeNum(t.duration, 4, 0.3));
          const left = Math.round(start * pxPerSec);
          const width = Math.max(26, Math.round(span * pxPerSec));
          return { t, start, left, width, startPx: left, endPx: left + width, row: 0 };
        });
        const audLayout = assignTrackSubRows(audItems);
        audLaneH = Math.max(38, audLayout.rowCount * 32 + 6);
        audLane.style.height = `${audLaneH}px`;
        audLane.innerHTML = audLayout.items
          .map(({ t, start, left, width, row }) => {
            const top = 4 + row * 32;
            const sel = isItemSelected('audio', t.id);
            return `<div class="ve-tl-block ve-tl-audio ve-tl-draggable ${sel ? 'selected' : ''}" style="left:${left}px;width:${width}px;top:${top}px" data-tl-type="audio" data-tl-id="${escapeHtml(t.id)}" data-tl-start="${start}" data-tl-row="${row}"><span class="ve-tl-handle ve-tl-handle-left" data-tl-resize="left" title="오디오 시작 조절"></span><span class="ve-tl-block-label">🎵 ${escapeHtml(t.name || t.presetId || '오디오')}</span><span class="ve-tl-handle ve-tl-handle-right" data-tl-resize="right" title="오디오 길이 조절"></span></div>`;
          })
          .join('');
      }

      // 좌측 트랙 헤더 높이 및 전체 트랙 캔버스 높이 동기화 (줄 정렬 고정)
      const headerHeights = {
        clips: clipsLaneH,
        subtitles: subsLaneH,
        masks: masksLaneH,
        audio: audLaneH,
      };
      const headersWrap = rootEl && rootEl.querySelector ? rootEl.querySelector('.ve-track-headers') : document.querySelector('.ve-track-headers');
      if (headersWrap) {
        const keyOrder = ['clips', 'subtitles', 'masks', 'audio'];
        keyOrder.forEach((k, i) => {
          const hEl =
            headersWrap.querySelector(`[data-track-header="${k}"]`) ||
            headersWrap.querySelectorAll('.ve-track-header')[i + 1];
          if (hEl) hEl.style.height = `${headerHeights[k]}px`;
        });
      }
      if (tracksCanvas) {
        tracksCanvas.style.height = `${28 + clipsLaneH + subsLaneH + masksLaneH + audLaneH}px`;
      }

      const selInfo = $('ve-timeline-selection-info');
      if (selInfo) {
        const typeNames = { clip: '클립', subtitle: '자막', mask: '가림', audio: '오디오' };
        if (selectedItems.length > 1) {
          const counts = {};
          selectedItems.forEach((it) => { counts[it.type] = (counts[it.type] || 0) + 1; });
          const summary = Object.keys(counts)
            .map((k) => `${typeNames[k] || k} ${counts[k]}`)
            .join(' · ');
          selInfo.textContent = `${selectedItems.length}개 선택됨 (${summary})`;
        } else if (selection.type) {
          const singleNames = { clip: '클립', subtitle: '자막', mask: '초상권 가림', audio: '오디오' };
          selInfo.textContent = `${singleNames[selection.type] || selection.type} 선택됨`;
        } else {
          selInfo.textContent = '선택 없음';
        }
      }

      syncTransportSplitMergeButtons(state);
      updateTimeAndPlayhead(totalDur);
    }

    // -------------------------------------------------------------------------
    // 캔버스 인터랙션 (자막 이동 · 초상권 마스크 드래그/리사이즈)
    // -------------------------------------------------------------------------
    function getCanvasCoords(canvas, clientX, clientY) {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return { x: 0, y: 0 };
      return {
        x: ((clientX - rect.left) / rect.width) * canvas.width,
        y: ((clientY - rect.top) / rect.height) * canvas.height,
      };
    }

    function computeMaskDrawRectForActiveClip(state) {
      const seg = lastRenderMeta.activeSegment;
      const clip = lastRenderMeta.activeClip;
      const drawRect = lastRenderMeta.drawRect;
      if (!seg || !clip || !drawRect) return null;
      const asset = (state.assets || []).find((a) => a.id === clip.assetId);
      const mediaEl = mediaPool.getMediaElement(clip.assetId);
      const srcW = (mediaEl && (mediaEl.videoWidth || mediaEl.naturalWidth)) || (asset && asset.width) || drawRect.sw || 1280;
      const srcH = (mediaEl && (mediaEl.videoHeight || mediaEl.naturalHeight)) || (asset && asset.height) || drawRect.sh || 720;

      const segProgress = seg.duration > 0 ? clamp((currentTime - seg.start) / seg.duration, 0, 1) : 0;
      const kbScale = clip.kind === 'image' && clip.kenBurns === true ? 1.0 + 0.06 * segProgress : 1.0;
      let maskDrawRect = drawRect;
      if (kbScale !== 1.0) {
        const cx = drawRect.dx + drawRect.dw / 2;
        const cy = drawRect.dy + drawRect.dh / 2;
        const dw = drawRect.dw * kbScale;
        const dh = drawRect.dh * kbScale;
        maskDrawRect = { dx: cx - dw / 2, dy: cy - dh / 2, dw, dh, sx: drawRect.sx, sy: drawRect.sy, sw: drawRect.sw, sh: drawRect.sh };
      }
      const trimStart = Number.isFinite(clip.trimStart) ? clip.trimStart : 0;
      const localTime = trimStart + (currentTime - seg.start) * (seg.speed || 1);
      return { maskDrawRect, srcW, srcH, localTime };
    }

    function bindCanvasPointerEvents() {
      const canvas = $('ve-preview-canvas');
      if (!canvas) return;

      canvas.addEventListener('pointerdown', (e) => {
        const pt = getCanvasCoords(canvas, e.clientX, e.clientY);
        const state = store.getState();

        // 0) 얼굴 감지 후보 박스 클릭 시 즉시 마스크로 추가 (겹친 후보 박스는 클릭 지점 중심이 가장 가까운 얼굴 우선 선택)
        if (detectedFaces && Array.isArray(detectedFaces.canvasRects) && detectedFaces.canvasRects.length > 0) {
          let bestHit = null;
          let bestDist = Infinity;
          for (let i = 0; i < detectedFaces.canvasRects.length; i += 1) {
            const entry = detectedFaces.canvasRects[i];
            const r = entry.rect;
            if (pt.x >= r.x && pt.x <= r.x + r.w && pt.y >= r.y && pt.y <= r.y + r.h) {
              const dist = Math.hypot(pt.x - (r.x + r.w * 0.5), pt.y - (r.y + r.h * 0.5));
              if (!bestHit || dist < bestDist - 2 || (Math.abs(dist - bestDist) <= 2 && r.w * r.h < bestHit.rect.w * bestHit.rect.h)) {
                bestHit = entry;
                bestDist = dist;
              }
            }
          }
          if (bestHit) {
            const newMaskId = addMaskForDetectedFace(bestHit.face, detectedFaces.clipId, detectedFaces.localTime);
            detectedFaces.faces = detectedFaces.faces.filter((f) => f.num !== bestHit.face.num);
            if (detectedFaces.faces.length === 0) {
              clearDetectedFaces();
            } else {
              updateFaceDetectBar();
            }
            if (newMaskId) selectItem('mask', newMaskId);
            showToast(`얼굴 #${bestHit.face.num} 위치에 모자이크를 추가했습니다.`, 'ok');
            return;
          }
        }

        // 1) 선택된 마스크의 우하단 리사이즈 핸들 먼저 체크
        const masks = lastRenderMeta.maskHandles || [];
        for (let i = masks.length - 1; i >= 0; i -= 1) {
          const mh = masks[i];
          const hx = mh.x + mh.w;
          const hy = mh.y + mh.h;
          if (Math.hypot(pt.x - hx, pt.y - hy) <= 22) {
            const proj = computeMaskDrawRectForActiveClip(state);
            if (!proj) return;
            applySelectionState([{ type: 'mask', id: mh.id }], true);
            dragState = {
              kind: 'mask-resize',
              itemId: mh.id,
              startPt: pt,
              origRect: { x: mh.x, y: mh.y, w: mh.w, h: mh.h },
              maskDrawRect: proj.maskDrawRect,
              srcW: proj.srcW,
              srcH: proj.srcH,
              localTime: proj.localTime,
              previewPatch: null,
            };
            canvas.setPointerCapture(e.pointerId);
            renderInspector();
            renderLeftLists();
            renderTimeline();
            renderPreviewFrame(false);
            return;
          }
        }

        // 2) 마스크 본체 히트 테스트
        for (let i = masks.length - 1; i >= 0; i -= 1) {
          const mh = masks[i];
          if (pt.x >= mh.x && pt.x <= mh.x + mh.w && pt.y >= mh.y && pt.y <= mh.y + mh.h) {
            if (e.ctrlKey || e.metaKey) {
              toggleSelectItem('mask', mh.id);
              return;
            }
            const proj = computeMaskDrawRectForActiveClip(state);
            if (!proj) return;
            applySelectionState([{ type: 'mask', id: mh.id }], true);
            dragState = {
              kind: 'mask-move',
              itemId: mh.id,
              startPt: pt,
              origRect: { x: mh.x, y: mh.y, w: mh.w, h: mh.h },
              maskDrawRect: proj.maskDrawRect,
              srcW: proj.srcW,
              srcH: proj.srcH,
              localTime: proj.localTime,
              previewPatch: null,
            };
            canvas.setPointerCapture(e.pointerId);
            renderInspector();
            renderLeftLists();
            renderTimeline();
            renderPreviewFrame(false);
            return;
          }
        }

        // 3) 자막 히트 테스트
        const subs = lastRenderMeta.subtitleHandles || [];
        for (let i = subs.length - 1; i >= 0; i -= 1) {
          const sh = subs[i];
          if (pt.x >= sh.x && pt.x <= sh.x + sh.w && pt.y >= sh.y && pt.y <= sh.y + sh.h) {
            if (e.ctrlKey || e.metaKey) {
              toggleSelectItem('subtitle', sh.id);
              return;
            }
            applySelectionState([{ type: 'subtitle', id: sh.id }], true);
            dragState = {
              kind: 'subtitle',
              itemId: sh.id,
              startPt: pt,
              origCenter: { cx: sh.cx, cy: sh.cy },
              previewPatch: null,
            };
            canvas.setPointerCapture(e.pointerId);
            renderInspector();
            renderLeftLists();
            renderTimeline();
            renderPreviewFrame(false);
            return;
          }
        }
      });

      canvas.addEventListener('pointermove', (e) => {
        const pt = getCanvasCoords(canvas, e.clientX, e.clientY);
        if (!dragState) {
          // 커서 피드백
          let cursor = 'default';
          if (detectedFaces && Array.isArray(detectedFaces.canvasRects)) {
            for (let i = detectedFaces.canvasRects.length - 1; i >= 0; i -= 1) {
              const r = detectedFaces.canvasRects[i].rect;
              if (pt.x >= r.x && pt.x <= r.x + r.w && pt.y >= r.y && pt.y <= r.y + r.h) {
                cursor = 'pointer';
                break;
              }
            }
          }
          const masks = lastRenderMeta.maskHandles || [];
          if (cursor === 'default') {
            for (let i = masks.length - 1; i >= 0; i -= 1) {
              const mh = masks[i];
              if (Math.hypot(pt.x - (mh.x + mh.w), pt.y - (mh.y + mh.h)) <= 22) {
                cursor = 'nwse-resize';
                break;
              }
              if (pt.x >= mh.x && pt.x <= mh.x + mh.w && pt.y >= mh.y && pt.y <= mh.y + mh.h) {
                cursor = 'move';
                break;
              }
            }
          }
          if (cursor === 'default') {
            const subs = lastRenderMeta.subtitleHandles || [];
            for (let i = subs.length - 1; i >= 0; i -= 1) {
              const sh = subs[i];
              if (pt.x >= sh.x && pt.x <= sh.x + sh.w && pt.y >= sh.y && pt.y <= sh.y + sh.h) {
                cursor = 'move';
                break;
              }
            }
          }
          canvas.style.cursor = cursor;
          return;
        }

        const dx = pt.x - dragState.startPt.x;
        const dy = pt.y - dragState.startPt.y;

        if (dragState.kind === 'subtitle') {
          let nx = clamp((dragState.origCenter.cx + dx) / canvas.width, 0.05, 0.95);
          let ny = clamp((dragState.origCenter.cy + dy) / canvas.height, 0.05, 0.95);
          let snapV = false;
          let snapH = false;
          if (Math.abs(nx - 0.5) <= 0.015) {
            nx = 0.5;
            snapV = true;
          }
          if (Math.abs(ny - 0.5) <= 0.015) {
            ny = 0.5;
            snapH = true;
          }
          activeSnapGuide = snapV || snapH ? { vertical: snapV, horizontal: snapH } : null;
          dragState.previewPatch = { x: round3(nx), y: round3(ny) };
          renderPreviewFrame(false);
        } else if (dragState.kind === 'mask-move' || dragState.kind === 'mask-resize') {
          const nextRect =
            dragState.kind === 'mask-move'
              ? {
                  x: dragState.origRect.x + dx,
                  y: dragState.origRect.y + dy,
                  w: dragState.origRect.w,
                  h: dragState.origRect.h,
                }
              : {
                  x: dragState.origRect.x,
                  y: dragState.origRect.y,
                  w: Math.max(24, dragState.origRect.w + dx),
                  h: Math.max(24, dragState.origRect.h + dy),
                };
          const normRect = State.unprojectCanvasToMask(
            nextRect,
            dragState.maskDrawRect,
            dragState.srcW,
            dragState.srcH
          );
          dragState.previewPatch = { normRect };
          renderPreviewFrame(false);
        }
      });

      const finishDrag = (e) => {
        if (!dragState) return;
        const finished = dragState;
        dragState = null;
        activeSnapGuide = null;
        try { canvas.releasePointerCapture(e.pointerId); } catch (_) {}

        if (!finished.previewPatch) {
          renderPreviewFrame(false);
          return;
        }
        if (finished.kind === 'subtitle') {
          store.dispatch((draft) => {
            const sub = (draft.subtitles || []).find((s) => s.id === finished.itemId);
            if (sub) {
              sub.x = finished.previewPatch.x;
              sub.y = finished.previewPatch.y;
            }
          });
        } else if (finished.kind === 'mask-move' || finished.kind === 'mask-resize') {
          store.dispatch((draft) => {
            const mask = (draft.masks || []).find((m) => m.id === finished.itemId);
            if (mask) {
              upsertMaskKeyframe(mask, finished.localTime, finished.previewPatch.normRect);
            }
          });
        }
      };

      canvas.addEventListener('pointerup', finishDrag);
      canvas.addEventListener('pointercancel', finishDrag);
    }

    // -------------------------------------------------------------------------
    // 미디어 추가 · 자막 추가 · 초상권 마스크 추가 · 오디오 추가
    // -------------------------------------------------------------------------
    function addAssetToTimeline(assetId) {
      const state = store.getState();
      const asset = (state.assets || []).find((a) => a.id === assetId);
      if (!asset) return;

      if (asset.kind === 'audio') {
        const trackId = makeId('aud');
        store.dispatch((draft) => {
          draft.audioTracks.push({
            id: trackId,
            role: 'bgm',
            sourceType: 'upload',
            assetId: asset.id,
            name: asset.name || '업로드 오디오',
            start: round3(currentTime),
            duration: round3(asset.duration || 8),
            volume: 0.5,
            fadeIn: 0.5,
            fadeOut: 1.0,
            loop: false,
            muted: false,
          });
        });
        selectItem('audio', trackId);
        showToast(`오디오 트랙 '${asset.name}'을 추가했습니다.`, 'ok');
        return;
      }

      const clipId = makeId('clp');
      const dur = asset.kind === 'image' ? 4.0 : Math.max(0.5, round3(asset.duration || 5.0));
      store.dispatch((draft) => {
        draft.clips.push({
          id: clipId,
          assetId: asset.id,
          kind: asset.kind === 'image' ? 'image' : 'video',
          name: asset.name || (asset.kind === 'image' ? '사진 클립' : '영상 클립'),
          trimStart: 0,
          trimEnd: dur,
          duration: dur,
          speed: 1.0,
          muted: asset.kind === 'image',
          volume: 1.0,
          fitMode: 'blur-bg',
          kenBurns: asset.kind === 'image',
          transitionIn: { type: 'fade', duration: 0.4 },
          color: { brightness: 100, contrast: 100, sharpness: 0 },
        });
      });
      selectItem('clip', clipId);
      showToast(`'${asset.name}'을 타임라인에 추가했습니다.`, 'ok');
    }

    function addSubtitleAtCurrentTime() {
      const state = store.getState();
      const tl = State.computeTimeline(state);
      const tpl = State.BRAND_TEMPLATES[state.brand && state.brand.templateKey] || State.BRAND_TEMPLATES.culture;
      const start = round3(currentTime);
      const end = round3(Math.max(start + 1.0, Math.min(start + 3.0, Math.max(tl.totalDuration, start + 3.0))));
      const subId = makeId('sub');
      const bgInfo = parseColorHexAndAlpha(tpl.subtitleBgColor || 'rgba(23, 36, 81, 0.86)', '#172451');
      store.dispatch((draft) => {
        draft.subtitles.push({
          id: subId,
          presetKey: 'default',
          text: '새 자막을 입력하세요',
          start,
          end,
          x: 0.5,
          y: 0.85,
          fontFamily: tpl.bodyFont || "'Pretendard', 'Noto Sans KR', sans-serif",
          fontSize: 52,
          fontWeight: '700',
          italic: false,
          color: '#ffffff',
          highlightColor: '#fde047',
          bgColor: bgInfo.hex,
          bgOpacity: round3(bgInfo.opacity || 0.86),
          borderRadius: 16,
          strokeEnabled: true,
          strokeColor: tpl.subtitleStrokeColor || '#172451',
          strokeWidth: 4,
          shadowEnabled: true,
          align: 'center',
          letterSpacing: 0,
          lineHeight: 1.32,
          animation: 'fade-up',
          outAnimation: 'none',
        });
      });
      selectItem('subtitle', subId);
      showToast('현재 시점에 자막을 추가했습니다.', 'ok');
    }

    function addMaskToActiveClip(mode) {
      const state = store.getState();
      const tl = State.computeTimeline(state);
      let activeSeg = null;
      for (let i = 0; i < tl.segments.length; i += 1) {
        const s = tl.segments[i];
        const isLast = i === tl.segments.length - 1;
        if (currentTime >= s.start && (isLast ? currentTime <= s.end : currentTime < s.end)) {
          activeSeg = s;
          break;
        }
      }
      if (!activeSeg || activeSeg.kind !== 'clip') {
        showToast('초상권 보호 영역은 영상 또는 사진 클립 구간 위에서만 추가할 수 있습니다.', 'warn');
        return;
      }
      const clip = (state.clips || []).find((c) => c.id === activeSeg.clipId);
      if (!clip) return;

      const trimStart = Number.isFinite(clip.trimStart) ? clip.trimStart : 0;
      const trimEnd = Number.isFinite(clip.trimEnd) ? clip.trimEnd : trimStart + (clip.duration || activeSeg.duration);
      const localTime = clamp(trimStart + (currentTime - activeSeg.start) * (activeSeg.speed || 1), trimStart, trimEnd);
      const maskId = makeId('msk');
      const safeMode = ['mosaic', 'blur', 'sticker'].includes(mode) ? mode : 'mosaic';

      store.dispatch((draft) => {
        draft.masks.push({
          id: maskId,
          clipId: clip.id,
          mode: safeMode,
          shape: 'ellipse',
          strength: safeMode === 'blur' ? 14 : 16,
          sticker: '😊',
          localStart: round3(trimStart),
          localEnd: round3(trimEnd),
          keyframes: [{ t: round3(localTime), x: 0.38, y: 0.28, w: 0.24, h: 0.24 }],
        });
      });
      selectItem('mask', maskId);
      showToast('현재 클립에 초상권 보호 영역을 추가했습니다. 캔버스에서 드래그해 맞추세요.', 'ok');
    }

    function addBuiltinAudioTrack(role, presetId) {
      const list = role === 'sfx' ? Audio.BUILTIN_SFX_PRESETS : Audio.BUILTIN_BGM_PRESETS;
      const preset = list.find((p) => p.id === presetId);
      if (!preset) return;
      const trackId = makeId('aud');
      store.dispatch((draft) => {
        draft.audioTracks.push({
          id: trackId,
          role,
          sourceType: 'builtin',
          presetId: preset.id,
          name: preset.name,
          start: role === 'sfx' ? round3(currentTime) : 0,
          duration: preset.defaultDuration,
          volume: role === 'sfx' ? 0.85 : 0.35,
          fadeIn: role === 'sfx' ? 0 : 1.0,
          fadeOut: role === 'sfx' ? 0 : 1.5,
          loop: role === 'bgm',
          muted: false,
        });
      });
      selectItem('audio', trackId);
      showToast(`'${preset.name}'을 오디오 트랙에 추가했습니다.`, 'ok');
    }

    // -------------------------------------------------------------------------
    // 연결 게시글 피커
    // -------------------------------------------------------------------------
    function setLinkedPost(post, opts) {
      const options = opts || {};
      if (!post || !post.id) {
        store.dispatch((draft) => { draft.linkedPost = null; });
        return;
      }
      const postInfo = {
        id: post.id,
        title: post.title || '',
        category: post.category || '',
        thumbnailUrl: post.thumbnail_url || post.thumbnailUrl || '',
        videoUrl: post.video_url || post.videoUrl || '',
      };
      const tplKey = mapPostCategoryToTemplate(postInfo.category);

      let shouldApplyTemplate = options.applyTemplate === true;
      if (options.promptTemplate === true) {
        const tplLabel = (State.BRAND_TEMPLATES[tplKey] && State.BRAND_TEMPLATES[tplKey].label) || tplKey;
        shouldApplyTemplate = window.confirm(
          `'${postInfo.title}' 게시글을 연결했습니다.\n카테고리에 맞는 '${tplLabel}' 브랜드 템플릿과 인트로 제목을 함께 적용할까요?`
        );
      }

      store.dispatch((draft) => {
        if (shouldApplyTemplate) {
          const applied = State.applyBrandTemplate(draft, tplKey, postInfo);
          applied.name = postInfo.title ? `${postInfo.title} 홍보영상` : applied.name;
          return applied;
        }
        draft.linkedPost = postInfo;
        return draft;
      });
      showToast(`게시글 '${postInfo.title}'이 연결되었습니다.`, 'ok');
    }

    let postSearchTimer = 0;
    async function loadPostPickerList() {
      const listEl = $('ve-post-list');
      if (!listEl) return;
      const query = ($('ve-post-search') && $('ve-post-search').value) || '';
      const category = ($('ve-post-category') && $('ve-post-category').value) || 'all';
      listEl.innerHTML = '<p class="ve-muted-center">게시글을 조회하는 중...</p>';
      try {
        const rows = await Storage.searchLinkablePosts(ctx.sb, query, category);
        const curLinkedId = store.getState().linkedPost && store.getState().linkedPost.id;
        if (!rows || rows.length === 0) {
          listEl.innerHTML = '<p class="ve-muted-center">조건에 맞는 게시글이 없습니다.</p>';
          return;
        }
        listEl.innerHTML = rows
          .map((row) => {
            const isSel = String(row.id) === String(curLinkedId);
            return `
              <button type="button" class="ve-post-item ${isSel ? 'selected' : ''}" data-pick-post-id="${escapeHtml(row.id)}">
                <span class="ve-post-item-title">${escapeHtml(row.title || '(제목 없음)')}</span>
                <span class="ve-post-cat-badge">${escapeHtml(categoryLabel(row.category))}</span>
              </button>
            `;
          })
          .join('');
        listEl._rows = rows;
      } catch (err) {
        if (Storage.isAuthExpiredError(err)) {
          listEl.innerHTML = '<p class="ve-muted-center">세션이 만료되었습니다. 재로그인 후 다시 시도해 주세요.</p>';
          if (typeof ctx.onSessionExpired === 'function') ctx.onSessionExpired();
          return;
        }
        listEl.innerHTML = `<p class="ve-muted-center">조회 오류: ${escapeHtml(err && err.message ? err.message : String(err))}</p>`;
      }
    }

    // -------------------------------------------------------------------------
    // 모달 1: 썸네일 스튜디오
    // -------------------------------------------------------------------------
    const thumbSourceCanvas = document.createElement('canvas');

    function getThumbOptions() {
      return {
        title: ($('ve-thumb-title') && $('ve-thumb-title').value) || '',
        badge: ($('ve-thumb-badge') && $('ve-thumb-badge').value) || '',
        showTitle: Boolean($('ve-thumb-show-title') && $('ve-thumb-show-title').checked),
        showBadge: Boolean($('ve-thumb-show-badge') && $('ve-thumb-show-badge').checked),
        showLogo: Boolean($('ve-thumb-show-logo') && $('ve-thumb-show-logo').checked),
        badgeColor: ($('ve-thumb-badge-color') && $('ve-thumb-badge-color').value) || '#b85a17',
        position: ($('ve-thumb-position') && $('ve-thumb-position').value) || 'bottom-left',
        fitMode: ($('ve-thumb-fit') && $('ve-thumb-fit').value) || 'blur-bg',
        logoImage: mediaPool.getLogoImage(),
      };
    }

    function renderThumbPreview() {
      const thumbCanvas = $('ve-thumb-canvas');
      if (!thumbCanvas) return;
      const tCtx = thumbCanvas.getContext('2d');
      if (!tCtx) return;

      const state = store.getState();
      const dim = getPreviewCanvasSize(state);
      thumbSourceCanvas.width = dim.width;
      thumbSourceCanvas.height = dim.height;
      const srcCtx = thumbSourceCanvas.getContext('2d');
      if (srcCtx) {
        Render.renderFrame(srcCtx, state, thumbFrameTime, createRenderSources(), {
          showOverlayHandles: false,
        });
      }
      Render.renderThumbnail(tCtx, thumbSourceCanvas, getThumbOptions());
    }

    function seekAndRenderThumb(timeSec) {
      thumbFrameTime = Math.max(0, Number(timeSec) || 0);
      const lbl = $('ve-thumb-time-label');
      if (lbl) lbl.textContent = formatTime(thumbFrameTime);

      const state = store.getState();
      const tl = State.computeTimeline(state);
      const seg = tl.segments.find((s, idx) => {
        const isLast = idx === tl.segments.length - 1;
        return thumbFrameTime >= s.start && (isLast ? thumbFrameTime <= s.end : thumbFrameTime < s.end);
      });
      if (seg && seg.kind === 'clip') {
        const clip = (state.clips || []).find((c) => c.id === seg.clipId);
        if (clip && clip.kind === 'video') {
          const videoEl = mediaPool.getMediaElement(clip.assetId);
          if (videoEl) {
            const trimStart = Number.isFinite(clip.trimStart) ? clip.trimStart : 0;
            const localTime = trimStart + (thumbFrameTime - seg.start) * (seg.speed || 1);
            if (Math.abs((videoEl.currentTime || 0) - localTime) > 0.05) {
              videoEl.addEventListener('seeked', () => renderThumbPreview(), { once: true });
              try { videoEl.currentTime = localTime; } catch (_) {}
            }
          }
        }
      }
      renderThumbPreview();
    }

    function openThumbnailModal(initialTimeSec) {
      stopPlayback();
      const state = store.getState();
      const tl = State.computeTimeline(state);
      const tpl = State.BRAND_TEMPLATES[state.brand && state.brand.templateKey] || State.BRAND_TEMPLATES.culture;
      const modal = $('ve-thumb-modal');
      if (!modal) return;

      const slider = $('ve-thumb-time');
      const startT = initialTimeSec !== undefined ? Number(initialTimeSec) : currentTime;
      if (slider) {
        slider.max = String(Math.max(0.1, round3(tl.totalDuration)));
        slider.value = String(clamp(startT, 0, Math.max(0.1, tl.totalDuration)));
      }
      const titleInput = $('ve-thumb-title');
      if (titleInput) {
        titleInput.value = (state.linkedPost && state.linkedPost.title) || (state.brand && state.brand.intro && state.brand.intro.title) || state.name || '';
      }
      const badgeInput = $('ve-thumb-badge');
      if (badgeInput) {
        badgeInput.value = (state.brand && state.brand.intro && state.brand.intro.badge) || tpl.badge || '';
      }
      const colorInput = $('ve-thumb-badge-color');
      if (colorInput) colorInput.value = tpl.accentColor || '#b85a17';

      const linked = state.linkedPost;
      const postMeta = $('ve-thumb-post-meta');
      const pubBtn = $('ve-thumb-publish-post');
      const ytInput = $('ve-thumb-youtube-url');
      const ytBtn = $('ve-thumb-save-youtube');

      if (linked && linked.id) {
        if (postMeta) postMeta.textContent = `연결 게시글: [${categoryLabel(linked.category)}] ${linked.title} (#${linked.id})`;
        if (pubBtn) pubBtn.disabled = false;
        if (ytBtn) ytBtn.disabled = false;
        if (ytInput) {
          const rawUrl = String(linked.videoUrl || '');
          ytInput.value = rawUrl.startsWith('ORDER_ALL|') ? rawUrl.slice('ORDER_ALL|'.length) : rawUrl === 'ORDER_ALL' ? '' : rawUrl;
        }
      } else {
        if (postMeta) postMeta.textContent = '상단에서 게시글을 연결하면 썸네일과 유튜브 링크를 바로 반영할 수 있습니다.';
        if (pubBtn) pubBtn.disabled = true;
        if (ytBtn) ytBtn.disabled = true;
        if (ytInput) ytInput.value = '';
      }

      modal.hidden = false;
      seekAndRenderThumb(startT);
    }

    // -------------------------------------------------------------------------
    // 모달 2: MP4 내보내기
    // -------------------------------------------------------------------------
    function beforeUnloadGuard(e) {
      if (isExporting) {
        e.preventDefault();
        e.returnValue = '';
      }
    }

    function updateExportSummary() {
      const state = store.getState();
      const tl = State.computeTimeline(state);
      const qSelect = $('ve-export-quality');
      const quality = (qSelect && qSelect.value) || '1080p';
      const aspect = (state.settings && state.settings.aspect) || '16:9';
      const res = State.setAspect(state, aspect, quality).settings;

      const summaryEl = $('ve-export-summary');
      const videoOnly = Boolean($('ve-export-video-only') && $('ve-export-video-only').checked);
      if (summaryEl) {
        const expW = Math.round(safeNum(res.width, 1920, 1));
        const expH = Math.round(safeNum(res.height, 1080, 1));
        const expFps = Math.round(safeNum(res.fps, 30, 1, 60));
        summaryEl.innerHTML = `
          <div><strong>화면 비율 · 해상도:</strong> ${escapeHtml(aspect)} (${expW}×${expH}, ${expFps}fps)</div>
          <div><strong>예상 영상 길이:</strong> ${formatTime(tl.totalDuration)}${videoOnly ? ' · <strong>🔇 무음(그림만)</strong>' : ''}</div>
        `;
      }

      const validation = Export.validateExportProject(state, mediaPool.getAssetSizesMap());
      const warnBox = $('ve-export-warnings');
      const startBtn = $('ve-export-start');
      if (warnBox) {
        if (!validation.ok) {
          warnBox.hidden = false;
          warnBox.textContent = validation.error;
        } else if (validation.warnings.length > 0) {
          warnBox.hidden = false;
          warnBox.innerHTML = validation.warnings.map((w) => `<div>⚠️ ${escapeHtml(w)}</div>`).join('');
        } else {
          warnBox.hidden = true;
          warnBox.textContent = '';
        }
      }
      if (startBtn && !isExporting) {
        startBtn.disabled = !validation.ok;
      }
    }

    function openExportModal(opts) {
      stopPlayback();
      const modal = $('ve-export-modal');
      if (!modal) return;
      const videoOnlyEl = $('ve-export-video-only');
      if (videoOnlyEl) {
        videoOnlyEl.checked = Boolean(opts && opts.videoOnly);
      }

      const caps = ctx.getCapabilities ? ctx.getCapabilities() : null;
      const capBanner = $('ve-export-cap-banner');
      if (capBanner) {
        if (caps && caps.preferredFormat === 'mp4') {
          capBanner.textContent = `✅ WebCodecs H.264 MP4 고속 내보내기 지원 (${caps.videoCodec || 'avc1'}${caps.audioCodec ? ' + AAC 오디오' : ' · 무음'})`;
        } else if (caps && caps.preferredFormat === 'webm') {
          capBanner.textContent = 'ℹ️ 이 브라우저는 WebCodecs H.264를 지원하지 않아 WebM(MediaRecorder) 형식으로 자동 폴백됩니다. (유튜브/크롬에서 바로 업로드·재생 가능)';
        } else {
          capBanner.textContent = '⚠️ 이 브라우저에서는 동영상 인코딩 기능을 감지하지 못했습니다. 최신 Chrome 또는 Edge를 권장합니다.';
        }
      }

      const qSelect = $('ve-export-quality');
      const state = store.getState();
      if (qSelect && state.settings && state.settings.quality) {
        qSelect.value = state.settings.quality;
      }

      const progBox = $('ve-export-progress-box');
      const resBox = $('ve-export-result-box');
      if (progBox && !isExporting) progBox.hidden = true;
      if (resBox && !isExporting) resBox.hidden = true;
      lastExportResult = null;

      updateExportSummary();
      modal.hidden = false;
    }

    async function runExport() {
      if (isExporting) return;
      const state = store.getState();
      const quality = ($('ve-export-quality') && $('ve-export-quality').value) || '1080p';

      isExporting = true;
      exportAbortCtrl = new AbortController();
      window.addEventListener('beforeunload', beforeUnloadGuard);

      const startBtn = $('ve-export-start');
      const audioOnlyBtn = $('ve-export-audio-only-btn');
      const cancelBtn = $('ve-export-cancel');
      const closeBtn = $('ve-export-close');
      const videoOnly = Boolean($('ve-export-video-only') && $('ve-export-video-only').checked);
      const exportState = videoOnly
        ? Object.assign({}, state, {
            clips: (state.clips || []).map((c) => Object.assign({}, c, { muted: true })),
            audioTracks: [],
          })
        : state;
      const progBox = $('ve-export-progress-box');
      const resBox = $('ve-export-result-box');
      const bar = $('ve-export-progress-bar');
      const pctEl = $('ve-export-progress-pct');
      const stageEl = $('ve-export-progress-stage');
      const etaEl = $('ve-export-progress-eta');

      if (startBtn) startBtn.disabled = true;
      if (audioOnlyBtn) audioOnlyBtn.disabled = true;
      if (cancelBtn) cancelBtn.textContent = '내보내기 취소';
      if (closeBtn) closeBtn.disabled = true;
      if (progBox) progBox.hidden = false;
      if (resBox) resBox.hidden = true;

      try {
        const result = await Export.exportProject(exportState, mediaPool.getExportResolver(), {
          quality,
          fps: (state.settings && state.settings.fps) || 30,
          signal: exportAbortCtrl.signal,
          assetSizesMap: mediaPool.getAssetSizesMap(),
          onProgress(p) {
            const pct = clamp(Number(p.percent) || 0, 0, 100);
            if (bar) bar.style.width = `${pct}%`;
            if (pctEl) pctEl.textContent = `${pct}%`;
            if (stageEl) stageEl.textContent = STAGE_LABELS[p.stage] || '처리 중...';
            if (etaEl) {
              if (Number.isFinite(p.etaSec) && p.etaSec > 0) {
                etaEl.textContent = `예상 남은 시간: 약 ${p.etaSec}초 (${p.frame || 0}/${p.totalFrames || 0} 프레임)`;
              } else if (p.stage === 'done') {
                etaEl.textContent = '다운로드를 시작합니다.';
              } else {
                etaEl.textContent = '예상 남은 시간 계산 중...';
              }
            }
          },
        });

        if (videoOnly && result && result.filename) {
          result.filename = result.filename.replace(/(\.[^.]+)$/, '_무음$1');
        }
        lastExportResult = result;
        triggerDownloadBlob(result.blob, result.filename);

        if (resBox) {
          resBox.hidden = false;
          const resText = $('ve-export-result-text');
          if (resText) {
            resText.textContent = `✅ ${result.filename} (${formatBytes(result.blob.size)}) 저장 완료`;
          }
        }
        if (result.warnings && result.warnings.length > 0) {
          showToast(result.warnings[0], 'warn');
        } else {
          showToast(`영상 파일 '${result.filename}' 다운로드가 시작되었습니다.`, 'ok');
        }
      } catch (err) {
        if (err && err.name === 'AbortError') {
          showToast('영상 내보내기를 취소했습니다.', 'info');
        } else {
          showToast(`내보내기 실패: ${err && err.message ? err.message : String(err)}`, 'error');
        }
      } finally {
        isExporting = false;
        exportAbortCtrl = null;
        window.removeEventListener('beforeunload', beforeUnloadGuard);
        if (startBtn) startBtn.disabled = false;
        if (audioOnlyBtn) audioOnlyBtn.disabled = false;
        if (cancelBtn) cancelBtn.textContent = '닫기';
        if (closeBtn) closeBtn.disabled = false;
      }
    }

    async function exportTimelineAudioOnlyWav() {
      if (isExporting) return;
      if (!Audio || typeof Audio.renderOfflineMix !== 'function' || !Export || typeof Export.encodeAudioBufferToWav !== 'function') {
        showToast('오디오 믹스 모듈이 로드되지 않았습니다.', 'warn');
        return;
      }
      const state = store.getState();
      const tl = State.computeTimeline(state);
      if (!tl || tl.totalDuration <= 0.05) {
        showToast('추출할 타임라인 구간이 비어 있습니다.', 'warn');
        return;
      }
      const btn = $('ve-export-audio-only-btn');
      const prevText = btn ? btn.textContent : '';
      if (btn) {
        btn.disabled = true;
        btn.textContent = '🎵 음성 생성 중...';
      }
      try {
        const mixBuffer = await Audio.renderOfflineMix(state, {
          getClipAudioBuffer: async (assetId) => {
            if (!assetId) return null;
            const f = mediaPool.getFile(assetId);
            if (!f) return null;
            return Export.extractClipAudioBuffer(f);
          },
          getTrackAudioBuffer: async (assetId) => {
            if (!assetId) return null;
            return mediaPool.getAudioBuffer(assetId);
          },
        });
        if (!mixBuffer || !mixBuffer.length) {
          showToast('타임라인에 포함된 오디오(원본 소리·BGM·효과음)가 없습니다.', 'warn');
          return;
        }
        const wav = Export.encodeAudioBufferToWav(mixBuffer);
        const fname = `${stripFileExtension(state.name || 'newkids_promo')}_전체음성.wav`;
        triggerDownloadBlob(wav.blob, fname);
        showToast(`전체 음성 파일 '${fname}' (${formatBytes(wav.byteLength)}) 다운로드를 시작합니다.`, 'ok');
      } catch (err) {
        showToast(`전체 음성 WAV 저장 실패: ${err && err.message ? err.message : String(err)}`, 'error');
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = prevText || '🎵 전체 음성 WAV만 저장';
        }
      }
    }

    // -------------------------------------------------------------------------
    // 모달 3: 저장된 프로젝트 관리
    // -------------------------------------------------------------------------
    async function restoreProject(projectId) {
      try {
        const loaded = await Storage.loadProjectDraft(projectId);
        if (!loaded || !loaded.project) {
          showToast('프로젝트 데이터를 찾을 수 없습니다.', 'warn');
          return false;
        }
        stopPlayback();
        await mediaPool.loadFromBlobMap(loaded.blobs, loaded.project.assets);
        store.load(loaded.project);
        selectedItems = [];
        selection = { type: null, id: null };
        currentTime = 0;
        const banner = $('ve-restore-banner');
        if (banner) banner.hidden = true;
        showToast(`프로젝트 '${loaded.project.name || '제목 없음'}'을 불러왔습니다.`, 'ok');
        return true;
      } catch (err) {
        showToast(`프로젝트 복구 실패: ${err && err.message ? err.message : String(err)}`, 'error');
        return false;
      }
    }

    async function renderProjectsList() {
      const listEl = $('ve-projects-list');
      if (!listEl) return;
      listEl.innerHTML = '<p class="ve-muted-center">목록을 불러오는 중...</p>';
      try {
        const drafts = await Storage.listProjectDrafts();
        if (!drafts || drafts.length === 0) {
          listEl.innerHTML = '<p class="ve-empty-hint">이 브라우저에 저장된 프로젝트가 없습니다.</p>';
          return;
        }
        const curId = store.getState().id;
        listEl.innerHTML = drafts
          .map((d) => `
            <div class="ve-project-row">
              <div class="ve-list-card-main">
                <span class="ve-list-card-title">${escapeHtml(d.name)}${d.id === curId ? ' (현재 열림)' : ''}</span>
                <span class="ve-list-card-meta">${escapeHtml(d.aspect)} · 클립 ${Math.round(safeNum(d.clipCount, 0, 0))}개 · ${escapeHtml(formatDateShort(d.updatedAt))}${d.linkedPostTitle ? ` · 🔗 ${escapeHtml(d.linkedPostTitle)}` : ''}</span>
              </div>
              <div class="ve-list-card-actions">
                <button type="button" class="ve-btn ve-btn-primary ve-btn-xs" data-load-draft="${escapeHtml(d.id)}">불러오기</button>
                <button type="button" class="ve-btn ve-btn-danger-soft ve-btn-xs" data-del-draft="${escapeHtml(d.id)}">삭제</button>
              </div>
            </div>
          `)
          .join('');
      } catch (err) {
        listEl.innerHTML = `<p class="ve-muted-center">목록 조회 오류: ${escapeHtml(err && err.message ? err.message : String(err))}</p>`;
      }
    }

    function openProjectsModal() {
      const modal = $('ve-projects-modal');
      if (!modal) return;
      modal.hidden = false;
      renderProjectsList();
    }

    function startNewProject() {
      stopPlayback();
      clearDetectedFaces();
      mediaPool.clear();
      store.load(State.createEmptyProject());
      selectedItems = [];
      selection = { type: null, id: null };
      currentTime = 0;
      const banner = $('ve-restore-banner');
      if (banner) banner.hidden = true;
      showToast('새 홍보 영상 프로젝트를 시작했습니다.', 'ok');
    }

    // -------------------------------------------------------------------------
    // 모달 5: 키보드 단축키 안내
    // -------------------------------------------------------------------------
    function renderShortcutsGrid() {
      const grid = $('ve-shortcuts-grid');
      if (!grid || !Shortcuts || !Array.isArray(Shortcuts.SHORTCUT_GROUPS)) return;
      grid.innerHTML = Shortcuts.SHORTCUT_GROUPS.map((group) => `
        <div class="ve-shortcut-group">
          <h3>${escapeHtml(group.title)}</h3>
          ${(group.items || []).map((item) => `
            <div class="ve-shortcut-row">
              <div class="ve-shortcut-info">
                <span class="ve-shortcut-label">${escapeHtml(item.label)}</span>
                ${item.description ? `<span class="ve-shortcut-desc">${escapeHtml(item.description)}</span>` : ''}
              </div>
              <div class="ve-shortcut-keys">
                ${(item.keys || []).map((k) => `<kbd class="ve-kbd">${escapeHtml(Shortcuts.formatKeyLabel(k, isMacPlatform))}</kbd>`).join('')}
              </div>
            </div>
          `).join('')}
        </div>
      `).join('');
    }

    function openShortcutsModal() {
      const modal = $('ve-shortcuts-modal');
      if (!modal) return;
      renderShortcutsGrid();
      modal.hidden = false;
    }

    function closeShortcutsModal() {
      const modal = $('ve-shortcuts-modal');
      if (modal) modal.hidden = true;
    }

    // -------------------------------------------------------------------------
    // 모달 6: 대본 일괄 자막 입력 & SRT/VTT 가져오기·내보내기
    // -------------------------------------------------------------------------
    function updateScriptLineCount() {
      const textEl = $('ve-script-text');
      const durEl = $('ve-script-dur');
      const gapEl = $('ve-script-gap');
      const countEl = $('ve-script-line-count');
      if (!textEl || !countEl) return;
      const lines = String(textEl.value || '')
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
      const dur = clamp(Number(durEl && durEl.value) || 2.5, 0.5, 15);
      const gap = clamp(Number(gapEl && gapEl.value) || 0, 0, 5);
      const total = lines.length > 0 ? lines.length * dur + (lines.length - 1) * gap : 0;
      countEl.textContent =
        lines.length > 0
          ? `입력된 대본: ${lines.length}줄 · 예상 총 길이 약 ${total.toFixed(1)}초`
          : '입력된 대본: 0줄';
    }

    function openScriptModal() {
      const modal = $('ve-script-modal');
      if (!modal) return;
      const presetSelect = $('ve-script-preset');
      if (presetSelect && Subtitles && Array.isArray(Subtitles.SUBTITLE_PRESET_LIST)) {
        const curVal = presetSelect.value || 'default';
        presetSelect.innerHTML = Subtitles.SUBTITLE_PRESET_LIST.map(
          (p) => `<option value="${escapeHtml(p.key)}" ${p.key === curVal ? 'selected' : ''}>${escapeHtml(p.label)}</option>`
        ).join('');
      }
      updateScriptLineCount();
      modal.hidden = false;
      const textEl = $('ve-script-text');
      if (textEl) setTimeout(() => textEl.focus(), 20);
    }

    function closeScriptModal() {
      const modal = $('ve-script-modal');
      if (modal) modal.hidden = true;
    }

    function applyScriptBatch() {
      if (!Subtitles || typeof Subtitles.parseScriptToSubtitles !== 'function') return;
      const text = ($('ve-script-text') && $('ve-script-text').value) || '';
      const durationPerLine = clamp(Number($('ve-script-dur') && $('ve-script-dur').value) || 2.5, 0.5, 15);
      const gap = clamp(Number($('ve-script-gap') && $('ve-script-gap').value) || 0, 0, 5);
      const presetKey = ($('ve-script-preset') && $('ve-script-preset').value) || 'default';
      const startMode = ($('ve-script-start-mode') && $('ve-script-start-mode').value) || 'playhead';
      const startTime = startMode === 'zero' ? 0 : currentTime;
      const state = store.getState();
      const templateKey = state.brand && state.brand.templateKey;

      const created = Subtitles.parseScriptToSubtitles(text, {
        startTime,
        durationPerLine,
        gap,
        presetKey,
        templateKey,
        makeId,
      });

      if (!created || created.length === 0) {
        showToast('추가할 대본 문구를 한 줄 이상 입력해 주세요.', 'warn');
        return;
      }

      store.dispatch((draft) => {
        draft.subtitles.push(...created);
      });
      closeScriptModal();
      if ($('ve-script-text')) $('ve-script-text').value = '';
      selectItem('subtitle', created[0].id);
      showToast(`대본에서 자막 ${created.length}개를 일괄 추가했습니다.`, 'ok');
    }

    async function importSubtitleFile(file) {
      if (!file || !Subtitles) return;
      try {
        const text = await file.text();
        const name = String(file.name || '').toLowerCase();
        const state = store.getState();
        const templateKey = state.brand && state.brand.templateKey;
        const looksLikeTimed = name.endsWith('.srt') || name.endsWith('.vtt') || /-->/.test(text);
        const created = looksLikeTimed
          ? Subtitles.parseSrtVtt(text, { templateKey, makeId })
          : Subtitles.parseScriptToSubtitles(text, { startTime: currentTime, templateKey, makeId });

        if (!created || created.length === 0) {
          showToast('파일에서 가져올 수 있는 자막을 찾지 못했습니다.', 'warn');
          return;
        }
        store.dispatch((draft) => {
          draft.subtitles.push(...created);
        });
        selectItem('subtitle', created[0].id);
        showToast(`'${file.name}'에서 자막 ${created.length}개를 불러왔습니다.`, 'ok');
      } catch (err) {
        showToast(`자막 파일 불러오기 실패: ${err && err.message ? err.message : String(err)}`, 'error');
      }
    }

    function exportSubtitlesSrt() {
      if (!Subtitles || typeof Subtitles.exportSrt !== 'function') return;
      const state = store.getState();
      const srt = Subtitles.exportSrt(state.subtitles || []);
      if (!srt) {
        showToast('내보낼 자막이 없습니다. 먼저 자막을 추가해 주세요.', 'warn');
        return;
      }
      const safeName = (state.name || 'newkids-promo').replace(/[\\/:*?"<>|\s]+/g, '_');
      const blob = new Blob([srt], { type: 'text/plain;charset=utf-8' });
      triggerDownloadBlob(blob, `${safeName}.srt`);
      showToast(`자막 파일 '${safeName}.srt'를 저장했습니다.`, 'ok');
    }

    // -------------------------------------------------------------------------
    // 이벤트 바인딩
    // -------------------------------------------------------------------------
    function bindAllEvents() {
      // 프로젝트 제목
      const nameInput = $('ve-project-name');
      if (nameInput) {
        nameInput.addEventListener('change', () => {
          const val = nameInput.value.trim() || '새 홍보 영상';
          store.dispatch((draft) => { draft.name = val; });
        });
      }

      // 비율 전환
      [$('ve-aspect-16-9'), $('ve-aspect-9-16')].forEach((btn) => {
        if (!btn) return;
        btn.addEventListener('click', () => {
          const aspect = btn.dataset.aspect;
          store.dispatch((draft) => State.setAspect(draft, aspect));
        });
      });

      // Undo / Redo
      const undoBtn = $('ve-undo');
      const redoBtn = $('ve-redo');
      if (undoBtn) undoBtn.addEventListener('click', () => store.undo());
      if (redoBtn) redoBtn.addEventListener('click', () => store.redo());

      // 연결 게시글 피커
      const pickerBtn = $('ve-post-picker-btn');
      const pickerPanel = $('ve-post-picker-panel');
      if (pickerBtn && pickerPanel) {
        pickerBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          const willOpen = pickerPanel.hidden;
          pickerPanel.hidden = !willOpen;
          pickerBtn.setAttribute('aria-expanded', String(willOpen));
          if (willOpen) loadPostPickerList();
        });
        document.addEventListener('click', (e) => {
          if (!pickerPanel.hidden && !pickerPanel.contains(e.target) && e.target !== pickerBtn && !pickerBtn.contains(e.target)) {
            pickerPanel.hidden = true;
            pickerBtn.setAttribute('aria-expanded', 'false');
          }
        });
      }

      const postSearch = $('ve-post-search');
      const postCat = $('ve-post-category');
      if (postSearch) {
        postSearch.addEventListener('input', () => {
          clearTimeout(postSearchTimer);
          postSearchTimer = setTimeout(loadPostPickerList, 250);
        });
      }
      if (postCat) postCat.addEventListener('change', loadPostPickerList);

      const postUnlink = $('ve-post-unlink');
      if (postUnlink) {
        postUnlink.addEventListener('click', () => {
          setLinkedPost(null);
          if (pickerPanel) pickerPanel.hidden = true;
          showToast('게시글 연결을 해제했습니다.', 'info');
        });
      }

      const postListEl = $('ve-post-list');
      if (postListEl) {
        postListEl.addEventListener('click', (e) => {
          const item = e.target.closest('[data-pick-post-id]');
          if (!item) return;
          const rows = postListEl._rows || [];
          const picked = rows.find((r) => String(r.id) === String(item.dataset.pickPostId));
          if (!picked) return;
          setLinkedPost(picked, { promptTemplate: true });
          if (pickerPanel) pickerPanel.hidden = true;
          if (pickerBtn) pickerBtn.setAttribute('aria-expanded', 'false');
        });
      }

      // 백업 내보내기 / 불러오기
      const backupExportBtn = $('ve-backup-export');
      if (backupExportBtn) {
        backupExportBtn.addEventListener('click', async () => {
          try {
            const packed = await Storage.packProjectBackup(store.getState(), mediaPool.getBlobMap());
            triggerDownloadBlob(packed.blob, packed.filename);
            if (packed.warning) showToast(packed.warning, 'warn');
            else showToast(`백업 파일 '${packed.filename}'을 저장했습니다.`, 'ok');
          } catch (err) {
            showToast(`백업 실패: ${err && err.message ? err.message : String(err)}`, 'error');
          }
        });
      }

      const backupImportBtn = $('ve-backup-import');
      const backupFileInput = $('ve-backup-file');
      if (backupImportBtn && backupFileInput) {
        backupImportBtn.addEventListener('click', () => {
          backupFileInput.value = '';
          backupFileInput.click();
        });
        backupFileInput.addEventListener('change', async () => {
          const file = backupFileInput.files && backupFileInput.files[0];
          if (!file) return;
          try {
            const unpacked = await Storage.unpackProjectBackup(file);
            stopPlayback();
            await mediaPool.loadFromBlobMap(unpacked.blobs, unpacked.project.assets);
            store.load(unpacked.project);
            selection = { type: null, id: null };
            currentTime = 0;
            if (unpacked.missingAssetIds && unpacked.missingAssetIds.length > 0) {
              showToast(`프로젝트를 불러왔으나 원본 미디어 ${unpacked.missingAssetIds.length}개가 누락되었습니다. 같은 이름의 원본 파일을 다시 추가하면 자동 재연결됩니다.`, 'warn');
            } else {
              showToast(`백업 프로젝트 '${unpacked.project.name || '제목 없음'}'을 복원했습니다.`, 'ok');
            }
          } catch (err) {
            showToast(`백업 불러오기 실패: ${err && err.message ? err.message : String(err)}`, 'error');
          }
        });
      }

      // 모달 열기 버튼들
      if ($('ve-shortcuts-btn')) $('ve-shortcuts-btn').addEventListener('click', openShortcutsModal);
      if ($('ve-projects-btn')) $('ve-projects-btn').addEventListener('click', openProjectsModal);
      if ($('ve-thumb-btn')) $('ve-thumb-btn').addEventListener('click', () => openThumbnailModal(currentTime));
      if ($('ve-btn-frame-thumb')) $('ve-btn-frame-thumb').addEventListener('click', () => openThumbnailModal(currentTime));
      if ($('ve-export-btn')) $('ve-export-btn').addEventListener('click', openExportModal);
      if ($('ve-logout-btn')) {
        $('ve-logout-btn').addEventListener('click', () => {
          if (typeof ctx.onLogout === 'function') ctx.onLogout();
        });
      }

      // 좌측 탭 전환
      document.querySelectorAll('.ve-tab-btn[data-tab]').forEach((btn) => {
        btn.addEventListener('click', () => switchLeftTab(btn.dataset.tab));
      });

      // 미디어 업로드 (드래그&드롭 + 클릭)
      const dropzone = $('ve-media-dropzone');
      const mediaInput = $('ve-media-input');
      const handleMediaFiles = async (files) => {
        if (!files || files.length === 0) return;
        const added = await ctx.importMediaFiles(files);
        if (added && added.length > 0 && store.getState().clips.length === 0) {
          // 첫 미디어가 영상/사진이면 바로 타임라인에 추가해 빠른 시작 지원
          const firstVisual = added.find((a) => a.kind === 'video' || a.kind === 'image');
          if (firstVisual) addAssetToTimeline(firstVisual.id);
        }
      };

      if (dropzone && mediaInput) {
        dropzone.addEventListener('click', () => {
          mediaInput.value = '';
          mediaInput.click();
        });
        dropzone.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            mediaInput.value = '';
            mediaInput.click();
          }
        });
        dropzone.addEventListener('dragover', (e) => {
          e.preventDefault();
          dropzone.classList.add('drag-over');
        });
        dropzone.addEventListener('dragleave', () => dropzone.classList.remove('drag-over'));
        dropzone.addEventListener('drop', (e) => {
          e.preventDefault();
          dropzone.classList.remove('drag-over');
          if (e.dataTransfer && e.dataTransfer.files) handleMediaFiles(e.dataTransfer.files);
        });
        mediaInput.addEventListener('change', () => handleMediaFiles(mediaInput.files));
      }

      // 보관함 클릭 -> 타임라인 추가
      const mediaListEl = $('ve-media-list');
      if (mediaListEl) {
        mediaListEl.addEventListener('click', (e) => {
          const addBtn = e.target.closest('[data-add-asset]');
          const card = e.target.closest('[data-asset-id]');
          const id = (addBtn && addBtn.dataset.addAsset) || (card && card.dataset.assetId);
          if (id) addAssetToTimeline(id);
        });
      }

      // 브랜드 템플릿 & 설정
      document.querySelectorAll('.ve-tpl-card[data-template]').forEach((btn) => {
        btn.addEventListener('click', () => {
          store.dispatch((draft) => State.applyBrandTemplate(draft, btn.dataset.template));
          showToast(`'${State.BRAND_TEMPLATES[btn.dataset.template].label}' 브랜드 템플릿을 적용했습니다.`, 'ok');
        });
      });

      const bindBrandField = (id, pathFn) => {
        const el = $(id);
        if (!el) return;
        el.addEventListener('change', () => {
          store.dispatch((draft) => pathFn(draft, el));
        });
        if (el.type === 'range') {
          el.addEventListener('input', () => {
            if (id === 've-wm-opacity' && $('ve-wm-opacity-val')) {
              $('ve-wm-opacity-val').textContent = `${el.value}%`;
            }
          });
        }
      };

      bindBrandField('ve-intro-enabled', (d, el) => { d.brand.intro.enabled = el.checked; });
      bindBrandField('ve-intro-badge', (d, el) => { d.brand.intro.badge = el.value; });
      bindBrandField('ve-intro-title', (d, el) => { d.brand.intro.title = el.value; });
      bindBrandField('ve-intro-subtitle', (d, el) => { d.brand.intro.subtitle = el.value; });
      bindBrandField('ve-intro-duration', (d, el) => { d.brand.intro.duration = clamp(Number(el.value) || 2.5, 0.5, 10); });

      bindBrandField('ve-outro-enabled', (d, el) => { d.brand.outro.enabled = el.checked; });
      bindBrandField('ve-outro-headline', (d, el) => { d.brand.outro.headline = el.value; });
      bindBrandField('ve-outro-phone', (d, el) => { d.brand.outro.phone = el.value; });
      bindBrandField('ve-outro-cta', (d, el) => { d.brand.outro.cta = el.value; });
      bindBrandField('ve-outro-duration', (d, el) => { d.brand.outro.duration = clamp(Number(el.value) || 3.0, 0.5, 10); });
      bindBrandField('ve-outro-tr-type', (d, el) => {
        if (!d.brand.outro.transitionIn) d.brand.outro.transitionIn = { type: 'none', duration: 0.4 };
        d.brand.outro.transitionIn.type = el.value || 'none';
      });
      bindBrandField('ve-outro-tr-dur', (d, el) => {
        if (!d.brand.outro.transitionIn) d.brand.outro.transitionIn = { type: 'none', duration: 0.4 };
        d.brand.outro.transitionIn.duration = clamp(Number(el.value) || 0.4, 0.1, 2.0);
      });

      bindBrandField('ve-wm-enabled', (d, el) => { d.brand.showWatermark = el.checked; });
      bindBrandField('ve-wm-position', (d, el) => { d.brand.watermarkPosition = el.value; });
      bindBrandField('ve-wm-opacity', (d, el) => { d.brand.watermarkOpacity = clamp((Number(el.value) || 85) / 100, 0.1, 1); });

      // 자막 / 초상권 / 오디오 추가 버튼
      if ($('ve-add-subtitle-btn')) $('ve-add-subtitle-btn').addEventListener('click', addSubtitleAtCurrentTime);
      if ($('ve-sub-batch-btn')) $('ve-sub-batch-btn').addEventListener('click', openScriptModal);
      if ($('ve-sub-export-btn')) $('ve-sub-export-btn').addEventListener('click', exportSubtitlesSrt);
      const subImportBtn = $('ve-sub-import-btn');
      const subImportFile = $('ve-sub-import-file');
      if (subImportBtn && subImportFile) {
        subImportBtn.addEventListener('click', () => {
          subImportFile.value = '';
          subImportFile.click();
        });
        subImportFile.addEventListener('change', () => {
          const file = subImportFile.files && subImportFile.files[0];
          if (file) importSubtitleFile(file);
        });
      }

      if ($('ve-add-mask-btn')) $('ve-add-mask-btn').addEventListener('click', () => addMaskToActiveClip('mosaic'));
      document.querySelectorAll('[data-add-mask-mode]').forEach((btn) => {
        btn.addEventListener('click', () => addMaskToActiveClip(btn.dataset.addMaskMode));
      });
      if ($('ve-detect-faces-btn')) $('ve-detect-faces-btn').addEventListener('click', runFaceDetection);
      const leftTargetSel = $('ve-face-target-mode');
      if (leftTargetSel) leftTargetSel.addEventListener('change', () => syncTargetModeSelects(leftTargetSel.value));
      if ($('ve-face-add-all')) $('ve-face-add-all').addEventListener('click', addAllDetectedFaces);
      if ($('ve-face-clear')) $('ve-face-clear').addEventListener('click', clearDetectedFaces);

      const audioTab = $('ve-tab-audio');
      if (audioTab) {
        audioTab.addEventListener('click', (e) => {
          const prevBtn = e.target.closest('[data-preview-preset]');
          if (prevBtn) {
            togglePresetPreview(prevBtn.dataset.previewPreset, Number(prevBtn.dataset.previewDur));
            return;
          }
          const addBgm = e.target.closest('[data-add-bgm]');
          if (addBgm) {
            addBuiltinAudioTrack('bgm', addBgm.dataset.addBgm);
            return;
          }
          const addSfx = e.target.closest('[data-add-sfx]');
          if (addSfx) {
            addBuiltinAudioTrack('sfx', addSfx.dataset.addSfx);
          }
        });
      }

      const audioUpBtn = $('ve-audio-upload-btn');
      const audioFileInput = $('ve-audio-file-input');
      if (audioUpBtn && audioFileInput) {
        audioUpBtn.addEventListener('click', () => {
          audioFileInput.value = '';
          audioFileInput.click();
        });
        audioFileInput.addEventListener('change', async () => {
          const files = audioFileInput.files;
          if (!files || files.length === 0) return;
          const added = await ctx.importMediaFiles(files);
          if (added) {
            added.filter((a) => a.kind === 'audio').forEach((a) => addAssetToTimeline(a.id));
          }
        });
      }

      // 좌측 초상권 목록 순서 변경 (▲/▼ 버튼 + HTML5 드래그 앤 드롭)
      const maskListEl = $('ve-mask-list');
      if (maskListEl) {
        let draggingMaskId = null;
        const clearMaskDropClasses = () => {
          maskListEl.querySelectorAll('.ve-mask-card').forEach((c) => {
            c.classList.remove('drag-over-top', 'drag-over-bottom', 'dragging-card');
          });
        };

        maskListEl.addEventListener('click', (e) => {
          const upBtn = e.target.closest('[data-move-mask-up]');
          if (upBtn) {
            e.stopPropagation();
            const id = upBtn.dataset.moveMaskUp;
            const idx = (store.getState().masks || []).findIndex((m) => m.id === id);
            if (idx > 0) reorderMask(idx, idx - 1);
            return;
          }
          const downBtn = e.target.closest('[data-move-mask-down]');
          if (downBtn) {
            e.stopPropagation();
            const id = downBtn.dataset.moveMaskDown;
            const list = store.getState().masks || [];
            const idx = list.findIndex((m) => m.id === id);
            if (idx >= 0 && idx < list.length - 1) reorderMask(idx, idx + 1);
          }
        });

        maskListEl.addEventListener('dragstart', (e) => {
          const card = e.target.closest('.ve-mask-card[data-select-id]');
          if (!card) return;
          draggingMaskId = card.dataset.selectId;
          card.classList.add('dragging-card');
          if (e.dataTransfer) {
            e.dataTransfer.effectAllowed = 'move';
            try { e.dataTransfer.setData('text/plain', draggingMaskId); } catch (_) {}
          }
        });

        maskListEl.addEventListener('dragover', (e) => {
          if (!draggingMaskId) return;
          const card = e.target.closest('.ve-mask-card[data-select-id]');
          if (!card || card.dataset.selectId === draggingMaskId) return;
          e.preventDefault();
          if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
          maskListEl.querySelectorAll('.ve-mask-card').forEach((c) => {
            if (c !== card) c.classList.remove('drag-over-top', 'drag-over-bottom');
          });
          const rect = card.getBoundingClientRect();
          const isTop = e.clientY < rect.top + rect.height / 2;
          card.classList.toggle('drag-over-top', isTop);
          card.classList.toggle('drag-over-bottom', !isTop);
        });

        maskListEl.addEventListener('dragleave', (e) => {
          const card = e.target.closest('.ve-mask-card[data-select-id]');
          if (card && !card.contains(e.relatedTarget)) {
            card.classList.remove('drag-over-top', 'drag-over-bottom');
          }
        });

        maskListEl.addEventListener('drop', (e) => {
          if (!draggingMaskId) return;
          const card = e.target.closest('.ve-mask-card[data-select-id]');
          const srcId = draggingMaskId;
          draggingMaskId = null;
          if (!card || card.dataset.selectId === srcId) {
            clearMaskDropClasses();
            return;
          }
          e.preventDefault();
          const rect = card.getBoundingClientRect();
          const isTop = e.clientY < rect.top + rect.height / 2;
          const targetId = card.dataset.selectId;
          clearMaskDropClasses();

          const list = store.getState().masks || [];
          const fromIdx = list.findIndex((m) => m.id === srcId);
          const rawTargetIdx = list.findIndex((m) => m.id === targetId);
          if (fromIdx < 0 || rawTargetIdx < 0) return;
          let toIdx = isTop ? rawTargetIdx : rawTargetIdx + 1;
          if (fromIdx < toIdx) toIdx -= 1;
          reorderMask(fromIdx, clamp(toIdx, 0, list.length - 1));
        });

        maskListEl.addEventListener('dragend', () => {
          draggingMaskId = null;
          clearMaskDropClasses();
        });
      }

      // 좌측 목록 선택 위임 (단일 / Ctrl+클릭 토글 / Shift+클릭 범위 선택 — 단일 선택 시 보이지 않는 구간이면 시작 시점으로 이동)
      [$('ve-subtitle-list'), $('ve-mask-list'), $('ve-audio-track-list')].forEach((listEl) => {
        if (!listEl) return;
        listEl.addEventListener('click', (e) => {
          if (e.target.closest('[data-move-mask-up], [data-move-mask-down]')) return;
          const card = e.target.closest('[data-select-type]');
          if (!card) return;
          const type = card.dataset.selectType;
          const id = card.dataset.selectId;
          const isMod = Boolean(e.ctrlKey || e.metaKey);
          const isShift = Boolean(e.shiftKey);
          const state = store.getState();

          if (isMod) {
            toggleSelectItem(type, id);
            return;
          }
          if (isShift) {
            const orderedIds = Array.from(listEl.querySelectorAll(`[data-select-type="${type}"]`))
              .map((el) => el.dataset.selectId)
              .filter(Boolean);
            selectRangeItems(type, id, orderedIds);
            return;
          }

          if (type === 'subtitle') {
            const sub = (state.subtitles || []).find((s) => s.id === id);
            if (sub && (currentTime < sub.start || currentTime > sub.end)) {
              setCurrentTime(sub.start);
            }
          } else if (type === 'mask') {
            const mask = (state.masks || []).find((m) => m.id === id);
            if (mask) {
              const tl = State.computeTimeline(state);
              const seg = tl.segments.find((s) => s.kind === 'clip' && s.clipId === mask.clipId);
              const clip = (state.clips || []).find((c) => c.id === mask.clipId);
              if (seg && clip) {
                const trimStart = Number.isFinite(clip.trimStart) ? clip.trimStart : 0;
                const tlStart = seg.start + Math.max(0, (Number(mask.localStart) || 0) - trimStart) / (seg.speed || 1);
                if (currentTime < seg.start || currentTime > seg.end) {
                  setCurrentTime(clamp(tlStart, seg.start, seg.end));
                }
              }
            }
          }
          selectItem(type, id);
        });
      });

      // 트랜스포트 바
      if ($('ve-btn-start')) $('ve-btn-start').addEventListener('click', () => { stopPlayback(); setCurrentTime(0); });
      if ($('ve-btn-play')) $('ve-btn-play').addEventListener('click', () => (isPlaying ? stopPlayback() : startPlayback()));
      if ($('ve-btn-end')) {
        $('ve-btn-end').addEventListener('click', () => {
          stopPlayback();
          const tl = State.computeTimeline(store.getState());
          setCurrentTime(tl.totalDuration);
        });
      }
      if ($('ve-btn-split')) $('ve-btn-split').addEventListener('click', () => splitActiveClipAtCurrentTime());
      if ($('ve-btn-merge')) $('ve-btn-merge').addEventListener('click', () => mergeSelectedItem());
      if ($('ve-btn-delete')) $('ve-btn-delete').addEventListener('click', deleteSelectedItem);

      // 타임라인 줌(5~240px/s) & Ctrl+Wheel & 패널 높이 조절 & 전 트랙 직접 드래그/리사이즈
      const zoomInput = $('ve-timeline-zoom');
      const setZoom = (val) => {
        pxPerSec = clamp(Math.round(Number(val) || 60), 5, 240);
        if (zoomInput) zoomInput.value = String(pxPerSec);
        if ($('ve-zoom-label')) $('ve-zoom-label').textContent = `${pxPerSec}px/s`;
        renderTimeline();
      };
      const stepZoom = (sign) => {
        if (sign > 0) {
          setZoom(pxPerSec < 25 ? pxPerSec + 5 : pxPerSec + 15);
        } else {
          setZoom(pxPerSec <= 25 ? pxPerSec - 5 : pxPerSec - 15);
        }
      };
      if (zoomInput) zoomInput.addEventListener('input', () => setZoom(zoomInput.value));
      if ($('ve-zoom-out')) $('ve-zoom-out').addEventListener('click', () => stepZoom(-1));
      if ($('ve-zoom-in')) $('ve-zoom-in').addEventListener('click', () => stepZoom(1));

      const tracksScroll = $('ve-tracks-scroll');
      if (tracksScroll) {
        tracksScroll.addEventListener('wheel', (e) => {
          if (e.ctrlKey || e.metaKey) {
            e.preventDefault();
            stepZoom(e.deltaY < 0 ? 1 : -1);
          }
        }, { passive: false });
      }

      // 타임라인 패널 상단 경계 높이 리사이저 (180px ~ 460px)
      const tlResizer = $('ve-timeline-resizer');
      const tlSection = $('ve-timeline');
      if (tlResizer && tlSection) {
        let resizePanel = null;
        tlResizer.addEventListener('pointerdown', (e) => {
          if (e.button !== 0) return;
          resizePanel = {
            startY: e.clientY,
            startHeight: tlSection.getBoundingClientRect().height || 240,
          };
          tlResizer.classList.add('resizing');
          try { tlResizer.setPointerCapture(e.pointerId); } catch (_) {}
        });
        tlResizer.addEventListener('pointermove', (e) => {
          if (!resizePanel) return;
          const nextH = clamp(Math.round(resizePanel.startHeight - (e.clientY - resizePanel.startY)), 180, 460);
          tlSection.style.height = `${nextH}px`;
        });
        const finishPanelResize = (e) => {
          if (!resizePanel) return;
          resizePanel = null;
          tlResizer.classList.remove('resizing');
          try { tlResizer.releasePointerCapture(e.pointerId); } catch (_) {}
        };
        tlResizer.addEventListener('pointerup', finishPanelResize);
        tlResizer.addEventListener('pointercancel', finishPanelResize);
      }

      // 타임라인 드래그 실시간 시간 툴팁 및 클립 레인 후속 세그먼트 실시간 위치 동기화
      const tlTooltip = $('ve-tl-drag-tooltip');
      const showTlDragTooltip = (text, clientX, blockEl) => {
        if (!tlTooltip) return;
        tlTooltip.textContent = text;
        const rect = blockEl ? blockEl.getBoundingClientRect() : null;
        const topY = rect ? Math.max(36, rect.top - 8) : 120;
        const safeX = clamp(clientX, 88, Math.max(88, window.innerWidth - 88));
        tlTooltip.style.left = `${Math.round(safeX)}px`;
        tlTooltip.style.top = `${Math.round(topY)}px`;
        tlTooltip.hidden = false;
      };
      const hideTlDragTooltip = () => {
        if (tlTooltip) tlTooltip.hidden = true;
      };

      const syncLiveSegmentLaneLayout = () => {
        const previewState = buildRenderProjectWithDrag(store.getState());
        const previewTl = State.computeTimeline(previewState);
        const canvasW = Math.max(820, Math.ceil((Math.max(previewTl.totalDuration, 10) + 4) * pxPerSec));
        const tc = $('ve-tracks-canvas');
        if (tc) tc.style.width = `${canvasW}px`;

        // 1) #ve-track-clips 내 모든 세그먼트(intro / clip / outro)의 left·width 실시간 동기화
        const clipsLane = $('ve-track-clips');
        if (clipsLane) {
          const segBlocks = Array.from(clipsLane.querySelectorAll('.ve-tl-block'));
          const byKey = new Map();
          segBlocks.forEach((el) => {
            const k = `${el.dataset.tlType || ''}:${el.dataset.tlId || ''}`;
            byKey.set(k, el);
          });
          previewTl.segments.forEach((seg) => {
            const key = seg.kind === 'clip' ? `clip:${seg.clipId}` : `${seg.kind}:${seg.kind}`;
            const el = byKey.get(key);
            if (!el) return;
            const segStart = round3(safeNum(seg.start, 0, 0));
            const segDur = round3(safeNum(seg.duration, 0.1, 0.1));
            el.style.left = `${Math.round(segStart * pxPerSec)}px`;
            el.style.width = `${Math.max(24, Math.round(segDur * pxPerSec))}px`;
          });
        }

        // 2) #ve-track-masks 블록들도 부모 클립의 이동/트림에 맞춰 실시간 동기화
        const masksLane = $('ve-track-masks');
        if (masksLane) {
          const segByClipId = new Map();
          previewTl.segments.forEach((seg) => {
            if (seg.kind === 'clip') segByClipId.set(seg.clipId, seg);
          });
          const maskBlocks = new Map();
          masksLane.querySelectorAll('.ve-tl-mask').forEach((el) => {
            if (el.dataset.tlId) maskBlocks.set(el.dataset.tlId, el);
          });
          (previewState.masks || []).forEach((m) => {
            const el = maskBlocks.get(m.id);
            const seg = segByClipId.get(m.clipId);
            const clip = (previewState.clips || []).find((c) => c.id === m.clipId);
            if (!el || !seg || !clip) return;
            const trimStart = safeNum(clip.trimStart, 0, 0);
            const trimEnd = safeNum(clip.trimEnd, trimStart + safeNum(clip.duration, seg.duration, 0.1), 0.1);
            const visStart = Math.max(trimStart, safeNum(m.localStart, 0, 0));
            const visEnd = Math.min(trimEnd, safeNum(m.localEnd, trimEnd, 0));
            const speed = safeNum(seg.speed, 1, 0.5, 2);
            const tlStart = round3(safeNum(seg.start, 0, 0) + (visStart - trimStart) / speed);
            const tlDur = Math.max(0, (visEnd - visStart) / speed);
            el.style.left = `${Math.round(tlStart * pxPerSec)}px`;
            el.style.width = `${Math.max(22, Math.round(tlDur * pxPerSec))}px`;
          });
        }

        // 3) 반복 재생(loop) 중인 오디오 블록 길이도 총 길이 변화에 맞춰 실시간 동기화
        const audLane = $('ve-track-audio');
        if (audLane) {
          const audBlocks = new Map();
          audLane.querySelectorAll('.ve-tl-audio').forEach((el) => {
            if (el.dataset.tlId) audBlocks.set(el.dataset.tlId, el);
          });
          (previewState.audioTracks || []).forEach((t) => {
            if (!t.loop) return;
            const el = audBlocks.get(t.id);
            if (!el) return;
            const start = round3(safeNum(t.start, 0, 0));
            const span = Math.max(1, previewTl.totalDuration - start);
            el.style.width = `${Math.max(26, Math.round(span * pxPerSec))}px`;
          });
        }
      };

      const ruler = $('ve-timeline-ruler');
      if (ruler) {
        let scrubbing = false;
        const scrubFromEvent = (e) => {
          const rect = ruler.getBoundingClientRect();
          const x = Math.max(0, e.clientX - rect.left);
          setCurrentTime(x / pxPerSec);
        };
        ruler.addEventListener('pointerdown', (e) => {
          scrubbing = true;
          stopPlayback();
          ruler.setPointerCapture(e.pointerId);
          scrubFromEvent(e);
        });
        ruler.addEventListener('pointermove', (e) => {
          if (scrubbing) scrubFromEvent(e);
        });
        const stopScrub = (e) => {
          if (!scrubbing) return;
          scrubbing = false;
          try { ruler.releasePointerCapture(e.pointerId); } catch (_) {}
        };
        ruler.addEventListener('pointerup', stopScrub);
        ruler.addEventListener('pointercancel', stopScrub);
      }

      // 전 트랙 블록 통합 직접 리사이즈 & 다중 드래그 & 빈 공간 박스 선택(Marquee)
      const tracksCanvas = $('ve-tracks-canvas');
      const marqueeEl = $('ve-tl-marquee');
      const clearMarqueeHits = () => {
        if (!tracksCanvas) return;
        tracksCanvas.querySelectorAll('.ve-tl-block.marquee-hit').forEach((el) => el.classList.remove('marquee-hit'));
      };
      const buildMultiMovePeers = (state, tl, primaryType, primaryId) => {
        if (!isItemSelected(primaryType, primaryId) || selectedItems.length <= 1) return [];
        const peers = [];
        selectedItems.forEach((it) => {
          if (it.type === primaryType && it.id === primaryId) return;
          if (it.type === 'subtitle') {
            const s = (state.subtitles || []).find((x) => x.id === it.id);
            if (!s) return;
            const origStart = round3(safeNum(s.start, 0, 0));
            const origEnd = round3(safeNum(s.end, origStart + 1, 0.1));
            const el = tracksCanvas ? tracksCanvas.querySelector(`.ve-tl-block[data-tl-type="subtitle"][data-tl-id="${it.id}"]`) : null;
            peers.push({ type: 'subtitle', id: it.id, origStart, origEnd, nextStart: origStart, nextEnd: origEnd, blockEl: el });
          } else if (it.type === 'mask') {
            const m = (state.masks || []).find((x) => x.id === it.id);
            if (!m) return;
            const c = (state.clips || []).find((x) => x.id === m.clipId);
            const seg = tl.segments.find((s) => s.kind === 'clip' && s.clipId === m.clipId);
            if (!c || !seg) return;
            const speed = safeNum(seg.speed, 1, 0.5, 2);
            const clipTrimStart = round3(safeNum(c.trimStart, 0, 0));
            const clipTrimEnd = round3(safeNum(c.trimEnd, clipTrimStart + safeNum(c.duration, seg.duration, 0.1), 0.1));
            const origLocalStart = round3(clamp(safeNum(m.localStart, clipTrimStart, 0), clipTrimStart, clipTrimEnd));
            const origLocalEnd = round3(clamp(safeNum(m.localEnd, clipTrimEnd, 0.1), origLocalStart + 0.1, clipTrimEnd));
            const el = tracksCanvas ? tracksCanvas.querySelector(`.ve-tl-block[data-tl-type="mask"][data-tl-id="${it.id}"]`) : null;
            peers.push({
              type: 'mask',
              id: it.id,
              segStart: round3(safeNum(seg.start, 0, 0)),
              speed,
              clipTrimStart,
              clipTrimEnd,
              origLocalStart,
              origLocalEnd,
              nextLocalStart: origLocalStart,
              nextLocalEnd: origLocalEnd,
              blockEl: el,
            });
          } else if (it.type === 'audio') {
            const t = (state.audioTracks || []).find((x) => x.id === it.id);
            if (!t) return;
            const origStart = round3(safeNum(t.start, 0, 0));
            const origLoop = Boolean(t.loop);
            const origDuration = round3(safeNum(t.duration, 4, 0.3));
            const el = tracksCanvas ? tracksCanvas.querySelector(`.ve-tl-block[data-tl-type="audio"][data-tl-id="${it.id}"]`) : null;
            peers.push({
              type: 'audio',
              id: it.id,
              totalDur: tl.totalDuration,
              origStart,
              origLoop,
              origDuration,
              nextStart: origStart,
              blockEl: el,
            });
          }
        });
        return peers;
      };

      if (tracksCanvas) {
        tracksCanvas.addEventListener('pointerdown', (e) => {
          if (e.button !== 0) return;
          if (e.target.closest('#ve-timeline-ruler')) return;

          const block = e.target.closest('.ve-tl-block');
          if (!block) {
            // 타임라인 빈 공간 드래그 -> 박스 다중 선택(Marquee) 시작
            const rect = tracksCanvas.getBoundingClientRect();
            marqueeState = {
              pointerId: e.pointerId,
              startX: e.clientX - rect.left,
              startY: e.clientY - rect.top,
              curX: e.clientX - rect.left,
              curY: e.clientY - rect.top,
              additive: Boolean(e.ctrlKey || e.metaKey || e.shiftKey),
              active: false,
              captured: false,
              hits: [],
            };
            return;
          }

          const type = block.dataset.tlType;
          const id = block.dataset.tlId;
          if (!type || !id) return;

          const handleEl = e.target.closest('[data-tl-resize]');
          let mode = null;
          if (handleEl) {
            mode = handleEl.dataset.tlResize === 'left' ? 'resize-left' : 'resize-right';
          } else if (type === 'subtitle' || type === 'mask' || type === 'audio') {
            mode = 'move';
          } else {
            return;
          }

          const state = store.getState();
          const tl = State.computeTimeline(state);
          const origLeftPx = parseFloat(block.style.left) || 0;
          const origWidthPx = parseFloat(block.style.width) || 24;

          let nextDrag = null;

          if (type === 'clip') {
            const clip = (state.clips || []).find((c) => c.id === id);
            const seg = tl.segments.find((s) => s.kind === 'clip' && s.clipId === id);
            if (!clip || !seg) return;
            const speed = safeNum(clip.speed, 1, 0.5, 2);
            if (clip.kind === 'video') {
              const asset = (state.assets || []).find((a) => a && a.id === clip.assetId);
              const origTrimStart = round3(safeNum(clip.trimStart, 0, 0));
              const origTrimEnd = round3(safeNum(clip.trimEnd, origTrimStart + safeNum(clip.duration, seg.duration, 0.1), 0.1));
              const maxEnd =
                asset && Number.isFinite(asset.duration) && asset.duration > 0
                  ? Math.max(origTrimEnd, round3(asset.duration))
                  : Math.max(origTrimEnd, 600);
              nextDrag = {
                type: 'clip',
                clipKind: 'video',
                id,
                mode,
                startClientX: e.clientX,
                origLeftPx,
                origWidthPx,
                speed,
                origTrimStart,
                origTrimEnd,
                maxEnd,
                nextTrimStart: origTrimStart,
                nextTrimEnd: origTrimEnd,
                blockEl: block,
                moved: false,
              };
            } else {
              const origDuration = round3(safeNum(clip.duration, 4, 0.5, 60));
              nextDrag = {
                type: 'clip',
                clipKind: 'image',
                id,
                mode,
                startClientX: e.clientX,
                origLeftPx,
                origWidthPx,
                origDuration,
                nextDuration: origDuration,
                blockEl: block,
                moved: false,
              };
            }
          } else if (type === 'intro') {
            if (mode !== 'resize-right') return;
            const origDuration = round3(safeNum(state.brand && state.brand.intro && state.brand.intro.duration, 2.5, 0.5, 10));
            nextDrag = {
              type: 'intro',
              id: 'intro',
              mode,
              startClientX: e.clientX,
              origLeftPx,
              origWidthPx,
              origDuration,
              nextDuration: origDuration,
              blockEl: block,
              moved: false,
            };
          } else if (type === 'outro') {
            const origDuration = round3(safeNum(state.brand && state.brand.outro && state.brand.outro.duration, 3.0, 0.5, 10));
            nextDrag = {
              type: 'outro',
              id: 'outro',
              mode,
              startClientX: e.clientX,
              origLeftPx,
              origWidthPx,
              origDuration,
              nextDuration: origDuration,
              blockEl: block,
              moved: false,
            };
          } else if (type === 'subtitle') {
            const sub = (state.subtitles || []).find((s) => s.id === id);
            if (!sub) return;
            const origStart = round3(safeNum(sub.start, 0, 0));
            const origEnd = round3(safeNum(sub.end, origStart + 1, 0.1));
            nextDrag = {
              type: 'subtitle',
              id,
              mode,
              startClientX: e.clientX,
              origStart,
              origEnd,
              nextStart: origStart,
              nextEnd: origEnd,
              blockEl: block,
              moved: false,
            };
          } else if (type === 'mask') {
            const mask = (state.masks || []).find((m) => m.id === id);
            if (!mask) return;
            const clip = (state.clips || []).find((c) => c.id === mask.clipId);
            const seg = tl.segments.find((s) => s.kind === 'clip' && s.clipId === mask.clipId);
            if (!clip || !seg) return;
            const speed = safeNum(seg.speed, 1, 0.5, 2);
            const clipTrimStart = round3(safeNum(clip.trimStart, 0, 0));
            const clipTrimEnd = round3(safeNum(clip.trimEnd, clipTrimStart + safeNum(clip.duration, seg.duration, 0.1), 0.1));
            const origLocalStart = round3(clamp(safeNum(mask.localStart, clipTrimStart, 0), clipTrimStart, clipTrimEnd));
            const origLocalEnd = round3(clamp(safeNum(mask.localEnd, clipTrimEnd, 0.1), origLocalStart + 0.1, clipTrimEnd));
            nextDrag = {
              type: 'mask',
              id,
              mode,
              startClientX: e.clientX,
              segStart: round3(safeNum(seg.start, 0, 0)),
              speed,
              clipTrimStart,
              clipTrimEnd,
              origLocalStart,
              origLocalEnd,
              nextLocalStart: origLocalStart,
              nextLocalEnd: origLocalEnd,
              blockEl: block,
              moved: false,
            };
          } else if (type === 'audio') {
            const track = (state.audioTracks || []).find((t) => t.id === id);
            if (!track) return;
            const origStart = round3(safeNum(track.start, 0, 0));
            const origLoop = Boolean(track.loop);
            const origDuration = round3(safeNum(track.duration, 4, 0.3));
            const origSpan = origLoop ? Math.max(0.3, round3(tl.totalDuration - origStart)) : origDuration;
            nextDrag = {
              type: 'audio',
              id,
              mode,
              startClientX: e.clientX,
              totalDur: tl.totalDuration,
              origStart,
              origLoop,
              origDuration,
              origSpan,
              nextStart: origStart,
              nextDuration: origDuration,
              nextLoop: origLoop,
              blockEl: block,
              moved: false,
            };
          }

          if (!nextDrag) return;
          nextDrag.pointerId = e.pointerId;
          nextDrag.captured = false;
          nextDrag.ctrlKey = Boolean(e.ctrlKey || e.metaKey);
          nextDrag.shiftKey = Boolean(e.shiftKey);
          nextDrag.multiPeers =
            mode === 'move' && !nextDrag.ctrlKey && !nextDrag.shiftKey
              ? buildMultiMovePeers(state, tl, type, id)
              : [];
          tlDragState = nextDrag;
        });

        tracksCanvas.addEventListener('pointermove', (e) => {
          if (marqueeState) {
            const rect = tracksCanvas.getBoundingClientRect();
            marqueeState.curX = clamp(e.clientX - rect.left, 0, rect.width);
            marqueeState.curY = clamp(e.clientY - rect.top, 0, rect.height);
            const dx = marqueeState.curX - marqueeState.startX;
            const dy = marqueeState.curY - marqueeState.startY;
            if (!marqueeState.active) {
              if (Math.hypot(dx, dy) < 4) return;
              marqueeState.active = true;
              try {
                tracksCanvas.setPointerCapture(e.pointerId);
                marqueeState.captured = true;
              } catch (_) {}
            }
            const left = Math.min(marqueeState.startX, marqueeState.curX);
            const top = Math.min(marqueeState.startY, marqueeState.curY);
            const width = Math.abs(dx);
            const height = Math.abs(dy);
            if (marqueeEl) {
              marqueeEl.hidden = false;
              marqueeEl.style.left = `${Math.round(left)}px`;
              marqueeEl.style.top = `${Math.round(top)}px`;
              marqueeEl.style.width = `${Math.round(width)}px`;
              marqueeEl.style.height = `${Math.round(height)}px`;
            }

            const boxLeft = rect.left + left;
            const boxRight = boxLeft + width;
            const boxTop = rect.top + top;
            const boxBottom = boxTop + height;
            const hits = [];
            tracksCanvas.querySelectorAll('.ve-tl-block[data-tl-type][data-tl-id]').forEach((blk) => {
              const t = blk.dataset.tlType;
              if (t !== 'clip' && t !== 'subtitle' && t !== 'mask' && t !== 'audio') return;
              const br = blk.getBoundingClientRect();
              const overlap = br.right >= boxLeft && br.left <= boxRight && br.bottom >= boxTop && br.top <= boxBottom;
              blk.classList.toggle('marquee-hit', overlap);
              if (overlap) hits.push({ type: t, id: blk.dataset.tlId });
            });
            marqueeState.hits = hits;
            return;
          }

          if (!tlDragState) return;
          const dx = e.clientX - tlDragState.startClientX;
          if (!tlDragState.moved) {
            if (Math.abs(dx) < 3) return;
            tlDragState.moved = true;
            if (tlDragState.blockEl) tlDragState.blockEl.classList.add('dragging');
            if (Array.isArray(tlDragState.multiPeers)) {
              tlDragState.multiPeers.forEach((p) => { if (p.blockEl) p.blockEl.classList.add('dragging'); });
            }
            try {
              tracksCanvas.setPointerCapture(e.pointerId);
              tlDragState.captured = true;
            } catch (_) {}
          }

          const dt = dx / pxPerSec;
          let tooltipText = '';

          if (tlDragState.type === 'clip') {
            if (tlDragState.clipKind === 'video') {
              const deltaLocal = dt * tlDragState.speed;
              if (tlDragState.mode === 'resize-left') {
                tlDragState.nextTrimStart = round3(clamp(tlDragState.origTrimStart + deltaLocal, 0, Math.max(0, tlDragState.origTrimEnd - 0.1)));
                tlDragState.nextTrimEnd = tlDragState.origTrimEnd;
              } else {
                tlDragState.nextTrimStart = tlDragState.origTrimStart;
                tlDragState.nextTrimEnd = round3(clamp(tlDragState.origTrimEnd + deltaLocal, tlDragState.origTrimStart + 0.1, tlDragState.maxEnd));
              }
              const localDur = round3(tlDragState.nextTrimEnd - tlDragState.nextTrimStart);
              const tlDur = localDur / tlDragState.speed;
              syncLiveSegmentLaneLayout();
              tooltipText =
                tlDragState.speed !== 1
                  ? `${tlDragState.nextTrimStart.toFixed(1)}s ~ ${tlDragState.nextTrimEnd.toFixed(1)}s (재생 ${tlDur.toFixed(1)}s)`
                  : `${tlDragState.nextTrimStart.toFixed(1)}s ~ ${tlDragState.nextTrimEnd.toFixed(1)}s (${localDur.toFixed(1)}s)`;
            } else {
              const delta = tlDragState.mode === 'resize-left' ? -dt : dt;
              tlDragState.nextDuration = round3(clamp(tlDragState.origDuration + delta, 0.5, 60));
              syncLiveSegmentLaneLayout();
              tooltipText = `사진 길이 ${tlDragState.nextDuration.toFixed(1)}s`;
            }
          } else if (tlDragState.type === 'intro' || tlDragState.type === 'outro') {
            const delta = tlDragState.mode === 'resize-left' ? -dt : dt;
            tlDragState.nextDuration = round3(clamp(tlDragState.origDuration + delta, 0.5, 10));
            syncLiveSegmentLaneLayout();
            tooltipText = `${tlDragState.type === 'intro' ? '인트로' : '아웃트로'} ${tlDragState.nextDuration.toFixed(1)}s`;
          } else if (tlDragState.type === 'subtitle') {
            if (tlDragState.mode === 'move') {
              const dur = Math.max(0.1, tlDragState.origEnd - tlDragState.origStart);
              tlDragState.nextStart = round3(Math.max(0, tlDragState.origStart + dt));
              tlDragState.nextEnd = round3(tlDragState.nextStart + dur);
            } else if (tlDragState.mode === 'resize-left') {
              tlDragState.nextStart = round3(clamp(tlDragState.origStart + dt, 0, Math.max(0, tlDragState.origEnd - 0.1)));
              tlDragState.nextEnd = tlDragState.origEnd;
            } else {
              tlDragState.nextStart = tlDragState.origStart;
              tlDragState.nextEnd = round3(Math.max(tlDragState.origStart + 0.1, tlDragState.origEnd + dt));
            }
            const leftPx = Math.round(tlDragState.nextStart * pxPerSec);
            const widthPx = Math.max(24, Math.round((tlDragState.nextEnd - tlDragState.nextStart) * pxPerSec));
            if (tlDragState.blockEl) {
              tlDragState.blockEl.style.left = `${leftPx}px`;
              tlDragState.blockEl.style.width = `${widthPx}px`;
            }
            tooltipText = `${tlDragState.nextStart.toFixed(1)}s ~ ${tlDragState.nextEnd.toFixed(1)}s (${(tlDragState.nextEnd - tlDragState.nextStart).toFixed(1)}s)`;
          } else if (tlDragState.type === 'mask') {
            const deltaLocal = dt * tlDragState.speed;
            if (tlDragState.mode === 'move') {
              const span = Math.max(0.1, tlDragState.origLocalEnd - tlDragState.origLocalStart);
              const maxStart = Math.max(tlDragState.clipTrimStart, tlDragState.clipTrimEnd - span);
              tlDragState.nextLocalStart = round3(clamp(tlDragState.origLocalStart + deltaLocal, tlDragState.clipTrimStart, maxStart));
              tlDragState.nextLocalEnd = round3(Math.min(tlDragState.clipTrimEnd, tlDragState.nextLocalStart + span));
            } else if (tlDragState.mode === 'resize-left') {
              tlDragState.nextLocalStart = round3(clamp(tlDragState.origLocalStart + deltaLocal, tlDragState.clipTrimStart, Math.max(tlDragState.clipTrimStart, tlDragState.origLocalEnd - 0.1)));
              tlDragState.nextLocalEnd = tlDragState.origLocalEnd;
            } else {
              tlDragState.nextLocalStart = tlDragState.origLocalStart;
              tlDragState.nextLocalEnd = round3(clamp(tlDragState.origLocalEnd + deltaLocal, Math.min(tlDragState.clipTrimEnd, tlDragState.origLocalStart + 0.1), tlDragState.clipTrimEnd));
            }
            const tlStart = tlDragState.segStart + (tlDragState.nextLocalStart - tlDragState.clipTrimStart) / tlDragState.speed;
            const tlDur = (tlDragState.nextLocalEnd - tlDragState.nextLocalStart) / tlDragState.speed;
            const leftPx = Math.round(tlStart * pxPerSec);
            const widthPx = Math.max(22, Math.round(tlDur * pxPerSec));
            if (tlDragState.blockEl) {
              tlDragState.blockEl.style.left = `${leftPx}px`;
              tlDragState.blockEl.style.width = `${widthPx}px`;
            }
            tooltipText = `${tlDragState.nextLocalStart.toFixed(1)}s ~ ${tlDragState.nextLocalEnd.toFixed(1)}s (${(tlDragState.nextLocalEnd - tlDragState.nextLocalStart).toFixed(1)}s)`;
          } else if (tlDragState.type === 'audio') {
            const origEnd = round3(tlDragState.origStart + tlDragState.origSpan);
            let visualSpan = tlDragState.origSpan;
            if (tlDragState.mode === 'move') {
              tlDragState.nextStart = round3(Math.max(0, tlDragState.origStart + dt));
              tlDragState.nextDuration = tlDragState.origDuration;
              tlDragState.nextLoop = tlDragState.origLoop;
              visualSpan = tlDragState.nextLoop ? Math.max(0.3, tlDragState.totalDur - tlDragState.nextStart) : tlDragState.nextDuration;
            } else if (tlDragState.mode === 'resize-left') {
              tlDragState.nextStart = round3(clamp(tlDragState.origStart + dt, 0, Math.max(0, origEnd - 0.3)));
              tlDragState.nextDuration = tlDragState.origLoop
                ? tlDragState.origDuration
                : round3(Math.max(0.3, origEnd - tlDragState.nextStart));
              tlDragState.nextLoop = tlDragState.origLoop;
              visualSpan = tlDragState.nextLoop ? Math.max(0.3, tlDragState.totalDur - tlDragState.nextStart) : tlDragState.nextDuration;
            } else {
              tlDragState.nextStart = tlDragState.origStart;
              tlDragState.nextDuration = round3(Math.max(0.3, tlDragState.origSpan + dt));
              tlDragState.nextLoop = false;
              visualSpan = tlDragState.nextDuration;
            }
            const leftPx = Math.round(tlDragState.nextStart * pxPerSec);
            const widthPx = Math.max(26, Math.round(visualSpan * pxPerSec));
            if (tlDragState.blockEl) {
              tlDragState.blockEl.style.left = `${leftPx}px`;
              tlDragState.blockEl.style.width = `${widthPx}px`;
            }
            tooltipText = `${tlDragState.nextStart.toFixed(1)}s ~ ${(tlDragState.nextStart + visualSpan).toFixed(1)}s (${visualSpan.toFixed(1)}s)`;
          }

          if (Array.isArray(tlDragState.multiPeers) && tlDragState.multiPeers.length > 0) {
            tlDragState.multiPeers.forEach((peer) => {
              if (peer.type === 'subtitle') {
                const dur = Math.max(0.1, peer.origEnd - peer.origStart);
                peer.nextStart = round3(Math.max(0, peer.origStart + dt));
                peer.nextEnd = round3(peer.nextStart + dur);
                if (peer.blockEl) {
                  peer.blockEl.style.left = `${Math.round(peer.nextStart * pxPerSec)}px`;
                }
              } else if (peer.type === 'mask') {
                const deltaLocal = dt * peer.speed;
                const span = Math.max(0.1, peer.origLocalEnd - peer.origLocalStart);
                const maxStart = Math.max(peer.clipTrimStart, peer.clipTrimEnd - span);
                peer.nextLocalStart = round3(clamp(peer.origLocalStart + deltaLocal, peer.clipTrimStart, maxStart));
                peer.nextLocalEnd = round3(Math.min(peer.clipTrimEnd, peer.nextLocalStart + span));
                const tlStart = peer.segStart + (peer.nextLocalStart - peer.clipTrimStart) / peer.speed;
                if (peer.blockEl) {
                  peer.blockEl.style.left = `${Math.round(tlStart * pxPerSec)}px`;
                }
              } else if (peer.type === 'audio') {
                peer.nextStart = round3(Math.max(0, peer.origStart + dt));
                const visualSpan = peer.origLoop ? Math.max(0.3, peer.totalDur - peer.nextStart) : peer.origDuration;
                if (peer.blockEl) {
                  peer.blockEl.style.left = `${Math.round(peer.nextStart * pxPerSec)}px`;
                  peer.blockEl.style.width = `${Math.max(26, Math.round(visualSpan * pxPerSec))}px`;
                }
              }
            });
            tooltipText = `${tlDragState.multiPeers.length + 1}개 함께 이동 (${dt >= 0 ? '+' : ''}${dt.toFixed(1)}s)`;
          }

          if (tooltipText) {
            showTlDragTooltip(tooltipText, e.clientX, tlDragState.blockEl);
          }
          renderPreviewFrame(false);
        });

        const finishTlBlockDrag = (e) => {
          if (marqueeState) {
            const finishedMarquee = marqueeState;
            marqueeState = null;
            if (marqueeEl) marqueeEl.hidden = true;
            clearMarqueeHits();
            if (finishedMarquee.captured) {
              try {
                if (!tracksCanvas.hasPointerCapture || tracksCanvas.hasPointerCapture(e.pointerId)) {
                  tracksCanvas.releasePointerCapture(e.pointerId);
                }
              } catch (_) {}
            }
            if (finishedMarquee.active) {
              suppressNextTrackClick = true;
              setTimeout(() => { suppressNextTrackClick = false; }, 0);
              const nextList = finishedMarquee.additive
                ? selectedItems.concat(finishedMarquee.hits)
                : finishedMarquee.hits;
              applySelectionState(nextList);
            } else if (!finishedMarquee.additive) {
              clearSelection();
            }
            return;
          }

          if (!tlDragState) return;
          const finished = tlDragState;
          tlDragState = null;
          hideTlDragTooltip();
          if (finished.blockEl) finished.blockEl.classList.remove('dragging');
          if (Array.isArray(finished.multiPeers)) {
            finished.multiPeers.forEach((p) => { if (p.blockEl) p.blockEl.classList.remove('dragging'); });
          }
          if (finished.captured) {
            try {
              if (!tracksCanvas.hasPointerCapture || tracksCanvas.hasPointerCapture(e.pointerId)) {
                tracksCanvas.releasePointerCapture(e.pointerId);
              }
            } catch (_) {}
          }

          if (!finished.moved) {
            // 단순 클릭(3px 미만 이동)은 Ctrl/Shift 다중 선택 규칙을 반영하고 중복 click 처리 방지
            if (finished.type === 'clip' || finished.type === 'subtitle' || finished.type === 'mask' || finished.type === 'audio') {
              suppressNextTrackClick = true;
              setTimeout(() => { suppressNextTrackClick = false; }, 0);
              if (finished.ctrlKey) {
                toggleSelectItem(finished.type, finished.id);
              } else if (finished.shiftKey) {
                selectRangeItems(finished.type, finished.id, getOrderedIdsForType(store.getState(), finished.type));
              } else {
                selectItem(finished.type, finished.id);
              }
            }
            return;
          }
          suppressNextTrackClick = true;
          setTimeout(() => { suppressNextTrackClick = false; }, 0);

          if (
            (finished.type === 'clip' || finished.type === 'subtitle' || finished.type === 'mask' || finished.type === 'audio') &&
            !(Array.isArray(finished.multiPeers) && finished.multiPeers.length > 0)
          ) {
            applySelectionState([{ type: finished.type, id: finished.id }], true);
          }

          let changed = false;
          if (finished.type === 'clip') {
            changed =
              finished.clipKind === 'video'
                ? finished.nextTrimStart !== finished.origTrimStart || finished.nextTrimEnd !== finished.origTrimEnd
                : finished.nextDuration !== finished.origDuration;
          } else if (finished.type === 'intro' || finished.type === 'outro') {
            changed = finished.nextDuration !== finished.origDuration;
          } else if (finished.type === 'subtitle') {
            changed = finished.nextStart !== finished.origStart || finished.nextEnd !== finished.origEnd;
          } else if (finished.type === 'mask') {
            changed = finished.nextLocalStart !== finished.origLocalStart || finished.nextLocalEnd !== finished.origLocalEnd;
          } else if (finished.type === 'audio') {
            changed =
              finished.nextStart !== finished.origStart ||
              finished.nextDuration !== finished.origDuration ||
              finished.nextLoop !== finished.origLoop;
          }
          if (!changed && Array.isArray(finished.multiPeers)) {
            changed = finished.multiPeers.some((p) =>
              p.type === 'subtitle'
                ? p.nextStart !== p.origStart
                : p.type === 'mask'
                  ? p.nextLocalStart !== p.origLocalStart
                  : p.nextStart !== p.origStart
            );
          }

          if (!changed) {
            renderInspector();
            renderTimeline();
            renderLeftLists();
            return;
          }

          store.dispatch((draft) => {
            if (finished.type === 'clip') {
              const target = (draft.clips || []).find((c) => c.id === finished.id);
              if (!target) return;
              if (finished.clipKind === 'video') {
                target.trimStart = finished.nextTrimStart;
                target.trimEnd = finished.nextTrimEnd;
                target.duration = round3(finished.nextTrimEnd - finished.nextTrimStart);
              } else {
                target.trimStart = 0;
                target.trimEnd = finished.nextDuration;
                target.duration = finished.nextDuration;
              }
            } else if (finished.type === 'intro') {
              if (draft.brand && draft.brand.intro) draft.brand.intro.duration = finished.nextDuration;
            } else if (finished.type === 'outro') {
              if (draft.brand && draft.brand.outro) draft.brand.outro.duration = finished.nextDuration;
            } else if (finished.type === 'subtitle') {
              const target = (draft.subtitles || []).find((s) => s.id === finished.id);
              if (target) {
                target.start = finished.nextStart;
                target.end = finished.nextEnd;
              }
            } else if (finished.type === 'mask') {
              const target = (draft.masks || []).find((m) => m.id === finished.id);
              if (target) {
                target.localStart = finished.nextLocalStart;
                target.localEnd = finished.nextLocalEnd;
              }
            } else if (finished.type === 'audio') {
              const target = (draft.audioTracks || []).find((t) => t.id === finished.id);
              if (target) {
                target.start = finished.nextStart;
                target.duration = finished.nextDuration;
                target.loop = finished.nextLoop;
              }
            }
            if (Array.isArray(finished.multiPeers) && finished.multiPeers.length > 0) {
              finished.multiPeers.forEach((peer) => {
                if (peer.type === 'subtitle') {
                  const s = (draft.subtitles || []).find((x) => x.id === peer.id);
                  if (s) {
                    s.start = peer.nextStart;
                    s.end = peer.nextEnd;
                  }
                } else if (peer.type === 'mask') {
                  const m = (draft.masks || []).find((x) => x.id === peer.id);
                  if (m) {
                    m.localStart = peer.nextLocalStart;
                    m.localEnd = peer.nextLocalEnd;
                  }
                } else if (peer.type === 'audio') {
                  const t = (draft.audioTracks || []).find((x) => x.id === peer.id);
                  if (t) {
                    t.start = peer.nextStart;
                  }
                }
              });
            }
          });
        };

        tracksCanvas.addEventListener('pointerup', finishTlBlockDrag);
        tracksCanvas.addEventListener('pointercancel', finishTlBlockDrag);

        tracksCanvas.addEventListener('click', (e) => {
          if (suppressNextTrackClick) return;
          const block = e.target.closest('.ve-tl-block');
          if (!block) return;
          if (block.dataset.tlJump !== undefined) {
            stopPlayback();
            setCurrentTime(Number(block.dataset.tlJump) || 0);
            return;
          }
          if (block.dataset.tlType && block.dataset.tlId) {
            const type = block.dataset.tlType;
            const id = block.dataset.tlId;
            if (e.ctrlKey || e.metaKey) {
              toggleSelectItem(type, id);
            } else if (e.shiftKey) {
              selectRangeItems(type, id, getOrderedIdsForType(store.getState(), type));
            } else {
              selectItem(type, id);
            }
          }
        });
      }

      // 썸네일 모달 이벤트 (닫을 때 공유 <video>를 메인 프리뷰 시점으로 복원)
      const closeThumb = () => {
        const modal = $('ve-thumb-modal');
        if (!modal || modal.hidden) return;
        modal.hidden = true;
        renderPreviewFrame(true);
      };
      if ($('ve-thumb-close')) $('ve-thumb-close').addEventListener('click', closeThumb);
      if ($('ve-thumb-time')) $('ve-thumb-time').addEventListener('input', (e) => seekAndRenderThumb(e.target.value));
      ['ve-thumb-show-title', 've-thumb-show-badge', 've-thumb-show-logo', 've-thumb-title', 've-thumb-badge', 've-thumb-badge-color', 've-thumb-position', 've-thumb-fit'].forEach((id) => {
        const el = $(id);
        if (!el) return;
        el.addEventListener('input', renderThumbPreview);
        el.addEventListener('change', renderThumbPreview);
      });

      if ($('ve-thumb-download')) {
        $('ve-thumb-download').addEventListener('click', async () => {
          try {
            const res = await Export.exportThumbnailWebp(thumbSourceCanvas, getThumbOptions());
            const safeName = (store.getState().name || 'newkids-promo').replace(/[\\/:*?"<>|\s]+/g, '_');
            triggerDownloadBlob(res.blob, `${safeName}_thumb.webp`);
            showToast('1280×720 WebP 썸네일을 다운로드했습니다.', 'ok');
          } catch (err) {
            showToast(`썸네일 저장 오류: ${err && err.message ? err.message : String(err)}`, 'error');
          }
        });
      }

      if ($('ve-thumb-publish-post')) {
        $('ve-thumb-publish-post').addEventListener('click', async () => {
          const linked = store.getState().linkedPost;
          if (!linked || !linked.id) return;
          const btn = $('ve-thumb-publish-post');
          btn.disabled = true;
          try {
            const res = await Export.exportThumbnailWebp(thumbSourceCanvas, getThumbOptions());
            const pub = await Storage.publishThumbnailToPost(ctx.sb, linked.id, res.blob);
            store.dispatch((draft) => {
              if (draft.linkedPost) draft.linkedPost.thumbnailUrl = pub.publicUrl;
            });
            showToast('연결된 게시글의 대표 썸네일이 바로 반영되었습니다!', 'ok');
          } catch (err) {
            if (Storage.isAuthExpiredError(err)) {
              showToast('로그인 세션이 만료되었습니다. 재로그인 후 다시 눌러 주세요.', 'warn');
              if (typeof ctx.onSessionExpired === 'function') ctx.onSessionExpired();
            } else {
              showToast(`대표 썸네일 반영 실패: ${err && err.message ? err.message : String(err)}`, 'error');
            }
          } finally {
            btn.disabled = false;
          }
        });
      }

      if ($('ve-thumb-save-youtube')) {
        $('ve-thumb-save-youtube').addEventListener('click', async () => {
          const linked = store.getState().linkedPost;
          const ytUrl = ($('ve-thumb-youtube-url') && $('ve-thumb-youtube-url').value || '').trim();
          if (!linked || !linked.id) return;
          if (!State.extractYoutubeId(ytUrl)) {
            showToast('올바른 유튜브 영상 주소(youtube.com 또는 youtu.be)를 입력해 주세요.', 'warn');
            return;
          }
          const btn = $('ve-thumb-save-youtube');
          btn.disabled = true;
          try {
            const saved = await Storage.saveYoutubeUrlToPost(ctx.sb, linked.id, ytUrl);
            store.dispatch((draft) => {
              if (draft.linkedPost) draft.linkedPost.videoUrl = saved.videoUrl;
            });
            showToast('연결된 게시글에 유튜브 영상 주소를 저장했습니다!', 'ok');
          } catch (err) {
            if (Storage.isAuthExpiredError(err)) {
              showToast('로그인 세션이 만료되었습니다. 재로그인 후 다시 눌러 주세요.', 'warn');
              if (typeof ctx.onSessionExpired === 'function') ctx.onSessionExpired();
            } else {
              showToast(`유튜브 주소 저장 실패: ${err && err.message ? err.message : String(err)}`, 'error');
            }
          } finally {
            btn.disabled = false;
          }
        });
      }

      // 내보내기 모달 이벤트
      const closeExport = () => {
        if (isExporting) return;
        if ($('ve-export-modal')) $('ve-export-modal').hidden = true;
      };
      if ($('ve-export-close')) $('ve-export-close').addEventListener('click', closeExport);
      if ($('ve-export-cancel')) {
        $('ve-export-cancel').addEventListener('click', () => {
          if (isExporting && exportAbortCtrl) {
            exportAbortCtrl.abort();
          } else {
            closeExport();
          }
        });
      }
      if ($('ve-export-quality')) $('ve-export-quality').addEventListener('change', updateExportSummary);
      if ($('ve-export-video-only')) $('ve-export-video-only').addEventListener('change', updateExportSummary);
      if ($('ve-export-audio-only-btn')) $('ve-export-audio-only-btn').addEventListener('click', exportTimelineAudioOnlyWav);
      if ($('ve-export-start')) $('ve-export-start').addEventListener('click', runExport);
      if ($('ve-export-redownload')) {
        $('ve-export-redownload').addEventListener('click', () => {
          if (lastExportResult) triggerDownloadBlob(lastExportResult.blob, lastExportResult.filename);
        });
      }

      // 프로젝트 관리 모달 이벤트
      const closeProjects = () => { if ($('ve-projects-modal')) $('ve-projects-modal').hidden = true; };
      if ($('ve-projects-close')) $('ve-projects-close').addEventListener('click', closeProjects);
      if ($('ve-projects-new')) {
        $('ve-projects-new').addEventListener('click', () => {
          startNewProject();
          closeProjects();
        });
      }
      const projList = $('ve-projects-list');
      if (projList) {
        projList.addEventListener('click', async (e) => {
          const loadBtn = e.target.closest('[data-load-draft]');
          if (loadBtn) {
            const ok = await restoreProject(loadBtn.dataset.loadDraft);
            if (ok) closeProjects();
            return;
          }
          const delBtn = e.target.closest('[data-del-draft]');
          if (delBtn) {
            if (!window.confirm('이 임시저장 프로젝트를 삭제할까요?')) return;
            try {
              await Storage.deleteProjectDraft(delBtn.dataset.delDraft);
              await renderProjectsList();
              showToast('저장된 프로젝트를 삭제했습니다.', 'info');
            } catch (err) {
              showToast(`프로젝트 삭제 실패: ${err && err.message ? err.message : String(err)}`, 'error');
            }
          }
        });
      }

      // 복구 배너 버튼
      if ($('ve-restore-new-btn')) $('ve-restore-new-btn').addEventListener('click', startNewProject);
      if ($('ve-restore-dismiss')) {
        $('ve-restore-dismiss').addEventListener('click', () => {
          if ($('ve-restore-banner')) $('ve-restore-banner').hidden = true;
        });
      }

      // 단축키 안내 모달 & 대본 일괄 입력 모달 이벤트
      if ($('ve-shortcuts-close')) $('ve-shortcuts-close').addEventListener('click', closeShortcutsModal);
      const shortcutsBackdrop = $('ve-shortcuts-modal');
      if (shortcutsBackdrop) {
        shortcutsBackdrop.addEventListener('click', (e) => {
          if (e.target === shortcutsBackdrop) closeShortcutsModal();
        });
      }

      if ($('ve-script-close')) $('ve-script-close').addEventListener('click', closeScriptModal);
      if ($('ve-script-cancel')) $('ve-script-cancel').addEventListener('click', closeScriptModal);
      if ($('ve-script-apply')) $('ve-script-apply').addEventListener('click', applyScriptBatch);
      ['ve-script-text', 've-script-dur', 've-script-gap'].forEach((id) => {
        const el = $(id);
        if (el) el.addEventListener('input', updateScriptLineCount);
      });
      const scriptBackdrop = $('ve-script-modal');
      if (scriptBackdrop) {
        scriptBackdrop.addEventListener('click', (e) => {
          if (e.target === scriptBackdrop) closeScriptModal();
        });
      }

      // 모달 바깥 클릭 닫기
      const thumbBackdrop = $('ve-thumb-modal');
      if (thumbBackdrop) {
        thumbBackdrop.addEventListener('click', (e) => {
          if (e.target === thumbBackdrop) closeThumb();
        });
      }
      const projBackdrop = $('ve-projects-modal');
      if (projBackdrop) {
        projBackdrop.addEventListener('click', (e) => {
          if (e.target === projBackdrop) projBackdrop.hidden = true;
        });
      }

      // 프로 키보드 단축키 컨트롤러 (NKVideoShortcuts 연동 · 한글 IME 안전)
      document.addEventListener('keydown', (e) => {
        const ws = $('ve-workspace');
        if (!ws || ws.hidden) return;

        const helpModalOpen = Boolean($('ve-shortcuts-modal') && !$('ve-shortcuts-modal').hidden);
        const otherModalOpen = ['ve-thumb-modal', 've-export-modal', 've-projects-modal', 've-relogin-modal', 've-script-modal'].some(
          (id) => $(id) && !$(id).hidden
        );
        const anyModalOpen = otherModalOpen || helpModalOpen;
        const isTyping = Shortcuts && typeof Shortcuts.isEditableElement === 'function'
          ? Shortcuts.isEditableElement(document.activeElement)
          : Boolean(
              document.activeElement &&
              (document.activeElement.tagName === 'INPUT' ||
                document.activeElement.tagName === 'TEXTAREA' ||
                document.activeElement.tagName === 'SELECT' ||
                document.activeElement.isContentEditable)
            );

        if (!Shortcuts || typeof Shortcuts.matchShortcut !== 'function') return;
        const matched = Shortcuts.matchShortcut(e, { isTyping, anyModalOpen, helpModalOpen });
        if (!matched) return;
        if (matched.preventDefault) e.preventDefault();

        const state = store.getState();
        const fps = safeNum(state.settings && state.settings.fps, 30, 1, 120);

        switch (matched.action) {
          case 'escape': {
            let closedOverlay = false;
            if (helpModalOpen) { closeShortcutsModal(); closedOverlay = true; }
            if ($('ve-script-modal') && !$('ve-script-modal').hidden) { closeScriptModal(); closedOverlay = true; }
            if ($('ve-thumb-modal') && !$('ve-thumb-modal').hidden) { closeThumb(); closedOverlay = true; }
            if ($('ve-projects-modal') && !$('ve-projects-modal').hidden) { $('ve-projects-modal').hidden = true; closedOverlay = true; }
            if ($('ve-export-modal') && !$('ve-export-modal').hidden && !isExporting) { $('ve-export-modal').hidden = true; closedOverlay = true; }
            if ($('ve-post-picker-panel') && !$('ve-post-picker-panel').hidden) {
              $('ve-post-picker-panel').hidden = true;
              if ($('ve-post-picker-btn')) $('ve-post-picker-btn').setAttribute('aria-expanded', 'false');
              closedOverlay = true;
            }
            if (detectedFaces) { clearDetectedFaces(); closedOverlay = true; }
            if (!closedOverlay && selectedItems.length > 0) {
              clearSelection();
            }
            break;
          }

          case 'selectAll':
            selectAllItems();
            break;

          case 'toggleHelp':
            if (helpModalOpen) closeShortcutsModal();
            else openShortcutsModal();
            break;

          case 'saveNow':
            if (typeof ctx.triggerAutosave === 'function') {
              Promise.resolve(ctx.triggerAutosave()).then(() => {
                showToast('프로젝트를 지금 임시저장했습니다.', 'ok');
              });
            }
            break;

          case 'togglePlay':
            if (isPlaying) stopPlayback();
            else startPlayback();
            break;

          case 'shuttleForward':
            handleShuttleAction('forward');
            break;

          case 'shuttleReverse':
            handleShuttleAction('reverse');
            break;

          case 'shuttlePause':
            handleShuttleAction('pause');
            break;

          case 'stepFramePrev':
            stopPlayback();
            setCurrentTime(currentTime - 1 / fps);
            break;

          case 'stepFrameNext':
            stopPlayback();
            setCurrentTime(currentTime + 1 / fps);
            break;

          case 'stepSecPrev':
            stopPlayback();
            setCurrentTime(currentTime - 1.0);
            break;

          case 'stepSecNext':
            stopPlayback();
            setCurrentTime(currentTime + 1.0);
            break;

          case 'jumpStart':
            stopPlayback();
            setCurrentTime(0);
            break;

          case 'jumpEnd': {
            stopPlayback();
            const tl = State.computeTimeline(state);
            setCurrentTime(tl.totalDuration);
            break;
          }

          case 'jumpPrevCut':
            stopPlayback();
            setCurrentTime(Shortcuts.findCutJumpTime(state, currentTime, 'prev'));
            break;

          case 'jumpNextCut':
            stopPlayback();
            setCurrentTime(Shortcuts.findCutJumpTime(state, currentTime, 'next'));
            break;

          case 'smartSplit':
            splitActiveClipAtCurrentTime();
            break;

          case 'mergeSelection':
            mergeSelectedItem();
            break;

          case 'trimIn':
          case 'trimOut': {
            const edge = matched.action === 'trimIn' ? 'in' : 'out';
            const res = Shortcuts.applyTrimInOut(state, selection, currentTime, edge);
            if (res.changed) {
              store.dispatch(() => res.project);
              showToast(res.message, 'ok');
            } else {
              showToast(res.message, 'warn');
            }
            break;
          }

          case 'copySelection': {
            if (selectedItems.length > 1) {
              const payloads = selectedItems
                .map((it) => Shortcuts.createClipboardPayload(state, it))
                .filter(Boolean);
              if (payloads.length > 0) {
                clipboardItem = { multi: true, items: payloads };
                showToast(`선택한 항목 ${payloads.length}개를 복사했습니다.`, 'ok');
              } else {
                showToast('복사할 자막, 초상권 영역 또는 오디오 트랙을 먼저 선택해 주세요.', 'warn');
              }
              break;
            }
            const payload = Shortcuts.createClipboardPayload(state, selection);
            if (payload) {
              clipboardItem = payload;
              showToast('선택한 항목을 복사했습니다.', 'ok');
            } else {
              showToast('복사할 자막, 초상권 영역 또는 오디오 트랙을 먼저 선택해 주세요.', 'warn');
            }
            break;
          }

          case 'pasteSelection': {
            if (!clipboardItem) {
              showToast('붙여넣을 복사 항목이 없습니다.', 'warn');
              break;
            }
            if (clipboardItem.multi && Array.isArray(clipboardItem.items)) {
              const itemsToPaste = clipboardItem.items;
              // 상대 시간 간격을 유지하기 위해 가장 이른 시작 시각 기준 오프셋 계산
              const starts = itemsToPaste.map((p) => {
                if (p.type === 'subtitle' || p.type === 'audio') return Number(p.data && p.data.start) || 0;
                return currentTime;
              });
              const minStart = starts.length > 0 ? Math.min(...starts) : 0;
              let working = state;
              const pasted = [];
              itemsToPaste.forEach((p, idx) => {
                const offset = p.type === 'subtitle' || p.type === 'audio' ? Math.max(0, starts[idx] - minStart) : 0;
                const res = Shortcuts.cloneItemForPaste(p, currentTime + offset, working, makeId);
                if (res.type && res.id) {
                  working = res.project;
                  pasted.push({ type: res.type, id: res.id });
                }
              });
              if (pasted.length > 0) {
                store.dispatch(() => working);
                applySelectionState(pasted);
                showToast(`복사한 항목 ${pasted.length}개를 현재 시점에 붙여넣었습니다.`, 'ok');
              } else {
                showToast('현재 시점에 붙여넣을 수 있는 항목이 없습니다.', 'warn');
              }
              break;
            }
            const res = Shortcuts.cloneItemForPaste(clipboardItem, currentTime, state, makeId);
            if (res.type && res.id) {
              store.dispatch(() => res.project);
              selectItem(res.type, res.id);
              showToast(res.message || '현재 시점에 붙여넣었습니다.', 'ok');
            } else {
              showToast(res.error || '붙여넣기에 실패했습니다.', 'warn');
            }
            break;
          }

          case 'duplicateSelection':
            duplicateSelectedItem();
            break;

          case 'deleteSelection':
            if (selectedItems.length > 0) {
              deleteSelectedItem();
            }
            break;

          case 'toggleMute': {
            const res =
              selectedItems.length > 1 && typeof Shortcuts.toggleMultiMute === 'function'
                ? Shortcuts.toggleMultiMute(state, selectedItems)
                : Shortcuts.toggleSelectionMute(state, selection);
            if (res.changed) {
              store.dispatch(() => res.project);
              showToast(res.message, 'ok');
            } else {
              showToast(res.message, 'warn');
            }
            break;
          }

          case 'moveClipPrev':
          case 'moveClipNext': {
            if (selection.type !== 'clip' || !selection.id) {
              showToast('순서를 이동할 클립을 먼저 선택해 주세요.', 'warn');
              break;
            }
            const dir = matched.action === 'moveClipPrev' ? 'prev' : 'next';
            const res = Shortcuts.moveClipOrder(state, selection.id, dir);
            if (res.changed) {
              store.dispatch(() => res.project);
              showToast(res.message, 'ok');
            } else {
              showToast(res.message, 'info');
            }
            break;
          }

          case 'undo':
            store.undo();
            break;

          case 'redo':
            store.redo();
            break;

          case 'addSubtitle':
            addSubtitleAtCurrentTime();
            break;

          case 'addMask':
            addMaskToActiveClip('mosaic');
            break;

          case 'addMaskKeyframe':
            if (selection.type === 'mask' && selection.id) {
              recordMaskKeyframeAtCurrentTime(selection.id);
            } else {
              showToast('키프레임을 추가할 초상권 영역을 먼저 선택해 주세요.', 'warn');
            }
            break;

          case 'switchTab':
            if (matched.payload && matched.payload.tab) {
              switchLeftTab(matched.payload.tab);
            }
            break;

          case 'zoomIn':
            stepZoom(1);
            break;

          case 'zoomOut':
            stepZoom(-1);
            break;

          case 'zoomFit': {
            const tl = State.computeTimeline(state);
            const vpW = tracksScroll ? tracksScroll.clientWidth : 800;
            setZoom(Shortcuts.computeFitZoomPxPerSec(tl.totalDuration, vpW));
            break;
          }

          case 'openThumbnail':
            openThumbnailModal(currentTime);
            break;

          case 'openExport':
            openExportModal();
            break;

          default:
            break;
        }
      });

      bindCanvasPointerEvents();
    }

    // -------------------------------------------------------------------------
    // 전체 새로고침
    // -------------------------------------------------------------------------
    function refresh() {
      const state = store.getState();
      validateSelection(state);
      renderHeaderControls(state);
      renderBrandControls(state);
      renderLeftLists();
      renderInspector();
      renderTimeline();
      renderPreviewFrame(!isPlaying);
    }

    renderAudioPresets();
    bindAllEvents();
    store.subscribe(() => {
      refresh();
    });
    refresh();

    return {
      refresh,
      openThumbnailModal,
      openExportModal,
      openProjectsModal,
      openShortcutsModal,
      openScriptModal,
      getSelection: () => ({ type: selection.type, id: selection.id }),
      getSelectedItems: () => selectedItems.map((it) => ({ type: it.type, id: it.id })),
      showToast,
      setLinkedPost,
      restoreProject,
      getCurrentTime: () => currentTime,
      setCurrentTime,
      stopPlayback,
    };
  }

  root.NKVideoUI = { mount };
})(typeof globalThis !== 'undefined' ? globalThis : this);

/**
 * 뉴키즈 홍보 동영상 편집기 — 스튜디오 UI · 프리뷰 인터랙션 · 타임라인 · 모달 컨트롤러
 * 순수 Vanilla JS (window.NKVideoUI)
 */
(function (root) {
  'use strict';

  const STICKER_CHOICES = ['😊', '⭐', '🌈', '🐣', '🌻', '❤️'];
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

  function mount(rootEl, ctx) {
    const State = root.NKVideoState;
    const Render = root.NKVideoRender;
    const Audio = root.NKVideoAudio;
    const Export = root.NKVideoExport;
    const Storage = root.NKVideoStorage;

    const store = ctx.store;
    const mediaPool = ctx.mediaPool;
    const audioController = ctx.audioController;

    const $ = (id) => (rootEl && rootEl.querySelector ? rootEl.querySelector(`#${id}`) : null) || document.getElementById(id);

    // UI 내부 상태
    let currentTime = 0;
    let isPlaying = false;
    let rafId = 0;
    let lastFrameTs = 0;
    let pxPerSec = 60;
    let selection = { type: null, id: null }; // 'clip' | 'subtitle' | 'mask' | 'audio'
    let lastRenderMeta = { activeSegment: null, activeClip: null, drawRect: null, maskHandles: [], subtitleHandles: [] };
    let lastSegmentId = null;
    let prevSnapshotSegmentId = null;
    const prevFrameCanvas = document.createElement('canvas');
    const prevFrameCtx = prevFrameCanvas.getContext('2d');

    // 캔버스 드래그/리사이즈 상태 (포인터 이동 중에는 Undo 히스토리를 채우지 않고 pointerup 시 1회 커밋)
    let dragState = null;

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

    function applyVideoClipPlaybackProps(videoEl, clip) {
      if (!videoEl || !clip) return;
      const speed = Number.isFinite(clip.speed) ? clip.speed : 1.0;
      const muted = Boolean(clip.muted);
      const vol = clamp(clip.volume === undefined ? 1 : Number(clip.volume), 0, 1);

      if (Math.abs((videoEl.playbackRate || 1) - speed) > 0.001) {
        try { videoEl.playbackRate = speed; } catch (_) {}
      }
      videoEl.muted = muted;
      videoEl.volume = vol;

      // 배속 상태에서 수동 음소거 해제 시 출력(AudioBufferSourceNode.playbackRate)과 피치 동작 일치
      const preserve = speed === 1.0;
      if ('preservesPitch' in videoEl) videoEl.preservesPitch = preserve;
      if ('mozPreservesPitch' in videoEl) videoEl.mozPreservesPitch = preserve;
      if ('webkitPreservesPitch' in videoEl) videoEl.webkitPreservesPitch = preserve;
    }

    function buildRenderProjectWithDrag(state) {
      if (!dragState || !dragState.previewPatch) return state;
      const copy = JSON.parse(JSON.stringify(state));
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

      if (activeSeg && activeSeg.kind === 'clip') {
        const clip = (state.clips || []).find((c) => c.id === activeSeg.clipId);
        if (clip && clip.kind === 'video') {
          const videoEl = mediaPool.getMediaElement(clip.assetId);
          pauseAllVideos(clip.assetId);
          if (videoEl) {
            applyVideoClipPlaybackProps(videoEl, clip);
            const trimStart = Number.isFinite(clip.trimStart) ? clip.trimStart : 0;
            const trimEnd = Number.isFinite(clip.trimEnd) ? clip.trimEnd : trimStart + (clip.duration || activeSeg.duration);
            const localTime = clamp(trimStart + (currentTime - activeSeg.start) * (activeSeg.speed || 1), 0, trimEnd);
            if (isPlaying) {
              if (Math.abs((videoEl.currentTime || 0) - localTime) > 0.3) {
                try { videoEl.currentTime = localTime; } catch (_) {}
              }
              if (videoEl.paused) {
                videoEl.play().catch(() => {});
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

      lastRenderMeta = Render.renderFrame(ctx2d, state, currentTime, createRenderSources(), {
        showOverlayHandles: true,
        selectedMaskId: selection.type === 'mask' ? selection.id : null,
        selectedSubtitleId: selection.type === 'subtitle' ? selection.id : null,
      });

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
    // 재생 루프
    // -------------------------------------------------------------------------
    function stopPlayback() {
      isPlaying = false;
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      pauseAllVideos(null);
      if (audioController) audioController.stop();
      const btn = $('ve-btn-play');
      if (btn) btn.textContent = '▶ 재생';
    }

    function startPlayback() {
      const state = store.getState();
      const tl = State.computeTimeline(state);
      if (tl.totalDuration <= 0) {
        showToast('재생할 클립이나 인트로/아웃트로가 없습니다.', 'warn');
        return;
      }
      if (currentTime >= tl.totalDuration - 0.05) {
        currentTime = 0;
      }
      stopPresetPreview();
      isPlaying = true;
      lastFrameTs = performance.now();
      const btn = $('ve-btn-play');
      if (btn) btn.textContent = '⏸ 일시정지';

      if (audioController) {
        audioController.start(state, currentTime, createAudioSources()).catch(() => {});
      }

      const tick = (now) => {
        if (!isPlaying) return;
        const dt = Math.min(0.1, Math.max(0, (now - lastFrameTs) / 1000));
        lastFrameTs = now;
        const curState = store.getState();
        const curTl = State.computeTimeline(curState);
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
        rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);
    }

    function setCurrentTime(t) {
      const tl = State.computeTimeline(store.getState());
      currentTime = clamp(Number(t) || 0, 0, tl.totalDuration);
      if (isPlaying) {
        const state = store.getState();
        if (audioController) {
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
    // 선택 & 삭제 헬퍼
    // -------------------------------------------------------------------------
    function selectItem(type, id) {
      selection = type && id ? { type, id } : { type: null, id: null };
      renderInspector();
      renderTimeline();
      renderLeftLists();
      renderPreviewFrame(false);
    }

    function validateSelection(state) {
      if (!selection.type || !selection.id) return;
      let exists = false;
      if (selection.type === 'clip') exists = (state.clips || []).some((c) => c.id === selection.id);
      else if (selection.type === 'subtitle') exists = (state.subtitles || []).some((s) => s.id === selection.id);
      else if (selection.type === 'mask') exists = (state.masks || []).some((m) => m.id === selection.id);
      else if (selection.type === 'audio') exists = (state.audioTracks || []).some((t) => t.id === selection.id);
      if (!exists) {
        selection = { type: null, id: null };
      }
    }

    function deleteSelectedItem() {
      if (!selection.type || !selection.id) {
        showToast('삭제할 항목을 먼저 타임라인이나 목록에서 선택해 주세요.', 'warn');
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
      selection = { type: null, id: null };
      showToast('선택한 항목을 삭제했습니다.', 'ok');
    }

    function splitActiveClipAtCurrentTime() {
      const state = store.getState();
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
          const sel = selection.type === 'subtitle' && selection.id === s.id;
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
        .map((m) => {
          const sel = selection.type === 'mask' && selection.id === m.id;
          const clipIdx = (state.clips || []).findIndex((c) => c.id === m.clipId);
          const clipLabel = clipIdx >= 0 ? `클립 #${clipIdx + 1}` : '클립';
          const kfCount = Array.isArray(m.keyframes) ? m.keyframes.length : 0;
          return `
            <div class="ve-list-card ${sel ? 'selected' : ''}" data-select-type="mask" data-select-id="${escapeHtml(m.id)}">
              <div class="ve-list-card-main">
                <span class="ve-list-card-title">🛡️ ${escapeHtml(modeNames[m.mode] || '모자이크')} ${m.mode === 'sticker' ? escapeHtml(m.sticker || '😊') : ''}</span>
                <span class="ve-list-card-meta">${escapeHtml(clipLabel)} · ${round3(m.localStart).toFixed(1)}~${round3(m.localEnd).toFixed(1)}s · 키프레임 ${kfCount}</span>
              </div>
            </div>
          `;
        })
        .join('');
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
          const sel = selection.type === 'audio' && selection.id === t.id;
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
                    <option value="none" ${(tr.type || 'none') === 'none' ? 'selected' : ''}>없음</option>
                    <option value="fade" ${tr.type === 'fade' ? 'selected' : ''}>페이드</option>
                    <option value="slide-left" ${tr.type === 'slide-left' ? 'selected' : ''}>슬라이드</option>
                    <option value="zoom-in" ${tr.type === 'zoom-in' ? 'selected' : ''}>줌 인</option>
                  </select>
                </label>
                <label class="ve-field">
                  <span>전환 길이 (초)</span>
                  <input type="number" id="ve-insp-tr-dur" min="0.1" max="2.0" step="0.1" value="${trDur}">
                </label>
              </div>
            </div>

            <div class="ve-insp-section">
              <h4>색감 보정</h4>
              <label class="ve-field"><span>밝기 (${brightness}%)</span><input type="range" id="ve-insp-bright" min="50" max="150" step="5" value="${brightness}"></label>
              <label class="ve-field"><span>대비 (${contrast}%)</span><input type="range" id="ve-insp-contrast" min="50" max="150" step="5" value="${contrast}"></label>
              <label class="ve-field"><span>선명도 (${sharpness})</span><input type="range" id="ve-insp-sharp" min="0" max="100" step="5" value="${sharpness}"></label>
            </div>

            <div class="ve-insp-section">
              <h4>순서 · 삭제</h4>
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
          const bgTransparent = sub.bgColor === 'transparent';
          const bgHex = /^#[0-9a-f]{6}$/i.test(sub.bgColor || '') ? sub.bgColor : '#172451';
          const strokeHex = /^#[0-9a-f]{6}$/i.test(sub.strokeColor || '') ? sub.strokeColor : '#172451';
          const textHex = /^#[0-9a-f]{6}$/i.test(sub.color || '') ? sub.color : '#ffffff';
          const subFontSize = Math.round(safeNum(sub.fontSize, 52, 24, 96));
          const subStart = round3(safeNum(sub.start, 0, 0));
          const subEnd = round3(safeNum(sub.end, subStart + 1, 0.1));

          bodyEl.innerHTML = `
            <div class="ve-insp-section">
              <h4>내용 · 폰트</h4>
              <label class="ve-field">
                <span>자막 문구 (줄바꿈 가능)</span>
                <textarea id="ve-insp-sub-text" rows="3" maxlength="200">${escapeHtml(sub.text || '')}</textarea>
              </label>
              <label class="ve-field">
                <span>한글 폰트</span>
                <select id="ve-insp-sub-font">
                  ${FONT_CHOICES.map((f) => `<option value="${escapeHtml(f.value)}" ${sub.fontFamily === f.value ? 'selected' : ''}>${escapeHtml(f.label)}</option>`).join('')}
                </select>
              </label>
              <label class="ve-field">
                <span>글자 크기 (${subFontSize}px)</span>
                <input type="range" id="ve-insp-sub-size" min="24" max="96" step="2" value="${subFontSize}">
              </label>
            </div>

            <div class="ve-insp-section">
              <h4>색상 · 애니메이션</h4>
              <div class="ve-pair">
                <label class="ve-field"><span>글자색</span><input type="color" id="ve-insp-sub-color" value="${textHex}"></label>
                <label class="ve-field"><span>외곽선색</span><input type="color" id="ve-insp-sub-stroke" value="${strokeHex}"></label>
              </div>
              <div class="ve-pair">
                <label class="ve-field"><span>배경색</span><input type="color" id="ve-insp-sub-bg" value="${bgHex}" ${bgTransparent ? 'disabled' : ''}></label>
                <label class="ve-switch" style="align-self:end;padding-bottom:6px"><input type="checkbox" id="ve-insp-sub-bg-none" ${bgTransparent ? 'checked' : ''}><span>배경 투명</span></label>
              </div>
              <label class="ve-field">
                <span>등장 효과</span>
                <select id="ve-insp-sub-anim">
                  <option value="none" ${(sub.animation || 'none') === 'none' ? 'selected' : ''}>없음</option>
                  <option value="fade" ${sub.animation === 'fade' ? 'selected' : ''}>부드럽게 나타남 (Fade)</option>
                  <option value="fade-up" ${sub.animation === 'fade-up' ? 'selected' : ''}>아래에서 올라옴 (Fade Up)</option>
                  <option value="pop" ${sub.animation === 'pop' ? 'selected' : ''}>통통 튀기 (Pop)</option>
                </select>
              </label>
            </div>

            <div class="ve-insp-section">
              <h4>표시 시간 (초)</h4>
              <div class="ve-pair">
                <label class="ve-field"><span>시작</span><input type="number" id="ve-insp-sub-start" min="0" step="0.1" value="${subStart}"></label>
                <label class="ve-field"><span>끝</span><input type="number" id="ve-insp-sub-end" min="0.1" step="0.1" value="${subEnd}"></label>
              </div>
              <p class="ve-help-note">프리뷰 캔버스에서 자막 박스를 직접 드래그해 위치를 조절할 수 있습니다.</p>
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

            <div class="ve-insp-section">
              <h4>클립 내 노출 구간 (원본 초)</h4>
              <div class="ve-pair">
                <label class="ve-field"><span>로컬 시작</span><input type="number" id="ve-insp-mask-start" min="0" step="0.1" value="${maskLocalStart}"></label>
                <label class="ve-field"><span>로컬 끝</span><input type="number" id="ve-insp-mask-end" min="0.1" step="0.1" value="${maskLocalEnd}"></label>
              </div>
            </div>

            <div class="ve-insp-section">
              <h4>움직임 추적 키프레임 (${kfs.length})</h4>
              <button type="button" id="ve-insp-mask-add-kf" class="ve-btn ve-btn-primary ve-btn-sm ve-btn-full">◆ 현재 시점 키프레임 추가/갱신</button>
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
              <h4>배치 · 반복</h4>
              <label class="ve-field"><span>시작 시각 (초)</span><input type="number" id="ve-insp-aud-start" min="0" step="0.1" value="${audStart}"></label>
              <label class="ve-switch"><input type="checkbox" id="ve-insp-aud-loop" ${track.loop ? 'checked' : ''}><span>영상 끝까지 반복 재생</span></label>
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
            • <strong>Space</strong>: 재생 / 일시정지<br>
            • <strong>S</strong>: 현재 재생 헤드에서 클립 분할<br>
            • <strong>Ctrl+Z / Ctrl+Y</strong>: 실행취소 / 다시실행<br>
            • <strong>Delete</strong>: 선택한 항목 삭제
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
      const prevBtn = $('ve-insp-clip-prev');
      const nextBtn = $('ve-insp-clip-next');
      if (prevBtn) prevBtn.addEventListener('click', () => moveClip(-1));
      if (nextBtn) nextBtn.addEventListener('click', () => moveClip(1));

      const delBtn = $('ve-insp-delete');
      if (delBtn) delBtn.addEventListener('click', deleteSelectedItem);
    }

    function bindSubtitleInspectorEvents(subId) {
      const updateSub = (mutator) => {
        store.dispatch((draft) => {
          const s = (draft.subtitles || []).find((x) => x.id === subId);
          if (s) mutator(s);
        });
      };

      const textEl = $('ve-insp-sub-text');
      if (textEl) textEl.addEventListener('change', () => updateSub((s) => { s.text = textEl.value; }));
      const fontEl = $('ve-insp-sub-font');
      if (fontEl) fontEl.addEventListener('change', () => updateSub((s) => { s.fontFamily = fontEl.value; }));
      const sizeEl = $('ve-insp-sub-size');
      if (sizeEl) sizeEl.addEventListener('change', () => updateSub((s) => { s.fontSize = Number(sizeEl.value) || 52; }));
      const colorEl = $('ve-insp-sub-color');
      if (colorEl) colorEl.addEventListener('change', () => updateSub((s) => { s.color = colorEl.value; }));
      const strokeEl = $('ve-insp-sub-stroke');
      if (strokeEl) strokeEl.addEventListener('change', () => updateSub((s) => { s.strokeColor = strokeEl.value; }));
      const bgEl = $('ve-insp-sub-bg');
      const bgNoneEl = $('ve-insp-sub-bg-none');
      if (bgEl) bgEl.addEventListener('change', () => updateSub((s) => { s.bgColor = bgEl.value; }));
      if (bgNoneEl) {
        bgNoneEl.addEventListener('change', () => {
          updateSub((s) => {
            s.bgColor = bgNoneEl.checked ? 'transparent' : (bgEl ? bgEl.value : '#172451');
          });
        });
      }
      const animEl = $('ve-insp-sub-anim');
      if (animEl) animEl.addEventListener('change', () => updateSub((s) => { s.animation = animEl.value; }));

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

      const addKfBtn = $('ve-insp-mask-add-kf');
      if (addKfBtn) {
        addKfBtn.addEventListener('click', () => {
          const state = store.getState();
          const mask = (state.masks || []).find((m) => m.id === maskId);
          if (!mask) return;
          const tl = State.computeTimeline(state);
          const seg = tl.segments.find((s) => s.kind === 'clip' && s.clipId === mask.clipId);
          const clip = (state.clips || []).find((c) => c.id === mask.clipId);
          if (!seg || !clip) return;
          const trimStart = Number.isFinite(clip.trimStart) ? clip.trimStart : 0;
          const localTime = clamp(trimStart + (currentTime - seg.start) * (seg.speed || 1), mask.localStart, mask.localEnd);
          const evaluated = State.evaluateMaskAt(mask, localTime) || (mask.keyframes && mask.keyframes[0]) || { x: 0.38, y: 0.28, w: 0.24, h: 0.24 };
          updateMask((m) => upsertMaskKeyframe(m, localTime, evaluated));
          showToast(`${round3(localTime).toFixed(2)}초 지점에 키프레임을 기록했습니다.`, 'ok');
        });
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

      // 눈금자
      const ruler = $('ve-timeline-ruler');
      if (ruler) {
        const stepSec = pxPerSec >= 110 ? 1 : pxPerSec >= 55 ? 2 : 5;
        const maxSec = Math.ceil(canvasW / pxPerSec);
        const ticks = [];
        for (let s = 0; s <= maxSec; s += stepSec) {
          ticks.push(`<div class="ve-ruler-tick" style="left:${Math.round(s * pxPerSec)}px">${formatTime(s).slice(0, 5)}</div>`);
        }
        ruler.innerHTML = ticks.join('');
      }

      // 트랙 1: 영상/사진 (+ 인트로/아웃트로)
      const clipsLane = $('ve-track-clips');
      if (clipsLane) {
        clipsLane.innerHTML = tl.segments
          .map((seg) => {
            const segStart = round3(safeNum(seg.start, 0, 0));
            const segDur = round3(safeNum(seg.duration, 0.1, 0.1));
            const left = Math.round(segStart * pxPerSec);
            const width = Math.max(24, Math.round(segDur * pxPerSec));
            if (seg.kind === 'intro') {
              return `<div class="ve-tl-block ve-tl-intro" style="left:${left}px;width:${width}px" data-tl-jump="${segStart}">🎬 인트로 (${segDur.toFixed(1)}s)</div>`;
            }
            if (seg.kind === 'outro') {
              return `<div class="ve-tl-block ve-tl-outro" style="left:${left}px;width:${width}px" data-tl-jump="${segStart}">🏁 아웃트로 (${segDur.toFixed(1)}s)</div>`;
            }
            const clip = (state.clips || []).find((c) => c.id === seg.clipId);
            const sel = selection.type === 'clip' && selection.id === seg.clipId;
            const kindClass = clip && clip.kind === 'image' ? 've-tl-clip-image' : 've-tl-clip-video';
            const speedBadge = seg.speed && seg.speed !== 1 ? ` · ${safeNum(seg.speed, 1, 0.5, 2).toFixed(1)}x` : '';
            const label = (clip && clip.name) || '클립';
            return `<div class="ve-tl-block ${kindClass} ${sel ? 'selected' : ''}" style="left:${left}px;width:${width}px" data-tl-type="clip" data-tl-id="${escapeHtml(seg.clipId)}" data-tl-start="${segStart}">${escapeHtml(label)}${escapeHtml(speedBadge)}</div>`;
          })
          .join('');
      }

      // 트랙 2: 자막
      const subsLane = $('ve-track-subtitles');
      if (subsLane) {
        subsLane.innerHTML = (state.subtitles || [])
          .map((s) => {
            const sStart = round3(safeNum(s.start, 0, 0));
            const sEnd = round3(safeNum(s.end, sStart + 0.2, 0));
            const left = Math.round(sStart * pxPerSec);
            const dur = Math.max(0.2, sEnd - sStart);
            const width = Math.max(24, Math.round(dur * pxPerSec));
            const sel = selection.type === 'subtitle' && selection.id === s.id;
            return `<div class="ve-tl-block ve-tl-subtitle ${sel ? 'selected' : ''}" style="left:${left}px;width:${width}px" data-tl-type="subtitle" data-tl-id="${escapeHtml(s.id)}" data-tl-start="${sStart}">💬 ${escapeHtml(s.text || '자막')}</div>`;
          })
          .join('');
      }

      // 트랙 3: 초상권 가림 (클립 세그먼트 좌표에 투영)
      const masksLane = $('ve-track-masks');
      if (masksLane) {
        const segByClipId = new Map();
        tl.segments.forEach((seg) => {
          if (seg.kind === 'clip') segByClipId.set(seg.clipId, seg);
        });
        masksLane.innerHTML = (state.masks || [])
          .map((m) => {
            const seg = segByClipId.get(m.clipId);
            const clip = (state.clips || []).find((c) => c.id === m.clipId);
            if (!seg || !clip) return '';
            const trimStart = safeNum(clip.trimStart, 0, 0);
            const trimEnd = safeNum(clip.trimEnd, trimStart + safeNum(clip.duration, seg.duration, 0.1), 0.1);
            const visStart = Math.max(trimStart, safeNum(m.localStart, 0, 0));
            const visEnd = Math.min(trimEnd, safeNum(m.localEnd, trimEnd, 0));
            if (visEnd <= visStart) return '';
            const speed = safeNum(seg.speed, 1, 0.5, 2);
            const tlStart = round3(safeNum(seg.start, 0, 0) + (visStart - trimStart) / speed);
            const tlDur = (visEnd - visStart) / speed;
            const left = Math.round(tlStart * pxPerSec);
            const width = Math.max(22, Math.round(tlDur * pxPerSec));
            const sel = selection.type === 'mask' && selection.id === m.id;
            return `<div class="ve-tl-block ve-tl-mask ${sel ? 'selected' : ''}" style="left:${left}px;width:${width}px" data-tl-type="mask" data-tl-id="${escapeHtml(m.id)}" data-tl-start="${tlStart}">🛡️ ${escapeHtml(m.mode || 'mosaic')}</div>`;
          })
          .join('');
      }

      // 트랙 4: 오디오
      const audLane = $('ve-track-audio');
      if (audLane) {
        audLane.innerHTML = (state.audioTracks || [])
          .map((t) => {
            const start = round3(safeNum(t.start, 0, 0));
            const span = t.loop ? Math.max(1, totalDur - start) : Math.max(0.5, safeNum(t.duration, 4, 0.1));
            const left = Math.round(start * pxPerSec);
            const width = Math.max(26, Math.round(span * pxPerSec));
            const sel = selection.type === 'audio' && selection.id === t.id;
            return `<div class="ve-tl-block ve-tl-audio ${sel ? 'selected' : ''}" style="left:${left}px;width:${width}px" data-tl-type="audio" data-tl-id="${escapeHtml(t.id)}" data-tl-start="${start}">🎵 ${escapeHtml(t.name || t.presetId || '오디오')}</div>`;
          })
          .join('');
      }

      const selInfo = $('ve-timeline-selection-info');
      if (selInfo) {
        const typeNames = { clip: '클립', subtitle: '자막', mask: '초상권 가림', audio: '오디오' };
        selInfo.textContent = selection.type ? `${typeNames[selection.type] || selection.type} 선택됨` : '선택 없음';
      }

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

        // 1) 선택된 마스크의 우하단 리사이즈 핸들 먼저 체크
        const masks = lastRenderMeta.maskHandles || [];
        for (let i = masks.length - 1; i >= 0; i -= 1) {
          const mh = masks[i];
          const hx = mh.x + mh.w;
          const hy = mh.y + mh.h;
          if (Math.hypot(pt.x - hx, pt.y - hy) <= 22) {
            const proj = computeMaskDrawRectForActiveClip(state);
            if (!proj) return;
            selection = { type: 'mask', id: mh.id };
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
            const proj = computeMaskDrawRectForActiveClip(state);
            if (!proj) return;
            selection = { type: 'mask', id: mh.id };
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
            selection = { type: 'subtitle', id: sh.id };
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
          const masks = lastRenderMeta.maskHandles || [];
          let cursor = 'default';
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
          const nx = clamp((dragState.origCenter.cx + dx) / canvas.width, 0.05, 0.95);
          const ny = clamp((dragState.origCenter.cy + dy) / canvas.height, 0.05, 0.95);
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
        try { canvas.releasePointerCapture(e.pointerId); } catch (_) {}

        if (!finished.previewPatch) return;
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
      store.dispatch((draft) => {
        draft.subtitles.push({
          id: subId,
          text: '새 자막을 입력하세요',
          start,
          end,
          x: 0.5,
          y: 0.85,
          fontFamily: tpl.bodyFont || "'Pretendard', 'Noto Sans KR', sans-serif",
          fontSize: 52,
          color: '#ffffff',
          bgColor: tpl.subtitleBgColor || 'rgba(23, 36, 81, 0.84)',
          strokeColor: tpl.subtitleStrokeColor || '#172451',
          animation: 'fade-up',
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
      if (summaryEl) {
        const expW = Math.round(safeNum(res.width, 1920, 1));
        const expH = Math.round(safeNum(res.height, 1080, 1));
        const expFps = Math.round(safeNum(res.fps, 30, 1, 60));
        summaryEl.innerHTML = `
          <div><strong>화면 비율 · 해상도:</strong> ${escapeHtml(aspect)} (${expW}×${expH}, ${expFps}fps)</div>
          <div><strong>예상 영상 길이:</strong> ${formatTime(tl.totalDuration)}</div>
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

    function openExportModal() {
      stopPlayback();
      const modal = $('ve-export-modal');
      if (!modal) return;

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
      const cancelBtn = $('ve-export-cancel');
      const closeBtn = $('ve-export-close');
      const progBox = $('ve-export-progress-box');
      const resBox = $('ve-export-result-box');
      const bar = $('ve-export-progress-bar');
      const pctEl = $('ve-export-progress-pct');
      const stageEl = $('ve-export-progress-stage');
      const etaEl = $('ve-export-progress-eta');

      if (startBtn) startBtn.disabled = true;
      if (cancelBtn) cancelBtn.textContent = '내보내기 취소';
      if (closeBtn) closeBtn.disabled = true;
      if (progBox) progBox.hidden = false;
      if (resBox) resBox.hidden = true;

      try {
        const result = await Export.exportProject(state, mediaPool.getExportResolver(), {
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
        if (cancelBtn) cancelBtn.textContent = '닫기';
        if (closeBtn) closeBtn.disabled = false;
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
      mediaPool.clear();
      store.load(State.createEmptyProject());
      selection = { type: null, id: null };
      currentTime = 0;
      const banner = $('ve-restore-banner');
      if (banner) banner.hidden = true;
      showToast('새 홍보 영상 프로젝트를 시작했습니다.', 'ok');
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
        btn.addEventListener('click', () => {
          const target = btn.dataset.tab;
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
        });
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

      bindBrandField('ve-wm-enabled', (d, el) => { d.brand.showWatermark = el.checked; });
      bindBrandField('ve-wm-position', (d, el) => { d.brand.watermarkPosition = el.value; });
      bindBrandField('ve-wm-opacity', (d, el) => { d.brand.watermarkOpacity = clamp((Number(el.value) || 85) / 100, 0.1, 1); });

      // 자막 / 초상권 / 오디오 추가 버튼
      if ($('ve-add-subtitle-btn')) $('ve-add-subtitle-btn').addEventListener('click', addSubtitleAtCurrentTime);
      if ($('ve-add-mask-btn')) $('ve-add-mask-btn').addEventListener('click', () => addMaskToActiveClip('mosaic'));
      document.querySelectorAll('[data-add-mask-mode]').forEach((btn) => {
        btn.addEventListener('click', () => addMaskToActiveClip(btn.dataset.addMaskMode));
      });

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

      // 좌측 목록 선택 위임 (자막/마스크/오디오 — 보이지 않는 구간이면 시작 시점으로 이동)
      [$('ve-subtitle-list'), $('ve-mask-list'), $('ve-audio-track-list')].forEach((listEl) => {
        if (!listEl) return;
        listEl.addEventListener('click', (e) => {
          const card = e.target.closest('[data-select-type]');
          if (!card) return;
          const type = card.dataset.selectType;
          const id = card.dataset.selectId;
          const state = store.getState();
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
      if ($('ve-btn-split')) $('ve-btn-split').addEventListener('click', splitActiveClipAtCurrentTime);
      if ($('ve-btn-delete')) $('ve-btn-delete').addEventListener('click', deleteSelectedItem);

      // 타임라인 줌 & 눈금자 스크럽 & 블록 클릭
      const zoomInput = $('ve-timeline-zoom');
      const setZoom = (val) => {
        pxPerSec = clamp(Number(val) || 60, 20, 200);
        if (zoomInput) zoomInput.value = String(pxPerSec);
        if ($('ve-zoom-label')) $('ve-zoom-label').textContent = `${pxPerSec}px/s`;
        renderTimeline();
      };
      if (zoomInput) zoomInput.addEventListener('input', () => setZoom(zoomInput.value));
      if ($('ve-zoom-out')) $('ve-zoom-out').addEventListener('click', () => setZoom(pxPerSec - 15));
      if ($('ve-zoom-in')) $('ve-zoom-in').addEventListener('click', () => setZoom(pxPerSec + 15));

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

      const tracksCanvas = $('ve-tracks-canvas');
      if (tracksCanvas) {
        tracksCanvas.addEventListener('click', (e) => {
          const block = e.target.closest('.ve-tl-block');
          if (!block) return;
          if (block.dataset.tlJump !== undefined) {
            stopPlayback();
            setCurrentTime(Number(block.dataset.tlJump) || 0);
            return;
          }
          if (block.dataset.tlType && block.dataset.tlId) {
            selectItem(block.dataset.tlType, block.dataset.tlId);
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

      // 키보드 단축키
      document.addEventListener('keydown', (e) => {
        const ws = $('ve-workspace');
        if (!ws || ws.hidden) return;

        if (e.key === 'Escape') {
          if ($('ve-thumb-modal') && !$('ve-thumb-modal').hidden) closeThumb();
          if ($('ve-projects-modal') && !$('ve-projects-modal').hidden) $('ve-projects-modal').hidden = true;
          if ($('ve-export-modal') && !$('ve-export-modal').hidden && !isExporting) $('ve-export-modal').hidden = true;
          if ($('ve-post-picker-panel') && !$('ve-post-picker-panel').hidden) $('ve-post-picker-panel').hidden = true;
          return;
        }

        const active = document.activeElement;
        const isTyping =
          active &&
          (active.tagName === 'INPUT' ||
            active.tagName === 'TEXTAREA' ||
            active.tagName === 'SELECT' ||
            active.isContentEditable);
        if (isTyping) return;

        // 모달이 열려 있을 때는 타임라인 단축키 차단
        const anyModalOpen = ['ve-thumb-modal', 've-export-modal', 've-projects-modal', 've-relogin-modal'].some(
          (id) => $(id) && !$(id).hidden
        );
        if (anyModalOpen) return;

        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
          e.preventDefault();
          if (e.shiftKey) store.redo();
          else store.undo();
          return;
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
          e.preventDefault();
          store.redo();
          return;
        }
        if (e.code === 'Space') {
          e.preventDefault();
          if (isPlaying) stopPlayback();
          else startPlayback();
          return;
        }
        if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 's') {
          e.preventDefault();
          splitActiveClipAtCurrentTime();
          return;
        }
        if (e.key === 'Delete' || e.key === 'Backspace') {
          if (selection.type && selection.id) {
            e.preventDefault();
            deleteSelectedItem();
          }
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

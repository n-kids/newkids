/**
 * 뉴키즈 홍보 동영상 편집기 — 부트스트랩 · 관리자 인증 · 미디어 풀 · IndexedDB 자동저장 · 브리지
 * 순수 Vanilla JS
 */
(function (root) {
  'use strict';

  const State = root.NKVideoState;
  const Audio = root.NKVideoAudio;
  const Export = root.NKVideoExport;
  const Storage = root.NKVideoStorage;
  const UI = root.NKVideoUI;

  const $ = (id) => document.getElementById(id);

  // Supabase 인증 세션 공유 (page-editor.js와 동일한 스토리지 토큰 키 탐색)
  const tokenKey = (() => {
    try {
      return 'sb-' + new URL(CONFIG.SUPABASE_URL).hostname.split('.')[0] + '-auth-token';
    } catch (_) {
      return 'sb-jmdyqdckclgfyimqpqce-auth-token';
    }
  })();

  let authStorage = sessionStorage;
  try {
    if (!sessionStorage.getItem(tokenKey) && localStorage.getItem(tokenKey)) {
      authStorage = localStorage;
    }
  } catch (_) {}

  const sb = supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_KEY, {
    auth: { persistSession: true, storage: authStorage },
  });
  root.__nkVideoEditorSb = sb;

  function setLoginStatus(msg) {
    const el = $('ve-status');
    if (el) el.textContent = String(msg || '');
  }

  function formatClock(isoOrDate) {
    const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate || Date.now());
    if (Number.isNaN(d.getTime())) return '';
    return [d.getHours(), d.getMinutes(), d.getSeconds()]
      .map((n) => String(n).padStart(2, '0'))
      .join(':');
  }

  function makeAssetId(prefix) {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  }

  function detectFileKind(file) {
    const mime = String((file && file.type) || '').toLowerCase();
    const name = String((file && file.name) || '').toLowerCase();
    if (mime.startsWith('video/') || /\.(mp4|mov|m4v|webm|mkv|avi)$/.test(name)) return 'video';
    if (mime.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|avif)$/.test(name)) return 'image';
    if (mime.startsWith('audio/') || /\.(mp3|wav|m4a|aac|ogg|flac|webm)$/.test(name)) return 'audio';
    return null;
  }

  // ---------------------------------------------------------------------------
  // 관리자 권한 확인 (is_nk_admin 우선 -> 실패/미존재 시 page_editor_is_admin 폴백)
  // ---------------------------------------------------------------------------
  async function verifyAdminAccess() {
    let firstErr = null;
    try {
      const res = await sb.rpc('is_nk_admin');
      if (!res.error) {
        if (res.data === true) return true;
        throw new Error('지정된 관리자 계정만 홍보 영상 편집기를 사용할 수 있습니다.');
      }
      firstErr = res.error;
    } catch (err) {
      if (err && err.message && err.message.includes('지정된 관리자')) throw err;
      firstErr = err;
    }

    const fallback = await sb.rpc('page_editor_is_admin');
    if (fallback.error) {
      throw fallback.error || firstErr || new Error('관리자 권한 확인에 실패했습니다.');
    }
    if (fallback.data !== true) {
      throw new Error('지정된 관리자 계정만 홍보 영상 편집기를 사용할 수 있습니다.');
    }
    return true;
  }

  // ---------------------------------------------------------------------------
  // 미디어 풀 (Blob · ObjectURL · HTMLVideoElement/Image · AudioBuffer 관리)
  // ---------------------------------------------------------------------------
  function createMediaPool(onAssetReady) {
    const blobs = new Map();
    const elements = new Map();
    const urls = new Map();
    const audioBuffers = new Map();
    let logoImg = null;

    function loadLogo() {
      const logoUrl = (root.CONFIG && root.CONFIG.LOGO_URL) || 'logo-n.png';
      const img = new Image();
      img.onload = () => {
        logoImg = img;
        if (typeof onAssetReady === 'function') onAssetReady();
      };
      img.onerror = () => {
        logoImg = null;
      };
      img.src = logoUrl;
    }

    function loadImageElement(url) {
      return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve({ el: img, width: img.naturalWidth || 0, height: img.naturalHeight || 0 });
        img.onerror = () => reject(new Error('이미지 파일을 불러올 수 없습니다.'));
        img.src = url;
      });
    }

    function loadVideoElement(url) {
      return new Promise((resolve, reject) => {
        const video = document.createElement('video');
        video.preload = 'auto';
        video.playsInline = true;
        video.muted = true;

        let settled = false;
        const timer = setTimeout(() => {
          if (settled) return;
          settled = true;
          cleanup();
          reject(new Error('CODEC_UNSUPPORTED'));
        }, 8000);

        function cleanup() {
          clearTimeout(timer);
          video.removeEventListener('loadedmetadata', onMeta);
          video.removeEventListener('loadeddata', onData);
          video.removeEventListener('error', onErr);
        }

        function finishIfReady() {
          if (settled) return;
          const w = video.videoWidth || 0;
          const h = video.videoHeight || 0;
          if (w > 0 && h > 0) {
            settled = true;
            cleanup();
            resolve({
              el: video,
              width: w,
              height: h,
              duration: Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 5.0,
            });
          }
        }

        function onMeta() {
          if (video.videoWidth > 0 && video.videoHeight > 0) {
            finishIfReady();
          }
        }

        function onData() {
          if (video.videoWidth > 0 && video.videoHeight > 0) {
            finishIfReady();
          } else {
            settled = true;
            cleanup();
            reject(new Error('CODEC_UNSUPPORTED'));
          }
        }

        function onErr() {
          if (settled) return;
          settled = true;
          cleanup();
          reject(new Error('CODEC_UNSUPPORTED'));
        }

        video.addEventListener('loadedmetadata', onMeta);
        video.addEventListener('loadeddata', onData);
        video.addEventListener('error', onErr);
        video.src = url;
        try { video.load(); } catch (_) {}
      });
    }

    function loadAudioDuration(url) {
      return new Promise((resolve) => {
        const aud = document.createElement('audio');
        aud.preload = 'metadata';
        let done = false;
        const timer = setTimeout(() => {
          if (!done) {
            done = true;
            resolve(8.0);
          }
        }, 4000);
        aud.addEventListener('loadedmetadata', () => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          resolve(Number.isFinite(aud.duration) && aud.duration > 0 ? aud.duration : 8.0);
        }, { once: true });
        aud.addEventListener('error', () => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          resolve(8.0);
        }, { once: true });
        aud.src = url;
      });
    }

    async function registerBlob(assetId, blob, kind) {
      const prevUrl = urls.get(assetId);
      if (prevUrl) {
        try { URL.revokeObjectURL(prevUrl); } catch (_) {}
      }
      audioBuffers.delete(assetId);
      elements.delete(assetId);
      const url = URL.createObjectURL(blob);
      blobs.set(assetId, blob);
      urls.set(assetId, url);

      if (kind === 'image') {
        try {
          const info = await loadImageElement(url);
          elements.set(assetId, info.el);
          return { width: info.width, height: info.height, duration: 4.0 };
        } catch (err) {
          blobs.delete(assetId);
          urls.delete(assetId);
          try { URL.revokeObjectURL(url); } catch (_) {}
          throw err;
        }
      }

      if (kind === 'video') {
        try {
          const info = await loadVideoElement(url);
          elements.set(assetId, info.el);
          return { width: info.width, height: info.height, duration: info.duration };
        } catch (err) {
          blobs.delete(assetId);
          urls.delete(assetId);
          try { URL.revokeObjectURL(url); } catch (_) {}
          throw err;
        }
      }

      if (kind === 'audio') {
        let dur = 8.0;
        try {
          const decoded = await Export.extractClipAudioBuffer(blob);
          if (decoded) {
            audioBuffers.set(assetId, decoded);
            dur = decoded.duration || 8.0;
          } else {
            dur = await loadAudioDuration(url);
          }
        } catch (_) {
          dur = await loadAudioDuration(url);
        }
        return { width: 0, height: 0, duration: dur };
      }

      return { width: 0, height: 0, duration: 4.0 };
    }

    async function loadFromBlobMap(blobMap, assetsMeta) {
      clear();
      const metaById = new Map();
      (Array.isArray(assetsMeta) ? assetsMeta : []).forEach((a) => {
        if (a && a.id) metaById.set(a.id, a);
      });
      if (!(blobMap instanceof Map)) return;
      for (const [assetId, blob] of blobMap.entries()) {
        const meta = metaById.get(assetId);
        const kind = (meta && meta.kind) || detectFileKind({ type: blob.type, name: meta && meta.name }) || 'image';
        try {
          await registerBlob(assetId, blob, kind);
        } catch (_) {
          // 복원 중 개별 디코딩 실패 시 blob만 유지하고 넘어감
          blobs.set(assetId, blob);
        }
      }
      if (typeof onAssetReady === 'function') onAssetReady();
    }

    function clear() {
      elements.forEach((el) => {
        if (el && typeof el.pause === 'function') {
          try { el.pause(); } catch (_) {}
        }
      });
      urls.forEach((url) => {
        try { URL.revokeObjectURL(url); } catch (_) {}
      });
      blobs.clear();
      elements.clear();
      urls.clear();
      audioBuffers.clear();
    }

    async function getAudioBuffer(assetId) {
      if (audioBuffers.has(assetId)) return audioBuffers.get(assetId);
      const blob = blobs.get(assetId);
      if (!blob) return null;
      const decoded = await Export.extractClipAudioBuffer(blob);
      audioBuffers.set(assetId, decoded || null);
      return decoded || null;
    }

    function getAssetSizesMap() {
      const m = new Map();
      blobs.forEach((b, id) => {
        if (b && Number.isFinite(b.size)) m.set(id, b.size);
      });
      return m;
    }

    loadLogo();

    return {
      registerBlob,
      loadFromBlobMap,
      clear,
      hasAsset: (id) => blobs.has(id),
      getFile: (id) => blobs.get(id) || null,
      getMediaElement: (id) => elements.get(id) || null,
      getAudioBuffer,
      getLogoImage: () => logoImg,
      getBlobMap: () => new Map(blobs),
      getAssetSizesMap,
      forEachVideo(fn) {
        elements.forEach((el, id) => {
          if (el && el.tagName === 'VIDEO') fn(el, id);
        });
      },
      getExportResolver() {
        return {
          getMediaElement: (id) => elements.get(id) || null,
          getFile: (id) => blobs.get(id) || null,
          // 이미 디코딩된 캐시만 반환하여 미캐시 클립은 video-editor-export.js가 signal·onWarning과 함께 1회만 디코딩하도록 위임
          getAudioBuffer: (id) => (audioBuffers.has(id) ? audioBuffers.get(id) : null),
          getLogoImage: () => logoImg,
        };
      },
    };
  }

  // ---------------------------------------------------------------------------
  // 스튜디오 앱 상태 & 초기화
  // ---------------------------------------------------------------------------
  let workspaceMounted = false;
  let store = null;
  let mediaPool = null;
  let audioController = null;
  let uiApi = null;
  let capabilities = null;
  let autosaveTimer = 0;

  function setAutosaveText(text) {
    const el = $('ve-autosave-status');
    if (el) el.textContent = text;
  }

  async function triggerAutosave() {
    if (!store || !mediaPool) return null;
    clearTimeout(autosaveTimer);
    setAutosaveText('임시저장 중...');
    try {
      const res = await Storage.saveProjectDraft(store.getState(), mediaPool.getBlobMap());
      setAutosaveText(`자동저장 ${formatClock(res.updatedAt)}`);
      return res;
    } catch (err) {
      setAutosaveText('임시저장 실패');
      return null;
    }
  }

  function scheduleAutosave() {
    clearTimeout(autosaveTimer);
    setAutosaveText('저장 대기...');
    autosaveTimer = setTimeout(() => {
      triggerAutosave();
    }, 3000);
  }

  async function linkPostById(postId) {
    if (!postId || !uiApi) return null;
    try {
      const post = await Storage.loadLinkablePostById(sb, postId);
      if (!post) {
        uiApi.showToast(`게시글(#${postId})을 찾을 수 없거나 연결할 수 없는 항목입니다.`, 'warn');
        return null;
      }
      uiApi.setLinkedPost(post, { applyTemplate: true });
      return post;
    } catch (err) {
      if (Storage.isAuthExpiredError(err)) {
        openReloginModal();
      } else if (uiApi) {
        uiApi.showToast(`게시글 자동 연결 실패: ${err && err.message ? err.message : String(err)}`, 'error');
      }
      return null;
    }
  }

  async function importMediaFiles(fileList) {
    const files = Array.from(fileList || []);
    const added = [];
    const relinked = [];
    for (let i = 0; i < files.length; i += 1) {
      const file = files[i];
      const kind = detectFileKind(file);
      if (!kind) {
        if (uiApi) uiApi.showToast(`지원하지 않는 파일 형식입니다: ${file.name}`, 'warn');
        continue;
      }
      if (file.size > Export.LIMITS.MAX_WARN_FILE_BYTES) {
        const mb = Math.round(file.size / (1024 * 1024));
        if (uiApi) {
          uiApi.showToast(`'${file.name}'(${mb}MB)이 권장 용량(500MB)을 초과합니다. 브라우저 메모리 사용량이 커질 수 있습니다.`, 'warn');
        }
      }

      // 경량 백업(.nkvid.json) 복원 등으로 원본이 누락된 기존 자산과 자동 매칭(우선 kind+name+size, 차선 kind+name)
      const currentAssets = (store && store.getState() && store.getState().assets) || [];
      const unlinkedCandidates = currentAssets.filter(
        (a) =>
          a &&
          a.id &&
          !mediaPool.hasAsset(a.id) &&
          a.kind === kind &&
          String(a.name || '') === String(file.name || '')
      );
      const existingAsset =
        unlinkedCandidates.find(
          (a) => Number.isFinite(a.size) && a.size > 0 && a.size === (file.size || 0)
        ) ||
        unlinkedCandidates[0] ||
        null;

      if (existingAsset) {
        try {
          const meta = await mediaPool.registerBlob(existingAsset.id, file, kind);
          store.dispatch((draft) => {
            const target = (draft.assets || []).find((a) => a && a.id === existingAsset.id);
            if (!target) return;
            target.mime = file.type || target.mime || '';
            target.size = file.size || target.size || 0;
            if (meta.width) target.width = meta.width;
            if (meta.height) target.height = meta.height;
            if (meta.duration) target.duration = meta.duration;
          });
          relinked.push(existingAsset.id);
        } catch (err) {
          const isCodecErr = err && err.message === 'CODEC_UNSUPPORTED';
          const msg = isCodecErr
            ? `'${file.name}'은 이 브라우저에서 디코딩할 수 없는 영상 코덱(예: HEVC/H.265)입니다. H.264 MP4 형식으로 변환 후 다시 추가해 주세요.`
            : `'${file.name}' 불러오기 실패: ${err && err.message ? err.message : String(err)}`;
          if (uiApi) uiApi.showToast(msg, 'error');
        }
        continue;
      }

      const assetId = makeAssetId('ast');
      try {
        const meta = await mediaPool.registerBlob(assetId, file, kind);
        const assetRecord = {
          id: assetId,
          kind,
          name: file.name || `${kind}_${assetId}`,
          mime: file.type || '',
          size: file.size || 0,
          width: meta.width || 0,
          height: meta.height || 0,
          duration: meta.duration || (kind === 'image' ? 4.0 : 5.0),
        };
        store.dispatch((draft) => {
          draft.assets.push(assetRecord);
        });
        added.push(assetRecord);
      } catch (err) {
        const isCodecErr = err && err.message === 'CODEC_UNSUPPORTED';
        const msg = isCodecErr
          ? `'${file.name}'은 이 브라우저에서 디코딩할 수 없는 영상 코덱(예: HEVC/H.265)입니다. H.264 MP4 형식으로 변환 후 다시 추가해 주세요.`
          : `'${file.name}' 불러오기 실패: ${err && err.message ? err.message : String(err)}`;
        if (uiApi) uiApi.showToast(msg, 'error');
      }
    }
    if (relinked.length > 0 && uiApi) {
      uiApi.refresh();
      uiApi.showToast(`기존 미연결 미디어 ${relinked.length}건 자동 재연결됨`, 'ok');
    }
    return added;
  }

  // ---------------------------------------------------------------------------
  // 세션 만료 재로그인 모달 (로컬 편집 상태 유지)
  // ---------------------------------------------------------------------------
  function openReloginModal() {
    const modal = $('ve-relogin-modal');
    if (!modal) return;
    const errEl = $('ve-relogin-error');
    if (errEl) {
      errEl.hidden = true;
      errEl.textContent = '';
    }
    const pwd = $('ve-relogin-password');
    if (pwd) pwd.value = '';
    modal.hidden = false;
  }

  function bindReloginModal() {
    const modal = $('ve-relogin-modal');
    const form = $('ve-relogin-form');
    const closeFn = () => { if (modal) modal.hidden = true; };
    if ($('ve-relogin-close')) $('ve-relogin-close').addEventListener('click', closeFn);
    if ($('ve-relogin-cancel')) $('ve-relogin-cancel').addEventListener('click', closeFn);
    if (form) {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = $('ve-relogin-submit');
        const errEl = $('ve-relogin-error');
        if (btn) btn.disabled = true;
        if (errEl) errEl.hidden = true;
        try {
          const email = ($('ve-relogin-email') && $('ve-relogin-email').value || '').trim();
          const password = ($('ve-relogin-password') && $('ve-relogin-password').value) || '';
          const res = await sb.auth.signInWithPassword({ email, password });
          if ($('ve-relogin-password')) $('ve-relogin-password').value = '';
          if (res.error) throw res.error;
          await verifyAdminAccess();
          closeFn();
          if (uiApi) uiApi.showToast('다시 로그인되었습니다. 작업을 이어서 진행하세요.', 'ok');
        } catch (err) {
          if (errEl) {
            errEl.textContent = err && err.message ? err.message : '로그인에 실패했습니다.';
            errEl.hidden = false;
          }
        } finally {
          if (btn) btn.disabled = false;
        }
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 워크스페이스 진입
  // ---------------------------------------------------------------------------
  async function enterWorkspace() {
    setLoginStatus('관리자 권한 확인 중...');
    await verifyAdminAccess();

    try {
      localStorage.setItem('nk_analytics_exclude_admin', '1');
    } catch (_) {}

    const loginSection = $('ve-login-section');
    const workspaceEl = $('ve-workspace');
    if (loginSection) loginSection.hidden = true;
    if (workspaceEl) workspaceEl.hidden = false;

    if (workspaceMounted) return;
    workspaceMounted = true;

    capabilities = await Export.detectCapabilities().catch(() => ({
      webcodecs: false,
      mediaRecorder: typeof MediaRecorder === 'function',
      preferredFormat: typeof MediaRecorder === 'function' ? 'webm' : 'none',
    }));

    store = State.createStore();
    audioController = Audio.createPreviewAudioController();
    mediaPool = createMediaPool(() => {
      if (uiApi) uiApi.refresh();
    });

    uiApi = UI.mount(workspaceEl, {
      store,
      sb,
      mediaPool,
      audioController,
      getCapabilities: () => capabilities,
      importMediaFiles,
      triggerAutosave,
      onSessionExpired: openReloginModal,
      onLogout: async () => {
        if (!window.confirm('로그아웃할까요? 최근 편집 내역은 이 브라우저에 임시저장되어 있습니다.')) return;
        try {
          if (sb && sb.auth && typeof sb.auth.signOut === 'function') {
            await sb.auth.signOut();
          }
        } catch (_) {}
        location.reload();
      },
    });

    // 상태 변경 시 3초 디바운스 자동 임시저장
    store.subscribe(() => {
      scheduleAutosave();
    });

    // URL 쿼리 ?postId=<id> 자동 연결
    const qp = new URLSearchParams(location.search);
    const reqPostId = qp.get('postId');
    if (reqPostId) {
      await linkPostById(reqPostId);
    }

    // IndexedDB에 이전 자동저장 프로젝트가 있으면 복구 배너 표시
    try {
      const drafts = await Storage.listProjectDrafts();
      if (drafts && drafts.length > 0 && !reqPostId) {
        const latest = drafts[0];
        const banner = $('ve-restore-banner');
        const metaEl = $('ve-restore-meta');
        const restoreBtn = $('ve-restore-btn');
        if (banner && metaEl && restoreBtn) {
          const updatedLabel = latest.updatedAt ? new Date(latest.updatedAt).toLocaleString('ko-KR') : '';
          metaEl.textContent = `'${latest.name}' (${latest.aspect}, 클립 ${latest.clipCount}개${updatedLabel ? ` · ${updatedLabel}` : ''})`;
          restoreBtn.onclick = () => uiApi.restoreProject(latest.id);
          banner.hidden = false;
        }
      }
    } catch (_) {
      // IndexedDB 비활성화 환경은 조용히 무시
    }
  }

  // ---------------------------------------------------------------------------
  // 테스트·디버깅용 전역 브리지
  // ---------------------------------------------------------------------------
  root.__nkVideoEditor = {
    getState() {
      return store ? store.getState() : null;
    },
    getTimeline() {
      return store ? State.computeTimeline(store.getState()) : null;
    },
    getCurrentTime() {
      return uiApi ? uiApi.getCurrentTime() : 0;
    },
    setCurrentTime(t) {
      if (uiApi) uiApi.setCurrentTime(t);
    },
    getCapabilities() {
      return capabilities;
    },
    triggerAutosave() {
      return triggerAutosave();
    },
    linkPostById(id) {
      return linkPostById(id);
    },
    openThumbnailModal() {
      if (uiApi) uiApi.openThumbnailModal();
    },
    openExportModal() {
      if (uiApi) uiApi.openExportModal();
    },
    openShortcutsModal() {
      if (uiApi) uiApi.openShortcutsModal();
    },
    openScriptModal() {
      if (uiApi) uiApi.openScriptModal();
    },
    getSelection() {
      return uiApi ? uiApi.getSelection() : { type: null, id: null };
    },
    getSelectedItems() {
      return uiApi && typeof uiApi.getSelectedItems === 'function' ? uiApi.getSelectedItems() : [];
    },
  };

  // ---------------------------------------------------------------------------
  // 로그인 폼 & 초기 세션 부트스트랩
  // ---------------------------------------------------------------------------
  bindReloginModal();

  const loginForm = $('ve-login-form');
  if (loginForm) {
    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const submitBtn = $('ve-login-submit');
      if (submitBtn) submitBtn.disabled = true;
      setLoginStatus('로그인 처리 중...');
      try {
        const email = ($('ve-email') && $('ve-email').value || '').trim();
        const password = ($('ve-password') && $('ve-password').value) || '';
        const result = await sb.auth.signInWithPassword({ email, password });
        if ($('ve-password')) $('ve-password').value = '';
        if (result.error) throw result.error;
        await enterWorkspace();
      } catch (err) {
        setLoginStatus(err && err.message ? err.message : '로그인에 실패했습니다.');
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });
  }

  (async function bootstrap() {
    try {
      const res = await sb.auth.getSession();
      if (res.error) throw res.error;
      if (res.data && res.data.session) {
        await enterWorkspace();
      } else {
        if (loginForm) loginForm.hidden = false;
        setLoginStatus('지정된 관리자 계정으로 로그인해 주세요.');
      }
    } catch (err) {
      if (loginForm) loginForm.hidden = false;
      setLoginStatus(err && err.message ? err.message : '관리자 세션 확인에 실패했습니다.');
    }
  })();
})(typeof globalThis !== 'undefined' ? globalThis : this);

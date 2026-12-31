/**
 * 뉴키즈 홍보 동영상 편집기 — IndexedDB 임시저장 · .nkvid 백업 · Supabase 게시글 연동
 * 순수 Vanilla JS (UMD-lite: 브라우저 window.NKVideoStorage / Node CommonJS 공용)
 */
(function (root, factory) {
  'use strict';
  const api = factory(root);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.NKVideoStorage = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  const DB_NAME = 'nk_video_editor_db_v1';
  const DB_VERSION = 1;
  const STORE_PROJECTS = 'projects';
  const STORE_BLOBS = 'blobs';
  const BUNDLE_MAX_BYTES = 150 * 1024 * 1024;
  const NKVID_MAGIC = 'NKV1';
  const NKVID_JSON_FORMAT = 'nkvid-json-v1';
  const SUPABASE_IMAGES_PUBLIC_RE =
    /\/storage\/v1\/(?:object|render\/image)\/public\/images\/[^"'\\<>?#@|\r\n]+/;

  const EVENT_CATEGORIES = new Set(['culture', 'season', 'play', 'performance']);

  function getStateApi(options) {
    if (options && options.stateApi) return options.stateApi;
    if (root && root.NKVideoState) return root.NKVideoState;
    if (typeof require === 'function') {
      try {
        return require('./video-editor-state.js');
      } catch (_) {}
    }
    return null;
  }

  function getSupabaseClient(sb) {
    return sb || (root && root.sb) || null;
  }

  function getCleanupFn(options) {
    if (options && typeof options.cleanupCandidates === 'function') {
      return options.cleanupCandidates;
    }
    if (
      root &&
      root.nkStorageCleanup &&
      typeof root.nkStorageCleanup.cleanupCandidates === 'function'
    ) {
      return root.nkStorageCleanup.cleanupCandidates;
    }
    return null;
  }

  function cloneJson(value) {
    if (value === undefined) return null;
    return JSON.parse(JSON.stringify(value));
  }

  function safeFilename(name) {
    const cleaned = String(name || '')
      .replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ')
      .replace(/\s+/g, '_')
      .replace(/^_+|_+$/g, '');
    return cleaned || 'newkids-video-project';
  }

  function formatBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n >= 1024 * 1024) {
      return `${(n / (1024 * 1024)).toFixed(1)}MB`;
    }
    if (n >= 1024) {
      return `${Math.round(n / 1024)}KB`;
    }
    return `${n}B`;
  }

  function collectReferencedAssetIds(project) {
    const ids = [];
    const seen = new Set();
    const pushId = (id) => {
      if (typeof id === 'string' && id && !seen.has(id)) {
        seen.add(id);
        ids.push(id);
      }
    };
    if (!project || typeof project !== 'object') return ids;
    if (Array.isArray(project.assets)) {
      for (let i = 0; i < project.assets.length; i += 1) {
        if (project.assets[i]) pushId(project.assets[i].id);
      }
    }
    if (Array.isArray(project.clips)) {
      for (let i = 0; i < project.clips.length; i += 1) {
        if (project.clips[i]) pushId(project.clips[i].assetId);
      }
    }
    if (Array.isArray(project.audioTracks)) {
      for (let i = 0; i < project.audioTracks.length; i += 1) {
        if (project.audioTracks[i]) pushId(project.audioTracks[i].assetId);
      }
    }
    return ids;
  }

  function normalizeBlobMap(blobMap) {
    const map = new Map();
    if (!blobMap) return map;
    if (blobMap instanceof Map) {
      blobMap.forEach((val, key) => {
        if (typeof key === 'string' && key && val != null) {
          map.set(key, val);
        }
      });
      return map;
    }
    if (typeof blobMap === 'object') {
      Object.keys(blobMap).forEach((key) => {
        if (key && blobMap[key] != null) {
          map.set(key, blobMap[key]);
        }
      });
    }
    return map;
  }

  function getBinaryByteLength(data) {
    if (!data) return 0;
    if (typeof data.size === 'number') return data.size;
    if (typeof data.byteLength === 'number') return data.byteLength;
    return 0;
  }

  function toBlob(data, mime) {
    if (typeof Blob !== 'undefined' && data instanceof Blob) {
      if (mime && data.type !== mime) {
        return data.slice(0, data.size, mime);
      }
      return data;
    }
    if (data instanceof ArrayBuffer || ArrayBuffer.isView(data)) {
      return new Blob([data], { type: mime || 'application/octet-stream' });
    }
    if (typeof data === 'string') {
      return new Blob([data], { type: mime || 'text/plain;charset=utf-8' });
    }
    throw new Error('지원하지 않는 에셋 데이터 형식입니다.');
  }

  async function toUint8Array(input) {
    if (input == null) {
      throw new Error('백업 파일이 비어 있습니다.');
    }
    if (typeof input === 'string') {
      return new TextEncoder().encode(input);
    }
    if (input instanceof Uint8Array) {
      return input;
    }
    if (ArrayBuffer.isView(input)) {
      return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    }
    if (input instanceof ArrayBuffer) {
      return new Uint8Array(input);
    }
    if (typeof input.arrayBuffer === 'function') {
      const buf = await input.arrayBuffer();
      return new Uint8Array(buf);
    }
    throw new Error('백업 파일을 읽을 수 없는 형식입니다.');
  }

  // ---------------------------------------------------------------------------
  // IndexedDB 임시저장 관리
  // ---------------------------------------------------------------------------

  function openDb(indexedDBImpl) {
    const idb = indexedDBImpl || (root && root.indexedDB);
    if (!idb || typeof idb.open !== 'function') {
      return Promise.reject(new Error('이 브라우저에서는 IndexedDB 임시저장을 사용할 수 없습니다.'));
    }
    return new Promise((resolve, reject) => {
      let req;
      try {
        req = idb.open(DB_NAME, DB_VERSION);
      } catch (err) {
        reject(err);
        return;
      }
      req.onupgradeneeded = (e) => {
        const db = (e && e.target && e.target.result) || req.result;
        if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
          const pStore = db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
          if (typeof pStore.createIndex === 'function') {
            pStore.createIndex('updatedAt', 'updatedAt', { unique: false });
          }
        }
        if (!db.objectStoreNames.contains(STORE_BLOBS)) {
          db.createObjectStore(STORE_BLOBS, { keyPath: 'id' });
        }
      };
      req.onsuccess = (e) => resolve((e && e.target && e.target.result) || req.result);
      req.onerror = () => reject(req.error || new Error('IndexedDB 열기에 실패했습니다.'));
      req.onblocked = () => reject(new Error('IndexedDB가 다른 탭에서 사용 중이어서 열 수 없습니다.'));
    });
  }

  async function withDb(options, fn) {
    const opts = options || {};
    if (opts.db) {
      return fn(opts.db);
    }
    const db = await openDb(opts.indexedDB);
    try {
      return await fn(db);
    } finally {
      if (typeof db.close === 'function') {
        try {
          db.close();
        } catch (_) {}
      }
    }
  }

  function runTx(db, storeNames, mode, executor) {
    return new Promise((resolve, reject) => {
      let tx;
      let settled = false;
      let resultValue;
      try {
        tx = db.transaction(storeNames, mode);
      } catch (err) {
        reject(err);
        return;
      }

      const fail = (err) => {
        if (settled) return;
        settled = true;
        reject(err || new Error('IndexedDB 트랜잭션이 실패했습니다.'));
      };

      tx.oncomplete = () => {
        if (settled) return;
        settled = true;
        resolve(resultValue);
      };
      tx.onerror = () => fail(tx.error);
      tx.onabort = () => fail(tx.error || new Error('IndexedDB 트랜잭션이 중단되었습니다.'));

      try {
        const ret = executor(tx, (val) => {
          resultValue = val;
        });
        if (ret && typeof ret.then === 'function') {
          ret.then((val) => {
            if (val !== undefined) resultValue = val;
          }, fail);
        } else if (ret !== undefined) {
          resultValue = ret;
        }
      } catch (err) {
        fail(err);
      }
    });
  }

  async function saveProjectDraft(project, blobMap, options) {
    const opts = options || {};
    const stateApi = getStateApi(opts);
    const normalizedInput =
      project && typeof project === 'object'
        ? cloneJson(project)
        : stateApi
          ? stateApi.createEmptyProject()
          : { id: `proj_${Date.now()}`, name: '새 홍보 영상', assets: [], clips: [] };

    if (!normalizedInput.id) {
      normalizedInput.id = stateApi
        ? stateApi.createEmptyProject().id
        : `proj_${Date.now().toString(36)}`;
    }

    const updatedAt = opts.updatedAt || new Date().toISOString();
    normalizedInput.updatedAt = updatedAt;

    const referencedIds = collectReferencedAssetIds(normalizedInput);
    const refSet = new Set(referencedIds);
    const blobs = normalizeBlobMap(blobMap);
    const assetMetaById = new Map();
    if (Array.isArray(normalizedInput.assets)) {
      for (let i = 0; i < normalizedInput.assets.length; i += 1) {
        const a = normalizedInput.assets[i];
        if (a && a.id) assetMetaById.set(a.id, a);
      }
    }

    const blobsToPut = [];
    blobs.forEach((rawBlob, assetId) => {
      if (!refSet.has(assetId)) return;
      const meta = assetMetaById.get(assetId);
      const blob = toBlob(rawBlob, meta && meta.mime);
      blobsToPut.push({
        id: assetId,
        blob,
        name: (meta && meta.name) || '',
        mime: blob.type || (meta && meta.mime) || 'application/octet-stream',
        byteLength: blob.size,
        updatedAt,
      });
    });

    const projectRecord = {
      id: normalizedInput.id,
      name: normalizedInput.name || '새 홍보 영상',
      updatedAt,
      aspect: (normalizedInput.settings && normalizedInput.settings.aspect) || '16:9',
      clipCount: Array.isArray(normalizedInput.clips) ? normalizedInput.clips.length : 0,
      linkedPostTitle:
        (normalizedInput.linkedPost && normalizedInput.linkedPost.title) || '',
      assetIds: referencedIds,
      project: normalizedInput,
    };

    await withDb(opts, (db) =>
      runTx(db, [STORE_PROJECTS, STORE_BLOBS], 'readwrite', (tx) => {
        const pStore = tx.objectStore(STORE_PROJECTS);
        const bStore = tx.objectStore(STORE_BLOBS);
        pStore.put(projectRecord);
        for (let i = 0; i < blobsToPut.length; i += 1) {
          bStore.put(blobsToPut[i]);
        }
      })
    );

    return {
      id: projectRecord.id,
      updatedAt,
      blobCount: blobsToPut.length,
    };
  }

  async function listProjectDrafts(options) {
    const records = await withDb(options, (db) =>
      runTx(db, [STORE_PROJECTS], 'readonly', (tx, setResult) => {
        const req = tx.objectStore(STORE_PROJECTS).getAll();
        req.onsuccess = (e) => {
          const rows =
            e && e.target && e.target.result !== undefined ? e.target.result : req.result;
          setResult(Array.isArray(rows) ? rows : []);
        };
      })
    );

    return records
      .slice()
      .sort((a, b) => {
        const ta = Date.parse(a && a.updatedAt) || 0;
        const tb = Date.parse(b && b.updatedAt) || 0;
        if (tb !== ta) return tb - ta;
        return String((b && b.updatedAt) || '').localeCompare(String((a && a.updatedAt) || ''));
      })
      .map((rec) => ({
        id: rec.id,
        name: rec.name || (rec.project && rec.project.name) || '제목 없음',
        updatedAt: rec.updatedAt || (rec.project && rec.project.updatedAt) || '',
        aspect:
          rec.aspect ||
          (rec.project && rec.project.settings && rec.project.settings.aspect) ||
          '16:9',
        clipCount: Number.isFinite(rec.clipCount)
          ? rec.clipCount
          : rec.project && Array.isArray(rec.project.clips)
            ? rec.project.clips.length
            : 0,
        linkedPostTitle:
          rec.linkedPostTitle ||
          (rec.project && rec.project.linkedPost && rec.project.linkedPost.title) ||
          '',
      }));
  }

  async function loadProjectDraft(projectId, options) {
    if (!projectId) return null;
    return withDb(options, (db) =>
      runTx(db, [STORE_PROJECTS, STORE_BLOBS], 'readonly', (tx, setResult) => {
        const pStore = tx.objectStore(STORE_PROJECTS);
        const bStore = tx.objectStore(STORE_BLOBS);
        const pReq = pStore.get(projectId);
        pReq.onsuccess = (e) => {
          const rec =
            e && e.target && e.target.result !== undefined ? e.target.result : pReq.result;
          if (!rec || !rec.project) {
            setResult(null);
            return;
          }
          const assetIds = Array.from(
            new Set([
              ...collectReferencedAssetIds(rec.project),
              ...(Array.isArray(rec.assetIds) ? rec.assetIds : []),
            ])
          );
          const blobs = new Map();
          setResult({ project: cloneJson(rec.project), blobs });
          for (let i = 0; i < assetIds.length; i += 1) {
            const assetId = assetIds[i];
            const bReq = bStore.get(assetId);
            bReq.onsuccess = (be) => {
              const entry =
                be && be.target && be.target.result !== undefined
                  ? be.target.result
                  : bReq.result;
              if (entry && entry.blob != null) {
                blobs.set(assetId, toBlob(entry.blob, entry.mime));
              }
            };
          }
        };
      })
    );
  }

  async function deleteProjectDraft(projectId, options) {
    if (!projectId) return;
    await withDb(options, (db) =>
      runTx(db, [STORE_PROJECTS, STORE_BLOBS], 'readwrite', (tx) => {
        const pStore = tx.objectStore(STORE_PROJECTS);
        const bStore = tx.objectStore(STORE_BLOBS);
        pStore.delete(projectId);

        const pAllReq = pStore.getAll();
        pAllReq.onsuccess = (e) => {
          const projects =
            e && e.target && e.target.result !== undefined ? e.target.result : pAllReq.result;
          const stillReferenced = new Set();
          const list = Array.isArray(projects) ? projects : [];
          for (let i = 0; i < list.length; i += 1) {
            const rec = list[i];
            if (!rec || rec.id === projectId) continue;
            if (Array.isArray(rec.assetIds)) {
              rec.assetIds.forEach((id) => stillReferenced.add(id));
            }
            collectReferencedAssetIds(rec.project).forEach((id) => stillReferenced.add(id));
          }

          const useGetAllKeys = typeof bStore.getAllKeys === 'function';
          const bListReq = useGetAllKeys ? bStore.getAllKeys() : bStore.getAll();
          bListReq.onsuccess = (be) => {
            const raw =
              be && be.target && be.target.result !== undefined
                ? be.target.result
                : bListReq.result;
            const keys = useGetAllKeys
              ? Array.isArray(raw)
                ? raw
                : []
              : (Array.isArray(raw) ? raw : []).map((r) => r && r.id).filter(Boolean);
            for (let i = 0; i < keys.length; i += 1) {
              const key = keys[i];
              if (key && !stillReferenced.has(key)) {
                bStore.delete(key);
              }
            }
          };
        };
      })
    );
  }

  // ---------------------------------------------------------------------------
  // .nkvid / .nkvid.json 프로젝트 백업 & 복원
  // ---------------------------------------------------------------------------

  async function packProjectBackup(project, blobMap, options) {
    const opts = options || {};
    const cleanProject = cloneJson(project || {});
    const safeName = safeFilename(cleanProject.name);
    const maxBundleBytes =
      Number.isFinite(opts.maxBundleBytes) && opts.maxBundleBytes >= 0
        ? opts.maxBundleBytes
        : BUNDLE_MAX_BYTES;

    const normalizedBlobs = normalizeBlobMap(blobMap);
    const referencedIds = collectReferencedAssetIds(cleanProject);
    const assetMetaById = new Map();
    if (Array.isArray(cleanProject.assets)) {
      for (let i = 0; i < cleanProject.assets.length; i += 1) {
        const a = cleanProject.assets[i];
        if (a && a.id) assetMetaById.set(a.id, a);
      }
    }

    const orderedIds = referencedIds;
    const packedEntries = [];
    const blobParts = [];
    let totalAssetBytes = 0;

    for (let i = 0; i < orderedIds.length; i += 1) {
      const assetId = orderedIds[i];
      if (!normalizedBlobs.has(assetId)) continue;
      const meta = assetMetaById.get(assetId);
      const rawData = normalizedBlobs.get(assetId);
      const blob = toBlob(rawData, meta && meta.mime);
      const byteLength = getBinaryByteLength(blob);
      totalAssetBytes += byteLength;
      packedEntries.push({
        assetId,
        name: (meta && meta.name) || `${assetId}`,
        mime: blob.type || (meta && meta.mime) || 'application/octet-stream',
        byteLength,
      });
      blobParts.push(blob);
    }

    if (opts.jsonOnly === true || totalAssetBytes > maxBundleBytes) {
      const jsonPayload = {
        format: NKVID_JSON_FORMAT,
        project: cleanProject,
      };
      const warning =
        opts.jsonOnly === true
          ? '원본 미디어를 제외한 경량 프로젝트 백업(.nkvid.json)으로 저장했습니다. 복원 시 원본 미디어 파일을 다시 연결해 주세요.'
          : `미디어 총 용량(${formatBytes(totalAssetBytes)})이 번들 한도(${formatBytes(maxBundleBytes)})를 초과해 경량 프로젝트 파일(.nkvid.json)로 저장했습니다. 복원 시 원본 미디어 파일을 다시 연결해 주세요.`;

      return {
        blob: new Blob([JSON.stringify(jsonPayload, null, 2)], { type: 'application/json' }),
        filename: `${safeName}.nkvid.json`,
        mode: 'json-only',
        warning,
      };
    }

    const manifest = {
      version: 1,
      project: cleanProject,
      entries: packedEntries,
    };
    const metaBytes = new TextEncoder().encode(JSON.stringify(manifest));
    const header = new Uint8Array(8);
    header[0] = NKVID_MAGIC.charCodeAt(0);
    header[1] = NKVID_MAGIC.charCodeAt(1);
    header[2] = NKVID_MAGIC.charCodeAt(2);
    header[3] = NKVID_MAGIC.charCodeAt(3);
    new DataView(header.buffer).setUint32(4, metaBytes.byteLength, false);

    return {
      blob: new Blob([header, metaBytes, ...blobParts], { type: 'application/octet-stream' }),
      filename: `${safeName}.nkvid`,
      mode: 'bundle',
    };
  }

  function computeMissingAssetIds(project, blobsMap) {
    if (!project || !Array.isArray(project.assets)) return [];
    const missing = [];
    const seen = new Set();
    for (let i = 0; i < project.assets.length; i += 1) {
      const asset = project.assets[i];
      if (!asset || typeof asset.id !== 'string' || !asset.id || seen.has(asset.id)) {
        continue;
      }
      seen.add(asset.id);
      if (!blobsMap.has(asset.id)) {
        missing.push(asset.id);
      }
    }
    return missing;
  }

  async function unpackProjectBackup(fileOrBuffer) {
    const bytes = await toUint8Array(fileOrBuffer);
    if (bytes.byteLength === 0) {
      throw new Error('백업 파일이 비어 있습니다.');
    }

    const isNkvidMagic =
      bytes.byteLength >= 4 &&
      bytes[0] === 0x4e &&
      bytes[1] === 0x4b &&
      bytes[2] === 0x56 &&
      bytes[3] === 0x31;

    if (isNkvidMagic) {
      if (bytes.byteLength < 8) {
        throw new Error('손상된 .nkvid 백업 파일입니다. (헤더 길이가 부족합니다)');
      }
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const metaLength = view.getUint32(4, false);
      if (metaLength === 0 || 8 + metaLength > bytes.byteLength) {
        throw new Error('손상된 .nkvid 백업 파일입니다. (메타데이터 길이가 일치하지 않습니다)');
      }

      let metaText;
      try {
        metaText = new TextDecoder('utf-8', { fatal: true }).decode(
          bytes.subarray(8, 8 + metaLength)
        );
      } catch (_) {
        throw new Error('손상된 .nkvid 백업 파일입니다. (메타데이터 문자 인코딩 오류)');
      }

      let meta;
      try {
        meta = JSON.parse(metaText);
      } catch (_) {
        throw new Error('손상된 .nkvid 백업 파일입니다. (메타데이터 JSON 구문 오류)');
      }

      if (
        !meta ||
        typeof meta !== 'object' ||
        !meta.project ||
        typeof meta.project !== 'object' ||
        !Array.isArray(meta.entries)
      ) {
        throw new Error('손상된 .nkvid 백업 파일입니다. (필수 프로젝트 정보가 누락되었습니다)');
      }

      const blobs = new Map();
      let offset = 8 + metaLength;
      for (let i = 0; i < meta.entries.length; i += 1) {
        const entry = meta.entries[i];
        if (
          !entry ||
          typeof entry.assetId !== 'string' ||
          !entry.assetId ||
          !Number.isInteger(entry.byteLength) ||
          entry.byteLength < 0
        ) {
          throw new Error('손상된 .nkvid 백업 파일입니다. (에셋 항목 형식이 올바르지 않습니다)');
        }
        if (offset + entry.byteLength > bytes.byteLength) {
          throw new Error(
            '손상된 .nkvid 백업 파일입니다. (에셋 데이터가 잘려 있거나 크기가 일치하지 않습니다)'
          );
        }
        const chunk = bytes.subarray(offset, offset + entry.byteLength);
        blobs.set(
          entry.assetId,
          new Blob([chunk], { type: entry.mime || 'application/octet-stream' })
        );
        offset += entry.byteLength;
      }

      if (offset !== bytes.byteLength) {
        throw new Error(
          '손상된 .nkvid 백업 파일입니다. (전체 파일 크기가 에셋 정보와 일치하지 않습니다)'
        );
      }

      return {
        project: meta.project,
        blobs,
        missingAssetIds: computeMissingAssetIds(meta.project, blobs),
        mode: 'bundle',
      };
    }

    // 경량 JSON(.nkvid.json) 복원 경로
    let jsonText;
    try {
      jsonText = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch (_) {
      throw new Error('유효한 .nkvid 또는 .nkvid.json 백업 파일이 아닙니다.');
    }

    let parsed;
    try {
      parsed = JSON.parse(jsonText);
    } catch (_) {
      throw new Error('백업 JSON 파일을 해석할 수 없습니다. 파일이 손상되었는지 확인해 주세요.');
    }

    let project = null;
    if (parsed && parsed.format === NKVID_JSON_FORMAT && parsed.project && typeof parsed.project === 'object') {
      project = parsed.project;
    } else if (parsed && typeof parsed === 'object' && parsed.version === 1 && Array.isArray(parsed.clips)) {
      project = parsed;
    } else {
      throw new Error('지원하지 않는 백업 파일 형식입니다. (.nkvid.json 프로젝트 정보가 없습니다)');
    }

    const blobs = new Map();
    return {
      project,
      blobs,
      missingAssetIds: computeMissingAssetIds(project, blobs),
      mode: 'json-only',
    };
  }

  // ---------------------------------------------------------------------------
  // 인증 만료 감지 및 Supabase 게시글 연동
  // ---------------------------------------------------------------------------

  function isAuthExpiredError(err) {
    if (!err || typeof err !== 'object') return false;
    if (err.code === 'AUTH_EXPIRED') return true;
    if (
      err.status === 401 ||
      err.statusCode === 401 ||
      String(err.status) === '401' ||
      String(err.statusCode) === '401'
    ) {
      return true;
    }
    const code = String(err.code || '').toUpperCase();
    if (code === 'PGRST301' || code === 'PGRST302' || code === 'PGRST303' || code === 'INVALID_JWT' || code === 'SESSION_EXPIRED') {
      return true;
    }
    const errorStr = typeof err.error === 'string' ? err.error : '';
    const msg = [err.message, errorStr, err.error_description, err.msg, err.details, err.name]
      .filter(Boolean)
      .join(' ');
    return /jwt\s*expired|invalid\s*jwt|token\s*(has\s*)?expired|auth\s*session\s*(missing|expired)|session\s*(not\s*found|expired)|unauthorized|not\s*authenticated|auth\s*error|AuthSessionMissingError/i.test(
      msg
    );
  }

  function wrapSupabaseError(err, fallbackMsg) {
    if (isAuthExpiredError(err)) {
      const wrapped = new Error(
        '로그인 세션이 만료되었습니다. 현재 편집 상태는 그대로 유지되니 다시 로그인한 뒤 다시 시도해 주세요.'
      );
      wrapped.code = 'AUTH_EXPIRED';
      wrapped.status = 401;
      wrapped.cause = err;
      return wrapped;
    }
    if (err instanceof Error) return err;
    const msg = (err && (err.message || err.error_description || err.msg)) || fallbackMsg;
    const out = new Error(msg || '요청 처리 중 오류가 발생했습니다.');
    if (err && err.code) out.code = err.code;
    return out;
  }

  function isOrderItemVideoUrl(videoUrl) {
    return String(videoUrl || '').trim() === 'ORDER_ITEM';
  }

  function isOrderAllVideoUrl(videoUrl) {
    const s = String(videoUrl || '').trim();
    return s === 'ORDER_ALL' || s.startsWith('ORDER_ALL|');
  }

  function getCategoryPriority(category) {
    const c = String(category || '').trim().toLowerCase();
    if (EVENT_CATEGORIES.has(c)) return 0;
    if (c === 'edu') return 1;
    return 2;
  }

  function mapPostSummary(row) {
    return {
      id: row.id,
      title: row.title || '',
      category: row.category || '',
      thumbnail_url: row.thumbnail_url || '',
      video_url: row.video_url || '',
      isOrderAll: isOrderAllVideoUrl(row.video_url),
    };
  }

  async function runSupabaseAwait(promiseOrThenable, fallbackMsg) {
    try {
      const res = await promiseOrThenable;
      if (res && res.error) {
        throw wrapSupabaseError(res.error, fallbackMsg);
      }
      return res;
    } catch (err) {
      if (err && err.code === 'AUTH_EXPIRED') throw err;
      throw wrapSupabaseError(err, fallbackMsg);
    }
  }

  async function fetchPostByIdRaw(client, postId) {
    let query = client
      .from('total_posts')
      .select('id, title, category, thumbnail_url, video_url, created_at')
      .eq('id', postId);

    if (typeof query.maybeSingle === 'function') {
      query = query.maybeSingle();
    } else if (typeof query.single === 'function') {
      query = query.single();
    }

    const res = await runSupabaseAwait(query, '게시글 정보를 불러오지 못했습니다.');
    const row = Array.isArray(res && res.data) ? res.data[0] : res && res.data;
    return row || null;
  }

  function normalizeCategoryCode(category) {
    const raw = String(category || '').trim();
    if (!raw) return '';
    const lower = raw.toLowerCase();
    if (lower === 'edu') return 'EDU';
    if (EVENT_CATEGORIES.has(lower) || lower === 'notice') return lower;
    return raw;
  }

  async function searchLinkablePosts(sb, queryText, category) {
    const client = getSupabaseClient(sb);
    if (!client || typeof client.from !== 'function') {
      throw new Error('Supabase 클라이언트가 초기화되지 않았습니다.');
    }

    const trimmedQuery = typeof queryText === 'string' ? queryText.trim() : '';
    const trimmedCategory =
      typeof category === 'string' && category.trim() && category.trim().toLowerCase() !== 'all'
        ? category.trim()
        : '';
    const normalizedCategory = normalizeCategoryCode(trimmedCategory);

    let query = client
      .from('total_posts')
      .select('id, title, category, thumbnail_url, video_url, created_at');

    if (typeof query.or === 'function') {
      query = query.or('video_url.is.null,video_url.neq.ORDER_ITEM');
    }
    if (normalizedCategory) {
      if (typeof query.ilike === 'function' && !/[%_]/.test(normalizedCategory)) {
        query = query.ilike('category', normalizedCategory);
      } else if (typeof query.eq === 'function') {
        query = query.eq('category', normalizedCategory);
      }
    }
    if (trimmedQuery && typeof query.ilike === 'function') {
      query = query.ilike('title', `%${trimmedQuery}%`);
    }
    if (typeof query.order === 'function') {
      query = query.order('created_at', { ascending: false });
    }
    if (typeof query.limit === 'function') {
      query = query.limit(100);
    }

    const res = await runSupabaseAwait(query, '게시글 목록을 조회하지 못했습니다.');
    const rows = Array.isArray(res && res.data) ? res.data : [];

    const queryLower = trimmedQuery.toLowerCase();
    const catLower = trimmedCategory.toLowerCase();

    return rows
      .filter((row) => {
        if (!row || isOrderItemVideoUrl(row.video_url)) return false;
        if (catLower && String(row.category || '').trim().toLowerCase() !== catLower) {
          return false;
        }
        if (queryLower && !String(row.title || '').toLowerCase().includes(queryLower)) {
          return false;
        }
        return true;
      })
      .slice()
      .sort((a, b) => {
        const pa = getCategoryPriority(a.category);
        const pb = getCategoryPriority(b.category);
        if (pa !== pb) return pa - pb;
        const ta = Date.parse(a.created_at) || 0;
        const tb = Date.parse(b.created_at) || 0;
        return tb - ta;
      })
      .map(mapPostSummary);
  }

  async function loadLinkablePostById(sb, postId) {
    const client = getSupabaseClient(sb);
    if (!client || typeof client.from !== 'function') {
      throw new Error('Supabase 클라이언트가 초기화되지 않았습니다.');
    }
    if (postId === null || postId === undefined || String(postId).trim() === '') {
      return null;
    }

    const row = await fetchPostByIdRaw(client, postId);
    if (!row || isOrderItemVideoUrl(row.video_url)) {
      return null;
    }
    return mapPostSummary(row);
  }

  async function publishThumbnailToPost(sb, postId, webpBlob, options) {
    const opts = options || {};
    const client = getSupabaseClient(sb);
    if (!client || typeof client.from !== 'function' || !client.storage) {
      throw new Error('Supabase 클라이언트 또는 스토리지를 사용할 수 없습니다.');
    }
    if (postId === null || postId === undefined || String(postId).trim() === '') {
      throw new Error('대상 게시글 ID가 필요합니다.');
    }
    if (!webpBlob) {
      throw new Error('업로드할 썸네일 이미지가 필요합니다.');
    }

    const post = await fetchPostByIdRaw(client, postId);
    if (!post) {
      throw new Error('대상 게시글을 찾을 수 없습니다.');
    }
    if (isOrderItemVideoUrl(post.video_url)) {
      throw new Error('발주 전용 게시글(ORDER_ITEM)의 썸네일은 수정할 수 없습니다.');
    }

    const oldThumbnailUrl = typeof post.thumbnail_url === 'string' ? post.thumbnail_url.trim() : '';
    const ts = Number.isFinite(opts.timestamp) ? opts.timestamp : Date.now();
    const safePostId = String(postId).replace(/[^A-Za-z0-9_-]/g, '');
    const objectPath = `vid_thumb_${safePostId}_${ts}.webp`;

    const bucket = client.storage.from('images');
    const uploadRes = await runSupabaseAwait(
      bucket.upload(objectPath, webpBlob, { contentType: 'image/webp', upsert: false }),
      '썸네일 이미지를 스토리지에 업로드하지 못했습니다.'
    );
    const uploadedPath = (uploadRes && uploadRes.data && uploadRes.data.path) || objectPath;

    let publicUrl = '';
    try {
      const pubRes = bucket.getPublicUrl(uploadedPath);
      publicUrl = pubRes && pubRes.data ? pubRes.data.publicUrl : '';
      if (!publicUrl) {
        throw new Error('업로드된 썸네일의 공개 URL을 가져오지 못했습니다.');
      }

      await runSupabaseAwait(
        client.from('total_posts').update({ thumbnail_url: publicUrl }).eq('id', postId),
        '게시글 썸네일 주소를 저장하지 못했습니다.'
      );
    } catch (err) {
      if (uploadedPath && typeof bucket.remove === 'function') {
        try {
          await bucket.remove([uploadedPath]);
        } catch (_) {
          // 롤백 삭제 실패로 원래 오류를 덮어쓰지 않음
        }
      }
      throw err;
    }

    let cleanedOldPaths = [];
    if (
      oldThumbnailUrl &&
      oldThumbnailUrl !== publicUrl &&
      SUPABASE_IMAGES_PUBLIC_RE.test(oldThumbnailUrl)
    ) {
      const cleanupFn = getCleanupFn(opts);
      if (cleanupFn) {
        try {
          const cleanRes = await cleanupFn(client, [oldThumbnailUrl]);
          if (cleanRes && Array.isArray(cleanRes.deleted)) {
            cleanedOldPaths = cleanRes.deleted.slice();
          }
        } catch (_) {
          // 썸네일 DB 갱신은 이미 완료되었으므로 구 이미지 정리 실패는 비치명적으로 무시
        }
      }
    }

    return {
      publicUrl,
      path: uploadedPath,
      cleanedOldPaths,
    };
  }

  async function saveYoutubeUrlToPost(sb, postId, youtubeUrl, options) {
    const client = getSupabaseClient(sb);
    if (!client || typeof client.from !== 'function') {
      throw new Error('Supabase 클라이언트가 초기화되지 않았습니다.');
    }
    if (postId === null || postId === undefined || String(postId).trim() === '') {
      throw new Error('대상 게시글 ID가 필요합니다.');
    }

    const stateApi = getStateApi(options);
    if (!stateApi || typeof stateApi.mergePostVideoUrl !== 'function') {
      throw new Error('유튜브 URL 검증 모듈(NKVideoState)을 찾을 수 없습니다.');
    }

    const post = await fetchPostByIdRaw(client, postId);
    if (!post) {
      throw new Error('대상 게시글을 찾을 수 없습니다.');
    }

    const merged = stateApi.mergePostVideoUrl(post.video_url, youtubeUrl);
    if (!merged || !merged.ok) {
      throw new Error((merged && merged.reason) || '유효한 유튜브 영상 주소를 입력해 주세요.');
    }

    await runSupabaseAwait(
      client.from('total_posts').update({ video_url: merged.value }).eq('id', postId),
      '게시글 유튜브 주소를 저장하지 못했습니다.'
    );

    return {
      videoUrl: merged.value,
    };
  }

  return {
    DB_NAME,
    BUNDLE_MAX_BYTES,
    openDb,
    saveProjectDraft,
    listProjectDrafts,
    loadProjectDraft,
    deleteProjectDraft,
    packProjectBackup,
    unpackProjectBackup,
    searchLinkablePosts,
    loadLinkablePostById,
    publishThumbnailToPost,
    saveYoutubeUrlToPost,
    isAuthExpiredError,
  };
});

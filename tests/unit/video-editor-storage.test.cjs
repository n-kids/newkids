'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const stateApi = require('../../video-editor-state.js');
const storageApi = require('../../video-editor-storage.js');

const {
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
} = storageApi;

/**
 * 테스트용 표준 호환 인메모리 IndexedDB 모의 구현
 */
function createMockIndexedDB() {
  const storesData = new Map();

  function makeReq() {
    return {
      result: undefined,
      error: null,
      onsuccess: null,
      onerror: null,
      onupgradeneeded: null,
      onblocked: null,
    };
  }

  function makeObjectStore(name, txState) {
    if (!storesData.has(name)) {
      storesData.set(name, new Map());
    }
    const map = storesData.get(name);

    function assertTxActive() {
      if (txState && !txState.active) {
        const err = new Error('The transaction has finished (TransactionInactiveError).');
        err.name = 'TransactionInactiveError';
        throw err;
      }
    }

    function scheduleOp(fn) {
      assertTxActive();
      const req = makeReq();
      if (txState) txState.pending += 1;
      queueMicrotask(() => {
        if (txState) txState.active = true;
        try {
          fn(req);
          if (typeof req.onsuccess === 'function') req.onsuccess({ target: req });
        } finally {
          if (txState) {
            txState.active = false;
            txState.pending -= 1;
            if (txState.pending === 0 && typeof txState.finish === 'function') {
              txState.finish();
            }
          }
        }
      });
      return req;
    }

    return {
      createIndex() {
        return {};
      },
      put(value) {
        return scheduleOp((req) => {
          map.set(value.id, value);
          req.result = value.id;
        });
      },
      get(key) {
        return scheduleOp((req) => {
          req.result = map.has(key) ? map.get(key) : undefined;
        });
      },
      delete(key) {
        return scheduleOp((req) => {
          map.delete(key);
          req.result = undefined;
        });
      },
      getAll() {
        return scheduleOp((req) => {
          req.result = Array.from(map.values());
        });
      },
      getAllKeys() {
        return scheduleOp((req) => {
          req.result = Array.from(map.keys());
        });
      },
    };
  }

  const db = {
    objectStoreNames: {
      contains(name) {
        return storesData.has(name);
      },
    },
    createObjectStore(name) {
      if (!storesData.has(name)) {
        storesData.set(name, new Map());
      }
      return makeObjectStore(name, null);
    },
    transaction(storeNames) {
      const names = Array.isArray(storeNames) ? storeNames : [storeNames];
      const txState = {
        active: true,
        pending: 0,
        finished: false,
        finish() {
          if (this.finished) return;
          this.finished = true;
          setTimeout(() => {
            if (typeof tx.oncomplete === 'function') tx.oncomplete({ target: tx });
          }, 0);
        },
      };
      // 현재 동기 턴이 끝나면 active=false로 전환해 비동기 .then() 후속 요청 차단
      queueMicrotask(() => {
        if (txState.pending === 0) {
          txState.active = false;
          txState.finish();
        } else {
          txState.active = false;
        }
      });
      const tx = {
        error: null,
        oncomplete: null,
        onerror: null,
        onabort: null,
        objectStore(name) {
          if (!names.includes(name)) {
            throw new Error(`Store ${name} not in transaction`);
          }
          return makeObjectStore(name, txState);
        },
      };
      return tx;
    },
    close() {},
  };

  return {
    storesData,
    indexedDB: {
      open() {
        const req = makeReq();
        queueMicrotask(() => {
          req.result = db;
          if (typeof req.onupgradeneeded === 'function') {
            req.onupgradeneeded({ target: req });
          }
          if (typeof req.onsuccess === 'function') {
            req.onsuccess({ target: req });
          }
        });
        return req;
      },
    },
  };
}

/**
 * 테스트용 Supabase 모의 클라이언트
 */
function createMockSupabase(initialPosts = [], overrides = {}) {
  const posts = initialPosts.map((p) => ({ ...p }));
  const uploads = [];
  const updates = [];
  const removed = [];

  const client = {
    _uploads: uploads,
    _updates: updates,
    _removed: removed,
    _posts: posts,
    from(table) {
      assert.equal(table, 'total_posts');
      const state = {
        filters: [],
        ilikes: [],
        eqFilters: [],
        updatePayload: null,
        singleMode: false,
      };
      const builder = {
        select() {
          return builder;
        },
        neq(col, val) {
          state.filters.push((row) => row[col] !== val);
          return builder;
        },
        or() {
          return builder;
        },
        eq(col, val) {
          state.eqFilters.push([col, val]);
          return builder;
        },
        ilike(col, pattern) {
          const needle = String(pattern || '').replace(/%/g, '').toLowerCase();
          state.ilikes.push((row) => String(row[col] || '').toLowerCase().includes(needle));
          return builder;
        },
        order() {
          return builder;
        },
        limit() {
          return builder;
        },
        maybeSingle() {
          state.singleMode = true;
          return builder.then((r) => r);
        },
        single() {
          state.singleMode = true;
          return builder.then((r) => r);
        },
        update(payload) {
          state.updatePayload = payload;
          return builder;
        },
        then(resolve, reject) {
          return Promise.resolve().then(() => {
            if (typeof overrides.onQuery === 'function') {
              const custom = overrides.onQuery(state);
              if (custom) return custom;
            }
            if (state.updatePayload) {
              updates.push({ eqFilters: [...state.eqFilters], payload: { ...state.updatePayload } });
              const target = posts.find((p) =>
                state.eqFilters.every(([col, val]) => String(p[col]) === String(val))
              );
              if (target) {
                Object.assign(target, state.updatePayload);
              }
              return { data: target ? [target] : [], error: null };
            }
            let rows = posts.filter((row) =>
              state.eqFilters.every(([col, val]) => String(row[col]) === String(val))
            );
            for (const fn of state.filters) rows = rows.filter(fn);
            for (const fn of state.ilikes) rows = rows.filter(fn);
            if (state.singleMode) {
              return { data: rows[0] || null, error: null };
            }
            return { data: rows, error: null };
          }).then(resolve, reject);
        },
      };
      return builder;
    },
    storage: {
      from(bucket) {
        assert.equal(bucket, 'images');
        return {
          async upload(path, file, opts) {
            if (typeof overrides.onUpload === 'function') {
              const custom = await overrides.onUpload(path, file, opts);
              if (custom) return custom;
            }
            uploads.push({ path, file, opts });
            return { data: { path }, error: null };
          },
          getPublicUrl(path) {
            if (typeof overrides.onGetPublicUrl === 'function') {
              return overrides.onGetPublicUrl(path);
            }
            return {
              data: {
                publicUrl: `https://jmdyqdckclgfyimqpqce.supabase.co/storage/v1/object/public/images/${path}`,
              },
            };
          },
          async remove(paths) {
            const list = Array.isArray(paths) ? paths : [paths];
            if (typeof overrides.onRemove === 'function') {
              const custom = await overrides.onRemove(list);
              if (custom) return custom;
            }
            removed.push(...list);
            return { data: list.map((name) => ({ name })), error: null };
          },
        };
      },
    },
  };

  return client;
}

test('상수 검증: DB_NAME 및 BUNDLE_MAX_BYTES(150MB)', () => {
  assert.equal(DB_NAME, 'nk_video_editor_db_v1');
  assert.equal(BUNDLE_MAX_BYTES, 150 * 1024 * 1024);
});

test('packProjectBackup & unpackProjectBackup: 바이너리 .nkvid 번들 패킹 후 모든 Blob 바이트 100% 복원', async () => {
  const bytesA = new Uint8Array([1, 2, 3, 4, 255, 0, 127, 88]);
  const bytesB = new Uint8Array([0x49, 0x44, 0x33, 0x04, 0xaa, 0xbb, 0xcc]);
  const blobA = new Blob([bytesA], { type: 'video/mp4' });
  const blobB = new Blob([bytesB], { type: 'image/png' });

  const project = stateApi.createEmptyProject({
    id: 'proj_test_bundle',
    name: '원어민 행사 / 2026 봄!',
    assets: [
      { id: 'ast_1', name: 'clip1.mp4', kind: 'video', mime: 'video/mp4', size: bytesA.byteLength },
      { id: 'ast_2', name: 'slide.png', kind: 'image', mime: 'image/png', size: bytesB.byteLength },
    ],
    clips: [
      { id: 'clp_1', assetId: 'ast_1', kind: 'video', trimStart: 0, trimEnd: 3, duration: 3, speed: 1 },
    ],
  });

  const blobMap = new Map([
    ['ast_1', blobA],
    ['ast_2', blobB],
  ]);

  const packed = await packProjectBackup(project, blobMap);
  assert.equal(packed.mode, 'bundle');
  assert.ok(packed.filename.endsWith('.nkvid'));
  assert.ok(packed.blob instanceof Blob);

  // NKV1 매직 헤더 및 Uint32BE 길이 확인
  const packedBuf = new Uint8Array(await packed.blob.arrayBuffer());
  assert.equal(String.fromCharCode(packedBuf[0], packedBuf[1], packedBuf[2], packedBuf[3]), 'NKV1');

  const unpacked = await unpackProjectBackup(packed.blob);
  assert.equal(unpacked.mode, 'bundle');
  assert.deepEqual(unpacked.missingAssetIds, []);
  assert.equal(unpacked.project.id, 'proj_test_bundle');
  assert.equal(unpacked.project.name, '원어민 행사 / 2026 봄!');
  assert.equal(unpacked.blobs.size, 2);

  const restoredA = new Uint8Array(await unpacked.blobs.get('ast_1').arrayBuffer());
  const restoredB = new Uint8Array(await unpacked.blobs.get('ast_2').arrayBuffer());
  assert.deepEqual(restoredA, bytesA);
  assert.deepEqual(restoredB, bytesB);
  assert.equal(unpacked.blobs.get('ast_1').type, 'video/mp4');
  assert.equal(unpacked.blobs.get('ast_2').type, 'image/png');
});

test('packProjectBackup & unpackProjectBackup: maxBundleBytes 초과 시 .nkvid.json 경량 폴백 및 missingAssetIds 반환', async () => {
  const bigBytes = new Uint8Array(1024).fill(7);
  const blob1 = new Blob([bigBytes], { type: 'video/mp4' });
  const project = stateApi.createEmptyProject({
    id: 'proj_big',
    name: '대용량 프로젝트',
    assets: [
      { id: 'ast_big_1', name: 'big.mp4', kind: 'video', mime: 'video/mp4', size: 1024 },
      { id: 'ast_big_2', name: 'photo.jpg', kind: 'image', mime: 'image/jpeg', size: 500 },
    ],
  });

  const packed = await packProjectBackup(
    project,
    new Map([['ast_big_1', blob1]]),
    { maxBundleBytes: 512 }
  );

  assert.equal(packed.mode, 'json-only');
  assert.ok(packed.filename.endsWith('.nkvid.json'));
  assert.equal(typeof packed.warning, 'string');
  assert.ok(packed.warning.length > 0);

  const jsonParsed = JSON.parse(await packed.blob.text());
  assert.equal(jsonParsed.format, 'nkvid-json-v1');

  const unpacked = await unpackProjectBackup(packed.blob);
  assert.equal(unpacked.mode, 'json-only');
  assert.equal(unpacked.blobs.size, 0);
  assert.deepEqual(unpacked.missingAssetIds, ['ast_big_1', 'ast_big_2']);
  assert.equal(unpacked.project.id, 'proj_big');
});

test('unpackProjectBackup: 손상된 NKV1 바이너리 입력 시 명확한 한글 오류 throw', async () => {
  // 1) 헤더 길이 부족
  await assert.rejects(
    () => unpackProjectBackup(new Uint8Array([0x4e, 0x4b, 0x56, 0x31, 0x00, 0x01])),
    /손상된 \.nkvid/
  );

  // 2) 메타데이터 길이 불일치 (실제보다 큰 Uint32BE 길이)
  const badLen = new Uint8Array(12);
  badLen.set([0x4e, 0x4b, 0x56, 0x31], 0);
  new DataView(badLen.buffer).setUint32(4, 9999, false);
  await assert.rejects(() => unpackProjectBackup(badLen), /손상된 \.nkvid/);

  // 3) 에셋 청크 잘림
  const metaBytes = new TextEncoder().encode(
    JSON.stringify({
      version: 1,
      project: stateApi.createEmptyProject({ id: 'p1' }),
      entries: [{ assetId: 'ast_1', name: 'a.mp4', mime: 'video/mp4', byteLength: 100 }],
    })
  );
  const truncated = new Uint8Array(8 + metaBytes.byteLength + 10);
  truncated.set([0x4e, 0x4b, 0x56, 0x31], 0);
  new DataView(truncated.buffer).setUint32(4, metaBytes.byteLength, false);
  truncated.set(metaBytes, 8);
  await assert.rejects(() => unpackProjectBackup(truncated), /손상된 \.nkvid/);
});

test('IndexedDB 임시저장: save / list(최신순) / load / delete(고아 Blob 정리, 공용 Blob 보존)', async () => {
  const { indexedDB, storesData } = createMockIndexedDB();
  const db = await openDb(indexedDB);
  assert.ok(db.objectStoreNames.contains('projects'));
  assert.ok(db.objectStoreNames.contains('blobs'));

  const sharedBlob = new Blob([new Uint8Array([10, 20, 30])], { type: 'video/mp4' });
  const uniqueBlob = new Blob([new Uint8Array([40, 50, 60])], { type: 'image/png' });
  const unusedBlob = new Blob([new Uint8Array([99])], { type: 'image/png' });

  const proj1 = stateApi.createEmptyProject({
    id: 'proj_old',
    name: '이전 초안',
    linkedPost: { id: 10, title: '가을 체험 행사' },
    assets: [
      { id: 'ast_shared', name: 'shared.mp4', kind: 'video' },
      { id: 'ast_unique', name: 'unique.png', kind: 'image' },
    ],
    clips: [{ id: 'c1', assetId: 'ast_shared', kind: 'video', trimStart: 0, trimEnd: 3 }],
  });

  const proj2 = stateApi.createEmptyProject({
    id: 'proj_new',
    name: '최신 초안',
    settings: { aspect: '9:16', width: 1080, height: 1920, fps: 30, quality: '1080p' },
    assets: [{ id: 'ast_shared', name: 'shared.mp4', kind: 'video' }],
    clips: [
      { id: 'c2', assetId: 'ast_shared', kind: 'video', trimStart: 0, trimEnd: 4 },
      { id: 'c3', assetId: 'ast_shared', kind: 'video', trimStart: 4, trimEnd: 6 },
    ],
  });

  const save1 = await saveProjectDraft(
    proj1,
    new Map([
      ['ast_shared', sharedBlob],
      ['ast_unique', uniqueBlob],
      ['ast_unused', unusedBlob],
    ]),
    { indexedDB, updatedAt: '2026-12-30T10:00:00.000Z' }
  );
  assert.equal(save1.id, 'proj_old');
  assert.equal(save1.blobCount, 2);
  assert.equal(storesData.get('blobs').has('ast_unused'), false);

  await saveProjectDraft(
    proj2,
    new Map([['ast_shared', sharedBlob]]),
    { indexedDB, updatedAt: '2026-12-31T10:00:00.000Z' }
  );

  const list = await listProjectDrafts({ indexedDB });
  assert.equal(list.length, 2);
  assert.equal(list[0].id, 'proj_new');
  assert.equal(list[0].aspect, '9:16');
  assert.equal(list[0].clipCount, 2);
  assert.equal(list[1].id, 'proj_old');
  assert.equal(list[1].linkedPostTitle, '가을 체험 행사');

  const loaded = await loadProjectDraft('proj_old', { indexedDB });
  assert.equal(loaded.project.id, 'proj_old');
  assert.equal(loaded.blobs.size, 2);
  assert.deepEqual(new Uint8Array(await loaded.blobs.get('ast_unique').arrayBuffer()), new Uint8Array([40, 50, 60]));

  assert.equal(await loadProjectDraft('proj_missing', { indexedDB }), null);

  // proj_old 삭제 시 proj_new가 쓰지 않는 ast_unique만 삭제되고 ast_shared는 보존
  await deleteProjectDraft('proj_old', { indexedDB });
  assert.equal(storesData.get('blobs').has('ast_unique'), false);
  assert.equal(storesData.get('blobs').has('ast_shared'), true);
});

test('searchLinkablePosts / loadLinkablePostById / saveYoutubeUrlToPost: ORDER_ITEM 차단 및 ORDER_ALL| 접두사 보존', async () => {
  const sb = createMockSupabase([
    {
      id: 1,
      title: '발주 전용 교재 아이템',
      category: 'EDU',
      thumbnail_url: '',
      video_url: 'ORDER_ITEM',
      created_at: '2026-12-31T01:00:00Z',
    },
    {
      id: 2,
      title: '원어민 마술 체험',
      category: 'culture',
      thumbnail_url: 'https://example.com/c.webp',
      video_url: null,
      created_at: '2026-12-29T01:00:00Z',
    },
    {
      id: 3,
      title: '파닉스 점프 교재',
      category: 'EDU',
      thumbnail_url: '',
      video_url: 'ORDER_ALL|https://youtu.be/old11111111',
      created_at: '2026-12-30T01:00:00Z',
    },
    {
      id: 4,
      title: '공지사항 안내',
      category: 'notice',
      thumbnail_url: '',
      video_url: '',
      created_at: '2026-12-31T05:00:00Z',
    },
  ]);

  // 전체 조회 시 ORDER_ITEM 제외 + 행사 -> 교재 -> 기타 우선 정렬
  const all = await searchLinkablePosts(sb);
  assert.deepEqual(
    all.map((p) => p.id),
    [2, 3, 4]
  );
  assert.equal(all[1].isOrderAll, true);
  assert.equal(all[0].isOrderAll, false);

  // 검색어 + 카테고리 필터
  const filtered = await searchLinkablePosts(sb, '파닉스', 'EDU');
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].id, 3);

  // loadLinkablePostById: ORDER_ITEM 차단(null)
  assert.equal(await loadLinkablePostById(sb, 1), null);
  const post3 = await loadLinkablePostById(sb, 3);
  assert.equal(post3.id, 3);
  assert.equal(post3.isOrderAll, true);

  // ORDER_ITEM 직접 저장 시 에러 throw
  await assert.rejects(
    () => saveYoutubeUrlToPost(sb, 1, 'https://youtu.be/newId123456'),
    /발주 전용/
  );

  // 비유튜브 URL 차단
  await assert.rejects(
    () => saveYoutubeUrlToPost(sb, 3, 'https://vimeo.com/123456789'),
    /유효한 유튜브/
  );
  assert.equal(sb._updates.length, 0);

  // ORDER_ALL| 접두사 보존 저장
  const saved = await saveYoutubeUrlToPost(sb, 3, 'https://youtu.be/newId123456');
  assert.equal(saved.videoUrl, 'ORDER_ALL|https://www.youtube.com/watch?v=newId123456');
  assert.equal(sb._updates.length, 1);
  assert.deepEqual(sb._updates[0].payload, {
    video_url: 'ORDER_ALL|https://www.youtube.com/watch?v=newId123456',
  });
});

test('publishThumbnailToPost: images 버킷 업로드, total_posts 갱신, 이전 Supabase URL만 cleanupCandidates 호출', async () => {
  const supabaseOldUrl =
    'https://jmdyqdckclgfyimqpqce.supabase.co/storage/v1/object/public/images/old_thumb_10.webp';
  const youtubeOldUrl = 'https://youtu.be/oldVideo1234';

  const sb = createMockSupabase([
    { id: 10, title: '행사 글', category: 'culture', thumbnail_url: supabaseOldUrl, video_url: '' },
    { id: 11, title: '유튜브 썸네일 글', category: 'play', thumbnail_url: youtubeOldUrl, video_url: '' },
    { id: 12, title: '발주 아이템', category: 'EDU', thumbnail_url: '', video_url: 'ORDER_ITEM' },
  ]);

  const cleanupCalls = [];
  const cleanupCandidates = async (_sb, paths) => {
    cleanupCalls.push(paths);
    return { deleted: ['old_thumb_10.webp'], skippedCount: 0, error: null };
  };

  const webpBlob = new Blob([new Uint8Array([0x52, 0x49, 0x46, 0x46])], { type: 'image/webp' });

  // 1) 이전 썸네일이 Supabase images URL인 경우 -> cleanupCandidates 호출
  const res10 = await publishThumbnailToPost(sb, 10, webpBlob, {
    cleanupCandidates,
    timestamp: 1700000000000,
  });
  assert.equal(res10.path, 'vid_thumb_10_1700000000000.webp');
  assert.match(res10.publicUrl, /\/images\/vid_thumb_10_1700000000000\.webp$/);
  assert.deepEqual(res10.cleanedOldPaths, ['old_thumb_10.webp']);
  assert.equal(cleanupCalls.length, 1);
  assert.deepEqual(cleanupCalls[0], [supabaseOldUrl]);
  assert.equal(sb._uploads[0].opts.contentType, 'image/webp');
  assert.equal(sb._posts.find((p) => p.id === 10).thumbnail_url, res10.publicUrl);

  // 2) 이전 썸네일이 유튜브 URL인 경우 -> cleanupCandidates 미호출
  const res11 = await publishThumbnailToPost(sb, 11, webpBlob, {
    cleanupCandidates,
    timestamp: 1700000001000,
  });
  assert.equal(res11.path, 'vid_thumb_11_1700000001000.webp');
  assert.deepEqual(res11.cleanedOldPaths, []);
  assert.equal(cleanupCalls.length, 1);

  // 3) ORDER_ITEM 차단
  await assert.rejects(
    () => publishThumbnailToPost(sb, 12, webpBlob, { cleanupCandidates }),
    /발주 전용/
  );
});

test('isAuthExpiredError & 세션 만료(401 / JWT expired) 시 code === AUTH_EXPIRED 반환 및 로컬 상태 보존', async () => {
  assert.equal(isAuthExpiredError({ status: 401, message: 'Unauthorized' }), true);
  assert.equal(isAuthExpiredError({ message: 'JWT expired' }), true);
  assert.equal(isAuthExpiredError({ code: 'PGRST301', message: 'Invalid JWT' }), true);
  assert.equal(isAuthExpiredError({ message: 'Network timeout' }), false);

  const expiredSb = createMockSupabase(
    [{ id: 20, title: '테스트', category: 'culture', thumbnail_url: '', video_url: '' }],
    {
      onQuery() {
        return { data: null, error: { status: 401, message: 'JWT expired' } };
      },
    }
  );

  await assert.rejects(
    () => searchLinkablePosts(expiredSb),
    (err) => err && err.code === 'AUTH_EXPIRED'
  );

  await assert.rejects(
    () => saveYoutubeUrlToPost(expiredSb, 20, 'https://youtu.be/newId123456'),
    (err) => err && err.code === 'AUTH_EXPIRED'
  );

  const uploadExpiredSb = createMockSupabase(
    [{ id: 20, title: '테스트', category: 'culture', thumbnail_url: '', video_url: '' }],
    {
      onUpload() {
        return { data: null, error: { statusCode: 401, message: 'Auth session missing!' } };
      },
    }
  );

  const webpBlob = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/webp' });
  await assert.rejects(
    () => publishThumbnailToPost(uploadExpiredSb, 20, webpBlob),
    (err) => err && err.code === 'AUTH_EXPIRED'
  );
});

test('회귀(Fix Round 1 - #2): 에셋 0개인 프로젝트에 잔여 blobMap 전달 시 저장 및 .nkvid 패킹 Blob 0건 유지', async () => {
  const { indexedDB, storesData } = createMockIndexedDB();
  const leftoverBlob = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'video/mp4' });
  const emptyProject = stateApi.createEmptyProject({
    id: 'proj_no_assets',
    name: '에셋 없는 프로젝트',
    assets: [],
    clips: [],
    audioTracks: [],
  });
  const leftoverMap = new Map([['ast_deleted', leftoverBlob]]);

  const saveRes = await saveProjectDraft(emptyProject, leftoverMap, { indexedDB });
  assert.equal(saveRes.blobCount, 0);
  assert.equal(storesData.get('blobs').size, 0);

  const packed = await packProjectBackup(emptyProject, leftoverMap);
  assert.equal(packed.mode, 'bundle');
  const unpacked = await unpackProjectBackup(packed.blob);
  assert.equal(unpacked.blobs.size, 0);
  assert.deepEqual(unpacked.missingAssetIds, []);
});

test('회귀(Fix Round 1 - #3): Storage 문자열 statusCode "401" 및 err.error 문자열 감지', async () => {
  assert.equal(
    isAuthExpiredError({ statusCode: '401', error: 'Unauthorized', message: 'failed' }),
    true
  );
  assert.equal(isAuthExpiredError({ error: 'Unauthorized', message: 'failed' }), true);

  const storageStr401Sb = createMockSupabase(
    [{ id: 30, title: '테스트', category: 'culture', thumbnail_url: '', video_url: '' }],
    {
      onUpload() {
        return {
          data: null,
          error: { statusCode: '401', error: 'Unauthorized', message: 'failed' },
        };
      },
    }
  );

  const webpBlob = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/webp' });
  await assert.rejects(
    () => publishThumbnailToPost(storageStr401Sb, 30, webpBlob),
    (err) => err && err.code === 'AUTH_EXPIRED'
  );
});

test('회귀(Fix Round 1 - #4): searchLinkablePosts 카테고리 소문자 "edu" 전달 시 서버 쿼리 및 결과 대소문자 일관성', async () => {
  // 1) ilike 없이 대소문자 엄격 비교 eq만 지원하는 모의 Supabase에서도 'edu' -> 'EDU' 정규화 조회 성공
  const eduRows = [
    { id: 101, title: '파닉스 1권', category: 'EDU', thumbnail_url: '', video_url: '' },
    { id: 102, title: '봄 원어민 행사', category: 'culture', thumbnail_url: '', video_url: '' },
  ];
  let capturedEqVal = null;
  const strictEqSb = {
    from() {
      const state = { eqVal: null };
      const b = {
        select() { return b; },
        or() { return b; },
        eq(col, val) {
          if (col === 'category') {
            state.eqVal = val;
            capturedEqVal = val;
          }
          return b;
        },
        order() { return b; },
        limit() { return b; },
        then(resolve, reject) {
          return Promise.resolve({
            data: eduRows.filter((r) => !state.eqVal || r.category === state.eqVal),
            error: null,
          }).then(resolve, reject);
        },
      };
      return b;
    },
  };

  const resStrict = await searchLinkablePosts(strictEqSb, '', 'edu');
  assert.equal(capturedEqVal, 'EDU');
  assert.deepEqual(
    resStrict.map((p) => p.id),
    [101]
  );

  // 2) ilike 지원 모의 Supabase에서도 'edu' 검색 시 'EDU' 게시글 반환
  const normalSb = createMockSupabase(eduRows);
  const resNormal = await searchLinkablePosts(normalSb, '', 'edu');
  assert.deepEqual(
    resNormal.map((p) => p.id),
    [101]
  );
});

test('회귀(Final Fix - #4): publishThumbnailToPost DB 업데이트/URL 조회 실패 시 업로드 WebP 롤백 삭제 및 원래 오류 보존', async () => {
  const webpBlob = new Blob([new Uint8Array([0x52, 0x49, 0x46, 0x46])], { type: 'image/webp' });

  // 1) 비인증 DB update 실패 -> 업로드한 WebP 경로 remove 롤백 호출
  const dbFailSb = createMockSupabase(
    [{ id: 41, title: '롤백 테스트', category: 'culture', thumbnail_url: '', video_url: '' }],
    {
      onQuery(state) {
        if (state.updatePayload) {
          return { data: null, error: { message: 'DB update constraint failed' } };
        }
        return null;
      },
    }
  );

  await assert.rejects(
    () => publishThumbnailToPost(dbFailSb, 41, webpBlob, { timestamp: 1700000004100 }),
    /DB update constraint failed/
  );
  assert.equal(dbFailSb._uploads.length, 1);
  assert.deepEqual(dbFailSb._removed, ['vid_thumb_41_1700000004100.webp']);

  // 2) 롤백 remove() 자체도 실패하더라도 원래 DB 오류를 마스킹하지 않음
  let removeCalledWith = null;
  const doubleFailSb = createMockSupabase(
    [{ id: 42, title: '이중 실패 테스트', category: 'culture', thumbnail_url: '', video_url: '' }],
    {
      onQuery(state) {
        if (state.updatePayload) {
          return { data: null, error: { message: 'original db failure' } };
        }
        return null;
      },
      async onRemove(paths) {
        removeCalledWith = paths;
        throw new Error('storage remove failed');
      },
    }
  );

  await assert.rejects(
    () => publishThumbnailToPost(doubleFailSb, 42, webpBlob, { timestamp: 1700000004200 }),
    /original db failure/
  );
  assert.deepEqual(removeCalledWith, ['vid_thumb_42_1700000004200.webp']);

  // 3) getPublicUrl 누락 시에도 업로드된 WebP 경로 remove 롤백 호출
  const noUrlSb = createMockSupabase(
    [{ id: 43, title: 'URL 누락 테스트', category: 'culture', thumbnail_url: '', video_url: '' }],
    {
      onGetPublicUrl() {
        return { data: { publicUrl: '' } };
      },
    }
  );

  await assert.rejects(
    () => publishThumbnailToPost(noUrlSb, 43, webpBlob, { timestamp: 1700000004300 }),
    /공개 URL/
  );
  assert.deepEqual(noUrlSb._removed, ['vid_thumb_43_1700000004300.webp']);
});

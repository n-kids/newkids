(function (global) {
  'use strict';

  const BUCKET = 'images';
  const BATCH_SIZE = 50;
  const PROTECTED_PATHS = new Set([
    'funzy_1796780378488_b1.jpg',
    'funzy_1796780378488_b2.jpg',
    'ev_video_funzy_1796780378488.mp4'
  ]);

  function unescapeHtml(str) {
    return String(str || '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&#x27;/g, "'")
      .replace(/&#32;/g, ' ');
  }

  function safeDecode(str) {
    try { return decodeURIComponent(str); } catch (_) { return str; }
  }

  function normalizeObjectPath(raw) {
    if (!raw || typeof raw !== 'string') return '';
    let p = unescapeHtml(raw).trim();
    p = p.split('@@')[0].split('||')[0].split('?')[0].split('#')[0];
    p = p.replace(/["'<>\\]+$/g, '').trim();
    p = safeDecode(p);
    p = p.replace(/^\/+/, '');
    if (!p || p.includes('..') || p.includes('*') || p.includes('%')) return '';
    return p;
  }

  function extractPaths(value, outSet) {
    const out = outSet || new Set();
    if (value == null) return Array.from(out);
    if (Array.isArray(value)) {
      value.forEach((v) => extractPaths(v, out));
      return Array.from(out);
    }
    if (typeof value === 'object') {
      Object.values(value).forEach((v) => extractPaths(v, out));
      return Array.from(out);
    }
    const text = unescapeHtml(String(value));
    const re = /\/storage\/v1\/(?:object|render\/image)\/public\/images\/([^"'\\<>?#@|\r\n]+)/g;
    let m;
    while ((m = re.exec(text)) !== null) {
      const path = normalizeObjectPath(m[1]);
      if (path) out.add(path);
    }
    return Array.from(out);
  }

  function extractPathsFromPost(post) {
    if (!post || typeof post !== 'object') return [];
    const out = new Set();
    extractPaths(post.image_url, out);
    extractPaths(post.thumbnail_url, out);
    extractPaths(post.video_url, out);
    extractPaths(post.link_url, out);
    extractPaths(post.content, out);
    return Array.from(out);
  }

  function extractPathsFromCategory(cat) {
    if (!cat || typeof cat !== 'object') return [];
    const out = new Set();
    extractPaths(cat.hero_image, out);
    extractPaths(cat.custom_html, out);
    return Array.from(out);
  }

  function uniqueValidPaths(rawPaths) {
    const set = new Set();
    (Array.isArray(rawPaths) ? rawPaths : [rawPaths]).forEach((item) => {
      if (typeof item !== 'string') return;
      if (item.includes('/storage/v1/')) {
        extractPaths(item, set);
      } else {
        const norm = normalizeObjectPath(item);
        if (norm) set.add(norm);
      }
    });
    return Array.from(set).filter((p) => p && !PROTECTED_PATHS.has(p));
  }

  /**
   * DB 삭제/수정 성공 이후에 호출합니다.
   * nk_find_unreferenced_image_paths RPC로 활성 DB 테이블 전체에서 참조가 0건인 파일만 추린 뒤
   * Storage API로 실제 파일을 삭제합니다. RPC 실패 시에는 안전을 위해 삭제를 건너뜁니다.
   */
  async function cleanupCandidates(client, rawPaths) {
    const sb = client || global.sb;
    const candidates = uniqueValidPaths(rawPaths);
    if (!candidates.length || !sb || typeof sb.rpc !== 'function' || !sb.storage) {
      return { deleted: [], skippedCount: candidates.length, error: null };
    }

    let unreferenced = [];
    try {
      const { data, error } = await sb.rpc('nk_find_unreferenced_image_paths', { p_paths: candidates });
      if (error || !Array.isArray(data)) {
        if (error) console.warn('[storage-cleanup] 미참조 확인 실패(삭제 생략):', error.message || error);
        return { deleted: [], skippedCount: candidates.length, error: error || null };
      }
      unreferenced = data.filter((p) => typeof p === 'string' && p && !PROTECTED_PATHS.has(p));
    } catch (err) {
      console.warn('[storage-cleanup] 미참조 확인 예외(삭제 생략):', err?.message || err);
      return { deleted: [], skippedCount: candidates.length, error: err };
    }

    if (!unreferenced.length) {
      return { deleted: [], skippedCount: candidates.length, error: null };
    }

    const bucket = sb.storage.from(BUCKET);
    if (!bucket || typeof bucket.remove !== 'function') {
      return { deleted: [], skippedCount: candidates.length, error: null };
    }

    const deleted = [];
    let lastError = null;
    for (let i = 0; i < unreferenced.length; i += BATCH_SIZE) {
      const batch = unreferenced.slice(i, i + BATCH_SIZE);
      try {
        const { data, error } = await bucket.remove(batch);
        if (error) {
          lastError = error;
          console.warn('[storage-cleanup] 스토리지 삭제 실패:', error.message || error);
        } else if (Array.isArray(data)) {
          data.forEach((row) => { if (row?.name) deleted.push(row.name); });
        } else {
          deleted.push(...batch);
        }
      } catch (err) {
        lastError = err;
        console.warn('[storage-cleanup] 스토리지 삭제 예외:', err?.message || err);
      }
    }

    return {
      deleted,
      skippedCount: Math.max(0, candidates.length - deleted.length),
      error: lastError
    };
  }

  async function cleanupRemovedDiff(client, oldPaths, newPaths) {
    const oldList = uniqueValidPaths(oldPaths);
    const keepSet = new Set(uniqueValidPaths(newPaths));
    const removed = oldList.filter((p) => !keepSet.has(p));
    if (!removed.length) return { deleted: [], skippedCount: 0, error: null };
    return cleanupCandidates(client, removed);
  }

  global.nkStorageCleanup = {
    BUCKET,
    extractPaths,
    extractPathsFromPost,
    extractPathsFromCategory,
    cleanupCandidates,
    cleanupRemovedDiff
  };
})(window);

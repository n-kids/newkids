# 뉴키즈 홍보 동영상 편집기 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 뉴키즈 관리자 전용 브라우저 동영상 편집기(`video-editor.html`)를 구축해 현장 촬영 영상·사진을 컷편집·자막·초상권 가림·브랜드 템플릿·BGM으로 편집해 MP4로 내보내고, 대표 썸네일(WebP)과 유튜브 URL을 기존 `total_posts` 게시글에 바로 연동한다.

**Architecture:** 기존 `page-editor*.js`와 동일한 무빌드 Vanilla JS 모듈 구조를 따르며, 단일 Canvas 2D 컴포지터(`video-editor-render.js`)가 실시간 미리보기와 오프라인 내보내기를 동일하게 렌더링한다. MP4/MOV 입력은 `mp4box.all.min.js` + WebCodecs `VideoDecoder`/`AudioDecoder`로 순차 디코딩하고 `OfflineAudioContext`로 오디오를 믹싱한 뒤 WebCodecs `VideoEncoder`/`AudioEncoder` + `mp4-muxer.min.js`로 고속 MP4를 생성하며, 미지원 환경에서는 `<video>` + `MediaRecorder` WebM으로 자동 폴백한다.

**Tech Stack:** HTML5, CSS3, Vanilla JS(ES2022, 무번들), Canvas 2D, WebCodecs API, Web Audio API(`OfflineAudioContext`), IndexedDB, `mp4-muxer`, `mp4box.js`, Supabase JS v2, Python `scripts/build_pages.py`, Node `node:test`, Playwright(`@playwright/test@1.56.1`).

**Spec:** `docs/superpowers/specs/2026-12-31-promo-video-editor-design.md`

## Global Constraints

- GitHub Pages 정적 호스팅(`COOP/COEP` 헤더 불가, `SharedArrayBuffer` 불가, Node 번들러 없음).
- 루트의 모든 `.js` 파일은 `.github/workflows/pages.yml`의 `for file in ./*.js; do node --check "$file"; done`을 통과해야 한다.
- 모든 신규 정적 파일은 `scripts/build_pages.py`의 `pattern` 정규식, `required` 배열, 그리고 `vendor/` 복사 로직에 등록되어야 하며, 브라우저 테스트는 반드시 `_site` 빌드 결과물에서 실행한다.
- 루트 `video-editor.html`은 `config.js`의 클린 URL(`/video-editor`)을 따르되 `config.js`의 `publicPages`에는 추가하지 않는다(`subpage-theme.css` 격리).
- 관리자 인증은 기존 `admin.html`/`page-editor.html`과 동일한 Supabase 세션(`sb-jmdyqdckclgfyimqpqce-auth-token`)을 공유하고 `is_nk_admin()` 또는 `page_editor_is_admin()` RPC로 권한을 검증한다.
- `total_posts` 업데이트 시 `video_url === 'ORDER_ITEM'`인 발주 전용 게시글은 선택·수정을 차단하고, `ORDER_ALL|<url>` 형태는 `ORDER_ALL|` 접두사를 보존한다.
- 대표 썸네일(WebP)은 Supabase `images` 버킷에 업로드하고, 기존 `thumbnail_url`이 Supabase `images` URL인 경우에만 `storage-cleanup.js`의 `nkStorageCleanup.cleanupCandidates`로 정리한다.
- 브랜드 토큰(`--primary-color: #1a3c6e`, `#172451`, `#b85a17`, `#fbf6ee`, `Pretendard`, `CONFIG.LOGO_URL`, `CONFIG.COMPANY`)과 한국어 UI/주석/문서 기준을 유지한다.
- 신규 DB 마이그레이션은 추가하지 않으며 기존 `admin.html`, `catalog.js`, `view.html`, `page-editor.html`의 계약과 Playwright 테스트를 깨뜨리지 않는다.

## Review Focus

1. **세로(`9:16`) 촬영본 + 클립 고정 마스크(`masks`)의 비율 전환 및 클립 분할 정합성**: `blur-bg`/`cover`/`contain`과 `16:9`↔`9:16` 전환, 클립 분할 후에도 마스크가 원본 영상 프레임 내 원아 얼굴 위치와 로컬 시간 구간을 유지해야 한다 → **Task 1, Task 2, Task 7 테스트로 고정**.
2. **배속(`speed !== 1.0`) 변경 클립의 자동 음소거 및 수동 해제 시 미리보기/출력 일치**: 배속 변경 시 자동 `muted: true`, 수동 음소거 해제 시 `<video>.preservesPitch = false`와 `OfflineAudioContext`의 `playbackRate`가 동일하게 적용되어야 한다 → **Task 1, Task 3, Task 7 테스트로 고정**.
3. **`total_posts.video_url`의 `ORDER_ALL|` 접두사 보존, `ORDER_ITEM` 차단, 외부/유튜브 구 썸네일 오삭제 방지**: 통합 게시글의 발주 플래그가 지워지지 않고 유튜브 URL에는 스토리지 삭제를 호출하지 않아야 한다 → **Task 1, Task 5, Task 7 테스트로 고정**.
4. **WebCodecs 미지원 브라우저 폴백 및 내보내기 중 취소 시 자원 누수 방지**: `VideoEncoder` 미지원 또는 `isConfigSupported() === false`일 때 `MediaRecorder` WebM으로 정상 폴백하고, `AbortSignal` 취소 시 `VideoFrame`/`VideoEncoder`/`AudioEncoder`가 즉시 `close()`되어야 한다 → **Task 4 테스트로 고정**.
5. **빈 타임라인·손상/미지원 코덱·대용량 파일·세션 만료 시 안전한 실패 처리**: 0초 타임라인 내보내기 차단, 디코딩 불가 코덱/500MB 초과/5분 초과 시 한글 안내, 150MB 초과 백업 시 경량 `.nkvid.json` 폴백, 세션 만료 시 로컬 편집 상태 보존 → **Task 4, Task 5, Task 7 테스트로 고정**.

---

## File Structure

| 파일 | 역할 |
|---|---|
| `video-editor-state.js` | 프로젝트 스키마, Undo/Redo, 브랜드 템플릿 4종, 비중첩 타임라인 계산, 클립 고정 마스크 좌표 투영·분할, `ORDER_ALL|` URL 병합 |
| `video-editor-render.js` | Canvas 2D 단일 컴포지터(미리보기·내보내기 공용), 블러배경/색보정/전환/모자이크·스티커/브랜드/자막/썸네일 배지 합성 |
| `video-editor-audio.js` | 내장 Web Audio BGM 4종·효과음 4종 합성기, 실시간 미리듣기 스케줄러, `OfflineAudioContext` 48kHz 믹서 |
| `vendor/mp4-muxer.min.js` | WebCodecs H.264/AAC → MP4 패키징 라이브러리 (로컬 번들) |
| `vendor/mp4box.all.min.js` | 스마트폰 MP4/MOV 고속 디먹싱 라이브러리 (로컬 번들) |
| `video-editor-export.js` | WebCodecs+`mp4box.js`+`mp4-muxer` 오프라인 MP4 인코더, `<video>`/`MediaRecorder` WebM 폴백, WebP 썸네일 생성 |
| `video-editor-storage.js` | IndexedDB(`nk_video_editor_db_v1`) 자동 저장·복구, `.nkvid.json`/에셋 번들 백업, Supabase `total_posts`·`images` 연동 |
| `video-editor-ui.js` | 스튜디오 4영역 UI, 캔버스 직접 드래그/리사이즈 핸들, 타임라인 스크럽/트림/분할, 썸네일·내보내기·프로젝트 모달 |
| `video-editor.js` | 부트스트랩, Supabase 관리자 인증, `?postId=` 자동 연결, 3초 디바운스 자동저장, `beforeunload` 가드 |
| `video-editor.html` | 관리자 전용 스튜디오 페이지 (`noindex, nofollow`) |
| `video-editor.css` | 스튜디오 레이아웃, 멀티트랙 타임라인, 인스펙터, 1024px+ 반응형 스타일 |
| `admin.html` | 사이드바 `홍보 영상 편집` 링크 + 게시글 카드 `영상` 바로가기 버튼 추가 |
| `catalog.js` | 행사 목록 `select`에 `video_url` 추가 및 커스텀 썸네일에도 영상이 있으면 `▶` 배지 유지 |
| `scripts/build_pages.py` | 신규 파일 `pattern`/`required` 등록 및 `vendor/` 디렉터리 `_site` 복사 |
| `AGENTS.md` | 주요 영역 맵 및 검증 절차에 `video-editor*` 반영 |

---

### Task 1: 프로젝트 상태 스토어 · 타임라인 계산 · 클립 고정 마스크 투영 (`video-editor-state.js`)

**Files:**
- Create: `video-editor-state.js`
- Test: `tests/unit/video-editor-state.test.cjs`

**Interfaces:**
- Consumes: `window.CONFIG` (옵션, Node 테스트에서는 기본값 폴백)
- Produces (`window.NKVideoState` 및 CommonJS `module.exports`):
  - `BRAND_TEMPLATES`: `{ culture, season, play, edu }` (인트로/아웃트로/자막 기본 스타일)
  - `createEmptyProject(overrides?) -> Project`
  - `createStore(initialProject?) -> { getState, dispatch, undo, redo, canUndo, canRedo, subscribe, serialize, load }`
  - `computeTimeline(project) -> { totalDuration, segments: [{ id, kind: 'intro'|'clip'|'outro', clipId?, start, end, duration, speed, transitionIn }] }`
  - `splitClip(project, clipId, timelineTimeSec) -> Project` (분할 시점 기준 클립 및 `masks` 자동 분할·복제)
  - `setClipSpeed(project, clipId, speed) -> Project` (`speed !== 1.0`이면 자동 `muted: true`)
  - `applyBrandTemplate(project, templateKey, postInfo?) -> Project`
  - `computeMediaDrawRect(srcW, srcH, canvasW, canvasH, fitMode) -> { dx, dy, dw, dh, sx, sy, sw, sh }`
  - `evaluateMaskAt(mask, localTime) -> { x, y, w, h } | null`
  - `projectMaskToCanvas(normRect, drawRect) -> { x, y, w, h }`
  - `unprojectCanvasToMask(canvasRect, drawRect) -> { x, y, w, h }`
  - `mergePostVideoUrl(existingVideoUrl, newYoutubeUrl) -> { ok: boolean, value?: string, reason?: string }` (`ORDER_ITEM` 거부, `ORDER_ALL|` 접두사 보존)
  - `extractYoutubeId(url) -> string | null`

- [ ] **Step 1: 실패하는 단위 테스트 작성 (`tests/unit/video-editor-state.test.cjs`)**

다음 시나리오를 `node:test` + `node:assert/strict`로 작성한다:
- `computeTimeline`: 인트로(2.5s) + 클립1(10s, `speed: 2.0` → 5.0s, `transitionIn: fade 0.5s`) + 클립2(4s) + 아웃트로(3.0s) → 비중첩 총 길이 `14.5s`, 각 세그먼트 `start`/`end` 일치.
- `splitClip` + 클립 고정 `masks` (Review Focus #1): 클립 로컬 `0.5s~5.0s`에 걸친 마스크가 `localTime = 2.0s` 지점에서 분할될 때, 앞 클립 마스크는 `[0.5, 2.0]`, 뒤 클립 마스크는 `[2.0, 5.0]`으로 보간된 경계 키프레임과 함께 정확히 분할되는지 검증.
- `computeMediaDrawRect` + `projectMaskToCanvas` / `unprojectCanvasToMask` (Review Focus #1): 세로 영상(`1080×1920`)을 `16:9`(`1920×1080`) `blur-bg`와 `9:16`(`1080×1920`) `blur-bg` 및 `cover`에서 각각 투영·역투영할 때 원본 프레임 좌표 `(0.42, 0.38, 0.16, 0.14)`가 오차 `1e-4` 이내로 왕복 일치하고, `16:9` `blur-bg`에서 영상 본체 `dx ≈ 656.25, dw ≈ 607.5` 안에 투영되는지 검증.
- `setClipSpeed` (Review Focus #2): `speed`를 `1.5`로 바꾸면 `muted === true`가 자동 설정되고, `muted: false` 수동 해제가 유지되며, `1.0`으로 복구 시 상태가 유효한지 검증.
- `mergePostVideoUrl` (Review Focus #3): `ORDER_ITEM` 입력 시 `{ ok: false }`, `ORDER_ALL|https://youtu.be/oldId123456`에 새 링크 입력 시 `{ ok: true, value: 'ORDER_ALL|https://www.youtube.com/watch?v=newId123456' }`, 일반 게시글에 비유튜브 URL 입력 시 `{ ok: false }` 검증.
- `createStore` Undo/Redo: 3단계 변경 후 `undo()` 2회 → `redo()` 1회 상태 일치 및 40스텝 상한 검증.

- [ ] **Step 2: 테스트 실행해 실패 확인**

Run: `node --test tests/unit/video-editor-state.test.cjs`
Expected: FAIL (`Cannot find module '../../video-editor-state.js'`)

- [ ] **Step 3: `video-editor-state.js` 구현**

- UMD-lite 래퍼(`(function (root, factory) { ... })`)로 브라우저 `window.NKVideoState`와 Node `module.exports` 모두 지원.
- 스펙 5.3 스키마 그대로 `createEmptyProject`, `BRAND_TEMPLATES`(`culture`, `season`, `play`, `edu` — 뉴키즈 컬러 `#1a3c6e`/`#172451`/`#b85a17`/`#fbf6ee` 및 `CONFIG.COMPANY.PHONE` 기본값), 비중첩 `computeTimeline`, `splitClip`(클립과 연결된 `masks` 분할 + 경계 키프레임 선형 보간 삽입), `setClipSpeed`, `computeMediaDrawRect`, `evaluateMaskAt`, `projectMaskToCanvas`, `unprojectCanvasToMask`, `mergePostVideoUrl`, `createStore`(40스텝 Undo/Redo + 불변 스냅샷)를 구현한다.

- [ ] **Step 4: 문법 검사 및 단위 테스트 통과 확인**

Run: `node --check video-editor-state.js; node --test tests/unit/video-editor-state.test.cjs`
Expected: 모든 테스트 PASS, 문법 오류 0건.

- [ ] **Step 5: 커밋**

```bash
git add video-editor-state.js tests/unit/video-editor-state.test.cjs
git commit -m "feat(video-editor): add project state store, timeline math, and clip-bound mask projection"
```

---

### Task 2: Canvas 2D 단일 컴포지터 렌더러 (`video-editor-render.js`)

**Files:**
- Create: `video-editor-render.js`
- Test: `tests/unit/video-editor-render.test.cjs`

**Interfaces:**
- Consumes (`NKVideoState`): `computeTimeline`, `computeMediaDrawRect`, `evaluateMaskAt`, `projectMaskToCanvas`, `BRAND_TEMPLATES`
- Produces (`window.NKVideoRender` 및 CommonJS `module.exports`):
  - `renderFrame(ctx, project, timeSec, sources, options?) -> { activeSegment, activeClip, drawRect, maskHandles, subtitleHandles }`
    - `sources`: `{ getMediaElement(assetId), getPrevFrameCanvas(segmentId), getLogoImage() }`
    - `options`: `{ showOverlayHandles?: boolean, selectedMaskId?: string, selectedSubtitleId?: string, skipBlurFilter?: boolean }`
  - `renderThumbnail(ctx, sourceImageOrVideo, options) -> void`
    - `options`: `{ width: 1280, height: 720, fitMode, title, badge, showTitle, showBadge, showLogo, badgeColor, position: 'bottom-left'|'bottom-center'|'top-left', logoImage }`
  - `computeTransitionState(segment, timeSec) -> { active: boolean, progress: number, type: string }`
  - `wrapTextLines(ctx, text, maxWidth) -> string[]`

- [ ] **Step 1: 실패하는 단위 테스트 작성 (`tests/unit/video-editor-render.test.cjs`)**

Mock Canvas 2D 컨텍스트(호출 로그 기록)를 사용해 다음을 검증한다:
- `computeTransitionState`: 세그먼트 시작 직후 `0.25s`(전환 0.5s)에서 `{ active: true, progress: 0.5 }`, 전환 종료 후 `{ active: false, progress: 1 }`.
- `renderFrame` 레이어 순서 및 클립 고정 마스크 투영 (Review Focus #1): 세로 영상(`1080×1920`)을 `16:9` `blur-bg`로 렌더할 때 ① 배경 블러 `drawImage` + ② 본체 영상 `drawImage` + ③ 클립 고정 마스크(`mosaic`/`blur`/`sticker`)가 `drawRect` 내부 좌표로 투영돼 그려지고, 반환된 `maskHandles`가 캔버스 좌표를 포함하며, 다른 클립 구간에서는 해당 마스크가 렌더되지 않는지 검증.
- 인트로(`t = 1.0s`) 및 아웃트로(`t = totalDuration - 1.0s`) 구간에서 브랜드 카드와 회사 연락처가 그려지고, `showWatermark: true`일 때 워터마크가 그려지는지 검증.
- `renderThumbnail`: `1280×720` 크기로 배경 + 제목 배지 + 로고가 옵션에 따라 렌더되는지 검증.

- [ ] **Step 2: 테스트 실행해 실패 확인**

Run: `node --test tests/unit/video-editor-render.test.cjs`
Expected: FAIL (`Cannot find module '../../video-editor-render.js'`)

- [ ] **Step 3: `video-editor-render.js` 구현**

- 스펙 5.4의 5개 레이어 순서를 정확히 구현:
  1. **배경/비율 보정**: `blur-bg`(캔버스 꽉 차게 확대 + `blur(24px) brightness(0.7)` + 중앙 원본 비율), `cover`, `contain`.
  2. **화면 보정 & 비중첩 전환**: `brightness`/`contrast` 필터, `sharpness > 0`일 때만 오프스크린 경량 3×3 언샤프 보정(0이면 바이패스), 사진 클립 Ken Burns 옵션, `fade`/`slide-left`/`zoom-in` 비중첩 전환(직전 세그먼트 마지막 프레임 캔버스 활용).
  3. **초상권 보호 (`masks`)**: `evaluateMaskAt` + `projectMaskToCanvas`로 투영 후 `mosaic`(저해상도 오프스크린 축소→`imageSmoothingEnabled=false` 재확대, 타원/사각형 클립), `blur`(클립 영역 블러), `sticker`(배지/이모지) 렌더링 + 편집 모드 선택 핸들 반환.
  4. **브랜드 인트로/아웃트로/워터마크**: `BRAND_TEMPLATES[project.brand.templateKey]` 팔레트 기반 디자인 카드 + `logo-n.png` 워터마크 4모서리 배치.
  5. **자막**: 멀티라인 자동 줄바꿈, 배경 박스/외곽선/그림자, `fade`/`fade-up`/`pop` 애니메이션.
- `renderThumbnail`: `1280×720` 대표 썸네일 합성(제목 배지·카테고리 필·뉴키즈 로고 On/Off).

- [ ] **Step 4: 문법 검사 및 단위 테스트 통과 확인**

Run: `node --check video-editor-render.js; node --test tests/unit/video-editor-render.test.cjs`
Expected: 모든 테스트 PASS, 문법 오류 0건.

- [ ] **Step 5: 커밋**

```bash
git add video-editor-render.js tests/unit/video-editor-render.test.cjs
git commit -m "feat(video-editor): add unified Canvas 2D compositor for preview, export, and thumbnails"
```

---

### Task 3: Web Audio 내장 BGM·효과음 프리셋 및 오프라인 믹서 (`video-editor-audio.js`)

**Files:**
- Create: `video-editor-audio.js`
- Test: `tests/unit/video-editor-audio.test.cjs`

**Interfaces:**
- Consumes (`NKVideoState`): `computeTimeline`
- Produces (`window.NKVideoAudio` 및 CommonJS `module.exports`):
  - `BUILTIN_BGM_PRESETS`: 4종 배열 (`bright-kids-marimba`, `festival-rhythm`, `warm-piano`, `activity-beat`)
  - `BUILTIN_SFX_PRESETS`: 4종 배열 (`fanfare`, `pop`, `shutter`, `chime`)
  - `synthesizePresetPcm(presetId, durationSec, sampleRate?) -> { left: Float32Array, right: Float32Array, sampleRate: number }` (순수 PCM 합성 — Node 단위 테스트 및 브라우저 `AudioBuffer` 생성 공용)
  - `buildMixPlan(project, timeline?) -> { totalDuration, clipEntries: [...], trackEntries: [...] }` (배속/음소거/볼륨/루프/페이드인·아웃 스케줄 계산)
  - `renderOfflineMix(project, audioSources, AudioCtxCtor?) -> Promise<AudioBuffer>` (48kHz 스테레오 `OfflineAudioContext` 믹싱)
  - `createPreviewAudioController() -> { start, stop, sync, dispose }` (편집 중 BGM/효과음 실시간 미리듣기)

- [ ] **Step 1: 실패하는 단위 테스트 작성 (`tests/unit/video-editor-audio.test.cjs`)**

- `BUILTIN_BGM_PRESETS`(4종)와 `BUILTIN_SFX_PRESETS`(4종) 각각의 `synthesizePresetPcm(id, 2.0, 48000)`가 길이 `96000`의 유한한 스테레오 `Float32Array`를 생성하고, 무음이 아니며(`maxAbs > 0.05`) 클리핑이 없는지(`maxAbs <= 1.0`) 검증.
- `buildMixPlan` (Review Focus #2):
  - `muted: true`인 클립(배속 변경으로 자동 음소거된 클립 포함)은 `clipEntries`에서 제외.
  - `speed: 1.5, muted: false`인 클립은 `playbackRate: 1.5`로 정확히 포함.
  - `loop: true` BGM은 `totalDuration` 끝까지 루프 구간이 생성되고 `fadeIn`/`fadeOut`이 총 길이를 넘지 않도록 클램핑되는지 검증.

- [ ] **Step 2: 테스트 실행해 실패 확인**

Run: `node --test tests/unit/video-editor-audio.test.cjs`
Expected: FAIL (`Cannot find module '../../video-editor-audio.js'`)

- [ ] **Step 3: `video-editor-audio.js` 구현**

- 순수 수학 기반 Web Audio 신스/PCM 합성기(`synthesizePresetPcm`)로 BGM 4종(마림바, 축제 리듬, 따뜻한 피아노, 경쾌한 율동 비트)과 효과음 4종(팡파레, 뿅/팝, 찰칵, 반짝 차임) 구현.
- `buildMixPlan`으로 클립 원본 오디오(`!clip.muted && clip.volume > 0`)와 BGM/효과음 스케줄 생성.
- `renderOfflineMix`에서 `OfflineAudioContext(2, totalSamples, 48000)`로 모든 트랙을 정확히 믹싱하고 `AudioBuffer` 반환(디코딩된 원본 오디오가 누락된 클립은 경고 콜백 후 안전하게 스킵).
- `createPreviewAudioController`로 재생/정지/시크 시 BGM과 효과음 미리듣기 동기화.

- [ ] **Step 4: 문법 검사 및 단위 테스트 통과 확인**

Run: `node --check video-editor-audio.js; node --test tests/unit/video-editor-audio.test.cjs`
Expected: 모든 테스트 PASS, 문법 오류 0건.

- [ ] **Step 5: 커밋**

```bash
git add video-editor-audio.js tests/unit/video-editor-audio.test.cjs
git commit -m "feat(video-editor): add builtin Web Audio BGM/SFX presets and OfflineAudioContext mixer"
```

---

### Task 4: 미디어 벤더 번들링 + WebCodecs/폴백 내보내기 엔진 (`vendor/*`, `video-editor-export.js`)

**Files:**
- Create: `vendor/mp4-muxer.min.js`
- Create: `vendor/mp4box.all.min.js`
- Create: `video-editor-export.js`
- Test: `tests/unit/video-editor-export.test.cjs`

**Interfaces:**
- Consumes: `NKVideoState.computeTimeline`, `NKVideoRender.renderFrame`, `NKVideoRender.renderThumbnail`, `NKVideoAudio.renderOfflineMix`, `window.Mp4Muxer`, `window.MP4Box`
- Produces (`window.NKVideoExport` 및 CommonJS `module.exports`):
  - `detectCapabilities(env?) -> Promise<{ webcodecs: boolean, videoCodec: string|null, audioCodec: string|null, mediaRecorder: boolean, preferredFormat: 'mp4'|'webm'|'none' }>`
  - `validateExportProject(project) -> { ok: boolean, error?: string, warnings: string[] }` (빈 타임라인 차단, 5분/500MB 초과 경고)
  - `demuxMp4WithMp4Box(arrayBuffer, options?) -> Promise<{ videoTrack, audioTrack, videoSamples, audioSamples }>`
  - `exportProject(project, mediaResolver, options) -> Promise<{ blob: Blob, format: 'mp4'|'webm', filename: string, warnings: string[] }>`
    - `options`: `{ quality: '1080p'|'720p', fps?: 30, onProgress?: ({ percent, stage, frame, totalFrames, etaSec }), signal?: AbortSignal, env?: object }`
  - `exportThumbnailWebp(sourceImageOrVideo, options) -> Promise<{ blob: Blob, dataUrl: string, width: 1280, height: 720 }>`

- [ ] **Step 1: 실패하는 단위 테스트 작성 (`tests/unit/video-editor-export.test.cjs`)**

- `validateExportProject` (Review Focus #5): 클립·인트로·아웃트로가 모두 없는 0초 타임라인은 `{ ok: false, error: ... }` 반환; 총 길이 310초 또는 520MB 파일은 `{ ok: true, warnings: [...] }`에 경고 포함.
- `detectCapabilities` (Review Focus #4):
  - `VideoEncoder`/`AudioEncoder` `isConfigSupported`가 `supported: true`를 반환하면 `{ webcodecs: true, preferredFormat: 'mp4' }`.
  - `VideoEncoder` 미존재 또는 `isConfigSupported`가 `supported: false`이고 `MediaRecorder`가 있으면 `{ webcodecs: false, mediaRecorder: true, preferredFormat: 'webm' }`.
- `exportProject` 취소/자원 해제 (Review Focus #4): 모의 `VideoEncoder`/`AudioEncoder`/`VideoFrame`/`Mp4Muxer`를 주입해 5프레임 중 2프레임째에 `AbortController.abort()` 호출 시 `AbortError`로 종료되면서 생성된 모든 `VideoFrame.close()`와 `videoEncoder.close()`/`audioEncoder.close()`가 호출되었는지 검증.
- `exportProject` 폴백 (Review Focus #4): WebCodecs 미지원 모의 환경에서 `MediaRecorder` 경로를 타서 `format: 'webm'` `Blob`을 정상 반환하는지 검증.

- [ ] **Step 2: 테스트 실행해 실패 확인**

Run: `node --test tests/unit/video-editor-export.test.cjs`
Expected: FAIL (`Cannot find module '../../video-editor-export.js'`)

- [ ] **Step 3: 공식 릴리스 경량 벤더 파일 확보 (`vendor/mp4-muxer.min.js`, `vendor/mp4box.all.min.js`)**

- `npm view` / CDN(jsDelivr)에서 `mp4-muxer` 최신 안정 v5 UMD/IIFE 빌드와 `mp4box` 안정 브라우저 빌드를 다운로드해 `vendor/mp4-muxer.min.js`, `vendor/mp4box.all.min.js`로 저장하고 `node --check`로 문법 정상 확인.

- [ ] **Step 4: `video-editor-export.js` 구현**

- `detectCapabilities`: H.264(`avc1.4d002a` → `avc1.42001f`) + AAC(`mp4a.40.2`) 프로빙 후 `mp4` vs `webm` 결정.
- `exportProject`:
  - `validateExportProject` 통과 후, MP4 경로에서는:
    1. MP4/MOV 클립은 `mp4box.all.min.js`로 비디오/오디오 샘플 분리 → `AudioDecoder`로 PCM 추출(비-MP4는 `decodeAudioData` 폴백, 실패 시 경고 후 해당 클립 오디오 생략) → `NKVideoAudio.renderOfflineMix`로 48kHz 스테레오 믹싱.
    2. 비디오 프레임 루프: MP4/MOV 클립은 `VideoDecoder` 순차 디코딩으로 트림 구간 프레임 공급(비-MP4 클립은 `<video>` 시크 폴백), 사진/인트로/아웃트로는 직접 캔버스 렌더 → `NKVideoRender.renderFrame` → `VideoFrame` → `VideoEncoder.encode` → 즉시 `frame.close()`.
    3. `AudioBuffer`를 1024~4096샘플 청크 `AudioData`로 `AudioEncoder.encode` → `muxer.finalize()` → MP4 `Blob`.
    4. 매 프레임마다 `signal?.aborted` 확인 및 `finally` 블록에서 모든 디코더·인코더·프레임 안전 `close()`.
  - 폴백 경로(`MediaRecorder`): `canvas.captureStream(fps)` + Web Audio `MediaStreamDestination` 결합 녹화로 `.webm` 반환.
- `exportThumbnailWebp`: `1280×720` 오프스크린 캔버스에 `NKVideoRender.renderThumbnail` 호출 후 `image/webp` (`0.88`) Blob 및 미리보기 DataURL 반환.

- [ ] **Step 5: 문법 검사 및 단위 테스트 통과 확인**

Run: `node --check video-editor-export.js; node --check vendor/mp4-muxer.min.js; node --check vendor/mp4box.all.min.js; node --test tests/unit/video-editor-export.test.cjs`
Expected: 모든 테스트 PASS, 문법 오류 0건.

- [ ] **Step 6: 커밋**

```bash
git add vendor/mp4-muxer.min.js vendor/mp4box.all.min.js video-editor-export.js tests/unit/video-editor-export.test.cjs
git commit -m "feat(video-editor): add WebCodecs MP4 export pipeline, MP4Box demuxer, and WebM fallback"
```

---

### Task 5: IndexedDB 임시저장 · `.nkvid` 백업 · Supabase 게시글 연동 (`video-editor-storage.js`)

**Files:**
- Create: `video-editor-storage.js`
- Test: `tests/unit/video-editor-storage.test.cjs`

**Interfaces:**
- Consumes: `NKVideoState.mergePostVideoUrl`, `window.nkStorageCleanup.cleanupCandidates`, `window.sb` (또는 주입된 Supabase client)
- Produces (`window.NKVideoStorage` 및 CommonJS `module.exports`):
  - `BUNDLE_MAX_BYTES`: `150 * 1024 * 1024` (150MB)
  - `openDb() -> Promise<IDBDatabase>` (`nk_video_editor_db_v1`, 스토어 `projects`·`blobs`)
  - `saveProjectDraft(project, blobMap) -> Promise<void>`
  - `listProjectDrafts() -> Promise<Array<{ id, name, updatedAt, aspect, clipCount }>>`
  - `loadProjectDraft(projectId) -> Promise<{ project, blobs: Map<string, Blob> } | null>`
  - `deleteProjectDraft(projectId) -> Promise<void>`
  - `packProjectBackup(project, blobMap, options?) -> Promise<{ blob: Blob, filename: string, mode: 'bundle'|'json-only', warning?: string }>`
  - `unpackProjectBackup(fileOrBuffer) -> Promise<{ project, blobs: Map<string, Blob>, missingAssetIds: string[] }>`
  - `searchLinkablePosts(sb, queryText?, category?) -> Promise<Array<{ id, title, category, thumbnail_url, video_url }>>` (`ORDER_ITEM` 제외, 행사·교재 우선 정렬)
  - `loadLinkablePostById(sb, postId) -> Promise<object | null>`
  - `publishThumbnailToPost(sb, postId, webpBlob, options?) -> Promise<{ publicUrl: string, cleanedOldPaths: string[] }>`
  - `saveYoutubeUrlToPost(sb, postId, youtubeUrl) -> Promise<{ videoUrl: string }>`

- [ ] **Step 1: 실패하는 단위 테스트 작성 (`tests/unit/video-editor-storage.test.cjs`)**

- `packProjectBackup` & `unpackProjectBackup` (Review Focus #5):
  - 150MB 이하 에셋 포함 프로젝트는 `mode: 'bundle'`(`.nkvid` 단일 바이너리 헤더+JSON+에셋 청크)로 패킹되고, `unpackProjectBackup`으로 원본 프로젝트 JSON과 각 에셋 `Blob` 바이트가 100% 복원되는지 검증.
  - 총 에셋 크기가 `BUNDLE_MAX_BYTES` 초과 시 크래시 없이 `mode: 'json-only'`(`.nkvid.json`) + 안내 `warning`을 반환하고, 이를 불러올 때 `missingAssetIds` 목록을 정확히 반환하는지 검증.
- `searchLinkablePosts` / `saveYoutubeUrlToPost` (Review Focus #3):
  - `video_url === 'ORDER_ITEM'` 게시글은 검색 결과에서 제외되고 직접 저장 시도 시 에러를 던지는지 검증.
  - `video_url === 'ORDER_ALL|https://youtu.be/old11111111'` 게시글에 새 유튜브 링크 저장 시 `ORDER_ALL|` 접두사가 보존되어 `total_posts.update`에 전달되는지 검증.
- `publishThumbnailToPost` (Review Focus #3):
  - 새 WebP를 `images` 버킷에 `vid_thumb_<postId>_<ts>.webp` 키로 업로드 → `total_posts.thumbnail_url` 갱신.
  - 이전 `thumbnail_url`이 Supabase `images` 버킷 URL이면 `nkStorageCleanup.cleanupCandidates`에 정확히 전달되고, 이전 `thumbnail_url`이 유튜브 URL(`https://youtu.be/...`)이면 `cleanupCandidates`를 호출하지 않는지 검증.

- [ ] **Step 2: 테스트 실행해 실패 확인**

Run: `node --test tests/unit/video-editor-storage.test.cjs`
Expected: FAIL (`Cannot find module '../../video-editor-storage.js'`)

- [ ] **Step 3: `video-editor-storage.js` 구현**

- IndexedDB `nk_video_editor_db_v1`(`projects`, `blobs`) CRUD 및 고아 Blob 정리(프로젝트 삭제 시 다른 프로젝트에서 참조하지 않는 Blob 제거).
- 경량 단일 바이너리 `.nkvid` 컨테이너(`NKV1` 매직 4바이트 + 메타 길이 `Uint32` + UTF-8 JSON + 순차 바이너리 에셋 청크) 패커/언패커 및 `.nkvid.json` 호환 로더.
- Supabase `total_posts` 조회/업데이트 + `images` 버킷 WebP 업로드 + `nkStorageCleanup.cleanupCandidates` 연동 + 세션 만료(401/JWT expired) 시 명확한 재로그인 오류 코드 반환.

- [ ] **Step 4: 문법 검사 및 단위 테스트 통과 확인**

Run: `node --check video-editor-storage.js; node --test tests/unit/video-editor-storage.test.cjs`
Expected: 모든 테스트 PASS, 문법 오류 0건.

- [ ] **Step 5: 커밋**

```bash
git add video-editor-storage.js tests/unit/video-editor-storage.test.cjs
git commit -m "feat(video-editor): add IndexedDB autosave, .nkvid backup, and Supabase post sync"
```

---

### Task 6: 스튜디오 UI 페이지 · 스타일 · 인터랙션 · 부트스트랩 (`video-editor.html`, `video-editor.css`, `video-editor-ui.js`, `video-editor.js`)

**Files:**
- Create: `video-editor.html`
- Create: `video-editor.css`
- Create: `video-editor-ui.js`
- Create: `video-editor.js`

**Interfaces:**
- Consumes: `config.js`, `storage-cleanup.js`, `vendor/mp4-muxer.min.js`, `vendor/mp4box.all.min.js`, `NKVideoState`, `NKVideoRender`, `NKVideoAudio`, `NKVideoExport`, `NKVideoStorage`, `supabase`
- Produces:
  - `window.NKVideoUI.mount(root, ctx) -> { refresh, openThumbnailModal, openExportModal, openProjectsModal, showToast }`
  - `window.__nkVideoEditor`: 테스트 및 디버깅용 읽기/액션 브리지 (`getState`, `getTimeline`, `exportThumbnail`, `syncPost`)

- [ ] **Step 1: `video-editor.html` 작성**

- `noindex, nofollow`, `favicon.ico`, 한글 웹폰트(Google Fonts `Jua`, `Do Hyeon`, `Black Han Sans`, `Nanum Gothic`, `Gowun Dodum`, `Noto Sans KR`) + `Pretendard` 로드.
- `page-editor.html`과 동일한 관리자 로그인 게이트(`#ve-login-section` / `#ve-status` / `#ve-workspace`) 구성.
- 스튜디오 4영역 마크업:
  1. 상단 헤더 툴바: `[← 관리자]`, 게시글 연결 선택기, `16:9`/`9:16` 토글, 실행취소/다시실행, 임시저장 상태, 프로젝트 관리/내보내기/불러오기, `🖼 썸네일 만들기`, `⬇ MP4 내보내기`.
  2. 좌측 패널 탭: `📁 미디어`, `🎨 브랜드`, `💬 자막`, `🛡️ 초상권`, `🎵 BGM/효과음`.
  3. 중앙 스테이지: Canvas 프리뷰 + 인터랙티브 오버레이 + 재생/일시정지/앞뒤 이동/분할/삭제/현재 프레임 썸네일 컨트롤 바.
  4. 우측 인스펙터: 선택된 클립(트림·배속·볼륨/음소거·맞춤·전환·밝기/대비/선명도), 자막(문구·폰트·크기·색·배경·애니메이션), 초상권 가림(모자이크/블러/스티커·강도·모양·키프레임 추가/삭제), 오디오(프리셋·볼륨·페이드·루프), 브랜드(인트로/아웃트로/워터마크) 속성 편집.
  5. 하단 멀티트랙 타임라인: 줌 슬라이더, 시간 눈금자, 드래그 가능한 빨간 재생헤드, 4트랙(`영상/사진`, `자막`, `가림`, `오디오`).
  6. 모달 3종: 썸네일 스튜디오 모달(프레임 슬라이더, 배지/로고 옵션, PC 다운로드 + 연결 게시글 바로 반영 + 유튜브 URL 저장), MP4 내보내기 모달(1080p/720p 선택, 진행률 바, 남은 시간, 취소 버튼), 저장된 프로젝트 관리 모달.

- [ ] **Step 2: `video-editor.css` 작성**

- 뉴키즈 브랜드 컬러(`#1a3c6e`, `#172451`, `#b85a17`, `#fbf6ee`) 기반의 정돈된 스튜디오 UI: 캔버스 스테이지는 영상 대비가 또렷한 딥 슬레이트(`#0f172a`), 좌우 패널·툴바는 깔끔한 밝은 카드/경계선, 하단 타임라인은 트랙별 색상 구분(영상 남색, 자막 주황, 초상권 보라, 오디오 민트).
- `1024px` 이하 반응형(패널 접기/탭 전환, 가로 오버플로 0).

- [ ] **Step 3: `video-editor-ui.js` 구현**

- 미디어 업로드(영상/사진/오디오 드래그&드롭 + 파일 선택), 500MB 초과 경고, `<video>` 디코딩 불가 코덱 친절한 안내 토스트(Review Focus #5).
- 중앙 캔버스 포인터 이벤트: 자막·모자이크/스티커 직접 드래그 이동 + 코너 리사이즈 핸들(초상권 가림은 `unprojectCanvasToMask`로 원본 프레임 좌표에 저장, 현재 `localTime` 키프레임 자동 갱신/추가).
- 실시간 재생 루프(`requestAnimationFrame`): 활성 클립 `<video>` 동기화(배속 `playbackRate`, 음소거 해제 배속 시 `preservesPitch = false`로 출력과 100% 일치 — Review Focus #2) + `NKVideoAudio.createPreviewAudioController()` 연동 + 직전 세그먼트 마지막 프레임 캐시로 비중첩 전환 미리보기.
- 타임라인 트랙 클릭 선택, 클립 순서 이동/트림/분할(`S`), 재생헤드 드래그, 단축키(`Space`, `S`, `Ctrl+Z`, `Ctrl+Y`, `Delete`).
- 썸네일 스튜디오·MP4 내보내기(`beforeunload` 보호 + 취소)·게시글 연결(제목/카테고리 자동 브랜드 템플릿 제안 확인)·유튜브 URL 저장·프로젝트 관리 모달 배선.

- [ ] **Step 4: `video-editor.js` 구현**

- `page-editor.js`와 동일한 Supabase 클라이언트 초기화(`sessionStorage`/`localStorage` 세션 공유) + `is_nk_admin()`/`page_editor_is_admin()` 검증(로그인 폼 제출 지원).
- URL `?postId=<id>` 파라미터가 있으면 로그인 직후 해당 게시글 자동 로드 및 연결.
- IndexedDB 자동 복구 배너 + 변경 시 3초 디바운스 자동저장 + 세션 만료 시 로컬 편집 상태 유지 & 재로그인 안내.

- [ ] **Step 5: 문법 검사 확인**

Run: `node --check video-editor-ui.js; node --check video-editor.js`
Expected: 오류 없이 종료(exit code 0).

- [ ] **Step 6: 커밋**

```bash
git add video-editor.html video-editor.css video-editor-ui.js video-editor.js
git commit -m "feat(video-editor): implement studio page, timeline UI, and admin bootstrap"
```

---

### Task 7: 기존 저장소 연동 (`admin.html`, `catalog.js`, `scripts/build_pages.py`, `AGENTS.md`) + 브라우저 E2E 및 회귀 검증

**Files:**
- Modify: `admin.html:175-186,2865-2880`
- Modify: `catalog.js:322-340,395-408`
- Modify: `scripts/build_pages.py:12-36`
- Modify: `AGENTS.md`
- Create: `tests/browser/video-editor.spec.cjs`

**Interfaces:**
- Consumes: `video-editor.html`, `tests/browser/fixtures/supabase-mock.js` 패턴
- Produces:
  - `admin.html`: 사이드바 `홍보 영상 편집` 링크(`video-editor`) + 게시글 카드 `영상` 버튼(`video-editor?postId=<id>`)
  - `catalog.js`: `imageSource()`가 `thumbnail_url`이 커스텀 WebP여도 `window.getYoutubeId(item.video_url)`이 유효하면 `{ video: true }` 반환 (`▶` 재생 배지 유지)
  - `scripts/build_pages.py`: `_site`에 `video-editor*` 및 `vendor/*` 포함 + 캐시 버전 `?v=<SHA>` 치환

- [ ] **Step 1: 기존 3개 파일 수정 (`admin.html`, `catalog.js`, `scripts/build_pages.py`)**

- `admin.html`:
  - SVG 심볼 `#i-film` 추가, 좌측 사이드바 `게시글 관리` 아래(또는 `서브 페이지 관리` 아래)에 `홍보 영상 편집`(`location.href='video-editor'`) 메뉴 항목 추가.
  - 게시글 관리 카드 `.pm-actions`에 `발주 전용(ORDER_ITEM)`이 아닌 게시글 대상 `<a href="video-editor?postId=${pid}" class="pm-btn" ...>영상</a>` 버튼 추가.
- `catalog.js`:
  - `load()`의 `isEvents` `select` 문자열에 `video_url` 추가.
  - `imageSource(item, code)`에서 `const hasVideo = Boolean(youtube || (isEvents && typeof window.getYoutubeId === 'function' && window.getYoutubeId(item.video_url)));`로 판별해 커스텀 WebP 썸네일이 있더라도 `video: hasVideo`를 반환.
- `scripts/build_pages.py`:
  - `pattern` 정규식에 `video-editor\.css|video-editor-state\.js|video-editor-render\.js|video-editor-audio\.js|video-editor-export\.js|video-editor-storage\.js|video-editor-ui\.js|video-editor\.js|vendor/mp4-muxer\.min\.js|vendor/mp4box\.all\.min\.js` 추가.
  - `if (root / 'vendor').is_dir(): shutil.copytree(root / 'vendor', out / 'vendor', ignore=shutil.ignore_patterns('.DS_Store'))` 추가.
  - `required` 배열에 `video-editor.html`, `video-editor.css`, `video-editor-state.js`, `video-editor-render.js`, `video-editor-audio.js`, `video-editor-export.js`, `video-editor-storage.js`, `video-editor-ui.js`, `video-editor.js`, `vendor/mp4-muxer.min.js`, `vendor/mp4box.all.min.js` 추가.

- [ ] **Step 2: Playwright 브라우저 통합 테스트 작성 (`tests/browser/video-editor.spec.cjs`)**

Mock Supabase(로그인 게이트, `total_posts` 행사/통합(`ORDER_ALL|`)/발주전용(`ORDER_ITEM`) 샘플, `images` 버킷 업로드 & `nk_find_unreferenced_image_paths` RPC 기록)를 주입해 `_site` 서빙 상태에서 다음을 모두 검증한다:
1. **비로그인 게이트**: `?test_logged_out=1` 진입 시 로그인 폼만 표시되고 워크스페이스는 숨김; 로그인 후 워크스페이스 진입.
2. **`?postId=11` 자동 연동 & 원클릭 브랜드 템플릿**: `마술사 체험`(`culture`) 게시글 자동 선택, 브랜드 인트로 제목 반영.
3. **미디어 추가 · 트림 · 분할 · `16:9`↔`9:16` 전환 · 클립 고정 마스크 (Review Focus #1)**:
   - 세로(`360×640`) 테스트 PNG 2장 업로드 → 클립 추가 → 수동 모자이크 마스크 추가 후 `16:9`↔`9:16` 전환 및 분할 시 `mask.clipId`와 원본 프레임 정규화 좌표가 유지되는지 검증.
4. **배속 변경 자동 음소거 (Review Focus #2)** & **내장 BGM 프리셋 추가**.
5. **IndexedDB 임시저장 → 새로고침 복구**: 새로고침 후 복구 배너로 프로젝트와 클립·자막·마스크가 그대로 복원되는지 검증.
6. **대표 썸네일(WebP) 생성 & `total_posts` 반영 + `ORDER_ALL|` 유튜브 URL 저장 (Review Focus #3)**:
   - 썸네일 모달에서 WebP 업로드 시 `images` 버킷 업로드 + `total_posts.thumbnail_url` 갱신 + 기존 Supabase 썸네일 정리 확인.
   - `ORDER_ALL|` 통합 게시글에 새 유튜브 URL 저장 시 `ORDER_ALL|` 접두사 보존 확인.
7. **짧은 타임라인 MP4(또는 WebM 폴백) 내보내기 완주 (Review Focus #4/#5)**:
   - 0초 빈 타임라인 내보내기 시도 시 한글 안내 표시 확인.
   - 1~2초 테스트 타임라인 내보내기 실행 → 다운로드 이벤트 및 비영(non-empty) 파일 생성 확인.
8. **`program#culture` 커스텀 WebP 썸네일 + `video_url` 카드에 `▶`(`.catalog-play`) 배지 표시 및 `admin.html` 진입 링크 존재 확인**.
9. **PC(`1440×900`) & 좁은 화면(`1024×768`) 가로 오버플로 0건 및 콘솔 에러 0건 확인**.

- [ ] **Step 3: 전체 문법 검사 · 단위 테스트 · `_site` 빌드 · Playwright E2E + 기존 회귀 테스트 실행**

Run:
```powershell
Get-ChildItem -File -Filter "*.js" | ForEach-Object { node --check $_.FullName; if ($LASTEXITCODE -ne 0) { exit 1 } }
node --test tests/unit/video-editor-*.test.cjs
$env:GITHUB_SHA = "local-video-editor-test"; python scripts/build_pages.py
npx playwright test --config=playwright.config.cjs tests/browser/video-editor.spec.cjs tests/browser/responsive-ui.spec.cjs tests/browser/posts-form.spec.cjs
```
Expected: 모든 문법 검사, 단위 테스트, `_site` 빌드, 신규/기존 Playwright 테스트 전부 PASS.

- [ ] **Step 4: `AGENTS.md` 최신화**

- `AGENTS.md` 1장 주요 영역 맵에 `동영상 편집기: video-editor.html, video-editor.css, video-editor-*.js, vendor/mp4-muxer.min.js, vendor/mp4box.all.min.js` 추가 및 6장 검증 절차에 `tests/browser/video-editor.spec.cjs`, `tests/unit/video-editor-*.test.cjs` 추가.

- [ ] **Step 5: 커밋**

```bash
git add admin.html catalog.js scripts/build_pages.py AGENTS.md tests/browser/video-editor.spec.cjs
git commit -m "feat(video-editor): integrate with admin/catalog/build and add browser E2E tests"
```

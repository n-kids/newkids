# 뉴키즈 홈페이지 홍보 동영상 편집 도구 설계서

- **작성일**: 2026-12-31
- **대상 저장소**: `newkids` (`https://n-kids.github.io/newkids/`)
- **작업 규모**: 프로젝트 (독립 관리자 웹 앱 + 기존 관리자/카탈로그/빌드 파이프라인 연동)
- **관련 페이지**: `program#culture`(원어민 행사)를 비롯한 행사 프로그램(`program.html`)·교재소개(`child.html`)·상세 페이지(`view.html`)·통합 관리자(`admin.html`)

---

## 1. 의도 및 배경 (Intent & Why)

현재 뉴키즈 홈페이지 `program#culture`(원어민 행사) 등 행사 카탈로그의 기존 홍보 영상들은 과거 모바일 앱(KineMaster 등)으로 편집되어 **워터마크 노출, 세로 촬영본의 검은 여백(레터박스), 제각각인 썸네일 품질** 문제가 남아 있으며, 최근 등록된 행사 7건은 영상 없이 이미지만 등록되어 있다.

이 프로젝트는 별도 유료 편집 프로그램 설치나 외부 앱 워터마크 없이, **뉴키즈 관리자가 브라우저에서 직접 현장 촬영 동영상·사진을 편집해 브랜드가 통일된 홍보 영상(MP4)과 깔끔한 대표 썸네일(WebP)을 제작하고, 기존 홈페이지 게시글(`total_posts`)에 바로 반영**할 수 있는 전용 웹 동영상 편집기(`video-editor.html`)를 구축하는 것을 목표로 한다.

---

## 2. 목표, 비목표 및 실패 방지 기준

### 목표 (Goals)
1. **원스톱 홍보 영상 제작**: 현장 촬영 동영상 클립 + 사진을 하나의 타임라인에 배치하고 컷편집(트림·분할·순서), 전환 효과, 배속·볼륨, 자막, BGM/효과음, 뉴키즈 브랜드 인트로·아웃트로·로고를 한 곳에서 편집해 MP4로 내보낸다.
2. **비율·품질 통일**: `16:9`(홈페이지·유튜브)와 `9:16`(쇼츠·릴스·카톡 공유) 전환을 지원하며, 세로·가로 혼합 촬영본의 검은 여백을 자동 블러 배경 또는 화면 채우기로 깔끔하게 해소한다.
3. **영유아 현장 초상권 보호**: 원아 얼굴 등 민감 영역을 수동 모자이크·블러·스티커로 원하는 시간 구간과 위치(키프레임 이동 포함)에 가릴 수 있다.
4. **홈페이지 게시글 바로 연동**: 편집기 안에서 기존 `total_posts` 게시글을 검색·선택해 제목/카테고리를 브랜드 템플릿에 자동 채우고, 완성된 대표 썸네일(WebP) 업로드 및 유튜브 URL 저장까지 원스톱으로 반영한다.
5. **안전한 작업 지속성**: 브라우저 IndexedDB 자동 임시저장 및 백업용 프로젝트 파일 내보내기·불러오기를 지원해 편집 중 이탈해도 작업을 이어갈 수 있다.

### 비목표 (Non-Goals)
- **Supabase 직접 동영상 호스팅 및 `<video>` 자체 스트리밍 플레이어 전환**: 대용량 MP4는 PC로 다운로드해 유튜브·SNS에 업로드하고, 홈페이지는 기존 유튜브 임베드(`total_posts.video_url`) 구조를 유지한다.
- **브라우저 내 AI 자동 얼굴 인식·자동 추적 모델 탑재**: 수십 MB 모델 다운로드 및 오탐·성능 저하를 피하고, 확실한 수동 영역 지정 + 키프레임 이동 방식에 집중한다.
- **마이크 실시간 음성 녹음 / TTS 내레이션 트랙**: 1차 범위에서 제외한다.
- **10분 이상 장편·4K 고비트레이트 전문가용 NLE**: 30초~3분 내외의 720p/1080p 홍보 영상 제작에 최적화한다.

### 실패 방지 기준 (Anti-Goals)
- **미리보기와 출력물 불일치**: 편집 화면에서 본 자막 위치·폰트·블러 배경·모자이크 위치가 내보낸 MP4와 달라지면 실패다.
- **내보내기 중 프레임 드롭 또는 음성 싱크 밀림**: 실시간 녹화에만 의존해 탭 전환이나 CPU 부하로 영상이 끊기거나 BGM 싱크가 어긋나면 실패다.
- **기존 홈페이지·관리자 계약 파손**: `admin.html`, `catalog.js`, `view.html`, `page-editor.html`의 기존 동작, 클린 URL, RLS 보안, Playwright 테스트를 깨뜨리면 실패다.
- **관리자 외 접근 허용**: 비로그인 사용자나 일반 회원이 `total_posts`를 수정하거나 `images` 버킷에 업로드할 수 있으면 실패다.

---

## 3. 환경 및 기술 제약 사항 (Constraints)

1. **GitHub Pages 정적 호스팅**:
   - 서버 사이드 렌더링/인코딩 불가, `Cross-Origin-Opener-Policy` / `Cross-Origin-Embedder-Policy` 헤더 설정 불가 → `SharedArrayBuffer` 기반 멀티스레드 `ffmpeg.wasm` 사용 불가.
   - Node 번들러 없는 순수 정적 파일(`HTML/CSS/Vanilla JS`) 구조이며, `scripts/build_pages.py`가 `_site` 빌드 및 `?v=<SHA>` 캐시 버스팅을 수행한다.
2. **Supabase 연동 및 보안**:
   - 관리자 인증: 기존 `admin.html` / `page-editor.html`과 동일한 Supabase Auth 세션(`sessionStorage`/`localStorage` 토큰 키 `sb-jmdyqdckclgfyimqpqce-auth-token`)을 공유하고 `is_nk_admin()` (또는 `page_editor_is_admin()`)으로 관리자 권한을 검증한다.
   - Storage: 대표 썸네일(WebP)은 기존 `images` 버킷에 업로드하며, 기존 썸네일 교체 시 `storage-cleanup.js`의 `nkStorageCleanup.cleanupCandidates` 유틸을 사용해 고아 파일을 안전하게 정리한다. **[설계 결정]**
   - DB (`total_posts`): `thumbnail_url`과 `video_url` 업데이트 시 `video_url === 'ORDER_ITEM'`인 발주 전용 게시글은 제외하고, `ORDER_ALL|<url>` 형태(소개+발주 겸용)는 `ORDER_ALL|` 접두사를 보존한 채 유튜브 URL 부분만 갱신한다. **[설계 결정]**
   - 신규 DB 마이그레이션 불필요(기존 `total_posts` 스키마와 `images` 버킷 그대로 사용).
3. **클린 URL 및 테마 격리 (`config.js`)**:
   - 루트 `video-editor.html`은 `config.js`에 의해 주소창이 `/video-editor`로 정리된다.
   - `config.js`의 `publicPages` 목록에 넣지 않아 공개 서브페이지 테마(`subpage-theme.css`)와 충돌하지 않게 유지한다.
4. **브랜드 및 디자인 기준 (`AGENTS.md`)**:
   - 폰트 `Pretendard` + 기존 관리자/게시글에서 사용하는 한글 웹폰트(`Noto Sans KR`, `Jua`, `Do Hyeon`, `Black Han Sans`, `Nanum Gothic`, `Gowun Dodum` 등)를 자막·타이틀에서 그대로 활용.
   - 브랜드 컬러: `--primary-color: #1a3c6e`, 네이비 `#172451`, 포인트 주황 `#b85a17`, 크림 `#fbf6ee`.
   - 회사/연락처 기본값은 `CONFIG.LOGO_URL`(`logo-n.png`) 및 `CONFIG.COMPANY`(`(주)뉴키즈`, `010-2333-2563 / 010-5522-8109`)를 재사용한다.

---

## 4. 구현 접근 방식 비교 및 채택안 (Approaches)

| 접근 방식 | 동작 원리 | 장점 | 트레이드오프 |
|---|---|---|---|
| **접근법 A (채택)** | **Vanilla JS 모듈 + Canvas 2D 단일 렌더러 + WebCodecs(`mp4box.js` + `mp4-muxer`) 오프라인 MP4 인코딩** (+ `<video>`/`MediaRecorder` 폴백) | 무빌드 기존 저장소와 100% 호환, `COOP/COEP` 무관, 미리보기=출력물 완벽 일치, PC Chrome/Edge GPU 가속 고속 MP4 생성, 스마트폰 MP4/MOV 대용량에서도 프레임 드롭·오디오 디코딩 오류 방지 | 경량 라이브러리 2개(`mp4-muxer`, `mp4box.js`) 필요, WebCodecs 미지원 구형 브라우저는 WebM 폴백 |
| 접근법 B (기각) | 단일 스레드 `ffmpeg.wasm` 기반 렌더링 | 코덱·필터 호환성 우수 | GitHub Pages에서 단일 스레드만 가능해 1080p 2분 영상에 수 분~십수 분 소요, ~30MB WASM 로딩, Canvas 미리보기와 한글 폰트·스티커 결과 일치 난이도 높음 |
| 접근법 C (기각) | Canvas 2D + `MediaRecorder` 실시간 녹화 | 외부 라이브러리 0개, 단순 | 2분 영상 내보내기에 실시간 2분 대기 필수, 탭 전환/부하 시 프레임 드롭 및 음성 싱크 밀림, WebM 중심 출력 |

**채택 사유**: 사용자가 접근법 A를 선택했으며, GitHub Pages 정적 배포 제약 안에서 1~3분 1080p 홍보 영상을 워터마크 없이 빠르고 정확하게 MP4로 출력하는 유일하게 균형 잡힌 아키텍처다.

---

## 5. 확정된 기능 및 아키텍처 상세

### 5.1 파일 및 모듈 구조

기존 `page-editor*.js` 패턴을 따라 역할별 Vanilla JS 모듈로 분리하며, 모든 파일은 `scripts/build_pages.py`의 `pattern`과 `required`에 등록한다.

```text
newkids/
├── video-editor.html              # 관리자 전용 동영상 편집기 페이지 (noindex, nofollow)
├── video-editor.css               # 스튜디오 레이아웃, 타임라인, 인스펙터, 모달 스타일
├── vendor/                        # 경량 브라우저 미디어 라이브러리 (CDN 장애 대비 로컬 번들)
│   ├── mp4-muxer.min.js           # WebCodecs H.264/AAC → MP4 패키징
│   └── mp4box.all.min.js          # 스마트폰 MP4/MOV 입력 고속 디먹싱 (VideoDecoder/AudioDecoder 공급) [설계 결정]
├── video-editor-state.js          # 프로젝트 상태 스토어, Undo/Redo, 클립/자막/마스크/오디오 CRUD, 브랜드 프리셋 정의
├── video-editor-render.js         # Canvas 2D 단일 컴포지터 (미리보기 + 내보내기 공용, 블러배경/색보정/전환/모자이크/자막/브랜드)
├── video-editor-audio.js          # 내장 Web Audio BGM·효과음 프리셋 생성기 + 실시간 오디오 미리듣기 + OfflineAudioContext 믹서
├── video-editor-export.js         # WebCodecs(H.264+AAC) + mp4-muxer 오프라인 MP4 내보내기, MediaRecorder WebM 폴백, 썸네일 WebP 생성
├── video-editor-storage.js        # IndexedDB 자동 임시저장/복구, 프로젝트 파일(.nkvid) 내보내기/불러오기, Supabase 게시글/썸네일 연동
├── video-editor-ui.js             # 타임라인 트랙 인터랙션, 캔버스 직접 드래그(자막·모자이크 위치/크기), 인스펙터, 썸네일·내보내기 모달
└── video-editor.js                # 엔트리포인트: Supabase 관리자 인증, URL 파라미터(?postId=) 연동, 모듈 부트스트랩
```

> **참고 (`scripts/build_pages.py` 호환)**: `scripts/build_pages.py`에 `vendor/` 복사(또는 루트 `.js` 배치)와 `?v=<SHA>` 패턴을 추가해 `mp4-muxer.min.js`와 `mp4box.all.min.js`가 `_site`에 확실히 포함되도록 한다. **[설계 결정]**

### 5.2 화면 레이아웃 (스튜디오 UI 구조)

```text
+----------------------------------------------------------------------------------------+
| [← 관리자] 🎬 뉴키즈 홍보 영상 편집기 | [연결 게시글: 마술사 체험 ▾] | [16:9 | 9:16] |
| [실행취소/다시실행] [임시저장됨] [프로젝트 저장/열기] [🖼 썸네일 만들기] [⬇ MP4 내보내기] |
+--------------------+--------------------------------------------+----------------------+
| 좌측 패널 (탭)      | 중앙 프리뷰 스테이지                        | 우측 인스펙터         |
| - 📁 미디어 보관함   |  +--------------------------------------+  | 선택된 항목 속성:     |
|   (영상/사진 추가)  |  |                                      |  | - 클립: 트림/배속/    |
| - 🎨 브랜드 템플릿   |  |   16:9 또는 9:16 Canvas 프리뷰        |  |   맞춤(블러·채움)/    |
|   (원어민/시즌/놀이 |  |   (자막·모자이크·스티커 드래그 핸들)  |  |   전환/밝기·대비·선명 |
|    /교재 원클릭)    |  |                                      |  | - 자막: 문구/폰트/색/ |
| - 💬 자막 추가      |  +--------------------------------------+  |   배경바/위치/애니    |
| - 🛡️ 초상권 가림    |   [⏮] [▶/⏸] [⏭]  00:14.2 / 01:02.0   |  | - 가림: 모자이크/블러 |
|   (모자이크/스티커) |   [분할 ✂] [삭제] [현재 프레임 썸네일]   |  |   /스티커·키프레임    |
| - 🎵 BGM / 효과음   |                                            |  | - BGM: 프리셋/볼륨/   |
|   (내장 + 업로드)   |                                            |  |   페이드인·아웃       |
+--------------------+--------------------------------------------+----------------------+
| 하단 멀티트랙 타임라인 (확대/축소 슬라이더, 시간 눈금자, 드래그 가능한 빨간 재생헤드)     |
| [🎬 영상/사진] | 인트로 | 클립1 (0.5x~2x) ⇄ 페이드 | 사진2 | 클립3 | 아웃트로 |        |
| [💬 자막]     |        [신나는 원어민 마술 체험!]      [아이들의 웃음이 가득!]         |
| [🛡️ 가림]     |             [블러 #1 ◆──◆]               [스티커 😊]                  |
| [🎵 오디오]   | [내장 BGM: 밝은 유치원 멜로디 (페이드인/아웃)]  [효과음: 팡파레]        |
+----------------------------------------------------------------------------------------+
```

- **반응형 기준**: 주 사용 환경은 PC 데스크톱(`1280px+`)이며, `1024px` 이하에서는 패널 탭 전환 형태로 가로 오버플로 없이 동작하도록 구성한다.

### 5.3 핵심 데이터 모델 (Project State)

```json
{
  "version": 1,
  "id": "proj_20261231_xxxx",
  "name": "마술사 체험 홍보영상",
  "updatedAt": "2026-12-31T06:30:00.000Z",
  "settings": {
    "aspect": "16:9",
    "width": 1920,
    "height": 1080,
    "fps": 30,
    "quality": "1080p"
  },
  "linkedPost": {
    "id": 11,
    "title": "마술사 체험",
    "category": "culture",
    "thumbnailUrl": "...",
    "videoUrl": "..."
  },
  "brand": {
    "templateKey": "culture",
    "showWatermark": true,
    "watermarkPosition": "top-right",
    "watermarkOpacity": 0.85,
    "intro": { "enabled": true, "duration": 2.5, "badge": "원어민 행사", "title": "마술사 체험", "subtitle": "원어민 선생님과 함께하는 특별한 하루" },
    "outro": { "enabled": true, "duration": 3.0, "headline": "우리 원에 딱 맞는 행사 문의", "phone": "010-2333-2563", "cta": "뉴키즈 홈페이지에서 간편 견적 요청" }
  },
  "assets": [
    { "id": "ast_1", "kind": "video", "name": "clip1.mp4", "mime": "video/mp4", "duration": 18.4, "width": 1080, "height": 1920, "hasAudio": true }
  ],
  "clips": [
    {
      "id": "clp_1",
      "assetId": "ast_1",
      "kind": "video",
      "trimStart": 1.2,
      "trimEnd": 9.8,
      "duration": 8.6,
      "speed": 1.0,
      "volume": 0.6,
      "muted": false,
      "fitMode": "blur-bg",
      "color": { "brightness": 100, "contrast": 100, "sharpness": 0 },
      "transitionIn": { "type": "fade", "duration": 0.5 }
    }
  ],
  "subtitles": [
    {
      "id": "sub_1",
      "start": 2.5,
      "end": 6.5,
      "text": "아이들이 직접 참여하는 신나는 마술 쇼!",
      "fontFamily": "'Jua', sans-serif",
      "fontSize": 52,
      "color": "#ffffff",
      "bgColor": "rgba(23, 36, 81, 0.82)",
      "strokeColor": "#172451",
      "x": 0.5,
      "y": 0.86,
      "animation": "fade-up"
    }
  ],
  "masks": [
    {
      "id": "msk_1",
      "clipId": "clp_1",
      "localStart": 0.5,
      "localEnd": 5.0,
      "mode": "mosaic",
      "shape": "ellipse",
      "strength": 16,
      "sticker": "😊",
      "keyframes": [
        { "t": 0.5, "x": 0.42, "y": 0.38, "w": 0.16, "h": 0.14 },
        { "t": 5.0, "x": 0.55, "y": 0.40, "w": 0.16, "h": 0.14 }
      ]
    }
  ],
  "audioTracks": [
    {
      "id": "aud_1",
      "role": "bgm",
      "sourceType": "builtin",
      "presetId": "bright-kids-marimba",
      "assetId": null,
      "start": 0,
      "duration": 30,
      "volume": 0.35,
      "fadeIn": 1.0,
      "fadeOut": 1.5,
      "loop": true
    }
  ]
}
```

- **좌표계 분리 원칙**:
  - **자막(`subtitles`)**: 캔버스 전체 기준 정규화 좌표(`0~1`)로 저장해 `16:9` ↔ `9:16` 전환 시 하단 중앙 등 안전한 위치를 유지.
  - **초상권 보호(`masks`)**: **클립 고정 방식** — `clipId`에 귀속되며, `localStart`/`localEnd`/`keyframes[].t`는 해당 클립의 원본 미디어 로컬 시각(초), `(x, y, w, h)`는 **원본 영상/사진 프레임 기준 정규화 좌표(`0~1`)**로 저장한다. 따라서 앞 클립 트림·순서 변경·인트로 길이 변경·배속 변경·`16:9`↔`9:16` 비율 전환(`blur-bg`/`cover`/`contain`)이 일어나도 원아 얼굴 위치에서 절대 밀리지 않는다. 클립 분할 시 분할 시점에 걸친 마스크는 두 클립에 맞게 자동 분할·복제된다.

### 5.4 Canvas 2D 단일 컴포지터 파이프라인 (`video-editor-render.js`)

미리보기 재생과 최종 MP4 내보내기는 **동일한 `renderFrame(ctx, project, timeSec, mediaSources)` 함수**를 호출한다.

1. **레이어 1 — 배경 및 비율 보정 (`fitMode`)**:
   - `blur-bg` (기본, 세로/가로 불일치 해결): 원본 영상/사진을 캔버스에 꽉 차게 확대 + `ctx.filter = 'blur(24px) brightness(0.7)'`로 배경을 그린 뒤 중앙에 원본 비율 유지 영상 배치.
   - `cover`: 캔버스에 꽉 차게 크롭.
   - `contain`: 지정된 배경색(기본 `#172451` 네이비 또는 `#000000`) 위에 전체 표시.
2. **레이어 2 — 화면 보정 & 클립 전환**:
   - 밝기(`brightness`), 대비(`contrast`), 선명도(`sharpness`: 3×3 언샤프/컨볼루션 또는 대비+엣지 보정 — 1080p 성능 저하 방지를 위해 0일 때는 바이패스하고, 설정 시 경량 보정 적용).
   - **컷 간 전환 (비중첩 방식) [설계 결정]**: `none`, `fade`(크로스 디졸브), `slide-left`, `zoom-in`. 클립 총 길이와 뒤따르는 자막/효과음 타임스탬프를 흔들지 않도록 **비중첩(Non-overlapping)** 방식으로 동작한다 — 전환 구간(`transitionIn.duration`, 기본 0.5초) 동안 직전 클립의 마지막 정지 프레임(또는 인트로/배경)에서 현재 클립으로 부드럽게 전환되며, 인트로→첫 클립 및 마지막 클립→아웃트로 경계에도 동일하게 적용된다.
   - 사진 클립의 경우 선택적 미세 줌(Ken Burns 효과) 지원.
3. **레이어 3 — 초상권 보호 오버레이 (`masks`, 클립 고정 투영)**:
   - 현재 활성 클립(`clip.id`)에 속하고 클립 로컬 시각 `localTime`이 `[localStart, localEnd]`에 속하는 마스크만 평가하며, `keyframes`를 `localTime` 기준 선형 보간(`lerp`)하여 원본 프레임 정규화 좌표 `(x, y, w, h)`를 계산한 뒤 현재 `fitMode`의 영상 렌더 영역(`drawRect`)으로 투영해 그린다. (캔버스에서 사용자가 드래그/리사이즈할 때는 역투영해 원본 프레임 정규화 좌표로 저장.)
   - `mosaic`: 해당 영역을 저해상도 오프스크린 캔버스에 축소 후 `imageSmoothingEnabled = false`로 재확대(타원/사각형 클리핑).
   - `blur`: 클리핑 영역 내 가우시안 블러 적용.
   - `sticker`: 귀여운 원형 배지/이모지 스티커(`😊`, `⭐`, `🌈`, `🐣`, `🌻`, `❤️` 등) 렌더링.
   - 편집 모드에서만 선택된 마스크의 리사이즈·이동 핸들 및 키프레임 추가/삭제 UI를 오버레이.
4. **레이어 4 — 브랜드 인트로 / 아웃트로 / 상시 워터마크**:
   - **원클릭 브랜드 템플릿 4종**:
     - `culture` (원어민 행사): 크림·네이비 톤, 지구/글로벌 배지, `Jua` + `Pretendard` 조합.
     - `season` (시즌 테마 행사): 따뜻한 주황·크림 축제 톤.
     - `play` (놀이행사): 민트·스카이 활기찬 놀이 톤.
     - `edu` (교재소개): 신뢰감 있는 남색(`#1a3c6e`) 교육 전문 톤.
   - 인트로 카드(타임라인 시작부에 가상 클립처럼 배치): 뉴키즈 로고(`logo-n.png`) + 카테고리 배지 + 행사 제목 + 부제(페이드/슬라이드 등장).
   - 아웃트로 카드(타임라인 끝부분): 뉴키즈 로고 + 상담 안내 문구 + `CONFIG.COMPANY.PHONE` + "홈페이지에서 간편 견적 요청".
   - 상시 로고 워터마크: 4개 모서리 선택, 투명도 조절, 크기는 안전 영역(Safe Zone) 내 자동 비례.
5. **레이어 5 — 자막 (`subtitles`)**:
   - 멀티라인 자동 줄바꿈, 배경 박스(라운드 필/바), 외곽선, 그림자, 등장 애니메이션(`none`, `fade`, `fade-up`, `pop`).
   - 캔버스 위에서 직접 드래그해 위치 이동 가능.

### 5.5 오디오 믹싱 및 내장 BGM·효과음 (`video-editor-audio.js`)

1. **저작권·용량 부담 없는 내장 프리셋**:
   - Web Audio API 프로시저럴 신스/PCM 버퍼 생성기로 브라우저 안에서 직접 고품질 오디오 버퍼(`AudioBuffer`)를 합성한다. (외부 음원 저작권 리스크 0%, GitHub Pages 용량 증가 0KB)
   - **내장 BGM 4종**: ① 밝은 유치원 마림바(원어민·놀이행사), ② 신나는 축제 리듬(시즌 테마), ③ 따뜻하고 차분한 피아노(교재소개·감성), ④ 경쾌한 율동 비트(운동회·활동).
   - **내장 효과음 4종**: ① 팡파레/짜잔(인트로·하이라이트), ② 뿅/팝(자막·스티커 등장), ③ 찰칵(사진 전환), ④ 반짝 차임(아웃트로).
2. **사용자 오디오 업로드**: MP3, WAV, M4A, OGG 파일을 미디어 보관함/BGM 트랙에 올려 사용 가능.
3. **정확한 타임라인 믹싱 (`OfflineAudioContext`) 및 배속 오디오 정책**:
   - **배속(`speed !== 1.0`) 원본 오디오 정책**: 사용자가 클립 배속을 `1.0` 외 값으로 변경하면 해당 클립의 원본 오디오를 **자동 음소거(`muted: true`)**해 BGM 중심의 깔끔한 음향을 기본 유지한다. 사용자가 의도적으로 음소거를 해제한 경우에만 배속 재생 소리를 출력하며, 이때 미리보기(`<video>.preservesPitch = false`)와 오프라인 내보내기(`AudioBufferSourceNode.playbackRate`) 모두 동일하게 음정 변조가 적용되어 미리보기와 최종 결과물이 100% 일치한다.
   - **오디오 추출 파이프라인 [설계 결정]**: MP4/MOV 동영상의 원본 오디오는 `mp4box.js`로 오디오 트랙 샘플만 분리해 `AudioDecoder`(WebCodecs)로 PCM을 추출함으로써 수백 MB 영상 전체를 `decodeAudioData`에 올릴 때의 메모리 급증·컨테이너 디코딩 오류를 방지한다. (WebM 등 비-MP4 포맷은 `decodeAudioData` 폴백 사용, 미지원 코덱 시 안내 토스트와 함께 원본 오디오 생략 폴백.)
   - 내보내기 시 최종 길이(`totalDuration`, 48kHz 스테레오)의 `OfflineAudioContext`를 생성해:
     - 음소거되지 않은 각 동영상 클립의 원본 오디오를 `trimStart`/`trimEnd`/`speed`(`playbackRate`)·`volume`에 맞춰 스케줄링.
     - BGM(루프 반복 + 시작/끝 페이드인·페이드아웃 + `volume`) 및 효과음을 타임라인 시점에 맞춰 스케줄링.
   - 렌더링된 최종 `AudioBuffer`를 WebCodecs `AudioEncoder`(AAC) 또는 `MediaRecorder` 오디오 스트림으로 전달한다.

### 5.6 MP4 내보내기 및 썸네일 스튜디오 (`video-editor-export.js`)

1. **고속 MP4 내보내기 (기본 경로 — WebCodecs + `mp4box.js` + `mp4-muxer`)**:
   - 지원 여부 감지: `typeof VideoEncoder === 'function' && typeof AudioEncoder === 'function'` 및 `isConfigSupported` 코덱 프로빙.
   - 해상도 옵션: `1080p` (`1920×1080` 또는 `1080×1920`, 기본) / `720p` (`1280×720` 또는 `720×1280`, 빠른 내보내기·카톡 공유용).
   - **순차 디코딩 + 오프라인 프레임 렌더링 루프 [설계 결정]**:
     - MP4/MOV 클립은 `mp4box.js` → WebCodecs `VideoDecoder`로 트림 구간(`trimStart`~`trimEnd`)을 순차 디코딩해 출력 타임스탬프(`frameIndex / fps`)에 가장 가까운 `VideoFrame`을 공급함으로써, `<video>.currentTime` 수천 회 시크 병목과 VFR 스마트폰 영상 프레임 오차를 제거한다. (WebM 등 비-MP4 클립은 `<video>` 시크 폴백.)
     - 각 출력 프레임에서 `renderFrame()` 호출 → `new VideoFrame(canvas, { timestamp, duration })` → `videoEncoder.encode(frame)` → 즉시 `frame.close()`로 GPU 메모리 누수 방지.
     - 동시에 진행률 바(`%`, 예상 남은 시간, 현재 프레임) 갱신 및 **[내보내기 취소]** 버튼 즉시 중단 지원.
   - 오디오 `AudioBuffer`를 청크 단위로 `AudioData` → `audioEncoder.encode()` 처리 후 `muxer.finalize()`로 완성된 `Blob({ type: 'video/mp4' })` 다운로드.
2. **폴백 경로 (`MediaRecorder` WebM)**:
   - WebCodecs 미지원 브라우저에서는 안내 배너를 표시한 뒤 `canvas.captureStream(fps)` + Web Audio `MediaStreamDestination`을 결합해 `MediaRecorder`로 `.webm` 파일을 생성·다운로드.
3. **대표 썸네일 스튜디오**:
   - 현재 재생헤드 프레임(또는 원하는 시점 슬라이더)을 캡처해 `1280×720`(16:9) 캔버스에 띄움.
   - 옵션: **제목 배지(예: `마술사 체험`) + 카테고리 필(예: `원어민 행사`) + 뉴키즈 로고** 오버레이 On/Off 및 위치/색상 선택.
   - `canvas.toBlob(..., 'image/webp', 0.88)`로 경량 WebP 생성 → **PC 다운로드** 또는 **연결된 게시글 대표 썸네일로 바로 업로드·반영**.

### 5.7 임시저장, 프로젝트 파일, 게시글 연동 (`video-editor-storage.js`)

1. **IndexedDB 자동 임시저장 (`nk_video_editor_db_v1`)**:
   - `projects` 스토어(프로젝트 JSON 메타, 최근 프로젝트 목록)와 `blobs` 스토어(업로드한 영상·사진·오디오 `File`/`Blob`)를 분리 저장.
   - 편집 변경 시 디바운스(3초)로 자동 저장하며, 재방문 시 이전 작업 자동 복구 배너 표시 및 용량 정리("저장된 프로젝트 관리/삭제") UI 제공.
2. **프로젝트 파일 내보내기 / 불러오기**:
   - **경량 프로젝트 파일(`.nkvid.json`)**: 타임라인 설정·자막·모자이크·브랜드·파일 메타 목록 저장(같은 원본 파일 다시 선택 시 자동 매칭).
   - **에셋 포함 프로젝트 백업**: 프로젝트 규모가 브라우저 메모리 허용 범위(예: 총 150MB 이하)일 때 미디어 파일까지 함께 번들(무압축 스토어 방식 경량 ZIP 또는 단일 바이너리 컨테이너)로 내보내기·불러오기 지원, 초과 시 경량 `.nkvid.json` 안내.
3. **Supabase 게시글(`total_posts`) 원스톱 연동**:
   - 편집기 상단 **[게시글 연결]** 검색 드롭다운에서 `total_posts`(발주 전용 `ORDER_ITEM` 제외, 행사·교재 카테고리 우선) 검색·선택.
   - 게시글 선택 시 `brand.intro.title`과 `brand.templateKey`(`culture`/`season`/`play`/`EDU`)를 자동 제안(기존 입력이 있으면 덮어쓸지 확인).
   - **대표 썸네일 바로 반영**:
     1. `sb.storage.from('images').upload('vid_thumb_<postId>_<ts>.webp', webpBlob, { contentType: 'image/webp' })`
     2. `sb.from('total_posts').update({ thumbnail_url: publicUrl }).eq('id', postId)`
     3. 이전 `thumbnail_url`이 Supabase `images` 버킷 파일이면 `storage-cleanup.js`의 `nkStorageCleanup.cleanupCandidates`로 정리(유튜브 URL이나 외부 URL은 삭제 시도 안 함).
   - **유튜브 URL 바로 저장**: MP4를 유튜브에 올린 뒤 URL을 붙여넣으면 `window.getYoutubeId(url)` 검증 후 `total_posts.video_url` 업데이트(기존 값이 `ORDER_ALL|...`이면 `ORDER_ALL|` 접두사를 보존, 이미 유튜브 URL이 있으면 미리 표시).

### 5.8 기존 페이지 연동 변경 범위

1. **`admin.html`**:
   - 좌측 사이드바에 `🎬 홍보 영상 편집` 링크(`video-editor`) 추가 (기존 `page-editor` 링크 패턴 준용).
   - 게시글 관리 목록/수정 영역에 `🎬 영상 편집` 버튼 추가 → `video-editor?postId=<id>`로 바로 진입해 해당 게시글이 자동 선택된 상태로 시작.
2. **`catalog.js`**:
   - 행사(`isEvents`) 쿼리의 `select` 컬럼에 `video_url` 추가.
   - `imageSource(item, code)`에서 `thumbnail_url`이 커스텀 WebP 이미지라도 `window.getYoutubeId(item.video_url)`이 유효하면 `video: true`를 반환해 카드 우측/중앙 `▶` 재생 배지가 계속 표시되도록 개선(기존 `thumbnail_url`이 유튜브 URL인 카드와 100% 하위 호환).
3. **`scripts/build_pages.py`**:
   - `pattern` 정규식과 `required` 배열에 `video-editor.html`, `video-editor.css`, `video-editor*.js` 추가, 그리고 `vendor/`(`mp4-muxer.min.js`, `mp4box.all.min.js`) 복사 처리 추가.
4. **`AGENTS.md`**:
   - 구현 완료 시 주요 영역 맵 및 검증 절차에 `video-editor*` 항목 갱신.

### 5.9 에러 처리 및 안전장치

- **대용량/장시간 경고**: 총 길이가 5분을 초과하거나 개별 파일이 500MB 초과 시 브라우저 메모리 한계 경고 토스트 표시(차단 대신 권장 범위 안내).
- **지원하지 않는 코덱 파일**: 브라우저 `<video>` 디코딩 불가 파일(예: 일부 HEVC/AVI) 업로드 시 친절한 안내 메시지("Chrome/Edge에서 재생 가능한 MP4(H.264)/WebM 파일로 변환 후 올려주세요") 출력.
- **내보내기 중단·복구**: 내보내기 중 창 닫기 방지(`beforeunload`), 취소 버튼 클릭 시 `VideoEncoder`/`AudioEncoder` 안전 종료 및 메모리 해제.
- **권한 만료 대응**: 편집 중 Supabase 관리자 세션이 만료되어 썸네일 업로드가 실패해도 로컬 편집 상태는 유지되며, 재로그인 모달 후 재시도 가능.

### 5.10 검증 계획

1. 모든 신규·수정 `.js` 파일에 `node --check` 문법 검사 통과.
2. `scripts/build_pages.py`로 `_site` 빌드 후 `_site` 서빙 상태에서 Playwright 테스트 작성 및 실행:
   - `tests/browser/video-editor.spec.cjs`: 관리자 로그인 게이트, `postId` 파라미터 연동, 이미지/합성 비디오 클립 추가·트림·분할, 16:9↔9:16 전환, 자막·수동 모자이크 키프레임 추가 및 캔버스 렌더 확인, 원클릭 브랜드 템플릿 적용, 내장 BGM 프리셋 추가, IndexedDB 임시저장 후 새로고침 복구, 썸네일 WebP 생성 및 Mock Supabase 게시글 반영, MP4/WebM 내보내기 파이프라인 실행(짧은 1~2초 테스트 클립), 콘솔 에러 0건 검증.
   - 기존 `catalog.js` 커스텀 썸네일 + `video_url` 조합 시 `▶` 배지 유지 검증 및 기존 테스트 회귀 확인.
3. PC(`1440px`) 및 태블릿/좁은 창(`1024px`) 시각 레이아웃 점검.

---

## 6. 구현자(빌더)에게 위임되는 세부 사항

- 타임라인 줌 배율 단계, 스냅(자석) 임계값(px), 단축키 매핑(`Space` 재생/일시정지, `S` 분할, `Ctrl+Z/Y` 실행취소/다시실행, `Delete` 선택 삭제).
- 내장 Web Audio BGM 4종·효과음 4종의 구체적 멜로디/화음/엔벨로프 파라미터.
- `mp4-muxer.min.js` 및 `mp4box.all.min.js`의 정확한 릴리스 버전 고정 및 `vendor/` 디렉터리 vs 루트 배치 선택.
- 자막·모자이크 캔버스 드래그 핸들의 시각 스타일(코너 리사이즈 점 크기, 가이드라인 스냅선 색상 등).
- 프로젝트 백업 번들 파일 포맷의 내부 바이너리 패킹 구현 세부(무압축 ZIP 생성기 vs 단일 청크 바이너리 포맷).

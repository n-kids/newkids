# 뉴키즈 (New Kids) 프로젝트 공통 AI 작업 지침 (Single Source of Truth)

이 문서는 **Antigravity, Claude Code, Codex, Gemini CLI, Cursor, GitHub Copilot 등 모든 AI 에이전트**가 `newkids` 저장소를 수정·확장할 때 동일한 아키텍처, 디자인 기준, 보안 계약, 검증 절차를 따르도록 정의한 단일 기준 문서입니다.

- **기본 언어**: 사용자 응답, 문서, 커밋 메시지, 코드 주석은 별도 요청이 없는 한 **한국어**로 작성합니다.
- **원칙**: 임의로 기존 UX/DB 계약을 뒤엎지 말고, 아래에 정리된 누적 작업 방향과 테스트 계약을 유지한 채 점진적으로 개선합니다.
- **최신화 의무**: 핵심 기능·지표·DB 스키마·페이지 구조를 변경했다면 작업 마무리 시 이 `AGENTS.md`의 해당 섹션도 함께 갱신합니다.

---

## 1. 프로젝트 구조 및 기술 스택

- **배포 환경**: 정적 HTML/CSS/Vanilla JS → GitHub Actions([.github/workflows/pages.yml](.github/workflows/pages.yml))가 `scripts/build_pages.py`로 `_site`를 빌드하고 Playwright 테스트 통과 후 GitHub Pages(`https://n-kids.github.io/newkids/`)로 배포.
- **백엔드**: Supabase (`jmdyqdckclgfyimqpqce`, `ap-northeast-2`) — 인증, Postgres RLS, RPC, Storage(`images` 버킷), `pg_cron`.
- **주요 영역 맵**:
  - **공개 홈페이지**: `index.html`, `child.html`, `program.html`, `notice.html`, `view.html`, `write.html`, `proposal.html`, `order.html`, `form.html`, `page.html`, `app-install.html`
  - **공통 프론트 스크립트/스타일**: `config.js`, `manager.js`, `page-design.js`, `member-auth.js`, `member-auth.css`, `board.js`, `catalog.js`, `form-shared.js`, `storage-cleanup.js`, `style.css`, `home.css`, `subpage-theme.css`, `board.css`, `catalog.css`
  - **통합 관리자**: `admin.html`, `admin.css`, `admin-analytics.js`, `admin-proposals.js`, `admin-forms.js`, `admin-post-editor.js`, `admin-static-pages.js`, `admin-convenience.js`, `admin.webmanifest`
  - **페이지 편집기**: `page-editor.html`, `page-editor.css`, `page-editor.js`, `page-editor-ui.js`, `page-editor-blocks.js`, `page-editor-power.js`, `page-editor-tools.js`, `page-editor-status.js`, `page-editor-verify.js`, `page-editor-review.js`, `page-editor-schedule.js`, `page-editor-audit.js`
  - **동영상 편집기**: `video-editor.html`, `video-editor.css`, `video-editor-state.js`, `video-editor-subtitles.js`, `video-editor-render.js`, `video-editor-audio.js`, `video-editor-export.js`, `video-editor-storage.js`, `video-editor-tracker.js`, `video-editor-shortcuts.js`, `video-editor-ui.js`, `video-editor.js`, `vendor/mp4-muxer.min.js`, `vendor/mp4box.all.min.js`
  - **주문 앱 (독립 PWA)**: `app/` (`app/index.html`, `app/admin.html`, `app/common.js`, `app/sw.js`, `app/schema*.sql`)
  - **DB 마이그레이션 & 테스트**: `supabase/migrations/*.sql`, `tests/browser/*.spec.cjs`, `tests/unit/*.cjs`

---

## 2. 디자인 · UX · SEO 불변 기준

1. **브랜드 디자인 토큰 (`style.css`)**:
   - 폰트: `Pretendard` 가변 폰트 (`system-ui`, `-apple-system`, `sans-serif` 폴백).
   - 기본 컬러: `--primary-color: #1a3c6e` (메인 남색), `--accent-color: #b85a17` (포인트 주황), 크림·네이비 톤(`#fbf6ee` / `#172451`).
2. **클린 URL 정책 (`config.js`)**:
   - 루트 경로 페이지는 `config.js`가 주소창에서 `.html` 및 `index.html`을 자동 제거합니다(`/admin`, `/page-editor`, `/proposal`, `/notice#reference`, `/view?id=42`).
   - 내부 링크 작성 시 클린 URL을 기본으로 사용하고, `/app/` 하위 독립 경로는 건드리지 않습니다.
3. **메인 페이지(`index.html`, `page-design.js`) 구조**:
   - 숨겨진 레거시 `.hero` 블록은 SEO 중복 `<h1>` 방지를 위해 `h2.hero-legacy-title`을 유지합니다.
   - `#m-home` 내부 블록 순서 변경은 DOM 재배치가 아니라 **CSS `order` 기반**(`#m-home { display: flex; flex-direction: column; }`)으로만 제어합니다.
   - 메인 히어로 일러스트(`#m-home .m-hero img`)는 인물이 잘리지 않도록 `object-position`과 접근성 `alt`를 유지·지원합니다.
4. **모바일 UX (`390px` 기준)**:
   - 가로 스크롤(오버플로)이 절대 발생하지 않아야 합니다.
   - 모바일에서 플로팅 스크롤 버튼 숨김, 히어로 우선 노출, 팝업 축소·상단 X 버튼, 충분한 터치 영역, 푸터 줄바꿈 정리를 유지합니다.
   - 우하단 플로팅 버튼(`#nk-check-fab`)과 토스트(`.nk-toast`), 하단 테이블/콘텐츠가 서로 겹치지 않도록 하단 여백(`padding-bottom`)과 토스트 `bottom` 오프셋을 확보합니다.
5. **게시판 · 카탈로그 · 자료실 · 교재소개 자동 연동**:
   - 카탈로그/게시판 개별 검색창은 제거된 상태를 유지합니다(상단 통합 검색 사용).
   - 자료실 하단 안내 패널(`#reference-help-panel`)은 2행 레이아웃과 주문앱 가입 유도 카피를 유지합니다.
   - **교재소개(`EDU`) ↔ 자료실(`reference`) 자동·수동 연동 (`view.html`, `admin.html`)**:
     - 모든 `EDU` 카테고리 교재소개 상세 페이지(`view.html`)는 견적 CTA(`#nk-view-quote-cta`) **바로 위쪽**에 관련 자료실 배너(`#nk-view-ref-cta`)를 표시해 해당 교재의 자료실 게시글(`view?id=<refId>`)로 연결합니다.
     - `total_posts.ref_link_mode` (`'auto' | 'manual' | 'none'`, 기본 `'auto'`)와 `total_posts.ref_post_id` (`bigint NULL REFERENCES total_posts(id) ON DELETE SET NULL`)로 동작을 제어하며, 공개 단건 조회 RPC `nk_get_public_post`도 두 컬럼을 함께 반환합니다.
     - **자동 연동 (`auto`, 기본)**: `nkMatchReferencePosts()`가 `category = 'reference'` 공개 게시글을 조회해 교재명·한영 별칭·접미사(`플러스`/`Lite` 등)·`[과목]` 대괄호 태그 일치도를 자동 계산합니다.
     - **수동 지정 (`manual`) / 숨김 (`none`)**: 관리자 페이지(`admin.html`) 게시글 작성/수정 폼의 `📚 관련 자료실 연동 설정`(`#post-ref-link-box`)에서 검색·선택으로 특정 자료실 게시글을 직접 고정하거나 배너를 숨길 수 있으며, 게시글 목록 카드에도 수동 연동(`📚 자료실 #<id>`) / 숨김 배지가 표시됩니다.
     - **새 게시글 작성/편집 규칙**: 앞으로 새 교재소개(`EDU`) 또는 자료실(`reference`) 게시글 작성·관리 기능을 추가하거나 게시글을 등록할 때, 자료실 제목은 **`[과목명] 교재명 (OT자료 / 연월간계획안 / 연간계획안 ...)`** 형식을 유지해 별도 수동 설정 없이도 자동 연동이 되게 하고, `#nk-view-ref-cta`의 `#nk-view-quote-cta` 상단 배치 순서와 관리자 수동 연동 설정 UI를 유지합니다.

---

## 3. 페이지 편집기 (`page-editor*`) 아키텍처 & 계약

1. **브리지 & 이벤트 계약**:
   - 모든 확장 모듈은 `window.__nkEditorBridge`(`getState`, `patchDoc`, `applyDoc`, `getPreviewUrl`, `preview`)와 `nk-editor-state` 이벤트를 통해 상태를 주고받습니다.
   - 슬라이더·텍스트·색상 입력은 **`patchDoc()`**(`requestAnimationFrame` 미리보기 + 디바운스 `fill()`/`emitState()`)를 사용해 입력 직후 인접 버튼(`▲`/`▼` 등) 클릭이 DOM 재렌더링에 삼켜지지 않도록 유지합니다.
2. **새 편집 필드 추가 시 동시 수정 필수 목록**:
   - ① `page-editor.html` (입력 UI) → ② `page-editor.js` (`nestedBindings` 및 한글 `diffLabels`) → ③ `page-editor-blocks.js` (해당 블록 인스펙터) → ④ `page-design.js` (실제 페이지 + 미리보기 반영).
3. **블록 스튜디오 (`page-editor-blocks.js`)**:
   - 메인 블록 구성: `quick`, `app`, `hero`, `cols`(`notice`, `events`), `edu`, `edu-preview`, `contact`, `chrome`.
   - PC·모바일 개별 표시/순서(`deviceOverrides.pc` / `deviceOverrides.mobile`)는 기존 공통 비율 설정을 훼손하지 않습니다.
   - `contact` 등 `doc.sections` 배열에 저장되는 가시성은 반드시 `setSectionVisible()`을 사용합니다(`setPath(d, 'sections', bool)` 금지).
   - 미리보기 클릭-투-에딧 시 해당 탭 전환 + 매칭 `<details>` 열기 + 블록 스튜디오 인스펙터 포커스 흐름을 유지합니다.
4. **Diff · 품질 점검 · 자동저장 · 이미지**:
   - Diff는 단일 엔진 `window.NKEditorDiff`를 공유하며(`NKEditorTools.changes()` 위임), `#diff-dialog`는 한글 항목별 변경 건수/이전·이후 배지로 표시합니다.
   - 이미지 업로드: 10MB 제한, 대용량 래스터 이미지 WebP 자동 압축·리사이즈, 220KB 초과 base64 인라인 저장 금지, `hero.objectPosition` · `hero.imageAlt` 지원, 세션 임시 업로드 `이미지 비우기` 시 정리.
   - 자동저장(`nk_editor_autosave_v1:*`)은 `baseVersion`을 함께 기록해 서버 초안이 더 최신일 때 충돌 경고를 표시합니다.
   - URL 쿼리(`page`, `view`, `scope`)는 `history.replaceState`로 동기화합니다.
   - **테스트 호환 계약**: 파괴적 확인(`공개 반영`, `복구`, `초기화`, `삭제`, `복사`, `승인/반려`, `예약/취소`)은 기존 Playwright 테스트(`page.on('dialog', d => d.accept())`) 호환을 위해 `window.confirm()`을 유지하고, 일반 완료/오류 피드백은 `#nk-toast`를 사용합니다.
   - **감사 로그 UI (`page-editor-audit.js`)**: 2열 필터 그리드(`작업자 UUID`+`내 계정` 전체 너비, `시작일`/`종료일` 2열, `사용자 ID 없는 기록만` 전체 너비) 유지. `ResizeObserver` 콜백은 `requestAnimationFrame`으로 감싸 루프 경고를 방지합니다.

---

## 4. 통합 관리자 · 방문자 통계 · 회원 연동

1. **방문자 · 핵심 전환 통계 (`admin-analytics.js`, `manager.js`)**:
   - 핵심 전환 6종 (`EVENT_META`):
     1. `phone_call` (`📞 전화 상담 클릭`)
     2. `quote_submit` (`📋 견적 요청 제출`)
     3. `app_signup` (`👤 주문앱 회원가입 요청` — 구 `order_submit`은 삭제됨)
     4. `app_banner` (`📱 주문앱 배너 클릭`)
     5. `file_download` (`📥 자료 다운로드`)
     6. `form_submit` (`📝 설문·투표 제출`)
   - `app_signup`은 클라이언트 이벤트가 아니라 Supabase **`public.nk_signup()` 내부 트랜잭션에서 `site_daily_events`에 직접 +1 집계**합니다(PWA 캐시·오프라인 무관, 중복/누락 방지).
   - 관리자 브라우저(`localStorage['nk_analytics_exclude_admin'] = '1'` 및 활성 Supabase 관리자 토큰)와 `?nkpreview=1` 미리보기는 방문·이벤트·검색·외부 애널리틱스(GA4/네이버) 집계에서 반드시 제외합니다.
   - 검색어 집계는 이메일·휴대폰 번호 패턴(PII)을 차단합니다.
2. **주문앱 · 홈페이지 통합 회원 연동 (`member-auth.js`, `/app/`, `20261228000000_member_tiers_scraps_samples.sql`)**:
   - 주문앱과 홈페이지는 `localStorage['nk-order-token']`을 공유하며, `status = 'approved'` 회원을 로그인 세션으로 취급합니다.
   - **회원 등급 분리 (방식 A 하이브리드 — `nk_members.member_tier`)**:
     - `prospect` (비거래 원): 홈페이지 `nk_homepage_signup`(비밀번호 2회 확인 + 개인정보 수집·이용 동의 필수)으로 가입 즉시 자동 승인되며, 교재 찜 클라우드 동기화(`nk_save_member_scraps`), 회의용 비교표 한 장 인쇄, 간편 샘플 요청(`nk_create_sample_request`, 선택 수량 제한 없음), Q&A·견적 관리, 우리 원 서랍(`nk_member_drawer_summary`)을 바로 이용합니다.
     - `client` (거래 원): 관리자(`app/admin.html` `가입한 원` 탭) 확인 승인 후 `nk_client_member_id()`를 통해 **자료실 잠긴 자료 무비밀번호 다운로드** 및 **주문앱(`/app/`) 발주·A/S·거래명세서** 권한이 열립니다.
   - **간편 샘플 · 통합 요청 (`nk_proposal_requests.request_type IN ('proposal', 'sample', 'both')`, 접수번호 `NKQ-` / `NKS-` / `NKB-`)**:
     - 견적 요청 페이지(`proposal.html`) 상단에서 `📋 견적 요청`, `📦 샘플 요청`, `✨ 견적 + 샘플 함께` 중 선택해 접수할 수 있습니다.
     - **`sample` · `both` 요청은 회원 전용(UI 잠금 + DB RPC `nk_create_proposal_request` / `nk_update_proposal_request` 서버 검증)**으로 동작하며, 비회원이 잠긴 카드를 클릭하면 30초 간단 가입 모달이 열리고 가입·로그인 완료 시 해당 유형이 자동 선택됩니다.
     - 관리자 페이지(`admin-proposals.js`)에서 4종 유형 필터(`전체 유형` / `📋 견적 요청` / `📦 샘플 요청` / `✨ 견적+샘플`)와 유형 배지로 함께 관리합니다.
   - 견적 요청 관리(`admin-proposals.js`)의 단일 아코디언 및 임시 비밀번호 1회 발급/안내 문구 복사 흐름을 유지합니다.
   - `/app/` 내 납품·반품·A/S 동기화 RPC(`nk_ec_pickup_put` 등)의 유형 제한 및 업무폰 발주 동기화 차단 규칙을 임의로 완화하지 않습니다.
   - **납품앱·주문앱 보안·정합성 계약 (`20261231000000_delivery_order_security_integrity.sql`)**:
     - `nk_login`/`nk_login_upgrade`는 실패 시 `_nk_err` JSON 에러를 반환하며, `app/common.js`와 `member-auth.js`가 `error.message`·`_nk_err` 양쪽을 호환 처리합니다(`NK_UPGRADE` 포함).
     - `nk_place_order`·`nk_request_stmt`·`nk_open_gatherings`·`nk_gathering_signup`·`nk_gathering_cancel`은 거래 원(`member_tier = 'client'`)만 허용하도록 서버 검증합니다.
     - `app/admin.html`의 주문 상태 갱신은 `nk_admin_update_order` RPC를 우선 호출하고, 납품 완료 표시는 `ec_delivered_at`을 단일 진실원으로 사용합니다(구 스키마 폴백 시 마지막 `/직납 완료/` 로그가 `취소` 아닌 경우만 완료).
     - `nk_ec_pickup_put`은 4종 유형(`추가·회수·반품·A/S`)과 업무폰 발주(`[발주]`/`샘플|sample`/`rawTitle` 포함)를 차단하고 현장 수정 필드를 보존 병합하며, `nk_ec_sheet_apply`는 `pg_advisory_xact_lock`/`FOR UPDATE`로 동시 반영 충돌을 방지합니다.

---

## 5. Supabase & 보안 규칙

1. **관리자 권한 및 RLS**:
   - 관리자 판별은 `public.page_editor_is_admin()` / `public.is_nk_admin()` (`public.nk_admins` 등록 계정 기준)을 사용합니다.
   - 모든 신규 테이블은 `enable row level security`를 적용하고 `anon`/`authenticated` 기본 권한을 `revoke all` 후 최소 권한만 부여합니다.
   - `SECURITY DEFINER` 함수는 반드시 `set search_path = ''` (또는 명시적 `public, extensions`)을 지정합니다.
2. **페이지 편집기 공개 정책 (중요)**:
   - 현재 프로덕션에는 `editor_workflow_suite_compat`이 적용되어 있습니다(`page_editor_work_items`, `page_editor_audit`, 감사 트리거, `page_editor_workflow` + `allow_self: true`, `pg_cron` 1분 스케줄 `newkids-editor-schedules`).
   - **`public.page_editor_publish(text, bigint)`는 1인 즉시 공개를 유지**합니다. 사용자가 명시적으로 요청하지 않는 한 2인 교차 승인 필수화로 덮어쓰지 마세요.
3. **마이그레이션 관리**:
   - 모든 DB DDL 변경은 `supabase/migrations/YYYYMMDDHHMMSS_<snake_case>.sql` 파일로 기록하고, 관련 `app/schema*.sql`이나 `admin-analytics.js` 내 `SETUP_SQL_SNIPPET`도 함께 맞춥니다.
   - PL/pgSQL에서 `IF v <> CASE WHEN ... THEN ... END THEN` 구문은 Postgres 17 파서 오류를 유발하므로 변수로 분리하거나 괄호로 감쌉니다.
4. **납품앱(`ec_records`)·외부 동기화 보안 기준 (`20261231000000_delivery_order_security_integrity.sql`)**:
   - `ec_records`는 RLS에서 `kind <> 'setting'`을 강제하고(API 키 평문 행 제거), `ec_records_touch` 트리거로 서버 `updated_at`을 기록합니다.
   - 실시간 브로드캐스트(`realtime.messages`)는 인증 기사(`ec_is_authorized_driver()`) 전용 `private: true` 채널(`ec_records_live`)만 허용합니다.
   - 외부 PC 스크립트(`sync-delivery.ps1`, `sync-returns.py`, `sync-delivery-sheet.ps1`)와 Render 봇 호환을 위해 `nk_ec_*`, `nk_sheet_*`, `nk_visit_*`, `nk_bot_*`의 `anon` 실행 권한은 유지하고, `nk_sheet_key_ok` SHA-256 자동 캐시 + 길이 가드로 검증을 강화합니다.

---

## 6. 빌드 · 캐시 · 필수 검증 절차

코드를 수정한 뒤 커밋/배포 전 반드시 아래 순서를 완료합니다.

1. **문법 검사**: 수정한 모든 `.js` 파일에 `node --check <file>.js` 실행.
2. **빌드 목록 & 캐시 버전 동기화**:
   - 새 CSS/JS 파일을 추가했다면 `scripts/build_pages.py`의 `pattern` 정규식과 `required` 배열에 반드시 추가합니다.
   - HTML에서 직접 참조하는 `?v=...` 쿼리스트링도 날짜 기준으로 갱신합니다(GitHub Pages 캐시 대응).
3. **`_site` 빌드 후 테스트 실행 (원본 루트 HTML 직접 테스트 금지)**:
   - `scripts/build_pages.py` (또는 동일 로직)로 `_site`를 빌드한 뒤 `_site`를 서빙해 Playwright 테스트 실행:
     - 페이지 편집기 변경 시: `tests/browser/editor*.spec.cjs`, `review.spec.cjs`, `schedule.spec.cjs`, `audit.spec.cjs`, `status.spec.cjs`, `verify.spec.cjs`
     - 동영상 편집기 변경 시: `tests/browser/video-editor.spec.cjs`, `tests/unit/video-editor-*.test.cjs`
     - 통계/관리자 변경 시: `tests/browser/visitor-analytics.spec.cjs`, `forms.spec.cjs`, `posts-form.spec.cjs`
     - 회원 연동 변경 시: `tests/browser/member-homepage-sync.spec.cjs`, `tests/unit/member-sql-check.cjs`
4. **시각 미리보기 점검**:
   - UI 변경 시 PC(`1280~1536px`)와 모바일(`390px`) 화면에서 겹침·잘림·가로 오버플로·콘솔 에러가 없는지 실제 브라우저로 확인합니다.
5. **Git 커밋 위생**:
   - 작업과 무관한 로컬 임시/미추적 파일(`_site/`, `scripts/__pycache__/`, 수정하지 않은 파일)은 스테이징하지 않고, 변경 대상만 명확히 커밋합니다.

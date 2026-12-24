-- 주문 앱 승인 회원(nk_members.status = 'approved') 홈페이지 로그인 및
-- 자료실 다운로드 · 문의글(QnA) · 견적 요청서 계정 동기화 마이그레이션
--
-- 핵심 원칙:
--   1. 승인 완료('approved') 회원만 잠금 해제 및 계정 소유권 동기화를 허용한다.
--   2. 회원 작성 QnA 글·견적 요청서는 계정 소유권 전용으로 관리한다(비로그인 비밀번호 우회 차단).
--   3. 쓰기 RPC에 p_member_token IS NOT NULL 이 전달됐으나 유효한 승인 회원이 아니면
--      'NK_MEMBER_SESSION_INVALID' 예외로 차단해 비회원 건으로 조용히 저장되는 것을 막는다.
--   4. 공개 RPC 응답에는 member_id UUID, password, download_password, password_hash 를 절대 노출하지 않는다.
--   5. PostgREST 함수 오버로드 모호성 방지를 위해 기존 시그니처를 DROP 한 뒤 새 시그니처를 생성한다.

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- ---------- 1. 테이블 컬럼 및 인덱스 추가 ----------
ALTER TABLE public.total_posts
  ADD COLUMN IF NOT EXISTS member_id uuid REFERENCES public.nk_members(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS total_posts_member_idx
  ON public.total_posts (member_id, created_at DESC)
  WHERE member_id IS NOT NULL;

ALTER TABLE public.nk_proposal_requests
  ADD COLUMN IF NOT EXISTS member_id uuid REFERENCES public.nk_members(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS nk_proposal_requests_member_idx
  ON public.nk_proposal_requests (member_id, created_at DESC)
  WHERE member_id IS NOT NULL;

-- ---------- 2. 내부 전용 승인 회원 검증 헬퍼 ----------
CREATE OR REPLACE FUNCTION public.nk_approved_member_id(p_token uuid)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT m.id
    FROM public.nk_members m
   WHERE p_token IS NOT NULL
     AND m.token = p_token
     AND m.status = 'approved'
   LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.nk_approved_member_id(uuid) FROM PUBLIC, anon, authenticated;

-- ---------- 3. 구 시그니처 제거 (오버로드 모호성 방지) ----------
DROP FUNCTION IF EXISTS public.nk_list_board_posts(text, bigint[], text, integer, integer);
DROP FUNCTION IF EXISTS public.nk_get_public_post(bigint, text);
DROP FUNCTION IF EXISTS public.nk_verify_download_password(bigint, text);
DROP FUNCTION IF EXISTS public.nk_create_qna_post(text, text, text, text, boolean, text, text);
DROP FUNCTION IF EXISTS public.nk_update_qna_post(bigint, text, text, text, text, text, boolean, text, text);
DROP FUNCTION IF EXISTS public.nk_delete_qna_post(bigint, text);
DROP FUNCTION IF EXISTS public.nk_create_proposal_request(text, text, text, text, text, text, text, bigint[], text, text);
DROP FUNCTION IF EXISTS public.nk_update_proposal_request(bigint, text, text, text, text, text, text, text, text, text, bigint[], text, text);

-- ---------- 4. 게시판 목록 조회 RPC ----------
CREATE OR REPLACE FUNCTION public.nk_list_board_posts(
  p_category text DEFAULT NULL,
  p_ids bigint[] DEFAULT NULL,
  p_keyword text DEFAULT NULL,
  p_offset integer DEFAULT 0,
  p_limit integer DEFAULT 10,
  p_member_token uuid DEFAULT NULL,
  p_mine_only boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_limit integer := greatest(1, least(coalesce(p_limit, 10), 50));
  v_offset integer := greatest(0, coalesce(p_offset, 0));
  v_kw text := nullif(btrim(coalesce(p_keyword, '')), '');
  v_member_id uuid := public.nk_approved_member_id(p_member_token);
  v_total bigint := 0;
  v_rows jsonb := '[]'::jsonb;
BEGIN
  IF coalesce(p_mine_only, false) AND v_member_id IS NULL THEN
    RETURN jsonb_build_object('data', '[]'::jsonb, 'count', 0);
  END IF;

  SELECT count(*)
    INTO v_total
    FROM public.total_posts t
   WHERE coalesce(t.is_visible, true) = true
     AND coalesce(t.is_draft, false) = false
     AND (t.publish_at IS NULL OR t.publish_at <= now())
     AND (p_category IS NULL OR t.category = p_category)
     AND (p_ids IS NULL OR t.id = ANY(p_ids))
     AND (v_kw IS NULL OR t.title ILIKE '%' || v_kw || '%')
     AND (NOT coalesce(p_mine_only, false) OR t.member_id = v_member_id);

  SELECT coalesce(jsonb_agg(row_to_json(q)), '[]'::jsonb)
    INTO v_rows
    FROM (
      SELECT
        t.id,
        t.title,
        t.category,
        t.created_at,
        t.link_url,
        coalesce(t.is_secret, false) AS is_secret,
        coalesce(t.download_count, 0) AS download_count,
        coalesce(t.is_notice, false) AS is_notice,
        (v_member_id IS NOT NULL AND t.member_id = v_member_id) AS is_mine
      FROM public.total_posts t
      WHERE coalesce(t.is_visible, true) = true
        AND coalesce(t.is_draft, false) = false
        AND (t.publish_at IS NULL OR t.publish_at <= now())
        AND (p_category IS NULL OR t.category = p_category)
        AND (p_ids IS NULL OR t.id = ANY(p_ids))
        AND (v_kw IS NULL OR t.title ILIKE '%' || v_kw || '%')
        AND (NOT coalesce(p_mine_only, false) OR t.member_id = v_member_id)
      ORDER BY
        coalesce(t.is_notice, false) DESC,
        CASE WHEN p_category = 'reference' THEN t.title END ASC,
        t.created_at DESC
      OFFSET v_offset
      LIMIT v_limit
    ) q;

  RETURN jsonb_build_object('data', v_rows, 'count', v_total);
END;
$$;

-- ---------- 5. 게시글 상세 조회 RPC ----------
CREATE OR REPLACE FUNCTION public.nk_get_public_post(
  p_post_id bigint,
  p_password text DEFAULT NULL,
  p_member_token uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r public.total_posts%ROWTYPE;
  v_is_admin boolean := public.is_nk_admin();
  v_member_id uuid := public.nk_approved_member_id(p_member_token);
  v_is_owner boolean;
  v_unpublished boolean;
  v_has_pw boolean;
  v_has_dl_pw boolean;
  v_is_member_qna boolean;
  v_is_visitor_qna boolean;
  v_pw_given boolean := coalesce(btrim(p_password), '') <> '';
  v_pw_ok boolean;
  v_dl_unlocked boolean;
BEGIN
  SELECT * INTO r FROM public.total_posts WHERE id = p_post_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('not_found', true);
  END IF;

  v_unpublished := (r.is_visible IS FALSE)
    OR (r.is_draft IS TRUE)
    OR (r.publish_at IS NOT NULL AND r.publish_at > now());

  IF v_unpublished AND NOT v_is_admin THEN
    RETURN jsonb_build_object(
      'id', r.id,
      'unpublished', true
    );
  END IF;

  v_has_pw := coalesce(btrim(r.password), '') <> '';
  v_has_dl_pw := coalesce(btrim(r.download_password), '') <> '';
  v_is_owner := (v_member_id IS NOT NULL AND r.member_id = v_member_id);
  v_is_member_qna := (
    r.member_id IS NOT NULL
    AND coalesce(r.category, '') = 'qna'
    AND coalesce(r.is_notice, false) = false
  );
  v_is_visitor_qna := (
    r.member_id IS NULL
    AND public.nk_is_visitor_qna_post(
      r.category, r.is_notice, r.is_visible, r.is_draft, r.publish_at,
      r.password, r.video_url, r.download_password, r.link_url
    )
  );
  v_pw_ok := v_is_admin
    OR v_is_owner
    OR (r.member_id IS NULL AND v_has_pw AND v_pw_given AND btrim(p_password) = btrim(r.password));
  v_dl_unlocked := v_is_admin OR (v_member_id IS NOT NULL) OR NOT v_has_dl_pw;

  IF coalesce(r.is_secret, false) AND NOT v_pw_ok THEN
    RETURN jsonb_build_object(
      'id', r.id,
      'created_at', r.created_at,
      'title', r.title,
      'content', NULL,
      'image_url', NULL,
      'category', r.category,
      'thumbnail_url', NULL,
      'link_url', r.link_url,
      'order_num', r.order_num,
      'video_url', NULL,
      'is_visible', r.is_visible,
      'is_secret', true,
      'download_count', coalesce(r.download_count, 0),
      'is_notice', coalesce(r.is_notice, false),
      'publish_at', r.publish_at,
      'is_draft', coalesce(r.is_draft, false),
      'has_post_lock', v_has_pw,
      'has_dl_lock', v_has_dl_pw,
      'dl_unlocked', v_dl_unlocked,
      'is_visitor_qna', v_is_visitor_qna,
      'is_member_qna', v_is_member_qna,
      'is_mine', v_is_owner,
      'locked', true,
      'pw_verified', false,
      'pw_mismatch', (r.member_id IS NULL AND v_pw_given)
    );
  END IF;

  RETURN jsonb_build_object(
    'id', r.id,
    'created_at', r.created_at,
    'title', r.title,
    'content', r.content,
    'image_url', r.image_url,
    'category', r.category,
    'thumbnail_url', r.thumbnail_url,
    'link_url', r.link_url,
    'order_num', r.order_num,
    'video_url', r.video_url,
    'is_visible', r.is_visible,
    'is_secret', coalesce(r.is_secret, false),
    'download_count', coalesce(r.download_count, 0),
    'is_notice', coalesce(r.is_notice, false),
    'publish_at', r.publish_at,
    'is_draft', coalesce(r.is_draft, false),
    'has_post_lock', v_has_pw,
    'has_dl_lock', v_has_dl_pw,
    'dl_unlocked', v_dl_unlocked,
    'is_visitor_qna', v_is_visitor_qna,
    'is_member_qna', v_is_member_qna,
    'is_mine', v_is_owner,
    'locked', false,
    'pw_verified', v_pw_ok,
    'pw_mismatch', (r.member_id IS NULL AND v_pw_given AND NOT v_pw_ok)
  );
END;
$$;

-- ---------- 6. 게시글 비밀번호 / 다운로드 비밀번호 검증 RPC ----------
CREATE OR REPLACE FUNCTION public.nk_verify_post_password(
  p_post_id bigint,
  p_password text
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r public.total_posts%ROWTYPE;
BEGIN
  SELECT * INTO r FROM public.total_posts WHERE id = p_post_id;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  IF r.member_id IS NOT NULL THEN
    RETURN false;
  END IF;
  IF NOT public.nk_is_visitor_qna_post(
    r.category, r.is_notice, r.is_visible, r.is_draft, r.publish_at,
    r.password, r.video_url, r.download_password, r.link_url
  ) THEN
    RETURN false;
  END IF;
  RETURN coalesce(btrim(p_password), '') <> '' AND btrim(p_password) = btrim(r.password);
END;
$$;

CREATE OR REPLACE FUNCTION public.nk_verify_download_password(
  p_post_id bigint,
  p_password text,
  p_member_token uuid DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r public.total_posts%ROWTYPE;
BEGIN
  SELECT * INTO r FROM public.total_posts WHERE id = p_post_id;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  IF public.is_nk_admin() THEN
    RETURN true;
  END IF;
  IF (r.is_visible IS FALSE) OR (r.is_draft IS TRUE) OR (r.publish_at IS NOT NULL AND r.publish_at > now()) THEN
    RETURN false;
  END IF;
  IF public.nk_approved_member_id(p_member_token) IS NOT NULL THEN
    RETURN true;
  END IF;
  IF coalesce(btrim(r.download_password), '') = '' THEN
    RETURN true;
  END IF;
  RETURN coalesce(btrim(p_password), '') <> '' AND btrim(p_password) = btrim(r.download_password);
END;
$$;

-- ---------- 7. 문의사항(QnA) 작성 / 수정 / 삭제 RPC ----------
CREATE OR REPLACE FUNCTION public.nk_create_qna_post(
  p_title text,
  p_content text,
  p_author text,
  p_password text,
  p_is_secret boolean DEFAULT false,
  p_image_url text DEFAULT NULL,
  p_thumbnail_url text DEFAULT NULL,
  p_member_token uuid DEFAULT NULL
)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_title text := btrim(coalesce(p_title, ''));
  v_author text := btrim(coalesce(p_author, ''));
  v_pw text := btrim(coalesce(p_password, ''));
  v_member_id uuid := NULL;
  v_new_id bigint;
BEGIN
  IF p_member_token IS NOT NULL THEN
    v_member_id := public.nk_approved_member_id(p_member_token);
    IF v_member_id IS NULL THEN
      RAISE EXCEPTION 'NK_MEMBER_SESSION_INVALID';
    END IF;
  END IF;

  IF v_title = '' THEN
    RAISE EXCEPTION '제목을 입력해주세요.';
  END IF;
  IF length(v_title) > 300 THEN
    RAISE EXCEPTION '제목은 300자 이내로 입력해주세요.';
  END IF;
  IF v_member_id IS NULL THEN
    IF v_pw = '' THEN
      RAISE EXCEPTION '비밀번호를 입력해주세요.';
    END IF;
    IF length(v_pw) > 100 THEN
      RAISE EXCEPTION '비밀번호는 100자 이내로 입력해주세요.';
    END IF;
  END IF;
  IF v_author ~* '^https?://' OR v_author ~* '^(관리자|뉴키즈|new\s*kids|admin)$' THEN
    RAISE EXCEPTION '사용할 수 없는 작성자 이름입니다.';
  END IF;
  IF length(v_author) > 80 THEN
    RAISE EXCEPTION '작성자 이름은 80자 이내로 입력해주세요.';
  END IF;

  INSERT INTO public.total_posts (
    title,
    content,
    category,
    link_url,
    password,
    member_id,
    is_secret,
    image_url,
    thumbnail_url,
    is_visible,
    is_draft,
    is_notice,
    order_num,
    video_url,
    download_password,
    publish_at
  ) VALUES (
    v_title,
    coalesce(p_content, ''),
    'qna',
    nullif(v_author, ''),
    CASE WHEN v_member_id IS NOT NULL THEN NULL ELSE v_pw END,
    v_member_id,
    coalesce(p_is_secret, false),
    nullif(btrim(coalesce(p_image_url, '')), ''),
    nullif(btrim(coalesce(p_thumbnail_url, '')), ''),
    true,
    false,
    false,
    0,
    NULL,
    NULL,
    NULL
  )
  RETURNING id INTO v_new_id;

  RETURN v_new_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.nk_update_qna_post(
  p_post_id bigint,
  p_current_password text,
  p_title text,
  p_content text,
  p_author text,
  p_new_password text,
  p_is_secret boolean DEFAULT false,
  p_image_url text DEFAULT NULL,
  p_thumbnail_url text DEFAULT NULL,
  p_member_token uuid DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r public.total_posts%ROWTYPE;
  v_member_id uuid := NULL;
  v_is_owner boolean := false;
  v_cur_pw text := btrim(coalesce(p_current_password, ''));
  v_title text := btrim(coalesce(p_title, ''));
  v_author text := btrim(coalesce(p_author, ''));
  v_new_pw text := btrim(coalesce(p_new_password, ''));
BEGIN
  IF p_member_token IS NOT NULL THEN
    v_member_id := public.nk_approved_member_id(p_member_token);
    IF v_member_id IS NULL THEN
      RAISE EXCEPTION 'NK_MEMBER_SESSION_INVALID';
    END IF;
  END IF;

  SELECT * INTO r FROM public.total_posts WHERE id = p_post_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION '게시글을 찾을 수 없습니다.';
  END IF;

  v_is_owner := (v_member_id IS NOT NULL AND r.member_id = v_member_id);

  IF v_is_owner THEN
    IF coalesce(r.category, '') <> 'qna' OR coalesce(r.is_notice, false) THEN
      RAISE EXCEPTION '수정 권한이 없는 게시글입니다.';
    END IF;
  ELSE
    IF r.member_id IS NOT NULL OR NOT public.nk_is_visitor_qna_post(
      r.category, r.is_notice, r.is_visible, r.is_draft, r.publish_at,
      r.password, r.video_url, r.download_password, r.link_url
    ) THEN
      RAISE EXCEPTION '수정 권한이 없는 게시글입니다.';
    END IF;
    IF v_cur_pw = '' OR v_cur_pw <> btrim(r.password) THEN
      RAISE EXCEPTION '비밀번호가 일치하지 않습니다.';
    END IF;
    IF v_new_pw = '' OR length(v_new_pw) > 100 THEN
      RAISE EXCEPTION '비밀번호를 1~100자 이내로 입력해주세요.';
    END IF;
  END IF;

  IF v_title = '' OR length(v_title) > 300 THEN
    RAISE EXCEPTION '제목을 1~300자 이내로 입력해주세요.';
  END IF;
  IF v_author ~* '^https?://' OR v_author ~* '^(관리자|뉴키즈|new\s*kids|admin)$' OR length(v_author) > 80 THEN
    RAISE EXCEPTION '사용할 수 없는 작성자 이름입니다.';
  END IF;

  UPDATE public.total_posts
     SET title = v_title,
         content = coalesce(p_content, ''),
         link_url = nullif(v_author, ''),
         password = CASE WHEN v_is_owner THEN NULL ELSE v_new_pw END,
         is_secret = coalesce(p_is_secret, false),
         image_url = nullif(btrim(coalesce(p_image_url, '')), ''),
         thumbnail_url = nullif(btrim(coalesce(p_thumbnail_url, '')), '')
   WHERE id = p_post_id
     AND category = 'qna';

  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.nk_delete_qna_post(
  p_post_id bigint,
  p_password text,
  p_member_token uuid DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r public.total_posts%ROWTYPE;
  v_member_id uuid := NULL;
  v_is_owner boolean := false;
  v_pw text := btrim(coalesce(p_password, ''));
BEGIN
  IF p_member_token IS NOT NULL THEN
    v_member_id := public.nk_approved_member_id(p_member_token);
    IF v_member_id IS NULL THEN
      RAISE EXCEPTION 'NK_MEMBER_SESSION_INVALID';
    END IF;
  END IF;

  SELECT * INTO r FROM public.total_posts WHERE id = p_post_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION '게시글을 찾을 수 없습니다.';
  END IF;

  v_is_owner := (v_member_id IS NOT NULL AND r.member_id = v_member_id);

  IF v_is_owner THEN
    IF coalesce(r.category, '') <> 'qna' OR coalesce(r.is_notice, false) THEN
      RAISE EXCEPTION '삭제 권한이 없는 게시글입니다.';
    END IF;
  ELSE
    IF r.member_id IS NOT NULL OR NOT public.nk_is_visitor_qna_post(
      r.category, r.is_notice, r.is_visible, r.is_draft, r.publish_at,
      r.password, r.video_url, r.download_password, r.link_url
    ) THEN
      RAISE EXCEPTION '삭제 권한이 없는 게시글입니다.';
    END IF;
    IF v_pw = '' OR v_pw <> btrim(r.password) THEN
      RAISE EXCEPTION '비밀번호가 일치하지 않습니다.';
    END IF;
  END IF;

  DELETE FROM public.total_posts
   WHERE id = p_post_id
     AND category = 'qna';

  RETURN true;
END;
$$;

-- ---------- 8. 견적 요청서 작성 / 조회 / 수정 RPC ----------
CREATE OR REPLACE FUNCTION public.nk_create_proposal_request(
  p_won_name text,
  p_manager_name text,
  p_phone text,
  p_email text,
  p_region text,
  p_visit_date text,
  p_items_text text,
  p_item_post_ids bigint[],
  p_inquiry text,
  p_password text,
  p_member_token uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_member_id uuid := NULL;
  v_won text := btrim(coalesce(p_won_name, ''));
  v_manager text := btrim(coalesce(p_manager_name, ''));
  v_phone text := btrim(coalesce(p_phone, ''));
  v_phone_digits text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  v_email text := nullif(btrim(coalesce(p_email, '')), '');
  v_region text := btrim(coalesce(p_region, ''));
  v_visit_raw text := nullif(btrim(coalesce(p_visit_date, '')), '');
  v_visit_date date := NULL;
  v_items text := btrim(coalesce(p_items_text, ''));
  v_ids bigint[] := COALESCE(p_item_post_ids, '{}'::bigint[]);
  v_inquiry text := nullif(btrim(coalesce(p_inquiry, '')), '');
  v_pw text := btrim(coalesce(p_password, ''));
  v_pw_hash text;
  v_code text;
  v_row public.nk_proposal_requests%ROWTYPE;
BEGIN
  IF p_member_token IS NOT NULL THEN
    v_member_id := public.nk_approved_member_id(p_member_token);
    IF v_member_id IS NULL THEN
      RAISE EXCEPTION 'NK_MEMBER_SESSION_INVALID';
    END IF;
  END IF;

  IF v_won = '' OR length(v_won) > 120 THEN
    RAISE EXCEPTION '원명을 1~120자 이내로 입력해 주세요.';
  END IF;
  IF v_manager = '' OR length(v_manager) > 80 THEN
    RAISE EXCEPTION '담당자 성함을 1~80자 이내로 입력해 주세요.';
  END IF;
  IF length(v_phone_digits) < 8 OR length(v_phone_digits) > 15 THEN
    RAISE EXCEPTION '올바른 연락처를 입력해 주세요.';
  END IF;
  IF v_email IS NOT NULL AND (length(v_email) > 200 OR v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') THEN
    RAISE EXCEPTION '올바른 이메일 주소를 입력해 주세요.';
  END IF;
  IF v_region = '' OR length(v_region) > 120 THEN
    RAISE EXCEPTION '지역을 1~120자 이내로 입력해 주세요.';
  END IF;
  IF v_visit_raw IS NOT NULL THEN
    IF v_visit_raw !~ '^\d{4}-\d{2}-\d{2}$' THEN
      RAISE EXCEPTION '희망 방문상담 날짜 형식을 확인해 주세요.';
    END IF;
    v_visit_date := v_visit_raw::date;
  END IF;
  IF v_items = '' OR length(v_items) > 8000 THEN
    RAISE EXCEPTION '최소 1개 이상의 프로그램을 선택해 주세요.';
  END IF;
  IF array_length(v_ids, 1) > 200 THEN
    RAISE EXCEPTION '선택 가능한 프로그램 개수를 초과했습니다.';
  END IF;
  IF v_inquiry IS NOT NULL AND length(v_inquiry) > 4000 THEN
    RAISE EXCEPTION '문의 내용은 4,000자 이내로 입력해 주세요.';
  END IF;

  IF v_member_id IS NOT NULL THEN
    -- 회원 작성 견적은 계정 소유권 전용: 추측 불가능한 랜덤 해시를 NOT NULL 컬럼에 저장
    v_pw_hash := extensions.crypt(encode(extensions.gen_random_bytes(24), 'hex'), extensions.gen_salt('bf'));
  ELSE
    IF length(v_pw) < 4 OR length(v_pw) > 64 THEN
      RAISE EXCEPTION '조회·수정용 비밀번호는 4~64자로 입력해 주세요.';
    END IF;
    v_pw_hash := extensions.crypt(v_pw, extensions.gen_salt('bf'));
  END IF;

  v_code := public.nk_generate_proposal_receipt_code();

  INSERT INTO public.nk_proposal_requests (
    receipt_code, won_name, manager_name, phone, phone_digits,
    email, region, visit_date, items_text, item_post_ids,
    inquiry, password_hash, member_id
  ) VALUES (
    v_code, v_won, v_manager, v_phone, v_phone_digits,
    v_email, v_region, v_visit_date, v_items, v_ids,
    v_inquiry, v_pw_hash, v_member_id
  )
  RETURNING * INTO v_row;

  RETURN public.nk_proposal_public_json(v_row);
END;
$$;

CREATE OR REPLACE FUNCTION public.nk_update_proposal_request(
  p_id bigint,
  p_receipt_code text,
  p_current_password text,
  p_won_name text,
  p_manager_name text,
  p_phone text,
  p_email text,
  p_region text,
  p_visit_date text,
  p_items_text text,
  p_item_post_ids bigint[],
  p_inquiry text,
  p_new_password text DEFAULT NULL,
  p_member_token uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_member_id uuid := NULL;
  v_is_owner boolean := false;
  v_row public.nk_proposal_requests%ROWTYPE;
  v_code text := upper(btrim(coalesce(p_receipt_code, '')));
  v_cur_pw text := btrim(coalesce(p_current_password, ''));
  v_new_pw text := nullif(btrim(coalesce(p_new_password, '')), '');
  v_won text := btrim(coalesce(p_won_name, ''));
  v_manager text := btrim(coalesce(p_manager_name, ''));
  v_phone text := btrim(coalesce(p_phone, ''));
  v_phone_digits text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  v_email text := nullif(btrim(coalesce(p_email, '')), '');
  v_region text := btrim(coalesce(p_region, ''));
  v_visit_raw text := nullif(btrim(coalesce(p_visit_date, '')), '');
  v_visit_date date := NULL;
  v_items text := btrim(coalesce(p_items_text, ''));
  v_ids bigint[] := COALESCE(p_item_post_ids, '{}'::bigint[]);
  v_inquiry text := nullif(btrim(coalesce(p_inquiry, '')), '');
BEGIN
  IF p_member_token IS NOT NULL THEN
    v_member_id := public.nk_approved_member_id(p_member_token);
    IF v_member_id IS NULL THEN
      RAISE EXCEPTION 'NK_MEMBER_SESSION_INVALID';
    END IF;
  END IF;

  IF p_id IS NULL OR v_code = '' THEN
    RAISE EXCEPTION '수정할 견적 요청 정보가 올바르지 않습니다.';
  END IF;

  SELECT * INTO v_row
    FROM public.nk_proposal_requests
   WHERE id = p_id
     AND upper(receipt_code) = v_code
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION '접수번호 또는 비밀번호가 일치하지 않습니다.';
  END IF;

  v_is_owner := (v_member_id IS NOT NULL AND v_row.member_id = v_member_id);

  IF NOT v_is_owner THEN
    IF v_row.member_id IS NOT NULL THEN
      RAISE EXCEPTION '회원 계정으로 로그인해야 수정할 수 있는 견적 요청입니다.';
    END IF;
    IF length(v_cur_pw) < 4 THEN
      RAISE EXCEPTION '현재 비밀번호를 입력해 주세요.';
    END IF;
    IF v_row.password_hash <> extensions.crypt(v_cur_pw, v_row.password_hash) THEN
      RAISE EXCEPTION '접수번호 또는 비밀번호가 일치하지 않습니다.';
    END IF;
  END IF;

  IF v_row.status IN ('완료', '취소') THEN
    RAISE EXCEPTION '이미 %된 견적 요청은 수정할 수 없습니다. 변경이 필요하시면 전화로 문의해 주세요.', v_row.status;
  END IF;

  IF v_won = '' OR length(v_won) > 120 THEN
    RAISE EXCEPTION '원명을 1~120자 이내로 입력해 주세요.';
  END IF;
  IF v_manager = '' OR length(v_manager) > 80 THEN
    RAISE EXCEPTION '담당자 성함을 1~80자 이내로 입력해 주세요.';
  END IF;
  IF length(v_phone_digits) < 8 OR length(v_phone_digits) > 15 THEN
    RAISE EXCEPTION '올바른 연락처를 입력해 주세요.';
  END IF;
  IF v_email IS NOT NULL AND (length(v_email) > 200 OR v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') THEN
    RAISE EXCEPTION '올바른 이메일 주소를 입력해 주세요.';
  END IF;
  IF v_region = '' OR length(v_region) > 120 THEN
    RAISE EXCEPTION '지역을 1~120자 이내로 입력해 주세요.';
  END IF;
  IF v_visit_raw IS NOT NULL THEN
    IF v_visit_raw !~ '^\d{4}-\d{2}-\d{2}$' THEN
      RAISE EXCEPTION '희망 방문상담 날짜 형식을 확인해 주세요.';
    END IF;
    v_visit_date := v_visit_raw::date;
  END IF;
  IF v_items = '' OR length(v_items) > 8000 THEN
    RAISE EXCEPTION '최소 1개 이상의 프로그램을 선택해 주세요.';
  END IF;
  IF array_length(v_ids, 1) > 200 THEN
    RAISE EXCEPTION '선택 가능한 프로그램 개수를 초과했습니다.';
  END IF;
  IF v_inquiry IS NOT NULL AND length(v_inquiry) > 4000 THEN
    RAISE EXCEPTION '문의 내용은 4,000자 이내로 입력해 주세요.';
  END IF;
  IF NOT v_is_owner AND v_new_pw IS NOT NULL AND (length(v_new_pw) < 4 OR length(v_new_pw) > 64) THEN
    RAISE EXCEPTION '새 비밀번호는 4~64자로 입력해 주세요.';
  END IF;

  UPDATE public.nk_proposal_requests
     SET won_name = v_won,
         manager_name = v_manager,
         phone = v_phone,
         phone_digits = v_phone_digits,
         email = v_email,
         region = v_region,
         visit_date = v_visit_date,
         items_text = v_items,
         item_post_ids = v_ids,
         inquiry = v_inquiry,
         password_hash = CASE
           WHEN NOT v_is_owner AND v_new_pw IS NOT NULL THEN extensions.crypt(v_new_pw, extensions.gen_salt('bf'))
           ELSE password_hash
         END,
         revision_count = revision_count + 1,
         updated_at = now()
   WHERE id = v_row.id
   RETURNING * INTO v_row;

  RETURN public.nk_proposal_public_json(v_row);
END;
$$;

-- ---------- 9. 비회원 조회 / 관리자 임시 비밀번호 발급의 회원 소유 건 차단 ----------
CREATE OR REPLACE FUNCTION public.nk_lookup_proposal_requests(
  p_identifier text,
  p_password text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_ident text := btrim(coalesce(p_identifier, ''));
  v_digits text := regexp_replace(v_ident, '[^0-9]', '', 'g');
  v_pw text := btrim(coalesce(p_password, ''));
  v_result jsonb := '[]'::jsonb;
  v_is_code boolean := false;
BEGIN
  IF v_ident = '' THEN
    RAISE EXCEPTION '접수번호 또는 연락처를 입력해 주세요.';
  END IF;
  IF length(v_pw) < 4 OR length(v_pw) > 64 THEN
    RAISE EXCEPTION '비밀번호(4자리 이상)를 입력해 주세요.';
  END IF;

  v_is_code := upper(v_ident) LIKE 'NKQ-%' OR v_ident ~ '[A-Za-z]';

  IF v_is_code THEN
    SELECT COALESCE(jsonb_agg(public.nk_proposal_public_json(r) ORDER BY r.created_at DESC), '[]'::jsonb)
      INTO v_result
      FROM (
        SELECT *
          FROM public.nk_proposal_requests
         WHERE upper(receipt_code) = upper(v_ident)
           AND member_id IS NULL
         LIMIT 1
      ) r
     WHERE r.password_hash = extensions.crypt(v_pw, r.password_hash);
  ELSE
    IF length(v_digits) < 8 OR length(v_digits) > 15 THEN
      RAISE EXCEPTION '접수번호(NKQ-...) 또는 올바른 연락처를 입력해 주세요.';
    END IF;
    SELECT COALESCE(jsonb_agg(public.nk_proposal_public_json(r) ORDER BY r.created_at DESC), '[]'::jsonb)
      INTO v_result
      FROM (
        SELECT *
          FROM public.nk_proposal_requests
         WHERE phone_digits = v_digits
           AND member_id IS NULL
         ORDER BY created_at DESC
         LIMIT 30
      ) r
     WHERE r.password_hash = extensions.crypt(v_pw, r.password_hash);
  END IF;

  IF jsonb_array_length(v_result) = 0 THEN
    RAISE EXCEPTION '일치하는 견적 요청 내역이 없습니다. 접수번호(또는 연락처)와 비밀번호를 확인해 주세요.';
  END IF;

  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.nk_admin_reset_proposal_password(p_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_bytes bytea;
  v_temp_pw text := '';
  v_i integer;
  v_row public.nk_proposal_requests%ROWTYPE;
BEGIN
  IF NOT public.is_nk_admin() THEN
    RAISE EXCEPTION 'administrator access required';
  END IF;

  IF p_id IS NULL THEN
    RAISE EXCEPTION '대상 견적 요청 ID가 올바르지 않습니다.';
  END IF;

  SELECT * INTO v_row FROM public.nk_proposal_requests WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION '해당 견적 요청을 찾을 수 없습니다.';
  END IF;
  IF v_row.member_id IS NOT NULL THEN
    RAISE EXCEPTION '회원 계정으로 접수된 견적 요청은 임시 비밀번호를 발급할 수 없습니다.';
  END IF;

  v_bytes := extensions.gen_random_bytes(8);
  FOR v_i IN 0..7 LOOP
    v_temp_pw := v_temp_pw || substr(v_alphabet, (get_byte(v_bytes, v_i) % length(v_alphabet)) + 1, 1);
  END LOOP;

  UPDATE public.nk_proposal_requests
     SET password_hash = extensions.crypt(v_temp_pw, extensions.gen_salt('bf')),
         updated_at = now()
   WHERE id = p_id
   RETURNING * INTO v_row;

  INSERT INTO public.admin_activity_logs (admin_email, action_type, details)
  VALUES (
    lower(coalesce(auth.jwt() ->> 'email', '')),
    'RESET_PROPOSAL_TEMP_PASSWORD',
    jsonb_build_object('id', v_row.id, 'receipt_code', v_row.receipt_code)
  );

  RETURN jsonb_build_object(
    'id', v_row.id,
    'receipt_code', v_row.receipt_code,
    'won_name', v_row.won_name,
    'temp_password', v_temp_pw,
    'lookup_url', 'https://n-kids.github.io/newkids/proposal?mode=lookup&code=' || v_row.receipt_code,
    'updated_at', v_row.updated_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.nk_lookup_proposal_requests(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.nk_lookup_proposal_requests(text, text) TO anon, authenticated;
REVOKE ALL ON FUNCTION public.nk_admin_reset_proposal_password(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.nk_admin_reset_proposal_password(bigint) TO authenticated;

-- ---------- 10. 승인 회원 본인 견적 요청 목록 조회 RPC ----------
CREATE OR REPLACE FUNCTION public.nk_my_proposal_requests(
  p_member_token uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_member_id uuid := public.nk_approved_member_id(p_member_token);
BEGIN
  IF v_member_id IS NULL THEN
    RETURN '[]'::jsonb;
  END IF;

  RETURN COALESCE((
    SELECT jsonb_agg(public.nk_proposal_public_json(r) ORDER BY r.created_at DESC)
      FROM (
        SELECT *
          FROM public.nk_proposal_requests
         WHERE member_id = v_member_id
         ORDER BY created_at DESC
         LIMIT 50
      ) r
  ), '[]'::jsonb);
END;
$$;

-- ---------- 10. 함수 실행 권한 설정 ----------
REVOKE ALL ON FUNCTION
  public.nk_list_board_posts(text, bigint[], text, integer, integer, uuid, boolean),
  public.nk_get_public_post(bigint, text, uuid),
  public.nk_verify_post_password(bigint, text),
  public.nk_verify_download_password(bigint, text, uuid),
  public.nk_create_qna_post(text, text, text, text, boolean, text, text, uuid),
  public.nk_update_qna_post(bigint, text, text, text, text, text, boolean, text, text, uuid),
  public.nk_delete_qna_post(bigint, text, uuid),
  public.nk_create_proposal_request(text, text, text, text, text, text, text, bigint[], text, text, uuid),
  public.nk_update_proposal_request(bigint, text, text, text, text, text, text, text, text, text, bigint[], text, text, uuid),
  public.nk_my_proposal_requests(uuid)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION
  public.nk_list_board_posts(text, bigint[], text, integer, integer, uuid, boolean),
  public.nk_get_public_post(bigint, text, uuid),
  public.nk_verify_post_password(bigint, text),
  public.nk_verify_download_password(bigint, text, uuid),
  public.nk_create_qna_post(text, text, text, text, boolean, text, text, uuid),
  public.nk_update_qna_post(bigint, text, text, text, text, text, boolean, text, text, uuid),
  public.nk_delete_qna_post(bigint, text, uuid),
  public.nk_create_proposal_request(text, text, text, text, text, text, text, bigint[], text, text, uuid),
  public.nk_update_proposal_request(bigint, text, text, text, text, text, text, text, text, text, bigint[], text, text, uuid),
  public.nk_my_proposal_requests(uuid)
TO anon, authenticated;

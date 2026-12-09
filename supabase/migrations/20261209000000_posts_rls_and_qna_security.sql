-- 1) total_posts 비밀번호 존재 여부 파생 컬럼 추가 (평문 비밀번호 컬럼을 클라이언트에 노출하지 않기 위함)
ALTER TABLE public.total_posts
  ADD COLUMN IF NOT EXISTS has_post_lock boolean
    GENERATED ALWAYS AS (coalesce(btrim(password), '') <> '') STORED,
  ADD COLUMN IF NOT EXISTS has_dl_lock boolean
    GENERATED ALWAYS AS (coalesce(btrim(download_password), '') <> '') STORED;

-- 2) 일반 방문자(비로그인)가 작성한 문의사항(qna) 게시글 판별 헬퍼
CREATE OR REPLACE FUNCTION public.nk_is_visitor_qna_post(
  p_category text,
  p_is_notice boolean,
  p_is_visible boolean,
  p_is_draft boolean,
  p_publish_at timestamptz,
  p_password text,
  p_video_url text,
  p_download_password text,
  p_link_url text
)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT
    coalesce(p_category, '') = 'qna'
    AND coalesce(p_is_notice, false) = false
    AND coalesce(p_is_visible, true) = true
    AND coalesce(p_is_draft, false) = false
    AND (p_publish_at IS NULL OR p_publish_at <= now())
    AND coalesce(btrim(p_password), '') <> ''
    AND coalesce(btrim(p_video_url), '') = ''
    AND coalesce(btrim(p_download_password), '') = ''
    AND coalesce(btrim(p_link_url), '') !~* '^https?://'
    AND coalesce(btrim(p_link_url), '') !~* '^(관리자|뉴키즈|new\s*kids|admin)$';
$$;

-- 3) 게시판 목록 조회 RPC (비밀 문의글도 제목·작성자 목록은 표시하되 본문·첨부·비밀번호는 절대 노출하지 않음)
CREATE OR REPLACE FUNCTION public.nk_list_board_posts(
  p_category text DEFAULT NULL,
  p_ids bigint[] DEFAULT NULL,
  p_keyword text DEFAULT NULL,
  p_offset integer DEFAULT 0,
  p_limit integer DEFAULT 10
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
  v_total bigint := 0;
  v_rows jsonb := '[]'::jsonb;
BEGIN
  SELECT count(*)
    INTO v_total
    FROM public.total_posts t
   WHERE coalesce(t.is_visible, true) = true
     AND coalesce(t.is_draft, false) = false
     AND (t.publish_at IS NULL OR t.publish_at <= now())
     AND (p_category IS NULL OR t.category = p_category)
     AND (p_ids IS NULL OR t.id = ANY(p_ids))
     AND (v_kw IS NULL OR t.title ILIKE '%' || v_kw || '%');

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
        coalesce(t.is_notice, false) AS is_notice
      FROM public.total_posts t
      WHERE coalesce(t.is_visible, true) = true
        AND coalesce(t.is_draft, false) = false
        AND (t.publish_at IS NULL OR t.publish_at <= now())
        AND (p_category IS NULL OR t.category = p_category)
        AND (p_ids IS NULL OR t.id = ANY(p_ids))
        AND (v_kw IS NULL OR t.title ILIKE '%' || v_kw || '%')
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

-- 4) 게시글 단건 상세 조회 & 비밀글 비밀번호 검증 RPC (password, download_password는 절대 반환하지 않음)
CREATE OR REPLACE FUNCTION public.nk_get_public_post(
  p_post_id bigint,
  p_password text DEFAULT NULL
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
  v_unpublished boolean;
  v_has_pw boolean;
  v_has_dl_pw boolean;
  v_is_visitor_qna boolean;
  v_pw_given boolean := coalesce(btrim(p_password), '') <> '';
  v_pw_ok boolean;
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
  v_is_visitor_qna := public.nk_is_visitor_qna_post(
    r.category, r.is_notice, r.is_visible, r.is_draft, r.publish_at,
    r.password, r.video_url, r.download_password, r.link_url
  );
  v_pw_ok := v_is_admin OR (v_has_pw AND v_pw_given AND btrim(p_password) = btrim(r.password));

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
      'is_visitor_qna', v_is_visitor_qna,
      'locked', true,
      'pw_verified', false,
      'pw_mismatch', v_pw_given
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
    'is_visitor_qna', v_is_visitor_qna,
    'locked', false,
    'pw_verified', v_pw_ok,
    'pw_mismatch', (v_pw_given AND NOT v_pw_ok)
  );
END;
$$;

-- 5) 문의글 수정/삭제용 비밀번호 검증 & 자료실 다운로드 비밀번호 검증 RPC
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
  IF public.is_nk_admin() THEN
    RETURN true;
  END IF;
  IF (r.is_visible IS FALSE) OR (r.is_draft IS TRUE) OR (r.publish_at IS NOT NULL AND r.publish_at > now()) THEN
    RETURN false;
  END IF;
  IF coalesce(btrim(r.download_password), '') = '' THEN
    RETURN true;
  END IF;
  RETURN coalesce(btrim(p_password), '') <> '' AND btrim(p_password) = btrim(r.download_password);
END;
$$;

-- 6) 문의사항(qna) 전용 비로그인 작성 / 수정 / 삭제 RPC
CREATE OR REPLACE FUNCTION public.nk_create_qna_post(
  p_title text,
  p_content text,
  p_author text,
  p_password text,
  p_is_secret boolean DEFAULT false,
  p_image_url text DEFAULT NULL,
  p_thumbnail_url text DEFAULT NULL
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
  v_new_id bigint;
BEGIN
  IF v_title = '' THEN
    RAISE EXCEPTION '제목을 입력해주세요.';
  END IF;
  IF length(v_title) > 300 THEN
    RAISE EXCEPTION '제목은 300자 이내로 입력해주세요.';
  END IF;
  IF v_pw = '' THEN
    RAISE EXCEPTION '비밀번호를 입력해주세요.';
  END IF;
  IF length(v_pw) > 100 THEN
    RAISE EXCEPTION '비밀번호는 100자 이내로 입력해주세요.';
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
    v_pw,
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
  p_thumbnail_url text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r public.total_posts%ROWTYPE;
  v_cur_pw text := btrim(coalesce(p_current_password, ''));
  v_title text := btrim(coalesce(p_title, ''));
  v_author text := btrim(coalesce(p_author, ''));
  v_new_pw text := btrim(coalesce(p_new_password, ''));
BEGIN
  SELECT * INTO r FROM public.total_posts WHERE id = p_post_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION '게시글을 찾을 수 없습니다.';
  END IF;
  IF NOT public.nk_is_visitor_qna_post(
    r.category, r.is_notice, r.is_visible, r.is_draft, r.publish_at,
    r.password, r.video_url, r.download_password, r.link_url
  ) THEN
    RAISE EXCEPTION '수정 권한이 없는 게시글입니다.';
  END IF;
  IF v_cur_pw = '' OR v_cur_pw <> btrim(r.password) THEN
    RAISE EXCEPTION '비밀번호가 일치하지 않습니다.';
  END IF;
  IF v_title = '' OR length(v_title) > 300 THEN
    RAISE EXCEPTION '제목을 1~300자 이내로 입력해주세요.';
  END IF;
  IF v_new_pw = '' OR length(v_new_pw) > 100 THEN
    RAISE EXCEPTION '비밀번호를 1~100자 이내로 입력해주세요.';
  END IF;
  IF v_author ~* '^https?://' OR v_author ~* '^(관리자|뉴키즈|new\s*kids|admin)$' OR length(v_author) > 80 THEN
    RAISE EXCEPTION '사용할 수 없는 작성자 이름입니다.';
  END IF;

  UPDATE public.total_posts
     SET title = v_title,
         content = coalesce(p_content, ''),
         link_url = nullif(v_author, ''),
         password = v_new_pw,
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
  p_password text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r public.total_posts%ROWTYPE;
  v_pw text := btrim(coalesce(p_password, ''));
BEGIN
  SELECT * INTO r FROM public.total_posts WHERE id = p_post_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION '게시글을 찾을 수 없습니다.';
  END IF;
  IF NOT public.nk_is_visitor_qna_post(
    r.category, r.is_notice, r.is_visible, r.is_draft, r.publish_at,
    r.password, r.video_url, r.download_password, r.link_url
  ) THEN
    RAISE EXCEPTION '삭제 권한이 없는 게시글입니다.';
  END IF;
  IF v_pw = '' OR v_pw <> btrim(r.password) THEN
    RAISE EXCEPTION '비밀번호가 일치하지 않습니다.';
  END IF;

  DELETE FROM public.total_posts
   WHERE id = p_post_id
     AND category = 'qna';

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION
  public.nk_is_visitor_qna_post(text, boolean, boolean, boolean, timestamptz, text, text, text, text),
  public.nk_list_board_posts(text, bigint[], text, integer, integer),
  public.nk_get_public_post(bigint, text),
  public.nk_verify_post_password(bigint, text),
  public.nk_verify_download_password(bigint, text),
  public.nk_create_qna_post(text, text, text, text, boolean, text, text),
  public.nk_update_qna_post(bigint, text, text, text, text, text, boolean, text, text),
  public.nk_delete_qna_post(bigint, text)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION
  public.nk_list_board_posts(text, bigint[], text, integer, integer),
  public.nk_get_public_post(bigint, text),
  public.nk_verify_post_password(bigint, text),
  public.nk_verify_download_password(bigint, text),
  public.nk_create_qna_post(text, text, text, text, boolean, text, text),
  public.nk_update_qna_post(bigint, text, text, text, text, text, boolean, text, text),
  public.nk_delete_qna_post(bigint, text)
TO anon, authenticated;

-- 7) page_contents RLS 활성화 및 관리자 전용 제한 (미사용 레거시 테이블 잠금)
ALTER TABLE public.page_contents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.page_contents FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.page_contents TO authenticated;

DROP POLICY IF EXISTS "Admins can manage page_contents" ON public.page_contents;
CREATE POLICY "Admins can manage page_contents"
  ON public.page_contents
  FOR ALL
  TO authenticated
  USING ((select public.is_nk_admin()))
  WITH CHECK ((select public.is_nk_admin()));

-- 8) total_posts RLS 활성화 및 민감 비밀번호 컬럼(password, download_password) 비공개 제한
ALTER TABLE public.total_posts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public can read visible non-secret posts" ON public.total_posts;
DROP POLICY IF EXISTS "Admins can manage all posts" ON public.total_posts;

CREATE POLICY "Public can read visible non-secret posts"
  ON public.total_posts
  FOR SELECT
  TO anon
  USING (
    coalesce(is_visible, true) = true
    AND coalesce(is_draft, false) = false
    AND coalesce(is_secret, false) = false
    AND (publish_at IS NULL OR publish_at <= now())
  );

CREATE POLICY "Admins can manage all posts"
  ON public.total_posts
  FOR ALL
  TO authenticated
  USING ((select public.is_nk_admin()))
  WITH CHECK ((select public.is_nk_admin()));

REVOKE ALL ON TABLE public.total_posts FROM PUBLIC, anon;
GRANT SELECT (
  id,
  created_at,
  title,
  content,
  image_url,
  category,
  thumbnail_url,
  link_url,
  order_num,
  video_url,
  is_visible,
  is_secret,
  download_count,
  is_notice,
  publish_at,
  is_draft,
  has_post_lock,
  has_dl_lock
) ON TABLE public.total_posts TO anon;

-- 9) admin_activity_logs 관리자 정책 복구 (활동 로그 403 오류 해소) 및 추가 보안 보완
ALTER TABLE public.admin_activity_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.admin_activity_logs FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.admin_activity_logs TO authenticated;

DROP POLICY IF EXISTS "Admins can manage admin_activity_logs" ON public.admin_activity_logs;
CREATE POLICY "Admins can manage admin_activity_logs"
  ON public.admin_activity_logs
  FOR ALL
  TO authenticated
  USING ((select public.is_nk_admin()))
  WITH CHECK ((select public.is_nk_admin()));

-- 10) 함수 search_path 고정 및 관리자/스케줄러 전용 RPC 비로그인 실행 차단
ALTER FUNCTION public.nk_digits(text) SET search_path = public;
ALTER FUNCTION public.nk_ec_norm(text) SET search_path = public;

REVOKE EXECUTE ON FUNCTION
  public.archive_and_prune_site_analytics(),
  public.run_site_analytics_maintenance(),
  public.page_editor_save_draft(text, jsonb, bigint),
  public.page_editor_publish(text, bigint),
  public.page_editor_restore_draft(bigint, bigint)
FROM PUBLIC, anon;

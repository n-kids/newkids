-- 교재소개(EDU) 게시글에서 관련 자료실(reference) 링크를
-- 관리자 페이지에서 수동 지정('manual') 또는 숨김('none'), 기본 자동 매칭('auto')으로 설정할 수 있도록 스키마/RPC 확장

ALTER TABLE public.total_posts
  ADD COLUMN IF NOT EXISTS ref_link_mode text NOT NULL DEFAULT 'auto',
  ADD COLUMN IF NOT EXISTS ref_post_id bigint NULL REFERENCES public.total_posts(id) ON DELETE SET NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'total_posts_ref_link_mode_chk'
      AND conrelid = 'public.total_posts'::regclass
  ) THEN
    ALTER TABLE public.total_posts
      ADD CONSTRAINT total_posts_ref_link_mode_chk
      CHECK (ref_link_mode IN ('auto', 'manual', 'none'));
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'total_posts_ref_post_not_self_chk'
      AND conrelid = 'public.total_posts'::regclass
  ) THEN
    ALTER TABLE public.total_posts
      ADD CONSTRAINT total_posts_ref_post_not_self_chk
      CHECK (ref_post_id IS NULL OR ref_post_id <> id);
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS idx_total_posts_ref_post_id
  ON public.total_posts (ref_post_id)
  WHERE ref_post_id IS NOT NULL;

-- anon 역할은 컬럼 단위 SELECT 권한을 사용하므로 신규 공개 컬럼 권한을 명시적으로 부여
GRANT SELECT (ref_link_mode, ref_post_id) ON public.total_posts TO anon;

-- 공개 게시글 단건 조회 RPC에 ref_link_mode, ref_post_id 포함
CREATE OR REPLACE FUNCTION public.nk_get_public_post(
  p_post_id bigint,
  p_password text DEFAULT NULL::text,
  p_member_token uuid DEFAULT NULL::uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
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
    'pw_mismatch', (r.member_id IS NULL AND v_pw_given AND NOT v_pw_ok),
    'ref_link_mode', coalesce(r.ref_link_mode, 'auto'),
    'ref_post_id', r.ref_post_id
  );
END;
$function$;

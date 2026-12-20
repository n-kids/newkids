-- 뉴키즈 홈페이지에서 삭제·교체된 images 버킷 파일 중
-- 실제 활성 DB 테이블(및 app/data.js 하드코딩 자산) 어디에도 참조되지 않는 경로만 반환합니다.
-- 실제 삭제는 Storage API(storage.from('images').remove)로 수행해야 S3 객체 용량이 회수됩니다.

CREATE OR REPLACE FUNCTION public.nk_find_unreferenced_image_paths(p_paths text[])
RETURNS text[]
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_candidates text[];
  v_corpus text;
  v_result text[];
  v_protected text[] := ARRAY[
    'funzy_1796780378488_b1.jpg',
    'funzy_1796780378488_b2.jpg',
    'ev_video_funzy_1796780378488.mp4'
  ];
BEGIN
  IF NOT COALESCE(public.is_nk_admin(), false) THEN
    RAISE EXCEPTION '관리자 권한이 필요합니다.';
  END IF;

  -- 후보 경로 정제 및 중복 제거 (상위경로·와일드카드·빈값 제외)
  SELECT COALESCE(array_agg(DISTINCT trim(p)), ARRAY[]::text[])
    INTO v_candidates
  FROM unnest(COALESCE(p_paths, ARRAY[]::text[])) AS p
  WHERE p IS NOT NULL
    AND trim(p) <> ''
    AND trim(p) NOT LIKE '%..%'
    AND trim(p) NOT LIKE '/%'
    AND trim(p) NOT LIKE '%*%'
    AND strpos(trim(p), '%') = 0
    AND NOT (trim(p) = ANY(v_protected));

  IF array_length(v_candidates, 1) IS NULL THEN
    RETURN ARRAY[]::text[];
  END IF;

  -- 리비전/활동 로그를 제외한 활성 콘텐츠 테이블 전체 직렬화
  SELECT COALESCE(string_agg(t, ' '), '')
    INTO v_corpus
  FROM (
    SELECT row_to_json(x)::text AS t FROM public.total_posts x
    UNION ALL SELECT row_to_json(x)::text FROM public.program_categories x
    UNION ALL SELECT row_to_json(x)::text FROM public.site_popups x
    UNION ALL SELECT row_to_json(x)::text FROM public.site_config x
    UNION ALL SELECT row_to_json(x)::text FROM public.page_editor_publications x
    UNION ALL SELECT row_to_json(x)::text FROM public.page_editor_drafts x
    UNION ALL SELECT row_to_json(x)::text FROM public.custom_forms x
    UNION ALL SELECT row_to_json(x)::text FROM public.form_responses x
    UNION ALL SELECT row_to_json(x)::text FROM public.post_comments x
    UNION ALL SELECT row_to_json(x)::text FROM public.nk_orders x
    UNION ALL SELECT row_to_json(x)::text FROM public.ec_records x
    UNION ALL SELECT row_to_json(x)::text FROM public.nk_gatherings x
    UNION ALL SELECT row_to_json(x)::text FROM public.nk_settings x
  ) s;

  -- 원본 파일명 및 URL 인코딩(%20, %28, %29) 모두 미참조인 항목만 반환
  SELECT COALESCE(array_agg(c ORDER BY c), ARRAY[]::text[])
    INTO v_result
  FROM unnest(v_candidates) AS c
  WHERE strpos(v_corpus, c) = 0
    AND strpos(v_corpus, replace(c, ' ', '%20')) = 0
    AND strpos(v_corpus, replace(replace(replace(c, ' ', '%20'), '(', '%28'), ')', '%29')) = 0;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.nk_find_unreferenced_image_paths(text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.nk_find_unreferenced_image_paths(text[]) TO authenticated;

COMMENT ON FUNCTION public.nk_find_unreferenced_image_paths(text[]) IS
  '관리자가 삭제·교체한 images 버킷 파일 후보 중 활성 DB 테이블 및 app/data.js 어디에서도 참조되지 않는 경로만 반환';

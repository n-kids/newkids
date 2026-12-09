-- 1) 미사용 레거시 테이블 및 함수 제거
DROP TABLE IF EXISTS public.page_contents;
DROP FUNCTION IF EXISTS public.ec_is_member();
DROP TABLE IF EXISTS public.ec_members;

-- 2) 일일 로그 정리 pg_cron 작업(delete-old-logs-daily)의 잘못된 테이블명(activity_logs -> admin_activity_logs) 복구
DO $$
DECLARE
  v_jobid bigint;
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'cron' AND table_name = 'job'
  ) THEN
    SELECT jobid INTO v_jobid
      FROM cron.job
     WHERE jobname = 'delete-old-logs-daily'
     LIMIT 1;
    IF v_jobid IS NOT NULL THEN
      PERFORM cron.alter_job(
        v_jobid,
        command := $cmd$DELETE FROM public.admin_activity_logs WHERE created_at < NOW() - INTERVAL '30 days';$cmd$
      );
    END IF;
  END IF;
END $$;

-- 3) 관리자 확인 함수(is_nk_admin)를 nk_admins 테이블 조회 방식으로 일원화 (하드코딩 제거)
CREATE OR REPLACE FUNCTION public.is_nk_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    EXISTS (
      SELECT 1
        FROM public.nk_admins a
       WHERE lower(a.email) = lower(coalesce((select auth.jwt()) ->> 'email', ''))
    )
    OR coalesce((select auth.jwt()) -> 'app_metadata' ->> 'role', '') = 'admin';
$$;

-- 4) auth_rls_initplan 성능 경고 해소 (auth.jwt() 행별 재평가 방지) 및 중복 SELECT 정책 통합
DROP POLICY IF EXISTS "nk_admins_self" ON public.nk_admins;
CREATE POLICY "nk_admins_self"
  ON public.nk_admins
  FOR SELECT
  TO authenticated
  USING (email = lower((select auth.jwt()) ->> 'email'));

DROP POLICY IF EXISTS "nk_sales_viewers_admin" ON public.nk_sales_viewers;
DROP POLICY IF EXISTS "nk_sales_viewers_self" ON public.nk_sales_viewers;
CREATE POLICY "nk_sales_viewers_select"
  ON public.nk_sales_viewers
  FOR SELECT
  TO authenticated
  USING ((select public.nk_is_admin()) OR email = lower((select auth.jwt()) ->> 'email'));
CREATE POLICY "nk_sales_viewers_admin_insert"
  ON public.nk_sales_viewers
  FOR INSERT
  TO authenticated
  WITH CHECK ((select public.nk_is_admin()));
CREATE POLICY "nk_sales_viewers_admin_update"
  ON public.nk_sales_viewers
  FOR UPDATE
  TO authenticated
  USING ((select public.nk_is_admin()))
  WITH CHECK ((select public.nk_is_admin()));
CREATE POLICY "nk_sales_viewers_admin_delete"
  ON public.nk_sales_viewers
  FOR DELETE
  TO authenticated
  USING ((select public.nk_is_admin()));

DROP POLICY IF EXISTS "nk_visits_admin" ON public.nk_visits;
DROP POLICY IF EXISTS "nk_visits_read" ON public.nk_visits;
CREATE POLICY "nk_visits_read"
  ON public.nk_visits
  FOR SELECT
  TO authenticated
  USING ((select public.nk_visit_viewer()));
CREATE POLICY "nk_visits_admin_insert"
  ON public.nk_visits
  FOR INSERT
  TO authenticated
  WITH CHECK ((select public.nk_is_admin()));
CREATE POLICY "nk_visits_admin_update"
  ON public.nk_visits
  FOR UPDATE
  TO authenticated
  USING ((select public.nk_is_admin()))
  WITH CHECK ((select public.nk_is_admin()));
CREATE POLICY "nk_visits_admin_delete"
  ON public.nk_visits
  FOR DELETE
  TO authenticated
  USING ((select public.nk_is_admin()));

DROP POLICY IF EXISTS "nk_visit_status_admin" ON public.nk_visit_status;
DROP POLICY IF EXISTS "nk_visit_status_read" ON public.nk_visit_status;
CREATE POLICY "nk_visit_status_read"
  ON public.nk_visit_status
  FOR SELECT
  TO authenticated
  USING ((select public.nk_visit_viewer()));
CREATE POLICY "nk_visit_status_admin_insert"
  ON public.nk_visit_status
  FOR INSERT
  TO authenticated
  WITH CHECK ((select public.nk_is_admin()));
CREATE POLICY "nk_visit_status_admin_update"
  ON public.nk_visit_status
  FOR UPDATE
  TO authenticated
  USING ((select public.nk_is_admin()))
  WITH CHECK ((select public.nk_is_admin()));
CREATE POLICY "nk_visit_status_admin_delete"
  ON public.nk_visit_status
  FOR DELETE
  TO authenticated
  USING ((select public.nk_is_admin()));

-- 5) custom_forms & form_responses 구버전 중복 정책("관리자 폼 전체 권한", "관리자 응답 전체 권한") 제거 및 관리자 전용 정책 정리
DROP POLICY IF EXISTS "관리자 폼 전체 권한" ON public.custom_forms;
DROP POLICY IF EXISTS "Authenticated admins can insert custom_forms" ON public.custom_forms;
DROP POLICY IF EXISTS "Authenticated admins can update custom_forms" ON public.custom_forms;
DROP POLICY IF EXISTS "Authenticated admins can delete custom_forms" ON public.custom_forms;

CREATE POLICY "Authenticated admins can insert custom_forms"
  ON public.custom_forms
  FOR INSERT
  TO authenticated
  WITH CHECK ((select public.is_nk_admin()));

CREATE POLICY "Authenticated admins can update custom_forms"
  ON public.custom_forms
  FOR UPDATE
  TO authenticated
  USING ((select public.is_nk_admin()))
  WITH CHECK ((select public.is_nk_admin()));

CREATE POLICY "Authenticated admins can delete custom_forms"
  ON public.custom_forms
  FOR DELETE
  TO authenticated
  USING ((select public.is_nk_admin()));

DROP POLICY IF EXISTS "관리자 응답 전체 권한" ON public.form_responses;
DROP POLICY IF EXISTS "Authenticated admins can read form_responses" ON public.form_responses;
DROP POLICY IF EXISTS "Authenticated admins can update form_responses" ON public.form_responses;
DROP POLICY IF EXISTS "Authenticated admins can delete form_responses" ON public.form_responses;

CREATE POLICY "Authenticated admins can read form_responses"
  ON public.form_responses
  FOR SELECT
  TO authenticated
  USING ((select public.is_nk_admin()));

CREATE POLICY "Authenticated admins can update form_responses"
  ON public.form_responses
  FOR UPDATE
  TO authenticated
  USING ((select public.is_nk_admin()))
  WITH CHECK ((select public.is_nk_admin()));

CREATE POLICY "Authenticated admins can delete form_responses"
  ON public.form_responses
  FOR DELETE
  TO authenticated
  USING ((select public.is_nk_admin()));

-- 6) program_categories, site_config, site_popups, post_comments, post_revisions 중복/과허용 쓰기 정책을 관리자(is_nk_admin) 전용으로 정리
DROP POLICY IF EXISTS "Admins can update categories" ON public.program_categories;
DROP POLICY IF EXISTS "Admins can insert categories" ON public.program_categories;
DROP POLICY IF EXISTS "Admins can delete categories" ON public.program_categories;
CREATE POLICY "Admins can insert categories"
  ON public.program_categories
  FOR INSERT
  TO authenticated
  WITH CHECK ((select public.is_nk_admin()));
CREATE POLICY "Admins can update categories"
  ON public.program_categories
  FOR UPDATE
  TO authenticated
  USING ((select public.is_nk_admin()))
  WITH CHECK ((select public.is_nk_admin()));
CREATE POLICY "Admins can delete categories"
  ON public.program_categories
  FOR DELETE
  TO authenticated
  USING ((select public.is_nk_admin()));

DROP POLICY IF EXISTS "Admins can update config" ON public.site_config;
CREATE POLICY "Admins can update config"
  ON public.site_config
  FOR UPDATE
  TO authenticated
  USING ((select public.is_nk_admin()))
  WITH CHECK ((select public.is_nk_admin()));

DROP POLICY IF EXISTS "Enable insert for authenticated users only" ON public.site_popups;
DROP POLICY IF EXISTS "Enable update for authenticated users only" ON public.site_popups;
DROP POLICY IF EXISTS "Enable delete for authenticated users only" ON public.site_popups;
CREATE POLICY "Enable insert for authenticated users only"
  ON public.site_popups
  FOR INSERT
  TO authenticated
  WITH CHECK ((select public.is_nk_admin()));
CREATE POLICY "Enable update for authenticated users only"
  ON public.site_popups
  FOR UPDATE
  TO authenticated
  USING ((select public.is_nk_admin()))
  WITH CHECK ((select public.is_nk_admin()));
CREATE POLICY "Enable delete for authenticated users only"
  ON public.site_popups
  FOR DELETE
  TO authenticated
  USING ((select public.is_nk_admin()));

DROP POLICY IF EXISTS "관리자만 답변 작성 허용" ON public.post_comments;
DROP POLICY IF EXISTS "관리자만 답변 삭제 허용" ON public.post_comments;
CREATE POLICY "관리자만 답변 작성 허용"
  ON public.post_comments
  FOR INSERT
  TO authenticated
  WITH CHECK ((select public.is_nk_admin()));
CREATE POLICY "관리자만 답변 삭제 허용"
  ON public.post_comments
  FOR DELETE
  TO authenticated
  USING ((select public.is_nk_admin()));

DROP POLICY IF EXISTS "Authenticated admins can read post revisions" ON public.post_revisions;
DROP POLICY IF EXISTS "Authenticated admins can insert post revisions" ON public.post_revisions;
CREATE POLICY "Authenticated admins can read post revisions"
  ON public.post_revisions
  FOR SELECT
  TO authenticated
  USING ((select public.is_nk_admin()));
CREATE POLICY "Authenticated admins can insert post revisions"
  ON public.post_revisions
  FOR INSERT
  TO authenticated
  WITH CHECK ((select public.is_nk_admin()));

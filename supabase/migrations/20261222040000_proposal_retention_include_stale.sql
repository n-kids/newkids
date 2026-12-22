-- 견적 요청 자동 파기 기준 확장:
-- 1) 완료·취소 건: completed_at(없으면 updated_at/created_at) 기준 1년 경과 시 자동 삭제
-- 2) 미처리 방치 건(접수·확인중): updated_at(없으면 created_at) 기준 1년 경과 시 강제 삭제

CREATE INDEX IF NOT EXISTS nk_proposal_requests_stale_idx
  ON public.nk_proposal_requests (updated_at)
  WHERE status IN ('접수', '확인중');

CREATE OR REPLACE FUNCTION public.nk_prune_expired_proposal_requests()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deleted_completed integer := 0;
  v_deleted_stale integer := 0;
  v_total integer := 0;
BEGIN
  DELETE FROM public.nk_proposal_requests
   WHERE status IN ('완료', '취소')
     AND COALESCE(completed_at, updated_at, created_at) < now() - interval '1 year';
  GET DIAGNOSTICS v_deleted_completed = ROW_COUNT;

  DELETE FROM public.nk_proposal_requests
   WHERE status IN ('접수', '확인중')
     AND COALESCE(updated_at, created_at) < now() - interval '1 year';
  GET DIAGNOSTICS v_deleted_stale = ROW_COUNT;

  v_total := v_deleted_completed + v_deleted_stale;

  IF v_total > 0 THEN
    INSERT INTO public.admin_activity_logs (admin_email, action_type, details)
    VALUES (
      'system:pg_cron',
      'AUTO_PRUNE_PROPOSAL_REQUESTS',
      jsonb_build_object(
        'deleted_count', v_total,
        'deleted_completed_count', v_deleted_completed,
        'deleted_stale_count', v_deleted_stale,
        'retention', '1 year after completion or last update'
      )
    );
  END IF;

  RETURN v_total;
END;
$$;

REVOKE ALL ON FUNCTION public.nk_prune_expired_proposal_requests()
  FROM PUBLIC, anon, authenticated;

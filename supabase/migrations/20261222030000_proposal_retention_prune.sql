-- 견적 요청 개인정보 보유 기간(상담 완료 후 1년) 자동 파기 기능
-- 1) 완료/취소 시각(completed_at) 추적 컬럼 및 트리거 추가
-- 2) 완료/취소 후 1년 경과 레코드 자동 삭제 함수(감사 로그에는 삭제 건수만 기록, 개인정보 미저장)
-- 3) pg_cron 스케줄 등록 (매일 UTC 19:00 = 한국 시간 새벽 04:00)

ALTER TABLE public.nk_proposal_requests
  ADD COLUMN IF NOT EXISTS completed_at timestamptz;

UPDATE public.nk_proposal_requests
   SET completed_at = COALESCE(updated_at, created_at)
 WHERE status IN ('완료', '취소')
   AND completed_at IS NULL;

CREATE INDEX IF NOT EXISTS nk_proposal_requests_retention_idx
  ON public.nk_proposal_requests (completed_at)
  WHERE status IN ('완료', '취소');

CREATE OR REPLACE FUNCTION public.nk_proposal_sync_completed_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.status IN ('완료', '취소') THEN
    IF TG_OP = 'INSERT' OR OLD.status NOT IN ('완료', '취소') OR NEW.completed_at IS NULL THEN
      NEW.completed_at := now();
    END IF;
  ELSE
    NEW.completed_at := NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_nk_proposal_sync_completed_at ON public.nk_proposal_requests;
CREATE TRIGGER trg_nk_proposal_sync_completed_at
  BEFORE INSERT OR UPDATE OF status ON public.nk_proposal_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.nk_proposal_sync_completed_at();

CREATE OR REPLACE FUNCTION public.nk_prune_expired_proposal_requests()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deleted integer := 0;
BEGIN
  DELETE FROM public.nk_proposal_requests
   WHERE status IN ('완료', '취소')
     AND COALESCE(completed_at, updated_at, created_at) < now() - interval '1 year';

  GET DIAGNOSTICS v_deleted = ROW_COUNT;

  IF v_deleted > 0 THEN
    INSERT INTO public.admin_activity_logs (admin_email, action_type, details)
    VALUES (
      'system:pg_cron',
      'AUTO_PRUNE_PROPOSAL_REQUESTS',
      jsonb_build_object(
        'deleted_count', v_deleted,
        'retention', '1 year after completion'
      )
    );
  END IF;

  RETURN v_deleted;
END;
$$;

REVOKE ALL ON FUNCTION
  public.nk_proposal_sync_completed_at(),
  public.nk_prune_expired_proposal_requests()
FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  v_job_id bigint;
BEGIN
  SELECT jobid INTO v_job_id
    FROM cron.job
   WHERE jobname = 'nk_prune_expired_proposal_requests'
   LIMIT 1;
  IF v_job_id IS NOT NULL THEN
    PERFORM cron.unschedule(v_job_id);
  END IF;
END;
$$;

SELECT cron.schedule(
  'nk_prune_expired_proposal_requests',
  '0 19 * * *',
  $cron$SELECT public.nk_prune_expired_proposal_requests();$cron$
);

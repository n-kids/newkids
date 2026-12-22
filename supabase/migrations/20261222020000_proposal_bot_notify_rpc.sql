-- 견적 요청 네이버 웍스 요청사항방 알림 봇(newkids-bot) 전용 조회 RPC
-- 납품시트/봇 공유 키(nk_sheet_key_ok) 검증 후 공개 필드(password_hash, admin_note 제외)만 반환합니다.

CREATE OR REPLACE FUNCTION public.nk_bot_get_proposal_request(
  p_key text,
  p_id bigint,
  p_receipt_code text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_row public.nk_proposal_requests%ROWTYPE;
  v_code text := upper(btrim(coalesce(p_receipt_code, '')));
BEGIN
  IF NOT public.nk_sheet_key_ok(p_key) THEN
    RAISE EXCEPTION 'sheet key mismatch';
  END IF;

  IF p_id IS NULL OR v_code = '' THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_row
    FROM public.nk_proposal_requests
   WHERE id = p_id
     AND upper(receipt_code) = v_code
   LIMIT 1;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  RETURN public.nk_proposal_public_json(v_row);
END;
$$;

REVOKE ALL ON FUNCTION public.nk_bot_get_proposal_request(text, bigint, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.nk_bot_get_proposal_request(text, bigint, text) TO anon, authenticated;

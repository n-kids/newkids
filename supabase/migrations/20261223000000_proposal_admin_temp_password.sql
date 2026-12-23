-- 관리자 전용 견적 요청 임시 비밀번호 발급 RPC
-- 기존 Google 시트 이관 건(랜덤 해시) 또는 비밀번호 분실 건에 대해
-- 관리자가 8자리 임시 비밀번호를 발급하고 즉시 요청자에게 전달할 수 있습니다.
-- 임시 비밀번호 원문은 응답으로 1회만 반환하며, DB와 감사 로그에는 절대 저장하지 않습니다.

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

  v_bytes := extensions.gen_random_bytes(8);
  FOR v_i IN 0..7 LOOP
    v_temp_pw := v_temp_pw || substr(v_alphabet, (get_byte(v_bytes, v_i) % length(v_alphabet)) + 1, 1);
  END LOOP;

  UPDATE public.nk_proposal_requests
     SET password_hash = extensions.crypt(v_temp_pw, extensions.gen_salt('bf')),
         updated_at = now()
   WHERE id = p_id
   RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION '해당 견적 요청을 찾을 수 없습니다.';
  END IF;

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

REVOKE ALL ON FUNCTION public.nk_admin_reset_proposal_password(bigint)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.nk_admin_reset_proposal_password(bigint)
  TO authenticated;

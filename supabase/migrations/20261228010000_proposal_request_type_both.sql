-- 견적 요청 페이지(proposal.html)에서 견적 요청('proposal'), 샘플 요청('sample'),
-- 견적+샘플 함께 요청('both') 3가지 유형을 모두 접수·수정할 수 있도록 스키마/RPC 확장

ALTER TABLE public.nk_proposal_requests
  DROP CONSTRAINT IF EXISTS nk_proposal_requests_type_chk;

ALTER TABLE public.nk_proposal_requests
  ADD CONSTRAINT nk_proposal_requests_type_chk
  CHECK (request_type IN ('proposal', 'sample', 'both'));

-- PostgREST 오버로드 모호성 방지를 위해 구 시그니처 제거 후 확장 시그니처 생성
DROP FUNCTION IF EXISTS public.nk_create_proposal_request(text, text, text, text, text, text, text, bigint[], text, text, uuid);
DROP FUNCTION IF EXISTS public.nk_update_proposal_request(bigint, text, text, text, text, text, text, text, text, text, bigint[], text, text, uuid);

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
  p_member_token uuid DEFAULT NULL::uuid,
  p_request_type text DEFAULT 'proposal'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_member_id uuid := NULL;
  v_type text := lower(btrim(coalesce(p_request_type, 'proposal')));
  v_won text := btrim(coalesce(p_won_name, ''));
  v_manager text := btrim(coalesce(p_manager_name, ''));
  v_phone text := btrim(coalesce(p_phone, ''));
  v_phone_digits text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  v_email text := nullif(btrim(coalesce(p_email, '')), '');
  v_region text := btrim(coalesce(p_region, ''));
  v_visit_raw text := nullif(btrim(coalesce(p_visit_date, '')), '');
  v_visit_date date := NULL;
  v_items text := btrim(coalesce(p_items_text, ''));
  v_ids bigint[] := coalesce(p_item_post_ids, '{}'::bigint[]);
  v_inquiry text := nullif(btrim(coalesce(p_inquiry, '')), '');
  v_pw text := btrim(coalesce(p_password, ''));
  v_pw_hash text;
  v_code text;
  v_prefix text;
  v_row public.nk_proposal_requests%ROWTYPE;
BEGIN
  IF v_type NOT IN ('proposal', 'sample', 'both') THEN
    v_type := 'proposal';
  END IF;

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
    v_pw_hash := extensions.crypt(encode(extensions.gen_random_bytes(24), 'hex'), extensions.gen_salt('bf'));
  ELSE
    IF length(v_pw) < 4 OR length(v_pw) > 64 THEN
      RAISE EXCEPTION '조회·수정용 비밀번호는 4~64자로 입력해 주세요.';
    END IF;
    v_pw_hash := extensions.crypt(v_pw, extensions.gen_salt('bf'));
  END IF;

  IF v_type = 'proposal' THEN
    v_code := public.nk_generate_proposal_receipt_code();
  ELSE
    v_prefix := CASE WHEN v_type = 'sample' THEN 'NKS-' ELSE 'NKB-' END;
    v_code := v_prefix || to_char(now() AT TIME ZONE 'Asia/Seoul', 'YYYYMMDD') || '-' || upper(substr(encode(extensions.gen_random_bytes(3), 'hex'), 1, 4));
  END IF;

  INSERT INTO public.nk_proposal_requests (
    receipt_code, request_type, won_name, manager_name, phone, phone_digits,
    email, region, visit_date, items_text, item_post_ids,
    inquiry, password_hash, member_id
  ) VALUES (
    v_code, v_type, v_won, v_manager, v_phone, v_phone_digits,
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
  p_new_password text DEFAULT NULL::text,
  p_member_token uuid DEFAULT NULL::uuid,
  p_request_type text DEFAULT NULL::text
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
  v_req_type text := nullif(lower(btrim(coalesce(p_request_type, ''))), '');
  v_won text := btrim(coalesce(p_won_name, ''));
  v_manager text := btrim(coalesce(p_manager_name, ''));
  v_phone text := btrim(coalesce(p_phone, ''));
  v_phone_digits text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  v_email text := nullif(btrim(coalesce(p_email, '')), '');
  v_region text := btrim(coalesce(p_region, ''));
  v_visit_raw text := nullif(btrim(coalesce(p_visit_date, '')), '');
  v_visit_date date := NULL;
  v_items text := btrim(coalesce(p_items_text, ''));
  v_ids bigint[] := coalesce(p_item_post_ids, '{}'::bigint[]);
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
      RAISE EXCEPTION '회원 계정으로 로그인해야 수정할 수 있는 요청입니다.';
    END IF;
    IF length(v_cur_pw) < 4 THEN
      RAISE EXCEPTION '현재 비밀번호를 입력해 주세요.';
    END IF;
    IF v_row.password_hash <> extensions.crypt(v_cur_pw, v_row.password_hash) THEN
      RAISE EXCEPTION '접수번호 또는 비밀번호가 일치하지 않습니다.';
    END IF;
  END IF;

  IF v_row.status IN ('완료', '취소') THEN
    RAISE EXCEPTION '이미 %된 요청은 수정할 수 없습니다. 변경이 필요하시면 전화로 문의해 주세요.', v_row.status;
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
  IF v_req_type IS NOT NULL AND v_req_type NOT IN ('proposal', 'sample', 'both') THEN
    v_req_type := NULL;
  END IF;

  UPDATE public.nk_proposal_requests
     SET request_type = coalesce(v_req_type, request_type),
         won_name = v_won,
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

REVOKE ALL ON FUNCTION
  public.nk_create_proposal_request(text, text, text, text, text, text, text, bigint[], text, text, uuid, text),
  public.nk_update_proposal_request(bigint, text, text, text, text, text, text, text, text, text, bigint[], text, text, uuid, text)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION
  public.nk_create_proposal_request(text, text, text, text, text, text, text, bigint[], text, text, uuid, text),
  public.nk_update_proposal_request(bigint, text, text, text, text, text, text, text, text, text, bigint[], text, text, uuid, text)
TO anon, authenticated;

-- 홈페이지 견적 요청(proposal.html) 요청 당사자 조회 · 수정 기능용 테이블 및 보안 RPC
-- 비밀번호는 pgcrypto bcrypt(crypt/gen_salt('bf'))로 해시 저장하며, anon 직접 테이블 접근을 차단합니다.

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

CREATE TABLE IF NOT EXISTS public.nk_proposal_requests (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  receipt_code text NOT NULL UNIQUE,
  won_name text NOT NULL,
  manager_name text NOT NULL,
  phone text NOT NULL,
  phone_digits text NOT NULL,
  email text,
  region text NOT NULL,
  visit_date date,
  items_text text NOT NULL,
  item_post_ids bigint[] NOT NULL DEFAULT '{}'::bigint[],
  inquiry text,
  password_hash text NOT NULL,
  status text NOT NULL DEFAULT '접수' CHECK (status IN ('접수', '확인중', '완료', '취소')),
  admin_note text,
  revision_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS nk_proposal_requests_phone_idx
  ON public.nk_proposal_requests (phone_digits, created_at DESC);

CREATE INDEX IF NOT EXISTS nk_proposal_requests_created_idx
  ON public.nk_proposal_requests (created_at DESC);

ALTER TABLE public.nk_proposal_requests ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.nk_proposal_requests FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.nk_proposal_requests TO authenticated;

DROP POLICY IF EXISTS "Admins can manage proposal requests" ON public.nk_proposal_requests;
CREATE POLICY "Admins can manage proposal requests"
  ON public.nk_proposal_requests
  FOR ALL
  TO authenticated
  USING ((SELECT public.is_nk_admin()))
  WITH CHECK ((SELECT public.is_nk_admin()));

-- 내부 헬퍼: 공개 응답 JSON (password_hash, admin_note 제외)
CREATE OR REPLACE FUNCTION public.nk_proposal_public_json(r public.nk_proposal_requests)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT jsonb_build_object(
    'id', r.id,
    'receipt_code', r.receipt_code,
    'won_name', r.won_name,
    'manager_name', r.manager_name,
    'phone', r.phone,
    'email', r.email,
    'region', r.region,
    'visit_date', CASE WHEN r.visit_date IS NULL THEN NULL ELSE to_char(r.visit_date, 'YYYY-MM-DD') END,
    'items_text', r.items_text,
    'item_post_ids', COALESCE(to_jsonb(r.item_post_ids), '[]'::jsonb),
    'inquiry', r.inquiry,
    'status', r.status,
    'revision_count', r.revision_count,
    'created_at', r.created_at,
    'updated_at', r.updated_at
  );
$$;

-- 내부 헬퍼: 읽기 쉬운 접수번호 생성 (NKQ-YYYYMMDD-XXXX, KST 날짜 기준)
CREATE OR REPLACE FUNCTION public.nk_generate_proposal_receipt_code()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_date text := to_char(now() AT TIME ZONE 'Asia/Seoul', 'YYYYMMDD');
  v_bytes bytea;
  v_suffix text;
  v_code text;
  v_try integer;
BEGIN
  FOR v_try IN 1..20 LOOP
    v_bytes := extensions.gen_random_bytes(4);
    v_suffix :=
      substr(v_alphabet, (get_byte(v_bytes, 0) % length(v_alphabet)) + 1, 1) ||
      substr(v_alphabet, (get_byte(v_bytes, 1) % length(v_alphabet)) + 1, 1) ||
      substr(v_alphabet, (get_byte(v_bytes, 2) % length(v_alphabet)) + 1, 1) ||
      substr(v_alphabet, (get_byte(v_bytes, 3) % length(v_alphabet)) + 1, 1);
    v_code := 'NKQ-' || v_date || '-' || v_suffix;
    IF NOT EXISTS (SELECT 1 FROM public.nk_proposal_requests WHERE receipt_code = v_code) THEN
      RETURN v_code;
    END IF;
  END LOOP;
  RAISE EXCEPTION '접수번호 생성에 실패했습니다. 잠시 후 다시 시도해 주세요.';
END;
$$;

-- 1) 견적 요청 신규 접수 (비로그인 허용)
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
  p_password text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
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
  v_code text;
  v_row public.nk_proposal_requests%ROWTYPE;
BEGIN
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
  IF length(v_pw) < 4 OR length(v_pw) > 64 THEN
    RAISE EXCEPTION '조회·수정용 비밀번호는 4~64자로 입력해 주세요.';
  END IF;

  v_code := public.nk_generate_proposal_receipt_code();

  INSERT INTO public.nk_proposal_requests (
    receipt_code, won_name, manager_name, phone, phone_digits,
    email, region, visit_date, items_text, item_post_ids,
    inquiry, password_hash
  ) VALUES (
    v_code, v_won, v_manager, v_phone, v_phone_digits,
    v_email, v_region, v_visit_date, v_items, v_ids,
    v_inquiry, extensions.crypt(v_pw, extensions.gen_salt('bf'))
  )
  RETURNING * INTO v_row;

  RETURN public.nk_proposal_public_json(v_row);
END;
$$;

-- 2) 요청 당사자 조회 (접수번호 또는 연락처 + 비밀번호)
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

-- 3) 요청 당사자 수정 (id + 접수번호 + 현재 비밀번호 검증)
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
  p_new_password text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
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
  IF p_id IS NULL OR v_code = '' THEN
    RAISE EXCEPTION '수정할 견적 요청 정보가 올바르지 않습니다.';
  END IF;
  IF length(v_cur_pw) < 4 THEN
    RAISE EXCEPTION '현재 비밀번호를 입력해 주세요.';
  END IF;

  SELECT * INTO v_row
    FROM public.nk_proposal_requests
   WHERE id = p_id
     AND upper(receipt_code) = v_code
   FOR UPDATE;

  IF NOT FOUND OR v_row.password_hash <> extensions.crypt(v_cur_pw, v_row.password_hash) THEN
    RAISE EXCEPTION '접수번호 또는 비밀번호가 일치하지 않습니다.';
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
  IF v_new_pw IS NOT NULL AND (length(v_new_pw) < 4 OR length(v_new_pw) > 64) THEN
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
           WHEN v_new_pw IS NOT NULL THEN extensions.crypt(v_new_pw, extensions.gen_salt('bf'))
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
  public.nk_proposal_public_json(public.nk_proposal_requests),
  public.nk_generate_proposal_receipt_code(),
  public.nk_create_proposal_request(text, text, text, text, text, text, text, bigint[], text, text),
  public.nk_lookup_proposal_requests(text, text),
  public.nk_update_proposal_request(bigint, text, text, text, text, text, text, text, text, text, bigint[], text, text)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION
  public.nk_create_proposal_request(text, text, text, text, text, text, text, bigint[], text, text),
  public.nk_lookup_proposal_requests(text, text),
  public.nk_update_proposal_request(bigint, text, text, text, text, text, text, text, text, text, bigint[], text, text)
TO anon, authenticated;

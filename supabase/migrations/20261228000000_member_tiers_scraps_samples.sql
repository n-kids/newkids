-- 뉴키즈 통합 회원 등급 분리(방식 A: 비거래 원 즉시 승인 / 거래 원 관리자 확인),
-- 클라우드 찜 동기화, 우리 원 서랍 요약, 간편 샘플 요청(견적 요청 테이블 통합) 마이그레이션

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- ---------- 1. nk_members 확장 컬럼 ----------
-- 기존 주문앱 가입 회원은 모두 거래 원('client') 기본값 유지
ALTER TABLE public.nk_members
  ADD COLUMN IF NOT EXISTS member_tier text NOT NULL DEFAULT 'client',
  ADD COLUMN IF NOT EXISTS client_requested boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS privacy_agreed_at timestamptz NULL,
  ADD COLUMN IF NOT EXISTS scraps jsonb NOT NULL DEFAULT '[]'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'nk_members_member_tier_chk'
      AND conrelid = 'public.nk_members'::regclass
  ) THEN
    ALTER TABLE public.nk_members
      ADD CONSTRAINT nk_members_member_tier_chk
      CHECK (member_tier IN ('prospect', 'client'));
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS nk_members_tier_req_idx
  ON public.nk_members (member_tier, client_requested, created_at DESC);

-- ---------- 2. nk_proposal_requests 요청 유형(견적 / 간편 샘플) ----------
ALTER TABLE public.nk_proposal_requests
  ADD COLUMN IF NOT EXISTS request_type text NOT NULL DEFAULT 'proposal';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'nk_proposal_requests_type_chk'
      AND conrelid = 'public.nk_proposal_requests'::regclass
  ) THEN
    ALTER TABLE public.nk_proposal_requests
      ADD CONSTRAINT nk_proposal_requests_type_chk
      CHECK (request_type IN ('proposal', 'sample'));
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS nk_proposal_requests_type_idx
  ON public.nk_proposal_requests (request_type, created_at DESC);

-- ---------- 3. 거래 원 전용 검증 헬퍼 (자료실 잠금 해제 · 주문앱 발주용) ----------
CREATE OR REPLACE FUNCTION public.nk_client_member_id(p_token uuid)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT m.id
    FROM public.nk_members m
   WHERE p_token IS NOT NULL
     AND m.token = p_token
     AND m.status = 'approved'
     AND m.member_tier = 'client'
   LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.nk_client_member_id(uuid) FROM PUBLIC, anon, authenticated;

-- ---------- 4. 회원 JSON 직렬화 확장 (기존 필드 + 등급/전환요청/찜) ----------
CREATE OR REPLACE FUNCTION public.nk_member_json(m public.nk_members)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'token', m.token,
    'kg', m.kg,
    'name', m.name,
    'phone', public.nk_phone_dec(m.phone_enc),
    'region', m.region,
    'status', m.status,
    'email', m.email,
    'member_tier', coalesce(m.member_tier, 'client'),
    'client_requested', coalesce(m.client_requested, false),
    'scraps', coalesce(m.scraps, '[]'::jsonb)
  );
$$;

REVOKE ALL ON FUNCTION public.nk_member_json(public.nk_members) FROM PUBLIC, anon, authenticated;

-- ---------- 5. 홈페이지 30초 간단 가입 RPC (방식 A 하이브리드) ----------
-- 비거래 원(p_want_client = false): 즉시 approved + member_tier = 'prospect'
-- 거래 원 신청(p_want_client = true): 즉시 approved + member_tier = 'prospect' + client_requested = true (관리자 확인 후 'client' 승격)
CREATE OR REPLACE FUNCTION public.nk_homepage_signup(
  p_kg text,
  p_name text,
  p_phone text,
  p_region text,
  p_pin text,
  p_want_client boolean DEFAULT false,
  p_privacy_agreed boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  m public.nk_members;
  v_kg text := btrim(coalesce(p_kg, ''));
  v_name text := btrim(coalesce(p_name, ''));
  v_region text := btrim(coalesce(p_region, ''));
  v_ph text := public.nk_digits(p_phone);
  v_hash text;
BEGIN
  IF coalesce(p_privacy_agreed, false) IS NOT TRUE THEN
    RAISE EXCEPTION '개인정보 수집·이용에 동의해 주세요.';
  END IF;
  IF length(v_kg) = 0 OR length(v_name) = 0 THEN
    RAISE EXCEPTION '원 이름과 담당자 성함을 입력해 주세요.';
  END IF;
  IF length(v_kg) > 120 OR length(v_name) > 80 THEN
    RAISE EXCEPTION '입력 길이를 확인해 주세요.';
  END IF;
  IF v_region NOT IN ('김포', '고양', '파주', '강화') THEN
    RAISE EXCEPTION '지역을 선택해 주세요.';
  END IF;
  IF length(v_ph) NOT BETWEEN 10 AND 11 THEN
    RAISE EXCEPTION '휴대폰 번호를 확인해 주세요.';
  END IF;
  IF coalesce(p_pin, '') !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION '페이지를 새로고침한 뒤 다시 시도해 주세요.';
  END IF;

  v_hash := public.nk_phone_hash(v_ph);
  IF EXISTS (SELECT 1 FROM public.nk_members WHERE phone_hash = v_hash) THEN
    RAISE EXCEPTION '이미 가입한 번호예요. 로그인해 주세요.';
  END IF;

  INSERT INTO public.nk_members (
    kg, name, phone_enc, phone_hash, region, pin_hash, pin_ver,
    status, approved_at, member_tier, client_requested, privacy_agreed_at
  )
  VALUES (
    v_kg, v_name, public.nk_phone_enc(v_ph), v_hash, v_region,
    extensions.crypt(p_pin, extensions.gen_salt('bf')), 2,
    'approved', now(), 'prospect', coalesce(p_want_client, false), now()
  )
  RETURNING * INTO m;

  BEGIN
    INSERT INTO public.site_daily_events (visit_date, event_key, event_count, updated_at)
    VALUES ((now() AT TIME ZONE 'Asia/Seoul')::date, 'app_signup', 1, now())
    ON CONFLICT (visit_date, event_key) DO UPDATE SET
      event_count = public.site_daily_events.event_count + 1,
      updated_at = now();
  EXCEPTION WHEN undefined_table THEN NULL;
  END;

  RETURN public.nk_member_json(m);
END;
$$;

-- ---------- 6. 비거래 회원 → 거래 원 전환 신청 RPC ----------
CREATE OR REPLACE FUNCTION public.nk_request_client_upgrade(p_token uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_member_id uuid := public.nk_approved_member_id(p_token);
  m public.nk_members;
BEGIN
  IF v_member_id IS NULL THEN
    RAISE EXCEPTION 'NK_MEMBER_SESSION_INVALID';
  END IF;

  UPDATE public.nk_members
     SET client_requested = true
   WHERE id = v_member_id
     AND member_tier <> 'client'
   RETURNING * INTO m;

  IF NOT FOUND THEN
    SELECT * INTO m FROM public.nk_members WHERE id = v_member_id;
  END IF;

  RETURN public.nk_member_json(m);
END;
$$;

-- ---------- 7. 클라우드 찜 목록 동기화 RPC ----------
CREATE OR REPLACE FUNCTION public.nk_save_member_scraps(
  p_token uuid,
  p_scraps jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_member_id uuid := public.nk_approved_member_id(p_token);
  v_clean jsonb := '[]'::jsonb;
BEGIN
  IF v_member_id IS NULL THEN
    RAISE EXCEPTION 'NK_MEMBER_SESSION_INVALID';
  END IF;

  IF p_scraps IS NOT NULL AND jsonb_typeof(p_scraps) = 'array' THEN
    SELECT coalesce(jsonb_agg(item), '[]'::jsonb)
      INTO v_clean
      FROM (
        SELECT jsonb_build_object(
          'id', left(btrim(coalesce(el ->> 'id', '')), 64),
          'title', left(btrim(coalesce(el ->> 'title', '')), 160),
          'cat', left(btrim(coalesce(el ->> 'cat', '')), 60)
        ) AS item
        FROM jsonb_array_elements(p_scraps) AS el
        WHERE jsonb_typeof(el) = 'object'
          AND length(btrim(coalesce(el ->> 'id', ''))) > 0
        LIMIT 50
      ) sub;
  END IF;

  UPDATE public.nk_members
     SET scraps = v_clean
   WHERE id = v_member_id;

  RETURN v_clean;
END;
$$;

-- ---------- 8. 주문앱 발주 보안 강화 (거래 원만 발주 허용) ----------
CREATE OR REPLACE FUNCTION public.nk_place_order(p_token uuid, p_order jsonb)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  m public.nk_members;
  oid bigint;
  k text := p_order ->> 'kind';
BEGIN
  SELECT * INTO m FROM public.nk_members WHERE token = p_token;
  IF m.id IS NULL THEN
    RAISE EXCEPTION '다시 로그인해 주세요.';
  END IF;
  IF m.status <> 'approved' OR coalesce(m.member_tier, 'client') <> 'client' THEN
    RAISE EXCEPTION '거래 원 승인 후에 주문할 수 있어요. 관리자 확인 후 바로 이용하실 수 있습니다.';
  END IF;
  IF k NOT IN ('book', 'goods', 'as') THEN
    RAISE EXCEPTION '주문 종류가 올바르지 않아요.';
  END IF;
  IF k = 'as' AND jsonb_array_length(coalesce(p_order -> 'photos', '[]'::jsonb)) = 0 THEN
    RAISE EXCEPTION 'A/S는 사진을 꼭 올려주세요.';
  END IF;

  INSERT INTO public.nk_orders (member_id, kind, month, lines, quote_want, quote_email, pay, as_info, photos, memo, log)
  VALUES (
    m.id, k, p_order ->> 'month', coalesce(p_order -> 'lines', '[]'::jsonb),
    coalesce((p_order ->> 'quote_want')::boolean, false), nullif(p_order ->> 'quote_email', ''),
    p_order ->> 'pay', p_order -> 'as_info', p_order -> 'photos', nullif(p_order ->> 'memo', ''),
    jsonb_build_array(jsonb_build_object(
      'at', now(),
      't', CASE WHEN coalesce((p_order ->> 'quote_want')::boolean, false) THEN '접수 · 견적서 요청' ELSE '접수' END
    ))
  )
  RETURNING id INTO oid;

  IF nullif(p_order ->> 'quote_email', '') IS NOT NULL THEN
    UPDATE public.nk_members SET email = p_order ->> 'quote_email' WHERE id = m.id;
  END IF;
  RETURN oid;
END;
$$;

-- ---------- 9. 자료실 잠금 해제는 거래 회원('client') 전용으로 제한 ----------
CREATE OR REPLACE FUNCTION public.nk_get_public_post(
  p_post_id bigint,
  p_password text DEFAULT NULL::text,
  p_member_token uuid DEFAULT NULL::uuid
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
  v_member_id uuid := public.nk_approved_member_id(p_member_token);
  v_client_member_id uuid := public.nk_client_member_id(p_member_token);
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
    RETURN jsonb_build_object('id', r.id, 'unpublished', true);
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
  v_dl_unlocked := v_is_admin OR (v_client_member_id IS NOT NULL) OR NOT v_has_dl_pw;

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
$$;

CREATE OR REPLACE FUNCTION public.nk_verify_download_password(
  p_post_id bigint,
  p_password text,
  p_member_token uuid DEFAULT NULL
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
  IF public.nk_client_member_id(p_member_token) IS NOT NULL THEN
    RETURN true;
  END IF;
  IF coalesce(btrim(r.download_password), '') = '' THEN
    RETURN true;
  END IF;
  RETURN coalesce(btrim(p_password), '') <> '' AND btrim(p_password) = btrim(r.download_password);
END;
$$;

-- ---------- 10. 견적/샘플 JSON 확장 & 간편 샘플 요청 접수 RPC ----------
CREATE OR REPLACE FUNCTION public.nk_proposal_public_json(r public.nk_proposal_requests)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'id', r.id,
    'receipt_code', r.receipt_code,
    'request_type', coalesce(r.request_type, 'proposal'),
    'won_name', r.won_name,
    'manager_name', r.manager_name,
    'phone', r.phone,
    'email', r.email,
    'region', r.region,
    'visit_date', CASE WHEN r.visit_date IS NULL THEN NULL ELSE to_char(r.visit_date, 'YYYY-MM-DD') END,
    'items_text', r.items_text,
    'item_post_ids', coalesce(to_jsonb(r.item_post_ids), '[]'::jsonb),
    'inquiry', r.inquiry,
    'status', r.status,
    'revision_count', r.revision_count,
    'created_at', r.created_at,
    'updated_at', r.updated_at
  );
$$;

CREATE OR REPLACE FUNCTION public.nk_create_sample_request(
  p_member_token uuid,
  p_items_text text,
  p_item_post_ids bigint[] DEFAULT '{}'::bigint[],
  p_inquiry text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_member_id uuid := public.nk_approved_member_id(p_member_token);
  m public.nk_members;
  v_phone text;
  v_phone_digits text;
  v_items text := btrim(coalesce(p_items_text, ''));
  v_inquiry text := nullif(btrim(coalesce(p_inquiry, '')), '');
  v_receipt text;
  v_rand_pw text;
  v_row public.nk_proposal_requests;
BEGIN
  IF v_member_id IS NULL THEN
    RAISE EXCEPTION 'NK_MEMBER_SESSION_INVALID';
  END IF;
  IF length(v_items) = 0 THEN
    RAISE EXCEPTION '요청할 샘플 교재를 1종 이상 선택해 주세요.';
  END IF;
  IF length(v_items) > 4000 THEN
    RAISE EXCEPTION '선택 항목이 너무 깁니다.';
  END IF;

  SELECT * INTO m FROM public.nk_members WHERE id = v_member_id;
  v_phone_digits := public.nk_digits(public.nk_phone_dec(m.phone_enc));
  IF length(v_phone_digits) = 11 THEN
    v_phone := substr(v_phone_digits, 1, 3) || '-' || substr(v_phone_digits, 4, 4) || '-' || substr(v_phone_digits, 8, 4);
  ELSIF length(v_phone_digits) = 10 THEN
    v_phone := substr(v_phone_digits, 1, 3) || '-' || substr(v_phone_digits, 4, 3) || '-' || substr(v_phone_digits, 7, 4);
  ELSE
    v_phone := v_phone_digits;
  END IF;

  v_receipt := 'NKS-' || to_char(now() AT TIME ZONE 'Asia/Seoul', 'YYYYMMDD') || '-' || upper(substr(encode(extensions.gen_random_bytes(3), 'hex'), 1, 4));
  v_rand_pw := encode(extensions.gen_random_bytes(24), 'hex');

  INSERT INTO public.nk_proposal_requests (
    receipt_code, request_type, won_name, manager_name, phone, phone_digits,
    email, region, items_text, item_post_ids, inquiry, password_hash, status, member_id
  )
  VALUES (
    v_receipt, 'sample', m.kg, m.name, v_phone, v_phone_digits,
    nullif(btrim(coalesce(m.email, '')), ''), m.region, v_items,
    coalesce(p_item_post_ids, '{}'::bigint[]),
    coalesce(v_inquiry, '홈페이지 간편 샘플 요청'),
    extensions.crypt(v_rand_pw, extensions.gen_salt('bf')),
    '접수', m.id
  )
  RETURNING * INTO v_row;

  BEGIN
    INSERT INTO public.site_daily_events (visit_date, event_key, event_count, updated_at)
    VALUES ((now() AT TIME ZONE 'Asia/Seoul')::date, 'quote_submit', 1, now())
    ON CONFLICT (visit_date, event_key) DO UPDATE SET
      event_count = public.site_daily_events.event_count + 1,
      updated_at = now();
  EXCEPTION WHEN undefined_table THEN NULL;
  END;

  RETURN public.nk_proposal_public_json(v_row);
END;
$$;

-- ---------- 11. 우리 원 서랍(마이페이지) 요약 조회 RPC ----------
CREATE OR REPLACE FUNCTION public.nk_member_drawer_summary(p_token uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_member_id uuid := public.nk_approved_member_id(p_token);
  v_scraps jsonb := '[]'::jsonb;
  v_qna jsonb := '[]'::jsonb;
  v_proposals jsonb := '[]'::jsonb;
BEGIN
  IF v_member_id IS NULL THEN
    RAISE EXCEPTION 'NK_MEMBER_SESSION_INVALID';
  END IF;

  SELECT coalesce(scraps, '[]'::jsonb) INTO v_scraps
    FROM public.nk_members
   WHERE id = v_member_id;

  SELECT coalesce(jsonb_agg(row_json ORDER BY created_at DESC), '[]'::jsonb)
    INTO v_qna
    FROM (
      SELECT
        p.created_at,
        jsonb_build_object(
          'id', p.id,
          'title', p.title,
          'created_at', p.created_at,
          'reply_count', coalesce(c.reply_count, 0),
          'latest_reply', c.latest_reply,
          'latest_reply_at', c.latest_reply_at
        ) AS row_json
      FROM public.total_posts p
      LEFT JOIN LATERAL (
        SELECT
          count(*)::int AS reply_count,
          (SELECT pc.content FROM public.post_comments pc WHERE pc.post_id = p.id ORDER BY pc.created_at DESC LIMIT 1) AS latest_reply,
          max(pc2.created_at) AS latest_reply_at
        FROM public.post_comments pc2
        WHERE pc2.post_id = p.id
      ) c ON true
      WHERE p.member_id = v_member_id
        AND coalesce(p.category, '') = 'qna'
      ORDER BY p.created_at DESC
      LIMIT 15
    ) q;

  SELECT coalesce(jsonb_agg(public.nk_proposal_public_json(r) ORDER BY r.created_at DESC), '[]'::jsonb)
    INTO v_proposals
    FROM (
      SELECT *
        FROM public.nk_proposal_requests
       WHERE member_id = v_member_id
       ORDER BY created_at DESC
       LIMIT 20
    ) r;

  RETURN jsonb_build_object(
    'scraps', v_scraps,
    'qna', v_qna,
    'proposals', v_proposals
  );
END;
$$;

-- ---------- 12. 관리자 회원 목록 RPC 확장 (등급·전환요청 포함) ----------
CREATE OR REPLACE FUNCTION public.nk_admin_members()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.nk_is_admin() THEN
    RAISE EXCEPTION '관리자만 볼 수 있어요.';
  END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object(
      'id', id,
      'kg', kg,
      'name', name,
      'phone', public.nk_phone_dec(phone_enc),
      'region', region,
      'status', status,
      'member_tier', coalesce(member_tier, 'client'),
      'client_requested', coalesce(client_requested, false),
      'privacy_agreed_at', privacy_agreed_at,
      'email', email,
      'sheet_name', sheet_name,
      'created_at', created_at,
      'approved_at', approved_at
    ) ORDER BY created_at DESC)
    FROM public.nk_members
  ), '[]'::jsonb);
END;
$$;

-- ---------- 13. 권한 부여 ----------
REVOKE ALL ON FUNCTION
  public.nk_homepage_signup(text, text, text, text, text, boolean, boolean),
  public.nk_request_client_upgrade(uuid),
  public.nk_save_member_scraps(uuid, jsonb),
  public.nk_place_order(uuid, jsonb),
  public.nk_get_public_post(bigint, text, uuid),
  public.nk_verify_download_password(bigint, text, uuid),
  public.nk_create_sample_request(uuid, text, bigint[], text),
  public.nk_member_drawer_summary(uuid)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION
  public.nk_homepage_signup(text, text, text, text, text, boolean, boolean),
  public.nk_request_client_upgrade(uuid),
  public.nk_save_member_scraps(uuid, jsonb),
  public.nk_place_order(uuid, jsonb),
  public.nk_get_public_post(bigint, text, uuid),
  public.nk_verify_download_password(bigint, text, uuid),
  public.nk_create_sample_request(uuid, text, bigint[], text),
  public.nk_member_drawer_summary(uuid)
TO anon, authenticated;

REVOKE ALL ON FUNCTION public.nk_admin_members() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.nk_admin_members() TO authenticated;

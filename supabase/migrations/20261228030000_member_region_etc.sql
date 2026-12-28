-- =========================================================
-- 회원 지역 선택에 '기타' 추가 (김포·고양·파주·강화·기타)
-- =========================================================

ALTER TABLE public.nk_members
  DROP CONSTRAINT IF EXISTS nk_members_region_check;

ALTER TABLE public.nk_members
  ADD CONSTRAINT nk_members_region_check
  CHECK (region IN ('김포', '고양', '파주', '강화', '기타'));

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
  IF v_region NOT IN ('김포', '고양', '파주', '강화', '기타') THEN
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

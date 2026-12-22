-- 견적 요청 보안 보강:
-- 1) public.nk_proposal_public_json 함수의 search_path 고정 (advisor 0011_function_search_path_mutable 해소)
-- 2) 내부 헬퍼 함수 2종의 anon / authenticated EXECUTE 기본 권한 회수

ALTER FUNCTION public.nk_proposal_public_json(public.nk_proposal_requests)
  SET search_path = public;

REVOKE ALL ON FUNCTION
  public.nk_proposal_public_json(public.nk_proposal_requests),
  public.nk_generate_proposal_receipt_code()
FROM PUBLIC, anon, authenticated;

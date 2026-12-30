-- 뉴키즈 납품앱·주문앱 보안·정합성·성능 통합 패치 (2026-12)
-- Supabase 대시보드 > SQL Editor에 통째로 붙여 넣고 실행하세요. 여러 번 실행해도 안전합니다.
--
-- 포함 내용:
--   1. 핵심 인덱스 추가 (nk_members.token UNIQUE, nk_orders, nk_visits, 배치 부분 인덱스)
--   2. 내부 헬퍼 함수 권한 회수 (REVOKE FROM public, anon, authenticated)
--   3. 로그인 브루트포스 방어 (nk_auth_guard: 5회 실패 시 15분 잠금) 및 nk_logout(토큰 회전)
--   4. nk_my_orders 대용량 photos 디토스트 제거 최적화
--   5. nk_request_stmt 승인 회원·주문 유효성 검증 보강
--   6. nk_admins / nk_sales_viewers 소문자 제약 보강
--   7. nk_open_gatherings 미승인 차단, nk_gathering_signup FOR UPDATE, nk_gathering_cancel 마감 차단
--   8. nk_place_order 입력·사진 크기·배열 타입 검증 보강

-- ---------- 1. 핵심 성능 인덱스 ----------
create unique index if not exists nk_members_token_key on public.nk_members(token);
create index if not exists nk_orders_created_idx on public.nk_orders(created_at desc);
create index if not exists nk_orders_sheet_pending_idx on public.nk_orders(created_at)
  where kind = 'book' and state >= 1 and sheet_synced_at is null;
create index if not exists nk_orders_ec_pending_idx on public.nk_orders(created_at)
  where kind = 'book' and state >= 1 and ec_synced_at is null;
do $$ begin
  if to_regclass('public.nk_visits') is not null then
    execute 'create index if not exists nk_visits_date_id_idx on public.nk_visits(visit_date desc, id desc)';
  end if;
end $$;

-- ---------- 2. 관리자/열람자 이메일 소문자 정규화 및 제약 ----------
update public.nk_admins set email = lower(email) where email <> lower(email);
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'nk_admins_email_lower') then
    alter table public.nk_admins add constraint nk_admins_email_lower check (email = lower(email));
  end if;
  if to_regclass('public.nk_sales_viewers') is not null then
    execute 'update public.nk_sales_viewers set email = lower(email) where email <> lower(email)';
    if not exists (select 1 from pg_constraint where conname = 'nk_sales_viewers_email_lower') then
      alter table public.nk_sales_viewers add constraint nk_sales_viewers_email_lower check (email = lower(email));
    end if;
  end if;
end $$;

-- ---------- 3. 내부 헬퍼 함수 권한 명시 회수 ----------
revoke all on function public.nk_is_admin() from public, anon;
grant execute on function public.nk_is_admin() to authenticated;
do $$ begin
  if to_regprocedure('public.nk_sheet_key_ok(text)') is not null then
    execute 'revoke all on function public.nk_sheet_key_ok(text) from public, anon, authenticated';
  end if;
  if to_regprocedure('public.nk_visit_viewer()') is not null then
    execute 'revoke all on function public.nk_visit_viewer() from public, anon';
    execute 'grant execute on function public.nk_visit_viewer() to authenticated';
  end if;
end $$;

-- ---------- 4. 로그인 브루트포스 방어(Rate Limit) 및 로그아웃 토큰 회전 ----------
create table if not exists public.nk_auth_guard (
  key          text primary key,
  fail_count   int not null default 0,
  locked_until timestamptz,
  updated_at   timestamptz not null default now()
);
alter table public.nk_auth_guard enable row level security; -- 정책 없음: SECURITY DEFINER 함수만 접근

create or replace function public.nk_guard_check(p_key text) returns void
language plpgsql security definer set search_path = public as $$
declare g public.nk_auth_guard;
begin
  select * into g from public.nk_auth_guard where key = p_key;
  if g.locked_until is not null and g.locked_until > now() then
    raise exception '비밀번호를 여러 번 틀렸어요. 15분 뒤에 다시 시도하거나 사무실(010-2333-2563)로 연락 주세요.';
  end if;
end $$;

create or replace function public.nk_guard_fail(p_key text) returns void
language plpgsql security definer set search_path = public as $$
declare c int;
begin
  insert into public.nk_auth_guard (key, fail_count, updated_at)
  values (p_key, 1, now())
  on conflict (key) do update
    set fail_count = case when nk_auth_guard.updated_at < now() - interval '15 minutes' then 1 else nk_auth_guard.fail_count + 1 end,
        locked_until = case when (case when nk_auth_guard.updated_at < now() - interval '15 minutes' then 1 else nk_auth_guard.fail_count + 1 end) >= 5
                            then now() + interval '15 minutes' else null end,
        updated_at = now()
  returning fail_count into c;
end $$;

create or replace function public.nk_guard_reset(p_key text) returns void
language sql security definer set search_path = public as $$
  delete from public.nk_auth_guard where key = p_key;
$$;

create or replace function public.nk_guard_check_msg(p_key text) returns text
language plpgsql stable security definer set search_path = public as $$
declare g public.nk_auth_guard;
begin
  select * into g from public.nk_auth_guard where key = p_key;
  if g.locked_until is not null and g.locked_until > now() then
    return '비밀번호를 여러 번 틀렸어요. 15분 뒤에 다시 시도하거나 사무실(010-2333-2563)로 연락 주세요.';
  end if;
  return null;
end $$;

revoke all on function public.nk_guard_check(text), public.nk_guard_check_msg(text), public.nk_guard_fail(text), public.nk_guard_reset(text) from public, anon, authenticated;

create or replace function public.nk_login(p_phone text, p_pin text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare m public.nk_members; ph_hash text := public.nk_phone_hash(p_phone); v_lock_msg text;
begin
  v_lock_msg := public.nk_guard_check_msg('login:' || ph_hash);
  if v_lock_msg is not null then return jsonb_build_object('_nk_err', v_lock_msg); end if;
  select * into m from public.nk_members where phone_hash = ph_hash;
  if m.id is null then
    perform public.nk_guard_fail('login:' || ph_hash);
    return jsonb_build_object('_nk_err', '번호나 비밀번호가 맞지 않아요.');
  end if;
  if m.pin_ver < 2 then return jsonb_build_object('_nk_err', 'NK_UPGRADE'); end if;
  if m.pin_hash <> crypt(p_pin, m.pin_hash) then
    perform public.nk_guard_fail('login:' || ph_hash);
    return jsonb_build_object('_nk_err', '번호나 비밀번호가 맞지 않아요.');
  end if;
  perform public.nk_guard_reset('login:' || ph_hash);
  return public.nk_member_json(m);
end $$;

create or replace function public.nk_login_upgrade(p_phone text, p_pin_old text, p_pin text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare m public.nk_members; ph_hash text := public.nk_phone_hash(p_phone); v_lock_msg text;
begin
  v_lock_msg := public.nk_guard_check_msg('login:' || ph_hash);
  if v_lock_msg is not null then return jsonb_build_object('_nk_err', v_lock_msg); end if;
  select * into m from public.nk_members where phone_hash = ph_hash and pin_ver < 2;
  if m.id is null or m.pin_hash <> crypt(p_pin_old, m.pin_hash) or coalesce(p_pin, '') !~ '^[0-9a-f]{64}$' then
    perform public.nk_guard_fail('login:' || ph_hash);
    return jsonb_build_object('_nk_err', '번호나 비밀번호가 맞지 않아요.');
  end if;
  perform public.nk_guard_reset('login:' || ph_hash);
  update public.nk_members set pin_hash = crypt(p_pin, gen_salt('bf')), pin_ver = 2 where id = m.id returning * into m;
  return public.nk_member_json(m);
end $$;

create or replace function public.nk_logout(p_token uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.nk_members set token = gen_random_uuid() where token = p_token;
end $$;

revoke all on function public.nk_logout(uuid) from public;
grant execute on function public.nk_logout(uuid) to anon, authenticated;

-- ---------- 5. nk_my_orders 성능 최적화 (photos 디토스트 회피) ----------
create or replace function public.nk_my_orders(p_token uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare m public.nk_members;
begin
  select * into m from public.nk_members where token = p_token;
  if m.id is null then raise exception '다시 로그인해 주세요.'; end if;
  return coalesce((
    select jsonb_agg(to_jsonb(o) order by o.created_at desc)
      from (
        select id, kind, month, lines, quote_want, quote_email, quote_sent, pay,
               stmt_want, stmt_email, stmt_at, stmt_sent, state, done, as_info, memo, log,
               created_at, updated_at
          from public.nk_orders
         where member_id = m.id
         order by created_at desc
         limit 100
      ) o
  ), '[]'::jsonb);
end $$;

-- ---------- 6. nk_request_stmt 승인 회원·주문 유효성 검증 ----------
create or replace function public.nk_request_stmt(p_token uuid, p_order_id bigint, p_email text)
returns void language plpgsql security definer set search_path = public as $$
declare m public.nk_members; em text := left(trim(coalesce(p_email, '')), 200);
begin
  select * into m from public.nk_members where token = p_token;
  if m.id is null then raise exception '다시 로그인해 주세요.'; end if;
  if m.status <> 'approved' or coalesce(m.member_tier, 'client') <> 'client' then raise exception '거래 원 승인 후에 이용할 수 있어요.'; end if;
  if em !~ '.+@.+\..+' then raise exception '메일 주소를 확인해 주세요.'; end if;
  update public.nk_orders
     set stmt_want = true, stmt_email = em, stmt_at = now(), updated_at = now(),
         log = log || jsonb_build_array(jsonb_build_object('at', now(), 't', '거래명세서 요청'))
   where id = p_order_id and member_id = m.id and kind in ('book', 'goods') and not stmt_want;
  if not found then raise exception '이미 요청했거나 요청할 수 없는 주문이에요.'; end if;
  update public.nk_members set email = em where id = m.id;
end $$;

-- ---------- 7. 행사 신청 동시성(FOR UPDATE) · 마감 취소 차단 · 미승인 차단 ----------
create or replace function public.nk_open_gatherings(p_token uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare m public.nk_members;
begin
  select * into m from public.nk_members where token = p_token;
  if m.id is null then raise exception '다시 로그인해 주세요.'; end if;
  if m.status <> 'approved' or coalesce(m.member_tier, 'client') <> 'client' then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', g.id, 'title', g.title, 'when_text', g.when_text, 'place', g.place, 'body', g.body, 'deadline', g.deadline,
      'closed', (g.deadline is not null and g.deadline < (now() at time zone 'Asia/Seoul')::date)
                or (g.max_count is not null and (select coalesce(sum(people),0) from public.nk_gathering_signups x where x.gathering_id = g.id and x.member_id <> m.id) >= g.max_count),
      'mine', (select jsonb_build_object('name', s.name, 'phone', public.nk_phone_dec(s.phone_enc), 'people', s.people, 'memo', s.memo)
               from public.nk_gathering_signups s where s.gathering_id = g.id and s.member_id = m.id)
    ) order by g.created_at desc) from public.nk_gatherings g where g.open), '[]');
end $$;

create or replace function public.nk_gathering_signup(p_token uuid, p_id bigint, p_name text, p_phone text, p_people int, p_memo text)
returns void language plpgsql security definer set search_path = public as $$
declare m public.nk_members; g public.nk_gatherings; used int;
begin
  select * into m from public.nk_members where token = p_token;
  if m.id is null then raise exception '다시 로그인해 주세요.'; end if;
  if m.status <> 'approved' or coalesce(m.member_tier, 'client') <> 'client' then raise exception '거래 원 승인 후에 이용할 수 있어요.'; end if;
  select * into g from public.nk_gatherings where id = p_id and open for update;
  if g.id is null then raise exception '지금은 신청을 받지 않는 행사예요.'; end if;
  if g.deadline is not null and g.deadline < (now() at time zone 'Asia/Seoul')::date then raise exception '신청이 마감됐어요.'; end if;
  if length(trim(coalesce(p_name,''))) = 0 then raise exception '참석하실 분 성함을 적어주세요.'; end if;
  if length(public.nk_digits(p_phone)) not between 9 and 11 then raise exception '연락처를 확인해 주세요.'; end if;
  if coalesce(p_people,0) not between 1 and 20 then raise exception '인원을 확인해 주세요.'; end if;
  if g.max_count is not null then
    select coalesce(sum(people),0) into used from public.nk_gathering_signups where gathering_id = g.id and member_id <> m.id;
    if used + p_people > g.max_count then raise exception '자리가 % 명 남았어요.', greatest(g.max_count - used, 0); end if;
  end if;
  insert into public.nk_gathering_signups (gathering_id, member_id, name, phone_enc, people, memo)
  values (g.id, m.id, left(trim(p_name), 40), public.nk_phone_enc(p_phone), p_people, nullif(left(trim(coalesce(p_memo,'')), 500), ''))
  on conflict (gathering_id, member_id) do update
    set name = excluded.name, phone_enc = excluded.phone_enc, people = excluded.people, memo = excluded.memo, updated_at = now();
end $$;

create or replace function public.nk_gathering_cancel(p_token uuid, p_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare m public.nk_members; g public.nk_gatherings;
begin
  select * into m from public.nk_members where token = p_token;
  if m.id is null then raise exception '다시 로그인해 주세요.'; end if;
  if m.status <> 'approved' or coalesce(m.member_tier, 'client') <> 'client' then raise exception '거래 원 승인 후에 이용할 수 있어요.'; end if;
  select * into g from public.nk_gatherings where id = p_id and open;
  if g.id is null or (g.deadline is not null and g.deadline < (now() at time zone 'Asia/Seoul')::date) then
    raise exception '신청이 마감되어 취소할 수 없어요. 사무실로 연락 주세요.';
  end if;
  delete from public.nk_gathering_signups where gathering_id = p_id and member_id = m.id;
end $$;

-- ---------- 8. nk_place_order 검증 보강 ----------
create or replace function public.nk_place_order(p_token uuid, p_order jsonb)
returns bigint language plpgsql security definer set search_path = public as $$
declare
  m public.nk_members; oid bigint;
  k text := p_order ->> 'kind';
  ph jsonb := p_order -> 'photos';
  ln jsonb := coalesce(p_order -> 'lines', '[]'::jsonb);
  qw boolean := coalesce((p_order ->> 'quote_want')::boolean, false);
  qe text := nullif(left(trim(coalesce(p_order ->> 'quote_email', '')), 200), '');
begin
  select * into m from public.nk_members where token = p_token;
  if m.id is null then raise exception '다시 로그인해 주세요.'; end if;
  if m.status <> 'approved' or coalesce(m.member_tier, 'client') <> 'client' then raise exception '거래 원 승인 후에 주문할 수 있어요. 관리자 확인 후 바로 이용하실 수 있습니다.'; end if;
  if k is null or k not in ('book','goods','as','ask','event','return') then raise exception '주문 종류가 올바르지 않아요.'; end if;
  if k in ('book','goods') and (jsonb_typeof(ln) <> 'array' or jsonb_array_length(ln) = 0) then raise exception '주문할 품목을 담아주세요.'; end if;
  if k = 'book' and nullif(p_order ->> 'month', '') is null then raise exception '주문 호수를 골라주세요.'; end if;
  if k = 'goods' and nullif(p_order ->> 'pay', '') is null then raise exception '결제 방법을 골라주세요.'; end if;
  if k = 'as' and (jsonb_array_length(coalesce(ph, '[]'::jsonb)) = 0
     or length(trim(coalesce(p_order -> 'as_info' ->> 'prog', ''))) = 0
     or length(trim(coalesce(p_order -> 'as_info' ->> 'step', ''))) = 0
     or length(trim(coalesce(p_order -> 'as_info' ->> 'ho', ''))) = 0) then raise exception '교재, 단계, 호수와 사진을 모두 입력해 주세요.'; end if;
  if k = 'ask' and length(trim(coalesce(p_order ->> 'memo', ''))) = 0 then raise exception '문의 내용을 적어주세요.'; end if;
  if k = 'event' and (length(trim(coalesce(p_order -> 'as_info' ->> 'name', ''))) = 0 or length(trim(coalesce(p_order -> 'as_info' ->> 'date', ''))) = 0
     or length(public.nk_digits(p_order -> 'as_info' ->> 'phone')) not between 9 and 11) then raise exception '행사, 날짜, 연락받을 번호를 확인해 주세요.'; end if;
  if k = 'return' and (length(trim(coalesce(p_order -> 'as_info' ->> 'item', ''))) = 0
     or length(trim(coalesce(p_order -> 'as_info' ->> 'ho', ''))) = 0
     or length(trim(coalesce(p_order -> 'as_info' ->> 'reason', ''))) = 0) then raise exception '반품할 교재, 호수, 사유를 골라주세요.'; end if;
  if (p_order ->> 'month') is not null and (p_order ->> 'month') !~ '^(1[0-2]|[1-9])월호$' then raise exception '호수가 올바르지 않아요.'; end if;
  if (p_order ->> 'pay') is not null and (p_order ->> 'pay') not in ('bank','invoice') then raise exception '결제 방법이 올바르지 않아요.'; end if;
  if qw and (qe is null or qe !~ '.+@.+\..+') then raise exception '견적서 받을 메일 주소를 확인해 주세요.'; end if;
  if ph is not null and jsonb_typeof(ph) <> 'null' and (jsonb_typeof(ph) <> 'array' or jsonb_array_length(ph) > 4
     or exists (select 1 from jsonb_array_elements(ph) e where jsonb_typeof(e) <> 'string' or length(e #>> '{}') > 450000
                or (e #>> '{}') !~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$'))
  then raise exception '사진을 다시 올려주세요.'; end if;
  insert into public.nk_orders (member_id, kind, month, lines, quote_want, quote_email, pay, as_info, photos, memo, log)
  values (m.id, k, p_order ->> 'month', ln,
          qw, qe,
          p_order ->> 'pay', p_order -> 'as_info', ph, nullif(left(trim(coalesce(p_order ->> 'memo', '')), 1000), ''),
          jsonb_build_array(jsonb_build_object('at', now(), 't', case when qw then '접수 · 견적서 요청' else '접수' end)))
  returning id into oid;
  if qe is not null then update public.nk_members set email = qe where id = m.id; end if;
  return oid;
end $$;

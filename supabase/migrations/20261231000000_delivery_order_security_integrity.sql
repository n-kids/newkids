-- 뉴키즈 납품앱 · 주문앱 보안 · 정합성 · 동시성 통합 마이그레이션 (2026-12-31)
-- 여러 번 실행해도 안전합니다.

-- =============================================================================
-- 1. ec_records / ec_drivers 최소 권한, 서버 타임스탬프 트리거, setting 재저장 차단
-- =============================================================================
do $$ begin
  if to_regclass('public.ec_records') is not null then
    execute 'revoke all on table public.ec_records from public, anon';
  end if;
  if to_regclass('public.ec_drivers') is not null then
    execute 'revoke all on table public.ec_drivers from public, anon';
  end if;
end $$;

create or replace function public.ec_touch()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

do $$ begin
  if to_regclass('public.ec_records') is not null then
    -- 혹시 남아 있는 평문 API 키 등 setting 레코드 즉시 물리 삭제
    execute $q$delete from public.ec_records where kind = 'setting'$q$;

    -- 서버 시계 기준 updated_at 강제 트리거 멱등 보장
    if not exists (
      select 1 from pg_trigger t
       join pg_class c on c.oid = t.tgrelid
       join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relname = 'ec_records' and t.tgname = 'ec_records_touch'
    ) then
      execute 'create trigger ec_records_touch before insert or update on public.ec_records for each row execute function public.ec_touch()';
    end if;

    -- ec_records INSERT/UPDATE 시 kind = 'setting' 재삽입/수정 영구 차단
    execute 'drop policy if exists ec_records_authorized_insert on public.ec_records';
    execute $q$
      create policy ec_records_authorized_insert
        on public.ec_records
        for insert
        to authenticated
        with check ((select public.ec_is_authorized_driver()) and kind <> 'setting')
    $q$;

    execute 'drop policy if exists ec_records_authorized_update on public.ec_records';
    execute $q$
      create policy ec_records_authorized_update
        on public.ec_records
        for update
        to authenticated
        using ((select public.ec_is_authorized_driver()))
        with check ((select public.ec_is_authorized_driver()) and kind <> 'setting')
    $q$;
  end if;
end $$;

-- realtime.messages RLS 정책 시도 (권한 부족 시 안전 건너뜀)
do $$ begin
  if to_regclass('realtime.messages') is not null then
    execute 'drop policy if exists ec_realtime_live_select on realtime.messages';
    execute $q$
      create policy ec_realtime_live_select
        on realtime.messages
        for select
        to authenticated
        using (
          (select realtime.topic()) = 'ec_records_live'
          and realtime.messages.extension = 'broadcast'
          and (select public.ec_is_authorized_driver())
        )
    $q$;

    execute 'drop policy if exists ec_realtime_live_insert on realtime.messages';
    execute $q$
      create policy ec_realtime_live_insert
        on realtime.messages
        for insert
        to authenticated
        with check (
          (select realtime.topic()) = 'ec_records_live'
          and realtime.messages.extension = 'broadcast'
          and (select public.ec_is_authorized_driver())
        )
    $q$;
  end if;
exception when insufficient_privilege or undefined_function or undefined_table then
  raise notice 'skip realtime.messages policy: %', sqlerrm;
end $$;

-- =============================================================================
-- 2. nk_login / nk_login_upgrade 브루트포스 방어 롤백 수정
--    실패 시 RAISE EXCEPTION 대신 _nk_err JSON 반환 → nk_guard_fail 기록 커밋 보장
-- =============================================================================
create or replace function public.nk_guard_check_msg(p_key text)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  g public.nk_auth_guard;
begin
  select * into g from public.nk_auth_guard where key = p_key;
  if g.locked_until is not null and g.locked_until > now() then
    return '비밀번호를 여러 번 틀렸어요. 15분 뒤에 다시 시도하거나 사무실(010-2333-2563)로 연락 주세요.';
  end if;
  return null;
end;
$$;

revoke all on function public.nk_guard_check_msg(text) from public, anon, authenticated;

create or replace function public.nk_login(p_phone text, p_pin text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  m public.nk_members;
  ph_hash text := public.nk_phone_hash(p_phone);
  v_lock_msg text;
begin
  v_lock_msg := public.nk_guard_check_msg('login:' || ph_hash);
  if v_lock_msg is not null then
    return jsonb_build_object('_nk_err', v_lock_msg);
  end if;

  select * into m from public.nk_members where phone_hash = ph_hash;
  if m.id is null then
    perform public.nk_guard_fail('login:' || ph_hash);
    return jsonb_build_object('_nk_err', '번호나 비밀번호가 맞지 않아요.');
  end if;
  if m.pin_ver < 2 then
    return jsonb_build_object('_nk_err', 'NK_UPGRADE');
  end if;
  if m.pin_hash <> crypt(p_pin, m.pin_hash) then
    perform public.nk_guard_fail('login:' || ph_hash);
    return jsonb_build_object('_nk_err', '번호나 비밀번호가 맞지 않아요.');
  end if;

  perform public.nk_guard_reset('login:' || ph_hash);
  return public.nk_member_json(m);
end;
$$;

create or replace function public.nk_login_upgrade(p_phone text, p_pin_old text, p_pin text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  m public.nk_members;
  ph_hash text := public.nk_phone_hash(p_phone);
  v_lock_msg text;
begin
  v_lock_msg := public.nk_guard_check_msg('login:' || ph_hash);
  if v_lock_msg is not null then
    return jsonb_build_object('_nk_err', v_lock_msg);
  end if;

  select * into m from public.nk_members where phone_hash = ph_hash and pin_ver < 2;
  if m.id is null or m.pin_hash <> crypt(p_pin_old, m.pin_hash) or coalesce(p_pin, '') !~ '^[0-9a-f]{64}$' then
    perform public.nk_guard_fail('login:' || ph_hash);
    return jsonb_build_object('_nk_err', '번호나 비밀번호가 맞지 않아요.');
  end if;

  perform public.nk_guard_reset('login:' || ph_hash);
  update public.nk_members
     set pin_hash = crypt(p_pin, gen_salt('bf')),
         pin_ver = 2
   where id = m.id
   returning * into m;
  return public.nk_member_json(m);
end;
$$;

revoke all on function public.nk_login(text, text), public.nk_login_upgrade(text, text, text) from public;
grant execute on function public.nk_login(text, text), public.nk_login_upgrade(text, text, text) to anon, authenticated;

-- =============================================================================
-- 3. nk_place_order 퇴행 복구 + 비거래 원(prospect) 권한 경계 완성
-- =============================================================================
create or replace function public.nk_request_stmt(p_token uuid, p_order_id bigint, p_email text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  m public.nk_members;
  em text := left(trim(coalesce(p_email, '')), 200);
begin
  select * into m from public.nk_members where token = p_token;
  if m.id is null then raise exception '다시 로그인해 주세요.'; end if;
  if m.status <> 'approved' or coalesce(m.member_tier, 'client') <> 'client' then
    raise exception '거래 원 승인 후에 이용할 수 있어요.';
  end if;
  if em !~ '.+@.+\..+' then raise exception '메일 주소를 확인해 주세요.'; end if;
  update public.nk_orders
     set stmt_want = true, stmt_email = em, stmt_at = now(), updated_at = now(),
         log = log || jsonb_build_array(jsonb_build_object('at', now(), 't', '거래명세서 요청'))
   where id = p_order_id and member_id = m.id and kind in ('book', 'goods') and not stmt_want;
  if not found then raise exception '이미 요청했거나 요청할 수 없는 주문이에요.'; end if;
  update public.nk_members set email = em where id = m.id;
end;
$$;

create or replace function public.nk_open_gatherings(p_token uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  m public.nk_members;
begin
  select * into m from public.nk_members where token = p_token;
  if m.id is null then raise exception '다시 로그인해 주세요.'; end if;
  if m.status <> 'approved' or coalesce(m.member_tier, 'client') <> 'client' then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', g.id, 'title', g.title, 'when_text', g.when_text, 'place', g.place, 'body', g.body, 'deadline', g.deadline,
      'closed', (g.deadline is not null and g.deadline < (now() at time zone 'Asia/Seoul')::date)
                or (g.max_count is not null and (select coalesce(sum(people), 0) from public.nk_gathering_signups x where x.gathering_id = g.id and x.member_id <> m.id) >= g.max_count),
      'mine', (select jsonb_build_object('name', s.name, 'phone', public.nk_phone_dec(s.phone_enc), 'people', s.people, 'memo', s.memo)
                 from public.nk_gathering_signups s where s.gathering_id = g.id and s.member_id = m.id)
    ) order by g.created_at desc)
      from public.nk_gatherings g where g.open
  ), '[]'::jsonb);
end;
$$;

create or replace function public.nk_gathering_signup(p_token uuid, p_id bigint, p_name text, p_phone text, p_people int, p_memo text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  m public.nk_members;
  g public.nk_gatherings;
  used int;
begin
  select * into m from public.nk_members where token = p_token;
  if m.id is null then raise exception '다시 로그인해 주세요.'; end if;
  if m.status <> 'approved' or coalesce(m.member_tier, 'client') <> 'client' then
    raise exception '거래 원 승인 후에 이용할 수 있어요.';
  end if;
  select * into g from public.nk_gatherings where id = p_id and open for update;
  if g.id is null then raise exception '지금은 신청을 받지 않는 행사예요.'; end if;
  if g.deadline is not null and g.deadline < (now() at time zone 'Asia/Seoul')::date then raise exception '신청이 마감됐어요.'; end if;
  if length(trim(coalesce(p_name, ''))) = 0 then raise exception '참석하실 분 성함을 적어주세요.'; end if;
  if length(public.nk_digits(p_phone)) not between 9 and 11 then raise exception '연락처를 확인해 주세요.'; end if;
  if coalesce(p_people, 0) not between 1 and 20 then raise exception '인원을 확인해 주세요.'; end if;
  if g.max_count is not null then
    select coalesce(sum(people), 0) into used from public.nk_gathering_signups where gathering_id = g.id and member_id <> m.id;
    if used + p_people > g.max_count then raise exception '자리가 % 명 남았어요.', greatest(g.max_count - used, 0); end if;
  end if;
  insert into public.nk_gathering_signups (gathering_id, member_id, name, phone_enc, people, memo)
  values (g.id, m.id, left(trim(p_name), 40), public.nk_phone_enc(p_phone), p_people, nullif(left(trim(coalesce(p_memo, '')), 500), ''))
  on conflict (gathering_id, member_id) do update
    set name = excluded.name, phone_enc = excluded.phone_enc, people = excluded.people, memo = excluded.memo, updated_at = now();
end;
$$;

create or replace function public.nk_gathering_cancel(p_token uuid, p_id bigint)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  m public.nk_members;
  g public.nk_gatherings;
begin
  select * into m from public.nk_members where token = p_token;
  if m.id is null then raise exception '다시 로그인해 주세요.'; end if;
  if m.status <> 'approved' or coalesce(m.member_tier, 'client') <> 'client' then
    raise exception '거래 원 승인 후에 이용할 수 있어요.';
  end if;
  select * into g from public.nk_gatherings where id = p_id and open;
  if g.id is null or (g.deadline is not null and g.deadline < (now() at time zone 'Asia/Seoul')::date) then
    raise exception '신청이 마감되어 취소할 수 없어요. 사무실로 연락 주세요.';
  end if;
  delete from public.nk_gathering_signups where gathering_id = p_id and member_id = m.id;
end;
$$;

create or replace function public.nk_place_order(p_token uuid, p_order jsonb)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  m public.nk_members;
  oid bigint;
  k text := p_order ->> 'kind';
  ph jsonb := p_order -> 'photos';
  ln jsonb := coalesce(p_order -> 'lines', '[]'::jsonb);
  qw boolean := coalesce((p_order ->> 'quote_want')::boolean, false);
  qe text := nullif(left(trim(coalesce(p_order ->> 'quote_email', '')), 200), '');
begin
  select * into m from public.nk_members where token = p_token;
  if m.id is null then raise exception '다시 로그인해 주세요.'; end if;
  if m.status <> 'approved' or coalesce(m.member_tier, 'client') <> 'client' then
    raise exception '거래 원 승인 후에 주문할 수 있어요. 관리자 확인 후 바로 이용하실 수 있습니다.';
  end if;
  if k is null or k not in ('book', 'goods', 'as', 'ask', 'event', 'return') then
    raise exception '주문 종류가 올바르지 않아요.';
  end if;
  if k in ('book', 'goods') and (jsonb_typeof(ln) <> 'array' or jsonb_array_length(ln) = 0) then
    raise exception '주문할 품목을 담아주세요.';
  end if;
  if k = 'book' and nullif(p_order ->> 'month', '') is null then
    raise exception '주문 호수를 골라주세요.';
  end if;
  if k = 'goods' and nullif(p_order ->> 'pay', '') is null then
    raise exception '결제 방법을 골라주세요.';
  end if;
  if k = 'as' and (
     jsonb_array_length(coalesce(ph, '[]'::jsonb)) = 0
     or length(trim(coalesce(p_order -> 'as_info' ->> 'prog', ''))) = 0
     or length(trim(coalesce(p_order -> 'as_info' ->> 'step', ''))) = 0
     or length(trim(coalesce(p_order -> 'as_info' ->> 'ho', ''))) = 0
  ) then
    raise exception '교재, 단계, 호수와 사진을 모두 입력해 주세요.';
  end if;
  if k = 'ask' and length(trim(coalesce(p_order ->> 'memo', ''))) = 0 then
    raise exception '문의 내용을 적어주세요.';
  end if;
  if k = 'event' and (
     length(trim(coalesce(p_order -> 'as_info' ->> 'name', ''))) = 0
     or length(trim(coalesce(p_order -> 'as_info' ->> 'date', ''))) = 0
     or length(public.nk_digits(p_order -> 'as_info' ->> 'phone')) not between 9 and 11
  ) then
    raise exception '행사, 날짜, 연락받을 번호를 확인해 주세요.';
  end if;
  if k = 'return' and (
     length(trim(coalesce(p_order -> 'as_info' ->> 'item', ''))) = 0
     or length(trim(coalesce(p_order -> 'as_info' ->> 'ho', ''))) = 0
     or length(trim(coalesce(p_order -> 'as_info' ->> 'reason', ''))) = 0
  ) then
    raise exception '반품할 교재, 호수, 사유를 골라주세요.';
  end if;
  if (p_order ->> 'month') is not null and (p_order ->> 'month') !~ '^(1[0-2]|[1-9])월호$' then
    raise exception '호수가 올바르지 않아요.';
  end if;
  if (p_order ->> 'pay') is not null and (p_order ->> 'pay') not in ('bank', 'invoice') then
    raise exception '결제 방법이 올바르지 않아요.';
  end if;
  if qw and (qe is null or qe !~ '.+@.+\..+') then
    raise exception '견적서 받을 메일 주소를 확인해 주세요.';
  end if;
  if ph is not null and jsonb_typeof(ph) <> 'null' and (
     jsonb_typeof(ph) <> 'array'
     or jsonb_array_length(ph) > 4
     or exists (
       select 1 from jsonb_array_elements(ph) e
        where jsonb_typeof(e) <> 'string'
           or length(e #>> '{}') > 450000
           or (e #>> '{}') !~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$'
     )
  ) then
    raise exception '사진을 다시 올려주세요.';
  end if;

  insert into public.nk_orders (member_id, kind, month, lines, quote_want, quote_email, pay, as_info, photos, memo, log)
  values (
    m.id, k, p_order ->> 'month', ln,
    qw, qe,
    p_order ->> 'pay', p_order -> 'as_info', ph, nullif(left(trim(coalesce(p_order ->> 'memo', '')), 1000), ''),
    jsonb_build_array(jsonb_build_object('at', now(), 't', case when qw then '접수 · 견적서 요청' else '접수' end))
  )
  returning id into oid;

  if qe is not null then
    update public.nk_members set email = qe where id = m.id;
  end if;
  return oid;
end;
$$;

revoke all on function
  public.nk_request_stmt(uuid, bigint, text),
  public.nk_open_gatherings(uuid),
  public.nk_gathering_signup(uuid, bigint, text, text, int, text),
  public.nk_gathering_cancel(uuid, bigint),
  public.nk_place_order(uuid, jsonb)
from public;

grant execute on function
  public.nk_request_stmt(uuid, bigint, text),
  public.nk_open_gatherings(uuid),
  public.nk_gathering_signup(uuid, bigint, text, text, int, text),
  public.nk_gathering_cancel(uuid, bigint),
  public.nk_place_order(uuid, jsonb)
to anon, authenticated;

-- =============================================================================
-- 4. nk_sheet_key_ok bcrypt CPU DoS 완화 (SHA-256 자동 캐시 프리체크 + 길이 가드)
-- =============================================================================
create or replace function public.nk_sheet_key_ok(p_key text)
returns boolean
language plpgsql
volatile
security definer
set search_path = public, extensions
as $$
declare
  v_sha text;
  v_bf text;
  v_calc text;
begin
  if p_key is null or length(p_key) < 8 or length(p_key) > 256 then
    return false;
  end if;

  select v into v_sha from public.nk_settings where k = 'sheet_key_sha256';
  v_calc := encode(digest(p_key, 'sha256'), 'hex');
  if v_sha is not null then
    return v_sha = v_calc;
  end if;

  select v into v_bf from public.nk_settings where k = 'sheet_key_hash';
  if v_bf is null then
    return false;
  end if;

  if v_bf = crypt(p_key, v_bf) then
    insert into public.nk_settings (k, v)
    values ('sheet_key_sha256', v_calc)
    on conflict (k) do update set v = excluded.v;
    return true;
  end if;

  return false;
end;
$$;

revoke all on function public.nk_sheet_key_ok(text) from public, anon, authenticated;

-- =============================================================================
-- 5. 납품앱 연동 RPC 정합성 강화 (nk_ec_norm / inst_kind / push / pickup / delivered / sheet_apply)
-- =============================================================================
create or replace function public.nk_ec_norm(p text)
returns text
language sql
immutable
set search_path = public
as $$
  select lower(
    regexp_replace(
      regexp_replace(
        regexp_replace(
          regexp_replace(
            regexp_replace(
              regexp_replace(coalesce(p, ''), '\(.*?\)', '', 'g'),
              '[·\-\s]+', '', 'g'
            ),
            '^(고양시립|김포시립|파주시립|강화군립|시립|군립|도립|국공립|구립|사립|법인|직장)', ''
          ),
          '(병설유치원|유치원|어린이집)$', ''
        ),
        '초등학교병설$', '초'
      ),
      '초등학교$', '초'
    )
  );
$$;

create or replace function public.nk_ec_inst_kind(p text)
returns text
language sql
immutable
set search_path = public
as $$
  select case
    when coalesce(p, '') ~ '유치원' then 'k'
    when coalesce(p, '') ~ '어린이집' then 'd'
    else ''
  end;
$$;

revoke all on function public.nk_ec_inst_kind(text) from public, anon, authenticated;

create or replace function public.nk_ec_push(p_key text, p_id bigint, p_school text, p_region text, p_items jsonb, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  rec record;
  v jsonb;
  rid_ text;
  is_new boolean := false;
  it jsonb;
  prods jsonb;
  i int;
  n bigint;
  found_ boolean;
  ex jsonb;
  v_norm text := public.nk_ec_norm(p_school);
  v_inst text := public.nk_ec_inst_kind(p_school);
  v_delta int;
  v_sq jsonb;
  v_has_items boolean := jsonb_array_length(coalesce(p_items, '[]'::jsonb)) > 0;
  v_matched boolean := false;
begin
  if not public.nk_sheet_key_ok(p_key) then raise exception 'sheet key mismatch'; end if;
  perform pg_advisory_xact_lock(hashtext('nk_ec_records_rid'));
  if exists (select 1 from public.nk_orders where id = p_id and ec_synced_at is not null) then
    return jsonb_build_object('skip', true);
  end if;

  if v_has_items then
    -- 같은 원(빈 이름 차단 + 기관유형 호환)의 아직 완료 안 된 카드
    if v_norm <> '' then
      select r.rid, r.value into rec
        from public.ec_records r
       where r.kind = 'school' and not r.deleted and r.value is not null
         and public.nk_ec_norm(r.value->>'name') = v_norm
         and (v_inst = '' or public.nk_ec_inst_kind(r.value->>'name') = '' or public.nk_ec_inst_kind(r.value->>'name') = v_inst)
         and not exists (select 1 from public.ec_records d where d.kind = 'done' and d.rid = r.rid and not d.deleted and d.value is not null)
       order by (public.nk_ec_inst_kind(r.value->>'name') = v_inst) desc, r.updated_at desc
       limit 1
       for update;
      v_matched := found;
    end if;

    if v_matched then
      rid_ := rec.rid;
      v := rec.value;
    else
      is_new := true;
      select coalesce(max(nullif(regexp_replace(rid, '\D', '', 'g'), '')::bigint), 0) + 1 into n
        from public.ec_records where kind = 'school';
      rid_ := n::text;
      v := jsonb_build_object(
        'id', n, 'order', n, 'name', p_school, 'address', '', 'phone', '',
        'regionGroup', coalesce(nullif(p_region, ''), '기타'), 'subRegion', '기타',
        'url', 'https://map.kakao.com/link/search/' || replace(coalesce(p_school, ''), ' ', '%20'),
        'lat', null, 'lng', null, 'product', '',
        'q1', 0, 'q2', 0, 'q3', 0, 'q4', 0, 't1', 0, 't2', 0, 't3', 0, 't4', 0,
        'extras', '[]'::jsonb, 'cardYellow', true
      );
    end if;

    if coalesce(v->'appOrders', '[]'::jsonb) ? p_id::text then
      return jsonb_build_object('rid', rid_, 'skip', true);
    end if;

    for it in select * from jsonb_array_elements(p_items) loop
      if it ? 'product' then
        if coalesce(v->>'product', '') = '' then
          v := v || jsonb_build_object('product', it->>'product');
        end if;
        if v->>'product' = it->>'product' then
          for i in 1..4 loop
            v_delta := coalesce((it->'q'->>i::text)::int, 0);
            v := jsonb_set(v, array['q' || i], to_jsonb(coalesce((v->>('q' || i))::int, 0) + v_delta));
            -- 이미 시트 기준(sheetQ)이 있는 엔터코딩 카드는 sheetQ도 함께 증가시켜 이중 합산 방지
            if (it->>'product') = '엔터코딩' and jsonb_typeof(v->'sheetQ') = 'object' and v_delta <> 0 then
              v_sq := v->'sheetQ';
              v_sq := jsonb_set(v_sq, array[i::text], to_jsonb(coalesce((v_sq->>i::text)::int, 0) + v_delta));
              v := jsonb_set(v, array['sheetQ'], v_sq);
            end if;
          end loop;
        else
          prods := case when jsonb_typeof(v->'moreProducts') = 'array' then v->'moreProducts' else '[]'::jsonb end;
          found_ := false;
          for i in 0..jsonb_array_length(prods) - 1 loop
            if prods->i->>'name' = it->>'product' then
              found_ := true;
              for n in 1..4 loop
                v_delta := coalesce((it->'q'->>n::text)::int, 0);
                prods := jsonb_set(prods, array[i::text, 'q' || n], to_jsonb(coalesce((prods->i->>('q' || n))::int, 0) + v_delta));
              end loop;
            end if;
          end loop;
          if not found_ then
            prods := prods || jsonb_build_array(jsonb_build_object(
              'name', it->>'product',
              'q1', coalesce((it->'q'->>'1')::int, 0), 'q2', coalesce((it->'q'->>'2')::int, 0),
              'q3', coalesce((it->'q'->>'3')::int, 0), 'q4', coalesce((it->'q'->>'4')::int, 0),
              't1', 0, 't2', 0, 't3', 0, 't4', 0
            ));
          end if;
          v := v || jsonb_build_object('moreProducts', prods);
          if (it->>'product') = '엔터코딩' and jsonb_typeof(v->'sheetQ') = 'object' then
            v_sq := v->'sheetQ';
            for i in 1..4 loop
              v_delta := coalesce((it->'q'->>i::text)::int, 0);
              if v_delta <> 0 then
                v_sq := jsonb_set(v_sq, array[i::text], to_jsonb(coalesce((v_sq->>i::text)::int, 0) + v_delta));
              end if;
            end loop;
            v := jsonb_set(v, array['sheetQ'], v_sq);
          end if;
        end if;
      elsif it ? 'extra' then
        ex := case when jsonb_typeof(v->'extras') = 'array' then v->'extras' else '[]'::jsonb end;
        found_ := false;
        for i in 0..jsonb_array_length(ex) - 1 loop
          if ex->i->>'name' = it->>'extra' then
            found_ := true;
            ex := jsonb_set(ex, array[i::text, 'qty'], to_jsonb(coalesce((ex->i->>'qty')::int, 0) + coalesce((it->>'qty')::int, 0)));
          end if;
        end loop;
        if not found_ then
          ex := ex || jsonb_build_array(jsonb_build_object('name', it->>'extra', 'qty', coalesce((it->>'qty')::int, 0)));
        end if;
        v := v || jsonb_build_object('extras', ex);
      end if;
    end loop;

    v := v || jsonb_build_object('appOrders', coalesce(v->'appOrders', '[]'::jsonb) || to_jsonb(p_id::text));

    insert into public.ec_records (kind, rid, value, deleted, updated_by)
    values ('school', rid_, v, false, 'nk-order-app')
    on conflict (kind, rid) do update
      set value = excluded.value, deleted = false, updated_by = excluded.updated_by;

    if is_new then
      insert into public.ec_records (kind, rid, value, deleted, updated_by)
      values (
        'meta', 'order',
        coalesce((select r.value from public.ec_records r where r.kind = 'meta' and r.rid = 'order' and not r.deleted and jsonb_typeof(r.value) = 'array'), '[]'::jsonb) || to_jsonb(rid_::bigint),
        false, 'nk-order-app'
      )
      on conflict (kind, rid) do update
        set value = excluded.value, deleted = false, updated_by = excluded.updated_by;
    end if;
  end if;

  update public.nk_orders
     set ec_synced_at = now(),
         ec_note = nullif(p_note, ''),
         updated_at = now(),
         log = case when v_has_items
                    then coalesce(log, '[]'::jsonb) || jsonb_build_array(jsonb_build_object('at', now(), 't', '납품앱 반영' || coalesce(' · ' || nullif(p_note, ''), '')))
                    else log end
   where id = p_id;

  return jsonb_build_object('rid', rid_, 'name', coalesce(v->>'name', p_school), 'new', is_new);
end;
$$;

create or replace function public.nk_ec_pickup_put(p_key text, p_rid text, p_value jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_type text := trim(coalesce(p_value->>'type', ''));
  v_title text := coalesce(p_value->>'title', '');
  v_raw_title text := coalesce(p_value->>'rawTitle', '');
  v_content text := coalesce(p_value->>'worksContent', '');
  v_summary text := coalesce(p_value->>'worksSummary', '');
  v_items text := coalesce(p_value->>'items', '');
  v_tags text := concat_ws(' ', v_title, v_raw_title, coalesce(p_value->>'tag', ''), coalesce(p_value->>'prefix', ''), coalesce(p_value->>'category', ''));
  v_sample_hay text := concat_ws(' ', v_title, v_items, v_content, v_summary, v_type);
  v_balju_hay text := concat_ws(' ', v_tags, v_items);
  v_wp_hay text := concat_ws(E'\n', v_title, v_raw_title, v_content, v_summary);
  v_combined text := concat_ws(E'\n', v_title, v_raw_title, v_content);
  v_bracket text;
  v_is_wp boolean;
  v_allowed_wp boolean;
  v_existing jsonb;
  v_existing_del boolean;
  v_merged jsonb;
  v_incoming_done boolean := coalesce((p_value->>'done')::boolean, false);
  v_incoming_wdone text := trim(coalesce(p_value->>'worksDoneAt', ''));
  v_k text;
begin
  if not public.nk_sheet_key_ok(p_key) then raise exception 'sheet key mismatch'; end if;
  if coalesce(p_rid, '') = '' or p_value->>'id' is distinct from p_rid then raise exception 'bad pickup id'; end if;

  -- [발주] / 샘플 항목 차단 (클라이언트 index.html 필터와 일치)
  if v_type = '발주' or v_balju_hay ~* '\[\s*발주\s*\]' then
    return;
  end if;
  if v_sample_hay ~* '(샘플|sample)' then
    return;
  end if;

  -- 빈 type 우회 차단: 머리말 대괄호/본문으로 추론 후 반드시 4종(추가·회수·반품·A/S)만 허용
  if v_type = '' then
    v_bracket := upper(regexp_replace(coalesce((regexp_match(v_title, '^\s*\[([^\]]*)\]'))[1], ''), '[\s/]+', '', 'g'));
    if v_bracket in ('회수', '수거') then v_type := '회수';
    elsif v_bracket in ('반품', '반송') then v_type := '반품';
    elsif v_bracket in ('AS', '에이에스', '수리', '교체') then v_type := 'A/S';
    elsif v_bracket in ('추가', '납품', '배송', '출고') then v_type := '추가';
    elsif v_bracket in ('발주', '교구', '증정', '선물', '방문') then return;
    elsif v_combined ~* '(회수|수거|가져오|픽업)' then v_type := '회수';
    elsif v_combined ~* '(반품|반송)' then v_type := '반품';
    elsif v_combined ~* '(A\s*/\s*S|에이에스|수리|고장|파손|불량|교체)' then v_type := 'A/S';
    elsif v_combined ~* '추가' then v_type := '추가';
    end if;
  end if;

  -- 추가·회수·반품·A/S 외 유형은 동기화하지 않음 (빈 유형 포함 차단)
  if v_type not in ('추가', '회수', '반품', 'A/S') then
    return;
  end if;

  -- 업무폰(문자/카톡)으로 들어온 일반 발주·주문은 추가·회수·반품·A/S인 경우에만 동기화 (rawTitle 포함)
  v_is_wp := v_wp_hay ~* '((문자|카톡)\s*[:：]\s*업무폰|\[업무폰|업무폰\s*[0-9]+)';
  if v_is_wp then
    v_allowed_wp :=
      (v_tags ~* '\[\s*(추가|회수|수거|반품|반송|A\s*/\s*S|AS|에이에스|수리|교체)\s*\]')
      or (v_type in ('회수', '반품', 'A/S'))
      or (concat_ws(E'\n', v_title, v_content) ~* '(회수|수거|가져오|픽업|반품|반송|A\s*\/\s*S|에이에스|수리|고장|파손|불량|교체)')
      or (v_title ~ '추가')
      or (regexp_replace(v_content, '추가분인지|추가인지|추가\s*여부', '', 'g') ~ '([0-9]+\s*(권|개|부|세트|박스|통|장|매|조|점|대|팩|종|명)?\s*(더|추가)|추가로?\s*(납품|주문|발주|배송|발송|요청|부탁|신청|건|전달|보내))');
    if not v_allowed_wp then
      return;
    end if;
  end if;

  v_merged := p_value || jsonb_build_object('type', v_type);

  -- 기존 활성 레코드가 있으면 기사가 현장에서 수정한 필드를 보존 병합 (15분 동기화 Lost Update 방지)
  select value, deleted into v_existing, v_existing_del
    from public.ec_records
   where kind = 'pickup' and rid = p_rid
   for update;

  if found and not coalesce(v_existing_del, false) and v_existing is not null and jsonb_typeof(v_existing) = 'object' then
    -- 텍스트/좌표 필드: 기존에 값이 있고 새 값이 비어 있으면 보존
    foreach v_k in array array['address', 'phone', 'assignee', 'memo', 'worksDoneAt'] loop
      if v_k = 'worksDoneAt' and v_incoming_wdone <> '' then
        continue;
      end if;
      if nullif(trim(coalesce(v_existing->>v_k, '')), '') is not null
         and (v_k in ('memo', 'assignee') or nullif(trim(coalesce(v_merged->>v_k, '')), '') is null) then
        v_merged := jsonb_set(v_merged, array[v_k], v_existing->v_k);
      end if;
    end loop;

    if (v_existing ? 'lat') and jsonb_typeof(v_existing->'lat') = 'number'
       and (not (v_merged ? 'lat') or jsonb_typeof(v_merged->'lat') <> 'number') then
      v_merged := jsonb_set(v_merged, array['lat'], v_existing->'lat');
    end if;
    if (v_existing ? 'lng') and jsonb_typeof(v_existing->'lng') = 'number'
       and (not (v_merged ? 'lng') or jsonb_typeof(v_merged->'lng') <> 'number') then
      v_merged := jsonb_set(v_merged, array['lng'], v_existing->'lng');
    end if;

    -- 기사 현장 워크플로우·수량·숨김 사유 보존
    foreach v_k in array array['fieldQuantities', 'manualWorkflow', 'fieldStatus', 'fieldRevisitDate', 'statusUpdatedAt', 'excludedReason'] loop
      if (v_existing ? v_k) and v_existing->v_k is not null and jsonb_typeof(v_existing->v_k) <> 'null' then
        v_merged := jsonb_set(v_merged, array[v_k], v_existing->v_k);
      end if;
    end loop;

    -- 완료 상태 보존 (단, incoming이 명시적으로 done=true 또는 worksDoneAt을 주면 최신 반영)
    if not v_incoming_done and v_incoming_wdone = '' then
      if coalesce((v_existing->>'done')::boolean, false) then
        v_merged := jsonb_set(v_merged, array['done'], v_existing->'done');
        if v_existing ? 'doneAt' and v_existing->'doneAt' is not null then
          v_merged := jsonb_set(v_merged, array['doneAt'], v_existing->'doneAt');
        end if;
      end if;
    end if;
  end if;

  insert into public.ec_records (kind, rid, value, deleted, updated_by)
  values ('pickup', p_rid, v_merged, false, 'nk-works')
  on conflict (kind, rid) do update
    set value = excluded.value, deleted = false, updated_by = excluded.updated_by;
end;
$$;

create or replace function public.nk_ec_mark_delivered(
  p_key text,
  p_order_ids bigint[] default '{}',
  p_school text default '',
  p_delivered_at timestamptz default now(),
  p_by text default '',
  p_note text default '',
  p_undone boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ids bigint[];
  v_at timestamptz := coalesce(p_delivered_at, now());
  v_by text := nullif(trim(coalesce(p_by, '')), '');
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_norm text := public.nk_ec_norm(p_school);
  v_inst text := public.nk_ec_inst_kind(p_school);
  v_tag text;
  v_count int := 0;
begin
  if not public.nk_sheet_key_ok(p_key) then raise exception 'sheet key mismatch'; end if;

  if coalesce(array_length(p_order_ids, 1), 0) > 0 then
    v_ids := p_order_ids;
  elsif v_norm <> '' then
    if p_undone then
      select coalesce(array_agg(sub.id), '{}') into v_ids
        from (
          select o.id
            from public.nk_orders o
            join public.nk_members m on m.id = o.member_id
           where o.kind = 'book'
             and o.ec_synced_at is not null
             and o.ec_delivered_at is not null
             and o.ec_delivered_at >= now() - interval '14 days'
             and (
               (public.nk_ec_norm(m.kg) = v_norm and (v_inst = '' or public.nk_ec_inst_kind(m.kg) = '' or public.nk_ec_inst_kind(m.kg) = v_inst))
               or (coalesce(m.sheet_name, '') <> '' and public.nk_ec_norm(m.sheet_name) = v_norm and (v_inst = '' or public.nk_ec_inst_kind(m.sheet_name) = '' or public.nk_ec_inst_kind(m.sheet_name) = v_inst))
             )
           order by o.ec_delivered_at desc
           limit 1
        ) sub;
    else
      select coalesce(array_agg(sub.id), '{}') into v_ids
        from (
          select o.id
            from public.nk_orders o
            join public.nk_members m on m.id = o.member_id
           where o.kind = 'book'
             and o.ec_synced_at is not null
             and o.ec_delivered_at is null
             and o.created_at >= now() - interval '45 days'
             and (
               (public.nk_ec_norm(m.kg) = v_norm and (v_inst = '' or public.nk_ec_inst_kind(m.kg) = '' or public.nk_ec_inst_kind(m.kg) = v_inst))
               or (coalesce(m.sheet_name, '') <> '' and public.nk_ec_norm(m.sheet_name) = v_norm and (v_inst = '' or public.nk_ec_inst_kind(m.sheet_name) = '' or public.nk_ec_inst_kind(m.sheet_name) = v_inst))
             )
           order by o.created_at desc
           limit 1
        ) sub;
    end if;
  else
    return jsonb_build_object('updated', 0, 'ids', '[]'::jsonb);
  end if;

  if coalesce(array_length(v_ids, 1), 0) = 0 then
    return jsonb_build_object('updated', 0, 'ids', '[]'::jsonb);
  end if;

  if p_undone then
    v_tag := '직납 완료 취소' || coalesce(' (' || v_by || ')', '');
    update public.nk_orders
       set ec_delivered_at = null,
           ec_delivered_by = null,
           state = case
             when state = 3 then (case when coalesce(done, '{}'::jsonb) <> '{}'::jsonb then 2 else 1 end)
             else state
           end,
           updated_at = now(),
           log = coalesce(log, '[]'::jsonb) || jsonb_build_array(jsonb_build_object('at', now(), 't', v_tag))
     where id = any(v_ids)
       and kind = 'book'
       and ec_delivered_at is not null;
    get diagnostics v_count = row_count;
  else
    v_tag := '직납 완료' || coalesce(' (' || v_by || ')', '') || coalesce(' · ' || v_note, '');
    update public.nk_orders
       set ec_delivered_at = v_at,
           ec_delivered_by = coalesce(v_by, ec_delivered_by),
           state = greatest(state, 3),
           updated_at = now(),
           log = coalesce(log, '[]'::jsonb) || jsonb_build_array(jsonb_build_object('at', v_at, 't', v_tag))
     where id = any(v_ids)
       and kind = 'book'
       and ec_delivered_at is null;
    get diagnostics v_count = row_count;
  end if;

  return jsonb_build_object('updated', v_count, 'ids', to_jsonb(v_ids), 'undone', p_undone);
end;
$$;

create or replace function public.nk_ec_sheet_apply(p_key text, p_month text, p_rows jsonb, p_apply boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  row_ jsonb;
  rec record;
  v jsonb;
  sq jsonb;
  nq jsonb;
  rid_ text;
  n bigint;
  next_rid bigint;
  i int;
  d int;
  cur int;
  changes jsonb := '[]'::jsonb;
  seen text[] := '{}';
  kind_ text;
  detail jsonb;
  v_norm text;
  v_inst text;
  v_prods jsonb;
  v_mp_idx int;
  v_fops jsonb;
begin
  if not public.nk_sheet_key_ok(p_key) then raise exception 'sheet key mismatch'; end if;
  if p_month !~ '^\d\d\.\d\d$' then raise exception 'bad month'; end if;

  perform pg_advisory_xact_lock(hashtext('nk_ec_records_rid'));
  select coalesce(max(nullif(regexp_replace(rid, '\D', '', 'g'), '')::bigint), 0) into next_rid
    from public.ec_records where kind = 'school';

  for row_ in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    v_norm := public.nk_ec_norm(row_->>'name');
    if v_norm = '' then continue; end if;
    v_inst := public.nk_ec_inst_kind(row_->>'name');

    nq := jsonb_build_object(
      '1', coalesce((row_->'q'->>'1')::int, 0),
      '2', coalesce((row_->'q'->>'2')::int, 0),
      '3', coalesce((row_->'q'->>'3')::int, 0),
      '4', coalesce((row_->'q'->>'4')::int, 0)
    );

    select r.rid, r.value into rec
      from public.ec_records r
     where r.kind = 'school' and not r.deleted and r.value is not null
       and public.nk_ec_norm(r.value->>'name') = v_norm
       and (v_inst = '' or public.nk_ec_inst_kind(r.value->>'name') = '' or public.nk_ec_inst_kind(r.value->>'name') = v_inst)
       and (
         coalesce(r.value->>'product', '') in ('엔터코딩', '')
         or exists (
           select 1 from jsonb_array_elements(
             case when jsonb_typeof(r.value->'moreProducts') = 'array' then r.value->'moreProducts' else '[]'::jsonb end
           ) mp where mp->>'name' = '엔터코딩'
         )
       )
     order by (r.value->>'product' = '엔터코딩') desc, (public.nk_ec_inst_kind(r.value->>'name') = v_inst) desc, r.updated_at desc
     limit 1
     for update;

    if not found then
      next_rid := next_rid + 1;
      n := next_rid;
      rid_ := n::text;
      kind_ := 'new';
      v := coalesce(row_->'geo', '{}'::jsonb) || jsonb_build_object(
        'id', n, 'order', n, 'name', row_->>'name', 'product', '엔터코딩',
        'q1', nq->'1', 'q2', nq->'2', 'q3', nq->'3', 'q4', nq->'4',
        't1', 0, 't2', 0, 't3', 0, 't4', 0,
        'extras', '[]'::jsonb, 'cardYellow', true, 'sheetMonth', p_month, 'sheetQ', nq
      );
      if not (v ? 'regionGroup') then
        v := v || '{"regionGroup":"기타","subRegion":"기타"}'::jsonb;
      end if;
      detail := nq;
    else
      rid_ := rec.rid;
      v := rec.value;
      seen := seen || rid_;
      v_mp_idx := -1;
      if coalesce(v->>'product', '') <> '엔터코딩' then
        if coalesce(v->>'product', '') = '' then
          v := v || jsonb_build_object('product', '엔터코딩');
        else
          v_prods := case when jsonb_typeof(v->'moreProducts') = 'array' then v->'moreProducts' else '[]'::jsonb end;
          for i in 0..jsonb_array_length(v_prods) - 1 loop
            if v_prods->i->>'name' = '엔터코딩' then v_mp_idx := i; end if;
          end loop;
        end if;
      end if;

      if v->>'sheetMonth' = p_month then
        kind_ := 'delta';
        sq := coalesce(v->'sheetQ', '{}'::jsonb);
        detail := '{}'::jsonb;
        for i in 1..4 loop
          d := (nq->>i::text)::int - coalesce((sq->>i::text)::int, 0);
          if d <> 0 then
            if v_mp_idx >= 0 then
              cur := coalesce((v_prods->v_mp_idx->>('q' || i))::int, 0);
              v_prods := jsonb_set(v_prods, array[v_mp_idx::text, 'q' || i], to_jsonb(greatest(cur + d, 0)));
            else
              cur := coalesce((v->>('q' || i))::int, 0);
              v := jsonb_set(v, array['q' || i], to_jsonb(greatest(cur + d, 0)));
            end if;
            detail := detail || jsonb_build_object(i::text, d);
          end if;
        end loop;
        if detail = '{}'::jsonb then continue; end if;
        if v_mp_idx >= 0 then
          v := v || jsonb_build_object('moreProducts', v_prods);
        end if;
        v := v || jsonb_build_object('sheetQ', nq);
      else
        kind_ := 'month';
        detail := nq;
        if v_mp_idx >= 0 then
          v_prods := jsonb_set(v_prods, array[v_mp_idx::text, 'q1'], nq->'1');
          v_prods := jsonb_set(v_prods, array[v_mp_idx::text, 'q2'], nq->'2');
          v_prods := jsonb_set(v_prods, array[v_mp_idx::text, 'q3'], nq->'3');
          v_prods := jsonb_set(v_prods, array[v_mp_idx::text, 'q4'], nq->'4');
          v := v || jsonb_build_object('moreProducts', v_prods, 'sheetMonth', p_month, 'sheetQ', nq, 'appOrders', '[]'::jsonb);
        else
          v := v || jsonb_build_object('q1', nq->'1', 'q2', nq->'2', 'q3', nq->'3', 'q4', nq->'4', 'sheetMonth', p_month, 'sheetQ', nq, 'appOrders', '[]'::jsonb);
        end if;
        if jsonb_typeof(v->'fieldOps') = 'object' then
          v_fops := (v->'fieldOps') || jsonb_build_object('deliveryStatus', '대기', 'completedAt', null, 'delivered', '{}'::jsonb);
          v := jsonb_set(v, array['fieldOps'], v_fops);
        end if;
      end if;
    end if;

    changes := changes || jsonb_build_array(jsonb_build_object('rid', rid_, 'name', v->>'name', 'kind', kind_, 'q', detail));
    if p_apply then
      insert into public.ec_records (kind, rid, value, deleted, updated_by)
      values ('school', rid_, v, false, 'nk-sheet')
      on conflict (kind, rid) do update
        set value = excluded.value, deleted = false, updated_by = excluded.updated_by;

      if kind_ = 'new' then
        insert into public.ec_records (kind, rid, value, deleted, updated_by)
        values (
          'meta', 'order',
          coalesce((select r.value from public.ec_records r where r.kind = 'meta' and r.rid = 'order' and not r.deleted and jsonb_typeof(r.value) = 'array'), '[]'::jsonb) || to_jsonb(rid_::bigint),
          false, 'nk-sheet'
        )
        on conflict (kind, rid) do update
          set value = excluded.value, deleted = false, updated_by = excluded.updated_by;
      elsif kind_ = 'month' then
        update public.ec_records
           set value = null, deleted = true, updated_by = 'nk-sheet'
         where kind in ('done', 'check') and rid = rid_ and not deleted;
      end if;
    end if;
  end loop;

  -- 지난달 시트에서 온 카드인데 이번 달 시트에 없는 원 → 수량 0 + 완료·appOrders·fieldOps 초기화
  for rec in
    select r.rid, r.value
      from public.ec_records r
     where r.kind = 'school' and not r.deleted and r.value is not null
       and r.value ? 'sheetMonth' and r.value->>'sheetMonth' <> p_month
       and not (r.rid = any(seen))
       and (
         r.value->>'product' = '엔터코딩'
         or exists (
           select 1 from jsonb_array_elements(
             case when jsonb_typeof(r.value->'moreProducts') = 'array' then r.value->'moreProducts' else '[]'::jsonb end
           ) mp where mp->>'name' = '엔터코딩'
         )
       )
     for update
  loop
    v := rec.value;
    if v->>'product' = '엔터코딩' then
      v := v || jsonb_build_object('q1', 0, 'q2', 0, 'q3', 0, 'q4', 0, 'sheetMonth', p_month, 'sheetQ', '{"1":0,"2":0,"3":0,"4":0}'::jsonb, 'appOrders', '[]'::jsonb);
    else
      v_prods := case when jsonb_typeof(v->'moreProducts') = 'array' then v->'moreProducts' else '[]'::jsonb end;
      for i in 0..jsonb_array_length(v_prods) - 1 loop
        if v_prods->i->>'name' = '엔터코딩' then
          v_prods := jsonb_set(v_prods, array[i::text, 'q1'], '0'::jsonb);
          v_prods := jsonb_set(v_prods, array[i::text, 'q2'], '0'::jsonb);
          v_prods := jsonb_set(v_prods, array[i::text, 'q3'], '0'::jsonb);
          v_prods := jsonb_set(v_prods, array[i::text, 'q4'], '0'::jsonb);
        end if;
      end loop;
      v := v || jsonb_build_object('moreProducts', v_prods, 'sheetMonth', p_month, 'sheetQ', '{"1":0,"2":0,"3":0,"4":0}'::jsonb, 'appOrders', '[]'::jsonb);
    end if;
    if jsonb_typeof(v->'fieldOps') = 'object' then
      v_fops := (v->'fieldOps') || jsonb_build_object('deliveryStatus', '대기', 'completedAt', null, 'delivered', '{}'::jsonb);
      v := jsonb_set(v, array['fieldOps'], v_fops);
    end if;

    changes := changes || jsonb_build_array(jsonb_build_object('rid', rec.rid, 'name', v->>'name', 'kind', 'zero'));
    if p_apply then
      update public.ec_records set value = v, updated_by = 'nk-sheet' where kind = 'school' and rid = rec.rid;
      update public.ec_records set value = null, deleted = true, updated_by = 'nk-sheet' where kind in ('done', 'check') and rid = rec.rid and not deleted;
    end if;
  end loop;

  return changes;
end;
$$;

-- =============================================================================
-- 6. 관리자 주문 상태 업데이트 원자적 로그 추가 RPC (동시 백그라운드 로그 유실 방지)
-- =============================================================================
create or replace function public.nk_admin_update_order(p_id bigint, p_patch jsonb, p_log_text text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_log jsonb;
  v_text text := left(trim(coalesce(p_log_text, '')), 500);
begin
  if not public.nk_is_admin() then
    raise exception '관리자 권한이 필요해요.';
  end if;

  update public.nk_orders
     set state = case when p_patch ? 'state' then (p_patch->>'state')::int else state end,
         done = case when p_patch ? 'done' then p_patch->'done' else done end,
         quote_sent = case when p_patch ? 'quote_sent' then (p_patch->>'quote_sent')::boolean else quote_sent end,
         stmt_sent = case when p_patch ? 'stmt_sent' then (p_patch->>'stmt_sent')::boolean else stmt_sent end,
         updated_at = now(),
         log = case when v_text <> ''
                    then coalesce(log, '[]'::jsonb) || jsonb_build_array(jsonb_build_object('at', now(), 't', v_text))
                    else log end
   where id = p_id
   returning log into v_log;

  if not found then
    raise exception '주문을 찾을 수 없어요.';
  end if;

  return coalesce(v_log, '[]'::jsonb);
end;
$$;

revoke all on function public.nk_admin_update_order(bigint, jsonb, text) from public, anon;
grant execute on function public.nk_admin_update_order(bigint, jsonb, text) to authenticated;

-- 기존 실행 권한 재확인 (외부 PC/봇 스크립트 호환 유지)
revoke all on function
  public.nk_ec_pending(text),
  public.nk_ec_push(text, bigint, text, text, jsonb, text),
  public.nk_ec_pickups(text),
  public.nk_ec_pickup_put(text, text, jsonb),
  public.nk_ec_mark_delivered(text, bigint[], text, timestamptz, text, text, boolean),
  public.nk_ec_sheet_apply(text, text, jsonb, boolean)
from public;

grant execute on function
  public.nk_ec_pending(text),
  public.nk_ec_push(text, bigint, text, text, jsonb, text),
  public.nk_ec_pickups(text),
  public.nk_ec_pickup_put(text, text, jsonb),
  public.nk_ec_mark_delivered(text, bigint[], text, timestamptz, text, text, boolean),
  public.nk_ec_sheet_apply(text, text, jsonb, boolean)
to anon, authenticated;

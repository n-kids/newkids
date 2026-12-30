-- 뉴키즈 주문앱 → 엔터코딩 납품앱(ec_records) 연동 (schema-sheet.sql 다음에 실행. 여러 번 실행해도 안전)
-- 메인 컴퓨터 sync-delivery.ps1 이 15분마다 아래 두 함수만 부릅니다. 본인 확인은 납품시트 반영과 같은 열쇠(nk_settings.sheet_key_hash).
--   nk_ec_pending : 관리자가 "확인"한 교재 주문 중 아직 납품앱에 안 넘긴 것
--   nk_ec_push    : 한 주문의 직납 품목을 납품앱 원 카드에 더하고(없으면 새 카드), 주문에 "납품앱 반영" 기록
-- 어떤 품목이 직납인지(엔터코딩, 원별 레디셋·책톡톡 등)는 스크립트 쪽 표에서 정함. 이 함수는 받은 품목을 그대로 넣기만 함.
-- 참고: 최신 통합 보안·정합성 정의는 supabase/migrations/20261231000000_delivery_order_security_integrity.sql 과 동일하게 유지합니다.

alter table public.nk_orders add column if not exists ec_synced_at timestamptz;   -- 납품앱에 넘긴 때 (직납 품목이 없어도 '확인함'으로 찍음)
alter table public.nk_orders add column if not exists ec_note text;               -- 넘기면서 남긴 메모

-- 원 이름 비교용: 괄호·기호(·, -, 공백)·접두사(시립/군립/도립 등)·유치원/어린이집 뒷말·초등학교병설 정규화
create or replace function public.nk_ec_norm(p text) returns text
language sql immutable set search_path = public as $$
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

-- 기관유형 구분 헬퍼 ('k': 유치원, 'd': 어린이집, '': 불명) — 동명 유치원/어린이집 충돌 방지
create or replace function public.nk_ec_inst_kind(p text) returns text
language sql immutable set search_path = public as $$
  select case
    when coalesce(p, '') ~ '유치원' then 'k'
    when coalesce(p, '') ~ '어린이집' then 'd'
    else ''
  end;
$$;

revoke all on function public.nk_ec_inst_kind(text) from public, anon, authenticated;

create or replace function public.nk_ec_pending(p_key text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.nk_sheet_key_ok(p_key) then raise exception 'sheet key mismatch'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', o.id, 'month', o.month, 'lines', o.lines, 'created_at', o.created_at,
                                        'kg', m.kg, 'sheet_name', m.sheet_name, 'region', m.region) order by o.created_at)
      from public.nk_orders o join public.nk_members m on m.id = o.member_id
     where o.kind = 'book' and o.state >= 1 and o.ec_synced_at is null), '[]');
end $$;

-- p_items: [{"product":"엔터코딩","q":{"1":10,"2":9}} , {"extra":"레디셋잉글리시 B","qty":18}]  (빈 배열이면 기록만)
-- 결과: {"rid":"12","name":"…","new":true/false}
create or replace function public.nk_ec_push(p_key text, p_id bigint, p_school text, p_region text, p_items jsonb, p_note text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  rec record; v jsonb; rid_ text; is_new boolean := false; it jsonb; prods jsonb; i int; n bigint; found_ boolean; ex jsonb;
  v_norm text := public.nk_ec_norm(p_school);
  v_inst text := public.nk_ec_inst_kind(p_school);
  v_delta int; v_sq jsonb;
  v_has_items boolean := jsonb_array_length(coalesce(p_items, '[]'::jsonb)) > 0;
  v_matched boolean := false;
begin
  if not public.nk_sheet_key_ok(p_key) then raise exception 'sheet key mismatch'; end if;
  perform pg_advisory_xact_lock(hashtext('nk_ec_records_rid'));
  if exists (select 1 from public.nk_orders where id = p_id and ec_synced_at is not null) then return jsonb_build_object('skip', true); end if;

  if v_has_items then
    -- 같은 원(빈 이름 차단 + 기관유형 호환)의 아직 완료 안 된 카드
    if v_norm <> '' then
      select r.rid, r.value into rec from public.ec_records r
       where r.kind = 'school' and not r.deleted and r.value is not null
         and public.nk_ec_norm(r.value->>'name') = v_norm
         and (v_inst = '' or public.nk_ec_inst_kind(r.value->>'name') = '' or public.nk_ec_inst_kind(r.value->>'name') = v_inst)
         and not exists (select 1 from public.ec_records d where d.kind = 'done' and d.rid = r.rid and not d.deleted and d.value is not null)
       order by (public.nk_ec_inst_kind(r.value->>'name') = v_inst) desc, r.updated_at desc limit 1
       for update;
      v_matched := found;
    end if;

    if v_matched then
      rid_ := rec.rid; v := rec.value;
    else
      is_new := true;
      select coalesce(max(nullif(regexp_replace(rid, '\D', '', 'g'), '')::bigint), 0) + 1 into n from public.ec_records where kind = 'school';
      rid_ := n::text;
      v := jsonb_build_object('id', n, 'order', n, 'name', p_school, 'address', '', 'phone', '',
             'regionGroup', coalesce(nullif(p_region, ''), '기타'), 'subRegion', '기타',
             'url', 'https://map.kakao.com/link/search/' || replace(coalesce(p_school, ''), ' ', '%20'),
             'lat', null, 'lng', null, 'product', '', 'q1', 0, 'q2', 0, 'q3', 0, 'q4', 0, 't1', 0, 't2', 0, 't3', 0, 't4', 0,
             'extras', '[]'::jsonb, 'cardYellow', true);
    end if;
    if coalesce(v->'appOrders', '[]'::jsonb) ? p_id::text then return jsonb_build_object('rid', rid_, 'skip', true); end if;

    for it in select * from jsonb_array_elements(p_items) loop
      if it ? 'product' then
        if coalesce(v->>'product', '') = '' then v := v || jsonb_build_object('product', it->>'product'); end if;
        if v->>'product' = it->>'product' then
          for i in 1..4 loop
            v_delta := coalesce((it->'q'->>i::text)::int, 0);
            v := jsonb_set(v, array['q' || i], to_jsonb(coalesce((v->>('q' || i))::int, 0) + v_delta));
            if (it->>'product') = '엔터코딩' and jsonb_typeof(v->'sheetQ') = 'object' and v_delta <> 0 then
              v_sq := v->'sheetQ';
              v_sq := jsonb_set(v_sq, array[i::text], to_jsonb(coalesce((v_sq->>i::text)::int, 0) + v_delta));
              v := jsonb_set(v, array['sheetQ'], v_sq);
            end if;
          end loop;
        else
          prods := case when jsonb_typeof(v->'moreProducts') = 'array' then v->'moreProducts' else '[]'::jsonb end; found_ := false;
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
            prods := prods || jsonb_build_array(jsonb_build_object('name', it->>'product',
                       'q1', coalesce((it->'q'->>'1')::int, 0), 'q2', coalesce((it->'q'->>'2')::int, 0), 'q3', coalesce((it->'q'->>'3')::int, 0), 'q4', coalesce((it->'q'->>'4')::int, 0),
                       't1', 0, 't2', 0, 't3', 0, 't4', 0));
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
        ex := case when jsonb_typeof(v->'extras') = 'array' then v->'extras' else '[]'::jsonb end; found_ := false;
        for i in 0..jsonb_array_length(ex) - 1 loop
          if ex->i->>'name' = it->>'extra' then found_ := true; ex := jsonb_set(ex, array[i::text, 'qty'], to_jsonb(coalesce((ex->i->>'qty')::int, 0) + coalesce((it->>'qty')::int, 0))); end if;
        end loop;
        if not found_ then ex := ex || jsonb_build_array(jsonb_build_object('name', it->>'extra', 'qty', coalesce((it->>'qty')::int, 0))); end if;
        v := v || jsonb_build_object('extras', ex);
      end if;
    end loop;
    v := v || jsonb_build_object('appOrders', coalesce(v->'appOrders', '[]'::jsonb) || to_jsonb(p_id::text));

    insert into public.ec_records (kind, rid, value, deleted, updated_by) values ('school', rid_, v, false, 'nk-order-app')
      on conflict (kind, rid) do update set value = excluded.value, deleted = false, updated_by = excluded.updated_by;
    if is_new then
      insert into public.ec_records (kind, rid, value, deleted, updated_by)
        values ('meta', 'order', coalesce((select r.value from public.ec_records r where r.kind = 'meta' and r.rid = 'order' and not r.deleted and jsonb_typeof(r.value) = 'array'), '[]'::jsonb) || to_jsonb(rid_::bigint), false, 'nk-order-app')
        on conflict (kind, rid) do update set value = excluded.value, deleted = false, updated_by = excluded.updated_by;
    end if;
  end if;

  update public.nk_orders
     set ec_synced_at = now(), ec_note = nullif(p_note, ''), updated_at = now(),
         log = case when v_has_items
                    then coalesce(log, '[]'::jsonb) || jsonb_build_array(jsonb_build_object('at', now(), 't', '납품앱 반영' || coalesce(' · ' || nullif(p_note, ''), ''))) else log end
   where id = p_id;
  return jsonb_build_object('rid', rid_, 'name', coalesce(v->>'name', p_school), 'new', is_new);
end $$;

revoke all on function public.nk_ec_pending(text), public.nk_ec_push(text,bigint,text,text,jsonb,text) from public;
grant execute on function public.nk_ec_pending(text), public.nk_ec_push(text,bigint,text,text,jsonb,text) to anon, authenticated;

-- ===== 웍스 [반품] 할 일 ↔ 납품앱 회수·반품 (2026-11-06, 2026-12-31 필터·병합 강화) =====
create or replace function public.nk_ec_pickups(p_key text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.nk_sheet_key_ok(p_key) then raise exception 'sheet key mismatch'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('rid', rid, 'value', value) order by rid)
                     from public.ec_records where kind in ('pickup', 'school') and not deleted and value is not null), '[]');
end $$;

create or replace function public.nk_ec_pickup_put(p_key text, p_rid text, p_value jsonb)
returns void language plpgsql security definer set search_path = public as $$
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

  -- [발주] / 샘플 항목 차단 (클라이언트 필터와 일치)
  if v_type = '발주' or v_balju_hay ~* '\[\s*발주\s*\]' then return; end if;
  if v_sample_hay ~* '(샘플|sample)' then return; end if;

  -- 빈 type 우회 차단: 머리말 대괄호/본문으로 추론 후 반드시 4종만 허용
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

  -- 기존 활성 레코드가 있으면 기사 현장 수정 필드를 보존 병합 (15분 동기화 Lost Update 방지)
  select value, deleted into v_existing, v_existing_del from public.ec_records where kind = 'pickup' and rid = p_rid for update;
  if found and not coalesce(v_existing_del, false) and v_existing is not null and jsonb_typeof(v_existing) = 'object' then
    foreach v_k in array array['address', 'phone', 'assignee', 'memo', 'worksDoneAt'] loop
      if v_k = 'worksDoneAt' and v_incoming_wdone <> '' then continue; end if;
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
    foreach v_k in array array['fieldQuantities', 'manualWorkflow', 'fieldStatus', 'fieldRevisitDate', 'statusUpdatedAt', 'excludedReason'] loop
      if (v_existing ? v_k) and v_existing->v_k is not null and jsonb_typeof(v_existing->v_k) <> 'null' then
        v_merged := jsonb_set(v_merged, array[v_k], v_existing->v_k);
      end if;
    end loop;
    if not v_incoming_done and v_incoming_wdone = '' then
      if coalesce((v_existing->>'done')::boolean, false) then
        v_merged := jsonb_set(v_merged, array['done'], v_existing->'done');
        if v_existing ? 'doneAt' and v_existing->'doneAt' is not null then
          v_merged := jsonb_set(v_merged, array['doneAt'], v_existing->'doneAt');
        end if;
      end if;
    end if;
  end if;

  insert into public.ec_records (kind, rid, value, deleted, updated_by) values ('pickup', p_rid, v_merged, false, 'nk-works')
    on conflict (kind, rid) do update set value = excluded.value, deleted = false, updated_by = excluded.updated_by;
end $$;

revoke all on function public.nk_ec_pickups(text), public.nk_ec_pickup_put(text,text,jsonb) from public;
grant execute on function public.nk_ec_pickups(text), public.nk_ec_pickup_put(text,text,jsonb) to anon, authenticated;

-- ===== 납품앱 완료 → 주문앱(nk_orders) 역방향 완료 반영 (2026-11-27, 2026-12-31 정합성 강화) =====
alter table public.nk_orders add column if not exists ec_delivered_at timestamptz;
alter table public.nk_orders add column if not exists ec_delivered_by text;

create or replace function public.nk_ec_mark_delivered(
  p_key text,
  p_order_ids bigint[] default '{}',
  p_school text default '',
  p_delivered_at timestamptz default now(),
  p_by text default '',
  p_note text default '',
  p_undone boolean default false
)
returns jsonb language plpgsql security definer set search_path = public as $$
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
          select o.id from public.nk_orders o join public.nk_members m on m.id = o.member_id
           where o.kind = 'book' and o.ec_synced_at is not null and o.ec_delivered_at is not null
             and o.ec_delivered_at >= now() - interval '14 days'
             and (
               (public.nk_ec_norm(m.kg) = v_norm and (v_inst = '' or public.nk_ec_inst_kind(m.kg) = '' or public.nk_ec_inst_kind(m.kg) = v_inst))
               or (coalesce(m.sheet_name, '') <> '' and public.nk_ec_norm(m.sheet_name) = v_norm and (v_inst = '' or public.nk_ec_inst_kind(m.sheet_name) = '' or public.nk_ec_inst_kind(m.sheet_name) = v_inst))
             )
           order by o.ec_delivered_at desc limit 1
        ) sub;
    else
      select coalesce(array_agg(sub.id), '{}') into v_ids
        from (
          select o.id from public.nk_orders o join public.nk_members m on m.id = o.member_id
           where o.kind = 'book' and o.ec_synced_at is not null and o.ec_delivered_at is null
             and o.created_at >= now() - interval '45 days'
             and (
               (public.nk_ec_norm(m.kg) = v_norm and (v_inst = '' or public.nk_ec_inst_kind(m.kg) = '' or public.nk_ec_inst_kind(m.kg) = v_inst))
               or (coalesce(m.sheet_name, '') <> '' and public.nk_ec_norm(m.sheet_name) = v_norm and (v_inst = '' or public.nk_ec_inst_kind(m.sheet_name) = '' or public.nk_ec_inst_kind(m.sheet_name) = v_inst))
             )
           order by o.created_at desc limit 1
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
           state = case when state = 3 then (case when coalesce(done, '{}'::jsonb) <> '{}'::jsonb then 2 else 1 end) else state end,
           updated_at = now(),
           log = coalesce(log, '[]'::jsonb) || jsonb_build_array(jsonb_build_object('at', now(), 't', v_tag))
     where id = any(v_ids) and kind = 'book' and ec_delivered_at is not null;
    get diagnostics v_count = row_count;
  else
    v_tag := '직납 완료' || coalesce(' (' || v_by || ')', '') || coalesce(' · ' || v_note, '');
    update public.nk_orders
       set ec_delivered_at = v_at,
           ec_delivered_by = coalesce(v_by, ec_delivered_by),
           state = greatest(state, 3),
           updated_at = now(),
           log = coalesce(log, '[]'::jsonb) || jsonb_build_array(jsonb_build_object('at', v_at, 't', v_tag))
     where id = any(v_ids) and kind = 'book' and ec_delivered_at is null;
    get diagnostics v_count = row_count;
  end if;

  return jsonb_build_object('updated', v_count, 'ids', to_jsonb(v_ids), 'undone', p_undone);
end $$;

revoke all on function public.nk_ec_mark_delivered(text,bigint[],text,timestamptz,text,text,boolean) from public;
grant execute on function public.nk_ec_mark_delivered(text,bigint[],text,timestamptz,text,text,boolean) to anon, authenticated;

-- ===== 납품시트 엔터코딩 칸 → 납품앱 원 카드 (2026-11-27, 2026-12-31 락·월전환 초기화·moreProducts 반영) =====
create or replace function public.nk_ec_sheet_apply(p_key text, p_month text, p_rows jsonb, p_apply boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  row_ jsonb; rec record; v jsonb; sq jsonb; nq jsonb; rid_ text; n bigint; next_rid bigint; i int; d int; cur int;
  changes jsonb := '[]'::jsonb; seen text[] := '{}'; kind_ text; detail jsonb;
  v_norm text; v_inst text; v_prods jsonb; v_mp_idx int; v_fops jsonb;
begin
  if not public.nk_sheet_key_ok(p_key) then raise exception 'sheet key mismatch'; end if;
  if p_month !~ '^\d\d\.\d\d$' then raise exception 'bad month'; end if;

  perform pg_advisory_xact_lock(hashtext('nk_ec_records_rid'));
  select coalesce(max(nullif(regexp_replace(rid, '\D', '', 'g'), '')::bigint), 0) into next_rid from public.ec_records where kind = 'school';

  for row_ in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    v_norm := public.nk_ec_norm(row_->>'name');
    if v_norm = '' then continue; end if;
    v_inst := public.nk_ec_inst_kind(row_->>'name');
    nq := jsonb_build_object('1', coalesce((row_->'q'->>'1')::int,0), '2', coalesce((row_->'q'->>'2')::int,0),
                             '3', coalesce((row_->'q'->>'3')::int,0), '4', coalesce((row_->'q'->>'4')::int,0));
    select r.rid, r.value into rec from public.ec_records r
     where r.kind = 'school' and not r.deleted and r.value is not null
       and public.nk_ec_norm(r.value->>'name') = v_norm
       and (v_inst = '' or public.nk_ec_inst_kind(r.value->>'name') = '' or public.nk_ec_inst_kind(r.value->>'name') = v_inst)
       and (coalesce(r.value->>'product', '') in ('엔터코딩', '')
            or exists (select 1 from jsonb_array_elements(case when jsonb_typeof(r.value->'moreProducts') = 'array' then r.value->'moreProducts' else '[]'::jsonb end) mp where mp->>'name' = '엔터코딩'))
     order by (r.value->>'product' = '엔터코딩') desc, (public.nk_ec_inst_kind(r.value->>'name') = v_inst) desc, r.updated_at desc limit 1
     for update;
    if not found then
      next_rid := next_rid + 1; n := next_rid; rid_ := n::text; kind_ := 'new';
      v := coalesce(row_->'geo', '{}'::jsonb) || jsonb_build_object('id', n, 'order', n, 'name', row_->>'name', 'product', '엔터코딩',
             'q1', nq->'1', 'q2', nq->'2', 'q3', nq->'3', 'q4', nq->'4', 't1', 0, 't2', 0, 't3', 0, 't4', 0,
             'extras', '[]'::jsonb, 'cardYellow', true, 'sheetMonth', p_month, 'sheetQ', nq);
      if not (v ? 'regionGroup') then v := v || '{"regionGroup":"기타","subRegion":"기타"}'::jsonb; end if;
      detail := nq;
    else
      rid_ := rec.rid; v := rec.value; seen := seen || rid_; v_mp_idx := -1;
      if coalesce(v->>'product', '') <> '엔터코딩' then
        if coalesce(v->>'product', '') = '' then v := v || jsonb_build_object('product', '엔터코딩');
        else
          v_prods := case when jsonb_typeof(v->'moreProducts') = 'array' then v->'moreProducts' else '[]'::jsonb end;
          for i in 0..jsonb_array_length(v_prods) - 1 loop
            if v_prods->i->>'name' = '엔터코딩' then v_mp_idx := i; end if;
          end loop;
        end if;
      end if;
      if v->>'sheetMonth' = p_month then
        kind_ := 'delta'; sq := coalesce(v->'sheetQ', '{}'::jsonb); detail := '{}'::jsonb;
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
        if v_mp_idx >= 0 then v := v || jsonb_build_object('moreProducts', v_prods); end if;
        v := v || jsonb_build_object('sheetQ', nq);
      else
        kind_ := 'month'; detail := nq;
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
      insert into public.ec_records (kind, rid, value, deleted, updated_by) values ('school', rid_, v, false, 'nk-sheet')
        on conflict (kind, rid) do update set value = excluded.value, deleted = false, updated_by = excluded.updated_by;
      if kind_ = 'new' then
        insert into public.ec_records (kind, rid, value, deleted, updated_by)
          values ('meta', 'order', coalesce((select r.value from public.ec_records r where r.kind = 'meta' and r.rid = 'order' and not r.deleted and jsonb_typeof(r.value) = 'array'), '[]'::jsonb) || to_jsonb(rid_::bigint), false, 'nk-sheet')
          on conflict (kind, rid) do update set value = excluded.value, deleted = false, updated_by = excluded.updated_by;
      elsif kind_ = 'month' then
        update public.ec_records set value = null, deleted = true, updated_by = 'nk-sheet' where kind in ('done', 'check') and rid = rid_ and not deleted;
      end if;
    end if;
  end loop;

  for rec in select r.rid, r.value from public.ec_records r
              where r.kind = 'school' and not r.deleted and r.value is not null
                and r.value ? 'sheetMonth' and r.value->>'sheetMonth' <> p_month and not (r.rid = any(seen))
                and (r.value->>'product' = '엔터코딩'
                     or exists (select 1 from jsonb_array_elements(case when jsonb_typeof(r.value->'moreProducts') = 'array' then r.value->'moreProducts' else '[]'::jsonb end) mp where mp->>'name' = '엔터코딩'))
              for update loop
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
end $$;

revoke all on function public.nk_ec_sheet_apply(text,text,jsonb,boolean) from public;
grant execute on function public.nk_ec_sheet_apply(text,text,jsonb,boolean) to anon, authenticated;

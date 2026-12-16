-- 뉴키즈 영업 상담 기록 (2026-12-01)
-- 웍스 '사무실' 방에 올라온 원 방문·상담 내용을 원별로 쌓아 두고, 등록된 영업자만 visits.html 에서 본다.
--   nk_visits         : 방문·상담 한 건 = 한 줄 (뉴키즈봇이 사무실 방 메시지에서 뽑아 넣음, 8~11월분은 대화 기록에서 한 번에 넣음)
--   nk_sales_viewers  : visits.html 을 볼 수 있는 이메일 (외부 영업자). nk_admins 는 따로 넣지 않아도 볼 수 있음
--   nk_visit_viewer() : 지금 로그인한 사람이 볼 수 있는지
--   nk_visit_add      : 봇·PC 스크립트가 납품시트 키(p_key)로 기록을 넣는 함수. 같은 웍스 메시지(msg_no+kg_key)는 한 번만
-- 고치기·지우기는 관리자(nk_admins)만 표에서 직접.

create table if not exists public.nk_visits (
  id          bigserial primary key,
  visit_date  date not null,
  kg_key      text not null,                -- 원 묶음 열쇠 (띄어쓰기·시립·유치원/어린이집 뺀 이름)
  kg_name     text not null,                -- 보여 줄 원 이름
  author      text not null default '',     -- 웍스에 쓴 사람
  kind        text not null default '방문상담',  -- 방문상담/미팅/시범수업/샘플전달/결제·수금 방문/전화상담/일정(예정)/기타
  content     text not null default '',
  followup    text not null default '',
  source      text not null default 'bot',  -- bot / history
  msg_no      bigint,                       -- 웍스 메시지 번호 (중복 방지)
  created_at  timestamptz not null default now()
);
create unique index if not exists nk_visits_msg_kg on public.nk_visits (msg_no, kg_key) where msg_no is not null;
create index if not exists nk_visits_kg on public.nk_visits (kg_key, visit_date desc);

create table if not exists public.nk_sales_viewers (
  email     text primary key,
  name      text not null default '',
  added_at  timestamptz not null default now()
);

alter table public.nk_visits        enable row level security;
alter table public.nk_sales_viewers enable row level security;

create or replace function public.nk_visit_viewer() returns boolean
language sql stable security definer set search_path = public as $$
  select public.nk_is_admin()
      or exists (select 1 from public.nk_sales_viewers where email = lower(auth.jwt() ->> 'email'));
$$;

drop policy if exists nk_visits_read  on public.nk_visits;
drop policy if exists nk_visits_admin on public.nk_visits;
create policy nk_visits_read  on public.nk_visits for select to authenticated using (public.nk_visit_viewer());
create policy nk_visits_admin on public.nk_visits for all    to authenticated using (public.nk_is_admin()) with check (public.nk_is_admin());

drop policy if exists nk_sales_viewers_admin on public.nk_sales_viewers;
drop policy if exists nk_sales_viewers_self  on public.nk_sales_viewers;
create policy nk_sales_viewers_admin on public.nk_sales_viewers for all to authenticated using (public.nk_is_admin()) with check (public.nk_is_admin());
create policy nk_sales_viewers_self  on public.nk_sales_viewers for select to authenticated using (email = lower(auth.jwt() ->> 'email'));

-- p_rows: [{"date":"2026-12-01","kg_key":"리틀킹","kg_name":"리틀킹어린이집","author":"임지영","kind":"결제·수금 방문",
--           "content":"…","followup":"…","msg_no":21471}]
create or replace function public.nk_visit_add(p_key text, p_rows jsonb, p_source text default 'bot')
returns int language plpgsql security definer set search_path = public as $$
declare r jsonb; n int := 0;
begin
  if not public.nk_sheet_key_ok(p_key) then raise exception 'sheet key mismatch'; end if;
  for r in select * from jsonb_array_elements(coalesce(p_rows, '[]')) loop
    if coalesce(r->>'kg_key', '') = '' or coalesce(r->>'date', '') = '' then continue; end if;
    insert into public.nk_visits (visit_date, kg_key, kg_name, author, kind, content, followup, source, msg_no)
    values ((r->>'date')::date, r->>'kg_key', coalesce(nullif(r->>'kg_name', ''), r->>'kg_key'),
            coalesce(r->>'author', ''), coalesce(nullif(r->>'kind', ''), '방문상담'),
            coalesce(r->>'content', ''), coalesce(r->>'followup', ''), coalesce(p_source, 'bot'),
            nullif(r->>'msg_no', '')::bigint)
    on conflict (msg_no, kg_key) where msg_no is not null do update
      set visit_date = excluded.visit_date, kg_name = excluded.kg_name, kind = excluded.kind,
          content = excluded.content, followup = excluded.followup;
    n := n + 1;
  end loop;
  return n;
end $$;

-- 봇이 원 이름을 맞출 때 쓰는 기존 원 목록 (열쇠·대표 이름)
create or replace function public.nk_visit_kgs(p_key text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.nk_sheet_key_ok(p_key) then raise exception 'sheet key mismatch'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('k', kg_key, 'n', kg_name))
                     from (select distinct on (kg_key) kg_key, kg_name from public.nk_visits order by kg_key, visit_date desc) t), '[]');
end $$;

revoke all on function public.nk_visit_add(text, jsonb, text), public.nk_visit_kgs(text) from public;
grant execute on function public.nk_visit_add(text, jsonb, text), public.nk_visit_kgs(text) to anon, authenticated;
revoke all on function public.nk_visit_viewer() from public, anon;
grant execute on function public.nk_visit_viewer() to authenticated;
grant select on public.nk_visits, public.nk_sales_viewers to authenticated;
grant insert, update, delete on public.nk_visits, public.nk_sales_viewers to authenticated;
grant usage, select on sequence public.nk_visits_id_seq to authenticated;

-- ===== 원별 상담 상태·재방문 약속 (2026-12-01 추가) =====
--   nk_visit_status : 원(kg_key)마다 한 줄. status = open(진행 중) / won(긍정 마무리) / lost(부정 마무리)
--                     revisit_date·revisit_note = 재방문 약속. manual = 관리자가 페이지에서 직접 정한 값(봇이 덮어쓰지 않음, 단 새 재방문 약속은 넣음)
--   nk_visit_status_set : 봇·PC 가 납품시트 키로 넣는 함수 (p_rows: [{"kg_key","status","status_note","revisit_date","revisit_note"}])
create table if not exists public.nk_visit_status (
  kg_key        text primary key,
  status        text not null default 'open' check (status in ('open','won','lost')),
  status_note   text not null default '',
  revisit_date  date,
  revisit_note  text not null default '',
  manual        boolean not null default false,
  updated_at    timestamptz not null default now()
);
alter table public.nk_visit_status enable row level security;
drop policy if exists nk_visit_status_read  on public.nk_visit_status;
drop policy if exists nk_visit_status_admin on public.nk_visit_status;
create policy nk_visit_status_read  on public.nk_visit_status for select to authenticated using (public.nk_visit_viewer());
create policy nk_visit_status_admin on public.nk_visit_status for all    to authenticated using (public.nk_is_admin()) with check (public.nk_is_admin());
grant select, insert, update, delete on public.nk_visit_status to authenticated;

create or replace function public.nk_visit_status_set(p_key text, p_rows jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare r jsonb; n int := 0; st text; rd date;
begin
  if not public.nk_sheet_key_ok(p_key) then raise exception 'sheet key mismatch'; end if;
  for r in select * from jsonb_array_elements(coalesce(p_rows, '[]')) loop
    if coalesce(r->>'kg_key', '') = '' then continue; end if;
    st := case when r->>'status' in ('open','won','lost') then r->>'status' else null end;
    rd := case when coalesce(r->>'revisit_date', '') ~ '^\d{4}-\d{2}-\d{2}$' then (r->>'revisit_date')::date else null end;
    insert into public.nk_visit_status as s (kg_key, status, status_note, revisit_date, revisit_note)
    values (r->>'kg_key', coalesce(st, 'open'), coalesce(r->>'status_note', ''), rd, coalesce(r->>'revisit_note', ''))
    on conflict (kg_key) do update set
      status       = case when s.manual or st is null then s.status else st end,
      status_note  = case when s.manual or st is null then s.status_note else coalesce(excluded.status_note, s.status_note) end,
      revisit_date = coalesce(rd, case when st in ('won','lost') and not s.manual then null else s.revisit_date end),
      revisit_note = case when rd is not null or coalesce(r->>'revisit_note', '') <> '' then excluded.revisit_note
                          when st in ('won','lost') and not s.manual then '' else s.revisit_note end,
      updated_at   = now();
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.nk_visit_status_set(text, jsonb) from public;
grant execute on function public.nk_visit_status_set(text, jsonb) to anon, authenticated;

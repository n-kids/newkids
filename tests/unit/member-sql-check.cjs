'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('assert');

const sqlPath = path.resolve(__dirname, '../../supabase/migrations/20261224000000_member_homepage_sync.sql');
const sql = fs.readFileSync(sqlPath, 'utf8');

const checks = [
  ['total_posts member_id 컬럼', /ALTER\s+TABLE\s+public\.total_posts[\s\S]*?ADD\s+COLUMN\s+IF\s+NOT\s+EXISTS\s+member_id\s+uuid\s+REFERENCES\s+public\.nk_members\(id\)\s+ON\s+DELETE\s+SET\s+NULL/i],
  ['total_posts member_id 인덱스', /CREATE\s+INDEX\s+IF\s+NOT\s+EXISTS\s+total_posts_member_idx[\s\S]*?ON\s+public\.total_posts\s*\(\s*member_id/i],
  ['nk_proposal_requests member_id 컬럼', /ALTER\s+TABLE\s+public\.nk_proposal_requests[\s\S]*?ADD\s+COLUMN\s+IF\s+NOT\s+EXISTS\s+member_id\s+uuid\s+REFERENCES\s+public\.nk_members\(id\)\s+ON\s+DELETE\s+SET\s+NULL/i],
  ['nk_proposal_requests member_id 인덱스', /CREATE\s+INDEX\s+IF\s+NOT\s+EXISTS\s+nk_proposal_requests_member_idx[\s\S]*?ON\s+public\.nk_proposal_requests\s*\(\s*member_id/i],
  ['nk_approved_member_id 정의', /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.nk_approved_member_id\s*\(\s*p_token\s+uuid\s*\)/i],
  ['nk_approved_member_id 권한 회수', /REVOKE\s+ALL\s+ON\s+FUNCTION\s+public\.nk_approved_member_id\(uuid\)\s+FROM\s+PUBLIC\s*,\s*anon\s*,\s*authenticated/i],
  ['DROP nk_list_board_posts 구시그니처', /DROP\s+FUNCTION\s+IF\s+EXISTS\s+public\.nk_list_board_posts\(\s*text\s*,\s*bigint\[\]\s*,\s*text\s*,\s*integer\s*,\s*integer\s*\)/i],
  ['DROP nk_get_public_post 구시그니처', /DROP\s+FUNCTION\s+IF\s+EXISTS\s+public\.nk_get_public_post\(\s*bigint\s*,\s*text\s*\)/i],
  ['DROP nk_verify_download_password 구시그니처', /DROP\s+FUNCTION\s+IF\s+EXISTS\s+public\.nk_verify_download_password\(\s*bigint\s*,\s*text\s*\)/i],
  ['DROP nk_create_qna_post 구시그니처', /DROP\s+FUNCTION\s+IF\s+EXISTS\s+public\.nk_create_qna_post\(\s*text\s*,\s*text\s*,\s*text\s*,\s*text\s*,\s*boolean\s*,\s*text\s*,\s*text\s*\)/i],
  ['DROP nk_update_qna_post 구시그니처', /DROP\s+FUNCTION\s+IF\s+EXISTS\s+public\.nk_update_qna_post\(\s*bigint\s*,\s*text\s*,\s*text\s*,\s*text\s*,\s*text\s*,\s*text\s*,\s*boolean\s*,\s*text\s*,\s*text\s*\)/i],
  ['DROP nk_delete_qna_post 구시그니처', /DROP\s+FUNCTION\s+IF\s+EXISTS\s+public\.nk_delete_qna_post\(\s*bigint\s*,\s*text\s*\)/i],
  ['DROP nk_create_proposal_request 구시그니처', /DROP\s+FUNCTION\s+IF\s+EXISTS\s+public\.nk_create_proposal_request\(\s*text\s*,\s*text\s*,\s*text\s*,\s*text\s*,\s*text\s*,\s*text\s*,\s*text\s*,\s*bigint\[\]\s*,\s*text\s*,\s*text\s*\)/i],
  ['DROP nk_update_proposal_request 구시그니처', /DROP\s+FUNCTION\s+IF\s+EXISTS\s+public\.nk_update_proposal_request\(\s*bigint\s*,\s*text\s*,\s*text\s*,\s*text\s*,\s*text\s*,\s*text\s*,\s*text\s*,\s*text\s*,\s*text\s*,\s*text\s*,\s*bigint\[\]\s*,\s*text\s*,\s*text\s*\)/i],
  ['nk_my_proposal_requests 정의', /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.nk_my_proposal_requests\s*\(\s*p_member_token\s+uuid\s*\)/i],
  ['nk_verify_post_password 회원글 차단', /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.nk_verify_post_password[\s\S]*?r\.member_id\s+IS\s+NOT\s+NULL[\s\S]*?RETURN\s+false/i],
  ['nk_lookup_proposal_requests 회원 견적 차단', /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.nk_lookup_proposal_requests[\s\S]*?member_id\s+IS\s+NULL/i],
  ['nk_admin_reset_proposal_password 회원 견적 차단', /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.nk_admin_reset_proposal_password[\s\S]*?member_id\s+IS\s+NOT\s+NULL/i],
  ['공개 RPC REVOKE FROM PUBLIC', /REVOKE\s+ALL\s+ON\s+FUNCTION[\s\S]*?nk_my_proposal_requests\(uuid\)[\s\S]*?FROM\s+PUBLIC/i],
  ['공개 RPC GRANT TO anon, authenticated', /GRANT\s+EXECUTE\s+ON\s+FUNCTION[\s\S]*?nk_my_proposal_requests\(uuid\)[\s\S]*?TO\s+anon\s*,\s*authenticated/i],
  ['is_mine 반환', /'is_mine'/i],
  ['is_member_qna 반환', /'is_member_qna'/i],
  ['dl_unlocked 반환', /'dl_unlocked'/i],
  ['랜덤 bcrypt password_hash 생성', /gen_random_bytes\(24\)/i],
];

for (const [label, regex] of checks) {
  assert(regex.test(sql), `검증 실패: ${label}`);
}

// 모든 SECURITY DEFINER 함수 블록에 SET search_path가 있는지 검사
const fnBlocks = sql.split(/(?=CREATE\s+OR\s+REPLACE\s+FUNCTION\s+)/i).slice(1);
assert(fnBlocks.length >= 11, `함수 정의 개수가 부족합니다: ${fnBlocks.length}`);
for (const block of fnBlocks) {
  const nameMatch = block.match(/FUNCTION\s+public\.([a-z0-9_]+)/i);
  const fnName = nameMatch ? nameMatch[1] : 'unknown';
  assert(/SECURITY\s+DEFINER/i.test(block), `${fnName}: SECURITY DEFINER 누락`);
  assert(/SET\s+search_path\s*=\s*public(?:\s*,\s*extensions)?/i.test(block), `${fnName}: search_path 고정 누락`);

  if (['nk_create_qna_post', 'nk_update_qna_post', 'nk_delete_qna_post', 'nk_create_proposal_request', 'nk_update_proposal_request'].includes(fnName)) {
    assert(/NK_MEMBER_SESSION_INVALID/.test(block), `${fnName}: NK_MEMBER_SESSION_INVALID 예외 누락`);
  }
  if (['nk_get_public_post', 'nk_update_qna_post', 'nk_delete_qna_post'].includes(fnName)) {
    assert(/r\.member_id\s+IS\s+(?:NOT\s+)?NULL/i.test(block), `${fnName}: r.member_id NULL 가드 누락`);
  }
  if (fnName === 'nk_update_proposal_request') {
    assert(/v_row\.member_id\s+IS\s+(?:NOT\s+)?NULL/i.test(block), `${fnName}: v_row.member_id NULL 가드 누락`);
  }
  if (['nk_list_board_posts', 'nk_get_public_post'].includes(fnName)) {
    assert(!/'member_id'/.test(block), `${fnName}: 공개 JSON에 member_id 키가 노출되어서는 안 됩니다.`);
  }
}

// anon GRANT 목록에 member_id가 없는지 확인
assert(!/GRANT\s+SELECT[\s\S]*member_id[\s\S]*TO\s+anon/i.test(sql), 'anon SELECT 권한에 member_id가 포함되어 있습니다.');

console.log(`member-sql-check: all ${checks.length} checks and ${fnBlocks.length} functions passed`);

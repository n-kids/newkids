(() => {
  'use strict';

  const SAFE_COLS = 'id,receipt_code,request_type,won_name,manager_name,phone,email,region,visit_date,items_text,item_post_ids,inquiry,status,admin_note,revision_count,created_at,updated_at';
  const STATUS_OPTIONS = ['접수', '확인중', '완료', '취소'];

  let allRows = [];
  let activeStatus = 'all';
  let activeType = 'all';
  let loadedOnce = false;
  let expandedId = null;

  const getSb = () => window.sb;
  const esc = (s) => (window.escapeHtml ? window.escapeHtml(s) : String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch])));

  function notify(msg, type = 'info') {
    if (typeof window.showToast === 'function') window.showToast(msg, type);
    else alert(msg);
  }

  function formatKstDateStr(value) {
    if (!value) return '';
    const dt = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(dt.getTime())) return '';
    try {
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Seoul',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }).format(dt);
    } catch (_) {
      return new Date(dt.getTime() + 9 * 3600 * 1000).toISOString().slice(0, 10);
    }
  }

  function formatKstDateTime(value) {
    if (!value) return '-';
    const dt = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(dt.getTime())) return String(value);
    try {
      return new Intl.DateTimeFormat('ko-KR', {
        timeZone: 'Asia/Seoul',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      }).format(dt);
    } catch (_) {
      return dt.toLocaleString('ko-KR');
    }
  }

  function getKstDayStartUtcIso(dateStr, addDays = 0) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || '').trim());
    if (!m) return null;
    const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    const check = new Date(Date.UTC(y, mo - 1, d));
    if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null;
    const dt = new Date(Date.UTC(y, mo - 1, d + addDays) - 9 * 3600 * 1000);
    return Number.isNaN(dt.getTime()) ? null : dt.toISOString();
  }

  function isMissingTableError(err) {
    if (!err) return false;
    const code = String(err.code || '');
    const msg = String(err.message || err.details || '');
    return code === '42P01' || code === 'PGRST205' || /relation .* does not exist/i.test(msg) || /Could not find the table/i.test(msg);
  }

  function statusBadgeClass(status) {
    if (status === '확인중') return 'is-checking';
    if (status === '완료') return 'is-done';
    if (status === '취소') return 'is-cancelled';
    return 'is-new';
  }

  function syncTodayButton() {
    const btn = document.getElementById('btn-prop-adm-today');
    const s = document.getElementById('prop-adm-start-date')?.value || '';
    const e = document.getElementById('prop-adm-end-date')?.value || '';
    const today = formatKstDateStr(new Date());
    const active = !!(s && e && s === today && e === today);
    if (btn) {
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
  }

  function renderStatusChips() {
    const wrap = document.getElementById('prop-adm-status-chips');
    if (!wrap) return;
    const typeCounts = {
      all: allRows.length,
      proposal: allRows.filter(r => (r.request_type || 'proposal') === 'proposal').length,
      sample: allRows.filter(r => r.request_type === 'sample').length,
      both: allRows.filter(r => r.request_type === 'both').length
    };
    const typedRows = allRows.filter(r => {
      const t = r.request_type || 'proposal';
      if (activeType !== 'all' && t !== activeType) return false;
      return true;
    });
    const counts = { all: typedRows.length, '접수': 0, '확인중': 0, '완료': 0, '취소': 0 };
    typedRows.forEach(r => { if (counts[r.status] != null) counts[r.status]++; });

    const typeItems = [
      { key: 'all', label: '전체 유형' },
      { key: 'proposal', label: '📋 견적 요청' },
      { key: 'sample', label: '📦 샘플 요청' },
      { key: 'both', label: '✨ 견적+샘플' }
    ];
    const items = [
      { key: 'all', label: '전체' },
      { key: '접수', label: '접수' },
      { key: '확인중', label: '확인중' },
      { key: '완료', label: '완료' },
      { key: '취소', label: '취소' }
    ];

    wrap.replaceChildren();
    typeItems.forEach(({ key, label }) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'nk-prop-chip' + (activeType === key ? ' is-active' : '');
      btn.dataset.reqType = key;
      btn.setAttribute('aria-pressed', String(activeType === key));
      btn.textContent = `${label} (${typeCounts[key] || 0})`;
      btn.addEventListener('click', () => {
        activeType = key;
        renderStatusChips();
        renderList();
      });
      wrap.appendChild(btn);
    });
    const sep = document.createElement('span');
    sep.style.cssText = 'display:inline-block;width:1px;height:20px;background:#cbd5e1;margin:0 4px;align-self:center;';
    sep.setAttribute('aria-hidden', 'true');
    wrap.appendChild(sep);
    items.forEach(({ key, label }) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'nk-prop-chip' + (activeStatus === key ? ' is-active' : '');
      btn.dataset.status = key;
      btn.setAttribute('aria-pressed', String(activeStatus === key));
      btn.textContent = `${label} (${counts[key] || 0})`;
      btn.addEventListener('click', () => {
        activeStatus = key;
        renderStatusChips();
        renderList();
      });
      wrap.appendChild(btn);
    });
  }

  function getFilteredRows() {
    const kw = String(document.getElementById('prop-adm-keyword')?.value || '').trim().toLowerCase();
    const startDate = document.getElementById('prop-adm-start-date')?.value || '';
    const endDate = document.getElementById('prop-adm-end-date')?.value || '';
    const startMs = startDate ? Date.parse(getKstDayStartUtcIso(startDate, 0) || '') : NaN;
    const endExclusiveMs = endDate ? Date.parse(getKstDayStartUtcIso(endDate, 1) || '') : NaN;

    return allRows.filter(row => {
      const t = row.request_type || 'proposal';
      if (activeType !== 'all' && t !== activeType) return false;
      if (activeStatus !== 'all' && row.status !== activeStatus) return false;
      if (!Number.isNaN(startMs) || !Number.isNaN(endExclusiveMs)) {
        const createdMs = Date.parse(row.created_at || '');
        if (Number.isNaN(createdMs)) return false;
        if (!Number.isNaN(startMs) && createdMs < startMs) return false;
        if (!Number.isNaN(endExclusiveMs) && createdMs >= endExclusiveMs) return false;
      }
      if (kw) {
        const hay = [
          row.receipt_code,
          row.won_name,
          row.manager_name,
          row.phone,
          row.email,
          row.region,
          row.items_text,
          row.inquiry,
          row.admin_note
        ].filter(Boolean).join(' ').toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });
  }

  function groupProposalItems(lines) {
    const groups = new Map();
    lines.forEach(line => {
      const m = /^\[([^\]]+)\]\s*(.+)$/.exec(line);
      const cat = m ? m[1].trim() : '기타';
      const name = m ? m[2].trim() : line;
      if (!groups.has(cat)) groups.set(cat, []);
      groups.get(cat).push(name);
    });
    return Array.from(groups.entries());
  }

  function buildCopyText(row) {
    const label = row.request_type === 'sample' ? '샘플 요청' : row.request_type === 'both' ? '견적 + 샘플 요청' : '견적 요청';
    return [
      `[${label} ${row.receipt_code || ''}] (${row.status || '접수'})`,
      `접수: ${formatKstDateTime(row.created_at)}${Number(row.revision_count) > 0 ? ` · 수정 ${Number(row.revision_count)}회 (${formatKstDateTime(row.updated_at)})` : ''}`,
      `원명: ${row.won_name || '-'}`,
      `담당자: ${row.manager_name || '-'} (${row.phone || '-'})`,
      row.email ? `이메일: ${row.email}` : '',
      `지역: ${row.region || '-'}`,
      row.visit_date ? `희망 방문상담일: ${row.visit_date}` : '',
      '',
      '■ 선택 프로그램',
      row.items_text || '-',
      row.inquiry ? `\n■ 문의 내용\n${row.inquiry}` : ''
    ].filter(Boolean).join('\n');
  }

  async function saveRowChanges(row, card, saveBtn) {
    const client = getSb();
    if (!client) return notify('시스템에 연결되지 않았습니다.', 'error');
    const statusSel = card.querySelector('.nk-prop-status-select');
    const noteEl = card.querySelector('.nk-prop-admin-note');
    const nextStatus = statusSel ? statusSel.value : row.status;
    const nextNote = noteEl ? noteEl.value.trim() : (row.admin_note || '');
    if (!STATUS_OPTIONS.includes(nextStatus)) return notify('올바르지 않은 상태입니다.', 'error');

    const origText = saveBtn.textContent;
    saveBtn.disabled = true;
    saveBtn.textContent = '저장 중...';
    try {
      const { data, error } = await client
        .from('nk_proposal_requests')
        .update({ status: nextStatus, admin_note: nextNote || null, updated_at: new Date().toISOString() })
        .eq('id', row.id)
        .select(SAFE_COLS)
        .single();
      if (error) throw error;
      const updated = data || { ...row, status: nextStatus, admin_note: nextNote || null, updated_at: new Date().toISOString() };
      allRows = allRows.map(r => r.id === row.id ? updated : r);
      if (typeof window.logAdminActivity === 'function') {
        window.logAdminActivity('UPDATE_PROPOSAL_STATUS', { id: row.id, receipt_code: row.receipt_code, status: nextStatus });
      }
      renderStatusChips();
      renderList();
      notify(`${row.receipt_code} 상태·메모가 저장되었습니다.`, 'success');
    } catch (err) {
      console.error(err);
      notify('저장 실패: ' + (err?.message || err), 'error');
      saveBtn.disabled = false;
      saveBtn.textContent = origText;
    }
  }

  async function issueTempPassword(row, detail, triggerBtn) {
    if (!confirm(`접수번호 ${row.receipt_code} (${row.won_name || '-'})의 임시 비밀번호를 발급할까요?\n기존 비밀번호는 즉시 사용할 수 없게 됩니다.`)) return;
    const client = getSb();
    if (!client) return notify('시스템에 연결되지 않았습니다.', 'error');

    const origText = triggerBtn.textContent;
    triggerBtn.disabled = true;
    triggerBtn.textContent = '발급 중...';
    try {
      const { data, error } = await client.rpc('nk_admin_reset_proposal_password', { p_id: row.id });
      if (error) {
        const msg = String(error.message || '');
        if (/PGRST202|42883|Could not find the function/i.test(String(error.code || '') + ' ' + msg)) {
          throw new Error('임시 비밀번호 발급 함수가 아직 DB에 등록되지 않았습니다.');
        }
        throw error;
      }
      const tempPw = String(data?.temp_password || '').trim();
      if (!tempPw) throw new Error('임시 비밀번호를 생성하지 못했습니다.');

      const receiptCode = String(data?.receipt_code || row.receipt_code || '').trim();
      const lookupUrl = String(data?.lookup_url || `https://n-kids.github.io/newkids/proposal?mode=lookup&code=${encodeURIComponent(receiptCode)}`);
      if (data?.updated_at) {
        row.updated_at = data.updated_at;
        allRows = allRows.map(r => r.id === row.id ? { ...r, updated_at: data.updated_at } : r);
      }

      detail.querySelectorAll('.nk-prop-temp-pw-box').forEach(el => el.remove());

      const box = document.createElement('div');
      box.className = 'nk-prop-temp-pw-box';
      box.setAttribute('role', 'status');
      box.setAttribute('aria-live', 'polite');

      const guideText = [
        '[뉴키즈 견적 요청 조회·수정 안내]',
        `원명: ${row.won_name || '-'}`,
        `접수번호: ${receiptCode}`,
        `임시 비밀번호: ${tempPw}`,
        `조회·수정 링크: ${lookupUrl}`,
        '',
        "* 조회 후 '내용 수정하기'에서 새 비밀번호로 변경해 주세요."
      ].join('\n');

      const head = document.createElement('div');
      head.className = 'nk-prop-temp-pw-head';
      const title = document.createElement('strong');
      title.textContent = '임시 비밀번호가 발급되었습니다 (1회 표시)';
      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'nk-prop-temp-pw-close';
      closeBtn.textContent = '닫기';
      closeBtn.addEventListener('click', () => box.remove());
      head.append(title, closeBtn);

      const valueRow = document.createElement('div');
      valueRow.className = 'nk-prop-temp-pw-value-row';
      const codeEl = document.createElement('code');
      codeEl.className = 'nk-prop-temp-pw-value';
      codeEl.textContent = tempPw;

      const btns = document.createElement('div');
      btns.className = 'nk-prop-temp-pw-btns';

      const copyGuideBtn = document.createElement('button');
      copyGuideBtn.type = 'button';
      copyGuideBtn.className = 'btn-mini c-solid-primary';
      copyGuideBtn.textContent = '안내 문구 복사';
      copyGuideBtn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(guideText);
          notify('임시 비밀번호와 조회 링크 안내 문구를 복사했습니다.', 'success');
        } catch (_) {
          notify('복사에 실패했습니다. 직접 선택해 복사해 주세요.', 'error');
        }
      });

      const copyPwBtn = document.createElement('button');
      copyPwBtn.type = 'button';
      copyPwBtn.className = 'btn-mini c-soft';
      copyPwBtn.textContent = '비밀번호만 복사';
      copyPwBtn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(tempPw);
          notify('임시 비밀번호를 복사했습니다.', 'success');
        } catch (_) {
          notify('복사에 실패했습니다. 직접 선택해 복사해 주세요.', 'error');
        }
      });

      btns.append(copyGuideBtn, copyPwBtn);
      valueRow.append(codeEl, btns);

      const warn = document.createElement('p');
      warn.className = 'nk-prop-temp-pw-hint';
      warn.textContent = '※ 보안상 이 화면을 닫거나 새로고침하면 다시 표시되지 않습니다. 요청자에게 전달 후 새 비밀번호로 변경하도록 안내해 주세요.';

      box.append(head, valueRow, warn);
      detail.appendChild(box);
      notify(`${receiptCode} 임시 비밀번호가 발급되었습니다.`, 'success');
    } catch (err) {
      console.error(err);
      notify('임시 비밀번호 발급 실패: ' + (err?.message || err), 'error');
    } finally {
      triggerBtn.disabled = false;
      triggerBtn.textContent = origText;
    }
  }

  async function deleteRow(row, delBtn) {
    if (!confirm(`접수번호 ${row.receipt_code} (${row.won_name}) 견적 요청을 삭제할까요?\n삭제 후에는 요청자 조회도 불가능합니다.`)) return;
    const client = getSb();
    if (!client) return notify('시스템에 연결되지 않았습니다.', 'error');

    delBtn.disabled = true;
    try {
      const { error } = await client.from('nk_proposal_requests').delete().eq('id', row.id);
      if (error) throw error;
      if (expandedId === String(row.id)) expandedId = null;
      allRows = allRows.filter(r => r.id !== row.id);
      if (typeof window.logAdminActivity === 'function') {
        window.logAdminActivity('DELETE_PROPOSAL_REQUEST', { id: row.id, receipt_code: row.receipt_code, won_name: row.won_name });
      }
      renderStatusChips();
      renderList();
      notify(`${row.receipt_code} 견적 요청을 삭제했습니다.`, 'success');
    } catch (err) {
      console.error(err);
      notify('삭제 실패: ' + (err?.message || err), 'error');
      delBtn.disabled = false;
    }
  }

  function renderList() {
    const list = document.getElementById('prop-adm-list');
    if (!list) return;
    syncTodayButton();

    const startDate = document.getElementById('prop-adm-start-date')?.value || '';
    const endDate = document.getElementById('prop-adm-end-date')?.value || '';
    if (startDate && endDate && startDate > endDate) {
      list.innerHTML = '<p class="nk-prop-empty is-warn">시작일은 종료일보다 이후일 수 없습니다. 날짜 범위를 다시 확인해 주세요.</p>';
      return;
    }

    const rows = getFilteredRows();
    if (rows.length === 0) {
      list.innerHTML = '<p class="nk-prop-empty">조건에 맞는 견적 요청 내역이 없습니다.</p>';
      return;
    }

    list.replaceChildren();
    rows.forEach(row => {
      const rowKey = String(row.id);
      const isOpen = expandedId === rowKey;
      const card = document.createElement('article');
      card.className = 'nk-prop-card' + (isOpen ? ' is-open' : '');
      card.dataset.id = rowKey;
      card.dataset.receiptCode = String(row.receipt_code || '');

      const revCount = Number(row.revision_count) || 0;
      const detailId = `prop-detail-${row.id}`;

      const summaryBtn = document.createElement('button');
      summaryBtn.type = 'button';
      summaryBtn.className = 'nk-prop-summary';
      summaryBtn.setAttribute('aria-expanded', String(isOpen));
      summaryBtn.setAttribute('aria-controls', detailId);
      const typeBadgeHtml = row.request_type === 'sample'
        ? '<span class="nk-prop-badge" style="background:#fff4eb;color:#b85a17;border:1px solid #fed7aa;margin-right:4px;">📦 샘플 요청</span>'
        : row.request_type === 'both'
          ? '<span class="nk-prop-badge" style="background:#ede9fe;color:#4c1d95;border:1px solid #c4b5fd;margin-right:4px;">✨ 견적+샘플</span>'
          : '';
      summaryBtn.innerHTML = `
        <span class="nk-prop-summary-main">
          ${typeBadgeHtml}
          <strong class="nk-prop-code">${esc(row.receipt_code)}</strong>
          <span class="nk-prop-won">${esc(row.won_name || '-')}</span>
        </span>
        <span class="nk-prop-summary-meta">
          <span class="nk-prop-badge ${statusBadgeClass(row.status)}">${esc(row.status || '접수')}</span>
          ${revCount > 0 ? `<span class="nk-prop-badge is-rev">수정 ${revCount}회</span>` : ''}
          <span class="nk-prop-chevron" aria-hidden="true">▾</span>
        </span>`;

      const detail = document.createElement('div');
      detail.id = detailId;
      detail.className = 'nk-prop-detail';
      detail.hidden = !isOpen;

      summaryBtn.addEventListener('click', () => {
        const nextOpen = expandedId !== rowKey;
        expandedId = nextOpen ? rowKey : null;
        if (nextOpen) {
          list.querySelectorAll('.nk-prop-card.is-open').forEach(openCard => {
            if (openCard === card) return;
            openCard.classList.remove('is-open');
            const openBtn = openCard.querySelector('.nk-prop-summary');
            const openDetail = openCard.querySelector('.nk-prop-detail');
            if (openBtn) openBtn.setAttribute('aria-expanded', 'false');
          if (openDetail) {
            openDetail.hidden = true;
            openDetail.querySelectorAll('.nk-prop-temp-pw-box').forEach(el => el.remove());
          }
        });
      }
        card.classList.toggle('is-open', nextOpen);
        summaryBtn.setAttribute('aria-expanded', String(nextOpen));
        detail.hidden = !nextOpen;
        if (!nextOpen) detail.querySelectorAll('.nk-prop-temp-pw-box').forEach(el => el.remove());
      });

      const metaBar = document.createElement('div');
      metaBar.className = 'nk-prop-detail-meta';
      metaBar.innerHTML = `
        <span class="nk-prop-time">접수: ${esc(formatKstDateTime(row.created_at))}${revCount > 0 && row.updated_at ? ` · 수정: ${esc(formatKstDateTime(row.updated_at))}` : ''}</span>
        ${revCount > 0 ? `<span class="nk-prop-badge is-rev">요청자 수정 ${revCount}회</span>` : ''}`;
      detail.appendChild(metaBar);

      const grid = document.createElement('dl');
      grid.className = 'nk-prop-info-grid';
      const fields = [
        ['원명', row.won_name || '-'],
        ['담당자 / 연락처', `${row.manager_name || '-'} (${row.phone || '-'})`],
        ['지역', row.region || '-'],
        ['희망 방문상담일', row.visit_date || '미지정']
      ];
      if (row.email) fields.push(['이메일', row.email]);
      fields.forEach(([k, v]) => {
        const box = document.createElement('div');
        const dt = document.createElement('dt');
        dt.textContent = k;
        const dd = document.createElement('dd');
        dd.textContent = v;
        box.append(dt, dd);
        grid.appendChild(box);
      });
      detail.appendChild(grid);

      const itemsBox = document.createElement('div');
      itemsBox.className = 'nk-prop-items';
      const rawLines = String(row.items_text || '').split('\n').map(s => s.trim()).filter(Boolean);
      const itemsTitle = document.createElement('div');
      itemsTitle.className = 'nk-prop-sub-label';
      itemsTitle.textContent = rawLines.length > 0 ? `선택한 프로그램 (총 ${rawLines.length}개)` : '선택한 프로그램';
      itemsBox.appendChild(itemsTitle);

      if (rawLines.length > 0) {
        const groups = groupProposalItems(rawLines);
        const groupsWrap = document.createElement('div');
        groupsWrap.className = 'nk-prop-item-groups';
        groups.forEach(([category, names]) => {
          const rowEl = document.createElement('div');
          rowEl.className = 'nk-prop-item-group';

          const catEl = document.createElement('div');
          catEl.className = 'nk-prop-item-cat';
          catEl.textContent = `${category} (${names.length})`;

          const chipsEl = document.createElement('div');
          chipsEl.className = 'nk-prop-item-chips';
          names.forEach(name => {
            const chip = document.createElement('span');
            chip.className = 'nk-prop-item-chip';
            chip.textContent = name;
            chipsEl.appendChild(chip);
          });

          rowEl.append(catEl, chipsEl);
          groupsWrap.appendChild(rowEl);
        });
        itemsBox.appendChild(groupsWrap);
      } else {
        const emptyEl = document.createElement('p');
        emptyEl.className = 'nk-prop-items-empty';
        emptyEl.textContent = '선택된 프로그램이 없습니다.';
        itemsBox.appendChild(emptyEl);
      }
      detail.appendChild(itemsBox);

      if (row.inquiry) {
        const inqBox = document.createElement('div');
        inqBox.className = 'nk-prop-inquiry';
        const inqLabel = document.createElement('div');
        inqLabel.className = 'nk-prop-sub-label';
        inqLabel.textContent = '문의 내용 / 비고';
        const inqText = document.createElement('p');
        inqText.textContent = row.inquiry;
        inqBox.append(inqLabel, inqText);
        detail.appendChild(inqBox);
      }

      const controls = document.createElement('div');
      controls.className = 'nk-prop-controls';

      const statusWrap = document.createElement('div');
      statusWrap.className = 'nk-prop-control-row';
      const statusLabel = document.createElement('label');
      statusLabel.textContent = '처리 상태';
      const statusSelId = `prop-status-${row.id}`;
      statusLabel.htmlFor = statusSelId;
      const statusSel = document.createElement('select');
      statusSel.id = statusSelId;
      statusSel.className = 'form-input nk-prop-status-select';
      STATUS_OPTIONS.forEach(st => {
        const opt = document.createElement('option');
        opt.value = st;
        opt.textContent = st;
        if (st === (row.status || '접수')) opt.selected = true;
        statusSel.appendChild(opt);
      });
      statusWrap.append(statusLabel, statusSel);

      const noteWrap = document.createElement('div');
      noteWrap.className = 'nk-prop-note-wrap';
      const noteLabel = document.createElement('label');
      noteLabel.textContent = '관리자 메모 (내부 전용 · 요청자에게 비공개)';
      const noteId = `prop-note-${row.id}`;
      noteLabel.htmlFor = noteId;
      const noteInput = document.createElement('textarea');
      noteInput.id = noteId;
      noteInput.className = 'form-input nk-prop-admin-note';
      noteInput.rows = 2;
      noteInput.maxLength = 1000;
      noteInput.placeholder = '상담 진행 메모, 견적 발송 여부 등';
      noteInput.value = row.admin_note || '';
      noteWrap.append(noteLabel, noteInput);

      const actionRow = document.createElement('div');
      actionRow.className = 'nk-prop-action-row';

      const hint = document.createElement('span');
      hint.className = 'nk-prop-lock-hint';
      hint.textContent = '※ 완료·취소로 저장하면 요청자의 온라인 수정이 잠깁니다.';

      const btnGroup = document.createElement('div');
      btnGroup.className = 'nk-prop-btn-group';

      const tempPwBtn = document.createElement('button');
      tempPwBtn.type = 'button';
      tempPwBtn.className = 'btn-mini c-soft nk-prop-temp-pw-btn';
      tempPwBtn.textContent = '임시 비밀번호 발급';
      tempPwBtn.addEventListener('click', () => issueTempPassword(row, detail, tempPwBtn));

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'btn-mini c-soft';
      copyBtn.textContent = '내용 복사';
      copyBtn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(buildCopyText(row));
          notify('견적 요청 내용을 복사했습니다.', 'success');
        } catch (_) {
          notify('복사에 실패했습니다.', 'error');
        }
      });

      const saveBtn = document.createElement('button');
      saveBtn.type = 'button';
      saveBtn.className = 'btn-mini c-solid-primary';
      saveBtn.textContent = '상태·메모 저장';
      saveBtn.addEventListener('click', () => saveRowChanges(row, card, saveBtn));

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn-mini c-solid-danger';
      delBtn.textContent = '삭제';
      delBtn.addEventListener('click', () => deleteRow(row, delBtn));

      btnGroup.append(tempPwBtn, copyBtn, saveBtn, delBtn);
      actionRow.append(hint, btnGroup);

      controls.append(statusWrap, noteWrap, actionRow);
      detail.appendChild(controls);
      card.append(summaryBtn, detail);
      list.appendChild(card);
    });
  }

  async function loadAdminProposals(force = false) {
    const list = document.getElementById('prop-adm-list');
    const client = getSb();
    if (!list) return;
    if (!client) {
      list.innerHTML = '<p class="nk-prop-empty">시스템에 연결하는 중입니다...</p>';
      return;
    }
    if (loadedOnce && !force) {
      renderStatusChips();
      renderList();
      return;
    }

    list.innerHTML = '<p class="nk-prop-empty">견적 요청 목록을 불러오는 중...</p>';
    try {
      const { data, error } = await client
        .from('nk_proposal_requests')
        .select(SAFE_COLS)
        .order('created_at', { ascending: false })
        .limit(500);
      if (error) {
        if (isMissingTableError(error)) {
          list.innerHTML = '<div class="nk-prop-setup-warn"><strong>아직 견적 요청 DB 테이블이 생성되지 않았습니다.</strong><br>Supabase SQL Editor에서 <code>supabase/migrations/20261222000000_proposal_requests.sql</code> 파일을 실행한 뒤 새로고침해 주세요.</div>';
          return;
        }
        throw error;
      }
      allRows = Array.isArray(data) ? data : [];
      loadedOnce = true;
      renderStatusChips();
      renderList();
    } catch (err) {
      console.error(err);
      list.innerHTML = `<p class="nk-prop-empty is-error">불러오기 오류: ${esc(err?.message || err)}</p>`;
    }
  }

  function applyToday() {
    const today = formatKstDateStr(new Date());
    const s = document.getElementById('prop-adm-start-date');
    const e = document.getElementById('prop-adm-end-date');
    if (s) s.value = today;
    if (e) e.value = today;
    syncTodayButton();
    renderList();
  }

  function resetFilters() {
    const kw = document.getElementById('prop-adm-keyword');
    const s = document.getElementById('prop-adm-start-date');
    const e = document.getElementById('prop-adm-end-date');
    if (kw) kw.value = '';
    if (s) s.value = '';
    if (e) e.value = '';
    activeStatus = 'all';
    syncTodayButton();
    renderStatusChips();
    renderList();
  }

  function bindControls() {
    const kw = document.getElementById('prop-adm-keyword');
    const s = document.getElementById('prop-adm-start-date');
    const e = document.getElementById('prop-adm-end-date');
    const todayBtn = document.getElementById('btn-prop-adm-today');
    const searchBtn = document.getElementById('btn-prop-adm-search');
    const resetBtn = document.getElementById('btn-prop-adm-reset');
    const refreshBtn = document.getElementById('btn-prop-adm-refresh');

    if (kw && !kw.dataset.bound) {
      kw.dataset.bound = '1';
      kw.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); renderList(); } });
    }
    [s, e].forEach(el => {
      if (el && !el.dataset.bound) {
        el.dataset.bound = '1';
        el.addEventListener('input', syncTodayButton);
        el.addEventListener('change', syncTodayButton);
      }
    });
    if (todayBtn && !todayBtn.dataset.bound) { todayBtn.dataset.bound = '1'; todayBtn.addEventListener('click', applyToday); }
    if (searchBtn && !searchBtn.dataset.bound) { searchBtn.dataset.bound = '1'; searchBtn.addEventListener('click', renderList); }
    if (resetBtn && !resetBtn.dataset.bound) { resetBtn.dataset.bound = '1'; resetBtn.addEventListener('click', resetFilters); }
    if (refreshBtn && !refreshBtn.dataset.bound) { refreshBtn.dataset.bound = '1'; refreshBtn.addEventListener('click', () => loadAdminProposals(true)); }
  }

  window.nkLoadAdminProposals = function (force = false) {
    bindControls();
    return loadAdminProposals(force);
  };

  document.addEventListener('DOMContentLoaded', () => {
    bindControls();
    renderStatusChips();
  });
})();

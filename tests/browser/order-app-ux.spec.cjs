const { test, expect } = require('@playwright/test');

const TEST_MEMBER = {
  token: '11111111-1111-4111-8111-111111111111',
  kg: '해바라기어린이집',
  name: '김원장',
  phone: '01012345678',
  region: '김포',
  status: 'approved',
  email: 'sun@example.kr'
};

function buildOrderAppMockScript(orders = []) {
  return `(() => {
    const member = ${JSON.stringify(TEST_MEMBER)};
    const orders = ${JSON.stringify(orders)};
    const rpcLog = [];
    window.__NK_APP_RPC_LOG = rpcLog;
    window.supabase = {
      createClient() {
        return {
          rpc: async (name, args = {}) => {
            rpcLog.push({ name, args: JSON.parse(JSON.stringify(args || {})) });
            if (name === 'nk_me') return { data: member, error: null };
            if (name === 'nk_my_orders') return { data: orders, error: null };
            if (name === 'nk_open_gatherings') return { data: [], error: null };
            if (name === 'nk_logout') return { data: null, error: null };
            return { data: null, error: null };
          }
        };
      }
    };
  })();`;
}

async function setupOrderApp(page, orders = []) {
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.hostname === 'cdn.jsdelivr.net' && url.pathname.includes('supabase-js')) {
      return route.fulfill({ contentType: 'application/javascript', body: buildOrderAppMockScript(orders) });
    }
    if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
      return route.fulfill({ contentType: 'text/css', body: '' });
    }
    if (url.hostname === '127.0.0.1' || url.hostname === 'localhost') {
      return route.continue();
    }
    return route.abort();
  });
  await page.addInitScript(t => localStorage.setItem('nk-order-token', t), TEST_MEMBER.token);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/app/index.html');
  await expect(page.locator('#whoBtn')).toContainText('해바라기어린이집');
}

test.describe('주문 앱 선생님 사용성(높음 1·2·3·5·6) 개선 검증', () => {
  test('1. 교재 주문: 헤더 재클릭 시 수량 유지·접힘, 0권 제출 차단, 빼기 확인, 호수 변경 확인', async ({ page }) => {
    await setupOrderApp(page);
    await page.click('button[data-go="book"]');

    const firstHeader = page.locator('.prog-h').first();
    await firstHeader.click();

    // 0권 상태에서는 주문 버튼 비활성
    const checkoutBtn = page.locator('#bCheckout');
    await expect(checkoutBtn).toBeDisabled();
    await expect(checkoutBtn).toContainText('수량을 넣어주세요');

    // 수량 +1 입력 후 주문 버튼 활성화
    await page.locator('.prog.on .step button[aria-label*="더하기"]').first().click();
    await expect(checkoutBtn).toBeEnabled();
    await expect(page.locator('.cartbar')).toContainText('1권');

    // 헤더 다시 클릭 -> 삭제되지 않고 접힘 처리, 수량 1권 유지
    await page.locator('.prog.on .prog-h').first().click();
    await expect(page.locator('.prog.on')).toHaveCount(1);
    await expect(page.locator('.prog.on .ages')).toHaveCount(0);
    await expect(page.locator('.prog.on .q')).toContainText('1');

    // 다시 클릭 -> 펼쳐짐
    await page.locator('.prog.on .prog-h').first().click();
    await expect(page.locator('.prog.on .ages')).toHaveCount(1);

    // 빼기 버튼 -> 취소 시 유지, 확인 시 삭제
    page.once('dialog', d => d.dismiss());
    await page.locator('.prog.on .prog-rm').first().click();
    await expect(page.locator('.prog.on')).toHaveCount(1);

    // 하단 바 요약 영역 클릭으로 주문 확인 시트 열기
    await page.click('#bCartPeek');
    await expect(page.locator('#sheetHost .panel')).toContainText('주문 확인');
    await page.click('#coClose');

    // 호수 옵션이 2개 이상일 때 수량이 있으면 변경 확인 창 표시(취소 시 기존 호수 유지)
    const monthOpts = await page.locator('#bMonth option').allTextContents();
    if (monthOpts.length > 1) {
      const prevMonth = await page.locator('#bMonth').inputValue();
      const nextMonth = monthOpts.find(m => m !== prevMonth);
      page.once('dialog', d => d.dismiss());
      await page.selectOption('#bMonth', nextMonth);
      await expect(page.locator('#bMonth')).toHaveValue(prevMonth);
    }

    // 빼기 확인 시 삭제됨
    page.once('dialog', d => d.accept());
    await page.locator('.prog.on .prog-rm').first().click();
    await expect(page.locator('.prog.on')).toHaveCount(0);
  });

  test('2. 물품 주문: 카드 내 수량 감소/삭제 스텝퍼, 하단 바 예상 합계 및 목록 열기', async ({ page }) => {
    await setupOrderApp(page);
    await page.click('button[data-go="goods"]');
    await page.click('button[data-sec="equip"]');
    await expect(page.locator('.good').first()).toBeVisible();

    const firstCard = page.locator('.good').first();
    await firstCard.locator('button[data-add]').click();

    // 카드 위에 스텝퍼(− / 1개 / +) 노출
    await expect(firstCard.locator('.gstep')).toBeVisible();
    await expect(firstCard.locator('.gstep-q')).toContainText('1');

    // 하단 바에 예상 합계(원) 표시 + 요약 영역 클릭 시 장바구니 확인 시트 열림
    await expect(page.locator('.cartbar')).toContainText('원');
    await page.click('#gCartPeek');
    await expect(page.locator('#sheetHost .panel')).toContainText('주문 확인');
    await page.click('#coClose');

    // 카드 위 + 클릭 -> 2개, − 클릭 -> 1개, 한 번 더 − 클릭 -> 담기 취소
    await firstCard.locator('.gstep button[data-add]').click();
    await expect(firstCard.locator('.gstep-q')).toContainText('2');
    await firstCard.locator('.gstep button[data-sub]').click();
    await expect(firstCard.locator('.gstep-q')).toContainText('1');
    await firstCard.locator('.gstep button[data-sub]').click();
    await expect(firstCard.locator('.gstep')).toHaveCount(0);
    await expect(firstCard.locator('button[data-add]')).toContainText('담기');
  });

  test('3. 문의·반품·행사 전환: 작성 중 내용 있을 때 확인 창, 취소 시 내용 보존', async ({ page }) => {
    await setupOrderApp(page);
    await page.click('button[data-req="ask"]');

    // 내용 없을 때는 경고 없이 전환
    await page.click('button[data-reqkind="return"]');
    await expect(page.locator('.h2')).toHaveText('반품 요청');
    await page.click('button[data-reqkind="ask"]');

    // 내용 입력 후 전환 시도 -> 취소 시 입력값 보존
    await page.fill('#rqText', '다음 달 배송일 확인 부탁드려요');
    let dialogMessage = '';
    page.once('dialog', d => { dialogMessage = d.message(); d.dismiss(); });
    await page.click('button[data-reqkind="return"]');
    expect(dialogMessage).toContain('작성 중인 내용');
    await expect(page.locator('#rqText')).toHaveValue('다음 달 배송일 확인 부탁드려요');

    // 확인 시 전환됨
    page.once('dialog', d => d.accept());
    await page.click('button[data-reqkind="return"]');
    await expect(page.locator('.h2')).toHaveText('반품 요청');
  });

  test('5. 로그아웃: 확인 창 필수, 일반 로그아웃은 로컬만 해제(nk_logout 미호출), 모든 기기 로그아웃은 nk_logout 호출', async ({ page }) => {
    await setupOrderApp(page);

    await page.click('#whoBtn');
    // 일반 로그아웃 취소 시 유지
    page.once('dialog', d => d.dismiss());
    await page.click('#logout');
    await expect(page.locator('#whoBtn')).toContainText('해바라기어린이집');

    // 일반 로그아웃 확인 시 로컬 토큰만 삭제, nk_logout 미호출
    page.once('dialog', d => d.accept());
    await page.click('#logout');
    await expect(page.locator('#authForm')).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('nk-order-token'))).toBeNull();
    expect(await page.evaluate(() => window.__NK_APP_RPC_LOG.some(c => c.name === 'nk_logout'))).toBe(false);

    // 다시 로그인 상태로 진입 후 모든 기기 로그아웃 시 nk_logout 호출
    await page.evaluate(t => localStorage.setItem('nk-order-token', t), TEST_MEMBER.token);
    await page.reload();
    await expect(page.locator('#whoBtn')).toContainText('해바라기어린이집');
    await page.click('#whoBtn');
    page.once('dialog', d => d.accept());
    await page.click('#logoutAll');
    await expect(page.locator('#authForm')).toBeVisible();
    expect(await page.evaluate(() => window.__NK_APP_RPC_LOG.some(c => c.name === 'nk_logout'))).toBe(true);
  });

  test('6. 홈 거래명세서 버튼 -> 빈 내 주문 화면에서 발급 방법 안내 및 단순 문의 바로가기', async ({ page }) => {
    await setupOrderApp(page, []);
    await page.click('button[data-stmt-entry="1"]');

    await expect(page.locator('.start')).toContainText('거래명세서 요청 안내');
    await expect(page.locator('#stmtToAsk')).toBeVisible();
    await page.click('#stmtToAsk');
    await expect(page.locator('.h2')).toHaveText('단순 문의');
    await expect(page.locator('button[data-rqtopic="결제·서류"]')).toHaveAttribute('aria-pressed', 'true');
  });
});

test.describe('주문 앱 선생님 사용성(중간 1~6) 개선 검증', () => {
  test('중간 1. 모바일 터치 영역(>= 40px) 및 가로 오버플로 없음', async ({ page }) => {
    await setupOrderApp(page);
    await page.click('button[data-go="book"]');

    // 필터 칩 높이 >= 40px
    const chipBox = await page.locator('.chip').first().boundingBox();
    expect(chipBox.height).toBeGreaterThanOrEqual(40);

    // 교재 연령별 +/- 버튼 >= 44x44px
    await page.locator('.prog-h').first().click();
    const stepBtnBox = await page.locator('.prog.on .step button').first().boundingBox();
    expect(stepBtnBox.width).toBeGreaterThanOrEqual(40);
    expect(stepBtnBox.height).toBeGreaterThanOrEqual(40);

    // 가로 오버플로 없음
    const bookOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(bookOverflow).toBe(false);

    // 물품 주문 뒤로가기 버튼 & 상품 담기 버튼 높이 >= 40px
    await page.click('button[data-tab="goods"]');
    await page.click('button[data-sec="equip"]');
    await expect(page.locator('.good').first()).toBeVisible();
    const backBox = await page.locator('.backbtn').first().boundingBox();
    expect(backBox.height).toBeGreaterThanOrEqual(40);
    const addBox = await page.locator('.good button[data-add]').first().boundingBox();
    expect(addBox.height).toBeGreaterThanOrEqual(40);
  });

  test('중간 2. 하단 플로팅 바가 스크롤 끝에서 마지막 카드·버튼을 가리지 않음', async ({ page }) => {
    await setupOrderApp(page);
    await page.click('button[data-go="book"]');
    await page.locator('.prog-h').first().click();
    await page.locator('.prog.on .step button[aria-label*="더하기"]').first().click();

    // 맨 아래까지 스크롤했을 때 마지막 교재 카드 하단이 플로팅 바 상단 위에 위치
    await page.evaluate(() => { const s = document.getElementById('appScroll'); s.scrollTo({ top: s.scrollHeight, behavior: 'instant' }); });
    const lastCardBox = await page.locator('.plist .prog').last().boundingBox();
    const stickyBox = await page.locator('.sticky').boundingBox();
    expect(lastCardBox.y + lastCardBox.height).toBeLessThanOrEqual(stickyBox.y + 1);
  });

  test('중간 3. A/S·반품 교재 검색, 원복·가방 검색, 카탈로그 확대·쪽 이동·바로 담기', async ({ page }) => {
    await setupOrderApp(page);

    // A/S 교재 검색 및 빠른 선택
    await page.click('button[data-go="as"]');
    await page.fill('#asProgSearch', '플레이콩');
    await expect(page.locator('[data-as-pick="플레이콩"]')).toBeVisible();
    await page.click('[data-as-pick="플레이콩"]');
    await expect(page.locator('#asProg')).toHaveValue('플레이콩');

    // 반품 요청 교재 검색
    await page.click('button[data-tab="home"]');
    await page.click('button[data-req="return"]');
    await page.fill('#rqBookSearch', '책톡톡');
    await expect(page.locator('[data-rq-pick="책톡톡"]')).toBeVisible();
    await page.click('[data-rq-pick="책톡톡"]');
    await expect(page.locator('#rqBook')).toHaveValue('책톡톡');

    // 원복 및 가방 검색창
    await page.click('button[data-tab="goods"]');
    await page.click('button[data-sec="wear"]');
    await expect(page.locator('#gSearch')).toBeVisible();
    await page.fill('#gSearch', '피터팬');
    await expect(page.locator('.good')).toHaveCount(1);
    await expect(page.locator('.good').first()).toContainText('피터팬');
    await page.fill('#gSearch', '');

    // 카탈로그 미리보기: 확대, 쪽 이동, 이 쪽 상품 바로 담기
    await page.locator('button[data-cat-page^="ls|"]').first().click();
    await expect(page.locator('#catZoomBtn')).toBeVisible();
    await expect(page.locator('#catPageSelect')).toBeVisible();
    await page.click('#catZoomBtn');
    await expect(page.locator('#catViewport')).toHaveClass(/zoomed/);
    await page.selectOption('#catPageSelect', '4');
    await expect(page.locator('#catPageSelect')).toHaveValue('4');
    const quickAdd = page.locator('#sheetHost .cat-items button[data-add]').first();
    await expect(quickAdd).toBeVisible();
    await quickAdd.click();
    await expect(page.locator('#sheetHost .cat-items .gstep-q').first()).toContainText('1개');
    await page.click('#sheetHost .sheet-x');
    await expect(page.locator('#sheetHost .sheet')).toHaveCount(0);
    await expect(page.locator('.cartbar')).toContainText('1개');
  });

  test('중간 4. 숫자 직접 입력 시 blur/change 전에도 즉시 합계 및 주문 버튼 반영', async ({ page }) => {
    await setupOrderApp(page);
    await page.click('button[data-go="book"]');
    await page.locator('.prog-h').first().click();

    const qtyInput = page.locator('.prog.on .step input').first();
    await qtyInput.focus();
    // change/blur를 발생시키지 않고 input 이벤트만 실행
    await qtyInput.evaluate(el => {
      el.value = '7';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await expect(page.locator('#bCheckout')).toBeEnabled();
    await expect(page.locator('.cartbar')).toContainText('7권');
    await expect(page.locator('.prog.on .q')).toContainText('7');
  });

  test('중간 5. A/S 폼 필수 항목 구분 및 남은 필수 항목 실시간 안내', async ({ page }) => {
    await setupOrderApp(page);
    await page.click('button[data-go="as"]');

    await expect(page.locator('label[for="asProg"]')).toContainText('(필수)');
    await expect(page.locator('label[for="asStep"]')).toContainText('(필수)');
    await expect(page.locator('label[for="asHo"]')).toContainText('(필수)');
    await expect(page.locator('#asStep')).toBeDisabled();
    await expect(page.locator('#asMissingHint')).toContainText('교재');
    await expect(page.locator('#asMissingHint')).toContainText('사진');

    // 교재 선택 -> 단계 활성화, 남은 필수 항목에서 '교재' 제거
    await page.selectOption('#asProg', '플레이콩');
    await expect(page.locator('#asStep')).toBeEnabled();
    const hintText = await page.locator('#asMissingHint').textContent();
    expect(hintText).not.toContain('교재');
    expect(hintText).toContain('단계');
  });

  test('중간 6. 시트 상단 닫기(×)·하단 고정 액션, 내 정보 변경 요청, 휴대폰 번호 자동 하이픈', async ({ page }) => {
    await setupOrderApp(page);

    // 프로모션(FUNZY) 시트 상단 닫기(×) & 하단 고정 액션(.sheet-foot)
    const promoBtn = page.locator('button[data-promo]').first();
    if (await promoBtn.count()) {
      await promoBtn.click();
      await expect(page.locator('#sheetHost .sheet-x')).toBeVisible();
      await expect(page.locator('#sheetHost .sheet-foot')).toBeVisible();
      await page.click('#sheetHost .sheet-x');
      await expect(page.locator('#sheetHost .sheet')).toHaveCount(0);
    }

    // 내 정보 시트 상단 닫기 + 정보 변경 요청하기 -> 단순 문의 이동
    await page.click('#whoBtn');
    await expect(page.locator('#sheetHost .sheet-x')).toBeVisible();
    await expect(page.locator('#profileChangeReq')).toBeVisible();
    await page.click('#profileChangeReq');
    await expect(page.locator('.h2')).toHaveText('단순 문의');
    await expect(page.locator('#rqText')).toHaveValue(/변경/);

    // 행사 문의 연락처 자동 하이픈
    page.once('dialog', d => d.accept());
    await page.click('button[data-reqkind="event"]');
    await page.fill('#rqPhone', '01098765432');
    await expect(page.locator('#rqPhone')).toHaveValue('010-9876-5432');

    // 로그아웃 후 로그인 화면 휴대폰 번호 자동 하이픈
    await page.click('#whoBtn');
    page.once('dialog', d => d.accept());
    await page.click('#logout');
    await page.click('button[data-auth="login"]');
    await page.fill('#aPhone', '01055551234');
    await expect(page.locator('#aPhone')).toHaveValue('010-5555-1234');
  });
});

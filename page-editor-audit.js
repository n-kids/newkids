/* Read-only audit browser. Authorization is enforced by database SELECT/RLS. */
(() => {
 'use strict';const SIZE=25;
 const tables={draft:'page_editor_drafts',publication:'page_editor_publications',workflow:'page_editor_work_items'};
 const statuses={pending:'검토 대기',approved:'승인됨',rejected:'반려됨',scheduled:'예약 대기',active:'활성',finished:'종료됨',cancelled:'취소됨',conflict:'충돌',missed:'기간 경과',failed:'실패',revoked:'폐기됨',published:'공개에 사용'};
 function idText(value){if(typeof value==='number'&&!Number.isSafeInteger(value))throw new Error('기록 ID 정밀도를 확인하세요.');const text=String(value);if(!/^[1-9]\d*$/.test(text))throw new Error('유효하지 않은 기록 ID입니다.');return text;}
 function day(text){if(!/^\d{4}-\d{2}-\d{2}$/.test(text))throw new Error('날짜 형식을 확인하세요.');const [y,m,d]=text.split('-').map(Number),date=new Date(y,m-1,d);if(y<100||date.getFullYear()!==y||date.getMonth()!==m-1||date.getDate()!==d)throw new Error('존재하지 않는 날짜입니다.');return {date,next:new Date(y,m-1,d+1)};}
 function plan(input,key){if(!['current','all'].includes(input.scope)||!['all',...Object.keys(tables)].includes(input.group))throw new Error('조회 조건을 확인하세요.');if(!/^(main|page:[a-zA-Z0-9_-]+)$/.test(key))throw new Error('편집 대상을 선택하세요.');const actor=String(input.actor||'').trim().toLowerCase();if(!input.system&&actor&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(actor))throw new Error('작업자는 UUID로 입력하세요.');const from=input.from?day(input.from).date:null,until=input.to?day(input.to).next:null;if(from&&until&&from>=until)throw new Error('조회 종료일은 시작일보다 빠를 수 없습니다.');return {page:input.scope==='current'?key:null,actions:input.group==='all'?null:['INSERT','UPDATE','DELETE'].map(op=>tables[input.group]+':'+op),actor:input.system?null:(actor||undefined),system:Boolean(input.system),from:from?.toISOString(),until:until?.toISOString()};}
 function details(value){const result={};for(const key of ['version','status','item_id','draft_version']){const v=value?.[key];if(typeof v==='string')result[key]=v.slice(0,160);else if(typeof v==='number'&&Number.isFinite(v))result[key]=v;}return result;}
 function describe(action){const known={'page_editor_drafts:INSERT':'초안 행 생성','page_editor_drafts:UPDATE':'초안 저장','page_editor_drafts:DELETE':'초안 삭제','page_editor_publications:INSERT':'공개본 생성','page_editor_publications:UPDATE':'공개본 갱신','page_editor_publications:DELETE':'공개본 제거','page_editor_work_items:INSERT':'워크플로 작업 등록','page_editor_work_items:UPDATE':'워크플로 상태 변경','page_editor_work_items:DELETE':'워크플로 작업 삭제'};return known[action]||'기타 작업 ('+String(action).slice(0,160)+')';}
 function batch(data,p,cursor){if(!Array.isArray(data)||data.length>SIZE+1)throw new Error('기록 응답 형식 또는 조회 크기를 확인하세요.');let previous=cursor?BigInt(idText(cursor)):null;const rows=data.map(row=>{if(!row||typeof row.page_key!=='string'||typeof row.action!=='string'||typeof row.happened_at!=='string'||!(row.actor===null||typeof row.actor==='string')||!Number.isFinite(Date.parse(row.happened_at)))throw new Error('기록 응답 형식을 확인하세요.');const id=idText(row.id),number=BigInt(id);if(previous!==null&&number>=previous)throw new Error('기록 순서·중복 ID를 확인하세요.');previous=number;const time=Date.parse(row.happened_at);if((p.page&&row.page_key!==p.page)||(p.actions&&!p.actions.includes(row.action))||(p.system&&row.actor!==null)||(!p.system&&p.actor&&row.actor!==p.actor)||(p.from&&time<Date.parse(p.from))||(p.until&&time>=Date.parse(p.until)))throw new Error('조회 조건과 다른 기록을 받았습니다.');return {...row,id,details:details(row.details)};});const visible=rows.slice(0,SIZE);return {rows:visible,more:rows.length>SIZE,cursor:visible.length?visible[visible.length-1].id:cursor};}
 if(typeof module==='object'&&module.exports){module.exports={SIZE,idText,plan,details,describe,batch};return;}
 const $=id=>document.getElementById(id);if(!$('workspace'))return;const make=(tag,text)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;return node;};
 const card=make('section');card.id='nk-audit-panel';card.className='editor-card';card.style.minWidth='0';const intro=make('p','감사 로그 설치 이후의 DB 변경 기록입니다. 한 작업에서 여러 기록이 생길 수 있으며, 과거 기록을 소급 복원하지 않습니다. 입력 기간은 현재 기기 시간대 기준입니다.');intro.className='muted';card.append(make('h2','작업 기록'),intro);
 const scope=make('select'),group=make('select'),actor=make('input'),system=make('input'),from=make('input'),to=make('input');scope.id='nk-audit-scope';group.id='nk-audit-group';actor.id='nk-audit-actor';system.id='nk-audit-system';from.id='nk-audit-from';to.id='nk-audit-to';system.type='checkbox';from.type=to.type='date';actor.placeholder='비우면 전체 작업자';
 for(const [input,options] of [[scope,[['current','현재 페이지'],['all','전체 페이지']]],[group,[['all','모든 작업'],['draft','초안'],['publication','공개본'],['workflow','검토·예약·링크 상태']]]])for(const [value,text] of options){const option=make('option',text);option.value=value;input.append(option);}
 const filters=make('div');filters.className='nk-audit-filters';
 const actorList=make('datalist');actorList.id='nk-audit-actor-list';actor.setAttribute('list','nk-audit-actor-list');card.append(actorList);
 const actorRow=make('div');actorRow.className='nk-audit-actor-row';
 const actorMe=make('button','내 계정');actorMe.type='button';actorMe.id='nk-audit-actor-me';actorMe.title='현재 로그인한 관리자 UUID 자동 입력';
 actorRow.append(actor,actorMe);
 for(const [name,input] of [['대상 범위',scope],['작업 종류',group],['작업자 UUID',actorRow],['시작일 (포함)',from],['종료일 (포함)',to]]){const label=make('label',name);label.append(input);filters.append(label);}
 const sysLabel=make('label');sysLabel.className='check nk-audit-system-check';sysLabel.append(system,document.createTextNode('사용자 ID 없는 서버·DB 기록만'));filters.append(sysLabel);
 card.append(filters);
 const controls=make('div');controls.className='actions';
 const refresh=make('button','조건 적용·새로고침'),more=make('button','이전 기록 더 보기'),reset=make('button','조건 초기화');refresh.type=more.type=reset.type='button';refresh.id='nk-audit-refresh';more.id='nk-audit-more';reset.id='nk-audit-reset';controls.append(refresh,more,reset);
 const status=make('p','편집 대상 로드 후 기록을 조회합니다.');status.id='nk-audit-status';status.setAttribute('role','status');card.append(controls,status);
 const region=make('div');region.className='nk-audit-table-wrap';region.style.cssText='overflow-x:auto;max-width:100%;min-width:0';region.tabIndex=0;region.setAttribute('role','region');region.setAttribute('aria-label','작업 기록 표');const table=make('table');table.id='nk-audit-table';table.style.cssText='width:100%;min-width:660px';const head=make('thead'),header=make('tr');for(const name of ['시각','페이지','작업','작업자','버전·상태','기록 식별자']){const cell=make('th',name);cell.setAttribute('scope','col');header.append(cell);}head.append(header);const body=make('tbody');table.append(head,body);region.append(table);card.append(region);document.querySelector('.preview-column').append(card);
 let client,current=null,generation=0,loaded=null,cursor=null,hasMore=false,entries=[],attempted=null,dirty=false,debounce;
 const available=()=>!$('workspace').hidden&&!$('save').disabled&&Boolean($('page').value);
 const input=()=>({scope:scope.value,group:group.value,actor:actor.value,system:system.checked,from:from.value,to:to.value});
 const missingTable=error=>/Could not find the table|schema cache|PGRST205|42P01|does not exist/i.test(String(error?.message||'')+' '+String(error?.code||''));
 function db(){if(window.__nkEditorSb)return window.__nkEditorSb;if(client)return client;const key='sb-'+new URL(CONFIG.SUPABASE_URL).hostname.split('.')[0]+'-auth-token';let storage=sessionStorage;try{if(!sessionStorage.getItem(key)&&localStorage.getItem(key))storage=localStorage;}catch(_){}return client=supabase.createClient(CONFIG.SUPABASE_URL,CONFIG.SUPABASE_KEY,{auth:{persistSession:true,storage}});}
 function sync(){refresh.disabled=!available()||Boolean(current);more.disabled=!available()||Boolean(current)||!loaded||!hasMore||dirty;reset.disabled=!available()||Boolean(current);actor.disabled=system.checked;}
 function say(state,text){status.dataset.state=state;status.textContent=text;}
 function clear(){loaded=null;cursor=null;hasMore=false;entries=[];body.replaceChildren();}
 function invalidate(text){generation++;if(current)current.controller.abort();current=null;clear();say('pending',text);sync();}
 function render(){
  const knownActors=new Set();
  body.replaceChildren();
  for(const row of entries){
   if(row.actor)knownActors.add(String(row.actor));
   const tr=make('tr');tr.dataset.logId=row.id;const d=row.details,meta=[d.version!==undefined?'공개·초안 v'+d.version:'',d.draft_version!==undefined?'기준 초안 v'+d.draft_version:'',d.status!==undefined?(statuses[d.status]||d.status):''].filter(Boolean).join(' · ');for(const value of [new Date(row.happened_at).toLocaleString(),row.page_key,describe(row.action),row.actor===null?'서버·DB 작업 (사용자 ID 없음)':String(row.actor),meta,row.id+(d.item_id?' / 작업 '+d.item_id:'')])tr.append(make('td',value));body.append(tr);
  }
  actorList.replaceChildren(...[...knownActors].map(id=>{const op=make('option');op.value=id;return op;}));
 }
 actorMe.addEventListener('click',async()=>{
  try{
   const s=await db().auth.getSession();
   const uid=s?.data?.session?.user?.id||'';
   if(!uid)return;
   system.checked=false;actor.disabled=false;actor.value=uid;
   dirty=true;invalidate('내 계정 필터가 입력되었습니다. 조건 적용을 눌러 주세요.');
  }catch(_){}
 });
 async function read(op,p,before){let query=db().from('page_editor_audit').select('id,page_key,action,actor,happened_at,details');if(p.page)query=query.eq('page_key',p.page);if(p.actions)query=query.in('action',p.actions);if(p.system)query=query.is('actor',null);else if(p.actor)query=query.eq('actor',p.actor);if(p.from)query=query.gte('happened_at',p.from);if(p.until)query=query.lt('happened_at',p.until);if(before)query=query.lt('id',idText(before));query=query.order('id',{ascending:false}).limit(SIZE+1);if(typeof query.abortSignal==='function')query=query.abortSignal(op.controller.signal);
  let listener,expired=false;const timer=setTimeout(()=>{expired=true;op.controller.abort();},10000);try{const aborted=new Promise((_,reject)=>{listener=()=>reject(new Error(expired?'기록 조회 10초 시간 초과':'조회 취소'));op.controller.signal.addEventListener('abort',listener,{once:true});if(op.controller.signal.aborted)listener();});const operation=(async()=>{const check=await db().rpc('page_editor_is_admin');if(check.error)throw check.error;if(check.data!==true)throw new Error('관리자만 작업 기록을 조회할 수 있습니다.');if(op.controller.signal.aborted)throw new Error('조회 취소');const res=await query;if(res.error&&missingTable(res.error)&&window.__nkEditorFallback?.audit)return {data:await window.__nkEditorFallback.audit(db(),p,before,SIZE+1),error:null};return res;})();const result=await Promise.race([operation,aborted]);if(result.error)throw result.error;return batch(result.data,p,before);}finally{clearTimeout(timer);op.controller.signal.removeEventListener('abort',listener);}}
 async function load(append=false){if(!available()||current)return;attempted=$('page').value;let p;try{p=append?loaded:plan(input(),$('page').value);if(!p)throw new Error('조건을 적용한 후 조회하세요.');}catch(error){clear();say('error','작업 기록 조회 실패: '+error.message);sync();return;}if(!append){clear();dirty=false;}const op={controller:new AbortController(),generation,key:$('page').value};current=op;sync();say('loading',append?'이전 기록 조회 중...':'작업 기록 조회 중...');
  try{const result=await read(op,p,append?cursor:null);if(current!==op||generation!==op.generation||$('page').value!==op.key)return;entries=append?[...entries,...result.rows]:result.rows;loaded=p;cursor=result.cursor;hasMore=result.more;render();say('loaded',entries.length?'현재 '+entries.length+'개 표시 · 전체 로그 건수가 아닙니다. 최신 기록은 새로고침으로 확인하세요.':'조회 조건에 맞는 작업 기록이 없습니다.');}catch(error){if(current===op&&generation===op.generation){clear();if(missingTable(error))say('error','작업 기록 DB 미연결: 감사 로그 테이블(page_editor_audit)이 아직 Supabase에 적용되지 않았습니다. 일반 초안 저장·공개 반영은 정상 사용할 수 있습니다.');else say('error','작업 기록 조회 실패: '+error.message+' DB 확장·관리자 권한을 확인하세요.');}}finally{if(current===op){current=null;sync();}}
 }
 refresh.addEventListener('click',()=>load(false));more.addEventListener('click',()=>load(true));
 reset.addEventListener('click',()=>{scope.value='current';group.value='all';actor.value='';system.checked=false;from.value='';to.value='';dirty=false;sync();if(available())load(false);});
 for(const control of [scope,group,actor,system,from,to])control.addEventListener(control===actor?'input':'change',()=>{dirty=true;invalidate('조회 조건이 바뀌었습니다. 조건 적용을 눌러 주세요.');});
 $('page').addEventListener('change',()=>{clearTimeout(debounce);dirty=false;attempted=null;invalidate('편집 대상 변경: 로드 후 기록을 조회합니다.');if(available())load(false);});
 new MutationObserver(()=>{sync();if(available()&&!current&&attempted!==$('page').value)load(false);}).observe($('save'),{attributes:true,attributeFilter:['disabled']});
 function queue(){if(dirty||!available())return;clearTimeout(debounce);debounce=setTimeout(()=>{if(!dirty&&available()&&!current)load(false);},250);}
 new MutationObserver(()=>{if(/^(초안 v\d+ 저장 완료|공개본 v|이전 버전을 초안으로 복구)/.test($('status').textContent))queue();}).observe($('status'),{childList:true,subtree:true,characterData:true});
 document.addEventListener('nk-editor-reviews-changed',queue);const schedule=$('nk-schedule-status');if(schedule)new MutationObserver(()=>{if(/^(예약 등록을 확인했습니다|취소 요청을 처리했습니다)/.test(schedule.textContent))queue();}).observe(schedule,{childList:true,subtree:true,characterData:true});
 window.addEventListener('pagehide',()=>{clearTimeout(debounce);if(current)current.controller.abort();});sync();if(available())load(false);
})();

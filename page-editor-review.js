/* Review decisions apply to stored snapshots, never silently to current input. */
(() => {
 'use strict';
 const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value;
 const same=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
 function permissions(review,userId,draft){const pending=review?.kind==='review'&&review.status==='pending';const self=Boolean(userId)&&review?.created_by===userId;const stale=!draft||String(review?.draft_version)!==String(draft.version)||!same(review?.snapshot,draft.document);return {self,stale,approve:Boolean(pending&&userId&&review.created_by&&(!self||review?.allow_self===true)&&!stale),reject:Boolean(pending&&userId)};}
 if(typeof module==='object'&&module.exports){module.exports={same,permissions};return;}
 const $=id=>document.getElementById(id);if(!$('workspace'))return;
 const make=(tag,text)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;return node;};
 const card=make('section');card.id='nk-review-panel';card.className='editor-card';card.setAttribute('data-view-group','banner body layout');const intro=make('p','검토 대상은 요청 당시 저장본입니다. 다른 관리자가 승인해야 하며, 승인·반려만으로 공개되지는 않습니다. 공개는 기존 공개 반영 버튼에서 진행하세요.');intro.className='muted';card.append(make('h2','검토·승인'),intro);
 const status=make('p','검토 목록 연결 확인 중...');status.id='nk-review-status';status.setAttribute('role','status');status.dataset.state='loading';card.append(status);
 const fallbackNote=make('div','⚠ DB 워크플로 미연결 · 현재 이 브라우저의 로컬 저장소 기반(1인 관리자) 모드로 동작 중입니다.');fallbackNote.id='nk-review-fallback-note';fallbackNote.className='nk-fallback-banner';fallbackNote.hidden=true;card.append(fallbackNote);
 const select=make('select');select.id='nk-review-item';const label=make('label','최근 검토 요청');label.append(select);card.append(label);
 const info=make('p');info.id='nk-review-info';info.className='muted';const gate=make('p');gate.id='nk-review-gate';gate.className='muted';const differences=make('ul');differences.id='nk-review-diff';differences.hidden=true;
 const summaryBox=make('div');summaryBox.id='nk-review-summary';summaryBox.className='nk-snapshot-summary';summaryBox.hidden=true;
 const rawDetails=make('details');rawDetails.className='nk-snapshot-details';rawDetails.hidden=true;rawDetails.append(make('summary','원본 JSON 보기'));
 const snapshot=make('pre');snapshot.id='nk-review-document';snapshot.className='nk-snapshot-box';rawDetails.append(snapshot);
 card.append(info,gate,summaryBox,differences,rawDetails);
 const ackLabel=make('label'),ack=make('input');ackLabel.className='check';ack.type='checkbox';ack.id='nk-review-ack';ackLabel.append(ack,document.createTextNode('선택한 저장본과 변경 내용을 확인했습니다.'));card.append(ackLabel);
 const controls=make('div');controls.className='actions';card.append(controls);document.querySelector('.settings').append(card);
 const names={pending:'검토 대기',approved:'승인됨',rejected:'반려됨',scheduled:'예약에 사용',published:'공개에 사용'};
 let client,busy=false,ready=false,loadedKey='',sequence=0,reviews=[],draft=null,published=null,userId=null;
 const available=()=>!$('workspace').hidden&&!$('save').disabled&&Boolean($('page').value);
 const missingWorkflow=error=>/Could not find the function|schema cache|PGRST202|42883/i.test(String(error?.message||'')+' '+String(error?.code||''));
 function setStatus(state,text){status.dataset.state=state;status.textContent=text;}
 function fillEmptyOption(text){select.replaceChildren();const option=make('option',text);option.value='';option.disabled=true;option.selected=true;select.append(option);}
 function db(){if(window.__nkEditorSb)return window.__nkEditorSb;if(client)return client;const key='sb-'+new URL(CONFIG.SUPABASE_URL).hostname.split('.')[0]+'-auth-token';let storage=sessionStorage;try{if(!sessionStorage.getItem(key)&&localStorage.getItem(key))storage=localStorage;}catch(_){}return client=supabase.createClient(CONFIG.SUPABASE_URL,CONFIG.SUPABASE_KEY,{auth:{persistSession:true,storage}});}
 async function timed(operation){let timer;try{return await Promise.race([operation,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('처리 결과 미확정: 목록을 새로고침한 뒤 확인하세요. 자동 재시도하지 않습니다.')),10000);})]);}finally{clearTimeout(timer);}}
 async function rpc(action,payload){const result=await timed(db().rpc('page_editor_workflow',{p_action:action,p_payload:payload}));if(result.error){if(missingWorkflow(result.error)&&window.__nkEditorFallback?.workflow){fallbackNote.hidden=false;return await window.__nkEditorFallback.workflow(db(),action,payload);}throw result.error;}fallbackNote.hidden=true;return result.data;}
 const selected=()=>reviews.find(row=>row.id===select.value);
 function fillSummary(docObj){
  summaryBox.replaceChildren();
  if(!docObj||typeof docObj!=='object'){summaryBox.hidden=true;return;}
  const h=docObj.hero||{};
  [['제목',docObj.title||'(없음)'],['설명',docObj.description||'(없음)'],['공통 설정',docObj.inherit?'공통 테마 사용':'개별 설정'],['배너 색상',h.background?`배경 ${h.background} · 제목 ${h.titleColor||'-'}`:'기본값'],['버튼',docObj.button?.text?`${docObj.button.text} (${docObj.button.url||'-'})`:'없음']].forEach(([k,v])=>{
   const line=make('div');line.append(make('strong',k),make('span',String(v)));summaryBox.append(line);
  });
  summaryBox.hidden=false;
 }
 function sync(){const active=available()&&!busy;const current=active&&ready&&loadedKey===$('page').value;const p=permissions(selected(),userId,draft);reload.disabled=!active;request.disabled=!current||!userId;approve.disabled=!current||!ack.checked||!p.approve;reject.disabled=!current||!ack.checked||!p.reject;select.disabled=ack.disabled=!current;}
 function show(){const row=selected();differences.replaceChildren();if(!row){info.textContent='최근 반환된 기록에 검토 요청이 없습니다.';snapshot.textContent='';rawDetails.hidden=true;summaryBox.hidden=true;differences.hidden=true;}else{const p=permissions(row,userId,draft);info.textContent=(names[row.status]||row.status)+' · 초안 v'+row.draft_version+' · 요청자 '+row.created_by+' · '+new Date(row.created_at).toLocaleString()+(row.decided_by?' · 결정자 '+row.decided_by:'')+(row.status==='pending'&&p.self?(row.allow_self?' · 1인 관리자 본인 승인 가능':' · 본인 승인 불가'):'')+(row.status==='pending'&&p.stale?' · 서버 초안과 다름: 다시 요청 필요':'');fillSummary(row.snapshot);snapshot.textContent=JSON.stringify(row.snapshot,null,2);rawDetails.hidden=false;differences.hidden=false;const changes=window.NKEditorTools?.changes(published||{},row.snapshot);differences.append(make('li',published?'현재 새 편집기 공개본과의 차이':'새 편집기 공개본 없음: 기존 홈페이지와의 완전한 비교는 아닙니다.'));if(changes)for(const change of changes)differences.append(make('li',change.label+': '+JSON.stringify(change.before??null)+' → '+JSON.stringify(change.after??null)));}
  info.hidden=!info.textContent;
  const matching=draft&&reviews.some(row=>row.status==='approved'&&same(row.snapshot,draft.document));gate.textContent=matching?'조회한 서버 초안과 내용이 같은 미사용 승인본이 있습니다. 현재 입력을 수정하면 새 승인이 필요할 수 있습니다. 최종 공개 검사는 서버에서 수행합니다.':'조회한 서버 초안에 대응하는 미사용 승인본이 없습니다. 승인 요청 또는 현재 저장본을 확인하세요.';gate.hidden=false;sync();}
 async function load(preferred){const key=$('page').value,stamp=sequence;const [state,draftResult,publicationResult,session]=await timed(Promise.all([rpc('state',{page_key:key}),db().from('page_editor_drafts').select('page_key,document,version').eq('page_key',key).maybeSingle(),db().from('page_editor_publications').select('page_key,document').eq('page_key',key).maybeSingle(),db().auth.getSession()]));for(const result of [draftResult,publicationResult,session])if(result.error)throw result.error;if(!state||!Array.isArray(state.items))throw new Error('검토 목록 응답 형식을 확인하세요.');if(stamp!==sequence||key!==$('page').value||!available())return false;
  userId=session.data?.session?.user?.id||null;draft=draftResult.data;published=publicationResult.data?.document||null;const old=preferred||select.value;reviews=(state.items||[]).filter(row=>row.kind==='review'&&row.page_key===key);select.replaceChildren();if(!reviews.length){fillEmptyOption('최근 검토 요청이 없습니다');}else{for(const row of reviews){const option=make('option',(names[row.status]||row.status)+' · v'+row.draft_version+' · '+row.id.slice(0,8));option.value=row.id;select.append(option);}if(reviews.some(row=>row.id===old))select.value=old;}ack.checked=false;loadedKey=key;ready=true;show();return true;
 }
 function notify(key){document.dispatchEvent(new CustomEvent('nk-editor-reviews-changed',{detail:{key}}));const refresh=$('nk-schedule-refresh');if(key===$('page').value&&refresh&&!refresh.disabled)refresh.click();}
 async function run(action){if(busy||!available())return;const key=$('page').value,stamp=sequence;busy=true;sync();try{await action(key,stamp);}catch(error){if(stamp===sequence){ready=false;if(missingWorkflow(error)){fillEmptyOption('워크플로 DB 미연결');setStatus('warn','검토 DB 연결 불가: 워크플로 DB 확장(20261109000000_editor_workflow_suite.sql)이 아직 Supabase에 적용되지 않았습니다. 일반 초안 저장·공개 반영은 정상 사용할 수 있습니다.');}else setStatus('error','검토 작업 실패: '+error.message+' 목록을 다시 조회하세요.');}}finally{busy=false;sync();if(stamp!==sequence&&available())refreshPage();}}
 function button(id,text,action){const node=make('button',text);node.type='button';node.id=id;node.addEventListener('click',()=>run(action));controls.append(node);return node;}
 const reload=button('nk-review-refresh','목록·서버 초안 새로고침',async(key,stamp)=>{ready=false;if(await load()&&stamp===sequence)setStatus('ok','최근 검토 기록을 조회했습니다. 결정 전 저장본 내용을 확인하세요.');});
 const request=button('nk-review-request','초안 저장 후 검토 요청',async(key,stamp)=>{
  $('save').click();let version;const deadline=Date.now()+10000;
  while(Date.now()<deadline){if(stamp!==sequence||key!==$('page').value)throw new Error('편집 대상이 바뀌었습니다.');const text=$('status').textContent;if(/^저장 실패:/.test(text))throw new Error(text);const match=text.match(/^초안 v(\d+) 저장 완료/);if(!$('save').disabled&&match){version=Number(match[1]);break;}await new Promise(resolve=>setTimeout(resolve,25));}
  if(version===undefined)throw new Error('저장 결과를 확인하지 못했습니다.');const result=await rpc('request',{page_key:key,version});if(!result||typeof result.id!=='string'||!result.id)throw new Error('검토 요청 ID를 확인하지 못했습니다. 목록을 조회하세요.');if(stamp!==sequence)return;if(await load(result.id)){setStatus('ok','저장본 v'+version+'의 검토를 요청했습니다. 다른 관리자의 승인을 기다리세요.');notify(key);}
 });
 async function decide(approveValue,key,stamp){const row=selected(),p=permissions(row,userId,draft);if(!row||row.page_key!==key||!ack.checked||!(approveValue?p.approve:p.reject))throw new Error('검토 대상·권한·저장본을 다시 확인하세요.');if(!confirm('초안 v'+row.draft_version+' (요청자 '+row.created_by+')을 '+(approveValue?'승인':'반려')+'할까요? 공개본은 바뀌지 않습니다.'))return;const result=await rpc('decide',{id:row.id,approve:approveValue});if(result?.ok!==true)throw new Error('검토 결과를 확인하지 못했습니다. 목록을 조회하세요.');if(stamp!==sequence)return;if(await load(row.id)){setStatus('ok',approveValue?'선택한 저장본을 승인했습니다. 아직 공개하지 않았습니다.':'선택한 검토 요청을 반려했습니다. 공개본은 그대로입니다.');notify(key);}}
 const approve=button('nk-review-approve','선택 저장본 승인',(key,stamp)=>decide(true,key,stamp));
 const reject=button('nk-review-reject','선택 요청 반려',(key,stamp)=>decide(false,key,stamp));
 select.addEventListener('change',()=>{ack.checked=false;show();});ack.addEventListener('change',sync);
 async function refreshPage(){sequence++;ready=false;loadedKey='';reviews=[];draft=null;fillEmptyOption('목록 조회 전');ack.checked=false;info.textContent='';info.hidden=true;snapshot.textContent='';snapshot.hidden=true;differences.replaceChildren();differences.hidden=true;gate.textContent='';gate.hidden=true;sync();if(!available()||busy)return;const stamp=sequence;busy=true;setStatus('loading','검토 목록 연결 확인 중...');sync();try{if(await load()&&stamp===sequence)setStatus('ok','검토할 저장본을 선택하세요. 서버가 반환한 최근 작업 기록 범위입니다.');}catch(error){if(stamp===sequence){ready=false;fillEmptyOption(missingWorkflow(error)?'워크플로 DB 미연결':'조회 불가');if(missingWorkflow(error))setStatus('warn','검토 DB 연결 불가: 워크플로 DB 확장(20261109000000_editor_workflow_suite.sql)이 아직 Supabase에 적용되지 않았습니다. 일반 초안 저장·공개 반영은 정상 사용할 수 있습니다.');else setStatus('error','검토 DB 연결 불가: '+error.message);}}finally{busy=false;sync();if(stamp!==sequence&&available())refreshPage();}}
 $('page').addEventListener('change',refreshPage);new MutationObserver(()=>{sync();if(available()&&!busy&&loadedKey!==$('page').value)refreshPage();}).observe($('save'),{attributes:true,attributeFilter:['disabled']});
 new MutationObserver(()=>{if(available()&&!busy&&/^(공개본 v|공개 처리 실패:|이전 버전을 초안으로 복구)/.test($('status').textContent))refreshPage();}).observe($('status'),{childList:true,subtree:true,characterData:true});
 for(const id of ['nk-schedule-request','nk-schedule-approve'])if($(id))$(id).hidden=true;
 sync();if(available())refreshPage();
})();

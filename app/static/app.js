import {mountHostFlow,jumpManagement} from './host_flow.js';
import {mountPublishingAssist} from './publishing.js';
import {mountJourneyActions} from './journey.js';
import {createEventTools} from './event_tools.js';
import {createEngagement} from './engagement.js';
import {createInterface} from './interface.js';
import {createAuthProtection} from './auth_guard.js';
import {createSessions} from './sessions.js';
import {createEmail} from './email.js';
import {createRecovery} from './recovery.js';
import {createSecurity} from './security.js';
import {createProfile} from './profile.js';
import {createWorkspace} from './workspace.js';
import { createDiscovery, icon } from './discovery.js';
import { draftPanel, mountDraftAssistant } from './drafting.js';
import { createInbox } from './inbox.js';
const $ = (s, root = document) => root.querySelector(s);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const state = {user:null, categories:[], view:'explore', category:'', urgency:'', q:'', date:'', from:'', to:'', min_remaining:'', open:true, sort:'time',origin:null,radius:'',include_online:true};
const icons = {'運動健身':'🏸','學習共創':'✎','戶外探索':'⛰','遊戲娛樂':'♟','生活休閒':'☕','其他':'✦'};
const urgency = {urgent:'即時揪團',soon:'近期活動',long:'長期夥伴'};
const statusText = {PENDING:'等待審核',ACCEPTED:'申請通過',REJECTED:'已婉拒',ACTIVE:'參與中',LEFT:'已退出',REMOVED:'已移除',OPEN:'招募中',CLOSED:'停止招募',COMPLETED:'活動完成'};
const date = value => new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',month:'numeric',day:'numeric',weekday:'short',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(value));
const localDate = value => {const d=new Date(value);return new Date(d.getTime()+8*3600000).toISOString().slice(0,16)};
let toastTimer;
let navigationRequested=false;

async function api(path, method='GET', data) {
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),20000);
  try{
    let response;
    try{response=await fetch('/api'+path,{method,signal:controller.signal,headers:{'Content-Type':'application/json','X-JoinNow':'1'},...(data===undefined?{}:{body:JSON.stringify(data)})});}
    catch(error){throw new Error(error.name==='AbortError'?'連線等候較久，請稍後再試。若剛送出操作，請先重新整理確認結果。':'目前無法連線，請檢查網路後重試。');}
    let result;try{result=await response.json();}catch{throw new Error('服務暫時無法回應，請稍後再試。');}
    if(!response.ok){const error=new Error(result.error||'操作失敗');error.status=response.status;error.code=result.code;error.scope=result.scope;error.retryAfter=Math.min(86400,Math.max(0,Number(result.retry_after??response.headers.get('Retry-After'))||0));throw error;}
    return result;
  }finally{clearTimeout(timeout);}
}
function toast(message){$('#toast').textContent=message;$('#toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').classList.remove('show'),4000)}
function empty(title, message){return `<div class="empty"><b>${esc(title)}</b>${esc(message)}</div>`}
const interfaceUI=createInterface({esc,icon,toast});
function modal(title,body){return interfaceUI.modal(title,body);}
function field(label, name, type='text', value='', extra=''){return `<label class="field ${extra}">${label}<input type="${type}" name="${name}" value="${esc(value)}" required></label>`}
function options(values, selected='', label='全部'){return `${label===null?'':`<option value="">${label}</option>`}`+values.map(v=>`<option value="${esc(v)}" ${selected===v?'selected':''}>${esc(v)}</option>`).join('')}
function bindDetails(root=document){root.querySelectorAll('[data-detail]').forEach(el=>el.onclick=()=>detail(Number(el.dataset.detail)).catch(e=>toast(e.message)));engagementUI.bindFavorites(root);}
function submit(form,callback){form.onsubmit=async event=>{
  event.preventDefault();if(form.dataset.submitting==='true')return;
  const data=Object.fromEntries(new FormData(form)),button=form.querySelector('[type=submit]'),label=button.innerHTML,error=$('.form-error',form);
  const controls=[...form.querySelectorAll('input,select,textarea,button')].map(el=>[el,el.disabled]);
  form.dataset.submitting='true';form.setAttribute('aria-busy','true');error.textContent='';
  button.setAttribute('aria-busy','true');button.textContent=form.id==='activity-form'?'正在儲存…':'正在送出…';controls.forEach(([el])=>el.disabled=true);
  try{await callback(data);}catch(e){if(form.isConnected){error.textContent=e.message;error.tabIndex=-1;error.focus({preventScroll:true});error.scrollIntoView({block:'nearest',behavior:'smooth'});}}
  finally{delete form.dataset.submitting;form.removeAttribute('aria-busy');if(form.isConnected){controls.forEach(([el,disabled])=>el.disabled=disabled);button.removeAttribute('aria-busy');button.innerHTML=label;}}
};}
async function refreshAccount(){const result=await api('/me');state.user=result.user;state.categories=result.categories;$('#account').innerHTML=state.user?`<button id="profile-button" class="btn text"><span class="avatar">${esc(state.user.name[0])}</span><span class="account-name">${esc(state.user.name)}</span></button><button id="logout-button" class="btn text">登出</button>`:`<button id="login-button" class="btn text">登入</button><button id="register-button" class="btn primary">加入 JoinNow ↗</button>`;if(state.user){$('#profile-button').onclick=profile;$('#logout-button').onclick=async()=>{if(!await profileUI.canLeave()||!await securityUI.canLeave()||!await recoveryUI.canLeave()||!await emailUI.canLeave()||!await sessionsUI.canLeave())return;try{await api('/logout','POST',{});await refreshAccount();await navigate('explore');toast('已登出')}catch(e){toast(e.message)}};await refreshUnread()}else{$('#login-button').onclick=()=>auth();$('#register-button').onclick=()=>auth(true);$('#unread').textContent=''}}
let unreadRequest=false;
async function refreshUnread(){
  if(!state.user||unreadRequest)return;
  const memberId=state.user.id;unreadRequest=true;
  try{const result=await api('/notifications/summary');if(state.user?.id!==memberId)return;$('#unread').textContent=result.unread>99?'99+':result.unread||'';$('#unread').setAttribute('aria-label',result.unread+' 則未讀通知');inboxUI?.notice(result);}
  finally{unreadRequest=false;}
}
async function auth(register=false,intent=null){if(authProtection.busy())return;if(!await recoveryUI.canLeave()||!await emailUI.canLeave()||!await sessionsUI.canLeave())return;sessionsUI.resetState();emailUI.resetState();recoveryUI.resetState();authProtection.dispose();modal(register?'加入，一起讓想法成行':'歡迎回來',`<p class="help">${intent?.favorite?'登入後會回到剛才的活動，接著就能收藏。':intent?.activityId?'登入後會回到剛才的活動，保留留言；確認送出後才會申請。':register?'建立帳號，找到你的下一個夥伴。':'登入後即可發布需求、申請活動與管理夥伴。'}</p><form id="auth-form"><div class="form-grid">${register?field('怎麼稱呼你','name','text','','wide'):''}${field('電子郵件','email','email','','wide')}<div class="field wide"><label for="auth-password">密碼（至少 8 字元）</label><div class="security-password"><input id="auth-password" name="password" type="password" required><button type="button" class="security-reveal" id="auth-reveal" aria-label="顯示密碼" aria-pressed="false">顯示</button></div></div></div><p class="form-error" role="alert"></p>${register?'':'<button type="button" class="text-link auth-forgot" id="forgot-password">忘記密碼？</button>'}<div class="form-actions"><button type="button" class="btn text" id="switch-auth">${register?'已有帳號？登入':'還沒有帳號？註冊'}</button><button class="btn primary" type="submit">${register?'建立帳號':'登入'} ↗</button></div></form>`);$('#auth-form [name=password]').minLength=8;$('#auth-form [name=password]').maxLength=128;$('#auth-form [name=password]').autocomplete=register?'new-password':'current-password';$('#auth-form [name=email]').autocomplete='username';$('#auth-form [name=email]').maxLength=200;if(register){$('#auth-form [name=name]').maxLength=40;$('#auth-form [name=name]').autocomplete='nickname';}$('#auth-reveal').onclick=()=>{const input=$('#auth-password'),show=input.type==='password';input.type=show?'text':'password';$('#auth-reveal').textContent=show?'隱藏':'顯示';$('#auth-reveal').setAttribute('aria-pressed',String(show));$('#auth-reveal').setAttribute('aria-label',show?'隱藏密碼':'顯示密碼');};if(!register)$('#forgot-password').onclick=()=>recoveryUI.forgot($('#auth-form [name=email]').value);$('#switch-auth').onclick=()=>auth(!register,intent);authProtection.mount($('#auth-form'),register,async data=>{await api(register?'/register':'/login','POST',data);$('#dialog').close();await refreshAccount();if(intent?.activityId){await navigate(state.view);await detail(intent.activityId);const message=document.querySelector(intent.waitlist?'#waitlist-message':'#apply-form [name=message]');if(message&&intent.message){message.value=intent.message;message.closest('details')?.setAttribute('open','');}(intent.favorite?document.querySelector('#detail-collection [data-favorite]'):document.querySelector('#detail-next'))?.focus();toast(intent.favorite?'已回到原活動，可繼續收藏。':'已回到原活動，請選擇要繼續的操作。');}else{await navigate(register?'email':state.view);toast('歡迎，'+state.user.name)}})}
async function navigate(view,{workspaceTab}={}){
  navigationRequested=true;if(['profile','security','email','sessions'].includes(view)&&state.view===view)return;
  if(!await profileUI.canLeave()||!await securityUI.canLeave()||!await recoveryUI.canLeave()||!await emailUI.canLeave()||!await sessionsUI.canLeave())return;
  const changed=state.view!==view;state.view=view;
  document.querySelectorAll('[data-view]').forEach(button=>{const active=button.dataset.view===view;button.classList.toggle('active',active);if(active)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');});
  const titles={dashboard:'我的活動',notifications:'通知中心',profile:'個人資料與偏好',security:'帳號安全',email:'信箱驗證與變更',sessions:'登入紀錄與裝置'};
  if(view==='explore')return explore();
  if(!state.user){
    $('#main').innerHTML=`<section class="wrap page access-page"><div class="eyebrow">YOUR PLANS, YOUR SPACE</div><h1>${titles[view]||'你的個人空間'}</h1><div class="access-layout"><div class="access-story"><span class="state-symbol" aria-hidden="true">${icon('compass')}</span><h2>每個好計畫，<br>都值得好好接續。</h2><p>登入後，查看活動進度、接收夥伴的回音，<br>把下一次相約，安心放在這裡。</p></div><div class="access-content"><span class="badge">專屬於你的空間</span><h2>登入，接回你的下一個一起。</h2><p>活動紀錄與通知只會顯示給你。<br>還沒有帳號，也可以從登入視窗切換註冊。</p><div class="form-actions"><button type="button" id="page-login" class="btn primary">登入 JoinNow ${icon('arrow')}</button><button type="button" id="page-explore" class="btn text">先探索活動</button></div></div></div></section>`;
    $('#page-login').onclick=()=>auth();$('#page-explore').onclick=()=>navigate('explore');return;
  }
  if(changed)interfaceUI.pending(titles[view]||'你的好計畫');
  if(view==='sessions')await sessionsUI.show();else if(view==='email')await emailUI.show();else if(view==='profile')await profileUI.show();else if(view==='security')await securityUI.show();else if(view==='dashboard')await workspaceUI.show(workspaceTab);else await notifications();
  if(changed&&state.view===view&&!$('#dialog').open){const heading=$('#main h1');if(heading){heading.tabIndex=-1;heading.focus({preventScroll:true});}}
}
let discovery;
function card(a,index){return discovery.card(a,index);}
async function explore(){return discovery.explore();}
async function loadCards(){return discovery.loadCards();}
async function detail(id,{section=null}={}){const ticket=modal('活動詳情',`<div class="detail-loading" role="status"><span class="state-symbol" aria-hidden="true">${icon('compass')}</span><h3>正在接上這個好計畫…</h3><p>活動資訊與夥伴的進度，馬上就好。</p></div>`);let a;try{a=await api('/activities/'+id+discovery.originQuery());}catch(error){if(interfaceUI.isCurrent(ticket)){modal('暫時無法開啟活動',`<div class="detail-loading"><h3>這個計畫，稍後再接續。</h3><p role="alert">${esc(error.message)}</p><button type="button" class="btn primary" id="detail-retry">重新載入 ${icon('arrow')}</button></div>`);$('#detail-retry').onclick=()=>detail(id);}return;}if(!interfaceUI.isCurrent(ticket))return;const host=state.user?.id===a.host_id;const pending=a.my_applications.some(j=>j.status==='PENDING');modal('活動詳情',`<span class="badge ${a.urgency}">${urgency[a.urgency]}</span> <span class="badge neutral">${statusText[a.status]}${a.remaining===0?' · 額滿':''}</span><h2 class="detail-title">${esc(a.title)}</h2><p class="help">${icons[a.category]} ${esc(a.category)} · 由 ${esc(a.host_name)} 發起</p><div class="detail-meta"><span>◷ ${esc(date(a.start))}<br>至 ${esc(date(a.end))}</span><span>⌖ ${esc(a.location)}<br><small>${esc(discovery.distanceLabel(a))}</small></span><span>♧ ${a.confirmed} / ${a.capacity} 人（含發起人）</span><span>申請截止：${esc(date(a.deadline))}</span></div><div class="detail-section"><h3>關於這場活動</h3><p>${esc(a.description)}</p><h3>參與條件</h3><p>${esc(a.conditions||'沒有額外條件，帶著好心情來吧。')}</p><h3>一起出發的夥伴</h3>${a.members.map(m=>`<span class="member-chip">${esc(m.name)}${m.role==='HOST'?' · 發起人':''}</span>`).join('')}</div><div id="detail-actions"></div><div id="management"></div>`);
  const actions=$('#detail-actions');
  if(host){actions.innerHTML=`<div class="form-actions"><button class="btn" id="edit-activity" ${a.status==='COMPLETED'?'disabled':''}>編輯活動</button><button class="btn" id="toggle-status" ${a.status==='COMPLETED'?'disabled':''}>${a.status==='OPEN'?'關閉招募':'恢復招募'}</button><button class="btn outline" id="complete" ${a.status==='COMPLETED'?'disabled':''}>完成活動</button></div>`;$('#edit-activity').onclick=()=>activityForm(a);$('#toggle-status').onclick=()=>changeActivity(a.id,{status:a.status==='OPEN'?'CLOSED':'OPEN'},$('#toggle-status'));$('#complete').onclick=async()=>{if(await interfaceUI.confirm({title:'讓這個好計畫，好好完成。',message:'確認完成後會保留參與紀錄，活動將無法再修改。請先確認夥伴的參與與審核都已整理好。',confirmLabel:'確認完成活動',cancelLabel:'回到活動'}))changeActivity(a.id,{status:'COMPLETED'},$('#complete'))};renderManagement(a)}
  else if(a.my_participation){actions.innerHTML=`<p class="badge">你已加入這場活動</p><button class="btn danger" id="leave" ${a.status==='COMPLETED'?'disabled':''}>退出活動</button>`;$('#leave').onclick=async()=>{if(await interfaceUI.confirm({title:'這次先不參加了嗎？',message:'退出後會釋出名額，參與歷程仍會保留。之後若還有名額，可以重新提出申請。',confirmLabel:'確認退出活動',cancelLabel:'繼續參加',danger:true}))mutate(`/participations/${a.my_participation.id}/leave`,{},()=>detail(id),$('#leave'))}}
  else if(pending)actions.innerHTML='<div class="sidebox">申請已送出，等待發起人審核。待審申請不占正式名額。</div>';
  else if(a.joinable){actions.innerHTML='<form id="apply-form"><p class="help">送出後由發起人審核，核准後才算正式加入。</p><details class="optional-message"><summary>向發起人打聲招呼（選填）</summary><label class="field"><span class="sr-only">申請留言</span><textarea name="message" maxlength="1000" placeholder="分享一下你的經驗，或想參加的原因…"></textarea></label></details><p class="form-error" role="alert"></p><div class="form-actions"><button class="btn primary" type="submit">申請加入 ↗</button></div></form>';submit($('#apply-form'),async data=>{if(!state.user){auth(false,{activityId:id,message:data.message});return}await api(`/activities/${id}/apply`,'POST',data);await detail(id);toast('申請已送出，等待發起人確認')})}
  else actions.innerHTML='<p class="help">此活動已額滿、逾期或停止招募，目前無法申請。</p>';
  if(a.status==='OPEN'&&!a.joinable&&a.remaining>0){$('.dialog-body > .badge.neutral').textContent='已截止招募';}
  if(host&&!a.joinable&&a.applications.some(j=>j.status==='PENDING')){
    $('#management').insertAdjacentHTML('afterbegin','<p class="help">此活動已額滿、截止或停止招募，暫時無法核准。待審申請仍保留，你可以查看內容或婉拒。</p>');
    document.querySelectorAll('[data-decision="ACCEPTED"]').forEach(b=>{b.disabled=true;});
  }
  engagementUI.mountDetail(a,host);
  eventsUI.mountDetail(a,host);
  mountJourneyActions({a,host,esc,icon});
  if(host){mountHostFlow({a,esc,icon});if(section)jumpManagement(section);}
}
function renderManagement(a){$('#management').innerHTML=`<section class="detail-section" id="host-applications"><h3>申請審核</h3>${a.applications.length?a.applications.map(j=>`<div class="review-row"><p><b>${esc(j.name)}</b> · ${statusText[j.status]}<br>${esc(j.message||'尚未留下訊息')}</p>${j.status==='PENDING'?`<button class="btn" data-review="${j.id}" data-decision="REJECTED">婉拒</button><button class="btn primary" data-review="${j.id}" data-decision="ACCEPTED">核准</button>`:''}</div>`).join(''):'<p class="help">還沒有加入申請。</p>'}</section><section class="detail-section" id="host-members"><h3>成員與歷程</h3>${a.participations.map(p=>`<div class="review-row"><p>${esc(p.name)} · ${p.role==='HOST'?'發起人':statusText[p.status]}</p>${p.role!=='HOST'&&p.status==='ACTIVE'&&a.status!=='COMPLETED'?`<button class="btn danger" data-remove="${p.id}">移除成員</button>`:''}</div>`).join('')}</section>`;document.querySelectorAll('[data-review]').forEach(b=>b.onclick=async()=>{if(b.dataset.decision==='REJECTED'&&!await interfaceUI.confirm({title:'這次先婉拒申請嗎？',message:'這筆申請會標示為未通過，並通知申請的夥伴。請先確認這是你要做的決定。',confirmLabel:'確認婉拒',cancelLabel:'回到申請',danger:true}))return;mutate(`/applications/${b.dataset.review}/review`,{decision:b.dataset.decision},()=>detail(a.id,{section:'applications'}),b);});document.querySelectorAll('[data-remove]').forEach(b=>b.onclick=async()=>{if(await interfaceUI.confirm({title:'確認調整這次的成員？',message:'移除後會釋出名額，這位夥伴的參與歷程仍會保留。請先確認這是你要做的調整。',confirmLabel:'確認移除成員',cancelLabel:'先保留成員',danger:true}))mutate(`/participations/${b.dataset.remove}/leave`,{},()=>detail(a.id,{section:'members'}),b)})}
const pendingActions=new Set();
async function runAction(key,button,operation){
  if(pendingActions.has(key))return;pendingActions.add(key);
  if(button){button.disabled=true;button.setAttribute('aria-busy','true');}
  try{await operation();}catch(e){toast(e.message);}
  finally{pendingActions.delete(key);if(button?.isConnected){button.disabled=false;button.removeAttribute('aria-busy');}}
}
async function mutate(path,data,after,button=null){return runAction(path+JSON.stringify(data),button,async()=>{await api(path,'POST',data);await after();await refreshUnread();if(state.view==='dashboard')await dashboard();toast('已更新');});}
async function changeActivity(id,data,button=null){return runAction('activity:'+id+JSON.stringify(data),button,async()=>{await api('/activities/'+id,'PATCH',data);await detail(id);toast('活動已更新');if(state.view==='explore')await loadCards();else if(state.view==='dashboard')await dashboard();});}

function activityForm(a=null,{copy=false}={}) {
  const editing=!!a&&!copy;let submissionSignature='',submissionKey='';
  if(!state.user){auth();return;}
  const start=localDate(Date.now()+86400000),end=localDate(Date.now()+93600000),deadline=localDate(Date.now()+82800000);
  modal(editing?'編輯這場活動':copy?'把好計畫，再相約一次':'讓想法，開始成行',`<p class="dialog-lead">說說你的計畫，讓剛好有空的夥伴找到你。</p>${a?'':`<details class="publish-assistant"><summary>用一句話協助填寫 ${icon('spark')}<small>選用</small></summary>${draftPanel()}</details>`}<p class="help">名額包含發起人，時間皆為臺北時間。</p>${copy?`<div class="copy-notice">從「${esc(a.title)}」保留內容。日期已清空，請重新確認新日期、集合地點與總名額。原成員、申請、候補及出席紀錄都不會帶入。</div>`:''}${editing&&a.series?'<p class="help">這次只修改目前這一場，其他系列場次不受影響。</p>':''}<form id="activity-form"><div class="form-grid"><h3 class="form-section-heading wide"><span>01</span>先說說，你的計畫。</h3>
    ${field('活動名稱','title','text',a?.title||'','wide')}
    <label class="field">活動類型<select name="category" required>${options(state.categories,a?.category||state.categories[0],null)}</select></label>
    <label class="field">需求時程<select name="urgency">${Object.entries(urgency).map(([k,v])=>`<option value="${k}" ${(a?.urgency||'soon')===k?'selected':''}>${v}</option>`).join('')}</select></label>
    <h3 class="form-section-heading wide"><span>02</span>留一段時間，一起成行。</h3>
    ${field('開始時間','start','datetime-local',a?(copy?'':localDate(a.start)):start)}${field('結束時間','end','datetime-local',a?(copy?'':localDate(a.end)):end)}
    ${field('申請截止','deadline','datetime-local',a?(copy?'':localDate(a.deadline)):deadline)}${field('總名額（含你自己）','capacity','number',a?.capacity||4)}
    ${editing?'':`<fieldset class="series-fields wide"><legend>這次是一場，還是一段持續的相約？</legend><label class="field">發布方式<select name="publish_mode"><option value="single">單場活動</option><option value="series">系列活動</option></select></label><div class="series-settings" id="series-settings" hidden><label class="field">重複間隔<select name="series_interval"><option value="1">每週一次</option><option value="2">每兩週一次</option><option value="4">每四週一次</option></select></label><label class="field">總場次（含第一場）<input type="number" name="series_count" min="2" max="12" step="1" value="3"></label><div class="series-preview" id="series-preview" role="status"></div><p class="series-preview-note wide">每場各自招募與報到，不會自動帶入任何成員。第一場時間變更後，下方預覽會一起更新。</p></div></fieldset>`}
    <h3 class="form-section-heading wide"><span>03</span>在這裡，找到彼此。</h3>
    ${field('集合地點／線上平台','location','text',a?.location||'','wide')}
    <label class="check wide online-check"><input type="checkbox" name="is_online" ${a?.is_online?'checked':''}>這是線上活動，不需要集合座標</label>
    <fieldset class="coordinate-fields wide" id="activity-coordinates"><legend>集合座標 <span>讓附近的夥伴找到你</span></legend>
      <label class="field">使用區域參考點<select id="activity-place"><option value="">手動輸入／暫不提供</option>${discovery.places().map(p=>`<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></label>
      <div class="form-grid"><label class="field">緯度<input type="number" step="any" min="-90" max="90" name="latitude" value="${esc(a?.latitude??'')}" placeholder="24.1795"></label><label class="field">經度<input type="number" step="any" min="-180" max="180" name="longitude" value="${esc(a?.longitude??'')}" placeholder="120.6497"></label></div>
      <p class="help">可不填；未提供座標的實體活動不會出現在距離範圍內。區域參考點為概略中心，請在說明提供實際集合方式。</p>
    </fieldset>
    <h3 class="form-section-heading wide"><span>04</span>讓夥伴，更認識這次相約。</h3>
    <label class="field wide">活動說明<textarea name="description" maxlength="4000" required>${esc(a?.description||'')}</textarea></label>
    <label class="field wide">其他條件（選填）<textarea name="conditions" maxlength="2000">${esc(a?.conditions||'')}</textarea></label>
  </div>${copy?'<label class="check copy-confirm"><input type="checkbox" name="copy_confirmed" required>我已確認新活動的日期、集合地點與名額，並了解不會帶入原成員。</label>':''}<p class="form-error" role="alert"></p><div class="form-actions activity-actions"><span class="activity-save-note">${editing?'修改後記得儲存':'確認內容後，再讓計畫出發'}</span><button type="button" class="btn text" id="activity-cancel">${editing?'取消編輯':'先不發布'}</button><button class="btn primary" type="submit">${editing?'儲存變更':'發布需求'} ${icon('arrow')}</button></div></form>`);
  const form=$('#activity-form');interfaceUI.protect(form,{title:editing?'活動修改尚未儲存':'這個計畫還沒有發布',message:editing?'這次修改還沒有儲存。離開後會回到原本的活動內容。':'剛才填寫的內容還沒有發布。先留在這裡，把好計畫補完整吧。'});$('#activity-cancel').onclick=()=>interfaceUI.requestClose();form.elements.capacity.min=2;form.elements.capacity.max=500;
  if(!editing){
    const preview=()=>{const series=form.elements.publish_mode.value==='series',settings=$('#series-settings');settings.hidden=!series;form.elements.series_interval.disabled=!series;form.elements.series_count.disabled=!series;form.elements.series_count.required=series;if(!series)return;const count=Number(form.elements.series_count.value),weeks=Number(form.elements.series_interval.value),parse=value=>new Date(value+(value.length===16?':00':'')+'+08:00').getTime(),start=parse(form.elements.start.value),end=parse(form.elements.end.value),deadline=parse(form.elements.deadline.value);if(![start,end,deadline].every(Number.isFinite)||!Number.isInteger(count)||count<2||count>12){$('#series-preview').innerHTML='<p class="help">填好第一場的開始、結束、截止時間與 2～12 場次數，這裡會列出完整日期。</p>';return;}const offset=weeks*7*86400000,range=(from,to)=>{const first=new Date(from).toISOString(),last=new Date(to).toISOString(),day=v=>new Date(new Date(v).getTime()+8*3600000).toISOString().slice(0,10);return day(first)===day(last)?date(first)+' – '+new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(last)):date(first)+' → '+date(last);};$('#series-preview').innerHTML=`<ol>${Array.from({length:count},(_,i)=>`<li><b>${String(i+1).padStart(2,'0')}</b><div>${esc(range(start+i*offset,end+i*offset))}<small>申請截止：${esc(date(new Date(deadline+i*offset).toISOString()))}</small></div></li>`).join('')}</ol>`;};
    for(const key of ['publish_mode','series_interval','series_count','start','end','deadline'])form.elements[key].addEventListener('input',preview);preview();
  }
  mountPublishingAssist({form,editing,localDate});
  const online=()=>{$('#activity-coordinates').disabled=form.elements.is_online.checked;$('#activity-coordinates').classList.toggle('disabled',form.elements.is_online.checked);};
  form.elements.is_online.onchange=online;online();
  if(!a)mountDraftAssistant({form,api,esc,localDate,online});
  $('#activity-place').onchange=e=>{const p=discovery.places().find(p=>p.id===e.target.value);if(p){form.elements.latitude.value=p.latitude;form.elements.longitude.value=p.longitude;if(!form.elements.location.value)form.elements.location.value=p.name;}};
  submit(form,async data=>{
    data.capacity=Number(data.capacity);data.is_online=form.elements.is_online.checked;
    if(!data.is_online&&Boolean(data.latitude)!==Boolean(data.longitude))throw new Error('請同時提供緯度與經度，或將兩者留空。');
    for(const key of ['latitude','longitude'])data[key]=data.is_online||data[key]===''?null:Number(data[key]);
    for(const k of ['start','end','deadline'])data[k]+=':00+08:00';
    const series=!editing&&form.elements.publish_mode.value==='series';
    if(copy)data.copy_confirmed=form.elements.copy_confirmed.checked;
    if(series){data.series={count:Number(form.elements.series_count.value),interval_weeks:Number(form.elements.series_interval.value)};if(copy)data.copy_source=a.id;const signature=JSON.stringify(data);if(signature!==submissionSignature){submissionSignature=signature;submissionKey=crypto.randomUUID();}data.request_id=submissionKey;}
    const result=await api(series?'/activity-series':copy?`/activities/${a.id}/copy`:'/activities'+(editing?'/'+a.id:''),editing?'PATCH':'POST',data);
    await detail(result.id);if(state.view==='explore')await loadCards();else if(state.view==='dashboard')await dashboard();toast(editing?'變更已儲存':series?`已發布 ${result.series_count} 場系列活動，每場可獨立管理。`:'活動已發布，邀請夥伴一起出發！');
  });
}
async function dashboard(){return workspaceUI.show();}
async function notifications(){return inboxUI.show();}
function profile(){return navigate('profile');}

discovery=createDiscovery({state,api,esc,date,modal,toast,empty,bindDetails,activityForm,auth,profile});
const authProtection=createAuthProtection();
const sessionsUI=createSessions({state,api,esc,navigate,auth,modal,refreshAccount,toast});
const emailUI=createEmail({state,api,esc,navigate,auth,modal,refreshAccount,toast,clearAuthCooldowns:()=>authProtection.clearCredentials()});
const recoveryUI=createRecovery({state,api,esc,modal,auth,navigate,refreshAccount,toast,clearAuthCooldowns:()=>authProtection.clearCredentials()});
const securityUI=createSecurity({state,api,esc,navigate,toast,modal,recover:async()=>{if(await securityUI.canLeave())await recoveryUI.forgot(state.user?.email||'');}});
const profileUI=createProfile({state,api,esc,localDate,refreshAccount,navigate,toast,modal,notificationSettings:async()=>{await navigate('notifications');if(state.view==='notifications')await inboxUI.preferences();}});
const workspaceUI=createWorkspace({state,api,esc,date,detail,activityForm,navigate,toast,showFollows:()=>engagementUI.follows(),downloadCalendar:(id,button)=>engagementUI.downloadCalendar(id,button),bindFavorites:root=>engagementUI.bindFavorites(root),showScanner:id=>eventsUI.scannerFor(id),showTicket:id=>eventsUI.ticketFor(id)});
const engagementUI=createEngagement({state,api,esc,date,modal,isCurrent:interfaceUI.isCurrent,protect:interfaceUI.protect,onDispose:interfaceUI.onDispose,toast,detail,auth,runAction,confirm:interfaceUI.confirm,refreshUnread,showFavorites:async()=>{document.querySelector('#dialog').close();await navigate('dashboard',{workspaceTab:'favorites'});},refreshWorkspace:favoriteId=>state.view==='dashboard'?workspaceUI.show(undefined,favoriteId):Promise.resolve()});
const eventsUI=createEventTools({state,api,esc,date,modal,isCurrent:interfaceUI.isCurrent,onDispose:interfaceUI.onDispose,toast,detail,activityForm,refreshUnread});
const inboxUI=createInbox({state,api,esc,date,modal,toast,detail,refreshUnread,protect:interfaceUI.protect});
const pollUnread=()=>{if(state.user&&!document.hidden)refreshUnread().catch(()=>inboxUI.disconnected());};
setInterval(pollUnread,30000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)pollUnread();});
// Mail clients may reuse an already-open tab. Re-enter the existing, token-clearing
// startup flow when a new account-mail fragment arrives in the same document.
window.addEventListener('hashchange',()=>{
  if(/^#(?:verify-email|confirm-email-change|reset-password)=/.test(location.hash))location.reload();
});

document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>navigate(b.dataset.view).catch(e=>toast(e.message)));
document.querySelectorAll('a[href="#explore"]').forEach(a=>a.onclick=e=>{e.preventDefault();navigate('explore').catch(e=>toast(e.message))});
refreshAccount().then(async()=>{if(navigationRequested)return;if(!await emailUI.start()&&!await recoveryUI.start()&&!navigationRequested){await navigate('explore');const linked=new URLSearchParams(location.search).get('activity');if(linked&&/^\d{1,10}$/.test(linked))await detail(Number(linked));}}).catch(e=>{if(state.view!=='explore')return;interfaceUI.failure('暫時沒有接上好計畫。',e.message,()=>location.reload())});

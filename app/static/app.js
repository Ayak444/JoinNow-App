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
  const response = await fetch('/api'+path,{method,headers:{'Content-Type':'application/json','X-JoinNow':'1'},...(data===undefined?{}:{body:JSON.stringify(data)})});
  const result = await response.json();
  if(!response.ok){const error=new Error(result.error||'操作失敗');error.status=response.status;error.code=result.code;error.scope=result.scope;error.retryAfter=Math.min(86400,Math.max(0,Number(result.retry_after??response.headers.get('Retry-After'))||0));throw error;}
  return result;
}
function toast(message){$('#toast').textContent=message;$('#toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').classList.remove('show'),4000)}
function empty(title, message){return `<div class="empty"><b>${esc(title)}</b>${esc(message)}</div>`}
function modal(title, body){$('#dialog-content').innerHTML=`<div class="dialog-head"><h2 id="dialog-title">${esc(title)}</h2><button class="close" aria-label="關閉視窗">×</button></div><div class="dialog-body">${body}</div>`;$('.close').onclick=()=>$('#dialog').close();if(!$('#dialog').open)$('#dialog').showModal()}
function field(label, name, type='text', value='', extra=''){return `<label class="field ${extra}">${label}<input type="${type}" name="${name}" value="${esc(value)}" required></label>`}
function options(values, selected='', label='全部'){return `${label===null?'':`<option value="">${label}</option>`}`+values.map(v=>`<option value="${esc(v)}" ${selected===v?'selected':''}>${esc(v)}</option>`).join('')}
function bindDetails(root=document){root.querySelectorAll('[data-detail]').forEach(el=>el.onclick=()=>detail(Number(el.dataset.detail)).catch(e=>toast(e.message)))}
function submit(form, callback){form.onsubmit=async e=>{e.preventDefault();const button=form.querySelector('[type=submit]');button.disabled=true;$('.form-error',form).textContent='';try{await callback(Object.fromEntries(new FormData(form)))}catch(e){$('.form-error',form).textContent=e.message}finally{button.disabled=false}}}
async function refreshAccount(){const result=await api('/me');state.user=result.user;state.categories=result.categories;$('#account').innerHTML=state.user?`<button id="profile-button" class="btn text"><span class="avatar">${esc(state.user.name[0])}</span>${esc(state.user.name)}</button><button id="logout-button" class="btn text">登出</button>`:`<button id="login-button" class="btn text">登入</button><button id="register-button" class="btn primary">加入 JoinNow ↗</button>`;if(state.user){$('#profile-button').onclick=profile;$('#logout-button').onclick=async()=>{if(!await profileUI.canLeave()||!await securityUI.canLeave()||!await recoveryUI.canLeave()||!await emailUI.canLeave()||!await sessionsUI.canLeave())return;try{await api('/logout','POST',{});await refreshAccount();await navigate('explore');toast('已登出')}catch(e){toast(e.message)}};await refreshUnread()}else{$('#login-button').onclick=()=>auth();$('#register-button').onclick=()=>auth(true);$('#unread').textContent=''}}
let unreadRequest=false;
async function refreshUnread(){
  if(!state.user||unreadRequest)return;
  const memberId=state.user.id;unreadRequest=true;
  try{const result=await api('/notifications/summary');if(state.user?.id!==memberId)return;$('#unread').textContent=result.unread>99?'99+':result.unread||'';$('#unread').setAttribute('aria-label',result.unread+' 則未讀通知');inboxUI?.notice(result);}
  finally{unreadRequest=false;}
}
async function auth(register=false){if(authProtection.busy())return;if(!await recoveryUI.canLeave()||!await emailUI.canLeave()||!await sessionsUI.canLeave())return;sessionsUI.resetState();emailUI.resetState();recoveryUI.resetState();authProtection.dispose();modal(register?'加入，一起讓想法成行':'歡迎回來',`<p class="help">${register?'建立帳號，找到你的下一個夥伴。':'登入後即可發布需求、申請活動與管理夥伴。'}</p><form id="auth-form"><div class="form-grid">${register?field('怎麼稱呼你','name','text','','wide'):''}${field('電子郵件','email','email','','wide')}${field('密碼（至少 8 字元）','password','password','','wide')}</div><p class="form-error" role="alert"></p>${register?'':'<button type="button" class="text-link auth-forgot" id="forgot-password">忘記密碼？</button>'}<div class="form-actions"><button type="button" class="btn text" id="switch-auth">${register?'已有帳號？登入':'還沒有帳號？註冊'}</button><button class="btn primary" type="submit">${register?'建立帳號':'登入'} ↗</button></div></form>`);$('#auth-form [name=password]').minLength=8;$('#auth-form [name=password]').maxLength=128;$('#auth-form [name=password]').autocomplete=register?'new-password':'current-password';$('#auth-form [name=email]').autocomplete='username';if(!register)$('#forgot-password').onclick=()=>recoveryUI.forgot($('#auth-form [name=email]').value);$('#switch-auth').onclick=()=>auth(!register);authProtection.mount($('#auth-form'),register,async data=>{await api(register?'/register':'/login','POST',data);$('#dialog').close();await refreshAccount();await navigate(register?'email':state.view);toast('歡迎，'+state.user.name)})}
async function navigate(view){navigationRequested=true;if(['profile','security','email','sessions'].includes(view)&&state.view===view)return;if(!await profileUI.canLeave()||!await securityUI.canLeave()||!await recoveryUI.canLeave()||!await emailUI.canLeave()||!await sessionsUI.canLeave())return;state.view=view;document.querySelectorAll('[data-view]').forEach(b=>b.classList.toggle('active',b.dataset.view===view));if(view==='explore')return explore();if(view==='sessions'&&state.user)return sessionsUI.show();if(view==='email'&&state.user)return emailUI.show();if(view==='profile'&&state.user)return profileUI.show();if(view==='security'&&state.user)return securityUI.show();if(!state.user){$('#main').innerHTML=`<section class="wrap page"><h1>${view==='dashboard'?'我的活動':'通知中心'}</h1>${empty('登入後，接續你的每個計畫','在這裡查看申請進度、管理活動與接收通知。')}<div class="form-actions"><button id="page-login" class="btn primary">登入 JoinNow</button></div></section>`;$('#page-login').onclick=()=>auth();return}if(view==='dashboard')await dashboard();else await notifications()}
let discovery;
function card(a,index){return discovery.card(a,index);}
async function explore(){return discovery.explore();}
async function loadCards(){return discovery.loadCards();}
async function detail(id){const a=await api('/activities/'+id+discovery.originQuery());const host=state.user?.id===a.host_id;const pending=a.my_applications.some(j=>j.status==='PENDING');modal('活動詳情',`<span class="badge ${a.urgency}">${urgency[a.urgency]}</span> <span class="badge neutral">${statusText[a.status]}${a.remaining===0?' · 額滿':''}</span><h2 class="detail-title">${esc(a.title)}</h2><p class="help">${icons[a.category]} ${esc(a.category)} · 由 ${esc(a.host_name)} 發起</p><div class="detail-meta"><span>◷ ${esc(date(a.start))}<br>至 ${esc(date(a.end))}</span><span>⌖ ${esc(a.location)}<br><small>${esc(discovery.distanceLabel(a))}</small></span><span>♧ ${a.confirmed} / ${a.capacity} 人（含發起人）</span><span>申請截止：${esc(date(a.deadline))}</span></div><div class="detail-section"><h3>關於這場活動</h3><p>${esc(a.description)}</p><h3>參與條件</h3><p>${esc(a.conditions||'沒有額外條件，帶著好心情來吧。')}</p><h3>一起出發的夥伴</h3>${a.members.map(m=>`<span class="member-chip">${esc(m.name)}${m.role==='HOST'?' · 發起人':''}</span>`).join('')}</div><div id="detail-actions"></div><div id="management"></div>`);
  const actions=$('#detail-actions');
  if(host){actions.innerHTML=`<div class="form-actions"><button class="btn" id="edit-activity" ${a.status==='COMPLETED'?'disabled':''}>編輯活動</button><button class="btn" id="toggle-status" ${a.status==='COMPLETED'?'disabled':''}>${a.status==='OPEN'?'關閉招募':'恢復招募'}</button><button class="btn primary" id="complete" ${a.status==='COMPLETED'?'disabled':''}>完成活動</button></div>`;$('#edit-activity').onclick=()=>activityForm(a);$('#toggle-status').onclick=()=>changeActivity(a.id,{status:a.status==='OPEN'?'CLOSED':'OPEN'});$('#complete').onclick=()=>{if(confirm('確認將此活動標記為完成？完成後將保留紀錄，無法再修改。'))changeActivity(a.id,{status:'COMPLETED'})};renderManagement(a)}
  else if(a.my_participation){actions.innerHTML=`<p class="badge">你已加入這場活動</p><button class="btn danger" id="leave" ${a.status==='COMPLETED'?'disabled':''}>退出活動</button>`;$('#leave').onclick=()=>{if(confirm('確認退出活動？'))mutate(`/participations/${a.my_participation.id}/leave`,{},()=>detail(id))}}
  else if(pending)actions.innerHTML='<div class="sidebox">申請已送出，等待發起人審核。待審申請不占正式名額。</div>';
  else if(a.joinable){actions.innerHTML='<form id="apply-form"><label class="field">向發起人打聲招呼（選填）<textarea name="message" maxlength="1000" placeholder="分享一下你的經驗，或想參加的原因…"></textarea></label><p class="form-error" role="alert"></p><div class="form-actions"><button class="btn primary" type="submit">申請加入 ↗</button></div></form>';submit($('#apply-form'),async data=>{if(!state.user){auth();return}await api(`/activities/${id}/apply`,'POST',data);await detail(id);toast('申請已送出，等待發起人確認')})}
  else actions.innerHTML='<p class="help">此活動已額滿、逾期或停止招募，目前無法申請。</p>';
  if(a.status==='OPEN'&&!a.joinable&&a.remaining>0){$('.dialog-body > .badge.neutral').textContent='已截止招募';}
  if(host&&!a.joinable&&a.applications.some(j=>j.status==='PENDING')){
    $('#management').insertAdjacentHTML('afterbegin','<p class="help">此活動已額滿、截止或停止招募，暫時無法核准。待審申請仍保留，你可以查看內容或婉拒。</p>');
    document.querySelectorAll('[data-decision="ACCEPTED"]').forEach(b=>{b.disabled=true;});
  }
}
function renderManagement(a){$('#management').innerHTML=`<div class="detail-section"><h3>申請審核</h3>${a.applications.length?a.applications.map(j=>`<div class="review-row"><p><b>${esc(j.name)}</b> · ${statusText[j.status]}<br>${esc(j.message||'尚未留下訊息')}</p>${j.status==='PENDING'?`<button class="btn" data-review="${j.id}" data-decision="REJECTED">婉拒</button><button class="btn primary" data-review="${j.id}" data-decision="ACCEPTED">核准</button>`:''}</div>`).join(''):'<p class="help">還沒有加入申請。</p>'}<h3>成員與歷程</h3>${a.participations.map(p=>`<div class="review-row"><p>${esc(p.name)} · ${p.role==='HOST'?'發起人':statusText[p.status]}</p>${p.role!=='HOST'&&p.status==='ACTIVE'&&a.status!=='COMPLETED'?`<button class="btn danger" data-remove="${p.id}">移除成員</button>`:''}</div>`).join('')}</div>`;document.querySelectorAll('[data-review]').forEach(b=>b.onclick=()=>mutate(`/applications/${b.dataset.review}/review`,{decision:b.dataset.decision},()=>detail(a.id)));document.querySelectorAll('[data-remove]').forEach(b=>b.onclick=()=>{if(confirm('確認移除此成員？'))mutate(`/participations/${b.dataset.remove}/leave`,{},()=>detail(a.id))})}
async function mutate(path,data,after){try{await api(path,'POST',data);await after();await refreshUnread();if(state.view==='dashboard')await dashboard();toast('已更新')}catch(e){toast(e.message)}}
async function changeActivity(id,data){try{await api('/activities/'+id,'PATCH',data);await detail(id);toast('活動已更新');if(state.view==='explore')await loadCards();else if(state.view==='dashboard')await dashboard()}catch(e){toast(e.message)}}
function activityForm(a=null) {
  if(!state.user){auth();return;}
  const start=localDate(Date.now()+86400000),end=localDate(Date.now()+93600000),deadline=localDate(Date.now()+82800000);
  modal(a?'編輯活動需求':'讓想法，開始成行',`<p class="dialog-lead">說說你的計畫，讓剛好有空的夥伴找到你。</p>${a?'':draftPanel()}<p class="help">名額包含發起人，時間皆為臺北時間。</p><form id="activity-form"><div class="form-grid">
    ${field('活動名稱','title','text',a?.title||'','wide')}
    <label class="field">活動類型<select name="category" required>${options(state.categories,a?.category||state.categories[0],null)}</select></label>
    <label class="field">需求時程<select name="urgency">${Object.entries(urgency).map(([k,v])=>`<option value="${k}" ${a?.urgency===k?'selected':''}>${v}</option>`).join('')}</select></label>
    ${field('開始時間','start','datetime-local',a?localDate(a.start):start)}${field('結束時間','end','datetime-local',a?localDate(a.end):end)}
    ${field('申請截止','deadline','datetime-local',a?localDate(a.deadline):deadline)}${field('總名額（含你自己）','capacity','number',a?.capacity||4)}
    ${field('集合地點／線上平台','location','text',a?.location||'','wide')}
    <label class="check wide online-check"><input type="checkbox" name="is_online" ${a?.is_online?'checked':''}>這是線上活動，不需要集合座標</label>
    <fieldset class="coordinate-fields wide" id="activity-coordinates"><legend>集合座標 <span>讓附近的夥伴找到你</span></legend>
      <label class="field">使用區域參考點<select id="activity-place"><option value="">手動輸入／暫不提供</option>${discovery.places().map(p=>`<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></label>
      <div class="form-grid"><label class="field">緯度<input type="number" step="any" min="-90" max="90" name="latitude" value="${esc(a?.latitude??'')}" placeholder="24.1795"></label><label class="field">經度<input type="number" step="any" min="-180" max="180" name="longitude" value="${esc(a?.longitude??'')}" placeholder="120.6497"></label></div>
      <p class="help">可不填；未提供座標的實體活動不會出現在距離範圍內。區域參考點為概略中心，請在說明提供實際集合方式。</p>
    </fieldset>
    <label class="field wide">活動說明<textarea name="description" maxlength="4000" required>${esc(a?.description||'')}</textarea></label>
    <label class="field wide">其他條件（選填）<textarea name="conditions" maxlength="2000">${esc(a?.conditions||'')}</textarea></label>
  </div><p class="form-error" role="alert"></p><div class="form-actions"><button class="btn primary" type="submit">${a?'儲存變更':'發布需求'} ${icon('arrow')}</button></div></form>`);
  const form=$('#activity-form');form.elements.capacity.min=2;form.elements.capacity.max=500;
  const online=()=>{$('#activity-coordinates').disabled=form.elements.is_online.checked;$('#activity-coordinates').classList.toggle('disabled',form.elements.is_online.checked);};
  form.elements.is_online.onchange=online;online();
  if(!a)mountDraftAssistant({form,api,esc,localDate,online});
  $('#activity-place').onchange=e=>{const p=discovery.places().find(p=>p.id===e.target.value);if(p){form.elements.latitude.value=p.latitude;form.elements.longitude.value=p.longitude;if(!form.elements.location.value)form.elements.location.value=p.name;}};
  submit(form,async data=>{
    data.capacity=Number(data.capacity);data.is_online=form.elements.is_online.checked;
    if(!data.is_online&&Boolean(data.latitude)!==Boolean(data.longitude))throw new Error('請同時提供緯度與經度，或將兩者留空。');
    for(const key of ['latitude','longitude'])data[key]=data.is_online||data[key]===''?null:Number(data[key]);
    for(const k of ['start','end','deadline'])data[k]+=':00+08:00';
    const result=await api('/activities'+(a?'/'+a.id:''),a?'PATCH':'POST',data);
    await detail(result.id);if(state.view==='explore')await loadCards();else if(state.view==='dashboard')await dashboard();toast(a?'變更已儲存':'活動已發布，邀請夥伴一起出發！');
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
const profileUI=createProfile({state,api,esc,localDate,refreshAccount,navigate,toast,modal});
const workspaceUI=createWorkspace({state,api,esc,date,detail,activityForm,navigate,toast});
const inboxUI=createInbox({state,api,esc,date,modal,toast,detail,refreshUnread});
const pollUnread=()=>{if(state.user&&!document.hidden)refreshUnread().catch(()=>inboxUI.disconnected());};
setInterval(pollUnread,30000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)pollUnread();});
document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>navigate(b.dataset.view).catch(e=>toast(e.message)));
document.querySelectorAll('a[href="#explore"]').forEach(a=>a.onclick=e=>{e.preventDefault();navigate('explore').catch(e=>toast(e.message))});
refreshAccount().then(async()=>{if(navigationRequested)return;if(!await emailUI.start()&&!await recoveryUI.start()&&!navigationRequested)await navigate('explore');}).catch(e=>{if(state.view!=='explore')return;$('#main').innerHTML=`<section class="wrap page">${empty('暫時無法載入',e.message)}</section>`});

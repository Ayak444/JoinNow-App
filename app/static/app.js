import {mountFormTime} from './form_time.js';
import {coordination,imageField,readImage,slotEditor,slotPanel,validatedSlots} from './coordination.js';
import {activityCardInputs,quickLayout,quickToolbar,mountQuickComposer,quickSnapshot,quickEditor,templateFields} from './quick_create.js';
import {createCommunity} from './community.js';
import {createModeration} from './moderation.js';
import {mountHostFlow,jumpManagement} from './host_flow.js';
import {mountPublishingAssist,mountSeriesPreview} from './publishing.js';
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
import { createDiscovery, icon, activityFee } from './discovery.js';
import { draftPanel, mountDraftAssistant } from './drafting.js';
import { createInbox } from './inbox.js';
import {createActivityReturn} from './activity_return.js';
import {scrollBehavior,showMotionSettings} from './motion_preferences.js';
const $ = (s, root = document) => root.querySelector(s);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const state = {user:null, categories:[], view:'explore', category:'', urgency:'', q:'', location:'', format:'', searchAdvanced:false,weekly_available:false, date:'', from:'', to:'', min_remaining:'', open:true, sort:'time',origin:null,radius:'',include_online:true};
const icons = {'運動健身':'🏸','學習共創':'✎','戶外探索':'⛰','遊戲娛樂':'♟','生活休閒':'☕','其他':'✦'};
const urgency = {urgent:'即時揪團',soon:'近期活動',long:'長期夥伴'};
const statusText = {PENDING:'等待審核',ACCEPTED:'申請通過',REJECTED:'已婉拒',ACTIVE:'參與中',LEFT:'已退出',REMOVED:'已移除',OPEN:'招募中',CLOSED:'停止招募',CANCELLED:'活動已取消',COMPLETED:'活動完成'};
const date = value => value ? new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',month:'numeric',day:'numeric',weekday:'short',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(value)) : '時間待協調';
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
function metric(event){if(state.user&&state.metrics)api('/metrics/event','POST',{event}).catch(()=>{});}
function toast(message){$('#toast').textContent=message;$('#toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').classList.remove('show'),4000)}
function empty(title, message){return `<div class="empty"><b>${esc(title)}</b>${esc(message)}</div>`}
const interfaceUI=createInterface({esc,icon,toast,returnToProfile});
const activityReturn=createActivityReturn({
  dialog:$('#dialog'),requestClose:interfaceUI.requestClose,getView:()=>state.view,openDetail:detail,onError:e=>toast(e.message),
});
function modal(title,body,options){return interfaceUI.modal(title,body,options);}
function field(label, name, type='text', value='', extra=''){return `<label class="field ${extra}">${label}<input type="${type}" name="${name}" value="${esc(value)}" required></label>`}
function options(values, selected='', label='全部'){return `${label===null?'':`<option value="">${label}</option>`}`+values.map(v=>`<option value="${esc(v)}" ${selected===v?'selected':''}>${esc(v)}</option>`).join('')}
function openActivity(id,opener,options){
  activityReturn.remember(id,opener);
  return detail(id,options);
}
function bindDetails(root=document){
  const open=button=>openActivity(Number(button.dataset.detail),button).catch(e=>toast(e.message));
  root.querySelectorAll('[data-detail]').forEach(el=>el.onclick=()=>open(el));
  root.querySelectorAll('[data-card-detail]').forEach(card=>{
    card.onclick=event=>{
      if(event.target.closest('button,a,input,select,textarea,label')||getSelection()?.toString())return;
      open(card.querySelector('[data-detail]'));
    };
  });
  engagementUI.bindFavorites(root);
}
function submit(form,callback){form.onsubmit=async event=>{
  event.preventDefault();if(form.dataset.submitting==='true')return;
  const data=Object.fromEntries(new FormData(form)),button=form.querySelector('[type=submit]'),label=button.innerHTML,error=$('.form-error',form);
  const controls=[...form.querySelectorAll('input,select,textarea,button')].map(el=>[el,el.disabled]);
  form.dataset.submitting='true';form.setAttribute('aria-busy','true');error.textContent='';
  button.setAttribute('aria-busy','true');button.textContent=form.id==='activity-form'?'正在儲存…':'正在送出…';controls.forEach(([el])=>el.disabled=true);
  try{await callback(data);}catch(e){if(form.isConnected){error.textContent=e.message;error.tabIndex=-1;error.focus({preventScroll:true});error.scrollIntoView({block:'nearest',behavior:scrollBehavior()});}}
  finally{delete form.dataset.submitting;form.removeAttribute('aria-busy');if(form.isConnected){controls.forEach(([el,disabled])=>el.disabled=disabled);button.removeAttribute('aria-busy');button.innerHTML=label;}}
};}
async function refreshAccount(){const result=await api('/me');state.user=result.user;state.metrics=result.metrics;state.categories=result.categories;$('#account').innerHTML=state.user?`<button id="profile-button" class="btn text"><span class="avatar">${esc(state.user.name[0])}</span><span class="account-name">${esc(state.user.name)}</span></button><button id="case-menu" class="btn text">${state.user.role==='USER'?'檢舉與申訴':'案件審查'}</button><button id="logout-button" class="btn text">登出</button>`:`<button id="login-button" class="btn text">登入</button><button id="register-button" class="btn primary">加入 JoinNow ↗</button>`;if(state.user){$('#profile-button').onclick=profile;$('#case-menu').onclick=()=>state.user.role==='USER'?moderationUI.mine():moderationUI.staff();$('#logout-button').onclick=async()=>{if(!await profileUI.canLeave()||!await securityUI.canLeave()||!await recoveryUI.canLeave()||!await emailUI.canLeave()||!await sessionsUI.canLeave())return;try{await api('/logout','POST',{});await refreshAccount();await navigate('explore');toast('已登出')}catch(e){toast(e.message)}};await refreshUnread()}else{$('#login-button').onclick=()=>auth();$('#register-button').onclick=()=>auth(true);$('#unread').textContent=''}}
let unreadRequest=false;
async function refreshUnread(){
  if(!state.user||unreadRequest)return;
  const memberId=state.user.id;unreadRequest=true;
  try{const result=await api('/notifications/summary');if(state.user?.id!==memberId)return;$('#unread').textContent=result.unread>99?'99+':result.unread||'';$('#unread').setAttribute('aria-label',result.unread+' 則未讀通知');inboxUI?.notice(result);}
  finally{unreadRequest=false;}
}
async function auth(register=false,intent=null){if(authProtection.busy())return;if(!await recoveryUI.canLeave()||!await emailUI.canLeave()||!await sessionsUI.canLeave())return;sessionsUI.resetState();emailUI.resetState();recoveryUI.resetState();authProtection.dispose();modal(register?'加入，一起讓想法成行':'歡迎回來',`<p class="help">${intent?.quickDraft?'登入後會保留剛才的內容，確認後即可發布。':intent?.favorite?'登入後會回到剛才的活動，接著就能收藏。':intent?.showFavorites?'登入後即可查看收藏的活動。':intent?.activityId?'登入後會回到剛才的活動，保留留言；確認送出後才會申請。':register?'建立帳號，找到你的下一個夥伴。':'登入後即可發布需求、申請活動與管理夥伴。'}</p><form id="auth-form"><div class="form-grid">${register?field('怎麼稱呼你','name','text','','wide'):''}${field('電子郵件','email','email','','wide')}<div class="field wide"><label for="auth-password">密碼（至少 8 字元）</label><div class="security-password"><input id="auth-password" name="password" type="password" required><button type="button" class="security-reveal" id="auth-reveal" aria-label="顯示密碼" aria-pressed="false">顯示</button></div></div>${register?'<label class="field wide">確認密碼<input id="auth-confirm-password" name="confirm_password" type="password" autocomplete="new-password" minlength="8" maxlength="128" required></label>':''}</div><p class="form-error" role="alert"></p>${register?'':'<button type="button" class="text-link auth-forgot" id="forgot-password">忘記密碼？</button>'}<div class="form-actions"><button type="button" class="btn text" id="switch-auth">${register?'已有帳號？登入':'還沒有帳號？註冊'}</button><button class="btn primary" type="submit">${register?'建立帳號':'登入'} ↗</button></div></form>`);$('#auth-form [name=password]').minLength=8;$('#auth-form [name=password]').maxLength=128;$('#auth-form [name=password]').autocomplete=register?'new-password':'current-password';$('#auth-form [name=email]').autocomplete='username';$('#auth-form [name=email]').maxLength=200;if(register){$('#auth-form [name=name]').maxLength=40;$('#auth-form [name=name]').autocomplete='nickname';}$('#auth-reveal').onclick=()=>{const input=$('#auth-password'),show=input.type==='password';input.type=show?'text':'password';$('#auth-reveal').textContent=show?'隱藏':'顯示';$('#auth-reveal').setAttribute('aria-pressed',String(show));$('#auth-reveal').setAttribute('aria-label',show?'隱藏密碼':'顯示密碼');};if(!register)$('#forgot-password').onclick=()=>recoveryUI.forgot($('#auth-form [name=email]').value);$('#switch-auth').onclick=()=>auth(!register,intent);authProtection.mount($('#auth-form'),register,async data=>{await api(register?'/register':'/login','POST',data);$('#dialog').close();await refreshAccount();if(intent?.quickDraft){await activityForm(null,{seed:intent.quickDraft});}else if(intent?.activityId){await navigate(state.view);await detail(intent.activityId);const message=document.querySelector(intent.waitlist?'#waitlist-message':'#apply-form [name=message]');if(message&&intent.message){message.value=intent.message;message.closest('details')?.setAttribute('open','');}(intent.favorite?document.querySelector('#detail-collection [data-favorite]'):document.querySelector('#detail-next'))?.focus();toast(intent.favorite?'已回到原活動，可繼續收藏。':'已回到原活動，請選擇要繼續的操作。');}else{await navigate(register?'email':intent?.showFavorites?'dashboard':state.view,{workspaceTab:intent?.showFavorites?'favorites':undefined});toast('歡迎，'+state.user.name)}})}
async function navigate(view,{workspaceTab}={}){
  navigationRequested=true;if(['profile','security','email','sessions'].includes(view)&&state.view===view)return;
  if(!await profileUI.canLeave()||!await securityUI.canLeave()||!await recoveryUI.canLeave()||!await emailUI.canLeave()||!await sessionsUI.canLeave())return;
  const previousFocus=document.activeElement;
  const changed=state.view!==view;state.view=view;
  document.querySelectorAll('[data-view]').forEach(button=>{const active=button.dataset.view===view;button.classList.toggle('active',active);if(active)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');});
  const titles={dashboard:'我的活動',notifications:'通知中心',profile:'個人資料與偏好',security:'帳號安全',email:'信箱驗證與變更',sessions:'登入紀錄與裝置'};
  if(view==='explore'){metric('home');return explore();}
  discovery?.leave();
  if(!state.user){
    $('#main').innerHTML=`<section class="wrap page access-page"><div class="eyebrow">YOUR PLANS, YOUR SPACE</div><h1>${titles[view]||'你的個人空間'}</h1><div class="access-layout"><div class="access-story"><span class="state-symbol" aria-hidden="true">${icon('compass')}</span><h2>每個好計畫，<br>都值得好好接續。</h2><p>登入後，查看活動進度、接收夥伴的回音，<br>把下一次相約，安心放在這裡。</p></div><div class="access-content"><span class="badge">專屬於你的空間</span><h2>登入，接回你的下一個一起。</h2><p>活動紀錄與通知只會顯示給你。<br>還沒有帳號，也可以從登入視窗切換註冊。</p><div class="form-actions"><button type="button" id="page-login" class="btn primary">登入 JoinNow ${icon('arrow')}</button><button type="button" id="page-explore" class="btn text">先探索活動</button></div></div></div></section>`;
    if(changed)$('#main > .page').classList.add('is-entering');
    $('#page-login').onclick=()=>auth();$('#page-explore').onclick=()=>navigate('explore');return;
  }
  if(changed){
    const hasProfileBack=['security','email','sessions','notifications'].includes(view);
    interfaceUI.pending(titles[view]||'你的好計畫',hasProfileBack);
    if(view==='profile'||hasProfileBack)window.scrollTo({top:0,behavior:'instant'});
  }
  if(view==='sessions')await sessionsUI.show();else if(view==='email')await emailUI.show();else if(view==='profile')await profileUI.show();else if(view==='security')await securityUI.show();else if(view==='dashboard')await workspaceUI.show(workspaceTab);else await notifications();
  if(changed&&state.view===view)$('#main > .page')?.classList.add('is-entering');
  const currentFocus=document.activeElement;
  if(changed&&state.view===view&&!$('#dialog').open&&(currentFocus===document.body||currentFocus===previousFocus)){
    const heading=$('#main h1');if(heading){heading.tabIndex=-1;heading.focus({preventScroll:true});}
  }
}
$('#nav-publish').onclick=()=>activityForm();
$('#display-settings').onclick=()=>showMotionSettings(modal);
let discovery;
function card(a,index){return discovery.card(a,index);}
async function explore(){return discovery.explore();}
function refreshToday(){
  const today=$('#today-activity');
  if(today)workspaceUI.mountToday(today);
}
async function loadCards(){
  refreshToday();
  return discovery.loadCards();
}
async function detail(id,{section=null,seriesFocus=false,actionFocus=null,justPublished=false,chatFocus=false}={}){
  const backOptions={returnLabel:activityReturn.label(),activityCard:()=>activityReturn.card(id)};
  const ticket=modal('活動詳情',`<div class="detail-loading" role="status"><span class="state-symbol" aria-hidden="true">${icon('compass')}</span><h3>正在接上這個好計畫…</h3><p>活動資訊與夥伴的進度，馬上就好。</p></div>`,backOptions);
  let a;try{a=await api('/activities/'+id+discovery.originQuery());}catch(error){if(interfaceUI.isCurrent(ticket)){modal('暫時無法開啟活動',`<div class="detail-loading"><h3>這個計畫，稍後再接續。</h3><p role="alert">${esc(error.message)}</p><button type="button" class="btn primary" id="detail-retry">重新載入 ${icon('arrow')}</button></div>`,backOptions);$('#detail-retry').onclick=()=>detail(id,{chatFocus});}return;}if(!interfaceUI.isCurrent(ticket))return;metric('view');const host=state.user?.id===a.host_id;if(chatFocus&&(host||a.my_participation)){communityUI.chat(a,host);return;}const fee=activityFee(a.fee_per_person);const pending=a.my_applications.some(j=>j.status==='PENDING');modal('活動詳情',`<span class="badge ${a.urgency}">${urgency[a.urgency]}</span> ${a.rescheduled_at?'<span class="badge neutral">時間已改期</span> ':''}<span class="badge neutral">${statusText[a.status]}${a.remaining===0?' · 額滿':''}</span><h2 class="detail-title">${esc(a.title)}</h2><p class="help">${icons[a.category]} ${esc(a.category)} · 由 ${esc(a.host_name)} 發起</p><div class="detail-meta"><span>◷ ${a.start?`${esc(date(a.start))}<br>至 ${esc(date(a.end))}`:'時間待協調'}</span><span>⌖ ${esc(a.location)}<br><small>${esc(discovery.distanceLabel(a))}</small></span><span>♧ ${a.confirmed} / ${a.capacity} 人（含發起人）</span><span>${a.start?'報名截止':'邀約截止'}：${esc(date(a.deadline))}</span>${fee?`<span class="detail-fee"><b>${fee}</b></span>`:''}</div><div class="detail-section"><h3>關於這場活動</h3><p>${esc(a.description)}</p><h3>參與條件</h3><p>${esc(a.conditions||'沒有額外條件，帶著好心情來吧。')}</p><h3>一起出發的夥伴</h3>${a.members.map(m=>`<span class="member-chip">${esc(m.name)}${m.role==='HOST'?' · 發起人':''}</span>`).join('')}</div>${a.status==='CANCELLED'?`<p class="copy-notice">活動已取消。${a.cancellation_reason?' '+esc(a.cancellation_reason):''}</p>`:''}
    <div id="detail-actions"></div><div id="management"></div>`,backOptions);
  const actions=$('#detail-actions');
  if(a.beginner_friendly||a.equipment||a.fee_details){
    $('.detail-section').insertAdjacentHTML('afterbegin',`<dl class="detail-preparation">
      ${a.beginner_friendly?'<div><dt>參與程度</dt><dd>新手友善</dd></div>':''}
      ${a.equipment?`<div><dt>裝備</dt><dd>${esc(a.equipment)}</dd></div>`:''}
      ${a.fee_details?`<div><dt>費用說明</dt><dd>${esc(a.fee_details)}</dd></div>`:''}</dl>`);
  }
  if (host) {
    if(justPublished){
      actions.insertAdjacentHTML('beforebegin','<div class="quick-notice"><strong>活動已發布</strong> · 可分享連結邀請夥伴。</div>');
    }
    actions.insertAdjacentHTML('afterend',`<div class="quick-host-tools">
      <button type="button" class="btn outline" id="quick-rerun">再揪一次</button>
      <button type="button" class="btn text" id="quick-save-template">儲存成模板</button>
      <button type="button" class="btn text" id="quick-share">${icon('arrow')}分享活動</button>${justPublished?'<button type="button" class="btn outline" id="quick-new">再開一團</button><button type="button" class="btn text" id="quick-my-activities">前往我的活動</button>':''}</div>`);
    $('#quick-new')?.addEventListener('click',()=>activityForm());
    $('#quick-my-activities')?.addEventListener('click',async()=>{await interfaceUI.requestClose();await navigate('dashboard');});
    $('#quick-rerun').onclick=()=>activityForm(null,{seed:{...templateFields(a),start:'',end:'',deadline:''}});
    $('#quick-save-template').onclick=()=>creationUI.editTemplate({},a);
    $('#quick-share').onclick=async()=>{
      const url=new URL('/',location.origin);url.searchParams.set('activity',a.id);
      try{await navigator.clipboard.writeText(url.toString());toast('已複製活動連結');}
      catch{modal('分享活動',`<label class="field">活動連結<input readonly id="quick-share-url" value="${esc(url.toString())}"></label>`);$('#quick-share-url').select();}
    };
  }
  if (a.status==='CANCELLED') {
    if (host) renderManagement(a);
  } else if(host){actions.innerHTML=`<div class="form-actions"><button class="btn" id="edit-activity" ${a.status==='COMPLETED'?'disabled':''}>編輯活動</button><button class="btn" id="toggle-status" ${a.status==='COMPLETED'?'disabled':''}>${a.status==='OPEN'?'關閉招募':'恢復招募'}</button><button class="btn outline" id="complete" ${a.status==='COMPLETED'?'disabled':''}>完成活動</button>${a.status==='COMPLETED'?'':'<button type="button" class="btn text" id="cancel-activity">取消活動</button>'}</div>`;$('#cancel-activity')?.addEventListener('click', async()=>{
      if(await interfaceUI.confirm({title:'確定取消這場活動？',message:'會通知已報名、待審與候補的夥伴，並保留活動紀錄。取消後可使用「再揪一次」建立新活動。',confirmLabel:'確認取消活動',cancelLabel:'返回活動',danger:true}))
        await changeActivity(a.id,{status:'CANCELLED'},$('#cancel-activity'));
    });$('#edit-activity').onclick=()=>activityForm(a);$('#toggle-status').onclick=()=>changeActivity(a.id,{status:a.status==='OPEN'?'CLOSED':'OPEN'},$('#toggle-status'));$('#complete').onclick=async()=>{if(await interfaceUI.confirm({title:'讓這個好計畫，好好完成。',message:'確認完成後會保留參與紀錄，活動將無法再修改。請先確認夥伴的參與與審核都已整理好。',confirmLabel:'確認完成活動',cancelLabel:'回到活動'}))changeActivity(a.id,{status:'COMPLETED'},$('#complete'))};renderManagement(a)}
  else if(a.my_participation){actions.innerHTML=`<p class="badge">你已加入這場活動</p><button class="btn danger" id="leave" ${a.status==='COMPLETED'?'disabled':''}>退出活動</button>`;$('#leave').onclick=async()=>{if(await interfaceUI.confirm({title:'這次先不參加了嗎？',message:'退出後會釋出名額並保留紀錄。'+(a.start&&Date.now()>=Date.parse(a.start)-a.cancel_notice_minutes*60000?'這次會記為臨時取消。':''),confirmLabel:'確認退出活動',cancelLabel:'繼續參加',danger:true}))mutate(`/participations/${a.my_participation.id}/leave`,{},()=>detail(id),$('#leave'))}}
  else if(pending)actions.innerHTML='<div class="sidebox">申請已送出，等待發起人審核。待審申請不占正式名額。</div>';
  else if(a.joinable){actions.innerHTML=`<form id="apply-form"><p class="help">${a.approval_required?'發起人核准後才算正式加入。':'報名成功即保留名額，可在我的活動管理。'}</p><details class="optional-message"><summary>向發起人打聲招呼（選填）</summary><label class="field"><span class="sr-only">申請留言</span><textarea name="message" maxlength="1000" placeholder="分享一下你的經驗，或想參加的原因…"></textarea></label></details><p class="form-error" role="alert"></p><div class="form-actions"><button class="btn primary" type="submit">${a.approval_required?'申請加入':'確認報名'} ↗</button></div></form>`;submit($('#apply-form'),async data=>{if(!state.user){auth(false,{activityId:id,message:data.message});return}metric('join_click');const result=await api(`/activities/${id}/apply`,'POST',data);await detail(id);if(result.joined)refreshToday();toast(result.joined?'已成功報名，可以在我的活動查看':'申請已送出，等待發起人確認')})}
  else actions.innerHTML='<p class="help">此活動已額滿、逾期或停止招募，目前無法申請。</p>';
  if(a.status==='OPEN'&&!a.joinable&&a.remaining>0){$('.dialog-body > .badge.neutral').textContent='已截止招募';}
  if(host&&a.status!=='CANCELLED'&&!a.joinable&&a.applications.some(j=>j.status==='PENDING')){
    $('#management').insertAdjacentHTML('afterbegin','<p class="help">此活動已額滿、截止或停止招募，暫時無法核准。待審申請仍保留，你可以查看內容或婉拒。</p>');
    document.querySelectorAll('[data-decision="ACCEPTED"]').forEach(b=>{b.disabled=true;});
  }
  engagementUI.mountDetail(a,host);
  eventsUI.mountDetail(a,host);
  if (seriesFocus) $('#series-current')?.focus({preventScroll:true});
  mountJourneyActions({a,host,esc,icon});
  moderationUI.bind(a,host);
  communityUI.bind(a,host);
  coordinateUI.bind(a,host);
  if(actionFocus){
    const selector={poll:'[data-poll-launch]',rsvp:'#rsvp-activity',offer:'#waitlist-accept'}[actionFocus];
    if(selector)$(selector)?.focus();
  }
  if(host){mountHostFlow({a,esc,icon});if(section)jumpManagement(section);}
}
function renderManagement(a){$('#management').innerHTML=`<section class="detail-section" id="host-applications"><h3>申請審核</h3>${a.applications.length?a.applications.map(j=>`<div class="review-row"><p><b>${esc(j.name)}</b> · ${statusText[j.status]}<br>${esc(j.message||'尚未留下訊息')}</p>${j.status==='PENDING'?`<button class="btn" data-review="${j.id}" data-decision="REJECTED">婉拒</button><button class="btn primary" data-review="${j.id}" data-decision="ACCEPTED">核准</button>`:''}</div>`).join(''):'<p class="help">還沒有加入申請。</p>'}</section><section class="detail-section" id="host-members"><h3>成員與歷程</h3>${a.participations.map(p=>`<div class="review-row"><p>${esc(p.name)} · ${p.role==='HOST'?'發起人':statusText[p.status]}</p>${p.role!=='HOST'&&p.status==='ACTIVE'&&!['COMPLETED','CANCELLED'].includes(a.status)?`<button class="btn danger" data-remove="${p.id}">移除成員</button>`:''}</div>`).join('')}</section>`;document.querySelectorAll('[data-review]').forEach(b=>b.onclick=async()=>{if(b.dataset.decision==='REJECTED'&&!await interfaceUI.confirm({title:'這次先婉拒申請嗎？',message:'這筆申請會標示為未通過，並通知申請的夥伴。請先確認這是你要做的決定。',confirmLabel:'確認婉拒',cancelLabel:'回到申請',danger:true}))return;mutate(`/applications/${b.dataset.review}/review`,{decision:b.dataset.decision},()=>detail(a.id,{section:'applications'}),b);});document.querySelectorAll('[data-remove]').forEach(b=>b.onclick=async()=>{if(await interfaceUI.confirm({title:'確認調整這次的成員？',message:'移除後會釋出名額，這位夥伴的參與歷程仍會保留。請先確認這是你要做的調整。',confirmLabel:'確認移除成員',cancelLabel:'先保留成員',danger:true}))mutate(`/participations/${b.dataset.remove}/leave`,{},()=>detail(a.id,{section:'members'}),b)})}
const pendingActions=new Set();
async function runAction(key,button,operation){
  if(pendingActions.has(key))return;pendingActions.add(key);
  if(button){button.disabled=true;button.setAttribute('aria-busy','true');}
  try{await operation();}catch(e){toast(e.message);}
  finally{pendingActions.delete(key);if(button?.isConnected){button.disabled=false;button.removeAttribute('aria-busy');}}
}
async function mutate(path,data,after,button=null){return runAction(path+JSON.stringify(data),button,async()=>{await api(path,'POST',data);await after();await refreshUnread();if(state.view==='dashboard')await dashboard();else refreshToday();toast('已更新');});}
async function changeActivity(id,data,button=null){return runAction('activity:'+id+JSON.stringify(data),button,async()=>{await api('/activities/'+id,'PATCH',data);await detail(id);toast('活動已更新');if(state.view==='explore')await loadCards();else if(state.view==='dashboard')await dashboard();});}

async function activityForm(a=null,{copy=false,seed=null}={}) {
  const quick=!a, editing=!!a&&!copy;
  let submissionSignature='',submissionKey='';
  const occurrence = editing ? a.series : null;
  const saveLabel = occurrence ? `儲存第 ${occurrence.position} 場` : editing ? '儲存變更' : state.user ? '發布活動' : '登入後發布';
  if (a && !state.user) {auth();return;}
  let config=null;
  if (quick && state.user) {
    const member=state.user.id;
    const ticket=modal('快速揪團','<p class="help" role="status">正在讀取草稿和偏好…</p>');
    try{config=await api('/composition');}catch(error){toast(error.message);}
    if(!interfaceUI.isCurrent(ticket)||member!==state.user?.id)return;
  }
  if (quick && seed?.start==='' && config?.draft?.fields?.title) {
    if(!await interfaceUI.confirm({title:'改用這次的活動內容？',message:'套用後會替換目前的活動草稿。',confirmLabel:'套用活動內容'})){
      seed=null;
    }
  }
  const start=quick?'':a&&!copy&&a.start?localDate(a.start):'';
  const end=quick?'':a&&!copy&&a.end?localDate(a.end):'';
  const deadline=quick?'':a&&!copy?localDate(a.deadline):'';
  const identityFields = `<h3 class="form-section-heading wide">${copy?'沿用的活動資料':'先說說，你的計畫。'}</h3>
    ${field('活動名稱','title','text',a?.title||'','wide')}
    <label class="field">活動類型<select name="category" required>${options(state.categories,a?.category||state.categories[0],null)}</select></label>
    <label class="field">需求時程<select name="urgency">${Object.entries(urgency).map(([key,label])=>`<option value="${key}" ${(a?.urgency||'soon')===key?'selected':''}>${label}</option>`).join('')}</select></label>`;
  const categoryFields = `<label class="field">活動類型<select name="category"><option value="">由名稱建議</option>${options(state.categories,'',null)}</select></label>
    <label class="field">需求時程<select name="urgency">${Object.entries(urgency).map(([key,label])=>`<option value="${key}" ${key==='soon'?'selected':''}>${label}</option>`).join('')}</select></label>`;
  const startField = field('開始時間','start','datetime-local',start);
  const endField = field('結束時間','end','datetime-local',end);
  const deadlineField = field('報名截止','deadline','datetime-local',deadline);
  const endFields = endField+deadlineField;
  const capacityField = field(quick?'總名額':'總名額（含你自己）','capacity','number',a?.capacity||4);
  const feeField = `<label class="field">每人費用（NT$）<input name="fee_per_person" type="number" min="0" max="1000000" step="1" inputmode="numeric" value="${esc(a?.fee_per_person??'')}" placeholder="留空不顯示，免費填 0"></label>`;
  const locationField = field(quick?'集合地點':'集合地點／線上平台','location','text',a?.location||'','wide');
  const registrationFields=`<label class="check wide"><input type="checkbox" name="approval_required" ${(a?.approval_required ?? true)?'checked':''}>報名需主辦人審核</label>
    <label class="field">候補確認期限（分鐘）<input type="number" min="15" max="1440" name="offer_minutes" value="${a?.offer_minutes??1440}" required></label>
    <label class="field">建議開始前幾分鐘取消<input type="number" min="0" max="10080" name="cancel_notice_minutes" value="${a?.cancel_notice_minutes??0}" required></label>`;
  const seriesFields = `${editing?'':`<fieldset class="series-fields wide"><legend>單場或系列</legend><label class="field">發布方式<select name="publish_mode"><option value="single">單場活動</option><option value="series">系列活動</option></select></label><div class="series-settings" id="series-settings" hidden><label class="field">重複間隔<select name="series_interval"><option value="1">每週一次</option><option value="2">每兩週一次</option><option value="4">每四週一次</option></select></label><label class="field">總場次（含第一場）<input type="number" name="series_count" min="2" max="12" step="1" value="3"></label><div class="series-preview" id="series-preview" role="status"></div><p class="series-preview-note wide">各場沿用本表單的活動內容與名額，報名和報到分開處理。後續可逐場編輯。</p></div></fieldset>`}`;
  const coordinatesFields = `    <label class="check wide online-check"><input type="checkbox" name="is_online" ${a?.is_online?'checked':''}>這是線上活動，不需要集合座標</label>
    <fieldset class="coordinate-fields wide" id="activity-coordinates"><legend>集合座標 <span>讓附近的夥伴找到你</span></legend>
      <label class="field">使用區域參考點<select id="activity-place"><option value="">手動輸入／暫不提供</option>${discovery.places().map(p=>`<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></label>
      <div class="form-grid"><label class="field">緯度<input type="number" step="any" min="-90" max="90" name="latitude" value="${esc(a?.latitude??'')}" placeholder="24.1795"></label><label class="field">經度<input type="number" step="any" min="-180" max="180" name="longitude" value="${esc(a?.longitude??'')}" placeholder="120.6497"></label></div>
      <p class="help">可不填；未提供座標的實體活動不會出現在距離範圍內。區域參考點為概略中心，請在說明提供實際集合方式。</p>
    </fieldset>
`;
  const descriptionFields = `    <label class="field wide">活動說明<textarea name="description" maxlength="4000" ${quick?'':'required'}>${esc(a?.description||'')}</textarea></label>
    <label class="field wide">參與條件與集合提醒（選填）<textarea name="conditions" maxlength="2000" placeholder="可補充資格、費用、付款方式或集合注意事項">${esc(a?.conditions||'')}</textarea></label>
`;
  const assistant = quick && state.user ? `<details class="publish-assistant quick-assistant"><summary>用一句話帶入 ${icon('spark')}</summary>${draftPanel()}</details>` : '';
  const formFields = quick ? quickLayout({
    title:field('想揪什麼？','title','text','','wide'),
    time:startField+endField, location:locationField, capacity:capacityField, fee:feeField, assistant, data:config, esc,
    advanced:activityCardInputs(a,esc)+deadlineField+categoryFields+registrationFields+seriesFields+coordinatesFields+descriptionFields+slotPanel+imageField,
  }) : `<div class="form-grid">${copy?'':identityFields}
    <h3 class="form-section-heading wide">${copy?'先選新活動的時間':'活動時間'}</h3>
    ${editing&&!a.start?'<label class="check wide"><input type="checkbox" name="time_pending" checked>時間待協調</label>':''}
    ${startField}${endFields}${capacityField}${feeField}${registrationFields}${seriesFields}${copy?identityFields:''}
    <h3 class="form-section-heading wide">集合方式</h3>${locationField}${coordinatesFields}
    <h3 class="form-section-heading wide">活動內容</h3>${activityCardInputs(a,esc)}${descriptionFields}</div>`;
  const context = quick ? quickToolbar(config)+(seed && !seed.start ? '<p class="quick-notice">已帶入活動內容，選好這次的時間就能發布。</p>' : '')
    : `<p class="help">名額包含發起人，時間皆為臺北時間。</p>${copy?`<div class="copy-notice"><b>複製自「${esc(a.title)}」</b><p>選好開始時間後，會帶入原本的時長與提前截止設定。新活動各自招募和報到。</p></div>`:''}${occurrence?`<div class="copy-notice edit-scope"><b>${esc(occurrence.title)} · 第 ${occurrence.position} / ${occurrence.count} 場</b><p>${esc(date(a.start))} · ${esc(a.location)}</p><p>本次儲存只更新這一場。</p></div>`:''}`;
  modal(occurrence?`編輯第 ${occurrence.position} 場`:editing?'編輯這場活動':copy?'複製活動':'快速揪團',
    `${context}<form id="activity-form" class="${quick?'quick-form':''}">${formFields}
      ${copy?'<label class="check copy-confirm"><input type="checkbox" name="copy_confirmed" required>我已確認新活動的日期、集合地點與名額，並了解不會帶入原成員。</label>':''}
      <p class="form-error" role="alert"></p>
      <div class="form-actions activity-actions">
        ${quick?'<span class="activity-save-note" id="quick-draft-status" role="status"></span>':
          `<span class="activity-save-note">${occurrence?`只儲存第 ${occurrence.position} 場`:'發布後會建立新活動'}</span>`}
        <button type="button" class="btn text" id="activity-cancel">${occurrence?`回第 ${occurrence.position} 場`:copy?'回原活動':editing?'取消編輯':'先不發布'}</button>
        <button class="btn primary" type="submit">${saveLabel} ${icon('arrow')}</button>
      </div></form>`);
  const form=$('#activity-form');
  const savedPlaces = state.user?.saved_places || [];
  if (savedPlaces.length) {
    const select=document.createElement('select');
    select.id='activity-saved-place';
    select.append(new Option('選擇已儲存地點',''),...savedPlaces.map(place=>new Option(place.name,place.id)));
    const label=document.createElement('label');
    label.className='field wide activity-saved-place';
    label.append('我的常用地點',select);
    form.elements.location.closest('label').after(label);
    const display=()=>{label.hidden=form.elements.is_online.checked||form.elements.place_mode?.value==='pending';};
    form.addEventListener('change',display);
    form.addEventListener('publish:replaced',display);
    form.elements.location.addEventListener('input',()=>{select.value='';});
    select.onchange=()=>{
      const point=savedPlaces.find(place=>place.id===select.value);
      if(!point)return;
      form.elements.location.value=point.name;
      form.elements.location.dispatchEvent(new Event('input',{bubbles:true}));
      form.elements.latitude.value=point.latitude;
      form.elements.longitude.value=point.longitude;
      select.value=point.id;
      form.elements.longitude.dispatchEvent(new Event('change',{bubbles:true}));
    };
    display();
  }
  if(quick){
    slotEditor(form,seed?.poll_slots||config?.draft?.fields?.poll_slots||[]);
    if(config?.recent_titles?.length){const list=document.createElement('datalist');list.id='recent-activity-titles';for(const title of config.recent_titles)list.append(new Option(title));form.append(list);form.elements.title.setAttribute('list',list.id);}
  }
  const online=()=>{
    const checked=form.elements.is_online.checked;
    $('#activity-coordinates').disabled=checked;
    $('#activity-coordinates').classList.toggle('disabled',checked);
  };
  form.elements.is_online.onchange=online;
  if (quick) form.elements.is_online.closest('label').hidden=true;
  online();
  for(const name of ['title','location'])form.elements[name].maxLength=200;
  form.elements.capacity.min=2;
  form.elements.capacity.max=500;
  if (!editing) mountSeriesPreview({form,date,esc,icon,defaultLabel:saveLabel});
  mountPublishingAssist({form,editing:editing&&Boolean(a.start),localDate,source:copy?a:null,quick:quick||!a.start});
  const composer = quick ? mountQuickComposer({form,data:config,seed,localDate,date,api,online,formError:$('.form-error',form)}) : null;
  if (editing && !a.start) {
    const mode=form.elements.time_pending;
    const toggle=()=>{
      for (const name of ['start','end']) {
        form.elements[name].required=!mode.checked;
        form.elements[name].closest('label').hidden=mode.checked;
      }
    };
    mode.onchange=()=>{
      toggle();
      if(!mode.checked) {
        form.dispatchEvent(new CustomEvent('publish:defaults',{detail:{duration:120,lead:0}}));
        form.querySelector('#clock-start')?.focus();
      }
    };toggle();
  }
  mountFormTime(form);
  if (quick && !form.elements.title.value) form.elements.title.placeholder='例如：下班後一起打羽球';
  if (quick && state.user) mountDraftAssistant({form,api,esc,localDate,online});
  interfaceUI.protect(form,{
    title:editing?'活動修改尚未儲存':'這個計畫還沒有發布',
    message:config?'目前的草稿儲存失敗，離開後可接回最近一次成功儲存的版本。':'離開後，這次的修改將不會保留。',
    checkpoint:config?composer.flush:null,
    isDirty:config?composer.dirty:null,
  });
  const openAt=performance.now();
  let draftTouched=false,published=false;
  if(composer){
    metric('quick_open');
    form.addEventListener('input',()=>{if(!draftTouched){draftTouched=true;metric('quick_start');}});
    form.addEventListener('invalid',()=>metric('validation_failed'),true);
    interfaceUI.onDispose(()=>{composer.dispose();if(draftTouched&&!published)metric('quick_abandon');});
  }
  if (config) {
    $('#quick-templates').onclick=async()=>{if(await composer.flush())creationUI.templates();};
    $('#quick-defaults').onclick=async()=>{if(await composer.flush())creationUI.preferences(config.defaults);};
    $('#quick-clear').onclick=async()=>{
      if(!await interfaceUI.confirm({title:'清除目前的草稿？',message:'你可以重新開始揪團。',confirmLabel:'清除草稿',danger:true}))return;
      try{await composer.clear();await activityForm();toast('已清除草稿');}catch(error){toast(error.message);}
    };
  }
  $('#activity-cancel').onclick=async()=>{
    if (await interfaceUI.requestClose() && (copy || occurrence)) await detail(a.id,{seriesFocus:!!a.series});
  };
  $('#activity-place').onchange=e=>{
    const place=discovery.places().find(p=>p.id===e.target.value);
    if(!place)return;
    form.elements.latitude.value=place.latitude;
    form.elements.longitude.value=place.longitude;
    if(!form.elements.location.value)form.elements.location.value=place.name;
  };
  submit(form,async data=>{
    if(quick){
      if (!state.user) {
        await auth(false,{quickDraft:quickSnapshot(form)});
        return;
      }
      data.category ||= '其他';
      data.location = data.place_mode==='pending' ? '地點待協調' : data.location.trim() || '線上活動';
      data.description = data.description.trim() || '歡迎一起參加，有問題可以在報名前先確認活動資訊。';
      await composer.flush();
      data.draft_revision=composer.revision();
      delete data.place_mode;
    }
    data.approval_required=form.elements.approval_required.checked;
    data.offer_minutes=Number(data.offer_minutes);
    data.cancel_notice_minutes=Number(data.cancel_notice_minutes);
    data.capacity=Number(data.capacity);data.is_online=form.elements.is_online.checked;
    data.fee_per_person=data.fee_per_person===''?null:Number(data.fee_per_person);
    data.beginner_friendly=form.elements.beginner_friendly.checked;
    if(!data.is_online&&Boolean(data.latitude)!==Boolean(data.longitude))throw new Error('請同時提供緯度與經度，或將兩者留空。');
    for(const key of ['latitude','longitude'])data[key]=data.is_online||data[key]===''?null:Number(data[key]);
    data.time_pending=Boolean(form.elements.time_pending?.checked);
    if(data.time_pending)data.start=data.end='';
    for(const k of ['start','end','deadline'])if(data[k])data[k]+=':00+08:00';
    const series=!editing&&form.elements.publish_mode.value==='series';
    let cover=null;
    if(quick){
      const slots=validatedSlots(form);
      if(slots.length){
        if(!data.time_pending||series)throw new Error('候選時段適用於時間待協調的單場活動。');
        data.poll_options=slots;
      }
      cover=await readImage(form.querySelector('[data-image-file]'));
      if(cover&&series)throw new Error('系列活動請在發布後逐場新增封面。');
    }
    if(copy)data.copy_confirmed=form.elements.copy_confirmed.checked;
    if(series){data.series={count:Number(form.elements.series_count.value),interval_weeks:Number(form.elements.series_interval.value)};if(copy)data.copy_source=a.id;}
    if(series || !a){
      const {draft_revision,...fields}=data;
      const signature=JSON.stringify(fields);
      if(signature!==submissionSignature){submissionSignature=signature;submissionKey=crypto.randomUUID();}
      data.request_id=submissionKey;
    }
    const result=await api(series?'/activity-series':copy?`/activities/${a.id}/copy`:'/activities'+(editing?'/'+a.id:''),editing?'PATCH':'POST',data);
    published=true;
    if(quick){const elapsed=(performance.now()-openAt)/1000;metric('published');metric(elapsed<=30?'publish_0_30':elapsed<=60?'publish_31_60':elapsed<=120?'publish_61_120':'publish_over_120');}
    composer?.dispose();
    let coverIssue='';
    if(cover)try{await api('/activities/'+result.id+'/cover','POST',cover);}catch(error){coverIssue='活動已發布。封面未儲存，可從活動詳情重試。'+error.message;}
    await detail(result.id,{seriesFocus:!!occurrence || series,justPublished:!editing});if(state.view==='explore')await loadCards();else if(state.view==='dashboard')await dashboard();toast(coverIssue|| (occurrence?`已儲存第 ${occurrence.position} 場`:editing?'變更已儲存':series?`已發布 ${result.series_count} 場系列活動，每場可獨立管理。`:'活動已發布，邀請夥伴一起出發！'));
  });
}
async function dashboard(){return workspaceUI.show();}
async function notifications(){return inboxUI.show();}
function profile(){return navigate('profile');}
async function returnToProfile(){
  try{
    await profile();
    const shortcuts=$('.profile-shortcuts');
    if(shortcuts){
      shortcuts.tabIndex=-1;
      shortcuts.scrollIntoView({block:'nearest',behavior:'instant'});
      shortcuts.focus({preventScroll:true});
    }
  }catch(e){toast(e.message);}
}
$('#main').addEventListener('click',event=>{
  if(event.target.closest('[data-profile-back]'))returnToProfile();
});

discovery=createDiscovery({metric,state,api,esc,date,modal,toast,empty,bindDetails,activityForm,auth,profile,
  showFavorites:()=>state.user?navigate('dashboard',{workspaceTab:'favorites'}):auth(false,{showFavorites:true}),
  mountToday:container=>workspaceUI.mountToday(container)});
const authProtection=createAuthProtection();
const coordinateUI=coordination({state,api,modal,detail,date,esc,submit,toast,confirm:interfaceUI.confirm,isCurrent:interfaceUI.isCurrent});
const communityUI=createCommunity({api,modal,esc,date,icon,isCurrent:interfaceUI.isCurrent,
  onDispose:interfaceUI.onDispose,detail,submit,toast,returnLabel:activityReturn.label,report:(...args)=>moderationUI.report(...args),
  getUserId:()=>state.user?.id,readChanged:(id,chat,viewer)=>{
    if(state.user?.id!==viewer)return;
    workspaceUI.updateChatUnread(id,chat.unread);
    if(chat.notifications_changed)refreshUnread().catch(()=>{});
  }});
const moderationUI=createModeration({modal,api,esc,date,submit,toast,detail,
  isCurrent:interfaceUI.isCurrent,getUser:()=>state.user});
const creationUI=quickEditor({modal,api,esc,icon,state:{get categories(){return state.categories;},current:interfaceUI.isCurrent},
  submit,confirm:interfaceUI.confirm,toast,openComposer:seed=>activityForm(null,{seed})});
const sessionsUI=createSessions({state,api,esc,navigate,auth,modal,refreshAccount,toast});
const emailUI=createEmail({state,api,esc,navigate,auth,modal,refreshAccount,toast,clearAuthCooldowns:()=>authProtection.clearCredentials()});
const recoveryUI=createRecovery({state,api,esc,modal,auth,navigate,refreshAccount,toast,clearAuthCooldowns:()=>authProtection.clearCredentials()});
const securityUI=createSecurity({state,api,esc,navigate,toast,modal,recover:async()=>{if(await securityUI.canLeave())await recoveryUI.forgot(state.user?.email||'');}});
const profileUI=createProfile({
  manageBlocks:coordinateUI.blocks,metricsPreference:coordinateUI.metricsPreference,metricsAdmin:coordinateUI.metricsAdmin,
  state,api,esc,localDate,refreshAccount,navigate,toast,modal,
  notificationSettings:async()=>{
    await navigate('notifications');
    if(state.view==='notifications')await inboxUI.preferences();
  },
});
const workspaceUI=createWorkspace({state,api,esc,date,openActivity,activityForm,navigate,toast,showFollows:()=>engagementUI.follows(),showCalendar:()=>communityUI.calendar(),downloadCalendar:(id,button)=>engagementUI.downloadCalendar(id,button),bindFavorites:root=>engagementUI.bindFavorites(root),rerun:async id=>{try{const a=await api('/activities/'+id);await activityForm(null,{seed:{...templateFields(a),start:'',end:'',deadline:''}});}catch(error){toast(error.message);}},showScanner:id=>eventsUI.scannerFor(id),showTicket:id=>eventsUI.ticketFor(id)});
const engagementUI=createEngagement({state,api,esc,date,modal,isCurrent:interfaceUI.isCurrent,protect:interfaceUI.protect,onDispose:interfaceUI.onDispose,toast,detail,auth,runAction,confirm:interfaceUI.confirm,refreshUnread,showFavorites:async()=>{document.querySelector('#dialog').close();await navigate('dashboard',{workspaceTab:'favorites'});},refreshWorkspace:favoriteId=>state.view==='dashboard'?workspaceUI.show(undefined,favoriteId):Promise.resolve()});
const eventsUI=createEventTools({state,api,esc,date,modal,isCurrent:interfaceUI.isCurrent,onDispose:interfaceUI.onDispose,toast,detail,activityForm,refreshUnread});
const inboxUI=createInbox({state,api,esc,date,modal,toast,openActivity,refreshUnread,protect:interfaceUI.protect,openCases:()=>moderationUI.mine()});
const pollUnread=()=>{
  if(!state.user||document.hidden)return;
  refreshUnread().catch(()=>inboxUI.disconnected());
  workspaceUI.refreshChatUnread().catch(()=>{});
};
setInterval(pollUnread,30000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden){pollUnread();refreshToday();}});
// Mail clients may reuse an already-open tab. Re-enter the existing, token-clearing
// startup flow when a new account-mail fragment arrives in the same document.
window.addEventListener('hashchange',()=>{
  if(/^#(?:verify-email|confirm-email-change|reset-password)=/.test(location.hash))location.reload();
});

document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>navigate(b.dataset.view).catch(e=>toast(e.message)));
document.querySelectorAll('a[href="#explore"]').forEach(a=>a.onclick=e=>{e.preventDefault();navigate('explore').catch(e=>toast(e.message))});
refreshAccount().then(async()=>{if(navigationRequested)return;if(!await emailUI.start()&&!await recoveryUI.start()&&!navigationRequested){await navigate('explore');const linked=new URLSearchParams(location.search).get('activity');if(linked&&/^\d{1,10}$/.test(linked))await detail(Number(linked));}}).catch(e=>{if(state.view!=='explore')return;interfaceUI.failure('暫時沒有接上好計畫。',e.message,()=>location.reload())});

import {icon} from './discovery.js';
import {profileBackButton} from './interface.js';
const monitor=`<svg class="session-monitor" viewBox="0 0 80 70" fill="none" aria-hidden="true"><rect x="8" y="9" width="64" height="43" rx="4" stroke="currentColor" stroke-width="1.5"/><path d="M30 62h20M40 52v10M8 43h64" stroke="currentColor" stroke-width="1.5"/><circle cx="41" cy="26" r="8" stroke="currentColor"/><path d="m37 26 3 3 5-6" stroke="currentColor" stroke-width="1.5"/></svg>`;
const reasons={signed_out:'已主動登出',remote_logout:'已從其他登入登出',password_changed:'修改密碼後登出',password_reset:'重設密碼後登出',email_changed:'變更信箱後登出',expired:'登入已到期',revoked:'登入已結束'};
export function createSessions({state,api,esc,navigate,auth,modal,refreshAccount,toast}){
  let busy=false,loading=false,generation=0,challengeDirty=false,mode='active',items=[],cursor=null,summary=null;
  const date=value=>value==null?'未記錄':new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(value*1000));
  const connected=uid=>state.view==='sessions'&&state.user?.id===uid;
  function clearChallenge(){const dialog=document.querySelector('#dialog');dialog.close();document.querySelector('#dialog-content').replaceChildren();challengeDirty=false;}
  function canLeave(){if(state.view==='sessions'&&busy){toast('正在更新登入狀態，請稍候。');return false;}return true;}
  function resetState(){if(state.view==='sessions'&&!state.user){state.view='explore';navigate('explore').catch(e=>toast(e.message));}}
  window.addEventListener('beforeunload',e=>{if(state.view==='sessions'&&(busy||challengeDirty)){e.preventDefault();e.returnValue='';}});
  async function expired(error){
    if(error.status!==401)return false;busy=false;loading=false;clearChallenge();await refreshAccount().catch(()=>{state.user=null;});
    document.querySelector('#main').innerHTML='<section class="wrap page"><div class="eyebrow">A FRESH SIGN-IN</div><h1>登入已結束，請重新登入。</h1><p class="help">這次登入可能已到期，或已從其他登入中登出。請重新確認帳號，接續你的計畫。</p><button type="button" class="btn primary" id="sessions-login">重新登入 ↗</button></section>';
    document.querySelector('#sessions-login').onclick=()=>auth();return true;
  }
  function row(record){
    return `<article class="session-row"><div class="session-device-icon" aria-hidden="true">${monitor}</div><div class="session-row-content"><div class="session-row-title"><h3>${esc(record.browser)} · ${esc(record.system)}</h3><span class="badge ${record.active?'':'neutral'}">${record.active?esc(record.device):esc(reasons[record.end_reason]||'登入已結束')}</span></div><p class="session-network">${esc(record.network)}${record.source==='password_change'?' · 密碼更新後建立':''}${record.source==='legacy'?' · 較早的登入':''}</p><dl class="session-times"><div><dt>建立時間</dt><dd>${esc(date(record.created))}</dd></div><div><dt>最近活動</dt><dd>${esc(date(record.last_seen))}</dd></div><div><dt>${record.active?'有效期限':'結束時間'}</dt><dd>${esc(date(record.active?record.expires:record.ended_at))}</dd></div></dl></div>${record.active?`<button class="btn text session-revoke" type="button" data-session-revoke="${esc(record.id)}" aria-label="登出 ${esc(record.browser)} ${esc(record.system)}，建立於 ${esc(date(record.created))}">登出這筆登入 ${icon('arrow')}</button>`:''}</article>`;
  }
  function renderList(){
    document.querySelector('#sessions-list').innerHTML=items.length?items.map(row).join(''):`<div class="empty"><b>${mode==='active'?'目前只有這次登入。':'還沒有結束的登入紀錄。'}</b>${mode==='active'?'其他獨立瀏覽器或裝置登入後，會顯示在這裡。':'成功登入結束或到期後，會保留在這裡供你確認。'}</div>`;
    document.querySelectorAll('[data-session-revoke]').forEach(button=>button.onclick=()=>challenge(items.find(item=>item.id===button.dataset.sessionRevoke)));
  }
  function controls(){
    document.querySelector('#sessions-list').setAttribute('aria-busy',String(loading));
    document.querySelectorAll('[data-session-view]').forEach(button=>{button.classList.toggle('active',button.dataset.sessionView===mode);button.setAttribute('aria-pressed',String(button.dataset.sessionView===mode));button.disabled=busy||loading;});
    document.querySelector('#sessions-refresh').disabled=busy||loading;
    document.querySelector('#sessions-revoke-others').disabled=busy||loading||!summary?.others;
    document.querySelector('#sessions-more').disabled=busy||loading;document.querySelector('#sessions-more').hidden=!cursor;
  }
  async function load(append=false){
    const uid=state.user?.id,request=++generation;loading=true;controls();
    try{
      const result=await api('/sessions?view='+mode+(append&&cursor?'&before='+cursor:''));if(!connected(uid)||request!==generation)return;
      summary=result.summary;items=append?[...items,...result.items]:result.items;cursor=result.next_cursor;
      document.querySelector('#sessions-current').innerHTML=result.current?`<div class="session-current-heading"><span class="badge">目前登入</span><span class="session-current-count">共 ${esc(summary.active)} 筆有效登入</span></div><h2>${esc(result.current.browser)} · ${esc(result.current.system)}</h2><p class="session-network">${esc(result.current.device)} · ${esc(result.current.network)}</p><dl class="session-times"><div><dt>建立時間</dt><dd>${esc(date(result.current.created))}</dd></div><div><dt>最近活動</dt><dd>${esc(date(result.current.last_seen))}</dd></div><div><dt>有效至</dt><dd>${esc(date(result.current.expires))}</dd></div></dl><p class="help">這次登入會保留。若要登出目前瀏覽器，請使用右上角的「登出」。</p>`:'<p class="help">這次登入的詳細資訊尚未記錄，請重新登入建立完整紀錄。</p>';
      document.querySelector('#session-active-count').textContent=summary.others;document.querySelector('#session-history-count').textContent=summary.history;document.querySelector('#sessions-error').textContent='';renderList();
    }catch(e){if(connected(uid)&&request===generation&&!await expired(e)){const error=document.querySelector('#sessions-error');error.textContent=e.message;error.focus();}}
    finally{if(connected(uid)&&request===generation){loading=false;controls();}}
  }
  function challenge(record=null){
    if(busy||loading)return;const uid=state.user.id;
    modal(record?'登出這筆登入？':'登出其他所有登入？',`<div class="session-challenge"><span class="badge neutral">${record?'單筆登出':'保留目前登入'}</span><p class="dialog-lead">${record?esc(record.browser+' · '+record.system)+' 將立即失去登入權限。':'其他有效登入將立即失效，需要重新輸入帳號密碼。'}目前這次登入會保留。</p><p class="help">先確認目前密碼，確保是你本人操作。</p></div><form id="session-challenge-form"><input type="text" value="${esc(state.user.email)}" autocomplete="username" hidden readonly><div class="field"><label for="session-password">目前密碼</label><div class="security-password"><input id="session-password" name="current_password" type="password" required maxlength="128" autocomplete="current-password"><button type="button" class="security-reveal" id="session-reveal" aria-label="顯示目前密碼" aria-pressed="false">顯示</button></div></div><p id="session-challenge-error" class="form-error" role="alert" tabindex="-1"></p><div class="form-actions"><button type="button" class="btn text" id="session-cancel">保留登入</button><button type="submit" class="btn primary" id="session-confirm">${record?'確認登出':'登出其他登入'} ${icon('arrow')}</button></div></form>`);
    const form=document.querySelector('#session-challenge-form'),dialog=document.querySelector('#dialog'),password=form.elements.current_password;
    const cancel=e=>{if(busy)e.preventDefault();};dialog.addEventListener('cancel',cancel);
    dialog.addEventListener('close',()=>{form.reset();challengeDirty=false;dialog.removeEventListener('cancel',cancel);},{once:true});
    form.oninput=()=>{challengeDirty=Boolean(password.value);document.querySelector('#session-challenge-error').textContent='';};
    document.querySelector('#session-reveal').onclick=()=>{const visible=password.type==='password';password.type=visible?'text':'password';const button=document.querySelector('#session-reveal');button.textContent=visible?'隱藏':'顯示';button.setAttribute('aria-label',visible?'隱藏目前密碼':'顯示目前密碼');button.setAttribute('aria-pressed',String(visible));};
    document.querySelector('#session-cancel').onclick=()=>dialog.close();
    form.onsubmit=async e=>{
      e.preventDefault();if(busy)return;busy=true;dialog.querySelectorAll('button,input').forEach(el=>el.disabled=true);controls();
      try{
        const result=await api(record?'/sessions/'+record.id+'/revoke':'/sessions/revoke-others','POST',{current_password:password.value});password.value='';challengeDirty=false;
        if(!connected(uid))return;busy=false;clearChallenge();await load();if(!connected(uid))return;
        const note=document.querySelector('#sessions-feedback');note.textContent=result.revoked?`已登出 ${result.revoked} 筆其他登入，目前登入已保留。`:'其他登入都已結束，目前登入已保留。';note.focus({preventScroll:true});
      }catch(e){if(!await expired(e)&&form.isConnected&&connected(uid)){if(e.status===404){busy=false;clearChallenge();await load();toast(e.message);}else{password.value='';password.type='password';challengeDirty=false;const reveal=document.querySelector('#session-reveal');reveal.textContent='顯示';reveal.setAttribute('aria-label','顯示目前密碼');reveal.setAttribute('aria-pressed','false');const error=document.querySelector('#session-challenge-error');error.textContent=e.message;error.focus();}}}
      finally{busy=false;if(form.isConnected)dialog.querySelectorAll('button,input').forEach(el=>el.disabled=false);if(connected(uid))controls();}
    };password.focus();
  }
  async function show(){
    mode='active';items=[];cursor=null;summary=null;loading=false;
    document.querySelector('#main').innerHTML=`<section class="wrap page profile-page sessions-page">${profileBackButton}<div class="profile-heading"><div class="eyebrow">KNOW YOUR SIGN-INS</div><h1>讓每一次登入，都有跡可循。</h1><p class="subtitle">看清目前的入口，讓不再使用的登入，好好結束。</p></div><div class="profile-layout"><aside class="profile-summary sessions-summary">${monitor}<h2>留住當下，關好其他入口。</h2><p class="profile-summary-email">${esc(state.user.email)}</p><span class="badge">登入與裝置</span><div class="profile-summary-rule"></div><h3>熟悉的登入，安心的連結。</h3><p>瀏覽器資訊可協助你辨識登入。同一瀏覽器的不同分頁，可能共用同一筆登入。</p><button type="button" class="text-link" id="sessions-security">回到帳號安全 ${icon('arrow')}</button><p class="profile-privacy">裝置名稱依瀏覽器資訊推估；網路位址只顯示部分資訊，不判斷所在地。</p></aside><div class="profile-settings"><section class="session-current" id="sessions-current" aria-label="目前登入狀態"><p class="help" role="status">正在讀取登入狀態…</p></section><div class="sessions-toolbar"><div class="sessions-tabs" aria-label="登入紀錄分類"><button type="button" class="tab active" data-session-view="active" aria-pressed="true">其他登入 <span id="session-active-count">—</span></button><button type="button" class="tab" data-session-view="history" aria-pressed="false">登入歷程 <span id="session-history-count">—</span></button></div><button type="button" class="text-link" id="sessions-refresh">重新整理</button></div><div class="sessions-action"><p>不再使用的登入，可以從這裡登出。<br><small>每次操作都會確認目前密碼。</small></p><button type="button" class="btn primary" id="sessions-revoke-others" disabled>登出其他所有登入 ${icon('arrow')}</button></div><p class="email-feedback" id="sessions-feedback" role="status" tabindex="-1"></p><p class="form-error" id="sessions-error" role="alert" tabindex="-1"></p><div id="sessions-list" class="sessions-list" aria-label="登入列表"></div><div class="sessions-more"><button type="button" class="btn" id="sessions-more" hidden>載入更多紀錄 ${icon('arrow')}</button></div><p class="sessions-footnote">紀錄自本功能啟用後累積，保留近 90 天已結束的成功登入；建立順序由新到舊。較早的登入若缺少裝置或建立時間，會標為未記錄。最近活動約每分鐘更新，時間皆為臺北時間。</p></div></div></section>`;
    document.querySelector('#sessions-security').onclick=()=>navigate('security');document.querySelector('#sessions-refresh').onclick=()=>load();document.querySelector('#sessions-more').onclick=()=>load(true);document.querySelector('#sessions-revoke-others').onclick=()=>challenge();
    document.querySelectorAll('[data-session-view]').forEach(button=>button.onclick=()=>{mode=button.dataset.sessionView;cursor=null;items=[];document.querySelector('#sessions-feedback').textContent='';load();});await load();
  }
  return {show,canLeave,resetState};
}

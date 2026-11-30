import {icon} from './discovery.js';
import {profileBackButton} from './interface.js';
export function createEmail({state,api,esc,navigate,auth,modal,refreshAccount,toast,clearAuthCooldowns}){
  let dirty=false,busy=false,generation=0,leaving=null,interval=null,expiry=null,token='';
  const hash=location.hash,kind=hash.startsWith('#verify-email=')?'verify':hash.startsWith('#confirm-email-change=')?'change':null;
  let initial=kind?hash.slice(hash.indexOf('=')+1):'';
  const entry=kind||history.state?.emailLink;
  if(kind)history.replaceState({emailLink:kind},'',location.pathname+location.search);
  const format=value=>new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(value));
  const clear=()=>{document.querySelector('#email-change-form')?.reset();dirty=false;token='';initial='';clearInterval(interval);clearTimeout(expiry);if(history.state?.emailLink)history.replaceState(null,'',location.pathname+location.search);};
  window.addEventListener('beforeunload',e=>{if(['email','email-link'].includes(state.view)&&(dirty||busy)){e.preventDefault();e.returnValue='';}});
  async function canLeave(){
    if(!['email','email-link'].includes(state.view))return true;
    if(busy){toast('正在處理信箱設定，請稍候。');return false;}
    if(!dirty){clear();return true;}
    if(leaving)return leaving;
    leaving=new Promise(resolve=>{
      modal('信箱變更尚未送出',`<p class="dialog-lead">離開後，這次輸入會清除。目前登入信箱不會改變。</p><div class="form-actions"><button type="button" class="btn text" id="email-discard">清除並離開</button><button type="button" class="btn primary" id="email-stay">繼續設定</button></div>`);
      let discard=false;const dialog=document.querySelector('#dialog');dialog.addEventListener('close',()=>{if(discard)clear();leaving=null;resolve(discard);},{once:true});document.querySelector('#email-discard').onclick=()=>{discard=true;dialog.close();};document.querySelector('#email-stay').onclick=()=>dialog.close();document.querySelector('#email-stay').focus();
    });return leaving;
  }
  function resetState(){if(state.view==='email-link'){clear();navigate('explore').catch(e=>toast(e.message));}}
  async function expired(error){
    if(error.status!==401)return false;
    busy=false;clear();await refreshAccount().catch(()=>{state.user=null;});state.view='email-link';
    outcome('請重新登入，接續信箱設定。','目前登入已失效。若已確認信箱變更，請改用新信箱與原密碼登入。');return true;
  }
  async function show(){
    clear();const uid=state.user.id,id=++generation;let info=null,verifyUntil=0,changeUntil=0,loading=true;
    document.querySelector('#main').innerHTML=`<section class="wrap page profile-page email-page">${profileBackButton}<div class="profile-heading"><div class="eyebrow">STAY IN TOUCH, STAY CONNECTED</div><h1>讓每次聯繫，都能找到你。</h1><p class="subtitle">確認你的信箱，讓登入與重要通知，都有安心的落點。</p></div><div class="profile-layout"><aside class="profile-summary email-summary"><div class="email-envelope" aria-hidden="true"><svg viewBox="0 0 80 70" fill="none"><rect x="8" y="15" width="64" height="44" rx="4" stroke="currentColor" stroke-width="1.5"/><path d="m9 17 31 23 31-23M9 58l22-21m40 21L49 37" stroke="currentColor" stroke-width="1.5"/><circle cx="64" cy="15" r="11" fill="#eaf0dd" stroke="currentColor"/><path d="m59 15 3 3 7-7" stroke="currentColor"/></svg></div><h2>一個信箱，接住每個下一步。</h2><p class="profile-summary-email">${esc(state.user.email)}</p><span class="badge">聯絡與登入</span><div class="profile-summary-rule"></div><h3>確認之後，再換個入口。</h3><p>新信箱確認前，原信箱仍可登入。變更完成後，請改用新信箱與原密碼重新登入。</p><button type="button" class="text-link" id="email-security">回到帳號安全 ${icon('arrow')}</button><p class="profile-privacy">確認信有效 30 分鐘。JoinNow 不會要求你在信件中回覆密碼。</p></aside><div class="profile-settings"><section class="profile-section email-verification" aria-label="目前信箱驗證"><div class="profile-section-title"><span>01</span><div><h2>先確認，這個信箱屬於你。</h2><p>信箱驗證與登入密碼分開管理。</p></div></div><div id="email-status" role="status">正在讀取信箱狀態…</div><p id="email-mode" class="help"></p><div class="email-verify-actions"><button type="button" class="btn primary" id="email-verify-send" disabled>寄送驗證信 ${icon('arrow')}</button><button type="button" class="text-link" id="email-refresh">重新整理狀態</button></div><p class="form-error" id="email-verify-error" role="alert" tabindex="-1"></p><p class="email-feedback" id="email-verify-result" role="status" tabindex="-1"></p></section><section id="email-pending" class="email-pending" aria-live="polite"></section><form id="email-change-form" class="profile-section"><div class="profile-section-title"><span>02</span><div><h2>換個信箱，也安心接續。</h2><p>先驗證目前密碼，再到新信箱完成確認。</p></div></div><input type="text" autocomplete="username" value="${esc(state.user.email)}" hidden readonly><label class="field">新的電子郵件<input type="email" name="new_email" required maxlength="200" autocomplete="email" placeholder="you@example.com"></label><label class="field">再次輸入新信箱<input type="email" name="confirm_email" required maxlength="200" autocomplete="off" placeholder="再次確認，避免寄錯信箱"></label><div class="field"><label for="email-password">目前密碼</label><div class="security-password"><input id="email-password" type="password" name="current_password" required maxlength="128" autocomplete="current-password"><button type="button" class="security-reveal" id="email-reveal" aria-label="顯示目前密碼" aria-pressed="false">顯示</button></div></div><div class="email-consequence"><b>確認新信箱後，舊登入會全部登出。</b><p>原密碼與活動資料會保留。原信箱將收到異動通知；舊密碼重設連結與信箱確認連結都會失效。</p></div><p class="help">再次寄送同類確認信後，前一封連結會失效。尚未完成的變更可在這裡取消。</p><p class="form-error" id="email-change-error" role="alert" tabindex="-1"></p><p class="email-feedback" id="email-change-result" role="status" tabindex="-1"></p><div class="email-change-actions"><button type="button" class="btn text" id="email-clear" disabled>清除輸入</button><button type="submit" class="btn primary" id="email-change-send" disabled>寄送新信箱確認信 ${icon('arrow')}</button></div></form></div></div></section>`;
    const form=document.querySelector('#email-change-form'),fields=['new_email','confirm_email','current_password'];
    const connected=()=>state.view==='email'&&state.user?.id===uid&&id===generation&&form.isConnected;
    const hide=()=>{form.elements.current_password.type='password';const el=document.querySelector('#email-reveal');el.textContent='顯示';el.setAttribute('aria-pressed','false');el.setAttribute('aria-label','顯示目前密碼');};
    const update=()=>{
      if(!connected())return;dirty=fields.some(key=>form.elements[key].value.length);
      const disabled=loading||busy;
      const left=Math.max(0,Math.ceil((verifyUntil-Date.now())/1000)),changeLeft=Math.max(0,Math.ceil((changeUntil-Date.now())/1000));
      const verify=document.querySelector('#email-verify-send');verify.disabled=disabled||!info?.mail_available||Boolean(info?.verified_at)||left>0;verify.textContent=info?.verified_at?'信箱已驗證':left?`${left} 秒後可重新寄送`:'寄送驗證信 ↗';
      document.querySelector('#email-refresh').disabled=disabled;
      document.querySelector('#email-change-send').disabled=disabled||!info?.mail_available||changeLeft>0||!fields.every(key=>form.elements[key].value.length>0);
      document.querySelector('#email-change-send').textContent=changeLeft?`${changeLeft} 秒後可再次申請`:'寄送新信箱確認信 ↗';document.querySelector('#email-clear').disabled=disabled||!dirty;
      const cancel=document.querySelector('#email-cancel');if(cancel)cancel.disabled=disabled||dirty;
    };
    const disableForm=value=>{form.querySelectorAll('input,button').forEach(el=>el.disabled=value);update();};
    const lock=value=>{busy=value;disableForm(value);};
    let loadVersion=0;
    const load=async()=>{
      const version=++loadVersion;const value=await api('/email/status');if(!connected()||version!==loadVersion)return;
      info=value;state.user.email_verified_at=info.verified_at;
      if(info.verified_at){document.querySelector('#email-verify-result').textContent='';document.querySelector('#email-verify-error').textContent='';}
      document.querySelector('#email-status').innerHTML=`<span class="badge ${info.verified_at?'':'neutral'}">${info.verified_at?'已驗證':'尚未驗證'}</span><strong class="email-current">${esc(info.email)}</strong><p class="help">${info.verified_at?'驗證完成於 '+esc(format(info.verified_at))+'（臺北時間）':'請完成驗證，確認這個信箱由你持有。目前既有功能仍可使用。'}</p>`;
      document.querySelector('#email-mode').textContent=info.mail_mode==='local'?'本機郵件預覽模式：確認信不會寄往外部信箱。':info.mail_available?'請查看收件匣與垃圾郵件。':'郵件服務尚未啟用，請稍後再試或聯絡管理員。';
      document.querySelector('#email-pending').innerHTML=info.pending?`<span class="badge neutral">等待新信箱確認</span><h3>${esc(info.pending.target_email)}</h3><p>連結有效至 ${esc(format(new Date(info.pending.expires*1000)))}（臺北時間）。目前登入信箱仍為 ${esc(info.email)}。</p><button type="button" class="text-link" id="email-cancel">取消這次信箱變更</button><small>有未送出的輸入時，請先清除，再取消申請。</small>`:'';
      const cancel=document.querySelector('#email-cancel');if(cancel)cancel.onclick=()=>{
        modal('取消這次信箱變更？','<p class="dialog-lead">新信箱確認連結會立即失效，目前登入信箱維持不變。</p><div class="form-actions"><button type="button" class="btn text" id="email-keep">保留申請</button><button type="button" class="btn primary" id="email-confirm-cancel">確定取消</button></div>');
        document.querySelector('#email-keep').onclick=()=>document.querySelector('#dialog').close();
        document.querySelector('#email-confirm-cancel').onclick=async()=>{document.querySelector('#dialog').close();lock(true);try{await api('/email/change/cancel','POST',{});await load();toast('待確認的信箱變更已取消');}catch(e){toast(e.message);}finally{if(connected())lock(false);}};
      };update();
    };
    form.oninput=()=>{document.querySelector('#email-change-error').textContent='';document.querySelector('#email-change-result').textContent='';update();};
    document.querySelector('#email-reveal').onclick=()=>{const el=form.elements.current_password,show=el.type==='password';el.type=show?'text':'password';const button=document.querySelector('#email-reveal');button.textContent=show?'隱藏':'顯示';button.setAttribute('aria-label',show?'隱藏目前密碼':'顯示目前密碼');button.setAttribute('aria-pressed',String(show));};
    document.querySelector('#email-clear').onclick=()=>{form.reset();hide();document.querySelector('#email-change-error').textContent='';document.querySelector('#email-change-result').textContent='';update();form.elements.new_email.focus();};
    document.querySelector('#email-security').onclick=()=>navigate('security');
    document.querySelector('#email-refresh').onclick=async()=>{lock(true);try{await load();}catch(e){if(!await expired(e))toast(e.message);}finally{if(connected())lock(false);}};
    document.querySelector('#email-verify-send').onclick=async()=>{
      lock(true);const error=document.querySelector('#email-verify-error');error.textContent='';try{const result=await api('/email/verify/request','POST',{});if(!connected())return;verifyUntil=Date.now()+60000;const note=document.querySelector('#email-verify-result');note.textContent=info.mail_mode==='local'?'確認信已交由本機郵件預覽處理，不會寄往外部信箱。':result.message;note.focus({preventScroll:true});await load();}catch(e){if(!await expired(e)&&connected()){error.textContent=e.message;error.focus();}}finally{if(connected())lock(false);}
    };
    form.onsubmit=async e=>{
      e.preventDefault();if(loading||busy)return;const error=document.querySelector('#email-change-error');error.textContent='';
      if(form.elements.new_email.value.trim().toLowerCase()!==form.elements.confirm_email.value.trim().toLowerCase()){error.textContent='兩次輸入的新信箱不一致';error.focus();return;}
      const body=Object.fromEntries(fields.map(key=>[key,form.elements[key].value]));lock(true);
      try{const result=await api('/email/change/request','POST',body);if(!connected())return;form.reset();hide();dirty=false;changeUntil=Date.now()+60000;await load();const note=document.querySelector('#email-change-result');note.textContent=(info.mail_mode==='local'?'確認信已交由本機郵件預覽處理。':result.message)+' 原信箱仍可登入，請到新信箱按下確認。';note.focus({preventScroll:true});}
      catch(e){if(!await expired(e)&&connected()){form.elements.current_password.value='';hide();error.textContent=e.message;error.focus();}}
      finally{body.current_password='';if(connected())lock(false);}
    };
    disableForm(true);
    try{await load();}
    catch(e){if(connected()&&!await expired(e)&&connected())document.querySelector('#email-status').textContent=e.message;}
    finally{
      loading=false;
      if(connected()){disableForm(false);interval=setInterval(update,1000);}
    }
  }
  function outcome(title,body,success=false){
    document.querySelector('#main').innerHTML=`<section class="wrap page recovery-page"><div class="recovery-heading"><div class="eyebrow">A CONFIRMED CONNECTION</div><h1>${title}</h1><p>安心的聯繫，從確認信箱開始。</p></div><div class="email-link-panel recovery-panel"><span class="${success?'recovery-check':'badge neutral'}">${success?'✓':'信箱確認'}</span><h2 id="email-link-heading" tabindex="-1">${title}</h2><p class="recovery-intro" role="${success?'status':'alert'}">${body}</p><button class="btn primary" type="button" id="email-link-back">${state.user?'回到信箱設定':'回到登入'} ${icon('arrow')}</button></div></section>`;
    document.querySelector('#email-link-back').onclick=()=>state.user?navigate('email'):auth();document.querySelector('#email-link-heading').focus({preventScroll:true});
  }
  async function start(){
    if(!entry)return false;state.view='email-link';token=initial;initial='';const id=++generation;busy=true;
    document.querySelectorAll('[data-view]').forEach(el=>el.classList.remove('active'));
    document.querySelector('#main').innerHTML='<section class="wrap page"><h1>正在確認信箱連結…</h1><p role="status" class="help">請稍候，確認前不會變更帳號資料。</p></section>';
    try{
      const data={token,purpose:entry},info=await api('/email/validate','POST',data);if(state.view!=='email-link'||generation!==id)return true;
      document.querySelector('#main').innerHTML=`<section class="wrap page recovery-page"><div class="recovery-heading"><div class="eyebrow">ONE MORE STEP, SAFELY CONNECTED</div><h1>${entry==='change'?'確認新信箱，接續下一步。':'確認信箱，讓聯繫更安心。'}</h1><p>只差最後一步，請確認這是你提出的申請。</p></div><div class="email-link-panel recovery-panel"><span class="badge">${entry==='change'?'登入信箱變更':'電子郵件驗證'}</span><h2>${esc(info.target)}</h2><p class="recovery-intro">${entry==='change'?'按下確認後，將使用這個新信箱登入。所有舊登入與重設連結會立即失效，原密碼保持不變。':'按下確認後，這個信箱會標示為已驗證。登入密碼與活動資料不會改變。'}</p><p class="help">如果不是你提出申請，請直接關閉此頁。</p><p class="form-error" id="email-link-error" role="alert" tabindex="-1"></p><button type="button" class="btn primary recovery-primary" id="email-link-confirm">${entry==='change'?'確認變更登入信箱':'確認驗證電子郵件'} ${icon('arrow')}</button></div></section>`;
      busy=false;expiry=setTimeout(()=>{if(state.view==='email-link'&&generation===id&&!busy){clear();outcome('確認連結已到期','請登入後重新寄送確認信。');}},info.expires_in*1000);
      document.querySelector('#email-link-confirm').onclick=async()=>{
        busy=true;const button=document.querySelector('#email-link-confirm');button.disabled=true;button.textContent='正在確認…';
        try{await api('/email/confirm','POST',data);if(entry==='change')clearAuthCooldowns();token='';data.token='';clear();await refreshAccount().catch(()=>{state.user=null;});outcome(entry==='change'?'新信箱已確認，準備重新登入。':'信箱已驗證，安心接續好計畫。',entry==='change'?'請使用新信箱與原密碼重新登入。舊登入與舊連結已失效，活動與偏好都還在。':'電子郵件驗證已完成，你的帳號資料已更新。',true);}
        catch(e){if(state.view==='email-link'){clear();outcome('暫時無法完成確認',esc(e.message));}}
        finally{busy=false;}
      };
    }catch(e){if(state.view==='email-link'){clear();outcome('這個確認連結無法使用',esc(e.message));}}finally{busy=false;}
    return true;
  }
  return {show,start,canLeave,resetState};
}

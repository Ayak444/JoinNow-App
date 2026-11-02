import {icon} from './discovery.js';

const shield=`<svg class="security-shield" viewBox="0 0 80 88" fill="none" aria-hidden="true"><path d="M40 5 69 17v24c0 18-13 31-29 41C24 72 11 59 11 41V17L40 5Z" stroke="currentColor" stroke-width="1.5"/><path d="m28 43 8 8 17-19" stroke="currentColor" stroke-width="2"/><circle cx="40" cy="41" r="21" stroke="currentColor" stroke-opacity=".25"/></svg>`;
export function createSecurity({state,api,esc,navigate,toast,modal,recover}){
  let dirty=false,busy=false,generation=0,leaving=null;
  const format=value=>new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(value));
  window.addEventListener('beforeunload',e=>{if(state.view==='security'&&dirty){e.preventDefault();e.returnValue='';}});
  async function canLeave(){
    if(state.view!=='security')return true;
    if(busy){toast('正在更新密碼，請稍候。');return false;}
    if(!dirty)return true;
    if(leaving)return leaving;
    leaving=new Promise(resolve=>{
      modal('密碼尚未更新',`<p class="dialog-lead">離開後，已輸入的密碼會清除。你的登入密碼仍維持原樣。</p><div class="form-actions"><button class="btn text" id="security-discard" type="button">清除並離開</button><button class="btn primary" id="security-stay" type="button">繼續修改</button></div>`);
      const dialog=document.querySelector('#dialog');let discard=false;
      dialog.addEventListener('close',()=>{if(discard)dirty=false;leaving=null;resolve(discard);},{once:true});
      document.querySelector('#security-stay').onclick=()=>dialog.close();
      document.querySelector('#security-discard').onclick=()=>{discard=true;dialog.close();};
      document.querySelector('#security-stay').focus();
    });
    return leaving;
  }
  async function show(){
    dirty=false;const uid=state.user.id,request=++generation;
    document.querySelector('#main').innerHTML=`<section class="wrap page profile-page security-page"><div class="profile-heading"><div class="eyebrow">PEACE OF MIND, BUILT IN</div><h1>安心出發，從帳號開始。</h1><p class="subtitle">照顧好你的登入，放心接續每一個好計畫。</p></div><div class="profile-layout"><aside class="profile-summary security-summary">${shield}<h2>把安心，留給每次連結。</h2><p class="profile-summary-email">${esc(state.user.email)}</p><span class="badge">帳號安全</span><div class="profile-summary-rule"></div><h3>換個密碼，重新守好入口。</h3><p>更新成功後，其他登入將立即失效。這次登入會換用新的憑證，讓你繼續使用。</p><button class="text-link" id="security-sessions" type="button">登入紀錄與裝置 ${icon('arrow')}</button><button class="text-link" id="security-email" type="button">信箱驗證與變更 ${icon('arrow')}</button><button class="text-link" id="security-profile" type="button">回到個人資料 ${icon('arrow')}</button><p class="profile-privacy">請使用專屬密碼，也別把它分享給活動夥伴。</p></aside><div class="profile-settings"><section class="security-overview" aria-label="帳號安全摘要" id="security-overview" aria-live="polite"><p class="help">正在讀取帳號安全狀態…</p></section><form id="security-form" class="profile-section security-form"><div class="profile-section-title"><span>01</span><div><h2>更新你的登入密碼。</h2><p>先確認是你，再設定一組專屬的新密碼。</p></div></div><input type="text" name="username" value="${esc(state.user.email)}" autocomplete="username" hidden readonly>
    ${[['current_password','目前密碼','current-password'],['new_password','新密碼','new-password'],['confirm_password','再次輸入新密碼','new-password']].map(([name,label,autocomplete])=>`<div class="field"><label for="security-${name}">${label}</label><div class="security-password"><input id="security-${name}" name="${name}" type="password" required maxlength="128" autocomplete="${autocomplete}" ${name!=='current_password'?'aria-describedby="security-rules"':''} spellcheck="false" autocapitalize="none"><button type="button" class="security-reveal" data-password="${name}" aria-label="顯示${label}" aria-pressed="false">顯示</button></div></div>`).join('')}
    <button type="button" class="text-link security-forgot" id="security-forgot">忘記目前密碼？透過信箱重設</button><ul class="security-rules" id="security-rules"><li id="security-length">新密碼為 8～128 個字元</li><li id="security-different">與目前密碼不同</li><li id="security-match">兩次新密碼輸入一致</li></ul><p class="help security-tip">可以使用長片語，混合你容易記住的字詞。不要重複使用其他網站的密碼。</p><div class="security-consequence">${shield}<p><b>更新後，其他登入會登出。</b><span>目前這次登入會保留。其他瀏覽器或分頁若使用舊憑證，需以新密碼重新登入。</span></p></div><p id="security-error" class="form-error" role="alert" tabindex="-1"></p><p id="security-success" class="security-success" role="status" tabindex="-1"></p><div class="security-form-actions"><span id="security-draft-status">密碼不會自動儲存</span><div><button type="button" class="btn text" id="security-reset" disabled>清除輸入</button><button type="submit" class="btn primary" id="security-save" disabled>更新密碼 ${icon('arrow')}</button></div></div></form></div></div></section>`;
    const form=document.querySelector('#security-form'),fields=['current_password','new_password','confirm_password'];
    const hidePasswords=()=>{form.querySelectorAll('[data-password]').forEach(button=>{form.elements[button.dataset.password].type='password';button.textContent='顯示';button.setAttribute('aria-pressed','false');button.setAttribute('aria-label','顯示'+document.querySelector(`label[for="security-${button.dataset.password}"]`).textContent);});};
    const update=()=>{
      const current=form.elements.current_password.value,newValue=form.elements.new_password.value,confirmation=form.elements.confirm_password.value;
      dirty=fields.some(key=>form.elements[key].value.length>0);
      const checks=[Array.from(newValue).length>=8&&Array.from(newValue).length<=128,Boolean(current&&newValue&&current!==newValue),Boolean(newValue&&confirmation===newValue)];
      ['length','different','match'].forEach((key,i)=>{const el=document.querySelector('#security-'+key);el.classList.toggle('met',checks[i]);el.setAttribute('aria-label',el.textContent+(checks[i]?'：已符合':'：尚未符合'));});
      document.querySelector('#security-save').disabled=busy||!checks.every(Boolean)||!current;
      document.querySelector('#security-reset').disabled=busy||!dirty;
      document.querySelector('#security-draft-status').textContent=busy?'正在更新，請稍候…':dirty?'已輸入，尚未更新':'密碼不會自動儲存';
    };
    form.oninput=()=>{document.querySelector('#security-success').textContent='';document.querySelector('#security-error').textContent='';update();};
    form.querySelectorAll('[data-password]').forEach(button=>button.onclick=()=>{const input=form.elements[button.dataset.password],visible=input.type==='password';input.type=visible?'text':'password';button.textContent=visible?'隱藏':'顯示';button.setAttribute('aria-pressed',String(visible));button.setAttribute('aria-label',(visible?'隱藏':'顯示')+document.querySelector(`label[for="security-${button.dataset.password}"]`).textContent);});
    document.querySelector('#security-reset').onclick=()=>{form.reset();hidePasswords();document.querySelector('#security-error').textContent='';document.querySelector('#security-success').textContent='';update();form.elements.current_password.focus();};
    document.querySelector('#security-sessions').onclick=()=>navigate('sessions');
    document.querySelector('#security-email').onclick=()=>navigate('email');
    document.querySelector('#security-profile').onclick=()=>navigate('profile');
    document.querySelector('#security-forgot').onclick=recover;
    form.onsubmit=async e=>{
      e.preventDefault();if(busy)return;update();if(document.querySelector('#security-save').disabled)return;
      const payload=Object.fromEntries(fields.map(key=>[key,form.elements[key].value]));
      const error=document.querySelector('#security-error');error.textContent='';document.querySelector('#security-success').textContent='';
      busy=true;form.querySelectorAll('input,button').forEach(el=>el.disabled=true);update();
      try{
        const result=await api('/security/password','POST',payload);
        if(!form.isConnected||state.user?.id!==uid)return;
        form.reset();hidePasswords();dirty=false;renderOverview(result.security);
        const success=document.querySelector('#security-success');success.textContent='密碼已更新，其他登入已登出。你可以繼續使用目前頁面。';success.focus({preventScroll:true});toast('密碼已更新');
      }catch(e){if(form.isConnected){form.elements.current_password.value='';hidePasswords();error.textContent=e.message;error.focus();}}
      finally{fields.forEach(key=>payload[key]='');busy=false;if(form.isConnected){form.querySelectorAll('input,button').forEach(el=>el.disabled=false);update();}}
    };
    const load=async()=>{try{const result=await api('/security');if(request===generation&&state.view==='security'&&state.user?.id===uid)renderOverview(result);}catch(e){if(request===generation&&state.view==='security'){const overview=document.querySelector('#security-overview');overview.innerHTML=`<p class="help">${esc(e.message)}</p><button type="button" class="text-link" id="security-retry">重新讀取安全狀態</button>`;document.querySelector('#security-retry').onclick=load;}}};
    update();await load();
  }
  function renderOverview(info){document.querySelector('#security-overview').innerHTML=`<div><span class="eyebrow">PASSWORD UPDATED</span><b>${info.password_changed_at?esc(format(info.password_changed_at)):'尚無更新紀錄'}</b><small>密碼最近更新 · 臺北時間</small></div><div><span class="eyebrow">ACTIVE SIGN-INS</span><b>${esc(info.active_sessions)} <span>個有效登入</span></b><small>目前登入有效至 ${esc(format(info.current_session_expires))}</small></div>`;}
  return {show,canLeave};
}

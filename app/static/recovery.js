import {icon} from './discovery.js';

const mark=`<svg class="recovery-mark" viewBox="0 0 160 160" fill="none" aria-hidden="true"><circle cx="80" cy="80" r="68" stroke="currentColor" stroke-opacity=".2"/><path d="M80 12a68 68 0 0 1 68 68M12 80a68 68 0 0 0 68 68" stroke="currentColor"/><circle cx="66" cy="67" r="21" stroke="currentColor" stroke-width="2"/><path d="m81 82 32 32m-9-9 10-10m-20 0 10-10" stroke="currentColor" stroke-width="2"/><path d="M80 1v11m0 136v11M1 80h11m136 0h11" stroke="currentColor"/></svg>`;
export function createRecovery({state,api,esc,modal,auth,navigate,refreshAccount,toast,clearAuthCooldowns}){
  let token='',dirty=false,busy=false,request=0,leaving=null,timer=null,expiryTimer=null,config=null;
  const hasLink=location.hash.startsWith('#reset-password=');
  let initial=hasLink?location.hash.slice('#reset-password='.length):'';
  const recoveryEntry=hasLink||Boolean(history.state?.joinnowReset);
  if(hasLink)history.replaceState({joinnowReset:true},'',location.pathname+location.search);
  const clear=()=>{document.querySelector('#reset-form')?.reset();token='';initial='';dirty=false;clearInterval(timer);clearTimeout(expiryTimer);timer=null;expiryTimer=null;if(history.state?.joinnowReset)history.replaceState(null,'',location.pathname+location.search);};
  const current=id=>state.view==='recovery'&&id===request;
  function shell(heading,lead,content,step=1){
    document.querySelector('#main').innerHTML=`<section class="wrap page recovery-page"><div class="recovery-heading"><div class="eyebrow">A FRESH START, TOGETHER</div><h1>${heading}</h1><p>${lead}</p></div><div class="recovery-layout"><aside class="recovery-story">${mark}<div class="eyebrow">YOUR NEXT GOOD PLAN AWAITS</div><h2>好計畫，<br>等你回來接續。</h2><p>找回登入，讓每一次相約，<br>都能安心繼續。</p><ol aria-label="密碼重設步驟"><li class="${step===1?'active':''}" ${step===1?'aria-current="step"':''}><span>01</span>取得重設連結</li><li class="${step===2?'active':''}" ${step===2?'aria-current="step"':''}><span>02</span>設定新密碼</li></ol><small>如果不是你提出申請，忽略重設信即可。密碼不會因此改變。</small></aside><div class="recovery-content">${content}</div></div></section>`;
  }
  async function canLeave(){
    if(state.view!=='recovery')return true;
    if(busy){toast('正在處理，請稍候。');return false;}
    if(!dirty){clear();return true;}
    if(leaving)return leaving;
    leaving=new Promise(resolve=>{
      modal('新密碼尚未儲存',`<p class="dialog-lead">離開後，已輸入的密碼會清除。你可以稍後重新開啟信中的有效連結。</p><div class="form-actions"><button type="button" class="btn text" id="recovery-discard">清除並離開</button><button type="button" class="btn primary" id="recovery-stay">繼續設定</button></div>`);
      let discard=false;const dialog=document.querySelector('#dialog');
      dialog.addEventListener('close',()=>{if(discard)clear();leaving=null;resolve(discard);},{once:true});
      document.querySelector('#recovery-discard').onclick=()=>{discard=true;dialog.close();};document.querySelector('#recovery-stay').onclick=()=>dialog.close();document.querySelector('#recovery-stay').focus();
    });return leaving;
  }
  window.addEventListener('beforeunload',e=>{if(state.view==='recovery'&&(dirty||busy)){e.preventDefault();e.returnValue='';}});
  function resetState(){clear();if(state.view==='recovery')navigate('explore').catch(e=>toast(e.message));return true;}
  async function forgot(email=''){
    if(!await canLeave())return;clear();document.querySelector('#dialog').close();document.querySelector('#dialog-content').replaceChildren();state.view='recovery';const id=++request;
    document.querySelectorAll('[data-view]').forEach(el=>el.classList.remove('active'));
    shell('找回登入，重新出發。','一封重設信，接回你的每一個好計畫。',`<div class="recovery-panel"><span class="badge">STEP 01 · 找回帳號</span><h2>你的登入信箱是？</h2><p class="recovery-intro">輸入註冊時使用的信箱，我們會提供設定新密碼的連結。</p><form id="forgot-form"><label class="field">電子郵件<input type="email" name="email" value="${esc(email)}" required maxlength="200" autocomplete="username" placeholder="you@example.com"></label><p class="help" id="recovery-mode" role="status">正在確認郵件服務…</p><p class="form-error" id="forgot-error" role="alert" tabindex="-1"></p><p class="recovery-notice" id="forgot-result" role="status" tabindex="-1"></p><button class="btn primary recovery-primary" type="submit" id="forgot-send" disabled>寄送重設連結 ${icon('arrow')}</button><p class="recovery-quiet">連結有效 30 分鐘，只能使用一次。重設完成前，原密碼仍可登入。</p></form><button class="text-link recovery-back" type="button" id="recovery-login">回到登入 ${icon('arrow')}</button></div>`);
    document.querySelector('#recovery-login').onclick=()=>auth();
    const form=document.querySelector('#forgot-form'),button=document.querySelector('#forgot-send');
    let cooldown=0;
    const updateButton=()=>{const left=Math.max(0,Math.ceil((cooldown-Date.now())/1000));button.disabled=busy||!config?.available||left>0;button.textContent=busy?'正在處理…':left?`${left} 秒後可再次寄送`:'寄送重設連結 ↗';};
    try{config=await api('/password-reset/config');if(!current(id))return;document.querySelector('#recovery-mode').textContent=config.mode==='local'?'本機郵件預覽模式：信件不會寄往外部信箱。':config.available?'請同時查看收件匣與垃圾郵件。':'郵件服務尚未啟用，請稍後再試或聯絡管理員。';updateButton();}
    catch(e){if(current(id)){document.querySelector('#recovery-mode').textContent=e.message;document.querySelector('#recovery-mode').insertAdjacentHTML('afterend','<button class="text-link" type="button" id="recovery-retry">重新確認郵件服務</button>');document.querySelector('#recovery-retry').onclick=()=>forgot(form.elements.email.value);}}
    if(!current(id))return;
    form.onsubmit=async e=>{
      e.preventDefault();if(button.disabled)return;
      busy=true;form.elements.email.disabled=true;updateButton();const error=document.querySelector('#forgot-error');error.textContent='';
      try{const result=await api('/password-reset/request','POST',{email:form.elements.email.value});if(!current(id))return;const note=document.querySelector('#forgot-result');note.textContent=config.mode==='local'?'若此信箱已註冊，重設信會出現在本機郵件預覽中；此模式不會寄往外部信箱。':result.message;note.focus({preventScroll:true});cooldown=Date.now()+60000;clearInterval(timer);timer=setInterval(updateButton,1000);}
      catch(e){if(current(id)){error.textContent=e.message;error.focus();}}
      finally{busy=false;if(current(id)){form.elements.email.disabled=false;updateButton();}}
    };
  }
  function invalid(message='這個重設連結已失效或無法使用。'){
    clear();shell('重新取得，一樣能接續。','連結有期限，你的好計畫還在。',`<div class="recovery-panel recovery-outcome"><span class="badge neutral">重新取得連結</span><h2>讓我們再寄一封。</h2><p role="alert">${esc(message)}</p><p class="help">請開啟信中的完整連結。若剛才已完成重設，可直接使用新密碼登入。</p><button type="button" class="btn primary" id="recovery-again">重新申請重設連結 ${icon('arrow')}</button><button type="button" class="text-link recovery-back" id="recovery-login">回到登入 ${icon('arrow')}</button></div>`,2);
    document.querySelector('#recovery-again').onclick=()=>forgot();document.querySelector('#recovery-login').onclick=()=>auth();
  }
  async function start(){
    if(!recoveryEntry)return false;
    state.view='recovery';token=initial;initial='';const id=++request;
    shell('設定新密碼，安心再出發。','換一組專屬密碼，接續每個值得一起的計畫。','<div class="recovery-panel"><p class="help" role="status">正在確認重設連結…</p></div>',2);
    busy=true;
    try{
      const info=await api('/password-reset/validate','POST',{token});if(!current(id))return true;
      const until=new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(info.expires_at));
      shell('設定新密碼，安心再出發。','換一組專屬密碼，接續每個值得一起的計畫。',`<div class="recovery-panel"><span class="badge">STEP 02 · 設定密碼</span><h2>一組密碼，一個新開始。</h2><p class="recovery-intro">此連結有效至 ${esc(until)}（臺北時間），只能使用一次。</p><form id="reset-form">${[['new_password','新密碼'],['confirm_password','再次輸入新密碼']].map(([name,label])=>`<div class="field"><label for="reset-${name}">${label}</label><div class="security-password"><input type="password" id="reset-${name}" name="${name}" required maxlength="128" autocomplete="new-password" aria-describedby="reset-rules" spellcheck="false" autocapitalize="none"><button type="button" class="security-reveal" data-reset-reveal="${name}" aria-label="顯示${label}" aria-pressed="false">顯示</button></div></div>`).join('')}<ul class="security-rules" id="reset-rules"><li id="reset-length">新密碼為 8～128 個字元</li><li id="reset-match">兩次輸入一致</li></ul><div class="recovery-notice">重設成功後，所有舊登入與其他重設連結會立即失效。請使用新密碼重新登入。</div><p class="form-error" id="reset-error" role="alert" tabindex="-1"></p><div class="recovery-reset-actions"><button class="btn text" id="reset-clear" type="button" disabled>清除輸入</button><button class="btn primary" id="reset-save" type="submit" disabled>儲存新密碼 ${icon('arrow')}</button></div></form><button class="text-link recovery-back" type="button" id="recovery-login">回到登入 ${icon('arrow')}</button></div>`,2);
      const form=document.querySelector('#reset-form'),save=document.querySelector('#reset-save');
      const update=()=>{const password=form.elements.new_password.value,confirm=form.elements.confirm_password.value;dirty=Boolean(password||confirm);const length=Array.from(password).length>=8&&Array.from(password).length<=128,match=Boolean(password&&password===confirm);document.querySelector('#reset-length').classList.toggle('met',length);document.querySelector('#reset-match').classList.toggle('met',match);save.disabled=busy||!length||!match;document.querySelector('#reset-clear').disabled=busy||!dirty;};
      const hide=()=>form.querySelectorAll('[data-reset-reveal]').forEach(button=>{form.elements[button.dataset.resetReveal].type='password';button.textContent='顯示';button.setAttribute('aria-pressed','false');button.setAttribute('aria-label','顯示'+document.querySelector(`label[for="reset-${button.dataset.resetReveal}"]`).textContent);});
      form.oninput=()=>{document.querySelector('#reset-error').textContent='';update();};
      form.querySelectorAll('[data-reset-reveal]').forEach(button=>button.onclick=()=>{const input=form.elements[button.dataset.resetReveal],show=input.type==='password';input.type=show?'text':'password';button.textContent=show?'隱藏':'顯示';button.setAttribute('aria-pressed',String(show));button.setAttribute('aria-label',(show?'隱藏':'顯示')+document.querySelector(`label[for="reset-${button.dataset.resetReveal}"]`).textContent);});
      document.querySelector('#reset-clear').onclick=()=>{form.reset();hide();document.querySelector('#reset-error').textContent='';update();form.elements.new_password.focus();};
      document.querySelector('#recovery-login').onclick=()=>auth();
      form.onsubmit=async e=>{
        e.preventDefault();if(save.disabled)return;busy=true;form.querySelectorAll('input,button').forEach(el=>el.disabled=true);save.textContent='正在儲存…';
        try{
          await api('/password-reset/confirm','POST',{token,new_password:form.elements.new_password.value,confirm_password:form.elements.confirm_password.value});
          if(!current(id))return;clearAuthCooldowns();form.reset();clear();await refreshAccount().catch(()=>{state.user=null;});
          shell('密碼已更新，好計畫繼續。','重新登入，就能接回你的下一個一起。',`<div class="recovery-panel recovery-outcome"><span class="recovery-check" aria-hidden="true">✓</span><h2 tabindex="-1" id="reset-done">新密碼已準備好。</h2><p role="status">舊登入與重設連結已失效。請使用新密碼登入，活動與偏好都還在。</p><button type="button" class="btn primary" id="recovery-login">使用新密碼登入 ${icon('arrow')}</button></div>`,2);document.querySelector('#reset-done').focus({preventScroll:true});document.querySelector('#recovery-login').onclick=()=>auth();
        }catch(e){if(current(id)){if(e.message.includes('重設連結'))invalid(e.message);else{const error=document.querySelector('#reset-error');error.textContent=e.message;error.focus();}}}
        finally{busy=false;if(form.isConnected){form.querySelectorAll('input,button').forEach(el=>el.disabled=false);save.innerHTML=`儲存新密碼 ${icon('arrow')}`;update();}}
      };
      busy=false;update();
      expiryTimer=setTimeout(()=>{if(current(id)&&!busy)invalid('這個重設連結已到期，請重新申請。');},info.expires_in*1000);
    }catch(e){if(current(id))invalid(e.message);}
    finally{busy=false;}
    return true;
  }
  return {forgot,start,canLeave,resetState};
}

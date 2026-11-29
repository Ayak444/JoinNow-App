export function createAuthProtection(){
  const deadlines=new Map();let disposeCurrent=()=>{},pending=false;
  const credentialKey=(register,email)=>`${register?'register':'login'}:credential:${email.trim().toLowerCase()}`;
  const sourceKey=register=>`${register?'register':'login'}:source`;
  const clearCredentials=()=>{for(const key of deadlines.keys())if(key.includes(':credential:'))deadlines.delete(key);};
  function mount(form,register,callback){
    disposeCurrent();for(const [key,deadline] of deadlines)if(deadline<=performance.now())deadlines.delete(key);
    const dialog=document.querySelector('#dialog'),submit=form.querySelector('[type=submit]'),error=form.querySelector('.form-error');
    error.id='auth-error';error.tabIndex=-1;
    const notice=document.createElement('section');notice.className='auth-wait';notice.id='auth-wait';notice.setAttribute('aria-label','稍後重試');
    notice.innerHTML='<div class="auth-wait-title"><span class="auth-wait-dot" aria-hidden="true"></span><b>先停一下，稍後再試。</b><span id="auth-countdown" aria-hidden="true"></span></div><p id="auth-wait-description" role="status"></p><progress max="1" value="0" aria-hidden="true"></progress><p class="auth-wait-help">這是暫時的保護。若忘記密碼，可以透過下方連結重新設定。</p>';
    error.after(notice);
    const password=form.elements.password, confirmation=form.elements.confirm_password;
    password.setAttribute('aria-describedby','auth-error auth-wait-description');
    confirmation?.setAttribute('aria-describedby','auth-error');
    let disposed=false,timer=null,lastDeadline=0,waitStarted=0;
    function update(){
      if(disposed)return;
      const deadline=Math.max(deadlines.get(sourceKey(register))||0,deadlines.get(credentialKey(register,form.elements.email.value))||0),left=Math.max(0,Math.ceil((deadline-performance.now())/1000));
      submit.disabled=pending||left>0;submit.textContent=pending?(register?'正在建立帳號…':'正在確認登入…'):left?(left>=60?`${Math.ceil(left/60)} 分鐘後可重試`:`${left} 秒後可重試`):register?'建立帳號 ↗':'登入 ↗';
      notice.hidden=!left;
      if(left){
        if(lastDeadline!==deadline){lastDeadline=deadline;waitStarted=performance.now();notice.querySelector('[role=status]').textContent=`請等待約 ${left>=60?Math.ceil(left/60)+' 分鐘':left+' 秒'}後再試，這段時間不需要重複送出。`;}
        notice.querySelector('#auth-countdown').textContent=left>=60?`${Math.floor(left/60)} 分 ${String(left%60).padStart(2,'0')} 秒`:`${left} 秒`;
        const progress=notice.querySelector('progress');progress.max=Math.max(1,(deadline-waitStarted)/1000);progress.value=Math.min(progress.max,left);
      }else if(lastDeadline){lastDeadline=0;error.textContent='現在可以重新嘗試。';error.classList.add('auth-ready');}
    }
    const dispose=()=>{if(disposed)return;disposed=true;clearInterval(timer);password.value='';if(confirmation)confirmation.value='';pending=false;dialog.removeEventListener('cancel',preventCancel);dialog.removeEventListener('close',dispose);};
    const preventCancel=e=>{if(pending)e.preventDefault();};dialog.addEventListener('cancel',preventCancel);dialog.addEventListener('close',dispose);
    form.addEventListener('input',()=>{confirmation?.removeAttribute('aria-invalid');error.textContent='';error.classList.remove('auth-ready');update();});
    form.onsubmit=async event=>{
      event.preventDefault();update();if(pending||submit.disabled)return;
      if(confirmation&&confirmation.value!==password.value){
        error.textContent='兩次輸入的密碼不一致，請重新確認。';
        confirmation.setAttribute('aria-invalid','true');
        confirmation.focus();
        return;
      }
      const data=Object.fromEntries(new FormData(form)),requestedEmail=data.email;
      pending=true;error.textContent='';error.classList.remove('auth-ready');dialog.querySelectorAll('input,button').forEach(el=>el.disabled=true);update();
      try{await callback(data);}
      catch(e){
        if(disposed||!form.isConnected)return;
        password.value='';
        if(confirmation)confirmation.value='';
        if(e.status===429&&e.code==='auth_rate_limited'&&e.retryAfter>0){
          const key=e.scope==='credential'?credentialKey(register,requestedEmail):sourceKey(register);deadlines.set(key,performance.now()+e.retryAfter*1000);
          update();notice.tabIndex=-1;notice.focus({preventScroll:true});
        }else{error.textContent=e.message;error.focus();}
      }finally{
        data.password='';if(confirmation)data.confirm_password='';pending=false;
        if(!disposed&&form.isConnected){dialog.querySelectorAll('input,button').forEach(el=>el.disabled=false);update();}
      }
    };
    if(register)notice.querySelector('.auth-wait-help').textContent='這是暫時的保護。若已經有帳號，可以切換到登入繼續使用。';
    disposeCurrent=dispose;timer=setInterval(update,1000);update();
  }
  return {mount,dispose:()=>disposeCurrent(),busy:()=>pending,clearCredentials};
}

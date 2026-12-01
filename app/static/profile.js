import {icon} from './discovery.js';

const weekdays=['星期一','星期二','星期三','星期四','星期五','星期六','星期日'];
function weeklySlot(slot,esc){
  return `<fieldset class="profile-weekly-slot" data-weekly-slot><legend class="sr-only">每週空檔</legend>
    <label class="field">星期<select data-weekly-day>${weekdays.map((day,index)=>`<option value="${index}" ${index===slot.day?'selected':''}>${day}</option>`).join('')}</select></label>
    <label class="field">開始時間<input type="time" data-weekly-start value="${esc(slot.start)}" required></label>
    <label class="field">結束時間<input type="time" data-weekly-end value="${esc(slot.end)}" required></label>
    <button type="button" class="btn text" data-weekly-remove aria-label="移除這組空檔">移除</button>
  </fieldset>`;
}

function settingsShortcuts(admin){
  const groups=[
    ['account','帳號與登入',[['email','信箱驗證與變更'],['security','帳號安全'],['sessions','登入紀錄與裝置']]],
    ['notifications','通知與提醒',[['reminders','提醒設定'],['notifications','通知中心']]],
    ['privacy','隱私與資料',[['metrics','使用統計與隱私'],['export','下載我的資料'],['blocks','已封鎖的使用者'],...(admin?[['metrics-admin','營運統計']]:[])]],
  ];
  return `<nav class="profile-shortcuts" aria-label="帳號設定捷徑">${groups.map(([key,title,buttons])=>`
    <div class="profile-shortcut-group" role="group" aria-labelledby="profile-shortcut-${key}">
      <h2 id="profile-shortcut-${key}">${title}</h2>
      <div class="profile-shortcut-buttons">${buttons.map(([id,label])=>`<button type="button" id="profile-${id}">${label}</button>`).join('')}</div>
    </div>`).join('')}</nav>`;
}

export function createProfile({manageBlocks,metricsPreference,metricsAdmin,state,api,esc,refreshAccount,navigate,toast,modal,notificationSettings}){
  let dirty=false,loading=false,generation=0,base=null;
  let leaving=null;
  const canLeave=async()=>{
    if(state.view!=='profile')return true;
    if(loading){toast('正在儲存，請稍候。');return false;}
    if(!dirty)return true;
    if(leaving)return leaving;
    leaving=new Promise(resolve=>{
      modal('還有一點修改，尚未儲存。',`<p class="dialog-lead">離開後，這次修改將不會保留。你可以回到設定繼續編輯。</p><div class="form-actions"><button type="button" class="btn text" id="profile-discard">放棄修改並離開</button><button type="button" class="btn primary" id="profile-stay" autofocus>繼續編輯</button></div>`);
      const dialog=document.querySelector('#dialog');let discard=false;
      dialog.addEventListener('close',()=>{if(discard)dirty=false;leaving=null;resolve(discard);},{once:true});
      document.querySelector('#profile-stay').onclick=()=>dialog.close();
      document.querySelector('#profile-discard').onclick=()=>{discard=true;dialog.close();};
      document.querySelector('#profile-stay').focus();
    });
    return leaving;
  };
  window.addEventListener('beforeunload',e=>{if(state.view==='profile'&&dirty){e.preventDefault();e.returnValue='';}});
  async function show(){
    const uid=state.user?.id,request=++generation;if(!uid)return;
    try{const response=await api('/me');if(state.view!=='profile'||request!==generation||state.user?.id!==uid)return;state.user=response.user;base=response.user;dirty=false;render();}
    catch(e){if(state.view==='profile'){document.querySelector('#main').innerHTML=`<section class="wrap page"><h1>個人資料與偏好</h1><div class="empty"><b>暫時無法載入設定</b>${esc(e.message)}</div><button id="profile-retry" class="btn">重新載入</button></section>`;document.querySelector('#profile-retry').onclick=show;}}
  }
  function render(){
    const u=base,p=u.preferences;
    document.querySelector('#main').innerHTML=`<section class="wrap page profile-page"><div class="profile-heading"><div class="eyebrow">A LITTLE MORE YOU</div><h1>讓每次相遇，更像你。</h1><p class="subtitle">整理你的喜好與步調，讓下一個好計畫，來得剛剛好。</p></div>${settingsShortcuts(u.role==='ADMIN')}<nav class="profile-section-nav" aria-label="個人設定段落"><button type="button" data-profile-section="0">個人資料</button><button type="button" data-profile-section="1">興趣與距離</button><button type="button" data-profile-section="2">每週固定空檔</button></nav><div class="profile-layout"><aside class="profile-summary"><div class="profile-monogram" id="profile-monogram">${esc(u.name.slice(0,1))}</div><h2 id="profile-name-preview">${esc(u.name)}</h2><p class="profile-summary-email">${esc(u.email)}</p><span class="badge">我的個人設定</span><div class="profile-summary-rule"></div><div class="eyebrow">YOUR COMMON GROUND</div><h3>從喜歡的事，開始連結。</h3><p>興趣與距離會用來安排活動推薦。想找特定時段，可到探索頁的更多篩選。</p><p class="profile-privacy">${icon('pin')}探索起點只保留在搜尋頁。你主動儲存的常用地點可在設定起點時管理。</p></aside><form id="profile-settings" class="profile-settings"><section class="profile-section"><div class="profile-section-title"><span>01</span><div><h2>先從認識你開始。</h2><p>名稱會顯示在活動成員與申請資訊中。</p></div></div><label class="field">顯示名稱<input name="name" maxlength="40" required autocomplete="nickname" value="${esc(u.name)}"><small>1～40 字，讓夥伴知道怎麼稱呼你。</small></label><label class="field">電子郵件<input type="email" readonly value="${esc(u.email)}" aria-describedby="profile-email-help"><small id="profile-email-help">登入帳號。<button type="button" class="text-link" id="profile-change-email">變更信箱 ${icon('arrow')}</button></small></label><label class="field">個人介紹（選填）<textarea name="bio" maxlength="300" rows="4" placeholder="喜歡的事、擅長的活動，或想嘗試的新計畫…">${esc(u.bio||'')}</textarea><small><span id="profile-bio-count">${(u.bio||'').length}</span> / 300 字 · 目前僅你自己可見，不會傳送給 AI。</small></label></section>
      <section class="profile-section"><div class="profile-section-title"><span>02</span><div><h2>把推薦，調成你的頻率。</h2><p>可以複選，也可以先留白，慢慢探索。</p></div></div><fieldset class="interest-fields"><legend>有興趣的活動</legend><div class="profile-categories">${state.categories.map(c=>`<label class="interest-chip"><input name="categories" type="checkbox" value="${esc(c)}" ${(p.categories||[]).includes(c)?'checked':''}><span>${esc(c)}</span></label>`).join('')}</div></fieldset><div class="profile-choice-tools"><button type="button" id="profile-all" class="text-link">全選興趣</button><button type="button" id="profile-none" class="text-link">清除興趣</button><span id="profile-interest-count"></span></div><label class="field">偏好距離上限（公里）<input type="number" name="max_distance" min="0.1" max="500" step="0.1" required value="${esc(p.max_distance??10)}"><small>0.1～500 公里。範圍內依遠近加分，不會自動隱藏較遠活動。實際範圍請在探索頁設定。</small></label></section>
      <section class="profile-section"><div class="profile-section-title"><span>03</span><div><h2 id="profile-weekly-heading" tabindex="-1">每週固定空檔</h2><p>在探索頁可一鍵顯示整場時間符合空檔的活動。以臺北時間計算，結束早於開始會算到隔天。</p></div></div>
      <div id="profile-weekly-slots">${(p.weekly_availability||[]).map(slot=>weeklySlot(slot,esc)).join('')}</div>
      <button class="btn outline" type="button" id="profile-add-weekly">新增空檔</button></section>
      <div id="profile-error" class="form-error" role="alert" tabindex="-1"></div><div class="profile-save-bar"><div><b id="profile-save-status" role="status">設定已載入</b><span>儲存後可在探索頁使用最新偏好。</span></div><div><button type="button" id="profile-reset" class="btn text" disabled>還原修改</button><button type="submit" id="profile-save" class="btn primary" disabled>儲存設定 ${icon('arrow')}</button></div></div></form></div></section>`;
    document.querySelector('#profile-blocks').onclick=manageBlocks;
    document.querySelector('#profile-metrics').onclick=metricsPreference;
    const exportButton=document.querySelector('#profile-export');
    exportButton.onclick=async()=>{
      exportButton.disabled=true;
      try{
        const data=await api('/account/export');
        if(!exportButton.isConnected||state.user?.id!==u.id)return;
        const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
        const link=document.createElement('a');
        link.href=url;link.download='joinnow-my-data.json';
        document.body.append(link);link.click();link.remove();
        setTimeout(()=>URL.revokeObjectURL(url),1000);
        toast('個人資料已準備下載，請妥善保存。');
      }catch(e){
        if(exportButton.isConnected)toast(e.message);
      }finally{
        exportButton.disabled=false;
        if(exportButton.isConnected)exportButton.focus({preventScroll:true});
      }
    };

    document.querySelector('#profile-metrics-admin')?.addEventListener('click',metricsAdmin);
    const form=document.querySelector('#profile-settings');
    const slots=form.querySelector('#profile-weekly-slots');
    const add=form.querySelector('#profile-add-weekly');
    const weekly=()=>[...slots.querySelectorAll('[data-weekly-slot]')].map(slot=>({
      day:Number(slot.querySelector('[data-weekly-day]').value),
      start:slot.querySelector('[data-weekly-start]').value,
      end:slot.querySelector('[data-weekly-end]').value,
    }));
    const snapshot=()=>JSON.stringify({name:form.elements.name.value,bio:form.elements.bio.value,categories:new FormData(form).getAll('categories'),max_distance:form.elements.max_distance.value,weekly:weekly()});
    const initial=snapshot();
    const update=()=>{dirty=snapshot()!==initial;document.querySelector('.profile-save-bar').classList.toggle('is-dirty',dirty);document.querySelector('#profile-save-status').textContent=dirty?'有尚未儲存的修改':'設定已載入';document.querySelector('#profile-save').disabled=!dirty||loading;document.querySelector('#profile-reset').disabled=!dirty||loading;document.querySelector('#profile-bio-count').textContent=form.elements.bio.value.length;document.querySelector('#profile-name-preview').textContent=form.elements.name.value.trim()||'你的名稱';document.querySelector('#profile-monogram').textContent=form.elements.name.value.trim().slice(0,1)||'你';document.querySelector('#profile-interest-count').textContent=`已選 ${new FormData(form).getAll('categories').length} 個興趣`;};
    form.oninput=update;form.onchange=update;
    const updateWeekly=()=>{add.disabled=slots.children.length>=14;update();};
    add.onclick=()=>{
      slots.insertAdjacentHTML('beforeend',weeklySlot({day:0,start:'18:00',end:'21:00'},esc));
      slots.lastElementChild.querySelector('select').focus();
      updateWeekly();
    };
    slots.onclick=event=>{
      const remove=event.target.closest('[data-weekly-remove]');
      if(!remove)return;
      const row=remove.closest('[data-weekly-slot]');
      const neighbor=row.nextElementSibling||row.previousElementSibling;
      row.remove();updateWeekly();(neighbor?.querySelector('[data-weekly-remove]')||add).focus({preventScroll:true});
    };
    document.querySelector('#profile-all').onclick=()=>{form.querySelectorAll('[name=categories]').forEach(el=>el.checked=true);update();};
    document.querySelector('#profile-none').onclick=()=>{form.querySelectorAll('[name=categories]').forEach(el=>el.checked=false);update();};
    document.querySelector('#profile-reset').onclick=()=>{
      form.reset();slots.innerHTML=(p.weekly_availability||[]).map(slot=>weeklySlot(slot,esc)).join('');
      document.querySelector('#profile-error').textContent='';updateWeekly();
    };
    document.querySelector('#profile-sessions').onclick=()=>navigate('sessions');
    document.querySelector('#profile-email').onclick=()=>navigate('email');document.querySelector('#profile-change-email').onclick=()=>navigate('email');
    document.querySelector('#profile-reminders').onclick=()=>notificationSettings().catch(e=>toast(e.message));
    document.querySelectorAll('[data-profile-section]').forEach(button=>button.onclick=()=>{const heading=form.querySelectorAll('.profile-section-title h2')[Number(button.dataset.profileSection)];heading.tabIndex=-1;heading.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});heading.focus({preventScroll:true});});
    document.querySelector('#profile-security').onclick=()=>navigate('security');
    document.querySelector('#profile-notifications').onclick=()=>navigate('notifications');
    form.onsubmit=async e=>{
      e.preventDefault();if(loading)return;
      const error=document.querySelector('#profile-error');error.textContent='';
      loading=true;form.querySelectorAll('input,textarea,button,select').forEach(el=>el.disabled=true);
      // Disabled controls are omitted by FormData; read checked inputs directly.
      const chosen=[...form.querySelectorAll('[name=categories]:checked')].map(el=>el.value);
      try{
        const result=await api('/profile','PATCH',{name:form.elements.name.value,bio:form.elements.bio.value,preferences:{categories:chosen,max_distance:Number(form.elements.max_distance.value),weekly_availability:weekly()}});
        if(!form.isConnected||state.user?.id!==u.id)return;
        state.user=result.user;base=result.user;dirty=false;loading=false;render();
        const status=document.querySelector('#profile-save-status');status.textContent='已儲存，推薦將依新偏好更新';status.tabIndex=-1;status.focus({preventScroll:true});
        await refreshAccount().catch(()=>{});toast('個人資料與偏好已儲存');
      }catch(e){if(form.isConnected){error.textContent=e.message;error.focus();}}
      finally{loading=false;if(form.isConnected){form.querySelectorAll('input,textarea,button,select').forEach(el=>el.disabled=false);updateWeekly();}}
    };updateWeekly();
  }
  return {show,canLeave};
}

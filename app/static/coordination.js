const el=(s,root=document)=>root.querySelector(s);
const answers={yes:'可以參加',maybe:'可能可以',no:'無法參加'};
const states={good:'順利',mixed:'普通',poor:'不順利'};
const dayFormat=new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',weekday:'short',month:'numeric',day:'numeric'});
const timeFormat=new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
function slotTime(slot,date){
  const from=new Date(slot.start),to=new Date(slot.finish);
  const day=dayFormat.format(from);
  return day===dayFormat.format(to)?[day,timeFormat.format(from)+'–'+timeFormat.format(to)]:
    [day,date(slot.start)+' ～ '+date(slot.finish)];
}
export const imageField='<label class="field wide">圖片（選填）<input type="file" accept="image/jpeg,image/png,image/webp" data-image-file><small>JPEG、PNG 或 WebP，最大 2 MB。</small></label>';
export function readImage(input){
  const file=input?.files[0];
  if(!file)return Promise.resolve(null);
  if(file.size>2*1024*1024)return Promise.reject(new Error('圖片超過 2 MB，請選擇較小的檔案。'));
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve({type:file.type,content:String(reader.result).split(',')[1]});
    reader.onerror=()=>reject(new Error('讀取圖片失敗，請重新選擇。'));
    reader.readAsDataURL(file);
  });
}
export function showImage(image,payload){
  const bytes=Uint8Array.from(atob(payload.content),c=>c.charCodeAt(0));
  const url=URL.createObjectURL(new Blob([bytes],{type:'image/jpeg'}));
  image.onload=image.onerror=()=>URL.revokeObjectURL(url);
  image.src=url;
}
export function slotEditor(root,slots=[]){
  const rows=el('[data-slot-rows]',root);
  const add=el('[data-add-slot]',root);
  function update(){add.disabled=rows.children.length>=5;}
  function row(slot={}){
    const group=document.createElement('fieldset');
    group.className='slot-row';
    group.innerHTML='<legend>候選時段</legend><label class="field">開始（臺北）<input type="datetime-local" data-start></label><label class="field">結束（臺北）<input type="datetime-local" data-finish></label><button type="button" class="btn text" data-remove>移除此時段</button>';
    for(const key of ['start','finish'])el('[data-'+key+']',group).value=(slot[key]||'').slice(0,16);
    el('[data-remove]',group).onclick=()=>{group.remove();update();root.dispatchEvent(new Event('input',{bubbles:true}));};
    rows.append(group);update();
    return group;
  }
  for(const slot of slots)row(slot);
  add.onclick=()=>{
    const group=row();
    const pending=add.closest('form')?.elements.time_pending;
    if(pending&&!pending.checked)pending.click();
    el('[data-start]',group).focus();
    root.dispatchEvent(new Event('input',{bubbles:true}));
  };
}
export const slotPanel='<section class="wide" data-slot-editor><div data-slot-rows></div><button type="button" class="btn outline" data-add-slot>新增候選時段</button><p class="help">提供 2 至 5 個時段，讓已加入的夥伴投票。</p></section>';
export const readSlots=root=>Array.from(root?.querySelectorAll('.slot-row')||[],row=>
  Object.fromEntries(['start','finish'].map(key=>[key,el('[data-'+key+']',row).value])));
export function validatedSlots(root){
  const slots=readSlots(root);
  if(slots.length===1||slots.some(s=>!s.start||!s.finish||s.start>=s.finish))
    throw new Error('請填妥至少兩組候選時段，結束須晚於開始。');
  return slots.map(s=>({start:s.start+':00+08:00',finish:s.finish+':00+08:00'}));
}
export function coordination({state,api,modal,detail,date,esc,submit,toast,confirm,isCurrent}){
  async function blocks(){
    const t=modal('已封鎖的使用者','<div id="blocked-list" aria-live="polite">正在載入…</div>',{backToProfile:true});
    try{
      const {items}=await api('/blocks');if(!isCurrent(t))return;
      const root=el('#blocked-list');
      root.innerHTML=items.length?items.map(x=>`<p class="review-row"><b>${esc(x.name)}</b><button class="btn outline" data-unblock="${x.id}">解除封鎖</button></p>`).join(''):'<p>目前沒有已封鎖的使用者。</p>';
      root.onclick=async e=>{const b=e.target.closest('[data-unblock]');if(b)try{await api('/blocks/'+b.dataset.unblock+'/remove','POST',{});if(isCurrent(t))await blocks();}catch(err){toast(err.message);}};
    }catch(e){if(isCurrent(t))el('#blocked-list').textContent=e.message;}
  }
  async function poll(a,host){
    const ticket=modal('協調活動時間','<div id="poll-body"><p role="status">正在載入候選時段…</p></div><p id="poll-message" class="sr-only" role="status"></p>');
    const url='/activities/'+a.id+'/poll';
    try{
      const p=await api(url);if(!isCurrent(ticket))return;
      const root=el('#poll-body');
      let saving=false;
      root.innerHTML='<p class="help">時間皆為臺北時間。定案後可再確認出席。</p>'+p.options.map((o,i)=>{
        const [day,hours]=slotTime(o,date);
        const future=Date.parse(o.start)>Date.now();
        return `<section class="sidebox poll-slot"><h3>${esc(day)}</h3><p class="poll-slot-time">${esc(hours)}</p><div class="quick-chips poll-choices">${Object.entries(answers).map(([id,label])=>
        `<button type="button" data-choice="${i}" value="${id}" aria-pressed="${o.answer===id}" ${p.open&&future?'':'disabled'}>${label} · ${o.counts[id]}</button>`).join('')}</div>
        ${host&&future&&!a.start&&a.status!=='CANCELLED'?`<button class="btn outline" data-final="${i}">確定為活動時間</button>`:''}</section>`;}).join('')+
        (host&&p.open?`<details><summary>編輯候選時段</summary><form id="poll-edit">${slotPanel}<p class="help">修改或移除的時段會清除該時段舊票。</p><p class="form-error" role="alert"></p><button type="submit" class="btn primary">儲存時段</button></form></details>`:'')+'<button type="button" class="btn text" data-back>回活動</button>';
      el('[data-back]',root).onclick=()=>detail(a.id);
      const form=el('#poll-edit',root);
      if(form){
        slotEditor(form,p.options);
        submit(form,async()=>{await api(url,'POST',{revision:p.revision,options:validatedSlots(form)});await poll(a,host);});
      }
      root.onclick=async e=>{
        const button=e.target.closest('[data-choice],[data-final]');if(!button||saving)return;
        const final=button.hasAttribute('data-final'),o=p.options[Number(final?button.dataset.final:button.dataset.choice)];
        if(final&&!await confirm({title:'確定這個活動時間？',message:date(o.start)+' 至 '+date(o.finish)+'。將通知參與者重新確認出席。',confirmLabel:'確定時間'}))return;
        saving=true;
        button.setAttribute('aria-busy','true');
        try{
          await api(url+(final?'/finalize':'/vote'),'POST',{revision:p.revision,start:o.start,answer:button.value});
          if(final){await detail(a.id);return;}
          const latest=await api(url);
          if(!isCurrent(ticket))return;
          if(latest.revision!==p.revision||!latest.open){await poll(a,host);return;}
          for(const control of root.querySelectorAll('[data-choice]')){
            const option=latest.options[Number(control.dataset.choice)],choice=control.value;
            control.setAttribute('aria-pressed',String(option.answer===choice));
            control.textContent=answers[choice]+' · '+option.counts[choice];
          }
          el('#poll-message').textContent='已儲存 '+answers[button.value]+'。';
        }catch(err){toast(err.message);}
        finally{saving=false;button.removeAttribute('aria-busy');}
      };
    }catch(err){if(isCurrent(ticket))el('#poll-body').textContent=err.message;}
  }
  async function feedback(a){
    const ticket=modal('活動回饋','<div id="feedback-body" role="status">正在載入…</div>');
    const url='/activities/'+a.id+'/feedback';
    try{
      const result=await api(url);if(!isCurrent(ticket))return;
      const root=el('#feedback-body');
      root.innerHTML=result.open?`<form id="feedback-form"><label class="field">活動如期舉行了嗎？<select name="held"><option value="yes">有</option><option value="no">沒有</option><option value="unsure">不確定</option></select></label>
        <label class="field">整體體驗<select name="experience">${Object.entries(states).map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select></label>
        <label class="field">私人補充（選填）<textarea maxlength="500" name="note"></textarea></label>
        <p class="help">回饋開放至 ${esc(date(result.deadline))}。滿 5 份才會在截止後顯示統計。</p><p class="form-error" role="alert"></p><button type="submit" class="btn primary">儲存回饋</button></form>`:
        '<p>'+ (result.summary?Object.entries(result.summary).map(([k,n])=>states[k]+' '+n+' 人').join(' · '):'回饋已截止，目前沒有可公開的統計。')+'</p>';
      const form=el('#feedback-form',root);if(!form)return;
      if(result.mine)for(const [k,v] of Object.entries(result.mine))form.elements[k].value=v;
      submit(form,async values=>{await api(url,'POST',values);await detail(a.id);toast('已儲存私人回饋');});
    }catch(e){if(isCurrent(ticket))el('#feedback-body').textContent=e.message;}
  }
  function bind(a,host){
    const section=document.createElement('div');section.className='quick-host-tools';el('#detail-actions').after(section);
    function button(label,fn){const b=document.createElement('button');b.type='button';b.className='btn text';b.textContent=label;b.onclick=fn;section.append(b);return b;}
    if(a.has_cover){
      const image=document.createElement('img');image.className='event-cover';image.alt=a.title+'的活動封面';el('.detail-title').after(image);
      api('/activities/'+a.id+'/cover').then(p=>{if(image.isConnected)showImage(image,p);}).catch(()=>image.remove());
    }
    if(host)button(a.has_cover?'管理活動封面':'新增活動封面',()=>{
      modal('活動封面',`<form id="cover-form">${imageField}<img class="event-cover" alt="封面預覽" hidden><p class="form-error" role="alert"></p><button type="submit" class="btn primary">儲存封面</button>${a.has_cover?'<button type="button" class="btn text" data-remove-cover>移除封面</button>':''}</form>`);
      const form=el('#cover-form'),input=el('[data-image-file]',form);input.required=true;
      input.onchange=async()=>{try{const p=await readImage(input);if(!p)return;const img=el('img',form);img.hidden=false;showImage(img,p);}catch(e){toast(e.message);}};
      submit(form,async()=>{await api('/activities/'+a.id+'/cover','POST',await readImage(input));await detail(a.id);toast('已儲存封面');});
      el('[data-remove-cover]',form)?.addEventListener('click',async()=>{try{await api('/activities/'+a.id+'/cover/remove','POST',{});await detail(a.id);}catch(e){toast(e.message);}});
    });
    if((host||a.my_participation)&&(a.has_poll||host&&!a.start&&a.status!=='CANCELLED'))button(a.has_poll?'查看時段投票':'發起時段投票',()=>poll(a,host)).dataset.pollLaunch='1';
    if((host||a.my_participation)&&a.status==='COMPLETED'&&Date.parse(a.end)<=Date.now())button('活動回饋',()=>feedback(a));
    if(a.report_targets?.length)button('管理互動對象',()=>{
      modal('管理互動對象',`<form id="block-form"><label class="field">選擇使用者<select name="target">${a.report_targets.map(x=>`<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select></label><p class="help">雙方的聊天訊息將互相隱藏。已加入的活動會保留，可在個人設定解除封鎖。</p><p class="form-error" role="alert"></p><button type="submit" class="btn outline">封鎖這位使用者</button></form>`);
      submit(el('#block-form'),async v=>{await api('/blocks/'+v.target,'POST',{});await blocks();toast('已封鎖');});
    });
    const link=new URL('/',location.origin);link.searchParams.set('activity',a.id);
    button('分享選項',()=>{
      modal('分享活動',`<label class="field">活動連結<input id="share-link" readonly value="${esc(link.href)}"></label><div class="form-actions"><button type="button" class="btn outline" id="share-copy">複製到 Discord 或其他平台</button><a class="btn outline" target="_blank" rel="noopener noreferrer" href="https://social-plugins.line.me/lineit/share?url=${encodeURIComponent(link.href)}">分享到 LINE</a>${navigator.share?'<button id="share-device" class="btn primary">裝置分享</button>':''}</div>`);
      el('#share-copy').onclick=async()=>{try{await navigator.clipboard.writeText(link.href);toast('已複製活動連結');}catch{el('#share-link').select();}};
      el('#share-device')?.addEventListener('click',()=>navigator.share({title:a.title,url:link.href}).catch(e=>{if(e.name!=='AbortError')toast('無法開啟裝置分享');}));
    });
    if((host||a.my_participation)&&a.start&&a.status!=='CANCELLED'){
      const g=new URL('https://calendar.google.com/calendar/render');
      const stamp=v=>new Date(v).toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'');
      g.search=new URLSearchParams({action:'TEMPLATE',text:a.title,dates:stamp(a.start)+'/'+stamp(a.end),ctz:'Asia/Taipei',location:a.location,details:link.href});
      const anchor=document.createElement('a');anchor.href=g;anchor.textContent='加入 Google 行事曆';anchor.target='_blank';anchor.rel='noopener noreferrer';anchor.className='btn text';section.append(anchor);
    }
  }
  function metricsPreference(){
    const ticket=modal('使用統計與隱私',`<form id="metrics-form"><label class="check"><input name="enabled" type="checkbox" ${state.metrics?'checked':''}>允許分享基本使用統計</label>
      <p class="help">彙整登入後的頁面與操作次數，以及發布所需時間區間。統計保留 30 天，表單文字、搜尋字詞、位置、信箱和檢舉內容皆不納入。停用後即停止收集。</p>
      <p class="form-error" role="alert"></p><button type="submit" class="btn primary">儲存偏好</button></form>`,{backToProfile:true});
    const form=el('#metrics-form');
    submit(form,async()=>{
      const {enabled}=await api('/metrics/settings','PATCH',{enabled:form.elements.enabled.checked});
      state.metrics=enabled;
      toast('使用統計偏好已儲存');
      if(isCurrent(ticket))el('#dialog').close();
    });
  }
  async function metricsAdmin(){
    const ticket=modal('營運統計','<div id="metrics-overview" aria-live="polite">正在載入…</div>',{backToProfile:true});
    try{
      const s=await api('/metrics/admin');if(!isCurrent(ticket))return;
      const totals={};for(const row of s.daily)totals[row.event]=(totals[row.event]||0)+row.total;
      const ratio=(a,b)=>b?`${a} / ${b}（${Math.round(a/b*100)}%）`:'尚無紀錄';
      el('#metrics-overview').innerHTML=`<p class="help">最近 30 天。完成數依活動狀態計算。使用流程只包含已同意的登入者，比例為事件數。</p>
        <dl><dt>已標記完成／到期活動</dt><dd>${ratio(s.outcomes.completed,s.outcomes.ended)}</dd>
        <dt>已遞補／候補</dt><dd>${ratio(s.waitlist.joined,s.waitlist.total)}</dd>
        <dt>新檢舉與平均審查時間</dt><dd>${s.reports.total} 件 · ${s.reports.average_minutes==null?'尚無已審查案件':Math.round(s.reports.average_minutes)+' 分鐘'}</dd>
        <dt>24 小時活躍會員</dt><dd>${s.active_24h} 人</dd>
        <dt>發布完成／開啟揪團</dt><dd>${ratio(totals.published||0,totals.quick_open||0)}</dd>
        <dt>成功加入／點擊報名</dt><dd>${ratio(totals.join_success||0,totals.join_click||0)}</dd>
        <dt>發布時間分布</dt><dd>30 秒內 ${totals.publish_0_30||0} · 31–60 秒 ${totals.publish_31_60||0} · 61–120 秒 ${totals.publish_61_120||0} · 超過 120 秒 ${totals.publish_over_120||0}</dd>
        <dt>首頁、搜尋、活動詳情</dt><dd>${totals.home||0}、${totals.search||0}、${totals.view||0} 次</dd>
        <dt>填寫開始、驗證錯誤、放棄、確認出席</dt><dd>${totals.quick_start||0}、${totals.validation_failed||0}、${totals.quick_abandon||0}、${totals.rsvp||0} 次</dd></dl>
        <details><summary>每日新增活動</summary><ul>${s.launch.map(row=>`<li>${esc(row.day)} · ${row.total} 場</li>`).join('')||'<li>目前沒有紀錄。</li>'}</ul></details>`;
    }catch(e){if(isCurrent(ticket))el('#metrics-overview').textContent=e.message;}
  }
  return {bind,blocks,metricsPreference,metricsAdmin};
}

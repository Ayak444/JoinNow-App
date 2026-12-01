export function createCommunity({api,modal,esc,date,icon,isCurrent,onDispose,detail,submit,toast,report,returnLabel,readChanged,getUserId}) {
  const el=(s,root=document)=>root.querySelector(s);
  const monthLabel=new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',year:'numeric',month:'long'});
  const taipeiMonth=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit'})
    .formatToParts(new Date()).filter(part=>part.type==='year'||part.type==='month').map(part=>part.value).join('-');

  function bind(activity,host) {
    if (activity.schedule_conflicts?.length) {
      const line=document.createElement('p');
      line.className='quick-notice';
      line.textContent='時段與你的「'+activity.schedule_conflicts.map(item=>item.title).join('」、「')+'」重疊。';
      el('.detail-meta').after(line);
    }
    if (!host&&!activity.my_participation) return;
    const button=document.createElement('button');
    button.type='button';
    button.className='btn outline activity-chat-link';
    button.innerHTML=`${icon('chat')}活動聊天室`;
    button.onclick=()=>chat(activity,host);
    el('.detail-meta').after(button);
  }

  function chat(activity,host) {
    const endpoint=`/activities/${activity.id}/chat`;
    const viewer=getUserId();
    const ticket=modal('活動聊天室',`<div class="chat-heading"><div><h3>${esc(activity.title)}</h3>
      <p class="help">本場主辦人與已加入的夥伴可查看。</p></div>
      <button type="button" class="btn text" id="chat-back">回活動</button></div>
      <div class="chat-preferences"><label class="check" for="chat-announcements-only"><input type="checkbox" id="chat-announcements-only" disabled>只收主辦公告</label><span id="chat-preference-status" class="help" role="status"></span></div>
      <div id="chat-pin"></div>
      <div class="chat-history"><div class="chat-tools"><button type="button" id="chat-older" class="btn text" hidden>較早訊息</button>
      <button type="button" id="chat-retry" class="btn text">重新整理</button></div>
      <div id="chat-messages" aria-label="訊息"></div><button type="button" id="chat-newer" class="btn outline" hidden>載入較新訊息</button><p id="chat-status" class="help" role="status">正在載入訊息…</p></div>
      ${activity.status==='CANCELLED'?'<p class="help">活動已取消，仍可查看這裡的訊息。</p>':`<form id="activity-chat-form">
        <label class="field">傳送訊息<textarea name="message" rows="2" maxlength="1200" required></textarea></label>
        <p class="form-error" role="alert"></p><div class="form-actions">
          ${host?'<label class="check"><input type="checkbox" name="announcement">發布為公告</label>':''}
          <button class="btn primary" type="submit">送出 ${icon('arrow')}</button></div></form>`}`,{returnLabel:returnLabel()});
    const mount=el('#chat-messages');
    const scroller=mount.closest('dialog');
    const status=el('#chat-status');
    const preference=el('#chat-announcements-only'), preferenceStatus=el('#chat-preference-status');
    const newer=el('#chat-newer'), older=el('#chat-older');
    let history=[],cursor=null,loading=false,browsingOlder=false,lastRequest=null,initialized=false;
    let firstUnread=null,hasNewer=false,lastRead=0,wantedRead=0,savingRead=false;
    el('#chat-back').onclick=()=>detail(activity.id);
    preference.onchange=async()=>{
      const selected=preference.checked;
      preference.disabled=true;
      preferenceStatus.textContent='';
      try{
        await api(endpoint+'/state','PATCH',{announcements_only:selected});
        if(isCurrent(ticket))preferenceStatus.textContent=selected?'已設定只收公告。':'已設定接收聊天室通知。';
      }catch(error){
        if(isCurrent(ticket)){preference.checked=!selected;preferenceStatus.textContent=error.message;}
      }finally{if(isCurrent(ticket))preference.disabled=false;}
    };
    async function flushRead(){
      if(savingRead||wantedRead<=lastRead||!isCurrent(ticket))return;
      savingRead=true;
      try{
        const next=await api(endpoint+'/read','PATCH',{message_id:wantedRead});
        lastRead=Math.max(lastRead,next.last_read_id);
        readChanged(activity.id,next,viewer);
      }catch{
        // Keep the pending position for the next refresh or scroll.
        return;
      }finally{savingRead=false;}
      if(wantedRead>lastRead)flushRead();
    }
    const observer=new IntersectionObserver(entries=>{
      if(document.hidden||!isCurrent(ticket))return;
      for(const entry of entries)
        if(entry.isIntersecting&&entry.intersectionRatio>=0.5)wantedRead=Math.max(wantedRead,Number(entry.target.dataset.chatSeen));
      flushRead();
    },{root:scroller,rootMargin:'-74px 0px 0px',threshold:0.5});
    function render(items,pinned) {
      observer.disconnect();
      el('#chat-pin').innerHTML=pinned?`<aside class="chat-pin"><b>置頂訊息</b><p>${esc(pinned.body)}</p></aside>`:'';
      mount.innerHTML=items.map(message=>`${message.id===firstUnread?'<p id="chat-unread-start" class="chat-unread-start" tabindex="-1">以下是未讀訊息</p>':''}<article data-chat-id="${message.id}" class="${message.kind==='announcement'?'chat-announcement':''}">
        <header ${message.member_id===viewer?'':`data-chat-seen="${message.id}"`}><b>${esc(message.name)}${message.kind==='announcement'?' · 公告':''}</b>
        <time datetime="${esc(message.created)}">${esc(date(message.created))}</time></header>
        <p>${esc(message.body)}</p><div class="chat-message-actions">
        ${host&&activity.status!=='CANCELLED'?`<button type="button" class="text-link" data-pin-message="${message.id}">${pinned?.id===message.id?'取消置頂':'置頂'}</button>`:''}
        ${activity.report_targets?.some(person=>person.id===message.member_id)?`<button type="button" class="text-link" data-report-message="${message.id}">檢舉</button>`:''}
        </div></article>`).join('');
      for(const message of items) {
        el(`[data-pin-message="${message.id}"]`)?.addEventListener('click',async event=>{
          const button=event.currentTarget;
          button.disabled=true;
          try{
            await api(endpoint+'/pin','PATCH',{message_id:pinned?.id===message.id?null:message.id});
            await load('newer');
            toast(pinned?.id===message.id?'已取消置頂':'已置頂');
          }catch(error){toast(error.message);button.disabled=false;}
        });
        el(`[data-report-message="${message.id}"]`)?.addEventListener('click',()=>
          report(activity,activity.report_targets,{messageId:message.id,subjectId:message.member_id}));
      }
    }
    function observeMessages(){
      for(const row of mount.querySelectorAll('[data-chat-seen]'))
        if(Number(row.dataset.chatSeen)>lastRead)observer.observe(row);
    }
    async function load(direction='initial',automatic=false) {
      if(loading||!isCurrent(ticket)||automatic&&(browsingOlder||hasNewer||document.hidden))return;
      loading=true;
      try{
        const before=direction==='older'?cursor:null;
        const after=direction==='newer'?history.at(-1)?.id:null;
        const query=before?'?before='+before:after?'?after='+after:'?from_unread=1';
        const data=await api(endpoint+query);
        if(!isCurrent(ticket))return;
        const initial=!initialized;
        initialized=true;
        lastRead=Math.max(lastRead,data.last_read_id);
        if(initial){
          preference.checked=data.announcements_only;
          preference.disabled=false;
        }
        if(direction==='initial')firstUnread=data.first_unread_id;
        else firstUnread??=data.first_unread_id;
        if(before)browsingOlder=true;
        else if(!automatic)browsingOlder=false;
        const next=before?[...data.messages,...history]:after?[...history,...data.messages]:data.messages;
        const signature=JSON.stringify([next.map(item=>item.id),data.pinned?.id,firstUnread]);
        if(signature!==lastRequest) {
          const anchor=before&&el('[data-chat-id]',mount);
          const anchorId=anchor?.dataset?.chatId;
          const anchorTop=anchorId?anchor.getBoundingClientRect().top:null;
          history=next;
          lastRequest=signature;
          render(history,data.pinned);
          if(anchorId)scroller.scrollTop+=el(`[data-chat-id="${anchorId}"]`,mount).getBoundingClientRect().top-anchorTop;
          if(direction==='initial'&&firstUnread){
            const unreadStart=el('#chat-unread-start',mount);
            unreadStart?.scrollIntoView({block:'start',behavior:'instant'});
            unreadStart?.focus({preventScroll:true});
          }else if(initial&&history.length){
            mount.lastElementChild.scrollIntoView({block:'end',behavior:'instant'});
          }
          observeMessages();
        }
        if(!after)cursor=data.next_before;
        if(!before)hasNewer=data.has_newer;
        older.hidden=!cursor;
        newer.hidden=!hasNewer;
        status.textContent=history.length?'':'目前沒有訊息。';
        if(data.last_read_id===lastRead)readChanged(activity.id,data,viewer);
        flushRead();
      }catch(error){if(isCurrent(ticket))status.textContent=error.message;}
      finally{loading=false;}
    }
    older.onclick=()=>load('older');
    newer.onclick=()=>load('newer');
    el('#chat-retry').onclick=()=>load();
    const form=el('#activity-chat-form');
    if(form) {
      let key='',signature='';
      submit(form,async data=>{
        const kind=form.elements.announcement?.checked?'announcement':'chat';
        const next=JSON.stringify([kind,data.message]);
        if(signature!==next){signature=next;key=crypto.randomUUID();}
        await api(endpoint,'POST',{kind,message:data.message,request_id:key});
        form.reset();
        signature='';
        await load('newer');
        toast(kind==='announcement'?'公告已發布':'訊息已送出');
        requestAnimationFrame(()=>form.elements.message.focus({preventScroll:true}));
      });
    }
    const timer=setInterval(()=>load('newer',true),15000);
    onDispose(()=>{clearInterval(timer);observer.disconnect();});
    load();
  }

  async function calendar(month=taipeiMonth()) {
    const heading=monthLabel.format(new Date(month+'-15T12:00+08:00'));
    const ticket=modal('我的活動日曆',`<div class="calendar-navigation">
      <button type="button" class="btn outline" id="calendar-back-month">上一個月</button>
      <h3>${esc(heading)}</h3><button type="button" class="btn outline" id="calendar-next-month">下一個月</button>
      </div><div id="calendar-entries" aria-live="polite"><p class="help">正在讀取活動…</p></div>`);
    function go(delta){
      const day=new Date(month+'-15T00:00Z');
      day.setUTCMonth(day.getUTCMonth()+delta);
      const target=day.toISOString().slice(0,7);
      if(/^20/.test(target))calendar(target);
    }
    el('#calendar-back-month').onclick=()=>go(-1);
    el('#calendar-next-month').onclick=()=>go(1);
    const root=el('#calendar-entries');
    try {
      const data=await api('/calendar?month='+month);
      if(!isCurrent(ticket))return;
      const days=new Map();
      for (const item of data.items) {
        const day=item.start.slice(0,10);
        if(!days.has(day))days.set(day,[]);
        days.get(day).push(item);
      }
      root.innerHTML=data.items.length?[...days].map(([day,items])=>`<section class="calendar-day">
        <h4><time datetime="${esc(day)}">${esc(day.slice(5).replace('-','/'))}</time></h4>
        ${items.map(item=>`<button class="calendar-entry" type="button" data-calendar-open="${item.id}">
          <strong>${esc(item.title)}</strong><span>${esc(date(item.start))} · ${esc(item.location)}</span>
        </button>`).join('')}</section>`).join(''):'<p class="help">這個月沒有已確認時間的活動。</p>';
      if(data.truncated)root.insertAdjacentHTML('beforeend','<p class="help">顯示本月最早的 100 場活動。其餘活動可到「我的活動」查看。</p>');
      root.querySelectorAll('[data-calendar-open]').forEach(button=>button.onclick=()=>detail(Number(button.dataset.calendarOpen)));
    }catch(error){if(isCurrent(ticket))root.textContent=error.message;}
  }
  return {bind,chat,calendar};
}

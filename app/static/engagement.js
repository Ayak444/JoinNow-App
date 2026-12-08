import {icon} from './discovery.js';
const queueLabels={WAITING:'等待資格審核',APPROVED:'資格已通過・候補中',OFFERED:'名額為你保留中',JOINED:'已確認遞補',REJECTED:'這次未通過',CANCELLED:'已取消候補',EXPIRED:'候補已結束'};
const attendanceLabels={PRESENT:'已出席',ABSENT:'未出席',UNMARKED:'待確認'};

export function createEngagement({state,api,esc,date,modal,isCurrent,protect,onDispose,toast,detail,auth,runAction,confirm,refreshUnread,refreshWorkspace,showFavorites}){
  const savedButton=(id,saved)=>`<button type="button" class="btn outline save-activity" data-favorite="${id}" data-saved="${!!saved}" aria-pressed="${!!saved}" aria-label="${saved?'取消收藏':'收藏活動'}">${icon('bookmark')}<span>${saved?'已收藏':'收藏活動'}</span></button>`;
  function bindFavorites(root=document){
    root.querySelectorAll('[data-favorite]').forEach(button=>button.onclick=()=>{
      if(!state.user){auth(false,{activityId:Number(button.dataset.favorite),favorite:true});return;}
      const id=Number(button.dataset.favorite),saved=button.dataset.saved!=='true';
      runAction('favorite-'+id,button,async()=>{
        await api(`/activities/${id}/favorite`,'POST',{saved});
        document.querySelectorAll(`[data-favorite="${id}"]`).forEach(b=>{b.dataset.saved=String(saved);b.setAttribute('aria-pressed',String(saved));b.setAttribute('aria-label',saved?'取消收藏':'收藏活動');b.querySelector('span').textContent=saved?'已收藏':'收藏活動';});
        const collection = document.querySelector('#detail-collection');
        if (collection?.dataset.activity === String(id)) {
          collection.querySelector('#detail-favorites').hidden = !saved;
        }
        toast(saved?'已放進我的收藏。':'已取消收藏。');
        if (state.view === 'dashboard') await refreshWorkspace(button.closest('#workspace-list') ? id : undefined);
      });
    });
  }
  async function downloadCalendar(id,button){
    return runAction('calendar-'+id,button,async()=>{
      const resultLine = button.closest('.detail-calendar')?.querySelector('.calendar-result');
      if (resultLine) resultLine.textContent = '正在下載行事曆…';
      const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),20000);
      try{
        const response=await fetch(`/api/activities/${id}/calendar.ics`,{signal:controller.signal});
        if(!response.ok){const result=await response.json();throw new Error(result.error||'暫時無法下載行事曆。');}
        if(!response.headers.get('content-type')?.startsWith('text/calendar'))throw new Error('行事曆回應不正確，請稍後重試。');
        const url=URL.createObjectURL(await response.blob()),anchor=document.createElement('a');anchor.href=url;anchor.download=`joinnow-${id}.ics`;document.body.append(anchor);anchor.click();anchor.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
        const notice = '已下載 .ics。開啟檔案即可匯入行事曆。';
        if (resultLine) resultLine.textContent = notice;
        else toast(notice);
      } catch(error) {
        const message = error.name === 'AbortError' ? '行事曆下載逾時，請重試。' : error.message || '目前無法下載，請檢查連線。';
        if (resultLine) resultLine.textContent = message;
        else throw new Error(message);
      } finally {
        clearTimeout(timer);
      }
    });
  }
  async function action(path,data,button,aid){
    return runAction(path,button,async()=>{await api(path,'POST',data);await refreshUnread();await refreshWorkspace();await detail(aid,{section:path.includes('/attendance')?'attendance':path.startsWith('/waitlist/')?'waitlist':null});toast('進度已更新。');});
  }
  function mountDetail(a,host){
    const meta = document.querySelector('.detail-meta');
    if(a.can_download_calendar){
      const link = new URL('/',location.origin);
      link.searchParams.set('activity',a.id);
      const google = new URL('https://calendar.google.com/calendar/render');
      const stamp = value => new Date(value).toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'');
      google.search = new URLSearchParams({
        action:'TEMPLATE',text:a.title,dates:stamp(a.start)+'/'+stamp(a.end),
        ctz:'Asia/Taipei',location:a.location,details:link.href,
      });
      meta.insertAdjacentHTML('beforebegin',`<section class="detail-calendar" aria-label="活動行事曆">
        <a class="btn primary" id="google-calendar" href="${esc(google.href)}" target="_blank" rel="noopener noreferrer">${icon('calendar')}加入 Google 行事曆</a>
        <button class="btn outline" id="download-calendar" type="button">下載 .ics</button>
        <p class="calendar-note">單次加入。活動改期後，請更新行事曆上的時間。</p>
        <p class="calendar-result" role="status"></p>
      </section>`);
      document.querySelector('#download-calendar').onclick=e=>downloadCalendar(a.id,e.currentTarget);
    }
    meta.insertAdjacentHTML('beforebegin',`<div class="engagement-tools" id="detail-collection" data-activity="${a.id}">${savedButton(a.id,a.saved)}<button type="button" class="text-link" id="detail-favorites" ${a.saved?'':'hidden'}>前往我的收藏 ${icon('arrow')}</button></div>`);
    bindFavorites(document.querySelector('#detail-collection'));
    document.querySelector('#detail-favorites').onclick=showFavorites;
    const box=document.querySelector('#detail-actions'),w=a.my_waitlist;
    if(!host&&!a.my_participation&&w&&['WAITING','APPROVED','OFFERED'].includes(w.status)){
      box.innerHTML=`<section class="queue-state"><div class="eyebrow">A LITTLE ROOM FOR YOU</div><h3>${esc(queueLabels[w.status])}</h3><ol class="queue-steps" aria-label="候補進度">${[['WAITING','資格審核'],['APPROVED','候補排隊'],['OFFERED','確認加入']].map(([key,label],i)=>`<li ${w.status===key?'aria-current="step"':''}><b>${i+1}</b>${label}</li>`).join('')}</ol><p>${w.status==='OFFERED'?(w.offer_valid?`請於 <b>${esc(date(w.offer_expires))}</b> 前確認。這個名額已保留，確認後才算正式加入。`:'這次邀請已超過期限或暫停，請重新整理查看最新進度。'):`目前候補第 <b>${w.position}</b> 位。${w.status==='WAITING'?'發起人會先審核參與資格。':'資格已通過，名額釋出後會依通過資格者的候補先後順序通知。'}`}</p>${w.offer_valid?'<p id="offer-countdown" class="offer-countdown" role="status"></p>':''}<div class="queue-actions">${w.offer_valid?'<button type="button" class="btn primary" id="waitlist-accept">確認遞補加入 ↗</button>':''}<button type="button" class="btn outline" id="waitlist-refresh">重新整理</button><button type="button" class="btn text" id="waitlist-cancel">取消候補</button></div><small>遞補最多保留 ${a.offer_minutes>=60&&a.offer_minutes%60===0?`${a.offer_minutes/60} 小時`:`${a.offer_minutes} 分鐘`}，且不晚於招募截止；取消或逾時後會釋出給下一位。</small></section>`;
      document.querySelector('#waitlist-accept')?.addEventListener('click',e=>action(`/waitlist/${w.id}/accept`,{},e.currentTarget,a.id));
      if(w.offer_valid){
        const update=()=>{const left=Math.max(0,new Date(w.offer_expires).getTime()-Date.now()),label=document.querySelector('#offer-countdown');if(!label)return;label.textContent=left?`名額保留中 · ${left<60000?'剩不到 1 分鐘':`剩約 ${Math.ceil(left/60000)} 分鐘`}，確認後才正式加入。`:'確認時間已到，請重新整理查看最新進度。';if(!left){document.querySelector('#waitlist-accept').disabled=true;const next=document.querySelector('#detail-next');if(next){next.disabled=false;next.dataset.offerExpired='true';next.textContent='更新候補進度';const status=document.querySelector('.detail-next-bar>div>span');if(status)status.textContent='遞補確認時間已到，請先更新進度。';}}};
        update();const timer=setInterval(update,15000);onDispose(()=>clearInterval(timer));
      }
      document.querySelector('#waitlist-refresh').onclick=e=>action(`/activities/${a.id}/waitlist/refresh`,{},e.currentTarget,a.id);
      document.querySelector('#waitlist-cancel').onclick=async e=>{const b=e.currentTarget;if(await confirm({title:'把候補名額留給下一位？',message:'取消後會保留這筆候補歷程；若還在招募且額滿，可以重新排隊。',confirmLabel:'確認取消候補',cancelLabel:'繼續候補'}))action(`/waitlist/${w.id}/cancel`,{},b,a.id);};
    }else if(!host&&!a.my_participation&&!a.my_applications.some(j=>j.status==='PENDING')&&a.recruiting&&a.remaining===0){
      box.innerHTML=`<section class="queue-state"><div class="eyebrow">GOOD PLANS ARE WORTH WAITING FOR</div><h3>這次滿了，仍有一起的可能。</h3><p>加入候補後，由發起人先審核資格。名額釋出時，依通過資格者的候補先後順序邀請；確認前不會直接替你加入。</p><form id="waitlist-form"><label class="field" for="waitlist-message">向發起人打聲招呼（選填）<textarea id="waitlist-message" name="message" maxlength="1000" placeholder="分享一下你想參加的原因…"></textarea></label><div class="queue-actions"><button type="submit" class="btn primary">加入候補 ${icon('arrow')}</button></div></form></section>`;
      const form=document.querySelector('#waitlist-form');protect(form,{title:'候補留言尚未送出',message:'離開會清除這次留言；候補會在送出後才成立。'});
      form.onsubmit=async e=>{e.preventDefault();if(form.dataset.submitting==='true')return;if(!state.user){auth(false,{activityId:a.id,message:form.elements.message.value,waitlist:true});return;}const message=form.elements.message.value;form.dataset.submitting='true';form.elements.message.disabled=true;try{await action(`/activities/${a.id}/waitlist`,{message},form.querySelector('button'),a.id);}finally{delete form.dataset.submitting;if(form.isConnected)form.elements.message.disabled=false;}};
    }
    if(a.reserved)document.querySelector('.detail-meta').insertAdjacentHTML('afterend',`<p class="reservation-note">${a.reserved} 個名額正在等待遞補確認，已從可申請名額扣除。</p>`);
    if(a.my_participation&&a.my_attendance)box.insertAdjacentHTML('beforeend',`<p class="attendance-own">${icon('check')}你的出席紀錄：<b>${esc(attendanceLabels[a.my_attendance.status])}</b><small>由發起人登記 · ${esc(date(a.my_attendance.updated))}</small></p>`);
    if(host)mountManagement(a);
  }
  function mountManagement(a){
    const rows=a.waitlist||[];
    document.querySelector('#management').insertAdjacentHTML('beforeend',`<section class="engagement-section" id="host-waitlist"><div class="engagement-section-heading"><span>01 / KEEP THE POSSIBILITY</span><h3>候補與遞補</h3><p>通過資格不等於正式加入。名額釋出時會依候補順序自動邀請，對方確認後才加入；邀請期間會保留名額。</p></div>${rows.length?rows.map(w=>`<div class="queue-review-row"><div><b>${esc(w.name)}</b><span class="badge neutral">${esc(queueLabels[w.status])}</span><p>${esc(w.message||'沒有留下留言')}</p>${w.status==='OFFERED'?`<small>確認期限：${esc(date(w.offer_expires))}</small>`:''}</div>${w.status==='WAITING'?`<div class="queue-actions"><button type="button" class="btn outline" data-wait-review="${w.id}" data-decision="REJECTED">婉拒</button><button type="button" class="btn primary" data-wait-review="${w.id}" data-decision="APPROVED">通過候補資格</button></div>`:''}</div>`).join(''):'<p class="help">還沒有候補夥伴。額滿後，活動詳情會開放候補。</p>'}</section><section class="engagement-section" id="host-attendance"><div class="engagement-section-heading"><span>02 / WE WERE HERE</span><h3>把這次出席，好好記下。</h3><p>開始前一小時起可手動登記，完成活動後仍能更正。只有你與該位成員能查看紀錄，未登記不等於缺席。</p></div>${a.participations.filter(p=>p.status==='ACTIVE').map(p=>`<div class="attendance-row"><div><b>${esc(p.name)}</b><small>${p.role==='HOST'?'發起人':'已核准夥伴'}</small></div><label><span class="sr-only">${esc(p.name)}的出席狀態</span><select data-attendance="${p.id}" data-current="${p.attendance?.status||'UNMARKED'}" ${a.attendance_open?'':'disabled'}>${Object.entries(attendanceLabels).map(([key,label])=>`<option value="${key}" ${key===(p.attendance?.status||'UNMARKED')?'selected':''}>${label}</option>`).join('')}</select></label></div>`).join('')}${a.attendance_open?'':'<p class="help">活動尚未進入報到時間；開始前一小時會開放登記。</p>'}</section>`);
    document.querySelectorAll('[data-wait-review]').forEach(b=>b.onclick=async()=>{if(b.dataset.decision==='REJECTED'&&!await confirm({title:'這次先婉拒候補嗎？',message:'會通知這位夥伴，候補歷程仍保留。',confirmLabel:'確認婉拒',cancelLabel:'回到候補',danger:true}))return;action(`/waitlist/${b.dataset.waitReview}/review`,{decision:b.dataset.decision},b,a.id);});
    document.querySelectorAll('[data-attendance]').forEach(select=>select.onchange=async()=>{
      const value=select.value;select.value=select.dataset.current;
      if(value==='ABSENT'&&!await confirm({title:'確認這次未出席？',message:'這筆紀錄只會提供給你與這位成員；若有誤，之後仍可更正。',confirmLabel:'確認記錄未出席',cancelLabel:'先不變更'}))return;
      action(`/participations/${select.dataset.attendance}/attendance`,{status:value},select,a.id);
    });
  }
  async function follows(){
    if(!state.user){auth();return;}
    const ticket=modal('追蹤你的下一個交集','<p class="help" role="status">正在整理追蹤的主題…</p>');
    try{
      const result=await api('/follows');if(!isCurrent(ticket))return;
      const selected=new Set(result.categories);
      modal('追蹤你的下一個交集',`<div class="follow-intro"><p>有新活動時會收到站內通知。點選主題即可追蹤或取消。</p><p class="follow-count" role="status">已追蹤 ${selected.size} 個主題</p></div><div class="follow-grid">${state.categories.map(c=>`<button type="button" class="follow-topic" data-follow="${esc(c)}" aria-pressed="${selected.has(c)}"><b>${esc(c)}</b><span class="follow-status">${selected.has(c)?'追蹤中 ✓':'開始追蹤 ＋'}</span></button>`).join('')}</div><p class="help follow-footnote">追蹤只影響之後發布的活動通知。</p>`);
      document.querySelectorAll('[data-follow]').forEach(b=>b.onclick=()=>runAction('follow-'+b.dataset.follow,b,async()=>{const following=b.getAttribute('aria-pressed')!=='true';await api('/follows','POST',{category:b.dataset.follow,following});if (!b.isConnected) return;
        if (following) selected.add(b.dataset.follow);
        else selected.delete(b.dataset.follow);
        b.setAttribute('aria-pressed',String(following));
        b.querySelector('.follow-status').textContent=following?'追蹤中 ✓':'開始追蹤 ＋';
        document.querySelector('.follow-count').textContent = `已追蹤 ${selected.size} 個主題`;
        toast(following?'已追蹤這個主題。':'已取消追蹤。');}));
    }catch(error){if(isCurrent(ticket)){modal('追蹤暫時沒有接上',`<p role="alert" class="help">${esc(error.message)}</p><button type="button" class="btn primary" id="follows-retry">重新載入</button>`);document.querySelector('#follows-retry').onclick=follows;}}
  }
  return {mountDetail,bindFavorites,follows,downloadCalendar};
}

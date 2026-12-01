import {icon} from './discovery.js';
import {profilePageBack} from './interface.js';
const kinds={all:'全部消息',application:'申請與審核',activity:'活動異動',reminder:'活動提醒',general:'其他消息'};
const symbols={application:'people',activity:'compass',reminder:'clock',general:'spark'};

export function createInbox({state,api,esc,date,modal,toast,openActivity,refreshUnread,protect,openCases}) {
  let filter='all',kind='all',items=[],cursor=null,latest=0,generation=0,loading=false,owner=null,marking=false;
  const current=id=>state.view==='notifications'&&state.user?.id===id;
  const query=before=>new URLSearchParams({read:filter,kind,...(before?{before}:{}),limit:20});
  function notice(summary){
    if(state.view!=='notifications')return;
    const unread=document.querySelector('#inbox-unread-count');if(unread)unread.textContent=summary.unread;
    const total=document.querySelector('#inbox-total-count');if(total)total.textContent=summary.total;
    const markAll=document.querySelector('#inbox-read-all');if(markAll)markAll.disabled=marking||!summary.unread;
    const banner=document.querySelector('#inbox-new');if(banner)banner.hidden=summary.latest_id<=latest;
    const connection=document.querySelector('#inbox-connection');if(connection)connection.textContent='開啟頁面時每 30 秒檢查新消息';
  }
  function disconnected(){const el=document.querySelector('#inbox-connection');if(el)el.textContent='連線暫時中斷，請按重新整理；稍後會自動重試。';}
  async function show(append=false){
    const id=state.user?.id;if(!id)return;
    if(owner!==id){owner=id;filter='all';kind='all';items=[];cursor=null;latest=0;append=false;}
    if(append&&loading)return;
    const request=++generation;loading=true;
    document.querySelector('#inbox-more')?.setAttribute('disabled','');
    try{
      const data=await api('/notifications?'+query(append?cursor:null));
      if(request!==generation||!current(id))return;
      items=append?[...items,...data.notifications]:data.notifications;cursor=data.next_cursor;
      // Keep the first-page boundary during pagination, so unseen new messages are not marked read.
      if(!append)latest=data.summary.latest_id;
      render(data);
    }catch(e){if(current(id)){disconnected();toast(e.message);if(!document.querySelector('#inbox-list'))document.querySelector('#main').innerHTML=`<section class="wrap page">${profilePageBack}<h1>通知與提醒</h1><p class="help">${esc(e.message)}</p><button id="inbox-retry" class="btn">重新載入</button></section>`;document.querySelector('#inbox-retry')?.addEventListener('click',()=>show());}}
    finally{if(request===generation){loading=false;document.querySelector('#inbox-more')?.removeAttribute('disabled');}}
  }
  function render(data){
    const y=window.scrollY;
    const focused=document.activeElement;
    let restore=null;
    if(focused?.closest('#main')){
      for(const attr of ['data-inbox-read','data-inbox-kind','data-notice-toggle','data-notice-open']){
        if(focused.hasAttribute(attr)){restore=`[${attr}="${focused.getAttribute(attr)}"]`;break;}
      }
      if(!restore&&focused.id)restore='#'+focused.id;
    }
    document.querySelector('#main').innerHTML=`<section class="wrap page inbox-page">${profilePageBack}<div class="inbox-heading"><div><div class="eyebrow">EVERY PLAN, KEPT IN THE LOOP</div><h1>把每次相約，放在心上。</h1><p class="subtitle">申請的回音、計畫的變動，還有一起出發前的小提醒。</p></div><button id="inbox-settings" class="btn outline">${icon('clock')}提醒設定</button></div>
      <div class="inbox-overview"><button type="button" id="inbox-show-unread" aria-label="查看所有未讀通知"><span>待你留意 ${icon('arrow')}</span><b id="inbox-unread-count">${data.summary.unread}</b><small>則未讀消息</small></button><button type="button" id="inbox-show-all" aria-label="查看全部通知"><span>每一個進展 ${icon('arrow')}</span><b id="inbox-total-count">${data.summary.total}</b><small>則已保存通知</small></button><p>${icon('spark')}好計畫的每一步，<br>都值得被好好接住。</p></div>
      <div class="inbox-layout"><section aria-label="通知列表"><div class="inbox-toolbar"><div class="inbox-read-tabs" role="group" aria-label="已讀篩選"><button data-inbox-read="all" aria-pressed="${filter==='all'}">全部</button><button data-inbox-read="unread" aria-pressed="${filter==='unread'}">未讀</button></div><div><button class="text-link" id="inbox-refresh">重新整理</button><button class="text-link" id="inbox-read-all" ${data.summary.unread?'':'disabled'} aria-describedby="inbox-bulk-help">所有通知標為已讀</button></div></div><p class="inbox-bulk-help" id="inbox-bulk-help">標記全部會包含其他類型及尚未載入的較早通知；之後的新消息不受影響。</p><div class="inbox-kind-tabs" role="group" aria-label="通知類型">${Object.entries(kinds).map(([k,label])=>`<button data-inbox-kind="${k}" aria-pressed="${kind===k}">${label}</button>`).join('')}</div>
      <button class="inbox-new" id="inbox-new" ${data.summary.latest_id>latest?'':'hidden'}>有新消息，點此更新 ${icon('arrow')}</button><p class="help" id="inbox-connection">開啟頁面時每 30 秒檢查新消息</p><div id="inbox-list">${items.length?rows():`<div class="empty"><b>${filter==='unread'?'目前的消息，都照顧到了。':'這裡，留給下一個好消息。'}</b>${filter==='unread'?'這個篩選下沒有未讀通知；可切換全部查看歷史。':'申請結果、活動異動與出發提醒，會依序保存在這裡。'}</div>`}</div>${cursor?'<div class="inbox-pagination"><button class="btn" id="inbox-more">載入較早消息</button></div>':''}</section>
      <aside class="inbox-aside"><details id="inbox-upcoming" ${matchMedia('(min-width:761px)').matches?'open':''}><summary><span>接下來 7 天</span><b>${data.upcoming.length} 場預覽</b><span aria-hidden="true">＋</span></summary><div class="inbox-upcoming-content"><div class="upcoming-heading"><span class="eyebrow">ON YOUR HORIZON</span><h2>下一次，一起出發。</h2><p>未來七天，最多顯示三場</p></div>${data.upcoming.length?data.upcoming.map(a=>`<button class="upcoming-card" data-upcoming="${a.id}"><span>${icon('clock')}${esc(date(a.start))}</span><b>${esc(a.title)}</b><small>${icon('pin')}${esc(a.location)}</small><span class="upcoming-bottom">${a.role==='HOST'?'由你發起':'已確認參與'}${a.role==='HOST'&&a.pending?' · '+a.pending+' 筆待審':''}${icon('arrow')}</span></button>`).join(''):'<p class="upcoming-empty">目前七天內沒有已確認的活動。<br>到探索活動，留一點時間給下一次相遇。</p>'}<div class="inbox-delivery-note">${icon('clock')}<p>提醒會保存在站內。服務運作時每分鐘檢查，關閉網站後可回來查看；目前不寄送郵件或瀏覽器推播。</p></div></div></details></aside></div></section>`;
    document.querySelector('#inbox-settings').onclick=()=>preferences();
    const shortcut=async value=>{filter=value;kind='all';await show();if(!current(state.user?.id))return;const list=document.querySelector('#inbox-list');if(list){list.tabIndex=-1;list.scrollIntoView({block:'start',behavior:'instant'});list.focus({preventScroll:true});}};
    document.querySelector('#inbox-show-unread').onclick=()=>shortcut('unread');document.querySelector('#inbox-show-all').onclick=()=>shortcut('all');
    document.querySelector('#inbox-refresh').onclick=()=>show();document.querySelector('#inbox-new').onclick=()=>show();
    document.querySelector('#inbox-read-all').onclick=async()=>{if(marking)return;marking=true;const button=document.querySelector('#inbox-read-all');button.disabled=true;try{await api('/notifications/read','POST',{through_id:latest});await refreshUnread();await show();toast('這批與更早的所有類型通知已標為已讀。');}catch(e){toast(e.message);}finally{marking=false;if(button.isConnected)button.disabled=false;}};
    document.querySelectorAll('[data-inbox-read]').forEach(b=>b.onclick=()=>{filter=b.dataset.inboxRead;show();});
    document.querySelectorAll('[data-inbox-kind]').forEach(b=>b.onclick=()=>{kind=b.dataset.inboxKind;show();});
    document.querySelectorAll('[data-notice-toggle]').forEach(b=>b.onclick=()=>toggle(Number(b.dataset.noticeToggle),b.dataset.read==='1'));
    document.querySelectorAll('[data-notice-open]').forEach(b=>b.onclick=async()=>{
      try{
        if(b.dataset.case==='true')await openCases();
        else await openActivity(Number(b.dataset.activity),b,{chatFocus:b.dataset.chat==='true'});
        if(b.dataset.unread==='1')await markOpenedRead(b);
      }catch(e){toast(e.message);}
    });
    document.querySelectorAll('[data-upcoming]').forEach(b=>b.onclick=()=>openActivity(Number(b.dataset.upcoming),b).catch(e=>toast(e.message)));
    document.querySelector('#inbox-more')?.addEventListener('click',()=>show(true));
    if(restore){const target=document.querySelector(restore)||document.querySelector(`[data-inbox-read="${filter}"]`);target?.focus({preventScroll:true});}
    window.scrollTo({top:y,behavior:'instant'});
  }
  function rows(){
    let day='';return items.map(n=>{
      const group=new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',year:'numeric',month:'long',day:'numeric'}).format(new Date(n.created));
      const heading=group!==day?`<h2 class="inbox-day">${esc(group)}</h2>`:'';day=group;
      const moderation=n.event_key?.startsWith('moderation:')||false;
      const chat=/^(chat|announcement):/.test(n.event_key||'');
      const action=moderation?'查看檢舉與申訴':chat?'開啟活動聊天室':n.kind==='application'?'查看報名與活動':'查看活動詳情';
      return `${heading}<article class="notice ${n.read?'':'notice-unread'}"><div class="notice-icon">${icon(chat?'chat':symbols[n.kind]||'spark')}</div><div class="notice-body"><div class="notice-meta"><span>${kinds[n.kind]||'其他消息'}</span><time datetime="${esc(n.created)}">${esc(date(n.created))}</time>${n.read?'':'<span class="notice-dot" aria-label="未讀"></span>'}</div><h3>${esc(n.text)}</h3><p class="notice-context">${esc(n.activity_title)} · ${esc(date(n.activity_start))}</p>${n.outdated?'<p class="notice-outdated">這是先前的提醒，活動時間或參與狀態可能已變更，請以詳情為準。</p>':''}<div class="notice-actions"><button class="text-link" data-notice-open="${n.id}" data-activity="${n.activity_id}" data-case="${moderation}" data-chat="${chat}" data-unread="${n.read?0:1}">${action} ${icon('arrow')}</button><button class="notice-toggle" data-notice-toggle="${n.id}" data-read="${n.read?0:1}">${n.read?'標為未讀':'標為已讀'}</button></div></div></article>`;
    }).join('');
  }
  async function toggle(id,read){try{await api('/notifications/'+id+'/read','POST',{read});await refreshUnread();await show();}catch(e){toast(e.message);}}
  async function markOpenedRead(opener){
    const id=Number(opener.dataset.noticeOpen),memberId=state.user?.id;
    await api('/notifications/'+id+'/read','POST',{read:true});
    if(state.user?.id!==memberId)return;
    const item=items.find(notice=>notice.id===id);
    if(item)item.read=true;
    const row=document.querySelector(`[data-notice-open="${id}"]`)?.closest('.notice');
    if(row){
      row.classList.remove('notice-unread');
      row.querySelector('.notice-dot')?.remove();
      row.querySelector('[data-notice-open]').dataset.unread='0';
      const toggleButton=row.querySelector('[data-notice-toggle]');
      toggleButton.dataset.read='0';
      toggleButton.textContent='標為未讀';
    }
    await refreshUnread();
  }
  async function preferences(){
    const memberId=state.user?.id;
    try{
      const p=await api('/notifications/settings');
      if(state.user?.id!==memberId||state.view!=='notifications')return;
      modal('讓提醒，剛好就好。',`<p class="dialog-lead">留下重要的消息，把出發前的空間留給自己。</p><form id="notification-settings"><div class="reminder-setting"><div>${icon('clock')}<b>活動開始前提醒</b><p>只提醒仍在活動中的成員。活動改期後，會依新的時間重新判斷。</p></div><label class="check"><input type="checkbox" name="start_reminders" ${p.start_reminders?'checked':''}>開啟</label></div><label class="field reminder-lead">提前多久提醒<select name="lead_minutes">${[[30,'30 分鐘'],[60,'1 小時'],[120,'2 小時'],[1440,'24 小時']].map(([v,label])=>`<option value="${v}" ${p.lead_minutes===v?'selected':''}>${label}</option>`).join('')}</select></label><div class="reminder-setting"><div>${icon('people')}<b>招募截止前提醒</b><p>由你發起的活動在兩小時內截止且仍缺人時提醒，同時告知待審申請數。</p></div><label class="check"><input type="checkbox" name="recruitment_reminders" ${p.recruitment_reminders?'checked':''}>開啟</label></div><p class="help">設定只影響之後產生的站內提醒。申請結果與活動異動仍會通知，既有提醒不會刪除；已開始的活動不追補。</p><p class="form-error" role="alert"></p><div class="form-actions"><button class="btn primary" type="submit">儲存提醒設定 ${icon('arrow')}</button></div></form>`,{backToProfile:true});
      const form=document.querySelector('#notification-settings');protect(form,{title:'提醒設定尚未儲存',message:'你的調整還沒有儲存。離開後，原本的提醒設定會保持不變。'});
      form.elements.start_reminders.setAttribute('aria-label','活動開始前提醒');
      form.elements.recruitment_reminders.setAttribute('aria-label','招募截止前提醒');
      form.elements.lead_minutes.disabled=!form.elements.start_reminders.checked;
      form.elements.start_reminders.onchange=()=>{form.elements.lead_minutes.disabled=!form.elements.start_reminders.checked;};
      form.onsubmit=async e=>{e.preventDefault();if(form.dataset.submitting==='true')return;form.dataset.submitting='true';const button=form.querySelector('[type=submit]');button.disabled=true;try{await api('/notifications/settings','PATCH',{start_reminders:form.elements.start_reminders.checked,lead_minutes:Number(form.elements.lead_minutes.value),recruitment_reminders:form.elements.recruitment_reminders.checked});if(form.isConnected&&state.user?.id===memberId){document.querySelector('#dialog').close();toast('提醒設定已儲存');}}catch(e){if(form.isConnected)form.querySelector('.form-error').textContent=e.message;}finally{delete form.dataset.submitting;button.disabled=false;}};
    }catch(e){toast(e.message);}
  }
  return {show,notice,disconnected,preferences};
}

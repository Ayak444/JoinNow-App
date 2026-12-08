import {activityCategoryLabel,icon} from './discovery.js';
const phases={cancelled:'活動已取消',time_pending:'時間待協調',upcoming:'即將開始',ongoing:'進行中',ended:'活動已結束',completed:'已完成'};
const statuses={PENDING:'等待審核',ACCEPTED:'申請通過',REJECTED:'未通過',ACTIVE:'有效參與',LEFT:'已退出',REMOVED:'已移除',WAITING:'等待資格審核',APPROVED:'候補資格通過',OFFERED:'待確認遞補',JOINED:'已遞補加入',CANCELLED:'已取消候補',EXPIRED:'候補已結束'};
const tabs={hosted:'我發起的',joined:'已加入',applications:'申請進度',participations:'參與紀錄',favorites:'我的收藏',waitlist:'候補進度'};
const arrivalLabels={ON_WAY:'已出發',LATE:'晚到 10 分鐘',NEED_DIRECTIONS:'找不到集合點'};

export function createWorkspace({state,api,esc,date,openActivity,activityForm,navigate,toast,showFollows,showTicket,showScanner,downloadCalendar,bindFavorites,rerun,showCalendar}){
  let owner=null,tab='joined',filter='',category='',keyword='',attendance='',page=1,data=null,request=0,focusAfter=null;
  let chatRevision=0, checkingChat=false;
  let todayRequest=0, todayTimer;
  function rememberSearch(){const input=document.querySelector('#workspace-search [name=q]');if(input)keyword=input.value.trim();}
  function chooseTab(next,status=''){tab=next;filter=status;category='';keyword='';attendance='';page=1;focusAfter='[data-workspace-tab="'+tab+'"]';reload();}
  const idOf=a=>['hosted','favorites'].includes(tab)?a.id:a.activity_id;
  const label=a=>a.phase==='cancelled'?phases.cancelled:['applications','waitlist'].includes(tab)?statuses[a.status]:tab==='participations'&&a.status!=='ACTIVE'?statuses[a.status]:phases[a.phase];
  const filterOptions=()=>tab==='waitlist'?{WAITING:'等待資格審核',APPROVED:'候補中',OFFERED:'待確認遞補',JOINED:'已遞補加入',REJECTED:'未通過',CANCELLED:'已取消',EXPIRED:'已結束'}:tab==='applications'?{PENDING:'等待審核',ACCEPTED:'申請通過',REJECTED:'未通過'}:tab==='participations'?{...phases,LEFT:'已退出',REMOVED:'已移除'}:tab==='hosted'?{needs_review:'有申請待審',...phases}:phases;
  // server-paged-workspace
  async function fetchPage(append=false){
    const uid=state.user?.id,version=++request;if(!uid)return;
    const button=document.querySelector('#workspace-more');if(button){button.disabled=true;button.textContent='正在載入…';}
    document.querySelector('#workspace-list')?.setAttribute('aria-busy','true');
    try {
      const q = new URLSearchParams({tab:tab || 'auto', page:String(page), q:keyword, status:filter, category});
      if (attendance && tab === 'participations') q.set('attendance', attendance);
      const next = await api('/dashboard?' + q);
      if(state.view!=='dashboard'||state.user?.id!==uid||version!==request)return;
      tab = next.tab;
      next.items=append?[...data.items,...next.items.filter(a=>!data.items.some(old=>old.id===a.id))]:next.items;data=next;
      if(!document.querySelector('#workspace-list')||!append)render();else display();if (focusAfter) {
        const target = document.querySelector(focusAfter) || document.querySelector('#workspace-list-title');
        if (target) {
          if (target.tagName === 'H2') target.tabIndex = -1;
          target.focus({preventScroll:true});
        }
        focusAfter = null;
      }
    }catch(e){if(state.view==='dashboard'&&state.user?.id===uid&&version===request){toast(e.message);page=Math.max(1,page-(append?1:0));if(!data||!document.querySelector('#workspace-list')){document.querySelector('#main').innerHTML=`<section class="wrap page"><h1>我的活動</h1><div class="empty"><b>暫時無法載入你的計畫。</b>${esc(e.message)}</div><button class="btn" id="workspace-retry">重新載入</button></section>`;document.querySelector('#workspace-retry').onclick=show;}}}
    finally{if(version===request){document.querySelector('#workspace-list')?.removeAttribute('aria-busy');const b=document.querySelector('#workspace-more');if(b){b.disabled=false;b.textContent='載入更多紀錄';}}}
  }
  async function show(destination, favoriteId) {
    const uid=state.user?.id;
    if (owner !== uid || destination === 'favorites') {
      owner=uid;
      tab=destination === 'favorites' ? destination : '';
      filter=category=keyword=attendance='';
      data=null;
    }
    if (favoriteId && tab === 'favorites') {
      const buttons = [...document.querySelectorAll('#workspace-list [data-favorite]')];
      const index = buttons.findIndex(button => Number(button.dataset.favorite) === favoriteId);
      const adjacent = index >= 0 && (buttons[index + 1] || buttons[index - 1]);
      focusAfter = adjacent ? `#workspace-list [data-favorite="${adjacent.dataset.favorite}"]` : '#workspace-list-title';
    }
    page=1;
    await fetchPage();
    if (destination === 'favorites' && state.view === 'dashboard' && state.user?.id === uid) {
      const heading=document.querySelector('#workspace-list-title');
      if (heading) {
        heading.tabIndex=-1;
        heading.focus();
      }
    }
  }
  function reload(){page=1;fetchPage();}
  const followButton=()=>`<button type="button" class="btn outline" id="workspace-follows">${icon('bookmark')}管理追蹤</button>`;
  const attendanceFilters={PRESENT:'已出席',ABSENT:'未出席',UNMARKED:'待登記'};
  function render(){
    const previousY=window.scrollY;
    document.querySelector('#main').innerHTML=`<section class="wrap page workspace-page"><div class="workspace-heading"><div><div class="eyebrow">YOUR PLANS, COMING TOGETHER</div><h1>每一個「一起」，都有進展。</h1><p class="subtitle">從第一聲邀請，到真正成行。把你的計畫，好好放在這裡。</p></div><div class="workspace-follow-action">${tab==='favorites'?'':followButton()}<button type="button" class="btn outline" id="workspace-calendar">${icon('calendar')}活動日曆</button><button class="btn primary" id="workspace-create">快速揪團 ${icon('arrow')}</button></div></div>
      <section id="workspace-actions" aria-label="待你確認" hidden></section>
      <div class="workspace-stats">${[['upcoming','接下來的相約','場即將開始'],['waiting','等待一個回音','筆申請待審'],['to_review','輪到你來決定','筆申請待處理'],['completed','已一起完成','場活動']].map(([k,title,unit])=>`<button type="button" data-workspace-summary="${k}" aria-label="${title}：${data.summary[k]} ${unit}，查看清單"><span>${title} ${icon('arrow')}</span><b>${data.summary[k]}</b><small>${unit}</small></button>`).join('')}</div>
      <div class="workspace-tabs" role="group" aria-label="我的活動分類">${Object.entries(tabs).map(([key,title])=>`<button data-workspace-tab="${key}" aria-pressed="${tab===key}">${title}<span>${data.counts[key]}</span></button>`).join('')}</div>
      ${tab==='favorites'?`<section class="workspace-collection"><div><h2>追蹤主題</h2><p>收藏保留單一活動。追蹤主題可收到同類新活動的站內通知。</p></div>${followButton()}</section>`:''}
      <form class="workspace-filters" id="workspace-search"><label class="workspace-search">${icon('search')}<span class="sr-only">搜尋我的活動</span><input name="q" placeholder="搜尋活動名稱或地點" value="${esc(keyword)}"></label><label>狀態<select id="workspace-status"><option value="">全部狀態</option>${Object.entries(filterOptions()).map(([k,v])=>`<option value="${k}" ${filter===k?'selected':''}>${v}</option>`).join('')}</select></label><label>類型<select id="workspace-category"><option value="">全部類型</option>${state.categories.map(c=>`<option ${category===c?'selected':''}>${esc(c)}</option>`).join('')}</select></label>${tab==='participations'?`<label>出席<select id="workspace-attendance"><option value="">全部出席狀態</option>${Object.entries(attendanceFilters).map(([key,label])=>`<option value="${key}" ${attendance===key?'selected':''}>${label}</option>`).join('')}</select></label>`:''}<button class="btn" type="submit">搜尋</button><button class="text-link" type="button" id="workspace-clear" ${keyword||filter||category||attendance?'':'hidden'}>清除條件</button></form>
      <div class="workspace-list-heading"><div><h2 id="workspace-list-title">${tabs[tab]}</h2><p id="workspace-count" role="status"></p></div><button class="text-link" id="workspace-refresh">重新整理 ${icon('clock')}</button></div><div id="workspace-list" aria-live="polite"></div><div class="workspace-more"><button class="btn" id="workspace-more">載入更多紀錄</button></div><p class="workspace-footnote">${icon('clock')}${tab==='participations'?'活動進度與出席分開記錄。待登記表示主辦尚未登記出席。':tab==='joined'||tab==='hosted'?'時間為臺北時間。下載 .ics 後請開啟檔案匯入，活動變更時需重新下載。':'時間為臺北時間。'}</p></section>`;
    const actionRegion=document.querySelector('#workspace-actions');
    api('/dashboard/actions').then(({items})=>{
      if(!actionRegion.isConnected||!items.length)return;
      actionRegion.hidden=false;
      const labels={poll:'回覆候選時段',rsvp:'確認出席',offer:'確認候補名額'};
      actionRegion.innerHTML='<h2>待你確認</h2>'+items.map(item=>`<button type="button" class="calendar-entry" data-action-event="${item.id}" data-action-kind="${item.kind}"><strong>${esc(item.title)}</strong><span>${labels[item.kind]} · ${esc(date(item.due))}</span></button>`).join('');
      actionRegion.querySelectorAll('button').forEach(button=>button.onclick=()=>openActivity(Number(button.dataset.actionEvent),button,{actionFocus:button.dataset.actionKind}).catch(e=>toast(e.message)));
    }).catch(()=>{});
    document.querySelector('#workspace-follows')?.addEventListener('click',showFollows);document.querySelector('#workspace-calendar').onclick=()=>showCalendar();document.querySelector('#workspace-create').onclick=()=>activityForm();document.querySelector('#workspace-refresh').onclick=show;
    document.querySelectorAll('[data-workspace-tab]').forEach(b=>b.onclick=()=>chooseTab(b.dataset.workspaceTab));
    document.querySelectorAll('[data-workspace-summary]').forEach(b=>b.onclick=()=>{const target={upcoming:['participations','upcoming'],waiting:['applications','PENDING'],to_review:['hosted','needs_review'],completed:['participations','completed']}[b.dataset.workspaceSummary];chooseTab(...target);});
    document.querySelector('#workspace-search').onsubmit=e=>{e.preventDefault();keyword=new FormData(e.target).get('q').trim();page=1;reload();};
    document.querySelector('#workspace-status').onchange=e=>{rememberSearch();filter=e.target.value;page=1;focusAfter='#workspace-status';reload();};
    document.querySelector('#workspace-category').onchange=e=>{rememberSearch();category=e.target.value;page=1;focusAfter='#workspace-category';reload();};
    const attendanceSelect=document.querySelector('#workspace-attendance');
    if (attendanceSelect) attendanceSelect.onchange=()=>{
      rememberSearch();
      attendance=attendanceSelect.value;
      focusAfter='#workspace-attendance';
      reload();
    };
    document.querySelector('#workspace-clear').onclick=()=>{keyword=category=filter=attendance='';focusAfter='#workspace-list-title';reload();};
    document.querySelector('#workspace-more').onclick=()=>{page+=1;fetchPage(true);};display();window.scrollTo({top:previousY,behavior:'instant'});
  }
  function display(){
    const matches=data.items;document.querySelector('#workspace-count').textContent=`${data.pagination.total} 筆${keyword||filter||category||attendance?'符合條件的':''}紀錄 · 已顯示 ${matches.length} 筆`;
    document.querySelector('#workspace-more').hidden=!data.pagination.has_more;
    const container=document.querySelector('#workspace-list');container.innerHTML=matches.length?matches.map(row).join(''):`<div class="empty"><b>${keyword||filter||category||attendance?'沒有符合篩選的活動。':tab==='favorites'?'還沒有收藏的活動。':tab==='participations'?'還沒有參與紀錄。':'還沒有這類活動。'}</b>${keyword||filter||category||attendance?'可以清除條件再試。':tab==='favorites'?'在探索活動按書籤，就能在這裡找到。':tab==='participations'?'活動核准後，進度與出席會顯示在這裡。':'到探索活動看看下一場相約。'}<div class="workspace-empty-action"><button class="btn outline" id="workspace-explore">探索活動 ↗</button></div></div>`;
    document.querySelector('#workspace-explore')?.addEventListener('click',()=>navigate('explore'));
    bindFavorites(container);
    container.querySelectorAll('[data-workspace-calendar]').forEach(button=>{
      button.onclick=()=>downloadCalendar(Number(button.dataset.workspaceCalendar),button);
    });
    container.querySelectorAll('[data-workspace-scanner]').forEach(b=>b.onclick=()=>showScanner(Number(b.dataset.workspaceScanner)).catch(e=>toast(e.message)));
    container.querySelectorAll('[data-workspace-ticket]').forEach(b=>b.onclick=()=>showTicket(Number(b.dataset.workspaceTicket)).catch(e=>toast(e.message)));
    container.querySelectorAll('[data-workspace-rerun]').forEach(button=>button.onclick=()=>rerun(Number(button.dataset.workspaceRerun)));
    container.querySelectorAll('[data-workspace-open]').forEach(b=>b.onclick=()=>openActivity(Number(b.dataset.workspaceOpen),b).catch(e=>toast(e.message)));
    container.querySelectorAll('[data-workspace-chat]').forEach(b=>b.onclick=()=>openActivity(Number(b.dataset.workspaceChat),b,{chatFocus:true}).catch(e=>toast(e.message)));
    container.querySelectorAll('[data-arrival-activity]').forEach(bindArrival);
  }
  const unreadLabel=count=>count>99?'99+ 則未讀':count?count+' 則未讀':'';
  const chatButton=(activity,id=idOf(activity))=>`<button type="button" class="btn outline" data-workspace-chat="${id}">${icon('chat')}活動聊天室 <span class="workspace-chat-unread" ${activity.chat_unread?'':'hidden'}>${unreadLabel(activity.chat_unread)}</span></button>`;
  function updateChatUnread(id,count){
    if(state.view==='dashboard'&&state.user?.id===owner){
      chatRevision++;
      for(const item of data?.items||[])if(idOf(item)===id)item.chat_unread=count;
    }
    for(const badge of document.querySelectorAll(`[data-workspace-chat="${id}"] .workspace-chat-unread`)){
      const label=unreadLabel(count);
      if(badge.textContent!==label)badge.textContent=label;
      badge.hidden=!count;
    }
  }
  async function refreshChatUnread(){
    if(checkingChat||state.view!=='dashboard'||!owner||document.hidden)return;
    const buttons=document.querySelectorAll('[data-workspace-chat]');
    const ids=[...new Set([...buttons].map(button=>Number(button.dataset.workspaceChat)))].slice(0,100);
    if(!ids.length)return;
    const uid=owner, version=request, revision=chatRevision;
    checkingChat=true;
    try{
      const {unread}=await api('/chat/unread?activities='+ids.join(','));
      if(owner===uid&&request===version&&chatRevision===revision)
        for(const id of ids)updateChatUnread(id,unread[id]||0);
    }finally{checkingChat=false;}
  }
  function bindArrival(panel){
    const buttons=[...panel.querySelectorAll('[data-arrival-status]')];
    const message=panel.querySelector('.arrival-feedback');
    let retry=null;
    for(const button of buttons)button.onclick=async()=>{
      if(button.getAttribute('aria-pressed')==='true')return;
      const status=button.dataset.arrivalStatus;
      if(retry?.status!==status)retry={status,id:crypto.randomUUID()};
      const uid=state.user.id;
      buttons.forEach(control=>control.disabled=true);
      try{
        await api(`/activities/${panel.dataset.arrivalActivity}/chat`,'POST',{arrival_status:status,request_id:retry.id});
        retry=null;
        if(!panel.isConnected||state.user?.id!==uid)return;
        buttons.forEach(control=>control.setAttribute('aria-pressed',String(control===button)));
        message.textContent=`${arrivalLabels[status]}，已回報到活動聊天室。`;
        const roster=panel.querySelector('.arrival-roster');
        if(roster){
          roster.querySelector(`[data-arrival-member="${uid}"]`)?.remove();
          roster.querySelector('ul').insertAdjacentHTML('afterbegin',arrivalRow({member_id:uid,name:state.user.name,label:arrivalLabels[status]}));
          roster.querySelector('summary').textContent=`成員最新回報 · ${roster.querySelectorAll('li').length} 人`;
          roster.open=true;
        }
      }catch(error){if(panel.isConnected)message.textContent=error.message;}
      finally{buttons.forEach(control=>control.disabled=false);}
    };
  }
  const arrivalRow=report=>`<li data-arrival-member="${report.member_id}"><span>${esc(report.name)}</span><strong>${esc(report.label)}</strong></li>`;
  function arrivalPanel(activity,host,id=idOf(activity)){
    const reports=activity.arrival_reports||[];
    const mine=reports.find(report=>report.member_id===state.user.id);
    return `<div class="departure-arrival" data-arrival-activity="${id}"><h5>集合狀態</h5>
      <div class="arrival-buttons" role="group" aria-label="快速回報集合狀態">${Object.entries(arrivalLabels).map(([status,label])=>`<button type="button" class="btn outline" data-arrival-status="${status}" aria-pressed="${mine?.status===status}">${label}</button>`).join('')}</div>
      <p class="arrival-feedback" role="status">${mine?`已回報：${esc(mine.label)}`:'點選狀態即可傳到活動聊天室。'}</p>
      ${host?`<details class="arrival-roster" ${reports.length&&reports.length<=5?'open':''}><summary>成員最新回報 · ${reports.length} 人</summary><ul>${reports.map(arrivalRow).join('')}</ul></details>`:''}
    </div>`;
  }
  function departureMap(activity){
    const place=activity.location.trim();
    const position=Number.isFinite(activity.latitude)&&Number.isFinite(activity.longitude)?`${activity.latitude},${activity.longitude}`:place;
    return !activity.is_online&&place&&place!=='地點待協調'
      ? `https://www.google.com/maps/search/?${new URLSearchParams({api:'1',query:position})}` : '';
  }
  function departureCard(activity,host,{id=idOf(activity),today=false}={}){
    const place=activity.location.trim(),announcement=activity.latest_announcement;
    const map=today?'':departureMap(activity);
    let notice='<p class="departure-no-announcement">主辦人尚未發布公告。</p>';
    if(announcement){
      const characters=[...announcement.body],previewLength=90;
      const message=`<p class="departure-message">${esc(announcement.body)}</p>`;
      notice=`<time datetime="${esc(announcement.created)}">${esc(date(announcement.created))}</time>`+(characters.length>previewLength
        ? `<details class="departure-announcement-details"><summary><span class="departure-preview">${esc(characters.slice(0,previewLength).join(''))}…</span><span class="departure-expand"><span>查看完整公告</span><span>收合公告</span></span></summary>${message}</details>`
        : message);
    }
    return `<section class="workspace-departure" data-workspace-departure="${id}" aria-labelledby="departure-title-${id}">
      <h4 id="departure-title-${id}">出發資訊</h4>
      <dl class="departure-facts">
        <div><dt>${icon('clock')}活動時間</dt><dd><time datetime="${esc(activity.start)}">${esc(date(activity.start))}</time> 至 <time datetime="${esc(activity.end)}">${esc(date(activity.end))}</time></dd></div>
        <div><dt>${icon(activity.is_online?'globe':'pin')}${activity.is_online?'集合方式':'集合點'}</dt><dd>${esc(place||'地點待協調')}</dd></div>
      </dl>
      <div class="departure-actions">
        ${chatButton(activity,id)}
        ${map?`<a class="btn outline" href="${esc(map)}" target="_blank" rel="noopener noreferrer">${icon('pin')}開啟地圖</a>`:''}
        ${today?'':`<button type="button" class="btn outline workspace-qr" data-workspace-${host?'scanner':'ticket'}="${id}">${icon('qr')}${host?'報到工作台':'我的報到碼'}</button>`}
      </div>
      ${arrivalPanel(activity,host,id)}
      <div class="departure-announcement"><h5>最新公告</h5>${notice}</div>
    </section>`;
  }
  async function mountToday(root){
    clearTimeout(todayTimer);
    const uid=state.user?.id,version=++todayRequest;
    const current=()=>root.isConnected&&state.view==='explore'&&state.user?.id===uid&&version===todayRequest;
    if(!uid)return;
    try{
      const {activity}=await api('/dashboard/today');
      if(!current())return;
      if(!activity){root.hidden=true;root.replaceChildren();return;}
      const {id}=activity,host=activity.role==='HOST',map=departureMap(activity);
      const opened=root.dataset.activityId===String(id)&&root.querySelector('#today-departure')?.hidden===false;
      const canCheckin=activity.checkin_available&&(host||!activity.checked_in);
      root.dataset.activityId=id;
      root.innerHTML=`<section class="today-activity-card" aria-labelledby="today-activity-title">
        <div class="today-activity-summary">
          <div><h2 id="today-activity-title">今天要去的活動</h2><h3>${esc(activity.title)}</h3>
            <p>${icon('clock')}<time datetime="${esc(activity.start)}">${esc(date(activity.start))}</time><span> · ${esc(activity.location)}</span></p></div>
          <div class="today-activity-actions">
            ${map?`<a class="btn outline" href="${esc(map)}" target="_blank" rel="noopener noreferrer">${icon('pin')}開啟地圖</a>`:''}
            ${canCheckin?`<button type="button" class="btn outline" data-today-checkin>${icon('qr')}${host?'報到工作台':'我的報到碼'}</button>`:''}
            <button type="button" class="btn primary" id="today-departure-toggle" aria-controls="today-departure" aria-expanded="${opened}">${opened?'收合出發資訊':'出發資訊'}</button>
          </div>
        </div>
        <div id="today-departure" ${opened?'':'hidden'}>
          ${!host&&activity.checked_in?'<p class="help">已完成報到</p>':
            !activity.checkin_available?`<p class="help">QR 報到於 ${esc(date(activity.checkin_opens))} 開放</p>`:''}
          ${departureCard(activity,host,{id,today:true})}
        </div>
      </section>`;
      root.hidden=false;
      const toggle=root.querySelector('#today-departure-toggle'),departure=root.querySelector('#today-departure');
      toggle.onclick=()=>{
        departure.hidden=!departure.hidden;
        toggle.setAttribute('aria-expanded',String(!departure.hidden));
        toggle.textContent=departure.hidden?'出發資訊':'收合出發資訊';
      };
      const checkin=root.querySelector('[data-today-checkin]');
      if(checkin)checkin.onclick=()=>(host?showScanner(id):showTicket(id)).catch(error=>toast(error.message));
      const chat=root.querySelector('[data-workspace-chat]');
      chat.onclick=()=>openActivity(id,chat,{chatFocus:true}).catch(error=>toast(error.message));
      root.querySelectorAll('[data-arrival-activity]').forEach(bindArrival);
      const boundary=Math.min(Date.parse(activity.end),activity.checkin_available?Infinity:Date.parse(activity.checkin_opens));
      const delay=boundary-Date.now();
      if(delay>0)todayTimer=setTimeout(()=>{if(current())mountToday(root);},delay+250);
    }catch{/* A personal shortcut should not stop public discovery from loading. */}
  }
  function row(a){
    const dateObj=a.start?new Date(a.start):null,month=dateObj?new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',month:'short'}).format(dateObj):'待協調',day=dateObj?new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Taipei',day:'numeric'}).format(dateObj):'–';
    const status=tab==='participations'&&a.exit_timing==='LATE'?'臨時取消':label(a),host=tab==='hosted'||a.role==='HOST';
    const calendarAvailable = ['joined','hosted'].includes(tab) && ['upcoming','ongoing'].includes(a.phase);
    const hasDeparture=calendarAvailable||(tab==='participations'&&a.status==='ACTIVE'&&['upcoming','ongoing'].includes(a.phase));
    const attendanceText = tab === 'participations' && (
      attendanceFilters[a.attendance_status] ||
      (a.status === 'ACTIVE' && ['ended','completed'].includes(a.phase) ? '待登記' : '')
    );
    const note=tab==='applications'?(a.participation_status==='LEFT'?'你在申請通過後已退出，這筆申請結果保留為歷史。':a.participation_status==='REMOVED'?'你在申請通過後已被移除，請以參與紀錄為準。':a.review_blocked?'活動已額滿、逾期或停止招募，暫時無法核准；申請仍保留待審。':''):a.phase==='ended'&&(!a.status||a.status==='ACTIVE'||tab==='hosted')?'活動時間已結束，等待發起人確認結果。':'';
    return `<article class="workspace-row${hasDeparture?' has-departure':''}"><div class="workspace-date" aria-hidden="true"><span>${esc(month)}</span><b>${esc(day)}</b></div><div class="workspace-body"><div class="workspace-row-meta">${activityCategoryLabel(a.category,esc)}<span>${tab==='applications'?'申請紀錄':tab==='waitlist'?'候補紀錄':tab==='favorites'?'已收藏':host?'由你發起':'參與者'}</span><span class="badge ${a.status==='REJECTED'||a.status==='LEFT'||a.status==='REMOVED'?'neutral':''}">${status}</span>${(a.status==='CLOSED'||a.activity_status==='CLOSED')&&a.phase==='upcoming'?'<span class="badge neutral">停止招募</span>':''}</div><h3><button data-workspace-open="${idOf(a)}">${esc(a.title)}${tab==='joined'&&calendarAvailable?icon('arrow','workspace-title-arrow'):''}</button></h3>${hasDeparture?'':`<div class="workspace-row-details"><span>${icon('clock')}${esc(date(a.start))}</span><span>${icon('pin')}${esc(a.location)}</span></div>`}${tab==='applications'?`<p class="workspace-message">申請於 ${esc(date(a.created))}${a.message?' · 留言：'+esc(a.message):''}</p>`:''}${note?`<p class="workspace-note">${esc(note)}</p>`:''}${tab==='waitlist'&&a.status==='OFFERED'?`<p class="workspace-note">遞補確認期限：${esc(date(a.offer_expires))}，請進入活動確認。</p>`:''}${attendanceText?`<p class="workspace-attendance">出席紀錄 <b>${esc(attendanceText)}</b></p>`:''}</div>${hasDeparture?departureCard(a,host):''}<div class="workspace-row-action">${!hasDeparture&&(host||['joined','participations'].includes(tab)&&a.status==='ACTIVE')?chatButton(a):''}${tab==='favorites'?`<button type="button" class="btn text workspace-remove-save" data-favorite="${idOf(a)}" data-saved="true" aria-label="取消收藏 ${esc(a.title)}">${icon('bookmark')}<span>取消收藏</span></button>`:''}${calendarAvailable?`<button type="button" class="btn outline" data-workspace-calendar="${idOf(a)}" aria-label="下載 ${esc(a.title)} 的 .ics 行事曆">${icon('calendar')}<span>行事曆 <small>.ics</small></span></button>`:''}${tab==='joined'&&a.start&&!calendarAvailable?`<button type="button" class="btn outline workspace-qr" data-workspace-ticket="${idOf(a)}">${icon('qr')}我的報到碼</button>`:''}${tab==='hosted'?`${a.start&&a.phase!=='cancelled'&&!calendarAvailable?`<button type="button" class="btn outline workspace-qr" data-workspace-scanner="${idOf(a)}">${icon('qr')}報到工作台</button>`:''}${['ended','completed','cancelled'].includes(a.phase)?`<button type="button" class="btn text" data-workspace-rerun="${idOf(a)}">再揪一次</button>`:''}<span class="workspace-capacity"><b>${a.confirmed}</b> / ${a.capacity} 人</span>${a.pending_count?`<span class="workspace-pending">${a.pending_count} 筆待審</span>`:''}`:''}${tab==='joined'&&calendarAvailable?'':`<button class="btn ${tab==='hosted'&&a.pending_count?'primary':'outline'}" data-workspace-open="${idOf(a)}">${tab==='hosted'?(a.pending_count?'審核與管理':'管理活動'):tab==='waitlist'&&a.status==='OFFERED'?'查看遞補邀請':'查看活動'} ${icon('arrow')}</button>`}</div></article>`;
  }
  return {show,updateChatUnread,refreshChatUnread,mountToday};
}

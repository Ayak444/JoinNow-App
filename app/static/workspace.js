import {icon} from './discovery.js';
const phases={upcoming:'即將開始',ongoing:'進行中',ended:'已結束・待確認',completed:'已完成'};
const statuses={PENDING:'等待審核',ACCEPTED:'申請通過',REJECTED:'未通過',ACTIVE:'有效參與',LEFT:'已退出',REMOVED:'已移除',WAITING:'等待資格審核',APPROVED:'候補資格通過',OFFERED:'待確認遞補',JOINED:'已遞補加入',CANCELLED:'已取消候補',EXPIRED:'候補已結束'};
const tabs={hosted:'我發起的',joined:'已加入',applications:'申請進度',participations:'參與紀錄',favorites:'我的收藏',waitlist:'候補進度'};

export function createWorkspace({state,api,esc,date,detail,activityForm,navigate,toast,showFollows,showTicket,showScanner}){
  let owner=null,tab='joined',filter='',category='',keyword='',page=1,data=null,request=0,focusAfter=null;
  function rememberSearch(){const input=document.querySelector('#workspace-search [name=q]');if(input)keyword=input.value.trim();}
  function chooseTab(next,status=''){tab=next;filter=status;category='';keyword='';page=1;focusAfter='[data-workspace-tab="'+tab+'"]';reload();}
  const idOf=a=>['hosted','favorites'].includes(tab)?a.id:a.activity_id;
  const label=a=>['applications','waitlist'].includes(tab)?statuses[a.status]:tab==='participations'&&a.status!=='ACTIVE'?statuses[a.status]:phases[a.phase];
  const filterOptions=()=>tab==='waitlist'?{WAITING:'等待資格審核',APPROVED:'候補中',OFFERED:'待確認遞補',JOINED:'已遞補加入',REJECTED:'未通過',CANCELLED:'已取消',EXPIRED:'已結束'}:tab==='applications'?{PENDING:'等待審核',ACCEPTED:'申請通過',REJECTED:'未通過'}:tab==='participations'?{...phases,LEFT:'已退出',REMOVED:'已移除'}:tab==='hosted'?{needs_review:'有申請待審',...phases}:phases;
  // server-paged-workspace
  async function fetchPage(append=false){
    const uid=state.user?.id,version=++request;if(!uid)return;
    const button=document.querySelector('#workspace-more');if(button){button.disabled=true;button.textContent='正在載入…';}
    document.querySelector('#workspace-list')?.setAttribute('aria-busy','true');
    try{const q=new URLSearchParams({tab,page:String(page),q:keyword,status:filter,category});let next=await api('/dashboard?'+q);
      if(state.view!=='dashboard'||state.user?.id!==uid||version!==request)return;
      if(owner!==uid){owner=uid;tab=next.suggested_tab;filter='';category='';keyword='';page=1;next=await api('/dashboard?'+new URLSearchParams({tab,page:'1'}));if(state.view!=='dashboard'||state.user?.id!==uid||version!==request)return;}
      next.items=append?[...data.items,...next.items.filter(a=>!data.items.some(old=>old.id===a.id))]:next.items;data=next;
      if(!document.querySelector('#workspace-list')||!append)render();else display();if(focusAfter){document.querySelector(focusAfter)?.focus({preventScroll:true});focusAfter=null;}
    }catch(e){if(state.view==='dashboard'&&state.user?.id===uid&&version===request){toast(e.message);page=Math.max(1,page-(append?1:0));if(!data||!document.querySelector('#workspace-list')){document.querySelector('#main').innerHTML=`<section class="wrap page"><h1>我的活動</h1><div class="empty"><b>暫時無法載入你的計畫。</b>${esc(e.message)}</div><button class="btn" id="workspace-retry">重新載入</button></section>`;document.querySelector('#workspace-retry').onclick=show;}}}
    finally{if(version===request){document.querySelector('#workspace-list')?.removeAttribute('aria-busy');const b=document.querySelector('#workspace-more');if(b){b.disabled=false;b.textContent='載入更多紀錄';}}}
  }
  async function show(){page=1;return fetchPage();}
  function reload(){page=1;fetchPage();}
  function render(){
    const previousY=window.scrollY;
    document.querySelector('#main').innerHTML=`<section class="wrap page workspace-page"><div class="workspace-heading"><div><div class="eyebrow">YOUR PLANS, COMING TOGETHER</div><h1>每一個「一起」，都有進展。</h1><p class="subtitle">從第一聲邀請，到真正成行。把你的計畫，好好放在這裡。</p></div><div class="workspace-follow-action"><button type="button" class="btn outline" id="workspace-follows">${icon('bookmark')}追蹤主題</button><button class="btn primary" id="workspace-create">發布新需求 ${icon('arrow')}</button></div></div>
      <div class="workspace-stats">${[['upcoming','接下來的相約','場即將開始'],['waiting','等待一個回音','筆申請待審'],['to_review','輪到你來決定','筆申請待處理'],['completed','已一起完成','場活動']].map(([k,title,unit])=>`<button type="button" data-workspace-summary="${k}" aria-label="${title}：${data.summary[k]} ${unit}，查看清單"><span>${title} ${icon('arrow')}</span><b>${data.summary[k]}</b><small>${unit}</small></button>`).join('')}</div>
      <div class="workspace-tabs" role="group" aria-label="我的活動分類">${Object.entries(tabs).map(([key,title])=>`<button data-workspace-tab="${key}" aria-pressed="${tab===key}">${title}<span>${data.counts[key]}</span></button>`).join('')}</div>
      <form class="workspace-filters" id="workspace-search"><label class="workspace-search">${icon('search')}<span class="sr-only">搜尋我的活動</span><input name="q" placeholder="搜尋活動名稱或地點" value="${esc(keyword)}"></label><label>狀態<select id="workspace-status"><option value="">全部狀態</option>${Object.entries(filterOptions()).map(([k,v])=>`<option value="${k}" ${filter===k?'selected':''}>${v}</option>`).join('')}</select></label><label>類型<select id="workspace-category"><option value="">全部類型</option>${state.categories.map(c=>`<option ${category===c?'selected':''}>${esc(c)}</option>`).join('')}</select></label><button class="btn" type="submit">搜尋</button><button class="text-link" type="button" id="workspace-clear" ${keyword||filter||category?'':'hidden'}>清除條件</button></form>
      <div class="workspace-list-heading"><div><h2>${tabs[tab]}</h2><p id="workspace-count" role="status"></p></div><button class="text-link" id="workspace-refresh">重新整理 ${icon('clock')}</button></div><div id="workspace-list" aria-live="polite"></div><div class="workspace-more"><button class="btn" id="workspace-more">載入更多紀錄</button></div><p class="workspace-footnote">${icon('clock')}時間皆為臺北時間。已結束不等於已完成；待發起人確認完成後，才會列入完成紀錄。退出與移除紀錄仍會保留。</p></section>`;
    document.querySelector('#workspace-follows').onclick=showFollows;document.querySelector('#workspace-create').onclick=()=>activityForm();document.querySelector('#workspace-refresh').onclick=show;
    document.querySelectorAll('[data-workspace-tab]').forEach(b=>b.onclick=()=>chooseTab(b.dataset.workspaceTab));
    document.querySelectorAll('[data-workspace-summary]').forEach(b=>b.onclick=()=>{const target={upcoming:['participations','upcoming'],waiting:['applications','PENDING'],to_review:['hosted','needs_review'],completed:['participations','completed']}[b.dataset.workspaceSummary];chooseTab(...target);});
    document.querySelector('#workspace-search').onsubmit=e=>{e.preventDefault();keyword=new FormData(e.target).get('q').trim();page=1;reload();};
    document.querySelector('#workspace-status').onchange=e=>{rememberSearch();filter=e.target.value;page=1;focusAfter='#workspace-status';reload();};
    document.querySelector('#workspace-category').onchange=e=>{rememberSearch();category=e.target.value;page=1;focusAfter='#workspace-category';reload();};
    document.querySelector('#workspace-clear').onclick=()=>{keyword='';category='';filter='';page=1;reload();};
    document.querySelector('#workspace-more').onclick=()=>{page+=1;fetchPage(true);};display();window.scrollTo({top:previousY,behavior:'instant'});
  }
  function display(){
    const matches=data.items;document.querySelector('#workspace-count').textContent=`${data.pagination.total} 筆${keyword||filter||category?'符合條件的':''}紀錄 · 已顯示 ${matches.length} 筆`;
    document.querySelector('#workspace-more').hidden=!data.pagination.has_more;
    const container=document.querySelector('#workspace-list');container.innerHTML=matches.length?matches.map(row).join(''):`<div class="empty"><b>還沒有符合條件的計畫。</b>試試其他關鍵字或清除篩選。<div class="workspace-empty-action"><button class="btn outline" id="workspace-explore">探索活動 ↗</button></div></div>`;
    document.querySelector('#workspace-explore')?.addEventListener('click',()=>navigate('explore'));
    container.querySelectorAll('[data-workspace-scanner]').forEach(b=>b.onclick=()=>showScanner(Number(b.dataset.workspaceScanner)).catch(e=>toast(e.message)));
    container.querySelectorAll('[data-workspace-ticket]').forEach(b=>b.onclick=()=>showTicket(Number(b.dataset.workspaceTicket)).catch(e=>toast(e.message)));
    container.querySelectorAll('[data-workspace-open]').forEach(b=>b.onclick=()=>detail(Number(b.dataset.workspaceOpen)).catch(e=>toast(e.message)));
  }
  function row(a){
    const dateObj=new Date(a.start),month=new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',month:'short'}).format(dateObj),day=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Taipei',day:'numeric'}).format(dateObj);
    const status=label(a),host=tab==='hosted'||a.role==='HOST';
    const note=tab==='applications'?(a.participation_status==='LEFT'?'你在申請通過後已退出，這筆申請結果保留為歷史。':a.participation_status==='REMOVED'?'你在申請通過後已被移除，請以參與紀錄為準。':a.review_blocked?'活動已額滿、逾期或停止招募，暫時無法核准；申請仍保留待審。':''):a.phase==='ended'&&(!a.status||a.status==='ACTIVE'||tab==='hosted')?'活動時間已結束，等待發起人確認結果。':'';
    return `<article class="workspace-row"><div class="workspace-date" aria-hidden="true"><span>${esc(month)}</span><b>${esc(day)}</b></div><div class="workspace-body"><div class="workspace-row-meta"><span>${esc(a.category)}</span><span>${tab==='applications'?'申請紀錄':tab==='waitlist'?'候補紀錄':host?'由你發起':'參與者'}</span><span class="badge ${a.status==='REJECTED'||a.status==='LEFT'||a.status==='REMOVED'?'neutral':''}">${status}</span>${(a.status==='CLOSED'||a.activity_status==='CLOSED')&&a.phase==='upcoming'?'<span class="badge neutral">停止招募</span>':''}</div><h3><button data-workspace-open="${idOf(a)}">${esc(a.title)}</button></h3><div class="workspace-row-details"><span>${icon('clock')}${esc(date(a.start))}</span><span>${icon('pin')}${esc(a.location)}</span></div>${tab==='applications'?`<p class="workspace-message">申請於 ${esc(date(a.created))}${a.message?' · 留言：'+esc(a.message):''}</p>`:''}${note?`<p class="workspace-note">${esc(note)}</p>`:''}${tab==='waitlist'&&a.status==='OFFERED'?`<p class="workspace-note">遞補確認期限：${esc(date(a.offer_expires))}，請進入活動確認。</p>`:''}${a.attendance_status?`<p class="workspace-attendance">出席紀錄：${a.attendance_status==='PRESENT'?'已出席':'未出席'}</p>`:''}</div><div class="workspace-row-action">${tab==='joined'?`<button type="button" class="btn outline workspace-qr" data-workspace-ticket="${idOf(a)}">${icon('qr')}我的報到碼</button>`:''}${tab==='hosted'?`<button type="button" class="btn outline workspace-qr" data-workspace-scanner="${idOf(a)}">${icon('qr')}報到工作台</button><span class="workspace-capacity"><b>${a.confirmed}</b> / ${a.capacity} 人</span>${a.pending_count?`<span class="workspace-pending">${a.pending_count} 筆待審</span>`:''}`:''}<button class="btn ${tab==='hosted'&&a.pending_count?'primary':'outline'}" data-workspace-open="${idOf(a)}">${tab==='hosted'?(a.pending_count?'審核與管理':'管理活動'):tab==='waitlist'&&a.status==='OFFERED'?'查看遞補邀請':'查看活動'} ${icon('arrow')}</button></div></article>`;
  }
  return {show};
}

// Discovery UI: location stays in memory; recommendation reasons come from the API.
import {timeFilterFields,bindSearchTime,taipeiBound} from './search_time.js';
const shapes = {
  pin:'<path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2.5"/>',
  arrow:'<path d="M5 19 19 5M5 5h14v14"/>',
  search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
  spark:'<path d="m12 2 2.8 7.2L22 12l-7.2 2.8L12 22l-2.8-7.2L2 12l7.2-2.8Z"/>',
  compass:'<circle cx="12" cy="12" r="9"/><path d="m16 8-2 6-6 2 2-6Z"/>',
  qr:'<path d="M3 3h6v6H3V3Zm12 0h6v6h-6V3ZM3 15h6v6H3v-6Zm12 0h2v2h-2v-2Zm4 0h2v6h-4v-2h-2m-3-7h3v1m-3 4v4M3 12h6m3-9v6"/>',
  camera:'<path d="M3 7h4l2-3h6l2 3h4v14H3V7Z"/><circle cx="12" cy="13" r="4"/>',
  copy:'<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V3H3v13h5"/>',
  repeat:'<path d="m17 2 4 4-4 4M3 11V8a2 2 0 0 1 2-2h16M7 22l-4-4 4-4m14-1v3a2 2 0 0 1-2 2H3"/>',
  bookmark:'<path d="M6 3h12v19l-6-4-6 4V3Z"/>',
  calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 2v6m10-6v6M3 11h18m-13 5h.01m4 0h.01"/>',
  check:'<path d="m5 12 4 4L19 6"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v6l4 2"/>',
  people:'<circle cx="9" cy="8" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3M17 5a3 3 0 0 1 0 6m2 3a5 5 0 0 1 3 5v2"/>',
  globe:'<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18M5 6h14M5 18h14"/>',
  target:'<circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/><path d="M12 1v4m0 14v4M1 12h4m14 0h4"/>',
  sport:'<ellipse cx="14" cy="8" rx="6" ry="7" transform="rotate(35 14 8)"/><path d="m9 14-7 8m7-6 2 2m0-13 7 6m-9-3 7 6m-4-1 5-9"/>',
  learn:'<path d="M12 5C8 2 4 3 2 4v16c4-2 7-1 10 1 3-2 6-3 10-1V4c-3-1-7-2-10 1Zm0 0v16M5 8h4m-4 4h4m6-4h4m-4 4h4"/>',
  hike:'<path d="m1 21 8-16 5 8 3-5 6 13H1Zm4-8 4 1 2-4m4 4 3 1 2-1"/><circle cx="19" cy="3" r="2"/>',
  game:'<path d="M7 7h10c3 0 4 3 5 9s-3 6-6 1H8c-3 5-7 5-6-1S4 7 7 7Z"/><path d="M7 10v6m-3-3h6m6-1h.01m3 2h.01M10 7l1-4h3"/>',
  coffee:'<path d="M3 8h13v7a6.5 6.5 0 0 1-13 0V8Zm13 1h3a3 3 0 0 1 0 6h-3M2 22h17M6 4V1m5 3V1"/>',
};
export const icon = (name, extra='') => `<svg class="icon ${extra}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${shapes[name] || shapes.spark}</svg>`;
const categoryIcons = {'運動健身':'sport','學習共創':'learn','戶外探索':'hike','遊戲娛樂':'game','生活休閒':'coffee','其他':'spark'};
const urgencyLabels = {urgent:'即時揪團',soon:'近期活動',long:'長期夥伴'};

export function createDiscovery(ctx) {
  const {state,api,esc,date,modal,toast,empty,bindDetails,activityForm,auth,profile} = ctx;
  let loaded=[],nextPage=null,total=0,moreBusy=false,highlights=[];
  const searchKeys=['q','category','urgency','location','format','date','from','to','min_remaining','open','include_online','sort','searchAdvanced'];
  const remember=()=>{
    try{sessionStorage.setItem('joinnow-explore',JSON.stringify(Object.fromEntries(searchKeys.map(key=>[key,state[key]]))));}catch{}
  };
  try{
    const restored=JSON.parse(sessionStorage.getItem('joinnow-explore')||'{}');
    for(const key of searchKeys)if(typeof restored[key]===typeof state[key])state[key]=restored[key];
    if(state.sort==='distance')state.sort='time';
  }catch{}
  let version=0, places=[], pendingLocation=false, locationVersion=0;
  const originQuery=()=>state.origin?`?latitude=${state.origin.latitude}&longitude=${state.origin.longitude}`:'';
  const distanceLabel=a=>a.is_online?'線上參與':a.distance_km!==null&&a.distance_km!==undefined?(a.distance_km<.01?'同一參考位置':`${a.distance_km<1?Math.round(a.distance_km*1000)+' m':a.distance_km.toFixed(1)+' km'} 直線距離`):a.latitude===null?'尚未提供座標':'設定起點看距離';

  function card(a, index=0, recommended=false) {
    const action=a.joinable?'尚有 '+a.remaining+' 個名額':a.waitlist_available?'查看候補':'查看活動';
    const kind=categoryIcons[a.category]||'spark';
    return `<article class="card category-${kind} ${recommended?'recommended-card':''}">
      <div class="card-art"><button type="button" class="card-bookmark" data-favorite="${a.id}" data-saved="${!!a.saved}" aria-pressed="${!!a.saved}" aria-label="${a.saved?'取消收藏':'收藏活動'}：${esc(a.title)}">${icon('bookmark')}<span class="sr-only">${a.saved?'已收藏':'收藏活動'}</span></button><span class="badge ${a.joinable?a.urgency:'neutral'}">${a.joinable?urgencyLabels[a.urgency]:a.status==='CANCELLED'?'活動已取消':a.status==='COMPLETED'?'活動完成':a.waitlist_available?'開放候補':a.remaining===0?'已額滿':'已停止招募'}</span>
      ${icon(kind,'category-art')}</div>
      <div class="card-body"><div class="card-top"><span class="category-label">${esc(a.category)}</span><span class="distance-pill">${icon(a.is_online?'globe':'pin')}${esc(distanceLabel(a))}</span></div>
      <h3><button class="title-link" data-detail="${a.id}">${esc(a.title)}</button></h3>
      <div class="card-meta"><span>${icon('clock')}${esc(date(a.start))}</span><span>${icon(a.is_online?'globe':'pin')}${esc(a.location)}</span><span class="card-host">${esc(a.host_name)} 發起</span></div>
      ${a.recommendation_reasons?.length?`<div class="match-reasons"><span class="match-score">${icon('spark')}推薦理由</span><ul>${(a.recommendation_reasons||[]).map(r=>`<li>${esc(r)}</li>`).join('')}</ul></div>`:''}
      <div class="card-bottom"><div class="capacity"><span class="member-marks" aria-hidden="true"><i></i><i></i><i class="unfilled"></i></span><span><strong>${a.confirmed}</strong><span class="muted"> / ${a.capacity}</span> 人</span></div><button class="card-link" data-detail="${a.id}" aria-label="${action}，${esc(a.title)}">${action} ${icon('arrow')}</button></div></div></article>`;
  }

  function mapArt() {
    return `<div class="connection-art" aria-label="交集探索示意圖，非實際地圖"><span class="map-cross cross-one">＋</span><span class="map-cross cross-two">＋</span><span class="map-label">FIND YOUR COMMON GROUND</span>
      <svg class="connection-lines" viewBox="0 0 500 350" fill="none" aria-hidden="true"><path class="contour" d="M-60 180C-20 10 150-50 262 52S530 210 560 65M-60 210C0 50 145-10 250 85S480 245 565 110M-50 240C10 95 140 20 242 118S460 285 570 155M-30 285C35 145 150 60 242 154S430 330 575 205"/><circle class="orbit" cx="250" cy="175" r="113"/><path class="route" d="m112 225 135-48 142-76"/><path class="route route-secondary" d="m247 177 105 112"/></svg>
      <div class="map-node node-sport">${icon('sport')}</div><div class="map-node node-hike">${icon('hike')}</div><div class="map-node node-coffee">${icon('coffee')}</div><div class="origin-dot">${icon('target')}</div>
      <div class="map-coordinate"><span class="live-dot"></span><span id="map-origin">${esc(state.origin?.name||'從你的位置，開始連結')}</span></div>
      <div class="map-result"><span class="mini-label">THE NEXT GOOD THING</span><b id="map-count">好計畫，就在附近。</b><span>不只找到人，找到剛好的交集。${icon('arrow')}</span></div><span class="map-footnote">CONNECTION STUDY — 01 / 示意圖</span></div>`;
  }

  async function explore() {
    if(!places.length)places=(await api('/places')).places;
    if(state.view!=='explore')return; // A later navigation owns the page after the awaited lookup.
    document.querySelector('#main').innerHTML=`<section class="hero wrap"><div class="hero-copy"><div class="eyebrow"><span class="live-dot"></span> LESS SCROLLING. MORE DOING.</div><h1>離你更近，<br>也更<span class="hero-accent">對頻。${icon('spark')}</span></h1><p class="subtitle">一場球、一段山路，或一個還沒成形的點子。<br>找到時間、距離與興趣都剛好的夥伴。</p><div class="hero-actions"><button class="btn primary" id="hero-explore">找到我的交集 ${icon('arrow')}</button><button class="btn outline" type="button" id="hero-create">快速揪團 ${icon('arrow')}</button><button class="hero-location" id="hero-location">${icon('pin')}<span>${esc(state.origin?.name||'設定探索起點')}</span></button></div></div>${mapArt()}</section>
      <section class="wrap discovery" id="discovery"><form class="search-panel" id="search-form" aria-label="搜尋與篩選活動"><div class="search-row"><label class="search-input"><span class="sr-only">搜尋活動或地點</span>${icon('search')}<input id="search-q" name="q" maxlength="200" placeholder="想找什麼活動？" value="${esc(state.q)}"></label><button class="btn primary" type="submit">搜尋活動 ${icon('arrow')}</button></div>
      <div class="filter-row discovery-primary-filters">
      <label>分類<select name="category"><option value="">全部分類</option>${state.categories.map(value=>`<option value="${esc(value)}" ${state.category===value?'selected':''}>${esc(value)}</option>`).join('')}</select></label>
      <label>活動日期<input type="date" name="date" value="${esc(state.date)}"></label>
      <label>地點<input type="search" name="location" maxlength="200" value="${esc(state.location)}" placeholder="例如：逢甲"></label></div>
      <div class="discovery-filter-summary"><p id="filter-summary" role="status"></p><button class="filter-reset" type="button" id="reset">清除條件</button></div>
      <details id="advanced-filters" class="advanced-filters" ${state.searchAdvanced?'open':''}><summary>更多篩選</summary>
      <div class="filter-row"><label>活動形式<select name="format">${[['','全部形式'],['venue','實體活動'],['online','線上活動']].map(([key,label])=>`<option value="${key}" ${state.format===key?'selected':''}>${label}</option>`).join('')}</select></label><label>需求時程<select name="urgency"><option value="">所有時程</option>${Object.entries(urgencyLabels).map(([k,v])=>`<option value="${k}" ${state.urgency===k?'selected':''}>${v}</option>`).join('')}</select></label><label>剩餘名額<select name="min_remaining">${['','1','2','3','5'].map(n=>`<option value="${n}" ${state.min_remaining===n?'selected':''}>${n?'至少 '+n+' 人':'不限人數'}</option>`).join('')}</select></label><label class="check"><input type="checkbox" name="open" ${state.open?'checked':''}>只看招募中</label></div>
      ${timeFilterFields(state,esc,icon)}<div class="distance-row"><button class="origin-control" type="button" id="origin-button">${icon('target')}<span id="origin-name">${esc(state.origin?.name||'設定距離起點')}</span><span class="origin-edit">變更 ↗</span></button><label class="radius-control">距離範圍<select name="radius_km" id="radius" ${state.origin?'':'disabled'}><option value="">不限距離</option>${[1,3,5,10,25,50,100,500].map(n=>`<option value="${n}" ${String(state.radius)===String(n)?'selected':''}>${n} 公里內</option>`).join('')}</select></label><label class="check"><input type="checkbox" name="include_online" ${state.include_online?'checked':''}>包含線上活動</label><span class="distance-note">${state.origin?'直線距離估算':'先設定起點，即可篩選距離。'}</span></div></details></form>
      <div id="time-feedback" class="applied-time-filter" role="status"></div><section class="recommendations" aria-labelledby="recommendations-title"><div class="recommendation-heading"><div><h2 id="recommendations-title">${state.user?'為你，找到交集。':'從這幾個好計畫開始。'} ${icon('spark')}</h2><p id="recommendation-context">依興趣、空閒時間與距離，找到值得一起做的事。</p></div><button id="tune-preferences" class="btn outline">${icon('compass')}${state.user?'調整我的偏好':'登入取得個人推薦'}</button></div><div id="recommendation-cards" class="recommendation-grid" aria-live="polite"><div class="loading wide">正在尋找你的交集…</div></div><div class="recommendation-foot"><span>每一個推薦，都有理由。</span><button class="text-link" id="explain-rules">了解推薦方式 ${icon('arrow')}</button></div></section>
      <section class="all-activities" aria-labelledby="activities-title"><div class="section-heading"><div><h2 id="activities-title">探索活動</h2><p id="result-count" role="status">正在載入活動…</p></div><label class="sort-control"><span class="sr-only">排序</span><select id="sort" aria-label="排序"><option value="time">活動時間優先</option><option value="recommended">智慧推薦優先</option><option value="distance" ${state.origin?'':'disabled'}>距離由近到遠</option><option value="remaining">剩餘名額優先</option></select></label></div><div class="tabs" role="group" aria-label="活動類型">${['',...state.categories].map(c=>`<button type="button" class="tab ${state.category===c?'active':''}" aria-pressed="${state.category===c}" data-category="${esc(c)}">${icon(categoryIcons[c]||'spark')}${c?esc(c):'全部探索'}</button>`).join('')}</div><p id="distance-feedback" class="search-feedback" role="status"></p><div class="cards" id="cards" aria-live="polite"><div class="loading wide">載入活動中…</div></div><div class="explore-more"><button type="button" class="btn outline" id="activities-more" hidden>載入更多活動 ↗</button></div></section>
      <section class="create-banner"><div><span class="eyebrow">IT STARTS WITH YOU</span><h2>有個想法，<span>就差你開口。</span></h2><p>把需求說出來，讓剛好有空的人找到你。</p></div><button class="btn primary" id="create">快速揪團 ${icon('arrow')}</button><span class="banner-art" aria-hidden="true">${icon('people')}</span></section></section>`;
    document.querySelector('#sort').value=state.sort;
    document.querySelector('#activities-more').onclick=loadMore;
    const form=document.querySelector('#search-form');
    const filters=document.querySelector('#advanced-filters');
    filters.ontoggle=()=>{state.searchAdvanced=filters.open;remember();};
    const search=(focus=false)=>{if(!timeFilter.read(focus))return;const f=new FormData(form);Object.assign(state,{q:f.get('q').trim(),date:f.get('date'),category:f.get('category'),location:f.get('location').trim(),format:f.get('format'),urgency:f.get('urgency'),min_remaining:f.get('min_remaining'),open:f.has('open'),radius:f.get('radius_km')||'',include_online:f.has('include_online')});remember();
      document.querySelectorAll('[data-category]').forEach(button=>{const active=button.dataset.category===state.category;button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active));});
      loadCards().then(()=>{if(focus&&state.view==='explore')showResults();}).catch(e=>toast(e.message));};
    const timeFilter=bindSearchTime({form,state,esc,icon,apply:()=>search()});
    form.onsubmit=e=>{e.preventDefault();ctx.metric?.('search');search(true);}; form.onchange=()=>search();
    document.querySelector('#reset').onclick=()=>{Object.assign(state,{q:'',location:'',format:'',date:'',from:'',to:'',urgency:'',min_remaining:'',category:'',open:true,radius:'',include_online:true,sort:'time',searchAdvanced:false});remember();explore().then(()=>document.querySelector('#search-q')?.focus({preventScroll:true})).catch(e=>toast(e.message));};
    document.querySelectorAll('[data-category]').forEach(b=>b.onclick=()=>{state.category=form.elements.category.value=b.dataset.category;document.querySelectorAll('[data-category]').forEach(t=>{t.classList.toggle('active',t===b);t.setAttribute('aria-pressed',String(t===b));});search();});
    document.querySelector('#sort').onchange=e=>{state.sort=e.target.value;search();};
    document.querySelector('#hero-create').onclick=()=>activityForm();
    document.querySelector('#create').onclick=()=>activityForm();
    document.querySelector('#tune-preferences').onclick=()=>state.user?profile():auth();
    document.querySelector('#explain-rules').onclick=explain;
    document.querySelector('#origin-button').onclick=locationDialog;
    document.querySelector('#hero-location').onclick=locationDialog;
    const showResults=()=>{const heading=document.querySelector('#activities-title');if(!heading)return;heading.tabIndex=-1;heading.focus({preventScroll:true});document.querySelector('.all-activities').scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth',block:'start'});};
    document.querySelector('#hero-explore').onclick=showResults;
    await loadCards();
  }

  function query() {
    const q=new URLSearchParams();
    for(const k of ['q','category','urgency','date','min_remaining','location','format'])if(state[k])q.set(k,state[k]);
    for(const key of ['from','to'])if(state[key])q.set(key,taipeiBound(state[key]));
    q.set('open',state.open?'1':'0');q.set('include_online',state.include_online?'1':'0');
    if(state.origin){q.set('latitude',state.origin.latitude);q.set('longitude',state.origin.longitude);if(state.radius)q.set('radius_km',state.radius);}
    return q;
  }

  async function loadCards() {
    const current=++version, q=query();q.set('sort',state.sort);
    loaded=[];nextPage=null;moreBusy=false;const more=document.querySelector('#activities-more');more.hidden=true;more.disabled=false;more.textContent='載入更多活動 ↗';
    const cards=document.querySelector('#cards'), reco=document.querySelector('#recommendation-cards');
    cards?.setAttribute('aria-busy','true');reco?.setAttribute('aria-busy','true');
    const resultCount=document.querySelector('#result-count');if(resultCount)resultCount.textContent='正在依條件搜尋活動…';
    const filterLabels=[state.q&&`「${state.q}」`,state.category,state.date,state.location,state.format==='online'?'線上活動':state.format==='venue'?'實體活動':'',
      state.urgency&&urgencyLabels[state.urgency],state.radius&&`${state.radius} 公里內`,state.min_remaining&&`尚有至少 ${state.min_remaining} 個名額`,
      (state.from||state.to)&&'指定時段',!state.include_online&&'排除線上活動',!state.open&&'包含停止招募'];
    const activeFilters=filterLabels.filter(Boolean);
    document.querySelector('#filter-summary').textContent=activeFilters.length?activeFilters.join(' · '):'顯示開放招募的活動';
    const showHighlights=!activeFilters.length && state.sort==='time';
    const recommendationSection=reco.closest('.recommendations');
    recommendationSection.hidden=!showHighlights;
    if(showHighlights)q.set('home','1');
    const [result]=await Promise.allSettled([api('/activities?'+q)]);
    if(current!==version||state.view!=='explore'||!document.querySelector('#cards'))return;
    cards.removeAttribute('aria-busy');reco.removeAttribute('aria-busy');
    highlights=result.status==='fulfilled'?(result.value.recommendations||[]).map(a=>a.id):[];
    if(result.status==='fulfilled'){
      const {activities,meta,pagination:paging}=result.value;loaded=activities;total=paging.total;nextPage=paging.next_page;document.querySelector('#activities-more').hidden=!nextPage;
      document.querySelector('#result-count').textContent=`${highlights.length?'另有 ':''}${total} 個活動${loaded.length<total?' · 已顯示 '+loaded.length+' 筆':''}${state.from||state.to?' · 符合搜尋時段':''}${state.origin?' · 從 '+state.origin.name+' 出發':''}`;
      cards.innerHTML=activities.length?activities.map((a,i)=>card(a,i)).join(''):empty('還差一點，就找到交集。','試著放寬時段或距離、變更日期或清除篩選，也可以發布自己的需求。');
      if(!activities.length){
        cards.insertAdjacentHTML('beforeend','<div class="state-inline-action empty-next-actions"><button type="button" class="btn outline" id="empty-reset">清除篩選，重新探索</button><button type="button" class="btn primary" id="empty-create">發布自己的需求 ↗</button></div>');
        document.querySelector('#empty-reset').onclick=()=>document.querySelector('#reset').click();document.querySelector('#empty-create').onclick=()=>activityForm();
      }
      document.querySelector('#distance-feedback').textContent=meta.unknown_coordinates_excluded?`已略過 ${meta.unknown_coordinates_excluded} 個未提供座標的實體活動；清除距離範圍即可查看。`:state.radius?`顯示 ${state.radius} 公里內的實體活動${state.include_online?'與線上活動':''}。距離為直線估算，非導航路程。`:'';
      document.querySelector('#map-count').textContent=state.origin?`${total} 個計畫，與你相遇。`:'好計畫，就在下一步。';
      bindDetails(cards);
    }else{
      cards.innerHTML=empty('暫時無法載入活動',result.reason.message)+'<div class="state-inline-action"><button type="button" class="btn outline" id="activities-retry">重新搜尋 ↗</button></div>';document.querySelector('#activities-retry').onclick=event=>{event.currentTarget.disabled=true;loadCards();};document.querySelector('#result-count').textContent='搜尋未完成，請重試';
    }
    if(!showHighlights)return;
    if(result.status==='fulfilled'){
      const {recommendations,meta}=result.value;
      reco.innerHTML=recommendations.length?recommendations.map((a,i)=>card(a,i,true)).join(''):empty('先留點空間給下一次相遇。','目前沒有符合條件的新推薦；已加入、待審與時間衝突的活動不會重複推薦。');
      document.querySelector('#recommendation-context').textContent=state.user?(meta.personalized?'依你的偏好挑選，並避開已加入、待審與時間衝突的活動。':'先探索開放中的活動，設定興趣與空閒時段後，推薦會更貼近你。'):'先依距離、時程探索；登入並設定偏好，找到更適合你的活動。';
      bindDetails(reco);
    }else{reco.innerHTML=empty('推薦暫時無法載入',result.reason.message)+'<div class="state-inline-action"><button type="button" class="btn outline" id="recommendations-retry">重新尋找推薦 ↗</button></div>';document.querySelector('#recommendations-retry').onclick=event=>{event.currentTarget.disabled=true;loadCards();};}
  }

  async function loadMore(){
    if(!nextPage||moreBusy)return;
    const current=version,q=query();q.set('sort',state.sort);q.set('page',nextPage);if(highlights.length)q.set('exclude_ids',highlights.join(','));
    const button=document.querySelector('#activities-more');moreBusy=true;button.disabled=true;button.textContent='正在載入…';
    try{const response=await api('/activities?'+q);if(current!==version||state.view!=='explore')return;
      const known=new Set(loaded.map(a=>a.id));const additions=response.activities.filter(a=>!known.has(a.id));loaded.push(...additions);nextPage=response.pagination.next_page;total=response.pagination.total;
      const cards=document.querySelector('#cards');cards.insertAdjacentHTML('beforeend',additions.map((a,i)=>card(a,loaded.length-additions.length+i)).join(''));bindDetails(cards);
      document.querySelector('#result-count').textContent=`${highlights.length?'另有 ':''}${total} 個活動 · 已顯示 ${loaded.length} 筆${state.from||state.to?' · 符合搜尋時段':''}`;button.hidden=!nextPage;
    }catch(e){if(current===version)toast(e.message);}
    finally{if(current===version&&button.isConnected){moreBusy=false;button.disabled=false;button.textContent='載入更多活動 ↗';}}
  }

  function explain() {
    modal('活動怎麼推薦？',`<ul class="discovery-rules">
      <li>優先顯示符合興趣、空閒時段或常參與類型的活動。</li>
      <li>設定探索起點後，也會考量距離。線上活動可跨地區參與。</li>
      <li>已加入、等待審核、停止招募或和已加入活動撞期的場次會略過。</li>
      </ul><p class="help">推薦卡片會說明推薦原因。你可以在個人設定調整偏好。</p>`);

  }

  function locationDialog() {
    const requestVersion=++locationVersion;
    pendingLocation=false;
    modal('從哪裡，開始你的下一次？',`<p class="dialog-lead">設定探索起點，找到剛好在附近的好計畫。</p><form id="origin-form"><label class="field">選擇區域參考點<select id="place-choice"><option value="">手動輸入座標</option>${places.map(p=>`<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></label><p class="help">參考點為概略區域中心，並非場館入口；也可以輸入你想探索的座標。</p><div class="form-grid"><label class="field">緯度<input name="latitude" type="number" step="any" min="-90" max="90" required value="${esc(state.origin?.latitude??'')}" placeholder="例如 24.1795"></label><label class="field">經度<input name="longitude" type="number" step="any" min="-180" max="180" required value="${esc(state.origin?.longitude??'')}" placeholder="例如 120.6497"></label></div><button class="btn location-geolocate" type="button" id="geolocate">${icon('target')}使用我的目前位置</button><p class="help privacy-note">${icon('pin')}起點僅保留在此頁記憶中，重新整理後清除。只有主動按下定位，才會向瀏覽器要求位置權限。</p><p class="form-error" role="alert"></p><div class="form-actions"><button type="button" class="btn text" id="clear-origin">清除起點</button><button class="btn primary" type="submit">以這裡為起點 ${icon('arrow')}</button></div></form>`);
    let selectedName=state.origin?.name||'自訂探索起點';
    const form=document.querySelector('#origin-form'),select=document.querySelector('#place-choice');
    select.onchange=()=>{const p=places.find(p=>p.id===select.value);if(p){form.elements.latitude.value=p.latitude;form.elements.longitude.value=p.longitude;selectedName=p.name;}};
    for(const key of ['latitude','longitude'])form.elements[key].oninput=()=>{select.value='';selectedName='自訂探索起點';};
    const commit=async origin=>{state.origin=origin;if(!origin){state.radius='';if(state.sort==='distance')state.sort='time';}document.querySelector('#dialog').close();await explore();toast(origin?'探索起點已更新':'已清除探索起點');};
    form.onsubmit=e=>{e.preventDefault();commit({latitude:Number(form.elements.latitude.value),longitude:Number(form.elements.longitude.value),name:selectedName}).catch(e=>toast(e.message));};
    document.querySelector('#clear-origin').onclick=()=>commit(null).catch(e=>toast(e.message));
    document.querySelector('#geolocate').onclick=()=>{
      if(pendingLocation)return;
      const error=document.querySelector('.form-error',form),button=document.querySelector('#geolocate');
      if(!navigator.geolocation){error.textContent='此瀏覽器不支援定位，請選擇參考點或輸入座標。';return;}
      pendingLocation=true;button.disabled=true;button.textContent='正在取得位置…';
      navigator.geolocation.getCurrentPosition(position=>{
        if(requestVersion!==locationVersion||!form.isConnected||!document.querySelector('#dialog').open)return;
        pendingLocation=false;
        button.disabled=false;button.innerHTML=icon('target')+'重新取得位置';
        form.elements.latitude.value=position.coords.latitude;form.elements.longitude.value=position.coords.longitude;select.value='';selectedName='我的目前位置';error.textContent='';
      },reason=>{if(requestVersion!==locationVersion||!form.isConnected||!document.querySelector('#dialog').open)return;pendingLocation=false;button.disabled=false;button.innerHTML=icon('target')+'重試定位';error.textContent=reason.code===1?'定位權限未開啟。你仍可選擇區域參考點或手動輸入座標。':'暫時無法取得位置，請選擇參考點或稍後重試。';},{enableHighAccuracy:false,timeout:10000,maximumAge:60000});
    };
  }
  return {explore,loadCards,card,originQuery,distanceLabel,places:()=>places};
}

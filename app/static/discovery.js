import {openPlacePicker,rememberRecentOrigin} from './place_picker.js';
// Discovery UI: location stays in memory; recommendation reasons come from the API.
import {timeFilterFields,bindSearchTime,taipeiBound} from './search_time.js';
import {bindFilterSheet} from './filter_sheet.js';
import {bindSavedSearches} from './saved_searches.js';
import {motionReduced,scrollBehavior} from './motion_preferences.js';
const shapes = {
  pin:'<path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2.5"/>',
  arrow:'<path d="M5 19 19 5M5 5h14v14"/>',
  search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
  filter:'<path d="M4 6h16M4 12h16M4 18h16M8 4v4m8 2v4m-6 2v4"/>',
  chat:'<path d="M20 11a7 7 0 0 1-7 7H8l-4 3V8a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5Z"/><path d="M8 9h8m-8 4h5"/>',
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
const feeNumber=new Intl.NumberFormat('zh-TW');
const cardDate=new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',month:'numeric',day:'numeric'});
export const activityFee=value=>value===0?'免費':Number.isInteger(value)&&value>0?`每人 NT$ ${feeNumber.format(value)}`:'';
const categoryIcons = {'運動健身':'sport','學習共創':'learn','戶外探索':'hike','遊戲娛樂':'game','生活休閒':'coffee','其他':'spark'};
export const urgencyLabels = {urgent:'即時揪團',soon:'近期活動',long:'長期夥伴'};
const urgencyIcons = {urgent:'clock',soon:'calendar',long:'people'};
export function activityCategoryLabel(category,esc){
  const kind=categoryIcons[category]||'spark';
  return `<span class="activity-category category-${kind}">${icon(kind)}${esc(category)}</span>`;
}
export function activityKindLabel(urgency){
  return `<span class="badge activity-kind ${urgency}">${icon(urgencyIcons[urgency])}${urgencyLabels[urgency]}</span>`;
}
const filterDefaults={q:'',location:'',format:'',date:'',from:'',to:'',urgency:'',min_remaining:'',category:'',open:true,radius:'',include_online:true,weekly_available:false};
const relaxLabels={radius:'清除距離範圍',date:'取消日期限制',time:'清除搜尋時段',location:'移除地點條件'};

export function createDiscovery(ctx) {
  const {state,api,esc,date,modal,toast,empty,bindDetails,activityForm,auth,profile,showFavorites} = ctx;
  let loaded=[],nextPage=null,total=0,moreBusy=false;
  let introShown=false,observer,filterSheet;
  function leave(){observer?.disconnect();observer=null;filterSheet?.destroy();}
  const searchKeys=['q','category','urgency','location','format','date','from','to','min_remaining','open','include_online','weekly_available','sort','searchAdvanced'];
  const hasWeekly=()=>Boolean(state.user?.preferences?.weekly_availability?.length);
  const remember=()=>{
    try{sessionStorage.setItem('joinnow-explore',JSON.stringify(Object.fromEntries(searchKeys.map(key=>[key,state[key]]))));}catch{}
  };
  try{
    const restored=JSON.parse(sessionStorage.getItem('joinnow-explore')||'{}');
    for(const key of searchKeys)if(typeof restored[key]===typeof state[key])state[key]=restored[key];
    if(state.sort==='distance')state.sort='time';
  }catch{}
  let version=0, places=[], districts=[];
  const originQuery=()=>state.origin?`?latitude=${state.origin.latitude}&longitude=${state.origin.longitude}`:'';
  const distanceLabel=a=>a.is_online?'線上參與':a.distance_km!==null&&a.distance_km!==undefined?(a.distance_km<.01?'同一參考位置':`${a.distance_km<1?Math.round(a.distance_km*1000)+' m':a.distance_km.toFixed(1)+' km'} 直線距離`):a.latitude===null?'尚未提供座標':'設定起點看距離';

  function card(a, index=0, recommended=false) {
    const action=a.joinable?'尚有 '+a.remaining+' 個名額':a.waitlist_available?'查看候補':'查看活動';
    const kind=categoryIcons[a.category]||'spark';
    const fee=activityFee(a.fee_per_person);
    const status=a.joinable?'':a.status==='CANCELLED'?'活動已取消':a.status==='COMPLETED'?'活動完成':a.waitlist_available?'開放候補':a.remaining===0?'已額滿':'已停止招募';
    return `<article data-card-detail="${a.id}" class="card board-card category-${kind} ${recommended?'recommended-card':''}">
      <div class="card-art" aria-hidden="true">${icon(kind,'category-art')}<span>${a.start?cardDate.format(new Date(a.start)):'待定'}</span></div>
      <div class="card-body"><div class="card-top"><div class="activity-labels">${activityCategoryLabel(a.category,esc)}${activityKindLabel(a.urgency)}${status?`<span class="badge neutral">${status}</span>`:''}</div><button type="button" class="card-bookmark" data-favorite="${a.id}" data-saved="${!!a.saved}" aria-pressed="${!!a.saved}" aria-label="${a.saved?'取消收藏':'收藏活動'}：${esc(a.title)}">${icon('bookmark')}<span class="sr-only">${a.saved?'已收藏':'收藏活動'}</span></button></div>
      <h3><button class="title-link" data-detail="${a.id}">${esc(a.title)}</button></h3>
      <div class="card-meta"><span>${icon('clock')}${esc(date(a.start))}</span><span>${icon(a.is_online?'globe':'pin')}${esc(a.location)}</span><span class="card-host">${esc(a.host_name)} 發起</span><span class="distance-pill">${esc(distanceLabel(a))}</span></div>
      ${a.beginner_friendly||a.equipment||fee?`<ul class="card-preparation" aria-label="參與資訊">
        ${a.beginner_friendly?'<li>新手友善</li>':''}${a.equipment?`<li>裝備 · ${esc(a.equipment)}</li>`:''}
        ${fee?`<li class="card-fee">${fee}</li>`:''}</ul>`:''}
      ${a.recommendation_reasons?.length?`<div class="match-reasons"><span class="match-score">${icon('spark')}推薦理由</span><ul>${(a.recommendation_reasons||[]).map(r=>`<li>${esc(r)}</li>`).join('')}</ul></div>`:''}
      <div class="card-bottom"><div class="capacity"><span class="member-marks" aria-hidden="true"><i></i><i></i><i class="unfilled"></i></span><span><strong>${a.confirmed}</strong><span class="muted"> / ${a.capacity}</span> 人</span></div><button class="card-link" data-detail="${a.id}" aria-label="${action}，${esc(a.title)}">${action} ${icon('arrow')}</button></div></div></article>`;
  }

  function observeExplore(hero,dock){
    observer?.disconnect();
    if(!window.IntersectionObserver)return;
    observer=new IntersectionObserver((entries,watcher)=>{
      for(const entry of entries){
        if(entry.target===hero){
          dock.classList.toggle('is-docked',entry.boundingClientRect.bottom<=0);
        }else if(entry.isIntersecting){
          if(!motionReduced())entry.target.classList.add('is-revealed');
          watcher.unobserve(entry.target);
        }
      }
    });
    observer.observe(hero);
    observer.observe(document.querySelector('.board-discovery .create-banner'));
  }

  async function loadFeatured(panel,initialPage){
    try{
      const first=await initialPage;
      const open=first??(await api('/activities?open=1&page_size=1')).activities;
      const activity=open[0]??(await api('/activities?page_size=8')).activities.findLast(item=>item.status!=='CANCELLED');
      if(!activity||!panel.isConnected||state.view!=='explore')return;
      const available=activity.joinable||activity.waitlist_available;
      panel.innerHTML=`<button type="button" class="hero-featured-link" data-featured-open="${activity.id}" data-detail="${activity.id}">
        <span class="hero-featured-label">${available?'主打活動':activity.status==='COMPLETED'?'活動回顧':'近期活動'}</span>
        <strong>${esc(activity.title)}</strong><span class="hero-featured-meta">${esc(date(activity.start))} · ${esc(activity.category)}</span>
        <span class="hero-featured-arrow" aria-hidden="true">${icon('arrow')}</span></button>`;
      panel.dataset.cardDetail=activity.id;
      bindDetails(panel);
      panel.hidden=false;
      observer?.observe(panel);
    }catch{/* Search remains available when the spotlight cannot load. */}
  }

  async function explore() {
    if(!places.length){
      try{({places,districts=[]}=await api('/places'));}
      catch{/* Search remains available without the place catalog. */}
    }
    if(state.view!=='explore')return; // A later navigation owns the page after the awaited lookup.
    leave();
    if(!hasWeekly())state.weekly_available=false;
    document.querySelector('#main').innerHTML=`<div class="board-backdrop"><section class="hero board-hero wrap${introShown?'':' hero-intro'}">
      <div class="hero-copy"><p class="eyebrow">校園活動與需求媒合</p><h1>有空、有興趣，<br>就揪一下。</h1><p class="subtitle">讀書缺搭檔、球場差一隊，或想找人一起去參加活動。</p>
      <div class="hero-actions"><button class="btn primary" type="button" id="hero-create">發起揪團 ${icon('arrow')}</button><button class="hero-location" type="button" id="hero-location">${icon('pin')}<span>${esc(state.origin?.name||'設定探索起點')}</span></button><button class="hero-location" type="button" id="explore-favorites">${icon('bookmark')}<span>我的收藏</span></button></div></div>
      <div class="board-choices">
      <button class="board-choice" type="button" id="hero-partners" aria-pressed="${state.urgency==='long'}"><span class="board-choice-icon">${icon('people')}</span><span><strong>找夥伴</strong><small>瀏覽長期夥伴招募</small></span>${icon('arrow','board-choice-arrow')}</button>
      <button class="board-choice" type="button" id="hero-explore"><span class="board-choice-icon">${icon('calendar')}</span><span><strong>參加活動</strong><small>瀏覽活動與即時揪團</small></span>${icon('arrow','board-choice-arrow')}</button>
      <div id="hero-featured" class="board-spotlight" hidden></div></div></section></div>
      <section class="wrap discovery board-discovery" id="discovery"><form class="search-panel" id="search-form" role="search" aria-label="搜尋與篩選活動"><div class="search-dock"><div class="search-row"><label class="search-input"><span class="sr-only">搜尋活動或地點</span>${icon('search')}<input id="search-q" name="q" maxlength="200" placeholder="搜尋活動或地點" value="${esc(state.q)}"></label><button class="btn primary" type="submit" aria-label="搜尋活動">搜尋<span class="search-label-long">活動</span></button><button class="btn outline search-filters-link" type="button" aria-controls="search-options">${icon('filter')}篩選</button></div></div>
      <input type="checkbox" name="weekly_available" hidden ${state.weekly_available?'checked':''}>
      <div id="search-options" class="search-options"><div class="search-fields">
      <div class="filter-row discovery-primary-filters">
      <label>分類<select name="category"><option value="">全部分類</option>${state.categories.map(value=>`<option value="${esc(value)}" ${state.category===value?'selected':''}>${esc(value)}</option>`).join('')}</select></label>
      <label>活動日期<input type="date" name="date" value="${esc(state.date)}"></label>
      <label>地點<input type="search" name="location" maxlength="200" value="${esc(state.location)}" placeholder="例如：逢甲"></label></div>
      <details class="saved-searches"><summary>常用搜尋</summary><ul class="saved-search-list"></ul><div class="saved-search-entry"><label class="field">搜尋名稱<input id="saved-search-name" maxlength="40" placeholder="例如：週末逢甲羽球"></label><button type="button" class="btn outline" data-saved-search-save>儲存這組條件</button></div><p class="help">儲存在目前瀏覽器。</p><p class="help saved-search-status" role="status"></p></details>
      <details id="advanced-filters" class="advanced-filters" ${state.searchAdvanced?'open':''}><summary>更多篩選 <span class="filter-detail-label">時段、距離、名額</span></summary>
      <div class="filter-row"><label>活動形式<select name="format">${[['','全部形式'],['venue','實體活動'],['online','線上活動']].map(([key,label])=>`<option value="${key}" ${state.format===key?'selected':''}>${label}</option>`).join('')}</select></label><label>需求時程<select name="urgency"><option value="">所有時程</option>${Object.entries(urgencyLabels).map(([k,v])=>`<option value="${k}" ${state.urgency===k?'selected':''}>${v}</option>`).join('')}</select></label><label>剩餘名額<select name="min_remaining">${['','1','2','3','5'].map(n=>`<option value="${n}" ${state.min_remaining===n?'selected':''}>${n?'至少 '+n+' 人':'不限人數'}</option>`).join('')}</select></label><label class="check"><input type="checkbox" name="open" ${state.open?'checked':''}>只看招募中</label></div>
      ${timeFilterFields(state,esc,icon)}<div class="distance-row"><button class="origin-control" type="button" id="origin-button">${icon('target')}<span id="origin-name">${esc(state.origin?.name||'設定距離起點')}</span><span class="origin-edit">變更 ↗</span></button><label class="radius-control">距離範圍<select name="radius_km" id="radius" ${state.origin?'':'disabled'}><option value="">不限距離</option>${[1,3,5,10,25,50,100,500].map(n=>`<option value="${n}" ${String(state.radius)===String(n)?'selected':''}>${n} 公里內</option>`).join('')}</select></label><label class="check"><input type="checkbox" name="include_online" ${state.include_online?'checked':''}>包含線上活動</label><span class="distance-note">${state.origin?'直線距離估算':'先設定起點，即可篩選距離。'}</span></div></details></div>
      <div class="discovery-filter-summary"><div id="filter-summary" class="applied-search-filters" role="group" aria-label="已套用的搜尋條件"></div><button class="filter-reset" type="button" id="reset">清除條件</button></div></div>
      <span id="filter-status" class="sr-only" role="status"></span>
      <dialog id="filter-sheet" aria-labelledby="filter-sheet-title"><div class="filter-sheet-head"><h2 id="filter-sheet-title" tabindex="-1" autofocus>篩選活動</h2><button class="btn text" type="button" data-filter-cancel>取消</button></div><div class="filter-sheet-body"></div><div class="filter-sheet-actions"><button class="btn outline" type="button" data-filter-reset>重設篩選</button><button class="btn primary" type="button" data-filter-apply>套用篩選</button></div></dialog></form>
      <div id="time-feedback" class="applied-time-filter" role="status"></div><section class="all-activities" aria-labelledby="activities-title"><div class="section-heading"><div><h2 id="activities-title">活動與揪伴</h2><p id="result-count" role="status">正在載入活動…</p></div><div class="explore-list-controls"><button type="button" id="weekly-filter" class="btn outline" aria-pressed="${state.weekly_available}">${icon('clock')}符合我的空檔</button><label class="sort-control"><span class="sr-only">排序</span><select id="sort" aria-label="排序"><option value="time">活動時間優先</option><option value="recommended">智慧推薦優先</option><option value="distance" ${state.origin?'':'disabled'}>距離由近到遠</option><option value="remaining">剩餘名額優先</option></select></label></div></div><div class="tabs" role="group" aria-label="活動類型">${['',...state.categories].map(c=>`<button type="button" class="tab ${c?'category-'+(categoryIcons[c]||'spark'):''} ${state.category===c?'active':''}" aria-pressed="${state.category===c}" data-category="${esc(c)}">${icon(categoryIcons[c]||'spark')}${c?esc(c):'全部探索'}</button>`).join('')}</div><p id="distance-feedback" class="search-feedback" role="status"></p><div class="cards" id="cards" aria-live="polite"><div class="loading wide">載入活動中…</div></div><div class="explore-more"><button type="button" class="btn outline" id="activities-more" hidden>載入更多活動 ↗</button></div></section>
      <section class="create-banner"><div><span class="eyebrow">IT STARTS WITH YOU</span><h2>有個想法，<span>就差你開口。</span></h2><p>把需求說出來，讓剛好有空的人找到你。</p></div><button class="btn primary" id="create">快速揪團 ${icon('arrow')}</button><span class="banner-art" aria-hidden="true">${icon('people')}</span></section></section>`;
    document.querySelector('#sort').value=state.sort;
    if(state.user){
      const today=document.createElement('div');
      today.id='today-activity';
      today.hidden=true;
      document.querySelector('#discovery').prepend(today);
      ctx.mountToday(today);
    }
    document.querySelector('#activities-more').onclick=loadMore;
    const form=document.querySelector('#search-form');
    const filters=document.querySelector('#advanced-filters');
    introShown=true;
    observeExplore(document.querySelector('.hero'),form.querySelector('.search-dock'));
    const showInline=()=>{
      form.elements.category.focus({preventScroll:true});
      form.querySelector('#search-options').scrollIntoView({behavior:scrollBehavior(),block:'start'});
    };
    let draftOrigin=state.origin, draftOriginSelected=false;
    const fieldFor=key=>form.elements[key==='radius'?'radius_km':key];
    const setField=(key,value)=>{
      const field=fieldFor(key);
      if(typeof value==='boolean')field.checked=value;else field.value=value;
    };
    const showOrigin=origin=>{
      form.querySelector('#origin-name').textContent=origin?.name||'設定距離起點';
      form.elements.radius_km.disabled=!origin;
      if(!origin)form.elements.radius_km.value='';
      form.querySelector('.distance-note').textContent=origin?'直線距離估算':'先設定起點，即可篩選距離。';
    };
    const resetFields=values=>{
      for(const key of Object.keys(filterDefaults))if(key!=='q')setField(key,values[key]);
      timeFilter.validate();
    };
    const restoreDraft=()=>{
      draftOrigin=state.origin;
      draftOriginSelected=false;
      resetFields(state);
      showOrigin(draftOrigin);
      filters.open=state.searchAdvanced;
    };
    const sheetUI=bindFilterSheet(form,{prepare:restoreDraft,discard:restoreDraft,
      reset:()=>resetFields(filterDefaults),apply:()=>applySheet(),showInline});
    filterSheet=sheetUI;
    const {sheet}=sheetUI;
    filters.ontoggle=()=>{
      if(sheet.open)return;
      state.searchAdvanced=filters.open;remember();
    };
    const updateCategories=()=>document.querySelectorAll('[data-category]').forEach(button=>{const active=button.dataset.category===state.category;button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active));});
    const weeklyFilter=document.querySelector('#weekly-filter');
    const partners=document.querySelector('#hero-partners');
    const refreshResults=keepScroll=>{
      remember();updateCategories();weeklyFilter.setAttribute('aria-pressed',String(state.weekly_available));
      partners.setAttribute('aria-pressed',String(state.urgency==='long'));
      return loadCards({keepScroll});
    };
    const readFields=()=>{
      const fields=new FormData(form);
      return Object.fromEntries(Object.entries(filterDefaults).map(([key,value])=>{
        const name=key==='radius'?'radius_km':key;
        return [key,typeof value==='boolean'?fields.has(name):(fields.get(name)||'').trim()];
      }));
    };
    const search=({focus=false,keepScroll=!focus}={})=>{
      const top=window.scrollY;
      if(!timeFilter.read(focus))return;
      Object.assign(state,readFields());
      if(!hasWeekly()){state.weekly_available=false;setField('weekly_available',false);}
      if(keepScroll)window.scrollTo({top,behavior:'instant'});
      const pending=refreshResults(keepScroll),searchVersion=version;
      pending.then(()=>{
        if(focus&&!sheet.open&&searchVersion===version&&form.isConnected&&state.view==='explore')showResults();
      }).catch(e=>toast(e.message));
    };
    const timeFilter=bindSearchTime({form,state,esc,icon,apply:()=>{if(!sheet.open)search();}});
    function applyOrigin(origin){
      state.origin=origin;
      if(!state.origin&&state.sort==='distance')state.sort='time';
      const sort=document.querySelector('#sort');
      sort.querySelector('option[value="distance"]').disabled=!state.origin;
      sort.value=state.sort;
      document.querySelector('#hero-location span').textContent=state.origin?.name||'設定探索起點';
    }
    function applyPresetHeader(preset){
      setField('q',preset.values.q);
      state.sort=['time','remaining','recommended','distance'].includes(preset.sort)?preset.sort:'time';
    }
    function validTimes(){
      if(!timeFilter.validate()){
        filters.open=true;timeFilter.validate(true);return;
      }
      return true;
    }
    async function applySheet(preset){
      if(!validTimes())return;
      if(!await sheetUI.close(true)||!form.isConnected)return;
      if(preset)applyPresetHeader(preset);
      if(draftOriginSelected)rememberRecentOrigin(state,draftOrigin,districts,places);
      applyOrigin(draftOrigin);
      state.searchAdvanced=filters.open;
      ctx.metric?.('search');
      search();
    }
    bindSavedSearches(form.querySelector('.saved-searches'),{owner:()=>state.user?.id,esc,
      read:()=>validTimes()?{values:readFields(),origin:sheet.open?draftOrigin:state.origin,sort:state.sort}:null,
      apply:preset=>{
        const values=Object.fromEntries(Object.entries(filterDefaults).map(([key,value])=>[key,typeof preset.values[key]===typeof value?preset.values[key]:value]));
        const origin=preset.origin;
        draftOriginSelected=false;
        draftOrigin=origin&&typeof origin.name==='string'&&Number.isFinite(origin.latitude)&&Number.isFinite(origin.longitude)&&Math.abs(origin.latitude)<=90&&Math.abs(origin.longitude)<=180?origin:null;
        resetFields(values);showOrigin(draftOrigin);
        if(sheet.open){applySheet({...preset,values});return;}
        if(!validTimes())return;
        applyPresetHeader({...preset,values});applyOrigin(draftOrigin);search();
      },
    });
    form.onsubmit=e=>{
      e.preventDefault();
      if(sheet.open){applySheet();return;}
      ctx.metric?.('search');search({focus:true});
    };
    form.onchange=event=>{if(!sheet.open&&!event.target.closest('.saved-searches'))search();};
    const summary=document.querySelector('#filter-summary');
    document.querySelector('#discovery').onclick=event=>{
      const button=event.target.closest('[data-filter-remove]');if(!button)return;
      const key=button.dataset.filterRemove,index=[...summary.children].indexOf(button);
      const top=window.scrollY;
      if(key==='time')timeFilter.clearApplied();
      else{
        const value=filterDefaults[key];
        state[key]=value;
        setField(key,value);
      }
      window.scrollTo({top,behavior:'instant'});
      refreshResults(true).catch(e=>toast(e.message));
      if(index>=0){
        const next=summary.querySelectorAll('[data-filter-remove]');
        (next[Math.min(index,next.length-1)]||form.querySelector('.search-filters-link')).focus({preventScroll:true});
      }else{
        const heading=document.querySelector('#activities-title');
        heading.tabIndex=-1;
        heading.focus({preventScroll:true});
      }
    };
    document.querySelector('#reset').onclick=()=>{
      resetFields(filterDefaults);setField('q','');
      state.sort='time';document.querySelector('#sort').value='time';filters.open=false;
      search();form.querySelector('.search-filters-link').focus({preventScroll:true});
    };
    document.querySelectorAll('[data-category]').forEach(b=>b.onclick=()=>{form.elements.category.value=b.dataset.category;search();});
    weeklyFilter.onclick=async()=>{
      if(!state.user){await auth();return;}
      if(!hasWeekly()){
        await profile();
        const heading=document.querySelector('#profile-weekly-heading');
        heading?.scrollIntoView({behavior:scrollBehavior(),block:'start'});
        heading?.focus({preventScroll:true});
        return;
      }
      setField('weekly_available',!state.weekly_available);search();
    };
    document.querySelector('#sort').onchange=e=>{state.sort=e.target.value;search();};
    document.querySelector('#hero-create').onclick=()=>activityForm();
    document.querySelector('#explore-favorites').onclick=()=>showFavorites().catch(e=>toast(e.message));
    document.querySelector('#create').onclick=()=>activityForm();
    document.querySelector('#origin-button').onclick=()=>{
      if(!sheet.open){locationDialog();return;}
      locationDialog({origin:draftOrigin,onDraft:origin=>{draftOrigin=origin;draftOriginSelected=true;showOrigin(origin);}});
    };
    document.querySelector('#hero-location').onclick=()=>locationDialog();
    const showResults=()=>{const heading=document.querySelector('#activities-title');if(!heading)return;heading.tabIndex=-1;heading.focus({preventScroll:true});document.querySelector('.all-activities').scrollIntoView({behavior:scrollBehavior(),block:'start'});};
    partners.onclick=()=>{
      setField('urgency',state.urgency==='long'?'':'long');
      search({focus:true});
    };
    document.querySelector('#hero-explore').onclick=()=>{
      if(state.urgency!=='long'){showResults();return;}
      setField('urgency','');
      search({focus:true});
    };
    const defaultFilters=!state.origin&&Object.entries(filterDefaults).every(([key,value])=>state[key]===value);
    const firstPage=loadCards();
    loadFeatured(document.querySelector('#hero-featured'),defaultFilters?firstPage:null);
    await firstPage;
  }

  function query() {
    const q=new URLSearchParams();
    for(const k of ['q','category','urgency','date','min_remaining','location','format'])if(state[k])q.set(k,state[k]);
    for(const key of ['from','to'])if(state[key])q.set(key,taipeiBound(state[key]));
    q.set('open',state.open?'1':'0');q.set('include_online',state.include_online?'1':'0');
    if(state.weekly_available)q.set('weekly_available','1');
    if(state.origin){q.set('latitude',state.origin.latitude);q.set('longitude',state.origin.longitude);if(state.radius)q.set('radius_km',state.radius);}
    return q;
  }

  function fadeUpdates(elements){
    if(motionReduced())return;
    for(const element of elements){
      const {top,bottom}=element.getBoundingClientRect();
      if(bottom>0&&top<innerHeight){
        const effect=element.animate([{opacity:.75},{opacity:1}],{duration:160,easing:'ease-out'});
        effect.id='discovery-update';
      }
    }
  }
  window.addEventListener('joinnow:reduce-motion',()=>{
    for(const effect of document.getAnimations())if(effect.id==='discovery-update')effect.cancel();
    document.querySelector('.board-hero')?.classList.remove('hero-intro');
    for(const element of document.querySelectorAll('.board-card.is-revealed,.board-spotlight.is-revealed,.board-discovery .create-banner.is-revealed')){
      element.classList.remove('is-revealed');
    }
  });

  function renderFilters(active){
    const summary=document.querySelector('#filter-summary');
    if(!active.length){
      summary.innerHTML='<p>顯示開放招募的活動</p>';
    }else{
      const keys=new Set(active.map(([key])=>key));
      for(const child of [...summary.children])if(!keys.has(child.dataset.filterRemove))child.remove();
      active.forEach(([key,label],index)=>{
        let button=summary.querySelector(`[data-filter-remove="${key}"]`);
        if(!button){
          button=document.createElement('button');
          button.type='button';
          button.className='search-filter-chip';
          button.dataset.filterRemove=key;
          button.innerHTML='<span></span><span aria-hidden="true">×</span>';
          summary.insertBefore(button,summary.children[index]||null);
        }
        button.firstElementChild.textContent=label;
        button.setAttribute('aria-label',`移除篩選：${label}`);
      });
    }
    document.querySelector('#filter-status').textContent=active.length?`已套用 ${active.length} 項篩選`:'顯示開放招募的活動';
  }

  async function loadCards({keepScroll=false}={}) {
    const current=++version, q=query();q.set('sort',state.sort);
    const top=window.scrollY;
    loaded=[];nextPage=null;moreBusy=false;const more=document.querySelector('#activities-more');more.disabled=true;more.textContent='載入更多活動 ↗';
    const cards=document.querySelector('#cards');
    cards?.setAttribute('aria-busy','true');
    const resultCount=document.querySelector('#result-count');if(resultCount)resultCount.textContent='正在依條件搜尋活動…';
    const filterLabels={q:state.q&&`「${state.q}」`,category:state.category,date:state.date,location:state.location,
      format:state.format==='online'?'線上活動':state.format==='venue'?'實體活動':'',urgency:urgencyLabels[state.urgency],radius:state.radius&&`${state.radius} 公里內`,
      min_remaining:state.min_remaining&&`尚有至少 ${state.min_remaining} 個名額`,time:(state.from||state.to)&&'指定時段',
      include_online:!state.include_online&&'排除線上活動',open:!state.open&&'包含停止招募',
      weekly_available:state.weekly_available&&'符合我的空檔'};
    const activeFilters=Object.entries(filterLabels).filter(([,label])=>label);
    renderFilters(activeFilters);
    if(keepScroll){
      window.scrollTo({top,behavior:'instant'});
      fadeUpdates(document.querySelectorAll('#filter-summary .search-filter-chip'));
    }
    const [result]=await Promise.allSettled([api('/activities?'+q)]);
    if(current!==version||state.view!=='explore'||!cards.isConnected)return;
    const currentTop=window.scrollY;
    const results=cards.closest('.all-activities');
    const dockHeight=document.querySelector('.search-dock').offsetHeight;
    const before=results.getBoundingClientRect();
    const browsing=before.top<=dockHeight&&before.bottom>dockHeight;
    cards.removeAttribute('aria-busy');
    more.hidden=true;more.disabled=false;
    for(const card of cards.children)observer?.unobserve(card);
    if(result.status==='fulfilled'){
      const {activities,meta,pagination:paging}=result.value;loaded=activities;total=paging.total;nextPage=paging.next_page;document.querySelector('#activities-more').hidden=!nextPage;
      document.querySelector('#result-count').textContent=`${total} 個活動${loaded.length<total?' · 已顯示 '+loaded.length+' 筆':''}${state.from||state.to?' · 符合搜尋時段':''}${state.origin?' · 從 '+state.origin.name+' 出發':''}`;
      cards.innerHTML=activities.length?activities.map((a,i)=>card(a,i)).join(''):empty('還差一點，就找到交集。','試著放寬時段或距離、變更日期或清除篩選，也可以發布自己的需求。');
      if(!activities.length){
        const relax=Object.keys(relaxLabels).find(key=>filterLabels[key]);
        cards.insertAdjacentHTML('beforeend',`<div class="state-inline-action empty-next-actions">${relax?`<button type="button" class="btn outline" data-filter-remove="${relax}">${relaxLabels[relax]}</button>`:''}<button type="button" class="btn outline" id="empty-reset">清除篩選，重新探索</button><button type="button" class="btn primary" id="empty-create">發布自己的需求 ↗</button></div>`);
        document.querySelector('#empty-reset').onclick=()=>document.querySelector('#reset').click();document.querySelector('#empty-create').onclick=()=>activityForm();
      }
      document.querySelector('#distance-feedback').textContent=meta.unknown_coordinates_excluded?`已略過 ${meta.unknown_coordinates_excluded} 個未提供座標的實體活動；清除距離範圍即可查看。`:state.radius?`顯示 ${state.radius} 公里內的實體活動${state.include_online?'與線上活動':''}。距離為直線估算，非導航路程。`:'';
      bindDetails(cards);
      for(const card of cards.querySelectorAll('.board-card'))observer?.observe(card);
    }else{
      cards.innerHTML=empty('暫時無法載入活動',result.reason.message)+'<div class="state-inline-action"><button type="button" class="btn outline" id="activities-retry">重新搜尋 ↗</button></div>';document.querySelector('#activities-retry').onclick=event=>{event.currentTarget.disabled=true;loadCards();};document.querySelector('#result-count').textContent='搜尋未完成，請重試';
    }
    if(keepScroll){
      const after=results.getBoundingClientRect();
      const beyondResults=currentTop+dockHeight>=after.bottom+window.scrollY;
      const retained=browsing&&beyondResults?after.top+window.scrollY-dockHeight:currentTop;
      window.scrollTo({top:retained,behavior:'instant'});
      fadeUpdates([resultCount]);
    }
    if(result.status==='fulfilled')return result.value.activities;
  }

  async function loadMore(){
    if(!nextPage||moreBusy)return;
    const current=version,q=query();q.set('sort',state.sort);q.set('page',nextPage);
    const button=document.querySelector('#activities-more');moreBusy=true;button.disabled=true;button.textContent='正在載入…';
    try{const response=await api('/activities?'+q);if(current!==version||state.view!=='explore')return;
      const known=new Set(loaded.map(a=>a.id));const additions=response.activities.filter(a=>!known.has(a.id));loaded.push(...additions);nextPage=response.pagination.next_page;total=response.pagination.total;
      const cards=document.querySelector('#cards');cards.insertAdjacentHTML('beforeend',additions.map((a,i)=>card(a,loaded.length-additions.length+i)).join(''));bindDetails(cards);
      for(let index=loaded.length-additions.length;index<loaded.length;index++)observer?.observe(cards.children[index]);
      document.querySelector('#result-count').textContent=`${total} 個活動 · 已顯示 ${loaded.length} 筆${state.from||state.to?' · 符合搜尋時段':''}`;button.hidden=!nextPage;
    }catch(e){if(current===version)toast(e.message);}
    finally{if(current===version&&button.isConnected){moreBusy=false;button.disabled=false;button.textContent='載入更多活動 ↗';}}
  }

  function locationDialog({origin=state.origin,onDraft=null}={}){
    async function commit(origin){
      document.querySelector('#dialog').close();
      if(onDraft){onDraft(origin);return;}
      rememberRecentOrigin(state,origin,districts,places);
      state.origin=origin;
      if(!origin){state.radius='';if(state.sort==='distance')state.sort='time';}
      await explore();
      toast(origin?'探索起點已更新':'已清除探索起點');
    }
    openPlacePicker({state,origin,places,districts,modal,api,commit:origin=>commit(origin).catch(e=>toast(e.message))});
  }
  return {explore,loadCards,card,originQuery,distanceLabel,places:()=>places,leave};
}

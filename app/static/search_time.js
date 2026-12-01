// Search bounds are page-local wall-clock values; every request explicitly uses Taipei time.
export const taipeiBound=value=>value?(value.length===16?value+':00':value)+'+08:00':'';
const moment=value=>new Date(taipeiBound(value)).getTime();
const display=value=>new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(taipeiBound(value)));

export function timeFilterFields(state,esc,icon){
  return `<fieldset class="search-time-window"><legend>${icon('clock')}搜尋活動時段 <span>臺北時間</span></legend><div class="search-time-fields"><label for="search-from">搜尋起始時間（選填）<input type="datetime-local" id="search-from" name="from" step="60" value="${esc(state.from||'')}" aria-describedby="search-time-help search-time-error"></label><label for="search-to">搜尋結束時間（選填）<input type="datetime-local" id="search-to" name="to" step="60" value="${esc(state.to||'')}" aria-describedby="search-time-help search-time-error"></label><button type="button" class="text-link search-time-clear" id="clear-search-time">清除時段 ${icon('arrow')}</button></div><p id="search-time-help" class="search-time-help">可只填一端；活動只要與時段部分重疊即可，不代表能全程參與。日期與搜尋時段都設定時，活動須同時符合兩項條件。</p><p id="search-time-error" class="form-error search-time-error" role="alert"></p></fieldset>`;
}

export function bindSearchTime({form,state,esc,icon,apply}){
  const start=form.elements.from,end=form.elements.to,error=form.querySelector('#search-time-error'),clear=form.querySelector('#clear-search-time');
  function validate(focus=false){
    let message='',field=null;
    for(const input of [start,end]){
      input.removeAttribute('aria-invalid');
      if(!field&&(!input.validity.valid||input.value&&!Number.isFinite(moment(input.value)))){message='請輸入完整、有效的日期與時間。';field=input;}
    }
    if(!field&&start.value&&end.value&&moment(start.value)>=moment(end.value)){message='結束時間須晚於開始時間。結果仍依上次有效條件顯示。';field=end;}
    error.textContent=message;if(field){field.setAttribute('aria-invalid','true');if(focus)field.focus();}
    clear.disabled=!(start.value||end.value||state.from||state.to);
    return !field;
  }
  function renderApplied(){
    const node=document.querySelector('#time-feedback');if(!node)return;
    const text=state.from&&state.to?`${display(state.from)} → ${display(state.to)}`:state.from?`${display(state.from)} 起` :state.to?`截至 ${display(state.to)}`:'';
    node.innerHTML=text?`<div>${icon('clock')}<p><b>搜尋時段：${esc(text)}</b><span>臺北時間 · 顯示與此時段重疊的活動。</span></p></div><button type="button" class="text-link" id="clear-applied-time" aria-label="清除已套用的搜尋時段">清除時段 ${icon('arrow')}</button>`:'';
    const button=node.querySelector('#clear-applied-time');if(button)button.onclick=reset;
  }
  function read(focus=false){if(!validate(focus))return false;state.from=start.value;state.to=end.value;renderApplied();validate();return true;}
  function clearApplied(){start.value='';end.value='';read();}
  function reset(event){
    start.value='';end.value='';validate();apply();
    const target=event.currentTarget===clear?start:form.querySelector('.search-filters-link');
    target?.focus({preventScroll:true});
  }
  clear.onclick=reset;
  start.addEventListener('input',()=>validate());end.addEventListener('input',()=>validate());
  validate();renderApplied();
  return {read,clearApplied,validate};
}

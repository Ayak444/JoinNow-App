const taipeiTime = value => value ? Date.parse(value+'+08:00') : NaN;

/** Explicit time shortcuts, with conservative continuation of untouched suggestions. */
export function mountPublishingAssist({form,editing,localDate,source=null,quick=false}){
  const start=form.elements.start,end=form.elements.end,deadline=form.elements.deadline;
  const time = taipeiTime;
  const initialStart = source ? Date.parse(source.start) : time(start.value);
  const initialEnd = source ? Date.parse(source.end) : time(end.value);
  const initialDeadline = source ? Date.parse(source.deadline) : time(deadline.value);
  let duration = initialEnd > initialStart ? Math.max(60000, initialEnd-initialStart) : 7200000;
  let lead = initialDeadline <= initialStart ? initialStart-initialDeadline : quick ? 0 : 3600000;
  let writing = false;
  let autoEnd=!editing,autoDeadline=!editing,lastEnd=end.value,lastDeadline=deadline.value;
  const tools=document.createElement('div');tools.className='publish-time-tools wide';
  tools.innerHTML='<div><span>快速設定活動長度</span><button type="button" data-duration="1">1 小時</button><button type="button" data-duration="2">2 小時</button><button type="button" data-duration="3">3 小時</button></div><button type="button" id="publish-deadline">開始前 1 小時截止</button><p id="publish-time-help" role="status">調整開始時間時，會同步尚未手動修改的結束與截止時間；自行填寫的時間會保留。</p>';
  if (source) deadline.closest('.field').after(tools);
  else deadline.closest('.field').before(tools);
  const hint=tools.querySelector('#publish-time-help');
  const originalHint = '選好新的開始時間，就會依原活動的時長與提前截止設定帶入；自行修改的時間會保留。';
  if (source) hint.textContent = originalHint;
  else if (editing) hint.textContent = '修改開始時間時會保留本場的結束與截止時間，請一起確認。';

  function suggestedDeadline(startTime) {
    const desired = startTime-lead;
    // A copied lead time can land in the past when the new event is soon.
    return desired <= Date.now() ? startTime : desired;
  }
  function validate(){
    end.setCustomValidity(end.dataset.clockError||(start.value&&end.value&&time(end.value)<=time(start.value)?'結束時間須晚於開始時間。':''));
    deadline.setCustomValidity(deadline.dataset.clockError||(start.value&&deadline.value&&time(deadline.value)>time(start.value)?'申請截止不能晚於活動開始時間。':''));
  }
  function write(input,value){writing=true;input.value=value;input.dispatchEvent(new Event('input',{bubbles:true}));writing=false;}
  end.addEventListener('input',()=>{if(!writing)autoEnd=false;validate();});
  deadline.addEventListener('input',()=>{if(!writing)autoDeadline=false;validate();});
  start.addEventListener('input',validate);
  start.addEventListener('change',()=>{
    const startTime = time(start.value);
    if (!Number.isFinite(startTime)) return;
    let changed = false;
    let adjustedDeadline = false;
    if (autoEnd && (!end.value || end.value === lastEnd)) {
      write(end, localDate(startTime + duration));
      lastEnd = end.value;
      changed = true;
    }
    if (autoDeadline && (!deadline.value || deadline.value === lastDeadline)) {
      const nextDeadline = source || quick ? suggestedDeadline(startTime) : startTime - lead;
      adjustedDeadline = nextDeadline !== startTime - lead;
      write(deadline, localDate(nextDeadline));
      lastDeadline = deadline.value;
      changed = true;
    }
    validate();
    if (adjustedDeadline) hint.textContent = '原本的提前截止會落在過去，已暫設在活動開始時截止，可再調整。';
    else if (changed) hint.textContent = source ? originalHint : '已依新開始時間更新建議；你手動修改過的時間保持不變。';
    else hint.textContent = '已保留你自行設定的結束與截止時間，請確認順序。';
  });
  tools.querySelectorAll('[data-duration]').forEach(button=>button.onclick=()=>{
    if(!Number.isFinite(time(start.value))){hint.textContent='先填開始時間，再選活動長度。';start.focus();return;}
    duration=Number(button.dataset.duration)*3600000;autoEnd=true;write(end,localDate(time(start.value)+duration));lastEnd=end.value;validate();hint.textContent=`結束時間已設為開始後 ${button.dataset.duration} 小時。`;
  });
  tools.querySelector('#publish-deadline').onclick=()=>{
    if(!Number.isFinite(time(start.value))){hint.textContent='先填開始時間，再設定申請截止。';start.focus();return;}
    lead=3600000;autoDeadline=true;write(deadline,localDate(time(start.value)-lead));lastDeadline=deadline.value;validate();hint.textContent='申請截止已設為開始前 1 小時，請確認仍有足夠招募時間。';
  };
  form.addEventListener('publish:defaults',event=>{
    duration=event.detail.duration*60000;
    lead=event.detail.lead*60000;
    autoEnd=autoDeadline=true;
    lastEnd=end.value;
    lastDeadline=deadline.value;
  });
  form.addEventListener('publish:composed',validate);
  // AI fill/undo is an intentional replacement; subsequent edits must not overwrite it.
  form.addEventListener('publish:replaced',()=>{
    autoEnd=quick&&!end.value;
    autoDeadline=quick&&!deadline.value;
    lastEnd=end.value;
    lastDeadline=deadline.value;
    if(start.value&&(autoEnd||autoDeadline))start.dispatchEvent(new Event('change',{bubbles:true}));
    start.dispatchEvent(new Event('input',{bubbles:true}));
    validate();
    hint.textContent='請確認帶入的開始時間、結束時間與報名截止。';
  });
  validate();
}

/** Preview the same interval and first-occurrence dates that are sent on publish. */
export function mountSeriesPreview({form,date,esc,icon,defaultLabel}) {
  const {publish_mode:mode,series_count:count,series_interval:interval,start,end,deadline} = form.elements;
  const settings = form.querySelector('#series-settings');
  const preview = form.querySelector('#series-preview');
  const submit = form.querySelector('[type=submit]');
  const day = value => new Date(value + 8*3600000).toISOString().slice(0,10);
  const shortTime = new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',hour:'2-digit',minute:'2-digit',hour12:false});
  const dateRange = (from,to) => day(from)===day(to)
    ? `${date(from)} – ${shortTime.format(to)}`
    : `${date(from)} → ${date(to)}`;

  function render() {
    const enabled = mode.value === 'series';
    settings.hidden = !enabled;
    interval.disabled = count.disabled = !enabled;
    count.required = enabled;
    interval.setCustomValidity('');
    if (!enabled) {
      submit.innerHTML = `${defaultLabel} ${icon('arrow')}`;
      return;
    }
    const amount = Number(count.value), step = Number(interval.value)*7*86400000;
    const validCount = Number.isInteger(amount) && amount >= 2 && amount <= 12;
    submit.innerHTML = `${validCount?`發布 ${amount} 場`:'發布系列'} ${icon('arrow')}`;
    const times = [start,end,deadline].map(input=>taipeiTime(input.value));
    const [first,last,close] = times;
    if (!validCount || !times.every(Number.isFinite)) {
      preview.textContent = '填好第一場時間與 2～12 場次數後，即可預覽。';
      return;
    }
    if (last <= first || close > first || close <= Date.now()) {
      preview.textContent = '請確認第一場的開始、結束與申請截止時間。';
      return;
    }
    if (last-first > step) {
      const message = '單場時間超過場次間隔，請縮短活動或增加間隔。';
      interval.setCustomValidity(message);
      preview.textContent = message;
      return;
    }
    const rows = Array.from({length:amount},(_,index)=>{
      const offset = index*step;
      return `<li><b>第 ${index+1} 場</b><div>${esc(dateRange(first+offset,last+offset))}
        <small>申請截止 ${esc(date(close+offset))}</small></div></li>`;
    }).join('');
    preview.innerHTML = `<p class="series-preview-caption">${amount} 場預覽 · 臺北時間</p><ol>${rows}</ol>`;
  }
  for (const input of [mode,count,interval,start,end,deadline]) input.addEventListener('input',render);
  render();
}

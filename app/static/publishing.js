/** Explicit time shortcuts, with conservative continuation of untouched suggestions. */
export function mountPublishingAssist({form,editing,localDate}){
  const start=form.elements.start,end=form.elements.end,deadline=form.elements.deadline;
  const time=value=>value?new Date(value+(value.length===16?':00':'')+'+08:00').getTime():NaN;
  let writing=false,duration=Number.isFinite(time(end.value)-time(start.value))?time(end.value)-time(start.value):7200000;
  let lead=Number.isFinite(time(start.value)-time(deadline.value))?Math.max(0,time(start.value)-time(deadline.value)):3600000;
  let autoEnd=!editing,autoDeadline=!editing,lastEnd=end.value,lastDeadline=deadline.value;
  const tools=document.createElement('div');tools.className='publish-time-tools wide';
  tools.innerHTML='<div><span>快速設定活動長度</span><button type="button" data-duration="1">1 小時</button><button type="button" data-duration="2">2 小時</button><button type="button" data-duration="3">3 小時</button></div><button type="button" id="publish-deadline">開始前 1 小時截止</button><p id="publish-time-help" role="status">調整開始時間時，會同步尚未手動修改的結束與截止時間；自行填寫的時間會保留。</p>';
  deadline.closest('.field').before(tools);
  const hint=tools.querySelector('#publish-time-help');
  function validate(){
    end.setCustomValidity(start.value&&end.value&&time(end.value)<=time(start.value)?'結束時間須晚於開始時間。':'');
    deadline.setCustomValidity(start.value&&deadline.value&&time(deadline.value)>time(start.value)?'申請截止不能晚於活動開始時間。':'');
  }
  function write(input,value){writing=true;input.value=value;input.dispatchEvent(new Event('input',{bubbles:true}));writing=false;}
  end.addEventListener('input',()=>{if(!writing)autoEnd=false;validate();});
  deadline.addEventListener('input',()=>{if(!writing)autoDeadline=false;validate();});
  start.addEventListener('input',validate);
  start.addEventListener('change',()=>{
    if(!Number.isFinite(time(start.value)))return;
    let changed=false;
    if(autoEnd&&(!end.value||end.value===lastEnd)){write(end,localDate(time(start.value)+duration));lastEnd=end.value;changed=true;}
    if(autoDeadline&&(!deadline.value||deadline.value===lastDeadline)){write(deadline,localDate(time(start.value)-lead));lastDeadline=deadline.value;changed=true;}
    validate();hint.textContent=changed?'已依新開始時間更新建議；你手動修改過的時間保持不變。':'已保留你自行設定的結束與截止時間，請確認順序。';
  });
  tools.querySelectorAll('[data-duration]').forEach(button=>button.onclick=()=>{
    if(!Number.isFinite(time(start.value))){hint.textContent='先填開始時間，再選活動長度。';start.focus();return;}
    duration=Number(button.dataset.duration)*3600000;autoEnd=true;write(end,localDate(time(start.value)+duration));lastEnd=end.value;validate();hint.textContent=`結束時間已設為開始後 ${button.dataset.duration} 小時。`;
  });
  tools.querySelector('#publish-deadline').onclick=()=>{
    if(!Number.isFinite(time(start.value))){hint.textContent='先填開始時間，再設定申請截止。';start.focus();return;}
    lead=3600000;autoDeadline=true;write(deadline,localDate(time(start.value)-lead));lastDeadline=deadline.value;validate();hint.textContent='申請截止已設為開始前 1 小時，請確認仍有足夠招募時間。';
  };
  // AI fill/undo is an intentional replacement; subsequent edits must not overwrite it.
  form.addEventListener('publish:replaced',()=>{autoEnd=false;autoDeadline=false;start.dispatchEvent(new Event('input',{bubbles:true}));validate();hint.textContent='已保留帶入的時間；請自行確認，或使用上方快捷設定。';});
  validate();
}

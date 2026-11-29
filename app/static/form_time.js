const fields=['start','end','deadline'];

export function mountFormTime(form){
  const synchronizers=[];
  for(const name of fields){
    const source=form.elements[name];
    if(!source||source.getAttribute('type')!=='datetime-local')continue;
    const original=source.closest('label');
    const caption=original.firstChild.textContent.trim();
    const group=document.createElement('div');
    group.className='field publish-clock';
    group.innerHTML='<span class="publish-clock-caption"></span><div class="publish-clock-inputs"><input type="date"><input type="text" inputmode="numeric" maxlength="5" placeholder="HH:mm" autocomplete="off"></div>';
    group.firstElementChild.textContent=caption;
    const [day,clock]=group.querySelectorAll('input');
    day.setAttribute('aria-label',caption+'日期');
    clock.setAttribute('aria-label',caption+'（24 小時制，例如 19:30 或 1930）');
    day.id='clock-'+name+'-date';
    clock.id='clock-'+name;
    clock.dataset.clockFor=name;
    original.classList.add('clock-original');
    original.after(group);
    let editing=false;
    function sync(){
      if(editing)return;
      group.hidden=original.hidden;
      const [date='',time='']=source.value.split('T');
      day.value=date;
      clock.value=time.slice(0,5);
      if(source.dataset.clockError){
        delete source.dataset.clockError;
        source.setCustomValidity('');
      }
    }
    function apply(){
      const raw=clock.value.trim();
      const value=/^\d{4}$/.test(raw)?raw.slice(0,2)+':'+raw.slice(2):raw;
      const valid=/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
      editing=true;
      source.value=valid&&day.value?day.value+'T'+value:'';
      const message=(day.value||raw)&&!(day.value&&valid)?'請填寫完整日期及 24 小時制時間（例如 19:30）。':'';
      if(message)source.dataset.clockError=message;
      else delete source.dataset.clockError;
      source.setCustomValidity(message);
      source.dispatchEvent(new Event('input',{bubbles:true}));
      editing=false;
    }
    day.addEventListener('input',apply);
    clock.addEventListener('input',apply);
    for(const input of [day,clock])input.addEventListener('change',()=>{
      if(source.value)source.dispatchEvent(new Event('change',{bubbles:true}));
    });
    clock.addEventListener('blur',()=>{
      if(source.value)clock.value=source.value.slice(11,16);
    });
    source.addEventListener('input',sync);
    source.addEventListener('change',sync);
    source.addEventListener('invalid',event=>{
      event.preventDefault();
      const error=form.querySelector('.form-error');
      if(error)error.textContent=source.validationMessage;
      const details=group.closest('details');
      if(details)details.open=true;
      if(group.closest('#quick-custom-time')?.hidden){
        form.querySelector('[data-quick-time="custom"]')?.click();
      }
      (day.value?clock:day).focus();
    });
    const observer=new MutationObserver(()=>{group.hidden=original.hidden;});
    observer.observe(original,{attributes:true,attributeFilter:['hidden']});
    synchronizers.push(sync);
    sync();
  }
  for(const event of ['publish:defaults','publish:replaced','publish:composed','reset']){
    form.addEventListener(event,()=>queueMicrotask(()=>synchronizers.forEach(sync=>sync())));
  }
}

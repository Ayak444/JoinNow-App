import {icon} from './discovery.js';

export function draftPanel(categories,esc){
  return `<section class="draft-assistant" aria-labelledby="draft-heading">
    <div class="draft-heading"><p class="help">先填活動名稱，其他欄位知道多少就填多少。</p><span class="draft-mode" id="draft-mode">準備中</span></div>
    <div class="draft-fields form-grid">
      <label class="field wide">活動名稱<input id="draft-title" data-draft-field="title" type="text" maxlength="100" placeholder="例如：週末一起打羽球"></label>
      <label class="field">活動類型<select data-draft-field="category"><option value="">由輔助解析建議</option>${categories.map(category=>`<option value="${esc(category)}">${esc(category)}</option>`).join('')}</select></label>
      <label class="field">開始日期與時間（臺北）<input data-draft-field="start" type="datetime-local"></label>
      <label class="field">活動形式<select data-draft-field="place_mode"><option value="">尚未決定</option><option value="venue">實體活動</option><option value="online">線上活動</option></select></label>
      <label class="field">總名額（含你自己）<input data-draft-field="capacity" type="text" maxlength="3" inputmode="numeric" placeholder="例如：4"></label>
      <label class="field wide">集合地點或線上平台<input data-draft-field="location" type="text" maxlength="200" placeholder="例如：逢甲運動中心、Discord"></label>
      <label class="field wide">補充說明（選填）<textarea id="draft-input" data-draft-field="text" maxlength="1000" rows="2" placeholder="例如：還缺 2 人、新手也可以、自備球拍"></textarea></label>
    </div>
    <p class="help" id="draft-disclosure">確認解析模式中。</p>
    <div class="draft-actions"><span>帶入後可以修改，確認後再發布。</span><button type="button" class="btn primary" id="draft-parse" disabled>${icon('spark')}解析並帶入</button></div>
    <div id="draft-result" role="status" aria-live="polite"></div></section>`;
}

export function draftAnswers(form){
  const answers={};
  for(const field of form.querySelectorAll('[data-draft-field]')){
    if(field.value)answers[field.dataset.draftField]=field.value;
  }
  return answers;
}

export function restoreDraftAnswers(form,answers){
  for(const field of form.querySelectorAll('[data-draft-field]')){
    field.value=answers?.[field.dataset.draftField]||'';
  }
}

export async function mountDraftAssistant({form,api,esc,localDate,online}) {
  const input=form.querySelector('#draft-input'),button=form.querySelector('#draft-parse'),result=form.querySelector('#draft-result');
  if(!input)return;
  const title=form.querySelector('#draft-title');
  const prompts=[...form.querySelectorAll('[data-draft-field]')];
  for(const field of prompts){
    if(field.type==='text')field.addEventListener('keydown',event=>{
      if(event.key==='Enter'&&!event.isComposing){event.preventDefault();button.click();}
    });
  }
  const names=['title','category','start','end','deadline','location','capacity','description','conditions','is_online','latitude','longitude'];
  const snapshot=()=>Object.fromEntries([...names,'place_mode','time_pending','publish_mode'].map(k=>[k,form.elements[k].type==='checkbox'?form.elements[k].checked:form.elements[k].value]));
  const write=values=>{for(const [key,value] of Object.entries(values)){const el=form.elements[key];if(el.type==='checkbox')el.checked=value;else el.value=value;}online();form.dispatchEvent(new Event('publish:replaced'));};
  form.addEventListener('input',e=>e.target.classList.remove('assisted-field'));
  try {
    const config=await api('/draft/config');
    if(!input.isConnected)return;
    document.querySelector('#draft-mode').textContent=config.label;
    document.querySelector('#draft-disclosure').textContent=config.disclosure;
    button.disabled=false;
  }catch(e){if(input.isConnected){document.querySelector('#draft-mode').textContent='暫時無法連線';document.querySelector('#draft-disclosure').textContent='解析目前無法使用，仍可手動填寫表單。';}return;}
  button.onclick=async()=>{
    const answers=draftAnswers(form);
    if(!title.value.trim()&&input.value.trim().length<3){result.textContent='請填活動名稱，或在補充說明寫下至少 3 個字。';title.focus();return;}
    const invalid=prompts.find(field=>!field.validity.valid);
    if(invalid){invalid.reportValidity();return;}
    const before=snapshot(),submit=form.querySelector('[type=submit]');
    const submitWasDisabled=submit.disabled;
    button.disabled=true;prompts.forEach(field=>{field.disabled=true;});submit.disabled=true;button.innerHTML='<span class="draft-spinner" aria-hidden="true"></span>整理活動資料…';result.textContent='';
    try{
      const response=await api('/draft','POST',{answers});
      if(!form.isConnected)return;
      if(JSON.stringify(before)!==JSON.stringify(snapshot())){result.textContent='解析期間你修改了表單，為保留修改，這次結果未帶入。請重新解析。';return;}
      const values={...before},filled=new Set();
      for(const key of names){
        if(key==='capacity'&&response.confirm_capacity)continue;
        let value=response.draft[key];
        if(value===null||value===undefined||value==='')continue;
        if(['start','end','deadline'].includes(key))value=localDate(value);
        if(key==='is_online'&&!value&&!response.draft.location&&!answers.place_mode)continue;
        values[key]=value;
        filled.add(key);
      }
      if(filled.has('location')||filled.has('is_online')){
        values.place_mode=values.is_online?'online':'venue';
        if(before.place_mode!==values.place_mode&&!filled.has('location'))values.location='';
      }
      const locationChanged=before.location!==values.location||before.place_mode!==values.place_mode;
      const placePicker=form.querySelector('#activity-place');
      const priorPlace=placePicker.value;
      if(locationChanged){values.latitude=values.longitude='';placePicker.value='';}
      if(filled.has('start'))values.time_pending=false;
      write(values);
      for(const key of names)form.elements[key].classList.toggle('assisted-field',filled.has(key)&&key!=='is_online');
      const labels={title:'活動名稱',category:'活動類型',start:'開始時間',location:'集合地點',capacity:'總名額'};
      result.innerHTML=`<div class="draft-success"><span>${icon('spark')}已帶入表單 · ${response.mode==='gemini'?'Gemini 解析':response.mode==='openai'?'AI 解析':'本機規則解析'}</span><button type="button" id="draft-undo">還原上次填寫</button></div>${response.unresolved.length?`<p class="draft-missing">還需要你補充：${response.unresolved.map(k=>esc(labels[k]||k)).join('、')}。</p>`:''}<ul class="draft-notes">${response.notes.map(note=>`<li>${esc(note)}</li>`).join('')}</ul><p class="help">帶入欄位已標示，請確認時間、名額與集合方式後再發布。</p>`;
      if(response.confirm_capacity){
        const possible=(response.capacity_choices?.length?response.capacity_choices:[response.draft.capacity])
          .filter(value=>Number.isInteger(value)&&value>=2&&value<=500);
        if(possible.length){
          const group=document.createElement('div');group.className='quick-chips';
          for(const amount of possible){
            const accept=document.createElement('button');
            accept.type='button';accept.className='btn outline';
            accept.textContent='採用 '+amount+' 人（含我）';
            accept.onclick=()=>{
              form.elements.capacity.value=amount;
              form.elements.capacity.dispatchEvent(new Event('input',{bubbles:true}));
              const status=document.createElement('p');status.textContent='已採用 '+amount+' 人（含你）';
              group.replaceWith(status);
              form.elements.capacity.focus({preventScroll:true});
            };
            group.append(accept);
          }
          result.append(group);
        }
      }
      form.querySelector('#draft-undo').onclick=()=>{write(before);if(locationChanged)placePicker.value=priorPlace;for(const key of names)form.elements[key].classList.remove('assisted-field');result.textContent='已還原，保留你上一次填寫的內容。';};
    }catch(e){if(form.isConnected)result.textContent=e.message;}
    finally{if(form.isConnected){prompts.forEach(field=>{field.disabled=false;});submit.disabled=submitWasDisabled;button.disabled=false;button.innerHTML=icon('spark')+'重新解析並帶入';}}
  };
}

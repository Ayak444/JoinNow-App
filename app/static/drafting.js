import {icon} from './discovery.js';

export function draftPanel(){
  return `<section class="draft-assistant" aria-labelledby="draft-heading"><div class="draft-heading"><span class="draft-symbol">${icon('spark')}</span><div><span class="eyebrow">FROM A THOUGHT TO A PLAN</span><h3 id="draft-heading">一句話，先讓計畫成形。</h3></div><span class="draft-mode" id="draft-mode">準備中</span></div><label class="field">說說你想做的事<textarea id="draft-input" maxlength="1000" placeholder="例如：明天晚上八點在逢甲附近打羽球，缺兩個人，希望有基本程度。"></textarea></label><div class="draft-examples" aria-label="試試這些情境"><button type="button" data-draft-example="明天晚上八點在逢甲附近打羽球，缺兩個人，希望有基本程度。">明晚羽球 ↗</button><button type="button" data-draft-example="下週六下午兩點在草悟道一起喝咖啡，總共四人。">午後咖啡 ↗</button><button type="button" data-draft-example="這學期線上找專題組員，缺三個人，希望每週能討論一次。">專題夥伴 ↗</button></div><p class="help" id="draft-disclosure">確認解析模式中；你也可以直接填寫下方表單。</p><div class="draft-actions"><span>先帶入、再確認，發布由你決定。</span><button type="button" class="btn primary" id="draft-parse" disabled>${icon('spark')}解析並帶入</button></div><div id="draft-result" role="status" aria-live="polite"></div></section><div class="draft-divider"><span>YOUR PLAN, YOUR DETAILS</span><b>把細節，調成剛剛好。</b></div>`;
}

export async function mountDraftAssistant({form,api,esc,localDate,online}) {
  const input=document.querySelector('#draft-input'),button=document.querySelector('#draft-parse'),result=document.querySelector('#draft-result');
  if(!input)return;
  const names=['title','category','start','end','deadline','location','capacity','description','conditions','is_online','latitude','longitude'];
  const snapshot=()=>Object.fromEntries(names.map(k=>[k,form.elements[k].type==='checkbox'?form.elements[k].checked:form.elements[k].value]));
  const write=values=>{for(const [key,value] of Object.entries(values)){const el=form.elements[key];if(el.type==='checkbox')el.checked=value;else el.value=value;}online();form.dispatchEvent(new Event('publish:replaced'));};
  document.querySelectorAll('[data-draft-example]').forEach(b=>b.onclick=()=>{input.value=b.dataset.draftExample;input.focus();});
  form.addEventListener('input',e=>e.target.classList.remove('assisted-field'));
  try {
    const config=await api('/draft/config');
    if(!input.isConnected)return;
    document.querySelector('#draft-mode').textContent=config.label;
    document.querySelector('#draft-disclosure').textContent=config.disclosure;
    button.disabled=false;
  }catch(e){if(input.isConnected){document.querySelector('#draft-mode').textContent='暫時無法連線';document.querySelector('#draft-disclosure').textContent='解析目前無法使用，仍可手動填寫表單。';}return;}
  button.onclick=async()=>{
    const text=input.value.trim();
    if(text.length<3){result.textContent='先寫下 3～1000 字的活動想法，再讓我們整理。';input.focus();return;}
    const before=snapshot(),submit=form.querySelector('[type=submit]');
    button.disabled=true;input.disabled=true;submit.disabled=true;button.innerHTML='<span class="draft-spinner" aria-hidden="true"></span>整理你的想法…';result.textContent='';
    try{
      const response=await api('/draft','POST',{text});
      if(!form.isConnected)return;
      if(JSON.stringify(before)!==JSON.stringify(snapshot())){result.textContent='解析期間你修改了表單，為保留修改，這次結果未帶入。請重新解析。';return;}
      const values={...before},filled=new Set();
      for(const key of names){
        if(key==='capacity'&&response.confirm_capacity)continue;
        let value=response.draft[key];
        if(value===null||value===undefined||value==='')continue;
        if(['start','end','deadline'].includes(key))value=localDate(value);
        if(key==='is_online'&&!value&&!response.draft.location)continue;
        values[key]=value;
        filled.add(key);
      }
      write(values);
      for(const key of names)form.elements[key].classList.toggle('assisted-field',filled.has(key)&&key!=='is_online');
      document.querySelector('#activity-place').value='';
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
      document.querySelector('#draft-undo').onclick=()=>{write(before);for(const key of names)form.elements[key].classList.remove('assisted-field');result.textContent='已還原，保留你上一次填寫的內容。';};
    }catch(e){if(form.isConnected)result.textContent=e.message;}
    finally{if(form.isConnected){input.disabled=false;submit.disabled=false;button.disabled=false;button.innerHTML=icon('spark')+'重新解析並帶入';}}
  };
}

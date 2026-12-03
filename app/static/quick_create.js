const hour = 3600000;
const localTime = value => value ? Date.parse(value+'+08:00') : NaN;
const timings = {soon:'近期', tonight:'今晚', tomorrow:'明天', weekend:'本週末', custom:'自訂'};
const categories = [
  ['運動健身', /羽球|籃球|排球|網球|足球|游泳|健身|跑步|桌球|重訓|瑜珈/],
  ['學習共創', /專題|報告|讀書|自習|英文|程式|工作坊/],
  ['戶外探索', /登山|爬山|健行|露營|步道|賞楓/],
  ['遊戲娛樂', /遊戲|電玩|桌遊|開黑|麻將|劇本殺/],
  ['生活休閒', /吃|火鍋|咖啡|聚餐|晚餐|電影|逛街|看展/],
];
import {readSlots} from './coordination.js';
const formFields = ['title','category','urgency','start','end','deadline','capacity','fee_per_person','location',
                    'beginner_friendly','equipment','fee_details','latitude','longitude','description','conditions','place_mode','time_pending','publish_mode',
                    'series_interval','series_count','approval_required','offer_minutes','cancel_notice_minutes'];
const reusableFields = ['title','category','urgency','location','capacity','fee_per_person','description','conditions',
                         'beginner_friendly','equipment','fee_details','place_mode','latitude','longitude','duration','deadline_minutes','approval_required','offer_minutes','cancel_notice_minutes'];

export function activityCardInputs(values,esc){
  return `<label class="check wide"><input type="checkbox" name="beginner_friendly" ${values?.beginner_friendly?'checked':''}>新手友善</label>
    <label class="field wide">裝備（選填）<input name="equipment" maxlength="100" value="${esc(values?.equipment||'')}" placeholder="例如：自備球拍、室內運動鞋"></label>
    <label class="field wide">費用說明（選填）<textarea name="fee_details" maxlength="300" rows="2" placeholder="例如：含場地費，現場付現">${esc(values?.fee_details||'')}</textarea></label>`;
}

export function quickTimes(preset, current=Date.now()) {
  const taipei = new Date(current + 8*hour);
  if (preset === 'soon') return Math.ceil((current+hour)/(hour/2))*(hour/2);
  if (preset === 'tonight') {
    taipei.setUTCHours(19,0,0,0);
    const target = taipei.getTime()-8*hour;
    const late = Math.ceil((current+15*60000)/(15*60000))*15*60000;
    return target > current ? target : late < target+5*hour ? late : null;
  }
  if (preset === 'tomorrow') taipei.setUTCDate(taipei.getUTCDate()+1);
  if (preset === 'weekend') {
    const day = taipei.getUTCDay();
    const afterSaturdayStart = day === 6 && taipei.getUTCHours() >= 14;
    const offset = day === 0 ? (taipei.getUTCHours() >= 14 ? 6 : 0) : afterSaturdayStart ? 1 : 6-day;
    taipei.setUTCDate(taipei.getUTCDate()+offset);
  }
  taipei.setUTCHours(preset==='weekend'?14:19,0,0,0);
  return taipei.getTime()-8*hour;
}

export function quickToolbar(data) {
  return `<div class="quick-toolbar">
    ${data?'': '<span class="quick-privacy">可先填寫，發布時登入</span>'}
    ${data?`<button type="button" class="btn text" id="quick-templates">我的活動模板</button><button type="button" class="btn text" id="quick-defaults">揪團偏好</button><button type="button" class="btn text" id="quick-clear" ${data.draft?'':'hidden'}>清除草稿</button>`:''}
  </div>`;
}

export function quickLayout({title,time,location,capacity,fee,advanced,assistant,data,esc}) {
  const places = [...new Set([...(data?.defaults?.locations||[]),...(data?.recent_places||[])])];
  return `<div class="quick-compose">
    <section class="quick-step">${title}</section>
    <section class="quick-step">
      <fieldset class="quick-times"><legend>什麼時候？</legend>
      <div class="quick-chips">${Object.entries(timings).map(([key,label])=>`<button type="button" data-quick-time="${key}" aria-pressed="false">${label}</button>`).join('')}</div>
      </fieldset>
      <label class="check quick-pending"><input type="checkbox" name="time_pending">時間待協調</label>
      <div id="quick-custom-time" hidden>${time}</div>
      <p id="quick-time-preview" class="quick-hint" role="status">時間以臺北時間顯示。</p>
    </section>
    <section class="quick-step">
      <fieldset class="quick-times"><legend>在哪裡？</legend>
      <div class="quick-chips quick-place">${[['venue','實體地點'],['online','線上活動'],['pending','地點待協調']].map(([key,label])=>`<label><input type="radio" name="place_mode" value="${key}" ${key==='venue'?'checked':''}><span>${label}</span></label>`).join('')}</div>
      </fieldset>
      <div id="quick-place-input">${location}
        ${places.length?`<label class="quick-place-option"><span>常用／最近地點</span><select id="quick-recent-place"><option value="">選擇地點</option>${places.map(place=>`<option value="${esc(place)}">${esc(place)}</option>`).join('')}</select></label>`:''}
      </div>
    </section>
    <div class="quick-capacity">${capacity}<span class="quick-hint" id="quick-approval-note">名額含你自己 · 報名需主辦人審核</span></div>
    ${fee}
    <details class="quick-advanced" id="quick-advanced"><summary>更多設定 <span>選填</span></summary><div class="form-grid">${advanced}</div></details>
    ${assistant}
  </div>`;
}

export function quickSnapshot(form) {
  const fields = {};
  for (const name of formFields) fields[name] = form.elements[name].type==='checkbox'?form.elements[name].checked:form.elements[name].value;
  if(form.querySelector('[data-slot-editor]'))fields.poll_slots=readSlots(form);
  return fields;
}

export function mountQuickComposer({form,data,seed,localDate,date,api,online,formError}) {
  const fields=form.elements;
  const advanced=form.querySelector('#quick-advanced');
  const preview=form.querySelector('#quick-time-preview');
  const customTime=form.querySelector('#quick-custom-time');
  const clearButton=document.querySelector('#quick-clear');
  const placeInput=form.querySelector('#quick-place-input');
  let selected='', applying=false, manualCategory=false;
  let venue='', platform='', duration=120, lead=0;
  const update = input => input.dispatchEvent(new Event('input',{bubbles:true}));
  const displayPlace = () => {
    const mode = fields.place_mode.value;
    placeInput.hidden = mode === 'pending';
    fields.location.required = mode === 'venue';
    const region=data?.defaults?.region;
    fields.location.placeholder = mode === 'venue' ? (region?`例如：${region}附近的集合點`:'例如：逢甲運動中心') : '例如：Discord（選填）';
    fields.location.closest('label').firstChild.textContent = mode === 'venue' ? '集合地點' : '線上平台（選填）';
    if (form.querySelector('.quick-place-option')) form.querySelector('.quick-place-option').hidden=mode!=='venue';
    fields.is_online.checked = mode === 'online';
    online();
  };
  const renderTime = () => {
    customTime.hidden=selected!=='custom'||fields.time_pending.checked;
    form.querySelectorAll('[data-quick-time]').forEach(button=>
      button.setAttribute('aria-pressed',String(button.dataset.quickTime===selected)));
    const end = localTime(fields.end.value), close = localTime(fields.deadline.value);
    const start = localTime(fields.start.value);
    if (fields.time_pending.checked) {
      preview.textContent=Number.isFinite(close)?`邀約開放至 ${date(close)}，確定時間後可編輯通知夥伴。`:'請設定邀約截止（最長 30 天）。';
      return;
    }
    preview.textContent = Number.isFinite(end) && Number.isFinite(close) ?
      `${date(start)} 開始 · ${date(end)} 結束 · ${close===start?'開始時截止':`截止 ${date(close)}`}` :
      '臺北時間 · 選好開始時間後會帶入結束與截止。';
  };
  const setTiming = (preset, customize) => {
    if (fields.time_pending.checked) {
      fields.time_pending.checked=false;
      applyTimeMode(false);
    }
    selected=preset;
    if (preset!=='custom') {
      const target=quickTimes(preset);
      if(target===null)return;
      fields.start.value=localDate(target);
      fields.start.dispatchEvent(new Event('change',{bubbles:true}));
    }
    renderTime();
    if(preset==='custom'&&customize)(form.querySelector('#clock-start')||fields.start).focus();
  };
  const applyTimeMode = reset => {
    const pending=fields.time_pending.checked;
    fields.publish_mode.options[1].disabled=pending;
    if(pending) {
      fields.start.value=fields.end.value='';
      fields.publish_mode.value='single';
      selected='';
      if(reset || !fields.deadline.value) fields.deadline.value=localDate(Date.now()+7*24*hour);
    }
    for(const input of [fields.start,fields.end]) {
      input.required=!pending;
      input.closest('label').hidden=pending;
    }
    form.querySelector('.publish-time-tools').hidden=pending;
    update(fields.publish_mode);
    form.dispatchEvent(new CustomEvent('publish:defaults',{detail:{duration,lead}}));
    form.dispatchEvent(new Event('publish:composed'));
    renderTime();
  };
  const setValues = values => {
    applying=true;
    for (const [key,value] of Object.entries(values)) {
      if(!fields[key] || !formFields.includes(key))continue;
      if (fields[key].type==='checkbox') fields[key].checked=Boolean(value);
      else fields[key].value=value;
    }
    if (fields.place_mode.value==='venue') venue=fields.location.value;
    if (fields.place_mode.value==='online') platform=fields.location.value;
    manualCategory=Boolean(values.category);
    const elapsed=localTime(values.end)-localTime(values.start);
    const plannedLead=localTime(values.start)-localTime(values.deadline);
    if(elapsed>0)duration=Math.round(elapsed/60000);
    else if (values.duration) duration=values.duration;
    if(plannedLead>=0)lead=Math.round(plannedLead/60000);
    if (typeof values.deadline_minutes==='number') lead=values.deadline_minutes;
    form.dispatchEvent(new CustomEvent('publish:defaults',{detail:{duration,lead}}));
    if (values.default_time && !values.start) setTiming(values.default_time,false);
    if (values.start) selected='custom';
    applyTimeMode(false);
    displayPlace();
    form.dispatchEvent(new Event('publish:composed'));
    const summary=form.querySelector('#quick-time-preview');
    summary.removeAttribute('aria-invalid');
    [fields.start,fields.publish_mode].forEach(update);
    renderTime();
    applying=false;
  };
  setValues(seed || data?.draft?.fields || data?.defaults || {});
  if (seed?.start === '' && fields.end.value) fields.end.value=fields.deadline.value='';
  const showApproval=()=>{
    form.querySelector('#quick-approval-note').textContent=fields.approval_required.checked?'名額含你自己 · 報名需主辦人審核':'名額含你自己 · 開放直接報名';
  };
  fields.approval_required.addEventListener('change',showApproval);
  showApproval();
  let previousMode=fields.place_mode.value;
  const guessCategory = () => categories.find(([,rule])=>rule.test(fields.title.value))?.[0]||'';
  if (!manualCategory) fields.category.value=guessCategory();
  form.querySelectorAll('[data-quick-time]').forEach(button=>{
    button.disabled=button.dataset.quickTime==='tonight' && quickTimes('tonight')===null;
    button.onclick=()=>setTiming(button.dataset.quickTime,true);
  });
  fields.time_pending.addEventListener('change',()=>applyTimeMode(true));
  form.querySelectorAll('[name=place_mode]').forEach(radio=>radio.addEventListener('change',()=>{
    if (previousMode==='venue') venue=fields.location.value;
    if (previousMode==='online') platform=fields.location.value;
    fields.location.value=radio.value==='venue'?venue:radio.value==='online'?platform:'';
    fields.latitude.value=fields.longitude.value='';
    previousMode=radio.value;
    displayPlace();
  }));
  const recent=form.querySelector('#quick-recent-place');
  if(recent) recent.onchange=()=>{
    if (!recent.value) return;
    fields.location.value=recent.value;
    fields.latitude.value=fields.longitude.value='';
    update(fields.location);
  };
  fields.location.addEventListener('input',()=>{fields.latitude.value=fields.longitude.value='';});
  fields.start.addEventListener('input',()=>{if(!applying)selected='custom';renderTime();});
  [fields.start,fields.end,fields.deadline].forEach(input=>input.addEventListener('change',renderTime));
  [fields.end,fields.deadline].forEach(input=>input.addEventListener('input',renderTime));
  fields.category.addEventListener('change',()=>{manualCategory = Boolean(fields.category.value);});
  fields.title.addEventListener('input',()=>{
    if (!manualCategory) {
      fields.category.value=guessCategory();
    }
  });
  form.addEventListener('publish:replaced',()=>{
    if(fields.start.value && fields.time_pending.checked){fields.time_pending.checked=false;applyTimeMode(false);}
    fields.place_mode.value=fields.is_online.checked?'online':'venue';
    previousMode=fields.place_mode.value;
    selected='custom';
    manualCategory=Boolean(fields.category.value);
    displayPlace();
    renderTime();
  });
  form.addEventListener('invalid',event=>{
    if(event.target===fields.start && customTime.hidden){
      selected='custom';renderTime();
    }
    if (advanced.contains(event.target)) advanced.open=true;
    if (!formError.textContent) formError.textContent=event.target.validationMessage;
  },true);
  form.addEventListener('input',()=>{formError.textContent='';});

  const indicator=form.querySelector('#quick-draft-status');
  const showStatus = message => {indicator.textContent=message;};
  let revision=data?.draft?.revision||null;
  let saved=JSON.stringify(quickSnapshot(form)), pending=null, timer=null;
  let stopped=false, stale=false;
  async function flush() {
    clearTimeout(timer);
    if (!data || stopped) return true;
    if (stale) return false;
    if (pending) await pending;
    if (stale) return false;
    const snapshot=quickSnapshot(form), serialized=JSON.stringify(snapshot);
    if (serialized===saved) return true;
    showStatus('正在儲存草稿…');
    const writing=(async()=>{
      try {
        const result=await api('/composition/draft','PATCH',{revision,fields:snapshot});
        revision=result.draft.revision;
        saved=serialized;
        if(clearButton)clearButton.hidden=false;
        showStatus('草稿已儲存');
        return true;
      } catch(error) {
        stale=error.status===409;
        showStatus(stale?error.message:'草稿尚未儲存，請保持視窗開啟。');
        return false;
      }
    })();
    pending=writing;
    try {return await writing;} finally {if(pending===writing)pending=null;}
  }
  const schedule = () => {
    if(!data||stale||stopped)return;
    clearTimeout(timer);
    showStatus('草稿有變更');
    timer=setTimeout(flush,350);
  };
  form.addEventListener('input',schedule);
  form.addEventListener('change',schedule);
  form.addEventListener('publish:replaced',schedule);
  const pagehide = () => {
    const fields=quickSnapshot(form);
    if (!data||stopped||stale||pending||JSON.stringify(fields)===saved) return;
    fetch('/api/composition/draft',{method:'PATCH',headers:{'Content-Type':'application/json','X-JoinNow':'1'},
      body:JSON.stringify({revision,fields}),keepalive:true}).catch(()=>{});
  };
  window.addEventListener('pagehide',pagehide);
  if (data?.draft && !seed) showStatus('已接續上次的草稿');
  if (seed && data) {
    saved=JSON.stringify(data.draft?.fields||{});
    schedule();
  }
  return {
    flush, revision:()=>revision,
    clear: async()=>{
      if (pending) await pending;
      clearTimeout(timer);
      await api('/composition/draft','PATCH',{revision,fields:null});
      stopped=true;
    },
    dirty:()=>Boolean(data && !stopped && JSON.stringify(quickSnapshot(form))!==saved),
    dispose:()=>{clearTimeout(timer);stopped=true;window.removeEventListener('pagehide',pagehide);},
  };
}

function withoutLinks(value='') {
  return value.replace(/https?:\/\/[^\s，。；、<>"']+/gi,'').trim();
}

export function templateFields(activity) {
  const start=Date.parse(activity.start), end=Date.parse(activity.end), close=Date.parse(activity.deadline);
  return {
    title:withoutLinks(activity.title), category:activity.category, urgency:activity.urgency, location:activity.is_online?'':withoutLinks(activity.location),
    capacity:Number(activity.capacity),fee_per_person:activity.fee_per_person??null,description:withoutLinks(activity.description),conditions:withoutLinks(activity.conditions),
    beginner_friendly:Boolean(activity.beginner_friendly),equipment:withoutLinks(activity.equipment),fee_details:withoutLinks(activity.fee_details),
    place_mode:activity.is_online?'online':activity.location==='地點待協調'?'pending':'venue',
    latitude:String(activity.latitude??''),longitude:String(activity.longitude??''),
    approval_required:Boolean(activity.approval_required),offer_minutes:activity.offer_minutes,cancel_notice_minutes:activity.cancel_notice_minutes,
    duration:Math.min(10080,Math.max(15,Math.round((end-start)/60000)||120)),
    deadline_minutes:Math.min(10080,Math.max(0,Math.round((start-close)/60000)||0)),
  };
}

export function quickEditor({modal,api,esc,icon,state,submit,confirm,toast,openComposer}) {
  const field = (name,label,value='',attrs='') =>
    `<label class="field">${label}<input name="${name}" value="${esc(value)}" ${attrs}></label>`;
  const select = (name,label,values,selected) =>
    `<label class="field">${label}<select name="${name}">${values.map(([key,text])=>`<option value="${esc(key)}" ${key===selected?'selected':''}>${esc(text)}</option>`).join('')}</select></label>`;
  const category = value => select('category','活動分類',[['','由名稱建議'],...state.categories.map(c=>[c,c])],value);
  const actions = (cancel, label) => `<p class="form-error" role="alert"></p><div class="form-actions"><button type="button" class="btn text" id="quick-editor-back">${cancel}</button><button type="submit" class="btn primary">${label} ${icon('arrow')}</button></div>`;
  const capture = fields => {
    const values={...fields};
    for (const key of ['capacity','duration','deadline_minutes','cancel_notice_minutes','offer_minutes']) {
      if (!Object.hasOwn(values,key)) continue;
      if (values[key]!=='') values[key]=Number(values[key]);
      else delete values[key];
    }
    return values;
  };
  function editTemplate(template={}, source=null) {
    const values=source?templateFields(source):template.fields||{};
    modal(template.id?'編輯活動模板':'新增活動模板',`<form id="quick-editor"><div class="form-grid">
      ${field('name','模板名稱',template.name||source?.title.slice(0,80)||'','required maxlength="80"')}
      ${field('title','活動名稱',values.title,'required maxlength="200"')}
      ${category(values.category)}${field('location','集合地點',values.location,'maxlength="200"')}
      ${select('place_mode','集合方式',[['venue','實體地點'],['online','線上活動'],['pending','地點待協調']],values.place_mode)}
      ${field('capacity','總名額（含自己）',values.capacity||4,'type="number" min="2" max="500" required')}
      ${field('fee_per_person','每人費用（NT$）',values.fee_per_person??'','type="number" min="0" max="1000000" step="1" placeholder="留空不顯示，免費填 0"')}
      ${activityCardInputs(values,esc)}
      ${field('cancel_notice_minutes','建議開始前幾分鐘取消',values.cancel_notice_minutes??0,'type="number" min="0" max="10080"')}
      ${field('duration','活動時長（分鐘）',values.duration||120,'type="number" min="15" max="10080" required')}
      ${field('deadline_minutes','開始前幾分鐘截止',values.deadline_minutes??0,'type="number" min="0" max="10080" required')}
      <label class="field wide">活動說明<textarea name="description" maxlength="4000">${esc(values.description||'')}</textarea></label>
      <label class="field wide">參與條件<textarea name="conditions" maxlength="2000">${esc(values.conditions||'')}</textarea></label>
      </div><p class="help">使用模板時會重新選擇日期。線上會議連結會留在原活動。</p>${actions('回模板列表','儲存模板')}</form>`);
    const form=document.querySelector('#quick-editor');
    document.querySelector('#quick-editor-back').onclick=templates;
    submit(form,async ({name,...fields})=>{
      const reusable={...values,...capture(fields)};
      reusable.fee_per_person=fields.fee_per_person===''?null:Number(fields.fee_per_person);
      reusable.beginner_friendly=form.elements.beginner_friendly.checked;
      if (reusable.location!==values.location) reusable.latitude=reusable.longitude='';
      await api('/composition/templates'+(template.id?'/'+template.id:''),template.id?'PATCH':'POST',
        {name,fields:Object.fromEntries(Object.entries(reusable).filter(([key])=>reusableFields.includes(key)))});
      await templates();
      toast('已儲存活動模板');
    });
  }
  async function templates() {
    const ticket=modal('我的活動模板','<p class="help" role="status">正在載入模板…</p>');
    try {
      const {templates:items}=await api('/composition');
      if (!state.current(ticket)) return;
      modal('我的活動模板',`<div class="quick-template-list">${items.length?items.map(x=>`<article>
        <h3>${esc(x.name)}</h3><p>${esc(x.fields.title||'')}${x.fields.location?' · '+esc(x.fields.location):''}</p>
        <div class="quick-template-actions"><button type="button" class="btn primary" data-use="${x.id}">套用</button>
        <button type="button" class="btn outline" data-edit="${x.id}">編輯</button>
        <button type="button" class="btn text" data-copy-template="${x.id}">複製</button>
        <button type="button" class="btn text" data-remove-template="${x.id}">刪除</button></div></article>`).join(''):
        '<p class="help">還沒有模板。常揪的活動可以存起來，下次只要選新時間。</p>'}</div>
        <div class="form-actions"><button type="button" class="btn text" id="quick-editor-back">回快速揪團</button><button type="button" class="btn outline" id="quick-new-template">新增模板</button></div>`);
      document.querySelector('#quick-editor-back').onclick=()=>openComposer();
      document.querySelector('#quick-new-template').onclick=()=>editTemplate();
      for (const item of items) {
        document.querySelector(`[data-use="${item.id}"]`).onclick=()=>openComposer({...item.fields,start:'',end:'',deadline:''});
        document.querySelector(`[data-edit="${item.id}"]`).onclick=()=>editTemplate(item);
        document.querySelector(`[data-copy-template="${item.id}"]`).onclick=()=>editTemplate({...item,id:null,name:item.name.slice(0,74)+'（副本）'});
        document.querySelector(`[data-remove-template="${item.id}"]`).onclick=async()=>{
          if (!await confirm({title:'刪除這個活動模板？',message:item.name,confirmLabel:'刪除模板',danger:true}))return;
          try {await api(`/composition/templates/${item.id}/remove`,'POST',{});await templates();toast('已刪除模板');}
          catch(error){toast(error.message);}
        };
      }
    }catch(error){if(state.current(ticket))modal('我的活動模板',`<p role="alert">${esc(error.message)}</p>`);}
  }
  function preferences(values) {
    modal('揪團偏好',`<form id="quick-editor"><div class="form-grid">
      ${field('region','常用地區',values.region,'maxlength="80"')}
      ${field('location','預設集合地點',values.location,'maxlength="200"')}
      ${select('place_mode','集合方式',[['venue','實體地點'],['online','線上活動'],['pending','地點待協調']],values.place_mode)}
      ${category(values.category)}
      ${field('capacity','預設總名額',values.capacity??4,'type="number" min="2" max="500"')}
      ${field('cancel_notice_minutes','建議開始前幾分鐘取消',values.cancel_notice_minutes??0,'type="number" min="0" max="10080"')}
      ${field('duration','預設時長（分鐘）',values.duration??120,'type="number" min="15" max="10080"')}
      ${field('deadline_minutes','開始前幾分鐘截止',values.deadline_minutes??0,'type="number" min="0" max="10080"')}
      <label class="field wide">常用地點（每行一筆，最多 6 筆）<textarea name="locations" maxlength="1206">${esc((values.locations||[]).join('\n'))}</textarea></label>
      <label class="field wide">預設活動說明<textarea name="description" maxlength="4000">${esc(values.description||'')}</textarea></label>
      </div><button type="button" class="btn text" id="quick-defaults-clear">清除自訂偏好</button>${actions('回快速揪團','儲存偏好')}</form>`);
    document.querySelector('#quick-editor-back').onclick=()=>openComposer();
    const form=document.querySelector('#quick-editor');
    const save=async data=>{await api('/composition/defaults','PATCH',data);toast('已更新揪團偏好');await openComposer();};
    document.querySelector('#quick-defaults-clear').onclick=async()=>{
      if (!await confirm({title:'清除自訂揪團偏好？',message:'下次建立活動會使用 JoinNow 的建議值。',confirmLabel:'清除偏好'}))return;
      try {await save({});}catch(error){toast(error.message);}
    };
    submit(form,async data=>save({...capture(data),locations:data.locations.split('\n').map(x=>x.trim()).filter(Boolean)}));
  }
  return {templates,preferences,editTemplate};
}

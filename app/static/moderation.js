const labels={
  OPEN:'待審查',DISMISSED:'已結案',ACTIONED:'違規成立',APPEAL_PENDING:'申訴審查中',
  UPHELD:'維持原處分',REVOKED:'已撤銷處分',
};
const levels=['提醒','正式警告','限制建立活動','限制報名','暫停活動操作','永久封鎖活動操作'];
const policyLabels={creation_days:'限制建立活動（天）',registration_days:'限制報名（天）',
  suspension_days:'暫停活動操作（天）',observation_days:'重複違規觀察期間（天）'};

import {imageField,readImage,showImage} from './coordination.js';
export function createModeration({modal,api,esc,date,submit,toast,detail,isCurrent,getUser}) {
  const el = (selector, root = document) => root.querySelector(selector);
  const feedback = (back, action)=>`<p class="form-error" role="alert"></p><div class="form-actions">
     <button type="button" class="btn text" id="case-back">${back}</button>
     <button type="submit" class="btn primary">${action}</button></div>`;
  const textarea = (name,label,limit,value='',optional=false)=>`<label class="field wide">${label}
    <textarea name="${name}" maxlength="${limit}" ${optional?'':'required'}>${esc(value)}</textarea></label>`;
  const options = list=>list.map(([value,label])=>`<option value="${esc(value)}">${esc(label)}</option>`).join('');
  const activityButton = id=>`<button type="button" class="btn text" data-case-activity="${Number(id)}">查看活動</button>`;
  const bindActivities = ()=>document.querySelectorAll('[data-case-activity]').forEach(button=>
    button.onclick=()=>detail(Number(button.dataset.caseActivity)));

  function bind(activity,host) {
    const current=getUser();
    const profile=activity.host_reliability;
    if(profile) {
      const verified=profile.verified_present+profile.confirmed_absences;
      const summary=profile.sufficient_history?`已驗證出席率 ${Math.round(profile.verified_present*100/verified)}%`:'尚無足夠的驗證出席紀錄';
      const line=document.createElement('p');
      line.className='activity-reliability';
      line.textContent=profile.completed_hosting?`主辦人已完成 ${profile.completed_hosting} 場 · ${summary}`:summary;
      el('.detail-meta').before(line);
    }
    if(!current)return;
    const targets=activity.report_targets||[];
    const missingTime=activity.start&&Date.parse(activity.start)>Date.now();
    const rsvp=!host&&activity.my_participation&&missingTime&&!['COMPLETED','CANCELLED'].includes(activity.status);
    if(!targets.length&&!rsvp)return;
    const section=document.createElement('section');
    section.className='activity-community-actions';
    if(rsvp) {
      const button=document.createElement('button');
      button.type='button';
      button.className='btn outline';
      button.id='rsvp-activity';
      button.textContent=activity.my_rsvp?'已確認出席 · 取消確認':'確認會出席';
      button.setAttribute('aria-pressed',String(activity.my_rsvp));
      button.onclick=async()=>{
        button.disabled=true;
        try{
          await api(`/activities/${activity.id}/rsvp`,'POST',{confirmed:!activity.my_rsvp});
          toast(activity.my_rsvp?'已取消出席確認，報名仍保留':'已確認出席');
          await detail(activity.id);
        }catch(error){toast(error.message);button.disabled=false;}
      };
      section.append(button);
    }
    if(targets.length) {
      const button=document.createElement('button');
      button.type='button';
      button.className='btn text';
      button.id='report-activity';
      button.textContent='檢舉活動或使用者';
      button.onclick=()=>report(activity,targets);
      section.append(button);
    }
    el('#detail-actions').after(section);
  }

  async function report(activity,targets,{messageId=null,subjectId=null}={}) {
    const ticket=modal('檢舉活動或使用者','<p role="status" class="help">正在載入檢舉表單…</p>');
    try{
      const {kinds}=await api('/moderation/mine');
      if(!isCurrent(ticket))return;
      modal('檢舉活動或使用者',`<p class="help">檢舉內容會交由審查人員處理。請描述你所見到的情況。</p>
        <form id="case-form"><div class="form-grid">
          <label class="field">檢舉對象<select name="subject_id">${options(targets.map(p=>[p.id,p.name+(p.id===activity.host_id?'（主辦人）':'')]))}</select></label>
          <label class="field">原因<select name="kind" required><option value="">請選擇</option>${options(Object.entries(kinds))}</select></label>
          ${textarea('description','發生了什麼？',1500)}
          ${textarea('evidence','相關文字或連結（選填）',3000,'',true)}${imageField}
        </div>${feedback('回活動詳情','送出檢舉')}</form>`);
      const form=el('#case-form');
      if(subjectId){
        form.elements.subject_id.value=String(subjectId);
        form.elements.subject_id.disabled=true;
      }
      el('#case-back').onclick=()=>detail(activity.id);
      submit(el('#case-form'),async values=>{
        const picture=await readImage(form.querySelector('[data-image-file]'));
        const result=await api(`/activities/${activity.id}/report`,'POST',{...values,subject_id:subjectId||Number(values.subject_id),message_id:messageId});
        if(picture)try{await api(`/moderation/cases/${result.id}/attachment`,'POST',picture);}catch(e){toast('檢舉已成立案件，附件未上傳。可從案件清單重試。');await mine();return;}
        toast('已收到檢舉，可在這裡查看進度');
        await mine();
      });
    }catch(error){if(isCurrent(ticket))modal('檢舉活動或使用者',`<p role="alert">${esc(error.message)}</p>`);}
  }
  async function mine() {
    const ticket=modal('檢舉與申訴','<p class="help" role="status">正在整理案件…</p>');
    try{
      const {reports,decisions,kinds}=await api('/moderation/mine');
      if(!isCurrent(ticket))return;
      modal('檢舉與申訴',`<div class="case-list">
        <h3>我提交的檢舉</h3>
        ${reports.length?reports.map(item=>`<article><b>案件 #${item.id} · ${esc(kinds[item.kind])}</b>
          <p>${esc(labels[item.state])} · ${esc(date(item.created))}</p>${activityButton(item.activity_id)}${item.state==='OPEN'?`<button type="button" class="btn text" data-add-evidence="${item.id}">補充圖片證據</button>`:''}</article>`).join(''):
          '<p class="help">目前沒有你提交的檢舉。</p>'}
        <h3>我的處分與申訴</h3>
        ${decisions.length?decisions.map(item=>`<article><b>案件 #${item.id} · ${esc(levels[item.level])}</b>
          <p>${esc(labels[item.state])}${item.restriction_until?' · 原處分期限 '+esc(date(item.restriction_until)):''}</p>
          <p>${esc(item.decision_reason)}</p>${item.appeal_result?`<p>申訴結果 · ${esc(item.appeal_result)}</p>`:''}
          ${item.state==='ACTIONED'?`<button type="button" class="btn outline" data-appeal="${item.id}">提出申訴</button>`:''}
          ${activityButton(item.activity_id)}</article>`).join(''):'<p class="help">目前沒有帳號處分。</p>'}
      </div>`);
      bindActivities();
      for(const button of document.querySelectorAll('[data-add-evidence]'))button.onclick=()=>{
        modal('補充圖片證據',`<form id="evidence-form">${imageField}<p class="help">本次上傳將更新案件圖片，僅供審查。</p><p class="form-error" role="alert"></p><button type="submit" class="btn primary">儲存附件</button></form>`);
        const form=el('#evidence-form'),input=el('[data-image-file]',form);input.required=true;
        submit(form,async()=>{await api(`/moderation/cases/${button.dataset.addEvidence}/attachment`,'POST',await readImage(input));await mine();toast('已儲存案件附件');});
      };
      for(const item of decisions)el(`[data-appeal="${item.id}"]`)?.addEventListener('click',()=>appeal(item));
    }catch(error){if(isCurrent(ticket))modal('檢舉與申訴',`<p role="alert">${esc(error.message)}</p>`);}
  }
  function appeal(item) {
    modal(`案件 #${item.id} · 申訴`,`<form id="case-form"><p class="help">${esc(item.decision_reason)}</p>
      ${textarea('note','請說明申訴原因及可核對的資料',3000)}${feedback('回案件清單','送出申訴')}</form>`);
    el('#case-back').onclick=mine;
    submit(el('#case-form'),async fields=>{
      await api(`/moderation/cases/${item.id}/appeal`,'POST',fields);
      toast('已送出申訴');
      await mine();
    });
  }
  async function staff() {
    const ticket=modal('案件審查','<p class="help" role="status">正在載入案件…</p>');
    try{
      const {cases,audit,policy,kinds}=await api('/moderation/staff');
      if(!isCurrent(ticket))return;
      const admin=getUser()?.role==='ADMIN';
      modal('案件審查',`<div class="case-list">
        ${admin?'<button type="button" class="btn outline" id="edit-case-policy">處分政策</button>':''}
        <h3>案件列表</h3>
        ${cases.length?cases.map(item=>`<article>
          <b>#${item.id} · ${esc(kinds[item.kind])}</b>
          <p>${esc(item.activity_title)} · ${esc(labels[item.state])}</p>
          <details><summary>查看案件內容</summary><p>${esc(item.description)}</p>
          ${item.evidence?`<p>提供的證據 · ${esc(item.evidence)}</p>`:''}
          ${item.has_attachment?`<button type="button" class="btn outline" data-open-evidence="${item.id}">查看私人圖片證據</button>`:''}
          ${item.verified_evidence?`<p>核實紀錄 · ${esc(item.verified_evidence)}</p>`:''}
          ${item.appeal_note?`<p>申訴理由 · ${esc(item.appeal_note)}</p>`:''}
          ${item.decision_reason?`<p>${esc(item.decision_reason)}</p>`:''}
          <p class="help">當事會員編號 · ${item.subject_id}</p></details>
          ${['OPEN','APPEAL_PENDING'].includes(item.state)?`<button type="button" class="btn outline" data-review-case="${item.id}">${item.state==='OPEN'?'審查案件':'審查申訴'}</button>`:''}
          ${activityButton(item.activity_id)}</article>`).join(''):'<p class="help">目前沒有案件。</p>'}
        <details><summary>最近 50 筆稽核紀錄</summary><ul>
        ${audit.map(item=>`<li>${esc(date(item.created))} · ${esc(item.action)} · ${item.case_id?'案件 #'+item.case_id:'政策或角色'} · ${item.actor_id?'操作者 #'+item.actor_id:'維護工具'}</li>`).join('')}
        </ul></details></div>`);
      bindActivities();
      for(const button of document.querySelectorAll('[data-open-evidence]'))button.onclick=async()=>{try{const payload=await api(`/moderation/cases/${button.dataset.openEvidence}/attachment`);const img=document.createElement('img');img.className='event-cover';img.alt='案件圖片證據';button.replaceWith(img);showImage(img,payload);}catch(e){toast(e.message);}};
      el('#edit-case-policy')?.addEventListener('click',()=>editPolicy(policy));
      for(const item of cases)el(`[data-review-case="${item.id}"]`)?.addEventListener('click',()=>review(item));
    }catch(error){if(isCurrent(ticket))modal('案件審查',`<p role="alert">${esc(error.message)}</p>`);}
  }
  function review(item) {
    const appealing=item.state==='APPEAL_PENDING';
    const decisions=appealing?[['UPHELD','維持處分'],['REVOKED','撤銷處分']]:[['DISMISSED','不成立'],['ACTIONED','違規成立']];
    modal(`審查案件 #${item.id}`,`<form id="case-form">
      <p class="help">${esc(appealing?item.appeal_note:item.description)}</p>
      ${!appealing&&item.evidence?`<p class="help">證據 · ${esc(item.evidence)}</p>`:''}
      <label class="field">決定<select name="decision">${options(decisions)}</select></label>
      ${appealing?'':`<div class="case-action-fields" hidden>
        <label class="field">等級<select name="level">${options(levels.map((caption,index)=>[index,`Level ${index} · ${caption}`]).slice(0,getUser()?.role==='ADMIN'?6:5))}</select></label>
        ${textarea('verified_evidence','已核實的證據與判斷依據',3000)}
      </div>`}
      ${textarea('reason','對當事人的審查說明',800)}${feedback('回案件列表','儲存審查結果')}</form>`);
    const form=el('#case-form');
    if(!appealing) {
      const fields=el('.case-action-fields',form);
      const sync=()=>{fields.hidden=form.elements.decision.value!=='ACTIONED';form.elements.verified_evidence.required=!fields.hidden;};
      form.elements.decision.onchange=sync;
      sync();
    }
    el('#case-back').onclick=staff;
    submit(form,async values=>{
      if(values.level!==undefined)values.level=Number(values.level);
      await api(`/moderation/cases/${item.id}/${appealing?'appeal-review':'review'}`,'POST',values);
      toast('審查結果已儲存');
      await staff();
    });
  }
  function editPolicy(values) {
    modal('處分政策',`<form id="case-form"><div class="form-grid">
      ${Object.entries(policyLabels).map(([key,label])=>`<label class="field">${label}
        <input name="${key}" type="number" min="1" max="365" required value="${Number(values[key])}"></label>`).join('')}
      </div><p class="help">新政策會用於之後的審查。</p>${feedback('回案件列表','儲存政策')}</form>`);
    el('#case-back').onclick=staff;
    submit(el('#case-form'),async data=>{
      await api('/moderation/policy','PATCH',Object.fromEntries(Object.entries(data).map(([key,value])=>[key,Number(value)])));
      toast('政策已更新');
      await staff();
    });
  }
  return {bind,mine,staff,report};
}

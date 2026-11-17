/** One next step for the viewer; domain writes still use the original guarded forms. */
export function mountJourneyActions({a,host,esc,icon}){
  let status='',label='',act=null;
  const pending=a.my_applications.some(j=>j.status==='PENDING');
  if(host){const count=a.applications.filter(j=>j.status==='PENDING').length;status='你是這場活動的發起人';label=count?`審核 ${count} 筆申請`:'管理成員與出席';act=()=>{const heading=document.querySelector('#management h3');heading.tabIndex=-1;heading.scrollIntoView({block:'start',behavior:'instant'});heading.focus({preventScroll:true});};}
  else if(a.my_participation){status=a.my_attendance?.status==='PRESENT'?'已完成報到':'已核准加入';label=a.my_attendance?.status==='PRESENT'?'查看報到紀錄':'我的報到碼';act=()=>document.querySelector('#my-ticket')?.click();}
  else if(pending){status='等待發起人審核 · 尚未取得名額';}
  else if(document.querySelector('#waitlist-accept')){status='名額已保留，請在期限內確認';label='確認遞補加入';act=()=>document.querySelector('#waitlist-accept').click();}
  else if(document.querySelector('#waitlist-form')){status='活動額滿 · 可申請候補';label='加入候補';act=()=>document.querySelector('#waitlist-form').requestSubmit();}
  else if(document.querySelector('#apply-form')){status=`尚有 ${a.remaining} 個名額 · 需發起人審核`;label='申請加入';act=()=>document.querySelector('#apply-form').requestSubmit();}
  else if(a.my_waitlist&&['WAITING','APPROVED'].includes(a.my_waitlist.status)){status='候補中 · 邀請確認後才會加入';}
  else{status=a.status==='COMPLETED'?'活動已完成':'目前停止接受申請';}
  // Establish when and where before presenting optional tools.
  const meta=document.querySelector('.detail-meta'),tools=document.querySelector('.engagement-tools'),events=document.querySelector('.event-tools-actions');
  meta.after(tools,events);
  document.querySelector('#download-calendar')?.classList.replace('primary','outline');
  document.querySelector('#my-ticket')?.classList.replace('primary','outline');
  const container=document.querySelector('#dialog .dialog-body');
  container.insertAdjacentHTML('beforeend',`<div class="detail-next-bar"><div><small>這場活動，你的下一步</small><span>${esc(status)}</span></div>${label?`<button type="button" class="btn primary" id="detail-next">${esc(label)} ${icon('arrow')}</button>`:''}</div>`);
  document.querySelector('#detail-next')?.addEventListener('click',act);
}

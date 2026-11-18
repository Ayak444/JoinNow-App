/** One next step for the viewer; domain writes still use the original guarded forms. */
export function mountJourneyActions({a,host,esc,icon}){
  let status='',label='',act=null;
  const pending=a.my_applications.some(j=>j.status==='PENDING');
  if(a.status==='CANCELLED'){status='活動已取消';}
  else if(host){const count=a.applications.filter(j=>j.status==='PENDING').length,waiting=(a.waitlist||[]).filter(w=>w.status==='WAITING').length;status=`${count} 筆申請待審 · ${waiting} 筆候補待審`;const key=count?'applications':waiting?'waitlist':'members';label=count?`審核 ${count} 筆申請`:waiting?`審核 ${waiting} 筆候補`:a.checkin.available?'掃描報到':'管理成員與出席';act=()=>{if(!count&&!waiting&&a.checkin.available){document.querySelector('#open-scanner').click();return;}document.querySelector(`[data-host-section="${key}"]`)?.click();};}
  else if(a.my_participation&&!a.start){status='已加入 · 等待發起人確認活動時間';}
  else if(a.my_participation){status=a.my_attendance?.status==='PRESENT'?'已完成報到':a.approval_required?'已核准加入':'已成功報名';label=a.my_attendance?.status==='PRESENT'?'查看報到紀錄':'我的報到碼';act=()=>document.querySelector('#my-ticket')?.click();}
  else if(pending){status='等待發起人審核 · 尚未取得名額';}
  else if(document.querySelector('#waitlist-accept')){status='名額已保留，請在期限內確認';label='確認遞補加入';act=()=>document.querySelector('#waitlist-accept').click();}
  else if(document.querySelector('#waitlist-form')){status='活動額滿 · 可申請候補';label='加入候補';act=()=>document.querySelector('#waitlist-form').requestSubmit();}
  else if(document.querySelector('#apply-form')){status=`尚有 ${a.remaining} 個名額 · ${a.approval_required?'需發起人審核':'可直接報名'}`;label=a.approval_required?'申請加入':'確認報名';act=()=>document.querySelector('#apply-form').requestSubmit();}
  else if(a.my_waitlist&&['WAITING','APPROVED','OFFERED'].includes(a.my_waitlist.status)){status=a.my_waitlist.status==='WAITING'?'候補資格待審 · 尚未正式加入':a.my_waitlist.status==='OFFERED'?'遞補邀請需更新 · 請重新整理':'資格已通過 · 等待名額釋出';label='更新候補進度';act=()=>document.querySelector('#waitlist-refresh')?.click();}
  else{status=a.status==='COMPLETED'?'活動已完成':'目前停止接受申請';}
  // Establish when and where before presenting optional tools.
  const meta=document.querySelector('.detail-meta'),tools=document.querySelector('.engagement-tools'),events=document.querySelector('.event-tools-actions');
  meta.after(tools,events);
  if(!host&&a.my_waitlist&&['WAITING','APPROVED','OFFERED'].includes(a.my_waitlist.status))events.after(document.querySelector('#detail-actions'));
  document.querySelector('#download-calendar')?.classList.replace('primary','outline');
  document.querySelector('#my-ticket')?.classList.replace('primary','outline');
  const container=document.querySelector('#dialog .dialog-body');
  container.insertAdjacentHTML('beforeend',`<div class="detail-next-bar"><div><small>這場活動，你的下一步</small><span>${esc(status)}</span></div>${label?`<button type="button" class="btn primary" id="detail-next">${esc(label)} ${icon('arrow')}</button>`:''}</div>`);
  document.querySelector('#detail-next')?.addEventListener('click',event=>{if(event.currentTarget.dataset.offerExpired==='true'){document.querySelector('#waitlist-refresh')?.click();return;}act();});
}

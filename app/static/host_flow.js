/** Stable management destinations; reviewing one person keeps the host in context. */
export function jumpManagement(key){
  const target=document.querySelector('#host-'+key),heading=target?.querySelector('h3');if(!heading)return;
  heading.tabIndex=-1;const dialog=document.querySelector('#dialog'),head=dialog.querySelector('.dialog-head');dialog.scrollTo({top:Math.max(0,dialog.scrollTop+heading.getBoundingClientRect().top-head.getBoundingClientRect().bottom-16),behavior:'instant'});heading.focus({preventScroll:true});
  document.querySelectorAll('[data-host-section]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.hostSection===key)));
}
export function mountHostFlow({a,esc,icon}){
  const pending=a.applications.filter(j=>j.status==='PENDING').length,waiting=(a.waitlist||[]).filter(w=>w.status==='WAITING').length;
  const active=a.participations.filter(p=>p.status==='ACTIVE'),present=active.filter(p=>p.attendance?.status==='PRESENT').length;
  const nav=document.createElement('nav');nav.className='host-flow';nav.setAttribute('aria-label','主辦管理捷徑');
  nav.innerHTML=`<div><span class="eyebrow">你的主辦工作台</span><p>${a.confirmed} / ${a.capacity} 人已確認${a.reserved?` · ${a.reserved} 位遞補保留名額`:''}</p></div><div class="host-flow-links">${[['applications','申請審核',pending],['waitlist','候補審核',waiting],['members','成員與歷程',active.length],['attendance','出席紀錄',present]].map(([key,label,count])=>`<button type="button" data-host-section="${key}" aria-pressed="false">${esc(label)}<b>${count}</b>${icon('arrow')}</button>`).join('')}</div>`;
  document.querySelector('.event-tools-actions').after(nav);
  nav.querySelectorAll('[data-host-section]').forEach(button=>button.onclick=()=>jumpManagement(button.dataset.hostSection));
}

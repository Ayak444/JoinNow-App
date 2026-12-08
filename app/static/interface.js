/** Shared presentation states; all actions remain explicit user decisions. */
import {createActivityMotion} from './activity_motion.js';

const profileBackButton='<button type="button" class="btn outline profile-back" data-profile-back><span aria-hidden="true">←</span> 返回個人設定</button>';
export const profilePageBack=`<div class="profile-back-bar">${profileBackButton}</div>`;

export function createInterface({esc,icon,toast,returnToProfile}){
  const dialog=document.querySelector('#dialog');
  const motion=createActivityMotion(dialog);
  let version=0,guard=null,dirty=null,closing=null,dispose=null,cardSource=null;
  function cleanup(){const callback=dispose;dispose=null;if(callback)callback();}
  function modal(title,body,{backToProfile=false,returnLabel='',activityCard=null}={}){
    cleanup();
    version++;guard=null;dirty=null;
    const opening=!dialog.open;
    const card=activityCard?.();
    const origin=opening&&card?.getBoundingClientRect();
    const keepCard=card||activityCard===cardSource;
    cardSource=keepCard?activityCard:null;
    if(!cardSource||closing)motion.clear();
    dialog.toggleAttribute('data-activity-card',Boolean(cardSource));
    const back=backToProfile?profileBackButton:returnLabel?`<button type="button" class="btn outline profile-back" data-activity-return><span aria-hidden="true">←</span> ${esc(returnLabel)}</button>`:'';
    document.querySelector('#dialog-content').innerHTML=`<div class="dialog-head${back?' with-return':''}">${back}<h2 id="dialog-title" tabindex="-1">${esc(title)}</h2><button type="button" class="close" aria-label="關閉視窗">×</button></div><div class="dialog-body">${body}</div>`;
    dialog.querySelector('.close').onclick=requestClose;
    if(returnLabel)dialog.querySelector('[data-activity-return]').onclick=requestClose;
    if(backToProfile)dialog.querySelector('[data-profile-back]').onclick=async()=>{
      if(await requestClose())await returnToProfile();
    };
    if(opening)dialog.showModal();
    dialog.scrollTop=0;document.querySelector('#dialog-title').focus({preventScroll:true});
    if(origin)motion.open(origin);
    return version;
  }
  async function closeCurrent(){
    const ticket=version;
    if(guard&&!await guard())return false;
    if(!dialog.open||version!==ticket)return false;
    const closeVersion=++version;
    if(cardSource)await motion.close(cardSource());
    if(!dialog.open||version!==closeVersion)return false;
    dialog.close();
    motion.clear();
    return true;
  }
  function requestClose(){
    if(!closing)closing=closeCurrent().finally(()=>{closing=null;});
    return closing;
  }
  dialog.addEventListener('cancel',event=>{event.preventDefault();requestClose();});
  dialog.addEventListener('close',()=>{
    if(dialog.open)return;
    motion.clear();cardSource=null;dialog.removeAttribute('data-activity-card');
    cleanup();version++;guard=null;dirty=null;
  });
  window.addEventListener('beforeunload',event=>{if(dialog.open&&dirty?.()){event.preventDefault();event.returnValue='';}});
  async function confirm({title,message,confirmLabel='確認',cancelLabel='先保留',danger=false,eyebrow='ONE MOMENT, ONE CLEAR CHOICE'}){
    let panel=document.querySelector('#confirmation-dialog');
    if(!panel){panel=document.createElement('dialog');panel.id='confirmation-dialog';panel.className='confirmation-dialog';document.body.append(panel);}
    if(panel.open)return false;
    const previous=document.activeElement;
    panel.setAttribute('aria-labelledby','confirmation-title');panel.setAttribute('aria-describedby','confirmation-message');
    panel.innerHTML=`<div class="confirmation-content"><div class="confirmation-mark ${danger?'is-danger':''}" aria-hidden="true">${danger?'!':icon('spark')}</div><div class="eyebrow">${esc(eyebrow)}</div><h2 id="confirmation-title">${esc(title)}</h2><p id="confirmation-message">${esc(message)}</p><div class="confirmation-actions"><button type="button" class="btn text" id="confirmation-cancel">${esc(cancelLabel)}</button><button type="button" class="btn ${danger?'danger solid-danger':'primary'}" id="confirmation-confirm">${esc(confirmLabel)} ${icon('arrow')}</button></div></div>`;
    return new Promise(resolve=>{
      panel.addEventListener('close',()=>{const accepted=panel.returnValue==='confirm';if(previous?.isConnected)previous.focus({preventScroll:true});resolve(accepted);},{once:true});
      panel.returnValue='cancel';panel.querySelector('#confirmation-cancel').onclick=()=>panel.close('cancel');panel.querySelector('#confirmation-confirm').onclick=()=>panel.close('confirm');
      panel.showModal();panel.querySelector('#confirmation-cancel').focus({preventScroll:true});
    });
  }
  function protect(form,{title='修改尚未儲存',message='離開後，這次輸入不會保留。你可以先回到表單，把計畫補完整。',checkpoint=null,isDirty=null}={}){
    const snapshot=()=>{
      const values=[...form.elements].filter(el=>el.name&&el.matches('input,select,textarea')).map(el=>[el.name,el.type==='checkbox'||el.type==='radio'?el.checked:el.value]);
      for(const field of form.querySelectorAll('[data-draft-field]'))values.push([field.dataset.draftField,field.value]);
      return JSON.stringify(values);
    },initial=snapshot();
    dirty=()=>form.isConnected&&(isDirty?isDirty():snapshot()!==initial);
    guard=async()=>{
      if(form.dataset.submitting==='true'){toast('正在送出，請稍候。');return false;}
      if(!dirty())return true;
      if(checkpoint && await checkpoint())return true;
      return confirm({title,message,confirmLabel:'放棄修改並離開',cancelLabel:'繼續編輯',danger:true,eyebrow:'YOUR PLAN IS STILL HERE'});
    };
  }
  function pending(title,backToProfile=false){
    document.querySelector('#main').innerHTML=`<section class="wrap page state-page"${backToProfile?'':' aria-busy="true"'}>${backToProfile?profilePageBack:''}<div class="eyebrow">MAKING ROOM FOR YOUR NEXT PLAN</div><h1>${esc(title)}</h1><p class="subtitle" role="status">正在整理你的內容，馬上就好。</p><div class="page-skeleton" aria-hidden="true"><div class="skeleton-aside"></div><div class="skeleton-content"><span></span><span></span><span></span></div></div></section>`;
  }
  function failure(title,message,retry){
    document.querySelector('#main').innerHTML=`<section class="wrap page state-page"><div class="eyebrow">A SMALL PAUSE, THEN ONWARD</div><h1>${esc(title)}</h1><div class="state-panel"><span class="state-symbol" aria-hidden="true">${icon('compass')}</span><h2>先停一下，好計畫還在。</h2><p role="alert">${esc(message)}</p><button type="button" class="btn primary" id="state-retry">重新載入 ${icon('arrow')}</button></div></section>`;
    document.querySelector('#state-retry').onclick=retry;
  }
  return {onDispose:callback=>{cleanup();dispose=callback;},modal,confirm,protect,requestClose,pending,failure,isCurrent:token=>token===version&&dialog.open};
}

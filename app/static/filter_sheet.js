export function bindFilterSheet(form,{prepare,discard,reset,apply,showInline}){
  const mobile=matchMedia('(max-width: 760px)');
  const dock=form.querySelector('.search-dock');
  const trigger=form.querySelector('.search-filters-link');
  const options=form.querySelector('#search-options');
  const fields=options.querySelector('.search-fields');
  const summary=options.querySelector('.discovery-filter-summary');
  const sheet=form.querySelector('#filter-sheet');
  const body=sheet.querySelector('.filter-sheet-body');
  let openerY=0, closing=false, outsidePress=false;

  function finish(applied){
    sheet.close();
    sheet.classList.remove('is-closing');
    sheet.style.removeProperty('--filter-sheet-exit-from');
    options.prepend(fields);
    if(!applied)discard();
    trigger.focus({preventScroll:true});
    window.scrollTo({top:openerY,behavior:'instant'});
  }

  async function close(applied=false){
    if(!sheet.open||closing)return false;
    closing=true;
    sheet.style.setProperty('--filter-sheet-exit-from',getComputedStyle(sheet).transform);
    sheet.classList.add('is-closing');
    const exit=sheet.getAnimations().find(animation=>animation.animationName==='filter-sheet-out');
    if(exit)await exit.finished.catch(()=>{});
    closing=false;
    if(!sheet.open)return false;
    finish(applied);
    return true;
  }

  function configure(){
    if(!mobile.matches&&sheet.open)finish(false);
    (mobile.matches?dock:options).append(summary);
    trigger.setAttribute('aria-controls',mobile.matches?sheet.id:options.id);
    if(mobile.matches)trigger.setAttribute('aria-haspopup','dialog');
    else trigger.removeAttribute('aria-haspopup');
  }

  trigger.onclick=()=>{
    if(!mobile.matches){showInline();return;}
    if(sheet.open)return;
    openerY=window.scrollY;
    prepare();
    body.append(fields);
    sheet.showModal();
    body.scrollTop=0;
    sheet.querySelector('h2').focus({preventScroll:true});
  };
  sheet.querySelector('[data-filter-cancel]').onclick=()=>close();
  sheet.querySelector('[data-filter-reset]').onclick=reset;
  sheet.querySelector('[data-filter-apply]').onclick=apply;
  sheet.oncancel=event=>{event.preventDefault();close();};
  sheet.onpointerdown=event=>{outsidePress=event.target===sheet;};
  sheet.onclick=event=>{if(outsidePress&&event.target===sheet)close();};
  mobile.addEventListener('change',configure);
  configure();

  return {sheet,close,destroy:()=>{
    mobile.removeEventListener('change',configure);
    if(sheet.open)sheet.close();
  }};
}

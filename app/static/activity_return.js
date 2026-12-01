const entryKey='joinnowActivityDetail';
const openerAttributes=['data-featured-open','data-detail','data-notice-open','data-upcoming','data-workspace-chat','data-workspace-open','data-action-event'];
const returnLabels={explore:'返回活動列表',notifications:'返回通知中心',dashboard:'返回我的活動'};

export function createActivityReturn({dialog,requestClose,getView,openDetail,onError}){
  let active=null, returning=null, sequence=0;

  function push(marker){
    try{history.pushState({...history.state,[entryKey]:marker},'');}catch{/* The dialog remains usable if browser history is unavailable. */}
  }

  function remember(id,opener){
    if(dialog.open||active||!opener)return;
    const attr=openerAttributes.find(name=>opener.hasAttribute(name));
    if(!attr)return;
    const card=opener.closest('[data-card-detail]');
    const scope=card?`[data-card-detail="${CSS.escape(card.dataset.cardDetail)}"]${card.matches('.recommended-card')?'.recommended-card':':not(.recommended-card)'} `:'';
    const link=card&&opener.matches('.card-link')?'.card-link':card&&opener.matches('.title-link')?'.title-link':'';
    const selector=`#main ${scope}${link}[${attr}="${CSS.escape(opener.getAttribute(attr))}"]`;
    const marker={key:`${Date.now()}:${++sequence}`,id,view:getView(),selector,x:window.scrollX,y:window.scrollY};
    active={marker,opener};
    push(marker);
  }

  function findOpener({marker,opener}){
    return opener?.isConnected?opener:document.querySelector(marker.selector);
  }

  function card(id){
    if(active?.marker.id!==id||active.marker.view!==getView())return null;
    return findOpener(active)?.closest('[data-card-detail]')||null;
  }

  function restore({marker,opener}){
    requestAnimationFrame(()=>{
      if(dialog.open||getView()!==marker.view)return;
      const target=findOpener({marker,opener})||document.querySelector('#main');
      target?.focus({preventScroll:true});
      window.scrollTo({left:marker.x,top:marker.y,behavior:'instant'});
    });
  }

  function finish(){
    if(dialog.open||!active)return;
    const source=active;
    active=null;
    if(history.state?.[entryKey]?.key===source.marker.key){
      returning=source;
      history.back();
    }else restore(source);
  }
  dialog.addEventListener('close',finish);

  window.addEventListener('popstate',async event=>{
    const marker=event.state?.[entryKey];
    if(returning){
      restore(returning);
      returning=null;
    }
    if(active){
      if(!dialog.open||marker?.key===active.marker.key)return;
      const source=active;
      const closed=await requestClose();
      if(closed===true)finish();
      else if(dialog.open&&active===source&&history.state?.[entryKey]?.key!==source.marker.key)push(source.marker);
      return;
    }
    if(!marker||dialog.open||marker.view!==getView())return;
    const opener=document.querySelector(marker.selector);
    if(!opener)return;
    active={marker,opener};
    openDetail(marker.id,{chatFocus:opener.hasAttribute('data-workspace-chat')||opener.dataset.chat==='true'}).catch(onError);
  });

  return {remember,card,label:()=>returnLabels[active?.marker.view||getView()]||'返回原頁'};
}

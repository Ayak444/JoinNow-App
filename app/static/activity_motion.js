import {motionReduced} from './motion_preferences.js';
const fadeTime=120;

function cardFrame(card,dialog){
  if(!card||!card.width||!card.height||card.bottom<=0||card.top>=innerHeight)return {opacity:0};
  const panel=dialog.getBoundingClientRect();
  const x=card.left-panel.left, y=card.top-panel.top;
  return {
    transform:`translate(${x}px, ${y}px) scale(${card.width/panel.width}, ${card.height/panel.height})`,
    opacity:.35,
  };
}

export function createActivityMotion(dialog){
  let animation;

  function clear(){
    animation?.cancel();
    animation=null;
    delete dialog.dataset.activityMotion;
    dialog.style.removeProperty('--activity-motion-duration');
    dialog.style.removeProperty('--activity-backdrop-opacity');
  }

  function play(direction,card){
    if(!dialog.animate)return Promise.resolve();
    if(motionReduced()){
      clear();
      return Promise.resolve();
    }
    const opening=direction==='open';
    // Keep the current frame if the user goes back during the opening motion.
    let panel, backdrop;
    if(!opening){
      const current=getComputedStyle(dialog);
      panel={opacity:current.opacity,transform:current.transform};
      backdrop=getComputedStyle(dialog,'::backdrop').opacity;
    }
    clear();

    const edge=cardFrame(card,dialog);
    const fade=!edge.transform;
    const frames=opening?[edge,{opacity:1,transform:'none'}]:[panel,edge];
    if(fade)frames.forEach(frame=>delete frame.transform);
    const duration=fade?fadeTime:opening?260:220;
    dialog.dataset.activityMotion=direction;
    dialog.style.setProperty('--activity-motion-duration',`${duration}ms`);
    if(backdrop)dialog.style.setProperty('--activity-backdrop-opacity',backdrop);
    const running=dialog.animate(frames,{
      duration,fill:'both',easing:fade?'ease-out':'cubic-bezier(.22,.7,.25,1)',
    });
    running.id=`activity-card-${direction}`;
    animation=running;
    return running.finished.then(()=>{
      if(opening&&animation===running)clear();
    },()=>{});
  }

  window.addEventListener('joinnow:reduce-motion',clear);
  return {clear,open:card=>play('open',card),close:card=>play('close',card?.getBoundingClientRect())};
}

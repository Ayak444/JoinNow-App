import {icon} from './discovery.js';
let decoderPromise;
function decoder(){
  if(window.jsQR)return Promise.resolve(window.jsQR);
  if(!decoderPromise)decoderPromise=new Promise((resolve,reject)=>{const script=document.createElement('script');script.src='/vendor-jsqr.js';script.onload=()=>typeof window.jsQR==='function'?resolve(window.jsQR):reject(new Error('掃描工具載入失敗'));script.onerror=()=>{decoderPromise=null;script.remove();reject(new Error('掃描工具暫時無法載入；可先輸入短碼。'));};document.head.append(script);});
  return decoderPromise;
}

export function createEventTools({state,api,esc,date,modal,isCurrent,onDispose,toast,detail,activityForm,refreshUnread}){
  function loadError(title,error,id,retry){modal(title,`<p class="help" role="alert">${esc(error.message)}</p><div class="queue-actions"><button type="button" class="btn primary" id="tool-retry">重新載入</button><button type="button" class="btn outline" id="tool-back">回到活動</button></div>`);document.querySelector('#tool-retry').onclick=retry;document.querySelector('#tool-back').onclick=()=>detail(id);}
  async function ticketFor(id){
    const version=modal('我的報到資訊','<p class="help" role="status">正在確認最新的參與與報到狀態…</p>');
    try{const a=await api('/activities/'+id);if(isCurrent(version))return ticket(a);}catch(error){if(isCurrent(version))loadError('報到資訊暫時無法載入',error,id,()=>ticketFor(id));}
  }
  async function scannerFor(id){
    const version=modal('報到工作台','<p class="help" role="status">正在確認場次與主辦權限…</p>');
    let a;try{a=await api('/activities/'+id);}catch(error){if(isCurrent(version))loadError('工作台暫時無法載入',error,id,()=>scannerFor(id));return;}if(!isCurrent(version))return;
    if(state.user?.id!==a.host_id){loadError('無法開啟主辦工作台',new Error('只有本場發起人可以開啟報到工作台。'),id,()=>scannerFor(id));return;}
    if(!a.checkin.available){modal('報到工作台',`<section class="ticket-state"><h3>目前不在 QR 報到時間。</h3><p>${esc(a.title)}</p><p class="help">開放時間：${esc(date(a.checkin.opens_at))} 至 ${esc(date(a.checkin.closes_at))} · 臺北時間</p><button type="button" class="btn outline" id="scanner-time-back">回到活動管理</button></section>`);document.querySelector('#scanner-time-back').onclick=()=>detail(id);return;}
    scanner(a);
  }
  async function ticket(a){
    const checked=a.my_attendance?.status==='PRESENT';
    if(checked||!a.checkin.available){modal('我的報到資訊',`<section class="ticket-state"><span class="state-symbol">${icon(checked?'check':'clock')}</span><div class="eyebrow">YOUR PLACE IN THIS PLAN</div><h3>${checked?'你已完成報到。':'還沒到報到時間，先把相約留好。'}</h3><p>${esc(a.title)}</p><p class="help">${checked?'出席紀錄已保存，可在參與紀錄查看。':`報到開放：${esc(date(a.checkin.opens_at))}<br>至 ${esc(date(a.checkin.closes_at))} · 臺北時間`}</p><button type="button" class="btn outline" id="ticket-back">回到活動</button></section>`);document.querySelector('#ticket-back').onclick=()=>detail(a.id);return;}
    const version=modal('我的私人報到碼','<p class="help" role="status">正在準備你的報到碼…</p>');
    try{
      const result=await api(`/activities/${a.id}/ticket`,'POST',{});if(!isCurrent(version))return;
      const grouped=result.code.match(/.{1,4}/g).join('-');
      modal('我的私人報到碼',`<section class="checkin-ticket"><div class="eyebrow">ONE GOOD PLAN, YOU ARE HERE</div><h3>${esc(result.title)}</h3><p class="ticket-person">${esc(result.name)} · 已核准參與</p><div class="ticket-qr" id="ticket-qr">${result.svg}</div><p class="ticket-instruction">請讓發起人用 JoinNow 掃描，<br>核對姓名後完成報到。</p><label class="ticket-code-label" for="ticket-code">無法掃描？也可提供這組短碼</label><input id="ticket-code" class="ticket-code" value="${esc(grouped)}" readonly aria-label="報到短碼"><p class="ticket-expiry" id="ticket-expiry" aria-live="off"></p><p id="ticket-alert" class="sr-only" role="status"></p><div class="ticket-actions"><button type="button" class="btn outline" id="ticket-copy">複製短碼</button><button type="button" class="btn outline" id="ticket-download">儲存 QR 圖</button><button type="button" class="btn text" id="ticket-refresh">更新報到碼</button></div><p class="help">短碼與 QR Code 最多有效 15 分鐘，更新後舊碼立即失效。請只提供給本場發起人。</p><button type="button" class="text-link" id="ticket-back">回到活動詳情</button></section>`);
      let active=true;
      const update=()=>{const seconds=Math.max(0,Math.ceil((new Date(result.expires_at)-Date.now())/1000));const label=document.querySelector('#ticket-expiry');if(!label)return;if(seconds)label.textContent=`有效至 ${date(result.expires_at)} · 剩餘 ${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`;else{label.textContent='報到碼已到期，請更新後再出示。';if(document.querySelector('#ticket-alert').textContent==='')document.querySelector('#ticket-alert').textContent='報到碼已到期，請更新後再出示。';document.querySelector('#ticket-qr').innerHTML='<p>這組報到碼已到期</p>';document.querySelector('#ticket-code').value='已到期';document.querySelector('#ticket-copy').disabled=true;document.querySelector('#ticket-download').disabled=true;}};
      const timer=setInterval(update,1000);update();onDispose(()=>{active=false;clearInterval(timer);});
      document.querySelector('#ticket-refresh').onclick=()=>ticketFor(a.id).catch(error=>toast(error.message));
      document.querySelector('#ticket-back').onclick=()=>detail(a.id);
      document.querySelector('#ticket-copy').onclick=async()=>{try{await navigator.clipboard.writeText(grouped);toast('短碼已複製，請提供給發起人。');}catch{document.querySelector('#ticket-code').select();toast('請複製已選取的短碼。');}};
      document.querySelector('#ticket-download').onclick=async()=>{
        const url=URL.createObjectURL(new Blob([result.svg],{type:'image/svg+xml'}));
        try{const image=new Image();image.src=url;await image.decode();if(!active)return;const canvas=document.createElement('canvas');canvas.width=640;canvas.height=640;canvas.getContext('2d').drawImage(image,0,0,640,640);const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));if(!blob||!active)return;const saved=URL.createObjectURL(blob),link=document.createElement('a');link.href=saved;link.download=`joinnow-${a.id}-checkin.png`;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(saved),60000);toast('報到圖已儲存；到期後請更新。');}catch{toast('暫時無法儲存圖片，仍可出示畫面或提供短碼。');}finally{URL.revokeObjectURL(url);}
      };
    }catch(error){if(isCurrent(version)){modal('報到碼暫時沒有接上',`<p class="help" role="alert">${esc(error.message)}</p><button type="button" class="btn primary" id="ticket-retry">重新整理</button>`);document.querySelector('#ticket-retry').onclick=()=>ticketFor(a.id);}}
  }
  function scanner(a){
    modal('發起人報到工作台',`<section class="checkin-scanner"><div class="eyebrow">A WARM WELCOME STARTS HERE</div><h3>先核對，再一起出發。</h3><p class="help">${esc(a.title)}<br>只接受這一場的有效報到碼。掃描只會在你的裝置辨識，不上傳照片或影像。</p><div class="scanner-mode-tabs" role="group" aria-label="選擇報到輸入方式"><button type="button" data-scanner-mode="camera" aria-pressed="true">相機掃描</button><button type="button" data-scanner-mode="photo" aria-pressed="false">選擇照片</button><button type="button" data-scanner-mode="manual" aria-pressed="false">輸入短碼</button></div><div class="scanner-camera" id="scanner-camera"><video id="scanner-video" muted playsinline aria-label="報到掃描相機"></video><div id="scanner-placeholder">${icon('camera')}<span>準備好時，再開啟相機。</span></div></div><div class="scanner-actions"><button type="button" class="btn primary" id="scanner-start">${icon('camera')}開啟相機</button><button type="button" class="btn outline" id="scanner-stop" hidden>關閉相機</button><button type="button" class="btn outline" id="scanner-select-photo" hidden>選擇 QR 照片</button><input id="scanner-photo" type="file" accept="image/png,image/jpeg,image/webp" hidden></div><p id="scanner-camera-status" class="help" role="status">沒有相機也可以選照片，或輸入對方提供的短碼。</p><form id="scanner-form" hidden><label class="field" for="scanner-code">報到短碼<input id="scanner-code" name="code" maxlength="160" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="例如 ABCD-EFGH-JKLM" required></label><button type="submit" class="btn outline" id="scanner-lookup">核對這位夥伴 ${icon('arrow')}</button></form><p class="form-error" id="scanner-error" role="alert" tabindex="-1"></p><div id="scanner-result" aria-live="polite"></div><p class="scanner-count">本次工作台已確認 <b id="scanner-count">0</b> 位</p><button type="button" class="text-link" id="scanner-back">回到完整成員與出席紀錄</button></section>`);
    let alive=true,busy=false,stream=null,timer=null,generation=0,code='',count=0,lastMode='camera';
    const video=document.querySelector('#scanner-video'),error=document.querySelector('#scanner-error'),result=document.querySelector('#scanner-result');
    const stop=()=>{generation++;clearTimeout(timer);stream?.getTracks().forEach(track=>track.stop());stream=null;video.pause();video.srcObject=null;if(alive){document.querySelector('#scanner-stop').hidden=true;document.querySelector('#scanner-start').hidden=lastMode!=='camera';document.querySelector('#scanner-placeholder').hidden=false;}};
    onDispose(()=>{alive=false;stop();code='';});
    function mode(value){
      if(!alive||busy)return;stop();lastMode=value;code='';result.innerHTML='';error.textContent='';
      document.querySelectorAll('[data-scanner-mode]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.scannerMode===value)));
      document.querySelector('#scanner-camera').hidden=value!=='camera';document.querySelector('#scanner-start').hidden=value!=='camera';document.querySelector('#scanner-select-photo').hidden=value!=='photo';document.querySelector('#scanner-form').hidden=value!=='manual';
      document.querySelector('#scanner-camera-status').textContent=value==='camera'?'按開啟相機才會要求權限；關閉視窗會停止相機。':value==='photo'?'選擇對方的 QR 圖片，照片只在此裝置解析，不會上傳。':'輸入對方提供的 12 碼短碼，先核對姓名再確認報到。';
      if(value==='manual')document.querySelector('#scanner-code').focus();
    }
    document.querySelectorAll('[data-scanner-mode]').forEach(button=>button.onclick=()=>mode(button.dataset.scannerMode));
    document.querySelector('#scanner-select-photo').onclick=()=>document.querySelector('#scanner-photo').click();

    function showError(message){if(!alive)return;error.textContent=message;error.focus({preventScroll:true});error.scrollIntoView({block:'nearest'});}
    async function lookup(value){
      if(!alive||busy)return;busy=true;stop();error.textContent='';result.innerHTML='';const button=document.querySelector('#scanner-lookup');button.disabled=true;button.setAttribute('aria-busy','true');
      try{const person=await api(`/activities/${a.id}/checkin/preview`,'POST',{code:value});if(!alive)return;code=value;const short=value.trim().split(':').at(-1).replace(/[\s-]/g,'').toUpperCase();if(/^[A-Z2-9]{12}$/.test(short))document.querySelector('#scanner-code').value=short.match(/.{1,4}/g).join('-');result.innerHTML=`<section class="scanner-person"><span class="badge">${person.already_checked_in?'已完成報到':'已核准・待確認報到'}</span><h4>${esc(person.name)}</h4><p>${esc(person.title)}</p><p class="help">${person.already_checked_in?'這位夥伴已報到，不會重複登記。':'請與本人核對姓名，確認後才會寫入出席紀錄。'}</p>${person.already_checked_in?'':'<button type="button" class="btn primary" id="scanner-confirm">姓名正確，確認報到</button>'}<button type="button" class="btn outline" id="scanner-next">${person.already_checked_in?'掃描下一位':'先不報到，重新核對'}</button></section>`;document.querySelector('#scanner-confirm')?.addEventListener('click',confirmPerson);document.querySelector('#scanner-next').onclick=next;result.scrollIntoView({block:'nearest'});}catch(e){showError(e.message);}finally{busy=false;if(alive){button.disabled=false;button.removeAttribute('aria-busy');}}
    }
    async function confirmPerson(){
      if(busy||!code)return;busy=true;const button=document.querySelector('#scanner-confirm');button.disabled=true;button.setAttribute('aria-busy','true');
      try{const person=await api(`/activities/${a.id}/checkin/confirm`,'POST',{code});await refreshUnread();if(!alive)return;if(!person.already_checked_in)count++;document.querySelector('#scanner-count').textContent=count;result.innerHTML=`<section class="scanner-person is-complete"><span class="scanner-success">${icon('check')}</span><h4>${esc(person.name)}，歡迎你。</h4><p>${person.already_checked_in?'已經報到，沒有重複登記。':'已完成報到，出席紀錄已保存。'}</p><button type="button" class="btn primary" id="scanner-next">掃描下一位</button></section>`;document.querySelector('#scanner-next').onclick=next;document.querySelector('#scanner-next').focus();code='';}catch(e){showError(e.message);if(alive&&button.isConnected)button.disabled=false;}finally{busy=false;if(button.isConnected)button.removeAttribute('aria-busy');}
    }
    function next(){if(!alive||busy)return;code='';error.textContent='';result.innerHTML='';document.querySelector('#scanner-code').value='';if(lastMode==='camera')start();else if(lastMode==='photo')document.querySelector('#scanner-select-photo').focus();else document.querySelector('#scanner-code').focus();}
    function acquireCamera(expectedGeneration){
      let timeout;const pending=navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
      pending.then(media=>{if(!alive||expectedGeneration!==generation)media.getTracks().forEach(track=>track.stop());},()=>{});
      return Promise.race([pending,new Promise((_,reject)=>{timeout=setTimeout(()=>reject(new Error('camera permission timeout')),12000);})]).finally(()=>clearTimeout(timeout));
    }
    async function start(){
      if(!alive||busy)return;stop();lastMode='camera';error.textContent='';const thisGeneration=++generation;document.querySelector('#scanner-camera-status').textContent='正在等候相機授權…';
      try{const decode=await decoder();if(!alive||thisGeneration!==generation)return;if(!navigator.mediaDevices?.getUserMedia)throw new Error('camera unavailable');const media=await acquireCamera(thisGeneration);if(!alive||thisGeneration!==generation){media.getTracks().forEach(t=>t.stop());return;}stream=media;video.srcObject=media;await video.play();if(!alive||thisGeneration!==generation){media.getTracks().forEach(t=>t.stop());return;}document.querySelector('#scanner-placeholder').hidden=true;document.querySelector('#scanner-start').hidden=true;document.querySelector('#scanner-stop').hidden=false;document.querySelector('#scanner-camera-status').textContent='相機已開啟，將 QR Code 放進畫面；關閉此視窗會停止相機。';const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});const scan=()=>{if(!alive||!stream||thisGeneration!==generation)return;if(video.readyState>=2&&video.videoWidth){canvas.width=Math.min(video.videoWidth,960);canvas.height=Math.round(video.videoHeight*canvas.width/video.videoWidth);ctx.drawImage(video,0,0,canvas.width,canvas.height);const found=decode(ctx.getImageData(0,0,canvas.width,canvas.height).data,canvas.width,canvas.height,{inversionAttempts:'dontInvert'});if(found){lookup(found.data);return;}}timer=setTimeout(scan,250);};scan();}catch{if(alive&&thisGeneration===generation){stop();document.querySelector('#scanner-camera-status').textContent='相機尚未授權或裝置不支援。你仍可選擇 QR 照片，或輸入 12 碼短碼。';}}
    }
    document.querySelector('#scanner-start').onclick=start;document.querySelector('#scanner-stop').onclick=()=>{stop();document.querySelector('#scanner-camera-status').textContent='相機已關閉，可以改用照片或短碼。';};
    document.querySelector('#scanner-form').onsubmit=e=>{e.preventDefault();lastMode='manual';lookup(document.querySelector('#scanner-code').value);};
    document.querySelector('#scanner-back').onclick=()=>detail(a.id,{section:'attendance'});
    document.querySelector('#scanner-photo').onchange=async e=>{const file=e.target.files[0];e.target.value='';if(!file||busy)return;lastMode='photo';stop();const photoGeneration=generation;if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>10*1024*1024){showError('請選擇 10 MB 以內的 PNG、JPEG 或 WebP 照片。');return;}const url=URL.createObjectURL(file);try{const decode=await decoder(),image=new Image();image.src=url;await image.decode();if(!alive||photoGeneration!==generation)return;const canvas=document.createElement('canvas'),scale=Math.min(1,1536/Math.max(image.width,image.height));canvas.width=Math.round(image.width*scale);canvas.height=Math.round(image.height*scale);const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0,canvas.width,canvas.height);const found=decode(ctx.getImageData(0,0,canvas.width,canvas.height).data,canvas.width,canvas.height);if(!found)throw new Error('照片中沒有辨識到 QR Code，請選清晰圖片或改用短碼。');await lookup(found.data);}catch(e){showError(e.name==='EncodingError'?'這張照片無法讀取，請改用清晰的 PNG／JPEG 圖片或輸入短碼。':e.message||'暫時無法讀取這張照片。');}finally{URL.revokeObjectURL(url);}};
  }
  function mountDetail(a,host){
    const member=!!a.my_participation;
    document.querySelector('.engagement-tools').insertAdjacentHTML('afterend',`<div class="event-tools-actions">${host?`<button type="button" class="btn primary" id="open-scanner" ${a.checkin.available?'':'disabled'}>${icon('qr')}掃描報到</button><button type="button" class="btn outline" id="copy-activity">${icon('copy')}複製這場活動</button>`:member&&a.start&&a.status!=='CANCELLED'?`<button type="button" class="btn primary" id="my-ticket">${icon(a.my_attendance?.status==='PRESENT'?'check':'qr')}${a.my_attendance?.status==='PRESENT'?'查看報到紀錄':'我的報到碼'}</button>`:''}${(host||member)&&a.start&&a.status!=='CANCELLED'?`<p class="help">QR 報到：${esc(date(a.checkin.opens_at))} 至 ${esc(date(a.checkin.closes_at))}。${host?'也可在下方手動登記。':'請出示給本場發起人核對。'}</p>`:''}</div>`);
    document.querySelector('#open-scanner')?.addEventListener('click',()=>scanner(a));document.querySelector('#copy-activity')?.addEventListener('click',()=>activityForm(a,{copy:true}));document.querySelector('#my-ticket')?.addEventListener('click',()=>ticket(a));
    if (a.series) mountSeriesNavigator(a, host);

  }
  function mountSeriesNavigator(activity, host) {
    const series = activity.series;
    const previous = series.events.find(event => event.position === series.position - 1);
    const next = series.events.find(event => event.position === series.position + 1);
    const interval = series.interval_weeks === 1 ? '每週' : `每 ${series.interval_weeks} 週`;
    const arrow = (event, label, direction) => `<button type="button" class="btn outline series-step"
      data-series-go="${event?.id ?? ''}" ${event?'':'disabled'}
      aria-label="${event?`${label}，第 ${event.position} 場`:label}">
      ${direction === 'previous' ? '<span aria-hidden="true">←</span>' : ''}${label}${direction === 'next' ? '<span aria-hidden="true">→</span>' : ''}
    </button>`;
    const rows = series.events.map(event => {
      const current = event.id === activity.id;
      const status = event.status === 'CANCELLED' ? '活動已取消' : event.status === 'COMPLETED' ? '已完成' :
        event.my_status || (event.status === 'CLOSED' ? '停止招募' : `${event.confirmed} / ${event.capacity} 人`);
      return `<li ${current?'class="is-current" aria-current="true"':''}>
        <span class="series-number">${String(event.position).padStart(2,'0')}</span>
        <div><b>${esc(date(event.start))}</b>
        ${event.title === series.title ? '' : `<span class="series-event-title">${esc(event.title)}</span>`}
        <small>${esc(event.location)} · ${esc(status)}</small></div>
        ${current?'<span class="series-current">目前場次</span>':
          `<button type="button" class="btn outline" data-series-open="${event.id}" aria-label="查看第 ${event.position} 場">查看 ${icon('arrow')}</button>`}
      </li>`;
    }).join('');
    document.querySelector('.detail-meta').insertAdjacentHTML('beforebegin', `<section class="series-navigator" aria-label="系列場次">
      <div class="series-nav-heading">
        <div><p class="series-nav-title">${esc(series.title === activity.title ? '系列場次' : series.title)}</p>
        <p id="series-current" tabindex="-1">第 ${series.position} / ${series.count} 場 · ${interval}一次</p></div>
        <div class="series-edit-entry"></div>
      </div>
      <div class="series-navigation">${arrow(previous,'上一場','previous')}${arrow(next,'下一場','next')}</div>
      <details class="series-panel"><summary><span>查看全部 ${series.count} 場</span>${icon('repeat')}</summary>
        <p class="help">每場分開報名、編輯與報到。順序以系列場次編號為準。</p><ol>${rows}</ol>
      </details>
    </section>`);
    const navigator = document.querySelector('.series-navigator');
    if (host) {
      const edit = document.querySelector('#edit-activity');
      edit.textContent = `編輯第 ${series.position} 場`;
      if (edit.disabled) edit.textContent = '本場已完成';
      navigator.querySelector('.series-edit-entry').append(edit);
    }
    navigator.querySelectorAll('[data-series-go], [data-series-open]').forEach(button=>{
      button.onclick = () => detail(Number(button.dataset.seriesGo || button.dataset.seriesOpen), {seriesFocus:true});
    });
  }
  return {mountDetail,ticketFor,scannerFor};
}

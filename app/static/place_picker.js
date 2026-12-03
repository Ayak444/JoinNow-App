const tileSize=256;
const radians=Math.PI/180;
const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));

function project(lat,lng,zoom){
  const scale=tileSize*2**zoom;
  const latRad=clamp(lat,-85.0511,85.0511)*radians;
  return [(lng+180)/360*scale,(1-Math.asinh(Math.tan(latRad))/Math.PI)/2*scale];
}

function coordinate(x,y,zoom){
  const scale=tileSize*2**zoom;
  return {latitude:Math.atan(Math.sinh(Math.PI*(1-2*clamp(y,0,scale)/scale)))/radians,
          longitude:((x/scale*360%360)+360)%360-180};
}

function bindMap(form, choose, getPoint){
  const panel=form.querySelector('#origin-map-panel');
  const canvas=panel.querySelector('canvas');
  const context=canvas.getContext('2d');
  const theme=getComputedStyle(canvas);
  const mapBackground=getComputedStyle(canvas.parentElement).backgroundColor;
  const markerColor=theme.getPropertyValue('--board-blue').trim();
  const images=new Map();
  let zoom=12, center, pin, drag=null;
  const size=[canvas.width,canvas.height];
  const middle=size.map(value=>value/2);
  function draw(){
    if(!panel.open||!context||!center||!canvas.isConnected)return;
    const [left,top]=center.map((value,index)=>value-middle[index]);
    context.fillStyle=mapBackground;
    context.fillRect(0,0,...size);
    const bound=2**zoom;
    for(let y=Math.floor(top/tileSize);y<Math.ceil((top+size[1])/tileSize);y++){
      if(y<0||y>=bound)continue;
      for(let x=Math.floor(left/tileSize);x<Math.ceil((left+size[0])/tileSize);x++){
        const wrapped=((x%bound)+bound)%bound,key=zoom+'/'+wrapped+'/'+y;
        const dx=Math.round(x*tileSize-left),dy=Math.round(y*tileSize-top);
        let tile=images.get(key);
        if(!tile){
          tile=new Image();
          tile.referrerPolicy='origin';
          tile.onload=draw;
          tile.onerror=()=>{form.querySelector('#origin-map-note').textContent='部分地圖無法載入。可改用地標或手動輸入座標。';};
          images.set(key,tile);
          if(images.size>64)images.delete(images.keys().next().value);
          tile.src='https://tile.openstreetmap.org/'+key+'.png';
        }
        if(tile.complete&&tile.naturalWidth)context.drawImage(tile,dx,dy);
      }
    }
    if(pin){
      const [x,y]=project(pin.latitude,pin.longitude,zoom);
      const offsetX=((x-center[0]+bound*tileSize*1.5)%(bound*tileSize))-bound*tileSize/2;
      const px=middle[0]+offsetX,py=y-top;
      context.beginPath();context.arc(px,py,9,0,2*Math.PI);
      context.fillStyle=markerColor;context.fill();
      context.lineWidth=3;context.strokeStyle='#fff';context.stroke();
    }
  }
  function recenter(){
    pin=getPoint();
    const point=pin||{latitude:23.8,longitude:120.9};
    center=project(point.latitude,point.longitude,zoom);
    draw();
  }
  function select(x,y){
    pin=coordinate(x,y,zoom);
    choose({...pin,name:'地圖圖釘'},false);
    draw();
  }
  function move(x,y){
    const limit=tileSize*2**zoom;
    center=[((center[0]+x)%limit+limit)%limit,clamp(center[1]+y,0,limit)];
    draw();
  }
  function scale(change){
    const point=coordinate(...center,zoom);
    zoom=clamp(zoom+change,5,18);
    center=project(point.latitude,point.longitude,zoom);
    draw();
  }
  const position=event=>{
    const box=canvas.getBoundingClientRect();
    return [(event.clientX-box.left)/box.width*size[0],(event.clientY-box.top)/box.height*size[1]];
  };
  canvas.addEventListener('pointerdown',event=>{
    if(event.button!==0||!center)return;
    const [x,y]=position(event);
    drag={x,y,lastX:x,lastY:y,moved:false};
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove',event=>{
    if(!drag)return;
    const [x,y]=position(event);
    if(!drag.moved&&Math.hypot(x-drag.x,y-drag.y)<6)return;
    drag.moved=true;
    move(drag.lastX-x,drag.lastY-y);
    drag.lastX=x;drag.lastY=y;
  });
  canvas.addEventListener('pointerup',event=>{
    if(!drag)return;
    const [x,y]=position(event);
    if(!drag.moved)select(center[0]+x-middle[0],center[1]+y-middle[1]);
    drag=null;
  });
  canvas.addEventListener('pointercancel',()=>{drag=null;});
  canvas.addEventListener('keydown',event=>{
    const moves={ArrowLeft:[-90,0],ArrowRight:[90,0],ArrowUp:[0,-90],ArrowDown:[0,90]};
    if(moves[event.key]){event.preventDefault();move(...moves[event.key]);}
    else if(event.key==='Enter'||event.key===' '){event.preventDefault();select(...center);}
  });
  form.querySelector('#origin-zoom-in').onclick=()=>scale(1);
  form.querySelector('#origin-zoom-out').onclick=()=>scale(-1);
  form.querySelector('#origin-map-center').onclick=()=>select(...center);
  panel.ontoggle=()=>{if(panel.open)recenter();};
  return ()=>{if(panel.open)recenter();};
}

const counties=['臺北市','新北市','基隆市','桃園市','新竹市','新竹縣','苗栗縣','臺中市','彰化縣','南投縣','雲林縣','嘉義市','嘉義縣','臺南市','高雄市','屏東縣','宜蘭縣','花蓮縣','臺東縣','澎湖縣','金門縣','連江縣'];

const recentKey=state=>'joinnow:recent-origins:'+(state.user?.id??'guest');
const catalogKey=point=>point.id?'landmark:'+point.id:'district:'+point.name;
const samePoint=(point,entry)=>point?.name===entry.name&&Math.abs(point.latitude-entry.latitude)<=0.000001
  &&Math.abs(point.longitude-entry.longitude)<=0.000001;
function recentKeys(state){
  try{
    const keys=JSON.parse(localStorage.getItem(recentKey(state))||'[]');
    return Array.isArray(keys)?keys.filter(key=>typeof key==='string').slice(0,3):[];
  }catch{return [];}
}
export function rememberRecentOrigin(state,origin,districts,places){
  const point=districts.find(entry=>samePoint(origin,entry))||places.find(entry=>entry.kind!=='area'&&samePoint(origin,entry));
  if(!point)return;
  const key=catalogKey(point);
  try{localStorage.setItem(recentKey(state),JSON.stringify([key,...recentKeys(state).filter(item=>item!==key)].slice(0,3)));}
  catch{/* The picker remains available when device storage is unavailable. */}
}

export function openPlacePicker({state,origin=state.origin,places,districts,modal,api,commit}){
  const enabled=Boolean(state.user);
  const hint='可直接使用行政區的概略中心，也可以再選地標。';
  const landmarks=places.filter(place=>place.kind!=='area');
  modal('設定探索起點',[
    '<form id="origin-form"><div class="origin-body">',
    '<section id="origin-recent" class="origin-recent" aria-labelledby="origin-recent-title" hidden><div class="origin-recent-head"><h3 id="origin-recent-title">最近使用的起點</h3><button class="btn text" id="origin-recent-clear" type="button">清除紀錄</button></div><div id="origin-recent-list"></div></section>',
    enabled?'<label class="field">我的常用地點<select id="origin-saved"></select></label><div class="origin-tools"><span id="origin-saved-count"></span><button class="text-link" type="button" id="origin-remove">移除所選地點</button></div>':'',
    '<div class="form-grid origin-place-fields"><label class="field">縣市<select id="origin-county"></select></label><label class="field">行政區<select id="origin-district"></select></label><label class="field">地標（選填）<select id="place-choice"></select></label></div>',
    '<button class="btn outline" type="button" id="geolocate">使用我的目前位置</button>',
    '<details class="origin-map-panel" id="origin-map-panel"><summary>在地圖上放圖釘</summary>',
    '<p class="help" id="origin-map-note">點一下放圖釘，拖曳移動地圖。開啟地圖會向 OpenStreetMap 取得目前顯示區域的圖磚。</p>',
    '<div class="origin-map"><canvas tabindex="0" aria-label="地圖。方向鍵移動，按 Enter 將圖釘放在中央" width="600" height="300"></canvas>',
    '<a class="map-attribution" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a></div>',
    '<div class="origin-tools"><button class="btn text" type="button" id="origin-zoom-out" aria-label="縮小地圖">−</button><button class="btn text" type="button" id="origin-zoom-in" aria-label="放大地圖">＋</button><button class="btn outline" type="button" id="origin-map-center">圖釘放在中央</button></div></details>',
    '<details class="origin-map-panel" id="origin-manual"><summary>手動輸入座標</summary><div class="form-grid"><label class="field">緯度<input name="latitude" type="number" step="any" min="-90" max="90" required></label><label class="field">經度<input name="longitude" type="number" step="any" min="-180" max="180" required></label></div></details>',
    enabled?'<div class="origin-save"><label class="field">常用地點名稱<input id="origin-label" maxlength="80" placeholder="例如：公司附近"></label><button class="btn outline" id="origin-save" type="button">儲存為常用</button></div>':'<p class="help">登入後可儲存最多 10 個常用地點。</p>',
    '<p id="origin-status" class="help" role="status"></p><p class="form-error" role="alert"></p>',
    '</div><div class="form-actions origin-actions"><button type="button" class="btn text" id="clear-origin">清除起點</button><button type="submit" class="btn primary">以這裡為起點</button></div></form>',
  ].join(''));
  const form=document.querySelector('#origin-form');
  const recent=form.querySelector('#origin-recent'), recentList=form.querySelector('#origin-recent-list');
  const county=form.querySelector('#origin-county'), district=form.querySelector('#origin-district');
  const landmark=form.querySelector('#place-choice');
  const saved=form.querySelector('#origin-saved'), label=form.querySelector('#origin-label');
  const error=form.querySelector('.form-error'), status=form.querySelector('#origin-status');
  const save=form.querySelector('#origin-save'), remove=form.querySelector('#origin-remove');
  const userId=state.user?.id;
  let name='自訂探索起點', busy=false, selectionVersion=0;
  const active=()=>form.isConnected&&document.querySelector('#dialog').open;
  const recentCatalog=new Map([...districts,...landmarks].map(point=>[catalogKey(point),point]));
  for(const key of new Set(recentKeys(state))){
    const point=recentCatalog.get(key);
    if(!point)continue;
    const button=document.createElement('button');
    button.type='button';
    button.className='btn outline';
    button.textContent=point.name;
    button.onclick=()=>commit({name:point.name,latitude:point.latitude,longitude:point.longitude});
    recentList.append(button);
  }
  recent.hidden=!recentList.childElementCount;
  form.querySelector('#origin-recent-clear').onclick=()=>{
    try{localStorage.removeItem(recentKey(state));}catch{/* Storage may be disabled. */}
    recent.hidden=true;
    county.focus();
    status.textContent='已清除最近使用的起點。';
  };
  const getPoint=()=>{
    const latitude=form.elements.latitude.valueAsNumber,longitude=form.elements.longitude.valueAsNumber;
    return Number.isFinite(latitude)&&latitude>=-90&&latitude<=90&&Number.isFinite(longitude)&&longitude>=-180&&longitude<=180?{latitude,longitude}:null;
  };
  function choose(point,recenter=true,fromSaved=false){
    selectionVersion++;
    form.elements.latitude.value=Number(point.latitude.toFixed(6));
    form.elements.longitude.value=Number(point.longitude.toFixed(6));
    name=point.name;
    if(label)label.value=point.name;
    syncSelects(point);
    if(!fromSaved)clearSavedSelection();
    error.textContent='';
    status.textContent='已選擇：'+name;
    if(recenter)syncMap();
  }
  const syncMap=bindMap(form,choose,getPoint);
  county.replaceChildren(new Option('先選縣市',''),...counties.map(value=>new Option(value,value)));
  function showDistricts(){
    const hits=districts.filter(point=>point.county===county.value);
    district.replaceChildren(new Option(county.value?'選擇行政區':'請先選擇縣市',''),
      ...hits.map(point=>new Option(point.district,point.district)));
    district.disabled=!hits.length;
  }
  function showLandmarks(){
    const hits=landmarks.filter(place=>place.county===county.value&&(!district.value||place.district===district.value));
    const prompt=hits.length?'選擇地標':county.value?'目前沒有地標':'請先選擇縣市';
    landmark.replaceChildren(new Option(prompt,''),
      ...hits.map(place=>new Option(place.name,place.id)));
    landmark.disabled=!hits.length;
  }
  function syncSelects(point){
    const matches=entry=>samePoint(point,entry);
    const match=point?.county?point:districts.find(matches)||landmarks.find(matches);
    county.value=match?.county||'';
    showDistricts();
    district.value=match?.district||'';
    showLandmarks();
    landmark.value=match?.id||'';
  }
  function clearSavedSelection(){
    if(saved){saved.value='';remove.disabled=true;}
  }
  function clearPoint(){
    selectionVersion++;
    form.elements.latitude.value=form.elements.longitude.value='';
    name='自訂探索起點';
    if(label)label.value='';
    clearSavedSelection();
    error.textContent='';
    status.textContent=hint;
    syncMap();
  }
  function useDistrict(){
    const point=districts.find(entry=>entry.county===county.value&&entry.district===district.value);
    if(point)choose(point);
    else {showLandmarks();clearPoint();}
  }
  county.onchange=()=>{
    showDistricts();
    showLandmarks();
    clearPoint();
  };
  district.onchange=useDistrict;
  landmark.onchange=()=>{
    const point=landmarks.find(place=>place.id===landmark.value);
    if(point)choose(point);
    else useDistrict();
  };
  function showSaved(selection=''){
    if(!saved)return;
    const points=state.user.saved_places||[];
    saved.replaceChildren(new Option(points.length?'選擇常用地點':'尚未儲存地點',''),
      ...points.map(point=>new Option(point.name,point.id)));
    saved.value=selection;
    saved.disabled=!points.length;
    form.querySelector('#origin-saved-count').textContent=points.length+' / 10 個常用地點';
    save.disabled=busy||points.length>=10;
    remove.disabled=busy||!saved.value;
  }
  if(saved){
    saved.onchange=()=>{
      const point=(state.user.saved_places||[]).find(place=>place.id===saved.value);
      remove.disabled=!point;
      if(point)choose(point,true,true);
    };
    const update=async (path,payload,after)=>{
      if(busy)return;
      busy=true;error.textContent='';save.disabled=remove.disabled=true;
      try{
        const next=await api(path,'POST',payload);
        if(state.user?.id!==userId)return;
        state.user.saved_places=next.places;
        if(active())after(next.places);
      }catch(e){if(active())error.textContent=e.message;}
      finally{busy=false;if(active())showSaved(saved.value);}
    };
    save.onclick=()=>{
      const point=getPoint(),title=label.value.trim();
      if(!point){error.textContent='請先選擇地點或輸入有效座標。';return;}
      if(!title){error.textContent='請為常用地點取個名字。';label.focus();return;}
      const version=selectionVersion;
      update('/saved-places',{...point,name:title},points=>{
        if(version!==selectionVersion)return;
        showSaved(points.at(-1).id);name=title;status.textContent='已儲存 '+title;
      });
    };
    remove.onclick=()=>{if(saved.value)update('/saved-places/'+saved.value+'/remove',{},()=>{
      showSaved();status.textContent='已移除常用地點。';
    });};
    showSaved();
  }
  for(const key of ['latitude','longitude'])form.elements[key].oninput=()=>{
    selectionVersion++;
    syncSelects();
    clearSavedSelection();
    name='自訂探索起點';status.textContent='已調整座標。';syncMap();
  };
  form.querySelector('#geolocate').onclick=event=>{
    const button=event.currentTarget;
    if(!navigator.geolocation){error.textContent='此瀏覽器不支援定位，可改選行政區、地標或輸入座標。';return;}
    const version=selectionVersion;
    button.disabled=true;button.textContent='正在取得位置…';
    navigator.geolocation.getCurrentPosition(({coords})=>{
      if(!active())return;
      button.disabled=false;button.textContent='重新取得位置';
      if(version===selectionVersion)choose({latitude:coords.latitude,longitude:coords.longitude,name:'我的目前位置'});
    },()=>{
      if(!active())return;
      button.disabled=false;button.textContent='重試定位';
      if(version===selectionVersion)error.textContent='無法取得目前位置，可改選行政區、地標或輸入座標。';
    },{enableHighAccuracy:false,timeout:10000,maximumAge:60000});
  };
  form.addEventListener('invalid',event=>{
    event.preventDefault();
    error.textContent='請先選擇行政區、地標、定位或輸入座標。';
    const manual=form.querySelector('#origin-manual');
    if(manual.open)form.querySelector('input:invalid')?.focus();
    else (district.disabled?county:district).focus();
  },true);
  form.onsubmit=event=>{
    event.preventDefault();
    const point=getPoint();
    if(point)commit({...point,name});
  };
  form.querySelector('#clear-origin').onclick=()=>commit(null);
  if(origin)choose(origin);
  else {
    syncSelects();
    status.textContent=hint;
  }
}

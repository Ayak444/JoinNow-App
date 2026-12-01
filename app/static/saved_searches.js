export function bindSavedSearches(panel,{owner,read,apply,esc}){
  const nameField=panel.querySelector('#saved-search-name');
  const list=panel.querySelector('.saved-search-list');
  const status=panel.querySelector('.saved-search-status');
  const storageKey=()=>`joinnow-saved-searches:${owner()??'guest'}`;

  function load(){
    try{
      const value=JSON.parse(localStorage.getItem(storageKey())||'[]');
      return Array.isArray(value)?value.filter(item=>typeof item?.name==='string'&&item.values&&typeof item.values==='object'):[];
    }catch{return [];}
  }

  function render(){
    list.innerHTML=load().map(item=>`<li><button type="button" class="btn outline" data-saved-search-apply="${esc(item.name)}">${esc(item.name)}</button><button type="button" class="btn text" data-saved-search-remove="${esc(item.name)}" aria-label="移除常用搜尋 ${esc(item.name)}">移除</button></li>`).join('');
  }

  function write(items,message){
    try{localStorage.setItem(storageKey(),JSON.stringify(items));}
    catch{status.textContent='目前無法在這個瀏覽器儲存常用搜尋。';return false;}
    status.textContent=message;
    render();
    return true;
  }

  function save(){
    const name=nameField.value.trim();
    if(!name){status.textContent='請先輸入名稱。';nameField.focus();return;}
    const items=load();
    if(items.some(item=>item.name===name)){status.textContent='已有同名的常用搜尋，請換個名稱。';nameField.focus();return;}
    if(items.length>=12){status.textContent='常用搜尋最多儲存 12 組。';return;}
    const filters=read();
    if(filters&&write([...items,{name,...filters}],`已儲存「${name}」。`))nameField.value='';
  }

  panel.querySelector('[data-saved-search-save]').onclick=save;
  nameField.onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();save();}};
  list.onclick=event=>{
    const button=event.target.closest('button');
    if(!button)return;
    const items=load(),name=button.dataset.savedSearchApply??button.dataset.savedSearchRemove;
    const index=items.findIndex(item=>item.name===name);
    const item=items[index];
    if(!item)return;
    if(button.hasAttribute('data-saved-search-apply')){apply(item);return;}
    items.splice(index,1);
    if(write(items,`已移除「${item.name}」。`))nameField.focus({preventScroll:true});
  };
  panel.ontoggle=()=>{if(panel.open)render();};
  render();
}

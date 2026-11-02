const {chromium}=require(require.resolve('playwright',{paths:[process.env.JOINNOW_QA_NODE_MODULES||process.cwd()]}));
const assert=require('node:assert/strict');
const fs=require('node:fs');
const root=require('node:path').resolve(__dirname,'..')+'/';
const base='http://127.0.0.1:8011/';
async function main(){
 const report=[];
 for(const channel of ['msedge','chrome']){
  const browser=await chromium.launch({channel,headless:true});
  try{
   const context=await browser.newContext({viewport:{width:1440,height:1000}});
   const login=await context.request.post(base+'api/login',{headers:{'X-JoinNow':'1'},data:{email:'host@joinnow.local',password:'JoinNow2026!'}});assert.equal(login.status(),200);
   const categories=(await (await context.request.get(base+'api/me')).json()).categories;
   const prefix='Pagination '+channel+' '+Date.now();
   for(let n=0;n<25;n++){
    const r=await context.request.post(base+'api/activities',{headers:{'X-JoinNow':'1'},data:{title:prefix+' '+String(n).padStart(2,'0'),description:'隔離資料庫分頁驗收，不影響使用者活動。',category:categories[0],location:'臺中測試球場',start:'2030-04-05T19:00:00+08:00',end:'2030-04-05T21:00:00+08:00',deadline:'2030-04-04T12:00:00+08:00',capacity:4,urgency:'soon',is_online:false}});
    assert.equal(r.status(),200,await r.text());
   }
   const page=await context.newPage(),errors=[],requests=[];
   page.on('pageerror',e=>errors.push(e.message));
   page.on('request',r=>{if(r.url().includes('/api/activities?')||r.url().includes('/api/dashboard?'))requests.push(new URL(r.url()));});
   const count=async(selector,n)=>page.waitForFunction(([s,k])=>document.querySelectorAll(s).length===k,[selector,n]);
   await page.goto(base);await page.locator('#search-q').fill(prefix);await page.locator('#search-form [type=submit]').click();await count('#cards .card',12);
   await page.waitForFunction(()=>document.querySelector('#result-count')?.textContent.startsWith('25 '));
   let release,held=false;const gate=new Promise(resolve=>release=resolve);
   const hold=async route=>{if(new URL(route.request().url()).searchParams.get('page')==='2'){held=true;await gate;}await route.continue();};
   await page.route('**/api/activities?*',hold);await page.locator('#activities-more').click();
   await page.waitForFunction(()=>document.querySelector('#activities-more').disabled);while(!held)await new Promise(r=>setTimeout(r,10));
   await page.locator('#search-form [type=submit]').click();await page.waitForFunction(()=>!document.querySelector('#cards').hasAttribute('aria-busy'));
   assert.equal(await page.locator('#activities-more').isEnabled(),true);const delayed=page.waitForResponse(r=>r.url().includes('/api/activities?')&&new URL(r.url()).searchParams.get('page')==='2');release();await delayed;await page.unroute('**/api/activities?*',hold);
   await page.locator('#activities-more').click();await count('#cards .card',24);
   await page.locator('#activities-more').click();await count('#cards .card',25);assert.equal(await page.locator('#activities-more').isVisible(),false);
   assert.equal(new Set(await page.locator('#cards h3').allTextContents()).size,25);
   await page.locator('#search-q').fill(prefix+' 24');await page.locator('#search-form [type=submit]').click();await count('#cards .card',1);
   await page.locator('[data-view=dashboard]').click();await page.locator('#workspace-search').waitFor();await page.locator('#workspace-search [name=q]').fill(prefix);await page.locator('#workspace-search [type=submit]').click();await count('.workspace-row',12);
   await page.waitForFunction(()=>document.querySelector('#workspace-count')?.textContent.startsWith('25 '));
   await page.locator('#workspace-more').click();await count('.workspace-row',24);await page.locator('#workspace-more').click();await count('.workspace-row',25);assert.equal(await page.locator('#workspace-more').isVisible(),false);
   assert.equal(new Set(await page.locator('.workspace-row h3').allTextContents()).size,25);
   await page.locator('#workspace-status').selectOption('upcoming');await count('.workspace-row',12);
   await page.waitForFunction(()=>!document.querySelector('#workspace-list').hasAttribute('aria-busy'));
   await page.evaluate(()=>scrollTo({top:0,behavior:'instant'}));
   if(channel==='msedge')await page.screenshot({path:root+'preview-pagination-desktop.png',animations:'disabled'});
   for(const width of [390,320]){
    await page.setViewportSize({width,height:844});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'horizontal overflow '+width);
    if(width===390&&channel==='msedge')await page.screenshot({path:root+'preview-pagination-mobile.png',animations:'disabled'});
   }
   await page.locator('[data-workspace-tab=joined]').click();await count('.workspace-row',0);assert.equal(await page.locator('#workspace-more').isVisible(),false);
   assert.ok(requests.some(u=>u.pathname.endsWith('/activities')&&u.searchParams.get('page')==='3'));
   assert.ok(requests.some(u=>u.pathname.endsWith('/dashboard')&&u.searchParams.get('page')==='3'));
   assert.deepEqual(errors,[]);
   report.push({browser:channel,version:browser.version(),viewports:[1440,390,320],activities:[12,24,25],workspace:[12,24,25],filterResetsPage:true,staleResponseGuard:true,duplicates:false,overflow:false,pageErrors:errors,physicalDevice:false});
  }finally{await browser.close();}
 }
 fs.writeFileSync(root+'validation/browser-pagination.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}
main().catch(e=>{console.error(e);process.exitCode=1;});

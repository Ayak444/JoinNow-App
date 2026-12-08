const {chromium}=require(require.resolve('playwright',{paths:[process.env.JOINNOW_QA_NODE_MODULES||process.cwd()]}));
const assert=require('node:assert/strict');
const fs=require('node:fs');
const root=require('node:path').resolve(__dirname,'..')+'/';
const base='http://127.0.0.1:8000/';
async function main(){
 const results=[];
 for(const channel of ['msedge','chrome']){
  const browser=await chromium.launch({channel,headless:true});let context;
  try{
   context=await browser.newContext({viewport:{width:1440,height:1000},timezoneId:'Asia/Taipei'});
   const login=await context.request.post(base+'api/login',{headers:{'X-JoinNow':'1'},data:{email:'host@joinnow.local',password:'JoinNow2026!'}});assert.equal(login.status(),200,'Demo login failed');
   const totalBefore=(await (await context.request.get(base+'api/activities')).json()).pagination.total;
   const page=await context.newPage(),errors=[],posts=[];
   page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(r.method()==='POST')posts.push(new URL(r.url()).pathname)});
   await page.goto(base);await page.locator('#create').click();await page.locator('#draft-mode').filter({hasText:'Gemini 輔助解析'}).waitFor();
   assert.match(await page.locator('#draft-disclosure').innerText(),/Google Gemini/);
   assert.match(await page.locator('#draft-disclosure').innerText(),/免費方案/);
   const form=page.locator('#activity-form');const originalTitle=await form.locator('[name=title]').inputValue();
   const field=name=>form.locator(`[data-draft-field="${name}"]`);
   const start=new Date(Date.now()+2*86400000).toISOString().slice(0,10)+'T20:00';
   await field('title').fill('週末一起打羽球');
   await field('start').fill(start);
   await field('place_mode').selectOption('venue');
   await field('location').fill('逢甲運動中心');
   await field('capacity').fill('3');
   await field('text').fill('請自備球拍。');
   const pending=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/draft'&&r.request().method()==='POST');
   await page.locator('#draft-parse').click();const response=await pending;assert.equal(response.status(),200);const result=await response.json();assert.equal(result.mode,'gemini','Local fallback is not live acceptance');
   await page.locator('#draft-result .draft-success').filter({hasText:'Gemini 解析'}).waitFor();
   assert.equal(await form.locator('[name=capacity]').inputValue(),'3');assert.equal(await form.locator('[name=category]').inputValue(),'運動健身');assert.equal(await form.locator('[name=location]').inputValue(),'逢甲運動中心');assert.equal(await form.locator('[name=start]').inputValue(),start);
   assert.equal(await form.locator('[type=submit]').isEnabled(),true);assert.equal(await page.locator('#draft-parse').isEnabled(),true);
   await page.locator('.draft-assistant').evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
   if(channel==='msedge')await page.screenshot({path:root+'preview-gemini-desktop.png',animations:'disabled'});
   for(const width of [390,320]){
    await page.setViewportSize({width,height:900});await page.locator('.draft-assistant').evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Document overflow '+width);
    assert.ok(await page.locator('#dialog').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Dialog overflow '+width);
    assert.equal(await form.locator('[name=capacity]').inputValue(),'3');
    if(width===390&&channel==='msedge')await page.screenshot({path:root+'preview-gemini-mobile.png',animations:'disabled'});
   }
   await page.locator('#draft-undo').click();assert.equal(await form.locator('[name=title]').inputValue(),originalTitle);assert.equal(await form.locator('.assisted-field').count(),0);
   const totalAfter=(await (await context.request.get(base+'api/activities')).json()).pagination.total;assert.equal(totalAfter,totalBefore);assert.ok(!posts.includes('/api/activities'));assert.deepEqual(errors,[]);
   results.push({browser:channel,version:browser.version(),mode:result.mode,liveNetwork:true,viewports:[1440,390,320],fieldChecksPassed:true,undoPassed:true,noAutomaticPublish:true,noOverflow:true,pageErrors:errors,physicalDevice:false});
  }finally{
   if(context)await context.request.post(base+'api/logout',{headers:{'X-JoinNow':'1'},data:{}}).catch(()=>{});
   await browser.close();
  }
 }
 fs.writeFileSync(root+'validation/gemini-browser-live.json',JSON.stringify({time:new Date().toISOString(),results},null,2));console.log(JSON.stringify(results));
}
main().catch(e=>{console.error(e);process.exitCode=1;});

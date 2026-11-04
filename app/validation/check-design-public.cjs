process.env.PLAYWRIGHT_BROWSERS_PATH=process.env.PLAYWRIGHT_BROWSERS_PATH||'0';
const {chromium,firefox}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const base='https://joinnow-app.onrender.com',out=path.join(require('node:os').tmpdir(),'joinnow-design-review/public');fs.mkdirSync(out,{recursive:true});
(async()=>{
 const report={url:base,checked_at_utc:new Date().toISOString(),scope:'Deployed public anonymous UI; no response-body or script overrides; invalid-format synthetic mail links only; mutation guard enabled',cases:[],errors:[],blocked_mutations:[]};
 for(const [channel,engine,options] of [['chrome',chromium,{channel:'chrome'}],['msedge',chromium,{channel:'msedge'}],['firefox',firefox,{}]]){
  const browser=await engine.launch({...options,headless:true});
  try{for(const width of [1440,768,390,320]){
   const ctx=await browser.newContext({viewport:{width,height:width===1440?1000:844}}),page=await ctx.newPage();
   page.on('pageerror',e=>report.errors.push(e.message));
   await page.route('**/api/**',route=>{
    const req=route.request(),url=new URL(req.url());
    if(req.method()!=='GET'&&!['/api/email/validate','/api/password-reset/validate'].includes(url.pathname)){report.blocked_mutations.push({method:req.method(),path:url.pathname});return route.abort();}
    return route.continue();
   });
   async function shot(screen){
    await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(350);await page.evaluate(()=>scrollTo(0,0));
    const metrics=await page.evaluate(()=>({viewport_width:innerWidth,overflow:document.documentElement.scrollWidth>innerWidth+1,dialog:document.querySelector('dialog[open]')?.getBoundingClientRect().toJSON(),has_fragment:!!location.hash}));
    assert.equal(metrics.viewport_width,width);assert(!metrics.overflow);if(metrics.dialog)assert(metrics.dialog.x>=0&&metrics.dialog.x+metrics.dialog.width<=width+1);
    if(screen.endsWith('invalid'))assert(!metrics.has_fragment);
    await page.screenshot({path:path.join(out,`${channel}-${width}-${screen}.png`),fullPage:!metrics.dialog});report.cases.push({channel,width,screen,...metrics});
   }
   await page.goto(base,{waitUntil:'domcontentloaded',timeout:90000});await page.locator('#login-button').waitFor({timeout:60000});await page.locator('#cards [data-detail]').first().waitFor({timeout:60000});await shot('explore');
   await page.locator('[data-view=dashboard]').click();await page.locator('.access-layout').waitFor();await shot('anonymous-activity-gate');
   await page.locator('#page-login').click();await page.locator('#auth-reveal').click();assert.equal(await page.locator('#auth-password').getAttribute('type'),'text');await page.locator('#auth-reveal').click();assert.equal(await page.locator('#auth-password').getAttribute('type'),'password');await shot('login');
   await page.locator('#switch-auth').click();await shot('register');await page.locator('#switch-auth').click();await page.locator('#forgot-password').click();await page.locator('#forgot-send:not([disabled])').waitFor({timeout:30000});await shot('forgot');
   for(const [screen,hash] of [['verify-invalid','verify-email'],['change-invalid','confirm-email-change'],['reset-invalid','reset-password']]){
    await page.goto(base+'/#'+hash+'=invalid-design-qa-link',{waitUntil:'domcontentloaded',timeout:60000});await page.waitForFunction(()=>location.hash==='',{},{timeout:60000});await page.locator(screen==='reset-invalid'?'#recovery-again':'#email-link-back').waitFor({timeout:30000});await shot(screen);
   }
   await page.locator('[data-view=notifications]').click();await page.locator('.access-layout').waitFor();await shot('anonymous-notification-gate');
   await ctx.close();
  }}finally{await browser.close();}
 }
 report.ok=report.cases.length===108&&!report.errors.length&&!report.blocked_mutations.length;
 fs.writeFileSync(path.join(out,'design-completion-public.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({ok:report.ok,cases:report.cases.length,errors:report.errors,blocked_mutations:report.blocked_mutations.length}));assert(report.ok);
})().catch(e=>{console.error(e.stack);process.exit(1)});

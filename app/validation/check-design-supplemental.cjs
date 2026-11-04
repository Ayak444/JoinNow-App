process.env.PLAYWRIGHT_BROWSERS_PATH ||= '0';
const {chromium,firefox}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const base='http://127.0.0.1:8013',out=path.join(require('node:os').tmpdir(),'joinnow-design-review');
fs.mkdirSync(out,{recursive:true});
(async()=>{
 const report={auth:[],management:[],errors:[]};
 for(const [channel,engine,options] of [['chrome',chromium,{channel:'chrome'}],['msedge',chromium,{channel:'msedge'}],['firefox',firefox,{}]]){
  const browser=await engine.launch({...options,headless:true});
  try{
   for(const width of [1440,768,390,320]){
    const context=await browser.newContext({viewport:{width,height:width===1440?1000:844}}),page=await context.newPage();page.on('pageerror',e=>report.errors.push(e.message));
    await page.goto(base);await page.locator('#login-button').click();await page.locator('#auth-password').fill('SyntheticOnly123!');await page.locator('#auth-reveal').click();assert.equal(await page.locator('#auth-password').getAttribute('type'),'text');await page.locator('#auth-reveal').click();assert.equal(await page.locator('#auth-password').getAttribute('type'),'password');await page.locator('#auth-password').fill('');
    await page.screenshot({path:path.join(out,`final-auth-login-${channel}-${width}.png`)});await page.locator('#switch-auth').click();assert.equal(await page.locator('#auth-form [name=name]').getAttribute('maxlength'),'40');assert.equal(await page.locator('#auth-password').getAttribute('type'),'password');await page.locator('#auth-reveal').click();assert.equal(await page.locator('#auth-reveal').getAttribute('aria-pressed'),'true');await page.locator('#auth-reveal').click();
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);await page.screenshot({path:path.join(out,`final-auth-register-${channel}-${width}.png`)});report.auth.push({channel,width,reveal_and_mask:true,field_limits:true,no_overflow:true});await context.close();
   }
   const host=await browser.newContext({viewport:{width:320,height:844}}),guest=await browser.newContext({viewport:{width:320,height:844}}),headers={'X-JoinNow':'1'};
   for(const [ctx,email] of [[host,'host@joinnow.local'],[guest,'member@joinnow.local']])assert.equal((await ctx.request.post(base+'/api/login',{headers,data:{email,password:'JoinNow2026!'}})).status(),200);
   const source=(await (await host.request.get(base+'/api/activities')).json()).activities[0];
   async function fixture(label){
    const data=Object.fromEntries(['category','start','end','deadline'].map(k=>[k,source[k]]));Object.assign(data,{title:'管理設計驗收 '+channel+' '+label,description:'本機合成活動',location:'隔離 QA 平台',is_online:true,capacity:4,urgency:'soon'});
    const id=(await (await host.request.post(base+'/api/activities',{headers,data})).json()).id;assert(id);
    assert.equal((await guest.request.post(base+`/api/activities/${id}/apply`,{headers,data:{message:'本機合成申請'}})).status(),200);
    const detail=await (await host.request.get(base+'/api/activities/'+id)).json();return {id,application:detail.applications.find(a=>a.status==='PENDING').id};
   }
   const page=await host.newPage();page.on('pageerror',e=>report.errors.push(e.message));page.on('dialog',async d=>{report.errors.push('Unexpected native '+d.type());await d.dismiss();});
   async function open(page,id){await page.goto(base);await page.locator(`#cards [data-detail="${id}"]`).first().click();await page.locator('#detail-actions').waitFor();}
   const reject=await fixture('reject');await open(page,reject.id);await page.locator('[data-decision=REJECTED]').click();await page.locator('#confirmation-dialog[open]').waitFor();await page.screenshot({path:path.join(out,`final-reject-${channel}-320.png`)});await page.locator('#confirmation-cancel').click();await page.waitForTimeout(80);assert.equal((await (await host.request.get(base+'/api/activities/'+reject.id)).json()).applications[0].status,'PENDING');
   let posts=0;const reviewUrl=url=>url.pathname===`/api/applications/${reject.application}/review`;await page.route(reviewUrl,async route=>{posts++;await new Promise(r=>setTimeout(r,400));await route.continue();});await page.locator('[data-decision=REJECTED]').click();await page.locator('#confirmation-confirm').click();await page.locator('[data-review][aria-busy=true]').waitFor();assert.equal(await page.locator('[data-review][aria-busy=true]').isDisabled(),true);await page.locator('#management').filter({hasText:'已婉拒'}).waitFor();assert.equal(posts,1);await page.unroute(reviewUrl);await page.keyboard.press('Escape');
   const remove=await fixture('remove');await host.request.post(base+`/api/applications/${remove.application}/review`,{headers,data:{decision:'ACCEPTED'}});await open(page,remove.id);await page.locator('[data-remove]').click();await page.locator('#confirmation-dialog[open]').waitFor();await page.locator('#confirmation-cancel').click();await page.waitForTimeout(80);assert.equal((await (await host.request.get(base+'/api/activities/'+remove.id)).json()).confirmed,2);await page.locator('[data-remove]').click();await page.locator('#confirmation-confirm').click();await page.locator('#management').filter({hasText:'已移除'}).waitFor();await page.keyboard.press('Escape');
   const leave=await fixture('leave');await host.request.post(base+`/api/applications/${leave.application}/review`,{headers,data:{decision:'ACCEPTED'}});const g=await guest.newPage();g.on('pageerror',e=>report.errors.push(e.message));await open(g,leave.id);await g.locator('#leave').click();await g.locator('#confirmation-dialog[open]').waitFor();await g.locator('#confirmation-cancel').click();await g.waitForTimeout(80);assert.equal((await (await guest.request.get(base+'/api/activities/'+leave.id)).json()).confirmed,2);await g.locator('#leave').click();await g.locator('#confirmation-confirm').click();await g.locator('#apply-form').waitFor();assert.equal((await (await guest.request.get(base+'/api/activities/'+leave.id)).json()).confirmed,1);
   report.management.push({channel,width:320,reject_cancel_and_commit:true,review_busy_and_single_request:true,remove_cancel_and_commit:true,leave_cancel_and_commit:true});await host.close();await guest.close();
  }finally{await browser.close();}
 }
 report.ok=report.auth.length===12&&report.management.length===3&&!report.errors.length;fs.writeFileSync(path.join(out,'supplemental-qa.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));assert(report.ok);
})().catch(e=>{console.error(e.stack);process.exit(1);});

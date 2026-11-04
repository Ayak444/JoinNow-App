process.env.PLAYWRIGHT_BROWSERS_PATH ||= '0';
const {chromium,firefox}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const base='http://127.0.0.1:8013',out=path.join(require('node:os').tmpdir(),'joinnow-design-review');
fs.mkdirSync(out,{recursive:true});
(async()=>{
 const report={scope:'Isolated local fixtures; no external mail/AI or production writes',cases:[],errors:[]};
 for(const [channel,engine,options] of [['chrome',chromium,{channel:'chrome'}],['msedge',chromium,{channel:'msedge'}],['firefox',firefox,{}]]){
  const browser=await engine.launch({...options,headless:true});
  try{for(const width of [1440,320]){
   const ctx=await browser.newContext({viewport:{width,height:width===1440?1000:844},reducedMotion:'reduce'}),page=await ctx.newPage();
   const headers={'X-JoinNow':'1'},errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',async d=>{errors.push('Unexpected native dialog: '+d.type());await d.dismiss();});
   const logged=await ctx.request.post(base+'/api/login',{headers,data:{email:'host@joinnow.local',password:'JoinNow2026!'}});assert.equal(logged.status(),200);
   let me=await (await ctx.request.get(base+'/api/me')).json();
   await ctx.request.patch(base+'/api/profile',{headers,data:{name:'一個很長但仍然應該完整可讀的活動發起人名稱測試'.repeat(2).slice(0,40),preferences:me.user.preferences}});
   const open=async()=>{await page.goto(base);await page.locator('#profile-button').waitFor();await page.locator('#cards [data-detail]').first().waitFor();};
   const overflow=async()=>assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
   const create=async()=>{await page.locator('[data-view=dashboard]').click();await page.locator('#workspace-create').click();await page.locator('#activity-form').waitFor();};
   await open();await overflow();await create();
   assert.equal(await page.locator('#activity-form .form-section-heading').count(),4);
   assert.equal(await page.locator('#dialog').evaluate(d=>d.scrollTop),0);
   await page.locator('#draft-input').fill('今晚一起打球的構想');await page.keyboard.press('Escape');await page.locator('#confirmation-dialog[open]').waitFor();await page.locator('#confirmation-cancel').click();await page.waitForTimeout(80);assert.equal(await page.locator('#draft-input').inputValue(),'今晚一起打球的構想');await page.locator('#draft-input').fill('');
   await page.locator('#activity-form [name=title]').fill('尚未發布的設計驗收草稿');await page.keyboard.press('Escape');await page.locator('#confirmation-dialog[open]').waitFor();
   assert.equal(await page.locator('#confirmation-cancel').evaluate(el=>el===document.activeElement),true);
   await page.locator('#confirmation-cancel').click();await page.locator('#confirmation-dialog[open]').waitFor({state:'hidden'});await page.waitForTimeout(80);assert.equal(await page.locator('#activity-form [name=title]').inputValue(),'尚未發布的設計驗收草稿');
   await page.keyboard.press('Escape');await page.locator('#confirmation-confirm').click();await page.locator('#dialog[open]').waitFor({state:'hidden'});
   await create();assert.equal(await page.locator('#activity-form [name=title]').inputValue(),'');
   const title=`介面實作驗收 ${channel} ${width} ${Date.now()}`;
   await page.locator('#activity-form [name=title]').fill(title);await page.locator('#activity-form [name=location]').fill('本機隔離線上平台');await page.locator('#activity-form [name=description]').fill('只用於驗證活動表單的本機合成內容。');await page.locator('#activity-form [name=is_online]').check();
   const postUrl=url=>url.pathname==='/api/activities';
   await page.route(postUrl,route=>route.request().method()==='POST'?route.abort():route.continue());
   await page.locator('#activity-form [type=submit]').click();await page.locator('#activity-form .form-error').filter({hasText:'目前無法連線'}).waitFor();assert.equal(await page.locator('#activity-form [name=title]').inputValue(),title);
   await page.unroute(postUrl);
   await page.route(postUrl,async route=>{if(route.request().method()==='POST')await new Promise(r=>setTimeout(r,650));await route.continue();});
   await page.locator('#activity-form [type=submit]').click();await page.locator('#activity-form[aria-busy=true]').waitFor();assert.equal(await page.locator('#activity-form [name=title]').isDisabled(),true);await page.keyboard.press('Escape');assert.equal(await page.locator('#confirmation-dialog[open]').count(),0);
   await page.locator('#edit-activity').waitFor();await page.unroute(postUrl);
   const created=(await (await ctx.request.get(base+'/api/activities?q='+encodeURIComponent(title))).json()).activities;assert.equal(created.length,1);const id=created[0].id;
   await page.locator('#edit-activity').click();await page.keyboard.press('Escape');await page.locator('#dialog[open]').waitFor({state:'hidden'});assert.equal(await page.locator('#confirmation-dialog[open]').count(),0);
   await open();const first=await page.locator('#cards [data-detail]').first().getAttribute('data-detail');
   const detailUrl=url=>url.pathname==='/api/activities/'+first;
   await page.route(detailUrl,async route=>{await new Promise(r=>setTimeout(r,400));await route.continue();});await page.locator('#cards [data-detail]').first().click();await page.locator('.detail-loading').waitFor();await page.keyboard.press('Escape');await page.waitForTimeout(650);assert.equal(await page.locator('#dialog[open]').count(),0);await page.unroute(detailUrl);
   // The newly created activity is the earliest upcoming plan in this fixture.
   await page.locator(`#cards [data-detail="${id}"]`).first().click();await page.locator('#complete').click();await page.locator('#confirmation-dialog[open]').waitFor();await overflow();
   await page.screenshot({path:path.join(out,`confirm-${channel}-${width}.png`)});
   await page.keyboard.press('Escape');assert.equal((await (await ctx.request.get(base+'/api/activities/'+id)).json()).status,'OPEN');
   await page.locator('#complete').click();await page.locator('#confirmation-confirm').click();await page.locator('.dialog-body > .badge.neutral').filter({hasText:'活動完成'}).waitFor();await page.keyboard.press('Escape');
   await page.locator('[data-view=dashboard]').click();await page.locator('#workspace-list').waitFor();await page.locator('[data-view=explore]').click();await page.locator('#cards [data-detail]').first().waitFor();
   const dashUrl=url=>url.pathname==='/api/dashboard';await page.route(dashUrl,route=>route.abort());await page.locator('[data-view=dashboard]').click();await page.locator('#workspace-retry').waitFor();await page.unroute(dashUrl);await page.locator('#workspace-retry').click();await page.locator('#workspace-list').waitFor();
   await ctx.request.patch(base+'/api/notifications/settings',{headers,data:{start_reminders:false,lead_minutes:120,recruitment_reminders:true}});
   await page.locator('[data-view=notifications]').click();await page.locator('#inbox-settings').click();await page.locator('#notification-settings').waitFor();await page.keyboard.press('Escape');await page.locator('#dialog[open]').waitFor({state:'hidden'});
   await page.locator('#inbox-settings').click();await page.locator('#notification-settings [name=start_reminders]').check();await page.keyboard.press('Escape');await page.locator('#confirmation-dialog[open]').waitFor();await page.locator('#confirmation-cancel').click();assert.equal(await page.locator('#notification-settings [name=start_reminders]').isChecked(),true);await page.keyboard.press('Escape');await page.locator('#confirmation-confirm').click();
   await page.locator('#profile-button').click();await page.locator('#profile-settings').waitFor();await overflow();
   const anon=await browser.newContext({viewport:{width,height:844}}),a=await anon.newPage();
   await a.goto(base);await a.locator('#cards [data-detail]').first().waitFor();await a.locator('[data-view=dashboard]').click();await a.locator('.access-layout').waitFor();await a.screenshot({path:path.join(out,`gate-${channel}-${width}.png`)});assert.equal(await a.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
   const meUrl=url=>url.pathname==='/api/me';await a.route(meUrl,route=>route.abort());await a.reload();await a.locator('#state-retry').waitFor();await a.screenshot({path:path.join(out,`connection-error-${channel}-${width}.png`)});await a.unroute(meUrl);await a.locator('#state-retry').click();await a.locator('#cards [data-detail]').first().waitFor();
   await a.route(postUrl,route=>route.abort());await a.reload();await a.locator('#activities-retry').waitFor();await a.unroute(postUrl);await a.locator('#activities-retry').click();await a.locator('#cards [data-detail]').first().waitFor();
   await a.locator('#search-q').fill('完全不存在的設計驗收活動');await a.locator('#search-form').evaluate(form=>form.requestSubmit());await a.locator('#empty-reset').waitFor();await a.locator('#empty-reset').click();await a.locator('#cards [data-detail]').first().waitFor();
   report.cases.push({channel,width,draft_preserved_and_discarded:true,online_unchanged_form_closes:true,error_preserves_form:true,busy_prevents_close_and_duplicate_submit:true,created_exactly_once:true,branded_confirmation_cancel_and_commit:true,late_detail_response_does_not_reopen:true,cached_workspace_failure_retry:true,reminder_dirty_protection:true,long_name_no_overflow:true,anonymous_gate:true,bootstrap_and_search_retry:true,js_errors:errors});report.errors.push(...errors);
   await anon.close();await ctx.close();
  }}finally{await browser.close();}
 }
 report.ok=report.cases.length===6&&!report.errors.length;fs.writeFileSync(path.join(out,'interaction-qa.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));assert(report.ok);
})().catch(e=>{console.error(e.stack);process.exitCode=1;process.exit();});

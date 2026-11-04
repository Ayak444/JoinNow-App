process.env.PLAYWRIGHT_BROWSERS_PATH ||= '0';
const {chromium,firefox}=require('playwright'),fs=require('node:fs'),path=require('node:path');
const base='http://127.0.0.1:8013',out=path.join(require('node:os').tmpdir(),'joinnow-design-review');fs.mkdirSync(out,{recursive:true});
(async()=>{
 const report={scope:'Isolated local fixtures; no real accounts or external providers',screens:[],errors:[]};
 for(const [channel,engine,options] of [['chrome',chromium,{channel:'chrome'}],['msedge',chromium,{channel:'msedge'}],['firefox',firefox,{}]]){
 const browser=await engine.launch({...options,headless:true}),ctx=await browser.newContext(),guest=await browser.newContext();
 const headers={'X-JoinNow':'1'};
 await ctx.request.post(base+'/api/login',{headers,data:{email:'host@joinnow.local',password:'JoinNow2026!'}});
 await guest.request.post(base+'/api/login',{headers,data:{email:'member@joinnow.local',password:'JoinNow2026!'}});
 const activities=(await (await ctx.request.get(base+'/api/activities')).json()).activities;
 await guest.request.post(base+`/api/activities/${activities[0].id}/apply`,{headers,data:{message:'設計驗收用的本機合成申請'}});

 for(const width of [1440,768,390,320]){
  let page=await ctx.newPage();await page.setViewportSize({width,height:width===1440?1000:844});page.on('pageerror',e=>report.errors.push(e.message));
  const shot=async name=>{
   await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(180);await page.evaluate(()=>scrollTo(0,0));
   const m=await page.evaluate(()=>({viewport_width:innerWidth,viewport_height:innerHeight,overflow:document.documentElement.scrollWidth>innerWidth+1,dialog:document.querySelector('dialog[open]')?.getBoundingClientRect().toJSON(),h1:document.querySelector('#main h1')?.textContent,smallControls:[...document.querySelectorAll('button,a,input,select')].filter(el=>{const r=el.getBoundingClientRect();return r.width>0&&r.height>0&&r.height<32}).length}));
   await page.screenshot({path:path.join(out,`final-${channel}-${name}-${width}.png`),fullPage:!(await page.locator('dialog[open]').count())});report.screens.push({channel,name,width,...m});if(m.viewport_width!==width||m.overflow)throw Error('Viewport/overflow: '+channel+' '+name+' '+width);
  };
  await page.goto(base);await page.locator('#cards [data-detail]').first().waitFor();await page.locator('#profile-button').waitFor();await shot('explore');
  await page.locator('#origin-button').click();await page.locator('#origin-form').waitFor();await shot('distance');await page.keyboard.press('Escape');
  await page.locator('#explain-rules').click();await page.locator('.rules-list').waitFor();await shot('recommendation-rules');await page.keyboard.press('Escape');
  await page.locator('#cards [data-detail]').first().click();await page.locator('#edit-activity').waitFor();await shot('detail');
  await page.locator('#edit-activity').click();await page.locator('#activity-form').waitFor();await shot('edit');await page.keyboard.press('Escape');
  await page.locator('[data-view=dashboard]').click();await page.locator('#workspace-create').waitFor();await shot('workspace');
  for(const tab of ['joined','applications','participations']){await page.locator(`[data-workspace-tab="${tab}"]`).click();await page.waitForFunction(()=>document.querySelector('#workspace-list')?.getAttribute('aria-busy')!=='true');await shot('workspace-'+tab);}
  await page.locator('#workspace-create').click();await page.locator('#activity-form').waitFor();await shot('create');await page.keyboard.press('Escape');
  await page.locator('[data-view=notifications]').click();await page.locator('#inbox-settings').waitFor();await shot('inbox');
  await page.locator('#inbox-settings').click();await page.locator('#notification-settings').waitFor();await shot('reminder');await page.keyboard.press('Escape');
  await page.locator('#profile-button').click();await page.locator('#profile-settings').waitFor();await shot('profile');
  await page.locator('#profile-security').click();await page.locator('#security-form').waitFor();await shot('security');
  await page.locator('#security-sessions').click();await page.locator('#sessions-list').waitFor();await shot('sessions');
  await page.locator('#sessions-security').click();await page.locator('#security-form').waitFor();await page.locator('#security-email').click();await page.locator('#email-change-form').waitFor();await shot('email');
  await page.locator('[data-view=explore]').click();await page.locator('#cards [data-detail]').first().waitFor();await page.locator('#search-q').fill('完全不存在的設計盤點活動');await page.locator('#search-form').evaluate(form=>form.requestSubmit());await page.locator('#empty-reset').waitFor();await shot('search-empty');
  const hostPage=page,anonymous=await browser.newContext({viewport:{width,height:width===1440?1000:844}});page=await anonymous.newPage();page.on('pageerror',e=>report.errors.push(e.message));
  await page.goto(base);await page.locator('#login-button').waitFor();await page.locator('[data-view=dashboard]').click();await page.locator('.access-layout').waitFor();await shot('anonymous-gate');
  await page.locator('#page-login').click();await page.locator('#auth-form').waitFor();await shot('login');await page.locator('#switch-auth').click();await shot('register');await page.locator('#switch-auth').click();await page.locator('#forgot-password').click();await page.locator('#forgot-form').waitFor();await shot('forgot');
  for(const [name,hash] of [['verify-invalid','verify-email'],['change-invalid','confirm-email-change'],['reset-invalid','reset-password']]){await page.goto(base+'/#'+hash+'='+'x'.repeat(43));await page.locator(name==='reset-invalid'?'#recovery-again':'#email-link-back').waitFor();await shot(name);}
  await anonymous.close();page=hostPage;await page.close();
 }
 await guest.close();await ctx.close();await browser.close();
 }
 report.ok=!report.errors.length&&!report.screens.some(s=>s.overflow);fs.writeFileSync(path.join(out,'full-matrix.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({screens:report.screens.length,ok:report.ok,channels:[...new Set(report.screens.map(s=>s.channel))],widths:[...new Set(report.screens.map(s=>s.width))],errors:report.errors}));
})().catch(e=>{console.error(e.message);process.exitCode=1});

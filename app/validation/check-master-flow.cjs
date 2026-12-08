const {chromium,firefox,webkit}=require('playwright');
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');

const base=process.env.JOINNOW_QA_URL||'http://127.0.0.1:8014';
const output=process.env.JOINNOW_QA_OUT||path.join(require('node:os').tmpdir(),'joinnow-master-qa');
assert.equal(new URL(base).hostname,'127.0.0.1');
fs.mkdirSync(output,{recursive:true});
const report={started:new Date().toISOString(),channel:process.env.JOINNOW_QA_CHANNEL||'chrome',scenarios:[],failures:[],network:[],errors:[]};
let current='';
const password='JoinNow2026!';
const feedbackOnly=process.env.QA_ONLY_FEEDBACK==='1';
async function call(context,url,method='GET',data,status=200){
  const response=await context.request.fetch(base+'/api'+url,{method,headers:{'X-JoinNow':'1'},data});
  assert.equal(response.status(),status,await response.text());
  return response.json();
}
function track(page) {
  page.on('pageerror',error=>report.errors.push({current,error:error.stack||error.message}));
  page.on('console',msg=>{if(msg.type()==='error')report.errors.push({current,error:msg.text()});});
  page.on('requestfailed',request=>{
    const failure=request.failure();
    const entry={current,url:new URL(request.url()).pathname,error:failure};
    if(['net::ERR_ABORTED','Load request cancelled','NS_BINDING_ABORTED'].includes(failure?.errorText)){
      (report.cancelledRequests??=[]).push(entry);
    }else{
      report.network.push(entry);
    }
  });
  page.on('response',response=>{if(response.status()>=400)report.network.push({current,url:new URL(response.url()).pathname,status:response.status()});});
}
async function screenshot(page,width,name) {
  await page.evaluate(()=>document.fonts.ready);
  const metrics=await page.evaluate(()=>{
    const dialog=document.querySelector('#dialog[open]');
    return {pageOverflow:document.documentElement.scrollWidth>window.innerWidth+1,
      dialogOverflow:!!dialog&&dialog.scrollWidth>dialog.clientWidth+1};
  });
  assert.deepEqual(metrics,{pageOverflow:false,dialogOverflow:false});
  // Playwright injects an inline empty stylesheet for WebKit screenshots. Measure the real page under its production CSP.
  if(report.channel!=='webkit')await page.screenshot({caret:'initial',path:path.join(output,`${width}-${name}.png`)});
  return metrics;
}
const element=(page,name)=>page.locator(`#activity-form [name="${name}"]`);
const close=async page=>{await page.keyboard.press('Escape');await page.locator('#dialog[open]').waitFor({state:'hidden'});};
const dialogTitle=(page,title)=>page.locator('#dialog-title').filter({hasText:title});
const openQuick=async(page,keyboard=false)=>{
  const trigger=page.locator('#hero-create');
  if(keyboard){await trigger.focus();await page.keyboard.press('Enter');}
  else await trigger.click();
  await page.locator('#activity-form').waitFor();
};
async function editSearch(page,title) {
  await page.locator('#search-q').fill(title);
  await page.locator('#search-form [type=submit]').click();
  await page.waitForFunction(()=>document.activeElement.id==='activities-title'&&document.querySelector('#cards')?.getAttribute('aria-busy')===null);
}

(async()=>{
  const engine=report.channel==='firefox'?firefox:report.channel==='webkit'?webkit:chromium;
  const browser=await engine.launch(engine===chromium?{channel:report.channel,headless:true}:{headless:true});
  try{
    const reference=await browser.newContext();
    await call(reference,'/login','POST',{email:'host@joinnow.local',password});
    const hostStorage=await reference.storageState();
    await reference.close();
    if(!feedbackOnly){
      current='shared theme without JavaScript and across authenticated pages';
      await require('./check-shared-theme.cjs')({browser,base,hostStorage,track,report,screenshot});
    }
    for(const width of [1440,768,390,360]){
      current=`viewport ${width}`;
      const context=await browser.newContext({storageState:hostStorage,viewport:{width,height:width===1440?950:844},reducedMotion:'reduce',
        ...(engine===chromium?{permissions:['clipboard-read','clipboard-write']}:{})});
      const page=await context.newPage();
      track(page);
      if(engine===chromium) {
        const cdp=await context.newCDPSession(page);
        await cdp.send('Runtime.enable');
        cdp.on('Runtime.exceptionThrown',({exceptionDetails:d})=>report.errors.push({url:d.url,line:d.lineNumber,column:d.columnNumber,description:d.exception?.description}));
      }
      page.setDefaultTimeout(8000);
      if(feedbackOnly){
        await feedbackFlow(page,context,width);
        await context.close();
        continue;
      }
      await page.goto(base,{waitUntil:'domcontentloaded'});
      await page.locator('#cards .card').first().waitFor();
      await screenshot(page,width,'home');
      const started=Date.now();
      await openQuick(page,width===360);
      assert.equal(await page.locator('#quick-advanced[open]').count(),0);
      assert.equal(await element(page,'capacity').inputValue(),'4');
      assert.equal(await element(page,'approval_required').count(),0);
      assert.equal(await page.locator('#quick-approval-note').innerText(),'名額含你自己 · 報名需主辦人審核');
      await page.locator('#quick-approval-note').filter({hasText:'報名需主辦人審核'}).waitFor();
      if(width===1440||width===390)await screenshot(page,width,'quick-empty');
      const title=`快速揪團驗收 ${width} ${Date.now()} 打羽球`;
      await element(page,'title').fill(title);
      if(width===360)await element(page,'time_pending').check();
      else await page.locator('[data-quick-time=tomorrow]').click();
      const location=width===360?'地點待協調':width===390?'線上活動':'園區交誼廳';
      if(width===360||width===390)await page.locator('.quick-place label').filter({hasText:location}).click();
      else await element(page,'location').fill(location);
      assert.equal(await element(page,'category').inputValue(),'運動健身');
      await page.locator('#quick-time-preview').filter({hasText:width===360?'邀約開放至':'開始時截止'}).waitFor();
      if(width===768){
        await page.locator('#quick-advanced summary').click();
        await element(page,'capacity').fill('1');
        await page.locator('#activity-form [type=submit]').click();
        assert.equal(await element(page,'capacity').evaluate(e=>e.validity.rangeUnderflow),true);
        await element(page,'capacity').fill('6');
        await element(page,'fee_per_person').fill('120');
        await element(page,'description').fill('隔離瀏覽器進階欄位驗收');
      }
      const publication=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/activities'&&r.request().method()==='POST');
      await page.locator('#activity-form [type=submit]').click();
      const published=await (await publication).json();
      await page.locator('.detail-title').filter({hasText:title}).waitFor();
      const robotMs=Date.now()-started;
      const id=published.id;
      const share=page.getByRole('button',{name:'分享活動',exact:true});
      assert.equal(await share.count(),1);
      assert.equal(await page.getByRole('button',{name:'再揪一次',exact:true}).count(),1);
      if(width===360){
        assert.equal(await page.locator('.detail-calendar').count(),0);
      }else{
        const calendar=page.getByRole('link',{name:'加入 Google 行事曆',exact:true});
        assert.equal(await calendar.count(),1);
        assert.equal(await calendar.evaluate(el=>Boolean(el.compareDocumentPosition(document.querySelector('.detail-meta'))&Node.DOCUMENT_POSITION_FOLLOWING)),true);
        const url=new URL(await calendar.getAttribute('href'));
        assert.equal(url.searchParams.get('ctz'),'Asia/Taipei');
        assert.equal(Number(new URL(url.searchParams.get('details')).searchParams.get('activity')),id);
        assert.equal(await page.locator('.detail-calendar #download-calendar').count(),1);
      }
      await share.click();
      assert.equal(Number(new URL(await page.locator('#share-link').inputValue()).searchParams.get('activity')),id);
      if(engine===chromium){
        await page.locator('#share-copy').click();
        const clip=await page.evaluate(()=>navigator.clipboard.readText());
        assert.equal(Number(new URL(clip).searchParams.get('activity')),id);
      }
      await page.locator('#share-back').click();
      await page.locator('.detail-title').filter({hasText:title}).waitFor();
      const saved=await call(context,'/activities/'+id);
      assert.equal(saved.title,title);
      assert.equal(saved.capacity,width===768?6:4);
      assert.equal(Boolean(saved.approval_required),true);
      assert.equal(saved.fee_per_person,width===768?120:null);
      assert.equal(Boolean(saved.is_online),width===390);
      assert.equal(saved.location,location);
      if(width===360)assert.equal(saved.start,'');
      else assert.equal(Date.parse(saved.end)-Date.parse(saved.start),7200000);
      assert.equal((await call(context,'/composition')).draft,null);
      await screenshot(page,width,'published');
      await close(page);
      await editSearch(page,title);
      assert.equal(await page.locator('#cards [data-detail="'+id+'"]').count(),2);
      if(width===768)await page.locator('#cards .card-fee').filter({hasText:'每人 NT$ 120'}).waitFor();
      report.scenarios.push({width,flow:'快速發布、分享、搜尋',actions:width===768?null:width>=768?3:4,robotMs,verified:true});
      if(width===1440)await drill(page,context,id,title,browser);
      if(width===768)await categoryFilter(page,width,title,id);
      if(width===1440||width===360){
        current=`profile settings return ${width}`;
        if(await page.locator('#dialog[open]').count())await close(page);
        await page.locator('#profile-button').click();
        const profile=page.locator('#profile-settings');
        const expectShortcuts=async()=>{
          await profile.waitFor();
          await page.waitForFunction(()=>{
            const shortcuts=document.querySelector('.profile-shortcuts');
            if(!shortcuts||document.activeElement!==shortcuts)return false;
            const bounds=shortcuts.getBoundingClientRect();
            return bounds.top>=0&&bounds.bottom<=innerHeight;
          });
        };
        const pageBack=page.locator('#main [data-profile-back]');
        const dialogBack=page.locator('#dialog [data-profile-back]');
        for(const [shortcut,destination] of [
          ['email','#email-change-form'],['security','#security-form'],
          ['sessions','#sessions-list'],['notifications','.inbox-page'],
        ]){
          current=`profile settings return ${width}: ${shortcut}`;
          let releaseStatus;
          if(shortcut==='email'){
            const pendingStatus=new Promise(resolve=>{releaseStatus=resolve;});
            await page.route('**/api/email/status',async route=>{
              await pendingStatus;
              await route.continue();
            },{times:1});
          }
          try{
            await page.locator(`#profile-${shortcut}`).click();
            await page.locator(destination).waitFor();
            if(shortcut==='security'){
              await page.locator('#security-form [type=submit]').scrollIntoViewIfNeeded();
              assert(await pageBack.evaluate(button=>{
                const bounds=button.getBoundingClientRect();
                return bounds.top>=0&&bounds.bottom<=innerHeight;
              }), 'the return button stays visible when scrolling account security');
            }
            await pageBack.press('Enter');
            await expectShortcuts();
          }finally{releaseStatus?.();}
        }
        for(const shortcut of ['metrics','blocks']){
          await page.locator(`#profile-${shortcut}`).click();
          await dialogBack.click();
          await page.locator('#dialog[open]').waitFor({state:'hidden'});
          await expectShortcuts();
        }
        await page.locator('#profile-reminders').click();
        const reminders=page.locator('#notification-settings');
        const startReminders=reminders.locator('[name=start_reminders]');
        await startReminders.setChecked(!await startReminders.isChecked());
        await dialogBack.click();
        await page.locator('#confirmation-cancel').click();
        assert(await reminders.isVisible());
        await dialogBack.click();
        await page.locator('#confirmation-confirm').click();
        await expectShortcuts();

        current=`profile settings return ${width}: main navigation and nested reminder`;
        await page.locator('[data-view=notifications]').click();
        await page.locator('.inbox-page').waitFor();
        await page.locator('#inbox-settings').click();
        await page.locator('#dialog .dialog-head [data-profile-back]').click();
        await expectShortcuts();

        let releaseInbox;
        const pendingInbox=new Promise(resolve=>{releaseInbox=resolve;});
        await page.route(/\/api\/notifications\?/,async route=>{
          await pendingInbox;
          await route.continue();
        },{times:1});
        try{
          await page.locator('[data-view=notifications]').click();
          await page.locator('.state-page [data-profile-back]').click();
          await expectShortcuts();
        }finally{releaseInbox();}
        report.scenarios.push({width,flow:'帳號設定與通知返回捷徑列，含捲動、載入、通知內提醒與未儲存確認',verified:true});

        current=`account export ${width}`;
        const download=page.waitForEvent('download');
        await page.getByRole('button',{name:'下載我的資料'}).click();
        const file=await download;
        assert.equal(file.suggestedFilename(),'joinnow-my-data.json');
        const exported=JSON.parse(fs.readFileSync(await file.path(),'utf8'));
        assert.equal(exported.profile.email,'host@joinnow.local');
        assert.ok(exported.activities.some(row=>row.id===id));
        assert.equal(Object.hasOwn(exported.profile,'password'),false);
        assert.equal(JSON.stringify(exported).includes('member@joinnow.local'),false);
        await screenshot(page,width,'profile-export');
        report.scenarios.push({width,flow:'從個人設定下載自己的資料',verified:true});
      }
      if(width===1440||width===360)await feedbackFlow(page,context,width);
      await context.close();
    }
    current='guest register and resume';
    const guest=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});
    const page=await guest.newPage();
    track(page);
    page.setDefaultTimeout(8000);
    await page.goto(base);
    await openQuick(page);
    const title='訪客草稿續填 '+Date.now();
    await element(page,'title').fill(title);
    await page.locator('[data-quick-time=tomorrow]').click();
    await element(page,'location').fill('隔離驗收地點');
    await page.locator('#activity-form [type=submit]').click();
    await page.locator('#switch-auth').click();
    await page.locator('#auth-form [name=name]').fill('隔離驗收會員');
    await page.locator('#auth-form [name=email]').fill(`qa-${Date.now()}@example.test`);
    await page.locator('#auth-password').fill(password);
    await page.locator('#auth-confirm-password').fill(password+'x');
    await page.locator('#auth-form [type=submit]').click();
    await page.locator('#auth-form .form-error').filter({hasText:'兩次輸入的密碼不一致'}).waitFor();
    await page.locator('#auth-confirm-password').fill(password);
    await page.locator('#auth-form [type=submit]').click();
    await page.locator('#activity-form').waitFor();
    assert.equal(await element(page,'title').inputValue(),title);
    assert.equal(await element(page,'location').inputValue(),'隔離驗收地點');
    await page.locator('#activity-form [type=submit]').click();
    await page.locator('.detail-title').filter({hasText:title}).waitFor();
    report.scenarios.push({width:390,flow:'訪客起草、註冊、接續、發布',verified:true});
    await guest.close();
    if(!feedbackOnly){
      current='V3 協調、圖片、封鎖、回饋與私人證據';
      await require('./check-coordination.cjs')({browser,base,call,track,report,openQuick,screenshot});
      await require('./check-activity-return.cjs')({browser,hostStorage,touch:engine!==firefox,base,call,track,editSearch,element,password,report,step:name=>{current=name;}});
      current='mobile explore reveal and sticky search';
      await require('./check-explore-reveal.cjs')({browser,base,touch:engine!==firefox,track,report});
      current='mobile departure card and grouped settings';
      await require('./check-departure.cjs')({browser,hostStorage,touch:engine!==firefox,base,call,track,screenshot,password,report});
    }
  }finally{await browser.close();}
})().catch(error=>{report.failures.push({current,error:error.stack});process.exitCode=1;})
.finally(()=>{
  report.finished=new Date().toISOString();
  report.ok=!(report.failures.length||report.network.length||report.errors.length);
  if(!report.ok)process.exitCode=1;
  fs.writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify(report));
});

async function drill(host,hostContext,id,title,browser) {
  current='draft preferences and templates';
  await openQuick(host);
  await host.locator('#quick-defaults').click();
  await dialogTitle(host,'揪團偏好').waitFor();
  await host.locator('#quick-editor [name=locations]').fill('固定附近的運動中心');
  await host.locator('#quick-editor [name=capacity]').fill('5');
  await host.locator('#quick-editor [type=submit]').click();
  await host.locator('#activity-form').waitFor();
  assert.equal(await element(host,'capacity').inputValue(),'5');
  await host.locator('#quick-recent-place').selectOption({label:'固定附近的運動中心'});
  assert.equal(await element(host,'location').inputValue(),'固定附近的運動中心');
  await element(host,'title').fill('保留的私人草稿');
  await host.locator('#quick-draft-status').filter({hasText:'草稿已儲存'}).waitFor();
  await host.reload();
  await openQuick(host);
  assert.equal(await element(host,'title').inputValue(),'保留的私人草稿');
  await host.locator('#quick-clear').click();
  await host.locator('#confirmation-confirm').click();
  await host.waitForFunction(()=>document.querySelector('#activity-form [name=title]')?.value==='');
  assert.equal((await call(hostContext,'/composition')).draft,null);
  await close(host);
  await host.goto(base+'/?activity='+id);
  await host.locator('#quick-save-template').click();
  await host.locator('#quick-editor [name=name]').fill('週末羽球模板');
  await host.locator('#quick-editor [type=submit]').click();
  await host.locator('[data-edit]').click();
  await host.locator('#quick-editor [name=name]').fill('常用羽球模板');
  await host.locator('#quick-editor [type=submit]').click();
  await host.locator('[data-copy-template]').click();
  await host.locator('#quick-editor [type=submit]').click();
  await host.waitForFunction(()=>document.querySelectorAll('[data-use]').length===2);
  await host.locator('article').filter({hasText:'（副本）'}).locator('[data-remove-template]').click();
  await host.locator('#confirmation-confirm').click();
  await host.waitForFunction(()=>document.querySelectorAll('[data-use]').length===1);
  await host.locator('[data-use]').click();
  await host.locator('#activity-form').waitFor();
  assert.equal(await element(host,'start').inputValue(),'');
  assert.equal(await element(host,'title').inputValue(),title);
  await host.locator('#quick-clear').click();
  await host.locator('#confirmation-confirm').click();
  await host.waitForFunction(()=>document.querySelector('#activity-form [name=title]')?.value==='');
  await close(host);
  await host.goto(base+'/?activity='+id);
  await host.locator('#copy-activity').click();
  await host.locator('#activity-form').waitFor();
  assert.equal(await element(host,'start').inputValue(),'');
  assert.equal(await element(host,'location').inputValue(),'園區交誼廳');
  assert.equal(await element(host,'copy_confirmed').isChecked(),false);
  await close(host);
  await openQuick(host);
  await host.locator('#quick-defaults').click();
  await host.locator('#quick-defaults-clear').click();
  await host.locator('#confirmation-confirm').click();
  await host.locator('#activity-form').waitFor();
  await close(host);
  report.scenarios.push({width:1440,flow:'偏好、常用地點、草稿重新整理和清除、模板新增編輯複製刪除套用、再揪',verified:true});

  current='mobile guest search, application, host approval and leave';
  const member=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});
  const page=await member.newPage();
  track(page);
  page.setDefaultTimeout(8000);
  await page.goto(base);
  await editSearch(page,title);
  await page.locator('#cards .title-link').click();
  await page.locator('#detail-next').click();
  await page.locator('#auth-form [name=email]').fill('member@joinnow.local');
  await page.locator('#auth-password').fill(password);
  await page.locator('#auth-form [type=submit]').click();
  await page.locator('#detail-next').filter({hasText:'申請加入'}).click();
  await page.getByText('申請已送出，等待發起人審核。待審申請不占正式名額。').waitFor();
  const pendingActivity=await call(member,'/activities/'+id);
  assert.equal(pendingActivity.confirmed,1);
  assert.equal(pendingActivity.my_participation,null);
  assert.equal(await page.locator('.detail-calendar').count(),0);
  await host.goto(base+'/?activity='+id);
  await host.locator('#host-applications').getByRole('button',{name:'核准',exact:true}).click();
  await host.locator('#host-applications').getByText('申請通過').waitFor();
  await page.goto(base+'/?activity='+id);
  await page.locator('.detail-next-bar').filter({hasText:'已加入活動'}).waitFor();
  assert.equal((await call(member,'/activities/'+id)).confirmed,2);
  await page.locator('.detail-calendar #google-calendar').waitFor();
  await page.getByRole('button',{name:'確認會出席'}).click();
  await page.getByRole('button',{name:'已確認出席 · 取消確認'}).waitFor();
  assert.equal((await call(member,'/activities/'+id)).my_rsvp,true);
  await chatAndCalendar(host,page,id);
  await close(page);
  const nav=page.locator('[data-view=notifications]').filter({visible:true}).first();
  await nav.click();
  await page.locator('#main').getByText(/加入申請已通過/).first().waitFor();
  await page.goto(base+'/?activity='+id);
  await page.locator('#leave').click();
  await page.locator('#confirmation-confirm').click();
  await page.locator('#apply-form').waitFor();
  assert.equal((await call(member,'/activities/'+id)).confirmed,1);
  await close(page);
  await page.locator('[data-view=dashboard]').filter({visible:true}).first().click();
  await page.locator('[data-workspace-tab=participations]').click();
  await page.locator('#workspace-list').getByText('已退出').first().waitFor();
  await screenshot(page,390,'participation-history');
  await reviewCase(host,hostContext,page,member,id,browser);
  await member.close();
  await host.goto(base+'/?activity='+id);
  await host.locator('#edit-activity').click();
  await element(host,'description').fill('主辦人已編輯活動');
  await host.locator('#activity-form [type=submit]').click();
  await host.locator('.detail-section').getByText('主辦人已編輯活動').waitFor();
  await host.locator('#toggle-status').click();
  await host.locator('#toggle-status').filter({hasText:'恢復招募'}).waitFor();
  assert.equal((await call(hostContext,'/activities/'+id)).status,'CLOSED');
  await host.locator('#cancel-activity').click();
  await host.locator('#confirmation-confirm').click();
  await host.locator('.detail-next-bar').filter({hasText:'活動已取消'}).waitFor();
  assert.equal((await call(hostContext,'/activities/'+id)).status,'CANCELLED');
  report.scenarios.push({width:390,flow:'訪客搜尋與詳情、登入、申請加入、主辦核准、通知、退出與參與紀錄；編輯、停止招募與取消活動',verified:true});
}

async function chatAndCalendar(host,member,id) {
  current='chat, announcement and calendar';
  await host.goto(base+'/?activity='+id);
  await host.getByRole('button',{name:'活動聊天室'}).click();
  await host.locator('#activity-chat-form [name=message]').fill('集合點靠園區門口');
  await host.locator('#activity-chat-form [name=announcement]').check();
  await host.locator('#activity-chat-form [type=submit]').click();
  await host.locator('#chat-messages').getByText('集合點靠園區門口').waitFor();
  await host.locator('[data-pin-message]').click();
  await host.locator('#chat-pin').getByText('集合點靠園區門口').waitFor();
  await member.getByRole('button',{name:'活動聊天室'}).click();
  await member.locator('#chat-pin').getByText('集合點靠園區門口').waitFor();
  await member.locator('#activity-chat-form [name=message]').fill('收到，謝謝');
  await member.locator('#activity-chat-form [type=submit]').click();
  await member.locator('#chat-messages').getByText('收到，謝謝').waitFor();
  await screenshot(member,390,'chat');
  await close(member);
  await member.locator('[data-view=dashboard]').filter({visible:true}).first().click();
  await member.locator('#workspace-calendar').click();
  if(!await member.locator('#calendar-entries [data-calendar-open="'+id+'"]').count()){
    await member.locator('#calendar-entries').waitFor();
    await member.waitForFunction(()=>!document.querySelector('#calendar-entries')?.textContent.includes('正在讀取'));
    if(!await member.locator('[data-calendar-open="'+id+'"]').count())await member.locator('#calendar-next-month').click();
  }
  await member.locator('[data-calendar-open="'+id+'"]').waitFor();
  await screenshot(member,390,'calendar');
  await member.locator('[data-calendar-open="'+id+'"]').click();
  await member.locator('.detail-title').waitFor();
  report.scenarios.push({width:390,flow:'活動聊天、公告、置頂與個人活動日曆',verified:true});
}

async function reviewCase(host,hostContext,page,member,id,browser){
  current='report, staff review and appeal';
  await page.waitForLoadState('networkidle');
  await page.goto(base+'/?activity='+id);
  await page.locator('#report-activity').click();
  await page.locator('#case-form [name=kind]').selectOption('misinformation');
  await page.locator('#case-form [name=description]').fill('這是本機的檢舉流程測試');
  await page.locator('#case-form [name=evidence]').fill('只有審查人員可看見的合成證據');
  await page.locator('#case-form [type=submit]').click();
  await page.locator('.case-list').getByText('待審查').waitFor();
  assert.equal((await call(hostContext,'/moderation/mine')).decisions.length,0);
  assert.equal((await call(member,'/moderation/mine')).reports.length,1);
  const admin=await browser.newContext({viewport:{width:1440,height:950},reducedMotion:'reduce'});
  try {
    await call(admin,'/login','POST',{email:'audit-qa@joinnow.local',password});
    const reviewer=await admin.newPage();
    track(reviewer);
    reviewer.setDefaultTimeout(8000);
    await reviewer.goto(base);
    await reviewer.locator('#case-menu').click();
    await reviewer.locator('[data-review-case]').click();
    await reviewer.locator('#case-form [name=decision]').selectOption('ACTIONED');
    await reviewer.locator('#case-form [name=level]').selectOption('2');
    await reviewer.locator('#case-form [name=verified_evidence]').fill('隔離查核結果');
    await reviewer.locator('#case-form [name=reason]').fill('合成案件的暫時限制');
    await screenshot(reviewer,1440,'staff-decision');
    await reviewer.locator('#case-form [type=submit]').click();
    await reviewer.locator('.case-list').getByText(/違規成立/).waitFor();
    await host.goto(base);
    await host.locator('#case-menu').click();
    await host.locator('[data-appeal]').click();
    await host.locator('#case-form [name=note]').fill('提供相反的合成資料');
    await host.locator('#case-form [type=submit]').click();
    await host.locator('.case-list').getByText(/申訴審查中/).waitFor();
    await close(reviewer);
    await reviewer.locator('#case-menu').click();
    await reviewer.locator('[data-review-case]').click();
    await reviewer.locator('#case-form [name=decision]').selectOption('REVOKED');
    await reviewer.locator('#case-form [name=reason]').fill('申訴成立，取消限制');
    await reviewer.locator('#case-form [type=submit]').click();
    await reviewer.locator('.case-list').getByText(/已撤銷處分/).waitFor();
    assert.equal((await call(admin,'/moderation/staff')).audit.length,3);
    report.scenarios.push({width:1440,flow:'出席確認、檢舉、管理員查核、當事人申訴、撤銷與稽核',verified:true});
  } finally {await admin.close();}
}

async function categoryFilter(page,width,title,id) {
  current='search summary, combined filters and reload';
  assert.equal(await page.locator('#advanced-filters[open]').count(),0);
  await page.locator('#search-form [name=category]').selectOption('運動健身');
  await page.locator('#search-form [name=location]').fill('園區交誼廳');
  await editSearch(page,title);
  await page.locator('#filter-summary').filter({hasText:'園區交誼廳'}).waitFor();
  assert.equal(await page.locator('#cards [data-detail="'+id+'"]').count(),2);
  assert.equal(await page.locator('.recommendations').count(),0);
  assert.equal(await page.locator('#activities-more').isVisible(),false);
  await page.reload();
  await page.locator('#filter-summary').filter({hasText:title}).waitFor();
  assert.equal(await page.locator('#search-form [name=category]').inputValue(),'運動健身');
  await page.locator('#reset').click();
  const visitor=await page.context().browser().newPage({viewport:{width,height:844}});
  track(visitor);
  await visitor.goto(base);
  await visitor.locator('#cards .card').first().waitFor();
  assert.equal(await visitor.locator('#search-form').evaluate(form=>{
    return form.nextElementSibling.nextElementSibling.matches('.all-activities');
  }),true);
  await visitor.locator('#sort').selectOption('recommended');
  await visitor.locator('#cards .match-reasons').first().waitFor();
  assert.doesNotMatch(await visitor.locator('#cards').innerText(),/推薦分/);
  await screenshot(visitor,width,'discovery-filters-reset');
  await visitor.close();
  report.scenarios.push({width,flow:'搜尋條件摘要、分類與地點交集、重新整理保留、清除、智慧推薦排序與分頁',verified:true});
}


async function feedbackFlow(page, context, width){
  current='上方發布入口、縣市地標、常用座標、24 小時制與圖卡';
  await page.goto(base);
  await page.locator('#cards .card, #cards .empty').first().waitFor();
  if(await page.locator('#reset').isVisible()){
    await page.locator('#reset').click();
    await page.locator('#cards[aria-busy]').waitFor({state:'detached'});
  }
  const categoryTabs=await page.locator('.tab[data-category]:not([data-category=""])').evaluateAll(tabs=>tabs.map(tab=>{
    const style=getComputedStyle(tab);
    return {fill:style.getPropertyValue('--category-fill').trim(),font:parseFloat(style.fontSize),height:tab.offsetHeight};
  }));
  assert.equal(new Set(categoryTabs.map(tab=>tab.fill)).size,6);
  assert.ok(categoryTabs.every(tab=>tab.fill&&tab.font>=14&&tab.height>=44));
  const labels=await page.locator('#cards .card').evaluateAll(cards=>cards.map(card=>{
    const category=card.querySelector('.activity-category');
    const kind=card.querySelector('.activity-kind');
    return {category:category.textContent, kind:kind.textContent, fill:getComputedStyle(category).backgroundColor,
      art:getComputedStyle(card.querySelector('.card-art')).backgroundColor,
      fontSizes:[category,kind].map(label=>parseFloat(getComputedStyle(label).fontSize)),
      fits:card.scrollWidth<=card.clientWidth+1};
  }));
  assert.ok(labels.some(label=>label.kind==='近期活動'));
  assert.ok(labels.every(label=>label.fill===label.art&&label.fits&&label.fontSizes.every(font=>font>=14)));
  const art=page.locator('#cards .card-art').first();
  await art.scrollIntoViewIfNeeded();
  const iconBox=await art.locator('.category-art').boundingBox();
  await page.mouse.click(iconBox.x+iconBox.width/2,iconBox.y+iconBox.height/2);
  await page.locator('.detail-title').waitFor();
  assert.equal(await page.locator('#dialog .activity-category').textContent(),labels[0].category);
  assert.equal(await page.locator('#dialog .activity-category').evaluate(label=>getComputedStyle(label).backgroundColor),labels[0].fill);
  assert.equal(await page.locator('#dialog .activity-kind').textContent(),labels[0].kind);
  await close(page);
  await page.locator('#hero-partners').click();
  const partnerLabel=await page.locator('#cards:not([aria-busy]) .activity-kind.long').first().evaluate(label=>({
    text:label.textContent,font:parseFloat(getComputedStyle(label).fontSize),
  }));
  assert.equal(partnerLabel.text,'長期夥伴');
  assert.ok(partnerLabel.font>=14,`Long-term partner label measured ${partnerLabel.font}px`);
  await page.locator('#hero-explore').click();
  await page.locator('#cards[aria-busy]').waitFor({state:'detached'});
  await page.locator('#hero-location').click();
  const county=page.locator('#origin-county'), district=page.locator('#origin-district');
  const landmark=page.locator('#place-choice'), latitude=page.locator('#origin-form [name=latitude]');
  const submitOrigin=page.locator('#origin-form [type=submit]');
  const {districts}=await call(context,'/places');
  const taichung=districts.filter(point=>point.county==='臺中市');
  await county.selectOption('臺中市');
  assert.equal(await district.locator('option').count(),30);
  for(const name of ['中區','北區','西區','西屯區']){
    await district.selectOption(name);
    const point=taichung.find(point=>point.district===name);
    assert.equal(Number(await latitude.inputValue()),Number(point.latitude.toFixed(6)));
  }
  assert.deepEqual(await landmark.locator('option').evaluateAll(options=>options.map(option=>option.value)),
    ['','fengchia','centralpark']);
  await landmark.selectOption('fengchia');
  assert.equal(Number(await latitude.inputValue()),24.1795);
  await landmark.selectOption('');
  await page.locator('#origin-status').filter({hasText:'臺中市西屯區'}).waitFor();
  await district.selectOption('和平區');
  assert.equal(await landmark.isDisabled(),true);
  await submitOrigin.click();
  await page.locator('#hero-location').filter({hasText:'臺中市和平區'}).waitFor();
  await page.locator('#hero-location').click();
  assert.equal(await county.inputValue(),'臺中市');
  assert.equal(await district.inputValue(),'和平區');
  await county.selectOption('臺北市');
  assert.equal(await district.inputValue(),'');
  assert.equal(await latitude.inputValue(),'');
  await landmark.selectOption('taipei101');
  assert.equal(await district.inputValue(),'信義區');
  assert.equal(await latitude.inputValue(),'25.0339');
  await context.route('https://tile.openstreetmap.org/**',route=>route.fulfill({
    contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZFlsAAAAASUVORK5CYII=','base64'),
  }));
  await page.locator('#origin-map-panel summary').click();
  await page.locator('#origin-map-panel canvas').click({position:{x:100,y:50}});
  await page.locator('#origin-status').filter({hasText:'地圖圖釘'}).waitFor();
  assert.ok(await page.locator('#origin-form [type=submit]').evaluate(button=>{
    const {top,bottom}=button.getBoundingClientRect();
    const dialog=button.closest('dialog').getBoundingClientRect();
    return top>=dialog.top && bottom<=dialog.bottom+1;
  }));
  await page.locator('#origin-map-panel summary').click();
  const title='驗收常用地點 '+width;
  await page.locator('#origin-label').fill(title);
  await page.locator('#origin-save').click();
  await page.locator('#origin-status').filter({hasText:title}).waitFor();
  await screenshot(page,width,'origin-picker');
  await page.locator('#origin-form [type=submit]').click();
  await page.locator('#hero-location').filter({hasText:title}).waitFor();
  await page.locator('#nav-publish').click();
  await page.locator('#activity-form').waitFor();
  await element(page,'title').fill('24 小時制驗收 '+width);
  const point=(await call(context,'/saved-places')).places.find(place=>place.name===title);
  assert.ok(point);
  await page.locator('#activity-saved-place').selectOption(point.id);
  assert.equal(await element(page,'location').inputValue(),title);
  assert.equal(Number(await element(page,'latitude').inputValue()),point.latitude);
  await page.locator('[data-quick-time=custom]').click();
  const day=new Date(Date.now()+7*86400000).toISOString().slice(0,10);
  await page.locator('#clock-start-date').fill(day);
  await page.locator('#clock-start').fill('2305');
  await page.locator('#clock-end-date').fill(day);
  await page.locator('#clock-end').fill('23:55');
  assert.equal(await element(page,'start').inputValue(),day+'T23:05');
  assert.equal(await element(page,'end').inputValue(),day+'T23:55');
  await page.locator('#clock-end').fill('25:00');
  await page.locator('#activity-form [type=submit]').click();
  await page.locator('#activity-form .form-error').filter({hasText:'24 小時制時間'}).waitFor();
  await page.locator('#clock-end').fill('22:55');
  await page.locator('#activity-form [type=submit]').click();
  await page.locator('#activity-form .form-error').filter({hasText:'結束時間須晚於開始時間'}).waitFor();
  await page.locator('#clock-end').fill('23:55');
  await screenshot(page,width,'24-hour-composer');
  await page.locator('#activity-form [type=submit]').click();
  await page.locator('.detail-title').filter({hasText:'24 小時制驗收 '+width}).waitFor();
  await close(page);
  await page.locator('#profile-button').click();
  await page.locator('#profile-settings').waitFor();
  assert.equal(await page.locator('#profile-settings [name=from],#profile-settings [name=to]').count(),0);
  report.scenarios.push({width,flow:'上方發布入口、圖卡點擊、行政區／地標／圖釘／常用地點、24 小時制、偏好去除時段',verified:true});
}

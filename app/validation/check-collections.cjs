const {chromium,firefox}=require('playwright');
const fs=require('node:fs'), path=require('node:path'), assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const base='http://127.0.0.1:8013';
const out=process.env.JOINNOW_COLLECTION_QA_OUT || path.join(require('node:os').tmpdir(),'joinnow-collection-review');
fs.mkdirSync(out,{recursive:true});
const report={screens:[],checks:[],errors:[]};
const db=process.env.JOINNOW_COLLECTION_DB;
assert.equal(path.basename(db),'design.sqlite3');
assert(path.basename(path.dirname(db)).startsWith('joinnow-design-qa-'));

async function api(context,path,method='GET',data){
  const response=await context.request.fetch(base+'/api'+path,{method,headers:{'X-JoinNow':'1'},data});
  assert.equal(response.status(),200,await response.text());
  return response.json();
}

async function screenshot(page,browser,width,screen){
  await page.evaluate(()=>document.fonts.ready);
  const metrics=await page.evaluate(()=>{
    const dialog=document.querySelector('#dialog[open]');
    return {
      width:innerWidth,
      pageOverflow:document.documentElement.scrollWidth>innerWidth+1,
      dialogOverflow:!!dialog && dialog.scrollWidth>dialog.clientWidth+1
    };
  });
  assert.equal(metrics.width,width);
  assert(!metrics.pageOverflow&&!metrics.dialogOverflow,JSON.stringify({browser,width,screen,metrics}));
  await page.screenshot({path:path.join(out,`${browser}-${width}-${screen}.png`)});
  report.screens.push({browser,width,screen,...metrics});
}

async function run(){
  for(const [name,engine,options] of [
    ['chrome',chromium,{channel:'chrome'}],['msedge',chromium,{channel:'msedge'}],['firefox',firefox,{}]
  ]){
    const browser=await engine.launch({...options,headless:true});
    try{
      const host=await browser.newContext(), member=await browser.newContext({acceptDownloads:true,reducedMotion:'reduce'});
      const credentials=email=>({email,password:'JoinNow2026!'});
      await api(host,'/login','POST',credentials('host@joinnow.local'));
      await api(member,'/login','POST',credentials('member@joinnow.local'));
      const page=await member.newPage();
      page.on('pageerror',error=>report.errors.push({browser:name,message:error.message}));
      for(const width of [1440,768,390,320]){
        await page.setViewportSize({width,height:width===1440?1000:844});
        const label=`${name} ${width} ${Date.now()}`;
        async function activity(kind){
          const start=Date.now()+48*3600e3;
          const a=await api(host,'/activities','POST',{
            title:`行事曆與參與紀錄 ${kind} ${label}`,description:'從森林入口集合，沿步道散步。',category:'戶外探索',
            location:'森林入口・集合點 A',start:new Date(start).toISOString(),end:new Date(start+2*3600e3).toISOString(),
            deadline:new Date(start-3600e3).toISOString(),capacity:3,urgency:'soon'
          });
          await api(member,`/activities/${a.id}/apply`,'POST',{});
          const detail=await api(host,`/activities/${a.id}`);
          await api(host,`/applications/${detail.applications[0].id}/review`,'POST',{decision:'ACCEPTED'});
          return a.id;
        }
        const id=await activity('即將開始'), past=await activity('已結束');
        const openTab=async tab=>{
          const button=page.locator(`[data-workspace-tab="${tab}"]`);
          if(await button.getAttribute('aria-pressed')!=='true') await button.click();
          await page.waitForFunction(tab=>document.querySelector(`[data-workspace-tab="${tab}"]`)?.getAttribute('aria-pressed')==='true'&&!document.querySelector('#workspace-list')?.hasAttribute('aria-busy'),tab);
        };
        await page.goto(base,{waitUntil:'domcontentloaded'});
        await page.locator('#profile-button').waitFor();
        await page.locator('[data-view=dashboard]').click();
        await openTab('joined');
        await page.locator('#workspace-search [name=q]').fill(label);
        await page.locator('#workspace-search').evaluate(form=>form.requestSubmit());
        await page.waitForFunction(()=>!document.querySelector('#workspace-list')?.hasAttribute('aria-busy'));
        const calendar=page.locator(`[data-workspace-calendar="${id}"]`);
        await calendar.scrollIntoViewIfNeeded();
        await screenshot(page,name,width,'joined-calendar');
        const downloading=page.waitForEvent('download');
        await calendar.click();
        const downloaded=await downloading;
        const ics=fs.readFileSync(await downloaded.path(),'utf8').replace(/\r\n /g,'');
        assert.equal(downloaded.suggestedFilename(),`joinnow-${id}.ics`);
        assert(ics.includes('DTSTART;TZID=Asia/Taipei:')&&ics.includes('LOCATION:森林入口・集合點 A'));
        assert(ics.includes(`/?activity=${id}`));
        assert.equal(await page.locator('#dialog[open]').count(),0);
        report.checks.push(`${name}/${width} 直接從清單下載含臺北時間、集合點和連結的 .ics`);
        await page.locator(`h3 [data-workspace-open="${id}"]`).click();
        const detailDownload=page.waitForEvent('download');
        await page.locator('#download-calendar').click();
        await detailDownload;
        await page.locator('.calendar-result').filter({hasText:'已下載 .ics'}).waitFor();
        await screenshot(page,name,width,'calendar-feedback');
        const saved=page.locator('#detail-collection [data-favorite]');
        await saved.click();
        await page.locator('#detail-favorites').click();
        await page.locator('#workspace-list-title').filter({hasText:'我的收藏'}).waitFor();
        const remove=page.locator(`#workspace-list [data-favorite="${id}"]`);
        await remove.scrollIntoViewIfNeeded();
        await screenshot(page,name,width,'favorites');
        await remove.click();
        await remove.waitFor({state:'detached'});
        assert.equal(await page.evaluate(()=>document.activeElement.id),'workspace-list-title');
        assert.deepEqual((await api(member,'/dashboard?tab=favorites')).items,[]);
        await page.locator('#workspace-follows').click();
        const follow=page.locator('[data-follow="戶外探索"]');
        await follow.click();
        await page.locator('.follow-count').filter({hasText:'1 個'}).waitFor();
        assert.deepEqual((await api(member,'/follows')).categories,['戶外探索']);
        await screenshot(page,name,width,'following');
        await follow.click();
        await page.locator('.follow-count').filter({hasText:'0 個'}).waitFor();
        assert.deepEqual((await api(member,'/follows')).categories,[]);
        await page.keyboard.press('Escape');
        report.checks.push(`${name}/${width} 收藏後直達清單、取消後保留焦點，追蹤數與服務端一致`);
        execFileSync(process.env.JOINNOW_QA_PYTHON||(process.platform==='win32'?path.resolve(__dirname,'../../.venv/Scripts/python.exe'):'python3'),['-c',
          'import sqlite3,sys;from datetime import datetime,timedelta,timezone;now=datetime.now(timezone(timedelta(hours=8)));db=sqlite3.connect(sys.argv[1]);db.execute("UPDATE activities SET start=?,end=? WHERE id=?",((now-timedelta(hours=3)).isoformat(),(now-timedelta(hours=1)).isoformat(),int(sys.argv[2])));db.commit()',db,String(past)]);
        await openTab('participations');
        await page.locator('#workspace-search [name=q]').fill(label);
        const attendance=page.locator('#workspace-attendance');
        await attendance.selectOption('UNMARKED');
        await page.waitForFunction(()=>document.querySelector('#workspace-attendance')?.value==='UNMARKED'&&!document.querySelector('#workspace-list')?.hasAttribute('aria-busy'));
        const row=page.locator('.workspace-row').filter({has:page.locator(`[data-workspace-open="${past}"]`)});
        await row.locator('.workspace-attendance').filter({hasText:'待登記'}).waitFor();
        assert.equal(await page.locator(`[data-workspace-open="${id}"]`).count(),0);
        await row.scrollIntoViewIfNeeded();
        await screenshot(page,name,width,'attendance-unmarked');
        const pid=(await api(member,`/activities/${past}`)).my_participation.id;
        await api(host,`/participations/${pid}/attendance`,'POST',{status:'ABSENT'});
        await attendance.selectOption('ABSENT');
        await row.locator('.workspace-attendance').filter({hasText:'未出席'}).waitFor();
        await row.scrollIntoViewIfNeeded();
        await screenshot(page,name,width,'attendance-absent');
        report.checks.push(`${name}/${width} 預定活動與待登記分開，主辦紀錄後才顯示未出席`);
      }
    }finally{await browser.close();}
  }
  assert.deepEqual(report.errors,[]);
  fs.writeFileSync(path.join(out,'acceptance.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify({screens:report.screens.length,checks:report.checks.length,errors:report.errors}));
}
run().catch(error=>{console.error(error.stack);process.exit(1);});

const {chromium,firefox} = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const base = 'http://127.0.0.1:8013';
const out = process.env.JOINNOW_SERIES_QA_OUT || path.join(require('node:os').tmpdir(),'joinnow-series-review');
fs.mkdirSync(out,{recursive:true});
const report={cases:[],checks:[],errors:[]};
const hour=3600000,day=24*hour;
const wall=value=>new Date(value+8*hour).toISOString().slice(0,16);
const taipei=value=>Date.parse(value+'+08:00');

async function verify() {
  for (const [name,engine,options] of [
    ['chrome',chromium,{channel:'chrome'}],['msedge',chromium,{channel:'msedge'}],['firefox',firefox,{}]
  ]) {
    const browser=await engine.launch({...options,headless:true});
    try {
      const host=await browser.newContext({reducedMotion:'reduce'});
      const guest=await browser.newContext({reducedMotion:'reduce'});
      const page=await host.newPage(),visitor=await guest.newPage();
      for(const actor of [page,visitor])actor.on('pageerror',error=>report.errors.push({name,message:error.message}));
      async function api(context,route,method='GET',data) {
        const r=await context.request.fetch(base+'/api'+route,{method,headers:{'X-JoinNow':'1'},data});
        assert.equal(r.status(),200,await r.text());
        return r.json();
      }
      await api(host,'/login','POST',{email:'host@joinnow.local',password:'JoinNow2026!'});
      async function detail(id) {
        return api(host,'/activities/'+id);
      }
      async function open(actor,id) {
        await actor.goto(base+'/?activity='+id,{waitUntil:'domcontentloaded'});
        await actor.locator('.detail-title').waitFor();
      }
      for (const width of [1440,768,390,320]) {
        for(const actor of [page,visitor]) await actor.setViewportSize({width,height:width===1440?1000:844});
        async function shot(actor,state) {
          await actor.evaluate(()=>document.fonts.ready);
          const metrics=await actor.evaluate(()=>{
            const dialog=document.querySelector('#dialog[open]');
            const submit=dialog?.querySelector('.activity-actions [type=submit]');
            return {width:innerWidth,pageOverflow:document.documentElement.scrollWidth>innerWidth+1,
              dialogOverflow:!!dialog&&dialog.scrollWidth>dialog.clientWidth+1,
              clippedSubmit:!!submit&&submit.getBoundingClientRect().bottom>dialog.getBoundingClientRect().bottom+1};
          });
          assert.equal(metrics.width,width);
          assert(!metrics.pageOverflow&&!metrics.dialogOverflow&&!metrics.clippedSubmit,JSON.stringify({name,width,state,metrics}));
          await actor.screenshot({path:path.join(out,`${name}-${width}-${state}.png`)});
          report.cases.push({name,width,state,...metrics});
        }
        const start=Math.ceil((Date.now()+7*day)/60000)*60000;
        const payload={title:`林間散步 ${name} ${width} ${Date.now()}`,description:'在森林入口集合，沿步道散步。',
          category:'戶外探索',location:'森林入口・集合點 A',conditions:'請帶水',latitude:24.1795,longitude:120.6497,
          start:new Date(start).toISOString(),end:new Date(start+4.5*hour).toISOString(),
          deadline:new Date(start-3*day).toISOString(),capacity:7,urgency:'soon'};
        const source=await api(host,'/activities','POST',payload);
        await open(page,source.id);
        await page.locator('#copy-activity').click();
        const form=page.locator('#activity-form');
        const field=name=>form.locator(`[name="${name}"]`);
        const setStart=async value=>{await field('start').fill(wall(value));await field('start').press('Tab');};
        const readTime=async name=>taipei(await field(name).inputValue());
        assert(await field('start').evaluate(el=>!!(el.compareDocumentPosition(el.form.elements.title)&Node.DOCUMENT_POSITION_FOLLOWING)));
        for (const name of ['start','end','deadline']) assert.equal(await field(name).inputValue(),'');
        for (const name of ['title','location','description','conditions','latitude','longitude','capacity']) assert.equal(await field(name).inputValue(),String(payload[name]));
        await shot(page,'copy-time-first');
        const soon=Math.ceil((Date.now()+2*hour)/60000)*60000;
        await setStart(soon);
        assert(await readTime('deadline')>Date.now()&&await readTime('deadline')<=soon);
        const copiedStart=start+2*day;
        await setStart(copiedStart);
        assert.equal(await readTime('end'),copiedStart+4.5*hour);
        assert.equal(await readTime('deadline'),copiedStart-3*day);
        await field('end').fill(wall(copiedStart+5*hour));
        await setStart(copiedStart+hour);
        assert.equal(await readTime('end'),copiedStart+5*hour);
        assert.equal(await readTime('deadline'),copiedStart+hour-3*day);
        await field('title').fill('週末散步 '+payload.title);
        await field('copy_confirmed').check();
        const request=page.waitForResponse(r=>r.url().endsWith('/activities/'+source.id+'/copy')&&r.request().method()==='POST');
        await form.locator('[type=submit]').click();
        const response=await request;assert.equal(response.status(),200,await response.text());
        const copied=await response.json();
        await page.locator('.detail-title').filter({hasText:copied.title}).waitFor();
        assert.equal((await detail(source.id)).title,payload.title);
        assert.equal((await detail(copied.id)).confirmed,1);
        assert.equal((await detail(copied.id)).series,null);
        report.checks.push({name,width,check:'copy preserves content, computes source offsets, preserves manual end and publishes independently'});

        await page.locator('#copy-activity').click();
        await setStart(start+10*day);
        await field('publish_mode').selectOption('series');
        await field('series_interval').selectOption('2');
        const count=name==='chrome'&&width===320?12:3;
        await field('series_count').fill(String(count));
        if(count===12) {
          const originalEnd=await field('end').inputValue();
          await field('end').fill(wall(start+30*day));
          await page.locator('#series-preview').filter({hasText:'單場時間超過場次間隔'}).waitFor();
          assert(await field('series_interval').evaluate(el=>!!el.validationMessage));
          await field('end').fill(originalEnd);
        }
        await page.locator('#series-preview li').last().waitFor();
        assert.equal(await page.locator('#series-preview li').count(),count);
        assert.equal(await form.locator('[type=submit]').innerText(),`發布 ${count} 場`);
        await page.locator('#series-settings').scrollIntoViewIfNeeded();
        await shot(page,'series-preview');
        await field('copy_confirmed').check();
        await form.locator('[type=submit]').click();
        await page.locator('#series-current').filter({hasText:`第 1 / ${count} 場`}).waitFor();
        assert(await page.locator('[data-series-go=""]').first().isDisabled());
        await shot(page,'series-navigation');
        const secondId=Number(await page.locator('[data-series-go]').last().getAttribute('data-series-go'));
        const series=(await detail(secondId)).series;
        assert.equal(series.events.length,count);
        assert.equal(Date.parse(series.events[1].start)-Date.parse(series.events[0].start),14*day);
        await page.getByRole('button',{name:'下一場，第 2 場'}).click();
        await page.locator('#series-current').filter({hasText:'第 2 /'}).waitFor();
        assert.equal(await page.evaluate(()=>document.activeElement.id),'series-current');
        await page.getByRole('button',{name:'上一場，第 1 場'}).click();
        await page.locator('#series-current').filter({hasText:'第 1 /'}).waitFor();
        await page.locator('.series-panel summary').click();
        await page.locator('.series-panel li').last().scrollIntoViewIfNeeded();
        await shot(page,'all-occurrences');
        await page.getByRole('button',{name:`查看第 ${count} 場`}).click();
        await page.locator('#series-current').filter({hasText:`第 ${count} / ${count} 場`}).waitFor();
        assert(await page.locator('[data-series-go=""]').last().isDisabled());
        report.checks.push({name,width,check:'preview count, weekly interval, previous, next, distant selection and boundary controls'});

        const lastId=series.events.at(-1).id,firstId=series.events[0].id;
        await page.locator('#edit-activity').click();
        await page.locator('#dialog-title').filter({hasText:`編輯第 ${count} 場`}).waitFor();
        assert((await page.locator('.edit-scope').innerText()).includes(`第 ${count} / ${count} 場`));
        assert.equal(await field('publish_mode').count(),0);
        await shot(page,'edit-scope');
        const edited='雨天改集合點 '+payload.title;
        await field('location').fill(edited);
        await page.locator('#activity-cancel').click();
        await page.locator('#confirmation-cancel').click();
        assert.equal(await field('location').inputValue(),edited);
        await page.locator('#activity-cancel').click();
        await page.locator('#confirmation-confirm').click();
        await page.locator('#series-current').filter({hasText:`第 ${count} / ${count} 場`}).waitFor();
        assert.equal((await detail(lastId)).location,payload.location);
        await page.locator('#edit-activity').click();
        await field('location').fill(edited);
        await form.locator('[type=submit]').filter({hasText:`儲存第 ${count} 場`}).click();
        await page.locator('.detail-meta').filter({hasText:edited}).waitFor();
        assert.equal((await detail(lastId)).location,edited);
        assert.equal((await detail(firstId)).location,payload.location);
        await open(visitor,lastId);
        assert.equal(await visitor.locator('#edit-activity').count(),0);
        await shot(visitor,'guest-occurrence');
        report.checks.push({name,width,check:'single-occurrence save, dirty edit protection, first occurrence unchanged, visitors cannot edit'});
      }
    } finally { await browser.close(); }
  }
  assert.deepEqual(report.errors,[]);
  fs.writeFileSync(path.join(out,'acceptance.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify({cases:report.cases.length,checks:report.checks.length,errors:report.errors}));
}
verify().catch(error=>{console.error(error.stack);process.exit(1);});

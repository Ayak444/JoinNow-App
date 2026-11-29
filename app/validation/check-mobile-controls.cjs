const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium,webkit,devices}=require('playwright');

(async()=>{
  const url=process.env.JOINNOW_QA_URL;
  assert.equal(new URL(url).hostname,'127.0.0.1');
  const output=process.env.JOINNOW_QA_OUT;
  const results=[];
  for(const [engine,profile,options] of [
    [webkit,'iPhone 13',{}],
    [webkit,'iPad Mini',{}],
    [chromium,'Pixel 7',{channel:'chrome'}],
  ]){
    const browser=await engine.launch(options);
    try{
      const context=await browser.newContext(devices[profile]);
      const response=await context.request.post(url+'/api/login',{
        headers:{'X-JoinNow':'1'},data:{email:'host@joinnow.local',password:'JoinNow2026!'}});
      assert.equal(response.status(),200);
      const page=await context.newPage();
      page.setDefaultTimeout(9000);
      await page.goto(url);
      await page.locator('#hero-create').tap();
      const dialog=page.locator('#dialog');
      const form=dialog.locator('#activity-form');
      await form.locator('[name=title]').fill('觸控模式日期驗收');
      await form.locator('[data-quick-time=custom]').tap();
      const start=form.locator('[name=start]');
      const value=new Date(Date.now()+5*86400000).toISOString().slice(0,10)+'T19:30';
      await form.locator('#clock-start-date').fill(value.slice(0,10));
      await form.locator('#clock-start').fill(value.slice(11));
      await form.locator('[name=location]').fill('手機版驗收地點');
      assert.equal(await start.inputValue(),value);
      await form.locator('#quick-draft-status').filter({hasText:'草稿已儲存'}).waitFor();
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
      await page.reload();
      await page.locator('#hero-create').tap();
      assert.equal(await form.locator('[name=title]').inputValue(),'觸控模式日期驗收');
      assert.equal(await start.inputValue(),value);
      const publication=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/activities'&&r.request().method()==='POST');
      await form.locator('[type=submit]').tap();
      const published=await publication;
      assert.equal(published.status(),200,await published.text());
      await dialog.getByText('活動已發布',{exact:true}).waitFor();
      await dialog.getByRole('button',{name:'關閉視窗'}).tap();
      await dialog.waitFor({state:'hidden'});
      results.push({profile,engine:engine.name(),scope:'Emulated touch profile',status:'PASS'});
    }finally{await browser.close();}
  }
  fs.mkdirSync(output,{recursive:true});
  fs.writeFileSync(path.join(output,'mobile-controls.json'),JSON.stringify(results,null,2));
  console.log(JSON.stringify(results));
})().catch(error=>{console.error(error);process.exitCode=1;});

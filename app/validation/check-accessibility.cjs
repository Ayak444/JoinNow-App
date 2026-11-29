const {chromium}=require('playwright');
const axe=require('axe-core');
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');

(async()=>{
  const base=process.env.JOINNOW_QA_URL;
  assert.equal(new URL(base).hostname,'127.0.0.1');
  const browser=await chromium.launch({channel:process.env.JOINNOW_QA_CHANNEL||'chrome'});
  const evidence=[];
  try{
    for(const width of [1440,390,360]){
      const context=await browser.newContext({viewport:{width,height:860},reducedMotion:'reduce'});
      const page=await context.newPage();
      try{
        const response=await context.request.post(base+'/api/login',{
          headers:{'X-JoinNow':'1'},data:{email:'host@joinnow.local',password:'JoinNow2026!'}});
        assert.equal(response.status(),200);
        await page.goto(base);
        await page.locator('#cards .card').first().waitFor();
        await page.evaluate(axe.source);
        async function check(screen){
          const result=await page.evaluate(async()=>window.axe.run({runOnly:{
            type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}}));
          evidence.push({width,screen,passed:result.passes.map(rule=>rule.id),
            manual:result.incomplete.map(rule=>rule.id),
            violations:result.violations.map(r=>({id:r.id,impact:r.impact,nodes:r.nodes.map(n=>({
              target:n.target,summary:n.failureSummary
            }))}))});
        }
        await check('explore');
        const launcher=page.locator('#hero-create');
        await launcher.focus();
        await page.keyboard.press('Enter');
        await page.locator('#activity-form').waitFor();
        assert.equal(await page.locator('#dialog-title').evaluate(el=>el===document.activeElement),true);
        await check('quick');
        await page.locator('[data-quick-time=custom]').click();
        await check('24-hour activity controls');
        await page.locator('#quick-advanced summary').click();
        await page.locator('[data-add-slot]').click();
        await check('candidate time controls');
        await page.keyboard.press('Escape');
        if(await page.locator('#confirmation-dialog[open]').count())await page.locator('#confirmation-confirm').click();
        await page.locator('#dialog').waitFor({state:'hidden'});
        await page.locator('#hero-location').focus();
        await page.keyboard.press('Enter');
        await page.locator('#origin-form').waitFor();
        await check('location picker');
      }finally{await context.close();}
    }
  }finally{await browser.close();}
  fs.mkdirSync(process.env.JOINNOW_QA_OUT,{recursive:true});
  fs.writeFileSync(path.join(process.env.JOINNOW_QA_OUT,'accessibility.json'),JSON.stringify(evidence,null,2));
  console.log(JSON.stringify(evidence.map(x=>({width:x.width,screen:x.screen,violations:x.violations.map(rule=>rule.id)}))));
  if(evidence.some(x=>x.violations.length))process.exitCode=1;
})().catch(error=>{console.error(error);process.exitCode=1;});

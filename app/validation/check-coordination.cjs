const assert=require('node:assert/strict');
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jLy8AAAAASUVORK5CYII=','base64');

module.exports=async function coordinationFlow({browser,base,call,track,report,openQuick,screenshot}){
  const host=await browser.newContext({viewport:{width:390,height:844}});
  const member=await browser.newContext({viewport:{width:360,height:844}});
  const password='JoinNow2026!';
  try{
    await call(host,'/login','POST',{email:'host@joinnow.local',password});
    await call(member,'/login','POST',{email:'member@joinnow.local',password});
    const page=await host.newPage(),guest=await member.newPage();
    for(const p of [page,guest]){track(p);p.setDefaultTimeout(10000);}
    await page.goto(base);
    await openQuick(page);
    const form=page.locator('#activity-form');
    await form.locator('[name=title]').fill('週末時段投票');
    await form.locator('[name=location]').fill('社區球場');
    await form.locator('#quick-advanced summary').click();
    const add=form.locator('[data-add-slot]');
    for(let i=0;i<2;i++){
      await add.click();
      const day=new Date(Date.now()+(i+3)*86400000).toISOString().slice(0,10);
      await form.locator('[data-start]').nth(i).fill(day+'T18:00');
      await form.locator('[data-finish]').nth(i).fill(day+'T20:00');
    }
    assert.equal(await form.locator('[name=time_pending]').isChecked(),true);
    await form.locator('[data-image-file]').setInputFiles({name:'cover.png',mimeType:'image/png',buffer:png});
    const publication=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/activities'&&r.request().method()==='POST');
    await form.locator('[type=submit]').click();
    const response=await publication;
    assert.equal(response.status(),200,await response.text());
    const {id}=await response.json();
    const url='/activities/'+id;
    await page.locator('img.event-cover').waitFor();
    await page.waitForFunction(()=>document.querySelector('.event-cover')?.naturalWidth>0);
    await guest.goto(base+'/?activity='+id);
    await guest.locator('#apply-form [type=submit]').click();
    await guest.getByRole('button',{name:'查看時段投票'}).click();
    await guest.locator('[data-choice="0"][value=maybe]').click();
    await guest.locator('[data-choice="0"][value=maybe][aria-pressed=true]').waitFor();
    await screenshot(guest,360,'coordination-poll');
    await page.getByRole('button',{name:'查看時段投票'}).click();
    await page.locator('[data-final="0"]').click();
    await page.locator('#confirmation-confirm').click();
    await page.locator('.detail-title').waitFor();
    assert.equal((await call(member,url)).my_rsvp,false);
    await guest.goto(base+'/?activity='+id);
    await guest.getByRole('button',{name:'管理互動對象'}).click();
    await guest.getByRole('button',{name:'封鎖這位使用者'}).click();
    await guest.locator('[data-unblock]').click();
    await guest.getByText('目前沒有已封鎖的使用者。').waitFor();
    assert.equal((await call(member,url)).confirmed,2);
    await page.getByRole('button',{name:'管理活動封面'}).click();
    await page.getByRole('button',{name:'移除封面'}).click();
    await page.getByRole('button',{name:'新增活動封面'}).waitFor();
    report.scenarios.push({width:360,flow:'手機候選時段與封面發布、成員投票、定案、封鎖與解除、移除封面',verified:true});
    await guest.goto(base+'/?activity='+id);
    await guest.locator('#report-activity').click();
    const complaint=guest.locator('#case-form');
    await complaint.locator('[name=kind]').selectOption('harassment');
    await complaint.locator('[name=description]').fill('隔離圖片審查測試');
    await complaint.locator('[data-image-file]').setInputFiles({name:'case.png',mimeType:'image/png',buffer:png});
    await complaint.locator('[type=submit]').click();
    await guest.locator('[data-add-evidence]').first().waitFor();
    const staff=await browser.newContext();
    try{
      await call(staff,'/login','POST',{email:'audit-qa@joinnow.local',password});
      const audit=await staff.newPage();track(audit);await audit.goto(base);
      await audit.locator('#case-menu').click();
      const attachment=audit.locator('[data-open-evidence]').first();
      await attachment.locator('xpath=ancestor::details').locator('summary').click();
      await attachment.click();
      await audit.waitForFunction(()=>document.querySelector('img[alt="案件圖片證據"]')?.naturalWidth>0);
    }finally{await staff.close();}
    const finished=process.env.JOINNOW_QA_FINISHED;
    await guest.goto(base+'/?activity='+finished);
    await guest.getByRole('button',{name:'活動回饋'}).click();
    const feedback=guest.locator('#feedback-form');
    await feedback.locator('[name=experience]').selectOption('mixed');
    await feedback.locator('[name=note]').fill('隔離測試意見');
    await feedback.locator('[type=submit]').click();
    await guest.locator('.detail-title').waitFor();
    assert.equal((await call(member,'/activities/'+finished+'/feedback')).mine.experience,'mixed');
    report.scenarios.push({width:360,flow:'真實檢舉圖片、授權審查與活動後私人回饋',verified:true});
  }finally{await host.close();await member.close();}
};

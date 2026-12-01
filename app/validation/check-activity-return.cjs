const assert=require('node:assert/strict');

module.exports=async function returnAndRemoveFilters({browser,hostStorage,touch,base,call,track,step,editSearch,element,password,report}){
  const width=360;
  const host=await browser.newContext({storageState:hostStorage,viewport:{width,height:740},reducedMotion:'reduce',...(touch?{hasTouch:true,isMobile:true}:{})});
  const member=await browser.newContext();
  const name='返回原位驗收';
  const iso=hours=>new Date(Date.now()+hours*3600000).toISOString();
  const activity={category:'其他',description:name,location:'隔離回程地點',start:iso(144),end:iso(146),deadline:iso(142),capacity:4,urgency:'soon'};
  try{
    step('mobile return fixtures');
    await call(member,'/login','POST',{email:'member@joinnow.local',password});
    for(let n=1;n<=22;n++){
      const {id}=await call(host,'/activities','POST',{...activity,title:`${name} ${n}`});
      await call(member,`/activities/${id}/apply`,'POST',{message:`返回通知 ${n}`});
    }
    const page=await host.newPage();
    await track(page,host);
    page.setDefaultTimeout(8000);
    const activate=element=>touch?element.tap():element.click();
    const activateInPlace=async element=>{
      const box=await element.boundingBox();
      assert(box&&box.y>=0&&box.y+box.height<=page.viewportSize().height);
      if(touch)await page.touchscreen.tap(box.x+box.width/2,box.y+box.height/2);
      else await page.mouse.click(box.x+box.width/2,box.y+box.height/2);
    };
    const scrollAndRecord=async locator=>{
      return locator.evaluate(async el=>{
        el.scrollIntoView({block:'center',behavior:'instant'});
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        return window.scrollY;
      });
    };
    const expectOrigin=async (selector,y,savedY=y)=>{
      await page.locator('#dialog[open]').waitFor({state:'hidden'});
      try{
        await page.waitForFunction(({selector,y})=>!history.state?.joinnowActivityDetail&&document.activeElement===document.querySelector(selector)&&Math.abs(window.scrollY-y)<=1,{selector,y});
      }catch(error){
        const observed=await page.evaluate(selector=>({y:window.scrollY,focused:document.activeElement===document.querySelector(selector),view:document.querySelector('.nav-link.active')?.dataset.view}),selector);
        throw new Error(`Expected return to ${selector} at scroll position ${y} (saved ${savedY}), observed ${JSON.stringify(observed)}`,{cause:error});
      }
    };

    step('mobile search chips remove one active condition');
    await page.goto(base);
    await editSearch(page,name);
    const filterTrigger=page.getByRole('button',{name:'篩選',exact:true});
    const openFilters=()=>activate(filterTrigger);
    const applyFilters=()=>activate(page.getByRole('button',{name:'套用篩選'}));
    await openFilters();
    await page.locator('#search-form [name=category]').selectOption('其他');
    await page.locator('#search-form [name=location]').fill('沒有符合的隔離地點');
    await applyFilters();
    await page.locator('#cards .empty').waitFor();
    const locationChip=page.locator('#filter-summary [data-filter-remove=location]');
    assert(await locationChip.evaluate(button=>button.offsetHeight>=44));
    await activate(locationChip);
    await page.locator('#cards .card').first().waitFor();
    assert.equal(await locationChip.count(),0);
    assert.equal(await page.locator('#search-q').inputValue(),name);
    assert.equal(await page.locator('[name=category]').inputValue(),'其他');
    assert.equal(await page.locator('#search-form [name=location]').inputValue(),'');
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await openFilters();
    await page.locator('#search-form [name=location]').fill('另一個沒有結果的地點');
    await applyFilters();
    await page.locator('#filter-sheet[open]').waitFor({state:'hidden'});
    await activate(page.locator('#cards [data-filter-remove=location]'));
    await page.locator('#cards .card').first().waitFor();
    assert.equal(await locationChip.count(),0);
    assert.equal(await page.locator('#search-q').inputValue(),name);
    await page.reload();
    await page.locator('#cards .card').first().waitFor();
    assert.equal(await locationChip.count(),0);
    assert.equal(await page.locator('#filter-summary [data-filter-remove=category]').count(),1);

    step('mobile activity return preserves loaded result page and focus');
    await activate(page.locator('#activities-more'));
    await page.waitForFunction(()=>document.querySelectorAll('#cards .card').length>12);
    const cards=page.locator('#cards .card');
    const browsingY=await scrollAndRecord(cards.nth(5));
    await activateInPlace(filterTrigger);
    await page.locator('#filter-sheet [name=location]').fill(activity.location);
    await applyFilters();
    await page.waitForFunction(()=>document.querySelector('#filter-summary [data-filter-remove=location]')&&!document.querySelector('#cards[aria-busy]'));
    const observed=await page.evaluate(()=>scrollY);
    assert(Math.abs(observed-browsingY)<=1,JSON.stringify({browsingY,observed}));
    await locationChip.evaluate(el=>{el.parentElement.scrollLeft=el.parentElement.scrollWidth;});
    await activateInPlace(locationChip);
    await page.locator('#cards[aria-busy]').waitFor({state:'detached'});
    assert(Math.abs(await page.evaluate(()=>window.scrollY)-browsingY)<=1);
    await activate(page.locator('#activities-more'));
    await page.waitForFunction(()=>document.querySelectorAll('#cards .card').length>12);
    const loaded=await cards.count();
    const id=await cards.last().getAttribute('data-card-detail');
    const triggerSelector=`#cards .title-link[data-detail="${id}"]`;
    const trigger=page.locator(triggerSelector);
    const listY=await scrollAndRecord(trigger);
    await page.evaluate(()=>{
      const dialog=document.querySelector('#dialog');
      const record=[];
      const animate=dialog.animate.bind(dialog);
      dialog.animate=(frames,options)=>{
        const backdrop=getComputedStyle(dialog,'::backdrop');
        record.push({frames,options,backdrop:backdrop.animationName,backdropDuration:backdrop.animationDuration});
        return animate(frames,options);
      };
      window.activityMotionRecord=record;
    });
    await activateInPlace(trigger);
    await page.locator('.detail-title').waitFor();
    const savedY=await page.evaluate(()=>history.state?.joinnowActivityDetail?.y);
    await page.goBack();
    await expectOrigin(triggerSelector,listY,savedY);
    assert.equal(await cards.count(),loaded);
    assert.equal(await page.locator('#search-q').inputValue(),name);
    await page.goForward();
    await page.locator('.detail-title').waitFor();
    await activate(page.getByRole('button',{name:'返回活動列表'}));
    await expectOrigin(triggerSelector,listY);
    assert.equal(await cards.count(),loaded);
    const reduced=await page.evaluate(()=>window.activityMotionRecord.splice(0));
    assert.equal(reduced.length,4);
    for(const {frames,options,backdrop,backdropDuration} of reduced){
      assert(frames.every(frame=>!('transform' in frame)),JSON.stringify(frames));
      assert.notEqual(Number(frames[0].opacity),Number(frames[1].opacity));
      assert(options.duration>0);
      assert.match(backdrop,/^activity-backdrop-(in|out)$/);
      assert.equal(backdropDuration,'0.12s');
    }

    step('mobile activity opens from its card and closes to the same card');
    await page.emulateMedia({reducedMotion:'no-preference'});
    await activateInPlace(trigger);
    await page.locator('.detail-title').waitFor();
    await activate(page.getByRole('button',{name:'返回活動列表'}));
    await expectOrigin(triggerSelector,listY);
    const [opening,closing]=await page.evaluate(()=>window.activityMotionRecord.splice(0));
    assert.match(opening.frames[0].transform,/^translate\(.+\) scale\(/);
    assert.equal(opening.frames[1].transform,'none');
    assert.match(closing.frames[1].transform,/^translate\(.+\) scale\(/);
    assert.equal(await cards.count(),loaded);
    assert.equal(await page.locator('#search-q').inputValue(),name);
    assert.equal(await page.locator('#dialog[data-activity-motion]').count(),0);
    await page.emulateMedia({reducedMotion:'reduce'});

    step('mobile browser back protects unsaved activity edits');
    await activateInPlace(trigger);
    await activate(page.locator('#edit-activity'));
    const description=element(page,'description');
    await description.fill('不儲存的手機驗收修改');
    await page.goBack();
    await activate(page.locator('#confirmation-cancel'));
    assert.equal(await description.inputValue(),'不儲存的手機驗收修改');
    await page.waitForFunction(()=>Boolean(history.state?.joinnowActivityDetail));
    await page.goBack();
    await activate(page.locator('#confirmation-confirm'));
    await expectOrigin(triggerSelector,listY);

    step('mobile notification return preserves older loaded messages');
    await activate(page.locator('[data-view=notifications]'));
    await activate(page.locator('[data-inbox-kind=application]'));
    await page.waitForFunction(()=>document.querySelector('[data-inbox-kind=application]')?.getAttribute('aria-pressed')==='true');
    await activate(page.locator('#inbox-more'));
    await page.waitForFunction(()=>document.querySelectorAll('#inbox-list .notice').length>20);
    const notices=page.locator('#inbox-list .notice');
    const shown=await notices.count();
    const older=notices.nth(20).locator('[data-notice-open]');
    const noticeId=await older.getAttribute('data-notice-open');
    const noticeSelector=`#inbox-list [data-notice-open="${noticeId}"]`;
    const noticeY=await scrollAndRecord(older);
    await activateInPlace(older);
    await page.locator('.detail-title').waitFor();
    await page.locator(`${noticeSelector}[data-unread="0"]`).waitFor({state:'attached'});
    await activate(page.getByRole('button',{name:'返回通知中心'}));
    await expectOrigin(noticeSelector,noticeY);
    assert.equal(await notices.count(),shown);
    assert.equal(await page.locator('[data-inbox-kind=application]').getAttribute('aria-pressed'),'true');
    report.scenarios.push({width,flow:'手機篩選、活動卡開合與減少動態效果、返回原位、通知保留載入頁數',touch,verified:true});
  }finally{await member.close();await host.close();}
}

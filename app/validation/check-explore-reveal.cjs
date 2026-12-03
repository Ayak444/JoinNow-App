const assert=require('node:assert/strict');

module.exports=async function checkExploreReveal({browser,base,touch,track,report}){
  const width=320;
  for(const reducedMotion of ['no-preference','reduce']){
    const context=await browser.newContext({viewport:{width,height:620},reducedMotion,...(touch?{isMobile:true,hasTouch:true}:{})});
    try{
      const page=await context.newPage();
      await track(page,context);
      const activate=target=>touch?target.tap():target.click();
      await page.goto(base);
      const title=page.locator('.hero h1');
      await title.waitFor();
      assert.equal(await title.evaluate(el=>getComputedStyle(el).animationName),reducedMotion==='reduce'?'none':'explore-reveal');
      const featured=page.locator('[data-featured-open]');
      await featured.waitFor();
      const activityTitle=await featured.locator('strong').textContent();
      await featured.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
      const spotlight=page.locator('#hero-featured');
      if(reducedMotion==='no-preference')await page.locator('#hero-featured.is-revealed').waitFor();
      assert.equal(await spotlight.evaluate(el=>getComputedStyle(el).animationName),reducedMotion==='reduce'?'none':'explore-reveal');
      await spotlight.evaluate(el=>Promise.all(el.getAnimations().map(animation=>animation.finished)));
      const initialY=await featured.evaluate(async button=>{
        button.scrollIntoView({block:'center',behavior:'instant'});
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        return window.scrollY;
      });
      const box=await featured.boundingBox();
      assert(box&&box.y>=0&&box.y+box.height<=620);
      if(touch)await page.touchscreen.tap(box.x+box.width/2,box.y+box.height/2);
      else await page.mouse.click(box.x+box.width/2,box.y+box.height/2);
      await page.locator('.detail-title').waitFor();
      assert.equal(await page.locator('.detail-title').textContent(),activityTitle);
      await activate(page.getByRole('button',{name:'返回活動列表'}));
      await page.waitForFunction(y=>!history.state?.joinnowActivityDetail&&document.activeElement?.hasAttribute('data-featured-open')&&Math.abs(window.scrollY-y)<=1,initialY,{timeout:6000});

      const dock=page.locator('.search-dock');
      await activate(page.locator('#hero-explore'));
      try{
        await page.waitForFunction(()=>{
          const bar=document.querySelector('.search-dock.is-docked');
          const heading=document.querySelector('#activities-title');
          return bar&&Math.abs(bar.getBoundingClientRect().top)<=1&&heading.getBoundingClientRect().top>=bar.getBoundingClientRect().top+54;
        },undefined,{timeout:6000});
      }catch(error){
        const observed=await page.evaluate(()=>({scrollY,dock:document.querySelector('.search-dock').className,
          dockTop:document.querySelector('.search-dock').getBoundingClientRect().top,
          heroBottom:document.querySelector('.hero').getBoundingClientRect().bottom,
          headingTop:document.querySelector('#activities-title').getBoundingClientRect().top}));
        throw new Error(`Expected visible results below the dock (${reducedMotion}), observed ${JSON.stringify(observed)}`,{cause:error});
      }
      assert.equal(await dock.evaluate(el=>getComputedStyle(el).position),'sticky');
      assert.equal(await dock.evaluate(el=>getComputedStyle(el.querySelector('.search-row'),'::before').transitionDuration.split(',')[0]),reducedMotion==='reduce'?'0s':'0.2s');
      assert.equal(await page.getByRole('search',{name:'搜尋與篩選活動'}).count(),1);
      const query=page.locator('#search-q');
      const term='找不到的揭幕測試活動';
      await query.fill(term);
      const search=page.waitForResponse(response=>{
        const url=new URL(response.url());
        return url.pathname==='/api/activities'&&url.searchParams.get('q')===term;
      });
      await activate(page.getByRole('button',{name:'搜尋活動',exact:true}));
      assert.equal((await search).status(),200);
      await page.locator('#cards[aria-busy]').waitFor({state:'detached'});
      await page.locator('#cards .empty').waitFor();
      assert.equal(await query.inputValue(),term);
      await page.waitForFunction(()=>document.activeElement?.id==='activities-title');
      const reset=page.getByRole('button',{name:'清除篩選，重新探索'});
      await reset.waitFor();
      const contrast=await reset.evaluate(button=>{
        const style=getComputedStyle(button);
        const canvas=document.createElement('canvas');
        const pixels=canvas.getContext('2d');
        const luminance=color=>{
          pixels.fillStyle=color;
          pixels.fillRect(0,0,1,1);
          const channels=[...pixels.getImageData(0,0,1,1).data].slice(0,3).map(value=>{
            const channel=value/255;
            return channel<=0.04045?channel/12.92:((channel+0.055)/1.055)**2.4;
          });
          return channels[0]*0.2126+channels[1]*0.7152+channels[2]*0.0722;
        };
        const foreground=luminance(style.color);
        const background=luminance(style.backgroundColor);
        return (Math.max(foreground,background)+0.05)/(Math.min(foreground,background)+0.05);
      });
      assert.ok(contrast>=4.5,`Empty-state reset button text contrast: ${contrast.toFixed(2)}:1`);
      const trigger=page.getByRole('button',{name:'篩選',exact:true});
      const sheet=page.getByRole('dialog',{name:'篩選活動'});
      await page.evaluate(()=>{
        const hero=document.querySelector('.hero');
        window.scrollTo({top:hero.getBoundingClientRect().bottom+scrollY+12,behavior:'instant'});
      });
      await page.locator('.search-dock.is-docked').waitFor();
      const browsingY=await page.evaluate(()=>window.scrollY);
      const triggerBox=await trigger.boundingBox();
      assert(triggerBox&&triggerBox.y>=0&&triggerBox.y+triggerBox.height<620);
      if(touch)await page.touchscreen.tap(triggerBox.x+triggerBox.width/2,triggerBox.y+triggerBox.height/2);
      else await page.mouse.click(triggerBox.x+triggerBox.width/2,triggerBox.y+triggerBox.height/2);
      await sheet.waitFor();
      assert.equal(await sheet.evaluate(el=>getComputedStyle(el).animationName),reducedMotion==='reduce'?'none':'filter-sheet-in');
      await activate(sheet.locator('#advanced-filters summary'));
      await activate(sheet.locator('#origin-button'));
      const picker=page.locator('#origin-form');
      await picker.locator('#origin-county').selectOption('臺中市');
      await picker.locator('#origin-district').selectOption('西區');
      assert.deepEqual(await picker.locator('#place-choice option').evaluateAll(options=>options.map(option=>option.value)),['','calligraphy']);
      assert.ok(await picker.evaluate(form=>{
        const body=form.querySelector('.origin-body');
        const dialog=form.closest('dialog');
        const actions=form.querySelector('.origin-actions').getBoundingClientRect();
        return body.scrollWidth<=body.clientWidth+1&&actions.bottom<=dialog.getBoundingClientRect().bottom+1;
      }));
      await activate(picker.getByRole('button',{name:'以這裡為起點'}));
      await picker.waitFor({state:'hidden'});
      await sheet.locator('#origin-name').filter({hasText:'臺中市西區'}).waitFor();
      await sheet.locator('[name=location]').fill('未套用的地點');
      assert.equal(await page.locator('#filter-summary [data-filter-remove=location]').count(),0);
      await activate(sheet.getByRole('button',{name:'取消'}));
      await sheet.waitFor({state:'hidden'});
      assert.equal(await page.evaluate(()=>localStorage.getItem('joinnow:recent-origins:guest')),null);
      try{
        await page.waitForFunction(y=>document.activeElement?.classList.contains('search-filters-link')&&Math.abs(scrollY-y)<=1,browsingY,{timeout:4000});
      }catch(error){
        const observed=await page.evaluate(()=>({scrollY,focus:document.activeElement?.outerHTML.slice(0,130)}));
        throw new Error(`Filter cancel must return to ${browsingY}, observed ${JSON.stringify(observed)}`,{cause:error});
      }
      await activate(trigger);
      await sheet.waitFor();
      assert.equal(await sheet.locator('[name=location]').inputValue(),'');
      assert.ok(!(await sheet.locator('#origin-name').textContent()).includes('臺中市西區'));
      await sheet.locator('[name=location]').fill('面板篩選驗收地點');
      await activate(sheet.locator('.saved-searches summary'));
      await sheet.getByLabel('搜尋名稱').fill('週末羽球');
      await activate(sheet.getByRole('button',{name:'儲存這組條件'}));
      await sheet.getByRole('button',{name:'週末羽球',exact:true}).waitFor();
      const apply=page.waitForResponse(response=>new URL(response.url()).searchParams.get('location')==='面板篩選驗收地點');
      await activate(sheet.getByRole('button',{name:'套用篩選'}));
      assert.equal((await apply).status(),200);
      await sheet.waitFor({state:'hidden'});
      await page.locator('#cards[aria-busy]').waitFor({state:'detached'});
      const chip=page.locator('.search-dock [data-filter-remove=location]');
      await chip.waitFor();
      await activate(chip);
      await chip.waitFor({state:'detached'});
      assert.equal(await page.locator('[data-filter-remove=q]').count(),1);
      await page.reload();
      await page.locator('#cards .empty').waitFor();
      await activate(trigger);
      await activate(sheet.locator('.saved-searches summary'));
      await activate(sheet.getByRole('button',{name:'週末羽球',exact:true}));
      await sheet.waitFor({state:'hidden'});
      await chip.waitFor();
      assert.equal(await query.inputValue(),term);
      await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
      await page.locator('.search-dock.is-docked').waitFor({state:'detached'});
      const heroLocation=page.locator('#hero-location');
      const recent=page.locator('#origin-recent-list button');
      for(const district of ['西區','北區','西屯區','中區']){
        await activate(heroLocation);
        await picker.locator('#origin-county').selectOption('臺中市');
        await picker.locator('#origin-district').selectOption(district);
        await activate(picker.getByRole('button',{name:'以這裡為起點'}));
        await heroLocation.filter({hasText:'臺中市'+district}).waitFor();
      }
      await page.reload();
      await activate(heroLocation);
      assert.deepEqual(await recent.allTextContents(),['臺中市中區','臺中市西屯區','臺中市北區']);
      await activate(recent.filter({hasText:'西屯區'}));
      await heroLocation.filter({hasText:'臺中市西屯區'}).waitFor();
      await activate(heroLocation);
      assert.deepEqual(await recent.allTextContents(),['臺中市西屯區','臺中市中區','臺中市北區']);
      await picker.locator('#origin-manual summary').click();
      await picker.locator('[name=latitude]').fill('24.123456');
      await picker.locator('[name=longitude]').fill('120.654321');
      await activate(picker.getByRole('button',{name:'以這裡為起點'}));
      await heroLocation.filter({hasText:'自訂探索起點'}).waitFor();
      await activate(heroLocation);
      assert.deepEqual(await recent.allTextContents(),['臺中市西屯區','臺中市中區','臺中市北區']);
      await activate(picker.getByRole('button',{name:'清除紀錄'}));
      await picker.locator('#origin-recent').waitFor({state:'hidden'});
      assert.equal(await page.evaluate(()=>localStorage.getItem('joinnow:recent-origins:guest')),null);
      await activate(page.getByRole('button',{name:'關閉視窗'}));
      if(reducedMotion==='no-preference'){
        await activate(page.locator('#display-settings'));
        await activate(page.getByRole('checkbox',{name:'減少動畫'}));
        await activate(page.getByRole('button',{name:'關閉視窗'}));
        await page.reload();
        await title.waitFor();
        assert.equal(await title.evaluate(el=>getComputedStyle(el).animationName),'none');
        assert.equal(await page.locator('.board-progress').isVisible(),false);
        await activate(page.locator('#display-settings'));
        assert.equal(await page.getByRole('checkbox',{name:'減少動畫'}).isChecked(),true);
        await activate(page.getByRole('button',{name:'關閉視窗'}));
      }
      const widths=await page.evaluate(()=>({document:document.documentElement.scrollWidth,viewport:document.documentElement.clientWidth}));
      if(widths.document>widths.viewport+1){
        const overflow=await page.evaluate(()=>[...document.querySelectorAll('body *')].flatMap(el=>{
          const {right}=el.getBoundingClientRect();
          return right>document.documentElement.clientWidth+1?[[el.tagName,el.id,typeof el.className==='string'?el.className:'',Math.round(right)]]:[];
        }).slice(0,18));
        assert.fail(JSON.stringify({widths,overflow}));
      }
      report.scenarios.push({width,flow:'探索揭幕、手機篩選與最近使用起點',reducedMotion,touch,verified:true});
    }finally{await context.close();}
  }
};

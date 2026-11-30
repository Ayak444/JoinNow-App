const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');

module.exports=async function checkDeparture({browser,base,call,track,report,hostStorage,password,touch,screenshot}){
  const width=320;
  const settings={viewport:{width,height:740},reducedMotion:'reduce',...(touch?{isMobile:true,hasTouch:true}:{})};
  const host=await browser.newContext({...settings,storageState:hostStorage});
  const member=await browser.newContext(settings);
  const activate=locator=>touch?locator.tap():locator.click();
  const iso=minutes=>new Date(Date.now()+minutes*60000).toISOString();
  const activity={category:'其他',description:'隔離測試出發資訊',location:'台中車站一樓大廳',start:iso(30),end:iso(90),deadline:iso(20),capacity:4,urgency:'soon'};
  const announcement='集合改到東入口。'+'如有需要請聯絡發起人。'.repeat(16)+'認白色告示牌。';
  const chat=(context,id,kind,message)=>call(context,`/activities/${id}/chat`,'POST',{kind,message,request_id:randomUUID()});
  const close=page=>activate(page.getByRole('button',{name:'關閉視窗'}));
  try{
    await call(member,'/login','POST',{email:'member@joinnow.local',password});
    const physical=await call(host,'/activities','POST',{...activity,title:'出發資訊實體驗收',latitude:24.1368,longitude:120.685});
    const online=await call(host,'/activities','POST',{...activity,title:'出發資訊線上驗收',location:'線上會議',is_online:true});
    for(const event of [physical,online]){
      await call(member,`/activities/${event.id}/apply`,'POST',{message:'出發資訊驗收'});
      const {items}=await call(member,'/dashboard?tab=applications');
      const application=items.find(item=>item.activity_id===event.id);
      await call(host,`/applications/${application.id}/review`,'POST',{decision:'ACCEPTED'});
    }
    await chat(host,physical.id,'announcement','舊集合點');
    await chat(host,physical.id,'announcement',announcement);
    await chat(member,physical.id,'chat','較新的普通聊天');

    const page=await member.newPage();
    await track(page,member);
    await page.goto(base,{waitUntil:'domcontentloaded'});
    await page.locator('#profile-button').waitFor();
    await activate(page.locator('[data-view=dashboard]'));
    await activate(page.locator('[data-workspace-tab=joined]'));
    const card=page.locator(`[data-workspace-departure="${physical.id}"]`);
    await card.waitFor();
    assert.match(await card.innerText(),/出發資訊[\s\S]*台中車站一樓大廳[\s\S]*集合改到東入口/);
    assert.doesNotMatch(await card.innerText(),/舊集合點|較新的普通聊天/);
    assert.equal(await card.locator('.departure-facts time').count(),2);
    await activate(card.locator('summary'));
    await card.getByText('認白色告示牌。',{exact:false}).waitFor();
    await activate(card.locator('summary'));
    const map=card.getByRole('link',{name:'開啟地圖'});
    const target=new URL(await map.getAttribute('href'));
    assert.equal(target.origin,'https://www.google.com');
    assert.equal(target.searchParams.get('query'),'24.1368,120.685');
    await member.route('https://www.google.com/maps/search/**',route=>route.fulfill({body:'Map destination'}));
    const opened=member.waitForEvent('page');
    await activate(map);
    const mapPage=await opened;
    await mapPage.waitForURL(target.toString());
    await mapPage.close();
    assert.equal(await page.locator(`[data-workspace-departure="${online.id}"]`).getByRole('link',{name:'開啟地圖'}).count(),0);
    const ticket=card.getByRole('button',{name:'我的報到碼'});
    const height=await ticket.evaluate(button=>button.offsetHeight);
    assert(height>=44);
    assert.equal(height,await map.evaluate(link=>link.offsetHeight));
    await activate(ticket);
    await page.locator('#ticket-code').waitFor();
    await close(page);
    await screenshot(page,width,'departure-card');
    await activate(page.locator('[data-workspace-summary=upcoming]'));
    await page.locator('[data-workspace-tab=participations][aria-pressed=true]').waitFor();
    await card.getByRole('button',{name:'我的報到碼'}).waitFor();

    await activate(page.locator('#profile-button'));
    const groups=page.locator('.profile-shortcuts [role=group]');
    await groups.first().waitFor();
    assert.equal(await groups.count(),3);
    assert.deepEqual(await groups.locator('h2').allTextContents(),['帳號與登入','通知與提醒','隱私與資料']);
    for(const [group,selector,destination] of [[0,'#profile-email','.email-page'],[1,'#profile-notifications','.inbox-page']]){
      await activate(groups.nth(group).locator(selector));
      await page.locator(destination).waitFor();
      await activate(page.locator('#main [data-profile-back]'));
      await groups.first().waitFor();
    }
    await activate(groups.nth(2).locator('#profile-metrics'));
    await page.locator('#metrics-form').waitFor();
    await activate(page.locator('#dialog [data-profile-back]'));
    await groups.first().waitFor();
    await screenshot(page,width,'grouped-profile-shortcuts');
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));

    const hostPage=await host.newPage();
    await track(hostPage,host);
    await hostPage.goto(base,{waitUntil:'domcontentloaded'});
    await hostPage.locator('#profile-button').waitFor();
    await activate(hostPage.locator('[data-view=dashboard]'));
    await activate(hostPage.locator('[data-workspace-tab=hosted]'));
    const scanner=hostPage.locator(`[data-workspace-departure="${physical.id}"]`).getByRole('button',{name:'報到工作台'});
    await activate(scanner);
    await hostPage.locator('#scanner-form').waitFor({state:'attached'});
    report.scenarios.push({width,flow:'手機出發資訊、地圖、公告、私人報到碼、主辦工作台與同頁設定分組',touch,verified:true});
  }finally{await member.close();await host.close();}
};

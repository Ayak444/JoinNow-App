const assert = require('node:assert/strict');

module.exports = async function checkSharedTheme({browser,base,hostStorage,track,report,screenshot}) {
  const firstPaint = await browser.newContext({viewport:{width:390,height:844}});
  try {
    const page = await firstPaint.newPage();
    await page.route('**/*.css', route => new URL(route.request().url()).pathname === '/style.css'
      ? route.continue() : route.fulfill({contentType:'text/css',body:''}));
    await page.route('**/app.js', route => route.fulfill({contentType:'text/javascript',body:''}));
    await page.goto(base);
    const state = await page.evaluate(() => ({
      canvas:getComputedStyle(document.documentElement).backgroundColor,
      header:getComputedStyle(document.querySelector('.header')).backgroundColor,
      gradient:getComputedStyle(document.body).backgroundImage,
      publish:getComputedStyle(document.querySelector('#nav-publish')).backgroundColor,
      mainEmpty:document.querySelector('#main').childElementCount === 0,
      stylesInHead:[...document.querySelectorAll('link[rel=stylesheet]')].every(link => document.head.contains(link)),
    }));
    assert.equal(state.canvas,'rgb(11, 23, 49)');
    assert.equal(state.header,state.canvas);
    assert.equal(state.publish,'rgb(240, 179, 125)');
    assert.match(state.gradient,/linear-gradient/);
    assert.ok(state.mainEmpty && state.stylesInHead);
    report.scenarios.push({width:390,flow:'單獨載入基礎樣式即可呈現深藍底與橘色發布按鈕',verified:true});
  } finally {
    await firstPaint.close();
  }

  for (const width of [1440,390,360]) {
    const context = await browser.newContext({storageState:hostStorage,viewport:{width,height:900},reducedMotion:'reduce'});
    try {
      const page = await context.newPage();
      track(page);
      await page.goto(base);
      await page.locator('.board-hero h1').waitFor();
      const colors = () => page.evaluate(() => {
        const style = selector => getComputedStyle(document.querySelector(selector));
        return {
          header:style('.header').backgroundColor,
          publish:style('#nav-publish').backgroundColor,
          title:style('#main h1').color,
          type:style('#main h1').fontFamily,
          body:style('body').backgroundImage,
          progress:style('.board-progress').display,
        };
      });
      const explore = await colors();
      assert.equal(explore.header,'rgb(11, 23, 49)');
      assert.equal(explore.progress,'none');
      await page.locator('[data-view=dashboard]').click();
      for (const [pageName,screen,next] of [
        ['dashboard','.workspace-page','[data-view=notifications]'],
        ['notifications','.inbox-page','#profile-button'],
        ['profile','.profile-settings','#profile-security'],
        ['security','.security-page','#security-email'],
        ['email','.email-page','[data-profile-back]'],
        ['profile-return','.profile-settings','#profile-sessions'],
        ['sessions','.sessions-page',null],
      ]) {
        await page.locator(screen).waitFor();
        assert.deepEqual(await colors(),explore,pageName);
        await screenshot(page,width,'shared-theme-'+pageName);
        if (next) await page.locator(next).click();
      }
      await page.locator('#display-settings').click();
      await page.locator('#dialog[open]').waitFor();
      assert.equal(await page.locator('#dialog').evaluate(element=>getComputedStyle(element).animationName),'none');
      await screenshot(page,width,'shared-theme-display-settings');
      report.scenarios.push({width,flow:'登入後的活動、通知、個人設定、安全、信箱、裝置與減少動畫採用共用主題',verified:true});
    } finally {
      await context.close();
    }
  }
};

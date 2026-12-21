#!/usr/bin/env node
/** Isolated sidebar integration: fictional account/chat state, external traffic blocked. */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { chromePath } from './lib/chrome-path.mjs';
const root = fileURLToPath(new URL('../', import.meta.url));
const app = join(root, 'app-v2');
const req = createRequire(join(app, 'package.json'));
const { chromium, webkit, firefox, expect } = req('@playwright/test');
const { createServer } = await import(pathToFileURL(req.resolve('vite')).href);
const { default: react } = await import(pathToFileURL(req.resolve('@vitejs/plugin-react')).href);
const temp = await mkdtemp(join(root, '.check-thread-history-'));
const output = join(root, 'reports/thread-history');
await mkdir(output, { recursive: true });
let server, browser;
const results = [];
try {
  server = await createServer({ root: app, configFile: false, envFile: false, cacheDir: join(temp, 'vite'), plugins: [react()],
    optimizeDeps: { entries: [join(app, 'index.html')] },
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null, fs: { allow: [root, await realpath(join(app, 'node_modules'))] } }, logLevel: 'error' });
  await server.listen();
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  for (const [engine, launcher] of Object.entries({ chromium, webkit, firefox })) {
    if (process.env.GR_UI_ENGINES && !process.env.GR_UI_ENGINES.split(',').includes(engine)) continue;
    browser = await launcher.launch({ headless: true, ...(engine === 'chromium' ? { executablePath: chromePath() } : {}) });
    const scenarios = engine === 'chromium'
      ? [[1440,900,'zh','light','cool'],[1920,1080,'zh','light','cool'],[1440,900,'en','dark','warm'],[861,600,'zh','light','cool'],[768,1024,'zh','light','cool'],[390,844,'zh','light','cool'],[320,568,'en','dark','warm'],[844,390,'en','light','cool'],[1440,450,'zh','light','cool']]
      : [[1440,900,'zh','light','cool'],[390,844,'en','dark','warm']];
    for (const [width,height,lang,theme,paper] of scenarios) {
      if (process.env.GR_HISTORY_CASE && process.env.GR_HISTORY_CASE !== `${width}x${height}:${lang}`) continue;
      const context = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce', serviceWorkers: 'block', hasTouch: width <= 844 });
      await context.addInitScript({path:req.resolve('axe-core/axe.min.js')});
      const errors = [];
      await context.route('**/*', route => {
        const url = route.request().url();
        if ((url.startsWith(origin + '/') && !new URL(url).pathname.startsWith('/api/')) || /^(data|blob):/.test(url)) return route.continue();
        return route.abort();
      });
      await context.addInitScript(({lang,theme,paper}) => {
        if (sessionStorage.getItem('history-fixture')) return;
        sessionStorage.setItem('history-fixture','1');
        const uid = 'thread-history-fixture', exp = Math.floor(Date.now()/1000)+3600;
        const payload = btoa(JSON.stringify({sub:uid,email:'history@example.test',exp,aal:'aal2'})).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/g,'');
        localStorage.setItem('gr_session',JSON.stringify({access_token:`e30.${payload}.test`,user_id:uid,email:'history@example.test',expires_at:exp}));
        localStorage.setItem('gr_owner',JSON.stringify({uid,hydrated:true}));
        localStorage.setItem('gr_lang',lang);localStorage.setItem('gr_ai','0');localStorage.setItem('gr_rail','1');
        localStorage.setItem('gr_prefs',JSON.stringify({theme,paper,showTrace:true,stream:true,v:2}));
        const titles = ['星澜科技 · AI 产品经理岗位分析与面试准备','简历修改建议','Product strategy interview preparation', ...Array.from({length:22},(_,i)=>`历史对话 ${i+4}`)];
        const threads = titles.map((title,i)=>({id:`fixture-${i}`,title,at:new Date(Date.now()-i*3600000).toISOString(),msgs:[
          {id:`u-${i}`,role:'user',at:new Date().toISOString(),text:`请帮我准备这次面试：${title}`},
          {id:`a-${i}`,role:'assistant',at:new Date().toISOString(),text:'先明确岗位要求，再整理与之对应的项目经历。\n\n**准备三个具体例子**\n- 你负责的产品决策与依据。\n- 遇到分歧时如何推动协作。\n- 如何验证方案的效果。\n\n这是一份虚构的界面测试材料。'},
        ]}));
        localStorage.setItem('gr_chat',JSON.stringify({v:1,cur:'fixture-0',threads}));
      },{lang,theme,paper});
      const page = await context.newPage();
      page.on('pageerror', e => errors.push(e.message));
      page.setDefaultTimeout(20000);
      await page.goto(origin+'/app',{waitUntil:'domcontentloaded',timeout:45000});
      await page.waitForSelector('.shell',{timeout:45000});
      assert.equal(await page.locator('button.aip-title').count(),0,'Title must not be a history dropdown');
      const phone = width <= 700 || (width <= 940 && height <= 500);
      if (phone) {
        await expect(page.locator('.topbar-chat-title')).toBeVisible();
      } else {
        await expect(page.locator('.topbar')).toHaveCount(0);
      }
      const glass = await page.locator('.shell-east').evaluate(el => ({
        filter:getComputedStyle(el,'::before').backdropFilter,
        homeTop:document.querySelector('.home').getBoundingClientRect().top,
        canvasTop:el.getBoundingClientRect().top,
      }));
      assert.ok(glass.filter.includes('blur') && Math.abs(glass.homeTop-glass.canvasTop)<1,JSON.stringify(glass));
      let scope;
      if (phone) {
        await page.locator('.topbar-menu').click(); scope = page.locator('.mnav');
      } else if (width < 861) {
        await page.locator('.thread-history-trigger').click(); scope = page.locator('.thread-drawer');
      } else { scope = page.locator('.rail'); }
      await expect(scope.locator('.thread-history')).toBeVisible();
      await expect(scope.locator('.thread-history-row')).toHaveCount(12);
      await expect(scope.locator('.thread-history-row.is-current')).toHaveCount(1);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'No page overflow');
      if (width >= 861 && !phone) {
        const metrics = await scope.evaluate(el => {
          const foot=el.querySelector('.rail-foot').getBoundingClientRect(), top=el.querySelector('.rail-top').getBoundingClientRect();
          const list=el.querySelector('.thread-history-scroll');
          const before=foot.top; list.scrollTop=80;
          const stable = el.querySelector('.rail-foot').getBoundingClientRect().top===before; list.scrollTop=0;
          return { footBottom:foot.bottom,top:top.top,stable };
        });
        assert.ok(metrics.footBottom<=height && metrics.top>=0 && metrics.stable,'Fixed footer and reachable brand');
      }
      if (phone || width >= 861) {
        const footer = scope.locator(phone ? '.mnav-foot' : '.rail-foot');
        const profile = footer.locator(phone ? '.mnav-account' : '.rail-profile');
        await expect(footer.locator('button')).toHaveCount(1);
        await profile.click();
        await page.screenshot({path:join(output,`${engine}-${width}x${height}-${lang}-account.png`)});
        const help = page.locator('.menu-profile [role="menuitem"]').filter({hasText:lang === 'zh' ? '帮助' : 'Help'});
        await help.focus();
        await page.keyboard.press(phone ? 'Enter' : 'ArrowRight');
        await expect(page.locator('.menu-help')).toBeVisible();
        await expect(page.locator('.menu-help a[href^="/manual/"]')).toHaveCount(1);
        await expect(page.locator('.menu-help a[href^="mailto:"]')).toHaveCount(1);
        await expect.poll(async () => {
          const bounds = await page.locator('.menu-help').boundingBox();
          return !!bounds && bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= width + 1 && bounds.y + bounds.height <= height + 1;
        }, {message:'Help menu settles inside the viewport'}).toBe(true);
        await page.screenshot({path:join(output,`${engine}-${width}x${height}-${lang}-help.png`)});
        await page.keyboard.press('Escape');
        await expect(page.locator('.menu-help')).toHaveCount(0);
        if (await page.locator('.menu-profile').count()) await page.keyboard.press('Escape');
        await expect(profile).toBeFocused();
        if (phone) await expect(scope).toBeVisible();
        for (const channel of ['qq','wechat']) {
          await profile.click();
          const communityEntry = page.locator('.menu-profile [role="menuitem"]').filter({hasText:lang === 'zh' ? '社群' : 'Community'});
          await communityEntry.focus(); await page.keyboard.press(phone ? 'Enter' : 'ArrowRight');
          const communityMenu = page.locator('.menu-community');
          await expect(communityMenu).toBeVisible();
          await expect(communityMenu.locator('a')).toHaveAttribute('href','https://discord.gg/PVJtekfWW');
          await expect(communityMenu.locator('a')).toHaveAttribute('target','_blank');
          await communityMenu.getByRole('menuitem',{name:channel === 'qq' ? (lang === 'zh' ? 'QQ群' : 'QQ group') : (lang === 'zh' ? '微信群' : 'WeChat group'),exact:true}).click();
          const communityDialog = page.locator('.community-dialog');
          await expect(communityDialog).toBeVisible();
          await expect.poll(()=>communityDialog.locator('img').evaluate(img=>img.complete && img.naturalWidth>0)).toBe(true);
          const qrBounds = await communityDialog.locator('.community-qr').boundingBox();
          assert.ok(await communityDialog.locator('.community-qr').evaluate(el => { const r=el.getBoundingClientRect(); return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)); }), 'QR code is painted above the navigation drawer');
          assert.ok(qrBounds.width>=200 && qrBounds.width<=233 && Math.abs(qrBounds.width-qrBounds.height)<1,'Readable square QR code');
          const bounds = await communityDialog.boundingBox();
          assert.ok(bounds.width<=320 && bounds.x>=0 && bounds.y>=0 && bounds.x+bounds.width<=width+1 && bounds.y+bounds.height<=height+1,'Compact community dialog stays inside viewport');
          const failures = await page.evaluate(async()=> (await axe.run(document.querySelector('.community-dialog'), {rules:{'region':{enabled:false}}})).violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)})));
          assert.deepEqual(failures,[],JSON.stringify(failures));
          await expect(communityDialog.locator('a[download]')).toHaveAttribute('href',channel==='qq' ? '/community/qq-1095914752.jpg' : '/community/wechat-2026-09-23.jpg');
          if (engine==='chromium' && width===1440 && height===900 && lang==='zh' && channel==='qq') {
            await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.__copiedGroup=text;}}}));
            await communityDialog.getByRole('button',{name:'群号 1095914752'}).click();
            assert.equal(await page.evaluate(()=>window.__copiedGroup),'1095914752');
            await expect(communityDialog.getByRole('status')).toHaveText('已复制');
          }
          await page.screenshot({path:join(output,`${engine}-${width}x${height}-${lang}-community-${channel}.png`)});
          if (engine==='chromium' && width===1440 && height===900 && lang==='zh') await communityDialog.locator('.community-qr').screenshot({path:join(output,`community-${channel}-qr.png`)});
          await communityDialog.getByRole('button',{name:lang === 'zh' ? '关闭' : 'Close',exact:true}).click();
          await expect(communityDialog).toHaveCount(0); await expect(profile).toBeFocused();
        }
        if (engine === 'chromium' && width === 1440 && height === 900 && lang === 'zh') {
          const now = Date.now();
          await page.clock.setFixedTime(new Date('2026-09-24T00:00:00+08:00'));
          await profile.click();
          await page.locator('.menu-profile').getByRole('menuitem',{name:'社群',exact:true}).focus();
          await page.keyboard.press('ArrowRight');
          await page.locator('.menu-community').getByRole('menuitem',{name:'微信群',exact:true}).click();
          await expect(page.locator('.community-dialog [role="status"]')).toContainText('已过期');
          await expect(page.locator('.community-dialog img, .community-dialog a[download]')).toHaveCount(0);
          await page.locator('.community-dialog').getByRole('button',{name:'关闭',exact:true}).click();
          await expect(profile).toBeFocused();
          await page.clock.setFixedTime(new Date(now));
        }
        await profile.evaluate(el => el.blur());
      }
      await page.locator('.home .chat-view').evaluate(el=>{el.scrollTop=0;});
      await page.screenshot({path:join(output,`${engine}-${width}x${height}-${lang}-${theme}.png`)});
      if (phone || width >= 861) {
        const command = scope.locator(phone ? '.mnav-head .iconbtn' : '.rail-search').first();
        await command.click();
        await expect(page.locator('.cmd-input')).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(page.locator('.cmd')).toHaveCount(0);
        if (phone) { await expect(page.locator('.topbar-menu')).toBeFocused(); await page.locator('.topbar-menu').click(); scope = page.locator('.mnav'); }
        else await expect(command).toBeFocused();
      }
      // Persisted turn state drives the indicator even for a nonselected conversation.
      for (const terminal of ['completed', 'canceled', 'failed', 'interrupted']) {
        const turnId = await page.evaluate(async () => {
          const chat = await import('/src/data/chat.ts');
          chat.pinThread('fixture-1',true);
          return chat.beginTurn({threadId:'fixture-1',text:'虚构的状态验收'}).turnId;
        });
        const running = scope.locator('.thread-running');
        await expect(running).toHaveCount(1);
        await expect(running).toBeVisible();
        assert.ok(await running.evaluate(el => el.closest('.thread-history-actions') !== null), 'Progress shares the rightmost menu button');
        await expect(running.locator('xpath=ancestor::li')).not.toHaveClass(/is-current/);
        await expect(running.locator('xpath=ancestor::li').locator('.thread-pin-action')).toBeHidden();
        assert.equal(await running.locator('svg').evaluate(el=>getComputedStyle(el).animationName),'none','Reduced-motion preference respected');
        if (terminal === 'completed') {
          await page.screenshot({path:join(output,`${engine}-${width}x${height}-${lang}-running.png`)});
          const row = running.locator('xpath=ancestor::li');
          await row.locator('.thread-history-actions').focus();
          await expect(running).toBeHidden();
          await expect(row.locator('.thread-pin-action')).toBeVisible();
          await expect(row.locator('.thread-menu-mark')).toBeVisible();
          await row.locator('.thread-history-actions').click();
          await expect(page.locator('.thread-history-menu')).toBeVisible();
          await page.screenshot({path:join(output,`${engine}-${width}x${height}-${lang}-running-menu.png`)});
          await page.keyboard.press('Escape');
          await expect(row.locator('.thread-history-actions')).toBeFocused();
          await scope.locator('.thread-history-head .iconbtn').first().focus();
          await page.mouse.move(width-1,0);
          await expect(running).toBeVisible();
        }
        await page.evaluate(async ({turnId,terminal}) => {
          const chat = await import('/src/data/chat.ts');
          chat.finishTurn('fixture-1',turnId,terminal);
        },{turnId,terminal});
        await expect(running).toHaveCount(0);
        await expect(scope.locator('.thread-history-row.is-pinned .thread-history-actions .thread-pin-mark')).toBeVisible();
      }
      await page.evaluate(async () => { const chat = await import('/src/data/chat.ts'); chat.pinThread('fixture-1', false); });
      // Search, IME Escape, exact focus return, and all-history navigation.
      const search = scope.locator('.thread-history-head .iconbtn').first();
      await search.click();
      const input = scope.locator('.thread-history-search input');
      await expect(input).toBeFocused(); await input.fill('strategy');
      await expect(scope.locator('.thread-history-row')).toHaveCount(1);
      await input.fill('没有这条对话'); await expect(scope.locator('.thread-history-empty')).toBeVisible();
      await input.dispatchEvent('keydown',{key:'Escape',isComposing:true}); await expect(input).toBeVisible();
      await input.press('Escape'); await expect(input).toHaveCount(0); await expect(search).toBeFocused();
      await scope.locator('.thread-history-more').click(); await expect(scope.locator('.thread-history-row')).toHaveCount(25);
      await scope.locator('.thread-history-open').nth(20).click();
      await expect(page.locator('.home .chat-track')).toContainText('历史对话 21');
      if(phone) await expect(page.locator('.mnav')).toHaveCount(0);
      else if(width<861) await expect(page.locator('.thread-drawer')).toHaveCount(0);
      await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem("gr_chat")).cur)).toBe("fixture-20");
      await page.reload({waitUntil:"domcontentloaded",timeout:45000}); await expect(page.locator('.home .chat-track')).toContainText('历史对话 21');
      if(phone) {await page.locator('.topbar-menu').click();scope=page.locator('.mnav');}
      else if(width<861) {await page.locator('.thread-history-trigger').click();scope=page.locator('.thread-drawer');}
      // A new chat does not become a blank history row; deletion uses the production safe path.
      await scope.locator('.thread-history-head .iconbtn').nth(1).click();
      await expect(page.locator('.home .chat.is-blank')).toBeVisible();
      if(phone) {await page.locator('.topbar-menu').click();scope=page.locator('.mnav');}
      else if(width<861) {await page.locator('.thread-history-trigger').click();scope=page.locator('.thread-drawer');}
      await expect(scope.locator('.thread-history-row')).toHaveCount(width >= 861 && !phone ? 25 : 12);
      const checkActionsA11y = async selector => {
        const violations = await page.evaluate(async selector => (await axe.run(document.querySelector(selector))).violations.map(v=>v.id), selector);
        assert.deepEqual(violations,[],selector);
      };
      // Row management never navigates or removes anything without explicit confirmation.
      const actions = () => scope.locator('.thread-history-row').filter({has: page.locator('.thread-history-open', {hasText: /星澜科技|我的面试准备/})}).locator('.thread-history-actions');
      await actions().click();
      const menu = page.locator('.thread-history-menu');
      await expect(menu.getByRole('menuitem')).toHaveCount(3);
      await checkActionsA11y('.thread-history-menu');
      await page.screenshot({path:join(output,`${engine}-${width}x${height}-${lang}-actions.png`)});
      await menu.getByRole('menuitem').first().click();
      const dialog = page.locator('.thread-history-dialog');
      const name = dialog.locator('input');
      await expect(name).toBeFocused();
      await checkActionsA11y('.thread-history-dialog');
      await name.fill(''); await expect(dialog.locator('button[type="submit"]')).toBeDisabled();
      const renamed = '我的面试准备 · Product strategy and portfolio review';
      await name.fill(renamed);
      await name.dispatchEvent('keydown',{key:'Enter',isComposing:true}); await expect(dialog).toBeVisible();
      await page.screenshot({path:join(output,`${engine}-${width}x${height}-${lang}-rename.png`)});
      await dialog.locator('button[type="submit"]').click();
      await expect(dialog).toHaveCount(0);
      await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('gr_chat')).threads.find(t=>t.id==='fixture-0').title)).toBe(renamed);
      await actions().click(); await menu.getByRole('menuitem').nth(1).click();
      await expect(scope.locator('.thread-history-row.is-pinned .thread-history-open')).toHaveText(renamed);
      await expect(actions()).toBeFocused();
      await page.screenshot({path:join(output,`${engine}-${width}x${height}-${lang}-pinned.png`)});
      await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('gr_chat')).threads.find(t=>t.id==='fixture-0').pinned)).toBe(true);
      await page.reload({waitUntil:'domcontentloaded',timeout:45000});
      if(phone) {await page.locator('.topbar-menu').click();scope=page.locator('.mnav');}
      else if(width<861) {await page.locator('.thread-history-trigger').click();scope=page.locator('.thread-drawer');}
      await expect(scope.locator('.thread-history-row.is-pinned .thread-history-open')).toHaveText(renamed);
      await actions().click(); await menu.getByRole('menuitem').nth(1).click();
      await expect(scope.locator('.thread-history-row.is-pinned')).toHaveCount(0);
      await expect(actions()).toBeFocused();
      await actions().click(); await menu.getByRole('menuitem').last().click();
      await expect(dialog).toBeVisible();
      await expect(dialog.locator('.dlg-foot button').first()).toBeFocused();
      await checkActionsA11y('.thread-history-dialog');
      await page.keyboard.press('Escape'); await expect(dialog).toHaveCount(0);
      await expect(actions()).toBeFocused();
      assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('gr_chat')).threads.some(t=>t.id==='fixture-0')),true);
      await actions().click(); await menu.getByRole('menuitem').last().click();
      await page.screenshot({path:join(output,`${engine}-${width}x${height}-${lang}-delete.png`)});
      await dialog.locator('button[type="submit"]').click();
      await expect(dialog).toHaveCount(0);
      await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('gr_chat')).threads.some(t=>t.id==='fixture-0'))).toBe(false);
      // The navigation surface must have no axe violations in either language/theme.
      const violations=await page.evaluate(async()=> (await axe.run(document.querySelector('.mnav, .thread-drawer') || document.querySelector('.rail'), {rules:{'region':{enabled:false}}})).violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)})));
      assert.deepEqual(violations,[],JSON.stringify(violations));
      // List -> opportunity workspace keeps its own navigation; chats belong to Assistant.
      const opportunityId = await page.evaluate(async () => {
        const store = await import('/src/data/store.ts');
        const opportunity = store.newOpportunity({company:'星澜测试科技',role:'Vertical Domain Owner, AI Agent（垂直领域产品业务负责人）',
          jd:'这是一份虚构测试岗位。负责产品规划与用户研究。',justNow:'刚刚',sourceLabel:'手动添加',stageLabel:'待分析'},
          {location:'上海',stage:'matched',url:'https://example.test/jobs/fixture',
            requirements:[{requirement:'产品规划经验',weight:'must',status:'partial'}],
            nextAction:{label:'针对垂直领域准备一份 Agent 产品改进方案，说明用户研究、问题识别、产品决策和验证结果。',verb:'准备方案',agentic:true}});
        store.addOpportunity(opportunity);
        return opportunity.id;
      });
      if (!phone && width < 861) await page.keyboard.press('Escape');
      const routeNav = phone ? page.locator('.mnav-primary') : page.locator('.rail-nav');
      await routeNav.locator('[data-nav-key="nav_pipeline"]').click();
      await expect(page).toHaveURL(origin+'/app/pipeline');
      await expect(page.locator('.thread-history, .thread-history-trigger')).toHaveCount(0);
      if (phone) {
        await page.locator('.topbar-menu').click();
        await expect(page.locator('.mnav .thread-history')).toHaveCount(0);
        await expect(page.locator('.mnav-primary [data-nav-key="nav_pipeline"]')).toHaveAttribute('aria-current','page');
        await page.keyboard.press('Escape');
      }
      await page.getByText('星澜测试科技',{exact:true}).filter({visible:true}).first().waitFor();
      await page.screenshot({path:join(output,`${engine}-${width}x${height}-${lang}-pipeline.png`)});
      const narrowPipeline = await page.locator('.ptbl-narrow').isVisible();
      await page.getByText('星澜测试科技',{exact:true}).filter({visible:true}).first().click();
      if (narrowPipeline) await page.getByRole('button',{name:lang === 'zh' ? '打开作战室' : 'Open room',exact:true}).click();
      await expect(page).toHaveURL(origin+`/app/opportunity/${opportunityId}`);
      await expect(page.locator('.room-head h1')).toHaveText('Vertical Domain Owner, AI Agent（垂直领域产品业务负责人）');
      const headerLayout = await page.locator('.room-head').evaluate(el => {
        const title = el.querySelector('h1'), actions = el.querySelector('.room-head-actions');
        const titleBox = title.getBoundingClientRect(), actionBox = actions.getBoundingClientRect();
        const button = actions.querySelector('.btn');
        const next = document.querySelector('.room-next');
        return {overflow:document.documentElement.scrollWidth > innerWidth + 1,
          headerOverflow:el.scrollWidth > el.clientWidth + 1, nextOverflow:next.scrollWidth > next.clientWidth + 1,
          overlap:titleBox.right > actionBox.left && titleBox.bottom > actionBox.top && titleBox.top < actionBox.bottom,
          buttonWrap:getComputedStyle(button).whiteSpace !== 'nowrap',
          actionWidth:actionBox.width, titleWidth:titleBox.width};
      });
      assert.ok(!headerLayout.overflow && !headerLayout.headerOverflow && !headerLayout.nextOverflow && !headerLayout.overlap && !headerLayout.buttonWrap,JSON.stringify(headerLayout));
      await page.locator('.room-cols').evaluate(el => Promise.all(el.getAnimations({subtree:true}).map(animation => animation.finished)));
      await page.screenshot({path:join(output,`${engine}-${width}x${height}-${lang}-room-header.png`)});
      await expect(page.locator('.thread-history, .thread-history-trigger')).toHaveCount(0);
      if (phone) {
        await expect(page.locator('.topbar-back')).toBeVisible();
        await expect(page.locator('.topbar-crumb li')).toHaveCount(1);
      } else await expect(page.locator('.topbar-crumb a[href="/app/pipeline"]')).toBeVisible();
      if (phone) await page.locator('.topbar-menu').click();
      const roomNav = phone ? page.locator('.mnav-context') : page.locator('.rail');
      await expect(roomNav.locator(phone ? '[aria-current="page"]' : '.rail-nav [aria-current="page"]')).toHaveCount(1);
      await expect(page.locator('.thread-history, .thread-history-trigger')).toHaveCount(0);
      await page.screenshot({path:join(output,`${engine}-${width}x${height}-${lang}-opportunity.png`)});
      await roomNav.locator(phone ? '.mnav-back' : '.nav-back').click();
      await expect(page).toHaveURL(origin+'/app/pipeline');
      if (phone) await page.locator('.topbar-menu').click();
      await routeNav.locator('[data-nav-key="nav_command"]').click();
      await expect(page).toHaveURL(origin+'/app');
      if (phone) await page.locator('.topbar-menu').click();
      else if (width < 861) await page.locator('.thread-history-trigger').click();
      await expect(scope.locator('.thread-history')).toBeVisible();
      if (engine === 'chromium' && width === 1440 && height === 900 && lang === 'zh') {
        const metadata = await page.evaluate(async () => {
          const {mergeChatThreads, mergeChatSnapshots} = await import('/src/data/chat.ts');
          const base = {id:'merge-fixture',title:'Original',at:'2026-09-01T00:00:00Z',msgs:[]};
          const edited = {...base,title:'Custom title',titleUpdatedAt:'2026-09-02T00:00:00Z',pinned:false,pinnedUpdatedAt:'2026-09-03T00:00:00Z'};
          const late = {...base,at:'2026-09-04T00:00:00Z',pinned:true,pinnedUpdatedAt:'2026-09-02T00:00:00Z'};
          const forward = mergeChatThreads(edited,late), backward = mergeChatThreads(late,edited);
          const retained = mergeChatSnapshots({v:1,cur:null,threads:[{...base,pinned:true,pinnedUpdatedAt:base.at}]},
            {v:1,cur:null,threads:Array.from({length:31},(_,i)=>({...base,id:`recent-${i}`,at:'2026-09-05T00:00:00Z'}))});
          return {forward,backward,retained:retained.threads.some(item=>item.id===base.id),count:retained.threads.length};
        });
        assert.equal(metadata.forward.title,'Custom title'); assert.equal(metadata.forward.pinned,false);
        assert.deepEqual(metadata.forward,metadata.backward,'Metadata merge must converge in either direction');
        assert.ok(metadata.retained && metadata.count===30,'Retention preserves pinned conversations before ordinary older history');

        await page.locator('.rail .thread-history-open').filter({hasText:'简历修改建议'}).click();
        await expect(page).toHaveURL(origin+'/app');
        await expect(page.locator('.home .chat-track')).toContainText('简历修改建议');
        await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('gr_chat')).cur)).toBe('fixture-1');
        // Use a long, fictional conversation to verify content really scrolls behind the glass.
        await page.evaluate(() => {
          const state = JSON.parse(localStorage.getItem('gr_chat'));
          const thread = state.threads.find(item=>item.id===state.cur);
          thread.msgs[1].text += '\n\n' + Array.from({length:18},(_,i)=>`第 ${i+1} 项准备：说明职责、决策依据与结果。`).join('\n\n');
          localStorage.setItem('gr_chat',JSON.stringify(state));
        });
        await page.reload({waitUntil:"domcontentloaded",timeout:45000});
        const scroll = page.locator('.home .chat-view');
        await expect(scroll).toBeVisible();
        await scroll.evaluate(el=>{el.scrollTop=100;});
        assert.equal(await scroll.evaluate(el=>el.scrollTop),100);
        await page.screenshot({path:join(output,'chromium-glass-scrolled.png')});
        const layers = await page.evaluate(() => {
          const canvas=document.querySelector('.shell-east').getBoundingClientRect();
          const track=document.querySelector('.home .chat-track').getBoundingClientRect();
          const search=document.querySelector('.rail-search').getBoundingClientRect();
          const toggle=document.querySelector('.rail-toggle').getBoundingClientRect();
          return {under:track.top<canvas.top,aligned:Math.abs(search.top+search.height/2-toggle.top-toggle.height/2)<1};
        });
        assert.ok(layers.under&&layers.aligned,'Full-height conversation scrolls beneath glass; sidebar controls share a baseline');
        const cdp=await context.newCDPSession(page);
        await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-transparency',value:'reduce'}]});
        await expect.poll(()=>page.locator('.shell-east').evaluate(el=>getComputedStyle(el,'::before').backdropFilter)).toBe('none');
        await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
        await page.locator('.rail-toggle').click();
        await expect(page.locator('.rail .thread-history')).toHaveCount(0);
        const trigger = page.locator('.thread-history-trigger');
        await trigger.click();
        await expect(page.locator('.thread-drawer')).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(trigger).toBeFocused();
        await page.locator('.rail-nav [data-nav-key="nav_pipeline"]').click();
        await expect(page).toHaveURL(origin+'/app/pipeline');
        await expect(trigger).toHaveCount(0);
        await page.locator('.rail-nav [data-nav-key="nav_command"]').click();
        await expect(trigger).toBeVisible();
        await page.evaluate(()=>localStorage.setItem('gr_chat',JSON.stringify({v:1,cur:null,threads:[]})));
        await page.reload({waitUntil:"domcontentloaded",timeout:45000});
        await page.locator('.thread-history-trigger').click();
        await expect(page.locator('.thread-drawer .thread-history-empty')).toBeVisible();
        await expect(page.locator('.thread-drawer .thread-history-open')).toHaveCount(0);
      }
      if (phone) {
        await page.locator('.mnav-account').click();
        await page.locator('.menu-profile [role="menuitem"]').filter({hasText:lang === 'zh' ? '帮助' : 'Help'}).click();
        const helpViolations = await page.evaluate(async()=> (await axe.run(document.querySelector('.menu-help'), {rules:{'region':{enabled:false}}})).violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)})));
        assert.deepEqual(helpViolations,[],JSON.stringify(helpViolations));
        await page.locator('.menu-help [role="menuitem"]').filter({hasText:lang === 'zh' ? '快捷键' : 'Shortcuts'}).click();
        await expect(page).toHaveURL(origin+'/app/settings/shortcuts');
        await expect(page.locator('.mnav')).toHaveCount(0);
        await expect(page.locator('.menu-profile')).toHaveCount(0);
      }
      assert.deepEqual(errors,[]);
      results.push({engine,width,height,lang,theme,paper,passed:true});
      console.log(`✓ ${engine} ${width}×${height} ${lang} ${theme}: layout, search, IME, focus, select, persistence, rename, pin, delete, route hierarchy, account help, axe`);
      await context.close();
    }
    await browser.close();browser=null;
  }
  await writeFile(join(output,process.env.GR_HISTORY_CASE ? 'focused-results.json' : process.env.GR_UI_ENGINES ? `results-${process.env.GR_UI_ENGINES.replaceAll(',', '-')}.json` : 'results.json'),JSON.stringify(results,null,2)+'\n');
} finally {await browser?.close();await server?.close();await rm(temp,{recursive:true,force:true});}

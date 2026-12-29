// 販売ロック。日曜のブースの売却予定と、古い確認画面からの確定も調べる。
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict'), fs = require('node:fs');
const out = process.argv[2] || '/tmp/leopa-tests';
fs.mkdirSync(out, { recursive: true });
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/chromium' });
  try {
    const p = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'ja-JP', serviceWorkers:'block' });
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    const src = fs.readFileSync(__dirname + '/../../js/app.js', 'utf8').replace(/\}\)\(\);\s*$/,
      'window.T={a:ACTIONS,newGecko,expoState,expoTick,renderView,closeSheet,saveNow,sendAway,fits,migrate,exportSave,parseBackup,pairBlock,showBlock,todayKey};})();');
    await p.route('**/js/app.js',r=>r.fulfill({contentType:'application/javascript',body:src}));
    await p.route('https://fonts.googleapis.com/**',r=>r.abort());
    await p.addInitScript(() => {
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (k,...args) {return k.includes('webgl') ? null : get.call(this,k,...args);};
      const Sunday = new Date(2026,9,4,13).getTime();
      Date.now = () => Sunday;
      window.setInterval = () => 1;
    });
    await p.goto(process.env.BASE || 'http://localhost:8123');
    const click = selector => p.locator(selector).first().click();
    const act = name => click(`[data-action="${name}"]`);
    const shot = async name => {
      await p.waitForTimeout(300);
      await p.screenshot({path:out+'/'+name+'.png',animations:'disabled'});
    };
    const isLocked = id => p.evaluate(id=>!!__leopaState().geckos.find(g=>g.id===id)?.saleLocked,id);
    const [id,other,third,last] = await p.evaluate(async()=>{
      const s = __leopaState(), now = Date.now();
      s.welcomed = true; s.starters=[]; s.tut.step=99; s.license=true; s.kids=false;
      s.geckos = ['こはく','こはく','しらたま','つきみ'].map((name,i)=>T.newGecko({
        name,sex:i%2?'M':'F',...LeopaGenetics.DEX[[2,0,11,12][i]].rep,growth:180
      }));
      const [a,b] = s.geckos;
      s.selected = a.id; s.favorites = [b.id];
      s.orders = [{kind:'trait',key:'tang',val:0,buyer:'お客さん',what:'タンジェリン度0以上',reward:80,until:now+9000000}];
      const expo=T.expoState(now);
      expo.noticed=true;
      T.closeSheet(); T.renderView();
      await T.saveNow();
      return s.geckos.map(g=>g.id);
    });
    const caseLock = '#caseInfo [data-action=saleLock]';
    const careLock = `#careRows [data-action=saleLock][data-id="${id}"]`;
    const booth = `#boothList [data-action=boothToggle][data-id="${id}"]`;
    assert.equal(await isLocked(other),false);
    await p.evaluate(()=>T.a.expoBooth());
    await click(booth); await act('boothAdd');
    await p.evaluate(()=>{
      const s = __leopaState();
      Object.assign(s.expo.booth[0],{at:Date.now()+100,price:555});
      T.closeSheet();
    });
    await click(caseLock);
    assert.equal(await isLocked(id),true);
    assert.equal(await p.locator('[data-action=rehomeMenu]').isDisabled(),true);
    assert.equal(await p.locator('#tankName .sale-mark').count(),1);
    assert.equal(await p.evaluate(()=>__leopaState().expo.booth.length),0);
    await p.reload();
    assert.equal(await isLocked(id),true);
    assert.equal(await p.evaluate(()=>__leopaState().expo.booth.length),0);
    await p.locator(caseLock).scrollIntoViewIfNeeded();
    await shot('case-lock');
    // 容量不足で解除が保存できなければ、画面内でも保護を維持する。
    await click(caseLock);
    await p.evaluate(() => {
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, value) {
        if (k === 'leopa-together-v1') throw new DOMException('容量不足', 'QuotaExceededError');
        return write.call(this, k, value);
      };
    });
    await click('#unlockPet');
    assert.equal(await isLocked(id), true);
    assert.equal(await p.locator('#saveWarning').isVisible(), true);
    assert.equal(await p.locator('[data-action=rehomeMenu]').isDisabled(), true);
    await p.reload();
    assert.equal(await isLocked(id), true);
    await act('careMenu');
    assert.equal(await p.locator(careLock).getAttribute('aria-pressed'),'true');
    await shot('care-lock');
    await click(`#careRows [data-action=favorite][data-id="${id}"]`);
    await click(`#careRows [data-action=favorite][data-id="${id}"]`);
    assert.equal(await isLocked(id),true);
    await click('[data-action=careFilter][data-filter=locked]');
    assert.equal(await p.locator('.care-person').count(),1);
    await click(careLock);
    await p.waitForFunction(()=>document.activeElement===document.querySelector('#keepSaleLock'));
    await shot('unlock');
    await click('#keepSaleLock');
    assert.equal(await isLocked(id),true);
    assert.equal(await p.locator('.care-person').count(),1);
    await p.evaluate(()=>T.closeSheet());
    // すでに確認画面を開いていた場合でも、確定時には個体を取り違えず、報酬も出さない。
    assert.equal(await p.evaluate(async () => {
      const s=__leopaState(), [g, other]=s.geckos;
      const record=()=>JSON.stringify([s.geckos,s.albums,s.stats,s.coins,s.orders,s.favorites,s.decorInv]);
      const before=record(), t={dataset:{id:g.id,i:'0'}};
      T.a.rehomeMenu(); T.a.rehome(t); T.a.rehome({dataset:{id:'missing'}});
      T.a.deliverMenu(t); T.a.deliver(t);
      T.a.boothToggle(t); T.a.boothAdd(t);
      if(T.sendAway(g,99,'テスト') || before!==record() || !document.querySelector('#sheet').hidden) return false;
      if(T.fits(s.orders[0],g) || !T.fits(s.orders[0],other) || s.expo.booth.length) return false;
      const backup=await T.parseBackup(await T.exportSave());
      backup.save.expo.booth.push({id:g.id,at:Date.now()-1,price:80});
      const restored=T.migrate(backup.save);
      if (!restored.geckos[0].saleLocked || restored.expo.booth.length) return false;
      s.expo.booth.push({id:g.id,at:Date.now()-1,price:80});
      T.expoTick(Date.now());
      return before===record() && !s.expo.sold.length && !T.pairBlock(g,Date.now()) && !T.showBlock(g,T.todayKey());
    }),true);
    await p.evaluate(()=>T.a.orderMenu({dataset:{i:'0'}}));
    assert.equal(await p.locator(`[data-action=deliverMenu][data-id="${id}"]`).count(),0);
    assert.equal(await p.locator(`[data-action=deliverMenu][data-id="${other}"]`).count(),1);
    await p.evaluate(()=>T.a.expoBooth());
    assert.equal(await p.locator(booth).isDisabled(),true);
    assert.match(await p.locator(booth).innerText(),/ロック中/);
    await shot('booth');
    await p.evaluate(()=>{T.closeSheet();__leopaState().kids=true;T.renderView();T.a.careMenu();});
    await p.setViewportSize({width:320,height:660});
    await p.waitForFunction(()=>!/[一-龯ァ-ヶ]/.test(document.querySelector('#sheetBody').innerText));
    assert.ok(await p.evaluate(()=>document.querySelector('#sheetBody').scrollWidth<=320));
    await shot('kids');
    await click(careLock);
    await p.waitForFunction(()=>document.querySelector('#unlockPet').textContent==='かぎをはずす');
    await click('#unlockPet');
    assert.equal(await isLocked(id),false);
    assert.equal(await p.locator('.care-person').count(),0);
    await click('[data-action=careFilter][data-filter=all]');
    await click(careLock);
    assert.equal(await isLocked(id),true);
    await p.evaluate(()=>{T.closeSheet();__leopaState().kids=false;T.renderView()});
    await click(caseLock); await click('#unlockPet');
    await p.reload();
    assert.equal(await isLocked(id),false);
    assert.equal(await p.evaluate(()=>__leopaState().expo.booth.some(b=>!b.result)),false);
    // ロックを外してからは通常の手順でのみ引き渡せる。別の子の販売も維持する。
    await act('rehomeMenu'); await act('rehome');
    await p.evaluate(()=>T.a.orderMenu({dataset:{i:'0'}}));
    await click(`[data-action=deliverMenu][data-id="${third}"]`); await act('deliver');
    await p.evaluate(other=>{
      const s=__leopaState();
      s.expo.booth.push({id:other,price:100,at:Date.now()-1});
      T.expoTick(Date.now());
    },other);
    assert.deepEqual(await p.evaluate(()=>{
      const s=__leopaState();
      return [s.geckos.map(g=>g.id),s.stats.rehomed,s.stats.orders,s.expo.sold.length];
    }),[[last],2,1,1]);
    assert.deepEqual(errors,[]);
    console.log('同名・★との独立・里親・依頼・ブースの取消と自動売却防止・確認解除・容量不足・控え・再読込・品評会・繁殖・ひらがな OK');
  } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});

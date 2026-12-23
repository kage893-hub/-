const assert = require('node:assert/strict'), fs = require('node:fs');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const out = process.argv[2] || '/tmp/leopa-tests';
fs.mkdirSync(out, { recursive: true });

(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/chromium' });
  try {
    const p = await b.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' }), errors = [];
    p.on('pageerror', e => errors.push(String(e)));
    await p.addInitScript(() => {
      const RealDate = Date;
      window.expoNow = new RealDate('2026-10-04T13:00:00').getTime();
      window.Date = class extends RealDate {
        constructor(...args) { super(...(args.length ? args : [window.expoNow])); }
        static now() { return window.expoNow; }
      };
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (k, ...args) { return k.includes('webgl') ? null : get.call(this, k, ...args); };
    });
    const code = fs.readFileSync(__dirname + '/../../js/app.js', 'utf8')
      .replace(/\}\)\(\);\s*$/, 'window.T = { actions: ACTIONS, sitterFoodEstimate, renderView };})();');
    await p.route('**/js/app.js', r => r.fulfill({ contentType: 'application/javascript', body: code }));
    await p.goto(process.env.BASE || 'http://localhost:8123');
    await require('./start.js')(p);
    await p.addStyleTag({ content: '#toast { visibility:hidden }' });
    const click = action => p.locator('#sheetBody [data-action=' + action + ']').first().click();
    const shot = async name => {
      await p.waitForTimeout(340);
      assert.ok(await p.locator('#sheetBody').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      await p.screenshot({path:out + '/' + name + '.png'});
    };
    const menu = () => p.evaluate(() => T.actions.sitterMenu());
    const order = k => p.locator('.sitter-orders [data-kind=' + k + ']').click();
    const stock = () => p.evaluate(() => {
      const s = __leopaState();
      return [s.coins, s.food.cricketS, s.food.cricket, !!s.expo?.ticket];
    });
    const input = p.locator('#cricketCount'), buy = p.locator('[data-action=expoCricketBuy]');
    const [small, medium] = await p.evaluate(() => {
      const s = __leopaState();
      s.tut = {step:99}; s.coins = 605;
      s.geckos[0].growth = 10; s.geckos[1].growth = 150;
      s.geckos.forEach(g => { g.hunger = 45; });
      Object.keys(s.food).forEach(k => { s.food[k] = 0; });
      const {cricketS,cricket} = T.sitterFoodEstimate(24).short;
      return [cricketS,cricket];
    });
    assert.ok(small > 1 && medium > 1);
    await menu();
    await p.locator('.sitter-orders').evaluate(el=>el.scrollIntoView({block:'center'}));
    await shot('日曜の補充');
    await order('cricketS');
    await click('sitterMenu');
    assert.deepEqual(await stock(), [605,0,0,false]);
    // 入場前に在庫が十分になったら、古い見積もりでチケットも買わない。
    await order('cricketS');
    await p.evaluate(()=>{ __leopaState().food.cricketS = 500; });
    await click('expoTicket');
    assert.deepEqual(await stock(), [605,500,0,false]);
    assert.equal(await p.locator('.sitter-orders').count(),0);
    await p.evaluate(()=>{ __leopaState().food.cricketS = 0; });
    await menu(); await order('cricketS');
    await p.locator('[data-action=expoTicket]').evaluate(btn => {btn.click(); btn.click();});
    assert.deepEqual(await stock(), [600,0,0,true]);
    assert.equal(await input.inputValue(), String(small));
    assert.equal(await p.locator('#cricketQuote .price').innerText(), Math.round(small * 0.3) + ' コイン');
    await p.locator('#cricketMore').click();
    assert.equal(await input.inputValue(), String(small+1));
    await click('cricketForecast');
    assert.equal(await input.inputValue(), String(small));
    await shot('Sの数量');
    await p.evaluate(()=>{ __leopaState().food.cricketS = 500; });
    await buy.click();
    assert.equal(await input.inputValue(), '');
    assert.ok(await buy.isDisabled());
    assert.deepEqual(await stock(), [600,500,0,true]);
    await p.evaluate(()=>{ __leopaState().food.cricketS = 0; T.renderView(); });
    await click('cricketForecast');
    await buy.evaluate(btn => {btn.click(); btn.click();});
    const left = 600 - Math.round(small * 0.3);
    assert.deepEqual(await stock(), [left,small,0,true]);
    // 延長したときも、転記するのは今からの24時間分。手入力は自動更新しない。
    const m = await p.evaluate(() => {
      const s = __leopaState();
      s.food.cricketS = 0;
      return T.sitterFoodEstimate(24).short.cricket;
    });
    await menu(); await click('sitterBuy'); await menu();
    assert.ok(await p.evaluate(() => T.sitterFoodEstimate(48).short.cricket > T.sitterFoodEstimate(24).short.cricket));
    await order('cricket');
    assert.equal(await input.inputValue(), String(m));
    await input.fill('１００');
    assert.equal(await p.locator('#cricketQuote .price').innerText(), '38 コイン');
    // 残高の変化とタップの間に5秒ごとの画面更新が入らないよう、同じ処理内で実行する。
    await buy.evaluate(btn => { __leopaState().coins = 37; btn.click(); });
    assert.ok(await buy.isDisabled());
    assert.deepEqual(await stock(), [37,0,0,true]);
    await p.evaluate(coins=>{ __leopaState().coins=coins; T.renderView(); }, left - 100);
    await buy.click();
    assert.deepEqual(await stock(), [left-138,0,100,true]);
    await p.setViewportSize({width:320,height:568});
    await p.evaluate(()=>{ __leopaState().kids=true; LKids.set(true); });
    await menu();
    await order('cricketS');
    await shot('ひらがな注文');
    assert.doesNotMatch(await p.locator('.bulk-forecast').innerText(), /\p{Script=Han}/u);
    await buy.evaluate(btn => { window.expoNow = new Date('2026-10-04T22:00:00').getTime(); btn.click(); });
    assert.deepEqual(await stock(), [left-138,0,100,true]);
    await menu();
    assert.equal(await p.locator('.sitter-orders').count(),0);
    assert.deepEqual(errors,[]);
    console.log('日曜の不足分・入場取消・在庫変動・24時間・再入力・25%引き・連打・残高・ひらがな・閉場 OK\n[]');
  } finally { await b.close(); }
})().catch(e => { console.error(e); process.exit(1); });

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
    await p.goto(process.env.BASE || 'http://localhost:8123');
    await require('./start.js')(p);
    await p.evaluate(() => {
      const s = __leopaState();
      s.coins = 805; s.tut = { step: 99 };
      Object.assign(s.food, { cricketS: 20, cricket: 35, dubia: 0 }); s.calc = 0;
    });
    const state = () => p.evaluate(() => {
      const s = __leopaState();
      return [s.coins, s.food.cricketS, s.food.cricket, s.food.dubia, s.calc];
    });
    const open = k => p.locator('[data-action=expoBulk][data-kind="' + k + '"]').click();
    const input = p.locator('#cricketCount'), buy = p.locator('[data-action=expoCricketBuy]');
    const price = () => p.locator('#cricketQuote .price').innerText();
    const shot = async name => {
      await p.waitForTimeout(330);
      assert.ok(await p.locator('#sheetBody').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      await p.locator('#sheetBody').screenshot({ path: out + '/' + name + '.png' });
    };
    await p.locator('[data-action=expoEnter]').click();
    await p.locator('[data-action=expoTicket]').click();
    await p.locator('[data-action=expoTab][data-tab=goods]').click();
    assert.match(await p.locator('#view-expo').innerText(), /25%おトク/);
    const goods = p.locator('#view-expo .list').filter({ has: p.locator('[data-action=expoBulk]') });
    await goods.evaluate(el => el.scrollIntoView({ block: 'center' }));
    await goods.screenshot({ path: out + '/expo-goods.png' });
    await open('cricketS');
    assert.equal(await input.inputValue(), '30');
    assert.equal(await price(), '9 コイン');
    await p.locator('#cricketMore').click();
    assert.equal(await input.inputValue(), '31');
    await p.locator('#cricketLess').click();
    assert.equal(await input.inputValue(), '30');
    await input.fill('1');
    assert.equal(await price(), '1 コイン');
    assert.ok(await p.locator('#cricketLess').isDisabled());
    for (const v of ['', '0', '-3', '1.5', '1e3', 'あ', '999999999999999999', '3000']) {
      await input.fill(v);
      assert.ok(await buy.isDisabled(), v);
    }
    await p.locator('#sheetBody [data-action=closeSheet]').click();
    assert.deepEqual(await state(), [800, 20, 35, 0, 0]);
    await open('cricketS');
    await p.locator('.bulk-presets [data-count="500"]').click();
    assert.equal(await input.inputValue(), '500');
    assert.equal(await price(), '150 コイン');
    await shot('expo-crickets');
    await buy.evaluate(btn => { btn.click(); btn.click(); });
    assert.deepEqual(await state(), [650, 520, 35, 0, 0]);
    await open('cricket');
    assert.equal(await price(), '11 コイン');
    await input.fill('１２３');
    assert.equal(await price(), '46 コイン');
    await buy.click();
    assert.deepEqual(await state(), [604, 520, 158, 0, 0]);
    await open('dubia'); await open('calc');
    assert.deepEqual(await state(), [552, 520, 158, 30, 600]);
    await p.waitForFunction(() => JSON.parse(localStorage.getItem('leopa-together-v1'))?.coins === 552);
    await p.reload();
    await p.waitForFunction(() => window.__leopaState?.()?.welcomed);
    assert.deepEqual(await state(), [552, 520, 158, 30, 600]);
    await p.evaluate(() => { const s = __leopaState(); s.kids = true; s.coins = 3; });
    await p.locator('[data-action=expoEnter]').click();
    await p.locator('[data-action=expoTab][data-tab=goods]').click();
    await p.setViewportSize({ width: 320, height: 640 });
    await open('cricketS');
    assert.ok(await buy.isDisabled());
    await input.fill('10');
    await shot('expo-crickets-kids');
    assert.doesNotMatch(await p.locator('#sheetBody').innerText(), /[一-鿿]/);
    await buy.click();
    assert.deepEqual(await state(), [0, 530, 158, 30, 600]);
    await p.evaluate(() => { __leopaState().coins = 80; });
    await open('cricket');
    await p.evaluate(() => { window.expoNow = new Date('2026-10-04T22:00:00').getTime(); document.querySelector('[data-action=expoCricketBuy]').click(); });
    assert.deepEqual(await state(), [80, 530, 158, 30, 600]);
    assert.deepEqual(errors, []);
    console.log('日曜のコオロギS・Mの数量指定、25%引き、取消、連打、不正値、残高、保存、他の品、ひらがな、閉場 OK');
    console.log('[]');
  } finally { await b.close(); }
})().catch(e => { console.error(e); process.exit(1); });

const assert = require('node:assert/strict'), fs = require('node:fs');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const OUT = process.argv[2] || '/tmp/leopa-tests';
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/chromium' });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.addInitScript(() => {
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (kind, ...args) { return kind.includes('webgl') ? null : get.call(this, kind, ...args); };
    });
    const app = fs.readFileSync(__dirname + '/../../js/app.js', 'utf8').replace(/\}\)\(\);\s*$/, 'window.incubatorTest = {saveNow, renderView, tick, statusOf};})();');
    await page.route('**/js/app.js', r => r.fulfill({ contentType: 'application/javascript', body: app }));
    await page.goto(process.env.BASE || 'http://localhost:8123');
    await require('./start.js')(page);
    const eggs = page.locator('[data-view=eggs]');
    const shop = page.locator('[data-view=shop]');
    const other = page.locator('#view-shop [data-action=shopTab][data-tab=other]');
    const openUpgrades = async () => { await shop.click(); await other.click(); };
    const upgrade = page.locator('#view-shop [data-action=incubatorUpgrade]');
    const buy = page.locator('[data-action=buyIncubatorUpgrade]');
    const sheet = page.locator('#sheetBody');
    const account = () => page.evaluate(() => { const s = __leopaState(); return [s.incubatorSlots, s.coins]; });
    await eggs.click();
    assert.match(await page.locator('#view-eggs h2').allTextContents().then(parts => parts.join(' ')), /0 \/ 12/);
    assert.equal(await page.locator('#view-eggs [data-action=incubatorUpgrade]').count(), 0);
    await shop.click();
    await page.locator('#view-shop [data-action=shopTab][data-tab=food]').click();
    assert.equal(await upgrade.count(), 0);
    await other.click();
    assert.equal(await upgrade.isDisabled(), true);

    // 保存済みの卵と産卵床の卵が一緒に上限に達した、拡張前のセーブを読み込む。
    const initialCoins = 34500; // 12枠から40枠まで全14回の購入に必要な合計
    const originalEggs = await page.evaluate(coins => {
      const s = __leopaState(), now = Date.now(), [mom, dad] = s.geckos;
      s.kids = false; s.tut = { step: 99 }; s.coins = coins; s.selected = mom.id;
      mom.sex = 'F'; dad.sex = 'M'; mom.gravid = { layAt: now - 1, dad: structuredClone(dad) };
      const egg = (_, i) => ({ id: 'old-' + i, laidAt: now, hatchAt: now + 86400000, genes: mom.genes, poly: mom.poly,
        tang: mom.tang, sex: 'F', temp: 29.5, mom: mom.name, dad: dad.name, gen: 2 });
      const batch = Array.from({ length: 12 }, egg);
      s.eggs = batch.slice(0, 10); s.layBox = batch.slice(10); delete s.incubatorSlots;
      incubatorTest.saveNow();
      return s.eggs.map(e => [e.id, e.hatchAt]);
    }, initialCoins);
    await page.reload();
    await eggs.click();
    assert.deepEqual(await account(), [12, initialCoins]);
    assert.equal(await page.locator('.egg-card').count(), 10);
    assert.match(await page.locator('#view-eggs').textContent(), /インキュベーターが空くのを待っています/);
    assert.match(await page.evaluate(() => incubatorTest.statusOf(__leopaState().geckos[0], Date.now()).text), /満杯/);

    await openUpgrades();
    await page.waitForFunction(() => !document.querySelector('#toast').classList.contains('show'));
    assert.match(await upgrade.textContent(), /最大40こまで/);
    await upgrade.scrollIntoViewIfNeeded();
    await page.screenshot({ path: OUT + '/incubator-shop.png', animations: 'disabled' });
    await upgrade.click();
    assert.deepEqual(await account(), [12, initialCoins]);
    assert.match(await sheet.textContent(), /12こ → 14こ/);
    assert.match(await sheet.textContent(), /500コインを使います/);
    assert.match(await sheet.textContent(), /34,000コインになります/);
    await page.waitForFunction(() => document.activeElement === document.querySelector('#sheetBody [data-action=closeSheet]'));
    await page.screenshot({ path: OUT + '/incubator-confirm.png', animations: 'disabled' });
    await sheet.getByRole('button', { name: 'やめる' }).click();
    assert.deepEqual(await account(), [12, initialCoins]);

    // 確認中に残高が変わっても、確定時に残高を確かめる。
    await upgrade.click();
    await page.evaluate(() => { __leopaState().coins = 499; });
    await buy.click();
    assert.deepEqual(await account(), [12, 499]);
    assert.equal(await upgrade.isDisabled(), true);
    await page.evaluate(coins => { __leopaState().coins = coins; incubatorTest.renderView(); }, initialCoins);

    await upgrade.click();
    await buy.evaluate(button => { button.click(); button.click(); });
    assert.deepEqual(await account(), [14, 34000]);
    assert.equal(await buy.count(), 0);
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('leopa-together-v1')).incubatorSlots), 14);
    assert.match(await upgrade.locator('.price').textContent(), /1,000/);
    await eggs.click();
    await page.evaluate(() => incubatorTest.tick());
    assert.equal(await page.evaluate(() => __leopaState().layBox.length), 4);
    await page.locator('[data-action=eggMark]').click();
    await page.locator('[data-action=eggMove]').click();
    assert.equal(await page.locator('.egg-card').count(), 14);
    assert.deepEqual(await page.evaluate(() => __leopaState().eggs.slice(0, 10).map(e => [e.id, e.hatchAt])), originalEggs);

    await page.reload();
    await eggs.click();
    assert.deepEqual(await account(), [14, 34000]);
    assert.equal(await page.locator('.egg-card').count(), 14);
    await openUpgrades();
    await page.evaluate(() => { __leopaState().kids = true; incubatorTest.renderView(); });
    await upgrade.click();
    await page.waitForFunction(() => document.querySelector('#sheetBody h3').textContent.includes('ひろげますか'));
    assert.equal(await buy.textContent(), 'かう');
    assert.match(await sheet.textContent(), /1,000こいんをつかいます/);
    await page.keyboard.press('Escape');
    assert.deepEqual(await account(), [14, 34000]);
    await page.evaluate(() => { __leopaState().kids = false; incubatorTest.renderView(); });

    let coins = 34000;
    const earlyPrices = { 16: 1000, 18: 1500, 20: 2000, 22: 2500 };
    for (let slots = 16; slots <= 40; slots += 2) {
      const price = earlyPrices[slots] ?? 3000;
      const amount = price.toLocaleString('ja-JP');
      if (slots === 26 || slots === 40) {
        // 旧上限と最後の購入直前に再開しても、枠数・残高が保たれる。
        await page.reload();
        assert.deepEqual(await account(), slots === 26 ? [24, 24000] : [38, 3000]);
        await openUpgrades();
      }
      if (slots === 40) {
        await page.evaluate(() => { __leopaState().coins = 2999; incubatorTest.renderView(); });
        assert.equal(await upgrade.isDisabled(), true);
        await page.evaluate(() => { __leopaState().coins = 3000; incubatorTest.renderView(); });
        await page.waitForFunction(() => !document.querySelector('#toast').classList.contains('show'));
      }
      assert.equal(await upgrade.locator('.price').textContent(), amount + 'コイン');
      await upgrade.click();
      const confirmation = await sheet.textContent();
      assert.ok(confirmation.includes(`${slots - 2}こ → ${slots}こ`));
      assert.ok(confirmation.includes(amount + 'コインを使います'));
      assert.ok(confirmation.includes(`購入後は ${(coins - price).toLocaleString('ja-JP')}コイン`));
      if (slots === 40) {
        await page.waitForFunction(() => document.activeElement === document.querySelector('#sheetBody [data-action=closeSheet]'));
        await page.screenshot({ path: OUT + '/incubator-40-confirm.png', animations: 'disabled' });
      }
      await buy.click();
      coins -= price;
      assert.deepEqual(await account(), [slots, coins]);
    }
    assert.match(await page.locator('#view-shop').textContent(), /最大の40こ/);
    assert.equal(await upgrade.count(), 0);
    // 残り1枠では産卵を待ち、もう1枠が空いたら産卵と卵の移動ができる。
    await eggs.click();
    await page.evaluate(() => {
      const s = __leopaState(), [mom, dad] = s.geckos;
      while (s.eggs.length < 39) s.eggs.push({ ...s.eggs[0], id: 'extra-' + s.eggs.length });
      mom.gravid = { layAt: Date.now() - 1, dad: structuredClone(dad) };
      incubatorTest.tick();
    });
    assert.equal(await page.evaluate(() => __leopaState().layBox.length), 0);
    await page.evaluate(() => { __leopaState().eggs.pop(); incubatorTest.tick(); });
    assert.equal(await page.evaluate(() => __leopaState().layBox.length), 2);
    await page.locator('[data-action=eggMark]').click();
    await page.locator('[data-action=eggMove]').click();
    assert.equal(await page.locator('.egg-card').count(), 40);
    assert.deepEqual(await account(), [40, 0]);
    const full = await page.evaluate(async () => {
      await incubatorTest.saveNow();
      return __leopaState().eggs.map(e => [e.id, e.hatchAt]);
    });
    assert.deepEqual(full.slice(0, 10), originalEggs);
    await page.reload();
    await eggs.click();
    assert.deepEqual(await account(), [40, 0]);
    assert.deepEqual(await page.evaluate(() => __leopaState().eggs.map(e => [e.id, e.hatchAt])), full);
    assert.equal(await page.locator('.egg-card').count(), 40);
    assert.match(await page.locator('#view-eggs').textContent(), /40 \/ 40/);
    await page.waitForFunction(() => !document.querySelector('#toast').classList.contains('show'));
    await page.screenshot({ path: OUT + '/incubator-40.png', animations: 'disabled' });
    assert.deepEqual(errors, []);
    console.log('ショップのそのほかでインキュベーター拡張・購入確認・残高・全価格・40枠上限・3,000コイン上限・満杯の再読込・卵の移動・旧セーブ・ひらがな OK');
    console.log('[]');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });

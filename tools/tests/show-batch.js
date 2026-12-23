const assert = require('node:assert/strict'), fs = require('node:fs');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const OUT = process.argv[2] || '/tmp/leopa-tests';
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/chromium' });
  try {
    const p = await browser.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    const errors = [];
    p.on('pageerror', e => errors.push(String(e)));
    await p.addInitScript(() => {
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (k, ...args) { return k.includes('webgl') ? null : get.call(this, k, ...args); };
    });
    const code = fs.readFileSync(__dirname + '/../../js/app.js', 'utf8')
      .replace(/\}\)\(\);\s*$/, 'window.T = { actions: ACTIONS, saveNow, simulate, todayKey, reset: s => S = structuredClone(s) };})();');
    await p.route('**/js/app.js', r => r.fulfill({ contentType: 'application/javascript', body: code }));
    await p.goto(process.env.BASE || 'http://localhost:8123');
    await require('./start.js')(p);
    await p.locator('[data-view=dex]').click();
    await p.locator('[data-action=dexTab][data-tab=show]').click();
    const start = await p.evaluate(() => {
      const s = __leopaState(), g = s.geckos[0];
      s.geckos = ['ひなた', 'レモン', 'あんず', 'しろまる', 'ベビー', 'もなか'].map((name, i) => ({
        ...structuredClone(g), name, id: 'g' + (i + 1), growth: i === 4 ? 10 : 160,
        tang: i === 3 ? 0 : 100, showDay: i === 5 ? T.todayKey() : '',
        // どの日の部門でも星が分かれるよう、無地とSHTCTBの成立を避ける。
        genes: LeopaGenetics.normGenes(i === 3 ? { snow: 2, ecl: 2, alb: 2 } : {}),
        poly: { ...g.poly, mel: 8, spots: i === 3 ? 100 : 30, head: i === 3 ? 100 : 0, carrot: i === 3 ? 0 : 100,
          lav: i === 3 ? 100 : 0, aberrant: i === 3 ? 0 : 100, blotch: i === 3 ? 0 : 100 },
      }));
      s.cases = 6; s.tut = { step: 99 }; s.showRec = { champ: 0 }; T.simulate(Date.now());
      return s;
    });
    const click = action => p.locator('#sheetBody [data-action=' + action + ']').first().click();
    const menu = lv => p.locator('#view-dex [data-action=showMenu][data-lv="' + lv + '"]').click();
    const shot = async file => {
      await p.waitForSelector('#toast.show', { state: 'detached' });
      await p.waitForTimeout(320);
      await p.locator('#sheetBody').screenshot({ path: OUT + '/' + file + '.png' });
      assert.ok(await p.locator('#sheetBody').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    };
    const stats = () => p.evaluate(() => {
      const s = __leopaState();
      return { coins: s.coins, rec: s.showRec, shows: s.shows, days: s.geckos.map(g => g.showDay),
        notes: Object.values(s.albums).map(a => a.entries.map(e => e.text)) };
    });
    const before = await stats();
    await menu(0);
    await shot('show-groups');
    assert.equal(await p.locator('[data-action=showConfirm]').count(), 1);
    await click('showConfirm');
    assert.deepEqual(await p.locator('#showList b').allTextContents().then(a => a.map(t => t.split(' ')[0])), ['ひなた', 'レモン', 'あんず']);
    await shot('show-confirm');
    await click('showMenu');
    assert.deepEqual(await stats(), before);
    await click('showConfirm');
    await p.evaluate(() => { __leopaState().geckos[0].showDay = T.todayKey(); });
    await click('showBatch');
    assert.equal((await stats()).coins, before.coins);
    assert.equal((await stats()).shows, before.shows);
    await p.evaluate(s => T.reset(s), start);
    await menu(0); await click('showConfirm');
    await p.evaluate(() => { const button = document.querySelector('[data-action=showBatch]'); button.click(); T.actions.showBatch(button); });
    await shot('show-results');
    const batch = await stats();
    assert.equal(batch.shows.length, 3);
    assert.deepEqual(batch.days.slice(3), before.days.slice(3));
    await click('closeSheet');
    await menu(1);
    assert.equal(await p.locator('[data-action=showEnter]:enabled').count(), 1);
    await click('closeSheet');
    await p.evaluate(s => T.reset(s), start);
    for (let i = 1; i <= 3; i++) {
      await menu(0);
      await p.locator('[data-action=showEnter][data-id=g' + i + ']').click();
      await click('closeSheet');
    }
    assert.deepEqual(await stats(), batch);
    await p.evaluate(() => T.saveNow());
    await p.reload(); await p.waitForFunction(() => window.T);
    assert.deepEqual(await stats(), batch);
    await p.evaluate(s => { T.reset(s); T.actions.showMenu({ dataset: { lv: 'champ' } }); }, start);
    assert.equal(await p.locator('[data-action=showConfirm]').count(), 0);
    await p.evaluate(() => { __leopaState().kids = true; LKids.set(true); T.actions.showMenu({ dataset: { lv: '2' } }); });
    for (const action of ['showConfirm', 'showBatch', 'closeSheet']) {
      assert.doesNotMatch(await p.locator('#sheetBody').innerText(), /[一-龯]/);
      await click(action);
    }
    assert.deepEqual(errors, []);
    console.log('星・除外・確認・取消・再検査・連打・個別と同じ結果・再読込・チャンピオン・ひらがな OK\n[]');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });

// 初回の操作・食後の注意・飼育ノート・絞り込みとページの復帰。
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict'), fs = require('node:fs');
const out = process.argv[2] || '/tmp/leopa-tests';
fs.mkdirSync(out, { recursive: true });
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/chromium' });
  try {
    const p = await b.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    const errors = [];
    p.on('pageerror', e => errors.push(String(e)));
    await p.addInitScript(() => {
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (k, ...a) { return k.includes('webgl') ? null : get.call(this, k, ...a); };
      window.setInterval = () => 1;
    });
    const src = fs.readFileSync(__dirname + '/../../js/app.js', 'utf8')
      .replace(/\}\)\(\);\s*$/, 'window.T={actions:ACTIONS,renderView,awaySummary,saveNow,closeSheet};})();');
    await p.route('**/js/app.js', r => r.fulfill({ body: src, contentType: 'text/javascript' }));
    await p.goto(process.env.BASE || 'http://localhost:8123');
    await require('./start.js')(p);
    const tap = sel => p.locator(sel).first().click({ timeout: 5000 });
    const action = key => tap('[data-action=' + key + ']:visible');
    const mode = kids => p.evaluate(k => { __leopaState().kids = k; T.renderView(); }, kids);
    const cleanText = async sel => {
      const text = await p.locator(sel).innerText();
      assert.doesNotMatch(text, /[一-龯々]/, text);
    };
    async function layout(step) {
      for (const kids of [true, false]) {
        await mode(kids);
        if (kids) await cleanText('.coach');
        // スマホの文字拡大に近い条件も確認。ガイドと操作ボタンの文字を125%にする。
        for (const enlarged of [false, true]) {
          const sizeStyle = enlarged && await p.addStyleTag({ content:
            '.coach p,.act.care,.coach .act{font-size:17.5px!important}.coach-step{font-size:14px!important}' });
          for (const [width, height] of [[320, 568], [360, 640], [360, 740], [390, 844], [430, 932]]) {
            await p.setViewportSize({ width, height });
            const rects = await p.evaluate(() => {
              window.scrollTo(0, 0);
              const rect = sel => document.querySelector(sel).getBoundingClientRect();
              return [rect('.coach').bottom, rect('.tabbar').top, document.documentElement.scrollWidth, rect('#caseInfo .actions').top];
            });
            assert.ok(rects[0] <= rects[1] && rects[2] <= width && rects[3] >= 0, JSON.stringify({ step, kids, enlarged, width, rects }));
          }
          if (sizeStyle) await sizeStyle.evaluate(el => el.remove());
        }
      }
      await p.setViewportSize({ width: 390, height: 844 });
    }
    assert.equal(await p.locator('.flat-tank .gsvg').count(), 1);
    assert.equal(await p.locator('#caseTools').isVisible(), false);
    // 3Dケースにだけある見かたの切替も表示して、一番場所をとる状態で検査。
    const controls = await p.addStyleTag({ content: '#caseTools{display:grid!important}' });
    await layout(0);
    await tap('#caseInfo [data-action=feedMenu]');
    await tap('[data-action=feed][data-kind=cricketS]:not([data-bulk])');
    await layout(1);
    await action('handle');
    await p.waitForSelector('.care-warn');
    await action('careWait');
    const before = await p.evaluate(() => {
      const s = __leopaState();
      return [s.coins, s.food.cricket, s.daily.cleaned, s.daily.handled];
    });
    await action('clean'); await action('cleanCase');
    await layout(2);
    await controls.evaluate(el => el.remove());
    await p.evaluate(() => { T.actions.tutObserve(); T.actions.tutObserve(); T.saveNow(); });
    assert.deepEqual(await p.evaluate(() => {
      const s = __leopaState();
      return [s.coins, s.food.cricket, s.daily.cleaned, s.daily.handled, s.tut.step];
    }), [before[0] + 30, before[1] + 10, before[2], before[3], 3]);
    await p.reload();
    assert.equal(await p.locator('.coach').count(), 0);
    assert.equal(await p.locator('.flat-tank .gsvg').count(), 1);
    await action('noteToggle');
    assert.ok(await p.locator('#noteGroups p').count());
    await action('noteToggle');
    await p.evaluate(() => {
      const s = __leopaState(), now = Date.now();
      s.cases = 2500;
      s.geckos = Array.from({ length: 2500 }, (_, i) => ({ ...structuredClone(s.geckos[0]), id: 'test' + i,
        name: (i % 2 ? 'しろ' : 'くろ') + i, hunger: i % 5 ? 75 : 10, clean: i === 30 ? 40 : 100, poop: 0,
        waterAt: i === 40 ? now - 49 * 3600000 : now, sick: i === 40 ? { type: 'mouth', at: now } : null,
        shedUntil: i === 2 ? now + 600000 : 0 }));
      s.selected = 'test1';
      s.eggs = [{ id: 'egg1', mom: 'もち', dad: 'レオ', gen: 2, marked: true, temp: 29.5, laidAt: now - 100000, hatchAt: now - 1000 }];
      s.layBox = [{ id: 'egg2', marked: false }];
      T.renderView();
      T.awaySummary(now - 19 * 60000, now);
    });
    assert.equal(await p.locator('#noteGroups').isVisible(), false);
    await p.evaluate(() => T.awaySummary(Date.now() - 1200000, Date.now()));
    const group = k => '[data-action=noteGroup][data-filter=' + k + ']';
    assert.equal(await p.locator('.note-toggle b').innerText(), '501匹・卵 2こ');
    for (const [key, n] of Object.entries({ food: 500, water: 1, shed: 1, health: 1, clean: 1, ready: 1, laid: 1 })) {
      assert.equal(parseInt(await p.locator(group(key) + ' b').innerText()), n);
    }
    await p.addStyleTag({ content: '#toast{visibility:hidden}' });
    await p.screenshot({ path: out + '/note.png' });
    await mode(true); await cleanText('.care-note');
    await p.screenshot({ path: out + '/note-kids.png' });
    await mode(false);
    for (const [key, sel] of [['ready', '.egg-card.ready'], ['laid', '.laybox']]) {
      await tap(group(key));
      assert.ok(await p.locator(sel).evaluate(el => el.getBoundingClientRect().top < innerHeight && el.getBoundingClientRect().bottom > 0));
      await tap('[data-view=case]');
    }
    await tap(group('water'));
    assert.equal(await p.locator('[data-action=careSelect]').getAttribute('data-id'), 'test40');
    await tap('#sheetBody [data-action=closeSheet]');
    await tap(group('food'));
    await p.fill('#careSearch', 'シロ');
    assert.equal(await p.locator('#careCount').innerText(), '250 / 2500匹');
    await p.locator('#careRows select').first().selectOption('1');
    const row = p.locator('[data-action=careSelect]').nth(60);
    await row.scrollIntoViewIfNeeded();
    const top = await p.locator('#sheetBody').evaluate(el => el.scrollTop);
    await row.click();
    await action('careBack');
    assert.equal(await p.inputValue('#careSearch'), 'シロ');
    assert.equal(await p.locator('#careRows').getAttribute('data-page'), '1');
    assert.equal(await p.locator('[data-action=careFilter][data-filter=food]').getAttribute('aria-pressed'), 'true');
    assert.ok(Math.abs(await p.locator('#sheetBody').evaluate(el => el.scrollTop) - top) < 4);
    assert.deepEqual(errors, []);
    console.log('初回3段階・通常とひらがな各5画面幅・食後の注意・報酬1回・留守明け・卵と水替え・2500匹の絞り込みと位置の復帰 OK');
  } finally { await b.close(); }
})().catch(e => { console.error(e); process.exit(1); });

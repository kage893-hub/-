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
      .replace(/\}\)\(\);\s*$/, 'window.T = { actions: ACTIONS, saveNow, showScore, themeOf, SHOW_LEVELS, todayKey };})();');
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
    const fixture = await p.evaluate(() => {
      const s = __leopaState(), first = s.geckos[0], day = T.todayKey(), theme = T.themeOf(T.SHOW_LEVELS[1],day);
      if (theme.id !== 'pattern') throw Error('部門の固定');
      s.cases = 27; s.tut = {step:99}; s.shows = [];
      const scores = [], previous = [];
      s.geckos = Array.from({ length:27 }, (_,i) => {
        const v = [69,51,63,56,67,52][i % 6];
        const g = { ...structuredClone(first), name: i < 2 ? 'みかん' : 'レオパ' + (i+1), id:'g'+(i+1),
          growth: i % 2 ? 70 : 175, hunger:80, clean:100, tame:65, showDay:'' };
        g.poly.aberrant = g.poly.blotch = v;
        const score = T.showScore(g, theme, day).total;
        // 1点以上更新、初参加、同点、前回未満を混ぜる。別部門の点は影響しない。
        const last = [score-3,score-6,null,score,score+1,score-4][i % 6];
        g.showBest = {orange: 102};
        if (last != null) g.showBest.pattern = last;
        previous.push(last); scores.push(score);
        return g;
      });
      return {scores,previous,coins:s.coins};
    });
    const menu = () => p.evaluate(() => T.actions.showMenu({dataset:{lv:'1'}}));
    await menu();
    await click('showConfirm');
    const labels = await p.locator('#showList .row-main b').allTextContents();
    assert.ok(labels.some(t => t.startsWith('みかん #1 ')));
    await click('showBatch');
    const buttons = p.locator('.show-picks button');
    const results = await p.evaluate(() => {
      const s = __leopaState();
      return { best:s.geckos.map(g=>g.showBest), coins:s.coins, entries:s.shows };
    });
    const winners = results.entries.filter(r => r.rank <= 3).length;
    const improved = fixture.previous.filter((v,i) => v != null && fixture.scores[i] > v).length;
    assert.ok(winners && winners < 27 && improved === 14);
    assert.equal(results.coins, fixture.coins + results.entries.reduce((s,r) => s + r.coins,0));
    assert.deepEqual(results.best, fixture.scores.map((v,i) => ({orange:102,pattern:Math.max(v,fixture.previous[i] ?? v)})));
    assert.deepEqual(await buttons.locator('b').allTextContents(),[27,winners,improved].map(n=>n+'匹'));
    await shot('品評会の結果');
    const rows = () => p.locator('.show-placing').evaluateAll(els => els.map(el => ({
      name:el.querySelector('.row-main b').textContent, rank:parseInt(el.querySelector('.place').textContent),
      best:el.querySelector('.show-new-best')?.textContent || '',
    })));
    const page1 = await rows();
    assert.equal(page1.length,20);
    await p.locator('#showList select').first().selectOption('1');
    const all = [...page1,...await rows()];
    assert.equal(new Set(all.map(r=>r.name)).size,27);
    const priorities = all.map(r => r.rank <= 3 ? 0 : r.best ? 1 : 2);
    assert.deepEqual(priorities, [...priorities].sort());
    assert.ok(priorities.includes(1));
    await buttons.nth(1).click();
    assert.ok((await rows()).every(r=>r.rank <= 3));
    await buttons.nth(2).click();
    const pb = await rows();
    assert.equal(pb.length,improved);
    assert.ok(pb.some(r=>r.rank>3));
    assert.ok(pb.every(r=>/自己ベスト.*点 → .*点/.test(r.best)));
    for (const n of [1,2]) assert.ok(pb.some(r=>r.name==='みかん #'+n));
    await shot('自己ベスト');
    await p.setViewportSize({width:320,height:568});
    await p.evaluate(() => { __leopaState().kids=true; LKids.set(true); });
    await buttons.nth(0).click();
    await shot('品評会320');
    assert.deepEqual(await p.evaluate(()=>__leopaState().shows), results.entries);
    await p.evaluate(async () => {
      const s = __leopaState();
      s.kids = false; LKids.set(false);
      s.geckos[1].showDay = ''; s.geckos[1].showBest.pattern -= 1;
      s.geckos[2].showBest.invalid = 999; s.geckos[2].showBest.lav = '不正値';
      await T.saveNow();
    });
    await p.reload();
    await p.waitForFunction(()=>!!window.T);
    assert.deepEqual(await p.evaluate(()=>__leopaState().geckos[2].showBest),results.best[2]);
    await menu(); await p.locator('[data-action=showEnter][data-id=g2]').click();
    assert.match(await p.locator('.show-new-best').innerText(), /自己ベスト更新/);
    assert.equal(await p.evaluate(()=>__leopaState().geckos[1].showBest.pattern), fixture.scores[1]);
    assert.deepEqual(errors,[]);
    console.log('入賞順・自己ベストと前の最高点・同点・同名・初参加・別部門・絞り込み・報酬・保存・個別出品 OK\n[]');
  } finally { await b.close(); }
})().catch(e=>{ console.error(e); process.exit(1); });

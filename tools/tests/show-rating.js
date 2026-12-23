// 部門別の見た目と、図鑑の条件に基づく総合評価。出品画面と実際の審査を突き合わせる。
const assert = require('node:assert/strict'), fs = require('node:fs');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const out = process.argv[2] || '/tmp/leopa-tests';
fs.mkdirSync(out, { recursive: true });

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/chromium' });
  try {
    const p = await browser.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    const errors = [];
    p.on('pageerror', e => errors.push(String(e)));
    await p.addInitScript(() => {
      const RealDate = Date;
      window.now = new RealDate('2026-10-06T14:00:00').getTime(); // 地方大会が総合部門
      window.Date = class extends RealDate {
        constructor(...args) { super(...(args.length ? args : [now])); }
        static now() { return now; }
      };
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (k, ...a) { return k.includes('webgl') ? null : get.call(this, k, ...a); };
    });
    const code = fs.readFileSync(__dirname + '/../../js/app.js', 'utf8')
      .replace(/\}\)\(\);\s*$/, 'window.T = { SHOW_THEMES, showRating, showScore, showStars, todayKey, actions: ACTIONS };})();');
    await p.route('**/js/app.js', r => r.fulfill({ contentType: 'application/javascript', body: code }));
    await p.goto(process.env.BASE || 'http://localhost:8123');
    await require('./start.js')(p);
    await p.addStyleTag({ content: '#toast { visibility:hidden }' });
    await p.evaluate(() => {
      const G = LeopaGenetics, s = __leopaState(), day = T.todayKey();
      const pet = (name, id = 'a', extra = {}) => {
        const rep = G.targetEntry(name).rep;
        return { ...structuredClone(s.geckos[0]), ...structuredClone(rep), id, name: id, genes: G.normGenes(rep.genes),
          growth: 260, clean: 100, hunger: 100, tame: 100, showDay: '', ...extra };
      };
      const byId = Object.fromEntries(T.SHOW_THEMES.map(th => [th.id, th]));
      function expect(g, id, expected) {
        const got = T.showScore(g, byId[id], day);
        if (got.base !== expected) throw Error([g.name, id, got.base, expected]);
        if (/[一-龯]/.test(LKids.conv(got.highlight))) throw Error(got.highlight);
      }
      for (const name of ['ブリザード', 'ブレイジングブリザード', 'ディアブロブランコ']) {
        const g = pet(name);
        for (let i = 0; i <= 100; i++) for (let j = 0; j <= 100; j++) {
          g.poly.spots = i; g.poly.head = j;
          if (T.showRating(g, byId.hypo).value !== 100) throw Error(name + 'の無地');
        }
        g.genes.bliz = 1;
        expect(g, 'hypo', 0);
      }
      for (const name of ['スーパーマックスノー', 'ギャラクシー', 'ブレイジングブリザード', 'ディアブロブランコ']) {
        for (const id of ['mono', 'lav']) {
          const g = pet(name, '雪', { tang: 0 });
          const high = T.showScore(g, byId[id], day).base;
          for (g.tang = 0; g.tang <= 100; g.tang++) expect(g, id, high);
        }
      }
      const black = pet('ブラックナイト');
      expect(black, 'rare', 95);
      black.poly.mel = 84; expect(black, 'rare', 39);
      black.poly.mel = 85; expect(black, 'rare', 85);
      black.genes.alb = 2; expect(black, 'rare', 55);
      const galaxy = pet('ギャラクシー');
      expect(galaxy, 'pattern', 93); expect(galaxy, 'rare', 90);
      galaxy.poly.spots = 69; expect(galaxy, 'pattern', 16);
      galaxy.poly.spots = 70; expect(galaxy, 'pattern', 85);
      galaxy.poly.aberrant = galaxy.poly.blotch = 100; expect(galaxy, 'pattern', 100);
      const line = pet('SHTCTB');
      expect(line, 'rare', 93); expect(line, 'hypo', 100);
      line.poly.head = G.THRESH.baldy; expect(line, 'rare', 59);
      expect(pet('サングロー'), 'rare', 93);
      const giant = pet('スーパージャイアント');
      for (let i = 0; i <= 5; i++) { giant.giantLine = i; expect(giant, 'rare', 60 + i * 5); }
      giant.secretMorph = 'yokozuna'; giant.hunger = 0; expect(giant, 'rare', 100);
      const phoenix = pet('ノーマル', '炎', { gen: 10, phoenixLine: 3 });
      expect(phoenix, 'orange', 12); expect(phoenix, 'rare', 42);
      phoenix.secretMorph = 'phoenix';
      expect(phoenix, 'orange', 100); expect(phoenix, 'rare', 100);
      const gold = pet('SHTCTB', '金', { secretMorph: 'gold' });
      expect(gold, 'orange', 95); expect(gold, 'rare', 95);
      gold.tang = gold.poly.carrot = 100; expect(gold, 'orange', 100);
      const star = pet('ギャラクシー', '星', { secretMorph: 'stardust' });
      star.poly.mel = 95; star.poly.spots = 90;
      expect(star, 'pattern', 100); expect(star, 'rare', 95);
      const prism = pet('ノーマル', '虹', { secretMorph: 'prism', genes: G.normGenes({ alb:2, bliz:2, snow:2, ecl:2, giant:2 }) });
      expect(prism, 'rare', 100); expect(prism, 'pattern', 95);
      // 図鑑の全見本と隠し5種。色や斑点を変えても従来の点、星を下回らない。
      for (const g of [...G.DEX.map(d => pet(d.id)), gold, star, prism, phoenix, giant]) {
        for (const v of [null, 0, 10, 49, 70, 90, 100]) {
          if (v !== null) { g.tang = v; g.poly.spots = 100 - v; g.poly.head = v; g.poly.carrot = v; }
          for (const th of T.SHOW_THEMES) {
            const old = Math.min(100, th.baseline(g)), rating = T.showRating(g, th), score = T.showScore(g, th, day);
            if (!(rating.value >= old && rating.value <= 100 && score.base === Math.round(rating.value) &&
              T.showStars(score.base) >= T.showStars(Math.round(old)))) throw Error([g.name, th.id, v]);
          }
        }
      }
      s.cases = 4; s.tut = { step: 99 }; s.shows = [];
      s.geckos = [pet('SHTCTB', 'あんず'), pet('ブラックナイト', 'a0', { name: 'くろみつ' }), pet('ディアブロブランコ', 'しらたま'), pet('ノーマル', 'もち')];
      s.selected = s.geckos[0].id;
    });
    const menu = () => p.evaluate(() => T.actions.showMenu({ dataset: { lv: '1' } }));
    const click = action => p.locator('#sheetBody [data-action=' + action + ']').first().click();
    const shot = async name => {
      await p.waitForTimeout(300);
      assert.ok(await p.locator('#sheetBody').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      await p.screenshot({ path: out + '/' + name + '.png' });
    };
    await p.locator('[data-view=dex]').click();
    await p.locator('[data-action=dexTab][data-tab=show]').click();
    await menu();
    assert.deepEqual(await p.locator('#showList .show-stars').allTextContents(), ['★★★★★','★★★★★','★★★★★','★★☆☆☆']);
    assert.match(await p.locator('#showList').innerText(), /全身の黒さ/);
    await shot('評価の理由');
    await click('showConfirm');
    assert.equal(await p.locator('#showList .row').count(), 3);
    // 確認のあとに特徴が変わったら、全員を再検査して取り消す。
    await p.evaluate(() => { __leopaState().geckos[1].poly.mel = 84; });
    await click('showBatch');
    assert.equal(await p.evaluate(() => __leopaState().shows.length), 0);
    await p.evaluate(() => { __leopaState().geckos[1].poly.mel = 95; });
    await menu(); await click('showConfirm'); await click('showBatch');
    assert.match(await p.locator('#showList').innerText(), /全身の黒さ/);
    const results = await p.evaluate(() => __leopaState().shows);
    assert.equal(results.length, 3);
    await click('closeSheet');
    await p.evaluate(() => { __leopaState().geckos[1].showDay = ''; });
    await menu(); await click('showEnter');
    assert.deepEqual(await p.evaluate(() => __leopaState().shows.at(-1)), results.find(x => x.name === 'くろみつ'));
    assert.match(await p.locator('.show-result').innerText(), /全身の黒さ/);
    await shot('総合部門');
    await click('closeSheet');
    await p.setViewportSize({ width: 320, height: 568 });
    await p.evaluate(() => { const s = __leopaState(); s.kids = true; LKids.set(true); s.geckos.forEach(g => g.showDay = ''); });
    await menu();
    assert.doesNotMatch(await p.locator('#sheetBody').innerText(), /[一-龯]/);
    await shot('評価の理由320');
    await click('closeSheet');
    // 日曜のチャンピオン大会でも同じ評価。今週の2匹目を出品しても賞金は増えない。
    await p.evaluate(() => {
      const s = __leopaState();
      s.kids = false; LKids.set(false);
      window.now = s.lastTick = new Date('2026-10-25T14:00:00').getTime();
      T.actions.showMenu({ dataset: { lv: 'champ' } });
    });
    assert.equal(await p.locator('[data-action=showConfirm]').count(), 0);
    assert.match(await p.locator('#showList [data-id=a0]').innerText(), /全身の黒さ/);
    await click('showEnter');
    const champ = await p.evaluate(() => {
      const s = __leopaState(), count = s.shows.length, coins = s.coins;
      T.actions.showEnter({ dataset: { lv: 'champ', id: s.geckos[0].id } });
      return [s.expo.champ, s.shows.at(-1).name, s.shows.length - count, s.coins - coins];
    });
    assert.deepEqual(champ, [true, 'くろみつ', 0, 0]);
    assert.deepEqual(errors, []);
    console.log('35種・6部門・無地30,603通り・発現の境界・得点と星の下限・確認後の変更・個別と一括・ひらがな OK');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });

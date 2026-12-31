// 家族アルバム。旧記録、同名、旅立ち、目標とふ化の一連の操作を検査する。
const assert = require('node:assert/strict'), fs = require('node:fs');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const G = require('../../js/genetics.js');
require('../../js/compare.js');
const out = process.argv[2] || '/tmp/leopa-tests';
fs.mkdirSync(out, { recursive: true });

// 片方が持っているだけで親を断定しない。子の数であり得る組み合わせを全て照合する。
for (let m = 0; m <= 2; m++) for (let d = 0; d <= 2; d++) for (let c = 0; c <= 2; c++) {
  const record = snow => ({ genes: { snow } });
  const row = LeopaCompare.inheritance({ mom: record(m), dad: record(d), child: record(c) })[0];
  const paths = [];
  for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) {
    if (Number(a < m) + Number(b < d) === c) paths.push(a < m ? 'mom' : 'dad');
  }
  assert.equal(row.p, paths.length / 4);
  assert.equal(row.origin, c === 1 && new Set(paths).size === 1 ? paths[0] : '');
}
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
    const code = fs.readFileSync(__dirname + '/../../js/app.js', 'utf8')
      .replace(/\}\)\(\);\s*$/, 'window.T = { a: ACTIONS, snap, hatch, saveBreedingGoal, saveNow, openAlbum, renderView, closeSheet };})();');
    await p.route('**/js/app.js', r => r.fulfill({ body: code, contentType: 'application/javascript' }));
    await p.goto(process.env.BASE || 'http://localhost:8123');
    await require('./start.js')(p);
    const tap = sel => p.locator(sel).first().click({ timeout: 7000 });
    const choose = value => tap('#comparison [data-value=' + value + ']');
    const compare = () => tap('#sheetBody [data-action=compare]');
    const back = () => tap('.cmp-heading [data-cmp=back]');
    const shot = title => p.screenshot({ path: out + '/比較-' + title + '.png' });
    await p.addStyleTag({ content: '#toast{visibility:hidden}' });
    const parents = await p.evaluate(() => {
      const s = __leopaState(), G = LeopaGenetics, now = Date.now();
      const mom = s.geckos.find(g => g.sex === 'F'), dad = s.geckos.find(g => g.sex === 'M');
      s.tut = { step: 99 }; s.cases = 5; s.selected = mom.id;
      Object.assign(mom, { name: 'ゆき', growth: 152, growth0: 60, genes: G.normGenes({ snow: 1, alb: 1 }), seed: 333 });
      Object.assign(dad, { name: 'ゆき', growth: 160, genes: G.normGenes({ alb: 1 }), seed: 444 });
      T.saveBreedingGoal('マックスノー', mom.id, dad.id);
      for (let i = 0; i < 3; i++) s.eggs.push({ id: 'egg' + i, genes: G.normGenes({ snow: 1, alb: 1 }),
        tang: 25, poly: mom.poly, sex: 'F', gen: 2, temp: 29.5, mom: mom.name, dad: dad.name,
        pmom: i === 1 ? null : T.snap(mom, 1), pdad: T.snap(dad, 1), laidAt: now - 100000, hatchAt: now - [200, 100, 140][i] });
      T.hatch('egg0');
      return [mom.id, dad.id];
    });
    await p.waitForSelector('#renameInput');
    const id = await p.locator('#renameForm').getAttribute('data-id');
    await p.fill('#renameInput', 'しずく');
    await tap('[data-choice=compare]');
    assert.equal(await p.locator('.cmp-info b').last().innerText(), 'しずく');
    assert.match(await p.locator('.cmp-note').innerText(), /お母さんから1つ/);
    const state = () => p.evaluate(() => {
      const s = __leopaState();
      return JSON.stringify([s.geckos, s.eggs, s.stats, s.coins, s.breedingGoals, s.albums, s.selected, s.dex, s.secretDex]);
    });
    const before = await state();
    const picture = () => p.locator('.cmp-pictures svg').first().innerHTML();
    const mother = await picture();
    await choose('dad');
    assert.notEqual(await picture(), mother);
    await choose('mom');
    await choose('young'); await choose('adult');
    assert.match(await p.locator('.cmp-info').innerText(), /予想/);
    await choose('baby'); await choose('face'); await choose('growth');
    await choose('split');
    const slider = p.locator('.cmp-range');
    await slider.press('End');
    assert.equal(await p.locator('.cmp-pair').evaluate(el => el.style.getPropertyValue('--split')), '100%');
    await slider.press('Home');
    assert.equal(await slider.inputValue(), '0');
    await choose('split'); await choose('body'); await choose('mom');
    await tap('.cmp-genes summary');
    assert.equal(await p.locator('.cmp-genes tbody tr').count(), G.LOCI.length);
    assert.deepEqual(await p.locator('.cmp-genes tbody tr').first().locator('td').allInnerTexts(), ['1','0','1','50%']);
    await back();
    assert.equal(await state(), before, '比較によるふ化結果の変更');
    // ふ化後のケースからも開ける。次の卵は配列の順でなくふ化予定順。
    await tap('#caseInfo [data-action=compare]');
    await tap('#comparison [data-action=hatchNext]');
    await p.waitForSelector('#renameInput');
    assert.deepEqual(await p.evaluate(() => __leopaState().eggs.map(e => e.id)), ['egg1']);
    await p.fill('#renameInput', 'ふたりめ');
    await tap('#renameForm [data-choice=next]');
    await p.waitForSelector('#renameInput');
    assert.equal(await p.locator('#renameForm [data-choice=next]').count(), 0);
    await p.fill('#renameInput', 'みつご');
    await tap('#renameForm [data-choice=compare]');
    assert.equal(await p.locator('#comparison [data-value=mom]').count(), 0);
    assert.equal(await p.locator('#comparison [data-value=dad]').count(), 1);
    assert.match(await p.locator('#comparison').innerText(), /お母さんの姿の記録がありません/);
    await back();
    await p.evaluate(([mom, child]) => {
      const s = __leopaState();
      s.geckos.find(g => g.id === mom).name = 'みぞれ';
      s.geckos.find(g => g.id === child).growth = 144;
      T.a.rehome({ dataset: { id: mom } });
      T.a.rehome({ dataset: { id: child } });
      T.saveNow();
    }, [parents[0], id]);
    await p.reload();
    const goal = await p.evaluate(() => {
      const s = __leopaState();
      T.a.breedingGoals();
      if (s.stats.hatched !== 3 || s.eggs.length || !s.geckos.some(g => g.name === 'ふたりめ')) throw Error('連続ふ化');
      return s.breedingGoals[0];
    });
    assert.equal(goal.childId, id);
    assert.equal(goal.child, 'しずく');
    assert.equal(goal.prediction.mom, parents[0]);
    // スノー1コピーは50%。アルビノの発現を除いた図鑑目標は 50% × 75%。
    assert.equal(goal.prediction.p, 0.375);
    await compare();
    assert.match(await p.locator('.cmp-goal').innerText(), /みぞれ × ゆき[\s\S]*37\.5%/);
    await back(); assert.ok(await p.locator('.goal-card').isVisible());
    await p.evaluate(() => {
      const s = __leopaState(), goal = s.breedingGoals[0];
      goal.prediction.mom = s.geckos.find(g => g.name === 'ふたりめ').id;
      T.a.breedingGoals();
    });
    await compare();
    assert.match(await p.locator('.cmp-goal').innerText(), /別のペア/);
    await back();
    await p.evaluate(() => { delete __leopaState().breedingGoals[0].prediction; T.a.breedingGoals(); });
    await compare();
    assert.match(await p.locator('.cmp-goal').innerText(), /親の記録から再計算/);
    await back();
    await p.evaluate(() => { __leopaState().breedingGoals[0].dad = ''; T.a.breedingGoals(); });
    await compare();
    assert.match(await p.locator('.cmp-goal').innerText(), /予想の記録はありません/);
    await back();
    await p.evaluate(id => T.openAlbum(id), id);
    assert.match(await p.locator('#sheetBody').innerText(), /旅立ちました/);
    await compare(); await choose('growth');
    assert.match(await p.locator('.cmp-info').innerText(), /ふ化した頃 ・ ベビー/);
    assert.match(await p.locator('.cmp-info').innerText(), /最後の記録 ・ アダルト/);
    await back(); assert.ok(await p.locator('.album').isVisible());
    await p.evaluate(id => T.openAlbum(id), parents[0]);
    await compare(); assert.match(await p.locator('.cmp-info').innerText(), /お迎えの頃 ・ ヤング/);
    await back();
    await p.evaluate(id => T.a.family({ dataset: { id } }), id);
    await compare();
    assert.equal(await p.locator('.cmp-info b').first().innerText(), 'みぞれ');
    await back(); assert.ok(await p.locator('.lineage').isVisible());
    // 親の片方だけに、未発見の特殊な姿を含む古い記録がある。
    await p.evaluate(([mom, child]) => {
      const s = __leopaState();
      s.familyRecords[mom].secretMorph = 'gold';
      s.secretDex = {}; s.dex = {};
      T.a.family({ dataset: { id: child } });
    }, [parents[0], id]);
    assert.doesNotMatch(await p.locator('.lineage').innerText(), /ルミナゴールド/);
    await compare();
    assert.equal(await p.locator('[data-cmp=mode][data-value=mom]').count(), 0);
    await back();
    await p.evaluate(id => {
      const s = __leopaState();
      s.dex = Object.fromEntries(LeopaGenetics.DEX.map(d => [d.id, true]));
      s.secretDex.gold = true;
      T.a.family({ dataset: { id } });
    }, id);
    await compare(); assert.match(await p.locator('.cmp-info').innerText(), /ルミナゴールド/);
    await p.evaluate(([mom, child]) => {
      const s = __leopaState();
      delete s.familyRecords[mom].secretMorph;
      s.kids = true; T.renderView(); T.openAlbum(child);
    }, [parents[0], id]);
    await compare(); await tap('.cmp-genes summary');
    for (const [width, height] of [[320,568],[390,844],[430,932]]) {
      await p.setViewportSize({ width, height });
      for (const mode of ['dad','mom','growth']) {
        await choose(mode);
        const text = await p.locator('#comparison').innerText();
        assert.doesNotMatch(text, /[一-龯々]|おちちさん|けんどころ|じゅうねる|うけけい/, text);
        assert.match(text, /おとうさん/);
        const fits = await p.locator('#sheetBody').evaluate(el => el.scrollWidth <= el.clientWidth && el.offsetWidth <= innerWidth);
        assert.ok(fits, mode + width);
      }
    }
    await shot('ひらがな');
    assert.deepEqual(errors, []);
    console.log('親子の遺伝・同名・片親・連続ふ化・家系・旅立ち・予想保存・隠しモルフ・ひらがな OK\n[]');
  } finally { await b.close(); }
})().catch(e => { console.error(e); process.exit(1); });

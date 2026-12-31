// 血統の引き継ぎ、孵化の境界、図鑑と繁殖目標をゲーム画面から検査する。
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const G = require('../../js/genetics.js');
const out = process.argv[2] || '/tmp/leopa-tests';
const discovered = Object.fromEntries(G.PHOENIX.requires.map(id => [id, true]));
const dex = Object.fromEntries(G.DEX.map(d => [d.id, true]));

for (const line of [3, 5, 6, 7]) {
  assert.equal(G.phoenixChance(9, line, discovered), 0);
  assert.equal(G.phoenixChance(10, line, discovered), .30);
  assert.equal(G.phoenixChance(17, line, discovered), .30);
}
for (const line of [0, 1, 2, 4]) assert.equal(G.phoenixChance(15, line, discovered), 0);
for (const id of G.PHOENIX.requires) assert.equal(G.phoenixChance(10, 7, { ...discovered, [id]: false }), 0);
const eggs = Array.from({ length: 10000 }, (_, i) => ({ id: 'old' + i, laidAt: 1452100123 }));
const count = eggs.filter(e => G.phoenixEggRoll(e) < .30).length;
assert.ok(count > 2850 && count < 3150, count);
assert.equal(G.phoenixEggRoll({ ...eggs[0] }), G.phoenixEggRoll(eggs[0]));

async function run() {
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/chromium' });
  try {
    const p = await browser.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' }), errors = [];
    p.on('pageerror', e => errors.push(String(e)));
    await p.clock.setFixedTime(new Date('2026-12-05T12:00:00Z'));
    await p.addInitScript(() => {
      const context = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
        return kind.includes('webgl') ? null : context.call(this, kind, ...args);
      };
    });
    const app = fs.readFileSync(path.join(__dirname, '../../js/app.js'), 'utf8')
      .replace(/\}\)\(\);\s*$/, 'window._phoenixTest = { closeSheet, layEggs, migrate, saveNow };})();');
    await p.route('**/js/app.js', r => r.fulfill({ contentType: 'application/javascript', body: app }));
    await p.goto(process.env.BASE || 'http://localhost:8123');
    await require('./start.js')(p);
    await p.addStyleTag({ content: '#toast { display: none !important }' });
    const tab = view => p.locator('[data-action=tab][data-view=' + view + ']').click();
    const close = () => p.evaluate(() => _phoenixTest.closeSheet());
    const ordinary = await p.evaluate(() => {
      const s = __leopaState();
      s.cases = 22; s.tut = { step: 99 };
      return s.geckos.map(g => g.id);
    });
    await tab('dex');
    assert.equal(await p.locator('[data-target=phoenix]').count(), 0);
    await p.evaluate(({ discovered, dex }) => {
      const s = __leopaState(), now = Date.now(), { normGenes, normPoly } = LeopaGenetics;
      s.dex = dex; s.secretDex = { ...discovered }; delete s.secretDex.yokozuna;
      const [mom, dad] = s.geckos;
      const original = id => ({ id, name: id, seed: id.length, genes: normGenes({}), poly: normPoly(), parents: {} });
      s.familyRecords = {
        ancestorGold: { ...original('ancestorGold'), secretMorph: 'gold' },
        ancestorPrism: { ...original('ancestorPrism'), secretMorph: 'prism' },
        fusion: { ...original('fusion'), parents: { mom: 'ancestorGold', dad: 'ancestorPrism' } },
        later: { ...original('later'), parents: { mom: 'fusion' } },
      };
      const adult = { genes: normGenes({}), poly: normPoly(), growth: 195, hunger: 90, gravid: null, restUntil: 0 };
      Object.assign(mom, adult, { name: 'あさひ', sex: 'F', gen: 9, parents: { mom: { id: 'later', name: 'あかつき' } } });
      Object.assign(dad, adult, { name: 'よぞら', sex: 'M', gen: 7, secretMorph: 'stardust' });
      const offspring = { ...adult, hatched: true, sex: 'M', growth: 25, born: now, adopted: now };
      s.geckos.push({ ...offspring, id: 'young', name: 'まもなく', gen: 14, phoenixLine: 6, seed: 261 },
        { ...offspring, id: 'resting', name: 'おやすみ', gen: 15, growth: 160, restUntil: now + 100000, phoenixLine: 6, seed: 118 });
      const egg = (id, gen, phoenixLine, phoenixRoll) => ({ id, genes: normGenes({}), poly: normPoly(), tang: 22, gen, phoenixLine, phoenixRoll,
        sex: 'F', temp: 29.5, laidAt: now - 30000, hatchAt: now - 1, mom: 'あさひ', dad: 'よぞら' });
      s.eggs = [egg('locked', 10, 3, 0), egg('ninth', 9, 3, 0), egg('single', 10, 1, 0), egg('miss', 10, 3, .30),
        { ...egg('legacy', 10, undefined, undefined), pmom: { id: mom.id }, pdad: { id: dad.id } }];
      _phoenixTest.migrate(s);
    }, { discovered, dex });
    assert.deepEqual(await p.evaluate(() => __leopaState().geckos.slice(0, 2).map(g => g.phoenixLine)), [3, 4]);
    assert.equal(await p.evaluate(() => __leopaState().eggs.find(e => e.id === 'legacy').phoenixLine), 7);
    await tab('eggs'); await tab('dex');
    const hidden = p.locator('#secretDex .secret-dex-entry').filter({ has: p.locator('[data-target=phoenix]') });
    assert.equal(await hidden.locator('h4').innerText(), '？？？⑤');
    assert.match(await hidden.innerText(), /第10世代以降.*30%/);
    assert.doesNotMatch(await hidden.innerText(), /フェニックス|炎|黒曜石/);
    assert.equal(await hidden.locator('[data-secret-art], img, svg').count(), 0);
    await hidden.screenshot({ path: path.join(out, '？？？⑤の繁殖条件.png') });

    const hatch = async id => {
      await tab('eggs');
      await p.locator('[data-action=hatch][data-id=' + id + ']').click();
      await p.locator('#renameForm').waitFor();
      const title = await p.locator('.reveal h3').innerText();
      await close();
      return title;
    };
    assert.notEqual(await hatch('locked'), G.PHOENIX.name);
    await p.evaluate(() => { __leopaState().secretDex.yokozuna = true; });
    for (const id of ['ninth', 'single', 'miss']) assert.notEqual(await hatch(id), G.PHOENIX.name);
    await p.locator('[data-action=pairPlanner][data-mode=target]').click();
    await p.locator('#pairPlanTarget').selectOption('phoenix');
    const candidates = p.locator('#pairResults');
    await p.evaluate(() => { __leopaState().geckos[0].gen = 7; });
    await p.locator('[data-action=pairPlanMode][data-mode=target]').click();
    assert.match(await candidates.innerText(), /目標に近づくおすすめペア.*子は第8世代/s);
    assert.doesNotMatch(await candidates.innerText(), /30%|まもなく|おやすみ/);
    await p.evaluate(() => { __leopaState().geckos[0].gen = 9; });
    await p.locator('[data-action=pairPlanMode][data-mode=target]').click();
    assert.match(await candidates.innerText(), /いま組めるのは 1組/);
    assert.equal(await candidates.locator('.pair-candidates .pair-card').count(), 1);
    assert.ok(await candidates.locator('.pair-wait [data-action=pairFromPlan]:disabled').count());
    assert.match(await candidates.innerText(), /子は第10世代 ・ 血統 ①・②・③/);
    assert.match(await candidates.innerText(), /30%/);
    assert.doesNotMatch(await candidates.innerText(), /まもなく|おやすみ|フェニックス/);
    await candidates.locator('.pair-candidates [data-action=pairPlanChoose]').click();
    await p.locator('[data-action=goalSave]').click();
    await p.locator('[data-action=pairFromPlan]').click();
    const newbornEggs = await p.evaluate(() => {
      const s = __leopaState(), now = Date.now();
      _phoenixTest.layEggs(s.geckos[0], now);
      const eggs = s.layBox.map(e => ({ id: e.id, gen: e.gen, line: e.phoenixLine, father: e.pdad.phoenixLine, roll: e.phoenixRoll }));
      s.layBox.forEach((e, i) => { e.hatchAt = now - 1; e.phoenixRoll = i ? .13 : .299999; });
      _phoenixTest.saveNow();
      return eggs;
    });
    assert.equal(newbornEggs.length, 2);
    assert.ok(newbornEggs.every(e => e.gen === 10 && e.line === 7 && e.father === 4 && e.roll >= 0 && e.roll < 1));
    await p.reload(); await p.waitForFunction(() => window.__leopaState);
    await tab('eggs');
    await p.locator('[data-action=eggMark]').click();
    await p.locator('[data-action=eggMove]').click();
    for (const { id } of newbornEggs) assert.equal(await hatch(id), G.PHOENIX.name);
    assert.deepEqual(await p.evaluate(() => {
      const s = __leopaState(), children = s.geckos.filter(g => g.secretMorph === 'phoenix');
      const svg = (g, stage) => LeopaArt.gecko(g, { stage }).replace(/lg\d+/g, 'lg');
      return { registered: s.secretDex.phoenix, children: children.map(g => [g.gen, g.phoenixLine]),
        fixed: svg(children[0], 'baby') === svg(children[1], 'adult'),
        goal: s.breedingGoals.find(goal => goal.target === 'phoenix').childId === children[0].id,
        parents: children.map(g => [g.parents.mom.id, g.parents.dad.id]) };
    }), { registered: true, children: [[10, 7], [10, 7]], fixed: true, goal: true, parents: [ordinary, ordinary] });
    await tab('dex');
    assert.equal(await p.locator('[data-action=secretDexDetail][data-id=phoenix] b').innerText(), 'フェニックス');
    assert.equal(await p.getByRole('progressbar', { name: '図鑑の達成度' }).getAttribute('aria-valuenow'), '30');
    await p.locator('[data-action=dexTab][data-tab=rec]').click();
    assert.doesNotMatch(await p.locator('.achievement-grid').innerText(), /フェニックス/);
    assert.deepEqual(errors, []);
    console.log('フェニックスの血統の復元・第10世代・30%の境界・発見条件・二匹目・繁殖目標・固定柄・実績の対象外 OK');
    console.log('[]');
  } finally { await browser.close(); }
}

run().catch(e => { console.error(e); process.exit(1); });

const assert = require('node:assert/strict'), fs = require('fs');
const G = require('../../js/genetics.js');
const parent = (genes, tang = 15, poly = {}) => ({ genes: G.normGenes(genes), tang, poly: { ...G.DEX[0].rep.poly, ...poly } });
const chance = (a, b, id) => G.targetChance(parent(a), parent(b), id).p;
assert.equal(chance({ snow: 1 }, {}, 'マックスノー'), .5);
assert.equal(chance({ snow: 1 }, { snow: 1 }, 'スーパーマックスノー'), .25);
assert.equal(chance({ alb: 1 }, { alb: 1 }, 'トレンパーアルビノ'), .25);
assert.equal(chance({ alb: 2 }, {}, 'トレンパーアルビノ'), 0);
assert.equal(chance({ alb: 2 }, { bell: 2 }, 'ベルアルビノ'), 0);
assert.equal(chance({ alb: 2 }, { bell: 2 }, 'トレンパーアルビノ'), 0);
assert.equal(chance({ snow: 2 }, { snow: 2 }, 'スーパーマックスノー'), 1);
assert.equal(chance({ alb: 1, ecl: 1, bliz: 1 }, { alb: 1, ecl: 1, bliz: 1 }, 'ディアブロブランコ'), 1 / 64);
const orange = parent({ alb: 2, ecl: 2 }, 95), original = JSON.stringify(orange);
const line = G.targetChance(orange, orange, 'ラプター');
assert.equal(line.approximate, true); assert.ok(line.p > .7 && line.p < 1);
assert.deepEqual(G.targetChance(orange, orange, 'ラプター'), line);
assert.equal(JSON.stringify(orange), original);
for (const target of G.DEX) { const r = G.targetChance(orange, orange, target.id); assert.ok(Number.isFinite(r.p) && r.p >= 0 && r.p <= 1); }
// 4つとも境界の中央なら各50%。ブリザードにならない確率75%も掛かる。
const edgeA = parent({ bliz: 1 }, 68, { spots: 7, head: 9, carrot: 49 });
const edgeB = parent({ bliz: 1 }, 69, { spots: 8, head: 10, carrot: 50 });
assert.ok(Math.abs(G.targetChance(edgeA, edgeB, 'SHTCTB').p - 3 / 64) < 1e-7);
assert.equal(chance({ bliz: 2 }, { bliz: 2 }, 'SHTCTB'), 0);
const rareA = parent({}, 78, { spots: 23, head: 34, carrot: 57 });
const rareB = parent({}, 68, { spots: 13, head: 22, carrot: 35 });
const rareChance = G.targetChance(rareA, rareB, 'SHTCTB').p;
assert.ok(rareChance > 0.0006 && rareChance < 0.0007);
const moreOrange = parent({}, 100, { spots: 13, head: 32, carrot: 35 });
const moreBalanced = parent({}, 90, { spots: 13, head: 8, carrot: 52 });
const balancedChance = G.targetChance(rareA, moreBalanced, 'SHTCTB').p;
assert.ok(balancedChance >= 0.001 && balancedChance < 0.01);
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const OUT = process.argv[2] || '/tmp/leopa-tests';
fs.mkdirSync(OUT, { recursive: true });
(async () => {
 const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/chromium' });
 try {
  const p = await b.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' }), errors = [];
  p.on('pageerror', e => errors.push(String(e)));
  await p.addInitScript(() => { const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (kind, ...args) { return kind.includes('webgl') ? null : get.call(this, kind, ...args); }; });
  let code = fs.readFileSync(__dirname + '/../../js/app.js', 'utf8');
  code = code.replace(/\}\)\(\);\s*$/, 'window.__pairPlanTest = {start:ACTIONS.pairFromPlan, saveNow};})();');
  await p.route('**/js/app.js', r => r.fulfill({ contentType: 'application/javascript', body: code }));
  await p.goto(process.env.BASE || 'http://localhost:8123'); await require('./start.js')(p);
  await p.evaluate(() => {
   const S = __leopaState(), base = S.geckos[0]; S.tut = { step: 99 }; S.kids = false; LKids.set(false); S.cases = 30; S.eggs = []; S.layBox = [];
   S.geckos = Array.from({ length: 30 }, (_, i) => ({ ...structuredClone(base), id: 'planner-' + i, name: (i % 2 ? 'おとうさん' : 'おかあさん') + (Math.floor(i / 2) + 1), sex: i % 2 ? 'M' : 'F', genes: LeopaGenetics.normGenes({ snow: 1 }), poly: { ...LeopaGenetics.DEX[0].rep.poly }, tang: i * 3, growth: 180, hunger: 90, clean: 100, poop: 0, gravid: null, restUntil: 0 }));
   S.geckos[2].growth = 10; S.geckos[4].hunger = 10; S.geckos[6].gravid = { layAt: Date.now() + 86400000, dad: { name: 'おとうさん', genes: LeopaGenetics.normGenes({}) } }; S.geckos[3].restUntil = Date.now() + 86400000;
   S.selected = 'planner-1'; __pairPlanTest.saveNow();
  });
  await p.locator('[data-view=eggs]').click(); await p.locator('[data-action=pairPlanner][data-mode=parents]').click();
  assert.equal(await p.locator('#pairPlanDad').inputValue(), 'planner-1'); assert.equal(await p.locator('#pairPlanMom').inputValue(), 'planner-0');
  const originalId = await p.evaluate(() => __leopaState().selected);
  for (const [id, reason] of [['planner-2', 'まだアダルト'], ['planner-4', 'おなかが空'], ['planner-6', '抱卵中']]) {
   await p.locator('#pairPlanMom').selectOption(id); assert.equal(await p.locator('[data-action=pairFromPlan]').isDisabled(), true); assert.ok((await p.locator('.pair-plan').textContent()).includes(reason));
   await p.evaluate(id => __pairPlanTest.start({ dataset: { mom: id, dad: 'planner-1' } }), id); assert.equal(await p.evaluate(() => __leopaState().selected), originalId);
  }
  await p.locator('#pairPlanMom').selectOption('planner-0'); await p.locator('#pairPlanDad').selectOption('planner-3'); assert.equal(await p.locator('[data-action=pairFromPlan]').isDisabled(), true);
  await p.locator('[data-action=pairPlanMode][data-mode=target]').click();
  assert.equal(await p.locator('.pair-candidates .pair-card').count(), 6); assert.match(await p.locator('.pair-plan').textContent(), /候補 225組/); assert.ok((await p.locator('.pair-candidates .pair-chance').first().textContent()).includes('25%'));
  await p.locator('[data-action=pairPlanMore]').click(); assert.equal(await p.locator('.pair-candidates .pair-card').count(), 12);
  // 3匹のメスと1匹のオスが待機中。いま組める168組の一覧とは別々にページを送れる。
  assert.match(await p.locator('.pair-count').textContent(), /いま組めるのは 168組/);
  assert.match(await p.locator('.pair-wait summary').innerText(), /57組/);
  await p.locator('.pair-wait summary').click();
  await p.locator('[data-action=pairWaitMore]').click();
  assert.equal(await p.locator('.pair-wait .pair-card').count(), 12);
  assert.equal(await p.locator('.pair-wait [data-action=pairFromPlan]:disabled').count(), 12);
  assert.equal(await p.locator('.pair-candidates .pair-card').count(), 12);
  await p.locator('#pairPlanTarget').selectOption('ディアブロブランコ'); assert.equal(await p.locator('.pair-candidates .pair-card').count(), 0);
  assert.match(await p.locator('.pair-advice').textContent(), /トレンパーアルビノ・エクリプス・ブリザードの遺伝子を持つ子/);
  const approximateMs = await p.evaluate(() => { const el = document.querySelector('#pairPlanTarget'), t = performance.now(); el.value = 'タンジェリン'; el.dispatchEvent(new Event('change', { bubbles: true })); return performance.now() - t; });
  await p.locator('#pairPlanTarget').selectOption('スーパーマックスノー');
  await p.locator('[data-action=pairPlanChoose]').first().click(); assert.ok((await p.locator('.pair-chance').textContent()).includes('25%')); assert.equal(await p.locator('[data-action=pairFromPlan]').isDisabled(), false);
  await p.evaluate(() => { __leopaState().kids = true; LKids.set(true); }); await p.locator('[data-action=pairPlanMode][data-mode=parents]').click(); assert.ok(!/[一-龯]/.test(await p.locator('#pairPlanMom').textContent())); assert.equal(await p.locator('.pair-plan').evaluate(el => el.scrollWidth <= el.clientWidth + 1), true);
  await p.evaluate(() => { __leopaState().kids = false; LKids.set(false); });
  await p.locator('[data-action=pairFromPlan]').click(); await p.evaluate(() => __pairPlanTest.saveNow());
  const paired = await p.evaluate(() => { const S = __leopaState(), mom = S.geckos.find(g => g.id === S.selected); return { id: mom.id, sex: mom.sex, dad: mom.gravid.dad.id, layAt: mom.gravid.layAt, rest: S.geckos.find(g => g.id === mom.gravid.dad.id).restUntil }; });
  assert.equal(paired.sex, 'F'); assert.ok(paired.layAt > Date.now()); assert.ok(paired.rest > Date.now());
  await p.reload(); await p.waitForFunction(() => window.__leopaState()); assert.ok(await p.evaluate(id => __leopaState().geckos.find(g => g.id === id).gravid, paired.id));
  // オスしかいない場合も操作でき、原因を案内する。
  await p.evaluate(() => { const S = __leopaState(); S.geckos = S.geckos.filter(g => g.sex === 'M'); S.selected = S.geckos[0].id; });
  await p.locator('[data-view=eggs]').click(); await p.locator('[data-action=pairPlanner][data-mode=target]').click(); assert.ok((await p.locator('.pair-plan').textContent()).includes('メス')); assert.equal(await p.locator('[data-action=pairFromPlan]').count(), 0);
  // SHTCTBがすぐには難しいペアでも、次に残したい特徴と実際の親を表示する。
  await p.evaluate(genetics => {
   const S = __leopaState(), base = S.geckos[0];
   S.geckos = genetics.map((traits, i) => ({ ...structuredClone(base), ...traits, id: 'sht-' + i,
    name: ['みかん', 'こはく', 'あかね'][i], sex: i ? 'M' : 'F', growth: i === 1 ? 20 : 180, hunger: 90, gravid: null, restUntil: 0 }));
   S.selected = S.geckos[0].id;
  }, [rareA, rareB, moreOrange]);
  await p.locator('#pairPlanTarget').selectOption('SHTCTB');
  const advice = p.locator('.pair-advice-card').first();
  assert.match(await p.locator('.pair-count').textContent(), /候補 2組.*いま組めるのは 1組/);
  assert.match(await p.locator('.pair-wait summary').textContent(), /最高 目安 0\.0652%/);
  assert.equal(await p.locator('.pair-advice-card').count(), 1);
  assert.match(await advice.textContent(), /次に近づけたいのは 頭の斑点/);
  assert.match(await advice.textContent(), /みかん ♀ × あかね ♂/);
  assert.match(await advice.textContent(), /いまペアリングできます/);
  assert.match(await advice.textContent(), /タンジェリン度70以上を保ちつつ/);
  assert.doesNotMatch(await advice.textContent(), /ショップ/);
  assert.deepEqual(await advice.locator(':scope > table tbody tr td:first-of-type').allTextContents(), ['90', '18', '33', '46']);
  await p.waitForFunction(() => !document.querySelector('#toast').classList.contains('show'));
  await p.locator('#pairResults > p').first().evaluate(el => el.scrollIntoView({ block: 'start' }));
  await p.screenshot({ path: OUT + '/shtctb-advice.png', animations: 'disabled' });
  assert.equal(await p.locator('.pair-rare .pair-card').count(), 1);
  assert.match(await advice.locator('.pair-chance').textContent(), /目安 0\.0441%/);
  // メスが抱卵したら、同じ遺伝条件でもおすすめから外れる。
  await p.evaluate(() => { __leopaState().geckos[0].gravid = { layAt: Date.now() + 86400000 }; });
  await p.locator('#pairPlanTarget').selectOption('タンジェリン');
  await p.locator('#pairPlanTarget').selectOption('SHTCTB');
  assert.equal(await p.locator('.pair-advice-card').count(), 0);
  assert.match(await p.locator('.pair-advice').textContent(), /いまペアリングできるオスとメスがそろうと/);
  await p.evaluate(() => { __leopaState().geckos[0].gravid = null; });
  await p.locator('#pairPlanTarget').selectOption('タンジェリン');
  await p.locator('#pairPlanTarget').selectOption('SHTCTB');
  await advice.locator('[data-action=pairPlanChoose]').click();
  assert.equal(await p.locator('#pairPlanMom').inputValue(), 'sht-0');
  assert.equal(await p.locator('#pairPlanDad').inputValue(), 'sht-2');
  assert.match(await p.locator('.pair-chance').textContent(), /目安 0\.0441%/);
  assert.equal(await p.locator('[data-action=pairFromPlan]').isEnabled(), true);
  await p.locator('[data-action=goalSave]').click();
  await p.locator('#sheetBody [data-action=breedingGoals]').click();
  assert.match(await p.locator('.goal-card').textContent(), /目安 0\.0441%/);
  await p.locator('[data-action=goalOpen][data-mode=target]').click();
  assert.equal(await p.locator('#pairPlanTarget').inputValue(), 'SHTCTB');
  // 同じ個体でも成長後の状態を反映する。ひらがなでも表と説明を読める。
  await p.evaluate(() => { const S = __leopaState(); S.geckos[1].growth = 180; S.kids = true; LKids.set(true); });
  await p.locator('#pairPlanTarget').selectOption('タンジェリン');
  await p.locator('#pairPlanTarget').selectOption('SHTCTB');
  await p.waitForFunction(() => document.querySelector('.pair-advice-card').textContent.includes('あたまのてんてん'));
  assert.equal(await p.locator('.pair-advice-card').count(), 2);
  assert.match(await advice.textContent(), /みかん ♀ × こはく ♂/);
  assert.match(await advice.textContent(), /いまけっこんできます/);
  assert.ok(!/[一-龯]/.test(await advice.textContent()));
  assert.ok(await p.locator('.pair-plan').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  // 0.1%以上1%未満は候補として表示する。
  await p.evaluate(b => {
   const S = __leopaState(); S.kids = false; LKids.set(false); Object.assign(S.geckos[1], b);
  }, moreBalanced);
  await p.locator('#pairPlanTarget').selectOption('タンジェリン');
  await p.locator('#pairPlanTarget').selectOption('SHTCTB');
  assert.equal(await p.locator('.pair-candidates .pair-card').count(), 2);
  assert.deepEqual(await p.locator('.pair-candidates .pair-chance b').allTextContents(), ['目安 0.71%', '目安 0.0441%']);
  assert.equal(await p.locator('.pair-candidates [data-action=pairFromPlan]:enabled').count(), 2);
  await p.evaluate(() => {
   const S = __leopaState(); S.kids = false; LKids.set(false); S.geckos.forEach(g => g.genes.bliz = 2);
  });
  await p.locator('#pairPlanTarget').selectOption('タンジェリン');
  await p.locator('#pairPlanTarget').selectOption('SHTCTB');
  assert.equal(await advice.count(), 0);
  assert.match(await p.locator('.pair-advice').textContent(), /どちらもブリザード/);
  await p.locator('[data-action=pairPlanShop]').click();
  await p.locator('[data-view=eggs]').click();
  await p.evaluate(() => {
   const S = __leopaState(), { genes, tang, poly } = S.geckos[0];
   S.eggs = [{ id: 'sht-hatch', hatchAt: Date.now() - 1, laidAt: Date.now() - 10000,
    genes: { ...genes, bliz: 0 }, tang, poly, sex: 'F', gen: 2, mom: 'みかん', dad: 'こはく', temp: 29.5 }];
  });
  await p.locator('[data-view=dex]').click();
  await p.locator('[data-view=eggs]').click();
  await p.locator('[data-action=hatch][data-id=sht-hatch]').click();
  await p.locator('#renameForm').waitFor();
  assert.doesNotMatch(await p.locator('#sheetBody .reveal').textContent(), /SHTCTBの目標とくらべる/);
  await p.locator('#sheetBody').screenshot({ path: OUT + '/ふ化のおむかえ.png', animations: 'disabled' });
  await p.locator('#renameForm button[type=submit]').click();
  assert.equal(await p.evaluate(() => __leopaState().breedingGoals.find(g => g.target === 'SHTCTB').achievedAt), 0);

  // 遺伝子の目標でも、足りない遺伝子を次にそろえられるペアを案内する。
  await p.evaluate(() => {
   const S = __leopaState(), base = S.geckos[0];
   S.geckos = [{ alb: 2 }, { ecl: 2 }, {}, { ecl: 2 }].map((genes, i) => ({ ...structuredClone(base), id: 'gene-' + i,
    name: ['ほし', 'ゆき', 'もも', 'そら'][i], sex: i ? 'M' : 'F', genes: LeopaGenetics.normGenes(genes), tang: 15,
    poly: { ...base.poly, lav: i ? 0 : 10 }, growth: 180, hunger: i === 2 ? 10 : 90, gravid: null, restUntil: i === 3 ? Date.now() + 86400000 : 0 }));
   S.selected = 'gene-0';
  });
  await p.locator('[data-view=eggs]').click(); await p.locator('[data-action=pairPlanner][data-mode=target]').click();
  await p.locator('#pairPlanTarget').selectOption('ディアブロブランコ');
  assert.equal(await p.locator('.pair-candidates .pair-card').count(), 0);
  assert.equal(await p.locator('.pair-advice-card').count(), 1);
  assert.match(await advice.textContent(), /ほし ♀ × ゆき ♂/);
  assert.match(await advice.locator('.pair-inherit').textContent(), /2 \/ 3種類[\s\S]*トレンパーアルビノ・エクリプス[\s\S]*必ずそれぞれ1コピー以上/);
  assert.match(await advice.textContent(), /ブリザードの遺伝子を持つお相手も探しましょう/);
  await p.waitForFunction(() => !document.querySelector('#toast').classList.contains('show'));
  await p.locator('#pairResults > p').first().evaluate(el => el.scrollIntoView({ block: 'start' }));
  await p.screenshot({ path: OUT + '/gene-advice.png', animations: 'disabled' });
  await advice.locator('[data-action=pairPlanChoose]').click();
  assert.equal(await p.locator('#pairPlanDad').inputValue(), 'gene-1');
  assert.equal(await p.locator('.pair-chance b').textContent(), '0%');
  await p.locator('[data-action=pairPlanMode][data-mode=target]').click();
  // 別の遺伝子が足りなくても、両親が持つhetをそろえられるペアは次の候補になる。
  await p.evaluate(() => { __leopaState().geckos.slice(0, 2).forEach(g => Object.assign(g.genes, { alb: 1, ecl: 1 })); });
  await p.locator('#pairPlanTarget').selectOption('ラベンダー');
  await p.locator('#pairPlanTarget').selectOption('ディアブロブランコ');
  assert.match(await advice.textContent(), /トレンパーアルビノ・エクリプスは2コピーの子/);
  await p.locator('#pairPlanTarget').selectOption('ラベンダー');
  assert.match(await advice.textContent(), /次に近づけたいのは ラベンダー/);
  assert.deepEqual(await advice.locator(':scope > table tbody tr td:first-of-type').allTextContents(), ['5']);

  // 4条件に達した目安からは、さらにひとつの特徴を伸ばすように勧めない。
  await p.evaluate(() => {
   const S = __leopaState();
   for (const g of S.geckos) { g.tang = 82; Object.assign(g.poly, { spots: 4, head: 5, carrot: 70 }); }
  });
  await p.locator('#pairPlanTarget').selectOption('SHTCTB');
  if (await p.locator('details.pair-advice').getAttribute('open') === null) await p.locator('details.pair-advice > summary').click();
  assert.equal(await advice.locator(':scope > table td.good').count(), 4);
  assert.match(await advice.textContent(), /色や模様の目標に届いています/);
  assert.doesNotMatch(await advice.textContent(), /次に近づけたい/);
  await p.locator('#sheetBody [data-action=closeSheet]').last().click();

  // 2500匹でも画面を先に出し、モルフを切り替えると前の検索結果が混じらない。
  await p.locator('[data-view=eggs]').click();
  const firstPaintMs = await p.evaluate(() => {
   const S = __leopaState(), base = S.geckos[0]; S.cases = 2500;
   S.geckos = Array.from({ length: 2500 }, (_, i) => ({ ...structuredClone(base), id: 'large-' + i, name: 'レオパ' + i,
    sex: i % 2 ? 'M' : 'F', growth: 180, genes: LeopaGenetics.normGenes({ snow: i % 3, alb: (i >> 1) % 3 }),
    tang: 45 + i % 56, poly: { ...base.poly, spots: i % 64, head: (i * 7) % 65, carrot: (i * 13) % 101 } }));
   S.selected = S.geckos[0].id;
   const start = performance.now();
   document.querySelector('[data-action=pairPlanner][data-mode=target]').click();
   const el = document.querySelector('#pairPlanTarget');
   el.value = 'SHTCTB'; el.dispatchEvent(new Event('change', { bubbles: true }));
   assertPending();
   const latest = document.querySelector('#pairPlanTarget');
   const ms = performance.now() - start;
   latest.value = 'タンジェリン'; latest.dispatchEvent(new Event('change', { bubbles: true }));
   assertPending();
   return ms;
   function assertPending() {
    if (!document.querySelector('#pairResults [role=status]')) throw new Error('検索中に結果を待って画面が止まる');
   }
  });
  await p.locator('#pairResults').getByText('候補 1562500組', { exact: true }).waitFor();
  assert.equal(await p.locator('.pair-candidates .pair-card').count(), 6);
  assert.match(await p.locator('.pair-candidates .pair-chance').first().textContent(), /タンジェリンの予想/);
  await p.locator('[data-action=pairPlanMore]').click();
  assert.equal(await p.locator('.pair-candidates .pair-card').count(), 12);
  assert.equal(await p.locator('#pairResults [role=status]').count(), 0);
  await p.locator('#pairPlanTarget').selectOption('ディアブロブランコ');
  await p.locator('#pairResults').getByText('候補 0組', { exact: true }).waitFor();
  assert.match(await p.locator('.pair-advice').textContent(), /エクリプス・ブリザードの遺伝子を持つ/);
  assert.deepEqual(errors, []);
  console.log('逆引き・交配・保存・達成済みと未達の比較・0.1%未満と0%の区別・待機中の別表示・繁殖可能なペアのおすすめ・孵化・ひらがな・2500匹1562500組・切り替え・再表示 OK ' + JSON.stringify({ approximateMs, firstPaintMs })); console.log('[]');
 } finally { await b.close(); }
})().catch(e => { console.error(e); process.exit(1); });

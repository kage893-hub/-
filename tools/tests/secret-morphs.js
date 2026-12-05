// 図鑑完成をまたぐ卵・孵化限定の入手・固定の姿・家系や保存への引き継ぎを検査する。
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const G = require('../../js/genetics.js');
const out = process.argv[2] || '/tmp/leopa-tests';
const hiddenNames = ['？？？①', '？？？②', '？？？③', '？？？④', '？？？⑤'];
const hatchMorphs = G.SECRET_MORPHS.filter(m => m.geneTest);
fs.mkdirSync(out, { recursive: true });

const look = (genes, tang, traits) => ({
  genes: G.normGenes(genes), tang,
  poly: { spots: 60, blotch: 45, head: 60, carrot: 5, lav: 20, aberrant: 18, mel: 8, ...traits },
});
const gold = look({}, 90, { spots: 3, head: 5, carrot: 80 });
const sht = look({}, 70, { spots: 7, head: 9, carrot: 50 });
const prism = look({ alb: 2, ecl: 2, bliz: 2, snow: 2, giant: 2 }, 20);
const star = look({ snow: 2, ecl: 2 }, 20, { mel: 95, spots: 90 });
const night = look({}, 10, { mel: 85 });
const galaxy = look({ snow: 2, ecl: 2 }, 20, { spots: 70 });
const matched = (g, mom, dad) => G.secretBirth(g, mom, dad)?.id;
assert.equal(G.DEX.length, 30);
assert.equal(matched(gold, sht, sht), 'gold');
for (const [key, v] of [['spots', 4], ['head', 6], ['carrot', 79]]) {
  assert.equal(matched({ ...gold, poly: { ...gold.poly, [key]: v } }, sht, sht), undefined);
}
assert.equal(matched({ ...gold, tang: 89 }, sht, sht), undefined);
assert.equal(matched(gold, sht, { ...sht, tang: 69 }), undefined);
assert.equal(matched(gold, undefined, sht), undefined);
assert.equal(matched({ ...gold, genes: { ...gold.genes, bliz: 2 } }, sht, sht), undefined);
assert.equal(matched(prism), 'prism');
for (const key of ['alb', 'ecl', 'bliz', 'snow', 'giant']) {
  assert.equal(matched({ ...prism, genes: { ...prism.genes, [key]: 1 } }), undefined);
}
assert.equal(matched(star, night, galaxy), 'stardust');
assert.equal(matched(star, galaxy, night), 'stardust');
assert.equal(matched(star, galaxy, galaxy), undefined);
assert.equal(matched({ ...star, poly: { ...star.poly, spots: 89 } }, night, galaxy), undefined);
assert.equal(matched({ ...star, poly: { ...star.poly, mel: 94 } }, night, galaxy), undefined);
assert.equal(matched({ ...star, genes: { ...star.genes, alb: 2 } }, night, galaxy), undefined);
assert.ok(G.targetChance(gold, gold, 'gold').p >= 0.001);
assert.equal(G.targetChance({ ...gold, tang: 69 }, gold, 'gold').p, 0);
assert.deepEqual(G.targetChance(prism, prism, 'prism'), { p: 1, approximate: false });
assert.equal(G.targetChance(night, galaxy, 'stardust').p, 0); // ブラックナイト側にもスノーとエクリプスが要る。
const nightWithGenes = look({ snow: 1, ecl: 2 }, 20, { mel: 96, spots: 96 });
assert.ok(G.targetChance(nightWithGenes, star, 'stardust').p >= 0.001);
assert.equal(G.targetChance(nightWithGenes, star, 'stardust').p, G.targetChance(star, nightWithGenes, 'stardust').p);

(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/chromium' });
  try {
    const p = await b.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', timezoneId: 'UTC' });
    await p.clock.setFixedTime(new Date('2026-12-06T12:00:00Z')); // 日曜のショー開催中。
    const errors = []; p.on('pageerror', e => errors.push(String(e)));
    await p.addInitScript(() => {
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, ...args) {
        return type.includes('webgl') ? null : get.call(this, type, ...args);
      };
    });
    const app = fs.readFileSync(path.join(__dirname, '../../js/app.js'), 'utf8')
      .replace(/\}\)\(\);\s*$/, 'window._secretTest = { ACTIONS, closeSheet, layEggs, migrate, saveNow, snap };})();');
    await p.route('**/js/app.js', r => r.fulfill({ contentType: 'application/javascript', body: app }));
    await p.goto(process.env.BASE || 'http://localhost:8123');
    await require('./start.js')(p);
    await p.addStyleTag({ content: '#toast { display: none !important }' });
    await p.evaluate(({ gold, sht, prism, star, night, galaxy }) => {
      const s = __leopaState(), T = _secretTest, now = Date.now();
      s.cases = 20; s.tut = { step: 99 }; s.dex = Object.fromEntries(LeopaGenetics.DEX.map(d => [d.id, true]));
      delete s.dex.スーパージャイアント;
      delete s.secretDex;
      T.migrate(s);
      if (Object.keys(s.secretDex).length) throw Error('旧セーブで未発見のモルフが登録された');
      s.breedingGoals.push({ target: 'SHTCTB', mom: '', dad: '', createdAt: now - 1000, achievedAt: 0, child: '', childId: '' });
      s.geckos.forEach((g, i) => Object.assign(g, structuredClone(gold), { sex: i === 0 ? 'F' : 'M', growth: 180, hunger: 90, gravid: null, restUntil: 0 }));
      const parent = (g, sex) => ({ ...g, name: sex === 'F' ? 'おかあさん' : 'おとうさん', sex, gen: 8, seed: sex === 'F' ? 111 : 222 });
      const egg = (id, g, mom, dad) => ({ ...g, id, sex: 'F', gen: 9, temp: s.incTemp, laidAt: now - 10000, hatchAt: now - 1,
        mom: 'おかあさん', dad: 'おとうさん', pmom: mom && parent(mom, 'F'), pdad: dad && parent(dad, 'M') });
      s.eggs = [egg('last-ordinary', prism), egg('prism', prism), egg('gold', gold, sht, sht), egg('gold-repeat', gold, sht, sht), egg('stardust', star, galaxy, night)];
    }, { gold, sht, prism, star, night, galaxy });
    const tab = name => p.locator('[data-view="' + name + '"]').click();
    const close = () => p.evaluate(() => _secretTest.closeSheet());
    const planner = async () => { await tab('eggs'); await p.locator('[data-action=pairPlanner][data-mode=target]').click(); };
    const activeGoals = () => p.locator('.pair-plan [data-action=breedingGoals]').click();
    const select = p.locator('#pairPlanTarget');
    const hatch = async id => {
      await tab('eggs');
      await p.locator('[data-action=hatch][data-id="' + id + '"]').click();
      await p.locator('#renameForm').waitFor();
      assert.doesNotMatch(await p.locator('#sheetBody .reveal').textContent(), /SHTCTBの目標とくらべる/);
      return p.locator('.reveal h3').innerText();
    };
    await tab('dex');
    assert.equal(await p.locator('#secretDex').count(), 0);
    await planner();
    assert.equal(await select.locator('option').count(), G.DEX.length); await close();
    assert.doesNotMatch(await hatch('last-ordinary'), /レインボープリズム/);
    await close(); await tab('dex');
    assert.equal(await p.locator('#secretDex .secret-dex-entry[data-found=false]').count(), hiddenNames.length);
    const undiscovered = await p.locator('#secretDex').innerText();
    assert.deepEqual(await p.locator('#secretDex .secret-dex-entry h4').allTextContents(), hiddenNames);
    assert.match(undiscovered, /90以上/); assert.match(undiscovered, /95以上/);
    for (const m of G.SECRET_MORPHS) assert.ok(!undiscovered.includes(m.name));
    assert.equal(await p.locator('#secretDex img, #secretDex svg, #secretDex [data-secret-art]').count(), 0);
    assert.equal(await p.getByRole('progressbar', { name: '図鑑の達成度' }).getAttribute('aria-valuenow'), '30');
    await p.locator('#secretDex').screenshot({ path: path.join(out, '隠しモルフの発見前の図鑑.png') });
    await p.locator('#dexFoundFilter').click(); assert.equal(await p.locator('#secretDex').isVisible(), false);
    await p.locator('#dexFoundFilter').click();
    for (const m of hatchMorphs) await p.locator(`#secretDex [data-action=dexGoal][data-target=${m.id}]`).click();
    await planner();
    assert.equal(await select.locator('option').count(), G.DEX.length + hiddenNames.length);
    const targetNames = await select.locator('option').allTextContents();
    assert.deepEqual(targetNames.slice(-hiddenNames.length), hiddenNames);
    await select.selectOption('gold');
    assert.ok(await p.locator('.pair-candidates .pair-chance').count());
    assert.match(await p.locator('.pair-candidates .pair-chance').first().innerText(), /？？？①の予想/);
    await p.locator('#sheetBody').screenshot({ path: path.join(out, '隠しモルフのペア候補.png') });
    await p.locator('.pair-candidates [data-action=pairPlanChoose]').first().click();
    assert.match(await p.locator('.pair-plan').innerText(), /目標：？？？①/);
    await p.locator('[data-action=goalSave]').click();
    await activeGoals();
    const goldGoal = p.locator('.goal-card').filter({ hasText: '？？？①' });
    assert.match(await goldGoal.innerText(), /目安/);
    assert.doesNotMatch(await p.locator('#sheetBody').innerText(), /ルミナゴールド|レインボープリズム|スターダスト/);
    await close(); await p.reload(); await p.waitForFunction(() => window.__leopaState);
    const saved = await p.evaluate(() => __leopaState().breedingGoals.filter(g => ['gold', 'prism', 'stardust'].includes(g.target)));
    assert.equal(saved.length, 3);
    assert.ok(saved.find(g => g.target === 'gold').mom && saved.find(g => g.target === 'gold').dad);
    await tab('dex'); await p.locator('[data-action=dexTab][data-tab=rec]').click();
    assert.ok(await p.locator('[data-action=claimAch][data-id=dall]').isEnabled());
    assert.match(await p.locator('.achievement-card').filter({ hasText: '図鑑コンプリート' }).innerText(), /獲得済み/);

    // 孵化で条件を満たす遺伝子でも、各売り場でのおむかえでは通常モルフになる。
    await tab('shop');
    await p.evaluate(prism => {
      const s = __leopaState();
      const offer = { ...prism, sex: 'F', growth: 0, seed: 3001, price: 1 };
      s.offers = [offer];
      s.special.offer = offer;
      s.expo.stock[0] = { ...offer, booth: s.expo.stock[0].booth };
    }, prism);
    const adopt = async (view, offer) => {
      const stock = p.locator(`#view-${view}`);
      const descriptions = await stock.locator('.offer-main').allTextContents();
      assert.doesNotMatch(descriptions.join('\n'), /ルミナゴールド|レインボープリズム|スターダスト/);
      await stock.locator(`[data-action=buyGecko][data-i="${offer}"]`).click();
      await p.locator('#renameForm').waitFor();
      assert.equal(await p.locator('.reveal h3').innerText(), G.morphName(prism.genes, prism.tang, prism.poly));
      const acquired = await p.evaluate(() => {
        const s = __leopaState(), g = s.geckos.find(g => g.id === s.selected);
        return { genes: g.genes, secret: !!g.secretMorph, discovered: Object.keys(s.secretDex) };
      });
      assert.deepEqual(acquired, { genes: prism.genes, secret: false, discovered: [] });
      await close();
    };
    await p.locator('[data-action=shopTab][data-tab=leopa]').click();
    await adopt('shop', '0');
    await adopt('shop', 'sp');
    await tab('case');
    await p.locator('[data-action=expoEnter]').click();
    await p.locator('[data-action=expoTicket]').click();
    await adopt('expo', 'x0');

    assert.equal(await hatch('prism'), 'レインボープリズム');
    assert.match(await p.locator('.secret-reveal').innerText(), /図鑑に新しく登録/);
    await close();
    assert.equal(await hatch('gold'), 'ルミナゴールド'); await close();
    assert.equal(await hatch('gold-repeat'), 'ルミナゴールド');
    assert.equal(await p.locator('.secret-reveal .pill.new').count(), 0); await close();
    assert.equal(await hatch('stardust'), 'スターダスト'); await close(); await tab('dex');
    await p.locator('[data-action=dexTab][data-tab=dex]').click();
    assert.equal(await p.locator('#secretDex .secret-dex-entry[data-found=true]').count(), 3);
    await planner(); await activeGoals();
    for (const m of hatchMorphs) {
      assert.match(await p.locator('.goal-card').filter({ hasText: m.name }).innerText(), /が生まれて達成/);
    }
    await close(); await tab('dex');
    await p.locator('[data-action=secretDexDetail][data-id=stardust]').click();
    assert.equal(await p.locator('#dexViewer').getAttribute('data-secret-art'), 'stardust');
    assert.match(await p.locator('.dex-detail').innerText(), /天の川/); await close();
    await p.locator('[data-action=dexTab][data-tab=rec]').click();
    for (const m of G.SECRET_MORPHS) assert.ok(!(await p.locator('#achievementFold').innerText()).includes(m.name));

    const proof = await p.evaluate(() => {
      const s = __leopaState(), T = _secretTest;
      const fixed = LeopaGenetics.SECRET_MORPHS.filter(m => m.geneTest).every(m => {
        const svg = (stage, genes, seed) => LeopaArt.gecko({ genes, seed, secretMorph: m.id }, { stage }).replace(/lg\d+/g, 'lg');
        return svg('baby', { alb: 2 }, 3) === svg('adult', { ecl: 2, snow: 2 }, 777);
      });
      const parent = s.geckos.find(g => g.secretMorph === 'prism');
      const dad = { ...T.snap(parent, 1), id: 'prism-dad', sex: 'M', name: 'プリズムの親' };
      parent.gravid = { dad };
      T.layEggs(parent, Date.now());
      const laid = s.layBox.every(e => e.secretMorph === undefined && e.pmom.secretMorph === 'prism' &&
        e.genes.alb === 2 && e.genes.snow === 2 && e.genes.giant === 2);
      for (const g of s.geckos.filter(g => g.secretMorph)) T.ACTIONS.rehome({ dataset: { id: g.id } });
      T.saveNow();
      const kept = s.familyRecords[parent.id].secretMorph === 'prism';
      return { fixed, laid, kept };
    });
    assert.deepEqual(proof, { fixed: true, laid: true, kept: true });
    await p.reload(); await p.waitForFunction(() => window.__leopaState);
    await tab('dex'); await p.locator('[data-action=dexTab][data-tab=dex]').click();
    assert.equal(await p.locator('#secretDex [data-found=true]').count(), 3);
    assert.equal(await p.evaluate(() => __leopaState().geckos.some(g => g.secretMorph)), false);
    assert.deepEqual(errors, []);
    console.log('3種の境界・旧セーブ・孵化限定（通常入荷・特別入荷・ショー即売）・2匹目・親・固定の姿・図鑑・繁殖目標の候補予想と保存と達成・通常図鑑30種のアチーブメント OK');
    console.log('[]');
  } finally { await b.close(); }
})().catch(e => { console.error(e); process.exit(1); });

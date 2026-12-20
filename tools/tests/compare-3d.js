// 実モデルで同じ構図の親子と成長を確認。装飾やスクリーンショットに実際のペットの写真は使わない。
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict'), fs = require('node:fs');
const out = process.argv[2] || '/tmp/leopa-tests';
fs.mkdirSync(out, { recursive: true });
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/chromium',
    args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
  try {
    const p = await b.newPage({ viewport: { width: 390, height: 844 }, locale: 'ja-JP', serviceWorkers: 'block' });
    p.setDefaultTimeout(90000);
    const errors = [];
    p.on('pageerror', e => errors.push(String(e)));
    await p.addInitScript(() => { window.setInterval = () => 1; });
    const code = fs.readFileSync(__dirname + '/../../js/app.js', 'utf8')
      .replace(/\}\)\(\);\s*$/, 'window.T={newGecko,saveBreedingGoal,snap,closeSheet,switchView,hatch,a:ACTIONS,renderView};})();');
    await p.route('**/js/app.js', r => r.fulfill({ contentType: 'text/javascript', body: code }));
    await p.goto(process.env.BASE || 'http://localhost:8123');
    const setup = await p.evaluate(async () => {
      const S = __leopaState(), G = LeopaGenetics, now = Date.now();
      if (!Leopa3D.supported || !await Leopa3D.loadModel('assets/gecko.glb')) return false;
      S.welcomed = true; S.tut.step = 99; S.starters = [];
      const mom = T.newGecko({ name: 'ゆき', sex: 'F', growth: 170, genes: { snow: 1 }, tang: 12,
        poly: { spots:60, blotch:42, head:64, carrot:8, lav:15, aberrant:23, mel:46 } });
      const dad = T.newGecko({ name: 'こはく', sex: 'M', growth: 161, genes: {}, tang: 52,
        poly: { spots:36, blotch:54, head:33, carrot:38, lav:12, aberrant:10, mel:14 } });
      mom.seed = 3445208; dad.seed = 1278603;
      S.geckos.push(mom, dad); S.selected = mom.id;
      T.closeSheet();
      T.saveBreedingGoal('マックスノー', mom.id, dad.id);
      let n = 23041;
      const rng = () => (n = (Math.imul(1664525, n) + 1013904223) >>> 0) / 2 ** 32;
      let baby;
      do { baby = { ...G.breed(mom, dad, rng), seed: Math.floor(rng() * 1e8) }; } while (!baby.genes.snow);
      for (const id of ['e0', 'e1']) S.eggs.push({ ...baby, id, temp: 29.5, laidAt: now - 100000, hatchAt: now - 1,
        sex: 'F', gen: 2, mom: mom.name, dad: dad.name, pmom: T.snap(mom, 1), pdad: T.snap(dad, 1) });
      T.switchView('eggs');
      T.hatch('e0');
      S.geckos.at(-1).seed = baby.seed;
      return true;
    });
    assert.ok(setup, '3Dモデル');
    const click = s => p.locator(s).first().click();
    const choose = value => click('#comparison [data-value=' + value + ']');
    const capture = async file => {
      await p.waitForFunction(() => !document.querySelector('#sheetBody .photo-wait'));
      await p.waitForTimeout(450);
      await p.screenshot({ path: out + '/' + file + '.png' });
    };
    await p.waitForSelector('#renameInput');
    await p.fill('#renameInput', 'しずく');
    await p.locator('#renameInput').blur();
    await capture('naming');
    await click('#renameForm [data-choice=compare]');
    const pair = async name => {
      await capture(name);
      const urls = await p.locator('.cmp-pictures img').evaluateAll(images => images.map(el => {
        if (el.naturalWidth !== 360 || !el.src.startsWith('data:image/png')) throw Error('モデルの画像');
        return el.src;
      }));
      assert.equal(urls.length, 2);
      assert.ok(urls[0] !== urls[1], '同じ画像の使い回し');
      return urls;
    };
    const [mother, baby] = await pair('mom');
    await choose('dad');
    const [father, same] = await pair('dad');
    assert.ok(father !== mother && baby === same);
    await choose('mom'); await choose('face');
    const [, face] = await pair('face');
    await choose('growth');
    const [first, last] = await pair('growth');
    assert.ok(first === face && last !== first && face !== baby);
    await choose('split');
    await pair('split');
    const range = p.locator('.cmp-range');
    const rect = await range.boundingBox();
    await p.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
    await p.mouse.down();
    await p.mouse.move(rect.x + rect.width * 0.76, rect.y + rect.height / 2, { steps: 6 });
    await p.mouse.up();
    assert.ok(Number(await range.inputValue()) > 65);
    await choose('split'); await choose('body'); await choose('mom'); await choose('adult');
    await pair('adult');
    await click('.cmp-heading [data-cmp=back]');
    await p.evaluate(() => T.a.breedingGoals());
    await click('#sheetBody [data-action=compare]'); await pair('prediction');
    assert.match(await p.locator('.cmp-goal').innerText(), /50%/);
    await p.evaluate(() => {
      const s = __leopaState();
      T.closeSheet(); s.kids = true; T.renderView(); T.a.album({ dataset:{ id:s.selected } });
    });
    await click('#sheetBody [data-action=compare]'); await pair('kids');
    assert.doesNotMatch(await p.locator('#comparison').innerText(), /[一-龯々]/);
    assert.deepEqual(await p.evaluate(() => {
      const s = __leopaState();
      return [s.geckos.at(-1).name, s.eggs.length, s.stats.hatched, s.albums[s.selected].entries.filter(e => e.pid || e.img).length];
    }), ['しずく', 1, 1, 0]);
    assert.deepEqual(errors, []);
    console.log('3Dふ化・親子の全身と顔・同じ子の成長・境目のドラッグ・予想・写真枠維持 OK\n[]');
  } finally { await b.close(); }
})().catch(e => { console.error(e); process.exit(1); });

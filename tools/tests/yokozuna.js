// 大型化を引き継ぐ卵、成人後の発見、土俵ケージと装いを検査する。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const out = process.argv[2] || '/tmp/leopa-tests';
const base = process.env.BASE || 'http://localhost:8123';
const chrome = process.env.CHROME || '/usr/bin/chromium';
const saveKey = 'leopa-together-v1';
fs.mkdirSync(out, { recursive: true });

async function breeding() {
  const browser = await chromium.launch({ executablePath: chrome });
  try {
    const p = await browser.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    const errors = [];
    p.on('pageerror', e => errors.push(String(e)));
    await p.clock.setFixedTime(new Date('2026-12-05T12:00:00Z'));
    await p.addInitScript(() => {
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, ...args) {
        return type.includes('webgl') ? null : get.call(this, type, ...args);
      };
    });
    const app = fs.readFileSync(path.join(__dirname, '../../js/app.js'), 'utf8').replace(/\}\)\(\);\s*$/,
      'window._yokoTest = { ACTIONS, checkYokozuna, childGiantLine, closeSheet, hatch, layEggs, migrate, saveNow, snap, weightOf };})();');
    await p.route('**/js/app.js', r => r.fulfill({ body: app, contentType: 'application/javascript' }));
    await p.goto(base);
    await require('./start.js')(p);
    await p.addStyleTag({ content: '#toast { display: none !important }' });
    const tab = name => p.locator(`[data-view="${name}"]`).click();
    const result = await p.evaluate(() => {
      const s = __leopaState(), T = _yokoTest, G = LeopaGenetics;
      s.cases = 28; s.tut = { step: 99 }; s.layBox = []; s.eggs = [];
      const adult = { growth: 260, hunger: 100, cond: 100, seed: 999, clean: 100, gravid: null, restUntil: 0 };
      let [mom, dad] = s.geckos;
      Object.assign(mom, adult, { sex: 'F', genes: G.normGenes({ giant: 2 }), gen: 50 });
      Object.assign(dad, adult, { sex: 'M', genes: G.normGenes({ giant: 2 }), gen: 60 });
      const legacy = [T.weightOf(dad), T.weightOf(mom), T.weightOf({ ...mom, gravid: true })];
      const selection = [T.childGiantLine(mom, dad), T.childGiantLine(mom, { ...dad, seed: 200 }),
        T.childGiantLine(mom, { ...dad, growth: 139 }), T.childGiantLine(mom, { ...dad, genes: { giant: 1 } })];
      const generations = [];
      for (let level = 1; level <= 5; level++) {
        mom.gravid = { dad: T.snap(dad, 1) };
        T.layEggs(mom, Date.now());
        const eggs = s.layBox.splice(0);
        generations.push(eggs.map(e => e.giantLine));
        const parents = [];
        for (const [i, egg] of eggs.entries()) {
          egg.sex = i === 0 ? 'F' : 'M'; egg.hatchAt = Date.now() - 1;
          s.eggs.push(egg); T.hatch(egg.id); T.closeSheet();
          const child = s.geckos[s.geckos.length - 1];
          if (child.giantLine !== level || child.secretMorph || child.growth !== 0) throw Error('孵化時に親の段階だけを引き継げない');
          Object.assign(child, adult);
          parents.push(child);
        }
        [mom, dad] = parents;
      }
      dad.name = 'こむすび'; mom.name = 'こまち';
      s.selected = dad.id;
      T.checkYokozuna(dad);
      const locked = !dad.secretMorph && !s.secretDex.yokozuna && !s.cageOwn?.dohyo;
      const upper = [T.weightOf(dad), T.weightOf(mom), T.weightOf({ ...mom, gravid: true })];
      return { legacy, selection, generations, locked, upper, id: dad.id, mom: mom.id };
    });
    assert.deepEqual(result.legacy, [128.1, 107.5, 126.8]);
    assert.deepEqual(result.selection, [1, 0, 0, 0]);
    assert.deepEqual(result.generations, [[1, 1], [2, 2], [3, 3], [4, 4], [5, 5]]);
    assert.equal(result.locked, true);
    assert.deepEqual(result.upper, [151, 151, 151]);
    await p.evaluate(id => {
      const s = __leopaState();
      // 図鑑完成後も、卵の重さだけで150gを超えた場合と体重がちょうど150gの場合は未発見。
      s.dex = Object.fromEntries(LeopaGenetics.DEX.map(d => [d.id, true]));
      const g = s.geckos.find(g => g.id === id);
      g.cond = 80;
      for (let hunger = 100; hunger >= 0; hunger -= 0.1) {
        g.hunger = hunger;
        if (_yokoTest.weightOf(g) === 150) break;
      }
      if (_yokoTest.weightOf(g) !== 150) throw Error('150gの境界を作れない');
      _yokoTest.checkYokozuna(g);
      if (g.secretMorph) throw Error('150gちょうどで発見された');
      const female = s.geckos.find(g => g.name === 'こまち');
      female.hunger = 84; female.cond = 76; female.gravid = { layAt: Date.now() + 86400000 };
      if (_yokoTest.weightOf(female) !== 151 || _yokoTest.weightOf(female, false) > 150) throw Error('抱卵の境界を作れない');
      _yokoTest.checkYokozuna(female);
      if (female.secretMorph) throw Error('卵の重さで発見された');
      female.gravid = null;
    }, result.id);
    await tab('dex');
    const unknown = p.locator('#secretDex .secret-dex-entry').filter({ has: p.getByRole('heading', { name: '？？？④' }) });
    assert.match(await unknown.innerText(), /大型化を5段階.*150g/);
    assert.doesNotMatch(await unknown.innerText(), /ヨコヅナ|土俵ケージ|大銀杏/);
    await unknown.locator('[data-action=dexGoal]').click();
    await tab('eggs');
    await p.locator('[data-action=pairPlanner][data-mode=target]').click();
    await p.locator('#pairPlanTarget').selectOption('yokozuna');
    assert.match(await p.locator('.pair-advice').innerText(), /こまち.*こむすび/s);
    assert.match(await p.locator('.pair-advice').innerText(), /子の大型化 5 \/ 5段階/);
    await p.locator('.pair-advice > .pair-card [data-action=pairPlanChoose]').click();
    assert.match(await p.locator('.pair-plan').innerText(), /目標：？？？④/);
    await p.evaluate(() => _yokoTest.closeSheet());

    await tab('case');
    assert.equal(await p.locator('[data-action=sumoWear]').count(), 0);
    await p.locator('[data-action=editStart]').click();
    assert.equal(await p.locator('[data-action=setCageOpt][data-id=dohyo]').count(), 0);
    await p.locator('[data-action=editDone]').click();
    await p.evaluate(() => {
      const s = __leopaState(), g = s.geckos.find(g => g.id === s.selected);
      g.hunger = 85; g.cond = 99; s.food.dubia = 5;
    });
    await p.locator('#caseInfo [data-action=feedMenu]').click();
    await p.locator('#sheetBody [data-action=feed][data-kind=dubia]:not([data-bulk])').click();
    assert.match(await p.locator('#caseInfo .morph').innerText(), /ヨコヅナ/);
    for (const id of ['tsuna', 'kesho', 'oicho']) {
      const toggle = p.locator(`[data-action=sumoWear][data-item="${id}"]`);
      await toggle.click();
      assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
    }
    await p.locator('[data-action=viewGecko]').click();
    assert.equal(await p.locator('#offerViewer .sumo-costume').count(), 1);
    await p.evaluate(() => _yokoTest.closeSheet());
    await p.locator('[data-action=editStart]').click();
    await p.locator('[data-action=setCageOpt][data-id=dohyo]').click();
    await p.locator('[data-action=editDone]').click();
    await tab('dex');
    assert.match(await p.locator('#secretDex [data-id=yokozuna]').innerText(), /ヨコヅナ/);
    assert.equal(await p.getByRole('progressbar', { name: '図鑑の達成度' }).getAttribute('aria-valuenow'), '30');
    const saved = await p.evaluate(() => {
      const s = __leopaState(), g = s.geckos.find(g => g.id === s.selected);
      g.hunger = 48; _yokoTest.checkYokozuna(g); _yokoTest.saveNow();
      return { morph: g.secretMorph, cage: g.cage.theme, wear: g.sumoWear,
        goal: !!s.breedingGoals.find(x => x.target === 'yokozuna')?.achievedAt };
    });
    assert.deepEqual(saved, { morph: 'yokozuna', cage: 'dohyo', wear: ['tsuna', 'kesho', 'oicho'], goal: true });
    await p.reload(); await p.waitForFunction(() => window.__leopaState);
    const save = await p.evaluate(key => localStorage.getItem(key), saveKey);
    assert.deepEqual(errors, []);
    return save;
  } finally { await browser.close(); }
}

async function ceremony(save) {
  const browser = await chromium.launch({ executablePath: chrome, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const p = await browser.newPage({ viewport: { width: 600, height: 780 }, serviceWorkers: 'block' });
    const errors = [];
    p.on('pageerror', e => errors.push(String(e)));
    p.on('console', msg => { if (msg.type() === 'error' && /shader|THREE\.WebGL/i.test(msg.text())) errors.push(msg.text()); });
    // ソフトウェア描画ではフレームをまとめて進め、検査した姿勢だけ実際に描画する。
    const scene = fs.readFileSync(path.join(__dirname, '../../js/scene3d.js'), 'utf8')
      .replace('if (st.active) {\n        st.t += dt;', 'if (st.active && !root._testHoldFrame) {\n        st.t += dt;')
      .replace('      toilet, startAct, startDohyo,', `      advanceDohyo(frames, draw) {
        for (let n = 0; n < frames; n++) {
          st.t += 1 / 60; stepGecko(1 / 60); stepPuffs(1 / 60); stepCamera(1 / 60);
        }
        if (draw) renderer.render(scene, camera);
      },
      toilet, startAct, startDohyo,`);
    await p.route('**/js/scene3d.js', r => r.fulfill({ body: scene, contentType: 'application/javascript' }));
    await p.clock.setFixedTime(new Date('2026-12-05T12:00:00Z'));
    await p.addInitScript(({ key, save }) => {
      window._testHoldFrame = true;
      if (localStorage.getItem(key)) return;
      const s = JSON.parse(save), g = s.geckos.find(g => g.id === s.selected);
      s.geckos = [g, s.geckos[0]];
      g.decor = []; g.cage.theme = 'glass'; g.shedUntil = 0;
      localStorage.setItem(key, JSON.stringify(s));
    }, { key: saveKey, save });
    await p.goto(base);
    await p.waitForFunction(() => window.__leopaTank?.()?._st.gk?.glb, null, { timeout: 60000 });
    assert.equal(await p.evaluate(() => __leopaTank().startDohyo()), false);
    const wearNodes = () => p.evaluate(() => {
      const root = __leopaTank()._st.gk.root;
      return ['sumo-waist', 'sumo-oicho'].map(name => !!root.getObjectByName(name));
    });
    assert.deepEqual(await wearNodes(), [true, true]);
    const skin = await p.evaluate(() => __leopaTank()._st.gk.mesh.material.map.uuid);
    const choice = p.locator('[data-action=sumoWear][data-item=oicho]');
    await choice.click(); assert.deepEqual(await wearNodes(), [true, false]);
    await choice.click(); assert.deepEqual(await wearNodes(), [true, true]);
    assert.equal(await p.evaluate(() => __leopaTank()._st.gk.mesh.material.map.uuid), skin);
    await p.evaluate(() => {
      const st = __leopaTank()._st; st.act = null; st.mode = 'idle'; st.wait = 90; st.x = 0; st.z = 0;
    });
    await p.locator('[data-action=editStart]').click();
    await p.locator('[data-action=setCageOpt][data-id=dohyo]').click();
    await p.locator('[data-action=editDone]').click();
    const unryu = p.locator('[data-action=dohyoForm][data-form=unryu]');
    const shiranui = p.locator('[data-action=dohyoForm][data-form=shiranui]');
    assert.equal(await unryu.getAttribute('aria-pressed'), 'true');
    assert.equal(await p.evaluate(() => __leopaTank()._st.act?.form), 'unryu');
    await p.locator('#tank3d').scrollIntoViewIfNeeded();
    const advance = (frames, draw = false) => p.evaluate(([frames, draw]) => {
      const tank = __leopaTank(); tank.advanceDohyo(frames, draw);
      const { act, gk } = tank._st;
      return { form: act?.form, feet: gk.U.uFootTarget.value.map(v => [v.x, v.y]), torso: gk.U.uDohyo.value.y,
        rightStomp: !!act?.firstStomp, leftStomp: !!act?.secondStomp };
    }, [frames, draw]);
    const right = await advance(195, true);
    assert.ok(right.feet[2][1] > 1.25 && right.feet[3][1] < .12, JSON.stringify(right));
    await p.locator('#tank3d').screenshot({ path: path.join(out, '雲竜型・右四股.png') });
    const u = await advance(159, true);
    assert.equal(u.rightStomp, true);
    assert.ok(u.torso > .90 && u.feet[0][0] < -1.30 && u.feet[1][0] < .44, JSON.stringify(u));
    await p.locator('#tank3d').screenshot({ path: path.join(out, '雲竜型・せり上がり.png') });
    const left = await advance(138);
    assert.ok(left.feet[3][1] > 1.25 && left.feet[2][1] < .12, JSON.stringify(left));
    assert.equal((await advance(43)).leftStomp, true);
    const ended = await advance(124);
    assert.equal(ended.form, undefined);
    assert.equal(ended.torso, 0);

    await shiranui.click();
    assert.equal(await shiranui.getAttribute('aria-pressed'), 'true');
    assert.equal(await p.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('leopa-together-v1'));
      return s.geckos.find(g => g.id === s.selected).dohyoForm;
    }), 'shiranui');
    assert.equal(await p.evaluate(() => __leopaTank()._st.gk.mesh.material.map.uuid), skin);
    await p.locator('[data-action=dohyo]').click();
    const ready = await p.evaluate(() => {
      const tank = __leopaTank();
      for (let i = 0; i < 1441 && tank._st.act?.ph === 'go'; i++) tank.advanceDohyo(1, false);
      return tank._st.act?.ph;
    });
    assert.equal(ready, 'do');
    const f = await advance(354, true);
    assert.equal(f.form, 'shiranui');
    assert.ok(f.torso > .90 && f.feet[0][0] < -1.30 && f.feet[1][0] > 1.30, JSON.stringify(f));
    await p.locator('#tank3d').screenshot({ path: path.join(out, '不知火型・せり上がり.png') });
    await p.locator('#geckoTabs [data-action=select]').last().click();
    await p.locator('[data-action=editStart]').click();
    await p.locator('[data-action=setCageOpt][data-id=dohyo]').click();
    await p.locator('[data-action=editDone]').click();
    assert.equal(await p.evaluate(() => __leopaTank().startDohyo()), false);
    assert.equal(await p.locator('[data-action=sumoWear], [data-action=dohyoForm]').count(), 0);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
}

breeding().then(ceremony).then(() => {
  console.log('大型化5世代・151g上限・150gの厳密な境界・抱卵・？？？④・保存・装い・左右の高い四股・雲竜型と不知火型 OK');
  console.log('[]');
}).catch(e => { console.error(e); process.exit(1); });

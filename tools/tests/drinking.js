// 実モデルの舌先と水面、のどの動きを検査する。時間の操作は試験用に配信するソースだけに追加。
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const fs = require('node:fs'), assert = require('node:assert/strict');
const out = process.argv[2] || '/tmp/leopa-tests';
fs.mkdirSync(out, { recursive: true });
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/chromium',
    args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
  try {
    const p = await b.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', locale: 'ja-JP' });
    const errors = [];
    p.setDefaultTimeout(120000);
    p.on('pageerror', e => errors.push(String(e)));
    p.on('console', m => { if (/Shader Error|VALIDATE_STATUS|GL_INVALID/.test(m.text())) errors.push(m.text().slice(0, 220)); });
    await p.addInitScript(() => { window.setInterval = () => 1; });
    const script = fs.readFileSync(__dirname + '/../../js/scene3d.js','utf8')
      .replace('_st: st, _cam: camera,', `_st: st, _cam: camera, _step: stepGecko, _camera: stepCamera, _water: () => placed.find(o => o.water).water,
        _goal:drinkTarget, _ring:ripple.value,
        _draw(){renderer.render(scene,camera);},`);
    await p.route('**/js/scene3d.js', r => r.fulfill({ contentType: 'application/javascript', body: script }));
    await p.goto(process.env.BASE || 'http://localhost:8123');
    await require('./start.js')(p);
    await p.waitForFunction(() => window.__leopaTank()?._st.gk?.glb);
    await p.addStyleTag({ content: '#toast{visibility:hidden}' });
    const water = await p.evaluate(async () => {
      const t = window.t = __leopaTank(), s = window.s = __leopaState(), st = window.st = t._st;
      const g = window.g = s.geckos.find(g => g.id === s.selected);
      s.tut.step = 3;
      g.name = 'しずく';
      document.querySelector('#geckoTabs .chip.on').click();
      t.setActive(false); await Leopa3D.loadKit('assets/decor-kit.bin');
      t.setCage({ size: 'big' }); t.setNight(false);
      window.advance = (n = 1) => { for (let i = 0; i < n; i++) { st.t += 1/30; t._step(1/30); t._camera(1/30); } };
      window.begin = (size, dish) => {
        t.setGecko({ ...g, size, stage: size > .85 ? 'adult' : 'baby' });
        t.setDecor(dish ? [{ t: dish, x: 0, z: 1, rot: 0 }] : []);
        t.setWaterDirty(0);
        Object.assign(st,{ x: 0, y: 0, z: -2, look: 0, yaw: 0, mode: 'idle', t: 10, wait: 500, slope: 0, target: null,
          gait: null, sleeping: false, act: null, sipAt: -10, lick: 0, tiltT: 0, drinkPitch: 0,
          peekT: 0, idleT: 1000, hand: null, meal: null, hunt: null, blinkT: 10 });
        if (!dish) return;
        const target = t._goal(t._water());
        Object.assign(st,{ x: target.x, z: target.z, yaw: target.face, mode: 'drink', wait: 5, lickT: .28, target });
      };
      const rnd = Math.random;
      const sizes = [.5, .73, 1, 1.2, 1.272], failures = [];
      const dishes = Object.keys(Leopa3D.DECOR).filter(k => Leopa3D.DECOR[k].drink);
      if (dishes.length < 8) throw Error('水入れが足りない');
      try {
        Math.random = () => .5;
        for (const kind of dishes) for (const size of sizes) {
          begin(size, kind);
          let ok = false, pulse = false;
          for (let i = 0; i < 115; i++) {
            advance();
            if (st.sipAt === st.t) {
              const { x, y, z, r } = t._water(), tip = st.gk.tongue.localToWorld(new THREE.Vector3(0,0,1));
              if (t._ring.z !== 0 || Math.abs(tip.y - y) >= .026 * size || Math.hypot(tip.x - x,tip.z - z) >= r) throw Error(kind + ' 水面外');
              ok = true;
            }
            if (st.gk.U.uSip.value > .45 && st.gk.U.uSip.value < .7) pulse = true;
          }
          if (!ok || !pulse) failures.push([kind, size, ok, pulse]);
        }
      } finally { Math.random = rnd; }
      return failures;
    });
    assert.deepEqual(water, []);
    await p.evaluate(() => {
      window.drink = () => {
        begin(.76, 'dish'); t.setClose(true); st.elev = .46; st.orbit = 1; st.zoom = .96;
        for (let i = 0; i < 135 && st.sipAt < 0; i++) advance();
        if (st.sipAt < 0) throw Error('舌先が水面に届かない');
        advance(6); t._draw();
      };
      drink();
    });
    assert.ok(await p.evaluate(() => t._ring.z > 0 && t._ring.z < 1 && st.gk.U.uSip.value > 0));
    await p.screenshot({ path: out + '/水飲み.png' });
    assert.ok(await p.evaluate(() => {
      t.setDecor([]); advance();
      return st.mode === 'idle' && !st.target && t._ring.z >= 1 && st.gk.U.uSip.value === 0;
    }));
    await p.emulateMedia({ reducedMotion: 'reduce' });
    await p.evaluate(() => drink());
    assert.ok(await p.evaluate(() => t._ring.z >= 1 && st.gk.U.uSip.value > 0));
    assert.deepEqual(errors, []);
    console.log('水入れ8種と体格5段階・舌先と波紋・のど・水入れの取り外し・動きの軽減 OK\n[]');
  } finally { await b.close(); }
})().catch(e => { console.error(e); process.exit(1); });

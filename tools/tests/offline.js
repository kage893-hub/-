// 同じオリジンで旧版から更新。OLD_RELEASE がなければ同一ファイルの版番号だけを変えて再現。
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const root = path.resolve(__dirname, '../..'), previous = process.env.OLD_RELEASE || root;
const current = fs.readFileSync(path.join(root, 'sw.js'), 'utf8').match(/const VERSION = '([^']+)'/)[1];
let stage = 'old';
const server = http.createServer((req, res) => {
  const base = stage === 'old' ? previous : root;
  const file = new URL(req.url, 'http://localhost').pathname.replace(/^\//, '') || 'index.html';
  const full = path.resolve(base, file);
  if (!full.startsWith(base + '/') || !fs.existsSync(full) || !fs.statSync(full).isFile()) return res.writeHead(404).end();
  const types = { '.js': 'application/javascript', '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.webmanifest': 'application/manifest+json' };
  res.setHeader('Content-Type', types[path.extname(full)] || 'application/octet-stream');
  res.setHeader('Cache-Control', 'no-cache');
  if (stage === 'broken' && file === 'js/save-storage.js') return res.writeHead(503).end();
  if (file === 'sw.js') {
    const src = fs.readFileSync(full, 'utf8');
    res.end(stage === 'old' && previous === root ? src.replace(current, 'leopa-v0') : src + '\n// ' + stage);
  } else fs.createReadStream(full).pipe(res);
});
(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/chromium' });
  try {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
    const p = await ctx.newPage(), errors = [];
    p.on('pageerror', e => errors.push(String(e)));
    await p.addInitScript(() => {
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (k, ...a) { return k.includes('webgl') ? null : get.call(this, k, ...a); };
    });
    const url = 'http://localhost:' + server.address().port + '/';
    await p.goto(url);
    await require('./start.js')(p);
    await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    await p.waitForFunction(() => !!navigator.serviceWorker.controller);
    await p.evaluate(async () => {
      await caches.open('other-app');
      const s = __leopaState();
      s.tut.step = 99;
      s.coins = 724;
      localStorage.setItem('leopa-together-v1', JSON.stringify(s));
    });
    const update = () => p.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready;
      await reg.update();
      const w = reg.installing || reg.waiting;
      if (!w) return 'unchanged';
      return new Promise(resolve => {
        const done = () => { if (['activated', 'redundant'].includes(w.state)) resolve(w.state); };
        w.addEventListener('statechange', done); done();
      });
    });
    stage = 'broken';
    assert.equal(await update(), 'redundant');
    await ctx.setOffline(true);
    await p.reload();
    assert.equal(await p.evaluate(() => __leopaState().coins), 724);
    await ctx.setOffline(false);
    stage = 'new';
    assert.equal(await update(), 'activated');
    const sizes = await p.evaluate(async version => {
      const cache = await caches.open(version);
      const sizes = [];
      for (const f of ['assets/decor-kit.bin', 'assets/gecko.glb', 'js/save-storage.js']) {
        const match = await cache.match(f);
        sizes.push((await match.arrayBuffer()).byteLength);
      }
      return [sizes, (await cache.keys()).length, await caches.has('other-app')];
    }, current);
    assert.ok(sizes[0][0] > 10000000 && sizes[0][1] > 0 && sizes[0][2] > 0 && sizes[1] >= 84 && sizes[2]);
    await ctx.setOffline(true);
    await p.goto(url + '?offline=1');
    await p.waitForSelector('[data-action=noteToggle]');
    assert.deepEqual(await p.evaluate(() => [__leopaState().coins, __leopaState().geckos[0].name]), [724, 'レオ']);
    await p.locator('#caseInfo [data-action=feedMenu]').click();
    await p.locator('[data-action=feed][data-kind=cricketS]').first().click();
    await p.reload();
    assert.equal(await p.evaluate(() => __leopaState().food.cricketS), 9);
    assert.deepEqual(errors, []);
    console.log('更新失敗時の旧版起動・再更新・他アプリのキャッシュ維持・オフラインで再起動と給餌・再読込 OK', sizes);
  } finally { await b.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; }).finally(() => server.close());

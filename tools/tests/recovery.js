// セーブの障害を独立したブラウザ内で再現し、失敗しても元の記録と写真が読めることを調べる。
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict'), fs = require('node:fs');
const out = process.argv[2] || '/tmp/leopa-tests';
fs.mkdirSync(out, { recursive: true });
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/chromium' });
  try {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    const errors = [];
    const src = fs.readFileSync(__dirname + '/../../js/app.js', 'utf8')
      .replace(/\}\)\(\);\s*$/, 'window.T={actions:ACTIONS,saveNow,readState,migrate,toBase64,exportSave,parseBackup,checksum,restoreBackup};})();');
    await ctx.route('**/js/app.js', r => r.fulfill({ body: src, contentType: 'application/javascript' }));
    await ctx.addInitScript(() => {
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (k, ...a) { return k.includes('webgl') ? null : get.call(this, k, ...a); };
      window.setInterval = () => 1;
      window.key = 'leopa-together-v1';
      window.pic = 'leopa-photo-photo1';
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 16;
      window.photoA = canvas.toDataURL();
      canvas.getContext('2d').fillRect(0, 0, 16, 16);
      window.photoB = canvas.toDataURL('image/jpeg');
      window.saved = () => T.readState(localStorage.getItem(key));
    });
    const p = await ctx.newPage();
    p.on('pageerror', e => errors.push(String(e)));
    const url = process.env.BASE || 'http://localhost:8123';
    await p.goto(url);
    await require('./start.js')(p);
    await p.evaluate(async () => {
      const s = __leopaState();
      s.tut = { step: 99 }; s.coins = 321;
      localStorage.setItem(pic, photoA);
      s.albums[s.selected].entries.push({ pid: 'photo1', text: '思い出', t: Date.now() });
      T.saveNow();
      const backup = await T.exportSave();
      const obj = await T.parseBackup(backup);
      if (obj.save.coins !== 321 || obj.photos.photo1 !== photoA) throw Error('写真入り控え');
      const old = await T.parseBackup(backup.replace('LEOPA2:', 'LEOPA1:'));
      if (old.save.geckos.length !== 2) throw Error('旧控え');
      const gz = T.toBase64(fflate.gzipSync(new TextEncoder().encode(JSON.stringify(s))));
      const prev = T.readState(JSON.stringify({ gzip: gz, checksum: T.checksum(gz) }));
      if (JSON.stringify(prev) !== JSON.stringify(s)) throw Error('旧圧縮データ');
      prev.v = 1; delete prev.tut; delete prev.geckos[0].poly;
      const migrated = T.migrate(LeopaStorage.checkState(prev));
      if (migrated.v !== 2 || !migrated.geckos[0].poly || migrated.tut.step !== 99 || migrated.coins !== 321) throw Error('旧データ');
      s.kids = true; LKids.set(true);
      T.actions.backup();
      await Promise.resolve();
      const kidsText = document.querySelector('#sheetBody').innerText;
      if (/[一-龯々]/.test(kidsText)) throw Error(kidsText);
      s.kids = false; LKids.set(false);
      T.actions.backup();
      const input = document.querySelector('#bkIn');
      input.value = backup; await T.actions.bkCheck();
      if (!document.querySelector('[data-action=bkRestore]')) throw Error('プレビュー');
      input.value = '変更'; input.dispatchEvent(new Event('input', { bubbles: true }));
      if (document.querySelector('[data-action=bkRestore]')) throw Error('編集前の控え');
      T.actions.closeSheet();
    });
    // 手元の控えに同じID・別の写真がある状態で、容量不足と書込エラーを再現。
    const checks = await p.evaluate(async () => {
      const s = __leopaState(), raw = localStorage.getItem(key), base = await T.parseBackup(await T.exportSave());
      base.save.coins = 999;
      base.photos.photo1 = photoB;
      const original = Storage.prototype.setItem;
      const ok = [];
      const unchanged = () => localStorage.getItem(key) === raw && localStorage.getItem(pic) === photoA &&
        Object.keys(localStorage).filter(k => k.startsWith('leopa-photo-')).length === 1;
      function reject(obj, label) {
        let failed = false;
        try { T.restoreBackup(structuredClone(obj)); } catch (e) { failed = true; }
        if (!failed || !unchanged()) throw Error(label);
        ok.push(label);
      }
      const missing = structuredClone(base); missing.photos = {}; reject(missing, '写真なし');
      const damaged = structuredClone(base); damaged.save.geckos[1].id = damaged.save.geckos[0].id; reject(damaged, '不正な個体');
      const full = 'X'.repeat(100000);
      try { for (let i = 0; i < 100; i++) localStorage.setItem('filler' + i, full); } catch (e) { /* 実際の書込上限 */ }
      const large = structuredClone(base);
      large.photos.photo1 = 'data:image/png;base64,' + 'A'.repeat(200000);
      reject(large, '容量不足');
      for (const k of Object.keys(localStorage)) if (k.startsWith('filler')) localStorage.removeItem(k);
      Storage.prototype.setItem = function (k, v) {
        if (k === key) throw new DOMException('書き込みテスト', 'QuotaExceededError');
        return original.call(this, k, v);
      };
      reject(base, '本体の書き込み失敗');
      s.coins++;
      T.saveNow();
      if (!unchanged() || document.querySelector('#saveWarning').hidden) throw Error('未保存の案内');
      if ((await T.parseBackup(await T.exportSave())).save.coins !== 322) throw Error('容量不足時の書き出し');
      Storage.prototype.setItem = original;
      T.saveNow();
      if (!document.querySelector('#saveWarning').hidden || saved().coins !== 322) throw Error('再試行');
      T.actions.backup();
      const b64 = btoa(Array.from(new TextEncoder().encode(JSON.stringify(base)), x => String.fromCharCode(x)).join(''));
      document.querySelector('#bkIn').value = 'LEOPA2:p:' + b64 + ':' + T.checksum(b64);
      await T.actions.bkCheck();
      return ok;
    });
    await Promise.all([p.waitForEvent('load'), p.locator('[data-action=bkRestore]').click()]);
    await p.evaluate(async () => {
      const s = __leopaState(), pid = s.albums[s.selected].entries.find(e => e.pid).pid;
      if (s.coins !== 999 || localStorage.getItem('leopa-photo-' + pid) !== photoB || localStorage.getItem(pic)) throw Error('写真の置換');
      s.coins = 700;
      T.saveNow();
      const point = await LeopaStorage.recovery('get');
      if (T.readState(point.raw).coins !== 700) throw Error('自動の控え');
    });
    await p.evaluate(() => {
      const bad = JSON.stringify({ gzip: 'broken', checksum: 'bad' });
      localStorage.setItem(key, bad);
      // 通常どおり閉じると pagehide が保存するため、破損後の書込を禁止。
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, v) { if (k === key) throw Error('テスト'); return set.call(this, k, v); };
    });
    await p.reload();
    await p.waitForTimeout(4100); // 遅れて始まる処理が破損データを上書きしないこと。
    await p.locator('[data-action=bkAuto]').click({ timeout: 5000 });
    await p.waitForSelector('[data-action=bkRestore]', { timeout: 5000 });
    assert.equal(await p.evaluate(() => JSON.parse(localStorage.getItem(key)).gzip), 'broken');
    await p.screenshot({ path: out + '/recovery.png' });
    await Promise.all([p.waitForEvent('load'), p.locator('[data-action=bkRestore]').click()]);
    assert.deepEqual(await p.evaluate(() => {
      const s = __leopaState(), pid = s.albums[s.selected].entries.find(e => e.pid).pid;
      return [s.coins, s.geckos.length, localStorage.getItem('leopa-photo-' + pid) === photoB];
    }), [700, 2, true]);
    // 自動圧縮中に別タブで書き込んだ場合は先のタブの保存を止める。
    const second = await ctx.newPage();
    await second.goto(url);
    await p.evaluate(() => {
      __leopaState().padding = 'a'.repeat(1600000);
      const read = Response.prototype.arrayBuffer;
      const wait = new Promise(resolve => { window.releaseSave = resolve; });
      Response.prototype.arrayBuffer = async function () { await wait; return read.call(this); };
      window.pendingSave = T.saveNow(true);
    });
    await second.evaluate(() => { __leopaState().coins = 888; T.saveNow(); });
    await p.evaluate(async () => { releaseSave(); await pendingSave; T.saveNow(); });
    assert.equal(await p.evaluate(() => saved().coins), 888);
    assert.deepEqual(errors, []);
    console.log(checks.join('・') + '・再試行・写真入り復元・破損からの復帰・別タブ OK');
  } finally { await b.close(); }
})().catch(e => { console.error(e); process.exit(1); });

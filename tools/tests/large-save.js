// 旧JSONから大きいセーブへ移行。保存領域を実際に使い、家系・アルバム・体重の復元と控えを確認。
const assert = require('node:assert/strict'), fs = require('node:fs');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/chromium' });
  try {
    const p = await b.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    const errors = [];
    p.on('pageerror', e => errors.push(String(e)));
    await p.addInitScript(() => {
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (k, ...a) { return k.includes('webgl') ? null : get.call(this, k, ...a); };
    });
    const code = fs.readFileSync(__dirname + '/../../js/app.js', 'utf8')
      .replace(/\}\)\(\);\s*$/, 'window.T = { actions: ACTIONS, saveNow, exportSave, readState, tick, NAMES };})();');
    await p.route('**/js/app.js', r => r.fulfill({ contentType: 'application/javascript', body: code }));
    await p.goto(process.env.BASE || 'http://localhost:8123');
    await require('./start.js')(p);
    const metrics = await p.evaluate(async () => {
      const key = 'leopa-together-v1', s = __leopaState(), a = T.actions;
      T.saveNow();
      const original = JSON.parse(localStorage.getItem(key));
      if (original.v !== 2 || original.geckos[0].name !== 'レオ') throw Error('旧形式');
      const now = Date.now();
      s.cases = 2500; s.tut = { step: 99 }; s.nextId = 2501;
      for (let i = 3; i <= 2500; i++) {
        const g = structuredClone(s.geckos[i % 2]);
        g.id = 'big' + i; g.name = T.NAMES[i - 3] || 'レオパ' + (i - 2002);
        g.seed = Math.floor(1e9 * Math.random()); g.growth = 160; g.gen = 2;
        g.parents = { mom: { ...s.familyRecords[s.geckos[1].id] }, dad: { ...s.familyRecords[s.geckos[0].id] } };
        g.wlog = Array.from({ length: 90 }, (_, j) => {
          const t = now - (89 - j) * 86400000, d = new Date(t);
          return { t, d: [d.getFullYear(), d.getMonth() + 1, d.getDate()].join('-'), w: Math.round(30 + Math.random() * 45) };
        });
        s.albums[g.id] = { name: g.name, entries: [{ t: now, text: 'たまごから生まれた' }] };
        s.geckos.push(g);
      }
      s.careGroups = Array.from({ length: 20 }, (_, i) => ({ name: '一覧' + i, ids: s.geckos.map(g => g.id) }));
      s.geckos.forEach(g => { g.showBest = { orange: 48, hypo: 39, pattern: 65, lav: 52, mono: 73, rare: 42 }; });
      // 写真の実データも別キーに保存し、控えから取り戻す。
      const canvas = document.createElement('canvas');
      canvas.width = 640; canvas.height = 480;
      const ctx = canvas.getContext('2d');
      for (let i = 0; i < 12; i++) {
        ctx.fillStyle = 'hsl(' + (30 * i) + ' 80% 70%)'; ctx.fillRect(0, 0, 640, 480);
        ctx.font = '64px sans-serif'; ctx.fillStyle = '#fff'; ctx.fillText('レオパ ' + i, 120, 250);
        const pid = 'memory' + i;
        localStorage.setItem('leopa-photo-' + pid, canvas.toDataURL('image/jpeg'));
        s.albums.big2500.entries.push({ t: now, pid, text: '記念写真' });
      }
      const lastPhoto = localStorage.getItem('leopa-photo-memory11');
      s.selected = 'big2500';
      const start = performance.now();
      T.tick();
      const rendered = performance.now();
      if (document.querySelectorAll('#geckoTabs [data-action=select]').length > 25 || !document.querySelector('#geckoTabs .on[data-id=big2500]')) throw Error('ケース');
      a.careMenu();
      const nav = document.querySelector('#careRows select');
      nav.value = 24; nav.dispatchEvent(new Event('change'));
      if (!document.querySelector('#careRows [data-id=big2500]')) throw Error('末尾');
      a.closeSheet(); a.family({ dataset: { id: s.geckos[0].id } });
      const lastPage = selector => {
        const el = document.querySelector(selector + ' select');
        el.selectedIndex = el.options.length - 1; el.dispatchEvent(new Event('change'));
        if (!document.querySelector(selector + ' [data-id=big2500]')) throw Error(selector + 'の末尾');
      };
      if (document.querySelectorAll('#familyChildren button.lineage-node').length !== 48) throw Error('家系図');
      lastPage('#familyChildren');
      document.querySelector('#familyChildren [data-id=big2500]').click();
      const compareStart = performance.now();
      document.querySelector('.lineage [data-action=compare]').click();
      if (document.querySelectorAll('.cmp-pictures .gsvg').length !== 2 ||
          document.querySelector('.cmp-info > div:last-child b').textContent !== s.geckos.at(-1).name) throw Error('末尾の親子比較');
      const compareMs = performance.now() - compareStart;
      document.querySelector('.cmp-heading [data-cmp=back]').click();
      if (!document.querySelector('.lineage .focus').textContent.includes(s.geckos.at(-1).name)) throw Error('家系の復帰');
      a.closeSheet();
      document.querySelector('[data-view=dex]').click();
      document.querySelector('[data-action=dexTab][data-tab=rec]').click();
      if (document.querySelectorAll('#albumRows [data-action=album]').length !== 100) throw Error('アルバム');
      lastPage('#albumRows'); T.tick();
      if (!document.querySelector('#albumRows [data-id=big2500]')) throw Error('アルバムのページ維持');
      document.querySelector('[data-view=case]').click();
      a.showMenu({ dataset: { lv: '0' } });
      const group = [...document.querySelectorAll('.show-group')].sort((a,b) => parseInt(b.querySelector('b').textContent) - parseInt(a.querySelector('b').textContent))[0];
      const n = parseInt(group.querySelector('b').textContent);
      group.click();
      const at = performance.now();
      document.querySelector('[data-action=showBatch]').click();
      const judged = performance.now();
      if (n < 1000 || s.geckos.filter(g => g.showDay).length !== n || s.shows.length !== 30) throw Error(JSON.stringify({n,entered:s.geckos.filter(g => g.showDay).length, shows:s.shows?.length, toast:document.querySelector('#toast').textContent, sample:s.geckos.slice(0,5).map(g=>g.id)}));
      a.closeSheet();
      const before = performance.now();
      T.saveNow();
      const saved = performance.now(), raw = localStorage.getItem(key);
      if (!JSON.parse(raw).gzip || JSON.stringify(T.readState(raw)) !== JSON.stringify(s)) throw Error('保存に失敗');
      s.coins++;
      await T.saveNow(true);
      if (T.readState(localStorage.getItem(key)).coins !== s.coins) throw Error('自動保存');
      const pending = T.saveNow(true);
      s.coins++;
      T.saveNow();
      await pending;
      if (T.readState(localStorage.getItem(key)).coins !== s.coins) throw Error('即時保存の上書き');
      const text = await T.exportSave();
      a.backup(); document.querySelector('#bkIn').value = text;
      await a.bkCheck();
      if (!document.querySelector('#bkPreview [data-action=bkRestore]')) throw Error('控え');
      const coins = s.coins;
      localStorage.removeItem('leopa-photo-memory11');
      s.coins = 0; T.saveNow();
      if (T.readState(localStorage.getItem(key)).coins !== 0) throw Error('復元前');
      return { n, coins, lastPhoto, compareMs, tickMs: rendered - start, judgeMs: judged - at, saveMs: saved - before, json: JSON.stringify(s).length, packed: raw.length };
    });
    const { lastPhoto, ...log } = metrics;
    console.log(log);
    await Promise.all([p.waitForEvent('load'), p.locator('#bkPreview [data-action=bkRestore]').click()]);
    await p.waitForFunction(() => window.T);
    assert.deepEqual(await p.evaluate(() => {
      const s = __leopaState();
      return [s.coins, s.geckos.length, s.geckos[0].name, s.geckos.at(-1).wlog.length, s.familyRecords.big2500.parents.mom === s.geckos[1].id,
        s.selected, s.albums.big2500.entries[0].text, s.geckos.filter(g => g.showDay).length];
    }), [metrics.coins, 2500, 'レオ', 90, true, 'big2500', 'たまごから生まれた', metrics.n]);
    assert.deepEqual(await p.evaluate(() => {
      const s = __leopaState();
      return [s.careGroups.length, s.careGroups.every(group => group.ids.length === 2500 && group.ids.at(-1) === 'big2500'),
        s.geckos.every(g => Object.keys(g.showBest).length === 6 && g.showBest.orange >= 48)];
    }), [20, true, true]);
    assert.equal(await p.evaluate(() => {
      const photos = __leopaState().albums.big2500.entries.filter(e => e.pid);
      if (photos.length !== 12 || !photos.every(e => localStorage.getItem('leopa-photo-' + e.pid))) throw Error('写真の件数');
      return localStorage.getItem('leopa-photo-' + photos.at(-1).pid);
    }), lastPhoto);
    assert.deepEqual(errors, []);
    console.log('2500匹の家系・末尾の親子比較・90日間の体重・写真12枚・全ページ出品・圧縮・控え・再読込 OK\n[]');
  } finally { await b.close(); }
})().catch(e => { console.error(e); process.exit(1); });

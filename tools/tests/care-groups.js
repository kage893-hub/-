// 編集途中の選択、グループと既存の絞り込みの併用、大所帯と旧データ。
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict'), fs = require('node:fs');
const out = process.argv[2] || '/tmp/leopa-tests';
fs.mkdirSync(out, { recursive: true });
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/chromium' });
  try {
    const p = await b.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', locale: 'ja-JP' });
    const errors = [];
    p.on('pageerror', e => errors.push(String(e)));
    await p.addInitScript(() => {
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function(k, ...a) { return k.includes('webgl') ? null : get.call(this, k, ...a); };
      window.setInterval = () => 1;
    });
    const code = fs.readFileSync(__dirname + '/../../js/app.js', 'utf8')
      .replace(/\}\)\(\);\s*$/, 'window.T = { actions: ACTIONS, migrate, saveNow, sendAway };})();');
    await p.route('**/js/app.js', r => r.fulfill({ contentType: 'application/javascript', body: code }));
    await p.goto(process.env.BASE || 'http://localhost:8123');
    await require('./start.js')(p);
    const act = a => p.locator('#sheetBody [data-action=' + a + ']').first().click();
    const group = i => p.locator('#careGroups button').nth(i).click();
    const groups = () => p.evaluate(() => __leopaState().careGroups);
    const shot = async name => {
      await p.waitForTimeout(330);
      assert.ok(await p.locator('#sheetBody').evaluate(e => e.scrollWidth <= e.clientWidth + 1), name);
      await p.screenshot({ path: out + '/' + name + '.png' });
    };
    const filter = f => p.locator('[data-action=careFilter][data-filter=' + f + ']').click();
    await p.evaluate(() => {
      const s = __leopaState(), a = s.geckos;
      s.tut.step = 99;
      const old = structuredClone(s); delete old.careGroups;
      if (T.migrate(old).careGroups.length) throw Error('旧セーブ');
      s.cases = 8;
      s.geckos = ['ひなた','しずく','こはく','ゆず','こはく','おもち','ラムネ','まろん'].map((name,i) => ({
        ...structuredClone(a[i%2]), id: 'test' + i, name, growth: i < 2 ? 26 : 165, hunger: i % 2 ? 84 : 52,
        genes: LeopaGenetics.normGenes(i === 1 ? { snow: 1 } : i === 4 ? { alb: 2 } : {}), clean: 90,
        seed: 22 + i * 2,
      }));
      s.selected = 'test0'; s.favorites = ['test0','test2'];
      T.actions.careMenu();
    });
    await act('groupNew');
    await p.locator('.group-presets button').first().click();
    await p.selectOption('#groupFilter', 'baby'); await p.click('#groupAll');
    await p.selectOption('#groupFilter', 'all');
    await p.locator('.group-member input[value=test2]').check();
    await shot('グループ作成');
    await act('groupSave');
    assert.deepEqual(await groups(), [{ name:'育成中', ids:['test0','test1','test2'] }]);
    await shot('育成中');
    await filter('food'); assert.equal(await p.locator('.care-person').count(), 2);
    await p.fill('#careSearch','コハク'); await act('careSelect');
    assert.equal(await p.evaluate(() => __leopaState().selected), 'test2');
    await p.locator('[data-action=careBack]').click();
    assert.equal(await p.inputValue('#careSearch'), 'コハク');
    assert.equal(await p.locator('#careGroups [aria-pressed=true] span').innerText(), '育成中');
    await act('groupNew');
    await p.fill('#groupName','育成中'); assert.ok(await p.locator('[data-action=groupSave]').isDisabled());
    await p.fill('#groupName','繁殖候補'); await p.fill('#groupSearch','こはく');
    await p.click('#groupAll'); await act('groupSave');
    assert.deepEqual((await groups())[1].ids, ['test2','test4']);
    await filter('favorite'); assert.equal(await p.locator('.care-person').count(),1);
    await group(0); assert.equal(await p.locator('.care-person').count(),2);
    await group(2); await act('groupEdit');
    await p.fill('#groupName','変更'); await p.click('#groupAll'); await act('careMenu');
    assert.deepEqual((await groups())[1], { name:'繁殖候補', ids:['test2','test4'] });
    await act('groupEdit'); await p.fill('#groupName','候補A');
    await p.selectOption('#groupFilter','picked'); await p.locator('.group-member').first().click();
    await act('groupSave');
    assert.deepEqual((await groups())[1], { name:'候補A', ids:['test4'] });
    await p.evaluate(() => { const s=__leopaState(); s.geckos.reverse(); s.geckos[3].name='そら'; T.saveNow(); });
    await p.reload(); await p.waitForFunction(() => window.T);
    await p.evaluate(() => T.actions.careMenu()); await group(2);
    assert.match(await p.locator('#careRows').innerText(), /そら/);
    await act('groupEdit'); await act('groupRemove'); await p.click('#keepGroup');
    assert.equal((await groups()).length, 2);
    await act('groupRemove'); await act('groupDelete');
    assert.deepEqual(await p.evaluate(() => [__leopaState().geckos.length, __leopaState().favorites]), [8,['test0','test2']]);
    assert.equal((await groups()).length, 1);
    await p.evaluate(() => {
      const s = __leopaState();
      T.sendAway(s.geckos.find(g => g.id === 'test2'), 1, 'テスト');
      s.kids = true; LKids.set(true); T.actions.careMenu();
    });
    assert.deepEqual((await groups())[0].ids,['test0','test1']);
    await p.setViewportSize({width:320,height:568});
    assert.doesNotMatch(await p.getAttribute('#careSearch','placeholder'), /[一-鿿]/);
    await act('groupNew');
    assert.equal(await p.getAttribute('#groupName','placeholder'), '12もじまで');
    assert.doesNotMatch(await p.getAttribute('#groupSearch','placeholder'), /[一-鿿]/);
    assert.doesNotMatch(await p.getAttribute('#groupFilter','aria-label'), /[一-鿿]/);
    await act('careMenu');
    await group(1); await act('groupEdit'); await shot('グループ編集ひらがな');
    assert.doesNotMatch(await p.locator('#sheetBody').innerText(), /[一-鿿]/);
    await p.evaluate(() => {
      const s = __leopaState();
      s.kids = false; LKids.set(false); s.cases = 2500;
      s.geckos = Array.from({ length: 2500 }, (_, i) => ({ ...s.geckos[0], id: 'x'+i, name: 'テスト'+i }));
      s.careGroups = [null,{name:'  すみれ  ',ids:['x1','x1',null,'x3','gone']},{name:'スミレ',ids:[]}];
      LeopaActivities.normalize(s); T.actions.careMenu();
    });
    assert.deepEqual(await groups(),[{ name:'すみれ', ids:['x1','x3'] }]);
    await act('groupNew'); await p.fill('#groupName','<b>とても長い名前</b>');
    assert.ok(await p.locator('[data-action=groupSave]').isDisabled());
    await p.fill('#groupName','<b>＆"あいうえおかき');
    assert.equal(await p.locator('.group-member').count(), 40);
    await p.click('#groupAll'); await p.locator('#groupList select').first().selectOption('62');
    assert.ok(await p.locator('input[value=x2499]').isChecked());
    await p.locator('input[value=x2498]').uncheck();
    await act('groupSave');
    assert.equal((await groups())[1].ids.length, 2499);
    await p.waitForFunction(() => {
      const btn = document.querySelector('.group-tabs [aria-pressed=true]');
      const parent = btn.parentNode.getBoundingClientRect(), r = btn.getBoundingClientRect();
      return r.left >= parent.left - 1 && r.right <= parent.right + 1;
    });
    assert.equal(await p.locator('#careGroups b').count(), 0);
    await shot('グループ2500');
    await p.fill('#careSearch','テスト2499');
    assert.equal(await p.locator('[data-action=careSelect]').getAttribute('data-id'), 'x2499');
    assert.deepEqual(errors, []);
    console.log('グループ作成・同名・重複所属・編集と削除・絞り込み・里親・旧データ・ひらがな・2500匹 OK\n[]');
  } finally { await b.close(); }
})().catch(e => { console.error(e); process.exit(1); });

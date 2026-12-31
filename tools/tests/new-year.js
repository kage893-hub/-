// 2027年の新春福まつり。時計とストレージはテスト専用のブラウザ内だけで差し替える。
const assert = require('node:assert/strict'), fs = require('node:fs');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const out = process.argv[2] || '/tmp/leopa-tests';
fs.mkdirSync(out, { recursive: true });
const start = Date.parse('2027-01-01T00:00:00+09:00'), midnight = day => start + (day - 1) * 86400000;
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/chromium', args: ['--disable-webgl'] });
  try {
    const p = await browser.newPage({ viewport: {width:390,height:844}, locale:'ja-JP', timezoneId:'Asia/Tokyo', serviceWorkers:'block' });
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    const src = fs.readFileSync(__dirname+'/../../js/app.js','utf8').replace(/\}\)\(\);\s*$/,
      'window.T={a:ACTIONS,renderView,tick,saveNow,exportSave,parseBackup,migrate,closeSheet,checkNewYear};})();');
    await p.route('**/js/app.js', r=>r.fulfill({contentType:'application/javascript',body:src}));
    await p.route('https://fonts.googleapis.com/**',r=>r.abort());
    await p.addInitScript(t=>{
      const Original = Date;
      window.when = +sessionStorage.when || t;
      window.Date = class extends Original {
        constructor(...a) { super(...(a.length ? a : [when])); }
        static now() { return when; }
      };
      window.setInterval = () => 1;
      window.setDate = t => { sessionStorage.when = window.when = t; T.tick(); };
      window.draw = n => {
        const random = Math.random;
        Math.random = () => (n+.5)/100;
        const b = document.querySelector('[data-action=newYearDraw]');
        b.click(); b.click();
        Math.random = random;
      };
    }, start-1);
    const click = name => p.locator('[data-action="'+name+'"]').first().click();
    const status = () => p.evaluate(()=>{
      const {newYear27:record,coins,cageOwn,decorInv}=__leopaState();
      return {record,coins,owned:cageOwn?.newYear27||0,pine:decorInv.kadomatsu||0,mochi:decorInv.kagamiMochi||0};
    });
    const shot = async name => {
      await p.waitForTimeout(360);
      await p.evaluate(()=>Promise.all([...document.querySelectorAll('#newYear img')].map(i=>i.decode())));
      assert.ok(await p.evaluate(()=>document.body.scrollWidth<=innerWidth && document.querySelector('#sheetBody').scrollWidth<=innerWidth+1));
      await p.screenshot({path:out+'/'+name+'.png',animations:'disabled'});
    };
    const move = n => p.evaluate(t=>setDate(t),midnight(n));
    await p.goto(process.env.BASE||'http://localhost:8123');
    await require('./start.js')(p);
    await p.evaluate(async()=>{
      const s = __leopaState();
      s.tut = {step:99}; s.coins = 400; s.cageOwn={glass:1,std:1,zenGarden:1};
      s.selected = s.geckos[0].id; s.geckos[0].cage = {theme:'zenGarden',size:'std'};
      s.geckos[0].decor = [{t:'dish', x:0, z:0, rot:0}];
      delete s.newYear27;
      await T.saveNow();
    });
    await p.reload();
    assert.equal(await p.locator('.ny-entry').count(),0);
    const before = await status();
    assert.deepEqual(before,{record:{draws:{},logins:[]},coins:400,owned:0,pine:0,mochi:0});
    await p.evaluate(()=>{
      T.a.buyCage({dataset:{id:'newYear27',kind:'theme'}});
      T.a.buyDecor({dataset:{t:'kadomatsu'}});
      T.a.buyDecor({dataset:{t:'kagamiMochi'}});
    });
    assert.deepEqual(await status(),before);
    // 非表示では配布しない。日本時間の元日0時に初回の3点とコインを一緒に受け取る。
    await p.evaluate(t=>{
      Object.defineProperty(document,'hidden',{value:true,configurable:true});
      setDate(t);
      delete document.hidden;
    },start);
    assert.deepEqual(await status(),before);
    await p.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    const first = {record:{draws:{},logins:[1]},coins:700,owned:1,pine:1,mochi:1};
    assert.deepEqual(await status(),first);
    assert.deepEqual(await p.evaluate(()=>{const s=__leopaState(); return [s.cageOwn.zenGarden,s.geckos[0].cage.theme,s.geckos[0].decor];}),[1,'zenGarden',[{t:'dish',x:0,z:0,rot:0}]]);
    await p.reload();
    assert.deepEqual(await status(),first);
    await click('newYearMenu');
    await shot('new-year');
    await p.evaluate(()=>draw(2));
    assert.deepEqual(await status(),{...first,record:{logins:[1],draws:{1:1}},coins:1000});
    await shot('new-year-fortune');
    await p.reload();
    await click('newYearMenu');
    assert.equal(await p.locator('[data-action=newYearDraw]').count(),0);
    assert.equal(await p.locator('.ny-result strong').innerText(),'大吉');
    await click('decorateCageSet');
    await p.locator('[data-action=setCageOpt][data-id=newYear27]').click();
    assert.equal(await p.locator('[data-action=pickDecor][data-t=kadomatsu]').count(),1);
    assert.equal(await p.locator('[data-action=pickDecor][data-t=kagamiMochi]').count(),1);
    // イラスト表示でも、実際の家具の持ち数・位置と連動する。
    assert.ok(await p.locator('.flat-garden').isVisible());
    for (const [id,x] of [['kadomatsu',.16],['kagamiMochi',.84]]) {
      await p.locator('[data-action=pickDecor][data-t='+id+']').click();
      await p.locator('#tank3d').evaluate((el,x)=>{
        const r=el.getBoundingClientRect();
        el.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:r.left+r.width*x,clientY:r.top+r.height*.49}));
      },x);
    }
    assert.equal(await p.locator('.flat-present').count(),2);
    await click('editDone');
    await p.waitForTimeout(2600);
    await shot('new-year-case');
    await p.evaluate(()=>T.saveNow());
    await p.reload();
    assert.equal(await p.evaluate(()=>__leopaState().geckos.find(g=>g.id===__leopaState().selected).cage.theme),'newYear27');
    assert.equal((await status()).pine,0);
    assert.equal((await status()).mochi,0);
    assert.equal(await p.locator('.flat-present').count(),2);
    await p.evaluate(()=>{__leopaState().kids=true; T.renderView();});
    await move(3);
    assert.equal((await status()).coins,1100);
    await p.setViewportSize({width:320,height:670});
    await click('newYearMenu');
    await p.locator('#newYear summary').click();
    await shot('new-year-kids');
    const words = await p.locator('#newYear').innerText();
    assert.doesNotMatch(words,/ひつず|きょうのふん/);
    assert.doesNotMatch(words,/[一-龯ァ-ヶ]/);
    await p.evaluate(()=>draw(0));
    await p.waitForTimeout(100);
    assert.doesNotMatch(await p.locator('.ny-result').innerText(),/[一-龯ァ-ヶ]/);
    assert.equal((await status()).coins,2100);
    await p.evaluate(()=>{__leopaState().kids=false; T.renderView();});
    // 時計を戻してから進めても、過去の日は再配布されない。
    await move(1); await move(3);
    assert.equal((await status()).coins,2100);
    // 保存失敗のあとで再試行。成功するまで配布前の記録と残高を保つ。
    await p.evaluate(()=>{
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function(k,v) {
        if(k==='leopa-together-v1') throw new DOMException('容量不足','QuotaExceededError');
        return write.call(this,k,v);
      };
      window.fixStorage = ()=>{ Storage.prototype.setItem=write; };
    });
    await move(4);
    assert.equal((await status()).coins,2100);
    await p.evaluate(()=>fixStorage());
    await click('newYearMenu');
    assert.equal((await status()).coins,2250);
    await move(5);
    assert.equal(await p.locator('#newYear').count(),0);
    await move(7);await move(8);await move(9);await move(10);await move(11);
    const last = await status();
    assert.deepEqual(last.record.logins,[1,3,4,5,7,8,9]);
    assert.equal(last.coins,3500);
    assert.deepEqual([last.pine,last.mochi,last.owned],[0,0,1]);
    await p.setViewportSize({width:390,height:844});
    await click('newYearMenu');
    await p.evaluate(()=>draw(99));
    assert.equal((await status()).coins,3550);
    await shot('new-year-complete');
    await p.evaluate(async()=>{
      const saved = T.migrate((await T.parseBackup(await T.exportSave())).save);
      if (JSON.stringify(saved.newYear27)!==JSON.stringify(__leopaState().newYear27) || saved.coins!==3550 || !saved.cageOwn.newYear27) throw Error('控え');
    });
    await move(12);
    assert.equal(await p.locator('#newYear,.ny-entry').count(),0);
    await p.reload();
    assert.equal(await p.locator('.ny-entry').count(),0);
    assert.deepEqual(await status(),{...last,coins:3550,record:{logins:last.record.logins,draws:{1:1,3:0,11:4}}});
    await click('editStart');
    assert.ok(await p.locator('[data-action=setCageOpt][data-id=newYear27]').isVisible());
    // 抽選の各区間と、初ログインが最終日になる場合。
    assert.deepEqual(await p.evaluate(()=>{
      const N=LeopaNewYear, s={welcomed:true,coins:0,decorInv:{},newYear27:N.normalize()};
      Object.assign(s,N.reward(s,11,false));
      const counts={};
      const random=Math.random;
      for(let i=0;i<100;i++){
        Math.random=()=>i/100;
        const gain=N.reward(s,11,true).coins-s.coins;
        counts[gain]=(counts[gain]||0)+1;
      }
      Math.random=random;
      return [counts,s.newYear27.logins,s.coins,s.cageOwn.newYear27,s.decorInv,N.reward(s,11,false),N.day(Date.parse('2027-01-11T23:59:59.999+09:00'))];
    }),[{50:40,100:30,150:20,300:9,1000:1},[11],300,1,{kadomatsu:1,kagamiMochi:1},null,11]);
    assert.deepEqual(errors,[]);
    console.log('新春福まつりの旧セーブ・開始/終了・日またぎ・7日間・みくじ・確率・二重受取・容量不足・控え・ひらがな OK');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

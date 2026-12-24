// 展示室は通信・WebGLなしでも使用可能。共有先は開かず、渡すファイルを検査する。
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict'), fs = require('node:fs');
const out = process.argv[2] || '/tmp/leopa-tests';
fs.mkdirSync(out, { recursive: true });
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/chromium' });
  try {
    const p = await b.newPage({ serviceWorkers: 'block', locale: 'ja-JP', viewport: { width:390, height:844 } });
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    p.setDefaultTimeout(90000);
    const app = fs.readFileSync(__dirname+'/../../js/app.js','utf8')
      .replace(/\}\)\(\);\s*$/, 'window.T={newGecko,snap,closeSheet,renderView,switchView,actions:ACTIONS,saveNow,parseBackup,exportSave,restoreBackup,restoreLock:()=>{saveLocked=true;saveRevision++;}};})();');
    await p.route('**/js/app.js', r => r.fulfill({contentType:'text/javascript', body:app}));
    await p.route('https://fonts.googleapis.com/**', r => r.abort());
    await p.addInitScript(() => {
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (kind,...args) { return kind.includes('webgl') ? null : get.call(this,kind,...args); };
      window.setInterval = () => 1;
      window.labels = [];
      const fill = CanvasRenderingContext2D.prototype.fillText;
      CanvasRenderingContext2D.prototype.fillText = function (s,...a) { labels.push(s); return fill.call(this,s,...a); };
    });
    await p.goto(process.env.BASE || 'http://localhost:8123');
    const counts = await p.evaluate(async () => {
      const s = __leopaState(), now = Date.now(), G = LeopaGenetics;
      s.welcomed = true; s.starters = []; s.tut.step = 99;
      const make = (name, sex, type, growth, gen) => T.newGecko({name,sex,...G.DEX[type].rep,growth,gen});
      const first = make('こはく','F',2,180,1), mom = make('しらたま','F',11,160,2), baby = make('つきみ','F',12,27,3);
      const other = make('こはく','M',0,200,1);
      first.adopted = now - 900000; first.growth0 = 26;
      mom.parents = {mom:T.snap(first,1)}; baby.parents = {mom:T.snap(mom,1)};
      mom.hatched = baby.hatched = true;
      s.geckos = [baby,other,mom,first]; s.selected = baby.id;
      const sun = new Date(2026,10,1), key = d => LeopaGallery.weekly(d).key;
      if (key(new Date(2026,9,31,23,59))===key(sun) || key(new Date(2026,10,7,23,59))!==key(sun) ||
          key(new Date(2026,10,22))!==key(sun)) throw Error('日曜の切り替え');
      const options = () => LeopaGallery.subjects(s,baby.id,g=>!g.secretMorph);
      const ids = o => o.line[0].members.map(g=>g.id);
      if (ids(options()).join()!==[first.id,mom.id,baby.id].join() || options().first[0].members[0].id!==first.id) throw Error('親子関係・並び替え');
      const canvas = document.createElement('canvas');
      canvas.width = 500; canvas.height = 300;
      const x = canvas.getContext('2d');
      x.fillStyle = '#547571'; x.fillRect(0,0,500,300);
      x.fillStyle = '#ff00ff'; x.fillRect(0,247,500,53);
      localStorage.setItem('leopa-photo-sample',canvas.toDataURL());
      s.albums = {
        [first.id]:{name:first.name,entries:[{t:first.adopted,text:'ショップからおむかえした'}]},
        [baby.id]:{name:baby.name,entries:[{t:now,text:'わが家の一枚',pid:'sample'}]}
      };
      s.geckos.pop();
      if (ids(options())[0]!==first.id || options().first[0].members[0].id!==first.id) throw Error('旅立ち・同名');
      s.familyRecords[first.id].secretMorph='phoenix';
      if (options().line.length) throw Error('未発見の姿');
      delete s.familyRecords[first.id].secretMorph;
      const saved = s.geckos;
      s.geckos = Array.from({length:2500},(_,i)=>({...other,id:'extra-'+i,name:'スミレ'+i}));
      const many = options().home.length;
      s.geckos = saved;
      for (const id of Object.keys(s.familyRecords)) if (id.startsWith('extra-')) delete s.familyRecords[id];
      T.closeSheet(); s.dexTab = 'rec'; T.switchView('dex');
      await T.saveNow();
      return [many,s.exhibits.length];
    });
    assert.deepEqual(counts,[2500,0]);
    const click = s => p.locator(s).first().evaluate(b => { if(b.disabled) throw Error('disabled '+b.textContent); b.click(); });
    const doIt = a => click('[data-gal='+a+']');
    const open = async topic => {
      await click('[data-topic='+topic+']');
      await p.waitForSelector('.gal-preview img');
    };
    const size = async () => {
      for (const width of [320,390]) {
        await p.setViewportSize({width,height:844});
        assert.ok(await p.evaluate(()=>[document.documentElement,document.querySelector('#sheetBody')].every(el=>el.scrollWidth <= el.clientWidth+1)), '横にはみ出す');
      }
    };
    await click('#view-dex [data-action=gallery]'); await size();
    await p.context().setOffline(true);
    await open('line'); await size();
    await p.fill('#galNote','また来年もいっしょに。');
    await p.evaluate(()=>{labels.length=0});
    await click('#galHide');
    const stamps = await p.evaluate(()=>labels.join(' '));
    assert(!/こはく|しらたま|つきみ|来年/.test(stamps));
    await p.evaluate(()=>{
      window.files = [];
      LeopaPhotoSave.share = async f => { files.push(f); return 'cancelled'; };
      LeopaPhotoSave.download = f => { files.push(f); };
    });
    await doIt('share');
    assert.deepEqual(await p.evaluate(()=>[files.length,files[0].type,files[0].name.includes('つきみ')]),[1,'image/jpeg',false]);
    await click('#galHide');
    // 画像を保存できてもセーブ本体を書けない場合に、一時画像とカードを両方取り消す。
    const original = await p.evaluate(() => {
      const write = Storage.prototype.setItem;
      window.unblock = () => { Storage.prototype.setItem = write; };
      Storage.prototype.setItem = function (key, val) {
        if (key === 'leopa-together-v1') throw new DOMException('容量不足', 'QuotaExceededError');
        return write.call(this, key, val);
      };
      return localStorage.getItem('leopa-together-v1');
    });
    await doIt('save');
    assert.deepEqual(await p.evaluate(before => {
      unblock();
      return [__leopaState().exhibits.length,localStorage.getItem('leopa-together-v1') === before,
        Object.keys(localStorage).filter(k => k.startsWith('leopa-photo-'))];
    },original),[0,true,['leopa-photo-sample']]);
    await doIt('save'); await p.waitForSelector('.gal-topics');
    await open('home'); await doIt('choose');
    await p.fill('#galSearch','ツキミ'); assert.equal(await p.locator('[data-gal=select]').count(),1);
    await doIt('select'); await p.waitForSelector('.gal-preview img');
    await p.selectOption('#galPhoto','1'); await p.waitForSelector('.gal-preview img');
    await click('#galHide'); await doIt('download');
    const photo = await p.evaluate(async () => {
      const im = await createImageBitmap(files.at(-1));
      const c = document.createElement('canvas'); c.width=im.width;c.height=im.height;
      const x = c.getContext('2d'); x.drawImage(im,0,0);
      const pix = x.getImageData(100,400,850,400).data;
      for (let i=0; i<pix.length; i+=4) if(pix[i]>230&&pix[i+1]<35&&pix[i+2]>230) throw Error('焼き込みが残っている');
      return [im.width,im.height,files.length];
    });
    assert.deepEqual(photo,[1080,1350,2]);
    await doIt('save'); await p.waitForSelector('.gal-topics');
    await open('first'); await doIt('save'); await p.waitForSelector('.gal-topics');
    const checked = await p.evaluate(async()=>{
      const s=__leopaState();
      const backup=await T.parseBackup(await T.exportSave());
      const record=backup.save.exhibits[0], old=record.pid;
      const good=backup.photos[old];
      localStorage.setItem('leopa-photo-'+old,'replaced');
      // 実際の復元と同じく、再読込時に古い状態を書き戻さない。
      T.restoreLock();
      T.restoreBackup(backup);
      return [s.exhibits.length, Object.keys(backup.photos).length, s.albums[s.selected].entries.length,
        s.exhibits[1].names.length,s.exhibits[2].note,record.pid!==old,localStorage.getItem('leopa-photo-'+record.pid)===good];
    });
    assert.deepEqual(checked,[3,4,1,0,'また来年もいっしょに。',true,true]);
    await p.context().setOffline(false);
    await p.reload();
    await p.evaluate(()=>{const s=__leopaState();s.kids=true;s.dexTab='rec';T.switchView('dex')});
    await click('#view-dex [data-action=gallery]');
    assert.equal(await p.locator('[data-gal=view]').count(),3);
    await size();
    await p.waitForFunction(()=>!/[一-龯ァ-ヶ]/.test(document.querySelector('#gallery').innerText));
    await p.screenshot({path:out+'/gallery-kids.png',animations:'disabled'});
    await click('[data-gal=view][data-index="0"]');await p.waitForSelector('.gal-preview img');
    await doIt('menu');
    await click('[data-gal=view][data-index="2"]');await p.waitForSelector('.gal-preview img');
    await p.evaluate(()=>{labels.length=0});await click('#galHide');
    assert(!/こはく|つきみ|来年/.test(await p.evaluate(()=>labels.join(' '))));
    await doIt('remove');await doIt('view');await p.waitForSelector('.gal-preview img');
    assert.equal(await p.evaluate(()=>__leopaState().exhibits.length),3);
    await doIt('remove'); await doIt('delete'); await p.waitForSelector('.gal-topics');
    assert.deepEqual(await p.evaluate(()=>[__leopaState().exhibits.length,!!localStorage.getItem('leopa-photo-sample')]),[2,true]);
    await doIt('close');
    await p.evaluate(()=>T.actions.album({dataset:{id:__leopaState().selected}}));
    await click('#sheet [data-action=gallery]');await doIt('close');
    assert.ok(await p.locator('#sheet .album').count());
    assert.deepEqual(errors,[]);
    console.log('展示3種・日曜・同名と旅立ち・未発見・2,500匹・検索・名前と写真の保護・共有取消・保存復元・削除・ひらがな OK');
  } finally {await b.close()}
})().catch(e=>{console.error(e);process.exit(1)});

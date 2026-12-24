const {chromium}=require(process.env.PLAYWRIGHT || 'playwright'),fs=require('fs'),assert=require('node:assert/strict');
const SP=process.argv[2] || '/tmp/leopa-tests'; fs.mkdirSync(SP,{recursive:true});
(async()=>{const b=await chromium.launch({executablePath:process.env.CHROME || '/usr/bin/chromium'});try{const p=await b.newPage({viewport:{width:390,height:844},serviceWorkers:'block'}),errors=[];p.on('pageerror',e=>errors.push(String(e)));
await p.addInitScript(()=>{const get=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(k,...a){return k.includes('webgl')?null:get.call(this,k,...a)};const interval=window.setInterval;window._intervals=[];window.setInterval=(...a)=>{const id=interval(...a);_intervals.push(id);return id}});
const code=fs.readFileSync(__dirname+'/../../js/app.js','utf8').replace(/\}\)\(\);\s*$/,'window._namesTest={NAMES:LeopaNames.all,NAME_THEMES:LeopaNames.themes,nameKey,nameIdentity,unusedName,actions:ACTIONS,saveNow};})();');await p.route('**/js/app.js',r=>r.fulfill({contentType:'application/javascript',body:code}));await p.goto(process.env.BASE || 'http://localhost:8123');await require('./start.js')(p);await p.addStyleTag({content:'#toast{display:none!important}'});
const reroll=async()=>{const before=await p.locator('#renameInput').inputValue();await p.locator('[data-action=suggestName]').click();const after=await p.locator('#renameInput').inputValue();assert.notEqual(after,before);assert.ok(await p.evaluate(()=>{const id=document.querySelector('#renameForm').dataset.id,value=document.querySelector('#renameInput').value;return !__leopaState().geckos.some(g=>g.id!==id&&_namesTest.nameIdentity(g.name)===_namesTest.nameIdentity(value))}));};
// 連結した語尾・重複の復活と、色柄の取り違えを検出する。
await p.evaluate(() => {
  const {themes, all, suggest} = LeopaNames, key = LeopaActivities.nameIdentity;
  const ids = new Set(all.map(key));
  for (const good of ['つきみ', 'でこぽん', 'たんぽぽ', 'マーブル', 'りんごあめ', 'とらのすけ']) {
    if (!ids.has(key(good))) throw Error('候補にない ' + good);
  }
  if (all.some(n => /ぽん$/.test(key(n)) && !['ぽん', 'でこぽん'].includes(n)) ||
    ['たんぽぽぽん','すすすけ','まーぶるのすけ','なでしここ','つぼみみ','らべん','あめじす','ひめひめ','ちゃちゃちゃん'].some(n => ids.has(n))) {
    throw Error('不自然な候補が復活');
  }
  const common = ['nature','snack','pet','music','japan','world','places','tales'].flatMap(k => themes[k]);
  const cases = [
    [{poly:{spots:90}}, [...themes.spots, ...themes.pattern]],
    [{poly:{aberrant:80}}, [...themes.stripe, ...themes.pattern]],
    [{genes:{snow:2}}, themes.white], [{poly:{mel:85}}, themes.dark],
    [{tang:90}, themes.orange], [{poly:{lav:77}}, themes.soft],
    [{genes:{snow:2,ecl:2},poly:{spots:90}}, themes.stars],
    [{}, common]
  ];
  for (const [look, preferred] of cases) {
    const recent = [];
    for (let i=0; i<40; i++) {
      const n = suggest([], look, recent[0], recent, i), k = key(n);
      if (!(i && i%3===0 ? common : preferred).includes(n)) throw Error('分類 ' + n);
      if (recent.some(x => key(x).slice(0,2)===k.slice(0,2) || key(x).slice(-2)===k.slice(-2))) throw Error('似た提案 ' + n);
      recent.unshift(n);
      if (recent.length>6) recent.pop();
    }
  }
  const occupied = all.filter(n => n !== 'ゆき').map(name => ({name}));
  if (suggest(occupied, {}, '', ['ゆき']) !== 'ゆき') throw Error('未使用候補を優先');
  occupied.push({name:'ユキ'},{name:'ﾚｵﾊﾟ１'});
  if (suggest(occupied, {}, 'レオパ2',['れおぱ３']) !== 'レオパ4') throw Error('番号の重複');
});
const samples=await p.evaluate(()=>{_intervals.forEach(clearInterval);const S=__leopaState(),N=_namesTest,base=structuredClone(S.geckos[0]),keep=structuredClone(S.geckos),random=Math.random,zero=LeopaGenetics.normGenes({});if(N.NAMES.length!==2000||new Set(N.NAMES.map(N.nameIdentity)).size!==2000||N.NAMES.some(n=>n.length<2||n.length>5||/(.)\1\1/.test(n)))throw Error('候補2000種類・重複・長さ');const sample=(look,allowed)=>{S.geckos=[];const got=[];for(let i=0;i<100;i++){Math.random=()=> (i+.5)/100;const n=N.unusedName(look);if(!allowed.includes(n))throw Error('モルフと候補が不一致 '+n);got.push(n)}return [...new Set(got)]};try{const samples={white:sample({genes:{snow:2},tang:90},N.NAME_THEMES.white),dark:sample({genes:zero,poly:{mel:95}},N.NAME_THEMES.dark),orange:sample({genes:zero,tang:90},N.NAME_THEMES.orange),soft:sample({genes:zero,poly:{lav:90}},N.NAME_THEMES.soft),galaxy:sample({genes:{snow:2,ecl:2},poly:{spots:90}},N.NAME_THEMES.stars),albino:sample({genes:{alb:2},poly:{mel:95}},N.NAME_THEMES.soft.concat(N.NAME_THEMES.white))};
S.geckos=N.NAME_THEMES.white.map((name,i)=>({...base,id:'used-'+i,name:name.toUpperCase()}));S.geckos.push({...base,id:'kana',name:'スズ'});for(let i=0;i<100;i++){Math.random=()=> (i+.5)/100;const n=N.unusedName({genes:{snow:2}});if(S.geckos.some(g=>N.nameKey(g.name)===N.nameKey(n)))throw Error('同名候補を再利用')}
S.geckos=N.NAMES.map((name,i)=>({...base,id:'used-'+i,name}));const fallback=N.unusedName({});S.geckos.push({...base,id:'fallback',name:fallback});if(N.unusedName({})===fallback)throw Error('番号の重複');
// 2500匹まで増やし、候補を使い切っても10文字以内で重ならない。
S.geckos=[];const generated=new Set();for(let i=0;i<2500;i++){const n=N.unusedName({genes:{snow:2}}),key=N.nameIdentity(n);if(generated.has(key)||n.length>10)throw Error('2500匹の自動命名 '+n);generated.add(key);S.geckos.push({...base,id:'bulk-'+i,name:n})}
S.geckos=[{...base,name:' コ　コア '},{...base,name:'ｽｽﾞ'},{...base,name:'ごま\u200b'}];for(let i=0;i<100;i++){Math.random=()=>i/100;const n=N.unusedName({poly:{mel:95}});if(S.geckos.some(g=>N.nameIdentity(g.name)===N.nameIdentity(n)))throw Error('空白や表記揺れで同名')}
S.geckos=keep;const before=JSON.stringify(S.geckos);N.unusedName({genes:{snow:2}});if(before!==JSON.stringify(S.geckos))throw Error('既存の名前を書き換え');return samples;}finally{Math.random=random;S.geckos=keep}});
await p.evaluate(()=>{const S=__leopaState();S.geckos=[];S.cases=4;S.tut={step:99};S.starters=[{...structuredClone(LeopaGenetics.DEX.find(d=>d.id==='スーパーマックスノー').rep),sex:'F',growth:70,seed:123,note:'白い地に細かい模様のある子'}];_namesTest.actions.starterPick({dataset:{i:'0'}})});assert.ok(await p.evaluate(()=>_namesTest.NAME_THEMES.white.includes(document.querySelector('#renameInput').value)));await p.waitForTimeout(300);await p.locator('#sheetBody').screenshot({path:SP+'/白系の名前候補.png'});await p.evaluate(() => {
  const rand = Math.random, names = [], el = document.querySelector('#renameInput');
  try {
    Math.random = () => 0;
    for (let i=1; i<=15; i++) {
      const prior = el.value;
      names.unshift(prior);
      document.querySelector('[data-action=suggestName]').click();
      const key = _namesTest.nameIdentity(el.value);
      if (names.slice(0,6).map(_namesTest.nameIdentity).some(k=>key.startsWith(k.slice(0,2))||key.endsWith(k.slice(-2)))) throw Error('おまかせの履歴');
      if (LeopaNames.themes.white.includes(el.value) !== (i%3!==0)) throw Error('おまかせの順番');
    }
  } finally { Math.random=rand; }
});
await reroll();await p.fill('#renameInput','うちのレオ');await p.locator('#renameForm button[type=submit]').click();assert.equal(await p.evaluate(()=>__leopaState().geckos[0].name),'うちのレオ');
await p.evaluate(()=>{const S=__leopaState();S.coins=1000;S.offers=[{...structuredClone(LeopaGenetics.DEX.find(d=>d.id==='タンジェリン').rep),sex:'M',growth:80,seed:42,price:10}];_namesTest.actions.buyGecko({dataset:{i:'0'}})});assert.ok(await p.evaluate(()=>_namesTest.NAME_THEMES.orange.includes(document.querySelector('#renameInput').value)));await p.waitForTimeout(300);await p.locator('#sheetBody').screenshot({path:SP+'/オレンジ系の名前候補.png'});await reroll();await p.locator('#renameForm button[type=submit]').click();
await p.evaluate(()=>{const S=__leopaState();const rep=LeopaGenetics.DEX.find(d=>d.id==='ギャラクシー').rep;S.eggs=[{...structuredClone(rep),id:'name-egg',sex:'F',laidAt:Date.now()-10000,hatchAt:Date.now()-1,temp:29.5,gen:2,mom:'おかあさん',dad:'おとうさん'}];_namesTest.actions.hatch({dataset:{id:'name-egg'}})});await p.waitForSelector('#renameInput');assert.ok(await p.evaluate(()=>_namesTest.NAME_THEMES.stars.includes(document.querySelector('#renameInput').value)));await p.waitForTimeout(300);await p.locator('#sheetBody').screenshot({path:SP+'/ギャラクシーの名前候補.png'});assert.equal(await p.evaluate(()=>__leopaState().geckos[0].name),'うちのレオ');await reroll();
const baby=await p.locator('#renameForm').getAttribute('data-id'),auto=await p.locator('#renameInput').inputValue();
await p.evaluate(auto=>{const S=__leopaState();S.geckos.push({...structuredClone(S.geckos[0]),id:'name-collision',name:auto})},auto);
await p.locator('#renameForm button[type=submit]').click();assert.notEqual(await p.evaluate(id=>__leopaState().geckos.find(g=>g.id===id).name,baby),auto);
await p.evaluate(()=>{__leopaState().selected=__leopaState().geckos[0].id;_namesTest.actions.rename()});const previous=await p.locator('#renameInput').inputValue();await reroll();assert.equal(await p.evaluate(()=>__leopaState().geckos[0].name),previous);
await p.locator('#sheetBody').screenshot({path:SP+'/重ならないおまかせの名前.png'});await p.locator('#renameForm button[type=submit]').click();
await p.evaluate(()=>_namesTest.saveNow());const names=await p.evaluate(()=>__leopaState().geckos.map(g=>g.name));await p.reload();await p.waitForFunction(()=>window._namesTest);assert.deepEqual(await p.evaluate(()=>__leopaState().geckos.map(g=>g.name)),names);assert.deepEqual(errors,[]);fs.writeFileSync(SP+'/名前の検査.json',JSON.stringify({candidates:2000,samples,errors,checks:'モルフ別・アルビノ例外・表記揺れの重複回避・候補枯渇・2500匹・おまかせ・確定時の再照合・既存名維持・初期選択・購入・孵化・手動変更・保存再読込'},null,2));console.log('候補2000種類・2500匹の重複回避・おまかせ・確定時の再照合・モルフ別・初期選択・購入・孵化・名前変更・保存再読込 OK');console.log('[]');}finally{await b.close()}})().catch(e=>{console.error(e);process.exit(1)});

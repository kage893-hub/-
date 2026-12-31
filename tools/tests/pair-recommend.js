// 目標の逆引き。正解は候補の順位を使わず、各ペアの図鑑・ふ化条件から別に調べる。
const assert = require('node:assert/strict');
const G = require('../../js/genetics.js');
const P = require('../../js/pair-search.js');
const discovered = Object.fromEntries(G.PHOENIX.requires.map(id => [id, true]));
let serial = 0;
const pet = (genes, props = {}) => ({
  id: 'g' + ++serial, ...G.DEX[0].rep, genes: G.normGenes(genes), ...props,
});
const rep = id => { const { genes, tang, poly } = G.targetEntry(id).rep; return pet(genes, { tang, poly }); };
const options = { ready: g => !g.wait, limit: 6, discoveries: discovered };
function search(id, moms, dads, opt = {}) {
  const s = P.create(id, moms, dads, { ...options, ...opt });
  if (s.advance) while (!s.advance()) {}
  return s;
}

// 全30種で、表示できる範囲外も含めた全組と先頭6組が単独の予想に一致する。
const moms = G.DEX.map(d => rep(d.id)), dads = G.DEX.map(d => rep(d.id));
moms[1].wait = dads[3].wait = true;
const before = JSON.stringify([moms, dads]);
for (const { id } of G.DEX) {
  const result = search(id, moms, dads), expected = [];
  moms.forEach((mom, m) => dads.forEach((dad, d) => {
    const { p } = G.targetChance(mom, dad, id, discovered);
    if (p) expected.push({ m, d, p, waiting: !!(mom.wait || dad.wait) });
  }));
  expected.sort((a, b) => b.p - a.p);
  assert.ok(expected.length > 0, id);
  assert.equal(result.count, expected.length, id);
  for (const waiting of [false, true]) {
    const rows = expected.filter(x => x.waiting === waiting);
    if (!waiting) assert.equal(result.readyCount, rows.length, id);
    assert.deepEqual((waiting ? result.waiting : result.direct).map(({ m, d, p }) => [m, d, p]),
      rows.slice(0, options.limit).map(({ m, d, p }) => [m, d, p]), id);
  }
}
assert.equal(JSON.stringify([moms, dads]), before);

// 同じ遺伝子が重なる組より、不足していた種類を一緒に引き継げる組。
const db = rep('ディアブロブランコ'), te = rep('トータルエクリプス');
const optionsFor = [
  ['ディアブロブランコ', pet({ alb: 2, ecl: 2 }), pet({ alb: 2, ecl: 2 }), pet({ bliz: 2 })],
  ['レーダー', pet({ bell: 2 }), pet({}), pet({ ecl: 2 })],
  ['ギャラクシー', pet({ ecl: 2 }), pet({ ecl: 2 }), pet({ snow: 2 })],
  ['ラプター', pet({ alb: 2 }), pet({}), pet({ ecl: 2 }, { tang: 80 })],
  ['サングロー', pet({ alb: 2 }), pet({}), rep('SHTCTB')],
  ['prism', db, rep('ブレイジングブリザード'), te],
];
for (const [id, mom, first, better] of optionsFor) {
  const result = search(id, [mom], [first, better]);
  assert.equal(result.count, 0, id);
  assert.equal(result.advice[0].d, 1, id);
  assert.equal(result.advice[0].p, 0, id);
}
const g1 = rep('SHTCTB'), g2 = { ...rep('SHTCTB'), tang: 69 };
assert.equal(search('gold', [g1], [g2]).advice[0].p, 0);
const night = rep('ブラックナイト'), galaxy = rep('ギャラクシー');
const mid = pet({ snow: 1, ecl: 1 }, { poly: { ...night.poly, mel: 70, spots: 80 } });
assert.equal(search('stardust', [night, mid], [galaxy]).advice[0].m, 1);
assert.equal(G.targetChance(mid, galaxy, 'stardust').p, 0);

// 1/1024を切り捨てず、待機中の高確率ペアがいても今日の提案を消さない。
const prism = n => Object.fromEntries(G.secretMorph('prism').loci.map(key => [key, n]));
const small = search('prism', [pet(prism(1)), pet(prism(2), { wait: true })], [pet(prism(1))]);
assert.equal(small.direct[0].p, 1 / 1024);
assert.equal(small.waiting[0].p, 1 / 32);
assert.equal(small.advice[0].m, 0);
const m = pet(prism(2), { gen: 9, phoenixLine: 1 }), d = pet(prism(2), { gen: 8, phoenixLine: 2 });
assert.equal(G.targetChance(m, d, 'prism', {}).p, 1);
assert.equal(search('prism', [m], [d]).direct[0].p, .7);
assert.equal(search('phoenix', [m], [d]).direct[0].p, .3);
assert.equal(G.targetChance(m, d, 'スーパージャイアント', discovered).p, 1);
assert.equal(P.ordinaryChance(m, d, discovered), 0);
const giant = pet({ giant: 2 });
const yoko = search('yokozuna', [m], [d, giant], { giantLine: () => 5, large: () => true });
assert.ok(yoko.conflict);
assert.equal(yoko.direct[0].d, 1);
const line = (gen, phoenixLine) => pet({}, { gen, phoenixLine });
assert.equal(search('phoenix', [line(4, 3), line(8, 1)], [line(3, 4)]).advice[0].gen, 9);
assert.equal(search('phoenix', [line(9, 1)], [line(6, 1)]).advice.length, 0);

// 血縁は同点でのみ使用。名前では判定しない。世代・発見・家系の変更でキャッシュを更新。
const child = pet({}, { name: '同名', parents: { dad: { id: d.id } } });
const other = pet(prism(2), { name: '同名' });
assert.equal(P.relation(child, other), '');
assert.equal(P.relation(child, d), '親子');
assert.equal(P.relation(child, other, { [other.id]: { parents: { dad: d.id } } }), '同じ親を持つペア');
assert.deepEqual(search('ジャイアント', [child], [d, other]).direct.map(x => x.d), [1, 0]);
const key = P.rosterKey([m], [d], options);
for (const change of [{ gen: 8 }, { phoenixLine: 2 }, { parents: { dad: { id: d.id } } }, { wait: true }]) {
  assert.notEqual(key, P.rosterKey([{ ...m, ...change }], [d], options));
}
assert.notEqual(key, P.rosterKey([m], [d], { ...options, discoveries: {} }));
console.log('通常30種の全組照合・途中の親・隠し5種・低確率・血縁・キャッシュ OK');
console.log('[]');

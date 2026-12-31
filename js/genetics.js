/* レオパといっしょ — 遺伝とモルフ名
 *
 * 1) 単一遺伝子のモルフ（メンデル遺伝）
 *    遺伝子は「その遺伝子を何コピー持っているか」(0/1/2) で表す。
 *      snow : マックスノー（共優性。1コピーで見た目に出て、2コピーでスーパー）
 *      alb  : トレンパーアルビノ（劣性）
 *      ecl  : エクリプス（劣性）
 *      bliz : ブリザード（劣性）
 *      bell : ベルアルビノ（劣性。トレンパーアルビノとは別の遺伝子なので、かけあわせてもアルビノにならない）
 *      giant: ジャイアント（共優性。1コピーで大きく、2コピーでスーパージャイアント）
 *
 * 2) 見た目の遺伝（ライン遺伝・多因子）
 *    0〜100 の値で持ち、子は「両親の平均＋ゆらぎ」になる。たまに大きくぶれる。
 *    同じモルフ名でも1匹ずつ見た目がちがい、選んで掛けあわせると血統が作れる。
 *      tang     : タンジェリン度（オレンジの濃さ）
 *      spots    : 斑点の量（少ないとハイポ、ゼロに近いとスーパーハイポ）
 *      blotch   : 斑点の大きさ
 *      head     : 頭の斑点（少ないとボールディ）
 *      carrot   : しっぽのオレンジ（キャロットテール）
 *      lav      : ラベンダー（紫がかった灰色）
 *      aberrant : 模様の乱れ（ジャングル → ストライプ）
 *      mel      : 黒さ（とても黒いとブラックナイト。アルビノには出ない）
 */
(function (root) {
  'use strict';

  const LOCI = [
    { key: 'snow', name: 'マックスノー', type: 'codom' },
    { key: 'alb', name: 'トレンパーアルビノ', short: 'アルビノ', type: 'rec' },
    { key: 'ecl', name: 'エクリプス', short: 'エクリプス', type: 'rec' },
    { key: 'bliz', name: 'ブリザード', short: 'ブリザード', type: 'rec' },
    { key: 'bell', name: 'ベルアルビノ', short: 'ベルアルビノ', type: 'rec' },
    { key: 'giant', name: 'ジャイアント', type: 'codom' },
  ];
  const POLY = [
    { key: 'spots', name: '斑点の量', lo: '少ない', hi: '多い' },
    { key: 'blotch', name: '斑点の大きさ', lo: 'こまかい', hi: '大きい' },
    { key: 'head', name: '頭の斑点', lo: '少ない', hi: '多い' },
    { key: 'carrot', name: 'しっぽのオレンジ', lo: 'なし', hi: '濃い' },
    { key: 'lav', name: 'ラベンダー', lo: 'なし', hi: '濃い' },
    { key: 'aberrant', name: '模様の乱れ', lo: 'ふつう', hi: '乱れる' },
    { key: 'mel', name: '黒さ', lo: 'ふつう', hi: '黒い' },
  ];
  const TANG_HIGH = 70;
  const TANG_MID = 40;
  const T = {
    hypo: 22, superHypo: 8, baldy: 10, carrot: 50, jungle: 60, stripe: 82, lav: 70, night: 85, galaxy: 70,
  };
  const TRAIT_SPREAD = 8, TRAIT_JUMP_RATE = 0.08, TRAIT_JUMP = 2.6, TANG_BONUS = 1;

  const c100 = v => Math.max(0, Math.min(100, Math.round(v)));
  function gauss(rng) {
    let u = 0;
    while (!u) u = rng();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
  }

  function normGenes(g) {
    g = g || {};
    return { snow: g.snow || 0, alb: g.alb || 0, ecl: g.ecl || 0, bliz: g.bliz || 0, bell: g.bell || 0, giant: g.giant || 0 };
  }
  // ペットショップやワイルドにいそうな、ふつうの個体の値
  function randomPoly(rng) {
    rng = rng || Math.random;
    return {
      spots: c100(62 + gauss(rng) * 17),
      blotch: c100(45 + gauss(rng) * 20),
      head: c100(62 + gauss(rng) * 18),
      carrot: c100(4 + Math.abs(gauss(rng)) * 14),
      lav: c100(22 + gauss(rng) * 18),
      aberrant: c100(20 + gauss(rng) * 15),
      mel: c100(6 + Math.abs(gauss(rng)) * 9),
    };
  }
  function normPoly(p, rng) {
    const base = randomPoly(rng);
    if (!p) return base;
    const out = {};
    for (const t of POLY) out[t.key] = typeof p[t.key] === 'number' ? p[t.key] : base[t.key];
    return out;
  }

  // ---------- 名前
  function mendelTokens(genes, tang) {
    const g = normGenes(genes);
    const a = g.alb === 2, e = g.ecl === 2, b = g.bliz === 2, bl = g.bell === 2;
    let tangUsed = false;
    const tokens = [];
    if (g.giant === 1) tokens.push('ジャイアント');
    if (g.giant === 2) tokens.push('スーパージャイアント');
    if (g.snow === 1) tokens.push('マックスノー');
    if (g.snow === 2 && e && !a && !b) {
      tokens.push('トータルエクリプス');
    } else {
      if (g.snow === 2) tokens.push('スーパーマックスノー');
      if (b && a && e) tokens.push('ディアブロブランコ');
      else if (a && e) {
        if (tang >= TANG_HIGH) { tokens.push('ラプター'); tangUsed = true; } else tokens.push('レッドアイアルビノ');
      } else if (a && b) tokens.push('ブレイジングブリザード');
      else if (bl && e && !a) tokens.push('レーダー');
      else {
        if (b) tokens.push('ブリザード');
        if (a) tokens.push('トレンパーアルビノ');
        if (bl) tokens.push('ベルアルビノ');
        if (e) tokens.push('エクリプス');
      }
    }
    return { tokens, tangUsed };
  }
  // 単一遺伝子のモルフだけの名前（交配予想や図鑑で使う）
  function mendelName(genes, tang) {
    const m = mendelTokens(genes, tang || 0);
    return m.tokens.length ? m.tokens.join(' ') : 'ノーマル';
  }
  // ライン（見た目の遺伝）の呼び名。並びは実際の呼び方（SHTCTB など）にそろえる
  function lineTokens(genes, tang, poly) {
    const g = normGenes(genes);
    const pattern = g.bliz !== 2;
    const t = [];
    if (poly && poly.mel >= T.night && g.alb !== 2) t.push('ブラックナイト');
    if (poly && pattern) {
      if (poly.spots < T.superHypo) t.push('スーパーハイポ');
      else if (poly.spots < T.hypo) t.push('ハイポ');
    }
    if (tang >= TANG_HIGH && !(poly && poly.mel >= T.night)) t.push('タンジェリン');
    if (poly) {
      if (poly.carrot >= T.carrot) t.push('キャロットテール');
      if (pattern && poly.spots < T.superHypo && poly.head < T.baldy) t.push('ボールディ');
      if (pattern && poly.aberrant >= T.stripe) t.push('ストライプ');
      else if (pattern && poly.aberrant >= T.jungle) t.push('ジャングル');
      if (poly.lav >= T.lav) t.push('ラベンダー');
    }
    return t;
  }
  function morphName(genes, tang, poly) {
    const m = mendelTokens(genes, tang);
    let line = lineTokens(genes, tang, poly);
    if (m.tangUsed) line = line.filter(x => x !== 'タンジェリン');
    // 組み合わせの呼び名：サングロー（アルビノ＋スーパーハイポ＋タンジェリン）、ギャラクシー（トータルエクリプスで斑点の多い子）
    const sw = (drop, name, at) => { m.tokens = m.tokens.filter(x => !drop.includes(x)); line = line.filter(x => !drop.includes(x)); m.tokens.splice(Math.min(at, m.tokens.length), 0, name); };
    if (isSunglow(genes, tang, poly)) sw(['トレンパーアルビノ', 'スーパーハイポ', 'タンジェリン'], 'サングロー', 9);
    if (isGalaxy(genes, poly)) sw(['トータルエクリプス'], 'ギャラクシー', 9);
    if (!m.tokens.length && !line.length) return tang >= TANG_MID ? 'ハイイエロー' : 'ノーマル';
    return m.tokens.concat(line).join(' ');
  }

  const sunglowGenes = g => g.alb === 2 && g.ecl !== 2 && g.bliz !== 2;
  const galaxyGenes = g => g.snow === 2 && g.ecl === 2 && g.alb !== 2 && g.bliz !== 2;
  function isSunglow(genes, tang, poly) {
    return !!poly && sunglowGenes(normGenes(genes)) && poly.spots < T.superHypo && tang >= TANG_HIGH;
  }
  // 本物のギャラクシー：スーパーマックスノー＋エクリプス（＝トータルエクリプス）を、斑点の多い子で選別したもの
  function isGalaxy(genes, poly) {
    return !!poly && galaxyGenes(normGenes(genes)) && normPoly(poly).spots >= T.galaxy;
  }
  // 見た目に出ていない劣性遺伝子（ヘテロ）
  function hets(genes) {
    const g = normGenes(genes);
    return LOCI.filter(l => l.type === 'rec' && g[l.key] === 1).map(l => l.short);
  }

  // 子が持つコピー数の確率 [0コピー, 1コピー, 2コピー]
  function locusDist(a, b) {
    const pa = a / 2, pb = b / 2;
    return [(1 - pa) * (1 - pb), pa * (1 - pb) + (1 - pa) * pb, pa * pb];
  }

  function inherit(a, b, rng) {
    const jump = rng() < TRAIT_JUMP_RATE ? TRAIT_JUMP : 1;
    return c100((a + b) / 2 + gauss(rng) * TRAIT_SPREAD * jump);
  }
  function breed(mom, dad, rng) {
    rng = rng || Math.random;
    const m = normGenes(mom.genes), d = normGenes(dad.genes);
    const genes = {};
    for (const l of LOCI) {
      genes[l.key] = (rng() < m[l.key] / 2 ? 1 : 0) + (rng() < d[l.key] / 2 ? 1 : 0);
    }
    const mp = normPoly(mom.poly, rng), dp = normPoly(dad.poly, rng);
    const poly = {};
    for (const t of POLY) poly[t.key] = inherit(mp[t.key], dp[t.key], rng);
    const tang = c100(inherit(mom.tang, dad.tang, rng) + TANG_BONUS);
    return { genes, tang, poly };
  }

  // ペアリング前の子の予想
  function forecast(mom, dad) {
    const m = normGenes(mom.genes), d = normGenes(dad.genes);
    const dists = LOCI.map(l => locusDist(m[l.key], d[l.key]));
    const morphs = {};
    (function walk(i, genes, p) {
      if (p === 0) return;
      if (i === LOCI.length) {
        const name = mendelName(genes, 0);
        morphs[name] = (morphs[name] || 0) + p;
        return;
      }
      for (let c = 0; c < 3; c++) walk(i + 1, Object.assign({}, genes, { [LOCI[i].key]: c }), p * dists[i][c]);
    })(0, {}, 1);
    const hetList = LOCI.map((l, i) => ({ name: l.short, p: dists[i][1] }))
      .filter((h, i) => LOCI[i].type === 'rec' && h.p > 0);
    const mp = normPoly(mom.poly), dp = normPoly(dad.poly);
    const poly = {};
    for (const t of POLY) poly[t.key] = Math.round((mp[t.key] + dp[t.key]) / 2);
    return {
      morphs: Object.entries(morphs).map(([name, p]) => ({ name, p })).sort((x, y) => y.p - x.p),
      hets: hetList,
      tang: traitCenter(mom, dad, 'tang'),
      poly,
    };
  }

  // ---------- 図鑑
  const noVisual = g => { g = normGenes(g); return !g.snow && g.alb !== 2 && g.ecl !== 2 && g.bliz !== 2 && g.bell !== 2 && !g.giant; };
  const hasPattern = g => normGenes(g).bliz !== 2;
  const P = (o) => Object.assign({ spots: 60, blotch: 45, head: 60, carrot: 5, lav: 20, aberrant: 18, mel: 8 }, o);
  const mendelEntry = (name, genes, hint, tang) => ({
    id: name, name, hint, rep: { genes, tang: tang || 15, poly: P({}) },
    // ジャイアントは大きさだけの遺伝子なので、色や模様のモルフの判定ではのぞく
    test: (g, t) => mendelName(Object.assign({}, g, { giant: 0 }), t) === name,
  });
  const trait = (key, min, max = Infinity) => ({ key, min, max });
  const traitValue = (g, key) => key === 'tang' ? g.tang : g.poly?.[key];
  const traitCenter = (mom, dad, key) => c100(c100((traitValue(mom, key) + traitValue(dad, key)) / 2) + (key === 'tang' ? TANG_BONUS : 0));
  const inRange = (value, rule) => value >= rule.min && value < rule.max;
  const lineEntry = (name, hint, rep, geneTest, traits) => ({
    id: name, name, hint, rep, geneTest, traits,
    test: (genes, tang, poly) => geneTest(genes) && traits.every(rule => inRange(traitValue({ tang, poly }, rule.key), rule)),
  });
  const anyGenes = () => true;
  // 赤い目のアルビノ系は、追加のスノーで図鑑から外さない。
  const redEyeGenes = g => g.alb === 2 && g.ecl === 2 && hasPattern(g);
  const tangerine = trait('tang', TANG_HIGH);
  const superHypo = trait('spots', -Infinity, T.superHypo);
  const carrotTail = trait('carrot', T.carrot);
  const baldy = trait('head', -Infinity, T.baldy);
  const DEX = [
    { id: 'ノーマル', name: 'ノーマル', hint: 'いちばん基本の色。野生のレオパに近い姿', rep: { genes: {}, tang: 15, poly: P({}) }, test: g => noVisual(g) },
    lineEntry('ハイイエロー', '黄色が強いノーマル。タンジェリン度40以上', { genes: {}, tang: 52, poly: P({}) }, noVisual, [trait('tang', TANG_MID)]),
    lineEntry('タンジェリン', 'タンジェリン度70以上。オレンジの濃い子同士を掛けあわせよう', { genes: {}, tang: 85, poly: P({ spots: 45 }) }, anyGenes, [tangerine]),
    lineEntry('ハイポ', '体の斑点がとても少ない。斑点の少ない子同士を選んで', { genes: {}, tang: 66, poly: P({ spots: 15, head: 40 }) }, hasPattern, [trait('spots', -Infinity, T.hypo)]),
    lineEntry('スーパーハイポ', '体の斑点がまったくない。ハイポをさらに選別', { genes: {}, tang: 72, poly: P({ spots: 3, head: 35 }) }, hasPattern, [superHypo]),
    lineEntry('キャロットテール', 'しっぽの付け根がオレンジ。しっぽのオレンジを選別', { genes: {}, tang: 74, poly: P({ carrot: 75, spots: 25 }) }, anyGenes, [carrotTail]),
    lineEntry('SHTCTB', 'スーパーハイポ・タンジェリン・キャロットテール・ボールディ。ラインブリードの頂点', { genes: {}, tang: 90, poly: P({ spots: 2, head: 3, carrot: 85 }) }, hasPattern, [tangerine, superHypo, baldy, carrotTail]),
    lineEntry('ジャングル', '模様が不規則につながる。模様の乱れを選別', { genes: {}, tang: 40, poly: P({ aberrant: 70, blotch: 70 }) }, hasPattern, [trait('aberrant', T.jungle, T.stripe)]),
    lineEntry('ストライプ', '背中にすじ模様。ジャングルをさらに選別', { genes: {}, tang: 45, poly: P({ aberrant: 92, blotch: 60 }) }, hasPattern, [trait('aberrant', T.stripe)]),
    lineEntry('ブラックナイト', '全身がまっくろになる。黒さの強い子同士を何代も選別しよう（アルビノには出ない）', { genes: {}, tang: 10, poly: P({ mel: 95, spots: 70 }) }, g => g.alb !== 2, [trait('mel', T.night)]),
    lineEntry('ラベンダー', '紫がかった灰色がのる。ラベンダーの濃い子を選別', { genes: {}, tang: 20, poly: P({ lav: 90 }) }, anyGenes, [trait('lav', T.lav)]),
    mendelEntry('マックスノー', { snow: 1 }, '共優性。マックスノー×ノーマルで50%'),
    mendelEntry('スーパーマックスノー', { snow: 2 }, 'マックスノー同士で25%。目が真っ黒になる'),
    mendelEntry('トレンパーアルビノ', { alb: 2 }, '劣性。het アルビノ同士で25%'),
    mendelEntry('エクリプス', { ecl: 2 }, '劣性。目が真っ黒になる'),
    mendelEntry('ブリザード', { bliz: 2 }, '劣性。模様がまったくなくなる'),
    mendelEntry('マックスノー トレンパーアルビノ', { snow: 1, alb: 2 }, '通称スノーアルビノ。マックスノー＋アルビノ'),
    mendelEntry('スーパーマックスノー トレンパーアルビノ', { snow: 2, alb: 2 }, 'スーパーマックスノー＋アルビノ'),
    mendelEntry('マックスノー エクリプス', { snow: 1, ecl: 2 }, 'マックスノー＋エクリプス'),
    mendelEntry('トータルエクリプス', { snow: 2, ecl: 2 }, 'スーパーマックスノー＋エクリプス'),
    lineEntry('レッドアイアルビノ', 'アルビノ＋エクリプス。目がルビー色に', { genes: { alb: 2, ecl: 2 }, tang: 15, poly: P({}) }, redEyeGenes, [trait('tang', -Infinity, TANG_HIGH)]),
    lineEntry('ラプター', 'レッドアイアルビノで、タンジェリン度70以上', { genes: { alb: 2, ecl: 2 }, tang: 85, poly: P({}) }, redEyeGenes, [tangerine]),
    mendelEntry('ブレイジングブリザード', { alb: 2, bliz: 2 }, 'アルビノ＋ブリザード'),
    mendelEntry('ディアブロブランコ', { alb: 2, ecl: 2, bliz: 2 }, 'アルビノ＋エクリプス＋ブリザード。最難関'),
    { id: 'ジャイアント', name: 'ジャイアント', hint: '共優性。体が大きく育つ。ジャイアント×ノーマルで50%', rep: { genes: { giant: 1 }, tang: 20, poly: P({}) }, test: g => g.giant >= 1 },
    { id: 'スーパージャイアント', name: 'スーパージャイアント', hint: 'ジャイアント同士で25%。とても大きくなる', rep: { genes: { giant: 2 }, tang: 20, poly: P({}) }, test: g => g.giant === 2 },
    { id: 'ベルアルビノ', name: 'ベルアルビノ', hint: '劣性。トレンパーとは別のアルビノ。黄色〜オレンジにこげ茶の模様、目は赤っぽい', rep: { genes: { bell: 2 }, tang: 55, poly: P({}) }, test: g => g.bell === 2 },
    { id: 'レーダー', name: 'レーダー', hint: 'ベルアルビノ＋エクリプス。目が赤くなる', rep: { genes: { bell: 2, ecl: 2 }, tang: 58, poly: P({}) }, test: g => g.bell === 2 && g.ecl === 2 && g.alb !== 2 },
    lineEntry('サングロー', 'トレンパーアルビノ＋スーパーハイポ＋タンジェリン。斑点のないオレンジ', { genes: { alb: 2 }, tang: 88, poly: P({ spots: 3, head: 20, carrot: 70 }) }, sunglowGenes, [superHypo, tangerine]),
    lineEntry('ギャラクシー', 'トータルエクリプスで斑点の多い子。白い地に細かい黒い点がびっしり、手足は白く抜ける', { genes: { snow: 2, ecl: 2 }, tang: 10, poly: P({ spots: 85, blotch: 25, head: 75, aberrant: 10 }) }, galaxyGenes, [trait('spots', T.galaxy)]),
  ];
  // その個体が当てはまる図鑑の項目
  function dexMatches(genes, tang, poly) {
    const g = normGenes(genes), p = normPoly(poly);
    return DEX.filter(d => d.test(g, tang, p)).map(d => d.id);
  }

  const dexComplete = dex => DEX.every(d => dex[d.id]);
  function morphCheck(id) {
    const entry = DEX.find(d => d.id === id);
    // 卵に保存した親の特徴で判定する。古い卵に数値の記録がなければ補って判定しない。
    return g => !!g?.genes && !!g.poly && entry.test(normGenes(g.genes), g.tang, g.poly);
  }
  const shtctb = morphCheck('SHTCTB'), night = morphCheck('ブラックナイト'), galaxy = morphCheck('ギャラクシー');
  const goldTraits = [trait('tang', 90), trait('spots', -Infinity, 4), trait('head', -Infinity, 6), trait('carrot', 80)];
  const prismGenes = ['alb', 'ecl', 'bliz', 'snow', 'giant'];
  const starTraits = [trait('mel', 95), trait('spots', 90)];
  const meetsTraits = (g, traits = []) => traits.every(rule => inRange(traitValue(g, rule.key), rule));
  const YOKOZUNA = {
    id: 'yokozuna', slot: '④', name: 'ヨコヅナ', lineSteps: 5, threshold: 150, maxWeight: 151,
    condition: '体格の大きいスーパージャイアント同士を選び、大型化を5段階まで進める。その子をアダルトまで育て、卵の重さを除いた体重が150gをこえると発見できる。',
    hint: '土俵ケージで雲竜型と不知火型の土俵入りを披露します。横綱のまわし・化粧廻し・大銀杏で装うことができます。',
  };
  const PHOENIX_SOURCES = Object.freeze({ gold: 1, prism: 2, stardust: 4 });
  const PHOENIX = {
    id: 'phoenix', slot: '⑤', name: 'フェニックス', generation: 10, chance: 0.30,
    requires: ['gold', 'prism', 'stardust', YOKOZUNA.id],
    condition: '「？？？①」〜「？？？④」を発見する。①・②・③のうち異なる2種を掛け合わせ、血統を子孫につなぐ。2種以上の血統を持つ第10世代以降の卵から、1こにつき30%で生まれる。',
    hint: '黒曜石のようなうろこの割れ目を、白熱した炎が頭から尾へ流れます。ケージで大きな炎の翼を広げます。',
  };
  const SECRET_MORPHS = [
    { id: 'gold', slot: '①', name: 'ルミナゴールド',
      condition: 'SHTCTB同士から、次の条件をすべて満たすSHTCTBをふ化させる。', traits: goldTraits,
      hint: '指先からしっぽまで金色。向きを変えると、うろこに映る光が流れます。',
      parentHint: 'まずSHTCTBのオスとメスをそろえましょう。',
      geneTest: hasPattern, parentRule: (mom, dad) => shtctb(mom) && shtctb(dad) },
    { id: 'prism', slot: '②', name: 'レインボープリズム',
      condition: '次の5種類の遺伝子を、すべて2コピーずつ持つ子をふ化させる。', loci: prismGenes,
      hint: '赤い頭から青紫のしっぽまで、虹色がなめらかにつながります。',
      geneTest: genes => prismGenes.every(key => genes[key] === 2) },
    { id: 'stardust', slot: '③', name: 'スターダスト',
      condition: 'ブラックナイトとギャラクシーのペアから、次の条件をすべて満たすギャラクシーをふ化させる。', traits: starTraits,
      hint: '深い紺色に、青紫の天の川と小さな星の光が浮かびます。',
      parentHint: 'まずブラックナイトとギャラクシーで、オスとメスのペアをそろえましょう。',
      geneTest: galaxyGenes, parentRule: (mom, dad) => (night(mom) && galaxy(dad)) || (night(dad) && galaxy(mom)) },
    YOKOZUNA, PHOENIX,
  ];
  const secretMorph = id => id ? SECRET_MORPHS.find(m => m.id === id) : undefined;
  const targetEntry = id => DEX.find(d => d.id === id) || secretMorph(id);
  const phoenixLine = g => (Number.isInteger(g?.phoenixLine) && g.phoenixLine >= 0 && g.phoenixLine <= 7 ? g.phoenixLine : 0) |
    (Object.hasOwn(PHOENIX_SOURCES, g?.secretMorph) ? PHOENIX_SOURCES[g.secretMorph] : 0);
  const phoenixKinds = line => (line & 1) + ((line >> 1) & 1) + ((line >> 2) & 1);
  const phoenixReady = discoveries => PHOENIX.requires.every(id => !!discoveries?.[id]);
  const phoenixChance = (gen, line, discoveries) => phoenixReady(discoveries) && gen >= PHOENIX.generation && phoenixKinds(line) >= 2 ? PHOENIX.chance : 0;
  const childGeneration = (mom, dad) => Math.max(mom?.gen || 1, dad?.gen || 1) + 1;
  function phoenixEggRoll(egg) {
    if (Number.isFinite(egg.phoenixRoll) && egg.phoenixRoll >= 0 && egg.phoenixRoll < 1) return egg.phoenixRoll;
    // 更新前に産まれた卵も、同じ卵なら読み直すたびに同じ結果にする。
    let h = 2166136261;
    for (const ch of `${egg.id}|${egg.laidAt || 0}|${egg.pmom?.seed || 0}|${egg.pdad?.seed || 0}`) {
      h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
    }
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  const secretOffspring = (m, g) => m.geneTest(g.genes) && meetsTraits(g, m.traits);
  // 繁殖予想と孵化で、親・子の遺伝子・見た目の条件を共用する。
  const secretBirth = (g, mom, dad) => SECRET_MORPHS.find(m =>
    m.geneTest && (!m.parentRule || m.parentRule(mom, dad)) && secretOffspring(m, g));

  // 図鑑の遺伝子条件を目標ごとに一度調べる。各遺伝子で独立に判定できるときは掛け合わせるだけ。
  const COPY_COUNTS = [0, 1, 2];
  const PARENT_DISTS = COPY_COUNTS.flatMap(m => COPY_COUNTS.map(d => locusDist(m, d)));
  const copiesOf = (genes, key) => genes?.[key] || 0;
  function geneOdds(test) {
    const genes = {}, matches = [], masks = LOCI.map(() => 0);
    function visit(i) {
      if (i === LOCI.length) {
        if (!test(genes)) return;
        matches.push(LOCI.map(({ key }, index) => {
          const c = genes[key]; masks[index] |= 1 << c; return c;
        }));
        return;
      }
      for (const c of COPY_COUNTS) { genes[LOCI[i].key] = c; visit(i + 1); }
    }
    visit(0);
    if (!matches.length) return { chance: () => 0, rules: [] };
    const allowed = masks.map(mask => COPY_COUNTS.filter(c => mask & (1 << c)));
    // 目標にあと何コピー必要かも記録し、最終形が生まれないペアから途中の親を探せるようにする。
    const rules = allowed.flatMap((counts, i) => {
      if (counts.length === 3) return [];
      const locus = LOCI[i], gaps = COPY_COUNTS.map(c => Math.min(...counts.map(n => Math.abs(n - c))));
      const maxGap = Math.max(...gaps);
      const outcomes = PARENT_DISTS.map((dist, pair) => {
        const possible = COPY_COUNTS.filter(c => dist[c] > 0);
        const nearest = Math.min(...possible.map(c => gaps[c]));
        return {
          p: counts.reduce((p, c) => p + dist[c], 0),
          // 次の親として使えるコピーを少なくとも1つ残せる見込み。0コピーの目標は逆向き。
          carry: counts[0] > 0 ? 1 - dist[0] : 1 - dist[2],
          gap: dist.reduce((sum, p, c) => sum + p * gaps[c], 0),
          advances: nearest < maxGap,
          improves: nearest < Math.min(gaps[Math.floor(pair / 3)], gaps[pair % 3]),
          add: possible[possible.length - 1] < counts[0],
        };
      });
      return [{ ...locus, min: counts[0], max: counts[counts.length - 1],
        cross: (mom, dad) => outcomes[3 * copiesOf(mom, locus.key) + copiesOf(dad, locus.key)],
      }];
    });
    if (allowed.reduce((n, counts) => n * counts.length, 1) === matches.length) {
      const chance = (mom, dad) => {
        let p = 1;
        for (const rule of rules) p *= rule.cross(mom, dad).p;
        return p;
      };
      return { chance, rules };
    }
    // 遺伝子の組み合わせに例外がある目標も、あらかじめ絞った結果だけを数える。
    const chance = (mom, dad) => {
      const dists = LOCI.map(({ key }) => PARENT_DISTS[3 * copiesOf(mom, key) + copiesOf(dad, key)]);
      return matches.reduce((total, child) => total + child.reduce((p, c, i) => p * dists[i][c], 1), 0);
    };
    return { chance, rules };
  }

  // 標準正規分布の累積確率の近似。実際の交配と同じ2種類のばらつきを使う。
  function normalCdf(x) {
    const t = 1 / (1 + 0.2316419 * Math.abs(x));
    const tail = Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI) * t *
      (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
    return x < 0 ? tail : 1 - tail;
  }
  function traitOdds(rule) {
    const { key, min, max } = rule, bonus = key === 'tang' ? TANG_BONUS : 0;
    function range(sum) {
      function below(limit) {
        if (limit <= bonus) return 0;
        if (limit > 100) return 1;
        // inherit() の四捨五入と0〜100の丸め、タンジェリン度への加算を反映する。
        const z = (limit - bonus - 0.5 - sum / 2) / TRAIT_SPREAD;
        return (1 - TRAIT_JUMP_RATE) * normalCdf(z) + TRAIT_JUMP_RATE * normalCdf(z / TRAIT_JUMP);
      }
      return below(max) - below(min);
    }
    const table = Float64Array.from({ length: 201 }, (_, sum) => range(sum));
    return (mom, dad) => {
      const sum = traitValue(mom, key) + traitValue(dad, key);
      return table[sum] ?? range(sum);
    };
  }

  // まだ値の抜けがある個体を渡された場合は、繁殖と同様に既定の分布から補う。
  function sampleLineChance(entry, mom, dad) {
    let seed = 91753, hits = 0;
    const rng = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return (seed + 0.5) / 4294967296; };
    const samples = 384;
    for (let i = 0; i < samples; i++) {
      const child = breed(mom, dad, rng);
      if (entry.slot ? secretOffspring(entry, child) : entry.test(child.genes, child.tang, child.poly)) hits++;
    }
    return hits / samples;
  }

  const targetModels = new Map();
  function targetModel(id) {
    if (targetModels.has(id)) return targetModels.get(id);
    const entry = targetEntry(id);
    if (!entry || entry === YOKOZUNA || entry === PHOENIX) return null;
    const traits = entry.traits || [], traitChances = traits.map(traitOdds);
    const referencePoly = P({});
    const genetic = geneOdds(entry.geneTest || (genes => entry.test(genes, 0, referencePoly)));
    const model = {
      approximate: traits.length > 0, traits, geneRules: genetic.rules, parentRule: entry.parentRule,
      chance(mom, dad, discoveries) {
        if (entry.parentRule && !entry.parentRule(mom, dad)) return 0;
        let p = genetic.chance(mom.genes, dad.genes);
        if (!p) return 0;
        for (const odds of traitChances) {
          const q = odds(mom, dad);
          if (!Number.isFinite(q)) { p = sampleLineChance(entry, mom, dad); break; }
          p *= q;
        }
        // ①〜③の子の条件は互いに排他的。ふ化時に⑤が先に当たる分だけを引く。
        // 通常図鑑の条件は隠しモルフと同時に達成できる。
        return p && entry.slot && discoveries
          ? p * (1 - phoenixChance(childGeneration(mom, dad), phoenixLine(mom) | phoenixLine(dad), discoveries)) : p;
      },
    };
    targetModels.set(id, model);
    return model;
  }
  function targetChance(mom, dad, id, discoveries) {
    if (id === PHOENIX.id) return { p: phoenixChance(childGeneration(mom, dad), phoenixLine(mom) | phoenixLine(dad), discoveries), approximate: false };
    const model = targetModel(id);
    return model ? { p: model.chance(mom, dad, discoveries), approximate: model.approximate } : { p: 0, approximate: false };
  }

  const api = {
    LOCI, POLY, TANG_HIGH, TANG_MID, THRESH: T, DEX,
    SECRET_MORPHS, YOKOZUNA, PHOENIX, PHOENIX_SOURCES, secretMorph, secretBirth, targetEntry, dexComplete,
    phoenixLine, phoenixKinds, phoenixReady, phoenixChance, phoenixEggRoll, childGeneration,
    morphName, mendelName, lineTokens, isGalaxy, hets, locusDist, breed, forecast, targetChance, targetModel, traitValue, traitCenter, normGenes, normPoly, randomPoly, dexMatches,
  };
  root.LeopaGenetics = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);

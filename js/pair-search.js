/* 繁殖の目標のための検索。親も抽選も変えず、今の手持ちだけで比較する。 */
(function (root) {
  'use strict';
  const G = root.LeopaGenetics;
  const { YOKOZUNA, PHOENIX } = G;
  // 表示を切り替える境目。候補の足切りには使わない。
  const RARE = 0.001, PREPARE = 0.05;
  const parentId = (g, role, family) => g.parents?.[role]?.id || family?.[g.id]?.parents?.[role] || '';
  function relation(mom, dad, family) {
    const mm = parentId(mom, 'mom', family), dm = parentId(dad, 'mom', family);
    const md = parentId(mom, 'dad', family), dd = parentId(dad, 'dad', family);
    if (md && md === dad.id || dm && dm === mom.id) return '親子';
    if (mm && mm === dm || md && md === dd) return '同じ親を持つペア';
    return '';
  }
  // 遺伝子・個体の値のほか、抽選順と同点の並び順に関わる項目も含める。
  function rosterKey(moms, dads, { ready, family, discoveries }) {
    const key = g => [g.id, g.name, g.genes, g.tang, g.poly, ready(g), g.gen, G.phoenixLine(g),
      g.seed, g.giantLine, parentId(g, 'mom', family), parentId(g, 'dad', family)];
    return JSON.stringify([moms.map(key), dads.map(key), discoveries]);
  }

  // 156万組すべてを調べるが、各欄には表示に使う上位だけを残す。同点なら入力順。
  function insert(rows, row, limit, compare) {
    let lo = 0, hi = rows.length;
    if (hi === limit && compare(row, rows[hi - 1]) >= 0) return;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (compare(row, rows[mid]) < 0) hi = mid;
      else lo = mid + 1;
    }
    rows.splice(lo, 0, row);
    if (rows.length > limit) rows.pop();
  }
  const byChance = (a, b) => b.p - a.p || a.kin - b.kin;
  const byProgress = (a, b) => a.missing - b.missing || b.quality - a.quality || byChance(a, b);
  const byLine = (a, b) => b.line - a.line || b.free - a.free || b.large - a.large || a.kin - b.kin;
  const byGeneration = (a, b) => Math.min(2, b.kinds) - Math.min(2, a.kinds) || b.gen - a.gen || a.kin - b.kin;

  // 途中の世代は、最終形の出やすさだけで比べると、足りない遺伝子を取り込めない。
  // まず子に残せる種類数、次にコピー数と、目標範囲までの色・模様の距離を比べる。
  function progress(model, mom, dad) {
    let missing = 0, blocked = 0, gap = 0, keep = 1, advances = false;
    for (const rule of model.geneRules) {
      const step = rule.cross(mom.genes, dad.genes);
      if (!step.carry || !step.p && !step.advances) missing++;
      else keep *= step.carry;
      if (!step.p) {
        blocked++;
        advances ||= step.advances;
      } else if (rule.min > 0) advances ||= step.improves;
      gap += step.gap;
    }
    if (blocked && !advances) return null;
    if (!model.traits.length) return { missing, quality: -blocked * 2 + keep - gap / 100 };
    // 1コピーの差と、およそ1回の通常のゆらぎを同程度に扱う。
    // 遠い条件も少しずつ改善できるよう、合格した特徴の数だけでは選ばない。
    let distance = 0;
    for (const rule of model.traits) {
      const center = G.traitCenter(mom, dad, rule.key);
      const diff = Math.max(rule.min - center, center - rule.max + 1);
      distance += diff > 0 ? diff + diff * diff / 160 : Math.max(-12, diff) / 4;
    }
    return { missing, quality: -distance - gap * 9 - blocked * 4 + keep };
  }

  // ①〜③のどれか、または先に⑤が当たった子は④になれない。
  const hatchTargets = G.SECRET_MORPHS.filter(m => m.geneTest);
  function ordinaryChance(mom, dad, discoveries) {
    let p = 1;
    for (const entry of hatchTargets) p -= G.targetModel(entry.id).chance(mom, dad);
    return Math.max(0, p) * (1 - G.targetChance(mom, dad, PHOENIX.id, discoveries).p);
  }

  function create(id, moms, dads, { ready, family, discoveries, limit, giantLine, large, asAdult }) {
    const phoenix = id === PHOENIX.id, yoko = id === YOKOZUNA.id;
    const model = G.targetModel(id);
    const goal = id === 'gold' ? G.targetModel('SHTCTB') : yoko ? G.targetModel('スーパージャイアント') : model;
    const readyM = moms.map(ready), readyD = dads.map(ready);
    // 体格の見込みは個体ごとに一度だけ計算し、いま組めるかどうかとは分ける。
    if (yoko && asAdult) { moms = moms.map(asAdult); dads = dads.map(asAdult); }
    const direct = [], waiting = [], advice = [], later = [];
    const result = { direct, waiting, advice, later, count: 0, readyCount: 0, limit, conflict: false };
    const size = moms.length * dads.length;
    const blood = phoenix ? moms.concat(dads).reduce((line, g) => line | G.phoenixLine(g), 0) : 0;
    if (phoenix && (!G.phoenixReady(discoveries) || G.phoenixKinds(blood) < 2)) return result;
    let cursor = 0;
    function examine(m, d) {
      const mom = moms[m], dad = dads[d], available = readyM[m] && readyD[d];
      const rows = available ? direct : waiting, steps = available ? advice : later;
      const kin = () => +!!relation(mom, dad, family);
      if (yoko) {
        if (mom.genes.giant === 2 && dad.genes.giant === 2) {
          const free = ordinaryChance(mom, dad, discoveries);
          if (!free) { result.conflict = true; return; }
          const line = giantLine(mom, dad), big = +large(mom) + +large(dad);
          insert(rows, { m, d, line, large: big, free, kin: kin() }, 1, byLine);
        } else if (available && !direct.length && (mom.genes.giant || dad.genes.giant)) {
          const p = goal.chance(mom, dad);
          const quality = p || (mom.genes.giant + dad.genes.giant) / 100;
          insert(steps, { m, d, p, missing: 0, quality, kin: kin() }, 1, byProgress);
        }
        return;
      }
      if (phoenix) {
        const line = G.phoenixLine(mom) | G.phoenixLine(dad), kinds = G.phoenixKinds(line);
        if (!kinds) return;
        const gen = G.childGeneration(mom, dad);
        const p = G.phoenixChance(gen, line, discoveries);
        if (!p) {
          insert(steps, { m, d, gen, kinds, kin: kin() }, 3, byGeneration);
          return;
        }
      }
      const p = phoenix ? PHOENIX.chance : model.chance(mom, dad, discoveries);
      if (p) {
        result.count++;
        if (available) result.readyCount++;
        if (rows.length < limit || p >= rows[limit - 1].p) insert(rows, { m, d, p, kin: kin() }, limit, byChance);
      }
      // 成長待ちの親がいても、今日組めるペアを引き続き探す。
      if (phoenix || (id !== 'SHTCTB' && rows[0]?.p >= (model.traits.length ? PREPARE : RARE))) return;
      const step = progress(goal, mom, dad);
      if (step) insert(steps, { m, d, p, ...step, kin: kin() }, 3, byProgress);
    }

    function advance() {
      const until = performance.now() + 8;
      while (cursor < size) {
        examine(Math.floor(cursor / dads.length), cursor % dads.length);
        cursor++;
        if (size > 1000 && cursor % 64 === 0 && performance.now() >= until) return false;
      }
      delete result.advance;
      return true;
    }
    if (size > 1000) result.advance = advance;
    else advance();
    return result;
  }
  root.LeopaPairSearch = { create, rosterKey, relation, ordinaryChance, RARE, PREPARE };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.LeopaPairSearch;
})(typeof window !== 'undefined' ? window : globalThis);

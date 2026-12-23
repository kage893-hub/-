/* お世話一覧・繁殖目標・おさんぽの保存と内容。 */
(function (root) {
  'use strict';
  const SPOTS = [
    { name: '左の場所', x: -5, z: -2 },
    { name: '奥の場所', x: 0, z: -3.4 },
    { name: '右の場所', x: 5, z: 1.8 },
  ];
  const DEFAULT_PEN = ['corkTunnel', 'plant', 'stone'];
  const PEN_ITEMS = ['corkTunnel', 'plant', 'stone', 'knFlatRock', 'knSteps', 'knBridge', 'knStump', 'knBush', 'knPurple', 'knYellow', 'knPalm', 'knCactus', 'knMushroom', 'knBamboo'];
  // 保存した目標の予想だけを残す。未達成時に候補を変えた場合は保存し直す。
  function prediction(g) {
    const f = g.prediction;
    if (!f || !Number.isFinite(f.p) || f.p < 0 || f.p > 1 ||
        typeof f.mom !== 'string' || typeof f.dad !== 'string' || !f.mom || !f.dad) return {};
    return { prediction: { mom: f.mom, dad: f.dad, p: f.p, approximate: !!f.approximate } };
  }
  // グループは重複所属できる。保存するのは名前と在籍中の個体IDだけ。
  const GROUP_LIMIT = 20, GROUP_NAME = 12;
  const nameKey = name => String(name).normalize('NFKC').trim().replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60)).toLowerCase();
  const nameIdentity = name => nameKey(name).replace(/[\s\u200B-\u200D\uFEFF]+/g, '');
  function normalizeGroups(groups, ids) {
    const names = new Set(), result = [];
    for (const group of Array.isArray(groups) ? groups : []) {
      if (typeof group?.name !== 'string' || !Array.isArray(group.ids)) continue;
      const name = Array.from(group.name.trim()).slice(0, GROUP_NAME).join(''), key = nameIdentity(name);
      if (!key || names.has(key)) continue;
      names.add(key);
      result.push({ name, ids: [...new Set(group.ids.filter(id => ids.has(id)))] });
      if (result.length === GROUP_LIMIT) break;
    }
    return result;
  }
  function leaveGroups(s, id) {
    s.favorites = s.favorites.filter(x => x !== id);
    for (const group of s.careGroups) group.ids = group.ids.filter(x => x !== id);
  }
  function normalize(s) {
    const ids = new Set(s.geckos.map(g => g.id));
    s.favorites = [...new Set(Array.isArray(s.favorites) ? s.favorites.filter(id => ids.has(id)) : [])];
    s.careGroups = normalizeGroups(s.careGroups, ids);
    const targets = new Set();
    s.breedingGoals = (Array.isArray(s.breedingGoals) ? s.breedingGoals : []).filter(g => {
      if (!g || targets.has(g.target) || !root.LeopaGenetics.targetEntry(g.target)) return false;
      targets.add(g.target); return true;
    }).slice(0, 5).map(g => ({ target: g.target, mom: typeof g.mom === 'string' ? g.mom : '', dad: typeof g.dad === 'string' ? g.dad : '',
      createdAt: Number.isFinite(g.createdAt) ? g.createdAt : 0, achievedAt: Number.isFinite(g.achievedAt) ? g.achievedAt : 0,
      child: typeof g.child === 'string' ? g.child.slice(0, 40) : '', childId: typeof g.childId === 'string' ? g.childId : '', ...prediction(g) }));
    // 廃止したお願いの旧記録は読み捨てず、所持品も保つ。新しい進捗は作らない。
    s.playpen = { slots: SPOTS.map((_, i) => {
      const d = s.playpen?.slots?.[i];
      return { t: d && (d.t === '' || PEN_ITEMS.includes(d.t)) ? d.t : DEFAULT_PEN[i], rot: Number.isFinite(d?.rot) ? d.rot : 0 };
    }) };
  }
  root.LeopaActivities = { SPOTS, DEFAULT_PEN, PEN_ITEMS, normalize, GROUP_LIMIT, GROUP_NAME, nameKey, nameIdentity, leaveGroups };
})(window);

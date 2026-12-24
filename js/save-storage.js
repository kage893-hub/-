/* 保存時だけ、全員の体重記録にくり返し現れる日時をまとめる。
 * ゲーム中と書き出し用の控えは従来どおり。小さいセーブは変換しない。 */
(function (root) {
  'use strict';
  function snapshot(state) {
    if (state.geckos.reduce((n, g) => n + (g.wlog?.length || 0), 0) < 30000) return state;
    const days = [], ids = new Map(), order = [];
    function compact(g) {
      const log = g.wlog;
      if (!Array.isArray(log) || log.length < 2) return g;
      const dates = [], weights = [];
      for (const entry of log) {
        // 未知の項目がある記録はそのまま残す。既存の2通りのキー順も保持する。
        if (!entry || !Number.isFinite(entry.t) || !Number.isFinite(entry.w) || typeof entry.d !== 'string') return g;
        const keys = Object.keys(entry);
        if (keys.length !== 3 || keys[2] !== 'w' || !((keys[0] === 'd' && keys[1] === 't') || (keys[0] === 't' && keys[1] === 'd'))) return g;
        let id = ids.get(entry.t);
        if (id === undefined) {
          id = days.length;
          ids.set(entry.t, id);
          order.push(keys[0]);
          days.push(keys[0] === 'd' ? { d: entry.d, t: entry.t } : { t: entry.t, d: entry.d });
        } else if (days[id].d !== entry.d || order[id] !== keys[0]) return g;
        dates.push(id);
        weights.push(entry.w);
      }
      return { ...g, wlog: { dates, weights } };
    }
    // 旧アプリが未展開の履歴を通常のセーブとして変更しないよう、外側で形式を区別。
    const geckos = state.geckos.map(compact);
    return { weightFormat: 1, days, state: { ...state, geckos } };
  }
  function expand(data) {
    if (data?.weightFormat !== 1) return data;
    for (const g of data.state.geckos) {
      if (!g.wlog || Array.isArray(g.wlog)) continue;
      const { dates, weights } = g.wlog;
      if (!Array.isArray(dates) || !Array.isArray(weights) || dates.length !== weights.length) throw Error('体重の記録が一致しません');
      g.wlog = dates.map((id, i) => {
        const day = data.days[id];
        if (!day || !Number.isFinite(day.t) || typeof day.d !== 'string' || !Number.isFinite(weights[i])) throw Error('体重の記録を読めません');
        return Object.assign({}, day, { w: weights[i] });
      });
    }
    return data.state;
  }
  // 別枠の自動控えはこのブラウザ内の1件だけ。置き換えは1トランザクションで行う。
  function recovery(mode, value) {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('leopa-recovery', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('saves');
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        try {
          const tx = db.transaction('saves', mode === 'get' ? 'readonly' : 'readwrite');
          const table = tx.objectStore('saves');
          const op = mode === 'get' ? table.get('auto') : mode === 'clear' ? table.clear() : table.put(value, 'auto');
          tx.oncomplete = () => resolve(op.result);
          tx.onabort = () => reject(tx.error);
        } catch (e) { reject(e); }
        finally { db.close(); }
      };
    });
  }

  function checkState(s) {
    if (!s || ![1, 2].includes(s.v) || !Array.isArray(s.geckos) || !Array.isArray(s.eggs) ||
        !s.food || !Number.isFinite(s.coins) || !Number.isFinite(s.lastTick) ||
        s.geckos.some(g => !g?.id || typeof g.name !== 'string' || !g.genes || !Number.isFinite(g.growth) ||
          (g.wlog != null && !Array.isArray(g.wlog))) ||
        new Set(s.geckos.map(g => g.id)).size !== s.geckos.length ||
        s.eggs.some(e => !e?.id || !Number.isFinite(e.hatchAt)) ||
        Object.values(s.albums || {}).some(a => !Array.isArray(a?.entries))) throw Error('セーブの内容を確認できません');
    if (s.exhibits != null) {
      if (!Array.isArray(s.exhibits)) throw Error('展示の記録を開けません');
      const ids = new Set();
      for (const a of Object.values(s.albums || {})) for (const e of a.entries) if (e?.pid) ids.add(e.pid);
      for (const r of s.exhibits) {
        if (!r || !['line', 'home', 'first'].includes(r.topic) || !Number.isFinite(r.at) ||
            typeof r.pid !== 'string' || !r.pid || ids.has(r.pid) || typeof r.note !== 'string' ||
            !Array.isArray(r.names) || (r.names.length && r.names.length !== (r.topic === 'line' ? 3 : 1)) ||
            r.names.some(n => typeof n !== 'string')) throw Error('展示の記録を開けません');
        ids.add(r.pid);
      }
    }
    return s;
  }
  root.LeopaStorage = { snapshot, expand, recovery, checkState };
})(window);

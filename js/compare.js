/* 家族の姿をくらべる。写真ファイルを作らず、家系の記録から表示中の2枚だけを再現する。 */
(function (root) {
  'use strict';
  const G = root.LeopaGenetics;
  const roles = { mom: 'お母さん', dad: 'お父さん' };
  const stages = ['baby', 'young', 'adult'];
  const known = g => !!(g?.genes && g.poly && Number.isFinite(g.seed) && Number.isFinite(g.tang));
  // ひとつの遺伝子につき、両親から1つずつ受け取る。どちらから来たか確定できる場合だけ親を示す。
  function inheritance({ mom, dad, child }) {
    const parents = [mom, dad].map(g => g?.genes && G.normGenes(g.genes));
    const genes = G.normGenes(child.genes);
    return G.LOCI.map(locus => {
      const [m, d] = parents.map(g => g?.[locus.key]);
      const count = genes[locus.key];
      const p = m == null || d == null ? null : G.locusDist(m, d)[count];
      let origin = '';
      if (p > 0 && count === 1) {
        if (!m || d === 2) origin = 'dad';
        else if (!d || m === 2) origin = 'mom';
      }
      return { ...locus, m, d, count, p, origin };
    });
  }

  function geneNote(rows, mode) {
    const row = rows.find(x => x.origin === mode) || rows.find(x => x.count);
    if (!row) return '6種類の遺伝子について、持っている数を見られます。';
    const name = row.name + 'の遺伝子';
    const hidden = row.type === 'rec' && row.count === 1 ? '見た目には出ない「het」です。' : '';
    if (row.p && row.count === 2) return `${name}を両親から1つずつ受け継ぎました。`;
    if (row.origin) return `${name}を${roles[row.origin]}から1つ受け継ぎました。${hidden}`;
    const unknown = row.p && row.count === 1 ? 'どちらの親からかはわかりません。' : '';
    return `${name}を${row.count}つ持っています。${hidden}${unknown}`;
  }

  function observation(left, right, growth, face) {
    const same = left.morph === right.morph;
    if (left.look.secretMorph || right.look.secretMorph) {
      return face ? '目の色と、目のまわりの模様を見てみよう。' : '背中からしっぽの先まで、色の変わり方を見てみよう。';
    }
    if (left.look.genes.bliz === 2 || right.look.genes.bliz === 2) {
      return face ? '目の色と顔の明るさを見てみよう。' : '背中の色の濃さと、しっぽの色に注目してみよう。';
    }
    if (growth) {
      return face ? '目の上から頭のてっぺんまで、斑点はどう変わったかな？' :
        left.stage === 'baby' ? 'ベビーの頃の帯があった場所を、成長した姿と重ねてみよう。' : '背中の斑点と、しっぽに残る帯を見てみよう。';
    }
    if (face) return '目のまわりと頭の斑点、どこが似ているかな？';
    if (left.stage === 'baby') {
      const brief = same && left.look.name !== right.look.name && left.morph.length <= 10;
      return brief ? `${left.look.name}も${right.look.name}も、${left.morph}。背中の帯の太さを見くらべよう。` :
        '背中の帯の太さと、しっぽのしま模様を見てみよう。';
    }
    const a = left.look.poly, b = right.look.poly;
    if (a.spots <= 8 || b.spots <= 8) return '背中と頭で、斑点の残り方を見くらべよう。';
    if (Math.abs(a.carrot - b.carrot) >= 20) return 'しっぽの付け根に注目。オレンジ色はどこまで続いているかな？';
    if (Math.abs(a.spots - b.spots) <= 8) return '斑点の量が近いふたり。ひとつずつの大きさや並び方はどうかな？';
    return '背中にある斑点の数と大きさを見くらべてみよう。';
  }

  function mount(el, family, options) {
    const { child, mom, dad } = family;
    const { esc, portrait, nameOf, stageOf, labels, live, back, goal, next } = options;
    const rows = inheritance(family);
    const relatives = ['mom', 'dad'].filter(key => known(family[key]));
    const now = Number.isFinite(child.growth) ? stageOf(child) : null;
    const start = child.hatched ? 'baby' : Number.isFinite(child.growth0) ? stageOf({ growth: child.growth0 }) : null;
    const present = live.has(child.id);
    const role = g => live.has(g.id) ? '' : '・家系の記録';
    let mode = relatives[0] || 'growth', stage = now || 'baby', face = false, overlap = false, split = 50;
    function panel(g, at, caption, prediction = false) {
      // ヨコヅナの姿になるのは成長してから。ベビー・ヤングは元のモルフで描く。
      const look = g.secretMorph === G.YOKOZUNA.id && at !== 'adult' ? { ...g, secretMorph: null } : g;
      return { look, stage: at, caption, morph: nameOf(look), prediction };
    }
    function pair() {
      if (mode !== 'growth') {
        const parent = family[mode];
        const future = now && stages.indexOf(stage) > stages.indexOf(now);
        return [panel(parent, stage, roles[mode] + role(parent)), panel(child, stage, future ? 'この子の予想' : 'この子' + role(child), future)];
      }
      const last = present ? 'いま' : '最後の記録';
      if (now && start && start !== now) {
        return [panel(child, start, child.hatched ? 'ふ化した頃' : 'お迎えの頃'), panel(child, now, last)];
      }
      if (now && now !== 'adult') return [panel(child, now, last), panel(child, 'adult', '成長の予想', true)];
      // お迎え前の姿や、成長度の残っていない昔の記録を撮影時の姿として扱わない。
      return [panel(child, 'baby', '幼い姿の再現'), panel(child, now || 'adult', now ? last : '大人の姿の再現')];
    }
    function pick(key, value, label, active) {
      return `<button type="button" data-cmp="${key}" data-value="${value}" aria-pressed="${active}">${label}</button>`;
    }
    function genes() {
      const fmt = n => n == null ? '？' : n;
      const probability = n => n == null || !n ? '—' : (n * 100) + '%';
      return `<details class="cmp-genes"><summary>遺伝の記録<span>くわしく</span></summary>
        <p class="small">それぞれの遺伝子を持つ数と、両親からこの子と同じ数を受け継ぐ確率です。図鑑の条件は別に判定します。</p>
        <table><thead><tr><th>遺伝子</th><th>母</th><th>父</th><th>子</th><th>確率</th></tr></thead>
        <tbody>${rows.map(row => `<tr><th scope="row">${row.name}</th><td>${fmt(row.m)}</td><td>${fmt(row.d)}</td><td>${row.count}</td><td>${probability(row.p)}</td></tr>`).join('')}</tbody></table>
        <p class="muted small">色や斑点の並び方には、同じ親から生まれた子でも違いがあります。${rows.some(r => !r.p) ? '記録から確率を出せないときは「—」と表示します。' : ''}</p>
      </details>`;
    }
    function render(focus) {
      const growth = mode === 'growth', [a, b] = pair();
      const image = p => portrait(p.look, p.stage, [p.caption, p.look.name, labels[p.stage], face ? '顔' : '全身'].join(' '), { compare: true, face });
      const info = p => `<div><small>${p.caption} ・ ${labels[p.stage]}</small><b>${esc(p.look.name)}</b><span>${esc(p.morph)}</span></div>`;
      const detailsOpen = el.querySelector('details')?.open;
      const prediction = b.prediction;
      const missing = child.hatched && relatives.length < 2 ? relatives.length ? `${roles[relatives[0] === 'mom' ? 'dad' : 'mom']}の姿の記録がありません。` : '両親の姿の記録がないので、この子の成長を表示しています。' : '';
      el.innerHTML = `<div class="cmp-heading">
        <div><p class="eyebrow">${esc(child.name)}の家族アルバム</p><h3 class="sheet-title">${growth ? 'どこが変わった？' : 'どこが似た？'}</h3></div>
        <button class="act sm" type="button" data-cmp="back">${back ? 'もどる' : 'とじる'}</button></div>
        ${relatives.length ? `<div class="cmp-switch" role="group" aria-label="くらべる相手">
          ${relatives.map(k => pick('mode', k, roles[k] + 'と', mode === k)).join('')}${pick('mode','growth','成長',growth)}</div>` : ''}
        ${growth ? '' : `<div class="cmp-stages" role="group" aria-label="同じ年ごろでくらべる">${stages.map(s => pick('stage', s, labels[s], stage === s)).join('')}</div>`}
        <div class="cmp-pair${overlap ? ' split' : ''}${face ? ' closeup' : ''}" style="--split:${split}%">
          <div class="cmp-pictures"><div>${image(a)}</div><div>${image(b)}</div>
          ${overlap ? `<i class="cmp-divider" aria-hidden="true"></i><input type="range" class="cmp-range" min="0" max="100" value="${split}" aria-label="左右の境目">` : ''}</div>
          <div class="cmp-info">${info(a)}${info(b)}</div>
        </div>
        <div class="cmp-tools"><div role="group" aria-label="見るところ">${pick('angle','body','全身',!face)}${pick('angle','face','顔',face)}</div>
          ${pick('overlay','split','<i aria-hidden="true"></i>' + (overlap ? '並べる' : '重ねる'),overlap)}</div>
        <p class="cmp-caption">${overlap ? '境目を左右に動かせます。' : ''}記録から再現した姿です。${prediction ? '成長後の姿は予想です。' : '大きさをそろえています。'}</p>
        ${goal || ''}
        <div class="cmp-note"><b>見どころ</b><p>${esc(observation(a, b, growth, face))}</p>
          ${growth ? '' : `<b>受け継いだもの</b><p>${geneNote(rows, mode)}</p>`}</div>
        ${missing ? `<p class="muted small">${missing}</p>` : ''}
        ${mom?.genes || dad?.genes ? genes() : ''}
        <div class="actions cmp-end">${back ? '<button class="act" data-cmp="back">もどる</button>' : ''}
          <button class="act${!next ? ' primary' : ''}" data-action="closeSheet">とじる</button>${next || ''}</div>`;
      if (detailsOpen && el.querySelector('details')) el.querySelector('details').open = true;
      if (focus) el.querySelector(focus)?.focus({ preventScroll: true });
    }
    el.addEventListener('click', e => {
      const t = e.target.closest('[data-cmp]');
      if (!t) return;
      const { cmp, value } = t.dataset;
      if (cmp === 'back') return (back || options.close)();
      if (cmp === 'mode') mode = value;
      if (cmp === 'stage') stage = value;
      if (cmp === 'angle') face = value === 'face';
      if (cmp === 'overlay') overlap = !overlap;
      render(`[data-cmp="${cmp}"][data-value="${value}"]`);
    });
    el.addEventListener('input', e => {
      if (!e.target.matches('.cmp-range')) return;
      split = e.target.valueAsNumber;
      el.querySelector('.cmp-pair').style.setProperty('--split', split + '%');
    });
    render();
  }
  root.LeopaCompare = { known, inheritance, mount };
})(typeof window === 'undefined' ? globalThis : window);

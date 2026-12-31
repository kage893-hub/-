/* レオパといっしょ — ゲーム本体
 * 体調をくずしても病院で元気に戻る。お世話を休んでも死なない。
 */
(function () {
  'use strict';
  const G = window.LeopaGenetics;
  const Planner = window.LeopaPairSearch;
  const A = window.LeopaArt;
  const L3 = window.Leopa3D;
  const NY = window.LeopaNewYear;
  const YOKOZUNA = G.YOKOZUNA;
  const PHOENIX = G.PHOENIX;
  const SUMO_WEAR = [['tsuna', '横綱のまわし'], ['kesho', '化粧廻し'], ['oicho', '大銀杏']];
  const DOHYO_FORMS = [['unryu', '雲竜型'], ['shiranui', '不知火型']];

  const SAVE_KEY = 'leopa-together-v1';
  const MIN = 60 * 1000, HOUR = 60 * MIN;
  const RATE = { clean: 3 }; // 1時間あたりに減る量
  // 1倍速＝実際のレオパの成長（ベビーからアダルトまで約9か月）。速さはゲーム中に選べる
  const GROWTH = { perHour: 0.0216, young: 50, adult: 140, max: 260, shedEvery: 12 };
  const DAYMS = 24 * HOUR;
  const SPEEDS = [
    { x: 1, name: '1倍速', note: '実際のレオパの成長速度', cost: 0 },
    { x: 3, name: '3倍速', note: 'おすすめの速度', cost: 0 },
    { x: 12, name: '12倍速', note: 'ブリーダーモード', cost: 300 },
    { x: 36, name: '36倍速', note: '100コインで実時間24時間。アプリを閉じていても期限は進みます', cost: 100, timed: true },
  ];
  const speedX = () => (S && S.speed) || 3;
  // 実際の日数をゲーム内の時間に直す（抱卵・ふ化・おやすみも成長と同じ速さで進む）
  const realDays = d => d * DAYMS / speedX();
  const INCUBATOR_START = 12, INCUBATOR_MAX = 40, INCUBATOR_STEP = 2;
  const INCUBATOR_PRICE_STEP = 500, INCUBATOR_MAX_PRICE = 3000;
  const CASE_MAX = 2500;

  const FOODS = {
    cricketS: { name: 'コオロギS', hunger: 9, growth: 2, price: 4, pack: 10, desc: '小さめのコオロギ。ベビーにちょうどいい大きさ' },
    cricket: { name: 'コオロギM', hunger: 15, growth: 3, price: 5, pack: 10, desc: '定番のごはん。ヤングやおとな向けの大きさ。ぴょんぴょん跳ねる' },
    dubia: { name: 'デュビア', hunger: 25, growth: 5, price: 8, pack: 10, desc: '栄養たっぷり。動きがゆっくりで食べやすい' },
    worm: { name: 'ミルワーム', hunger: 18, growth: 8, price: 7, pack: 10, desc: 'みんな大好き。脂肪が多いのでおやつに' },
    paste: { name: '練り餌', hunger: 14, growth: 3, price: 10, pack: 10, unit: '回分', desc: '粉を水でねった人工フード。栄養のバランスがよく、カルシウム入り。においになれるまで食べないことも' },
  };
  // カルシウムパウダー（ショップの1袋。ショーのまとめ買いはこの3袋分）
  const CALC = { price: 15, pack: 200 };
  // ペットシッターの期間はゲームの速さを使わず、実時間で固定する。
  const SITTER_COST = 100, SITTER_SPAN = DAYMS, SITTER_STEP = 5 * MIN;
  function normalizeSitter(value) {
    if (!value || !Number.isFinite(value.startedAt) || !Number.isFinite(value.until) || value.until <= value.startedAt) return null;
    const count = x => Number.isFinite(x) ? Math.max(0, Math.floor(x)) : 0;
    const food = Object.fromEntries(Object.keys(FOODS).map(k => [k, count((value.food || {})[k])]));
    return { startedAt: value.startedAt, until: value.until, nextAt: Number.isFinite(value.nextAt) && value.nextAt > value.startedAt ? value.nextAt : value.startedAt + SITTER_STEP,
      meals: count(value.meals), cleans: count(value.cleans), waters: count(value.waters), powder: count(value.powder), leftovers: count(value.leftovers), food,
      needs: value.needs || {}, shortages: value.shortages || {}, finished: !!value.finished, seen: !!value.seen };
  }
  function finishSitter(sitter) { if (!sitter.finished) { sitter.finished = true; sitter.seen = false; } }
  function sitterActive(now) { return !!(S.sitter && !S.sitter.finished && now >= S.sitter.startedAt && now < S.sitter.until); }
  function sitterLeft(ms) { const m = Math.max(1, Math.ceil(ms / MIN)), h = Math.floor(m / 60); return h ? `${h}時間${m % 60 ? m % 60 + '分' : ''}` : `${m}分`; }
  function sitterFood(g, stock, checkPortion = true) {
    const order = stageOf(g) === 'baby' ? ['cricketS', 'paste', 'worm'] : ['cricket', 'cricketS', 'dubia', 'paste', 'worm'];
    const kind = order.find(k => stock[k] > 0 && !tooBig(k, g) && (k !== 'paste' || g.pasteOk > 0) && (k !== 'worm' || (g.wormRun || 0) < 3));
    // 優先するエサでも満腹を超える量は足さない。端数を埋めるための追加も不要。
    return kind && (!checkPortion || g.hunger + FOODS[kind].hunger <= 100 + 1e-7) ? kind : undefined;
  }
  function settleSitter() { if (S.sitter && !S.sitter.finished) simulate(Date.now()); }
  function sitterCare(at) {
    const sitter = S.sitter;
    if (!sitter || sitter.finished || at < sitter.startedAt || at >= sitter.until) return;
    const needs = {};
    // おなかの空いた子から見る。1匹だけで在庫を使い切らないよう、1回の食事は90程度まで。
    for (const g of [...S.geckos].sort((a, b) => a.hunger - b.hunger)) {
      if ((g.adopted || g.born || 0) > at) continue;
      if (g.poop > 0 || g.clean < 70 - 1e-7 || (g.left || []).length) {
        sitter.leftovers += (g.left || []).length;
        g.poop = 0; g.clean = 100; g.left = []; g._toilet = 0; sitter.cleans++;
      }
      if (hasDish(g) && (!g.waterAt || at - g.waterAt >= DAYMS)) { g.waterAt = at; sitter.waters++; }
      if (g.hunger > 60 + 1e-7) continue;
      const sp = g.shedUntil ? shedProgress(g, at) : -1;
      if (sp >= 0 && sp < 0.6) { needs[g.id] = 'shed'; continue; }
      // プレイヤーがいまケースに入れたエサを、二重に予約しない。
      if (!document.hidden && Date.now() - at < SITTER_STEP && g.id === tankGid && tank && tank.pendingFoods && tank.pendingFoods().length) continue;
      let eaten = 0;
      while (g.hunger < 90 - 1e-7) {
        const kind = sitterFood(g, S.food);
        if (!kind) break;
        const dust = !!S.dust && S.calc > 0 && kind !== 'paste';
        S.food[kind]--; if (dust) { S.calc--; sitter.powder++; }
        applyEat(g, kind, dust, { automatic: true, now: at });
        sitter.food[kind] = (sitter.food[kind] || 0) + 1; eaten++;
      }
      if (eaten) sitter.meals++;
      if (g.hunger < 90 - 1e-7 && !sitterFood(g, S.food, false)) {
        needs[g.id] = 'food'; sitter.shortages[g.id] = g.name;
      }
    }
    sitter.needs = needs;
  }
  // 在庫の案内用。成長段階を固定して計算する、余裕を見た目安（速く育つと必要量は減る）。
  function sitterFoodEstimate(hours) {
    const stock = { ...S.food }, used = Object.fromEntries(Object.keys(FOODS).map(k => [k, 0])), short = {};
    for (const source of [...S.geckos].sort((a, b) => a.hunger - b.hunger)) {
      const g = { ...source }, rate = HUNGER_RATE[stageOf(g)] * Math.sqrt(speedX());
      let elapsed = 0;
      while (elapsed < hours) {
        const wait = Math.max(0, (g.hunger - 60) / rate);
        if (elapsed + wait >= hours) break;
        elapsed += wait; g.hunger = Math.min(g.hunger, 60);
        let ate = false;
        while (g.hunger < 90 - 1e-7) {
          const kind = sitterFood(g, stock);
          if (!kind) break;
          stock[kind]--; used[kind]++; g.hunger += FOODS[kind].hunger;
          g.wormRun = kind === 'worm' ? (g.wormRun || 0) + 1 : 0; ate = true;
        }
        if (g.hunger <= 60 || !ate) {
          const kind = stageOf(g) === 'baby' ? 'cricketS' : 'cricket';
          short[kind] = (short[kind] || 0) + Math.max(1, Math.ceil((90 - g.hunger + rate * (hours - elapsed)) / FOODS[kind].hunger));
          break;
        }
      }
    }
    return { used, short };
  }
  let sitterQuote = 0, sitterQuoteCounter = 0;
  function sitterCard(now) {
    const sitter = S.sitter, active = sitterActive(now), unread = sitter && sitter.finished && !sitter.seen;
    const needs = active && Object.values(sitter.needs).includes('food');
    return `<button class="sitter-card" data-action="${unread ? 'sitterReport' : 'sitterMenu'}"><span><b>ペットシッター${active ? ` ・ あと${sitterLeft(sitter.until - now)}` : unread ? ' ・ お世話が終わりました' : ''}</b><small>${needs ? 'エサ不足の子がいます。在庫を確認しよう' : active ? '実時間の契約で全員のお世話中' : unread ? 'お世話の報告を見る' : '実時間24時間・全員まとめて100コイン'}</small></span><span aria-hidden="true">›</span></button>`;
  }
  function sitterDate(at) { return new Date(at).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }); }
  function sitterMenu() {
    const now = Date.now(); simulate(now); renderView();
    const active = sitterActive(now), hours = (active ? S.sitter.until - now : 0) / HOUR + 24, estimate = sitterFoodEstimate(hours), quote = ++sitterQuoteCounter;
    sitterQuote = quote;
    // まとめ買いは延長の長さにかかわらず、ここから実時間24時間分だけ。
    const info = expoInfo(now);
    const shortage = info?.open ? (active ? sitterFoodEstimate(24) : estimate).short : {};
    const orders = Object.entries(shortage).map(([kind, n]) =>
      `<button class="act sm" data-action="expoEnter" data-kind="${kind}" data-day="${info.key}">
        <span>${FOODS[kind].name}　<span>約${n}匹</span></span><span>数量を入力 ›</span></button>`).join('');
    openSheet(`<div class="sitter-sheet"><h3 class="sheet-title">ペットシッター</h3><p class="sitter-price"><b>実時間24時間</b><span>全員まとめて 100コイン</span></p>
      ${active ? `<p class="notice">お世話中 ・ あと${sitterLeft(S.sitter.until - now)}<br>終了：${sitterDate(S.sitter.until)}<br>延長すると、この終了時刻に24時間を追加します。</p>` : '<p class="small">アプリを閉じている間も、留守中のお世話を次に開いたときに反映します。1倍・3倍・12倍でも、契約は実時間24時間です。</p>'}
      <ul class="sitter-rules small"><li>飼っている全員の、おなかが60以下になったら90程度までごはん。</li><li>フン・食べ残しの回収とケースのおそうじ、水入れの水替え。</li><li>エサは持っているものを使い、成長段階に合うコオロギを優先します。</li><li>病院・脱皮のケア・繁殖・買い物はおまかせできません。</li></ul>
      <div class="card sitter-stock"><b>${active ? '延長後の終了まで' : '24時間'}のエサの目安</b><p class="small">いまいる${S.geckos.length}匹の、おなかの減る速さに合わせて見積もっています。</p>
        ${Object.keys(estimate.short).length ? `<p class="notice small">エサが足りない見込みです。${Object.entries(estimate.short).map(([k, n]) => `${FOODS[k].name} あと約${n}匹`).join('・')}を用意すると安心です。不足すると、ごはんをあげられない子が出ます。</p>` : '<p class="small good">いまの在庫で足りそうです。</p>'}
        <p class="muted small">${Object.entries(estimate.used).filter(([, n]) => n).map(([k, n]) => `${FOODS[k].name} 約${n}${FOODS[k].unit || '匹'}`).join(' ・ ') || (Object.keys(estimate.short).length ? 'いま使えるエサがありません。' : 'いまの状態では、給餌の予定はありません。')}</p>
        <p class="muted small">成長・脱皮・食欲で変わる目安です。新しくおむかえした子もお世話します。カルシウムは「ごはん」の設定どおり、在庫がある分だけ使います。</p>
        ${orders ? `<div class="sitter-orders"><b>日曜のまとめ買い <span>・ ${bulkDiscount}%引き</span></b>
          <p class="small">今から24時間の不足分です。数量と金額を確認してから買えます。${S.expo?.day === info.key && S.expo.ticket ? '' : `入場には別に${EXPO_TICKET}コインかかります。`}</p>
          ${orders}</div>` : ''}
        <button class="act ghost sm" data-action="sitterShop">ごはんを補充する</button></div>
      <p class="muted small">ベビーに大きすぎるエサや、食べなれていない練り餌は使いません。ミルワームは続けすぎず、脱皮前で白いときは給餌を待ちます。自動のお世話ではコイン・今日のおせわ・お世話の実績は増えません。</p>
      <button class="act primary wide" data-action="sitterBuy" data-quote="${quote}" ${S.coins < SITTER_COST || !S.geckos.length ? 'disabled' : ''}>${active ? '24時間延長する' : '24時間お願いする'}（100コイン）</button>
      ${S.coins < SITTER_COST ? '<p class="small muted">100コイン必要です。</p>' : ''}${!S.geckos.length ? '<p class="small muted">先にレオパをおむかえしよう。</p>' : ''}
      <p class="muted small">自動では更新しません。期限後のお世話はプレイヤーに戻ります。</p>
      ${S.sitter ? '<button class="act wide" data-action="sitterReport">お世話の報告を見る</button>' : ''}<button class="act ghost" data-action="closeSheet">とじる</button></div>`);
  }
  function sitterReport() {
    const now = Date.now(); simulate(now); const sitter = S.sitter;
    if (!sitter) { sitterMenu(); return; }
    sitter.seen = true; saveNow(); renderView();
    const active = sitterActive(now), names = Object.values(sitter.shortages);
    openSheet(`<div class="sitter-sheet"><h3 class="sheet-title">ペットシッターの報告</h3><p class="small">${sitterDate(sitter.startedAt)} から ${sitterDate(sitter.until)} まで</p><p class="notice">${active ? `お世話中 ・ あと${sitterLeft(sitter.until - now)}（開始からの合計）` : 'お世話が終わりました。自動更新はしていません。'}</p>
      <dl class="sitter-totals"><div><dt>ごはん</dt><dd>${sitter.meals}回</dd></div><div><dt>おそうじ</dt><dd>${sitter.cleans}回</dd></div><div><dt>水替え</dt><dd>${sitter.waters}回</dd></div></dl>
      <h4 class="h4">使ったエサ</h4><ul class="small">${Object.entries(sitter.food).filter(([, n]) => n).map(([k, n]) => `<li>${FOODS[k].name}：${n}${FOODS[k].unit || '匹'}</li>`).join('') || '<li>まだ使っていません</li>'}</ul><p class="small">カルシウム ${sitter.powder}回分 ・ 食べ残しの回収 ${sitter.leftovers}こ</p>
      ${names.length ? `<p class="notice small">エサ不足で給餌を待った子：${names.map(esc).join('・')}。在庫を確認してね。</p>` : ''}
      ${Object.values(sitter.needs).includes('shed') ? '<p class="small">脱皮前で白い子は、食欲が戻るのを待っています。</p>' : ''}
      <p class="muted small">病院や脱皮のケアは、おうちの人が確認してね。自動のお世話のコイン報酬はありません。</p>
      <button class="act wide" data-action="sitterMenu">依頼・延長の画面へ</button><button class="act ghost" data-action="closeSheet">とじる</button></div>`);
  }

  // 卵の温度で性別と日数が変わる（温度依存性決定）
  const TEMPS = [
    { t: 27, label: '27℃', note: 'メスが多い', days: 75, pMale: 0.1 },
    { t: 29.5, label: '29.5℃', note: 'オスメス半々', days: 58, pMale: 0.5 },
    { t: 32, label: '32℃', note: 'オスが多い', days: 40, pMale: 0.9 },
  ];
  const { nameKey, nameIdentity } = window.LeopaActivities;
  const TIPS = [
    'レオパ（ヒョウモントカゲモドキ）にはまぶたがあるので、まばたきができます。',
    'レオパはトイレの場所を決める習性があります。フンはいつもケースの同じ隅に。',
    'フンの白い部分は尿酸。おしっこのかわりです。',
    '卵の温度で性別が決まります。低めだとメス、高めだとオスが多くなります。',
    '脱皮した皮は、たいてい自分で食べてしまいます。',
    'しっぽに栄養をたくわえます。太いしっぽは元気のしるし。',
    '夕方から夜にかけて活発になる生き物です。昼間はシェルターで寝ていることも。',
    '1回に産む卵はふつう2個です。',
    'ベビーのしま模様は、大きくなるとヒョウ柄の斑点に変わっていきます。',
    '抱卵中のメスは、おなかが透けて卵が見えることがあります。',
    'アルビノの模様は黒ではなく茶色になります。',
    'エクリプスは目が真っ黒になる遺伝子です。',
    'ケースの片側だけを温めて、暑い場所と涼しい場所を作ってあげます。',
  ];
  const STAGE_LABEL = { baby: 'ベビー', young: 'ヤング', adult: 'アダルト' };

  let S = null;
  let view = 'case';
  let tipIndex = Math.floor(Math.random() * TIPS.length);

  // ---------- 小道具
  const $ = (s, el) => (el || document).querySelector(s);
  const clamp = (v, a, b) => Math.max(a === undefined ? 0 : a, Math.min(b === undefined ? 100 : b, v));
  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = arr => arr[Math.floor(Math.random() * arr.length)];
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pct = p => (p * 100 >= 10 || p === 0 ? Math.round(p * 100) : (p * 100).toFixed(1).replace(/\.0$/, '')) + '%';
  function fmtLeft(ms) {
    const m = Math.max(1, Math.ceil(ms / MIN));
    if (m >= 1440) { const d = Math.floor(m / 1440), h = Math.round((m % 1440) / 60); return `${d}日${h ? h + '時間' : ''}`; }
    if (m >= 60) { const h = Math.floor(m / 60); return `${h}時間${m % 60 ? (m % 60) + '分' : ''}`; }
    return `${m}分`;
  }
  function setHTML(el, html) { if (el && el._html !== html) { el.innerHTML = html; el._html = html; } }
  const stageOf = g => g.growth >= GROWTH.adult ? 'adult' : g.growth >= GROWTH.young ? 'young' : 'baby';
  // ジャイアントは大きく育つ（見た目の大きさ）
  const GIANT_SIZE = [1, 1.1, 1.2], GIANT_WEIGHT = [1, 1.3, 1.7];
  const giantOf = g => (g.genes && g.genes.giant) || 0;
  const frameOf = g => Math.abs(g.seed || 0) % 1000;
  const giantLineOf = g => giantOf(g) === 2 && Number.isInteger(g.giantLine) ? clamp(g.giantLine, 0, YOKOZUNA.lineSteps) : 0;
  const largeGiantParent = g => giantOf(g) === 2 && stageOf(g) === 'adult' && frameOf(g) >= 600;
  function childGiantLine(mom, dad) {
    if (giantOf(mom) !== 2 || giantOf(dad) !== 2) return 0;
    const inherited = Math.min(giantLineOf(mom), giantLineOf(dad));
    return Math.min(YOKOZUNA.lineSteps, inherited + (largeGiantParent(mom) && largeGiantParent(dad) ? 1 : 0));
  }
  const isYokozuna = g => g?.secretMorph === YOKOZUNA.id;
  const sumoWearOf = g => isYokozuna(g) ? g.sumoWear || [] : [];
  const dohyoFormOf = g => g.dohyoForm === 'shiranui' ? 'shiranui' : 'unryu';
  const sizeOf = g => (0.5 + 0.5 * Math.min(1, g.growth / GROWTH.max)) * GIANT_SIZE[giantOf(g)] * (1 + giantLineOf(g) * 0.012);
  const sexMark = g => g.sex === 'M' ? '♂' : '♀';
  const selected = () => S.geckos.find(g => g.id === S.selected) || null;
  const isNight = () => { const h = new Date().getHours(); return h >= 18 || h < 6; };
  const clockNow = () => { const d = new Date(); return d.getHours() + d.getMinutes() / 60; };
  const seasonNow = () => { const m = new Date().getMonth() + 1; return m >= 3 && m <= 5 ? 'spring' : m >= 6 && m <= 8 ? 'summer' : m >= 9 && m <= 11 ? 'autumn' : 'winter'; };
  const SEASON_JA = { spring: '春', summer: '夏', autumn: '秋', winter: '冬' };
  const timeJa = h => h < 5 ? '夜' : h < 8 ? '朝' : h < 16 ? '昼' : h < 19 ? '夕方' : '夜';

  // ---------- 保存
  // 閉じる直前にも書き切れるように同期圧縮。小さいセーブと書き出し用の控えは従来の形式のまま。
  function toBase64(bytes) {
    if (bytes.toBase64) return bytes.toBase64();
    let bin = '';
    for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
    return btoa(bin);
  }
  function fromBase64(b64) {
    if (Uint8Array.fromBase64) return Uint8Array.fromBase64(b64);
    const bin = atob(b64), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }
  const COMPRESS_AT = 1500000;
  function storeState(json, packed, compact = false) {
    if (!compact && json.length < COMPRESS_AT) {
      try { localStorage.setItem(SAVE_KEY, json); return json; }
      catch (e) { if (e.name !== 'QuotaExceededError') throw e; }
    }
    if (!packed) packed = toBase64(fflate.gzipSync(new TextEncoder().encode(json), { level: 1 }));
    const raw = JSON.stringify({ gzip: packed, checksum: checksum(packed) });
    localStorage.setItem(SAVE_KEY, raw);
    return raw;
  }
  function readState(raw) {
    const data = JSON.parse(raw);
    if (!data?.gzip) return data;
    if (checksum(data.gzip) !== data.checksum) throw Error('セーブの検査に失敗');
    const bytes = fromBase64(data.gzip);
    return LeopaStorage.expand(JSON.parse(new TextDecoder().decode(fflate.gunzipSync(bytes))));
  }
  function load() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (raw === null) return null;
      const state = migrate(LeopaStorage.checkState(readState(raw)));
      movePhotosOut(state);
      return state;
    } catch (e) {
      if (e.name === 'SecurityError') saveWarning();
      else recoveryMode = saveLocked = true;
      return null;
    }
  }
  // 古いデータ（見た目の遺伝がない版）を新しい形にそろえる
  function migrate(s) {
    // 自動の記録についていた見本写真は使わなくなったので消す
    if (s.albums) for (const k in s.albums) for (const e of s.albums[k].entries || []) delete e.look;
    if (s.v === 1) {
      for (const x of [...s.geckos, ...s.eggs, ...(s.offers || [])]) x.poly = G.normPoly(x.poly);
      for (const g of s.geckos) if (g.gravid && g.gravid.dad) g.gravid.dad.poly = G.normPoly(g.gravid.dad.poly);
      const oldNames = Object.keys(s.dex || {});
      s.dex = {};
      for (const n of oldNames) if (G.DEX.some(d => d.id === n)) s.dex[n] = true;
      s.names = {};
      s.v = 2;
    }
    s.names = s.names || {};
    // 名前にスノーが付いて登録されなかった赤い目のアルビノ系を補完する。
    // 所持中の子と、すでに出会ったモルフ名だけを対象にし、卵・店頭の候補は含めない。
    s.dex = s.dex || {};
    const knownMorphs = Object.keys(s.names).filter(n => s.names[n]).map(n => n.split(' '));
    for (const id of ['レッドアイアルビノ', 'ラプター']) {
      const entry = G.DEX.find(d => d.id === id);
      if (knownMorphs.some(tokens => tokens.includes(id)) || s.geckos.some(g => entry.test(G.normGenes(g.genes), g.tang))) s.dex[id] = true;
    }
    s.secretDex = Object.fromEntries(G.SECRET_MORPHS.filter(m => s.secretDex?.[m.id] || s.geckos.some(g => g.secretMorph === m.id)).map(m => [m.id, true]));
    if (!Number.isInteger(s.tut?.step) || s.tut.step < 0) s.tut = { step: 99 }; // 前から遊んでいる人にはガイドを出さない
    s.decorInv = s.decorInv || {};
    s.newYear27 = NY.normalize(s.newYear27);
    // 即売の自動売り切れを廃止。自分で購入した印は保つ。
    if (s.expo) {
      for (const offer of s.expo.stock || []) delete offer.other;
      delete s.expo.order; delete s.expo.others;
      // 控えの復元時も、販売予定とロックが同時に残っていたら保護を優先する。
      if (s.expo.booth?.length) {
        const locked = new Set(s.geckos.filter(g => g.saleLocked).map(g => g.id));
        s.expo.booth = s.expo.booth.filter(b => b.result || !locked.has(b.id));
      }
    }
    if (s.calc == null) { s.calc = 10; s.dust = true; }
    // ベルアルビノ・ジャイアントの遺伝子が増えたので、そろえておく
    for (const x of [...s.geckos, ...s.eggs, ...(s.offers || []), ...(s.layBox || []), ...(s.special && s.special.offer ? [s.special.offer] : [])]) if (x.genes) x.genes = G.normGenes(x.genes);
    for (const g of s.geckos) {
      // 旧履歴には個体IDがない。同名の別の子の点数を引き継がない。
      if (g.showBest != null) {
        const records = SHOW_THEMES.filter(th => Number.isSafeInteger(g.showBest[th.id]));
        g.showBest = Object.fromEntries(records.map(th => [th.id, g.showBest[th.id]]));
      }
      if (g.giantLine != null) g.giantLine = giantLineOf(g);
      if (g.sumoWear) g.sumoWear = Array.isArray(g.sumoWear) && isYokozuna(g) ? SUMO_WEAR.map(([id]) => id).filter(id => g.sumoWear.includes(id)) : [];
      if (g.dohyoForm != null) g.dohyoForm = dohyoFormOf(g);
    }
    s.layBox = s.layBox || [];
    const slots = Number.isInteger(s.incubatorSlots) ? s.incubatorSlots : INCUBATOR_START;
    s.incubatorSlots = clamp(Math.floor(slots / INCUBATOR_STEP) * INCUBATOR_STEP, INCUBATOR_START, INCUBATOR_MAX);
    if (s.food && s.food.cricketS == null) { s.food.cricketS = 10; s.food.paste = 3; }
    // 「黒さ」が増えたので、前からいる子には少しだけの値を入れる
    for (const x of [...s.geckos, ...s.eggs, ...(s.offers || []), ...s.layBox, ...(s.special && s.special.offer ? [s.special.offer] : [])]) if (x.poly && x.poly.mel == null) x.poly.mel = Math.round(4 + Math.random() * 12);
    for (const g of s.geckos) if (g.gravid && g.gravid.dad && g.gravid.dad.poly && g.gravid.dad.poly.mel == null) g.gravid.dad.poly.mel = 8;
    s.learned = s.learned || {};
    s.sitter = normalizeSitter(s.sitter);
    s.speed36Until = Number.isFinite(s.speed36Until) && s.speed36Until > 0 ? s.speed36Until : 0;
    s.speedBefore36 = [1, 3, 12].includes(s.speedBefore36) && (s.speedBefore36 !== 12 || s.speedOpen) ? s.speedBefore36 : 3;
    if (s.speed === 36 && !s.speed36Until) s.speed = s.speedBefore36;
    window.LeopaActivities.normalize(s);
    s.exhibits = s.exhibits || [];
    for (const g of s.geckos) if (!Number.isFinite(g.emptyH) || g.emptyH < 0) g.emptyH = 0;
    const study = s.study || {};
    s.study = { day: typeof study.day === 'string' ? study.day : '', rewarded: Number.isInteger(study.rewarded) ? clamp(study.rewarded, 0, 10) : 0, total: Number.isInteger(study.total) ? Math.max(0, study.total) : 0 };
    // 最初にお店からおむかえした2匹（アルバムに「ヤモリ堂」の記録がある子）にしるしをつける
    if (!s.starterFlag) { s.starterFlag = true; for (const g of s.geckos) if (((s.albums || {})[g.id] || { entries: [] }).entries.some(e => (e.text || '').includes('「ヤモリ堂」からおむかえした'))) g.starter = true; }
    // 過去の受取済み実績とチャンピオン優勝を記念品に引き継ぐ
    s.achievementMedals = s.achievementMedals || {};
    for (const id of ['dall', 'gen5', 'streak7']) if ((s.ach || {})[id]) s.achievementMedals[id] = true;
    if (G.dexComplete(s.dex)) s.achievementMedals.dall = true;
    if ((s.geckos || []).some(g => g.gen >= 5)) s.achievementMedals.gen5 = true;
    if (s.daily && s.daily.streak >= 7) s.achievementMedals.streak7 = true;
    s.showRec = s.showRec || {};
    s.showRec.champ = Math.max(s.showRec.champ || 0, (s.trophies || []).filter(t => t.rank === 1).length);
    // 病院の不具合のお詫びは、更新前の全アルバムの受診記録から一度だけ配る。
    // 旅立った子の記録も対象。更新後の受診や再読み込みでは追加しない。
    if (!s.clinicApology) {
      const visits = Object.values(s.albums || {}).reduce((n, a) => n + (a.entries || []).filter(e => e.text === 'どうぶつ病院でみてもらって、元気になった').length, 0);
      const coins = visits * 20;
      s.coins += coins;
      s.clinicApology = { visits, coins, at: Date.now(), announced: false };
    }
    window.LeopaFamily.restorePhoenixLines(s);
    return s;
  }
  // 保存は操作が落ちついてからまとめて1回（アプリを閉じるときはすぐ保存）
  let saveTimer = null;
  // 控えから戻すときや、ほかの画面（別のタブ・ホーム画面のアプリ）が新しく保存したときは、
  // この画面の古いデータで上書きしないように保存を止める
  let saveLocked = false, saveFailShown = false, recoveryMode = false, reloadPending = false;
  function saveWarning() {
    $('#saveWarning').hidden = false;
    if (!saveFailShown) toast('セーブできません。画面を閉じる前に控えをとってください');
    saveFailShown = true;
  }
  const STAMP_KEY = 'leopa-save-stamp';
  const INSTANCE = Math.random().toString(36).slice(2);
  const readStamp = () => { try { return JSON.parse(localStorage.getItem(STAMP_KEY) || 'null'); } catch (e) { return null; } };
  const firstStamp = readStamp();
  let lastStamp = firstStamp?.at || 0, lastWriter = firstStamp?.id;
  function otherSavedNewer() {
    const st = readStamp();
    // 同じミリ秒での別タブの保存や、端末の時計を戻した場合も区別する。
    return !!(st && st.id !== INSTANCE && (st.id !== lastWriter || st.at !== lastStamp));
  }
  function markSaved() {
    const at = Date.now();
    try {
      localStorage.setItem(STAMP_KEY, JSON.stringify({ id: INSTANCE, at }));
      lastStamp = at; lastWriter = INSTANCE;
    } catch (e) { /* 本体の書き込みは完了済み。別タブには本体の storage イベントも届く */ }
    $('#saveWarning').hidden = true;
    saveFailShown = false;
  }
  function reloadForNewer() {
    if (reloadPending) return;
    reloadPending = saveLocked = true;
    if (document.hidden) return;
    toast('ほかの画面で進めたデータがあるので、読みこみなおします');
    setTimeout(() => location.reload(), 1200);
  }
  let saveRevision = 0, lastPoint = 0;
  // 展示は写真枠と別。控えを作る・復元するときだけ共通の画像保管庫を通す。
  function* pictureEntries(state) {
    for (const a of Object.values(state.albums || {})) yield* a.entries;
    yield* state.exhibits || [];
  }
  function collectPhotos(state) {
    const photos = Object.create(null);
    for (const e of pictureEntries(state)) {
      if (!e.pid) continue;
      const data = getPhoto(e);
      if (!data) throw Error('写真が見つかりません');
      photos[e.pid] = data;
    }
    return photos;
  }
  function autoPoint(raw) {
    const at = Date.now();
    if (!S.welcomed || !S.geckos.length || (lastPoint && at >= lastPoint && at - lastPoint < 10 * MIN)) return;
    try {
      const record = { at, raw, check: checksum(raw), photos: collectPhotos(S) };
      lastPoint = at;
      LeopaStorage.recovery('put', record).catch(() => { lastPoint = 0; });
    } catch (e) { /* 写真がそろっていなければ直前の控えを残す */ }
  }
  async function saveNow(background = false) {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    if (saveLocked || !S) return;
    if (otherSavedNewer()) { reloadForNewer(); return; }
    try {
      window.LeopaFamily.sync(S);
      const revision = ++saveRevision, snapshot = LeopaStorage.snapshot(S);
      const json = JSON.stringify(snapshot);
      let packed;
      // 通常の自動保存はブラウザの圧縮処理に任せる。待っている間の即時保存や別タブを優先。
      if (background && (snapshot !== S || json.length >= COMPRESS_AT) && window.CompressionStream) {
        try { packed = (await gzipB64(json)).b64; } catch (e) { /* 同期圧縮に切り替える */ }
        if (saveLocked || revision !== saveRevision) return;
        if (otherSavedNewer()) { reloadForNewer(); return; }
      }
      const raw = storeState(json, packed, snapshot !== S);
      markSaved();
      autoPoint(raw);
      return true;
    } catch (e) { saveWarning(); }
  }
  window.__leopaSave = () => ({ INSTANCE, lastStamp, stamp: readStamp(), saveLocked }); // 動作確認用
  window.addEventListener('storage', e => {
    if (saveLocked) return;
    if ((e.key === STAMP_KEY && otherSavedNewer()) ||
        (e.key === SAVE_KEY && e.newValue !== null && localStorage.getItem(SAVE_KEY) === e.newValue)) reloadForNewer();
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && reloadPending) location.reload(); });
  function save() { if (!saveTimer) saveTimer = setTimeout(() => saveNow(true), 1500); }
  // モバイルでは visibilitychange と pagehide が続けて届く。同じ状態を二度圧縮しない。
  let savedOnHide = false;
  window.addEventListener('pagehide', () => { if (!savedOnHide || saveTimer) saveNow(); });
  // アルバムの写真は、ふだんのデータとは別に1枚ずつしまう（保存を軽くするため）
  const PHOTO_KEY = id => 'leopa-photo-' + id;
  function putPhoto(dataUrl) {
    const base = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    let id = base, suffix = 1;
    while (localStorage.getItem(PHOTO_KEY(id)) !== null) id = base + '-' + suffix++;
    localStorage.setItem(PHOTO_KEY(id), dataUrl);
    return id;
  }
  function getPhoto(e) { if (e.img) return e.img; try { return e.pid ? localStorage.getItem(PHOTO_KEY(e.pid)) : null; } catch (err) { return null; } }
  function dropPhoto(e) { try { if (e.pid) localStorage.removeItem(PHOTO_KEY(e.pid)); } catch (err) { /* noop */ } }
  // 前の版でデータの中に入れていた写真を、別の場所へ移す
  function movePhotosOut(s) {
    for (const a of Object.values(s.albums || {})) for (const e of a.entries) {
      if (!e.img) continue;
      try { e.pid = putPhoto(e.img); delete e.img; } catch (err) { break; }
    }
  }

  function newGecko(o) {
    return {
      id: 'g' + (S.nextId++), name: o.name, sex: o.sex,
      genes: G.normGenes(o.genes || {}), tang: o.tang === undefined ? 20 : o.tang, poly: G.normPoly(o.poly),
      growth: o.growth || 0, emptyH: 0, hunger: o.hunger === undefined ? 70 : o.hunger, clean: 100, tame: o.tame || 10,
      poop: 0, poopAt: 0, shedUntil: 0, gravid: null, restUntil: 0, handledAt: 0,
      seed: Math.floor(Math.random() * 1e9), gen: o.gen || 1, born: Date.now(), adopted: Date.now(), growth0: o.growth || 0,
      hatched: !!o.hatched, birthday: o.hatched ? Date.now() : Date.now() - estAgeDays(o.growth || 0) * 86400000, birthEst: !o.hatched,
    };
  }
  function freshState() {
    S = {
      v: 2, coins: 60, cases: 4, incTemp: 29.5, incubatorSlots: INCUBATOR_START, food: { cricketS: 10, cricket: 20, dubia: 3, worm: 3, paste: 3 },
      tut: { step: 0 }, geckos: [], eggs: [], dex: {}, secretDex: {}, names: {}, decorInv: { grass: 1 }, decorV3: true, selected: null, offers: [], offersAt: 0,
      lastTick: Date.now(), nextId: 1, welcomed: false, stats: { hatched: 0, rehomed: 0 },
      calc: 10, dust: true, layBox: [], learned: {}, starterFlag: true,
      clinicApology: { visits: 0, coins: 0, at: Date.now(), announced: true },
      speed36Until: 0, speedBefore36: 3,
      newYear27: NY.normalize(),
      sitter: null, favorites: [], exhibits: [], careGroups: [], breedingGoals: [], playpen: { slots: window.LeopaActivities.DEFAULT_PEN.map(t => ({ t, rot: 0 })) },
    };
    // はじめはショップでレオパを選ぶところから
    S.starters = makeStarters();
  }
  // はじめてのおむかえ候補。オスとメスがどちらもいて、ブリードの入口になる遺伝子をもつ子も入れる
  function makeStarters() {
    const P = o => Object.assign(G.randomPoly(), o);
    const list = [
      { sex: 'M', genes: { alb: 1 }, tang: 45, poly: P({ spots: 38, carrot: 30 }), note: 'アルビノの遺伝子をかくし持つ' },
      { sex: 'F', genes: { snow: 1, alb: 1 }, tang: 22, poly: P({ spots: 30, lav: 40 }), note: 'マックスノー。アルビノの遺伝子も' },
      { sex: 'F', genes: {}, tang: 62, poly: P({ spots: 40, carrot: 25 }), note: 'オレンジが濃いめの血統' },
      { sex: 'M', genes: { ecl: 1 }, tang: 35, poly: P({ spots: 24, head: 35 }), note: '斑点が少なめ。エクリプスの遺伝子も' },
      { sex: Math.random() < 0.5 ? 'M' : 'F', genes: { alb: 2 }, tang: 30, poly: P({}), note: '赤みがかった目のアルビノ' },
      { sex: Math.random() < 0.5 ? 'M' : 'F', genes: {}, tang: 20, poly: P({ aberrant: 55, blotch: 70 }), note: '模様が少し乱れた個性派' },
    ];
    return list.map(o => Object.assign(o, { genes: G.normGenes(o.genes), growth: 55, seed: Math.floor(Math.random() * 1e9) }));
  }
  const nameOf = x => G.secretMorph(x.secretMorph)?.name || G.morphName(x.genes, x.tang, x.poly);
  // 家系図用：親の情報を写しておく（里親に出したあとでもたどれるように）。祖父母までで止める
  function snap(g, depth) {
    if (!g) return null;
    const blood = G.phoenixLine(g);
    return {
      id: g.id, name: g.name, sex: g.sex, genes: Object.assign({}, g.genes), tang: g.tang, poly: Object.assign({}, g.poly), seed: g.seed, gen: g.gen,
      ...(g.secretMorph ? { secretMorph: g.secretMorph } : {}),
      ...(blood ? { phoenixLine: blood } : {}),
      ...(giantOf(g) === 2 ? { growth: g.growth, giantLine: giantLineOf(g) } : {}),
      parents: depth > 0 && g.parents ? { mom: trimSnap(g.parents.mom, depth - 1), dad: trimSnap(g.parents.dad, depth - 1) } : null,
    };
  }
  function trimSnap(x, depth) {
    if (!x) return null;
    return Object.assign({}, x, { parents: depth > 0 && x.parents ? { mom: trimSnap(x.parents.mom, depth - 1), dad: trimSnap(x.parents.dad, depth - 1) } : null });
  }
  // 図鑑に登録して、新しく載った項目の名前を返す
  function register(g) {
    const fresh = G.dexMatches(g.genes, g.tang, g.poly).filter(id => !S.dex[id]);
    fresh.forEach(id => { S.dex[id] = true; });
    const discovered = fresh.map(id => G.DEX.find(d => d.id === id).name);
    const secret = G.secretMorph(g.secretMorph);
    if (secret) {
      if (!S.secretDex[secret.id]) discovered.push(secret.name);
      S.secretDex[secret.id] = true;
    } else S.names[nameOf(g)] = true;
    return discovered;
  }
  const unseen = x => G.dexMatches(x.genes, x.tang, x.poly).some(id => !S.dex[id]);
  // 呼び名の候補だけを選ぶ。すでに付いている名前や、見た目の数値は変えない。
  // 提案の履歴は命名画面を開いている間だけ。手入力やセーブには影響させない。
  const nameSessions = new WeakMap();
  function unusedName(look, input) {
    if (!input) return window.LeopaNames.suggest(S.geckos, look);
    let session = nameSessions.get(input);
    if (!session) {
      session = { previous: [look.name], turn: 0 };
      nameSessions.set(input, session);
    }
    const name = window.LeopaNames.suggest(S.geckos, look, input.value, session.previous, ++session.turn);
    session.previous.unshift(name);
    session.previous.length = Math.min(6, session.previous.length);
    return name;
  }

  // ---------- 時間の流れ（アプリを閉じていた間もまとめて進める）
  // 倍速の期限で分割し、留守中も36倍速を期限後に適用しない。
  function changeSpeed(next, at) {
    const ratio = speedX() / next;
    const rescale = (o, key) => { if (o && o[key] > at) o[key] = at + (o[key] - at) * ratio; };
    for (const g of S.geckos) { rescale(g.gravid, 'layAt'); rescale(g, 'restUntil'); }
    for (const e of S.eggs) rescale(e, 'hatchAt');
    for (const e of S.layBox || []) e.hatchAt = e.laidAt + (e.hatchAt - e.laidAt) * ratio;
    S.speed = next;
  }
  // 長い留守のあとの体重・日数の節目は全件をアルバムに残し、通知だけまとめる。
  let milestones = null;
  function simulate(now) {
    milestones = [];
    if (S.speed36Until && now >= S.speed36Until) {
      const until = S.speed36Until;
      if (S.lastTick < until) simulateWithSitter(until);
      if (S.speed === 36) changeSpeed(S.speedBefore36 || 3, until);
      S.speed36Until = 0;
    }
    simulateWithSitter(now);
    if (milestones.length > 2) toast(`成長の記録が${milestones.length}件増えました。アルバムを見てね`);
    else milestones.forEach(toast);
    milestones = null;
  }
  function simulateWithSitter(now) {
    const sitter = S.sitter;
    if (!sitter || sitter.finished || now < sitter.startedAt || S.lastTick >= sitter.until || now < S.lastTick) {
      simulateCore(now);
      if (sitter && now >= sitter.until) finishSitter(sitter);
      return;
    }
    if (S.lastTick < sitter.startedAt) simulateCore(sitter.startedAt);
    // 固定した実時間の間隔でお世話する。開いていても閉じていても同じ回を処理する。
    while (sitter.nextAt <= now && sitter.nextAt < sitter.until) {
      if (sitter.nextAt > S.lastTick) simulateCore(sitter.nextAt, true);
      sitterCare(sitter.nextAt);
      sitter.nextAt += SITTER_STEP;
    }
    const end = Math.min(now, sitter.until);
    if (S.lastTick < end) simulateCore(end, true);
    if (now >= sitter.until) finishSitter(sitter);
    if (now > sitter.until) simulateCore(now);
  }
  function simulateCore(now, automatic) {
    if (!S.speed) S.speed = 3;
    const dtH = (now - S.lastTick) / HOUR;
    // 端末の時計が戻されたときは、そこから数えなおす（戻した分だけ時間が止まってしまわないように）
    if (dtH < 0) S.lastTick = now;
    if (dtH > 0) {
      for (const g of S.geckos) {
        advanceNutrition(g, dtH, now);
        g.clean = clamp(g.clean - RATE.clean * dtH);
      }
      for (const g of S.geckos) checkSick(g, dtH * HOUR, now);
      S.lastTick = now;
      const day = weightDay(now);
      for (const g of S.geckos) {
        recordWeight(g, now, day); checkMilestones(g);
        if (!g.weekAt) g.weekAt = now;
        else if (now - g.weekAt >= 7 * DAYMS) { g.weekAt = now; memo(g, `1週間の記録：体重 ${weightOf(g)}g ・ ${STAGE_LABEL[stageOf(g)]}`, true); }
      }
    }
    for (const g of S.geckos) {
      if (g.poopAt && now >= g.poopAt) {
        // 見ているケースなら、いつものトイレの場所へ歩いていってからフンをする
        const doPoop = () => { if (!g.poopAt) return; g.poop = Math.min(3, g.poop + 1); g.clean = clamp(g.clean - 10); g.poopAt = 0; g._toilet = 0; mile(g, 'poop', 'はじめてのフンをした（元気なしるし！）', false); };
        if (!automatic && !playSession && !g._toilet && tank && tank.toilet && g.id === tankGid && view === 'case' && !document.hidden && tank.toilet(() => { doPoop(); renderView(); save(); })) g._toilet = now;
        else if (!g._toilet || now - g._toilet > 25000) doPoop();
      }
      if (g.shedUntil && now >= g.shedUntil) finishShed(g);
      if (g.gravid && now >= g.gravid.layAt) layEggs(g, now);
      if (!g.waterAt) g.waterAt = now;
      // 食べ残しのコオロギを夜まで残すと、寝ているレオパをかじってしまうことがある
      if (g.left && g.left.length && isNight() && g.leftNight !== new Date().toDateString()) {
        g.leftNight = new Date().toDateString();
        g.tame = clamp(g.tame - 2);
        if (g.id === S.selected) toast(`${g.name}は、残ったえさが気になって落ちつかないみたい（なれ度 -2）。食べ残しは取り出そう`);
        learn('leftover');
      }
    }
  }
  // 空腹の時間を区間で積分する。閉じていた間も、小刻みに遊んだ場合と同じ量を進める。
  // emptyH は「おなか0」の時間を1倍速換算で保存する（空腹と同じ√倍率）。
  const nutritionArea = h => h <= 60 ? h * h / 120 : h - 30;
  const nutritionInverse = a => a <= 30 ? Math.sqrt(Math.max(0, a) * 120) : a + 30;
  function advanceNutrition(g, hours, now) {
    const pace = Math.sqrt(speedX());
    let left = hours;
    while (left > 1e-9) {
      const stage = stageOf(g), rh = HUNGER_RATE[stage] * pace;
      const start = g.hunger, end = Math.max(0, start - rh * left);
      const effective = (nutritionArea(start) - nutritionArea(end)) / rh;
      const growthRate = GROWTH.perHour * speedX() * heatInfo(heatOf(g)).growth * (g.sick ? 0.7 : 1) * (boneOf(g) < 30 ? 0.85 : 1);
      const boundary = stage === 'baby' ? GROWTH.young : stage === 'young' ? GROWTH.adult : GROWTH.max;
      let elapsed = left;
      // 成長段階をまたぐ瞬間で区切り、その後は次の段階の空腹速度を使う。
      if (g.growth < boundary && effective * growthRate > boundary - g.growth) {
        const target = nutritionInverse(nutritionArea(start) - (boundary - g.growth) / growthRate * rh);
        elapsed = Math.min(left, (start - target) / rh);
      }
      const hunger = Math.max(0, start - rh * elapsed);
      const fed = (nutritionArea(start) - nutritionArea(hunger)) / rh;
      const empty = Math.max(0, elapsed - start / rh);
      const before = start > 0 ? 0 : (g.emptyH || 0);
      const after = before + empty * pace;
      const risk = Math.max(0, after - EMPTY_GRACE[stage]) - Math.max(0, before - EMPTY_GRACE[stage]);
      g.emptyH = hunger > 0 ? 0 : after;
      const reserve = g.cond == null ? 55 : g.cond;
      g.cond = clamp(reserve - risk * RESERVE_LOSS[stage] + Math.min(Math.max(0, 55 - reserve), fed * 0.12 * pace));
      g.hunger = hunger;
      if (fed > 0 && g.growth < GROWTH.max) {
        // 段階の境界に着いたときの浮動小数点の誤差を吸収する。
        const atBoundary = elapsed < left;
        grow(g, fed * GROWTH.perHour * speedX() * heatInfo(heatOf(g)).growth + (atBoundary ? 1e-10 : 0), now);
      }
      left -= elapsed;
    }
  }
  function grow(g, amt, now) {
    if (g.growth >= GROWTH.max) return;
    // 体調がわるいときや、カルシウムが足りないときは成長がゆっくり
    amt *= (g.sick ? 0.7 : 1) * (boneOf(g) < 30 ? 0.85 : 1);
    const before = g.growth, st = stageOf(g);
    g.growth = Math.min(GROWTH.max, g.growth + amt);
    if (Math.floor(before / GROWTH.shedEvery) < Math.floor(g.growth / GROWTH.shedEvery) && !g.shedUntil) {
      g.shedUntil = now + 40 * MIN; g.shedDur = 40 * MIN;
    }
    const st2 = stageOf(g);
    if (st2 !== st) { toast(`${g.name}が${STAGE_LABEL[st2]}になりました！`); memo(g, `${STAGE_LABEL[st2]}になった！ 模様も変わってきたね`, true); }
    if (g.shedUntil && !g._shedMemo) { g._shedMemo = true; if (!(albumOf(g).entries.some(e => e.text.includes('脱皮')))) memo(g, 'はじめての脱皮がはじまった'); }
    if (!g.shedUntil) g._shedMemo = false;
  }
  // 産卵床の卵にも、移す先の枠を残しておく。
  function canLayClutch() { return S.eggs.length + (S.layBox?.length || 0) + 2 <= S.incubatorSlots; }
  function incubatorPrice() {
    const purchased = (S.incubatorSlots - INCUBATOR_START) / INCUBATOR_STEP;
    return Math.min(INCUBATOR_MAX_PRICE, INCUBATOR_PRICE_STEP * (purchased + 1));
  }
  function layEggs(g, now) {
    if (!canLayClutch()) return;
    S.layBox = S.layBox || [];
    const dad = g.gravid.dad;
    const temp = TEMPS.find(t => t.t === S.incTemp) || TEMPS[1];
    const giantLine = childGiantLine(g, dad);
    const blood = G.phoenixLine(g) | G.phoenixLine(dad), gen = G.childGeneration(g, dad);
    const drawPhoenix = gen >= PHOENIX.generation && G.phoenixKinds(blood) >= 2;
    for (let i = 0; i < 2; i++) {
      const child = G.breed(g, dad);
      // 産んだ卵はまず産卵床に。しるしをつけてからインキュベーターへ移す
      S.layBox.push({
        id: 'e' + (S.nextId++), genes: child.genes, tang: child.tang, poly: child.poly,
        sex: Math.random() < temp.pMale ? 'M' : 'F', temp: temp.t,
        ...(giantLine ? { giantLine } : {}),
        ...(blood ? { phoenixLine: blood } : {}),
        ...(drawPhoenix ? { phoenixRoll: Math.random() } : {}),
        laidAt: now, hatchAt: now + realDays(temp.days), mom: g.name, dad: dad.name, pmom: snap(g, 1), pdad: trimSnap(Object.assign({ sex: 'M' }, dad), 1),
        gen,
      });
    }
    g.gravid = null;
    g.restUntil = now + realDays(14);
    sfx('lay');
    toast(`${g.name}が卵を2個産みました！「たまご」の画面で、インキュベーターに移してあげよう`);
    memo(g, `${dad.name}とのあいだに、卵を2個産んだ`);
    g.clutches = (g.clutches || 0) + 1;
    if (g.clutches === 1) mile(g, 'mom', 'はじめて卵を産んで、お母さんになった', true);
  }

  // ---------- お店の入荷
  function randomOffer() {
    const r = () => { const x = Math.random(); return x < 0.6 ? 0 : x < 0.9 ? 1 : 2; };
    const x = Math.random();
    const r2 = () => { const y = Math.random(); return y < 0.8 ? 0 : y < 0.95 ? 1 : 2; };
    const genes = { snow: x < 0.7 ? 0 : x < 0.95 ? 1 : 2, alb: r(), ecl: r(), bliz: r(), bell: r2(), giant: r2() };
    const adult = Math.random() < 0.25;
    const poly = G.randomPoly();
    let tang = Math.round(rand(0, 65));
    // ときどき、ブリーダーが選別してきた血統の子が入荷する
    const line = Math.random();
    if (line < 0.12) poly.spots = Math.round(rand(6, 26));
    else if (line < 0.2) poly.carrot = Math.round(rand(35, 70));
    else if (line < 0.28) tang = Math.round(rand(60, 85));
    else if (line < 0.33) poly.aberrant = Math.round(rand(55, 85));
    else if (line < 0.38) poly.lav = Math.round(rand(55, 85));
    const o = { genes, tang, poly, sex: Math.random() < 0.5 ? 'M' : 'F', growth: adult ? 150 : Math.round(rand(0, 20)), seed: Math.floor(Math.random() * 1e9) };
    o.price = Math.round(valueOf(o) * 1.3);
    return o;
  }
  // 今週の特別入荷：1週間に1匹だけ、ふだんは並ばない組み合わせの子が来る
  const weekKey = now => Math.floor((now + 3 * DAYMS) / (7 * DAYMS));
  const SPECIALS = [
    { genes: { snow: 1, alb: 2, ecl: 2 }, note: 'マックスノー×アルビノ×エクリプスの豪華な組み合わせ' },
    { genes: { bliz: 2, alb: 1 }, note: '模様のないブリザード' },
    { genes: { snow: 2, ecl: 2 }, note: '真っ黒な目のスーパーマックスノー エクリプス' },
    { genes: { alb: 2 }, tang: 82, poly: { carrot: 65, spots: 10 }, note: '選び抜かれたオレンジの血統' },
    { genes: {}, tang: 30, poly: { lav: 85, spots: 20 }, note: 'ラベンダーがとても濃い血統' },
    { genes: { ecl: 1, bliz: 1 }, poly: { aberrant: 85 }, note: '模様が大きく乱れた一点もの（het つき）' },
    { genes: {}, tang: 8, poly: { mel: 80, spots: 70 }, note: '黒さがとても強い血統。ブラックナイトまであと少し' },
    { genes: { bell: 2, ecl: 1 }, note: 'ベルアルビノ het エクリプス。レーダーへの近道' },
    { genes: { giant: 2 }, note: 'スーパージャイアント。とても大きく育つ血統' },
  ];
  function refreshSpecial(now) {
    const wk = weekKey(now);
    if (S.special && S.special.week === wk) return;
    const sp = SPECIALS[wk % SPECIALS.length];
    const o = randomOffer();
    o.genes = G.normGenes(sp.genes);
    if (sp.tang != null) o.tang = sp.tang;
    Object.assign(o.poly, sp.poly || {});
    o.growth = 60;
    o.price = Math.round(valueOf(o) * 1.15);
    S.special = { week: wk, offer: o, note: sp.note, sold: false };
  }
  function specialCard() {
    const sp = S.special;
    if (!sp) return '';
    const left = (weekKey(Date.now()) + 1) * 7 * DAYMS - 3 * DAYMS - Date.now();
    if (sp.sold) return `<div class="card special sold"><b>今週の特別入荷</b><p class="muted small">今週の子はおむかえ済みです。次の特別入荷まで あと${fmtLeft(left)}</p></div>`;
    const o = sp.offer, morph = nameOf(o);
    return `<div class="offer special">
        <div class="offer-art" data-action="viewOffer" data-i="sp">${portrait(o, stageOf(o), morph)}</div>
        <div class="offer-main">
          <span class="pill new">今週の特別入荷 ・ あと${fmtLeft(left)}</span>
          <b>${esc(morph)}</b>
          <small class="muted">${o.sex === 'M' ? '♂ オス' : '♀ メス'} ・ ${STAGE_LABEL[stageOf(o)]} ・ ${esc(sp.note)}</small>
          ${traitTable(o, true)}
          <button class="act sm" data-action="viewOffer" data-i="sp">じっくり見る</button>
          <button class="act primary sm" data-action="buyGecko" data-i="sp" ${S.coins < o.price || S.geckos.length >= S.cases ? 'disabled' : ''}>${o.price} コインでおむかえ</button>
        </div></div>`;
  }
  const offerAt = i => i === 'sp' ? (S.special && !S.special.sold ? S.special.offer : null)
    : i[0] === 'x' ? (S.expo && S.expo.stock[Number(i.slice(1))] && !stockGone(S.expo.stock[Number(i.slice(1))]) ? S.expo.stock[Number(i.slice(1))] : null) : S.offers[Number(i)];
  const stockGone = o => !!o.sold;
  function takeOffer(i) { if (i === 'sp') S.special.sold = true; else if (i[0] === 'x') S.expo.stock[Number(i.slice(1))].sold = true; else S.offers.splice(Number(i), 1); }
  function refreshOffers(now) {
    refreshSpecial(now);
    if (now < S.offersAt) return;
    S.offers = [randomOffer(), randomOffer(), randomOffer()];
    S.offersAt = now + 3 * HOUR;
  }
  function valueOf(o) {
    const gs = o.genes;
    let v = 25 + [0, 25, 60][gs.snow];
    for (const k of ['alb', 'ecl', 'bliz', 'bell']) v += [0, 10, 45][gs[k] || 0];
    v += [0, 20, 55][gs.giant || 0];
    const visual = (gs.snow > 0) + (gs.alb === 2) + (gs.ecl === 2) + (gs.bliz === 2) + (gs.bell === 2) + ((gs.giant || 0) > 0);
    if (visual >= 2) v *= 1.3;
    if (visual >= 3) v *= 1.3;
    v += o.tang * 0.5;
    // ラインの呼び名がつく子は値打ちが上がる
    const line = G.lineTokens(o.genes, o.tang, o.poly).filter(t => t !== 'タンジェリン');
    v += line.length * 22;
    if (line.includes('スーパーハイポ')) v += 30;
    if (line.includes('ボールディ')) v += 20;
    if (o.growth >= GROWTH.adult) v *= 1.4;
    return Math.round(v);
  }

  // ---------- トースト
  const toastQ = [];
  let toastBusy = false;
  function toast(msg) { toastQ.push(msg); if (!toastBusy) nextToast(); }
  function nextToast() {
    const el = $('#toast');
    const m = toastQ.shift();
    if (!m) { toastBusy = false; return; }
    toastBusy = true;
    el.textContent = m;
    el.classList.add('show');
    setTimeout(() => { el.classList.remove('show'); setTimeout(nextToast, 250); }, 2400);
  }

  // ---------- シート（下から出るパネル）
  let sheetReturnFocus = null;
  // 一覧には表示中のページの行だけを作る。検索や出品の対象は常に全ページ。
  function fillList(el, items, row, page = 0, size = 100) {
    const pages = Math.ceil(items.length / size);
    page = clamp(Number(page), 0, Math.max(0, pages - 1));
    el.dataset.page = page;
    const start = page * size;
    const nav = pages <= 1 ? '' : `<div class="list-nav">
      <button class="act sm" ${page ? '' : 'disabled'} aria-label="前のページ">‹ 前へ</button>
      <select aria-label="ページ">${Array.from({ length: pages }, (_, i) => `<option value="${i}" ${page === i ? 'selected' : ''}>${i * size + 1}〜${Math.min(items.length, (i + 1) * size)} / ${items.length}</option>`).join('')}</select>
      <button class="act sm" ${page + 1 < pages ? '' : 'disabled'} aria-label="次のページ">次へ ›</button></div>`;
    setHTML(el, nav + items.slice(start, start + size).map((item, i) => row(item, start + i)).join('') + nav);
    const go = next => {
      fillList(el, items, row, next, size);
      const sheet = el.closest('#sheetBody');
      if (sheet && !el.closest('.lineage')) sheet.scrollTop = 0;
      else el.scrollIntoView({ block: 'start' });
      $('select', el)?.focus({ preventScroll: true });
    };
    for (const bar of el.querySelectorAll('.list-nav')) {
      bar.firstElementChild.onclick = () => go(page - 1);
      bar.lastElementChild.onclick = () => go(page + 1);
      $('select', bar).onchange = e => go(e.target.value);
    }
  }
  function openSheet(html, options) {
    const wrap = $('#sheet');
    if (wrap.hidden) sheetReturnFocus = document.activeElement;
    $('#sheetBody').classList.toggle('photo-sheet', !!(options && options.photo));
    $('#sheetBody').innerHTML = html;
    if (playSession && tank) tank.setActive(false);
    wrap.hidden = false;
    $('#sheetBody').scrollTop = 0;
    $('#app').inert = true;
    document.body.classList.add('sheet-open');
    killViewer();
    const f = $('#sheetBody input, #sheetBody button');
    if (f && !(options && options.focus === false)) setTimeout(() => f.focus({ preventScroll: f.tagName !== 'INPUT' }), 50);
  }
  let viewer = null;
  const viewAngles = `<div class="viewer-btns">${[['face', '顔'], ['body', '全身'], ['side', '横'], ['top', '上']].map(([k, n]) => `<button class="chip" data-action="viewAngle" data-v="${k}">${n}</button>`).join('')}</div>`;
  const secretArtAttr = id => id !== YOKOZUNA.id && G.secretMorph(id) ? ` data-secret-art="${id}"` : '';
  function killViewer() { if (viewer) { try { viewer.destroy(); } catch (e) {} viewer = null; } }
  function closeSheet() {
    if (!S?.welcomed && !recoveryMode && $('#bkIn')) { welcome(); return; }
    killViewer(); $('#sheet').hidden = true; $('#sheetBody').innerHTML = '';
    $('#app').inert = false; document.body.classList.remove('sheet-open');
    if (sheetReturnFocus && sheetReturnFocus.isConnected) sheetReturnFocus.focus({ preventScroll: true });
    sheetReturnFocus = null;
    if (playSession && tank) tank.setActive(view === 'case');
  }

  // ======================================================
  // ケースの中（3D）
  // ======================================================
  let tank = null;
  let tankGid = null, dohyoGecko = null;

  // しっぽの太さ（-0.15 ほっそり 〜 +0.35 たっぷり）
  const condOf = g => (g.cond == null ? 55 : g.cond);
  const fatOf = g => clamp((condOf(g) - 55) / 120, -0.15, 0.35);
  function tankCondition(g) {
    if (!tank || !tank.setShed) return;
    tank.setShed(g && g.shedUntil ? shedProgress(g, Date.now()) : null);
    tank.setFat(g ? fatOf(g) : 0);
  }
  function lookOf(g) {
    // ペアリングの演出中は、まだおなかをふくらませない
    const gravid = !!g.gravid && !(pairScene && pairScene.mom === g.id);
    return { id: g.id, genes: g.genes, tang: g.tang, poly: g.poly, seed: g.seed, secretMorph: g.secretMorph, sumoWear: sumoWearOf(g), dohyoForm: dohyoFormOf(g), tame: g.tame, stage: stageOf(g), gravid, shed: !!g.shedUntil, size: sizeOf(g) };
  }
  function initTank() {
    const box = $('#tank3d');
    if (!L3.supported) {
      box.classList.add('flat-tank');
      box.addEventListener('click', ev => {
        const g = selected();
        if (!g || !editing) return;
        const hit = ev.target.closest('[data-ny-decor]');
        if (hit && !editing.place) { decorTap(Number(hit.dataset.nyDecor)); return; }
        const type = editing.place || decorOf(g)[editing.sel]?.t;
        if (!NY.gifts[type]) return;
        const { hw, hd } = cageDims(g), rect = box.getBoundingClientRect();
        const top = g.cage?.theme === 'newYear27' ? .3 : 0;
        floorTap(((ev.clientX - rect.left) / rect.width * 2 - 1) * hw,
          (((ev.clientY - rect.top) / rect.height - top) / (1 - top) * 2 - 1) * hd);
      });
      $('.full-shutter').hidden = true;
      return;
    }
    tank = L3.createTank(box, {
      onEat(kind, dust) { const g = S.geckos.find(x => x.id === tankGid); if (g) applyEat(g, kind, dust); },
      onTakeFood(kind) { const g = S.geckos.find(x => x.id === tankGid); if (g) takeLeft(g, kind, true); },
      onTapGecko() { const g = selected(); sfx('tap'); if (g && g.tame >= 40) tank.hearts(1); },
      onTapPoop() { ACTIONS.poop(); },
      onFloorTap: (x, z) => floorTap(x, z),
      onDecorTap: i => decorTap(i),
      onHandling: type => onHandling(type),
      onPairing: ev => onPairing(ev),
      onDohyoBeat: sfx,
      onPhoenixBeat: sfx,
      onObserve: on => syncObserveControls(on),
      onExplore: walkProgress,
    });
  }
  function sceneMount() {
    const g = selected();
    if (tankGid && (!g || tankGid !== g.id)) { flushFoods(); showHandBar(false); if (pairScene && (!g || g.id !== pairScene.mom)) finishPairScene(true); }
    tankGid = g ? g.id : null;
    $('#tankEmpty').hidden = !!g;
    if (!tank) {
      // WebGLを利用できない端末にも、個体の色・模様と現在の温度を表示する。
      const box = $('#tank3d'), look = g && lookOf(g);
      const garden = g?.cage?.theme === 'newYear27';
      const gifts = [];
      g?.decor?.forEach((d, i) => {
        if (L3.DECOR[d.t]?.gift === 'newYear27') gifts.push([i, d.t, d.x, d.z]);
      });
      const key = look ? [L3.photoKey(look), garden, g.cage?.size, ...gifts].join('|') : '';
      if (box.dataset.look !== key) {
        box.dataset.look = key;
        const items = gifts.map(([i, t, x, z]) => {
          const { hw, hd } = cageDims(g), depth = (z / hd + 1) / 2;
          return `<img class="flat-present" data-ny-decor="${i}" alt="${L3.DECOR[t].name}" src="${NY.gifts[t]}"
            style="left:${50 + x / hw * 50}%;top:${garden ? 30 + 70 * depth : 100 * depth}%">`;
        }).join('');
        const back = garden ? `<img class="flat-garden" src="${L3.CAGE_THEMES.newYear27.backImg}" alt="">` : '';
        box.innerHTML = look ? back + A.gecko(look, look) + items + '<small>イラスト表示</small>' : '';
      }
      renderThermo(g);
      return;
    }
    const cage = playSession ? { size: 'big', theme: 'wood' } : g ? cageOf(g) : null;
    tank.setGecko(g ? lookOf(g) : null);
    tank.setCage(cage);
    tank.setDecor(playSession ? penDecor() : g ? decorOf(g) : []);
    tank.setPoops(!playSession && g ? g.poop : 0);
    if (tank.setLeftovers) {
      tank.setLeftovers(!playSession && g ? g.left || [] : []);
      tank.setStuck(!!(g && g.stuckShed));
      tank.setWaterDirty(g && waterDirty(g, Date.now()) ? 1 : 0);
    }
    tank.setDirty(!playSession && !!g && g.clean < 35);
    if (cage?.theme !== 'dohyo' || !isYokozuna(g)) dohyoGecko = null;
    else if (dohyoGecko !== g.id && !editing && !document.hidden && $('#sheet').hidden && tank.startDohyo?.()) dohyoGecko = g.id;
    tankCondition(g);
    tank.setClock(clockNow(), seasonNow());
    if (g && tank.setHeat) tank.setHeat(heatOf(g));
    renderThermo(g);
  }
  function renderThermo(g) {
    const th = $('.thermo');
    if (th) th.innerHTML = `<span class="t-when">${SEASON_JA[seasonNow()]}の${timeJa(clockNow())}${g ? ` ・ <span class="t-hum${humidOf(g) < 45 ? ' low' : ''}">湿度 ${humidOf(g)}%</span>` : ''}</span><span class="t-temps"><span class="t-hot">${window.LKids && LKids.on ? 'あったか' : '暖かい側'} ${g ? heatOf(g) : 32}℃</span> ／ <span class="t-cool">${window.LKids && LKids.on ? 'すずしい' : '涼しい側'} ${coolTemp()}℃</span></span>`;
  }
  function flushFoods() {
    if (!tank) return;
    const g = S.geckos.find(x => x.id === tankGid);
    for (const f of tank.takeFoods()) if (g && !f.refuse) applyEat(g, f.kind, f.dust);
  }
  // 写真は重いので、まだ撮っていないものは1枚ずつ順番に撮って差しこむ
  const photoQueue = new Map();
  let photoBusy = false;
  function portrait(g, stage, label, opts) {
    const look = { genes: G.normGenes(g.genes), tang: g.tang, poly: g.poly, seed: g.seed || 1, stage: stage || 'adult', secretMorph: g.secretMorph, sumoWear: sumoWearOf(g), dohyoForm: dohyoFormOf(g) };
    // 3Dの準備中も記録と同じ模様を表示。比較用の顔のアップは2Dでも頭を切り出す。
    function illustration() {
      let svg = A.gecko(look, { stage: look.stage, label: label && esc(label) });
      if (opts?.face) svg = svg.replace('0 0 100 200', '17 2 66 66');
      return svg;
    }
    if (!L3.supported) return illustration();
    const url = L3.photoReady(look, opts);
    if (url) return `<img src="${url}" alt="${esc(label || '')}">`;
    const key = L3.photoKey(look, opts).replace(/[^\w|.-]/g, '');
    photoQueue.set(key, { look, opts });
    if (!photoBusy) { photoBusy = true; setTimeout(pumpPhotos, 30); }
    const fallback = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(illustration());
    return `<img class="photo-wait" data-photo="${key}" src="${fallback}" alt="${esc(label || '')}">`;
  }
  function pumpPhotos() {
    const next = photoQueue.entries().next();
    if (next.done) { photoBusy = false; return; }
    const [key, { look, opts }] = next.value;
    photoQueue.delete(key);
    const targets = document.querySelectorAll(`img[data-photo="${key}"]`);
    // 撮影を待っている間に閉じたシートの分は描画しない。
    if (targets.length) {
      try {
        const url = L3.photo(look, opts);
        if (url) targets.forEach(img => { img.src = url; img.classList.remove('photo-wait'); });
      } catch (e) { /* 3Dを描けないときもイラストで続ける */ }
    }
    setTimeout(pumpPhotos, 30);
  }

  // ======================================================
  // お世話
  // ======================================================
  // 脱皮の進み具合（0：白くなりはじめ → 0.6：脱ぎはじめ → 1：おわり）
  function shedProgress(g, now) { if (!g.shedUntil) return -1; const d = g.shedDur || 40 * MIN; return clamp(1 - (g.shedUntil - now) / d, 0, 1); }
  function finishShed(g) {
    // 湿度が足りないと、しっぽの先や指先に皮が残ってしまう
    if (!g.misted && humidOf(g) < 50) {
      g.stuckShed = Date.now();
      memo(g, '脱皮の皮が、しっぽの先に残ってしまった');
      if (g.id === S.selected) setTimeout(() => toast(`${g.name}のしっぽの先に、皮が残っています。「ぬるま湯ケア」でとってあげよう`), 1200);
    }
    g.shedUntil = 0; g.misted = false;
    g.sheds = (g.sheds || 0) + 1;
    if (g.sheds === 1) g.mile = Object.assign(g.mile || {}, { shed1: Date.now() });
    g.tame = clamp(g.tame + 2);
    memo(g, '脱皮が完了。脱いだ皮はぱくっと食べた');
    if (g.id === S.selected) toast(`${g.name}の脱皮が終わりました。つやつや！`);
  }
  // ======================================================
  // 本物の飼育で大切なこと（まちがえても死なない。なぜダメかをやさしく教える）
  // ======================================================
  // 1倍速で90→30まで24時間・36時間・72時間。倍率の関係は従来どおり√倍。
  const HUNGER_RATE = { baby: 60 / 24, young: 60 / 36, adult: 60 / 72 };
  const EMPTY_GRACE = { baby: 12, young: 24, adult: 48 };
  const RESERVE_LOSS = { baby: 0.06, young: 0.04, adult: 0.03 };
  const boneOf = g => (g.bone == null ? 50 : g.bone);
  // 体の大きさにくらべて大きすぎるえさ（ベビーにはコオロギS）
  const tooBig = (k, g) => stageOf(g) === 'baby' && (k === 'cricket' || k === 'dubia');
  const hasDish = g => decorOf(g).some(d => L3.DECOR[d.t] && L3.DECOR[d.t].drink);
  const hasWet = g => decorOf(g).some(d => /^wet/.test(d.t));
  // 水のよごれは実時間で48時間（ゲームの速さに関係なし）
  const waterDirty = (g, now) => now - (g.waterAt || now) > 48 * HOUR && hasDish(g);
  // 湿度：ウェットシェルターと水入れ、しっとりケアで上がる
  function humidOf(g, now) {
    now = now || Date.now();
    return Math.min(85, 35 + (hasWet(g) ? 20 : 0) + (hasDish(g) ? 8 : 0) + (g.mistAt && now - g.mistAt < realDays(0.25) ? 20 : 0));
  }
  // まなんだ飼育のポイント（がんばりきろくに並ぶ）
  const LEARN = {
    shed: { t: '脱皮中はさわらない', d: '脱皮のあいだは皮がやわらかく、体もびんかんです。さわると皮がうまくぬげなくなることも。体が白っぽくなったら、ぬぎおわるまでそっと見守ります。' },
    meal: { t: '食後すぐはさわらない', d: '食べたものを消化しているあいだにさわると、吐きもどしてしまうことがあります。ごはんのあと30分くらいは、ふれあいはお休みにします。' },
    nap: { t: '昼はねかせてあげる', d: 'レオパは夕方から夜に活発になる生き物です。昼はかくれ家で休んでいることが多いので、起こさないようにします。' },
    newcomer: { t: 'おむかえ直後はそっと', d: '新しいおうちになれるまで、1週間ほどかかります。まずはごはんを食べてくれるのを待ってから、少しずつふれあいます。' },
    appetite: { t: '脱皮前は食欲が落ちる', d: '脱皮の前は食べないことがよくあります。病気ではないので、あわてずに脱皮が終わるのを待ちます。' },
    size: { t: 'えさは目と目の間より小さく', d: 'えさは、レオパの目と目の間の幅より小さいものが目安です。ベビーにはコオロギS、大きくなったらコオロギMやデュビアをあげます。' },
    paste: { t: '練り餌はなれるまで時間がかかる', d: '練り餌（人工フード）は、においになれるまで食べないことがあります。ピンセットで目の前にゆらしてあげると、食べてくれることがあります。' },
    calcium: { t: 'カルシウムをまぶす', d: 'コオロギなどの虫だけではカルシウムが足りません。ごはんに粉をまぶしてあげないと、骨が弱くなる病気（くる病）になることがあります。' },
    leftover: { t: '食べ残しは取り出す', d: '食べ残したコオロギは、寝ているレオパをかじってしまうことがあります。食べなかったえさは、その日のうちに取り出します。' },
    water: { t: '水は毎日とりかえる', d: '水入れの水は、よごれていなくても毎日とりかえます。いつでもきれいな水が飲めるようにしておきます。' },
    stuck: { t: '脱皮の皮のこりはぬるま湯で', d: '指先やしっぽの先に皮が残ると、しめつけて血が通わなくなることがあります。ぬるま湯でふやかして、やさしくとってあげます。' },
    humid: { t: '湿度を保つ', d: 'ケースの湿度は40〜60%くらいが目安です。ウェットシェルターを置いておくと、湿度が保たれて脱皮もうまくいきます。' },
    sick: { t: '体調がわるいときは病院へ', d: 'いつもとちがう様子のときは、爬虫類をみてもらえる動物病院へ。みてもらえる病院は少ないので、おむかえする前に探しておきます。' },
    egg: { t: '卵の上下を変えない', d: '卵は産まれてから向きを変えると、中の赤ちゃんが育たなくなることがあります。上にしるしをつけて、向きを変えずにそっと移します。' },
  };
  function learn(key) {
    S.learned = S.learned || {};
    if (S.learned[key]) return;
    S.learned[key] = Date.now();
    setTimeout(() => toast(`飼育のポイントをおぼえた！「${LEARN[key].t}」 実績で説明が読めるよ`), 1600);
  }
  const CARE_RULES = {
    shed: { title: '脱皮中は、そっと見守ろう', why: '脱皮中は皮がやわらかく、体もびんかんです。さわると皮がうまくぬげなくなることがあります。ぬぎおわるまで待ってあげよう。', tame: 3 },
    meal: { title: 'ごはんのあとは、さわらないで', why: '食べたものを消化しているところです。食後すぐにさわると、吐きもどしてしまうことがあります。30分くらいはそっとしておこう。', tame: 2 },
    nap: { title: 'いまはお昼寝中', why: 'レオパは夕方から夜に活発になる生き物です。昼はかくれ家などで休む時間なので、起こさないであげよう。ふれあうなら夕方から。', tame: 1 },
    newcomer: { title: 'おむかえしたばかり', why: '新しいおうちになれるまで、1週間ほどかかります。まずはごはんを食べてくれるまで、さわらずに見守ろう。', tame: 2 },
  };
  let careForce = null;
  function careWarn(g, key, onForce) {
    const R = CARE_RULES[key];
    learn(key);
    careForce = { id: g.id, key, fn: onForce };
    openSheet(`<div class="care-warn"><p class="eyebrow">飼育のポイント</p><h3 class="sheet-title">${R.title}</h3><p>${R.why}</p>
      <div class="actions"><button class="act primary" data-action="careWait">そっとしておく</button><button class="act ghost" data-action="careForce">それでもさわる</button></div></div>`);
  }
  // ふれあう前に、いまさわってもいいかを確かめる
  function careCheck(g, then) {
    const now = Date.now();
    if (g.shedUntil) return careWarn(g, 'shed', then);
    if (now - (g.adopted || 0) < realDays(7) && !g.newOk && !g.starter) return careWarn(g, 'newcomer', then);
    if (g.fedAt && now - g.fedAt < realDays(30 / 1440)) return careWarn(g, 'meal', then);
    if (tank && tank._st && tank._st.sleeping && !isNight()) return careWarn(g, 'nap', () => { tank.wake(); then(); });
    then();
  }
  // 体調不良：お世話が足りない時間が長く続くと、まれに起こる（死んだりはしない）
  const SICK = {
    mouth: { name: '口のまわりが赤い', why: 'ケースがよごれたままだと、口のまわりにばい菌が入ることがあります', fix: 'フンはこまめにひろって、ケースを清潔にしよう' },
    bone: { name: 'あごがやわらかい', why: 'カルシウムが足りないと、骨が弱くなります（くる病）', fix: 'ごはんにカルシウムをまぶしてあげよう' },
    tummy: { name: 'フンがゆるい', why: '体が冷えていると消化がうまくいきません。脂肪の多いミルワームのあげすぎも原因に', fix: '暖かい側を31〜33℃に。ミルワームはおやつ程度に' },
  };
  function checkSick(g, dms, now) {
    g.bad = g.bad || {};
    const cond = { mouth: g.clean < 25 || g.poop >= 3, bone: boneOf(g) < 20, tummy: heatOf(g) <= 29 || (g.wormRun || 0) >= 4 };
    for (const k in cond) g.bad[k] = cond[k] ? (g.bad[k] || 0) + dms : Math.max(0, (g.bad[k] || 0) - dms);
    if (g.sick) return;
    // 実時間6日つづくと体調をくずす。ゲームの速さは√で少しだけ効く（おなかと同じ）
    const k = Object.keys(cond).find(x => g.bad[x] > 6 * DAYMS / Math.sqrt(speedX()));
    if (!k) return;
    g.sick = { type: k, at: now };
    g.bad[k] = 0;
    memo(g, `体調をくずした（${SICK[k].name}）`);
    if (g.id === S.selected) toast(`${g.name}の様子がいつもとちがうみたい。けんこうチェックを見てみよう`);
  }

  function takeLeft(g, kind) {
    const i = (g.left || []).indexOf(kind);
    if (i >= 0) g.left.splice(i, 1);
    learn('leftover');
    sfx('tap');
    toast('食べ残しを取り出しました');
    renderView(); save();
  }

  // ---- ふれあい（手に乗せる）のごほうび
  let handSession = null;
  function handleReward(g) {
    const now = Date.now();
    if (g.handledAt && now - g.handledAt < 15 * MIN) return false; // 続けてふれあっても、なれ度は少し休んでから
    g.handledAt = now;
    mile(g, 'hand', 'はじめて手の上に乗ってくれた', true, `${g.name}が手の上に乗ってくれました`);
    const wasTame = g.tame;
    g.tame = clamp(g.tame + 6);
    if (wasTame < 100 && g.tame >= 100) memo(g, 'なれ度が100に！手の上ですっかりくつろぐように', true);
    S.coins += 1;
    daily('handled');
    save();
    return true;
  }
  function showHandBar(on) {
    let bar = $('#handBar');
    if (!on) { if (bar) bar.remove(); return; }
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'handBar'; bar.className = 'hand-bar';
      bar.innerHTML = '<p class="hand-hint">レオパの背中を指でなでてみよう</p><button class="act" data-action="handWalk">手から手へ</button><button class="act primary" data-action="handDown">おろす</button>';
      $('#tankBars').appendChild(bar);
    }
  }
  function onHandling(type) {
    const g = S.geckos.find(x => x.id === tankGid);
    if (!g) return;
    if (type === 'on') { const got = handleReward(g); toast(g.tame >= 60 ? `${g.name}は手の上でリラックスしている` : `${g.name}が手の上に乗ってくれた`); if (!got) toast('なれ度は少し休んでから上がります'); renderView(); }
    else if (type === 'shy') toast(`${g.name}はまだ少しこわいみたい。また手を差し出してみよう`);
    else if (type === 'restless') toast('そわそわしてきた。そろそろおろしてあげよう');
    else if (type === 'stroke') { if (handSession && handSession.strokes < 3) { handSession.strokes++; g.tame = clamp(g.tame + 1); save(); } }
    else if (type === 'walked') { /* 手から手へ */ }
    else if (type === 'end') { showHandBar(false); handSession = null; renderView(); }
  }
  // ---- ペアリングの演出（オスがメスのケースにやってきて、寄りそう）
  let pairScene = null;
  const PAIR_SAY = {
    enter: d => `${d}がやってきました`,
    notice: d => `${d}がにおいに気づいたみたい`,
    approach: () => 'しっぽをふるわせて、アピール中',
    shy: m => `${m}は少しはずかしそう`,
    woo: d => `${d}がそっと近づいて…`,
    snuggle: () => '2匹でよりそっています',
    leave: d => `${d}をもとのケースにもどします`,
  };
  function showPairBar(on) {
    let bar = $('#pairBar');
    if (!on) { if (bar) bar.remove(); return; }
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'pairBar'; bar.className = 'hand-bar pair-bar';
      bar.innerHTML = '<p class="pair-say" id="pairSay"></p><button class="act ghost" data-action="pairSkip">スキップ</button>';
      $('#tankBars').appendChild(bar);
    }
  }
  function onPairing(ev) {
    if (!pairScene) return;
    if (ev === 'done') { finishPairScene(false); return; }
    const say = PAIR_SAY[ev];
    const el = $('#pairSay');
    if (say && el) { el.textContent = say(ev === 'shy' ? pairScene.momName : pairScene.dadName); el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); }
    if (ev === 'snuggle') sfx('tap');
  }
  function finishPairScene(silent) {
    const P = pairScene;
    if (!P) return;
    pairScene = null;
    showPairBar(false);
    if (tank && tank.pairing && tank.pairing()) tank.endPairing();
    const mom = S.geckos.find(x => x.id === P.mom);
    if (!silent && mom) toast(`ペアリング成功！${mom.name}は約${fmtLeft(realDays(28))}後に卵を産みます`);
    renderView();
  }
  function applyEat(g, kind, dust, options) {
    const automatic = !!(options && options.automatic), now = options && options.now != null ? options.now : Date.now();
    if (!automatic) mile(g, 'eat', `はじめての${FOODS[kind].name}をぱくっと食べた`, true);
    // 練り餌にはカルシウムが入っている
    g.bone = clamp(boneOf(g) + (dust ? 8 : kind === 'paste' ? 5 : -3));
    if (kind === 'paste') g.pasteOk = (g.pasteOk || 0) + 1;
    if (dust && !automatic) learn('calcium');
    g.fedAt = now;
    g.wormRun = kind === 'worm' ? (g.wormRun || 0) + 1 : 0;
    const F = FOODS[kind];
    g.hunger = clamp(g.hunger + F.hunger);
    if (g.hunger > 0) g.emptyH = 0;
    // しっぽの栄養：ミルワームは脂肪が多いので、ほかのごはんより早くたまる
    g.cond = clamp((g.cond == null ? 55 : g.cond) + ({ cricketS: 0.8, cricket: 1.2, dubia: 1.6, worm: 3.2, paste: 1 })[kind] - (g.cond > 70 && kind !== 'worm' ? 0.6 : 0));
    grow(g, F.growth * (GROWTH.perHour / 6) * speedX() * heatInfo(heatOf(g)).growth, now);
    checkYokozuna(g);
    if (!automatic) { g.tame = clamp(g.tame + 1); S.coins += 1; daily('fed'); }
    // はじめてのお世話ガイド中は、フンを早めに出して待たせない
    if (!g.poopAt) g.poopAt = now + (!automatic && tutStep() === 1 ? 20000 : 2 * MIN);
    if (!automatic) { renderView(); save(); }
  }
  function pendingHunger() { return tank ? tank.pendingFoods().reduce((s, k) => s + FOODS[k].hunger, 0) : 0; }
  function bulkFeedLimit(g, kind) {
    if (!g || !FOODS[kind] || tooBig(kind, g)) return 0;
    const sp = g.shedUntil ? shedProgress(g, Date.now()) : -1;
    if (sp >= 0 && sp < 0.6 || kind === 'paste' && !(g.pasteOk > 0)) return 0;
    // 一匹ずつあげるときと同じ、おなか90で満腹。未捕食分を予約し、100を超える分も入れない。
    const total = g.hunger + pendingHunger(), portion = FOODS[kind].hunger;
    return Math.min(S.food[kind] || 0, Math.max(0, Math.min(Math.ceil((90 - total) / portion), Math.floor((100 - total) / portion))));
  }

  function pairBlock(g, now) {
    if (stageOf(g) !== 'adult') return `まだアダルトではありません（せいちょう ${Math.floor(g.growth)} / ${GROWTH.adult}）`;
    if (g.hunger < 40) return 'おなかが空いています。ごはんをあげてからにしよう';
    if (g.gravid) return 'おなかに卵があります（抱卵中）';
    if (g.restUntil > now) return `おやすみ中です（あと${fmtLeft(g.restUntil - now)}）`;
    return '';
  }

  const PAIR_PAGE = 6, SHTCTB = 'SHTCTB';
  const secretGoalName = m => S.secretDex[m.id] ? m.name : `？？？${m.slot}`;
  const phoenixLineText = line => Object.keys(G.PHOENIX_SOURCES).filter(id => line & G.PHOENIX_SOURCES[id]).map(id => G.secretMorph(id).slot).join('・');
  const phoenixLineNote = g => G.phoenixLine(g) && G.dexComplete(S.dex) ? `<p class="lineage-note small">受け継いだ血統 ${phoenixLineText(G.phoenixLine(g))}</p>` : '';
  function breedingTarget(id) {
    const entry = G.targetEntry(id);
    if (!entry?.slot) return entry;
    if (G.dexComplete(S.dex)) return { ...entry, name: secretGoalName(entry), hint: entry.condition };
  }
  // 検索結果は今の飼育個体に対してだけ使い回す。成長やおやすみは表示時に確認する。
  let pairPlan = { mode: 'parents', mom: '', dad: '', target: 'スーパーマックスノー', limit: PAIR_PAGE, fromTarget: false };
  let pairRosterKey = '';
  const pairSearchCache = new Map();
  function pairPercent(p) {
    if (p > 0 && p < Planner.RARE) {
      if (p < 0.000001) return '0.0001%未満';
      const n = Number((p * 100).toPrecision(3));
      return n >= 0.1 ? '0.1%未満' : n + '%';
    }
    if (p > 0.9999 && p < 1) return '99.99%超';
    return Number((p * 100).toFixed(2)) + '%';
  }
  const pairEstimate = (p, approximate) => `${approximate && p ? '目安 ' : ''}${pairPercent(p)}`;
  function traitGap(rule, value) {
    if (!Number.isFinite(value)) return 100;
    return Math.max(0, rule.min - value, value - rule.max + 1);
  }

  // 成長待ちの子は、親になったときの体格で大型化を予想する。
  const asAdult = g => stageOf(g) === 'adult' ? g : { ...g, growth: GROWTH.adult };
  function pairSearch(entry, moms, dads) {
    const now = Date.now();
    const limit = Math.max(pairPlan.limit, pairPlan.waitLimit || 0);
    const options = {
      ready: g => !pairBlock(g, now), family: S.familyRecords, discoveries: S.secretDex,
      limit: Math.max(48, limit * 2),
      asAdult, giantLine: childGiantLine, large: largeGiantParent,
    };
    const key = Planner.rosterKey(moms, dads, options);
    if (key !== pairRosterKey) { pairRosterKey = key; pairSearchCache.clear(); }
    const saved = pairSearchCache.get(entry.id);
    if (saved && (saved.count <= saved.limit || limit <= saved.limit)) return saved;
    const result = Planner.create(entry.id, moms, dads, options);
    function remember() {
      if (pairSearchCache.size >= 2) pairSearchCache.delete(pairSearchCache.keys().next().value);
      pairSearchCache.set(entry.id, result);
    }
    if (!result.advance) remember();
    else {
      const advance = result.advance;
      result.advance = () => {
        if (!advance()) return false;
        remember();
        return true;
      };
    }
    return result;
  }


  const PAIR_FEATURES = {
    tang: ['タンジェリン度', '高い', '低い'],
    spots: ['胴の斑点', '多い', '少ない'],
    head: ['頭の斑点', '多い', '少ない'],
    carrot: ['しっぽのオレンジ', '濃い', '薄い'],
    lav: ['ラベンダー', '濃い', '薄い'],
    aberrant: ['模様の乱れ', '強い', '少ない'],
    mel: ['黒さ', '強い', '弱い'],
  };
  function traitTargetText({ min, max }) {
    if (!Number.isFinite(min)) return `${max}未満`;
    return Number.isFinite(max) ? `${min}〜${max - 1}` : `${min}以上`;
  }
  function pairTraitsHTML(traits, caption, target) {
    return `<table class="pair-traits"><caption class="sr">${esc(target)}の条件</caption><thead><tr><th scope="col">特徴</th><th scope="col">${caption}</th><th scope="col">目標</th></tr></thead><tbody>${traits.map(({ rule, value }) => `
      <tr><th scope="row">${PAIR_FEATURES[rule.key][0]}</th><td${!traitGap(rule, value) ? ' class="good"' : ''}>${Number.isFinite(value) ? value : '—'}</td><td>${traitTargetText(rule)}</td></tr>`).join('')}</tbody></table>`;
  }
  function pairTraitRows(model, mom, dad) {
    return model.traits.map(rule => ({ rule, value: G.traitCenter(mom, dad, rule.key) }));
  }
  function traitAdvice(traits) {
    const unmet = traits.filter(({ rule, value }) => traitGap(rule, value));
    if (!unmet.length) return '<p class="small good">子の目安が、色や模様の目標に届いています。ふ化したら目標に合う子を次の親候補にしましょう。</p>';
    const hurdle = unmet.reduce((a, b) => traitGap(a.rule, a.value) >= traitGap(b.rule, b.value) ? a : b);
    const { key, min, max } = hurdle.rule, [label, high, low] = PAIR_FEATURES[key];
    const improve = Number.isFinite(min) && Number.isFinite(max)
      ? `${label}が${traitTargetText(hurdle.rule)}に近い`
      : `${label}が${hurdle.value >= max || !Number.isFinite(min) ? low : high}`;
    const keep = traits.filter(({ rule, value }) => !traitGap(rule, value))
      .map(({ rule }) => `${PAIR_FEATURES[rule.key][0]}${traitTargetText(rule)}`).join('・');
    return `<p class="small">次に近づけたいのは <b>${label}</b> です。</p>
      <p class="small">ふ化したら、${keep ? `${keep}を保ちつつ、` : ''}${improve}子を次の親候補にしましょう。</p>`;
  }
  const pairName = g => `${esc(g.name)} ${g.sex === 'F' ? '♀' : '♂'}`;
  const pairShop = '<button class="act ghost wide" data-action="pairPlanShop">ショップのおむかえを見る</button>';
  function pairLink(id) {
    const target = breedingTarget(id);
    return target ? `<button class="act ghost wide" data-action="pairPlanLink" data-target="${esc(id)}">${esc(target.name)}の候補を見る</button>` : '';
  }
  function pairRelation(mom, dad) {
    const relation = Planner.relation(mom, dad, S.familyRecords);
    return relation ? `<p class="small pair-related">家系の記録　${relation}です</p>` : '';
  }
  function chooseButton(mom, dad) {
    return `<button class="act ghost wide" data-action="pairPlanChoose" data-mom="${esc(mom.id)}" data-dad="${esc(dad.id)}">この親で予想を見る</button>`;
  }
  function chanceHTML(entry, mom, dad, p) {
    const adjusted = entry.slot && p && G.targetChance(mom, dad, PHOENIX.id, S.secretDex).p;
    return `<div class="pair-chance"><span>${esc(entry.name)}の予想</span><b>${pairEstimate(p, !!entry.traits)}</b></div>
      ${!p ? '<p class="small pair-step">この2匹の卵からは生まれません。</p>'
        : adjusted ? `<p class="muted small">${esc(secretGoalName(PHOENIX))}の抽選（${pairPercent(adjusted)}）を先に行います。はずれたときだけ、このモルフの条件を調べます。</p>` : ''}`;
  }
  function geneTable(steps, mom, dad) {
    if (!steps.length) return '';
    return `<details class="pair-breakdown"><summary>遺伝子ごとの予想を見る</summary>
      <table class="pair-traits"><thead><tr><th scope="col">遺伝子</th><th scope="col">♀</th><th scope="col">♂</th><th scope="col">子の目標</th><th scope="col">確率</th></tr></thead><tbody>
      ${steps.map(({ rule, p }) => `<tr><th scope="row">${rule.name}</th><td>${mom.genes[rule.key] || 0}</td><td>${dad.genes[rule.key] || 0}</td>
        <td>${rule.min === rule.max ? rule.min : rule.min + '〜' + rule.max}</td><td class="${p ? 'good' : 'warn'}">${pairPercent(p)}</td></tr>`).join('')}
      </tbody></table><p class="muted small">数字はコピー数です。確率は遺伝子ごとに、子が目標の数を持つ見込みです。</p></details>`;
  }

  // このペアでは渡せない条件を手持ち全体から探す。若い子や休養中の子も次の世代なら相手になる。
  function missingGenes(steps, roster) {
    const next = [], buy = [], avoid = [], now = Date.now();
    const partners = new Set();
    for (const { rule, add } of steps) {
      let pick, best = -1;
      for (const g of roster) {
        const copies = g.genes[rule.key] || 0;
        const useful = add ? copies : 2 - copies;
        if (!useful) continue;
        const score = useful + (pairBlock(g, now) ? 0 : 3);
        if (score > best) { pick = g; best = score; }
      }
      if (pick) {
        const copies = pick.genes[rule.key] || 0;
        partners.add(pick.sex);
        next.push(`<b>${rule.name}</b> ${copies}コピーの${pairName(pick)}${pairBlock(pick, now) ? '（いまは組めません）' : ''}`);
      } else if (add) buy.push(rule);
      else avoid.push(rule.name);
    }
    const sex = partners.has('F') ? 'オス' : 'メス';
    return `${next.length ? `<p class="small pair-next">次のお相手は手持ちにいます。<br>${next.join('<br>')}${partners.size === 1 ? `<br>次に育てたいのは${sex}です。` : ''}</p>` : ''}
      ${buy.length ? `<p class="small">ショップで、${buy.map(rule => rule.name).join('・')}の遺伝子を持つお相手も探しましょう。${buy.some(rule => rule.type === 'rec') ? 'hetの子も候補です。' : ''}</p>` : ''}
      ${avoid.length ? `<p class="small">ショップで、${avoid.join('・')}の遺伝子が少ないお相手を探しましょう。</p>` : ''}
      ${buy.length || avoid.length ? pairShop : ''}`;
  }
  function geneAdvice(steps, roster) {
    const required = steps.filter(s => s.rule.min > 0), passed = required.filter(s => s.carry);
    const reduce = steps.filter(s => !s.p && s.advances && !s.add).map(s => s.rule.name);
    const all = passed.reduce((p, s) => p * s.carry, 1);
    const names = passed.map(s => s.rule.name).join('・');
    const copies = passed.filter(s => s.rule.min === 2 && s.p).map(s => s.rule.name);
    const het = passed.some(s => s.rule.type === 'rec' && s.carry > s.p);
    const inheritance = !passed.length ? '' : `<div class="pair-inherit small">
      ${required.length > 1 ? `<b>子に残せる遺伝子　${passed.length} / ${required.length}種類</b>` : ''}
      <p>${names}</p>
      <p>${all === 1 ? `必ず${passed.length > 1 ? 'それぞれ' : ''}1コピー以上を受け継ぎます。`
        : `${passed.length > 1 ? 'すべて' : ''}1コピー以上そろう確率は ${pairPercent(all)} です。`}</p></div>
      ${copies.length ? `<p class="small">まず${passed.length > 1 ? 'この組み合わせ' : 'この遺伝子'}を残しましょう。${copies.join('・')}は2コピーの子がいれば優先します。</p>` : ''}
      ${het ? '<p class="muted small">見た目に出ない遺伝子は「het」で確認できます。</p>' : ''}`;
    return `${inheritance}
      ${reduce.length ? `<p class="small">${reduce.join('・')}の遺伝子が少ない子を選びましょう。</p>` : ''}
      ${missingGenes(steps.filter(s => !s.p && !s.advances), roster)}`;
  }

  function targetDetails(entry, mom, dad, p, roster, advising) {
    const model = G.targetModel(entry.id);
    const steps = model.geneRules.map(rule => ({ rule, ...rule.cross(mom.genes, dad.genes) }));
    const blocked = steps.some(step => !step.p);
    const parentMissing = model.parentRule && !model.parentRule(mom, dad);
    const prepareGold = entry.id === 'gold' && parentMissing;
    const traits = pairTraitRows(prepareGold ? G.targetModel(SHTCTB) : model, mom, dad);
    return `${chanceHTML(entry, mom, dad, p)}
      ${parentMissing && !prepareGold ? `<p class="small">${esc(entry.parentHint)}</p>` : ''}
      ${blocked || advising && steps.some(step => step.rule.min) ? geneAdvice(steps, roster) : ''}
      ${geneTable(steps, mom, dad)}
      ${prepareGold ? `<p class="small"><b>次の親にしたいSHTCTBの条件</b><br>この卵でSHTCTBが生まれる目安は ${pairPercent(G.targetChance(mom, dad, SHTCTB).p)}です。</p>` : ''}
      ${traits.length ? pairTraitsHTML(traits, '子の目安', prepareGold ? SHTCTB : entry.name) : ''}
      ${traits.length && (advising || p < Planner.PREPARE) ? traitAdvice(traits) : ''}`;
  }
  function pairAdviceHTML(entry, row, moms, dads) {
    const mom = moms[row.m], dad = dads[row.d], now = Date.now();
    const problems = pairProblems(mom, dad, now);
    return `<div class="pair-card ${problems.length ? 'pair-wait-card' : 'pair-advice-card'}">
      <b>${pairName(mom)} × ${pairName(dad)}</b>${pairRelation(mom, dad)}
      ${targetDetails(entry, mom, dad, row.p, moms.concat(dads), true)}
      ${problems.length ? `<p class="notice small">${problems.join('<br>')}</p>` : '<p class="small good">いまペアリングできます</p>'}
      ${chooseButton(mom, dad)}</div>`;
  }
  function noPairAdvice(entry, moms, dads) {
    const roster = moms.concat(dads), rules = G.targetModel(entry.id).geneRules;
    const missing = rules.filter(rule => rule.min > 0 && roster.every(g => !g.genes?.[rule.key]));
    const avoid = rules.filter(rule => rule.max < 2 && roster.every(g => g.genes?.[rule.key] === 2));
    const hints = [];
    if (missing.length) hints.push(`${missing.map(rule => rule.name).join('・')}の遺伝子を持つ子${missing.some(rule => rule.type === 'rec') ? '（hetの子もふくむ）' : ''}`);
    if (avoid.length) hints.push(`${avoid.map(rule => rule.name).join('・')}の遺伝子が少ない子`);
    const hint = entry.id === SHTCTB && avoid.length ? 'どちらもブリザードなので、模様のあるお相手を探しましょう。'
      : hints.length ? `ショップで、${hints.join('や、')}を探しましょう。` : '育てている子の成長やおやすみを待ちましょう。';
    return `<p class="notice">${hint}</p>${hints.length ? pairShop : ''}`;
  }

  function parentSteps(entry, moms, dads) {
    if (entry.id === 'gold') {
      const need = G.targetEntry(SHTCTB);
      const missing = [];
      for (const [label, group] of [['メス', moms], ['オス', dads]]) {
        const gaps = g => need.traits.map(rule => ({ rule, gap: traitGap(rule, G.traitValue(g, rule.key)) })).filter(x => x.gap);
        if (group.some(g => need.test(g.genes, g.tang, g.poly))) continue;
        const closest = group.filter(g => need.geneTest(g.genes)).map(g => ({ g, gaps: gaps(g) }))
          .sort((a, b) => a.gaps.length - b.gaps.length || a.gaps.reduce((n, x) => n + x.gap, 0) - b.gaps.reduce((n, x) => n + x.gap, 0))[0];
        const note = closest ? `。${esc(closest.g.name)}は${closest.gaps.map(({ rule }) => PAIR_FEATURES[rule.key][0] + G.traitValue(closest.g, rule.key) + '（目標' + traitTargetText(rule) + '）').join('・')}です` : '';
        missing.push(`SHTCTBの${label}が必要です${note}。`);
      }
      return missing.length ? `<p class="small">${missing.join('<br>')}</p>${pairLink(SHTCTB)}` : '';
    }
    if (entry.id === 'stardust') {
      return `<details class="pair-breakdown"><summary>最後に必要な親を探す</summary>${pairLink('ブラックナイト')}${pairLink('ギャラクシー')}</details>`;
    }
    return '';
  }
  function pairSearchHTML(entry, search, moms, dads) {
    const { direct, waiting, advice, later, count, readyCount } = search, now = Date.now();
    if (entry.id === YOKOZUNA.id) return yokozunaPairAdvice(search, moms, dads, now);
    const phoenix = entry.id === PHOENIX.id;
    if (phoenix) {
      const missing = phoenixPrerequisites(moms, dads);
      if (missing) return missing;
    }
    const rare = direct.length > 0 && direct[0].p < Planner.RARE;
    const prepFirst = !direct.length || rare;
    const card = row => {
      const mom = moms[row.m], dad = dads[row.d];
      const forecast = phoenix ? phoenixPairHTML(mom, dad) : chanceHTML(entry, mom, dad, row.p);
      const first = row === direct[0];
      return `<div class="pair-card${first ? ' pair-best' : ''}">${first ? '<div class="pair-rank"><b>いまのおすすめ</b><span>卵1こごとの確率順</span></div>' : ''}
        ${pairParentHTML(mom)}${pairParentHTML(dad)}${pairRelation(mom, dad)}
        ${forecast}${chooseButton(mom, dad)}${pairStartHTML(mom, dad, now)}</div>`;
    };
    const prepare = row => phoenix ? card(row) : pairAdviceHTML(entry, row, moms, dads);
    const more = (n, waiting = false) => n > (waiting ? pairPlan.waitLimit || PAIR_PAGE : pairPlan.limit)
      ? `<button class="act wide" data-action="${waiting ? 'pairWaitMore' : 'pairPlanMore'}">ほかの候補も見る</button>` : '';
    const ready = direct.length ? `<div class="pair-candidates">${direct.slice(0, pairPlan.limit).map(card).join('')}</div>${more(readyCount)}` : '';
    const title = '目標に近づくおすすめペア';
    const showStep = prepFirst || entry.id === SHTCTB || entry.traits && direct[0].p < Planner.PREPARE;
    let help = '';
    if (showStep && advice.length) {
      const body = `${parentSteps(entry, moms, dads)}${prepare(advice[0])}
        ${advice.length > 1 ? `<details class="pair-advice-more"><summary>ほかのおすすめも見る</summary><div class="pair-results">${advice.slice(1).map(prepare).join('')}</div></details>` : ''}`;
      help = prepFirst ? `<section class="pair-advice"><h4>${title}</h4><span class="pair-label">次の親を育てる</span>${body}</section>`
        : `<details class="pair-advice"><summary>${title}</summary>${body}</details>`;
    } else if (!direct.length && moms.length && dads.length) {
      const message = !moms.some(g => !pairBlock(g, now)) || !dads.some(g => !pairBlock(g, now))
        ? '<p class="small">いまペアリングできるオスとメスがそろうと、おすすめが見られます。</p>'
        : !waiting.length && !later.length ? noPairAdvice(entry, moms, dads) : '';
      if (message) help = `<section class="pair-advice"><h4>${title}</h4>${message}</section>`;
    }

    const head = `<p class="pair-count"><b>候補 ${count}組</b><span>${count ? `いま組めるのは ${readyCount}組` : '今回の卵で狙えるペアはまだいません'}</span></p>`;
    const waitingCount = count - readyCount;
    const wait = waitingCount ? `<details class="pair-extra pair-wait" ${pairPlan.showWaiting || !readyCount && !advice.length ? 'open' : ''}>
      <summary>成長・お世話待ち ${waitingCount}組${phoenix ? '' : `　最高 ${pairEstimate(waiting[0].p, !!entry.traits)}`}</summary>
      <div class="pair-results">${waiting.slice(0, pairPlan.waitLimit || PAIR_PAGE).map(card).join('')}${more(waitingCount, true)}</div></details>`
      : !readyCount && later.length ? `<details class="pair-extra pair-wait" ${!advice.length ? 'open' : ''}><summary>成長・お世話を待つと組めるペア</summary>${prepare(later[0])}</details>` : '';
    const current = rare ? `<details class="pair-extra pair-rare" ${pairPlan.showRare || !advice.length ? 'open' : ''}>
      <summary>今回も狙えるペア　${readyCount}組（0.1%未満）</summary>${ready}</details>` : ready;
    return head + (prepFirst ? help + current : current + help) + wait;
  }


  function pairForecastHTML(mom, dad) {
    const fc = G.forecast(mom, dad);
    const rows = fc.morphs.map(m => `<div class="fc-row"><span>${esc(m.name)}</span><span class="fc-bar"><i style="--v:${(m.p * 100).toFixed(1)}%"></i></span><b>${pairPercent(m.p)}</b></div>`);
    return `<div class="forecast"><b>遺伝子の組み合わせの予想</b><p class="muted small">確率は卵1こごとの予想です。色や模様には個体差があり、モルフ名が変わることもあります。</p>
      ${rows.slice(0, 6).join('')}${rows.length > 6 ? `<details><summary>ほか${rows.length - 6}種類も見る</summary>${rows.slice(6).join('')}</details>` : ''}
      ${fc.hets.length ? `<details><summary>かくれた遺伝子（het）の予想</summary><p class="small">hetは、見た目には出ていない遺伝子です。</p>${fc.hets.map(h => `<div class="fc-row"><span>het ${esc(h.name)}</span><span></span><b>${pct(h.p)}</b></div>`).join('')}</details>` : ''}
      <details><summary>色や模様の予想</summary><p class="small">両親の平均を中心に、1匹ずつばらつきます。</p><p class="muted small">${[['タンジェリン度', fc.tang]].concat(G.POLY.map(t => [t.name, fc.poly[t.key]])).map(([n, v]) => `${n} ${v}`).join(' ・ ')}</p></details></div>`;
  }
  const pairOptionLabel = text => window.LKids && LKids.on ? LKids.conv(text) : text;
  function pairParentHTML(g) {
    return `<div class="pair-head">${A.swatch(g)}<div><b>${g.sex === 'F' ? '♀ おかあさん' : '♂ おとうさん'}：${esc(g.name)}</b><small class="muted">${esc(nameOf(g))}${G.hets(g.genes).length ? ` ・ het ${G.hets(g.genes).map(esc).join(' / ')}` : ''}</small></div></div>`;
  }
  function pairProblems(mom, dad, now) {
    return [mom, dad].map(g => { const reason = pairBlock(g, now); return reason ? `${esc(g.name)}：${esc(reason)}` : ''; }).filter(Boolean);
  }
  function pairStartHTML(mom, dad, now) {
    const problems = pairProblems(mom, dad, now);
    return `${problems.length ? `<p class="notice small">${problems.join('<br>')}</p>` : '<p class="small good">この2匹はいまペアリングできます</p>'}
      <button class="act primary wide" data-action="pairFromPlan" data-mom="${esc(mom.id)}" data-dad="${esc(dad.id)}" ${problems.length ? 'disabled' : ''}>この2匹でペアリングする</button>`;
  }
  function giantLineForecast(mom, dad, target = false) {
    if (giantOf(mom) !== 2 || giantOf(dad) !== 2) {
      if (!target) return '';
      const p = G.targetChance(mom, dad, 'スーパージャイアント').p;
      return `<p class="small pair-step">まずスーパージャイアントの親を育てましょう。${p ? `この卵から生まれる確率は${pairPercent(p)}です。` : 'ジャイアントを受け継いだ子を次の親にします。'}</p>`;
    }
    const m = asAdult(mom), d = asAdult(dad), line = childGiantLine(m, d);
    const bothLarge = largeGiantParent(m) && largeGiantParent(d);
    const free = target ? Planner.ordinaryChance(mom, dad, S.secretDex) : 1;
    return `<p class="small giant-line">子の大型化 ${line} / ${YOKOZUNA.lineSteps}段階</p>
      ${free < 1 ? `<p class="small pair-step">${free ? 'ほかの隠しモルフで生まれた子は、この目標を達成できません。' : '必ずほかの隠しモルフで生まれるため、この子は目標を達成できません。'}</p>` : ''}
      ${target && free && line === YOKOZUNA.lineSteps ? '<p class="small">ふ化後はアダルトまで育てて、卵を除いた体重が150gをこえるか見守りましょう。</p>'
        : !bothLarge ? '<p class="muted small">大型化は進みません。体重の欄に「体格の大きい親候補」と出る子を育て、次の親にしましょう。</p>' : ''}`;
  }
  function yokozunaPairAdvice(search, moms, dads, now) {
    const row = search.direct[0] || search.advice[0];
    const contender = moms.concat(dads).find(g => !g.secretMorph && giantLineOf(g) === YOKOZUNA.lineSteps &&
      weightOf({ ...g, growth: GROWTH.max, hunger: 100, cond: 100 }, false) > YOKOZUNA.threshold);
    const card = row => {
      const mom = moms[row.m], dad = dads[row.d];
      return `<div class="pair-card pair-advice-card">${pairParentHTML(mom)}${pairParentHTML(dad)}${pairRelation(mom, dad)}
        ${giantLineForecast(mom, dad, true)}${chooseButton(mom, dad)}${pairStartHTML(mom, dad, now)}</div>`;
    };
    const pending = search.waiting[0];
    return `<section class="pair-advice"><h4>目標に近づくおすすめペア</h4>
      ${contender ? `<p class="small pair-next">${pairName(contender)}はすでに大型化5段階。ふだんのお世話を続け、卵を除いた体重（いま${weightOf(contender, false)}g）を見守りましょう。</p>` : ''}
      ${search.conflict ? '<p class="small">必ずほかの隠しモルフになるペアをおすすめから外しました。</p>' : ''}
      ${row ? card(row) : pending ? '' : '<p class="notice">スーパージャイアントのメスとオスをそろえましょう。</p>'}
      ${pending ? `<details class="pair-wait" ${row ? '' : 'open'}><summary>成長・お世話待ち　子の大型化 ${pending.line} / ${YOKOZUNA.lineSteps}段階</summary>${card(pending)}</details>` : ''}
      ${!search.direct.length && !pending ? (search.conflict && !row
        ? '<p class="small">別のスーパージャイアントをおむかえしてから試しましょう。</p>' + pairShop
        : pairLink('スーパージャイアント')) : ''}</section>`;
  }
  function phoenixMissing() {
    return PHOENIX.requires.filter(id => !S.secretDex[id]);
  }
  function phoenixPrerequisites(moms, dads) {
    const missing = phoenixMissing();
    if (missing.length) return `<p class="notice">先に ${missing.map(id => secretGoalName(G.secretMorph(id))).join('・')} を発見しましょう。</p>${pairLink(missing[0])}`;
    const blood = moms.concat(dads).reduce((n, g) => n | G.phoenixLine(g), 0);
    if (G.phoenixKinds(blood) >= 2) return '';
    const add = Object.keys(G.PHOENIX_SOURCES).filter(id => !(blood & G.PHOENIX_SOURCES[id]));
    return `<p class="notice">${blood ? `いまいる子の血統は${phoenixLineText(blood)}だけです。下のどれかを加えましょう。` : '血統①・②・③から異なる2種類をそろえましょう。'}</p>${add.map(pairLink).join('')}`;
  }
  function phoenixPairHTML(mom, dad) {
    const blood = G.phoenixLine(mom) | G.phoenixLine(dad), gen = G.childGeneration(mom, dad);
    const line = phoenixLineText(blood), missing = phoenixMissing();
    const p = G.phoenixChance(gen, blood, S.secretDex);
    const remain = PHOENIX.generation - gen;
    const next = missing.length ? `先に ${missing.map(id => secretGoalName(G.secretMorph(id))).join('・')} を発見しましょう。`
      : G.phoenixKinds(blood) < 2 ? 'この子に別の血統を持つお相手を組み合わせましょう。'
      : `あと${remain}世代。血統を受け継いだ子を次の親にして、第${PHOENIX.generation}世代を目指しましょう。`;
    return `<p class="small lineage-note">子は第${gen}世代${line ? ` ・ 血統 ${line}` : ''}</p>${p
      ? `<div class="pair-chance"><span>${esc(secretGoalName(PHOENIX))}の予想</span><b>卵1こあたり ${pairPercent(p)}</b></div>`
      : `<p class="small pair-step">今回の卵では0%。${next}</p>`}`;
  }

  function openPairPlanner(mode) {
    const now = Date.now(), g = selected();
    const first = sex => S.geckos.find(x => x.sex === sex && !pairBlock(x, now)) || S.geckos.find(x => x.sex === sex);
    pairPlan = { mode: mode === 'target' ? 'target' : 'parents', mom: (g && g.sex === 'F' ? g : first('F'))?.id || '', dad: (g && g.sex === 'M' ? g : first('M'))?.id || '', target: 'スーパーマックスノー', limit: PAIR_PAGE, fromTarget: false };
    renderPairPlanner();
  }
  function morePairs(field) {
    pairPlan.showWaiting = $('.pair-wait')?.open;
    pairPlan.showRare = $('.pair-rare')?.open;
    pairPlan[field] = (pairPlan[field] || PAIR_PAGE) + PAIR_PAGE;
    renderPairPlanner($('#sheetBody').scrollTop);
  }
  function renderPairPlanner(resumeScroll = 0) {
    const focusId = ['pairPlanMom', 'pairPlanDad', 'pairPlanTarget'].includes(document.activeElement?.id) ? document.activeElement.id : '';
    const now = Date.now(), moms = S.geckos.filter(g => g.sex === 'F'), dads = S.geckos.filter(g => g.sex === 'M');
    const tabs = `<div class="seg pair-tabs" role="tablist" aria-label="ペアの探し方">${[['parents', '親からえらぶ'], ['target', '生まれる子から探す']].map(([mode, label]) => `<button role="tab" aria-selected="${pairPlan.mode === mode}" class="${pairPlan.mode === mode ? 'on' : ''}" data-action="pairPlanMode" data-mode="${mode}">${label}</button>`).join('')}</div>`;
    const saveGoalButton = '<button class="act primary wide" data-action="goalSave">この目標を保存する</button>';
    const help = `<details class="pair-help"><summary>ペアリングの進め方</summary><ol class="small"><li>アダルトのオスとメスをえらびます。ごはんと、おやすみの状態も確認しよう。</li><li>生まれる子の予想を見て、組み合わせを決めます。</li><li>ペアリングのあと、メスが卵を産むのを待ちます。卵にしるしをつけて、インキュベーターへ移そう。</li></ol><p class="small">空きケースは${Math.max(0, S.cases - S.geckos.length)}こ。ふ化した子は1匹ずつ別のケースで育てます。</p></details>`;
    const entry = breedingTarget(pairPlan.target) || G.DEX[0];
    let body = '', pendingSearch = null;
    if (pairPlan.mode === 'parents') {
      const options = (list, id) => `<option value="">えらんでください</option>${list.map(g => `<option value="${esc(g.id)}" ${g.id === id ? 'selected' : ''}>${esc(pairOptionLabel(g.name + ' ・ ' + nameOf(g) + (pairBlock(g, now) ? '（いまは組めません）' : '')))}</option>`).join('')}`;
      const mom = moms.find(g => g.id === pairPlan.mom), dad = dads.find(g => g.id === pairPlan.dad);
      let targetForecast = '';
      if (mom && dad && pairPlan.fromTarget && entry.id === PHOENIX.id) {
        targetForecast = phoenixPairHTML(mom, dad);
      } else if (mom && dad && pairPlan.fromTarget && entry.id !== YOKOZUNA.id) {
        const { p } = G.targetChance(mom, dad, entry.id, S.secretDex);
        targetForecast = targetDetails(entry, mom, dad, p, S.geckos, false);
      }

      body = `<p class="small">① 親をえらぶ → ② 予想を見る → ③ ペアリング</p>${pairPlan.fromTarget ? `<p class="small">目標：${esc(entry.name)}</p>${saveGoalButton}` : ''}<div class="pair-fields"><label for="pairPlanMom">♀ おかあさん<select id="pairPlanMom">${options(moms, pairPlan.mom)}</select></label><label for="pairPlanDad">♂ おとうさん<select id="pairPlanDad">${options(dads, pairPlan.dad)}</select></label></div>
        ${mom && dad ? `<div class="pair-card">${pairParentHTML(mom)}${pairParentHTML(dad)}${pairRelation(mom, dad)}${targetForecast}${giantLineForecast(mom, dad, pairPlan.fromTarget && entry.id === YOKOZUNA.id)}${pairForecastHTML(mom, dad)}${pairStartHTML(mom, dad, now)}</div>` : '<p class="notice">オスとメスを1匹ずつえらぶと、子の予想が見られます。</p>'}`;
    } else {
      const compareNames = (a, b) => a.name.localeCompare(b.name, 'ja');
      moms.sort(compareNames); dads.sort(compareNames);
      const search = pairSearch(entry, moms, dads);
      const results = () => pairSearchHTML(entry, search, moms, dads);
      if (search.advance) pendingSearch = { advance: search.advance, results };
      const targets = G.dexComplete(S.dex) ? G.DEX.concat(G.SECRET_MORPHS) : G.DEX;
      const targetOptions = targets.map(d => {
        const name = d.slot ? secretGoalName(d) : d.name;
        return `<option value="${esc(d.id)}" ${d.id === entry.id ? 'selected' : ''}>${esc(pairOptionLabel(name))}</option>`;
      }).join('');
      body = `<label class="pair-target" for="pairPlanTarget">生まれてほしいモルフ<select id="pairPlanTarget">${targetOptions}</select></label>
        ${entry.slot ? `<div class="pair-help small">${secretConditions(entry)}</div>` : `<p class="small">${esc(entry.hint)}</p>`}${saveGoalButton}
        <div class="pair-results" id="pairResults">${pendingSearch ? '<p class="muted small" role="status">組み合わせを探しています…</p>' : results()}</div>
        <p class="muted small">確率は卵1こごと。色や模様が関わるときは「目安」です。同じ見込みなら、親子や同じ親を持つ組を後にします。別のモルフの特徴も一緒に出ることがあります。</p>`;
    }
    openSheet(`<div class="pair-plan"><h3 class="sheet-title">ペアリング</h3>${tabs}${!moms.length || !dads.length ? `<p class="notice">${!moms.length ? 'メス' : 'オス'}がまだいません。ショップでおむかえすると、組み合わせを探せます。</p>` : ''}${body}<button class="act wide" data-action="breedingGoals">保存した繁殖の目標</button>${help}<button class="act" data-action="closeSheet">とじる</button></div>`, { focus: !focusId });
    if (focusId) document.getElementById(focusId)?.focus({ preventScroll: true });
    if (resumeScroll && !pendingSearch) $('#sheetBody').scrollTop = resumeScroll;
    if (pendingSearch) {
      const el = $('#pairResults');
      function step() {
        // 目標やタブの切り替え、シートを閉じる操作で古い検索を止める。
        if (!el.isConnected) return;
        if (!pendingSearch.advance()) { setTimeout(step, 0); return; }
        el.innerHTML = pendingSearch.results();
        if (resumeScroll) $('#sheetBody').scrollTop = resumeScroll;
      }
      setTimeout(step, 0);
    }
  }
  document.addEventListener('change', ev => {
    const field = { pairPlanMom: 'mom', pairPlanDad: 'dad', pairPlanTarget: 'target' }[ev.target.id];
    if (!field) return;
    if (field === 'target' && !breedingTarget(ev.target.value)) return;
    const id = ev.target.id;
    pairPlan.waitLimit = PAIR_PAGE; pairPlan.showWaiting = pairPlan.showRare = false;
    pairPlan[field] = ev.target.value; pairPlan.limit = PAIR_PAGE;
    renderPairPlanner();
    const el = document.getElementById(id); if (el) el.focus({ preventScroll: true });
  });

  // ---------- ヒーター（ケースごと）
  const HEAT_MIN = 28, HEAT_MAX = 36;
  const heatOf = g => g.heat || 32;
  function coolTemp() {
    const base = { spring: 25, summer: 27, autumn: 25, winter: 22 }[seasonNow()];
    return base - (isNight() ? 2 : 0);
  }
  function heatInfo(t) {
    if (t <= 29) return { cls: 'info', label: '寒い', growth: 0.55, text: '寒すぎます。消化がゆっくりで、成長がかなり遅くなります' };
    if (t === 30) return { cls: 'info', label: '少し寒い', growth: 0.8, text: '少し寒いみたい。成長がやや遅くなります' };
    if (t <= 33) return { cls: 'good', label: 'ちょうどいい', growth: 1.15, text: 'ちょうどいい温度。よく消化して、成長が少し早くなります' };
    if (t === 34) return { cls: 'warn', label: '少し暑い', growth: 0.8, text: '少し暑いみたい。涼しい側にいることが多く、食欲が落ちぎみです' };
    return { cls: 'warn', label: '暑い', growth: 0.55, text: '暑すぎます。隠れ家にこもりがちで、成長がかなり遅くなります' };
  }
  function heaterSheet() {
    const g = selected();
    if (!g) return;
    const t = heatOf(g), info = heatInfo(t);
    openSheet(`<h3 class="sheet-title">ヒーターの温度</h3>
      <p class="muted small">ケースの右側をパネルヒーターで温めて、暖かい側と涼しい側を作っています。レオパは自分で居心地のいい場所へ移動します。暖かい側は 31〜33℃ がおすすめです。</p>
      <div class="heat-ctl">
        <button class="act" data-action="heatDown" ${t <= HEAT_MIN ? 'disabled' : ''} aria-label="温度を下げる">−</button>
        <div class="heat-val"><small class="muted">暖かい側</small><b>${t}℃</b><span class="pill ${info.cls}">${info.label}</span></div>
        <button class="act" data-action="heatUp" ${t >= HEAT_MAX ? 'disabled' : ''} aria-label="温度を上げる">＋</button>
      </div>
      <p class="small">${info.text}</p>
      <p class="muted small">涼しい側は部屋の温度（いまは ${coolTemp()}℃）。季節と時間帯で変わります。</p>
      <h4 class="h4">湿度 ${humidOf(g)}%</h4>
      <p class="muted small">ケースの湿度は 40〜60% くらいが目安。ウェットシェルター（+20%）や水入れ（+8%）で保ちます。かわいていると、脱皮の皮がのこりやすくなります。</p>
      <button class="act primary" data-action="closeSheet">とじる</button>`);
    learn('humid');
  }

  function statusOf(g, now) {
    if (pairScene && (g.id === pairScene.mom || g.id === pairScene.dad)) return { cls: 'pink', text: 'ペアリング中' };
    if (g.gravid) return { cls: 'pink', text: !canLayClutch() ? '抱卵中・インキュベーター満杯' : `抱卵中 あと${fmtLeft(g.gravid.layAt - now)}` };
    if (g.shedUntil) return { cls: 'info', text: '脱皮中' };
    if (g.sick) return { cls: 'warn', text: '体調がわるい' };
    if (g.stuckShed) return { cls: 'warn', text: '皮がのこっている' };
    if (g.left && g.left.length) return { cls: 'warn', text: '食べ残しがある' };
    if (waterDirty(g, now)) return { cls: 'warn', text: '水をかえてほしい' };
    if (heatOf(g) <= 30) return { cls: 'info', text: 'ちょっと寒そう' };
    if (heatOf(g) >= 34) return { cls: 'warn', text: 'ちょっと暑そう' };
    if (g.hunger < 25) return { cls: 'warn', text: 'おなかぺこぺこ' };
    if (g.clean < 35 || g.poop >= 2) return { cls: 'warn', text: 'おそうじしてほしい' };
    if (g.restUntil > now) return { cls: 'muted', text: 'ひとやすみ中' };
    if (g.hunger >= 60 && g.clean >= 60) return { cls: 'good', text: 'ごきげん' };
    return { cls: 'muted', text: 'のんびり' };
  }
  function needsCare(g) { const now = Date.now(); return g.hunger < 25 || g.poop > 0 || g.clean < 35 || !!g.shedUntil || !!g.stuckShed || !!g.sick || (g.left && g.left.length > 0) || waterDirty(g, now); }

  function nextReadyEgg() {
    const now = Date.now();
    return S.eggs.reduce((first, e) => e.hatchAt <= now && (!first || e.hatchAt < first.hatchAt) ? e : first, null);
  }
  function nextHatchButton(naming) {
    if (S.geckos.length >= S.cases || !nextReadyEgg()) return '';
    return `<button type="button" class="act" data-action="${naming ? 'hatchChoice' : 'hatchNext'}" data-choice="next">次の卵へ</button>`;
  }
  function hatchNext() {
    const egg = nextReadyEgg();
    if (!egg || S.geckos.length >= S.cases) { closeSheet(); switchView('eggs'); return; }
    closeSheet(); switchView('eggs'); hatch(egg.id);
  }
  function hatch(id) {
    settleSitter();
    const e = S.eggs.find(x => x.id === id);
    if (!e || Date.now() < e.hatchAt) return;
    if (S.geckos.length >= S.cases) {
      toast('ケースがいっぱいです。ショップでケースを増やすか、里親に出してね');
      return;
    }
    S.eggs = S.eggs.filter(x => x !== e);
    const g = newGecko({ name: unusedName(e), sex: e.sex, genes: e.genes, tang: e.tang, poly: e.poly, growth: 0, hunger: 60, gen: e.gen, hatched: true });
    const giantLine = giantLineOf(e);
    if (giantLine) g.giantLine = giantLine;
    const blood = G.phoenixLine(e) | G.phoenixLine(e.pmom) | G.phoenixLine(e.pdad);
    if (blood) g.phoenixLine = blood;
    // 架空モルフの判定はふ化時だけ。通常図鑑が完成した次の卵から、保存された両親と子の特徴を使う。
    let secret;
    if (G.dexComplete(S.dex)) {
      const chance = G.phoenixChance(g.gen, blood, S.secretDex);
      secret = chance && G.phoenixEggRoll(e) < chance ? PHOENIX : G.secretBirth(g, e.pmom, e.pdad);
    }
    if (secret) g.secretMorph = secret.id;
    // 片親だけの写しも残す。名前しかない親は同名の個体と結び付けない。
    g.parents = { mom: e.pmom || (e.mom ? { name: e.mom, sex: 'F' } : null), dad: e.pdad || (e.dad ? { name: e.dad, sex: 'M' } : null) };
    S.geckos.push(g);
    S.stats.hatched++;
    const reachedSecretGoal = recordGoalBirth(g);
    S.coins += 5;
    const fresh = register(g);
    memo(g, `${e.mom} × ${e.dad} の子として、${e.temp}℃の卵から生まれた`, true);
    if (secret) saveNow(); else save();
    renderView();
    const morph = nameOf(g);
    const phoenix = secret?.id === PHOENIX.id;
    const hets = G.hets(g.genes);
    const reveal = () => {
      sfx(phoenix ? 'phoenixHatch' : secret ? 'secretHatch' : 'hatch');
      if (reachedSecretGoal) toast(`繁殖の目標「${morph}」を達成！`);
      openSheet(`<div class="reveal${secret ? ' secret-reveal' : ''}${phoenix ? ' phoenix-reveal' : ''}">
        <div class="reveal-art"${secretArtAttr(g.secretMorph)}>${portrait(g, 'baby', morph)}</div>
        ${fresh.length ? `<span class="pill new">${secret ? '図鑑に新しく登録' : `図鑑に新しく登録：${fresh.map(esc).join('・')}`}</span>` : ''}
        <p class="eyebrow">うまれました！</p>
        <h3 class="morph big">${esc(morph)}</h3>
        <p class="muted">${g.sex === 'M' ? '♂ オス' : '♀ メス'} ・ ${esc(e.mom)} × ${esc(e.dad)} の子${!secret && hets.length ? ' ・ ' + hets.map(h => 'het ' + h).join(' / ') : ''}</p>
        ${secret ? `<p class="secret-hint">${esc(secret.hint)}</p>` : traitTable(g, true)}
        <form id="renameForm" data-id="${g.id}" data-goto="1" data-hatched="1" class="rename">
          <label for="renameInput">なまえ</label>
          <input id="renameInput" value="${esc(g.name)}" data-auto-name="${esc(g.name)}" maxlength="10" autocomplete="off">
          <div class="rename-actions"><button class="act primary" type="submit">おむかえする</button><button class="act" type="button" data-action="suggestName" data-id="${g.id}">おまかせ</button></div>
          <div class="actions hatch-choices">
            <button type="button" class="act" data-action="hatchChoice" data-choice="compare">${compareLabel(g)}</button>
            ${nextHatchButton(true)}
          </div>
        </form></div>`);
    };
    // 3D で、卵がカタカタ → ひび → 殻が割れて、ベビーが顔を出す
    if (L3.supported && L3.hatchScene) {
      openSheet(`<div class="hatch3d" id="hatch3d"></div><p class="muted hatch-say" id="hatchSay">カタカタ……</p><p class="muted small">画面をタップすると、とばせます</p>`);
      let done = false;
      const say = t => { const el = $('#hatchSay'); if (el) el.textContent = t; };
      L3.hatchScene($('#hatch3d'), { ...lookOf(g), marked: e.marked, eggSeed: strHash(e.id) }, ev => {
        if (ev === 'crack' || ev === 'crack2') sfx('crack');
        if (ev === 'ignite') { sfx('phoenixCharge'); say('ひびの奥が光りはじめた……'); }
        if (ev === 'crack2') say('ピキッ……ひびが入った！');
        if (ev === 'open') say('パカッ！');
        if (ev === 'out') say('こんにちは！');
        if (ev === 'wingbeat') { sfx('phoenixWings'); say('炎の羽が広がった！'); }
        if (ev === 'flight') { sfx('phoenixRise'); say('不死鳥が飛び立った！'); }
        if (ev === 'done' && !done) { done = true; reveal(); }
      });
      return;
    }
    // 卵がカタカタ → パカッ → 誕生
    openSheet(`<div class="hatching${phoenix ? ' phoenix-fallback' : ''}"><div class="hatch-egg">${A.egg(e.marked, undefined, true)}</div><p class="muted">カタカタ……</p></div>`);
    const hatching = $('#sheetBody .hatching');
    setTimeout(() => { if (hatching.isConnected) sfx(phoenix ? 'phoenixCharge' : 'crack'); }, 500);
    setTimeout(() => { if (hatching.isConnected) sfx(phoenix ? 'phoenixWings' : 'crack'); }, 1050);
    setTimeout(() => { if (hatching.isConnected) reveal(); }, phoenix ? 2150 : 1600);
  }

  // ---------- 操作
  const ACTIONS = {
    tab(t) { if (editing) setEditing(null); switchView(t.dataset.view); },
    select(t) { resetCarePosition(); if (editing) setEditing(null); S.selected = t.dataset.id; tipIndex = (tipIndex + 1) % TIPS.length; renderView(); },
    closeSheet() { closeSheet(); },

    feedMenu() {
      if (pairScene) return;
      const g = selected();
      if (!g) return;
      if (tank && tank.handling && tank.handling()) { toast('手からおろしてから、ごはんにしよう'); return; }
      const full = g.hunger + pendingHunger() >= 90;
      const tw = S.feedMode === 'tw';
      openSheet(`<h3 class="sheet-title">ごはんをあげる</h3>
        <div class="seg two" role="radiogroup" aria-label="あげかた">
          <button role="radio" aria-checked="${!tw}" class="${tw ? '' : 'on'}" data-action="feedMode" data-m="drop"><b>ケースに入れる</b><small>自分でつかまえる</small></button>
          <button role="radio" aria-checked="${tw}" class="${tw ? 'on' : ''}" data-action="feedMode" data-m="tw"><b>ピンセットで</b><small>目の前でゆらしてあげる</small></button>
        </div>
        ${full ? `<p class="notice">${esc(g.name)}はおなかいっぱいみたい。また少したってから。</p>` : ''}
        ${g.shedUntil && shedProgress(g, Date.now()) < 0.6 ? '<p class="notice">脱皮の前で白っぽいときは、食欲が落ちて食べないことがあります。</p>' : ''}
        <button class="row dust-row${S.dust && S.calc > 0 ? ' on' : ''}" data-action="dustToggle" role="switch" aria-checked="${!!S.dust}">
          <span class="row-main"><b>カルシウムをまぶす</b><small>${S.calc > 0 ? `のこり ${S.calc}回 ・ 骨を強くするために、ごはんに粉をまぶします` : 'カルシウムがありません。ショップの「ごはん」で買えます'}</small></span>
          <span class="switch" aria-hidden="true"><i></i></span>
        </button>
        ${!tw ? '<p class="muted small">まとめて入れる数は、おなか・ケースにあるごはん・のこりの数に合わせます。食べるか心配なときは、1つずつ様子をみよう。</p>' : ''}
        <div class="list">${Object.entries(FOODS).map(([k, F]) => tw ? `
          <button class="row" data-action="feed" data-kind="${k}" ${full || !S.food[k] ? 'disabled' : ''}>
            <span class="row-art">${A.food(k)}</span>
            <span class="row-main"><b>${F.name}${tooBig(k, g) ? ' <span class="tag warn">まだ大きい</span>' : ''}</b><small>${F.desc}</small></span>
            <span class="row-side">のこり ${S.food[k] || 0}</span>
          </button>` : (() => {
            const limit = bulkFeedLimit(g, k), unit = F.unit || '匹';
            return `<div class="row static feed-row">
              <span class="row-art">${A.food(k)}</span>
              <span class="row-main"><b>${F.name}${tooBig(k, g) ? ' <span class="tag warn">まだ大きい</span>' : ''}</b><small>のこり ${S.food[k] || 0}${unit} ・ ${F.desc}</small></span>
              <div class="feed-buttons">
                <button class="act ghost" data-action="feed" data-kind="${k}" ${full || !S.food[k] ? 'disabled' : ''}>1${unit}</button>
                <button class="act primary" data-action="feed" data-kind="${k}" data-bulk="1" ${limit < 2 ? 'disabled' : ''}>${limit > 0 ? `まとめて ${limit}${unit}` : 'まとめて入れる'}</button>
              </div>
              ${!full && S.food[k] > 0 && limit === 0 ? '<small class="feed-caution">1つずつ様子をみよう</small>' : ''}
            </div>`;
          })()).join('')}</div>
        <p class="muted small">${{ baby: 'ベビーは毎日', young: 'ヤングは1〜2日に1回', adult: 'おとなは2〜3日に1回' }[stageOf(g)]}が目安。えさは目と目の間の幅より小さいものを選ぼう。なくなったらショップで買えます。</p>
        <p class="muted small">いまは${speedX()}倍速。おなか90→30まで約${fmtLeft(60 / (HUNGER_RATE[stageOf(g)] * Math.sqrt(speedX())) * HOUR)}です。おなかを見て、空になりきる前にごはんをあげよう。</p>`);
    },
    dustToggle() { settleSitter(); S.dust = !S.dust; if (S.dust && S.calc <= 0) toast('カルシウムがありません。ショップで買えます'); save(); ACTIONS.feedMenu(); },
    feedMode(t) { S.feedMode = t.dataset.m; save(); ACTIONS.feedMenu(); },
    feed(t) {
      settleSitter();
      const g = selected();
      const k = t.dataset.kind;
      if (!g || !S.food[k]) return;
      if (g.hunger + pendingHunger() >= 90) { toast('おなかいっぱいみたい'); return; }
      const bulk = t.dataset.bulk === '1' && S.feedMode !== 'tw';
      const count = bulk ? bulkFeedLimit(g, k) : 1;
      if (!count) { toast('このごはんは、1つずつ様子をみよう'); ACTIONS.feedMenu(); return; }
      closeSheet();
      for (let i = 0; i < count; i++) {
        S.food[k]--;
        // 練り餌にはもともとカルシウムが入っているので、まぶさない
        const dust = !!S.dust && S.calc > 0 && k !== 'paste';
        if (dust) S.calc--;
        // 食べないことがある：ベビーに大きすぎるえさ／脱皮の前
        const sp = g.shedUntil ? shedProgress(g, Date.now()) : -1;
        // 練り餌は、においになれるまで食べないことがある（ピンセットで目の前にゆらすと食べてくれる）
        const pasteNo = k === 'paste' && !(g.pasteOk > 0) && S.feedMode !== 'tw' && Math.random() < 0.6;
        const refuse = tooBig(k, g) ? 'size' : sp >= 0 && sp < 0.6 && Math.random() < 0.5 ? 'appetite' : pasteNo ? 'paste' : '';
        if (refuse) {
          g.left = (g.left || []).concat(k);
          learn(refuse === 'paste' ? 'paste' : refuse);
          if (tank) { tank.setLeftovers(g.left); }
          toast(refuse === 'size' ? `${FOODS[k].name}は大きすぎて食べられないみたい。えさは目と目の間の幅より小さいものを。食べ残しはタップして取り出そう`
            : refuse === 'paste' ? `${g.name}は練り餌のにおいに、まだなれていないみたい。ピンセットで目の前にゆらすと、食べてくれることがあるよ`
            : `${g.name}は脱皮の前で、食欲がないみたい。食べ残しはタップして取り出そう`);
          renderView(); save();
          return;
        }
        if (tank && S.feedMode === 'tw') {
          tank.startTweezers(k, { dust });
          if (!S.twHint) { S.twHint = true; toast('画面を指でこすると、ピンセットのエサがゆれます。ゆらして気づかせよう'); }
        } else if (tank) tank.spawnFood(k, { dust });
        else applyEat(g, k, dust);
      }
      if (bulk) toast(`${FOODS[k].name}を${count}${FOODS[k].unit || '匹'}、ケースに入れました`);
      save();
    },
    poop() {
      const g = selected();
      if (!g || g.poop <= 0) return;
      g.poop--;
      g.clean = clamp(g.clean + 15);
      S.coins += 1;
      daily('cleaned');
      sfx('tap');
      toast('フンをひろいました');
      renderView();
      save();
    },
    clean() {
      const g = selected();
      if (!g) return;
      const now = Date.now(), left = (g.left || []).length, dirty = waterDirty(g, now);
      openSheet(`<h3 class="sheet-title">${ic('clean')}おそうじ</h3>
        <div class="list">
          <button class="row" data-action="cleanCase"><span class="row-main"><b>フンをひろって、ケースをふく</b><small>${g.poop ? `フンが ${g.poop}こ あります` : g.clean >= 95 ? 'もうピカピカです' : 'よごれをふきとります'}</small></span></button>
          <button class="row" data-action="cleanWater" ${hasDish(g) ? '' : 'disabled'}><span class="row-main"><b>水をかえる</b><small>${!hasDish(g) ? '水入れがありません。「もようがえ」で置いてあげよう' : dirty ? '水がよごれてきました' : 'まだきれい。水は毎日とりかえよう'}</small></span></button>
          <button class="row" data-action="cleanLeft" ${left ? '' : 'disabled'}><span class="row-main"><b>食べ残しをとる</b><small>${left ? `えさが ${left}ひき 残っています` : '食べ残しはありません'}</small></span></button>
        </div>`);
    },
    cleanWater() {
      const g = selected();
      if (!g || !hasDish(g)) return;
      const was = waterDirty(g, Date.now());
      g.waterAt = Date.now();
      learn('water');
      if (was) S.coins += 1;
      daily('cleaned');
      closeSheet();
      toast('きれいな水にとりかえました。水入れの水は毎日かえよう');
      renderView(); save();
    },
    cleanLeft() {
      const g = selected();
      if (!g || !(g.left || []).length) return;
      const n = g.left.length;
      g.left = [];
      learn('leftover');
      closeSheet();
      tutAdvance('cleaned');
      toast(`食べ残しを${n}ひき取り出しました。コオロギは、寝ているレオパをかじることがあるよ`);
      renderView(); save();
    },
    cleanCase() {
      const g = selected();
      if (!g) return;
      closeSheet();
      if (g.poop === 0 && g.clean >= 95) {
        // 初回はきれいなことを確認するだけでも進める。実績やコインは増やさない。
        if (tutStep() === 1) { tutAdvance('cleaned'); renderView(); save(); }
        toast('もうピカピカです'); return;
      }
      if (g.clean < 70 || g.poop > 0) S.coins += 2;
      g.clean = 100;
      g.poop = 0;
      daily('cleaned');
      toast('ケースをきれいにしました');
      renderView();
      save();
    },
    handle() {
      if (pairScene) return;
      const g = selected();
      if (!g) return;
      if (!tank || !tank.startHandling) { careCheck(g, () => handleReward(g)); return; }
      if (tank.handling()) { tank.handCmd('down'); return; }
      careCheck(g, () => {
        if (!tank || tank.handling()) return;
        if (tank.startHandling(g.tame) === false) { toast('手を置く場所が足りないみたい。家具の少ない場所で試そう'); return; }
        showHandBar(true);
        handSession = { id: g.id, strokes: 0 };
      });
    },
    careWait() {
      const g = careForce && S.geckos.find(x => x.id === careForce.id);
      careForce = null;
      closeSheet();
      if (g) toast(`${g.name}も安心しているみたい`);
    },
    careForce() {
      const c = careForce;
      careForce = null;
      closeSheet();
      const g = c && S.geckos.find(x => x.id === c.id);
      if (!g) return;
      const d = CARE_RULES[c.key].tame;
      g.tame = clamp(g.tame - d);
      if (c.key === 'newcomer') g.newOk = true;
      toast(`${g.name}は少しいやがっているみたい（なれ度 -${d}）`);
      save();
      if (c.fn) c.fn();
    },
    usageTerms() {
      openSheet(`<h3 class="sheet-title">利用条件</h3>
        <h4 class="h3">独自のコード・素材について</h4><p class="small">「レオパといっしょ」独自のコード・画像・3Dモデルなどの素材ファイルを、制作者の許可なく転載・再配布・別作品へ流用することを禁止します。公開ページやリポジトリで閲覧できることは、再利用の許可を意味しません。</p>
        <h4 class="h3">ゲームを遊ぶための保存について</h4><p class="small">ゲームを遊ぶために必要なファイルの読み込み・端末への保存や、セーブデータの控えの作成は、この禁止の対象ではありません。</p>
        <h4 class="h3">外部素材・法令で認められる利用について</h4><p class="small">外部のコード・素材には、それぞれのライセンスが適用されます。CC0・MIT・CC BY 4.0などで認められる利用を、この利用条件で制限するものではありません。法令で認められる利用も、この禁止の対象ではありません。外部素材の提供元とライセンスは「素材のクレジット」で確認できます。</p>
        <div class="actions"><button class="act" data-action="credits">素材のクレジット</button><button class="act primary" data-action="closeSheet">とじる</button></div>`);
    },
    credits() {
      openSheet(`<h3 class="sheet-title">素材のクレジット</h3>
        <ul class="credits">
          <li>お世話ボタンのアイコン：<a href="https://phosphoricons.com" target="_blank" rel="noopener">Phosphor Icons</a>（MIT ライセンス）</li>
          <li>手のモデル："Hand Topology (CC0)" by <a href="https://sketchfab.com/nanoglyph" target="_blank" rel="noopener">Nanoglyph</a>（<a href="https://sketchfab.com/3d-models/hand-topology-cc0-acdc0137ee6246ffbdebb88b69c6fff7" target="_blank" rel="noopener">Sketchfab</a>）／ <a href="http://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>。軽くするために形を簡単にしています</li>
          <li>家具・植物：Quaternius「Stylized Nature MegaKit」（CC0）</li>
          <li>恐竜フィギュア：Quaternius「Animated Dinosaur Pack」（CC0）</li>
          <li>流木・岩・植物・置物など：Poly Haven（CC0）</li>
          <li>新しいケージ5種に合わせた家具25点：<a href="https://polyhaven.com/models" target="_blank" rel="noopener">Poly Haven</a>（<a href="https://creativecommons.org/publicdomain/zero/1.0/" target="_blank" rel="noopener">CC0</a>）。配布モデルを飼育用品に合わせて加工・軽量化。<a href="assets/licenses/themed-furniture.json" target="_blank" rel="noopener">各素材の作者・出典</a></li>
          <li>月の地球儀の月の画像：NASA Scientific Visualization Studio（パブリックドメイン）</li>
          <li>おかしの飾り：Kenney「Food Kit」（CC0）</li>
          <li>追加の植物・橋・石・置物：<a href="https://kenney.nl/assets/nature-kit" target="_blank" rel="noopener">Kenney「Nature Kit 2.1」</a>（<a href="https://creativecommons.org/publicdomain/zero/1.0/" target="_blank" rel="noopener">CC0</a>）。大きさと高さを調整</li>
          <li>レオパ・ウェットシェルター・水入れ・ピンセット：Meshy AI で作成</li>
          <li>岩ウェットシェルター：ユーザー作成・生成の提供モデル。スマホ向けに形を軽量化し、3色に調整</li>
          <li>和の石庭・雨の温室・珊瑚の海辺・レンガのロフト・白樺の森の背景・床・枠、初日の出の和庭園の背景と追加ケージの背景・床は、ユーザーの依頼によりOpenAIの画像生成で作成。<a href="assets/licenses/generated-cages.json" target="_blank" rel="noopener">画像の一覧</a></li>
          <li>品評会の1位トロフィー3種類・追加の記念品3種類：ユーザーの依頼によりOpenAIの画像生成で作成</li>
          <li>3D表示：three.js（MIT License）</li>
          <li>セーブの圧縮：fflate 0.8.2（MIT License、© 2023 Arjun Barrett）</li>
        </ul>
        <button class="act" data-action="closeSheet">とじる</button>`);
    },
    handWalk() { if (tank) tank.handCmd('walk'); },
    handDown() { if (tank) tank.handCmd('down'); },
    soak() {
      const g = selected();
      if (!g || !g.stuckShed) return;
      g.stuckShed = 0;
      learn('stuck');
      S.coins += 1;
      toast('ぬるま湯で皮をふやかして、そっととりました。のこった皮は指先やしっぽをしめつけることがあるので、ウェットシェルターで湿度を保とう');
      renderView(); save();
    },
    clinic() {
      const g = selected();
      if (!g || !g.sick) return;
      if (S.coins < 10) { toast('コインが足りません（10コイン）'); return; }
      const k = SICK[g.sick.type];
      S.coins -= 10;
      g.sick = null;
      g.bad = {};
      learn('sick');
      memo(g, 'どうぶつ病院でみてもらって、元気になった');
      closeSheet();
      openSheet(`<p class="eyebrow">どうぶつ病院</p><h3 class="sheet-title">${esc(g.name)}、元気になったよ</h3>
        <p>先生より：「${k.why}。${k.fix}」</p>
        <p class="muted small">爬虫類をみてもらえる病院は多くありません。本物のレオパをおむかえする前に、近くの病院を探しておこう。</p>
        <button class="act primary" data-action="closeSheet">とじる</button>`);
      renderView(); save();
    },
    bodyCheck(t) {
      const g = selected();
      if (!g) return;
      const part = t.dataset.part, sk = g.sick && g.sick.type;
      const P = {
        eye: ['目', 'ぱっちり開いて、すんでいるかな。目やにや、皮がのこっていないか見よう', g.shedUntil && shedProgress(g, Date.now()) < 0.6 ? '脱皮の前なので、少しくもって見えます' : 'すんでいて、きれいです'],
        mouth: ['口', '口のまわりが赤くはれていないか、口をあけっぱなしにしていないか見よう', sk === 'mouth' ? '口のまわりが少し赤くなっています' : 'きれいです'],
        jaw: ['あご・足', 'あごがやわらかかったり、足がふらついたりしないか見よう（カルシウム不足のサイン）', sk === 'bone' ? 'あごが少しやわらかいみたい' : boneOf(g) < 40 ? '今は大丈夫。カルシウムをわすれずに' : 'しっかりしています'],
        toe: ['指・しっぽの先', '脱皮の皮がのこって、しめつけていないか見よう', g.stuckShed ? 'しっぽの先に皮がのこっています' : 'きれいにぬげています'],
        poop: ['フン', '茶色いかたまりと白い尿酸があれば元気なしるし。ゆるいときは体が冷えているかも', sk === 'tummy' ? '少しゆるいみたい' : 'いいフンです'],
      }[part];
      if (!P) return;
      openSheet(`<p class="eyebrow">からだチェック</p><h3 class="sheet-title">${P[0]}</h3><p class="small">見るところ：${P[1]}</p><p><b>${esc(g.name)}：</b>${P[2]}</p>
        <button class="act" data-action="closeSheet">とじる</button>`);
    },
    mist() {
      const g = selected();
      if (!g || !g.shedUntil) return;
      // しっとりさせると、すぐに脱ぎはじめる（脱ぎおわるまで2分半くらい）
      const now = Date.now(), peel = 150000;
      if (shedProgress(g, now) < 0.6) { g.shedDur = peel / 0.4; g.shedUntil = now + peel; }
      g.misted = true; g.mistAt = now;
      toast('しっとりして、脱ぎはじめました。そっと見守ってね');
      renderView();
      save();
    },
    rename() {
      const g = selected();
      if (!g) return;
      openSheet(`<h3 class="sheet-title">なまえをかえる</h3>
        <form id="renameForm" data-id="${g.id}" class="rename">
          <label for="renameInput">なまえ（10文字まで）</label>
          <input id="renameInput" value="${esc(g.name)}" maxlength="10" autocomplete="off">
          <div class="rename-actions"><button class="act primary" type="submit">決定</button><button class="act" type="button" data-action="suggestName" data-id="${g.id}">おまかせ</button></div>
        </form>`);
    },
    suggestName(t) {
      const g = S.geckos.find(x => x.id === t.dataset.id), form = $('#renameForm'), input = $('#renameInput');
      if (!g || !form || form.dataset.id !== g.id || !input) return;
      input.value = unusedName(g, input);
      input.dataset.autoName = input.value;
      input.focus();
    },
    sitterMenu, sitterReport,
    sitterShop() { closeSheet(); S.shopTab = 'food'; switchView('shop'); },
    sitterBuy(t) {
      if (!sitterQuote || Number(t.dataset.quote) !== sitterQuote) return;
      sitterQuote = 0;
      if (otherSavedNewer()) { reloadForNewer(); return; }
      const now = Date.now(); simulate(now);
      if (S.coins < SITTER_COST || !S.geckos.length) { sitterMenu(); return; }
      if (tank && tank.pendingFoods && tank.pendingFoods().length) flushFoods();
      S.coins -= SITTER_COST;
      if (sitterActive(now)) S.sitter.until += SITTER_SPAN;
      else {
        S.sitter = normalizeSitter({ startedAt: now, until: now + SITTER_SPAN });
        sitterCare(now);
      }
      sitterReport(); // 報告の既読も含めて1回だけ保存
    },
    pairPlanner(t) { openPairPlanner(t.dataset.mode); },
    pairPlanMode(t) { pairPlan.mode = t.dataset.mode === 'target' ? 'target' : 'parents'; pairPlan.limit = PAIR_PAGE; renderPairPlanner(); },
    pairWaitMore() { morePairs('waitLimit'); },
    pairPlanMore() { morePairs('limit'); },
    pairPlanLink(t) {
      if (!breedingTarget(t.dataset.target)) return;
      pairPlan.target = t.dataset.target; pairPlan.limit = PAIR_PAGE;
      pairPlan.waitLimit = PAIR_PAGE; pairPlan.showWaiting = pairPlan.showRare = false;
      renderPairPlanner();
    },
    pairPlanShop() { closeSheet(); S.shopTab = 'leopa'; switchView('shop'); },
    pairPlanChoose(t) { pairPlan.mom = t.dataset.mom; pairPlan.dad = t.dataset.dad; pairPlan.mode = 'parents'; pairPlan.fromTarget = true; renderPairPlanner(); },
    pairFromPlan(t) {
      const mom = S.geckos.find(g => g.id === t.dataset.mom && g.sex === 'F'), dad = S.geckos.find(g => g.id === t.dataset.dad && g.sex === 'M');
      if (!mom || !dad || pairProblems(mom, dad, Date.now()).length || pairScene) { renderPairPlanner(); return; }
      S.selected = mom.id;
      ACTIONS.pair({ dataset: { id: dad.id } });
    },
    pairMenu() {
      const g = selected();
      if (!g) return;
      const now = Date.now();
      const block = pairBlock(g, now);
      if (block) {
        openSheet(`<h3 class="sheet-title">ペアリング</h3><p>${esc(g.name)}：${block}</p><button class="act" data-action="closeSheet">とじる</button>`);
        return;
      }
      const opp = S.geckos.filter(x => x.sex !== g.sex);
      const ok = opp.filter(x => !pairBlock(x, now));
      const ng = opp.filter(x => pairBlock(x, now));
      const pairRow = p => {
        const mom = g.sex === 'F' ? g : p, dad = g.sex === 'F' ? p : g;
        const fc = G.forecast(mom, dad);
        return `<div class="pair-card">
          <div class="pair-head">${A.swatch(p)}<b>${esc(p.name)}</b><span class="muted">${sexMark(p)} ${esc(nameOf(p))}</span></div>
          <div class="forecast">
            <div class="fc-label">生まれる子の予想</div>
            ${fc.morphs.slice(0, 6).map(m => `<div class="fc-row"><span>${esc(m.name)}</span><span class="fc-bar"><i style="--v:${(m.p * 100).toFixed(1)}%"></i></span><b>${pct(m.p)}</b></div>`).join('')}
            ${fc.morphs.length > 6 ? `<div class="muted small">ほか ${fc.morphs.length - 6} 種類</div>` : ''}
            ${fc.hets.length ? `<div class="muted small">${fc.hets.map(h => `het ${h.name} ${pct(h.p)}`).join(' ・ ')}</div>` : ''}
            <div class="fc-label">見た目の遺伝（両親の平均くらい。1匹ずつばらつく）</div>
            <div class="muted small">${[['タンジェリン度', fc.tang]].concat(G.POLY.map(t => [t.name, fc.poly[t.key]])).map(([n, v]) => `${n} ${v}`).join(' ・ ')}</div>
          </div>
          <button class="act primary" data-action="pair" data-id="${p.id}">${esc(p.name)}とペアリング</button>
        </div>`;
      };
      openSheet(`<h3 class="sheet-title">${esc(g.name)}のお相手をえらぶ</h3><button class="act ghost wide" data-action="pairPlanner" data-mode="target">生まれる子から探す</button>
        ${ok.length ? '<div class="list" id="pairChoices"></div>' : `<p class="notice">いまペアリングできる${g.sex === 'F' ? 'オス' : 'メス'}がいません。</p>`}
        ${ng.length ? `<div class="muted small">${ng.map(x => `${esc(x.name)}：${pairBlock(x, now)}`).join('<br>')}</div>` : ''}
        ${!opp.length ? `<p class="muted small">ショップで${g.sex === 'F' ? 'オス' : 'メス'}をおむかえするか、卵をかえしてみよう。</p>` : ''}`);
      if (ok.length) fillList($('#pairChoices'), ok, pairRow, 0, 20);
    },
    pair(t) {
      const g = selected();
      const p = S.geckos.find(x => x.id === t.dataset.id);
      const now = Date.now();
      if (!g || !p || g.id === p.id || g.sex === p.sex || pairBlock(g, now) || pairBlock(p, now)) return;
      const mom = g.sex === 'F' ? g : p, dad = g.sex === 'F' ? p : g;
      memo(mom, `${dad.name}とペアリングした`);
      memo(dad, `${mom.name}とペアリングした`);
      mom.gravid = { layAt: now + realDays(28), dad: snap(dad, 1) };
      dad.restUntil = now + realDays(3);
      closeSheet();
      save();
      // メスのケースで、オスがやってくる演出を見せる（結果は先に保存しておく）
      if (tank && tank.startPairing && !document.hidden) {
        if (tank.handling && tank.handling()) tank.endHandling();
        showHandBar(false);
        pairScene = { mom: mom.id, dad: dad.id, momName: mom.name, dadName: dad.name };
        S.selected = mom.id;
        if (view !== 'case') switchView('case'); else renderView();
        if (tank.startPairing(lookOf(dad))) { showPairBar(true); onPairing('enter'); return; }
        pairScene = null;
      }
      toast(`ペアリング成功！${mom.name}は約${fmtLeft(realDays(28))}後に卵を産みます`);
      renderView();
    },
    pairSkip() { if (tank && tank.skipPairing) tank.skipPairing(); else finishPairScene(false); },
    // お別れの確認（里親・ブリーダー依頼・ショー共通）
    farewell(g, to, reward, btnAttrs) {
      if (g.saleLocked) return;
      const days = Math.max(0, Math.floor((Date.now() - (g.adopted || g.born)) / DAYMS));
      const memories = (S.albums && S.albums[g.id] ? S.albums[g.id].entries.length : 0);
      openSheet(`<div class="farewell">
        <p class="eyebrow">おわかれの前に</p>
        <div class="reveal-art">${portrait(g, stageOf(g), nameOf(g))}</div>
        <h3 class="morph big">${esc(g.name)} ${sexMark(g)}</h3>
        <p class="muted">${esc(nameOf(g))} ・ ${STAGE_LABEL[stageOf(g)]} ・ ${weightOf(g)}g</p>
        <div class="farewell-days"><span>いっしょに過ごした日々</span><b>${days ? days + '日' : 'きょう1日'}</b><small>アルバムの思い出 ${memories}件</small></div>
        <p>${esc(g.name)}は <b>${esc(to)}</b> のもとへ旅立ちます。お礼に <b>${reward} コイン</b> もらえます。</p>
        <p class="notice">一度送り出すと、${esc(g.name)}はもう戻ってきません。本当におわかれしますか？</p>
        <p class="muted small">図鑑の記録とアルバムは残ります。</p>
        <div class="actions"><button class="act primary" data-action="closeSheet">やっぱりやめる</button><button class="act ghost" ${btnAttrs}>おわかれする</button></div>
      </div>`);
    },
    rehomeMenu() {
      const g = selected();
      if (!g || g.saleLocked) return;
      if (!S.license) { needLicense(() => {}); return; }
      if (S.geckos.length <= 1) { toast('さいごの1匹は手放せません'); return; }
      if (g.gravid) { toast('抱卵中は里親に出せません'); return; }
      ACTIONS.farewell(g, 'やさしい飼い主さん', Math.round(valueOf(g) * 0.8), `data-action="rehome" data-id="${g.id}"`);
    },
    rehome(t) {
      const g = S.geckos.find(x => x.id === t.dataset.id);
      if (!g || g.gravid) return;
      const reward = Math.round(valueOf(g) * 0.8);
      if (!sendAway(g, reward, 'やさしい飼い主さんのもとへ旅立った。元気でね')) return;
      closeSheet();
      sfx('coin');
      toast(`${g.name}は新しい家族のもとへ。元気でね！（+${reward}）`);
      renderView();
      save();
    },
    incubatorUpgrade() {
      const slots = S.incubatorSlots, price = incubatorPrice();
      if (slots >= INCUBATOR_MAX || S.coins < price) return;
      openSheet(`<h3 class="sheet-title">インキュベーターを広げますか？</h3>
        <p>入れられる卵が <b>${slots}こ → ${slots + INCUBATOR_STEP}こ</b> に増えます。</p>
        <div class="card soft"><b>${price.toLocaleString('ja-JP')}コインを使います</b>
          <p class="small">購入後は ${(S.coins - price).toLocaleString('ja-JP')}コインになります。</p></div>
        <div class="actions"><button class="act" data-action="closeSheet">やめる</button>
          <button class="act primary" data-action="buyIncubatorUpgrade" data-slots="${slots}">購入する</button></div>`);
    },
    buyIncubatorUpgrade(t) {
      // 開いている確認に対して、表示した枠数と同じときだけ1回購入する。
      if (t !== $('#sheetBody [data-action=buyIncubatorUpgrade]') || S.incubatorSlots >= INCUBATOR_MAX || Number(t.dataset.slots) !== S.incubatorSlots) return;
      const price = incubatorPrice();
      if (S.coins < price) { closeSheet(); renderView(); toast('コインが足りません'); return; }
      S.coins -= price;
      S.incubatorSlots += INCUBATOR_STEP;
      saveNow();
      closeSheet();
      renderView();
      toast(`インキュベーターに卵を${S.incubatorSlots}こ入れられるようになりました`);
    },
    temp(t) { S.incTemp = Number(t.dataset.t); renderView(); save(); },
    hatch(t) { hatch(t.dataset.id); },
    hatchNext,
    hatchChoice(t) {
      const form = t.closest('#renameForm[data-hatched]');
      if (form?.isConnected) finishName(form, t.dataset.choice);
    },
    eggMark() {
      for (const e of S.layBox || []) e.marked = true;
      sfx('tap');
      toast('えんぴつで、卵の上にそっとしるしをつけました');
      renderView(); save();
    },
    eggMove() {
      const box = S.layBox || [];
      if (!box.length) return;
      if (S.eggs.length + box.length > S.incubatorSlots) { toast('インキュベーターの空きが足りません'); return; }
      if (!box.every(e => e.marked)) {
        learn('egg');
        openSheet(`<p class="eyebrow">飼育のポイント</p><h3 class="sheet-title">先に、上にしるしをつけよう</h3>
          <p>卵は産まれてから上下の向きを変えると、中の赤ちゃんが育たなくなることがあります。移す前に、えんぴつで上にしるしをつけて、しるしを上にしたままそっと移します。</p>
          <button class="act primary" data-action="closeSheet">わかった</button>`);
        return;
      }
      const now = Date.now();
      for (const e of box) { e.hatchAt += now - e.laidAt; e.laidAt = now; S.eggs.push(e); }
      S.layBox = [];
      learn('egg');
      sfx('coin');
      toast('しるしを上にしたまま、インキュベーターに移しました');
      renderView(); save();
    },
    dexTab(t) { S.dexTab = t.dataset.tab; renderView(); window.scrollTo(0, 0); },
    showMenu(t) {
      const lv = lvOf(t.dataset.lv), day = todayKey();
      if (!lv) return;
      const th = themeOf(lv, day);
      const rows = showRows(lv, th, day), counts = new Map();
      if (lv !== CHAMP) for (const row of rows) {
        if (!row.why) counts.set(row.stars, (counts.get(row.stars) || 0) + 1);
      }
      const groups = [...counts].filter(([, n]) => n >= 2).map(([n, count]) =>
        `<button class="show-group" data-action="showConfirm" data-lv="${lv.id}" data-stars="${n}" data-day="${day}">
          <span class="show-stars" aria-label="星${n}つ">${starText(n)}</span><b>${count}匹</b><span>確認へ ›</span></button>`).join('');
      openSheet(`<p class="eyebrow">${lv.mark} ・ ${lv.name}</p>
        <h3 class="sheet-title">${th.name}にエントリー</h3>
        <p class="muted small">審査のポイント：${th.point}。★はこの部門の基礎点で決まります。お世話と当日の調子で最終点が変わります。</p>
        ${groups ? `<h4 class="h3">同じ星の子をまとめて出品</h4><div class="show-groups">${groups}</div><h4 class="h3">1匹ずつ出品</h4>` : ''}
        <div class="list" id="showList"></div>
        <button class="act" data-action="closeSheet">やめる</button>`);
      fillList($('#showList'), rows, ({ g, why, stars, base, highlight }) =>
        `<button class="row" data-action="showEnter" data-lv="${esc(t.dataset.lv)}" data-id="${esc(g.id)}" ${why ? 'disabled' : ''}>
          <span class="row-art">${A.swatch(g)}</span>
          <span class="row-main"><b>${esc(g.name)} ${sexMark(g)}</b><small>${esc(nameOf(g))} ・ ${STAGE_LABEL[stageOf(g)]}${why ? ' ・ ' + why : ''}</small>${why ? '' : showHighlight(highlight)}</span>
          ${why ? '' : `<span class="row-side show-rating"><span class="show-stars" aria-label="星${stars}つ">${starText(stars)}</span>基礎 ${base}点</span>`}</button>`);
    },
    showConfirm(t) {
      const index = SHOW_LEVELS.findIndex(lv => lv.id === t.dataset.lv);
      const lv = SHOW_LEVELS[index], day = todayKey(), n = Number(t.dataset.stars);
      if (!lv || day !== t.dataset.day) { closeSheet(); renderView(); return; }
      const th = themeOf(lv, day);
      const group = showRows(lv, th, day).filter(row => !row.why && row.stars === n);
      if (group.length < 2) { ACTIONS.showMenu({ dataset: { lv: index } }); return; }
      openSheet(`<p class="eyebrow">${lv.name} ・ ${th.name}</p>
        <h3 class="sheet-title">まとめて出品しますか？</h3>
        <div class="show-summary"><span class="show-stars">${starText(n)}</span><b>${group.length}匹</b></div>
        <p class="small">1匹ずつ審査します。この子たちは今日、ほかの品評会には出られません。</p>
        <div class="actions"><button class="act" data-action="showMenu" data-lv="${index}">もどる</button>
        <button class="act primary" data-action="showBatch">${group.length}匹を出品する</button></div>
        <div class="list" id="showList"></div>`);
      const labels = showLabels(group.map(row => row.g));
      // 確認したIDをこの画面だけに持たせる。日付や対象が変わったときは確定しない。
      $('#sheetBody [data-action=showBatch]').entry = { lv, th, day, n, ids: group.map(row => row.g.id) };
      fillList($('#showList'), group, ({ g, base, highlight }) => `<div class="row static">
        ${A.swatch(g)}<span class="row-main"><b>${esc(labels.get(g))} ${sexMark(g)}</b><small>${esc(nameOf(g))} ・ ${STAGE_LABEL[stageOf(g)]}</small>${showHighlight(highlight)}</span>
        <span class="row-side show-rating">基礎 ${base}点</span></div>`, 0, 20);
    },
    showBatch(t) {
      if (!t.isConnected || !t.entry || t.disabled) return;
      t.disabled = true;
      const { lv, th, day, n, ids } = t.entry;
      const byId = new Map(S.geckos.map(g => [g.id, g]));
      const group = ids.map(id => byId.get(id));
      if (day !== todayKey() || new Set(ids).size !== ids.length || group.some(g => !g || showBlock(g, day) || showStars(showScore(g, th, day).base) !== n)) {
        closeSheet(); renderView(); toast('出品できる子が変わりました。もう一度えらんでください'); return;
      }
      const ranks = [0, 0, 0, 0, 0, 0];
      let total = 0;
      const labels = showLabels(group);
      const results = group.map(g => {
        const { rank, coins, me, previous } = judgeShow(g, lv, th, day);
        ranks[rank]++; total += coins;
        return { name: labels.get(g), rank, coins, score: me.total, highlight: me.highlight, previous, improved: previous != null && me.total > previous };
      });
      save(); renderView(); sfx(ranks[1] ? 'hatch' : 'coin');
      showBatchResults(lv, th, n, ranks, total, results);
    },
    showEnter(t) {
      const lv = lvOf(t.dataset.lv), day = todayKey();
      if (!lv) return;
      const th = themeOf(lv, day), champ = lv === CHAMP;
      const g = S.geckos.find(x => x.id === t.dataset.id);
      if (!g || (champ ? stageOf(g) === 'baby' : showBlock(g, day))) return;
      const result = judgeShow(g, lv, th, day);
      if (!result) return;
      const { rank, coins, all, me, previous } = result;
      save();
      const comment = me.highlight ? `「${me.highlight}」が目を引きました` :
        me.base >= 80 ? 'この部門の特徴がとてもよく出ています' : me.base >= 60 ? '部門の特徴がしっかり出ています' : me.base >= 40 ? '特徴はひかえめ。血統を重ねるともっと伸びそう' : 'この部門とは少し相性がよくないかも';
      const cond = me.cond >= 15 ? 'コンディションは最高です' : me.cond >= 9 ? 'コンディションも良好' : 'お世話をしてから出ると、もっと点が伸びます';
      sfx(rank === 1 ? 'hatch' : 'coin');
      openSheet(`<div class="show-result">
        <p class="eyebrow">${lv.name} ・ ${th.name}</p>
        <h3 class="morph big">${rank === 1 ? '優勝！' : `${rank}位`}</h3>
        ${!champ && rank === 1 ? `<img class="champ-prize" src="${SHOW_TROPHY_IMAGES[lv.id]}" alt="${lv.mark}の1位トロフィー">` : ''}
        ${champ && rank <= 3 ? `<img class="champ-prize" src="assets/expo/trophy${rank}.webp" alt="${rank === 1 ? 'トロフィー' : 'リボン'}">` : ''}
        <div class="reveal-art">${portrait(g, stageOf(g), nameOf(g))}</div>
        <ol class="show-rank">${all.map((x, i) => `<li class="${x.me ? 'me' : ''}"><span>${i + 1}位</span><b>${esc(x.name)}</b><small>${x.total}点</small></li>`).join('')}</ol>
        ${previous != null && me.total > previous ? `<p class="show-new-best">自己ベスト更新　<span>${previous}点 → ${me.total}点</span></p>` : ''}
        <div class="show-break"><span>基礎点の85% <b>${me.appearance}</b></span><span>お世話 <b>${me.cond >= 0 ? '+' : ''}${me.cond}</b></span><span>当日の調子 <b>${me.luck >= 0 ? '+' : ''}${me.luck}</b></span></div>
        <p class="small">審査員より　${comment}。${cond}。</p>
        ${coins ? `<p><b>${coins} コイン</b>もらいました！</p>` : `<p class="muted small">今回は入賞ならず。また${champ ? '来週' : '明日'}チャレンジしよう</p>`}
        <button class="act primary" data-action="closeSheet">とじる</button>
      </div>`);
      renderView();
    },
    buyCage(t) {
      const kind = t.dataset.kind, id = t.dataset.id;
      if (!['size', 'theme'].includes(kind)) return;
      const v = (kind === 'size' ? L3.CAGE_SIZES : L3.CAGE_THEMES)[id];
      const own = cageOwn(), g = selected();
      if (!v || (v.secret || v.gift) && !own[id]) return;
      let gifts = [];
      if (!own[id]) {
        if (v.expo && view !== 'expo') { toast('レプタイルズショーの会場でだけ買えます'); return; }
        if (S.coins < v.price) { toast('コインが足りません'); return; }
        S.coins -= v.price; own[id] = 1; sfx('buy');
        gifts = cageFurniture(kind, id);
        for (const type of gifts) S.decorInv[type] = (S.decorInv[type] || 0) + 1;
        toast(g ? `${v.name}を買って、${g.name}のケースに使いました` : `${v.name}を買いました`);
      } else if (g) toast(`${g.name}のケースを${v.name}にしました`);
      if (g) applyCage(g, kind, id);
      if (t.closest && t.closest('#sheet')) closeSheet();
      renderView(); saveNow();
      if (gifts.length) {
        openSheet(`<h3 class="sheet-title">${v.name}を買いました</h3><p>家具${gifts.length}点を1個ずつ、持ち物に追加しました。</p>${cageFurnitureList(gifts)}<p class="muted small">ケースの「もようがえ」で置けます。家具はショップで単品でも買えます。</p><div class="sheet-actions">${g ? '<button class="act primary" data-action="decorateCageSet">もようがえへ</button>' : ''}<button class="act" data-action="closeSheet">とじる</button></div>`);
        fillThumbs();
      }
    },
    decorateCageSet() {
      if (!selected()) return;
      closeSheet(); switchView('case'); setEditing({ sel: null, place: null });
    },
    setCageOpt(t) {
      const g = selected();
      if (!g || !cageOwn()[t.dataset.id]) return;
      applyCage(g, t.dataset.kind, t.dataset.id);
      renderView(); save();
    },
    shopTab(t) { S.shopTab = t.dataset.tab; renderView(); const v = $('#view-shop'); if (v) v.scrollTop = 0; window.scrollTo(0, 0); },
    candle(t) {
      const e = S.eggs.find(x => x.id === t.dataset.id);
      if (!e) return;
      const p = clamp((Date.now() - e.laidAt) / (e.hatchAt - e.laidAt), 0, 1);
      const sc = 0.25 + p * 0.85, veins = Math.min(1, p * 3);
      const c = A.colors(e.genes, e.tang, 'adult');
      const stageText = p < 0.12 ? '赤い血管がうっすら見えはじめました。中で命が育っています'
        : p < 0.4 ? '小さな影が見えます。ときどき、ぴくっと動きました'
        : p < 0.7 ? 'からだの形がわかるくらいに育ちました。しっぽを丸めています'
        : p < 0.95 ? `大きくなって、卵いっぱいに。模様がうっすら……「${esc(G.morphName(e.genes, e.tang, e.poly))}」っぽい？`
        : 'もうすぐ出てきそう！ 殻の内側でもぞもぞしています';
      openSheet(`<p class="eyebrow">${esc(e.mom)} × ${esc(e.dad)} の卵</p>
        <h3 class="sheet-title">ライトで照らしてみた</h3>
        <svg class="candle" viewBox="0 0 160 170" role="img" aria-label="ライトで照らした卵">
          <defs><radialGradient id="cgl" cx="50%" cy="55%" r="60%"><stop offset="0" stop-color="#FFF4C8"/><stop offset=".65" stop-color="#F6BF63"/><stop offset="1" stop-color="#B9702A"/></radialGradient>
          <radialGradient id="chalo" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="rgba(255,200,110,.55)"/><stop offset="1" stop-color="rgba(255,200,110,0)"/></radialGradient></defs>
          <rect width="160" height="170" rx="18" fill="#1D1914"/>
          <circle cx="80" cy="88" r="78" fill="url(#chalo)"/>
          <ellipse cx="80" cy="88" rx="44" ry="58" fill="url(#cgl)"/>
          <g stroke="#B5462E" stroke-width="1.3" fill="none" opacity="${(veins * 0.7).toFixed(2)}">
            <path d="M80 92 C 66 80 58 66 54 52"/><path d="M80 92 C 96 84 104 70 110 60"/><path d="M80 92 C 70 104 64 118 60 128"/><path d="M80 92 C 92 106 100 116 106 124"/><path d="M62 70 C 54 74 48 82 44 88"/><path d="M98 76 C 106 80 112 88 116 96"/>
          </g>
          ${p >= 0.12 ? `<g transform="translate(80 92) scale(${sc.toFixed(2)})" opacity="${Math.min(0.85, 0.3 + p).toFixed(2)}">
            <path d="M-6 -4 C 22 -10 26 20 4 24 C -14 27 -22 12 -12 6" stroke="${p > 0.7 ? c.spot : '#6B3A18'}" stroke-opacity=".6" stroke-width="12" fill="none" stroke-linecap="round"/>
            <ellipse cx="-12" cy="-12" rx="12" ry="10" fill="#6B3A18" fill-opacity=".6"/>
            ${p > 0.4 ? '<circle cx="-15" cy="-14" r="3.2" fill="#2A1508" fill-opacity=".8"/>' : ''}
          </g>` : ''}
        </svg>
        <div class="bars">${bar('育ち具合', p * 100, 'var(--accent)', Math.round(p * 100) + '%')}</div>
        <p>${stageText}</p>
        <p class="muted small">${e.temp}℃ ・ ふ化まで あと${fmtLeft(Math.max(0, e.hatchAt - Date.now()))}</p>
        <button class="act primary" data-action="closeSheet">とじる</button>`);
    },
    setSpeed(t) {
      const now = Date.now(); simulate(now);
      const v = SPEEDS.find(x => x.x === Number(t.dataset.x));
      if (!v || speedX() === v.x) return;
      if (v.timed) {
        if (!(S.speed36Until > now)) {
          if (S.coins < v.cost) { toast('コインが足りません'); return; }
          S.coins -= v.cost; S.speed36Until = now + DAYMS;
        }
        S.speedBefore36 = speedX();
      } else {
        if (v.cost && !S.speedOpen) {
          if (S.coins < v.cost) { toast('コインが足りません'); return; }
          S.coins -= v.cost; S.speedOpen = true;
        }
        S.speedBefore36 = v.x;
      }
      changeSpeed(v.x, now);
      toast(`せいちょうの速さを${v.name}にしました`);
      renderView(); saveNow();
    },
    extendSpeed36() {
      const now = Date.now(); simulate(now);
      const cost = SPEEDS.find(v => v.x === 36).cost;
      if (!(S.speed36Until > now)) { toast('36倍速を購入してから延長できます'); renderView(); saveNow(); return; }
      if (S.coins < cost) { toast('コインが足りません'); return; }
      S.coins -= cost;
      S.speed36Until += DAYMS;
      toast('36倍速の期限を実時間24時間延長しました');
      renderView(); saveNow();
    },
    buyCalc() {
      settleSitter();
      if (S.coins < CALC.price) { toast('コインが足りません'); return; }
      S.coins -= CALC.price; S.calc = (S.calc || 0) + CALC.pack; S.dust = true;
      toast('カルシウムパウダーを買いました');
      renderView(); save();
    },
    buyFood(t) {
      settleSitter();
      const k = t.dataset.kind, F = FOODS[k];
      if (S.coins < F.price) { toast('コインが足りません'); return; }
      S.coins -= F.price;
      S.food[k] = (S.food[k] || 0) + F.pack;
      toast(`${F.name}を${F.pack}${F.unit || '匹'}買いました`);
      renderView(); save();
    },
    buyCase() {
      const price = casePrice();
      if (S.cases >= CASE_MAX) return;
      if (S.coins < price) { toast('コインが足りません'); return; }
      S.coins -= price;
      S.cases++;
      toast('ケースを1つ増やしました');
      renderView(); save();
    },
    viewOffer(t) {
      const i = t.dataset.i, o = offerAt(i);
      if (!o) return;
      const morph = nameOf(o), hets = G.hets(o.genes), st = stageOf(o);
      const w = weightOf(Object.assign({}, o, { hunger: 70 }));
      const can = S.coins >= o.price && S.geckos.length < S.cases;
      openSheet(`<div class="viewer-sheet">
        <p class="eyebrow">この子を見てみよう</p>
        <h3 class="morph big">${esc(morph)}</h3>
        <div class="viewer3d" id="offerViewer">${L3.supported ? '' : portrait(o, st, morph)}</div>
        ${L3.supported ? `${viewAngles}<p class="muted tiny">ドラッグで回転・ピンチで拡大</p>` : ''}
        <p class="muted">${o.sex === 'M' ? '♂ オス' : '♀ メス'} ・ ${STAGE_LABEL[st]} ・ 体重 約${w}g</p>
        ${hets.length ? `<p class="het-line">${hets.map(h => 'het ' + h).join(' / ')}</p>` : ''}
        ${unseen(o) ? '<p class="new-line">図鑑にまだいない</p>' : ''}
        ${traitTable(o, false)}
        <div class="sheet-actions">
          <button class="act primary" data-action="buyGecko" data-i="${i}" ${can ? '' : 'disabled'}>${o.price} コインでおむかえ</button>
          <button class="act" data-action="closeSheet">もどる</button>
        </div></div>`);
      const el = $('#offerViewer');
      if (L3.supported && el) {
        viewer = L3.createViewer(el, { genes: G.normGenes(o.genes), tang: o.tang, poly: o.poly, seed: o.seed || 1, stage: st });
      }
    },
    viewGecko(t) {
      const g = S.geckos.find(x => x.id === t.dataset.id);
      if (!g) return;
      const morph = nameOf(g), hets = G.hets(g.genes), st = stageOf(g);
      const secret = !isYokozuna(g) && G.secretMorph(g.secretMorph), hetLine = hets.length ? `<p class="het-line">${hets.map(h => 'het ' + h).join(' / ')}</p>` : '';
      openSheet(`<div class="viewer-sheet">
        <p class="eyebrow">${esc(g.name)} ${g.sex === 'M' ? '♂' : '♀'}</p>
        <h3 class="morph big">${esc(morph)}</h3>
        <div class="viewer3d" id="offerViewer"${secretArtAttr(g.secretMorph)}>${L3.supported ? '' : portrait(g, st, morph)}</div>
        ${L3.supported ? `${viewAngles}<p class="muted tiny">ドラッグで回転・ピンチで拡大</p>` : ''}
        <p class="muted">${STAGE_LABEL[st]} ・ ${ageDays(g)}日目 ・ 体重 ${weightOf(g)}g ・ 第${g.gen}世代</p>
        ${phoenixLineNote(g)}
        ${secret ? '' : hetLine}
        <p class="behavior-note"><b>動きの傾向：${L3.behaviorProfile(g.seed).name}</b><small>${L3.behaviorProfile(g.seed).note}</small></p>
        ${secret ? `<details class="card guide"><summary>繁殖に使う特徴</summary>${hetLine}${traitTable(g)}</details>` : traitTable(g)}
        <h4 class="h4">家系図</h4>
        ${familyTree(g)}
        <button class="act primary wide" data-action="family" data-id="${g.id}">親・子・孫をたどる</button>
        <div class="sheet-actions"><button class="act" data-action="closeSheet">とじる</button></div></div>`);
      const el = $('#offerViewer');
      if (L3.supported && el) viewer = L3.createViewer(el, { genes: G.normGenes(g.genes), tang: g.tang, poly: g.poly, seed: g.seed || 1, stage: st, gravid: !!g.gravid, secretMorph: g.secretMorph, sumoWear: sumoWearOf(g), dohyoForm: dohyoFormOf(g) });
    },
    viewAngle(t) { if (viewer) viewer.view(t.dataset.v); },
    buyGecko(t) {
      settleSitter();
      const i = t.dataset.i;
      const o = offerAt(i);
      if (!o) return;
      if (i[0] === 'x') { const info = expoInfo(Date.now()); if (!info || !info.open) { toast('ショーは終わりました'); return; } }
      if (S.geckos.length >= S.cases) { toast('空いているケースがありません'); return; }
      if (S.coins < o.price) { toast('コインが足りません'); return; }
      S.coins -= o.price;
      takeOffer(i);
      const g = newGecko({ name: unusedName(o), sex: o.sex, genes: o.genes, tang: o.tang, poly: o.poly, growth: o.growth, hunger: 70 });
      g.seed = o.seed;
      S.geckos.push(g);
      const fresh = register(g);
      memo(g, i[0] === 'x' ? `レプタイルズショーの「${o.booth}」のブースからおむかえした` : 'ショップからおむかえした', true);
      S.selected = g.id;
      sfx('buy');
      save();
      renderView();
      // 名前をつけてから、ケースへ
      openSheet(`<div class="reveal">
        <div class="reveal-art">${portrait(g, stageOf(g), nameOf(g))}</div>
        ${fresh.length ? `<span class="pill new">図鑑に新しく登録：${fresh.map(esc).join('・')}</span>` : ''}
        <p class="eyebrow">おむかえしました</p>
        <h3 class="morph big">${esc(nameOf(g))}</h3>
        <p class="muted">${g.sex === 'M' ? '♂ オス' : '♀ メス'} ・ ${STAGE_LABEL[stageOf(g)]}</p>
        <form id="renameForm" data-id="${g.id}" data-goto="1" class="rename">
          <label for="renameInput">この子の名前をつけてあげよう</label>
          <input id="renameInput" value="${esc(g.name)}" data-auto-name="${esc(g.name)}" maxlength="10" autocomplete="off">
          <div class="rename-actions"><button class="act primary" type="submit">この名前にする</button><button class="act" type="button" data-action="suggestName" data-id="${g.id}">おまかせ</button></div>
        </form></div>`);
    },
    resetMenu() {
      openSheet(`<h3 class="sheet-title">はじめからあそぶ</h3>
        <p>今のレオパ・卵・図鑑・コインがすべて消えます。元には戻せません。</p>
        <div class="actions"><button class="act" data-action="closeSheet">やめる</button><button class="act danger" data-action="reset">消してはじめから</button></div>`);
    },
    reset() {
      if (tank) tank.takeFoods();
      tankGid = null;
      const previous = S;
      freshState();
      S.introInstall = 1;
      saveNow();
      if (saveFailShown || saveLocked) { S = previous; return; }
      lastPoint = 0;
      LeopaStorage.recovery('clear').catch(() => {});
      removeOldPhotos(new Set());
      careReturn = null; careGroup = ''; careFilter = 'all'; careQuery = ''; noteOpen = welcomeBack = false;
      recentHatch = null;
      closeSheet();
      switchView('case');
      firstRun();
    },
    welcomeDone() { S.welcomed = true; save(); closeSheet(); checkNewYear(Date.now()); renderView(); },
  };
  function casePrice() { return Math.min(200, 30 + 20 * (S.cases - 4)); }

  document.addEventListener('click', ev => {
    const t = ev.target.closest('[data-action]');
    if (!t || t.disabled) return;
    // 押したときの小さな手ごたえ（対応している端末だけ）
    if (t.classList.contains('act') && navigator.vibrate) { try { navigator.vibrate(8); } catch (e) { /* noop */ } }
    const fn = ACTIONS[t.dataset.action];
    if (fn) {
      ev.preventDefault();
      if (recoveryMode) {
        if (!['bkCheck', 'bkFile', 'bkRestore', 'bkAuto', 'bkReload'].includes(t.dataset.action)) return;
        if (otherSavedNewer()) { reloadForNewer(); return; }
      } else if (saveLocked || otherSavedNewer()) { reloadForNewer(); return; }
      if (playSession && ['tab', 'select', 'feedMenu', 'camera', 'fullShoot', 'heater', 'handle'].includes(t.dataset.action)) finishWalk(true);
      fn(t, ev);
    }
  });
  // ---------- ギフトコード（コードそのものはソースに書かず、ハッシュで照合する）
  const GIFTS = {
    yqq9dl: { id: 'tomato', coins: 300, text: 'コイン300枚' },
    '170itcr': { id: 'hanshin-victory', coins: 200, food: { cricketS: 50, cricket: 50 }, text: 'コイン200枚・コオロギS50匹・コオロギM50匹' },
  };
  const giftNorm = v => v.normalize('NFKC').trim().toUpperCase().replace(/\s+/g, '').replace(/[\u3041-\u3096]/g, c => String.fromCharCode(c.charCodeAt(0) + 0x60));
  const giftHash = v => { let x = 2166136261; for (const c of v) { x ^= c.codePointAt(0); x = Math.imul(x, 16777619) >>> 0; } return x.toString(36); };
  function giftSheet(msg) {
    openSheet(`<h3 class="sheet-title">ギフトコード</h3>
      <p class="small">お知らせなどで配られたギフトコードを入力すると、プレゼントが受け取れます。ひらがな・カタカナどちらでも大丈夫です。</p>
      <form id="giftForm" class="rename">
        <label for="giftInput">ギフトコード</label>
        <input id="giftInput" maxlength="30" autocomplete="off" autocapitalize="characters" placeholder="コードを入力">
        <button class="act primary" type="submit">受け取る</button>
      </form>
      ${msg ? `<p class="notice">${msg}</p>` : ''}
      <button class="act" data-action="closeSheet">とじる</button>`);
  }
  ACTIONS.giftMenu = () => giftSheet();
  document.addEventListener('submit', ev => {
    if (ev.target.id !== 'giftForm') return;
    ev.preventDefault();
    const v = giftNorm($('#giftInput').value);
    if (!v) return;
    const gift = GIFTS[giftHash(v)];
    S.gifts = S.gifts || {};
    if (!gift) { giftSheet('コードがちがうようです。もう一度たしかめてね'); return; }
    if (S.gifts[gift.id]) { giftSheet('このギフトコードは受け取りずみです'); return; }
    S.gifts[gift.id] = Date.now();
    S.coins += gift.coins || 0;
    for (const [kind, count] of Object.entries(gift.food || {})) S.food[kind] = (S.food[kind] || 0) + count;
    closeSheet();
    sfx('hatch');
    toast(`ギフトを受け取りました！ ${gift.text}`);
    renderView(); save();
  });
  document.addEventListener('input', ev => {
    if (ev.target.id === 'renameInput') delete ev.target.dataset.autoName;
  });
  document.addEventListener('submit', ev => {
    if (ev.target.id !== 'renameForm') return;
    ev.preventDefault();
    if (saveLocked || otherSavedNewer()) { reloadForNewer(); return; }
    finishName(ev.target);
  });
  function finishName(form, after) {
    const g = S.geckos.find(x => x.id === form.dataset.id);
    const input = $('#renameInput');
    let v = input.value.trim().slice(0, 10);
    if (g && v && input.dataset.autoName === v && S.geckos.some(x => x.id !== g.id && nameIdentity(x.name) === nameIdentity(v))) v = unusedName(g, input);
    if (g && v) { g.name = v; for (const goal of S.breedingGoals) if (goal.childId === g.id) goal.child = v; }
    if (g && form.dataset.goto) {
      S.selected = g.id;
      if (form.dataset.hatched) recentHatch = g.id;
      if (after !== 'next') switchView('case');
    }
    closeSheet();
    renderView();
    save();
    if (form.dataset.next === 'starter') {
      if (S.geckos.length < 2) starterList();
      else ACTIONS.starterDone();
    } else if (g && after === 'compare') openComparison(g.id);
    else if (g && after === 'next') hatchNext();
  }
  document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && !recoveryMode && !$('#sheet').hidden) closeSheet(); });

  // ======================================================
  // 画面
  // ======================================================
  function switchView(v) {
    if (v !== 'case' || recentHatch !== S.selected) recentHatch = null;
    view = v;
    for (const s of document.querySelectorAll('.view')) s.hidden = s.id !== 'view-' + v;
    if (tank) tank.setActive(v === 'case');
    for (const b of document.querySelectorAll('.tabbar [data-view]')) {
      const on = b.dataset.view === v;
      b.classList.toggle('on', on);
      b.setAttribute('aria-current', on ? 'page' : 'false');
    }
    renderView();
    window.scrollTo(0, 0);
  }

  let lastCoins = null;
  function coinPop(n) {
    const box = $('#coins');
    if (!box) return;
    box.classList.remove('bump'); void box.offsetWidth; box.classList.add('bump');
    const f = document.createElement('span');
    f.className = 'coin-pop';
    f.textContent = '+' + n;
    box.appendChild(f);
    setTimeout(() => f.remove(), 1100);
  }
  function renderView() {
    if (window.LKids) LKids.set(!!S.kids);
    setHTML($('#soundBtn'), S.mute ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M17 9l4 6M21 9l-4 6"/></svg><span class="sr">音をオンにする</span>' : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/></svg><span class="sr">音をオフにする</span>');
    setHTML($('#musicBtn'), `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>${S.musicOff ? '<path d="M3 3l18 18"/>' : ''}</svg><span class="sr">${S.musicOff ? '音楽をオンにする' : '音楽をオフにする'}</span>`);
    setHTML($('#coins'), `<span class="coin" aria-hidden="true"></span><b>${S.coins}</b><span class="sr">コイン</span>`);
    if (lastCoins != null && S.coins > lastCoins) coinPop(S.coins - lastCoins);
    lastCoins = S.coins;
    const ready = S.eggs.filter(e => Date.now() >= e.hatchAt).length + (S.layBox || []).length;
    const badge = $('#eggBadge');
    badge.hidden = !ready;
    badge.textContent = ready;
    const achCount = claimableAch().length, dexBadge = $('#dexBadge');
    dexBadge.hidden = !achCount; dexBadge.textContent = achCount;
    dexBadge.setAttribute('aria-label', `報酬を受け取れる実績 ${achCount}件`);
    if (view === 'case') renderCase();
    else if (view === 'expo') renderExpo();
    else if (view === 'eggs') renderEggs();
    else if (view === 'dex') renderDex();
    else renderShop();
  }

  // 見た目の遺伝の表（compact は目立つ特徴だけをタグで）
  const openTraits = {};
  document.addEventListener('toggle', e => {
    const d = e.target;
    if (d.id === 'achievementFold' && d.isConnected) achievementsOpen = d.open;
    if (d.classList && d.classList.contains('traits')) openTraits[d.id.slice(7)] = d.open;
  }, true);
  function traitRows(x) {
    const p = x.poly || {};
    return [{ name: 'タンジェリン度', v: x.tang, lo: '黄色', hi: 'オレンジ' }]
      .concat(G.POLY.map(t => ({ name: t.name, v: p[t.key] === undefined ? 50 : p[t.key], lo: t.lo, hi: t.hi, quietLow: ['carrot', 'lav', 'aberrant', 'mel'].includes(t.key) })));
  }
  function traitTable(x, compact) {
    const rows = traitRows(x);
    if (compact) {
      const notes = rows.filter(r => r.v >= 75 || (r.v <= 25 && !r.quietLow)).map(r => `${r.name}：${r.v >= 75 ? r.hi : r.lo}`);
      return notes.length ? `<div class="tags">${notes.map(n => `<span class="tag">${esc(n)}</span>`).join('')}</div>` : '';
    }
    return `<div class="trait-grid">${rows.map(r => `<div class="trait">
      <span class="trait-name">${r.name}</span>
      <span class="trait-scale"><span class="meter"><i style="--v:${r.v}%;--c:var(--accent)"></i></span><small><span>${r.lo}</span><span>${r.hi}</span></small></span>
      <b>${r.v}</b></div>`).join('')}</div>
      <p class="muted small">子どもは両親の平均くらいになり、1匹ずつばらつきます。</p>`;
  }

  function bar(label, v, color, side) {
    return `<div class="bar"><span>${label}</span><span class="meter"><i style="--v:${clamp(v).toFixed(1)}%;--c:${color}"></i></span><b>${side === undefined ? Math.round(v) : side}</b></div>`;
  }

  // ボタンのアイコン（線画。色は文字の色）
  const ICONS = {
    notebook: '<rect x="5" y="3" width="15" height="18" rx="2.5"/><path d="M3 7h4M3 12h4M3 17h4M11 8h5M11 12h4"/>',
    drop: '<path d="M12 2c-2 4-7 8-7 13a7 7 0 0 0 14 0c0-5-5-9-7-13Z"/><path d="M9 15a3 3 0 0 0 2 3"/>',
    egg: '<path d="M19 14a7 7 0 0 1-14 0C5 9 8.5 3 12 3s7 6 7 11Z"/><path d="m5.6 11 4 2 3-3 2 2 3.4-3"/>',
    leaf: '<path d="M5 18C-1 4 16 7 20 3c2 12-4 19-15 15Zm-2 3 11-10"/>',
    feed: '<path d="M6 3v7a2 2 0 0 0 4 0V3M8 10v11M17 3c-2 2-2.5 5-2.5 8h3V21"/>',
    clean: '<path d="M14 3l-4 9M7 12h10l-1.5 9h-7z"/><path d="M10 16v2M14 16v2"/>',
    hand: '<path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V12M11 11V4.5a1.5 1.5 0 0 1 3 0V12M14 11.5V6a1.5 1.5 0 0 1 3 0v8a7 7 0 0 1-7 7h-.5a6 6 0 0 1-4.6-2.2L3 16.2a1.6 1.6 0 0 1 2.4-2L8 16"/>',
    camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.6"/>',
    album: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M4 15l4.5-4 4 3.5 2.5-2 5 4"/><circle cx="15.5" cy="8" r="1.6"/>',
    look: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l5 5"/>',
    heart: '<path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.4 4.3 4.3 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z"/>',
    sofa: '<path d="M5 11V8a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v3"/><path d="M3 12a2 2 0 0 1 4 0v2h10v-2a2 2 0 0 1 4 0v6H3z"/><path d="M5 18v2M19 18v2"/>',
    home: '<path d="M4 11l8-7 8 7v9H4z"/><path d="M10 20v-5h4v5"/>',
    lock: '<rect x="4" y="10" width="16" height="11" rx="3"/><path d="M7 10V7a5 5 0 0 1 10 0v3m-5 5v2"/>',
    unlock: '<rect x="4" y="10" width="16" height="11" rx="3"/><path d="M7 10V7a5 5 0 0 1 9.9-1M12 15v2"/>',
    card: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8.5" cy="11" r="2.2"/><path d="M5.5 16c.6-1.6 1.7-2.4 3-2.4s2.4.8 3 2.4M14 10h4M14 13.5h4"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
  };
  // お世話ボタンのアイコン：Phosphor Icons（duotone、MIT ライセンス）。塗りで描く
  const ICONS_FILL = {
    feed: '<path d="M208,128v16a80,80,0,0,1-160,0V128Z" opacity="0.2"/><path d="M144,92a12,12,0,1,1,12,12A12,12,0,0,1,144,92ZM100,80a12,12,0,1,0,12,12A12,12,0,0,0,100,80Zm116,64A87.76,87.76,0,0,1,213,167l22.24,9.72A8,8,0,0,1,232,192a7.89,7.89,0,0,1-3.2-.67L207.38,182a88,88,0,0,1-158.76,0L27.2,191.33A7.89,7.89,0,0,1,24,192a8,8,0,0,1-3.2-15.33L43,167A87.76,87.76,0,0,1,40,144v-8H16a8,8,0,0,1,0-16H40v-8a87.76,87.76,0,0,1,3-23L20.8,79.33a8,8,0,1,1,6.4-14.66L48.62,74a88,88,0,0,1,158.76,0l21.42-9.36a8,8,0,0,1,6.4,14.66L213,89.05a87.76,87.76,0,0,1,3,23v8h24a8,8,0,0,1,0,16H216ZM56,120H200v-8a72,72,0,0,0-144,0Zm64,95.54V136H56v8A72.08,72.08,0,0,0,120,215.54ZM200,144v-8H136v79.54A72.08,72.08,0,0,0,200,144Z"/>',
    clean: '<path d="M192.8,165.12,43.93,105.57A110.88,110.88,0,0,1,61.47,82.38a8,8,0,0,1,8.67-1.81L95.52,90.85a16,16,0,0,0,20.82-9l21-53.1c4.15-10,15.47-15.33,25.63-11.53a20,20,0,0,1,11.51,26.39L153.13,96.71a16,16,0,0,0,8.93,20.75L187,127.3a8,8,0,0,1,5,7.43V152A104.58,104.58,0,0,0,192.8,165.12Z" opacity="0.2"/><path d="M235.5,216.81c-22.56-11-35.5-34.58-35.5-64.8V134.73a15.94,15.94,0,0,0-10.09-14.87L165,110a8,8,0,0,1-4.48-10.34l21.32-53a28,28,0,0,0-16.1-37,28.14,28.14,0,0,0-35.82,16,.61.61,0,0,0,0,.12L108.9,79a8,8,0,0,1-10.37,4.49L73.11,73.14A15.89,15.89,0,0,0,55.74,76.8C34.68,98.45,24,123.75,24,152a111.45,111.45,0,0,0,31.18,77.53A8,8,0,0,0,61,232H232a8,8,0,0,0,3.5-15.19ZM67.14,88l25.41,10.3a24,24,0,0,0,31.23-13.45l21-53c2.56-6.11,9.47-9.27,15.43-7a12,12,0,0,1,6.88,15.92L145.69,93.76a24,24,0,0,0,13.43,31.14L184,134.73V152c0,.33,0,.66,0,1L55.77,101.71A108.84,108.84,0,0,1,67.14,88Zm48,128a87.53,87.53,0,0,1-24.34-42,8,8,0,0,0-15.49,4,105.16,105.16,0,0,0,18.36,38H64.44A95.54,95.54,0,0,1,40,152a85.9,85.9,0,0,1,7.73-36.29l137.8,55.12c3,18,10.56,33.48,21.89,45.16Z"/>',
    hand: '<path d="M16,152H48v56H16a8,8,0,0,1-8-8V160A8,8,0,0,1,16,152ZM192.54,40A39.12,39.12,0,0,0,156,64a39.12,39.12,0,0,0-36.54-24C97.67,40,80,58.31,80,80c0,14.56,7,27.71,16.73,40H140a20,20,0,0,1,0,40h4l37.78-8.68C203.82,135.07,232,109.23,232,80,232,58.31,214.33,40,192.54,40Z" opacity="0.2"/><path d="M230.33,141.06a24.34,24.34,0,0,0-18.61-4.77C230.5,117.33,240,98.48,240,80c0-26.47-21.29-48-47.46-48A47.58,47.58,0,0,0,156,48.75,47.58,47.58,0,0,0,119.46,32C93.29,32,72,53.53,72,80c0,11,3.24,21.69,10.06,33a31.87,31.87,0,0,0-14.75,8.4L44.69,144H16A16,16,0,0,0,0,160v40a16,16,0,0,0,16,16H120a7.93,7.93,0,0,0,1.94-.24l64-16a6.94,6.94,0,0,0,1.19-.4L226,182.82l.44-.2a24.6,24.6,0,0,0,3.93-41.56ZM119.46,48A31.15,31.15,0,0,1,148.6,67a8,8,0,0,0,14.8,0,31.15,31.15,0,0,1,29.14-19C209.59,48,224,62.65,224,80c0,19.51-15.79,41.58-45.66,63.9l-11.09,2.55A28,28,0,0,0,140,112H100.68C92.05,100.36,88,90.12,88,80,88,62.65,102.41,48,119.46,48ZM16,160H40v40H16Zm203.43,8.21-38,16.18L119,200H56V155.31l22.63-22.62A15.86,15.86,0,0,1,89.94,128H140a12,12,0,0,1,0,24H112a8,8,0,0,0,0,16h32a8.32,8.32,0,0,0,1.79-.2l67-15.41.31-.08a8.6,8.6,0,0,1,6.3,15.9Z"/>',
  };
  const ic = k => ICONS_FILL[k] ? `<svg class="ic ic-fill" viewBox="0 0 256 256" aria-hidden="true">${ICONS_FILL[k]}</svg>` : `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICONS[k]}</svg>`;
  function syncObserveControls(on) {
    if (on === undefined) on = !tank || tank._st.observe;
    for (const b of document.querySelectorAll('[data-action="observeMode"]')) {
      b.setAttribute('aria-pressed', String((b.dataset.mode === 'gecko') === on));
    }
  }
  ACTIONS.observeMode = t => { if (tank) tank.setObserve(t.dataset.mode === 'gecko'); };
  function renderCase() {
    const now = Date.now();
    const g = selected();
    const newYear = S.welcomed && !editing && !playSession ? NY.entry(S.newYear27, NY.day(now)) : '';
    $('#view-case').classList.toggle('guiding', !!g && !editing && !playSession && tutStep() >= 0);
    $('#caseTools').hidden = !g || !!editing || !tank;
    syncObserveControls();
    const tabs = $('#geckoTabs'), index = S.geckos.indexOf(g);
    const start = S.geckos.length > 100 ? Math.max(0, index - 12) : 0;
    const end = S.geckos.length > 100 ? index + 13 : S.geckos.length;
    const more = '<button class="chip ghost" data-action="careMenu">… 一覧</button>';
    setHTML(tabs,
      (S.geckos.length > 1 ? '<button class="chip ghost sort-chip" data-action="sortMenu" aria-label="ならびかえ">⇅ ならびかえ</button>' : '') +
      (start ? more : '') + S.geckos.slice(start, end).map(x => `<button class="chip${x.id === S.selected ? ' on' : ''}" data-action="select" data-id="${x.id}" aria-pressed="${x.id === S.selected}">${A.swatch(x)}<span>${esc(x.name)}</span><span class="sex ${x.sex}">${sexMark(x)}</span>${saleLockMark(x)}${needsCare(x) ? '<i class="dot" aria-label="お世話が必要"></i>' : ''}</button>`).join('') +
      (end < S.geckos.length ? more : '') +
      (S.geckos.length < S.cases ? `<span class="chip ghost">空きケース ${S.cases - S.geckos.length}</span>` : ''));
    if (S.geckos.length > 100 && tabs._current !== g?.id + ':' + index) {
      tabs._current = g?.id + ':' + index;
      const active = $('.chip.on', tabs);
      if (active) tabs.scrollLeft += active.getBoundingClientRect().left - tabs.getBoundingClientRect().left - (tabs.clientWidth - active.offsetWidth) / 2;
    }
    sceneMount();
    if (!g) { setHTML($('#caseInfo'), newYear); setHTML($('#tankName'), ''); return; }
    if (playSession) {
      setHTML($('#tankName'), `${saleLockMark(g)}<b>${esc(g.name)}</b><span class="pill good">おさんぽ中</span>`);
      setHTML($('#caseInfo'), `<div class="card walk-card"><h2 class="h2">おさんぽスペース</h2><p id="walkNote">行ってほしい床をタップすると、そちらへ向かいます。休んでいる様子も見守ろう。</p><div class="actions"><button class="act" data-action="walkLayout">配置を変える</button><button class="act primary" data-action="walkEnd">ケースに戻る</button></div><p class="muted small">1匹ずつ、広い囲いの中でゆっくり探索します。</p></div>`);
      return;
    }
    const st = stageOf(g);
    const morph = nameOf(g);
    const hets = G.hets(g.genes);
    const status = statusOf(g, now);
    const next = st === 'baby' ? GROWTH.young : st === 'young' ? GROWTH.adult : GROWTH.max;
    const growSide = g.growth >= GROWTH.max ? 'MAX' : Math.floor(g.growth);
    const block = pairBlock(g, now);
    setHTML($('#tankName'), `${saleLockMark(g)}<b>${esc(g.name)}</b><span class="sex ${g.sex}">${sexMark(g)}</span><span class="pill ${status.cls}">${status.text}</span>`);
    setHTML($('#caseInfo'), `
      ${editing ? editPanel(g) : `<div class="actions">
        <button class="act primary care${tutGlow('feed')}" data-action="feedMenu">${ic('feed')}ごはん</button>
        <button class="act care${tutGlow('clean')}" data-action="clean">${ic('clean')}おそうじ</button>
        <button class="act care${tutGlow('handle')}" data-action="handle">${ic('hand')}ふれあう</button>
      </div>
      ${tutCoach(g)}
      ${newYear}
      ${recentHatch === g.id ? `<div class="actions hatch-choices">${compareButton(g)}${nextHatchButton(false)}</div>` : ''}
      ${careNote(now)}
      <div class="case-quick-actions">
        <button class="act" data-action="camera">写真を撮る</button>
        <button class="act" data-action="album">アルバム</button>
        <button class="act" data-action="profileCard">カード</button>
      </div>
      ${g.secretMorph === PHOENIX.id && L3.supported ? '<button class="act wide phoenix-replay" data-action="phoenixShow">炎の翼を見る</button>' : ''}
      <div class="activity-entry"><button class="act" data-action="careMenu">みんなのお世話</button><button class="act" data-action="walkStart">おさんぽ</button></div>
      ${sitterCard(now)}
      ${g.shedUntil ? '<button class="act wide mist" data-action="mist">しっとりケアで脱皮をうながす</button>' : ''}
      ${g.stuckShed ? '<button class="act wide mist" data-action="soak">ぬるま湯ケアで、のこった皮をとる</button>' : ''}
      ${installCard()}
      <div class="card gecko-card">
        <div class="gc-head">
          <div class="gc-title">
            <button class="gname" data-action="rename" aria-label="名前をかえる">${esc(g.name)} <span class="sex ${g.sex}">${sexMark(g)}</span></button>
            <div class="morph">${esc(morph)}</div>
          </div>
          <span class="pill ${status.cls}">${status.text}</span>
        </div>
        <div class="tags">
          <span class="tag">${STAGE_LABEL[st]}</span>
          <span class="tag">${weightOf(g)}g</span>
          <span class="tag">第${g.gen}世代</span>
          ${hets.map(h => `<span class="tag het">het ${h}</span>`).join('')}
        </div>
        ${phoenixLineNote(g)}
        <details class="traits" id="traits-${g.id}"${openTraits[g.id] ? ' open' : ''}>
          <summary>${g.secretMorph && !isYokozuna(g) ? '繁殖に使う特徴' : 'この子の見た目の遺伝'}</summary>
          ${traitTable(g)}
        </details>
        <div class="bars">
          ${bar('おなか', g.hunger, g.hunger < 25 ? 'var(--warn)' : 'var(--accent)')}
          ${bar('きれい', g.clean, g.clean < 35 ? 'var(--warn)' : 'var(--info)')}
          ${bar('なれ度', g.tame, 'var(--female)')}
          ${bar('せいちょう', g.growth / GROWTH.max * 100, 'var(--good)', growSide)}
        </div>
        ${weightCard(g)}
        ${isYokozuna(g) ? sumoWardrobe(g) : ''}
        ${healthCard(g)}
        ${datesCard(g)}
        <p class="muted small">${st === 'adult' ? (g.growth >= GROWTH.max ? 'りっぱなおとなです' : 'おとなになりました。ペアリングできます') : `${STAGE_LABEL[st === 'baby' ? 'young' : 'adult']}まで あと${fmtLeft((next - g.growth) / (GROWTH.perHour * speedX() * heatInfo(heatOf(g)).growth) * HOUR)}ほど（ごはんを食べていれば）`}${g.hunger === 0 ? ' ・ おなか0が続くと、しっぽの栄養を使って少しずつ体重が減ります' : g.hunger < 60 ? ' ・ 空腹になるにつれて成長がゆっくりになります' : ''}</p>
      </div>
      ${dailyCard()}
      ${studyCard()}

      <div class="actions sub">
        <button class="act ghost" data-action="viewGecko" data-id="${g.id}">${ic('look')}くわしく見る</button>
        <button class="act ghost" data-action="family" data-id="${g.id}">家系図を見る</button>
        <button class="act ghost" data-action="pairMenu">${ic('heart')}ペアリング${block ? '' : ' OK'}</button>
        <button class="act ghost" data-action="editStart">${ic('sofa')}もようがえ</button>
        ${saleLockButton(g)}
        <button class="act ghost" data-action="rehomeMenu" ${g.saleLocked ? 'disabled' : ''}>${ic('home')}里親に出す</button>
      </div>
      ${expoBanner()}
      <p class="tip"><b>まめちしき</b><span>${TIPS[tipIndex]}</span></p>`}`);
  }

  function renderEggs() {
    const now = Date.now();
    const temp = TEMPS.find(t => t.t === S.incTemp) || TEMPS[1];
    const gravids = S.geckos.filter(g => g.gravid);
    const full = !canLayClutch();
    const box = S.layBox || [], marked = box.length && box.every(e => e.marked);
    const layCard = box.length ? `<div class="card laybox">
        <b>産卵床に卵が ${box.length}こ あります</b>
        <p class="small">しめった土の中に産んだ卵です。インキュベーターに移してあげよう。</p>
        <div class="lay-eggs">${box.map(e => `<div class="egg-art">${A.egg(e.marked)}</div>`).join('')}</div>
        <div class="actions">
          <button class="act${marked ? '' : ' primary'}" data-action="eggMark" ${marked ? 'disabled' : ''}>① 上にしるしをつける</button>
          <button class="act${marked ? ' primary' : ''}" data-action="eggMove">② しるしを上にしたまま移す</button>
        </div>
      </div>` : '';
    const eggs = S.eggs.slice().sort((a, b) => a.hatchAt - b.hatchAt).map(e => {
      const ready = now >= e.hatchAt;
      const p = clamp((now - e.laidAt) / (e.hatchAt - e.laidAt) * 100);
      const seed = strHash(e.id);
      return `<div class="egg-card${ready ? ' ready' : p > 80 ? ' soon' : ''}">
        <div class="egg-nest" style="--delay:-${seed % 4700}ms;--lean:${seed % 13 - 6}deg">
          <canvas width="320" height="192" aria-hidden="true" data-seed="${seed}"></canvas>
          <div class="egg-art">${A.egg(e.marked, seed, ready)}</div>
        </div>
        <div class="egg-meta">
          <b>${esc(e.mom)} × ${esc(e.dad)}</b>
          <small class="muted">${e.temp}℃ ・ 第${e.gen}世代</small>
          ${phoenixLineNote(e)}
          ${ready ? `<small class="egg-call">もうすぐあえるよ！</small><button class="act primary sm" data-action="hatch" data-id="${e.id}">ふ化させる</button>`
            : `<span class="meter"><i style="--v:${p.toFixed(1)}%;--c:var(--accent)"></i></span><small class="muted">あと${fmtLeft(e.hatchAt - now)}</small><button class="act ghost sm" data-action="candle" data-id="${e.id}">ライトで見る</button>`}
        </div></div>`;
    }).join('');
    setHTML($('#view-eggs'), `
      <div class="card pair-entry"><h2 class="h2">ペアリング</h2><p class="small">親の組み合わせと、生まれる子の予想をここから確認できます。</p><div class="pair-entry-actions"><button class="act primary" data-action="pairPlanner" data-mode="parents">親からえらぶ</button><button class="act" data-action="pairPlanner" data-mode="target">生まれる子から探す</button></div></div>
      <button class="act wide" data-action="breedingGoals">保存した繁殖の目標（${S.breedingGoals.length}/5）</button>
      ${layCard}
      <h2 class="h2">インキュベーター <small class="muted">${S.eggs.length} / ${S.incubatorSlots}</small></h2>
      <div class="card">
        <div class="label" id="tempLabel">温度（次に産まれる卵から）</div>
        <div class="seg" role="radiogroup" aria-labelledby="tempLabel">${TEMPS.map(t => `<button role="radio" aria-checked="${t.t === S.incTemp}" class="${t.t === S.incTemp ? 'on' : ''}" data-action="temp" data-t="${t.t}"><b>${t.label}</b><small>${t.note}</small></button>`).join('')}</div>
        <p class="muted small">レオパは卵の温度で性別が決まります。${temp.label}だと約${fmtLeft(realDays(temp.days))}でふ化します（いまは${speedX()}倍速）。</p>
      </div>
      ${gravids.length ? `<div class="card soft">${gravids.map(g => `<div>♀ ${esc(g.name)} が抱卵中 ・ ${full ? 'インキュベーターが空くのを待っています' : `産卵まで あと${fmtLeft(g.gravid.layAt - now)}`}</div>`).join('')}</div>` : ''}
      ${eggs ? `<div class="egg-grid">${eggs}</div>` : `<div class="card empty"><div class="egg-art">${A.egg()}</div><p>まだ卵はありません。<br>アダルトのオスとメスを「ペアリング」してみよう。</p></div>`}
      ${S.eggs.some(e => now >= e.hatchAt) && S.geckos.length >= S.cases ? '<p class="notice">ケースがいっぱいです。ショップでケースを増やすか、里親に出してからふ化させよう。</p>' : ''}`);
    for (const canvas of document.querySelectorAll('.egg-nest canvas:not([data-painted])')) {
      const seed = Number(canvas.dataset.seed);
      canvas.getContext('2d').drawImage(A.nestSurface(), seed % 192, seed % 320, 320, 192, 0, 0, 320, 192);
      canvas.dataset.painted = '1';
    }
  }

  let dexHTML = '', achievementsOpen = false;
  const SHOW_TROPHY_IMAGES = { local: 'assets/expo/show-local.webp', region: 'assets/expo/show-region.webp', nation: 'assets/expo/show-nation.webp' };

  // ======================================================
  // 品評会：その日の部門で審査。1匹につき1日1回まで
  // ======================================================
  const SHOW_LEVELS = [
    { id: 'local', name: '町の品評会', mark: '初級', mean: 46, reward: 30, note: 'はじめての出場にぴったり' },
    { id: 'region', name: '地方大会', mark: '中級', mean: 62, reward: 60, note: '血統のいい子がそろう' },
    { id: 'nation', name: '全国大会', mark: '上級', mean: 77, reward: 100, note: 'トップブリーダーの子が集まる' },
  ];
  // これまでの採点を下限にする。丸めは星の表示と最終点の計算でそれぞれ行う。
  const P0 = x => x.poly || {};
  const rareGenes = x => 30 + ['alb', 'ecl', 'bliz', 'bell'].reduce((n, k) => n + (x.genes[k] === 2 ? 16 : 0), 0)
    + x.genes.snow * 9 + giantOf(x) * 6;
  const monoPoints = (x, yellow) => (x.genes.snow ? 45 : 0) + (x.genes.snow === 2 ? 15 : 0)
    + (x.genes.ecl === 2 ? 10 : 0) + (100 - yellow) * 0.3 + (x.genes.bliz === 2 ? 10 : 0);
  const SHOW_THEMES = [
    { id: 'orange', name: 'オレンジ部門', point: '体としっぽに出るオレンジのあざやかさ', baseline: x => x.tang * 0.65 + P0(x).carrot * 0.35 },
    { id: 'hypo', name: 'すっきり部門', point: '体と頭の斑点の少なさ。無地のブリザードは満点', baseline: x => (100 - P0(x).spots) * 0.6 + (100 - P0(x).head) * 0.4 },
    { id: 'pattern', name: 'パターン部門', point: '模様の乱れや斑点の迫力、細かな斑点の集まり', baseline: x => P0(x).aberrant * 0.6 + P0(x).blotch * 0.4 },
    { id: 'lav', name: 'ラベンダー部門', point: 'ラベンダー色の濃さ（黄色はひかえめに）', baseline: x => P0(x).lav * 0.8 + (100 - x.tang) * 0.2 },
    { id: 'mono', name: 'モノトーン部門', point: 'マックスノーなどの白と黒のコントラスト', baseline: x => monoPoints(x, x.tang) },
    { id: 'rare', name: '総合部門', point: 'モルフの珍しさ、色や模様の組み合わせ、体格', baseline: x => rareGenes(x) + Math.max(x.tang, P0(x).carrot, 100 - P0(x).spots, P0(x).aberrant, P0(x).lav) * 0.3 },
  ];
  // 固定の姿は、その子自身が発見済みのときだけ評価する。親の血統や解禁状況から推測しない。
  const SHOW_SPECIAL = {
    gold: { orange: [95, 'しっぽまで続く金色'], hypo: [100, '斑点のない金色'], rare: [95, '全身をつつむ金色'] },
    prism: { pattern: [95, '虹色のグラデーション'], rare: [100, '5つの遺伝子の組み合わせ'] },
    stardust: { pattern: [100, '星空の模様'], rare: [95, '夜空に浮かぶ星の輝き'] },
    phoenix: { orange: [100, '体としっぽを走る炎'], rare: [100, '世代をこえてつないだ血統'] },
    yokozuna: { rare: [100, '150gをこえた大きな体格'] },
  };
  // 図鑑と同じ判定を使う。全図鑑の検索や、欠けた値を乱数で補う処理は採点中に行わない。
  const nightEntry = G.targetEntry('ブラックナイト'), galaxyEntry = G.targetEntry('ギャラクシー');
  const shtctbEntry = G.targetEntry('SHTCTB'), sunglowEntry = G.targetEntry('サングロー');
  function showRating(g, th) {
    const id = th.id, p = P0(g), genes = g.genes;
    let value = clamp(th.baseline(g)), highlight = '';
    // 特徴が重なっても足し合わせず、一番高い評価とその理由を残す。
    function consider(points, reason) {
      if (points >= value) { value = clamp(points); highlight = reason; }
    }
    const special = SHOW_SPECIAL[g.secretMorph];
    if (!special || isYokozuna(g)) {
      if (id === 'hypo') {
        if (genes.bliz === 2) consider(100, '体も頭も無地');
        else if (genes.snow !== 2 && p.aberrant < G.THRESH.jungle) {
          // 3Dで斑点が消える境界。帯模様や、細かな点が必ず出るスノー系には適用しない。
          const body = p.spots < G.THRESH.superHypo, head = p.head < G.THRESH.baldy;
          if (body || head) consider((body ? 100 : 100 - p.spots) * 0.6 + (head ? 100 : 100 - p.head) * 0.4,
            body && head ? '体も頭も無地' : body ? '体に斑点なし' : '頭に斑点なし');
        }
      }
      // 地色が固定される組み合わせでは、表に出ないタンジェリン度で減点しない。
      if (genes.snow === 2 || (genes.bliz === 2 && genes.alb === 2)) {
        if (id === 'mono') consider(monoPoints(g, 0), '黄色のない地色');
        if (id === 'lav') consider(p.lav * 0.8 + 20, '黄色のない地色');
      }
      if (id === 'pattern' && galaxyEntry.test(genes, g.tang, p)) consider((100 + p.spots) / 2, '細かな斑点がびっしり');
      if (id === 'rare') {
        if (giantOf(g) === 1) consider(50, '大きな体格');
        if (giantOf(g) === 2) {
          const line = giantLineOf(g);
          consider(60 + line * 5, line ? '大型化 ' + line + '段階' : 'とても大きな体格');
        }
        if (nightEntry.test(genes, g.tang, p)) consider(p.mel, '全身の黒さ');
        if (galaxyEntry.test(genes, g.tang, p)) consider(rareGenes(g) + p.spots * 0.3, '白い地に広がる細かな斑点');
        if (sunglowEntry.test(genes, g.tang, p)) consider((g.tang + 100 - p.spots) / 2, '斑点の少ないオレンジ');
        if (shtctbEntry.test(genes, g.tang, p)) consider((g.tang + p.carrot + 100 - p.spots + 100 - p.head) / 4, '4つの特徴がそろった姿');
      }
    }
    if (special?.[id]) consider(...special[id]);
    return { value, highlight };
  }
  const RIVALS = ['ヤモリ堂', '荒野レプタイルズ', 'ひだまりブリーダーズ', 'しっぽ工房', 'みかん畑ファーム', 'ガラス屋さん', 'ナイトゲッコー', 'さばくのおうち', 'こもれびレプ', 'ぷにぷに舎'];
  const RNAMES = ['コハク', 'ネロ', 'ルビー', 'ソラ', 'マシュ', 'カカオ', 'ユキ', 'ヒノキ', 'モモ', 'ジン', 'アオ', 'キナ', 'レモ', 'ハク'];
  const strHash = str => { let h = 2166136261; for (const c of str) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; } return h; };
  const lvOf = x => x === 'champ' ? CHAMP : SHOW_LEVELS[Number(x)];
  const themeOf = (lv, day) => SHOW_THEMES[(strHash(day + lv.id) >>> 3) % SHOW_THEMES.length];
  // コンディション：おなか・きれい・なれ度・体の大きさ
  function showCond(g) {
    return (g.hunger >= 60 ? 5 : g.hunger >= 35 ? 2 : 0) + (g.clean >= 60 ? 5 : g.clean >= 35 ? 2 : 0) + Math.min(5, g.tame / 20) + Math.min(5, g.growth / GROWTH.max * 5) + (stageOf(g) === 'young' ? -12 : 0);
  }
  function showScore(g, th, day) {
    const { value, highlight } = showRating(g, th);
    const appearance = value * 0.85, cond = showCond(g);
    const r = prngApp(strHash(day + g.id + th.id));
    const luck = (r() - 0.5) * 8;
    return { base: Math.round(value), highlight, appearance: Math.round(appearance), cond: Math.round(cond), luck: Math.round(luck), total: Math.round(appearance + cond + luck) };
  }
  function prngApp(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function showBlock(g, day) {
    if (stageOf(g) === 'baby') return 'ベビーはまだ出られません';
    if (g.showDay === day) return '今日はもう出場しました';
    return '';
  }
  const showStars = base => clamp(Math.round(base / 20), 1, 5);
  const starText = n => '★'.repeat(n) + '☆'.repeat(5 - n);
  const showHighlight = text => text ? `<small class="show-highlight">${esc(text)}</small>` : '';
  function showRows(lv, th, day) {
    return S.geckos.map(g => {
      const why = lv === CHAMP ? (stageOf(g) === 'baby' ? 'ベビーはまだ出られません' : '') : showBlock(g, day);
      const { value, highlight } = showRating(g, th), base = Math.round(value);
      return { g, why, base, highlight, stars: showStars(base), group: !why ? 0 : g.showDay === day ? 2 : 1 };
    }).sort((a, b) => a.group - b.group || b.base - a.base);
  }
  // 個別・まとめてのどちらでも同じ対戦相手、賞金、成績、アルバム記録を使う。
  function judgeShow(g, lv, th, day) {
    const champ = lv === CHAMP;
    if (champ) { const E = expoState(Date.now()), info = expoInfo(Date.now()); if (!E || !info || !info.open || E.champ) return null; E.champ = true; }
    else g.showDay = day;
    const me = showScore(g, th, day);
    // 得点は大会の格には依存しない。個体ごとに同じ部門の総合点だけを比較する。
    const previous = g.showBest?.[th.id];
    if (previous == null || me.total > previous) {
      g.showBest ||= {};
      g.showBest[th.id] = me.total;
    }
    // ライバルは、大会の格に合わせた点数
    const r = prngApp(strHash(day + lv.id + g.id + 'rivals'));
    const rivals = [0, 1, 2, 3].map(() => {
      const z = (r() + r() + r() - 1.5) * 2;
      return { name: `${RIVALS[Math.floor(r() * RIVALS.length)]}の「${RNAMES[Math.floor(r() * RNAMES.length)]}」`, total: Math.round(lv.mean + z * 6) };
    });
    const all = rivals.concat([{ name: g.name, total: me.total, me: true }]).sort((a, b) => b.total - a.total || (a.me ? -1 : 1));
    const rank = all.findIndex(x => x.me) + 1;
    const coins = rank === 1 ? lv.reward : rank === 2 ? Math.round(lv.reward * (champ ? 0.4 : 0.3)) : rank === 3 ? (champ ? 30 : 5) : 0;
    S.coins += coins;
    if (rank === 1) { S.showRec = S.showRec || {}; S.showRec[lv.id] = (S.showRec[lv.id] || 0) + 1; memo(g, `${lv.name}の${th.name}で優勝した！`, true); }
    if (champ && rank <= 3) { const d0 = new Date(); S.trophies = (S.trophies || []).concat([{ rank, name: g.name, theme: th.name, date: `${d0.getMonth() + 1}/${d0.getDate()}` }]); }
    else if (rank <= 3) memo(g, `${lv.name}の${th.name}で${rank}位になった`);
    const d = new Date();
    S.shows = (S.shows || []).concat([{ name: g.name, rank, score: me.total, lv: lv.name, theme: th.name, coins, date: `${d.getMonth() + 1}/${d.getDate()}` }]).slice(-30);
    return { rank, coins, all, me, previous };
  }
  // 同じ組に同名の子がいる場合は、確認と結果にお世話グループと同じ一覧番号を添える。
  function showLabels(group) {
    const seen = new Set(), same = new Set();
    for (const g of group) {
      const key = nameIdentity(g.name);
      if (seen.has(key)) same.add(key);
      seen.add(key);
    }
    const labels = new Map();
    S.geckos.forEach((g, i) => labels.set(g, same.has(nameIdentity(g.name)) ? `${g.name} #${i + 1}` : g.name));
    return labels;
  }
  function showBatchResults(lv, th, stars, ranks, total, results) {
    // 全員の審査と保存を終えたあと、表示用の配列だけを並べ替える。
    const priority = r => r.rank <= 3 ? 0 : r.improved ? 1 : 2;
    results.sort((a, b) => priority(a) - priority(b) || a.rank - b.rank || b.score - a.score);
    const groups = [
      ['全員', results],
      ['入賞', results.filter(r => r.rank <= 3)],
      ['自己ベスト', results.filter(r => r.improved)],
    ];
    openSheet(`<p class="eyebrow">${lv.name} ・ ${th.name}</p>
      <h3 class="sheet-title">${results.length}匹の審査結果</h3>
      <div class="show-summary"><span class="show-stars">${starText(stars)}</span><b>合計 ${total} コイン</b></div>
      <div class="show-rec">${ranks.slice(1).map((count, i) => `<div><small>${i + 1}位</small><b>${count}匹</b></div>`).join('')}</div>
      <div class="show-picks" role="group" aria-label="審査結果の絞り込み">${groups.map(([label, rows], i) =>
        `<button aria-pressed="${i === 0}" ${rows.length ? '' : 'disabled'}>${label}<b>${rows.length}匹</b></button>`).join('')}</div>
      <p class="muted small">自己ベストは、この子が同じ部門で前の最高点をこえたときに付きます。</p>
      <div class="list" id="showList"></div>
      <div class="show-done"><button class="act primary wide" data-action="closeSheet">とじる</button></div>`, { focus: false });
    const buttons = [...document.querySelectorAll('.show-picks button')];
    function display(i) {
      buttons.forEach((b, j) => b.setAttribute('aria-pressed', j === i));
      fillList($('#showList'), groups[i][1], r => `<div class="row static show-placing">
        <b class="place rank-${r.rank}">${r.rank}位</b>
        <span class="row-main"><b>${esc(r.name)}</b>${r.improved ? `<small class="show-new-best">自己ベスト　<span>${r.previous}点 → ${r.score}点</span></small>` : `<small>${r.score}点</small>`}${showHighlight(r.highlight)}</span>
        <span class="row-side price">${r.coins}</span></div>`, 0, 20);
    }
    buttons.forEach((b, i) => b.onclick = () => display(i));
    display(0);
  }
  function showPage() {
    const day = todayKey();
    const rec = S.showRec || {};
    const cards = SHOW_LEVELS.map((lv, i) => {
      const th = themeOf(lv, day);
      return `<div class="card show-card lv${i}">
        <div class="show-head"><span class="pill ${['good', 'info', 'pink'][i]}">${lv.mark}</span><b>${lv.name}</b><span class="row-side price">${lv.reward}</span></div>
        <p class="show-theme">今日の部門：<b>${th.name}</b></p>
        <p class="muted small">審査のポイント：${th.point}</p>
        <p class="muted small">${lv.note} ・ 優勝 ${lv.reward}コイン / 2位 ${Math.round(lv.reward * 0.3)}コイン</p>
        <button class="act primary sm" data-action="showMenu" data-lv="${i}">エントリーする</button>
      </div>`;
    }).join('');
    const hist = (S.shows || []).slice(-8).reverse();
    return `<p class="muted small">毎日、大会ごとに審査される部門がかわります。育てた子の「らしさ」と、ふだんのお世話（おなか・きれい・なれ度・体の大きさ）で審査されます。同じ子が出られるのは1日1回まで。</p>
      ${cards}
      <h3 class="h3">これまでの成績</h3>
      <div class="show-rec">${[...SHOW_LEVELS, { id: 'champ', name: 'チャンピオン大会' }].map(lv => `<div><small>${lv.name}</small><b>${(rec[lv.id] || 0)}</b><small>回優勝</small></div>`).join('')}</div>
      ${hist.length ? `<div class="list">${hist.map(h => `<div class="row static"><span class="row-main"><b>${esc(h.name)} ・ ${h.rank}位</b><small>${esc(h.lv)} ${esc(h.theme)} ・ ${h.score}点 ・ ${esc(h.date)}</small></span><span class="row-side">${h.rank === 1 ? '<span class="pill good">優勝</span>' : h.coins ? '+' + h.coins : ''}</span></div>`).join('')}</div>` : '<p class="muted small">まだ出場していません。</p>'}
      <div class="card guide"><h3 class="h3">品評会のコツ</h3>
        <p>★は部門ごとの基礎点で決まります。30点で★2、50点で★3、70点で★4、90点で★5です。</p>
        <p>すっきり部門では無地のブリザードが満点。総合部門ではブラックナイトの黒さや、何代もかけて育てた大きな体格も評価されます。</p>
        <p>最終点は、基礎点の85%にお世話と当日の調子を足すので、100点をこえることもあります。計算には表示前の小数を使い、最後に四捨五入します。</p>
        <p>ふだんのお世話も点数に入ります。ごはんとおそうじをすませて、なれ度の高い子で出場しよう。ヤングも出られますが、アダルトのほうが有利です。</p>
        <p>上の大会で勝つには、目的の特徴を強めるように何代もブリードして、血統を作っていくのが近道です。</p></div>`;
  }
  // ---- モルフの作り方ガイド（図鑑の下に出す）
  // type：基本・ライン（見た目の遺伝）・劣性・共優性・組み合わせ
  const MORPH_GUIDE = {
    'ノーマル': { type: '基本', cond: '単一遺伝子のモルフ（マックスノー・アルビノ・エクリプス・ブリザード）を見た目に持っていない子。', how: ['お店にいつもいます。はじめの2匹のうち何匹かもノーマルです。'], tip: '野生のレオパにいちばん近い姿。黄色い体に黒い斑点があります。' },
    'ハイイエロー': { type: 'ライン', cond: 'ノーマルで、タンジェリン度が40以上。', how: ['黄色やオレンジの強い子を親に選びます。', '子は両親のタンジェリン度の平均くらいになります。'], tip: 'お店の子にもよくいます。' },
    'タンジェリン': { type: 'ライン', cond: 'タンジェリン度が70以上。', how: ['タンジェリン度の高いオスとメスを掛けあわせます。', '生まれた子の中で、いちばんオレンジの濃い子を次の親にします。', 'これを何代かくり返すと、少しずつ濃くなります。'], tip: '子は両親の平均くらい。たまに大きくぶれるので、たくさん産ませるほどチャンスが増えます。' },
    'ハイポ': { type: 'ライン', cond: '斑点の量が22未満（ブリザード以外）。', how: ['斑点の少ないオスとメスを選んで掛けあわせます。', '子の中から、斑点の少ない子を残して親にします。'], tip: '「くわしく見る」の見た目の遺伝で、斑点の量を確かめよう。' },
    'スーパーハイポ': { type: 'ライン', cond: '斑点の量が8未満（体の斑点がほとんどない）。', how: ['ハイポ同士を掛けあわせます。', '生まれた子の中から、さらに斑点の少ない子を選びます。'], tip: 'しっぽの斑点は少し残ります。' },
    'キャロットテール': { type: 'ライン', cond: 'しっぽのオレンジが50以上。', how: ['しっぽの付け根がオレンジの子を選んで掛けあわせます。', 'オレンジが長く濃い子を親に残していきます。'], tip: '' },
    'SHTCTB': { type: 'ライン', cond: '次の4つを全部そろえた子。スーパーハイポ（斑点の量8未満）・タンジェリン（タンジェリン度70以上）・キャロットテール（しっぽのオレンジ50以上）・ボールディ（頭の斑点10未満）。', how: ['まずはタンジェリンとキャロットテールを強くします。', 'その血統の中で、斑点と頭の斑点が少ない子を選びつづけます。', '4つの値を見ながら、いちばん条件に近い子同士を何代も掛けあわせます。'], tip: 'ラインブリードの頂点。根気よく選別しよう。' },
    'ジャングル': { type: 'ライン', cond: '模様の乱れが60〜81。', how: ['模様の乱れが大きい子を選んで掛けあわせます。'], tip: '斑点が不規則につながった模様になります。' },
    'ストライプ': { type: 'ライン', cond: '模様の乱れが82以上。', how: ['ジャングルの中から、さらに乱れの大きい子を選んで掛けあわせます。'], tip: '背中にすじ模様が出ます。' },
    'ブラックナイト': { type: 'ライン', cond: '黒さが85以上。アルビノ（トレンパーアルビノを見た目に持つ子）には出ません。', how: ['今週の特別入荷で、黒さの強い血統の子が来ることがあります。', '黒さの高い子同士を掛けあわせ、いちばん黒い子を親に残していきます。'], tip: '本物でもとても珍しい、何代もかけて作られた黒いレオパです。' },
    'ラベンダー': { type: 'ライン', cond: 'ラベンダーが70以上。', how: ['紫がかった灰色が強く出ている子を選んで掛けあわせます。'], tip: 'おとなになっても帯のあとに紫色が残ります。' },
    'マックスノー': { type: '共優性', cond: 'マックスノーの遺伝子を1つ持つ。', how: ['マックスノー × ノーマル で、子の 50% がマックスノーです。'], tip: 'はじめの2匹の候補に、マックスノーのメスがいます。' },
    'スーパーマックスノー': { type: '共優性', cond: 'マックスノーの遺伝子を2つ持つ。', how: ['マックスノー × マックスノー で、子の 25%。', 'スーパーマックスノー × マックスノー なら 50% です。'], tip: '目が真っ黒になり、体は白っぽくなります。' },
    'トレンパーアルビノ': { type: '劣性', cond: 'アルビノの遺伝子を2つ持つ。', how: ['アルビノ × アルビノ → 子の 100%', 'アルビノ × het アルビノ → 50%', 'het アルビノ × het アルビノ → 25%（のこりの子も het かもしれない）'], tip: 'はじめの2匹の候補に、het アルビノの子がいます。斑点が黒ではなく茶色になります。' },
    'エクリプス': { type: '劣性', cond: 'エクリプスの遺伝子を2つ持つ。', how: ['het エクリプス同士を掛けあわせると 25%。', 'エクリプス同士なら 100% です。'], tip: '目が真っ黒になります。はじめの2匹の候補に、het エクリプスのオスがいます。' },
    'ブリザード': { type: '劣性', cond: 'ブリザードの遺伝子を2つ持つ。', how: ['今週の特別入荷で、ブリザードの子が来ることがあります。', 'ブリザード × het ブリザード で 50%、het 同士なら 25% です。'], tip: '模様がまったくなくなります。' },
    'マックスノー トレンパーアルビノ': { type: '組み合わせ', cond: 'マックスノー（1つ）＋ トレンパーアルビノ（2つ）。', how: ['まずアルビノを作ります。', 'マックスノー het アルビノ × アルビノ を掛けあわせると、子の 25% がこの組み合わせになります。'], tip: '通称スノーアルビノ。' },
    'スーパーマックスノー トレンパーアルビノ': { type: '組み合わせ', cond: 'マックスノー（2つ）＋ トレンパーアルビノ（2つ）。', how: ['マックスノー アルビノ同士を掛けあわせると、子の 25%。'], tip: '' },
    'マックスノー エクリプス': { type: '組み合わせ', cond: 'マックスノー（1つ）＋ エクリプス（2つ）。', how: ['エクリプスとマックスノーを掛けあわせて、マックスノー het エクリプスを作ります。', 'それとエクリプスを掛けあわせると、子の 25%。'], tip: '' },
    'トータルエクリプス': { type: '組み合わせ', cond: 'マックスノー（2つ）＋ エクリプス（2つ）。', how: ['マックスノー エクリプス同士を掛けあわせると、子の 25%。'], tip: '全身が白っぽく、目が真っ黒になります。' },
    'レッドアイアルビノ': { type: '組み合わせ', cond: 'トレンパーアルビノ（2つ）＋ エクリプス（2つ）。', how: ['アルビノ × エクリプス で、両方の het を持つ子を作ります。', 'その子同士を掛けあわせると、子の 1/16（約6%）。', 'アルビノ het エクリプス同士なら 25% に上がります。'], tip: '目がルビーのような赤になります。' },
    'ラプター': { type: '組み合わせ', cond: 'レッドアイアルビノで、タンジェリン度70以上。', how: ['レッドアイアルビノを作ります。', 'オレンジの濃い子と掛けあわせて、タンジェリン度を上げていきます。'], tip: '単一遺伝子と見た目の遺伝の両方が必要です。' },
    'ブレイジングブリザード': { type: '組み合わせ', cond: 'トレンパーアルビノ（2つ）＋ ブリザード（2つ）。', how: ['アルビノ × ブリザード で、両方の het を持つ子を作ります。', 'その子同士を掛けあわせると、子の 1/16（約6%）。'], tip: '模様のない、黄色っぽい白い体になります。' },
    'ジャイアント': { type: '共優性', cond: 'ジャイアントの遺伝子を1つ持つ。体の大きさの遺伝子で、色や模様は変わりません。', how: ['ジャイアント × ノーマル で、子の 50% がジャイアントです。', 'お店にときどき入荷します。'], tip: 'おとなになると、ふつうの子よりひとまわり大きく、体重も重くなります。' },
    'スーパージャイアント': { type: '共優性', cond: 'ジャイアントの遺伝子を2つ持つ。', how: ['ジャイアント × ジャイアント で、子の 25%。', 'スーパージャイアント × ジャイアント なら 50% です。'], tip: '今週の特別入荷に来ることがあります。とても大きく育ちます。' },
    'ベルアルビノ': { type: '劣性', cond: 'ベルアルビノの遺伝子を2つ持つ。', how: ['het ベルアルビノ同士で 25%、ベルアルビノ同士なら 100%。', 'トレンパーアルビノとは別の遺伝子です。トレンパー × ベルの子はアルビノになりません（両方の het になります）。'], tip: 'トレンパーより明るく、ピンクがかった体と目になります。' },
    'レーダー': { type: '組み合わせ', cond: 'ベルアルビノ（2つ）＋ エクリプス（2つ）。', how: ['ベルアルビノ × エクリプス で、両方の het を持つ子を作ります。', 'その子同士を掛けあわせると、子の 1/16（約6%）。', 'ベルアルビノ het エクリプス同士なら 25% です。'], tip: '今週の特別入荷やショーの即売に、近道になる子が来ることがあります。目が赤くなります。' },
    'サングロー': { type: '組み合わせ', cond: 'トレンパーアルビノ（2つ）＋ スーパーハイポ（斑点の量8未満）＋ タンジェリン（タンジェリン度70以上）。', how: ['アルビノの子と、斑点が少なくオレンジの濃い子を掛けあわせます。', '生まれた het アルビノの子の中から、斑点が少なくオレンジの濃い子を選びます。', 'その子同士を掛けあわせ、アルビノで条件をそろえた子を探します。'], tip: '斑点のない、あざやかなオレンジ一色のレオパ。キャロットテールもそろうと、さらに豪華です。' },
    'ギャラクシー': { type: '組み合わせ', cond: 'スーパーマックスノー（2つ）＋ エクリプス（2つ）＋ 斑点の量が70以上。', how: ['まずトータルエクリプス（スーパーマックスノー エクリプス）を作ります（作り方は「トータルエクリプス」を見てね）。', 'その中から、斑点の多い子どうしを選んで掛けあわせていきます。'], tip: '白〜淡いピンクの地に、小さな黒い点がゴマのようにびっしり。手足は点のない白（ハイソックス）、鼻先はピンクがかった白に抜け、目は真っ黒です。もともとはトータルエクリプスを、ブリーダーのロン・トレンパー氏が選別して作った血統です。' },
    'ディアブロブランコ': { type: '組み合わせ', cond: 'トレンパーアルビノ・エクリプス・ブリザードの3つとも2つずつ。', how: ['レッドアイアルビノとブレイジングブリザードをそれぞれ作ります。', '掛けあわせて、3つ全部の遺伝子を持つ子を作り、さらに掛けあわせます。'], tip: '図鑑でいちばんむずかしいモルフ。何代もかかります。' },
  };
  let dexOnlyFound = false;
  const dexSilhouettes = new Map();
  function filterDex() {
    let count = 0;
    for (const card of document.querySelectorAll('.dex-card')) {
      card.hidden = dexOnlyFound && card.dataset.found !== 'true';
      if (!card.hidden) count++;
    }
    const result = $('#dexResult'), text = `${count}種類を表示`;
    if (result && result.textContent !== text) result.textContent = text;
    const toggle = $('#dexFoundFilter'); if (toggle) toggle.setAttribute('aria-pressed', String(dexOnlyFound));
    const secrets = $('#secretDex');
    if (secrets) {
      for (const card of secrets.querySelectorAll('.secret-dex-entry')) card.hidden = dexOnlyFound && card.dataset.found !== 'true';
      secrets.hidden = !secrets.querySelector('.secret-dex-entry:not([hidden])');
    }
  }
  ACTIONS.dexFoundFilter = () => { dexOnlyFound = !dexOnlyFound; filterDex(); };
  ACTIONS.dexDetail = t => {
    const d = G.DEX.find(x => x.id === t.dataset.id); if (!d) return;
    const got = !!S.dex[d.id], M = MORPH_GUIDE[d.id];
    const look = { ...d.rep, stage: 'adult', seed: 1000 + G.DEX.indexOf(d) * 7919 };
    openSheet(`<div class="viewer-sheet dex-detail">
      <p class="eyebrow">モルフ図鑑 · ${got ? '登録済み' : '未登録'}</p>
      <h3 class="morph big">${esc(d.name)}</h3>
      ${got && L3.supported ? viewAngles : ''}
      <div class="viewer3d${got ? '' : ' dex-unfound'}" id="dexViewer">${got && L3.supported ? '' : A.gecko(look, { stage: 'adult' })}</div>
      <p class="muted small">${got ? '代表的な成体の見た目です。同じモルフでも、色や柄には個体差があります。' : 'おむかえやふ化で登録すると、姿をじっくり見られます。'}</p>
      <div class="card guide"><h4 class="h3">見た目の特徴</h4><p>${esc(d.hint)}</p></div>
      ${M ? `<div class="card guide"><h4 class="h3">条件と作り方</h4><p><b>${esc(M.type)}</b> · ${esc(M.cond)}</p><ol>${M.how.map(h => `<li>${esc(h)}</li>`).join('')}</ol>${M.tip ? `<p>${esc(M.tip)}</p>` : ''}</div>` : ''}
      <button class="act primary wide" data-action="dexGoal" data-target="${esc(d.id)}">繁殖の目標にする</button><button class="act wide" data-action="closeSheet">図鑑に戻る</button></div>`);
    if (got && L3.supported) viewer = L3.createViewer($('#dexViewer'), look);
  };
  function secretConditions(m) {
    const fields = m.traits?.map(({ key, min, max }) => {
      const label = key === 'tang' ? 'タンジェリン度' : key === 'spots' && Number.isFinite(max) ? '体の斑点' : G.POLY.find(t => t.key === key).name;
      return `<div><dt>${label}</dt><dd>${Number.isFinite(max) ? (max - 1) + '以下' : min + '以上'}</dd></div>`;
    });
    return `<p>${esc(m.condition)}</p>${fields ? `<dl class="secret-rules">${fields.join('')}</dl>`
      : m.loci ? `<ul class="secret-loci">${m.loci.map(key => `<li>${esc(G.LOCI.find(l => l.key === key).name)}</li>`).join('')}</ul>` : ''}`;
  }
  function secretLook(m) {
    if (m.id === YOKOZUNA.id) {
      const g = S.geckos.find(isYokozuna) || Object.values(S.familyRecords || {}).find(isYokozuna);
      if (g) return { genes: G.normGenes(g.genes), tang: g.tang, poly: g.poly, seed: g.seed || 1, stage: 'adult', secretMorph: m.id, sumoWear: sumoWearOf(g), dohyoForm: dohyoFormOf(g) };
    }
    return { genes: G.normGenes({}), tang: 0, seed: 1, stage: 'adult', secretMorph: m.id };
  }
  function secretDexSection() {
    const entries = G.SECRET_MORPHS.map(m => S.secretDex[m.id]
      ? `<button type="button" class="secret-dex-entry secret-dex-found" data-found="true" data-action="secretDexDetail" data-id="${m.id}">
        <span class="secret-dex-portrait"${secretArtAttr(m.id)}>${portrait(secretLook(m), 'adult', '')}</span>
        <b>${esc(m.name)}</b><span aria-hidden="true">›</span></button>`
      : `<article class="secret-dex-entry" data-found="false"><h4>${secretGoalName(m)}</h4>${secretConditions(m)}
        <button class="act ghost sm wide" data-action="dexGoal" data-target="${m.id}">繁殖の目標にする</button></article>`);
    return `<section id="secretDex" class="secret-dex" aria-labelledby="secretDexTitle"><h3 class="h3" id="secretDexTitle">特別なモルフ</h3>${entries.join('')}</section>`;
  }
  ACTIONS.secretDexDetail = t => {
    const m = G.secretMorph(t.dataset.id);
    if (!m || !G.dexComplete(S.dex) || !S.secretDex[m.id]) return;
    const look = secretLook(m);
    openSheet(`<div class="viewer-sheet dex-detail">
      <p class="eyebrow">架空のモルフ</p><h3 class="morph big">${esc(m.name)}</h3>
      <div class="viewer3d" id="dexViewer"${secretArtAttr(m.id)}>${L3.supported ? '' : portrait(look, 'adult', m.name)}</div>
      ${L3.supported ? viewAngles : ''}<p class="secret-hint">${esc(m.hint)}</p>
      <div class="card guide"><h4 class="h3">${m.id === YOKOZUNA.id ? '発見の条件' : 'ふ化の条件'}</h4>${secretConditions(m)}</div>
      <button class="act primary wide" data-action="dexGoal" data-target="${m.id}">繁殖の目標にする</button>
      <button class="act wide" data-action="closeSheet">図鑑に戻る</button></div>`);
    if (L3.supported) viewer = L3.createViewer($('#dexViewer'), look);
  };
  function renderDex() {
    const dtab = S.dexTab || 'dex';
    const dtabs = `<div class="shop-tabs three" role="tablist">${[['dex', '図鑑'], ['show', '品評会'], ['rec', '実績']].map(([k, n]) => `<button role="tab" aria-selected="${dtab === k}" class="${dtab === k ? 'on' : ''}" data-action="dexTab" data-tab="${k}">${n}${k === 'rec' ? achBadge() : ''}</button>`).join('')}</div>`;
    if (dtab === 'rec') {
      const albums = Object.entries(S.albums || {}), page = $('#albumRows')?.dataset.page;
      const html = `<h2 class="h2">実績・アルバム</h2>${dtabs}
        <button class="gallery-entry" data-action="gallery"><span class="gallery-emblem" aria-hidden="true"></span>
          <span><b>わが家の展示室</b><small>今週のお題　${LeopaGallery.weekly().label}</small></span><span aria-hidden="true">›</span></button>
        ${albums.length ? `<h3 class="h3">思い出アルバム <small class="muted">${albums.length}匹</small></h3><div class="decor-inv" id="albumRows"></div>` : ''}<details class="achievement-fold" id="achievementFold" ${achievementsOpen ? 'open' : ''}><summary>実績 ${achBadge()}<small class="muted"><span class="fold-closed">押して見る</span><span class="fold-open">押して閉じる</span></small></summary>${achSection()}</details>${achievementSection()}${learnSection()}`;
      if (html !== dexHTML) { setHTML($('#view-dex'), html); dexHTML = html; }
      if (albums.length) albumList(albums, page);
      return;
    }
    if (dtab === 'show') {
      const html = `<h2 class="h2">品評会</h2>${dtabs}${showPage()}`;
      if (html !== dexHTML) { setHTML($('#view-dex'), html); dexHTML = html; }
      return;
    }
    const found = dexCount(), special = found === G.DEX.length ? secretDexSection() : '';
    const extra = Object.keys(S.names).filter(n => !G.DEX.some(d => d.name === n)).sort();
    const cards = G.DEX.map((d, i) => {
      const got = !!S.dex[d.id];
      const look = { ...d.rep, seed: 1000 + i * 7919 };
      if (!got && !dexSilhouettes.has(d.id)) dexSilhouettes.set(d.id, A.gecko(look, { stage: 'adult' }));
      const art = got ? portrait(look, 'adult', d.name) : dexSilhouettes.get(d.id);
      return `<button type="button" class="dex-card${got ? '' : ' locked'}" data-action="dexDetail" data-id="${esc(d.id)}" data-found="${got}" aria-label="${esc(d.name)}・${got ? '登録済み' : '未登録'}の詳細"><span class="dex-art">${art}</span><b>${esc(d.name)}</b><span class="dex-state">${got ? '✓ 登録済み' : '未登録 · 作り方を見る'}</span></button>`;
    }).join('');
    const html = `
      <h2 class="h2">モルフ図鑑 <small class="muted">${found} / ${G.DEX.length}</small></h2>
      ${dtabs}
      <div class="dex-progress" role="progressbar" aria-label="図鑑の達成度" aria-valuemin="0" aria-valuemax="${G.DEX.length}" aria-valuenow="${found}"><span style="width:${found / G.DEX.length * 100}%"></span></div>
      <div class="dex-search"><button class="chip" id="dexFoundFilter" data-action="dexFoundFilter" aria-pressed="false">登録済みだけ</button></div>
      ${special}
      <p class="muted small" id="dexResult" aria-live="polite"></p>
      <div class="dex-grid">${cards}</div>
      ${extra.length ? `<h3 class="h3">これまでに出会ったモルフ名 <small class="muted">${extra.length}種</small></h3><div class="tags">${extra.map(n => `<span class="tag">${esc(n)}</span>`).join('')}</div>` : ''}
      <details class="card guide">
        <summary>遺伝のきほん</summary>
        <p><b>劣性</b>（アルビノ・エクリプス・ブリザード）：両親から1つずつ、合わせて2つ受け継ぐと見た目に出ます。1つだけ持っている子は「het（ヘテロ）」と呼び、見た目は変わりませんが子どもに伝えられます。</p>
        <p><b>共優性</b>（マックスノー）：1つで見た目に出て、2つそろうと「スーパー」になります。</p>
        <p><b>見た目の遺伝</b>（タンジェリン度・斑点の量や大きさ・頭の斑点・しっぽのオレンジ・ラベンダー・模様の乱れ・黒さ）：子は両親の平均くらいになり、1匹ずつばらつきます。同じモルフ名でも見た目は1匹ずつちがいます。望む特徴の強い子を選んで掛けあわせ続けると、ハイポやキャロットテールなどの血統が作れます。</p>
      </details>`;
    if (html !== dexHTML) { setHTML($('#view-dex'), html); dexHTML = html; }
    filterDex();
  }

  function renderShop() {
    const now = Date.now();
    const offers = S.offers.map((o, i) => {
      const morph = nameOf(o);
      const hets = G.hets(o.genes);
      return `<div class="offer">
        <div class="offer-art" data-action="viewOffer" data-i="${i}">${portrait(o, stageOf(o), morph)}</div>
        <div class="offer-main">
          <b>${esc(morph)}</b>
          <small class="muted">${o.sex === 'M' ? '♂ オス' : '♀ メス'} ・ ${STAGE_LABEL[stageOf(o)]}</small>
          ${hets.length ? `<small class="het-line">${hets.map(h => 'het ' + h).join(' / ')}</small>` : ''}
          ${unseen(o) ? '<small class="new-line">図鑑にまだいない</small>' : ''}
          ${traitTable(o, true)}
          <button class="act sm" data-action="viewOffer" data-i="${i}">じっくり見る</button>
          <button class="act primary sm" data-action="buyGecko" data-i="${i}" ${S.coins < o.price || S.geckos.length >= S.cases ? 'disabled' : ''}>${o.price} コインでおむかえ</button>
        </div></div>`;
    }).join('');
    const tab = S.shopTab || 'leopa';
    const TABS = [['leopa', 'レオパ'], ['food', 'ごはん'], ['interior', 'インテリア'], ['other', 'そのほか']];
    const tabs = `<div class="shop-tabs" role="tablist">${TABS.map(([k, n]) => `<button role="tab" aria-selected="${tab === k}" class="${tab === k ? 'on' : ''}" data-action="shopTab" data-tab="${k}">${n}</button>`).join('')}</div>`;
    const sec = {
      leopa: () => `<h3 class="h3">おむかえ <small class="muted">次の入荷まで ${fmtLeft(S.offersAt - now)}</small></h3>
      ${specialCard()}
      ${offers ? `<div class="offers">${offers}</div>` : '<p class="muted">売り切れです。次の入荷をお待ちください。</p>'}
      <p class="muted small">コインは、お世話・ふ化・里親に出すことでもらえます。</p>
      ${ordersSection(now)}`,
      food: () => `<h3 class="h3">ごはん</h3>
      <div class="list">${Object.entries(FOODS).map(([k, F]) => `
        <button class="row" data-action="buyFood" data-kind="${k}" ${S.coins < F.price ? 'disabled' : ''}>
          <span class="row-art">${A.food(k)}</span>
          <span class="row-main"><b>${F.name} ${F.pack}${F.unit || '匹'}</b><small>いま ${S.food[k] || 0}${F.unit || '匹'} ・ ${F.desc}</small></span>
          <span class="row-side price">${F.price}</span>
        </button>`).join('')}
        <button class="row" data-action="buyCalc" ${S.coins < CALC.price ? 'disabled' : ''}>
          <span class="row-main"><b>カルシウムパウダー ${CALC.pack}回分</b><small>いま ${S.calc || 0}回分 ・ ごはんにまぶして骨を強く。足りないと骨が弱くなります</small></span>
          <span class="row-side price">${CALC.price}</span>
        </button></div>`,
      interior: () => `<div class="shop-tabs two interior-switch" role="group" aria-label="インテリアの種類"><button class="${interiorSection === 'decor' ? 'on' : ''}" data-action="interiorSection" data-section="decor" aria-pressed="${interiorSection === 'decor'}">家具</button><button class="${interiorSection === 'cage' ? 'on' : ''}" data-action="interiorSection" data-section="cage" aria-pressed="${interiorSection === 'cage'}">ケース</button></div>${interiorSection === 'cage' ? cageShop() : interiorShop()}`,
      other: () => {
        const price = incubatorPrice(), canAfford = S.coins >= price;
        return `${studyCard()}${speedShop()}${sitterCard(now)}
      <h3 class="h3">ケース <small class="muted">${S.geckos.length} / ${S.cases} 使用中</small></h3>
      <div class="list">
        <button class="row" data-action="buyCase" ${S.cases >= CASE_MAX || S.coins < casePrice() ? 'disabled' : ''}>
          <span class="row-main"><b>${S.cases >= CASE_MAX ? 'これ以上は増やせません' : 'ケースを1つ増やす'}</b><small>1匹ずつ別のケースで暮らします（最大${CASE_MAX}）</small></span>
          ${S.cases >= CASE_MAX ? '' : `<span class="row-side price">${casePrice()}</span>`}
        </button>
      </div>
      <h3 class="h3">インキュベーター <small class="muted">卵${S.incubatorSlots}こまで</small></h3>
      ${S.incubatorSlots < INCUBATOR_MAX ? `<button class="row" data-action="incubatorUpgrade" ${canAfford ? '' : 'disabled'}>
          <span class="row-main"><b>卵の枠を${INCUBATOR_STEP}つ増やす</b><small>${canAfford ? `最大${INCUBATOR_MAX}こまで` : 'コインが足りません'}</small></span>
          <span class="row-side price">${price.toLocaleString('ja-JP')}<span class="sr">コイン</span></span>
        </button>` : `<p class="muted small">卵を最大の${INCUBATOR_MAX}こまで入れられます。</p>`}
      <h3 class="h3">せってい</h3>
      <div class="danger-zone">${isStandalone() || hideInstallHelp ? '' : '<button class="act ghost sm" data-action="installMenu">ホーム画面に追加</button>'}<button class="act ghost sm" data-action="giftMenu">ギフトコード</button><button class="act ghost sm" data-action="usageTerms">利用条件</button><button class="act ghost sm" data-action="credits">素材のクレジット</button><button class="act ghost sm" data-action="notifyMenu">おしらせ通知</button><button class="act ghost sm" data-action="backup">セーブデータの控え</button><button class="act ghost sm" data-action="resetMenu">はじめからあそぶ</button></div>`;
      },
    };
    setHTML($('#view-shop'), `<h2 class="h2">ショップ</h2>${tabs}${(sec[tab] || sec.leopa)()}`);
    if (tab === 'interior') fillThumbs();
  }

  // ---- ちいさな子向け：小学1年生のさんすう・こくご
  const STUDY_REWARD = 2, STUDY_DAILY_MAX = 10;
  let studyRun = null, studySerial = 0;
  function studyState() {
    if (!S.study) S.study = { day: '', rewarded: 0, total: 0 };
    if (S.study.day !== todayKey()) { S.study.day = todayKey(); S.study.rewarded = 0; }
    return S.study;
  }
  function studyCard() {
    if (!S.kids) return '';
    const s = studyState();
    return `<div class="card study-entry"><div><b>レオパと おべんきょう</b><p class="muted small">しょうがく1ねんせいの さんすう・こくご</p><small>きょうの ごほうび ${s.rewarded * STUDY_REWARD} / 20 コイン</small></div><button class="act primary" data-action="studyMenu">べんきょうする</button></div>`;
  }
  function studyMenu() {
    if (!S.kids) return;
    studyRun = null;
    const s = studyState();
    openSheet(`<div class="study-panel"><p class="eyebrow">ちいさな こむけ</p><h3 class="sheet-title">レオパと おべんきょう</h3><p>どちらを やってみる？ 1かい 5もんだよ。</p>
      <div class="study-subjects"><button class="study-subject" data-action="studyStart" data-subject="math"><span aria-hidden="true">1＋2</span><b>さんすう</b><small>たしざん・ひきざん<br>かずの じゅんばん</small></button><button class="study-subject" data-action="studyStart" data-subject="language"><span aria-hidden="true">あいう</span><b>こくご</b><small>ひらがな・カタカナ<br>かんじの よみかた</small></button></div>
      <p class="study-reward-note">1もん せいかいで 2コイン！<br>きょうは あと ${(STUDY_DAILY_MAX - s.rewarded) * STUDY_REWARD}コイン もらえるよ。</p>
      <p class="muted small">ごほうびは 1にち 20コインまで。あとも なんかいでも れんしゅうできるよ。まちがえても だいじょうぶ。じかんの せいげんは ないよ。</p><button class="act ghost wide" data-action="closeSheet">ゲームに もどる</button></div>`);
  }
  function showStudyQuestion() {
    if (!S.kids || !studyRun) return;
    const r = studyRun, q = r.questions[r.index];
    const dots = q.dots ? `<div class="study-dots" aria-hidden="true">${q.dots.map((n, i) => `<span class="study-dot-group ${i ? 'second' : ''}">${'<i></i>'.repeat(n)}</span>`).join('<b>＋</b>')}</div>` : '';
    const message = r.solved ? `<b>せいかい！</b><p ${q.raw ? 'data-raw' : ''}>${esc(q.explanation)}</p><strong>${r.lastReward ? '＋2 コイン もらったよ！' : 'きょうの ごほうびは おしまい。れんしゅう できたね！'}</strong>` : r.wrong.length ? `<b>おしい！ もういちど やってみよう。</b><p>${esc(q.hint)}</p>` : 'こたえを 1つ えらんでね。';
    openSheet(`<div class="study-panel"><p class="eyebrow">${r.subject === 'math' ? 'さんすう' : 'こくご'} ・ ${r.index + 1} / 5 もん</p><div class="study-progress" aria-label="${r.index + 1}もんめ">${r.questions.map((_, i) => `<i class="${i < r.index || i === r.index && r.solved ? 'done' : i === r.index ? 'current' : ''}"></i>`).join('')}</div>
      <h3 class="study-prompt">${esc(q.prompt)}</h3>${q.expression ? `<div class="study-expression" ${q.raw ? 'data-raw' : ''}>${esc(q.expression)}</div>` : ''}${dots}
      <div class="study-answers ${r.subject === 'language' ? 'words' : ''}" aria-label="こたえ">${q.choices.map((answer, i) => `<button class="study-answer ${r.solved && answer === q.answer ? 'correct' : ''}" data-action="studyAnswer" data-token="${r.token}" data-index="${i}" ${r.solved || r.wrong.includes(i) ? 'disabled' : ''}>${esc(answer)}</button>`).join('')}</div>
      <div class="study-feedback ${r.solved ? 'success' : ''}" role="status" aria-live="polite">${message}</div>
      ${r.solved ? `<button class="act primary wide" data-action="studyNext" data-token="${r.token}">${r.index === 4 ? 'けっかを みる' : 'つぎの もんだいへ'}</button>` : ''}
      <button class="act ghost wide" data-action="studyMenu">べんきょうメニューに もどる</button></div>`);
    const focus = $('#sheetBody .study-answer:not(:disabled), #sheetBody [data-action=studyNext]');
    if (focus) focus.focus({ preventScroll: true });
  }
  Object.assign(ACTIONS, {
    studyMenu,
    studyStart(t) {
      if (!S.kids) return;
      const subject = t.dataset.subject, questions = window.LeopaStudy.makeRound(subject);
      if (!questions.length) return;
      studyRun = { subject, questions, index: 0, token: ++studySerial, solved: false, wrong: [], coins: 0, lastReward: 0 };
      showStudyQuestion();
    },
    studyAnswer(t) {
      const r = studyRun, i = Number(t.dataset.index);
      if (!S.kids || saveLocked || !r || r.solved || Number(t.dataset.token) !== r.token || !Number.isInteger(i) || !r.questions[r.index].choices[i] || r.wrong.includes(i)) return;
      const q = r.questions[r.index];
      if (q.choices[i] !== q.answer) { r.wrong.push(i); showStudyQuestion(); return; }
      r.solved = true;
      const s = studyState();
      r.lastReward = s.rewarded < STUDY_DAILY_MAX ? STUDY_REWARD : 0;
      if (r.lastReward) { s.rewarded++; S.coins += r.lastReward; r.coins += r.lastReward; sfx('coin'); }
      s.total++;
      saveNow(); renderView(); showStudyQuestion();
    },
    studyNext(t) {
      const r = studyRun;
      if (!S.kids || !r || !r.solved || Number(t.dataset.token) !== r.token) return;
      if (r.index < 4) { r.index++; r.token = ++studySerial; r.solved = false; r.wrong = []; r.lastReward = 0; showStudyQuestion(); return; }
      const earned = r.coins; studyRun = null;
      openSheet(`<div class="study-panel study-finish"><p class="eyebrow">おべんきょう おしまい</p><div class="study-stars" aria-hidden="true">★★★★★</div><h3 class="sheet-title">5もん とけたね！</h3><p>さいごまで よく がんばったね。</p><p class="study-reward-note">このかいで ${earned}コイン もらったよ！</p><p class="muted">おぼえたことを、また つかってみよう。</p><button class="act primary wide" data-action="studyMenu">ほかの もんだいも やってみる</button><button class="act ghost wide" data-action="closeSheet">レオパに あいにいく</button></div>`);
    },
  });

  // ---- はじめて開いたとき：①ホーム画面に追加 → ②文字モード → ようこそ
  function firstRun() {
    if (!S.introInstall && !isStandalone() && !hideInstallHelp) firstInstall();
    else if (!S.introMode) firstMode();
    else welcome();
  }
  function firstInstall(done) {
    openSheet(`<div class="first-install">
      <p class="eyebrow">はじめに</p>
      <h3 class="sheet-title">${done ? 'ホーム画面のアイコンから開いてね' : 'まずはホーム画面に追加しよう'}</h3>
      ${done ? `<p>追加できたら、このページは閉じて、ホーム画面の<b>「レオパ」</b>のアイコンから開いてください。そこから新しく遊びはじめられます。</p>
        <img class="first-icon" src="icons/icon-192.png" alt="" width="72" height="72">`
      : `<p class="notice">ブラウザで遊んだデータと、ホーム画面に追加したアプリのデータは、<b>別々</b>になることがあります（とくに iPhone）。先にホーム画面に追加して、アイコンから遊びはじめるのがおすすめです。</p>
        ${installEvt ? '<button class="act primary" data-action="installNow">いますぐ追加する</button>' : ''}
        ${installSteps()}`}
      <div class="actions">${done ? '<button class="act" data-action="firstInstallBack">手順をもう一度見る</button>' : '<button class="act primary" data-action="firstInstallDone">追加できた</button>'}</div>
      <button class="act ghost wide" data-action="firstInstallSkip">このままブラウザで遊ぶ</button>
      <p class="muted small">ブラウザで遊びはじめて、あとからホーム画面に追加すると、データが引きつがれないことがあります。</p>
    </div>`);
  }
  function firstMode() {
    openSheet(`<div class="first-mode">
      <p class="eyebrow">はじめに</p>
      <h3 class="sheet-title" data-raw>もじの ようすを えらんでね</h3>
      <div class="mode-pick">
        <button class="mode-card" data-action="firstModePick" data-v="0">
          <b data-raw>ふつう</b><small data-raw>漢字とカタカナ</small>
          <span class="mode-sample" data-raw>レオパにごはんをあげよう</span></button>
        <button class="mode-card kids" data-action="firstModePick" data-v="1">
          <b data-raw>おこさま</b><small data-raw>ぜんぶ ひらがな・やさしい ことば</small>
          <span class="mode-sample" data-raw>れおぱに ごはんを あげよう</span></button>
      </div>
      <p class="muted small" data-raw>あとから 右上の ⚙（せってい）で かえられます</p>
    </div>`);
  }
  Object.assign(ACTIONS, {
    firstInstallDone() { firstInstall(true); },
    firstInstallBack() { firstInstall(false); },
    firstInstallSkip() { S.introInstall = 1; save(); firstRun(); },
    firstModePick(t) {
      S.kids = t.dataset.v === '1'; S.introMode = 1; S.introInstall = 1;
      save(); renderView(); firstRun();
    },
  });
  function welcome() {
    openSheet(`<div class="welcome">
      <p class="eyebrow">ようこそ</p>
      <h3 class="logo-big"><picture><source srcset="assets/logo.webp" type="image/webp"><img src="assets/logo.png" alt="レオパといっしょ" width="720" height="178"></picture></h3>
      <p>レオパ（ヒョウモントカゲモドキ）との暮らしをはじめましょう。まずは近くの爬虫類ショップへ、いっしょに暮らす子をむかえに行きます。</p>
      <ul class="howto">
        <li><b>ごはん・おそうじ・ふれあう</b>で毎日お世話。アプリを閉じていても時間は流れます。</li>
        <li>アダルトになったら<b>ペアリング</b>。卵の温度で性別が変わります。</li>
        <li>いろいろなモルフを生み出して<b>図鑑</b>を埋めよう。</li>
        <li>体調をくずしても、どうぶつ病院で元気に戻れます。お世話をお休みしても、いなくなりません。</li>
      </ul>
      <button class="act primary" data-action="${S.geckos.length ? 'welcomeDone' : 'starterList'}">${S.geckos.length ? 'はじめる' : 'ショップへ行く'}</button>
      <button class="act ghost wide" data-action="backup">控えからつづける</button></div>`);
  }
  // ---- はじめてのおむかえ（2匹までプレゼント）
  function starterList() {
    const picked = S.geckos.length;
    const want = picked === 1 ? (S.geckos[0].sex === 'M' ? 'F' : 'M') : null;
    openSheet(`<p class="eyebrow">爬虫類ショップ「ヤモリ堂」</p>
      <h3 class="sheet-title">${picked ? 'もう1匹、えらべます' : 'いっしょに暮らす子をえらぼう'}</h3>
      <p class="muted small">${picked ? `ペアリングには♂と♀が必要です。${want === 'F' ? 'メス' : 'オス'}をえらぶと、あとで赤ちゃんが見られます。` : 'はじめての2匹までは、お店からのプレゼントです。1匹ずつ顔も模様もちがいます。'}</p>
      <div class="offers">${S.starters.map((o, i) => `<div class="offer">
        <div class="offer-art">${portrait(o, 'young', nameOf(o))}</div>
        <div class="offer-main">
          <b>${esc(nameOf(o))}</b>
          <small class="muted">${o.sex === 'M' ? '♂ オス' : '♀ メス'} ・ ヤング</small>
          <small>${esc(o.note)}</small>
          ${traitTable(o, true)}
          <button class="act primary sm" data-action="starterPick" data-i="${i}">この子にする</button>
        </div></div>`).join('')}</div>
      ${picked ? '<button class="act wide" data-action="starterDone">1匹でだいじょうぶ</button>' : ''}`);
  }
  Object.assign(ACTIONS, {
    starterList,
    starterPick(t) {
      const o = S.starters[Number(t.dataset.i)];
      if (!o || S.geckos.length >= 2) return;
      S.starters.splice(Number(t.dataset.i), 1);
      const g = newGecko({ name: unusedName(o), sex: o.sex, genes: o.genes, tang: o.tang, poly: o.poly, growth: o.growth, hunger: 65 });
      g.seed = o.seed;
      g.starter = true; // 最初の2匹は「おむかえ直後はそっと」の対象外
      S.geckos.push(g);
      S.selected = g.id;
      register(g);
      memo(g, '爬虫類ショップ「ヤモリ堂」からおむかえした', true);
      save();
      renderView();
      openSheet(`<div class="reveal">
        <div class="reveal-art">${portrait(g, 'young', nameOf(g))}</div>
        <p class="eyebrow">おむかえしました</p>
        <h3 class="morph big">${esc(nameOf(g))}</h3>
        <p class="muted">${g.sex === 'M' ? '♂ オス' : '♀ メス'} ・ ${esc(o.note)}</p>
        <form id="renameForm" data-id="${g.id}" data-next="starter" class="rename">
          <label for="renameInput">この子の名前をつけてあげよう</label>
          <input id="renameInput" value="${esc(g.name)}" data-auto-name="${esc(g.name)}" maxlength="10" autocomplete="off">
          <div class="rename-actions"><button class="act primary" type="submit">この名前にする</button><button class="act" type="button" data-action="suggestName" data-id="${g.id}">おまかせ</button></div>
        </form></div>`);
    },
    starterDone() {
      S.welcomed = true;
      S.starters = [];
      closeSheet();
      checkNewYear(Date.now());
      switchView('case');
      toast('ケースにおむかえしました。ごはんをあげてみよう');
      save();
    },
  });

  // ======================================================
  // ---- みんなのお世話（開いたときだけ一覧を表示）
  const ACTIVITIES = window.LeopaActivities;
  // 飼育ノートと一覧は同じ条件を使う。一覧の位置と留守明けの案内だけを画面内で覚える。
  let careGroup = '', careFilter = 'all', careQuery = '', careReturn = null, noteOpen = false, welcomeBack = false;
  const CARE_TYPES = [
    ['health', '体調を確認', 'heart', g => !!g.sick],
    ['shed', '脱皮', 'leaf', g => !!(g.shedUntil || g.stuckShed)],
    ['water', '水替え', 'drop', waterDirty],
    ['food', 'ごはん', 'feed', g => g.hunger < 60],
    ['clean', 'おそうじ', 'clean', g => g.poop > 0 || g.clean < 70 || !!g.left?.length],
  ];
  const CARE_FILTERS = [['all', '全員'], ['need', 'お世話が必要'], ...CARE_TYPES, ['favorite', 'お気に入り'], ['locked', 'ロック中']];
  function careCounts(now) {
    const counts = { need: 0, ready: S.eggs.filter(e => now >= e.hatchAt).length, laid: S.layBox.length };
    for (const [key] of CARE_TYPES) counts[key] = 0;
    for (const g of S.geckos) {
      let need = false;
      for (const [key, , , test] of CARE_TYPES) if (test(g, now)) { counts[key]++; need = true; }
      if (need) counts.need++;
    }
    return counts;
  }
  function careNote(now) {
    const back = careReturn ? '<button class="act wide care-back" data-action="careBack">‹ お世話の一覧にもどる</button>' : '';
    if (!S.welcomed) return back;
    const counts = careCounts(now);
    const eggs = counts.ready + counts.laid;
    const summary = [counts.need ? `${counts.need}匹` : '', eggs ? `卵 ${eggs}こ` : ''].filter(Boolean).join('・');
    const groups = [CARE_TYPES[0], ['ready', 'ふ化待ち', 'egg'], ['laid', '産卵床', 'egg'], ...CARE_TYPES.slice(1)];
    const buttons = groups.filter(([k]) => counts[k]).map(([key, label, icon]) =>
      `<button data-action="noteGroup" data-filter="${key}">${ic(icon)}<span>${label}</span><b>${counts[key]}${icon === 'egg' ? 'こ' : '匹'}</b></button>`).join('');
    return back + `<div class="care-note">
      <button class="note-toggle" data-action="noteToggle" aria-expanded="${noteOpen}" aria-controls="noteGroups">
        ${ic('notebook')}<span>${welcomeBack ? '<small>おかえりなさい</small>' : ''}きょうの飼育ノート</span>
        <b>${summary || 'みんな元気'}</b>
      </button>
      <div id="noteGroups"${noteOpen ? '' : ' hidden'}>${buttons || '<p class="small">いま必要なお世話はありません。ゆっくり見守ろう。</p>'}</div>
    </div>`;
  }
  ACTIONS.noteToggle = () => {
    noteOpen = !noteOpen;
    if (!noteOpen) welcomeBack = false;
    renderCase();
    $('[data-action=noteToggle]')?.focus({ preventScroll: true });
  };
  ACTIONS.noteGroup = t => {
    const key = t.dataset.filter;
    welcomeBack = false;
    if (key === 'ready' || key === 'laid') {
      switchView('eggs');
      const target = $(key === 'ready' ? '.egg-card.ready' : '.laybox');
      if (target) {
        target.scrollIntoView({ block: 'center' });
        $('button:not(:disabled)', target)?.focus({ preventScroll: true });
      }
    } else if (CARE_TYPES.some(([k]) => k === key)) {
      careGroup = ''; careQuery = ''; careFilter = key; resetCarePosition();
      careMenu();
    }
  };
  function careTags(g, now) {
    const tags = [];
    for (const [key, label, , test] of CARE_TYPES) if (test(g, now)) {
      tags.push(key === 'shed' ? (g.stuckShed ? '皮がのこっている' : '脱皮中') : label);
    }
    return tags;
  }
  // 名前とモルフは検索中にだけ使い回す。体調は一覧を描くたびに判定する。
  let careNames = null;
  // 入力欄・選択欄にはひらがな変換がかからない。案内だけを変換し、入力値はそのまま保存する。
  const careText = text => S.kids ? LKids.conv(text) : text;
  function careMatches(g, query) {
    if (!query) return true;
    if (!careNames.has(g)) careNames.set(g, nameKey(g.name + ' ' + nameOf(g)));
    return careNames.get(g).includes(query);
  }
  function currentGroup() { return S.careGroups.find(group => group.name === careGroup); }
  function saleLockMark(g) {
    return g.saleLocked ? `<span class="sale-mark" role="img" aria-label="ロック中">${ic('lock')}</span>` : '';
  }
  function saleLockButton(g, compact = false) {
    const locked = !!g.saleLocked;
    return `<button class="sale-lock ${compact ? 'compact' : 'act ghost'}" data-action="saleLock" data-id="${esc(g.id)}"
      aria-label="${esc(g.name)}の販売ロック" aria-pressed="${locked}">
      ${ic(locked ? 'lock' : 'unlock')}${compact ? '' : locked ? 'ロック中' : '販売ロック'}</button>`;
  }
  // 販売ブースでは、出品後に売れる時刻が決まる。取り下げとロックは一緒に保存する。
  async function setSaleLock(g, locked) {
    if (saveLocked || otherSavedNewer()) { reloadForNewer(); return; }
    if (!S.geckos.includes(g) || !!g.saleLocked === locked) return;
    const booth = S.expo?.booth;
    const listed = booth?.some(b => b.id === g.id && !b.result);
    if (locked) g.saleLocked = true;
    else delete g.saleLocked;
    if (listed) S.expo.booth = booth.filter(b => b.id !== g.id || b.result);
    const saved = await saveNow();
    // 保存できなければ、今開いている画面でも勝手に売れないようにする。
    if (!saved) g.saleLocked = true;
    renderView();
    if (!saved) toast('ロック中です。保存できなかったので、空き容量を確認してね。');
    else if (locked) toast(`${g.name}をロックしました${listed ? '。販売ブースからも外しました' : ''}`);
    else toast(`${g.name}のロックを外しました`);
  }
  async function saleLock(t) {
    const g = S.geckos.find(x => x.id === t.dataset.id);
    if (!g || !t.isConnected || t.getAttribute('aria-pressed') !== String(!!g.saleLocked)) return;
    const list = t.closest('#careRows');
    const pos = list && { page: Number(list.dataset.page), top: $('#sheetBody').scrollTop, id: g.id };
    if (!g.saleLocked) {
      await setSaleLock(g, true);
      if (list?.isConnected) careRows(pos.page);
      return;
    }
    const back = () => pos ? careMenu(pos) : closeSheet();
    openSheet(`<h3 class="sheet-title">${ic('lock')}販売ロックを外しますか？</h3>
      <div class="row static unlock-pet">${A.swatch(g)}<span class="row-main"><b>${esc(g.name)} ${sexMark(g)}</b>
        <small>${esc(nameOf(g))} ・ 第${g.gen}世代 ・ ${weightOf(g)}g</small></span></div>
      <p>この子を里親に出したり、ブリーダーの依頼や販売ブースでゆずったりできるようになります。</p>
      <div class="actions"><button class="act primary" id="keepSaleLock">ロックを続ける</button>
        <button class="act" id="unlockPet">ロックを外す</button></div>`);
    $('#keepSaleLock').onclick = back;
    $('#unlockPet').onclick = async ev => {
      if (ev.currentTarget !== $('#unlockPet')) return;
      await setSaleLock(g, false);
      back();
    };
  }
  function careRows(page = 0) {
    const favorites = new Set(S.favorites), now = Date.now(), query = nameKey(careQuery);
    const group = currentGroup(), members = group && new Set(group.ids);
    const test = CARE_TYPES.find(([key]) => key === careFilter)?.[3];
    const rows = S.geckos.filter(g => {
      if (members && !members.has(g.id)) return false;
      if (careFilter === 'favorite' && !favorites.has(g.id)) return false;
      if (careFilter === 'locked' && !g.saleLocked) return false;
      if (test && !test(g, now)) return false;
      if (careFilter === 'need' && !CARE_TYPES.some(type => type[3](g, now))) return false;
      return careMatches(g, query);
    });
    $('#careCount').textContent = `${rows.length} / ${members ? members.size : S.geckos.length}匹`;
    const list = $('#careRows');
    if (!rows.length) {
      list.dataset.page = 0;
      setHTML(list, members?.size === 0 ? '<p class="notice">「編集」でこのグループに子を追加できます。</p>' : '<p class="notice">当てはまる子はいません。</p>');
      return;
    }
    fillList(list, rows, g => {
      const tags = careTags(g, now);
      return `<div class="care-person">
        <button class="care-person-main" data-action="careSelect" data-id="${esc(g.id)}">${A.swatch(g)}<span><b>${esc(g.name)} ${sexMark(g)}</b><small>${esc(nameOf(g))}</small><small>おなか ${Math.round(g.hunger)} ・ きれい ${Math.round(g.clean)} ・ ${weightOf(g)}g</small><span class="tags">${tags.length ? tags.map(n => `<span class="tag warn">${n}</span>`).join('') : '<span class="tag good">のんびり見守ろう</span>'}</span></span><span aria-hidden="true">›</span></button>
        <div class="care-tools">
          <button class="favorite-button" data-action="favorite" data-id="${esc(g.id)}" aria-label="${esc(g.name)}のお気に入り" aria-pressed="${favorites.has(g.id)}">${favorites.has(g.id) ? '★' : '☆'}</button>
          ${saleLockButton(g, true)}
        </div></div>`;
    }, page);
  }
  function careMenu(pos = careReturn) {
    ACTIVITIES.normalize(S);
    careNames = new WeakMap();
    if (!currentGroup()) careGroup = '';
    const groups = S.careGroups;
    openSheet(`<div class="care-heading"><h3 class="sheet-title">みんなのお世話</h3>
      <button class="act sm" data-action="groupNew">＋ グループ</button></div>
      ${groups.length ? `<div class="care-groups"><div id="careGroups" role="group" aria-label="グループ">
        <button data-action="groupPick" aria-pressed="${!careGroup}">すべて</button>
        <div class="group-tabs">
        ${groups.map((group, i) => `<button data-action="groupPick" data-index="${i}" aria-pressed="${careGroup === group.name}">
          <span>${esc(group.name)}</span><small>${group.ids.length}</small></button>`).join('')}
        </div>
        </div>${careGroup ? '<button class="act sm" data-action="groupEdit">編集</button>' : ''}</div>`
        : ''}
      <p class="muted small lock-hint">☆はお気に入り。${ic('lock')} ロック中の子は売ったり、里親に出したりできません。</p>
      <input id="careSearch" type="search" value="${esc(careQuery)}" aria-label="${careText('名前・モルフで探す')}" placeholder="${careText('名前・モルフで探す')}" autocomplete="off">
      <div class="activity-filters" role="group" aria-label="お世話の種類">${CARE_FILTERS.map(([key, n]) => `<button class="chip" data-action="careFilter" data-filter="${key}" aria-pressed="${key === careFilter}">${n}</button>`).join('')}</div>
      <p class="muted small" id="careCount" aria-live="polite"></p><div id="careRows"></div>
      <button class="act wide" data-action="closeSheet">とじる</button>`, { focus: false });
    const active = $('.group-tabs [aria-pressed=true]');
    if (active) requestAnimationFrame(() => {
      // ひらがな変換でボタンの幅が変わったあと、選択中の組の左端をそろえる。
      if (active.isConnected) active.parentNode.scrollLeft = active.offsetLeft - 4;
    });
    careRows(pos?.page);
    if (pos) {
      $('#sheetBody').scrollTop = pos.top;
      const row = Array.from(document.querySelectorAll('[data-action=careSelect]')).find(t => t.dataset.id === pos.id);
      row?.focus({ preventScroll: true });
    }
  }
  // 編集中のチェックはこのシートだけに置く。検索やページ移動で選択を失わない。
  function editGroup(group) {
    if (!group && S.careGroups.length >= ACTIVITIES.GROUP_LIMIT) {
      toast(`グループは${ACTIVITIES.GROUP_LIMIT}個までです`); return;
    }
    const presets = ['育成中', '繁殖候補', '品評会'].map(careText)
      .filter(n => !S.careGroups.some(g => nameIdentity(careText(g.name)) === nameIdentity(n)));
    const filters = [['all', 'すべて'], ['picked', '選んだ子'], ['favorite', 'お気に入り'], ...Object.entries(STAGE_LABEL)];
    const chosen = new Set(group?.ids), fav = new Set(S.favorites);
    const draft = { group, chosen };
    openSheet(`<div class="care-heading"><h3 class="sheet-title">${group ? 'グループを編集' : 'グループを作る'}</h3>
        ${group ? '<button class="group-remove" data-action="groupRemove">削除</button>' : ''}</div>
      <div><label class="field-label" for="groupName">グループ名</label>
        <input id="groupName" class="group-input" value="${esc(group?.name || '')}" autocomplete="off" placeholder="${ACTIVITIES.GROUP_NAME}${careText('文字まで')}">
        <p class="small warn" id="groupError" role="status"></p>
        ${!group && presets.length ? `<div class="group-presets">${presets.map(n => `<button class="chip" type="button">${n}</button>`).join('')}</div>` : ''}</div>
      <div class="group-find">
        <input type="search" id="groupSearch" class="group-input" aria-label="${careText('名前・モルフで探す')}" placeholder="${careText('名前・モルフ')}" autocomplete="off">
        <select id="groupFilter" aria-label="${careText('絞り込み')}">${filters.map(([k, n]) => `<option value="${k}">${careText(n)}</option>`).join('')}</select>
      </div>
      <div class="group-pick"><span id="groupCount"></span><button id="groupAll"></button></div>
      <div id="groupList"></div>
      <div class="actions group-commit"><button class="act" data-action="careMenu">やめる</button>
        <button class="act primary" data-action="groupSave"></button></div>
      <div id="groupConfirm" hidden><p class="notice"><b>「${esc(group?.name || '')}」</b><br>グループだけを削除します。レオパとお気に入りはそのままです。</p>
        <div class="actions"><button class="act" id="keepGroup">もどる</button><button class="act danger" data-action="groupDelete">削除する</button></div></div>`, { focus: false });
    const input = $('#groupName'), search = $('#groupSearch'), filter = $('#groupFilter'), list = $('#groupList');
    const all = $('#groupAll'), saveBtn = $('[data-action=groupSave]');
    saveBtn.draft = draft;
    let matches = [];
    function summary() {
      const error = groupNameError(input.value, group);
      $('#groupError').textContent = input.value ? error : '';
      saveBtn.disabled = !!error;
      saveBtn.textContent = `${chosen.size}匹で保存`;
      $('#groupCount').textContent = `${matches.length}匹が対象`;
      all.disabled = !matches.length;
      all.textContent = matches.length && matches.every(g => chosen.has(g.id)) ? 'まとめてはずす' : 'まとめて選ぶ';
    }
    const positions = new Map(S.geckos.map((g, i) => [g.id, i + 1]));
    function draw(page = 0) {
      const query = nameKey(search.value), key = filter.value;
      matches = S.geckos.filter(g => (key === 'all' || (key === 'picked' ? chosen.has(g.id)
        : key === 'favorite' ? fav.has(g.id) : stageOf(g) === key)) && careMatches(g, query));
      summary();
      if (!matches.length) { setHTML(list, '<p class="notice">当てはまる子はいません。</p>'); return; }
      fillList(list, matches, g => `<label class="group-member">
        <input type="checkbox" value="${esc(g.id)}" ${chosen.has(g.id) ? 'checked' : ''}>${A.swatch(g)}
        <span><b>${esc(g.name)} ${sexMark(g)}</b><small>${esc(nameOf(g))} ・ ${STAGE_LABEL[stageOf(g)]}</small></span>
        <small>#${positions.get(g.id)}</small></label>`, page, 40);
    }
    input.oninput = summary;
    for (const btn of document.querySelectorAll('.group-presets button')) btn.onclick = () => { input.value = btn.textContent; summary(); };
    search.oninput = filter.onchange = () => draw();
    list.onchange = e => {
      if (e.target.type !== 'checkbox') return;
      const id = e.target.value;
      if (e.target.checked) chosen.add(id); else chosen.delete(id);
      // チェック状態はDOM上で変わるため、次の一括変更時にHTMLの一致で再描画を省かない。
      list._html = null;
      if (filter.value === 'picked') draw(list.dataset.page); else summary();
    };
    all.onclick = () => {
      const remove = matches.every(g => chosen.has(g.id));
      for (const g of matches) { if (remove) chosen.delete(g.id); else chosen.add(g.id); }
      draw(list.dataset.page);
    };
    $('#keepGroup').onclick = () => {
      $('#groupConfirm').hidden = true; $('.group-commit').hidden = false;
      $('[data-action=groupRemove]').focus();
    };
    draw();
  }
  function groupNameError(name, group) {
    const key = nameIdentity(name);
    if (!key) return '名前を入れてください';
    if (Array.from(name.trim()).length > ACTIVITIES.GROUP_NAME) return `${ACTIVITIES.GROUP_NAME}文字までです`;
    if (S.careGroups.some(g => g !== group && nameIdentity(g.name) === key)) return '同じ名前のグループがあります';
    return '';
  }
  function selectGroup(name) {
    careGroup = name;
    resetCarePosition();
    careMenu();
  }
  Object.assign(ACTIONS, {
    groupPick(t) { selectGroup(S.careGroups[t.dataset.index]?.name || ''); },
    groupNew() { editGroup(null); },
    groupEdit() { const group = currentGroup(); if (group) editGroup(group); },
    groupSave(t) {
      if (!t.isConnected || !t.draft) return;
      const { group, chosen } = t.draft, name = $('#groupName').value.trim();
      if (groupNameError(name, group) || (group ? !S.careGroups.includes(group) : S.careGroups.length >= ACTIVITIES.GROUP_LIMIT)) return;
      const ids = S.geckos.filter(g => chosen.has(g.id)).map(g => g.id);
      if (group) Object.assign(group, { name, ids }); else S.careGroups.push({ name, ids });
      careQuery = ''; careFilter = 'all';
      selectGroup(name); save();
    },
    groupRemove() {
      $('.group-commit').hidden = true; $('#groupConfirm').hidden = false;
      $('#keepGroup').focus();
    },
    groupDelete(t) {
      if (!t.isConnected || $('#groupConfirm').hidden) return;
      const group = $('[data-action=groupSave]').draft.group;
      S.careGroups = S.careGroups.filter(g => g !== group);
      selectGroup(''); save();
    },
  });
  function resetCarePosition() {
    careReturn = null;
    if ($('.care-back')) renderCase();
  }
  document.addEventListener('input', ev => {
    if (ev.target.id === 'careSearch') { resetCarePosition(); careQuery = ev.target.value; careRows(); }
  });

  // ---- 繁殖の目標。親が旅立っても目標は残す。
  function saveBreedingGoal(target, mom = '', dad = '') {
    if (!breedingTarget(target)) return;
    const existing = S.breedingGoals.find(g => g.target === target);
    if (!existing && S.breedingGoals.length >= 5) { toast('目標は5つまで。達成した目標を整理しよう'); return; }
    const goal = existing || { target, mom, dad, createdAt: Date.now(), achievedAt: 0, child: '', childId: '' };
    goal.mom = mom || goal.mom; goal.dad = dad || goal.dad;
    if (!goal.achievedAt && mom && dad) {
      // 達成後に新しい親を選び直しても、当時の予想は変えない。
      delete goal.prediction;
      const m = S.geckos.find(g => g.id === mom), d = S.geckos.find(g => g.id === dad);
      if (m && d && target !== YOKOZUNA.id) goal.prediction = { mom, dad, ...G.targetChance(m, d, target, S.secretDex) };
    }
    if (!existing) S.breedingGoals.push(goal);
    saveNow(); renderView(); toast('繁殖の目標を保存しました');
  }
  function recordGoalBirth(g) {
    const goals = S.breedingGoals.filter(goal => !goal.achievedAt && g.born >= goal.createdAt);
    if (!goals.length) return;
    const matches = G.dexMatches(g.genes, g.tang, g.poly);
    let reachedSecretGoal = false;
    for (const goal of goals) if (matches.includes(goal.target) || goal.target === g.secretMorph) {
      finishBreedingGoal(goal, g);
      if (goal.target === g.secretMorph) reachedSecretGoal = true;
      else toast(`繁殖の目標「${goal.target}」を達成！`);
    }
    return reachedSecretGoal;
  }
  function finishBreedingGoal(goal, g) {
    goal.achievedAt = Date.now(); goal.child = g.name; goal.childId = g.id;
  }
  function breedingGoalsMenu() {
    const goals = S.breedingGoals.map(goal => ({ goal, entry: breedingTarget(goal.target) })).filter(x => x.entry);
    const now = Date.now(), byId = new Map(S.geckos.map(g => [g.id, g]));
    openSheet(`<h3 class="sheet-title">繁殖の目標 <small>${goals.length} / 5</small></h3><p class="small">「生まれる子から探す」や図鑑から保存できます。保存したあとに生まれた子で達成します。</p>
      ${goals.map(({ goal, entry }) => {
        const mom = byId.get(goal.mom), dad = byId.get(goal.dad);
        const adultTarget = goal.target === YOKOZUNA.id;
        const both = mom && dad, chance = both && !adultTarget ? G.targetChance(mom, dad, goal.target, S.secretDex) : null;
        const problems = both ? pairProblems(mom, dad, now) : [];
        const estimate = chance ? pairEstimate(chance.p, chance.approximate) : '';
        const advice = adultTarget || goal.target === SHTCTB || (chance && (chance.p < Planner.RARE || problems.length)) ? `<button class="act ${both ? 'ghost' : 'primary'}" data-action="goalOpen" data-mode="target" data-target="${esc(goal.target)}">${adultTarget || goal.target === SHTCTB ? 'おすすめを見る' : '候補を探す'}</button>` : '';
        return `<div class="card goal-card"><b>${esc(entry.name)}</b>${goal.achievedAt ? `<p class="good">✓ ${esc(byId.get(goal.childId)?.name || goal.child)}が${adultTarget ? 'ヨコヅナになって' : '生まれて'}達成</p>` : '<p class="muted small">目標に向けて育成中</p>'}${entry.slot ? `<div class="small">${secretConditions(entry)}</div>` : `<p class="small">${esc(entry.hint)}</p>`}
          ${both ? `<p class="small">${esc(mom.name)} × ${esc(dad.name)}<br>${estimate ? `${estimate}${problems.length ? '<br>' : ' ・ '}` : ''}${problems.length ? problems.join('<br>') : 'いま組めます'}</p>` : `<p class="small">${goal.mom || goal.dad ? '保存した親がそろっていません。' : '親はまだ決めていません。'}候補を探してみよう。</p>`}
          ${goal.achievedAt && goal.childId ? compareButton(byId.get(goal.childId) || S.familyRecords?.[goal.childId], goal) : ''}
          <div class="actions">${both || !advice ? `<button class="act primary" data-action="goalOpen" data-target="${esc(goal.target)}">${both ? '親と予想を見る' : '候補を探す'}</button>` : ''}${advice}<button class="act ghost" data-action="goalRemove" data-target="${esc(goal.target)}">目標を外す</button></div></div>`;
      }).join('') || '<p class="notice">会いたいモルフを、最初の目標にしよう。</p>'}<button class="act wide" data-action="pairPlanner" data-mode="target">生まれる子から探す</button><button class="act wide" data-action="closeSheet">とじる</button>`);
  }

  // ---- おさんぽ。ケースの家具・エサ・選択中の個体は入れ替えず、表示だけ切り替える。
  let playSession = null;
  function penDecor() { return S.playpen.slots.flatMap((d, i) => d.t ? [{ t: d.t, x: ACTIVITIES.SPOTS[i].x, z: ACTIVITIES.SPOTS[i].z, rot: d.rot }] : []); }
  function walkBlock(g) { return !g ? 'レオパをえらぼう' : g.sick ? '体調が戻ってからおさんぽしよう' : g.gravid ? '卵を産んで、ひと休みしてからにしよう' : g.shedUntil || g.stuckShed ? '脱皮が落ち着いてからにしよう' : g.hunger < 25 ? 'ごはんを食べてからにしよう' : ''; }
  function openWalk() {
    const g = selected(), block = walkBlock(g);
    if (block) { toast(block); return; }
    if (!tank) { toast('おさんぽは3D表示に対応した端末で遊べます'); return; }
    if (pairScene || tank.handling()) { toast('ペアリングやふれあいが終わってからにしよう'); return; }
    closeSheet(); flushFoods();
    playSession = { id: g.id, elapsed: 0, distance: 0 };
    tank.setPlaypen(true); renderView();
    tank.setObserve(false);
  }
  function finishWalk(quiet = false) {
    if (!playSession) return;
    const run = playSession; playSession = null;
    tank?.setPlaypen(false);
    if (run.elapsed >= 15 && run.distance >= 3) {
      saveNow();
      if (!quiet) toast('おさんぽを見守りました。ケースでひと休みしよう');
    }
    renderView();
  }
  function walkProgress(dt, distance) {
    if (!playSession || document.hidden) return;
    playSession.elapsed += dt; playSession.distance += distance;
    const ready = playSession.elapsed >= 15 && playSession.distance >= 3;
    const note = $('#walkNote');
    if (note && note.dataset.ready !== String(ready)) { note.dataset.ready = String(ready); note.textContent = ready ? 'ゆっくり探索できたね。いつでもケースに戻れます。' : '行ってほしい床をタップすると、そちらへ向かいます。休んでいる様子も見守ろう。'; }
  }
  function walkLayout() {
    if (!playSession) return;
    const owned = new Set(Object.entries(S.decorInv || {}).filter(([, n]) => n > 0).map(([id]) => id));
    for (const g of S.geckos) for (const d of decorOf(g)) owned.add(d.t);
    const options = ACTIVITIES.PEN_ITEMS.filter(id => ACTIVITIES.DEFAULT_PEN.includes(id) || owned.has(id) || S.playpen.slots.some(d => d.t === id));
    openSheet(`<h3 class="sheet-title">おさんぽの配置</h3><p class="small">トンネル・植物・石は備え付けです。持っている家具も、おさんぽ用の見本として置けます。</p>${ACTIVITIES.SPOTS.map((spot, i) => `<div class="pen-slot"><label for="penSlot${i}">${spot.name}<select id="penSlot${i}" data-pen-slot="${i}"><option value="">${esc(pairOptionLabel('置かない'))}</option>${options.map(id => `<option value="${id}" ${S.playpen.slots[i].t === id ? 'selected' : ''}>${esc(pairOptionLabel(L3.DECOR[id].name))}</option>`).join('')}</select></label><button class="act" data-action="penRotate" data-i="${i}" aria-label="${spot.name}の家具を回す">↻ 回す</button></div>`).join('')}<p class="muted small">配置は保存されます。ケースの家具は移動しません。</p><button class="act primary wide" data-action="closeSheet">おさんぽに戻る</button>`);
  }
  document.addEventListener('change', ev => {
    if (!ev.target.matches('[data-pen-slot]') || !playSession) return;
    const i = Number(ev.target.dataset.penSlot), t = ev.target.value;
    if (!Number.isInteger(i) || !S.playpen.slots[i] || t !== '' && !ACTIVITIES.PEN_ITEMS.includes(t)) return;
    S.playpen.slots[i].t = t; saveNow(); sceneMount();
  });

  Object.assign(ACTIONS, {
    saleLock, careMenu: () => careMenu(), careBack: () => careMenu(),
    sumoWear(t) {
      const g = selected(), item = t.dataset.item;
      if (!isYokozuna(g) || !SUMO_WEAR.some(([id]) => id === item)) return;
      const wear = sumoWearOf(g);
      g.sumoWear = wear.includes(item) ? wear.filter(id => id !== item) : wear.concat(item);
      renderView(); saveNow();
      document.querySelector(`button[data-action="sumoWear"][data-item="${item}"]`)?.focus({ preventScroll: true });
    },
    dohyoForm(t) {
      const g = selected(), form = t.dataset.form;
      if (!isYokozuna(g) || !DOHYO_FORMS.some(([id]) => id === form) || dohyoFormOf(g) === form) return;
      g.dohyoForm = form;
      renderView(); saveNow();
      document.querySelector(`button[data-action="dohyoForm"][data-form="${form}"]`)?.focus({ preventScroll: true });
    },
    dohyo() {
      const g = selected();
      if (!isYokozuna(g) || cageOf(g).theme !== 'dohyo' || playSession) return;
      if (tank?.startDohyo?.()) { dohyoGecko = g.id; $('#tank3d').scrollIntoView({ block: 'nearest' }); }
      else if (tank) toast('落ち着いてから、もういちど見てみよう');
    },
    phoenixShow() {
      if (selected()?.secretMorph !== PHOENIX.id || playSession || editing || !tank) return;
      if (tank.startPhoenix()) $('#tank3d').scrollIntoView({ block: 'nearest' });
      else if (tank._st.act?.type !== 'phoenix') toast('お世話を終え、広いところに出てから、もう一度押してね');
    },
    careFilter(t) { if (!CARE_FILTERS.some(([k]) => k === t.dataset.filter)) return; resetCarePosition(); careFilter = t.dataset.filter; for (const b of document.querySelectorAll('[data-action=careFilter]')) b.setAttribute('aria-pressed', String(b.dataset.filter === careFilter)); careRows(); },
    favorite(t) { const id = t.dataset.id; if (!S.geckos.some(g => g.id === id)) return; S.favorites = S.favorites.includes(id) ? S.favorites.filter(x => x !== id) : S.favorites.concat(id); save(); careRows($('#careRows').dataset.page); },
    careSelect(t) {
      if (!S.geckos.some(g => g.id === t.dataset.id)) return;
      careReturn = { page: Number($('#careRows').dataset.page), top: $('#sheetBody').scrollTop, id: t.dataset.id };
      finishWalk(true); if (editing) setEditing(null);
      S.selected = t.dataset.id; closeSheet(); switchView('case'); save();
    },
    goalSave() { saveBreedingGoal(pairPlan.target, pairPlan.mode === 'parents' ? pairPlan.mom : '', pairPlan.mode === 'parents' ? pairPlan.dad : ''); },
    dexGoal(t) { saveBreedingGoal(t.dataset.target); },
    breedingGoals: breedingGoalsMenu,
    goalOpen(t) {
      const goal = S.breedingGoals.find(g => g.target === t.dataset.target);
      if (!goal || !breedingTarget(goal.target)) return;
      const parents = S.geckos.some(g => g.id === goal.mom) && S.geckos.some(g => g.id === goal.dad);
      pairPlan = { mode: parents && t.dataset.mode !== 'target' ? 'parents' : 'target', target: goal.target, mom: goal.mom, dad: goal.dad, limit: PAIR_PAGE, fromTarget: true };
      renderPairPlanner();
    },
    goalRemove(t) { S.breedingGoals = S.breedingGoals.filter(g => g.target !== t.dataset.target); saveNow(); breedingGoalsMenu(); renderView(); },
    walkStart: openWalk,
    walkEnd() { closeSheet(); finishWalk(); },
    walkLayout,
    penRotate(t) { const i = Number(t.dataset.i); if (!playSession || !Number.isInteger(i) || !S.playpen.slots[i]) return; S.playpen.slots[i].rot = (S.playpen.slots[i].rot + Math.PI / 2) % (Math.PI * 2); saveNow(); sceneMount(); },

  });

  // 新春福まつり。初回の配布と後日の切り替えは、画面が手前にあるときだけ。
  let newYearRetry = 0;
  async function awardNewYear(day, draw) {
    if (saveLocked || document.hidden || day !== NY.day(Date.now())) return false;
    const patch = NY.reward(S, day, draw);
    if (!patch) return true;
    const previous = Object.fromEntries(Object.keys(patch).map(key => [key, S[key]]));
    Object.assign(S, patch);
    // 結果と残高、初日の持ち物をまとめて即時保存する。演出中に終了しても引き直さない。
    if (await saveNow()) return true;
    Object.assign(S, previous);
    if (!draw) newYearRetry = day;
    renderView();
    return false;
  }
  function newYearPanel(day, reveal = false) {
    openSheet(NY.panel(S.newYear27, day, reveal, !!selected()));
  }
  function checkNewYear(now) {
    if (!S.welcomed || document.hidden || saveLocked) return;
    const day = NY.day(now), open = $('#newYear');
    if (open && Number(open.dataset.day) !== day) closeSheet();
    if (day && newYearRetry !== day) awardNewYear(day, false);
  }
  Object.assign(ACTIONS, {
    async newYearMenu() {
      const day = NY.day(Date.now());
      if (!day || !S.welcomed) { renderView(); return; }
      if (!await awardNewYear(day, false)) return;
      newYearRetry = 0;
      renderView();
      newYearPanel(day);
    },
    async newYearDraw(t) {
      const day = NY.day(Date.now());
      if (!t.isConnected || !day || Number(t.dataset.day) !== day) { checkNewYear(Date.now()); renderView(); return; }
      if (S.newYear27.draws[day] != null || !await awardNewYear(day, true)) return;
      sfx('buy');
      renderView();
      newYearPanel(day, true);
    },
  });

  // 目標：今日のおせわ・ブリーダー依頼・実績
  // ======================================================
  const todayKey = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
  const DAILY = [
    { key: 'fed', label: 'ごはんをあげる', need: 3 },
    { key: 'cleaned', label: 'おそうじ（フンひろいも）', need: 1 },
    { key: 'handled', label: 'ふれあう', need: 1 },
  ];
  function dailyState() {
    if (!S.daily || S.daily.day !== todayKey()) {
      const streak = S.daily && S.daily.claimed && S.daily.day === yesterdayKey() ? (S.daily.streak || 0) : 0;
      const day = todayKey();
      S.daily = { day, fed: 0, cleaned: 0, handled: 0, claimed: false, streak };
    }
    return S.daily;
  }
  function yesterdayKey() { const d = new Date(Date.now() - 86400000); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; }
  // 食後は手に乗せず、そっと観察する。旧版のステップ番号・完了扱いと共通。
  const TUT = [
    { key: 'fed', btn: 'feed', text: g => `「ごはん」で、${esc(g.name)}にコオロギをあげよう。` },
    { key: 'cleaned', btn: 'clean', text: () => '「おそうじ」でケースをふこう。きれいなら確認だけでOK！' },
    { key: 'observed', text: () => '食後はそっと見守ろう。ふれあいはあとで。' },
  ];
  const tutStep = () => (S.tut && S.tut.step < TUT.length ? S.tut.step : -1);
  const tutGlow = btn => { const i = tutStep(); return i >= 0 && TUT[i].btn === btn ? ' glow' : ''; };
  function tutCoach(g) {
    const i = tutStep();
    if (i < 0) return '';
    return `<div class="coach${i === 2 ? ' observe' : ''}" style="--arrow:${i === 0 ? '16.6%' : '50%'}">
      <div role="status"><span class="coach-step">はじめてのお世話 ${i + 1} / ${TUT.length}</span>
      <p>${TUT[i].text(g)}</p></div>
      ${i === 2 ? '<button class="act sm primary" data-action="tutObserve">見守ったよ</button>' : ''}
    </div>`;
  }
  ACTIONS.tutObserve = () => {
    if (tutStep() !== 2) return;
    tutAdvance('observed'); renderView(); save();
  };
  function tutAdvance(key) {
    const i = tutStep();
    if (i < 0 || TUT[i].key !== key) return;
    S.tut.step++;
    if (S.tut.step >= TUT.length) {
      S.coins += 30;
      S.food.cricket += 10;
      setTimeout(() => { sfx('hatch'); toast('はじめてのお世話、できました！ごほうび 30コインとコオロギ10匹'); }, 400);
    }
  }
  function daily(key) {
    tutAdvance(key);
    const d = dailyState();
    const was = DAILY.every(t => d[t.key] >= t.need);
    d[key] = (d[key] || 0) + 1;
    if (!was && !d.claimed && DAILY.every(t => d[t.key] >= t.need)) toast('今日のおせわ達成！ごほうびを受け取れます');
  }
  function dailyReward(d) { return 20 + Math.min(6, d.streak) * 5; }
  function dailyCard() {
    const d = dailyState();
    const done = DAILY.every(t => d[t.key] >= t.need);
    return `<div class="card daily">
      <div class="daily-head"><b>今日のおせわ</b>${d.streak ? `<span class="pill good">${d.streak}日連続</span>` : ''}</div>
      <div class="daily-list">${DAILY.map(t => `<span class="daily-item${d[t.key] >= t.need ? ' done' : ''}">${t.label} <b>${Math.min(d[t.key], t.need)}/${t.need}</b></span>`).join('')}</div>
      ${d.claimed ? '<p class="muted small">今日のごほうびは受け取りずみ。また明日！</p>'
        : `<button class="act ${done ? 'primary' : ''} sm" data-action="claimDaily" ${done ? '' : 'disabled'}>ごほうび ${dailyReward(d)}コイン＋コオロギ5匹</button>`}
    </div>`;
  }

  // ---- ブリーダー依頼：条件に合う子をゆずると報酬がもらえる
  const ORDER_MORPHS = [
    ['ハイイエロー', 0.1], ['マックスノー', 0.2], ['トレンパーアルビノ', 0.35], ['マックスノー トレンパーアルビノ', 0.5],
    ['エクリプス', 0.45], ['スーパーマックスノー', 0.55], ['ハイポ', 0.55], ['キャロットテール', 0.5],
    ['タンジェリン', 0.6], ['ジャングル', 0.6], ['ラベンダー', 0.55], ['スーパーハイポ', 0.85], ['ストライプ', 0.85],
    ['ジャイアント', 0.35], ['ベルアルビノ', 0.4],
  ];
  const ORDER_TRAITS = [
    { key: 'tang', vals: [45, 55, 65, 75], label: v => `タンジェリン度${v}以上`, test: (g, v) => g.tang >= v, diff: v => (v - 35) / 45 },
    { key: 'spots', vals: [40, 30, 22, 14], label: v => `斑点の量${v}以下`, test: (g, v) => g.poly.spots <= v, diff: v => (50 - v) / 40 },
    { key: 'carrot', vals: [30, 45, 60], label: v => `しっぽのオレンジ${v}以上`, test: (g, v) => g.poly.carrot >= v, diff: v => v / 70 },
    { key: 'lav', vals: [45, 60, 75], label: v => `ラベンダー${v}以上`, test: (g, v) => g.poly.lav >= v, diff: v => v / 85 },
    { key: 'head', vals: [35, 20, 10], label: v => `頭の斑点${v}以下`, test: (g, v) => g.poly.head <= v, diff: v => (60 - v) / 55 },
  ];
  const BUYERS = ['はじめてレオパを飼う学生さん', '爬虫類ショップ「ヤモリ堂」', '地元のブリーダーさん', '繁殖を始めたい家族', '即売会に出るブリーダー', '動物ふれあい施設'];
  function makeOrder(now) {
    const o = { id: 'o' + (S.nextId++), buyer: pick(BUYERS), sex: Math.random() < 0.45 ? pick(['M', 'F']) : null, adult: Math.random() < 0.35, until: now + 18 * HOUR };
    let diff;
    if (Math.random() < 0.45) {
      const t = pick(ORDER_TRAITS), v = pick(t.vals);
      o.kind = 'trait'; o.key = t.key; o.val = v; o.what = t.label(v); diff = t.diff(v);
    } else {
      const [name, d] = pick(ORDER_MORPHS);
      o.kind = 'morph'; o.id2 = G.DEX.find(x => x.name === name).id; o.what = name; diff = d;
    }
    o.reward = Math.round((50 + diff * 220) * (o.sex ? 1.15 : 1) * (o.adult ? 1.5 : 1) / 5) * 5;
    return o;
  }
  function orderText(o) {
    return `${o.what}${o.sex ? `の${o.sex === 'M' ? 'オス' : 'メス'}` : ''}${o.adult ? '（アダルト）' : ''}`;
  }
  function fits(o, g) {
    if (g.saleLocked) return false;
    if (o.sex && g.sex !== o.sex) return false;
    if (o.adult && stageOf(g) !== 'adult') return false;
    if (g.gravid) return false;
    if (o.kind === 'morph') return G.dexMatches(g.genes, g.tang, g.poly).includes(o.id2);
    return ORDER_TRAITS.find(t => t.key === o.key).test(g, o.val);
  }
  function refreshOrders(now) {
    S.orders = (S.orders || []).filter(o => o.until > now);
    while (S.orders.length < 3) S.orders.push(makeOrder(now));
  }
  function ordersSection(now) {
    return `<h3 class="h3">ブリーダーからの依頼 <small class="muted">条件に合う子をゆずると報酬</small></h3>
      ${S.geckos.some(g => g.saleLocked) ? '<p class="muted small">ロック中の子は候補に含まれません。</p>' : ''}
      <div class="orders">${S.orders.map((o, i) => {
        const n = S.geckos.filter(g => fits(o, g)).length;
        return `<div class="order">
          <div class="order-main"><small class="muted">${esc(o.buyer)}</small><b>${esc(orderText(o))}</b>
          <small class="muted">あと${fmtLeft(o.until - now)} ・ ${n ? `条件に合う子 ${n}匹` : 'いま条件に合う子はいません'}</small></div>
          <button class="act ${n ? 'primary' : ''} sm" data-action="orderMenu" data-i="${i}" ${n ? '' : 'disabled'}>${o.reward} コイン</button>
        </div>`;
      }).join('')}</div>`;
  }

  // ---- 実績
  const ACH = [
    { id: 'h1', label: 'はじめてのふ化', reward: 30, test: () => S.stats.hatched >= 1 },
    { id: 'h10', label: '10匹ふ化させる', reward: 120, test: () => S.stats.hatched >= 10 },
    { id: 'h30', label: '30匹ふ化させる', reward: 350, test: () => S.stats.hatched >= 30 },
    { id: 'd5', label: '図鑑を5種類うめる', reward: 60, test: () => dexCount() >= 5 },
    { id: 'd10', label: '図鑑を10種類うめる', reward: 180, test: () => dexCount() >= 10 },
    { id: 'd16', label: '図鑑を16種類うめる', reward: 400, test: () => dexCount() >= 16 },
    { id: 'dall', label: `図鑑を${G.DEX.length}種類うめる`, reward: 1500, test: () => G.dexComplete(S.dex) },
    { id: 'o1', label: 'はじめての依頼達成', reward: 40, test: () => (S.stats.orders || 0) >= 1 },
    { id: 'o10', label: '依頼を10回達成', reward: 250, test: () => (S.stats.orders || 0) >= 10 },
    { id: 'tame', label: 'なれ度100の子を育てる', reward: 60, test: () => S.geckos.some(g => g.tame >= 100) },
    { id: 'gen5', label: '第5世代の子が生まれる', reward: 200, test: () => S.geckos.some(g => g.gen >= 5) },
    { id: 'shtctb', label: 'SHTCTB を生み出す', reward: 800, test: () => !!S.dex.SHTCTB },
    { id: 'streak7', label: '7日連続で今日のおせわ', reward: 200, test: () => (S.daily && S.daily.streak >= 7) },
  ];
  const dexCount = () => G.DEX.filter(d => S.dex[d.id]).length;
  function claimableAch() { S.ach = S.ach || {}; return ACH.filter(a => !S.ach[a.id] && achReady(a)); }
  function checkAch() {
    S.achievementMedals = S.achievementMedals || {};
    for (const id of ['dall', 'gen5', 'streak7']) if ((S.ach || {})[id] || ACH.find(a => a.id === id).test()) S.achievementMedals[id] = true;
    S.achSeen = S.achSeen || {};
    for (const a of claimableAch()) if (!S.achSeen[a.id]) { S.achSeen[a.id] = true; toast(`実績「${a.label}」達成！図鑑で受け取れます`); }
  }
  function achReady(a) { return !!(S.achievementMedals || {})[a.id] || a.test(); }
  function achBadge() { const n = claimableAch().length; return n ? `<span class="record-badge" aria-label="報酬を受け取れる実績 ${n}件">${n}</span>` : ''; }
  function achievementSection() {
    const rec = S.showRec || {};
    const awards = SHOW_LEVELS.map(lv => ({ label: `${lv.mark}の1位トロフィー`, img: SHOW_TROPHY_IMAGES[lv.id], ok: !!rec[lv.id], note: `${lv.name}で優勝` }));
    awards.push({ label: 'チャンピオンの1位トロフィー', img: 'assets/expo/trophy1.webp', ok: !!rec.champ, note: 'チャンピオン大会で優勝' });
    const medals = [['dall', '図鑑コンプリート', `図鑑に${G.DEX.length}種類を登録`, 'assets/expo/achievement-dex.webp'], ['gen5', '第5世代の繁殖', '第5世代の子が生まれる', 'assets/expo/achievement-generation.webp'], ['streak7', '7日連続のお世話', '今日のおせわを7日連続で達成', 'assets/expo/achievement-care.webp']];
    for (const [id, label, note, img] of medals) awards.push({ label, note, img, ok: !!(S.achievementMedals || {})[id] || !!(S.ach || {})[id] || ACH.find(a => a.id === id).test() });
    const count = awards.filter(a => a.ok).length + (S.license ? 1 : 0);
    return `<h3 class="h3">アチーブメント <small class="muted">${count} / ${awards.length + 1}</small></h3><p class="muted small">がんばった記念品のコレクション。達成すると色がつきます。</p><div class="achievement-grid">
      <button class="achievement-card license-award ${S.license ? 'earned' : 'locked'}" data-action="${S.license ? 'licenseView' : 'licenseStart'}">${S.license ? licenseCard() : '<img src="assets/img/license.webp" alt="レオパ販売ライセンス証">'}<b>レオパ販売ライセンス</b><small>${S.license ? '✓ 獲得済み · 証を見る' : 'クイズに合格して獲得'}</small></button>
      ${awards.map(a => `<div class="achievement-card ${a.ok ? 'earned' : 'locked'}"><img src="${a.img}" alt="${a.label}"><b>${a.label}</b><small>${a.ok ? '✓ 獲得済み' : a.note}</small></div>`).join('')}</div>`;
  }
  function achSection() {
    S.ach = S.ach || {};
    const got = ACH.filter(a => S.ach[a.id]).length;
    return `<h3 class="h3">実績 <small class="muted">${got} / ${ACH.length}</small></h3>
      <div class="ach-list">${ACH.map(a => {
        const done = !!S.ach[a.id], ok = !done && achReady(a);
        return `<div class="ach${done ? ' done' : ''}"><span>${esc(a.label)}</span>${done ? '<small class="muted">✓ 受け取りずみ</small>'
          : `<button class="act ${ok ? 'primary' : ''} sm" data-action="claimAch" data-id="${a.id}" ${ok ? '' : 'disabled'}>${ok ? '受け取る · ' : ''}${a.reward}</button>`}</div>`;
      }).join('')}</div>
      <p class="muted small">達成した実績の報酬を受け取れます。記念品は下のアチーブメントで見られます。</p>`;
  }
  function learnSection() {
    return `      <h3 class="h3">おぼえた飼育のポイント <small class="muted">${Object.keys(LEARN).filter(k => (S.learned || {})[k]).length} / ${Object.keys(LEARN).length}</small></h3>
      <div class="learn-list">${Object.entries(LEARN).filter(([k]) => (S.learned || {})[k]).map(([k, L]) => `<div class="learn on"><b>✓ ${L.t}</b><p>${L.d}</p></div>`).join('')}
        ${Object.keys(LEARN).some(k => !(S.learned || {})[k]) ? `<div class="learn"><b>？？？ あと ${Object.keys(LEARN).filter(k => !(S.learned || {})[k]).length}こ</b><p>毎日のお世話の中で、少しずつおぼえていきます</p></div>` : ''}</div>
      <p class="muted small">お世話をしていると、本物のレオパの飼い方で大切なことをおぼえていきます。</p>`;
  }
  Object.assign(ACTIONS, {
    claimDaily() {
      const d = dailyState();
      if (d.claimed || !DAILY.every(t => d[t.key] >= t.need)) return;
      const r = dailyReward(d);
      d.claimed = true;
      d.streak = (d.streak || 0) + 1;
      S.coins += r;
      S.food.cricket += 5;
      sfx('coin');
      toast(`ごほうび ${r}コインとコオロギ5匹を受け取りました`);
      checkAch(); renderView(); save();
    },
    orderMenu(t) {
      const o = S.orders[Number(t.dataset.i)];
      if (!o) return;
      if (!S.license) { needLicense(() => {}); return; }
      const list = S.geckos.filter(g => fits(o, g));
      openSheet(`<h3 class="sheet-title">${esc(o.buyer)}の依頼</h3>
        <p>${esc(orderText(o))}をさがしています。ゆずると <b>${o.reward} コイン</b>。</p>
        <div class="list">${list.map(g => `<button class="row" data-action="deliverMenu" data-i="${t.dataset.i}" data-id="${g.id}" ${S.geckos.length <= 1 ? 'disabled' : ''}>
          <span class="row-art">${A.swatch(g)}</span>
          <span class="row-main"><b>${esc(g.name)} ${sexMark(g)}</b><small>${esc(nameOf(g))} ・ ${STAGE_LABEL[stageOf(g)]}</small></span>
          <span class="row-side">ゆずる</span></button>`).join('')}</div>
        ${S.geckos.length <= 1 ? '<p class="muted small">さいごの1匹はゆずれません。</p>' : ''}`);
    },
    deliverMenu(t) {
      const o = S.orders[Number(t.dataset.i)], g = S.geckos.find(x => x.id === t.dataset.id);
      if (!o || !g || !fits(o, g) || S.geckos.length <= 1) return;
      ACTIONS.farewell(g, o.buyer, o.reward, `data-action="deliver" data-i="${t.dataset.i}" data-id="${g.id}"`);
    },
    deliver(t) {
      const i = Number(t.dataset.i), o = S.orders[i];
      const g = S.geckos.find(x => x.id === t.dataset.id);
      if (!o || !g || !fits(o, g) || S.geckos.length <= 1) return;
      if (!sendAway(g, o.reward, `${o.buyer}のもとへ旅立った`, 'orders')) return;
      S.orders.splice(i, 1, makeOrder(Date.now()));
      closeSheet();
      sfx('coin');
      toast(`${g.name}は${o.buyer}のもとへ。報酬 ${o.reward}コイン！`);
      checkAch(); renderView(); save();
    },
    claimAch(t) {
      const a = ACH.find(x => x.id === t.dataset.id);
      S.ach = S.ach || {};
      if (!a || S.ach[a.id] || !achReady(a)) return;
      S.ach[a.id] = true;
      S.coins += a.reward;
      sfx('coin');
      toast(`実績「${a.label}」の報酬 ${a.reward}コイン`);
      dexHTML = '';
      renderView(); save();
    },
  });

  // ======================================================
  // インテリア：ショップで買って、ケースごとにもようがえ
  // ======================================================
  const MAX_DECOR = 7;
  let editing = null; // { sel: 家具の番号 | null, place: 置く家具の種類 | null }
  const decorOf = g => { if (!g.decor) g.decor = L3.DEFAULT_DECOR.map(d => Object.assign({}, d)); return g.decor; };
  function setEditing(e) {
    editing = e;
    if (tank) tank.setEdit(e ? { sel: e.sel } : null);
    renderView();
  }
  // ---- ケージの大きさ・見た目（買うと持ち物になり、もようがえでケースごとに選べる）
  const cageOf = g => { if (!g.cage) g.cage = { size: 'std', theme: 'glass' }; return g.cage; };
  const cageDims = g => L3.CAGE_SIZES[cageOf(g).size] || L3.CAGE_SIZES.std;
  const cageOwn = () => {
    const own = S.cageOwn || (S.cageOwn = { std: 1, glass: 1 });
    if (S.secretDex[YOKOZUNA.id]) own.dohyo = 1;
    return own;
  };
  const cageFurniture = (kind, id) => kind === 'theme' ? ((L3.CAGE_THEMES[id] || {}).furniture || []).filter(t => L3.DECOR[t]) : [];
  function cageFurnitureList(ids) {
    return `<div class="cage-furniture-list">${ids.map(id => `<div>${thumb('decor', id)}<b>${L3.DECOR[id].name}</b><small>1個</small></div>`).join('')}</div>`;
  }
  function applyCage(g, kind, id) {
    const c = cageOf(g);
    if (kind === 'size') {
      c.size = id;
      // 小さくしたときは、はみ出した家具を内側へ寄せる
      const TK = cageDims(g);
      for (const d of decorOf(g)) {
        const r = L3.DECOR[d.t].r + 0.15;
        d.x = clamp(d.x, -TK.hw + r, TK.hw - r); d.z = clamp(d.z, -TK.hd + r, TK.hd - r);
      }
    } else c.theme = id;
  }
  function cageShop() {
    const own = cageOwn(), g = selected();
    const row = (kind, id, v) => {
      const has = own[id], on = g && cageOf(g)[kind] === id;
      return itemCard(kind, id, v, has ? (on ? '使用中' : '持っている') : cageFurniture(kind, id).length ? `${v.price} コイン・家具${v.furniture.length}点つき` : String(v.price), on);
    };
    return `<h3 class="h3">ケージの大きさ <small class="muted">${g ? `${esc(g.name)}のケースに使います` : ''}</small></h3>
      <div class="item-grid">${Object.entries(L3.CAGE_SIZES).map(([id, v]) => row('size', id, v)).join('')}</div>
      <h3 class="h3">ケージの見た目</h3>
      <div class="item-grid">${Object.entries(L3.CAGE_THEMES).filter(([id, v]) => own[id] || !v.expo && !v.secret && !v.gift).map(([id, v]) => row('theme', id, v)).join('')}</div>
      <p class="muted small">一度買えば、どのケースでも使えます。ケースごとの切りかえは「もようがえ」からもできます。</p>`;
  }
  function decorOk(g, x, z, t, skip) {
    const r = L3.DECOR[t].r;
    const TK = cageDims(g);
    if (Math.abs(x) > TK.hw - r - 0.1 || z < -TK.hd + r + 0.1 || z > TK.hd - r - 0.1) return 'ケースのはしに寄りすぎです';
    if (Math.hypot(x - (TK.hw - 1.1), z - (-TK.hd + 0.7)) < r + 0.7) return 'そこはトイレの場所です';
    for (let i = 0; i < decorOf(g).length; i++) {
      if (i === skip) continue;
      const d = decorOf(g)[i];
      if (Math.hypot(x - d.x, z - d.z) < r + L3.DECOR[d.t].r - 0.25) return 'ほかの家具と重なっています';
    }
    return '';
  }
  function floorTap(x, z) {
    const g = selected();
    if (!g || !editing) return;
    const list = decorOf(g);
    if (editing.place) {
      if (!(S.decorInv[editing.place] > 0)) { setEditing({ sel: null, place: null }); return; }
      if (list.length >= MAX_DECOR) { toast(`1つのケースに置けるのは${MAX_DECOR}個までです`); return; }
      const err = decorOk(g, x, z, editing.place);
      if (err) { toast(err); return; }
      list.push({ t: editing.place, x: +x.toFixed(2), z: +z.toFixed(2), rot: 0 });
      S.decorInv[editing.place]--;
      sfx('tap');
      toast(`${L3.DECOR[editing.place].name}を置きました`);
      setEditing({ sel: list.length - 1, place: null });
    } else if (editing.sel != null) {
      const d = list[editing.sel];
      const err = decorOk(g, x, z, d.t, editing.sel);
      if (err) { toast(err); return; }
      d.x = +x.toFixed(2); d.z = +z.toFixed(2);
      setEditing({ sel: editing.sel, place: null });
    }
    save();
  }
  function decorTap(i) { if (editing) setEditing({ sel: i, place: null }); }
  // ---- おすすめ配置：持っている家具から選び、見栄えのする場所に置く
  // 役わり：水入れ → シェルター → 登れる家具 → 植物 → 飾り の順に選ぶ
  const decorRole = (id, d) => d.drink ? 'dish' : d.shelter ? 'shelter' : decorCategoryOf(id, d) === 'plant' ? 'plant' : d.climb ? 'climb' : 'ornament';
  // ケージの見た目に合う家具（恐竜時代なら恐竜、おかしの家ならおかし、ショー限定ケースならショー限定の家具）
  const THEME_DECOR = { dino: /^(trex|trike|stego|para)$/, candy: /^(donut|cookie|cake|ginger)$/ };
  function themeFits(g, id, d) {
    const th = cageOf(g).theme;
    if (d.theme === th || d.gift === th) return true;
    if (th === 'expoGold') return d.expo === 'gold';
    if (th === 'expoNight') return d.expo === 'night';
    return !!(THEME_DECOR[th] && THEME_DECOR[th].test(id));
  }
  // 置き場所の目安（u：横 -1左〜1右、右が暖かい側／v：奥 -1〜手前 1）。右奥の角はトイレの場所
  const DECOR_SLOTS = {
    shelter: [[0.55, -0.3], [0.6, 0.3], [-0.6, -0.45]],
    dish: [[-0.62, 0.45], [-0.3, 0.58], [0.05, 0.55]],
    climb: [[-0.15, -0.5], [-0.62, -0.45], [0.2, -0.55], [0.05, 0.05]],
    plant: [[-0.88, -0.78], [0.3, -0.82], [0.9, 0.2], [-0.88, 0.62], [-0.45, -0.85], [0.9, 0.78]],
    ornament: [[0.35, 0.62], [-0.08, 0.72], [0.75, 0.72], [-0.45, 0.15], [0.1, -0.15]],
  };
  const ROLE_ORDER = ['shelter', 'climb', 'dish', 'plant', 'ornament'];
  function pickRecommended(g, pool) {
    const left = Object.assign({}, pool), picks = [];
    const score = id => { const d = L3.DECOR[id]; return (themeFits(g, id, d) ? 1000 : 0) + d.price; };
    const take = (role, n, allowDup) => {
      for (let k = 0; k < n && picks.length < MAX_DECOR; k++) {
        const ids = Object.keys(left).filter(id => left[id] > 0 && decorRole(id, L3.DECOR[id]) === role && (allowDup || !picks.includes(id)));
        if (!ids.length) return;
        ids.sort((a, b) => score(b) - score(a));
        picks.push(ids[0]); left[ids[0]]--;
      }
    };
    const themed = Object.keys(left).filter(id => left[id] > 0 && themeFits(g, id, L3.DECOR[id])).length;
    take('dish', 1); take('shelter', 1); take('climb', themed ? 1 : 2); take('plant', themed ? 1 : 2); take('ornament', themed ? 3 : 2);
    // あまったら、ちがう家具 → 同じ家具の2つ目 の順で埋める（水入れ・シェルターは後回し）
    for (const allowDup of [false, true]) for (const role of ['ornament', 'plant', 'climb', 'shelter', 'dish']) take(role, MAX_DECOR, allowDup);
    return picks;
  }
  function autoDecor(g) {
    const list = decorOf(g), TK = cageDims(g);
    const pool = Object.assign({}, S.decorInv);
    for (const d of list) pool[d.t] = (pool[d.t] || 0) + 1;
    const picks = pickRecommended(g, pool);
    picks.sort((a, b) => ROLE_ORDER.indexOf(decorRole(a, L3.DECOR[a])) - ROLE_ORDER.indexOf(decorRole(b, L3.DECOR[b])) || L3.DECOR[b].r - L3.DECOR[a].r);
    list.length = 0;
    const used = new Set(), r = prngApp(strHash(g.id + ':decor')), placed = [];
    const fits = (x, z, t, gap) => !decorOk(g, x, z, t) && list.every(d => Math.hypot(x - d.x, z - d.z) >= L3.DECOR[t].r + L3.DECOR[d.t].r - 0.25 + gap);
    for (const t of picks) {
      const role = decorRole(t, L3.DECOR[t]), slots = DECOR_SLOTS[role];
      let spot = null;
      for (const [k, [u, v]] of slots.entries()) {
        if (used.has(role + k)) continue;
        const x = u * TK.hw + (r() - 0.5) * 0.3, z = v * TK.hd + (r() - 0.5) * 0.3;
        if (fits(x, z, t, 0.35)) { spot = [x, z]; used.add(role + k); break; }
      }
      if (!spot) {
        // 目安の場所がふさがっていたら、近い場所を探す（すきまを少しずつ狭める）
        const [au, av] = slots[0], cand = [];
        for (let x = -TK.hw; x <= TK.hw; x += 0.5) for (let z = -TK.hd; z <= TK.hd; z += 0.5) cand.push([x, z, Math.hypot(x / TK.hw - au, z / TK.hd - av)]);
        cand.sort((a, b) => a[2] - b[2]);
        for (const gap of [0.35, 0]) { const c = cand.find(([x, z]) => fits(x, z, t, gap)); if (c) { spot = c; break; } }
      }
      if (!spot) continue;
      const rot = role === 'plant' || role === 'ornament' ? +(r() * Math.PI * 2).toFixed(2) : role === 'climb' ? +((r() - 0.5) * 0.6).toFixed(2) : 0;
      list.push({ t, x: +spot[0].toFixed(2), z: +spot[1].toFixed(2), rot });
      placed.push(t);
    }
    // 持ち物の数を合わせる（置いたぶんを減らす）
    const inv = {};
    for (const [t, n] of Object.entries(pool)) inv[t] = n;
    for (const t of placed) inv[t]--;
    for (const t of Object.keys(inv)) if (inv[t] <= 0) delete inv[t];
    S.decorInv = inv;
    return placed.length;
  }
  function clearDecor(g) {
    const list = decorOf(g), n = list.length;
    for (const d of list) S.decorInv[d.t] = (S.decorInv[d.t] || 0) + 1;
    list.length = 0;
    return n;
  }
  function editPanel(g) {
    const list = decorOf(g);
    const inv = Object.entries(S.decorInv).filter(([, n]) => n > 0);
    const sel = editing.sel != null ? list[editing.sel] : null;
    const hint = editing.place ? `${L3.DECOR[editing.place].name}を置く場所を、ケースの床でタップしてね`
      : sel ? `${L3.DECOR[sel.t].name}を選択中。床をタップすると動かせます`
      : 'ケースの家具をタップして選ぶか、下から置く家具をえらんでね';
    return `<div class="card edit-panel">
      <div class="gc-head"><b>もようがえ中</b><small class="muted">${list.length} / ${MAX_DECOR} 個</small></div>
      <p class="muted small">${hint}</p>
      ${sel ? `<div class="actions"><button class="act sm" data-action="rotateDecor">向きを変える</button><button class="act sm" data-action="storeDecor">しまう</button></div>` : ''}
      <div class="actions"><button class="act sm" data-action="decorAutoAsk" ${list.length || inv.length ? '' : 'disabled'}>おすすめに並べる</button><button class="act sm" data-action="decorClearAsk" ${list.length ? '' : 'disabled'}>ぜんぶ片付ける</button></div>
      <div class="label">ケージ</div>
      <div class="decor-inv">${Object.entries(L3.CAGE_SIZES).filter(([id]) => cageOwn()[id]).map(([id, v]) => `<button class="chip${cageOf(g).size === id ? ' on' : ''}" data-action="setCageOpt" data-kind="size" data-id="${id}">${v.name}</button>`).join('')}</div>
      <div class="decor-inv">${Object.entries(L3.CAGE_THEMES).filter(([id]) => cageOwn()[id]).map(([id, v]) => `<button class="chip${cageOf(g).theme === id ? ' on' : ''}" data-action="setCageOpt" data-kind="theme" data-id="${id}">${v.name}</button>`).join('')}</div>
      <div class="label">持っている家具</div>
      ${inv.length ? `<div class="decor-inv">${inv.map(([t, n]) => `<button class="chip${editing.place === t ? ' on' : ''}" data-action="pickDecor" data-t="${t}">${L3.DECOR[t].name} ×${n}</button>`).join('')}</div>`
        : '<p class="muted small">しまった家具や、ショップで買った家具がここに並びます。</p>'}
      <button class="act primary wide" data-action="editDone">もようがえをおわる</button>
    </div>`;
  }
  function famNode(x, role, cls) {
    if (!x) return `<div class="fam-node unknown ${cls}"><small>${role}</small><b>？</b><small>わからない</small></div>`;
    const known = x.genes && visibleRecord(x);
    return `<div class="fam-node ${cls}"><small>${role}</small><b>${known ? A.swatch(x) : ''}${esc(x.name)}</b><small>${known ? esc(nameOf(x)) : ''}</small></div>`;
  }
  // くらべる画面は家系のIDから開く。直前の一覧やアルバムはそのまま戻せるようにする。
  let recentHatch = null;
  const visibleRecord = g => !g?.secretMorph || (G.dexComplete(S.dex) && S.secretDex[g.secretMorph]);
  const canShow = g => window.LeopaCompare.known(g) && visibleRecord(g);
  function compareLabel(g) {
    const parents = g.parents || {};
    return [parents.mom, parents.dad].some(p => canShow(typeof p === 'string' ? S.familyRecords?.[p] : p))
      ? '親子でくらべる' : '成長をくらべる';
  }
  function compareButton(g, goal) {
    if (!canShow(g)) return '';
    const label = goal ? '予想とこの子を見る' : compareLabel(g);
    return `<button type="button" class="act cmp-entry" data-action="compare" data-who="${esc(g.id)}"${goal ? ` data-goal="${esc(goal.target)}"` : ''}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="5" width="8" height="14" rx="2"/><rect x="14" y="5" width="8" height="14" rx="2"/><path d="m2 15 4-4 4 4m4 0 4-4 4 4"/></svg>
      ${label}</button>`;
  }
  function reviewGoal(goal, family, all) {
    const entry = breedingTarget(goal.target);
    if (!entry || (entry.slot && !S.secretDex[entry.id])) return '';
    const { child, mom, dad } = family;
    let forecast = goal.prediction;
    // 旧版は予想の数値を持たない。記録のある親で計算し直した場合は明記する。
    if (!forecast && !entry.slot) {
      // 片親だけを保存した古い目標に、別のペアの親を補わない。
      const planned = goal.mom || goal.dad;
      const m = planned ? all[goal.mom] : mom, d = planned ? all[goal.dad] : dad;
      if (canShow(m) && canShow(d)) forecast = { mom: m.id, dad: d.id, ...G.targetChance(m, d, goal.target) };
    }
    let forecastText = goal.target === YOKOZUNA.id ? '大人になってから達成する目標です。' : '予想の記録はありません。';
    let note = '';
    if (forecast) {
      const m = all[forecast.mom], d = all[forecast.dad];
      const pair = m && d ? `${esc(m.name)} × ${esc(d.name)}` : '';
      const chance = pairPercent(forecast.p);
      forecastText = `${goal.prediction ? '保存した予想' : '親の記録から再計算'}　${pair}<br>この目標の確率　卵1こごとに ${forecast.approximate ? '目安 ' : ''}${chance}`;
      if (!mom?.genes || !dad?.genes) note = '生まれた子の両親の記録がそろっていません。';
      else if (forecast.mom !== mom.id || forecast.dad !== dad.id) {
        note = `別のペア（${esc(mom.name)} × ${esc(dad.name)}）から生まれました。`;
      }
    }
    return `<div class="cmp-goal">
      <b>✓ ${esc(entry.name)}の目標を達成</b>
      <p>${forecastText}</p><p>${esc(child.name)}　${esc(nameOf(child))}</p>
      ${note ? `<p>${note}</p>` : ''}</div>`;
  }
  function openComparison(id, from) {
    const all = window.LeopaFamily.sync(S), child = all[id];
    if (!canShow(child)) { toast('姿の記録がありません'); return; }
    const parent = key => {
      const p = all[child.parents?.[key]];
      return p && p.id !== id && visibleRecord(p) ? p : null;
    };
    const family = { child, mom: parent('mom'), dad: parent('dad') };
    const goal = from?.dataset.goal && S.breedingGoals.find(g => g.target === from.dataset.goal && g.childId === id && g.achievedAt);
    const body = $('#sheetBody'), fromSheet = from && body.contains(from);
    let back;
    if (fromSheet) {
      const top = body.scrollTop, source = document.createDocumentFragment();
      source.append(...body.childNodes);
      back = () => {
        body.replaceChildren(source);
        body.scrollTop = top;
        from.focus({ preventScroll: true });
      };
    }
    openSheet('<section id="comparison" aria-label="家族アルバム"></section>', { focus: false });
    window.LeopaCompare.mount($('#comparison'), family, {
      esc, portrait, nameOf, stageOf, labels: STAGE_LABEL, live: new Set(S.geckos.map(g => g.id)), back, close: closeSheet,
      goal: goal ? reviewGoal(goal, family, all) : '', next: !fromSheet && recentHatch === id ? nextHatchButton(false) : '',
    });
    $('#comparison button').focus({ preventScroll: true });
  }
  ACTIONS.compare = t => openComparison(t.dataset.who, t);

  function familyTree(g) {
    const all = window.LeopaFamily.sync(S), f = window.LeopaFamily.relatives(S, g.id);
    if (!f || !f.mom && !f.dad) return `<p class="muted small">${g.hatched ? '親の記録がありません（記録を始める前に生まれた子です）' : 'ショップからおむかえした子なので、親はわかりません。この子から新しい家系が始まります'}</p>`;
    const { mom, dad } = f, gp = p => p ? { mom: all[p.parents.mom], dad: all[p.parents.dad] } : {};
    return `<div class="family">
      ${famNode(g, 'この子', 'me')}
      ${famNode(dad, '父 ♂', 'p1')}${famNode(mom, '母 ♀', 'p2')}
      ${famNode(gp(dad).dad, '父方の祖父', 'g1')}${famNode(gp(dad).mom, '父方の祖母', 'g2')}${famNode(gp(mom).dad, '母方の祖父', 'g3')}${famNode(gp(mom).mom, '母方の祖母', 'g4')}
    </div>`;
  }
  function familyCard(g, role, focus) {
    if (!g) return `<div class="lineage-node unknown"><small>${role}</small><b>？</b><small>親の記録なし</small></div>`;
    const live = S.geckos.some(x => x.id === g.id), known = !!g.genes && visibleRecord(g);
    const inner = `<small>${role}</small><b>${known ? A.swatch(g) : ''}${esc(g.name)} ${g.sex ? sexMark(g) : ''}</b><span>${known ? esc(nameOf(g)) : 'モルフの記録なし'}</span><small>${g.gen ? `第${g.gen}世代 ・ ` : ''}${live ? 'いっしょに暮らしています' : '家系の記録'}</small>`;
    return focus ? `<div class="lineage-node focus">${inner}</div>` : `<button class="lineage-node" data-action="family" data-id="${esc(g.id)}">${inner}<small class="lineage-link">この子の家系を見る →</small></button>`;
  }
  ACTIONS.family = function (t) {
    const all = window.LeopaFamily.sync(S), id = t && t.dataset.id || (selected() || {}).id, f = window.LeopaFamily.relatives(S, id);
    if (!f) return;
    const grandparents = [['父方の祖父', f.dad && all[f.dad.parents.dad]], ['父方の祖母', f.dad && all[f.dad.parents.mom]], ['母方の祖父', f.mom && all[f.mom.parents.dad]], ['母方の祖母', f.mom && all[f.mom.parents.mom]]];
    openSheet(`<div class="lineage"><p class="eyebrow">家系図</p><h3 class="sheet-title">${esc(f.g.name)}の家族</h3><p class="muted small">名前を押すと、その子の親・子・孫を見られます。</p>
      <div class="lineage-grid">${familyCard(f.dad, '父 ♂')}${familyCard(f.mom, '母 ♀')}</div><div class="lineage-join" aria-hidden="true">↓</div>${familyCard(f.g, 'いま見ている子', true)}
      ${compareButton(f.g)}
      <h4 class="h4">子 ${f.children.length}匹</h4>${f.children.length ? '<div class="lineage-grid" id="familyChildren"></div>' : '<p class="muted small">子の記録はまだありません。</p>'}
      <h4 class="h4">孫 ${f.grandchildren.length}匹</h4>${f.grandchildren.length ? '<div class="lineage-grid" id="familyGrandchildren"></div>' : '<p class="muted small">孫の記録はまだありません。</p>'}
      <details class="lineage-ancestors"><summary>祖父母も見る</summary><div class="lineage-grid">${grandparents.map(([label, x]) => familyCard(x, label)).join('')}</div></details>
      <p class="muted small">記録が残っている家族を表示しています。里親に出した子の家系も残ります。</p>
      <div class="actions">${selected() && selected().id !== id ? `<button class="act" data-action="family" data-id="${selected().id}">育てている子に戻る</button>` : ''}<button class="act primary" data-action="closeSheet">とじる</button></div></div>`);
    if (f.children.length) fillList($('#familyChildren'), f.children, x => familyCard(x, '子'), 0, 48);
    if (f.grandchildren.length) fillList($('#familyGrandchildren'), f.grandchildren, x => familyCard(x, '孫'), 0, 48);
    save();
  };
  function speedShop() {
    return `<h3 class="h3">せいちょうの速さ <small class="muted">ごはん・抱卵・ふ化の進み方もかわります</small></h3>
      <div class="list">${SPEEDS.map(v => {
        const open = v.timed ? S.speed36Until > Date.now() : !v.cost || S.speedOpen;
        const on = speedX() === v.x;
        return `<button class="row${on ? ' on' : ''}" data-action="setSpeed" data-x="${v.x}" ${on || (!open && S.coins < v.cost) ? 'disabled' : ''}>
          <span class="row-main"><b>${v.name}${on ? '（いま）' : ''}</b><small>${v.note}${v.timed && open ? `<br>のこり ${fmtLeft(S.speed36Until - Date.now())}` : ''}</small></span>
          ${open ? '' : `<span class="row-side price">${v.cost}</span>`}
        </button>${v.timed && open ? `<button class="row" data-action="extendSpeed36" ${S.coins < v.cost ? 'disabled' : ''}><span class="row-main"><b>36倍速を24時間延長する</b><small>残り時間に実時間24時間を追加。何度でも延長できます</small></span><span class="row-side price">${v.cost}</span></button>` : ''}`;
      }).join('')}</div>
      <p class="muted small">速いほど、おなかも早くすきます（3倍速で約1.7倍、12倍速で約3.5倍、36倍速で6倍）。36倍速は期限が来ると、直前に選んだ通常の速度に戻ります。自動で購入しません。</p>`;
  }
  // 見本写真：撮りおわっていればそのまま、まだなら後で1枚ずつ撮って差しこむ
  function thumb(kind, id, cls) {
    if (!L3.supported) return `<span class="item-img ${cls || ''} none"></span>`;
    const url = L3.itemPhotoReady(kind, id);
    return `<img class="item-img ${cls || ''}" alt="" ${url ? `src="${url}"` : `data-thumb="${kind}|${id}"`}>`;
  }
  let thumbBusy = false;
  function fillThumbs() {
    if (thumbBusy) return;
    const img = document.querySelector('img[data-thumb]:not([src])');
    if (!img) return;
    thumbBusy = true;
    setTimeout(() => {
      const [kind, id] = img.dataset.thumb.split('|');
      let url = '';
      try { url = L3.itemPhoto(kind, id); } catch (e) { /* 撮れなくても続ける */ }
      if (url === null) { thumbBusy = false; setTimeout(fillThumbs, 400); return; }
      document.querySelectorAll(`img[data-thumb="${kind}|${id}"]`).forEach(el => { if (url) el.src = url; else el.removeAttribute('data-thumb'); });
      thumbBusy = false;
      fillThumbs();
    }, 40);
  }
  function itemCard(kind, id, v, side, on) {
    return `<button class="item-card${on ? ' on' : ''}" data-action="itemPreview" data-kind="${kind}" data-id="${id}">
      ${thumb(kind, id)}
      <b>${v.name}</b>
      <span class="item-side ${/^\d+$/.test(side) ? 'price' : ''}">${side}</span>
    </button>`;
  }
  // ショーの用品ブースでは、その週の10種類が半額
  const decorPriceNow = id => (view === 'expo' && S.expo && S.expo.decor.includes(id) ? expoDecorPrice(id) : L3.DECOR[id].price);
  const DECOR_CATEGORIES = [['all', 'すべて'], ['care', 'お世話用品'], ['plant', '植物'], ['climb', '登れる家具'], ['ornament', '飾り']];
  let interiorSection = 'decor';
  let decorCategory = 'all'; // 表示用の選択。セーブの項目は増やさない。
  let decorTheme = 'all';
  const furnitureThemes = () => Object.keys(L3.CAGE_THEMES).filter(id => Object.values(L3.DECOR).some(d => d.theme === id));
  const decorCategoryOf = (id, d) => (d.shelter || d.drink) ? 'care' : (d.soft || /^(plant|grass|flower|mushroom)/.test(id)) ? 'plant' : d.climb ? 'climb' : 'ornament';
  function interiorShop() {
    const items = Object.entries(L3.DECOR).filter(([, d]) => !d.expo && !d.gift && (decorTheme === 'all' || d.theme === decorTheme));
    const filtered = items.filter(([id, d]) => decorCategory === 'all' || decorCategoryOf(id, d) === decorCategory);
    return `<h3 class="h3">家具 <small class="muted">買った家具は「もようがえ」で置けます</small></h3>
      <label class="decor-theme" for="decorTheme">ケージに合わせて探す<select id="decorTheme"><option value="all" ${decorTheme === 'all' ? 'selected' : ''}>すべての家具</option>${furnitureThemes().map(id => `<option value="${id}" ${decorTheme === id ? 'selected' : ''}>${L3.CAGE_THEMES[id].name}の家具（5点）</option>`).join('')}</select></label>
      <div class="decor-tabs" role="group" aria-label="家具の用途">${DECOR_CATEGORIES.map(([key, label]) => `<button type="button" aria-pressed="${decorCategory === key}" aria-controls="decorItems" class="${decorCategory === key ? 'on' : ''}" data-action="decorCategory" data-category="${key}">${label}<small>${items.filter(([id, d]) => key === 'all' || decorCategoryOf(id, d) === key).length}</small></button>`).join('')}</div>
      <div id="decorItems" class="item-grid" aria-label="${DECOR_CATEGORIES.find(([key]) => key === decorCategory)[1]}">${filtered.map(([t, d]) => itemCard('decor', t, d, String(d.price))).join('')}</div>`;
  }
  document.addEventListener('change', ev => {
    if (ev.target.id !== 'decorTheme' || !['all', ...furnitureThemes()].includes(ev.target.value)) return;
    decorTheme = ev.target.value; renderView();
    document.getElementById('decorTheme')?.focus({ preventScroll: true });
  });
  Object.assign(ACTIONS, {
    matchingDecor(t) {
      if (!furnitureThemes().includes(t.dataset.theme)) return;
      decorTheme = t.dataset.theme; decorCategory = 'all'; interiorSection = 'decor';
      closeSheet(); renderView();
    },
    interiorSection(t) {
      if (!['decor', 'cage'].includes(t.dataset.section)) return;
      interiorSection = t.dataset.section;
      renderView();
    },
    decorCategory(t) {
      if (!DECOR_CATEGORIES.some(([key]) => key === t.dataset.category)) return;
      decorCategory = t.dataset.category;
      renderView();
      const button = document.querySelector(`.decor-tabs [data-category="${decorCategory}"]`);
      if (button) button.focus({ preventScroll: true });
    },
    editStart() { if (selected()) setEditing({ sel: null, place: null }); },
    editDone() {
      const previous = dohyoGecko;
      setEditing(null); save();
      if (dohyoGecko && dohyoGecko !== previous) $('#tank3d').scrollIntoView({ block: 'nearest' });
    },
    pickDecor(t) { setEditing({ sel: null, place: editing && editing.place === t.dataset.t ? null : t.dataset.t }); },
    rotateDecor() {
      const g = selected(); const d = g && editing && decorOf(g)[editing.sel];
      if (!d) return;
      d.rot = ((d.rot || 0) + Math.PI / 2) % (Math.PI * 2);
      renderView(); save();
    },
    decorAutoAsk() {
      const g = selected(); if (!g || !editing) return;
      openSheet(`<h3 class="sheet-title">おすすめに並べる</h3>
        <p>持っている家具から、${esc(g.name)}のケースに合うものを${MAX_DECOR}個まで選んで並べます。シェルターは暖かい側、水入れは涼しい側に置きます。</p>
        ${decorOf(g).length ? '<p class="muted small">いま置いている家具は、いったん片付けてから並べなおします。</p>' : ''}
        <div class="actions"><button class="act" data-action="closeSheet">やめる</button><button class="act primary" data-action="decorAuto">並べる</button></div>`);
    },
    decorAuto() {
      const g = selected(); if (!g) return;
      closeSheet();
      const n = autoDecor(g);
      sfx('tap'); toast(n ? `おすすめの家具を${n}個並べました` : '置ける家具がありません');
      setEditing({ sel: null, place: null }); save();
    },
    decorClearAsk() {
      const g = selected(); if (!g || !editing || !decorOf(g).length) return;
      openSheet(`<h3 class="sheet-title">ぜんぶ片付ける</h3>
        <p>${esc(g.name)}のケースの家具を、ぜんぶ持ち物にしまいます。</p>
        <p class="muted small">シェルターや水入れもしまうので、あとでまた置いてあげてね。</p>
        <div class="actions"><button class="act" data-action="closeSheet">やめる</button><button class="act primary" data-action="decorClear">片付ける</button></div>`);
    },
    decorClear() {
      const g = selected(); if (!g) return;
      closeSheet();
      const n = clearDecor(g);
      toast(`家具を${n}個しまいました`);
      setEditing({ sel: null, place: null }); save();
    },
    storeDecor() {
      const g = selected(); if (!g || !editing || editing.sel == null) return;
      const [d] = decorOf(g).splice(editing.sel, 1);
      S.decorInv[d.t] = (S.decorInv[d.t] || 0) + 1;
      toast(`${L3.DECOR[d.t].name}をしまいました`);
      setEditing({ sel: null, place: null }); save();
    },
    itemPreview(t) {
      const kind = t.dataset.kind, id = t.dataset.id;
      const v = kind === 'decor' ? L3.DECOR[id] : (kind === 'size' ? L3.CAGE_SIZES : L3.CAGE_THEMES)[id];
      if (!v || v.secret && !S.secretDex[v.secret] || v.gift && (kind === 'decor' || !cageOwn()[id])) return;
      const g = selected();
      let info = '', btn = '', bundle = '';
      if (kind === 'decor') {
        const pr = decorPriceNow(id);
        info = `${S.decorInv[id] ? `手持ち ${S.decorInv[id]}個 ・ ` : ''}${v.shelter ? 'もぐって眠れるシェルター' : 'ケースに置ける家具'}${pr < v.price ? ` ・ ショー特価（いつもは ${v.price}）` : ''}`;
        btn = `<button class="act primary" data-action="buyDecor" data-t="${id}" ${S.coins < pr ? 'disabled' : ''}>${pr} コインで買う</button>`;
      } else {
        const has = cageOwn()[id], on = g && cageOf(g)[kind] === id;
        info = kind === 'size' ? '同じ大きさのレオパと並べた見本です' : 'レギュラーサイズの見本です';
        const gifts = cageFurniture(kind, id);
        if (gifts.length) bundle = `<section class="cage-furniture">${has ? '' : `<p class="cage-set-price">${v.price} コイン</p>`}<h4 class="h4">${has ? 'セットの家具' : `初回購入で家具${gifts.length}点つき`}</h4><p class="small">${has ? '家具はショップで単品でも買えます。' : '1個ずつ持ち物に追加します。「もようがえ」で置けます。家具は単品でも買えます。'}</p>${cageFurnitureList(gifts)}</section>`;
        btn = on ? '<button class="act" disabled>いまのケースで使用中</button>'
          : has ? `<button class="act primary" data-action="buyCage" data-kind="${kind}" data-id="${id}">${g ? `${esc(g.name)}のケースに使う` : '使う'}</button>`
          : `<button class="act primary" data-action="buyCage" data-kind="${kind}" data-id="${id}" ${S.coins < v.price ? 'disabled' : ''}>${v.price} コインで買う${g ? `（${esc(g.name)}のケースに使う）` : ''}</button>`;
      }
      openSheet(`<div class="item-preview">
        ${thumb(kind, id, 'big')}
        <h3 class="sheet-title">${v.name}</h3>
        <p>${v.desc}</p>
        <p class="muted small">${info}</p>
        ${bundle}
        ${kind === 'theme' && furnitureThemes().includes(id) ? `<button class="act wide" data-action="matchingDecor" data-theme="${id}">このケージに合う家具を見る</button>` : ''}
        <div class="sheet-actions">${btn}<button class="act" data-action="closeSheet">とじる</button></div>
      </div>`);
      fillThumbs();
    },
    buyDecor(t) {
      const d = L3.DECOR[t.dataset.t];
      if (d?.gift) return;
      const pr = d ? decorPriceNow(t.dataset.t) : 0;
      if (!d || S.coins < pr) { toast('コインが足りません'); return; }
      S.coins -= pr;
      S.decorInv[t.dataset.t] = (S.decorInv[t.dataset.t] || 0) + 1;
      sfx('buy');
      toast(`${d.name}を買いました。ケースの「もようがえ」で置けます`);
      if (t.closest && t.closest('#sheet')) closeSheet();
      renderView(); save();
    },
  });

  // ======================================================
  // 成長記録アルバム
  // 節目（おむかえ・成長・脱皮・産卵など）は、そのときの見た目を覚えておいて写真を撮り直す。
  // 「写真をとる」ではケースの今の様子を JPEG で残す（1匹あたり最大 12 枚）。
  // ======================================================
  const MAX_PHOTOS = 12;
  function albumOf(g) {
    S.albums = S.albums || {};
    const a = S.albums[g.id] || (S.albums[g.id] = { name: g.name, sex: g.sex, entries: [] });
    a.name = g.name; a.sex = g.sex; a.morph = nameOf(g);
    return a;
  }
  function memo(g, text, withLook) {
    const e = { t: Date.now(), text };
    // 自動の記録には写真をつけない（写真はカメラで撮ったものだけ）
    albumOf(g).entries.push(e);
  }
  const fmtDate = t => { const d = new Date(t); return `${d.getMonth() + 1}月${d.getDate()}日 ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };
  const ageText = g => { const d = Math.floor((Date.now() - g.born) / 86400000); return d < 1 ? 'きょう' : `${d}日目`; };
  function openAlbum(id) {
    const g = S.geckos.find(x => x.id === id);
    // アルバムができる前から暮らしている子は、ここでアルバムを作る
    if (g && !(S.albums && S.albums[id])) { memo(g, 'アルバムをはじめた', true); save(); }
    const a = S.albums && S.albums[id];
    if (!a) { toast('アルバムが見つかりませんでした'); return; }
    const record = g || S.familyRecords?.[id];
    const photos = a.entries.filter(e => e.img || e.pid).length;
    openSheet(`<p class="eyebrow">成長記録アルバム</p>
      <h3 class="sheet-title">${esc(record?.name || a.name)} <span class="sex ${a.sex}">${a.sex === 'M' ? '♂' : '♀'}</span></h3>
      <p class="muted small">${visibleRecord(record) ? esc(a.morph || '') : ''}${g ? ` ・ いっしょに暮らして ${ageText(g)}` : ' ・ 旅立ちました'}</p>
      ${compareButton(record)}
      ${canShow(record) ? `<button class="act" data-action="gallery" data-id="${esc(id)}">わが家の展示室</button>` : ''}
      ${g ? `<button class="act primary" data-action="snapPhoto" data-id="${id}" ${photos >= MAX_PHOTOS ? 'disabled' : ''}>いまの様子を写真にとる（${photos}/${MAX_PHOTOS}）</button>` : ''}
      <ol class="album">${a.entries.slice().reverse().map((e, i) => {
        const idx = a.entries.length - 1 - i;
        const src = getPhoto(e);
        const pic = src ? `<img src="${src}" alt="">` : '';
        return `<li class="album-item${src ? ' photo' : ''}">
          ${pic ? `<div class="album-pic">${pic}</div>` : ''}
          <div class="album-text"><small class="muted">${fmtDate(e.t)}</small><span>${esc(e.text)}</span>
          ${src ? `<button class="link-btn" data-action="delPhoto" data-id="${id}" data-i="${idx}">この写真を消す</button>` : ''}</div>
        </li>`;
      }).join('')}</ol>`);
  }
  function albumList(albums, page) {
    const live = new Set(S.geckos.map(g => g.id));
    fillList($('#albumRows'), albums, ([id, a]) =>
      `<button class="chip" data-action="album" data-id="${esc(id)}">${esc(a.name)} <span class="sex ${a.sex}">${a.sex === 'M' ? '♂' : '♀'}</span>${live.has(id) ? '' : ' <small class="muted">旅立ち</small>'}</button>`, page);
  }
  Object.assign(ACTIONS, {
    album(t) { openAlbum(t.dataset.id || S.selected); },
    snapPhoto(t) {
      const g = S.geckos.find(x => x.id === t.dataset.id);
      if (!g || !tank) return;
      const a = albumOf(g);
      if (a.entries.filter(e => e.img || e.pid).length >= MAX_PHOTOS) return;
      closeSheet();
      if (view !== 'case' || S.selected !== g.id) { S.selected = g.id; switchView('case'); }
      // シートが閉じて画面が落ちついてから撮る
      setTimeout(() => {
        let img;
        try { img = tank.snapshot(); } catch (e) { toast('写真をとれませんでした'); return; }
        let pid;
        try { pid = putPhoto(img); } catch (err) { toast('保存できる写真がいっぱいです。いらない写真を消してね'); return; }
        a.entries.push({ t: Date.now(), text: `${stageOf(g) === 'baby' ? 'ベビー' : stageOf(g) === 'young' ? 'ヤング' : 'アダルト'}のころの一枚`, pid });
        saveNow();
        if (saveFailShown || saveLocked) { dropPhoto(a.entries.pop()); return; }
        sfx('tap');
        toast('アルバムに写真を追加しました');
        openAlbum(g.id);
      }, 450);
    },
    delPhoto(t) {
      const a = S.albums && S.albums[t.dataset.id];
      const i = Number(t.dataset.i);
      if (!a || !a.entries[i] || !(a.entries[i].img || a.entries[i].pid)) return;
      const [photo] = a.entries.splice(i, 1);
      saveNow();
      if (saveLocked || saveFailShown) a.entries.splice(i, 0, photo);
      else dropPhoto(photo);
      openAlbum(t.dataset.id);
    },
  });

  // ======================================================
  // セーブデータの書き出し・読み込み（控え）
  // LEOPA2（gzip または未圧縮の JSON と検査値）。LEOPA1 も読み込む。
  // ======================================================
  function checksum(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }
  async function gzipB64(text) {
    let out;
    if (window.CompressionStream) {
      const cs = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
      out = new Uint8Array(await new Response(cs).arrayBuffer());
    }
    return { b64: toBase64(out || new TextEncoder().encode(text)), gz: !!window.CompressionStream };
  }
  async function ungzipB64(b64, gz) {
    while (b64.length % 4) b64 += '=';
    const bytes = fromBase64(b64);
    if (!gz) return new TextDecoder().decode(bytes);
    if (!window.DecompressionStream) return new TextDecoder().decode(fflate.gunzipSync(bytes));
    const ds = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new TextDecoder().decode(await new Response(ds).arrayBuffer());
  }
  async function exportSave() {
    // 保存容量が足りないときも、メモリ上の最新データをそのまま書き出す。
    window.LeopaFamily.sync(S);
    const json = JSON.stringify({ app: 'leopa', at: Date.now(), save: S, photos: collectPhotos(S) });
    const { b64, gz } = await gzipB64(json);
    // 「+」「/」「=」はアプリによって変わりやすいので、使わない形にする
    const safe = b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return 'LEOPA2:' + (gz ? 'g' : 'p') + ':' + safe + ':' + checksum(safe);
  }
  // 読みこんで中身をたしかめる（まだ上書きしない）
  // メモ帳やメッセージアプリを通すと、全角の「：」に変わったり、前後に別の文字や改行・見えない文字が
  // 入ったり、「+」が空白に変わったりするので、できるだけ元に戻してから読む
  async function parseBackup(raw) {
    const norm = String(raw || '').normalize('NFKC').replace(/[\u200B-\u200D\u2060\uFEFF]/g, '');
    const cands = [norm.replace(/\s+/g, ''), norm.replace(/ /g, '+').replace(/\s+/g, '')];
    let found = null, broken = false;
    for (const text of cands) {
      const m = text.match(/LEOPA[12]:([gp]):([A-Za-z0-9+/=_-]+):([0-9a-z]+)/i);
      if (!m) continue;
      const kind = m[1].toLowerCase(), b64 = m[2], sum = m[3].toLowerCase();
      if (checksum(b64) !== sum) { broken = true; continue; }
      found = { kind, b64 };
      break;
    }
    if (!found) {
      if (broken) throw new Error('文字が一部こわれています。もう一度コピーしてみてください');
      if (/LEOPA/i.test(norm)) throw new Error('文字が途中で切れているようです。最後までコピーできているか確かめてください');
      if (/[A-Za-z0-9+/_-]{200,}/.test(norm)) throw new Error('控えの先頭（LEOPA…）が欠けているようです。「コピーする」ボタンで全部をコピーしてください');
      throw new Error('「レオパといっしょ」の控えではないようです');
    }
    let obj;
    try { obj = JSON.parse(await ungzipB64(found.b64.replace(/-/g, '+').replace(/_/g, '/'), found.kind === 'g')); } catch (e) { throw new Error('控えをひらけませんでした'); }
    if (obj?.app !== 'leopa') throw new Error('この控えは読みこめません');
    validateBackup(obj);
    return obj;
  }
  // 復元前の検査では本体にも写真にも書き込まない。
  function validateBackup(obj) {
    LeopaStorage.checkState(obj.save);
    for (const entry of pictureEntries(obj.save)) {
      if (!entry || (typeof entry.text !== 'string' && !entry.img && !entry.pid)) throw Error('アルバムの記録を開けません');
      if (!entry.pid && !entry.img) continue;
      const photo = entry.img || obj.photos?.[entry.pid];
      if (typeof photo !== 'string' || !/^data:image\/(?:jpeg|png|webp);base64,[a-z0-9+/]+=*$/i.test(photo)) throw Error('控えに写真が足りないか、写真を読めません');
    }
  }
  function removeOldPhotos(keep) {
    try {
      for (const key of Object.keys(localStorage)) if (key.startsWith('leopa-photo-') && !keep.has(key)) localStorage.removeItem(key);
    } catch (e) { /* 保存済みの本体と写真には触れない */ }
  }
  function restoreBackup(obj) {
    // 本体を最後に1回だけ置き換える。同じIDで写真が異なる場合は別の場所に仮置きする。
    validateBackup(obj);
    const state = migrate(obj.save), staged = [], keep = new Set();
    try {
      for (const entry of pictureEntries(state)) {
        if (!entry.pid && !entry.img) continue;
        const data = entry.img || obj.photos[entry.pid];
        let id = entry.pid;
        if (!id || localStorage.getItem(PHOTO_KEY(id)) !== data) {
          id = putPhoto(data);
          staged.push(PHOTO_KEY(id));
        }
        entry.pid = id; delete entry.img;
        keep.add(PHOTO_KEY(id));
      }
      const snapshot = LeopaStorage.snapshot(state);
      if (otherSavedNewer()) throw Error('別の画面で保存されました');
      storeState(JSON.stringify(snapshot), null, snapshot !== state);
    } catch (e) {
      for (const key of staged) localStorage.removeItem(key);
      throw e;
    }
    markSaved();
    removeOldPhotos(keep);
  }
  function saveStatus() {
    let size = 0, photos = 0;
    const kb = n => (n / 1024).toFixed(0) + ' KB';
    try {
      size = new Blob([localStorage.getItem(SAVE_KEY) || '']).size;
      // 写真はASCII文字だけのデータURL。
      for (const key of Object.keys(localStorage)) if (key.startsWith('leopa-photo-')) photos += (localStorage.getItem(key) || '').length;
    } catch (err) { return '<p class="notice">この画面では保存できません。控えをとってください。</p>'; }
    return `<div class="bk-status"><b>${saveFailShown ? 'セーブできませんでした' : lastStamp ? `前回の保存　${fmtDate(lastStamp)}` : 'まだ保存されていません'}</b>
      <p class="small">使用量の目安　データ ${kb(size)} ・ 写真 ${kb(photos)}</p>
      ${saveFailShown ? '<p class="small">画面を閉じる前に控えをとり、空き容量を確認してください。</p><button class="act sm" data-action="bkRetry">もう一度保存</button>' : ''}</div>`;
  }
  let pendingBackup = null, previewId = 0;
  function backupSheet(msg) {
    pendingBackup = null; previewId++;
    const intro = recoveryMode
      ? '<p class="notice" role="alert">セーブを読みこめません。上書きせずに保存を止めました。自動の控えか、手元の控えを確認してください。</p>'
      : !S.welcomed && !S.geckos.length && !saveFailShown ? ''
      : `${saveStatus()}<p class="muted small">機種変更やアプリの入れ直しの前に、写真も入った控えをファイルやメモに残してね。</p>
        <button class="act primary" data-action="bkExport">控えをつくる</button>
        <div id="bkOut"></div>`;
    openSheet(`<p class="eyebrow">セーブデータ</p>
      <h3 class="sheet-title">${recoveryMode ? '記録をもどす' : '控えをとる・もどす'}</h3>
      ${msg ? `<p class="notice">${esc(msg)}</p>` : ''}
      ${intro}
      <div class="label">控えからもどす</div>
      <button class="act" data-action="bkAuto">この端末の自動の控えを確認</button>
      <p class="small muted">このブラウザに写真を含めて1件だけ残します。端末によっては使えません。ブラウザのデータを消すと控えも消えます。</p>
      <textarea id="bkIn" class="bk-text" rows="3" placeholder="手元の控えの文字をここに貼りつけ" aria-label="控えの文字" spellcheck="false" autocomplete="off"></textarea>
      <div class="actions"><button class="act" data-action="bkCheck">この文字を確かめる</button><button class="act" data-action="bkFile">ファイルをえらぶ</button></div>
      <input type="file" id="bkFile" accept=".txt,.leopa,text/plain" hidden>
      <div id="bkPreview" aria-live="polite"></div>
      ${recoveryMode ? '<button class="act ghost" data-action="bkReload">もう一度読みこむ</button>' : '<button class="act ghost" data-action="closeSheet">とじる</button>'}`, { focus: false });
    const box = $('#bkPreview'), input = $('#bkIn'), file = $('#bkFile');
    input.oninput = () => { pendingBackup = null; previewId++; box.textContent = ''; };
    file.onchange = async () => {
      const f = file.files[0];
      if (!f) return;
      input.oninput();
      const id = previewId;
      try {
        const text = await f.text();
        if (id !== previewId || !box.isConnected) return;
        input.value = text.trim(); ACTIONS.bkCheck();
      } catch (e) { box.textContent = 'ファイルを開けませんでした'; }
    };
  }
  async function checkPreview(auto) {
    const box = $('#bkPreview'), id = ++previewId;
    pendingBackup = null;
    box.textContent = '確認しています…';
    try {
      let obj;
      if (auto) {
        const point = await LeopaStorage.recovery('get');
        if (!point) throw Error('このブラウザにはまだ自動の控えがありません');
        if (checksum(point.raw) !== point.check) throw Error('自動の控えを読めません');
        obj = { at: point.at, photos: point.photos, save: readState(point.raw) };
        validateBackup(obj);
      } else obj = await parseBackup($('#bkIn').value);
      if (id !== previewId || !box.isConnected) return;
      box.innerHTML = bkPreview(obj);
      pendingBackup = obj;
    } catch (e) {
      if (id !== previewId || !box.isConnected) return;
      box.innerHTML = `<p class="notice">${esc(auto && e.name !== 'Error' ? 'この画面では自動の控えを使えません' : e.message)}</p>`;
    }
    box.scrollIntoView({ block: 'nearest' });
  }
  function bkPreview(obj) {
    const sv = obj.save;
    const n = Object.values(sv.albums || {}).reduce((sum, a) => sum + a.entries.filter(e => e.pid || e.img).length, 0);
    const at = Number.isFinite(obj.at) ? new Date(obj.at) : null;
    return `<div class="card bk-card"><b>この控えの中身</b>
      <div class="bk-rows"><span>レオパ</span><b>${sv.geckos.length}匹</b><span>コイン</span><b>${sv.coins || 0}</b><span>図鑑</span><b>${G.DEX.filter(d => (sv.dex || {})[d.id]).length} / ${G.DEX.length}</b><span>アルバムの写真</span><b>${n}枚</b>${sv.exhibits?.length ? `<span>展示カード</span><b>${sv.exhibits.length}枚</b>` : ''}${at ? `<span>控えをとった日</span><b>${at.getMonth() + 1}月${at.getDate()}日 ${at.getHours()}:${String(at.getMinutes()).padStart(2, '0')}</b>` : ''}</div>
      <p class="notice">もどすと、<b>いまのデータはこの控えで置きかわります</b>。いまのデータを残したいときは、先に「控えをつくる」でとっておいてください。</p>
      <button class="act danger" data-action="bkRestore">この控えでもどす</button></div>`;
  }
  Object.assign(ACTIONS, {
    backup() { backupSheet(); },
    async bkExport() {
      const out = $('#bkOut');
      out.innerHTML = '<p class="muted small">作っています…</p>';
      let text;
      try { text = await exportSave(); } catch (e) { out.innerHTML = '<p class="notice">控えをつくれませんでした。写真と保存容量を確認してください。</p>'; return; }
      if (!out.isConnected) return;
      const kb = Math.round(text.length / 1024);
      out.innerHTML = `<textarea id="bkOutText" class="bk-text" rows="3" readonly spellcheck="false">${text}</textarea>
        <p class="muted small">${kb >= 1024 ? (kb / 1024).toFixed(1) + 'MB' : kb + 'KB'}・レオパ ${S.geckos.length}匹ぶん。長い文字なので、メモ帳やメッセージアプリに貼って、とっておいてね。iPhone は「ファイルに保存」→ 共有メニューの「"ファイル"に保存」で、保存する場所を選べます。</p>
        <div class="actions"><button class="act" data-action="bkCopy">コピーする</button><button class="act" data-action="bkSave">ファイルに保存</button></div>`;
      window._bkText = text;
    },
    async bkCopy() {
      const text = window._bkText;
      if (!text) return;
      try { await navigator.clipboard.writeText(text); toast('コピーしました'); return; } catch (e) { /* 下で選択にきりかえ */ }
      const ta = $('#bkOutText');
      if (ta) { ta.focus(); ta.select(); try { document.execCommand('copy'); toast('コピーしました'); return; } catch (e) { /* noop */ } }
      toast('文字を長押しして、コピーしてください');
    },
    bkSave() {
      const text = window._bkText;
      if (!text) return;
      const d = new Date();
      const name = `leopa-save-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}.txt`;
      // iPhone などは共有メニューから「"ファイル"に保存」を選ぶのがいちばん確実（ホーム画面のアプリでも動く）
      let file = null;
      try { file = new File([text], name, { type: 'text/plain' }); } catch (e) { /* 古いブラウザ */ }
      if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
        navigator.share({ files: [file], title: 'レオパといっしょ の控え' })
          .then(() => toast('控えのファイルを保存しました'))
          .catch(e => { if (e && e.name !== 'AbortError') toast('保存できませんでした。「コピーする」を使ってください'); });
        return;
      }
      try {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
        a.download = name;
        document.body.appendChild(a); a.click(); a.remove();
        toast('ファイルを保存しました（ダウンロードの中）');
      } catch (e) { toast('ファイルにできませんでした。コピーを使ってください'); }
    },
    bkFile() { const f = $('#bkFile'); if (f) f.click(); },
    bkAuto() { return checkPreview(true); },
    bkCheck() { return checkPreview(false); },
    bkReload() { location.reload(); },
    bkRetry() { saveNow(); backupSheet(saveFailShown ? '' : '保存しました'); },
    bkRestore() {
      const obj = pendingBackup;
      if (!obj || otherSavedNewer()) return;
      pendingBackup = null;
      saveLocked = true; saveRevision++;
      if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
      try {
        restoreBackup(obj);
      } catch (e) {
        saveLocked = recoveryMode;
        if (!saveLocked) save();
        $('#bkPreview').innerHTML = '<p class="notice">もどせませんでした。いまの記録は残っています。控えの内容と空き容量を確認してください。</p>';
        return;
      }
      location.reload();
    },
  });

  // ======================================================
  // 体重（グラム）
  // 成長に合わせて、ベビー 3g → ヤング 20g → アダルト 45〜70g。個体差・性別・おなか・しっぽ・抱卵で変わる。
  // ======================================================
  function bodyBase(g) {
    const t = clamp(g.growth / GROWTH.max, 0, 1);
    // 成長のS字カーブ（ベビーは小さく、ヤングで伸び、おとなでゆるやかに）
    const curve = t < 0.19 ? 3 + (t / 0.19) * 7 : t < 0.54 ? 10 + ((t - 0.19) / 0.35) * 20 : 30 + Math.pow((t - 0.54) / 0.46, 0.8) * 26;
    const sexMul = g.sex === 'M' ? 1.12 : 0.94;
    const seedMul = 0.92 + frameOf(g) / 1000 * 0.16; // 個体差 ±8%
    const extra = giantLineOf(g) * (g.sex === 'M' ? 4.8 : 8.6);
    return curve * sexMul * seedMul * GIANT_WEIGHT[giantOf(g)] + curve / 56 * extra;
  }
  function weightOf(g, includeEggs = true) {
    let w = bodyBase(g);
    w *= 0.93 + (g.hunger / 100) * 0.1;
    w *= 0.92 + condOf(g) / 100 * 0.16;                       // しっぽの栄養（ほっそり〜たっぷり）                       // おなかが空くと軽く、満腹だと少し重く
    if (includeEggs && g.gravid) w *= 1.18;                    // 卵のぶん
    if (giantOf(g) === 2) w = Math.min(w, YOKOZUNA.maxWeight);
    return Math.round(w * 10) / 10;
  }
  function weightLog(g) {
    const log = g.wlog || (g.wlog = []);
    return log;
  }
  // 1日1回、その日の体重を記録する（同じ日は上書き）
  function weightDay(now) {
    const day = new Date(now);
    return `${day.getFullYear()}-${day.getMonth() + 1}-${day.getDate()}`;
  }
  function recordWeight(g, now, key = weightDay(now)) {
    const log = weightLog(g), w = weightOf(g);
    if (log.length && log[log.length - 1].d === key) log[log.length - 1].w = w;
    else { log.push({ d: key, t: now, w }); if (log.length > 90) log.shift(); }
  }
  function weightChart(g) {
    const log = weightLog(g).slice(-30);
    const cur = weightOf(g);
    if (log.length < 2) return '';
    const pts = log.concat([{ t: Date.now(), w: cur, now: true }]);
    const W = 300, H = 90, pad = 8;
    const ws = pts.map(p => p.w), lo = Math.min(...ws) * 0.9, hi = Math.max(...ws) * 1.08 + 0.1;
    const X = i => pad + (W - pad * 2) * (pts.length === 1 ? 0.5 : i / (pts.length - 1));
    const Y = w => H - pad - (H - pad * 2) * ((w - lo) / (hi - lo));
    const line = pts.map((p, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(p.w).toFixed(1)}`).join(' ');
    const area = `${line} L${X(pts.length - 1).toFixed(1)} ${H - pad} L${X(0).toFixed(1)} ${H - pad} Z`;
    return `<svg class="wchart" viewBox="0 0 ${W} ${H}" role="img" aria-label="体重の記録">
      <path d="${area}" fill="var(--accent)" opacity=".16"/><path d="${line}" fill="none" stroke="var(--accent)" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>
      <circle cx="${X(pts.length - 1).toFixed(1)}" cy="${Y(cur).toFixed(1)}" r="4" fill="var(--accent)" stroke="var(--surface)" stroke-width="2"/></svg>`;
  }
  // ======================================================
  // けんこうチェック：しっぽの太さ・体重の変化・食欲・脱皮・温度・ケースのきれいさ
  // ======================================================
  function healthCard(g) {
    const c = condOf(g), now = Date.now();
    const tail = c < 30 ? ['ほっそり', 'warn', 'ごはんを少し多めにあげよう'] : c < 45 ? ['すこし細め', 'info', 'コオロギやデュビアをしっかりあげよう'] : c <= 72 ? ['ちょうどいい', 'good', ''] : c <= 85 ? ['ぷっくり', 'good', 'しっぽに栄養がたっぷり'] : (g.wormRun || 0) >= 3 ? ['たっぷり', 'info', 'ミルワームが続いています。ミルワームはおやつ程度に。コオロギ中心がおすすめ'] : ['たっぷり', 'good', ''];
    // しっぽが太いのは栄養をためられている元気なしるし。注意は、脂肪の多いミルワームが続いたときだけ
    const log = weightLog(g);
    const wk = log.length > 1 ? log[Math.max(0, log.length - 8)] : null;
    const dw = wk ? Math.round((weightOf(g) - wk.w) * 10) / 10 : null;
    const wtxt = dw == null ? ['記録中', 'muted'] : dw > 0.2 ? [`ふえている（+${dw}g）`, 'good'] : dw < -0.5 ? [`へっている（${dw}g）`, 'warn'] : ['安定', 'good'];
    const app = g.hunger >= 60 ? ['まんぷく', 'good'] : g.hunger >= 25 ? ['ふつう', 'good'] : ['おなかぺこぺこ', 'warn'];
    const sp = g.shedUntil ? shedProgress(g, now) : -1;
    const shed = sp < 0 ? [`順調（これまで${g.sheds || 0}回）`, 'good'] : sp < 0.6 ? ['もうすぐ脱皮（白っぽい）', 'info'] : ['いま脱皮中', 'info'];
    const h = heatInfo(heatOf(g));
    const heat = [h.label, h.cls === 'good' ? 'good' : 'warn'];
    const room = g.clean >= 60 && !g.poop ? ['きれい', 'good'] : g.clean >= 35 ? ['まあまあ', 'info'] : ['おそうじしよう', 'warn'];
    if (g.stuckShed && sp < 0) shed[0] = 'しっぽの先に皮がのこっている', shed[1] = 'warn';
    const b = boneOf(g), bone = b >= 60 ? ['しっかり', 'good'] : b >= 30 ? ['ふつう', 'info'] : ['よわっている', 'warn'];
    const hu = humidOf(g, now), hum = hu >= 45 ? [`${hu}%（ちょうどいい）`, 'good'] : [`${hu}%（かわきぎみ）`, 'warn'];
    const sick = g.sick ? [SICK[g.sick.type].name, 'warn'] : ['いつもどおり', 'good'];
    const water = !hasDish(g) ? ['水入れがない', 'warn'] : waterDirty(g, now) ? ['よごれてきた', 'warn'] : ['きれい', 'good'];
    const rows = [['体調', sick], ['しっぽの太さ', tail], ['体重の変化（1週間）', wtxt], ['食欲', app], ['骨の元気', bone], ['脱皮', shed], ['温度', heat], ['湿度', hum], ['水', water], ['ケース', room]];
    const bad = rows.filter(r => r[1][1] === 'warn').length;
    const sum = bad === 0 ? 'とても元気です' : bad === 1 ? 'おおむね元気です' : 'ちょっと気にしてあげよう';
    const tips = [g.sick ? 'どうぶつ病院でみてもらおう' : '', tail[2], app[1] === 'warn' ? 'ごはんをあげよう' : '', bone[1] === 'warn' ? 'ごはんにカルシウムをまぶそう' : '', hum[1] === 'warn' ? 'ウェットシェルターを置いて、湿度を保とう' : '', water[1] === 'warn' ? (hasDish(g) ? '水をとりかえよう' : '水入れを置こう') : '', g.stuckShed ? 'ぬるま湯ケアで皮をとろう' : '', room[1] === 'warn' ? 'ケースをおそうじしよう' : '', heat[1] === 'warn' ? 'ヒーターの温度を見なおそう（暖かい側31〜33℃）' : ''].filter(Boolean);
    return `<details class="health"${openHealth[g.id] ? ' open' : ''} data-id="${g.id}">
      <summary><span>けんこうチェック</span><span class="pill ${bad ? 'warn' : 'good'}">${sum}</span></summary>
      <div class="health-rows">${rows.map(([k, [v, cls]]) => `<span>${k}</span><b class="hv ${cls}">${v}</b>`).join('')}</div>
      ${tips.length ? `<p class="small">アドバイス：${tips.join('。')}。</p>` : '<p class="muted small">このままの暮らしで大丈夫。</p>'}
      ${g.sick ? '<button class="act primary wide" data-action="clinic">どうぶつ病院でみてもらう（10コイン）</button>' : ''}
      <p class="body-label">からだチェック</p>
      <div class="body-check">${[['eye', '目'], ['mouth', '口'], ['jaw', 'あご・足'], ['toe', '指・しっぽ'], ['poop', 'フン']].map(([k, n]) => `<button class="chip" data-action="bodyCheck" data-part="${k}">${n}</button>`).join('')}</div>
    </details>`;
  }
  const openHealth = {};
  document.addEventListener('toggle', e => { const d = e.target; if (d.classList && d.classList.contains('health')) openHealth[d.dataset.id] = d.open; }, true);
  function weightCard(g) {
    const log = weightLog(g), cur = weightOf(g);
    const first = log.length ? log[0] : null;
    const prev = log.length > 1 ? log[log.length - 2].w : null;
    const diff = prev != null ? Math.round((cur - prev) * 10) / 10 : null;
    const st = stageOf(g);
    const guide = (st === 'adult' ? (g.sex === 'M' ? '60〜80g' : '45〜65g') : st === 'young' ? '10〜30g' : '3〜10g') + (giantOf(g) ? `（${giantOf(g) === 2 ? 'スーパージャイアント' : 'ジャイアント'}はもっと大きく育ちます）` : '');
    return `<div class="wbox"><div class="wmain"><small class="muted">体重</small><b>${cur}<small>g</small></b>
        ${diff != null && diff !== 0 ? `<span class="pill ${diff > 0 ? 'good' : 'warn'}">きのうより ${diff > 0 ? '＋' : ''}${diff}g</span>` : '<span class="pill">ふつう</span>'}</div>
      ${weightChart(g)}
      <p class="muted small">${first ? `はじめて量ったのは ${first.w}g。` : ''}${STAGE_LABEL[st]}の目安は ${guide} です。</p>
      ${giantOf(g) === 2 ? `<p class="small giant-line">大型化 ${giantLineOf(g)} / ${YOKOZUNA.lineSteps}段階${largeGiantParent(g) ? ' ・ 体格の大きい親候補' : ''}</p>
        ${g.gravid ? `<p class="muted small">卵の重さを除いた体重は ${weightOf(g, false)}g です。</p>` : ''}` : ''}</div>`;
  }
  function sumoWardrobe(g) {
    const wear = sumoWearOf(g), form = dohyoFormOf(g);
    return `<section class="sumo-wardrobe" aria-label="横綱の装い"><h3 class="h4">横綱の装い</h3><div class="decor-inv">
      ${SUMO_WEAR.map(([id, name]) => `<button type="button" class="chip${wear.includes(id) ? ' on' : ''}" data-action="sumoWear" data-item="${id}" aria-pressed="${wear.includes(id)}">${name}</button>`).join('')}
      </div><fieldset class="dohyo-forms"><legend>土俵入りの型</legend><div class="seg">
      ${DOHYO_FORMS.map(([id, name]) => `<button type="button" class="${form === id ? 'on' : ''}" data-action="dohyoForm" data-form="${id}" aria-pressed="${form === id}">${name}</button>`).join('')}
      </div></fieldset>${cageOf(g).theme === 'dohyo' && L3.supported ? '<button class="act wide" data-action="dohyo">土俵入りを見る</button>' : '<p class="muted small">「もようがえ」の土俵ケージで土俵入りが見られます。</p>'}</section>`;
  }

  // ======================================================
  // カメラ：好きな角度にしてシャッター → 名前と日付つきの写真に。アルバムに残す／スマホに保存
  // ======================================================
  let shot = null; // { img(dataUrl), id, file, saving }
  function prepareShot(img, g) {
    return { img, id: g.id, file: window.LeopaPhotoSave.createFile(img, `leopa-${g.name}-${Date.now()}.jpg`), saving: false };
  }
  const photoSaveHint = '<p class="muted small">ダウンロードは、スマホの「ダウンロード」フォルダに保存されます。</p><details class="photo-help"><summary>保存先が見つからないとき</summary><p class="small">「共有する」で保存先を選ぶか、写真を長押しして保存してね。「アルバムに残す」はゲームの中への保存です。</p></details>';
  function photoSaveActions(album) {
    return `<div class="photo-save-actions"><button class="act primary" data-action="shotDownload">ダウンロード</button><button class="act" data-action="shotSave">共有する</button>${album ? '<button class="act photo-album" data-action="shotAlbum">ゲームのアルバムに残す</button>' : ''}</div>`;
  }
  function downloadShot(photo) {
    try {
      window.LeopaPhotoSave.download(photo.file);
      toast('ダウンロードを開始しました。「ダウンロード」フォルダを確認してね');
    } catch (e) { toast('写真を長押しして、保存してください'); }
  }
  function cameraSheet(g) {
    const sc = $('#tank');
    window._camWasClose = !!(tank && tank._st.close);
    if (tank) tank.setClose(true);
    const bar = $('#camBar');
    if (bar) bar.remove();
    const el = document.createElement('div');
    el.id = 'camBar';
    el.className = 'cam-bar';
    el.innerHTML = `<button class="act" data-action="camCancel">やめる</button><button class="shutter" data-action="camShoot" aria-label="シャッター"><span></span></button><div class="cam-hint">ドラッグで回して、2本の指で拡大。きまったら ◎</div>`;
    sc.appendChild(el);
    sc.scrollIntoView({ block: 'center', behavior: 'smooth' });
    sc.classList.add('camera-on');
    window._camGecko = g.id;
  }
  function camClose() {
    const bar = $('#camBar'); if (bar) bar.remove();
    const sc = $('#tank'); if (sc) sc.classList.remove('camera-on');
  }
  function stamp(dataUrl, g) {
    return new Promise(res => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
        const x = c.getContext('2d'); x.drawImage(img, 0, 0);
        const h = Math.round(c.height * 0.13);
        const grad = x.createLinearGradient(0, c.height - h * 1.4, 0, c.height);
        grad.addColorStop(0, 'rgba(30,22,10,0)'); grad.addColorStop(0.45, 'rgba(30,22,10,.55)'); grad.addColorStop(1, 'rgba(30,22,10,.8)');
        x.fillStyle = grad; x.fillRect(0, c.height - h * 1.4, c.width, h * 1.4);
        x.textBaseline = 'alphabetic'; x.fillStyle = '#FFFFFF';
        const d = new Date();
        const pad = Math.round(h * 0.34);
        x.font = `700 ${Math.round(h * 0.4)}px "Zen Maru Gothic","Hiragino Maru Gothic ProN",sans-serif`;
        x.fillText(`${g.name} ${g.sex === 'M' ? '♂' : '♀'}  ${weightOf(g)}g`, pad, c.height - h * 0.42);
        x.font = `500 ${Math.round(h * 0.26)}px "Zen Maru Gothic","Hiragino Maru Gothic ProN",sans-serif`;
        x.fillStyle = 'rgba(255,255,255,.85)';
        x.fillText(`${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}  ${window.LKids && LKids.on ? 'れおぱといっしょ' : 'レオパといっしょ'}`, pad, c.height - h * 0.12);
        res(c.toDataURL('image/jpeg', 0.85));
      };
      img.src = dataUrl;
    });
  }
  // 並べた順番は既存の S.geckos に保存する。条件はこの画面だけで使う。
  const GECKO_SORTS = [
    { id: 'weight', label: '体重', value: weightOf, high: '重い順', low: '軽い順', unit: 'g' },
    { id: 'tang', label: 'オレンジの濃さ', value: g => g.tang, high: '濃い順', low: '薄い順' },
    ...G.POLY.map(p => ({ id: p.key, label: p.key === 'lav' ? 'ラベンダーの濃さ' : p.name, value: g => traitRows(g).find(t => t.name === p.name).v, high: ['mel', 'lav', 'carrot'].includes(p.key) ? '濃い順' : p.key === 'blotch' ? '大きい順' : '多い順', low: ['mel', 'lav', 'carrot'].includes(p.key) ? '薄い順' : p.key === 'blotch' ? '小さい順' : '少ない順' })),
    { id: 'growth', label: '成長', value: g => g.growth, high: '成長している順', low: '幼い順', format: g => `${STAGE_LABEL[stageOf(g)]} ・ ${Math.floor(g.growth)}` },
    { id: 'name', label: '名前', value: g => g.name, high: 'わ→あ', low: 'あ→わ', format: g => g.name },
    { id: 'adopted', label: 'おむかえした日', value: g => g.adopted || g.born || 0, high: '新しい順', low: '古い順', format: g => (g.adopted || g.born) ? new Date(g.adopted || g.born).toLocaleDateString('ja-JP') : '記録なし' },
  ];
  let geckoSortKey = 'weight', geckoSortAsc = false, geckoSortNotice = '';
  const currentGeckoSort = () => GECKO_SORTS.find(s => s.id === geckoSortKey) || GECKO_SORTS[0];
  const sortText = text => window.LKids && LKids.on ? LKids.conv(text) : text;
  function renderGeckoSort(scrollTop, page = 0) {
    const spec = currentGeckoSort(), numeric = g => { const n = Number(spec.value(g)); return Number.isFinite(n) ? n : 0; };
    openSheet(`<h3 class="sheet-title">レオパのならびかえ</h3>
      <div class="sort-controls">
        <label class="sort-key">項目<select id="geckoSortKey">${GECKO_SORTS.map(s => `<option value="${s.id}" ${s.id === spec.id ? 'selected' : ''}>${esc(sortText(s.label))}</option>`).join('')}</select></label>
        <label>順番<select id="geckoSortDirection"><option value="desc" ${!geckoSortAsc ? 'selected' : ''}>${esc(sortText(spec.high))}</option><option value="asc" ${geckoSortAsc ? 'selected' : ''}>${esc(sortText(spec.low))}</option></select></label>
        <button class="act primary" data-action="sortApply">この順に並べる</button>
      </div>
      <p class="muted small">並べた順番は保存されます。▲▼で1匹ずつ調整もできます。</p>
      ${['tang', ...G.POLY.map(p => p.key)].includes(spec.id) ? '<p class="muted small">色や模様は、特徴の数値で比べます。モルフによって見え方は異なります。</p>' : ''}
      ${geckoSortNotice ? `<p class="notice small" role="status">${esc(geckoSortNotice)}</p>` : ''}
      <div class="list sort-list"></div>
      <button class="act primary wide" data-action="closeSheet">できた</button>`, { focus: scrollTop === undefined });
    fillList($('.sort-list'), S.geckos, (g, i) => `<div class="row static" data-gecko-id="${esc(g.id)}">
        <span class="row-art">${A.swatch(g)}</span>
        <span class="row-main"><b>${esc(g.name)} ${sexMark(g)}</b><small>${esc(nameOf(g))}</small><small>${esc(spec.label)}：${esc(spec.format ? spec.format(g) : numeric(g) + (spec.unit || ''))}</small></span>
        <span class="sort-btns"><button class="act sm" data-action="sortMove" data-i="${i}" data-d="-1" ${i === 0 ? 'disabled' : ''} aria-label="上へ">▲</button><button class="act sm" data-action="sortMove" data-i="${i}" data-d="1" ${i === S.geckos.length - 1 ? 'disabled' : ''} aria-label="下へ">▼</button></span>
      </div>`, page);
    if (scrollTop !== undefined) $('#sheetBody').scrollTop = scrollTop;
  }
  document.addEventListener('change', ev => {
    if (ev.target.id === 'geckoSortKey' && GECKO_SORTS.some(s => s.id === ev.target.value)) {
      geckoSortKey = ev.target.value; geckoSortNotice = ''; renderGeckoSort(0); $('#geckoSortKey').focus();
    } else if (ev.target.id === 'geckoSortDirection') geckoSortAsc = ev.target.value === 'asc';
  });
  Object.assign(ACTIONS, {
    sortMenu() { geckoSortNotice = ''; renderGeckoSort(); },
    sortApply() {
      if (otherSavedNewer()) { reloadForNewer(); return; }
      const spec = currentGeckoSort(), direction = geckoSortAsc ? 1 : -1;
      const collator = new Intl.Collator('ja', { numeric: true });
      const rows = S.geckos.map((g, i) => ({ g, i, value: spec.value(g) }));
      rows.sort((a, b) => {
        const numeric = v => Number.isFinite(Number(v)) ? Number(v) : 0;
        const diff = spec.id === 'name' ? collator.compare(a.value, b.value) : numeric(a.value) - numeric(b.value);
        return diff * direction || a.i - b.i;
      });
      S.geckos.splice(0, S.geckos.length, ...rows.map(r => r.g));
      geckoSortNotice = `${spec.label}・${geckoSortAsc ? spec.low : spec.high}に並べました。`;
      saveNow(true); renderView(); renderGeckoSort(0);
    },
    sortMove(t) {
      const i = Number(t.dataset.i), d = Number(t.dataset.d), j = i + d;
      if (!Number.isInteger(i) || ![-1, 1].includes(d) || i < 0 || i >= S.geckos.length || j < 0 || j >= S.geckos.length) return;
      if (otherSavedNewer()) { reloadForNewer(); return; }
      const top = $('#sheetBody').scrollTop;
      [S.geckos[i], S.geckos[j]] = [S.geckos[j], S.geckos[i]];
      geckoSortNotice = ''; saveNow(true); renderView(); renderGeckoSort(Math.floor(i / 100) === Math.floor(j / 100) ? top : 0, Math.floor(j / 100));
    },
    camera() {
      if (!tank) { toast('写真は3D表示に対応した端末で撮れます。「カード」も試してね'); return; }
      const g = selected(); if (g) cameraSheet(g);
    },
    camCancel() { camClose(); if (tank) tank.setClose(!!window._camWasClose); },
    async camShoot(keep) {
      const g = S.geckos.find(x => x.id === window._camGecko);
      if (!g || !tank) { camClose(); return; }
      let raw;
      try { raw = tank.snapshot(1200, false); } catch (e) { toast('写真をとれませんでした'); return; }
      camClose();
      if (keep !== true) tank.setClose(!!window._camWasClose);
      sfx('tap');
      const img = await stamp(raw, g);
      shot = prepareShot(img, g);
      openSheet(`<p class="eyebrow">撮影</p><h3 class="sheet-title">いい写真がとれました</h3>
        <div class="shot-view"><img src="${img}" alt="${esc(g.name)}の写真"></div>
        ${photoSaveActions(true)}
        ${photoSaveHint}
        <button class="act ghost" data-action="closeSheet">とじる</button>`, { photo: true });
    },
    shotAlbum() {
      const g = S.geckos.find(x => x.id === (shot && shot.id)); if (!g) return;
      const a = albumOf(g);
      if (a.entries.filter(e => e.img || e.pid).length >= MAX_PHOTOS) { toast(`アルバムは${MAX_PHOTOS}枚までです。いらない写真を消してね`); return; }
      let pid;
      try { pid = putPhoto(shot.img); } catch (err) { toast('保存できる写真がいっぱいです'); return; }
      a.entries.push({ t: Date.now(), text: `${weightOf(g)}g のころの一枚`, pid });
      saveNow();
      if (saveFailShown || saveLocked) { dropPhoto(a.entries.pop()); return; }
      toast('アルバムに残しました'); sfx('coin'); closeSheet();
    },
    async shotSave() {
      const photo = shot;
      if (!photo || photo.saving) return;
      photo.saving = true;
      try {
        const result = await window.LeopaPhotoSave.share(photo.file);
        if (result === 'unavailable' || result === 'failed') downloadShot(photo);
      } finally { photo.saving = false; }
    },
    shotDownload() {
      if (shot && !shot.saving) downloadShot(shot);
    },
  });

  // 展示用の背景画像を保存。あとから名前とひと言を隠せるように、文字は別に持つ。
  async function changeExhibit(record, background) {
    if (saveLocked || otherSavedNewer()) { reloadForNewer(); return false; }
    const remove = !background, index = S.exhibits.indexOf(record);
    if (remove && index < 0) return false;
    if (remove) S.exhibits.splice(index, 1);
    else {
      try { record.pid = putPhoto(background); }
      catch (e) { toast('写真の空きが足りません。ダウンロードも使えます'); return false; }
      S.exhibits.unshift(record);
    }
    if (!await saveNow()) {
      if (remove) S.exhibits.splice(index, 0, record);
      else { S.exhibits.shift(); dropPhoto(record); }
      return false;
    }
    if (remove) dropPhoto(record);
    return true;
  }

  ACTIONS.gallery = t => {
    const from = t.dataset.id;
    openSheet('<div id="gallery"></div>', { focus: false });
    LeopaGallery.open($('#gallery'), {
      state: S, focus: from || S.selected, canShow, stageOf, nameOf, lookOf, esc, getPhoto, toast,
      close: () => from ? openAlbum(from) : closeSheet(),
      changeExhibit,
      snapshot(id) {
        if (!tank || id !== tankGid || id !== S.selected || playSession || editing || pairScene) return null;
        try { return tank.casePhoto(); } catch (e) { return null; }
      },
    });
  };

  // ---- プロフィールカード：名前・モルフ・家系・体重を1枚の画像に
  function profileCard(g) {
    ensureDates(g);
    return new Promise(res => {
      const K = t => (window.LKids && LKids.on ? LKids.conv(t) : t);
      const W = 1080, H = 1350;
      const c = document.createElement('canvas'); c.width = W; c.height = H;
      const x = c.getContext('2d');
      const font = (w, px) => `${w} ${px}px "Zen Maru Gothic","Hiragino Maru Gothic ProN","Hiragino Sans",sans-serif`;
      const rr = (X, Y, w, h, r) => { x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + w, Y, X + w, Y + h, r); x.arcTo(X + w, Y + h, X, Y + h, r); x.arcTo(X, Y + h, X, Y, r); x.arcTo(X, Y, X + w, Y, r); x.closePath(); };
      const bg = x.createLinearGradient(0, 0, W, H);
      bg.addColorStop(0, '#FFF6E3'); bg.addColorStop(1, '#F6E7CF');
      x.fillStyle = bg; x.fillRect(0, 0, W, H);
      const head = x.createLinearGradient(0, 0, W, 0);
      head.addColorStop(0, '#E9A23B'); head.addColorStop(1, '#F2C26B');
      x.fillStyle = head; x.fillRect(0, 0, W, 120);
      x.fillStyle = '#fff'; x.font = font(800, 44); x.textBaseline = 'middle';
      x.fillText(K('レオパ プロフィールカード'), 60, 62);
      const done = img => {
        const PH = 560;
        rr(60, 160, W - 120, PH, 36); x.save(); x.clip();
        x.fillStyle = window.LeopaSecretArt.palette(g.secretMorph)?.background || '#EFE3C9'; x.fillRect(60, 160, W - 120, PH);
        if (img) { const k = Math.max((W - 120) / img.width, PH / img.height); const iw = img.width * k, ih = img.height * k; x.drawImage(img, 60 + (W - 120 - iw) / 2, 160 + (PH - ih) / 2, iw, ih); }
        x.restore();
        x.textBaseline = 'alphabetic';
        x.fillStyle = '#3B2E22'; x.font = font(800, 76);
        x.fillText(K(g.name), 70, 812);
        const nw = x.measureText(K(g.name)).width;
        x.fillStyle = g.sex === 'M' ? '#4A86C5' : '#D9668A'; x.font = font(800, 64);
        x.fillText(g.sex === 'M' ? '♂' : '♀', 90 + nw, 812);
        x.fillStyle = '#7A5A2E'; x.font = font(700, 40);
        x.fillText(K(nameOf(g)), 72, 866);
        const hets = G.hets(g.genes);
        let y = 866;
        if (hets.length) { y += 44; x.fillStyle = '#B0577A'; x.font = font(700, 30); x.fillText(K(hets.map(h => 'het ' + h).join(' / ')), 72, y); }
        // 情報の表
        const rows = [['体重', `${weightOf(g)}g`], ['成長', STAGE_LABEL[stageOf(g)]], ['世代', `第${g.gen || 1}世代`], ['なれ度', `${Math.round(g.tame)}`],
          [g.birthEst ? '誕生日（推定）' : '誕生日', fmtDay(g.birthday)], ['おむかえ日', fmtDay(g.adopted || g.born)]];
        y += 30;
        rows.forEach(([k, v], i) => {
          const cx = 72 + (i % 2) * 470, cy = y + Math.floor(i / 2) * 74;
          rr(cx - 12, cy, 450, 64, 16); x.fillStyle = 'rgba(255,255,255,.7)'; x.fill();
          x.fillStyle = '#9A8668'; x.font = font(700, 24); x.fillText(K(k), cx + 8, cy + 26);
          x.fillStyle = '#3B2E22'; x.font = font(800, 30); x.fillText(K(v), cx + 8, cy + 56);
        });
        y += 3 * 74 + 36;
        const par = g.parents ? `${g.parents.mom ? g.parents.mom.name : '？'} × ${g.parents.dad ? g.parents.dad.name : '？'}` : 'ショップからおむかえ';
        x.fillStyle = '#5A4630'; x.font = font(700, 30);
        x.fillText(K(`両親：${par}`), 72, y);
        const notes = g.secretMorph ? [] : traitRows(g).filter(r => r.v >= 75 || (r.v <= 25 && !r.quietLow)).slice(0, 3).map(r => `${r.name}：${r.v >= 75 ? r.hi : r.lo}`);
        const tro = (S.trophies || []).filter(t => t.name === g.name).length;
        const extra = notes.concat(tro ? [`トロフィー・リボン ${tro}こ`] : []);
        if (extra.length) {
          // 横はばに入るように、2行までで折りかえす
          x.fillStyle = '#7A5A2E'; x.font = font(700, 26);
          const lines = [''];
          extra.map(K).forEach(t => { const cur = lines[lines.length - 1]; const nx = cur ? cur + '　' + t : t; if (!cur || x.measureText(nx).width <= W - 144) lines[lines.length - 1] = nx; else lines.push(t); });
          lines.slice(0, 2).forEach(t => { y += 40; x.fillText(t, 72, y); });
        }
        x.fillStyle = '#B09A78'; x.font = font(700, 26);
        const d = new Date();
        x.fillText(K(`${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}  レオパといっしょ`), 72, H - 34);
        res(c.toDataURL('image/jpeg', 0.9));
      };
      let url = null;
      try { url = L3.supported ? L3.photo(Object.assign(lookOf(g), { gravid: false })) : null; } catch (e) { url = null; }
      if (!url) { done(null); return; }
      const im = new Image(); im.onload = () => done(im); im.onerror = () => done(null); im.src = url;
    });
  }
  Object.assign(ACTIONS, {
    async profileCard() {
      const g = selected();
      if (!g) return;
      openSheet('<div class="show-judge"><span class="spinner big" aria-hidden="true"></span><p class="muted">カードを作っています……</p></div>');
      const img = await profileCard(g);
      shot = prepareShot(img, g);
      openSheet(`<p class="eyebrow">プロフィールカード</p>
        <div class="shot-view"><img src="${img}" alt="${esc(g.name)}のプロフィールカード"></div>
        ${photoSaveActions(false)}
        ${photoSaveHint}<button class="act ghost" data-action="closeSheet">とじる</button>`, { photo: true });
    },
  });

  // ======================================================
  // 誕生日・お迎え日・節目の記録
  // ======================================================
  const DAY = 86400000;
  const dkey = t => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
  const fmtDay = t => { const d = new Date(t); return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`; };
  // 成長から、おおよその生後日数を逆算する（ショップの子は、いつ生まれたか分からないため）
  const estAgeDays = growth => Math.round(3 + growth * 1.2);
  function ensureDates(g) {
    if (!g.adopted) g.adopted = g.born || Date.now();
    if (!g.birthday) {
      // これまでの子：お迎え日の時点の成長から逆算（卵からかえった子は生後0日）
      g.birthday = g.hatched ? g.adopted : g.adopted - estAgeDays(g.growth0 != null ? g.growth0 : g.growth) * DAY;
      if (g.hatched == null && g.gen > 1) g.birthday = g.adopted;
      g.birthEst = !(g.gen > 1 || g.hatched);
    }
  }
  const yearsOld = g => { const b = new Date(g.birthday), n = new Date(); let y = n.getFullYear() - b.getFullYear(); if (n.getMonth() < b.getMonth() || (n.getMonth() === b.getMonth() && n.getDate() < b.getDate())) y--; return Math.max(0, y); };
  const livedDays = g => Math.max(0, Math.floor((Date.now() - g.adopted) / DAY));
  const ageDays = g => Math.max(0, Math.floor((Date.now() - g.birthday) / DAY));
  function ageLabel(g) {
    const d = ageDays(g);
    if (d < 60) return `生後${d}日`;
    const m = Math.floor(d / 30.4);
    return m < 12 ? `生後${m}か月` : `${Math.floor(m / 12)}歳${m % 12 ? m % 12 + 'か月' : ''}`;
  }
  function datesCard(g) {
    ensureDates(g);
    const next = nextAnniv(g);
    return `<div class="dates">
      <div><small class="muted">お迎え日</small><b>${fmtDay(g.adopted)}</b><span>いっしょに ${livedDays(g)} 日目</span></div>
      <div><small class="muted">${g.birthEst ? '誕生日（推定）' : '誕生日'}</small><b>${fmtDay(g.birthday)}</b><span>${ageLabel(g)}</span></div>
      ${next ? `<p class="muted small">${next}</p>` : ''}</div>`;
  }
  function nextAnniv(g) {
    const b = new Date(g.birthday); const now = new Date();
    let n = new Date(now.getFullYear(), b.getMonth(), b.getDate());
    if (n < new Date(now.getFullYear(), now.getMonth(), now.getDate())) n = new Date(now.getFullYear() + 1, b.getMonth(), b.getDate());
    const left = Math.round((n - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / DAY);
    return left === 0 ? '今日は誕生日です！' : left <= 30 ? `誕生日まであと ${left} 日` : '';
  }

  // ---- 節目：いちど記録したら二度と出ない（g.mile に覚える）
  const WEIGHT_MILES = [10, 20, 30, 50, 70];
  const DAY_MILES = [7, 30, 100, 365];
  function mile(g, id, text, withLook, toastText) {
    g.mile = g.mile || {};
    if (g.mile[id]) return false;
    g.mile[id] = Date.now();
    memo(g, text, withLook);
    if (toastText) {
      if (milestones) milestones.push(toastText);
      else toast(toastText);
    }
    return true;
  }
  function checkMilestones(g) {
    ensureDates(g);
    checkYokozuna(g);
    const w = weightOf(g);
    for (const m of WEIGHT_MILES) if (w >= m && !g.mile?.['w' + m]) mile(g, 'w' + m, `体重が ${m}g をこえた！`, true, `${g.name}の体重が ${m}g をこえました`);
    const d = livedDays(g);
    for (const m of DAY_MILES) if (d >= m && !g.mile?.['d' + m]) mile(g, 'd' + m, `いっしょに暮らして ${m} 日になった`, true, `${g.name}と暮らして ${m} 日！`);
  }
  function checkYokozuna(g) {
    if (g.secretMorph || giantLineOf(g) < YOKOZUNA.lineSteps || stageOf(g) !== 'adult' || !G.dexComplete(S.dex)) return;
    const weight = weightOf(g, false);
    if (weight <= YOKOZUNA.threshold) return;
    const first = !S.secretDex[YOKOZUNA.id];
    g.secretMorph = YOKOZUNA.id;
    register(g);
    cageOwn();
    const goal = S.breedingGoals.find(goal => goal.target === YOKOZUNA.id && !goal.achievedAt);
    if (goal) finishBreedingGoal(goal, g);
    memo(g, `体重 ${weight}g を記録してヨコヅナになった！${first ? ' 土俵ケージを解禁しました。' : ''}`, true);
    toast(first ? 'ヨコヅナを発見！土俵ケージが解禁されました' : `${g.name}がヨコヅナになりました！`);
    save();
  }
  // 一日のはじめに、誕生日とお迎え記念日をお祝い
  function checkCelebrations() {
    const today = dkey(Date.now()), list = [];
    S.celebrated = S.celebrated || {};
    for (const g of S.geckos) {
      ensureDates(g);
      const b = new Date(g.birthday), n = new Date();
      if (b.getMonth() === n.getMonth() && b.getDate() === n.getDate() && yearsOld(g) >= 1 && S.celebrated[g.id + 'b' + n.getFullYear()] == null) {
        S.celebrated[g.id + 'b' + n.getFullYear()] = today;
        list.push({ g, title: `${g.name}、お誕生日おめでとう！`, sub: `${yearsOld(g)}歳になりました`, coins: 50 + 30 * yearsOld(g), memo: `${yearsOld(g)}歳の誕生日をむかえた` });
      }
      const d = livedDays(g);
      for (const [days, label, coins] of [[100, '100日', 40], [365, '1周年', 120], [730, '2周年', 200]]) {
        if (d === days && S.celebrated[g.id + 'a' + days] == null) {
          S.celebrated[g.id + 'a' + days] = today;
          list.push({ g, title: `${g.name}と暮らして${label}！`, sub: `お迎えしたのは ${fmtDay(g.adopted)}`, coins, memo: `お迎え${label}をお祝いした` });
        }
      }
    }
    return list;
  }
  function celebrate(list) {
    const c = list.shift();
    if (!c) return;
    S.coins += c.coins;
    memo(c.g, c.memo, true);
    window._celebQueue = list;
    sfx('hatch');
    openSheet(`<div class="party"><div class="confetti" aria-hidden="true">${Array.from({ length: 24 }, (_, i) => `<i style="--x:${(i * 41) % 100}%;--d:${(i % 6) * 0.25}s;--c:${['#E3A82B', '#E68FA8', '#82B4D0', '#82BE84'][i % 4]}"></i>`).join('')}</div>
      <div class="reveal-art">${portrait(c.g, stageOf(c.g), c.g.name)}</div>
      <h3 class="morph big">${esc(c.title)}</h3><p class="muted">${esc(c.sub)}</p>
      <p><b>お祝いに ${c.coins} コイン</b></p>
      <button class="act primary" data-action="celebNext">${list.length ? 'つぎへ' : 'ありがとう！'}</button></div>`);
    save();
  }
  Object.assign(ACTIONS, { celebNext() { closeSheet(); const q = window._celebQueue || []; if (q.length) setTimeout(() => celebrate(q), 250); } });

  // ---------- 効果音（その場で合成するので音声ファイルはいらない）
  let actx = null;
  function sfx(kind) {
    if (S && S.mute) return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === 'suspended') actx.resume();
    } catch (e) { return; }
    const t = actx.currentTime;
    const tone = (f, d, type, vol, at, slide) => {
      const o = actx.createOscillator(), g = actx.createGain();
      o.type = type || 'sine';
      o.frequency.setValueAtTime(f, t + (at || 0));
      if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + (at || 0) + d);
      g.gain.setValueAtTime(0.0001, t + (at || 0));
      g.gain.exponentialRampToValueAtTime(vol || 0.15, t + (at || 0) + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + (at || 0) + d);
      o.connect(g).connect(actx.destination);
      o.start(t + (at || 0));
      o.stop(t + (at || 0) + d + 0.03);
    };
    const noise = (d, vol, at, freq) => {
      const buf = actx.createBuffer(1, Math.floor(actx.sampleRate * d), actx.sampleRate);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < ch.length; i++) ch[i] = (Math.random() * 2 - 1) * (1 - i / ch.length);
      const src = actx.createBufferSource(), f = actx.createBiquadFilter(), g = actx.createGain();
      src.buffer = buf; f.type = 'bandpass'; f.frequency.value = freq || 2600; g.gain.value = vol;
      src.connect(f).connect(g).connect(actx.destination);
      src.start(t + (at || 0));
    };
    ({
      tap: () => tone(880, 0.08, 'triangle', 0.1, 0, 1320),
      eat: () => { noise(0.06, 0.5, 0, 2200); noise(0.05, 0.4, 0.09, 2800); noise(0.05, 0.3, 0.19, 2400); },
      coin: () => { tone(1320, 0.09, 'square', 0.05); tone(1760, 0.2, 'square', 0.05, 0.08); },
      buy: () => { tone(660, 0.1, 'triangle', 0.1); tone(990, 0.16, 'triangle', 0.1, 0.08); },
      crack: () => noise(0.09, 0.7, 0, 1600),
      hatch: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.28, 'triangle', 0.12, i * 0.1)),
      secretHatch: () => {
        tone(349, 0.92, 'sine', 0.055);
        [523, 698, 880, 1047, 1319].forEach((f, i) => tone(f, 0.63, 'sine', 0.08, i * 0.095));
      },
      lay: () => tone(420, 0.25, 'sine', 0.12, 0, 640),
      dohyoClap: () => { noise(0.07, 0.35, 0, 1800); tone(248, 0.14, 'triangle', 0.045, 0, 141); },
      dohyoStomp: () => { tone(117, 0.36, 'sine', 0.26, 0, 48); tone(240, 0.18, 'triangle', 0.092, 0, 89); noise(0.25, 0.27, 0, 610); },
      phoenixCharge: () => { tone(69, .93, 'sine', .12, 0, 127); noise(.98, .13, 0, 820); tone(220, .54, 'triangle', .032, .36, 455); },
      phoenixWings: () => { tone(105, .68, 'sine', .23, 0, 48); noise(.77, .31, .016, 410); noise(.48, .19, .035, 2050); tone(587, .72, 'triangle', .062, .08, 349); },
      phoenixRise: () => { noise(.83, .16, 0, 980); [293, 440, 587, 784].forEach((f, i) => tone(f, .86, 'sine', .062, i * .10)); },
      phoenixHatch: () => [392, 523, 659, 784, 1047, 1568].forEach((f, i) => tone(f, 1.1, i % 2 ? 'sine' : 'triangle', .063, i * .095)),
    })[kind]?.();
  }
  let updatingGame = false;
  Object.assign(ACTIONS, {
    async updateGame(t) {
      if (updatingGame) return;
      if (navigator.onLine === false) { toast('ネットにつないでから更新してください。今のゲームはそのまま遊べます'); return; }
      saveNow();
      if (saveLocked || saveFailShown) return;
      updatingGame = true;
      t.disabled = true; t.textContent = '更新を確認しています…';
      try {
        const registration = navigator.serviceWorker && await navigator.serviceWorker.getRegistration();
        if (registration) {
          await registration.update();
          const worker = registration.installing || registration.waiting;
          if (worker && worker.state !== 'activated') await new Promise((resolve, reject) => {
            const done = error => { clearTimeout(timer); worker.removeEventListener('statechange', changed); error ? reject(error) : resolve(); };
            const changed = () => { if (worker.state === 'activated') done(); else if (worker.state === 'redundant') done(new Error('更新失敗')); };
            const timer = setTimeout(() => done(new Error('更新待ち時間超過')), 30000);
            worker.addEventListener('statechange', changed); changed();
          });
        } else {
          const response = await fetch(location.href, { cache: 'reload' });
          if (!response.ok) throw new Error('読み込み失敗');
        }
        saveNow();
        if (saveLocked || saveFailShown) return;
        location.reload();
      } catch (e) {
        toast('更新できませんでした。ネット接続を確認して、もう一度お試しください。今のゲームはそのまま遊べます');
      } finally {
        updatingGame = false;
        for (const button of document.querySelectorAll('[data-action=updateGame]')) { button.disabled = false; button.textContent = 'ゲームを更新する'; }
      }
    },
    settings() {
      const k = !!S.kids;
      openSheet(`<h3 class="sheet-title">${ic('gear')}設定</h3>
        <p class="set-label">文字のモード</p>
        <div class="seg two" role="radiogroup" aria-label="文字のモード">
          <button role="radio" aria-checked="${!k}" class="${k ? '' : 'on'}" data-action="setKids" data-v="0"><b data-raw>ふつう</b><small data-raw>漢字とカタカナ</small></button>
          <button role="radio" aria-checked="${k}" class="${k ? 'on' : ''}" data-action="setKids" data-v="1"><b data-raw>ひらがな</b><small data-raw>ちいさな こむけ</small></button>
        </div>
        <p class="muted small">ひらがなモードでは、すべての文字をひらがなにして、むずかしい言葉をやさしい言葉に言いかえます。</p>
        <p class="set-label">販売ライセンス</p>
        <p class="small">${S.license ? '取得ずみ。里親・ブリーダー依頼・ショーのブースが使えます。' : 'まだ持っていません。里親・ブリーダー依頼・ショーのブースに必要です。'}飼い方クイズ ${LQ_N}問中${LQ_PASS}問以上で合格。何度でも挑戦できます。</p>
        ${S.license ? '<button class="act" data-action="licenseView">ライセンス証を見る</button>' : ''}<button class="act" data-action="licenseStart">${S.license ? 'クイズで腕だめし' : 'ライセンスのクイズに挑戦'}</button>
        <p class="set-label">留守中のお世話</p><button class="act wide" data-action="sitterMenu">ペットシッター</button>
        <p class="set-label">保存と引き継ぎ</p>
        <button class="act" data-action="backup">セーブデータの控え</button>
        <p class="set-label">ゲームの更新</p>
        <p class="small">ネットにつないで、最新版を読み込みます。育てた子・コイン・アルバムなどのセーブデータは残ります。</p>
        <button class="act" data-action="updateGame" ${updatingGame ? 'disabled' : ''}>${updatingGame ? '更新を確認しています…' : 'ゲームを更新する'}</button>
        <p class="set-label">ゲームについて</p>
        <div class="actions"><button class="act" data-action="usageTerms">利用条件</button><button class="act" data-action="credits">素材のクレジット</button></div>
        <button class="act ghost" data-action="closeSheet">とじる</button>`);
    },
    setKids(t) {
      S.kids = t.dataset.v === '1';
      save();
      renderView();
      ACTIONS.settings();
      toast(S.kids ? 'ひらがなモードにしたよ' : 'ふつうの文字にもどしました');
    },
    // 全画面のときのシャッター：いま見えているまま、すぐに1枚
    fullShoot() {
      const g = selected();
      if (!g || !tank) return;
      const f = $('#tank'); if (f) { f.classList.remove('flash'); void f.offsetWidth; f.classList.add('flash'); }
      window._camGecko = g.id;
      ACTIONS.camShoot(true);
    },
    toggleSound() { S.mute = !S.mute; if (!S.mute) sfx('tap'); renderView(); save(); },
    toggleMusic() {
      S.musicOff = !S.musicOff;
      if (S.musicOff) window.LeopaMusic && LeopaMusic.stop(); else musicOn();
      toast(S.musicOff ? '音楽をオフにしました' : `音楽「${LeopaMusic.title}」をオンにしました`);
      renderView(); save();
    },
  });

  // ---------- BGM（最初に画面をさわったときから流れる。音量はひかえめ）
  const MUSIC_VOL = 0.45;
  // 時間帯ごとの曲：朝 5〜8時、昼 8〜16時、夕方 16〜19時、夜はそれ以外
  const songKey = () => { const h = clockNow(); return h >= 5 && h < 8 ? 'morning' : h >= 8 && h < 16 ? 'day' : h >= 16 && h < 19 ? 'evening' : 'night'; };
  function musicOn() { if (window.LeopaMusic && S && !S.musicOff && !document.hidden) LeopaMusic.start(MUSIC_VOL, songKey()); }
  // 画面が落ちついたころに、今の時間帯の曲をあらかじめ作っておく（最初のタップで待たないように）
  setTimeout(() => { if (window.LeopaMusic && S && !S.musicOff) LeopaMusic.preload(songKey()); }, 4000);
  document.addEventListener('pointerdown', musicOn, { passive: true });
  document.addEventListener('visibilitychange', () => { if (!window.LeopaMusic) return; if (document.hidden) LeopaMusic.stop(); else if (LeopaMusic.ctxUsed) musicOn(); });

  // ヒーターの操作
  Object.assign(ACTIONS, {
    heater: heaterSheet,
    heatUp() { const g = selected(); if (g && heatOf(g) < HEAT_MAX) { g.heat = heatOf(g) + 1; save(); renderView(); heaterSheet(); } },
    heatDown() { const g = selected(); if (g && heatOf(g) > HEAT_MIN) { g.heat = heatOf(g) - 1; save(); renderView(); heaterSheet(); } },
  });

  // ---------- 全画面でレオパを見る（スマホを横にしても見られる）
  const isFull = () => document.body.classList.contains('full-view');
  function setFull(on) {
    document.body.classList.toggle('full-view', on);
    const rot = $('#fullRotate');
    if (rot) rot.hidden = !(on && screen.orientation && screen.orientation.lock);
    if (on) {
      const el = document.documentElement;
      if (el.requestFullscreen && !document.fullscreenElement) el.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
    } else {
      if (screen.orientation && screen.orientation.unlock) try { screen.orientation.unlock(); } catch (e) { /* noop */ }
      if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
    }
    window.scrollTo(0, 0);
  }
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && isFull()) setFull(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && isFull() && $('#sheet').hidden) setFull(false); });
  Object.assign(ACTIONS, {
    fullView() { setFull(!isFull()); },
    fullRotate(t) {
      const o = screen.orientation;
      if (!o || !o.lock) return;
      const land = /landscape/.test(o.type);
      o.lock(land ? 'portrait' : 'landscape').then(() => { t.textContent = land ? '横向き' : '縦向き'; }).catch(() => toast('この端末では、スマホを横にすると横画面になります'));
    },
  });

  // ---------- ホーム画面に追加する案内
  let installEvt = null;
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; if (S) renderView(); });
  window.addEventListener('appinstalled', () => { installEvt = null; toast('ホーム画面に追加しました！'); if (S) { S.installHide = Infinity; save(); renderView(); } });
  const hideInstallHelp = !!window.LEOPA_MODEL_B64 || (() => { try { return window.top !== window.self; } catch (e) { return true; } })();
  const isStandalone = () => (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  const UA = navigator.userAgent;
  const isIOS = /iP(hone|ad|od)/.test(UA) || (/Macintosh/.test(UA) && navigator.maxTouchPoints > 1);
  function installCard() {
    if (hideInstallHelp || isStandalone() || !S.welcomed || tutStep() >= 0 || (S.installHide || 0) > Date.now()) return '';
    return `<div class="card install">
      <img src="icons/icon-192.png" alt="" width="48" height="48">
      <div><b>ホーム画面に追加しよう</b><small>アプリのように全画面で遊べて、通知も使えるようになります</small></div>
      <div class="install-btns"><button class="act primary sm" data-action="installMenu">追加する</button><button class="act ghost sm" data-action="installLater">あとで</button></div>
    </div>`;
  }
  // データが引きつがれるかの説明（iPhone は Safari とホーム画面のアプリでデータが別々）
  const installDataNote = () => isIOS
    ? 'iPhone では、Safari で遊んだデータと、ホーム画面のアプリのデータは別々です。いまのデータを移すときは「セーブデータの控え」を使ってね。'
    : '多くの場合、セーブデータはそのまま引きつがれます。心配なときは「セーブデータの控え」で移せます。';
  function installSteps() {
    const step = (n, html) => `<li><span class="step-n">${n}</span><span>${html}</span></li>`;
    const share = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12M8 7l4-4 4 4"/><path d="M6 11H5v10h14V11h-1"/></svg>';
    const how = isIOS
      ? `<ol class="steps">${step(1, '<b>Safari</b> でこのページを開きます（ほかのアプリの中で開いているときは、Safari で開き直してね）')}${step(2, `画面の下（または上）にある <b>共有ボタン</b> ${share} をタップ`)}${step(3, 'メニューを下にスクロールして <b>「ホーム画面に追加」</b> をタップ')}${step(4, '右上の <b>「追加」</b> をタップしたら完成！')}</ol>`
      : `<ol class="steps">${step(1, '<b>Chrome</b> などのブラウザでこのページを開きます')}${step(2, '右上の <b>︙（メニュー）</b> をタップ')}${step(3, '<b>「ホーム画面に追加」</b> または <b>「アプリをインストール」</b> をタップ')}${step(4, '<b>「追加」</b>（インストール）をタップしたら完成！')}</ol>`;
    return how;
  }
  function installSheet() {
    const how = installSteps();
    openSheet(`<h3 class="sheet-title">ホーム画面に追加する</h3>
      <p class="small">ホーム画面のアイコンから、アプリのように全画面で遊べます。電波がないところでも遊べて、通知も使えるようになります。</p>
      ${installEvt ? '<button class="act primary" data-action="installNow">いますぐ追加する</button><p class="muted small">うまくいかないときは、下の手順でも追加できます。</p>' : ''}
      ${how}
      <p class="muted small">${installDataNote()}</p>
      <button class="act" data-action="closeSheet">とじる</button>`);
  }
  Object.assign(ACTIONS, {
    installMenu: installSheet,
    installNow() {
      if (!installEvt) { installSheet(); return; }
      const e = installEvt; installEvt = null;
      e.prompt();
      (e.userChoice || Promise.resolve()).then(() => { closeSheet(); renderView(); });
    },
    installLater() { S.installHide = Date.now() + 3 * DAYMS; save(); renderView(); },
  });

  // ---------- おしらせ（通知）と、留守のあいだのまとめ
  const canNotify = () => 'Notification' in window;
  function notify(tag, title, body) {
    if (!S.notify || !canNotify() || Notification.permission !== 'granted' || !document.hidden) return;
    const opt = { body, tag, icon: 'icons/icon-192.png', badge: 'icons/favicon-64.png' };
    if (navigator.serviceWorker && navigator.serviceWorker.controller) navigator.serviceWorker.ready.then(r => r.showNotification(title, opt)).catch(() => {});
    else try { new Notification(title, opt); } catch (e) { /* noop */ }
  }
  function checkNotify(now) {
    if (!S.notify) return;
    S.nsent = S.nsent || {};
    const hungry = [];
    for (const e of S.eggs) if (now >= e.hatchAt && !S.nsent[e.id]) { S.nsent[e.id] = 1; notify('egg', '卵がふ化しそう！', `${e.mom} × ${e.dad} の卵が、ふ化を待っています`); }
    for (const g of S.geckos) {
      const k = 'h' + g.id;
      if (g.hunger < 25) { if (!S.nsent[k]) { S.nsent[k] = 1; hungry.push(g); } }
      else delete S.nsent[k];
    }
    if (hungry.length === 1) notify('h' + hungry[0].id, `${hungry[0].name}がおなかぺこぺこ`, 'ごはんをあげに来てね');
    else if (hungry.length) notify('hungry', `${hungry.length}匹がおなかぺこぺこ`, 'きょうの飼育ノートを見てね');
    for (const k of Object.keys(S.nsent)) if (k[0] === 'e' && !S.eggs.some(e => e.id === k)) delete S.nsent[k];
  }
  function awaySummary(since, now) {
    if (now - since < 20 * MIN || !S.welcomed) return;
    const counts = careCounts(now);
    noteOpen = welcomeBack = !!(counts.need || counts.ready || counts.laid);
    if (view === 'case') renderCase();
  }
  function notifySheet() {
    const ok = canNotify(), perm = ok ? Notification.permission : 'unsupported';
    openSheet(`<h3 class="sheet-title">おしらせ通知</h3>
      <p class="small">卵がふ化しそうなときや、レオパのおなかが空いたときにお知らせします。</p>
      <p class="muted small">ブラウザのしくみ上、アプリを閉じてしばらくたつと通知が届かないことがあります（特に iPhone は、ホーム画面に追加したアプリでのみ使えます）。届かなかったぶんは、ケースの「きょうの飼育ノート」で確認できます。</p>
      ${!ok ? '<p class="notice">この端末・ブラウザでは通知が使えません</p>'
        : perm === 'denied' ? '<p class="notice">通知がブロックされています。端末の設定から許可してください</p>'
        : isIOS && !isStandalone() ? '<p class="notice">iPhone では、先にホーム画面に追加すると通知が使えるようになります</p><button class="act primary" data-action="installMenu">ホーム画面に追加する方法</button>'
        : `<button class="act ${S.notify ? '' : 'primary'}" data-action="notifyToggle">${S.notify ? '通知をオフにする' : '通知をオンにする'}</button>`}
      <button class="act" data-action="closeSheet">とじる</button>`);
  }
  Object.assign(ACTIONS, {
    notifyMenu: notifySheet,
    notifyToggle() {
      if (S.notify) { S.notify = false; save(); notifySheet(); toast('通知をオフにしました'); return; }
      Notification.requestPermission().then(p => {
        S.notify = p === 'granted'; save(); notifySheet();
        toast(S.notify ? '通知をオンにしました' : '通知が許可されませんでした');
      });
    },
  });

  // ---------- 起動
  function tick() {
    const now = Date.now();
    simulate(now);
    tankCondition(selected());
    checkNotify(now);
    refreshOffers(now);
    refreshOrders(now);
    expoTick(now);
    if (window.LeopaMusic) LeopaMusic.setSong(songKey());
    checkAch();
    checkNewYear(now);
    renderView();
    // 裏に回っている画面は保存しない（前に出ている画面のデータを古いデータで上書きしないように）
    // 大所帯の時間経過だけの保存は毎分。操作後・画面を離れるときは従来どおり保存。
    if (!document.hidden && (S.geckos.length <= 500 || now - lastStamp >= MIN || now < lastStamp)) save();
  }

  // ======================================================
  // レプタイルズショー：毎週日曜 10:00〜22:00。入場チケット 5コイン
  // 土曜から案内が出て、自分のブースに出す子を決められる
  // ======================================================
  const EXPO_OPEN = 10, EXPO_CLOSE = 22, EXPO_TICKET = 5, BOOTH_MAX = 5;
  const ymd = d => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  // いまの週のショーの情報（金・土・日だけ。ほかの曜日は null）
  function expoInfo(now) {
    const d = new Date(now), dow = d.getDay(), h = d.getHours();
    if (dow !== 0 && dow !== 5 && dow !== 6) return null;
    const sun = new Date(d); sun.setDate(d.getDate() + (dow === 0 ? 0 : 7 - dow)); sun.setHours(0, 0, 0, 0);
    const open = dow === 0 && h >= EXPO_OPEN && h < EXPO_CLOSE;
    return { key: ymd(sun), open, over: dow === 0 && h >= EXPO_CLOSE, sunday: dow === 0, dow, h, t0: sun.getTime() + EXPO_OPEN * HOUR, t1: sun.getTime() + EXPO_CLOSE * HOUR };
  }
  // ショー限定のケースの見た目（週ごとに入れかわる）
  const EXPO_THEMES = ['expoGold', 'expoNight'];
  function expoState(now) {
    const info = expoInfo(now);
    if (!info) return null;
    if (!S.expo || S.expo.day !== info.key) {
      const r = prngApp(strHash(info.key + 'expo'));
      // 即売：ふだんのお店に並ばない、血統のいい子
      const stock = [0, 1, 2, 3, 4, 5].map(i => {
        const o = randomOffer();
        const pick = r();
        if (pick < 0.25) Object.assign(o.poly, { spots: Math.round(r() * 12), head: Math.round(r() * 15) });
        else if (pick < 0.45) { o.tang = 72 + Math.round(r() * 22); o.poly.carrot = 50 + Math.round(r() * 40); }
        else if (pick < 0.6) o.poly.mel = 70 + Math.round(r() * 25);
        else if (pick < 0.75) o.poly.lav = 72 + Math.round(r() * 25);
        else if (pick < 0.9) { o.genes.alb = 2; o.genes.ecl = 1 + (r() < 0.5 ? 1 : 0); }
        else if (pick < 0.95) { o.genes.snow = 1; o.genes.ecl = 2; o.poly.aberrant = 70 + Math.round(r() * 25); }
        else { o.genes.bell = 2; o.genes.ecl = 1 + (r() < 0.5 ? 1 : 0); }
        o.growth = 60 + Math.round(r() * 60);
        o.price = Math.round(valueOf(o) * 1.25);
        o.booth = RIVALS[(i * 3 + Math.floor(r() * 10)) % RIVALS.length];
        return o;
      });
      // 用品：家具10種類がいつもの半額
      const ids = Object.keys(L3.DECOR).filter(t => !L3.DECOR[t].expo && !L3.DECOR[t].gift).sort((a, b) => strHash(info.key + a) - strHash(info.key + b)).slice(0, 10);
      S.expo = { day: info.key, ticket: false, stock, decor: ids, theme: EXPO_THEMES[strHash(info.key) % EXPO_THEMES.length], booth: [], sold: [], champ: false, seminar: false, noticed: false, done: false };
    }
    return S.expo;
  }
  // ブースの販売：開催中に少しずつ売れていく。閉場後にまとめて結果
  function expoTick(now) {
    const info = expoInfo(now), E = expoState(now);
    if (!info || !E) return;
    if (!E.noticed && !info.over && S.welcomed && tutStep() < 0) {
      E.noticed = true;
      setTimeout(() => toast(`今週の日曜日はレプタイルズショー！（${EXPO_OPEN}:00〜${EXPO_CLOSE}:00）自分のブースに出す子を決めよう`), 2500);
      notify('expo' + E.day, '今週の日曜日はレプタイルズショー', 'ブースに出すレオパを決めておこう');
    }
    if (!(info.open || info.over) || E.done) return;
    for (const b of E.booth) {
      if (b.result) continue;
      const g = S.geckos.find(x => x.id === b.id);
      if (!g || g.saleLocked) { b.result = 'gone'; continue; }
      if (!b.at) {
        // 売れるかどうかと、売れる時刻を決める（値打ちの高い子ほど売れやすい）
        const r = Math.random();
        const p = clamp(0.5 + boothValue(g) / 600, 0.5, 0.92) * 100;
        const start = Math.max(now, info.t0), end = info.t1;
        b.at = r * 100 < p ? start + Math.random() * Math.max(0, end - start - 30 * MIN) : -1;
        b.price = Math.round(boothValue(g) * (0.92 + Math.random() * 0.16) / 5) * 5;
      }
      if (b.at > 0 && (now >= b.at || info.over) && S.geckos.length > 1) {
        const who = `${pick(['ショーに来た', '遠くから来た', 'はじめて飼う', 'ベテランの'])}${pick(['ご家族', 'ブリーダーさん', 'お客さん'])}`;
        if (!sendAway(g, b.price, `レプタイルズショーで、${who}のもとへ旅立った`)) continue;
        b.result = 'sold';
        E.sold.push({ name: g.name, morph: nameOf(g), price: b.price, who });
        toast(`ショーのブースで${g.name}が売れました！ ${who}のもとへ（+${b.price}）`);
        sfx('coin');
      } else if (info.over) b.result = 'unsold';
    }
    if (info.over) {
      E.done = true;
      const un = E.booth.filter(b => b.result === 'unsold').length;
      if (E.booth.length) setTimeout(() => toast(`レプタイルズショーが終わりました。${E.sold.length}匹が新しいおうちへ${un ? `、${un}匹はおうちに帰ってきました` : ''}`), 1200);
    }
  }
  function boothBlock(g) {
    return g.saleLocked ? 'ロック中' : g.gravid ? '抱卵中' : stageOf(g) === 'baby' ? 'ベビーはまだ出せません' : '';
  }
  // ブースでの売り値はブリーダー依頼の報酬の1.2倍くらい。
  function boothValue(g) {
    const dex = G.dexMatches(g.genes, g.tang, g.poly);
    let diff = 0;
    for (const [name, d] of ORDER_MORPHS) { const e = G.DEX.find(x => x.name === name); if (e && dex.includes(e.id)) diff = Math.max(diff, d); }
    for (const t of ORDER_TRAITS) for (const v of t.vals) if (t.test(g, v)) diff = Math.max(diff, t.diff(v));
    // 依頼に出てこない、もっとめずらしいモルフ
    const rare = { SHTCTB: 1.3, 'ブラックナイト': 1.1, 'ディアブロブランコ': 1.4, 'ラプター': 1.1, 'トータルエクリプス': 0.95, 'レッドアイアルビノ': 0.9, 'ブレイジングブリザード': 0.9, 'ブリザード': 0.6, 'スーパーマックスノー トレンパーアルビノ': 0.8, 'マックスノー エクリプス': 0.75, 'レーダー': 0.9, 'サングロー': 1.05, 'ギャラクシー': 1.0, 'スーパージャイアント': 0.8 };
    for (const id of dex) if (rare[id]) diff = Math.max(diff, rare[id]);
    return Math.round((50 + diff * 220) * (stageOf(g) === 'adult' ? 1.5 : 1) * 1.2);
  }
  // おわかれした子のケースに置いていた家具は、手持ちにもどす（ケージの見た目と大きさは、もともと全部のケースで使える）
  function returnDecor(g) {
    let n = 0;
    for (const d of g.decor || []) if (L3.DECOR[d.t]) { S.decorInv[d.t] = (S.decorInv[d.t] || 0) + 1; n++; }
    g.decor = [];
    return n;
  }
  // 生体を手放す（里親・依頼・ショー 共通）
  function sendAway(g, reward, text, stat = 'rehomed') {
    // 確認後や留守中に状況が変わっても、履歴・家具・コインに触る前に止める。
    if (!g || g.saleLocked || S.geckos.length <= 1 || !S.geckos.includes(g)) return false;
    memo(g, text);
    const back = returnDecor(g);
    if (back) setTimeout(() => toast(`${g.name}のケースの家具${back}個は、手持ちにもどしました`), 2600);
    window.LeopaFamily.sync(S);
    S.geckos = S.geckos.filter(x => x !== g);
    ACTIVITIES.leaveGroups(S, g.id);
    S.coins += reward;
    S.stats[stat] = (S.stats[stat] || 0) + 1;
    if (S.selected === g.id) S.selected = S.geckos[0] ? S.geckos[0].id : null;
    for (const b of S.expo?.booth || []) if (b.id === g.id && !b.result) b.result = 'gone';
    return true;
  }

  // ---- 販売ライセンス（本物の「動物取扱業」のような資格。一度とれば大丈夫）
  const LQ = [
    ['暖かい側の温度の目安は？', ['31〜33℃', '24〜26℃', '38〜40℃']],
    ['ベビーのごはんの回数の目安は？', ['毎日', '週に1回', '月に1回']],
    ['おとなのごはんの回数の目安は？', ['2〜3日に1回', '1日に3回', '2週間に1回']],
    ['脱皮中のレオパにしてはいけないことは？', ['手に乗せてさわる', '湿度を保つ', 'そっと見守る']],
    ['えさの大きさの目安は？', ['目と目の間の幅より小さい', '頭と同じくらい', '体の半分くらい']],
    ['虫のえさにまぶす粉は？', ['カルシウム', 'さとう', 'しお']],
    ['卵をインキュベーターに移すときに大切なことは？', ['上下の向きを変えない', '水で洗う', '手であたためてから移す']],
    ['レオパが活発になる時間帯は？', ['夕方から夜', '朝はやく', 'お昼']],
    ['食べ残したコオロギはどうする？', ['その日のうちに取り出す', '次の日まで入れておく', '水入れに入れる']],
    ['het アルビノ同士から、アルビノの子が生まれる確率は？', ['25%', '50%', '100%']],
    ['卵の温度が高めだと、多く生まれるのは？', ['オス', 'メス', '変わらない']],
    ['1つのケースで飼うのは？', ['基本は1匹（オス同士はけんかする）', '何匹でもいっしょ', 'オス2匹がおすすめ']],
    ['脱皮の皮が指先に残っていたら？', ['ぬるま湯でふやかしてとる', 'そのままにしておく', '引っぱってちぎる']],
    ['ケースの湿度の目安は？', ['40〜60%', '90%以上', '10%以下']],
    ['しっぽを強くつかむと？', ['自分で切ってしまうことがある（自切）', 'のびる', '色が変わる']],
    ['体調がわるそうなときは？', ['爬虫類をみられる動物病院へ', 'ようすを見ずに薬をあげる', '人の病院へ']],
    ['本物で、動物を販売するのに必要なのは？', ['第一種動物取扱業の登録', 'とくに何もいらない', '車の運転免許']],
    ['おむかえしたばかりの子には？', ['1週間ほどはそっと見守る', 'すぐに毎日手に乗せる', 'ごはんをぬく']],
    ['ベビーにあげるコオロギの大きさは？', ['Sサイズ', 'Lサイズ', '大きいほどいい']],
    ['水入れの水は？', ['毎日とりかえる', '1か月に1回かえる', 'よごれるまでそのまま']],
    ['脱皮の前に、体の色はどうなる？', ['白っぽくなる', '真っ赤になる', '変わらない']],
    ['練り餌を食べてくれないときは？', ['ピンセットで目の前にゆらしてみる', 'ほかのえさを一切あげない', 'ケースから出して置いておく']],
  ];
  const LQ_N = 15, LQ_PASS = 13;
  // 販売ライセンス証：賞状の絵に、名前と取得日を重ねて書く
  function licenseCard() {
    return `<div class="license-card"><img src="assets/img/license.webp" alt="" width="1200" height="854">
      <b class="lic-title">レオパ販売ライセンス</b>
      <span class="lic-owner">${esc(S.owner || 'かいぬしさん')}</span>
      <span class="lic-text">レオパの正しい飼い方を<br>身につけたことを認めます</span>
      <span class="lic-date">${fmtDay(S.license || Date.now())}</span></div>`;
  }
  function licenseSheet(head) {
    openSheet(`<p class="eyebrow">販売ライセンス</p>${head}${licenseCard()}
      <label class="lic-input"><span class="muted small">ライセンス証に書く名前</span><input id="licName" maxlength="12" value="${esc(S.owner || 'かいぬしさん')}"></label>
      <div class="actions"><button class="act" data-action="licenseName">名前を書く</button><button class="act primary" data-action="closeSheet">とじる</button></div>`);
  }
  let quiz = null;
  const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  function needLicense(then) {
    if (S.license) return then();
    openSheet(`<p class="eyebrow">販売ライセンス</p><h3 class="sheet-title">レオパをゆずるには、資格が必要です</h3>
      <p>本物でも、動物を販売するには「第一種動物取扱業」の登録と、動物の飼い方をよく知っている「動物取扱責任者」が必要です。</p>
      <p>このゲームでは、レオパの飼い方クイズ <b>${LQ_N}問中${LQ_PASS}問以上</b> 正解で、ライセンスがもらえます。一度とれば、ずっと使えます。</p>
      <p class="muted small">里親に出す・ブリーダー依頼・ショーのブースで、ライセンスが必要です。</p>
      <div class="actions"><button class="act" data-action="closeSheet">あとで</button><button class="act primary" data-action="licenseStart">クイズに挑戦する</button></div>`);
  }
  function quizSheet() {
    const q = quiz.qs[quiz.i];
    openSheet(`<p class="eyebrow">${quiz.kind === 'license' ? '販売ライセンス' : '飼育セミナー'} ・ ${quiz.i + 1} / ${quiz.qs.length}</p>
      <h3 class="sheet-title">${q.q}</h3>
      <div class="list">${q.opts.map((o, k) => `<button class="row" data-action="quizAns" data-k="${k}"><span class="row-main"><b>${o}</b></span></button>`).join('')}</div>
      <p class="muted small">正解 ${quiz.ok} 問</p>`);
  }
  function startQuiz(kind, n) {
    quiz = { kind, i: 0, ok: 0, qs: shuffle(LQ).slice(0, n).map(([q, a]) => { const opts = shuffle(a); return { q, opts, ans: opts.indexOf(a[0]) }; }) };
    quizSheet();
  }

  // ---- 会場の画面
  const EXPO_TABS = [['sale', '即売'], ['booth', 'わたしのブース'], ['champ', 'チャンピオン大会'], ['goods', '用品'], ['seminar', 'セミナー']];
  const CHAMP = { id: 'champ', name: 'ショー チャンピオン大会', mark: '特別', mean: 84, reward: 200, note: '週に1回だけ' };
  const expoDecorPrice = id => Math.ceil(L3.DECOR[id].price / 2);
  const BULK = 3, BULK_OFF = 0.75;
  const isCricket = k => k === 'cricketS' || k === 'cricket';
  // 指定した匹数の合計に従来の割引をかけてから、一度だけ四捨五入する。
  const bulkPrice = (food, count = food.pack * BULK) => Math.max(1, Math.round(food.price * count * BULK_OFF / food.pack));
  const bulkDiscount = Math.round((1 - BULK_OFF) * 100);
  // シッター画面から来ても同じ見積もりと注文画面を使う。数量の転記だけでは購入しない。
  function enterExpo(kind) {
    closeSheet();
    if (isCricket(kind)) S.expoTab = 'goods';
    switchView('expo');
    if (view === 'expo' && isCricket(kind)) cricketOrder(kind, true);
  }
  function cricketOrder(kind, fromSitter = false) {
    const food = FOODS[kind], initial = food.pack * BULK;
    openSheet(`<p class="eyebrow">レプタイルズショー ・ ごはんのまとめ買い</p>
      <div class="bulk-heading"><span class="row-art">${A.food(kind)}</span>
        <h3 class="sheet-title">${food.name}</h3><span class="pill good">${bulkDiscount}%おトク</span></div>
      <div class="bulk-forecast"><div><small>シッターの目安 ・ 今から24時間</small>
        <b id="shortageText"></b></div><button class="act sm" data-action="cricketForecast">不足分を入れる</button></div>
      <label for="cricketCount">何匹買いますか？</label>
      <div class="bulk-count">
        <button class="act" aria-label="1匹へらす" id="cricketLess">−</button>
        <div><input id="cricketCount" type="text" inputmode="numeric" autocomplete="off" value="${initial}" aria-describedby="cricketQuote">匹</div>
        <button class="act" aria-label="1匹ふやす" id="cricketMore">＋</button>
      </div>
      <div class="actions bulk-presets">${[initial, 100, 500, 1000].map(n =>
        `<button class="act" data-count="${n}">${n}匹</button>`).join('')}</div>
      <div class="bulk-quote" id="cricketQuote" aria-live="polite"></div>
      <div class="actions"><button class="act" data-action="closeSheet">やめる</button>
        <button class="act primary" data-action="expoCricketBuy" data-kind="${kind}" data-day="${S.expo.day}">買う</button></div>`);
    const input = $('#cricketCount');
    const manual = () => { input.fromForecast = false; updateCricketOrder(); };
    const setCount = n => { input.value = n; manual(); };
    input.oninput = manual;
    input.onfocus = () => input.select();
    $('#cricketLess').onclick = () => setCount(cricketCount() - 1);
    $('#cricketMore').onclick = () => setCount(cricketCount() + 1);
    for (const btn of document.querySelectorAll('.bulk-presets button')) btn.onclick = () => setCount(btn.dataset.count);
    refreshShortage(kind, fromSitter);
    updateCricketOrder();
  }
  function refreshShortage(kind, fill) {
    const n = sitterFoodEstimate(24).short[kind] || 0;
    const input = $('#cricketCount');
    $('#shortageText').textContent = n ? `あと約${n}匹` : '在庫で足りそうです';
    $('[data-action=cricketForecast]').disabled = !n;
    if (fill) {
      input.value = n || '';
      input.fromForecast = !!n;
    }
    return n;
  }
  function validCricketOrder(buy) {
    const info = expoInfo(Date.now());
    if (buy && info?.open && S.expo?.ticket && info.key === buy.dataset.day && S.expo.day === info.key) return true;
    closeSheet(); toast('ショーは終わりました'); renderView();
    return false;
  }
  function cricketCount() {
    const value = $('#cricketCount').value.trim().replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
    const n = /^\d+$/.test(value) ? Number(value) : 0;
    return Number.isSafeInteger(n) ? n : 0;
  }
  function updateCricketOrder() {
    const buy = $('[data-action=expoCricketBuy]'), kind = buy.dataset.kind;
    const count = cricketCount(), stock = S.food[kind] || 0, price = bulkPrice(FOODS[kind], count);
    const valid = count > 0 && Number.isSafeInteger(stock + count);
    $('#cricketLess').disabled = count <= 1;
    $('#cricketMore').disabled = !Number.isSafeInteger(stock + count + 1);
    for (const btn of document.querySelectorAll('.bulk-presets button')) btn.setAttribute('aria-pressed', Number(btn.dataset.count) === count);
    $('#cricketCount').setAttribute('aria-invalid', !valid);
    buy.disabled = !valid || price > S.coins;
    setHTML(buy, valid ? `${count}匹を買う` : '買う');
    setHTML($('#cricketQuote'), valid ? `
      <div><b>合計</b><b class="row-side price">${price} コイン</b></div>
      <div>コイン${price > S.coins ? `<span class="warn">あと${price - S.coins}コイン足りません</span>` : `<span>${S.coins} → ${S.coins - price}</span>`}</div>
      <div>${FOODS[kind].name}<span>${stock}匹 → ${stock + count}匹</span></div>`
      : '<p>1匹以上の数を入れてください。</p>');
    return buy.disabled ? 0 : count;
  }
  function buyExpoFood(kind, count) {
    const food = FOODS[kind], price = bulkPrice(food, count);
    if (S.coins < price) { toast('コインが足りません'); return; }
    settleSitter();
    S.coins -= price;
    S.food[kind] = (S.food[kind] || 0) + count;
    sfx('buy'); toast(`${food.name}を${count}${food.unit || '匹'}まとめ買いしました`);
    renderView(); save();
  }
  function expoBanner() {
    const now = Date.now(), info = expoInfo(now);
    if (!info) return '';
    const E = expoState(now);
    if (info.open) return `<button class="expo-banner open" data-action="expoEnter"><span class="expo-tag">本日開催</span><b>レプタイルズショー</b><small>${EXPO_OPEN}:00〜${EXPO_CLOSE}:00 ・ ${E.ticket ? '入場ずみ' : `入場 ${EXPO_TICKET}コイン`}</small></button>`;
    if (info.over) return '';
    const n = E.booth.filter(b => !b.result).length;
    return `<div class="expo-banner soon"><span class="expo-tag">${info.sunday ? `きょう ${EXPO_OPEN}:00から` : '今週の日曜日'}</span><b>レプタイルズショー</b>
      <small>めずらしいレオパの即売や、チャンピオン大会があります。自分のブースに出す子も決めておこう（${n} / ${BOOTH_MAX}匹）</small>
      <button class="act sm" data-action="expoBooth">ブースに出す子を決める</button></div>`;
  }
  function renderExpo() {
    const now = Date.now(), info = expoInfo(now), E = expoState(now);
    if (!info || !info.open || !E || !E.ticket) {
      if ($('#cricketCount')) { closeSheet(); toast('ショーは終わりました'); }
      switchView('case'); return;
    }
    if ($('#cricketCount')) {
      refreshShortage($('[data-action=expoCricketBuy]').dataset.kind, false);
      updateCricketOrder();
    }
    const tab = S.expoTab || 'sale';
    const tabs = `<div class="shop-tabs expo-tabs" role="tablist">${EXPO_TABS.map(([k, n]) => `<button role="tab" aria-selected="${tab === k}" class="${tab === k ? 'on' : ''}" data-action="expoTab" data-tab="${k}">${n}</button>`).join('')}</div>`;
    let body = '';
    if (tab === 'sale') {
      body = `<img class="expo-strip" src="assets/expo/booth.webp" alt="">
        <p class="muted small">ブリーダーさんたちが、今日だけの子を連れてきています。閉場までじっくり選べます（いま ${E.stock.filter(o => !stockGone(o)).length} / ${E.stock.length}匹）。</p>
        <div class="offers">${E.stock.map((o, i) => {
          const morph = nameOf(o);
          const hets = G.hets(o.genes);
          const gone = stockGone(o);
          return `<div class="offer${gone ? ' sold' : ''}">
            <div class="offer-art" data-action="viewOffer" data-i="x${i}">${portrait(o, stageOf(o), morph)}</div>
            <div class="offer-main">
              <small class="muted">${esc(o.booth)} のブース</small>
              <b>${esc(morph)}</b>
              <small class="muted">${o.sex === 'M' ? '♂ オス' : '♀ メス'} ・ ${STAGE_LABEL[stageOf(o)]}</small>
              ${hets.length ? `<small class="het-line">${hets.map(h => 'het ' + h).join(' / ')}</small>` : ''}
              ${unseen(o) ? '<small class="new-line">図鑑にまだいない</small>' : ''}
              ${traitTable(o, true)}
              ${gone ? `<span class="pill">おむかえしました</span>` : `<button class="act sm" data-action="viewOffer" data-i="x${i}">じっくり見る</button>
              <button class="act primary sm" data-action="buyGecko" data-i="x${i}" ${S.coins < o.price || S.geckos.length >= S.cases ? 'disabled' : ''}>${o.price} コインでおむかえ</button>`}
            </div></div>`;
        }).join('')}</div>
        <div class="card guide"><h3 class="h3">ショーでおむかえするときは</h3><p>見た目だけで選ばず、元気か（目がすんでいる・しっぽがふっくら）をよく見ます。ケースの準備ができていないなら、その日は買わないのも大切です。持ち帰るときは、寒すぎ・暑すぎに気をつけます。</p></div>`;
    } else if (tab === 'booth') {
      body = `<p class="muted small">自分で育てた子を、最大${BOOTH_MAX}匹までブースに出せます。ショーのあいだに、お客さんが来ると売れていきます。売れなかった子は、閉場後におうちに帰ってきます。</p>
        <div class="list">${E.booth.length ? E.booth.map(b => {
          const g = S.geckos.find(x => x.id === b.id);
          const name = g ? g.name : (E.sold.find(s => s.name) || {}).name || '';
          const st = b.result === 'sold' ? '<span class="pill good">売れた！</span>' : b.result === 'unsold' ? '<span class="pill">おうちに帰る</span>' : '<span class="pill info">展示中</span>';
          return `<div class="row static"><span class="row-art">${g ? A.swatch(g) : ''}</span><span class="row-main"><b>${esc(g ? g.name : '（旅立ちました）')}</b><small>${g ? esc(nameOf(g)) : ''}</small></span><span class="row-side">${st}</span></div>`;
        }).join('') : '<p class="muted small">ブースに出している子はいません。</p>'}</div>
        ${E.sold.length ? `<h3 class="h3">売れた子</h3><div class="list">${E.sold.map(s => `<div class="row static"><span class="row-main"><b>${esc(s.name)}</b><small>${esc(s.morph)} ・ ${esc(s.who)}のもとへ</small></span><span class="row-side">+${s.price}</span></div>`).join('')}</div>` : ''}
        <button class="act" data-action="expoBooth">ブースに出す子を変える</button>`;
    } else if (tab === 'champ') {
      const day = todayKey(), th = themeOf(CHAMP, day);
      body = `<div class="card show-card champ">
          <div class="show-head"><span class="pill pink">特別</span><b>${CHAMP.name}</b><span class="row-side price">${CHAMP.reward}</span></div>
          <p class="show-theme">今週の部門：<b>${th.name}</b></p>
          <p class="muted small">審査のポイント：${th.point}</p>
          <p class="muted small">全国のトップブリーダーが集まる、週に1回だけの大会。エントリーは1週間に1匹まで。優勝 ${CHAMP.reward}コインとトロフィー、2位・3位はリボンがもらえます。</p>
          ${E.champ ? '<p class="notice">今週はもうエントリーしました。また来週！</p>' : '<button class="act primary sm" data-action="showMenu" data-lv="champ">エントリーする</button>'}
        </div>
        ${(S.trophies || []).length ? `<h3 class="h3">アチーブメント</h3><div class="trophies">${S.trophies.slice().reverse().map(t => `<div class="trophy r${t.rank}"><img src="assets/expo/trophy${t.rank}.webp" alt=""><b>${t.rank}位</b><small>${esc(t.name)} ・ ${esc(t.date)}</small></div>`).join('')}</div>` : ''}`;
    } else if (tab === 'goods') {
      const th = L3.CAGE_THEMES[E.theme], has = cageOwn()[E.theme];
      body = `<h3 class="h3">ショー限定のケース</h3>
        <div class="item-grid">${itemCard('theme', E.theme, th, has ? '持っている' : String(th.price))}</div>
        <p class="muted small">ショーの会場でしか買えない見た目です。買ったあとは「もようがえ」からいつでも使えます。</p>
        <h3 class="h3">ショー限定の家具</h3>
        <div class="item-grid">${Object.entries(L3.DECOR).filter(([, d]) => d.expo === (E.theme === 'expoNight' ? 'night' : 'gold')).map(([t, d]) => itemCard('decor', t, d, String(d.price))).join('')}</div>
        <h3 class="h3">ごはんのまとめ買い <small class="muted">${bulkDiscount}%おトク</small></h3>
        <div class="list">${Object.entries(FOODS).map(([k, F]) => {
          const price = bulkPrice(F);
          if (isCricket(k)) return `<button class="row" data-action="expoBulk" data-kind="${k}">
            <span class="row-art">${A.food(k)}</span>
            <span class="row-main"><b>${F.name}</b><small>${F.pack * BULK}匹で${price}コイン ・ いま${S.food[k] || 0}匹</small></span>
            <span class="row-side">数をえらぶ ›</span></button>`;
          return `<button class="row" data-action="expoBulk" data-kind="${k}" ${S.coins < price ? 'disabled' : ''}>
            <span class="row-art">${A.food(k)}</span>
            <span class="row-main"><b>${F.name} ${F.pack * BULK}${F.unit || '匹'}</b><small>いつもは ${F.price * BULK} コイン ・ いま ${S.food[k] || 0}${F.unit || '匹'}</small></span>
            <span class="row-side price">${price}</span></button>`;
        }).join('')}
          <button class="row" data-action="expoBulk" data-kind="calc" ${S.coins < bulkPrice(CALC) ? 'disabled' : ''}>
            <span class="row-main"><b>カルシウムパウダー ${CALC.pack * BULK}回分</b><small>いつもは ${CALC.price * BULK} コイン ・ いま ${S.calc || 0}回分</small></span>
            <span class="row-side price">${bulkPrice(CALC)}</span></button></div>
        <h3 class="h3">家具 10種類が半額</h3>
        <div class="item-grid">${E.decor.map(t => itemCard('decor', t, L3.DECOR[t], String(expoDecorPrice(t)))).join('')}</div>`;
    } else {
      body = `<div class="card guide"><h3 class="h3">ブリーダーさんの飼育セミナー</h3>
          <p>本物のレオパの飼い方クイズです。3問出題、1問正解ごとに5コイン。セミナーは1回のショーで1度だけ。</p>
          ${E.seminar ? '<p class="notice">今週のセミナーは受講しました。また来週！</p>' : '<button class="act primary" data-action="seminarStart">セミナーを受ける</button>'}
        </div>`;
    }
    setHTML($('#view-expo'), `
      <div class="expo-head"><button class="act ghost sm" data-action="expoLeave">← 会場を出る</button></div>
      <div class="expo-hero"><span class="expo-tag">本日開催 ${EXPO_OPEN}:00〜${EXPO_CLOSE}:00</span><b>レプタイルズショー</b><small>レオパ好きが集まる、週に1度のお祭り</small></div>
      ${tabs}${body}`);
    if (tab === 'goods') fillThumbs();
  }
  Object.assign(ACTIONS, {
    expoEnter(t) {
      const now = Date.now(), info = expoInfo(now), E = expoState(now);
      const kind = t.dataset.kind;
      if (!info?.open || !E || (kind && info.key !== t.dataset.day)) {
        toast(`レプタイルズショーは日曜日の${EXPO_OPEN}:00〜${EXPO_CLOSE}:00です`); return;
      }
      if (E.ticket) { enterExpo(kind); return; }
      openSheet(`<p class="eyebrow">レプタイルズショー</p>
        <div class="expo-ticket"><img src="assets/expo/ticket.webp" alt=""><div><b>入場チケット</b><span>${EXPO_TICKET} コイン</span><small>${EXPO_OPEN}:00〜${EXPO_CLOSE}:00</small></div></div>
        <p>今日いちにち、何度でも出入りできます。</p>
        ${kind ? `<p class="small">入場後に${FOODS[kind].name}の数量と金額を確認できます。ここで買うのはチケットだけです。</p>` : ''}
        <div class="actions"><button class="act" data-action="${kind ? 'sitterMenu' : 'closeSheet'}">やめる</button>
        <button class="act primary" data-action="expoTicket" data-kind="${kind || ''}" data-day="${info.key}" ${S.coins < EXPO_TICKET ? 'disabled' : ''}>チケットを買う</button></div>`);
    },
    expoTicket(t) {
      if (!t.isConnected || t.disabled) return;
      const now = Date.now(), info = expoInfo(now), E = expoState(now);
      if (!info?.open || info.key !== t.dataset.day || !E) { closeSheet(); toast('ショーは終わりました'); return; }
      if (E.ticket) { enterExpo(t.dataset.kind); return; }
      if (S.coins < EXPO_TICKET) { toast('コインが足りません'); return; }
      if (isCricket(t.dataset.kind)) {
        settleSitter();
        if (!sitterFoodEstimate(24).short[t.dataset.kind]) {
          sitterMenu(); toast('在庫で足りそうです'); return;
        }
      }
      S.coins -= EXPO_TICKET; E.ticket = true;
      sfx('buy'); save();
      enterExpo(t.dataset.kind);
      if (!t.dataset.kind) toast('ようこそ、レプタイルズショーへ！');
    },
    expoLeave() { switchView('case'); },
    expoTab(t) { S.expoTab = t.dataset.tab; renderView(); window.scrollTo(0, 0); },
    expoBooth() {
      const now = Date.now(), info = expoInfo(now), E = expoState(now);
      if (!info || info.over || !E) { toast('ブースを決められるのは、金曜日から日曜日のショーが終わるまでです'); return; }
      needLicense(() => {
        const on = new Set(E.booth.filter(b => !b.result).map(b => b.id));
        openSheet(`<p class="eyebrow">わたしのブース（${on.size} / ${BOOTH_MAX}匹）</p><h3 class="sheet-title">ショーに出す子をえらぶ</h3>
          <p class="muted small">出した子は、ショーのあいだに売れると新しいおうちへ旅立ちます。売れなかったら帰ってきます。</p>
          <div class="list" id="boothList"></div>
          <button class="act" data-action="closeSheet">とじる</button>`);
        fillList($('#boothList'), S.geckos, g => {
            const why = boothBlock(g);
            return `<button class="row${on.has(g.id) ? ' on' : ''}" data-action="boothToggle" data-id="${g.id}" ${why ? 'disabled' : ''}>
              <span class="row-art">${A.swatch(g)}</span>
              <span class="row-main"><b>${esc(g.name)} ${sexMark(g)}</b><small>${esc(nameOf(g))}${why ? ' ・ ' + why : ` ・ 売れたら 約${boothValue(g)}コイン`}</small></span>
              <span class="row-side">${on.has(g.id) ? '<span class="pill good">出す</span>' : ''}</span></button>`;
          });
      });
    },
    boothToggle(t) {
      const E = expoState(Date.now()); if (!E) return;
      const g = S.geckos.find(x => x.id === t.dataset.id); if (!g) return;
      const i = E.booth.findIndex(b => b.id === g.id && !b.result);
      if (i >= 0) { E.booth.splice(i, 1); save(); ACTIONS.expoBooth(); return; }
      if (boothBlock(g)) return;
      if (E.booth.filter(b => !b.result).length >= BOOTH_MAX) { toast(`ブースに出せるのは${BOOTH_MAX}匹までです`); return; }
      if (S.geckos.length - E.booth.filter(b => !b.result).length <= 1) { toast('さいごの1匹は出せません'); return; }
      // 売れたらおわかれになるので、先に確認する
      ACTIONS.farewell(g, 'ショーのお客さん', boothValue(g), `data-action="boothAdd" data-id="${g.id}"`);
      const note = document.querySelector('#sheetBody .notice');
      if (note) note.textContent = `ブースに出すと、ショーで売れたときに${g.name}は新しいおうちへ旅立ちます。売れなかったら帰ってきます。出しますか？`;
      const b = document.querySelector('#sheetBody [data-action="boothAdd"]'); if (b) b.textContent = 'ブースに出す';
    },
    boothAdd(t) {
      const now = Date.now(), E = expoState(now);
      const g = S.geckos.find(x => x.id === t.dataset.id);
      if (!E || expoInfo(now).over || !S.license || !g || boothBlock(g)) return;
      const pending = E.booth.filter(b => !b.result);
      if (pending.some(b => b.id === g.id) || pending.length >= BOOTH_MAX || S.geckos.length <= pending.length + 1) return;
      E.booth.push({ id: g.id });
      save(); toast('ブースに出しました'); ACTIONS.expoBooth();
    },
    licenseStart() { startQuiz('license', LQ_N); },
    licenseView() { licenseSheet(''); },
    licenseName() {
      const v = (document.getElementById('licName') || {}).value;
      S.owner = String(v || '').trim().slice(0, 12) || 'かいぬしさん';
      save(); licenseSheet('');
      toast('ライセンス証に名前を書きました');
    },
    seminarStart() {
      const E = expoState(Date.now());
      if (!E || E.seminar) return;
      startQuiz('seminar', 3);
    },
    quizAns(t) {
      if (!quiz) return;
      const q = quiz.qs[quiz.i], k = Number(t.dataset.k), ok = k === q.ans;
      if (ok) quiz.ok++;
      sfx(ok ? 'coin' : 'tap');
      toast(ok ? '正解！' : `ざんねん。正解は「${q.opts[q.ans]}」`);
      quiz.i++;
      if (quiz.i < quiz.qs.length) { quizSheet(); return; }
      const Q = quiz; quiz = null;
      if (Q.kind === 'license') {
        if (Q.ok >= LQ_PASS) {
          const first = !S.license;
          if (first) S.license = Date.now();
          licenseSheet(`<h3 class="sheet-title">合格！ ${first ? 'ライセンスをもらいました' : 'さすがです'}</h3><p>${Q.ok} / ${Q.qs.length} 問正解。${first ? 'これで、里親に出す・ブリーダー依頼・ショーのブースが使えます。' : ''}</p>`);
          sfx('hatch');
        } else openSheet(`<p class="eyebrow">販売ライセンス</p><h3 class="sheet-title">${Q.ok} / ${Q.qs.length} 問正解。あと少し！</h3><p>${LQ_PASS}問以上の正解で合格です。${S.license ? '（ライセンスはもう持っているので、練習としていつでも挑戦できます）' : ''}図鑑の「実績」にある「おぼえた飼育のポイント」を読んで、また挑戦しよう。</p><div class="actions"><button class="act" data-action="closeSheet">とじる</button><button class="act primary" data-action="licenseStart">もう一度挑戦</button></div>`);
      } else {
        const E = expoState(Date.now()); if (E) E.seminar = true;
        const coins = Q.ok * 5; S.coins += coins;
        openSheet(`<p class="eyebrow">飼育セミナー</p><h3 class="sheet-title">${Q.ok} / ${Q.qs.length} 問正解</h3><p>${coins ? `<b>${coins} コイン</b>もらいました！` : 'また来週、挑戦しよう'}</p><button class="act primary" data-action="closeSheet">とじる</button>`);
      }
      save(); renderView();
    },
    cricketForecast() {
      const buy = $('[data-action=expoCricketBuy]');
      if (!validCricketOrder(buy)) return;
      settleSitter();
      refreshShortage(buy.dataset.kind, true);
      updateCricketOrder();
    },
    expoCricketBuy(t) {
      if (!t.isConnected || t.disabled || !isCricket(t.dataset.kind)) return;
      if (!validCricketOrder(t)) return;
      settleSitter();
      const count = updateCricketOrder();
      if (!count) return;
      const input = $('#cricketCount');
      if (input.fromForecast && refreshShortage(t.dataset.kind, false) !== count) {
        input.value = ''; input.fromForecast = false; updateCricketOrder();
        $('#cricketQuote').textContent = '不足分が変わりました。数量をもう一度確認してください。';
        return;
      }
      closeSheet();
      buyExpoFood(t.dataset.kind, count);
    },
    expoBulk(t) {
      const k = t.dataset.kind;
      if (isCricket(k)) { cricketOrder(k); return; }
      if (k === 'calc') {
        const price = bulkPrice(CALC);
        if (S.coins < price) { toast('コインが足りません'); return; }
        S.coins -= price; S.calc = (S.calc || 0) + CALC.pack * BULK; S.dust = true;
        sfx('buy'); toast(`カルシウムパウダーを${CALC.pack * BULK}回分まとめ買いしました`);
        renderView(); save();
        return;
      }
      buyExpoFood(k, FOODS[k].pack * BULK);
    },
  });

  S = load();
  if (recoveryMode) {
    // 破損時は新規ゲームを作らない。確認した控えの復元だけを受け付ける。
    backupSheet();
    return;
  }
  window.__leopaState = () => S; // 動作確認用
  // なくなった家具（コルクバーク）は代金をお返しする。シェルターが岩からテラコッタに変わったので1つプレゼント
  if (S && !S.decorV3) {
    S.decorV3 = true;
    let back = 0;
    for (const g of S.geckos) if (g.decor) { const n = g.decor.length; g.decor = g.decor.filter(d => L3.DECOR[d.t]); back += (n - g.decor.length) * 25; }
    for (const t of Object.keys(S.decorInv || {})) if (!L3.DECOR[t]) { back += (S.decorInv[t] || 0) * 25; delete S.decorInv[t]; }
    if (back) S.coins += back;
    if (S.geckos.length) S.decorInv.wet = (S.decorInv.wet || 0) + 1;
    S._decorNote = back;
  }
  window.__leopaTank = () => tank;
  if (!S) freshState();
  if (S.clinicApology && !S.clinicApology.announced) {
    const apology = S.clinicApology;
    apology.announced = true;
    // 受診や画面操作より先に配布済みを保存し、再起動で重複して配らない。
    saveNow();
    if (apology.coins > 0) setTimeout(() => toast(`病院の不具合のお詫びとして、過去の受診${apology.visits}回分の${apology.coins}コインをお届けしました。今回限りのお詫びです。`), 1500);
  }
  const awayFrom = S.lastTick;
  initTank();
  // 3D モデルが読みこめたら、レオパを差しかえる
  const hideLoading = () => { const el = $('#tankLoading'); if (el) el.classList.add('done'); };
  if (L3.supported && L3.loadModel) L3.loadModel('assets/gecko.glb').then(ok => { hideLoading(); if (ok) { dexHTML = ''; renderView(); } });
  else hideLoading();
  if (L3.supported && L3.loadKit) L3.loadKit('assets/decor-kit.bin').then(ok => { if (!ok) return; if (tank && tank.refreshDecor) tank.refreshDecor(); dexHTML = ''; const v = $('#view-shop'); if (v) v._html = ''; renderView(); });
  tick();
  awaySummary(awayFrom, Date.now());
  if (S._decorNote != null) { const b = S._decorNote; delete S._decorNote; if (S.geckos.length) setTimeout(() => toast(`家具が新しくなりました！ウェットシェルターを1つプレゼント${b ? `（コルクバークは${b}コインでお返ししました）` : ''}`), 1500); }
  setTimeout(() => { if (!S.welcomed || !S.geckos.length) return; const list = checkCelebrations(); if (list.length) celebrate(list); }, 2500);
  switchView('case');
  setInterval(() => {
    if (saveLocked) return;
    if (!document.hidden) tick();
    else if (S.notify && canNotify() && Notification.permission === 'granted') {
      // 裏にいる間は通知に必要な時間経過だけ進める。画面描画・音楽・通常保存は休止。
      const now = Date.now();
      simulate(now); expoTick(now); checkNotify(now);
    }
  }, 5000);
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      hiddenAt = Date.now();
      if (sitterActive(hiddenAt)) {
        settleSitter();
        if (tank?.pendingFoods?.().length) flushFoods();
      }
      saveNow();
      savedOnHide = !saveFailShown;
    } else if (!saveLocked) {
      savedOnHide = false;
      tick();
      if (hiddenAt) awaySummary(hiddenAt, Date.now());
      hiddenAt = 0;
    }
  });
  if (!S.welcomed) { if (!S.geckos.length && !(S.starters && S.starters.length)) S.starters = makeStarters(); if (S.geckos.length && S.starters && S.starters.length) starterList(); else firstRun(); }

  if (!window.LEOPA_MODEL_B64 && 'serviceWorker' in navigator && /^(https:|http:\/\/localhost)/.test(location.href)) {
    navigator.serviceWorker.register('sw.js').catch(() => { /* プレビュー環境などでは使えない */ });
  }
})();

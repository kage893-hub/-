/* わが家の展示室。保存するのは選んだカードだけ。週替わりのお題に期限や報酬はない。 */
(function (root) {
  'use strict';
  const L3 = root.Leopa3D, A = root.LeopaArt;
  const topics = [
    { key: 'line', label: '親子三代', hint: '祖父母から孫へ、受け継いだ色と模様', color: '#365951', paper: '#dceadf', motto: '小さないのちが、三代つながりました。' },
    { key: 'home', label: '自慢のケース', hint: 'お気に入りの場所を一枚に', color: '#76412d', paper: '#f5ddba', motto: 'ここが、わが家のお気に入り。' },
    { key: 'first', label: '最初に迎えた子', hint: 'いっしょに暮らしはじめた日から', color: '#445071', paper: '#e3e5f2', motto: 'この子から、わが家の物語が始まりました。' }
  ];
  const topicOf = key => topics.find(t => t.key === key);
  const K = text => root.LKids?.on ? root.LKids.conv(text) : text;
  const day = t => {
    const d = new Date(t);
    return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('.');
  };
  function weekly(d = new Date()) {
    // 現地の日曜日を基準にし、夏時間がある地域でも7日ごとに切り替える。
    const sunday = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate() - d.getDay());
    const week = Math.floor((sunday - Date.UTC(2023, 0, 1)) / 604800000);
    return topics[(week % topics.length + topics.length) % topics.length];
  }

  function subjects(state, focus, canShow) {
    const all = root.LeopaFamily.sync(state);
    const known = Object.values(all).filter(g => canShow(g) && Number.isFinite(g.growth));
    const byId = new Map(known.map(g => [g.id, g]));
    const live = new Map(state.geckos.map(g => [g.id, g]));
    const line = [], home = [];
    let first = null;
    for (const g of known) {
      const pet = live.get(g.id);
      if (pet) home.push({ members: [g], pet });
      // 昔のセーブで旅立った子は、お迎えを記したアルバムから日を引く。
      // 並べ替え後のケース順や推定誕生日からは判定しない。
      if (!g.hatched) {
        const arrival = state.albums?.[g.id]?.entries.find(e => e.text?.includes('おむかえした'));
        const at = pet?.adopted || pet?.born || arrival?.t;
        if (Number.isFinite(at) && at > 0 && (!first || at < first.arrival ||
          (at === first.arrival && g.id.localeCompare(first.members[0].id, 'ja', { numeric: true }) < 0))) {
          first = { members: [g], pet, arrival: at };
        }
      }
      for (const parentId of new Set([g.parents?.mom, g.parents?.dad])) {
        const parent = byId.get(parentId);
        if (!parent || parent.id === g.id) continue;
        for (const grandId of new Set([parent.parents?.mom, parent.parents?.dad])) {
          const grand = byId.get(grandId);
          if (!grand || grand.id === parent.id || grand.id === g.id) continue;
          line.push({ members: [grand, parent, g] });
        }
      }
    }
    const preferred = row => row.members.some(g => g.id === focus);
    const ordered = rows => rows.filter(preferred).concat(rows.filter(r => !preferred(r)));
    return { line: ordered(line), home: ordered(home), first: first ? [first] : [] };
  }

  const W = 1080, H = 1350, cream = '#fffaf0', gold = '#edc171', ink = '#302e28';
  function paper() {
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    return canvas.getContext('2d');
  }
  function text(x, str, left, y, size, color, width, align = 'left', weight = 700) {
    x.fillStyle = color; x.textAlign = align; x.textBaseline = 'middle';
    x.font = `${weight} ${size}px "Zen Maru Gothic","Hiragino Maru Gothic ProN","Noto Sans JP",sans-serif`;
    x.fillText(str, left, y, width);
  }
  function round(x, l, t, w, h, r, color) {
    x.beginPath();
    if (x.roundRect) x.roundRect(l, t, w, h, r);
    else x.rect(l, t, w, h);
    if (color) { x.fillStyle = color; x.fill(); }
  }
  function disc(x, cx, cy, radius, color) {
    x.beginPath(); x.arc(cx, cy, radius, 0, Math.PI * 2); x.fillStyle = color; x.fill();
  }
  function sprig(x, cx, cy, scale, color) {
    x.save(); x.translate(cx, cy); x.scale(scale, Math.abs(scale));
    x.strokeStyle = color; x.lineWidth = 4; x.fillStyle = color;
    x.beginPath(); x.moveTo(0, 0); x.quadraticCurveTo(52, -52, 146, -90); x.stroke();
    for (let i = 0; i < 5; i++) {
      x.beginPath(); x.ellipse(28 + i * 24, -23 - i * 14 + (i % 2 ? 15 : -16), 24, 9, i % 2 ? -0.06 : -1.3, 0, Math.PI * 2); x.fill();
    }
    disc(x, 155, -94, 9, color); x.restore();
  }
  function label(x, str, l, y, color) {
    const w = 54 + Math.max(3, Array.from(K(str)).length) * 29;
    round(x, l, y - 25, w, 50, 25, color);
    text(x, K(str), l + w / 2, y - 1, 29, cream, w - 24, 'center');
  }
  function frame(topic, at) {
    const x = paper();
    const bg = x.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, topic.color); bg.addColorStop(1, A.mix(topic.color, '#1f191b', 0.35));
    x.fillStyle = bg; x.fillRect(0, 0, W, H);
    round(x, 25, 25, W - 50, H - 50, 46); x.strokeStyle = '#ffefba88'; x.lineWidth = 2; x.stroke();
    sprig(x, 828, 208, 1, '#fff2ca39');
    for (const [i, j, r] of [[942,164,9],[990,161,14],[978,193,7],[808,116,10],[847,90,5]]) disc(x,i,j,r,'#ffdfa480');
    text(x, K('わが家の展示室'), 74, 78, 32, gold, 550);
    text(x, day(at), 1006, 76, 30, cream, 320, 'right');
    text(x, K(topic.label), 68, 164, 74, cream, 748);
    round(x, 50, 232, 980, 990, 40, cream);
    x.setLineDash([8, 9]); x.strokeStyle = '#c7b79f'; x.lineWidth = 2;
    x.beginPath(); x.moveTo(94, 1055); x.lineTo(986, 1055); x.stroke(); x.setLineDash([]);
    text(x, '“', 84, 1135, 90, '#b69965', 70);
    text(x, '”', 992, 1182, 90, '#b69965', 70, 'right');
    text(x, K('レオパといっしょ'), 540, 1272, 33, cream, 640, 'center');
    for (const sign of [-1,1]) for (let i = 0; i < 3; i++) disc(x, 540 + sign * (188 + i * 27), 1275, 8 - i * 2, gold);
    return x;
  }
  function image(src) {
    return new Promise((resolve, reject) => {
      if (!src) return reject(Error('画像なし'));
      const im = new Image();
      im.onload = () => resolve(im); im.onerror = () => reject(Error('画像を開けません'));
      im.src = src;
    });
  }
  function cover(x, im, l, t, w, h, fraction = 1) {
    const sw = im.width, sh = im.height * fraction, z = Math.max(w / sw, h / sh);
    x.drawImage(im, (sw - w / z) / 2, (sh - h / z) / 2, w / z, h / z, l, t, w, h);
  }
  // 2Dでは同じ遺伝情報のイラストを使う。撮影用に本物のケースや成長度は変更しない。
  async function drawPet(x, api, g, l, t, w, h, horizontal) {
    const look = { ...api.lookOf(g), shed: false, gravid: false };
    let im;
    if (L3.supported) {
      try {
        const url = L3.photo(look, horizontal ? { side: true } : { compare: true });
        if (url) im = await image(url);
      } catch (e) { /* 3Dが使えないときはイラスト */ }
    }
    x.save();
    round(x, l, t, w, h, 20); x.clip();
    x.translate(l + w / 2, t + h / 2);
    if (im) {
      const z = horizontal ? Math.min(w * 1.04, h * 2.6) : Math.min(w * 1.15, h * 1.04);
      x.drawImage(im, z * (horizontal ? -0.445 : -0.5), z * (horizontal ? -0.515 : -0.5), z, z);
    } else {
      const svg = A.gecko(look, look).replace('<svg ', '<svg width="480" height="960" ');
      im = await image('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg));
      if (horizontal) x.rotate(-Math.PI / 2);
      const z = horizontal ? Math.min(w, h * 2.3) : Math.min(w * 2, h);
      x.drawImage(im, -z / 4, -z / 2, z / 2, z);
    }
    x.restore();
  }

  async function paint(api, topic, row, at, source, active) {
    const x = frame(topic, at), [g] = row.members;
    const base = topic.paper, color = topic.color;
    // カメラの古い写真は下端に名前の焼き込みがある。文字がある部分を元から使わない。
    const album = source && await image(api.getPhoto(source));
    if (!active()) return;
    if (topic.key === 'line') {
      const roles = [g.sex === 'M' ? '祖父' : '祖母', row.members[1].sex === 'M' ? '父' : '母', 'この子'];
      for (const [i, member] of row.members.entries()) {
        // 続けて3体を描画しているときも、別のお題へ移れたらそこで止める。
        await new Promise(resolve => requestAnimationFrame(resolve));
        if (!active()) return;
        const y = 263 + i * 262;
        round(x, 80, y, 458, 231, 32, i === 1 ? '#f5e4c1' : base);
        sprig(x, 513, y + 218, -0.62, '#95896642');
        await drawPet(x, api, member, 83, y, 452, 231, true);
        if (i < 2) {
          disc(x, 308, y + 246, 23, color);
          x.beginPath(); x.moveTo(298, y + 242); x.lineTo(308, y + 252); x.lineTo(318, y + 242);
          x.strokeStyle = cream; x.lineWidth = 4; x.stroke();
        }
        label(x, roles[i], 570, y + 39, color);
        text(x, K(api.nameOf(member)), 573, y + 189, 32, color, 417);
      }
    } else {
      const first = topic.key === 'first';
      let description = api.nameOf(g), detail = '';
      const tank = !first && !album ? api.snapshot(g.id) : null;
      round(x, 78, 260, 924, 554, 32, base); x.save(); x.clip();
      if (album || tank) {
        const photo = album || await image(tank);
        cover(x, photo, 78, 260, 924, 554, album ? 0.79 : 1);
        detail = album ? 'アルバムの写真' : 'ケースの写真';
      } else if (first) {
        const hasStart = Number.isFinite(g.growth0);
        if (hasStart) {
          const start = { ...g, growth: g.growth0 };
          if (start.secretMorph === root.LeopaGenetics.YOKOZUNA.id && api.stageOf(start) !== 'adult') start.secretMorph = null;
          round(x, 78, 260, 462, 554, 0, '#f5e6ce');
          await drawPet(x, api, start, 82, 271, 446, 444, false);
          label(x, 'お迎えの頃', 115, 747, color);
        }
        await drawPet(x, api, g, hasStart ? 552 : 312, 271, 446, 444, false);
        label(x, row.pet ? '今の姿' : '最後の記録', hasStart ? 588 : 392, 747, color);
      } else {
        const theme = L3.CAGE_THEMES[row.pet.cage?.theme] || L3.CAGE_THEMES.glass;
        const bg = theme.backImg || theme.floorImg;
        if (bg) {
          const scene = await image(bg).catch(() => null);
          if (scene) cover(x, scene, 78, 260, 924, 554);
        }
        round(x, 112, 374, 856, 354, 170, '#fff9ebcf');
        await drawPet(x, api, g, 124, 374, 832, 354, true);
        detail = 'ケースのイメージ';
      }
      x.restore();
      if (detail) label(x, detail, 102, 311, color);
      if (first) description = day(row.arrival) + ' お迎え　' + description;
      else if (album) description = day(source.t) + '　' + description;
      else description = (L3.CAGE_THEMES[row.pet.cage?.theme] || L3.CAGE_THEMES.glass).name + '　' + description;
      text(x, K(description), 540, 975, 35, color, 888, 'center');
    }
    return x.canvas;
  }

  function compose(background, record, hidden) {
    const x = paper(), topic = topicOf(record.topic);
    x.drawImage(background, 0, 0);
    const names = hidden ? [] : record.names;
    if (record.topic === 'line') {
      for (let i = 0; i < 3; i++) text(x, names[i] || K((i + 1) + '代目'), 572, 382 + i * 262, 56, ink, 418);
    } else text(x, names[0] || K('わが家のレオパ'), 540, 884, 64, ink, 894, 'center');
    const note = (!hidden && record.note) || K(topic.motto);
    const parts = Array.from(note);
    if (parts.length > 22) {
      const half = Math.ceil(parts.length / 2);
      text(x, parts.slice(0,half).join(''), 540, 1105, 38, ink, 795, 'center');
      text(x, parts.slice(half).join(''), 540, 1164, 38, ink, 795, 'center');
    } else text(x, note, 540, 1135, 40, ink, 800, 'center');
    return x.canvas.toDataURL('image/jpeg', 0.93);
  }

  function open(el, api) {
    const {state, esc, toast} = api;
    const sets = subjects(state, api.focus, api.canShow);
    const $ = selector => el.querySelector(selector);
    const close = '<button type="button" class="act ghost wide" data-gal="close">とじる</button>';
    const back = '<button class="act ghost wide" data-gal="menu">展示室に戻る</button>';
    const current = weekly();
    let shelfPage = 0, ticket = 0, draft, saved, background, file, busy = false;
    function show(html) {
      ticket++;
      el.innerHTML = html;
      el.parentNode.scrollTop = 0;
      $('button')?.focus({ preventScroll: true });
    }
    const nameLine = members => members.map(g => esc(g.name)).join(' → ');
    function menu() {
      file = background = draft = saved = null;
      const options = [current, ...topics.filter(t => t !== current)];
      show(`<h3 class="sheet-title">わが家の展示室</h3>
        <p class="muted small">日曜日にお題がかわります。どのお題もいつでも作れます。</p>
        <div class="gal-topics">${options.map((t, i) => {
          const sample = sets[t.key][0]?.members[0] || sets.home[0]?.members[0];
          return `<button class="gal-topic gal-${t.key}" data-topic="${t.key}" data-gal="start">
            <span>${!i ? '<small>今週のお題</small>' : ''}<b>${t.label}</b>${t.hint}</span>
            <span class="gal-sketch" aria-hidden="true">${sample ? A.gecko(sample,{stage:api.stageOf(sample)}) : ''}</span>
          </button>`;
        }).join('')}</div>
        <div class="gal-heading"><h4 class="h3">展示したカード</h4><small>${state.exhibits.length}枚</small></div>
        <div class="gal-shelf"></div>${close}`);
      shelf();
    }
    function shelf() {
      const cards = state.exhibits, start = shelfPage * 4;
      $('.gal-shelf').innerHTML = cards.length ? `<div class="gal-grid">${cards.slice(start,start+4).map((c,i) =>
        `<button data-gal="view" data-index="${start+i}"><img alt=""><span>${topicOf(c.topic).label}<small>${day(c.at)}</small></span></button>`
      ).join('')}</div>${pager(start,4,cards.length)}` : '<p class="muted small">「展示する」を押すと、ここに残せます。</p>';
      for (const button of el.querySelectorAll('[data-gal=view]')) {
        const url = api.getPhoto(cards[button.dataset.index]);
        if (url) button.firstElementChild.src = url;
      }
    }
    function pager(start, size, count) {
      return count > size ? `<div class="gal-pager">
        <button class="chip" data-gal="prev" ${start ? '' : 'disabled'}>前へ</button>
        <span>${start+1}〜${Math.min(count,start+size)} / ${count}</span>
        <button class="chip" data-gal="next" ${start+size >= count ? 'disabled' : ''}>次へ</button>
        </div>` : '';
    }
    function start(key) {
      const rows = sets[key], t = topicOf(key);
      if (!rows.length) {
        const msg = key === 'line' ? '祖父母・親・子の姿が家系図にそろうと作れます。旅立った子も記録があれば選べます。' :
          key === 'first' ? 'お迎え日と姿の記録がある子がいません。' : '今いる子をお迎えしてから作れます。';
        show(`<h3 class="sheet-title">${t.label}</h3><p>${msg}</p>${back}`);
        return;
      }
      draft = {topic:key, at:Date.now(), index:0, note:'', hide:false, source:0};
      editor();
    }
    let page, hits;
    function choose() {
      const line = draft.topic === 'line';
      show(`<h3 class="sheet-title">${line ? '三代を選ぶ' : 'ケースを選ぶ'}</h3>
        <input id="galSearch" type="search" aria-label="名前で探す" placeholder="${K('名前で探す')}" autocomplete="off">
        <div class="gal-rows"></div><button class="act ghost" data-gal="edit">カードに戻る</button>`);
      $('#galSearch').oninput = () => {
        const norm = root.LeopaActivities.nameIdentity, q = norm($('#galSearch').value);
        page = 0;
        hits = sets[draft.topic].map((r,i) => r.members.some(g => norm(g.name).includes(q)) ? i : -1).filter(i => i >= 0);
        list();
      };
      $('#galSearch').oninput();
    }
    function list() {
      const start = page * 6;
      $('.gal-rows').innerHTML = hits.slice(start,start+6).map(i => {
        const row = sets[draft.topic][i], members = row.members, last = members.at(-1);
        const sub = row.pet ? (L3.CAGE_THEMES[row.pet.cage?.theme] || L3.CAGE_THEMES.glass).name : members.map(g => api.nameOf(g)).join(' → ');
        return `<button class="row" data-gal="select" data-index="${i}" aria-pressed="${i===draft.index}">
          ${A.swatch(last)}<span><b>${nameLine(members)}</b><small>${esc(sub)}　#${i+1}</small></span></button>`;
      }).join('') + (hits.length ? pager(start,6,hits.length) : '<p>見つかりませんでした</p>');
    }
    const privacy = `<label class="gal-hide"><input type="checkbox" id="galHide">名前とひと言を隠す</label>`;
    const preview = `<div class="gal-preview" aria-live="polite"><p>カードを作っています…</p></div>`;
    const transfers = `<div class="gal-export"><button class="act" data-gal="download">ダウンロード</button>
      <button class="act" data-gal="share">共有する</button></div>`;
    function editor() {
      const {topic, index} = draft, row = sets[topic][index], g = row.members[0];
      const photos = topic === 'line' ? [] : (state.albums?.[g.id]?.entries || []).filter(e => e.img || e.pid).reverse();
      const sourceOptions = photos.length ? `<label class="gal-photo">写真<select id="galPhoto">
        <option value="0">${K(topic === 'home' ? '今のケース' : 'お迎えからの姿')}</option>
        ${photos.map((entry, i) => `<option value="${i+1}">${K('アルバム')} ${i+1}　${day(entry.t)}</option>`).join('')}
        </select></label>` : '';
      show(`<div class="gal-heading"><h3 class="sheet-title">${topicOf(topic).label}</h3>
        <button class="chip" data-gal="menu">お題を選ぶ</button></div>
        ${sets[topic].length > 1 ? `<button class="gal-choice" data-gal="choose"><span>${nameLine(row.members)}</span><b>選び直す ›</b></button>` : ''}
        ${sourceOptions}${preview}
        <label class="gal-caption">ひと言 <small>（40文字まで）</small>
          <input id="galNote" type="text" maxlength="40" autocomplete="off" placeholder="${K(topicOf(topic).motto)}"></label>
        ${privacy}<button class="act primary wide" data-gal="save">展示する</button>
        ${transfers}
        <p class="muted small">展示はこのゲームの中だけに残ります。アルバムの写真枠は使いません。</p>
        ${back}`);
      if ($('#galPhoto')) {
        $('#galPhoto').value = draft.source;
        $('#galPhoto').onchange = ev => { draft.source = Number(ev.target.value); refresh(); };
      }
      $('#galNote').value = draft.note;
      $('#galNote').oninput = ev => { draft.note = ev.target.value; update(); };
      $('#galHide').checked = draft.hide;
      $('#galHide').onchange = ev => { draft.hide = ev.target.checked; update(); };
      async function refresh() {
        const id = ++ticket;
        file = background = null;
        update();
        $('.gal-preview').innerHTML = '<p>カードを作っています…</p>';
        try {
          const active = () => el.isConnected && id === ticket;
          const canvas = await paint(api, topicOf(topic), row, draft.at, photos[draft.source - 1], active);
          if (!el.isConnected || id !== ticket) return;
          background = canvas;
          update();
        } catch (e) {
          if (el.isConnected && id === ticket) {
            background = null;
            update();
            $('.gal-preview').innerHTML = '<p>写真を読み込めませんでした。ほかの写真を選んでね。</p>';
          }
        }
      }
      refresh();
    }
    async function view(index) {
      draft = file = background = null;
      saved = state.exhibits[index];
      show(`<div class="gal-heading"><h3 class="sheet-title">${topicOf(saved.topic).label}</h3><span>${day(saved.at)}</span></div>
        ${preview}${saved.names.length ? privacy : '<p class="muted small">名前とひと言を隠して展示しました。</p>'}
        ${transfers}${back}<button class="act ghost" data-gal="remove">展示をやめる</button>`);
      const id = ticket;
      if ($('#galHide')) $('#galHide').onchange = update;
      update();
      try {
        const im = await image(api.getPhoto(saved));
        if (!el.isConnected || id !== ticket) return;
        background = im;
        update();
      } catch (e) {
        if (el.isConnected && id === ticket) $('.gal-preview').innerHTML = '<p>展示の写真を読み込めませんでした。</p>';
      }
    }
    function data() {
      if (saved) return saved;
      const {topic, at, index, note, hide} = draft;
      return {topic, at, names:hide ? [] : sets[topic][index].members.map(g => g.name), note:hide ? '' : note.trim()};
    }
    function update() {
      for (const btn of el.querySelectorAll('.gal-export button,[data-gal=save]')) btn.disabled = !background;
      if (draft) $('#galNote').disabled = draft.hide;
      if (!background) return;
      file = null;
      const record = data();
      const hidden = !record.names.length || $('#galHide')?.checked;
      const url = compose(background, record, hidden);
      const img = $('.gal-preview img') || document.createElement('img');
      img.alt = K(topicOf(record.topic).label + 'の展示カード');
      img.src = url;
      if (!img.isConnected) $('.gal-preview').replaceChildren(img);
      // 画像の準備はタップより前に終える。ファイル名に個体名は含めない。
      file = root.LeopaPhotoSave.createFile(url, 'leopa-' + record.topic + '-' + day(record.at) + '.jpg');
    }
    async function action(btn) {
      const act = btn.dataset.gal, index = Number(btn.dataset.index);
      if (busy || btn.disabled) return;
      if (act === 'close') return api.close();
      if (act === 'menu') return menu();
      if (act === 'start') return start(btn.dataset.topic);
      if (act === 'view') return view(index);
      if (act === 'choose') return choose();
      if (act === 'edit') return editor();
      if (act === 'select') { draft.index = index; draft.source = 0; return editor(); }
      if (act === 'prev' || act === 'next') {
        const delta = act === 'prev' ? -1 : 1;
        if ($('.gal-rows')) { page += delta; list(); }
        else { shelfPage += delta; shelf(); }
        return;
      }
      if (act === 'remove') {
        show(`<h3 class="sheet-title">展示をやめますか？</h3><p>このカードだけを消します。元の写真や家系図はそのままです。</p>
          <button class="act danger" data-gal="delete">このカードを消す</button>
          <button class="act" data-gal="view" data-index="${state.exhibits.indexOf(saved)}">やめる</button>`);
        return;
      }
      if (!file && act !== 'delete') return;
      busy = true;
      try {
        if (act === 'save') {
          if (await api.changeExhibit(data(), background.toDataURL('image/jpeg',0.9))) {
            shelfPage = 0;
            toast('展示室に飾りました');
            menu();
          }
        } else if (act === 'delete') {
          if (await api.changeExhibit(saved, null)) { shelfPage = 0; menu(); }
        } else if (act === 'share') {
          const status = await root.LeopaPhotoSave.share(file);
          if (['unavailable','failed'].includes(status)) toast('共有できませんでした。ダウンロードを使ってね');
        } else if (act === 'download') {
          root.LeopaPhotoSave.download(file);
          toast('ダウンロードを開始しました');
        }
      } catch (e) { toast('保存できませんでした。カードの画像を長押しできます'); }
      finally { busy = false; }
    }
    el.onclick = e => {
      const button = e.target.closest('[data-gal]');
      if (button && el.contains(button)) action(button);
    };
    menu();
  }

  root.LeopaGallery = { open, weekly, subjects };
})(window);

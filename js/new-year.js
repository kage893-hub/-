/* 2027年のお年玉とレオパみくじ。日付はゲーム内の倍速と切り離す。 */
(function (root) {
  'use strict';
  const start = Date.parse('2027-01-01T00:00:00+09:00');
  const lastDay = 11;
  const gifts = { kadomatsu: 'assets/img/kadomatsu.webp', kagamiMochi: 'assets/img/kagamiMochi.webp' };
  const bonuses = [300, 100, 150, 200, 250, 300, 500];
  const fortunes = [
    { name: '超大吉', rate: 1, coins: 1000, message: 'まぶしい初日の出！ 今年はきみの宝物がふえそう。' },
    { name: '大吉', rate: 9, coins: 300, message: 'すてきな出会いの予感。気になる子に会いに行こう。' },
    { name: '中吉', rate: 20, coins: 150, message: '小さな発見のある日。しっぽの模様を見てみよう。' },
    { name: '吉', rate: 30, coins: 100, message: 'お気に入りの場所でひと休み。のんびり過ごすといいことが。' },
    { name: '小吉', rate: 40, coins: 50, message: '今日の福は足元に。ちいさな指をじっくり見てみよう。' },
  ];
  function day(now) {
    const n = Math.floor((now - start) / 86400000) + 1;
    return n >= 1 && n <= lastDay ? n : 0;
  }

  // 通った順に記録する。日を飛ばした場合も、時計を戻した場合も同じ日を二度数えない。
  function normalize(record) {
    const logins = [], draws = {};
    for (const d of Array.isArray(record?.logins) ? record.logins : []) {
      if (logins.length === bonuses.length) break;
      if (Number.isInteger(d) && d >= 1 && d <= lastDay && !logins.includes(d)) logins.push(d);
    }
    for (let d = 1; d <= lastDay; d++) {
      const rank = record?.draws?.[d];
      if (Number.isInteger(rank) && fortunes[rank]) draws[d] = rank;
    }
    return { logins, draws };
  }
  function roll() {
    const ticket = Math.floor(Math.random() * 100);
    let end = 0;
    return fortunes.findIndex(f => ticket < (end += f.rate));
  }

  // 変更する項目だけをまとめて返す。保存できなかったときは元に戻せるよう、元の記録には触れない。
  function reward(state, d, draw) {
    if (!Number.isInteger(d) || d < 1 || d > lastDay || !state.welcomed) return null;
    const { logins, draws } = state.newYear27;
    if (draw) {
      if (draws[d] != null) return null;
      const rank = roll();
      return { newYear27: { logins, draws: { ...draws, [d]: rank } }, coins: state.coins + fortunes[rank].coins };
    }
    if (logins.length >= bonuses.length || logins.includes(d)) return null;
    const patch = { newYear27: { logins: [...logins, d], draws }, coins: state.coins + bonuses[logins.length] };
    if (!logins.length) {
      patch.cageOwn = { std: 1, glass: 1, ...state.cageOwn, newYear27: 1 };
      const inv = state.decorInv;
      patch.decorInv = { ...inv, kadomatsu: (inv.kadomatsu || 0) + 1, kagamiMochi: (inv.kagamiMochi || 0) + 1 };
    }
    return patch;
  }

  function entry(record, d) {
    if (!d) return '';
    const i = record.logins.indexOf(d), fortune = fortunes[record.draws[d]];
    const title = i >= 0 ? `お年玉 ${i + 1}日目　＋${bonuses[i]}コイン` : record.logins.length < bonuses.length ? 'お年玉を受け取る' : 'お年玉を全部受け取ったよ';
    const note = fortune ? `レオパみくじ　${fortune.name}` : 'レオパみくじを引く';
    return `<button class="ny-entry" data-action="newYearMenu">
      <span class="ny-flower" aria-hidden="true">✿</span>
      <span><b>${title}</b><small><span>${i === 0 ? '限定ケージと家具' : '新春福まつり'}</span>　<span>${note}</span></small></span>
      <span aria-hidden="true">›</span></button>`;
  }

  // おみくじ箱の奥からレオパが顔を出す。紙・頭・前足を別々に動かす。
  function mascot() {
    return `<svg viewBox="0 0 150 146" class="ny-mascot" aria-hidden="true">
      <defs>
        <linearGradient id="ny-box" x2="0" y2="1"><stop stop-color="#db4938"/><stop offset="1" stop-color="#982435"/></linearGradient>
        <linearGradient id="ny-skin" x2="0" y2="1"><stop stop-color="#ffdf76"/><stop offset=".68" stop-color="#ffac38"/><stop offset=".7" stop-color="#fff1ce"/></linearGradient>
      </defs>
      <ellipse cx="76" cy="136" rx="58" ry="6" fill="#a2492a" opacity=".14"/>
      <g fill="#e9ab37"><path d="M14 17q1 11 9 12q-8 1-9 12q-1-11-9-12q8-1 9-12M135 31q1 8 8 9q-7 1-8 9q-1-8-8-9q7-1 8-9"/><circle cx="124" cy="13" r="3"/></g>
      <g class="ny-box">
        <path d="M17 79L31 63H119L133 79L75 101Z" fill="#67252d" stroke="#dca448" stroke-width="4"/>
        <g class="ny-gecko" stroke="#683722" stroke-width="2.5" stroke-linejoin="round">
          <path d="M41 89L51 49H99L109 89" fill="#ffca51"/>
          <path fill="url(#ny-skin)" d="M25 45Q18 18 39 15Q47 14 53 18Q75 9 97 18Q125 5 126 39Q138 55 120 65Q76 82 32 66Q12 59 25 45Z"/>
          <g fill="#80432b" stroke="none">
            <ellipse cx="76" cy="21" rx="7" ry="4"/><circle cx="61" cy="27" r="4"/><circle cx="91" cy="27" r="4"/>
            <circle cx="75" cy="34" r="3.5"/><circle cx="69" cy="47" r="1.6"/><circle cx="81" cy="47" r="1.6"/>
          </g>
          ${[42,108].map(x => `<g transform="translate(${x} 37)"><g class="ny-eye"><ellipse rx="12" ry="14" fill="#f79e37"/><ellipse rx="9" ry="13" fill="#362425" stroke="none"/><circle cx="-3" cy="-6" r="4" fill="white" stroke="none"/></g><ellipse cy="18" rx="7" ry="3" fill="#fa8760" stroke="none"/></g>`).join('')}
          <path d="M53 54Q75 65 97 54" stroke-linecap="round" fill="none"/>
          <g class="ny-slip" transform="rotate(-9 75 59)">
            <path d="M63 59H87V98H63Z" fill="#fffdf0" stroke="#b92f26" stroke-width="2"/>
            <path d="M66 64H84M66 93H84" stroke="#e4ab3e" stroke-width="2"/>
            <path d="M75 69L77 75L83 77L77 79L75 86L73 79L67 77L73 75Z" fill="#dc4832" stroke="none"/>
          </g>
        </g>
        <path d="M17 78L36 84H114L133 78L127 127L113 135H37L23 127Z" fill="url(#ny-box)" stroke="#8c2c26" stroke-width="2"/>
        <path d="M18 80L36 87H114L132 80M23 121L37 130H113L127 121M36 87L38 131M114 87L112 131" stroke="#f5c85e" stroke-width="3" fill="none"/>
        <g fill="#ffe398">${[0,72,144,216,288].map(a=>`<circle transform="rotate(${a} 75 109)" cx="75" cy="101" r="6.6"/>`).join('')}<circle cx="75" cy="109" r="4" fill="#be3633"/></g>
        ${[41,109].map(x=>`<g transform="translate(${x} 81)"><path class="ny-paw" d="M-11 0Q-10-13 0-12Q10-13 11 0Q12 12 5 4Q0 14-4 4Q-12 11-11 0Z" fill="#ffd267" stroke="#7a4123" stroke-width="2.2"/></g>`).join('')}
      </g>
    </svg>`;
  }

  function panel(record, d, reveal, canDecorate) {
    const i = record.logins.indexOf(d), f = fortunes[record.draws[d]];
    const theme = root.Leopa3D.CAGE_THEMES.newYear27;
    return `<section id="newYear" data-day="${d}" class="ny-panel${reveal ? ' ny-reveal' : ''}">
      <div class="ny-hero"><img src="${theme.backImg}" alt="">
        <div><h2>新春福まつり</h2><p>2027年 1月1日〜11日</p></div>
        <button data-action="closeSheet" aria-label="とじる">×</button>
      </div>
      <div class="ny-content">
        <div class="ny-title"><h3>お年玉</h3><b>${i >= 0 ? `${i + 1}日目　＋${bonuses[i]} コイン` : '全部 受け取り済み'}</b></div>
        <div class="ny-days" aria-label="毎日のお年玉">${bonuses.map((n,j)=>`<div class="${j === i ? 'today' : record.logins.length > j ? 'done' : ''}"><span>${j+1}日目</span><b>${n}</b>${record.logins.length > j ? '<i aria-label="受け取り済み">✓</i>':''}</div>`).join('')}</div>
        <p class="ny-note">${record.logins.length === bonuses.length ? '7日間のお年玉がそろったよ！' : 'お年玉は自動で届くよ。お休みしても続きから。'}</p>
        <div class="ny-gifts">
          <div>${Object.entries(gifts).map(([id,url])=>`<img src="${url}" alt="${root.Leopa3D.DECOR[id].name}">`).join('')}</div>
          <div><small>初日の贈り物　受け取り済み</small><strong><span>${theme.name}</span><span>門松・鏡餅</span></strong>
          ${canDecorate ? '<button data-action="decorateCageSet">もようがえへ ›</button>' : ''}</div>
        </div>
        <div class="ny-luck">
          ${mascot()}
          <div class="ny-reading" aria-live="polite">
            <h3>レオパみくじ</h3>
            ${f ? `<div class="ny-result"><strong>${f.name}</strong><b>＋${f.coins} コイン</b><p>${f.message}</p></div>` :
              `<p>1日1回、無料で引けるよ。<br>50〜1,000コインが当たるよ。</p>
              <button class="act" data-action="newYearDraw" data-day="${d}">おみくじを引く</button>`}
          </div>
        </div>
        <details><summary>みくじの確率とコイン</summary>
          <ul>${fortunes.map(x=>`<li><b>${x.name}</b><span>${x.rate}%</span><span>${x.coins} コイン</span></li>`).join('')}</ul>
        </details>
        <p class="ny-note">毎日 0時に更新（日本時間）　1月11日まで</p>
      </div>
    </section>`;
  }
  root.LeopaNewYear = { day, normalize, reward, entry, panel, gifts };
})(window);

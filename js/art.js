/* レオパといっしょ — 見た目（SVG を文字列で組み立てる）
 * レオパは上から見た姿。viewBox 0 0 100 200、頭が上。
 */
(function (root) {
  'use strict';

  let uid = 0;

  function h2r(h) { const n = parseInt(h.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; }
  function r2h(r) { return '#' + r.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join(''); }
  function mix(a, b, t) { const A = h2r(a), B = h2r(b); return r2h(A.map((v, i) => v + (B[i] - v) * t)); }

  function prng(seed) {
    let s = seed >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      let t = s;
      t = Math.imul(t ^ t >>> 15, t | 1);
      t ^= t + Math.imul(t ^ t >>> 7, t | 61);
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  function colors(genes, tang, stage, poly, secretMorph) {
    if (secretMorph) {
      const special = root.LeopaSecretArt?.palette(secretMorph);
      if (special) return special;
    }
    const s = genes.snow || 0, a = genes.alb === 2, e = genes.ecl === 2, b = genes.bliz === 2;
    // 黄色み（タンジェリン度）：ノーマルのくすんだ黄 → ハイイエローのあざやかな黄 → タンジェリンの濃いオレンジ
    let base = tang <= 55 ? mix('#DDAE40', '#EDC22C', Math.max(0, tang - 15) / 40) : mix('#EDC22C', '#EE7C08', Math.min(1, (tang - 55) / 20));
    if (stage === 'baby' && !s && !b) base = mix(base, '#F2D34E', 0.3);
    let tail = mix(base, '#E9E6E0', 0.72);
    let spot = '#2A2521';
    let eye = '#77705F', pupil = '#16130F', solid = false;

    // トレンパーアルビノ：黄色〜オレンジの地に、ピンクがかった茶色の模様。しっぽはピンクがかる
    if (a) { spot = '#9A6450'; base = mix(base, '#F5E6BE', 0.1); tail = mix(tail, '#EBCBC6', 0.45); }
    // ベルアルビノ（本物の写真にあわせて）：黄色〜オレンジの地に、こげ茶のはっきりした模様。しっぽはピンクがかる
    const bl = genes.bell === 2 && !a;
    if (bl) { spot = '#6A3626'; base = mix(base, '#F7DCCB', 0.08); tail = mix(tail, '#F0D2CC', 0.45); }
    // マックスノー：黄色がうすく、白〜ラベンダーがかる（おとなは少し黄色が戻る）
    if (s === 1) { base = mix(base, '#F0ECEE', 0.5); tail = mix(tail, '#ECE8EE', 0.6); }
    // スーパーマックスノー：ピンク〜ラベンダーがかった灰色の地に、細かい黒い点がびっしり
    if (s === 2) { base = '#B6A3A4'; tail = '#BBA9AB'; spot = '#251A1A'; }
    // スノー＋アルビノ：黄色がぬけて、ピンク〜ラベンダーがかった白。模様はうすいピンクがかった茶
    if (a && s === 1) { base = mix(base, '#EFD8D6', 0.6); tail = mix(tail, '#EED5D5', 0.6); spot = '#B98A7E'; }
    if (a && s === 2) { base = '#F1DFE0'; tail = '#F0DDDF'; spot = '#D8B4B0'; }
    // ブリザード：模様がなく、灰色がかったラベンダー〜白。背中にほんのり黄色が残る子もいる
    if (b) { base = s ? mix(base, '#ECE8EA', 0.75) : mix(mix(base, '#9C909E', 0.92), '#D8CC9C', 0.05); tail = mix(base, '#E4DEE2', 0.4); }
    // ブレイジングブリザード：ピンクがかった白に、背中へうっすら黄色
    if (b && a) { base = s ? '#F3E6E8' : mix('#E4C6CE', '#EED9A6', 0.22); tail = mix(base, '#EFDDE0', 0.5); }
    // ディアブロブランコ：ほぼ真っ白（ほんのりピンク）、目は赤い
    if (b && a && e) { base = '#F4ECEC'; tail = '#F2E8EA'; }
    // レッドアイアルビノ（ラプターより色がうすい子）：黄色にラベンダーがかる
    if (a && e && !b && !s && tang < 70) { base = mix(base, '#E3D2DC', 0.4); tail = mix(tail, '#E6D3DA', 0.4); }
    // ギャラクシー：ピンク・ラベンダーがかった白い地に、細かい黒い点がびっしり
    const galaxy = !!(root.LeopaGenetics && root.LeopaGenetics.isGalaxy(genes, poly));
    if (galaxy && stage !== 'baby') { base = stage === 'young' ? '#CFB2C0' : '#D6B6C4'; tail = '#D2B3C1'; spot = '#221B21'; }

    // 黒さ（ブラックナイトの血統）：体も模様も黒くしずむ。アルビノには出ない
    const mel = poly && poly.mel != null ? poly.mel : 0;
    if (mel > 30 && !a) {
      const k = Math.min(1, (mel - 30) / 55), m = k * k * (3 - 2 * k) * 0.97;
      base = mix(base, '#100E0D', m); eye = mix(eye, '#2A2622', m); tail = mix(tail, '#121010', m); spot = mix(spot, '#050404', m);
    }
    if (e) { solid = true; eye = a || bl ? (bl ? '#A3283A' : '#8E2231') : '#151515'; }
    else if (s === 2) { solid = true; eye = a ? '#B97A86' : '#161616'; }
    else if (a) { eye = '#E2C1BC'; pupil = '#B4535A'; }
    else if (bl) { eye = '#E5B3B3'; pupil = '#C0505E'; }
    else if (b) { eye = '#4A4540'; }

    return { base, tail, spot, eye, pupil, solid, galaxy, pattern: !b, outline: mix(base, '#3A2E22', 0.38) };
  }

  const SHAPES = [
    ['path', 'd="M37 124 C28 150 38 178 50 198 C62 178 72 150 63 124 Z"', 'tail'],
    ['ellipse', 'cx="50" cy="96" rx="19" ry="33"', 'body'],
    ['ellipse', 'cx="50" cy="62" rx="12.5" ry="10"', 'body'],
    ['ellipse', 'cx="50" cy="42" rx="16.5" ry="17"', 'body'],
    ['ellipse', 'cx="50" cy="27" rx="11.5" ry="10"', 'body'],
  ];
  function drawShapes(attrs) {
    return SHAPES.map(([tag, geo, part]) => `<${tag} ${geo} ${attrs(part)}/>`).join('');
  }

  // [組, 肩→足先のパス, 足先, 回転の中心, 前足か]
  const LEGS = [
    ['a', 'M37 72 Q24 70 20 58', [20, 58], '37px 72px', true],
    ['b', 'M63 72 Q76 70 80 58', [80, 58], '63px 72px', true],
    ['b', 'M36 114 Q22 118 19 132', [19, 132], '36px 114px', false],
    ['a', 'M64 114 Q78 118 81 132', [81, 132], '64px 114px', false],
  ];

  function pattern(c, stage, seed, genes) {
    if (!c.pattern) return '';
    const r = prng(seed);
    let out = '';
    // ベビーはしま模様。成長すると斑点に変わっていく
    const bandOp = stage === 'baby' ? 0.95 : stage === 'young' ? 0.4 : 0;
    if (bandOp > 0) {
      const bands = [[53, 8], [74, 10], [96, 10], [118, 9], [142, 8], [162, 8], [181, 7]];
      for (const [y, h] of bands) {
        const w1 = (y - 3 + r() * 6).toFixed(1), w2 = (y + h + r() * 4).toFixed(1);
        out += `<path d="M0 ${y} Q25 ${w1} 50 ${y + 1} T100 ${y} V${y + h} Q75 ${w2} 50 ${y + h - 1} T0 ${y + h} Z" fill="${c.spot}" opacity="${bandOp}"/>`;
      }
    }
    const spotOp = stage === 'baby' ? 0 : stage === 'young' ? 0.75 : 1;
    if (spotOp > 0) {
      const n = c.galaxy ? 210 : genes.snow === 2 ? 170 : 90;
      for (let i = 0; i < n; i++) {
        const x = 28 + r() * 44, y = 14 + r() * 178, rr = c.galaxy || genes.snow === 2 ? 0.8 + r() * 0.7 : 1.1 + r() * 1.9;
        out += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${rr.toFixed(1)}" fill="${c.spot}" opacity="${spotOp}"/>`;
      }
    }
    return out;
  }

  function secretGradient(c, id) {
    const stops = c.secret === 'gold'
      ? [[0, '#A95719'], [0.24, '#F6C14E'], [0.47, '#FFF1B4'], [0.67, '#CE8B20'], [1, '#9C5119']]
      : c.secret === 'stardust' ? [[0, c.outline], [0.32, c.base], [0.51, '#686CAF'], [0.69, '#3A3974'], [1, c.outline]] : c.ramp;
    const direction = c.secret === 'prism' ? 'x2="0%" y2="100%"' : 'x2="100%" y2="0%"';
    return `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0%" y1="0%" ${direction}>${stops.map(([at, color]) => `<stop offset="${at}" stop-color="${color}"/>`).join('')}</linearGradient>`;
  }
  function secretPattern(c) {
    if (c.secret === 'phoenix') {
      const veins = 'M49 16l-4 15 9 14-8 14 7 16-8 16 9 13-6 20 6 12-6 17 3 34M45 31l-8 10-4 14 8 14-9 12 8 19-6 13 8 17-4 13 11 12M51 37l10 10-5 14 11 15-9 18 8 12-9 14 7 13-12 14M46 60l-7-4-9 5m25 44 10-6 8 3m-24 20-8-6-10 6m23 16 11 10';
      return `<g fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="${veins}" stroke="#8B3027" stroke-width="3.7"/><path d="${veins}" stroke="#FF752F" stroke-width="1.8"/><path d="${veins}" stroke="#FFE19D" stroke-width=".6"/></g>`;
    }
    const rand = prng(84219), count = c.secret === 'stardust' ? 82 : 34;
    let out = '';
    for (let i = 0; i < count; i++) {
      const x = 32 + rand() * 36, y = 17 + rand() * 177;
      const r = 0.28 + rand() * (c.secret === 'stardust' ? 0.85 : 0.6);
      const tint = c.particles[i % c.particles.length];
      out += `<circle cx="${x.toFixed(2)}" cy="${y.toFixed(2)}" r="${r.toFixed(2)}" fill="${tint}" opacity=".58"/>`;
    }
    const stars = c.secret === 'stardust' ? root.LeopaSecretArt.stars : c.secret === 'gold' ? [[0.40, 0.12, 6], [0.59, 0.40, 7], [0.46, 0.59, 5], [0.53, 0.77, 6]] : [];
    for (const [u, v, size] of stars) {
      const d = size * 0.33, x = (u - 0.5) * 43 + 50, y = 18 + 175 * v;
      out += `<path d="M0 ${-d} Q.2 -.2 ${d} 0 Q.2 .2 0 ${d} Q-.2 .2 ${-d} 0 Q-.2 -.2 0 ${-d}Z" transform="translate(${x} ${y})" fill="#FFFDF2"/>`;
    }
    return out;
  }

  function sumoCostume(g) {
    const wear = g.secretMorph === 'yokozuna' && g.sumoWear;
    if (!wear?.length) return '';
    const kesho = '<path d="M33 102 Q50 108 67 102 L69 119 Q50 126 31 119 Z" fill="#862838" stroke="#E1AF63" stroke-width="1.6"/><path d="M38 107 L36 118 M43 109 L42 121 M57 109 L58 121 M62 107 L64 118" stroke="#E1AF63" stroke-width=".8"/><circle cx="50" cy="115" r="3.4" fill="#E1AF63"/>';
    const loop = g.dohyoForm === 'shiranui' ? 'M50 106 C39 104 39 96 44 97 Q49 97 50 106 C61 104 61 96 56 97 Q51 97 50 106' : 'M50 106 C40 102 42 94 49 94 C57 94 58 103 50 106';
    const tsuna = `<path d="${loop}" fill="none" stroke="#F7E8CB" stroke-width="2.6"/><path d="M33 102 Q50 111 67 102" stroke="#C9BAA1" stroke-width="5" fill="none" stroke-linecap="round"/><path d="M33 101 Q50 110 67 101" stroke="#FFF5DB" stroke-width="3" stroke-dasharray="2 1" fill="none" stroke-linecap="round"/><path d="M42 104 l-3 4 3 1 -3 4 M58 104 l3 4 -3 1 3 4" fill="none" stroke="#FFF9ED" stroke-width="2.2"/>`;
    const oicho = '<path d="M49 44 Q44 41 42 36 Q50 30 58 36 Q56 41 51 44 Z" fill="#251D20" stroke="#4A3435" stroke-width=".8"/><path d="M46 37 L50 43 L54 37 M48 43 L52 43" stroke="#7E5B4B" stroke-width=".65" fill="none"/>';
    return `<g class="sumo-costume">${wear.includes('kesho') ? kesho : ''}${wear.includes('tsuna') ? tsuna : ''}${wear.includes('oicho') ? oicho : ''}</g>`;
  }

  /* g: { genes, tang, seed }  opt: { stage, gravid, shed, label } */
  function gecko(g, opt) {
    opt = opt || {};
    const id = 'lg' + (++uid);
    const stage = opt.stage || 'adult';
    const c = colors(g.genes, g.tang, stage, g.poly, g.secretMorph);

    const legs = LEGS.map(([cls, d, [ex, ey], origin, front]) => {
      const dir = front ? -1 : 1;
      const legColor = c.secret ? (front ? c.front : c.rear) : c.base;
      const toes = [[-3, -0.5 * dir], [0, 3 * dir], [3, -0.5 * dir]]
        .map(([tx, ty]) => `<circle cx="${ex + tx}" cy="${ey + ty}" r="2" fill="${c.secret ? c.claw : c.base}" stroke="${c.outline}" stroke-width=".8"/>`).join('');
      return `<g class="leg ${cls}" style="transform-origin:${origin}">` +
        `<path d="${d}" stroke="${c.outline}" stroke-width="9" stroke-linecap="round" fill="none"/>` +
        `<path d="${d}" stroke="${legColor}" stroke-width="6" stroke-linecap="round" fill="none"/>${toes}</g>`;
    }).join('');

    const outline = drawShapes(() => `fill="${c.outline}" stroke="${c.outline}" stroke-width="3.2"`);
    const fill = drawShapes(p => `fill="${c.secret ? `url(#${id}g)` : p === 'tail' ? c.tail : c.base}"`);
    const clip = `<clipPath id="${id}c">${drawShapes(() => '')}</clipPath>`;
    const gloss = '<ellipse cx="45" cy="88" rx="7" ry="20" fill="#fff" opacity=".13"/><ellipse cx="45" cy="38" rx="6" ry="7" fill="#fff" opacity=".12"/>';
    // 抱卵中はおなかが透けて卵が見える
    const eggs = opt.gravid && !c.secret ? '<ellipse cx="43.5" cy="102" rx="5" ry="8.5" fill="#FFF4E8" opacity=".6"/><ellipse cx="56.5" cy="102" rx="5" ry="8.5" fill="#FFF4E8" opacity=".6"/>' : '';
    const shed = opt.shed ? `<g opacity=".5">${drawShapes(() => 'fill="#FFFFFF"')}</g>` : '';
    const eyes = [[35.5, 35], [64.5, 35]].map(([x, y]) =>
      `<g class="eye"><ellipse cx="${x}" cy="${y}" rx="4.6" ry="5.4" fill="${c.eye}" stroke="${c.outline}" stroke-width="1"/>` +
      (c.solid ? '' : `<rect x="${x - 0.7}" y="${y - 4}" width="1.4" height="8" rx=".7" fill="${c.pupil}"/>`) +
      `<circle cx="${x - 1.3}" cy="${y - 2}" r="1.1" fill="#fff" opacity=".8"/></g>`).join('');
    const nose = `<circle cx="46" cy="20" r=".9" fill="${c.outline}"/><circle cx="54" cy="20" r=".9" fill="${c.outline}"/>`;
    const tongue = '<path class="tongue" d="M50 18 L50 9 M50 9 L47.5 6 M50 9 L52.5 6" stroke="#E0707E" stroke-width="2.2" stroke-linecap="round" fill="none" style="transform-origin:50px 18px"/>';

    return `<svg class="gsvg" viewBox="0 0 100 200" xmlns="http://www.w3.org/2000/svg"${opt.label ? ` role="img" aria-label="${opt.label}"` : ' aria-hidden="true"'}>` +
      `<defs>${clip}${c.secret ? secretGradient(c, id + 'g') : ''}</defs>${tongue}${legs}${outline}${fill}` +
      `<g clip-path="url(#${id}c)">${c.secret ? secretPattern(c) : pattern(c, stage, g.seed || 1, g.genes)}${gloss}${eggs}</g>` +
      `${shed}${nose}${eyes}${sumoCostume(g)}</svg>`;
  }

  function swatch(g) {
    const c = colors(g.genes, g.tang, 'adult', g.poly, g.secretMorph);
    if (c.secret) {
      const id = 'ls' + (++uid);
      return `<svg class="swatch" viewBox="0 0 20 20" aria-hidden="true"><defs>${secretGradient(c, id)}</defs><circle cx="10" cy="10" r="8.5" fill="url(#${id})" stroke="${c.outline}" stroke-width="1.2"/><path fill="#FFF8E6" d="M11 3Q11 8 16 8Q11 8 11 13Q11 8 6 8Q11 8 11 3Z"/></svg>`;
    }
    const dots = c.pattern ? `<circle cx="7" cy="8" r="1.8" fill="${c.spot}"/><circle cx="13" cy="11" r="1.6" fill="${c.spot}"/><circle cx="9" cy="14" r="1.3" fill="${c.spot}"/>` : '';
    return `<svg class="swatch" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8.5" fill="${c.base}" stroke="${c.outline}" stroke-width="1.2"/>${dots}</svg>`;
  }

  // しめった床材。細かな粒の明るい面と影を一度だけ描き、一覧と孵化の床で共有。
  let bedding;
  function nestSurface() {
    if (bedding) return bedding;
    const c = document.createElement('canvas');
    c.width = c.height = 512;
    const ctx = c.getContext('2d'), r = prng(721);
    ctx.fillStyle = '#775336'; ctx.fillRect(0, 0, 512, 512);
    const shades = ['#906647', '#AC8059', '#B49368', '#674531', '#896542', '#C5A076', '#AA7951'];
    for (let i = 0; i < 7200; i++) {
      const x = r() * 512, y = r() * 512, size = 1 + r() * (i < 2400 ? 11 : 4);
      const shape = new Path2D();
      for (let j = 0; j < 6; j++) {
        const a = j * Math.PI / 3, d = size * (.58 + .52 * r());
        shape.lineTo(Math.cos(a) * d, Math.sin(a) * d * .68);
      }
      shape.closePath();
      ctx.save(); ctx.translate(x, y); ctx.rotate(r() * Math.PI);
      ctx.fillStyle = '#371C1259'; ctx.lineWidth = size * .35; ctx.strokeStyle = ctx.fillStyle;
      ctx.stroke(shape);
      ctx.fillStyle = shades[Math.floor(r() * shades.length)]; ctx.fill(shape);
      ctx.clip(shape); ctx.translate(0, -size * .8); ctx.fillStyle = '#FFE7A94D'; ctx.fill(shape);
      ctx.restore();
    }
    bedding = c;
    return c;
  }
  // やわらかな革のような殻。しるし、しずく、割れ目は殻と一緒に動かし、影は地面に残す。
  function egg(mark, seed, ready = false) {
    const id = seed == null ? 'eg' + (++uid) : 'nest' + seed;
    const r = prng(seed ?? 17);
    const shell = 'M40 6C59 6 71 29 71 55C71 78 60 94 40 94C20 94 9 78 9 55C9 29 21 6 40 6Z';
    const split = 'M7 42L19 36 26 41 33 31 39 37 48 32 53 40 60 36 73 44';
    let pores = '';
    for (let i = 0; i < 65; i++) {
      const x = Math.round(r() * 60 + 10), y = Math.round(r() * 84 + 8);
      pores += `M${x} ${y}h${i % 3 ? '.3' : '1'}`;
    }
    const drops = [[26, 29, 2.6], [22, 35, 1.2], [56, 61, 2.2], [52, 66, 1.1]].map(([x, y, d]) =>
      `<circle cx="${x}" cy="${y}" r="${d}" fill="url(#${id}d)"/><circle cx="${x - .3*d}" cy="${y - .4*d}" r="${d * .33}" fill="#fff"/>`).join('');
    return `<svg class="egg-svg" viewBox="0 0 80 100" aria-hidden="true"><defs>
      <radialGradient id="${id}g" cx=".34" cy=".26" r=".77" fx=".26" fy=".25">
        <stop stop-color="#fffffc"/><stop offset=".34" stop-color="#fff9e9"/><stop offset=".64" stop-color="#ebdcc2"/>
        <stop offset=".84" stop-color="#baa184"/><stop offset=".95" stop-color="#97745a"/><stop offset="1" stop-color="#e3b986"/>
      </radialGradient>
      <radialGradient id="${id}d" cx=".55" cy=".67" r=".57"><stop stop-color="#fff"/><stop offset=".6" stop-color="#fbfcfb" stop-opacity=".3"/><stop offset="1" stop-color="#866b52" stop-opacity=".64"/></radialGradient>
      <radialGradient id="${id}s"><stop stop-color="#241003" stop-opacity=".8"/><stop offset="1" stop-color="#351603" stop-opacity="0"/></radialGradient>
      <clipPath id="${id}c"><path d="${shell}"/></clipPath>
      <clipPath id="${id}t"><path d="${split}V0H7Z"/></clipPath>
      <clipPath id="${id}b"><path d="${split}V100H7Z"/></clipPath>
      <g id="${id}skin" clip-path="url(#${id}c)">
        <path d="${shell}" fill="url(#${id}g)"/>
        <path d="${pores}" stroke="#9e714a" stroke-width="1.15" stroke-linecap="round" opacity=".21"/>
        <path d="M15 43Q19 19 36 12" stroke="#fff" stroke-width="4" opacity=".48" fill="none" stroke-linecap="round"/>
        ${drops}
        ${mark ? '<path d="M34 21Q40 20 46 21M40 16L39 26" fill="none" stroke="#5b544e" stroke-width="2.1" stroke-linecap="round"/>' : ''}
        ${ready ? `<path class="egg-split" d="${split}M33 31l-2 -5 4 -3M53 40l-5 8 4 6 -3 5" stroke="#69422f" stroke-width="1.6" stroke-linejoin="round" fill="none"/>` : ''}
      </g></defs>
      <ellipse cx="43" cy="90" rx="39" ry="10" fill="url(#${id}s)"/>
      <g class="egg-shell">${ready && seed == null
        ? `<g class="shell-cap"><use href="#${id}skin" clip-path="url(#${id}t)"/></g><g class="shell-cup"><use href="#${id}skin" clip-path="url(#${id}b)"/></g>`
        : `<use href="#${id}skin"/>`}</g>
    </svg>`;
  }

  const FOOD_SVG = {
    cricketS: '<svg viewBox="0 0 40 30" aria-hidden="true"><g transform="translate(9 6) scale(.62)"><g stroke="#5A3B1C" stroke-width="2" stroke-linecap="round" fill="none"><path d="M16 18 L8 27 M24 18 L32 28 M18 12 L11 4 M26 12 L35 5"/><path d="M8 13 Q1 6 3 1 M8 17 Q1 22 2 28" stroke-width="1.3"/></g><ellipse cx="23" cy="15" rx="11" ry="6" fill="#8A5A2B"/><circle cx="11" cy="15" r="4.5" fill="#6B4320"/></g></svg>',
    paste: '<svg viewBox="0 0 40 30" aria-hidden="true"><ellipse cx="20" cy="22" rx="16" ry="5" fill="#E9E4DA" stroke="#C9C1B2" stroke-width="1"/><path d="M9 20 Q10 11 17 10 Q20 6 24 10 Q31 11 31 20 Q20 23 9 20 Z" fill="#B5793F"/><ellipse cx="16" cy="13" rx="3" ry="1.5" fill="#D9A46E" opacity=".7"/></svg>',
    cricket: '<svg viewBox="0 0 40 30" aria-hidden="true"><g stroke="#5A3B1C" stroke-width="1.6" stroke-linecap="round" fill="none"><path d="M16 18 L8 27 M24 18 L32 28 M18 12 L11 4 M26 12 L35 5"/><path d="M8 13 Q1 6 3 1 M8 17 Q1 22 2 28" stroke-width="1"/></g><ellipse cx="23" cy="15" rx="11" ry="6" fill="#8A5A2B"/><circle cx="11" cy="15" r="4.5" fill="#6B4320"/></svg>',
    dubia: '<svg viewBox="0 0 40 30" aria-hidden="true"><ellipse cx="20" cy="15" rx="13" ry="10" fill="#5E3A22"/><g stroke="#3E2515" stroke-width="1" fill="none"><path d="M9 11 Q20 8 31 11 M8 15 Q20 12 32 15 M9 19 Q20 17 31 19"/></g><ellipse cx="20" cy="6" rx="6" ry="3" fill="#7A4E2E"/></svg>',
    worm: '<svg viewBox="0 0 40 30" aria-hidden="true"><path d="M5 18 Q14 8 22 15 T36 12" stroke="#C99A3E" stroke-width="7" stroke-linecap="round" fill="none"/><path d="M9 14 v6 M14 11 v6 M19 12 v6 M24 14 v6 M29 13 v6" stroke="#9C7427" stroke-width="1"/></svg>',
  };
  function food(kind) { return FOOD_SVG[kind] || FOOD_SVG.cricket; }

  // フンの白いところは尿酸
  function poop() {
    return '<svg viewBox="0 0 30 20" aria-hidden="true"><ellipse cx="12" cy="11" rx="9" ry="5.5" fill="#4A3524"/><ellipse cx="23" cy="11" rx="4.5" ry="3.8" fill="#F4F1E8" stroke="#D9D2C0" stroke-width=".8"/></svg>';
  }

  root.LeopaArt = { gecko, swatch, egg, nestSurface, food, poop, colors, mix };
})(typeof window !== 'undefined' ? window : globalThis);

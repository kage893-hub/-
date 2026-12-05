/* 架空モルフ専用の配色と UV テクスチャ。成長段階や個体の遺伝情報は使わない。 */
(function (root) {
  'use strict';

  const palettes = {
    gold: {
      secret: 'gold', base: '#E9AB38', tail: '#FFDB75', outline: '#683812', claw: '#F0C260',
      eye: '#E6A54D', pupil: '#321908', front: '#D78E29', rear: '#CC7B22',
      background: '#453126', light: '#FFD380', particles: ['#FFFFEC', '#FFDB70', '#FFA529'],
      ramp: [[0, '#673016'], [0.24, '#AB5917'], [0.51, '#D88C23'], [0.77, '#F1B93C'], [1, '#FFDE83']],
    },
    prism: {
      secret: 'prism', base: '#FF5F6B', tail: '#9A7BE9', outline: '#45255A', claw: '#D6C9F4',
      eye: '#B5F5F5', pupil: '#272047', front: '#F0A536', rear: '#30BCCA',
      background: '#303951', light: '#BAEFFF', particles: ['#FF7BAE', '#FFC873', '#D8FF8D', '#7CF2DB', '#7CB7FF', '#DCA8FF'],
      ramp: [[0, '#E52866'], [0.11, '#F4404F'], [0.22, '#FB8A20'], [0.31, '#F3C931'], [0.39, '#9CCA24'], [0.47, '#24CE7F'], [0.57, '#12B9C7'], [0.68, '#2686EB'], [0.78, '#4F56DD'], [0.92, '#A959DF'], [1, '#EB83E8']],
    },
    stardust: {
      secret: 'stardust', base: '#19254B', tail: '#36417C', outline: '#0C132C', claw: '#849BCB',
      eye: '#B7CDFF', pupil: '#0D1229', front: '#233260', rear: '#2E3061',
      background: '#3C486C', light: '#ADCFFF', particles: ['#E6F5FF', '#92D2FF', '#CDADFF', '#FFF1C6'],
      ramp: [[0, '#111932'], [0.27, '#19254B'], [0.44, '#27305E'], [0.63, '#494583'], [0.83, '#7783C6'], [1, '#B4D8F7']],
    },
  };
  const palette = id => Object.hasOwn(palettes, id) ? palettes[id] : undefined;

  // 背中・わき・尾にある大きな星。位置は全個体・全成長段階で共通。
  const stars = [
    [0.47, 0.092, 4.4], [0.31, 0.155, 3.6], [0.65, 0.186, 5.6], [0.46, 0.245, 5.3],
    [0.26, 0.296, 6.2], [0.60, 0.325, 4.1], [0.39, 0.374, 7.3], [0.74, 0.398, 6.6],
    [0.51, 0.451, 4.4], [0.29, 0.475, 5.5], [0.66, 0.519, 4.5], [0.47, 0.569, 7.0],
    [0.31, 0.601, 4.1], [0.57, 0.656, 4.8], [0.73, 0.686, 5.2], [0.39, 0.724, 6.1],
    [0.62, 0.793, 4.3], [0.32, 0.854, 4.8], [0.47, 0.917, 3.8],
  ];
  const clamp = n => Math.max(0, Math.min(1, n));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = n => n * n * (3 - 2 * n);
  function randomFrom(seed) {
    return () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
  }
  function rampColors(stops) {
    const size = 1024, colors = new Uint8Array(size * 3);
    const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
    const converted = stops.map(([at, color]) => [at, rgb(color)]);
    let index = 0;
    for (let i = 0; i < size; i++) {
      const t = i / (size - 1);
      if (t > converted[index + 1][0]) index++;
      const [lo, a] = converted[index], [hi, b] = converted[index + 1];
      for (let ch = 0; ch < 3; ch++) colors[3 * i + ch] = Math.round(lerp(a[ch], b[ch], (t - lo) / (hi - lo)));
    }
    return colors;
  }
  function tileNoise(cols, rows, random) {
    const grid = Float32Array.from({ length: cols * (rows + 1) }, random);
    // 体の周囲に巻いたとき、おなかの継ぎ目がつながるようにする。
    return (u, v) => {
      const x = u * cols, y = v * rows, ix = Math.floor(x), iy = Math.floor(y);
      const right = (ix + 1) % cols, a = iy * cols, b = a + cols;
      const dx = smooth(x - ix), dy = smooth(y - iy);
      return lerp(lerp(grid[a + ix], grid[a + right], dx), lerp(grid[b + ix], grid[b + right], dx), dy);
    };
  }
  function canvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
  }
  function baseSkin(ctx, w, h, pal) {
    const random = randomFrom(6893);
    const coarse = tileNoise(9, 16, random), detail = tileNoise(33, 56, random), grain = tileNoise(142, 224, random);
    const ramp = rampColors(pal.ramp), image = ctx.createImageData(w, h), rgb = image.data;
    const around = Float32Array.from({ length: w }, (_, x) => Math.cos(x / w * 2 * Math.PI));
    for (let y = 0; y < h; y++) {
      const v = y / h;
      const river = 0.5 + 0.075 * Math.sin(v * 12 - 0.3) + 0.025 * Math.sin(v * 31);
      for (let x = 0; x < w; x++) {
        const u = x / w, dorsal = (1 - around[x]) * 0.5;
        const cloud = coarse(u, v), fleck = detail(u, v), scale = grain(u, v);
        let tone, light = (scale - 0.5) * 17 + (fleck - 0.5) * 9;
        if (pal.secret === 'gold') {
          const ridge = Math.cos(v * 26 + 2.2 * around[x] + cloud * 3);
          tone = 0.13 + 0.68 * dorsal + 0.19 * (cloud - 0.5) + 0.068 * ridge;
        } else if (pal.secret === 'prism') {
          tone = v + (dorsal - 0.5) * 0.055 + (cloud - 0.5) * 0.058;
          light += 5 * (1 - dorsal) + 10 * Math.pow(fleck * 0.6 + cloud * 0.4, 3);
        } else {
          const distance = Math.abs(u - river + (cloud - 0.5) * 0.065);
          const halo = Math.exp(-Math.pow(distance / (0.24 + cloud * 0.045), 2));
          const core = Math.exp(-Math.pow(distance / (0.055 + cloud * 0.10), 2));
          const density = 0.5 * cloud + 0.33 * fleck + 0.17 * scale;
          tone = 0.06 + halo * (0.10 + density * 0.32) + core * clamp((density - 0.28) * 0.87);
          light *= 0.60;
        }
        const at = 3 * Math.round(clamp(tone) * 1023), i = 4 * (y * w + x);
        rgb[i] = ramp[at] + light;
        rgb[i + 1] = ramp[at + 1] + light;
        rgb[i + 2] = ramp[at + 2] + light;
        rgb[i + 3] = 255;
      }
    }
    ctx.putImageData(image, 0, 0);
  }
  function oval(ctx, x, y, rx, ry) {
    ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
  }
  function ray(ctx, x, y, rx, ry, fill) {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(x, y - ry); ctx.quadraticCurveTo(x + rx * 0.20, y - ry * 0.20, x + rx, y);
    ctx.quadraticCurveTo(x + rx * 0.20, y + ry * 0.20, x, y + ry);
    ctx.quadraticCurveTo(x - rx * 0.20, y + ry * 0.20, x - rx, y);
    ctx.quadraticCurveTo(x - rx * 0.20, y - ry * 0.20, x, y - ry);
    ctx.fill();
  }
  function starGlow(ctx, x, y, radius, tint) {
    const light = ctx.createRadialGradient(x, y, 0, x, y, radius * 2.5);
    light.addColorStop(0, tint + 'B0');
    light.addColorStop(0.28, tint + '40');
    light.addColorStop(1, tint + '00');
    ctx.fillStyle = light;
    ctx.fillRect(x - radius * 2.5, y - radius * 2.5, radius * 5, radius * 5);
    ray(ctx, x, y, radius, radius * 1.28, '#ECF9FF');
  }
  function makeSkin(pal) {
    const W = 512, H = 1024;
    const diffuse = canvas(W, H), light = canvas(W, H);
    const ctx = diffuse.getContext('2d'), emit = light.getContext('2d');
    baseSkin(ctx, W, H, pal);
    emit.fillStyle = '#000'; emit.fillRect(0, 0, W, H);
    const random = randomFrom(984622);
    const starry = pal.secret === 'stardust';
    // 粒を何層か描き、近くで見ても均一なベタ塗りにならないようにする。
    for (let i = 0; i < 880; i++) {
      const x = W * (0.14 + 0.72 * random()), y = H * (0.02 + 0.96 * random());
      const r = 0.44 + 1.45 * Math.pow(random(), 2.4);
      const tint = pal.particles[i % pal.particles.length];
      const a = (0.13 + 0.62 * random()) * (starry ? 1 : 0.50);
      ctx.fillStyle = tint; ctx.globalAlpha = a;
      oval(ctx, x, y, r, r * 1.3);
      if (i % 4 === 0) {
        emit.fillStyle = tint; emit.globalAlpha = a;
        oval(emit, x, y, r, r * 1.3);
      }
    }
    ctx.globalAlpha = emit.globalAlpha = 1;
    if (starry) {
      stars.forEach(([u, v, r], i) => {
        const tint = pal.particles[i % pal.particles.length];
        starGlow(ctx, u * W, v * H, r * 1.14, tint);
        starGlow(emit, u * W, v * H, r * 1.14, tint);
      });
    } else if (pal.secret === 'gold') {
      // 大きな星形は数点だけ。鏡面反射と地の細かな粒を主役にする。
      for (const [u, v, r] of [[0.44, 0.084, 3.8], [0.60, 0.217, 4.7], [0.34, 0.39, 4.4], [0.55, 0.51, 3.3], [0.43, 0.73, 4.2]]) {
        ctx.globalAlpha = 0.63;
        starGlow(ctx, u * W, v * H, r, '#FFE491');
        starGlow(emit, u * W, v * H, r, '#FFE491');
      }
      ctx.globalAlpha = 1;
    }
    return { diffuse, light };
  }

  root.LeopaSecretArt = { palette, makeSkin, stars };
})(typeof window === 'undefined' ? globalThis : window);

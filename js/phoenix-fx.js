/* フェニックスの羽は、地形を照らす火と、重なった羽根の形を合わせて描く。 */
(function (root) {
  'use strict';
  const T = root.THREE;
  const clamp = x => Math.max(0, Math.min(1, x));
  const ease = x => { const u = clamp(x); return u * u * (3 - 2 * u); };
  const mix = (a, b, t) => a + (b - a) * t;
  const BIRTH = { beat: 1.82, flight: 3.94, end: 6.14 };

  function phase(t) {
    const charge = ease(t / 1.49) * (1 - ease((t - BIRTH.beat) / 1.45));
    const open = ease((t - 1.05) / .84);
    const flight = ease((t - BIRTH.flight) / 1.38);
    const after = 1 - ease((t - 5.27) / .87);
    const beat = t < BIRTH.beat ? 0 : Math.exp(-(t - BIRTH.beat) * 3.2);
    const flutter = Math.sin((t - 1.90) * 4.45) * .09 * open + Math.sin(flight * Math.PI * 3.1) * .20 * flight;
    return { charge, open, flight, after, beat, flutter,
      heat: Math.min(1, .28 * open * after + .52 * charge + .83 * beat),
      dark: .40 * Math.max(charge, open * after) };
  }

  // 羽軸に沿った座標と、羽軸から左右への座標を一枚のメッシュに納める。
  function feathers(list) {
    const positions = [], uvs = [], shades = [], indices = [];
    list.forEach(([x, y, z, tx, ty, tz, radius, heat = 1], n) => {
      const len = Math.hypot(tx - x, ty - y), nx = (y - ty) / len, ny = (tx - x) / len;
      const first = positions.length / 3;
      for (let i = 0; i <= 15; i++) {
        const t = i / 15, stem = Math.sin(Math.PI * t) * (.56 + .44 * t), curl = stem * radius * .95;
        const width = radius * (.11 * (1 - t) + Math.pow(stem, .72));
        for (const wing of [-1, 0, 1]) {
          positions.push(mix(x, tx, t) + nx * (width * wing + curl),
            mix(y, ty, t) + ny * (width * wing + curl),
            mix(z, tz, t) + stem * (.21 - .07 * wing * wing));
          uvs.push((wing + 1) / 2, t); shades.push(heat + n * .001);
        }
        if (!i) continue;
        const a = first + (i - 1) * 3;
        indices.push(a, a + 3, a + 1, a + 1, a + 3, a + 4, a + 1, a + 4, a + 2, a + 2, a + 4, a + 5);
      }
    });
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2));
    geometry.setAttribute('aHeat', new T.Float32BufferAttribute(shades, 1));
    geometry.setIndex(indices);
    return geometry;
  }

  function wingGeometry() {
    const primaries = [
      [.87,.60,-.22,4.43,2.60,-.92,.32], [1.10,.59,-.30,4.56,1.94,-1.18,.30],
      [1.20,.53,-.42,4.50,1.26,-1.45,.32], [1.25,.47,-.53,4.27,.65,-1.69,.33],
      [1.17,.37,-.52,3.98,.14,-1.89,.34], [1.04,.31,-.55,3.56,-.29,-2.04,.31],
      [.91,.25,-.57,3.06,-.55,-2.05,.31], [.77,.19,-.58,2.55,-.67,-1.97,.28],
      [.62,.13,-.56,2.03,-.70,-1.84,.25], [.48,.09,-.51,1.56,-.64,-1.63,.23],
      [.32,.04,-.42,1.12,-.53,-1.39,.22],
    ];
    const coverts = primaries.map(([x,y,z,tx,ty,tz,w], i) =>
      [.17 + .51*x, .08 + .62*y, z + .37, mix(x,tx,.67), mix(y,ty,.75) + .24, tz + .58, w*.95, .70 + .024*i]);
    const shoulder = [
      [.05,.04,.08,1.69,1.04,-.19,.36,1.16],[.10,.06,.10,1.56,.66,-.38,.32,1.10],
      [.07,.02,.12,1.30,.37,-.59,.30,1.03],[.06,-.02,.13,1.04,.13,-.71,.25,1.00],
      [.05,-.05,.08,.79,-.07,-.81,.21,.88],
    ];
    return feathers(primaries.concat(coverts, shoulder));
  }

  function featherMaterial(clock, alpha, energy) {
    return new T.ShaderMaterial({
      side: T.DoubleSide, transparent: true, depthWrite: false,
      uniforms: { uTime: clock, uAlpha: alpha, uEnergy: energy },
      vertexShader: `
        uniform float uTime;
        attribute float aHeat;
        varying vec2 vFeather;
        varying float vHeat;
        void main() {
          vFeather = uv;
          vHeat = aHeat;
          vec3 p = position;
          p.y += .13 * sin(uTime * 10.5 + aHeat * 61.0 + uv.y * 8.0) * uv.y * uv.y;
          p.z += .16 * sin(uTime * 6.0 + aHeat * 37.0 + uv.y * 7.0) * uv.y;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: `
        uniform float uTime, uAlpha, uEnergy;
        varying vec2 vFeather;
        varying float vHeat;
        void main() {
          float x = vFeather.x * 2.0 - 1.0;
          float v = vFeather.y;
          float ripples = sin(v * 36.0 - uTime * 9.0 + vHeat * 85.0) * .12
                        + sin(v * 83.0 - uTime * 15.4 + x * 8.0) * .035;
          float contour = abs(x + ripples * v);
          float edge = 1.0 - smoothstep(.56 + ripples * .28, .99, contour);
          float tip = 1.0 - smoothstep(.87, 1.0, v + ripples * .17);
          float shaft = exp(-14.0 * abs(x + .09 * sin(v * 8.0)));
          float threads = pow(.5 + .5 * sin(v * 59.0 - uTime * 10.0 + abs(x) * 4.0 + vHeat * 75.0), 6.0);
          float heat = clamp((.54 - .51 * v + .19 * threads + .29 * shaft) * vHeat + .22 * uEnergy - contour * .24, 0.0, 1.0);
          vec3 red = vec3(.56, .017, .007), amber = vec3(1.0, .25, .017), white = vec3(1.0, .94, .68);
          vec3 color = mix(red, amber, smoothstep(.04, .58, heat));
          color = mix(color, white, smoothstep(.35, .83, heat + .15 * shaft + .06 * threads));
          color *= .76 + .24 * smoothstep(.02, .19, contour) + .14 * threads;
          gl_FragColor = vec4(color, edge * tip * uAlpha * (.83 + shaft * .17));
          #include <encodings_fragment>
        }`,
    });
  }

  function emberCloud(count, idle = false) {
    const geometry = new T.BufferGeometry(), positions = new Float32Array(count * 3), values = new Float32Array(count * 3);
    const p = new T.BufferAttribute(positions, 3).setUsage(T.DynamicDrawUsage);
    const a = new T.BufferAttribute(values, 3).setUsage(T.DynamicDrawUsage);
    geometry.setAttribute('position', p); geometry.setAttribute('aFlame', a);
    const material = new T.ShaderMaterial({
      transparent: true, depthWrite: false, blending: T.AdditiveBlending,
      uniforms: { uPixelRatio: { value: Math.min(root.devicePixelRatio || 1, 1.6) } },
      vertexShader: `
        uniform float uPixelRatio;
        attribute vec3 aFlame;
        varying vec3 vFlame;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vFlame = aFlame;
          gl_PointSize = clamp(aFlame.x * 9.0 / -mv.z, 1.0, 47.0) * uPixelRatio;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        varying vec3 vFlame;
        void main() {
          vec2 p = gl_PointCoord - .5;
          float ct = cos(vFlame.z), st = sin(vFlame.z);
          p = mat2(ct, -st, st, ct) * p;
          float halo = exp(-24.0 * dot(p,p)) * (1.0 - smoothstep(.34,.5,length(p)));
          float quill = 1.0 - smoothstep(.12,.95,abs(p.x) * (5.0 + 13.0 * abs(p.y)) + abs(p.y)*2.1);
          vec3 c = mix(vec3(1.0,.145,.015), vec3(1.0,.80,.39), quill * .86 + .14);
          gl_FragColor = vec4(c, (halo * .38 + quill * .91) * vFlame.y);
          #include <encodings_fragment>
        }`,
    });
    const mesh = new T.Points(geometry, material);
    mesh.frustumCulled = false; mesh.renderOrder = idle ? 2 : 6;
    return { mesh, p, a };
  }

  function ring() {
    const mesh = new T.Mesh(new T.RingGeometry(.67, 1, 96), new T.ShaderMaterial({
      side: T.DoubleSide, transparent: true, depthWrite: false, blending: T.AdditiveBlending,
      uniforms: { uAge: { value: 0 }, uAlpha: { value: 0 } },
      vertexShader: `
        varying vec2 p;
        void main() { p = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        uniform float uAge, uAlpha;
        varying vec2 p;
        void main() {
          float angle = atan(p.y, p.x), r = length(p);
          float flow = sin(angle*16.0 + uAge*8.0) * .053 + sin(angle*29.0-uAge*13.0)*.024;
          float w = abs(r - .87 + flow);
          float body = 1.0 - smoothstep(.012, .12, w);
          float seam = exp(-72.0 * w);
          vec3 c = mix(vec3(.97,.087,.015), vec3(1.0,.76,.31), seam);
          gl_FragColor = vec4(c, body * uAlpha * (.44 + .56 * abs(sin(angle*9.0+uAge*5.0))));
          #include <encodings_fragment>
        }`,
    }));
    mesh.rotation.x = -Math.PI / 2;
    mesh.renderOrder = 4;
    return mesh;
  }

  function auraMap() {
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 96;
    const ctx = canvas.getContext('2d'), g = ctx.createRadialGradient(48, 48, 0, 48, 48, 48);
    g.addColorStop(0, '#FFFFFF'); g.addColorStop(.20, '#FFFFFF88'); g.addColorStop(.57, '#FFFFFF27'); g.addColorStop(1, '#FFFFFF00');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 96, 96);
    return new T.CanvasTexture(canvas);
  }

  function idleEmbers() {
    const count = 26, { mesh, p, a } = emberCloud(count, true);
    mesh.name = 'phoenix-embers';
    return {
      mesh,
      step(t) {
        for (let i = 0; i < count; i++) {
          const u = (t * (.46 + .14 * Math.sin(i)) + i * .618) % 1, angle = i * 2.4 + t * .62;
          const z = -2.68 + i * .161, r = (.24 + .44 * Math.sin(i * .68) ** 2) * (1 + .26 * u);
          p.setXYZ(i, Math.cos(angle) * r, .25 + u * (.62 + .26 * Math.sin(i * .28)), z + .36 * Math.sin(angle) * u);
          a.setXYZ(i, 3.5 + (i % 4) * 1.05, .8 * Math.sin(Math.PI * u) ** 1.5, angle);
        }
        p.needsUpdate = a.needsUpdate = true;
      },
    };
  }
  function footprints(scene) {
    const count = 40, { mesh, p, a } = emberCloud(count, true);
    const pool = Array.from({ length: count }, () => ({ t: -10, x: 0, y: 0, z: 0 }));
    let cursor = 0;
    mesh.name = 'phoenix-footprints'; mesh.visible = false; scene.add(mesh);
    return {
      add(at, t) {
        for (let i = 0; i < 3; i++) {
          const part = pool[cursor++ % count];
          part.t = t; part.x = at.x; part.y = at.y; part.z = at.z;
        }
      },
      step(t) {
        let visible = false;
        pool.forEach((part, i) => {
          const age = (t - part.t) / .78;
          const fade = age < 1 ? (1 - age) ** 1.8 : 0;
          const angle = i * 2.39996;
          p.setXYZ(i, part.x + Math.cos(angle) * .23 * age, part.y + .38 * Math.min(1, age), part.z + Math.sin(angle) * .23 * age);
          a.setXYZ(i, 5.5 + (i % 3) * 1.3, fade, angle);
          visible ||= fade > 0;
        });
        mesh.visible = visible;
        if (visible) p.needsUpdate = a.needsUpdate = true;
      },
      dispose() { scene.remove(mesh); mesh.geometry.dispose(); mesh.material.dispose(); },
    };
  }

  function create(scene) {
    const effect = new T.Group(); effect.name = 'phoenix-show'; effect.visible = false; scene.add(effect);
    const clock = { value: 0 }, alpha = { value: 0 }, energy = { value: 0 };
    const material = featherMaterial(clock, alpha, energy), geometry = wingGeometry(), bird = new T.Group();
    const wings = [-1, 1].map(side => {
      const pivot = new T.Group(), mesh = new T.Mesh(geometry, material);
      mesh.renderOrder = 5; mesh.frustumCulled = false;
      pivot.add(mesh); pivot.position.x = side * .10; bird.add(pivot); return { side, pivot };
    });
    const body = new T.Mesh(feathers([
      [0,.91,.26,0,-.65,-.25,.32,1.30], [0,.63,.31,-.12,1.17,.06,.18,1.09],
      [.02,.86,.35,.24,1.05,.39,.09,1.25], [0,.05,-.22,-.03,-1.81,-1.20,.18,.99],
      [-.09,-.04,-.25,-.66,-1.68,-.93,.17,.88], [.09,-.04,-.25,.66,-1.68,-.93,.17,.88],
    ]), material);
    body.renderOrder = 6; body.visible = false; bird.add(body); effect.add(bird);
    const rings = [ring(), ring(), ring()];
    rings.forEach((mesh, i) => { mesh.position.y = .024 * i; effect.add(mesh); });
    const count = 138, { mesh: embers, p, a } = emberCloud(count);
    effect.add(embers);
    const tex = auraMap();
    const makeGlow = color => new T.Sprite(new T.SpriteMaterial({
      map: tex, color, transparent: true, blending: T.AdditiveBlending, opacity: 0, depthWrite: false,
    }));
    const haze = makeGlow('#FF5A26'), flare = makeGlow('#FFD18A');
    haze.position.set(0, 1.42, -1.42); haze.scale.set(9, 5.4, 1); haze.renderOrder = 4;
    flare.position.set(0, .88, .45); flare.renderOrder = 7;
    effect.add(haze, flare);
    const light = new T.PointLight('#FF7035', 0, 8, 2); light.position.set(0, 1.2, .38); effect.add(light);
    let seed = 19191;
    const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
    const sparks = Array.from({ length: count }, () => [random(), random(), random(), random()]);

    function step(t, x, y, z, yaw, scale, unveil = 1) {
      effect.visible = true; effect.position.set(x, y, z); effect.rotation.y = yaw; effect.scale.setScalar(scale);
      const f = phase(t);
      clock.value = t; energy.value = f.heat;
      alpha.value = ease((t - .98) / .64) * f.after * unveil;
      bird.visible = alpha.value > 0;
      bird.position.set(0, .61 + f.flight * 2.27, .46 - 3.20 * f.flight);
      bird.rotation.x = -.30 * f.flight;
      bird.scale.setScalar(1 - .24 * f.flight);
      body.visible = t >= BIRTH.flight;
      const spread = f.open * unveil;
      for (const { side, pivot } of wings) {
        pivot.scale.set(side * (.32 + .68 * spread), .75 + .25 * spread, 1);
        pivot.rotation.set(0, side * (.43 - .39 * spread), side * (-1.17 * (1 - spread) + .16 + f.flutter - .42 * f.beat));
      }
      rings.forEach((wave, i) => {
        const time = i === 2 ? BIRTH.flight : BIRTH.beat + i * .24, age = (t - time) / 1.46;
        wave.visible = age >= 0 && age < 1;
        if (!wave.visible) return;
        wave.scale.setScalar(.32 + (i === 2 ? 3.24 : 4.65) * (1 - (1 - age) ** 2));
        wave.material.uniforms.uAge.value = age;
        wave.material.uniforms.uAlpha.value = ease(age * 16) * (1 - age) ** 1.1 * (i === 1 ? .73 : 1);
      });
      const age = t - BIRTH.beat;
      sparks.forEach(([rand, spin, speed, fall], i) => {
        const angle = spin * Math.PI * 2;
        if (age < 0) {
          const orbit = (t * (.51 + speed * .22) + rand) % 1, turn = angle + 4.2 * orbit;
          const r = (.38 + speed * .85) * (1.3 - orbit);
          p.setXYZ(i, Math.cos(turn) * r, .16 + orbit * 1.65, Math.sin(turn) * r);
          a.setXYZ(i, 3 + fall * 7, .85 * f.charge * Math.sin(Math.PI * orbit), -turn);
          return;
        }
        const big = i % 4 === 0, k = Math.max(0, age - rand * .37 - (big ? 1.05 : 0));
        const r = .16 + k * (.75 + 1.13 * speed) * (1 - .077 * k), wingTip = big ? (.8 + 2.7 * speed) * (i % 8 < 4 ? -1 : 1) : 0;
        const height = (big ? .94 + 1.57 * fall : .44) + k * (1.32 + 1.12 * fall) - (big ? .65 : .64) * k * k;
        p.setXYZ(i, wingTip + Math.cos(angle + .28 * k) * r, Math.max(.052, height), Math.sin(angle + .42 * k) * r);
        a.setXYZ(i, big ? 15.5 + fall * 12 : 3.4 + fall * 6.6,
          ease(k * 11) * (1 - ease((k - (big ? 1.38 : .45)) / 1.28)) * clamp(height * 4) * f.after,
          angle + k * (big ? 1.7 : .65));
      });
      p.needsUpdate = a.needsUpdate = true;
      haze.material.opacity = (.18 * f.charge + .25 * f.open * f.after);
      flare.material.opacity = .64 * f.beat + .22 * f.charge;
      flare.scale.set(2.35 + f.beat * 1.3, 1.80 + f.beat * .66, 1);
      light.intensity = (2.8 * f.heat + 1.6 * f.beat) * scale * scale;
      return f;
    }
    function hide() { effect.visible = false; light.intensity = 0; }
    function dispose() {
      scene.remove(effect);
      geometry.dispose(); body.geometry.dispose(); material.dispose();
      for (const r of rings) { r.geometry.dispose(); r.material.dispose(); }
      embers.geometry.dispose(); embers.material.dispose(); tex.dispose();
      haze.material.dispose(); flare.material.dispose();
    }
    return { step, hide, dispose };
  }
  root.LeopaPhoenixFX = { BIRTH, phase, idleEmbers, footprints, create };
})(window);

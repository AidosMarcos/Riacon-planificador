(function () {
  'use strict';
  const S = window.Salao, E = S.env, THREE = E.THREE;
  const { scene, camera, canvas, orbit, std, mergeGeos, M, COL, KX, KZ } = E;
  // o planeador trabalha em metros reais; o edifício é descrito em coordenadas de desenho (x × KX, z × KZ)
  const HX = E.HX * KX, HZ = E.HZ * KZ;
  const $ = id => document.getElementById(id);

  /* ================= Tipos de mesa =================
     As mesas que o salão tem. "long" = cadeiras por lado comprido, "ends" = uma cadeira em cada topo. */
  const CH = 0.24; // distância da borda da mesa ao centro da cadeira
  const TYPES = {
    r10: { name: 'Redonda Ø1,80 m', short: 'Redonda', shape: 'round', R: 0.9, n: 10 },
    oval6: { name: 'Oval 1,80 × 1,20 m', short: 'Oval', shape: 'oval', w: 1.8, d: 1.2, long: 2, ends: true },
    re4: { name: 'Retangular 1,80 × 0,70 m', short: 'Retangular 1,80', shape: 'rect', w: 1.8, d: 0.7, long: 2 },
    // 8 lugares frente a frente: 4 de cada lado, nenhum nos topos (por isso encosta pelas pontas, como a de 1,80)
    re8: { name: 'Retangular 3,00 × 0,90 m', short: 'Retangular 3,00', shape: 'rect', w: 3.0, d: 0.9, long: 4 },
    buffet: { name: 'Apoio / buffet 2,40 × 0,90 m', short: 'Apoio / buffet', shape: 'rect', w: 2.4, d: 0.9 },
    // estante de plástico preto com 6 prateleiras (40 cm entre elas): sem cadeiras, encosta a outras por qualquer lado
    shelf: { name: 'Estante 6 prateleiras 0,60 × 0,30 m', short: 'Estante', shape: 'rect', w: 0.6, d: 0.3, h: 2.12, shelf: true, levels: 6, note: '6 prateleiras' },
    // baia de fita retrátil: w = distância entre os dois postes, d = diâmetro da base
    barrier: { name: 'Baia com fita de 2,00 m', short: 'Baia', shape: 'rect', w: 2.0, d: 0.36, h: 1.0, barrier: true, note: 'fita de 2 m' }
  };
  const TYPE_ORDER = ['r10', 'oval6', 're4', 're8', 'buffet', 'shelf', 'barrier'];
  const BASE_R = 0.18;                                   // raio da base redonda dos postes das baias
  const REMOVED = new Set(['cock']);   // tipos retirados do inventário: saem dos planos ao abrir
  // tipos de versões anteriores → equivalente mais próximo do inventário real
  const LEGACY = { r8: 'r10', q4: 're4', re6: 're4', imp: 're8', honra: 're8' };
  // só chaves próprias: um ficheiro com o tipo "constructor" não pode passar por válido
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const fixType = t => has(TYPES, t) ? t : has(LEGACY, t) ? LEGACY[t] : 'r10';

  // posições locais das cadeiras [x, z, rotação] (frente da cadeira = +z local)
  function chairLayout(T) {
    const out = [];
    if (T.shape === 'round') {
      for (let i = 0; i < T.n; i++) { const a = (i / T.n) * Math.PI * 2; out.push([Math.sin(a) * (T.R + CH), Math.cos(a) * (T.R + CH), a + Math.PI]); }
      return out;
    }
    const sideRow = (n, z, ry) => { for (let i = 0; i < n; i++) out.push([((i + 0.5) / n - 0.5) * T.w, z, ry]); };
    if (T.long) { sideRow(T.long, T.d / 2 + CH, Math.PI); sideRow(T.long, -T.d / 2 - CH, 0); }
    if (T.back) sideRow(T.back, -T.d / 2 - CH, 0);
    if (T.ends) { out.push([T.w / 2 + CH, 0, -Math.PI / 2], [-T.w / 2 - CH, 0, Math.PI / 2]); }
    return out;
  }
  // área ocupada (mesa + cadeiras), em coordenadas locais. Recalculada sempre que as medidas de um tipo mudam.
  function computeType(k) {
    const T = TYPES[k];
    T.key = k; T.h = T.h || 0.76; T.chairs = chairLayout(T); T.seats = T.chairs.length; T.parts = null;
    if (T.shape === 'round') { T.fp = { kind: 'c', r: T.R + (T.seats ? CH + 0.24 : 0.05) }; return; }
    let x0 = -T.w / 2, x1 = T.w / 2, z0 = -T.d / 2, z1 = T.d / 2;
    T.chairs.forEach(([x, z]) => { x0 = Math.min(x0, x - 0.24); x1 = Math.max(x1, x + 0.24); z0 = Math.min(z0, z - 0.24); z1 = Math.max(z1, z + 0.24); });
    T.fp = { kind: 'b', cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, hw: (x1 - x0) / 2 + 0.05, hd: (z1 - z0) / 2 + 0.05 };
    if (T.shape !== 'rect') return;
    // retangulares: para conflitos, o tampo + uma faixa só nos lados que têm cadeiras.
    // Um lado sem cadeiras pode encostar a outra mesa (o tampo encolhe 1 cm para o contacto não contar).
    const zone = CH + 0.24 + 0.05;
    T.parts = [{ cx: 0, cz: 0, hw: T.w / 2 - 0.01, hd: T.d / 2 - 0.01 }];
    const side = T.chairs.filter(([, z]) => Math.abs(z) > T.d / 2), ends = T.chairs.filter(([x]) => Math.abs(x) > T.w / 2);
    if (side.length) {
      const hw = Math.max(...side.map(([x]) => Math.abs(x))) + 0.27;
      [-1, 1].forEach(sg => { if (side.some(([, z]) => Math.sign(z) === sg)) T.parts.push({ cx: 0, cz: sg * (T.d / 2 + zone / 2), hw, hd: zone / 2 }); });
    }
    [-1, 1].forEach(sg => { if (ends.some(([x]) => Math.sign(x) === sg)) T.parts.push({ cx: sg * (T.w / 2 + zone / 2), cz: 0, hw: zone / 2, hd: 0.27 }); });
    if (T.barrier) {
      // de base a base (os postes estão nas pontas de w); baias não entram em conflito umas com as outras
      T.fp = { kind: 'b', cx: 0, cz: 0, hw: T.w / 2 + BASE_R + 0.02, hd: BASE_R + 0.02 };
      T.parts = [{ cx: 0, cz: 0, hw: T.w / 2 + BASE_R - 0.01, hd: BASE_R - 0.01 }];
    }
  }
  TYPE_ORDER.forEach(computeType);

  /* ================= Medidas configuráveis =================
     Cada tipo guarda as suas medidas (em metros); a zona "Medidas das peças" altera-as para todos os planos.
     Os valores de origem ficam em DEFAULT_DIMS e são o que se repõe. */
  const dimsOf = T => {
    const o = T.shape === 'round' ? { d: T.R * 2, h: T.h } : T.barrier ? { w: T.w, h: T.h } : { w: T.w, d: T.d, h: T.h };
    if (T.shelf) o.levels = T.levels;
    return o;
  };
  const DEFAULT_DIMS = {}; TYPE_ORDER.forEach(k => { DEFAULT_DIMS[k] = dimsOf(TYPES[k]); });
  // campos do formulário: [chave, rótulo, mínimo, máximo] (cm), ou contagem
  const LEN = (key, label, min, max) => ({ key, label, min, max, unit: 'cm' });
  const FIELDS = {
    r10: [LEN('d', 'Diâmetro', 60, 300), LEN('h', 'Altura', 40, 130)],
    oval6: [LEN('w', 'Comprimento', 60, 400), LEN('d', 'Largura', 40, 250), LEN('h', 'Altura', 40, 130)],
    re4: [LEN('w', 'Comprimento', 40, 400), LEN('d', 'Largura', 30, 200), LEN('h', 'Altura', 40, 130)],
    re8: [LEN('w', 'Comprimento', 40, 600), LEN('d', 'Largura', 30, 200), LEN('h', 'Altura', 40, 130)],
    buffet: [LEN('w', 'Comprimento', 40, 600), LEN('d', 'Largura', 30, 200), LEN('h', 'Altura', 40, 130)],
    shelf: [LEN('w', 'Largura', 30, 300), LEN('d', 'Profundidade', 20, 120), LEN('h', 'Altura', 50, 300), { key: 'levels', label: 'Prateleiras', min: 2, max: 10, unit: '' }],
    barrier: [LEN('w', 'Fita (entre postes)', 50, 500), LEN('h', 'Altura', 60, 150)]
  };
  const m2 = v => v.toFixed(2).replace('.', ',');
  const mShort = v => String(+v.toFixed(2)).replace('.', ',');
  function nameType(k) {
    const T = TYPES[k];
    if (k === 'r10') { T.name = `Redonda Ø${m2(T.R * 2)} m`; T.short = 'Redonda'; }
    else if (k === 'oval6') { T.name = `Oval ${m2(T.w)} × ${m2(T.d)} m`; T.short = 'Oval'; }
    else if (k === 're4' || k === 're8') { T.name = `Retangular ${m2(T.w)} × ${m2(T.d)} m`; T.short = `Retangular ${m2(T.w)}`; }
    else if (k === 'buffet') { T.name = `Apoio / buffet ${m2(T.w)} × ${m2(T.d)} m`; T.short = 'Apoio / buffet'; }
    else if (k === 'shelf') { T.name = `Estante ${T.levels} prateleiras ${m2(T.w)} × ${m2(T.d)} m`; T.short = 'Estante'; T.note = `${T.levels} prateleiras`; }
    else if (k === 'barrier') { T.name = `Baia com fita de ${m2(T.w)} m`; T.short = 'Baia'; T.note = `fita de ${mShort(T.w)} m`; }
  }
  // aplica medidas (em metros) a um tipo; devolve true se alguma coisa mudou
  function applyDims(k, dims) {
    const T = TYPES[k], before = JSON.stringify(dimsOf(T));
    if (T.shape === 'round') T.R = dims.d / 2; else { T.w = dims.w; if (!T.barrier) T.d = dims.d; }
    T.h = dims.h; if (T.shelf) T.levels = dims.levels;
    nameType(k); computeType(k);
    const changed = JSON.stringify(dimsOf(T)) !== before;
    if (changed) delete geoCache[k];
    return changed;
  }

  /* ================= Geometria por tipo (criada uma vez) ================= */
  const chairMat = std(COL.chair, { roughness: 0.6 });
  const shelfMat = std(0x1d1e22, { roughness: 0.5 });   // plástico preto
  const barrierMat = std(0x16171a, { roughness: 0.45, metalness: 0.2 });
  const cushMat = std(0x3a3c44, { roughness: 0.9 });
  const vaseMat = std(0xdfe8e6, { roughness: 0.1, transparent: true, opacity: 0.45 });
  const branchMat = std(0x3a2a1e, { roughness: 0.9 });
  const PRINTS = [0xd9772b, 0x2f7e86, 0x8d3f7a, 0xc9a13a];
  const printMats = PRINTS.map(c => std(c, { roughness: 0.9 }));
  const geoCache = {};
  /* Toalha: tampo + saia com pregas que nascem na aresta e abrem até ao chão.
     pts = contorno [x, z, nx, nz]; flare = quanto a bainha se afasta do tampo. */
  function clothGeo(pts, h, flare) {
    const n = pts.length, pos = [], idx = [], rows = [[0, 0], [0.03, 0.12], [0.35, 0.5], [1, 1]];
    let per = 0; const along = pts.map((p, i) => { if (i) per += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]); return per; });
    per += Math.hypot(pts[0][0] - pts[n - 1][0], pts[0][1] - pts[n - 1][1]);
    const folds = Math.round(per / 0.23), w = Math.PI * 2 / per;
    rows.forEach(([v, k]) => pts.forEach(([x, z, nx, nz], i) => {
      const a = along[i] * w, f = 0.5 + 0.5 * Math.sin(a * folds + 1.3 * Math.sin(a * 5) + 0.9 * Math.sin(a * 3 + 1));
      const o = k * (flare * 0.35 + flare * 0.65 * f - 0.035 * (1 - f));
      pos.push(x + nx * o, h * (1 - v) + (v === 1 ? 0.004 : 0), z + nz * o);
    }));
    for (let r = 0; r < rows.length - 1; r++) for (let i = 0; i < n; i++) {
      const a = r * n + i, b = r * n + (i + 1) % n; idx.push(a, a + n, b, b, a + n, b + n);
    }
    const c = pos.length / 3;                       // o tampo repete a aresta para ficar com a normal para cima
    pts.forEach(([x, z]) => pos.push(x, h, z)); pos.push(0, h, 0);
    for (let i = 0; i < n; i++) idx.push(c + i, c + (i + 1) % n, c + n);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
  }
  function geoFor(key) {
    if (geoCache[key]) return geoCache[key];
    const T = TYPES[key], G = {};
    if (T.shape === 'round' || T.shape === 'oval') {
      const a = T.shape === 'round' ? T.R : T.w / 2, b = T.shape === 'round' ? T.R : T.d / 2, n = 120;
      G.cloth = clothGeo(Array.from({ length: n }, (_, i) => {
        const t = i / n * Math.PI * 2, nx = Math.sin(t) / a, nz = Math.cos(t) / b, l = Math.hypot(nx, nz);
        return [Math.sin(t) * a, Math.cos(t) * b, nx / l, nz / l];
      }), T.h, 0.07);
    } else if (T.barrier) {
      // dois postes com base redonda e cabeça, e a fita esticada entre eles
      const parts = [], L = T.w / 2;
      [-L, L].forEach(x => {
        const base = new THREE.CylinderGeometry(BASE_R, BASE_R + 0.01, 0.035, 28); base.translate(x, 0.0175, 0);
        const post = new THREE.CylinderGeometry(0.03, 0.03, T.h - 0.12, 14); post.translate(x, 0.035 + (T.h - 0.12) / 2, 0);
        const head = new THREE.CylinderGeometry(0.042, 0.036, 0.09, 14); head.translate(x, T.h - 0.04, 0);
        parts.push({ geo: base }, { geo: post }, { geo: head });
      });
      const belt = new THREE.BoxGeometry(T.w, 0.05, 0.006); belt.translate(0, T.h - 0.07, 0);
      parts.push({ geo: belt });
      G.cloth = mergeGeos(parts); G.mat = barrierMat;
    } else if (T.shelf) {
      // 4 montantes + tabuleiros com rebordo + pés, numa só geometria
      const B = new THREE.BoxGeometry(1, 1, 1), parts = [], p = 0.045, hx = T.w / 2 - p / 2, hz = T.d / 2 - p / 2;
      [[-hx, -hz], [hx, -hz], [-hx, hz], [hx, hz]].forEach(([x, z]) => {
        parts.push({ geo: B, matrix: M(x, T.h / 2 + 0.02, z, 0, 0, 0, p, T.h - 0.04, p) });
        parts.push({ geo: B, matrix: M(x, 0.01, z, 0, 0, 0, p + 0.02, 0.02, p + 0.02) });   // pé
      });
      // tabuleiros igualmente espaçados entre 10 cm do chão e o topo (com 2,12 m e 6 prateleiras dá os 40 cm originais)
      Array.from({ length: T.levels }, (_, i) => i === T.levels - 1 ? T.h - 0.02 : 0.1 + i * (T.h - 0.12) / (T.levels - 1)).forEach(y => {
        parts.push({ geo: B, matrix: M(0, y, 0, 0, 0, 0, T.w, 0.025, T.d) });                // tabuleiro
        parts.push({ geo: B, matrix: M(0, y - 0.03, T.d / 2 - 0.01, 0, 0, 0, T.w, 0.06, 0.02) });   // rebordo da frente
        parts.push({ geo: B, matrix: M(0, y - 0.03, -T.d / 2 + 0.01, 0, 0, 0, T.w, 0.06, 0.02) });  // rebordo de trás
      });
      G.cloth = mergeGeos(parts); G.mat = shelfMat;
    } else {
      // contorno retangular de cantos redondos, com pontos a cada ~5 cm para as pregas da toalha
      const r = 0.05, hw = T.w / 2 - r, hd = T.d / 2 - r, pts = [];
      [[hw, hd, 0], [hw, -hd, 1], [-hw, -hd, 2], [-hw, hd, 3]].forEach(([cx, cz, q]) => {
        for (let i = 0; i <= 3; i++) { const t = (q + i / 3) * Math.PI / 2; pts.push([cx + Math.sin(t) * r, cz + Math.cos(t) * r, Math.sin(t), Math.cos(t)]); }
        const [nx, nz] = [[1, 0], [0, -1], [-1, 0], [0, 1]][q], len = q % 2 ? 2 * hw : 2 * hd, m = Math.round(len / 0.05);
        const ex = cx + nx * r, ez = cz + nz * r, [tx, tz] = [[0, -1], [-1, 0], [0, 1], [1, 0]][q];
        for (let i = 1; i < m; i++) pts.push([ex + tx * len * i / m, ez + tz * len * i / m, nx, nz]);
      });
      G.cloth = clothGeo(pts, T.h, 0.025);         // abre pouco: estas mesas encostam umas às outras
    }
    if (T.seats) {
      G.wood = mergeGeos(T.chairs.map(([x, z, r]) => ({ geo: E.chairWood, matrix: M(x, 0, z, r) })));
      G.cush = mergeGeos(T.chairs.map(([x, z, r]) => ({ geo: E.chairCushion, matrix: M(x, 0, z, r) })));
    }
    // sombra de contacto e anel de seleção com a forma da área ocupada
    const fp = T.fp;
    if (fp.kind === 'c') {
      G.shadow = [fp.r * 2 + 0.5, fp.r * 2 + 0.5, 0, 0];
      G.ring = new THREE.RingGeometry(fp.r, fp.r + 0.12, 56); G.ring.rotateX(-Math.PI / 2);
      G.ghost = new THREE.CircleGeometry(fp.r, 40); G.ghost.rotateX(-Math.PI / 2);
    } else {
      G.shadow = [fp.hw * 2 + 0.6, fp.hd * 2 + 0.6, fp.cx, fp.cz];
      const s = new THREE.Shape(), a = fp.hw + 0.12, b = fp.hd + 0.12;
      s.moveTo(-a, -b); s.lineTo(a, -b); s.lineTo(a, b); s.lineTo(-a, b); s.lineTo(-a, -b);
      const hole = new THREE.Path(); hole.moveTo(-fp.hw, -fp.hd); hole.lineTo(-fp.hw, fp.hd); hole.lineTo(fp.hw, fp.hd); hole.lineTo(fp.hw, -fp.hd); hole.lineTo(-fp.hw, -fp.hd);
      s.holes.push(hole);
      G.ring = new THREE.ShapeGeometry(s); G.ring.rotateX(-Math.PI / 2); G.ring.translate(fp.cx, 0, fp.cz);
      G.ghost = new THREE.PlaneGeometry(fp.hw * 2, fp.hd * 2); G.ghost.rotateX(-Math.PI / 2); G.ghost.translate(fp.cx, 0, fp.cz);
    }
    // centros de mesa: tecido estampado + jarra + ramos (vários ao longo das mesas compridas)
    if (T.seats) {
      const spots = T.shape === 'round' || T.w < 3 ? [0] : [-T.w / 3, 0, T.w / 3];
      const parts = [], r = mulberry(key.length * 97), up = new THREE.Vector3(0, 1, 0);
      const twigGeo = new THREE.CylinderGeometry(0.55, 1, 1, 4, 1, true);
      const twig = (a, b, t) => {
        const d = b.clone().sub(a), l = d.length();
        parts.push({ geo: twigGeo, matrix: new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(up, d.normalize()), new THREE.Vector3(t, l, t)) });
      };
      spots.forEach(sx => {
        for (let b = 0; b < 4; b++) {
          const a = r() * Math.PI * 2, h = 0.45 + r() * 0.3, s2 = 0.1 + r() * 0.12, y0 = T.h + 0.03;
          const base = new THREE.Vector3(sx, y0, 0), mid = new THREE.Vector3(sx + Math.sin(a) * s2 * 0.5, y0 + h * 0.55, Math.cos(a) * s2 * 0.5);
          twig(base, mid, 0.007); twig(mid, new THREE.Vector3(sx + Math.sin(a) * s2, y0 + h, Math.cos(a) * s2), 0.005);
          for (let k = 0; k < 2; k++) {
            const a2 = a + (r() - 0.5) * 2.4, l = 0.1 + r() * 0.12;
            twig(mid, new THREE.Vector3(mid.x + Math.sin(a2) * l, mid.y + l * (0.6 + r()), mid.z + Math.cos(a2) * l), 0.0035);
          }
        }
      });
      G.branches = mergeGeos(parts);
      G.spots = spots;
    }
    return (geoCache[key] = G);
  }
  function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  const napkinGeo = new THREE.BoxGeometry(0.34, 0.025, 0.34);
  const vaseGeo = new THREE.CylinderGeometry(0.06, 0.05, 0.26, 12); vaseGeo.translate(0, 0.13, 0);

  const ringMat = new THREE.MeshBasicMaterial({ color: 0xd5aa56, transparent: true, opacity: 0.95, depthWrite: false });
  const ringBad = new THREE.MeshBasicMaterial({ color: 0xd6453a, transparent: true, opacity: 0.95, depthWrite: false });
  const ghostMat = new THREE.MeshBasicMaterial({ color: 0xd5aa56, transparent: true, opacity: 0.35, depthWrite: false });
  const ghostBad = new THREE.MeshBasicMaterial({ color: 0xd6453a, transparent: true, opacity: 0.35, depthWrite: false });
  const noRay = () => {};

  // etiquetas numéricas (só no modo de planeamento)
  const labelTex = {};
  function labelMaterial(n) {
    if (!labelTex[n]) {
      const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d', { willReadFrequently: true });
      g.fillStyle = 'rgba(34,37,46,0.92)'; g.beginPath(); g.arc(64, 64, 56, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#d5aa56'; g.lineWidth = 6; g.stroke();
      g.fillStyle = '#f5f3ee'; g.font = '600 58px "Instrument Sans", system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(String(n), 64, 68);
      const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding;
      labelTex[n] = new THREE.SpriteMaterial({ map: t, depthTest: false, depthWrite: false });
    }
    return labelTex[n];
  }

  /* ================= Geometria do salão para regras de colocação ================= */
  const GAL = 1;                       // d.lvl: 0 (ou ausente) = rés-do-chão, 1 = galeria
  function groundAt(wx, wz, lvl) {
    if (lvl === GAL) return E.GAL_Y;
    const x = wx / KX, z = wz / KZ;
    let best = 0;
    for (const s of E.surfaces) {
      if (!s.solid || E.inStairs(x, z) || !s.c(x, z)) continue;
      const h = s.h(x, z); if (h < 1 && h > best) best = h;
    }
    return best;
  }
  const scaleShape = o => o.kind === 'c' ? { ...o, x: o.x * KX, z: o.z * KZ, r: o.r }
    : { ...o, x: o.x * KX, z: o.z * KZ, hw: o.hw * KX, hd: o.hd * KZ };
  const obstaclesD = [
    ...E.colPos.map(([x, z]) => ({ kind: 'c', x, z, r: 0.3 })),
    obb(0, -16.6, E.BAR_HW + 0.3, 1.4, 0),                             // balcão do bar
    obb(E.HX - 0.6, E.WC_DOOR_Z, 0.6, 0.9, 0)                          // passagem da casa de banho
    // a porta principal fica livre de propósito: pode receber a receção / check-in
  ];
  // lanços curvos (metros reais): sequência de círculos ao longo do arco, cobre a ferradura com rigor
  const flightCircles = [];
  [-1, 1].forEach(sg => {
    const rm = (E.FL_R1 + E.FL_R2) / 2, rr = (E.FL_R2 - E.FL_R1) / 2 + 0.2, n = 12;
    for (let i = 0; i <= n; i++) {
      const a = E.FL_A0 + (E.FL_A1 - E.FL_A0) * i / n;
      flightCircles.push({ kind: 'c', x: sg * rm * Math.sin(a), z: E.ST_ZC + rm * Math.cos(a), r: rr });
    }
  });
  // escadas dos cantos (metros reais)
  const cornerBoxes = E.CORNER_STAIRS.map(c => obb((c.x0 + c.x1) / 2, (c.z0 + c.z1) / 2, (c.x1 - c.x0) / 2, (c.z1 - c.z0) / 2, 0));
  const obstacles = obstaclesD.map(scaleShape).concat(flightCircles, cornerBoxes);
  // na galeria só as colunas atravessam o piso; o resto do contorno é verificado por galleryFits
  const obstaclesUp = E.colPos.map(([x, z]) => scaleShape({ kind: 'c', x, z, r: 0.3 }));
  const lvlOf = d => d.lvl === GAL ? GAL : 0;
  // a área ocupada tem de caber toda na galeria (pontos do contorno dentro do piso de cima)
  function galleryFits(f) {
    const pts = [];
    if (f.kind === 'c') { pts.push([f.x, f.z]); for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; pts.push([f.x + Math.cos(a) * f.r, f.z + Math.sin(a) * f.r]); } }
    else {
      for (const i of [-1, -0.5, 0, 0.5, 1]) for (const j of [-1, -0.5, 0, 0.5, 1]) {
        if (Math.abs(i) < 1 && Math.abs(j) < 1 && (i || j)) continue;
        pts.push([f.x + f.ux * f.hw * i + f.vx * f.hd * j, f.z + f.uz * f.hw * i + f.vz * f.hd * j]);
      }
    }
    return pts.every(([x, z]) => E.inGalleryW(x, z));
  }
  // fs = lista de formas de uma peça (ver footprint)
  function badPlace(fs, lvl) {
    if (lvl === GAL) return fs.some(f => !galleryFits(f) || obstaclesUp.some(o => overlap(f, o)));
    return fs.some(f => outsideHall(f) || obstacles.some(o => overlap(f, o)));
  }
  // a meio de um degrau: a área ocupada (com cadeiras) apanha dois níveis do rés-do-chão. Mede o contorno a cada 25 cm
  // no máximo e 2 cm para dentro, para que encostar a peça à aresta não conte.
  function onStep(fs, lvl) {
    if (lvl === GAL) return false;
    let level0 = null;
    const differs = (x, z) => {
      if (Math.abs(x) >= HX || Math.abs(z) >= HZ) return false;             // fora do salão já é conflito
      const h = groundAt(x, z, 0); if (level0 === null) { level0 = h; return false; }
      return Math.abs(h - level0) > 0.01;
    };
    return fs.some(f => {
      if (differs(f.x, f.z)) return true;
      if (f.kind === 'c') {
        const r = f.r - 0.02, n = Math.max(12, Math.ceil(2 * Math.PI * r / 0.25));
        for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; if (differs(f.x + Math.cos(a) * r, f.z + Math.sin(a) * r)) return true; }
        return false;
      }
      const hw = Math.max(0, f.hw - 0.02), hd = Math.max(0, f.hd - 0.02), at = (i, j) => differs(f.x + f.ux * hw * i + f.vx * hd * j, f.z + f.uz * hw * i + f.vz * hd * j);
      const nw = Math.ceil(2 * hw / 0.25) || 1, nd = Math.ceil(2 * hd / 0.25) || 1;
      for (let i = 0; i <= nw; i++) if (at(2 * i / nw - 1, -1) || at(2 * i / nw - 1, 1)) return true;
      for (let j = 1; j < nd; j++) if (at(-1, 2 * j / nd - 1) || at(1, 2 * j / nd - 1)) return true;
      return false;
    });
  }
  const overlapAny = (A, B) => A.some(a => B.some(b => overlap(a, b)));
  function obb(x, z, hw, hd, rot) {
    const c = Math.cos(rot), s = Math.sin(rot);
    return { kind: 'b', x, z, hw, hd, ux: c, uz: -s, vx: s, vz: c };
  }
  // área ocupada em coordenadas do mundo: lista de formas (círculo, ou retângulos orientados)
  function footprint(d) {
    const T = TYPES[d.type], fp = T.fp;
    if (fp.kind === 'c') return [{ kind: 'c', x: d.x, z: d.z, r: fp.r }];
    const c = Math.cos(d.rot), s = Math.sin(d.rot);
    return (T.parts || [fp]).map(p => obb(d.x + p.cx * c + p.cz * s, d.z - p.cx * s + p.cz * c, p.hw, p.hd, d.rot));
  }
  // "íman": perto de outra mesa retangular do mesmo piso e com a mesma orientação (a menos de 90°),
  // encosta-a lado a lado e alinha-a pelo centro ou por uma das pontas
  function magnet(d, lvl, excl) {
    const T = TYPES[d.type]; if (T.shape !== 'rect') return;
    if (T.barrier) { barrierSnap(d, lvl, excl); return; }
    const TH = 0.35; let best = null, bestDist = Infinity;
    for (const o of plan.items) {
      if (o.id === d.id || lvlOf(o) !== lvl || (excl && excl.has(o.id))) continue;
      const U = TYPES[o.type]; if (U.shape !== 'rect') continue;
      let dr = d.rot - o.rot; dr = Math.atan2(Math.sin(dr), Math.cos(dr));
      const q = Math.round(dr / (Math.PI / 2)); if (Math.abs(dr - q * Math.PI / 2) > 0.01) continue;
      const sw = Math.abs(q) % 2 === 1, dw = (sw ? T.d : T.w) / 2, dd = (sw ? T.w : T.d) / 2, ow = U.w / 2, od = U.d / 2;
      const c = Math.cos(o.rot), s = Math.sin(o.rot), rx = d.x - o.x, rz = d.z - o.z;
      const lx = rx * c - rz * s, lz = rx * s + rz * c;       // posição no referencial da outra mesa
      const cand = [];
      const align = (v, half, own) => { for (const t of [0, half - own, own - half]) if (Math.abs(v - t) < TH) return t; return v; };
      if (Math.abs(Math.abs(lx) - (ow + dw)) < TH && Math.abs(lz) < od + dd) cand.push([Math.sign(lx) * (ow + dw), align(lz, od, dd), Math.abs(Math.abs(lx) - (ow + dw))]);
      if (Math.abs(Math.abs(lz) - (od + dd)) < TH && Math.abs(lx) < ow + dw) cand.push([align(lx, ow, dw), Math.sign(lz) * (od + dd), Math.abs(Math.abs(lz) - (od + dd))]);
      for (const [nx, nz, dist] of cand) if (dist < bestDist) { bestDist = dist; best = [o.x + nx * c + nz * s, o.z - nx * s + nz * c]; }
    }
    if (best) { d.x = Math.round(best[0] * 1000) / 1000; d.z = Math.round(best[1] * 1000) / 1000; }
    wallSnap(d);
  }
  // íman de parede: uma peça retangular alinhada com as paredes (0°/90°/180°/270°) que fique a menos de 35 cm
  // de uma parede do salão encosta-se a ela (fica a 1 cm, para não contar como conflito)
  const r3 = v => Math.round(v * 1000) / 1000;
  const barrierEnds = d => { const L = TYPES[d.type].w / 2, c = Math.cos(d.rot), s = Math.sin(d.rot); return [[d.x + c * L, d.z - s * L], [d.x - c * L, d.z + s * L]]; };
  // baias ligam-se pelos postes: o poste mais próximo de outra baia (a menos de 45 cm) passa a coincidir com o dela,
  // a qualquer ângulo (dá para fazer cantos). Sem outra baia perto, um poste junto à parede encosta a base à parede.
  function barrierSnap(d, lvl, excl) {
    const ends = barrierEnds(d);
    let best = null, bd = 0.45;
    for (const o of plan.items) {
      if (o.id === d.id || lvlOf(o) !== lvl || !TYPES[o.type].barrier || (excl && excl.has(o.id))) continue;
      for (const [px, pz] of barrierEnds(o)) for (const [ex, ez] of ends) {
        const dist = Math.hypot(px - ex, pz - ez);
        if (dist < bd) { bd = dist; best = [px - ex, pz - ez]; }
      }
    }
    if (best) { d.x = r3(d.x + best[0]); d.z = r3(d.z + best[1]); return; }
    for (const [ex] of ends) { const g = HX - BASE_R - 0.01 - Math.abs(ex); if (Math.abs(g) < 0.35) { d.x = r3(d.x + Math.sign(ex) * g); break; } }
    for (const [, ez] of ends) { const g = HZ - BASE_R - 0.01 - Math.abs(ez); if (Math.abs(g) < 0.35) { d.z = r3(d.z + Math.sign(ez) * g); break; } }
  }
  const bothBarriers = (a, b) => TYPES[a.type].barrier && TYPES[b.type].barrier;
  function wallSnap(d) {
    const T = TYPES[d.type]; if (T.shape !== 'rect' || T.barrier) return;
    const q = Math.round(d.rot / (Math.PI / 2)); if (Math.abs(d.rot - q * Math.PI / 2) > 0.01) return;
    const sw = Math.abs(q) % 2 === 1, ex = (sw ? T.d : T.w) / 2, ez = (sw ? T.w : T.d) / 2, TH = 0.35, GAP = 0.01;
    const gx = HX - (Math.abs(d.x) + ex), gz = HZ - (Math.abs(d.z) + ez);
    if (gx < TH && gx > -TH) d.x = Math.sign(d.x) * Math.round((HX - ex - GAP) * 1000) / 1000;
    if (gz < TH && gz > -TH) d.z = Math.sign(d.z) * Math.round((HZ - ez - GAP) * 1000) / 1000;
  }
  function overlap(a, b) {
    if (a.kind === 'c' && b.kind === 'c') return (a.x - b.x) ** 2 + (a.z - b.z) ** 2 < (a.r + b.r) ** 2;
    if (a.kind === 'b' && b.kind === 'c') return overlap(b, a);
    if (a.kind === 'c') {
      const dx = a.x - b.x, dz = a.z - b.z;
      const lx = Math.max(-b.hw, Math.min(b.hw, dx * b.ux + dz * b.uz));
      const lz = Math.max(-b.hd, Math.min(b.hd, dx * b.vx + dz * b.vz));
      const px = dx - (lx * b.ux + lz * b.vx), pz = dz - (lx * b.uz + lz * b.vz);
      return px * px + pz * pz < a.r * a.r;
    }
    // separação de eixos (SAT) entre dois retângulos orientados
    const dx = b.x - a.x, dz = b.z - a.z;
    for (const [nx, nz] of [[a.ux, a.uz], [a.vx, a.vz], [b.ux, b.uz], [b.vx, b.vz]]) {
      const ra = a.hw * Math.abs(a.ux * nx + a.uz * nz) + a.hd * Math.abs(a.vx * nx + a.vz * nz);
      const rb = b.hw * Math.abs(b.ux * nx + b.uz * nz) + b.hd * Math.abs(b.vx * nx + b.vz * nz);
      if (Math.abs(dx * nx + dz * nz) > ra + rb) return false;
    }
    return true;
  }
  function outsideHall(f) {
    const m = 0.005;
    if (f.kind === 'c') return Math.abs(f.x) + f.r > HX - m || Math.abs(f.z) + f.r > HZ - m;
    const ex = f.hw * Math.abs(f.ux) + f.hd * Math.abs(f.vx), ez = f.hw * Math.abs(f.uz) + f.hd * Math.abs(f.vz);
    return Math.abs(f.x) + ex > HX - m || Math.abs(f.z) + ez > HZ - m;
  }

  /* ================= Estado do plano ================= */
  // plano por defeito: uma peça de cada tipo no meio do salão, para se ver logo o que há e arrastar a partir daí
  const DEFAULT_ITEMS = (() => {
    const at = { r10: [-4.6, -5.5], oval6: [0, -5.5], re4: [4.4, -5.5], re8: [-4.4, -1.2], buffet: [0.2, -1.2], shelf: [3.6, -1.2], barrier: [5.9, -1.2] };
    let n = 1;
    return TYPE_ORDER.map(k => { const d = { id: 'd-' + k, type: k, x: at[k][0], z: at[k][1], rot: 0 }; if (TYPES[k].seats) d.n = n++; return d; });
  })();
  const ORIGINAL_NAME = 'Plano novo';

  let plan = { id: null, name: ORIGINAL_NAME, guests: 0, items: [], zones: [] };
  const objs = new Map();               // id -> { d, group, ring, label }
  const itemsGroup = new THREE.Group(); scene.add(itemsGroup);
  let selected = null, armed = null, snap = true, conflicts = new Set(), stepped = new Set(), level = 0;
  // seleção: selSet é o conjunto; selected é a peça principal (a última escolhida), usada pela barra quando há só uma
  let selSet = new Set(), multiMode = false;
  let past = [], future = [];
  const uid = () => Math.random().toString(36).slice(2, 10);

  function buildObj(d) {
    const T = TYPES[d.type], G = geoFor(d.type);
    const g = new THREE.Group(); g.userData.itemId = d.id;
    g.add(new THREE.Mesh(G.cloth, G.mat || E.clothMat));
    if (G.wood) { g.add(new THREE.Mesh(G.wood, chairMat)); g.add(new THREE.Mesh(G.cush, cushMat)); }
    const sh = new THREE.Mesh(E.shGeo, E.shMat); sh.scale.set(G.shadow[0], 1, G.shadow[1]); sh.position.set(G.shadow[2], 0.004, G.shadow[3]); sh.raycast = noRay; g.add(sh);
    if (G.spots) {                                   // (a decoração com planta foi retirada: fica o centro de mesa normal)
      G.spots.forEach((sx, i) => {
        const nap = new THREE.Mesh(napkinGeo, printMats[((d.n || 1) + i) % 4]); nap.position.set(sx, T.h + 0.015, 0); nap.rotation.y = ((d.n || 1) * 0.7 + i) % 3; g.add(nap);
        const v = new THREE.Mesh(vaseGeo, vaseMat); v.position.set(sx, T.h + 0.03, 0); g.add(v);
      });
      const br = new THREE.Mesh(G.branches, branchMat); br.raycast = noRay; g.add(br);
    }
    g.children.forEach(m => { if (m.material.userData.lit) { m.receiveShadow = true; m.castShadow = !m.material.transparent; } });
    const ring = new THREE.Mesh(G.ring, ringMat); ring.position.y = 0.012; ring.raycast = noRay; ring.renderOrder = 2; ring.visible = false; g.add(ring);
    let label = null;
    if (T.seats && d.n) {
      label = new THREE.Sprite(labelMaterial(d.n)); label.scale.set(0.95, 0.95, 1); label.position.y = 2.1; label.renderOrder = 10; label.raycast = noRay; g.add(label);
    }
    const o = { d, group: g, ring, label };
    placeObj(o); itemsGroup.add(g); return o;
  }
  function placeObj(o) { o.group.position.set(o.d.x, groundAt(o.d.x, o.d.z, lvlOf(o.d)), o.d.z); o.group.rotation.y = o.d.rot; E.touch(true); }
  function disposeObj(o) { itemsGroup.remove(o.group); E.touch(true); }

  function setItems(items) {
    objs.forEach(disposeObj); objs.clear();
    plan.items = items.map(d => ({ ...d, type: fixType(d.type) }));
    plan.items.forEach(d => objs.set(d.id, buildObj(d)));
    selSet = new Set([...selSet].filter(id => objs.has(id)));
    if (selected && !objs.has(selected)) selected = [...selSet].pop() || null;
    renderZones(); refresh();
  }
  // o histórico guarda mesas e zonas juntas
  const snapshot = () => JSON.stringify({ items: plan.items, zones: plan.zones });
  function restore(json) {
    const st = JSON.parse(json);
    if (Array.isArray(st)) { setItems(st); return; }
    plan.zones = st.zones || []; setItems(st.items || []);
  }
  function commit(before) {
    past.push(before); if (past.length > 80) past.shift(); future = [];
    changed();
  }
  function undo() { if (!past.length) return; future.push(snapshot()); restore(past.pop()); changed(); }
  function redo() { if (!future.length) return; past.push(snapshot()); restore(future.pop()); changed(); }
  function nextNumber() { return plan.items.reduce((m, d) => Math.max(m, TYPES[d.type].seats ? (d.n || 0) : 0), 0) + 1; }

  function addItem(type, x, z, rot = 0) {
    const before = snapshot();
    const d = { id: uid(), type, x: Math.round(x * 1000) / 1000, z: Math.round(z * 1000) / 1000, rot };
    if (level === GAL) d.lvl = GAL;
    if (TYPES[type].seats) d.n = nextNumber();
    plan.items.push(d); objs.set(d.id, buildObj(d));
    select(d.id); commit(before);
  }
  function removeSelected() {
    if (!selSet.size) return;
    const before = snapshot();
    selSet.forEach(id => { const o = objs.get(id); if (o) disposeObj(o); objs.delete(id); });
    plan.items = plan.items.filter(d => !selSet.has(d.id)); clearSel();
    commit(before);
  }
  const selItems = () => plan.items.filter(d => selSet.has(d.id));
  // centro do grupo (média das posições), para rodar a composição como um todo
  const groupCenter = list => [list.reduce((a, d) => a + d.x, 0) / list.length, list.reduce((a, d) => a + d.z, 0) / list.length];
  function rotateSelected(deg) {
    if (selSet.size > 1) {
      // rodar a composição: cada peça roda à volta do centro do grupo e também sobre si própria
      const list = selItems(), [cx, cz] = groupCenter(list), a = deg * Math.PI / 180, c = Math.cos(a), sn = Math.sin(a);
      const before = snapshot();
      list.forEach(d => {
        const dx = d.x - cx, dz = d.z - cz;
        d.x = r3(cx + dx * c + dz * sn); d.z = r3(cz - dx * sn + dz * c);
        d.rot = Math.atan2(Math.sin(d.rot + a), Math.cos(d.rot + a));
        placeObj(objs.get(d.id));
      });
      commit(before); return;
    }
    const o = selected && objs.get(selected); if (!o) return;
    const before = snapshot();
    const r = o.d.rot + deg * Math.PI / 180, step = Math.PI / 12;
    o.d.rot = Math.round(r / step) * step;
    o.d.rot = Math.atan2(Math.sin(o.d.rot), Math.cos(o.d.rot));
    wallSnap(o.d);                       // ao rodar junto à parede, volta a encostar-se
    placeObj(o); commit(before);
  }
  function duplicateSelected() {
    if (selSet.size > 1) { duplicateGroup(); return; }
    const o = selected && objs.get(selected); if (!o) return;
    const T = TYPES[o.d.type], f = T.fp, w = f.kind === 'c' ? f.r * 2 : f.hw * 2;
    // retangulares sem cadeiras nos topos: a cópia fica encostada, a continuar a mesa
    const c = Math.cos(o.d.rot), s = Math.sin(o.d.rot), off = T.shape === 'rect' && !T.ends ? T.w : w + 0.3;
    addItem(o.d.type, clampX(o.d.x + c * off), clampZ(o.d.z - s * off), o.d.rot);   // no piso ativo (o da mesa)
    const n = objs.get(selected); if (n && o.d.deco) { n.d.deco = o.d.deco; rebuild(n); }
  }
  function changeType(type) {
    const o = selected && objs.get(selected); if (!o || o.d.type === type) return;
    const before = snapshot();
    o.d.type = type;
    if (TYPES[type].seats && !o.d.n) o.d.n = nextNumber();
    rebuild(o); commit(before);
  }
  function rebuild(o) { disposeObj(o); const n = buildObj(o.d); objs.set(o.d.id, n); }
  function select(id) { selected = id; selSet = id ? new Set([id]) : new Set(); refresh(); }
  function clearSel() { selected = null; selSet = new Set(); }
  function toggleSel(id) {
    if (selSet.has(id)) { selSet.delete(id); selected = selected === id ? ([...selSet].pop() || null) : selected; }
    else { selSet.add(id); selected = id; }
    refresh();
  }
  function selectMany(ids, add) {
    const set = add ? new Set(selSet) : new Set();
    ids.forEach(id => set.add(id)); selSet = set; selected = ids.length ? ids[ids.length - 1] : ([...set].pop() || null);
    refresh();
  }
  // extensão da composição em planta (a partir da área ocupada de cada peça)
  function groupBounds(list) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    list.forEach(d => footprint(d).forEach(f => {
      const ex = f.kind === 'c' ? f.r : f.hw * Math.abs(f.ux) + f.hd * Math.abs(f.vx), ez = f.kind === 'c' ? f.r : f.hw * Math.abs(f.uz) + f.hd * Math.abs(f.vz);
      x0 = Math.min(x0, f.x - ex); x1 = Math.max(x1, f.x + ex); z0 = Math.min(z0, f.z - ez); z1 = Math.max(z1, f.z + ez);
    }));
    return { x0, x1, z0, z1 };
  }
  // duplica a composição inteira ao lado (direita; se não couber, esquerda; depois abaixo/acima) e seleciona a cópia
  function duplicateGroup() {
    const list = selItems(); if (!list.length) return;
    const b = groupBounds(list), w = b.x1 - b.x0 + 0.5, h = b.z1 - b.z0 + 0.5;
    const opts = [[w, 0], [-w, 0], [0, h], [0, -h]];
    const [ox, oz] = opts.find(([ox, oz]) => b.x1 + ox <= HX && b.x0 + ox >= -HX && b.z1 + oz <= HZ && b.z0 + oz >= -HZ) || opts[0];
    const before = snapshot();
    let n = nextNumber();
    const copies = list.slice().sort((a, c) => (a.n || 0) - (c.n || 0)).map(d => {
      const c = { ...d, id: uid(), x: r3(d.x + ox), z: r3(d.z + oz) };
      if (TYPES[d.type].seats) c.n = n++; else delete c.n;
      return c;
    });
    copies.forEach(c => { plan.items.push(c); objs.set(c.id, buildObj(c)); });
    selectMany(copies.map(c => c.id)); commit(before);
    status(`Cópia de ${copies.length} peças criada ao lado. Arrasta uma delas para mover o grupo.`, 'ok');
  }
  const round = v => Math.round(v * 100) / 100;
  // o centro pode chegar perto da parede (peças estreitas encostam); o que passar da parede fica em conflito
  const clampX = x => Math.max(-HX + 0.1, Math.min(HX - 0.1, x));
  const clampZ = z => Math.max(-HZ + 0.1, Math.min(HZ - 0.1, z));

  function computeConflicts() {
    conflicts = new Set(); stepped = new Set();
    const list = plan.items.map(d => ({ d, f: footprint(d), l: lvlOf(d) }));
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (onStep(a.f, a.l)) { stepped.add(a.d.id); conflicts.add(a.d.id); }
      if (badPlace(a.f, a.l)) conflicts.add(a.d.id);
      for (let j = i + 1; j < list.length; j++) if (list[j].l === a.l && !bothBarriers(a.d, list[j].d) && overlapAny(a.f, list[j].f)) { conflicts.add(a.d.id); conflicts.add(list[j].d.id); }
    }
  }
  function refresh() {
    E.touch(false);
    computeConflicts();
    const planMode = S.mode === 'plan';
    objs.forEach(o => {
      const bad = conflicts.has(o.d.id), sel = selSet.has(o.d.id), here = lvlOf(o.d) === level;
      // no planeamento do rés-do-chão a galeria está escondida: as mesas de cima também
      o.group.visible = !planMode || here || level === GAL;
      o.ring.visible = planMode && here && (sel || bad);
      o.ring.material = bad ? ringBad : ringMat;
      o.ring.scale.setScalar(sel ? 1 : 0.985);
      // a meio de um degrau, o anel sobe acima do piso mais alto para se ver inteiro
      if (o.ringY === undefined) o.ringY = o.ring.position.y;
      o.ring.position.y = o.ringY + (stepped.has(o.d.id) ? Math.max(0, 0.47 - o.group.position.y) : 0);
      if (o.label) o.label.visible = planMode && here;
    });
    zonesGroup.children.forEach(m => { const z = m.userData.zone; m.visible = planMode && z.lvl === level && !z.hidden; });
    updatePanel(); updateSelbar();
  }

  /* ================= Integração com a cena (colisões e minimapa) ================= */
  E.hooks.itemBlocks = (x, z, feet) => {
    const p = { kind: 'c', x, z, r: 0.18 };
    for (const d of plan.items) {
      const y = objs.get(d.id).group.position.y;
      if (feet > y + 0.7 || feet < y - 0.7) continue;
      for (const f of footprint(d)) {
        if (f.kind === 'c') f.r -= 0.15; else { f.hw = Math.max(0.05, f.hw - 0.15); f.hd = Math.max(0.05, f.hd - 0.15); }
        if (overlap(p, f)) return true;
      }
    }
    return false;
  };
  E.hooks.drawMini = (g, toM, ms) => {
    for (const d of plan.items) {
      const T = TYPES[d.type], [x, z] = toM(d.x, d.z);
      g.fillStyle = conflicts.has(d.id) ? '#c0392b' : lvlOf(d) === GAL ? 'rgba(42,44,51,0.45)' : T.seats ? '#2a2c33' : '#5b5e68';
      g.save(); g.translate(x, z); g.rotate(-d.rot);
      if (T.shape === 'round') { g.beginPath(); g.arc(0, 0, (T.R + (T.seats ? 0.25 : 0.05)) * ms, 0, Math.PI * 2); g.fill(); }
      else if (T.shape === 'oval') { g.beginPath(); g.ellipse(0, 0, (T.w / 2 + 0.25) * ms, (T.d / 2 + 0.25) * ms, 0, 0, Math.PI * 2); g.fill(); }
      else if (T.barrier) { g.fillRect(-T.w / 2 * ms, -0.06 * ms, T.w * ms, 0.12 * ms); [-1, 1].forEach(k => { g.beginPath(); g.arc(k * T.w / 2 * ms, 0, Math.max(1.5, BASE_R * ms), 0, Math.PI * 2); g.fill(); }); }
      else g.fillRect(-T.w / 2 * ms, -T.d / 2 * ms, T.w * ms, T.d * ms);
      g.restore();
    }
  };

  /* ================= Interação: clicar, arrastar, colocar ================= */
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hitP = new THREE.Vector3();
  function setRay(e) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
  }
  function floorPoint(e) { setRay(e); return ray.ray.intersectPlane(floorPlane, hitP) ? hitP.clone() : null; }
  function pickItem(e) {
    setRay(e);
    const hits = ray.intersectObjects(itemsGroup.children, true);
    for (const hit of hits) {
      let o = hit.object; while (o && !o.userData.itemId) o = o.parent;
      if (!o) continue;
      const ob = objs.get(o.userData.itemId);
      if (ob && lvlOf(ob.d) === level) return o.userData.itemId;     // só se mexe no piso ativo
    }
    return null;
  }
  const snapV = v => snap ? Math.round(v * 4) / 4 : round(v);

  const ghost = new THREE.Mesh(new THREE.BufferGeometry(), ghostMat); ghost.visible = false; ghost.renderOrder = 3; ghost.raycast = noRay; scene.add(ghost);
  function updateGhost(e) {
    if (!armed || S.mode !== 'plan' || drag) { ghost.visible = false; return; }
    const p = floorPoint(e); if (!p) { ghost.visible = false; return; }
    const d = { type: armed, x: snapV(p.x), z: snapV(p.z), rot: 0 };
    magnet(d, level);
    ghost.geometry = geoFor(armed).ghost; ghost.position.set(d.x, groundAt(d.x, d.z, level) + 0.02, d.z); ghost.visible = true;
    const f = footprint(d);
    ghost.material = badPlace(f, level) || onStep(f, level) || plan.items.some(i => lvlOf(i) === level && !bothBarriers(d, i) && overlapAny(f, footprint(i))) ? ghostBad : ghostMat;
  }

  let drag = null, press = null;
  canvas.addEventListener('pointerdown', e => {
    if (S.mode !== 'plan' || (e.pointerType === 'mouse' && e.button !== 0)) return;
    if (zoneDraw) {
      // desenha a zona: o gesto não chega aos controlos da câmara
      e.stopImmediatePropagation(); e.preventDefault();
      const p = floorPoint(e); if (!p) return;
      zoneDraw.pid = e.pointerId; zoneDraw.a = [snapV(p.x), snapV(p.z)]; zoneDraw.b = zoneDraw.a.slice();
      try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
      updateZonePreview(); return;
    }
    const id = pickItem(e);
    const adding = multiMode || e.shiftKey || e.ctrlKey || e.metaKey;
    if (id) {
      // agarra a mesa: impede que os controlos da câmara recebam este gesto
      e.stopImmediatePropagation(); e.preventDefault();
      const p = floorPoint(e), o = objs.get(id), was = selSet.has(id);
      // com Shift/Ctrl (ou "Selecionar várias"): junta à seleção; um toque sem arrastar numa já escolhida retira-a
      if (adding) { if (!was) { selSet.add(id); selected = id; refresh(); } }
      else if (!was) select(id);
      const group = selSet.size > 1 ? selItems().map(d => ({ d, x0: d.x, z0: d.z })) : null;
      drag = { id, pid: e.pointerId, sx: e.clientX, sy: e.clientY, offx: o.d.x - (p ? p.x : o.d.x), offz: o.d.z - (p ? p.z : o.d.z),
        moved: false, before: snapshot(), group, px0: o.d.x, pz0: o.d.z, tap: adding && was ? 'remove' : (!adding && was && selSet.size > 1 ? 'only' : null) };
      try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
      ghost.visible = false;
    } else if (adding && !armed) {
      // retângulo de seleção sobre o chão
      e.stopImmediatePropagation(); e.preventDefault();
      const p = floorPoint(e); if (!p) return;
      marquee = { pid: e.pointerId, a: [p.x, p.z], b: [p.x, p.z], sx: e.clientX, sy: e.clientY };
      try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
      updateMarquee();
    } else {
      press = { pid: e.pointerId, sx: e.clientX, sy: e.clientY };
    }
  }, { capture: true });
  window.addEventListener('pointermove', e => {
    if (S.mode !== 'plan') return;
    if (zoneDraw && zoneDraw.pid === e.pointerId) {
      const p = floorPoint(e); if (p) { zoneDraw.b = [snapV(p.x), snapV(p.z)]; updateZonePreview(); }
      return;
    }
    if (marquee && e.pointerId === marquee.pid) {
      const p = floorPoint(e); if (p) { marquee.b = [p.x, p.z]; updateMarquee(); }
      return;
    }
    if (press && e.pointerId === press.pid && Math.hypot(e.clientX - press.sx, e.clientY - press.sy) > 6) press = null;
    if (drag && e.pointerId === drag.pid) {
      if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 4) return;
      drag.moved = true;
      const p = floorPoint(e); if (!p) return;
      const o = objs.get(drag.id);
      if (drag.group) {
        // move o grupo inteiro: a peça agarrada alinha à grelha e ao íman, as outras seguem com o mesmo deslocamento
        const t = { ...o.d, x: clampX(snapV(p.x + drag.offx)), z: clampZ(snapV(p.z + drag.offz)) };
        magnet(t, lvlOf(o.d), selSet);
        const dx = t.x - drag.px0, dz = t.z - drag.pz0;
        drag.group.forEach(g => { g.d.x = r3(g.x0 + dx); g.d.z = r3(g.z0 + dz); placeObj(objs.get(g.d.id)); });
        refresh(); return;
      }
      o.d.x = clampX(snapV(p.x + drag.offx)); o.d.z = clampZ(snapV(p.z + drag.offz));
      magnet(o.d, lvlOf(o.d));
      placeObj(o); refresh();
      return;
    }
    if (e.pointerType === 'mouse') updateGhost(e);
  });
  window.addEventListener('pointerup', e => {
    if (zoneDraw && zoneDraw.pid === e.pointerId) { finishZone(); return; }
    if (marquee && e.pointerId === marquee.pid) { finishMarquee(e); return; }
    if (drag && e.pointerId === drag.pid) {
      if (drag.moved) commit(drag.before);
      else if (drag.tap === 'remove') toggleSel(drag.id);
      else if (drag.tap === 'only') select(drag.id);
      drag = null; return;
    }
    if (press && e.pointerId === press.pid && S.mode === 'plan' && e.target === canvas) {
      if (armed) {
        const p = floorPoint(e);
        if (p) { const d = { type: armed, x: clampX(snapV(p.x)), z: clampZ(snapV(p.z)), rot: 0 }; magnet(d, level); addItem(armed, d.x, d.z); }
      }
      else if (!multiMode) select(null);
    }
    press = null;
  });

  /* ---------- retângulo de seleção ---------- */
  let marquee = null;
  const marqueeMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0x3b82c4, transparent: true, opacity: 0.22, depthWrite: false, depthTest: false, side: THREE.DoubleSide }));
  marqueeMesh.rotation.x = -Math.PI / 2; marqueeMesh.visible = false; marqueeMesh.renderOrder = 20; marqueeMesh.raycast = noRay; scene.add(marqueeMesh);
  function updateMarquee() {
    const [ax, az] = marquee.a, [bx, bz] = marquee.b;
    marqueeMesh.scale.set(Math.max(0.02, Math.abs(bx - ax)), Math.max(0.02, Math.abs(bz - az)), 1);
    marqueeMesh.position.set((ax + bx) / 2, (level === GAL ? E.GAL_Y : 0) + 1.2, (az + bz) / 2); marqueeMesh.visible = true;
  }
  function finishMarquee(e) {
    const m = marquee; marquee = null; marqueeMesh.visible = false;
    if (Math.hypot(e.clientX - m.sx, e.clientY - m.sy) < 6) return;   // um toque com Shift / em "Selecionar várias" não desfaz a seleção
    const x0 = Math.min(m.a[0], m.b[0]), x1 = Math.max(m.a[0], m.b[0]), z0 = Math.min(m.a[1], m.b[1]), z1 = Math.max(m.a[1], m.b[1]);
    const ids = plan.items.filter(d => lvlOf(d) === level && d.x >= x0 && d.x <= x1 && d.z >= z0 && d.z <= z1).map(d => d.id);
    selectMany(ids, true);
  }
  function setMulti(on) {
    multiMode = on; $('pl-multi').setAttribute('aria-pressed', String(on));
    if (on) arm(null);
    $('pl-multi-hint').textContent = '';
    if (on) { closePop(); setHint('Toca nas peças para as juntar ou retirar, ou arrasta no chão para apanhar várias.', () => setMulti(false)); }
    else if (!armed && !zoneDraw) setHint('');
  }
  $('pl-multi').addEventListener('click', () => setMulti(!multiMode));
  $('pl-all').addEventListener('click', () => selectMany(plan.items.filter(d => lvlOf(d) === level).map(d => d.id)));
  canvas.addEventListener('pointerleave', () => { ghost.visible = false; });

  window.addEventListener('keydown', e => {
    if (S.mode !== 'plan' || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.code === 'KeyZ') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if (mod && e.code === 'KeyY') { e.preventDefault(); redo(); return; }
    if (mod && e.code === 'KeyD') { e.preventDefault(); duplicateSelected(); return; }
    if (mod && e.code === 'KeyA') { e.preventDefault(); selectMany(plan.items.filter(d => lvlOf(d) === level).map(d => d.id)); return; }
    if (e.code === 'Escape') { if (zoneDraw) armZone(null); else if (armed) arm(null); else if (multiMode && !selSet.size) setMulti(false); else select(null); return; }
    if (!selSet.size) return;
    if (e.code === 'Delete' || e.code === 'Backspace') { e.preventDefault(); removeSelected(); }
    else if (e.code === 'KeyR') rotateSelected(e.shiftKey ? -15 : 15);
    else if (e.code.startsWith('Arrow')) {
      e.preventDefault();
      const st = e.shiftKey ? 0.5 : 0.1, before = snapshot();
      const dx = e.code === 'ArrowLeft' ? -st : e.code === 'ArrowRight' ? st : 0, dz = e.code === 'ArrowUp' ? -st : e.code === 'ArrowDown' ? st : 0;
      // no sentido do ecrã, com a planta ao alto ou deitada
      const q = Math.round(orbit.getAzimuthalAngle() / (Math.PI / 2)) * Math.PI / 2, c = Math.round(Math.cos(q)), s = Math.round(Math.sin(q));
      selItems().forEach(d => { d.x = r3(d.x + dx * c + dz * s); d.z = r3(d.z - dx * s + dz * c); placeObj(objs.get(d.id)); });
      commit(before);
    }
  });

  document.addEventListener('salao:mode', e => {
    const isPlan = e.detail === 'plan';
    // na planta: arrastar com um dedo/botão esquerdo desloca a vista; rodar fica no botão direito / dois dedos
    orbit.mouseButtons = isPlan ? { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE }
      : { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
    orbit.touches = isPlan ? { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_ROTATE } : { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
    orbit.screenSpacePanning = !isPlan;
    if (!isPlan) { arm(null); armZone(null); setMulti(false); ghost.visible = false; closePop(); setHint(''); }
    $('planner').hidden = !isPlan;
    applyLevel();
    if (isPlan) maybeStart();
  });

  /* ================= Barra de planeamento: menus e instrução da ação em curso ================= */
  let openPop = null;
  function closePop(focusBtn) {
    if (!openPop) return;
    const { btn, pop } = openPop; pop.hidden = true; btn.setAttribute('aria-expanded', 'false'); openPop = null;
    if (focusBtn) btn.focus();
  }
  function placePop(btn, pop) {
    const bar = $('planner').getBoundingClientRect(), r = btn.getBoundingClientRect();
    pop.style.top = (bar.bottom + 8) + 'px';
    // cabe entre as duas barras (o resto desliza), para a barra de baixo nunca ficar tapada
    pop.style.maxHeight = Math.max(160, document.querySelector('.dock').getBoundingClientRect().top - bar.bottom - 16) + 'px';
    if (innerWidth <= 640) { pop.style.left = ''; return; }          // em ecrãs estreitos ocupa a largura (CSS)
    const w = pop.offsetWidth, left = Math.min(Math.max(8, r.left), innerWidth - w - 8);
    pop.style.left = left + 'px';
  }
  function togglePop(btn) {
    const pop = $(btn.dataset.pop), same = openPop && openPop.pop === pop;
    closePop();
    if (same) return;
    pop.hidden = false; btn.setAttribute('aria-expanded', 'true'); openPop = { btn, pop };
    if (pop.id === 'pop-sum') renderSuggest(missing);
    placePop(btn, pop);
    const first = pop.querySelector('select, input, button:not([disabled])'); if (first) first.focus({ preventScroll: true });
  }
  document.querySelectorAll('#planner [data-pop]').forEach(b => b.addEventListener('click', () => togglePop(b)));
  // fecha ao clicar fora (o clique no salão continua a contar), com Esc, ou ao redimensionar
  window.addEventListener('pointerdown', e => {
    if (!openPop || openPop.pop.contains(e.target) || openPop.btn.contains(e.target)) return;
    if ($('cfg').contains(e.target)) return;
    closePop();
  }, true);
  window.addEventListener('keydown', e => {
    if (e.code === 'Escape' && openPop && $('cfg').hidden) { e.stopPropagation(); closePop(true); }
  }, true);
  window.addEventListener('resize', () => { if (openPop) placePop(openPop.btn, openPop.pop); });
  $('planner').addEventListener('scroll', () => { if (openPop) placePop(openPop.btn, openPop.pop); });

  // uma só instrução visível de cada vez, com um botão para parar
  let hintStop = null;
  function setHint(text, stop) {
    const el = $('tb-hint'); hintStop = text ? stop : null;
    el.hidden = !text || S.mode !== 'plan'; $('tb-hint-text').textContent = text || '';
    if (!el.hidden) el.style.top = ($('planner').getBoundingClientRect().bottom + 8) + 'px';   // por baixo da barra (que no telemóvel tem duas linhas)
  }
  $('tb-hint-stop').addEventListener('click', () => { if (hintStop) hintStop(); });

  /* ================= Piso: rés-do-chão ou galeria ================= */
  function applyLevel() {
    const isPlan = S.mode === 'plan';
    floorPlane.constant = -(level === GAL ? E.GAL_Y : 0);
    if (isPlan) { E.galleryGroup.visible = level === GAL; E.realRails.visible = level === GAL; E.touch(true); }
    $('pl-lvl0').setAttribute('aria-pressed', String(level === 0));
    $('pl-lvl1').setAttribute('aria-pressed', String(level === GAL));
    refresh();
  }
  function setLevel(l) {
    if (level === l) return;
    level = l; clearSel(); ghost.visible = false; armZone(null);
    renderZones(); applyLevel(); S.setPlanY(l === GAL ? E.GAL_Y : 0);
  }
  $('pl-lvl0').addEventListener('click', () => setLevel(0));
  $('pl-lvl1').addEventListener('click', () => setLevel(GAL));

  /* ================= Zonas: retângulos com nome e cor, por piso, que se ligam e desligam ================= */
  const ZONE_COLORS = ['#d5aa56', '#2f7e86', '#8d3f7a', '#c9542f', '#4a7a3a', '#3b5ba5', '#b8392e', '#6b6f7a'];
  const zonesGroup = new THREE.Group(); scene.add(zonesGroup);
  let zoneDraw = null;                                    // { id?: zona a redesenhar, a, b: cantos [x, z] }
  const zoneY = lvl => (lvl === GAL ? E.GAL_Y + 0.03 : 0.47);   // por cima dos estrados (0,40) e do palco (0,45)
  const zoneMats = {};
  function zoneLabel(name, color) {
    const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true }), font = '600 64px "Instrument Sans", system-ui, sans-serif';
    g.font = font; const w = Math.min(1400, Math.ceil(g.measureText(name).width) + 56);
    c.width = w; c.height = 100;
    g.fillStyle = color; g.globalAlpha = 0.92; g.beginPath(); g.roundRect ? g.roundRect(0, 0, w, 100, 22) : g.rect(0, 0, w, 100); g.fill();
    g.globalAlpha = 1; g.fillStyle = '#ffffff'; g.font = font; g.textBaseline = 'middle'; g.fillText(name, 28, 54);
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, depthWrite: false }));
    sp.scale.set(0.95 * w / 100, 0.95, 1); sp.renderOrder = 11; sp.raycast = noRay; return sp;
  }
  function zoneMesh(z) {
    const w = z.x1 - z.x0, d = z.z1 - z.z0, y = zoneY(z.lvl), g = new THREE.Group();
    const fill = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ color: z.color, transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide }));
    fill.rotation.x = -Math.PI / 2; fill.renderOrder = 1; fill.raycast = noRay; g.add(fill);
    const pts = [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2], [-w / 2, -d / 2]].map(([x, zz]) => new THREE.Vector3(x, 0.01, zz));
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: z.color })); line.raycast = noRay; g.add(line);
    if (z.name) { const l = zoneLabel(z.name, z.color); l.position.set(0, 0.15, 0); g.add(l); }
    g.position.set((z.x0 + z.x1) / 2, y, (z.z0 + z.z1) / 2); g.userData.zone = z; return g;
  }
  function renderZones() {
    zonesGroup.children.slice().forEach(m => zonesGroup.remove(m));
    plan.zones.forEach(z => zonesGroup.add(zoneMesh(z)));
    renderZoneList();
  }
  // pré-visualização enquanto se arrasta
  const zonePreview = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0xd5aa56, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide }));
  zonePreview.rotation.x = -Math.PI / 2; zonePreview.visible = false; zonePreview.renderOrder = 4; zonePreview.raycast = noRay; scene.add(zonePreview);
  function updateZonePreview() {
    const [ax, az] = zoneDraw.a, [bx, bz] = zoneDraw.b;
    zonePreview.scale.set(Math.max(0.05, Math.abs(bx - ax)), Math.max(0.05, Math.abs(bz - az)), 1);
    zonePreview.position.set((ax + bx) / 2, zoneY(level) + 0.01, (az + bz) / 2); zonePreview.visible = true;
  }
  function armZone(mode) {
    zoneDraw = mode ? { id: mode === true ? null : mode } : null;
    zonePreview.visible = false;
    if (mode) { arm(null); canvas.style.cursor = 'crosshair'; }
    else if (!armed) canvas.style.cursor = '';
    $('zn-new').setAttribute('aria-pressed', String(!!zoneDraw && !zoneDraw.id));
    $('zn-hint').textContent = '';
    if (zoneDraw) { closePop(); setHint(zoneDraw.id ? 'Arrasta no chão para redesenhar a zona.' : 'Arrasta no chão para desenhar a zona.', () => armZone(null)); }
    else if (!armed && !multiMode) setHint('');
  }
  function finishZone() {
    const zd = zoneDraw; armZone(null);
    if (!zd || !zd.a) return;
    const x0 = Math.min(zd.a[0], zd.b[0]), x1 = Math.max(zd.a[0], zd.b[0]), z0 = Math.min(zd.a[1], zd.b[1]), z1 = Math.max(zd.a[1], zd.b[1]);
    if (x1 - x0 < 0.5 || z1 - z0 < 0.5) { status('Zona demasiado pequena: arrasta pelo menos 50 cm em cada sentido.', 'bad'); return; }
    const before = snapshot();
    if (zd.id) { const z = plan.zones.find(q => q.id === zd.id); if (z) Object.assign(z, { x0, x1, z0, z1 }); }
    else {
      const n = plan.zones.length;
      plan.zones.push({ id: uid(), name: 'Zona ' + (n + 1), color: ZONE_COLORS[n % ZONE_COLORS.length], lvl: level, x0, x1, z0, z1 });
    }
    renderZones(); commit(before);
    if (!zd.id) { const inputs = $('zn-list').querySelectorAll('.zn-name'); const last = inputs[inputs.length - 1]; if (last) { last.focus(); last.select(); } }
  }
  const EYE = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="3" fill="currentColor"/></svg>';
  const EYE_OFF = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" fill="none" stroke="currentColor" stroke-width="2" opacity=".45"/><path d="M4 4l16 16" stroke="currentColor" stroke-width="2"/></svg>';
  function renderZoneList() {
    const ul = $('zn-list'); ul.innerHTML = '';
    const list = plan.zones.filter(z => z.lvl === level);
    $('zn-all').disabled = !list.length;
    $('zn-all').textContent = list.length && list.every(z => z.hidden) ? 'Mostrar todas' : 'Esconder todas';
    if (!list.length) { const li = document.createElement('li'); li.className = 'zn-empty'; li.textContent = 'Ainda não há zonas neste piso.'; ul.append(li); return; }
    list.forEach(z => {
      const li = document.createElement('li'); li.className = 'zone'; li.dataset.hidden = z.hidden ? 'true' : 'false';
      const eye = document.createElement('button'); eye.className = 'zn-btn'; eye.innerHTML = z.hidden ? EYE_OFF : EYE;
      eye.setAttribute('aria-pressed', String(!z.hidden)); eye.setAttribute('aria-label', (z.hidden ? 'Mostrar ' : 'Esconder ') + z.name);
      eye.addEventListener('click', () => { z.hidden = !z.hidden; renderZones(); refresh(); scheduleSave(); });
      const col = document.createElement('input'); col.type = 'color'; col.className = 'zn-color'; col.value = z.color; col.setAttribute('aria-label', 'Cor de ' + z.name);
      let before = null;
      col.addEventListener('click', () => { before = snapshot(); });
      col.addEventListener('change', () => { if (!before) before = snapshot(); z.color = col.value; renderZones(); refresh(); commit(before); before = null; });
      const name = document.createElement('input'); name.type = 'text'; name.className = 'zn-name'; name.value = z.name; name.maxLength = 40; name.setAttribute('aria-label', 'Nome da zona');
      name.addEventListener('focus', () => { before = snapshot(); });
      name.addEventListener('keydown', ev => { if (ev.key === 'Enter') name.blur(); });
      name.addEventListener('change', () => { const v = name.value.trim().slice(0, 40); if (!v) { name.value = z.name; return; } z.name = v; renderZones(); refresh(); commit(before || snapshot()); });
      const redraw = document.createElement('button'); redraw.className = 'zn-btn'; redraw.textContent = '⤢'; redraw.title = 'Redesenhar'; redraw.setAttribute('aria-label', 'Redesenhar ' + z.name);
      redraw.addEventListener('click', () => armZone(z.id));
      const del = document.createElement('button'); del.className = 'zn-btn'; del.textContent = '✕'; del.setAttribute('aria-label', 'Apagar ' + z.name);
      del.addEventListener('click', () => { const b = snapshot(); plan.zones = plan.zones.filter(q => q.id !== z.id); renderZones(); commit(b); });
      li.append(eye, col, name, redraw, del); ul.append(li);
    });
  }
  $('zn-new').addEventListener('click', () => armZone(zoneDraw && !zoneDraw.id ? null : true));
  $('zn-all').addEventListener('click', () => {
    const list = plan.zones.filter(z => z.lvl === level), show = list.every(z => z.hidden);
    list.forEach(z => { z.hidden = !show; }); renderZones(); refresh(); scheduleSave();
  });

  /* ================= Persistência partilhada (db) com alternativa local ================= */
  const store = { kind: 'pending', db: null, saving: false, again: false, timer: null, lastRev: null, unsub: null };
  let plansList = [];
  const LOCAL_KEY = 'salao-planos-v1';
  // fora do claude.ai (alojado num site normal) não há base de dados partilhada: cada browser guarda os seus planos
  const STANDALONE = !(window.claude && typeof window.claude.use === 'function');
  let downloads = null, canDownload = false;

  function status(text, tone) {
    const el = $('pl-status'); el.textContent = text; el.dataset.tone = tone || '';
    // versão curta ao lado do nome do plano
    const short = tone === 'bad' ? 'Não guardado' : /^A guardar/.test(text) ? 'A guardar…' : /^Guardado/.test(text) ? 'Guardado' : '';
    const b = $('tb-save'); b.textContent = short; b.dataset.tone = tone || '';
  }
  function changed() { refresh(); scheduleSave(); }
  function scheduleSave() {
    if (!plan.id) plan.id = store.kind === 'db' ? store.db.collection('plans').doc().id : 'p' + uid();
    clearTimeout(store.timer); status('A guardar…'); store.dirty = true;
    store.timer = setTimeout(save, 600);
  }
  async function save() {
    if (store.saving) { store.again = true; return; }
    store.saving = true;
    const rev = uid();
    const body = { name: plan.name, guests: plan.guests || 0, items: plan.items.map(d => ({ ...d })), zones: plan.zones.map(z => ({ ...z })), ...(plan.standing && { standing: true }), kx: KX, kz: KZ, geo: GEO, rev, updatedAt: Date.now() };
    try {
      if (store.kind === 'db') {
        store.lastRev = rev;
        await store.db.doc('plans/' + plan.id).set(body);
        status('Guardado. Quem tiver acesso a esta página vê este plano.', 'ok');
      } else {
        const all = readLocal(); all[plan.id] = body; writeLocal(all);
        plansList = Object.entries(all).map(([id, p]) => ({ id, ...p }));
        status(store.kind === 'local' ? 'Guardado só neste browser.' : 'Guardado.', 'ok');
      }
      refreshPlanSelect();
    } catch (err) {
      const code = err && err.code;
      if (code === 'invalid_argument') status('Não tens permissão para guardar alterações neste plano.', 'bad');
      else if (code === 'quota_exceeded') status('Chegaste ao limite de planos guardados. Apaga planos antigos para continuar.', 'bad');
      else if (code === 'revoked') status('O acesso a esta página mudou. As alterações já não são guardadas.', 'bad');
      else status('Não foi possível guardar. Faz outra alteração para tentar de novo.', 'bad');
    }
    store.saving = false;
    if (store.again) { store.again = false; save(); } else store.dirty = false;
  }
  function readLocal() { try { return JSON.parse(localStorage.getItem(LOCAL_KEY) || '{}'); } catch (_) { return {}; } }
  function writeLocal(o) { try { localStorage.setItem(LOCAL_KEY, JSON.stringify(o)); } catch (_) {} }

  // cada plano guarda a escala do salão com que foi feito (k); ao mudar a calibração, as posições acompanham
  // geo 2: salão com 780 m² (zona central mais larga). Nos planos anteriores, o que estava nos estrados
  // laterais acompanha-os para fora; o que estava na zona central fica onde estava.
  // geo 3: medidas da planta do arquiteto (24,70 × 33,85 m). O z já acompanha pela escala kz guardada;
  // o que estava nos estrados laterais desloca-se outra vez para fora, com eles.
  const GEO = 3, DX2 = 780 / 36 / 2 / KX - 12;   // DX da geometria 2 (salão de 780 m²)
  function migrateItems(p) {
    const fx = KX / (p.kx || p.k || 1), fz = KZ / (p.kz || p.k || 1);
    let items = (p.items || []).filter(d => !REMOVED.has(d.type)).map(d => ({ ...d, type: fixType(d.type) }));
    if (Math.abs(fx - 1) > 1e-6 || Math.abs(fz - 1) > 1e-6) items = items.map(d => ({ ...d, x: +(d.x * fx).toFixed(2), z: +(d.z * fz).toFixed(2) }));
    if ((p.geo || 1) < 2) {
      const edge = 8.2 * KX - 0.05, shift = DX2 * KX;
      items = items.map(d => Math.abs(d.x) >= edge ? { ...d, x: +(d.x + Math.sign(d.x) * shift).toFixed(2) } : d);
    }
    if ((p.geo || 1) < 3) {
      const edge = (8.2 + DX2) * KX - 0.05, shift = (E.DX - DX2) * KX;
      items = items.map(d => Math.abs(d.x) >= edge ? { ...d, x: +(d.x + Math.sign(d.x) * shift).toFixed(2) } : d);
    }
    return items;
  }
  function loadPlan(p) {
    plan = { id: p.id, name: p.name || 'Sem nome', guests: p.guests || 0, standing: !!p.standing, items: [], zones: (p.zones || []).map(z => ({ ...z })) };
    store.lastRev = p.rev || null; past = []; future = []; clearSel();
    setItems(migrateItems(p));
    $('pl-guests').value = plan.guests || '';
    refreshPlanSelect();
  }
  function loadOriginal() {
    plan = { id: null, name: ORIGINAL_NAME, guests: 0, items: [], zones: [] }; past = []; future = []; clearSel();
    setItems(DEFAULT_ITEMS); $('pl-guests').value = ''; refreshPlanSelect();
    status('Plano novo com uma peça de cada tipo. Fica guardado à primeira alteração.');
  }

  async function initStore() {
    let db = null;
    try { if (window.claude && typeof window.claude.use === 'function') db = await window.claude.use('db'); } catch (_) { db = null; }
    if (db) {
      store.kind = 'db'; store.db = db;
      let first = true;
      store.unsub = db.collection('plans').onSnapshot(snap => {
        plansList = snap.docs.filter(d => d.exists).map(d => ({ id: d.id, ...d.data() }));
        const cur = plan.id && plansList.find(p => p.id === plan.id);
        if (first) {
          first = false; storeReady = true;
          // abre o plano editado mais recentemente, se ainda não se mexeu no original
          if (!plan.id && !past.length && plansList.length) { loadPlan(sortPlans()[0]); status('Plano partilhado carregado.', 'ok'); return; }
        }
        // alteração feita por outra pessoa: aplica-a se não estiveres a arrastar nada
        if (cur && cur.rev !== store.lastRev && !drag && !store.saving && !store.dirty) {
          const keep = selected;
          plan.name = cur.name; plan.guests = cur.guests || 0; plan.standing = !!cur.standing; plan.zones = (cur.zones || []).map(z => ({ ...z })); store.lastRev = cur.rev;
          setItems(migrateItems(cur)); if (keep && objs.has(keep)) select(keep);
          $('pl-guests').value = plan.guests || '';
          status('Atualizado com alterações de outra pessoa.', 'ok');
        }
        refreshPlanSelect(); maybeStart();
      }, () => status('Perdeu-se a ligação aos planos guardados. Recarrega a página.', 'bad'));
    } else {
      store.kind = 'local';
      const all = readLocal();
      plansList = Object.entries(all).map(([id, p]) => ({ id, ...p }));
      if (plansList.length) loadPlan(sortPlans()[0]);
      refreshPlanSelect(); storeReady = true; maybeStart();
    }
    $('pl-where').textContent = store.kind === 'db' ? 'Fica gravado para todos os que abrem esta página.' : 'Fica gravado neste browser, só para ti.';
    initCfg();
    // descarregar ficheiros: fora do claude.ai é um link de download normal;
    // dentro do claude.ai só funciona através da capacidade "downloads"
    try {
      if (STANDALONE) canDownload = true;
      else { const dl = await window.claude.use('downloads'); if (dl) { downloads = dl; canDownload = true; } }
    } catch (_) {}
    $('pl-export').hidden = $('pl-save-file').hidden = !canDownload;
  }
  async function saveBlob(blob, filename) {
    if (downloads) return downloads.save({ filename, data: blob });
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
  const fileSlug = () => (plan.name || 'plano').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'plano';
  const sortPlans = () => plansList.slice().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));

  /* ================= Painel ================= */
  function typeIcon(T) {
    if (T.barrier) return `<svg viewBox="0 0 44 44" width="40" height="40" aria-hidden="true"><line x1="7" y1="22" x2="37" y2="22" stroke="currentColor" stroke-width="2.5"/><circle cx="7" cy="22" r="5" fill="currentColor"/><circle cx="37" cy="22" r="5" fill="currentColor"/></svg>`;
    const s = 17, cx = 22, cz = 22;
    const sc = T.shape === 'round' ? s / (T.R + 0.5) : Math.min(s * 2 / (T.w + 1), s * 2 / (T.d + 1)) ;
    let svg = `<svg viewBox="0 0 44 44" width="40" height="40" aria-hidden="true">`;
    T.chairs.forEach(([x, z, r]) => {
      svg += `<rect x="${cx + x * sc - 2.6}" y="${cz + z * sc - 2.6}" width="5.2" height="5.2" rx="1.2" fill="#c58f55" transform="rotate(${-r * 180 / Math.PI} ${cx + x * sc} ${cz + z * sc})"/>`;
    });
    if (T.shape === 'round') svg += `<circle cx="${cx}" cy="${cz}" r="${T.R * sc}" fill="currentColor"/>`;
    else if (T.shape === 'oval') svg += `<ellipse cx="${cx}" cy="${cz}" rx="${T.w / 2 * sc}" ry="${T.d / 2 * sc}" fill="currentColor"/>`;
    else svg += `<rect x="${cx - T.w / 2 * sc}" y="${cz - T.d / 2 * sc}" width="${T.w * sc}" height="${T.d * sc}" rx="1" fill="currentColor"/>`;
    return svg + '</svg>';
  }
  const typeBtns = {}, typeOpts = {};
  TYPE_ORDER.forEach(k => {
    const b = document.createElement('button');
    b.className = 'type'; b.setAttribute('aria-pressed', 'false');
    b.addEventListener('click', () => arm(armed === k ? null : k));
    typeBtns[k] = b; $('pl-types').append(b);
    const opt = document.createElement('option'); opt.value = k; typeOpts[k] = opt; $('sel-type').append(opt);
  });
  function refreshTypeUI() {
    TYPE_ORDER.forEach(k => {
      const T = TYPES[k], b = typeBtns[k];
      b.title = T.name;
      b.innerHTML = typeIcon(T) + `<span class="t-name">${T.short}</span><span class="t-seats">${T.seats ? T.seats + ' lugares' : T.note || 'sem lugares'}</span>`;
      typeOpts[k].textContent = T.name;
    });
  }
  refreshTypeUI();
  function arm(k) {
    if (k) { armZone(null); if (multiMode) setMulti(false); }
    armed = k;
    TYPE_ORDER.forEach(t => typeBtns[t].setAttribute('aria-pressed', String(t === k)));
    canvas.style.cursor = k ? 'copy' : '';
    if (!k) ghost.visible = false;
    const where = level === GAL ? 'na galeria' : 'no chão';
    if (k) { closePop(); setHint(`${S.coarse ? 'Toca' : 'Clica'} ${where} para pôr: ${TYPES[k].name}. Podes pôr várias seguidas.`, () => arm(null)); }
    else if (hintStop && !zoneDraw && !multiMode) setHint('');
  }
  arm(null);

  // contagem por tipo: quantas peças, lugares e quantas estão na galeria (só os tipos presentes no plano)
  function typeCounts() {
    const c = {};
    plan.items.forEach(d => { const k = d.type; c[k] = c[k] || { n: 0, up: 0 }; c[k].n++; if (lvlOf(d) === GAL) c[k].up++; });
    return TYPE_ORDER.filter(k => c[k]).map(k => ({ k, T: TYPES[k], ...c[k] }));
  }
  function renderCounts() {
    const el = $('pl-counts'); el.innerHTML = '';
    const rows = typeCounts();
    rows.forEach(({ T, n, up }) => {
      const tr = document.createElement('tr');
      const th = document.createElement('th'); th.scope = 'row'; th.textContent = T.short; th.title = T.name;
      const det = [];
      if (T.seats) det.push(`${n * T.seats} lugares`);
      if (up) det.push(`${up} na galeria`);
      const td1 = document.createElement('td'); td1.className = 'c-det'; td1.textContent = det.join(', ');
      const td2 = document.createElement('td'); td2.className = 'c-n'; td2.textContent = n;
      tr.append(th, td1, td2); el.append(tr);
    });
    $('pl-counts-wrap').hidden = !rows.length;
  }
  /* ================= Mesas sugeridas a partir dos participantes ================= */
  const grow = (fs, m) => fs.map(f => f.kind === 'c' ? { ...f, r: f.r + m } : { ...f, hw: f.hw + m, hd: f.hd + m });
  // devolve até "need" posições livres para um tipo de peça no piso, respeitando as regras de conflito
  // e ainda: passagem entre mesas, degraus dos estrados, peças já postas e zonas marcadas
  // sides: junto às laterais, com o meio livre para circular (cocktail)
  function freeSpots(type, need, lvl, sides) {
    let hx = 0, hz = 0;
    footprint({ type, x: 0, z: 0, rot: 0 }).forEach(f => {
      hx = Math.max(hx, Math.abs(f.x) + (f.kind === 'c' ? f.r : f.hw)); hz = Math.max(hz, Math.abs(f.z) + (f.kind === 'c' ? f.r : f.hd));
    });
    const taken = plan.items.filter(d => lvlOf(d) === lvl).map(footprint);
    const zones = plan.zones.filter(z => (z.lvl || 0) === lvl).map(z => obb((z.x0 + z.x1) / 2, (z.z0 + z.z1) / 2, (z.x1 - z.x0) / 2, (z.z1 - z.z0) / 2, 0));
    const free = (x, z, aisle) => {
      const f = footprint({ type, x, z, rot: 0 }), wide = grow(f, aisle);
      if (badPlace(lvl === GAL ? f : grow(f, 0.4), lvl) || taken.some(t => overlapAny(wide, t)) || overlapAny(f, zones)) return false;
      if (lvl === GAL) return true;
      for (const i of [-1, -0.5, 0, 0.5, 1]) for (const j of [-1, -0.5, 0, 0.5, 1]) if (groundAt(x + i * (hx + 0.1), z + j * (hz + 0.1), 0) > 0.01) return false;
      return true;
    };
    if (lvl === GAL) {                                   // a galeria é estreita e curva: a primeira posição livre serve
      const out = [];
      for (let z = -HZ + hz; z <= HZ - hz && out.length < need; z += 0.25) for (let x = -HX + hx; x <= HX - hx && out.length < need; x += 0.25) {
        if (out.some(q => Math.abs(q.x - x) < 2 * hx + 0.45 && Math.abs(q.z - z) < 2 * hz + 0.45)) continue;
        if (free(x, z, 0.45)) out.push({ x, z });
      }
      return out;
    }
    // rés-do-chão: filas alinhadas dos dois lados do corredor central, da disposição mais folgada para a mais apertada
    let best = [];
    for (const [centre, aisle] of [[1.4, 0.9], [1.2, 0.6], [1.0, 0.45]]) {
      const px = 2 * hx + aisle, pz = 2 * hz + aisle;
      let layout = [];
      for (let ph = 0; ph < pz; ph += 0.3) {
        const spots = [];
        for (let z = -HZ + ph; z < HZ; z += pz) for (let c = 0; centre / 2 + hx + c * px < HX; c++) for (const sg of [-1, 1]) {
          const x = sg * (centre / 2 + hx + c * px); if (free(x, z, aisle)) spots.push({ x, z, c });
        }
        if (spots.length > layout.length) layout = spots;
      }
      if (layout.length > best.length) best = layout;
      if (best.length >= need) break;
    }
    // poucas mesas ficam juntas ao centro; só se abre mais uma coluna quando as filas já estão compridas
    const zc = best.reduce((a, q) => a + q.z, 0) / (best.length || 1);
    if (sides) return best.sort((a, b) => b.c - a.c || Math.abs(a.z - zc) - Math.abs(b.z - zc)).slice(0, need);
    for (let c = 1; c <= 8; c++) {
      const near = best.filter(q => q.c < c).sort((a, b) => Math.abs(a.z - zc) - Math.abs(b.z - zc) || a.c - b.c).slice(0, 2 * c * (2 * c + 2));
      if (near.length >= need) return near.slice(0, need);
    }
    return best.slice().sort((a, b) => Math.abs(a.z - zc) - Math.abs(b.z - zc) || a.c - b.c).slice(0, need);
  }
  // junta as peças ao plano sem mexer no histórico (quem chama decide); numera as mesas fila a fila
  function placeMany(type, spots) {
    return spots.slice().sort((a, b) => a.z - b.z || a.x - b.x).map(q => {
      const d = { id: uid(), type, x: r3(q.x), z: r3(q.z), rot: 0 };
      if (level === GAL) d.lvl = GAL;
      if (TYPES[type].seats) d.n = nextNumber();
      plan.items.push(d); objs.set(d.id, buildObj(d)); return d.id;
    });
  }
  let sugSpots = [], missing = 0;
  function renderSuggest(m) {
    missing = m; $('suggest').hidden = m <= 0;
    if (m <= 0 || $('pop-sum').hidden) return;           // só se calcula com o resumo aberto
    const sel = $('sug-type'), cur = sel.value || 'r10'; sel.textContent = '';
    TYPE_ORDER.filter(k => TYPES[k].seats).forEach(k => sel.add(new Option(`${TYPES[k].short} (${TYPES[k].seats} lugares)`, k)));
    sel.value = cur; if (!sel.value) sel.selectedIndex = 0;
    const T = TYPES[sel.value], need = Math.ceil(m / T.seats), where = level === GAL ? 'na galeria' : 'no rés-do-chão';
    sugSpots = freeSpots(sel.value, need, level);
    const n = sugSpots.length;
    $('sug-add').disabled = !n;
    $('sug-add').textContent = n ? `Pôr ${n} ${n === 1 ? 'mesa' : 'mesas'} ${where}` : `Não cabem mais ${where}`;
    $('sug-note').textContent = n < need ? `São precisas ${need}, mas com passagem livre ${n ? `só cabem ${n}` : 'não cabe nenhuma'} ${where}. Experimenta outro tipo de mesa ou o outro piso.`
      : (plan.zones.some(z => (z.lvl || 0) === level) ? 'Ficam alinhadas, com passagem entre elas e fora das zonas marcadas.' : 'Ficam alinhadas e com passagem entre elas.');
  }

  function updatePanel() {
    let tables = 0, seats = 0, other = 0, shelves = 0, barriers = 0, upT = 0, upS = 0;
    plan.items.forEach(d => {
      const T = TYPES[d.type];
      if (T.seats) { tables++; seats += T.seats; if (lvlOf(d) === GAL) { upT++; upS += T.seats; } } else if (T.shelf) shelves++; else if (T.barrier) barriers++; else other++;
    });
    let text = `${tables} ${tables === 1 ? 'mesa' : 'mesas'} com ${seats} lugares`;
    const extras = [];
    if (other) extras.push(`${other} de apoio`);
    if (shelves) extras.push(`${shelves} ${shelves === 1 ? 'estante' : 'estantes'}`);
    if (barriers) extras.push(`${barriers} ${barriers === 1 ? 'baia' : 'baias'}`);
    if (extras.length) text += ', mais ' + (extras.length > 1 ? extras.slice(0, -1).join(', ') + ' e ' + extras[extras.length - 1] : extras[0]);
    text += '.';
    if (upT) text += ` Na galeria: ${upT} ${upT === 1 ? 'mesa' : 'mesas'}, ${upS} lugares.`;
    const g = plan.guests || 0;
    let fit = '';
    if (g && plan.standing) fit = `Cocktail de pé: ${seats} lugares sentados para ${g} pessoas.`;
    else if (g) fit = seats > g ? `Sobram ${seats - g} lugares.` : seats < g ? `Faltam ${g - seats} lugares.` : 'Lugares certos para os participantes.';
    $('pl-summary').textContent = text;
    renderCounts();
    $('pl-fit').textContent = fit; $('pl-fit').dataset.tone = !g ? '' : seats < g && !plan.standing ? 'bad' : 'ok';
    $('pl-standing').checked = !!plan.standing;
    const nc = conflicts.size;
    $('pl-conflicts').textContent = nc ? `${nc} ${nc === 1 ? 'peça está' : 'peças estão'} em conflito (a vermelho): sobrepostas, fora do piso, a meio de um degrau ou em cima de colunas, escadas ou bar.` : '';
    // botão do resumo na barra: mesas e lugares; com participantes, quanto falta ou sobra; conflitos num distintivo
    let chip = `${tables} ${tables === 1 ? 'mesa' : 'mesas'} · ${seats} lugares`;
    if (g && plan.standing) chip += ` · ${g} pessoas`;
    else if (g) chip += seats < g ? ` · faltam ${g - seats}` : seats > g ? ` · sobram ${seats - g}` : ' · certo';
    // no telemóvel (CSS) fica só "lugares / participantes", para o nome do plano caber
    const sumEl = $('tb-sum-text'); sumEl.textContent = '';
    const tPart = document.createElement('span'); tPart.className = 'sum-tables'; tPart.textContent = `${tables} ${tables === 1 ? 'mesa' : 'mesas'} · `;
    const rest = document.createElement('span'); rest.className = g ? 'sum-long' : ''; rest.textContent = chip.replace(/^[^·]*· /, '');
    sumEl.append(tPart, rest);
    if (g) { const short = document.createElement('span'); short.className = 'sum-short'; short.textContent = `${seats} / ${g}`; sumEl.append(short); }
    sumEl.dataset.tone = g && seats < g && !plan.standing ? 'bad' : '';
    if (!g) { const ask = document.createElement('span'); ask.className = 'sum-ask'; ask.textContent = ' · quantas pessoas?'; sumEl.append(ask); }
    renderSuggest(g && !plan.standing ? g - seats : 0);
    const badge = $('tb-badge'); badge.hidden = !nc; badge.textContent = nc;
    $('tb-sum').setAttribute('aria-label', `Resumo do plano: ${chip}${nc ? `, ${nc} em conflito` : ''}`);
    $('pl-undo').disabled = !past.length; $('pl-redo').disabled = !future.length;
  }
  // olhar de quem está sentado à mesa escolhida: a cadeira que fica mais de frente para o palco
  const SEATED = 1.2, STANDING = 1.62;                   // altura dos olhos (m)
  function seatPose() {
    const o = selected && objs.get(selected); if (!o || !TYPES[o.d.type].seats) return null;
    const d = o.d, c = Math.cos(d.rot), s = Math.sin(d.rot);
    let best = null;
    TYPES[d.type].chairs.forEach(([cx, cz, r]) => {
      const x = d.x + cx * c + cz * s, z = d.z - cx * s + cz * c, dx = -x, dz = E.ST_ZC - z, len = Math.hypot(dx, dz) || 1;
      const front = (Math.sin(r + d.rot) * dx + Math.cos(r + d.rot) * dz) / len;      // 1 = cadeira virada para o palco
      if (!best || front > best.front) best = { front, x, z, dx, dz, len };
    });
    const feet = groundAt(d.x, d.z, lvlOf(d));
    return { n: d.n, pose: { x: best.x, z: best.z, feet, lift: SEATED - STANDING, yaw: Math.atan2(-best.dx, -best.dz), pitch: Math.atan2(E.STAGE_H + 1.2 - feet - SEATED, best.len) } };
  }
  function updateSelbar() {
    const o = selected && objs.get(selected), bar = $('selbar');
    bar.hidden = !o || S.mode !== 'plan';
    if (!o) return;
    const many = selSet.size > 1;
    $('sel-type').hidden = many; $('sel-view').hidden = many || !TYPES[o.d.type].seats;
    $('sel-rotl').setAttribute('aria-label', many ? 'Rodar o grupo 15 graus para a esquerda' : 'Rodar 15 graus para a esquerda');
    $('sel-rotr').setAttribute('aria-label', many ? 'Rodar o grupo 15 graus para a direita' : 'Rodar 15 graus para a direita');
    if (many) {
      const list = selItems(), seats = list.reduce((a, d) => a + (TYPES[d.type].seats || 0), 0);
      $('sel-title').textContent = `${list.length} peças`;
      $('sel-info').textContent = seats ? `${seats} lugares` : '';
      return;
    }
    const T = TYPES[o.d.type];
    $('sel-title').textContent = T.seats ? `Mesa ${o.d.n}` : T.short;
    $('sel-type').value = o.d.type;
    $('sel-info').textContent = T.seats ? `${T.seats} lugares` : '';
  }
  function refreshPlanSelect() {
    const sel = $('pl-select'); sel.innerHTML = '';
    const list = sortPlans();
    if (!plan.id) { const o = new Option(ORIGINAL_NAME + ' (por guardar)', '__orig'); sel.add(o); }
    list.forEach(p => sel.add(new Option(p.name || 'Sem nome', p.id)));
    if (plan.id && !list.find(p => p.id === plan.id)) sel.add(new Option(plan.name, plan.id));
    sel.value = plan.id || '__orig';
    $('pl-rename').disabled = $('pl-del').disabled = !plan.id;
    $('tb-plan-name').textContent = plan.name || 'Sem nome';
  }
  $('pl-select').addEventListener('change', e => {
    const v = e.target.value;
    if (v === '__orig') { loadOriginal(); return; }
    const p = plansList.find(x => x.id === v); if (p) { loadPlan(p); status('Plano aberto.', 'ok'); }
  });

  // formulário único para duplicar / renomear / apagar
  let formMode = null;
  function openForm(kind) {
    formMode = kind;
    const f = $('pl-form'), input = $('pl-name'), ok = $('pl-ok');
    f.hidden = false;
    input.hidden = kind === 'delete';
    $('pl-form-label').textContent = { dup: 'Nome da cópia', rename: 'Novo nome', delete: `Apagar "${plan.name}"? Não dá para desfazer.` }[kind];
    ok.textContent = { dup: 'Duplicar', rename: 'Guardar nome', delete: 'Apagar' }[kind];
    ok.dataset.danger = kind === 'delete' ? 'true' : 'false';
    input.value = kind === 'rename' ? plan.name : kind === 'dup' ? plan.name + ' (cópia)' : '';
    if (!input.hidden) setTimeout(() => input.focus(), 0);
  }
  const closeForm = () => { $('pl-form').hidden = true; formMode = null; };
  $('pl-new').addEventListener('click', () => openStart(false));
  $('pl-dup').addEventListener('click', () => openForm('dup'));
  $('pl-rename').addEventListener('click', () => openForm('rename'));
  $('pl-del').addEventListener('click', () => openForm('delete'));
  $('pl-cancel').addEventListener('click', closeForm);
  $('pl-form').addEventListener('submit', async e => {
    e.preventDefault();
    const name = $('pl-name').value.trim().slice(0, 60);
    if (formMode !== 'delete' && !name) { $('pl-name').focus(); return; }
    if (formMode === 'dup') {
      if (store.dirty) { clearTimeout(store.timer); save(); }
      const items = plan.items.map(d => ({ ...d, id: uid() })), zones = plan.zones.map(z => ({ ...z, id: uid() }));
      plan = { id: null, name, guests: plan.guests, standing: plan.standing, items: [], zones };
      past = []; future = []; clearSel(); setItems(items);
      scheduleSave();
    } else if (formMode === 'rename') {
      plan.name = name; scheduleSave();
    } else if (formMode === 'delete' && plan.id) {
      const id = plan.id;
      try {
        if (store.kind === 'db') await store.db.doc('plans/' + id).delete();
        else { const all = readLocal(); delete all[id]; writeLocal(all); plansList = plansList.filter(p => p.id !== id); }
        plansList = plansList.filter(p => p.id !== id);
        const next = sortPlans()[0];
        if (next) loadPlan(next); else loadOriginal();
        status('Plano apagado.', 'ok');
      } catch (_) { status('Não foi possível apagar o plano.', 'bad'); }
    }
    closeForm(); refreshPlanSelect();
  });

  let guestTimer = null;
  $('pl-guests').addEventListener('input', e => {
    plan.guests = Math.max(0, Math.min(5000, parseInt(e.target.value, 10) || 0));
    updatePanel(); clearTimeout(guestTimer); guestTimer = setTimeout(scheduleSave, 500);
  });
  $('pl-standing').addEventListener('change', e => { plan.standing = e.target.checked; updatePanel(); scheduleSave(); });
  $('sug-type').addEventListener('change', () => renderSuggest(missing));
  $('sug-add').addEventListener('click', () => {
    if (!sugSpots.length) return;
    const all = sugSpots.length * TYPES[$('sug-type').value].seats >= missing, before = snapshot();
    selectMany(placeMany($('sug-type').value, sugSpots)); commit(before);    // um só "Desfazer" retira todas
    if (all) closePop(true);                              // se ainda faltarem lugares, o resumo fica aberto
  });

  /* ================= Novo evento: ponto de partida ================= */
  let startSeen = false, storeReady = false;
  function openStart(first) {
    startSeen = true; closePop(); arm(null); armZone(null); setMulti(false);
    $('start-name').value = '';
    $('start-close').textContent = first ? 'Ver primeiro o exemplo' : 'Cancelar';
    $('start').hidden = false; $('start-guests').focus(); if (!S.coarse) $('start-guests').select();
  }
  function closeStart() { $('start').hidden = true; $('tb-add').focus(); }
  // a primeira vez que se planeia, sem planos guardados nem alterações, começa-se por aqui
  function maybeStart() { if (storeReady && !startSeen && S.mode === 'plan' && !plan.id && !past.length && !plansList.length) openStart(true); }
  async function createEvent(kind) {
    if (store.dirty) { clearTimeout(store.timer); save(); }                   // não perder a última alteração do plano que se fecha
    const guests = Math.max(0, Math.min(5000, parseInt($('start-guests').value, 10) || 0));
    const base = $('start-name').value.trim() || { dinner: 'Jantar', cocktail: 'Cocktail', empty: 'Evento' }[kind];
    const names = new Set(plansList.map(q => q.name)); let name = base; for (let i = 2; names.has(name); i++) name = `${base} (${i})`;
    plan = { id: null, name, guests, standing: kind === 'cocktail', items: [], zones: [] };
    past = []; future = []; clearSel(); setItems([]); setLevel(0);
    const put = (type, n) => { if (n > 0) placeMany(type, freeSpots(type, n, 0, kind === 'cocktail')); };
    if (kind === 'dinner') put('r10', Math.ceil(guests / TYPES.r10.seats));
    if (kind === 'cocktail') { put('buffet', 2 * Math.ceil(guests / 80)); put('re4', Math.ceil(guests / 4 / TYPES.re4.seats)); }
    $('pl-guests').value = guests || '';
    refresh(); scheduleSave(); refreshPlanSelect(); closeStart();
    if (kind === 'dinner' && missing > 0) togglePop($('tb-sum'));             // não coube toda a gente: mostra logo o que falta
  }
  document.querySelectorAll('.start-kind').forEach(b => b.addEventListener('click', () => createEvent(b.dataset.kind)));
  $('start-close').addEventListener('click', closeStart);
  window.addEventListener('keydown', e => {
    if ($('start').hidden) return;
    if (e.code === 'Escape') { e.stopImmediatePropagation(); closeStart(); }
    else if (e.code === 'Tab') {                          // o foco não sai do painel
      const f = [...$('start').querySelectorAll('input, button')], i = f.indexOf(document.activeElement);
      if (e.shiftKey ? i <= 0 : i === f.length - 1) { e.preventDefault(); f[e.shiftKey ? f.length - 1 : 0].focus(); }
    }
  }, true);
  $('pl-snap').addEventListener('change', e => { snap = e.target.checked; });
  $('pl-undo').addEventListener('click', undo);
  $('pl-redo').addEventListener('click', redo);
  $('pl-top').addEventListener('click', () => { closePop(); S.planView('top'); });
  $('pl-persp').addEventListener('click', () => { closePop(); S.planView('persp'); });
  $('sel-type').addEventListener('change', e => changeType(e.target.value));
  $('sel-rotl').addEventListener('click', () => rotateSelected(-15));
  $('sel-rotr').addEventListener('click', () => rotateSelected(15));
  $('sel-dup').addEventListener('click', duplicateSelected);
  $('sel-del').addEventListener('click', removeSelected);
  $('sel-close').addEventListener('click', () => select(null));
  $('pl-export').addEventListener('click', exportPlan);
  $('pl-save-file').addEventListener('click', savePlanFile);
  $('pl-open-file').addEventListener('click', () => $('pl-file').click());
  $('pl-file').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; openPlanFile(f); });

  /* ================= Exportar planta (PNG para imprimir) ================= */
  // uma imagem por piso: cada uma com o seu título, contagens desse piso e escala
  function drawPlan(lvl) {
    const P = 50, ML = 70, MT = 210, MB = 150, PW = HX * 2 * P, W = PW + ML * 2, H = HZ * 2 * P + MT + MB;
    const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d', { willReadFrequently: true });
    const floor = lvl === GAL ? 'Galeria (piso superior)' : 'Rés-do-chão';
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#22252e'; g.font = '44px Marcellus, Georgia, serif'; g.textAlign = 'left'; g.fillText(`${plan.name} · ${floor}`, ML, 70);
    const here = plan.items.filter(d => lvlOf(d) === lvl);
    let tables = 0, seats = 0; here.forEach(d => { if (TYPES[d.type].seats) { tables++; seats += TYPES[d.type].seats; } });
    let allSeats = 0; plan.items.forEach(d => { allSeats += TYPES[d.type].seats || 0; });
    g.font = '22px "Instrument Sans", system-ui, sans-serif'; g.fillStyle = '#555';
    const date = new Date().toLocaleDateString('pt-PT', { day: 'numeric', month: 'long', year: 'numeric' });
    const total = allSeats !== seats ? ` (${allSeats} no total dos dois pisos)` : '';
    g.fillText(`Neste piso: ${tables} mesas, ${seats} lugares${total}${plan.guests ? `. ${plan.guests} participantes` : ''}. Gerado a ${date}.`, ML, 108);
    const cnt = typeCounts().map(({ T, n, up }) => [T, lvl === GAL ? up : n - up]).filter(([, k]) => k > 0).map(([T, k]) => `${T.short}: ${k}`).join(',   ');
    g.font = '19px "Instrument Sans", system-ui, sans-serif'; g.fillStyle = '#777';
    g.fillText(cnt || 'Sem peças neste piso.', ML, 140);
    drawFloorPlan(g, lvl, ML, MT, P, false);
    // escala
    g.textAlign = 'left'; g.fillStyle = '#22252e'; g.fillRect(ML, H - 90, 5 * P, 6);
    g.font = '20px "Instrument Sans", system-ui, sans-serif'; g.fillText('5 m', ML + 5 * P + 12, H - 83);
    g.fillStyle = '#777'; g.fillText('Planta à escala. Posição das peças aproximada.', ML, H - 45);
    return c;
  }
  function drawFloorPlan(g, lvl, ML, MT, P, titled) {
    const X = x => ML + (x + HX) * P, Z = z => MT + (z + HZ) * P;
    if (titled) { g.fillStyle = '#22252e'; g.font = '600 26px "Instrument Sans", system-ui, sans-serif'; g.textAlign = 'left'; g.fillText(lvl === GAL ? 'Galeria (piso superior)' : 'Rés-do-chão', ML, MT - 24); }
    if (lvl === GAL) { drawGalleryBase(g, X, Z, P); drawItems(g, lvl, X, Z, P); return; }
    // salão (desenhado em coordenadas de desenho e escalado por KX, KZ à volta do centro)
    g.save(); g.translate(X(0), Z(0)); g.scale(KX, KZ); g.translate(-X(0), -Z(0));
    const HXd = E.HX, HZd = E.HZ, XD = x => X(0) + x * P, ZD = z => Z(0) + z * P;
    g.fillStyle = '#f4efe6'; g.fillRect(XD(-HXd), ZD(-HZd), HXd * 2 * P, HZd * 2 * P);
    g.fillStyle = '#e8d3b8';
    E.PLATFORMS.forEach(([x0, x1, z0, z1]) => g.fillRect(XD(x0), ZD(z0), (x1 - x0) * P, (z1 - z0) * P));
    g.beginPath(); E.BAR_PLAT.forEach(([x, z], k) => g[k ? 'lineTo' : 'moveTo'](XD(x / KX), ZD(z / KZ))); g.closePath(); g.fill();
    g.strokeStyle = '#b08a62'; g.lineWidth = 3; g.beginPath(); [-1, 1].forEach(sg => { g.moveTo(XD(sg * E.PI_X), ZD(E.LAT_Z0)); g.lineTo(XD(sg * HXd), ZD(E.LAT_Z0)); }); g.stroke();   // degrau nas laterais
    g.fillStyle = '#6f4326'; g.fillRect(XD(-HXd) - 4, ZD(E.MAIN_DOOR_Z - 1.1), 10, 2.2 * P);
    g.fillStyle = '#2e5c8a'; g.fillRect(XD(HXd) - 6, ZD(E.WC_DOOR_Z - 0.55), 10, 1.1 * P);
    g.setLineDash([10, 8]); g.strokeStyle = '#b9a88f'; g.lineWidth = 2; g.beginPath(); E.ellPts().forEach(([x, z], k) => g[k ? 'lineTo' : 'moveTo'](XD(x), ZD(z))); g.lineTo(XD(E.GXE), ZD(E.GZE)); g.lineTo(XD(-E.GXE), ZD(E.GZE)); g.closePath(); g.stroke(); g.setLineDash([]);
    g.strokeStyle = '#7e2f2b'; g.lineWidth = 10; g.beginPath(); g.arc(XD(0), ZD(E.BAR_CZ), E.BAR_R * P, Math.PI / 2 - E.BAR_A, Math.PI / 2 + E.BAR_A); g.stroke();
    g.fillStyle = '#c79a45'; E.colPos.forEach(([x, z]) => { g.beginPath(); g.arc(XD(x), ZD(z), 0.22 * P, 0, Math.PI * 2); g.fill(); });
    g.strokeStyle = '#22252e'; g.lineWidth = 4; g.strokeRect(XD(-HXd), ZD(-HZd), HXd * 2 * P, HZd * 2 * P);
    g.restore();
    // palco redondo e escadaria em ferradura (metros reais)
    const polyP = pts => { g.beginPath(); pts.forEach(([x, z], k) => g[k ? 'lineTo' : 'moveTo'](X(x), Z(z))); g.closePath(); g.fill(); };
    g.fillStyle = '#ead9cf'; polyP(E.STAGE_OUTLINE);
    g.fillStyle = '#d9d2c5'; E.FLIGHT_OUTLINES.forEach(polyP);
    g.fillStyle = '#c9c0b0'; polyP(E.LANDING_OUTLINE);
    g.strokeStyle = '#b9ab94'; g.lineWidth = 1;
    for (let i = 1; i < 22; i++) {
      const a = E.FL_A0 + (E.FL_A1 - E.FL_A0) * i / 22;
      [-1, 1].forEach(sg => { g.beginPath(); g.moveTo(X(sg * E.FL_R1 * Math.sin(a)), Z(E.ST_ZC + E.FL_R1 * Math.cos(a))); g.lineTo(X(sg * E.FL_R2 * Math.sin(a)), Z(E.ST_ZC + E.FL_R2 * Math.cos(a))); g.stroke(); });
    }
    g.fillStyle = '#8b7d6b'; g.font = '24px "Instrument Sans", system-ui, sans-serif'; g.textAlign = 'center';
    g.fillText('Bar', X(0), Z(-17.2 * KZ)); g.fillText('Palco', X(0), Z(E.ST_ZC)); g.fillText('Escadaria', X(0), Z(E.WALK_Z + 0.7));
    g.save(); g.translate(X(HX) + 26, Z(E.WC_DOOR_Z * KZ)); g.rotate(Math.PI / 2); g.fillText('WC', 0, 0); g.restore();
    g.save(); g.translate(X(-HX) - 22, Z(E.MAIN_DOOR_Z * KZ)); g.rotate(-Math.PI / 2); g.fillText('Entrada principal', 0, 0); g.restore();
    g.save(); g.textAlign = 'center'; g.fillStyle = '#8b7d6b'; g.font = '20px "Instrument Sans", system-ui, sans-serif';
    E.CORNER_STAIRS.forEach(cs => { g.fillStyle = '#d9d2c5'; g.fillRect(X(cs.x0), Z(cs.z0), (cs.x1 - cs.x0) * P, (cs.z1 - cs.z0) * P); });
    g.restore();
    drawItems(g, 0, X, Z, P);
  }
  // galeria: piso em anel à volta do vazio central, com o patamar e as aberturas das escadas
  function drawGalleryBase(g, X, Z, P) {
    const step = 0.1;
    g.fillStyle = '#f4efe6';
    for (let x = -HX; x < HX; x += step) for (let z = -HZ; z < HZ; z += step) if (E.inGalleryW(x + step / 2, z + step / 2)) g.fillRect(X(x), Z(z), step * P + 0.6, step * P + 0.6);
    g.strokeStyle = '#22252e'; g.lineWidth = 4; g.strokeRect(X(-HX), Z(-HZ), HX * 2 * P, HZ * 2 * P);
    g.fillStyle = '#c79a45'; E.colPos.forEach(([x, z]) => { g.beginPath(); g.arc(X(x * KX), Z(z * KZ), 0.22 * P, 0, Math.PI * 2); g.fill(); });
    g.fillStyle = '#8b7d6b'; g.font = '24px "Instrument Sans", system-ui, sans-serif'; g.textAlign = 'center';
    g.fillText('Vazio sobre o salão', X(0), Z(0)); g.fillText('Patamar', X(0), Z(E.WALK_Z + 0.7));
  }
  const zoneTags = [];
  function drawItems(g, lvl, X, Z, P) {
    plan.zones.filter(z => z.lvl === lvl && !z.hidden).forEach(z => {
      g.save(); g.globalAlpha = 0.22; g.fillStyle = z.color; g.fillRect(X(z.x0), Z(z.z0), (z.x1 - z.x0) * P, (z.z1 - z.z0) * P);
      g.globalAlpha = 1; g.strokeStyle = z.color; g.lineWidth = 3; g.strokeRect(X(z.x0), Z(z.z0), (z.x1 - z.x0) * P, (z.z1 - z.z0) * P);
      g.restore();
    });
    zoneTags.push(() => plan.zones.filter(z => z.lvl === lvl && !z.hidden).forEach(z => {
      // nome por cima das mesas, numa etiqueta com fundo branco
      g.save(); g.font = '600 22px "Instrument Sans", system-ui, sans-serif'; g.textAlign = 'left'; g.textBaseline = 'middle';
      const w = g.measureText(z.name).width + 20, x = X(z.x0) + 6, y = Z(z.z0) + 6;
      g.fillStyle = 'rgba(255,255,255,0.92)'; g.fillRect(x, y, w, 32); g.strokeStyle = z.color; g.lineWidth = 2; g.strokeRect(x, y, w, 32);
      g.fillStyle = z.color; g.fillText(z.name, x + 10, y + 17); g.restore();
    }));
    plan.items.filter(d => lvlOf(d) === lvl).forEach(d => {
      const T = TYPES[d.type], bad = conflicts.has(d.id);
      g.save(); g.translate(X(d.x), Z(d.z)); g.rotate(-d.rot);
      g.fillStyle = '#c58f55';
      T.chairs.forEach(([x, z, r]) => { g.save(); g.translate(x * P, z * P); g.rotate(-r); g.fillRect(-0.21 * P, -0.2 * P, 0.42 * P, 0.4 * P); g.restore(); });
      g.fillStyle = T.seats ? '#22252e' : '#5b5e68';
      if (T.shape === 'round') { g.beginPath(); g.arc(0, 0, T.R * P, 0, Math.PI * 2); g.fill(); }
      else if (T.shape === 'oval') { g.beginPath(); g.ellipse(0, 0, T.w / 2 * P, T.d / 2 * P, 0, 0, Math.PI * 2); g.fill(); }
      else if (T.barrier) {
        g.strokeStyle = '#22252e'; g.lineWidth = 0.05 * P; g.setLineDash([0.18 * P, 0.08 * P]);
        g.beginPath(); g.moveTo(-T.w / 2 * P, 0); g.lineTo(T.w / 2 * P, 0); g.stroke(); g.setLineDash([]);
        [-1, 1].forEach(k => { g.beginPath(); g.arc(k * T.w / 2 * P, 0, BASE_R * P, 0, Math.PI * 2); g.fill(); });
      }
      else g.fillRect(-T.w / 2 * P, -T.d / 2 * P, T.w * P, T.d * P);
      if (bad) { g.strokeStyle = '#d6453a'; g.lineWidth = 5; if (T.shape === 'round') { g.beginPath(); g.arc(0, 0, T.R * P + 4, 0, Math.PI * 2); g.stroke(); } else g.strokeRect(-T.w / 2 * P - 4, -T.d / 2 * P - 4, T.w * P + 8, T.d * P + 8); }
      g.restore();
      g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
      if (T.seats) { g.font = '600 26px "Instrument Sans", system-ui, sans-serif'; g.fillText(String(d.n), X(d.x), Z(d.z)); }
      else if (T.key === 'buffet') { g.font = '18px "Instrument Sans", system-ui, sans-serif'; g.fillText('Buffet', X(d.x), Z(d.z)); }
      g.textBaseline = 'alphabetic';
    });
    zoneTags.splice(0).forEach(f => f());
  }
  // duas imagens, uma por piso. Descarregadas uma de cada vez para o browser (ou o claude.ai) não as bloquear.
  async function exportPlan() {
    if (!canDownload) return;
    const floors = [[0, 'res-do-chao'], [GAL, 'galeria']];
    try {
      for (let i = 0; i < floors.length; i++) {
        const [lvl, tag] = floors[i];
        const blob = await new Promise(r => drawPlan(lvl).toBlob(r, 'image/png'));
        await saveBlob(blob, `planta-${fileSlug()}-${tag}.png`);
        if (!downloads && i < floors.length - 1) await new Promise(r => setTimeout(r, 400));
      }
      status('Imagens descarregadas: rés-do-chão e galeria.', 'ok');
    } catch (err) { downloadError(err, 'Não foi possível exportar as imagens.'); }
  }
  function downloadError(err, msg) {
    if (err && err.code === 'declined') return;
    if (err && err.code === 'rate_limited') status('Já há um pedido de download aberto.', 'bad');
    else status(msg, 'bad');
  }

  /* ================= Ficheiro do plano (.json): levar para outro computador ou enviar a alguém ================= */
  const FILE_APP = 'salao-eventos-planeador';
  async function savePlanFile() {
    if (!canDownload) return;
    const body = { app: FILE_APP, version: 1, name: plan.name, guests: plan.guests || 0,
      items: plan.items.map(({ id, type, x, z, rot, n, lvl }) => ({ id, type, x, z, rot, n, lvl })),
      zones: plan.zones.map(z => ({ ...z })), ...(plan.standing && { standing: true }), kx: KX, kz: KZ, geo: GEO, savedAt: new Date().toISOString() };
    const blob = new Blob([JSON.stringify(body, null, 1)], { type: 'application/json' });
    try { await saveBlob(blob, `plano-${fileSlug()}.json`); status('Ficheiro do plano descarregado.', 'ok'); }
    catch (err) { downloadError(err, 'Não foi possível guardar o ficheiro.'); }
  }
  // o ficheiro vem de fora: só se aceitam tipos conhecidos e números dentro de limites razoáveis
  function sanitizeFile(o) {
    if (!o || typeof o !== 'object' || !Array.isArray(o.items)) return null;
    const num = (v, lo, hi) => (typeof v === 'number' && isFinite(v)) ? Math.max(lo, Math.min(hi, v)) : null;
    const items = o.items.slice(0, 1000).map(d => {
      if (!d || typeof d !== 'object' || typeof d.type !== 'string' || REMOVED.has(d.type)) return null;
      const type = fixType(d.type), x = num(d.x, -60, 60), z = num(d.z, -60, 60);
      if (x === null || z === null) return null;
      const it = { id: uid(), type, x, z, rot: num(d.rot, -100, 100) || 0 };
      if (d.lvl === GAL) it.lvl = GAL;
      if (TYPES[type].seats && Number.isInteger(d.n)) it.n = Math.max(1, Math.min(999, d.n));
      return it;
    }).filter(Boolean);
    const zones = (Array.isArray(o.zones) ? o.zones : []).slice(0, 100).map(z => {
      if (!z || typeof z !== 'object') return null;
      const c = ['x0', 'x1', 'z0', 'z1'].map(k => num(z[k], -60, 60));
      if (c.includes(null)) return null;
      return { id: uid(), name: String(z.name || 'Zona').slice(0, 40), color: /^#[0-9a-f]{6}$/i.test(z.color) ? z.color : ZONE_COLORS[0],
        lvl: z.lvl === GAL ? GAL : 0, x0: Math.min(c[0], c[1]), x1: Math.max(c[0], c[1]), z0: Math.min(c[2], c[3]), z1: Math.max(c[2], c[3]), hidden: !!z.hidden };
    }).filter(Boolean);
    return { name: String(o.name || 'Plano importado').trim().slice(0, 60) || 'Plano importado',
      guests: Math.round(num(o.guests, 0, 5000) || 0), standing: o.standing === true, items, zones,
      kx: num(o.kx, 0.1, 10) || KX, kz: num(o.kz, 0.1, 10) || KZ, geo: Math.round(num(o.geo, 1, GEO) || GEO) };
  }
  async function openPlanFile(file) {
    if (!file) return;
    if (file.size > 2e6) { status('Esse ficheiro é demasiado grande para ser um plano.', 'bad'); return; }
    let p = null;
    try { p = sanitizeFile(JSON.parse(await file.text())); } catch (_) { p = null; }
    if (!p) { status('Esse ficheiro não é um plano deste salão.', 'bad'); return; }
    const names = new Set(plansList.map(q => q.name));
    let name = p.name; for (let i = 2; names.has(name); i++) name = `${p.name} (${i})`;
    plan = { id: null, name, guests: p.guests, standing: p.standing, items: [], zones: p.zones };
    past = []; future = []; clearSel(); setItems(migrateItems(p));
    $('pl-guests').value = plan.guests || '';
    scheduleSave(); refreshPlanSelect();
    status(`Plano "${name}" aberto a partir do ficheiro.`, 'ok');
  }

  /* ================= Zona de configuração: medidas das peças ================= */
  const cfgState = { types: {}, rev: null, saving: false, again: false, timer: null, dirty: false, editing: false };
  const CFG_LOCAL = 'salao-medidas-v1';
  const toUnit = (f, v) => f.unit === 'cm' ? Math.round(v * 100) : v;
  const fromUnit = (f, v) => f.unit === 'cm' ? v / 100 : v;
  const effDims = k => ({ ...DEFAULT_DIMS[k], ...(cfgState.types[k] || {}) });
  const isDefault = k => TYPE_ORDER.includes(k) && FIELDS[k].every(f => Math.abs(toUnit(f, effDims(k)[f.key]) - toUnit(f, DEFAULT_DIMS[k][f.key])) < 1e-9);
  function cfgStatus(t, tone) { const el = $('cfg-status'); el.textContent = t; el.dataset.tone = tone || ''; }

  // aplica a configuração inteira: medidas, nomes, botões, e reconstrói as peças do plano aberto (conflitos incluídos)
  function applyConfig() {
    let any = false;
    TYPE_ORDER.forEach(k => { if (applyDims(k, effDims(k))) any = true; });
    refreshTypeUI();
    if (any) { const keep = selected, keepSet = new Set(selSet); setItems(plan.items); selSet = new Set([...keepSet].filter(id => objs.has(id))); selected = keep && objs.has(keep) ? keep : null; refresh(); }
    if (armed) arm(armed);
    renderCfg();
  }
  function renderCfg() {
    const list = $('cfg-list'); if ($('cfg').hidden) return;
    TYPE_ORDER.forEach(k => {
      const box = list.querySelector(`[data-type="${k}"]`); if (!box) return;
      box.querySelector('.cfg-name').textContent = TYPES[k].name;
      box.querySelector('.cfg-icon').innerHTML = typeIcon(TYPES[k]);
      const reset = box.querySelector('.cfg-reset'); reset.hidden = isDefault(k);
      FIELDS[k].forEach(f => {
        const inp = box.querySelector(`input[data-key="${f.key}"]`);
        if (document.activeElement !== inp) { inp.value = toUnit(f, effDims(k)[f.key]); inp.removeAttribute('aria-invalid'); }
      });
    });
    $('cfg-reset-all').disabled = TYPE_ORDER.every(isDefault);
  }
  function buildCfg() {
    const list = $('cfg-list'); list.innerHTML = '';
    TYPE_ORDER.forEach(k => {
      const box = document.createElement('fieldset'); box.className = 'cfg-type'; box.dataset.type = k;
      const lg = document.createElement('legend');
      lg.innerHTML = `<span class="cfg-icon"></span><span class="cfg-name"></span>`;
      const reset = document.createElement('button'); reset.type = 'button'; reset.className = 'cfg-reset'; reset.textContent = 'Repor';
      reset.setAttribute('aria-label', 'Repor as medidas originais');
      reset.addEventListener('click', () => { delete cfgState.types[k]; applyConfig(); saveCfgSoon(); });
      lg.append(reset); box.append(lg);
      const grid = document.createElement('div'); grid.className = 'cfg-fields';
      FIELDS[k].forEach(f => {
        const lab = document.createElement('label'); lab.className = 'cfg-field';
        const txt = document.createElement('span'); txt.textContent = f.unit ? `${f.label} (${f.unit})` : f.label;
        const inp = document.createElement('input'); inp.type = 'number'; inp.inputMode = 'numeric'; inp.step = '1';
        inp.min = f.min; inp.max = f.max; inp.dataset.key = f.key;
        // aplica enquanto se escreve, só com valores válidos; ao sair do campo, volta ao último valor válido
        inp.addEventListener('input', () => {
          const v = Number(inp.value);
          const ok = inp.value !== '' && Number.isFinite(v) && v >= f.min && v <= f.max && (f.unit || Number.isInteger(v));
          if (ok) inp.removeAttribute('aria-invalid'); else inp.setAttribute('aria-invalid', 'true');
          if (!ok) { cfgStatus(`${f.label}: entre ${f.min} e ${f.max}${f.unit ? ' ' + f.unit : ''}.`, 'bad'); return; }
          const cur = { ...(cfgState.types[k] || {}) }; cur[f.key] = fromUnit(f, f.unit ? Math.round(v) : v);
          cfgState.types[k] = cur;
          // guarda só o que difere do original
          Object.keys(cur).forEach(key => { if (Math.abs(cur[key] - DEFAULT_DIMS[k][key]) < 1e-9) delete cur[key]; });
          if (!Object.keys(cur).length) delete cfgState.types[k];
          applyConfig(); saveCfgSoon();
        });
        inp.addEventListener('focus', () => { cfgState.editing = true; });
        inp.addEventListener('blur', () => { cfgState.editing = false; renderCfg(); });
        lab.append(txt, inp); grid.append(lab);
      });
      box.append(grid); list.append(box);
    });
  }
  let cfgOpener = null;
  function openCfg() {
    cfgOpener = document.activeElement; $('cfg').hidden = false; buildCfg(); renderCfg();
    const first = $('cfg-list').querySelector('input'); if (first) first.focus({ preventScroll: true });
  }
  function closeCfg() { $('cfg').hidden = true; if (cfgOpener && cfgOpener.focus) cfgOpener.focus(); }
  $('pl-cfg').addEventListener('click', () => { closePop(); openCfg(); cfgOpener = $('tb-add'); });
  $('cfg-close').addEventListener('click', closeCfg);
  $('cfg').addEventListener('pointerdown', e => { if (e.target === $('cfg')) closeCfg(); });
  window.addEventListener('keydown', e => { if (e.code === 'Escape' && !$('cfg').hidden) { e.stopPropagation(); closeCfg(); } }, true);
  $('cfg-reset-all').addEventListener('click', () => { cfgState.types = {}; applyConfig(); saveCfgSoon(); });

  function saveCfgSoon() { cfgState.dirty = true; clearTimeout(cfgState.timer); cfgStatus('A guardar…'); cfgState.timer = setTimeout(saveCfg, 600); }
  async function saveCfg() {
    if (cfgState.saving) { cfgState.again = true; return; }
    cfgState.saving = true;
    const rev = uid(), body = { types: JSON.parse(JSON.stringify(cfgState.types)), rev, updatedAt: Date.now() };
    try {
      if (store.kind === 'db') { cfgState.rev = rev; await store.db.doc('config/medidas').set(body); cfgStatus('Guardado para todos os planos.', 'ok'); }
      else { try { localStorage.setItem(CFG_LOCAL, JSON.stringify(body)); } catch (_) {} cfgStatus('Guardado só neste browser.', 'ok'); }
    } catch (err) {
      const code = err && err.code;
      cfgStatus(code === 'invalid_argument' || code === 'permission_denied' ? 'Não tens permissão para mudar as medidas. As alterações só valem nesta janela.' : 'Não foi possível guardar as medidas. Altera um valor para tentar de novo.', 'bad');
    }
    cfgState.saving = false;
    if (cfgState.again) { cfgState.again = false; saveCfg(); } else cfgState.dirty = false;
  }
  function receiveCfg(doc) {
    if (!doc || doc.rev === cfgState.rev || cfgState.dirty || cfgState.saving || cfgState.editing) return;
    cfgState.rev = doc.rev || null; cfgState.types = (doc.types && typeof doc.types === 'object') ? sanitizeCfg(doc.types) : {};
    applyConfig();
  }
  // os dados partilhados não são de confiança: só números dentro dos limites de cada campo
  function sanitizeCfg(t) {
    const out = {};
    TYPE_ORDER.forEach(k => {
      const src = t[k]; if (!src || typeof src !== 'object') return;
      const o = {};
      FIELDS[k].forEach(f => {
        const v = Number(src[f.key]); if (!Number.isFinite(v)) return;
        const u = toUnit(f, v); if (u >= f.min && u <= f.max) o[f.key] = fromUnit(f, f.unit ? Math.round(u) : Math.round(u));
      });
      if (Object.keys(o).length) out[k] = o;
    });
    return out;
  }
  function initCfg() {
    if (store.kind === 'db') {
      store.db.doc('config/medidas').onSnapshot(snap => { if (snap.exists) receiveCfg(snap.data()); },
        () => cfgStatus('Perdeu-se a ligação às medidas guardadas. Recarrega a página.', 'bad'));
    } else {
      try { const raw = localStorage.getItem(CFG_LOCAL); if (raw) receiveCfg(JSON.parse(raw)); } catch (_) {}
    }
  }

  /* ================= Arranque ================= */
  loadOriginal();
  initStore();
  window.SalaoPlanner = { seatPose, get selSet() { return selSet; }, selectMany, toggleSel, duplicateSelected, rotateSelected, removeSelected, setMulti, TYPES, get plan() { return plan; }, addItem, select, drawPlan, get conflicts() { return conflicts; }, arm, setLevel, migrateItems, magnet, wallSnap, footprint, openCfg, closeCfg, receiveCfg, get cfg() { return cfgState; }, DEFAULT_DIMS, freeSpots, armZone, finishZone, get zoneDraw() { return zoneDraw; } };
})();

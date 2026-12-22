(function () {
  'use strict';
  THREE.ColorManagement.legacyMode = false;

  /* ============ Dimensões (metros, estimadas a partir das fotos) ============ */
  // Escala real: o edifício é desenhado em "coordenadas de desenho" e encolhido na horizontal por eixo (KX, KZ).
  // Alturas, mesas, cadeiras e o jogador ficam em metros reais.
  // KX fica fixo (calibrado com as laterais, que já tinham a largura certa). Os 780 m² ganham-se alargando só a
  // zona central: o desenho passa de 24 para 24 + 2·DX, e tudo o que é lateral desloca-se DX para fora.
  // Medidas da planta do arquiteto (cotas escritas): interior 24,70 m de largura e ~33,85 m de comprimento.
  const HALL_W = 24.70, HALL_L = 33.85, AREA_M2 = HALL_W * HALL_L, HZ = 18;
  const KZ = HALL_L / (HZ * 2);                  // 1
  const KX = 700 / 36 / 24;                      // ≈ 0,81 (calibração das laterais; não muda)
  const HX = AREA_M2 / HALL_L / 2 / KX;          // ≈ 13,37 → 21,7 m de largura real
  const DX = HX - 12;                            // quanto as laterais se afastaram do centro (desenho)
  const PI_X = 8.2 + DX;                         // aresta interior dos estrados laterais (desenho)
  const PB = (12 - 8.2) * KX;                    // largura real da faixa elevada à volta do salão (≈ 3,08 m)
  const sx = x => Math.abs(x) > 7 ? x + Math.sign(x) * DX : x;   // desloca para fora pontos laterais antigos

  // Parede do jardim: janela, janela, janela, PORTA, janela, janela, janela — 7 vãos entre colunas.
  // Planta: vãos de 4,13 m; a porta principal fica 1,81 m para o lado do palco em relação ao meio do salão.
  const BAY = 4.13 / KZ, BAY_Z0 = 1.81 / KZ;     // eixo da porta principal (desenho)
  const bayCenters = [-3, -2, -1, 0, 1, 2, 3].map(i => BAY_Z0 + i * BAY);
  const bayCols = [-3.5, -2.5, -1.5, -0.5, 0.5, 1.5, 2.5, 3.5].map(i => BAY_Z0 + i * BAY);
  const MAIN_DOOR_Z = BAY_Z0;

  // Palco em meio círculo, encostado à faixa elevada do topo, com a escadaria em ferradura por cima:
  // dois lanços curvos descem do patamar junto à porta em arco da galeria e aterram no próprio palco.
  // Tudo em metros reais.
  const STAGE_H = 0.45, ST_ZC = HALL_L / 2 - 4.07, ST_R = 3.07;   // planta: palco Ø6,14 m, centro a 4,07 m da parede do fundo  // ≈ FL_R2 (+2 cm contra z-fighting): o rebordo do palco é o lado de fora dos lanços
  const FL_R1 = 2.0, FL_R2 = 3.0, FL_A0 = 40 * Math.PI / 180, FL_A1 = 128 * Math.PI / 180;
  const WALK_Z = ST_ZC + FL_R2 * Math.cos(FL_A0);           // passadiço junto à parede (≈16,8)
  const LAND_Z = ST_ZC + FL_R1 * Math.cos(FL_A0);           // frente do patamar (≈15,65)
  const LAND_X0 = FL_R1 * Math.sin(FL_A0), LAND_X1 = FL_R2 * Math.sin(FL_A0);
  const RECESS_HX = 4.2;                                    // vão de pé-direito duplo sobre o palco
  // planta: colunas a 2,06 m das paredes laterais, aresta da galeria a 3,10 m; no topo do palco a galeria tem 2,5 m
  const GX = (HALL_W / 2 - 2.06) / KX, GZ = 15;   // linha das colunas laterais (desenho)
  const GXE = (HALL_W / 2 - 3.10) / KX, GZE = (HALL_L / 2 - 2.52) / KZ;   // aresta interior da galeria (laterais / topo do palco)
  // lado do bar: o vão central acaba em meia-elipse (planta: ponta a 3,0 m da parede, começa a curvar 9,1 m antes)
  const ELL_ZC = (-HALL_L / 2 + 3.0 + 6.08) / KZ, ELL_AZ = 6.08 / KZ, ELL_AX = GXE;
  const inEllHole = (x, z) => z > ELL_ZC || (x / ELL_AX) ** 2 + ((z - ELL_ZC) / ELL_AZ) ** 2 < 1;   // vão aberto (desenho)
  const ellPts = (n = 32) => Array.from({ length: n + 1 }, (_, i) => { const t = Math.PI * i / n; return [-ELL_AX * Math.cos(t), ELL_ZC - ELL_AZ * Math.sin(t)]; });
  const GAL_Y = 4, SLAB = 0.6;       // piso da galeria e espessura da laje
  const UP_Y = 7.5;                  // teto da galeria superior
  const STEP = 0.62, EYE = 1.62;     // degrau máximo e altura dos olhos
  // planta do andar: as duas varandas de ferro estão no eixo da porta principal.
  // planta do salão: a porta da casa de banho fica junto à coluna do lado do bar, a ~1 m do meio do salão.
  const BALC_Z = BAY_Z0;
  const MAIN_LAND_HW = 1.7 / KZ, MAIN_LAND_H = 0.2;   // patamar da porta principal: 3,4 m de largura, 20 cm de altura
  const WC_DOOR_Z = (BAY_Z0 * KZ - 2.07 - 0.75) / KZ;
  // estrados de madeira [x0, x1, z0, z1, altura] — fonte única para 3D, colisões, minimapa e planta
  // A faixa elevada tem a mesma largura real (PB) em todo o perímetro: laterais de ponta a ponta
  // (incluindo junto ao bar) e topo do palco, dos dois lados deste.
  const LAT_Z0 = -9.0 / KZ;   // onde as laterais (40 cm) descem para o piso do bar (30 cm): junto à 1.ª coluna, longe das escadas
  const PLATFORMS = [
    // lateral esquerda (jardim): em frente à porta principal desce para um patamar mais baixo, com espelho de azulejo,
    // que não chega ao chão (ao contrário da casa de banho)
    [-HX, -PI_X, LAT_Z0, MAIN_DOOR_Z - MAIN_LAND_HW, 0.4], [-HX, -PI_X, MAIN_DOOR_Z + MAIN_LAND_HW, HZ, 0.4],
    [-HX, -PI_X, MAIN_DOOR_Z - MAIN_LAND_HW, MAIN_DOOR_Z + MAIN_LAND_HW, MAIN_LAND_H, 'azulejo'],
    [PI_X, HX, LAT_Z0, WC_DOOR_Z - 1.4, 0.4], [PI_X, HX, WC_DOOR_Z + 1.4, HZ, 0.4],       // lateral direita, interrompida na porta
    [PI_X, HX, WC_DOOR_Z - 1.4, WC_DOOR_Z - 1.05, 0.2], [PI_X, HX, WC_DOOR_Z + 1.05, WC_DOOR_Z + 1.4, 0.2],  // degraus
    [-PI_X, -ST_R / KX, HZ - PB / KZ, HZ, 0.4], [ST_R / KX, PI_X, HZ - PB / KZ, HZ, 0.4],   // faixa do topo, ao lado do palco
    // entre o arco do palco e a faixa (fica por baixo do palco e dos lanços, que são mais altos): sem folgas de chão
    [-ST_R / KX, -LAND_X1 / KX, HZ - PB / KZ, HZ, 0.4], [LAND_X1 / KX, ST_R / KX, HZ - PB / KZ, HZ, 0.4],
  ];
  // Zona do bar, com as escadas dos cantos: um só piso, 10 cm mais baixo do que as laterais, e frente em arco que encontra
  // cada lateral num canto; o piso continua pela faixa lateral até ao degrau (LAT_Z0). Medido nas fotos: 0,95 m à frente do balcão, a meio, e canto a 7,8 m do meio do salão (metros reais).
  const PLAT_H = 0.3, APSE_X = PI_X * KX, APSE_Z0 = -13.73, APSE_Z1 = -7.8;
  const APSE_R = (APSE_X ** 2 + (APSE_Z1 - APSE_Z0) ** 2) / (2 * (APSE_Z1 - APSE_Z0)), APSE_ZC = APSE_Z0 + APSE_R;
  const inBarPlatW = (x, z) => Math.abs(x) > APSE_X ? z < LAT_Z0 * KZ : z < APSE_Z1 && z < APSE_ZC - Math.sqrt(APSE_R ** 2 - x * x);
  const BAR_PLAT = (() => {
    const pts = [], n = 48, a = Math.asin(APSE_X / APSE_R);
    for (let k = 0; k <= n; k++) { const t = -a + 2 * a * k / n; pts.push([APSE_R * Math.sin(t), APSE_ZC - APSE_R * Math.cos(t)]); }
    const zs = LAT_Z0 * KZ, xo = HX * KX, zo = -HZ * KZ;
    return pts.concat([[APSE_X, zs], [xo, zs], [xo, zo], [-xo, zo], [-xo, zs], [-APSE_X, zs]]);
  })();
  // Escadas dos cantos do lado do bar, em U: a entrada está virada para o bar (para o centro do salão).
  // 1.º lanço: sobe da faixa elevada em direção à parede lateral; patamar intermédio encostado a essa parede;
  // 2.º lanço: volta para trás junto à parede do bar e chega à galeria do topo. Abertura na laje por cima.
  const CS_BASE = PLAT_H, CS_NF = 9, CS_T = 0.22, CS_FW = 1.0, CS_SPINE = 0.1, CS_LAND = 0.95;
  const CS_RISE = (GAL_Y - CS_BASE) / (2 * (CS_NF + 1));              // 20 espelhos de 18,5 cm
  const CS_MID = CS_BASE + (CS_NF + 1) * CS_RISE;                     // altura do patamar intermédio (2,2 m)
  const CS_RUN = CS_NF * CS_T;                                        // comprimento de cada lanço (1,98 m)
  const CS_XO = HX * KX, CS_XL = CS_XO - CS_LAND, CS_XA = CS_XL - CS_RUN;   // |x|: parede, início do patamar, pé/topo dos lanços
  const CS_Z0 = -HZ * KZ, CS_ZM = CS_Z0 + CS_FW, CS_Z1 = CS_ZM + CS_SPINE + CS_FW;  // 2.º lanço junto à parede, 1.º à frente
  const CORNER_STAIRS = [-1, 1].map(sg => ({ sg, x0: sg > 0 ? CS_XA : -CS_XO, x1: sg > 0 ? CS_XO : -CS_XA, xa: sg * CS_XA, xl: sg * CS_XL, z0: CS_Z0, z1: CS_Z1, zm: CS_ZM }));
  const inCornerW = (x, z) => CORNER_STAIRS.some(c => x > c.x0 && x < c.x1 && z > c.z0 && z < c.z1);
  // parte da escada em (x, z): 'land' patamar, 'up1' 1.º lanço (u = 0 no pé), 'up2' 2.º lanço (u = 0 no topo)
  function cornerPart(x, z) {
    const ax = Math.abs(x), u = Math.min(1, Math.max(0, (ax - CS_XA) / CS_RUN));
    if (ax >= CS_XL) return { part: 'land', u: 1 };
    return z > CS_ZM + CS_SPINE / 2 ? { part: 'up1', u } : { part: 'up2', u };
  }
  function cornerH(x, z) {
    const c = cornerPart(x, z);
    if (c.part === 'land') return CS_MID;
    return c.part === 'up1' ? CS_BASE + (CS_MID - CS_BASE) * c.u : GAL_Y - (GAL_Y - CS_MID) * c.u;
  }
  // geometria do palco e da escadaria em metros reais (x, z do mundo)
  const polarW = (x, z) => ({ r: Math.hypot(x, z - ST_ZC), a: Math.atan2(Math.abs(x), z - ST_ZC) });
  const inFlightW = (x, z) => { const p = polarW(x, z); return p.r > FL_R1 - 0.02 && p.r < FL_R2 && p.a > FL_A0 && p.a < FL_A1; };
  const flightH = (x, z) => GAL_Y - (GAL_Y - STAGE_H) * Math.min(1, Math.max(0, (polarW(x, z).a - FL_A0) / (FL_A1 - FL_A0)));
  // círculo à volta da escadaria + faixa estreita por baixo do passadiço até à parede (atrás do topo dos lanços)
  const inStageW = (x, z) => z < HZ * KZ && (Math.hypot(x, z - ST_ZC) < ST_R || (z >= WALK_Z && Math.abs(x) < LAND_X1));
  const inLandingW = (x, z) => z >= WALK_Z ? Math.abs(x) < RECESS_HX + 0.01
    : z > LAND_Z - 0.05 && Math.abs(x) < LAND_X0 + (z - LAND_Z) * (LAND_X1 - LAND_X0) / (WALK_Z - LAND_Z);
  // maciço por baixo do patamar (sólido: não se entra nele vindo do palco)
  const inMassifW = (x, z) => z > LAND_Z && z < HZ * KZ && (z >= WALK_Z ? Math.abs(x) < LAND_X1 : inLandingW(x, z));
  // contornos em planta (listas de [x, z] reais) para o minimapa e a planta exportada
  function sectorPts(r1, r2, a0, a1, sg, n = 24) {
    const pts = [];
    for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; pts.push([sg * r2 * Math.sin(a), ST_ZC + r2 * Math.cos(a)]); }
    for (let i = n; i >= 0; i--) { const a = a0 + (a1 - a0) * i / n; pts.push([sg * r1 * Math.sin(a), ST_ZC + r1 * Math.cos(a)]); }
    return pts;
  }
  // contorno do palco: o arco exterior dos lanços continua à frente em meio círculo; atrás, só a faixa do maciço
  const STAGE_OUTLINE = (() => { const p = [], n = 64; for (let i = 0; i <= n; i++) { const a = FL_A0 + (Math.PI * 2 - 2 * FL_A0) * i / n; p.push([ST_R * Math.sin(a), ST_ZC + ST_R * Math.cos(a)]); } return p; })()
    .concat([[-LAND_X1, HZ * KZ], [LAND_X1, HZ * KZ]]);
  const FLIGHT_OUTLINES = [-1, 1].map(sg => sectorPts(FL_R1, FL_R2, FL_A0, FL_A1, sg));
  const LANDING_OUTLINE = [[-LAND_X0, LAND_Z], [LAND_X0, LAND_Z], [LAND_X1, WALK_Z], [RECESS_HX, WALK_Z], [RECESS_HX, HZ * KZ],
    [-RECESS_HX, HZ * KZ], [-RECESS_HX, WALK_Z], [-LAND_X1, WALK_Z]];

  const COL = {
    cream: 0xeee3cb, soffit: 0xf1e7d0, wood: 0xa4663a, woodDark: 0x6e3a20,
    gold: 0xd4a650, white: 0xf4f0e6, cloth: 0x4a4d57, chair: 0xc58f55,
    terra: 0xa0513a, riser: 0x95594a, metal: 0xc4c8cc, stone: 0xece5d6
  };

  /* ============ Renderer ============ */
  const canvas = document.getElementById('scene');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.95;
  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x23252c);
  const camera = new THREE.PerspectiveCamera(72, 1, 0.05, 250);
  camera.rotation.order = 'YXZ';

  const ceilingGroup = new THREE.Group();   // escondido na vista de maquete
  scene.add(ceilingGroup);
  const galleryGroup = new THREE.Group();  // escondido no modo de planeamento (para ver o chão todo)
  scene.add(galleryGroup);

  /* ============ Helpers ============ */
  // willReadFrequently: a tela fica na memória normal e não na da placa gráfica. Quando o telemóvel retira a memória gráfica
  // ao separador, as telas que lá estão ficam vazias, e as texturas (chão, paredes, colunas) voltavam pretas.
  function cv(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d', { willReadFrequently: true }), w, h); return c; }
  function tex(c, rx = 1, ry = 1) {
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry);
    t.anisotropy = maxAniso; t.encoding = THREE.sRGBEncoding; return t;
  }
  /* Todos os materiais passam por aqui. O shader padrão do three.js ganha três coisas:
     1. volume de luz: as ~150 lâmpadas e janelas são calculadas uma vez (ver "Volume de luz") e lidas de duas texturas 3D,
        em vez de custarem um cálculo por luz em cada píxel;
     2. reflexos corrigidos para a caixa da sala, para o chão refletir as janelas no sítio certo;
     3. ladrilho procedimental (com `tile`): juntas sempre nítidas, variação de tom e de inclinação por peça. */
  const VOL_H = 12;
  const baked = { uLampVol: { value: null }, uDayVol: { value: null }, uGroundAO: { value: null } };
  const HAS_VOL = renderer.capabilities.isWebGL2;         // sem WebGL 2 não há texturas 3D: ficam as luzes pontuais
  const F = v => v.toFixed(4);
  const GLSL_PARS = `
    varying vec3 vWP;
    uniform highp sampler3D uLampVol; uniform highp sampler3D uDayVol; uniform sampler2D uGroundAO;
    const vec3 HALL = vec3(${F(HALL_W)}, ${F(VOL_H)}, ${F(HALL_L)});
    // rgb = direção média da luz, a = raiz da intensidade
    vec3 volLight(vec4 t, vec3 n, vec3 color) { return color * t.a * t.a * (0.5 + 0.5 * dot(n, t.rgb * 2.0 - 1.0)); }
    float tileHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  `;
  function realistic(mat, tile) {
    mat.userData.lit = true; mat.dithering = true;                                 // evita faixas nos degradés das paredes
    if (!HAS_VOL) return mat;
    if (tile) mat.defines = Object.assign(mat.defines || {}, { TILE_SIZE: F(tile.size) }, tile.diag ? { TILE_DIAG: 1 } : {});
    mat.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, baked);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;')
        .replace('#include <project_vertex>', `#include <project_vertex>
          vec4 wpos = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            wpos = instanceMatrix * wpos;
          #endif
          vWP = (modelMatrix * wpos).xyz;`);
      const box = THREE.ShaderChunk.envmap_physical_pars_fragment.replace(
        'vec4 envMapColor = textureCubeUV( envMap, reflectVec, roughness );', `
          vec3 bMax = vec3(HALL.x * 0.5, 9.5, HALL.z * 0.5), bMin = vec3(-bMax.x, 0.0, -bMax.z);
          vec3 rv = reflectVec + vec3(equal(reflectVec, vec3(0.0))) * 1e-4;
          vec3 far = max((bMax - vWP) / rv, (bMin - vWP) / rv);
          reflectVec = vWP + reflectVec * max(0.0, min(min(far.x, far.y), far.z)) - vec3(0.0, ENV_Y, 0.0);
          vec4 envMapColor = textureCubeUV( envMap, reflectVec, roughness );`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n#define ENV_Y ' + F(ENV_Y) + GLSL_PARS)
        .replace('#include <envmap_physical_pars_fragment>', box)
        .replace('void main() {', 'void main() { float groundAO = 1.0;')
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          #ifdef TILE_SIZE
            vec2 tp = vWP.xz / TILE_SIZE;
            #ifdef TILE_DIAG
              tp = vec2(tp.x + tp.y, tp.y - tp.x) * 0.70710678;
            #endif
            tp += 0.5;
            vec2 tid = floor(tp), tf = 0.5 - abs(fract(tp) - 0.5), tw = fwidth(tp);
            float jw = 0.0025 / TILE_SIZE;
            vec2 jl = (1.0 - smoothstep(vec2(jw), jw + tw * 1.2, tf)) * min(vec2(1.0), jw * 2.5 / max(tw, vec2(1e-5)));
            float joint = max(jl.x, jl.y), near = 1.0 - smoothstep(0.15, 0.6, max(tw.x, tw.y));
            float h1 = tileHash(tid), h2 = tileHash(tid + 71.3);
            diffuseColor.rgb *= 1.0 + (h1 - 0.5) * 0.09 * near;
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.27, 0.235, 0.195), joint * 0.5);
            roughnessFactor = mix(roughnessFactor + (h2 - 0.5) * 0.1 * near, 0.9, joint);
            if (vWP.y < 1.0) groundAO = texture2D(uGroundAO, vec2(vWP.x / HALL.x + 0.5, 0.5 - vWP.z / HALL.z)).r;
          #endif`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          #ifdef TILE_SIZE
            normal = normalize(normal + (viewMatrix * vec4(h1 - 0.5, 0.0, h2 - 0.5, 0.0)).xyz * 0.012 * near);
          #endif`)
        .replace('#include <lights_fragment_begin>', `#include <lights_fragment_begin>
          {
            vec3 wn = inverseTransformDirection(normal, viewMatrix);
            // afasta o ponto da superfície para não ler a luz do outro lado da laje
            vec3 vuv = (vWP + wn * 0.45) / HALL + vec3(0.5, 0.0, 0.5);
            irradiance += PI * (volLight(texture(uLampVol, vuv), wn, vec3(1.0, 0.74, 0.48)) * LAMP_GAIN
                              + volLight(texture(uDayVol, vuv), wn, vec3(0.90, 0.95, 1.0)) * DAY_GAIN);
          }`)
        // o difuso indireto vem das harmónicas esféricas (só uniforms); o cubo só se lê em materiais com brilho
        .replace('#include <lights_fragment_maps>', `
          #if defined(USE_ENVMAP) && defined(STANDARD)
            radiance += getIBLRadiance(geometry.viewDir, geometry.normal, material.roughness);
            #ifdef TILE_SIZE
              radiance *= 1.9;                            // ladrilho encerado
            #endif
          #endif`)
        .replace('#include <aomap_fragment>', `#include <aomap_fragment>
          reflectedLight.indirectDiffuse *= groundAO; reflectedLight.directDiffuse *= mix(1.0, groundAO, 0.5);
          reflectedLight.indirectSpecular *= groundAO * groundAO;
          #ifdef TILE_SIZE
            reflectedLight.directSpecular *= 0.2;         // sem isto o foco fazia uma mancha branca na vista de cima
          #endif`)
        .replace('#include <common>', '#include <common>\n#define LAMP_GAIN ' + F(LAMP_GAIN) + '\n#define DAY_GAIN ' + F(DAY_GAIN));
    };
    return mat;
  }
  const ENV_Y = 3.2, LAMP_GAIN = 0.72, DAY_GAIN = 0.55;
  function std(color, o = {}) {
    const { tile, ...rest } = o;
    const p = Object.assign({ color, roughness: 0.8, metalness: 0 }, rest);
    // superfícies mate não têm brilho visível: Lambert dá o mesmo aspeto por uma fração do custo
    if (HAS_VOL && p.roughness >= 0.65 && !p.metalness && !tile) {
      delete p.roughness; delete p.metalness; return realistic(new THREE.MeshLambertMaterial(p));
    }
    return realistic(new THREE.MeshStandardMaterial(p), tile);
  }
  function rng(seed) { return () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }; }
  const rand = rng(42);
  function box(w, h, d, mat, x, y, z, parent = scene) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); parent.add(m); return m;
  }
  function M(x, y, z, ry = 0, rx = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(sx, sy, sz));
  }
  function mergeGeos(list) {
    let n = 0;
    const parts = list.map(({ geo, matrix }) => {
      const g = geo.index ? geo.toNonIndexed() : geo.clone();
      if (matrix) g.applyMatrix4(matrix);
      n += g.attributes.position.count; return g;
    });
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3); let o = 0;
    for (const g of parts) {
      pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3);
      o += g.attributes.position.count; g.dispose();
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    return out;
  }
  const dummy = new THREE.Object3D(); dummy.rotation.order = 'YXZ';
  function instanced(geo, mat, list, parent = scene) {
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((t, i) => {
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.set(t.rx || 0, t.ry || 0, 0);
      dummy.scale.set(t.sx || 1, t.sy || 1, t.sz || 1);
      dummy.updateMatrix(); im.setMatrixAt(i, dummy.matrix);
    });
    im.instanceMatrix.needsUpdate = true; parent.add(im); return im;
  }

  /* ============ Texturas procedimentais ============ */
  const glowTex = new THREE.CanvasTexture(cv(128, 128, (g, w) => {
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,246,226,1)'); gr.addColorStop(0.16, 'rgba(255,228,178,0.6)');
    gr.addColorStop(0.45, 'rgba(255,212,150,0.13)'); gr.addColorStop(1, 'rgba(255,200,140,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, w);
  }));
  glowTex.encoding = THREE.sRGBEncoding;

  const shadowTex = new THREE.CanvasTexture(cv(128, 128, (g, w) => {
    const gr = g.createRadialGradient(64, 64, 10, 64, 64, 64);
    gr.addColorStop(0, 'rgba(0,0,0,0.55)'); gr.addColorStop(0.55, 'rgba(0,0,0,0.28)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, w);
  }));

  // Chão: ladrilho em diagonal creme com faixas de terracota (como nas fotos 1 e 2)
  const TILE = 0.42, HD = TILE / Math.SQRT2;
  // x em metros reais; as regras antigas estão em coordenadas de desenho (x / KX)
  function floorColor(xw, z, par, r) {
    const T = r < 0.5 ? '#955a41' : '#9d6148', W = r < 0.5 ? '#ded9cd' : '#d9d3c7';
    const ax = Math.abs(xw / KX);
    if (z < -14.6) return T;
    const dr = Math.hypot(xw, z - ST_ZC);                  // faixa em arco à volta do palco e da escadaria
    if (z < ST_ZC && dr > ST_R + 0.35 && dr < ST_R + 1.05) return T;
    if (z < ST_ZC && dr >= ST_R + 1.05 && dr < ST_R + 1.65) return par ? T : W;
    // xadrez em losango no cruzamento da faixa palco ↔ bar com a faixa porta principal ↔ casa de banho (fotos 6, 7, 13 e panorâmica)
    const dd = Math.abs(xw) + Math.abs(z - BAY_Z0);
    if (dd < 3.2) return par ? T : W;
    if (dd < 3.75) return T;
    if (z > -14.6 && z < ST_ZC - ST_R - 0.35) { if (ax < 1.4) return T; if (ax < 2.1) return par ? T : W; }
    const dz = Math.abs(z - BAY_Z0);      // faixa em xadrez no eixo porta principal ↔ casa de banho
    if (ax < PI_X && dz < 0.65) return T;
    if (ax < PI_X && dz < 1.3) return par ? T : W;
    return W;
  }
  // ladrilhos quadrados em metros reais, desenhados na textura "de desenho" já compensados pela escala do eixo x
  const floorCanvas = cv(HX * 2 * 48, HZ * 2 * 48, (g) => {
    const P = 48, r = rng(7), dPx = HD / KX * P, dPz = HD / KZ * P, WX = HX * KX, WZ = HZ * KZ;
    const N = Math.ceil((WX + WZ) / HD) + 4;
    g.fillStyle = '#d9d1c2'; g.fillRect(0, 0, g.canvas.width, g.canvas.height);
        for (let u = -N; u <= N; u++) for (let v = -N; v <= N; v++) {
      const x = (u - v) * HD, z = (u + v) * HD;
      if (Math.abs(x) > WX + HD || Math.abs(z) > WZ + HD) continue;
      const par = (((u + v) % 2) + 2) % 2 === 1;
      g.fillStyle = floorColor(x, z, par, r());
      const px = (x / KX + HX) * P, py = (z / KZ + HZ) * P;
      // ligeiramente maior do que a peça: tapa as costuras (a junta é desenhada no shader)
      g.beginPath(); g.moveTo(px - dPx - 1, py); g.lineTo(px, py - dPz - 1); g.lineTo(px + dPx + 1, py); g.lineTo(px, py + dPz + 1); g.closePath(); g.fill();
    }
  });

  // estuque: degradé vertical (escurece nos encontros com o chão, a laje e o teto) + manchas largas da pintura à mão
  const wallC = cv(512, 512, (g) => {
    const Y = m => 512 - m / 8.4 * 512, r = rng(23);
    const gr = g.createLinearGradient(0, 512, 0, 0);
    [[0, '#cfc6b4'], [0.35, '#e4dccb'], [1.12, '#e6decd'], [1.15, '#e6d2ac'], [2.9, '#e9d8b6'], [3.36, '#cbb98f'], [3.4, '#a8966f'],
      [4.0, '#b5a47e'], [4.4, '#e6d4b2'], [6.9, '#ebdcbe'], [7.5, '#c9b98f'], [8.4, '#c9b98f']].forEach(([m, c]) => gr.addColorStop(m / 8.4, c));
    g.fillStyle = gr; g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 260; i++) {
      const x = r() * 512, y = r() * 512, R = 12 + r() * 46, light = r() < 0.5;
      [-512, 0, 512].forEach(o => {
        const b = g.createRadialGradient(x + o, y, 0, x + o, y, R);
        b.addColorStop(0, light ? 'rgba(255,248,228,0.05)' : 'rgba(120,92,52,0.022)'); b.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = b; g.fillRect(x + o - R, y - R, 2 * R, 2 * R);
      });
    }
    g.fillStyle = 'rgba(110,92,66,0.35)'; g.fillRect(0, Y(1.15), 512, 1.5);
  });

  // colunas: dourado marmoreado, com veios ao longo do fuste
  const goldC = cv(256, 512, (g) => {
    const r = rng(31);
    g.fillStyle = '#c79a4a'; g.fillRect(0, 0, 256, 512);
    for (let i = 0; i < 620; i++) {
      const x = r() * 256, y = r() * 512, w = 2 + r() * 12, h = 14 + r() * 70;
      g.fillStyle = ['rgba(236,196,108,0.13)', 'rgba(128,82,24,0.12)', 'rgba(214,160,70,0.16)'][i % 3];
      [-256, 0, 256].forEach(o => { g.beginPath(); g.ellipse(x + o, y, w, h, (r() - 0.5) * 0.5, 0, Math.PI * 2); g.fill(); });
    }
  });

  /* Jardim: uma única panorâmica para todas as janelas. O shader da janela interseta o raio de visão com um plano a
     GARDEN_D metros da parede, por isso o jardim tem paralaxe quando se anda, sem geometria nenhuma lá fora. */
  const gardenTex = tex(cv(2048, 1024, (g) => {
    const W = 2048, r = rng(77);
    const blob = (x, y, w, h, a) => [-W, 0, W].forEach(o => { if (x + o + w < 0 || x + o - w > W) return; g.beginPath(); g.ellipse(x + o, y, w, h, a, 0, Math.PI * 2); g.fill(); });
    const sky = g.createLinearGradient(0, 0, 0, 640); sky.addColorStop(0, '#dfeaf3'); sky.addColorStop(1, '#f6f8f4');
    g.fillStyle = sky; g.fillRect(0, 0, W, 1024);
    // três planos de árvores, do mais longe (claro, azulado) para o mais perto; o fundo entre copas fica sempre preenchido
    [[40, 430, 130, 62, 12], [34, 560, 120, 48, 20], [30, 660, 95, 36, 26]].forEach(([n, y0, R, l0, sat], k) => {
      g.fillStyle = `hsl(${106 - k * 6},${sat}%,${l0 - 12}%)`; g.fillRect(0, y0, W, 740 - y0);
      for (let i = 0; i < n; i++) {
        const cx = (i + r()) / n * W, cy = y0 - r() * 130, rad = R * (0.5 + r() * 0.6);
        g.fillStyle = `hsl(${106 - k * 6},${sat}%,${l0 - 12}%)`; blob(cx, cy + rad * 0.2, rad * 0.85, rad * 0.85, 0);
        for (let j = 0; j < 190; j++) {
          const a = r() * Math.PI * 2, d = Math.sqrt(r()) * rad * 1.08, dy = Math.sin(a) * d;
          g.fillStyle = `hsla(${86 + r() * 30},${sat + r() * 14}%,${l0 - 5 - dy / rad * 11 + (r() - 0.5) * 14}%,0.6)`;
          blob(cx + Math.cos(a) * d, cy + dy, 3 + r() * 8, 2 + r() * 4, r() * 3);
        }
      }
    });
    const lawn = g.createLinearGradient(0, 704, 0, 1024); lawn.addColorStop(0, '#4f7a3a'); lawn.addColorStop(0.2, '#7aa355'); lawn.addColorStop(1, '#8db365');
    g.fillStyle = lawn; g.fillRect(0, 704, W, 320);
    for (let i = 0; i < 2500; i++) { g.fillStyle = r() < 0.5 ? 'rgba(60,96,40,0.14)' : 'rgba(214,232,160,0.12)'; blob(r() * W, 708 + r() * 316, 6 + r() * 26, 1 + r() * 2.5, 0); }
  }));
  gardenTex.wrapT = THREE.ClampToEdgeWrapping;
  const GARDEN_D = 7;
  const gardenMat = new THREE.ShaderMaterial({
    uniforms: { map: { value: gardenTex }, gain: { value: 1 } },
    vertexShader: `varying vec3 vP; varying vec3 vN;
      void main() { vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xyz; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform sampler2D map; uniform float gain; varying vec3 vP; varying vec3 vN;
      void main() {
        vec3 n = normalize(vN), d = normalize(vP - cameraPosition);
        float c = max(-dot(d, n), 0.06);
        vec3 q = vP + d * (${F(GARDEN_D)} / c);
        vec2 uv = vec2(dot(q.xz, vec2(-n.z, n.x)) / 26.0, (q.y + 2.6) / 13.0);
        vec3 col = texture2D(map, uv).rgb;
        // exposição da sala: lá fora fica quase queimado, como nas fotografias; o vidro reflete mais em ângulo rasante
        col = col * 1.55 + 0.05 + vec3(0.30, 0.29, 0.27) * pow(1.0 - c, 4.0);
        gl_FragColor = vec4(col * gain, 1.0);
        #include <tonemapping_fragment>
        #include <encodings_fragment>
      }`
  });

  // capitoné do balcão: losangos almofadados com botão nos cruzamentos (serve de cor e de relevo)
  const tuftC = cv(256, 256, (g) => {
    const im = g.createImageData(256, 256);
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
      const u = (x + y) / 64, v = (x - y + 256) / 64, a = Math.abs(Math.sin(Math.PI * u)), b = Math.abs(Math.sin(Math.PI * v));
      const h = Math.pow(a * b, 0.42), hi = Math.max(0, h - 0.8) * 1.2, i = (y * 256 + x) * 4;
      im.data[i] = 78 + 100 * h + 90 * hi; im.data[i + 1] = 26 + 52 * h + 80 * hi; im.data[i + 2] = 26 + 50 * h + 76 * hi; im.data[i + 3] = 255;
    }
    g.putImageData(im, 0, 0);
  });

  function artC(seed) {
    return cv(200, 260, (g) => {
      const r = rng(seed);
      const bg = g.createLinearGradient(0, 0, 200, 260); bg.addColorStop(0, '#efe5d3'); bg.addColorStop(1, '#c9b494');
      g.fillStyle = bg; g.fillRect(0, 0, 200, 260);
      const gr = g.createRadialGradient(100, 110, 5, 100, 120, 90);
      gr.addColorStop(0, 'rgba(90,62,40,0.75)'); gr.addColorStop(1, 'rgba(90,62,40,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(100, 120, 90, 0, Math.PI * 2); g.fill();
      g.strokeStyle = 'rgba(70,45,28,0.5)'; g.lineWidth = 3;
      for (let i = 0; i < 5; i++) { g.beginPath(); g.arc(100, 125, 20 + i * 14 + r() * 6, Math.PI * (0.9 + r() * 0.2), Math.PI * (2.1 + r() * 0.2)); g.stroke(); }
    });
  }

  // pano do teto: pregas ao comprido da sala; cada repetição em altura é um tramo entre dois arcos
  const fabricC = cv(1024, 256, (g) => {
    const r = rng(53); let x = 0;
    g.fillStyle = '#d2cec8'; g.fillRect(0, 0, 1024, 256);
    while (x < 1024) {
      const w = 6 + r() * r() * 44, k = 0.12 + r() * 0.34, gr = g.createLinearGradient(x, 0, x + w, 0);
      gr.addColorStop(0, `rgba(58,54,54,${k})`); gr.addColorStop(0.35, 'rgba(120,116,112,0.05)'); gr.addColorStop(0.7, `rgba(255,253,248,${k * 0.8})`); gr.addColorStop(1, `rgba(70,66,66,${k * 0.8})`);
      g.fillStyle = gr; g.fillRect(x, 0, w, 256); x += w;
    }
    const v = g.createLinearGradient(0, 0, 0, 256);     // mais claro junto aos arcos iluminados
    [[0, 'rgba(255,255,255,0.42)'], [0.14, 'rgba(255,255,255,0.06)'], [0.5, 'rgba(40,38,42,0.24)'], [0.86, 'rgba(255,255,255,0.06)'], [1, 'rgba(255,255,255,0.42)']].forEach(([t, c]) => v.addColorStop(t, c));
    g.fillStyle = v; g.fillRect(0, 0, 1024, 256);
  });

  /* ============ Luz ============ */
  // A hemisférica só serve para a primeira captura do ambiente (ver "Luz pré-calculada"); depois baixa muito.
  const hemi = new THREE.HemisphereLight(0xfff3e0, 0x8a6a55, 0.75); scene.add(hemi);
  // focos brancos das treliças: uma só luz, quase a pique, com sombra estática
  const sun = new THREE.DirectionalLight(0xfff6ea, 0.5); sun.position.set(3.5, 24, 5); scene.add(sun);
  if (!HAS_VOL) [[-10 - DX, 2.8, -7], [10 + DX, 2.8, -7], [-10 - DX, 2.8, 5], [10 + DX, 2.8, 5], [0, 2.6, -15.8], [0, 6.2, 0], [0, 2.8, 16]].forEach(p => {
    const l = new THREE.PointLight(0xffc68a, 0.6, 15, 1.6); l.position.set(p[0], p[1], p[2]); scene.add(l);
  });

  const glowSmall = [], glowBig = [], glowUpper = [], glowGallery = [];

  /* ============ Chão ============ */
  const floorTex = tex(floorCanvas);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(HX * 2, HZ * 2), std(0xffffff, { map: floorTex, roughness: 0.2, tile: { size: TILE, diag: true } }));
  floor.rotation.x = -Math.PI / 2; scene.add(floor);
  const terraTop = std(0x9c5c42, { roughness: 0.42, tile: { size: 0.33 } });

  /* ============ Paredes ============ */
  const WALL_H = 8.4;
  const wallMat = std(0xffffff, { map: tex(wallC, 6, 1), roughness: 0.92 });
  const walls = {
    left: { len: HZ * 2, pos: [-HX, 0, 0], ry: Math.PI / 2 },
    right: { len: HZ * 2, pos: [HX, 0, 0], ry: -Math.PI / 2 },
    far: { len: HX * 2, pos: [0, 0, -HZ], ry: 0 },
    near: { len: HX * 2, pos: [0, 0, HZ], ry: Math.PI }
  };
  Object.values(walls).forEach(w => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w.len, WALL_H), wallMat);
    m.position.set(w.pos[0], WALL_H / 2, w.pos[2]); m.rotation.y = w.ry; scene.add(m);
  });
  // coloca um objeto numa parede: s = coordenada ao longo da parede (z nas laterais, x nos topos)
  function onWall(obj, wall, s, y, off = 0.02) {
    const w = walls[wall];
    if (wall === 'left') obj.position.set(-HX + off, y, s);
    if (wall === 'right') obj.position.set(HX - off, y, s);
    if (wall === 'far') obj.position.set(s, y, -HZ + off);
    if (wall === 'near') obj.position.set(s, y, HZ - off);
    obj.rotation.y = w.ry; scene.add(obj); return obj;
  }

  function archPath(p, w, h) {
    const r = w / 2; p.moveTo(-r, 0); p.lineTo(r, 0); p.lineTo(r, h - r); p.absarc(0, h - r, r, 0, Math.PI, false); p.lineTo(-r, 0); return p;
  }
  function archGeo(w, h) {
    const g = new THREE.ShapeGeometry(archPath(new THREE.Shape(), w, h), 24);
    const pos = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / w + 0.5, pos.getY(i) / h);
    return g;
  }
  const frameMat = std(0xeee8dc, { roughness: 0.6 });
  function archWindow(w, h, mat, muntins = true) {
    const grp = new THREE.Group();
    grp.add(new THREE.Mesh(archGeo(w, h), mat));
    const fs = archPath(new THREE.Shape(), w + 0.22, h + 0.11); fs.holes.push(archPath(new THREE.Path(), w, h));
    const f = new THREE.Mesh(new THREE.ShapeGeometry(fs, 24), frameMat); f.position.set(0, -0.055, 0.015); grp.add(f);
    if (muntins) {
      box(0.05, h - 0.05, 0.03, frameMat, 0, h / 2, 0.02, grp);
      box(w, 0.05, 0.03, frameMat, 0, h - w / 2, 0.02, grp);
    }
    return grp;
  }
  // Parede esquerda: janelas grandes para o jardim (rés-do-chão) e janelas em arco (galeria)
  // janelas grandes retangulares do rés-do-chão: três de cada lado da porta principal
  bayCenters.filter(z => z !== MAIN_DOOR_Z).forEach(z => {
    const g = new THREE.Group(), w = 3.0, h = 2.5;
    const gl = new THREE.Mesh(new THREE.PlaneGeometry(w, h), gardenMat); gl.position.y = h / 2; g.add(gl);
    [[0, -0.05, w + 0.2, 0.1], [0, h + 0.05, w + 0.2, 0.1]].forEach(([bx, by, bw, bh]) => box(bw, bh, 0.05, frameMat, bx, by, 0.02, g));
    [-(w / 2 + 0.05), 0, w / 2 + 0.05].forEach(bx => box(0.1, h + 0.2, 0.05, frameMat, bx, h / 2, 0.02, g));
    onWall(g, 'left', z, 0.55);
  });
  // porta lateral principal: portas duplas de madeira envidraçadas, em arco (lado do jardim)
  {
    const g = archWindow(2.2, 3.1, gardenMat, false);
    const doorWood = std(0x6f4326, { roughness: 0.55 });
    box(0.1, 3.1 - 1.1, 0.05, doorWood, 0, (3.1 - 1.1) / 2, 0.03, g);          // montante central
    [0.95, 1.9].forEach(y => box(2.2, 0.07, 0.05, doorWood, 0, y, 0.03, g));    // travessas
    box(2.2, 0.85, 0.04, doorWood, 0, 0.43, 0.025, g);                            // almofada inferior
    onWall(g, 'left', MAIN_DOOR_Z, MAIN_LAND_H);   // a porta abre para o patamar baixo
  }
  bayCenters.forEach(z => onWall(archWindow(2.2, 2.6, gardenMat), 'left', z, 4.45));
  // Parede direita: janelas com cortinados na galeria, quadros e porta azul em baixo
  const curtainMat = std(0x6b4636, { roughness: 1, transparent: true, opacity: 0.9 });
  bayCenters.forEach(z => {
    const g = archWindow(1.3, 2.2, gardenMat);
    [-0.78, 0.78].forEach(x => box(0.42, 2.45, 0.02, curtainMat, x, 1.15, 0.05, g));
    box(1.9, 0.04, 0.04, std(0x3b2a1f), 0, 2.4, 0.06, g);
    onWall(g, 'right', z, 4.6);
  });
  // quadros a meio de cada vão; no vão da casa de banho fica ao lado da porta (foto 1)
  bayCenters.map(z => Math.abs(z - WC_DOOR_Z) < BAY / 2 ? WC_DOOR_Z - 1.6 / KZ : z).forEach((z, i) => {
    const g = new THREE.Group();
    box(0.84, 1.08, 0.03, std(0x3f3026), 0, 0, 0, g);
    const art = new THREE.Mesh(new THREE.PlaneGeometry(0.76, 1.0), std(0xffffff, { map: tex(artC(i * 5 + 3)), roughness: 0.9 }));
    art.position.z = 0.02; g.add(art); onWall(g, 'right', z, 1.95);
  });
  {
    const g = new THREE.Group();
    const surround = new THREE.Mesh(archGeo(1.45, 2.5), std(0xf1ece2)); g.add(surround);
    const door = new THREE.Mesh(archGeo(1.1, 2.3), std(0x2e5c8a, { roughness: 0.6 })); door.position.z = 0.015; g.add(door);
    onWall(g, 'right', WC_DOOR_Z, 0);
  }
  // Janela grande em arco no topo (galeria, lado da escadaria)
  onWall(archWindow(2.8, 2.9, gardenMat), 'near', 0, 4.1);              // porta em arco no topo da escadaria
  [4.6, 5.6, 6.6].forEach(x => onWall(archWindow(0.85, 1.6, gardenMat), 'near', x, 5.1));
  onWall(archWindow(2.3, 2.5, gardenMat), 'near', -6.2, 4.7);
  {
    // janelas retangulares do rés-do-chão, atrás do palco
    [[-5.2, 1.3, 2.6, 1.4], [4.8, 2.3, 1.4, 0.6]].forEach(([x, y, w, h], i) => {
      const g = new THREE.Group();
      const gl = new THREE.Mesh(new THREE.PlaneGeometry(w, h), gardenMat); gl.position.y = h / 2; g.add(gl);
      [[0, -0.04, w + 0.16, 0.08], [0, h + 0.04, w + 0.16, 0.08]].forEach(([bx, by, bw, bh]) => box(bw, bh, 0.04, frameMat, bx, by, 0.02, g));
      [-(w / 2 + 0.04), w / 2 + 0.04].forEach(bx => box(0.08, h + 0.16, 0.04, frameMat, bx, h / 2, 0.02, g));
      onWall(g, 'near', x, y);
    });
  }
  onWall(archWindow(1.2, 1.6, gardenMat), 'far', -7.5, 5.2);
  onWall(archWindow(1.2, 1.6, gardenMat), 'far', 7.5, 5.2);

  // Apliques de parede
  const sconceMat = std(0xfff0d8, { emissive: 0xffd9a0, emissiveIntensity: 1.2 });
  const sconceGeo = new THREE.SphereGeometry(0.13, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  const sconces = [];
  bayCols.slice(1, -1).forEach(z => sconces.push(['left', z, 2.5], ['left', z, 6.3], ['right', z, 6.3]));
  bayCols.slice(1, -1).filter(z => Math.abs(z - WC_DOOR_Z) > 1.2).forEach(z => sconces.push(['right', z, 2.5]));
  sconces.forEach(([w, s, y]) => {
    const m = new THREE.Mesh(sconceGeo, sconceMat); m.scale.set(1, 1.2, 0.6); m.rotation.x = Math.PI;
    const holder = new THREE.Group(); holder.add(m); onWall(holder, w, s, y, 0.08);
    const p = holder.position; glowSmall.push([p.x + (w === 'left' ? 0.15 : w === 'right' ? -0.15 : 0), y + 0.05, p.z]);
  });

  // mancha de luz de cada aplique na parede (1 draw call para todos)
  {
    const washC = cv(128, 128, g => {
      const im = g.createImageData(128, 128);
      for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
        const dx = (x - 63.5) / 64, up = (92 - y) / 92, d = Math.hypot(dx * (up > 0 ? 1.15 - 0.35 * up : 1.6), up > 0 ? up : up * 2.6);
        const v = Math.pow(Math.max(0, 1 - d), 1.7), i = (y * 128 + x) * 4;
        im.data[i] = im.data[i + 1] = im.data[i + 2] = 255 * v; im.data[i + 3] = 255;
      }
      g.putImageData(im, 0, 0);
    });
    const mat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(washC), color: 0x7d5a36, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    instanced(new THREE.PlaneGeometry(1.7, 1.7), mat, sconces.map(([w, s, y]) => ({ x: w === 'left' ? -HX + 0.03 : HX - 0.03, y: y + 0.42, z: s, ry: walls[w].ry })));
  }

  /* ============ Galeria (lajes em anel) ============ */
  const galleryTopMat = std(0xb0714d, { roughness: 0.45, tile: { size: TILE, diag: true } });
  const soffitMat = std(COL.soffit, { roughness: 0.95 });
  const woodMat = std(COL.wood, { roughness: 0.55 });
  function ringSlabs(y0, thick, top, parent, holes) {
    const mats = [woodMat, woodMat, top, soffitMat, woodMat, woodMat];
    const hxa = CS_XA / KX, hz1 = CS_Z1 / KZ;
    // com holes: fica aberta a zona por cima das escadas dos cantos (x de CS_XA à parede, z da parede do bar a CS_Z1)
    const sides = holes ? [[-HX, -GXE, hz1, HZ], [GXE, HX, hz1, HZ]] : [[-HX, -GXE, -HZ, HZ], [GXE, HX, -HZ, HZ]];
    const ends = holes ? [[-hxa, hxa, -HZ, hz1]] : [];
    // laje à volta da meia-elipse, de z0 até ao início da curva
    const z0 = holes ? hz1 : -HZ;
    const pts = ellPts().concat([[GXE, z0], [-GXE, z0]]);
    const slab = new THREE.Mesh(prism(pts, y0, y0 + thick), [top, woodMat]); parent.add(slab);
    const under = new THREE.Mesh(prism(pts, y0 - 0.005, y0), [soffitMat, soffitMat]); parent.add(under);
    if (!holes) sides.splice(0, 2, [-HX, -GXE, -HZ, HZ], [GXE, HX, -HZ, HZ]);
    const rects = sides.concat(ends, [
      [-GXE, -RECESS_HX / KX, GZE, HZ], [RECESS_HX / KX, GXE, GZE, HZ]]);   // o vão sobre o palco fica aberto
    rects.forEach(([x0, x1, z0, z1]) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0 + 0.02, thick, z1 - z0 + 0.02), mats);
      m.position.set((x0 + x1) / 2, y0 + thick / 2, (z0 + z1) / 2); parent.add(m);
    });
  }
  ringSlabs(GAL_Y - SLAB, SLAB, galleryTopMat, galleryGroup, true);
  ringSlabs(UP_Y, 0.5, soffitMat, ceilingGroup);

  // Focos embutidos (sob a galeria e sob o teto superior)
  const dlGeo = new THREE.CircleGeometry(0.075, 14); dlGeo.rotateX(Math.PI / 2);
  const dlMat = new THREE.MeshBasicMaterial({ color: 0xfff3da });
  function downlights(y, list, parent, glowList) {
    const tr = list.map(([x, z]) => ({ x, y, z }));
    instanced(dlGeo, dlMat, tr, parent);
    list.forEach(([x, z]) => glowList.push([x, y - 0.06, z]));
  }
  const dl = [];
  for (let z = -16.5; z <= 16.5; z += 2.2) { dl.push([-10.3 - DX, z], [10.3 + DX, z]); }
  const nDl = Math.floor((GX - 1.3) / 1.1);
  for (let i = 0; i <= nDl; i++) {
    const x = (i - nDl / 2) * 2.2;
    dl.push([x, -16.4]);
    if (Math.abs(x * KX) > RECESS_HX + 0.3) dl.push([x, 16.4]);           // não ficam a flutuar sobre o vão do palco
  }
  // sem focos na abertura das escadas dos cantos: ali não há teto onde os prender
  for (let i = dl.length - 1; i >= 0; i--) if (inCornerW(dl[i][0] * KX, dl[i][1] * KZ)) dl.splice(i, 1);
  downlights(GAL_Y - SLAB - 0.004, dl, galleryGroup, glowGallery);
  downlights(UP_Y - 0.004, dl, ceilingGroup, glowUpper);

  /* ============ Colunas douradas ============ */
  const colProfile = [[0, 0], [0.32, 0], [0.32, 0.03], [0.27, 0.045], [0.27, 0.06], [0.22, 0.075], [0.2, 0.09],
    [0.19, 0.5], [0.18, 0.9], [0.2, 0.915], [0.24, 0.935], [0.28, 0.96], [0.3, 0.975], [0.3, 1], [0, 1]].map(p => new THREE.Vector2(p[0], p[1]));
  const colGeo = new THREE.LatheGeometry(colProfile, 20);
  const goldMat = std(0xffffff, { map: tex(goldC), roughness: 0.42, metalness: 0.12 });
  const colPos = [];
  bayCols.slice(1, -1).forEach(z => colPos.push([-GX, z], [GX, z]));            // planta: 6 por lado
  // topo do bar (fotos: três à frente do balcão) e topo do palco (planta: uma de cada lado do vão)
  colPos.push([-5 / KX, -13.45 / KZ], [0, -14.45 / KZ], [5 / KX, -13.45 / KZ]);
  colPos.push([-7.55 / KX, 15.31 / KZ], [7.55 / KX, 15.31 / KZ]);
  // sx/sz compensam a escala do edifício para as colunas ficarem redondas
  const colsLow = colPos.map(([x, z]) => ({ x, y: 0, z, sy: GAL_Y - SLAB, sx: 1 / KX, sz: 1 / KZ }));
  const colsUp = colPos.map(([x, z]) => ({ x, y: GAL_Y, z, sy: UP_Y - GAL_Y, sx: 1 / KX, sz: 1 / KZ }));
  instanced(colGeo, goldMat, colsLow);
  instanced(colGeo, goldMat, colsUp, galleryGroup);

  /* ============ Balaustradas ============ */
  const balProfile = [[0.06, 0], [0.06, 0.06], [0.035, 0.08], [0.03, 0.16], [0.055, 0.32], [0.066, 0.42], [0.046, 0.55],
    [0.028, 0.66], [0.03, 0.74], [0.052, 0.78], [0.052, 0.84]].map(p => new THREE.Vector2(p[0], p[1]));
  const balGeo = new THREE.LatheGeometry(balProfile, 8);
  const balTr = [], railParts = [], postParts = [];
  const D = { bal: balTr, rail: railParts, post: postParts };               // edifício (coordenadas de desenho)
  const RW = { bal: [], rail: [], post: [] };                               // palco e escadaria (metros reais)
  const railBox = new THREE.BoxGeometry(1, 1, 1);
  // blocos por zona da sala, cada um com a sua esfera envolvente: o que está fora do campo de visão não chega à GPU
  function balusters(list, mat, parent) {
    const zones = new Map();
    list.forEach(t => { const k = (t.x > 0) + '|' + Math.floor((t.z + HZ) / 9); if (!zones.has(k)) zones.set(k, []); zones.get(k).push(t); });
    zones.forEach(l => {
      const g = new THREE.BufferGeometry(); g.setIndex(balGeo.index); Object.entries(balGeo.attributes).forEach(([k, a]) => g.setAttribute(k, a));
      g.boundingSphere = new THREE.Sphere().setFromPoints(l.map(t => new THREE.Vector3(t.x, t.y + 0.42, t.z))); g.boundingSphere.radius += 0.6;
      instanced(g, mat, l, parent).frustumCulled = true;
    });
  }
  function balustrade(ax, az, bx, bz, y0, y1 = y0, posts = true, T = D) {
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.round(len / 0.2));
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      T.bal.push({ x: ax + (bx - ax) * t, y: y0 + (y1 - y0) * t + 0.06, z: az + (bz - az) * t, sx: T === D ? 1 / KX : 1, sz: T === D ? 1 / KZ : 1 });
    }
    const yaw = Math.atan2(bx - ax, bz - az), pitch = -Math.atan2(y1 - y0, len), L = Math.hypot(len, y1 - y0);
    const mx = (ax + bx) / 2, mz = (az + bz) / 2, my = (y0 + y1) / 2;
    T.rail.push({ geo: railBox, matrix: M(mx, my + 0.945, mz, yaw, pitch, 0, 0.17, 0.09, L) });
    T.rail.push({ geo: railBox, matrix: M(mx, my + 0.03, mz, yaw, pitch, 0, 0.15, 0.06, L) });
    if (posts) {
      const np = Math.max(1, Math.round(len / 3.6));
      for (let i = 0; i <= np; i++) {
        const t = i / np;
        T.post.push({ geo: railBox, matrix: M(ax + (bx - ax) * t, y0 + (y1 - y0) * t + 0.5, az + (bz - az) * t, yaw, 0, 0, 0.26, 1.0, 0.26) });
      }
    }
  }
  balustrade(-GXE, ELL_ZC, -GXE, BALC_Z - 1.5, GAL_Y);   // interrompida pela varanda de ferro junto à porta principal
  balustrade(-GXE, BALC_Z + 1.5, -GXE, GZE, GAL_Y);
  balustrade(GXE, ELL_ZC, GXE, BALC_Z - 1.5, GAL_Y);    // interrompida pela varanda de ferro sobre a porta da casa de banho
  balustrade(GXE, BALC_Z + 1.5, GXE, GZE, GAL_Y);
  { const e = ellPts(24); for (let i = 0; i < e.length - 1; i++) balustrade(e[i][0], e[i][1], e[i + 1][0], e[i + 1][1], GAL_Y, GAL_Y, i % 4 === 0); }
  balustrade(-GXE, GZE, -RECESS_HX / KX, GZE, GAL_Y);
  balustrade(RECESS_HX / KX, GZE, GXE, GZE, GAL_Y);
  // abertura das escadas dos cantos: fica aberta onde chega o 2.º lanço (junto à parede do bar)
  const cornerRails = [];   // desenhados mais abaixo, quando o gradeamento de ferro já existe
  [-1, 1].forEach(sg => {
    // ao longo de x = xa (lado do salão), canto arredondado de 0,9 m, e depois até à parede lateral em z = z1
    const xa = sg * CS_XA, zm = CS_ZM + CS_SPINE, z1 = CS_Z1, rc = 0.9, xo = sg * (HX * KX - 0.03), pts = [];
    const line = (ax, az, bx, bz, n) => { for (let i = 0; i < n; i++) pts.push([ax + (bx - ax) * i / n, az + (bz - az) * i / n]); };
    line(xa, zm, xa, z1 - rc, 8);
    for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI / 2; pts.push([xa + sg * rc - sg * rc * Math.cos(a), z1 - rc + rc * Math.sin(a)]); }
    line(xa + sg * rc, z1, xo, z1, 8); pts.push([xo, z1]);
    cornerRails.push(pts);
    // a laje acompanha a curva da guarda: fecha o canto reto da abertura, que ficava aberto do lado de fora
    const fill = [[xa, z1]]; for (let i = 0; i <= 10; i++) { const a = (i / 10) * Math.PI / 2; fill.push([xa + sg * rc - sg * rc * Math.cos(a), z1 - rc + rc * Math.sin(a)]); }
    const fd = fill.map(([x, z]) => [x / KX, z / KZ]);
    galleryGroup.add(new THREE.Mesh(prism(fd, GAL_Y - SLAB, GAL_Y), [galleryTopMat, woodMat]), new THREE.Mesh(prism(fd, GAL_Y - SLAB - 0.005, GAL_Y - SLAB), soffitMat));
  });
  // palco e escadaria (metros reais)
  balustrade(-LAND_X0, LAND_Z, LAND_X0, LAND_Z, GAL_Y, GAL_Y, false, RW);                         // frente do patamar
  [-1, 1].forEach(sg => {
    balustrade(sg * RECESS_HX, GZE * KZ, sg * RECESS_HX, WALK_Z, GAL_Y, GAL_Y, false, RW);              // lados do vão
    balustrade(sg * LAND_X1, WALK_Z, sg * RECESS_HX, WALK_Z, GAL_Y, GAL_Y, false, RW);            // frente do passadiço
    [FL_R1 + 0.06, FL_R2 - 0.06].forEach(r => {                                                    // corrimãos curvos
      const n = 14;
      for (let i = 0; i < n; i++) {
        const a0 = FL_A0 + (FL_A1 - FL_A0) * i / n, a1 = FL_A0 + (FL_A1 - FL_A0) * (i + 1) / n;
        const p0 = [sg * r * Math.sin(a0), ST_ZC + r * Math.cos(a0)], p1 = [sg * r * Math.sin(a1), ST_ZC + r * Math.cos(a1)];
        balustrade(p0[0], p0[1], p1[0], p1[1], flightH(p0[0], p0[1]), flightH(p1[0], p1[1]), false, RW);
      }
    });
  });
  const balMat = std(COL.white, { roughness: 0.7 }); balusters(balTr, balMat, galleryGroup);
  const realGroup = new THREE.Group();       // palco + escadaria em metros reais (não entra no grupo escalado)
  const realRails = new THREE.Group(); realGroup.add(realRails);
  balusters(RW.bal, balMat, realRails);
  realRails.add(new THREE.Mesh(mergeGeos(RW.rail), std(0xf1ece2, { roughness: 0.7 })));
  galleryGroup.add(new THREE.Mesh(mergeGeos(railParts), woodMat));
  galleryGroup.add(new THREE.Mesh(mergeGeos(postParts), std(0x9a5d34, { roughness: 0.7 })));

  /* ============ Escadaria em ferradura: dois lanços curvos à volta do palco redondo ============ */
  const stoneMat = std(0xf1ece2, { roughness: 0.7 });
  // extrude um contorno em planta [x, z] reais entre as alturas y0 e y1
  function prism(pts, y0, y1) {
    const sh = new THREE.Shape(); pts.forEach(([x, z], k) => k ? sh.lineTo(x, z) : sh.moveTo(x, z));
    const g = new THREE.ExtrudeGeometry(sh, { depth: y1 - y0, bevelEnabled: false, curveSegments: 1 });
    g.rotateX(Math.PI / 2); g.translate(0, y1, 0); return g;
  }
  {
    const n = 20, rise = (GAL_Y - STAGE_H) / n, da = (FL_A1 - FL_A0) / n, parts = [];
    [-1, 1].forEach(sg => {
      for (let i = 0; i < n; i++) parts.push({ geo: prism(sectorPts(FL_R1, FL_R2, FL_A0 + i * da, FL_A0 + (i + 1) * da, sg, 3), 0, GAL_Y - i * rise) });
    });
    // maciço branco por baixo do patamar
    parts.push({ geo: prism([[-LAND_X0, LAND_Z], [LAND_X0, LAND_Z], [LAND_X1, WALK_Z], [LAND_X1, HZ * KZ], [-LAND_X1, HZ * KZ], [-LAND_X1, WALK_Z]], STAGE_H, GAL_Y - SLAB) });
    realGroup.add(new THREE.Mesh(mergeGeos(parts), stoneMat));
    // laje do patamar + passadiço junto à parede (liga às galerias laterais)
    realGroup.add(new THREE.Mesh(prism(LANDING_OUTLINE, GAL_Y - SLAB, GAL_Y), [galleryTopMat, woodMat]));
    realGroup.add(new THREE.Mesh(prism(LANDING_OUTLINE, GAL_Y - SLAB - 0.005, GAL_Y - SLAB), soffitMat));
  }

  /* ============ Escadas dos cantos, do lado do bar (como nas fotos: degraus de pedra clara, guarda de ferro
     com prumos juntos e poste nas pontas, patamar fechado por balaústres brancos virados para o salão) ============ */
  {
    const body = [], treads = [], bars = [], knobs = [];
    const iron = std(0x26231f, { metalness: 0.5, roughness: 0.45 });
    const TT = 0.035;                                                                     // espessura do cobertor
    // maciço de um lanço com o patamar: um só perfil em degraus, para a parede lateral não ter juntas
    const massif = (sg, h0, dir, z0, z1) => {
      const sh = new THREE.Shape(), prof = [];
      for (let i = 0; i < CS_NF; i++) { const h = h0 + (i + 1) * CS_RISE - TT, x = dir > 0 ? CS_XA : CS_XL; prof.push([x + dir * i * CS_T, h], [x + dir * (i + 1) * CS_T, h]); }
      if (dir < 0) prof.reverse();
      const pts = [[CS_XA, 0], ...prof, [CS_XL, CS_MID - TT], [CS_XO, CS_MID - TT], [CS_XO, 0]];
      pts.forEach(([x, y], k) => k ? sh.lineTo(sg * x, y) : sh.moveTo(sg * x, y));
      const g = new THREE.ExtrudeGeometry(sh, { depth: z1 - z0, bevelEnabled: false }); g.translate(0, 0, z0);
      body.push({ geo: g });
    };
    // nose: lado para onde o cobertor sobressai (-1 / 1 em x); side: saliência no lado aberto do 1.º lanço
    const block = (x0, x1, z0, z1, top, nose = 0, side = 0) => {
      const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = Math.abs(x1 - x0), d = z1 - z0, T = TT;
      treads.push({ geo: railBox, matrix: M(cx + nose * 0.0125, top - T / 2, cz + side / 2, 0, 0, 0, w + (nose ? 0.025 : 0), T, d + side) });
    };
    const tube = (a, b, r) => {
      const l = a.distanceTo(b), g = new THREE.CylinderGeometry(r, r, l, 8);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
      bars.push({ geo: g, matrix: new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1)) });
    };
    const knobGeo = new THREE.SphereGeometry(0.038, 10, 8);
    const newel = (x, y, z) => {
      bars.push({ geo: railBox, matrix: M(x, y + 0.51, z, 0, 0, 0, 0.045, 1.02, 0.045) });
      knobs.push({ geo: knobGeo, matrix: M(x, y + 1.05, z, 0, 0, 0, 1, 1, 1) });
    };
    // guarda de um lanço: (xa, ya) no pé e (xb, yb) no topo são pontos da linha dos focinhos dos degraus
    const flightRail = (xa, ya, xb, yb, z) => {
      const at = (t, up) => new THREE.Vector3(xa + (xb - xa) * t, ya + (yb - ya) * t + up, z);
      tube(at(0, 0.92), at(1, 0.92), 0.024); tube(at(0, 0.78), at(1, 0.78), 0.011); tube(at(0, 0.1), at(1, 0.1), 0.014);
      const n = CS_NF * 2;                                                                // dois prumos por degrau
      for (let i = 1; i < n; i++) { const v = at(i / n, 0.51); bars.push({ geo: railBox, matrix: M(v.x, v.y, v.z, 0, 0, 0, 0.016, 0.82, 0.016) }); }
    };
    const land = { bal: [], rail: [], post: [] };
    CORNER_STAIRS.forEach(c => {
      const sg = c.sg, z1a = CS_ZM + CS_SPINE, z1b = CS_Z1, z2a = CS_Z0, z2b = CS_ZM;
      massif(sg, CS_BASE, 1, z1a, z1b); massif(sg, CS_MID, -1, z2a, z1a);
      for (let i = 0; i < CS_NF; i++) {
        // 1.º lanço: do pé (junto ao bar) para a parede lateral
        block(sg * (CS_XA + i * CS_T), sg * (CS_XA + (i + 1) * CS_T), z1a, z1b, CS_BASE + (i + 1) * CS_RISE, -sg, 0.02);
        // 2.º lanço: do patamar de volta para o lado do bar, a subir; e a parede-espinha entre os lanços, à mesma altura
        block(sg * (CS_XL - (i + 1) * CS_T), sg * (CS_XL - i * CS_T), z2a, z1a, CS_MID + (i + 1) * CS_RISE, sg);
      }
      block(sg * CS_XL, sg * CS_XO, CS_Z0, CS_Z1, CS_MID, -sg, 0.02);                      // patamar intermédio
      const zr = z1b - 0.05, zs = z2b + CS_SPINE / 2;
      flightRail(sg * CS_XA, CS_BASE + CS_RISE, sg * CS_XL, CS_MID, zr);                   // lado aberto do 1.º lanço
      flightRail(sg * CS_XL, CS_MID + CS_RISE, sg * CS_XA, GAL_Y, zs);                     // sobre a espinha (2.º lanço)
      newel(sg * CS_XA, CS_BASE + CS_RISE, zr); newel(sg * CS_XL, CS_MID, zr);
      newel(sg * CS_XL, CS_MID + CS_RISE, zs); newel(sg * CS_XA, GAL_Y, zs);
      // patamar: balaústres brancos entre o poste de ferro e a parede
      balustrade(sg * (CS_XL + 0.05), z1b - 0.085, sg * CS_XO, z1b - 0.085, CS_MID, CS_MID, false, land);
    });
    realGroup.add(new THREE.Mesh(mergeGeos(body), std(0xe3dccd, { roughness: 0.8 })));
    realGroup.add(new THREE.Mesh(mergeGeos(treads), std(0xf2eee4, { roughness: 0.45 })));
    realGroup.add(new THREE.Mesh(mergeGeos(bars.concat(knobs)), iron));
    realGroup.add(new THREE.Mesh(mergeGeos(land.rail), stoneMat));
    balusters(land.bal, balMat, realGroup);
  }

  /* ============ Varandas de ferro forjado: casa de banho (direita) e porta principal (esquerda), na mesma coluna ============ */
  const ironMat = std(0x26231f, { metalness: 0.5, roughness: 0.45 });
  // gradeamento de ferro ao longo de uma curva: dois tubos, prumos e uma faixa de losangos no topo (como nas fotos)
  function ironRail(curve, y0, parent, n = 30) {
    [0.08, 0.95, 0.78].forEach(y => { const t = new THREE.Mesh(new THREE.TubeGeometry(curve, 48, y === 0.78 ? 0.012 : 0.025, 6), ironMat); t.position.y = y0 + y; parent.add(t); });
    const parts = [], len = curve.getLength(), L = Math.max(6, Math.round(len / 0.12));
    for (let i = 0; i <= L; i++) { const p = curve.getPoint(i / L); parts.push({ geo: railBox, matrix: M(p.x, y0 + 0.52, p.z, 0, 0, 0, 0.018, 0.87, 0.018) }); }
    // losangos: barras inclinadas entre 0,78 e 0,95 m
    const D = Math.max(4, Math.round(len / 0.2));
    for (let i = 0; i < D; i++) {
      const a = curve.getPoint(i / D), b = curve.getPoint((i + 1) / D), dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz), yaw = Math.atan2(dx, dz);
      [1, -1].forEach(k => parts.push({ geo: railBox, matrix: M((a.x + b.x) / 2, y0 + 0.865, (a.z + b.z) / 2, yaw, k * Math.atan2(0.17, l), 0, 0.012, 0.012, Math.hypot(l, 0.17)) }));
    }
    parent.add(new THREE.Mesh(mergeGeos(parts), ironMat));
  }
  [1, -1].forEach(sg => {
    const R = 1.5, cx = sg * GXE;
    const slab = new THREE.Mesh(new THREE.CylinderGeometry(R, R, SLAB, 32, 1, false, sg > 0 ? Math.PI : 0, Math.PI),
      [woodMat, galleryTopMat, soffitMat]);
    slab.position.set(cx, GAL_Y - SLAB / 2, BALC_Z); galleryGroup.add(slab);
    const pts = []; for (let i = 0; i <= 24; i++) { const a = -Math.PI / 2 + (i / 24) * Math.PI; pts.push(new THREE.Vector3(cx - sg * Math.cos(a) * R, 0, BALC_Z + Math.sin(a) * R)); }
    ironRail(new THREE.CatmullRomCurve3(pts), GAL_Y, galleryGroup);
  });
  // escadas dos cantos: gradeamento em metros reais (fica no realRails, que se esconde no planeamento do rés-do-chão)
  cornerRails.forEach(pts => ironRail(new THREE.CatmullRomCurve3(pts.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal'), GAL_Y, realRails));

  /* ============ Estrados de madeira e palco circular ============ */
  const riserMat = std(COL.riser, { roughness: 0.7 });
  // espelho de azulejo dos patamares baixos: remate de terracota em cima, faixa branca e azul (a face inteira tem só 20 cm)
  const tileRiserC = cv(64, 64, (g) => {
    g.fillStyle = '#efe9dc'; g.fillRect(0, 0, 64, 64);
    g.fillStyle = '#a4523a'; g.fillRect(0, 0, 64, 10);
    g.fillStyle = '#23417a'; g.fillRect(0, 12, 64, 3); g.fillRect(0, 58, 64, 3);
    for (let x = 0; x < 64; x += 16) { g.beginPath(); g.moveTo(x + 8, 20); g.lineTo(x + 15, 36); g.lineTo(x + 8, 52); g.lineTo(x + 1, 36); g.closePath(); g.fill(); }
  });
  function platform(x0, x1, z0, z1, h, kind) {
    // a face +x (virada para o salão no lado do jardim) leva azulejo; ordem das faces: +x, −x, +y, −y, +z, −z
    const front = kind === 'azulejo' ? std(0xffffff, { map: tex(tileRiserC, (z1 - z0) * KZ / 0.3, 1), roughness: 0.6 }) : riserMat;
    const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, h, z1 - z0), [front, riserMat, terraTop, riserMat, riserMat, riserMat]);
    m.position.set((x0 + x1) / 2, h / 2, (z0 + z1) / 2); scene.add(m);
  }
  PLATFORMS.forEach(([x0, x1, z0, z1, h, kind]) => platform(x0, x1, z0, z1, h, kind));
  realGroup.add(new THREE.Mesh(prism(BAR_PLAT, 0, PLAT_H), [terraTop, riserMat]));

  {
    // palco redondo (ocupa ~30% da largura), prolongado até à parede por baixo do patamar
    const top = std(0xcfc8ba, { roughness: 0.4, tile: { size: TILE, diag: true } });
    // rebordo do palco (fotos 1, 10 e 13): remate de terracota, faixa de azulejo branco e azul, espelho vermelho-escuro.
    // Nas paredes laterais de um extrudido, v = 1 − profundidade: só os 45 % de cima da textura são usados.
    const riserC = cv(64, 256, (g) => {
      g.fillStyle = '#6e2c22'; g.fillRect(0, 0, 64, 256);
      g.fillStyle = '#a4523a'; g.fillRect(0, 0, 64, 14);
      g.fillStyle = '#efe9dc'; g.fillRect(0, 14, 64, 30);
      g.fillStyle = '#23417a';
      for (let x = 0; x < 64; x += 16) { g.beginPath(); g.moveTo(x + 8, 18); g.lineTo(x + 14, 29); g.lineTo(x + 8, 40); g.lineTo(x + 2, 29); g.closePath(); g.fill(); }
      g.fillRect(0, 14, 64, 2); g.fillRect(0, 42, 64, 2);
    });
    const riserT = tex(riserC, 1 / 0.3, 1);
    realGroup.add(new THREE.Mesh(prism(STAGE_OUTLINE, 0, STAGE_H), [top, std(0xffffff, { map: riserT, roughness: 0.6 })]));
  }

  /* ============ Bar ============ */
  const BAR_HW = 3.4 / KX, BAR_R = 14.6, BAR_CZ = -15.6 - BAR_R, BAR_A = Math.asin(BAR_HW / BAR_R);   // meia-corda em desenho (3,4 m reais)
  {
    const tuftT = tex(tuftC, 6.5, 1);      // almofadas de ~26 cm
    const front = new THREE.Mesh(new THREE.CylinderGeometry(BAR_R, BAR_R, 1.05, 48, 1, true, -BAR_A, BAR_A * 2),
      std(0xffffff, { map: tuftT, bumpMap: tuftT, bumpScale: 0.02, roughness: 0.45 }));
    front.position.set(0, PLAT_H + 0.525, BAR_CZ); scene.add(front);
    const topG = new THREE.RingGeometry(BAR_R - 0.7, BAR_R + 0.1, 48, 1, -Math.PI / 2 - BAR_A, BAR_A * 2);
    topG.rotateX(-Math.PI / 2);
    const top = new THREE.Mesh(topG, std(0xc9953f, { roughness: 0.35, metalness: 0.3, side: THREE.DoubleSide }));
    top.position.set(0, PLAT_H + 1.06, BAR_CZ); scene.add(top);
    const lip = new THREE.Mesh(new THREE.CylinderGeometry(BAR_R + 0.1, BAR_R + 0.1, 0.1, 48, 1, true, -BAR_A, BAR_A * 2), top.material);
    lip.position.set(0, PLAT_H + 1.01, BAR_CZ); scene.add(lip);
    // balcão traseiro, prateleiras, garrafas e porta da cozinha
    box(BAR_HW * 2 - 0.4, 0.95, 0.6, std(0x8a8f94, { metalness: 0.6, roughness: 0.35 }), 0, PLAT_H + 0.475, -17.55);
    const shelfMat = std(0x3b2618);
    [[-3, 1.75], [2.5, 1.55], [2.5, 2.1], [-3, 2.3]].forEach(([x, y]) => box(2.6, 0.05, 0.25, shelfMat, x, y, -17.85));
    const bottles = [], r = rng(3);
    [[-3, 1.75], [2.5, 1.55], [2.5, 2.1], [-3, 2.3]].forEach(([x, y]) => {
      for (let i = 0; i < 9; i++) bottles.push({ x: x - 1.1 + i * 0.27, y: y + 0.03, z: -17.85, sy: 0.7 + r() * 0.5 });
    });
    const bg = new THREE.CylinderGeometry(0.035, 0.04, 0.3, 8); bg.translate(0, 0.15, 0);
    instanced(bg, std(0x3f6b4a, { roughness: 0.2, metalness: 0.1 }), bottles);
    box(1.8, 2.4, 0.05, std(0x2a221d), -7.6, PLAT_H + 1.2, -HZ + 0.03);
    // candeeiros suspensos
    const shadeG = new THREE.CylinderGeometry(0.11, 0.2, 0.24, 18, 1, true);
    const shadeM = std(0xf1d6a6, { emissive: 0xffc27a, emissiveIntensity: 1.1, side: THREE.DoubleSide });
    const cordPts = [];
    [-0.75, -0.25, 0.25, 0.75].map(k => k * BAR_HW * 1.6).forEach(x => {
      const z = -16.05 - Math.abs(x) * 0.05;
      const m = new THREE.Mesh(shadeG, shadeM); m.position.set(x, 2.6, z); scene.add(m);
      cordPts.push(x, GAL_Y - SLAB, z, x, 2.72, z);
      glowSmall.push([x, 2.5, z]);
    });
    const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.Float32BufferAttribute(cordPts, 3));
    scene.add(new THREE.LineSegments(cg, new THREE.LineBasicMaterial({ color: 0x222222 })));
  }

  /* ============ Peças partilhadas com o planeador de mesas ============ */
  // cadeira dobrável de madeira (frente = +z); as mesas são criadas pelo planner.js
  // barras laterais em X, como as das fotografias: a comprida sobe da frente até às costas, a curta segura o assento
  const chairWood = mergeGeos([
    ...[-0.195, 0.195].map(x => [x, 0.43, 0, 0.028, 0.95, 0.04, -0.435]),
    ...[-0.165, 0.165].map(x => [x, 0.22, -0.015, 0.024, 0.575, 0.036, 0.699]),
    [0, 0.445, 0, 0.38, 0.022, 0.38, 0], [0, 0.8, -0.172, 0.39, 0.085, 0.018, -0.435], [0, 0.66, -0.107, 0.37, 0.045, 0.016, -0.435],
    [0, 0.13, 0.14, 0.37, 0.022, 0.022, 0], [0, 0.13, -0.09, 0.32, 0.022, 0.022, 0]
  ].map(b => ({ geo: railBox, matrix: M(b[0], b[1], b[2], 0, b[6], 0, b[3], b[4], b[5]) })));
  const chairCushion = new THREE.BoxGeometry(0.34, 0.04, 0.35); chairCushion.translate(0, 0.475, 0.015);
  const clothMat = std(COL.cloth, { roughness: 0.95, side: THREE.DoubleSide });

  // sombras de contacto (dão peso aos objetos sem custo de shadow maps)
  const shMat = new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  const shGeo = new THREE.PlaneGeometry(1, 1); shGeo.rotateX(-Math.PI / 2);
  instanced(shGeo, shMat, colPos.map(([x, z]) => ({ x, y: 0.41, z, sx: 1.1, sz: 1.1 })));

  // plantas
  function leafGeo() {
    const g = new THREE.PlaneGeometry(0.16, 0.8, 1, 8); const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i) + 0.4, t = y / 0.8;
      p.setX(i, p.getX(i) * Math.sin(Math.PI * Math.min(1, t * 1.1 + 0.05)));
      p.setY(i, y); p.setZ(i, t * t * 0.35);
    }
    g.computeVertexNormals(); return g;
  }
  const leafMat = std(0x3f7a3a, { roughness: 0.7, side: THREE.DoubleSide });
  const potMat = std(0x2b2b2d, { roughness: 0.5 });
  const plantSpots = [];
  // devolve um grupo com a planta na origem (o planeador usa-o nos centros de mesa)
  function plantGroup(scale = 1) {
    const g = new THREE.Group(), lg = leafGeo(), parts = [], n = 11;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rand() * 0.3;
      parts.push({ geo: lg, matrix: M(0, 0.25 * scale, 0, a, -0.35 - rand() * 0.5, 0, scale, scale * (0.8 + rand() * 0.5), scale) });
    }
    g.add(new THREE.Mesh(mergeGeos(parts), leafMat));
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.2 * scale, 0.15 * scale, 0.32 * scale, 16), potMat);
    pot.position.y = 0.16 * scale; g.add(pot);
    return g;
  }
  function plant(x, y, z, scale = 1) { const g = plantGroup(scale); g.position.set(x, y, z); scene.add(g); }
  // (sem plantas nem pufes decorativos: o salão fica só com o que é fixo)

  /* ============ Teto em tecido abobadado + treliças em arco ============ */
  const ceilY = x => 8.2 + 3.6 * Math.cos((x / HX) * Math.PI / 2);
  const ARCH_Z = [-9, 0, 9], ARCH_X = GXE - 0.1;       // arcos transversais; o pano pende entre eles
  {
    const g = new THREE.PlaneGeometry(HX * 2, HZ * 2, 40, 40); g.rotateX(Math.PI / 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, ceilY(p.getX(i)) - 0.4 * Math.sin(Math.PI * ((p.getZ(i) + HZ) % 9) / 9) ** 2);
    g.computeVertexNormals();
    const ft = tex(fabricC, 2.5, 4);        // a luz dos focos já está pintada na textura: não precisa de cálculo
    ceilingGroup.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: ft, color: 0xa6a5a6, side: THREE.DoubleSide })));
  }
  {
    // treliça triangular de alumínio: três tubos e travessas em ziguezague, tudo numa só geometria
    const parts = [], N = 36, up = new THREE.Vector3(0, 1, 0);
    const bar = (a, b, t) => {
      const d = b.clone().sub(a), l = d.length();
      parts.push({ geo: railBox, matrix: new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(up, d.normalize()), new THREE.Vector3(t, l, t)) });
    };
    const spots = [];
    ARCH_Z.forEach(z0 => {
      const at = (i, dy, dz) => { const x = -ARCH_X + 2 * ARCH_X * i / N; return new THREE.Vector3(x, ceilY(x) - 0.05 - dy, z0 + dz); };
      for (let i = 0; i < N; i++) {
        bar(at(i, 0, -0.17), at(i + 1, 0, -0.17), 0.05); bar(at(i, 0, 0.17), at(i + 1, 0, 0.17), 0.05); bar(at(i, 0.3, 0), at(i + 1, 0.3, 0), 0.05);
        const s = i % 2 ? 1 : -1; bar(at(i, 0, 0.17 * s), at(i + 1, 0.3, 0), 0.022); bar(at(i, 0.3, 0), at(i + 1, 0, 0.17 * s), 0.022);
      }
      [-1, 1].forEach(sg => { const x = sg * (ARCH_X - 1), y = ceilY(x) - 0.52; spots.push({ x, y, z: z0 }); glowBig.push([x, y - 0.16, z0]); });
    });
    ceilingGroup.add(new THREE.Mesh(mergeGeos(parts), std(0xc3c8cd, { metalness: 0.75, roughness: 0.35, emissive: 0xdfe8f2, emissiveIntensity: 0.6 })));
    instanced(new THREE.CylinderGeometry(0.1, 0.13, 0.24, 12), std(0x1e1e22), spots, ceilingGroup);
  }
  // empenas de madeira nos topos + varandim metálico do 3.º nível
  {
    const s = new THREE.Shape(); s.moveTo(-HX, UP_Y + 0.5); s.lineTo(HX, UP_Y + 0.5);
    for (let x = HX; x >= -HX; x -= 0.5) s.lineTo(x, 8.2 + 3.6 * Math.cos((x / HX) * Math.PI / 2) + 0.4);
    const gm = std(0x96603a, { roughness: 0.7, side: THREE.DoubleSide });
    const far = new THREE.Mesh(new THREE.ShapeGeometry(s), gm); far.position.z = -HZ + 0.01; ceilingGroup.add(far);
    const near = new THREE.Mesh(new THREE.ShapeGeometry(s), gm); near.position.z = HZ - 0.01; near.rotation.y = Math.PI; ceilingGroup.add(near);
    const railM = std(0xe9e9e6, { roughness: 0.5, metalness: 0.2 });
    [-1, 1].forEach(sg => {
      const zEdge = sg * (GZ - 0.2);
      box(14, 0.12, 1.6, gm, 0, UP_Y + 0.56, sg * (GZ + 0.6), ceilingGroup);
      [0.35, 0.7, 1.05].forEach(h => box(14, 0.04, 0.04, railM, 0, UP_Y + 0.62 + h, zEdge, ceilingGroup));
      for (let x = -7; x <= 7; x += 1.75) box(0.05, 1.05, 0.05, railM, x, UP_Y + 0.62 + 0.52, zEdge, ceilingGroup);
    });
  }

  /* ============ Brilhos (pontos aditivos: 1 draw call por grupo) ============ */
  function glowPoints(list, size, parent) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(list.flat(), 3));
    const m = new THREE.PointsMaterial({ map: glowTex, size, sizeAttenuation: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xffe2b0 });
    parent.add(new THREE.Points(g, m));
  }
  glowPoints(glowSmall, 0.6, scene);
  glowPoints(glowGallery, 0.42, galleryGroup);
  glowPoints(glowUpper, 0.42, ceilingGroup);
  glowPoints(glowBig, 1.9, ceilingGroup);

  /* ============ Escala real: todo o edifício num grupo encolhido na horizontal ============ */
  const building = new THREE.Group();
  [...scene.children].forEach(c => building.add(c));
  building.scale.set(KX, 1, KZ);
  scene.add(building);
  scene.add(realGroup);

  /* ============ Colisões e alturas (em coordenadas de desenho; convertidas à entrada) ============ */
  const inHall = (x, z) => Math.abs(x) < HX && Math.abs(z) < HZ;
  // em coordenadas de desenho (x, z); o palco e a escadaria são avaliados em metros reais
  const inStairs = (x, z) => inFlightW(x * KX, z * KZ) || inCornerW(x * KX, z * KZ);
  const inGallery = (x, z) => inHall(x, z) && !inStairs(x, z) &&
    (Math.abs(x) > GXE || !inEllHole(x, z) || Math.hypot(Math.abs(x) - GXE, z - BALC_Z) < 1.5 ||
     (z > GZE && (Math.abs(x * KX) > RECESS_HX || inLandingW(x * KX, z * KZ))));
  const ramp = (x, z) => inCornerW(x * KX, z * KZ) ? cornerH(x * KX, z * KZ) : flightH(x * KX, z * KZ);
  const inStage = (x, z) => inStageW(x * KX, z * KZ);
  const surfaces = [
    ...PLATFORMS.map(([x0, x1, z0, z1, h]) => ({ solid: true, c: (x, z) => x > x0 && x < x1 && z > z0 && z < z1, h: () => h })),
    { solid: true, c: (x, z) => inBarPlatW(x * KX, z * KZ), h: () => PLAT_H },
    { solid: true, c: inStage, h: () => STAGE_H },
    { solid: true, c: inStairs, h: (x, z) => ramp(x, z) },
    { solid: true, c: (x, z) => inMassifW(x * KX, z * KZ), h: () => GAL_Y },
    { solid: false, c: inGallery, h: () => GAL_Y },
    { solid: true, c: (x, z) => { const r = Math.hypot(x, z - BAR_CZ); return r > BAR_R - 0.75 && r < BAR_R + 0.35 && Math.abs(x) < BAR_HW + 0.2; }, h: () => 1.4 },   // balcão (altura real: não bloqueia a galeria)
    { solid: true, c: (x, z) => Math.abs(x) < BAR_HW && z < -17.1, h: () => 2.6 }
  ];
  const circles = [
    ...colPos.map(([x, z]) => ({ x, z, r: 0.5, top: 99 })),
    ...plantSpots.map(([x, z]) => ({ x, z, r: 0.5, top: 1 }))
  ];
  // versões em coordenadas reais (mundo): convertem para o espaço de desenho do edifício
  function surfaceHeight(wx, wz, feet) { return surfaceHeightD(wx / KX, wz / KZ, feet); }
  function blocked(wx, wz, feet) {
    if (blockedD(wx / KX, wz / KZ, feet)) return true;
    return !!(hooks.itemBlocks && hooks.itemBlocks(wx, wz, feet));          // mesas do plano atual (já em metros reais)
  }
  function surfaceHeightD(x, z, feet) {
    let best = 0;
    for (const s of surfaces) if (s.c(x, z)) { const h = s.h(x, z); if (h <= feet + STEP && h > best) best = h; }
    return best;
  }
  function blockedD(x, z, feet) {
    if (Math.abs(x) > HX - 0.3 || Math.abs(z) > HZ - 0.3) return true;
    for (const s of surfaces) if (s.solid && s.c(x, z) && s.h(x, z) > feet + STEP) return true;
    for (const c of circles) if (feet < c.top && (x - c.x) ** 2 + (z - c.z) ** 2 < c.r * c.r) return true;
    if (feet > 0.75 && !inGallery(x, z) && !inStairs(x, z)) return true; // balaustrada da galeria e das escadas
    if (feet > 0.75 && inStairs(x, z) && feet - ramp(x, z) > 0.35) return true;
    // só se entra num lanço pelas pontas: vindo de baixo a meio do arco há balaustrada
    // corrimão: não se entra na escada pelo lado (só pelo pé do lanço)
    if (inStairs(x, z) && ramp(x, z) - feet > 0.45) {
      const wx = x * KX, wz = z * KZ;
      if (inCornerW(wx, wz)) { const c = cornerPart(wx, wz); if (!(c.part === 'up1' && c.u < 0.2)) return true; }
      else if (Math.atan2(Math.abs(wx), wz - ST_ZC) < FL_A1 - 0.1) return true;
    }
    if (feet > 0.75 && inGallery(x, z) && feet < GAL_Y - 0.3) return true;         // nem se passa da escada para a galeria pelo lado
    return false;
  }

  /* ============ Luz pré-calculada ============
     Corre uma vez no arranque. Depois disto, acrescentar lâmpadas não custa nada por píxel. */
  // 1. Volume de luz: em cada célula, soma as lâmpadas (quente) e as janelas (fria) que a laje da galeria não tapa
  if (HAS_VOL) {
    const NX = 32, NY = 16, NZ = 44, warm = [], day = [];
    const add = (l, [x, y, z], w, down) => l.push([x * KX, y, z * KZ, w, down]);
    glowGallery.forEach(p => add(warm, p, 0.62, true)); glowUpper.forEach(p => add(warm, p, 0.62, true)); glowSmall.forEach(p => add(warm, p, 0.5, false));
    bayCenters.forEach(z => { add(day, [-HX + 0.4, 1.8, z], 3.4, false); add(day, [-HX + 0.4, 5.6, z], 2.8, false); add(day, [HX - 0.4, 5.6, z], 1.2, false); });
    [[-5.2, 2], [0, 5.6], [-6.2, 5.8], [5.6, 5.8]].forEach(([x, y]) => add(day, [x, y, HZ - 0.4], 2, false));
    const slab = (x, z) => inGallery(x / KX, z / KZ);
    const ring = (x, z) => { x /= KX; z /= KZ; return Math.abs(x) > GXE || !inEllHole(x, z) || (z > GZE && Math.abs(x * KX) > RECESS_HX); };
    const crosses = (y, test, px, py, pz, L) => {
      if ((py < y) === (L[1] < y)) return false;
      const t = (y - py) / (L[1] - py); return test(px + (L[0] - px) * t, pz + (L[2] - pz) * t);
    };
    const bake = lamps => {
      const data = new Uint8Array(NX * NY * NZ * 4); let o = 0;
      for (let k = 0; k < NZ; k++) for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++, o += 4) {
        const px = ((i + 0.5) / NX - 0.5) * HALL_W, py = (j + 0.5) / NY * VOL_H, pz = ((k + 0.5) / NZ - 0.5) * HALL_L;
        let sum = 0, dx = 0, dy = 0, dz = 0;
        for (const L of lamps) {
          const x = L[0] - px, y = L[1] - py, z = L[2] - pz, d2 = x * x + y * y + z * z;
          if (d2 > 160) continue;
          const d = Math.sqrt(d2) + 1e-3; let w = L[3] / (d2 + 0.8);
          if (L[4]) w *= Math.max(0.04, y / d);                                  // os focos embutidos só iluminam para baixo
          if (w < 0.002 || crosses(GAL_Y - SLAB / 2, slab, px, py, pz, L) || crosses(UP_Y, ring, px, py, pz, L)) continue;
          sum += w; dx += w * x / d; dy += w * y / d; dz += w * z / d;
        }
        const n = sum || 1;
        data[o] = 127.5 + 127.5 * dx / n; data[o + 1] = 127.5 + 127.5 * dy / n; data[o + 2] = 127.5 + 127.5 * dz / n;
        data[o + 3] = 255 * Math.sqrt(Math.min(1, sum));
      }
      const t = new THREE.Data3DTexture(data, NX, NY, NZ);
      t.format = THREE.RGBAFormat; t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true; return t;
    };
    baked.uLampVol.value = bake(warm); baked.uDayVol.value = bake(day);
  }
  // 2. Oclusão no chão: escurece os encontros com paredes, estrados, palco, balcão e colunas
  {
    const Q = 20, W = HALL_W, L = HALL_L;
    baked.uGroundAO.value = new THREE.CanvasTexture(cv(Math.round(W * Q), Math.round(L * Q), g => {
      g.fillStyle = '#fff'; g.fillRect(0, 0, g.canvas.width, g.canvas.height);
      g.setTransform(Q, 0, 0, Q, W / 2 * Q, L / 2 * Q); g.lineJoin = 'round';
      const raised = new Path2D(); PLATFORMS.forEach(([x0, x1, z0, z1]) => raised.rect(x0 * KX, z0 * KZ, (x1 - x0) * KX, (z1 - z0) * KZ));
      BAR_PLAT.forEach(([x, z], i) => raised[i ? 'lineTo' : 'moveTo'](x, z)); raised.closePath();
      const stage = new Path2D(); STAGE_OUTLINE.forEach(([x, z], i) => stage[i ? 'lineTo' : 'moveTo'](x, z)); stage.closePath();
      const hall = new Path2D(); hall.rect(-W / 2, -L / 2, W, L);
      const soft = (path, r) => { for (let i = 1; i <= 8; i++) { g.lineWidth = 2 * r * i / 8; g.strokeStyle = 'rgba(30,18,10,0.085)'; g.stroke(path); } };
      soft(raised, 0.55); soft(stage, 0.6);
      // por cima dos estrados e do palco repõe o branco: só contam as paredes
      g.fillStyle = '#fff'; g.fill(raised); g.save(); g.clip(raised); soft(stage, 0.4); g.restore(); g.fillStyle = '#fff'; g.fill(stage);
      const flights = new Path2D(); FLIGHT_OUTLINES.forEach(o => o.forEach(([x, z], i) => flights[i ? 'lineTo' : 'moveTo'](x, z)));
      soft(hall, 0.7); soft(flights, 0.4);
      const bar = new Path2D(); for (let i = 0; i <= 24; i++) { const a = -BAR_A + 2 * BAR_A * i / 24; bar.lineTo(Math.sin(a) * BAR_R * KX, (BAR_CZ + Math.cos(a) * BAR_R) * KZ); }
      soft(bar, 0.5);
      colPos.forEach(([x, z]) => {
        const c = g.createRadialGradient(x * KX, z * KZ, 0.2, x * KX, z * KZ, 0.75);
        c.addColorStop(0, 'rgba(20,12,8,0.6)'); c.addColorStop(1, 'rgba(20,12,8,0)'); g.fillStyle = c; g.fillRect(x * KX - 1, z * KZ - 1, 2, 2);
      });
    }));
  }
  // 3. Junta as peças fixas que partilham material e grupo: centenas de draw calls passam a algumas dezenas
  function mergeStatic() {
    const roots = [ceilingGroup, galleryGroup, realRails, realGroup, building], buckets = new Map(), done = [];
    const matKey = m => !m.userData.lit || m.map || m.bumpMap || m.transparent ? m.uuid
      : [m.type, m.color.getHex(), m.roughness, m.metalness, m.side, m.emissive.getHex(), m.emissiveIntensity, JSON.stringify(m.defines)].join();
    scene.updateMatrixWorld(true);
    building.traverse(collect); realGroup.traverse(collect);
    function collect(o) {
      if (!o.isMesh || o.isInstancedMesh || o === floor) return;
      let root = o.parent; while (!roots.includes(root)) root = root.parent;
      const mats = [].concat(o.material);
      if (mats.some(m => m.transparent)) return;                 // os transparentes precisam da ordenação individual
      const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      g.applyMatrix4(new THREE.Matrix4().copy(root.matrixWorld).invert().multiply(o.matrixWorld));
      const n = g.attributes.position.count;
      (mats.length > 1 ? g.groups : [{ start: 0, count: n, materialIndex: 0 }]).forEach(({ start, count, materialIndex }) => {
        const m = mats[materialIndex], key = root.uuid + matKey(m);
        if (!buckets.has(key)) buckets.set(key, { root, m, parts: [], n: 0 });
        const b = buckets.get(key); b.parts.push({ g, start, count: Math.min(count, n - start) }); b.n += Math.min(count, n - start);
      });
      done.push(o);
    }
    done.forEach(o => { o.parent.remove(o); o.geometry.dispose(); });
    buckets.forEach(({ root, m, parts, n }) => {
      const out = new THREE.BufferGeometry();
      [['position', 3], ['normal', 3], ['uv', 2]].forEach(([name, size]) => {
        const a = new Float32Array(n * size); let o = 0;
        parts.forEach(({ g, start, count }) => { const src = g.attributes[name]; if (src) a.set(src.array.subarray(start * size, (start + count) * size), o); o += count * size; });
        out.setAttribute(name, new THREE.BufferAttribute(a, size));
      });
      const mesh = new THREE.Mesh(out, m); mesh.castShadow = root !== ceilingGroup && root !== building; root.add(mesh);
    });
  }
  mergeStatic();
  // o edifício não se mexe: evita recalcular as matrizes em cada imagem
  [building, realGroup].forEach(r => r.traverse(o => { o.updateMatrix(); o.matrixAutoUpdate = false; }));

  // 4. Sombra estática: o mapa só é redesenhado quando uma peça muda de sítio ou se escondem pisos
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.VSMShadowMap; renderer.shadowMap.autoUpdate = false;
  sun.castShadow = true; sun.shadow.mapSize.set(coarse ? 1024 : 2048, coarse ? 1024 : 2048);
  Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 19, bottom: -19, near: 8, far: 30 }); sun.shadow.camera.up.set(0, 0, -1);
  sun.shadow.radius = coarse ? 4 : 8; sun.shadow.blurSamples = 12; sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.02;
  scene.traverse(o => {
    if (!o.isMesh || !o.material.userData.lit) return;
    // com VSM, quem recebe sombra também a projeta (three r147): o teto tem de ficar de fora ou tapava a sala toda
    let p = o; while (p && p !== ceilingGroup) p = p.parent;
    o.receiveShadow = !p;
    if (o.isInstancedMesh && o.parent !== ceilingGroup) o.castShadow = true;
  });
  let shadowDirty = true, miniDirty = true, shadowAt = 0;
  const touch = moved => { miniDirty = true; if (moved) shadowDirty = true; };

  // 5. Ambiente: fotografa a própria sala uma vez, a partir do centro.
  //    Cubo grande → reflexos; cubo de 16 px → harmónicas esféricas para a luz indireta de todos os materiais
  //    Volta a correr (só os reflexos) quando o contexto gráfico é reposto: o que está na placa gráfica perde-se.
  let envMeshes = null, envProbe = null;
  function captureEnv() {
    const first = !envMeshes, vis = [];
    if (!first) {                                          // repõe a cena tal como estava na primeira captura
      const show = (o, v) => { vis.push([o, o.visible]); o.visible = v; };
      scene.traverse(o => { if (o.isMesh || o.isLine || o.isSprite) show(o, envMeshes.has(o)); });
      [ceilingGroup, galleryGroup, realRails].forEach(g => show(g, true));
      scene.environment = null; scene.remove(envProbe); scene.add(hemi);
    }
    const hidden = []; if (first) scene.traverse(o => {    // peças pequenas não se notam na captura e custariam shaders extra
      if (!o.visible || !(o.isMesh || o.isLine)) return;
      if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
      if (o.isInstancedMesh || o.isLine || o.geometry.boundingSphere.radius < 5) { o.visible = false; hidden.push(o); }
    });
    if (first) { envMeshes = new Set(); scene.traverse(o => { if (o.visible && (o.isMesh || o.isLine || o.isSprite)) envMeshes.add(o); }); }
    const small = new THREE.WebGLCubeRenderTarget(16), big = new THREE.WebGLCubeRenderTarget(128, { type: THREE.HalfFloatType });
    renderer.shadowMap.needsUpdate = true;
    const shoot = (rt, gain) => {                          // na captura dos reflexos as janelas são muito mais fortes do que a sala
      gardenMat.uniforms.gain.value = gain;
      const cam = new THREE.CubeCamera(0.1, 60, rt); cam.position.set(0, ENV_Y, 0); cam.update(renderer, scene);
    };
    if (first) shoot(small, 1);
    shoot(big, 3.5); gardenMat.uniforms.gain.value = 1;
    if (first) {
    const probe = new THREE.LightProbe(), c = probe.sh.coefficients, px = new Uint8Array(16 * 16 * 4), dir = new THREE.Vector3(), basis = new Array(9); let total = 0;
    for (let f = 0; f < 6; f++) {
      renderer.readRenderTargetPixels(small, 0, 0, 16, 16, px, f);
      for (let i = 0; i < 256; i++) {
        const u = (i % 16 + 0.5) / 8 - 1, v = 1 - (Math.floor(i / 16) + 0.5) / 8, w = 4 / Math.pow(1 + u * u + v * v, 1.5);
        dir.set(...[[1, v, -u], [-1, v, u], [u, 1, -v], [u, -1, v], [u, v, 1], [-u, v, -1]][f]).normalize();
        THREE.SphericalHarmonics3.getBasisAt(dir, basis); total += w;
        for (let k = 0; k < 9; k++) { c[k].x += px[i * 4] / 255 * basis[k] * w; c[k].y += px[i * 4 + 1] / 255 * basis[k] * w; c[k].z += px[i * 4 + 2] / 255 * basis[k] * w; }
      }
    }
    c.forEach(v => v.multiplyScalar(4 * Math.PI / total));
    probe.intensity = 0.52; envProbe = probe;
    }
    scene.add(envProbe);
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromCubemap(big.texture).texture;
    pmrem.dispose(); small.dispose(); big.dispose(); hidden.forEach(o => { o.visible = true; });
    vis.reverse().forEach(([o, v]) => { o.visible = v; });
    scene.remove(hemi); building.remove(hemi);
  }
  captureEnv();

  /* ============ Estado, câmara e controlos ============ */
  const BASE_FOV = 72;
  const player = { x: 0, z: 7.5 * KZ, feet: 0, vy: 0, yaw: 0, pitch: -0.04, lift: 0, fov: BASE_FOV };
  const keys = new Set();
  const joy = { x: 0, y: 0 };
  let mode = 'walk', tween = null, bob = 0;
  const hooks = {};  // preenchido pelo planeador: itemBlocks, drawMini

  const orbit = new THREE.OrbitControls(camera, canvas);
  orbit.enabled = false; orbit.enableDamping = true; orbit.dampingFactor = 0.08;
  orbit.maxPolarAngle = Math.PI * 0.47; orbit.minDistance = 6; orbit.maxDistance = 70;
  orbit.target.set(0, 1.5, -1);

  const PLACES = {
    pista: { x: 0, z: 7.5, feet: 0, yaw: 0, pitch: -0.04 },
    galeria: { x: 1.8, z: 17.3, feet: GAL_Y, yaw: 0, pitch: -0.3 },
    bar: { x: 0.5, z: -8.2, feet: 0, yaw: 0, pitch: -0.02 },
    palco: { x: 0, z: 12.2, feet: STAGE_H, yaw: 0, pitch: -0.08 },
    escadaria: { x: 0, z: 5.2, feet: 0, yaw: Math.PI, pitch: 0.16 },
    entrada: { x: -7.6, z: MAIN_DOOR_Z, feet: 0, yaw: Math.atan2(-7.6 * KX, 16), pitch: -0.04 }
  };
  Object.values(PLACES).forEach(p => { p.x = sx(p.x) * KX; p.z *= KZ; });
  // fov vertical aproximado das fotos (tiradas em grande-angular) e altura extra da mão do fotógrafo
  function lookPose(x, feet, z, tx, ty, tz, lift = 0, fov = 78) {
    x = sx(x) * KX; z *= KZ; tx = sx(tx) * KX; tz *= KZ;   // pontos definidos em coordenadas de desenho (versão de 24 m)
    const dx = tx - x, dz = tz - z, dy = ty - (feet + EYE + lift);
    return { x, z, feet, lift, fov, yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) };
  }
  const PHOTO_POSES = [
    lookPose(-3.5, 0, -1.5, 11, 3.2, 8.5, 0, 76),
    lookPose(0.9, 0, -11.9, 0.9, 2.3, -18, 0, 76),
    lookPose(-5.8, 0, 5.2, 9.5, 2.6, -11, 0, 76),
    lookPose(-7.6, 0, 0.3, 0, 1.3, -16, 0, 50),           // vídeo: junto à porta lateral, a olhar para o bar
    lookPose(-7.6, 0, 0.3, 0.5, 1.2, 13, 0, 56),          // vídeo: fim, a olhar para o palco
    lookPose(-3.5, 0, 0.8, 12, 3.1, 1.6, 0, 56),          // porta da casa de banho
    lookPose(-6.8, 0, 4.2, 1.8, 1.6, 15.5, 0, 50)         // palco e escadaria dupla
  ];

  function applyCamera(dt) {
    const moving = tween ? 0 : Math.hypot(joy.x, joy.y) + (keys.size ? 1 : 0);
    bob += dt * (moving ? 8.5 : 0);
    const by = moving ? Math.sin(bob) * 0.022 : 0;
    camera.position.set(player.x, player.feet + EYE + player.lift + by, player.z);
    camera.rotation.set(player.pitch, player.yaw, 0);
    if (Math.abs(camera.fov - player.fov) > 0.01) { camera.fov = player.fov; camera.updateProjectionMatrix(); }
  }

  function flyTo(pose, dur = 1.3) {
    if (mode !== 'walk') setMode('walk', true);
    let dyaw = pose.yaw - player.yaw; dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
    tween = { t: 0, dur, from: { ...player }, to: { lift: 0, fov: BASE_FOV, ...pose, yaw: player.yaw + dyaw } };
  }
  const ease = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

  function updateWalk(dt) {
    if (tween) {
      tween.t += dt / tween.dur; const k = ease(Math.min(1, tween.t));
      for (const key of ['x', 'z', 'feet', 'yaw', 'pitch', 'lift', 'fov']) player[key] = tween.from[key] + (tween.to[key] - tween.from[key]) * k;
      // arco suave quando se muda de piso
      if (tween.from.feet !== tween.to.feet) player.feet += Math.sin(Math.PI * k) * 1.2;
      if (tween.t >= 1) { tween = null; player.vy = 0; }
      return;
    }
    let f = 0, s = 0;
    if (keys.has('KeyW') || keys.has('ArrowUp')) f += 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) f -= 1;
    if (keys.has('KeyD')) s += 1;
    if (keys.has('KeyA')) s -= 1;
    if (keys.has('ArrowLeft')) player.yaw += dt * 1.8;
    if (keys.has('ArrowRight')) player.yaw -= dt * 1.8;
    f += -joy.y; s += joy.x;
    const len = Math.hypot(f, s);
    if (len > 0.01) {
      // ao começar a andar, volta à altura e ao campo de visão normais
      player.lift *= Math.exp(-dt * 5); player.fov += (BASE_FOV - player.fov) * Math.min(1, dt * 4);
      const run = keys.has('ShiftLeft') || keys.has('ShiftRight');
      const sp = (run ? 5.2 : 2.6) * Math.min(1, len) * dt / len;
      const sy = Math.sin(player.yaw), cy = Math.cos(player.yaw);
      const dx = (-sy * f + cy * s) * sp, dz = (-cy * f - sy * s) * sp;
      // se ficou "preso" (ex.: uma mesa foi posta onde estava), deixa-o sair
      const stuck = blocked(player.x, player.z, player.feet);
      if (stuck || !blocked(player.x + dx, player.z, player.feet)) player.x += dx;
      if (stuck || !blocked(player.x, player.z + dz, player.feet)) player.z += dz;
    }
    const target = surfaceHeight(player.x, player.z, player.feet);
    const diff = target - player.feet;
    if (diff >= 0) player.feet += diff * Math.min(1, dt * 14);
    else if (-diff < STEP + 0.05) player.feet += diff * Math.min(1, dt * 18);
    else { player.vy -= 9.8 * dt; player.feet += player.vy * dt; if (player.feet <= target) { player.feet = target; player.vy = 0; } }
  }

  function setMode(m, instant) {
    const prev = mode; mode = m;
    ceilingGroup.visible = m === 'walk';
    galleryGroup.visible = m !== 'plan'; realRails.visible = m !== 'plan';
    orbit.enabled = m !== 'walk'; touch(true);
    if (m !== 'walk' && document.pointerLockElement) document.exitPointerLock();
    if (m !== 'walk' && camera.fov !== BASE_FOV) { camera.fov = BASE_FOV; camera.updateProjectionMatrix(); }
    if (m === 'orbit') { camera.position.set(10, 13.5, 17); orbit.target.set(0, 1, -0.5); orbit.update(); }
    document.dispatchEvent(new CustomEvent('salao:mode', { detail: m }));
    if (m === 'plan' && prev !== 'plan') planView('top');     // depois do evento: a barra já está visível e pode ser medida
  }

  // "top": planta vista de cima; "persp": perspetiva inclinada
  let planY = 0, topPose = null;                         // altura do piso em planeamento; última planta enquadrada
  function planView(kind) {
    if (kind === 'top') {
      // enquadra o piso no espaço livre entre a barra de cima e a de baixo. Em ecrãs largos a planta
      // fica deitada (bar à direita): o salão é comprido, e assim as mesas aparecem bem maiores
      const W = window.innerWidth, H = window.innerHeight, wide = W > H;
      const top = document.getElementById('planner').getBoundingClientRect().bottom || 60, bottom = document.querySelector('.dock').getBoundingClientRect().top || H - 70;
      const free = Math.max(120, bottom - top - 16), across = wide ? HALL_L : HALL_W, down = wide ? HALL_W : HALL_L;
      const ppm = Math.min(free / (down * 1.04), W / (across * 1.12));       // píxeis por metro no piso
      const h = Math.max(orbit.minDistance, Math.min(orbit.maxDistance, H / ppm / (2 * Math.tan(BASE_FOV * Math.PI / 360))));
      const shift = ((top + bottom) / 2 - H / 2) / ppm, e = h * 1e-4;        // o desvio mínimo "e" define a rotação
      orbit.target.set(wide ? -shift : 0, planY, wide ? 0 : -shift);
      camera.position.set(orbit.target.x + (wide ? e : 0), planY + h, orbit.target.z + (wide ? 0 : e));
    }
    else { camera.position.set(0, 24, 26); orbit.target.set(0, 0, 1); }
    orbit.update();
    topPose = kind === 'top' ? camera.position.clone() : null;
  }
  // rodar o telemóvel, redimensionar ou mudar de piso: volta a enquadrar só se a vista ainda não foi mexida
  const topUntouched = () => mode === 'plan' && topPose && camera.position.distanceTo(topPose) < 0.01;
  function setPlanY(y) { const fit = topUntouched(); planY = y; if (fit) planView('top'); }
  window.addEventListener('resize', () => { if (topUntouched()) planView('top'); });

  /* ---------- input ---------- */
  window.addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT') return;
    keys.add(e.code);
    if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
  });
  window.addEventListener('keyup', e => keys.delete(e.code));
  window.addEventListener('blur', () => keys.clear());

  function look(dx, dy, k) {
    if (tween) return;
    player.yaw -= dx * k; player.pitch = Math.max(-1.45, Math.min(1.45, player.pitch - dy * k));
  }
  // ao capturar o rato, o browser pode enviar um primeiro deslocamento falso (centenas de px) que virava a câmara para o teto.
  // Chega antes do pointerlockchange: só conta o movimento depois de a captura estar confirmada
  let lockedAt = Infinity;
  document.addEventListener('mousemove', e => { if (document.pointerLockElement === canvas && mode === 'walk' && performance.now() - lockedAt > 150) look(e.movementX, e.movementY, 0.0022); });
  let drag = null;
  canvas.addEventListener('pointerdown', e => {
    if (mode !== 'walk') return;
    if (!coarse && e.pointerType === 'mouse' && canvas.requestPointerLock && !document.pointerLockElement) {
      const r = canvas.requestPointerLock(); if (r && r.catch) r.catch(() => {});
      return;
    }
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
  });
  window.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    look(e.clientX - drag.x, e.clientY - drag.y, 0.0045); drag.x = e.clientX; drag.y = e.clientY;
  });
  window.addEventListener('pointerup', e => { if (drag && e.pointerId === drag.id) drag = null; });
  document.addEventListener('pointerlockchange', () => {
    lockedAt = document.pointerLockElement === canvas ? performance.now() : Infinity;
    document.body.classList.toggle('locked', document.pointerLockElement === canvas);
  });

  // joystick virtual
  const joyEl = document.getElementById('joy'), knob = document.getElementById('knob');
  let joyId = null;
  function joyMove(e) {
    const r = joyEl.getBoundingClientRect(), R = r.width / 2;
    let dx = e.clientX - (r.left + R), dy = e.clientY - (r.top + R);
    const l = Math.hypot(dx, dy); if (l > R) { dx *= R / l; dy *= R / l; }
    joy.x = dx / R; joy.y = dy / R; knob.style.transform = `translate(${dx}px, ${dy}px)`;
  }
  joyEl.addEventListener('pointerdown', e => { joyId = e.pointerId; joyEl.setPointerCapture(e.pointerId); joyMove(e); e.stopPropagation(); });
  joyEl.addEventListener('pointermove', e => { if (e.pointerId === joyId) joyMove(e); });
  const joyEnd = e => { if (e.pointerId !== joyId) return; joyId = null; joy.x = joy.y = 0; knob.style.transform = ''; };
  joyEl.addEventListener('pointerup', joyEnd); joyEl.addEventListener('pointercancel', joyEnd);

  /* ---------- minimapa ---------- */
  const mini = document.getElementById('minimap'), mctx = mini.getContext('2d');
  mini.height = Math.round(mini.width * HZ / HX);          // proporção do desenho
  const MW = mini.width, MH = mini.height, ms = MW / (HX * 2);
  const toM = (x, z) => [(x + HX) * ms, (z + HZ) * ms];
  const miniBg = cv(MW, MH, g => {
    g.fillStyle = '#e8e1d3'; g.fillRect(0, 0, MW, MH);
    g.fillStyle = 'rgba(156,85,42,0.28)';
    g.fillRect(0, 0, (HX - GXE) * ms, MH); g.fillRect(MW - (HX - GXE) * ms, 0, (HX - GXE) * ms, MH);
    g.fillRect(0, MH - (HZ - GZE) * ms, MW, (HZ - GZE) * ms);
    g.beginPath(); ellPts().forEach(([x, z], k) => g[k ? 'lineTo' : 'moveTo'](...toM(x, z))); g.lineTo(...toM(GXE, -HZ)); g.lineTo(...toM(-GXE, -HZ)); g.closePath(); g.fill();
    g.fillStyle = 'rgba(160,81,58,0.55)';
    g.fillRect(...toM(-1.4, -13.5), 2.8 * ms, 21.6 * ms);
    const polyW = (pts) => { g.beginPath(); pts.forEach(([x, z], k) => g[k ? 'lineTo' : 'moveTo'](...toM(x / KX, z / KZ))); g.closePath(); g.fill(); };
    polyW(STAGE_OUTLINE);
    g.strokeStyle = 'rgba(126,47,43,0.7)'; g.lineWidth = 1.5; g.beginPath(); BAR_PLAT.slice(0, -6).forEach(([x, z], k) => g[k ? 'lineTo' : 'moveTo'](...toM(x / KX, z / KZ)));
    [-1, 1].forEach(sg => { g.moveTo(...toM(sg * PI_X, LAT_Z0)); g.lineTo(...toM(sg * HX, LAT_Z0)); }); g.stroke();   // degrau nas laterais
    g.fillStyle = '#c9b89a'; FLIGHT_OUTLINES.forEach(polyW); polyW(LANDING_OUTLINE);
    CORNER_STAIRS.forEach(c => polyW([[c.x0, c.z0], [c.x1, c.z0], [c.x1, c.z1], [c.x0, c.z1]]));
    g.fillStyle = '#6f4326'; g.fillRect(...toM(-HX, MAIN_DOOR_Z - 1.1), 0.5 * ms, 2.2 * ms);
    g.fillStyle = '#2e5c8a'; g.fillRect(...toM(HX - 0.5, WC_DOOR_Z - 0.6), 0.5 * ms, 1.2 * ms);
    g.strokeStyle = '#7e2f2b'; g.lineWidth = 3; g.beginPath();
    const [bx, bz] = toM(0, BAR_CZ); g.arc(bx, bz, BAR_R * ms, Math.PI / 2 - BAR_A, Math.PI / 2 + BAR_A); g.stroke();
    g.fillStyle = '#c79a45'; colPos.forEach(([x, z]) => { const [a, b] = toM(x, z); g.beginPath(); g.arc(a, b, 2.2, 0, Math.PI * 2); g.fill(); });
    g.strokeStyle = 'rgba(40,30,20,0.5)'; g.lineWidth = 2; g.strokeRect(1, 1, MW - 2, MH - 2);
  });
  function drawMini() {
    mctx.drawImage(miniBg, 0, 0);
    if (hooks.drawMini) hooks.drawMini(mctx, (x, z) => toM(x / KX, z / KZ), ms * KX);
    const [px, pz] = toM(player.x / KX, player.z / KZ), a = -player.yaw - Math.PI / 2;
    mctx.fillStyle = 'rgba(213,170,86,0.28)';
    mctx.beginPath(); mctx.moveTo(px, pz); mctx.arc(px, pz, 34, a - 0.6, a + 0.6); mctx.closePath(); mctx.fill();
    mctx.fillStyle = player.feet > 2 ? '#d5aa56' : '#a4523a'; mctx.strokeStyle = '#fff'; mctx.lineWidth = 2;
    mctx.beginPath(); mctx.arc(px, pz, 5, 0, Math.PI * 2); mctx.fill(); mctx.stroke();
  }
  mini.addEventListener('click', e => {
    const r = mini.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width * HX * 2 - HX, z = (e.clientY - r.top) / r.height * HZ * 2 - HZ;
    const onUpper = player.feet > 2 && inGallery(x, z);
    const feet = onUpper ? GAL_Y : surfaceHeightD(x, z, 0.5);
    if (blocked(x * KX, z * KZ, feet)) return;
    flyTo({ x: x * KX, z: z * KZ, feet, yaw: player.yaw, pitch: player.pitch }, 0.9);
  });

  /* ---------- ciclo ---------- */
  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize); resize();
  const clock = new THREE.Clock(); let miniPose = '';
  function frame() {
    const dt = Math.min(0.05, clock.getDelta());
    if (mode === 'walk') { updateWalk(dt); applyCamera(dt); } else orbit.update();
    // a arrastar mesas, a sombra atualiza no máximo ~12 vezes por segundo
    if (shadowDirty && clock.elapsedTime - shadowAt > 0.08) { renderer.shadowMap.needsUpdate = true; shadowDirty = false; shadowAt = clock.elapsedTime; }
    renderer.render(scene, camera);
    const pose = player.x + ',' + player.z + ',' + player.yaw + ',' + (player.feet > 2);
    if (miniDirty || pose !== miniPose) { drawMini(); miniDirty = false; miniPose = pose; }
    requestAnimationFrame(frame);
  }
  applyCamera(0); frame();
  // o telemóvel pode retirar a memória gráfica ao separador (mudar de aplicação, muitos separadores abertos). O three.js volta a
  // enviar geometria e texturas; aqui refaz-se o que só existia na placa gráfica. Se não for reposta, pede-se para recarregar.
  const lostEl = document.getElementById('gl-lost'); let lostTimer = 0;
  canvas.addEventListener('webglcontextlost', () => { clearTimeout(lostTimer); lostTimer = setTimeout(() => { lostEl.hidden = false; document.getElementById('gl-reload').focus(); }, 4000); });
  canvas.addEventListener('webglcontextrestored', () => { clearTimeout(lostTimer); lostEl.hidden = true; captureEnv(); touch(true); });
  document.getElementById('gl-reload').addEventListener('click', () => location.reload());
  mini.addEventListener('contextrestored', () => touch(false));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) touch(true); });

  window.Salao = {
    flyTo, setMode, planView, setPlanY, PLACES, PHOTO_POSES, get mode() { return mode; }, coarse, player, _test: { keys, updateWalk },
    // tudo o que o planeador de mesas (planner.js) precisa da cena
    env: {
      THREE, scene, camera, canvas, orbit, renderer, hooks, std, mergeGeos, M, box, COL, chairWood, chairCushion, clothMat,
      shMat, shGeo, touch, plantGroup, HX, HZ, GX, GZ, GXE, GZE, ellPts, HALL_W, HALL_L, GAL_Y, colPos, BAR_CZ, BAR_R, BAR_A, BAR_HW, BALC_Z, PLATFORMS, BAR_PLAT, LAT_Z0, PI_X, WC_DOOR_Z, MAIN_DOOR_Z,
      STAGE_H, ST_ZC, ST_R, FL_R1, FL_R2, FL_A0, FL_A1, WALK_Z, LAND_Z, RECESS_HX, STAGE_OUTLINE, FLIGHT_OUTLINES, LANDING_OUTLINE,
      inStairs, surfaces, KX, KZ, AREA_M2, DX, PI_X, PB, CORNER_STAIRS, galleryGroup, realRails,
      inGalleryW: (x, z) => inGallery(x / KX, z / KZ), inStageW
    }
  };
})();

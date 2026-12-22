(function () {
  const S = window.Salao, body = document.body;
  if (S.coarse) body.classList.add('touch');
  const $ = id => document.getElementById(id);

  // ajuda de cada modo: [título, texto, controlos com rato/teclado, controlos com toque]
  const HELP = {
    walk: ['Andar pelo salão', 'Usa "Ir para" para saltar entre sítios.',
      [['Rato', 'Clica na cena e move para olhar'], ['W A S D', 'Andar (setas também)'], ['Shift', 'Correr'], ['Esc', 'Soltar o rato']],
      [['Arrastar', 'Olhar à volta'], ['Joystick', 'Andar'], ['Planta', 'Toca para saltar para um ponto']]],
    orbit: ['Ver a maquete', 'O salão visto de fora, sem teto.',
      [['Arrastar', 'Rodar a maquete'], ['Roda do rato', 'Aproximar e afastar'], ['Botão direito', 'Deslocar a vista']],
      [['Um dedo', 'Rodar a maquete'], ['Dois dedos', 'Aproximar e deslocar']]],
    plan: ['Planear um evento', 'Escolhe uma peça em "Adicionar" e põe-na no chão. Tudo fica guardado sozinho.',
      [['Clique', 'Selecionar uma peça'], ['Arrastar', 'Mover a peça ou, no chão, a vista'], ['Roda do rato', 'Aproximar e afastar'], ['Botão direito', 'Rodar a vista'],
        ['Shift + clique', 'Escolher várias peças'], ['R', 'Rodar a seleção'], ['Ctrl + D', 'Duplicar'], ['Delete', 'Apagar'], ['Ctrl + Z', 'Desfazer']],
      [['Tocar', 'Selecionar uma peça'], ['Arrastar', 'Mover a peça ou, no chão, a vista'], ['Dois dedos', 'Aproximar e rodar a vista'], ['Seleção', 'Escolher várias peças de uma vez']]]
  };
  function showKeys(m) {
    $('keys').textContent = '';
    HELP[m][S.coarse ? 3 : 2].forEach(([k, v]) => {
      const dt = document.createElement('dt'); dt.textContent = k;
      const dd = document.createElement('dd'); dd.textContent = v;
      $('keys').append(dt, dd);
    });
  }
  if (S.coarse) {
    $('pl-hint').textContent = 'Escolhe uma peça e toca no chão para a pôr. Podes pôr várias seguidas; toca em "Parar" para acabar.';
    $('view-desc').textContent = 'Arrasta o chão com um dedo para deslocar a vista. Com dois dedos, aproxima e roda.';
    document.querySelector('.mini-wrap figcaption').textContent = 'Toca na planta para ir lá';
  }
  const hint = $('hint');
  const walkHint = S.coarse ? 'Arrasta para olhar, usa o joystick para andar' : 'Clica na cena para olhar com o rato, anda com W A S D';
  hint.textContent = walkHint;

  let hintTimer = null;
  function flashHint() { hint.classList.remove('quiet'); clearTimeout(hintTimer); hintTimer = setTimeout(() => hint.classList.add('quiet'), 7000); }
  $('enter').addEventListener('click', () => {
    $('intro').hidden = true; flashHint();
    const c = $('scene'); c.focus();
    if (S.mode === 'walk' && !S.coarse && c.requestPointerLock) { const r = c.requestPointerLock(); if (r && r.catch) r.catch(() => {}); }
  });
  $('enter-plan').addEventListener('click', () => { $('intro').hidden = true; $('m-plan').click(); });
  $('help').addEventListener('click', () => {
    $('keys').hidden = false; $('enter-plan').hidden = true;
    const [title, text] = HELP[S.mode];
    $('intro-title').textContent = title; $('intro-text').textContent = text; $('enter').textContent = 'Continuar'; showKeys(S.mode);
    $('intro').hidden = false; $('enter').focus();
    if (document.pointerLockElement) document.exitPointerLock();
  });
  window.addEventListener('keydown', e => {                // Esc fecha a ajuda sem parar o que se estava a fazer no plano
    if (e.code === 'Escape' && !$('intro').hidden) { e.stopImmediatePropagation(); $('intro').hidden = true; $('help').focus(); }
  }, true);

  // modos
  const setPressed = (els, active) => els.forEach(b => b.setAttribute('aria-pressed', String(b === active)));
  const modeBtns = { walk: $('m-walk'), orbit: $('m-orbit'), plan: $('m-plan') };
  $('m-walk').addEventListener('click', () => S.setMode('walk'));
  $('m-orbit').addEventListener('click', () => { closeCompare(); S.setMode('orbit'); });
  $('m-plan').addEventListener('click', () => { closeCompare(); S.setMode('plan'); });
  document.addEventListener('salao:mode', e => {
    setPressed(Object.values(modeBtns), modeBtns[e.detail]);
    body.classList.toggle('orbit', e.detail !== 'walk');
    body.classList.toggle('plan', e.detail === 'plan');
    hint.textContent = e.detail === 'orbit' ? (S.coarse ? 'Arrasta para rodar, pinça para aproximar' : 'Arrasta para rodar, usa a roda do rato para aproximar') : walkHint; flashHint();
  });

  // "Ir para" e "Fotos reais" saem do planeamento: guarda a vista da planta e oferece o regresso
  let planCam = null;
  const setReturn = on => { $('back-plan').hidden = !on; body.classList.toggle('can-return', on); };
  function visit(pose) {
    const { camera, orbit } = S.env, saved = S.mode === 'plan' && { p: camera.position.clone(), t: orbit.target.clone() };
    S.flyTo(pose);
    if (saved) { planCam = saved; setReturn(true); }
  }
  $('sel-view').addEventListener('click', () => {
    const v = window.SalaoPlanner.seatPose(); if (!v) return;
    visit(v.pose); $('back-plan').focus();
    hint.textContent = `Vista da mesa ${v.n}, de frente para o palco. ${S.coarse ? 'Arrasta' : 'Clica e move o rato'} para olhar à volta`; flashHint();
  });
  $('back-plan').addEventListener('click', () => {
    const { camera, orbit } = S.env, c = planCam;
    closeCompare(); S.setMode('plan'); S.player.lift = 0;       // quem estava sentado volta a ficar de pé
    camera.position.copy(c.p); orbit.target.copy(c.t); orbit.update();
    $('m-plan').focus();
  });
  document.addEventListener('salao:mode', e => { if (e.detail !== 'walk') setReturn(false); });

  // menus da barra de baixo: abrem para cima, um de cada vez; fecham ao escolher, ao clicar fora ou com Esc
  const menus = [['places-btn', 'places-pop'], ['photos-btn', 'photos-pop']];
  function closeMenus(except) {
    menus.forEach(([b, p]) => { if (b === except) return; $(b).setAttribute('aria-expanded', 'false'); $(p).hidden = true; });
  }
  function toggleMenu(btnId, popId) {
    const open = $(popId).hidden;
    closeMenus(btnId);
    $(btnId).setAttribute('aria-expanded', String(open)); $(popId).hidden = !open;
    if (!open) return;
    hint.classList.add('quiet');                     // a dica do fundo não fica por cima da lista
    // mantém a lista dentro do ecrã (em ecrãs estreitos o botão pode estar perto de uma margem)
    const pop = $(popId); pop.style.left = '0px';
    const r = pop.getBoundingClientRect(), m = 10;
    if (r.right > innerWidth - m) pop.style.left = (innerWidth - m - r.right) + 'px';
    else if (r.left < m) pop.style.left = (m - r.left) + 'px';
    const first = pop.querySelector('button'); if (first) first.focus({ preventScroll: true });
  }
  menus.forEach(([b, p]) => $(b).addEventListener('click', () => toggleMenu(b, p)));
  document.addEventListener('pointerdown', e => { if (!e.target.closest('.menu')) closeMenus(); });
  window.addEventListener('keydown', e => {
    if (e.code !== 'Escape') return;
    const open = menus.find(([, p]) => !$(p).hidden);
    if (open) { closeMenus(); $(open[0]).focus(); }
  });

  // locais
  const places = [['entrada', 'Entrada'], ['pista', 'Pista'], ['galeria', 'Galeria'], ['bar', 'Bar'], ['palco', 'Palco'], ['escadaria', 'Escadaria']];
  const placeBtns = [], photoBtns = [];
  places.forEach(([key, label]) => {
    const b = document.createElement('button'); b.textContent = label; b.setAttribute('aria-pressed', 'false');
    b.addEventListener('click', () => { closeCompare(); closeMenus(); visit(S.PLACES[key]); setPressed(placeBtns.concat(photoBtns), b); });
    placeBtns.push(b); $('places').append(b);
  });

  // fotos reais
  let activePhoto = -1;
  function closeCompare() { body.classList.remove('comparing'); $('compare').hidden = true; $('compare-bar').hidden = true; activePhoto = -1; setPressed(photoBtns, null); $('photos-btn').classList.remove('active'); }
  window.PHOTO_SRC.forEach((src, i) => {
    const b = document.createElement('button'); b.className = 'thumb'; b.setAttribute('aria-pressed', 'false');
    b.setAttribute('aria-label', 'Ir para o ponto da foto ' + (i + 1) + ' e comparar');
    const img = document.createElement('img'); img.src = src; img.alt = '';
    const n = document.createElement('span'); n.textContent = i + 1;
    if (i === 3 || i === 4) b.setAttribute('aria-label', 'Ir para o ponto da imagem ' + (i - 2) + ' do vídeo e comparar');
    b.append(img, n);
    b.addEventListener('click', () => {
      closeMenus();
      if (activePhoto === i) { closeCompare(); return; }
      activePhoto = i; setPressed(placeBtns.concat(photoBtns), b); $('photos-btn').classList.add('active');
      if (document.pointerLockElement) document.exitPointerLock();
      visit(S.PHOTO_POSES[i]);
      $('compare-img').src = src; $('compare-label').textContent = (i === 3 || i === 4 ? 'Vídeo, imagem ' + (i - 2) : 'Foto ' + (i + 1)) + ' de ' + window.PHOTO_SRC.length;
      body.classList.add('comparing'); $('compare').hidden = false; $('compare-bar').hidden = false; applyOp();
    });
    photoBtns.push(b); $('photos').append(b);
  });
  const applyOp = () => { $('compare-img').style.opacity = $('compare-op').value / 100; };
  $('compare-op').addEventListener('input', applyOp);
  $('compare-close').addEventListener('click', closeCompare);
  window.addEventListener('keydown', e => {
    if (e.code === 'Escape') closeCompare();
    if (['KeyW','KeyA','KeyS','KeyD'].includes(e.code)) setPressed(placeBtns, null);
  });
})();

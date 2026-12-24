(function () {
  const DATA = window.ZUESTE_DATA;
  const engine = new window.ZuesteHymnEngine(DATA.himno.duracionSegundos);

  const state = {
    view: 'inicio',
    constVersion: '28',
    constCat: 'todos',
    constQuery: '',
    annFilter: 'todos',
    annQuery: '',
    activeDoc: null,
    docMode: 'pergamino',
    announcements: loadJSON('zueste_announcements_v1', DATA.anunciosIniciales || []),
    pesoMovements: loadJSON('zueste_peso_v1', []),
    crimes: loadJSON('zueste_crimes_v1', [])
  };

  function loadJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveJSON(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch {
      // Ignore quota issues
    }
  }

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function fmtTime(sec) {
    const s = Math.max(0, Math.floor(sec || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${r.toString().padStart(2, '0')}`;
  }

  function fmtMoney(n) {
    return Number(n || 0).toLocaleString('es-CO');
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2800);
  }

  /* ---------- Navegación ---------- */
  function navigate(viewId) {
    if (!document.getElementById(`view-${viewId}`)) return;
    state.view = viewId;
    document.querySelectorAll('.view-panel').forEach((panel) => {
      panel.classList.toggle('active', panel.id === `view-${viewId}`);
    });
    document.querySelectorAll('.nav-tab').forEach((tab) => {
      tab.classList.toggle('active', tab.dataset.nav === viewId);
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  document.querySelectorAll('[data-nav]').forEach((el) => {
    el.addEventListener('click', () => navigate(el.dataset.nav));
  });

  /* ---------- Gobierno ---------- */
  const GOV_ICONS = {
    crown: '♛',
    shield: '🛡',
    sword: '⚔',
    scroll: '📜',
    scale: '⚖',
    gavel: '🔨'
  };

  function renderGobierno() {
    const grid = document.getElementById('gov-grid');
    grid.innerHTML = DATA.gobierno.map((m, idx) => `
      <article class="gov-card ${idx === 0 ? 'is-president' : ''}">
        <div class="gov-icon-seal" aria-hidden="true">${GOV_ICONS[m.icono] || '★'}</div>
        <div>
          <div class="gov-rank">${esc(m.rango)} · ${esc(m.organo)}</div>
          <h3 class="gov-name">${esc(m.nombre)}</h3>
          <div class="gov-role">${esc(m.cargo)}</div>
          <p class="gov-desc">${esc(m.descripcion)}</p>
          <div class="gov-meta">Firma oficial: ${esc(m.firma)}</div>
        </div>
      </article>
    `).join('');
  }

  /* ---------- Constitución ---------- */
  function renderConstitutionHeader() {
    document.getElementById('const-title').textContent = DATA.constitucion.titulo;
    document.getElementById('const-motto').textContent = DATA.constitucion.lema;
    document.getElementById('const-preamble').textContent = DATA.constitucion.preambulo;
    document.getElementById('const-vigencia').textContent = DATA.constitucion.tituloII;
    document.getElementById('const-signatures').innerHTML = DATA.constitucion.firmas.map((s) => `
      <div class="sig-item">
        <div class="sig-line">${esc(s.nombre)}</div>
        <div class="sig-role">${esc(s.cargo)}</div>
      </div>
    `).join('');
  }

  function getFilteredArticles() {
    const q = state.constQuery.trim().toLowerCase();
    return DATA.constitucion.articulos.filter((a) => {
      if (state.constVersion === '26' && a.esReforma) return false;
      if (state.constCat !== 'todos' && !a.categorias.includes(state.constCat)) return false;
      if (q) {
        const hay = `${a.etiqueta} ${a.titulo} ${a.texto} ${a.condena}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function renderArticles() {
    const items = getFilteredArticles();
    const total = state.constVersion === '26' ? 26 : 28;
    document.getElementById('articles-count').textContent =
      `Mostrando ${items.length} de ${total} disposiciones constitucionales.`;

    const list = document.getElementById('articles-list');
    if (items.length === 0) {
      list.innerHTML = `<div class="ledger-empty" style="grid-column: 1 / -1;">No se encontraron artículos que coincidan con la búsqueda o filtro seleccionado.</div>`;
      return;
    }

    list.innerHTML = items.map((a) => `
      <article class="article-card ${a.esReforma ? 'is-reforma' : ''}">
        <div class="article-top">
          <span class="article-num">${esc(a.etiqueta)}</span>
          ${a.esReforma ? '<span class="article-badge" style="color: var(--crimson-600);">Constituyente</span>' : ''}
        </div>
        <h4 class="article-title">${esc(a.titulo)}</h4>
        <p class="article-body">${esc(a.texto)}</p>
        <div class="article-penalty">
          <strong>Condena por incumplimiento</strong>
          ${esc(a.condena)}
        </div>
      </article>
    `).join('');
  }

  document.getElementById('article-search').addEventListener('input', (e) => {
    state.constQuery = e.target.value;
    renderArticles();
  });

  document.querySelectorAll('[data-version]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.constVersion = btn.dataset.version;
      document.querySelectorAll('[data-version]').forEach((b) =>
        b.classList.toggle('active', b === btn)
      );
      if (state.constVersion === '26' && state.constCat === 'reforma') {
        state.constCat = 'todos';
        document.querySelectorAll('[data-cat]').forEach((p) =>
          p.classList.toggle('active', p.dataset.cat === 'todos')
        );
      }
      renderArticles();
    });
  });

  document.querySelectorAll('[data-cat]').forEach((pill) => {
    pill.addEventListener('click', () => {
      state.constCat = pill.dataset.cat;
      document.querySelectorAll('[data-cat]').forEach((p) =>
        p.classList.toggle('active', p === pill)
      );
      if (state.constCat === 'reforma' && state.constVersion === '26') {
        state.constVersion = '28';
        document.querySelectorAll('[data-version]').forEach((b) =>
          b.classList.toggle('active', b.dataset.version === '28')
        );
      }
      renderArticles();
    });
  });

  /* ---------- Documentos y Decretos ---------- */
  function renderDocs() {
    const grid = document.getElementById('docs-grid');
    grid.innerHTML = DATA.documentos.map((d) => `
      <article class="doc-card ${d.urgencia === 'alta' ? 'is-urgent' : ''}">
        <div class="doc-code-row">
          <span class="doc-code">${esc(d.codigo)}</span>
          ${d.esNuevo ? '<span class="doc-new-tag">Nuevo Decreto</span>' : ''}
        </div>
        <div class="doc-entity">${esc(d.entidad)}</div>
        <p class="doc-label ${d.urgencia === 'alta' ? 'is-urgent' : ''}">${esc(d.etiqueta)}</p>
        <h3 class="doc-title">${esc(d.titulo)}</h3>
        <p class="doc-summary">${esc(d.resumen)}</p>
        <div class="doc-date">${esc(d.fecha)}</div>
        <div class="doc-actions">
          <button type="button" class="btn btn-navy" data-open-doc="${esc(d.id)}" style="flex: 1; padding: 0.55rem 0.9rem; font-size: 0.82rem;">Abrir pergamino</button>
        </div>
      </article>
    `).join('');

    grid.querySelectorAll('[data-open-doc]').forEach((btn) => {
      btn.addEventListener('click', () => openDocModal(btn.dataset.openDoc));
    });
  }

  function openDocModal(docId) {
    const doc = DATA.documentos.find((d) => d.id === docId);
    if (!doc) return;
    state.activeDoc = doc;
    state.docMode = 'pergamino';

    const switchWrap = document.getElementById('doc-version-switch');
    switchWrap.hidden = !doc.versionExtensa;
    switchWrap.querySelectorAll('[data-doc-mode]').forEach((b) =>
      b.classList.toggle('active', b.dataset.docMode === 'pergamino')
    );

    renderModalContent();
    document.getElementById('doc-modal').classList.add('open');
  }

  function renderModalContent() {
    const d = state.activeDoc;
    if (!d) return;

    document.getElementById('modal-doc-entity').textContent = d.entidad;
    const titleEl = document.getElementById('modal-doc-title');
    titleEl.textContent = d.etiqueta;
    titleEl.classList.toggle('is-urgent', d.urgencia === 'alta');

    document.getElementById('modal-doc-date').textContent = d.fecha;
    document.getElementById('modal-doc-meta').innerHTML = `
      <div><strong>Para:</strong> ${esc(d.para)}</div>
      <div><strong>De:</strong> ${esc(d.de)}</div>
      <div><strong>Código de archivo:</strong> ${esc(d.codigo)}</div>
    `;

    const bodyEl = document.getElementById('modal-doc-body');
    if (state.docMode === 'extensa' && d.versionExtensa) {
      bodyEl.innerHTML = d.versionExtensa.map((sec) => `
        <h4>${esc(sec.subtitulo)}</h4>
        <p>${esc(sec.cuerpo)}</p>
      `).join('');
    } else {
      bodyEl.innerHTML = d.textoPergamino.map((p) => `<p>${esc(p)}</p>`).join('');
    }

    document.getElementById('modal-doc-sig-name').textContent = d.firmaNombre;
    document.getElementById('modal-doc-sig-cargo').textContent = d.firmaCargo;
    document.getElementById('modal-doc-cc').textContent = `C.C.: ${d.cc}`;
  }

  function closeDocModal() {
    document.getElementById('doc-modal').classList.remove('open');
  }

  document.querySelectorAll('[data-doc-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.docMode = btn.dataset.docMode;
      document.querySelectorAll('[data-doc-mode]').forEach((b) =>
        b.classList.toggle('active', b === btn)
      );
      renderModalContent();
    });
  });

  document.getElementById('modal-close-btn').addEventListener('click', closeDocModal);
  document.getElementById('modal-print-btn').addEventListener('click', () => window.print());
  document.getElementById('doc-modal').addEventListener('click', (e) => {
    if (e.target.id === 'doc-modal') closeDocModal();
  });

  document.getElementById('open-war-declaration-btn').addEventListener('click', () => openDocModal('declaracion-guerra'));
  document.getElementById('open-hymn-decree-btn').addEventListener('click', () => openDocModal('decreto-himno-guerra'));

  /* ---------- Himno y Reproductor ---------- */
  function renderHymnSection() {
    document.getElementById('hymn-mood').textContent = DATA.himno.ambiente;
    document.getElementById('hymn-use').textContent = DATA.himno.uso;
    document.getElementById('hymn-inst').textContent = DATA.himno.instrumentacion;

    const wrap = document.getElementById('lyrics-sections');
    wrap.innerHTML = DATA.himno.secciones.map((s) => `
      <article class="lyric-section" data-start="${s.inicio}" data-sec-id="${esc(s.id)}">
        <div class="lyric-head">
          <span class="lyric-code">${esc(s.codigo)} · ${esc(s.nombre)}</span>
          <span class="lyric-time">${esc(s.rango)}</span>
        </div>
        <p class="lyric-lines">${s.letra.map(esc).join('<br />')}</p>
      </article>
    `).join('');

    wrap.querySelectorAll('.lyric-section').forEach((card) => {
      card.addEventListener('click', () => {
        engine.seek(Number(card.dataset.start));
        if (!engine.isPlaying) engine.play();
      });
    });
  }

  function updatePlayerUI(s) {
    const playIcon = s.isPlaying ? '⏸' : '▶';
    document.getElementById('p-play').textContent = playIcon;
    document.getElementById('hymn-big-play').textContent = s.isPlaying ? 'Pausar Himno' : 'Reproducir Himno';
    document.getElementById('p-loop').classList.toggle('active', s.loop);
    document.getElementById('p-mute').innerHTML = (s.isMuted || s.volume === 0)
      ? '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5L6 9H2v6h4l5 4V5z"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>'
      : '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5L6 9H2v6h4l5 4V5z"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>';
    document.getElementById('p-volume').value = s.isMuted ? 0 : s.volume;

    const seekEl = document.getElementById('p-seek');
    seekEl.max = s.duration || 160;
    seekEl.value = s.currentTime;
    document.getElementById('p-time-cur').textContent = fmtTime(s.currentTime);
    document.getElementById('p-time-dur').textContent = fmtTime(s.duration || 160);

    const isFile = s.mode === 'file';
    document.getElementById('player-sub-label').textContent = isFile
      ? `Archivo oficial · ${s.fileName}`
      : 'Himno de Guerra · Respaldo 60 BPM';
    document.getElementById('audio-source-label').textContent = isFile
      ? `Archivo oficial cargado (${s.fileName})`
      : 'Síntesis ceremonial (temporal)';
    document.getElementById('audio-source-desc').textContent = isFile
      ? 'Tu archivo oficial está guardado localmente en este dispositivo y sonará en todas las secciones de la app.'
      : 'Mientras exportas el archivo original de Lyria 3, puedes reproducir aquí la marcha fúnebre instrumental de respaldo a 60 BPM. Cuando tengas tu .mp3 o .wav, cárgalo aquí y quedará guardado en tu dispositivo.';
    document.getElementById('audio-clear-btn').hidden = !isFile;

    // Resaltar estrofa activa
    const secIdx = DATA.himno.secciones.findIndex((sec, i) => {
      const next = DATA.himno.secciones[i + 1];
      return s.currentTime >= sec.inicio && (!next || s.currentTime < next.inicio);
    });
    document.querySelectorAll('.lyric-section').forEach((card, i) => {
      card.classList.toggle('active', s.isPlaying && i === secIdx);
    });
  }

  engine.on('timeupdate', updatePlayerUI);
  engine.on('statechange', updatePlayerUI);
  engine.on('modechange', updatePlayerUI);

  document.getElementById('p-play').addEventListener('click', () => engine.toggle());
  document.getElementById('hymn-big-play').addEventListener('click', () => engine.toggle());
  document.getElementById('hero-play-btn').addEventListener('click', () => {
    navigate('himno');
    if (!engine.isPlaying) engine.play();
  });
  document.getElementById('banner-play-hymn').addEventListener('click', () => {
    navigate('himno');
    if (!engine.isPlaying) engine.play();
  });

  document.getElementById('p-prev').addEventListener('click', () => {
    const t = engine.currentTime;
    const target = Math.max(0, Math.floor((t - 2) / 32) * 32);
    engine.seek(target);
  });
  document.getElementById('p-next').addEventListener('click', () => {
    const t = engine.currentTime;
    const target = Math.min(engine.totalDuration - 1, (Math.floor(t / 32) + 1) * 32);
    engine.seek(target);
  });
  document.getElementById('p-loop').addEventListener('click', () => engine.toggleLoop());
  document.getElementById('p-mute').addEventListener('click', () => engine.toggleMute());
  document.getElementById('p-seek').addEventListener('input', (e) => engine.seek(e.target.value));
  document.getElementById('p-volume').addEventListener('input', (e) => engine.setVolume(e.target.value));

  document.getElementById('audio-file-input').addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (file) {
      engine.loadFile(file);
      showToast(`Audio oficial cargado: ${file.name}`);
    }
    e.target.value = '';
  });

  document.getElementById('audio-clear-btn').addEventListener('click', () => {
    engine.clearSavedFile();
    showToast('Volviendo a síntesis ceremonial de respaldo.');
  });

  /* ---------- Herramientas: Peso Suestiano ---------- */
  function renderPesoRates() {
    document.getElementById('peso-rates').innerHTML = DATA.tarifasPesoSuestiano.map((r) => `
      <div class="rate-item">
        <div>
          <strong>${esc(r.titulo)}</strong>
          <span>${esc(r.descripcion)}</span>
        </div>
        <div class="rate-price">$S ${fmtMoney(r.valor)}</div>
      </div>
    `).join('');
  }

  function renderPesoLedger() {
    const balances = {};
    state.pesoMovements.forEach((m) => {
      const k = m.ciudadano.trim();
      if (!balances[k]) balances[k] = 0;
      balances[k] += m.tipo === 'ingreso' ? m.monto : -m.monto;
    });

    const balEl = document.getElementById('peso-balances');
    const entries = Object.entries(balances);
    balEl.innerHTML = entries.map(([name, val]) => `
      <span class="wallet-chip">${esc(name)}: <strong>$S ${fmtMoney(val)}</strong></span>
    `).join('');

    const listEl = document.getElementById('peso-ledger');
    if (state.pesoMovements.length === 0) {
      listEl.innerHTML = `<div class="ledger-empty">Aún no hay movimientos registrados en el Banco del Peso Suestiano.</div>`;
      return;
    }

    listEl.innerHTML = state.pesoMovements.map((m) => `
      <div class="ledger-item">
        <div>
          <strong>${esc(m.ciudadano)}</strong> · <span style="color:${m.tipo === 'ingreso' ? '#1c6b3d' : 'var(--crimson-600)'}; font-weight:700;">${m.tipo === 'ingreso' ? '+' : '−'}$S ${fmtMoney(m.monto)}</span>
          <div class="ledger-meta">${esc(m.concepto)} · ${esc(m.fecha)}</div>
        </div>
        <div class="ledger-actions">
          <button type="button" class="mini-btn danger" data-del-peso="${esc(m.id)}" title="Eliminar">✕</button>
        </div>
      </div>
    `).join('');

    listEl.querySelectorAll('[data-del-peso]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.pesoMovements = state.pesoMovements.filter((x) => x.id !== btn.dataset.delPeso);
        saveJSON('zueste_peso_v1', state.pesoMovements);
        renderPesoLedger();
      });
    });
  }

  document.getElementById('peso-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const ciudadano = document.getElementById('peso-citizen').value.trim();
    const tipo = document.getElementById('peso-type').value;
    const monto = Number(document.getElementById('peso-amount').value);
    const concepto = document.getElementById('peso-concept').value.trim();
    if (!ciudadano || !monto || !concepto) return;

    state.pesoMovements.unshift({
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      ciudadano,
      tipo,
      monto,
      concepto,
      fecha: new Date().toLocaleDateString('es-CO')
    });
    saveJSON('zueste_peso_v1', state.pesoMovements);
    e.target.reset();
    document.getElementById('peso-amount').value = '2000';
    renderPesoLedger();
    showToast('Movimiento registrado en el Banco de Zueste.');
  });

  /* ---------- Herramientas: Libro de Delitos ---------- */
  function initCrimeForm() {
    const sel = document.getElementById('crime-article');
    sel.innerHTML = DATA.constitucion.articulos.map((a) =>
      `<option value="${a.num}">${esc(a.etiqueta)} — ${esc(a.titulo)}</option>`
    ).join('');

    const updatePreview = () => {
      const num = Number(sel.value);
      const art = DATA.constitucion.articulos.find((a) => a.num === num);
      document.getElementById('crime-preview-text').textContent = art ? art.condena : '';
    };
    sel.addEventListener('change', updatePreview);
    updatePreview();
  }

  function renderCrimeLedger() {
    const listEl = document.getElementById('crime-ledger');
    if (state.crimes.length === 0) {
      listEl.innerHTML = `<div class="ledger-empty">Sin delitos registrados por ahora. ¡Mantengan el orden!</div>`;
      return;
    }

    listEl.innerHTML = state.crimes.map((c) => `
      <div class="ledger-item ${c.cumplido ? 'is-done' : ''}">
        <div>
          <strong>${esc(c.ciudadano)}</strong> · ${esc(c.etiqueta)}
          <div class="ledger-meta">${esc(c.titulo)}${c.nota ? ` — «${esc(c.nota)}»` : ''}</div>
          <div class="ledger-meta" style="color: var(--crimson-700);"><strong>Condena:</strong> ${esc(c.condena)} (${esc(c.fecha)})</div>
        </div>
        <div class="ledger-actions">
          <button type="button" class="mini-btn" data-toggle-crime="${esc(c.id)}">${c.cumplido ? 'Reabrir' : 'Cumplido'}</button>
          <button type="button" class="mini-btn danger" data-del-crime="${esc(c.id)}" title="Eliminar">✕</button>
        </div>
      </div>
    `).join('');

    listEl.querySelectorAll('[data-toggle-crime]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.crimes = state.crimes.map((x) =>
          x.id === btn.dataset.toggleCrime ? { ...x, cumplido: !x.cumplido } : x
        );
        saveJSON('zueste_crimes_v1', state.crimes);
        renderCrimeLedger();
      });
    });

    listEl.querySelectorAll('[data-del-crime]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.crimes = state.crimes.filter((x) => x.id !== btn.dataset.delCrime);
        saveJSON('zueste_crimes_v1', state.crimes);
        renderCrimeLedger();
      });
    });
  }

  document.getElementById('crime-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const ciudadano = document.getElementById('crime-citizen').value.trim();
    const artNum = Number(document.getElementById('crime-article').value);
    const nota = document.getElementById('crime-note').value.trim();
    const art = DATA.constitucion.articulos.find((a) => a.num === artNum);
    if (!ciudadano || !art) return;

    state.crimes.unshift({
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      ciudadano,
      etiqueta: art.etiqueta,
      titulo: art.titulo,
      condena: art.condena,
      nota,
      cumplido: false,
      fecha: new Date().toLocaleDateString('es-CO')
    });
    saveJSON('zueste_crimes_v1', state.crimes);
    e.target.reset();
    initCrimeForm();
    renderCrimeLedger();
    showToast(`Delito impuesto a ${ciudadano}.`);
  });

  /* ---------- Anuncios Oficiales ---------- */
  function saveAnnouncements() {
    saveJSON('zueste_announcements_v1', state.announcements);
  }

  function sortedAnnouncements() {
    return [...state.announcements].sort((a, b) => {
      if (!!b.fijado !== !!a.fijado) return b.fijado ? 1 : -1;
      return (b.creadoEn || 0) - (a.creadoEn || 0);
    });
  }

  function openAnnouncementAsSheet(ann) {
    const [nombre, ...cargoParts] = (ann.autor || 'Gobierno Nacional de Zueste').split('—').map((s) => s.trim());
    state.activeDoc = {
      id: ann.id,
      codigo: `ANU-${(ann.id || '000').slice(-4).toUpperCase()}`,
      urgencia: ann.prioridad === 'urgente' ? 'alta' : 'normal',
      etiqueta: ann.tipo.toUpperCase(),
      entidad: 'REPÚBLICA DE ZUESTE · ANUNCIO OFICIAL',
      titulo: ann.titulo,
      fecha: ann.fecha || new Date(ann.creadoEn || Date.now()).toLocaleDateString('es-CO'),
      de: ann.autor,
      para: 'Ciudadanía, Ministros y Autoridades de la República de Zueste.',
      textoPergamino: [ann.titulo, ...String(ann.cuerpo || '').split('\n').filter(Boolean)],
      versionExtensa: null,
      firmaNombre: nombre || 'Gobierno Nacional',
      firmaCargo: cargoParts.join(' — ') || 'REPÚBLICA DE ZUESTE',
      cc: 'Presidencia de la República · Secretaría Presidencial · Tablero Oficial de Zueste'
    };
    state.docMode = 'pergamino';
    document.getElementById('doc-version-switch').hidden = true;
    renderModalContent();
    document.getElementById('doc-modal').classList.add('open');
  }

  function renderAnnCard(a, compact) {
    const isUrgent = a.prioridad === 'urgente';
    return `
      <article class="ann-card ${isUrgent ? 'is-urgent' : ''} ${a.fijado ? 'is-pinned' : ''}">
        <div class="ann-top">
          <div class="ann-badges">
            ${a.fijado ? '<span class="ann-badge is-pinned">Fijado</span>' : ''}
            ${isUrgent ? '<span class="ann-badge is-urgent">Urgente</span>' : ''}
            <span class="ann-badge">${esc(a.tipo)}</span>
          </div>
          <span class="ann-date">${esc(a.fecha || '')}</span>
        </div>
        <h4 class="ann-title">${esc(a.titulo)}</h4>
        <p class="ann-body">${esc(compact && a.cuerpo.length > 220 ? a.cuerpo.slice(0, 220) + '…' : a.cuerpo)}</p>
        <div class="ann-footer">
          <span class="ann-author">— ${esc(a.autor)}</span>
          <div class="ann-actions">
            <button type="button" class="mini-btn" data-ann-view="${esc(a.id)}">Ver pergamino</button>
            ${compact ? '' : `
              <button type="button" class="mini-btn" data-ann-pin="${esc(a.id)}">${a.fijado ? 'Desfijar' : 'Fijar'}</button>
              <button type="button" class="mini-btn" data-ann-edit="${esc(a.id)}">Editar</button>
              <button type="button" class="mini-btn danger" data-ann-del="${esc(a.id)}">Eliminar</button>
            `}
          </div>
        </div>
      </article>
    `;
  }

  function bindAnnCardActions(container) {
    container.querySelectorAll('[data-ann-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ann = state.announcements.find((x) => x.id === btn.dataset.annView);
        if (ann) openAnnouncementAsSheet(ann);
      });
    });

    container.querySelectorAll('[data-ann-pin]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.announcements = state.announcements.map((x) =>
          x.id === btn.dataset.annPin ? { ...x, fijado: !x.fijado } : x
        );
        saveAnnouncements();
        renderAnnouncements();
      });
    });

    container.querySelectorAll('[data-ann-edit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ann = state.announcements.find((x) => x.id === btn.dataset.annEdit);
        if (!ann) return;
        document.getElementById('ann-edit-id').value = ann.id;
        document.getElementById('ann-title').value = ann.titulo;
        document.getElementById('ann-type').value = ann.tipo;
        document.getElementById('ann-priority').value = ann.prioridad;
        const authorSel = document.getElementById('ann-author');
        if (![...authorSel.options].some((o) => o.value === ann.autor)) {
          const opt = document.createElement('option');
          opt.value = ann.autor;
          opt.textContent = ann.autor;
          authorSel.appendChild(opt);
        }
        authorSel.value = ann.autor;
        document.getElementById('ann-body').value = ann.cuerpo;
        document.getElementById('ann-date').value = ann.fecha || '';
        document.getElementById('ann-pinned').checked = !!ann.fijado;
        document.getElementById('ann-form-heading').textContent = 'Editar Anuncio Oficial';
        document.getElementById('ann-submit-btn').textContent = 'Guardar cambios';
        document.getElementById('ann-cancel-edit').hidden = false;
        document.getElementById('ann-title').focus();
      });
    });

    container.querySelectorAll('[data-ann-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.announcements = state.announcements.filter((x) => x.id !== btn.dataset.annDel);
        saveAnnouncements();
        renderAnnouncements();
        showToast('Anuncio eliminado del tablero oficial.');
      });
    });
  }

  function resetAnnForm() {
    document.getElementById('ann-form').reset();
    document.getElementById('ann-edit-id').value = '';
    document.getElementById('ann-form-heading').textContent = 'Publicar Nuevo Anuncio';
    document.getElementById('ann-submit-btn').textContent = 'Publicar anuncio oficial';
    document.getElementById('ann-cancel-edit').hidden = true;
  }

  function renderAnnouncements() {
    const sorted = sortedAnnouncements();
    const metricEl = document.getElementById('metric-announcements');
    if (metricEl) metricEl.textContent = String(sorted.length);

    // Vista compacta en Inicio (máximo 3 fijados / recientes)
    const homePrev = document.getElementById('home-announcements-preview');
    if (homePrev) {
      const top = sorted.slice(0, 3);
      homePrev.innerHTML = top.length
        ? top.map((a) => renderAnnCard(a, true)).join('')
        : `<div class="ledger-empty" style="grid-column: 1 / -1;">Aún no hay anuncios publicados. Entra a Anuncios para publicar el primero.</div>`;
      bindAnnCardActions(homePrev);
    }

    // Tablero completo con búsqueda y filtros
    const q = state.annQuery.trim().toLowerCase();
    const filtered = sorted.filter((a) => {
      if (state.annFilter === 'urgente' && a.prioridad !== 'urgente') return false;
      if (state.annFilter !== 'todos' && state.annFilter !== 'urgente' && a.tipo !== state.annFilter) return false;
      if (q) {
        const hay = `${a.titulo} ${a.cuerpo} ${a.autor} ${a.tipo} ${a.fecha || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    document.getElementById('ann-count').textContent =
      `Mostrando ${filtered.length} de ${sorted.length} anuncios oficiales.`;

    const listEl = document.getElementById('announcements-list');
    if (!filtered.length) {
      listEl.innerHTML = `<div class="ledger-empty">No hay anuncios que coincidan con tu búsqueda o filtro.</div>`;
      return;
    }

    listEl.innerHTML = filtered.map((a) => renderAnnCard(a, false)).join('');
    bindAnnCardActions(listEl);
  }

  document.getElementById('ann-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const editId = document.getElementById('ann-edit-id').value;
    const titulo = document.getElementById('ann-title').value.trim();
    const tipo = document.getElementById('ann-type').value;
    const prioridad = document.getElementById('ann-priority').value;
    const autor = document.getElementById('ann-author').value;
    const cuerpo = document.getElementById('ann-body').value.trim();
    const fechaInput = document.getElementById('ann-date').value.trim();
    const fijado = document.getElementById('ann-pinned').checked;
    if (!titulo || !cuerpo) return;

    const fecha = fechaInput || new Date().toLocaleDateString('es-CO', {
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    });

    if (editId) {
      state.announcements = state.announcements.map((x) =>
        x.id === editId ? { ...x, titulo, tipo, prioridad, autor, cuerpo, fecha, fijado } : x
      );
      showToast('Anuncio oficial actualizado.');
    } else {
      state.announcements.unshift({
        id: 'ann-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
        titulo,
        tipo,
        prioridad,
        autor,
        cuerpo,
        fecha,
        fijado,
        creadoEn: Date.now()
      });
      showToast('Anuncio oficial publicado.');
    }

    saveAnnouncements();
    resetAnnForm();
    renderAnnouncements();
  });

  document.getElementById('ann-cancel-edit').addEventListener('click', resetAnnForm);

  document.getElementById('ann-search').addEventListener('input', (e) => {
    state.annQuery = e.target.value;
    renderAnnouncements();
  });

  document.querySelectorAll('[data-ann-filter]').forEach((pill) => {
    pill.addEventListener('click', () => {
      state.annFilter = pill.dataset.annFilter;
      document.querySelectorAll('[data-ann-filter]').forEach((p) =>
        p.classList.toggle('active', p === pill)
      );
      renderAnnouncements();
    });
  });

  document.getElementById('ann-export-btn').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(state.announcements, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'anuncios-republica-de-zueste.json';
    a.click();
    URL.revokeObjectURL(url);
    showToast('Anuncios exportados en JSON.');
  });

  document.getElementById('ann-import-input').addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (!Array.isArray(parsed)) throw new Error('Formato inválido');
        const valid = parsed.filter((x) => x && x.titulo && x.cuerpo);
        if (!valid.length) throw new Error('Sin anuncios válidos');
        const existingIds = new Set(state.announcements.map((x) => x.id));
        let added = 0;
        valid.forEach((item) => {
          const id = item.id && !existingIds.has(item.id)
            ? item.id
            : 'ann-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
          if (!existingIds.has(id)) {
            state.announcements.push({
              id,
              titulo: String(item.titulo),
              tipo: String(item.tipo || 'Comunicado Oficial'),
              prioridad: item.prioridad === 'urgente' ? 'urgente' : 'normal',
              autor: String(item.autor || 'Gobierno Nacional de la República de Zueste'),
              cuerpo: String(item.cuerpo),
              fecha: String(item.fecha || ''),
              fijado: !!item.fijado,
              creadoEn: Number(item.creadoEn) || Date.now()
            });
            existingIds.add(id);
            added++;
          }
        });
        saveAnnouncements();
        renderAnnouncements();
        showToast(`Se importaron ${added} anuncio(s).`);
      } catch {
        showToast('No se pudo leer el archivo JSON de anuncios.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  });

  /* ---------- PWA Install & Service Worker ---------- */
  let deferredPrompt = null;
  const installBtn = document.getElementById('install-pwa-btn');
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    installBtn.hidden = false;
  });

  installBtn.addEventListener('click', async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    const res = await deferredPrompt.userChoice;
    if (res.outcome === 'accepted') showToast('¡App de Zueste instalada!');
    deferredPrompt = null;
    installBtn.hidden = true;
  });

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }

  /* ---------- Teclado ESC para cerrar modal ---------- */
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeDocModal();
  });

  /* ---------- Inicialización ---------- */
  renderGobierno();
  renderConstitutionHeader();
  renderArticles();
  renderAnnouncements();
  renderDocs();
  renderHymnSection();
  renderPesoRates();
  renderPesoLedger();
  initCrimeForm();
  renderCrimeLedger();
  updatePlayerUI(engine.getState());
})();

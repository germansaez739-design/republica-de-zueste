(function () {
  const MAX_SLOTS = 10;
  const ICE_SERVERS = {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      { urls: 'stun:stun2.l.google.com:19302' }
    ]
  };

  const CHANNELS = {
    ch1: { key: 'ch1', num: 'CH-01', freq: '146.520', name: 'CH-01 · Mando Presidencial' },
    ch2: { key: 'ch2', num: 'CH-02', freq: '148.900', name: 'CH-02 · Guerra contra los Perros' },
    ch3: { key: 'ch3', num: 'CH-03', freq: '151.400', name: 'CH-03 · Reuniones Generales' },
    ch4: { key: 'ch4', num: 'CH-04', freq: '155.000', name: 'CH-04 · Juegos (Roblox / Minecraft)' }
  };

  const sfx = new window.RadioSFX();

  const state = {
    alias: '',
    role: 'Ciudadano de Zueste',
    radioCode: '',
    channel: CHANNELS.ch1,
    connected: false,
    mySlot: -1,
    radioPeer: null,
    directPeer: null,
    slotAttempt: 0,
    channelDestroyed: false,
    peers: new Map(), // remotePeerId -> { id, slot, alias, role, radioCode, conn, call, audioEl, transmitting, callOpen }
    rawMicStream: null,
    txStream: null,
    micFilterCtx: null,
    isTransmitting: false,
    openCallMode: false,
    radioFxEnabled: true,
    rxVolume: 0.95,
    testActive: false,
    testStream: null,
    testAudioEl: null,
    vuAnalyser: null,
    vuData: null,
    vuRaf: null,
    // Llamada directa 1 a 1
    directCall: null,
    directAudioEl: null,
    directMute: false,
    directTimer: null,
    directSeconds: 0,
    incomingData: null,
    directRingTimeout: null
  };

  /* ---------- Utilidades ---------- */
  function loadJSON(key, fb) {
    try {
      const v = localStorage.getItem(key);
      return v ? JSON.parse(v) : fb;
    } catch {
      return fb;
    }
  }

  function saveJSON(key, v) {
    try {
      localStorage.setItem(key, JSON.stringify(v));
    } catch {
      // Ignore storage quota
    }
  }

  function sanitizeKey(str) {
    return String(str || '')
      .toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 16) || 'ch1';
  }

  function generateCode() {
    const n = Math.floor(100 + Math.random() * 899);
    return `ZST-${n}`;
  }

  function codeToPeerId(code) {
    return `zueste-dir-v1-${sanitizeKey(code)}`;
  }

  function slotPeerId(chKey, slot) {
    return `zueste-rad-v1-${sanitizeKey(chKey)}-s${slot}`;
  }

  function fmtTimer(sec) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function nowTime() {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2800);
  }

  function addLog(who, text, kind = '') {
    const log = document.getElementById('radio-log');
    const div = document.createElement('div');
    div.className = `log-entry ${kind}`;
    div.innerHTML = `<span class="log-time">[${nowTime()}]</span>${who ? `<span class="log-who">${esc(who)}:</span>` : ''}<span class="log-text">${esc(text)}</span>`;
    log.appendChild(div);
    while (log.children.length > 80) log.removeChild(log.firstChild);
    log.scrollTop = log.scrollHeight;
  }

  /* ---------- VU Meter ---------- */
  function buildVuBars() {
    const wrap = document.getElementById('vu-bars');
    wrap.innerHTML = Array.from({ length: 16 }, () => '<span class="vu-bar"></span>').join('');
  }

  function startVuLoop(stream) {
    stopVuLoop();
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!state.micFilterCtx) state.micFilterCtx = new AudioCtx();
      if (state.micFilterCtx.state === 'suspended') state.micFilterCtx.resume().catch(() => {});

      const src = state.micFilterCtx.createMediaStreamSource(stream);
      const analyser = state.micFilterCtx.createAnalyser();
      analyser.fftSize = 64;
      src.connect(analyser);
      state.vuAnalyser = analyser;
      state.vuData = new Uint8Array(analyser.frequencyBinCount);

      const bars = document.querySelectorAll('#vu-bars .vu-bar');
      const tick = () => {
        if (!state.vuAnalyser) return;
        const activeSpeaker = [...state.peers.values()].some((p) => p.transmitting || p.callOpen);
        const shouldShowMic = state.isTransmitting || state.openCallMode || state.testActive;

        state.vuAnalyser.getByteFrequencyData(state.vuData);
        let avg = 0;
        for (let i = 0; i < state.vuData.length; i++) avg += state.vuData[i];
        avg /= state.vuData.length;

        const level = shouldShowMic
          ? Math.min(1, avg / 95)
          : activeSpeaker
            ? 0.25 + Math.random() * 0.55
            : 0.03;

        bars.forEach((bar, idx) => {
          const threshold = (idx + 1) / bars.length;
          const lit = level >= threshold * 0.92;
          bar.classList.toggle('lit', lit);
          const pct = lit ? Math.min(100, 32 + idx * 4.5 + Math.random() * 14) : 20;
          bar.style.height = `${pct}%`;
        });
        state.vuRaf = requestAnimationFrame(tick);
      };
      tick();
    } catch {
      // Visual only
    }
  }

  function stopVuLoop() {
    if (state.vuRaf) {
      cancelAnimationFrame(state.vuRaf);
      state.vuRaf = null;
    }
    state.vuAnalyser = null;
  }

  function pulseRxVuOnly() {
    const bars = document.querySelectorAll('#vu-bars .vu-bar');
    const activeSpeaker = [...state.peers.values()].some((p) => p.transmitting || p.callOpen);
    bars.forEach((bar, idx) => {
      if (activeSpeaker) {
        const lit = idx < Math.floor(5 + Math.random() * 10);
        bar.classList.toggle('lit', lit);
        bar.style.height = lit ? `${35 + Math.random() * 55}%` : '20%';
      } else if (!state.isTransmitting && !state.openCallMode && !state.testActive) {
        bar.classList.remove('lit');
        bar.style.height = '20%';
      }
    });
  }

  setInterval(() => {
    if (!state.vuAnalyser) pulseRxVuOnly();
  }, 150);

  function resumeAllRemoteAudio() {
    document.querySelectorAll('#remote-audios audio').forEach((el) => {
      if (el.paused) el.play().catch(() => {});
    });
  }

  function replaceTrackOnActiveCalls(stream) {
    const newTrack = stream && stream.getAudioTracks ? stream.getAudioTracks()[0] : null;
    if (!newTrack) return;

    const applyToCall = (callObj) => {
      if (!callObj || !callObj.peerConnection) return;
      const sender = callObj.peerConnection.getSenders().find((s) => s.track && s.track.kind === 'audio');
      if (sender) {
        sender.replaceTrack(newTrack).catch(() => {});
      }
    };

    state.peers.forEach((p) => applyToCall(p.call));
    applyToCall(state.directCall);
  }

  /* ---------- Micrófono y Filtro de Voz Walkie-Talkie ---------- */
  async function ensureMicrophone() {
    if (state.txStream) return state.txStream;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showToast('Tu navegador no permite acceso al micrófono en este modo.');
      return null;
    }
    try {
      const raw = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        }
      });
      state.rawMicStream = raw;
      raw.getAudioTracks().forEach((t) => { t.enabled = state.isTransmitting || state.openCallMode || !!state.directCall; });

      // Crear pista procesada con filtro de radio opcional
      state.txStream = buildProcessedStream(raw);
      setTxTrackEnabled(state.isTransmitting || state.openCallMode || !!state.directCall);
      replaceTrackOnActiveCalls(state.txStream);
      startVuLoop(raw);
      addLog('', 'Micrófono conectado y listo para transmitir.', 'sys');
      return state.txStream;
    } catch {
      showToast('Sin permiso de micrófono: estás en modo solo escucha.');
      addLog('', 'Micrófono no disponible o denegado. Entrando en modo solo escucha.', 'sys');
      return null;
    }
  }

  function buildProcessedStream(rawStream) {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return rawStream;
      if (!state.micFilterCtx) state.micFilterCtx = new AudioCtx();
      if (state.micFilterCtx.state === 'suspended') state.micFilterCtx.resume().catch(() => {});

      if (!state.radioFxEnabled) return rawStream;

      const src = state.micFilterCtx.createMediaStreamSource(rawStream);
      const hp = state.micFilterCtx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 320;

      const lp = state.micFilterCtx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 3200;

      const gain = state.micFilterCtx.createGain();
      gain.gain.value = 1.25;

      const dest = state.micFilterCtx.createMediaStreamDestination();
      src.connect(hp);
      hp.connect(lp);
      lp.connect(gain);
      gain.connect(dest);

      return dest.stream;
    } catch {
      return rawStream;
    }
  }

  function setTxTrackEnabled(enabled) {
    if (state.rawMicStream) {
      state.rawMicStream.getAudioTracks().forEach((t) => { t.enabled = enabled; });
    }
    if (state.txStream && state.txStream !== state.rawMicStream) {
      state.txStream.getAudioTracks().forEach((t) => { t.enabled = enabled; });
    }
  }

  function refreshAudioFilter() {
    if (!state.rawMicStream) return;
    const oldStream = state.txStream;
    state.txStream = buildProcessedStream(state.rawMicStream);
    setTxTrackEnabled(state.isTransmitting || state.openCallMode || !!state.directCall);

    // Reemplazar pista en llamadas WebRTC activas
    if (oldStream !== state.txStream) {
      replaceTrackOnActiveCalls(state.txStream);
    }
  }

  /* ---------- Renderizado de UI ---------- */
  function updateLCD() {
    const screen = document.getElementById('lcd-screen');
    const connBadge = document.getElementById('lcd-conn-badge');
    const modeBadge = document.getElementById('lcd-mode-badge');
    const freqEl = document.getElementById('lcd-freq');
    const nameEl = document.getElementById('lcd-ch-name');
    const actEl = document.getElementById('lcd-activity');
    const onlineEl = document.getElementById('lcd-online-num');

    const ledPwr = document.getElementById('led-pwr');
    const ledRx = document.getElementById('led-rx');
    const ledTx = document.getElementById('led-tx');

    const speakers = [...state.peers.values()].filter((p) => p.transmitting || p.callOpen);
    const txActive = state.isTransmitting || state.openCallMode || state.testActive;
    const rxActive = speakers.length > 0 && !txActive;

    ledPwr.classList.toggle('on', state.connected);
    ledTx.classList.toggle('on', txActive);
    ledRx.classList.toggle('on', rxActive);

    screen.classList.toggle('is-tx', txActive);
    screen.classList.toggle('is-rx', rxActive);

    connBadge.textContent = state.connected ? `EN LÍNEA · S${state.mySlot}` : 'CONECTANDO…';
    modeBadge.textContent = state.openCallMode ? 'LLAMADA ABIERTA' : 'MODO RADIO (PTT)';
    freqEl.textContent = state.channel.freq;
    nameEl.textContent = state.channel.name;
    onlineEl.textContent = `${state.peers.size + (state.connected ? 1 : 0)} EN LÍNEA`;

    if (state.testActive) {
      actEl.textContent = 'PRUEBA LOCAL DE ECO ACTIVA';
    } else if (state.isTransmitting) {
      actEl.textContent = `TX · ${state.alias.toUpperCase()} TRANSMITIENDO`;
    } else if (state.openCallMode) {
      actEl.textContent = 'MICRÓFONO ABIERTO EN CANAL';
    } else if (speakers.length > 0) {
      actEl.textContent = `RX · ${speakers[0].alias.toUpperCase()} HABLANDO`;
    } else if (state.connected) {
      actEl.textContent = 'Canal despejado · En espera';
    } else {
      actEl.textContent = 'Sintonizando frecuencia…';
    }

    // Botón PTT
    const pttBtn = document.getElementById('ptt-btn');
    const pttRing = document.getElementById('ptt-ring');
    const pttLabel = document.getElementById('ptt-label');
    const pttSub = document.getElementById('ptt-sub');

    pttBtn.classList.toggle('is-tx', state.isTransmitting);
    pttBtn.classList.toggle('is-open-call', state.openCallMode && !state.isTransmitting);
    pttRing.classList.toggle('is-tx', state.isTransmitting || state.openCallMode);

    if (state.isTransmitting) {
      pttLabel.innerHTML = 'TRANSMITIENDO<br />AL AIRE';
      pttSub.textContent = 'suelta para roger beep';
    } else if (state.openCallMode) {
      pttLabel.innerHTML = 'LLAMADA<br />EN VIVO';
      pttSub.textContent = 'toca "Llamada" para silenciar';
    } else {
      pttLabel.innerHTML = 'MANTÉN<br />PARA HABLAR';
      pttSub.textContent = 'o tecla Espacio';
    }
  }

  function renderPeers() {
    const list = document.getElementById('peers-list');
    const count = document.getElementById('peers-count');
    const arr = [...state.peers.values()];
    count.textContent = `${arr.length} ${arr.length === 1 ? 'otro' : 'otros'}`;

    if (arr.length === 0) {
      list.innerHTML = `
        <div class="peer-empty">
          Aún no hay otros amigos en esta frecuencia.<br />
          Toca <strong>«Invitar»</strong> arriba para enviarles el enlace directo por WhatsApp.
        </div>
      `;
      updateLCD();
      return;
    }

    list.innerHTML = arr.map((p) => {
      const speaking = p.transmitting || p.callOpen;
      return `
        <div class="peer-item ${speaking ? 'is-speaking' : ''}">
          <div class="peer-info">
            <span class="peer-dot"></span>
            <div style="min-width: 0;">
              <div class="peer-name">${esc(p.alias || 'Ciudadano')} ${speaking ? '· 🎙' : ''}</div>
              <div class="peer-role">${esc(p.role || 'Ciudadano')} · <code>${esc(p.radioCode || '')}</code></div>
            </div>
          </div>
          <button type="button" class="btn-call" data-call-code="${esc(p.radioCode)}" data-call-alias="${esc(p.alias)}">Llamar</button>
        </div>
      `;
    }).join('');

    list.querySelectorAll('[data-call-code]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!btn.dataset.callCode) return;
        startDirectCall(btn.dataset.callCode, btn.dataset.callAlias);
      });
    });

    updateLCD();
  }

  /* ---------- Push-to-Talk & Llamada Abierta ---------- */
  async function startTransmit() {
    if (state.openCallMode || state.isTransmitting) return;
    state.pttWanted = true;
    sfx.unlock();
    resumeAllRemoteAudio();
    const hadMic = !!state.txStream;
    const stream = await ensureMicrophone();
    if (!stream) {
      state.pttWanted = false;
      return;
    }
    if (!hadMic && !state.pttWanted) {
      showToast('Micrófono listo. Ahora mantén presionado para hablar.');
      return;
    }
    if (!state.pttWanted) return;

    state.isTransmitting = true;
    setTxTrackEnabled(true);
    sfx.txStart();
    broadcastData({ type: 'status', transmitting: true, callOpen: false });
    updateLCD();
  }

  function stopTransmit() {
    state.pttWanted = false;
    if (!state.isTransmitting) return;
    state.isTransmitting = false;
    if (!state.openCallMode && !state.directCall) setTxTrackEnabled(false);
    sfx.rogerBeep();
    broadcastData({ type: 'status', transmitting: false, callOpen: state.openCallMode });
    updateLCD();
  }

  async function toggleOpenCall() {
    sfx.unlock();
    if (!state.openCallMode) {
      const stream = await ensureMicrophone();
      if (!stream) return;
      state.openCallMode = true;
      state.isTransmitting = false;
      setTxTrackEnabled(true);
      sfx.txStart();
      addLog('', 'Llamada grupal continua ACTIVADA (micrófono abierto).', 'sys');
    } else {
      state.openCallMode = false;
      if (!state.directCall) setTxTrackEnabled(false);
      sfx.rogerBeep();
      addLog('', 'Llamada continua desactivada. Volviste a modo PTT.', 'sys');
    }
    document.getElementById('toggle-open-call').classList.toggle('active-green', state.openCallMode);
    document.getElementById('open-call-state').textContent = state.openCallMode ? 'Abierta' : 'Apagada';
    broadcastData({ type: 'status', transmitting: false, callOpen: state.openCallMode });
    updateLCD();
  }

  /* ---------- Prueba de Eco Local ---------- */
  async function toggleSelfTest() {
    sfx.unlock();
    const btn = document.getElementById('test-radio-btn');
    const lbl = document.getElementById('test-state');
    if (state.testActive) {
      state.testActive = false;
      if (state.testAudioEl) {
        state.testAudioEl.pause();
        state.testAudioEl.srcObject = null;
        state.testAudioEl.remove();
        state.testAudioEl = null;
      }
      if (!state.openCallMode && !state.isTransmitting && !state.directCall) {
        setTxTrackEnabled(false);
      }
      sfx.rogerBeep();
      btn.classList.remove('active');
      lbl.textContent = 'Eco local';
      updateLCD();
      return;
    }

    const stream = await ensureMicrophone();
    if (!stream) return;
    state.testActive = true;
    setTxTrackEnabled(true);
    sfx.txStart();

    const audio = document.createElement('audio');
    audio.srcObject = stream;
    audio.autoplay = true;
    audio.playsInline = true;
    audio.volume = Math.min(0.65, state.rxVolume);
    document.getElementById('remote-audios').appendChild(audio);
    state.testAudioEl = audio;

    btn.classList.add('active');
    lbl.textContent = 'Probando…';
    showToast('Habla para probar tu voz y volumen (usa audífonos si hay eco).');
    updateLCD();
  }

  /* ---------- Conexión Mesh PeerJS por Canal ---------- */
  function destroyChannel() {
    state.channelDestroyed = true;
    state.connected = false;
    state.mySlot = -1;

    state.peers.forEach((p) => {
      try { if (p.conn) p.conn.close(); } catch {}
      try { if (p.call) p.call.close(); } catch {}
      if (p.audioEl) {
        try { p.audioEl.pause(); p.audioEl.remove(); } catch {}
      }
    });
    state.peers.clear();

    if (state.radioPeer) {
      try { state.radioPeer.destroy(); } catch {}
      state.radioPeer = null;
    }
    renderPeers();
  }

  function joinChannel(chObj) {
    destroyChannel();
    state.channel = chObj;
    state.channelDestroyed = false;
    state.slotAttempt = 0;

    // Actualizar botones visuales de canal
    document.querySelectorAll('.ch-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.ch === chObj.key);
    });

    updateLCD();
    addLog('', `Sintonizando ${chObj.name} (${chObj.freq} MHz)…`, 'sys');
    tryClaimSlot(0);
  }

  function tryClaimSlot(slot) {
    if (state.channelDestroyed) return;
    if (slot >= MAX_SLOTS) {
      showToast('Este canal está lleno (10/10). Prueba otro canal o frecuencia privada.');
      addLog('', 'Canal lleno (máx. 10 radios).', 'alert');
      return;
    }

    const id = slotPeerId(state.channel.key, slot);
    let peer;
    try {
      peer = new window.Peer(id, { config: ICE_SERVERS, debug: 0 });
    } catch {
      showToast('No se pudo iniciar WebRTC en este navegador.');
      return;
    }

    state.radioPeer = peer;

    peer.on('open', () => {
      if (state.channelDestroyed || peer !== state.radioPeer) return;
      state.mySlot = slot;
      state.connected = true;
      updateLCD();
      addLog('', `En línea en ${state.channel.name} (Ranura S${slot}).`, 'sys');
      probeOtherSlots();
    });

    peer.on('connection', (conn) => {
      if (state.channelDestroyed) return;
      setupDataConnection(conn);
    });

    peer.on('call', (call) => {
      if (state.channelDestroyed) return;
      handleIncomingChannelCall(call);
    });

    peer.on('error', (err) => {
      if (state.channelDestroyed || peer !== state.radioPeer) return;
      if (err && err.type === 'unavailable-id') {
        try { peer.destroy(); } catch {}
        tryClaimSlot(slot + 1);
        return;
      }
      if (err && (err.type === 'peer-unavailable')) {
        // Normal al sondear slots vacíos
        return;
      }
      if (err && err.type === 'network') {
        addLog('', 'Red inestable; reintentando señal…', 'sys');
      }
    });

    peer.on('disconnected', () => {
      if (state.channelDestroyed || peer !== state.radioPeer) return;
      state.connected = false;
      updateLCD();
      setTimeout(() => {
        if (!state.channelDestroyed && peer === state.radioPeer && peer.disconnected && !peer.destroyed) {
          try { peer.reconnect(); } catch {}
        }
      }, 2000);
    });
  }

  function probeOtherSlots() {
    if (!state.radioPeer || state.channelDestroyed) return;
    for (let s = 0; s < MAX_SLOTS; s++) {
      if (s === state.mySlot) continue;
      const targetId = slotPeerId(state.channel.key, s);
      if (state.peers.has(targetId)) continue;
      try {
        const conn = state.radioPeer.connect(targetId, {
          reliable: true,
          metadata: {
            kind: 'zueste-radio',
            slot: state.mySlot,
            alias: state.alias,
            role: state.role,
            radioCode: state.radioCode
          }
        });
        setupDataConnection(conn, s);
      } catch {
        // Ignore unavailable slot
      }
    }
  }

  function setupDataConnection(conn, knownSlot) {
    const pid = conn.peer;
    let entry = state.peers.get(pid);

    const sendHello = () => {
      try {
        conn.send({
          type: 'hello',
          slot: state.mySlot,
          alias: state.alias,
          role: state.role,
          radioCode: state.radioCode,
          transmitting: state.isTransmitting,
          callOpen: state.openCallMode
        });
      } catch {}
    };

    conn.on('open', () => {
      if (state.channelDestroyed) {
        conn.close();
        return;
      }
      entry = state.peers.get(pid) || {
        id: pid,
        slot: typeof knownSlot === 'number' ? knownSlot : (conn.metadata?.slot ?? 99),
        alias: conn.metadata?.alias || 'Ciudadano',
        role: conn.metadata?.role || 'Ciudadano',
        radioCode: conn.metadata?.radioCode || '',
        conn: null,
        call: null,
        audioEl: null,
        transmitting: false,
        callOpen: false
      };
      entry.conn = conn;
      state.peers.set(pid, entry);
      sendHello();
      renderPeers();

      // Solo el slot menor inicia la llamada de audio (evita colisión doble)
      if (state.mySlot < entry.slot && !entry.call) {
        initiateChannelAudioCall(entry);
      }
    });

    conn.on('data', (msg) => {
      if (!msg || typeof msg !== 'object') return;
      const p = state.peers.get(pid);
      if (!p) return;

      if (msg.type === 'hello') {
        const wasNew = !p.announced;
        p.slot = typeof msg.slot === 'number' ? msg.slot : p.slot;
        p.alias = msg.alias || p.alias;
        p.role = msg.role || p.role;
        p.radioCode = msg.radioCode || p.radioCode;
        p.transmitting = !!msg.transmitting;
        p.callOpen = !!msg.callOpen;
        p.announced = true;
        if (wasNew) addLog('', `${p.alias} se unió a la frecuencia.`, 'sys');
        renderPeers();
        if (state.mySlot < p.slot && !p.call) {
          initiateChannelAudioCall(p);
        }
      } else if (msg.type === 'status') {
        const wasTalking = p.transmitting || p.callOpen;
        p.transmitting = !!msg.transmitting;
        p.callOpen = !!msg.callOpen;
        const nowTalking = p.transmitting || p.callOpen;
        if (!wasTalking && nowTalking && !state.directCall) sfx.rxOpen();
        if (wasTalking && !nowTalking && !state.directCall) sfx.rogerBeep();
        renderPeers();
      } else if (msg.type === 'chat') {
        const isAlert = /alerta|perro|reuni[oó]n/i.test(msg.text || '');
        addLog(msg.alias || p.alias, msg.text || '', isAlert ? 'alert' : '');
        sfx.msgPing();
      }
    });

    const cleanup = () => {
      const p = state.peers.get(pid);
      if (p) {
        if (p.announced) addLog('', `${p.alias} salió del canal.`, 'sys');
        if (p.call) { try { p.call.close(); } catch {} }
        if (p.audioEl) { try { p.audioEl.pause(); p.audioEl.remove(); } catch {} }
        state.peers.delete(pid);
        renderPeers();
      }
    };

    conn.on('close', cleanup);
    conn.on('error', () => {
      if (!state.peers.get(pid)?.announced) return;
      cleanup();
    });
  }

  function broadcastData(payload) {
    state.peers.forEach((p) => {
      if (p.conn && p.conn.open) {
        try { p.conn.send(payload); } catch {}
      }
    });
  }

  function createSilentStream() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      const ctx = state.micFilterCtx || new AudioCtx();
      state.micFilterCtx = ctx;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const dst = ctx.createMediaStreamDestination();
      osc.connect(gain);
      gain.connect(dst);
      osc.start();
      return dst.stream;
    } catch {
      return null;
    }
  }

  async function initiateChannelAudioCall(entry) {
    if (!state.radioPeer || state.channelDestroyed) return;
    const stream = state.txStream || createSilentStream();
    if (!stream) return;
    try {
      const call = state.radioPeer.call(entry.id, stream, { metadata: { kind: 'channel' } });
      if (!call) return;
      entry.call = call;
      attachRemoteStream(entry, call);
    } catch {}
  }

  function handleIncomingChannelCall(call) {
    const pid = call.peer;
    let entry = state.peers.get(pid);
    if (!entry) {
      entry = {
        id: pid, slot: 99, alias: 'Ciudadano', role: 'Ciudadano', radioCode: '',
        conn: null, call: null, audioEl: null, transmitting: false, callOpen: false
      };
      state.peers.set(pid, entry);
    }
    entry.call = call;
    const stream = state.txStream || createSilentStream();
    try {
      call.answer(stream || undefined);
    } catch {}
    attachRemoteStream(entry, call);
  }

  function attachRemoteStream(entry, call) {
    call.on('stream', (remoteStream) => {
      if (entry.audioEl) {
        try { entry.audioEl.remove(); } catch {}
      }
      const audio = document.createElement('audio');
      audio.srcObject = remoteStream;
      audio.autoplay = true;
      audio.playsInline = true;
      audio.volume = state.directCall ? 0 : state.rxVolume;
      document.getElementById('remote-audios').appendChild(audio);
      entry.audioEl = audio;
      audio.play().catch(() => {});
    });
    call.on('close', () => {
      if (entry.audioEl) {
        try { entry.audioEl.pause(); entry.audioEl.remove(); } catch {}
        entry.audioEl = null;
      }
      entry.call = null;
    });
  }

  function updateChannelRxVolumes() {
    const v = state.directCall ? 0 : state.rxVolume;
    state.peers.forEach((p) => {
      if (p.audioEl) p.audioEl.volume = v;
    });
  }

  /* ---------- Llamada Directa 1 a 1 (por Código ZST-XXX) ---------- */
  function initDirectPeer() {
    if (state.directPeer) {
      try { state.directPeer.destroy(); } catch {}
    }
    const id = codeToPeerId(state.radioCode);
    try {
      const dp = new window.Peer(id, { config: ICE_SERVERS, debug: 0 });
      state.directPeer = dp;

      dp.on('call', (call) => {
        if (state.directCall) {
          try { call.close(); } catch {}
          return;
        }
        state.directCall = call;
        state.incomingData = call.metadata || { alias: 'Ciudadano Zueste', radioCode: '' };
        openCallModal(state.incomingData.alias || 'Ciudadano', 'Llamada entrante…', true);
        sfx.startRing();

        clearTimeout(state.directRingTimeout);
        state.directRingTimeout = setTimeout(() => {
          if (state.incomingData) endDirectCall();
        }, 35000);

        call.on('close', () => endDirectCall());
        call.on('error', () => endDirectCall());
      });
    } catch {
      // Optional direct line
    }
  }

  async function startDirectCall(code, aliasLabel) {
    const clean = String(code || '').trim().toUpperCase();
    if (!clean) {
      showToast('Escribe un código de radio (ej. ZST-482).');
      return;
    }
    if (sanitizeKey(clean) === sanitizeKey(state.radioCode)) {
      showToast('Ese es tu propio código de radio.');
      return;
    }
    if (!state.directPeer || state.directPeer.destroyed) {
      showToast('Línea directa conectando, intenta en un segundo.');
      return;
    }

    sfx.unlock();
    const stream = await ensureMicrophone();
    if (!stream) {
      showToast('Se necesita micrófono para llamadas directas.');
      return;
    }

    setTxTrackEnabled(true);
    state.incomingData = null;
    openCallModal(aliasLabel || clean, `Llamando a ${clean}…`, false);
    sfx.callConnect();

    const targetId = codeToPeerId(clean);
    const call = state.directPeer.call(targetId, stream, {
      metadata: { alias: state.alias, radioCode: state.radioCode }
    });

    if (!call) {
      showToast('No se pudo contactar ese código.');
      endDirectCall();
      return;
    }

    state.directCall = call;
    updateChannelRxVolumes();

    call.on('stream', (remoteStream) => {
      sfx.stopRing();
      document.getElementById('call-status-text').textContent = 'En llamada privada';
      document.getElementById('call-mute-btn').hidden = false;
      attachDirectAudio(remoteStream);
      startCallTimer();
    });
    call.on('close', () => endDirectCall());
    call.on('error', () => {
      showToast('El contacto no contestó o no está en línea.');
      endDirectCall();
    });
  }

  async function answerDirectCall() {
    if (!state.directCall) return;
    sfx.stopRing();
    clearTimeout(state.directRingTimeout);

    const stream = await ensureMicrophone();
    if (!stream) {
      endDirectCall();
      return;
    }

    state.incomingData = null;
    setTxTrackEnabled(true);
    updateChannelRxVolumes();

    document.getElementById('call-answer-btn').hidden = true;
    document.getElementById('call-mute-btn').hidden = false;
    document.getElementById('call-status-text').textContent = 'En llamada privada';

    state.directCall.answer(stream);
    state.directCall.on('stream', (remoteStream) => {
      attachDirectAudio(remoteStream);
      startCallTimer();
    });
    sfx.callConnect();
  }

  function attachDirectAudio(remoteStream) {
    if (state.directAudioEl) {
      try { state.directAudioEl.remove(); } catch {}
    }
    const audio = document.createElement('audio');
    audio.srcObject = remoteStream;
    audio.autoplay = true;
    audio.playsInline = true;
    audio.volume = state.rxVolume;
    document.getElementById('remote-audios').appendChild(audio);
    state.directAudioEl = audio;
    audio.play().catch(() => {});
  }

  function startCallTimer() {
    clearInterval(state.directTimer);
    state.directSeconds = 0;
    document.getElementById('call-timer').textContent = '00:00';
    state.directTimer = setInterval(() => {
      state.directSeconds++;
      document.getElementById('call-timer').textContent = fmtTimer(state.directSeconds);
    }, 1000);
  }

  function openCallModal(name, statusText, isIncoming) {
    document.getElementById('call-avatar').textContent = (name || 'Z').charAt(0).toUpperCase();
    document.getElementById('call-peer-name').textContent = name;
    document.getElementById('call-status-text').textContent = statusText;
    document.getElementById('call-timer').textContent = '00:00';
    document.getElementById('call-answer-btn').hidden = !isIncoming;
    document.getElementById('call-mute-btn').hidden = true;
    document.getElementById('call-mute-btn').textContent = 'Silenciar';
    state.directMute = false;
    document.getElementById('call-modal').classList.add('open');
  }

  function endDirectCall() {
    sfx.stopRing();
    clearTimeout(state.directRingTimeout);
    clearInterval(state.directTimer);

    const hadCall = !!state.directCall;
    if (state.directCall) {
      try { state.directCall.close(); } catch {}
      state.directCall = null;
    }
    if (state.directAudioEl) {
      try { state.directAudioEl.pause(); state.directAudioEl.remove(); } catch {}
      state.directAudioEl = null;
    }
    state.incomingData = null;
    document.getElementById('call-modal').classList.remove('open');

    if (!state.openCallMode && !state.isTransmitting && !state.testActive) {
      setTxTrackEnabled(false);
    }
    updateChannelRxVolumes();
    if (hadCall) sfx.callEnd();
  }

  /* ---------- Identidad ---------- */
  function applyIdentity(alias, role) {
    state.alias = alias.trim().slice(0, 24) || 'Ciudadano';
    state.role = (role || 'Ciudadano de Zueste').trim().slice(0, 32);
    if (!state.radioCode) {
      state.radioCode = generateCode();
    }
    saveJSON('radio_zueste_id_v1', {
      alias: state.alias,
      role: state.role,
      radioCode: state.radioCode
    });

    document.getElementById('my-alias-display').textContent = `${state.alias} (${state.role})`;
    document.getElementById('my-code-display').textContent = `Código directo: ${state.radioCode}`;
    document.getElementById('identity-modal').classList.remove('open');

    sfx.unlock();
    sfx.channelSwitch();
    resumeAllRemoteAudio();
    // Solicita el micrófono al encender la radio (queda silenciado hasta presionar PTT)
    ensureMicrophone();
    initDirectPeer();

    // Leer canal inicial si viene por URL ?canal=...
    const params = new URLSearchParams(window.location.search);
    const paramCh = params.get('canal');
    if (paramCh && CHANNELS[paramCh]) {
      joinChannel(CHANNELS[paramCh]);
    } else if (paramCh) {
      const clean = sanitizeKey(paramCh);
      joinChannel({
        key: clean,
        num: 'CH-99',
        freq: '158.800',
        name: `PRIVADO · ${paramCh.toUpperCase()}`
      });
    } else {
      joinChannel(state.channel);
    }
  }

  /* ---------- Eventos de UI ---------- */
  buildVuBars();

  const savedId = loadJSON('radio_zueste_id_v1', null);
  if (savedId && savedId.alias) {
    state.radioCode = savedId.radioCode || generateCode();
    document.getElementById('alias-input').value = savedId.alias;
    document.getElementById('role-input').value = savedId.role || '';
  }

  document.querySelectorAll('.preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.getElementById('alias-input').value = btn.dataset.alias;
      document.getElementById('role-input').value = btn.dataset.role;
    });
  });

  document.getElementById('identity-form').addEventListener('submit', (e) => {
    e.preventDefault();
    applyIdentity(
      document.getElementById('alias-input').value,
      document.getElementById('role-input').value
    );
  });

  document.getElementById('edit-identity-btn').addEventListener('click', () => {
    document.getElementById('alias-input').value = state.alias;
    document.getElementById('role-input').value = state.role;
    document.getElementById('identity-modal').classList.add('open');
  });

  // Cambio de canal
  document.querySelectorAll('.ch-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const ch = CHANNELS[btn.dataset.ch];
      if (!ch || ch.key === state.channel.key) return;
      sfx.unlock();
      sfx.channelSwitch();
      joinChannel(ch);
    });
  });

  document.getElementById('custom-freq-btn').addEventListener('click', () => {
    const raw = document.getElementById('custom-freq-input').value.trim();
    if (!raw) {
      showToast('Escribe un nombre para la frecuencia privada.');
      return;
    }
    const clean = sanitizeKey(raw);
    sfx.unlock();
    sfx.channelSwitch();
    joinChannel({
      key: `priv${clean}`,
      num: 'CH-99',
      freq: '158.800',
      name: `PRIVADO · ${raw.toUpperCase()}`
    });
  });

  // Botón Push-to-Talk (táctil y ratón)
  const pttBtn = document.getElementById('ptt-btn');
  pttBtn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    try { pttBtn.setPointerCapture(e.pointerId); } catch {}
    startTransmit();
  });
  pttBtn.addEventListener('pointerup', () => stopTransmit());
  pttBtn.addEventListener('pointercancel', () => stopTransmit());
  pttBtn.addEventListener('contextmenu', (e) => e.preventDefault());

  // Atajo Espacio en PC
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space' && !e.repeat && !['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) {
      if (!document.getElementById('identity-modal').classList.contains('open')) {
        e.preventDefault();
        startTransmit();
      }
    }
  });
  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space' && state.isTransmitting) {
      e.preventDefault();
      stopTransmit();
    }
  });

  // Controles secundarios
  document.getElementById('toggle-open-call').addEventListener('click', toggleOpenCall);

  document.getElementById('toggle-fx').addEventListener('click', () => {
    state.radioFxEnabled = !state.radioFxEnabled;
    document.getElementById('toggle-fx').classList.toggle('active', state.radioFxEnabled);
    document.getElementById('fx-state').textContent = state.radioFxEnabled ? 'Activo' : 'Natural';
    refreshAudioFilter();
    showToast(state.radioFxEnabled ? 'Efecto voz de radio activado.' : 'Voz natural activada.');
  });

  document.getElementById('test-radio-btn').addEventListener('click', toggleSelfTest);

  document.getElementById('rx-volume').addEventListener('input', (e) => {
    state.rxVolume = Number(e.target.value);
    updateChannelRxVolumes();
    if (state.directAudioEl) state.directAudioEl.volume = state.rxVolume;
    if (state.testAudioEl) state.testAudioEl.volume = Math.min(0.65, state.rxVolume);
  });

  document.getElementById('toggle-sfx-btn').addEventListener('click', () => {
    sfx.enabled = !sfx.enabled;
    document.getElementById('toggle-sfx-btn').textContent = `Beeps: ${sfx.enabled ? 'ON' : 'OFF'}`;
  });

  // Llamada directa manual
  document.getElementById('direct-dial-form').addEventListener('submit', (e) => {
    e.preventDefault();
    startDirectCall(document.getElementById('direct-code-input').value);
  });

  document.getElementById('call-answer-btn').addEventListener('click', answerDirectCall);
  document.getElementById('call-hangup-btn').addEventListener('click', endDirectCall);
  document.getElementById('call-mute-btn').addEventListener('click', () => {
    state.directMute = !state.directMute;
    setTxTrackEnabled(!state.directMute);
    document.getElementById('call-mute-btn').textContent = state.directMute ? 'Activar mic' : 'Silenciar';
  });

  // Mensajes de radio
  function sendRadioText(text) {
    const clean = String(text || '').trim();
    if (!clean) return;
    const isAlert = /alerta|perro|reuni[oó]n/i.test(clean);
    addLog(state.alias || 'Yo', clean, isAlert ? 'alert' : '');
    broadcastData({ type: 'chat', alias: state.alias, text: clean });
    sfx.msgPing();
  }

  document.getElementById('msg-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const inp = document.getElementById('msg-input');
    sendRadioText(inp.value);
    inp.value = '';
  });

  document.querySelectorAll('[data-qmsg]').forEach((btn) => {
    btn.addEventListener('click', () => sendRadioText(btn.dataset.qmsg));
  });

  document.getElementById('clear-log-btn').addEventListener('click', () => {
    document.getElementById('radio-log').innerHTML = '';
  });

  // Invitar amigos por WhatsApp / link
  document.getElementById('share-btn').addEventListener('click', async () => {
    const url = new URL(window.location.href);
    url.searchParams.set('canal', state.channel.key);
    const shareUrl = url.toString();
    const shareText = `Entra a Radio Zueste (${state.channel.name}) — walkie-talkie sin número: ${shareUrl}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Radio Zueste', text: shareText, url: shareUrl });
        return;
      } catch {}
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      showToast('Enlace del canal copiado. ¡Mándalo por WhatsApp!');
    } catch {
      showToast(shareUrl);
    }
  });

  // Instalación PWA
  let deferredInstall = null;
  const installBtn = document.getElementById('install-radio-btn');
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstall = e;
    installBtn.hidden = false;
  });
  installBtn.addEventListener('click', async () => {
    if (!deferredInstall) return;
    deferredInstall.prompt();
    const res = await deferredInstall.userChoice;
    if (res.outcome === 'accepted') showToast('¡Radio Zueste instalada como app!');
    deferredInstall = null;
    installBtn.hidden = true;
  });

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }

  window.addEventListener('beforeunload', () => {
    endDirectCall();
    destroyChannel();
    if (state.directPeer) { try { state.directPeer.destroy(); } catch {} }
  });

  updateLCD();
})();

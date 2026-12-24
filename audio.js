/**
 * Motor de audio dual para «El último estandarte» (Himno Nacional de Guerra)
 * 1) Reproducción oficial: carga de archivo MP3/WAV/OGG del usuario (con persistencia en IndexedDB)
 *    o detección automática de ./assets/el-ultimo-estandarte.mp3 si se coloca en el proyecto.
 * 2) Síntesis ceremonial de respaldo (Web Audio API): genera un canto marcial instrumental
 *    solemne en Re menor a 60 BPM (160 s) para vista previa inmediata mientras no exista el MP3.
 */
class ZuesteHymnEngine {
  constructor(totalDuration = 160) {
    this.totalDuration = totalDuration;
    this.currentTime = 0;
    this.isPlaying = false;
    this.isMuted = false;
    this.volume = 0.75;
    this.loop = false;
    this.mode = 'synth'; // 'file' | 'synth'
    this.fileName = null;
    this.objectUrl = null;

    this.audioEl = new Audio();
    this.audioEl.preload = 'metadata';
    this.audioEl.volume = this.volume;

    this.audioEl.addEventListener('timeupdate', () => {
      if (this.mode === 'file') {
        this.currentTime = this.audioEl.currentTime;
        if (Number.isFinite(this.audioEl.duration) && this.audioEl.duration > 0) {
          this.totalDuration = this.audioEl.duration;
        }
        this.emit('timeupdate');
      }
    });

    this.audioEl.addEventListener('ended', () => {
      if (this.mode === 'file') {
        if (this.loop) {
          this.audioEl.currentTime = 0;
          this.audioEl.play().catch(() => {});
        } else {
          this.isPlaying = false;
          this.currentTime = 0;
          this.emit('statechange');
          this.emit('timeupdate');
        }
      }
    });

    // Web Audio API synth state
    this.ctx = null;
    this.masterGain = null;
    this.synthTimer = null;
    this.lastBeat = -1;
    this.lastTickMs = 0;
    this.noiseBuffer = null;

    this.listeners = { timeupdate: [], statechange: [], modechange: [] };
    this.dbPromise = this.openDB();
    this.restoreSavedAudio();
  }

  on(event, fn) {
    if (this.listeners[event]) this.listeners[event].push(fn);
  }

  emit(event) {
    (this.listeners[event] || []).forEach((fn) => fn(this.getState()));
  }

  getState() {
    return {
      isPlaying: this.isPlaying,
      isMuted: this.isMuted,
      volume: this.volume,
      loop: this.loop,
      currentTime: this.currentTime,
      duration: this.totalDuration,
      mode: this.mode,
      fileName: this.fileName
    };
  }

  openDB() {
    return new Promise((resolve) => {
      if (!('indexedDB' in window)) return resolve(null);
      try {
        const req = indexedDB.open('zueste_audio_db', 1);
        req.onupgradeneeded = () => {
          req.result.createObjectStore('tracks');
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  async restoreSavedAudio() {
    const db = await this.dbPromise;
    if (!db) return;
    try {
      const tx = db.transaction('tracks', 'readonly');
      const req = tx.objectStore('tracks').get('himno_oficial');
      req.onsuccess = () => {
        if (req.result && req.result.blob) {
          this.applyAudioBlob(req.result.blob, req.result.name || 'El último estandarte', false);
        }
      };
    } catch {
      // Ignore storage errors
    }
  }

  async loadFile(file) {
    if (!file) return;
    this.stop();
    this.applyAudioBlob(file, file.name, true);
  }

  async applyAudioBlob(blob, name, persist) {
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
    this.objectUrl = URL.createObjectURL(blob);
    this.audioEl.src = this.objectUrl;
    this.audioEl.load();
    this.mode = 'file';
    this.fileName = name;
    this.currentTime = 0;

    this.audioEl.onloadedmetadata = () => {
      if (Number.isFinite(this.audioEl.duration) && this.audioEl.duration > 0) {
        this.totalDuration = this.audioEl.duration;
      }
      this.emit('timeupdate');
    };

    if (persist) {
      const db = await this.dbPromise;
      if (db) {
        try {
          const tx = db.transaction('tracks', 'readwrite');
          tx.objectStore('tracks').put({ blob, name }, 'himno_oficial');
        } catch {
          // Quota or private mode
        }
      }
    }

    this.emit('modechange');
    this.emit('timeupdate');
  }

  async clearSavedFile() {
    this.stop();
    if (this.objectUrl) {
      URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = null;
    }
    this.audioEl.removeAttribute('src');
    this.audioEl.load();
    this.mode = 'synth';
    this.fileName = null;
    this.totalDuration = 160;
    this.currentTime = 0;

    const db = await this.dbPromise;
    if (db) {
      try {
        const tx = db.transaction('tracks', 'readwrite');
        tx.objectStore('tracks').delete('himno_oficial');
      } catch {
        // Ignore
      }
    }
    this.emit('modechange');
    this.emit('timeupdate');
  }

  ensureAudioContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return false;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.isMuted ? 0 : this.volume * 0.55;
      this.masterGain.connect(this.ctx.destination);

      // Buffer de ruido filtrado para el redoblante militar lejano
      const sampleRate = this.ctx.sampleRate;
      const len = Math.floor(sampleRate * 0.5);
      this.noiseBuffer = this.ctx.createBuffer(1, len, sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return true;
  }

  play() {
    if (this.isPlaying) return;
    if (this.mode === 'file') {
      this.audioEl.volume = this.isMuted ? 0 : this.volume;
      this.audioEl.play().then(() => {
        this.isPlaying = true;
        this.emit('statechange');
      }).catch(() => {
        this.isPlaying = false;
        this.emit('statechange');
      });
      return;
    }

    if (!this.ensureAudioContext()) return;
    this.isPlaying = true;
    this.lastTickMs = performance.now();
    this.lastBeat = Math.floor(this.currentTime) - 1;
    this.startSynthLoop();
    this.emit('statechange');
  }

  pause() {
    if (!this.isPlaying) return;
    this.isPlaying = false;
    if (this.mode === 'file') {
      this.audioEl.pause();
    } else {
      this.stopSynthLoop();
    }
    this.emit('statechange');
  }

  stop() {
    this.isPlaying = false;
    this.currentTime = 0;
    if (this.mode === 'file') {
      this.audioEl.pause();
      this.audioEl.currentTime = 0;
    } else {
      this.stopSynthLoop();
    }
    this.emit('statechange');
    this.emit('timeupdate');
  }

  toggle() {
    if (this.isPlaying) this.pause();
    else this.play();
  }

  seek(seconds) {
    const clamped = Math.max(0, Math.min(this.totalDuration, Number(seconds) || 0));
    this.currentTime = clamped;
    if (this.mode === 'file') {
      this.audioEl.currentTime = clamped;
    } else {
      this.lastBeat = Math.floor(clamped) - 1;
      this.lastTickMs = performance.now();
    }
    this.emit('timeupdate');
  }

  setVolume(val) {
    this.volume = Math.max(0, Math.min(1, Number(val)));
    if (this.volume > 0 && this.isMuted) this.isMuted = false;
    this.applyVolume();
    this.emit('statechange');
  }

  toggleMute() {
    this.isMuted = !this.isMuted;
    this.applyVolume();
    this.emit('statechange');
  }

  toggleLoop() {
    this.loop = !this.loop;
    this.audioEl.loop = this.loop;
    this.emit('statechange');
  }

  applyVolume() {
    const v = this.isMuted ? 0 : this.volume;
    this.audioEl.volume = v;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(v * 0.55, this.ctx.currentTime, 0.04);
    }
  }

  startSynthLoop() {
    this.stopSynthLoop();
    this.synthTimer = setInterval(() => {
      if (!this.isPlaying || this.mode !== 'synth') return;
      const nowMs = performance.now();
      const dt = (nowMs - this.lastTickMs) / 1000;
      this.lastTickMs = nowMs;
      this.currentTime += dt;

      if (this.currentTime >= this.totalDuration) {
        if (this.loop) {
          this.currentTime = 0;
          this.lastBeat = -1;
        } else {
          this.stop();
          return;
        }
      }

      const beat = Math.floor(this.currentTime); // 60 BPM = 1 beat/sec
      if (beat > this.lastBeat) {
        this.lastBeat = beat;
        this.triggerMartialBeat(beat);
      }

      this.emit('timeupdate');
    }, 120);
  }

  stopSynthLoop() {
    if (this.synthTimer) {
      clearInterval(this.synthTimer);
      this.synthTimer = null;
    }
  }

  triggerMartialBeat(beat) {
    if (!this.ctx || !this.masterGain) return;
    const t = this.ctx.currentTime;
    const section = this.getSectionIndex(beat);
    const barPos = beat % 4;
    const chordIndex = Math.floor(beat / 8) % 4;

    // Progresión sombría en Re menor: Dm -> Bb -> Gm -> A
    const chords = [
      [146.83, 174.61, 220.0], // Dm
      [116.54, 146.83, 174.61], // Bb
      [98.0, 146.83, 196.0],   // Gm
      [110.0, 138.59, 164.81]  // A
    ];
    const chord = chords[chordIndex];

    // 1. Bombo profundo de marcha fúnebre (tiempos 1 y 3)
    const kickLevel = section === 1 ? 0.85 : section === 4 ? 0.72 : 0.55;
    if (barPos === 0 || (barPos === 2 && section !== 3)) {
      this.playFuneralDrum(t, kickLevel);
    }

    // 2. Redoblante militar lejano / apagado
    if ((section === 1 || section === 2 || section === 4) && (barPos === 1 || barPos === 3)) {
      this.playDistantSnare(t, section === 1 ? 0.24 : 0.14);
    } else if (section === 1 && barPos === 2) {
      this.playDistantSnare(t + 0.5, 0.08);
    }

    // 3. Acorde grave / violonchelo y pad oscuro cada 8 tiempos
    if (beat % 8 === 0) {
      const celloLevel = section === 2 ? 0.28 : section === 1 ? 0.24 : 0.18;
      this.playCelloPad(t, chord, 8.2, celloLevel);
    }

    // 4. Melodía melancólica de violonchelo en interludio C2 y otro D4
    if (section === 2 || section === 4) {
      const melody = [293.66, 261.63, 233.08, 220.0, 196.0, 220.0, 261.63, 220.0];
      const note = melody[beat % melody.length];
      if (barPos === 0 || barPos === 2) {
        this.playSoloCello(t, note, 1.9, 0.2);
      }
    }

    // 5. Guitarra acústica oscura punteada (arpegio lento)
    const arpFreq = chord[barPos % 3] * (barPos === 3 ? 2 : 1);
    if (section !== 4 || barPos === 0) {
      this.playGuitarPluck(t, arpFreq, section === 3 ? 0.12 : 0.17);
    }
  }

  getSectionIndex(sec) {
    if (sec < 32) return 0; // A0
    if (sec < 64) return 1; // B1
    if (sec < 96) return 2; // C2
    if (sec < 128) return 3; // A3
    return 4; // D4
  }

  playFuneralDrum(t, level) {
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(78, t);
    osc.frequency.exponentialRampToValueAtTime(34, t + 0.45);
    gain.gain.setValueAtTime(level, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.85);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.9);
  }

  playDistantSnare(t, level) {
    if (!this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(920, t);
    filter.Q.setValueAtTime(1.4, t);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(level, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(t);
    src.stop(t + 0.25);
  }

  playCelloPad(t, freqs, duration, level) {
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(480, t);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.001, t);
    env.gain.linearRampToValueAtTime(level, t + 1.4);
    env.gain.setValueAtTime(level * 0.9, t + duration - 2.2);
    env.gain.linearRampToValueAtTime(0.001, t + duration);

    filter.connect(env);
    env.connect(this.masterGain);

    freqs.forEach((f, idx) => {
      const osc = this.ctx.createOscillator();
      osc.type = idx === 0 ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(f * (idx === 0 ? 0.5 : 1), t);
      osc.detune.setValueAtTime((idx - 1) * 4, t);
      osc.connect(filter);
      osc.start(t);
      osc.stop(t + duration + 0.1);
    });
  }

  playSoloCello(t, freq, duration, level) {
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, t);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(640, t);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(level, t + 0.35);
    gain.gain.exponentialRampToValueAtTime(0.001, t + duration);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + duration + 0.1);
  }

  playGuitarPluck(t, freq, level) {
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, t);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(900, t);
    filter.frequency.exponentialRampToValueAtTime(260, t + 1.1);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(level, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 1.35);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 1.4);
  }
}

window.ZuesteHymnEngine = ZuesteHymnEngine;

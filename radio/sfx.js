/**
 * Efectos de sonido sintéticos de radio táctica (Web Audio API).
 * Cero archivos externos: funciona instantáneamente sin descargar audio.
 */
class RadioSFX {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.ringTimer = null;
    this.noiseBuffer = null;
  }

  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return false;
      this.ctx = new AudioCtx();
      const len = Math.floor(this.ctx.sampleRate * 0.25);
      this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return true;
  }

  tone(freq, startOffset, duration, gainVal = 0.12, type = 'sine') {
    if (!this.enabled || !this.unlock()) return;
    const t = this.ctx.currentTime + startOffset;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gainVal, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }

  staticBurst(duration = 0.08, gainVal = 0.035) {
    if (!this.enabled || !this.unlock() || !this.noiseBuffer) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1850, t);
    filter.Q.setValueAtTime(1.1, t);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gainVal, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);

    src.connect(filter);
    filter.connect(g);
    g.connect(this.ctx.destination);
    src.start(t);
    src.stop(t + duration + 0.02);
  }

  // Sonido al presionar PTT (abrir canal)
  txStart() {
    this.tone(940, 0, 0.055, 0.12, 'triangle');
    this.tone(1320, 0.05, 0.075, 0.11, 'sine');
    this.staticBurst(0.06, 0.025);
  }

  // Roger beep clásico al soltar PTT
  rogerBeep() {
    this.staticBurst(0.055, 0.03);
    this.tone(1480, 0.01, 0.065, 0.11, 'sine');
    this.tone(1120, 0.075, 0.095, 0.1, 'sine');
  }

  // Aviso suave cuando un compañero empieza a hablar
  rxOpen() {
    this.staticBurst(0.05, 0.025);
    this.tone(720, 0, 0.05, 0.06, 'sine');
  }

  // Clic de cambio de canal
  channelSwitch() {
    this.tone(520, 0, 0.045, 0.08, 'square');
    this.tone(780, 0.05, 0.06, 0.07, 'sine');
    this.staticBurst(0.09, 0.022);
  }

  // Mensaje rápido recibido
  msgPing() {
    this.tone(880, 0, 0.06, 0.07, 'sine');
    this.tone(1174, 0.065, 0.08, 0.06, 'sine');
  }

  // Llamada conectada / colgada
  callConnect() {
    this.tone(660, 0, 0.08, 0.1, 'sine');
    this.tone(990, 0.09, 0.12, 0.11, 'sine');
  }

  callEnd() {
    this.tone(640, 0, 0.09, 0.09, 'sine');
    this.tone(420, 0.1, 0.14, 0.09, 'sine');
  }

  // Timbre de llamada directa entrante (loop)
  startRing() {
    this.stopRing();
    const ringOnce = () => {
      this.tone(988, 0, 0.14, 0.13, 'triangle');
      this.tone(1318, 0.16, 0.18, 0.13, 'triangle');
      this.tone(988, 0.42, 0.14, 0.13, 'triangle');
      this.tone(1318, 0.58, 0.18, 0.13, 'triangle');
    };
    ringOnce();
    this.ringTimer = setInterval(ringOnce, 2200);
  }

  stopRing() {
    if (this.ringTimer) {
      clearInterval(this.ringTimer);
      this.ringTimer = null;
    }
  }
}

window.RadioSFX = RadioSFX;

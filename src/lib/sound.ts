class SoundEffects {
  private ctx: AudioContext | null = null;
  private ambientNodes: {
    gain: GainNode;
    noiseSource: AudioBufferSourceNode;
    padOsc1: OscillatorNode;
    padOsc2: OscillatorNode;
  } | null = null;
  private ambientDesired = false;

  public enabled = true;
  public volume = 0.8;
  public hapticsEnabled = true;
  public victoryFanfareEnabled = true;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private getContext(): AudioContext | null {
    if (!this.enabled || this.volume <= 0.01) return null;
    return this.ensureContext();
  }

  public unlockAndSyncAmbient() {
    if (this.ambientDesired && this.enabled && this.volume > 0.01) {
      this.startAmbient();
    }
  }

  public setAmbientEnabled(active: boolean) {
    this.ambientDesired = active;
    if (active && this.enabled && this.volume > 0.01) {
      this.startAmbient();
    } else {
      this.stopAmbient();
    }
  }

  public syncVolume() {
    if (this.ambientNodes && this.ctx) {
      if (!this.ambientDesired || !this.enabled || this.volume <= 0.01) {
        this.stopAmbient();
      } else {
        this.ambientNodes.gain.gain.setTargetAtTime(
          0.032 * this.volume,
          this.ctx.currentTime,
          0.12
        );
      }
    } else if (this.ambientDesired && this.enabled && this.volume > 0.01) {
      this.startAmbient();
    }
  }

  private startAmbient() {
    if (this.ambientNodes) {
      this.syncVolume();
      return;
    }
    const ctx = this.getContext();
    if (!ctx) return;

    try {
      // Soft filtered brown-pink club room noise buffer (2s loop)
      const bufferSize = ctx.sampleRate * 2;
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      let lastOut = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        lastOut = (lastOut + 0.025 * white) / 1.025;
        data[i] = lastOut * 1.8;
      }

      const noiseSource = ctx.createBufferSource();
      noiseSource.buffer = buffer;
      noiseSource.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 340;

      // Gentle warm club-table harmonic pad
      const padOsc1 = ctx.createOscillator();
      padOsc1.type = 'sine';
      padOsc1.frequency.value = 110;

      const padOsc2 = ctx.createOscillator();
      padOsc2.type = 'sine';
      padOsc2.frequency.value = 164.81;

      const padGain = ctx.createGain();
      padGain.gain.value = 0.06;

      const masterGain = ctx.createGain();
      const now = ctx.currentTime;
      masterGain.gain.setValueAtTime(0.0001, now);
      masterGain.gain.linearRampToValueAtTime(0.032 * this.volume, now + 0.6);

      noiseSource.connect(filter);
      filter.connect(masterGain);

      padOsc1.connect(padGain);
      padOsc2.connect(padGain);
      padGain.connect(masterGain);

      masterGain.connect(ctx.destination);

      noiseSource.start(now);
      padOsc1.start(now);
      padOsc2.start(now);

      this.ambientNodes = { gain: masterGain, noiseSource, padOsc1, padOsc2 };
    } catch {
      // Ignore Web Audio creation failures before gesture
    }
  }

  private stopAmbient() {
    const nodes = this.ambientNodes;
    if (!nodes) return;
    this.ambientNodes = null;
    try {
      const ctx = this.ctx;
      if (ctx) {
        const now = ctx.currentTime;
        nodes.gain.gain.cancelScheduledValues(now);
        nodes.gain.gain.setValueAtTime(nodes.gain.gain.value, now);
        nodes.gain.gain.linearRampToValueAtTime(0.0001, now + 0.2);
      }
      window.setTimeout(() => {
        try {
          nodes.noiseSource.stop();
          nodes.padOsc1.stop();
          nodes.padOsc2.stop();
          nodes.noiseSource.disconnect();
          nodes.padOsc1.disconnect();
          nodes.padOsc2.disconnect();
          nodes.gain.disconnect();
        } catch {
          // already stopped
        }
      }, 240);
    } catch {
      // ignore cleanup errors
    }
  }

  public vibrate(pattern: number | number[]) {
    if (!this.hapticsEnabled || typeof navigator === 'undefined') return;
    if (typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(pattern);
      } catch {
        // Ignore on unsupported browsers
      }
    }
  }

  public playStrike(power = 0.7) {
    this.vibrate(14);
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(190 + power * 120, now);
    osc.frequency.exponentialRampToValueAtTime(65, now + 0.08);
    gain.gain.setValueAtTime(Math.min(0.28, 0.1 + power * 0.18) * this.volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  private lastClackVibrateAt = 0;

  public playClack(intensity = 0.5) {
    if (intensity > 0.35) {
      const nowMs = performance.now();
      if (nowMs - this.lastClackVibrateAt > 70) {
        this.lastClackVibrateAt = nowMs;
        this.vibrate(8);
      }
    }
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(780 + Math.random() * 140, now);
    osc.frequency.exponentialRampToValueAtTime(240, now + 0.045);
    gain.gain.setValueAtTime(
      Math.min(0.22, Math.max(0.03, intensity * 0.18)) * this.volume,
      now
    );
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.05);
  }

  public playPocket(isQueen = false) {
    this.vibrate(isQueen ? [20, 30, 35] : 20);
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(isQueen ? 520 : 380, now);
    osc.frequency.exponentialRampToValueAtTime(isQueen ? 780 : 140, now + 0.16);
    gain.gain.setValueAtTime(0.2 * this.volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.18);
  }

  public playFoul() {
    this.vibrate([30, 25, 30]);
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(210, now);
    osc.frequency.linearRampToValueAtTime(118, now + 0.22);
    gain.gain.setValueAtTime(0.22 * this.volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.24);
  }

  public playCheer() {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [523.25, 659.25, 783.99].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.055);
      gain.gain.setValueAtTime(0.11 * this.volume, now + i * 0.055);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.055 + 0.24);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.055);
      osc.stop(now + i * 0.055 + 0.25);
    });
  }

  public playTurnNotify(isMyTurn: boolean) {
    if (isMyTurn) {
      this.vibrate(28);
    }
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = isMyTurn ? [587.33, 880] : [440];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = isMyTurn ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.065);
      gain.gain.setValueAtTime((isMyTurn ? 0.18 : 0.12) * this.volume, now + i * 0.065);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.065 + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.065);
      osc.stop(now + i * 0.065 + 0.17);
    });
  }

  public playCountdownTick(urgent: boolean) {
    if (urgent) {
      this.vibrate(20);
    }
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = urgent ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(urgent ? 980 : 720, now);
    gain.gain.setValueAtTime((urgent ? 0.28 : 0.18) * this.volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (urgent ? 0.11 : 0.09));
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + (urgent ? 0.12 : 0.095));

    if (urgent) {
      const subOsc = ctx.createOscillator();
      const subGain = ctx.createGain();
      subOsc.type = 'sine';
      subOsc.frequency.setValueAtTime(1320, now + 0.045);
      subGain.gain.setValueAtTime(0.2 * this.volume, now + 0.045);
      subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      subOsc.connect(subGain);
      subGain.connect(ctx.destination);
      subOsc.start(now + 0.045);
      subOsc.stop(now + 0.145);
    }
  }

  public playVictory() {
    this.vibrate([30, 40, 60]);
    if (!this.victoryFanfareEnabled) return;
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + i * 0.09);
      gain.gain.setValueAtTime(0.18 * this.volume, now + i * 0.09);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.09 + 0.38);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.09);
      osc.stop(now + i * 0.09 + 0.39);
    });
  }
}

export const soundFX = new SoundEffects();

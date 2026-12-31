import { RegulationPhase } from '../types/regulation';

/**
 * Procedural Web Audio synthesizer tuned for calm dark-room listening.
 * Generates a warm detuned harmonic pad, filtered pink-noise breath wash,
 * subtle rhythmic pulse tones, and soft singing-bowl chimes with zero external assets.
 */
export class SensoryAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private padGain: GainNode | null = null;
  private padFilter: BiquadFilterNode | null = null;
  private washGain: GainNode | null = null;
  private washFilter: BiquadFilterNode | null = null;
  private oscRoot: OscillatorNode | null = null;
  private oscFifth: OscillatorNode | null = null;
  private oscOctave: OscillatorNode | null = null;
  private oscAir: OscillatorNode | null = null;
  private washSource: AudioBufferSourceNode | null = null;

  private enabled = true;
  private unlocked = false;
  private baseFreq = 110;
  private modeCeiling = 0.92;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (this.ctx) return this.ctx;

    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    // Master output bus with gentle limiter so chimes/swells never clip on laptop speakers
    const masterGain = ctx.createGain();
    masterGain.gain.value = 0.0001;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -16;
    compressor.knee.value = 24;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.015;
    compressor.release.value = 0.25;

    // Soft master warmth shelving keeping the 200Hz–3kHz laptop sweet spot clear
    const masterWarmth = ctx.createBiquadFilter();
    masterWarmth.type = 'lowpass';
    masterWarmth.frequency.value = 3200;
    masterWarmth.Q.value = 0.45;

    masterWarmth.connect(compressor);
    compressor.connect(masterGain);
    masterGain.connect(ctx.destination);
    this.masterGain = masterGain;

    // Continuous harmonic pad bus
    const padFilter = ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.value = 460;
    padFilter.Q.value = 0.7;

    const padGain = ctx.createGain();
    padGain.gain.value = 0.0001;

    padFilter.connect(padGain);
    padGain.connect(masterWarmth);
    this.padFilter = padFilter;
    this.padGain = padGain;

    // Four warm harmonic voices voiced into the 200–900Hz register so laptop speakers sing
    // while retaining gentle lower warmth for headphones.
    const rootGain = ctx.createGain();
    rootGain.gain.value = 0.28;
    const oscRoot = ctx.createOscillator();
    oscRoot.type = 'triangle';
    oscRoot.frequency.value = this.baseFreq * 2;
    oscRoot.connect(rootGain);
    rootGain.connect(padFilter);

    const fifthGain = ctx.createGain();
    fifthGain.gain.value = 0.19;
    const oscFifth = ctx.createOscillator();
    oscFifth.type = 'sine';
    oscFifth.frequency.value = this.baseFreq * 2 * 1.498; // Warm open fifth
    oscFifth.connect(fifthGain);
    fifthGain.connect(padFilter);

    const octaveGain = ctx.createGain();
    octaveGain.gain.value = 0.14;
    const oscOctave = ctx.createOscillator();
    oscOctave.type = 'sine';
    oscOctave.frequency.value = this.baseFreq * 4;
    oscOctave.detune.value = 4.0;
    oscOctave.connect(octaveGain);
    octaveGain.connect(padFilter);

    const airGain = ctx.createGain();
    airGain.gain.value = 0.075;
    const oscAir = ctx.createOscillator();
    oscAir.type = 'sine';
    oscAir.frequency.value = this.baseFreq * 4.5; // Gentle luminous ninth/fifth shimmer
    oscAir.detune.value = -5.5;
    oscAir.connect(airGain);
    airGain.connect(padFilter);

    oscRoot.start();
    oscFifth.start();
    oscOctave.start();
    oscAir.start();

    this.oscRoot = oscRoot;
    this.oscFifth = oscFifth;
    this.oscOctave = oscOctave;
    this.oscAir = oscAir;

    // Pink-noise breath wash bus (swept in audible 420Hz–1600Hz band)
    const noiseBuffer = this.createPinkNoiseBuffer(ctx, 4);
    const washSource = ctx.createBufferSource();
    washSource.buffer = noiseBuffer;
    washSource.loop = true;

    const washFilter = ctx.createBiquadFilter();
    washFilter.type = 'bandpass';
    washFilter.frequency.value = 540;
    washFilter.Q.value = 0.75;

    const washGain = ctx.createGain();
    washGain.gain.value = 0.0001;

    washSource.connect(washFilter);
    washFilter.connect(washGain);
    washGain.connect(masterWarmth);
    washSource.start();

    this.washSource = washSource;
    this.washFilter = washFilter;
    this.washGain = washGain;

    return ctx;
  }

  private createPinkNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
    const length = ctx.sampleRate * seconds;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);

    // Paul Kellet's refined pink noise filter
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;

    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.969 * b2 + white * 0.153852;
      b3 = 0.8665 * b3 + white * 0.3104856;
      b4 = 0.55 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.016898;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.045;
      b6 = white * 0.115926;
    }

    // Crossfade start/end slightly to eliminate any loop seam
    const fadeSamples = Math.floor(ctx.sampleRate * 0.12);
    for (let i = 0; i < fadeSamples; i++) {
      const t = i / fadeSamples;
      const tailIdx = length - fadeSamples + i;
      data[i] = data[i] * t + data[tailIdx] * (1 - t);
    }

    return buffer;
  }

  public unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {
        // Ignore browser autoplay rejections until next user gesture
      });
    }

    this.unlocked = true;
    const now = ctx.currentTime;
    if (this.masterGain) {
      this.masterGain.gain.setTargetAtTime(this.enabled ? 0.78 : 0.0001, now, 0.14);
    }
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(enabled && this.unlocked ? 0.78 : 0.0001, now, 0.14);
  }

  public setModeProfile(baseFreq: number, dimness: number): void {
    this.baseFreq = baseFreq;
    this.modeCeiling = 0.68 + dimness * 0.32;
    if (!this.ctx || !this.oscRoot || !this.oscFifth || !this.oscOctave || !this.oscAir) {
      return;
    }
    const now = this.ctx.currentTime;
    this.oscRoot.frequency.setTargetAtTime(baseFreq * 2, now, 0.3);
    this.oscFifth.frequency.setTargetAtTime(baseFreq * 2 * 1.498, now, 0.3);
    this.oscOctave.frequency.setTargetAtTime(baseFreq * 4, now, 0.3);
    this.oscAir.frequency.setTargetAtTime(baseFreq * 4.5, now, 0.3);
  }

  public update(expansion: number, phase: RegulationPhase, isActive: boolean): void {
    if (!this.ctx || !this.unlocked || !this.enabled) return;
    const now = this.ctx.currentTime;
    const clamped = Math.max(0, Math.min(1, expansion));

    if (this.padGain && this.padFilter) {
      const targetPadGain = isActive
        ? (0.18 + clamped * 0.42) * this.modeCeiling
        : (0.045 + clamped * 0.04) * this.modeCeiling;
      const targetPadFreq = isActive ? 380 + clamped * 1450 : 340;
      const tau = phase === 'exhale' ? 0.25 : phase === 'hold' ? 0.2 : 0.14;

      this.padGain.gain.setTargetAtTime(targetPadGain, now, tau);
      this.padFilter.frequency.setTargetAtTime(targetPadFreq, now, tau);
    }

    if (this.washGain && this.washFilter) {
      let targetWashGain = 0.0001;
      let targetWashFreq = 460;

      if (phase === 'inhale' || phase === 'topUp') {
        targetWashGain = (0.16 + clamped * 0.36) * this.modeCeiling;
        targetWashFreq = 460 + clamped * 1120;
      } else if (phase === 'hold') {
        targetWashGain = 0.095 * this.modeCeiling;
        targetWashFreq = 920;
      } else if (phase === 'exhale') {
        targetWashGain = (0.06 + clamped * 0.38) * this.modeCeiling;
        targetWashFreq = 320 + clamped * 860;
      } else if (phase === 'scan') {
        targetWashGain = 0.075 * this.modeCeiling;
        targetWashFreq = 480 + clamped * 260;
      }

      this.washGain.gain.setTargetAtTime(targetWashGain, now, 0.18);
      this.washFilter.frequency.setTargetAtTime(targetWashFreq, now, 0.2);
    }

    // Subtle harmonic pitch bloom during inhale for organic tactile feedback
    if (this.oscRoot && this.oscFifth && this.oscOctave && this.oscAir) {
      const lift =
        phase === 'inhale' || phase === 'topUp'
          ? 1 + clamped * 0.036
          : phase === 'hold'
            ? 1.036
            : 1 + clamped * 0.015;
      this.oscRoot.frequency.setTargetAtTime(this.baseFreq * 2 * lift, now, 0.2);
      this.oscFifth.frequency.setTargetAtTime(this.baseFreq * 2 * 1.498 * lift, now, 0.2);
      this.oscOctave.frequency.setTargetAtTime(this.baseFreq * 4 * lift, now, 0.2);
      this.oscAir.frequency.setTargetAtTime(this.baseFreq * 4.5 * lift, now, 0.2);
    }
  }

  public triggerHeartbeat(strength = 0.65): void {
    if (!this.ctx || !this.unlocked || !this.enabled || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const amp = 0.22 * strength * this.modeCeiling;

    // Warm mid-bass woody pulse so it reads clearly on laptop speakers and headphones
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(165, now);
    osc.frequency.exponentialRampToValueAtTime(76, now + 0.19);

    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(amp, now + 0.018);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.26);

    osc.connect(env);
    env.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.28);
  }

  public triggerChime(pitchMultiplier = 1, duration = 4.2): void {
    if (!this.ctx || !this.unlocked || !this.enabled || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const fundamental = this.baseFreq * 3 * pitchMultiplier;

    const partials = [
      { ratio: 1.0, gain: 0.28, decay: duration },
      { ratio: 2.0, gain: 0.11, decay: duration * 0.72 },
      { ratio: 2.756, gain: 0.085, decay: duration * 0.52 },
    ];

    partials.forEach(({ ratio, gain, decay }) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const env = this.ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(fundamental * ratio, now);

      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(gain * this.modeCeiling, now + 0.024);
      env.gain.exponentialRampToValueAtTime(0.0001, now + decay);

      osc.connect(env);
      env.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + decay + 0.1);
    });
  }

  public triggerTopUpCue(): void {
    if (!this.ctx || !this.unlocked || !this.enabled || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(this.baseFreq * 4, now);
    osc.frequency.exponentialRampToValueAtTime(this.baseFreq * 5.0, now + 0.34);

    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.16 * this.modeCeiling, now + 0.035);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.58);

    osc.connect(env);
    env.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.62);
  }

  public triggerModeCue(): void {
    if (!this.ctx || !this.unlocked || !this.enabled || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(this.baseFreq * 3, now);

    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.11 * this.modeCeiling, now + 0.02);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.72);

    osc.connect(env);
    env.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.76);
  }

  public dispose(): void {
    try {
      this.oscRoot?.stop();
      this.oscFifth?.stop();
      this.oscOctave?.stop();
      this.oscAir?.stop();
      this.washSource?.stop();
      void this.ctx?.close();
    } catch {
      // Ignore cleanup errors on already-closed contexts.
    }
    this.ctx = null;
  }
}

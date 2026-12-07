// Procedural WebAudio stadium synthesizer (whistle, kicks, crossbar, crowd, goal sting).

export function createAudioEngine() {
  let ctx = null;
  let noiseBuffer = null;
  let muted = false;

  function ensureContext() {
    if (muted) return null;
    if (ctx) {
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      return ctx;
    }
    try {
      const AudioCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtor) return null;
      ctx = new AudioCtor();
      const sampleRate = ctx.sampleRate;
      const length = Math.floor(sampleRate * 1.4);
      noiseBuffer = ctx.createBuffer(1, length, sampleRate);
      const data = noiseBuffer.getChannelData(0);
      let seed = 1337;
      for (let i = 0; i < length; i += 1) {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        data[i] = (seed / 2147483648) - 1;
      }
      return ctx;
    } catch {
      return null;
    }
  }

  function playWhistle(kind = 'kickoff') {
    const audio = ensureContext();
    if (!audio) return;
    const now = audio.currentTime;
    const blasts =
      kind === 'fulltime'
        ? [
            { t: 0, dur: 0.16 },
            { t: 0.22, dur: 0.16 },
            { t: 0.44, dur: 0.42 },
          ]
        : kind === 'halftime'
          ? [
              { t: 0, dur: 0.18 },
              { t: 0.26, dur: 0.32 },
            ]
          : [{ t: 0, dur: 0.24 }];

    for (const blast of blasts) {
      const osc = audio.createOscillator();
      const lfo = audio.createOscillator();
      const lfoGain = audio.createGain();
      const gain = audio.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(2820, now + blast.t);
      lfo.frequency.setValueAtTime(36, now + blast.t);
      lfoGain.gain.setValueAtTime(95, now + blast.t);

      gain.gain.setValueAtTime(0.001, now + blast.t);
      gain.gain.linearRampToValueAtTime(0.11, now + blast.t + 0.02);
      gain.gain.setValueAtTime(0.095, now + blast.t + blast.dur - 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + blast.t + blast.dur);

      lfo.connect(lfoGain);
      lfoGain.connect(osc.frequency);
      osc.connect(gain);
      gain.connect(audio.destination);

      osc.start(now + blast.t);
      lfo.start(now + blast.t);
      osc.stop(now + blast.t + blast.dur + 0.02);
      lfo.stop(now + blast.t + blast.dur + 0.02);
    }
  }

  function playKick(kind = 'pass', power = 0.5) {
    const audio = ensureContext();
    if (!audio) return;
    const now = audio.currentTime;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    const peakFreq = kind === 'shot' ? 195 + power * 90 : kind === 'through' ? 165 : 145;
    const vol = kind === 'shot' ? 0.16 + power * 0.08 : 0.12;

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(peakFreq, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.11);

    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

    osc.connect(gain);
    gain.connect(audio.destination);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  function playCrossbar() {
    const audio = ensureContext();
    if (!audio) return;
    const now = audio.currentTime;
    const freqs = [590, 1185, 1790];
    for (let i = 0; i < freqs.length; i += 1) {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = i === 0 ? 'square' : 'sine';
      osc.frequency.setValueAtTime(freqs[i], now);
      gain.gain.setValueAtTime(0.075 / (i + 1), now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
      osc.connect(gain);
      gain.connect(audio.destination);
      osc.start(now);
      osc.stop(now + 0.45);
    }
    playCrowdNoise(0.55, 620, 0.11);
  }

  function playCrowdNoise(duration, centerFreq, peakGain) {
    const audio = ensureContext();
    if (!audio || !noiseBuffer) return;
    const now = audio.currentTime;
    const src = audio.createBufferSource();
    src.buffer = noiseBuffer;

    const filter = audio.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(centerFreq, now);
    filter.Q.setValueAtTime(0.9, now);

    const gain = audio.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(peakGain, now + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(audio.destination);
    src.start(now);
    src.stop(now + duration + 0.05);
  }

  function playGoalSting() {
    const audio = ensureContext();
    if (!audio) return;
    const now = audio.currentTime;
    const chord = [523.25, 659.25, 783.99, 1046.5];
    chord.forEach((freq, idx) => {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = 'sawtooth';
      const t0 = now + idx * 0.065;
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(0.001, t0);
      gain.gain.linearRampToValueAtTime(0.055, t0 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.62);
      osc.connect(gain);
      gain.connect(audio.destination);
      osc.start(t0);
      osc.stop(t0 + 0.66);
    });
    playCrowdNoise(1.3, 980, 0.14);
  }

  function playSave() {
    playKick('pass', 0.35);
    playCrowdNoise(0.45, 780, 0.07);
  }

  function playTackle() {
    playCrowdNoise(0.14, 420, 0.06);
  }

  function handleMatchEvent(event) {
    if (muted) return;
    if (event.type === 'whistle') playWhistle(event.kind);
    else if (event.type === 'kick') playKick(event.kind, event.power ?? 0.5);
    else if (event.type === 'crossbar' || event.type === 'post') playCrossbar();
    else if (event.type === 'goal') playGoalSting();
    else if (event.type === 'save') playSave();
    else if (event.type === 'tackle') playTackle();
  }

  return {
    unlock() {
      ensureContext();
    },
    isMuted() {
      return muted;
    },
    toggleMute() {
      muted = !muted;
      return muted;
    },
    handleMatchEvent,
  };
}

// DAWNLIGHT COURIER — synthesized WebAudio: engine hum, ring chime,
// mail-drop whistle, landing thud. No audio files, no network.
const DCAudio = (() => {
  let ctx = null, engine = null, engineGain = null, muted = false;

  function ensure() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return true; }
    const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
    if (!AC) return false;
    ctx = new AC();
    engine = ctx.createOscillator(); engine.type = 'sawtooth';
    const filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 420;
    engineGain = ctx.createGain(); engineGain.gain.value = 0;
    engine.connect(filter); filter.connect(engineGain); engineGain.connect(ctx.destination);
    engine.start();
    return true;
  }

  function setEngine(throttle, speed) {
    if (!ctx || !engine) return;
    engine.frequency.value = 55 + throttle * 85 + speed * 0.35;
    engineGain.gain.value = muted ? 0 : 0.018 + throttle * 0.035;
  }

  function tone(freq, dur, type = 'sine', vol = 0.16, slideTo = null, delay = 0) {
    if (!ensure() || muted) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator(), g = ctx.createGain();
    osc.type = type; osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    osc.connect(g); g.connect(ctx.destination);
    osc.start(t0); osc.stop(t0 + dur + 0.02);
  }

  return {
    unlock: ensure,
    setEngine,
    toggleMute() { muted = !muted; if (engineGain) engineGain.gain.value = 0; return muted; },
    get muted() { return muted; },
    ring(combo) { tone(660 + combo * 90, 0.35, 'sine', 0.2); tone(990 + combo * 90, 0.45, 'sine', 0.14, null, 0.07); },
    clip() { tone(180, 0.18, 'square', 0.12, 90); },
    drop() { tone(900, 0.7, 'sine', 0.1, 300); },
    delivered() { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.4, 'triangle', 0.18, null, i * 0.11)); },
    thud() { tone(90, 0.35, 'sine', 0.3, 45); },
    crash() { tone(220, 0.8, 'sawtooth', 0.22, 40); tone(70, 0.9, 'sine', 0.3, 35, 0.05); },
    stall() { tone(880, 0.14, 'square', 0.06); },
  };
})();
if (typeof module !== 'undefined') module.exports = DCAudio;

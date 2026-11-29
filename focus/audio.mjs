// Short tones and noise beds made in the browser. No audio files or libraries.

export function canUseAudio(scope = globalThis) {
  return typeof scope.AudioContext === "function" || typeof scope.webkitAudioContext === "function";
}

function contextFor(scope) {
  const Ctor = scope.AudioContext || scope.webkitAudioContext;
  if (!Ctor) return null;
  return new Ctor();
}

export function playCompletionTone(scope = globalThis) {
  const audio = contextFor(scope);
  if (!audio) return false;
  const start = audio.currentTime;
  [523.25, 659.25].forEach((frequency, index) => {
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = "sine";
    osc.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.05, start + index * 0.18 + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + index * 0.18 + 0.2);
    osc.connect(gain).connect(audio.destination);
    osc.start(start + index * 0.18);
    osc.stop(start + index * 0.18 + 0.22);
  });
  oscCleanup(audio);
  return true;
}

function oscCleanup(audio) {
  setTimeout(() => audio.close?.(), 1200);
}

export function createAmbient(kind, scope = globalThis) {
  const audio = contextFor(scope);
  if (!audio || kind === "none") return { supported: false, start() {}, stop() {}, setVolume() {} };
  const master = audio.createGain();
  master.gain.value = 0.4;
  master.connect(audio.destination);
  const noise = audio.createBufferSource();
  const buffer = audio.createBuffer(1, audio.sampleRate * 2, audio.sampleRate);
  const data = buffer.getChannelData(0);
  let last = 0;
  for (let i = 0; i < data.length; i += 1) {
    const white = Math.random() * 2 - 1;
    last = kind === "cafe" ? last * 0.98 + white * 0.02 : white;
    data[i] = kind === "white" ? white : last;
  }
  noise.buffer = buffer;
  noise.loop = true;
  const filter = audio.createBiquadFilter();
  filter.type = kind === "rain" || kind === "forest" ? "lowpass" : "highpass";
  filter.frequency.value = kind === "rain" ? 900 : kind === "forest" ? 1400 : kind === "cafe" ? 400 : 2000;
  noise.connect(filter).connect(master);
  let chirpTimer = 0;
  return {
    supported: true,
    async start() {
      if (audio.state === "suspended") await audio.resume();
      try { noise.start(); } catch { /* already started */ }
      if (kind === "forest") {
        chirpTimer = setInterval(() => {
          const osc = audio.createOscillator();
          const gain = audio.createGain();
          osc.frequency.value = 1400 + Math.random() * 800;
          gain.gain.value = 0.012;
          osc.connect(gain).connect(master);
          osc.start();
          osc.stop(audio.currentTime + 0.08);
        }, 2400);
      }
    },
    stop() {
      clearInterval(chirpTimer);
      try { noise.stop(); } catch { /* already stopped */ }
      audio.close?.();
    },
    setVolume(volume) {
      master.gain.value = Math.min(1, Math.max(0, Number(volume) || 0));
    },
  };
}

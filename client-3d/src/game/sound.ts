let ctx: AudioContext | null = null;
let muted = false;

function getCtx(): AudioContext | null {
  if (muted || typeof window === 'undefined') return null;
  if (!ctx) {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (AC) ctx = new AC();
  }
  if (ctx && ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
  return ctx;
}

function playClip(path: string, volume = 0.65) {
  if (muted || typeof Audio === 'undefined') return;
  try {
    const audio = new Audio(path);
    audio.volume = volume;
    audio.play().catch(() => {});
  } catch {
    // ignore autoplay restriction
  }
}

export const SoundFX = {
  setMuted(value: boolean) {
    muted = value;
  },
  isMuted() {
    return muted;
  },
  playClick() {
    const ac = getCtx();
    if (!ac) return;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, ac.currentTime);
    osc.frequency.exponentialRampToValueAtTime(260, ac.currentTime + 0.045);
    gain.gain.setValueAtTime(0.08, ac.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.05);
    osc.connect(gain).connect(ac.destination);
    osc.start();
    osc.stop(ac.currentTime + 0.055);
  },
  playTilePlace(slam = false) {
    const ac = getCtx();
    if (!ac) return;
    const now = ac.currentTime;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = slam ? 'sawtooth' : 'sine';
    osc.frequency.setValueAtTime(slam ? 160 : 280, now);
    osc.frequency.exponentialRampToValueAtTime(slam ? 42 : 70, now + (slam ? 0.16 : 0.08));
    gain.gain.setValueAtTime(slam ? 0.24 : 0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (slam ? 0.18 : 0.09));
    osc.connect(gain).connect(ac.destination);
    osc.start(now);
    osc.stop(now + (slam ? 0.2 : 0.1));
  },
  playPassKnock() {
    playClip('/audio/tuk_tuk.mp3', 0.65);
  },
  playOutcome(type: string) {
    if (type === 'polo') playClip('/audio/polo.mp3', 0.72);
    else if (type === 'kandang') playClip('/audio/kandang.mp3', 0.72);
    else if (type === 'ceki') playClip('/audio/ceki_palang_bentor.mp3', 0.72);
  },
};

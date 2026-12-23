(function (root) {
  'use strict';

  const PREF_KEY = 'domino-audio-v1';

  const DEFAULT_PREFS = {
    muted: false,
    sfxEnabled: true,
    sfxVolume: 0.85,
    bgmEnabled: true,
    bgmVolume: 0.36,
    bgmStyle: 'lounge', // 'lounge' | 'warkop'
  };

  let prefs = loadPrefs();
  let ctx = null;
  let masterGain = null;
  let sfxBus = null;
  let bgmBus = null;
  let bgmFilter = null;
  let noiseBuffer = null;
  let unlocked = false;
  let bgmWanted = false;
  let bgmTimer = null;
  let nextStepTime = 0;
  let stepIndex = 0;

  function clamp(n, min, max) {
    return Math.min(max, Math.max(min, n));
  }

  function loadPrefs() {
    try {
      const raw = localStorage.getItem(PREF_KEY);
      if (!raw) return { ...DEFAULT_PREFS };
      const parsed = JSON.parse(raw);
      return {
        muted: Boolean(parsed.muted),
        sfxEnabled: parsed.sfxEnabled !== false,
        sfxVolume: clamp(Number(parsed.sfxVolume ?? DEFAULT_PREFS.sfxVolume) || 0, 0, 1),
        bgmEnabled: parsed.bgmEnabled !== false,
        bgmVolume: clamp(Number(parsed.bgmVolume ?? DEFAULT_PREFS.bgmVolume) || 0, 0, 1),
        bgmStyle: parsed.bgmStyle === 'warkop' ? 'warkop' : 'lounge',
      };
    } catch {
      return { ...DEFAULT_PREFS };
    }
  }

  function savePrefs() {
    try {
      localStorage.setItem(PREF_KEY, JSON.stringify(prefs));
    } catch {
      // Ignore storage errors.
    }
  }

  function ensureContext() {
    if (ctx) return ctx;
    const AudioCtx = root.AudioContext || root.webkitAudioContext;
    if (!AudioCtx) return null;

    ctx = new AudioCtx();

    // Warm master limiter/compressor so SFX + BGM never clip on mobile speakers
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 18;
    comp.ratio.value = 4;
    comp.attack.value = 0.004;
    comp.release.value = 0.16;

    masterGain = ctx.createGain();
    masterGain.gain.value = prefs.muted ? 0 : 1;

    // SFX bus with subtle table-room warmth (tiny 28ms reflection)
    sfxBus = ctx.createGain();
    sfxBus.gain.value = prefs.sfxEnabled ? prefs.sfxVolume : 0;

    const roomDelay = ctx.createDelay(0.1);
    roomDelay.delayTime.value = 0.026;
    const roomFilter = ctx.createBiquadFilter();
    roomFilter.type = 'lowpass';
    roomFilter.frequency.value = 1800;
    const roomGain = ctx.createGain();
    roomGain.gain.value = 0.14;

    sfxBus.connect(masterGain);
    sfxBus.connect(roomDelay);
    roomDelay.connect(roomFilter);
    roomFilter.connect(roomGain);
    roomGain.connect(masterGain);

    // BGM bus with warm lounge lowpass filter so music stays cozy behind SFX
    bgmBus = ctx.createGain();
    bgmBus.gain.value = prefs.bgmEnabled && !prefs.muted ? prefs.bgmVolume * 0.42 : 0;

    bgmFilter = ctx.createBiquadFilter();
    bgmFilter.type = 'lowpass';
    bgmFilter.frequency.value = 2300;
    bgmFilter.Q.value = 0.7;

    bgmBus.connect(bgmFilter);
    bgmFilter.connect(masterGain);

    masterGain.connect(comp);
    comp.connect(ctx.destination);

    // Pre-generate 1.5s white noise buffer for tactile tile clacks & jazz brushes
    const len = Math.floor(ctx.sampleRate * 1.5);
    noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }

    return ctx;
  }

  function applyVolumes(rampSec = 0.08) {
    if (!ctx || !masterGain || !sfxBus || !bgmBus) return;
    const now = ctx.currentTime;
    const targetMaster = prefs.muted ? 0 : 1;
    const targetSfx = prefs.sfxEnabled ? prefs.sfxVolume : 0;
    const targetBgm = prefs.bgmEnabled && !prefs.muted && bgmWanted ? prefs.bgmVolume * 0.42 : 0;

    masterGain.gain.cancelScheduledValues(now);
    masterGain.gain.setTargetAtTime(targetMaster, now, rampSec);

    sfxBus.gain.cancelScheduledValues(now);
    sfxBus.gain.setTargetAtTime(targetSfx, now, rampSec);

    bgmBus.gain.cancelScheduledValues(now);
    bgmBus.gain.setTargetAtTime(targetBgm, now, rampSec * 1.5);
  }

  function duckBgm(durationSec = 1.4, factor = 0.35) {
    if (!ctx || !bgmBus || !prefs.bgmEnabled || prefs.muted || !bgmWanted) return;
    const now = ctx.currentTime;
    const base = prefs.bgmVolume * 0.42;
    bgmBus.gain.cancelScheduledValues(now);
    bgmBus.gain.setTargetAtTime(base * factor, now, 0.04);
    bgmBus.gain.setTargetAtTime(base, now + durationSec, 0.28);
  }

  function unlock() {
    const ac = ensureContext();
    if (!ac) return;
    if (ac.state === 'suspended') {
      ac.resume().catch(() => {});
    }
    unlocked = true;
    preloadVoiceClips();
    applyVolumes(0.05);
    if (bgmWanted && prefs.bgmEnabled && !prefs.muted) {
      startBgmScheduler();
    }
  }

  function canPlaySfx() {
    if (prefs.muted || !prefs.sfxEnabled || prefs.sfxVolume <= 0.001) return false;
    const ac = ensureContext();
    if (!ac) return false;
    if (ac.state === 'suspended') {
      ac.resume().catch(() => {});
    }
    return true;
  }

  function midiToFreq(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  function randJitter(pct = 0.04) {
    return 1 + (Math.random() * 2 - 1) * pct;
  }

  /* =========================================================
   * Sound Synthesis Primitives
   * ========================================================= */
  function playNoiseBurst(at, duration, filterFreq, q, gainAmt, filterType = 'bandpass', dest = sfxBus) {
    if (!ctx || !noiseBuffer || !dest) return;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(filterFreq, at);
    filter.Q.setValueAtTime(q, at);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gainAmt), at + Math.min(0.004, duration * 0.25));
    g.gain.exponentialRampToValueAtTime(0.0001, at + duration);

    src.connect(filter);
    filter.connect(g);
    g.connect(dest);

    const offset = Math.random() * 0.8;
    src.start(at, offset, duration + 0.02);
  }

  function playTone(at, freq, duration, opts = {}) {
    if (!ctx) return;
    const {
      type = 'sine',
      gain = 0.16,
      attack = 0.006,
      endFreq = null,
      dest = sfxBus,
      detune = 0,
      filterFreq = null,
    } = opts;
    if (!dest) return;

    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, at);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), at + duration);
    }
    if (detune) osc.detune.setValueAtTime(detune, at);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, gain), at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + duration);

    if (filterFreq) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.setValueAtTime(filterFreq, at);
      osc.connect(f);
      f.connect(g);
    } else {
      osc.connect(g);
    }

    g.connect(dest);
    osc.start(at);
    osc.stop(at + duration + 0.03);
  }

  function playRhodesNote(at, midi, duration, velocity = 0.12, dest = bgmBus) {
    if (!ctx || !dest) return;
    const freq = midiToFreq(midi);
    // Warm fundamental + gentle bell-like 2nd/3rd partial
    playTone(at, freq, duration, {
      type: 'sine',
      gain: velocity,
      attack: 0.012,
      dest,
    });
    playTone(at, freq * 2, duration * 0.65, {
      type: 'sine',
      gain: velocity * 0.24,
      attack: 0.006,
      detune: 2.5,
      dest,
    });
    playTone(at, freq * 3, Math.min(0.18, duration * 0.25), {
      type: 'triangle',
      gain: velocity * 0.07,
      attack: 0.003,
      dest,
    });
  }

  function playPluckNote(at, midi, duration, velocity = 0.13, dest = bgmBus) {
    if (!ctx || !dest) return;
    const freq = midiToFreq(midi);
    playTone(at, freq, duration, {
      type: 'triangle',
      gain: velocity,
      attack: 0.004,
      filterFreq: 1650,
      dest,
    });
    playTone(at, freq * 2, Math.min(0.14, duration * 0.4), {
      type: 'sine',
      gain: velocity * 0.18,
      attack: 0.003,
      dest,
    });
  }

  function haptic(pattern) {
    if (prefs.muted || !prefs.sfxEnabled) return;
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(pattern);
      } catch {
        // Ignore unsupported vibrate errors.
      }
    }
  }

  /* =========================================================
   * Tactile Domino Sound Effects (SFX)
   * ========================================================= */
  function playTilePlace(options = {}) {
    const { isDouble = false, isOpening = false, isFinishing = false } = options;
    const isHeavy = isDouble || isOpening || isFinishing;
    haptic(isFinishing ? [28, 18, 48, 22, 32] : isHeavy ? [14, 18, 18] : [12, 8]);
    if (!canPlaySfx()) return;
    const now = ctx.currentTime + 0.002;
    const j = randJitter(0.05);

    if (isFinishing) {
      // EPIC Warkop "GEBRAK MEJA!" finishing card slam
      duckBgm(1.2, 0.28);
      // 1. Explosive ivory/resin crack ("PLAK-BRAK!")
      playNoiseBurst(now, 0.052, 2250 * j, 1.4, 0.62);
      playNoiseBurst(now + 0.004, 0.032, 1020 * j, 1.2, 0.48);
      playTone(now, 1520 * j, 0.048, { type: 'triangle', endFreq: 420, gain: 0.28, attack: 0.001 });
      playTone(now, 680 * j, 0.068, { type: 'triangle', endFreq: 185, gain: 0.34, attack: 0.001 });
      playTone(now, 3320 * j, 0.026, { type: 'sine', gain: 0.14, attack: 0.001 });

      // 2. Massive wooden table sub-bass boom ("DUUUM!")
      playTone(now + 0.001, 158 * j, 0.22, { type: 'sine', endFreq: 30, gain: 0.62, attack: 0.001 });
      playTone(now + 0.003, 94 * j, 0.26, { type: 'sine', endFreq: 26, gain: 0.48, attack: 0.002 });
      playNoiseBurst(now + 0.005, 0.16, 260, 0.85, 0.28, 'lowpass');

      // 3. Neighboring domino tiles rattling across the table from the shockwave!
      [0.038, 0.072, 0.114, 0.162].forEach((offset, idx) => {
        const decay = 1 - idx * 0.2;
        playNoiseBurst(now + offset, 0.017, (2350 + idx * 210) * j, 2.8, 0.18 * decay);
        playTone(now + offset, (1680 - idx * 120) * j, 0.02, { type: 'triangle', gain: 0.075 * decay, attack: 0.001 });
      });

      // 4. Triumphant golden chime shimmer on landing
      playRhodesNote(now + 0.022, 79, 0.42, 0.14, sfxBus);
      playRhodesNote(now + 0.055, 86, 0.46, 0.12, sfxBus);
      return;
    }

    // 1. Sharp ivory/resin "PLAK" slap crack transient
    playNoiseBurst(now, isHeavy ? 0.036 : 0.03, 2850 * j, 1.8, isHeavy ? 0.39 : 0.32);
    playNoiseBurst(now, 0.016, 1180 * j, 1.4, isHeavy ? 0.28 : 0.22);
    playTone(now, (isHeavy ? 1620 : 1820) * j, 0.034, { type: 'triangle', gain: isHeavy ? 0.18 : 0.14, attack: 0.001 });
    playTone(now, 740 * j, 0.042, { type: 'triangle', endFreq: 260, gain: isHeavy ? 0.2 : 0.15, attack: 0.001 });
    playTone(now, 3180 * j, 0.018, { type: 'sine', gain: isHeavy ? 0.09 : 0.075, attack: 0.001 });

    // 2. Deep felt-on-wood "GEBRAK" table body thud
    playTone(now + 0.001, (isHeavy ? 190 : 208) * j, isHeavy ? 0.11 : 0.085, {
      type: 'sine',
      endFreq: isHeavy ? 48 : 58,
      gain: isHeavy ? 0.4 : 0.33,
      attack: 0.001,
    });
    if (isHeavy) {
      playTone(now + 0.002, 112 * j, 0.125, {
        type: 'sine',
        endFreq: 38,
        gain: 0.24,
        attack: 0.002,
      });
    }

    // 3. Subtle secondary settle micro-click (authentic domino bounce/resonance)
    playNoiseBurst(now + 0.024, 0.018, 2120 * j, 3.0, isHeavy ? 0.14 : 0.11);

    // 4. Extra golden shimmer on Balak / opening tile
    if (isHeavy) {
      playRhodesNote(now + 0.016, isOpening ? 74 : 79, 0.26, 0.08, sfxBus);
    }
  }

  function playTileSelect() {
    haptic(6);
    if (!canPlaySfx()) return;
    const now = ctx.currentTime + 0.002;
    const j = randJitter(0.06);
    playNoiseBurst(now, 0.016, 3600 * j, 3.2, 0.14);
    playTone(now, 1480 * j, 0.03, { type: 'sine', endFreq: 1920 * j, gain: 0.08, attack: 0.002 });
  }

  function playTileShuffle() {
    if (!canPlaySfx()) return;
    const now = ctx.currentTime + 0.01;
    const count = 7;
    for (let i = 0; i < count; i += 1) {
      const t = now + i * 0.048 + Math.random() * 0.012;
      const pitch = 0.9 + i * 0.04 + Math.random() * 0.05;
      playNoiseBurst(t, 0.022, 2600 * pitch, 2.5, 0.14 + (i % 2) * 0.04);
      playTone(t, 1550 * pitch, 0.022, { type: 'triangle', gain: 0.06, attack: 0.002 });
      playTone(t + 0.002, 180 * pitch, 0.036, { type: 'sine', endFreq: 90, gain: 0.09, attack: 0.002 });
    }
  }

  function playCardDealTick(step = 0) {
    if (!canPlaySfx()) return;
    const now = ctx.currentTime + 0.002;
    const pitch = 0.94 + ((step % 7) * 0.022);
    playNoiseBurst(now, 0.014, 3200 * pitch, 2.8, 0.095);
    playTone(now, 1280 * pitch, 0.018, { type: 'triangle', gain: 0.042, attack: 0.001 });
  }

  function playCardFlip(idx = 0) {
    if (!canPlaySfx()) return;
    const now = ctx.currentTime + 0.002;
    const pitch = 0.95 + idx * 0.045;
    playNoiseBurst(now, 0.024, 3900 * pitch, 2.1, 0.11);
    playTone(now, 1460 * pitch, 0.032, { type: 'sine', endFreq: 2100 * pitch, gain: 0.055, attack: 0.002 });
  }

  function playTurnNotify() {
    haptic(12);
    if (!canPlaySfx()) return;
    const now = ctx.currentTime + 0.005;
    playRhodesNote(now, 74, 0.22, 0.11, sfxBus); // D5
    playRhodesNote(now + 0.085, 81, 0.3, 0.13, sfxBus); // A5
  }

  function playPassAlert() {
    haptic([18, 28, 18]);
    if (!canPlaySfx()) return;
    const now = ctx.currentTime + 0.005;
    playTone(now, 330, 0.12, { type: 'triangle', endFreq: 280, gain: 0.11, attack: 0.004 });
    playTone(now + 0.11, 262, 0.18, { type: 'triangle', endFreq: 220, gain: 0.12, attack: 0.004 });
  }

  const VOICE_URLS = {
    tuk_tuk: 'audio/tuk_tuk.mp3',
    ceki_palang_bentor: 'audio/ceki_palang_bentor.mp3',
    polo: 'audio/polo.mp3',
    kandang: 'audio/kandang.mp3',
  };
  const voiceBuffers = {};
  let voicePreloadStarted = false;

  function preloadVoiceClips() {
    if (voicePreloadStarted || typeof fetch !== 'function') return;
    voicePreloadStarted = true;
    Object.entries(VOICE_URLS).forEach(([key, url]) => {
      fetch(url)
        .then((res) => (res.ok ? res.arrayBuffer() : null))
        .then((arr) => {
          if (!arr || !ctx) return null;
          return ctx.decodeAudioData(arr.slice(0));
        })
        .then((decoded) => {
          if (decoded) voiceBuffers[key] = decoded;
        })
        .catch(() => {});
    });
  }

  function playVoiceClip(key, delaySec = 0.04, gainScale = 1.15) {
    if (!VOICE_URLS[key] || prefs.muted || !prefs.sfxEnabled) return;
    const vol = Math.min(1, Math.max(0, prefs.sfxVolume * gainScale));
    if (ctx && sfxBus && voiceBuffers[key]) {
      try {
        const src = ctx.createBufferSource();
        src.buffer = voiceBuffers[key];
        const g = ctx.createGain();
        g.gain.setValueAtTime(gainScale, ctx.currentTime + delaySec);
        src.connect(g);
        g.connect(sfxBus);
        src.start(ctx.currentTime + delaySec);
        return;
      } catch {
        // Fallback to HTMLAudioElement below.
      }
    }
    if (typeof Audio !== 'undefined') {
      try {
        const a = new Audio(VOICE_URLS[key]);
        a.volume = vol;
        window.setTimeout(() => {
          a.play().catch(() => {});
        }, Math.round(delaySec * 1000));
      } catch {
        // Ignore audio fallback errors.
      }
    }
  }

  function playPassKnock() {
    haptic([12, 45, 12]);
    if (!canPlaySfx()) return;
    // Authentic Indonesian domino double table-knock + "TUK TUK!" voice SFX
    const now = ctx.currentTime + 0.002;
    [0, 0.115].forEach((offset, idx) => {
      const t = now + offset;
      const f = idx === 0 ? 195 : 172;
      playNoiseBurst(t, 0.02, 950, 1.8, 0.18);
      playTone(t, f, 0.065, { type: 'sine', endFreq: 72, gain: 0.22, attack: 0.002 });
      playTone(t, f * 2.4, 0.028, { type: 'triangle', gain: 0.055, attack: 0.002 });
    });
    playVoiceClip('tuk_tuk', 0.05, 1.15);
  }

  function playCountdownTick(urgent = false) {
    if (!canPlaySfx()) return;
    const now = ctx.currentTime + 0.002;
    playTone(now, urgent ? 980 : 760, 0.045, {
      type: 'triangle',
      gain: urgent ? 0.1 : 0.06,
      attack: 0.002,
    });
  }

  function playUiClick() {
    if (!canPlaySfx()) return;
    const now = ctx.currentTime + 0.002;
    const j = randJitter(0.05);
    playNoiseBurst(now, 0.012, 2600 * j, 2.5, 0.08);
    playTone(now, 920 * j, 0.026, { type: 'sine', endFreq: 640, gain: 0.065, attack: 0.002 });
  }

  function playSeatPick() {
    if (!canPlaySfx()) return;
    const now = ctx.currentTime + 0.004;
    playRhodesNote(now, 69, 0.16, 0.11, sfxBus); // A4
    playRhodesNote(now + 0.065, 76, 0.24, 0.13, sfxBus); // E5
  }

  function playEmotePop() {
    if (!canPlaySfx()) return;
    const now = ctx.currentTime + 0.003;
    playTone(now, 540, 0.075, { type: 'sine', endFreq: 880, gain: 0.11, attack: 0.004 });
    playRhodesNote(now + 0.055, 84, 0.16, 0.08, sfxBus);
  }

  function playScoreWin(type, points = 1) {
    if (!canPlaySfx()) return;
    const now = ctx.currentTime + 0.01;
    const kind = String(type || 'biasa').toLowerCase();

    if (kind === 'polo' || points >= 3) {
      duckBgm(1.9, 0.24);
      // Grand +3 POLO jackpot golden fanfare + "POLO!" voice SFX
      playVoiceClip('polo', 0.04, 1.25);
      const notes = [65, 69, 72, 76, 77, 81, 84, 89];
      notes.forEach((m, i) => {
        playRhodesNote(now + i * 0.065, m, 0.55, 0.12 + (i === notes.length - 1 ? 0.05 : 0), sfxBus);
      });
      // Golden shimmer chord at climax
      [65, 69, 72, 76, 81].forEach((m) => {
        playRhodesNote(now + 0.46, m, 1.15, 0.1, sfxBus);
      });
      playNoiseBurst(now + 0.44, 0.25, 5800, 1.2, 0.07, 'highpass');
      return;
    }

    if (kind === 'kandang') {
      duckBgm(1.6, 0.26);
      // Dramatic lock thud + resolving triad + "KANDANG!" voice SFX
      playVoiceClip('kandang', 0.06, 1.25);
      playTone(now, 150, 0.14, { type: 'sine', endFreq: 55, gain: 0.26, attack: 0.003 });
      playNoiseBurst(now + 0.02, 0.04, 2400, 3.0, 0.15);
      [69, 72, 76, 81].forEach((m, i) => {
        playRhodesNote(now + 0.14 + i * 0.075, m, 0.52, 0.12, sfxBus);
      });
      return;
    }

    if (kind === 'ceki' || points === 2) {
      duckBgm(1.6, 0.28);
      // Sparkling casino Ceki arpeggio + "CEKI PALANG BENTOR!" voice SFX for Ceki +2
      if (points >= 2) {
        playVoiceClip('ceki_palang_bentor', 0.04, 1.25);
      }
      [65, 69, 72, 77, 81].forEach((m, i) => {
        playRhodesNote(now + i * 0.06, m, 0.48, 0.12, sfxBus);
      });
      playRhodesNote(now + 0.34, 84, 0.65, 0.13, sfxBus);
      return;
    }

    // Standard +1 Biasa win
    duckBgm(1.0, 0.45);
    [65, 69, 72, 76].forEach((m, i) => {
      playRhodesNote(now + i * 0.07, m, 0.36, 0.12, sfxBus);
    });
  }

  function playSetWin() {
    if (!canPlaySfx()) return;
    duckBgm(2.2, 0.25);
    const now = ctx.currentTime + 0.015;
    // Celebratory 2-step lounge fanfare
    const chord1 = [65, 69, 72, 76]; // Fmaj7
    const chord2 = [67, 71, 74, 79]; // G6
    const chord3 = [69, 72, 76, 81, 84]; // Am/C shimmer -> Fmaj9 resolve
    chord1.forEach((m) => playRhodesNote(now, m, 0.34, 0.11, sfxBus));
    chord2.forEach((m) => playRhodesNote(now + 0.24, m, 0.34, 0.12, sfxBus));
    chord3.forEach((m, idx) => playRhodesNote(now + 0.48 + idx * 0.035, m, 1.15, 0.13, sfxBus));
  }

  function playRoundLose() {
    if (!canPlaySfx()) return;
    duckBgm(1.0, 0.45);
    const now = ctx.currentTime + 0.01;
    // Soft classy jazz descending cadence (never harsh)
    [69, 67, 64, 62].forEach((m, i) => {
      playRhodesNote(now + i * 0.11, m, 0.34, 0.1, sfxBus);
    });
  }

  /* =========================================================
   * Procedural Cozy Casino-Lounge & Acoustic BGM Engine
   * ========================================================= */
  // 16-bar Jazz Lounge progression (F Major / D Minor — warm & smooth)
  const LOUNGE_BARS = [
    { bass: [41, 45, 48, 46], chord: [53, 57, 60, 64], fill: [69, 72] }, // Fmaj7
    { bass: [38, 41, 45, 43], chord: [50, 53, 57, 62], fill: [null, 67] }, // Dm9
    { bass: [43, 46, 50, 48], chord: [55, 58, 62, 65], fill: [70, null] }, // Gm7
    { bass: [48, 46, 45, 43], chord: [52, 58, 62, 67], fill: [69, 67] }, // C9
    { bass: [41, 45, 48, 49], chord: [53, 57, 60, 64], fill: [null, 72] }, // Fmaj7
    { bass: [45, 43, 41, 40], chord: [55, 58, 61, 64], fill: [70, 69] }, // A7b9
    { bass: [38, 45, 41, 43], chord: [50, 53, 57, 64], fill: [67, null] }, // Dm9
    { bass: [43, 47, 50, 48], chord: [53, 57, 59, 62], fill: [null, 69] }, // G9
    { bass: [46, 50, 53, 52], chord: [58, 62, 65, 69], fill: [74, 72] }, // Bbmaj7
    { bass: [45, 48, 52, 50], chord: [57, 60, 64, 67], fill: [null, 69] }, // Am7
    { bass: [43, 46, 50, 47], chord: [55, 58, 62, 65], fill: [67, 70] }, // Gm7
    { bass: [48, 50, 52, 46], chord: [58, 62, 65, 67], fill: [null, 65] }, // C9sus4
    { bass: [45, 48, 52, 49], chord: [57, 60, 64, 67], fill: [72, null] }, // Am7
    { bass: [50, 48, 46, 45], chord: [54, 57, 60, 63], fill: [69, 67] }, // D7b9
    { bass: [43, 46, 50, 48], chord: [55, 58, 62, 65], fill: [65, 67] }, // Gm7
    { bass: [48, 46, 43, 40], chord: [52, 58, 62, 69], fill: [null, 64] }, // C13
  ];

  // 8-bar Cozy Acoustic / Warkop progression (C Major — bright, chill, plucked)
  const WARKOP_BARS = [
    { bass: [48, 55], chord: [60, 64, 67, 71], arp: [72, 76, 79, 76] }, // Cmaj7
    { bass: [45, 52], chord: [57, 60, 64, 67], arp: [72, 74, 76, 72] }, // Am7
    { bass: [41, 48], chord: [53, 57, 60, 64], arp: [69, 72, 76, 72] }, // Fmaj7
    { bass: [43, 50], chord: [55, 59, 62, 64], arp: [71, 74, 79, 74] }, // G6
    { bass: [48, 52], chord: [60, 64, 67, 71], arp: [76, 79, 81, 79] }, // Cmaj7
    { bass: [40, 47], chord: [55, 59, 62, 67], arp: [74, 76, 71, 74] }, // Em7
    { bass: [41, 48], chord: [53, 57, 60, 62], arp: [72, 69, 67, 69] }, // F6/9
    { bass: [43, 47], chord: [55, 59, 62, 65], arp: [71, 74, 76, 71] }, // G7
  ];

  function scheduleLoungeStep(step, t, stepDur) {
    const barIdx = Math.floor(step / 8) % LOUNGE_BARS.length;
    const sub = step % 8; // 8 eighth-notes per bar
    const bar = LOUNGE_BARS[barIdx];
    // Subtle jazz swing on offbeat eighth notes
    const swingOffset = sub % 2 === 1 ? stepDur * 0.22 : 0;
    const at = t + swingOffset;

    // 1. Soft upright walking bass on quarter notes (0, 2, 4, 6)
    if (sub % 2 === 0) {
      const bassNote = bar.bass[sub / 2];
      playTone(at, midiToFreq(bassNote), stepDur * 1.85, {
        type: 'triangle',
        gain: 0.22,
        attack: 0.015,
        filterFreq: 340,
        dest: bgmBus,
      });
    }

    // 2. Warm Rhodes jazz chord comping (beat 1 + syncopated beat 2.5 or 4)
    if (sub === 0) {
      bar.chord.forEach((m, idx) => {
        playRhodesNote(at + idx * 0.018, m, stepDur * 3.8, 0.075, bgmBus);
      });
    } else if (sub === 3 && barIdx % 2 === 0) {
      bar.chord.slice(1).forEach((m, idx) => {
        playRhodesNote(at + idx * 0.012, m, stepDur * 1.9, 0.055, bgmBus);
      });
    } else if (sub === 6 && barIdx % 2 === 1) {
      bar.chord.slice(0, 3).forEach((m, idx) => {
        playRhodesNote(at + idx * 0.012, m, stepDur * 1.4, 0.05, bgmBus);
      });
    }

    // 3. Sparse tasteful top melody bell
    if (sub === 4 && bar.fill[0]) {
      playRhodesNote(at, bar.fill[0], stepDur * 2.2, 0.052, bgmBus);
    } else if (sub === 7 && bar.fill[1]) {
      playRhodesNote(at, bar.fill[1], stepDur * 1.7, 0.048, bgmBus);
    }

    // 4. Ultra-soft jazz brush hi-hat & subtle wood rim
    if (sub === 0 || sub === 2 || sub === 3 || sub === 6) {
      const isAccent = sub === 2 || sub === 6;
      playNoiseBurst(at, isAccent ? 0.055 : 0.032, 6200, 1.6, isAccent ? 0.045 : 0.025, 'highpass', bgmBus);
    }
    if (sub === 4 && barIdx % 2 === 1) {
      playTone(at, 680, 0.02, { type: 'triangle', gain: 0.028, attack: 0.002, dest: bgmBus });
    }
  }

  function scheduleWarkopStep(step, t, stepDur) {
    const barIdx = Math.floor(step / 8) % WARKOP_BARS.length;
    const sub = step % 8;
    const bar = WARKOP_BARS[barIdx];

    // Warm acoustic bass on beat 1 & 3
    if (sub === 0 || sub === 4) {
      const bNote = bar.bass[sub === 0 ? 0 : 1];
      playTone(t, midiToFreq(bNote), stepDur * 3.1, {
        type: 'triangle',
        gain: 0.19,
        attack: 0.012,
        filterFreq: 380,
        dest: bgmBus,
      });
    }

    // Gentle strummed acoustic chord on beat 1 & offbeat 5
    if (sub === 0) {
      bar.chord.forEach((m, idx) => {
        playPluckNote(t + idx * 0.022, m, stepDur * 3.4, 0.072, bgmBus);
      });
    } else if (sub === 5) {
      bar.chord.slice(1).forEach((m, idx) => {
        playPluckNote(t + idx * 0.015, m, stepDur * 1.6, 0.048, bgmBus);
      });
    }

    // Soft kalimba/marimba pluck pattern
    if (sub === 2 || sub === 4 || sub === 6 || sub === 7) {
      const idxMap = { 2: 0, 4: 1, 6: 2, 7: 3 };
      const note = bar.arp[idxMap[sub]];
      if (note && (sub !== 7 || barIdx % 2 === 0)) {
        playPluckNote(t, note, stepDur * 1.5, 0.052, bgmBus);
      }
    }

    // Light cozy shaker
    if (sub % 2 === 0) {
      playNoiseBurst(t, 0.028, 7200, 1.2, sub === 0 ? 0.032 : 0.018, 'highpass', bgmBus);
    }
  }

  function schedulerTick() {
    if (!ctx || !bgmWanted || !prefs.bgmEnabled || prefs.muted || document.hidden) return;
    if (ctx.state !== 'running') return;

    const bpm = prefs.bgmStyle === 'warkop' ? 92 : 84;
    const stepDur = 60 / bpm / 2; // eighth note duration
    const lookahead = 0.28;

    if (nextStepTime < ctx.currentTime - 0.5) {
      nextStepTime = ctx.currentTime + 0.06;
    }

    while (nextStepTime < ctx.currentTime + lookahead) {
      if (prefs.bgmStyle === 'warkop') {
        scheduleWarkopStep(stepIndex, nextStepTime, stepDur);
      } else {
        scheduleLoungeStep(stepIndex, nextStepTime, stepDur);
      }
      nextStepTime += stepDur;
      stepIndex += 1;
    }
  }

  function startBgmScheduler() {
    if (!ctx || bgmTimer !== null) return;
    nextStepTime = ctx.currentTime + 0.08;
    bgmTimer = root.setInterval(schedulerTick, 110);
  }

  function stopBgmScheduler() {
    if (bgmTimer !== null) {
      root.clearInterval(bgmTimer);
      bgmTimer = null;
    }
  }

  function setBgmActive(active) {
    bgmWanted = Boolean(active);
    if (!ctx) return;
    applyVolumes(0.25);
    if (bgmWanted && prefs.bgmEnabled && !prefs.muted && unlocked) {
      startBgmScheduler();
    } else if (!bgmWanted || !prefs.bgmEnabled || prefs.muted) {
      stopBgmScheduler();
    }
  }

  /* =========================================================
   * Public Preferences API
   * ========================================================= */
  function getPrefs() {
    return { ...prefs };
  }

  function updatePrefs(patch = {}) {
    if (typeof patch.muted === 'boolean') prefs.muted = patch.muted;
    if (typeof patch.sfxEnabled === 'boolean') prefs.sfxEnabled = patch.sfxEnabled;
    if (patch.sfxVolume !== undefined) prefs.sfxVolume = clamp(Number(patch.sfxVolume) || 0, 0, 1);
    if (typeof patch.bgmEnabled === 'boolean') prefs.bgmEnabled = patch.bgmEnabled;
    if (patch.bgmVolume !== undefined) prefs.bgmVolume = clamp(Number(patch.bgmVolume) || 0, 0, 1);
    if (patch.bgmStyle === 'lounge' || patch.bgmStyle === 'warkop') {
      if (prefs.bgmStyle !== patch.bgmStyle) {
        prefs.bgmStyle = patch.bgmStyle;
        stepIndex = 0;
      }
    }

    savePrefs();
    ensureContext();
    if (ctx && ctx.state === 'suspended' && !prefs.muted) {
      ctx.resume().catch(() => {});
    }
    applyVolumes(0.1);

    if (bgmWanted && prefs.bgmEnabled && !prefs.muted && unlocked) {
      startBgmScheduler();
    } else {
      stopBgmScheduler();
    }

    return getPrefs();
  }

  function toggleMute() {
    return updatePrefs({ muted: !prefs.muted });
  }

  // Unlock AudioContext on first user gesture (required on iOS Safari & Android Chrome)
  if (typeof document !== 'undefined') {
    const handleFirstGesture = () => {
      unlock();
      if (ctx && ctx.state === 'running') {
        document.removeEventListener('pointerdown', handleFirstGesture, true);
        document.removeEventListener('touchstart', handleFirstGesture, true);
        document.removeEventListener('keydown', handleFirstGesture, true);
      }
    };
    document.addEventListener('pointerdown', handleFirstGesture, true);
    document.addEventListener('touchstart', handleFirstGesture, true);
    document.addEventListener('keydown', handleFirstGesture, true);

    document.addEventListener('visibilitychange', () => {
      if (!ctx) return;
      if (document.hidden) {
        if (bgmBus) {
          bgmBus.gain.setTargetAtTime(0, ctx.currentTime, 0.08);
        }
        stopBgmScheduler();
      } else {
        if (ctx.state === 'suspended' && !prefs.muted) {
          ctx.resume().catch(() => {});
        }
        applyVolumes(0.18);
        if (bgmWanted && prefs.bgmEnabled && !prefs.muted && unlocked) {
          startBgmScheduler();
        }
      }
    });
  }

  const Sound = {
    unlock,
    getPrefs,
    updatePrefs,
    toggleMute,
    setBgmActive,
    playTilePlace,
    playTileSelect,
    playTileShuffle,
    playCardDealTick,
    playCardFlip,
    playTurnNotify,
    playPassAlert,
    playPassKnock,
    playCountdownTick,
    playUiClick,
    playSeatPick,
    playEmotePop,
    playScoreWin,
    playSetWin,
    playRoundLose,
    playVoiceClip,
  };

  root.DominoApp = root.DominoApp || {};
  root.DominoApp.Sound = Sound;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = Sound;
  }
})(typeof window !== 'undefined' ? window : globalThis);

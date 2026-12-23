(function (root) {
  'use strict';

  const { Storage, Rules, AI, Engine, FX, Sound, Board, Anim, Multiplayer } = root.DominoApp;
  const $ = (selector) => document.querySelector(selector);
  const sfx = Sound || {
    unlock() {},
    getPrefs: () => ({ muted: false, sfxEnabled: true, sfxVolume: 0.85, bgmEnabled: true, bgmVolume: 0.36, bgmStyle: 'lounge' }),
    updatePrefs: () => ({}),
    toggleMute: () => ({ muted: false }),
    setBgmActive() {},
    playTilePlace() {},
    playTileSelect() {},
    playTileShuffle() {},
    playCardDealTick() {},
    playCardFlip() {},
    playTurnNotify() {},
    playPassAlert() {},
    playPassKnock() {},
    playCountdownTick() {},
    playUiClick() {},
    playSeatPick() {},
    playEmotePop() {},
    playScoreWin() {},
    playSetWin() {},
    playRoundLose() {},
    playVoiceClip() {},
  };

  const BG_THEME_KEY = 'domino_team_bg_theme_v1';
  const VALID_BG_THEMES = new Set(['casino', 'mahogany', 'midnight', 'obsidian', 'velvet', 'royal']);

  function applyBgTheme(theme, persist = true) {
    const safe = VALID_BG_THEMES.has(theme) ? theme : 'casino';
    if (safe === 'casino') {
      document.body.removeAttribute('data-bg-theme');
    } else {
      document.body.dataset.bgTheme = safe;
    }
    document.querySelectorAll('#bgThemeGrid .bg-theme-chip').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.bgTheme === safe);
    });
    if (persist) {
      try {
        localStorage.setItem(BG_THEME_KEY, safe);
      } catch {
        // Ignore storage errors.
      }
    }
  }

  function loadSavedBgTheme() {
    try {
      const saved = localStorage.getItem(BG_THEME_KEY);
      applyBgTheme(saved || 'casino', false);
    } catch {
      applyBgTheme('casino', false);
    }
  }

  let mode = 'solo'; // 'solo' | 'online'
  let setupTab = 'solo'; // 'solo' | 'online'
  let state = Storage.loadState();
  let aiTimer = null;
  let selectedTileId = null;
  let pickedStarterSeat = 0;

  let onlineMeta = {
    code: null,
    mySeat: 0,
    isHost: false,
    inJoinQueue: false,
    queuePosition: 0,
    seats: [],
    status: 'lobby',
    connected: false,
    serverState: null,
    pendingJoinAction: null,
  };

  const AI_DELAYS = { fast: 350, normal: 750, slow: 1200 };
  const AI_SPEED_LABELS = { fast: 'Cepat', normal: 'Normal', slow: 'Santai' };
  const AI_LEVEL_LABELS = { easy: 'Santai', normal: 'Normal', pro: 'Pro' };
  const bubbleTimers = {};
  const passShownAt = [0, 0, 0, 0];
  const passDimTimers = {};
  let inviteMode = false;
  let prevOnlineSnapshot = null;
  let lastTurnCueKey = '';
  let serverClockOffsetMs = 0;
  let lastUrgentTickSec = -1;
  let lastDisplayedEnds = { left: null, right: null };
  let customHandOrder = [];
  let handSortMode = 'pips'; // 'pips' | 'suit'
  let pendingPlayFlight = null;
  let lastLocalPlayOrigin = null;
  let suppressHandClickUntil = 0;
  let draggingPlayTileId = null;
  let isConnectingOnline = false;
  let lastPingMs = null;
  let renamingBotSeat = null;
  let lastRecordedStatKey = '';
  let resultModalSuppressed = false;
  let resultRevealTimer = null;
  let resultFxTimer = null;
  let pendingOnlineFx = null;

  function isOutcomePhase(phase) {
    return phase === 'round_over' || phase === 'set_over' || phase === 'match_waiting_queue';
  }

  function cancelPendingResultReveal() {
    window.clearTimeout(resultRevealTimer);
    window.clearTimeout(resultFxTimer);
    resultRevealTimer = null;
    resultFxTimer = null;
    resultModalSuppressed = false;
    if (pendingOnlineFx) {
      window.clearTimeout(pendingOnlineFx.timer);
      pendingOnlineFx = null;
    }
  }

  function playOnlineFxPayload(msg) {
    if (!msg) return;
    const pts = msg.points || 1;
    const lbl = String(msg.label || '').toLowerCase();
    const kind = lbl.includes('polo') ? 'polo' : lbl.includes('kandang') ? 'kandang' : lbl.includes('ceki') ? 'ceki' : 'biasa';
    const displayLabel = kind === 'ceki' && pts >= 2 ? '+2 CEKI PALANG BENTOR!' : msg.label;
    const myTeam = onlineMeta.mySeat >= 0 ? Rules.SEAT_TEAM[onlineMeta.mySeat] : null;
    const isWinner = !myTeam || !msg.winner || msg.winner === myTeam;
    FX.triggerScoreFX(pts, displayLabel);
    if (msg.setWin && isWinner) {
      FX.triggerSetWinFX();
    }
    playOutcomeAudio({
      won: isWinner,
      type: kind,
      points: pts,
      setWin: Boolean(msg.setWin),
    });
  }

  function scheduleResultReveal({ fxDelayMs = 260, modalDelayMs = 1220, onFx = null } = {}) {
    window.clearTimeout(resultRevealTimer);
    window.clearTimeout(resultFxTimer);
    const reduced = Boolean(
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
    const effFxDelay = reduced ? 60 : fxDelayMs;
    const effModalDelay = reduced ? 360 : modalDelayMs;
    resultModalSuppressed = true;
    if (typeof onFx === 'function') {
      resultFxTimer = window.setTimeout(() => {
        resultFxTimer = null;
        onFx();
      }, effFxDelay);
    }
    resultRevealTimer = window.setTimeout(() => {
      resultRevealTimer = null;
      resultModalSuppressed = false;
      renderResultModal();
    }, effModalDelay);
  }

  function setOnlineConnecting(active) {
    isConnectingOnline = Boolean(active);
    const createBtn = $('#onlineCreateBtn');
    const joinBtn = $('#joinRoomSubmitBtn');
    if (createBtn) {
      createBtn.disabled = isConnectingOnline;
      createBtn.textContent = isConnectingOnline ? 'Menghubungkan...' : 'Buat Room Mabar ↗';
    }
    if (joinBtn) {
      joinBtn.disabled = isConnectingOnline;
      joinBtn.textContent = isConnectingOnline ? '...' : 'Gabung';
    }
  }

  function renderPingPill(rttMs) {
    lastPingMs = Number.isFinite(rttMs) ? Math.round(rttMs) : null;
    const pill = $('#onlinePingPill');
    const txt = $('#onlinePingText');
    if (!pill || !txt) return;
    if (mode !== 'online' || lastPingMs === null) {
      pill.hidden = true;
      pill.classList.remove('ping-good', 'ping-mid', 'ping-bad');
      return;
    }
    pill.hidden = false;
    txt.textContent = `${lastPingMs}ms`;
    pill.classList.toggle('ping-good', lastPingMs < 120);
    pill.classList.toggle('ping-mid', lastPingMs >= 120 && lastPingMs < 280);
    pill.classList.toggle('ping-bad', lastPingMs >= 280);
  }

  function playOutcomeAudio({ won, type, points, setWin }) {
    const kind = String(type || 'biasa').toLowerCase();
    const pts = Number(points) || 1;
    if (won) {
      if (setWin) {
        if (kind === 'polo' || pts >= 3) sfx.playVoiceClip('polo', 0.04, 1.25);
        else if (kind === 'kandang') sfx.playVoiceClip('kandang', 0.05, 1.25);
        else if (kind === 'ceki' && pts >= 2) sfx.playVoiceClip('ceki_palang_bentor', 0.04, 1.25);
        sfx.playSetWin();
      } else {
        sfx.playScoreWin(kind, pts);
      }
    } else {
      if (kind === 'polo' || pts >= 3) sfx.playVoiceClip('polo', 0.04, 1.2);
      else if (kind === 'kandang') sfx.playVoiceClip('kandang', 0.05, 1.2);
      else if (kind === 'ceki' && pts >= 2) sfx.playVoiceClip('ceki_palang_bentor', 0.04, 1.2);
      sfx.playRoundLose();
    }
  }

  function recordRoundStatOnce(payload) {
    if (!Storage || typeof Storage.recordRoundStat !== 'function') return;
    const key = `${payload.mode}:${payload.roomCode || 'solo'}:${payload.setNumber}:${payload.roundNumber}`;
    if (key === lastRecordedStatKey) return;
    lastRecordedStatKey = key;
    Storage.recordRoundStat(payload);
  }

  function renderStatsPane() {
    if (!Storage || typeof Storage.loadStats !== 'function') return;
    const stats = Storage.loadStats();
    const played = stats.roundsPlayed || 0;
    const winRate = played > 0 ? Math.round((stats.roundsWon / played) * 100) : 0;

    const setText = (sel, val) => {
      const el = $(sel);
      if (el) el.textContent = String(val);
    };
    setText('#statRoundsPlayed', played);
    setText('#statWinRate', `${winRate}%`);
    setText('#statSetsWon', stats.setsWon);
    setText('#statBestStreak', stats.bestStreak);
    setText('#statBiasaWins', stats.biasaWins);
    setText('#statCekiBiasaWins', stats.cekiBiasaWins);
    setText('#statCekiLockedWins', stats.cekiLockedWins);
    setText('#statKandangWins', stats.kandangWins);
    setText('#statPoloWins', stats.poloWins);
    setText('#statCurrentStreak', stats.currentStreak);

    const list = $('#statRecentList');
    const empty = $('#emptyStatsMsg');
    if (list) {
      list.replaceChildren();
      stats.recentResults.forEach((item) => {
        const li = document.createElement('li');
        li.className = item.won ? 'is-win' : 'is-loss';
        const left = document.createElement('span');
        const tag = item.mode === 'online' ? 'Online' : 'Solo';
        left.textContent = `${tag} · ${item.type.toUpperCase()}${item.setWon ? ' (Set)' : ''}`;
        const right = document.createElement('b');
        right.textContent = item.won ? `Menang +${item.points}` : `Kalah (-${item.points})`;
        li.append(left, right);
        list.appendChild(li);
      });
    }
    if (empty) empty.hidden = stats.recentResults.length > 0;
  }

  function registerServiceWorker() {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const proto = window.location.protocol;
    const host = window.location.hostname;
    if (proto !== 'https:' && host !== 'localhost' && host !== '127.0.0.1') return;
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }

  function ensureDragLayer() {
    let layer = document.getElementById('dominoAnimLayer');
    if (!layer) {
      layer = document.createElement('div');
      layer.id = 'dominoAnimLayer';
      layer.className = 'domino-anim-layer';
      layer.setAttribute('aria-hidden', 'true');
      document.body.appendChild(layer);
    }
    return layer;
  }

  function resetCustomHandOrder() {
    customHandOrder = [];
  }

  function getOrderedHand(hand) {
    if (!Array.isArray(hand) || hand.length === 0) return [];
    const byId = new Map(hand.map((t) => [t.id, t]));
    const nextOrder = [];
    customHandOrder.forEach((id) => {
      if (byId.has(id)) nextOrder.push(id);
    });
    hand.forEach((t) => {
      if (!nextOrder.includes(t.id)) nextOrder.push(t.id);
    });
    customHandOrder = nextOrder;
    return customHandOrder.map((id) => byId.get(id)).filter(Boolean);
  }

  function sortHumanHand(silent = false) {
    if (Anim && Anim.isDealing()) return;
    const active = getActiveState();
    const hand = mode === 'online' ? active.round.myHand || [] : active.round.hands[0];
    if (!hand || hand.length < 2) return;

    const handEl = $('#humanHand');
    const prevRects = Anim ? Anim.captureHandRects(handEl) : null;

    const sorted = [...hand].sort((t1, t2) => {
      const d1 = t1.a === t1.b ? 1 : 0;
      const d2 = t2.a === t2.b ? 1 : 0;
      const sum1 = t1.a + t1.b;
      const sum2 = t2.a + t2.b;
      const hi1 = Math.max(t1.a, t1.b);
      const hi2 = Math.max(t2.a, t2.b);
      const lo1 = Math.min(t1.a, t1.b);
      const lo2 = Math.min(t2.a, t2.b);
      if (handSortMode === 'pips') {
        if (d2 !== d1) return d2 - d1;
        if (sum2 !== sum1) return sum2 - sum1;
        return hi2 - hi1;
      }
      if (hi2 !== hi1) return hi2 - hi1;
      return lo2 - lo1;
    });

    customHandOrder = sorted.map((t) => t.id);
    if (!silent) {
      handSortMode = handSortMode === 'pips' ? 'suit' : 'pips';
      sfx.playTileSelect();
      showToast(handSortMode === 'suit' ? 'Kartu diurut: Balak & Biji' : 'Kartu diurut: Angka Tertinggi');
    }

    renderHumanHand();
    if (Anim && prevRects) {
      Anim.playHandFLIP(handEl, prevRects, 270);
    }
  }

  function captureSeatOriginRect(canonicalSeat, tileId) {
    const visualSeat = canonicalToVisual(canonicalSeat);
    if (visualSeat === 0 && tileId) {
      const wrap = document.querySelector(`#humanHand .hand-tile-wrap[data-tile-id="${tileId}"]`);
      if (wrap) return wrap.getBoundingClientRect();
    }
    const seatEl = $(`#seat${visualSeat}`);
    const av = seatEl && seatEl.querySelector('.seat-avatar');
    const target = av || seatEl;
    return target ? target.getBoundingClientRect() : null;
  }

  function triggerRoundDealAnimation(onDone) {
    if (!Anim) {
      sfx.playTileShuffle();
      if (onDone) onDone();
      return;
    }
    const arenaEl = $('#boardArena');
    const handEl = $('#humanHand');
    if (handEl) {
      handEl.classList.add('is-dealing');
      handEl.querySelectorAll('.hand-tile-wrap').forEach((w) => w.classList.add('is-face-down', 'is-hidden-slot'));
    }
    window.requestAnimationFrame(() => {
      Anim.playDealSequence({
        arenaEl,
        handEl,
        sfx,
        onComplete: () => {
          renderSeats();
          if (onDone) onDone();
        },
      });
    });
  }

  function runPendingPlayFlight(prevHandRects, options = {}) {
    const { onAfterImpact = null } = options;
    const flight = pendingPlayFlight;
    pendingPlayFlight = null;
    if (Anim && prevHandRects && prevHandRects.size > 0) {
      Anim.playHandFLIP($('#humanHand'), prevHandRects, 240);
    }
    if (!flight) {
      if (typeof onAfterImpact === 'function') onAfterImpact();
      return;
    }

    const triggerImpact = () => {
      sfx.playTilePlace({
        isDouble: flight.isDouble,
        isOpening: flight.isOpening,
        isFinishing: Boolean(flight.isFinishing),
      });
      if (typeof onAfterImpact === 'function') onAfterImpact();
    };

    const targetEl = document.querySelector(`#boardArena .board-stage .domino-tile[data-tile-id="${flight.tileId}"]`);
    if (Anim && targetEl && flight.fromRect) {
      const aVal = Number(targetEl.dataset.firstVal);
      const bVal = Number(targetEl.dataset.secondVal);
      Anim.animateTilePlayFlight({
        a: Number.isFinite(aVal) ? aVal : flight.a,
        b: Number.isFinite(bVal) ? bVal : flight.b,
        handA: flight.handA,
        handB: flight.handB,
        fromRect: flight.fromRect,
        targetTileEl: targetEl,
        targetOrientation: targetEl.dataset.orientation || 'horizontal',
        isDouble: flight.isDouble,
        isOpening: Boolean(flight.isOpening),
        isFinishing: Boolean(flight.isFinishing),
        fromHumanHand: Boolean(flight.fromHumanHand),
        onImpact: triggerImpact,
      });
    } else {
      triggerImpact();
    }
  }

  function renderRejoinBanner() {
    const banner = $('#rejoinBanner');
    if (!banner) return;
    const saved = Multiplayer.getActiveRoom();
    if (!saved || inviteMode || mode === 'online' || state.setupComplete) {
      banner.hidden = true;
      return;
    }
    $('#rejoinCodeText').textContent = saved.code;
    banner.hidden = false;
  }

  function updateTurnTimerUI() {
    const active = getActiveState();
    const isPlayingOnline =
      mode === 'online' &&
      onlineMeta.status === 'playing' &&
      active &&
      active.round &&
      active.round.phase === 'playing';
    const timeoutSec = isPlayingOnline ? Number(active.turnTimeoutSec || 0) : 0;
    const deadline = isPlayingOnline ? Number(active.round.turnDeadline || 0) : 0;

    [0, 1, 2, 3].forEach((visualSeat) => {
      const canonicalSeat = visualToCanonical(visualSeat);
      const pill = $(`#seat${visualSeat}Timer`);
      const avatar = $(`#seat${visualSeat}Avatar`);
      const isActiveTurn = isPlayingOnline && active.round.currentTurn === canonicalSeat;

      if (!isActiveTurn || timeoutSec <= 0 || !deadline) {
        if (pill) {
          pill.hidden = true;
          pill.classList.remove('urgent');
        }
        if (avatar) {
          avatar.classList.remove('has-turn-ring', 'turn-urgent');
          avatar.style.removeProperty('--turn-pct');
        }
        return;
      }

      const nowEst = Date.now() + serverClockOffsetMs;
      const remainMs = Math.max(0, deadline - nowEst);
      const remainSec = Math.ceil(remainMs / 1000);
      const pct = Math.max(0, Math.min(100, (remainMs / (timeoutSec * 1000)) * 100));
      const isUrgent = remainSec <= 5;

      if (pill) {
        pill.hidden = false;
        pill.textContent = `${remainSec}s`;
        pill.classList.toggle('urgent', isUrgent);
      }
      if (avatar) {
        avatar.classList.add('has-turn-ring');
        avatar.classList.toggle('turn-urgent', isUrgent);
        avatar.style.setProperty('--turn-pct', `${pct.toFixed(1)}%`);
      }

      if (canonicalSeat === onlineMeta.mySeat && remainSec > 0 && remainSec <= 3 && remainSec !== lastUrgentTickSec) {
        lastUrgentTickSec = remainSec;
        sfx.playCountdownTick(remainSec <= 2);
      } else if (canonicalSeat === onlineMeta.mySeat && remainSec > 3) {
        lastUrgentTickSec = -1;
      }
    });
  }

  function syncAudioUI() {
    const p = sfx.getPrefs();
    const isSilent = p.muted || (!p.sfxEnabled && !p.bgmEnabled);
    ['#soundBtn', '#setupSoundBtn'].forEach((sel) => {
      const btn = $(sel);
      if (!btn) return;
      btn.textContent = isSilent ? '🔇' : '🔊';
      btn.classList.toggle('is-muted', isSilent);
      btn.setAttribute('aria-pressed', String(!isSilent));
    });
    const sfxEn = $('#sfxEnabledInput');
    const sfxVol = $('#sfxVolumeInput');
    const bgmEn = $('#bgmEnabledInput');
    const bgmVol = $('#bgmVolumeInput');
    const bgmStyle = $('#bgmStyleInput');
    if (sfxEn) sfxEn.checked = p.sfxEnabled && !p.muted;
    if (sfxVol) {
      sfxVol.value = String(Math.round(p.sfxVolume * 100));
      sfxVol.disabled = !p.sfxEnabled || p.muted;
    }
    if (bgmEn) bgmEn.checked = p.bgmEnabled && !p.muted;
    if (bgmVol) {
      bgmVol.value = String(Math.round(p.bgmVolume * 100));
      bgmVol.disabled = !p.bgmEnabled || p.muted;
    }
    if (bgmStyle) bgmStyle.value = p.bgmStyle || 'lounge';
  }

  function maybeCueHumanTurn(active, mySeat) {
    if (!active || !active.round || active.round.phase !== 'playing') {
      lastTurnCueKey = '';
      return;
    }
    if (active.round.currentTurn !== mySeat) {
      lastTurnCueKey = '';
      return;
    }
    const chain = active.round.chain || [];
    const cueKey = `${active.setNumber}-${active.roundNumber}-${chain.length}-${active.round.consecutivePasses}-${mySeat}`;
    if (cueKey === lastTurnCueKey) return;
    lastTurnCueKey = cueKey;

    const hand = mode === 'online' ? active.round.myHand || [] : active.round.hands[0];
    const mandatory = chain.length === 0 ? active.round.mandatoryBalak : null;
    const mandatoryAny = chain.length === 0 && Boolean(active.round.mandatoryAnyBalak);
    const legalMoves = Rules.getLegalMoves(hand, chain, mandatory, mandatoryAny);
    if (legalMoves.length > 0 && chain.length > 0) {
      sfx.playTurnNotify();
    }
  }

  function getActiveState() {
    return mode === 'online' && onlineMeta.serverState ? onlineMeta.serverState : state;
  }

  function canonicalToVisual(canonicalSeat) {
    if (mode !== 'online') return canonicalSeat;
    const baseSeat = onlineMeta.mySeat >= 0 ? onlineMeta.mySeat : 0;
    return ((canonicalSeat - baseSeat) % 4 + 4) % 4;
  }

  function visualToCanonical(visualSeat) {
    if (mode !== 'online') return visualSeat;
    const baseSeat = onlineMeta.mySeat >= 0 ? onlineMeta.mySeat : 0;
    return (visualSeat + baseSeat) % 4;
  }

  function clearAITimer() {
    if (aiTimer !== null) {
      window.clearTimeout(aiTimer);
      aiTimer = null;
    }
  }

  let toastTimer = null;
  function showToast(message) {
    const el = $('#toast');
    if (!el) return;
    el.textContent = message;
    el.classList.add('visible');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => el.classList.remove('visible'), 2500);
  }

  function copyText(text, okMessage) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard
        .writeText(text)
        .then(() => showToast(okMessage))
        .catch(() => showToast(text));
    } else {
      showToast(text);
    }
  }

  function seatDisplayName(canonicalSeat, targetState = getActiveState()) {
    const teamKey = Rules.SEAT_TEAM[canonicalSeat];
    const playerIdx = Rules.SEAT_PLAYER_INDEX[canonicalSeat];
    return targetState.teams[teamKey].players[playerIdx];
  }

  function addHistory(text) {
    const time = new Intl.DateTimeFormat('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date());
    state.history.unshift({ text, time });
    state.history = state.history.slice(0, 40);
  }

  function ensureTimerStarted() {
    if (!state.timer.running) {
      state.timer.running = true;
      state.timer.startedAt = Date.now();
    }
  }

  function pauseTimer() {
    if (state.timer.running) {
      state.timer.elapsedMs = Storage.getElapsedMs(state.timer);
      state.timer.running = false;
      state.timer.startedAt = null;
    }
  }

  function updateClockUI() {
    const active = getActiveState();
    const clock = $('#gameClock');
    const toggle = $('#timerToggle');
    if (clock) {
      clock.textContent = Storage.formatTimer(Storage.getElapsedMs(active.timer));
    }
    if (toggle) {
      toggle.textContent = active.timer && active.timer.running ? '❚❚' : '▶';
      toggle.disabled = mode === 'online' && !onlineMeta.isHost;
    }
  }

  /* ========================
   * Solo Mode Engine (delegated to shared Engine)
   * ======================== */
  function startNewSet(setNumber) {
    clearAITimer();
    cancelPendingResultReveal();
    selectedTileId = null;
    draggingPlayTileId = null;

    const { starterSeat, mandatoryBalak } = Engine.beginSet(state, setNumber);

    ensureTimerStarted();
    resetCustomHandOrder();
    if (Anim) Anim.cancelDeal();
    addHistory(
      `Set ${state.setNumber} dimulai · Pembuka wajib Balak ${mandatoryBalak}|${mandatoryBalak} (${seatDisplayName(starterSeat, state)})`
    );
    saveAndRender();
    triggerRoundDealAnimation(() => {
      maybeCueHumanTurn(state, 0);
      scheduleTurnIfAI();
    });
  }

  function startNextRound(chosenStarterSeat) {
    clearAITimer();
    cancelPendingResultReveal();
    selectedTileId = null;
    draggingPlayTileId = null;

    const resolved = Engine.beginNextRound(state, chosenStarterSeat);
    const actualStarter = resolved.starterSeat;

    ensureTimerStarted();
    resetCustomHandOrder();
    if (Anim) Anim.cancelDeal();
    const actualName = seatDisplayName(actualStarter, state);
    // Zero-leak: never announce balak-shift or no-balak to avoid leaking hand info
    addHistory(
      `Set ${state.setNumber} Ronde ${state.roundNumber} · ${actualName} turun duluan`
    );
    saveAndRender();
    triggerRoundDealAnimation(() => {
      maybeCueHumanTurn(state, 0);
      scheduleTurnIfAI();
    });
  }

  function switchOpeningToPartner() {
    if (Anim && Anim.isDealing()) return;
    if (mode === 'online') {
      if (onlineMeta.inJoinQueue) return;
      sfx.playSeatPick();
      Multiplayer.send({ type: 'switch_starter' });
      return;
    }

    const res = Engine.applySwitchStarter(state, 0);
    if (!res.ok) {
      if (res.reason === 'partner_no_balak') {
        showToast('Partner tidak memegang balak — giliran wajib balak tetap padamu.');
      }
      return;
    }

    selectedTileId = null;
    sfx.playSeatPick();
    const myName = seatDisplayName(0, state);
    const partnerName = seatDisplayName(res.partnerSeat, state);
    addHistory(`${myName} oper giliran awal ke ${partnerName}`);
    showToast(`Giliran awal dioper ke ${partnerName}`);
    saveAndRender();
    scheduleTurnIfAI(220);
  }

  function scheduleTurnIfAI(extraDelayMs = 0) {
    clearAITimer();
    if (mode !== 'solo' || !state.setupComplete || state.round.phase !== 'playing') return;
    const seat = state.round.currentTurn;
    if (seat === 0) {
      // Auto-pass for human player in Solo mode when no playable cards exist
      const hand = state.round.hands[0] || [];
      const isEmpty = state.round.chain.length === 0;
      const mandatory = isEmpty ? state.round.mandatoryBalak : null;
      const mandatoryAny = isEmpty && Boolean(state.round.mandatoryAnyBalak);
      const legalMoves = Rules.getLegalMoves(hand, state.round.chain, mandatory, mandatoryAny);
      if (legalMoves.length === 0) {
        aiTimer = window.setTimeout(() => {
          aiTimer = null;
          if (mode !== 'solo' || state.round.phase !== 'playing' || state.round.currentTurn !== 0) return;
          executePass(0);
        }, 620 + extraDelayMs);
      }
      return;
    }

    const delay = (AI_DELAYS[state.aiSpeed] || 750) + extraDelayMs;
    aiTimer = window.setTimeout(() => {
      runAITurn(seat);
    }, delay);
  }

  function runAITurn(seat) {
    if (mode !== 'solo' || state.round.phase !== 'playing' || state.round.currentTurn !== seat) return;
    const hand = state.round.hands[seat];
    const isEmpty = state.round.chain.length === 0;
    const mandatory = isEmpty ? state.round.mandatoryBalak : null;
    const mandatoryAny = isEmpty && Boolean(state.round.mandatoryAnyBalak);
    const move = AI.chooseMove(
      seat,
      hand,
      state.round.chain,
      mandatory,
      state.round.passedNumbers,
      mandatoryAny,
      state.aiLevel || 'normal'
    );
    if (!move) {
      executePass(seat);
      return;
    }
    executePlay(seat, move.tile.id, move.side);
  }

  function finalizeSoloOutcomeUI(outcome, popupLabel, options = {}) {
    const { deferUntilImpact = false, modalDelayMs = 1220, fxDelayMs = 260 } = options;
    clearAITimer();
    const res = outcome.result;
    res.finisherName =
      Number.isInteger(res.finishingSeat) && res.finishingSeat >= 0
        ? seatDisplayName(res.finishingSeat, state)
        : null;

    const won = res.winner === 'a';
    if (outcome.setWinner) {
      addHistory(`${state.teams[outcome.setWinner].name} memenangkan Set ${state.setNumber}!`);
      if (outcome.matchWinner && state.round.phase === 'match_waiting_queue') {
        addHistory(`${state.teams[outcome.setWinner].name} mencapai target ${state.matchPointTarget} match point · menunggu antrean`);
      }
    }

    recordRoundStatOnce({
      mode: 'solo',
      roomCode: 'solo',
      setNumber: state.setNumber,
      roundNumber: state.roundNumber,
      won,
      type: res.type,
      points: res.points,
      cekiLocked: res.cekiLocked,
      setWon: outcome.setWinner === 'a',
    });

    const fireFxAndAudio = () => {
      FX.triggerScoreFX(res.points, popupLabel);
      if (outcome.setWinner) {
        FX.triggerSetWinFX();
      }
      playOutcomeAudio({
        won,
        type: res.type,
        points: res.points,
        setWin: outcome.setWin,
      });
    };

    resultModalSuppressed = true;
    saveAndRender();

    if (deferUntilImpact) {
      return () => {
        scheduleResultReveal({
          fxDelayMs,
          modalDelayMs,
          onFx: fireFxAndAudio,
        });
      };
    }

    scheduleResultReveal({
      fxDelayMs,
      modalDelayMs,
      onFx: fireFxAndAudio,
    });
    return null;
  }

  function executePlay(seat, tileId, side, overrideFromRect = null) {
    draggingPlayTileId = null;
    if (mode === 'online') {
      const myHand = (onlineMeta.serverState && onlineMeta.serverState.round && onlineMeta.serverState.round.myHand) || [];
      const localTile = myHand.find((t) => t.id === tileId);
      lastLocalPlayOrigin = {
        tileId,
        handA: localTile ? localTile.a : undefined,
        handB: localTile ? localTile.b : undefined,
        rect: overrideFromRect || captureSeatOriginRect(onlineMeta.mySeat, tileId),
        handRects: Anim ? Anim.captureHandRects($('#humanHand')) : null,
        at: Date.now(),
      };
      Multiplayer.send({ type: 'play', tileId, side });
      selectedTileId = null;
      return;
    }

    const fromRect = overrideFromRect || captureSeatOriginRect(seat, tileId);
    const prevHandRects = seat === 0 && Anim ? Anim.captureHandRects($('#humanHand')) : null;

    const res = Engine.applyPlay(state, seat, tileId, side, {
      teamHasHumanFn: (teamKey) => teamKey === 'a',
    });
    if (!res.ok) return;

    selectedTileId = null;
    pendingPlayFlight = {
      tileId: res.tile.id,
      a: res.tile.a,
      b: res.tile.b,
      handA: res.tile.a,
      handB: res.tile.b,
      fromRect,
      isDouble: res.tile.a === res.tile.b,
      isOpening: res.wasEmpty,
      isFinishing: Boolean(res.finished),
      fromHumanHand: seat === 0,
    };

    if (res.finished) {
      const playerName = seatDisplayName(seat, state);
      const teamName = state.teams[res.winnerTeam].name;
      const bonus = res.finishBonus;
      addHistory(`${teamName} (${playerName}) ${bonus.label} +${bonus.points} poin`);
      const popupLabel =
        bonus.type === 'ceki' && bonus.points >= 2
          ? '+2 CEKI PALANG BENTOR!'
          : `+${bonus.points} ${bonus.type.toUpperCase()}!`;
      const onImpactReveal = finalizeSoloOutcomeUI(res.outcome, popupLabel, {
        deferUntilImpact: true,
        fxDelayMs: 280,
        modalDelayMs: 1280,
      });
      runPendingPlayFlight(prevHandRects, { onAfterImpact: onImpactReveal });
      return;
    }

    saveAndRender();
    runPendingPlayFlight(prevHandRects);
    maybeCueHumanTurn(state, 0);
    scheduleTurnIfAI(280);
  }

  function executePass(seat) {
    if (mode === 'online') {
      Multiplayer.send({ type: 'pass' });
      selectedTileId = null;
      return;
    }

    const res = Engine.applyPass(state, seat, {
      teamHasHumanFn: (teamKey) => teamKey === 'a',
    });
    if (!res.ok) return;

    if (res.deadlock) {
      const dl = res.deadlockInfo;
      const closerName = seatDisplayName(dl.closerSeat, state);
      const leftOppName = seatDisplayName(dl.leftOpponentSeat, state);
      if (dl.winner) {
        const teamName = state.teams[dl.winner].name;
        const note = dl.isTie
          ? `seri ${dl.closerPips} vs ${dl.leftOpponentPips} biji, pembuat kandang kalah`
          : `${closerName} ${dl.closerPips} biji vs ${leftOppName} ${dl.leftOpponentPips} biji`;
        addHistory(`${teamName} menang kandang +${dl.points} poin (${note})`);
      }
      sfx.playPassKnock();
      finalizeSoloOutcomeUI(res.outcome, '+2 KANDANG!', {
        deferUntilImpact: false,
        fxDelayMs: 180,
        modalDelayMs: 920,
      });
      return;
    }

    sfx.playPassKnock();
    showToast(`${seatDisplayName(seat, state)} lewat!`);
    saveAndRender();
    maybeCueHumanTurn(state, 0);
    scheduleTurnIfAI();
  }

  function rotateQueueAfterMatch(winnerTeam) {
    const res = Engine.rotateQueue(state, winnerTeam);
    if (!res.ok) return;

    addHistory(
      `${state.teams[winnerTeam].name} juara match! ${res.incoming.name} menggantikan ${res.outgoing.name}`
    );
    showToast(`${res.incoming.name} masuk meja menggantikan ${res.outgoing.name}!`);
    startNewSet(state.setNumber + 1);
  }

  /* ========================
   * Online Multiplayer Client
   * ======================== */
  function startOnlineAction(actionPayload) {
    const nameInput = $('#onlineName');
    const wsInput = $('#wsUrlInput');
    const playerName = (nameInput.value || '').trim();
    if (!playerName) {
      showToast('Masukkan nama pemain terlebih dahulu.');
      nameInput.focus();
      return;
    }

    const wsUrl = Multiplayer.normalizeWsUrl(wsInput.value || Multiplayer.getDefaultWsUrl());
    if (!wsUrl) {
      const wsBackdrop = $('#wsServerBackdrop');
      if (wsBackdrop) wsBackdrop.hidden = false;
      showToast('Isi alamat Server VPS WebSocket (ws:// atau wss://).');
      wsInput.focus();
      return;
    }

    Multiplayer.saveName(playerName);
    const token = Multiplayer.getPlayerToken();

    onlineMeta.pendingJoinAction = { ...actionPayload, playerName, token };
    setOnlineConnecting(true);
    showToast('Menghubungkan ke server...');

    Multiplayer.connect(wsUrl, {
      onOpen: (isReconnect) => {
        onlineMeta.connected = true;
        setOnlineConnecting(false);
        if (isReconnect && onlineMeta.code) {
          Multiplayer.send({
            type: 'join_room',
            code: onlineMeta.code,
            playerName,
            token,
          });
        } else if (onlineMeta.pendingJoinAction) {
          const payload = onlineMeta.pendingJoinAction;
          onlineMeta.pendingJoinAction = null;
          Multiplayer.send(payload);
        }
      },
      onMessage: handleServerMessage,
      onPing: (rttMs) => {
        renderPingPill(rttMs);
      },
      onWaking: (attempt, maxAttempts) => {
        showToast(`⏳ Menyalakan server mabar (${attempt}/${maxAttempts || 12}), mohon tunggu...`);
      },
      onConnectFailed: (reason) => {
        setOnlineConnecting(false);
        onlineMeta.connected = false;
        renderPingPill(null);
        showToast(reason || 'Server tidak merespons. Coba lagi beberapa saat.');
      },
      onClose: (intentional) => {
        onlineMeta.connected = false;
        renderPingPill(null);
        if (!intentional && mode === 'online') {
          showToast('Koneksi terputus, mencoba menyambung ulang...');
        }
      },
      onError: (msg) => {
        setOnlineConnecting(false);
        showToast(msg || 'Gagal terhubung ke server.');
      },
      shouldReconnect: () => mode === 'online' && Boolean(onlineMeta.code),
    });
  }

  function handleServerMessage(msg) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'pong') return;

    if (msg.type === 'error') {
      setOnlineConnecting(false);
      const errText = msg.message || 'Terjadi kesalahan.';
      if (/room tidak ditemukan|sudah penuh/i.test(errText)) {
        Multiplayer.clearActiveRoom();
        renderRejoinBanner();
      }
      showToast(errText);
      return;
    }

    if (msg.type === 'kicked') {
      prevOnlineSnapshot = null;
      Multiplayer.clearActiveRoom();
      exitOnlineToSetup();
      showToast(msg.message || 'Kamu dikeluarkan dari room oleh Host.');
      return;
    }

    if (msg.type === 'toast') {
      showToast(msg.message);
      return;
    }

    if (msg.type === 'fx') {
      const curPhase = onlineMeta.serverState && onlineMeta.serverState.round && onlineMeta.serverState.round.phase;
      if (curPhase === 'playing') {
        // Server emits `fx` right before `state_sync`; hold briefly so finishing-card slam plays first!
        if (pendingOnlineFx) window.clearTimeout(pendingOnlineFx.timer);
        const timer = window.setTimeout(() => {
          const queued = pendingOnlineFx;
          pendingOnlineFx = null;
          if (queued) playOnlineFxPayload(queued.msg);
        }, 260);
        pendingOnlineFx = { msg, timer };
        return;
      }
      playOnlineFxPayload(msg);
      return;
    }

    if (msg.type === 'emote') {
      showSeatBubble(msg.seat, msg.text);
      sfx.playEmotePop();
      return;
    }

    if (msg.type === 'room_joined') {
      clearAITimer();
      setOnlineConnecting(false);
      selectedTileId = null;
      const wasQueued = Boolean(onlineMeta.inJoinQueue);
      prevOnlineSnapshot = null;
      mode = 'online';
      onlineMeta.code = msg.code;
      onlineMeta.mySeat = msg.mySeat;
      onlineMeta.inJoinQueue = Boolean(msg.inJoinQueue);
      onlineMeta.queuePosition = Number(msg.queuePosition || 0);
      onlineMeta.isHost = Boolean(msg.isHost);
      const activeWs = Multiplayer.normalizeWsUrl($('#wsUrlInput').value || Multiplayer.getDefaultWsUrl());
      Multiplayer.saveActiveRoom(msg.code, activeWs);
      Storage.requestWakeLock();
      sfx.playSeatPick();
      if (onlineMeta.inJoinQueue) {
        showToast(`Masuk antrean #${onlineMeta.queuePosition} — otomatis masuk setelah ronde ini!`);
      } else if (wasQueued) {
        showToast('Kamu otomatis masuk meja menggantikan Bot!');
      } else {
        showToast(`Masuk room ${msg.code}`);
      }
      return;
    }

    if (msg.type === 'room_left') {
      prevOnlineSnapshot = null;
      Multiplayer.clearActiveRoom();
      exitOnlineToSetup();
      return;
    }

    if (msg.type === 'state_sync') {
      const nextState = msg.state;
      const nextStatus = msg.status;
      const nextMySeat = msg.mySeat;
      if (nextState && Number.isFinite(Number(nextState.serverNow))) {
        serverClockOffsetMs = Number(nextState.serverNow) - Date.now();
      }

      let shouldDealAnim = false;
      let onlinePrevHandRects = null;

      if (prevOnlineSnapshot && nextState && nextState.round) {
        const prev = prevOnlineSnapshot;
        const nextChain = nextState.round.chain || [];
        const startedNewRound =
          (prev.status !== 'playing' && nextStatus === 'playing') ||
          (nextStatus === 'playing' &&
            (prev.setNumber !== nextState.setNumber || prev.roundNumber !== nextState.roundNumber));

        if (startedNewRound) {
          resetCustomHandOrder();
          shouldDealAnim = nextChain.length === 0;
          if (!shouldDealAnim) sfx.playTileShuffle();
        } else if (nextChain.length > prev.chainLen) {
          if (Anim && Anim.isDealing()) Anim.cancelDeal();
          const isOpening = prev.chainLen === 0;
          const addedNode =
            nextChain.length === 1
              ? nextChain[0]
              : nextState.round.anchorIndex > prev.anchorIndex
                ? nextChain[0]
                : nextChain[nextChain.length - 1];
          if (addedNode) {
            const matchedLocal =
              lastLocalPlayOrigin &&
              lastLocalPlayOrigin.tileId === addedNode.id &&
              Date.now() - lastLocalPlayOrigin.at < 3500;
            const fromRect = matchedLocal
              ? lastLocalPlayOrigin.rect
              : captureSeatOriginRect(addedNode.playedBy ?? nextState.round.lastPlayedSeat ?? 0, addedNode.id);
            onlinePrevHandRects = matchedLocal ? lastLocalPlayOrigin.handRects : null;
            pendingPlayFlight = {
              tileId: addedNode.id,
              a: addedNode.leftVal,
              b: addedNode.rightVal,
              handA: matchedLocal ? lastLocalPlayOrigin.handA : undefined,
              handB: matchedLocal ? lastLocalPlayOrigin.handB : undefined,
              fromRect,
              isDouble: Boolean(addedNode.isDouble),
              isOpening,
              isFinishing: nextState.round.phase !== 'playing',
              fromHumanHand: Boolean(matchedLocal),
            };
            lastLocalPlayOrigin = null;
          } else {
            sfx.playTilePlace({ isDouble: false, isOpening });
          }
        } else if (
          nextState.round.consecutivePasses > prev.consecutivePasses &&
          nextState.round.phase === 'playing' &&
          nextState.round.consecutivePasses < 4
        ) {
          sfx.playPassKnock();
        }

        if (
          prev.phase === 'playing' &&
          (nextState.round.phase === 'round_over' ||
            nextState.round.phase === 'set_over' ||
            nextState.round.phase === 'match_waiting_queue') &&
          nextState.round.lastResult &&
          nextMySeat >= 0
        ) {
          const res = nextState.round.lastResult;
          const myTeam = Rules.SEAT_TEAM[nextMySeat];
          recordRoundStatOnce({
            mode: 'online',
            roomCode: msg.code,
            setNumber: nextState.setNumber,
            roundNumber: nextState.roundNumber,
            won: res.winner === myTeam,
            type: res.type,
            points: res.points,
            cekiLocked: res.cekiLocked,
            setWon: res.setWinner === myTeam,
          });
        }
      }

      const prevPhaseBeforeSync = prevOnlineSnapshot ? prevOnlineSnapshot.phase : null;
      const nextPhaseAfterSync = nextState && nextState.round ? nextState.round.phase : null;
      const justFinishedByPlay = Boolean(pendingPlayFlight && pendingPlayFlight.isFinishing);
      const justFinishedByDeadlock =
        !justFinishedByPlay &&
        prevPhaseBeforeSync === 'playing' &&
        isOutcomePhase(nextPhaseAfterSync);

      let bufferedFxMsg = null;
      if ((justFinishedByPlay || justFinishedByDeadlock) && pendingOnlineFx) {
        window.clearTimeout(pendingOnlineFx.timer);
        bufferedFxMsg = pendingOnlineFx.msg;
        pendingOnlineFx = null;
      }

      if (justFinishedByPlay || justFinishedByDeadlock) {
        resultModalSuppressed = true;
      } else if (nextPhaseAfterSync === 'playing' || nextStatus !== 'playing') {
        cancelPendingResultReveal();
      }

      prevOnlineSnapshot = nextState && nextState.round
        ? {
            status: nextStatus,
            setNumber: nextState.setNumber,
            roundNumber: nextState.roundNumber,
            phase: nextState.round.phase,
            chainLen: (nextState.round.chain || []).length,
            anchorIndex: nextState.round.anchorIndex || 0,
            consecutivePasses: nextState.round.consecutivePasses || 0,
          }
        : null;

      mode = 'online';
      onlineMeta.code = msg.code;
      onlineMeta.status = nextStatus;
      onlineMeta.mySeat = nextMySeat;
      onlineMeta.inJoinQueue = Boolean(msg.inJoinQueue);
      onlineMeta.queuePosition = Number(msg.queuePosition || 0);
      onlineMeta.isHost = Boolean(msg.isHost);
      onlineMeta.seats = msg.seats || [];
      onlineMeta.serverState = nextState;
      render();
      if (shouldDealAnim && !onlineMeta.inJoinQueue) {
        triggerRoundDealAnimation(() => {
          if (nextStatus === 'playing') maybeCueHumanTurn(nextState, nextMySeat);
        });
      } else if (justFinishedByPlay) {
        runPendingPlayFlight(onlinePrevHandRects, {
          onAfterImpact: () => {
            scheduleResultReveal({
              fxDelayMs: 280,
              modalDelayMs: 1280,
              onFx: bufferedFxMsg ? () => playOnlineFxPayload(bufferedFxMsg) : null,
            });
          },
        });
      } else if (justFinishedByDeadlock) {
        sfx.playPassKnock();
        scheduleResultReveal({
          fxDelayMs: 180,
          modalDelayMs: 920,
          onFx: bufferedFxMsg ? () => playOnlineFxPayload(bufferedFxMsg) : null,
        });
      } else {
        runPendingPlayFlight(onlinePrevHandRects);
        if (nextStatus === 'playing' && !onlineMeta.inJoinQueue) {
          maybeCueHumanTurn(nextState, nextMySeat);
        }
      }
    }
  }

  function exitOnlineToSetup({ keepClosingSocket = false } = {}) {
    if (Anim) Anim.cancelDeal();
    cancelPendingResultReveal();
    draggingPlayTileId = null;
    renamingBotSeat = null;
    setOnlineConnecting(false);
    resetCustomHandOrder();
    if (!keepClosingSocket) {
      Multiplayer.disconnect();
    }
    mode = 'solo';
    onlineMeta = {
      code: null,
      mySeat: 0,
      isHost: false,
      inJoinQueue: false,
      queuePosition: 0,
      seats: [],
      status: 'lobby',
      connected: false,
      serverState: null,
      pendingJoinAction: null,
    };
    renderPingPill(null);
    selectedTileId = null;
    $('#settingsBackdrop').hidden = true;
    $('#drawerBackdrop').hidden = true;
    $('#emotePopover').hidden = true;
    render();
  }

  function showSeatBubble(canonicalSeat, text) {
    const visualSeat = canonicalToVisual(canonicalSeat);
    const bubbleEl = $(`#seat${visualSeat}Bubble`);
    if (!bubbleEl) return;
    bubbleEl.textContent = text;
    const isEmojiOnly = !/[a-zA-Z0-9]/.test(String(text || '')) && String(text || '').trim().length <= 6;
    bubbleEl.classList.toggle('is-emoji-only', isEmojiOnly);
    bubbleEl.hidden = false;
    window.clearTimeout(bubbleTimers[visualSeat]);
    bubbleTimers[visualSeat] = window.setTimeout(() => {
      bubbleEl.hidden = true;
    }, 3000);
  }

  /* ========================
   * Shared Human Input & Rendering
   * ======================== */
  function handleHumanTileClick(tile) {
    if (Date.now() < suppressHandClickUntil) return;
    if (Anim && Anim.isDealing()) return;
    const active = getActiveState();
    const mySeat = mode === 'online' ? onlineMeta.mySeat : 0;
    if (active.round.phase !== 'playing' || active.round.currentTurn !== mySeat) return;

    const hand = mode === 'online' ? active.round.myHand || [] : active.round.hands[0];
    const isEmpty = active.round.chain.length === 0;
    const mandatory = isEmpty ? active.round.mandatoryBalak : null;
    const mandatoryAny = isEmpty && Boolean(active.round.mandatoryAnyBalak);
    const legalMoves = Rules.getLegalMoves(hand, active.round.chain, mandatory, mandatoryAny).filter(
      (m) => m.tile.id === tile.id
    );
    if (legalMoves.length === 0) return;

    if (legalMoves.length === 1) {
      executePlay(mySeat, tile.id, legalMoves[0].side);
      return;
    }

    const ends = Rules.getChainEnds(active.round.chain);
    if (!ends || ends.left === ends.right || hand.length === 1) {
      executePlay(mySeat, tile.id, legalMoves[0].side);
      return;
    }

    selectedTileId = selectedTileId === tile.id ? null : tile.id;
    sfx.playTileSelect();
    render();
  }

  function renderLobby() {
    const s = onlineMeta.serverState;
    if (!s) return;

    $('#lobbyCode').textContent = onlineMeta.code || '------';
    $('#lobbyTeamATitle').textContent = `${s.teams.a.avatar} ${s.teams.a.name} · Atas & Bawah`;
    $('#lobbyTeamBTitle').textContent = `${s.teams.b.avatar} ${s.teams.b.name} · Kiri & Kanan`;

    const seatMeta = [
      { seat: 0, slotId: '#lobbySeat0', teamKey: 'a', dirLabel: 'Bawah · Tim A' },
      { seat: 1, slotId: '#lobbySeat1', teamKey: 'b', dirLabel: 'Kiri · Tim B' },
      { seat: 2, slotId: '#lobbySeat2', teamKey: 'a', dirLabel: 'Atas · Tim A' },
      { seat: 3, slotId: '#lobbySeat3', teamKey: 'b', dirLabel: 'Kanan · Tim B' },
    ];

    seatMeta.forEach(({ seat: cSeat, slotId, teamKey, dirLabel }) => {
      const container = $(slotId);
      if (!container) return;
      container.replaceChildren();

      const occ = onlineMeta.seats[cSeat];
      const isMe = cSeat === onlineMeta.mySeat;
      const isOccupied = Boolean(occ && occ.occupied);
      const teamObj = s.teams[teamKey];

      const card = document.createElement('div');
      card.className = `mini-seat-card team-${teamKey}${isMe ? ' is-me' : ''}${isOccupied ? ' occupied' : ' empty'}`;

      const topRow = document.createElement('div');
      topRow.className = 'mini-seat-top';
      const avEl = document.createElement('span');
      avEl.className = 'mini-seat-av';
      avEl.textContent = isOccupied ? teamObj.avatar : '🤖';
      const dirEl = document.createElement('small');
      dirEl.className = 'mini-seat-dir';
      dirEl.textContent = dirLabel;
      topRow.append(avEl, dirEl);

      const nameEl = document.createElement('strong');
      nameEl.className = 'mini-seat-name';
      nameEl.textContent = isOccupied ? occ.name : 'Kursi Kosong';

      const foot = document.createElement('div');
      foot.className = 'mini-seat-foot';

      if (isOccupied) {
        if (occ.isHost) {
          const hostPill = document.createElement('span');
          hostPill.className = 'seat-pill host';
          hostPill.textContent = 'HOST';
          foot.appendChild(hostPill);
        }
        if (isMe) {
          const mePill = document.createElement('span');
          mePill.className = 'seat-pill me';
          mePill.textContent = 'KAMU';
          foot.appendChild(mePill);
        }
        if (!occ.connected) {
          const offPill = document.createElement('span');
          offPill.className = 'seat-pill offline';
          offPill.textContent = 'OFFLINE';
          foot.appendChild(offPill);
        } else if (!occ.isHost) {
          const readyPill = document.createElement('span');
          readyPill.className = `seat-pill ${occ.ready ? 'ready' : 'not-ready'}`;
          readyPill.textContent = occ.ready ? 'SIAP' : 'BELUM SIAP';
          foot.appendChild(readyPill);
        }
      } else {
        const pickBtn = document.createElement('button');
        pickBtn.type = 'button';
        pickBtn.className = 'btn-seat-pick';
        pickBtn.textContent = 'Duduk Di Sini';
        pickBtn.addEventListener('click', () => {
          sfx.playSeatPick();
          Multiplayer.send({ type: 'pick_seat', seat: cSeat });
        });
        foot.appendChild(pickBtn);
      }

      card.append(topRow, nameEl, foot);

      // Host inline controls (no window.prompt)
      if (onlineMeta.isHost && isOccupied && !isMe) {
        const hostActions = document.createElement('div');
        hostActions.className = 'mini-seat-host-actions';
        if (occ.connected) {
          const makeHostBtn = document.createElement('button');
          makeHostBtn.type = 'button';
          makeHostBtn.className = 'btn-seat-mini';
          makeHostBtn.textContent = 'Jadikan Host';
          makeHostBtn.addEventListener('click', () => {
            sfx.playUiClick();
            Multiplayer.send({ type: 'transfer_host', seat: cSeat });
          });
          hostActions.appendChild(makeHostBtn);
        }
        const kickBtn = document.createElement('button');
        kickBtn.type = 'button';
        kickBtn.className = 'btn-seat-mini danger';
        kickBtn.textContent = 'Keluarkan';
        kickBtn.addEventListener('click', () => {
          sfx.playUiClick();
          Multiplayer.send({ type: 'kick_seat', seat: cSeat });
        });
        hostActions.appendChild(kickBtn);
        card.appendChild(hostActions);
      } else if (onlineMeta.isHost && !isOccupied) {
        if (renamingBotSeat === cSeat) {
          const row = document.createElement('div');
          row.className = 'bot-rename-row';
          const input = document.createElement('input');
          input.type = 'text';
          input.maxLength = 16;
          input.value = (occ && occ.name) || teamObj.players[Rules.SEAT_PLAYER_INDEX[cSeat]] || '';
          input.setAttribute('aria-label', 'Nama bot baru');
          const saveBtn = document.createElement('button');
          saveBtn.type = 'button';
          saveBtn.className = 'btn-seat-mini';
          saveBtn.textContent = 'Simpan';
          const submitRename = () => {
            const nextName = input.value.trim();
            renamingBotSeat = null;
            if (nextName) {
              Multiplayer.send({ type: 'rename_bot', seat: cSeat, name: nextName });
            } else {
              renderLobby();
            }
          };
          saveBtn.addEventListener('click', submitRename);
          input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              submitRename();
            } else if (e.key === 'Escape') {
              renamingBotSeat = null;
              renderLobby();
            }
          });
          row.append(input, saveBtn);
          card.appendChild(row);
          window.setTimeout(() => input.focus(), 0);
        } else {
          const hostActions = document.createElement('div');
          hostActions.className = 'mini-seat-host-actions';
          const renameBtn = document.createElement('button');
          renameBtn.type = 'button';
          renameBtn.className = 'btn-seat-mini';
          renameBtn.textContent = `Rename Bot (${(occ && occ.name) || teamObj.players[Rules.SEAT_PLAYER_INDEX[cSeat]]})`;
          renameBtn.addEventListener('click', () => {
            renamingBotSeat = cSeat;
            renderLobby();
          });
          hostActions.appendChild(renameBtn);
          card.appendChild(hostActions);
        }
      }

      container.appendChild(card);
    });

    const isHost = Boolean(onlineMeta.isHost);
    const hostSettings = $('#lobbyHostSettings');
    const guestSummary = $('#lobbyGuestSummary');
    if (hostSettings) hostSettings.hidden = !isHost;
    if (guestSummary) guestSummary.hidden = isHost;

    const form = $('#lobbySettingsForm');
    if (form && isHost) {
      const syncInput = (el, val) => {
        if (el && document.activeElement !== el) el.value = val;
        if (el) el.disabled = false;
      };
      syncInput(form.teamAName, s.teams.a.name);
      syncInput(form.teamAAvatar, s.teams.a.avatar);
      syncInput(form.teamBName, s.teams.b.name);
      syncInput(form.teamBAvatar, s.teams.b.avatar);
      syncInput(form.setTarget, s.setTarget);
      syncInput(form.matchPointTarget, s.matchPointTarget ?? '');
      syncInput(form.aiSpeed, s.aiSpeed);
      syncInput(form.aiLevel, s.aiLevel || 'normal');
      syncInput(form.turnTimeoutSec, String(s.turnTimeoutSec || 0));
    }

    if (!isHost) {
      const aBadge = $('#guestTeamABadge');
      const bBadge = $('#guestTeamBBadge');
      const targetBadge = $('#guestTargetBadge');
      const mpBadge = $('#guestMatchPointBadge');
      const speedBadge = $('#guestAiSpeedBadge');
      const levelBadge = $('#guestAiLevelBadge');
      const timerBadge = $('#guestTurnTimerBadge');
      if (aBadge) aBadge.textContent = `${s.teams.a.avatar} ${s.teams.a.name}`;
      if (bBadge) bBadge.textContent = `${s.teams.b.avatar} ${s.teams.b.name}`;
      if (targetBadge) targetBadge.textContent = `Target Set: ${s.setTarget}`;
      if (mpBadge) {
        mpBadge.textContent = s.matchPointTarget
          ? `Match Point: ${s.matchPointTarget} set`
          : 'Match Point: Tanpa batas';
      }
      if (speedBadge) {
        speedBadge.textContent = `Bot: ${AI_SPEED_LABELS[s.aiSpeed] || 'Normal'}`;
      }
      if (levelBadge) {
        levelBadge.textContent = `Level AI: ${AI_LEVEL_LABELS[s.aiLevel] || 'Normal'}`;
      }
      if (timerBadge) {
        const sec = Number(s.turnTimeoutSec || 0);
        timerBadge.textContent = sec > 0 ? `Giliran: ${sec} detik` : 'Giliran: Bebas';
      }
    }

    const humanCount = onlineMeta.seats.filter((seat) => seat && seat.occupied).length;
    const botCount = 4 - humanCount;
    const startBtn = $('#lobbyStartBtn');
    const readyBtn = $('#lobbyReadyBtn');
    const waitMsg = $('#lobbyWaitMsg');
    if (readyBtn) {
      const mySeatObj = onlineMeta.seats[onlineMeta.mySeat];
      const isReady = Boolean(mySeatObj && mySeatObj.ready);
      readyBtn.hidden = isHost;
      readyBtn.classList.toggle('is-ready', isReady);
      readyBtn.textContent = isReady ? '✓ Siap!' : 'Siap Main';
    }
    if (startBtn && waitMsg) {
      startBtn.hidden = !isHost;
      waitMsg.hidden = isHost;
      startBtn.textContent = `Mulai Pertandingan (${humanCount} Pemain + ${botCount} Bot AI)`;
    }
  }

  function renderSeats() {
    const active = getActiveState();
    const isPlaying = active.round.phase === 'playing';

    [0, 1, 2, 3].forEach((visualSeat) => {
      const canonicalSeat = visualToCanonical(visualSeat);
      const seatEl = $(`#seat${visualSeat}`);
      if (!seatEl) return;

      const teamKey = Rules.SEAT_TEAM[canonicalSeat];
      const playerIdx = Rules.SEAT_PLAYER_INDEX[canonicalSeat];
      const team = active.teams[teamKey];
      const count = active.round.handCounts
        ? active.round.handCounts[canonicalSeat]
        : active.round.hands[canonicalSeat].length;

      seatEl.classList.toggle('active-turn', isPlaying && active.round.currentTurn === canonicalSeat);
      seatEl.classList.toggle('seat-team-a', teamKey === 'a');
      seatEl.classList.toggle('seat-team-b', teamKey === 'b');
      $(`#seat${visualSeat}Avatar`).textContent = team.avatar;
      $(`#seat${visualSeat}Name`).textContent = team.players[playerIdx];
      $(`#seat${visualSeat}Count`).textContent = String(count);

      const statusEl = $(`#seat${visualSeat}Status`);
      if (statusEl) {
        if (mode === 'online') {
          const occ = onlineMeta.seats[canonicalSeat];
          if (occ && occ.occupied && !occ.connected) {
            statusEl.textContent = occ.botControl ? 'BOT' : 'OFF';
            statusEl.hidden = false;
          } else {
            statusEl.hidden = true;
          }
        } else {
          statusEl.hidden = true;
        }
      }

      const passEl = $(`#seat${visualSeat}Pass`);
      if (passEl) {
        const diff = ((active.round.currentTurn - canonicalSeat) % 4 + 4) % 4;
        const passedRecently =
          isPlaying && active.round.consecutivePasses > 0 && diff > 0 && diff <= active.round.consecutivePasses;
        if (passedRecently) {
          passEl.hidden = false;
          if (!passShownAt[canonicalSeat]) {
            passShownAt[canonicalSeat] = Date.now();
            passEl.classList.remove('dimmed');
            window.clearTimeout(passDimTimers[canonicalSeat]);
            passDimTimers[canonicalSeat] = window.setTimeout(() => {
              const livePassEl = $(`#seat${canonicalToVisual(canonicalSeat)}Pass`);
              if (livePassEl && !livePassEl.hidden) {
                livePassEl.classList.add('dimmed');
              }
            }, 2500);
          } else if (Date.now() - passShownAt[canonicalSeat] >= 2500) {
            passEl.classList.add('dimmed');
          }
        } else {
          passShownAt[canonicalSeat] = 0;
          window.clearTimeout(passDimTimers[canonicalSeat]);
          passEl.classList.remove('dimmed');
          passEl.hidden = true;
        }
      }
    });
  }

  function bindHandTileDrag(wrap, tile, handEl, canPlay) {
    let pointerId = null;
    let startX = 0;
    let startY = 0;
    let dragMode = null; // null | 'reorder' | 'play'
    let lastClientX = 0;
    let lastClientY = 0;
    let dragGhostEl = null;
    let dragGhostW = 42;
    let dragGhostH = 82;
    let fingerLiftY = 14;
    let hoveredSide = null;

    const cleanupGhost = (animateBackToWrap = false) => {
      const ghost = dragGhostEl;
      dragGhostEl = null;
      draggingPlayTileId = null;
      hoveredSide = null;
      wrap.classList.remove('is-dragging', 'is-drag-play', 'is-drag-source');
      wrap.style.transform = '';
      if (!ghost) return;
      if (animateBackToWrap && typeof ghost.animate === 'function') {
        const cur = ghost.getBoundingClientRect();
        const home = wrap.getBoundingClientRect();
        const backDx = home.left + home.width / 2 - (cur.left + cur.width / 2);
        const backDy = home.top + home.height / 2 - (cur.top + cur.height / 2);
        const anim = ghost.animate(
          [
            { transform: 'translate(0, 0) scale(1.06)', opacity: 1 },
            { transform: `translate(${backDx}px, ${backDy}px) scale(1)`, opacity: 0.92 },
          ],
          { duration: 175, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' }
        );
        anim.onfinish = () => ghost.remove();
        anim.oncancel = () => ghost.remove();
      } else {
        ghost.remove();
      }
    };

    const updateBoardDragTarget = (ghostCx, ghostCy) => {
      const handRect = handEl.getBoundingClientRect();
      const overTable = ghostCy < handRect.top + 14;
      const ghostSlots = Array.from(document.querySelectorAll('#boardArena .ghost-slot'));
      const bannerEl = $('#turnBanner');

      if (!overTable || ghostSlots.length === 0) {
        ghostSlots.forEach((g) => g.classList.remove('drag-hover', 'drag-other'));
        hoveredSide = null;
        if (dragGhostEl) dragGhostEl.style.transform = 'scale(1.06) rotate(0deg)';
        if (bannerEl) {
          bannerEl.textContent = overTable
            ? 'Lepas di meja untuk turunkan kartu'
            : 'Geser ke atas meja untuk turun kartu (lepas di sini untuk batal)';
        }
        return;
      }

      // Lock onto closest valid ghost slot (Left, Right, or Center)
      let bestSlot = ghostSlots[0];
      let bestDist = Infinity;
      ghostSlots.forEach((slotEl) => {
        const sr = slotEl.getBoundingClientRect();
        const scx = sr.left + sr.width / 2;
        const scy = sr.top + sr.height / 2;
        const d = Math.hypot(ghostCx - scx, ghostCy - scy);
        if (d < bestDist) {
          bestDist = d;
          bestSlot = slotEl;
        }
      });

      const nextSide =
        bestSlot.dataset.side || (bestSlot.classList.contains('center-slot') ? 'center' : 'left');
      if (nextSide !== hoveredSide) {
        hoveredSide = nextSide;
        sfx.playCardDealTick(nextSide === 'left' ? 1 : 4);
      }

      ghostSlots.forEach((slotEl) => {
        const isBest = slotEl === bestSlot;
        slotEl.classList.toggle('drag-hover', isBest);
        slotEl.classList.toggle('drag-other', !isBest);
      });

      // Gently tilt floating card toward the chosen slot orientation
      if (dragGhostEl) {
        const targetOrient = bestSlot.dataset.orientation || 'horizontal';
        const sr = bestSlot.getBoundingClientRect();
        const tilt = targetOrient === 'horizontal'
          ? (ghostCx < sr.left + sr.width / 2 ? 22 : -22)
          : 0;
        dragGhostEl.style.transform = `scale(1.09) rotate(${tilt}deg)`;
      }

      if (bannerEl) {
        const pipTxt = bestSlot.querySelector('.ghost-slot-pip')?.textContent || '';
        const isCenter = bestSlot.classList.contains('center-slot');
        if (isCenter) {
          bannerEl.textContent = `Lepas kartu untuk turun pembuka (${pipTxt})`;
        } else {
          const sideName = hoveredSide === 'left' ? 'KIRI' : 'KANAN';
          bannerEl.textContent =
            ghostSlots.length > 1
              ? `Lepas untuk taruh di ${sideName} (${pipTxt}) · Geser untuk ganti sisi`
              : `Lepas untuk taruh di ${sideName} (${pipTxt})`;
        }
      }
    };

    wrap.addEventListener('pointerdown', (e) => {
      if (Anim && Anim.isDealing()) return;
      if (e.button !== undefined && e.button !== 0) return;
      pointerId = e.pointerId;
      startX = e.clientX;
      startY = e.clientY;
      lastClientX = e.clientX;
      lastClientY = e.clientY;
      dragMode = null;
      hoveredSide = null;
      fingerLiftY = e.pointerType === 'touch' ? 36 : 10;
    });

    wrap.addEventListener('pointermove', (e) => {
      if (pointerId !== e.pointerId) return;
      lastClientX = e.clientX;
      lastClientY = e.clientY;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;

      if (!dragMode) {
        const dist = Math.hypot(dx, dy);
        if (dist < 10) return;

        if (canPlay && dy < -10 && Math.abs(dy) > Math.abs(dx) * 0.85) {
          // Upward drag on playable tile -> spawn free-floating card over entire table!
          dragMode = 'play';
          suppressHandClickUntil = Date.now() + 500;
          wrap.setPointerCapture(e.pointerId);

          const srcRect = wrap.getBoundingClientRect();
          dragGhostW = srcRect.width;
          dragGhostH = srcRect.height;

          const layer = ensureDragLayer();
          dragGhostEl = Board.renderTileElement(tile.a, tile.b, {
            orientation: 'vertical',
            playable: true,
            selected: true,
          });
          dragGhostEl.classList.add('drag-play-ghost');
          dragGhostEl.style.width = `${dragGhostW}px`;
          dragGhostEl.style.height = `${dragGhostH}px`;
          dragGhostEl.style.left = `${e.clientX - dragGhostW / 2}px`;
          dragGhostEl.style.top = `${e.clientY - dragGhostH / 2 - fingerLiftY}px`;
          layer.appendChild(dragGhostEl);

          wrap.classList.add('is-drag-source');
          draggingPlayTileId = tile.id;
          sfx.playTileSelect();
          renderBoardArea();
        } else if (Math.abs(dx) >= 10) {
          // Horizontal drag -> reorder cards in hand
          dragMode = 'reorder';
          suppressHandClickUntil = Date.now() + 500;
          wrap.setPointerCapture(e.pointerId);
          wrap.classList.add('is-dragging');
          sfx.playCardDealTick(2);
        } else {
          return;
        }
      }

      e.preventDefault();

      if (dragMode === 'play' && dragGhostEl) {
        const gx = e.clientX - dragGhostW / 2;
        const gy = e.clientY - dragGhostH / 2 - fingerLiftY;
        dragGhostEl.style.left = `${gx}px`;
        dragGhostEl.style.top = `${gy}px`;
        updateBoardDragTarget(gx + dragGhostW / 2, gy + dragGhostH / 2);
        return;
      }

      // Reorder mode: follow finger horizontally + live FLIP neighbor swap
      wrap.style.transform = `translate3d(${dx}px, -10px, 0) scale(1.07)`;

      const siblings = Array.from(handEl.querySelectorAll('.hand-tile-wrap'));
      const myIdx = siblings.indexOf(wrap);
      if (myIdx === -1) return;

      const dragCenterX = wrap.getBoundingClientRect().left + wrap.getBoundingClientRect().width / 2;
      let swapIdx = -1;
      for (let i = 0; i < siblings.length; i += 1) {
        if (i === myIdx) continue;
        const r = siblings[i].getBoundingClientRect();
        const mid = r.left + r.width / 2;
        if ((i < myIdx && dragCenterX < mid) || (i > myIdx && dragCenterX > mid)) {
          swapIdx = i;
          break;
        }
      }

      if (swapIdx !== -1) {
        const prevRects = Anim ? Anim.captureHandRects(handEl) : null;
        if (prevRects) prevRects.delete(tile.id);

        const targetSibling = siblings[swapIdx];
        const beforeRect = wrap.getBoundingClientRect();
        if (swapIdx < myIdx) {
          handEl.insertBefore(wrap, targetSibling);
        } else {
          handEl.insertBefore(wrap, targetSibling.nextSibling);
        }

        const afterRect = wrap.getBoundingClientRect();
        startX += afterRect.left - beforeRect.left;
        const nextDx = e.clientX - startX;
        wrap.style.transform = `translate3d(${nextDx}px, -10px, 0) scale(1.07)`;

        customHandOrder = Array.from(handEl.querySelectorAll('.hand-tile-wrap')).map((el) => el.dataset.tileId);
        if (Anim && prevRects) {
          Anim.playHandFLIP(handEl, prevRects, 180);
        }
        sfx.playCardDealTick(swapIdx);
      }
    });

    const finishDrag = (e) => {
      if (pointerId !== e.pointerId) return;
      pointerId = null;
      if (!dragMode) return;

      const endedMode = dragMode;
      const chosenSide = hoveredSide;
      const liftedRect = dragGhostEl ? dragGhostEl.getBoundingClientRect() : wrap.getBoundingClientRect();
      dragMode = null;
      suppressHandClickUntil = Date.now() + 260;

      if (wrap.hasPointerCapture && wrap.hasPointerCapture(e.pointerId)) {
        try {
          wrap.releasePointerCapture(e.pointerId);
        } catch {
          // Ignore release errors.
        }
      }

      if (endedMode === 'play') {
        if (chosenSide && canPlay && e.type !== 'pointercancel') {
          cleanupGhost(false);
          const mySeat = mode === 'online' ? onlineMeta.mySeat : 0;
          executePlay(mySeat, tile.id, chosenSide, liftedRect);
          return;
        }
        cleanupGhost(true);
        renderBoardArea();
        sfx.playCardDealTick(0);
        return;
      }

      wrap.classList.remove('is-dragging');
      wrap.style.transform = '';
      sfx.playCardDealTick(0);
    };

    wrap.addEventListener('pointerup', finishDrag);
    wrap.addEventListener('pointercancel', finishDrag);
  }

  function renderHumanHand() {
    const handEl = $('#humanHand');
    if (!handEl) return;
    handEl.replaceChildren();

    const active = getActiveState();
    const isSpectatorQueue = mode === 'online' && Boolean(onlineMeta.inJoinQueue);
    const queueBanner = $('#spectatorQueueBanner');
    const switchBtn = $('#switchPartnerBtn');

    if (isSpectatorQueue) {
      if (queueBanner) {
        queueBanner.hidden = false;
        queueBanner.textContent = `⏳ Kamu di antrean #${onlineMeta.queuePosition || 1} — otomatis masuk menggantikan Bot setelah ronde ini selesai.`;
      }
      if (switchBtn) switchBtn.hidden = true;
      const sortBtn = $('#sortHandBtn');
      if (sortBtn) sortBtn.disabled = true;
      const passBtn = $('#passBtn');
      if (passBtn) {
        passBtn.disabled = true;
        passBtn.classList.remove('can-pass');
      }
      return;
    }

    if (queueBanner) queueBanner.hidden = true;

    const mySeat = mode === 'online' ? onlineMeta.mySeat : 0;
    const rawHand = mode === 'online' ? active.round.myHand || [] : active.round.hands[0];
    const hand = getOrderedHand(rawHand);
    const isHumanTurn = active.round.phase === 'playing' && active.round.currentTurn === mySeat;
    const isEmpty = active.round.chain.length === 0;
    const mandatory = isEmpty ? active.round.mandatoryBalak : null;
    const mandatoryAny = isEmpty && Boolean(active.round.mandatoryAnyBalak);
    const legalMoves = isHumanTurn
      ? Rules.getLegalMoves(hand, active.round.chain, mandatory, mandatoryAny)
      : [];
    const legalIds = new Set(legalMoves.map((m) => m.tile.id));

    if (switchBtn) {
      const canSwitch =
        isHumanTurn &&
        isEmpty &&
        mandatory === null &&
        !active.round.openingSwitchUsed;
      switchBtn.hidden = !canSwitch;
    }

    hand.forEach((tile) => {
      const canPlay = legalIds.has(tile.id);
      const isMandatoryTile =
        isHumanTurn &&
        ((mandatory !== null && tile.a === mandatory && tile.b === mandatory) ||
          (mandatoryAny && tile.a === tile.b));

      const wrap = document.createElement('div');
      wrap.className = 'hand-tile-wrap';
      wrap.dataset.tileId = tile.id;

      const flipper = document.createElement('div');
      flipper.className = 'hand-tile-flipper';

      const tileEl = Board.renderTileElement(tile.a, tile.b, {
        orientation: 'vertical',
        playable: canPlay,
        selected: selectedTileId === tile.id,
        disabled: isHumanTurn && !canPlay,
        isMandatory: isMandatoryTile,
        interactive: true,
      });
      tileEl.classList.add('hand-face-front');

      if (canPlay) {
        tileEl.addEventListener('click', () => handleHumanTileClick(tile));
      } else {
        tileEl.disabled = true;
      }

      const backEl = document.createElement('div');
      backEl.className = 'domino-back-tile hand-face-back';
      backEl.setAttribute('aria-hidden', 'true');
      backEl.innerHTML = '<span class="back-inner"><span class="back-emblem"></span></span>';

      flipper.appendChild(tileEl);
      flipper.appendChild(backEl);
      wrap.appendChild(flipper);
      bindHandTileDrag(wrap, tile, handEl, canPlay);
      handEl.appendChild(wrap);
    });

    const sortBtn = $('#sortHandBtn');
    if (sortBtn) {
      sortBtn.disabled = hand.length < 2;
    }

    const passBtn = $('#passBtn');
    if (passBtn) {
      // Skip/Lewat is now fully automatic — hide manual button to keep table clean
      passBtn.hidden = true;
      passBtn.disabled = true;
      passBtn.classList.remove('can-pass');
    }

    const flashEndBox = (el) => {
      el.classList.remove('end-flash');
      void el.offsetWidth;
      el.classList.add('end-flash');
    };

    const ends = Rules.getChainEnds(active.round.chain);
    const endsIndicator = $('#openEndsIndicator');
    const endsLabel = $('#openEndsLabel');
    const endLeftBox = $('#endLeftBox');
    const endRightBox = $('#endRightBox');
    if (endsIndicator && endsLabel && endLeftBox && endRightBox) {
      if (ends) {
        endsLabel.textContent = 'Ujung';
        endLeftBox.textContent = String(ends.left);
        endRightBox.textContent = String(ends.right);
        endRightBox.hidden = false;
        endsIndicator.classList.remove('is-mandatory', 'is-free');
        if (lastDisplayedEnds.left !== null && lastDisplayedEnds.left !== ends.left) flashEndBox(endLeftBox);
        if (lastDisplayedEnds.right !== null && lastDisplayedEnds.right !== ends.right) flashEndBox(endRightBox);
        lastDisplayedEnds = { left: ends.left, right: ends.right };
      } else if (mandatory !== null) {
        endsLabel.textContent = 'Wajib';
        endLeftBox.textContent = String(mandatory);
        endRightBox.textContent = String(mandatory);
        endRightBox.hidden = false;
        endsIndicator.classList.add('is-mandatory');
        endsIndicator.classList.remove('is-free');
        lastDisplayedEnds = { left: null, right: null };
      } else if (isHumanTurn && mandatoryAny) {
        endsLabel.textContent = 'Wajib';
        endLeftBox.textContent = 'BALAK';
        endRightBox.hidden = true;
        endsIndicator.classList.add('is-mandatory');
        endsIndicator.classList.remove('is-free');
        lastDisplayedEnds = { left: null, right: null };
      } else if (isHumanTurn) {
        endsLabel.textContent = 'Bebas';
        endLeftBox.textContent = '★';
        endRightBox.hidden = true;
        endsIndicator.classList.add('is-free');
        endsIndicator.classList.remove('is-mandatory');
        lastDisplayedEnds = { left: null, right: null };
      } else {
        endsLabel.textContent = 'Awal';
        endLeftBox.textContent = '—';
        endRightBox.hidden = true;
        endsIndicator.classList.remove('is-mandatory', 'is-free');
        lastDisplayedEnds = { left: null, right: null };
      }
    }
  }

  function renderBoardArea() {
    const active = getActiveState();
    const arenaEl = $('#boardArena');
    const bannerEl = $('#turnBanner');

    const chain = active.round.chain;
    const ends = Rules.getChainEnds(chain);
    const mySeat = mode === 'online' ? onlineMeta.mySeat : 0;
    const myHand = mode === 'online' ? active.round.myHand || [] : active.round.hands[0];
    const isHumanTurn = active.round.phase === 'playing' && active.round.currentTurn === mySeat;
    const isEmpty = chain.length === 0;
    const mandatory = isEmpty ? active.round.mandatoryBalak : null;
    const mandatoryAny = isEmpty && Boolean(active.round.mandatoryAnyBalak);
    const legalMoves = isHumanTurn ? Rules.getLegalMoves(myHand, chain, mandatory, mandatoryAny) : [];

    let showLeftDrop = false;
    let showRightDrop = false;
    let showCenterDrop = false;
    let selectedTile = null;
    const activeDropTileId = draggingPlayTileId || selectedTileId;
    if (isHumanTurn && activeDropTileId) {
      selectedTile = myHand.find((t) => t.id === activeDropTileId) || null;
      if (selectedTile) {
        if (ends) {
          showLeftDrop = selectedTile.a === ends.left || selectedTile.b === ends.left;
          showRightDrop = selectedTile.a === ends.right || selectedTile.b === ends.right;
        } else if (draggingPlayTileId) {
          showCenterDrop = true;
        }
      }
    }

    const emptyLabel =
      mandatory !== null
        ? `Ronde Pembuka Set ${active.setNumber}: Wajib Balak ${mandatory}|${mandatory}`
        : `Meja Kosong · Giliran ${seatDisplayName(active.round.starterSeat, active)}`;

    let lastIndex = -1;
    if (chain.length > 0 && active.round.lastPlayedTileId) {
      lastIndex = chain.findIndex((node) => node.id === active.round.lastPlayedTileId);
    }
    if (lastIndex === -1 && chain.length > 0 && active.round.lastPlayedSeat !== null) {
      lastIndex = chain.reduce(
        (idx, node, i) => (node.playedBy === active.round.lastPlayedSeat ? i : idx),
        -1
      );
    }

    Board.renderBoard(arenaEl, chain, active.round.anchorIndex, {
      lastIndex,
      showLeftDrop,
      showRightDrop,
      showCenterDrop,
      selectedTile,
      emptyLabel,
      suppressLandAnim: Boolean(pendingPlayFlight),
      onDropClick: (side) => {
        if (selectedTileId) executePlay(mySeat, selectedTileId, side);
      },
    });

    if (bannerEl) {
      bannerEl.classList.remove('banner-pass-alert');
      if (active.round.phase === 'playing') {
        const turnName = seatDisplayName(active.round.currentTurn, active);
        if (active.round.currentTurn === mySeat) {
          if (legalMoves.length === 0) {
            bannerEl.textContent = 'Tidak ada kartu cocok — Lewat otomatis...';
            bannerEl.classList.add('banner-pass-alert');
          } else if (chain.length === 0 && mandatory !== null) {
            bannerEl.textContent = `Giliranmu! Turunkan Balak ${mandatory}|${mandatory}`;
          } else if (chain.length === 0 && mandatoryAny) {
            bannerEl.textContent = 'Giliranmu! Wajib turun Balak';
          } else if (selectedTileId) {
            bannerEl.textContent = 'Tap slot berkedip Kiri atau Kanan di meja';
          } else {
            bannerEl.textContent = 'Giliranmu! Pilih kartu yang menyala';
          }
        } else {
          bannerEl.textContent = `Giliran ${turnName} berpikir...`;
        }
      } else {
        bannerEl.textContent = 'Ronde selesai';
      }
    }
  }

  function renderHud() {
    const active = getActiveState();
    const { a, b } = active.teams;
    const target = active.setTarget;
    const pctA = `${Math.min(100, (a.score / target) * 100)}%`;
    const pctB = `${Math.min(100, (b.score / target) * 100)}%`;

    // Slim Topbar Score Pill
    $('#miniAvatarA').textContent = a.avatar;
    $('#miniScoreA').textContent = a.score;
    $('#miniScoreA').classList.toggle('leading', a.score > b.score);
    $('#miniProgA').style.width = pctA;

    $('#miniAvatarB').textContent = b.avatar;
    $('#miniScoreB').textContent = b.score;
    $('#miniScoreB').classList.toggle('leading', b.score > a.score);
    $('#miniProgB').style.width = pctB;

    $('#miniSetScore').textContent = `${a.matches}–${b.matches}`;
    $('#miniSetMeta').textContent = `S${active.setNumber}·R${active.roundNumber}`;

    // Full Drawer Scoreboard
    $('#hudAvatarA').textContent = a.avatar;
    $('#hudNameA').textContent = a.name;
    $('#scoreA').textContent = a.score;
    $('#scoreA').classList.toggle('leading', a.score > b.score);
    $('#progressA').style.width = pctA;
    $('#setPointA').hidden = a.score < target;

    $('#hudAvatarB').textContent = b.avatar;
    $('#hudNameB').textContent = b.name;
    $('#scoreB').textContent = b.score;
    $('#scoreB').classList.toggle('leading', b.score > a.score);
    $('#progressB').style.width = pctB;
    $('#setPointB').hidden = b.score < target;

    $('#setLabel').textContent = `SET ${active.setNumber}`;
    $('#roundLabel').textContent = `ROUND ${String(active.roundNumber).padStart(2, '0')}`;
    $('#targetLabel').textContent = `TARGET ${target}`;
    $('#setScore').textContent = `${a.matches}–${b.matches}`;

    const balak = Rules.getMandatoryBalak(active.setNumber);
    $('#balakMini').textContent = `${balak}|${balak}`;
    const balakDetail = $('#balakDetail');
    if (balakDetail) balakDetail.textContent = `${balak}|${balak}`;

    const qCount = active.waitingTeams.length;
    $('#queueCount').textContent = qCount;
    const menuBadge = $('#menuBadge');
    if (menuBadge) {
      menuBadge.textContent = qCount > 0 ? String(qCount) : '';
      menuBadge.hidden = qCount <= 0;
    }

    const isOnline = mode === 'online';
    const emoteBtn = $('#emoteBtn');
    const drawerOnlineBox = $('#drawerOnlineBox');
    const menuOnlineDot = $('#menuOnlineDot');
    if (emoteBtn) emoteBtn.hidden = !isOnline || Boolean(onlineMeta.inJoinQueue);
    if (drawerOnlineBox) {
      drawerOnlineBox.hidden = !isOnline;
      if (isOnline) $('#onlineRoomCode').textContent = onlineMeta.code || '------';
    }
    if (menuOnlineDot) menuOnlineDot.hidden = !isOnline || qCount > 0;

    updateClockUI();
  }

  function renderDrawer() {
    const active = getActiveState();
    const rosterList = $('#rosterList');
    if (rosterList) {
      rosterList.replaceChildren();
      ['a', 'b'].forEach((key) => {
        const team = active.teams[key];
        const li = document.createElement('li');
        const left = document.createElement('span');
        left.textContent = `${team.avatar} `;
        const strong = document.createElement('strong');
        strong.textContent = team.name;
        left.appendChild(strong);
        const right = document.createElement('span');
        right.textContent = team.players.join(' & ');
        li.append(left, right);
        rosterList.appendChild(li);
      });
    }

    const queueForm = $('#queueForm');
    if (queueForm) {
      queueForm.hidden = mode === 'online' && !onlineMeta.isHost;
    }

    const queueRuleNote = $('#queueRuleNote');
    if (queueRuleNote) {
      queueRuleNote.textContent =
        active.matchPointTarget === null
          ? 'Target match point tanpa batas. Isi target match point di Pengaturan untuk mengaktifkan rotasi tim otomatis.'
          : `Tim pertama yang mencapai ${active.matchPointTarget} set menang. Tim kalah masuk ke akhir antrean dan digantikan tim antrean pertama.`;
    }

    const queueList = $('#queueList');
    if (queueList) {
      queueList.replaceChildren();
      active.waitingTeams.forEach((team, idx) => {
        const li = document.createElement('li');
        const main = document.createElement('div');
        main.className = 'queue-item-main';
        const av = document.createElement('span');
        av.textContent = team.avatar;
        const info = document.createElement('div');
        const title = document.createElement('strong');
        title.textContent = `${idx + 1}. ${team.name}`;
        const players = document.createElement('small');
        players.textContent = team.players.join(' & ');
        info.append(title, players);
        main.append(av, info);
        li.appendChild(main);

        if (mode === 'solo' || onlineMeta.isHost) {
          const del = document.createElement('button');
          del.type = 'button';
          del.className = 'remove-queue-btn';
          del.textContent = '×';
          del.setAttribute('aria-label', `Hapus ${team.name}`);
          del.addEventListener('click', () => {
            if (mode === 'online') {
              Multiplayer.send({ type: 'queue_remove', index: idx });
            } else {
              state.waitingTeams.splice(idx, 1);
              saveAndRender();
            }
          });
          li.appendChild(del);
        }

        queueList.appendChild(li);
      });
    }

    $('#drawerQueueCount').textContent = active.waitingTeams.length;
    $('#emptyQueueMsg').hidden = active.waitingTeams.length > 0;

    const historyList = $('#historyList');
    if (historyList) {
      historyList.replaceChildren();
      active.history.forEach((item) => {
        const li = document.createElement('li');
        const txt = document.createElement('span');
        txt.textContent = item.text;
        const time = document.createElement('span');
        time.className = 'history-time';
        time.textContent = item.time;
        li.append(txt, time);
        historyList.appendChild(li);
      });
    }
    $('#emptyHistoryMsg').hidden = active.history.length > 0;
    renderStatsPane();
  }

  function renderResultModal() {
    const active = getActiveState();
    const backdrop = $('#resultBackdrop');
    const phase = active.round.phase;
    const show = !resultModalSuppressed && isOutcomePhase(phase);
    if (!backdrop) return;
    backdrop.hidden = !show;
    if (!show || !active.round.lastResult) return;

    const res = active.round.lastResult;
    const nextBalak = Rules.getMandatoryBalak(active.setNumber + 1);
    const { a, b } = active.teams;
    const myTeam = mode === 'online' ? Rules.SEAT_TEAM[onlineMeta.mySeat] : 'a';
    const isHostOrSolo = mode === 'solo' || onlineMeta.isHost;

    $('#resNameA').textContent = `${a.avatar} ${a.name}`;
    $('#resScoreA').textContent = a.score;
    $('#resMatchesA').textContent = `${a.matches} set`;
    $('#resNameB').textContent = `${b.avatar} ${b.name}`;
    $('#resScoreB').textContent = b.score;
    $('#resMatchesB').textContent = `${b.matches} set`;

    const breakdownEl = $('#deadlockBreakdown');
    breakdownEl.replaceChildren();
    if (res.deadlock) {
      breakdownEl.hidden = false;
      const dl = res.deadlock;
      if (Number.isInteger(dl.closerSeat) && Number.isInteger(dl.leftOpponentSeat)) {
        const heading = document.createElement('strong');
        heading.textContent = 'Adu Biji Kandang / Buntu (1 vs 1):';
        const line1 = document.createElement('div');
        line1.textContent = `Pembuat kandang — ${seatDisplayName(dl.closerSeat, active)}: ${dl.closerPips} biji${dl.closerTiles ? ` (${dl.closerTiles})` : ''}`;
        const line2 = document.createElement('div');
        line2.textContent = `Lawan sebelah kiri — ${seatDisplayName(dl.leftOpponentSeat, active)}: ${dl.leftOpponentPips} biji${dl.leftOpponentTiles ? ` (${dl.leftOpponentTiles})` : ''}`;
        breakdownEl.append(heading, line1, line2);
        if (dl.isTie) {
          const tieLine = document.createElement('div');
          tieLine.textContent = 'Seri — pembuat kandang kalah (+2 poin untuk lawan).';
          breakdownEl.appendChild(tieLine);
        }
      } else {
        const legacy = document.createElement('div');
        legacy.textContent = `${a.name}: ${dl.teamAPips} biji · ${b.name}: ${dl.teamBPips} biji`;
        breakdownEl.appendChild(legacy);
      }
    } else {
      breakdownEl.hidden = true;
    }

    const handsRevealEl = $('#roundHandsReveal');
    if (handsRevealEl) {
      handsRevealEl.replaceChildren();
      const allHands = mode === 'online' ? active.round.revealedHands : active.round.hands;
      if (Array.isArray(allHands) && allHands.length === 4) {
        handsRevealEl.hidden = false;
        const heading = document.createElement('p');
        heading.className = 'reveal-hands-title';
        heading.textContent = 'Sisa Kartu Semua Pemain';
        handsRevealEl.appendChild(heading);

        const grid = document.createElement('div');
        grid.className = 'reveal-hands-grid';

        const order = [0, 2, 1, 3].map((v) => visualToCanonical(v));
        order.forEach((cSeat) => {
          const seatHand = allHands[cSeat] || [];
          const teamKey = Rules.SEAT_TEAM[cSeat];
          const teamObj = active.teams[teamKey];
          const pips = Rules.sumHandPips(seatHand);
          const isEmpty = seatHand.length === 0;
          const isKandangSeat =
            res.deadlock &&
            (res.deadlock.closerSeat === cSeat || res.deadlock.leftOpponentSeat === cSeat);

          const row = document.createElement('div');
          row.className = `reveal-hand-row team-${teamKey}${isEmpty ? ' is-finisher' : ''}${isKandangSeat ? ' is-kandang-duel' : ''}`;

          const meta = document.createElement('div');
          meta.className = 'reveal-hand-meta';
          const nameWrap = document.createElement('span');
          nameWrap.className = 'reveal-hand-name';
          nameWrap.textContent = `${teamObj.avatar} ${seatDisplayName(cSeat, active)}`;
          const pipBadge = document.createElement('b');
          pipBadge.className = `reveal-hand-pips${isEmpty ? ' zero' : ''}`;
          pipBadge.textContent = isEmpty ? 'HABIS!' : `${pips} biji`;
          meta.append(nameWrap, pipBadge);

          const tilesWrap = document.createElement('div');
          tilesWrap.className = 'reveal-hand-tiles';
          if (isEmpty) {
            const doneTag = document.createElement('span');
            doneTag.className = 'reveal-empty-tag';
            doneTag.textContent = 'Kartu habis menutup ronde';
            tilesWrap.appendChild(doneTag);
          } else {
            seatHand.forEach((tile) => {
              tilesWrap.appendChild(
                Board.renderTileElement(tile.a, tile.b, {
                  orientation: 'vertical',
                  compact: true,
                })
              );
            });
          }

          row.append(meta, tilesWrap);
          grid.appendChild(row);
        });
        handsRevealEl.appendChild(grid);
      } else {
        handsRevealEl.hidden = true;
      }
    }

    const picker = $('#starterPicker');
    const aiNote = $('#starterAiNote');
    const queueBtn = $('#resultOpenQueueBtn');
    const rematchBtn = $('#resultRematchBtn');
    const nextBtn = $('#resultNextBtn');

    if (phase === 'set_over' || phase === 'match_waiting_queue') {
      picker.hidden = true;
      const winName = active.teams[res.setWinner].name;
      $('#resultBadge').textContent = res.matchWinner ? 'JUARA MATCH' : `MENANG SET ${active.setNumber}`;
      $('#resultTitle').textContent = `${winName} Menang Set ${active.setNumber}!`;
      $('#resultSubtitle').textContent = res.finisherName
        ? `Penutup oleh ${res.finisherName} (${res.label}). Set berikutnya wajib Balak ${nextBalak}|${nextBalak}.`
        : `${res.label}. Set berikutnya wajib Balak ${nextBalak}|${nextBalak}.`;

      if (!isHostOrSolo) {
        aiNote.hidden = false;
        aiNote.textContent = 'Menunggu Host melanjutkan ke Set berikutnya...';
        queueBtn.hidden = true;
        if (rematchBtn) rematchBtn.hidden = true;
        nextBtn.hidden = true;
        return;
      }

      aiNote.hidden = true;
      nextBtn.hidden = false;
      if (rematchBtn) rematchBtn.hidden = !res.matchWinner;
      if (phase === 'match_waiting_queue') {
        queueBtn.hidden = false;
        nextBtn.textContent = 'Lanjut Rematch (Tanpa Ganti)';
      } else if (res.matchWinner && active.waitingTeams.length > 0) {
        queueBtn.hidden = true;
        const incoming = active.waitingTeams[0];
        nextBtn.textContent = `Masuk ${incoming.name} · Set ${active.setNumber + 1} (Balak ${nextBalak}|${nextBalak})`;
      } else {
        queueBtn.hidden = true;
        nextBtn.textContent = `Lanjut Set ${active.setNumber + 1} (Balak ${nextBalak}|${nextBalak})`;
      }
      return;
    }

    // Round over within the same set
    queueBtn.hidden = true;
    if (rematchBtn) rematchBtn.hidden = true;
    $('#resultBadge').textContent = res.winner ? `+${res.points} ${res.type.toUpperCase()}` : 'SERI 0 POIN';
    $('#resultTitle').textContent = res.winner
      ? `${active.teams[res.winner].name} Menang Ronde ${active.roundNumber}!`
      : `Ronde ${active.roundNumber} Seri Kandang`;

    let subtitle = res.finisherName
      ? `${res.finisherName} menutup dengan ${res.label} (+${res.points} poin).`
      : res.label;
    if (res.type === 'ceki' && res.cekiLocked === false) {
      subtitle = `${res.finisherName} menutup dengan Menang Ceki Biasa (+1 poin — pemain lain masih memiliki kartu cocok).`;
    } else if (res.type === 'ceki' && res.cekiLocked === true) {
      subtitle = `${res.finisherName} menutup dengan Menang Ceki (+2 poin — tidak ada kartu cocok tersisa di pemain lain).`;
    }
    $('#resultSubtitle').textContent = subtitle;

    const starterTeam = res.starterTeam || 'a';
    const teamSeats = starterTeam === 'a' ? [0, 2] : [1, 3];
    const teamObj = active.teams[starterTeam];
    const canPickStarter =
      mode === 'solo'
        ? starterTeam === 'a'
        : (res.starterTeamHasHuman && myTeam === starterTeam) || (!res.starterTeamHasHuman && onlineMeta.isHost);

    if (canPickStarter && (mode === 'solo' || res.starterTeamHasHuman)) {
      picker.hidden = false;
      aiNote.hidden = true;
      nextBtn.hidden = false;

      $('#starterPrompt').textContent =
        mode === 'online'
          ? `Tim ${teamObj.name} menang! Pilih pemain yang turun duluan di ronde berikutnya:`
          : 'Tim kamu menang! Pilih pemain yang turun duluan di ronde berikutnya:';

      const firstBtn = $('#pickSeatFirstBtn');
      const secondBtn = $('#pickSeatSecondBtn');
      firstBtn.dataset.seat = String(teamSeats[0]);
      secondBtn.dataset.seat = String(teamSeats[1]);

      $('#pickSeatFirstAvatar').textContent = teamObj.avatar;
      $('#pickSeatFirstName').textContent = teamObj.players[0];
      $('#pickSeatFirstRole').textContent = `Pemain 1 · ${teamObj.name}`;
      $('#pickSeatSecondAvatar').textContent = teamObj.avatar;
      $('#pickSeatSecondName').textContent = teamObj.players[1];
      $('#pickSeatSecondRole').textContent = `Pemain 2 · ${teamObj.name}`;

      if (!teamSeats.includes(pickedStarterSeat)) {
        pickedStarterSeat = mode === 'online' && teamSeats.includes(onlineMeta.mySeat) ? onlineMeta.mySeat : teamSeats[0];
      }
      firstBtn.classList.toggle('selected', pickedStarterSeat === teamSeats[0]);
      secondBtn.classList.toggle('selected', pickedStarterSeat === teamSeats[1]);
      nextBtn.textContent = `Mulai Ronde ${active.roundNumber + 1}`;
      return;
    }

    picker.hidden = true;
    aiNote.hidden = false;
    if (mode === 'online' && res.starterTeamHasHuman) {
      aiNote.textContent = `Menunggu pemain ${teamObj.name} memilih pembuka ronde berikutnya...`;
      nextBtn.hidden = true;
      return;
    }

    aiNote.textContent = `${teamObj.name} akan memulai ronde berikutnya.`;
    if (isHostOrSolo) {
      nextBtn.hidden = false;
      nextBtn.textContent = `Mulai Ronde ${active.roundNumber + 1}`;
    } else {
      nextBtn.hidden = true;
    }
  }

  function renderSetupTabs() {
    const isOnlineTab = setupTab === 'online';
    $('#modeSoloTab').classList.toggle('active', !isOnlineTab);
    $('#modeSoloTab').setAttribute('aria-selected', String(!isOnlineTab));
    $('#modeOnlineTab').classList.toggle('active', isOnlineTab);
    $('#modeOnlineTab').setAttribute('aria-selected', String(isOnlineTab));
    $('#setupForm').hidden = isOnlineTab;
    $('#onlinePanel').hidden = !isOnlineTab;
  }

  function render() {
    const setupScreen = $('#setupScreen');
    const lobbyScreen = $('#lobbyScreen');
    const appShell = $('#appShell');
    if (!setupScreen || !lobbyScreen || !appShell) return;

    if (mode === 'online') {
      setupScreen.hidden = true;
      const inLobby = onlineMeta.status === 'lobby';
      lobbyScreen.hidden = !inLobby;
      appShell.hidden = inLobby;
      if (inLobby) {
        renderLobby();
        return;
      }
    } else {
      lobbyScreen.hidden = true;
      setupScreen.hidden = state.setupComplete;
      appShell.hidden = !state.setupComplete;
      if (!state.setupComplete) {
        renderSetupTabs();
        renderRejoinBanner();
        return;
      }
    }

    renderHud();
    renderSeats();
    renderBoardArea();
    renderHumanHand();
    renderDrawer();
    renderResultModal();
    updateTurnTimerUI();
  }

  function saveAndRender() {
    if (mode === 'solo') Storage.saveState(state);
    render();
  }

  function openConfirm(title, message, onConfirm) {
    const backdrop = $('#confirmBackdrop');
    $('#confirmTitle').textContent = title;
    $('#confirmMessage').textContent = message;
    backdrop.hidden = false;

    const cleanup = () => {
      backdrop.hidden = true;
      $('#confirmOkBtn').removeEventListener('click', handleOk);
      $('#confirmCancelBtn').removeEventListener('click', cleanup);
    };
    const handleOk = () => {
      cleanup();
      onConfirm();
    };
    $('#confirmOkBtn').addEventListener('click', handleOk);
    $('#confirmCancelBtn').addEventListener('click', cleanup);
  }

  function applyInviteMode(active) {
    inviteMode = Boolean(active);
    const createCard = $('#onlineCreateCard');
    const inviteBanner = $('#inviteBanner');
    const grid = $('#onlineActionsGrid');
    if (createCard) createCard.hidden = inviteMode;
    if (inviteBanner) inviteBanner.hidden = !inviteMode;
    if (grid) grid.classList.toggle('invite-mode', inviteMode);
  }

  function bindEvents() {
    // Mode switcher tabs
    $('#modeSoloTab').addEventListener('click', () => {
      sfx.playUiClick();
      setupTab = 'solo';
      renderSetupTabs();
    });
    $('#modeOnlineTab').addEventListener('click', () => {
      sfx.playUiClick();
      setupTab = 'online';
      renderSetupTabs();
    });

    // Quick Audio Mute/Unmute buttons (Topbar & Setup)
    ['#soundBtn', '#setupSoundBtn'].forEach((sel) => {
      const btn = $(sel);
      if (!btn) return;
      btn.addEventListener('click', () => {
        sfx.unlock();
        const next = sfx.toggleMute();
        syncAudioUI();
        if (!next.muted) {
          sfx.playUiClick();
          showToast('🔊 Audio & backsound aktif');
        } else {
          showToast('🔇 Audio dibisukan');
        }
      });
    });

    // Live Audio & Backsound controls inside Settings modal
    const sfxEn = $('#sfxEnabledInput');
    const sfxVol = $('#sfxVolumeInput');
    const bgmEn = $('#bgmEnabledInput');
    const bgmVol = $('#bgmVolumeInput');
    const bgmStyle = $('#bgmStyleInput');

    if (sfxEn) {
      sfxEn.addEventListener('change', () => {
        sfx.unlock();
        sfx.updatePrefs({ muted: false, sfxEnabled: sfxEn.checked });
        syncAudioUI();
        if (sfxEn.checked) sfx.playTileSelect();
      });
    }
    if (sfxVol) {
      sfxVol.addEventListener('input', () => {
        sfx.unlock();
        sfx.updatePrefs({ muted: false, sfxVolume: Number(sfxVol.value) / 100 });
      });
      sfxVol.addEventListener('change', () => sfx.playTilePlace({ isDouble: false }));
    }
    if (bgmEn) {
      bgmEn.addEventListener('change', () => {
        sfx.unlock();
        sfx.updatePrefs({ muted: false, bgmEnabled: bgmEn.checked });
        syncAudioUI();
      });
    }
    if (bgmVol) {
      bgmVol.addEventListener('input', () => {
        sfx.unlock();
        sfx.updatePrefs({ muted: false, bgmVolume: Number(bgmVol.value) / 100 });
      });
    }
    if (bgmStyle) {
      bgmStyle.addEventListener('change', () => {
        sfx.unlock();
        sfx.updatePrefs({ muted: false, bgmEnabled: true, bgmStyle: bgmStyle.value });
        syncAudioUI();
        sfx.playUiClick();
      });
    }

    // Solo Avatar Chip Picker
    const avatarInput = $('#soloAvatarInput');
    document.querySelectorAll('#soloAvatarPicker .avatar-opt').forEach((btn) => {
      btn.addEventListener('click', () => {
        sfx.playUiClick();
        const av = btn.dataset.avatar || '🐻';
        if (avatarInput) avatarInput.value = av;
        document.querySelectorAll('#soloAvatarPicker .avatar-opt').forEach((opt) => {
          const isSelected = opt === btn;
          opt.classList.toggle('active', isSelected);
          opt.setAttribute('aria-checked', String(isSelected));
        });
      });
    });

    // WebSocket Server Modal (Mabar Online)
    $('#wsServerBtn').addEventListener('click', () => {
      const backdrop = $('#wsServerBackdrop');
      if (backdrop) {
        backdrop.hidden = false;
        $('#wsUrlInput').focus();
      }
    });
    $('#closeWsServerBtn').addEventListener('click', () => {
      $('#wsServerBackdrop').hidden = true;
    });
    $('#wsServerBackdrop').addEventListener('click', (e) => {
      if (e.target === $('#wsServerBackdrop')) $('#wsServerBackdrop').hidden = true;
    });
    $('#wsServerForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const wsInput = $('#wsUrlInput');
      const normalized = Multiplayer.normalizeWsUrl(wsInput.value);
      wsInput.value = normalized;
      Multiplayer.saveWsUrl(normalized);
      $('#wsServerBackdrop').hidden = true;
      showToast(normalized ? 'Server WebSocket disimpan.' : 'Server WebSocket dikembalikan ke default.');
    });

    const showCreateFromInviteBtn = $('#showCreateFromInviteBtn');
    if (showCreateFromInviteBtn) {
      showCreateFromInviteBtn.addEventListener('click', () => {
        applyInviteMode(false);
        renderRejoinBanner();
      });
    }

    // Auto-Rejoin Mabar Session Banner
    const rejoinRoomBtn = $('#rejoinRoomBtn');
    if (rejoinRoomBtn) {
      rejoinRoomBtn.addEventListener('click', () => {
        const saved = Multiplayer.getActiveRoom();
        if (!saved) {
          renderRejoinBanner();
          return;
        }
        sfx.playUiClick();
        setupTab = 'online';
        renderSetupTabs();
        if (saved.wsUrl) $('#wsUrlInput').value = saved.wsUrl;
        if (!$('#onlineName').value.trim()) {
          $('#onlineName').value = Multiplayer.getSavedName() || 'Pemain';
        }
        $('#joinCodeInput').value = saved.code;
        startOnlineAction({ type: 'join_room', code: saved.code });
      });
    }
    const dismissRejoinBtn = $('#dismissRejoinBtn');
    if (dismissRejoinBtn) {
      dismissRejoinBtn.addEventListener('click', () => {
        Multiplayer.clearActiveRoom();
        renderRejoinBanner();
      });
    }

    // Solo setup form
    $('#setupForm').addEventListener('submit', (e) => {
      e.preventDefault();
      mode = 'solo';
      const data = new FormData(e.currentTarget);
      const val = (k, def) => String(data.get(k) || def).trim() || def;

      state = Storage.createDefaultState();
      state.teams.a.name = val('teamA', 'Tim A').slice(0, 18);
      state.teams.a.players = [val('aPlayer1', 'Kamu').slice(0, 16), val('aPlayer2', 'Partner').slice(0, 16)];
      state.teams.a.avatar = val('teamAAvatar', '🐻');

      state.teams.b.name = val('teamB', 'Tim B').slice(0, 18);
      state.teams.b.players = [val('bPlayer1', 'Lawan 1').slice(0, 16), val('bPlayer2', 'Lawan 2').slice(0, 16)];
      state.teams.b.avatar = val('teamBAvatar', '🐸');

      state.setTarget = Math.max(1, Math.min(999, Number.parseInt(data.get('setTarget'), 10) || 10));
      const mp = String(data.get('matchPointTarget') || '').trim();
      state.matchPointTarget = mp ? Math.max(1, Math.min(99, Number.parseInt(mp, 10) || 1)) : null;
      const aiLvl = String(data.get('aiLevel') || 'normal');
      state.aiLevel = ['easy', 'normal', 'pro'].includes(aiLvl) ? aiLvl : 'normal';
      state.setupComplete = true;

      Storage.requestWakeLock();
      startNewSet(1);
    });

    // Online setup actions
    $('#onlineCreateBtn').addEventListener('click', () => {
      startOnlineAction({ type: 'create_room' });
    });

    $('#joinRoomForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const code = ($('#joinCodeInput').value || '').trim().toUpperCase();
      if (!code) {
        $('#joinCodeInput').focus();
        return;
      }
      startOnlineAction({ type: 'join_room', code });
    });

    // Lobby actions
    $('#copyCodeBtn').addEventListener('click', () => {
      if (onlineMeta.code) copyText(onlineMeta.code, `Kode room ${onlineMeta.code} disalin.`);
    });

    $('#copyInviteBtn').addEventListener('click', () => {
      if (!onlineMeta.code) return;
      const wsUrl = Multiplayer.normalizeWsUrl($('#wsUrlInput').value || Multiplayer.getDefaultWsUrl());
      copyText(Multiplayer.buildInviteUrl(onlineMeta.code, wsUrl), 'Link invite mabar disalin!');
    });

    $('#onlineRoomPill').addEventListener('click', () => {
      if (!onlineMeta.code) return;
      const wsUrl = Multiplayer.normalizeWsUrl($('#wsUrlInput').value || Multiplayer.getDefaultWsUrl());
      copyText(Multiplayer.buildInviteUrl(onlineMeta.code, wsUrl), 'Link invite mabar disalin!');
    });

    $('#leaveLobbyBtn').addEventListener('click', () => {
      Multiplayer.clearActiveRoom();
      Multiplayer.sendAndDisconnect({ type: 'leave_room' });
      exitOnlineToSetup({ keepClosingSocket: true });
    });

    $('#lobbyReadyBtn')?.addEventListener('click', () => {
      if (mode !== 'online' || onlineMeta.isHost) return;
      sfx.playUiClick();
      Multiplayer.send({ type: 'toggle_ready' });
    });

    const lobbyForm = $('#lobbySettingsForm');
    lobbyForm.addEventListener('change', () => {
      if (mode !== 'online' || !onlineMeta.isHost) return;
      Multiplayer.send({
        type: 'update_lobby',
        teamAName: lobbyForm.teamAName.value,
        teamAAvatar: lobbyForm.teamAAvatar.value,
        teamBName: lobbyForm.teamBName.value,
        teamBAvatar: lobbyForm.teamBAvatar.value,
        setTarget: lobbyForm.setTarget.value,
        matchPointTarget: lobbyForm.matchPointTarget.value,
        aiSpeed: lobbyForm.aiSpeed.value,
        aiLevel: lobbyForm.aiLevel ? lobbyForm.aiLevel.value : 'normal',
        turnTimeoutSec: Number(lobbyForm.turnTimeoutSec.value) || 0,
      });
    });

    lobbyForm.addEventListener('submit', (e) => {
      e.preventDefault();
      if (mode !== 'online' || !onlineMeta.isHost) return;
      Multiplayer.send({
        type: 'update_lobby',
        teamAName: lobbyForm.teamAName.value,
        teamAAvatar: lobbyForm.teamAAvatar.value,
        teamBName: lobbyForm.teamBName.value,
        teamBAvatar: lobbyForm.teamBAvatar.value,
        setTarget: lobbyForm.setTarget.value,
        matchPointTarget: lobbyForm.matchPointTarget.value,
        aiSpeed: lobbyForm.aiSpeed.value,
        aiLevel: lobbyForm.aiLevel ? lobbyForm.aiLevel.value : 'normal',
        turnTimeoutSec: Number(lobbyForm.turnTimeoutSec.value) || 0,
      });
      Multiplayer.send({ type: 'start_game' });
    });

    // Gameplay actions
    $('#switchPartnerBtn')?.addEventListener('click', () => {
      switchOpeningToPartner();
    });
    $('#sortHandBtn')?.addEventListener('click', () => {
      sortHumanHand(false);
    });
    $('#passBtn').addEventListener('click', () => {
      if ($('#passBtn').disabled) return;
      executePass(mode === 'online' ? onlineMeta.mySeat : 0);
    });

    // Background Room Theme Swatches (Live Preview + Persist)
    document.querySelectorAll('#bgThemeGrid .bg-theme-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        applyBgTheme(btn.dataset.bgTheme, true);
        sfx.playUiClick();
      });
    });
    $('#boardArena').addEventListener('click', (e) => {
      if (selectedTileId && !e.target.closest('.ghost-slot')) {
        selectedTileId = null;
        render();
      }
    });

    $('#timerToggle').addEventListener('click', () => {
      if (mode === 'online') {
        if (onlineMeta.isHost) Multiplayer.send({ type: 'timer_toggle' });
        return;
      }
      if (state.timer.running) pauseTimer();
      else ensureTimerStarted();
      Storage.saveState(state);
      updateClockUI();
    });

    // Quick Emote controls
    $('#emoteBtn').addEventListener('click', (e) => {
      e.stopPropagation();
      const pop = $('#emotePopover');
      pop.hidden = !pop.hidden;
    });

    document.addEventListener('click', (e) => {
      const pop = $('#emotePopover');
      if (pop && !pop.hidden && !pop.contains(e.target) && e.target !== $('#emoteBtn')) {
        pop.hidden = true;
      }
    });

    // Tabbed Quick Chat (Text-Only) & Dedicated Emot Picker
    document.querySelectorAll('.emote-tab-btn').forEach((tabBtn) => {
      tabBtn.addEventListener('click', () => {
        const target = tabBtn.dataset.emoteTab;
        document.querySelectorAll('.emote-tab-btn').forEach((b) => {
          const isAct = b === tabBtn;
          b.classList.toggle('active', isAct);
          b.setAttribute('aria-selected', String(isAct));
        });
        $('#emoteChatPane').hidden = target !== 'chat';
        $('#emoteEmojiPane').hidden = target !== 'emoji';
        sfx.playUiClick();
      });
    });

    document.querySelectorAll('.emote-chip, .emote-emoji-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const text = btn.dataset.emote;
        if (mode === 'online' && !onlineMeta.inJoinQueue && text) {
          Multiplayer.send({ type: 'emote', text });
          $('#emotePopover').hidden = true;
        }
      });
    });

    // Starter picker buttons
    ['#pickSeatFirstBtn', '#pickSeatSecondBtn'].forEach((sel) => {
      $(sel).addEventListener('click', (e) => {
        const seatNum = Number(e.currentTarget.dataset.seat);
        if (!Number.isInteger(seatNum)) return;
        pickedStarterSeat = seatNum;
        $('#pickSeatFirstBtn').classList.toggle('selected', pickedStarterSeat === Number($('#pickSeatFirstBtn').dataset.seat));
        $('#pickSeatSecondBtn').classList.toggle('selected', pickedStarterSeat === Number($('#pickSeatSecondBtn').dataset.seat));
      });
    });

    $('#resultNextBtn').addEventListener('click', () => {
      const active = getActiveState();
      const phase = active.round.phase;
      const res = active.round.lastResult;
      if (!res) return;

      if (mode === 'online') {
        if (phase === 'set_over' || phase === 'match_waiting_queue') {
          Multiplayer.send({ type: 'next_set' });
          return;
        }
        Multiplayer.send({ type: 'next_round', starterSeat: pickedStarterSeat });
        return;
      }

      if (phase === 'set_over') {
        if (res.matchWinner && state.waitingTeams.length > 0) {
          rotateQueueAfterMatch(res.matchWinner);
        } else {
          startNewSet(state.setNumber + 1);
        }
        return;
      }

      if (phase === 'match_waiting_queue') {
        state.teams.a.matches = 0;
        state.teams.b.matches = 0;
        startNewSet(state.setNumber + 1);
        return;
      }

      const nextStarter = res.starterTeam === 'a' ? pickedStarterSeat : (res.aiChosenSeat || 1);
      startNextRound(nextStarter);
    });

    $('#resultRematchBtn')?.addEventListener('click', () => {
      if (mode === 'online') {
        if (onlineMeta.isHost) Multiplayer.send({ type: 'rematch' });
        return;
      }
      state.teams.a.matches = 0;
      state.teams.b.matches = 0;
      state.history = [];
      state.timer = { elapsedMs: 0, running: true, startedAt: Date.now() };
      startNewSet(1);
    });

    $('#resultOpenQueueBtn').addEventListener('click', () => {
      openDrawer('queue');
    });

    // Drawer controls
    function openDrawer(tab) {
      $('#drawerBackdrop').hidden = false;
      $('#infoPane').hidden = tab !== 'info';
      $('#queuePane').hidden = tab !== 'queue';
      $('#historyPane').hidden = tab !== 'history';
      const statsPane = $('#statsPane');
      if (statsPane) statsPane.hidden = tab !== 'stats';
      $('#tabInfoBtn').classList.toggle('active', tab === 'info');
      $('#tabQueueBtn').classList.toggle('active', tab === 'queue');
      $('#tabHistoryBtn').classList.toggle('active', tab === 'history');
      const tabStatsBtn = $('#tabStatsBtn');
      if (tabStatsBtn) tabStatsBtn.classList.toggle('active', tab === 'stats');
      if (tab === 'stats') renderStatsPane();
    }

    $('#menuBtn').addEventListener('click', () => openDrawer('info'));
    $('#scorePillBtn').addEventListener('click', () => openDrawer('info'));
    $('#tabInfoBtn').addEventListener('click', () => openDrawer('info'));
    $('#tabQueueBtn').addEventListener('click', () => openDrawer('queue'));
    $('#tabHistoryBtn').addEventListener('click', () => openDrawer('history'));
    $('#tabStatsBtn')?.addEventListener('click', () => openDrawer('stats'));
    $('#resetStatsBtn')?.addEventListener('click', () => {
      openConfirm(
        'Reset Statistik?',
        'Semua rekor ronde, win-rate, streak, dan hasil terakhir di perangkat ini akan dihapus.',
        () => {
          Storage.resetStats();
          renderStatsPane();
          showToast('Statistik direset.');
        }
      );
    });
    $('#closeDrawerBtn').addEventListener('click', () => {
      $('#drawerBackdrop').hidden = true;
    });
    $('#drawerBackdrop').addEventListener('click', (e) => {
      if (e.target === $('#drawerBackdrop')) $('#drawerBackdrop').hidden = true;
    });

    $('#queueForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const name = $('#queueTeamName').value.trim();
      const p1 = $('#queuePlayer1').value.trim();
      const p2 = $('#queuePlayer2').value.trim();
      const avatar = $('#queueTeamAvatar').value;
      if (!name || !p1 || !p2) return;

      $('#queueTeamName').value = '';
      $('#queuePlayer1').value = '';
      $('#queuePlayer2').value = '';

      if (mode === 'online') {
        Multiplayer.send({ type: 'queue_add', name, p1, p2, avatar });
        if (onlineMeta.serverState?.round?.phase === 'match_waiting_queue') {
          $('#drawerBackdrop').hidden = true;
        }
        return;
      }

      state.waitingTeams.push({ name: name.slice(0, 18), players: [p1.slice(0, 16), p2.slice(0, 16)], avatar });
      addHistory(`${name} masuk ke antrean`);

      if (state.round.phase === 'match_waiting_queue' && state.round.lastResult?.matchWinner) {
        $('#drawerBackdrop').hidden = true;
        rotateQueueAfterMatch(state.round.lastResult.matchWinner);
        return;
      }

      saveAndRender();
      showToast(`${name} ditambahkan ke antrean.`);
    });

    // Settings Modal
    $('#settingsBtn').addEventListener('click', () => {
      $('#drawerBackdrop').hidden = true;
      const active = getActiveState();
      const form = $('#settingsForm');
      const isOnline = mode === 'online';
      const canEdit = !isOnline || onlineMeta.isHost;

      form.teamA.value = active.teams.a.name;
      form.aPlayer1.value = active.teams.a.players[0];
      form.aPlayer2.value = active.teams.a.players[1];
      form.teamAAvatar.value = active.teams.a.avatar;
      form.teamB.value = active.teams.b.name;
      form.bPlayer1.value = active.teams.b.players[0];
      form.bPlayer2.value = active.teams.b.players[1];
      form.teamBAvatar.value = active.teams.b.avatar;
      form.setTarget.value = active.setTarget;
      form.matchPointTarget.value = active.matchPointTarget ?? '';
      form.aiSpeed.value = active.aiSpeed;
      if (form.aiLevel) {
        form.aiLevel.value = active.aiLevel || 'normal';
        form.aiLevel.disabled = !canEdit;
      }
      if (form.turnTimeoutSec) {
        form.turnTimeoutSec.value = String(active.turnTimeoutSec || 0);
        form.turnTimeoutSec.disabled = !canEdit;
      }
      const turnTimerLbl = $('#settingsTurnTimerLabel');
      if (turnTimerLbl) turnTimerLbl.hidden = !isOnline;

      ['teamA', 'teamAAvatar', 'teamB', 'teamBAvatar', 'setTarget', 'matchPointTarget', 'aiSpeed'].forEach((key) => {
        form[key].disabled = !canEdit;
      });
      ['aPlayer1', 'aPlayer2', 'bPlayer1', 'bPlayer2'].forEach((key) => {
        form[key].disabled = isOnline;
      });

      $('#resetTimerBtn').hidden = isOnline && !onlineMeta.isHost;
      $('#resetMatchBtn').hidden = isOnline;
      $('#onlineBackLobbyBtn').hidden = !(isOnline && onlineMeta.isHost);
      $('#onlineLeaveRoomBtn').hidden = !isOnline;
      $('#settingsSaveBtn').hidden = !canEdit;
      $('#closeSettingsBtn').textContent = canEdit ? 'Batal' : 'Tutup';
      const hasDangerAction =
        !$('#resetTimerBtn').hidden ||
        !$('#resetMatchBtn').hidden ||
        !$('#onlineBackLobbyBtn').hidden ||
        !$('#onlineLeaveRoomBtn').hidden;
      const dangerZone = $('#settingsDangerZone');
      if (dangerZone) dangerZone.hidden = !hasDangerAction;

      syncAudioUI();
      $('#settingsBackdrop').hidden = false;
    });

    $('#closeSettingsBtn').addEventListener('click', () => {
      $('#settingsBackdrop').hidden = true;
    });
    $('#settingsBackdrop').addEventListener('click', (e) => {
      if (e.target === $('#settingsBackdrop')) $('#settingsBackdrop').hidden = true;
    });

    $('#settingsForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const f = e.currentTarget;

      if (mode === 'online') {
        if (!onlineMeta.isHost) return;
        Multiplayer.send({
          type: 'update_lobby',
          teamAName: f.teamA.value,
          teamAAvatar: f.teamAAvatar.value,
          teamBName: f.teamB.value,
          teamBAvatar: f.teamBAvatar.value,
          setTarget: f.setTarget.value,
          matchPointTarget: f.matchPointTarget.value,
          aiSpeed: f.aiSpeed.value,
          aiLevel: f.aiLevel ? f.aiLevel.value : 'normal',
          turnTimeoutSec: f.turnTimeoutSec ? Number(f.turnTimeoutSec.value) || 0 : 0,
        });
        $('#settingsBackdrop').hidden = true;
        showToast('Pengaturan room diperbarui.');
        return;
      }

      state.teams.a.name = f.teamA.value.trim().slice(0, 18) || 'Tim A';
      state.teams.a.players = [
        f.aPlayer1.value.trim().slice(0, 16) || 'Kamu',
        f.aPlayer2.value.trim().slice(0, 16) || 'Partner',
      ];
      state.teams.a.avatar = f.teamAAvatar.value;

      state.teams.b.name = f.teamB.value.trim().slice(0, 18) || 'Tim B';
      state.teams.b.players = [
        f.bPlayer1.value.trim().slice(0, 16) || 'Lawan 1',
        f.bPlayer2.value.trim().slice(0, 16) || 'Lawan 2',
      ];
      state.teams.b.avatar = f.teamBAvatar.value;

      state.setTarget = Math.max(1, Math.min(999, Number.parseInt(f.setTarget.value, 10) || 10));
      const mp = f.matchPointTarget.value.trim();
      state.matchPointTarget = mp ? Math.max(1, Math.min(99, Number.parseInt(mp, 10) || 1)) : null;
      state.aiSpeed = f.aiSpeed.value;
      if (f.aiLevel && ['easy', 'normal', 'pro'].includes(f.aiLevel.value)) {
        state.aiLevel = f.aiLevel.value;
      }

      $('#settingsBackdrop').hidden = true;
      saveAndRender();
      showToast('Pengaturan disimpan.');
    });

    $('#resetTimerBtn').addEventListener('click', () => {
      if (mode === 'online') {
        if (onlineMeta.isHost) Multiplayer.send({ type: 'timer_reset' });
        showToast('Timer direset.');
        return;
      }
      state.timer = { elapsedMs: 0, running: true, startedAt: Date.now() };
      Storage.saveState(state);
      updateClockUI();
      showToast('Timer direset.');
    });

    $('#resetMatchBtn').addEventListener('click', () => {
      openConfirm(
        'Reset Pertandingan?',
        'Skor, set, antrean, dan riwayat akan kembali ke layar setup awal.',
        () => {
          clearAITimer();
          selectedTileId = null;
          state = Storage.createDefaultState();
          $('#settingsBackdrop').hidden = true;
          saveAndRender();
          showToast('Pertandingan direset.');
        }
      );
    });

    $('#onlineBackLobbyBtn').addEventListener('click', () => {
      if (mode === 'online' && onlineMeta.isHost) {
        $('#settingsBackdrop').hidden = true;
        Multiplayer.send({ type: 'back_to_lobby' });
      }
    });

    $('#onlineLeaveRoomBtn').addEventListener('click', () => {
      openConfirm(
        'Keluar dari Room?',
        'Kursimu akan digantikan Bot AI jika pertandingan masih berjalan.',
        () => {
          Multiplayer.clearActiveRoom();
          Multiplayer.sendAndDisconnect({ type: 'leave_room' });
          exitOnlineToSetup({ keepClosingSocket: true });
        }
      );
    });

    // Rules & Fullscreen
    $('#rulesBtn').addEventListener('click', () => {
      $('#drawerBackdrop').hidden = true;
      $('#rulesBackdrop').hidden = false;
    });
    $('#closeRulesBtn').addEventListener('click', () => {
      $('#rulesBackdrop').hidden = true;
    });
    $('#rulesBackdrop').addEventListener('click', (e) => {
      if (e.target === $('#rulesBackdrop')) $('#rulesBackdrop').hidden = true;
    });
    $('#confirmBackdrop').addEventListener('click', (e) => {
      if (e.target === $('#confirmBackdrop')) $('#confirmCancelBtn')?.click();
    });
    $('#fullscreenBtn').addEventListener('click', async () => {
      try {
        if (!document.fullscreenElement) {
          await document.documentElement.requestFullscreen();
        } else {
          await document.exitFullscreen();
        }
      } catch {
        // Ignore fullscreen API rejection on unsupported browsers.
      }
    });

    // Keyboard Escape closes topmost overlay/modal
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      const confirmBackdrop = $('#confirmBackdrop');
      if (confirmBackdrop && !confirmBackdrop.hidden) {
        $('#confirmCancelBtn')?.click();
        return;
      }
      for (const sel of ['#rulesBackdrop', '#wsServerBackdrop', '#settingsBackdrop', '#drawerBackdrop', '#emotePopover']) {
        const el = $(sel);
        if (el && !el.hidden) {
          el.hidden = true;
          return;
        }
      }
    });
  }

  function hydrateOnlineInputsFromUrl() {
    const savedName = Multiplayer.getSavedName();
    $('#onlineName').value = savedName || '';
    const defaultWs = Multiplayer.getDefaultWsUrl();
    $('#wsUrlInput').value = defaultWs;

    try {
      const params = new URLSearchParams(window.location.search);
      const inviteCode = (params.get('room') || '').trim().toUpperCase();
      if (inviteCode) {
        setupTab = 'online';
        state.setupComplete = false;
        $('#joinCodeInput').value = inviteCode;
        applyInviteMode(true);
        window.setTimeout(() => {
          const target = savedName ? $('#joinRoomSubmitBtn') : $('#onlineName');
          if (target) target.focus();
        }, 60);
      } else {
        applyInviteMode(false);
      }
    } catch {
      applyInviteMode(false);
    }
  }

  function init() {
    loadSavedBgTheme();
    bindEvents();
    hydrateOnlineInputsFromUrl();
    registerServiceWorker();
    sfx.setBgmActive(true);
    syncAudioUI();
    render();
    if (mode === 'solo' && state.setupComplete && state.round.phase === 'playing') {
      scheduleTurnIfAI();
    }
    window.setInterval(updateClockUI, 1000);
    window.setInterval(updateTurnTimerUI, 150);
  }

  init();
})(typeof window !== 'undefined' ? window : globalThis);

(function (root) {
  'use strict';

  const { Storage, Rules, AI, FX, Board, Multiplayer } = root.DominoApp;
  const $ = (selector) => document.querySelector(selector);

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
    seats: [],
    status: 'lobby',
    connected: false,
    serverState: null,
    pendingJoinAction: null,
  };

  const AI_DELAYS = { fast: 350, normal: 750, slow: 1200 };
  const bubbleTimers = {};

  function getActiveState() {
    return mode === 'online' && onlineMeta.serverState ? onlineMeta.serverState : state;
  }

  function canonicalToVisual(canonicalSeat) {
    if (mode !== 'online') return canonicalSeat;
    return ((canonicalSeat - onlineMeta.mySeat) % 4 + 4) % 4;
  }

  function visualToCanonical(visualSeat) {
    if (mode !== 'online') return visualSeat;
    return (visualSeat + onlineMeta.mySeat) % 4;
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
   * Solo Mode Engine
   * ======================== */
  function startNewSet(setNumber) {
    clearAITimer();
    selectedTileId = null;

    const mandatoryBalak = Rules.getMandatoryBalak(setNumber);
    const hands = Rules.dealHands();
    const starterSeat = Rules.findTileHolder(hands, mandatoryBalak, mandatoryBalak);

    state.setNumber = setNumber;
    state.roundNumber = 1;
    state.teams.a.score = 0;
    state.teams.b.score = 0;
    state.round = {
      phase: 'playing',
      hands,
      chain: [],
      anchorIndex: 0,
      currentTurn: starterSeat,
      starterSeat,
      mandatoryBalak,
      consecutivePasses: 0,
      passedNumbers: [[], [], [], []],
      lastPlayedSeat: null,
      lastResult: null,
      pendingStarterTeam: null,
    };

    ensureTimerStarted();
    addHistory(
      `Set ${setNumber} dimulai · Pembuka wajib Balak ${mandatoryBalak}|${mandatoryBalak} (${seatDisplayName(starterSeat, state)})`
    );
    saveAndRender();
    scheduleTurnIfAI();
  }

  function startNextRound(chosenStarterSeat) {
    clearAITimer();
    selectedTileId = null;

    const hands = Rules.dealHands();
    state.roundNumber += 1;
    state.round = {
      phase: 'playing',
      hands,
      chain: [],
      anchorIndex: 0,
      currentTurn: chosenStarterSeat,
      starterSeat: chosenStarterSeat,
      mandatoryBalak: null,
      consecutivePasses: 0,
      passedNumbers: [[], [], [], []],
      lastPlayedSeat: null,
      lastResult: null,
      pendingStarterTeam: null,
    };

    ensureTimerStarted();
    addHistory(
      `Set ${state.setNumber} Ronde ${state.roundNumber} · ${seatDisplayName(chosenStarterSeat, state)} turun duluan`
    );
    saveAndRender();
    scheduleTurnIfAI();
  }

  function scheduleTurnIfAI() {
    clearAITimer();
    if (mode !== 'solo' || !state.setupComplete || state.round.phase !== 'playing') return;
    const seat = state.round.currentTurn;
    if (seat === 0) return;

    const delay = AI_DELAYS[state.aiSpeed] || 750;
    aiTimer = window.setTimeout(() => {
      runAITurn(seat);
    }, delay);
  }

  function runAITurn(seat) {
    if (mode !== 'solo' || state.round.phase !== 'playing' || state.round.currentTurn !== seat) return;
    const hand = state.round.hands[seat];
    const mandatory = state.round.chain.length === 0 ? state.round.mandatoryBalak : null;
    const move = AI.chooseMove(seat, hand, state.round.chain, mandatory, state.round.passedNumbers);
    if (!move) {
      executePass(seat);
      return;
    }
    executePlay(seat, move.tile.id, move.side);
  }

  function executePlay(seat, tileId, side) {
    if (mode === 'online') {
      Multiplayer.send({ type: 'play', tileId, side });
      selectedTileId = null;
      return;
    }

    if (state.round.phase !== 'playing' || state.round.currentTurn !== seat) return;

    const hand = state.round.hands[seat];
    const tileIndex = hand.findIndex((t) => t.id === tileId);
    if (tileIndex === -1) return;

    const tile = hand[tileIndex];
    const mandatory = state.round.chain.length === 0 ? state.round.mandatoryBalak : null;
    const legalMoves = Rules.getLegalMoves(hand, state.round.chain, mandatory);
    const matchedMove = legalMoves.find((m) => m.tile.id === tileId && m.side === side);
    if (!matchedMove) return;

    const isWinningTile = hand.length === 1;
    const finishBonus = isWinningTile
      ? Rules.evaluateFinishBonus(tile, state.round.chain, state.round.hands, seat)
      : null;

    const placed = Rules.placeTileOnChain(
      state.round.chain,
      state.round.anchorIndex,
      tile,
      side,
      seat
    );

    hand.splice(tileIndex, 1);
    state.round.chain = placed.chain;
    state.round.anchorIndex = placed.anchorIndex;
    state.round.consecutivePasses = 0;
    state.round.lastPlayedSeat = seat;
    state.round.mandatoryBalak = null;
    selectedTileId = null;

    if (hand.length === 0 && finishBonus) {
      handleRoundWin(Rules.SEAT_TEAM[seat], finishBonus, seat);
      return;
    }

    state.round.currentTurn = (seat + 1) % 4;
    saveAndRender();
    scheduleTurnIfAI();
  }

  function executePass(seat) {
    if (mode === 'online') {
      Multiplayer.send({ type: 'pass' });
      selectedTileId = null;
      return;
    }

    if (state.round.phase !== 'playing' || state.round.currentTurn !== seat) return;

    const ends = Rules.getChainEnds(state.round.chain);
    if (ends) {
      const seen = new Set(state.round.passedNumbers[seat]);
      seen.add(ends.left);
      seen.add(ends.right);
      state.round.passedNumbers[seat] = Array.from(seen);
    }

    state.round.consecutivePasses += 1;
    showToast(`${seatDisplayName(seat, state)} lewat!`);

    if (state.round.consecutivePasses >= 4) {
      const deadlock = Rules.evaluateDeadlock(state.round.hands, state.round.lastPlayedSeat);
      handleDeadlockResult(deadlock);
      return;
    }

    state.round.currentTurn = (seat + 1) % 4;
    saveAndRender();
    scheduleTurnIfAI();
  }

  function handleRoundWin(winnerTeam, bonus, finishingSeat) {
    clearAITimer();
    state.teams[winnerTeam].score += bonus.points;

    const playerName = seatDisplayName(finishingSeat, state);
    const teamName = state.teams[winnerTeam].name;
    addHistory(`${teamName} (${playerName}) ${bonus.label} +${bonus.points} poin`);
    FX.triggerScoreFX(bonus.points, `+${bonus.points} ${bonus.type.toUpperCase()}!`);

    finalizeOutcome({
      winner: winnerTeam,
      points: bonus.points,
      type: bonus.type,
      cekiLocked: typeof bonus.cekiLocked === 'boolean' ? bonus.cekiLocked : null,
      label: bonus.label,
      finisherName: playerName,
      deadlock: null,
    });
  }

  function formatHandTiles(hand) {
    if (!Array.isArray(hand) || hand.length === 0) return '-';
    return hand.map((tile) => `[${tile.a}|${tile.b}]`).join(' ');
  }

  function handleDeadlockResult(deadlock) {
    clearAITimer();
    const closerName = seatDisplayName(deadlock.closerSeat, state);
    const leftOppName = seatDisplayName(deadlock.leftOpponentSeat, state);
    const deadlockInfo = {
      ...deadlock,
      closerTiles: formatHandTiles(state.round.hands[deadlock.closerSeat]),
      leftOpponentTiles: formatHandTiles(state.round.hands[deadlock.leftOpponentSeat]),
    };

    if (deadlockInfo.winner) {
      state.teams[deadlockInfo.winner].score += deadlockInfo.points;
      const teamName = state.teams[deadlockInfo.winner].name;
      const note = deadlockInfo.isTie
        ? `seri ${deadlockInfo.closerPips} vs ${deadlockInfo.leftOpponentPips} biji, pembuat kandang kalah`
        : `${closerName} ${deadlockInfo.closerPips} biji vs ${leftOppName} ${deadlockInfo.leftOpponentPips} biji`;
      addHistory(`${teamName} menang kandang +${deadlockInfo.points} poin (${note})`);
      FX.triggerScoreFX(deadlockInfo.points, '+2 KANDANG!');
    }

    finalizeOutcome({
      winner: deadlockInfo.winner,
      points: deadlockInfo.points,
      type: deadlockInfo.type,
      label: deadlockInfo.label,
      finisherName: deadlockInfo.winnerSeat !== null ? seatDisplayName(deadlockInfo.winnerSeat, state) : null,
      deadlock: deadlockInfo,
    });
  }

  function finalizeOutcome(result) {
    const scoreA = state.teams.a.score;
    const scoreB = state.teams.b.score;
    const target = state.setTarget;

    const aWonSet = scoreA >= target && scoreA > scoreB;
    const bWonSet = scoreB >= target && scoreB > scoreA;
    const setWinner = aWonSet ? 'a' : bWonSet ? 'b' : null;

    if (setWinner) {
      state.teams[setWinner].matches += 1;
      FX.triggerSetWinFX();
      addHistory(`${state.teams[setWinner].name} memenangkan Set ${state.setNumber}!`);

      if (state.matchPointTarget !== null && state.teams[setWinner].matches >= state.matchPointTarget) {
        if (state.waitingTeams.length > 0) {
          state.round.phase = 'set_over';
          result.setWinner = setWinner;
          result.matchWinner = setWinner;
        } else {
          state.round.phase = 'match_waiting_queue';
          result.setWinner = setWinner;
          result.matchWinner = setWinner;
          addHistory(`${state.teams[setWinner].name} mencapai target ${state.matchPointTarget} match point · menunggu antrean`);
        }
      } else {
        state.round.phase = 'set_over';
        result.setWinner = setWinner;
      }
    } else {
      state.round.phase = 'round_over';
      const starterTeam = result.winner || Rules.SEAT_TEAM[state.round.starterSeat];
      state.round.pendingStarterTeam = starterTeam;
      result.starterTeam = starterTeam;
      result.starterTeamHasHuman = starterTeam === 'a';
      if (starterTeam === 'b') {
        result.aiChosenSeat = AI.chooseTeamBStarter(state.round.hands);
      }
    }

    state.round.lastResult = result;
    saveAndRender();
  }

  function rotateQueueAfterMatch(winnerTeam) {
    const loserTeam = winnerTeam === 'a' ? 'b' : 'a';
    const outgoing = state.teams[loserTeam];
    const incoming = state.waitingTeams.shift();
    if (!incoming) return;

    state.teams[loserTeam] = {
      name: incoming.name,
      players: [...incoming.players],
      avatar: incoming.avatar || '🦊',
      score: 0,
      matches: 0,
    };
    state.teams[winnerTeam].score = 0;
    state.teams[winnerTeam].matches = 0;

    state.waitingTeams.push({
      name: outgoing.name,
      players: [...outgoing.players],
      avatar: outgoing.avatar || '🐻',
    });

    addHistory(
      `${state.teams[winnerTeam].name} juara match! ${incoming.name} menggantikan ${outgoing.name}`
    );
    showToast(`${incoming.name} masuk meja menggantikan ${outgoing.name}!`);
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
      const details = $('#wsUrlDetails');
      if (details) details.open = true;
      showToast('Isi alamat Server VPS WebSocket (ws:// atau wss://).');
      wsInput.focus();
      return;
    }

    Multiplayer.saveName(playerName);
    Multiplayer.saveWsUrl(wsUrl);
    const token = Multiplayer.getPlayerToken();

    onlineMeta.pendingJoinAction = { ...actionPayload, playerName, token };
    showToast('Menghubungkan ke server...');

    Multiplayer.connect(wsUrl, {
      onOpen: (isReconnect) => {
        onlineMeta.connected = true;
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
      onClose: (intentional) => {
        onlineMeta.connected = false;
        if (!intentional && mode === 'online') {
          showToast('Koneksi terputus, mencoba menyambung ulang...');
        }
      },
      onError: (msg) => {
        showToast(msg || 'Gagal terhubung ke server.');
      },
      shouldReconnect: () => mode === 'online' && Boolean(onlineMeta.code),
    });
  }

  function handleServerMessage(msg) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'pong') return;

    if (msg.type === 'error') {
      showToast(msg.message || 'Terjadi kesalahan.');
      return;
    }

    if (msg.type === 'toast') {
      showToast(msg.message);
      return;
    }

    if (msg.type === 'fx') {
      FX.triggerScoreFX(msg.points || 1, msg.label);
      if (msg.setWin) FX.triggerSetWinFX();
      return;
    }

    if (msg.type === 'emote') {
      showSeatBubble(msg.seat, msg.text);
      return;
    }

    if (msg.type === 'room_joined') {
      clearAITimer();
      selectedTileId = null;
      mode = 'online';
      onlineMeta.code = msg.code;
      onlineMeta.mySeat = msg.mySeat;
      onlineMeta.isHost = Boolean(msg.isHost);
      Storage.requestWakeLock();
      showToast(`Masuk room ${msg.code}`);
      return;
    }

    if (msg.type === 'room_left') {
      exitOnlineToSetup();
      return;
    }

    if (msg.type === 'state_sync') {
      mode = 'online';
      onlineMeta.code = msg.code;
      onlineMeta.status = msg.status;
      onlineMeta.mySeat = msg.mySeat;
      onlineMeta.isHost = Boolean(msg.isHost);
      onlineMeta.seats = msg.seats || [];
      onlineMeta.serverState = msg.state;
      render();
    }
  }

  function exitOnlineToSetup() {
    Multiplayer.disconnect();
    mode = 'solo';
    onlineMeta = {
      code: null,
      mySeat: 0,
      isHost: false,
      seats: [],
      status: 'lobby',
      connected: false,
      serverState: null,
      pendingJoinAction: null,
    };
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
    bubbleEl.hidden = false;
    window.clearTimeout(bubbleTimers[visualSeat]);
    bubbleTimers[visualSeat] = window.setTimeout(() => {
      bubbleEl.hidden = true;
    }, 3200);
  }

  /* ========================
   * Shared Human Input & Rendering
   * ======================== */
  function handleHumanTileClick(tile) {
    const active = getActiveState();
    const mySeat = mode === 'online' ? onlineMeta.mySeat : 0;
    if (active.round.phase !== 'playing' || active.round.currentTurn !== mySeat) return;

    const hand = mode === 'online' ? active.round.myHand || [] : active.round.hands[0];
    const mandatory = active.round.chain.length === 0 ? active.round.mandatoryBalak : null;
    const legalMoves = Rules.getLegalMoves(hand, active.round.chain, mandatory).filter(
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
    render();
  }

  function renderLobby() {
    const s = onlineMeta.serverState;
    if (!s) return;

    $('#lobbyCode').textContent = onlineMeta.code || '------';
    $('#lobbyTeamATitle').textContent = `${s.teams.a.avatar} ${s.teams.a.name}`;
    $('#lobbyTeamBTitle').textContent = `${s.teams.b.avatar} ${s.teams.b.name}`;

    const renderTeamSeats = (containerId, canonicalSeats) => {
      const container = $(containerId);
      if (!container) return;
      container.replaceChildren();

      canonicalSeats.forEach((cSeat) => {
        const occ = onlineMeta.seats[cSeat];
        const isMe = cSeat === onlineMeta.mySeat;
        const posLabel =
          cSeat === 0 ? 'Pemain 1' : cSeat === 2 ? 'Pemain 2 (Seberang)' : cSeat === 1 ? 'Pemain 1' : 'Pemain 2 (Seberang)';

        const card = document.createElement('div');
        card.className = `lobby-seat-card${isMe ? ' is-me' : ''}`;

        const info = document.createElement('div');
        info.className = 'lobby-seat-info';
        const nameEl = document.createElement('strong');
        nameEl.textContent = occ && occ.occupied ? occ.name : 'Kursi Kosong (Bot AI)';
        const metaEl = document.createElement('small');
        metaEl.textContent = `Kursi ${cSeat + 1} · ${posLabel}`;
        info.append(nameEl, metaEl);

        const right = document.createElement('div');
        right.className = 'lobby-seat-right';

        if (occ && occ.occupied) {
          if (occ.isHost) {
            const hostPill = document.createElement('span');
            hostPill.className = 'seat-pill host';
            hostPill.textContent = 'HOST';
            right.appendChild(hostPill);
          }
          if (isMe) {
            const mePill = document.createElement('span');
            mePill.className = 'seat-pill me';
            mePill.textContent = 'KAMU';
            right.appendChild(mePill);
          }
          if (!occ.connected) {
            const offPill = document.createElement('span');
            offPill.className = 'seat-pill offline';
            offPill.textContent = 'OFFLINE';
            right.appendChild(offPill);
          }
        } else {
          const botPill = document.createElement('span');
          botPill.className = 'seat-pill bot';
          botPill.textContent = 'BOT AI';
          right.appendChild(botPill);

          const pickBtn = document.createElement('button');
          pickBtn.type = 'button';
          pickBtn.className = 'btn-gold-sm';
          pickBtn.textContent = 'Pilih Kursi';
          pickBtn.addEventListener('click', () => {
            Multiplayer.send({ type: 'pick_seat', seat: cSeat });
          });
          right.appendChild(pickBtn);
        }

        card.append(info, right);
        container.appendChild(card);
      });
    };

    renderTeamSeats('#lobbySeatsA', [0, 2]);
    renderTeamSeats('#lobbySeatsB', [1, 3]);

    const form = $('#lobbySettingsForm');
    if (form) {
      const syncInput = (el, val) => {
        if (el && document.activeElement !== el) el.value = val;
        if (el) el.disabled = !onlineMeta.isHost;
      };
      syncInput(form.teamAName, s.teams.a.name);
      syncInput(form.teamAAvatar, s.teams.a.avatar);
      syncInput(form.teamBName, s.teams.b.name);
      syncInput(form.teamBAvatar, s.teams.b.avatar);
      syncInput(form.setTarget, s.setTarget);
      syncInput(form.matchPointTarget, s.matchPointTarget ?? '');
      syncInput(form.aiSpeed, s.aiSpeed);
    }

    const humanCount = onlineMeta.seats.filter((seat) => seat && seat.occupied).length;
    const botCount = 4 - humanCount;
    const startBtn = $('#lobbyStartBtn');
    const waitMsg = $('#lobbyWaitMsg');
    if (startBtn && waitMsg) {
      startBtn.hidden = !onlineMeta.isHost;
      waitMsg.hidden = onlineMeta.isHost;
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
        passEl.hidden = !passedRecently;
      }
    });
  }

  function renderHumanHand() {
    const handEl = $('#humanHand');
    if (!handEl) return;
    handEl.replaceChildren();

    const active = getActiveState();
    const mySeat = mode === 'online' ? onlineMeta.mySeat : 0;
    const hand = mode === 'online' ? active.round.myHand || [] : active.round.hands[0];
    const isHumanTurn = active.round.phase === 'playing' && active.round.currentTurn === mySeat;
    const mandatory = active.round.chain.length === 0 ? active.round.mandatoryBalak : null;
    const legalMoves = isHumanTurn
      ? Rules.getLegalMoves(hand, active.round.chain, mandatory)
      : [];
    const legalIds = new Set(legalMoves.map((m) => m.tile.id));

    hand.forEach((tile) => {
      const canPlay = legalIds.has(tile.id);
      const isMandatoryTile =
        isHumanTurn && mandatory !== null && tile.a === mandatory && tile.b === mandatory;

      const tileEl = Board.renderTileElement(tile.a, tile.b, {
        orientation: 'vertical',
        playable: canPlay,
        selected: selectedTileId === tile.id,
        disabled: isHumanTurn && !canPlay,
        isMandatory: isMandatoryTile,
        interactive: true,
      });

      if (canPlay) {
        tileEl.addEventListener('click', () => handleHumanTileClick(tile));
      } else {
        tileEl.disabled = true;
      }
      handEl.appendChild(tileEl);
    });

    const passBtn = $('#passBtn');
    if (passBtn) {
      passBtn.hidden = !(isHumanTurn && legalMoves.length === 0);
    }

    const ends = Rules.getChainEnds(active.round.chain);
    const endsPill = $('#openEndsPill');
    if (endsPill) {
      if (ends) {
        endsPill.textContent = `Ujung: ${ends.left} · ${ends.right}`;
      } else if (mandatory !== null) {
        endsPill.textContent = `Wajib: ${mandatory}|${mandatory}`;
      } else {
        endsPill.textContent = 'Meja kosong · Bebas';
      }
    }
  }

  function renderBoardArea() {
    const active = getActiveState();
    const arenaEl = $('#boardArena');
    const bannerEl = $('#turnBanner');
    const sidePicker = $('#sidePicker');

    const chain = active.round.chain;
    const ends = Rules.getChainEnds(chain);
    const mySeat = mode === 'online' ? onlineMeta.mySeat : 0;
    const myHand = mode === 'online' ? active.round.myHand || [] : active.round.hands[0];
    const isHumanTurn = active.round.phase === 'playing' && active.round.currentTurn === mySeat;

    let showLeftDrop = false;
    let showRightDrop = false;
    if (isHumanTurn && selectedTileId && ends) {
      const selected = myHand.find((t) => t.id === selectedTileId);
      if (selected) {
        showLeftDrop = selected.a === ends.left || selected.b === ends.left;
        showRightDrop = selected.a === ends.right || selected.b === ends.right;
      }
    }

    if (sidePicker) {
      const showPicker = showLeftDrop && showRightDrop;
      sidePicker.hidden = !showPicker;
      if (showPicker && ends) {
        $('#pickLeftBtn').textContent = `Kiri (${ends.left})`;
        $('#pickRightBtn').textContent = `Kanan (${ends.right})`;
      }
    }

    const mandatory = chain.length === 0 ? active.round.mandatoryBalak : null;
    const emptyLabel =
      mandatory !== null
        ? `Ronde Pembuka Set ${active.setNumber}: Wajib Balak ${mandatory}|${mandatory}`
        : `Meja Kosong · ${seatDisplayName(active.round.starterSeat, active)} mulai duluan`;

    const lastIndex =
      chain.length > 0 && active.round.lastPlayedSeat !== null
        ? chain.reduce(
            (idx, node, i) => (node.playedBy === active.round.lastPlayedSeat ? i : idx),
            -1
          )
        : -1;

    Board.renderBoard(arenaEl, chain, active.round.anchorIndex, {
      lastIndex,
      showLeftDrop,
      showRightDrop,
      emptyLabel,
      onDropClick: (side) => {
        if (selectedTileId) executePlay(mySeat, selectedTileId, side);
      },
    });

    if (bannerEl) {
      if (active.round.phase === 'playing') {
        const turnName = seatDisplayName(active.round.currentTurn, active);
        if (active.round.currentTurn === mySeat) {
          if (chain.length === 0 && mandatory !== null) {
            bannerEl.textContent = `Giliranmu! Turunkan Balak ${mandatory}|${mandatory}`;
          } else if (selectedTileId) {
            bannerEl.textContent = 'Pilih ujung Kiri atau Kanan di meja';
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
      menuBadge.textContent = qCount;
      menuBadge.hidden = qCount === 0;
    }

    const isOnline = mode === 'online';
    const emoteBtn = $('#emoteBtn');
    const drawerOnlineBox = $('#drawerOnlineBox');
    const menuOnlineDot = $('#menuOnlineDot');
    if (emoteBtn) emoteBtn.hidden = !isOnline;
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
  }

  function renderResultModal() {
    const active = getActiveState();
    const backdrop = $('#resultBackdrop');
    const phase = active.round.phase;
    const show = phase === 'round_over' || phase === 'set_over' || phase === 'match_waiting_queue';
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

    const picker = $('#starterPicker');
    const aiNote = $('#starterAiNote');
    const queueBtn = $('#resultOpenQueueBtn');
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
        nextBtn.hidden = true;
        return;
      }

      aiNote.hidden = true;
      nextBtn.hidden = false;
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

    const aiSeat = res.aiChosenSeat !== undefined ? res.aiChosenSeat : teamSeats[0];
    aiNote.textContent = `${teamObj.name} memilih ${seatDisplayName(aiSeat, active)} untuk turun duluan di ronde berikutnya.`;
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
        return;
      }
    }

    renderHud();
    renderSeats();
    renderBoardArea();
    renderHumanHand();
    renderDrawer();
    renderResultModal();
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

  function bindEvents() {
    // Mode switcher tabs
    $('#modeSoloTab').addEventListener('click', () => {
      setupTab = 'solo';
      renderSetupTabs();
    });
    $('#modeOnlineTab').addEventListener('click', () => {
      setupTab = 'online';
      renderSetupTabs();
    });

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
      Multiplayer.send({ type: 'leave_room' });
      exitOnlineToSetup();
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
      });
      Multiplayer.send({ type: 'start_game' });
    });

    // Gameplay actions
    $('#passBtn').addEventListener('click', () => {
      executePass(mode === 'online' ? onlineMeta.mySeat : 0);
    });
    $('#pickLeftBtn').addEventListener('click', () => {
      if (selectedTileId) executePlay(mode === 'online' ? onlineMeta.mySeat : 0, selectedTileId, 'left');
    });
    $('#pickRightBtn').addEventListener('click', () => {
      if (selectedTileId) executePlay(mode === 'online' ? onlineMeta.mySeat : 0, selectedTileId, 'right');
    });
    $('#cancelPickBtn').addEventListener('click', () => {
      selectedTileId = null;
      render();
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
    $('#emoteBtn').addEventListener('click', () => {
      const pop = $('#emotePopover');
      pop.hidden = !pop.hidden;
    });

    document.querySelectorAll('.emote-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        const text = btn.dataset.emote;
        if (mode === 'online' && text) {
          Multiplayer.send({ type: 'emote', text });
          $('#emotePopover').hidden = true;
        }
      });
    });

    $('#emoteForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const input = $('#emoteInput');
      const text = (input.value || '').trim();
      if (!text || mode !== 'online') return;
      Multiplayer.send({ type: 'emote', text });
      input.value = '';
      $('#emotePopover').hidden = true;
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

    $('#resultOpenQueueBtn').addEventListener('click', () => {
      openDrawer('queue');
    });

    // Drawer controls
    function openDrawer(tab) {
      $('#drawerBackdrop').hidden = false;
      $('#infoPane').hidden = tab !== 'info';
      $('#queuePane').hidden = tab !== 'queue';
      $('#historyPane').hidden = tab !== 'history';
      $('#tabInfoBtn').classList.toggle('active', tab === 'info');
      $('#tabQueueBtn').classList.toggle('active', tab === 'queue');
      $('#tabHistoryBtn').classList.toggle('active', tab === 'history');
    }

    $('#menuBtn').addEventListener('click', () => openDrawer('info'));
    $('#scorePillBtn').addEventListener('click', () => openDrawer('info'));
    $('#tabInfoBtn').addEventListener('click', () => openDrawer('info'));
    $('#tabQueueBtn').addEventListener('click', () => openDrawer('queue'));
    $('#tabHistoryBtn').addEventListener('click', () => openDrawer('history'));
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

      $('#settingsBackdrop').hidden = false;
    });

    $('#closeSettingsBtn').addEventListener('click', () => {
      $('#settingsBackdrop').hidden = true;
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
          Multiplayer.send({ type: 'leave_room' });
          exitOnlineToSetup();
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
  }

  function hydrateOnlineInputsFromUrl() {
    $('#onlineName').value = Multiplayer.getSavedName() || 'Pemain';
    const defaultWs = Multiplayer.getDefaultWsUrl();
    $('#wsUrlInput').value = defaultWs;
    if (!defaultWs) {
      $('#wsUrlDetails').open = true;
    }

    try {
      const params = new URLSearchParams(window.location.search);
      const inviteCode = (params.get('room') || '').trim().toUpperCase();
      if (inviteCode) {
        setupTab = 'online';
        state.setupComplete = false;
        $('#joinCodeInput').value = inviteCode;
      }
    } catch {
      // Ignore invalid URL query errors.
    }
  }

  function init() {
    bindEvents();
    hydrateOnlineInputsFromUrl();
    render();
    if (mode === 'solo' && state.setupComplete && state.round.phase === 'playing') {
      scheduleTurnIfAI();
    }
    window.setInterval(updateClockUI, 1000);
  }

  init();
})(typeof window !== 'undefined' ? window : globalThis);

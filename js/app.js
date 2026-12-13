(function (root) {
  'use strict';

  const { Storage, Rules, AI, FX, Board } = root.DominoApp;
  const $ = (selector) => document.querySelector(selector);

  let state = Storage.loadState();
  let aiTimer = null;
  let selectedTileId = null;

  const AI_DELAYS = { fast: 350, normal: 750, slow: 1200 };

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
    const clock = $('#gameClock');
    const toggle = $('#timerToggle');
    if (clock) {
      clock.textContent = Storage.formatTimer(Storage.getElapsedMs(state.timer));
    }
    if (toggle) {
      toggle.textContent = state.timer.running ? '❚❚' : '▶';
    }
  }

  function seatDisplayName(seat) {
    const teamKey = Rules.SEAT_TEAM[seat];
    const playerIdx = Rules.SEAT_PLAYER_INDEX[seat];
    return state.teams[teamKey].players[playerIdx];
  }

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
      `Set ${setNumber} dimulai · Pembuka wajib Balak ${mandatoryBalak}|${mandatoryBalak} (${seatDisplayName(starterSeat)})`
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
    addHistory(`Set ${state.setNumber} Ronde ${state.roundNumber} · ${seatDisplayName(chosenStarterSeat)} turun duluan`);
    saveAndRender();
    scheduleTurnIfAI();
  }

  function scheduleTurnIfAI() {
    clearAITimer();
    if (!state.setupComplete || state.round.phase !== 'playing') return;
    const seat = state.round.currentTurn;
    if (seat === 0) return;

    const delay = AI_DELAYS[state.aiSpeed] || 750;
    aiTimer = window.setTimeout(() => {
      runAITurn(seat);
    }, delay);
  }

  function runAITurn(seat) {
    if (state.round.phase !== 'playing' || state.round.currentTurn !== seat) return;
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
    if (state.round.phase !== 'playing' || state.round.currentTurn !== seat) return;

    const ends = Rules.getChainEnds(state.round.chain);
    if (ends) {
      const seen = new Set(state.round.passedNumbers[seat]);
      seen.add(ends.left);
      seen.add(ends.right);
      state.round.passedNumbers[seat] = Array.from(seen);
    }

    state.round.consecutivePasses += 1;
    showToast(`${seatDisplayName(seat)} lewat!`);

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

    const playerName = seatDisplayName(finishingSeat);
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
    const closerName = seatDisplayName(deadlock.closerSeat);
    const leftOppName = seatDisplayName(deadlock.leftOpponentSeat);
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
      finisherName: deadlockInfo.winnerSeat !== null ? seatDisplayName(deadlockInfo.winnerSeat) : null,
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

  function handleHumanTileClick(tile) {
    if (state.round.phase !== 'playing' || state.round.currentTurn !== 0) return;
    const hand = state.round.hands[0];
    const mandatory = state.round.chain.length === 0 ? state.round.mandatoryBalak : null;
    const legalMoves = Rules.getLegalMoves(hand, state.round.chain, mandatory).filter(
      (m) => m.tile.id === tile.id
    );
    if (legalMoves.length === 0) return;

    if (legalMoves.length === 1) {
      executePlay(0, tile.id, legalMoves[0].side);
      return;
    }

    const ends = Rules.getChainEnds(state.round.chain);
    if (!ends || ends.left === ends.right || hand.length === 1) {
      executePlay(0, tile.id, legalMoves[0].side);
      return;
    }

    selectedTileId = selectedTileId === tile.id ? null : tile.id;
    render();
  }

  function renderSeats() {
    const seats = [0, 1, 2, 3];
    const isPlaying = state.round.phase === 'playing';
    seats.forEach((seat) => {
      const seatEl = $(`#seat${seat}`);
      if (!seatEl) return;
      const teamKey = Rules.SEAT_TEAM[seat];
      const playerIdx = Rules.SEAT_PLAYER_INDEX[seat];
      const team = state.teams[teamKey];
      const count = state.round.hands[seat].length;

      seatEl.classList.toggle('active-turn', isPlaying && state.round.currentTurn === seat);
      $(`#seat${seat}Avatar`).textContent = team.avatar;
      $(`#seat${seat}Name`).textContent = team.players[playerIdx];
      $(`#seat${seat}Count`).textContent = `${count} kartu`;

      if (seat === 0) {
        $(`#seat0Role`).textContent =
          isPlaying && state.round.currentTurn === 0
            ? `${team.name} · Giliranmu!`
            : `${team.name} · Kamu`;
      } else {
        const suffix = seat === 2 ? 'Partner AI' : 'Lawan AI';
        $(`#seat${seat}Role`).textContent = `${team.name} · ${suffix}`;
        const backsEl = $(`#seat${seat}Backs`);
        if (backsEl) {
          backsEl.replaceChildren();
          for (let i = 0; i < count; i += 1) {
            const back = document.createElement('span');
            back.className = 'card-back-mini';
            backsEl.appendChild(back);
          }
        }
      }

      const passEl = $(`#seat${seat}Pass`);
      if (passEl) {
        const passedRecently =
          isPlaying &&
          state.round.consecutivePasses > 0 &&
          ((state.round.currentTurn - seat + 4) % 4) > 0 &&
          ((state.round.currentTurn - seat + 4) % 4) <= state.round.consecutivePasses;
        passEl.hidden = !passedRecently;
      }
    });
  }

  function renderHumanHand() {
    const handEl = $('#humanHand');
    if (!handEl) return;
    handEl.replaceChildren();

    const hand = state.round.hands[0];
    const isHumanTurn = state.round.phase === 'playing' && state.round.currentTurn === 0;
    const mandatory = state.round.chain.length === 0 ? state.round.mandatoryBalak : null;
    const legalMoves = isHumanTurn
      ? Rules.getLegalMoves(hand, state.round.chain, mandatory)
      : [];
    const legalIds = new Set(legalMoves.map((m) => m.tile.id));

    hand.forEach((tile) => {
      const canPlay = legalIds.has(tile.id);
      const isMandatoryTile =
        isHumanTurn &&
        mandatory !== null &&
        tile.a === mandatory &&
        tile.b === mandatory;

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

    const ends = Rules.getChainEnds(state.round.chain);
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
    const arenaEl = $('#boardArena');
    const bannerEl = $('#turnBanner');
    const sidePicker = $('#sidePicker');

    const chain = state.round.chain;
    const ends = Rules.getChainEnds(chain);
    const isHumanTurn = state.round.phase === 'playing' && state.round.currentTurn === 0;

    let showLeftDrop = false;
    let showRightDrop = false;
    if (isHumanTurn && selectedTileId && ends) {
      const selected = state.round.hands[0].find((t) => t.id === selectedTileId);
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

    const mandatory = state.round.chain.length === 0 ? state.round.mandatoryBalak : null;
    const emptyLabel =
      mandatory !== null
        ? `Ronde Pembuka Set ${state.setNumber}: Wajib Balak ${mandatory}|${mandatory}`
        : `Meja Kosong · ${seatDisplayName(state.round.starterSeat)} mulai duluan`;

    const lastIndex =
      chain.length > 0 && state.round.lastPlayedSeat !== null
        ? chain.reduce(
            (idx, node, i) => (node.playedBy === state.round.lastPlayedSeat ? i : idx),
            -1
          )
        : -1;

    Board.renderBoard(arenaEl, chain, state.round.anchorIndex, {
      lastIndex,
      showLeftDrop,
      showRightDrop,
      emptyLabel,
      onDropClick: (side) => {
        if (selectedTileId) executePlay(0, selectedTileId, side);
      },
    });

    if (bannerEl) {
      if (state.round.phase === 'playing') {
        const turnName = seatDisplayName(state.round.currentTurn);
        if (state.round.currentTurn === 0) {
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
    const { a, b } = state.teams;
    const target = state.setTarget;

    $('#hudAvatarA').textContent = a.avatar;
    $('#hudNameA').textContent = a.name;
    $('#scoreA').textContent = a.score;
    $('#scoreA').classList.toggle('leading', a.score > b.score);
    $('#progressA').style.width = `${Math.min(100, (a.score / target) * 100)}%`;
    $('#setPointA').hidden = a.score < target;

    $('#hudAvatarB').textContent = b.avatar;
    $('#hudNameB').textContent = b.name;
    $('#scoreB').textContent = b.score;
    $('#scoreB').classList.toggle('leading', b.score > a.score);
    $('#progressB').style.width = `${Math.min(100, (b.score / target) * 100)}%`;
    $('#setPointB').hidden = b.score < target;

    $('#setLabel').textContent = `SET ${state.setNumber}`;
    $('#roundLabel').textContent = `ROUND ${String(state.roundNumber).padStart(2, '0')}`;
    $('#targetLabel').textContent = `TARGET ${target}`;
    $('#setScore').textContent = `${a.matches}–${b.matches}`;

    const balak = Rules.getMandatoryBalak(state.setNumber);
    $('#balakMini').textContent = `${balak}|${balak}`;
    $('#queueCount').textContent = state.waitingTeams.length;
    updateClockUI();
  }

  function renderDrawer() {
    const rosterList = $('#rosterList');
    if (rosterList) {
      rosterList.replaceChildren();
      ['a', 'b'].forEach((key) => {
        const team = state.teams[key];
        const li = document.createElement('li');
        li.innerHTML = `<span>${team.avatar} <strong>${team.name}</strong></span><span>${team.players.join(' & ')}</span>`;
        rosterList.appendChild(li);
      });
    }

    const queueRuleNote = $('#queueRuleNote');
    if (queueRuleNote) {
      queueRuleNote.textContent =
        state.matchPointTarget === null
          ? 'Target match point tanpa batas. Isi target match point di Pengaturan untuk mengaktifkan rotasi tim otomatis.'
          : `Tim pertama yang mencapai ${state.matchPointTarget} set menang. Tim kalah masuk ke akhir antrean dan digantikan tim antrean pertama.`;
    }

    const queueList = $('#queueList');
    if (queueList) {
      queueList.replaceChildren();
      state.waitingTeams.forEach((team, idx) => {
        const li = document.createElement('li');
        const main = document.createElement('div');
        main.className = 'queue-item-main';
        main.innerHTML = `<span>${team.avatar}</span><div><strong>${idx + 1}. ${team.name}</strong><small>${team.players.join(' & ')}</small></div>`;
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'remove-queue-btn';
        del.textContent = '×';
        del.setAttribute('aria-label', `Hapus ${team.name}`);
        del.addEventListener('click', () => {
          state.waitingTeams.splice(idx, 1);
          saveAndRender();
        });
        li.append(main, del);
        queueList.appendChild(li);
      });
    }

    $('#drawerQueueCount').textContent = state.waitingTeams.length;
    $('#emptyQueueMsg').hidden = state.waitingTeams.length > 0;

    const historyList = $('#historyList');
    if (historyList) {
      historyList.replaceChildren();
      state.history.forEach((item) => {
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
    $('#emptyHistoryMsg').hidden = state.history.length > 0;
  }

  let pickedStarterSeat = 0;

  function renderResultModal() {
    const backdrop = $('#resultBackdrop');
    const phase = state.round.phase;
    const show = phase === 'round_over' || phase === 'set_over' || phase === 'match_waiting_queue';
    if (!backdrop) return;
    backdrop.hidden = !show;
    if (!show || !state.round.lastResult) return;

    const res = state.round.lastResult;
    const nextBalak = Rules.getMandatoryBalak(state.setNumber + 1);
    const { a, b } = state.teams;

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
        line1.textContent = `Pembuat kandang — ${seatDisplayName(dl.closerSeat)}: ${dl.closerPips} biji${dl.closerTiles ? ` (${dl.closerTiles})` : ''}`;
        const line2 = document.createElement('div');
        line2.textContent = `Lawan sebelah kiri — ${seatDisplayName(dl.leftOpponentSeat)}: ${dl.leftOpponentPips} biji${dl.leftOpponentTiles ? ` (${dl.leftOpponentTiles})` : ''}`;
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
      aiNote.hidden = true;
      const winName = state.teams[res.setWinner].name;
      $('#resultBadge').textContent = res.matchWinner ? 'JUARA MATCH' : `MENANG SET ${state.setNumber}`;
      $('#resultTitle').textContent = `${winName} Menang Set ${state.setNumber}!`;
      $('#resultSubtitle').textContent = res.finisherName
        ? `Penutup oleh ${res.finisherName} (${res.label}). Set berikutnya wajib Balak ${nextBalak}|${nextBalak}.`
        : `${res.label}. Set berikutnya wajib Balak ${nextBalak}|${nextBalak}.`;

      if (phase === 'match_waiting_queue') {
        queueBtn.hidden = false;
        nextBtn.textContent = 'Lanjut Rematch (Tanpa Ganti)';
      } else if (res.matchWinner && state.waitingTeams.length > 0) {
        queueBtn.hidden = true;
        const incoming = state.waitingTeams[0];
        nextBtn.textContent = `Masuk ${incoming.name} · Set ${state.setNumber + 1} (Balak ${nextBalak}|${nextBalak})`;
      } else {
        queueBtn.hidden = true;
        nextBtn.textContent = `Lanjut Set ${state.setNumber + 1} (Balak ${nextBalak}|${nextBalak})`;
      }
      return;
    }

    // Round over within the same set
    queueBtn.hidden = true;
    $('#resultBadge').textContent = res.winner ? `+${res.points} ${res.type.toUpperCase()}` : 'SERI 0 POIN';
    $('#resultTitle').textContent = res.winner
      ? `${state.teams[res.winner].name} Menang Ronde ${state.roundNumber}!`
      : `Ronde ${state.roundNumber} Seri Kandang`;
    let subtitle = res.finisherName
      ? `${res.finisherName} menutup dengan ${res.label} (+${res.points} poin).`
      : res.label;
    if (res.type === 'ceki' && res.cekiLocked === false) {
      subtitle = `${res.finisherName} menutup dengan Menang Ceki Biasa (+1 poin — pemain lain masih memiliki kartu cocok).`;
    } else if (res.type === 'ceki' && res.cekiLocked === true) {
      subtitle = `${res.finisherName} menutup dengan Menang Ceki (+2 poin — tidak ada kartu cocok tersisa di pemain lain).`;
    }
    $('#resultSubtitle').textContent = subtitle;

    if (res.starterTeam === 'a') {
      picker.hidden = false;
      aiNote.hidden = true;
      $('#pickSeat0Avatar').textContent = a.avatar;
      $('#pickSeat0Name').textContent = a.players[0];
      $('#pickSeat2Avatar').textContent = a.avatar;
      $('#pickSeat2Name').textContent = a.players[1];
      if (pickedStarterSeat !== 0 && pickedStarterSeat !== 2) pickedStarterSeat = 0;
      $('#pickSeat0Btn').classList.toggle('selected', pickedStarterSeat === 0);
      $('#pickSeat2Btn').classList.toggle('selected', pickedStarterSeat === 2);
      nextBtn.textContent = `Mulai Ronde ${state.roundNumber + 1}`;
    } else {
      picker.hidden = true;
      aiNote.hidden = false;
      const aiSeat = res.aiChosenSeat || 1;
      aiNote.textContent = `${b.name} memilih ${seatDisplayName(aiSeat)} untuk turun duluan di ronde berikutnya.`;
      nextBtn.textContent = `Mulai Ronde ${state.roundNumber + 1}`;
    }
  }

  function render() {
    const setupScreen = $('#setupScreen');
    const appShell = $('#appShell');
    if (!setupScreen || !appShell) return;

    setupScreen.hidden = state.setupComplete;
    appShell.hidden = !state.setupComplete;
    if (!state.setupComplete) return;

    renderHud();
    renderSeats();
    renderBoardArea();
    renderHumanHand();
    renderDrawer();
    renderResultModal();
  }

  function saveAndRender() {
    Storage.saveState(state);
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
    $('#setupForm').addEventListener('submit', (e) => {
      e.preventDefault();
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

    $('#passBtn').addEventListener('click', () => executePass(0));
    $('#pickLeftBtn').addEventListener('click', () => {
      if (selectedTileId) executePlay(0, selectedTileId, 'left');
    });
    $('#pickRightBtn').addEventListener('click', () => {
      if (selectedTileId) executePlay(0, selectedTileId, 'right');
    });
    $('#cancelPickBtn').addEventListener('click', () => {
      selectedTileId = null;
      render();
    });

    $('#timerToggle').addEventListener('click', () => {
      if (state.timer.running) pauseTimer();
      else ensureTimerStarted();
      Storage.saveState(state);
      updateClockUI();
    });

    // Starter picker buttons
    ['0', '2'].forEach((seatStr) => {
      $(`#pickSeat${seatStr}Btn`).addEventListener('click', () => {
        pickedStarterSeat = Number(seatStr);
        $('#pickSeat0Btn').classList.toggle('selected', pickedStarterSeat === 0);
        $('#pickSeat2Btn').classList.toggle('selected', pickedStarterSeat === 2);
      });
    });

    $('#resultNextBtn').addEventListener('click', () => {
      const phase = state.round.phase;
      const res = state.round.lastResult;
      if (!res) return;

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
      const isQueue = tab === 'queue';
      $('#queuePane').hidden = !isQueue;
      $('#historyPane').hidden = isQueue;
      $('#tabQueueBtn').classList.toggle('active', isQueue);
      $('#tabHistoryBtn').classList.toggle('active', !isQueue);
    }

    $('#queueBtn').addEventListener('click', () => openDrawer('queue'));
    $('#historyBtn').addEventListener('click', () => openDrawer('history'));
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

      state.waitingTeams.push({ name: name.slice(0, 18), players: [p1.slice(0, 16), p2.slice(0, 16)], avatar });
      $('#queueTeamName').value = '';
      $('#queuePlayer1').value = '';
      $('#queuePlayer2').value = '';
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
      const form = $('#settingsForm');
      form.teamA.value = state.teams.a.name;
      form.aPlayer1.value = state.teams.a.players[0];
      form.aPlayer2.value = state.teams.a.players[1];
      form.teamAAvatar.value = state.teams.a.avatar;
      form.teamB.value = state.teams.b.name;
      form.bPlayer1.value = state.teams.b.players[0];
      form.bPlayer2.value = state.teams.b.players[1];
      form.teamBAvatar.value = state.teams.b.avatar;
      form.setTarget.value = state.setTarget;
      form.matchPointTarget.value = state.matchPointTarget ?? '';
      form.aiSpeed.value = state.aiSpeed;
      $('#settingsBackdrop').hidden = false;
    });

    $('#closeSettingsBtn').addEventListener('click', () => {
      $('#settingsBackdrop').hidden = true;
    });

    $('#settingsForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const f = e.currentTarget;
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

    // Rules & Fullscreen
    $('#rulesBtn').addEventListener('click', () => {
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

  function init() {
    bindEvents();
    render();
    if (state.setupComplete && state.round.phase === 'playing') {
      scheduleTurnIfAI();
    }
    window.setInterval(updateClockUI, 1000);
  }

  init();
})(typeof window !== 'undefined' ? window : globalThis);

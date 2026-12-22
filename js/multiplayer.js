(function (root) {
  'use strict';

  const TOKEN_KEY = 'domino-player-token';
  const NAME_KEY = 'domino-player-name';
  const WS_URL_KEY = 'domino-ws-url';
  const ACTIVE_ROOM_KEY = 'domino-active-room-v1';
  const ACTIVE_ROOM_TTL_MS = 15 * 60 * 1000;
  const MAX_COLD_START_ATTEMPTS = 12;
  const STALE_GAMEPLAY_TYPES = new Set(['play', 'pass', 'switch_starter']);
  // Isi URL permanen Render.com kamu di sini setelah deploy (mis. 'wss://domino-team-server.onrender.com/ws')
  // supaya GitHub Pages otomatis terhubung tanpa perlu setting manual.
  const DEFAULT_CLOUD_WS_URL = '';

  let socket = null;
  let sessionServerUrl = '';
  let currentUrl = '';
  let currentHandlers = {};
  let intentionalClose = false;
  let reconnectAttempts = 0;
  let coldStartAttempts = 0;
  let hasOpenedOnce = false;
  let reconnectTimer = null;
  let keepaliveTimer = null;
  let disconnectDelayTimer = null;
  let pendingQueue = [];

  function randomToken() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return `tok-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }

  function getPlayerToken() {
    try {
      let token = sessionStorage.getItem(TOKEN_KEY);
      if (!token) {
        token = randomToken();
        sessionStorage.setItem(TOKEN_KEY, token);
      }
      return token;
    } catch {
      return randomToken();
    }
  }

  function getSavedName() {
    try {
      return localStorage.getItem(NAME_KEY) || '';
    } catch {
      return '';
    }
  }

  function saveName(name) {
    try {
      localStorage.setItem(NAME_KEY, String(name || '').trim().slice(0, 16));
    } catch {
      // Ignore storage errors.
    }
  }

  function normalizeWsUrl(raw) {
    let trimmed = String(raw || '').trim();
    if (!trimmed) return '';
    if (trimmed.startsWith('http://')) trimmed = `ws://${trimmed.slice(7)}`;
    else if (trimmed.startsWith('https://')) trimmed = `wss://${trimmed.slice(8)}`;
    else if (!trimmed.startsWith('ws://') && !trimmed.startsWith('wss://')) trimmed = `wss://${trimmed}`;
    try {
      const parsed = new URL(trimmed);
      if (!parsed.pathname || parsed.pathname === '/') {
        parsed.pathname = '/ws';
      }
      return parsed.toString();
    } catch {
      return trimmed;
    }
  }

  function wsToHealthUrl(wsUrl) {
    try {
      const parsed = new URL(wsUrl);
      parsed.protocol = parsed.protocol === 'wss:' ? 'https:' : 'http:';
      parsed.pathname = '/health';
      parsed.search = '';
      return parsed.toString();
    } catch {
      return '';
    }
  }

  function getDefaultWsUrl() {
    try {
      const params = new URLSearchParams(window.location.search);
      const fromQuery = params.get('server');
      if (fromQuery) {
        // Keep ?server= scoped to this session so invite links never overwrite user's saved default
        sessionServerUrl = normalizeWsUrl(fromQuery);
        return sessionServerUrl;
      }
    } catch {
      // Ignore URL errors.
    }
    if (sessionServerUrl) return sessionServerUrl;
    try {
      const saved = localStorage.getItem(WS_URL_KEY);
      if (saved) return saved;
    } catch {
      // Ignore storage errors.
    }
    if (typeof window.DOMINO_WS_URL === 'string' && window.DOMINO_WS_URL) {
      return normalizeWsUrl(window.DOMINO_WS_URL);
    }
    if (DEFAULT_CLOUD_WS_URL) {
      return normalizeWsUrl(DEFAULT_CLOUD_WS_URL);
    }
    const { protocol, host, hostname } = window.location;
    if ((protocol === 'http:' || protocol === 'https:') && !hostname.endsWith('github.io')) {
      const wsProto = protocol === 'https:' ? 'wss:' : 'ws:';
      return `${wsProto}//${host}/ws`;
    }
    return '';
  }

  function saveWsUrl(url) {
    const normalized = normalizeWsUrl(url);
    sessionServerUrl = '';
    try {
      if (normalized) localStorage.setItem(WS_URL_KEY, normalized);
      else localStorage.removeItem(WS_URL_KEY);
    } catch {
      // Ignore storage errors.
    }
  }

  function saveActiveRoom(code, wsUrl) {
    try {
      const cleanCode = String(code || '').trim().toUpperCase();
      if (!cleanCode) return;
      sessionStorage.setItem(
        ACTIVE_ROOM_KEY,
        JSON.stringify({
          code: cleanCode,
          wsUrl: normalizeWsUrl(wsUrl),
          savedAt: Date.now(),
        })
      );
    } catch {
      // Ignore storage errors.
    }
  }

  function getActiveRoom() {
    try {
      const raw = sessionStorage.getItem(ACTIVE_ROOM_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.code) return null;
      if (Date.now() - Number(parsed.savedAt || 0) > ACTIVE_ROOM_TTL_MS) {
        sessionStorage.removeItem(ACTIVE_ROOM_KEY);
        return null;
      }
      return {
        code: String(parsed.code).toUpperCase(),
        wsUrl: parsed.wsUrl || '',
      };
    } catch {
      return null;
    }
  }

  function clearActiveRoom() {
    try {
      sessionStorage.removeItem(ACTIVE_ROOM_KEY);
    } catch {
      // Ignore storage errors.
    }
  }

  function buildInviteUrl(code, wsUrl) {
    const url = new URL(window.location.href.split('?')[0]);
    url.searchParams.set('room', String(code || '').toUpperCase());
    const originWs =
      window.location.protocol === 'http:' || window.location.protocol === 'https:'
        ? `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}/ws`
        : '';
    if (wsUrl && wsUrl !== originWs) {
      url.searchParams.set('server', wsUrl);
    }
    return url.toString();
  }

  function clearTimers() {
    if (reconnectTimer) {
      window.clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (keepaliveTimer) {
      window.clearInterval(keepaliveTimer);
      keepaliveTimer = null;
    }
    if (disconnectDelayTimer) {
      window.clearTimeout(disconnectDelayTimer);
      disconnectDelayTimer = null;
    }
  }

  function flushQueue() {
    while (pendingQueue.length > 0 && socket && socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(pendingQueue.shift()));
    }
  }

  function dropStaleGameplayMessages() {
    pendingQueue = pendingQueue.filter((msg) => !msg || !STALE_GAMEPLAY_TYPES.has(msg.type));
  }

  function sendPing() {
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ type: 'ping', ts: Date.now() }));
    }
  }

  function openSocket(wsUrl, handlers, isReconnect) {
    clearTimers();
    intentionalClose = false;
    currentUrl = normalizeWsUrl(wsUrl);
    currentHandlers = handlers || {};

    if (!currentUrl) {
      if (typeof currentHandlers.onError === 'function') {
        currentHandlers.onError('Alamat Server VPS WebSocket belum diisi.');
      }
      if (typeof currentHandlers.onConnectFailed === 'function') {
        currentHandlers.onConnectFailed('Alamat Server VPS WebSocket belum diisi.');
      }
      return;
    }

    let ws;
    try {
      ws = new WebSocket(currentUrl);
      socket = ws;
    } catch {
      if (typeof currentHandlers.onError === 'function') {
        currentHandlers.onError('Alamat WebSocket tidak valid.');
      }
      if (typeof currentHandlers.onConnectFailed === 'function') {
        currentHandlers.onConnectFailed('Alamat WebSocket tidak valid.');
      }
      return;
    }

    ws.addEventListener('open', () => {
      if (socket !== ws) return;
      hasOpenedOnce = true;
      reconnectAttempts = 0;
      coldStartAttempts = 0;
      if (isReconnect) dropStaleGameplayMessages();
      flushQueue();
      sendPing();
      keepaliveTimer = window.setInterval(sendPing, 15000);
      if (typeof currentHandlers.onOpen === 'function') {
        currentHandlers.onOpen(isReconnect);
      }
    });

    ws.addEventListener('message', (event) => {
      if (socket !== ws) return;
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }
      if (msg && msg.type === 'pong' && Number.isFinite(Number(msg.ts)) && Number(msg.ts) > 0) {
        const rttMs = Math.max(0, Date.now() - Number(msg.ts));
        if (typeof currentHandlers.onPing === 'function') {
          currentHandlers.onPing(rttMs);
        }
      }
      if (typeof currentHandlers.onMessage === 'function') {
        currentHandlers.onMessage(msg);
      }
    });

    ws.addEventListener('close', () => {
      if (socket !== ws) return;
      clearTimers();
      socket = null;
      // Handle Render.com free-tier cold start (~35-50s wake-up) automatically before failing
      if (!intentionalClose && !hasOpenedOnce && coldStartAttempts < MAX_COLD_START_ATTEMPTS) {
        coldStartAttempts += 1;
        const healthUrl = wsToHealthUrl(currentUrl);
        if (healthUrl && typeof fetch === 'function') {
          fetch(healthUrl, { mode: 'cors', cache: 'no-store' }).catch(() => {});
        }
        if (typeof currentHandlers.onWaking === 'function') {
          currentHandlers.onWaking(coldStartAttempts, MAX_COLD_START_ATTEMPTS);
        }
        reconnectTimer = window.setTimeout(() => {
          openSocket(currentUrl, currentHandlers, false);
        }, 4000);
        return;
      }
      if (!intentionalClose && !hasOpenedOnce && coldStartAttempts >= MAX_COLD_START_ATTEMPTS) {
        if (typeof currentHandlers.onConnectFailed === 'function') {
          currentHandlers.onConnectFailed('Server tidak merespons. Coba lagi beberapa saat.');
        }
      }
      if (typeof currentHandlers.onClose === 'function') {
        currentHandlers.onClose(intentionalClose);
      }
      if (!intentionalClose && currentHandlers.shouldReconnect && currentHandlers.shouldReconnect()) {
        dropStaleGameplayMessages();
        const delays = [1000, 2000, 4000];
        const waitMs = delays[Math.min(reconnectAttempts, delays.length - 1)];
        reconnectAttempts += 1;
        reconnectTimer = window.setTimeout(() => {
          openSocket(currentUrl, currentHandlers, true);
        }, waitMs);
      }
    });
  }

  function connect(wsUrl, handlers) {
    if (socket) {
      intentionalClose = true;
      const prev = socket;
      socket = null;
      try {
        prev.close();
      } catch {
        // Ignore close error.
      }
    }
    pendingQueue = [];
    reconnectAttempts = 0;
    coldStartAttempts = 0;
    hasOpenedOnce = false;
    const normalized = normalizeWsUrl(wsUrl);
    const healthUrl = wsToHealthUrl(normalized);
    if (healthUrl && typeof fetch === 'function') {
      fetch(healthUrl, { mode: 'cors', cache: 'no-store' }).catch(() => {});
    }
    openSocket(normalized, handlers, false);
  }

  function send(msg) {
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(msg));
      return true;
    }
    pendingQueue.push(msg);
    return false;
  }

  function disconnect() {
    intentionalClose = true;
    pendingQueue = [];
    clearTimers();
    if (socket) {
      const prev = socket;
      socket = null;
      try {
        prev.close();
      } catch {
        // Ignore close error.
      }
    }
  }

  function sendAndDisconnect(msg, delayMs = 120) {
    intentionalClose = true;
    pendingQueue = [];
    clearTimers();
    const target = socket;
    socket = null;
    if (!target) return;
    if (target.readyState === WebSocket.OPEN) {
      try {
        target.send(JSON.stringify(msg));
      } catch {
        // Ignore send error during close.
      }
      disconnectDelayTimer = window.setTimeout(() => {
        disconnectDelayTimer = null;
        try {
          target.close();
        } catch {
          // Ignore close error.
        }
      }, delayMs);
    } else {
      try {
        target.close();
      } catch {
        // Ignore close error.
      }
    }
  }

  function isConnected() {
    return Boolean(socket && socket.readyState === WebSocket.OPEN);
  }

  root.DominoApp = root.DominoApp || {};
  root.DominoApp.Multiplayer = {
    getPlayerToken,
    getSavedName,
    saveName,
    getDefaultWsUrl,
    saveWsUrl,
    saveActiveRoom,
    getActiveRoom,
    clearActiveRoom,
    normalizeWsUrl,
    buildInviteUrl,
    connect,
    send,
    disconnect,
    sendAndDisconnect,
    isConnected,
  };
})(typeof window !== 'undefined' ? window : globalThis);

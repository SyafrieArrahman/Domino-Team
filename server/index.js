'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');
const { WebSocketServer, WebSocket } = require('ws');
const Rules = require('../js/rules.js');
const AI = require('../js/ai.js');
const Engine = require('../js/engine.js');
const { createRoomManager } = require('./room_manager.js');

const DEFAULT_PORT = Number.parseInt(process.env.PORT, 10) || 3001;
const ROOT_DIR = path.resolve(__dirname, '..');

const ALLOWED_ROOT_FILES = new Set([
  'index.html',
  'styles.css',
  'manifest.webmanifest',
  'sw.js',
  'favicon.svg',
]);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
};

function isAllowedPublicPath(rel) {
  if (!rel) return false;
  if (ALLOWED_ROOT_FILES.has(rel)) return true;
  if (/^js\/[^/]+\.js$/.test(rel)) return true;
  if (/^audio\/[^/]+\.mp3$/.test(rel)) return true;
  if (/^icons\/[^/]+\.(svg|png)$/.test(rel)) return true;
  return false;
}

function isForbiddenPath(rel) {
  if (!rel) return false;
  const lower = rel.toLowerCase();
  if (lower === 'server' || lower.startsWith('server/')) return true;
  if (lower === 'cloudflare' || lower.startsWith('cloudflare/')) return true;
  if (lower === 'scripts' || lower.startsWith('scripts/')) return true;
  if (lower === '.git' || lower.startsWith('.git/')) return true;
  return rel.split('/').some((seg) => seg.startsWith('.') && seg.length > 1);
}

function getClientIp(req) {
  if (!req) return 'unknown';
  const fwd = req.headers && req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return (req.socket && req.socket.remoteAddress) || 'unknown';
}

function createAppServer(options = {}) {
  const rootDir = options.rootDir ? path.resolve(options.rootDir) : ROOT_DIR;
  const manager = createRoomManager({
    Rules,
    AI,
    Engine,
    options: {
      ...options,
      isSocketOpen: (ws) => Boolean(ws && ws.readyState === WebSocket.OPEN),
      closeSocket: (ws, code, reason) => {
        try {
          if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
            ws.close(code, reason);
          }
        } catch {
          // Ignore close errors.
        }
      },
    },
  });
  const { rooms, handleMessage, detachClientFromRoom } = manager;

  function sendText(res, status, message, isHead = false) {
    res.writeHead(status, {
      'Content-Type': 'text/plain; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(isHead ? undefined : message);
  }

  const server = http.createServer((req, res) => {
    const method = (req.method || 'GET').toUpperCase();
    const isHead = method === 'HEAD';

    let reqUrl;
    let decodedPath;
    try {
      reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      decodedPath = decodeURIComponent(reqUrl.pathname);
    } catch {
      sendText(res, 400, 'Bad Request', isHead);
      return;
    }

    if (reqUrl.pathname === '/health') {
      if (method === 'OPTIONS') {
        res.writeHead(204, {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
          'X-Content-Type-Options': 'nosniff',
        });
        res.end();
        return;
      }
      if (method !== 'GET' && method !== 'HEAD') {
        sendText(res, 405, 'Method Not Allowed', isHead);
        return;
      }
      const body = JSON.stringify({ status: 'ok', rooms: rooms.size });
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(isHead ? undefined : body);
      return;
    }

    if (method !== 'GET' && method !== 'HEAD') {
      sendText(res, 405, 'Method Not Allowed', isHead);
      return;
    }

    if (decodedPath.includes('\0')) {
      sendText(res, 400, 'Bad Request', isHead);
      return;
    }

    let rawTarget = decodedPath;
    if (rawTarget === '/') rawTarget = '/index.html';
    if (rawTarget === '/favicon.ico') rawTarget = '/favicon.svg';

    const resolvedPath = path.resolve(rootDir, `.${rawTarget}`);
    const rel = path.relative(rootDir, resolvedPath).split(path.sep).join('/');

    if (!rel || rel.startsWith('..') || path.isAbsolute(rel) || isForbiddenPath(rel)) {
      sendText(res, 403, 'Forbidden', isHead);
      return;
    }

    if (!isAllowedPublicPath(rel)) {
      sendText(res, 404, 'Not found', isHead);
      return;
    }

    fs.stat(resolvedPath, (statErr, stats) => {
      if (statErr) {
        if (rawTarget === '/favicon.svg' && decodedPath === '/favicon.ico') {
          res.writeHead(204, { 'X-Content-Type-Options': 'nosniff' });
          res.end();
          return;
        }
        sendText(
          res,
          statErr.code === 'ENOENT' ? 404 : 500,
          statErr.code === 'ENOENT' ? 'Not found' : 'Server error',
          isHead
        );
        return;
      }
      if (!stats.isFile()) {
        sendText(res, 404, 'Not found', isHead);
        return;
      }
      fs.readFile(resolvedPath, (err, content) => {
        if (err) {
          sendText(res, err.code === 'ENOENT' || err.code === 'EISDIR' ? 404 : 500, err.code === 'ENOENT' ? 'Not found' : 'Server error', isHead);
          return;
        }
        const ext = path.extname(resolvedPath).toLowerCase();
        res.writeHead(200, {
          'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
          'Cache-Control': 'no-cache',
          'X-Content-Type-Options': 'nosniff',
        });
        res.end(isHead ? undefined : content);
      });
    });
  });

  const wss = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: 16 * 1024,
  });

  wss.on('connection', (ws, req) => {
    ws.isAlive = true;
    ws.clientIp = getClientIp(req);
    ws.on('pong', () => {
      ws.isAlive = true;
    });
    ws.on('message', (data) => {
      handleMessage(ws, data.toString(), ws.clientIp);
    });
    ws.on('close', () => {
      detachClientFromRoom(ws, false);
    });
  });

  const heartbeat = setInterval(() => {
    for (const client of wss.clients) {
      if (client.isAlive === false) {
        client.terminate();
        continue;
      }
      client.isAlive = false;
      client.ping();
    }
  }, 25000);

  wss.on('close', () => {
    clearInterval(heartbeat);
  });

  function close() {
    clearInterval(heartbeat);
    manager.destroy();
    for (const client of wss.clients) {
      try {
        client.terminate();
      } catch {
        // Ignore terminate errors.
      }
    }
    return new Promise((resolve) => {
      wss.close(() => {
        if (server.listening) {
          server.close(() => resolve());
        } else {
          resolve();
        }
      });
    });
  }

  if (options.port !== undefined) {
    server.listen(options.port, options.host);
  }

  return { server, wss, rooms, close };
}

if (require.main === module) {
  createAppServer({ port: DEFAULT_PORT });
  console.log(`Domino Team server listening on http://localhost:${DEFAULT_PORT} (ws path: /ws)`);
}

module.exports = { createAppServer };

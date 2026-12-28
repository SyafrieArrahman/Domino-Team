import { DurableObject } from 'cloudflare:workers';
import Rules from '../js/rules.js';
import AI from '../js/ai.js';
import Engine from '../js/engine.js';
import roomManagerMod from '../server/room_manager.js';

const { createRoomManager } = roomManagerMod;

function corsHeaders(extra = {}) {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
    'X-Content-Type-Options': 'nosniff',
    ...extra,
  };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const method = (request.method || 'GET').toUpperCase();

    if (url.pathname === '/health') {
      if (method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: corsHeaders() });
      }
      if (method !== 'GET' && method !== 'HEAD') {
        return new Response('Method Not Allowed', { status: 405, headers: corsHeaders() });
      }
      const id = env.DOMINO_HUB.idFromName('global-hub');
      const stub = env.DOMINO_HUB.get(id);
      return stub.fetch(request);
    }

    if (url.pathname === '/ws') {
      const upgrade = request.headers.get('Upgrade') || '';
      if (upgrade.toLowerCase() !== 'websocket') {
        return new Response('Expected Upgrade: websocket', {
          status: 426,
          headers: corsHeaders({ 'Content-Type': 'text/plain; charset=utf-8' }),
        });
      }
      const id = env.DOMINO_HUB.idFromName('global-hub');
      const stub = env.DOMINO_HUB.get(id);
      return stub.fetch(request);
    }

    if (url.pathname === '/favicon.ico') {
      const favUrl = new URL('/favicon.svg', url.origin);
      const favReq = new Request(favUrl.toString(), request);
      const res = await env.ASSETS.fetch(favReq);
      if (res.status === 404) {
        return new Response(null, { status: 204, headers: { 'X-Content-Type-Options': 'nosniff' } });
      }
      return res;
    }

    return env.ASSETS.fetch(request);
  },
};

export class DominoHub extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.manager = createRoomManager({
      Rules,
      AI,
      Engine,
      options: {
        isSocketOpen: (client) => Boolean(client && !client.closed && client.raw && client.raw.readyState === 1),
        closeSocket: (client, code, reason) => {
          if (!client || client.closed) return;
          client.closed = true;
          try {
            client.raw.close(code, reason);
          } catch {
            // Ignore close errors.
          }
        },
      },
    });
  }

  async fetch(request) {
    const url = new URL(request.url);
    const method = (request.method || 'GET').toUpperCase();

    if (url.pathname === '/health') {
      const body = JSON.stringify({
        status: 'ok',
        platform: 'cloudflare-workers',
        rooms: this.manager.rooms.size,
      });
      return new Response(method === 'HEAD' ? null : body, {
        status: 200,
        headers: corsHeaders({
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        }),
      });
    }

    if (url.pathname === '/ws') {
      const pair = new WebSocketPair();
      const clientSock = pair[0];
      const serverSock = pair[1];
      serverSock.accept();

      const clientIp =
        request.headers.get('CF-Connecting-IP') ||
        (request.headers.get('X-Forwarded-For') || '').split(',')[0].trim() ||
        'unknown';

      const session = {
        raw: serverSock,
        closed: false,
        roomCode: null,
        playerToken: null,
        clientIp,
        send(data) {
          if (this.closed) return;
          try {
            this.raw.send(data);
          } catch {
            this.closed = true;
          }
        },
      };

      serverSock.addEventListener('message', (event) => {
        const text = typeof event.data === 'string' ? event.data : '';
        this.manager.handleMessage(session, text, clientIp);
      });

      const onDisconnect = () => {
        if (session.closed) return;
        session.closed = true;
        this.manager.detachClientFromRoom(session, false);
      };

      serverSock.addEventListener('close', onDisconnect);
      serverSock.addEventListener('error', onDisconnect);

      return new Response(null, { status: 101, webSocket: clientSock });
    }

    return new Response('Not Found', { status: 404 });
  }
}

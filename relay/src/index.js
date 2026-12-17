/* Libi relay (v14.12). Two of a person's devices that were linked by a QR code join the same "room" here and pass each other
   a few short notes so they can open a direct, encrypted connection (WebRTC). The notes are encrypted by the devices with a
   key from the QR code, so this relay cannot read or change them, and models never pass through it. Nothing is stored.
   Limits: 8 devices per room, 64 KB per note, 120 notes a minute per device, Libi's own addresses only. */
const ORIGINS = ['https://libi-app.github.io', 'https://huangswork-ops.github.io'];
const MAX_PEERS = 8, MAX_NOTE = 65536, PER_MIN = 120;

export class Room {
  constructor(state) { this.state = state; }
  async fetch(request) {
    const peers = this.state.getWebSockets();
    if (peers.length >= MAX_PEERS) return new Response('room full', { status: 429 });
    const [client, server] = Object.values(new WebSocketPair());
    this.state.acceptWebSocket(server);
    server.serializeAttachment({ w: Date.now(), n: 0 });
    for (const ws of peers) { try { ws.send('{"relay":"join"}'); } catch {} }
    return new Response(null, { status: 101, webSocket: client });
  }
  webSocketMessage(ws, msg) {
    if (typeof msg !== 'string' || msg.length > MAX_NOTE) { try { ws.close(1009, 'note too large'); } catch {} return; }
    const a = ws.deserializeAttachment() || { w: 0, n: 0 }, now = Date.now();
    if (now - a.w > 60000) { a.w = now; a.n = 0; }
    if (++a.n > PER_MIN) { try { ws.close(1008, 'too many notes'); } catch {} return; }
    ws.serializeAttachment(a);
    for (const o of this.state.getWebSockets()) if (o !== ws) { try { o.send(msg); } catch {} }
  }
  webSocketClose(ws, code) {
    try { ws.close(code === 1005 ? 1000 : code, 'closed'); } catch {}
    for (const o of this.state.getWebSockets()) if (o !== ws) { try { o.send('{"relay":"leave"}'); } catch {} }
  }
  webSocketError(ws) { this.webSocketClose(ws, 1011); }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/') return new Response('Libi relay: introduces your own linked devices. It stores nothing and never sees your models.\n', { headers: { 'content-type': 'text/plain; charset=utf-8' } });
    const m = /^\/v1\/room\/([a-f0-9]{64})$/.exec(url.pathname);
    if (!m) return new Response('not found', { status: 404 });
    if (!ORIGINS.includes(request.headers.get('Origin') || '')) return new Response('forbidden', { status: 403 });
    if ((request.headers.get('Upgrade') || '').toLowerCase() !== 'websocket') return new Response('expected a WebSocket', { status: 426 });
    return env.ROOMS.get(env.ROOMS.idFromName(m[1])).fetch(request);
  },
};

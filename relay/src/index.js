/* Libi relay (v14.15). Two of a person's own linked devices join the same "room" here.
   - Notes (text): short messages that let the devices connect directly (WebRTC). Encrypted by the devices with a key from the
     QR code, so this relay cannot read or change them.
   - Data (binary, since v14.15): when a direct connection isn't possible (some mobile and office networks block it), the
     devices send their library through here instead, in frames they encrypt themselves with the same key. The relay only
     passes the frames on; it can't read them and stores nothing.
   Limits: 8 devices per room; notes up to 64 KB, 120 a minute per device; data frames up to 1 MiB, 3,000 a minute per device;
   3 GB of data per room per day (keeps the free plan safe); Libi's own addresses only. */
const ORIGINS = ['https://libi-app.github.io', 'https://huangswork-ops.github.io'];
const MAX_PEERS = 8, MAX_NOTE = 65536, NOTES_PER_MIN = 120, MAX_FRAME = 1048576 + 256, FRAMES_PER_MIN = 3000, ROOM_BYTES_PER_DAY = 3e9;

export class Room {
  constructor(state) { this.state = state; this.day = ''; this.bytes = 0; }
  async fetch(request) {
    const peers = this.state.getWebSockets();
    if (peers.length >= MAX_PEERS) return new Response('room full', { status: 429 });
    const [client, server] = Object.values(new WebSocketPair());
    this.state.acceptWebSocket(server);
    server.serializeAttachment({ w: Date.now(), n: 0, f: 0 });
    for (const ws of peers) { try { ws.send('{"relay":"join"}'); } catch {} }
    return new Response(null, { status: 101, webSocket: client });
  }
  webSocketMessage(ws, msg) {
    const text = typeof msg === 'string', size = text ? msg.length : msg.byteLength;
    if (text ? size > MAX_NOTE : size > MAX_FRAME) { try { ws.close(1009, 'too large'); } catch {} return; }
    const a = ws.deserializeAttachment() || { w: 0, n: 0, f: 0 }, now = Date.now();
    if (now - a.w > 60000) { a.w = now; a.n = 0; a.f = 0; }
    if (text ? ++a.n > NOTES_PER_MIN : ++a.f > FRAMES_PER_MIN) { try { ws.close(1008, 'too many'); } catch {} return; }
    ws.serializeAttachment(a);
    if (!text) {
      const day = new Date(now).toISOString().slice(0, 10); if (day !== this.day) { this.day = day; this.bytes = 0; }
      this.bytes += size;
      if (this.bytes > ROOM_BYTES_PER_DAY) { try { ws.close(1008, 'daily limit'); } catch {} return; }
    }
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
    if (url.pathname === '/') return new Response('Libi relay: introduces your own linked devices, and passes their encrypted data when they can\'t connect directly. It stores nothing and can\'t read your models.\n', { headers: { 'content-type': 'text/plain; charset=utf-8' } });
    const m = /^\/v1\/room\/([a-f0-9]{64})$/.exec(url.pathname);
    if (!m) return new Response('not found', { status: 404 });
    if (!ORIGINS.includes(request.headers.get('Origin') || '')) return new Response('forbidden', { status: 403 });
    if ((request.headers.get('Upgrade') || '').toLowerCase() !== 'websocket') return new Response('expected a WebSocket', { status: 426 });
    return env.ROOMS.get(env.ROOMS.idFromName(m[1])).fetch(request);
  },
};

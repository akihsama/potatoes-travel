/* ============================================================
 * relay.cjs — Potato Travel LAN server (static files + WebSocket rooms)
 * Zero dependencies. Node >= 16.
 *
 *   node server/relay.cjs [--port 8899] [--host 0.0.0.0] [--dir ../game]
 *
 * - Serves the game folder over HTTP (so phones / other PCs on the LAN can open it)
 * - WebSocket endpoint  ws://<ip>:<port>/ws  — rooms of 2: host + guest
 * - The relay only forwards messages; the HOST browser is authoritative for game state.
 * - GET /api/info  → { app:'potato-travel-lan', version, port, ips }
 * ============================================================ */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const VERSION = '1.0.0';
const argv = process.argv.slice(2);
function arg(name, def) {
  const i = argv.indexOf('--' + name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : def;
}
const HOST = arg('host', '0.0.0.0');
const WANT_PORT = parseInt(arg('port', '8899'), 10) || 8899;
const PORT_TRIES = 24;
// --open: 启动后自动用默认浏览器打开本机游戏地址（Windows 启动器使用）
const OPEN_BROWSER = argv.includes('--open');
// --info <file>: 服务就绪后把 {port, ips} 写入该 JSON 文件（供启动器/脚本读取）
const INFO_FILE = arg('info', null);

function findRoot() {
  const cands = [arg('dir', null), path.join(__dirname, '..', 'web'), path.join(__dirname, '..', 'game')].filter(Boolean);
  for (const c of cands) {
    const abs = path.resolve(c);
    if (fs.existsSync(path.join(abs, 'index.html'))) return abs;
  }
  return null;
}
const ROOT = findRoot();
if (!ROOT) {
  console.error('relay: cannot find game folder (index.html). Use --dir <game folder>.');
  process.exit(2);
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8', '.woff': 'font/woff', '.woff2': 'font/woff2', '.map': 'application/json',
};

/* ---------------- rooms ---------------- */
const rooms = new Map();
const CODE_ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newCode() {
  for (let tries = 0; tries < 50; tries++) {
    let c = '';
    for (let i = 0; i < 4; i++) c += CODE_ALPHA[crypto.randomInt(CODE_ALPHA.length)];
    if (!rooms.has(c)) return c;
  }
  return 'R' + crypto.randomBytes(2).toString('hex').toUpperCase().slice(0, 3);
}

/* ---------------- WebSocket (RFC 6455, text frames only) ---------------- */
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
function wsAccept(key) { return crypto.createHash('sha1').update(key + WS_GUID).digest('base64'); }

function wsSend(conn, str) {
  try {
    const sock = conn.socket;
    if (!sock || sock.destroyed || !sock.writable) return;
    const payload = Buffer.from(str, 'utf8');
    const len = payload.length;
    let header;
    if (len < 126) { header = Buffer.alloc(2); header[1] = len; }
    else if (len < 65536) { header = Buffer.alloc(4); header[1] = 126; header.writeUInt16BE(len, 2); }
    else { header = Buffer.alloc(10); header[1] = 127; header.writeUInt32BE(0, 2); header.writeUInt32BE(len, 6); }
    header[0] = 0x81; // FIN + text
    sock.write(Buffer.concat([header, payload]));
  } catch (e) { /* socket gone */ }
}
function wsControl(conn, opcode, payload) {
  try {
    const sock = conn.socket;
    if (!sock || sock.destroyed || !sock.writable) return;
    const p = payload || Buffer.alloc(0);
    const h = Buffer.alloc(2); h[0] = 0x80 | opcode; h[1] = p.length;
    sock.write(Buffer.concat([h, p]));
  } catch (e) { /* ignore */ }
}
function wsClose(conn, code) {
  try {
    const b = Buffer.alloc(2); b.writeUInt16BE(code || 1000, 0);
    wsControl(conn, 0x8, b);
    conn.socket.end();
  } catch (e) { /* ignore */ }
}

function handleUpgrade(req, socket) {
  const url = (req.url || '').split('?')[0];
  if (url !== '/ws') { socket.write('HTTP/1.1 404 Not Found\r\n\r\n'); socket.destroy(); return; }
  const key = req.headers['sec-websocket-key'];
  if (!key) { socket.destroy(); return; }
  const head = 'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + wsAccept(key) + '\r\n\r\n';
  socket.write(head);
  socket.setNoDelay(true);
  const conn = { socket, buf: Buffer.alloc(0), room: null, role: null, token: null, alive: true, closed: false, ip: req.socket.remoteAddress };
  socket.on('data', chunk => {
    conn.buf = conn.buf.length ? Buffer.concat([conn.buf, chunk]) : chunk;
    if (conn.buf.length > 2 * 1024 * 1024) { try { socket.destroy(); } catch (e) {} return; }
    parseFrames(conn);
  });
  wssConns.add(conn);
  socket.on('close', () => { wssConns.delete(conn); onConnClose(conn); });
  socket.on('error', () => { try { socket.destroy(); } catch (e) {} });
  socket.on('end', () => { try { socket.destroy(); } catch (e) {} });
  socket.on('pong', () => { conn.alive = true; });
}

function parseFrames(conn) {
  for (;;) {
    const b = conn.buf;
    if (b.length < 2) return;
    const fin = (b[0] & 0x80) !== 0;
    const opcode = b[0] & 0x0f;
    const masked = (b[1] & 0x80) !== 0;
    let len = b[1] & 0x7f;
    let off = 2;
    if (len === 126) { if (b.length < 4) return; len = b.readUInt16BE(2); off = 4; }
    else if (len === 127) { if (b.length < 10) return; len = b.readUInt32BE(6); off = 10; }
    if (len > 4 * 1024 * 1024) { try { conn.socket.destroy(); } catch (e) {} return; }
    const maskOff = off;
    if (masked) off += 4;
    if (b.length < off + len) return;
    let payload = b.slice(off, off + len);
    if (masked) {
      const mask = b.slice(maskOff, maskOff + 4);
      const out = Buffer.allocUnsafe(len);
      for (let i = 0; i < len; i++) out[i] = payload[i] ^ mask[i & 3];
      payload = out;
    }
    conn.buf = b.slice(off + len);
    if (opcode === 0x8) { // close
      try { wsClose(conn, 1000); } catch (e) {}
      conn.closed = true;
      onConnClose(conn);
      return;
    } else if (opcode === 0x9) { wsControl(conn, 0xA, payload); }
    else if (opcode === 0xA) { conn.alive = true; }
    else if (opcode === 0x1) {
      if (!fin) continue; // no fragmented text support needed (small JSON messages)
      let msg; try { msg = JSON.parse(payload.toString('utf8')); } catch (e) { continue; }
      try { onMessage(conn, msg); } catch (e) { /* ignore bad message */ }
    }
  }
}

function sendTo(conn, obj) { if (conn) wsSend(conn, JSON.stringify(obj)); }
function notify(conn, obj) { if (conn) sendTo(conn, obj); }

function detach(conn) {
  const room = conn.room;
  if (!room) return;
  conn.room = null;
  if (conn.role === 'host' && room.host === conn) {
    room.host = null;
    room.hostOfflineAt = Date.now();
    if (room.guest) sendTo(room.guest, { t: 'hostoffline' });
  } else if (conn.role === 'guest' && room.guest === conn) {
    room.guest = null;
    if (room.host) sendTo(room.host, { t: 'peer', connected: false });
  }
  conn.role = null;
}
function onConnClose(conn) { detach(conn); }

function onMessage(conn, msg) {
  if (!msg || typeof msg.t !== 'string') return;
  if (msg.t === 'ping') { sendTo(conn, { t: 'pong' }); return; }
  if (msg.t === 'host') {
    const token = String(msg.token || '').slice(0, 64);
    if (!token) { sendTo(conn, { t: 'err', code: 'token' }); return; }
    detach(conn);
    let room = null;
    const want = typeof msg.code === 'string' ? msg.code.toUpperCase() : '';
    if (want && rooms.has(want) && rooms.get(want).hostToken === token) room = rooms.get(want);
    if (!room) {
      // host wants to re-attach its own room even if it forgot the code
      for (const r of rooms.values()) if (r.hostToken === token) { room = r; break; }
    }
    if (!room) {
      const code = newCode();
      room = { code, hostToken: token, host: conn, guestToken: null, guest: null, hostOfflineAt: 0, created: Date.now() };
      rooms.set(code, room);
    }
    room.host = conn; room.hostOfflineAt = 0;
    conn.room = room; conn.role = 'host'; conn.token = token;
    sendTo(conn, { t: 'room', code: room.code, host: true, peer: !!room.guest });
    if (room.guest) sendTo(room.guest, { t: 'hostback' });
    return;
  }
  if (msg.t === 'join') {
    const code = String(msg.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    const token = String(msg.token || '').slice(0, 64);
    const room = rooms.get(code);
    if (!room) { sendTo(conn, { t: 'err', code: 'noroom', msg: 'room not found' }); return; }
    if (!token) { sendTo(conn, { t: 'err', code: 'token' }); return; }
    if (room.guest && room.guest !== conn) {
      if (room.guestToken && room.guestToken !== token) { sendTo(conn, { t: 'err', code: 'full', msg: 'room is full' }); return; }
    }
    if (room.guestToken && room.guestToken !== token) { sendTo(conn, { t: 'err', code: 'full', msg: 'room is full' }); return; }
    if (conn.room && conn.room !== room) detach(conn);
    room.guestToken = token;
    room.guest = conn;
    conn.room = room; conn.role = 'guest'; conn.token = token;
    sendTo(conn, { t: 'joined', code: room.code });
    if (room.host) sendTo(room.host, { t: 'peer', connected: true });
    else sendTo(conn, { t: 'hostoffline' });
    return;
  }
  if (msg.t === 'to') {
    const room = conn.room;
    if (!room) return;
    const target = conn.role === 'host' ? room.guest : room.host;
    if (target) sendTo(target, { t: 'from', d: msg.d });
    return;
  }
  if (msg.t === 'leave') {
    const room = conn.room;
    if (room && conn.role === 'guest') {
      room.guest = null; room.guestToken = null;
      if (room.host) sendTo(room.host, { t: 'peer', connected: false });
      conn.room = null; conn.role = null;
      sendTo(conn, { t: 'left' });
    }
    return;
  }
  if (msg.t === 'close') {
    const room = conn.room;
    if (room && conn.role === 'host') {
      if (room.guest) sendTo(room.guest, { t: 'closed' });
      rooms.delete(room.code);
      room.host = null; room.guest = null;
      conn.room = null; conn.role = null;
      sendTo(conn, { t: 'closed' });
    }
    return;
  }
}

/* ---------------- HTTP static ---------------- */
function localIPs() {
  const out = [];
  const ifs = os.networkInterfaces();
  for (const name of Object.keys(ifs)) {
    for (const a of ifs[name] || []) {
      if (a && a.family === 'IPv4' && !a.internal) out.push(a.address);
    }
  }
  return out;
}

const server = http.createServer((req, res) => {
  try {
    const u = new URL(req.url, 'http://x');
    const p = decodeURIComponent(u.pathname);
    if (p === '/api/info') {
      const body = JSON.stringify({ app: 'potato-travel-lan', version: VERSION, port: server.address().port, ips: localIPs() });
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(body);
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); res.end('method not allowed'); return; }
    let rel = p === '/' ? '/index.html' : p;
    let f = path.normalize(path.join(ROOT, rel));
    if (f !== ROOT && !f.startsWith(ROOT + path.sep)) { res.writeHead(403); res.end('forbidden'); return; }
    if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
    if (!fs.existsSync(f) || !fs.statSync(f).isFile()) {
      // SPA-ish fallback: unknown path without extension → index.html
      if (!path.extname(p)) f = path.join(ROOT, 'index.html');
      if (!fs.existsSync(f)) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('404 not found'); return; }
    }
    const ext = path.extname(f).toLowerCase();
    const st = fs.statSync(f);
    const headers = {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    };
    res.writeHead(200, headers);
    if (req.method === 'HEAD') { res.end(); return; }
    fs.createReadStream(f).pipe(res);
  } catch (e) {
    try { res.writeHead(500); res.end('server error'); } catch (e2) {}
  }
});
server.on('upgrade', handleUpgrade);
server.on('clientError', (err, socket) => { try { socket.destroy(); } catch (e) {} });

/* ---------------- maintenance ---------------- */
setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    if (!room.host && now - room.hostOfflineAt > 90000) {
      if (room.guest) sendTo(room.guest, { t: 'closed' });
      rooms.delete(code);
    }
  }
  for (const s of wssConns) {
    if (!s.alive) { try { s.socket.destroy(); } catch (e) {} continue; }
    s.alive = false;
    try { wsControl(s, 0x9, Buffer.alloc(0)); } catch (e) {}
  }
}, 15000).unref();

/* live connections (heartbeat) */
const wssConns = new Set();

/* ---------------- listen ---------------- */
let attempt = 0;
function listen(port) {
  server.once('error', err => {
    if (err && err.code === 'EADDRINUSE' && attempt < PORT_TRIES) { attempt++; listen(port + 1); }
    else { console.error('relay: listen failed:', err && err.message); process.exit(1); }
  });
  server.listen(port, HOST, () => {
    const real = server.address().port;
    const ips = localIPs();
    console.log('POTATO_LAN_READY http://127.0.0.1:' + real);
    console.log('  game dir : ' + ROOT);
    console.log('  local    : http://127.0.0.1:' + real + '/');
    for (const ip of ips) console.log('  LAN      : http://' + ip + ':' + real + '/');
    if (!ips.length) console.log('  LAN      : (no non-loopback IPv4 interface found)');
    console.log('  websocket: ws://127.0.0.1:' + real + '/ws');
    if (INFO_FILE) { try { fs.writeFileSync(INFO_FILE, JSON.stringify({ app: 'potato-travel-lan', version: VERSION, port: real, ips })); } catch (e) {} }
    if (OPEN_BROWSER) {
      try {
        const { spawn } = require('child_process');
        const url = 'http://127.0.0.1:' + real + '/';
        if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
        else spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
      } catch (e) {}
    }
  });
}
listen(WANT_PORT);
process.on('SIGINT', () => { try { server.close(); } catch (e) {} process.exit(0); });
process.on('SIGTERM', () => { try { server.close(); } catch (e) {} process.exit(0); });

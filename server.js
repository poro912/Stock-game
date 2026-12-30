'use strict';
// 외부 패키지 없이 Node.js만으로 동작합니다. 실행: node server.js
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const dgram = require('node:dgram');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { Game, GameError, META } = require('./lib/engine');
const qr = require('./lib/qr');
const { RUNNING, load, write, resetGame, askRunning } = require('./lib/save');

const PUBLIC = path.join(__dirname, 'public');
let port = Number(process.env.PORT) || 3000;

// ---------- 저장과 복구 ----------
const game = new Game(load());
let saveTimer = null;
function saveNow() {
  clearTimeout(saveTimer); saveTimer = null;
  try { write(game.s); } catch (e) { console.error('게임을 저장하지 못했습니다:', e.message); }
}
const save = () => { saveTimer ??= setTimeout(saveNow, 300); };

// 진행자 비밀번호는 서버를 켤 때마다 새로 정합니다. (ADMIN_PIN으로 고정할 수 있습니다)
const PIN = process.env.ADMIN_PIN || String(crypto.randomInt(100000, 1000000));

// ---------- 접속 주소 ----------
let mainIp = 'localhost';
const allIps = () => Object.values(os.networkInterfaces()).flat().filter((i) => i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.')).map((i) => i.address);
// 가상 어댑터가 많아도 실제 인터넷에 쓰는 주소를 고릅니다. (데이터는 보내지 않습니다)
function findIp() {
  return new Promise((done) => {
    const s = dgram.createSocket('udp4');
    const end = (ip) => { try { s.close(); } catch { /* 이미 닫힘 */ } done(ip && ip !== '0.0.0.0' ? ip : allIps()[0] || 'localhost'); };
    s.on('error', () => end());
    s.connect(53, '8.8.8.8', () => end(s.address().address));
  });
}
const joinUrl = () => game.s.settings.joinUrl || `http://${mainIp}:${port}`;

// ---------- 실시간 연결 ----------
const clients = new Set();
const send = (c, event, data) => { c.res.write(`event: ${event}\ndata: ${typeof data === 'string' ? data : JSON.stringify(data)}\n\n`); };
// 화면 파일이 바뀌면 이 값이 달라지고, 열려 있던 화면이 스스로 새로고침합니다.
const stamp = () => Math.max(...fs.readdirSync(PUBLIC).map((f) => fs.statSync(path.join(PUBLIC, f)).mtimeMs));
let build = stamp();
function pub() { const s = game.publicState(); s.settings.joinUrl = joinUrl(); s.build = build; return s; }
// 공통 내용은 한 번만 글자로 바꿔 두고, 사람마다 다른 부분만 뒤에 붙입니다
const withPart = (base, key, part) => `${base.slice(0, -1)},"${key}":${JSON.stringify(part)}}`;
function push(c, base) {
  if (c.role === 'player') {
    const p = game.byToken(c.token);
    if (!p) { send(c, 'gone', {}); c.res.end(); clients.delete(c); return; }
    send(c, 'state', withPart(base, 'me', game.meView(p)));
  } else if (c.role === 'admin') {
    send(c, 'state', withPart(base, 'admin', { ...game.adminView(), urls: allIps().map((ip) => `http://${ip}:${port}`), autoUrl: `http://${mainIp}:${port}` }));
  } else send(c, 'state', base);
}
let pending = null;
// who: 'all' 또는 바뀐 내용을 받을 참가자 id 목록 (진행자와 상황판에는 항상 보냅니다)
function changed(who = 'all') {
  save();
  if (!pending) {
    pending = { all: false, ids: new Set() };
    setTimeout(() => {
      const { all, ids } = pending; pending = null;
      const base = JSON.stringify(pub());
      for (const c of [...clients]) {
        const p = c.role === 'player' && game.byToken(c.token);
        if (!p || all || ids.has(p.id)) push(c, base);
      }
    }, 80);
  }
  if (who === 'all') pending.all = true; else who.forEach((id) => pending.ids.add(id));
}
setInterval(() => { if (game.tickClock()) changed(); }, 200);
setInterval(() => { build = stamp(); for (const c of clients) send(c, 'ping', { build }); }, 8000);

// ---------- 요청 처리 ----------
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const PAGES = { '/': 'index.html', '/admin': 'admin.html', '/board': 'board.html' };
const HEAD = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
const reply = (res, code, body) => { res.writeHead(code, { ...HEAD, 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(body)); };

// 비밀번호와 재접속 코드를 마구 넣어 보는 것을 막습니다.
const misses = new Map();
const blocked = (key) => { const m = misses.get(key); return !!m && m.n >= 8 && Date.now() - m.at < 30000; };
const miss = (key) => { const m = misses.get(key); const fresh = !m || Date.now() - m.at >= 30000; misses.set(key, { n: fresh ? 1 : m.n + 1, at: Date.now() }); };
const samePin = (v) => { const h = (x) => crypto.createHash('sha256').update(String(x)).digest(); return crypto.timingSafeEqual(h(v), h(PIN)); };
const bearer = (req) => (req.headers.authorization || '').replace(/^Bearer /, '');
function checkAdmin(req) {
  const key = 'admin:' + req.socket.remoteAddress;
  if (blocked(key)) throw new GameError('비밀번호를 여러 번 틀렸습니다. 30초 뒤에 다시 시도하세요.');
  if (samePin(bearer(req))) { misses.delete(key); return true; }
  miss(key); return false;
}

function readBody(req) {
  return new Promise((ok, no) => {
    if (!/^application\/json/.test(req.headers['content-type'] || '')) return no(new GameError('잘못된 요청입니다.'));
    const parts = []; let size = 0;
    req.on('data', (d) => { size += d.length; if (size > 20000) { no(new GameError('내용이 너무 깁니다.')); req.destroy(); } else parts.push(d); });
    req.on('error', no);
    req.on('end', () => {
      try {
        const v = JSON.parse(Buffer.concat(parts).toString('utf8'));
        if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error();
        ok(v);
      } catch { no(new GameError('잘못된 요청입니다.')); }
    });
  });
}

const EMOJI = ['🚀', '😱', '👏', '😂', '💸', '🔥'];
const lastReact = new Map();
const playerActions = {
  open: (p, b) => { game.open(p, b); return [p.id]; },
  sell: (p, b) => { game.sell(p, b); return [p.id]; },
  ready: (p, b) => { game.setReady(p, b.on); return [p.id]; },
  guess: (p, b) => { game.setGuess(p, b.asset); return [p.id]; },
  rename: (p, b) => { game.rename(p, b.name); return 'all'; },
  verify: (p, b) => { game.verify(p, b); return [p.id]; },
  buyInfo: (p, b) => { game.buyInfo(p, b); return [p.id]; },
  offer: (p, b) => { game.makeOffer(p, b); return [p.id, b.to]; },
  answer: (p, b) => { const o = game.answerOffer(p, b); return o.status === 'done' ? 'all' : [o.from, o.to]; },
  react: (p, b) => {
    if (!EMOJI.includes(b.emoji) || Date.now() - (lastReact.get(p.id) || 0) < 700) return null;
    lastReact.set(p.id, Date.now());
    for (const c of clients) if (c.role === 'board') send(c, 'react', { emoji: b.emoji, name: p.name });
    return null;
  },
};
const adminActions = {
  settings: (b) => { game.setSettings(b.patch || {}); },
  start: () => { game.start(); },
  openTrading: () => { game.openTrading(); },
  timer: (b) => { game.timer(b); },
  close: () => { game.close(); },
  next: () => { game.next(); },
  sendNews: (b) => { game.sendNews(b); },
  sendRandom: (b) => { game.sendRandom(b); },
  winnerCount: (b) => { game.setWinnerCount(b); return []; },
  recallNews: (b) => { game.recallNews(b); },
  sendCheck: (b) => { game.sendCheck(b); },
  sendHint: (b) => { game.sendHint(b); },
  saveNews: (b) => { game.saveNews(b); },
  setScope: (b) => { game.setScope(b); },
  deleteNews: (b) => { game.deleteNews(b.id); return []; },
  prize: (b) => { game.givePrize(b); },
  rename: (b) => { game.rename(game.player(b.id), b.name); },
  kick: (b) => { game.kick(b.id); },
  board: (b) => { game.setBoard(b); return b.view === 'result' ? 'all' : []; }, // 시상식을 시작하면 휴대폰에도 순위를 보냅니다
  reset: (b) => { resetGame(game, b.keepPlayers); },
  stop: () => { // 답을 보낸 뒤 저장하고 끕니다. 거래 중이면 시계를 멈춰 두어 다시 켰을 때 이어집니다.
    if (game.s.phase === 'trading' && game.s.endsAt) game.timer({ op: 'pause' });
    setTimeout(() => { saveNow(); console.log('  게임을 저장하고 서버를 껐습니다.'); process.exit(0); }, 300);
  },
  hello: () => [], // 이미 켜져 있는지 확인할 때 씁니다
};
const has = (o, k) => typeof k === 'string' && Object.hasOwn(o, k);

async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  if (req.method === 'GET') {
    if (p === '/api/meta') return reply(res, 200, META);
    if (p === '/api/qr.svg') { res.writeHead(200, { ...HEAD, 'Content-Type': 'image/svg+xml' }); return res.end(qr.svg(joinUrl())); }
    if (p === '/api/stream') {
      const role = url.searchParams.get('role');
      const token = bearer(req);
      if (!['player', 'admin', 'board'].includes(role)) return reply(res, 400, { error: '잘못된 요청입니다.' });
      if (role === 'player' && !game.byToken(token)) return reply(res, 401, { error: '다시 접속해 주세요.' });
      if (role === 'admin' && !checkAdmin(req)) return reply(res, 401, { error: '진행자 비밀번호가 맞지 않습니다. 서버를 다시 켜면 번호가 새로 바뀝니다.' });
      res.writeHead(200, { ...HEAD, 'Content-Type': 'text/event-stream; charset=utf-8', 'X-Accel-Buffering': 'no' });
      const c = { res, role, token };
      clients.add(c);
      res.on('close', () => clients.delete(c));
      return push(c, JSON.stringify(pub()));
    }
    const file = path.join(PUBLIC, has(PAGES, p) ? PAGES[p] : path.normalize(decodeURIComponent(p)));
    if (!file.startsWith(PUBLIC + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('없는 페이지입니다.'); }
    res.writeHead(200, { ...HEAD, 'Content-Type': (TYPES[path.extname(file)] || 'application/octet-stream') + '; charset=utf-8' });
    return res.end(fs.readFileSync(file));
  }
  if (req.method !== 'POST') return reply(res, 405, { error: '잘못된 요청입니다.' });
  const b = await readBody(req);
  if (p === '/api/join') {
    const key = 'join:' + String(b.name).trim();
    if (b.code && blocked(key)) throw new GameError('코드를 여러 번 틀렸습니다. 30초 뒤에 다시 시도하세요.');
    let who;
    try { who = game.join(b.name, b.code); } catch (e) { if (b.code) miss(key); throw e; }
    changed();
    return reply(res, 200, { token: who.token });
  }
  if (p === '/api/player') {
    const who = game.byToken(bearer(req));
    if (!who) return reply(res, 401, { error: '다시 접속해 주세요.' });
    if (!has(playerActions, b.action)) throw new GameError('알 수 없는 요청입니다.');
    const ids = playerActions[b.action](who, b);
    if (ids) changed(ids);
    return reply(res, 200, { ok: true });
  }
  if (p === '/api/admin') {
    if (!checkAdmin(req)) return reply(res, 401, { error: '진행자 비밀번호가 맞지 않습니다.' });
    if (!has(adminActions, b.action)) throw new GameError('알 수 없는 요청입니다.');
    changed(adminActions[b.action](b) || 'all');
    return reply(res, 200, { ok: true });
  }
  return reply(res, 404, { error: '없는 주소입니다.' });
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((e) => {
    if (!(e instanceof GameError) && !(e instanceof URIError)) console.error(e);
    if (res.headersSent) return res.end();
    reply(res, 400, { error: e instanceof GameError ? e.message : '요청을 처리하지 못했습니다.' });
  });
});
server.on('error', (e) => {
  if (e.code === 'EADDRINUSE' && !process.env.PORT && port < 3010) { port++; server.listen(port); } else { console.error('서버를 시작하지 못했습니다:', e.message); process.exit(1); }
});
function openPage(url) { if (process.argv.includes('--open') && !process.env.NO_OPEN) spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref(); }
async function showInfo(title, pin) {
  mainIp = await findIp();
  const admin = `http://localhost:${port}/admin`;
  console.log(`
  ${title}

  참가자 접속   ${joinUrl()}
  진행자 화면   ${admin}
  상황판        http://localhost:${port}/board  (다른 컴퓨터에서는 http://${mainIp}:${port}/board)
  진행자 비밀번호   ${pin}  (켤 때마다 바뀝니다)

  끌 때는 게임종료.bat을 실행하세요.
`);
  openPage(admin);
}
server.on('listening', () => {
  fs.writeFileSync(RUNNING, JSON.stringify({ port, pin: PIN }));
  showInfo('주식 게임 서버가 켜졌습니다. 이 창을 닫으면 게임이 멈춥니다.', PIN);
});
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { saveNow(); process.exit(0); });
// 같은 게임을 두 번 켜면 저장 내용이 서로 덮이므로, 이미 켜져 있으면 그 화면을 열고 끝냅니다.
askRunning('hello').then(async (live) => {
  if (!live) return server.listen(port);
  port = live.port;
  await showInfo('게임 서버가 이미 켜져 있습니다. 아래 주소를 그대로 쓰면 됩니다. 이 창은 닫아도 됩니다.', live.pin);
  setTimeout(() => process.exit(2), 500); // 2: 게임시작.bat이 창을 닫지 않고 주소를 계속 보여 줍니다
}).catch((e) => { console.error('서버를 시작하지 못했습니다:', e.message); process.exit(1); });

'use strict';
const crypto = require('node:crypto');
const M = require('./market');

const ASSET = Object.fromEntries(M.ASSETS.map((a) => [a.id, a]));
const LIQUIDATE_AT = 0.2; // 증거금의 20%만 남으면 강제 청산
const BOARD_VIEWS = ['auto', 'market', 'chart', 'rank', 'holdings', 'flow', 'news', 'result', 'stocks', 'crisis', 'crowd', 'recap'];
const TIP = 0.2; // 정보 상점에서 거짓 제보가 나올 확률
const AFTER_VIEWS = ['result', 'stocks', 'crisis', 'crowd', 'recap']; // 게임이 끝난 뒤에만 볼 수 있는 화면
const DEFAULTS = {
  years: 6, perYear: 2, timerSec: 180, startCash: 1_000_000_000, maxPlayers: 40, borrowPct: 1, crisisYearPct: 10, winnerNews: 3, falsePct: 15, // falsePct: 전체 공개 뉴스가 오보일 확률
  leverage: false, capPct: 30, // capPct: 한 종목에 넣을 수 있는 돈 (자산의 %, 100이면 제한 없음)
  rumors: true, topRest: true, advicePct: 1.5, rumorPct: 0.7, checkPct: 2, hintTrade: true, guessPct: 2, flowPct: 8, showRanking: true, holdings: 'closed', joinUrl: '',
};

class GameError extends Error {}
const fail = (m) => { throw new GameError(m); };
const need = (ok, m) => { if (!ok) fail(m); };
const intIn = (v, lo, hi, m) => {
  const n = Number(v);
  if (v === '' || v === null || typeof v === 'boolean' || !Number.isInteger(n) || n < lo || n > hi) fail(m);
  return n;
};
const text = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const tick = (p) => {
  const t = p < 1000 ? 1 : p < 10000 ? 10 : p < 100000 ? 100 : p < 1000000 ? 500 : 1000;
  return Math.max(100, Math.round(p / t) * t);
};

class Game {
  constructor(saved, rng = Math.random) {
    this.rng = rng;
    this.s = saved || this.fresh();
    this.s.settings = { ...DEFAULTS, ...this.s.settings }; // 예전 저장 파일에 없는 설정을 채웁니다
    if (!this.s.crises) { this.s.crises = this.s.crisis ? [this.s.crisis] : []; delete this.s.crisis; }
    if (this.s.phase === 'briefing') this.publish(); // 예전에는 거래를 시작할 때 공개했습니다
  }

  fresh(settings = {}, players = {}) {
    return {
      id: crypto.randomUUID(), phase: 'lobby', round: 0, settings: { ...DEFAULTS, ...settings },
      endsAt: null, remaining: null, seq: 1, used: [], plan: null, crises: [],
      hist: Object.fromEntries(M.ASSETS.map((a) => [a.id, [a.start]])),
      noise: {}, players, news: [], snapshot: {}, offers: [], feed: [], board: { view: 'auto', asset: '', n: 0 },
    };
  }

  get total() { return this.s.settings.years * this.s.settings.perYear; }
  price(id) { const h = this.s.hist[id]; return h[h.length - 1]; }
  label(r = this.s.round) {
    const n = this.s.settings.perYear;
    return `${Math.floor((r - 1) / n) + 1}년차 ${n === 2 ? ['상반기', '하반기'][(r - 1) % 2] : `${((r - 1) % n) + 1}${n === 4 ? '분기' : '회차'}`}`;
  }

  // ---------- 난수 ----------
  gauss() { return Math.sqrt(-2 * Math.log(1 - this.rng())) * Math.cos(2 * Math.PI * this.rng()); }
  pick(list) { return list[Math.floor(this.rng() * list.length)]; }

  // ---------- 참가자 ----------
  join(rawName, code) {
    const name = text(rawName, 12);
    need(name, '닉네임을 입력하세요.');
    const list = Object.values(this.s.players);
    const old = list.find((p) => p.name === name);
    if (old) {
      if (!code) fail('이미 있는 닉네임입니다. 본인이라면 재접속 코드 4자리를 입력하세요.');
      need(String(code) === old.code, '재접속 코드가 맞지 않습니다. 진행자에게 확인하세요.');
      return old;
    }
    need(this.s.phase !== 'finished', '이미 끝난 게임입니다. 다음 게임을 기다려 주세요.');
    need(list.length < this.s.settings.maxPlayers, `정원 ${this.s.settings.maxPlayers}명이 모두 찼습니다.`);
    const cash = this.s.settings.startCash;
    const p = this.blankPlayer({
      id: 'p' + this.s.seq++, token: crypto.randomBytes(18).toString('hex'),
      code: String(crypto.randomInt(1000, 10000)), name,
    }, cash, Math.max(1, this.s.round));
    this.s.players[p.id] = p;
    return p;
  }

  blankPlayer({ id, token, code, name }, cash, points = 1) {
    return {
      id, token, code, name, cash, positions: [], trades: [], ready: false, guess: '', guessHits: 0, hintDeals: 0, bought: 0, ticket: 0, rest: false, debt: 0, debtRound: 0,
      hist: Array(points).fill(cash), shortGain: 0, liquidations: 0,
    };
  }

  rename(p, raw) {
    const name = text(raw, 12);
    need(name, '닉네임을 입력하세요.');
    need(!this.players().some((x) => x !== p && x.name === name), '이미 있는 닉네임입니다.');
    p.name = name;
  }

  log(kind, message) {
    this.s.feed.push({ id: this.s.seq++, round: this.s.round, kind, text: message });
    if (this.s.feed.length > 60) this.s.feed.shift();
  }

  byToken(token) { return Object.values(this.s.players).find((p) => p.token === token); }
  player(id) { return (Object.hasOwn(this.s.players, id) && this.s.players[id]) || fail('참가자를 찾을 수 없습니다.'); }

  posEquity(o, price = this.price(o.asset)) {
    return o.margin + o.dir * o.qty * (price - o.entry) - o.fees;
  }
  invested(p) { return p.positions.reduce((t, o) => t + Math.max(0, this.posEquity(o)), 0); }
  equity(p) { return Math.max(0, Math.round(p.cash - (p.debt || 0) + this.invested(p))); }

  // ---------- 정보값 나중에 내기 ----------
  // 준비 시간에는 주식을 팔 수 없으므로, 현금이 모자란 만큼 달아 두고 들어오는 돈에서 먼저 갚습니다.
  // 자산의 10%, 투자한 돈의 절반까지이고, 지난 라운드에 달아 둔 것이 남아 있으면 더 달 수 없습니다.
  credit(p) {
    const debt = p.debt || 0;
    if (this.s.phase !== 'briefing' || (debt && p.debtRound !== this.s.round)) return 0;
    return Math.max(0, Math.floor(Math.min(this.equity(p) * 0.1, this.invested(p) * 0.5)) - debt);
  }
  pay(p, price) {
    need(p.cash + this.credit(p) >= price, '현금이 부족합니다.');
    const now = Math.min(p.cash, price);
    p.cash -= now;
    if (price > now) { p.debt = (p.debt || 0) + price - now; p.debtRound = this.s.round; }
  }
  earn(p, amount) {
    const back = Math.min(p.debt || 0, amount);
    if (back) p.debt -= back;
    p.cash += amount - back;
  }

  // 한 종목에 더 넣을 수 있는 돈. 값이 올라 한도를 넘은 투자는 그대로 두고, 더 사는 것만 막습니다.
  roomFor(p, asset) {
    const { capPct } = this.s.settings;
    if (capPct >= 100) return Infinity;
    const held = p.positions.filter((o) => o.asset === asset).reduce((t, o) => t + Math.round(Math.max(0, this.posEquity(o))), 0);
    return Math.floor((this.equity(p) * capPct) / 100) - held;
  }

  checkOpen() {
    if (this.s.phase === 'trading' && this.s.endsAt && Date.now() >= this.s.endsAt) this.close();
    need(this.s.phase === 'trading', '지금은 거래 시간이 아닙니다.');
  }

  open(p, { asset, dir, lev, qty }) {
    this.checkOpen();
    const a = Object.hasOwn(ASSET, asset) ? ASSET[asset] : fail('없는 종목입니다.');
    dir = Number(dir); lev = Number(lev);
    need(dir === 1 || dir === -1, '매수 또는 공매도를 선택하세요.');
    need(lev === 1 || lev === 2, '레버리지는 2배까지 쓸 수 있습니다.');
    need(lev === 1 || this.s.settings.leverage, '이번 게임에서는 레버리지를 쓰지 않습니다.');
    need(a.type !== 'fund' || (dir === 1 && lev === 1), '펀드는 1배 매수만 할 수 있습니다.');
    qty = intIn(qty, 1, 1e9, '수량을 1 이상의 정수로 입력하세요.');
    const price = this.price(asset);
    const cost = Math.ceil((qty * price) / lev);
    need(cost <= p.cash, '현금이 부족합니다. 수량을 줄여 주세요.');
    need(cost <= this.roomFor(p, asset), `한 종목에는 자산의 ${this.s.settings.capPct}%까지만 투자할 수 있습니다.`);
    p.cash -= cost;
    let o = p.positions.find((x) => x.asset === asset && x.dir === dir && x.lev === lev);
    if (o) {
      o.entry = (o.entry * o.qty + price * qty) / (o.qty + qty);
      o.qty += qty; o.margin += cost;
    } else {
      o = { id: 'o' + this.s.seq++, asset, dir, lev, qty, entry: price, margin: cost, fees: 0, round: this.s.round };
      p.positions.push(o);
    }
    p.ready = false;
    p.trades.push({ round: this.s.round, type: 'open', asset, dir, lev, qty, price, amount: cost });
  }

  sell(p, { position, qty }) {
    this.checkOpen();
    const o = p.positions.find((x) => x.id === position) || fail('이미 정리한 투자입니다.');
    qty = intIn(qty, 1, o.qty, `1부터 ${o.qty}까지의 수량을 입력하세요.`);
    const f = qty / o.qty;
    const pay = Math.max(0, Math.round(this.posEquity(o) * f));
    const pnl = pay - Math.round(o.margin * f);
    this.earn(p, pay);
    if (o.dir < 0) p.shortGain += pnl;
    p.trades.push({ round: this.s.round, type: 'close', asset: o.asset, dir: o.dir, lev: o.lev, qty, price: this.price(o.asset), amount: pay, pnl });
    if (qty === o.qty) p.positions = p.positions.filter((x) => x !== o);
    else { o.qty -= qty; o.margin *= 1 - f; o.fees *= 1 - f; }
    p.ready = false;
  }

  setReady(p, on) { this.checkOpen(); p.ready = !!on; }

  // ---------- 급등주 맞히기 · 상금 ----------
  setGuess(p, asset) {
    this.checkInGame();
    need(this.s.settings.guessPct > 0, '이번 게임에서는 급등주 맞히기를 하지 않습니다.');
    if (this.s.phase !== 'briefing') this.checkOpen();
    need(asset === '' || (Object.hasOwn(ASSET, asset) && ASSET[asset].type === 'stock'), '주식 종목을 골라 주세요.');
    p.guess = asset;
  }

  givePrize({ to, amount }) {
    this.checkInGame();
    need(Array.isArray(to) && to.length, '받을 사람을 선택하세요.');
    amount = intIn(amount, 1, this.s.settings.startCash, '상금은 1원부터 시작 금액까지 줄 수 있습니다.');
    const list = [...new Set(to)].map((id) => this.player(id));
    for (const p of list) { this.earn(p, amount); this.log('prize', `${p.name}님이 상금을 받았습니다`); }
  }

  // ---------- 힌트 거래 ----------
  levelOf(n, pid) { return Math.max(n.all, n.sent[pid] || 0); }
  offerLimit() { return Math.floor(this.s.settings.startCash / 10); }

  checkHintTrade() {
    need(this.s.settings.hintTrade, '진행자가 힌트 거래를 꺼 두었습니다.');
    if (this.s.phase !== 'briefing') this.checkOpen();
  }
  // 이번 라운드에 owner가 가진 정보이고, receiver가 아직 모르는 정보인지 확인합니다.
  tradable(newsId, owner, receiver) {
    const n = this.s.news.find((x) => x.id === newsId && x.round === this.s.round);
    need(n && this.levelOf(n, owner.id), '이번 라운드에 받은 힌트만 거래할 수 있습니다.');
    need(this.levelOf(n, receiver.id) < this.levelOf(n, owner.id), '상대가 이미 알고 있는 힌트입니다. 다른 힌트를 골라 주세요.');
    return n;
  }

  // giveNews: 내가 줄 힌트, giveCash: 내가 줄 현금, wantNews: 상대 힌트 1건 요청, wantCash: 받을 현금
  makeOffer(p, { to, giveNews, giveCash, wantNews, wantCash, message }) {
    this.checkHintTrade();
    const other = this.player(to);
    need(other !== p, '자신에게는 거래를 요청할 수 없습니다.');
    const limit = this.offerLimit();
    const msg = `금액은 0원부터 ${limit.toLocaleString('ko-KR')}원까지 입력할 수 있습니다.`;
    giveCash = intIn(giveCash || 0, 0, limit, msg);
    wantCash = intIn(wantCash || 0, 0, limit, msg);
    wantNews = !!wantNews; giveNews = giveNews || '';
    need(giveNews || wantNews, '주거나 받을 힌트를 정해 주세요.');
    need(!(giveCash && wantCash), '현금은 한쪽만 낼 수 있습니다.');
    need(giveCash <= p.cash, '현금이 부족합니다.');
    let level = 0;
    if (giveNews) level = this.levelOf(this.tradable(giveNews, p, other), p.id);
    need(this.s.offers.filter((o) => o.from === p.id && o.status === 'wait').length < 5, '답을 기다리는 요청이 5건 있습니다. 하나를 취소한 뒤 보내 주세요.');
    this.s.offers.push({ id: 't' + this.s.seq++, round: this.s.round, from: p.id, to, giveNews, giveCash, wantNews, wantCash, level, message: text(message, 60), status: 'wait' });
  }

  answerOffer(p, { id, op, pick }) {
    const o = this.s.offers.find((x) => x.id === id && (x.from === p.id || x.to === p.id)) || fail('거래 요청을 찾을 수 없습니다.');
    need(o.status === 'wait', '이미 끝난 거래 요청입니다.');
    if (op === 'cancel') { need(o.from === p.id, '보낸 사람만 취소할 수 있습니다.'); o.status = 'cancel'; return o; }
    need(o.to === p.id, '받은 사람만 답할 수 있습니다.');
    if (op === 'reject') { o.status = 'reject'; return o; }
    need(op === 'accept', '수락 또는 거절을 선택하세요.');
    this.checkHintTrade();
    const from = this.player(o.from);
    const give = o.giveNews ? this.tradable(o.giveNews, from, p) : null;
    const back = o.wantNews ? this.tradable(pick, p, from) : null;
    need(from.cash >= o.giveCash, '상대의 현금이 부족해 거래할 수 없습니다.');
    need(p.cash >= o.wantCash, '현금이 부족합니다.');
    from.cash -= o.giveCash; p.cash -= o.wantCash;
    this.earn(from, o.wantCash); this.earn(p, o.giveCash);
    const hand = (n, a, b) => { n.sent[b.id] = this.levelOf(n, a.id); n.via[b.id] = a.name; };
    if (give) hand(give, from, p);
    if (back) hand(back, p, from);
    o.status = 'done'; o.pick = pick || '';
    from.hintDeals++; p.hintDeals++;
    this.log('deal', `${from.name}님과 ${p.name}님이 힌트를 거래했습니다`);
    return o;
  }
  expireOffers() { for (const o of this.s.offers) if (o.status === 'wait') o.status = 'expired'; }

  // ---------- 뉴스 ----------
  effectOn(news, a) {
    if (news.fake) return 0;
    const e = news.effects;
    if (a.type === 'fund') return e[a.id] || 0; // 묶음 펀드는 구성 종목을 통해 움직입니다
    return e[a.id] ?? e['s:' + a.sector] ?? e[a.region] ?? e.all ?? 0;
  }

  makeNews(kind, t, extra = {}) {
    return { id: 'n' + this.s.seq++, round: this.s.round, kind, title: t.title, body: t.body, hint: t.hint || '', effects: t.effects, source: 'news', fake: false, scope: 'winner', all: 0, sent: {}, via: {}, ...extra };
  }

  // 이번 라운드에 아직 나오지 않은 제목부터 고릅니다. 다 썼으면 처음부터 다시 씁니다.
  unused(arr) {
    const s = this.s; const left = arr.filter((t) => !s.used.includes(t.title));
    if (left.length) return left;
    s.used = s.used.filter((x) => !arr.some((t) => t.title === x));
    return arr;
  }
  jitter(e) { return Object.fromEntries(Object.entries(e).map(([k, v]) => [k, Math.round(v * (0.85 + this.rng() * 0.3)) || Math.sign(v)])); }
  // 위기 때는 악재가, 해소 때는 호재가 조금 더 자주 나옵니다
  moodOf(news) { return Math.max(-0.2, Math.min(0.2, news.reduce((t, n) => t + ({ start: -0.15, on: -0.12, end: 0.15 }[n.crisis?.stage] || 0), 0))); }
  // 이번 라운드에 아직 뉴스가 없는 종목의 뉴스를 만듭니다
  stockMaker(mood) {
    const s = this.s; const had = new Set(s.news.filter((n) => n.round === s.round && n.kind === 'stock').map((n) => Object.keys(n.effects)[0]));
    const pool = M.STOCKS.filter((a) => !had.has(a.id));
    return (extra) => {
      const a = pool.splice(Math.floor(this.rng() * pool.length), 1)[0];
      const ratio = this.price(a.id) / a.start;
      const upChance = Math.min(0.85, Math.max(0.15, 0.56 + mood - 0.3 * Math.log(ratio)));
      const up = this.rng() < upChance;
      const [pct, title, body] = this.pick(this.unused(
        M.STOCK_NEWS[a.id].filter((n) => n[0] > 0 === up).map((n) => Object.assign([...n], { title: n[1] }))));
      s.used.push(title);
      const own = this.jitter({ [a.id]: pct });
      // 같은 분야의 다른 회사에도 30%쯤 번집니다
      const peers = M.STOCKS.filter((x) => x.field === a.field && x !== a).map((x) => [x.id, Math.round(own[a.id] * 0.3) || Math.sign(pct)]);
      return this.makeNews('stock', { title, body, effects: { ...own, ...Object.fromEntries(peers) } }, extra);
    };
  }

  prepareRound() {
    const s = this.s;
    const count = s.winnerNext ?? s.settings.winnerNews; s.winnerNext = null;

    // 1) 위기 소식. 없으면 국제·경제·업종 뉴스 1건. 위기의 발생과 해소는 승리자가 먼저 알고, 지속 소식은 모두에게 알립니다.
    const crises = this.crisisNews().map((c) => this.makeNews('macro', { ...c, effects: this.jitter(c.effects) }, { crisis: c.crisis }));
    const macro = [...crises];
    if (!macro.length) { const m = this.pick(this.unused(M.MACRO_NEWS)); s.used.push(m.title); macro.push(this.makeNews('macro', { ...m, effects: this.jitter(m.effects) })); }
    const pub = []; const win = [];
    for (const n of macro) (n.crisis?.stage === 'on' || (!n.crisis && this.rng() < 0.5) || win.length >= count ? pub : win).push(n);

    // 2) 개별 종목 뉴스로 전체 공개 2건과 정해 둔 승리자 전용 건수를 채웁니다
    const stockNews = this.stockMaker(this.moodOf(crises));
    while (pub.length < 2) pub.push(stockNews());
    while (win.length < count) win.push(stockNews());
    for (const n of pub) n.scope = 'public';
    // 전체 공개 뉴스에는 가끔 오보가 섞입니다. 한 라운드에 많아야 한 건이고, 위기 소식과 승리자 전용 뉴스는 언제나 사실입니다.
    for (const n of s.settings.falsePct ? pub : []) if (!n.crisis && !pub.some((x) => x.fake) && this.rng() < s.settings.falsePct / 100) n.fake = true;
    const list = [...win, ...pub];

    // 3) 정보 상점: 조언과 소문. 종류마다 정해진 비율로 틀린 정보가 섞입니다.
    if (s.settings.rumors) {
      for (const source of ['advice', 'rumor']) {
        const { count, wrong } = M.SOURCES[source];
        for (let i = 0; i < count; i++) list.push(stockNews({ source, scope: 'shop', fake: this.rng() < wrong }));
      }
    }
    s.news.push(...list); this.publish();

    const market = { kr: this.gauss() * 0.025, us: this.gauss() * 0.025 };
    const field = Object.fromEntries(M.STOCKS.map((a) => [a.field, 0]));
    for (const k of Object.keys(field)) field[k] = this.gauss();
    s.noise = {};
    for (const a of M.ASSETS) {
      if (a.basket) continue;
      const z = a.field ? 0.8 * field[a.field] + 0.6 * this.gauss() : this.gauss(); // 흔들림의 대부분은 같은 분야와 함께
      const idio = Math.max(-2, Math.min(2, z)) * a.vol;
      s.noise[a.id] = (a.type === 'fund' ? 0.008 : 0.012 + market[a.region]) + idio;
    }
  }

  // ---------- 위기 ----------
  // 10라운드마다 한 번은 반드시 옵니다. 햇수가 길수록 더 자주 옵니다. 한 번 더 올 확률은 햇수 × crisisYearPct이고,
  // 그때 또 한 번 올 확률은 그 절반입니다. (6년이면 두 번 이상 60%, 세 번 18%)
  // 첫 라운드에는 오지 않고, 해소까지 볼 수 있게 끝나기 두 라운드 전까지만 시작합니다.
  planCrises(from) {
    const last = this.total - 2; const lo = Math.min(from + 1, last);
    if (last < from) return [];
    const base = Math.max(1, Math.floor((this.total - from + 1) / 10)); let count = base;
    for (let p = Math.min(1, this.s.settings.years * this.s.settings.crisisYearPct / 100); count < Math.max(base, 3) && this.rng() < p; p /= 2) count++;
    count = Math.min(count, Math.floor((last - lo) / 2) + 1); // 진행 중인 위기와 겹칠 수 있지만 잇따른 두 라운드에 시작하지는 않습니다
    const gap = 2; const room = last - lo - (count - 1) * gap;
    return Array.from({ length: count }, () => Math.floor(this.rng() * (room + 1))).sort((a, b) => a - b).map((v, k) => lo + v + k * gap);
  }

  // 이번 라운드의 위기 소식을 모두 돌려줍니다. 위기마다 따로 진행되므로 여러 위기가 겹칠 수 있습니다.
  crisisNews() {
    const s = this.s; const out = [];
    s.plan ??= this.planCrises(s.round);
    // 진행자가 발생 뉴스를 지웠다면 없던 일로 하고 뒤로 미룹니다
    const gone = s.crises.filter((c) => !s.news.some((n) => n.crisis?.id === c.id && n.crisis.stage === 'start'));
    if (gone.length) {
      s.crises = s.crises.filter((c) => !gone.includes(c));
      const again = [s.round + 1, s.round].find((r) => r + 2 <= this.total);
      if (again && !s.plan.some((r) => r >= s.round)) s.plan.push(again);
    }
    const tell = (it, stage, nth) => {
      const c = M.CRISES.find((x) => x.name === it.name);
      const [title, body] = stage === 'on' ? c.on[Math.min(nth, c.on.length - 1)] : c[stage];
      out.push({ title, body, hint: stage === 'end' ? '터널 끝의 빛이 보입니다' : c.hint, effects: M.crisisEffects(c.effects, stage, nth), crisis: { id: it.id, name: c.name, stage } });
    };
    for (const it of [...s.crises]) {
      const nth = it.done++;
      if (nth < it.length) tell(it, 'on', nth);
      else { tell(it, 'end', nth); s.crises = s.crises.filter((x) => x !== it); }
    }
    if (s.plan.includes(s.round)) {
      const fresh = M.CRISES.filter((c) => !s.used.includes(c.name));
      const c = this.pick(fresh.length ? fresh : M.CRISES);
      s.used.push(c.name);
      // 지속 기간은 1~4라운드 중에서 뽑고, 해소 소식이 게임 안에 들어가게 합니다.
      // 해소와 다음 위기의 발생이 같은 라운드에 만나면 위기인데 주가가 오르므로 그런 기간은 뺍니다.
      const spans = [1, 2, 3, 4].filter((n) => n <= Math.max(1, this.total - s.round - 1)); const clear = spans.filter((n) => !s.plan.includes(s.round + n + 1));
      const it = { id: 'c' + s.seq++, name: c.name, done: 0, length: this.pick(clear.length ? clear : spans) };
      s.crises.push(it); tell(it, 'start', 0);
    }
    return out;
  }

  // 이미 보도된 위기 소식만으로 현재 상태를 알려 줍니다. 진행 중인 위기가 여럿이면 모두 돌려줍니다.
  crisisStatus() {
    const s = this.s; const latest = {}; const from = {};
    if (s.phase === 'finished') return [];
    for (const n of s.news) if (n.crisis && this.revealed(n)) { latest[n.crisis.id] = n; from[n.crisis.id] ??= n.round; }
    return Object.entries(latest).filter(([, n]) => n.crisis.stage !== 'end' || n.round === s.round - 1)
      .map(([id, n]) => ({ name: n.crisis.name, over: n.crisis.stage === 'end', title: n.title, rounds: s.round - from[id] }));
  }

  // ---------- 매매 추세 ----------
  // 이번 라운드에 산 금액에서 판 금액을 뺀 값을 사람마다 셉니다. 한 사람의 몫은 자기 자산의 10%에서 멈추므로
  // 큰손 한 명보다 여러 사람이 같은 방향으로 움직일 때 가격이 크게 변합니다. 되돌린 거래는 0이 됩니다.
  tradeFlow(round = this.s.round, past = false) {
    const max = this.s.settings.flowPct; const out = {}; const votes = {};
    const ps = this.players();
    for (const p of ps) {
      const net = {};
      for (const t of p.trades) {
        if (t.round !== round || t.type === 'liquidated') continue;
        net[t.asset] = (net[t.asset] || 0) + (t.type === 'open' ? 1 : -1) * t.dir * t.qty * t.price;
      }
      const spread = {};
      for (const [id, v] of Object.entries(net)) {
        if (!v) continue;
        out[id] ??= { buy: 0, sell: 0, pct: 0 };
        out[id][v > 0 ? 'buy' : 'sell']++;
        const parts = ASSET[id].basket || [id]; // 묶음 펀드는 담긴 종목에 나눠 반영합니다
        for (const x of parts) spread[x] = (spread[x] || 0) + v / parts.length;
      }
      const base = Math.max(1, past ? p.hist[round - 1] || 0 : this.equity(p)) * 0.1;
      for (const [id, v] of Object.entries(spread)) votes[id] = (votes[id] || 0) + Math.max(-1, Math.min(1, v / base));
    }
    for (const [id, v] of Object.entries(votes)) {
      out[id] ??= { buy: 0, sell: 0, pct: 0 };
      out[id].pct = max * Math.tanh((1.5 * v) / Math.max(5, ps.length));
    }
    return out;
  }

  // 거래 중에는 지난 라운드 것만 보여 줍니다. 누가 샀는지는 알리지 않습니다.
  flowView() {
    const s = this.s;
    if (!s.settings.flowPct) return null;
    if (s.phase !== 'closed') return s.flow || null;
    return { round: s.round, items: this.flowItems(this.tradeFlow()) };
  }
  flowItems(flow) {
    return Object.entries(flow).filter(([id, f]) => !ASSET[id].basket && f.buy + f.sell)
      .map(([asset, f]) => ({ asset, buy: f.buy, sell: f.sell, pct: Math.round(f.pct * 10) / 10 })).sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct));
  }

  nextPrices() {
    const flow = this.tradeFlow();
    const now = this.s.news.filter((n) => n.round === this.s.round);
    const out = {};
    for (const a of M.ASSETS) {
      if (a.basket) continue;
      let lr = this.s.noise[a.id] || 0;
      for (const n of now) lr += Math.log(1 + Math.max(-90, this.effectOn(n, a)) / 100);
      lr += Math.log(1 + (flow[a.id]?.pct || 0) / 100);
      out[a.id] = tick(this.price(a.id) * Math.min(1.9, Math.max(0.4, Math.exp(lr))));
    }
    for (const a of M.ASSETS) {
      if (!a.basket) continue;
      const avg = a.basket.reduce((t, id) => t + out[id] / this.price(id), 0) / a.basket.length;
      out[a.id] = tick(this.price(a.id) * avg);
    }
    return out;
  }

  cleanEffects(raw) {
    need(raw && typeof raw === 'object' && !Array.isArray(raw), '뉴스 영향을 확인하세요.');
    const ok = new Set(['all', 'kr', 'us', ...M.SECTORS.map((x) => 's:' + x), ...M.ASSETS.filter((a) => !a.basket).map((a) => a.id)]);
    const out = {};
    for (const [k, v] of Object.entries(raw)) {
      need(ok.has(k), '영향을 줄 수 없는 대상입니다.');
      out[k] = intIn(v, -60, 90, '변동률은 -60부터 90 사이의 정수로 입력하세요.');
    }
    return out;
  }

  currentNews(id) {
    const n = this.s.news.find((x) => x.id === id) || fail('뉴스를 찾을 수 없습니다.');
    need(n.round === this.s.round && this.s.phase !== 'finished', '이미 공개된 뉴스는 바꿀 수 없습니다.');
    return n;
  }
  checkInGame() { need(!['lobby', 'finished'].includes(this.s.phase), '게임이 진행 중일 때만 할 수 있습니다.'); }

  saveNews({ id, title, body, effects, fake, scope, source }) {
    this.checkInGame();
    source = source || (fake ? 'rumor' : 'news');
    need(Object.hasOwn(M.SOURCES, source), '소식통을 선택하세요.');
    scope = scope || (source === 'news' ? 'winner' : 'shop');
    need(['public', 'winner', 'shop'].includes(scope), '공개 범위를 선택하세요.');
    need(!fake || scope !== 'winner', '승리자 전용 뉴스는 언제나 사실이어야 합니다. 틀린 정보는 전체 공개 뉴스나 정보 상점에 넣어 주세요.');
    need((scope === 'shop') === (source !== 'news'), '투자자의 조언과 주변 소문은 정보 상점에서만 다룹니다.');
    const data = { title: text(title, 80), body: text(body, 300), effects: this.cleanEffects(effects), fake: !!fake, source, scope };
    need(data.title, '뉴스 제목을 입력하세요.');
    need(data.fake || Object.values(data.effects).some(Boolean), '영향을 줄 대상과 변동률을 하나 이상 입력하세요.');
    if (id) {
      const n = this.currentNews(id);
      need(!n.all && !Object.keys(n.sent).length && !this.checkOf(id), '이미 보낸 뉴스는 수정할 수 없습니다.');
      Object.assign(n, data);
    } else this.s.news.push(this.makeNews('custom', data, { fake: data.fake, source, scope: data.scope }));
    this.publish();
  }

  // 전체 공개 뉴스는 라운드가 시작되자마자 모두에게 보입니다.
  publish() {
    for (const n of this.s.news) if (n.round === this.s.round && n.scope === 'public') n.all = Math.max(n.all, 2);
  }

  setScope({ id, scope }) {
    this.checkInGame();
    const n = this.currentNews(id);
    need(['public', 'winner'].includes(scope) && n.kind !== 'hint', '공개 범위를 선택하세요.');
    need(n.scope !== 'shop' && !n.fake, '정보 상점의 정보는 공개 범위를 바꿀 수 없습니다.');
    need(scope === 'public' || !n.all, '이미 모두에게 공개한 뉴스입니다.');
    n.scope = scope; this.publish();
  }

  deleteNews(id) {
    const n = this.currentNews(id);
    need(!n.all && !Object.keys(n.sent).length && !this.checkOf(id), '이미 보낸 뉴스는 지울 수 없습니다.');
    this.s.news = this.s.news.filter((x) => x !== n);
  }

  sourceOf(n) { return n.source || (n.fake ? 'rumor' : 'news'); } // 예전 저장 파일에는 소식통이 없습니다
  // level 1: 힌트 한 줄, 2: 전체 내용, 3: 전체 내용과 오를지 내릴지
  sendNews({ id, to, level }) {
    this.checkInGame();
    const n = this.currentNews(id);
    level = intIn(level, 1, 3, '정보 수준을 선택하세요.');
    need(n.scope !== 'shop' && !n.fake, '정보 상점의 정보는 참가자가 직접 사야 합니다.');
    if (to === 'all') { n.scope = 'public'; n.all = Math.max(n.all, level); return; }
    need(Array.isArray(to) && to.length, '받을 사람을 선택하세요.');
    to.forEach((pid) => this.player(pid));
    for (const pid of to) n.sent[pid] = Math.max(n.sent[pid] || 0, level);
    this.logSent(to);
  }

  // 고른 사람마다 아직 받지 않은 승리자 전용 뉴스를 하나씩 따로 뽑아 보냅니다
  sendRandom({ to, level }) {
    this.checkInGame();
    level = intIn(level, 1, 3, '정보 수준을 선택하세요.');
    need(Array.isArray(to) && to.length, '받을 사람을 선택하세요.');
    const picks = [...new Set(to)].map((id) => { const p = this.player(id); return [p, this.winnerList().filter((n) => !n.sent[p.id])]; });
    const none = picks.filter(([, l]) => !l.length).map(([p]) => p.name);
    need(!none.length, `${none.slice(0, 3).join(', ')}님에게 보낼 승리자 전용 뉴스가 남아 있지 않습니다. 뉴스 건수를 늘려 주세요.`);
    for (const [p, l] of picks) this.pick(l).sent[p.id] = level;
    this.logSent(picks.map(([p]) => p.id));
  }

  // ---------- 승리자 전용 뉴스 건수 ----------
  winnerList() { return this.s.news.filter((n) => n.round === this.s.round && n.scope === 'winner' && !n.fake && !['hint', 'check'].includes(n.kind)); }
  // 거래 준비 중에는 이번 라운드의 건수를 바로 바꾸고, 그 뒤에는 다음 라운드에 만들 건수를 정합니다
  setWinnerCount({ count }) {
    this.checkInGame(); const s = this.s;
    count = intIn(count, 0, 10, '승리자 전용 뉴스는 0건부터 10건까지 정할 수 있습니다.');
    if (s.phase !== 'briefing') { need(s.round < this.total, '마지막 라운드입니다.'); s.winnerNext = count; return; }
    const now = this.winnerList(); const extra = now.length - count;
    if (extra > 0) {
      const spare = now.filter((n) => n.kind !== 'custom' && !n.crisis && !Object.keys(n.sent).length).sort((a, b) => (a.kind === 'macro') - (b.kind === 'macro') || now.indexOf(b) - now.indexOf(a));
      need(spare.length >= extra, '이미 보낸 뉴스, 위기 소식, 직접 쓴 뉴스는 건수를 줄여도 빼지 않습니다. 더 줄일 뉴스가 없습니다.');
      const drop = new Set(spare.slice(0, extra)); s.news = s.news.filter((n) => !drop.has(n));
    } else {
      const make = this.stockMaker(this.moodOf(s.news.filter((n) => n.round === s.round)));
      for (let i = extra; i < 0; i++) s.news.push(make());
    }
  }

  // 잘못 보낸 정보를 거둬들입니다. 거래가 시작되면 이미 그 정보로 투자했을 수 있어 취소할 수 없습니다.
  recallNews({ id, from }) {
    need(this.s.phase === 'briefing', '보낸 정보는 거래를 시작하기 전에만 취소할 수 있습니다.');
    const n = this.currentNews(id); const p = this.player(from);
    need(n.scope !== 'shop' && n.sent[p.id], '보낸 정보를 찾을 수 없습니다.');
    need(!n.via[p.id], '거래로 받은 정보는 취소할 수 없습니다.');
    need(!this.s.offers.some((o) => o.status === 'done' && ((o.from === p.id && o.giveNews === id) || (o.to === p.id && o.pick === id))), '이미 다른 참가자와 거래한 정보라 취소할 수 없습니다.');
    for (const o of this.s.offers) if (o.status === 'wait' && o.from === p.id && o.giveNews === id) o.status = 'cancel';
    delete n.sent[p.id];
    if (['hint', 'check'].includes(n.kind) && !n.all && !Object.keys(n.sent).length) this.s.news = this.s.news.filter((x) => x !== n);
  }

  // ---------- 정보 상점 ----------
  // 정보값은 지난 라운드를 마친 때의 자기 자산에 비례합니다. 라운드 안에서는 바뀌지 않고, 앞 두 자리만 남깁니다.
  infoPrice(source, p) {
    const v = p.hist.at(-1) * this.s.settings[source + 'Pct'] / 100;
    const unit = 10 ** Math.max(0, Math.floor(Math.log10(Math.max(1, v))) - 1);
    return Math.round(v / unit) * unit;
  }
  resting(p) { return !!(this.s.settings.topRest && p.rest); }
  // 아직 모르는 정보 가운데 하나가 무작위로 나옵니다. 모두에게 틀렸다고 알린 정보는 팔지 않습니다.
  stock(p, source) { return this.s.news.filter((n) => n.round === this.s.round && n.scope === 'shop' && n.source === source && !this.levelOf(n, p.id) && !this.checkOf(n.id)?.all); }
  shopOf(p) {
    if (!this.s.settings.rumors) return null;
    return Object.fromEntries(['advice', 'rumor'].map((k) => [k, { price: this.infoPrice(k, p), left: this.stock(p, k).length }]));
  }
  // 다른 참가자가 가진 거짓 정보와 오보 가운데 이 사람이 아직 거짓인 줄 모르는 것
  tipsFor(p) { return this.s.news.filter((n) => n.round === this.s.round && n.fake && !this.truthKnown(n, p) && (n.scope === 'public' || Object.keys(n.sent).some((id) => id !== p.id))); }
  buyInfo(p, { source }) {
    need(this.s.settings.rumors, '이번 게임에서는 정보 상점을 열지 않습니다.');
    if (this.s.phase !== 'briefing') this.checkOpen();
    need(source === 'advice' || source === 'rumor', '살 정보를 선택하세요.');
    need(!this.resting(p), '돈이 많다고 소문나서 경쟁자들이 정보를 팔지 않습니다. 이번 라운드에는 정보 상점을 쓸 수 없습니다.');
    const list = this.stock(p, source);
    need(list.length, '이번 라운드에는 더 살 정보가 없습니다.');
    const free = !!p.ticket; const price = free ? 0 : this.infoPrice(source, p);
    this.pay(p, price);
    p.bought = (p.bought || 0) + 1;
    // 가끔은 정보 대신 '다른 사람이 산 정보가 거짓'이라는 제보가 나옵니다. 누가 샀는지는 알려 주지 않고, 다른 정보처럼 거래할 수 있습니다.
    const tips = free ? [] : this.tipsFor(p);
    if (tips.length && this.rng() < TIP) { const c = this.checkNews(this.pick(tips)); c.sent[p.id] = 2; (c.paid ??= {})[p.id] = price; return c; }
    const n = this.pick(list);
    n.sent[p.id] = 3; (n.paid ??= {})[p.id] = price;
    if (free) { p.ticket = 0; (n.verified ??= {})[p.id] = true; } // 무료 정보권에는 사실 확인이 함께 들어 있습니다
    return n;
  }

  // 산 정보(거래로 받은 것 포함)가 사실인지 확인합니다. 결과는 확인한 사람만 압니다.
  truthKnown(n, p) { const c = this.checkOf(n.id); return !!n.verified?.[p.id] || !!(c && this.levelOf(c, p.id)); }
  // 상점 정보와, 오보가 섞이는 게임의 전체 공개 뉴스를 확인할 수 있습니다. 위기 소식은 언제나 사실이라 뺍니다.
  doubtful(n) { return n.scope === 'shop' || (n.scope === 'public' && this.s.settings.rumors && this.s.settings.falsePct > 0 && !n.crisis); }
  canVerify(n, p) { return !this.resting(p) && this.doubtful(n) && !this.revealed(n) && !!this.levelOf(n, p.id) && !this.truthKnown(n, p) && ['briefing', 'trading'].includes(this.s.phase); }
  verify(p, { id }) {
    if (this.s.phase !== 'briefing') this.checkOpen();
    const n = this.s.news.find((x) => x.id === id && x.round === this.s.round);
    need(n && this.levelOf(n, p.id) && this.doubtful(n), '이번 라운드의 전체 공개 뉴스와 상점 정보만 확인할 수 있습니다.');
    need(!this.truthKnown(n, p), '이미 확인한 정보입니다.');
    need(!this.resting(p), '돈이 많다고 소문나서 경쟁자들이 정보를 팔지 않습니다. 이번 라운드에는 정보 상점을 쓸 수 없습니다.');
    this.pay(p, this.infoPrice('check', p));
    (n.verified ??= {})[p.id] = true;
  }
  // 이전 라운드 하위권에게 무료 정보권(정보 한 건과 사실 확인)을 한 장씩 줍니다. 20명부터 3명, 그보다 적으면 1명이고 동점이면 함께 받습니다.
  giveTickets() {
    const rank = this.ranking();
    const line = rank.at(rank.length >= 20 ? -3 : -1)?.equity;
    for (const r of rank) this.s.players[r.id].ticket = this.s.settings.rumors && r.rank > 1 && r.equity <= line ? 1 : 0; // 안 쓴 정보권은 사라집니다
  }

  // 이전 라운드 상위권은 정보 상점을 한 라운드 쉽니다. 인원 기준은 무료 정보권과 같고, 모두 같으면 아무도 쉬지 않습니다.
  restTop() {
    const rank = this.ranking(); const line = rank.at(rank.length >= 20 ? 2 : 0)?.equity; const last = rank.at(-1)?.equity;
    for (const r of rank) this.s.players[r.id].rest = this.s.settings.rumors && r.equity >= line && r.equity > last;
  }

  // 틀린 정보라는 사실을 알립니다. 틀린 정보 하나에 '사실 확인' 하나를 만들어 받을 사람을 늘려 갑니다.
  checkOf(id) { return this.s.news.find((x) => x.kind === 'check' && x.of === id); }
  checkText(n) { return { title: `“${n.title}” 소식은 사실이 아닙니다`, body: '확인해 보니 틀린 정보입니다. 이 소식으로는 가격이 움직이지 않습니다.' }; }
  sendCheck({ id, to }) {
    this.checkInGame();
    const n = this.currentNews(id);
    need(n.fake, '틀린 정보에만 사실 확인을 보낼 수 있습니다.');
    if (to !== 'all') {
      need(Array.isArray(to) && to.length, '받을 사람을 선택하세요.');
      to.forEach((pid) => this.player(pid));
    }
    this.sendNews({ id: this.checkNews(n).id, to, level: 2 });
  }
  checkNews(n) {
    let c = this.checkOf(n.id);
    if (!c) { c = this.makeNews('check', { ...this.checkText(n), effects: {} }, { of: n.id }); this.s.news.push(c); }
    return c;
  }

  offerSource(o) { const n = o.giveNews && this.s.news.find((x) => x.id === o.giveNews); return n ? (['hint', 'check'].includes(n.kind) ? n.kind : this.sourceOf(n)) : ''; }

  logSent(to) {
    const names = to.map((id) => this.player(id).name);
    this.log('hint', `${names.slice(0, 3).join(', ')}님${names.length > 3 ? ` 외 ${names.length - 3}명` : ''}이 비밀 정보를 받았습니다`);
  }

  sendHint({ message, to }) {
    this.checkInGame();
    const title = text(message, 200);
    need(title, '보낼 내용을 입력하세요.');
    if (to !== 'all') {
      need(Array.isArray(to) && to.length, '받을 사람을 선택하세요.');
      to.forEach((pid) => this.player(pid));
    }
    this.s.news.push(this.makeNews('hint', { title, body: '', effects: {} }, { all: to === 'all' ? 2 : 0, sent: to === 'all' ? {} : Object.fromEntries(to.map((x) => [x, 2])) }));
    if (to !== 'all') this.logSent(to);
  }

  hintText(n) {
    if (n.hint) return n.hint;
    const secs = [...new Set(Object.keys(n.effects).map((k) => (Object.hasOwn(ASSET, k) ? ASSET[k].sector : k.startsWith('s:') ? k.slice(2) : k === 'kr' ? '국내 증시' : k === 'us' ? '미국 증시' : '증시 전체')))];
    return `${secs.slice(0, 2).join(', ')} 쪽에서 큰 움직임이 예상됩니다`;
  }

  // 공개 전에는 정확한 변동률을 보내지 않습니다. 소식통이나 진위와 상관없이 방향과 크기(크게 2, 조금 1)만 같은 양식으로 알려 줍니다.
  moves(n) { return Object.fromEntries(Object.entries(n.effects).map(([k, v]) => [k, Math.sign(v) * (Math.abs(v) >= 10 ? 2 : 1)])); }
  newsView(n, level, open = false) {
    if (n.kind === 'hint') return { id: n.id, round: n.round, kind: 'hint', title: n.title, body: '' };
    const v = { id: n.id, round: n.round, kind: n.kind, source: this.sourceOf(n), level, title: level === 1 ? this.hintText(n) : n.title, body: level === 1 ? '' : n.body };
    if (level === 1) v.kind = 'hint';
    if (level >= 2 && n.crisis) v.crisis = n.crisis.stage;
    if (level >= 3 && n.kind !== 'check') { if (open) v.effects = n.effects; else v.moves = this.moves(n); }
    return v;
  }
  revealed(n) { return n.round < this.s.round || this.s.phase === 'finished'; }

  // ---------- 진행 ----------
  setSettings(patch) {
    const st = { ...this.s.settings };
    const lobby = this.s.phase === 'lobby';
    const rules = {
      years: () => intIn(patch.years, 1, 10, '기간은 1년에서 10년까지 정할 수 있습니다.'),
      perYear: () => { const n = Number(patch.perYear); need([2, 3, 4].includes(n), '1년은 2라운드에서 4라운드까지 정할 수 있습니다.'); return n; },
      startCash: () => intIn(patch.startCash, 1_000_000, 1e12, '시작 금액은 100만 원부터 1조 원까지 정할 수 있습니다.'),
      borrowPct: () => { const n = Number(patch.borrowPct); need(Number.isFinite(n) && n >= 0 && n <= 10, '이자는 0%부터 10%까지 정할 수 있습니다.'); return n; },
      crisisYearPct: () => intIn(patch.crisisYearPct, 0, 100, '1년마다 더해지는 위기 확률은 0%부터 100%까지 정할 수 있습니다.'),
      winnerNews: () => intIn(patch.winnerNews, 0, 10, '승리자 전용 뉴스는 0건부터 10건까지 정할 수 있습니다.'),
      falsePct: () => { const n = Number(patch.falsePct); need(Number.isFinite(n) && n >= 0 && n <= 50, '오보 확률은 0%부터 50%까지 정할 수 있습니다.'); return n; },
      maxPlayers: () => intIn(patch.maxPlayers, 1, 100, '정원은 1명부터 100명까지 정할 수 있습니다.'),
      timerSec: () => intIn(patch.timerSec, 10, 3600, '거래 시간은 10초부터 60분까지 정할 수 있습니다.'),
      leverage: () => !!patch.leverage,
      capPct: () => intIn(patch.capPct, 10, 100, '한 종목 투자 한도는 10%부터 100%까지 정할 수 있습니다.'),
      rumors: () => !!patch.rumors,
      topRest: () => !!patch.topRest,
      hintTrade: () => !!patch.hintTrade,
      guessPct: () => { const n = Number(patch.guessPct); need(Number.isFinite(n) && n >= 0 && n <= 20, '적중 상금은 시작 금액의 0%부터 20%까지 정할 수 있습니다.'); return n; },
      ...Object.fromEntries(['advicePct', 'rumorPct', 'checkPct'].map((k) => [k, () => { const n = Number(patch[k]); need(Number.isFinite(n) && n >= 0 && n <= 20, '정보 가격은 자산의 0%부터 20%까지 정할 수 있습니다.'); return n; }])),
      flowPct: () => intIn(patch.flowPct, 0, 20, '매매 추세의 영향은 0%부터 20%까지 정할 수 있습니다.'),
      showRanking: () => !!patch.showRanking,
      holdings: () => { need(['live', 'closed', 'off'].includes(patch.holdings), '공개 방식을 선택하세요.'); return patch.holdings; },
      joinUrl: () => {
        const u = String(patch.joinUrl ?? '').trim();
        need(!u || (/^https?:\/\/[^\s"'<>]+$/.test(u) && Buffer.byteLength(u) <= 100), 'http:// 또는 https://로 시작하는 100자 이하 주소를 입력하세요.');
        return u;
      },
    };
    for (const k of Object.keys(patch)) {
      if (!Object.hasOwn(rules, k)) continue;
      const v = rules[k]();
      need(lobby || !['years', 'perYear', 'startCash', 'borrowPct', 'crisisYearPct'].includes(k) || v === st[k], '게임을 시작한 뒤에는 바꿀 수 없는 설정입니다.');
      st[k] = v;
    }
    if (lobby && st.startCash !== this.s.settings.startCash) {
      for (const p of this.players()) { p.cash = st.startCash; p.hist = [st.startCash]; }
    }
    this.s.settings = st;
  }

  start() {
    need(this.s.phase === 'lobby', '이미 시작한 게임입니다.');
    need(this.players().length, '참가자가 한 명 이상 있어야 시작할 수 있습니다.');
    this.s.phase = 'briefing'; this.s.round = 1;
    this.prepareRound();
  }

  openTrading() {
    need(this.s.phase === 'briefing', '지금은 거래를 시작할 수 없습니다.');
    this.s.phase = 'trading';
    this.s.endsAt = Date.now() + this.s.settings.timerSec * 1000; this.s.remaining = null;
    for (const p of this.players()) p.ready = false;
  }

  timer({ op, sec }) {
    need(this.s.phase === 'trading', '거래 시간에만 타이머를 바꿀 수 있습니다.');
    const s = this.s;
    if (op === 'pause') { need(s.endsAt, '이미 멈춰 있습니다.'); s.remaining = Math.max(0, s.endsAt - Date.now()); s.endsAt = null; return; }
    if (op === 'resume') { need(!s.endsAt, '이미 흐르고 있습니다.'); s.endsAt = Date.now() + s.remaining; s.remaining = null; return; }
    sec = intIn(sec, -3600, 3600, '시간을 초 단위로 입력하세요.');
    const left = s.endsAt ? s.endsAt - Date.now() : s.remaining;
    need(op === 'add' || op === 'set', '알 수 없는 타이머 명령입니다.');
    const next = Math.min(3600_000, op === 'set' ? sec * 1000 : left + sec * 1000);
    if (next <= 0) return this.close();
    if (s.endsAt) s.endsAt = Date.now() + next; else s.remaining = next;
  }

  close() {
    need(this.s.phase === 'trading', '거래 시간이 아닙니다.');
    this.s.phase = 'closed'; this.s.endsAt = null; this.s.remaining = null;
    this.expireOffers();
    this.takeSnapshot();
  }
  tickClock() {
    if (this.s.phase === 'trading' && this.s.endsAt && Date.now() >= this.s.endsAt) { this.close(); return true; }
    return false;
  }

  next() {
    need(this.s.phase === 'closed', '거래를 마감한 뒤에 다음 라운드로 넘길 수 있습니다.');
    const s = this.s;
    const prices = this.nextPrices();
    s.flow = { round: s.round, items: this.flowItems(this.tradeFlow()) };
    (s.flows ??= {})[s.round] = s.flow.items; // 게임이 끝난 뒤 돌아보기에 씁니다
    const leader = this.ranking()[0]?.id;
    const top3 = M.STOCKS.map((a) => [a.id, prices[a.id] / this.price(a.id)]).sort((a, b) => b[1] - a[1]).slice(0, 3).map((x) => x[0]);
    const bonus = Math.round(s.settings.startCash * s.settings.guessPct / 100);
    s.lastGuess = { round: s.round, top3, bonus, winners: [] };
    for (const p of this.players()) {
      if (bonus && top3.includes(p.guess)) { this.earn(p, bonus); p.guessHits++; s.lastGuess.winners.push(p.id); }
      p.guess = '';
      for (const o of p.positions) {
        const notional = o.qty * this.price(o.asset);
        const borrowed = o.dir > 0 ? notional * (o.lev - 1) / o.lev : notional;
        o.fees += borrowed * s.settings.borrowPct / 100;
      }
    }
    for (const [id, v] of Object.entries(prices)) s.hist[id].push(v);
    for (const p of this.players()) {
      p.positions = p.positions.filter((o) => {
        const eq = this.posEquity(o);
        if ((o.dir > 0 && o.lev === 1) || eq > o.margin * LIQUIDATE_AT) return true;
        const pay = Math.max(0, Math.round(eq));
        const pnl = pay - Math.round(o.margin);
        this.earn(p, pay); p.liquidations++;
        if (o.dir < 0) p.shortGain += pnl;
        p.trades.push({ round: s.round, type: 'liquidated', asset: o.asset, dir: o.dir, lev: o.lev, qty: o.qty, price: this.price(o.asset), amount: pay, pnl });
        this.log('liquidated', `${p.name}님의 ${ASSET[o.asset].name} ${o.dir > 0 ? '레버리지' : '공매도'} 투자가 강제 청산됐습니다`);
        return false;
      });
      p.hist.push(this.equity(p));
      p.ready = false;
    }
    const first = this.ranking()[0];
    if (first && first.id !== leader && s.round < this.total) this.log('leader', `${first.name}님이 새로운 1위에 올랐습니다`);
    for (const n of s.news) if (n.round === s.round && n.crisis) this.log('crisis', `속보: ${n.title}`);
    for (const n of s.news) if (n.round === s.round && n.fake && n.scope === 'public') this.log('correct', `정정 보도: “${n.title}” 보도는 사실이 아니었습니다`);
    this.takeSnapshot();
    if (s.round >= this.total) { s.phase = 'finished'; s.board = { view: 'stocks', asset: '', n: s.board.n + 1 }; return; }
    this.giveTickets(); this.restTop();
    s.round++; s.phase = 'briefing';
    this.prepareRound();
  }

  setBoard({ view, asset }) {
    need(BOARD_VIEWS.includes(view), '없는 화면입니다.');
    need(!AFTER_VIEWS.includes(view) || this.s.phase === 'finished', '결과는 게임이 끝난 뒤에 볼 수 있습니다.');
    need(!asset || Object.hasOwn(ASSET, asset), '없는 종목입니다.');
    need(view !== 'rank' || this.s.phase !== 'finished' || this.s.awardedAt, '최종 순위는 시상식을 시작한 뒤에 볼 수 있습니다.');
    if (view === 'result') this.s.awardedAt ||= Date.now(); // 이때부터 순위가 공개됩니다
    this.s.board = { view, asset: asset || '', n: this.s.board.n + 1 };
  }

  kick(id) {
    const p = this.player(id);
    delete this.s.players[p.id]; delete this.s.snapshot[p.id];
    for (const n of this.s.news) { delete n.sent[p.id]; delete n.via[p.id]; if (n.paid) delete n.paid[p.id]; if (n.verified) delete n.verified[p.id]; }
    this.s.offers = this.s.offers.filter((o) => o.from !== p.id && o.to !== p.id);
  }

  reset(keepPlayers) {
    const old = this.s;
    const keep = {};
    if (keepPlayers) for (const p of this.players()) keep[p.id] = this.blankPlayer(p, old.settings.startCash);
    this.s = this.fresh(old.settings, keep);
    this.s.seq = old.seq;
  }

  // ---------- 화면용 데이터 ----------
  players() { return Object.values(this.s.players); }

  holdingsOf(p) {
    return {
      cash: p.cash,
      items: p.positions.map((o) => ({ asset: o.asset, dir: o.dir, lev: o.lev, value: Math.max(0, Math.round(this.posEquity(o))) })).sort((a, b) => b.value - a.value),
    };
  }
  takeSnapshot() { this.s.snapshot = Object.fromEntries(this.players().map((p) => [p.id, this.holdingsOf(p)])); }

  ranking() {
    const n = (p, i) => p.hist[Math.max(0, i)];
    const last = (p) => p.hist.length - 1;
    const prev = this.players().map((p) => [p.id, n(p, last(p) - 1)]).sort((a, b) => b[1] - a[1]).map((x) => x[0]);
    const rows = this.players().map((p) => {
      const equity = this.equity(p);
      return { id: p.id, name: p.name, equity, ret: equity / p.hist[0] - 1, hist: p.hist, roundRet: p.hist[last(p)] / (n(p, last(p) - 1) || 1) - 1 };
    }).sort((a, b) => b.equity - a.equity);
    rows.forEach((r, i) => {
      r.rank = i && rows[i - 1].equity === r.equity ? rows[i - 1].rank : i + 1;
      r.move = this.s.round > 2 ? prev.indexOf(r.id) - i : 0;
    });
    return rows;
  }

  awards() {
    const ps = this.players();
    if (!ps.length) return [];
    const name = (id) => ASSET[id].name;
    const out = [];
    const best = (score, make, min = -Infinity) => {
      const top = ps.map((p) => [p, score(p)]).sort((a, b) => b[1] - a[1])[0];
      if (top && top[1] > min) out.push({ player: top[0].name, ...make(top[0], top[1]) });
    };
    const steps = (p) => p.hist.slice(1).map((v, i) => v / (p.hist[i] || 1) - 1);
    const pct = (v) => (v >= 0 ? '+' : '') + (v * 100).toFixed(1) + '%';
    best((p) => Math.max(...steps(p)), (p, v) => ({ title: '한 방의 승부사', text: `한 라운드에 ${pct(v)}` }), 0);
    best((p) => { const x = steps(p); const m = x.reduce((a, b) => a + b, 0) / x.length; return Math.sqrt(x.reduce((t, v) => t + (v - m) ** 2, 0) / x.length); },
      () => ({ title: '롤러코스터', text: '자산이 가장 크게 출렁였습니다' }), 0);
    best((p) => p.shortGain + p.positions.filter((o) => o.dir < 0).reduce((t, o) => t + this.posEquity(o) - o.margin, 0),
      (p, v) => ({ title: '하락장의 지배자', text: `공매도로 ${v >= 1e8 ? (v / 1e8).toFixed(1) + '억' : Math.round(v / 1e4).toLocaleString('ko-KR') + '만'} 원 수익` }), 0);
    best((p) => p.trades.filter((t) => t.type !== 'liquidated').length, (p, v) => ({ title: '손이 가장 빠른 투자자', text: `거래 ${v}번` }), 0);
    best((p) => p.liquidations, (p, v) => ({ title: '불굴의 투자자', text: `강제 청산 ${v}번을 견뎠습니다` }), 0);
    best((p) => { const b = Math.min(...p.hist); return (p.hist.at(-1) / Math.max(1, b)) - 1; }, (p, v) => ({ title: '기적의 회복', text: `최저점에서 ${pct(v)} 회복` }), 0.05);
    best((p) => p.guessHits, (p, v) => ({ title: '족집게 예언가', text: `급등주를 ${v}번 맞혔습니다` }), 0);
    best((p) => p.bought || 0, (p, v) => ({ title: '정보 수집가', text: `상점에서 정보 ${v}건 구매` }), 0);
    best((p) => p.hintDeals, (p, v) => ({ title: '정보통', text: `힌트 거래 ${v}번` }), 0);
    const fav = {};
    for (const p of ps) for (const t of p.trades) if (t.type === 'open') fav[t.asset] = (fav[t.asset] || 0) + t.amount;
    const f = Object.entries(fav).sort((a, b) => b[1] - a[1])[0];
    if (f) out.push({ player: name(f[0]), title: '가장 사랑받은 종목', text: '투자금이 가장 많이 모였습니다' });
    return out;
  }

  // ---------- 돌아보기: 게임이 끝난 뒤 위기, 쏠림, 라운드별 흐름을 정리합니다 ----------
  recap() {
    const s = this.s; const ps = this.players(); const last = s.hist[M.STOCKS[0].id].length - 1;
    const avg = (l) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : 0);
    const ret = (id, a, b = a) => s.hist[id][b] / s.hist[id][a - 1] - 1; // a라운드 시작부터 b라운드 끝까지
    const market = (a, b = a) => avg(M.STOCKS.map((x) => ret(x.id, a, b)));
    const mine = (p, r) => p.hist[r] / (p.hist[r - 1] || 1) - 1;
    const order = (list, a) => list.map((x) => ({ asset: x.id, ret: ret(x.id, a) })).sort((x, y) => y.ret - x.ret);
    const flows = {}; // 예전 저장 파일에는 기록이 없어 거래 내역으로 다시 계산합니다
    for (let r = 1; r <= last; r++) flows[r] = s.flows?.[r] || this.flowItems(this.tradeFlow(r, true));

    const crises = []; const bag = {};
    for (const n of s.news) if (n.crisis && n.round <= last) (bag[n.crisis.id] ??= { name: n.crisis.name, rounds: [], end: 0 }, bag[n.crisis.id].rounds.push(n.round), n.crisis.stage === 'end' && (bag[n.crisis.id].end = n.round));
    for (const [id, c] of Object.entries(bag)) {
      const from = c.rounds[0]; const down = c.end ? c.end - 1 : c.rounds.at(-1); const line = order(M.ASSETS.filter((a) => !a.basket), from);
      const people = ps.map((p) => ({ name: p.name, ret: mine(p, from) })).sort((a, b) => b.ret - a.ret);
      crises.push({ id, name: c.name, from, to: c.end || c.rounds.at(-1), drop: market(from, Math.max(from, down)), rebound: c.end ? market(c.end) : null, up: line[0], down: line.at(-1), people: avg(people.map((p) => p.ret)), lost: people.filter((p) => p.ret < -0.0005).length, best: people[0] || null });
    }

    const crowd = {};
    for (const p of ps) for (const t of p.trades) if (t.type === 'open' && !ASSET[t.asset].basket) {
      const c = (crowd[t.asset] ??= { asset: t.asset, buy: new Set(), short: new Set(), amount: 0, rate: 1, moved: 0, peak: null });
      c[t.dir > 0 ? 'buy' : 'short'].add(p.id); c.amount += t.amount;
    }
    for (const [r, items] of Object.entries(flows)) for (const f of items) {
      const c = crowd[f.asset]; if (!c) continue;
      c.rate *= 1 + f.pct / 100; c.moved += Math.abs(f.pct);
      if (!c.peak || Math.abs(f.pct) > Math.abs(c.peak.pct)) c.peak = { round: Number(r), buy: f.buy, sell: f.sell, pct: f.pct, ret: ret(f.asset, Number(r)) };
    }
    const rounds = Array.from({ length: last }, (_, i) => {
      const r = i + 1; const line = order(M.STOCKS, r); const news = s.news.filter((n) => n.round === r && !n.fake && !['hint', 'check'].includes(n.kind));
      const head = news.find((n) => n.crisis) || news.filter((n) => n.kind !== 'custom').sort((a, b) => (b.kind === 'macro') - (a.kind === 'macro'))[0] || news[0];
      const f = flows[r].find((x) => ASSET[x.asset].type === 'stock');
      return { round: r, title: head?.title || '', events: news.filter((n) => n.crisis).map((n) => ({ no: crises.findIndex((c) => c.id === n.crisis.id) + 1, stage: n.crisis.stage, title: n.title })), market: market(r), up: line[0], down: line.at(-1), crowd: f || null, people: avg(ps.map((p) => mine(p, r))) };
    });
    const sold = s.news.flatMap((n) => Object.keys(n.paid || {}).map((id) => ({ price: n.paid[id], fake: n.fake })));
    return {
      crises, rounds,
      crowd: Object.values(crowd).map((c) => ({ asset: c.asset, buy: c.buy.size, short: c.short.size, amount: c.amount, pct: (c.rate - 1) * 100, moved: c.moved, peak: c.peak, ret: ret(c.asset, 1, last) })).sort((a, b) => b.moved - a.moved || b.amount - a.amount).slice(0, 8),
      info: { wrong: s.news.filter((n) => n.fake && n.scope === 'public').length, sold: sold.length, fake: sold.filter((x) => x.fake).length, spent: sold.reduce((t, x) => t + x.price, 0), won: s.news.filter((n) => n.scope === 'winner' && !['hint', 'check'].includes(n.kind)).reduce((t, n) => t + Object.keys(n.sent).filter((id) => !n.via[id]).length, 0), deals: s.offers.filter((o) => o.status === 'done').length },
    };
  }

  publicState() {
    const s = this.s;
    const done = s.phase === 'finished'; const awarded = done && !!s.awardedAt; // 시상식 전에는 최종 순위를 어디에도 보내지 않습니다
    const { joinUrl, startCash, years, perYear, borrowPct, maxPlayers, showRanking, holdings, hintTrade, rumors, guessPct, flowPct, leverage, capPct, advicePct, rumorPct, checkPct, topRest, falsePct } = s.settings;
    const news = s.news.filter((n) => this.revealed(n) && !['hint', 'check'].includes(n.kind) && (!n.fake || n.all || Object.keys(n.sent).length))
      .map((n) => ({ ...this.newsView(n, 3, true), fake: n.fake }));
    const bulletins = s.news.filter((n) => n.all && !this.revealed(n)).map((n) => this.newsView(n, n.all));
    const live = holdings === 'live' || done;
    return {
      gameId: s.id, now: Date.now(), phase: s.phase, round: s.round, total: this.total, label: s.round ? this.label() : '', endsAt: s.endsAt, remaining: s.remaining,
      settings: { joinUrl, startCash, years, perYear, borrowPct, maxPlayers, showRanking, holdings, hintTrade, rumors, guessPct, flowPct, leverage, capPct, advicePct, rumorPct, checkPct, topRest, falsePct, offerLimit: this.offerLimit() },
      hist: s.hist, news, bulletins, board: s.board, feed: s.feed.slice(-20), lastGuess: s.lastGuess || null, crises: this.crisisStatus(), flow: this.flowView(),
      players: this.players().map((p) => ({ id: p.id, name: p.name, ready: p.ready })),
      ranking: (done ? awarded : showRanking) ? this.ranking() : null, awardedAt: awarded ? s.awardedAt : null,
      holdings: (done ? awarded : holdings !== 'off') ? (live ? Object.fromEntries(this.players().map((p) => [p.id, this.holdingsOf(p)])) : s.snapshot) : null,
      awards: awarded ? this.awards() : null, recap: done ? this.recap() : null,
    };
  }

  meView(p) {
    const inbox = this.s.news.map((n) => {
      const level = Math.max(n.all, n.sent[p.id] || 0);
      return level ? { ...this.newsView(n, level), personal: !n.all || (n.sent[p.id] || 0) > n.all, via: n.via[p.id] || '', paid: n.paid?.[p.id], checkable: this.canVerify(n, p), ...(this.doubtful(n) && this.truthKnown(n, p) ? { truth: !n.fake } : {}), open: this.revealed(n), ...(this.revealed(n) ? { fake: n.fake, realTitle: n.title, effects: n.kind === 'check' ? undefined : n.effects, crisis: n.crisis?.stage } : {}) } : null;
    }).filter(Boolean);
    return {
      id: p.id, name: p.name, code: p.code, cash: p.cash, ready: p.ready, equity: this.equity(p), hist: p.hist, trades: p.trades, inbox, guess: p.guess, guessHits: p.guessHits, shop: this.shopOf(p), check: { price: this.infoPrice('check', p) }, resting: this.resting(p), ticket: p.ticket || 0, debt: p.debt || 0, credit: this.credit(p),
      offers: this.s.offers.filter((o) => (o.from === p.id || o.to === p.id) && o.round >= this.s.round - 1).map((o) => ({ ...o, source: this.offerSource(o), giveNews: o.from === p.id ? o.giveNews : !!o.giveNews, pick: undefined, mine: o.from === p.id, other: this.s.players[o.from === p.id ? o.to : o.from].name })),
      positions: p.positions.map((o) => {
        const value = Math.max(0, this.posEquity(o));
        return { ...o, value: Math.round(value), pnl: Math.round(value - o.margin), liq: o.dir > 0 && o.lev === 1 ? null : Math.max(0, Math.round(o.entry - o.dir * (o.margin * (1 - LIQUIDATE_AT) - o.fees) / o.qty)) };
      }),
    };
  }

  adminView() {
    const s = this.s;
    const upcoming = ['lobby', 'finished'].includes(s.phase) ? null : this.nextPrices();
    return {
      settings: s.settings, winnerNext: s.winnerNext ?? s.settings.winnerNews, upcoming, ranking: this.ranking(),
      news: s.news.filter((n) => n.round === s.round && s.phase !== 'finished').map((n) => ({ ...n, source: this.sourceOf(n), views: [1, 2, 3].map((l) => this.newsView(n, l)), checkView: n.fake ? { kind: 'check', ...this.checkText(n) } : null })),
      offers: s.offers.filter((o) => o.round === s.round && o.status === 'done').length,
      players: this.players().map((p) => ({ id: p.id, name: p.name, code: p.code, ready: p.ready, ticket: p.ticket || 0, resting: this.resting(p), trades: p.trades, ...this.holdingsOf(p) })),
    };
  }
}

const META = {
  sectors: M.SECTORS, groups: M.GROUPS,
  assets: M.ASSETS.map(({ id, name, region, sector, type, desc, basket, group, short, size, up, down, vol, field }) => ({ id, name, region, sector, type, desc, basket: !!basket, group, short, size, up, down, vol: basket ? 0.045 : vol, field })),
};
module.exports = { Game, GameError, META, LIQUIDATE_AT };

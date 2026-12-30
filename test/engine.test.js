'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Game } = require('../lib/engine');
const M = require('../lib/market');

function seeded(seed) { let a = seed; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function setup(settings = {}, names = ['가', '나', '다']) {
  const g = new Game(null, seeded(7));
  g.setSettings({ rumors: false, guessPct: 0, borrowPct: 0, leverage: true, capPct: 100, advicePct: 2, rumorPct: 1, checkPct: 1, topRest: false, falsePct: 0, ...settings });
  const ps = names.map((n) => g.join(n));
  g.start();
  return [g, ...ps];
}
// 전체 공개 뉴스를 뺀, 그 사람만 받은 정보
const own = (g, p) => g.meView(p).inbox.filter((n) => n.personal);
// 다음 라운드 가격을 원하는 변동률로 고정합니다.
function force(g, moves) {
  const base = Object.fromEntries(M.ASSETS.map((a) => [a.id, g.price(a.id)]));
  g.nextPrices = () => { delete g.nextPrices; return Object.fromEntries(Object.entries(base).map(([k, v]) => [k, Math.round(v * (1 + (moves[k] || 0)))])); };
}
function turn(g, moves) { if (g.s.phase === 'trading') g.close(); force(g, moves); g.next(); }

test('뉴스 데이터는 모두 존재하는 대상을 가리킨다', () => {
  const ok = new Set(['all', 'kr', 'us', ...M.SECTORS.map((s) => 's:' + s), ...M.ASSETS.map((a) => a.id)]);
  for (const n of [...M.MACRO_NEWS, ...M.CRISES.map((c) => ({ title: c.name, effects: c.effects }))]) for (const k of Object.keys(n.effects)) assert.ok(ok.has(k), `${n.title}: ${k}`);
  assert.equal(M.STOCKS.length, 26);
  for (const s of M.STOCKS) { const l = M.STOCK_NEWS[s.id]; assert.ok(l.some((n) => n[0] > 0) && l.some((n) => n[0] < 0), s.name); }
});

test('모든 종목에 쉬운 설명과 지도 정보가 있다', () => {
  for (const a of M.ASSETS) for (const k of ['group', 'short', 'size', 'desc', 'up', 'down']) assert.ok(a[k], `${a.name}: ${k}`);
  assert.deepEqual([...new Set(M.ASSETS.map((a) => a.group))].sort(), M.GROUPS.map((g) => g.name).sort());
});

test('분기 안의 흐름은 실제 가격에서 출발해 실제 가격에 도착한다', () => {
  const C = require('../public/candles');
  const { META } = require('../lib/engine');
  for (const seed of [1, 2, 3]) {
    const g = new Game(null, seeded(seed)); g.join('가'); g.start();
    for (let r = 0; r < 6; r++) { g.openTrading(); g.close(); g.next(); }
    for (const a of META.assets) {
      const hist = g.s.hist[a.id]; const q = C.priceQuarters(g.s.id, a, hist);
      assert.equal(q.length, hist.length); // 시작 전 한 분기를 포함
      q.forEach((list, i) => {
        assert.equal(list.length, C.WEEKS); assert.equal(list.at(-1).close, hist[i]);
        if (i) assert.equal(list[0].open, hist[i - 1]);
        list.forEach((c, k) => {
          assert.ok(c.low > 0 && c.low <= Math.min(c.open, c.close) && c.high >= Math.max(c.open, c.close));
          if (k) assert.equal(c.open, list[k - 1].close);
        });
      });
      assert.deepEqual(C.priceQuarters(g.s.id, a, hist.slice(0, 3)), q.slice(0, 3)); // 다시 그려도 그대로
      const m = C.mergeCandles(q[1], 12)[0]; assert.deepEqual([m.open, m.close], [hist[0], hist[1]]);
    }
  }
});

test('같은 라운드에 사고팔면 손익이 없다', () => {
  const [g, a] = setup(); g.openTrading();
  for (const [dir, lev] of [[1, 1], [1, 2], [-1, 1], [-1, 2]]) g.open(a, { asset: 'samsung', dir, lev, qty: 333 });
  assert.equal(g.equity(a), 1e9);
  for (const o of [...a.positions]) { g.sell(a, { position: o.id, qty: 100 }); g.sell(a, { position: o.id, qty: 233 }); }
  assert.ok(Math.abs(a.cash - 1e9) <= 4); assert.equal(a.positions.length, 0);
});

test('매수, 레버리지, 공매도 손익', () => {
  const [g, a] = setup(); g.openTrading();
  g.open(a, { asset: 'samsung', dir: 1, lev: 1, qty: 1000 }); // 8천만
  g.open(a, { asset: 'samsung', dir: 1, lev: 2, qty: 1000 }); // 증거금 4천만
  g.open(a, { asset: 'coke', dir: -1, lev: 1, qty: 1000 }); // 9,500만
  g.open(a, { asset: 'coke', dir: -1, lev: 2, qty: 1000 });
  assert.equal(a.cash, 1e9 - 80e6 - 40e6 - 95e6 - 47.5e6);
  turn(g, { samsung: 0.1, coke: -0.1 });
  assert.equal(g.equity(a), 1e9 + 8e6 * 2 + 9.5e6 * 2);
});

test('이자는 빌린 금액에만 붙는다', () => {
  const [g, a] = setup({ borrowPct: 1 }); g.openTrading();
  g.open(a, { asset: 'samsung', dir: 1, lev: 1, qty: 1000 });
  g.open(a, { asset: 'samsung', dir: 1, lev: 2, qty: 1000 });
  g.open(a, { asset: 'samsung', dir: -1, lev: 1, qty: 1000 });
  turn(g, {});
  assert.equal(g.equity(a), 1e9 - 0.4e6 - 0.8e6);
});

test('증거금의 20%만 남으면 강제 청산하고 빚은 남지 않는다', () => {
  const [g, a, b] = setup(); g.openTrading();
  g.open(a, { asset: 'samsung', dir: 1, lev: 2, qty: 1000 });
  g.open(b, { asset: 'samsung', dir: -1, lev: 2, qty: 1000 });
  assert.equal(g.meView(a).positions[0].liq, 48000);
  turn(g, { samsung: -0.4 });
  assert.equal(a.positions.length, 0); assert.equal(a.cash, 1e9 - 40e6 + 8e6);
  assert.equal(b.positions.length, 1);
  g.openTrading(); g.open(a, { asset: 'coke', dir: -1, lev: 2, qty: 1000 });
  turn(g, { coke: 0.9 });
  assert.equal(a.cash, 1e9 - 32e6 - 47.5e6);
});

test('잘못된 주문을 막는다', () => {
  const [g, a] = setup();
  const bad = (o) => assert.throws(() => g.open(a, { asset: 'samsung', dir: 1, lev: 1, qty: 1, ...o }));
  bad({}); // 아직 거래 전
  g.openTrading();
  bad({ qty: 0 }); bad({ qty: -5 }); bad({ qty: 1.5 }); bad({ qty: 'x' }); bad({ qty: null }); bad({ lev: 3 }); bad({ dir: 0 });
  bad({ asset: '__proto__' }); bad({ qty: 20000 }); bad({ asset: 'f_gold', dir: -1 }); bad({ asset: 'f_gold', lev: 2 });
  assert.equal(a.cash, 1e9);
  g.s.endsAt = Date.now() - 1; bad({}); assert.equal(g.s.phase, 'closed');
});

test('타이머가 끝나야 넘길 수 있고 도중에 줄일 수 있다', () => {
  const [g] = setup({ timerSec: 60 });
  assert.throws(() => g.next()); g.openTrading(); assert.throws(() => g.next());
  g.timer({ op: 'add', sec: -30 }); assert.ok(g.s.endsAt - Date.now() <= 30000);
  g.timer({ op: 'pause' }); assert.equal(g.tickClock(), false); g.timer({ op: 'resume' });
  g.timer({ op: 'add', sec: -40 }); assert.equal(g.s.phase, 'closed');
  g.next(); assert.equal(g.s.round, 2);
});

test('미공개 뉴스는 받은 사람에게만 보인다', () => {
  const [g, a, b] = setup();
  const n = g.s.news[0];
  assert.ok(!JSON.stringify([g.publicState(), g.meView(a), g.meView(b)]).includes(n.title));
  g.sendNews({ id: n.id, to: [a.id], level: 1 });
  assert.ok(!JSON.stringify(g.meView(a)).includes(n.title)); // 힌트 한 줄만
  g.sendNews({ id: n.id, to: [a.id], level: 2 });
  assert.equal(own(g, a)[0].title, n.title); assert.equal(own(g, a)[0].effects, undefined);
  assert.equal(own(g, b).length, 0); assert.ok(!JSON.stringify(g.publicState()).includes(n.title));
  g.openTrading(); g.close(); g.next();
  assert.ok(g.publicState().news.some((x) => x.title === n.title));
});

test('전체 공개 뉴스는 라운드 시작 즉시 모두에게, 승리자 전용은 받은 사람에게만', () => {
  for (let i = 0; i < 40; i++) {
    const [g, a] = setup({}, ['가', '나']);
    for (let r = 0; r < 2; r++) {
      const now = g.s.news.filter((n) => n.round === g.s.round); const pub = now.filter((n) => n.scope === 'public'); const win = now.filter((n) => n.scope === 'winner');
      assert.equal(g.s.phase, 'briefing'); assert.equal(pub.length, 2); assert.equal(win.length, 3);
      assert.deepEqual(g.publicState().bulletins.map((n) => n.title).sort(), pub.map((n) => n.title).sort());
      const seen = JSON.stringify(g.publicState()) + JSON.stringify(g.meView(a)); assert.ok(win.every((n) => !seen.includes(n.title)));
      assert.throws(() => g.setScope({ id: pub[1].id, scope: 'winner' }), /이미 모두/);
      g.setScope({ id: win[1].id, scope: 'public' }); assert.equal(g.publicState().bulletins.length, 3);
      g.openTrading(); g.close(); g.next();
    }
  }
});

test('승리자 전용 뉴스 건수를 라운드마다 정한다', () => {
  const [g, a] = setup({ rumors: true }); const win = () => g.winnerList();
  g.setWinnerCount({ count: 6 }); assert.equal(win().length, 6); g.sendNews({ id: win()[5].id, to: [a.id], level: 2 }); const kept = win()[5].id;
  g.setWinnerCount({ count: 1 }); assert.deepEqual(win().map((n) => n.id), [kept]); assert.throws(() => g.setWinnerCount({ count: 0 }), /빼지 않습니다/);
  for (const bad of [-1, 11, 1.5, '']) assert.throws(() => g.setWinnerCount({ count: bad }));
  g.setWinnerCount({ count: 10 }); const own = g.s.news.filter((n) => n.kind === 'stock').map((n) => Object.keys(n.effects)[0]); assert.equal(new Set(own).size, own.length); // 같은 종목 뉴스가 두 번 나오지 않음
  g.openTrading(); g.setWinnerCount({ count: 7 }); assert.equal(win().length, 10); g.close(); g.next(); assert.equal(win().length, 7);
  g.openTrading(); g.setWinnerCount({ count: 0 }); g.close(); g.next(); assert.equal(win().length, 0); assert.ok(g.publicState().bulletins.length >= 2);
  g.openTrading(); g.close(); g.next(); assert.equal(win().length, 3); // 다시 기본 건수
  g.setSettings({ winnerNews: 5 }); g.openTrading(); g.close(); g.next(); assert.equal(win().length, 5);
});

test('승리자 전용 뉴스를 사람마다 무작위로 한 건씩 보낸다', () => {
  const [g, a, b, c] = setup(); const has = (p) => g.winnerList().filter((n) => n.sent[p.id]).map((n) => n.id);
  g.sendRandom({ to: [a.id, b.id, a.id], level: 2 }); assert.equal(has(a).length, 1); assert.equal(has(b).length, 1); assert.equal(has(c).length, 0);
  g.sendRandom({ to: [a.id], level: 1 }); g.sendRandom({ to: [a.id], level: 3 }); assert.equal(has(a).length, 3);
  assert.throws(() => g.sendRandom({ to: [c.id, a.id], level: 2 }), /남아 있지 않습니다/); assert.equal(has(c).length, 0); // 한 명이라도 안 되면 아무에게도 보내지 않음
  assert.throws(() => g.sendRandom({ to: [], level: 2 }));
  const seen = {}; for (let seed = 1; seed < 200; seed++) { const h = new Game(null, seeded(seed)); const p = h.join('가'); h.start(); h.sendRandom({ to: [p.id], level: 2 }); const k = h.winnerList().findIndex((n) => n.sent[p.id]); seen[k] = (seen[k] || 0) + 1; }
  assert.ok([0, 1, 2].every((k) => seen[k] > 40));
});

test('뉴스 영향이 실제 가격에 반영된다', () => {
  const [g] = setup();
  g.s.news = []; g.s.noise = {};
  g.saveNews({ title: '시험', body: '', effects: { all: -10, 's:반도체': 20, nvidia: 50 } });
  const p = g.nextPrices(); const r = (id) => p[id] / g.price(id) - 1;
  assert.ok(Math.abs(r('nvidia') - 0.5) < 0.01); assert.ok(Math.abs(r('samsung') - 0.2) < 0.01); assert.ok(Math.abs(r('kb') + 0.1) < 0.01);
  assert.equal(r('f_gold'), 0); assert.ok(r('f_semi') > 0.28 && r('f_semi') < 0.32);
  g.saveNews({ title: '소문', body: '', effects: { kb: 90 }, fake: true });
  assert.equal(g.nextPrices().kb, p.kb);
});

test('힌트 거래: 팔기, 사기, 맞바꾸기', () => {
  const [g, a, b, c] = setup();
  const [n1, n2] = g.s.news;
  g.sendNews({ id: n1.id, to: [a.id], level: 2 }); g.sendNews({ id: n2.id, to: [b.id], level: 3 });
  const last = () => g.s.offers.at(-1).id;
  g.makeOffer(a, { to: c.id, giveNews: n1.id, wantCash: 3e7 });
  assert.ok(!JSON.stringify(g.meView(c)).includes(n1.title)); assert.ok(!JSON.stringify(g.meView(c)).includes(`"${n1.id}"`));
  assert.throws(() => g.answerOffer(b, { id: last(), op: 'accept' }));
  g.answerOffer(c, { id: last(), op: 'accept' });
  assert.deepEqual([a.cash, c.cash], [1.03e9, 0.97e9]); assert.equal(own(g, c)[0].via, '가');
  assert.throws(() => g.answerOffer(c, { id: last(), op: 'accept' }), /끝난/);
  assert.throws(() => g.makeOffer(a, { to: c.id, giveNews: n1.id }), /이미 알고/);
  assert.throws(() => g.makeOffer(a, { to: c.id, giveNews: n2.id }), /받은 힌트만/);
  g.makeOffer(c, { to: b.id, giveCash: 1e7, wantNews: true });
  assert.throws(() => g.answerOffer(b, { id: last(), op: 'accept', pick: n1.id }));
  g.answerOffer(b, { id: last(), op: 'accept', pick: n2.id }); assert.equal(own(g, c).length, 2);
  g.makeOffer(a, { to: b.id, giveNews: n1.id, wantNews: true });
  g.answerOffer(b, { id: last(), op: 'accept', pick: n2.id });
  assert.equal(own(g, a).length, 2); assert.equal(own(g, b).length, 2);
  assert.throws(() => g.makeOffer(a, { to: b.id, giveCash: -1, wantNews: true }));
  assert.throws(() => g.makeOffer(a, { to: a.id, giveCash: 1, wantNews: true }));
  g.makeOffer(a, { to: b.id, giveCash: 1, wantNews: true }); g.answerOffer(b, { id: last(), op: 'reject' });
  g.makeOffer(a, { to: b.id, giveCash: 1, wantNews: true }); g.openTrading(); g.close();
  assert.equal(g.s.offers.at(-1).status, 'expired');
});

// 위기마다 소식을 모읍니다
const crisisLines = (g) => Object.values(g.s.news.filter((n) => n.crisis).reduce((o, n) => ((o[n.crisis.id] ??= []).push(n), o), {}));
test('위기는 게임마다 한 번 이상 발생하고, 무작위 기간 이어지고, 겹칠 수 있고, 모두 해소된다', () => {
  const lengths = {}; let overlap = 0;
  for (const [years, perYear] of [[1, 3], [1, 4], [6, 2], [3, 4], [5, 3], [5, 4], [10, 4]]) for (let seed = 1; seed <= 60; seed++) {
    const g = new Game(null, seeded(seed * 97)); g.setSettings({ years, perYear }); g.join('가'); g.start();
    while (g.s.phase !== 'finished') {
      const now = g.s.news.filter((n) => n.round === g.s.round && n.crisis);
      for (const c of now.filter((n) => n.scope === 'winner')) assert.ok(!JSON.stringify(g.publicState()).includes(c.title)); // 미리 새지 않음
      assert.ok(now.every((n) => n.crisis.stage === 'on' === (n.scope === 'public')));
      g.openTrading(); g.close(); g.next(); g.s = JSON.parse(JSON.stringify(g.s));
      const st = g.publicState().crises;
      if (g.s.phase !== 'finished') for (const c of now) { const x = st.find((y) => y.title === c.title); assert.equal(x.over, c.crisis.stage === 'end'); assert.equal(x.name, c.crisis.name); }
    }
    const all = crisisLines(g); assert.ok(all.length >= 1); assert.equal(g.s.crises.length, 0);
    for (const line of all) {
      assert.match(line.map((n) => n.crisis.stage).join(' '), /^start (on ){1,4}end$/, `${years}/${perYear}/${seed}`);
      assert.ok(line.every((n, k) => n.round === line[0].round + k)); assert.ok(line[0].effects.all <= -10 && line[1].effects.all < 0 && line.at(-1).effects.all > 0);
      assert.equal(new Set(line.map((n) => n.title)).size, line.length); // 소식이 되풀이되지 않음
      lengths[line.length - 2] = (lengths[line.length - 2] || 0) + 1;
    }
    assert.ok(all.every((x) => all.every((y) => x === y || x.at(-1).round !== y[0].round))); // 해소와 발생이 같은 라운드에 만나지 않음
    overlap += all.some((x) => all.some((y) => x !== y && x[0].round < y[0].round && y[0].round <= x.at(-1).round));
  }
  assert.ok([1, 2, 3, 4].every((k) => lengths[k] > 30) && overlap > 40);
});

test('진행자가 위기 발생 뉴스를 지우면 뒤로 미뤄진다', () => {
  const g = new Game(null, seeded(5)); g.join('가'); g.start(); g.s.plan = [2];
  g.openTrading(); g.close(); g.next();
  g.deleteNews(g.s.news.find((n) => n.crisis).id);
  while (g.s.phase !== 'finished') { g.openTrading(); g.close(); g.next(); }
  assert.match(g.s.news.filter((n) => n.crisis).map((n) => n.crisis.stage).join(' '), /^start (on ){1,4}end$/);
});

test('한 회사의 뉴스가 같은 분야에 번진다', () => {
  const g = new Game(null, seeded(3)); g.join('가'); g.start(); let seen = 0;
  while (g.s.phase !== 'finished') {
    for (const n of g.s.news.filter((x) => x.round === g.s.round && x.kind === 'stock' && !x.fake)) {
      const [id, ...peers] = Object.keys(n.effects); const f = M.STOCKS.find((a) => a.id === id).field;
      for (const p of peers) { seen++; assert.equal(M.STOCKS.find((a) => a.id === p).field, f); assert.equal(Math.sign(n.effects[p]), Math.sign(n.effects[id])); assert.ok(Math.abs(n.effects[p]) < Math.abs(n.effects[id])); }
    }
    g.openTrading(); g.close(); g.next();
  }
  assert.ok(seen > 10);
});

test('사람들의 매수와 매도가 다음 가격에 반영된다', () => {
  const names = Array.from({ length: 10 }, (_, i) => '참' + i);
  const [g, ...ps] = setup({}, names); g.openTrading();
  const base = g.nextPrices();
  for (const p of ps) { g.open(p, { asset: 'samsung', dir: 1, lev: 1, qty: Math.floor(3e8 / g.price('samsung')) }); g.open(p, { asset: 'coke', dir: -1, lev: 1, qty: Math.floor(3e8 / g.price('coke')) }); }
  let up = g.nextPrices();
  assert.ok(up.samsung > base.samsung * 1.05 && up.samsung < base.samsung * 1.085);
  assert.ok(up.coke < base.coke * 0.95 && up.coke > base.coke * 0.915);
  assert.equal(up.apple, base.apple);
  assert.equal(g.publicState().flow, null); // 거래 중에는 새지 않음
  for (const p of ps) for (const o of [...p.positions]) g.sell(p, { position: o.id, qty: o.qty });
  assert.deepEqual(g.nextPrices(), base); // 되돌리면 영향 없음
  g.open(ps[0], { asset: 'samsung', dir: 1, lev: 2, qty: Math.floor(1.8e9 / g.price('samsung')) });
  up = g.nextPrices(); assert.ok(up.samsung < base.samsung * 1.02); // 큰손 한 명의 영향은 작다
  g.setSettings({ flowPct: 0 }); assert.deepEqual(g.nextPrices(), base);
});

test('지난 라운드에 산 주식을 팔면 가격이 내려간다', () => {
  const [g, ...ps] = setup({}, ['가', '나', '다', '라', '마', '바']); g.openTrading();
  for (const p of ps) g.open(p, { asset: 'samsung', dir: 1, lev: 1, qty: Math.floor(4e8 / g.price('samsung')) });
  turn(g, {}); g.openTrading();
  const base = g.nextPrices(); // 들고만 있으면 영향 없음
  assert.equal(g.tradeFlow().samsung, undefined);
  for (const p of ps) g.sell(p, { position: p.positions[0].id, qty: p.positions[0].qty });
  assert.ok(g.nextPrices().samsung < base.samsung * 0.95);
  g.close(); const f = g.publicState().flow; assert.deepEqual([f.round, f.items[0].asset, f.items[0].sell], [2, 'samsung', 6]);
  g.next(); assert.equal(g.publicState().flow.round, 2);
});

test('급등주 맞히기와 상금', () => {
  const [g, a, b] = setup({ guessPct: 2 });
  g.setGuess(a, 'tesla'); g.setGuess(b, 'coke'); assert.throws(() => g.setGuess(b, 'f_gold'));
  g.openTrading(); turn(g, { tesla: 0.3, nvidia: 0.2, kb: 0.1 });
  assert.equal(a.cash, 1.02e9); assert.equal(b.cash, 1e9); assert.equal(a.guess, '');
  g.givePrize({ to: [b.id], amount: 5e6 }); assert.equal(b.cash, 1.005e9);
});

test('닉네임, 재접속, 정원', () => {
  const g = new Game(); g.setSettings({ maxPlayers: 2 });
  const a = g.join('  황소  '); assert.equal(a.name, '황소');
  assert.throws(() => g.join('황소'), /코드/); assert.throws(() => g.join('황소', '0000'), /맞지/); assert.equal(g.join('황소', a.code), a);
  const b = g.join('곰'); assert.throws(() => g.join('개미'), /정원/);
  assert.throws(() => g.rename(b, '황소')); g.rename(b, '큰곰'); assert.equal(b.name, '큰곰');
});

test('40명이 5년 20라운드를 끝까지 진행한다', () => {
  let liquidated = 0; const finals = [];
  for (let seed = 1; seed <= 25; seed++) {
    const rng = seeded(seed); const g = new Game(null, rng);
    g.setSettings({ years: 5, perYear: seed % 2 ? 4 : 3, leverage: true, capPct: 100 });
    const ps = Array.from({ length: 40 }, (_, i) => g.join('선수' + i));
    g.start();
    while (g.s.phase !== 'finished') {
      g.openTrading();
      for (const p of ps) for (let k = 0; k < 3; k++) {
        if (p.positions.length && rng() < 0.4) { const o = p.positions[Math.floor(rng() * p.positions.length)]; g.sell(p, { position: o.id, qty: Math.ceil(o.qty * rng()) || 1 }); }
        const a = M.ASSETS[Math.floor(rng() * M.ASSETS.length)]; const f = a.type === 'fund';
        const lev = !f && rng() < 0.3 ? 2 : 1; const qty = Math.floor(p.cash * 0.4 * lev / g.price(a.id));
        if (qty) g.open(p, { asset: a.id, dir: !f && rng() < 0.25 ? -1 : 1, lev, qty });
      }
      g.close(); g.next();
      for (const p of ps) { assert.ok(p.cash >= 0 && Number.isInteger(p.cash)); assert.ok(g.equity(p) >= 0); }
      if (g.s.phase !== 'finished') { assert.equal(g.s.phase, 'briefing'); g.s = JSON.parse(JSON.stringify(g.s)); ps.splice(0, 40, ...g.players()); }
    }
    g.setBoard({ view: 'result' }); const pub = g.publicState();
    assert.equal(pub.ranking.length, 40); assert.equal(pub.ranking[0].hist.length, g.total + 1); assert.ok(pub.awards.length >= 5);
    liquidated += ps.reduce((t, p) => t + p.liquidations, 0);
    for (const a of M.STOCKS) finals.push(g.price(a.id) / a.start);
  }
  finals.sort((a, b) => a - b);
  console.log('강제 청산', liquidated, '종가/시작가 하위10%·중앙·상위10%', [0.1, 0.5, 0.9].map((q) => finals[Math.floor(finals.length * q)].toFixed(2)).join(' '));
});

test('새 게임: 참가자 유지', () => {
  const [g, a] = setup(); g.openTrading(); g.open(a, { asset: 'kb', dir: 1, lev: 1, qty: 10 }); g.reset(true);
  assert.equal(g.s.phase, 'lobby'); assert.equal(g.byToken(a.token).cash, 1e9); assert.equal(g.players().length, 3); assert.equal(g.price('kb'), 100000);
});

test('틀린 정보의 사실 확인: 받은 사람만 알고, 거래하고, 모두에게 알릴 수 있다', () => {
  const [g, a, b, c] = setup();
  g.saveNews({ title: '가짜 소식', body: '', effects: { kb: 15 }, fake: true });
  const fake = g.s.news.at(-1); const real = g.s.news.find((n) => !n.fake);
  const got = (p) => g.meView(p).inbox.filter((n) => n.kind === 'check');
  assert.throws(() => g.sendCheck({ id: real.id, to: 'all' }));
  assert.throws(() => g.sendCheck({ id: fake.id, to: [] }));
  assert.throws(() => g.sendNews({ id: fake.id, to: [a.id], level: 2 }), /직접 사야/); assert.throws(() => g.setScope({ id: fake.id, scope: 'public' }));
  g.s.settings.rumors = true; g.buyInfo(a, { source: 'rumor' });
  assert.ok(!('fake' in g.meView(a).inbox.find((n) => n.id === fake.id))); // 헛소문이라는 표시는 새지 않습니다
  g.sendCheck({ id: fake.id, to: [b.id] });
  assert.equal(got(b).length, 1); assert.match(got(b)[0].title, /가짜 소식.*사실이 아닙니다/); assert.equal(got(a).length, 0); assert.ok(!JSON.stringify(g.publicState()).includes('가짜 소식'));
  assert.throws(() => g.deleteNews(fake.id));
  g.makeOffer(b, { to: c.id, giveNews: got(b)[0].id, wantCash: 1e6 });
  g.answerOffer(c, { id: g.s.offers.at(-1).id, op: 'accept' }); assert.equal(got(c).length, 1);
  g.sendCheck({ id: fake.id, to: 'all' });
  assert.equal(got(a).length, 1); assert.equal(g.s.news.filter((n) => n.kind === 'check').length, 1); assert.equal(g.publicState().bulletins.filter((n) => n.kind === 'check').length, 1);
  g.openTrading(); g.close(); g.next();
  assert.ok(g.publicState().news.every((n) => n.kind !== 'check')); assert.equal(got(a)[0].open, true);
});

test('소식통: 공개 뉴스는 가끔 오보이고, 승리자 뉴스와 위기 소식은 늘 사실이고, 조언은 약 20%, 소문은 약 50%가 틀린다', () => {
  const n = { news: [0, 0], advice: [0, 0], rumor: [0, 0] };
  for (let seed = 1; seed <= 400; seed++) {
    const g = new Game(null, seeded(seed)); g.join('가'); g.start();
    for (const x of g.s.news) { n[x.source][0]++; if (x.fake) n[x.source][1]++; assert.equal(x.scope === 'shop', x.source !== 'news'); }
    assert.ok(g.s.news.every((x) => !x.fake || (x.scope !== 'winner' && !x.crisis))); assert.ok(g.s.news.filter((x) => x.fake && x.scope === 'public').length <= 1);
    for (const x of g.s.news.filter((x) => x.source !== 'news')) { assert.ok(Object.values(M.STOCK_NEWS).flat().some((t) => t[1] === x.title && t[2] === x.body)); }
    assert.equal(g.s.news.filter((x) => x.scope === 'winner').length, 3); assert.equal(g.s.news.filter((x) => x.source === 'rumor').length, 3);
  }
  const share = (k) => n[k][1] / n[k][0];
  assert.ok(share('advice') > 0.13 && share('advice') < 0.27, share('advice')); assert.ok(share('rumor') > 0.42 && share('rumor') < 0.58, share('rumor'));
});

test('정확한 변동률과 거짓 여부는 공개 전에 참가자에게 가지 않는다', () => {
  const [g, a, b] = setup({ rumors: true });
  g.saveNews({ title: '큰 뉴스', body: '', effects: { kb: 23, hybe: -4 } });
  g.saveNews({ title: '큰 소문', body: '', effects: { kb: 23 }, source: 'rumor' });
  assert.throws(() => g.saveNews({ title: 'x', body: '', effects: { kb: 5 }, scope: 'winner', source: 'rumor', fake: true }), /언제나 사실/); assert.throws(() => g.saveNews({ title: 'x', body: '', effects: { kb: 5 }, source: 'rumor', scope: 'winner' }), /상점에서만/);
  for (const n of g.s.news) if (n.scope !== 'shop') g.sendNews({ id: n.id, to: [a.id], level: 3 });
  while (g.shopOf(a).rumor.left) g.buyInfo(a, { source: 'rumor' });
  const box = g.meView(a).inbox;
  assert.ok(box.every((n) => !('effects' in n) && !('fake' in n) && n.source));
  assert.deepEqual(box.find((n) => n.title === '큰 뉴스').moves, { kb: 2, hybe: -1 }); assert.deepEqual(box.find((n) => n.title === '큰 소문').moves, { kb: 2 });
  g.makeOffer(a, { to: b.id, giveNews: box.find((n) => n.title === '큰 소문').id, wantCash: 1 }); assert.equal(g.meView(b).offers[0].source, 'rumor');
  g.openTrading(); g.close(); g.next();
  assert.equal(g.meView(a).inbox.find((n) => n.title === '큰 뉴스').effects.kb, 23);
});

test('정보 상점: 값을 내고, 모르는 정보만 나오고, 산 사람만 본다', () => {
  const [g, a, b] = setup({ rumors: true, advicePct: 2, rumorPct: 1 });
  assert.deepEqual(g.shopOf(a), { advice: { price: 2e7, left: 3 }, rumor: { price: 1e7, left: 3 } });
  const got = [1, 2, 3].map(() => g.buyInfo(a, { source: 'advice' }).id);
  assert.equal(new Set(got).size, 3); assert.equal(a.cash, 1e9 - 6e7); assert.equal(g.shopOf(a).advice.left, 0); assert.equal(g.shopOf(b).advice.left, 3);
  assert.throws(() => g.buyInfo(a, { source: 'advice' }), /더 살/); assert.throws(() => g.buyInfo(a, { source: 'news' })); assert.throws(() => g.buyInfo(a, { source: 'constructor' }));
  assert.equal(own(g, b).length, 0); assert.ok(own(g, a).every((n) => n.paid === 2e7 && n.personal && !('fake' in n)));
  g.makeOffer(a, { to: b.id, giveNews: got[0], wantCash: 1e6 }); g.answerOffer(b, { id: g.s.offers.at(-1).id, op: 'accept' });
  assert.equal(g.shopOf(b).advice.left, 2); assert.equal(own(g, b)[0].paid, undefined);
  b.cash = 5; assert.throws(() => g.buyInfo(b, { source: 'rumor' }), /현금이 부족/);
  g.openTrading(); g.buyInfo(a, { source: 'rumor' }); g.close(); assert.throws(() => g.buyInfo(a, { source: 'rumor' }), /거래 시간/);
  g.next(); assert.equal(g.shopOf(a).advice.left, 3);
  g.setSettings({ rumors: false }); assert.equal(g.shopOf(a), null); assert.throws(() => g.buyInfo(a, { source: 'rumor' }), /열지 않습니다/);
});

test('사실과 거짓 정보는 참가자에게 같은 양식으로 보인다', () => {
  const shape = (v) => [Object.keys(v).sort().join(), v.kind, v.level, !!v.body, Object.values(v.moves).every((m) => [1, 2].includes(Math.abs(m)))].join('|');
  const seen = { true: new Set(), false: new Set() }; const chips = { true: 0, false: 0 }; const count = { true: 0, false: 0 };
  for (let seed = 1; seed <= 200; seed++) {
    const g = new Game(null, seeded(seed)); const a = g.join('가'); g.start(); a.cash = 1e12;
    for (const k of ['advice', 'rumor']) while (g.shopOf(a)[k].left) g.buyInfo(a, { source: k });
    for (const v of own(g, a).filter((v) => v.kind !== 'check')) { const f = g.s.news.find((n) => n.id === v.id).fake; seen[f].add(shape(v)); chips[f] += Object.keys(v.moves).length; count[f]++; }
  }
  assert.equal(seen.true.size, 1); assert.deepEqual(seen.true, seen.false);
  assert.ok(Math.abs(chips.true / count.true - chips.false / count.false) < 0.25); // 함께 움직이는 종목 수도 비슷합니다
});

test('사실 확인: 산 정보의 진위를 본인만 알고 거래로 넘어가지 않는다', () => {
  const [g, a, b] = setup({ rumors: true });
  const ids = [1, 2, 3].map(() => g.buyInfo(a, { source: 'rumor' }).id); const cash = a.cash;
  const see = (p, id) => g.meView(p).inbox.find((n) => n.id === id); const real = (id) => !g.s.news.find((n) => n.id === id).fake;
  assert.ok(see(a, ids[0]).checkable && !('truth' in see(a, ids[0])));
  assert.throws(() => g.verify(b, { id: ids[0] }), /상점 정보만/); assert.throws(() => g.verify(a, { id: g.s.news.find((n) => n.scope === 'winner').id }));
  g.verify(a, { id: ids[0] }); assert.equal(a.cash, cash - 1e7); assert.equal(see(a, ids[0]).truth, real(ids[0])); assert.equal(see(a, ids[0]).checkable, false);
  assert.throws(() => g.verify(a, { id: ids[0] }), /이미 확인/);
  g.makeOffer(a, { to: b.id, giveNews: ids[0], wantCash: 1 }); g.answerOffer(b, { id: g.s.offers.at(-1).id, op: 'accept' });
  assert.ok(!('truth' in see(b, ids[0])) && see(b, ids[0]).checkable); // 확인 결과는 거래로 넘어가지 않습니다
  a.cash = 5; assert.throws(() => g.verify(a, { id: ids[2] }), /현금이 부족/);
  g.openTrading(); g.close(); assert.throws(() => g.verify(b, { id: ids[0] })); assert.equal(see(b, ids[0]).checkable, false);
});

test('무료 정보권: 20명부터 하위 3명, 그보다 적으면 꼴찌, 모두 같으면 없음', () => {
  for (const [n, want] of [[5, 1], [19, 1], [20, 3], [30, 3]]) {
    const [g, ...ps] = setup({ rumors: true }, Array.from({ length: n }, (_, i) => '선수' + i));
    ps.forEach((p, i) => { p.cash -= i * 1000; });
    g.openTrading(); g.close(); g.next();
    assert.deepEqual(ps.filter((p) => p.ticket).map((p) => p.name), ps.slice(-want).map((p) => p.name));
    ps.forEach((p, i) => { p.cash = 1e8 + i * 1000; }); g.openTrading(); g.close(); g.next();
    assert.deepEqual(ps.filter((p) => p.ticket).map((p) => p.name), ps.slice(0, want).map((p) => p.name)); // 안 쓴 정보권은 사라집니다
  }
  const [g, ...ps] = setup({ rumors: true }); g.openTrading(); g.close(); g.next(); assert.ok(ps.every((p) => !p.ticket));
  const [h, ...qs] = setup({ rumors: false }); qs[2].cash -= 5; h.openTrading(); h.close(); h.next(); assert.ok(qs.every((p) => !p.ticket));
});

test('종목 뉴스는 종목마다 호재 5개와 악재 5개이고 겹치지 않는다', () => {
  const all = Object.values(M.STOCK_NEWS).flat();
  for (const s of M.STOCKS) { const l = M.STOCK_NEWS[s.id]; assert.equal(l.length, 10); assert.equal(l.filter((n) => n[0] > 0).length, 5); }
  assert.equal(new Set(all.map((n) => n[1])).size, 260); assert.equal(new Set(all.map((n) => n[2])).size, 260);
});

test('기본 설정에서는 레버리지를 막고 한 종목에 자산의 30%까지만 넣는다', () => {
  const g = new Game(null, seeded(7)); assert.equal(g.s.settings.leverage, false); assert.equal(g.s.settings.capPct, 30);
  const a = g.join('가'); g.setSettings({ borrowPct: 0 }); g.start(); g.openTrading();
  assert.throws(() => g.open(a, { asset: 'samsung', dir: 1, lev: 2, qty: 1 }), /레버리지/);
  assert.throws(() => g.open(a, { asset: 'samsung', dir: 1, lev: 1, qty: 3751 }), /30%/); // 80,000원
  g.open(a, { asset: 'samsung', dir: 1, lev: 1, qty: 2000 }); g.open(a, { asset: 'samsung', dir: -1, lev: 1, qty: 1750 }); // 매수와 공매도를 합쳐 셉니다
  assert.throws(() => g.open(a, { asset: 'samsung', dir: 1, lev: 1, qty: 1 }), /30%/);
  g.open(a, { asset: 'coke', dir: 1, lev: 1, qty: 100 });
  assert.throws(() => g.open(a, { asset: 'f_gold', dir: 1, lev: 1, qty: Math.ceil(3.1e8 / g.price('f_gold')) }), /30%/); // 펀드도 같습니다
  assert.equal(g.publicState().settings.capPct, 30);
  for (const v of [5, 101, 'x']) assert.throws(() => g.setSettings({ capPct: v }));
});

test('올라서 한도를 넘은 투자는 그대로 두고, 레버리지를 꺼도 이미 산 것은 팔 수 있다', () => {
  const [g, a] = setup({ capPct: 30 }); g.openTrading();
  g.open(a, { asset: 'samsung', dir: 1, lev: 1, qty: 3750 }); g.open(a, { asset: 'coke', dir: 1, lev: 2, qty: 100 });
  turn(g, { samsung: 0.5 }); g.setSettings({ leverage: false }); g.openTrading();
  assert.equal(a.positions[0].qty, 3750); assert.ok(g.roomFor(a, 'samsung') < 0);
  assert.throws(() => g.open(a, { asset: 'samsung', dir: 1, lev: 1, qty: 1 }), /30%/);
  for (const o of [...a.positions]) g.sell(a, { position: o.id, qty: o.qty });
  assert.equal(a.positions.length, 0);
});

test('무료 정보권은 정보 한 건과 확인 결과를 함께 준다', () => {
  const [g, a] = setup({ rumors: true }); a.ticket = 1; a.cash = 0;
  const n = g.buyInfo(a, { source: 'advice' }); const see = g.meView(a).inbox.find((x) => x.id === n.id);
  assert.equal(a.cash, 0); assert.equal(a.debt, 0); assert.equal(a.ticket, 0); assert.equal(see.truth, !n.fake); assert.equal(see.checkable, false);
  assert.throws(() => g.buyInfo(a, { source: 'advice' }), /현금이 부족/); // 투자한 것이 없으면 달아 둘 수 없습니다
});

test('준비 시간에 모자란 정보값은 달아 두고 들어오는 돈에서 먼저 갚는다', () => {
  const [g, a, b] = setup({ rumors: true }); g.openTrading();
  g.open(a, { asset: 'samsung', dir: 1, lev: 1, qty: 12500 }); assert.equal(a.cash, 0);
  assert.throws(() => g.buyInfo(a, { source: 'advice' }), /현금이 부족/); // 거래 시간에는 팔고 사면 됩니다
  turn(g, {}); const eq = g.equity(a); a.cash = 5e6; assert.equal(g.credit(a), 1e8 + 5e5);
  g.buyInfo(a, { source: 'advice' }); assert.equal(a.cash, 0); assert.equal(a.debt, 1.5e7); assert.equal(g.equity(a), eq + 5e6 - 2e7);
  const r = g.buyInfo(a, { source: 'rumor' }); g.verify(a, { id: r.id }); assert.equal(a.debt, 3.5e7); assert.equal(g.meView(a).debt, 3.5e7);
  g.givePrize({ to: [a.id], amount: 5e6 }); assert.equal(a.debt, 3e7); assert.equal(a.cash, 0);
  g.openTrading(); const o = a.positions[0]; g.sell(a, { position: o.id, qty: 100 }); assert.equal(a.debt, 2.2e7); assert.equal(a.cash, 0);
  turn(g, {}); a.ticket = 0; assert.equal(g.credit(a), 0); assert.throws(() => g.buyInfo(a, { source: 'rumor' }), /현금이 부족/); // 남아 있으면 더 달 수 없습니다
  g.openTrading(); g.sell(a, { position: o.id, qty: 1000 }); assert.equal(a.debt, 0); assert.equal(a.cash, 8e7 - 2.2e7);
  assert.equal(g.equity(b), 1e9);
  let left = 0; turn(g, {}); a.cash = 0; a.ticket = 0; for (const s of ['advice', 'rumor']) while (g.shopOf(a)[s].left) { try { const n = g.buyInfo(a, { source: s }); g.verify(a, { id: n.id }); } catch { left++; break; } }
  assert.ok(left && a.debt <= 1.1e8); // 한도가 있습니다
});

test('보낸 정보는 거래 시작 전까지만 취소하고, 거래된 정보는 취소하지 못한다', () => {
  const [g, a, b, c] = setup(); const [n, m] = g.s.news.filter((x) => x.scope === 'winner');
  g.sendNews({ id: n.id, to: [a.id, c.id], level: 2 }); g.makeOffer(a, { to: b.id, giveNews: n.id, wantCash: 1 });
  g.recallNews({ id: n.id, from: a.id }); assert.ok(!own(g, a).length); assert.equal(g.s.offers.at(-1).status, 'cancel'); assert.equal(own(g, c).length, 1);
  assert.throws(() => g.recallNews({ id: n.id, from: a.id }), /찾을 수/);
  g.sendNews({ id: m.id, to: [a.id], level: 2 }); g.makeOffer(a, { to: b.id, giveNews: m.id, wantCash: 1 }); g.answerOffer(b, { id: g.s.offers.at(-1).id, op: 'accept' });
  assert.throws(() => g.recallNews({ id: m.id, from: a.id }), /이미 다른/); assert.throws(() => g.recallNews({ id: m.id, from: b.id }), /거래로 받은/);
  g.sendHint({ message: '연습', to: [b.id] }); const h = g.s.news.at(-1); g.recallNews({ id: h.id, from: b.id }); assert.ok(!g.s.news.includes(h));
  g.openTrading(); assert.throws(() => g.recallNews({ id: n.id, from: c.id }), /시작하기 전/);
});

test('정보값은 지난 라운드를 마친 때의 자산에 비례하고 라운드 안에서는 그대로다', () => {
  const [g, a, b] = setup({ rumors: true, advicePct: 1.5, rumorPct: 0.7, checkPct: 0.5 });
  assert.equal(g.shopOf(a).advice.price, 1.5e7); assert.equal(g.shopOf(a).rumor.price, 7e6); assert.equal(g.meView(a).check.price, 5e6);
  b.cash = 2.345e9; turnAll(g); assert.equal(g.shopOf(b).advice.price, 3.5e7); assert.equal(g.shopOf(b).rumor.price, 1.6e7); // 앞 두 자리만 남깁니다
  g.buyInfo(b, { source: 'advice' }); g.givePrize({ to: [b.id], amount: 1e9 }); assert.equal(g.shopOf(b).advice.price, 3.5e7);
  a.hist.push(0); assert.equal(g.shopOf(a).advice.price, 0);
});
function turnAll(g) { g.openTrading(); g.close(); g.next(); }

test('이전 라운드 상위권은 정보 상점을 쉰다', () => {
  for (const [n, want] of [[5, 1], [19, 1], [20, 3]]) {
    const [g, ...ps] = setup({ rumors: true, topRest: true }, Array.from({ length: n }, (_, i) => '선수' + i));
    g.buyInfo(ps[0], { source: 'rumor' }); ps.forEach((p, i) => { p.cash = 1e9 - i * 1000; }); turnAll(g);
    assert.deepEqual(ps.filter((p) => g.resting(p)).map((p) => p.name), ps.slice(0, want).map((p) => p.name));
    const [top] = ps; const low = ps.at(-2); assert.throws(() => g.buyInfo(top, { source: 'rumor' }), /소문나서/);
    const r = g.buyInfo(low, { source: 'rumor' }); g.makeOffer(low, { to: top.id, giveNews: r.id, wantCash: 1 }); g.answerOffer(top, { id: g.s.offers.at(-1).id, op: 'accept' }); // 거래는 할 수 있습니다
    assert.throws(() => g.verify(top, { id: r.id }), /소문나서/); assert.equal(g.meView(top).inbox.at(-1).checkable, false);
    g.setSettings({ topRest: false }); g.buyInfo(top, { source: 'advice' }); g.setSettings({ topRest: true });
    top.cash = 1; turnAll(g); assert.ok(!g.resting(top));
  }
  const [g, ...ps] = setup({ rumors: true, topRest: true }); turnAll(g); assert.ok(ps.every((p) => !g.resting(p))); // 모두 같으면 쉬지 않습니다
});

test('위기 횟수: 한 번은 반드시, 설정한 확률로 두 번, 드물게 세 번', () => {
  const rng = seeded(3); const G = 4000;
  const counts = (settings) => { const c = {}; for (let i = 0; i < G; i++) { const g = new Game(null, rng); g.setSettings(settings); const p = g.planCrises(1); c[p.length] = (c[p.length] || 0) + 1;
    assert.ok(p[0] >= 2 && p.at(-1) <= g.total - 2 && p.every((r, k) => !k || r - p[k - 1] >= 2)); } return c; };
  const near = (n, want) => assert.ok(Math.abs(n / G - want) < 0.025, n / G + ' ' + want);
  for (const [years, perYear, p] of [[6, 2, 0.6], [3, 4, 0.3], [5, 3, 0.5]]) { const c = counts({ years, perYear }); near(c[1], 1 - p); near(c[2], p * (1 - p / 2)); near(c[3], p * p / 2); assert.equal(Object.keys(c).length, 3); }
  assert.deepEqual(counts({ crisisYearPct: 0 }), { 1: G }); assert.deepEqual(counts({ years: 1, perYear: 4 }), { 1: G }); near(counts({ years: 5, perYear: 4 })[3], 0.5);
  const g = new Game(); assert.equal(g.total, 12); assert.deepEqual([1, 2, 12].map((r) => g.label(r)), ['1년차 상반기', '1년차 하반기', '6년차 하반기']);
});

test('위기가 세 번 와도 모두 해소된다', () => {
  let three = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const g = new Game(null, seeded(seed)); g.setSettings({ crisisYearPct: 100 }); g.join('가'); g.start();
    while (g.s.phase !== 'finished') { g.openTrading(); g.close(); g.next(); }
    const c = g.s.news.filter((n) => n.crisis); const n = new Set(c.map((x) => x.crisis.name)).size; three += n === 3;
    assert.ok(n >= 2); for (const line of crisisLines(g)) assert.equal(line.at(-1).crisis.stage, 'end');
  }
  assert.ok(three > 5);
});

test('돌아보기: 위기, 쏠림, 라운드별 흐름을 끝난 뒤에만 정리한다', () => {
  const [g, ...ps] = setup({ rumors: true, crisisYearPct: 100 }, ['가', '나', '다', '라', '마', '바']); g.s.plan = [3, 7];
  assert.throws(() => g.setBoard({ view: 'recap' })); let flow;
  while (g.s.phase !== 'finished') {
    assert.equal(g.publicState().recap, null); g.openTrading();
    if (g.s.round === 2) { for (const p of ps) g.open(p, { asset: 'samsung', dir: 1, lev: 1, qty: 2000 }); g.open(ps[0], { asset: 'coke', dir: -1, lev: 1, qty: 1000 }); flow = g.flowItems(g.tradeFlow()); }
    if (g.s.round === 1) g.buyInfo(ps[1], { source: 'rumor' });
    g.close(); g.next();
  }
  const r = g.publicState().recap; for (const view of ['recap', 'stocks', 'crisis', 'crowd', 'result', 'rank', 'market']) g.setBoard({ view });
  assert.equal(r.rounds.length, 12); assert.deepEqual(r.crises.map((c) => c.from), [3, 7]); assert.ok(r.crises.every((c) => r.rounds[c.from - 1].market < 0 && c.rebound !== null && c.to > c.from + 1));
  const top = r.crowd[0]; assert.equal(top.asset, 'samsung'); assert.equal(top.buy, 6); assert.deepEqual([top.peak.round, top.peak.buy, top.peak.pct], [2, 6, flow[0].pct]);
  assert.equal(r.crowd.find((c) => c.asset === 'coke').short, 1); assert.equal(r.info.sold, 1); assert.deepEqual(r.rounds[2].events.map((e) => [e.no, e.stage]), [[1, 'start']]);
  assert.ok(Math.abs(r.rounds[1].market - M.STOCKS.reduce((t, a) => t + g.s.hist[a.id][2] / g.s.hist[a.id][1] - 1, 0) / 26) < 1e-9);
  const saved = JSON.stringify(r); delete g.s.flows; assert.equal(JSON.stringify(g.recap()), saved); // 기록이 없는 예전 저장 파일도 거래 내역으로 같은 값을 냅니다
  g.s.players = {}; assert.equal(g.recap().crowd.length, 0);
});

test('최종 순위는 시상식을 시작한 뒤에만 공개된다', () => {
  const [g, a] = setup({ showRanking: true, holdings: 'live' }, ['가', '나', '다']);
  while (g.s.phase !== 'finished') { g.openTrading(); if (g.s.round === 12) g.open(a, { asset: 'samsung', dir: 1, lev: 1, qty: 1000 }); g.close(); g.next(); }
  let p = g.publicState(); assert.equal(p.board.view, 'stocks');
  for (const k of ['ranking', 'awards', 'holdings', 'awardedAt']) assert.equal(p[k], null); assert.ok(p.recap);
  assert.ok(!g.s.feed.some((f) => f.type === 'leader' && f.round === 12)); assert.throws(() => g.setBoard({ view: 'rank' }));
  g.setBoard({ view: 'result' }); p = g.publicState(); assert.equal(p.ranking.length, 3); assert.ok(p.awards && p.holdings && p.awardedAt);
  const at = p.awardedAt; g.setBoard({ view: 'stocks' }); g.setBoard({ view: 'result' }); assert.equal(g.publicState().awardedAt, at);
  g.reset(true); assert.equal(g.s.awardedAt, undefined);
});

test('거짓 제보: 다른 사람이 산 거짓 정보만 가끔 알려 주고, 거래할 수 있다', () => {
  let tips = 0; let buys = 0; let sold = 0;
  for (let seed = 1; seed <= 400; seed++) {
    const g = new Game(null, seeded(seed)); const [a, b, c] = ['가', '나', '다'].map((n) => g.join(n)); g.setSettings({ falsePct: 0 }); g.start(); for (const p of [a, b, c]) p.cash = 1e12;
    const first = g.buyInfo(a, { source: 'rumor' }); assert.notEqual(first.kind, 'check'); // 산 사람이 없으면 나오지 않음
    const n = g.buyInfo(b, { source: 'advice' });
    if (!first.fake) { assert.notEqual(n.kind, 'check'); continue; }
    buys++; if (n.kind !== 'check') continue;
    tips++; assert.equal(n.of, first.id); const seen = g.meView(b).inbox.find((x) => x.id === n.id);
    assert.ok(seen.title.includes(first.title) && seen.personal && seen.paid > 0 && !g.levelOf(first, b.id));
    assert.ok(!g.meView(c).inbox.some((x) => x.id === n.id) && !g.truthKnown(first, a));
    g.makeOffer(b, { to: a.id, giveNews: n.id, wantCash: 1e6 }); assert.ok(!JSON.stringify(g.meView(a).offers).includes(first.title));
    g.answerOffer(a, { id: g.s.offers.at(-1).id, op: 'accept' }); assert.ok(g.truthKnown(first, a)); sold++;
    assert.ok(!g.tipsFor(b).length && !g.tipsFor(a).some((x) => x.id === first.id));
  }
  assert.ok(Math.abs(tips / buys - 0.2) < 0.07, tips + '/' + buys); assert.equal(sold, tips);
});

test('오보: 가격이 움직이지 않고, 진행자만 알고, 확인할 수 있고, 다음 라운드에 정정된다', () => {
  let rounds = 0; let wrong = 0; let games = 0; let tips = 0;
  for (let seed = 1; seed <= 120; seed++) {
    const g = new Game(null, seeded(seed * 31)); const a = g.join('가'); const b = g.join('나'); g.start(); games++;
    while (g.s.phase !== 'finished') {
      const pub = g.s.news.filter((n) => n.round === g.s.round && n.scope === 'public'); const bad = pub.filter((n) => n.fake); rounds++;
      assert.ok(bad.length <= 1); wrong += bad.length;
      if (bad.length) {
        const [n] = bad; const id = Object.keys(n.effects)[0]; if (M.STOCKS.some((x) => x.id === id)) assert.equal(g.effectOn(n, M.STOCKS.find((x) => x.id === id)), 0);
        assert.ok(!JSON.stringify([g.publicState(), g.meView(a)]).includes('"fake":true,"id":"' + n.id)); const shape = (x) => Object.keys(x).sort().join();
        const seen = g.publicState().bulletins; for (const x of seen.filter((x) => !x.crisis)) assert.equal(shape(x), shape(seen.find((y) => y.id === n.id)));
        const mine = g.meView(a).inbox; for (const x of mine.filter((x) => pub.some((y) => y.id === x.id && !y.crisis))) assert.equal(x.checkable, !a.rest); // 사실인 뉴스에도 똑같이 확인 단추가 있음
        if (!a.rest) { a.cash = 1e12; g.verify(a, { id: n.id }); assert.equal(g.meView(a).inbox.find((x) => x.id === n.id).truth, false); }
        if (!b.rest) { b.cash = 1e12; const t = g.buyInfo(b, { source: 'rumor' }); if (t.kind === 'check') { tips++; assert.equal(t.of, n.id); } }
      }
      g.openTrading(); g.close(); g.next();
      for (const n of bad) { assert.ok(g.publicState().news.find((x) => x.id === n.id).fake); assert.ok(g.s.feed.some((f) => f.text.includes('정정 보도') && f.text.includes(n.title))); }
    }
    assert.equal(g.publicState().recap.info.wrong, g.s.news.filter((n) => n.fake && n.scope === 'public').length);
  }
  assert.ok(wrong / games > 1.8 && wrong / games < 3.6, wrong / games); assert.ok(tips > 0);
  const [g] = setup({ falsePct: 0, rumors: true }, ['가']); assert.ok(g.meView(g.players()[0]).inbox.every((n) => !n.checkable)); // 오보가 없는 게임에는 확인 단추도 없음
  assert.throws(() => g.saveNews({ title: 'x', effects: { kb: 5 }, scope: 'winner', fake: true }), /언제나 사실/); g.saveNews({ title: '직접 쓴 오보', effects: { kb: 5 }, scope: 'public', source: 'news', fake: true });
  assert.ok(g.publicState().bulletins.some((n) => n.title === '직접 쓴 오보')); for (const v of [-1, 51, 'x']) assert.throws(() => g.setSettings({ falsePct: v }));
  const [h] = setup({ falsePct: 50 }, ['가']); assert.ok(h.meView(h.players()[0]).inbox.every((n) => !n.checkable)); // 정보 상점을 닫으면 확인도 닫힘
});

test('화면 파일에 같은 이름의 함수나 변수가 두 번 나오지 않는다', () => {
  const read = (f) => require('node:fs').readFileSync(require('node:path').join(__dirname, '../public', f), 'utf8');
  for (const page of ['player.js', 'board.js', 'admin.js']) {
    const names = ['candles.js', 'common.js', ...(page === 'player.js' ? ['tutorial.js'] : []), page].flatMap((f) => [...read(f).matchAll(/^(?:async )?(?:function|const|let) ([A-Za-z_$][\w$]*)/gm)].map((m) => m[1]));
    assert.deepEqual(names.filter((n, i) => names.indexOf(n) !== i), [], page);
  }
});

test('외국인·기관·개미: 꺼져 있으면 아무것도 바뀌지 않고, 켜면 방향만 먼저 알린다', () => {
  const run = (patch) => { let x = 7; const g = new Game(null, () => (x = (x * 16807) % 2147483647) / 2147483647); g.setSettings(patch); g.join('가'); g.start(); return g; };
  const off = run({ trend: 'off' }); assert.equal(off.s.trends, undefined); assert.deepEqual(off.publicState().trends, []);
  const g = run({ trend: 'on', years: 6 }); const hits = {}; const M = require('../lib/market');
  while (g.s.phase !== 'finished') {
    const r = g.s.round; const now = g.s.trends.filter((x) => x.round === r);
    assert.ok(now.length >= 1 && now.length <= 2); assert.equal(new Set(now.map((x) => x.group)).size, now.length);
    if (r === 1) assert.ok(now.every((x) => x.who !== 'ant'));
    for (const x of now) assert.ok(Math.abs(x.pct) >= 5.5 && Math.abs(x.pct) <= 8, x.pct);
    // 참가자에게 가는 내용 어디에도 이번 결과가 없어야 합니다
    assert.ok(g.publicState().trends.filter((x) => x.round === r).every((x) => !('pct' in x)));
    const a = M.STOCKS.find((s) => s.group === now[0].group); const withT = g.nextPrices()[a.id]; const keep = g.s.trends; g.s.trends = []; const without = g.nextPrices()[a.id]; g.s.trends = keep;
    if (Math.abs(withT / g.price(a.id)) < 1.85 && withT / g.price(a.id) > 0.42) assert.ok(Math.abs(withT / without - 1 - now[0].pct / 100) < 0.012);
    g.openTrading(); assert.ok(g.publicState().trends.filter((x) => x.round === r).every((x) => !('pct' in x)));
    g.close(); g.next(); assert.ok(g.publicState().trends.filter((x) => x.round === r).every((x) => 'pct' in x));
  }
  for (let i = 0; i < 400; i++) { g.s.round = 5; g.makeTrends(); }
  for (const x of g.s.trends) (hits[x.who] ??= []).push(x.up === x.pct > 0);
  for (const [k, l] of Object.entries(hits)) assert.ok(Math.abs(l.filter(Boolean).length / l.length - M.TRENDS[k].hit) < 0.12, k);
  assert.throws(() => g.setSettings({ trend: 'x' }));
  const old = new Game(JSON.parse(JSON.stringify({ ...off.s, trends: undefined }))); assert.deepEqual(old.publicState().trends, []);
});

test('한도 완화: 등수가 낮을수록 조금씩 늘고, 거래 중에는 바뀌지 않는다', () => {
  const g = new Game(null); g.setSettings({ capPct: 30, capEase: 20, guessPct: 0, falsePct: 0 }); const ps = '가나다라마바사아자차카'.split('').map((n) => g.join(n)); g.start();
  assert.ok(ps.every((p) => g.capOf(p) === 30)); // 첫 라운드는 모두 같습니다
  g.openTrading(); g.close(); g.next();
  ps.forEach((p, i) => { p.cash = 2e9 - i * 1e8; p.hist[p.hist.length - 1] = p.cash; });
  assert.deepEqual(ps.map((p) => g.capOf(p)), [30, 32, 34, 36, 38, 40, 42, 44, 46, 48, 50]);
  assert.equal(g.meView(ps[10]).capPct, 50); g.openTrading();
  const last = ps[10]; const buy = (p, part) => g.open(p, { asset: 'samsung', dir: 1, lev: 1, qty: Math.floor((g.equity(p) * part) / g.price('samsung')) });
  assert.throws(() => buy(ps[0], 0.31), /30%/); buy(ps[0], 0.29); assert.throws(() => buy(last, 0.51), /50%/); buy(last, 0.49);
  last.cash += 5e9; assert.equal(g.capOf(last), 50); // 거래 중에 자산이 바뀌어도 그대로입니다
  ps[5].hist[ps[5].hist.length - 1] = ps[4].hist.at(-1); assert.equal(g.capOf(ps[5]), g.capOf(ps[4]));
  g.setSettings({ capEase: 0 }); assert.ok(ps.every((p) => g.capOf(p) === 30));
  g.setSettings({ capPct: 90, capEase: 50 }); assert.equal(g.capOf(last), 100); g.setSettings({ capPct: 100 }); assert.equal(g.roomFor(last, 'samsung'), Infinity);
  assert.throws(() => g.setSettings({ capEase: 51 })); const solo = new Game(null); assert.equal(solo.capOf(solo.join('혼자')), 30);
});

test('오늘의 상: 기록대로 주고, 기록이 같으면 함께 받고, 너무 많이 같으면 주지 않는다', () => {
  const g = new Game(null); g.setSettings({ trend: 'off', falsePct: 0 }); const ps = '가나다라마바'.split('').map((n) => g.join(n)); g.start();
  while (g.s.phase !== 'finished') { g.openTrading(); g.close(); g.next(); }
  const flat = Array(13).fill(1e9); ps.forEach((p) => { p.hist = [...flat]; p.trades = []; p.positions = []; p.cash = 1e9; });
  assert.deepEqual(g.awards(), []); // 모두 같으면 아무 상도 없습니다
  const set = (p, at, v) => { for (let i = at; i <= 12; i++) p.hist[i] = v; p.cash = p.hist[12]; };
  ps.forEach((p, i) => set(p, 1, 2e9 - i * 1e8)); set(ps[5], 12, 1.95e9); // 6위에서 2위로
  ps[2].guessHits = ps[3].guessHits = 2; ps.slice(0, 4).forEach((p) => { p.bought = 3; });
  const by = Object.fromEntries(g.awards().map((a) => [a.title, a]));
  assert.deepEqual(by['역전의 명수'].players, ['바']); assert.match(by['역전의 명수'].text, /6위까지 밀렸다가 2위/);
  assert.deepEqual(by['막판 스퍼트'].players, ['바']); assert.deepEqual(by['족집게 예언가'].players, ['다', '라']);
  assert.equal(by['기적의 회복'], undefined); // 시작 금액 아래로 내려간 사람이 없습니다
  assert.equal(by['정보 수집가'], undefined); // 네 명이 같으면 주지 않습니다
  assert.deepEqual(by['아까운 4위'].players, ['다']); assert.match(by['아까운 4위'].text, /1\.0억 원/);
  g.s.news.push(...[1, 2].map((i) => ({ id: 'w' + i, round: 1, kind: 'stock', scope: 'winner', fake: false, title: '', effects: {}, all: 0, sent: { [ps[4].id]: 2, ...(i === 2 ? { [ps[0].id]: 2 } : {}) }, via: i === 2 ? { [ps[0].id]: '마' } : {} })));
  assert.deepEqual(g.awards().find((a) => a.title === '미니게임 강자'), { title: '미니게임 강자', players: ['마'], text: '승리자 뉴스를 2번 받았습니다' }); // 거래로 받은 것은 세지 않습니다
  assert.equal(g.publicState().awards, null); assert.throws(() => g.setBoard({ view: 'awards' }), /시상식/); g.setBoard({ view: 'result' }); assert.ok(g.publicState().awards.length); g.setBoard({ view: 'awards' });
});

test('외국인·기관·개미는 자동이면 10명 이하일 때만 나온다', () => {
  const g = new Game(null); for (let i = 0; i < 10; i++) g.join('사람' + i); assert.equal(g.publicState().settings.trending, true); g.start(); assert.ok(g.s.trends.length);
  g.join('열한째'); assert.equal(g.trending(), false); g.openTrading(); g.close(); g.next(); assert.ok(g.s.trends.every((x) => x.round === 1));
  g.setSettings({ trend: 'on' }); assert.equal(g.trending(), true); g.setSettings({ trend: 'off' }); assert.equal(g.trending(), false);
  assert.ok(!('trend' in g.publicState().settings) && !('winnerNews' in g.publicState().settings));
  const old = JSON.parse(JSON.stringify(g.s)); delete old.settings.trend; old.settings.trendPct = 0; const h = new Game(old); assert.equal(h.s.settings.trend, 'auto'); assert.ok(!('trendPct' in h.s.settings));
});

'use strict';
// 게임이 끝난 뒤의 시상과 돌아보기. 기록을 읽기만 하고 바꾸지 않습니다.
const M = require('./market');

const ASSET = Object.fromEntries(M.ASSETS.map((a) => [a.id, a]));
const avg = (l) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : 0);

// ---------- 오늘의 상 ----------
// 실제 기록으로만 정합니다. 기록이 같으면 함께 받고, 네 명 이상이거나 모두가 같으면 그 상은 주지 않습니다.
function awards(game) {
  const s = game.s; const ps = game.players(); const out = [];
  if (!ps.length) return out;
  const pct = (v) => `${v >= 0 ? '+' : ''}${(v * 100).toFixed(1)}%`;
  const money = (v) => (v >= 1e8 ? `${(v / 1e8).toFixed(1)}억` : `${Math.round(v / 1e4).toLocaleString('ko-KR')}만`) + ' 원';
  const ranking = game.ranking(); const last = ps[0].hist.length - 1;
  const steps = new Map(ps.map((p) => [p, p.hist.slice(1).map((v, i) => v / (p.hist[i] || 1) - 1)]));
  const traded = (p) => p.trades.filter((t) => t.type !== 'liquidated').length;
  const count = (test) => (p) => s.news.filter((n) => test(n, p)).length;
  // score가 undefined인 사람은 후보에서 빠집니다. 기록이 min보다 커야 상을 줍니다.
  const give = (title, score, text, min = 0) => {
    const list = ps.map((p) => [p, score(p)]).filter(([, v]) => Number.isFinite(v)); const best = Math.max(...list.map((x) => x[1]));
    const top = list.filter(([, v]) => v === best).map(([p]) => p);
    if (!list.length || best <= min || top.length > 3 || (ps.length > 1 && top.length === ps.length)) return;
    out.push({ title, players: top.map((p) => p.name), text: text(best, top[0]) });
  };

  // 따라잡기: 1라운드 뒤부터 가장 낮았던 등수와 마지막 등수를 견줍니다
  const rankAt = (p, r) => ps.filter((x) => x.hist[r] > p.hist[r]).length + 1;
  const low = new Map(ps.map((p) => [p, Math.max(...p.hist.slice(1).map((_, i) => rankAt(p, i + 1)))]));
  give('역전의 명수', (p) => low.get(p) - rankAt(p, last), (v, p) => `${low.get(p)}위까지 밀렸다가 ${rankAt(p, last)}위로 마무리`);
  // 시작 금액 아래로 내려가 본 사람만
  give('기적의 회복', (p) => { const bottom = Math.min(...p.hist); return bottom < p.hist[0] ? p.hist[last] / Math.max(1, bottom) - 1 : undefined; }, (v) => `가장 낮았던 때보다 ${pct(v)}`, 0.05);
  give('막판 스퍼트', (p) => steps.get(p).at(-1), (v) => `마지막 라운드에 ${pct(v)}`);
  give('한 방의 승부사', (p) => Math.max(...steps.get(p)), (v) => `한 라운드에 ${pct(v)}`);

  // 버티기
  const crises = [...new Set(s.news.filter((n) => n.crisis?.stage === 'start' && n.round <= last).map((n) => n.round))];
  give('위기에 강한 투자자', (p) => (crises.length && traded(p) ? crises.reduce((t, r) => t + steps.get(p)[r - 1], 0) / crises.length : undefined), (v) => `위기가 온 라운드에 ${crises.length > 1 ? '평균 ' : ''}${pct(v)}`, -Infinity);
  give('철벽 수비', (p) => (traded(p) >= 3 ? Math.min(...steps.get(p)) : undefined), (v) => `가장 나빴던 라운드도 ${pct(v)}`, -Infinity);
  give('꾸준한 투자자', (p) => steps.get(p).filter((v) => v > 0).length, (v) => `${last}라운드 중 ${v}라운드에 이익`);
  give('불굴의 투자자', (p) => p.liquidations, (v) => `강제 청산 ${v}번을 견뎠습니다`);

  // 정보
  give('미니게임 강자', count((n, p) => n.scope === 'winner' && !['hint', 'check'].includes(n.kind) && n.sent[p.id] && !n.via[p.id]), (v) => `승리자 뉴스를 ${v}번 받았습니다`);
  give('진실 탐정', count((n, p) => n.fake && n.verified?.[p.id]), (v) => `틀린 정보 ${v}건을 가려냈습니다`);
  give('정보 수집가', (p) => p.bought || 0, (v) => `상점에서 정보 ${v}건 구매`);
  give('정보통', (p) => p.hintDeals, (v) => `힌트 거래 ${v}번`);
  give('족집게 예언가', (p) => p.guessHits, (v) => `급등주를 ${v}번 맞혔습니다`);

  // 투자 습관
  const opened = (p, test = () => true) => p.trades.filter((t) => t.type === 'open' && test(t));
  give('분산의 달인', (p) => new Set(opened(p).map((t) => t.asset)).size, (v) => `${v}가지 종목에 투자`, 2);
  give('펀드 애호가', (p) => opened(p, (t) => ASSET[t.asset].type === 'fund').reduce((t, x) => t + x.amount, 0), (v) => `펀드에 ${money(v)} 투자`);
  give('하락장의 지배자', (p) => p.shortGain + p.positions.filter((o) => o.dir < 0).reduce((t, o) => t + game.posEquity(o) - o.margin, 0), (v) => `공매도로 ${money(v)} 수익`);
  give('손이 가장 빠른 투자자', traded, (v) => `거래 ${v}번`);
  give('롤러코스터', (p) => { const x = steps.get(p); const m = avg(x); return Math.sqrt(avg(x.map((v) => (v - m) ** 2))); }, () => '자산이 가장 크게 출렁였습니다');
  const [third, fourth] = [ranking[2], ranking[3]];
  if (fourth && fourth.equity < third.equity && fourth.equity > (ranking[4]?.equity ?? -1)) out.push({ title: '아까운 4위', players: [fourth.name], text: `3위와 ${money(third.equity - fourth.equity)} 차이` });

  const fav = {};
  for (const p of ps) for (const t of opened(p)) fav[t.asset] = (fav[t.asset] || 0) + t.amount;
  const loved = Object.entries(fav).sort((a, b) => b[1] - a[1])[0];
  if (loved) out.push({ title: '가장 사랑받은 종목', players: [ASSET[loved[0]].name], text: '투자금이 가장 많이 모였습니다', asset: true });
  return out;
}

// ---------- 돌아보기: 게임이 끝난 뒤 위기, 쏠림, 라운드별 흐름을 정리합니다 ----------
function recap(game) {
  const s = game.s; const ps = game.players(); const last = s.hist[M.STOCKS[0].id].length - 1;
  const ret = (id, a, b = a) => s.hist[id][b] / s.hist[id][a - 1] - 1; // a라운드 시작부터 b라운드 끝까지
  const market = (a, b = a) => avg(M.STOCKS.map((x) => ret(x.id, a, b)));
  const mine = (p, r) => p.hist[r] / (p.hist[r - 1] || 1) - 1;
  const order = (list, a) => list.map((x) => ({ asset: x.id, ret: ret(x.id, a) })).sort((x, y) => y.ret - x.ret);
  const flows = {}; // 예전 저장 파일에는 기록이 없어 거래 내역으로 다시 계산합니다
  for (let r = 1; r <= last; r++) flows[r] = s.flows?.[r] || game.flowItems(game.tradeFlow(r, true));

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

module.exports = { awards, recap };

'use strict';
let localAsset = '';
let local = null; // 상황판에서 직접 고른 화면. 진행자가 화면을 바꾸면 풀립니다.
let back = ''; // 결과창에서 종목을 눌렀을 때 돌아갈 탭
let turn = 0; let boardKey = ''; let reveal = 0; let revealTimers = [];
const NAMES = { auto: '자동', market: '시장 지도', chart: '그래프', rank: '순위', holdings: '투자 현황', flow: '매매 추세', news: '뉴스' }; // 게임을 진행하면서 보는 화면
const TITLE = { lobby: '참가자를 기다리고 있습니다', market: '한눈에 보는 시장 지도', chart: '종목 그래프', rank: '투자자 순위', holdings: '누가 어디에 투자했을까', flow: '사람들이 사고판 종목', news: '뉴스 속보', result: '최종 결과' };
const ROTATE = { briefing: ['news', 'market', 'flow', 'rank', 'chart'], trading: ['news', 'market', 'chart', 'rank', 'holdings'], closed: ['flow', 'holdings'], finished: Object.keys(RESULT) };
const rem = () => parseFloat(getComputedStyle(document.documentElement).fontSize);

function current() {
  const want = local || S.board.view;
  if (S.phase === 'lobby') return want === 'auto' ? 'lobby' : want;
  if ((want in RESULT && want !== 'rank') && S.phase !== 'finished') return 'market';
  if (S.phase === 'finished' && !S.ranking && (want === 'result' || AWARDED.includes(want))) return 'stocks'; // 시상식 전
  if (want !== 'auto') return want;
  const list = ROTATE[S.phase].filter((v) => (!['rank', 'result', 'awards'].includes(v) || S.ranking) && (v !== 'holdings' || (S.holdings && Object.keys(S.holdings).length)) && (v !== 'flow' || S.flow?.items.length) && (v !== 'news' || S.bulletins.length || (S.phase === 'briefing' && S.news.length)));
  return list[turn % list.length];
}
function onState(old) {
  const key = S.gameId + S.board.n;
  if (key !== boardKey) { boardKey = key; local = null; back = ''; turn = 0; revealTimers.forEach(clearTimeout); if (S.phase === 'finished') { if (S.board.view === 'result') startReveal(); else reveal = 3; } }
  if (old && old.phase !== S.phase) { turn = 0; if (S.phase === 'trading') beep(880, 0.25); if (S.phase === 'closed') beep(330, 0.7); }
  render();
}

const split = (n, per) => Math.max(1, Math.ceil(n / per));
const grid = (n, cols) => `grid-template-rows:repeat(${Math.ceil(n / cols)},minmax(0,${n <= 12 ? '4rem' : '1fr'}));grid-auto-columns:minmax(0,1fr);align-content:start`;

const V = {
  lobby: () => `<div class="view lobby"><div class="qr"><img src="/api/qr.svg?u=${encodeURIComponent(S.settings.joinUrl)}" alt="접속 QR 코드"></div><div class="stack" style="gap:1.6rem"><h1>휴대폰으로 찍고<br>${won(S.settings.startCash)}원을 받으세요</h1><div class="url">${esc(S.settings.joinUrl)}</div><h2 style="font-size:1.7rem">${S.players.length}명이 들어왔습니다</h2><div class="names">${S.players.slice(-60).map((p) => `<span>${esc(p.name)}</span>`).join('')}</div></div></div>`,
  market: () => `<div class="mapview"><div class="map" id="map"></div>${mapLegend()}</div>`,
  chart: () => {
    const a = ASSET[chartAsset()]; const v = lastRet(a.id);
    const who = S.holdings ? S.players.flatMap((p) => (S.holdings[p.id]?.items || []).filter((i) => i.asset === a.id).map((i) => ({ ...i, name: p.name }))).sort((x, y) => y.value - x.value) : [];
    const about = S.news.filter((n) => !n.fake && n.effects[a.id]).slice(-4).reverse();
    return `<div class="view" style="grid-template-columns:2.3fr 1fr"><section class="panel"><div class="row between"><h1 style="font-size:2.8rem">${esc(a.name)}</h1><div style="font-size:2.4rem;font-weight:800">${num(priceOf(a.id))}원 ${back ? `<span style="font-size:1.4rem;font-weight:400">게임 전체</span> ${delta(assetRet(a.id))}` : delta(v)}</div></div>${guide(a)}<div data-charttools>${chartTools()}</div><div class="fill" id="c1"></div><p class="muted" style="font-size:1.05rem" data-chartnote>${chartNote()}</p></section>
      <div class="view" style="grid-template-rows:1fr 1fr"><section class="panel"><h2>이 종목에 투자한 사람</h2>${who.slice(0, 9).map((w) => `<div class="row between" style="font-size:1.25rem"><span><b>${esc(w.name)}</b> ${posName(w)}</span><span>${won(w.value)}원</span></div>`).join('') || `<p class="muted" style="font-size:1.2rem">${S.phase !== 'finished' ? '아직 공개된 투자가 없습니다.' : S.ranking ? '끝까지 가지고 있던 사람이 없습니다.' : '시상식을 시작하면 공개됩니다.'}</p>`}${who.length > 9 ? `<p class="muted">외 ${who.length - 9}건</p>` : ''}</section>
      <section class="panel"><h2>지난 뉴스</h2>${about.map((n) => `<p style="font-size:1.2rem"><span class="muted">${roundName(n.round)}</span><br><b>${esc(n.title)}</b></p>`).join('') || '<p class="muted" style="font-size:1.2rem">아직 관련 뉴스가 없습니다.</p>'}</section></div></div>`;
  },
  rank: () => {
    if (!S.ranking) return '<p class="empty" style="font-size:2rem">순위는 게임이 끝나면 공개됩니다.</p>';
    const n = S.ranking.length; const cols = Math.min(4, split(n, 18)); const chart = cols < 3 && S.ranking[0]?.hist.length > 1;
    return `<div class="view" style="grid-template-columns:${chart ? (cols > 1 ? '1.7fr 1fr' : '1.1fr 1fr') : '1fr'}"><section class="panel"><div class="bcols" style="${grid(n, cols)}">${S.ranking.map((r) => rankRow(r, cols)).join('')}</div></section>${chart ? '<section class="panel"><h2>수익률 흐름</h2><div id="leg"></div><div class="fill" id="c2"></div></section>' : ''}</div>`;
  },
  holdings: () => {
    if (!S.holdings || !Object.keys(S.holdings).length) return `<p class="empty" style="font-size:2rem">${S.settings.holdings === 'off' ? '투자 현황은 게임이 끝나면 공개됩니다.' : '첫 거래가 마감되면 투자 현황이 나타납니다.'}</p>`;
    const list = (S.ranking || S.players).filter((p) => S.holdings[p.id]); const cols = Math.min(4, split(list.length, 25));
    return `<div class="view"><section class="panel"><div class="row between">${mixLegend()}<span class="muted" style="font-size:1.1rem">${S.settings.holdings === 'closed' && S.phase !== 'finished' ? '최근 마감 시점' : '실시간'}</span></div><div class="bcols" style="${grid(list.length, cols)}">${list.map((p) => `<div class="brow"><span class="nm" style="width:${cols > 2 ? 6.5 : 10}rem;font-size:${cols > 2 ? 1 : 1.25}rem">${esc(p.name)}</span>${mixBar(S.holdings[p.id])}</div>`).join('')}</div></section></div>`;
  },
  flow: () => {
    if (!S.settings.flowPct) return '<p class="empty" style="font-size:2rem">이번 게임에서는 매매 추세를 반영하지 않습니다.</p>';
    if (!S.flow?.items.length) return '<p class="empty" style="font-size:2rem">거래가 마감되면 사람들이 많이 사고판 종목이 나타납니다.</p>';
    const max = Math.max(...S.flow.items.map((f) => Math.abs(f.pct)), 0.1);
    const side = (dir, title) => { const list = S.flow.items.filter((f) => f.pct * dir > 0).slice(0, 7); return `<section class="panel"><h2>${title}</h2>${list.map((f) => `<div class="flowrow"><b class="nm">${esc(ASSET[f.asset].short)}</b><span class="flowbar"><i style="width:${(Math.abs(f.pct) / max) * 100}%;background:var(--${dir > 0 ? 'up' : 'down'})"></i></span><span class="n">${delta(f.pct / 100)}</span><small class="muted">${flowText(f)}</small></div>`).join('') || '<p class="muted" style="font-size:1.4rem">없습니다.</p>'}</section>`; };
    return `<div class="view" style="grid-template-rows:minmax(0,1fr) auto"><div class="view" style="grid-template-columns:1fr 1fr">${side(1, '사려는 사람이 몰린 종목')}${side(-1, '팔려는 사람이 몰린 종목')}</div><p style="font-size:1.3rem">${roundName(S.flow.round)} 거래이고, 공매도는 판 것으로 셉니다. 막대는 이 쏠림이 다음 가격에 준 영향이고, 뉴스의 영향은 따로 더해집니다.</p></div>`;
  },
  news: () => {
    const round = Math.max(0, ...S.news.map((n) => n.round));
    const card = (n, live) => `<article><div class="row"><span class="tag ${live ? 'gold' : ''}">${live ? '이번 라운드' : roundName(n.round)}</span>${sourceTag(n)}${crisisTag(n)}${wrongTag(n)}</div><h2>${esc(n.title)}</h2>${n.body ? `<p>${esc(n.body)}</p>` : ''}<div>${n.fake ? '' : effectChips(n.effects)}</div></article>`;
    const old = S.news.filter((n) => n.round === round).sort((a, b) => !!b.crisis - !!a.crisis || (b.source === 'news') - (a.source === 'news'));
    const live = trendsAt(S.round); const trend = live.length && S.phase !== 'finished' ? [`<article><div class="row"><span class="tag gold">이번 라운드</span><span class="tag">시장 움직임</span></div>${live.map((t) => `<h2>${trendTag(t)} ${trendText(t)}</h2>`).join('')}<p>외국인과 기관은 대체로 맞고, 개미는 자주 틀립니다.</p></article>`] : [];
    const list = [...S.bulletins.map((n) => card(n, true)), ...trend, ...(S.phase === 'trading' && S.bulletins.length ? [] : [...old.filter(misreport).map((n) => `<article class="fixed"><div class="row"><span class="tag">${roundName(n.round)}</span><span class="tag fixtag">정정 보도</span></div><h2>${esc(correction(n))}</h2><p>${CORRECTION}</p></article>`), ...old.filter((n) => !misreport(n)).map((n) => card(n))])].slice(0, 6); // 여섯 건까지만 보여 여유를 둡니다. 나머지는 휴대폰의 신문에 있습니다
    return list.length ? `<div class="view bnews ${list.length <= 4 ? 'few' : ''}">${list.join('')}</div>` : '<p class="empty" style="font-size:2rem">게임을 시작하면 전체 공개 뉴스가 나타납니다.</p>';
  },
  result: () => {
    const r = S.ranking; const step = (i, at) => (r[i] ? `<div class="step s${i + 1} ${reveal >= at ? '' : 'wait'}"><span class="big">${r[i].rank}</span><b>${esc(r[i].name)}</b><span class="sub">${won(r[i].equity)}원</span><span class="sub"><b>${pct(r[i].ret)}</b></span></div>` : '<div></div>');
    const rest = r.slice(3, 42); const cols = split(rest.length, 13); const done = reveal >= 3;
    return `<div class="view" style="grid-template-columns:1fr 1.25fr"><div class="view" style="grid-template-rows:minmax(0,1.25fr) minmax(0,1fr)"><div class="podium">${step(1, 2)}${step(0, 3)}${step(2, 1)}</div><section class="panel" ${done ? '' : 'style="visibility:hidden"'}><div class="row between"><h2>오늘의 상</h2><span class="muted">모두 ${S.awards.length}개는 ‘오늘의 상’ 화면에</span></div><div class="awards">${awardCards(spotlight())}</div></section></div>
      <div class="view" ${done ? '' : 'style="visibility:hidden"'}><div class="view" style="grid-template-rows:${rest.length ? 'minmax(0,1.3fr) minmax(0,1fr)' : '1fr'}"><section class="panel"><h2>수익률 그래프</h2><div id="leg"></div><div class="fill" id="c2"></div></section>${rest.length ? `<section class="panel"><div class="bcols" style="${grid(rest.length, cols)}">${rest.map((x) => rankRow(x, 4)).join('')}</div>${r.length > 42 ? '<p class="muted">43위부터는 ‘순위’ 화면에서 볼 수 있습니다.</p>' : ''}</section>` : ''}</div></div></div>`;
  },
  awards: () => `<div class="view awards all">${awardCards()}</div>`,
  stocks: () => `<div class="view" style="grid-template-rows:minmax(0,1fr) auto">${stockGrid()}<p style="font-size:1.2rem">${stockNote()}</p></div>`,
  crisis: () => {
    const one = crisisCards().split('</article>').filter((x) => x.includes('<article')); const n = S.recap.crises.length;
    if (!n) return '<p class="empty" style="font-size:2rem">이번 게임에는 위기가 없었습니다.</p>';
    return `<div class="view recap big n${n}" style="grid-template-columns:repeat(${n},minmax(0,1fr))">${S.recap.crises.map((c, i) => `<section class="panel">${one[i]}</article>${crisisSectors(c)}</section>`).join('')}</div>`;
  },
  crowd: () => {
    if (!S.recap.crowd.length) return '<p class="empty" style="font-size:2rem">거래한 종목이 없습니다.</p>';
    const one = crowdRows(8).split('</article>').filter((x) => x.includes('<article'));
    return `<div class="view" style="grid-template-rows:minmax(0,1fr) auto"><div class="crowdgrid recap">${S.recap.crowd.map((c, i) => `<button class="panel" data-do="asset" data-id="${c.asset}">${one[i]}</article>${spark(c.asset)}</button>`).join('')}</div><p style="font-size:1.2rem">사람들의 매매가 가격을 많이 움직인 순서입니다. 누르면 자세한 그래프가 나옵니다. ${infoLine()}</p></div>`;
  },
  recap: () => {
    const rs = S.recap.rounds;
    return `<div class="view"><section class="panel"><div class="flowtable" style="--n:${rs.length};font-size:${rs.length > 15 ? 1.1 : 1.25}rem"><div class="fr head"><span>라운드</span><span>그때의 소식</span><span class="n">주식 평균</span><span>가장 오른 종목</span><span>가장 내린 종목</span><span>가장 몰린 종목</span><span class="n">참가자 평균</span></div>${rs.map((r) => `<div class="fr ${r.events.length ? 'cr' : ''}"><b>${roundName(r.round)}</b>${roundNews(r, rs.length > 12)}<span class="n">${delta(r.market)}</span><span class="cut">${shortName(r.up.asset)} ${delta(r.up.ret)}</span><span class="cut">${shortName(r.down.asset)} ${delta(r.down.ret)}</span><span class="cut">${r.crowd ? `${shortName(r.crowd.asset)} ${S.settings.flowPct ? delta(r.crowd.pct / 100) : ''}` : ''}</span><span class="n">${delta(r.people)}</span></div>`).join('')}</div>
      ${S.settings.flowPct ? '<p style="font-size:1.2rem">몰린 종목의 숫자는 사람들의 매매가 가격에 준 영향입니다.</p>' : ''}</section></div>`;
  },
};
// 시상식 옆에는 단상에 오르지 못한 사람의 상을 먼저 보여 줍니다
function spotlight() {
  const podium = new Set(S.ranking.slice(0, 3).map((r) => r.name)); const seen = new Set();
  const score = (a) => (a.asset ? 3 : a.players.every((n) => podium.has(n)) ? 2 : a.players.every((n) => seen.has(n)) ? 1 : 0);
  const list = S.awards.map((a) => { const s = score(a); a.players.forEach((n) => seen.add(n)); return [s, a]; });
  return list.sort((x, y) => x[0] - y[0]).slice(0, 6).map((x) => x[1]);
}
const rankRow = (r, cols) => `<div class="brow" style="font-size:${cols > 2 ? 1.1 : cols > 1 ? 1.25 : 1.5}rem"><b style="width:2.2rem;text-align:right">${r.rank}</b><span class="nm grow">${esc(r.name)}</span>${r.move && S.phase !== 'finished' && cols < 3 ? `<span class="muted" style="font-size:.8em">${r.move > 0 ? '↑' : '↓'}${Math.abs(r.move)}</span>` : ''}${cols < 4 ? `<span class="n">${won(r.equity)}원</span>` : ''}<span class="n" style="min-width:5.2em">${delta(r.ret)}</span></div>`;
function chartAsset() {
  if (local === 'chart' && localAsset) return localAsset;
  if (S.board.asset && !local) return S.board.asset;
  const list = META.assets.map((a) => a.id).sort((a, b) => Math.abs(lastRet(b)) - Math.abs(lastRet(a)));
  return list[turn % list.length];
}
function startReveal() {
  revealTimers.forEach(clearTimeout); reveal = 0;
  revealTimers = [1, 2, 3].map((n) => setTimeout(() => { reveal = n; beep([392, 523, 784][n - 1], n === 3 ? 0.9 : 0.35); if (current() === 'result') render(); }, n * (REVEAL / 3)));
}

function render() {
  const v = current();
  const sel = local || S.board.view; const over = S.phase === 'finished'; const detail = over && v === 'chart' && back;
  const results = over && (detail || v in RESULT); // 결과창인지, 끝난 뒤 진행 화면을 다시 보는 중인지
  const on = detail ? back : v;
  $('#top').innerHTML = results ? `<h1>결과</h1>${v === 'result' && reveal < 3 ? '<span class="st">시상식</span>' : `<nav class="restabs">${Object.entries(RESULT).filter(([k]) => S.ranking || !AWARDED.includes(k)).map(([k, t]) => `<button ${k === 'result' && !S.ranking ? 'disabled title="진행자가 시상식을 시작하면 열립니다"' : ''} class="${on === k ? 'on' : ''}" aria-pressed="${on === k}" data-do="view" data-k="${k}">${t}</button>`).join('')}</nav>`}` : `<h1>${S.phase === 'finished' ? '게임 종료' : S.round ? esc(S.label) : '주식 게임'}</h1><span class="st">${S.round && S.phase !== 'finished' ? `${S.total}라운드 중 ${S.round}번째, ${PHASE[S.phase]}` : ''}</span><span class="st" style="color:var(--ink);font-weight:700">${TITLE[v]}</span>${over ? '<button class="btn gold" style="margin-left:auto;font-size:1.3rem" data-do="view" data-k="stocks">결과창으로 돌아가기</button>' : ''}${over ? '' : [false, true].map((done) => { const l = S.crises.filter((c) => c.over === done); return l.length ? `<span class="crisisbar ${done ? 'over' : ''}">${done ? '위기 해소' : `위기 ${l.length > 1 ? `${l.length}개 ` : ''}진행 중`}: ${esc(l.map((c) => c.name).join(', '))}</span>` : ''; }).join('')}<span class="clock" data-clock></span>`;
  const f = S.feed.slice(-3).reverse().map((x) => x.text);
  $('#feed').textContent = f.length ? f.join('   /   ') : '게임에 나오는 가격과 뉴스는 모두 지어낸 내용입니다.';
  $('#views').innerHTML = results ? (detail ? `<button class="btn gold" data-do="view" data-k="${back}">${RESULT[back]}으로 돌아가기</button>` : '') + '<button class="btn" data-do="view" data-k="market">진행 화면 보기</button>' : Object.entries(NAMES).filter(([k]) => !over || !(['auto', 'rank'].includes(k) || (k === 'holdings' && !S.holdings))).map(([k, t]) => `<button class="btn ${sel === k ? 'on' : ''}" data-do="view" data-k="${k}">${t}</button>`).join('');
  tickBoard();
  // 결과 화면은 단상이 자연스럽게 올라오도록 클래스만 바꿉니다
  const key = v + S.gameId + S.round;
  if (v === 'result' && $('#stage').dataset.key === key && $('.podium')) {
    [[2, 1], [0, 2], [1, 3]].forEach(([i, at]) => $$('.podium>.step')[i]?.classList.toggle('wait', reveal < at));
    if (S.ranking.length < 3) $$('.podium>.step').forEach((e) => e.classList.toggle('wait', reveal < 3));
    if (reveal >= 3) $$('#stage [style*="visibility"]').forEach((e) => { e.style.visibility = ''; });
  } else { $('#stage').innerHTML = V[v](); $('#stage').dataset.key = key; draw(); }
}
DO.asset = ({ id }) => {
  const v = current(); back = S.phase === 'finished' && ['stocks', 'crowd'].includes(v) ? v : '';
  if (back) chartLook.range = 'all'; // 결과창에서는 게임 전체 기간을 먼저 보여 줍니다
  local = 'chart'; localAsset = id; $('#stage').dataset.key = ''; render();
};
DO.group = () => {};
DO.view = ({ k }) => { local = k; localAsset = ''; back = ''; turn = 0; revealTimers.forEach(clearTimeout); reveal = 3; // 시상식 연출은 진행자가 띄울 때만 합니다
  $('#stage').dataset.key = ''; render(); };
function draw() {
  const size = Math.max(11, rem() * 1.15);
  if ($('#map')) marketMap($('#map'), { head: rem() * 1.15, max: rem() * 2.3, min: rem() * 0.85, gap: rem() * 1.1 });
  const c1 = $('#c1');
  if (c1) priceChart(c1, { id: chartAsset(), height: c1.clientHeight, size });
  const c2 = $('#c2');
  if (c2) {
    const list = S.ranking.slice(0, 3).map((r, i) => ({ name: r.name, values: r.hist.map((v) => v / r.hist[0] - 1), color: COLORS[i] }));
    $('#leg').innerHTML = legend([...list, ...(S.ranking.length > 3 ? [{ name: '나머지 참가자', color: '#b3becf' }] : [])]);
    lineChart(c2, { series: [...list, ...S.ranking.slice(3).map((r) => ({ values: r.hist.map((v) => v / r.hist[0] - 1) }))], labels: roundLabels(S.ranking[0].hist.length), fmt: (v) => pct(v), axis: (v) => pct(v, 0), base: 0, height: c2.clientHeight, size });
  }
  fitMix($('#stage'));
}

let lastSec = null;
function tickBoard() {
  if (!S) return;
  const s = paintClock(); const show = s !== null && S.endsAt && s <= 10 && s > 0;
  $('#count').hidden = !show;
  if (show && s !== lastSec) { $('#count').textContent = s; beep(s <= 3 ? 740 : 520, 0.1); }
  lastSec = s;
}
let audio = null;
function beep(hz, len) {
  if (!audio) return;
  const o = audio.createOscillator(); const g = audio.createGain(); const t = audio.currentTime;
  o.frequency.value = hz; o.type = 'triangle'; g.gain.setValueAtTime(0.25, t); g.gain.exponentialRampToValueAtTime(0.001, t + len);
  o.connect(g).connect(audio.destination); o.start(t); o.stop(t + len);
}
$('#sound').onclick = (e) => { if (audio) { audio.close(); audio = null; } else { audio = new AudioContext(); beep(660, 0.2); } e.target.textContent = audio ? '소리 끄기' : '소리 켜기'; };
$('#full').onclick = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen());
function react({ emoji, name }) {
  if ($$('.floater').length > 25) return;
  const d = document.createElement('div');
  d.className = 'floater'; d.style.left = 5 + Math.random() * 85 + 'vw';
  d.innerHTML = `${esc(emoji)}<small>${esc(name)}</small>`;
  document.body.append(d); setTimeout(() => d.remove(), 3500);
}
setInterval(tickBoard, 200);
setInterval(() => { if (S && S.phase !== 'lobby' && !back && !['market', 'result'].includes(local || S.board.view)) { turn++; const v = local || S.board.view; if (v === 'auto' || v === 'chart') render(); } }, 12000);
let rs; addEventListener('resize', () => { clearTimeout(rs); rs = setTimeout(() => { if (S) { $('#stage').dataset.key = ''; render(); } }, 150); });
loadMeta().then(() => connect('board', '', { state: onState, react }), () => { $('#stage').innerHTML = '<p class="empty">서버에 연결할 수 없습니다. 새로고침해 주세요.</p>'; });

'use strict';
// 한 브라우저에서 여러 명을 시험하려면 주소 뒤에 ?p=2 처럼 번호를 붙이세요.
const SLOT = 'stock-token' + (new URLSearchParams(location.search).get('p') || '');
let token = localStorage.getItem(SLOT);
let tab = 'market'; let look = 'map'; let composing = false; let renderLater = false; let warned = 0; let order = null; let deal = null; let seenHints = null;
const cmd = (action, body = {}) => api('player', { action, ...body }, token);
const NICK = [['단타하는', '존버하는', '떡상하는', '물타는', '눈치 빠른', '배짱 두둑한', '꿈꾸는', '전설의'], ['황소', '곰', '개미', '호랑이', '고래', '수달', '부엉이', '너구리']];
const randomNick = () => NICK.map((l) => l[Math.floor(Math.random() * l.length)]).join(' ');

// ---------- 접속 ----------
function joinScreen(msg = '', name = '', code = false) {
  S = null;
  const shades = ['#cc2437', '#f2a3a9', '#1550c8', '#e6ebf4', '#86b4f6', '#ffc93c'];
  $('#app').innerHTML = `<form class="join" id="joinform"><div class="wall" aria-hidden="true">${[0, 1, 3, 4, 0, 5, 2, 0, 4, 1, 3, 0].map((i) => `<i style="background:${shades[i]}"></i>`).join('')}</div>
    <div><h1>주식 게임</h1><p class="muted">다음 뉴스를 먼저 아는 사람이 이깁니다.</p></div>
    <label>닉네임<input name="name" maxlength="12" autocomplete="off" required value="${esc(name)}"></label>
    <label ${code ? '' : 'hidden'} id="codebox">재접속 코드<input name="code" inputmode="numeric" maxlength="4" autocomplete="off"></label>
    ${msg ? `<p class="up" role="alert">${esc(msg)}</p>` : ''}
    <div class="stack"><button class="btn main wide">게임 참가하기</button><button type="button" class="btn wide" data-do="nick">닉네임 추천받기</button></div></form>`;
  $('#joinform').onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    try {
      ({ token } = await api('join', { name: f.get('name'), code: f.get('code') }));
      localStorage.setItem(SLOT, token);
      if (!f.get('code')) store.set('tour', ''); // 새 닉네임이면 튜토리얼을 다시 보여 줍니다
      begin();
    } catch (err) { joinScreen(err.message, f.get('name'), code || /코드/.test(err.message)); }
  };
}
DO.nick = () => { $('#joinform input[name=name]').value = randomNick(); };
function begin() {
  seenHints = null;
  connect('player', token, { state: onState, fail: (m) => { localStorage.removeItem(SLOT); closeSheet(); joinScreen(token ? m : ''); } });
}

let holdTimer;
function onState(old) {
  // 상황판에서 1위까지 발표될 때까지 휴대폰에는 순위를 띄우지 않습니다
  clearTimeout(holdTimer); const wait = S.awardedAt ? S.awardedAt + REVEAL + 700 - S.now : 0;
  if (wait > 0) { const { ranking, awards, holdings } = S; Object.assign(S, { ranking: null, awards: null, holdings: null }); holdTimer = setTimeout(() => { Object.assign(S, { ranking, awards, holdings }); render(); }, wait); }
  if (old && old.gameId !== S.gameId) { closeSheet(); order = deal = null; seenHints = null; old = null; }
  const ids = new Set(S.me.inbox.map((n) => n.id + ':' + n.level));
  if (seenHints) {
    const fresh = S.me.inbox.filter((n) => !n.open && !seenHints.has(n.id + ':' + n.level));
    if (fresh.length) { toast(`${fresh.at(-1).personal ? '나에게만 온 정보' : '전체 공개 뉴스'}: ${fresh.at(-1).title}`); navigator.vibrate?.([80, 60, 80]); }
  }
  seenHints = ids;
  if (old) {
    const had = new Set(old.me.offers.map((o) => o.id));
    const mine = Object.fromEntries(old.me.offers.map((o) => [o.id, o.status]));
    for (const o of S.me.offers) {
      if (!had.has(o.id) && !o.mine) { toast(`${o.other}님이 힌트 거래를 요청했습니다`); navigator.vibrate?.(120); }
      if (o.mine && mine[o.id] === 'wait' && o.status === 'done') toast(`${o.other}님이 거래를 수락했습니다`);
      if (o.mine && mine[o.id] === 'wait' && o.status === 'reject') toast(`${o.other}님이 거래를 거절했습니다`, true);
    }
    if (old.phase === 'briefing' && S.phase === 'trading') toast('거래가 시작됐습니다');
    if (old.phase === 'trading' && S.phase === 'closed') { toast('거래가 마감됐습니다'); if (!touring()) closeSheet(); order = null; }
  }
  if (old && old.phase === 'briefing' && S.phase === 'trading' && order && order.tab === 'info') order.tab = 'order';
  render();
  if (!old && (!level || !store.get('tour'))) welcome();
  if (order && $('#sheet').open && old && (old.phase !== S.phase || old.me.cash !== S.me.cash || old.me.guess !== S.me.guess || JSON.stringify(old.me.positions) !== JSON.stringify(S.me.positions))) assetSheet();
  if (old && S.me.hist.length > old.me.hist.length && !touring()) settle();
}

// ---------- 화면 ----------
function render() {
  // 한글을 입력하는 도중에는 화면을 다시 그리지 않습니다
  if (composing && document.activeElement?.id === 'search') { renderLater = true; return; }
  composing = false; renderLater = false;
  const typing = document.activeElement?.id === 'search' ? document.activeElement.selectionStart : null; const chipsAt = $('#chips')?.scrollLeft || 0;
  const m = S.me;
  const ret = m.equity / m.hist[0] - 1;
  const y = scrollY;
  const waiting = m.offers.filter((o) => !o.mine && o.status === 'wait').length;
  $('#app').innerHTML = `<div class="phone"><header class="head"><div class="row between"><div><b>${S.phase === 'lobby' || S.phase === 'finished' ? PHASE[S.phase] : esc(S.label)}</b> <span class="small">${S.phase === 'lobby' || S.phase === 'finished' ? '' : `${S.round}/${S.total} ${PHASE[S.phase]}`}</span></div><span class="clock" data-clock></span></div>
    <div class="row between"><div><div class="total">${won(m.equity)}원</div><div class="small">${delta(ret)}<span class="flat">&ensp;현금 ${won(m.cash)}원</span></div></div>
    ${S.phase === 'trading' ? `<button class="btn tiny ${m.ready ? 'on' : ''}" data-do="ready">${m.ready ? '거래 완료함' : '거래 완료'}</button>` : `<button class="btn tiny" data-do="profile">${esc(m.name)}</button>`}</div></header>
    <div class="stack" id="body">${crisisBars()}${S.phase === 'finished' && tab === 'market' ? resultTab() : { market: marketTab, mine: mineTab, hints: hintsTab, rank: rankTab }[tab]()}</div></div>
    <nav class="tabs">${[['market', S.phase === 'finished' ? '결과' : '시장'], ['mine', '내 투자'], ['hints', '힌트'], ['rank', '순위']].map(([k, t]) => `<button class="${tab === k ? 'on' : ''}" data-do="tab" data-k="${k}" ${tab === k ? 'aria-current="page"' : ''}>${t}${k === 'hints' && waiting ? `<b>${waiting}</b>` : ''}</button>`).join('')}</nav>`;
  if ($('#chips')) $('#chips').scrollLeft = chipsAt;
  if (typing !== null && $('#search')) { $('#search').focus(); $('#search').setSelectionRange(typing, typing); }
  scrollTo(0, y); paintClock(); charts();
}
DO.tab = ({ k }) => { tab = k; render(); scrollTo(0, 0); };
DO.ready = () => act(() => cmd('ready', { on: !S.me.ready }));

const PHASE_TIP = {
  lobby: '진행자가 게임을 시작하면 투자할 수 있습니다. 그동안 종목을 살펴보세요.',
  briefing: '지금은 거래 준비 시간입니다. 미니게임에서 이기면 다음 뉴스를 먼저 받습니다.',
  closed: '거래가 마감됐습니다. 곧 가격이 바뀝니다.',
};
// 사람들이 많이 사고판 종목
const flowRow = (f) => `<div class="row between"><span><b>${esc(ASSET[f.asset].name)}</b><br><span class="small muted">${flowText(f)}</span></span>${delta(f.pct / 100)}</div>`;
const flowTop = () => [1, -1].flatMap((d) => (S.flow?.items || []).filter((f) => f.pct * d > 0).slice(0, 2)); // 많이 산 종목 2개, 많이 판 종목 2개
const flowCard = () => (flowTop().length ? `<section class="card stack"><h3>이번 라운드 매매 추세</h3>${flowTop().map(flowRow).join('')}<p class="small muted">공매도는 판 것으로 셉니다. 이 쏠림이 다음 가격에 더해집니다. 뉴스의 영향은 따로 반영됩니다.</p></section>` : '');
function guessCard() {
  if (!S.settings.guessPct || !['briefing', 'trading'].includes(S.phase)) return '';
  const g = S.me.guess;
  return `<div class="card row between"><div class="grow"><b>급등주 맞히기</b><div class="small muted">${g ? `${esc(ASSET[g].name)}을(를) 골랐습니다. 마감 전까지 바꿀 수 있습니다.` : `상승률 3위 안에 들 종목을 고르면 ${won(S.settings.startCash * S.settings.guessPct / 100)}원을 받습니다.`}</div></div><button class="btn tiny" data-do="guessOpen">${g ? '바꾸기' : '고르기'}</button></div>`;
}
DO.guessOpen = () => {
  order = null;
  openSheet(`<div class="stack"><h2>가장 많이 오를 종목은?</h2><div class="assets">${META.assets.filter((a) => a.type === 'stock').map((a) => `<button class="asset" data-do="guess" data-id="${a.id}"><b>${esc(a.name)}</b><span></span><span>${S.me.guess === a.id ? '선택함' : ''}</span></button>`).join('')}</div><button class="btn" data-do="close">닫기</button></div>`);
};
DO.guess = async ({ id }) => { if (await act(() => cmd('guess', { asset: id }), `${ASSET[id].name}, 행운을 빕니다`)) closeSheet(); };

// ---------- 눈높이와 관심 종목 (기기에 저장) ----------
const store = { get: (k) => localStorage.getItem(SLOT + ':' + k), set: (k, v) => localStorage.setItem(SLOT + ':' + k, v) };
const risky = () => (S.settings.leverage ? '공매도와 레버리지' : '공매도');
const LEVELS = {
  new: ['주식이 처음이에요', () => `업종별 목록과 쉬운 설명으로 시작합니다. ${risky()}는 숨겨 둡니다.`],
  mid: ['조금 해 봤어요', () => `시장 지도로 시작합니다. ${risky()}는 필요할 때 켤 수 있습니다.`],
  pro: ['잘 알아요', () => `많이 움직인 순서의 목록으로 시작하고, ${risky()}를 바로 씁니다.`],
};
let level = store.get('level'); let expert = store.get('expert') === '1';
let watch = new Set(JSON.parse(store.get('watch') || '[]'));
const pick = { group: 'all', region: '', risk: '', sort: '', q: '' };
const opened = new Set();
look = store.get('look') || 'map';

// ---------- 튜토리얼: 닉네임을 정한 뒤 한 번 나오고, 도움말에서 다시 볼 수 있습니다 ----------
let tour = null; // { step, buy }
const touring = () => $('#sheet').open && !!$('#sheet .tour');
const factors = () => [
  ['뉴스', '크게', '가장 중요해요. 회사 뉴스 하나에 보통 10~25%쯤 움직여요. 거래가 끝난 뒤 가격에 반영돼요.' + (S.settings.falsePct ? ' 공개 뉴스는 가끔 오보라서 가격이 안 움직일 때도 있어요.' : '')],
  ['같은 분야', '조금', '한 회사의 소식은 비슷한 회사에도 번져요. SK하이닉스가 좋으면 삼성전자도 오르기 쉬워요.'],
  ...(S.settings.flowPct ? [['사람들의 매수·매도', `최대 ${S.settings.flowPct}%`, '많은 참가자가 사면 오르고, 많이 팔면 내려요. 마감 때 모아서 다음 라운드 시작 가격에 반영해요.']] : []),
  ['위기', '아주 크게', '전염병이나 금융위기가 오면 주식 대부분이 내려요. 여파가 이어지다가 해소 소식이 나오면 반등해요.'],
  ['작은 흔들림', '조금', '뉴스가 없어도 가격은 조금씩 움직여요. ‘변동 큼’ 종목일수록 많이 흔들려요.'],
];
const factorList = () => `<div class="factors">${factors().map(([t, s, d]) => `<div><div class="row between"><b>${t}</b><span class="tag">${s}</span></div><p class="small">${d}</p></div>`).join('')}</div>`;
const newsText = () => (S.settings.falsePct ? '미니게임에서 이겨 받은 뉴스는 <b>언제나 사실</b>이에요. 모두에게 공개되는 뉴스에는 <b>가끔 오보</b>가 있고, 다음 라운드에 정정 보도가 나와요.' : '미니게임에서 이기면 받아요. 모두에게 공개되는 뉴스도 있어요. <b>언제나 사실</b>이에요.');
const SOURCE_TEXT = {  advice: '상점에서 사요. <b>대체로 맞지만</b> 다섯 번에 한 번쯤 틀려요.', rumor: '상점에서 싸게 사요. <b>절반쯤은 거짓</b>이에요.' };
const sourceList = () => `<div class="factors">${Object.keys(SOURCE).map((k) => `<div>${sourceTag({ source: k })}<p class="small">${k === 'news' ? newsText() : SOURCE_TEXT[k]}</p></div>`).join('')}</div><p class="small">틀린 정보로는 가격이 움직이지 않고, 라운드가 끝나면 정체가 밝혀져요. <b>${won(S.me.check.price)}원</b>을 내면 산 정보${S.settings.falsePct ? '나 공개 뉴스' : ''}가 사실인지 미리 확인할 수 있고, 지난 라운드 꼴찌는 정보 하나를 확인 결과까지 무료로 받아요.</p><p class="small"><b>부자일수록 정보를 얻기 어려워요.</b> 가진 자산이 많을수록 정보를 얻는 데 더 많은 돈이 들어요.${S.settings.topRest ? ' 큰손으로 소문나면 경쟁자들이 정보를 팔지 않아서 다음 라운드에는 상점을 쓸 수 없어요.' : ''}</p>`;
const sourceStep = () => `<h2>정보를 얻는 방법</h2><p>미니게임에서 이기거나, ‘힌트’ 화면의 <b>정보 상점</b>에서 사거나, 다른 사람과 거래해요. 산 정보에는 거짓이 섞여 있어요.</p>${sourceList()}`;
const capText = () => (S.settings.capPct < 100 ? `한 종목에는 내 자산의 ${S.settings.capPct}%까지만 넣을 수 있어요. ` : '');
const liqTable = () => (S.settings.leverage ? `<table><tr><th>투자 방법</th><th>강제 청산되는 때</th></tr><tr><td>1배로 사기</td><td>없음</td></tr><tr><td>2배로 사기</td><td><span class="down">▼ 40%쯤 내리면</span></td></tr><tr><td>공매도 1배</td><td><span class="up">▲ 80%쯤 오르면</span></td></tr><tr><td>공매도 2배</td><td><span class="up">▲ 40%쯤 오르면</span></td></tr></table>` : '<table><tr><th>투자 방법</th><th>강제 청산되는 때</th></tr><tr><td>사기</td><td>없음</td></tr><tr><td>공매도</td><td><span class="up">▲ 80%쯤 오르면</span></td></tr></table>');
const TOUR = [
  () => `<h2>${esc(S.me.name)}님, 반가워요</h2><p>${won(S.settings.startCash)}원으로 투자해서 마지막에 <b>자산이 가장 많은 사람</b>이 이겨요. 모두 ${S.total}라운드이고, 라운드마다 이렇게 진행돼요.</p>
    <ol class="steps"><li><b>준비</b><br>미니게임을 해요. 이기면 남들이 모르는 뉴스를 받아요.</li><li><b>거래</b><br>공개된 뉴스를 보고 시간 안에 사고팔아요. 이때 가격은 멈춰 있어요.</li><li><b>결과</b><br>라운드가 넘어가면 가격이 바뀌고 이익과 손해가 정해져요.</li></ol>`,
  () => {
    const b = tour.buy;
    return `<h2>한 번 연습해 볼까요?</h2><p class="small muted">연습이라 실제 돈은 쓰지 않아요.</p><div class="own"><b class="small">뉴스</b><h3>연습전자, 새 휴대폰 예약 폭주</h3></div>
    <div class="row between"><b>연습전자</b><b>${b === undefined ? '10,000원' : `11,500원 ${delta(0.15)}`}</b></div>
    ${b === undefined ? '<p>좋은 소식이네요. 어떻게 할까요?</p><button class="btn buy" data-do="tourBuy" data-v="1">1억원어치 사기</button><button class="btn" data-do="tourBuy" data-v="">사지 않고 지켜보기</button>'
      : `<p>${b ? `라운드가 넘어가자 1억원이 <b>1억 1,500만원</b>이 됐어요. ${signedWon(15e6)}을 벌었어요.` : '라운드가 넘어가자 가격이 올랐어요. 샀다면 1억원이 1억 1,500만원이 됐을 거예요.'}</p>
      <div class="guide"><b>왜 올랐을까요?</b><div class="row between"><span>좋은 뉴스</span>${delta(0.12)}</div><div class="row between"><span>${S.settings.flowPct ? '많은 사람이 샀어요' : '작은 흔들림'}</span>${delta(0.03)}</div></div><p class="small muted">반대로 나쁜 뉴스가 나오면 가격이 내려 손해를 볼 수도 있어요.</p>`}`;
  },
  () => `<h2>가격은 무엇에 움직일까요?</h2>${factorList()}`,
  sourceStep,
  () => `<h2>강제 청산을 조심하세요</h2><p>${S.settings.leverage ? '더 크게 벌 수 있지만 위험한 방법도 있어요.' : '값이 내릴 때 버는 방법도 있지만, 크게 오르면 위험해요.'}</p>
    <dl class="tourtabs"><dt>공매도</dt><dd>값이 내리면 벌고, 오르면 잃어요.</dd>${S.settings.leverage ? '<dt>레버리지</dt><dd>돈을 빌려 2배로 투자해요. 이익도 손해도 2배예요.</dd>' : ''}</dl>
    <div class="own"><b>강제 청산이란?</b><p class="small">손해가 커져서 넣은 돈이 20% 이하로 남으면 투자가 <b>자동으로 끝나요.</b> 남은 돈만 돌려받고, 빚은 생기지 않아요.</p></div>
    ${liqTable()}<p class="small muted">${S.settings.borrowPct ? '이자가 쌓이면 조금 더 일찍 청산돼요. ' : ''}정확한 가격은 주문할 때와 ‘내 투자’에 나와요.</p>`,
  () => `<h2>화면은 이렇게 써요</h2><dl class="tourtabs"><dt>시장</dt><dd>뉴스를 보고 종목을 골라 사요. 업종별로 모아 볼 수 있어요.</dd><dt>내 투자</dt><dd>산 종목의 손익을 보고 팔아요.</dd><dt>힌트</dt><dd>받은 정보가 모여 있어요. ${S.settings.rumors ? '상점에서 정보를 사거나 ' : ''}다른 사람과 힌트를 거래할 수도 있어요.</dd><dt>순위</dt><dd>지금 몇 등인지 보고, 상황판에 이모지를 보내요.</dd></dl>
    <div class="guide"><b>처음이라면 이렇게 해 보세요</b><p class="small">${capText() || '한 종목에 전부 넣지 말고 '}서너 곳에 나눠요. 잘못 샀어도 마감 전에 다시 팔면 손해가 없어요.</p></div>`,
  () => `<h2>주식을 얼마나 아세요?</h2><p class="small muted">고른 답에 맞춰 첫 화면을 준비해 드려요. 나중에 도움말에서 바꿀 수 있어요.</p>${Object.entries(LEVELS).map(([k, [t, d]]) => `<button class="choice ${level === k ? 'on' : ''}" data-do="level" data-k="${k}"><b>${t}</b><span class="small">${d()}</span></button>`).join('')}`,
];
const steps = () => TOUR.filter((f) => f !== sourceStep || S.settings.rumors); // 소식통을 나누지 않는 게임에서는 그 설명을 뺍니다
function tourSheet() {
  const list = steps(); const n = tour.step; const last = n === list.length - 1;
  openSheet(`<div class="stack tour"><div class="row between"><div class="dots" role="img" aria-label="${list.length}단계 중 ${n + 1}단계">${list.map((_, i) => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}</div>${store.get('tour') ? '<button class="link small" data-do="close">닫기</button>' : last ? '' : `<button class="link small" data-do="tourGo" data-n="${list.length - 1}">건너뛰기</button>`}</div>${list[n]()}
    <div class="row tournav">${n ? `<button class="btn" data-do="tourGo" data-n="${n - 1}">이전</button>` : ''}${last ? '' : `<button class="btn main grow" data-do="tourGo" data-n="${n + 1}">${n === 1 && tour.buy === undefined ? '연습 건너뛰기' : '다음'}</button>`}</div></div>`, 'tall');
  $('#sheet').scrollTop = 0;
}
function welcome() { order = null; tour = { step: 0 }; tourSheet(); }
DO.tourGo = ({ n }) => { tour.step = Number(n); tourSheet(); };
DO.tourBuy = ({ v }) => { tour.buy = !!v; tourSheet(); };
DO.level = ({ k }) => {
  level = k; store.set('level', k); store.set('tour', '1'); tour = null;
  expert = k === 'pro'; store.set('expert', expert ? '1' : '');
  look = k === 'mid' ? 'map' : 'list'; store.set('look', look);
  Object.assign(pick, { group: 'all', region: '', risk: '', sort: k === 'pro' ? 'move' : '', q: '' });
  closeSheet(); tab = 'market'; render(); scrollTo(0, 0);
};
DO.watch = ({ id }) => {
  if (!watch.delete(id)) watch.add(id);
  store.set('watch', JSON.stringify([...watch])); render();
  if (order && $('#sheet').open) assetSheet();
};

// 진행 중인 위기가 여럿이면 이름을 모아 한 칸에 보여 줍니다
function crisisBars() {
  const on = S.crises.filter((c) => !c.over); const over = S.crises.filter((c) => c.over); const names = (l) => esc(l.map((c) => c.name).join(', '));
  return (over.length ? `<div class="crisisbar over"><b>위기 해소: ${names(over)}</b><p class="small">위기가 끝났다는 소식에 크게 내렸던 업종이 움직였습니다.</p></div>` : '')
    + (on.length ? `<div class="crisisbar"><b>위기 ${on.length > 1 ? `${on.length}개 ` : ''}진행 중: ${names(on)}</b><p class="small">여파가 언제 끝날지 모릅니다. 해소 소식이 나오면 크게 내린 업종부터 반등하곤 합니다.</p></div>` : '');
}
// ---------- 전체 공개 뉴스 ----------
const bulletin = () => (S.bulletins.length ? `<section class="card newsbox"><b class="small">전체 공개 뉴스</b>${S.bulletins.map((n) => ({ ...S.me.inbox.find((x) => x.id === n.id), ...n })).map((n) => `<article><div class="row">${sourceTag(n)}${crisisTag(n)}${truthTag(n)}</div><h3>${esc(n.title)}</h3>${n.body ? `<p class="small">${esc(n.body)}</p>` : ''}<div>${moveChips(n.moves)}</div>${relatedChips(n)}${checkButton(n)}</article>`).join('')}</section>` : '');

// ---------- 시장: 분류, 검색, 정렬 ----------
const RISK = { low: '안정적', mid: '보통', high: '변동 큼' };
const riskOf = (a) => (a.vol <= 0.04 ? 'low' : a.vol <= 0.06 ? 'mid' : 'high');
const riskTag = (a) => `<span class="tag risk-${riskOf(a)}">${RISK[riskOf(a)]}</span>`;
const SORTS = { '': '기본 순서', move: '많이 움직인 순', up: '많이 오른 순', down: '많이 내린 순', price: '한 주 값이 싼 순' };
const ownValue = (id) => S.me.positions.filter((o) => o.asset === id).reduce((t, o) => t + o.value, 0);
function assetRow(a) {
  const own = ownValue(a.id);
  return `<button class="asset" data-do="asset" data-id="${a.id}"><span><b>${watch.has(a.id) ? '★ ' : ''}${esc(a.name)}</b><br>${own ? `<b class="tag gold">보유 ${won(own)}원</b>` : riskTag(a)}</span>${spark(lastQuarter(a.id))}<span class="n"><b>${num(priceOf(a.id))}원</b><br><span class="small">${delta(lastRet(a.id))}</span></span>${expert ? '' : `<span class="small muted about">${esc(a.desc)}</span>`}</button>`;
}
function assetList() {
  const q = pick.q.trim().toLowerCase();
  const flat = pick.group !== 'all' || pick.region || pick.risk || pick.sort || q;
  if (!flat) {
    const groups = [...META.groups]; if (level === 'new') groups.sort((a, b) => (b.name === '펀드') - (a.name === '펀드'));
    return `<p class="small muted">업종을 누르면 종목이 펼쳐집니다.</p>${groups.map((g) => {
      const items = META.assets.filter((a) => a.group === g.name); const on = opened.has(g.name);
      const avg = items.reduce((t, a) => t + lastRet(a.id), 0) / items.length; const own = items.reduce((t, a) => t + ownValue(a.id), 0);
      return `<section class="assets"><button class="grouphead" data-do="openGroup" data-k="${esc(g.name)}" aria-expanded="${on}"><span><b>${esc(g.name)}</b> <span class="small muted">${items.length}개</span>${own ? ` <b class="tag gold">보유 ${won(own)}원</b>` : ''}<br><span class="small muted">${esc(g.desc)}</span></span><span class="small n">${delta(avg)}</span><i aria-hidden="true">${on ? '−' : '+'}</i></button>${on ? items.map(assetRow).join('') : ''}</section>`;
    }).join('')}`;
  }
  const list = META.assets.filter((a) => (pick.group === 'all' || (pick.group === 'watch' ? watch.has(a.id) : pick.group === 'own' ? ownValue(a.id) : a.group === pick.group))
    && (!pick.region || a.region === pick.region) && (!pick.risk || riskOf(a) === pick.risk)
    && (!q || `${a.name} ${a.short} ${a.sector} ${a.group} ${a.desc}`.toLowerCase().includes(q)));
  const by = { move: (a, b) => Math.abs(lastRet(b.id)) - Math.abs(lastRet(a.id)), up: (a, b) => lastRet(b.id) - lastRet(a.id), down: (a, b) => lastRet(a.id) - lastRet(b.id), price: (a, b) => priceOf(a.id) - priceOf(b.id) }[pick.sort];
  if (by) list.sort(by);
  const empty = { own: '보유한 종목이 없습니다. 전체에서 첫 투자를 골라 보세요.', watch: '종목 창의 ☆를 누르면 관심 종목으로 모아 볼 수 있습니다.' }[pick.group] || '조건에 맞는 종목이 없습니다.';
  const g = META.groups.find((x) => x.name === pick.group);
  return `${g ? `<p class="small muted">${esc(g.desc)}</p>` : ''}<div class="assets">${list.map(assetRow).join('') || `<p class="empty">${empty}</p>`}</div>${list.length ? '' : '<button class="btn" data-do="clearPick">조건 지우기</button>'}`;
}
function marketTab() {
  const select = (k, label, opts) => `<select data-pick="${k}" aria-label="${label}" class="${pick[k] ? 'on' : ''}">${Object.entries(opts).map(([v, t]) => `<option value="${v}" ${pick[k] === v ? 'selected' : ''}>${t}</option>`).join('')}</select>`;
  const switcher = `<div class="row between"><div class="seggroup grow"><button class="${look === 'map' ? 'on' : ''}" data-do="look" data-k="map">시장 지도</button><button class="${look === 'list' ? 'on' : ''}" data-do="look" data-k="list">종목 목록</button></div><button class="btn tiny" data-do="beginner">도움말</button></div>`;
  const chips = [['all', '전체'], ['watch', `관심 ${watch.size || ''}`], ['own', '보유'], ...META.groups.map((g) => [g.name, g.name])];
  return `${PHASE_TIP[S.phase] ? `<div><p class="muted">${PHASE_TIP[S.phase]}${S.phase === 'briefing' && S.me.shop ? ' ‘힌트’의 정보 상점에서 살 수도 있습니다.' : ''}</p>${S.phase === 'closed' ? '' : '<button class="link small" data-do="welcome">튜토리얼 다시 보기</button>'}${S.me.hist.length > 1 ? ' <button class="link small" data-do="paper">지난 신문 보기</button>' : ''}</div>` : ''}${bulletin()}${S.phase === 'closed' ? flowCard() : ''}${guessCard()}${switcher}
    ${look === 'map' ? `<div class="phonemap"><div class="map" id="map"></div>${mapLegend()}</div><p class="small muted">칸을 누르면 회사 설명을 보고 투자할 수 있습니다. 업종 이름을 누르면 그 업종만 모아 봅니다.</p>`
    : `<input id="search" type="search" autocomplete="off" aria-label="종목 검색" placeholder="회사나 낱말 검색 (예: 비행기)" value="${esc(pick.q)}"><div class="filters" id="chips">${chips.map(([k, t]) => `<button class="btn tiny ${pick.group === k ? 'on' : ''}" aria-pressed="${pick.group === k}" data-do="group" data-k="${esc(k)}">${esc(t)}</button>`).join('')}</div>
    <div class="picks">${select('region', '지역', { '': '국내·해외', kr: '국내', us: '해외', fund: '펀드' })}${select('risk', '성격', { '': '모든 성격', ...RISK })}${select('sort', '정렬', SORTS)}</div><div class="stack" id="assetlist">${assetList()}</div>`}
    <p class="small muted">종목 이름은 실제 회사이지만 가격과 뉴스는 모두 게임용으로 지어낸 내용입니다.</p>`;
}
DO.look = ({ k }) => { look = k; store.set('look', k); render(); };
DO.group = ({ k }) => { pick.group = k; look = 'list'; tab = 'market'; render(); $('#chips .on')?.scrollIntoView({ block: 'nearest', inline: 'center' }); };
DO.openGroup = ({ k }) => { if (!opened.delete(k)) opened.add(k); $('#assetlist').innerHTML = assetList(); };
DO.clearPick = () => { Object.assign(pick, { group: 'all', region: '', risk: '', sort: '', q: '' }); render(); };
document.addEventListener('change', (e) => { const k = e.target.dataset?.pick; if (k) { pick[k] = e.target.value; render(); } });
document.addEventListener('input', (e) => { if (e.target.id === 'search') { pick.q = e.target.value; $('#assetlist').innerHTML = assetList(); } });
document.addEventListener('compositionend', () => { composing = false; if (renderLater) setTimeout(render); });
document.addEventListener('compositionstart', () => { composing = true; });
DO.beginner = () => {
  order = null;
  openSheet(`<div class="stack"><h2>도움말</h2><button class="btn gold" data-do="welcome">튜토리얼 다시 보기</button><h3>가격을 움직이는 것</h3>${factorList()}${S.settings.rumors ? `<h3>정보의 믿을 만한 정도</h3>${sourceList()}` : ''}${[
    ['주식', '회사의 작은 조각이에요. 회사가 잘되면 값이 오르고, 어려워지면 내려요. 쌀 때 사서 비쌀 때 팔면 이익이에요.'],
    ['펀드', '여러 주식을 조금씩 담은 묶음이에요. 무엇을 살지 모르겠다면 펀드로 시작해 보세요.'],
    ['안정적, 보통, 변동 큼', '뉴스가 없을 때도 가격이 얼마나 출렁이는지를 뜻해요. 처음이라면 ‘안정적’ 종목을 섞어 보세요.'],
    ['공매도', '값이 내릴 것 같을 때 하는 투자예요. 내리면 이익, 오르면 손해예요.'],
    ...(S.settings.capPct < 100 ? [['투자 한도', `${capText()}이미 산 종목이 올라 한도를 넘어도 팔 필요는 없고, 더 살 수만 없어요.`]] : []),
    ...(S.settings.leverage ? [['레버리지 2배', '돈을 빌려 두 배로 투자해요. 이익도 손해도 두 배이고, 라운드마다 이자를 내요.']] : []),
    ['강제 청산', !S.settings.leverage ? '공매도에서 손해가 커져 넣은 돈이 20% 이하로 남으면 투자가 자동으로 끝나요. 80%쯤 오르면 청산돼요. 산 주식에는 없고, 빚도 생기지 않아요.' : '공매도나 레버리지에서 손해가 커져 넣은 돈이 20% 이하로 남으면 투자가 자동으로 끝나요. 공매도 1배는 80%쯤, 2배는 40%쯤 오르면, 2배로 산 주식은 40%쯤 내리면 청산돼요. 1배로 산 주식에는 없고, 빚도 생기지 않아요.'],
    ['이기는 방법', '그래프 모양보다 뉴스가 중요해요. 뉴스를 읽고 좋아질 회사를 사되, 서너 곳에 나누면 덜 위험해요.'],
  ].map(([t, d]) => `<div><h3>${t}</h3><p class="small">${d}</p></div>`).join('')}<button class="btn" data-do="levelOpen">눈높이 바꾸기</button><button class="btn main" data-do="close">닫기</button></div>`);
};
DO.welcome = welcome;
DO.levelOpen = () => { tour = { step: steps().length - 1 }; tourSheet(); };

function mineTab() {
  const m = S.me; const open = S.phase === 'trading';
  const pnl = m.positions.reduce((t, o) => t + o.pnl, 0); const invested = m.positions.reduce((t, o) => t + o.value, 0);
  return `<section class="card stack"><div class="stats"><div><span class="small muted">투자 중</span><b>${won(invested)}원</b></div><div><span class="small muted">보유 종목 손익</span><b class="${tone(pnl / (invested || 1))}">${signedWon(pnl)}</b></div><div><span class="small muted">투자 비율</span><b>${Math.round((invested / (m.equity || 1)) * 100)}%</b></div></div>
      ${mixBar({ cash: m.cash, items: m.positions.map((o) => ({ asset: o.asset, dir: o.dir, lev: o.lev, value: o.value })) })}${mixLegend()}${debtNote()}</section>
    <section class="card"><h2>보유 중인 투자</h2>${[...m.positions].sort((a, b) => b.value - a.value).map((o) => `<div class="pos"><div class="row between"><button class="link" data-do="asset" data-id="${o.asset}">${esc(ASSET[o.asset].name)}</button><span class="tag">${posName(o)}</span></div>
      <div class="row between"><b>${won(o.value)}원</b><span>${signedWon(o.pnl)} (${delta(o.pnl / o.margin)})</span></div>
      <div class="small muted">${num(o.qty)}주, 평균 ${num(o.entry)}원, 지금 ${num(priceOf(o.asset))}원${o.fees ? `, 누적 이자 ${won(o.fees)}원` : ''}${o.liq ? `<br>${num(o.liq)}원${o.dir > 0 ? ' 이하로 마감하면' : ' 이상으로 마감하면'} 강제 청산` : ''}</div>
      ${open ? `<div class="row" style="margin-top:8px"><button class="btn tiny" data-do="sell" data-id="${o.id}" data-qty="${o.qty}">전부 ${o.dir < 0 ? '정리' : '팔기'}</button><button class="btn tiny" data-do="asset" data-id="${o.asset}">일부 ${o.dir < 0 ? '정리' : '팔기'}, 더 사기</button></div>` : ''}</div>`).join('') || '<p class="empty">아직 투자한 종목이 없습니다. 시장에서 종목을 골라 보세요.</p>'}</section>
    <section class="card stack"><h2>자산 변화</h2><div id="eqchart"></div></section>
    <section class="card"><h2>거래 기록</h2>${m.trades.length ? `<table>${m.trades.slice(-40).reverse().map((t) => `<tr><td><b>${esc(ASSET[t.asset].name)}</b><br><span class="small muted">${roundName(t.round)}, ${num(t.qty)}주</span></td><td class="n">${t.type === 'open' ? posName(t) : t.type === 'liquidated' ? '강제 청산' : t.dir < 0 ? '공매도 정리' : '매도'}<br><span class="small">${t.type === 'open' ? won(t.amount) + '원' : `<span class="${tone(t.pnl)}">${signedWon(t.pnl)}</span>`}</span></td></tr>`).join('')}</table>` : '<p class="empty">거래하면 여기에 기록됩니다.</p>'}</section>`;
}

// ---------- 힌트 보관함과 거래 ----------
const LEVEL = { 1: '한 줄 힌트', 2: '전체 내용', 3: '내용과 방향' };
const offerHint = (o) => (o.source === 'check' ? '사실 확인' : o.source === 'hint' ? '진행자 힌트' : `${SOURCE[o.source]?.[0] || '힌트'} (${LEVEL[o.level] || '힌트'})`);
const current = () => S.me.inbox.filter((n) => !n.open && n.round === S.round);
const known = () => current().filter((n) => n.personal); // 모두 아는 뉴스는 거래할 수 없습니다
function offerCard(o) {
  const hint = (own) => (own && o.mine && typeof o.giveNews === 'string' ? `‘${S.me.inbox.find((n) => n.id === o.giveNews)?.title || '힌트'}’` : `${offerHint(o)} 1건`);
  const give = o.giveNews ? hint(true) : `현금 ${won(o.giveCash)}원`;
  const want = o.wantNews ? '힌트 1건' : `현금 ${won(o.wantCash)}원`;
  const status = { done: '거래 완료', reject: '거절됨', cancel: '취소됨', expired: '기한 지남' }[o.status];
  return `<article class="hint offer"><b>${o.mine ? `${esc(o.other)}님에게 보낸 요청` : `${esc(o.other)}님의 요청`}</b>
    <div>${o.mine ? '내가 줄 것' : '내가 받을 것'}: <b>${esc(give)}</b><br>${o.mine ? '내가 받을 것' : '내가 줄 것'}: <b>${esc(want)}</b></div>
    ${o.message ? `<p>“${esc(o.message)}”</p>` : ''}
    ${status ? `<span class="small muted">${status}</span>` : o.mine ? `<div><button class="btn tiny" data-do="answer" data-id="${o.id}" data-op="cancel">요청 취소</button></div>` : `<div class="row"><button class="btn main tiny" data-do="${o.wantNews ? 'pickHint' : 'answer'}" data-id="${o.id}" data-op="accept">${o.wantNews ? '줄 힌트 고르기' : '수락'}</button><button class="btn tiny" data-do="answer" data-id="${o.id}" data-op="reject">거절</button></div>`}</article>`;
}
const funds = () => S.me.cash + (S.me.credit || 0); // 정보를 살 때 쓸 수 있는 돈 (나중에 낼 수 있는 만큼 포함)
const later = (price) => (price > S.me.cash ? ` 현금이 모자란 ${won(price - S.me.cash)}원은 거래 시간에 주식을 팔 때 빠져나가요.` : '');
const debtNote = () => (S.me.debt ? `<div class="own small"><b>나중에 낼 정보값 ${won(S.me.debt)}원</b><br>주식을 팔거나 돈이 들어오면 자동으로 빠져나가요. 자산에는 이미 뺀 금액이 나와요.</div>` : '');
function shopCard() {
  const shop = S.me.shop; if (!shop) return '';
  const on = ['briefing', 'trading'].includes(S.phase);
  const rest = on && S.me.resting;
  const note = rest ? '돈이 많다고 소문나서 경쟁자들이 정보를 팔지 않으려고 해요. 이번 라운드에는 미니게임이나 힌트 거래로 정보를 얻어 보세요.' : { lobby: '게임이 시작되면 살 수 있어요.', closed: '다음 라운드에 새 정보가 들어와요.', finished: '게임이 끝났어요.' }[S.phase] || `무엇이 나올지는 사 봐야 알아요. 거짓이 섞여 있으니 조심하세요. 가끔 다른 참가자가 산 정보${S.settings.falsePct ? '나 공개 뉴스' : ''}가 거짓이라는 제보가 나오는데, 그 제보도 거래할 수 있어요.`;
  return `<section class="card stack"><div><h2>정보 상점</h2><p class="small muted">${note}</p></div>${['advice', 'rumor'].map((k) => {
    const { price, left } = shop[k];
    const why = !on ? '' : rest ? '팔지 않아요' : !left ? '더 살 정보 없음' : !S.me.ticket && funds() < price ? '현금 부족' : '';
    return `<div class="row between shoprow"><div>${sourceTag({ source: k })}<p class="small">${SOURCE[k][1]}${on && !rest ? `, ${left}건 남음` : ''}</p></div><button class="btn main" data-do="buyInfo" data-k="${k}" ${!on || why ? 'disabled' : ''}>${why || (S.me.ticket && on ? '무료로 받기' : `${won(price)}원에 사기`)}</button></div>`;
  }).join('')}${on ? `${debtNote()}${rest ? '' : `<div class="${S.me.ticket ? 'own' : 'guide'} small">${S.me.ticket ? '<b>무료 정보권 1장이 있어요.</b> 정보 하나를 사실인지 거짓인지까지 알려 드려요. 이번 라운드가 끝나면 사라져요.' : `산 정보는 카드에서 ${won(S.me.check.price)}원을 내고 사실인지 확인할 수 있어요.${S.phase === 'briefing' ? ' 현금이 모자라면 거래 시간에 낼 수 있어요.' : ''}<br><b>가진 자산이 많을수록 정보를 얻는 데 더 많은 돈이 들어요.</b> 조언은 내 자산의 ${S.settings.advicePct}%, 소문은 ${S.settings.rumorPct}%, 사실 확인은 ${S.settings.checkPct}%예요.`}</div>`}` : ''}</section>`;
}
DO.verify = async ({ id }) => {
  const { price } = S.me.check; const title = S.me.inbox.find((n) => n.id === id)?.title || '';
  if (funds() < price) return toast('현금이 부족합니다.', true);
  if (await ask('사실인지 확인할까요?', `‘${title}’ 소식이 사실인지 거짓인지 알려 드려요. ${won(price)}원을 내요.${later(price)} 결과는 나만 볼 수 있어요.`, '확인하기')) act(() => cmd('verify', { id }), '확인 결과가 카드에 표시됐습니다');
};
DO.buyInfo = async ({ k }) => {
  const free = S.me.ticket; const { price } = S.me.shop[k]; const name = SOURCE[k][0];
  if (free ? !await ask(`${name}을 무료로 받을까요?`, '무료 정보권을 써요. 아직 모르는 정보 하나를 사실인지 거짓인지까지 알려 드려요.', '받기') : !await ask(`${name}을 살까요?`, `${won(price)}원을 내고 아직 모르는 정보 하나를 받아요.${later(price)} ${k === 'advice' ? '다섯 번에 한 번쯤 틀려요.' : '절반쯤은 거짓이에요.'} 산 뒤에는 되돌릴 수 없어요.`, '사기')) return;
  if (await act(() => cmd('buyInfo', { source: k }))) scrollTo(0, 0);
};
function hintsTab() {
  const canDeal = S.settings.hintTrade && ['briefing', 'trading'].includes(S.phase);
  const offers = S.me.offers.filter((o) => o.round === S.round).sort((a, b) => (b.status === 'wait') - (a.status === 'wait'));
  const now = known().reverse();
  const shared = current().filter((n) => !n.personal).reverse();
  const past = S.me.inbox.filter((n) => n.open || n.round < S.round).reverse();
  let last = 0;
  return `${S.settings.hintTrade ? `<button class="btn gold wide" data-do="dealOpen" ${canDeal ? '' : 'disabled'}>힌트 거래 요청하기</button>` : ''}
    ${shopCard()}
    ${offers.length ? `<h2>거래 요청</h2>${offers.map(offerCard).join('')}` : ''}
    <h2>내가 받은 정보</h2>${now.map(hintCard).join('') || `<p class="empty">아직 받은 정보가 없습니다. 미니게임에서 이기거나, ${S.me.shop && !S.me.resting ? '상점에서 사거나, ' : ''}다른 참가자에게 거래를 요청해 보세요.</p>`}
    <h2>전체 공개 뉴스</h2>${shared.map(hintCard).join('') || '<p class="empty">이번 라운드에 공개된 뉴스가 없습니다.</p>'}
    ${S.feed.length ? `<div class="card"><h3>시장 소문</h3><p class="small">${S.feed.slice(-5).reverse().map((f) => esc(f.text)).join('<br>')}</p></div>` : ''}
    ${past.length ? `<h2>지난 정보</h2>${past.map((n) => `${n.round !== last ? ((last = n.round), `<h3 class="muted">${roundName(n.round)}</h3>`) : ''}${hintCard(n)}`).join('')}` : ''}`;
}
DO.answer = async ({ id, op, pick }) => { if (await act(() => cmd('answer', { id, op, pick }), { accept: '거래가 성사됐습니다', reject: '요청을 거절했습니다', cancel: '요청을 취소했습니다' }[op])) closeSheet(); };
DO.pickHint = ({ id }) => {
  order = null;
  openSheet(`<div class="stack"><h2>어떤 힌트를 줄까요?</h2>${known().map((n) => `<article class="hint" style="background:var(--soft)"><h3>${esc(n.title)}</h3><button class="btn main tiny" data-do="answer" data-id="${id}" data-op="accept" data-pick="${n.id}">이 힌트 주기</button></article>`).join('') || '<p class="empty">이번 라운드에 받은 힌트가 없어 수락할 수 없습니다.</p>'}<button class="btn" data-do="close">닫기</button></div>`);
};
DO.dealOpen = () => { order = null; deal = { mode: known().length ? 'sell' : 'buy' }; dealSheet(); };
DO.dealMode = ({ k }) => { deal = { ...deal, ...dealValues(), mode: k }; dealSheet(); };
function dealValues() { const f = $('#dealform'); return f ? Object.fromEntries(new FormData(f)) : {}; }
function dealSheet() {
  const others = S.players.filter((p) => p.id !== S.me.id);
  const k = known();
  const { mode } = deal;
  openSheet(`<form class="stack" id="dealform"><h2>힌트 거래 요청하기</h2>
    <div class="seggroup">${[['sell', '팔기'], ['buy', '사기'], ['swap', '맞바꾸기']].map(([v, t]) => `<button type="button" class="${mode === v ? 'on' : ''}" data-do="dealMode" data-k="${v}">${t}</button>`).join('')}</div>
    <label>상대<select name="to">${others.map((p) => `<option value="${p.id}" ${deal.to === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
    ${mode !== 'buy' ? (k.length ? `<label>내가 줄 힌트<select name="give">${k.map((n) => `<option value="${n.id}" ${deal.give === n.id ? 'selected' : ''}>${esc(n.title)}</option>`).join('')}</select></label>` : '<p class="up">이번 라운드에 받은 힌트가 없습니다. ‘사기’로 요청해 보세요.</p>') : ''}
    ${mode !== 'swap' ? `<label>가격 (만 원)<input name="cash" type="number" inputmode="numeric" min="0" max="${S.settings.offerLimit / 1e4}" value="${esc(deal.cash ?? 1000)}"></label>` : ''}
    <label>한마디<input name="message" maxlength="60" autocomplete="off" placeholder="예: 반도체 관련 확실한 정보입니다" value="${esc(deal.message || '')}"></label>
    <p class="small muted">${mode === 'sell' ? '상대는 수락하기 전까지 힌트 내용을 볼 수 없습니다.' : '어떤 힌트를 받을지는 상대가 고릅니다. 틀린 정보일 수도 있습니다.'}</p>
    <div class="row end"><button type="button" class="btn" data-do="close">취소</button><button class="btn main" ${others.length && (mode === 'buy' || k.length) ? '' : 'disabled'}>요청 보내기</button></div></form>`);
  $('#dealform').onsubmit = async (e) => {
    e.preventDefault();
    const v = dealValues(); const cash = Math.round(Number(v.cash || 0) * 1e4);
    const body = { to: v.to, message: v.message, giveNews: mode === 'buy' ? '' : v.give, wantNews: mode !== 'sell', giveCash: mode === 'buy' ? cash : 0, wantCash: mode === 'sell' ? cash : 0 };
    if (await act(() => cmd('offer', body), '거래 요청을 보냈습니다')) { closeSheet(); deal = null; }
  };
}

// ---------- 순위 ----------
const rankRows = () => S.ranking.map((r) => `<div class="rank ${r.id === S.me.id ? 'me' : ''}"><b>${r.rank}</b><span class="who"><b>${esc(r.name)}</b><span class="small muted">${won(r.equity)}원</span></span><span class="n">${delta(r.ret)}</span></div>`).join('');
function rankTab() {
  return `<div class="react">${['🚀', '😱', '👏', '😂', '💸', '🔥'].map((e) => `<button data-do="react" data-e="${e}" aria-label="상황판에 ${e} 보내기">${e}</button>`).join('')}</div><p class="small muted">누르면 상황판에 떠오릅니다.</p>
    ${S.ranking ? `<section class="card"><h2>순위</h2>${rankRows()}</section>` : `<p class="empty">${S.phase === 'finished' ? '최종 순위는 시상식에서 공개됩니다. 상황판을 봐 주세요.' : '순위는 게임이 끝나면 공개됩니다.'}</p>`}
    ${S.holdings && Object.keys(S.holdings).length ? `<section class="card stack"><h2>투자 현황</h2><p class="small muted">${S.settings.holdings === 'closed' && S.phase !== 'finished' ? '가장 최근 마감 시점의 투자입니다.' : ''}</p>${mixLegend()}${S.players.filter((p) => S.holdings[p.id]).map((p) => `<div><b class="small">${esc(p.name)}</b>${mixBar(S.holdings[p.id])}</div>`).join('')}</section>` : ''}`;
}
DO.react = ({ e }) => act(() => cmd('react', { emoji: e }));
let resPage = 'me'; // 결과 화면에서 보고 있는 탭
DO.resPage = ({ k }) => { resPage = k; render(); scrollTo(0, 0); };
function resultTab() {
  const r = S.ranking?.find((x) => x.id === S.me.id);
  const mine = (S.awards || []).filter((a) => a.player === S.me.name);
  const page = {
    me: () => (!r ? `<section class="card stack"><h1>게임이 끝났습니다</h1><p>${won(S.me.hist[0])}원으로 시작해 <b>${won(S.me.equity)}원</b>이 됐습니다. 수익률은 ${delta(S.me.equity / S.me.hist[0] - 1)}입니다.</p><p>순위는 잠시 뒤 시상식에서 공개됩니다. 그동안 위의 탭에서 게임을 되돌아보세요.</p></section>
    <section class="card stack"><h2>수익률 그래프</h2><div id="legend"></div><div id="retchart"></div></section>` : `<section class="card stack"><h1>${r.rank}위로 마쳤습니다</h1><p>${won(S.me.hist[0])}원으로 시작해 <b>${won(r.equity)}원</b>이 됐습니다. 수익률은 ${delta(r.ret)}입니다.</p>${mine.map((a) => `<p><span class="tag gold">${esc(a.title)}</span> ${esc(a.text)}</p>`).join('')}</section>
    <section class="card stack"><h2>수익률 그래프</h2><div id="legend"></div><div id="retchart"></div></section>
    <section class="card"><h2>최종 순위</h2>${rankRows()}</section>`),
    stocks: () => `<section class="card stack"><h2>전체 종목 변화</h2><p class="small muted">${stockNote()} 누르면 종목 설명과 자세한 그래프를 볼 수 있습니다.</p>${stockGrid()}</section>`,
    crisis: () => (S.recap.crises.length ? S.recap.crises.map((c, i) => `<section class="card stack">${crisisCards().split('</article>')[i]}</article>${crisisSectors(c)}</section>`).join('') : `<section class="card">${crisisCards()}</section>`),
    crowd: () => `<section class="card stack"><h2>사람들이 몰린 종목</h2>${crowdRows(8)}</section><section class="card"><h2>오간 정보</h2><p class="small">${infoLine()}</p></section>`,
    recap: () => `<section class="card stack"><h2>라운드별 흐름</h2>${S.recap.rounds.map((r) => `<article class="story"><div class="row between"><h3>${roundName(r.round)}</h3><span class="small">주식 평균 ${delta(r.market)}</span></div>${r.events.length ? r.events.map((e) => `<p class="small">${stageTag(e)}${esc(e.title)}</p>`).join('') : `<p class="small">${esc(r.title)}</p>`}<p class="small">가장 오른 종목 <b>${shortName(r.up.asset)}</b> ${delta(r.up.ret)}${r.crowd ? `, 가장 몰린 종목 <b>${shortName(r.crowd.asset)}</b>` : ''}</p></article>`).join('')}</section>`,
  };
  return `<div class="seggroup restab">${Object.entries({ me: '내 결과', stocks: '종목', crisis: '위기', crowd: '쏠림', recap: '흐름' }).map(([k, t]) => `<button class="${resPage === k ? 'on' : ''}" aria-pressed="${resPage === k}" data-do="resPage" data-k="${k}">${t}</button>`).join('')}</div>${page[resPage]()}`;
}
function charts() {
  if ($('#map')) marketMap($('#map'), { head: 12, max: 19, own: Object.fromEntries(S.me.positions.map((o) => [o.asset, 1])) });
  if ($('#eqchart')) lineChart($('#eqchart'), { series: [{ name: '내 자산', values: S.me.hist.length > 1 ? S.me.hist : [S.me.hist[0], S.me.hist[0]], color: COLORS[0] }], labels: S.me.hist.length > 1 ? roundLabels(S.me.hist.length) : ['시작', '지금'], fmt: (v) => won(v) + '원', height: 180, base: S.me.hist[0] });
  if ($('#retchart')) {
    const rows = S.ranking || []; const top = rows[0]; const list = [{ name: S.me.name, values: S.me.hist.map((v) => v / S.me.hist[0] - 1), color: COLORS[0] }];
    if (top && top.id !== S.me.id) list.push({ name: `1위 ${top.name}`, values: top.hist.map((v) => v / top.hist[0] - 1), color: COLORS[1] });
    $('#legend').innerHTML = legend(list);
    lineChart($('#retchart'), { series: [...list, ...rows.filter((r) => r.id !== S.me.id && r !== top).map((r) => ({ values: r.hist.map((v) => v / r.hist[0] - 1) }))], labels: roundLabels(S.me.hist.length), fmt: (v) => pct(v), axis: (v) => pct(v, 0), base: 0 });
  }
  fitMix();
}

// ---------- 라운드 결산: 짧은 내 현황 다음에 신문 ----------
function settle() {
  const h = S.me.hist; const r = h.at(-1) / h.at(-2) - 1; const round = h.length - 1; const g = S.lastGuess; order = null;
  const lost = S.me.trades.filter((t) => t.type === 'liquidated' && t.round === round);
  const rank = S.ranking?.find((x) => x.id === S.me.id)?.rank; const live = S.phase === 'briefing';
  openSheet(`<div class="stack settle"><h2>${roundName(round)} 내 주식</h2><div><p class="big">${delta(r)}</p><p>자산 <b>${won(h.at(-1))}원</b> (${signedWon(h.at(-1) - h.at(-2))})${rank ? `<br>지금 <b>${rank}위</b>` : ''}</p></div>
    ${lost.map((t) => `<p class="up"><b>${esc(ASSET[t.asset].name)} ${posName(t)}이(가) 강제 청산됐습니다.</b></p>`).join('')}
    ${g?.winners.includes(S.me.id) ? `<p><span class="tag gold">급등주 적중</span> 상금 ${won(g.bonus)}원을 받았습니다.</p>` : ''}
    ${S.me.resting && live ? '<div class="own"><b>큰손으로 소문났어요!</b><p class="small">경쟁자들이 정보를 팔지 않으려고 해요. 이번 라운드에는 정보 상점을 쓸 수 없어요.</p></div>' : ''}
    ${S.me.ticket && live ? '<div class="own"><b>무료 정보권을 받았어요</b><p class="small">정보 상점에서 정보 하나를 확인 결과까지 무료로 받아요.</p></div>' : ''}
    <button class="btn main" data-do="paper">신문 보기</button><button class="btn" data-do="close">닫기</button></div>`);
}
// 지난 라운드의 소식과 시세를 신문 한 장으로 요약합니다
function paper() {
  const round = S.me.hist.length - 1; if (round < 1) return;
  const news = S.news.filter((n) => n.round === round && n.source === 'news'); const wrong = news.filter(misreport);
  const size = (n) => Math.max(0, ...Object.entries(n.effects || {}).map(([k, v]) => Math.abs(v) * (k === 'all' ? 3 : k.length === 2 || k.startsWith('s:') ? 2 : 1)));
  const real = news.filter((n) => !n.fake).sort((a, b) => !!b.crisis - !!a.crisis || size(b) - size(a)); const [top, ...rest] = real;
  const gossip = S.news.filter((n) => n.round === round && n.fake && !misreport(n));
  const moves = META.assets.filter((a) => a.type === 'stock').map((a) => [a, lastRet(a.id)]).sort((a, b) => b[1] - a[1]); const avg = moves.reduce((t, [, v]) => t + v, 0) / moves.length;
  const quotes = (t, l) => `<div><h4>${t}</h4>${l.map(([a, v]) => `<p class="quote"><span>${esc(a.short)}</span>${delta(v)}</p>`).join('')}</div>`;
  const crowd = S.flow?.round === round ? flowTop() : [];
  openSheet(`<div class="paper"><header><p>제${round}호</p><h2>주식게임신문</h2><p>${roundName(round)}</p></header>
    ${top ? `<article class="lead">${crisisTag(top)}<h3>${esc(top.title)}</h3>${top.body ? `<p>${esc(top.body)}</p>` : ''}</article>` : ''}
    <p class="market">주식 평균 ${delta(avg)}</p>
    ${wrong.map((n) => `<article class="fix"><h4>정정 보도</h4><p><b>${esc(correction(n))}</b></p><p class="small">${CORRECTION}</p></article>`).join('')}
    <section class="quotes">${quotes('많이 오른 종목', moves.slice(0, 3))}${quotes('많이 내린 종목', moves.slice(-3).reverse())}</section>
    ${rest.length ? `<section><h4>그 밖의 소식</h4><ul>${rest.map((n) => `<li>${n.crisis ? crisisTag(n) + ' ' : ''}${esc(n.title)}</li>`).join('')}</ul></section>` : ''}
    ${crowd.length ? `<section><h4>사람들의 매매가 준 영향</h4>${crowd.map(flowRow).join('')}</section>` : ''}
    ${gossip.length ? `<section><h4>사실이 아니었던 소문과 조언</h4><ul>${gossip.map((n) => `<li>${esc(n.title)}</li>`).join('')}</ul></section>` : ''}
    ${S.bulletins.length ? `<section class="today"><h4>오늘 들어온 소식</h4><ul>${S.bulletins.map((n) => `<li><b>${esc(n.title)}</b></li>`).join('')}</ul></section>` : ''}
    <button class="btn main" data-do="close">신문 덮기</button></div>`, 'tall');
  $('#sheet').scrollTop = 0;
}
DO.paper = paper;

// ---------- 종목 창 ----------
let orderMode = store.get('mode') || 'won'; // won: 금액으로, qty: 수량으로 주문
DO.asset = ({ id }) => { order = { id, dir: 1, lev: 1, value: '', tab: S.phase === 'trading' ? 'order' : 'info' }; assetSheet(); $('#sheet').scrollTop = 0; };
DO.sheetTab = ({ k }) => { order.tab = k; assetSheet(); };
const orderQty = () => { const v = Number(order.value) || 0; return Math.floor(orderMode === 'qty' ? v : (v * 1e4 * order.lev) / priceOf(order.id)); };
const effectOf = (e, a) => (a.type === 'fund' ? e[a.id] : e[a.id] ?? e['s:' + a.sector] ?? e[a.region] ?? e.all) || 0;

function orderTab(a) {
  const fund = a.type === 'fund';
  if (S.phase !== 'trading') return `<p class="empty">${S.phase === 'finished' ? '게임이 끝났습니다.' : '거래 시간이 시작되면 주문할 수 있습니다. 위의 ☆를 눌러 관심 종목에 담아 두세요.'}</p>`;
  const mine = S.me.positions.filter((o) => o.asset === a.id);
  const quick = orderMode === 'won' ? [[1000, '+1천만'], [5000, '+5천만'], [10000, '+1억']] : [[10, '+10주'], [100, '+100주'], [1000, '+1천주']];
  return `${mine.map((o) => `<div class="own"><div class="row between"><b>${posName(o)} ${num(o.qty)}주</b><span>${won(o.value)}원 ${delta(o.pnl / o.margin)}</span></div>
      <div class="row" style="margin-top:8px">${[25, 50, 100].map((p) => `<button class="btn tiny" data-do="sell" data-id="${o.id}" data-qty="${p === 100 ? o.qty : Math.max(1, Math.floor((o.qty * p) / 100))}">${p === 100 ? '전부' : p + '%'} ${o.dir < 0 ? '정리' : '팔기'}</button>`).join('')}</div></div>`).join('')}
    <form class="stack" id="orderform">${fund ? '' : expert ? `<div class="twoseg"><div class="seggroup"><button type="button" class="${order.dir > 0 ? 'on' : ''}" data-do="side" data-dir="1">매수</button><button type="button" class="${order.dir < 0 ? 'on' : ''}" data-do="side" data-dir="-1">공매도</button></div>
      ${S.settings.leverage ? `<div class="seggroup"><button type="button" class="${order.lev === 1 ? 'on' : ''}" data-do="side" data-lev="1">1배</button><button type="button" class="${order.lev === 2 ? 'on' : ''}" data-do="side" data-lev="2">2배</button></div>` : ''}</div>` : ''}
      <div class="row between"><b>${orderMode === 'won' ? '얼마를 투자할까요?' : order.dir > 0 ? '몇 주를 살까요?' : '몇 주를 공매도할까요?'}</b><button type="button" class="link small" data-do="mode">${orderMode === 'won' ? '수량으로 입력' : '금액으로 입력'}</button></div>
      <div class="money"><input name="value" type="number" inputmode="numeric" min="0" step="1" aria-label="${orderMode === 'won' ? '금액, 만 원 단위' : '수량'}" placeholder="0" value="${esc(order.value)}"><span>${orderMode === 'won' ? '만 원' : '주'}</span></div>
      <div class="quick">${quick.map(([v, t]) => `<button type="button" class="btn tiny" data-do="add" data-v="${v}">${t}</button>`).join('')}<button type="button" class="btn tiny" data-do="ratio" data-p="50">절반</button><button type="button" class="btn tiny" data-do="ratio" data-p="100">최대</button><button type="button" class="btn tiny" data-do="ratio" data-p="0">지우기</button></div>
      <div id="sum" class="small"></div><button id="buy" class="btn wide ${order.dir > 0 ? 'buy' : 'short'}"></button>
      ${fund ? `<p class="small muted">펀드는 ${S.settings.leverage ? '1배 ' : ''}매수만 할 수 있습니다.</p>` : `<button type="button" class="link small" data-do="expert">${risky()} ${expert ? '숨기기' : '쓰기 (경험자용)'}</button>`}</form>`;
}
function infoTab(a) {
  const now = current().filter((n) => related(n).includes(a.id));
  const past = S.news.filter((n) => !n.fake && effectOf(n.effects, a)).slice(-6).reverse();
  return `${guide(a)}<div class="row">${riskTag(a)}<span class="tag">${esc(a.group)}</span><span class="tag">${{ kr: '국내', us: '해외', fund: '펀드' }[a.region]}</span></div>
    ${now.length ? `<h3>이번 라운드 관련 소식</h3>${now.map((n) => `<p class="small"><b>${esc(n.title)}</b>${n.body ? `<br>${esc(n.body)}` : ''}</p>`).join('')}` : ''}
    ${flowOf(a.id) ? `<div><h3>${S.flow.round === S.round ? '이번' : '지난'} 라운드 매매 추세</h3><div class="row between small"><span>${flowText(flowOf(a.id))}</span><span>가격 영향 ${delta(flowOf(a.id).pct / 100)}</span></div></div>` : ''}
    <h3>지난 뉴스와 그때의 가격 변화</h3>${past.length ? `<table>${past.map((n) => `<tr><td class="small"><span class="muted">${roundName(n.round)}</span><br>${esc(n.title)}</td><td class="n small">${delta(S.hist[a.id][n.round] / S.hist[a.id][n.round - 1] - 1)}</td></tr>`).join('')}</table>` : '<p class="small muted">아직 이 종목에 영향을 준 뉴스가 없습니다.</p>'}
    ${a.type === 'stock' && S.settings.guessPct && ['briefing', 'trading'].includes(S.phase) ? `<button class="btn" data-do="guess" data-id="${a.id}" ${S.me.guess === a.id ? 'disabled' : ''}>${S.me.guess === a.id ? '급등주로 고른 종목입니다' : '이 종목을 급등주로 찍기'}</button>` : ''}`;
}
function assetSheet() {
  const a = ASSET[order.id]; const on = watch.has(a.id);
  const d = openSheet(`<div class="stack"><div class="row between"><h2 class="grow">${esc(a.name)}</h2><button class="btn tiny" data-do="watch" data-id="${a.id}" aria-pressed="${on}">${on ? '★ 관심' : '☆ 관심'}</button><button class="btn tiny" data-do="close">닫기</button></div>
    <div><span class="nowprice">${num(priceOf(a.id))}원</span> ${delta(lastRet(a.id))}<p class="small muted">${esc(a.desc)}</p></div>
    <div class="seggroup">${[['order', '주문'], ['chart', '그래프'], ['info', '설명·뉴스']].map(([k, t]) => `<button class="${order.tab === k ? 'on' : ''}" data-do="sheetTab" data-k="${k}">${t}</button>`).join('')}</div>
    ${order.tab === 'chart' ? '<div data-charttools></div><div id="pricechart"></div><p class="small muted" data-chartnote></p>' : order.tab === 'info' ? infoTab(a) : orderTab(a)}</div>`, 'tall');
  if (order.tab === 'chart') priceChart($('#pricechart'), { id: a.id, height: 280, marks: S.me.positions.filter((o) => o.asset === a.id).map((o) => ({ v: o.entry, name: `내 평균 (${posName(o)})` })) });
  const f = $('#orderform', d);
  if (!f) return;
  f.value.oninput = () => { order.value = f.value.value; summary(); };
  f.onsubmit = async (e) => {
    e.preventDefault();
    const { id, dir, lev } = order; const qty = orderQty(); const b = $('#buy');
    if (b.disabled) return;
    b.disabled = true;
    if (await act(() => cmd('open', { asset: id, dir, lev, qty }), `${ASSET[id].name} ${num(qty)}주를 ${dir > 0 ? '샀습니다' : '공매도했습니다'}. 마감 전에는 손해 없이 되돌릴 수 있어요.`)) { closeSheet(); order = null; } else summary();
  };
  summary();
}
function summary() {
  const q = orderQty(); const p = priceOf(order.id); const cost = Math.ceil((q * p) / order.lev); const cash = S.me.cash;
  const danger = order.dir < 0 || order.lev > 1; const swing = q * p * 0.1;
  const b = $('#buy'); const typed = Number(order.value) > 0;
  const why = !typed ? (orderMode === 'won' ? '금액을 입력하세요' : '수량을 입력하세요') : q < 1 ? `한 주 값(${num(Math.ceil(p / order.lev))}원)보다 적습니다` : cost > cash ? '현금이 부족합니다' : cost > room() ? (room() > 0 ? `이 종목에는 ${won(room())}원까지 넣을 수 있습니다` : '이 종목은 한도까지 투자했습니다') : '';
  b.disabled = !!why; b.textContent = why || `${num(q)}주 ${order.dir > 0 ? '사기' : '공매도하기'}`;
  $('#sum').innerHTML = `<div class="row between"><span>남은 현금</span><span>${won(cash)}원${q && cost <= cash ? ` → <b>${won(cash - cost)}원</b>` : ''}</span></div>${S.settings.capPct < 100 ? `<div class="row between"><span>이 종목 한도 (자산의 ${S.settings.capPct}%)</span><span>${won(room())}원 남음</span></div>` : ''}${q ? `<div class="row between"><span>실제 투자금</span><b>${num(cost)}원</b></div>
    <div class="row between"><span>가격이 10% 오르면</span><b class="${order.dir > 0 ? 'up' : 'down'}">${signedWon(order.dir * swing)}</b></div><div class="row between"><span>가격이 10% 내리면</span><b class="${order.dir > 0 ? 'down' : 'up'}">${signedWon(-order.dir * swing)}</b></div>` : ''}
    ${danger && q ? `<div class="row between"><span>강제 청산 가격</span><span>${num(p * (1 - (order.dir * 0.8) / order.lev))}원${order.dir > 0 ? ' 이하' : ' 이상'}</span></div><div class="row between"><span>라운드마다 이자</span><span>${won((q * p * (order.dir < 0 ? 1 : 0.5) * S.settings.borrowPct) / 100)}원</span></div><p class="muted">강제 청산은 그래프 중간 가격이 아니라 분기 마감 가격으로만 판단합니다.</p>` : ''}`;
}
const setOrder = (v) => { order.value = v || ''; $('#orderform').value.value = order.value; summary(); };
DO.side = ({ dir, lev }) => { if (dir) order.dir = Number(dir); if (lev) order.lev = Number(lev); assetSheet(); };
DO.expert = () => { expert = !expert; store.set('expert', expert ? '1' : ''); order.dir = 1; order.lev = 1; assetSheet(); };
DO.mode = () => { const q = orderQty(); const p = priceOf(order.id); orderMode = orderMode === 'won' ? 'qty' : 'won'; store.set('mode', orderMode); order.value = q ? (orderMode === 'qty' ? q : Math.ceil((q * p) / order.lev / 1e4)) : ''; assetSheet(); };
// 한 종목 투자 한도에서 남은 돈. 서버의 roomFor와 같은 계산입니다.
const room = () => (S.settings.capPct >= 100 ? Infinity : Math.max(0, Math.floor((S.me.equity * S.settings.capPct) / 100) - S.me.positions.filter((o) => o.asset === order.id).reduce((t, o) => t + o.value, 0)));
const maxOrder = () => { const can = Math.min(S.me.cash, room()); return orderMode === 'won' ? Math.floor(can / 1e4) : Math.floor((can * order.lev) / priceOf(order.id)); };
DO.add = ({ v }) => setOrder(Math.min(maxOrder(), (Number(order.value) || 0) + Number(v)));
DO.ratio = ({ p }) => setOrder(Math.floor((maxOrder() * p) / 100));
DO.sell = async ({ id, qty }, el) => { el.disabled = true; if (!await act(() => cmd('sell', { position: id, qty: Number(qty) }), '정리한 금액이 현금으로 들어왔습니다')) el.disabled = false; };

DO.profile = () => {
  order = null;
  openSheet(`<form class="stack" id="nameform"><h2>내 정보</h2><label>닉네임<input name="name" maxlength="12" value="${esc(S.me.name)}" required></label><p>재접속 코드 <b>${S.me.code}</b><br><span class="small muted">다른 기기에서 접속할 때 닉네임과 함께 입력하세요.</span></p><button type="button" class="btn" data-do="welcome">튜토리얼 다시 보기</button><div class="row end"><button type="button" class="btn" data-do="close">닫기</button><button class="btn main">닉네임 바꾸기</button></div></form>`);
  $('#nameform').onsubmit = async (e) => { e.preventDefault(); if (await act(() => cmd('rename', { name: new FormData(e.target).get('name') }), '닉네임을 바꿨습니다')) closeSheet(); };
};
setInterval(() => {
  const s = paintClock();
  if (s !== null && s !== undefined && S.endsAt && s <= 30 && s > 25 && warned !== S.round) { warned = S.round; toast('마감까지 30초 남았습니다'); navigator.vibrate?.(200); }
}, 250);
let rw = innerWidth; addEventListener('resize', () => { if (S && innerWidth !== rw) { rw = innerWidth; render(); } });
loadMeta().then(() => (token ? begin() : joinScreen()), () => joinScreen('서버에 연결할 수 없습니다. 새로고침해 주세요.'));

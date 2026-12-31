'use strict';
// 튜토리얼과 도움말. 게임 설정에 따라 켜진 규칙만 설명합니다. player.js보다 먼저 읽고, 화면이 열린 뒤에만 실행합니다.
let tour = null; // { step, buy }
const touring = () => $('#sheet').open && !!$('#sheet .tour');
const risky = () => (S.settings.leverage ? '공매도와 레버리지' : '공매도');
const LEVELS = {
  new: ['주식이 처음이에요', () => `업종별 목록과 쉬운 설명으로 시작해요. ${risky()}는 숨겨 둬요.`],
  mid: ['조금 해 봤어요', () => `시장 지도로 시작해요. ${risky()}는 필요할 때 켤 수 있어요.`],
  pro: ['잘 알아요', () => `많이 움직인 순서의 목록으로 시작하고, ${risky()}를 바로 써요.`],
};

// ---------- 튜토리얼과 도움말이 함께 쓰는 설명 ----------
const factItem = (head, side, text) => `<div><div class="row between">${head}${side}</div><p class="small">${text}</p></div>`;
const factorList = () => {
  const { flowPct, falsePct, trending, trendAuto } = S.settings;
  return `<div class="factors">${[
    ['뉴스', '크게', `회사 뉴스 하나에 보통 10~25%쯤 움직여요. 비슷한 회사에도 조금 번져요.${falsePct ? ' 오보라면 움직이지 않아요.' : ''}`],
    ['위기', '아주 크게', `전염병이나 금융위기가 오면 주식 대부분이 내려요.${S.total >= 4 ? ' 게임마다 한 번은 꼭 오고,' : ''} 언제 끝날지는 아무도 몰라요. 해소 소식이 나오면 반등해요.`],
    ...(flowPct ? [['참가자들의 매매', `최대 ${flowPct}%`, '많이 사면 오르고, 많이 팔면 내려요.']] : []),
    ...(trending ? [['외국인·기관·개미', `최대 ${META.trendMax}%`, `게임 속 투자자 무리예요. 어떤 업종을 사고파는지 ‘시장’에서 미리 알려 줘요. 외국인과 기관은 열 번에 일곱 번쯤 맞고, 개미는 자주 틀려요.${trendAuto && S.phase === 'lobby' ? ' 참가자가 적을 때만 나와요.' : ''}`]] : []),
    ['작은 흔들림', '조금', '뉴스가 없어도 조금씩 움직여요. ‘변동 큼’ 종목이 더 흔들려요.'],
  ].map(([t, s, d]) => factItem(`<b>${t}</b>`, `<span class="tag">${s}</span>`, d)).join('')}</div>`;
};
const sourceList = () => {
  const { falsePct, rumors, advicePct, rumorPct, checkPct } = S.settings; const cost = (pct) => (pct ? `내 총자산의 <b>${pct}%</b>를 내고` : '무료로');
  const item = (tag, trust, text) => factItem(tag, `<b class="small">${trust}</b>`, text); const news = (name) => `<span class="tag src-news">${name}</span>`;
  const tips = [...(falsePct || rumors ? ['틀린 정보로는 가격이 움직이지 않아요. 한 소식만 믿고 전부 넣지 마세요.'] : []), ...(rumors ? [`<b>사실인지 확인하기</b>를 누르면 ${cost(checkPct)} 미리 알아볼 수 있어요.${checkPct ? ` 지금은 ${won(S.me.check.price)}원이에요.` : ''}`] : [])];
  return `<div class="factors">${item(news('승리자 전용 뉴스'), '언제나 사실', '미니게임에서 이기면 남들보다 먼저 받아요.')}
    ${item(news('전체 공개 뉴스'), falsePct ? `약 ${falsePct}%는 오보` : '언제나 사실', falsePct ? '모두에게 보여요. 오보였다면 다음 라운드에 <b>정정 보도</b>가 나와요. 위기 소식은 언제나 사실이에요.' : '라운드가 시작되면 모두에게 보여요.')}
    ${rumors ? item(sourceTag({ source: 'advice' }), '약 20%는 거짓', `‘힌트’의 정보 상점에서 ${cost(advicePct)} 사요.`) + item(sourceTag({ source: 'rumor' }), '약 50%는 거짓', `정보 상점에서 ${cost(rumorPct)} 사요.`) : ''}</div>
    ${tips.length ? `<div class="guide"><b>틀린 정보에 속지 않으려면</b><ul class="small">${tips.map((t) => `<li>${t}</li>`).join('')}</ul></div>` : ''}`;
};
// 등수에 따라 달라지는 규칙. [이름, 설명]. 게임이 시작되면 지금 인원에 맞는 사람 수로 알려 줍니다 (엔진의 giveTickets, restTop과 같은 기준)
const catchUp = () => {
  const many = S.players.length >= 20; const [low, high] = S.phase === 'lobby' ? ['하위권', '상위권'] : many ? ['하위 3명', '상위 3명'] : ['꼴찌', '1등'];
  const { capPct, capEase, rumors, topRest } = S.settings; const eased = Math.min(100, capPct + capEase);
  return [
    ...(capPct < 100 && capEase ? [['투자 한도', `한 종목에 넣을 수 있는 돈이 1등은 자산의 ${capPct}%, 꼴찌는 ${eased}%예요. 등수가 낮을수록 조금씩 늘어나요.`]] : []),
    ...(rumors ? [['정보값', '내 총자산(현금과 투자)의 몇 %로 정해서, 자산이 많을수록 비싸져요.'], ['무료 정보권', `지난 라운드 ${low}${low === '꼴찌' ? '는' : '은'} 정보 하나를 확인 결과까지 무료로 받아요.`]] : []),
    ...(rumors && topRest ? [['큰손 소문', `지난 라운드 ${high}은 정보 상점을 한 라운드 쉬어요.`]] : []),
  ];
};
const termList = (list) => `<dl class="tourtabs">${list.map(([t, d]) => `<dt>${t}</dt><dd>${d}</dd>`).join('')}</dl>`;
const capText = () => (S.me.capPct < 100 ? `지금은 한 종목에 내 자산의 ${S.me.capPct}%까지 넣을 수 있어요.` : '');
const LIQUIDATION = '손해가 커져서 넣은 돈이 20% 이하로 남으면 투자가 <b>자동으로 끝나요.</b> 남은 돈만 돌려받고, 빚은 생기지 않아요.';
const liqTable = () => `<table><tr><th>투자 방법</th><th>강제 청산되는 때</th></tr>${(S.settings.leverage
  ? [['1배로 사기'], ['2배로 사기', 'down', '▼ 40%쯤 내리면'], ['공매도 1배', 'up', '▲ 80%쯤 오르면'], ['공매도 2배', 'up', '▲ 40%쯤 오르면']]
  : [['사기'], ['공매도', 'up', '▲ 80%쯤 오르면']]).map(([way, tone, when]) => `<tr><td>${way}</td><td>${when ? `<span class="${tone}">${when}</span>` : '없음'}</td></tr>`).join('')}</table>`;

// ---------- 튜토리얼 ----------
function practiceStep() {
  const cash = S.settings.startCash / 10; const after = won(Math.round(cash * 1.15)); const { flowPct, falsePct } = S.settings; // 연습 금액은 시작 금액의 10%
  const head = (price) => `<h2>한 번 연습해 볼까요?</h2><p class="small muted">연습이라 실제 돈은 쓰지 않아요.</p><div class="own"><b class="small">뉴스</b><h3>연습전자, 새 휴대폰 예약 폭주</h3></div><div class="row between"><b>연습전자</b><b>${price}</b></div>`;
  if (tour.buy === undefined) return `${head('10,000원')}<p>좋은 소식이네요. 어떻게 할까요?</p><button class="btn buy" data-do="tourBuy" data-v="1">${won(cash)}원어치 사기</button><button class="btn" data-do="tourBuy" data-v="">사지 않고 지켜보기</button>`;
  return `${head(`11,500원 ${delta(0.15)}`)}<p>${tour.buy ? `라운드가 넘어가자 ${won(cash)}원이 <b>${after}원</b>이 됐어요. ${signedWon(cash * 0.15)}을 벌었어요.` : `라운드가 넘어가자 가격이 올랐어요. 샀다면 ${won(cash)}원이 ${after}원이 됐을 거예요.`}</p>
    <div class="guide"><b>왜 올랐을까요?</b><div class="row between"><span>좋은 뉴스</span>${delta(0.12)}</div><div class="row between"><span>${flowPct ? '많은 사람이 샀어요' : '작은 흔들림'}</span>${delta(0.03)}</div></div>
    <p class="small">나쁜 뉴스라면 가격이 내려 손해를 봐요.${falsePct ? ' 뉴스가 <b>오보</b>였다면 가격이 거의 그대로예요.' : ''}</p>`;
}
const catchUpStep = () => `<h2>뒤처져도 따라잡을 수 있어요</h2><p>등수가 낮을수록 유리해지는 규칙이 있어요. 2라운드부터, 지난 라운드가 끝났을 때의 등수로 정해요.</p>${termList(catchUp())}<p class="small muted">한 종목에 많이 넣을수록 손해도 커질 수 있어요.</p>`;
const TOUR = [
  () => `<h2>${esc(S.me.name)}님, 반가워요</h2><p>${won(S.settings.startCash)}원으로 투자해서 마지막에 <b>자산이 가장 많은 사람</b>이 이겨요. 1등이 아니어도 역전, 정보, 수비 같은 <b>여러 상</b>을 받을 수 있어요.</p>
    <p>모두 ${S.total}라운드이고, 라운드마다 이렇게 진행돼요.</p><ol class="steps"><li><b>준비</b><br>공개된 뉴스를 읽고 미니게임을 해요. 이기면 남들이 모르는 뉴스를 받아요.${S.settings.guessPct ? ` 가장 많이 오를 종목을 맞히면 ${won(S.settings.startCash * S.settings.guessPct / 100)}원도 받아요.` : ''}</li><li><b>거래</b><br>시간 안에 사고팔아요. 이때 가격은 멈춰 있어요. 다 했으면 <b>거래 완료</b>를 눌러요.</li><li><b>결과</b><br>가격이 바뀌고 이익과 손해가 정해져요. 지난 소식을 모은 신문도 나와요.</li></ol>`,
  practiceStep,
  () => `<h2>가격은 무엇에 움직일까요?</h2>${factorList()}`,
  () => `<h2>어떤 정보를 믿을까요?</h2><p>${S.settings.falsePct || S.settings.rumors ? '정보마다 믿을 수 있는 정도가 달라요.' : '이 게임의 뉴스는 모두 사실이에요.'}${S.settings.falsePct ? ' <b>공개된 뉴스도 가끔 틀려요.</b>' : ''}</p>${sourceList()}`,
  catchUpStep,
  () => `<h2>강제 청산을 조심하세요</h2><p>${S.settings.leverage ? '더 크게 벌 수 있지만 위험한 방법도 있어요.' : '값이 내릴 때 버는 방법도 있지만, 크게 오르면 위험해요.'}</p>
    ${termList([['공매도', '값이 내리면 벌고, 오르면 잃어요.'], ...(S.settings.leverage ? [['레버리지', '돈을 빌려 2배로 투자해요. 이익도 손해도 2배예요.']] : [])])}
    <div class="own"><b>강제 청산이란?</b><p class="small">${LIQUIDATION}</p></div>${liqTable()}<p class="small muted">${S.settings.borrowPct ? '이자가 쌓이면 조금 더 일찍 청산돼요. ' : ''}정확한 가격은 주문할 때와 ‘내 투자’에 나와요.</p>`,
  () => `<h2>화면은 이렇게 써요</h2>${termList([['시장', '뉴스를 보고 종목을 골라 사요. 지난 신문과 도움말도 여기 있어요.'], ['내 투자', '산 종목의 손익을 보고 팔아요.'], ['힌트', `받은 정보가 모여 있어요. ${[S.settings.rumors && '상점에서 정보를 사거나', S.settings.hintTrade && '다른 사람과 거래할'].filter(Boolean).join(' ').replace(/사거나$/, '살')}${S.settings.rumors || S.settings.hintTrade ? ' 수도 있어요.' : ''}`], ['순위', `${S.settings.showRanking ? '지금 몇 등인지 보고, ' : ''}상황판에 이모지를 보내요.`]])}
    <div class="guide"><b>처음이라면 이렇게 해 보세요</b><p class="small">무엇을 살지 모르겠다면 여러 주식을 담은 <b>펀드</b>부터 사 보세요. 한 종목에 몰지 말고 서너 곳에 나눠요. ${capText()} 잘못 샀어도 마감 전에 다시 팔면 손해가 없어요.</p></div>`,
  () => `<h2>주식을 얼마나 아세요?</h2><p class="small muted">고른 답에 맞춰 첫 화면을 준비해 드려요. 나중에 도움말에서 바꿀 수 있어요.</p>${Object.entries(LEVELS).map(([k, [t, d]]) => `<button class="choice ${level === k ? 'on' : ''}" data-do="level" data-k="${k}"><b>${t}</b><span class="small">${d()}</span></button>`).join('')}`,
];
const tourSteps = () => TOUR.filter((step) => step !== catchUpStep || catchUp().length); // 등수 규칙이 모두 꺼진 게임에서는 뺍니다
function tourSheet() {
  const list = tourSteps(); const n = tour.step; const last = n === list.length - 1;
  const skip = store.get('tour') ? '<button class="link small" data-do="close">닫기</button>' : last ? '' : `<button class="link small" data-do="tourGo" data-n="${list.length - 1}">건너뛰기</button>`;
  openSheet(`<div class="stack tour"><div class="tourtop"><div class="dots" role="img" aria-label="${list.length}단계 중 ${n + 1}단계">${list.map((_, i) => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}</div>${skip}</div>${list[n]()}
    <div class="row tournav">${n ? `<button class="btn" data-do="tourGo" data-n="${n - 1}">이전</button>` : ''}${last ? '' : `<button class="btn main grow" data-do="tourGo" data-n="${n + 1}">${list[n] === practiceStep && tour.buy === undefined ? '연습 건너뛰기' : '다음'}</button>`}</div></div>`, 'tall');
  $('#sheet').scrollTop = 0;
}
function welcome() { order = null; tour = { step: 0 }; tourSheet(); }
DO.welcome = welcome;
DO.tourGo = ({ n }) => { tour.step = Number(n); tourSheet(); };
DO.tourBuy = ({ v }) => { tour.buy = !!v; tourSheet(); };
DO.levelOpen = () => { tour = { step: tourSteps().length - 1 }; tourSheet(); };
DO.level = ({ k }) => {
  level = k; store.set('level', k); store.set('tour', '1'); tour = null;
  expert = k === 'pro'; store.set('expert', expert ? '1' : '');
  look = k === 'mid' ? 'map' : 'list'; store.set('look', look);
  Object.assign(pick, { group: 'all', region: '', risk: '', sort: k === 'pro' ? 'move' : '', q: '' });
  closeSheet(); tab = 'market'; render(); scrollTo(0, 0);
};

// ---------- 도움말 ----------
DO.beginner = () => {
  const { guessPct, startCash, rumors, hintTrade } = S.settings;
  const extras = [
    ...(guessPct ? [['급등주 맞히기', `상승률 3위 안에 들 종목을 맞히면 ${won(startCash * guessPct / 100)}원을 받아요. 마감 전까지 바꿀 수 있어요.`]] : []),
    ...(hintTrade ? [['힌트 거래', '이번 라운드에 받은 정보를 다른 참가자와 사고팔거나 맞바꿔요.']] : []),
    ...(rumors ? [['거짓 제보', '정보 상점에서 가끔 나와요. 어떤 소식이 거짓인지 알려 주고, 언제나 사실이에요.'], ['나중에 내기', '거래 준비 시간에 현금이 모자라도 정보를 살 수 있어요. 모자란 돈은 주식을 팔 때 자동으로 빠져요.']] : []),
    ['오늘의 상', '게임이 끝나면 역전, 수비, 정보, 투자 습관을 기록으로 살펴 여러 사람에게 상을 줘요.'],
  ];
  order = null; const catching = catchUp(); const part = (title, text) => `<div><h3>${title}</h3><p class="small">${text}</p></div>`;
  openSheet(`<div class="stack"><h2>도움말</h2><button class="btn gold" data-do="welcome">튜토리얼 다시 보기</button>
    ${part('이기는 방법', '그래프 모양보다 뉴스가 중요해요. 뉴스를 읽고 좋아질 회사를 사되, 서너 곳에 나누면 덜 위험해요.')}
    <h3>가격을 움직이는 것</h3>${factorList()}<h3>정보의 믿을 만한 정도</h3>${sourceList()}
    ${catching.length ? `<h3>등수에 따라 달라지는 것</h3>${termList(catching)}` : ''}<h3>알아 두면 좋은 기능</h3>${termList(extras)}<h3>낱말 풀이</h3>
    ${part('주식', '회사의 작은 조각이에요. 회사가 잘되면 값이 오르고, 어려워지면 내려요. 쌀 때 사서 비쌀 때 팔면 이익이에요.')}
    ${part('펀드', '여러 주식을 조금씩 담은 묶음이에요. 무엇을 살지 모르겠다면 펀드로 시작해 보세요.')}
    ${part('안정적, 보통, 변동 큼', '뉴스가 없을 때도 가격이 얼마나 출렁이는지를 뜻해요. 처음이라면 ‘안정적’ 종목을 섞어 보세요.')}
    ${S.me.capPct < 100 ? part('투자 한도', `${capText()} 이미 산 종목이 올라 한도를 넘어도 팔 필요는 없고, 더 살 수만 없어요.`) : ''}
    ${part('공매도', '값이 내릴 것 같을 때 하는 투자예요. 내리면 이익, 오르면 손해예요.')}
    ${S.settings.leverage ? part('레버리지 2배', '돈을 빌려 두 배로 투자해요. 이익도 손해도 두 배이고, 라운드마다 이자를 내요.') : ''}
    ${part('강제 청산', LIQUIDATION)}${liqTable()}
    <button class="btn" data-do="levelOpen">눈높이 바꾸기</button><button class="btn main" data-do="close">닫기</button></div>`);
};

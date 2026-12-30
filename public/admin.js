'use strict';
let pin = sessionStorage.getItem('stock-pin') || '';
const picked = new Set(); let pickedAt = ''; // 라운드가 바뀌면 고른 사람을 비웁니다
const cmd = (action, body = {}) => api('admin', { action, ...body }, pin);
const run = (action, body, done) => act(() => cmd(action, body), done);

function login(msg = '') {
  S = null;
  $('#main').hidden = true; $('#login').hidden = false; $('#loginmsg').textContent = msg;
}
$('#loginform').onsubmit = (e) => { e.preventDefault(); pin = new FormData(e.target).get('pin').trim(); enter(); };
function enter() {
  connect('admin', pin, { state: onState, fail: (m) => { sessionStorage.removeItem('stock-pin'); login(m); } });
}
function onState() {
  sessionStorage.setItem('stock-pin', pin);
  $('#login').hidden = true; $('#main').hidden = false;
  const at = `${S.gameId}/${S.round}`;
  if (pickedAt !== at) { pickedAt = at; picked.clear(); for (const k in sendTo) delete sendTo[k]; }
  for (const id of picked) if (!S.players.some((p) => p.id === id)) picked.delete(id);
  bar(); news(); players(); side();
}

// 결과창에서 지금 화면 다음에 띄울 탭. 위기가 없었으면 그 탭은 건너뛰고, 마지막까지 보면 처음으로 돌아갑니다.
function nextResult() { const list = Object.keys(RESULT).filter((k) => k !== 'crisis' || S.recap?.crises.length); return list[list.indexOf(S.board.view) + 1] || 'stocks'; }
// 시작하기 전에 바로 고르는 게임 방식. 다른 기간은 게임 설정에서 정합니다.
const MODES = [['6-2', '1년에 2라운드', '6년, 총 12라운드'], ['3-4', '1년에 4라운드', '3년, 총 12라운드']];
DO.mode = ({ v }) => { const [years, perYear] = v.split('-').map(Number); run('settings', { patch: { years, perYear } }); };
function bar() {
  const ready = S.players.filter((p) => p.ready).length;
  const b = (d, t, gold, extra = '') => `<button class="btn ${gold ? 'gold' : ''}" data-do="${d}" ${extra}>${t}</button>`;
  const w = roundWord(); const mode = `${S.settings.years}-${S.settings.perYear}`;
  const flow = {
    lobby: `<div class="seggroup modes" role="group" aria-label="게임 방식">${MODES.map(([v, t, d]) => `<button class="${mode === v ? 'on' : ''}" aria-pressed="${mode === v}" data-do="mode" data-v="${v}">${t}<small>${d}</small></button>`).join('')}</div>` + b('settings', MODES.some(([v]) => v === mode) ? '게임 설정' : `${S.settings.years}년, ${S.total}라운드`) + b('start', `게임 시작 (${S.players.length}명)`, true, S.players.length ? '' : 'disabled'),
    briefing: b('openTrading', '거래 시작', true),
    trading: b('time', '-30초', false, 'data-s="-30"') + b('time', '-10초', false, 'data-s="-10"') + b('time', '+30초', false, 'data-s="30"') + b('pause', S.endsAt ? '멈춤' : '다시 흐르기') + b('closeNow', '지금 마감', true),
    closed: b('next', S.round >= S.total ? '게임 끝내고 결과 보기' : `다음 ${w}로 넘기기`, true),
    finished: (S.awardedAt ? b('replay', '시상식 다시 보기') : '') + b('board', nextResult() === 'result' && !S.awardedAt ? '시상식 시작' : `다음: ${RESULT[nextResult()]}`, true, `data-v="${nextResult()}"`),
  }[S.phase];
  const tip = { lobby: '참가자가 모이면 시작하세요.', briefing: '미니게임을 진행하고 승자에게 뉴스를 보낸 뒤 거래를 시작하세요. 전체 공개 뉴스는 이미 나갔습니다.', trading: `${S.players.length}명 중 ${ready}명이 거래를 마쳤습니다.`, closed: '가격이 바뀌고 이번 뉴스가 모두 공개됩니다.', finished: S.awardedAt ? '시상식을 열어 순위가 모두에게 공개됐습니다.' : '상황판에 전체 종목이 나옵니다. 한 장씩 넘기며 둘러본 뒤 시상식을 시작하세요. 순위는 그때 공개됩니다.' }[S.phase];
  $('#bar').innerHTML = `<div><b>${S.round ? `${esc(S.label)} (${S.round}/${S.total})` : '새 게임'}</b><br>${PHASE[S.phase]}</div><span class="clock" data-clock></span><span class="grow small">${tip}</span><div class="row">${flow}<button class="btn" data-do="resetForm">초기화</button></div>`;
  paintClock();
}
DO.start = async () => { if (await ask('게임을 시작할까요?', `${S.players.length}명이 ${S.settings.years}년 동안 1년에 ${S.settings.perYear}라운드씩, 모두 ${S.total}라운드를 진행합니다. 시작한 뒤에는 기간과 시작 금액을 바꿀 수 없습니다.`, '시작하기')) run('start'); };
DO.openTrading = () => run('openTrading');
DO.time = ({ s }) => run('timer', { op: 'add', sec: Number(s) });
DO.pause = () => run('timer', { op: S.endsAt ? 'pause' : 'resume' });
DO.closeNow = async () => {
  const left = S.players.filter((p) => !p.ready).length; const round = S.round;
  if (!await ask('지금 거래를 마감할까요?', `${left ? `아직 ${left}명이 거래 완료를 누르지 않았습니다.` : '모두 거래를 마쳤습니다.'} 마감하면 이번 라운드에는 더 거래할 수 없습니다.`, '마감하기')) return;
  if (S.phase === 'trading' && S.round === round) run('close', {}, '거래를 마감했습니다'); // 묻는 사이에 시간이 다 됐으면 그대로 둡니다
};
// 보내기 단추에 받을 사람의 이름을 적습니다
function toWhom(word) {
  const names = S.players.filter((p) => picked.has(p.id)).map((p) => p.name);
  return names.length ? `${nameList(names)}에게 ${word}` : `선택한 사람에게 ${word}`;
}
DO.next = () => run('next');
DO.replay = () => run('board', { view: 'result' });

// ---------- 뉴스 ----------
const levels = {}; // 뉴스마다 고른 정보 수준. random은 무작위로 보내기
const sendTo = {}; // 뉴스마다 고른 받을 사람
const nameList = (names) => `${names.slice(0, 3).join(', ')}${names.length > 3 ? ` 외 ${names.length - 3}명` : ''}`;
const openParts = new Set(); // 펼쳐 둔 구역
const LEVELS = [[1, '한 줄 힌트'], [2, '전체 내용'], [3, '내용과 방향']];
const preview = (n, all) => `<div class="preview"><span class="small muted">${all ? '모두의 휴대폰에' : n.paid !== undefined ? '산 사람 휴대폰에' : '받은 사람 휴대폰에'} 이렇게 보입니다</span><div inert>${hintCard({ ...n, personal: !all })}</div></div>`;
function news() {
  const el = $('#news');
  if (['lobby', 'finished'].includes(S.phase)) { el.innerHTML = `<h2>다음 ${roundWord()} 뉴스</h2><p class="empty">${S.phase === 'lobby' ? '게임을 시작하면 이곳에 매 라운드 뉴스가 준비됩니다.' : '게임이 끝나 모든 뉴스가 공개됐습니다.'}</p>`; return; }
  const names = Object.fromEntries(S.players.map((p) => [p.id, p.name]));
  const list = S.admin.news.filter((n) => !['hint', 'check'].includes(n.kind));
  const hints = S.admin.news.filter((n) => n.kind === 'hint');
  const who = (n) => [n.all ? '모두에게 공개' : '', Object.keys(n.sent).map((id) => names[id] + (n.via[id] ? '(거래)' : '')).join(', ')].filter(Boolean).join(', ');
  const winners = list.filter((n) => n.scope === 'winner' && !n.fake); const now = S.phase === 'briefing'; const count = now ? winners.length : S.admin.winnerNext;
  // 받을 사람 단추. 보낼 뉴스가 남지 않은 사람은 누를 수 없습니다.
  const people = (key, got) => `<div class="people" role="group" aria-label="받을 사람">${S.players.map((p) => { const on = !got(p.id) && !!sendTo[key]?.has(p.id); return `<button class="${on ? 'on' : ''}" aria-pressed="${on}" data-do="toPick" data-id="${key}" data-p="${p.id}" ${got(p.id) ? 'disabled' : ''}>${got(p.id) ? '✓ ' : ''}${esc(p.name)}</button>`; }).join('')}</div>`;
  const levelBar = (key, level) => `<div class="seggroup">${LEVELS.map(([l, t]) => `<button class="${l === level ? 'on' : ''}" aria-pressed="${l === level}" data-do="level" data-id="${key}" data-l="${l}">${t}</button>`).join('')}</div>`;
  const counter = !now && S.round >= S.total ? '' : `<div class="row counter"><b>${now ? '이번' : '다음'} 라운드 승리자 뉴스</b><button class="btn" data-do="winnerCount" data-n="${count - 1}" ${count < 1 ? 'disabled' : ''} aria-label="한 건 줄이기">−</button><b class="cnt">${count}건</b><button class="btn" data-do="winnerCount" data-n="${count + 1}" ${count > 9 ? 'disabled' : ''} aria-label="한 건 늘리기">+</button><span class="small muted">${now ? '누르면 바로 만들거나 뺍니다' : '다음 라운드로 넘길 때 만듭니다'}</span></div>`;
  const full = (id) => !winners.some((n) => !n.sent[id]); const luck = [...(sendTo.random || [])].filter((id) => names[id] && !full(id));
  const random = winners.length ? `<article class="newsitem"><h3>무작위로 보내기</h3><p class="small muted">고른 사람마다 아직 받지 않은 승리자 뉴스를 한 건씩 따로 뽑아 보냅니다.</p>${levelBar('random', levels.random || 2)}${people('random', full)}<div class="row"><button class="btn main tiny" data-do="sendRandom" ${luck.length ? '' : 'disabled'}>${luck.length ? `${esc(nameList(luck.map((id) => names[id])))}에게 무작위로 보내기` : '위에서 받을 사람을 누르세요'}</button></div></article>` : '';
  const card = (n) => {
    const check = n.fake && S.admin.news.find((c) => c.kind === 'check' && c.of === n.id); const told = check ? who(check) : '';
    const sent = who(n); const pub = n.scope === 'public'; const shop = n.scope === 'shop' || (n.fake && !pub); // 예전에 만든 틀린 정보도 보낼 수 없습니다
    const level = levels[n.id] || 2; const toPicked = esc(toWhom('보내기'));
    const chosen = [...(sendTo[n.id] || [])].filter((id) => names[id] && !n.sent[id]);
    const cancel = (id) => (S.phase === 'briefing' && !shop && !n.via[id] ? ` <button class="link small" data-do="recall" data-id="${n.id}" data-p="${id}">취소</button>` : '');
    const small = (d, t, extra = '') => `<button class="link small" data-do="${d}" data-id="${n.id}" ${extra}>${t}</button>`;
    return `<article class="newsitem"><div class="row"><span class="tag">${{ macro: '국제·경제', stock: '종목', custom: '직접 작성' }[n.kind]}</span>${sourceTag(n)}${crisisTag(n)}${n.fake ? `<span class="tag fake">${pub ? '오보 (진행자만 봄)' : '틀린 정보'}, 가격 영향 없음</span>` : ''}${n.all ? '<span class="tag gold">공개됨</span>' : ''}</div><h3>${esc(n.title)}</h3><div><span class="small muted">${n.fake ? '퍼진 내용' : '실제 변동'} (진행자만 봄)</span> ${effectChips(n.effects)}</div>
      ${pub || shop ? '' : levelBar(n.id, level)}${preview(shop ? { ...n.views[2], paid: 0 } : n.views[(pub ? 2 : level) - 1], pub)}
      ${sent ? `<p class="small"><b>${shop ? '아는 사람' : '전달됨'}:</b> ${n.all ? '모두에게 공개 ' : ''}${Object.keys(n.sent).filter((id) => names[id]).map((id) => esc(names[id] + (n.via[id] ? '(거래)' : '')) + cancel(id)).join(', ')}</p>` : ''}${n.verified && Object.keys(n.verified).length ? `<p class="small"><b>사실인지 확인한 사람:</b> ${esc(Object.keys(n.verified).map((id) => names[id]).join(', '))}</p>` : ''}
      ${shop || pub ? '' : people(n.id, (id) => !!n.sent[id])}
      <div class="row">${shop || pub ? '' : `<button class="btn main tiny" data-do="send" data-id="${n.id}" data-l="${level}" ${chosen.length ? '' : 'disabled'}>${chosen.length ? `${esc(nameList(chosen.map((id) => names[id])))}에게 보내기` : '위에서 받을 사람을 누르세요'}</button>${small('scope', '전체 공개로 바꾸기')}`}${sent || check ? '' : small('newsForm', '수정') + small('newsDel', '삭제')}</div>${n.fake ? `<div class="guide"><b class="small">사실 확인: 틀린 정보라고 알리기</b>${preview(n.checkView, !!check?.all)}${told ? `<p class="small"><b>알린 사람:</b> ${esc(told)}</p>` : ''}${check?.all ? '' : `<div class="row"><button class="btn main tiny" data-do="check" data-id="${n.id}">${toPicked}</button><button class="btn tiny" data-do="checkAll" data-id="${n.id}">모두에게 보내기</button></div>`}</div>` : ''}</article>`;
  };
  el.innerHTML = `<div class="row between"><h2>다음 ${roundWord()} 뉴스</h2><button class="btn tiny" data-do="newsForm">뉴스 추가</button></div>
    <p class="small muted">모든 뉴스는 마감한 뒤 가격에 반영됩니다.</p>${S.admin.trends?.length ? `<div class="guide"><b class="small">외국인·기관·개미 (모두에게 공개됨)</b>${S.admin.trends.map((t) => `<div class="row between small"><span>${trendTag(t)} ${trendText(t)}</span><span>진행자만 보는 결과 ${delta(t.pct / 100)}</span></div>`).join('')}</div>` : ''}
    <h3 style="margin-top:14px">승리자 전용 정보</h3><p class="small muted">정보 수준을 바꿔 가며 보일 모습을 확인하고, 이긴 사람의 이름을 누른 뒤 보내세요. 모두 사실입니다.${S.phase === 'briefing' ? ' 잘못 보냈으면 거래를 시작하기 전까지 취소할 수 있습니다.' : ''}</p>
    ${counter}${random}
    ${list.filter((n) => n.scope === 'winner').map(card).join('') || '<p class="empty">이번 라운드에는 승리자 전용 정보가 없습니다.</p>'}
    <h3 style="margin-top:14px">전체 공개 뉴스</h3><p class="small muted">라운드가 시작되자마자 모든 휴대폰과 상황판에 나갔습니다.${S.admin.settings.falsePct ? ' 가끔 오보가 섞이고, 다음 라운드에 정정 보도가 자동으로 나갑니다.' : ''}</p>
    ${list.filter((n) => n.scope === 'public').map(card).join('') || '<p class="empty">이번 라운드에는 전체 공개 뉴스가 없습니다.</p>'}
    ${S.admin.settings.rumors ? `<details data-k="shop" style="margin-top:14px"><summary><b>정보 상점</b> <span class="small muted">참가자가 직접 사는 정보 ${list.filter((n) => n.scope === 'shop').length}건</span></summary><p class="small muted">참가자가 휴대폰의 힌트 화면에서 직접 삽니다. 가진 자산이 많을수록 더 많은 돈이 듭니다(지난 라운드를 마친 때의 자산에서 투자자의 조언 ${S.admin.settings.advicePct}%, 주변 소문 ${S.admin.settings.rumorPct}%, 사실 확인 ${S.admin.settings.checkPct}%). 고른 종류에서 하나가 무작위로 나옵니다.</p>${S.admin.players.some((p) => p.resting) ? `<p class="small"><b>경쟁자들이 정보를 팔지 않는 큰손 (이번 라운드 상점 이용 불가):</b> ${esc(S.admin.players.filter((p) => p.resting).map((p) => p.name).join(', '))}</p>` : ''}${S.admin.players.some((p) => p.ticket) ? `<p class="small"><b>무료 정보권이 남은 사람:</b> ${esc(S.admin.players.filter((p) => p.ticket).map((p) => p.name).join(', '))}</p>` : ''}${list.filter((n) => n.scope === 'shop').map(card).join('') || '<p class="empty">이번 라운드에는 상점에 정보가 없습니다. 다음 라운드부터 채워집니다.</p>'}</details>` : ''}
    ${hints.length ? `<h3 style="margin-top:12px">직접 보낸 힌트</h3>${hints.map((n) => `<p class="small">${esc(n.title)} <span class="muted">(${n.all ? '모두에게 공개' : Object.keys(n.sent).filter((id) => names[id]).map((id) => esc(names[id] + (n.via[id] ? '(거래)' : '')) + (S.phase === 'briefing' && !n.via[id] ? ` <button class="link small" data-do="recall" data-id="${n.id}" data-p="${id}">취소</button>` : '')).join(', ')})</span></p>`).join('')}` : ''}
    <details data-k="up" style="margin-top:12px"><summary><b>마감 뒤 바뀔 가격 미리 보기</b></summary><table>${META.assets.map((a) => [a, S.admin.upcoming[a.id] / priceOf(a.id) - 1]).sort((a, b) => b[1] - a[1]).map(([a, v]) => `<tr><td>${esc(a.name)}</td><td class="n">${num(S.admin.upcoming[a.id])}원</td><td class="n">${delta(v)}</td></tr>`).join('')}</table></details>`;
  for (const d of $$('details[data-k]', el)) { d.open = openParts.has(d.dataset.k); d.ontoggle = () => { if (d.isConnected) openParts[d.open ? 'add' : 'delete'](d.dataset.k); }; }
}
DO.level = ({ id, l }) => { levels[id] = Number(l); news(); };
DO.toPick = ({ id, p }) => { const set = (sendTo[id] ??= new Set()); if (!set.delete(p)) set.add(p); news(); };
DO.send = async ({ id, l }) => {
  const got = S.admin.news.find((n) => n.id === id)?.sent || {};
  const to = S.players.filter((p) => sendTo[id]?.has(p.id) && !got[p.id]);
  if (!to.length) return toast('받을 사람을 먼저 누르세요.', true);
  if (await run('sendNews', { id, to: to.map((p) => p.id), level: Number(l) }, `${nameList(to.map((p) => p.name))}에게 보냈습니다`)) { delete sendTo[id]; news(); }
};
DO.sendRandom = async () => {
  const news0 = S.admin.news.filter((n) => n.scope === 'winner' && !n.fake);
  const to = S.players.filter((p) => sendTo.random?.has(p.id) && news0.some((n) => !n.sent[p.id]));
  if (!to.length) return toast('받을 사람을 먼저 누르세요.', true);
  if (await run('sendRandom', { to: to.map((p) => p.id), level: levels.random || 2 }, `${nameList(to.map((p) => p.name))}에게 한 건씩 무작위로 보냈습니다`)) { delete sendTo.random; news(); }
};
DO.winnerCount = ({ n }) => run('winnerCount', { count: Number(n) });
DO.recall = async ({ id, p }) => {
  const name = S.players.find((x) => x.id === p)?.name;
  if (await ask(`${name}님에게 보낸 정보를 거둬들일까요?`, '휴대폰에서 바로 사라집니다. 이미 읽었을 수는 있습니다.', '거둬들이기')) run('recallNews', { id, from: p }, `${name}님에게 보낸 정보를 거둬들였습니다`);
};
const clearPicked = () => { picked.clear(); players(); news(); };
DO.check = ({ id }) => {
  if (!picked.size) return toast('참가자 표에서 받을 사람을 먼저 고르세요.', true);
  run('sendCheck', { id, to: [...picked] }, `${picked.size}명에게 틀린 정보라고 알렸습니다`).then((ok) => ok && clearPicked());
};
DO.checkAll = async ({ id }) => { if (await ask('모두에게 틀린 정보라고 알릴까요?', '그 정보의 제목과 함께 모든 휴대폰과 상황판에 나타납니다.', '모두에게 알리기')) run('sendCheck', { id, to: 'all' }, '모두에게 알렸습니다'); };
DO.scope = async ({ id }) => {
  const n = S.admin.news.find((x) => x.id === id); if (!n) return;
  if (await ask('정말 전체 공개로 바꿀까요?', publicWarning(n), '전체 공개로 바꾸기')) run('setScope', { id, scope: 'public' }, '모두에게 공개했습니다');
};
const publicWarning = (n) => { const got = Object.keys(n.sent || {}).filter((id) => S.players.some((p) => p.id === id)).length; return `“${n.title}”이(가) 바로 모든 휴대폰과 상황판에 나타나고, 되돌릴 수 없습니다.${got ? ` 이미 ${got}명에게 승리자 전용으로 보낸 뉴스입니다.` : ' 미니게임 승자에게 줄 뉴스도 한 건 줄어듭니다.'}`; };
DO.newsDel = async ({ id }) => { if (await ask('이 뉴스를 삭제할까요?', S.admin.news.find((n) => n.id === id)?.crisis?.stage === 'start' ? '이번 위기는 없던 일이 되고, 남은 라운드가 충분하면 뒤에 다시 찾아옵니다.' : '삭제하면 가격에도 반영되지 않습니다.', '삭제하기')) run('deleteNews', { id }, '뉴스를 삭제했습니다'); };
DO.newsForm = ({ id }) => {
  const n = id ? S.admin.news.find((x) => x.id === id) : { title: '', body: '', effects: {}, fake: false, scope: 'winner', source: 'news' };
  const rows = [...Object.entries(n.effects), ...Array(Math.max(1, 6 - Object.keys(n.effects).length)).fill(['', ''])];
  const opt = (v, t, cur) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${esc(t)}</option>`;
  const options = (cur) => `<option value="">대상 없음</option><optgroup label="범위">${['all', 'kr', 'us'].map((k) => opt(k, targetName(k), cur)).join('')}</optgroup><optgroup label="업종">${META.sectors.map((s) => opt('s:' + s, s, cur)).join('')}</optgroup><optgroup label="종목">${META.assets.filter((a) => !a.basket).map((a) => opt(a.id, a.name, cur)).join('')}</optgroup>`;
  openSheet(`<form id="newsform" class="stack"><h2>${id ? '뉴스 수정' : '뉴스 추가'}</h2><label>제목<input name="title" maxlength="80" required value="${esc(n.title)}"></label><label>내용<textarea name="body" maxlength="300" rows="3">${esc(n.body)}</textarea></label>
    <label>어디에 쓸까요?<select name="place">${[['winner', '승리자 전용 뉴스 (언제나 사실)'], ['public', '전체 공개 뉴스'], ['advice', '정보 상점: 투자자의 조언'], ['rumor', '정보 상점: 주변 소문']].map(([k, t]) => opt(k, t, n.scope === 'shop' ? n.source : n.scope)).join('')}</select></label>
    <div><h3>가격 영향</h3><p class="small muted">한 종목이 여러 줄에 해당하면 종목, 업종, 범위 순으로 하나만 적용됩니다.</p></div>
    ${rows.map(([k, v]) => `<div class="form2"><select data-t aria-label="대상">${options(k)}</select><input data-v type="number" min="-60" max="90" step="1" placeholder="변동률 %" aria-label="변동률" value="${v}"></div>`).join('')}
    <label class="check"><input type="checkbox" name="fake" ${n.fake ? 'checked' : ''}>틀린 정보로 만들기 (전체 공개 뉴스와 정보 상점만 가능, 가격에 반영하지 않음)</label>
    <div class="row end"><button type="button" class="btn" data-do="close">취소</button><button class="btn main">저장</button></div></form>`);
  $('#newsform').onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target); const v = $$('[data-v]', e.target); const effects = {};
    $$('[data-t]', e.target).forEach((t, i) => { if (t.value && v[i].value) effects[t.value] = Number(v[i].value); });
    if (f.get('place') === 'public' && !await ask('전체 공개 뉴스로 저장할까요?', '저장하면 바로 모든 휴대폰과 상황판에 나타나고, 되돌릴 수 없습니다.', '공개하기')) return;
    if (await run('saveNews', { id, title: f.get('title'), body: f.get('body'), fake: !!f.get('fake'), ...(['advice', 'rumor'].includes(f.get('place')) ? { source: f.get('place'), scope: 'shop' } : { source: 'news', scope: f.get('place') }), effects }, '뉴스를 저장했습니다')) closeSheet();
  };
};

// ---------- 참가자 ----------
function players() {
  const byId = Object.fromEntries(S.admin.players.map((p) => [p.id, p]));
  $('#players').innerHTML = `<div class="row between"><h2>참가자 ${S.players.length}명</h2><div class="row"><button class="btn tiny" data-do="pickAll">모두 선택</button><button class="btn tiny" data-do="pickNone">선택 해제</button></div></div>
    ${S.players.length ? `<table class="ptable"><thead><tr><th style="width:34px"></th><th>닉네임</th><th class="n" style="width:86px">자산</th><th class="n" style="width:86px">수익률</th><th style="width:66px"></th></tr></thead><tbody>${S.admin.ranking.map((r) => { const p = byId[r.id]; return `<tr class="pick ${picked.has(r.id) ? 'on' : ''}" data-do="pick" data-id="${r.id}"><td><input type="checkbox" aria-label="${esc(r.name)} 선택" ${picked.has(r.id) ? 'checked' : ''}></td><td><b>${r.rank}. ${esc(r.name)}</b> ${p.ready ? '<span class="tag gold">완료</span>' : ''}${mixBar(p)}</td><td class="n">${won(r.equity)}원</td><td class="n">${delta(r.ret)}</td><td><button class="btn tiny" data-do="detail" data-id="${r.id}">상세</button></td></tr>`; }).join('')}</tbody></table>${mixLegend()}` : '<p class="empty">아직 접속한 사람이 없습니다. 오른쪽 접속 주소를 알려 주세요.</p>'}`;
  fitMix($('#players'));
  $('#hintform button[value=sel]').textContent = toWhom('보내기'); $('#prizeform button').textContent = toWhom('주기');
}
DO.pick = ({ id }) => { if (!picked.delete(id)) picked.add(id); players(); news(); };
DO.pickAll = () => { S.players.forEach((p) => picked.add(p.id)); players(); news(); };
DO.pickNone = () => { picked.clear(); players(); news(); };
DO.detail = ({ id }) => {
  const p = S.admin.players.find((x) => x.id === id);
  openSheet(`<div class="stack"><h2>${esc(p.name)}</h2><p>재접속 코드 <b>${p.code}</b>, 현금 ${won(p.cash)}원</p>
    <h3>보유 중인 투자</h3>${p.items.length ? `<table>${p.items.map((i) => `<tr><td>${esc(ASSET[i.asset].name)}</td><td>${posName(i)}</td><td class="n">${won(i.value)}원</td></tr>`).join('')}</table>` : '<p class="muted">없음</p>'}
    <h3>최근 거래</h3>${p.trades.length ? `<table>${p.trades.slice(-12).reverse().map((t) => `<tr><td>${roundName(t.round)}</td><td>${esc(ASSET[t.asset].name)}</td><td>${t.type === 'open' ? posName(t) : t.type === 'close' ? '정리' : '강제 청산'}</td><td class="n">${won(t.amount)}원</td></tr>`).join('')}</table>` : '<p class="muted">없음</p>'}
    <form id="renameform" class="row"><input class="grow" name="name" maxlength="12" value="${esc(p.name)}" aria-label="닉네임"><button class="btn">닉네임 바꾸기</button></form>
    <div class="row between"><button class="btn" data-do="kick" data-id="${id}">내보내기</button><button class="btn main" data-do="close">닫기</button></div></div>`);
  $('#renameform').onsubmit = async (e) => { e.preventDefault(); if (await run('rename', { id, name: new FormData(e.target).get('name') }, '닉네임을 바꿨습니다')) closeSheet(); };
};
DO.kick = async ({ id }) => { const p = S.players.find((x) => x.id === id); if (await ask(`${p.name}님을 내보낼까요?`, '투자 기록이 모두 지워지고 되돌릴 수 없습니다.', '내보내기') && await run('kick', { id })) closeSheet(); };

// ---------- 오른쪽 ----------
const VIEWS = { auto: '자동', market: '시장 지도', chart: '종목 그래프', rank: '순위', holdings: '투자 현황', flow: '매매 추세', news: '뉴스' };
function side() {
  const btns = (list) => list.map(([k, t]) => `<button class="btn tiny ${S.board.view === k ? 'on' : ''}" data-do="board" data-v="${k}">${t}</button>`).join('');
  $('#boardctl').innerHTML = S.phase === 'finished' ? `<b class="small ctlhead">결과창</b>${btns(Object.entries(RESULT).filter(([k]) => !AWARDED.includes(k) || S.awardedAt))}<b class="small ctlhead">진행 화면</b>${btns(Object.entries(VIEWS).filter(([k]) => !(['auto', 'rank'].includes(k) || (k === 'holdings' && !S.awardedAt))))}` : btns(Object.entries(VIEWS));
  const sel = $('#boardasset');
  if (!sel.options.length) sel.innerHTML = '<option value="">상황판이 차례로 보여줌</option>' + META.assets.map((a) => `<option value="${a.id}">${esc(a.name)}</option>`).join('');
  if (document.activeElement !== sel) sel.value = S.board.asset;
  const info = `<img src="/api/qr.svg?u=${encodeURIComponent(S.settings.joinUrl)}" alt="접속 QR 코드" width="170" height="170"><p><b>${esc(S.settings.joinUrl)}</b></p><p class="small muted">참가자는 이 컴퓨터와 같은 와이파이에 연결해야 합니다. 주소가 열리지 않으면 게임 설정에서 다른 주소를 고르세요.</p>`;
  if ($('#joininfo').dataset.u !== S.settings.joinUrl) { $('#joininfo').innerHTML = info; $('#joininfo').dataset.u = S.settings.joinUrl; }
}
DO.board = ({ v }) => run('board', { view: v, asset: '' });
$('#boardasset').onchange = (e) => run('board', { view: 'chart', asset: e.target.value });
$('#hintform').onsubmit = async (e) => {
  e.preventDefault();
  const all = e.submitter?.value === 'all';
  if (!all && !picked.size) return toast('참가자 표에서 받을 사람을 먼저 고르세요.', true);
  const f = e.target;
  if (await run('sendHint', { message: f.message.value, to: all ? 'all' : [...picked] }, '힌트를 보냈습니다')) { f.reset(); hintPreview(); if (!all) clearPicked(); }
};
function hintPreview() { const title = $('#hintform').message.value.trim(); $('#hintpreview').innerHTML = title ? preview({ kind: 'hint', title }) : ''; }
$('#hintform').message.oninput = hintPreview;
$('#prizeform').onsubmit = async (e) => {
  e.preventDefault();
  if (!picked.size) return toast('참가자 표에서 받을 사람을 먼저 고르세요.', true);
  const amount = Math.round(Number(e.target.amount.value) * 1e4);
  const names = S.players.filter((p) => picked.has(p.id)).map((p) => p.name).join(', ');
  if (await ask('상금을 줄까요?', `${names}님에게 각각 ${won(amount)}원을 줍니다.`, '상금 주기') && await run('prize', { to: [...picked], amount }, '상금을 줬습니다')) clearPicked();
};

DO.settings = () => {
  const s = S.admin.settings; const lobby = S.phase === 'lobby'; const off = lobby ? '' : 'disabled';
  const preset = `${s.years}-${s.perYear}`;
  const presets = [['6-2', '6년, 12라운드 (상반기·하반기)'], ['3-4', '3년, 12라운드 (분기)'], ['5-3', '5년, 15라운드 (1년에 3번)'], ['5-4', '5년, 20라운드 (분기)'], ['1-4', '1년, 4라운드 (연습)']];
  const known = presets.some((p) => p[0] === preset);
  const chk = (k, t) => `<label class="check"><input type="checkbox" name="${k}" ${s[k] ? 'checked' : ''}>${t}</label>`;
  openSheet(`<form id="setform" class="stack"><h2>게임 설정</h2>${lobby ? '' : '<p class="small muted">기간, 시작 금액, 이자, 위기 확률은 게임을 시작하기 전에만 바꿀 수 있습니다.</p>'}
    <div class="form2"><label>기간<select name="preset" ${off}>${presets.map(([v, t]) => `<option value="${v}" ${v === preset ? 'selected' : ''}>${t}</option>`).join('')}<option value="custom" ${known ? '' : 'selected'}>직접 정하기</option></select></label>
    <label>거래 시간 (초)<input name="timerSec" type="number" min="10" max="3600" value="${s.timerSec}"></label></div>
    <div class="form2" id="custom" ${known ? 'hidden' : ''}><label>햇수<input name="years" type="number" min="1" max="10" value="${s.years}" ${off}></label><label>1년에 라운드<select name="perYear" ${off}><option ${s.perYear === 2 ? 'selected' : ''}>2</option><option ${s.perYear === 3 ? 'selected' : ''}>3</option><option ${s.perYear === 4 ? 'selected' : ''}>4</option></select></label></div>
    <div class="form2"><label>시작 금액 (만 원)<input name="cash" type="number" min="100" value="${s.startCash / 1e4}" ${off}></label><label>빌린 금액 이자 (라운드마다 %)<input name="borrowPct" type="number" min="0" max="10" step="0.1" value="${s.borrowPct}" ${off}></label>
    <label>위기가 더 올 확률 (1년마다 %)<input name="crisisYearPct" type="number" min="0" max="100" step="1" value="${s.crisisYearPct}" ${off}><span class="small muted">햇수를 곱합니다. 6년에 10이면 60%</span></label>
    <label>승리자 전용 뉴스 (라운드마다 건수)<input name="winnerNews" type="number" min="0" max="10" value="${s.winnerNews}"></label>
    <label>전체 공개 뉴스가 오보일 확률 (%)<input name="falsePct" type="number" min="0" max="50" step="1" value="${s.falsePct}"><span class="small muted">0이면 언제나 사실입니다</span></label>
    <label>최대 인원<input name="maxPlayers" type="number" min="1" max="100" value="${s.maxPlayers}"></label><label>급등주 적중 상금 (시작 금액의 %)<input name="guessPct" type="number" min="0" max="20" step="0.5" value="${s.guessPct}"></label>
    <label>투자자의 조언 가격 (자기 자산의 %)<input name="advicePct" type="number" min="0" max="20" step="0.1" value="${s.advicePct}"></label><label>주변 소문 가격 (자기 자산의 %)<input name="rumorPct" type="number" min="0" max="20" step="0.1" value="${s.rumorPct}"></label><label>사실 확인 가격 (자기 자산의 %)<input name="checkPct" type="number" min="0" max="20" step="0.1" value="${s.checkPct}"></label></div>
    <label>다른 참가자의 투자 공개<select name="holdings"><option value="closed">마감한 뒤에 공개</option><option value="live">실시간 공개</option><option value="off">게임이 끝나면 공개</option></select></label>
    <label>참가자들의 매수·매도가 가격에 주는 영향<select name="flowPct"><option value="0">없음</option><option value="4">약하게 (최대 4%)</option><option value="8">보통 (최대 8%)</option><option value="15">강하게 (최대 15%)</option></select></label>
    <label>하위권 한도 늘리기<select name="capEase">${[[0, '없음'], [10, '꼴찌에게 10% 더'], [20, '꼴찌에게 20% 더'], [30, '꼴찌에게 30% 더']].concat([0, 10, 20, 30].includes(s.capEase) ? [] : [[s.capEase, `꼴찌에게 ${s.capEase}% 더`]]).map(([v, t]) => `<option value="${v}" ${v === s.capEase ? 'selected' : ''}>${t}</option>`).join('')}</select><span class="small muted">등수가 낮을수록 조금씩 늘어납니다</span></label>
    <label>외국인·기관·개미의 움직임<select name="trend"><option value="auto">참가자 10명 이하일 때만 켜기</option><option value="on">항상 켜기</option><option value="off">끄기</option></select><span class="small muted">가격이 최대 ${META.trendMax}% 움직입니다${lobby ? '' : '. 다음 라운드부터 바뀝니다'}</span></label>
    <label>한 종목 투자 한도<select name="capPct">${[[20, '자산의 20%'], [30, '자산의 30% (추천)'], [50, '자산의 50%'], [100, '제한 없음']].concat([20, 30, 50, 100].includes(s.capPct) ? [] : [[s.capPct, `자산의 ${s.capPct}%`]]).map(([v, t]) => `<option value="${v}" ${v === s.capPct ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
    ${chk('leverage', '2배 레버리지 허용 (켜면 순위 차이가 크게 벌어집니다)')}${chk('showRanking', '진행 중에도 순위 공개')}${chk('hintTrade', '참가자끼리 힌트 거래 허용')}${chk('rumors', '정보 상점 열기 (거짓이 섞인 조언과 소문 판매)')}${chk('topRest', '큰손에게는 정보를 팔지 않기 (지난 라운드 상위 3명, 20명 미만이면 1명은 상점 이용 불가)')}
    <label>참가자 접속 주소<input name="joinUrl" list="urls" value="${esc(s.joinUrl)}" placeholder="${esc(S.admin.autoUrl)} (자동)"><datalist id="urls">${S.admin.urls.map((u) => `<option value="${esc(u)}">`).join('')}</datalist></label>
    <div class="row end"><button type="button" class="btn" data-do="close">취소</button><button class="btn main">저장</button></div></form>`, 'wide');
  const f = $('#setform');
  f.holdings.value = s.holdings; f.flowPct.value = s.flowPct; f.trend.value = s.trend;
  f.preset.onchange = () => { $('#custom').hidden = f.preset.value !== 'custom'; };
  f.onsubmit = async (e) => {
    e.preventDefault();
    const patch = { timerSec: Number(f.timerSec.value), maxPlayers: Number(f.maxPlayers.value), winnerNews: Number(f.winnerNews.value), falsePct: Number(f.falsePct.value), guessPct: Number(f.guessPct.value), advicePct: Number(f.advicePct.value), rumorPct: Number(f.rumorPct.value), checkPct: Number(f.checkPct.value), holdings: f.holdings.value, flowPct: Number(f.flowPct.value), trend: f.trend.value, capPct: Number(f.capPct.value), capEase: Number(f.capEase.value), leverage: f.leverage.checked, showRanking: f.showRanking.checked, hintTrade: f.hintTrade.checked, rumors: f.rumors.checked, topRest: f.topRest.checked, joinUrl: f.joinUrl.value };
    if (lobby) {
      const [y, n] = f.preset.value === 'custom' ? [f.years.value, f.perYear.value] : f.preset.value.split('-');
      Object.assign(patch, { years: Number(y), perYear: Number(n), startCash: Math.round(Number(f.cash.value) * 1e4), borrowPct: Number(f.borrowPct.value), crisisYearPct: Number(f.crisisYearPct.value) });
    }
    if (await run('settings', { patch }, '설정을 저장했습니다')) closeSheet();
  };
};
DO.resetForm = () => {
  const now = S.phase === 'lobby' ? `아직 시작하지 않은 게임입니다. 참가자 ${S.players.length}명이 접속했습니다.` : `지금 ${S.total}라운드 중 ${S.round}라운드이고 참가자는 ${S.players.length}명입니다. 진행하던 게임은 data 폴더에 기록으로 보관합니다.`;
  openSheet(`<div class="stack"><h2>게임 초기화</h2><p>${now}</p><p class="small muted">기간, 시작 금액 같은 게임 설정은 그대로 남습니다.</p>
    <div><button class="btn main wide" data-do="reset" data-keep="1">참가자는 두고 처음부터</button><p class="small muted">자산, 가격, 뉴스만 되돌립니다. 휴대폰은 다시 접속하지 않아도 됩니다.</p></div>
    <div><button class="btn buy wide" data-do="reset">모두 지우고 처음부터</button><p class="small muted">참가자도 지웁니다. 모두 닉네임을 다시 등록해야 합니다.</p></div>
    <div class="row end"><button class="btn" data-do="close">취소</button></div></div>`);
};
DO.reset = async ({ keep }) => { if (await run('reset', { keepPlayers: !!keep }, '게임을 초기화했습니다')) closeSheet(); };
DO.csv = () => {
  if (!S.players.length) return toast('내려받을 참가자 기록이 없습니다.', true);
  // 엑셀이 닉네임을 수식으로 읽지 않게 합니다
  const cell = (v) => { let t = String(v); if (typeof v === 'string' && /^[=+\-@\t]/.test(t)) t = "'" + t; return `"${t.replace(/"/g, '""')}"`; };
  const n = Math.max(...S.admin.ranking.map((r) => r.hist.length));
  const rows = [['순위', '닉네임', '자산', '수익률(%)', ...roundLabels(n)], ...S.admin.ranking.map((r) => [r.rank, r.name, r.equity, Number((r.ret * 100).toFixed(2)), ...r.hist])];
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\ufeff' + rows.map((r) => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv' }));
  a.download = '주식게임-결과.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
setInterval(paintClock, 250);
loadMeta().then(() => (pin ? enter() : login()), () => login('서버에 연결할 수 없습니다. 새로고침해 주세요.'));

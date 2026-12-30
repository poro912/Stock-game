'use strict';
const $ = (q, el = document) => el.querySelector(q);
const $$ = (q, el = document) => [...el.querySelectorAll(q)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (n) => Math.round(n).toLocaleString('ko-KR');
function won(n) {
  const a = Math.abs(n); const sign = n < 0 ? '-' : '';
  if (a >= 1e12) return `${sign}${(a / 1e12).toFixed(2)}조`;
  if (a >= 1e8) return `${sign}${Number((Math.floor(a / 1e6) / 100).toFixed(2)).toLocaleString('ko-KR')}억`;
  if (a >= 1e4) return `${sign}${Math.floor(a / 1e4).toLocaleString('ko-KR')}만`;
  return sign + num(a);
}
const signedWon = (n) => (n > 0 ? '+' : '') + won(n) + '원';
const pct = (v, d = 1) => { const x = Number((v * 100).toFixed(d)); return (x > 0 ? '+' : '') + x.toFixed(d) + '%'; };
const tone = (v) => (v > 0.00049 ? 'up' : v < -0.00049 ? 'down' : 'flat');
const delta = (v) => `<span class="${tone(v)}">${v > 0.00049 ? '▲ ' : v < -0.00049 ? '▼ ' : ''}${pct(v)}</span>`;

let META = { assets: [], sectors: [] };
let ASSET = {};
let S = null;
let offset = 0;
async function loadMeta() {
  META = await (await fetch('/api/meta')).json();
  ASSET = Object.fromEntries(META.assets.map((a) => [a.id, a]));
}
const priceOf = (id) => S.hist[id].at(-1);
// 첫 라운드에는 게임 시작 전 분기의 등락률을 보여 줍니다
const lastRet = (id) => { const h = S.hist[id]; return h.at(-1) / (h.length < 2 ? priceBefore(S.gameId, ASSET[id], h[0]) : h.at(-2)) - 1; };
const quartersOf = (id) => priceQuarters(S.gameId, ASSET[id], S.hist[id]);
const lastQuarter = (id) => { const q = quartersOf(id).at(-1); return [q[0].open, ...q.map((c) => c.close)]; };
const roundWord = () => ({ 2: '반기', 4: '분기' })[S.settings.perYear] || '회차';
// 한 해의 몇 번째 라운드인지 (i는 0부터)
const partName = (i, short) => (S.settings.perYear === 2 ? ['상반기', '하반기'][i] : `${i + 1}${short && S.settings.perYear === 3 ? '회' : roundWord()}`);
function roundName(r) {
  if (r < 1) return '시작';
  const n = S.settings.perYear;
  return `${Math.floor((r - 1) / n) + 1}년차 ${partName((r - 1) % n)}`;
}
const PHASE = { lobby: '참가자 모집 중', briefing: '거래 준비 중', trading: '거래 중', closed: '거래 마감', finished: '게임 종료' };

const targetName = (k) => (k === 'all' ? '주식 전체' : k === 'kr' ? '국내 주식' : k === 'us' ? '해외 주식' : k.startsWith('s:') ? k.slice(2) + ' 업종' : ASSET[k]?.name || k);
const effectChips = (e) => Object.entries(e || {}).map(([k, v]) => `<span class="chip">${esc(targetName(k))} <b class="${tone(v)}">${v > 0 ? '+' : ''}${v}%</b></span>`).join('');
// 외국인·기관·개미: 게임 속 투자자 무리의 움직임. 결과(pct)는 라운드가 넘어간 뒤에만 옵니다
const trendsAt = (round) => (S.trends || []).filter((t) => t.round === round);
const trendTag = (t) => `<span class="tag trend-${t.who}">${META.trends[t.who].name}</span>`;
const trendText = (t) => `${esc(t.group)} ${t.up ? '<b class="up">사 모으는 중</b>' : '<b class="down">파는 중</b>'}`;
const trendRow = (t) => `<div class="row between"><span>${trendTag(t)} ${esc(t.group)} ${t.up ? '매수' : '매도'}<br><span class="small muted">${t.up === t.pct > 0 ? '예상대로 움직였습니다' : '예상과 반대로 움직였습니다'}</span></span>${delta(t.pct / 100)}</div>`;
const flowOf = (id) => S.flow?.items.find((x) => x.asset === id);
const flowText = (f) => `산 사람 ${f.buy}명, 판 사람 ${f.sell}명`;
const CRISIS = { start: '위기 발생', on: '위기 지속', end: '위기 해소' };
// 소식통: 이름, 믿을 만한 정도, 틀렸을 때의 말
const SOURCE = {
  news: ['뉴스', '대체로 사실', '오보였습니다'],
  advice: ['투자자의 조언', '대체로 맞음', '틀린 조언이었습니다'],
  rumor: ['주변 소문', '절반쯤은 거짓', '헛소문이었습니다'],
};
const sourceTag = (n) => (n.kind === 'check' ? '<span class="tag gold">사실 확인</span>' : SOURCE[n.source] ? `<span class="tag src-${n.source}">${SOURCE[n.source][0]}</span>` : '');
// 지난 라운드의 오보에 대한 정정 보도
const misreport = (n) => n.fake && n.source === 'news';
const CORRECTION = '취재 결과 사실과 다른 것으로 확인돼 바로잡습니다. 이 보도로는 가격이 움직이지 않았습니다.';
const correction = (n) => `“${n.title}” 보도는 사실이 아니었습니다`;
const wrongTag = (n) => (n.fake ? `<span class="tag fake">${(SOURCE[n.source] || SOURCE.rumor)[2]}</span>` : '');
// 공개 전에는 정확한 숫자 대신 방향만 보여 줍니다
const MOVE = { '2': '▲ 크게 오를 듯', '1': '▲ 오를 듯', '-1': '▼ 내릴 듯', '-2': '▼ 크게 내릴 듯' };
const moveChips = (m) => Object.entries(m || {}).map(([k, v]) => `<span class="chip">${esc(targetName(k))} <b class="${tone(v)}">${MOVE[v]}</b></span>`).join('');
const crisisTag = (n) => { const k = n.crisis?.stage || n.crisis; return k ? `<span class="tag crisis-${k}">${CRISIS[k]}</span>` : ''; };
const posName = (o) => (o.dir < 0 ? '공매도' : '매수') + (o.lev > 1 ? ' 2배' : '');

// ---------- 서버 통신 ----------
async function api(path, body, token) {
  let res;
  try {
    res = await fetch('/api/' + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) });
  } catch { throw new Error('서버에 연결할 수 없습니다. 와이파이를 확인하세요.'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || '요청을 처리하지 못했습니다.');
  return data;
}

// 끊기면 스스로 다시 연결합니다. 휴대폰 화면을 껐다 켜도 이어집니다.
// 화면이 새로 바뀌었으면 새로고침합니다. 창을 열었거나 입력하는 중이면 끝날 때까지 기다립니다.
let build = 0; let stale = false;
function checkBuild(b) { if (b && build && b !== build) stale = true; build = b || build; refreshIfStale(); }
function refreshIfStale() { if (stale && !$('#sheet').open && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)) { stale = false; location.reload(); } }
setInterval(refreshIfStale, 1000);

function connect(role, token, on) {
  let ctrl; let seen = Date.now(); let stopped = false;
  const watch = setInterval(() => { if (Date.now() - seen > 20000) ctrl?.abort(); }, 3000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - seen > 9500) ctrl?.abort(); });
  const stop = () => { stopped = true; clearInterval(watch); ctrl?.abort(); };
  (async () => {
    while (!stopped) {
      ctrl = new AbortController(); seen = Date.now();
      try {
        const res = await fetch('/api/stream?role=' + role, { headers: token ? { Authorization: 'Bearer ' + token } : {}, signal: ctrl.signal, cache: 'no-store' });
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))).error;
          if (res.status < 500) { stop(); on.fail?.(err || '접속할 수 없습니다.'); return; }
          throw new Error();
        }
        const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = '';
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          seen = Date.now(); buf += dec.decode(value, { stream: true });
          let i;
          while ((i = buf.indexOf('\n\n')) >= 0) {
            const m = /^event: (.*)\ndata: (.*)$/s.exec(buf.slice(0, i)); buf = buf.slice(i + 2);
            if (!m) continue;
            document.body.classList.remove('offline');
            const data = JSON.parse(m[2]);
            if (m[1] === 'state') { const old = S; S = data; offset = data.now - Date.now(); try { on.state(old); } catch (e) { console.error(e); } checkBuild(data.build); } // 화면을 그리다 오류가 나도 연결은 유지합니다
            else if (m[1] === 'gone') { stop(); on.fail?.('진행자가 참가 정보를 정리했습니다. 다시 접속해 주세요.'); return; }
            else if (m[1] === 'ping') checkBuild(data.build);
            else on[m[1]]?.(data);
          }
        }
      } catch (e) { if (e.name !== 'AbortError' && !(e instanceof TypeError) && e.message) console.error(e); }
      ctrl.abort(); // 다시 접속하기 전에 이전 연결을 확실히 끊습니다
      if (stopped) return;
      document.body.classList.add('offline');
      await new Promise((r) => setTimeout(r, 1200));
    }
  })();
  return stop;
}

// ---------- 뉴스와 관련 종목 ----------
// 뉴스에 이미 적힌 낱말로만 찾으므로 숨은 영향은 드러나지 않습니다.
const WORDS = [['반도체', 'samsung hynix nvidia'], ['메모리', 'samsung hynix'], ['항공사', 'korair'], ['하늘길', 'korair'], ['은행', 'kb'], ['유가', 'exxon korair kepco'], ['정유', 'exxon'], ['에너지 기업', 'exxon'], ['전력 회사', 'kepco'], ['전력 소비', 'kepco'], ['전기차', 'tesla lgensol hyundai'], ['배터리', 'lgensol'], ['바이오', 'celltrion sbio pfizer'], ['백신', 'celltrion sbio pfizer'], ['제약사', 'celltrion sbio pfizer'], ['방산', 'hanwha'], ['무기', 'hanwha'], ['함정', 'hhi'], ['선박', 'hhi'], ['조선소', 'hhi'], ['빅테크', 'apple microsoft google amazon'], ['플랫폼', 'naver kakao google amazon'], ['인터넷', 'naver kakao'], ['게임', 'krafton'], ['음악', 'hybe'], ['엔터', 'hybe krafton netflix'], ['음료', 'coke'], ['금리', 'f_bond kb'], ['안전 자산', 'f_gold f_bond'], ['국내 주식', 'f_kr'], ['국내 증시', 'f_kr'], ['국내 대형주', 'f_kr'], ['뉴욕 증시', 'f_us'], ['미국 증시', 'f_us'], ['후판', 'posco'], ['철강', 'posco']];
function related(n) {
  n = { ...n, title: n.title.replaceAll('하이브리드', '') }; // 회사 이름 ‘하이브’로 잘못 읽지 않게 합니다
  if (n.kind === 'stock') return META.assets.filter((a) => a.type === 'stock' && (n.title.includes(a.name) || n.title.startsWith(a.short))).map((a) => a.id);
  const text = `${n.title} ${n.body || ''}`;
  const ids = META.assets.filter((a) => a.type === 'stock' && text.includes(a.name)).map((a) => a.id);
  for (const [w, list] of WORDS) if (text.includes(w)) ids.push(...list.split(' '));
  return [...new Set(ids)].slice(0, 5);
}
const relatedChips = (n) => { const ids = related(n); return ids.length ? `<div class="row chips"><span class="small muted">관련 종목</span>${ids.map((id) => `<button class="btn tiny" data-do="asset" data-id="${id}">${esc(ASSET[id].short)}</button>`).join('')}</div>` : ''; };
// 참가자가 받는 정보 한 건. 진행자 화면의 미리보기도 같은 모양을 씁니다.
const truthTag = (n) => (n.truth === undefined ? '' : `<span class="tag ${n.truth ? 'truth' : 'fake'}">확인 결과: ${n.truth ? '사실' : '거짓'}</span>`);
const checkButton = (n) => (n.checkable ? `<button class="btn tiny" data-do="verify" data-id="${n.id}">사실인지 확인하기 (${won(S.me.check.price)}원)</button>` : '');
function hintCard(n) {
  return `<article class="hint"><div class="row">${sourceTag(n) || '<span class="tag">진행자 힌트</span>'}${crisisTag(n)}${n.via ? `<span class="small muted">${esc(n.via)}님과 거래해 받음</span>` : n.paid !== undefined ? '<span class="small muted">상점에서 구매</span>' : n.personal ? '<span class="small muted">승리자 전용</span>' : '<span class="small muted">전체 공개</span>'}${n.open ? wrongTag(n) : truthTag(n)}</div>
    <h3>${esc(n.title)}</h3>${n.body ? `<p class="small">${esc(n.body)}</p>` : ''}${n.open && n.realTitle !== n.title ? `<p class="small">실제 내용: ${esc(n.realTitle)}</p>` : ''}${n.open && n.fake ? '' : `<div>${n.open ? effectChips(n.effects) : moveChips(n.moves)}</div>`}${n.open ? '' : relatedChips(n)}${checkButton(n)}</article>`;
}

// ---------- 타이머 ----------
function secondsLeft() {
  if (!S || S.phase !== 'trading') return null;
  return Math.max(0, Math.ceil((S.endsAt ? S.endsAt - Date.now() - offset : S.remaining) / 1000));
}
const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
function paintClock() {
  const s = secondsLeft();
  $$('[data-clock]').forEach((el) => {
    el.textContent = s === null ? '' : clock(s) + (S.endsAt ? '' : ' 멈춤');
    el.classList.toggle('soon', s !== null && s <= 10);
  });
  return s;
}

// ---------- 알림과 창 ----------
function toast(msg, bad) {
  let box = $('#toasts');
  if (!box) { box = document.createElement('div'); box.id = 'toasts'; box.setAttribute('role', 'status'); }
  ($('dialog[open]') || document.body).append(box); // 열린 창 위에도 보이게 합니다
  const t = document.createElement('div');
  t.className = 'toast' + (bad ? ' bad' : ''); t.textContent = msg;
  box.append(t);
  while (box.children.length > 2) box.firstChild.remove(); // 화면을 가리지 않게 두 개까지만
  setTimeout(() => t.remove(), 3500);
}
const act = async (fn, done) => { try { await fn(); if (done) toast(done); return true; } catch (e) { toast(e.message, true); return false; } };

function openSheet(html, cls = '') {
  const d = $('#sheet');
  d.className = cls;
  const top = d.open ? d.scrollTop : 0;
  d.innerHTML = html;
  if (!d.open) d.showModal();
  d.scrollTop = top;
  return d;
}
const closeSheet = () => { if ($('#sheet').open) $('#sheet').close(); };
function ask(title, body, ok) {
  return new Promise((done) => {
    const d = document.createElement('dialog');
    d.className = 'ask';
    d.innerHTML = `<h2>${esc(title)}</h2><p>${esc(body)}</p><div class="row end"><button value="" class="btn">취소</button><button value="ok" class="btn main">${esc(ok)}</button></div>`;
    d.onclick = (e) => { const b = e.target.closest('button'); if (b) { d.close(b.value); d.onclose(); } }; // 닫힘 신호가 늦게 오는 기기가 있어 바로 답합니다
    d.onclose = () => { d.remove(); done(d.returnValue === 'ok'); };
    document.body.append(d); d.showModal();
  });
}
const DO = { close: closeSheet };
document.addEventListener('click', (e) => {
  if (e.target.id === 'sheet') return closeSheet(); // 바깥을 누르면 닫힙니다
  const el = e.target.closest('[data-do]');
  if (el && !el.disabled) DO[el.dataset.do]?.(el.dataset, el);
});

// ---------- 그래프 ----------
function miniSpark(values, w = 64, h = 24) {
  if (values.length < 2) return `<svg class="minispark" width="${w}" height="${h}" aria-hidden="true"></svg>`;
  const lo = Math.min(...values); const hi = Math.max(...values); const r = hi - lo || 1;
  const pts = values.map((v, i) => `${(2 + (i / (values.length - 1)) * (w - 4)).toFixed(1)},${(h - 3 - ((v - lo) / r) * (h - 6)).toFixed(1)}`).join(' ');
  return `<svg class="spark" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true"><polyline points="${pts}"/></svg>`;
}
function niceTicks(lo, hi, n = 4) {
  if (lo === hi) { const pad = Math.abs(lo) * 0.05 || 1; lo -= pad; hi += pad; }
  const raw = (hi - lo) / n; const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].find((m) => m * mag >= raw) * mag;
  const out = [];
  for (let k = Math.floor(lo / step); k <= Math.ceil(hi / step - 1e-9); k++) out.push(k * step);
  return out;
}
// series: [{ name, values, color }], color가 없으면 배경 선으로 그립니다.
function lineChart(el, { series, labels, fmt, axis = fmt, height = 220, base = null, size = 12 }) {
  const w = Math.max(240, el.clientWidth); const h = height;
  const all = series.flatMap((s) => s.values).concat(base ?? []);
  const ticks = niceTicks(Math.min(...all), Math.max(...all));
  const lo = ticks[0]; const hi = ticks.at(-1);
  const L = Math.max(...ticks.map((t) => [...axis(t)].reduce((x, c) => x + (/[가-힣]/.test(c) ? 1 : 0.62), 0))) * size + 12;
  const R = 14; const T = size; const B = size * 2;
  const n = labels.length;
  const x = (i) => (n < 2 ? L : L + (i / (n - 1)) * (w - L - R));
  const y = (v) => T + (1 - (v - lo) / (hi - lo)) * (h - T - B);
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor((w - L) / (size * 6.5)))));
  const front = series.filter((s) => s.color);
  const path = (s) => s.values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join('');
  el.classList.add('chart');
  el.innerHTML = `<svg width="${w}" height="${h}" role="img" aria-label="${esc(front.map((s) => `${s.name} ${fmt(s.values.at(-1))}`).join(', '))}" font-size="${size}">
    ${ticks.map((t) => `<line class="grid" x1="${L}" x2="${w - R}" y1="${y(t)}" y2="${y(t)}"/><text class="axis" x="${L - 8}" y="${y(t) + size * 0.35}" text-anchor="end">${axis(t)}</text>`).join('')}
    ${base !== null ? `<line class="base" x1="${L}" x2="${w - R}" y1="${y(base)}" y2="${y(base)}"/>` : ''}
    ${labels.map((t, i) => (i % every === 0 ? `<text class="axis" x="${x(i)}" y="${h - size * 0.4}" text-anchor="${i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}">${esc(t)}</text>` : '')).join('')}
    ${series.filter((s) => !s.color).map((s) => `<path class="back" d="${path(s)}"/>`).join('')}
    ${[...front].reverse().map((s) => `<path class="line" d="${path(s)}" stroke="${s.color}"/><circle cx="${x(s.values.length - 1)}" cy="${y(s.values.at(-1))}" r="5" fill="${s.color}" stroke="#fff" stroke-width="2"/>`).join('')}
    <line class="cross" y1="${T}" y2="${h - B}" visibility="hidden"/></svg><div class="tip" hidden></div>`;
  const tip = $('.tip', el); const cross = $('.cross', el);
  const move = (e) => {
    const px = e.clientX - el.getBoundingClientRect().left;
    const i = n < 2 ? 0 : Math.max(0, Math.min(n - 1, Math.round(((px - L) / (w - L - R)) * (n - 1))));
    cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.setAttribute('visibility', 'visible');
    tip.hidden = false;
    tip.innerHTML = `<b>${esc(labels[i])}</b>` + front.map((s) => `<div><i style="background:${s.color}"></i>${esc(s.name)} <b>${fmt(s.values[i] ?? s.values.at(-1))}</b></div>`).join('');
    tip.style.left = Math.max(0, Math.min(w - tip.offsetWidth, x(i) + (x(i) > w / 2 ? -tip.offsetWidth - 10 : 10))) + 'px';
  };
  el.onpointermove = move; el.onpointerdown = move;
  el.onpointerleave = () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); };
}

// ---------- 가격 그래프 (캔들 · 선) ----------
const UP = '#c81e33'; const DOWN = '#1550c8';
const chartLook = { type: localStorage.getItem('chart-type') === 'line' ? 'line' : 'candle', range: localStorage.getItem('chart-range') || 'year' };
const RANGES = { one: '1라운드', year: '1년', all: '전체' };
const chartTools = () => `<div class="charttools"><div class="seggroup">${[['candle', '캔들'], ['line', '선']].map(([k, t]) => `<button type="button" class="${chartLook.type === k ? 'on' : ''}" aria-pressed="${chartLook.type === k}" data-do="chartLook" data-type="${k}">${t}</button>`).join('')}</div><div class="seggroup">${Object.entries(RANGES).map(([k, t]) => `<button type="button" class="${chartLook.range === k ? 'on' : ''}" aria-pressed="${chartLook.range === k}" data-do="chartLook" data-range="${k}">${t}</button>`).join('')}</div></div>`;
const chartNote = () => (chartLook.type === 'candle' ? '빨간 막대는 오른 기간, 파란 막대는 내린 기간이에요. 가는 선은 그동안의 최고가와 최저가예요.' : '한 라운드 동안 올랐으면 빨간 선, 내렸으면 파란 선이에요.');
DO.chartLook = ({ type, range }) => {
  if (type) { chartLook.type = type; localStorage.setItem('chart-type', type); }
  if (range) { chartLook.range = range; localStorage.setItem('chart-range', range); }
  drawPrice();
};
let priceView = null; // 지금 그려진 가격 그래프
const drawnOnce = new Set();
function priceChart(el, opt) { priceView = { el, ...opt }; drawPrice(); }
function drawPrice() {
  if (!priceView?.el.isConnected) return;
  const { el, id, height, size = 12, marks = [] } = priceView;
  $$('[data-charttools]').forEach((e) => { e.innerHTML = chartTools(); });
  $$('[data-chartnote]').forEach((e) => { e.textContent = chartNote(); });
  const all = quartersOf(id);
  const count = { one: 1, year: S.settings.perYear, all: all.length }[chartLook.range] || S.settings.perYear;
  const first = Math.max(0, all.length - count); const quarters = all.slice(first);
  const w = Math.max(240, el.clientWidth); const h = height;
  const flat = quarters.flat();
  const ticks = niceTicks(Math.min(...flat.map((c) => c.low), ...marks.map((m) => m.v)), Math.max(...flat.map((c) => c.high), ...marks.map((m) => m.v)));
  const lo = ticks[0]; const hi = ticks.at(-1);
  const L = Math.max(...ticks.map((t) => num(t).length)) * size * 0.62 + 12; const R = 12; const T = size; const B = size * 2;
  const y = (v) => T + (1 - (v - lo) / (hi - lo)) * (h - T - B);
  const qw = (w - L - R) / quarters.length; const qx = (i) => L + i * qw;
  // 캔들이 너무 가늘어지면 몇 주씩 묶어서 보여 줍니다
  const merge = [1, 2, 3, 4, 6, 12].find((m) => (qw / WEEKS) * m >= size * 0.5) || WEEKS;
  const bars = quarters.flatMap((q, i) => { const list = mergeCandles(q, merge); const step = qw / list.length; return list.map((c, k) => ({ ...c, q: i, k, x: qx(i) + step * (k + 0.5), step })); });
  const tone2 = (a, b) => (b >= a ? UP : DOWN);
  const label = (i) => (first + i === 0 ? '시작 전' : `${Math.floor((first + i - 1) / S.settings.perYear) + 1}년 ${partName((first + i - 1) % S.settings.perYear, true)}`);
  const every = Math.max(1, Math.ceil((size * 5) / qw));
  const now = priceOf(id);
  const plot = chartLook.type === 'candle'
    ? bars.map((c) => { const bw = Math.min(size * 1.6, Math.max(2, c.step * 0.66)); const top = y(Math.max(c.open, c.close)); return `<g fill="${tone2(c.open, c.close)}"><rect x="${(c.x - Math.max(1, bw * 0.08)).toFixed(1)}" y="${y(c.high).toFixed(1)}" width="${(Math.max(1, bw * 0.08) * 2).toFixed(1)}" height="${Math.max(1, y(c.low) - y(c.high)).toFixed(1)}"/><rect x="${(c.x - bw / 2).toFixed(1)}" y="${top.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(1.5, Math.abs(y(c.open) - y(c.close))).toFixed(1)}"/></g>`; }).join('')
    : quarters.map((q, i) => { const pts = [q[0].open, ...q.flatMap((c) => c.path.slice(1))]; const d = pts.map((v, k) => `${k ? 'L' : 'M'}${(qx(i) + (k / (pts.length - 1)) * qw).toFixed(1)} ${y(v).toFixed(1)}`).join(''); const c = tone2(pts[0], pts.at(-1)); return `<path d="${d}L${qx(i) + qw} ${h - B}L${qx(i)} ${h - B}Z" fill="${c}" opacity=".1"/><path class="line" d="${d}" stroke="${c}"/>`; }).join('') + `<circle cx="${w - R}" cy="${y(now)}" r="5" fill="${tone2(quarters.at(-1)[0].open, now)}" stroke="#fff" stroke-width="2"/>`;
  el.classList.add('chart');
  el.innerHTML = `<svg width="${w}" height="${h}" role="img" aria-label="${esc(ASSET[id].name)} 가격 그래프, 지금 ${num(now)}원" font-size="${size}">
    ${ticks.map((t) => `<line class="grid" x1="${L}" x2="${w - R}" y1="${y(t)}" y2="${y(t)}"/><text class="axis" x="${L - 8}" y="${y(t) + size * 0.35}" text-anchor="end">${num(t)}</text>`).join('')}
    ${first === 0 && quarters.length > 1 ? `<rect x="${L}" y="${T}" width="${qw}" height="${h - T - B}" fill="#8995ad" opacity=".12"/>` : ''}
    ${quarters.map((_, i) => `${i ? `<line class="split" x1="${qx(i)}" x2="${qx(i)}" y1="${T}" y2="${h - B}"/>` : ''}${(quarters.length - 1 - i) % every === 0 ? `<text class="axis" x="${qx(i) + qw / 2}" y="${h - size * 0.4}" text-anchor="middle">${label(i)}</text>` : ''}`).join('')}
    <g class="plot">${plot}</g><line class="nowline" x1="${L}" x2="${w - R}" y1="${y(now)}" y2="${y(now)}"/>${marks.map((m) => `<line class="base" x1="${L}" x2="${w - R}" y1="${y(m.v)}" y2="${y(m.v)}"/><text class="marktext" x="${L + 4}" y="${y(m.v) - 5}">${esc(m.name)} ${num(m.v)}원</text>`).join('')}<line class="cross" y1="${T}" y2="${h - B}" visibility="hidden"/></svg><div class="tip" hidden></div>`;
  // 새 라운드의 가격은 처음 볼 때 한 번, 왼쪽에서 오른쪽으로 움직이며 나타납니다
  const seen = S.gameId + id + all.length;
  if (!drawnOnce.has(seen)) {
    drawnOnce.add(seen);
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) $('.plot', el).animate([{ clipPath: `inset(-10px ${100 / quarters.length}% -10px 0)` }, { clipPath: 'inset(-10px -10px -10px 0)' }], { duration: 1800, easing: 'linear' });
  }
  const tip = $('.tip', el); const cross = $('.cross', el);
  const move = (e) => {
    const px = e.clientX - el.getBoundingClientRect().left;
    const c = bars.reduce((a, b) => (Math.abs(b.x - px) < Math.abs(a.x - px) ? b : a));
    cross.setAttribute('x1', c.x); cross.setAttribute('x2', c.x); cross.setAttribute('visibility', 'visible');
    tip.hidden = false;
    tip.innerHTML = `<b>${label(c.q)}${merge < WEEKS ? ` ${c.k * merge + 1}${merge > 1 ? `~${(c.k + 1) * merge}` : ''}주` : ''}</b><div>시작 ${num(c.open)}원</div><div>최고 ${num(c.high)}원</div><div>최저 ${num(c.low)}원</div><div>마감 <b>${num(c.close)}원</b></div>`;
    tip.style.left = Math.max(0, Math.min(w - tip.offsetWidth, c.x + (c.x > w / 2 ? -tip.offsetWidth - 10 : 10))) + 'px';
  };
  el.onpointermove = move; el.onpointerdown = move;
  el.onpointerleave = () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); };
}
const COLORS = ['#5a3bd6', '#d9601a', '#00917a'];
const roundLabels = (n) => Array.from({ length: n }, (_, i) => (i ? `${Math.floor((i - 1) / S.settings.perYear) + 1}년 ${partName((i - 1) % S.settings.perYear, true)}` : '시작'));
const legend = (list) => `<div class="legend">${list.map((s) => `<span><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join('')}</div>`;

// 투자 구성 막대: 색은 투자 방식, 이름은 막대 안 글자로 구분합니다.
const KIND = { long: '매수', lev: '레버리지 2배', short: '공매도', fund: '펀드', cash: '현금' };
const kindOf = (i) => (i.dir < 0 ? 'short' : ASSET[i.asset].type === 'fund' ? 'fund' : i.lev > 1 ? 'lev' : 'long');
function mixBar(h) {
  const total = h.cash + h.items.reduce((t, i) => t + i.value, 0) || 1;
  const seg = (v, kind, label) => (v / total < 0.002 ? '' : `<span class="seg k-${kind}" style="flex:${v / total} 1 0" title="${esc(label)} ${won(v)}원 (${KIND[kind]})"><em>${esc(label)}<span> ${won(v)}</span></em></span>`);
  return `<div class="mix">${h.items.map((i) => seg(i.value, kindOf(i), ASSET[i.asset].name + (i.dir < 0 && i.lev > 1 ? ' 2배' : ''))).join('')}${seg(h.cash, 'cash', '현금')}</div>`;
}
const fitMix = (root = document) => $$('.seg em', root).forEach((e) => {
  const over = () => e.offsetWidth + 4 > e.parentNode.clientWidth;
  if (over()) e.lastChild.hidden = true; // 금액을 먼저 빼고, 그래도 좁으면 이름도 숨깁니다
  if (over()) e.hidden = true;
});
const mixLegend = () => `<div class="legend">${Object.entries(KIND).filter(([k]) => k !== 'lev' || S.settings.leverage || $('.k-lev')).map(([k, v]) => `<span><i class="k-${k}"></i>${v}</span>`).join('')}</div>`;

// ---------- 시장 지도 ----------
// 업종별로 묶고, 칸 크기는 회사 규모, 색은 직전 라운드 등락률을 뜻합니다.
const MAP_STEPS = [[-0.12, '#1550c8', '-12%', '#fff'], [-0.05, '#86b4f6', '-5%'], [-0.01, '#d5e5fd', '-1%'], [0, '#eceff4', '0%'], [0.01, '#fddadc', '+1%'], [0.05, '#f7959d', '+5%'], [0.12, '#c81e33', '+12%', '#fff']];
const mapStyle = ([, bg, , fg = '#0f1729']) => `background:${bg};color:${fg}`;
function mapColor(v) {
  const a = Math.abs(v); const i = a < 0.01 ? 0 : a < 0.05 ? 1 : a < 0.12 ? 2 : 3;
  return mapStyle(MAP_STEPS[3 + Math.sign(v) * i]);
}
// 정사각형에 가깝게 칸을 나눕니다 (squarified treemap)
function squarify(items, x, y, w, h) {
  const total = items.reduce((t, i) => t + i.size, 0);
  const list = [...items].sort((a, b) => b.size - a.size).map((i) => ({ ...i, area: (i.size / total) * w * h }));
  const out = [];
  while (list.length) {
    const side = Math.min(w, h); let row = []; let best = Infinity;
    while (list.length) {
      const next = [...row, list[0]]; const sum = next.reduce((t, i) => t + i.area, 0); const d = sum / side;
      const worst = Math.max(...next.map((i) => Math.max(d / (i.area / d), i.area / d / d)));
      if (row.length && worst > best) break;
      row = next; best = worst; list.shift();
    }
    const d = row.reduce((t, i) => t + i.area, 0) / side; let p = 0;
    for (const i of row) {
      const len = i.area / d;
      out.push(w >= h ? { ...i, x, y: y + p, w: d, h: len } : { ...i, x: x + p, y, w: len, h: d });
      p += len;
    }
    if (w >= h) { x += d; w -= d; } else { y += d; h -= d; }
  }
  return out;
}
const textEm = (t) => [...t].reduce((s, c) => s + (/[가-힣]/.test(c) ? 1 : 0.66), 0);
function marketMap(el, { head = 14, max = 20, min = 9.5, gap = 8, own = {} } = {}) {
  const groups = {};
  for (const a of META.assets) (groups[a.group] ??= []).push(a);
  const list = Object.entries(groups).map(([name, items]) => ({ name, items, size: items.reduce((t, a) => t + a.size, 0) }));
  const px = (r) => `left:${r.x.toFixed(1)}px;top:${r.y.toFixed(1)}px;width:${r.w.toFixed(1)}px;height:${r.h.toFixed(1)}px`;
  const bar = head * 1.8;
  el.innerHTML = squarify(list, 0, 0, el.clientWidth + gap, el.clientHeight + gap).map((g) => { // 바깥쪽 틈이 남지 않게 gap만큼 넓혀 나눕니다
    const w = g.w - gap; const h = g.h - gap;
    return `<section class="mapgroup" style="${px({ ...g, w, h })}"><h3 style="font-size:${Math.min(head, (w - 4) / textEm(g.name)).toFixed(1)}px;height:${bar}px;line-height:${bar}px"><button data-do="group" data-k="${esc(g.name)}">${esc(g.name)}</button></h3>${squarify(g.items, 0, bar, w, h - bar).map((a) => {
      const v = lastRet(a.id);
      const f = Math.min(max, (a.w * 0.8 - 6) / textEm(a.short), a.h * 0.2); // 칸 안에 여백을 남깁니다
      const change = `${v > 0.00049 ? '▲' : v < -0.00049 ? '▼' : ''}${pct(Math.abs(v)).replace('+', '')}`;
      const p = Math.min(f, (a.w * 0.8 - 6) / (textEm(change) + 0.5), max);
      const price = `${num(priceOf(a.id))}원`; const small = f * 0.65; const showPrice = small >= min * 1.1 && a.h > f * 5.5 && small * textEm(price) < a.w * 0.8; // 넉넉히 들어갈 때만 가격을 적습니다
      return `<button class="maptile" data-do="asset" data-id="${a.id}" style="${px({ ...a, w: a.w - 3, h: a.h - 3 })};${mapColor(v)}" aria-label="${esc(a.name)} ${num(priceOf(a.id))}원 ${pct(v)}" title="${esc(a.name)}: ${esc(a.desc)}"><b style="font-size:${Math.max(min, f).toFixed(1)}px">${esc(a.short)}</b>${change ? `<span style="font-size:${Math.max(min, p).toFixed(1)}px">${change}</span>` : ''}${showPrice ? `<small style="font-size:${small.toFixed(1)}px">${price}</small>` : ''}${own[a.id] ? '<i>보유</i>' : ''}</button>`;
    }).join('')}</section>`;
  }).join('');
}
const guide = (a) => `<div class="guide"><p>${esc(a.desc)}</p><dl><dt class="up">▲ 오를 때</dt><dd>${esc(a.up)}</dd><dt class="down">▼ 내릴 때</dt><dd>${esc(a.down)}</dd></dl></div>`;
const mapLegend = () => `<div class="maplegend"><span>칸이 클수록 큰 회사, 색은 직전 라운드 등락률</span><div>${MAP_STEPS.map((s) => `<b style="${mapStyle(s)}">${s[2]}</b>`).join('')}</div></div>`;

// ---------- 돌아보기 (상황판과 휴대폰 결과 화면이 함께 씁니다) ----------
// 결과창의 탭. 진행 중에 보는 화면(시장 지도, 뉴스 등)과 따로 둡니다.
// 순서대로 전체 종목, 둘러보기(위기, 몰린 종목, 라운드별 흐름), 시상입니다.
const RESULT = { stocks: '전체 종목', crisis: '위기', crowd: '몰린 종목', recap: '라운드별 흐름', result: '시상식', awards: '오늘의 상', rank: '최종 순위' };
const AWARDED = ['awards', 'rank']; // 시상식을 시작한 뒤에만 여는 탭
const awardCards = (list = S.awards) => list.map((a) => `<div class="award"><span class="tag gold">${esc(a.title)}</span><b>${a.players.map((n) => `<span class="inline">${esc(n)}</span>`).join(', ')}</b><span class="small muted">${esc(a.text)}</span></div>`).join('');
const REVEAL = 7800; // 시상식에서 1위까지 발표하는 데 걸리는 시간
const assetRet = (id) => S.hist[id].at(-1) / S.hist[id][0] - 1;
const shortName = (id) => esc(ASSET[id].short);
// 시작부터 끝까지의 가격 선. 붉은 바탕은 위기였던 기간입니다.
function spark(id) {
  const h = S.hist[id]; const n = h.length - 1; const lo = Math.min(...h); const span = Math.max(...h) - lo || 1;
  const x = (i) => ((i / n) * 100).toFixed(2); const y = (v) => (37 - ((v - lo) / span) * 34).toFixed(2);
  return `<svg class="spark" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true">${S.recap.crises.map((c) => `<rect x="${x(c.from - 1)}" y="0" width="${x(c.to - c.from + 1)}" height="40"/>`).join('')}<line x1="0" x2="100" y1="${y(h[0])}" y2="${y(h[0])}"/><path class="${tone(assetRet(id))}" d="${h.map((v, i) => (i ? 'L' : 'M') + x(i) + ' ' + y(v)).join('')}"/></svg>`;
}
const stockGrid = () => `<div class="sparks">${META.assets.map((a) => a.id).sort((a, b) => assetRet(b) - assetRet(a)).map((id) => `<button data-do="asset" data-id="${id}" title="${esc(ASSET[id].name)}: ${num(S.hist[id][0])}원에서 ${num(S.hist[id].at(-1))}원, 최고 ${num(Math.max(...S.hist[id]))}원, 최저 ${num(Math.min(...S.hist[id]))}원"><span class="row between"><b>${shortName(id)}</b>${delta(assetRet(id))}</span>${spark(id)}</button>`).join('')}</div>`;
const stockNote = () => `왼쪽 위부터 많이 오른 순서입니다. 점선은 시작 가격${S.recap.crises.length ? ', 붉은 바탕은 위기였던 기간' : ''}이고, 세로 눈금은 종목마다 다릅니다.`;
const crisisCards = () => S.recap.crises.map((c) => `<article class="story"><div class="row between"><h3>${esc(c.name)}</h3><span class="small muted">${roundName(c.from)}${c.to > c.from ? ` ~ ${roundName(c.to)}` : ''}</span></div>
  <p>주식이 평균 ${delta(c.drop)} ${c.drop < 0 ? '내렸' : '올랐'}${c.rebound === null ? '습니다' : `고, 해소되자 ${delta(c.rebound)} ${c.rebound < 0 ? '내렸' : '올랐'}습니다`}.</p>
  <p class="small">가장 큰 타격 <b>${shortName(c.down.asset)}</b> ${delta(c.down.ret)}, 가장 강했던 곳 <b>${shortName(c.up.asset)}</b> ${delta(c.up.ret)}</p>
  <p class="small">위기가 온 라운드에 ${S.players.length}명 중 <b>${c.lost}명</b>이 손해를 봤고, 자산은 평균 ${delta(c.people)} 변했습니다.${c.best && c.best.ret > 0.0005 ? ` <b>${esc(c.best.name)}</b>님은 ${delta(c.best.ret)}로 가장 잘 버텼습니다.` : ''}</p></article>`).join('') || '<p class="muted">이번 게임에는 위기가 없었습니다.</p>';
const crowdRows = (n) => S.recap.crowd.slice(0, n).map((c) => `<article class="story"><div class="row between"><h3>${esc(ASSET[c.asset].name)}</h3><span class="small">게임 전체 ${delta(c.ret)}</span></div>
  <p class="small">${[c.buy ? `<b>${c.buy}명</b>이 사고` : '', c.short ? `<b>${c.short}명</b>이 공매도하고` : ''].filter(Boolean).join(', ').replace(/사고$/, '샀습니다').replace(/공매도하고$/, '공매도했습니다')}.${S.settings.flowPct && c.peak ? ` ${roundName(c.peak.round)}에 가장 몰려(${[c.peak.buy ? `산 사람 ${c.peak.buy}명` : '', c.peak.sell ? `판 사람 ${c.peak.sell}명` : ''].filter(Boolean).join(', ')}) 가격이 ${delta(c.peak.pct / 100)} 더 움직였고, 뉴스까지 더한 실제 변화는 ${delta(c.peak.ret)}였습니다.` : ''}</p></article>`).join('') || '<p class="muted">거래한 종목이 없습니다.</p>';
// 위기 때 분야별로 얼마나 내리고 해소 때 얼마나 돌아왔는지
function crisisSectors(c) {
  const down = c.rebound === null ? c.to : Math.max(c.from, c.to - 1);
  const by = {}; for (const a of META.assets) if (a.type === 'stock') (by[a.sector] ??= []).push(a.id);
  const avg = (ids, a, b) => ids.reduce((t, id) => t + S.hist[id][b] / S.hist[id][a] - 1, 0) / ids.length;
  const list = Object.entries(by).map(([k, ids]) => ({ name: META.sectors.find((s) => s.id === k)?.name || k, drop: avg(ids, c.from - 1, down), back: c.rebound === null ? null : avg(ids, c.to - 1, c.to) })).sort((a, b) => a.drop - b.drop);
  const max = Math.max(0.01, ...list.flatMap((x) => [Math.abs(x.drop), Math.abs(x.back || 0)]));
  const bar = (v) => (v === null ? '' : `<span class="secbar"><i class="${v < 0 ? 'neg' : ''}" style="width:${(Math.abs(v) / max) * 100}%"></i></span><span class="n">${delta(v)}</span>`);
  return `<div class="sectors"><div class="muted"><b>분야</b><span class="two">위기 동안</span><span class="two">${c.rebound === null ? '' : '해소됐을 때'}</span></div>${list.map((x) => `<div><b>${esc(x.name)}</b>${bar(x.drop)}${bar(x.back)}</div>`).join('')}</div>`;
}
const infoLine = () => { const i = S.recap.info; return `${i.wrong ? `오보 <b>${i.wrong}건</b>, ` : ''}승리자 뉴스 <b>${i.won}건</b>, 상점에서 산 정보 <b>${i.sold}건</b>${i.sold ? `(거짓 ${i.fake}건, 모두 ${won(i.spent)}원)` : ''}, 힌트 거래 <b>${i.deals}번</b>`; };
// 위기가 두 번 이상이면 몇 번째 위기인지 함께 적습니다
const stageTag = ({ stage, no }) => `<span class="tag stage-${stage}">${S.recap.crises.length > 1 ? `${no}차 ` : ''}위기 ${{ start: '발생', on: '지속', end: '해소' }[stage]}</span> `;
// 한 라운드의 소식. 위기가 겹치면 모두 적습니다. tight는 한 줄로 줄여야 할 때입니다.
const roundNews = (r, tight) => (!r.events.length ? `<span class="${tight ? 'cut' : 'say'}">${esc(r.title)}</span>` : tight ? `<span class="cut">${r.events.map(stageTag).join('')}${esc(r.events.map((e) => e.title).join(' / '))}</span>` : `<span class="evs e${r.events.length}">${r.events.map((e) => `<span class="cut">${stageTag(e)}${esc(e.title)}</span>`).join('')}</span>`);

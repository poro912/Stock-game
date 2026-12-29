'use strict';
// 분기 안의 가격 흐름을 만듭니다. 게임 번호, 종목, 라운드로 정해지는 값이라 모든 화면에서 똑같이 보입니다.
// 이미 공개된 가격(hist)만 쓰므로 다음 분기 가격은 드러나지 않습니다.
const WEEKS = 12; // 한 분기의 캔들 수
const STEPS = 8; // 캔들 하나를 이루는 가격 수

function seededRandom(key) {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const bell = (rnd) => (rnd() + rnd() + rnd() + rnd() + rnd() + rnd() - 3) / 0.7071;
const priceTick = (p) => {
  const t = p < 1000 ? 1 : p < 10000 ? 10 : p < 100000 ? 100 : p < 1000000 ? 500 : 1000;
  return Math.max(1, Math.round(p / t) * t);
};

// 게임 시작 한 분기 전의 가격
function priceBefore(gameId, asset, start) {
  const move = Math.max(-1.8, Math.min(1.8, bell(seededRandom(`${gameId}|${asset.id}|before`)))) * asset.vol * 1.3;
  return priceTick(start / Math.exp(move));
}

// from에서 출발해 오르내리다 정확히 to에 도착하는 캔들 12개
function quarterCandles(key, from, to, vol, shared) {
  const rnd = seededRandom(key); const together = shared && seededRandom(shared); const n = WEEKS * STEPS;
  const total = Math.log(to / from);
  const swing = Math.max(vol * 2.2, Math.abs(total) * 0.6, 0.006) / Math.sqrt(n);
  const walk = [0];
  for (let i = 1; i <= n; i++) walk.push(walk[i - 1] + (together ? 0.8 * bell(together) + 0.6 * bell(rnd) : bell(rnd)) * swing);
  const at = (i) => (i === 0 ? from : i === n ? to : priceTick(from * Math.exp((total * i) / n + walk[i] - (walk[n] * i) / n)));
  return Array.from({ length: WEEKS }, (_, w) => {
    const path = Array.from({ length: STEPS + 1 }, (_, i) => at(w * STEPS + i));
    return { open: path[0], close: path[STEPS], high: Math.max(...path), low: Math.min(...path), path };
  });
}

// 시작 전 한 분기부터 지금까지. 0번째가 시작 전 분기입니다.
function priceQuarters(gameId, asset, hist) {
  const points = [priceBefore(gameId, asset, hist[0]), ...hist];
  return hist.map((to, r) => quarterCandles(`${gameId}|${asset.id}|${r}`, points[r], to, asset.vol, asset.field && `${gameId}|${asset.field}|${r}`));
}
function mergeCandles(list, size) {
  const out = [];
  for (let i = 0; i < list.length; i += size) {
    const part = list.slice(i, i + size);
    out.push({ open: part[0].open, close: part.at(-1).close, high: Math.max(...part.map((c) => c.high)), low: Math.min(...part.map((c) => c.low)) });
  }
  return out;
}
if (typeof module !== 'undefined') module.exports = { WEEKS, STEPS, priceBefore, quarterCandles, priceQuarters, mergeCandles };

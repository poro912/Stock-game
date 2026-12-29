'use strict';
// 접속 주소용 QR 코드 (버전 1~5, 오류 정정 L, 바이트 모드, 최대 106바이트)
const DATA = [19, 34, 55, 80, 108];
const ECC = [7, 10, 15, 20, 26];

const EXP = []; const LOG = [];
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; }
const mul = (a, b) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0);

function ecc(data, n) {
  let gen = [1];
  for (let i = 0; i < n; i++) {
    const next = Array(gen.length + 1).fill(0);
    gen.forEach((g, j) => { next[j] ^= g; next[j + 1] ^= mul(g, EXP[i]); });
    gen = next;
  }
  const rem = [...data, ...Array(n).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const f = rem[i];
    if (f) gen.forEach((g, j) => { rem[i + j] ^= mul(g, f); });
  }
  return rem.slice(data.length);
}

function matrix(str) {
  const bytes = [...Buffer.from(str)];
  const v = DATA.findIndex((c) => bytes.length + 2 <= c) + 1;
  if (!v) throw new Error('주소가 너무 깁니다.');
  const cap = DATA[v - 1];
  let bits = '0100' + bytes.length.toString(2).padStart(8, '0') + bytes.map((b) => b.toString(2).padStart(8, '0')).join('') + '0000';
  bits = bits.slice(0, cap * 8);
  const data = bits.match(/.{8}/g).map((b) => parseInt(b, 2));
  for (let i = 0; data.length < cap; i++) data.push(i % 2 ? 0x11 : 0xec);
  const stream = [...data, ...ecc(data, ECC[v - 1])].map((b) => b.toString(2).padStart(8, '0')).join('');

  const n = 17 + 4 * v;
  const m = Array.from({ length: n }, () => Array(n).fill(null));
  const set = (r, c, on) => { if (r >= 0 && c >= 0 && r < n && c < n) m[r][c] = on ? 1 : 0; };
  for (const [r0, c0] of [[0, 0], [0, n - 7], [n - 7, 0]]) {
    for (let r = -1; r <= 7; r++) for (let c = -1; c <= 7; c++) {
      const d = Math.max(Math.abs(r - 3), Math.abs(c - 3));
      set(r0 + r, c0 + c, d === 3 || d <= 1);
    }
  }
  if (v > 1) for (let r = -2; r <= 2; r++) for (let c = -2; c <= 2; c++) set(n - 7 + r, n - 7 + c, Math.max(Math.abs(r), Math.abs(c)) !== 1);
  for (let i = 8; i < n - 8; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }

  const fmt = 0b111011111000100; // 오류 정정 L, 마스크 0
  const bit = (i) => (fmt >> i) & 1;
  for (let i = 0; i <= 5; i++) set(i, 8, bit(i));
  set(7, 8, bit(6)); set(8, 8, bit(7)); set(8, 7, bit(8));
  for (let i = 9; i < 15; i++) set(8, 14 - i, bit(i));
  for (let i = 0; i < 8; i++) set(8, n - 1 - i, bit(i));
  for (let i = 8; i < 15; i++) set(n - 15 + i, 8, bit(i));
  set(n - 8, 8, 1);

  let k = 0; let up = true;
  for (let c = n - 1; c > 0; c -= 2) {
    if (c === 6) c--;
    for (let i = 0; i < n; i++) {
      const r = up ? n - 1 - i : i;
      for (const cc of [c, c - 1]) {
        if (m[r][cc] !== null) continue;
        m[r][cc] = (stream[k++] === '1' ? 1 : 0) ^ ((r + cc) % 2 === 0 ? 1 : 0);
      }
    }
    up = !up;
  }
  return m;
}

function svg(str) {
  const m = matrix(str);
  const size = m.length + 8;
  const path = m.flatMap((row, r) => row.map((on, c) => (on ? `M${c + 4} ${r + 4}h1v1h-1z` : ''))).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${size}v${size}H0z"/><path fill="#101b33" d="${path}"/></svg>`;
}
module.exports = { matrix, svg };

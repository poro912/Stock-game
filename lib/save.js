'use strict';
// 게임 저장 파일을 읽고 씁니다. 서버와 초기화 스크립트가 함께 씁니다.
const fs = require('node:fs');
const path = require('node:path');

const DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const SAVE = path.join(DIR, 'game.json');
const RUNNING = path.join(DIR, 'running.json'); // 켜져 있는 서버의 포트와 이번 진행자 비밀번호
fs.mkdirSync(DIR, { recursive: true });

function load() {
  if (!fs.existsSync(SAVE)) return null;
  try { return JSON.parse(fs.readFileSync(SAVE, 'utf8')); } catch {
    const bad = `${SAVE}.broken-${Date.now()}`;
    fs.renameSync(SAVE, bad);
    console.error(`저장 파일을 읽을 수 없어 새 게임으로 시작합니다. 원본: ${bad}`);
    return null;
  }
}
function write(state) {
  fs.writeFileSync(SAVE + '.tmp', JSON.stringify(state));
  fs.renameSync(SAVE + '.tmp', SAVE);
}
// 진행하던 게임이면 기록을 남긴 뒤 처음으로 되돌립니다.
function resetGame(game, keepPlayers) {
  if (game.s.phase !== 'lobby') {
    write(game.s);
    fs.copyFileSync(SAVE, path.join(DIR, `기록-${new Date().toISOString().replace(/[:.]/g, '-')}.json`));
  }
  game.reset(!!keepPlayers);
  write(game.s);
}

// 켜져 있는 서버에 진행자 요청을 보냅니다. 켜진 서버가 없으면 null을 돌려줍니다.
async function askRunning(action, body = {}) {
  let info;
  try { info = JSON.parse(fs.readFileSync(RUNNING, 'utf8')); } catch { return null; }
  let res;
  try {
    res = await fetch(`http://127.0.0.1:${info.port}/api/admin`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + info.pin }, body: JSON.stringify({ action, ...body }), signal: AbortSignal.timeout(4000) });
  } catch (e) {
    if (e.name === 'TimeoutError') throw new Error('켜져 있는 게임 서버가 응답하지 않습니다. 서버 창을 닫고 다시 시도하세요.');
    return null;
  }
  if (res.status === 401) return null; // 다른 프로그램이나 다른 게임이 그 포트를 쓰는 경우
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || '서버가 요청을 처리하지 못했습니다.');
  return info;
}

module.exports = { DIR, RUNNING, load, write, resetGame, askRunning };

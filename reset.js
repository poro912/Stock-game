'use strict';
// 게임 초기화. 실행: node reset.js (게임초기화.bat). 서버가 켜져 있어도, 꺼져 있어도 됩니다.
const readline = require('node:readline/promises');
const { Game } = require('./lib/engine');
const { load, resetGame, askRunning } = require('./lib/save');

(async () => {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  console.log(`
  게임 초기화

  1  참가자는 두고 처음부터   자산, 가격, 뉴스만 되돌립니다.
  2  모두 지우고 처음부터     참가자도 지웁니다. 다시 접속해야 합니다.

  게임 설정은 그대로 남고, 진행하던 게임은 data 폴더에 기록으로 보관합니다.
`);
  const pick = (await rl.question('  번호를 입력하고 Enter를 누르세요. 그냥 Enter를 누르면 취소합니다: ')).trim();
  rl.close();
  if (pick !== '1' && pick !== '2') return console.log('\n  취소했습니다. 바뀐 것은 없습니다.\n');
  const keepPlayers = pick === '1';
  const live = await askRunning('reset', { keepPlayers });
  if (!live) resetGame(new Game(load()), keepPlayers);
  console.log(live ? '\n  초기화했습니다. 열려 있는 화면에도 바로 반영됩니다.\n' : '\n  초기화했습니다. 게임시작.bat을 실행하면 처음부터 시작합니다.\n');
})().catch((e) => { console.error('\n  초기화하지 못했습니다:', e.message, '\n'); process.exitCode = 1; });

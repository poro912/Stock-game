'use strict';
// 게임 종료. 실행: node stop.js (게임종료.bat). 저장한 뒤 서버를 끕니다.
const readline = require('node:readline/promises');
const { askRunning } = require('./lib/save');

(async () => {
  if (!await askRunning('hello')) return console.log('\n  켜져 있는 게임 서버가 없습니다.\n');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  await rl.question('\n  게임 서버를 끕니다. 진행 내용은 저장되고, 게임시작.bat을 실행하면 이어집니다.\n\n  끄려면 Enter를 누르세요. 취소하려면 이 창을 닫으세요: ');
  rl.close();
  await askRunning('stop');
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 300));
    if (!await askRunning('hello')) return console.log('\n  게임 서버를 껐습니다.\n');
  }
  throw new Error('서버가 아직 켜져 있습니다. 게임을 켠 검은 창을 직접 닫아 주세요.');
})().catch((e) => { console.error('\n  끄지 못했습니다:', e.message, '\n'); process.exitCode = 1; });

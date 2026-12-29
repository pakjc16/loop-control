// 창 없이 트레이로 시작해도 키보드 앱 연동이 도는지 본다: xvfb-run node test/hidden.cjs
const { _electron } = require('playwright-core'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), exe = path.basename(process.execPath);
async function run(extra) {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'loop-hidden-')), scene = { type: 'color', color: '#ff0000' };
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ v: 3, startHidden: true, pumpAsked: true, kb: { on: true, alarm: true, idle: null, rules: [{ id: 'a', exe, scene }] } }));
  const app = await _electron.launch({ args: ['.', '--sim', '--hidden', ...extra, '--no-sandbox', '--disable-gpu'], env: { ...process.env, LOOP_DATA: data } }), t0 = Date.now();
  const look = () => app.evaluate(() => { const t = global.loopTest; return t && { scene: t.keyboard.scene && t.keyboard.scene.name, first: t.link.frame ? [...t.link.frame.subarray(0, 3)] : null, procs: t.service.procs.length }; });
  let s; for (;;) { s = await look(); if ((s && s.first) || Date.now() - t0 > 40000) break; await wait(200); }
  console.log(extra[0] || '보통', '첫 조명까지', Date.now() - t0, 'ms', s);
  assert.equal(app.windows().length, 0, '창이 없어야 한다'); assert.equal(s.scene, exe); assert.deepEqual(s.first, [255, 0, 0]);
  let gap = 0, last = Date.now(); // 펌웨어는 3초 동안 새 그림이 없으면 원래 효과로 돌아간다
  for (const end = Date.now() + 15000; Date.now() < end;) { await app.evaluate(() => { global.loopTest.link.frame = null; }); do { await wait(100); } while (!(await look()).first && Date.now() - last < 9000); gap = Math.max(gap, Date.now() - last); last = Date.now(); }
  console.log('그림 사이 가장 긴 간격', gap, 'ms'); assert.ok(gap < 2600);
  await app.evaluate(({ app }) => app.quit()).catch(() => {}); console.log('HIDDEN OK');
}
run([]).then(() => run(['--sim-stuck'])).catch((e) => { console.error(e); process.exit(1); });

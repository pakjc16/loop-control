const test = require('node:test'), assert = require('node:assert');
const K = require('../main/keyboard');
const make = (kb = {}) => { const link = new K.SimLink(), store = { data: { kb: { on: false, rules: [], idle: null, alarm: false, ...kb } } }; return { link, store, k: new K.Keyboard({ store, makeLink: () => link }) }; };
const tick = (k, over = {}) => k.tick({ readings: {}, alarms: [], procs: [], ...over });
test('키보드: 연결하면 배열·조명·매크로를 읽는다', async () => {
  const { k } = make(); await tick(k); assert.equal(k.error, null); assert.deepEqual(k.keys, K.DEFAULT_KEYS); assert.equal(k.light.fx, 'aurora'); assert.equal(k.light.auto, true); assert.equal(k.macros.length, 16);
  assert.equal(k.keys[5 * 15 + 8], 0x90); assert.equal(k.keys[5 * 15 + 9], 0x5221); assert.equal(k.keys[90 + 5 * 15 + 8], 0x91);
});
test('키보드: 다른 Vial 키보드에는 쓰지 않는다', async () => {
  const { k, link } = make(); const w = link.write.bind(link); link.write = (b) => { if (b[0] === 0xfe && b[1] === 0) { const r = Buffer.alloc(32); r[0] = 6; r[4] = 1; setImmediate(() => link.onData(r)); } else w(b); };
  await tick(k); assert.equal(k.connected, false); assert.match(k.error, /모르는 키보드/); await assert.rejects(k.setKey(3, 4), /연결/);
});
test('키보드: 키를 바꾸고 되돌린다', async () => {
  const { k, link } = make(); await tick(k); await k.setKey(5 * 15 + 2, 0x91); assert.equal(link.keys.readUInt16BE((5 * 15 + 2) * 2), 0x91); assert.equal(k.keys[77], 0x91);
  await k.setKey(0, 0x7e4b); assert.equal(k.keys[0], 0x7e0b); await assert.rejects(k.setKey(0, 0x7c00), /굽기/); await assert.rejects(k.setKey(360, 4), /잘못된/); await k.resetKeys(); assert.deepEqual(k.keys, K.DEFAULT_KEYS);
});
test('키보드: 조명 설정이 그대로 돌아온다', async () => {
  const { k } = make(); await tick(k);
  for (const fx of Object.keys(K.FX)) for (const auto of [true, false]) for (let speed = 0; speed < 5; speed++) { await k.setLight({ fx, auto, color: '#0000ff', speed, level: speed * 2 }); assert.equal(k.light.fx, fx); assert.equal(k.light.speed, speed); assert.equal(k.light.level, speed * 2); assert.equal(k.light.color, '#0000ff'); if (fx !== 'off') assert.equal(k.light.auto, auto); }
});
test('매크로: 단계와 바이트가 서로 맞고, 못 넣는 내용은 거부한다', () => {
  const s = [{ t: 'text', v: 'dkssud 123!\n' }, { t: 'key', code: 6, mods: 1 }, { t: 'wait', ms: 1500 }, { t: 'key', code: 0x2b, mods: 6 }, { t: 'key', code: 40, mods: 0 }]; const b = K.encodeMacro(s);
  assert.ok(!b.includes(0)); assert.deepEqual(K.decodeMacro(b), { steps: s, odd: false }); assert.throws(() => K.encodeMacro([{ t: 'text', v: '안녕' }]), /영문/); assert.throws(() => K.encodeMacro([{ t: 'wait', ms: 0 }]));
  const raw = Array.from({ length: 16 }, (_, i) => (i % 3 ? [] : [65 + i, 66])); assert.deepEqual(K.splitMacros(K.packMacros(raw)), raw); assert.throws(() => K.packMacros([new Array(800).fill(65)]), /깁니다/);
});
test('매크로: 잠금을 풀어야 저장된다', async () => {
  const { k } = make(); await tick(k); await assert.rejects(k.saveMacro(2, [{ t: 'text', v: 'a' }]), /잠금/); await k.startUnlock(); assert.equal(k.unlocked, true); assert.equal(k.unlock, null);
  await k.saveMacro(2, [{ t: 'text', v: 'gg wp' }]); assert.equal(k.macros[2].steps[0].v, 'gg wp'); assert.equal(k.macros[1].steps.length, 0);
});
test('설정 백업과 복원', async () => {
  const { k } = make(); await tick(k); await k.startUnlock(); await k.setKey(10, 5); await k.saveMacro(0, [{ t: 'text', v: 'x' }]); await k.setOptions(0x88); const b = JSON.parse(JSON.stringify(k.backup()));
  await k.resetKeys(); await k.saveMacro(0, []); await k.setOptions(0); assert.deepEqual(await k.restore(b), { macros: true }); assert.deepEqual(k.backup(), b); await assert.rejects(k.restore({ m75: 1, keys: [1] }), /파일/);
});
test('앱 연동: 게임이 켜지면 칠하고, 끄면 원래 효과로 돌려준다', async () => {
  const scene = K.checkScene({ type: 'game', color: '#ff0000', base: '#0000ff' }), { k, link } = make({ on: true, rules: [{ id: '1', exe: 'LoL.exe', scene }] });
  await tick(k); assert.equal(link.frame, null); await tick(k, { procs: ['lol.exe'] }); assert.equal(k.scene.name, 'LoL.exe'); const px = (i) => [...link.frame.subarray(i * 3, i * 3 + 3)];
  assert.deepEqual(px(2 * 6 + 2), [255, 0, 0]); assert.deepEqual(px(10 * 6 + 2), [0, 0, 89]); K.BAR.forEach((i) => assert.deepEqual(px(i), [255, 0, 0])); assert.equal(link.light[0], 16, '저장된 효과는 그대로');
  await tick(k); assert.equal(link.frame, null); assert.equal(k.scene, null); k.stop();
});
test('앱 연동: 온도 색과 알림이 규칙보다 먼저', async () => {
  const idle = K.checkScene({ type: 'temp', sensor: 'cpu', lo: 30, hi: 80 }), { k, link } = make({ idle, alarm: true }), px = () => [...link.frame.subarray(0, 3)];
  await tick(k, { readings: { cpu: { value: 30 } } }); assert.deepEqual(px(), [0, 90, 255]); await tick(k, { readings: { cpu: { value: 95 } } }); assert.deepEqual(px(), [255, 0, 0]);
  await tick(k, { alarms: ['pump3'] }); assert.equal(k.scene.name, '알림'); assert.equal(px()[1], 0); await tick(k); assert.equal(link.frame, null, '센서가 사라지면 원래 효과'); k.stop(); assert.throws(() => K.checkScene({ type: 'rm' }));
});
test('조명 미리보기: 색을 직접 골라도 움직이고, 고리는 가늘게 퍼진다', async () => {
  const { Effects, NAMES } = await import('../renderer/m75fx.js'); const run = (n, o, k = 40) => { const e = new Effects(n, o); return Array.from({ length: k }, () => Array.from(e.frame())); };
  for (const n of NAMES.filter((x) => !['still', 'gaming', 'off', 'reactive', 'glow'].includes(x))) for (const auto of [true, false]) { const f = run(n, { auto, color: [0, 0, 255], speed: 2 }, 90); assert.ok(new Set(f.map(String)).size > 5, n + (auto ? ' 자동' : ' 직접')); }
  const lit = run('ripple', { speed: 2 }, 12).map((f) => { let c = 0; for (let i = 0; i < 270; i += 3) if (Math.max(f[i], f[i + 1], f[i + 2]) > 120) c++; return c; }); assert.ok(Math.max(...lit) > 4 && Math.max(...lit) < 30, String(lit));
});

'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const M = require('../main/mouse'), { Store } = require('../main/store');
async function up(edit) { const store = new Store(fs.mkdtempSync(path.join(os.tmpdir(), 'ms-'))), link = new M.SimLink(); if (edit) edit(link); const m = new M.Mouse({ store, list: () => [link] }); m.timeout = 60; m.settle = 1; await m.connect(); return { m, link, store }; }

test('DPI는 50~18000을 그대로 되살리고 범위를 벗어나면 맞춘다', () => {
  for (let d = 200; d <= 18000; d += d < 10000 ? 50 : 100) assert.equal(M.decodeDpi(M.encodeDpi(d)), d);
  assert.deepEqual(M.encodeDpi(800), [18, 18, 0, (0x55 - 36) & 255]); assert.deepEqual(M.encodeDpi(18000).slice(0, 3), [211, 211, 0x22]);
  assert.equal(M.roundDpi(50), 200); assert.equal(M.roundDpi(99999), 18000); assert.equal(M.roundDpi(10050), 10100);
});
test('연결하면 모든 설정을 읽고 처음 상태를 파일로 남긴다', async () => {
  const { m, link } = await up(), s = m.state();
  assert.equal(s.model, 'VXE R1 SE+ Silent'); assert.deepEqual([s.rate, s.count, s.stage, s.lod, s.debounce, s.sleep], [1000, 5, 1, 1, 4, 60]);
  assert.deepEqual(s.dpi, [400, 800, 1600, 2400, 3200, 6400, 12000, 18000]); assert.deepEqual(s.buttons.map((b) => b.t), M.DEFAULT_KEYS);
  assert.ok(fs.existsSync(m.first)); assert.equal(link.writes, 0, '읽기만 해야 한다');
  await m.set({ rate: 500, dpi: [450], lod: 2, sync: false, sleep: 300, power: 1 }); await m.restoreFirst(); assert.deepEqual({ ...m.state() }, s);
});
test('바뀐 덩어리만 쓰고 모르는 바이트는 그대로 둔다', async () => {
  const { m, link } = await up((l) => { l.mem[6] = 7; l.mem[7] = 0x4e; }); await m.set({ rate: 250 }); assert.equal(link.writes, 1); assert.equal(link.mem[6], 7); assert.equal(link.mem[0], 4); assert.equal(link.mem[1], 0x51);
  await m.set({ rate: 250 }); assert.equal(link.writes, 1);
});
test('잘못된 값, 모르는 마우스, 이상한 메모리에는 쓰지 않는다', async () => {
  const { m, link } = await up();
  for (const p of [{ rate: 8000 }, { rate: 7 }, { lod: 9 }, { debounce: 3 }, { power: 2 }, { stage: 7 }, { count: 0 }, { colors: ['red'] }, { sleep: 31 }]) await assert.rejects(m.set(p), undefined, JSON.stringify(p));
  assert.equal(link.writes, 0);
  const b = await up((l) => { l.cidmid = [9, 9]; }); assert.equal(b.m.connected, false); assert.match(b.m.error, /지원하지/);
  const c = await up((l) => { l.mem[1] ^= 1; }); assert.equal(c.m.connected, false); assert.equal(c.link.writes, 0);
});
test('저장되지 않으면 알려주고 화면은 실제 값으로 돌아온다', async () => { const { m, link } = await up(); link.refuse = true; await assert.rejects(m.set({ lod: 2 }), /저장되지/); assert.equal(m.state().lod, 1); });
test('버튼: 기능을 넣고 되읽으며, 왼쪽 클릭은 하나 이상 남긴다', async () => {
  const { m } = await up();
  for (const f of [{ t: 'forward' }, { t: 'off' }, { t: 'fire', gap: 50, count: 3 }, { t: 'key', code: 6, mods: 1 }, { t: 'key', code: 0, mods: 2 }, { t: 'key', code: 22, mods: 3 }, { t: 'media', code: 0xe9 }, { t: 'media', code: 0x223 }, { t: 'macro', n: 2, mode: 'hold', count: 1 }, { t: 'macro', n: 2, mode: 'count', count: 5 }, { t: 'rateNext' }]) { await m.setButton(3, f); assert.deepEqual(m.state().buttons[3], f); }
  await assert.rejects(m.setButton(0, { t: 'right' }), /왼쪽 클릭/); await m.setButton(4, { t: 'left' }); await m.setButton(0, { t: 'right' }); await assert.rejects(m.setButton(4, { t: 'back' }), /왼쪽 클릭/);
  await assert.rejects(m.setButton(3, { t: 'key', code: 5, mods: 7 }), /두 개까지/); await m.resetButtons(); assert.deepEqual(m.state().buttons.map((b) => b.t), M.DEFAULT_KEYS);
});
test('매크로는 저장한 그대로 되읽히고 길이를 넘기면 막는다', async () => {
  const { m } = await up(), steps = [{ t: 'key', code: 6, mods: 1 }, { t: 'wait', ms: 120 }, { t: 'key', code: 25, mods: 0 }, { t: 'click', v: 'left' }, { t: 'wait', ms: 5000 }, { t: 'key', code: 0, mods: 8 }, { t: 'wait', ms: 30 }, { t: 'key', code: 40, mods: 3 }];
  await m.saveMacro(11, steps); assert.deepEqual(m.state().macros[11], { steps, odd: false }); m.lost(); m.lastOpen = 0; await m.connect(); assert.deepEqual(m.state().macros[11].steps, steps);
  await assert.rejects(m.saveMacro(0, Array(36).fill({ t: 'click', v: 'left' })), /깁니다/); await m.saveMacro(0, Array(35).fill({ t: 'click', v: 'left' })); await m.saveMacro(0, []); assert.deepEqual(m.state().macros[0].steps, []);
});
test('게임이 켜지면 바꾸고 꺼지면 되돌린다. LOOP가 중간에 꺼졌어도 되돌린다', async () => {
  const { m, link, store } = await up(); store.set({ ms: { on: true, base: null, rules: [{ id: 'a', exe: 'Game.exe', stage: 3, rate: 500 }] } });
  await m.tick({ procs: ['game.exe'] }); assert.deepEqual([m.state().stage, m.state().rate, m.state().applied], [3, 500, 'Game.exe']); const w = link.writes; await m.tick({ procs: ['game.exe'] }); assert.equal(link.writes, w);
  const again = new M.Mouse({ store, list: () => [link] }); again.timeout = 60; await again.connect(); await again.tick({ procs: [] }); assert.deepEqual([again.state().stage, again.state().rate, store.data.ms.base], [1, 1000, null]);
});
test('마우스의 DPI 버튼을 누르면 화면 값도 따라온다', async () => { const { m, link } = await up(); link.press(4); await new Promise((r) => setTimeout(r, 80)); assert.equal(m.state().stage, 4); });
test('잠들면 끊지 않고 기다리고, 배터리가 적으면 한 번 알린다', async () => {
  const { m, link } = await up((l) => { l.linkType = 0; l.bat = [12, 0]; }); let low = 0; m.on('low', () => low++); await m.check(); await m.check(); assert.equal(low, 1);
  link.online = 0; await m.check(); assert.equal(m.state().asleep, true); assert.equal(m.connected, true); link.online = 1; await m.check(); assert.equal(m.state().asleep, false);
  link.dead = true; await assert.rejects(m.set({ lod: 2 }), /응답하지/);
});
test('왼쪽 클릭이 없거나 깨진 설정 파일은 불러오지 않는다', async () => {
  const { m, link } = await up(), j = m.backup(); const bad = (f) => { const c = structuredClone(j); f(c); return m.restore(c); };
  await assert.rejects(bad((c) => { c.blocks.find(([a]) => a === 96)[1] = '01020052'; }), /왼쪽 클릭/); await assert.rejects(bad((c) => { c.blocks[0][0] = 5; })); await assert.rejects(bad((c) => { c.blocks[0][1] = '00'.repeat(10); })); assert.equal(link.writes, 0);
});

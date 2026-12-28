const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const P = require('../main/protocol'), { compile, mix } = require('../main/formula'), H = require('../main/host');
const { SimDevice } = require('../main/sim'), { Store } = require('../main/store'), { Service, guardPump } = require('../main/service');
const fresh = async () => { const s = new SimDevice(); s.open(); return s; };
const svc = (over = {}) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'loop-')); const store = new Store(dir); store.set({ pumpAsked: true, pumps: [false, false, false, true], ...over });
  const dev = new SimDevice(); const host = { poll() {}, readings: () => ({}), state: () => ({}) };
  const s = new Service({ store, host, makeDevice: () => dev, sim: true }); return { s, dev, store };
};
test('설정: 예전 기본 제목 글꼴만 새 글꼴로 바꾸고, 직접 고른 글꼴은 둔다', () => {
  for (const [was, now] of [['wide', 'retro'], ['plain', 'plain'], ['내 글꼴', '내 글꼴']]) { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'loop-')); fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ v: 2, titleFont: was, appName: 'X' })); const s = new Store(dir); assert.equal(s.data.titleFont, now); assert.equal(s.data.appName, 'X'); s.save(); assert.equal(new Store(dir).data.v, 3); }
});
test('CRC는 문서의 저장 명령 검사값과 일치', () => assert.equal(P.crc16(P.COMMIT, 1, 9), 0x34c6));
test('설정: 바꾸지 않으면 한 바이트도 안 변한다', async () => {
  const raw = await (await fresh()).readRaw(); const s = P.parseSettings(raw, 5);
  assert.ok(P.applySettings(raw, { fans: Object.fromEntries(s.fans.map((f, i) => [i, f])), offsets: s.offsets, light: s.light, flowPulses: s.flowPulses }, 5).equals(raw));
});
test('설정: 난수로 채운 모르는 영역은 보존되고 해당 팬 구역만 바뀐다', async () => {
  const raw = await (await fresh()).readRaw(); const s0 = P.parseSettings(raw, 5);
  for (let n = 0; n < 300; n++) {
    const noisy = Buffer.from(raw); for (let i = 0x18a; i < 0x3bf; i++) noisy[i] = Math.random() * 256; for (const i of [1, 2, 3, 4, 5, 8, 9]) noisy[i] = Math.random() * 256; P.seal(noisy);
    const k = n % 4; const f = structuredClone(s0.fans[k]);
    f.points = [[20 + n / 100, 20], [33.5, 44.4], [50, 100]]; f.mode = ['curve', 'fixed', 'target', 'follow'][n % 4]; f.follow = (k + 1) % 4; f.source = 'soft' + (1 + (n % 16)); f.limits.fallback = n % 101;
    const out = P.applySettings(noisy, { fans: { [k]: f } }, n % 2 ? 4 : 5); P.checkSettings(out);
    for (let i = 0; i < out.length - 2; i++) {
      const ctrl = i >= 0x36 + k * 85 && i < 0x36 + (k + 1) * 85, lim = i >= 0x12 + k * 9 && i < 0x12 + (k + 1) * 9;
      if (!ctrl && !lim) assert.equal(out[i], noisy[i], 'offset ' + i);
    }
    const back = P.parseSettings(out, n % 2 ? 4 : 5).fans[k]; assert.equal(back.mode, f.mode); assert.equal(back.limits.fallback, f.limits.fallback);
    for (let t = 15; t < 60; t += 0.7) assert.ok(Math.abs(P.interp(back.points, t) - P.interp(f.points, t)) < 0.1);
  }
});
test('16점 확장은 곡선 모양을 바꾸지 않는다', () => {
  const p = [[22, 20], [31, 28], [38, 55], [47, 100]], e = P.expand(p); assert.equal(e.length, 16);
  for (let t = 10; t < 60; t += 0.25) assert.ok(Math.abs(P.interp(e, t) - P.interp(p, t)) < 1e-9);
});
test('소프트 센서 패킷', () => {
  const b = P.buildSoft([45.2, null, 58]); assert.equal(b.length, 67); assert.equal(b[0], 4); assert.equal(b.readInt16BE(1), 4520); assert.equal(b.readInt16BE(3), 0x7fff);
  assert.deepEqual([b[0x21], b[0x22], b[0x23]], [3, 0, 3]); assert.equal(b[0x31], 0x64); assert.equal(b.readUInt16BE(65), P.crc16(b, 1, 65));
});
test('센서 번호 미확인 상태에서는 소프트 센서를 저장할 수 없다', () => { assert.throws(() => P.sourceToHw('soft1', null)); assert.equal(P.sourceToHw('soft1', 5), 5); assert.equal(P.sourceToHw('soft16', 4), 19); assert.equal(P.sourceToHw('temp4', null), 3); });
test('잘못된 값 거부', async () => {
  const raw = await (await fresh()).readRaw(); const f = P.parseSettings(raw, 5).fans[0];
  for (const bad of [{ power: 101 }, { points: [[30, 10]] }, { points: [[30, 10], [30, 20]] }, { points: [[NaN, 10], [30, 20]] }, { mode: 'follow', follow: 0 }, { limits: { ...f.limits, min: 80, max: 50 } }]) assert.throws(() => P.applySettings(raw, { fans: { 0: { ...f, ...bad } } }, 5));
  const broken = Buffer.from(raw); broken[100] ^= 1; assert.throws(() => P.applySettings(broken, {}, 5));
});
test('계산식', () => {
  assert.equal(compile('max(a, b*2) + 1')([3, 4]), 9); assert.equal(compile('-(a-b)/2')([2, 6]), 2);
  for (const bad of ['a+', 'process', 'a b', 'max(', 'a;b', 'constructor(1)']) assert.throws(() => compile(bad)([1, 2]), bad);
  assert.equal(mix({ inputs: ['x', 'y'], fn: 'max' }, (i) => ({ x: 5 })[i] ?? null), null);
});
test('LibreHardwareMonitor / nvidia-smi 해석', () => {
  const r = H.flattenLhm({ Text: 'Sensor', Children: [{ Text: 'PC', Children: [{ Text: 'AMD Ryzen', Children: [{ Text: 'Temperatures', Children: [{ Text: 'Core (Tctl)', Value: '61,5 °C', SensorId: '/amdcpu/0/temperature/2' }, { Text: 'x', Value: '' }] }] }] }] });
  assert.deepEqual(r, { 'lhm:/amdcpu/0/temperature/2': { name: 'Core (Tctl)', group: 'AMD Ryzen', value: 61.5, unit: '°C' } });
  const g = H.parseSmi('0, NVIDIA GeForce RTX 4090, 47, 12, 88.31, [N/A]\n'); assert.equal(g['gpu0.temp'].value, 47); assert.ok(!('gpu0.fan' in g));
});
test('펌프 채널은 어떤 저장에서도 폴백 60% / 최소 30% 아래로 못 간다', async () => {
  const { s, store } = svc(); await s.tick(); const f = structuredClone(s.settings.fans[3]); f.mode = 'fixed'; f.power = 0; f.limits = { min: 0, max: 20, fallback: 0, holdMin: false, boost: false };
  await s.write({ fans: { 3: f } }); const g = s.settings.fans[3]; assert.equal(g.power, 30); assert.deepEqual(g.limits, { min: 30, max: 60, fallback: 60, holdMin: true, boost: false }); assert.equal(store.backups().length, 1);
  assert.deepEqual(guardPump(g), g);
});
test('펌프 질문 전에는 저장 거부, 없는 소프트 센서도 거부', async () => {
  const a = svc({ pumpAsked: false }); await a.s.tick(); await assert.rejects(a.s.write({ fans: { 0: a.s.settings.fans[0] } }), /펌프/);
  const b = svc(); await b.s.tick(); await assert.rejects(b.s.write({ fans: { 0: { ...b.s.settings.fans[0], source: 'soft3' } } }), /계산 센서/);
});
test('입력 센서가 사라지면 팬이 폴백으로 간다', async () => {
  const { s, dev } = svc({ mixers: [{ id: 'm1', name: 'x', slot: 1, inputs: ['sim.cpu'], fn: 'max' }] }); await s.tick();
  const f = structuredClone(s.settings.fans[0]); f.source = 'soft1'; f.points = [[20, 50], [90, 50]]; f.limits.fallback = 35; await s.write({ fans: { 0: f } });
  await s.tick(); assert.equal(Math.round(dev.outputs([null, null, null, null])[0]), 50);
  dev.hostReadings = () => ({}); await s.tick(); assert.equal(dev.outputs([null, null, null, null])[0], 35);
});
test('센서 번호 판별: 4/5 양쪽 장치 모두 맞히고 원래 설정을 되돌린다', { timeout: 60000 }, async () => {
  await Promise.all([4, 5].map(async (base) => {
    const { s, dev, store } = svc(); dev.softBase = base; dev.raw = new SimDevice(base).raw; await s.tick(); const before = await dev.readRaw();
    const poll = setInterval(() => dev.getStatus(), 500); assert.equal(await s.calibrate(0), base); clearInterval(poll);
    assert.ok((await dev.readRaw()).equals(before)); assert.equal(store.data.softBase, base);
  }));
});
test('내장 센서 도우미 파일 해석과 최소/최대/평균', async () => {
  const r = H.parseHelper({ v: 1, t: 1, s: [['/amdcpu/0/temperature/2', 'Core', 'Ryzen', 'Temperature', '°C', 61.5], ['/x', 'bad', 'g', 'k', 'V', null]] }); assert.deepEqual(r, { 'lhm:/amdcpu/0/temperature/2': { name: 'Core', group: 'Ryzen', kind: 'Temperature', unit: '°C', value: 61.5 } });
  const { s } = svc(); for (let i = 1; i <= 7300; i++) s.record({ a: { value: i, unit: 'V' }, ...(i % 2 ? { b: { value: 5, unit: 'V' } } : {}) });
  assert.deepEqual(s.stats().a, [1, 7300, 3650.5]); assert.equal(s.stats().b[2], 5); const q = s.series(['a', 'b'], 60); assert.ok(q.length <= 402 && q.length > 300); assert.equal(q[q.length - 1][1], 7300); const l = s.series(['a'], 1440); assert.equal(l[l.length - 1][1], 7295.5); s.resetStats(); assert.deepEqual(s.stats(), {});
});
test('최저 속도 찾기: 그 팬만 바뀌고 끝나면 원래 설정으로, 펌프는 거부', async () => {
  const { s, dev } = svc(); s.spinWait = 5; await s.tick(); const before = await dev.readRaw(); await assert.rejects(s.spinTest(3, 20), /펌프/);
  assert.equal(await s.spinTest(0, 20), 20); assert.equal(Math.round(dev.outputs([31, 23, null, null])[0]), 20); assert.ok(dev.outputs([31, 23, null, null])[3] >= 60); await assert.rejects(s.write({ fans: {} }), /확인하는 중/); await s.spinTest(0, 25);
  await s.spinEnd(); assert.ok((await dev.readRaw()).equals(before)); assert.equal(s.calibrating, false); await s.write({ fans: {} });
});
test('PC 온도 첫 저장 때 번호 판별이 자동으로 한 번만 돈다', { timeout: 60000 }, async () => {
  const { s, dev, store } = svc({ pumps: [true, false, false, false] }); let n = 0; s.sim = false; s.checkProcesses = async () => {}; s.calibrate = async (fan) => { assert.equal(fan, 1); n++; store.set({ softBase: 5 }); }; await s.tick(); const f = s.settings.fans[1];
  await s.prepare({ 1: f }); assert.equal(n, 0); assert.equal(await s.prepare({ 1: { ...f, source: 'soft1' } }), true); assert.equal(await s.prepare({ 1: { ...f, source: 'soft1' } }), false); assert.equal(n, 1);
  store.set({ softBase: null, pumps: [true, true, true, true] }); await assert.rejects(s.prepare({ 1: { ...f, source: 'soft1' } }), /모두 펌프/); s.stop();
});
test('업데이트: 버튼을 눌러야 받고, 실패하면 다시 누를 수 있다', async () => {
  const { EventEmitter } = require('events'), { Updater } = require('../main/updater'); const lib = new EventEmitter(); const log = []; let fail = true;
  Object.assign(lib, { checkForUpdates: async () => { lib.emit('update-available', { version: '9.9.9' }); }, downloadUpdate: async () => { log.push('dl'); if (fail) throw new Error('x'); lib.emit('download-progress', { percent: 55.4 }); }, quitAndInstall: (...a) => log.push(a) });
  const u = new Updater({ packaged: true, version: '1.0.0', lib, beforeInstall: async () => log.push('safe') }); await assert.rejects(u.install(), /새 버전이 없/); await u.check(true); assert.equal(u.state.status, 'available'); assert.deepEqual(log, []);
  await assert.rejects(u.install(), /다시 눌러/); assert.equal(u.state.status, 'available'); fail = false; await u.install(); assert.deepEqual(log, ['dl', 'dl', 'safe', [true, true]]); assert.equal(u.state.status, 'installing');
  const d = new Updater({ packaged: false, version: '1' }); await d.check(true); await assert.rejects(d.check(), /설치판/);
});

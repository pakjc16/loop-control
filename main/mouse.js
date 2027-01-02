'use strict';
/* VXE R1 SE 계열(컴팩스 칩) 마우스 연결. 16바이트 HID 메시지로 마우스 안의 설정 메모리를 읽고 쓴다.
   펌웨어는 건드리지 않는다. 쓰기 전에 처음 상태를 파일로 남기고, 쓴 값은 다시 읽어 확인한다 */
const { EventEmitter } = require('events');
const fs = require('fs');
const path = require('path');

const PAGE = 0xff04, USAGE = 2, REPORT = 8, SIZE = 16, MAX = 10;
const CABLE = { 0x373b: [0x12bf], 0x3554: [0xf58f] }; // 케이블로 꽂은 마우스
const DONGLE = { // 무선 수신기
  0x3554: [0xf503, 0xf505, 0xf50b, 0xf58a, 0xf58d, 0xf58e, 0xfb12],
  0x373b: [0x101a, 0x101b, 0x1031, 0x1040, 0x104d, 0x1085, 0x10c9, 0x111a, 0x111b, 0x1159, 0x115e, 0x11a7, 0x11a9, 0x11b3, 0x11c8, 0x11cd, 0x11ce, 0x11d8, 0x11d9, 0x11f4, 0x11fd, 0x11fe, 0x1246, 0x1278, 0x1279, 0x127a, 0x12cc, 0x12da, 0x12e9, 0x1303, 0x1342]
};
const MODELS = { '2,130': 'VXE R1 SE+ Silent', '2,31': 'VXE R1 SE+', '2,32': 'VXE R1 SE+', '2,116': 'VXE R1 SE+', '2,29': 'VXE R1 SE', '2,30': 'VXE R1 SE' };
const CMD = { link: 1, online: 3, battery: 4, write: 7, read: 8, event: 10, model: 16, version: 18 };
const LINKS = { 0: [false, 1000], 1: [false, 4000], 2: [true, 1000], 3: [true, 8000], 4: [false, 2000], 5: [false, 8000], 6: [true, 2000], 7: [true, 4000] }; // [유선, 최고 Hz]
const RATES = { 125: 8, 250: 4, 500: 2, 1000: 1, 2000: 16, 4000: 32, 8000: 64 };
const DEBOUNCE = [0, 1, 2, 4, 8, 15, 20], SLEEP = [30, 60, 120, 180, 300, 1200, 1500, 1800], BRIGHT = [16, 128, 255], SPEED = [1, 3, 5];
const STAGES = 8, BUTTONS = 6, MACROS = 12, MACRO_MAX = 70, FULL = 0x1b00;
/* 값 1바이트 + 확인용 1바이트로 저장되는 항목의 주소 */
const A = { rate: 0, count: 2, stage: 4, lod: 10, fx: 76, bright: 78, speed: 80, led: 82, debounce: 169, sync: 171, ledSleep: 173, angle: 175, ripple: 177, sleepOn: 181, sleep: 183, power: 185 };
const dpiAt = (i) => 12 + i * 4, colorAt = (i) => 44 + i * 4, keyAt = (i) => 96 + i * 4, comboAt = (i) => 256 + i * 32, macroAt = (i) => 768 + i * 384;
/* 마우스가 기대하는 쓰기 단위. 한 덩어리 안의 모르는 바이트는 읽은 그대로 돌려쓴다 */
const BLOCKS = [[0, 10], [10, 2], ...[12, 20, 28, 36, 44, 52, 60, 68, 76].map((a) => [a, 8]), ...[0, 1, 2, 3, 4, 5].map((i) => [keyAt(i), 4]), [169, 10], [181, 6], ...[0, 1, 2, 3, 4, 5].flatMap((i) => [[comboAt(i), 10], [comboAt(i) + 10, 10]])];
const crc = (b) => (0x55 - b.reduce((a, v) => a + v, 0)) & 255;
const pair = (v) => [v, crc([v])];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- DPI: 50~10000은 1바이트 표, 그 위는 반값에 2배 표시 ---------- */
const code = (d) => (d === 300 ? 6 : Math.floor(d * 0.023524));
const DPI_OF = new Map(); for (let d = 50; d <= 10000; d += 50) DPI_OF.set(code(d), d);
function roundDpi(v) { const d = Math.min(18000, Math.max(200, Number(v) || 800)); return d <= 10000 ? Math.round(d / 50) * 50 : Math.round(d / 100) * 100; }
function encodeDpi(v) { const d = roundDpi(v), twice = d > 10000, c = code(twice ? d / 2 : d), b = [c, c, twice ? 0x22 : 0]; return [...b, crc(b)]; }
function decodeDpi(b) { const d = DPI_OF.get(b[0]); return d ? d * (b[2] & 2 ? 2 : 1) : null; }

/* ---------- 버튼 ---------- */
const MODS = [1, 2, 4, 8]; // Ctrl Shift Alt Win
const DOWN = 0x80, UP = 0x40;
const FIXED = { left: [1, 1, 0], right: [1, 2, 0], middle: [1, 4, 0], back: [1, 8, 0], forward: [1, 16, 0], off: [0, 0, 0], dpiNext: [2, 1, 0], dpiUp: [2, 2, 0], dpiDown: [2, 3, 0], tiltLeft: [3, 1, 0], tiltRight: [3, 2, 0], rateNext: [7, 0, 0], wheelUp: [11, 1, 0], wheelDown: [11, 2, 0] };
const DEFAULT_KEYS = ['left', 'right', 'middle', 'back', 'forward', 'dpiNext'];
const MACRO_MODE = { once: 1, hold: 254, toggle: 253, any: 255 };
function decodeButton(b, combo) {
  const hit = Object.entries(FIXED).find(([, v]) => v[0] === b[0] && v[1] === b[1] && v[2] === b[2]);
  if (hit) return { t: hit[0] };
  if (b[0] === 4) return { t: 'fire', gap: b[1], count: b[2] };
  if (b[0] === 6) { const m = Object.entries(MACRO_MODE).find(([, v]) => v === b[2]); return { t: 'macro', n: b[1], mode: m ? m[0] : 'count', count: m ? 1 : b[2] }; }
  if (b[0] === 5) return decodeCombo(combo);
  return { t: 'other' };
}
function decodeCombo(c) {
  const n = c[0]; if (!(n > 0 && n <= 6)) return { t: 'other' };
  let mods = 0, key = 0, media = 0, odd = false;
  for (let i = 0; i < n; i++) { const [s, v, w] = c.subarray(1 + i * 3, 4 + i * 3); if (!(s & DOWN)) continue; if ((s & 7) === 0) mods |= v; else if ((s & 7) === 1 && !key) key = v; else if ((s & 7) === 2 && !media) media = v | (w << 8); else odd = true; }
  if (odd || (mods & 0xf0)) return { t: 'other' };
  return media ? { t: 'media', code: media } : { t: 'key', code: key, mods };
}
function encodeCombo(f) {
  const ev = [];
  if (f.t === 'media') { const m = [f.code & 255, f.code >> 8]; ev.push([DOWN | 2, ...m], [UP | 2, ...m]); } else {
    const m = MODS.filter((x) => f.mods & x), k = f.code ? [1] : [];
    if (m.length + k.length > 3) throw new Error('마우스 버튼에는 보조 키를 두 개까지만 함께 넣을 수 있습니다');
    m.forEach((x) => ev.push([DOWN, x, 0])); k.forEach((t) => ev.push([DOWN | t, f.code, 0], [UP | t, f.code, 0])); m.reverse().forEach((x) => ev.push([UP, x, 0]));
  }
  const out = [ev.length, ...ev.flat()]; out.push(crc(out)); return out;
}
const int = (v, lo, hi, what) => { const n = Number(v); if (!Number.isInteger(n) || n < lo || n > hi) throw new Error(`${what}은(는) ${lo}~${hi} 사이여야 합니다`); return n; };
/* 기능 -> [버튼 4바이트, 단축키 내용 또는 null] */
function encodeButton(f) {
  if (!f || typeof f !== 'object') throw new Error('잘못된 버튼 설정입니다');
  let b, combo = null;
  if (Object.hasOwn(FIXED, f.t)) b = FIXED[f.t];
  else if (f.t === 'fire') b = [4, int(f.gap, 10, 255, '간격'), int(f.count, 1, 255, '횟수')];
  else if (f.t === 'macro') { const m = f.mode === 'count' ? int(f.count, 1, 250, '반복 횟수') : MACRO_MODE[f.mode]; if (!m) throw new Error('알 수 없는 매크로 실행 방식입니다'); b = [6, int(f.n, 0, MACROS - 1, '매크로 번호'), m]; }
  else if (f.t === 'key') { const c = int(f.code || 0, 0, 0xdf, '키'), m = int(f.mods || 0, 0, 15, '보조 키'); if (!m && c < 4) throw new Error('키를 먼저 고르세요'); b = [5, 0, 0]; combo = encodeCombo({ t: 'key', code: c, mods: m }); }
  else if (f.t === 'media') { b = [5, 0, 0]; combo = encodeCombo({ t: 'media', code: int(f.code, 1, 0x3ff, '미디어 키') }); }
  else throw new Error('알 수 없는 버튼 기능입니다');
  return [[...b, crc(b)], combo];
}

/* ---------- 매크로: [상태|종류, 값1, 값2, 대기 2바이트] ---------- */
const HEAD = [8, ...Array(8).fill(2), ...Array(22).fill(255)];
function encodeMacro(steps) {
  const ev = [];
  for (const s of steps) {
    if (s.t === 'key') { const c = int(s.code || 0, 0, 0xdf, '키'), m = MODS.filter((x) => (s.mods || 0) & x); if (!m.length && c < 4) throw new Error('누를 키를 정하지 않은 단계가 있습니다'); m.forEach((x) => ev.push([DOWN, x, 10])); if (c) ev.push([DOWN | 1, c, 20], [UP | 1, c, 10]); m.reverse().forEach((x) => ev.push([UP, x, 10])); }
    else if (s.t === 'click') { const v = { left: 1, right: 2, middle: 4, back: 8, forward: 16 }[s.v]; if (!v) throw new Error('알 수 없는 마우스 버튼입니다'); ev.push([DOWN | 4, v, 20], [UP | 4, v, 10]); }
    else if (s.t === 'wait') { const ms = int(s.ms, 1, 60000, '기다리는 시간'); if (!ev.length) throw new Error('매크로는 키나 클릭으로 시작해야 합니다'); ev[ev.length - 1][2] = Math.min(65535, ev[ev.length - 1][2] + ms); }
    else throw new Error('알 수 없는 매크로 단계입니다');
  }
  if (ev.length > MACRO_MAX) throw new Error(`매크로가 깁니다. 누름과 뗌을 합쳐 ${MACRO_MAX}번까지 들어갑니다 (지금 ${ev.length}번)`);
  const body = [ev.length, ...ev.flatMap(([s, v, d]) => [s, v, 0, d >> 8, d & 255])];
  return [...HEAD, ...body, crc(body)];
}
function decodeMacro(b) { // b: 개수 바이트부터
  const n = b[0]; if (!(n > 0 && n <= MACRO_MAX)) return { steps: [], odd: false };
  const steps = [], names = { 1: 'left', 2: 'right', 4: 'middle', 8: 'back', 16: 'forward' }; let mods = 0, odd = false, solo = true;
  const rest = (d, base) => { if (d > base) steps.push({ t: 'wait', ms: d - base }); };
  for (let i = 0; i < n; i++) {
    const [s, v, , hi, lo] = b.subarray(1 + i * 5, 6 + i * 5), d = (hi << 8) | lo, kind = s & 7, down = !!(s & DOWN);
    if (kind === 0) { if (down) { mods |= v; solo = true; if (d > 10) odd = true; } else { if (solo && mods & v) { steps.push({ t: 'key', code: 0, mods }); solo = false; } mods &= ~v; if (!mods) rest(d, 10); else if (d > 10) odd = true; } }
    else if (kind === 1 || kind === 4) { const nx = b.subarray(6 + i * 5, 11 + i * 5); if (!down || i + 1 >= n || nx[0] !== (UP | kind) || nx[1] !== v || d !== 20) { odd = true; if (!down) continue; } solo = false; steps.push(kind === 1 ? { t: 'key', code: v, mods } : { t: 'click', v: names[v] || 'left' }); if (nx[0] === (UP | kind) && nx[1] === v) { i++; const e = (nx[3] << 8) | nx[4]; if (mods && e > 10) odd = true; else rest(e, 10); } }
    else odd = true;
  }
  return { steps, odd };
}

/* ---------- 통로 ---------- */
class HidLink {
  static list() {
    const HID = require('node-hid'), ok = (set, d) => set[d.vendorId] && set[d.vendorId].includes(d.productId);
    return HID.devices().filter((d) => d.usagePage === PAGE && d.usage === USAGE && (ok(CABLE, d) || ok(DONGLE, d)))
      .map((d) => ({ path: d.path, cable: !!ok(CABLE, d) })).sort((a, b) => b.cable - a.cable);
  }
  constructor(info) { this.info = info; }
  open() {
    const HID = require('node-hid'); this.hid = new HID.HID(this.info.path);
    this.hid.on('data', (b) => { if (b[0] === REPORT && this.onData) this.onData(Buffer.from(b).subarray(1, 1 + SIZE)); });
    this.hid.on('error', () => this.onLost && this.onLost());
  }
  write(b) { this.hid.write([REPORT, ...b]); }
  close() { try { this.hid && this.hid.close(); } catch (_) { /* 이미 닫힘 */ } this.hid = null; }
}
/* 장치 없이 돌려보는 가상 마우스. 실제와 같은 메모리 배치와 확인값을 쓴다 */
class SimLink {
  constructor() {
    this.mem = Buffer.alloc(FULL, 255); this.bat = [78, 0]; this.cidmid = [2, 130]; this.linkType = 2; this.online = 1; this.features = 0; this.writes = 0;
    const put = (a, b) => b.forEach((v, i) => { this.mem[a + i] = v; });
    [[A.rate, 1], [A.count, 5], [A.stage, 1], [A.lod, 1], [A.fx, 1], [A.bright, 128], [A.speed, 3], [A.led, 1], [A.debounce, 4], [A.sync, 1], [A.ledSleep, 6], [A.angle, 0], [A.ripple, 0], [A.sleepOn, 1], [A.sleep, 6], [A.power, 0]].forEach(([a, v]) => put(a, pair(v)));
    [400, 800, 1600, 2400, 3200, 6400, 12000, 18000].forEach((d, i) => put(dpiAt(i), encodeDpi(d)));
    ['ff0000', '00ff00', '0000ff', 'ffff00', 'ff00ff', '00ffff', 'ffffff', 'ff8000'].forEach((h, i) => { const c = [...Buffer.from(h, 'hex')]; put(colorAt(i), [...c, crc(c)]); });
    DEFAULT_KEYS.forEach((k, i) => put(keyAt(i), encodeButton({ t: k })[0]));
  }
  open() {} close() {}
  write(q) {
    const b = Buffer.from(q); if (((REPORT + b.reduce((a, v) => a + v, 0)) & 255) !== 0x55 || this.dead) return;
    const r = Buffer.from(b), at = b.readUInt16BE(2), n = b[4];
    if (b[0] === CMD.online) { r[5] = this.online; } else if (!this.online) r[1] = 1;
    else if (b[0] === CMD.read) this.mem.copy(r, 5, at, at + n); else if (b[0] === CMD.write) { if (!this.refuse) b.copy(this.mem, at, 5, 5 + n); this.writes++; }
    else if (b[0] === CMD.battery) { r[5] = this.bat[0]; r[6] = this.bat[1]; r.writeUInt16BE(3950, 7); } else if (b[0] === CMD.model) { r[5] = this.cidmid[0]; r[6] = this.cidmid[1]; r.set([1, 2, 3, 4], 11); }
    else if (b[0] === CMD.version) { r[5] = 1; r[6] = 5; r[7] = this.features; } else if (b[0] === CMD.link) { r[9] = this.cidmid[0]; r[10] = this.cidmid[1]; r[11] = this.linkType; } else return;
    setImmediate(() => this.onData && this.onData(r));
  }
  /* 마우스의 DPI 버튼을 누른 것처럼 */
  press(stage) { pair(stage).forEach((v, i) => { this.mem[A.stage + i] = v; }); const r = Buffer.alloc(SIZE); r[0] = CMD.event; r[5] = 1; if (this.onData) this.onData(r); }
}

class Mouse extends EventEmitter {
  constructor({ store, list }) { super(); Object.assign(this, { store, list }); this.link = null; this.chain = Promise.resolve(); this.jobs = Promise.resolve(); this.error = null; this.lastOpen = 0; this.applied = null; this.clear(); }
  clear() { this.mem = null; this.info = null; this.battery = null; this.asleep = false; this.macros = null; }
  get connected() { return !!this.info; }
  get cfg() { return this.store.data.ms; }
  file(name) { const d = path.join(this.store.dir, 'mouse'); fs.mkdirSync(d, { recursive: true }); return path.join(d, name); }

  /* 한 번에 한 요청. 답이 없으면 같은 요청을 세 번까지 다시 보낸다 */
  ask(cmd, { at = 0, data = [], len = data.length } = {}) {
    const one = () => new Promise((ok, no) => {
      const link = this.link; if (!link) return no(new Error('마우스가 연결되어 있지 않습니다'));
      const b = Buffer.alloc(SIZE); b[0] = cmd; b.writeUInt16BE(at, 2); b[4] = len; b.set(data, 5); b[15] = (0x55 - REPORT - b.subarray(0, 15).reduce((a, v) => a + v, 0)) & 255;
      const end = () => { clearTimeout(t); if (link.reply === got) link.reply = null; };
      const t = setTimeout(() => setImmediate(() => setImmediate(() => { if (link.reply === got) { end(); const e = new Error('마우스가 응답하지 않습니다. 마우스를 움직여 깨워주세요'); e.silent = true; no(e); } })), this.timeout || 500);
      const got = link.reply = (r) => { if (r[0] !== cmd) return; if ((cmd === CMD.read || cmd === CMD.write) && r.readUInt16BE(2) && r.readUInt16BE(2) !== at) return; end(); if (r[1]) { const e = new Error('마우스가 잠들어 있거나 받아들이지 않은 요청입니다. 마우스를 움직인 뒤 다시 해주세요'); e.status = r[1]; no(e); } else ok(Buffer.from(r)); };
      try { link.write(b); } catch (_) { end(); this.lost(); no(new Error('마우스 연결이 끊겼습니다')); }
    });
    const go = async () => { for (let n = 0; ; n++) try { return await one(); } catch (e) { if (!e.silent || n >= 2 || !this.link) throw e; } };
    const p = this.chain.then(go, go); this.chain = p.catch(() => {}); return p;
  }
  /* 여러 메시지로 된 작업이 서로 섞이지 않게 줄을 세운다 */
  job(fn) { const p = this.jobs.then(fn, fn); this.jobs = p.catch(() => {}); return p; }
  async read(at, len) { const out = Buffer.alloc(len); for (let o = 0; o < len; o += MAX) { const n = Math.min(MAX, len - o); (await this.ask(CMD.read, { at: at + o, len: n })).copy(out, o, 5, 5 + n); } return out; }

  take(link) {
    this.link = link; link.reply = null;
    link.onData = (r) => { if (r[0] === CMD.event) { if (r[5] & 7 && this.connected) this.job(() => (r[5] & 4 ? this.load().then(() => this.emit('state')) : this.refresh())).catch(() => {}); return; } if (link.reply) link.reply(r); };
    link.onLost = () => this.lost();
  }
  lost(why) { const was = this.connected; if (this.link) { this.link.onLost = this.link.onData = null; this.link.close(); } this.link = null; this.clear(); this.error = why || '마우스 연결이 끊겼습니다'; if (was) this.emit('state'); }

  async connect() {
    if (this.link || this.opening || Date.now() - this.lastOpen < 4000) return;
    this.opening = true; this.lastOpen = Date.now();
    const before = this.error; let why = '마우스를 찾지 못했습니다. 수신기나 케이블을 꽂고 마우스를 켜주세요';
    try {
      for (const link of this.list()) {
        try { link.open(); this.take(link); await this.load(link); this.error = null; this.emit('state'); return; }
        catch (e) { why = e.message; if (this.link === link) { link.onLost = link.onData = null; this.link = null; } link.close(); this.clear(); }
      }
    } catch (e) { why = e.message; } finally { this.opening = false; }
    this.error = why; if (why !== before) this.emit('state');
  }
  async load(link = this.link) {
    let t; try { t = (await this.ask(CMD.link, { data: [1, 2, 3, 4, 0, 0, 0, 0] }))[11]; } catch (e) { if (!e.status) throw e; }
    const [cable, top] = LINKS[t] || [!!(link.info && link.info.cable), 1000];
    if (!cable && (await this.ask(CMD.online))[5] !== 1) throw new Error('수신기는 찾았지만 마우스가 잠들어 있거나 꺼져 있습니다. 마우스를 움직여 보세요');
    const m = await this.ask(CMD.model), id = `${m[5]},${m[6]}`;
    if (!MODELS[id]) throw new Error(`이 마우스(${id})는 아직 지원하지 않습니다. VXE R1 SE와 SE+만 설정할 수 있습니다`);
    const v = await this.ask(CMD.version), mem = Buffer.alloc(FULL, 255);
    for (const [a, n] of [[0, 96], [96, 24], [169, 10], [181, 6], ...Array.from({ length: BUTTONS }, (_, i) => [comboAt(i), 20])]) (await this.read(a, n)).copy(mem, a);
    for (const a of [A.rate, A.count, A.stage, dpiAt(0), keyAt(0)]) { const n = a >= 12 ? 3 : 1; if (crc([...mem.subarray(a, a + n)]) !== mem[a + n]) throw new Error('마우스에서 읽은 설정이 이상해 손대지 않았습니다. 연결을 확인하고 다시 꽂아주세요'); }
    for (let i = 0; i < MACROS; i++) { const a = macroAt(i) + HEAD.length; mem[a] = (await this.read(a, 1))[0]; if (mem[a] > 0 && mem[a] <= MACRO_MAX) (await this.read(a, mem[a] * 5 + 2)).copy(mem, a); }
    this.mem = mem; this.macros = Array.from({ length: MACROS }, (_, i) => decodeMacro(mem.subarray(macroAt(i) + HEAD.length)));
    const serial = m.subarray(11, 15).toString('hex');
    this.info = { model: MODELS[id], id, serial, version: `${v[5].toString(16)}.${v[6].toString(16).padStart(2, '0')}`, cable, top, max: !!(v[7] & 1) };
    await this.power();
    const first = this.file(`first-${id.replace(',', '-')}-${serial}.json`); if (!fs.existsSync(first)) fs.writeFileSync(first, JSON.stringify(this.backup())); this.first = first;
  }
  async power() { const b = await this.ask(CMD.battery); this.battery = { level: Math.min(100, b[5]), charging: !!b[6], volt: b.readUInt16BE(7) / 1000 }; this.asleep = false; }
  /* 마우스에서 DPI나 폴링레이트 버튼을 눌렀을 때 */
  async refresh() { (await this.read(0, 96)).copy(this.mem, 0); this.emit('state'); }

  val(a) { return crc([this.mem[a]]) === this.mem[a + 1] ? this.mem[a] : null; }
  state() {
    const head = { connected: this.connected, error: this.error, applied: this.applied && this.applied.name };
    if (!this.connected) return head;
    const v = (k) => this.val(A[k]), near = (list, x) => (x == null ? 1 : list.reduce((b, y, i) => (Math.abs(y - x) < Math.abs(list[b] - x) ? i : b), 0)), count = Math.min(STAGES, Math.max(1, v('count') || 1));
    return { ...head, ...this.info, battery: this.battery, asleep: this.asleep,
      rate: Number(Object.keys(RATES).find((h) => RATES[h] === v('rate'))) || null, count, stage: Math.min(count - 1, v('stage') || 0),
      dpi: Array.from({ length: STAGES }, (_, i) => decodeDpi(this.mem.subarray(dpiAt(i))) || 800), colors: Array.from({ length: STAGES }, (_, i) => '#' + this.mem.subarray(colorAt(i), colorAt(i) + 3).toString('hex')),
      led: { mode: v('led') ? (v('fx') === 2 ? 'breath' : 'on') : 'off', bright: near(BRIGHT, v('bright')), speed: near(SPEED, v('speed')) },
      lod: v('lod'), debounce: v('debounce'), sync: !!v('sync'), angle: !!v('angle'), ripple: !!v('ripple'), sleep: (v('sleep') ?? v('ledSleep') ?? 6) * 10, power: v('power') || 0,
      buttons: Array.from({ length: BUTTONS }, (_, i) => decodeButton(this.mem.subarray(keyAt(i), keyAt(i) + 3), this.mem.subarray(comboAt(i), comboAt(i) + 20))), macros: this.macros };
  }

  /* 바뀐 덩어리만 쓰고, 다시 읽어 같은지 본다 */
  put(list, blocks = BLOCKS) {
    return this.job(async () => {
      if (!this.connected) throw new Error('마우스가 연결되어 있지 않습니다');
      const next = Buffer.from(this.mem); for (const [a, b] of list) next.set(b, a);
      try {
        for (const [a, n] of blocks) {
          const part = next.subarray(a, a + n); if (part.equals(this.mem.subarray(a, a + n))) continue;
          await this.ask(CMD.write, { at: a, data: [...part] });
          let back = await this.read(a, n); if (!back.equals(part)) { await wait(this.settle ?? 60); back = await this.read(a, n); }
          back.copy(this.mem, a);
          if (!back.equals(part)) throw new Error('마우스에 저장되지 않았습니다. 다시 해주세요');
        }
      } finally { if (this.connected) this.emit('state'); }
    });
  }
  async set(p) {
    if (!this.connected) throw new Error('마우스가 연결되어 있지 않습니다');
    const s = this.state(), L = [], one = (k, v) => L.push([A[k], pair(v)]), from = (list, v, what) => { if (!list.includes(v)) throw new Error(`${what} 값이 잘못되었습니다`); return v; }, flag = (k) => { if (p[k] != null) one(k, p[k] ? 1 : 0); };
    if (p.rate != null) { if (!RATES[p.rate] || p.rate > this.info.top) throw new Error(`지금 연결에서는 ${this.info.top}Hz까지 쓸 수 있습니다`); one('rate', RATES[p.rate]); }
    const count = p.count != null ? int(p.count, 1, STAGES, 'DPI 단계 수') : s.count; if (p.count != null) { one('count', count); if (s.stage >= count) one('stage', count - 1); }
    if (p.stage != null) one('stage', int(p.stage, 0, count - 1, 'DPI 단계'));
    if (p.dpi) p.dpi.slice(0, STAGES).forEach((d, i) => { if (roundDpi(d) !== s.dpi[i]) L.push([dpiAt(i), encodeDpi(d)]); });
    if (p.colors) p.colors.slice(0, STAGES).forEach((h, i) => { if (!/^#[0-9a-f]{6}$/i.test(h)) throw new Error('색상 형식이 다릅니다'); const c = [...Buffer.from(h.slice(1), 'hex')]; L.push([colorAt(i), [...c, crc(c)]]); });
    if (p.led) { const l = { ...s.led, ...p.led }; from(['on', 'breath', 'off'], l.mode, 'DPI 표시등'); one('led', l.mode === 'off' ? 0 : 1); if (l.mode !== 'off') one('fx', l.mode === 'breath' ? 2 : 1); one('bright', BRIGHT[int(l.bright, 0, 2, '밝기')]); one('speed', SPEED[int(l.speed, 0, 2, '속도')]); }
    if (p.lod != null) one('lod', from([1, 2], p.lod, 'LOD')); if (p.debounce != null) one('debounce', from(DEBOUNCE, p.debounce, '디바운스'));
    ['sync', 'angle', 'ripple'].forEach(flag);
    if (p.sleep != null) { const t = from(SLEEP, p.sleep, '절전 시간') / 10; one('ledSleep', t); one('sleepOn', 1); one('sleep', t); }
    if (p.power != null) one('power', from(this.info.max ? [0, 1, 2] : [0, 1], p.power, '센서 성능'));
    return this.put(L);
  }
  async setButton(i, f) {
    if (!this.connected) throw new Error('마우스가 연결되어 있지 않습니다');
    int(i, 0, BUTTONS - 1, '버튼'); const [b, combo] = encodeButton(f);
    if (f.t !== 'left' && !this.state().buttons.some((x, k) => k !== i && x.t === 'left')) throw new Error('왼쪽 클릭이 하나도 남지 않습니다. 다른 버튼에 먼저 왼쪽 클릭을 넣어주세요');
    if (combo) await this.put([[comboAt(i), combo]]); // 단축키 내용을 먼저 쓰고 버튼을 바꾼다
    return this.put([[keyAt(i), b]]);
  }
  /* 왼쪽 클릭이 한순간도 사라지지 않게 그 버튼부터 되돌린다 */
  resetButtons() { const o = [0, 1, 2, 3, 4, 5]; return this.put(o.map((i) => [keyAt(i), encodeButton({ t: DEFAULT_KEYS[i] })[0]])); }
  async saveMacro(n, steps) {
    int(n, 0, MACROS - 1, '매크로 번호'); const b = encodeMacro(steps), a = macroAt(n), cells = []; for (let o = 0; o < b.length; o += MAX) cells.push([a + o, Math.min(MAX, b.length - o)]);
    await this.job(async () => { (await this.read(a, b.length)).copy(this.mem, a); });
    try { await this.put([[a, b]], cells); } finally { if (this.connected) { this.macros[n] = decodeMacro(this.mem.subarray(a + HEAD.length)); this.emit('state'); } }
  }

  backup() {
    const cells = [...BLOCKS]; for (let i = 0; i < MACROS; i++) { const n = this.mem[macroAt(i) + HEAD.length]; if (n > 0 && n <= MACRO_MAX) cells.push([macroAt(i) + HEAD.length, n * 5 + 2]); }
    return { loopMouse: 1, model: this.info.model, id: this.info.id, at: new Date().toISOString(), blocks: cells.map(([a, n]) => [a, this.mem.subarray(a, a + n).toString('hex')]) };
  }
  async restore(j) {
    if (!this.connected) throw new Error('마우스가 연결되어 있지 않습니다');
    if (!j || j.loopMouse !== 1 || !Array.isArray(j.blocks)) throw new Error('LOOP 마우스 설정 파일이 아닙니다');
    const list = [], cells = [];
    for (const [a, hex] of j.blocks) {
      const b = Buffer.from(String(hex), 'hex'), m = Array.from({ length: MACROS }, (_, i) => macroAt(i) + HEAD.length).includes(a);
      if (!(m ? b.length === b[0] * 5 + 2 && b[0] <= MACRO_MAX : BLOCKS.some(([x, n]) => x === a && n === b.length))) throw new Error('설정 파일의 내용이 잘못되었습니다');
      list.push([a, [...b]]); if (m) for (let o = 0; o < b.length; o += MAX) cells.push([a + o, Math.min(MAX, b.length - o)]);
    }
    const t = Buffer.from(this.mem); list.forEach(([a, b]) => t.set(b, a)); // 되돌린 뒤에도 쓸 수 있는 상태인지 먼저 본다
    for (const a of [A.rate, A.count, A.stage, dpiAt(0), keyAt(0)]) { const n = a >= 12 ? 3 : 1; if (crc([...t.subarray(a, a + n)]) !== t[a + n]) throw new Error('설정 파일의 내용이 잘못되었습니다'); }
    if (!Array.from({ length: BUTTONS }, (_, i) => t.subarray(keyAt(i), keyAt(i) + 2)).some((b) => b[0] === 1 && b[1] === 1)) throw new Error('왼쪽 클릭이 없는 설정이라 불러오지 않았습니다');
    await this.put(list, [...BLOCKS.filter(([a]) => a >= 256), ...cells, ...BLOCKS.filter(([a]) => a < 256)]);
    this.macros = Array.from({ length: MACROS }, (_, i) => decodeMacro(this.mem.subarray(macroAt(i) + HEAD.length))); this.emit('state');
  }
  restoreFirst() { if (!this.first) throw new Error('처음 상태 백업이 없습니다'); return this.restore(JSON.parse(fs.readFileSync(this.first, 'utf8'))); }

  /* 창이 없어도 스스로 돈다: 연결, 배터리, 프로그램별 전환 */
  start(get) { const go = () => this.tick(get()).catch((e) => this.emit('trouble', e.message)); this.timer = setInterval(go, 1000); go(); }
  async tick({ procs }) {
    await this.connect();
    if (!this.connected || this.ticking) return;
    this.ticking = true;
    try {
      if (Date.now() - (this.polled || 0) > 30000) { this.polled = Date.now(); await this.check(); }
      if (this.connected && !this.asleep) await this.follow(procs);
    } finally { this.ticking = false; }
  }
  async check() {
    const was = JSON.stringify([this.battery, this.asleep]);
    try { if (!this.info.cable && (await this.ask(CMD.online))[5] !== 1) throw new Error('잠듦'); await this.power(); }
    catch (_) { if (!this.link) return; this.asleep = true; if (this.list().length > 1 || this.info.cable) { this.lost('마우스 연결 방식이 바뀌어 다시 찾고 있습니다'); this.lastOpen = 0; return; } }
    if (JSON.stringify([this.battery, this.asleep]) !== was) this.emit('state');
    const b = this.battery; if (b && !this.asleep) { if (b.level <= 15 && !b.charging && !this.warned) { this.warned = true; this.emit('low', b.level); } if (b.level > 25 || b.charging) this.warned = false; }
  }
  /* 게임이 켜지면 정해둔 DPI 단계와 폴링레이트로, 꺼지면 원래대로. 원래 값은 파일에 남겨 LOOP가 꺼졌다 켜져도 되돌린다 */
  async follow(procs) {
    const c = this.cfg, rule = c.on ? c.rules.find((r) => r.exe && procs.includes(r.exe.toLowerCase())) : null, key = rule ? JSON.stringify([rule.exe, rule.stage, rule.rate]) : '';
    if (key === (this.applied ? this.applied.key : '') && !(c.base && !rule)) return;
    if (Date.now() - (this.failed || 0) < 10000) return;
    const s = this.state();
    if (rule && !c.base) this.store.set({ ms: { ...c, base: { stage: s.stage, rate: s.rate } } });
    const base = this.cfg.base, want = { stage: Math.min(s.count - 1, rule && rule.stage != null ? rule.stage : base.stage) }, hz = (rule && rule.rate) || base.rate; if (hz) want.rate = Math.min(hz, this.info.top);
    try { await this.set(want); } catch (e) { this.failed = Date.now(); throw e; }
    this.applied = rule ? { key, name: rule.exe } : null; if (!rule) this.store.set({ ms: { ...this.cfg, base: null } });
    this.emit('state');
  }
  readings() { return this.battery ? { 'mouse.battery': { name: '마우스 배터리', unit: '%', value: this.battery.level, group: this.info.model } } : {}; }
  stop() { clearInterval(this.timer); if (this.link) { this.link.onLost = this.link.onData = null; this.link.close(); } this.link = null; }
}
/* 화면에서 온 프로그램별 규칙을 정리한다. base는 프로그램이 스스로 관리한다 */
function checkRules(p, old) {
  return { on: !!p.on, base: old.base, look: p.look === 'white' ? 'white' : 'black', rules: (Array.isArray(p.rules) ? p.rules : []).slice(0, 50).map((r) => ({ id: String(r.id || '').slice(0, 20), exe: String(r.exe || '').slice(0, 100).trim(), stage: Number.isInteger(r.stage) && r.stage >= 0 && r.stage < STAGES ? r.stage : null, rate: RATES[r.rate] ? Number(r.rate) : null })) };
}
module.exports = { Mouse, HidLink, SimLink, encodeDpi, decodeDpi, roundDpi, encodeButton, decodeButton, encodeMacro, decodeMacro, checkRules, crc, A, CMD, MODELS, DEFAULT_KEYS, dpiAt, keyAt, comboAt, macroAt, HEAD };

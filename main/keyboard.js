'use strict';
/* 독거미 M75(커스텀 펌웨어) 연결. VIA/Vial 규격의 32바이트 HID 패킷을 쓰고, 바꾼 내용은 키보드 안에 저장된다. */
const { EventEmitter } = require('events');
const VID = 0x258a, PID = 0x010c, PAGE = 0xff60, USAGE = 0x61, SIZE = 32;
const LAYERS = 4, ROWS = 6, COLS = 15, KEYS = LAYERS * ROWS * COLS, CHUNK = SIZE - 4;
const MACROS = 16, MACRO_BYTES = 768, LEDS = 90, UID = '4d37355a9e21c6b8';
const BAR = [23, 29, 41, 47, 65]; // 라이트바 LED 다섯 개
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const DEFAULT_KEYS = require('./m75-keys.json');

/* ---------- 매크로: 화면의 단계 목록 <-> 펌웨어 바이트 ---------- */
const PRE = 1, TAP = 1, DOWN = 2, UP = 3, DELAY = 4;
const MODS = [0xe0, 0xe1, 0xe2, 0xe3]; // Ctrl Shift Alt Win
function encodeMacro(steps) {
  const out = [];
  for (const s of steps) {
    if (s.t === 'text') {
      for (const ch of String(s.v)) { const c = ch.charCodeAt(0); if (!(c === 10 || c === 9 || (c >= 32 && c <= 126))) throw new Error('매크로 글자는 영문, 숫자, 기호만 됩니다. 한글은 두벌식 영문 자리로 적어주세요'); out.push(c); }
    } else if (s.t === 'key') {
      const m = MODS.filter((_, i) => (s.mods || 0) >> i & 1);
      if (!Number.isInteger(s.code) || s.code < 4 || s.code > 0xe7) throw new Error('매크로에 넣을 수 없는 키입니다');
      for (const x of m) out.push(PRE, DOWN, x);
      out.push(PRE, TAP, s.code);
      for (const x of m.reverse()) out.push(PRE, UP, x);
    } else if (s.t === 'wait') {
      const ms = Math.round(Number(s.ms)); if (!(ms >= 1 && ms <= 60000)) throw new Error('기다리는 시간은 1~60000ms입니다');
      out.push(PRE, DELAY, ...Buffer.from(String(ms) + '|', 'latin1'));
    } else throw new Error('알 수 없는 매크로 단계입니다');
  }
  return out;
}
function decodeMacro(b) {
  const steps = []; let mods = 0, i = 0, odd = false;
  const text = (c) => { const l = steps[steps.length - 1]; if (l && l.t === 'text') l.v += c; else steps.push({ t: 'text', v: c }); };
  while (i < b.length) {
    if (b[i] !== PRE) { text(String.fromCharCode(b[i++])); continue; }
    const op = b[i + 1];
    if (op === DELAY) { let n = ''; i += 2; while (i < b.length && b[i] !== 0x7c) n += String.fromCharCode(b[i++]); i++; steps.push({ t: 'wait', ms: Number(n) || 1 }); continue; }
    if (op >= TAP && op <= UP) {
      const c = b[i + 2], m = MODS.indexOf(c); i += 3;
      if (op === TAP) steps.push({ t: 'key', code: c, mods }); else if (m < 0) odd = true; else if (op === DOWN) mods |= 1 << m; else mods &= ~(1 << m);
    } else { odd = true; i += 4; }
  }
  return { steps, odd }; // odd: 다른 프로그램으로 만든, 화면에서 그대로 못 보여주는 매크로
}
function packMacros(raw) {
  const out = Buffer.alloc(MACRO_BYTES), all = raw.flatMap((m) => [...m, 0]);
  if (all.length > MACRO_BYTES) throw new Error(`매크로가 저장 공간보다 ${all.length - MACRO_BYTES}바이트 깁니다. 내용을 줄여주세요`);
  out.set(all); return out;
}
function splitMacros(buf) { const out = []; let a = 0; for (let n = 0; n < MACROS; n++) { let z = buf.indexOf(0, a); if (z < 0) z = buf.length; out.push([...buf.subarray(a, z)]); a = Math.min(buf.length, z + 1); } return out; }

/* ---------- 조명 ---------- */
const FX = { // 이름: [색 고정, 색 자동]. 펌웨어 aula_vialrgb.c의 표와 같다
  aurora: [7, 16], still: [10, 28], glow: [44, 23], solid: [2, 13], hwave: [5, 14], vwave: [4, 15], radial: [12, 17],
  shimmer: [6, 26], reactive: [31, 32], ripple: [41, 39], lake: [42, 40], rain: [30, 24], twinkle: [43, 25], gaming: [3, 22], off: [0, 0]
};
const hex2rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
function rgb2hs([r, g, b]) { const M = Math.max(r, g, b), d = M - Math.min(r, g, b); if (!d) return [0, 0]; const h = M === r ? ((g - b) / d + 6) % 6 : M === g ? (b - r) / d + 2 : (r - g) / d + 4; return [Math.round((h / 6) * 255), Math.round((d / M) * 255)]; }
function hs2hex(h, s) { return '#' + [5, 3, 1].map((n) => { const k = (n + (h / 255) * 6) % 6; return Math.round(255 * (1 - (s / 255) * Math.max(0, Math.min(k, 4 - k, 1)))).toString(16).padStart(2, '0'); }).join(''); }

/* PC가 직접 칠하는 장면. 키보드에 저장되지 않아서 게임이 끝나면 원래 효과로 돌아간다 */
const idx = (r, c) => c * ROWS + r;
const STRONG = [idx(2, 2), idx(3, 1), idx(3, 2), idx(3, 3)]; // W A S D
const SOFT = [idx(2, 1), idx(2, 3), idx(2, 4), idx(3, 4), idx(1, 1), idx(1, 2), idx(1, 3), idx(1, 4), idx(1, 5), idx(4, 0), idx(5, 0), idx(5, 5)]; // Q E R F 1~5 Shift Ctrl Space
const RAMP = [[0, 90, 255], [0, 220, 120], [255, 210, 0], [255, 90, 0], [255, 0, 0]];
const mixc = (a, b, k) => a.map((v, i) => Math.round(v + (b[i] - v) * k));
function ramp(k) { const x = Math.min(1, Math.max(0, k)) * (RAMP.length - 1), i = Math.min(RAMP.length - 2, Math.floor(x)); return mixc(RAMP[i], RAMP[i + 1], x - i); }
function paint(scene, readings, now = Date.now()) {
  const all = (c) => Array.from({ length: LEDS }, () => c);
  if (scene.type === 'alarm') return all([Math.round(40 + 215 * (0.5 + 0.5 * Math.sin(now / 160))), 0, 0]);
  if (scene.type === 'color') return all(hex2rgb(scene.color));
  if (scene.type === 'game') { const c = hex2rgb(scene.color), base = hex2rgb(scene.base).map((v) => Math.round(v * 0.35)), f = all(base); SOFT.forEach((i) => { f[i] = mixc([0, 0, 0], c, 0.45); }); STRONG.forEach((i) => { f[i] = c; }); BAR.forEach((i) => { f[i] = c; }); return f; }
  if (scene.type === 'temp') { const r = readings[scene.sensor]; return r ? all(ramp((r.value - scene.lo) / (scene.hi - scene.lo || 1))) : null; }
  return null;
}
function checkScene(s) {
  if (!s || s.type === 'none') return null;
  const hex = (v, d) => (/^#[0-9a-f]{6}$/i.test(v) ? v : d);
  if (!['color', 'game', 'temp'].includes(s.type)) throw new Error('알 수 없는 조명 장면입니다');
  const lo = Number(s.lo), hi = Number(s.hi);
  return { type: s.type, color: hex(s.color, '#ff3b30'), base: hex(s.base, '#1b3a8a'), sensor: String(s.sensor || '').slice(0, 200), lo: Number.isFinite(lo) ? lo : 35, hi: Number.isFinite(hi) ? hi : 80 };
}

/* ---------- 통로 ---------- */
class HidLink {
  constructor() { this.waiting = []; }
  open() {
    const HID = require('node-hid'), found = HID.devices(VID, PID), d = found.find((x) => x.usagePage === PAGE && x.usage === USAGE);
    if (!d) { const e = new Error(found.length ? '순정 펌웨어가 들어 있는 키보드입니다. M75 커스텀 펌웨어에서만 설정할 수 있습니다' : 'M75를 찾지 못했습니다. 키보드 스위치를 유선에 두고 케이블을 연결하세요'); e.stock = !!found.length; throw e; }
    this.hid = new HID.HID(d.path);
    this.hid.on('data', (b) => this.onData && this.onData(Buffer.from(b).subarray(0, SIZE)));
    this.hid.on('error', () => this.onLost && this.onLost());
  }
  write(b) { this.hid.write([0, ...b]); }
  close() { try { this.hid && this.hid.close(); } catch (_) { /* 이미 닫힘 */ } this.hid = null; }
}
/* 장치 없이 돌려보는 가상 키보드. 실제 펌웨어의 응답 형식을 따른다 */
class SimLink {
  constructor() { this.keys = Buffer.alloc(KEYS * 2); DEFAULT_KEYS.forEach((k, i) => this.keys.writeUInt16BE(k, i * 2)); this.macros = Buffer.alloc(MACRO_BYTES); this.light = [16, 0, 63, 0, 0, 170]; this.options = 0; this.unlocked = false; this.frame = null; }
  open() {} close() {}
  write(q) {
    const b = Buffer.from(q); let reply = true; const at = b.readUInt16BE(1);
    if (this.busy && !(b[0] === 0xfe && b[1] <= 7)) { setImmediate(() => this.onData && this.onData(b)); return; }
    if (b[0] === 0x01) b.writeUInt16BE(9, 1);
    else if (b[0] === 0x02 && b[1] === 2) { b.fill(0, 2, 6); b[5] = this.options; } else if (b[0] === 0x03 && b[1] === 2) this.options = b[5];
    else if (b[0] === 0x05) this.keys.writeUInt16BE(b.readUInt16BE(4), (b[1] * ROWS * COLS + b[2] * COLS + b[3]) * 2);
    else if (b[0] === 0x06) DEFAULT_KEYS.forEach((k, i) => this.keys.writeUInt16BE(k, i * 2));
    else if (b[0] === 0x12) this.keys.copy(b, 4, at, at + b[3]); else if (b[0] === 0x0e) this.macros.copy(b, 4, at, at + b[3]);
    else if (b[0] === 0x0f) { if (this.unlocked) b.copy(this.macros, at, 4, 4 + b[3]); }
    else if (b[0] === 0x08 && b[1] === 0x41) this.light.forEach((v, i) => { b[2 + i] = v; });
    else if (b[0] === 0x07 && b[1] === 0x41) this.light = [...b.subarray(2, 8)];
    else if (b[0] === 0xf0) { this.frame = this.frame || Buffer.alloc(LEDS * 3); b.copy(this.frame, b[1] * 3, 3, 3 + b[2] * 3); reply = false; } else if (b[0] === 0xf1) { this.frame = null; reply = false; }
    else if (b[0] === 0xfe) { if (b[1] === 0) { b.fill(0); b[0] = 6; Buffer.from(UID, 'hex').copy(b, 4); b[12] = 1; } else if (b[1] === 5) { b[0] = this.unlocked ? 1 : 0; b[1] = 0; } else if (b[1] === 6) this.busy = 50; else if (b[1] === 7) { if (this.busy) this.busy = Math.max(0, this.busy - 10); if (!this.busy) this.unlocked = true; b[0] = this.unlocked ? 1 : 0; b[1] = this.busy ? 1 : 0; b[2] = this.busy; } }
    if (reply) setImmediate(() => this.onData && this.onData(b));
  }
}

class Keyboard extends EventEmitter {
  constructor({ store, makeLink }) {
    super();
    Object.assign(this, { store, makeLink });
    this.link = null; this.chain = Promise.resolve(); this.error = null; this.stock = false; this.lastOpen = 0; this.scene = null; this.unlock = null; this.clear();
  }
  clear() { this.keys = null; this.light = null; this.options = 0; this.macros = null; this.raw = null; this.unlocked = false; }
  get connected() { return !!this.keys; }
  state() { return { connected: this.connected, error: this.error, stock: this.stock, keys: this.keys, defaults: DEFAULT_KEYS, light: this.light, options: this.options, macros: this.macros, macroBytes: MACRO_BYTES, unlocked: this.unlocked, unlock: this.unlock, scene: this.scene && this.scene.name }; }
  push() { this.emit('state'); }

  /* 한 번에 한 요청만 보내고, 같은 명령의 답을 기다린다 */
  ask(bytes, match) {
    const go = () => new Promise((ok, no) => {
      if (!this.link) return no(new Error('키보드가 연결되어 있지 않습니다'));
      const b = Buffer.alloc(SIZE); b.set(bytes); const link = this.link;
      const same = match || ((r) => r[0] === b[0] && r[1] === b[1] && r[2] === b[2]), end = () => { clearTimeout(t); link.onData = null; };
      // 부팅 직후처럼 PC가 멈칫했다 풀리면 답이 와 있어도 타이머가 먼저 울린다. 쌓인 답을 받을 틈을 한 번 준다
      const t = setTimeout(() => setImmediate(() => setImmediate(() => { if (link.onData === got) { end(); no(new Error('키보드가 응답하지 않습니다')); } })), this.timeout || 1000);
      const got = link.onData = (r) => { if (r[0] === 0xff && b[0] !== 0xfe) { end(); no(new Error('키보드가 받아들이지 않은 설정입니다')); } else if (same(r)) { end(); ok(r); } };
      try { link.write(b); } catch (e) { end(); this.lost(); no(new Error('키보드 연결이 끊겼습니다')); }
    });
    const p = this.chain.then(go, go); this.chain = p.catch(() => {}); return p;
  }
  lost(why) { const was = this.connected; if (this.link) { this.link.onLost = null; this.link.close(); } this.link = null; this.scene = null; this.unlock = null; this.clear(); this.error = why || '키보드 연결이 끊겼습니다'; if (was) this.push(); }

  async connect() {
    if (this.link || this.opening || Date.now() - this.lastOpen < 4000) return;
    this.opening = true; this.lastOpen = Date.now();
    const link = this.makeLink(), before = this.error;
    try {
      link.open(); this.link = link; this.stock = false; link.onLost = () => this.lost();
      const id = await this.ask([0xfe, 0x00], (r) => r[0] === 6 && r[1] === 0);
      if (id.subarray(4, 12).toString('hex') !== UID) throw new Error('이 프로그램이 모르는 키보드입니다. M75 커스텀 펌웨어만 지원합니다');
      await this.load(); this.error = null; this.push();
    } catch (e) { if (this.link) this.lost(e.message); else { this.error = e.message; } link.close(); this.stock = !!e.stock; if (this.error !== before) this.push(); }
    finally { this.opening = false; }
  }
  async readBlock(cmd, total) {
    const out = Buffer.alloc(total);
    for (let o = 0; o < total; o += CHUNK) { const n = Math.min(CHUNK, total - o); (await this.ask([cmd, o >> 8, o & 255, n])).copy(out, o, 4, 4 + n); }
    return out;
  }
  async load() {
    this.unlocked = (await this.ask([0xfe, 0x05], (r) => r[0] <= 1 && r[1] <= 1))[0] === 1;
    const k = await this.readBlock(0x12, KEYS * 2);
    await this.readLight();
    this.options = (await this.ask([0x02, 0x02], (r) => r[0] === 2 && r[1] === 2))[5];
    await this.readMacros();
    this.keys = Array.from({ length: KEYS }, (_, i) => norm(k.readUInt16BE(i * 2)));
  }
  async readLight() {
    const r = await this.ask([0x08, 0x41], (x) => x[0] === 8 && x[1] === 0x41), id = r[2], hit = Object.entries(FX).find(([, v]) => v.includes(id));
    this.light = { fx: hit ? hit[0] : 'other', auto: hit ? hit[1][1] === id : true, color: hs2hex(r[5], r[6]), speed: Math.round((r[4] * 4) / 255), level: Math.round((r[7] * 9) / 255) };
  }
  async readMacros() { this.raw = splitMacros(await this.readBlock(0x0e, MACRO_BYTES)); this.macros = this.raw.map(decodeMacro); }

  async setKey(i, code) {
    if (!this.connected) throw new Error('키보드가 연결되어 있지 않습니다');
    if (!Number.isInteger(i) || i < 0 || i >= KEYS || !Number.isInteger(code) || code < 0 || code > 0xffff) throw new Error('잘못된 키 설정입니다');
    if (code === 0x7c00) throw new Error('굽기 모드 키는 여기서 넣을 수 없습니다');
    const l = Math.floor(i / (ROWS * COLS)), r = Math.floor(i / COLS) % ROWS, c = i % COLS;
    await this.ask([0x05, l, r, c, code >> 8, code & 255]);
    const back = await this.ask([0x12, (i * 2) >> 8, (i * 2) & 255, 2]);
    this.keys[i] = norm(back.readUInt16BE(4)); this.push();
    if (this.keys[i] !== norm(code)) throw new Error('키보드에 저장되지 않았습니다. 다시 해주세요');
  }
  async resetKeys() { await this.ask([0x06], (r) => r[0] === 6); const k = await this.readBlock(0x12, KEYS * 2); this.keys = this.keys.map((_, i) => norm(k.readUInt16BE(i * 2))); this.push(); }
  async setLight(l) {
    if (!FX[l.fx] || !/^#[0-9a-f]{6}$/i.test(l.color)) throw new Error('잘못된 조명 설정입니다');
    const lim = (v, m) => Math.min(m, Math.max(0, Math.round(Number(v) || 0))), [h, s] = rgb2hs(hex2rgb(l.color));
    const id = FX[l.fx][l.auto ? 1 : 0];
    await this.ask([0x07, 0x41, id, 0, lim(l.speed, 4) * 51 + 25, h, s, Math.round((lim(l.level, 9) * 255) / 9)]);
    await this.readLight(); this.painted = null; this.push();
  }
  async setOptions(v) { if (!Number.isInteger(v) || v < 0 || v > 255) throw new Error('잘못된 설정입니다'); await this.ask([0x03, 0x02, 0, 0, 0, v], (r) => r[0] === 3); this.options = (await this.ask([0x02, 0x02], (r) => r[0] === 2 && r[1] === 2))[5]; this.push(); }

  /* 매크로는 아무 글자나 칠 수 있어서, 펌웨어가 Esc+Enter를 5초 누른 사람에게만 저장을 허락한다 */
  async startUnlock() {
    if (this.unlocked || this.unlock) return;
    this.unlock = { left: 50 }; this.push();
    try {
      await this.ask([0xfe, 0x06], (r) => r[0] === 0xfe && r[1] === 6);
      while (this.link && !this.unlocked) {
        const r = await this.ask([0xfe, 0x07], (x) => x[0] <= 1 && x[1] <= 1 && x[2] <= 50); this.unlocked = r[0] === 1; const left = this.unlocked ? 0 : r[2];
        if (!this.unlock) break;
        if (left !== this.unlock.left || this.unlocked) { this.unlock = { left }; this.push(); }
        if (!this.unlocked) await wait(110);
      }
    } finally { this.unlock = null; this.push(); }
  }
  async saveMacro(n, steps) {
    if (!this.connected) throw new Error('키보드가 연결되어 있지 않습니다');
    if (!(Number.isInteger(n) && n >= 0 && n < MACROS)) throw new Error('없는 매크로입니다');
    const raw = this.raw.slice(); raw[n] = encodeMacro(steps); await this.writeMacros(raw);
  }
  async writeMacros(raw) {
    const buf = packMacros(raw);
    if (!this.unlocked) throw new Error('매크로 잠금을 먼저 풀어주세요');
    const old = packMacros(this.raw);
    for (let o = 0; o < MACRO_BYTES; o += CHUNK) { const n = Math.min(CHUNK, MACRO_BYTES - o), part = buf.subarray(o, o + n); if (!part.equals(old.subarray(o, o + n))) await this.ask([0x0f, o >> 8, o & 255, n, ...part]); }
    await this.readMacros(); this.push();
    if (!packMacros(this.raw).equals(buf)) throw new Error('매크로가 저장되지 않았습니다. 다시 해주세요');
  }

  backup() { if (!this.connected) throw new Error('키보드가 연결되어 있지 않습니다'); return { m75: 1, keys: this.keys, light: this.light, options: this.options, macros: this.raw }; }
  async restore(j) {
    if (!j || j.m75 !== 1 || !Array.isArray(j.keys) || j.keys.length !== KEYS || !j.keys.every((k) => Number.isInteger(k) && k >= 0 && k <= 0xffff && k !== 0x7c00)) throw new Error('M75 설정 파일이 아닙니다');
    if (!this.connected) throw new Error('키보드가 연결되어 있지 않습니다');
    for (let i = 0; i < KEYS; i++) if (j.keys[i] !== this.keys[i]) await this.setKey(i, j.keys[i]);
    if (j.light && FX[j.light.fx]) await this.setLight(j.light);
    if (Number.isInteger(j.options)) await this.setOptions(j.options & 255);
    const mac = Array.isArray(j.macros) && j.macros.length === MACROS && j.macros.every((m) => Array.isArray(m) && m.every((b) => Number.isInteger(b) && b > 0 && b < 256));
    if (mac && !packMacros(j.macros).equals(packMacros(this.raw))) { if (!this.unlocked) return { macros: false }; await this.writeMacros(j.macros); }
    return { macros: true };
  }

  /* 1초마다: 연결 확인, 실행 중인 프로그램과 알림에 맞는 장면 고르기 */
  /* 창이나 Quadro 상태와 상관없이 스스로 돈다. 트레이로만 떠 있어도 같다 */
  start(get) { const go = () => this.tick(get()).catch((e) => this.emit('trouble', e.message)); this.timer = setInterval(go, 1000); go(); }
  async tick({ readings, alarms, procs }) {
    await this.connect();
    if (!this.connected) return;
    this.readings = readings;
    const k = this.store.data.kb, rule = k.on && k.rules.find((r) => r.exe && procs.includes(r.exe.toLowerCase()));
    const want = this.preview && Date.now() < this.preview.until ? this.preview.scene : k.alarm && alarms.length ? { type: 'alarm', name: '알림' } : rule ? { ...rule.scene, name: rule.exe } : k.idle ? { ...k.idle, name: '평소' } : null;
    const was = this.scene && this.scene.name; this.scene = want;
    if ((want && want.name) !== was) this.push();
    await this.render();
    clearInterval(this.anim); if (want && want.type === 'alarm') this.anim = setInterval(() => this.render().catch(() => {}), 100);
  }
  async render() {
    if (!this.link || this.unlock || this.drawing) return;
    this.drawing = true;
    try {
      const f = this.scene && paint(this.scene, this.readings || {});
      if (!f) { if (this.painted) { await this.send([0xf1]); this.painted = null; } return; }
      this.painted = true; // 펌웨어는 3초 동안 새 그림이 없으면 원래 효과로 돌아간다
      for (let o = 0; o < LEDS; o += 9) await this.send([0xf0, o, 9, ...f.slice(o, o + 9).flat()]);
    } finally { this.drawing = false; }
  }
  /* 답이 없는 명령 */
  send(bytes) { const go = async () => { if (!this.link) return; const b = Buffer.alloc(SIZE); b.set(bytes); try { this.link.write(b); } catch (_) { this.lost(); } }; const p = this.chain.then(go, go); this.chain = p.catch(() => {}); return p; }
  stop() { clearInterval(this.timer); clearInterval(this.anim); if (this.link) { try { if (this.painted) { const b = Buffer.alloc(SIZE); b[0] = 0xf1; this.link.write(b); } } catch (_) { /* 이미 끊김 */ } this.link.close(); } this.link = null; }
}
/* 같은 기능을 가리키는 두 번호 중 하나로 맞춘다 (Vial 앱이 저장한 0x7E40대 -> 0x7E00대) */
function norm(k) { return k >= 0x7e40 && k < 0x7e60 ? k - 0x40 : k; }
module.exports = { Keyboard, HidLink, SimLink, encodeMacro, decodeMacro, packMacros, splitMacros, paint, checkScene, rgb2hs, hs2hex, hex2rgb, norm, FX, BAR, KEYS, UID, DEFAULT_KEYS };

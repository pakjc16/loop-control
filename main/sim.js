'use strict';
/* 장치 없이 돌려보는 가상 QUADRO. 실제와 같은 바이트 형식을 쓰고 펌웨어의 곡선/폴백 동작을 흉내 낸다. */
const P = require('./protocol');

class SimDevice {
  constructor(softBase = 5) {
    this.kind = 'sim'; this.softBase = softBase; this.connected = false; this.water = 31; this.soft = new Array(16).fill(null);
    this.fedAt = 0; this.t0 = Date.now(); this.writes = 0; this.cur = [40, 40, 40, 60]; this.last = Date.now(); this.feedOk = true;
    const buf = Buffer.alloc(P.SETTINGS_LEN);
    buf[0] = 3;
    buf.writeUInt16BE(169, P.C.flowPulses);
    P.seal(buf);
    const fan = (source, points) => ({ mode: 'curve', follow: 1, power: 40, source, pid: { set: 34, p: 120, i: 60, d: 0 }, points,
      limits: { min: 0, max: 100, fallback: 100, holdMin: false, boost: true } });
    const pts = [[25, 25], [30, 35], [35, 55], [40, 80], [45, 100]];
    this.raw = P.applySettings(buf, { fans: { 0: fan('temp1', pts), 1: fan('temp1', pts), 2: fan('temp1', pts), 3: fan('temp1', [[25, 60], [45, 100]]) }, light: { brightness: 60, off: false } }, softBase);
  }
  open() { this.connected = true; }
  close() { this.connected = false; }
  async readRaw() { return Buffer.from(this.raw); }
  async writeRaw(buf) { P.checkSettings(buf); this.raw = Buffer.from(buf); this.writes++; }
  feed(values) { const b = P.buildSoft(values); this.soft = Array.from({ length: 16 }, (_, i) => (b[0x21 + i] ? b.readInt16BE(1 + i * 2) / 100 : null)); this.fedAt = Date.now(); }

  outputs(temps) {
    const s = P.parseSettings(this.raw, this.softBase);
    const soft = Date.now() - this.fedAt < 12000 ? this.soft : new Array(16).fill(null);
    const read = (src) => (!src ? null : src.startsWith('temp') ? temps[src.slice(4) - 1] : soft[src.slice(4) - 1]);
    const one = (f, depth = 0) => {
      const L = f.limits;
      const lim = (v) => (v <= 0 && !L.holdMin ? 0 : Math.min(L.max, Math.max(L.min, v)));
      if (f.mode === 'fixed') return lim(f.power);
      if (f.mode === 'follow') return depth > 3 ? L.fallback : one(s.fans[f.follow], depth + 1);
      const t = read(f.source);
      if (t == null) return L.fallback;
      if (f.mode === 'target') return lim(Math.max(0, Math.min(100, 40 + (t - f.pid.set) * 8)));
      return L.min + (P.interp(f.points, t) / 100) * (L.max - L.min);
    };
    return s.fans.map((f) => one(f));
  }

  getStatus() {
    const now = Date.now(), dt = Math.min(5, (now - this.last) / 1000);
    this.last = now;
    const wave = Math.sin((now - this.t0) / 40000);
    const dry = process.env.LOOP_SIM === 'dry'; // 수온 센서와 펌프 RPM 신호가 없는 구성
    const temps = dry ? [null, null, null, null] : [this.water, 23.5 + wave * 0.4, null, null];
    const want = this.outputs(temps);
    this.cur = this.cur.map((v, i) => v + (want[i] - v) * Math.min(1, dt * 0.9 + 0.35));
    const load = 230 + wave * 140;
    this.water += ((23.5 + load / (8 + this.cur[0] * 0.35)) - this.water) * Math.min(1, dt * 0.05);
    const buf = Buffer.alloc(P.STATUS_LEN);
    buf[0] = 1;
    buf.writeUInt16BE(1033, P.S.firmware);
    temps.forEach((v, i) => buf.writeInt16BE(v == null ? P.NA : Math.round(v * 100), P.S.temps + i * 2));
    const fresh = now - this.fedAt < 12000;
    this.soft.forEach((v, i) => buf.writeInt16BE(v == null || !fresh ? P.NA : Math.round(v * 100), P.S.soft + i * 2));
    buf.writeUInt16BE(1206, P.S.volt);
    if (!dry) buf.writeUInt16BE(Math.round((this.cur[3] * 2.1 + Math.random() * 2) * 10), P.S.flow);
    this.cur.forEach((v, i) => {
      const o = P.S.fan + i * P.S.fanStride;
      const max = i === 3 ? 4300 : 1900;
      buf.writeUInt16BE(Math.round(v * 100), o);
      buf.writeUInt16BE(1205, o + 2);
      buf.writeUInt16BE(Math.round(v * 2.4), o + 4);
      buf.writeUInt16BE(Math.round(v * 2.9), o + 6);
      buf.writeUInt16BE(v < 4 || (dry && i === 0) ? 0 : Math.round(max * (0.12 + v * 0.0088) + Math.random() * 12), o + 8);
    });
    return P.parseStatus(buf);
  }
  hostReadings() {
    const w = Math.sin((Date.now() - this.t0) / 9000), n = () => (Math.random() - 0.5) * 1.2;
    const many = {};
    const add = (id, name, group, kind, unit, value) => { many['lhm:/sim/' + id] = { name, group, kind, unit, value }; };
    for (let i = 1; i <= 8; i++) { add('c' + i, `Core #${i}`, '가상 CPU', 'Temperature', '°C', 50 + w * 8 + i + n()); add('k' + i, `Core #${i}`, '가상 CPU', 'Clock', 'MHz', 4700 + w * 500 + i * 12); add('l' + i, `Core #${i}`, '가상 CPU', 'Load', '%', 30 + w * 25 + i); }
    add('v', 'Vcore', '가상 메인보드', 'Voltage', 'V', 1.18 + w * 0.05); add('vrm', 'VRM', '가상 메인보드', 'Temperature', '°C', 47 + w * 3); add('p', 'Package', '가상 CPU', 'Power', 'W', 88 + w * 40);
    return { ...many,
      'sim.cpu': { name: 'CPU 온도 (가상)', unit: '°C', value: 58 + w * 9 + n(), group: '가상' },
      'sim.cpuload': { name: 'CPU 사용률 (가상)', unit: '%', value: Math.max(2, 34 + w * 28 + n()), group: '가상' },
      'gpu0.temp': { name: 'GPU 온도 (가상)', unit: '°C', value: 54 + w * 7 + n(), group: '가상' },
      'gpu0.load': { name: 'GPU 사용률 (가상)', unit: '%', value: Math.max(1, 62 + w * 34), group: '가상' },
      'gpu0.power': { name: 'GPU 전력 (가상)', unit: 'W', value: 240 + w * 130, group: '가상' }
    };
  }
}
module.exports = { SimDevice };

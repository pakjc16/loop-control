'use strict';
const { EventEmitter } = require('events');
const fs = require('fs');
const path = require('path');
const P = require('./protocol');
const { mix } = require('./formula');
const { processes } = require('./host');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const PUMP_FALLBACK = 60, PUMP_MIN = 30, AUTO_GAP = 60000;

/* 펌프 채널은 어떤 경로(저장/프로필/자동 전환)로도 멈추거나 느려지지 않게 막는다 */
function guardPump(f) {
  const g = structuredClone(f);
  g.limits.fallback = Math.max(PUMP_FALLBACK, g.limits.fallback);
  g.limits.min = Math.max(PUMP_MIN, g.limits.min);
  g.limits.max = Math.max(PUMP_FALLBACK, g.limits.max);
  g.limits.holdMin = true;
  if (g.mode === 'fixed') g.power = Math.max(PUMP_MIN, g.power);
  return g;
}

class Service extends EventEmitter {
  constructor({ store, host, makeDevice, sim }) {
    super();
    Object.assign(this, { store, host, makeDevice, sim });
    this.device = null; this.settings = null; this.raw = null; this.readings = {}; this.lock = Promise.resolve();
    this.smooth = {}; this.alarmState = {}; this.hist = { n: 0, ln: 0, t: new Float64Array(3600), lt: new Float64Array(8640), s: new Map() }; this.tickNo = 0; this.lastOpen = 0; this.lastFlash = 0;
    this.procs = []; this.feedError = null; this.connError = null; this.vendor = false; this.calibrating = false; this.autoTarget = undefined; this.bucket = {};
  }
  get cfg() { return this.store.data; }
  get softBase() { return this.sim ? this.device && this.device.softBase : this.cfg.softBase; }
  /* 프로그램 확인은 Quadro 연결이 늦거나 막혀도 따로 돈다 */
  start() { this.procTimer = setInterval(() => this.checkProcesses().catch(() => {}), 2000); this.checkProcesses().catch(() => {}); this.timer = setInterval(() => this.tick().catch((e) => { this.connError = e.message; }), 1000); return this.tick(); }
  stop() { clearInterval(this.timer); clearInterval(this.procTimer); if (this.device) this.device.close(); }
  exclusive(fn) { const p = this.lock.then(fn, fn); this.lock = p.catch(() => {}); return p; }

  async connect() {
    if (this.device && this.device.connected) return;
    if (Date.now() - this.lastOpen < 4000) return;
    this.lastOpen = Date.now();
    if (this.device) this.device.close();
    this.device = null; this.settings = null;
    const d = this.makeDevice();
    try { d.open(); this.device = d; await this.exclusive(() => this.reload()); this.connError = null; }
    catch (e) { d.close(); this.device = null; this.connError = e.message; }
  }
  async reload() { this.raw = await this.device.readRaw(); this.settings = P.parseSettings(this.raw, this.softBase); this.emit('settings'); }

  async tick() {
    if (this.ticking) return;
    this.ticking = true;
    try {
      this.tickNo++;
      this.host.poll();
      await this.connect();
      const st = this.device && this.device.getStatus();
      this.status = st || null;
      const R = {};
      if (st) {
        st.temps.forEach((v, i) => { if (v != null) R['temp' + (i + 1)] = { name: this.cfg.tempNames[i], unit: '°C', value: v, group: 'QUADRO' }; });
        if (st.flow) R.flow = { name: '유량', unit: 'L/h', value: st.flow, group: 'QUADRO' };
        st.fans.forEach((f, i) => {
          const n = this.cfg.fanNames[i];
          R[`fan${i + 1}.rpm`] = { name: n, unit: 'RPM', value: f.rpm, group: 'QUADRO' };
          R[`fan${i + 1}.out`] = { name: n + ' 출력', unit: '%', value: f.out, group: 'QUADRO' };
          R[`fan${i + 1}.watt`] = { name: n + ' 전력', unit: 'W', value: f.watt, group: 'QUADRO' };
        });
        R.volt = { name: '12V 전압', unit: 'V', value: st.volt, group: 'QUADRO' };
      }
      Object.assign(R, this.sim && this.device && this.device.hostReadings ? this.device.hostReadings() : {}, this.host.readings(), this.extra ? this.extra() : {});
      const slots = new Array(P.SOFTS).fill(null);
      for (const m of this.cfg.mixers) {
        let v = mix(m, (id) => (R[id] ? R[id].value : null));
        if (v != null) {
          v += Number(m.offset) || 0;
          const k = Math.max(1, Number(m.smooth) || 1), prev = this.smooth[m.id];
          v = prev == null ? v : prev + (v - prev) * Math.min(1, 1 / k);
          R[m.id] = { name: m.name, unit: m.unit || '°C', value: v, group: '계산 센서' };
        }
        this.smooth[m.id] = v;
        if (m.slot >= 1 && m.slot <= P.SOFTS && (m.unit || '°C') === '°C') slots[m.slot - 1] = v;
      }
      this.slots = slots;
      if (this.device && this.cfg.mixers.some((m) => m.slot) && !this.calibrating && !this.vendor) {
        try { this.device.feed(slots); this.feedError = null; } catch (e) { this.feedError = e.message; }
      }
      for (const [id, name] of Object.entries(this.cfg.sensorNames)) if (R[id]) R[id] = { ...R[id], name, orig: R[id].name };
      this.readings = R;
      this.record(R);
      this.checkAlarms(R);
      this.emit('tick');
    } finally { this.ticking = false; }
  }

  /* 센서가 수백 개라 센서마다 고정 크기 배열에 담는다: 1초 간격 1시간 + 10초 평균 24시간 */
  record(R) {
    const now = Date.now(), H = this.hist;
    H.t[H.n % 3600] = now;
    const slow = H.n % 10 === 9;
    if (slow) H.lt[H.ln % 8640] = now;
    for (const id of new Set([...Object.keys(R), ...H.s.keys()])) {
      let h = H.s.get(id);
      if (!h) { h = { a: new Float32Array(3600).fill(NaN), l: new Float32Array(8640).fill(NaN), sum: 0, k: 0, min: Infinity, max: -Infinity, all: 0, c: 0 }; H.s.set(id, h); }
      const v = R[id] ? R[id].value : NaN;
      h.a[H.n % 3600] = v;
      if (!Number.isNaN(v)) { h.sum += v; h.k++; h.min = Math.min(h.min, v); h.max = Math.max(h.max, v); h.all += v; h.c++; }
      if (slow) { h.l[H.ln % 8640] = h.k ? h.sum / h.k : NaN; h.sum = h.k = 0; }
    }
    H.n++; if (slow) H.ln++;
    if (this.cfg.logCsv && this.tickNo % 10 === 0) this.logCsv({ t: now, v: Object.fromEntries(Object.entries(R).map(([k, r]) => [k, Math.round(r.value * 100) / 100])) }, R);
  }
  /* 화면을 열 때 미니 그래프를 채울 최근 2분 */
  recent() {
    const H = this.hist, from = Math.max(0, H.n - 120), out = {};
    for (const [id, h] of H.s) { const a = []; for (let i = from; i < H.n; i++) { const v = h.a[i % 3600]; a.push(Number.isNaN(v) ? null : Math.round(v * 100) / 100); } out[id] = a; }
    return out;
  }
  stats() { return Object.fromEntries([...this.hist.s].filter(([, h]) => h.c).map(([id, h]) => [id, [h.min, h.max, h.all / h.c]])); }
  resetStats() { for (const h of this.hist.s.values()) { h.min = Infinity; h.max = -Infinity; h.all = h.c = 0; } }
  logCsv(row, R) {
    const d = new Date(row.t), day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const dir = path.join(this.store.dir, 'logs');
    fs.mkdirSync(dir, { recursive: true });
    const esc = (s) => '"' + String(s).replace(/"/g, '""') + '"';
    fs.appendFile(path.join(dir, day + '.csv'), Object.entries(row.v).map(([id, v]) => [d.toISOString(), esc(id), esc(R[id].name), v, esc(R[id].unit)].join(',')).join('\n') + '\n', () => {});
  }
  series(ids, minutes) {
    const H = this.hist, from = Date.now() - minutes * 60000, rows = [], long = minutes > 60;
    const [n, size, times, key] = long ? [H.ln, 8640, H.lt, 'l'] : [H.n, 3600, H.t, 'a'];
    const start = Math.max(0, n - size), step = Math.max(1, Math.ceil(Math.min(n - start, (minutes * 60) / (long ? 10 : 1)) / 400));
    for (let i = start; i < n; i++) {
      if (times[i % size] < from || (i % step && i !== n - 1)) continue;
      rows.push([times[i % size], ...ids.map((id) => { const h = H.s.get(id), v = h ? h[key][i % size] : NaN; return Number.isNaN(v) ? null : Math.round(v * 100) / 100; })]);
    }
    return rows;
  }

  checkAlarms(R) {
    const now = Date.now();
    const rules = [...this.cfg.alarms];
    if (this.status) this.status.fans.forEach((f, i) => {
      if (this.cfg.pumps[i] && f.rpm > 300 && !this.cfg.pumpSeen[i]) { this.cfg.pumpSeen[i] = true; this.store.save(); }
      if (this.cfg.pumps[i] && this.cfg.pumpSeen[i]) rules.push({ id: 'pump' + i, builtin: true, name: this.cfg.fanNames[i] + ' 멈춤', on: true, hit: f.rpm < 100, delay: 4 });
    });
    for (const a of rules) {
      if (!a.on) { delete this.alarmState[a.id]; continue; }
      const r = R[a.sensor];
      const hit = a.builtin ? a.hit : !!r && (a.op === '>' ? r.value > a.value : r.value < a.value);
      const s = (this.alarmState[a.id] = this.alarmState[a.id] || {});
      if (!hit) { s.since = null; if (s.fired) { s.fired = false; this.emit('alarm-clear', a); } continue; }
      s.since = s.since || now;
      if (!s.fired && now - s.since >= (a.delay || 0) * 1000) {
        s.fired = true;
        this.emit('alarm', a, r ? `${r.name} ${r.value.toFixed(1)}${r.unit}` : a.name);
        if (a.profile) this.applyProfile(a.profile).catch((e) => this.emit('notice', e.message));
      }
    }
  }
  activeAlarms() { return Object.entries(this.alarmState).filter(([, s]) => s.fired).map(([id]) => id); }

  async checkProcesses() {
    if (this.checking) return;
    this.checking = true;
    let list; try { list = await processes(); } finally { this.checking = false; }
    if (!list) return;
    this.procs = list;
    this.vendor = !this.sim && list.some((p) => /^(aquasuite|aquacomputerservice)/.test(p));
    if (!this.cfg.autoOn) { this.autoTarget = undefined; return; }
    const rule = this.cfg.autoRules.find((r) => r.exe && list.includes(r.exe.toLowerCase()));
    const want = rule ? rule.profile : this.cfg.defaultProfile;
    // 목표가 바뀐 순간에만 전환한다: 사용자가 손으로 바꾼 설정을 되돌리지 않기 위해
    if (!want || want === this.autoTarget || Date.now() - this.lastFlash < AUTO_GAP) return;
    this.autoTarget = want;
    if (want === this.cfg.activeProfile) return;
    this.applyProfile(want).catch((e) => this.emit('notice', '자동 전환 실패: ' + e.message));
  }

  /* 모든 저장은 여기로만 들어온다 */
  write(patch, why) {
    return this.exclusive(async () => {
      if (!this.device || !this.device.connected) throw new Error('QUADRO가 연결되어 있지 않습니다');
      if (this.vendor) throw new Error('aquasuite가 실행 중입니다. 서비스까지 종료한 뒤 저장하세요');
      if (!this.cfg.pumpAsked) throw new Error('펌프가 연결된 채널을 먼저 알려주세요');
      if (this.calibrating && why !== 'test') throw new Error('센서 번호를 확인하는 중입니다');
      const p = { ...patch, fans: {} };
      const softs = this.cfg.mixers.filter((m) => m.slot).map((m) => 'soft' + m.slot);
      for (const [i, f] of Object.entries(patch.fans || {})) {
        if (why !== 'test' && (f.mode === 'curve' || f.mode === 'target') && /^soft/.test(f.source || '') && !softs.includes(f.source)
          && !(this.settings && this.settings.fans[i].source === f.source))
          throw new Error(this.cfg.fanNames[i] + ': 이 소프트 센서로 보내는 계산 센서가 없습니다');
        p.fans[i] = this.cfg.pumps[i] ? guardPump(f) : f;
      }
      const base = await this.device.readRaw();
      const next = P.applySettings(base, p, this.softBase);
      if (next.equals(base)) { await this.reload(); return { same: true }; }
      this.store.backup(base, why || 'save');
      this.lastFlash = Date.now();
      await this.device.writeRaw(next);
      await this.reload();
      return { same: false };
    });
  }
  restore(name) {
    return this.exclusive(async () => {
      if (!this.device) throw new Error('QUADRO가 연결되어 있지 않습니다');
      if (this.vendor) throw new Error('aquasuite가 실행 중입니다. 서비스까지 종료한 뒤 복원하세요');
      const raw = this.store.readBackup(name);
      P.checkSettings(raw);
      this.store.backup(await this.device.readRaw(), 'before-restore');
      await this.device.writeRaw(raw);
      this.store.set({ activeProfile: null });
      await this.reload();
    });
  }
  async applyProfile(id) {
    const p = this.cfg.profiles.find((x) => x.id === id);
    if (!p) throw new Error('프로필이 없습니다');
    await this.prepare(p.fans);
    const r = await this.write({ fans: Object.fromEntries(p.fans.map((f, i) => [i, f])) }, 'profile');
    this.store.set({ activeProfile: id });
    this.emit('config');
    return r;
  }

  /*
   * 소프트 센서 번호 판별: 자료마다 4번부터/5번부터로 다르게 적혀 있어 실제 장치에 물어본다.
   * 펌프가 아닌 팬 하나에 "30°C면 70%, 신호 없으면 40%"를 걸고 1번 칸만 채워 출력이 70%가 되는 번호를 찾는다.
   * 끝나면(실패해도) 원래 설정을 그대로 되돌린다.
   */
  async calibrate(fan) {
    if (this.calibrating) throw new Error('이미 확인 중입니다');
    if (!this.device || !this.settings) throw new Error('QUADRO가 연결되어 있지 않습니다');
    if (this.vendor) throw new Error('aquasuite가 실행 중입니다. 서비스까지 종료하세요');
    if (!this.cfg.pumpAsked) throw new Error('펌프가 연결된 채널을 먼저 알려주세요');
    if (this.cfg.pumps[fan]) throw new Error('펌프 채널로는 확인할 수 없습니다');
    this.calibrating = true;
    let feeder, found = null, original;
    try {
      original = await this.exclusive(() => this.device.readRaw());
      this.store.backup(original, 'before-calibrate');
      const values = new Array(P.SOFTS).fill(null); values[0] = 30;
      this.device.feed(values);
      feeder = setInterval(() => { try { this.device.feed(values); } catch (e) { this.feedError = e.message; } }, 1000);
      const f = { ...structuredClone(this.settings.fans[fan]), mode: 'curve', source: 'soft1', points: [[20, 70], [40, 70]],
        limits: { min: 0, max: 100, fallback: 40, holdMin: false, boost: false } };
      for (const base of [5, 4]) {
        await this.exclusive(() => this.device.writeRaw(P.applySettings(original, { fans: { [fan]: f } }, base)));
        await wait(6000);
        const st = this.device.getStatus();
        const out = st && st.fans[fan].out;
        if (out != null && Math.abs(out - 70) < 6) { found = base; break; }
      }
    } finally {
      clearInterval(feeder);
      if (original) await this.exclusive(() => this.device.writeRaw(original));
      this.calibrating = false;
    }
    if (!found) throw new Error('판별하지 못했습니다. 설정은 원래대로 되돌렸습니다');
    this.store.set({ softBase: found });
    await this.exclusive(() => this.reload());
    this.emit('config');
    return found;
  }

  /*
   * 데이지체인용 최저 속도 찾기: 완전히 멈췄다가 level%로 다시 출발시킨다. 모두 도는지는 사람이 본다
   * (RPM 신호는 체인에서 한 개만 오므로 프로그램은 알 수 없다). 끝나거나 3분간 답이 없으면 원래 설정으로 되돌린다.
   */
  async spinTest(fan, level) {
    if (!(level >= 5 && level <= 100)) throw new Error('출력 범위가 다릅니다');
    if (!this.device || !this.settings) throw new Error('QUADRO가 연결되어 있지 않습니다');
    if (this.vendor) throw new Error('aquasuite가 실행 중입니다. 서비스까지 종료하세요');
    if (!this.cfg.pumpAsked) throw new Error('펌프가 연결된 채널을 먼저 알려주세요');
    if (this.cfg.pumps[fan]) throw new Error('펌프 채널은 멈출 수 없어 시험하지 않습니다');
    if (this.status && this.status.temps[0] > 45) throw new Error('수온이 45°C보다 높아 팬을 멈추지 않았습니다');
    if (this.calibrating && !this.spin) throw new Error('다른 확인 작업이 진행 중입니다');
    if (this.spin && this.spin.fan !== fan) throw new Error('다른 팬을 시험하는 중입니다');
    if (!this.spin) {
      this.calibrating = true;
      try { const raw = await this.exclusive(() => this.device.readRaw()); this.store.backup(raw, 'before-spin'); this.spin = { fan, raw, f: structuredClone(this.settings.fans[fan]) }; }
      catch (e) { this.calibrating = false; throw e; }
    }
    const { raw, f } = this.spin;
    clearTimeout(this.spin.timer);
    this.spin.timer = setTimeout(() => this.spinEnd().catch((e) => this.emit('notice', e.message)), 180000);
    const put = (power) => this.exclusive(() => this.device.writeRaw(P.applySettings(raw, { fans: { [fan]: { ...f, mode: 'fixed', power, limits: { min: 0, max: 100, fallback: 60, holdMin: false, boost: false } } } }, this.softBase)));
    try { await put(0); await wait(this.spinWait ?? 6000); if (this.spin) await put(level); await wait(this.spinWait ?? 4000); } catch (e) { await this.spinEnd().catch(() => {}); throw e; }
    return level;
  }
  async spinEnd() {
    const t = this.spin;
    if (!t) return;
    clearTimeout(t.timer);
    await this.exclusive(() => this.device.writeRaw(t.raw));
    this.spin = null; this.calibrating = false;
    await this.exclusive(() => this.reload());
  }

  /* PC 온도를 쓰는 팬을 처음 저장할 때만 번호 판별을 알아서 한다. 사용자가 따로 할 일은 없다 */
  async prepare(fans) {
    const needs = Object.values(fans || {}).some((f) => (f.mode === 'curve' || f.mode === 'target') && /^soft/.test(f.source || ''));
    if (!needs || this.softBase === 4 || this.softBase === 5) return false;
    const fan = this.cfg.pumps.findIndex((p) => !p);
    if (fan < 0) throw new Error('네 채널이 모두 펌프로 표시되어 있습니다. 설정에서 팬이 꽂힌 번호의 체크를 풀어주세요');
    await this.calibrate(fan);
    return true;
  }

  snapshot() {
    return {
      sim: this.sim, connected: !!(this.device && this.device.connected), error: this.connError, feedError: this.feedError, vendor: this.vendor,
      live: !!this.status, firmware: this.status && this.status.firmware, status: this.status, readings: this.readings, slots: this.slots,
      host: this.host.state(), alarms: this.activeAlarms(), calibrating: this.calibrating, softReady: this.softBase === 4 || this.softBase === 5
    };
  }
}
module.exports = { Service, guardPump, PUMP_FALLBACK, PUMP_MIN };

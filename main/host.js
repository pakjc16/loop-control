'use strict';
/* PC 센서: LibreHardwareMonitor 내장 웹서버(data.json) + nvidia-smi. HWiNFO는 필요 없다. */
const http = require('http');
const { execFile, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const UNITS = /^(-?[\d.,\s]+)\s*(°C|°F|%|RPM|W|V|A|MHz|GB|MB|MB\/s|KB\/s|L\/h)$/i;
function parseValue(s) {
  const m = UNITS.exec(String(s || '').trim());
  if (!m) return null;
  let n = m[1].replace(/\s/g, '');
  n = n.includes(',') && !n.includes('.') ? n.replace(',', '.') : n.replace(/,/g, '');
  const v = Number(n);
  if (!Number.isFinite(v)) return null;
  return /°F/i.test(m[2]) ? { value: ((v - 32) * 5) / 9, unit: '°C' } : { value: v, unit: m[2] };
}

function flattenLhm(root) {
  const out = {};
  (function walk(n, path) {
    const here = n.Text ? [...path, n.Text] : path;
    const p = parseValue(n.Value);
    if (p) {
      const id = 'lhm:' + (n.SensorId || here.join('/'));
      out[id] = { name: n.Text, group: here[2] || here[1] || 'PC', ...p };
    }
    for (const c of n.Children || []) walk(c, here);
  })(root, []);
  return out;
}

/* 내장 도우미가 쓰는 파일: {v, t, s: [[id, 이름, 하드웨어, 종류, 단위, 값], ...]} */
function parseHelper(j) {
  const out = {};
  for (const [id, name, group, kind, unit, value] of j.s || []) if (typeof value === 'number' && Number.isFinite(value)) out['lhm:' + id] = { name, group, kind, unit, value };
  return out;
}
const HELPER_VERSION = 1;
const helperDir = () => path.join(process.env.ProgramFiles || 'C:\\Program Files', 'LOOP Sensor');

/* 관리자 권한 창을 띄워 도우미를 설치/제거한다. 취소하면 1, 실패하면 2 */
function elevate(script, args) {
  const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";
  const inner = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', `"${script}"`, ...args.map((a) => `"${a}"`)].join(' ');
  const cmd = `try { $p = Start-Process powershell.exe -Verb RunAs -Wait -PassThru -WindowStyle Hidden -ArgumentList ${q(inner)}; exit $p.ExitCode } catch { exit 1 }`;
  return new Promise((res) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(cmd, 'utf16le').toString('base64')], { windowsHide: true, timeout: 300000 }, (e) => res(e ? (typeof e.code === 'number' ? e.code : 2) : 0)));
}

function getJson(url) {
  return new Promise((res, rej) => {
    const req = http.get(url, { timeout: 1500 }, (r) => {
      let s = '';
      r.setEncoding('utf8');
      r.on('data', (d) => { s += d; if (s.length > 5e6) req.destroy(new Error('응답이 너무 큽니다')); });
      r.on('end', () => { try { res(JSON.parse(s)); } catch (e) { rej(e); } });
    });
    req.on('timeout', () => req.destroy(new Error('시간 초과')));
    req.on('error', rej);
  });
}

function parseSmi(text) {
  const out = {};
  for (const line of text.trim().split(/\r?\n/)) {
    const [i, name, t, load, w, fan] = line.split(',').map((x) => x.trim());
    if (!/^\d+$/.test(i)) continue;
    const add = (k, label, unit, v) => { if (v !== undefined && v !== '' && Number.isFinite(Number(v))) out[`gpu${i}.${k}`] = { name: label, unit, value: Number(v), group: name }; };
    add('temp', 'GPU 온도', '°C', t); add('load', 'GPU 사용률', '%', load); add('power', 'GPU 전력', 'W', w); add('fan', 'GPU 팬', '%', fan);
  }
  return out;
}

class HostSensors {
  constructor(cfg) { this.cfg = cfg; this.helperFile = path.join(helperDir(), 'sensors.json'); this.helperVersion = 0; this.lhm = {}; this.gpu = {}; this.lhmAt = 0; this.gpuAt = 0; this.busy = {}; this.child = null; }
  /* 값이 5초 넘게 갱신되지 않으면 버린다: 멈춘 온도로 팬을 돌리지 않기 위해 */
  readings() {
    const now = Date.now();
    return { ...(now - this.lhmAt < 5000 ? this.lhm : {}), ...(now - this.gpuAt < 5000 ? this.gpu : {}) };
  }
  state() { const now = Date.now(); return { helper: now - (this.helperAt || 0) < 5000, old: this.helperVersion > 0 && this.helperVersion < HELPER_VERSION, lhm: now - this.lhmAt < 5000, gpu: now - this.gpuAt < 5000 }; }
  poll() {
    if (!this.busy.lhm) {
      this.busy.lhm = true;
      this.pollHelper().catch(() => getJson(this.cfg().lhmUrl).then((j) => { this.lhm = flattenLhm(j); this.lhmAt = Date.now(); })).catch(() => {}).finally(() => { this.busy.lhm = false; });
    }
    if (!this.busy.gpu && !this.noSmi) {
      this.busy.gpu = true;
      execFile('nvidia-smi', ['--query-gpu=index,name,temperature.gpu,utilization.gpu,power.draw,fan.speed', '--format=csv,noheader,nounits'],
        { timeout: 3000, windowsHide: true }, (err, out) => {
          this.busy.gpu = false;
          if (err) { if (err.code === 'ENOENT') this.noSmi = true; return; }
          this.gpu = parseSmi(out); this.gpuAt = Date.now();
        });
    }
  }
  async pollHelper() {
    const j = JSON.parse(await fs.promises.readFile(this.helperFile, 'utf8'));
    if (Math.abs(Date.now() - j.t) > 5000) throw new Error('오래된 값');
    this.lhm = parseHelper(j); this.lhmAt = this.helperAt = j.t; this.helperVersion = j.v;
  }
  async installHelper(dir, app) {
    const code = await elevate(path.join(dir, 'install.ps1'), [app]);
    if (code === 1) throw new Error('Windows 권한 창에서 허용해야 켤 수 있습니다');
    if (code) throw new Error('센서 도우미를 설치하지 못했습니다. ' + path.join(helperDir(), 'install.log') + '에 이유가 남습니다');
    for (let i = 0; i < 20; i++) { await new Promise((r) => setTimeout(r, 1000)); if (this.state().helper) return true; }
    throw new Error('설치는 됐지만 센서 값이 오지 않습니다. PC를 다시 시작한 뒤 확인해 주세요');
  }
  async removeHelper(dir) { const code = await elevate(path.join(dir, 'remove.ps1'), []); if (code) throw new Error('끄지 못했습니다. 권한 창에서 허용했는지 확인하세요'); }
  startLhm() {
    const p = this.cfg().lhmPath;
    if (!p || !/\.exe$/i.test(p) || !fs.existsSync(p) || process.platform !== 'win32') return;
    // LibreHardwareMonitor는 관리자 권한이 필요해 셸을 통해 연다 (Windows가 권한을 묻는다)
    this.child = spawn('explorer.exe', [p], { detached: true, stdio: 'ignore' });
    this.child.on('error', () => {});
    this.child.unref();
  }
}

/* Windows 포인터 설정. 제어판의 '포인터 속도'와 '포인터 정확도 향상'과 같은 값이다 */
let spi;
function pointerApi() {
  if (process.platform !== 'win32') throw new Error('Windows에서만 바꿀 수 있습니다');
  if (!spi) { const u = require('koffi').load('user32.dll'); spi = { buf: u.func('int __stdcall SystemParametersInfoW(uint32 a, uint32 b, uint8 *p, uint32 f)'), val: u.func('SystemParametersInfoW', 'int __stdcall', ['uint32', 'uint32', 'intptr', 'uint32']) }; }
  return spi;
}
function pointer() {
  const api = pointerApi(), m = Buffer.alloc(12), s = Buffer.alloc(4);
  if (!api.buf(3, 0, m, 0) || !api.buf(0x70, 0, s, 0)) throw new Error('Windows 포인터 설정을 읽지 못했습니다');
  return { accel: m.readInt32LE(8) !== 0, speed: s.readInt32LE(0) };
}
function setPointer({ accel, speed }) {
  const api = pointerApi();
  if (accel != null) { const m = Buffer.alloc(12); (accel ? [6, 10, 1] : [0, 0, 0]).forEach((v, i) => m.writeInt32LE(v, i * 4)); if (!api.buf(4, 0, m, 3)) throw new Error('Windows 포인터 설정을 바꾸지 못했습니다'); }
  if (speed != null) { const v = Math.round(Number(speed)); if (!(v >= 1 && v <= 20)) throw new Error('포인터 속도는 1~20입니다'); if (!api.val(0x71, 0, v, 3)) throw new Error('Windows 포인터 설정을 바꾸지 못했습니다'); }
  return pointer();
}

/* 실행 중인 프로그램 이름. Windows API로 바로 읽는다: tasklist는 부팅 직후처럼 PC가 바쁘면 몇 초씩 걸리거나 답이 없다 */
let snap;
function snapshot() {
  if (!snap) {
    const k = require('koffi').load('kernel32.dll');
    snap = { open: k.func('intptr __stdcall CreateToolhelp32Snapshot(uint32 flags, uint32 pid)'), first: k.func('int __stdcall Process32FirstW(intptr h, uint8 *e)'),
      next: k.func('int __stdcall Process32NextW(intptr h, uint8 *e)'), close: k.func('int __stdcall CloseHandle(intptr h)') };
  }
  const h = snap.open(2, 0), out = [], e = Buffer.alloc(568); // PROCESSENTRY32W (x64), 이름은 44번째 바이트부터 260자
  if (Number(h) === -1) throw new Error('프로그램 목록을 읽지 못했습니다');
  try {
    e.writeUInt32LE(568, 0);
    for (let ok = snap.first(h, e); ok; ok = snap.next(h, e)) { let n = 44; while (n < 564 && e.readUInt16LE(n)) n += 2; out.push(e.toString('utf16le', 44, n).toLowerCase()); }
  } finally { snap.close(h); }
  if (!out.length) throw new Error('프로그램 목록이 비어 있습니다');
  return out;
}
function processes() {
  if (process.platform === 'linux') { // 시험용
    const out = []; for (const p of fs.readdirSync('/proc')) if (/^\d+$/.test(p)) try { out.push(path.basename(fs.readlinkSync(`/proc/${p}/exe`)).toLowerCase()); } catch (_) { /* 남의 프로그램 */ }
    return Promise.resolve(out);
  }
  if (process.platform !== 'win32') return Promise.resolve([]);
  if (process.arch === 'x64') try { return Promise.resolve(snapshot()); } catch (_) { /* 아래 방법으로 */ }
  return tasklist();
}
function tasklist() {
  return new Promise((res) => {
    execFile('tasklist', ['/fo', 'csv', '/nh'], { timeout: 8000, windowsHide: true, maxBuffer: 4e6 }, (e, out) =>
      res(e ? null : [...out.matchAll(/^"([^"]+)"/gm)].map((m) => m[1].toLowerCase())));
  });
}
module.exports = { HostSensors, flattenLhm, parseHelper, parseSmi, parseValue, processes, tasklist, pointer, setPointer };

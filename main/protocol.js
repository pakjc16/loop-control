'use strict';
/*
 * Aquacomputer QUADRO USB 프로토콜 (순수 함수만, 장치 접근 없음).
 * 배치 정보 출처: OpenAqua docs/devices/SPECIFICATIONS.md (Apache-2.0), Linux aquacomputer_d5next re-docs.
 * 모든 다중 바이트 값은 big-endian. 모르는 영역은 절대 건드리지 않고 그대로 보존한다.
 */
const VID = 0x0c70;
const PID = 0xf00d;
const STATUS_LEN = 0xa5;
const SETTINGS_LEN = 0x3c1;
const COMMIT = Buffer.from([0x02, 0, 0, 0, 0x02, 0, 0, 0, 0, 0x34, 0xc6]);
const FANS = 4;
const TEMPS = 4;
const SOFTS = 16;
const POINTS = 16;
const NA = 0x7fff;

const S = { firmware: 0x0d, temps: 0x34, soft: 0x3c, volt: 0x6c, flow: 0x6e, fan: 0x70, fanStride: 13 };
const C = { flowPulses: 0x06, tempOffsets: 0x0a, limits: 0x12, limitsStride: 9, ctrl: 0x36, ctrlStride: 85,
  rgb: 0x18a, rgbOff: 0x18c, rgbEnd: 0x3bd };

function crc16(buf, from = 0, to = buf.length) {
  let crc = 0xffff;
  for (let i = from; i < to; i++) {
    crc ^= buf[i];
    for (let b = 0; b < 8; b++) crc = crc & 1 ? (crc >>> 1) ^ 0xa001 : crc >>> 1;
  }
  return (crc ^ 0xffff) & 0xffff;
}

const centi = (buf, off) => {
  const v = buf.readInt16BE(off);
  return v === NA || v === -32768 ? null : v / 100;
};
const put = (buf, off, v) => buf.writeInt16BE(Math.round(v), off);

function parseStatus(buf) {
  if (!buf || buf.length < STATUS_LEN - 1 || buf[0] !== 0x01) throw new Error('상태 데이터 형식이 다릅니다');
  const fans = [];
  for (let i = 0; i < FANS; i++) {
    const o = S.fan + i * S.fanStride;
    fans.push({
      out: buf.readUInt16BE(o) / 100, volt: buf.readUInt16BE(o + 2) / 100,
      amp: buf.readUInt16BE(o + 4) / 1000, watt: buf.readUInt16BE(o + 6) / 100, rpm: buf.readUInt16BE(o + 8)
    });
  }
  const flow = buf.readUInt16BE(S.flow);
  return {
    firmware: buf.readUInt16BE(S.firmware),
    temps: Array.from({ length: TEMPS }, (_, i) => centi(buf, S.temps + i * 2)),
    soft: Array.from({ length: SOFTS }, (_, i) => centi(buf, S.soft + i * 2)),
    volt: buf.readUInt16BE(S.volt) / 100,
    flow: flow === NA ? null : flow / 10,
    fans
  };
}

function checkSettings(buf) {
  if (!buf || buf.length < SETTINGS_LEN || buf[0] !== 0x03) throw new Error('설정 데이터 형식이 다릅니다');
  const want = buf.readUInt16BE(SETTINGS_LEN - 2);
  if (want !== crc16(buf, 1, SETTINGS_LEN - 2)) throw new Error('설정 데이터 검사값이 맞지 않습니다');
}

function seal(buf) {
  buf.writeUInt16BE(crc16(buf, 1, SETTINGS_LEN - 2), SETTINGS_LEN - 2);
  return buf;
}

/* 센서 번호 <-> 이름. softBase는 실기에서 판별한 값(4 또는 5). */
function sourceToHw(source, softBase) {
  let m = /^temp([1-4])$/.exec(source);
  if (m) return Number(m[1]) - 1;
  m = /^soft(\d+)$/.exec(source);
  if (m && m[1] >= 1 && m[1] <= SOFTS) {
    if (softBase !== 4 && softBase !== 5) throw new Error('소프트 센서 번호를 아직 확인하지 않았습니다');
    return softBase + Number(m[1]) - 1;
  }
  throw new Error('알 수 없는 센서: ' + source);
}
function hwToSource(hw, softBase) {
  if (hw >= 0 && hw < TEMPS) return 'temp' + (hw + 1);
  if (softBase !== 4 && softBase !== 5) return null; // 아직 모르면 추측하지 않는다
  const n = hw - softBase + 1;
  return n >= 1 && n <= SOFTS ? 'soft' + n : null;
}

/* 직선 위에 있는 중간점을 빼서 편집하기 쉽게 만든다 */
function simplify(points) {
  const out = [];
  for (const p of points) {
    if (out.length && out[out.length - 1][0] === p[0] && out[out.length - 1][1] === p[1]) continue;
    out.push(p);
  }
  for (let i = out.length - 2; i > 0 && out.length > 2; i--) {
    const [a, b, c] = [out[i - 1], out[i], out[i + 1]];
    if (c[0] === a[0]) continue;
    const y = a[1] + ((c[1] - a[1]) * (b[0] - a[0])) / (c[0] - a[0]);
    if (Math.abs(y - b[1]) < 0.06) out.splice(i, 1);
  }
  return out;
}
/* 모양을 바꾸지 않고 가장 긴 구간을 나눠 정확히 16점으로 만든다 */
function expand(points) {
  const pts = points.map((p) => [Number(p[0]), Number(p[1])]);
  while (pts.length < POINTS) {
    let k = 0;
    for (let i = 1; i < pts.length - 1; i++) if (pts[i + 1][0] - pts[i][0] > pts[k + 1][0] - pts[k][0]) k = i;
    pts.splice(k + 1, 0, [(pts[k][0] + pts[k + 1][0]) / 2, (pts[k][1] + pts[k + 1][1]) / 2]);
  }
  return pts;
}
function interp(points, t) {
  if (t <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]];
    if (t <= b[0]) return b[0] === a[0] ? b[1] : a[1] + ((b[1] - a[1]) * (t - a[0])) / (b[0] - a[0]);
  }
  return points[points.length - 1][1];
}

function parseSettings(buf, softBase) {
  checkSettings(buf);
  const fans = [];
  for (let i = 0; i < FANS; i++) {
    const l = C.limits + i * C.limitsStride;
    const c = C.ctrl + i * C.ctrlStride;
    const raw = buf[c];
    const pts = Array.from({ length: POINTS }, (_, k) => [buf.readInt16BE(c + 0x15 + k * 2) / 100, buf.readInt16BE(c + 0x35 + k * 2) / 100]);
    const hw = buf.readInt16BE(c + 3);
    fans.push({
      mode: raw === 0 ? 'fixed' : raw === 1 ? 'target' : raw === 2 ? 'curve' : raw >= 3 && raw <= 6 ? 'follow' : 'other',
      follow: raw >= 3 && raw <= 6 ? raw - 3 : i === 0 ? 1 : 0,
      power: buf.readInt16BE(c + 1) / 100,
      hw, source: hwToSource(hw, softBase),
      pid: {
        set: buf.readInt16BE(c + 5) / 100, p: buf.readInt16BE(c + 7), i: buf.readInt16BE(c + 9), d: buf.readInt16BE(c + 11),
        dtn: buf.readInt16BE(c + 13), hyst: buf.readInt16BE(c + 15) / 100
      },
      points: simplify(pts),
      limits: {
        holdMin: !!(buf[l] & 1), boost: !!(buf[l] & 2), min: buf.readUInt16BE(l + 1) / 100,
        max: buf.readUInt16BE(l + 3) / 100, fallback: buf.readUInt16BE(l + 5) / 100
      }
    });
  }
  return {
    fans,
    flowPulses: buf.readUInt16BE(C.flowPulses),
    offsets: Array.from({ length: TEMPS }, (_, i) => buf.readInt16BE(C.tempOffsets + i * 2) / 100),
    light: { brightness: buf[C.rgb], off: buf[C.rgbOff] !== 0 }
  };
}

const pct = (v, name) => {
  if (typeof v !== 'number' || !(v >= 0 && v <= 100)) throw new Error(name + '은(는) 0~100% 사이여야 합니다');
  return v * 100;
};

function validateFan(f, index) {
  if (!['fixed', 'target', 'curve', 'follow'].includes(f.mode)) throw new Error('지원하지 않는 제어 방식입니다');
  if (f.mode === 'follow' && !(Number.isInteger(f.follow) && f.follow >= 0 && f.follow < FANS && f.follow !== index)) throw new Error('따라갈 팬을 다시 골라주세요');
  pct(f.power, '고정 출력');
  if (!Array.isArray(f.points) || f.points.length < 2 || f.points.length > POINTS) throw new Error('곡선 점은 2~16개여야 합니다');
  f.points.forEach((p, k) => {
    if (typeof p[0] !== 'number' || !(p[0] >= 0 && p[0] <= 120)) throw new Error('곡선 온도는 0~120°C 사이여야 합니다');
    pct(p[1], '곡선 출력');
    if (k && p[0] <= f.points[k - 1][0]) throw new Error('곡선 온도는 왼쪽에서 오른쪽으로 커져야 합니다');
  });
  if (!(f.pid.set >= 0 && f.pid.set <= 100)) throw new Error('목표 온도는 0~100°C 사이여야 합니다');
  for (const k of ['p', 'i', 'd']) if (!(Number.isInteger(f.pid[k]) && f.pid[k] >= 0 && f.pid[k] <= 32767)) throw new Error('PID 값이 범위를 벗어났습니다');
  const L = f.limits;
  pct(L.min, '최소 출력'); pct(L.max, '최대 출력'); pct(L.fallback, '폴백 출력');
  if (L.min > L.max) throw new Error('최소 출력이 최대 출력보다 큽니다');
}

function applyFan(buf, i, f, softBase) {
  validateFan(f, i);
  const l = C.limits + i * C.limitsStride;
  const c = C.ctrl + i * C.ctrlStride;
  buf[l] = (buf[l] & ~3) | (f.limits.holdMin ? 1 : 0) | (f.limits.boost ? 2 : 0);
  put(buf, l + 1, f.limits.min * 100);
  put(buf, l + 3, f.limits.max * 100);
  put(buf, l + 5, f.limits.fallback * 100);
  buf[c] = { fixed: 0, target: 1, curve: 2, follow: 3 + f.follow }[f.mode];
  put(buf, c + 1, f.power * 100);
  // source가 null이면(번호 확인 전) 장치에 있던 센서를 그대로 둔다
  if ((f.mode === 'curve' || f.mode === 'target') && f.source != null) put(buf, c + 3, sourceToHw(f.source, softBase));
  put(buf, c + 5, f.pid.set * 100);
  put(buf, c + 7, f.pid.p); put(buf, c + 9, f.pid.i); put(buf, c + 11, f.pid.d);
  const old = Array.from({ length: POINTS }, (_, k) => [buf.readInt16BE(c + 0x15 + k * 2) / 100, buf.readInt16BE(c + 0x35 + k * 2) / 100]);
  if (JSON.stringify(simplify(old)) !== JSON.stringify(f.points)) {
    const pts = expand(f.points);
    pts.forEach((p, k) => { put(buf, c + 0x15 + k * 2, p[0] * 100); put(buf, c + 0x35 + k * 2, p[1] * 100); });
    if (buf.readInt16BE(c + 0x13) > pts[0][0] * 100) put(buf, c + 0x13, pts[0][0] * 100);
  }
}

/* patch: { fans: {0: fan}, flowPulses, offsets, light: {brightness, off}, lightBlock: Buffer } */
function applySettings(base, patch, softBase) {
  checkSettings(base);
  const buf = Buffer.from(base.subarray(0, SETTINGS_LEN));
  for (const [i, f] of Object.entries(patch.fans || {})) applyFan(buf, Number(i), f, softBase);
  if (patch.flowPulses != null) {
    if (!(patch.flowPulses >= 10 && patch.flowPulses <= 1000)) throw new Error('유량 보정값은 10~1000이어야 합니다');
    buf.writeUInt16BE(Math.round(patch.flowPulses), C.flowPulses);
  }
  if (patch.offsets) patch.offsets.forEach((v, i) => {
    if (!(v >= -15 && v <= 15)) throw new Error('온도 보정은 ±15°C까지입니다');
    put(buf, C.tempOffsets + i * 2, v * 100);
  });
  if (patch.lightBlock) {
    if (patch.lightBlock.length !== C.rgbEnd - C.rgb) throw new Error('조명 프리셋 크기가 다릅니다');
    patch.lightBlock.copy(buf, C.rgb);
  }
  if (patch.light) {
    pct(patch.light.brightness, '밝기');
    buf[C.rgb] = Math.round(patch.light.brightness);
    buf[C.rgbOff] = patch.light.off ? 1 : 0;
  }
  return seal(buf);
}
const lightBlock = (buf) => { checkSettings(buf); return Buffer.from(buf.subarray(C.rgb, C.rgbEnd)); };

/* values: 길이 16 배열, null = 신호 없음(팬은 폴백으로 간다) */
function buildSoft(values) {
  const buf = Buffer.alloc(67);
  buf[0] = 0x04;
  for (let i = 0; i < SOFTS; i++) {
    const v = values[i];
    const ok = typeof v === 'number' && Number.isFinite(v);
    buf.writeInt16BE(ok ? Math.round(Math.max(-50, Math.min(150, v)) * 100) : NA, 1 + i * 2);
    buf[0x21 + i] = ok ? 3 : 0;
    buf[0x31 + i] = 0x64;
  }
  buf.writeUInt16BE(crc16(buf, 1, 65), 65);
  return buf;
}

module.exports = { VID, PID, STATUS_LEN, SETTINGS_LEN, COMMIT, FANS, TEMPS, SOFTS, POINTS, NA, S, C, crc16, parseStatus, checkSettings, seal,
  parseSettings, applySettings, validateFan, sourceToHw, hwToSource, simplify, expand, interp, buildSoft, lightBlock };

import { html, useState, useEffect, useRef } from './vendor/preact.js';
export const call = (n, a) => window.loop.call(n, a);
export const clone = (x) => JSON.parse(JSON.stringify(x));
export const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export const uid = () => Array.from(crypto.getRandomValues(new Uint8Array(5)), (b) => b.toString(16).padStart(2, '0')).join('');
const DIGITS = { RPM: 0, MHz: 0, '%': 0, 'L/h': 0, W: 1, V: 3, A: 2, x: 2, GB: 1, MB: 0, 'MB/s': 2, s: 0 };
export const num = (v, unit) => (v == null || !Number.isFinite(v) ? '–' : v.toFixed(DIGITS[unit] ?? 1));
export const fmt = (r) => (r == null ? '–' : r.unit === 'W' && r.value >= 20 ? r.value.toFixed(0) : num(r.value, r.unit));

const face = (k) => getComputedStyle(document.documentElement).getPropertyValue(k) || 'sans-serif';

/* 고른 글꼴을 화면에 적용한다. 앱과 위젯이 같이 쓴다. 폭이 아주 넓은 글꼴은 글자가 칸을 넘지 않게 자동으로 줄인다 */
let loaded = '';
export async function applyFont(cfg) {
  const d = document.documentElement.style, own = !['wide', 'plain'].includes(cfg.titleFont), file = cfg.titleFont === 'file' && cfg.fontFile;
  const name = file ? 'LoopUser' + cfg.fontFile.at : cfg.titleFont === 'retro' ? 'Retrosans' : cfg.titleFont, all = cfg.fontAll && own;
  d.setProperty('--title', own ? `"${name}", Pretendard` : cfg.titleFont === 'wide' ? 'LoopWide, Pretendard' : 'Pretendard');
  d.setProperty('--bignum', own ? `"${name}", LoopNum, Pretendard` : cfg.titleFont === 'wide' ? 'LoopNum, Pretendard' : 'Chakra, Pretendard');
  d.setProperty('--body', all ? `"${name}", Pretendard, sans-serif` : 'Pretendard, sans-serif');
  d.setProperty('--numf', all ? `"${name}", Chakra, Pretendard, sans-serif` : 'Chakra, Pretendard, sans-serif');
  Object.assign(document.documentElement.dataset, { font: own ? 'own' : cfg.titleFont, all: all ? 'on' : 'off' });
  if (!file || loaded === name) return;
  loaded = name;
  const bytes = await call('fontData'), probe = await new FontFace(name + 'Probe', bytes).load();
  document.fonts.add(probe);
  const g = document.createElement('canvas').getContext('2d'); g.font = `100px "${name}Probe"`;
  const wide = Math.max(g.measureText('가나다라마').width / 5 / WIDTH[0], g.measureText('0123456789').width / 10 / WIDTH[1]) / 100;
  document.fonts.delete(probe);
  document.fonts.add(await new FontFace(name, bytes, { weight: '100 900', sizeAdjust: Math.round(Math.min(1, 1 / wide) * 100) + '%' }).load());
  document.fonts.dispatchEvent(new Event('loadingdone')); // 글자 폭이 바뀌었으니 키 이름을 다시 맞춘다
}
const WIDTH = [1.35, 1.1]; // 한글과 숫자 한 글자의 최대 폭 (글자 크기 = 1)

/* 최근 2분 값. 1초마다 들어오는 신호를 화면 쪽에서 바로 쌓는다 */
export const live = { data: {}, at: 0 };
export async function seed() { try { live.data = await call('recent'); live.at = Date.now(); } catch (_) { /* 다음에 다시 */ } }
export function feed(R) {
  const now = Date.now();
  if (now - live.at > 4000) { seed(); live.at = now; return; }
  live.at = now;
  for (const id of new Set([...Object.keys(live.data), ...Object.keys(R)])) {
    const a = live.data[id] || (live.data[id] = []);
    a.push(R[id] ? R[id].value : null);
    if (a.length > 120) a.shift();
  }
}
/* 최근 값 선. 변화가 아주 작을 때 잡음을 크게 부풀리지 않도록 최소 폭(floor)을 둔다 */
export function spark(id, w, h, n = 60, floor = 1, range) {
  const a = (live.data[id] || []).slice(-n), v = a.filter((x) => x != null);
  if (v.length < 2) return null;
  let lo = range ? range[0] : Math.min(...v), hi = range ? range[1] : Math.max(...v);
  if (!range && hi - lo < floor) { const m = (hi + lo) / 2; lo = m - floor / 2; hi = m + floor / 2; }
  const X = (i) => w - ((a.length - 1 - i) / (n - 1)) * w, Y = (x) => 2 + (1 - (x - lo) / (hi - lo)) * (h - 4);
  let d = '', pen = false, first = null, last = null;
  a.forEach((x, i) => { if (x == null) { pen = false; return; } d += (pen ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(x).toFixed(1); pen = true; first = first ?? X(i); last = [X(i), Y(x)]; });
  return { d, first, last };
}
spark.raw = (id) => live.data[id] || [];
const FLOOR = { '°C': 2, RPM: 60, '%': 8, W: 6, V: 0.05, MHz: 200, A: 0.5, 'L/h': 8, 'MB/s': 0.5 };
export function Spark({ id, unit, w = 300, h = 26 }) {
  const s = spark(id, w, h, 60, FLOOR[unit] || 1);
  return html`<svg width="100%" height=${h} viewBox=${`0 0 ${w} ${h}`} preserveAspectRatio="none" style="display:block" aria-hidden="true">${s && html`<path vector-effect="non-scaling-stroke" d=${s.d} fill="none" stroke="var(--accent)" stroke-width="1.5" stroke-linejoin="round"/>`}</svg>`;
}

/* 속도가 바뀌어도 튀지 않게 각도를 직접 누적한다 */
function useSpin(rpm) {
  const ref = useRef(), st = useRef({ a: 0, v: 0 });
  st.current.want = rpm;
  useEffect(() => {
    const calm = matchMedia('(prefers-reduced-motion: reduce)');
    let raf, last = performance.now();
    const step = (t) => {
      const s = st.current, dt = Math.min(0.1, (t - last) / 1000); last = t;
      s.v += ((s.want > 30 ? s.want : 0) - s.v) * Math.min(1, dt * 2.5);
      if (!calm.matches) s.a = (s.a + s.v * dt * 0.33) % 360;
      if (ref.current) ref.current.setAttribute('transform', `rotate(${s.a.toFixed(1)} 100 100)`);
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, []);
  return ref;
}
const range7 = [0, 1, 2, 3, 4, 5, 6, 7, 8];
const FAN_BLADE = 'M92 76C82 60 84 40 104 25C113 21 124 23 131 28C117 38 112 55 113 78C107 73 98 72 92 76Z';
/* 바깥 고리 = 지금 출력, 가운데 = RPM */
export function FanIcon({ rpm = 0, out = 0, size = 124, kind = 'fan', color, label = false }) {
  const g = useSpin(kind === 'pump' && rpm < 30 && out > 5 ? 0 : rpm), c = color || 'var(--accent)', on = rpm > 30, L = 2 * Math.PI * 95;
  return html`<svg class="rotor" viewBox="0 0 200 200" width=${size} height=${size} aria-hidden="true">
    <circle cx="100" cy="100" r="86" fill="var(--s1)"/>
    ${kind === 'rad' && html`<g stroke="#39433c" stroke-width="3">${range7.map((k) => { const x = -72 + k * 18, y = Math.sqrt(84 * 84 - x * x); return html`<path d=${`M${100 + x} ${100 - y}V${100 + y}`}/>`; })}</g>`}
    <circle cx="100" cy="100" r="95" fill="none" stroke="var(--s3)" stroke-width="5"/>
    <circle class="arc" cx="100" cy="100" r="95" fill="none" stroke=${c} stroke-width="5" stroke-dasharray=${`${(L * Math.min(100, out)) / 100} ${L}`} transform="rotate(-90 100 100)"/>
    <g ref=${g}>${kind === 'pump' ? [0, 1, 2, 3, 4, 5].map((k) => html`<path d="M100 62Q130 50 124 22" fill="none" stroke=${on ? '#69736c' : '#3e4540'} stroke-width="11" stroke-linecap="round" transform=${`rotate(${k * 60} 100 100)`}/>`)
      : range7.map((k) => html`<path d=${FAN_BLADE} fill=${on ? (k ? '#59635d' : '#7b8780') : '#3e4540'} transform=${`rotate(${k * 40} 100 100)`}/>`)}</g>
    <circle cx="100" cy="100" r=${label ? 45 : 30} fill="var(--bg)" stroke="var(--line)" stroke-width="2"/>
    ${label ? html`<text x="100" y="108" text-anchor="middle" fill="#fff" style="font-family:var(--bignum)" font-size=${rpm > 999 ? 22 : 26} class="rpm" letter-spacing="-0.8">${on ? rpm : '–'}</text><text x="100" y="125" text-anchor="middle" fill="var(--dim)" style="font-family:var(--numf)" font-weight="500" font-size="13">RPM</text>` : html`<circle cx="100" cy="100" r="9" fill=${on ? c : '#555b66'}/>`}</svg>`;
}

/* 검색과 현재 값이 보이는 고르기 창. groups: [{name, items: [{id, name, right}]}] */
export function Picker({ label, value, groups, onPick, placeholder = '고르기', empty, width }) {
  const [at, setAt] = useState(null), [q, setQ] = useState(''), btn = useRef(), box = useRef();
  const open = () => { const r = btn.current.getBoundingClientRect(), up = innerHeight - r.bottom < 340 && r.top > innerHeight - r.bottom; setQ(''); setAt({ left: Math.min(r.left, innerWidth - 392), width: Math.max(380, r.width), ...(up ? { bottom: innerHeight - r.top + 6, max: r.top - 80 } : { top: r.bottom + 6, max: innerHeight - r.bottom - 30 }) }); };
  useEffect(() => {
    if (!at) return undefined;
    const out = (e) => { if (!box.current.contains(e.target) && !btn.current.contains(e.target)) setAt(null); };
    const key = (e) => { if (e.key === 'Escape') { setAt(null); btn.current.focus(); } if (/^Arrow(Up|Down)$/.test(e.key)) { e.preventDefault(); const l = [...box.current.querySelectorAll('[data-id]')], i = l.indexOf(document.activeElement); (l[i + (e.key === 'ArrowDown' ? 1 : -1)] || l[0] || btn.current).focus(); } };
    document.addEventListener('pointerdown', out); document.addEventListener('keydown', key);
    box.current.querySelector('input').focus();
    return () => { document.removeEventListener('pointerdown', out); document.removeEventListener('keydown', key); };
  }, [!!at]);
  const all = groups.flatMap((g) => g.items), cur = all.find((x) => x.id === value), w = q.trim().toLowerCase();
  const shown = groups.map((g) => ({ ...g, items: g.items.filter((x) => !w || (x.name + ' ' + g.name).toLowerCase().includes(w)) })).filter((g) => g.items.length);
  return html`<button type="button" class="picker" ref=${btn} aria-label=${label} aria-haspopup="listbox" aria-expanded=${!!at} data-value=${value || ''} style=${width ? `width:${width}` : ''} onClick=${() => (at ? setAt(null) : open())}><span class="grow">${cur ? cur.name : value && empty ? empty : placeholder}</span>${cur && cur.right && html`<span class="num">${cur.right}</span>`}<svg width="12" height="8" aria-hidden="true"><path d="M1 1L6 6L11 1" fill="none" stroke="currentColor" stroke-width="2"/></svg></button>
    ${at && html`<div class="pop" ref=${box} style=${`left:${at.left}px;width:${at.width}px;max-height:${Math.min(460, at.max)}px;${at.top != null ? `top:${at.top}px` : `bottom:${at.bottom}px`}`}><input type="text" aria-label="찾기" placeholder="찾기" value=${q} onInput=${(e) => setQ(e.target.value)}/>
      <div class="poplist" role="listbox">${shown.map((g) => html`<div class="popg" key=${g.name}>${g.name}</div>${g.items.map((x) => html`<button type="button" role="option" key=${x.id} data-id=${x.id} aria-selected=${x.id === value} onClick=${() => { setAt(null); onPick(x.id); }}><span class="grow">${x.name}</span><span class="num">${x.right || ''}</span></button>`)}`)}${!shown.length && html`<p class="dim" style="padding:12px">맞는 항목이 없습니다.</p>`}</div></div>`}`;
}

/* 숫자 입력: 다 적고 나갈 때 한 번만 반영해 "4"를 지우는 도중 0으로 튀지 않게 한다 */
export function Num({ value, onSet, min = 0, max = 100, step = 1, width = 84, label }) {
  const [t, setT] = useState(null);
  const done = () => { if (t === null) return; const n = Number(t); setT(null); if (t !== '' && Number.isFinite(n)) onSet(Math.min(max, Math.max(min, n))); };
  return html`<input type="number" aria-label=${label} min=${min} max=${max} step=${step} style=${`width:${width}px`} value=${t ?? value}
    onInput=${(e) => setT(e.target.value)} onBlur=${done} onKeyDown=${(e) => e.key === 'Enter' && done()}/>`;
}
export function Text({ value, onSet, width = 180, label, placeholder, cls }) {
  const [t, setT] = useState(null);
  const done = () => { if (t !== null && t.trim() !== value) onSet(t.trim()); setT(null); };
  return html`<input type="text" class=${cls} aria-label=${label} placeholder=${placeholder} style=${`width:${typeof width === 'number' ? width + 'px' : width}`} value=${t ?? value} onInput=${(e) => setT(e.target.value)} onBlur=${done} onKeyDown=${(e) => e.key === 'Enter' && e.target.blur()}/>`;
}
export const Seg = ({ items, value, onPick, label }) => html`<div class="seg" role="group" aria-label=${label}>${items.map(([v, t]) => html`<button aria-pressed=${value === v} onClick=${() => onPick(v)}>${t}</button>`)}</div>`;
export const Slide = ({ label, note, value, unit = '%', min = 0, max = 100, step = 1, onSet }) => html`<label class="f"><span class="row">${label}<span class="num end" style="font-size:22px">${value}${unit}</span></span>
  <input type="range" style=${`--p:${((value - min) / (max - min || 1)) * 100}%`} min=${min} max=${max} step=${step} value=${value} onInput=${(e) => onSet(Number(e.target.value))}/>${note && html`<span class="sm dim">${note}</span>`}</label>`;
export const Check = ({ label, note, value, onSet, disabled }) => html`<label class="check"><span>${label}${note && html`<span class="sm dim">${note}</span>`}</span><input type="checkbox" checked=${value} disabled=${disabled} onChange=${(e) => onSet(e.target.checked)}/></label>`;

const LIMITS = /warning|critical|limit|resolution|distance|tjmax/i;
const rank = (g) => (g === 'QUADRO' ? 0 : /cpu|ryzen|epyc|intel|amd|core/i.test(g) && !/radeon/i.test(g) ? 1 : /nvidia|geforce|radeon|arc/i.test(g) ? 2 : 3);
export function sensorGroups(R, ok = () => true) {
  const g = {};
  for (const [id, r] of Object.entries(R)) if (ok(id, r)) (g[r.group || 'PC'] = g[r.group || 'PC'] || []).push({ id, name: r.name + (r.kind === 'Load' ? ' 사용률' : r.kind === 'Clock' ? ' 클럭' : ''), right: `${fmt(r)} ${r.unit}` });
  return Object.entries(g).sort((a, b) => rank(a[0]) - rank(b[0])).map(([name, items]) => ({ name, items }));
}
export const isLimit = (r) => LIMITS.test(r.orig || r.name);
export const SensorPick = ({ readings, value, onPick, label = '센서', placeholder = '센서 고르기', width }) => html`<${Picker} label=${label} value=${value} placeholder=${placeholder} empty="신호 없는 센서" width=${width} groups=${sensorGroups(readings)} onPick=${onPick}/>`;

export const COLORS = ['#3dff6e', '#5ab8ff', '#f4d35e', '#c39bff', '#f4f6f8', '#ff7a2b', '#8a94a6', '#ff9ec0'];
export function drawChart(cv, rows, count, { axis = true, accent } = {}) {
  const r = cv.getBoundingClientRect(), dpr = devicePixelRatio || 1;
  if (!r.width) return;
  cv.width = r.width * dpr; cv.height = r.height * dpr;
  const g = cv.getContext('2d'); g.scale(dpr, dpr);
  const L = axis ? 44 : 2, B = axis ? 24 : 2, T = 8, W = r.width - L - 6, H = r.height - T - B;
  const vals = rows.flatMap((x) => x.slice(1)).filter((v) => v != null);
  if (rows.length < 2 || !vals.length) { g.fillStyle = '#a4a9b2'; g.font = '14px ' + face('--body'); g.fillText('데이터를 모으는 중', L + 8, T + 24); return; }
  let lo = Math.min(...vals), hi = Math.max(...vals);
  const pad = Math.max((hi - lo) * 0.12, 1); lo -= pad; hi += pad;
  const t0 = rows[0][0], t1 = rows[rows.length - 1][0];
  const X = (t) => L + ((t - t0) / (t1 - t0 || 1)) * W, Y = (v) => T + H - ((v - lo) / (hi - lo)) * H;
  if (axis) {
    g.font = '500 12px ' + face('--numf'); g.fillStyle = '#a4a9b2'; g.strokeStyle = '#2a2d33'; g.textBaseline = 'middle';
    for (let i = 0; i <= 4; i++) { const v = lo + ((hi - lo) * i) / 4, y = Y(v); g.beginPath(); g.moveTo(L, y); g.lineTo(L + W, y); g.stroke(); g.textAlign = 'right'; g.fillText(hi - lo > 20 ? v.toFixed(0) : v.toFixed(1), L - 8, y); }
    g.textAlign = 'center';
    for (let i = 0; i <= 4; i++) { const t = t0 + ((t1 - t0) * i) / 4, s = new Date(t).toLocaleTimeString('ko-KR', { hour12: false, hour: '2-digit', minute: '2-digit', second: t1 - t0 < 6e5 ? '2-digit' : undefined }), m = g.measureText(s).width / 2 + 2; g.fillText(s, Math.min(L + W + 4 - m, Math.max(L + m, X(t))), T + H + 14); }
  }
  for (let k = 0; k < count; k++) {
    g.strokeStyle = k === 0 && accent ? accent : COLORS[k % COLORS.length]; g.lineWidth = 2; g.lineJoin = 'round'; g.beginPath();
    let pen = false;
    for (const row of rows) { const v = row[k + 1]; if (v == null) { pen = false; continue; } pen ? g.lineTo(X(row[0]), Y(v)) : g.moveTo(X(row[0]), Y(v)); pen = true; }
    g.stroke();
  }
}
export function Chart({ ids, minutes, axis, accent, className = 'chart' }) {
  const ref = useRef();
  useEffect(() => {
    let on = true;
    const go = async () => { if (!ids.length) return; try { const rows = await call('series', { ids, minutes }); if (on && ref.current) drawChart(ref.current, rows, ids.length, { axis, accent }); } catch (_) { /* 다음 주기에 다시 */ } };
    go();
    const t = setInterval(go, minutes > 60 ? 10000 : 1000);
    return () => { on = false; clearInterval(t); };
  }, [ids.join('|'), minutes, accent]);
  return html`<canvas class=${className} ref=${ref} role="img" aria-label="센서 그래프"></canvas>`;
}

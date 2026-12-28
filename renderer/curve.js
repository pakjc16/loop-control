import { html, useState, useRef, useEffect } from './vendor/preact.js';
import { Num } from './ui.js';
const L = 46, R = 14, T = 18, B = 34;
export const interp = (p, t) => {
  if (t <= p[0][0]) return p[0][1];
  for (let i = 1; i < p.length; i++) if (t <= p[i][0]) return p[i - 1][1] + ((p[i][1] - p[i - 1][1]) * (t - p[i - 1][0])) / (p[i][0] - p[i - 1][0]);
  return p[p.length - 1][1];
};
const SHAPES = { '저소음': [20, 22, 28, 45, 100], '균형': [25, 35, 52, 75, 100], '성능': [45, 60, 78, 95, 100] };
const round = (v) => Math.round(v * 2) / 2;

export function CurveEditor({ fan, now, onPoints }) {
  const area = useRef(), [[W, H], setBox] = useState([760, 380]);
  useEffect(() => { const o = new ResizeObserver(([e]) => setBox([Math.max(320, Math.round(e.contentRect.width)), Math.max(220, Math.round(e.contentRect.height))])); o.observe(area.current); return () => o.disconnect(); }, []);
  const pts = fan.points, soft = /^soft/.test(fan.source || '');
  const lo = Math.min(soft ? 25 : 18, Math.floor(pts[0][0] - 3)), hi = Math.max(soft ? 95 : 52, Math.ceil(pts[pts.length - 1][0] + 3));
  const X = (t) => L + ((t - lo) / (hi - lo)) * (W - L - R), Y = (p) => T + (1 - p / 100) * (H - T - B);
  const [sel, setSel] = useState(0), drag = useRef(null), svg = useRef();
  const pick = Math.min(sel, pts.length - 1);
  const at = (e) => { const b = svg.current.getBoundingClientRect(); return [lo + ((((e.clientX - b.left) / b.width) * W - L) / (W - L - R)) * (hi - lo), (1 - (((e.clientY - b.top) / b.height) * H - T) / (H - T - B)) * 100]; };
  const move = (k, t, p) => {
    const a = k ? pts[k - 1][0] + 0.5 : 0, b = k < pts.length - 1 ? pts[k + 1][0] - 0.5 : 120;
    onPoints(pts.map((q, i) => (i === k ? [Math.min(b, Math.max(a, round(t))), Math.min(100, Math.max(0, Math.round(p)))] : q)));
  };
  const add = (t) => {
    t = round(t);
    if (pts.length >= 16 || t < 0 || t > 120 || pts.some((q) => Math.abs(q[0] - t) < 0.5)) return;
    const next = [...pts, [t, Math.round(interp(pts, t))]].sort((a, b) => a[0] - b[0]);
    onPoints(next); setSel(next.findIndex((q) => q[0] === t));
  };
  const addMid = () => { let k = 0; for (let i = 1; i < pts.length - 1; i++) if (pts[i + 1][0] - pts[i][0] > pts[k + 1][0] - pts[k][0]) k = i; add((pts[k][0] + pts[k + 1][0]) / 2); };
  const del = (k) => { if (pts.length > 2) { onPoints(pts.filter((_, i) => i !== k)); setSel(Math.max(0, k - 1)); } };
  const key = (e, k) => {
    const d = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-0.5, 0], ArrowRight: [0.5, 0] }[e.key];
    if (d) { e.preventDefault(); const m = e.shiftKey ? 5 : 1; move(k, pts[k][0] + d[0] * m, pts[k][1] + d[1] * m); }
    if (e.key === 'Delete') del(k);
  };
  const path = (f) => `M${L} ${Y(f(pts[0][1]))}` + pts.map((p) => `L${X(p[0])} ${Y(f(p[1]))}`).join('') + `L${W - R} ${Y(f(pts[pts.length - 1][1]))}`;
  const { min, max } = fan.limits, scaled = (p) => min + (p / 100) * (max - min), limited = min > 0 || max < 100;
  const line = path((p) => p), ticks = [];
  for (let t = Math.ceil(lo / 5) * 5; t <= hi; t += hi - lo > 50 ? (W > 900 ? 5 : 10) : 5) ticks.push(t);
  return html`<div class="col curvebox">
    <div class="curvearea" ref=${area}><svg class="curve" ref=${svg} width=${W} height=${H} viewBox=${`0 0 ${W} ${H}`} role="group" aria-label="온도별 팬 출력 곡선"
      onDblClick=${(e) => add(at(e)[0])}
      onPointerMove=${(e) => { if (drag.current != null) { const [t, p] = at(e); move(drag.current, t, p); } }}
      onPointerUp=${() => { drag.current = null; }} onPointerCancel=${() => { drag.current = null; }}>
      ${[0, 25, 50, 75, 100].map((p) => html`<path d=${`M${L} ${Y(p)}H${W - R}`} stroke="#2a2d33"/><text x=${L - 8} y=${Y(p) + 4} text-anchor="end">${p}</text>`)}
      ${ticks.map((t) => html`<path d=${`M${X(t)} ${T}V${H - B}`} stroke="#1f2226"/><text x=${X(t)} y=${H - 10} text-anchor="middle">${t}°</text>`)}
      <path d=${line + `V${Y(0)}H${L}Z`} fill="var(--accent)" fill-opacity="0.13"/>
      ${limited && html`<path d=${path(scaled)} fill="none" stroke="#eceef1" stroke-width="1.5" stroke-dasharray="5 5" opacity="0.6"/>`}
      <path d=${line} fill="none" stroke="var(--accent)" stroke-width="3" stroke-linejoin="round"/>
      ${now != null && now >= lo && now <= hi && html`<path d=${`M${X(now)} ${T}V${H - B}`} stroke="#eceef1" stroke-dasharray="3 5"/><circle cx=${X(now)} cy=${Y(limited ? scaled(interp(pts, now)) : interp(pts, now))} r="5" fill="#eceef1"/>
        <text x=${Math.min(W - 60, Math.max(L + 40, X(now)))} y=${T - 5} text-anchor="middle" style="fill:#eceef1">지금 ${now.toFixed(1)}°</text>`}
      ${pts.map((p, k) => html`<circle class="pt" key=${k} tabindex="0" role="slider" aria-label=${`${p[0]}도에서 ${p[1]}퍼센트`} aria-valuenow=${p[1]} aria-valuemin="0" aria-valuemax="100"
        cx=${X(p[0])} cy=${Y(p[1])} r=${k === pick ? 10 : 8} fill=${k === pick ? 'var(--accent)' : '#15171a'} stroke="var(--accent)" stroke-width="3.5"
        onPointerDown=${(e) => { drag.current = k; setSel(k); svg.current.setPointerCapture(e.pointerId); }} onFocus=${() => setSel(k)} onKeyDown=${(e) => key(e, k)}/>`)}
    </svg></div>
    <div class="row wrap">
      <span class="dim">점 ${pick + 1}/${pts.length}</span>
      <label class="row" style="gap:6px"><${Num} label="온도" value=${pts[pick][0]} step=${0.5} max=${120} onSet=${(v) => move(pick, v, pts[pick][1])}/>°C일 때</label>
      <label class="row" style="gap:6px"><${Num} label="출력" value=${pts[pick][1]} onSet=${(v) => move(pick, pts[pick][0], v)}/>%</label>
      <button class="btn" onClick=${addMid} disabled=${pts.length >= 16}>점 추가</button>
      <button class="btn quiet" onClick=${() => del(pick)} disabled=${pts.length <= 2}>점 삭제</button>
      <span class="end row" style="gap:6px"><span class="dim sm">모양</span>
      ${Object.entries(SHAPES).map(([n, s]) => html`<button class="btn" onClick=${() => { const [a, b] = soft ? [40, 85] : [27, 45]; onPoints(s.map((p, i) => [round(a + ((b - a) * i) / 4), p])); }}>${n}</button>`)}</span>
    </div>
    <p class="sm dim">점을 끌어 옮기고, 빈 곳을 두 번 눌러 추가합니다.${limited ? ' 흰 점선은 최소·최대 출력이 적용된 실제 값입니다.' : ''}</p>
  </div>`;
}

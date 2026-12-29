import { html, render, useState, useEffect } from './vendor/preact.js';
import { applyFont, call, fmt, FanIcon, Chart, COLORS } from './ui.js';
const wid = new URLSearchParams(location.search).get('id');
const RANGE = { '°C': [20, 95], '%': [0, 100], RPM: [0, 3000], W: [0, 600], 'L/h': [0, 250], V: [11, 13] };
function Widget() {
  const [cfg, setCfg] = useState(null), [snap, setSnap] = useState(null);
  useEffect(() => { call('init').then((r) => { setCfg(r.config); setSnap(r.snap); }); window.loop.on('config', setCfg); window.loop.on('tick', setSnap); }, []);
  useEffect(() => { if (cfg) applyFont(cfg).catch(() => {}); }, [cfg && cfg.titleFont, cfg && cfg.fontAll, cfg && cfg.fontFile && cfg.fontFile.at]);
  if (!cfg || !snap) return null;
  const w = cfg.widgets.find((x) => x.id === wid);
  if (!w) return null;
  document.documentElement.style.setProperty('--accent', cfg.accent);
  document.documentElement.dataset.glow = cfg.glow ? 'on' : 'off';
  const R = snap.readings, a = R[w.sensors[0]];
  let body;
  if (w.type === 'number') body = html`<div class="t">${a ? a.name : '신호 없음'}</div><div class="num" style="font-size:min(30vw,54vh);line-height:1.1;margin-top:auto">${fmt(a)}<span style="font-size:.4em;color:#c9ced6"> ${a ? a.unit : ''}</span></div>`;
  else if (w.type === 'gauge') {
    const [lo, hi] = RANGE[a && a.unit] || [0, 100], k = a ? Math.min(1, Math.max(0, (a.value - lo) / (hi - lo))) : 0, len = 2 * Math.PI * 80 * 0.75;
    body = html`<div class="t" style="text-align:center">${a ? a.name : '신호 없음'}</div><svg viewBox="0 0 200 176"><g fill="none" stroke-width="13" transform="rotate(135 100 96)"><circle cx="100" cy="96" r="80" stroke="#33373e" stroke-dasharray=${`${len} 999`}/><circle cx="100" cy="96" r="80" stroke="var(--accent)" stroke-dasharray=${`${len * k} 999`}/></g>
      <text x="100" y="110" text-anchor="middle" fill="#fff" style="font-family:var(--numf)" font-weight="600" font-size="46">${fmt(a)}</text><text x="100" y="136" text-anchor="middle" fill="#c9ced6" style="font-family:var(--numf)" font-size="17">${a ? a.unit : ''}</text></svg>`;
  } else if (w.type === 'graph') body = html`<div class="row" style="gap:14px;flex-wrap:wrap">${w.sensors.map((id, i) => html`<span class="t"><span style=${`color:${i ? COLORS[i] : cfg.accent}`}>● </span>${R[id] ? R[id].name : '신호 없음'} <b class="num">${fmt(R[id])}</b></span>`)}</div><${Chart} className="" ids=${w.sensors} minutes=${10} axis=${false} accent=${cfg.accent}/>`;
  else if (w.type === 'fan') {
    const i = Number((/^fan(\d)/.exec(w.sensors[0]) || [])[1] || 1), f = snap.status && snap.status.fans[i - 1];
    body = html`<div class="t" style="text-align:center">${cfg.fanNames[i - 1]}</div><div style="flex:1;min-height:0;display:grid;place-items:center"><${FanIcon} rpm=${f ? f.rpm : 0} out=${f ? f.out : 0} kind=${cfg.fanKinds[i - 1]} color=${cfg.fanColors[i - 1]} size="min(60vw, 52vh)"/></div><div class="num" style="text-align:center;font-size:22px">${f ? f.rpm : '–'} <span style="font-size:14px;color:#c9ced6">RPM · ${f ? Math.round(f.out) : '–'}%</span></div>`;
  } else body = html`<div class="col" style="gap:7px;margin:auto 0">${w.sensors.map((id) => html`<div class="row"><span class="t grow">${R[id] ? R[id].name : '신호 없음'}</span><span class="num" style="font-size:19px">${fmt(R[id])}<span style="font-size:13px;color:#c9ced6"> ${R[id] ? R[id].unit : ''}</span></span></div>`)}</div>`;
  return html`<div class="widget" style=${`background:rgb(13 14 16 / ${w.opacity})`} onContextMenu=${() => call('widgetMenu')}>${body}<button class="more" aria-label="위젯 메뉴" onClick=${() => call('widgetMenu')}>⋯</button></div>`;
}
render(html`<${Widget}/>`, document.getElementById('app'));

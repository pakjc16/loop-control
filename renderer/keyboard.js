/* 독거미 M75 키보드 화면: 키 배열, 조명, 앱 연동, 매크로 */
import { html, useState, useEffect, useRef } from './vendor/preact.js';
import { clone, uid, Seg, Slide, Check, Text, Num, SensorPick, fmt } from './ui.js';

/* 자리: [행, 열, x, y, 너비]. 줄 번호는 펌웨어의 행·열 */
const POS = [];
const line = (r, y, x, cols, w = {}) => cols.forEach((c) => { POS.push({ r, c, x, y, w: w[c] || 1 }); x += w[c] || 1; });
const seq = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
line(0, 0, 0, [0]); line(0, 0, 2, seq(2, 5)); line(0, 0, 6.5, seq(6, 9)); line(0, 0, 11, seq(10, 13)); line(0, 0, 15.15, [14]);
line(1, 1.25, 0, seq(0, 13), { 13: 2 }); line(1, 1.25, 15.15, [14]);
line(2, 2.25, 0, seq(0, 13), { 0: 1.5, 13: 1.5 }); line(2, 2.25, 15.15, [14]);
line(3, 3.25, 0, [...seq(0, 11), 13], { 0: 1.75, 13: 2.25 }); line(3, 3.25, 15.15, [14]);
line(4, 4.25, 0, seq(0, 11), { 0: 2.25, 11: 1.75 }); line(4, 4.25, 14.15, [13, 14]);
line(5, 5.25, 0, [0, 1, 2, 5], { 0: 1.25, 1: 1.25, 2: 1.25, 5: 6.25 }); line(5, 5.25, 10.05, [8, 9], { 8: 1.25, 9: 1.25 }); line(5, 5.25, 13.15, [12, 13, 14]);
const at = (l, k) => l * 90 + k.r * 15 + k.c;

/* ---------- 기능 이름 ---------- */
const N = { 0: '없음', 1: '아래층과 같음' };
'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').forEach((c, i) => { N[4 + i] = c; });
'1234567890'.split('').forEach((c, i) => { N[30 + i] = c; });
Object.assign(N, { 40: 'Enter', 41: 'Esc', 42: 'Back', 43: 'Tab', 44: 'Space', 45: '-', 46: '=', 47: '[', 48: ']', 49: '\\', 51: ';', 52: "'", 53: '`', 54: ',', 55: '.', 56: '/', 57: 'Caps', 70: 'PrtSc', 71: 'ScrLk', 72: 'Pause', 73: 'Ins', 74: 'Home', 75: 'PgUp', 76: 'Del', 77: 'End', 78: 'PgDn', 79: '→', 80: '←', 81: '↓', 82: '↑', 83: 'NumLk', 101: '메뉴',
  144: '한/영', 145: '한자', 224: 'Ctrl', 225: 'Shift', 226: 'Alt', 227: 'Win', 228: '오른쪽 Ctrl', 229: '오른쪽 Shift', 230: '오른쪽 Alt', 231: '오른쪽 Win',
  166: 'PC 절전', 168: '음소거', 169: '음량 +', 170: '음량 −', 171: '다음 곡', 172: '이전 곡', 173: '정지', 174: '재생', 177: '메일', 178: '계산기', 179: '내 PC', 180: '검색', 181: '홈페이지', 182: '뒤로', 183: '앞으로', 185: '새로 고침', 189: '화면 +', 190: '화면 −' });
for (let i = 0; i < 12; i++) { N[58 + i] = 'F' + (i + 1); N[104 + i] = 'F' + (i + 13); }
['다음 효과', '이전 효과', '조명 +', '조명 −', '효과 빠르게', '효과 느리게', '다음 색', '흐름 방향', '블루투스 1', '블루투스 2', '블루투스 3', '다시 페어링', '무선 진단', '자동 입력', '배터리 보기', 'Win 잠금', 'WASD·화살표 바꾸기', '윈도우 모드', '안드로이드 모드', '맥 모드', 'iOS 모드', '공장 초기화', '연결 표시 켬/끔', 'Caps 표시 켬/끔', '배터리 표시 켬/끔'].forEach((t, i) => { N[0x7e00 + i] = t; });
for (let i = 0; i < 16; i++) N[0x7700 + i] = '매크로 ' + (i + 1);
[1, 2, 3].forEach((l) => { N[0x5220 + l] = l === 1 ? 'Fn' : `${l}층 (누르는 동안)`; N[0x5260 + l] = `${l}층 켬/끔`; });
const MODN = [['Ctrl', 0x0100], ['Shift', 0x0200], ['Alt', 0x0400], ['Win', 0x0800]];
export function keyName(k) {
  if (N[k] != null) return N[k];
  if (k > 0xff && k < 0x1000 && N[k & 0xff]) return MODN.filter(([, m]) => k & m).map(([t]) => t).concat(N[k & 0xff]).join('+');
  return '기타 ' + k.toString(16).toUpperCase();
}
const capName = (k) => (k === 229 ? 'Shift' : k >= 0x7e08 && k <= 0x7e0a ? 'BT ' + (k - 0x7e07) : keyName(k)); // 키캡에는 짧게
const CATS = [
  ['글자', [...seq(4, 39), 45, 46, 47, 48, 49, 51, 52, 53, 54, 55, 56]],
  ['편집·이동', [41, 43, 57, 42, 40, 44, 76, 73, 74, 77, 75, 78, 80, 82, 81, 79, 70, 71, 72, 101, ...seq(58, 69), ...seq(104, 115)]],
  ['한/영·보조 키', [144, 145, 224, 225, 226, 227, 228, 229, 230, 231, 0x5221, 0x5222, 0x5223, 0x5262, 0x5263]],
  ['미디어·PC', [172, 174, 171, 173, 168, 170, 169, 190, 189, 178, 179, 177, 180, 181, 182, 183, 185, 166]],
  ['조명', [0, 1, 6, 2, 3, 4, 5, 7].map((i) => 0x7e00 + i)],
  ['연결·모드', [8, 9, 10, 11, 14, 17, 19, 18, 20, 15, 16, 21].map((i) => 0x7e00 + i)],
  ['매크로', seq(0, 15).map((i) => 0x7700 + i)]
];

/* ---------- 조명 미리보기. 오로라와 글로우는 펌웨어 계산식 그대로, 나머지는 모양을 흉내 낸 것 ---------- */
const tri = (v) => { const x = ((v % 256) + 256) % 256; return x < 128 ? x * 2 : (255 - x) * 2; };
const hue = (h) => [5, 3, 1].map((n) => { const k = (n + ((((h % 1) + 1) % 1) * 6)) % 6; return 255 * (1 - Math.max(0, Math.min(k, 4 - k, 1))); });
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mul = (c, k) => c.map((v) => v * k);
const noise = (a, b) => { const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return x - Math.floor(x); };
const EFFECTS = [['aurora', '오로라'], ['still', '단색'], ['glow', '글로우'], ['hwave', '가로 물결'], ['vwave', '세로 물결'], ['radial', '퍼지는 원'], ['shimmer', '반짝임'], ['solid', '색 순환'], ['rain', '비'], ['twinkle', '별'], ['reactive', '누른 키'], ['ripple', '물결 고리'], ['lake', '호수'], ['gaming', '게임 키'], ['off', '끄기']];
const WASD = new Set(['0,0', '2,2', '3,1', '3,2', '3,3', '4,13', '5,12', '5,13', '5,14']);
function preview(l, r, c, t) {
  const sp = [0.5, 1, 1.5, 2.2, 3.4][l.speed] || 1, T = t / 1000 * sp, auto = l.auto, base = rgb(l.color), pick = (h) => (auto ? hue(h) : base), hit = Math.floor(t / 900);
  const near = () => { const hr = Math.floor(noise(hit, 1) * 6), hc = Math.floor(noise(hit, 2) * 15), d = Math.hypot(r - hr, c - hc), age = (t % 900) / 900; return { d, age }; };
  switch (l.fx) {
    case 'aurora': { const p = T * 24, a = tri(c * 9 + r * 14 + p), b = tri(c * 5 - r * 20 - p), m = (a + b) / 2, k = (85 + (b * 170) / 256) / 255; return mul(auto ? [m * 0.47, 190 - m * 0.63, 110 + m * 0.43] : base, k); }
    case 'still': return auto ? [255, 150, 70] : base;
    case 'glow': { const { d, age } = near(), k = Math.max(0, (d < 0.6 ? 1 : d < 1.1 ? 0.47 : 0) * (1 - age)), b = auto ? [255, 150, 70] : base; return b.map((v) => (v + (255 - v) * k) * (0.14 + 0.86 * k)); }
    case 'hwave': return auto ? hue(c / 15 - T * 0.25) : mul(base, 0.15 + 0.85 * tri(c * 17 - T * 64) / 255);
    case 'vwave': return auto ? hue(r / 6 - T * 0.25) : mul(base, 0.15 + 0.85 * tri(r * 42 - T * 64) / 255);
    case 'radial': { const d = Math.hypot(c - 7, (r - 2.5) * 1.6); return auto ? hue(d / 14 - T * 0.25) : mul(base, 0.15 + 0.85 * tri(d * 18 - T * 64) / 255); }
    case 'shimmer': return mul(pick(noise(r, c)), 0.1 + 0.9 * tri(noise(c, r) * 255 + T * 90) / 255);
    case 'solid': return pick(T * 0.08);
    case 'rain': { const y = (T * 6 + noise(c, 3) * 14) % 14, d = y - r; return mul(pick(noise(c, 7)), d >= 0 && d < 3 ? 1 - d / 3 : 0); }
    case 'twinkle': return mul(pick(noise(r + Math.floor(T * 1.2 + noise(r, c) * 5), c)), Math.max(0, 1 - ((T * 1.2 + noise(r, c) * 5) % 1) * 1.6) * (noise(Math.floor(T * 1.2 + noise(r, c) * 5), r * 15 + c) > 0.6 ? 1 : 0));
    case 'reactive': { const { d, age } = near(); return mul(pick(noise(hit, 4)), d < 0.6 ? 1 - age : 0); }
    case 'ripple': case 'lake': { const { d, age } = near(), e = Math.abs(d - age * 9); return mul(pick(noise(hit, 4)), e < 1.2 ? (1 - e / 1.2) * (1 - age * 0.6) : 0); }
    case 'gaming': return WASD.has(r + ',' + c) ? pick(T * 0.08) : [0, 0, 0];
    default: return [0, 0, 0];
  }
}
const BAR = [3, 4, 6, 7, 10];

/* 키보드 그림. light가 있으면 조명 색으로 칠한다 */
function Board({ keys, defaults, layer = 0, sel, onPick, light, paint }) {
  const svg = useRef(), U = 60, G = 5;
  useEffect(() => {
    if (!light && !paint) return undefined;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches; let raf, last = 0;
    const draw = (t) => {
      const k = light ? 0.35 + 0.65 * (light.level / 9) : 1, col = (r, c) => { const v = paint ? paint(r, c, t) : preview(light, r, c, t).map((x) => x * (light.level ? k : 0)); return `rgb(${v.map((x) => Math.round(Math.max(20, Math.min(255, x)))).join()})`; };
      svg.current.querySelectorAll('[data-rc]').forEach((e) => { const [r, c] = e.dataset.rc.split(',').map(Number); e.style.fill = col(r, c); });
    };
    const step = (t) => { if (t - last > 50) { last = t; draw(t); } raf = requestAnimationFrame(step); };
    if (calm) draw(4000); else raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [light && JSON.stringify(light), paint]);
  const lit = light || paint;
  return html`<svg ref=${svg} class=${'kbd' + (lit ? ' lit' : '')} viewBox=${`0 0 ${16.15 * U + 24} ${6.25 * U + 24}`} role="group" aria-label="M75 키보드"><rect class="case" width=${16.15 * U + 24} height=${6.25 * U + 24} rx="16"/>
    ${BAR.map((c, i) => html`<rect data-rc=${lit ? `5,${c}` : undefined} class="lbar" x=${12 + 1.45 * U} y=${12 + 6 + i * 9.5} width="12" height="7.5" rx="1"/>`)}
    ${POS.map((k) => {
      const x = 12 + k.x * U, y = 12 + k.y * U, w = k.w * U - G, h = U - G;
      if (lit) return html`<rect data-rc=${`${k.r},${k.c}`} x=${x} y=${y} width=${w} height=${h} rx="8"/>`;
      const i = at(layer, k), code = keys[i], under = layer && code === 1, full = capName(under ? keys[at(0, k)] : code), own = code !== defaults[i], parts = full.split(/(?<=\+)|\s/).filter(Boolean), fs = Math.min(19, ...parts.map((p) => (w - 8) / (p.length * (/[가-힣]/.test(p) ? 0.95 : 0.62))));
      const L = parts.length > 1 && full.length * fs * 0.62 > w - 8 ? parts.slice(0, 3) : [full], f = L.length > 1 ? Math.min(14, fs) : Math.min(fs, (w - 8) / (full.length * (/[가-힣]/.test(full) ? 0.95 : 0.62)));
      return html`<g class=${'cap' + (under ? ' under' : '') + (own ? ' own' : '')} role="button" tabindex="0" aria-label=${`${keyName(keys[at(0, k)])} 자리: ${full}`} aria-pressed=${sel === i} data-key=${i} onClick=${() => onPick(i)} onKeyDown=${(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(i); } }}>
        <rect x=${x} y=${y} width=${w} height=${h} rx="8"/>${L.map((t, n) => html`<text x=${x + w / 2} y=${y + h / 2 + (n - (L.length - 1) / 2) * f * 1.15 + f * 0.35} font-size=${f.toFixed(1)}>${t}</text>`)}${own && html`<circle cx=${x + w - 8} cy=${y + 8} r="3.5"/>`}</g>`;
    })}</svg>`;
}

function Keys({ kb, run }) {
  const [layer, setLayer] = useState(0), [sel, setSel] = useState(null), [cat, setCat] = useState('글자'), [mods, setMods] = useState(0), [ask, setAsk] = useState(false);
  const cur = sel == null ? null : kb.keys[sel], changed = kb.keys.filter((k, i) => k !== kb.defaults[i]).length;
  const put = (code) => run('kbKey', { i: sel, code });
  const list = CATS.find((c) => c[0] === cat)[1];
  return html`<div class="row wrap" style="margin-bottom:14px"><${Seg} label="층" value=${layer} items=${[[0, '그냥 누를 때'], [1, 'Fn을 누른 채'], [2, '2층'], [3, '3층']]} onPick=${(l) => { setLayer(l); setSel(null); }}/>
      <span class="dim">${changed ? `기본값에서 ${changed}개 바꿈` : '모두 기본값'}</span>
      <span class="row end">${ask ? html`<span>직접 바꾼 키가 모두 지워집니다.</span><button class="btn main" onClick=${() => { setAsk(false); run('kbReset', null, '키 배열을 기본값으로 되돌렸습니다'); }}>모두 되돌리기</button><button class="btn quiet" onClick=${() => setAsk(false)}>취소</button>` : html`<button class="btn quiet" disabled=${!changed} onClick=${() => setAsk(true)}>기본 배열로</button>`}</span></div>
    <${Board} keys=${kb.keys} defaults=${kb.defaults} layer=${layer} sel=${sel} onPick=${(i) => setSel(i === sel ? null : i)}/>
    ${sel == null ? html`<p class="dim" style="padding:18px 2px">바꿀 키를 그림에서 누르세요. 고르는 즉시 키보드에 저장됩니다.</p>` : html`<section class="keypick">
      <div class="row wrap"><h2>${keyName(cur)}</h2>${cur !== kb.defaults[sel] && html`<button class="btn quiet" onClick=${() => run('kbKey', { i: sel, code: kb.defaults[sel] })}>기본값(${keyName(kb.defaults[sel])})으로</button>`}
        ${cur === 229 && html`<span class="dim">톡 누르면 한자, 누르고 있으면 Shift (펌웨어 v2부터)</span>`}
        ${layer > 0 && cur !== 1 && html`<button class="btn quiet" onClick=${() => put(1)}>비우기</button>`}${layer === 0 && html`<button class="btn quiet" onClick=${() => put(0)}>동작 안 함</button>`}
        ${['글자', '편집·이동'].includes(cat) && html`<span class="row end" role="group" aria-label="함께 누를 키"><span class="dim">함께 누르기</span>${MODN.map(([t, m]) => html`<button class="chipbtn" aria-pressed=${!!(mods & m)} onClick=${() => setMods(mods ^ m)}>${t}</button>`)}</span>`}</div>
      <${Seg} label="기능 종류" value=${cat} items=${CATS.map(([t]) => [t, t])} onPick=${setCat}/>
      <div class="funcs">${list.map((k) => { const v = k < 0x100 && k > 3 && mods && ['글자', '편집·이동'].includes(cat) ? k | mods : k; return html`<button class="chipbtn" key=${k} data-code=${v} aria-pressed=${cur === v} onClick=${() => put(v)}>${keyName(v)}</button>`; })}</div></section>`}`;
}

const HAS_COLOR = (fx) => fx !== 'off';
function Lights({ kb, run }) {
  const [d, setD] = useState(kb.light), timer = useRef(), busy = useRef(0);
  useEffect(() => { if (Date.now() - busy.current > 900) setD(kb.light); }, [JSON.stringify(kb.light)]);
  const up = (p) => { const n = { ...d, ...p }; if (n.fx === 'other') n.fx = 'aurora'; setD(n); busy.current = Date.now(); clearTimeout(timer.current); timer.current = setTimeout(() => run('kbLight', n), 160); };
  const bit = (n) => !(kb.options & n), opt = (n, on) => run('kbOptions', on ? kb.options & ~n : kb.options | n), two = (sh) => (kb.options >> sh) & 3, setTwo = (sh, v) => run('kbOptions', (kb.options & ~(3 << sh)) | (v << sh));
  return html`<${Board} light=${d}/>
    <div class="two" style="margin-top:22px"><section class="card col" style="gap:18px"><h2>효과</h2><div class="funcs">${EFFECTS.map(([id, t]) => html`<button class="chipbtn" key=${id} aria-pressed=${d.fx === id} onClick=${() => up({ fx: id })}>${t}</button>`)}</div>
      ${HAS_COLOR(d.fx) && html`<div class="row wrap"><${Seg} label="색" value=${d.auto} items=${[[true, d.fx === 'aurora' ? '청록과 보라' : ['still', 'glow'].includes(d.fx) ? '따뜻한 흰색' : '무지개'], [false, '직접 고르기']]} onPick=${(v) => up({ auto: v })}/>${!d.auto && html`<input type="color" aria-label="조명 색" value=${d.color} onInput=${(e) => up({ color: e.target.value })}/>`}</div>
      <${Slide} label="밝기" unit="단계" max=${9} value=${d.level} onSet=${(v) => up({ level: v })}/>${d.fx !== 'still' && html`<${Slide} label="속도" unit="단계" min=${1} max=${5} value=${d.speed + 1} onSet=${(v) => up({ speed: v - 1 })}/>`}`}
      <p class="sm dim">키보드 안에 저장되어 LOOP를 꺼도 유지됩니다. 라이트바도 같은 효과를 따라갑니다.</p></section>
    <section class="card col" style="gap:18px"><h2>표시와 절전</h2><${Check} label="배터리가 부족하면 라이트바를 빨갛게" value=${bit(8)} onSet=${(v) => opt(8, v)}/><${Check} label="Caps Lock이 켜지면 Caps 키를 흰색으로" value=${bit(16)} onSet=${(v) => opt(16, v)}/>
      <label class="f">무선에서 조명 끄기<select value=${two(6)} onChange=${(e) => setTwo(6, Number(e.target.value))}>${['끄지 않음', '30초 뒤', '1분 뒤', '5분 뒤'].map((t, i) => html`<option value=${i}>${t}</option>`)}</select></label>
      <label class="f">무선에서 절전<select value=${two(1)} onChange=${(e) => setTwo(1, Number(e.target.value))}>${['2분 뒤', '10분 뒤', '30분 뒤', '절전 안 함'].map((t, i) => html`<option value=${i}>${t}</option>`)}</select></label></section></div>`;
}

const TYPES = [['color', '한 가지 색'], ['game', '게임 키 강조'], ['temp', '온도에 따라']];
const NEW = { type: 'game', color: '#ff3b30', base: '#1b3a8a', sensor: '', lo: 35, hi: 80 };
function SceneEdit({ scene, onSet, R }) {
  const up = (p) => onSet({ ...scene, ...p });
  return html`<div class="row wrap" style="gap:10px 16px"><${Seg} label="조명 장면" value=${scene.type} items=${TYPES} onPick=${(t) => up({ type: t })}/>
    ${scene.type !== 'temp' && html`<label class="row" style="gap:8px">${scene.type === 'game' ? 'WASD' : '색'}<input type="color" value=${scene.color} onChange=${(e) => up({ color: e.target.value })}/></label>`}
    ${scene.type === 'game' && html`<label class="row" style="gap:8px">나머지<input type="color" value=${scene.base} onChange=${(e) => up({ base: e.target.value })}/></label>`}
    ${scene.type === 'temp' && html`<${SensorPick} readings=${Object.fromEntries(Object.entries(R).filter(([, r]) => r.unit === '°C'))} value=${scene.sensor} onPick=${(s) => up({ sensor: s })}/><label class="row" style="gap:6px"><${Num} label="파란색 온도" min=${0} max=${120} width=${72} value=${scene.lo} onSet=${(v) => up({ lo: v })}/>° 파랑</label><label class="row" style="gap:6px"><${Num} label="빨간색 온도" min=${0} max=${120} width=${72} value=${scene.hi} onSet=${(v) => up({ hi: v })}/>° 빨강</label>`}</div>`;
}
function Apps({ kb, cfg, snap, set, run }) {
  const k = cfg.kb, save = (p) => set({ kb: { ...k, ...p } }), edit = (id, p) => save({ rules: k.rules.map((r) => (r.id === id ? { ...r, ...p } : r)) }), R = snap.readings;
  const try_ = (scene) => run('kbPreview', scene, '5초 동안 보여줍니다');
  return html`<div class="card row wrap" style="border:0;padding-top:0"><div class="grow"><p class="b">${kb.scene ? `지금 켜진 장면: ${kb.scene}` : '지금은 키보드에 저장된 효과가 켜져 있습니다'}</p><p class="dim">유선으로 연결하고 LOOP가 켜져 있을 때 바뀝니다. 프로그램을 끄면 원래 효과로 돌아갑니다.</p></div></div>
    <div class="card col" style="gap:16px"><div class="row"><div class="grow"><${Check} label="프로그램에 따라 조명 바꾸기" note="실행 중인 프로그램을 5초마다 확인하고, 위에 있는 규칙을 먼저 씁니다" value=${k.on} onSet=${(v) => save({ on: v })}/></div></div>
      ${k.rules.map((r) => html`<div class="col" key=${r.id} style="border-top:1px solid var(--s3);padding-top:14px"><div class="row"><${Text} label="실행 파일" value=${r.exe} width=${280} placeholder="League of Legends.exe" onSet=${(v) => edit(r.id, { exe: v })}/><button class="btn end" onClick=${() => try_(r.scene)}>보여주기</button><button class="btn quiet" onClick=${() => save({ rules: k.rules.filter((x) => x.id !== r.id) })}>삭제</button></div><${SceneEdit} scene=${r.scene} R=${R} onSet=${(s) => edit(r.id, { scene: s })}/></div>`)}
      <button class="btn main" style="align-self:flex-start" onClick=${() => save({ on: true, rules: [...k.rules, { id: uid(), exe: '', scene: clone(NEW) }] })}>프로그램 추가</button></div>
    <div class="card col" style="gap:16px"><${Check} label="평소에도 LOOP가 조명을 정하기" note="예를 들어 CPU 온도에 따라 파랑에서 빨강으로 바꿀 수 있습니다" value=${!!k.idle} onSet=${(v) => save({ idle: v ? { ...clone(NEW), type: 'temp', sensor: R.temp1 ? 'temp1' : '' } : null })}/>
      ${k.idle && html`<${SceneEdit} scene=${k.idle} R=${R} onSet=${(s) => save({ idle: s })}/>`}
      <${Check} label="LOOP 알림이 울리면 키보드를 빨갛게 깜빡이기" note="펌프 멈춤과 직접 만든 알림에 함께 반응합니다" value=${k.alarm} onSet=${(v) => save({ alarm: v })}/></div>`;
}

const STEP = { text: '글자 입력', key: '키 누르기', wait: '기다리기' };
function Macros({ kb, run, toast }) {
  const [n, setN] = useState(0), [draft, setDraft] = useState(null), cur = kb.macros[n], steps = draft || cur.steps, dirty = !!draft && JSON.stringify(draft) !== JSON.stringify(cur.steps);
  const edit = (i, p) => setDraft(steps.map((s, k) => (k === i ? { ...s, ...p } : s))), used = (i) => kb.macros[i].steps.length > 0, on = kb.keys.indexOf(0x7700 + n);
  const pick = (i) => { if (dirty) return toast('저장하지 않은 내용이 있습니다. 먼저 저장하거나 되돌리세요', true); setN(i); setDraft(null); return undefined; };
  const keyOf = (e) => { const m = { Backspace: 42, Tab: 43, Enter: 40, Escape: 41, Space: 44, Delete: 76, Insert: 73, Home: 74, End: 77, PageUp: 75, PageDown: 78, ArrowRight: 79, ArrowLeft: 80, ArrowDown: 81, ArrowUp: 82, Minus: 45, Equal: 46, BracketLeft: 47, BracketRight: 48, Backslash: 49, Semicolon: 51, Quote: 52, Backquote: 53, Comma: 54, Period: 55, Slash: 56, Lang1: 144, Lang2: 145, PrintScreen: 70 }, c = e.code; if (m[c]) return m[c]; let x = /^Key([A-Z])$/.exec(c); if (x) return 4 + x[1].charCodeAt(0) - 65; x = /^Digit(\d)$/.exec(c); if (x) return x[1] === '0' ? 39 : 29 + Number(x[1]); x = /^F(\d+)$/.exec(c); return x && Number(x[1]) <= 12 ? 57 + Number(x[1]) : 0; };
  return html`${!kb.unlocked && html`<div class="card up row wrap" style="margin-bottom:20px;gap:20px"><div class="grow"><h2>${kb.unlock ? 'Esc와 Enter를 같이 누르고 계세요' : '매크로를 바꾸려면 잠금을 풀어주세요'}</h2>
        ${kb.unlock ? html`<div class="meter" role="progressbar" aria-valuenow=${(50 - kb.unlock.left) * 2}><i style=${`width:${(50 - kb.unlock.left) * 2}%`}></i></div><p class="dim">5초 뒤에 풀립니다. 그만두려면 케이블을 뺐다 꽂으세요.</p>` : html`<p class="dim">다른 프로그램이 몰래 매크로를 심지 못하게 키보드가 막고 있습니다. 케이블을 빼면 다시 잠깁니다.</p>`}</div>
        ${!kb.unlock && html`<button class="btn main" onClick=${() => run('kbUnlock')}>잠금 풀기</button>`}</div>`}
    <div class="macro"><div class="col" style="gap:4px" role="group" aria-label="매크로 고르기">${kb.macros.map((m, i) => html`<button class="slot" aria-pressed=${n === i} onClick=${() => pick(i)}><span class="grow">매크로 ${i + 1}</span><span class="sm dim">${used(i) ? `${m.steps.length}단계` : '비어 있음'}</span></button>`)}</div>
    <section class="col" style="gap:16px"><div class="row wrap"><h2>매크로 ${n + 1}</h2><span class="dim">${on < 0 ? '아직 넣은 키가 없습니다. 키 배열에서 매크로를 고르세요' : `${on >= 90 ? 'Fn + ' : ''}${keyName(kb.defaults[on % 90])} 자리에 들어 있습니다`}</span></div>
      ${cur.odd && html`<p style="color:#ffb46b">다른 프로그램에서 만든 동작이 섞여 있습니다. 여기서 저장하면 그 부분은 사라집니다.</p>`}
      ${steps.map((s, i) => html`<div class="row" key=${i}><span class="dim" style="width:86px;flex:none">${STEP[s.t]}</span>
        ${s.t === 'text' && html`<input type="text" class="grow" aria-label="입력할 글자" placeholder="영문, 숫자, 기호" value=${s.v} onInput=${(e) => edit(i, { v: e.target.value.replace(/[^\x20-\x7e]/g, '') })}/>`}
        ${s.t === 'key' && html`<input type="text" readonly class="num" style="width:170px" aria-label="누를 키" placeholder="여기서 키 누르기" value=${s.code ? keyName(s.code) : ''} onKeyDown=${(e) => { const c = keyOf(e); if (!c) return; e.preventDefault(); edit(i, { code: c, mods: (e.ctrlKey ? 1 : 0) | (e.shiftKey ? 2 : 0) | (e.altKey ? 4 : 0) | (e.metaKey ? 8 : 0) }); }}/>${MODN.map(([t], b) => html`<button class="chipbtn" aria-pressed=${!!((s.mods >> b) & 1)} onClick=${() => edit(i, { mods: (s.mods || 0) ^ (1 << b) })}>${t}</button>`)}`}
        ${s.t === 'wait' && html`<${Num} label="기다리는 시간" min=${1} max=${60000} width=${110} value=${s.ms} onSet=${(v) => edit(i, { ms: Math.round(v) })}/><span>ms</span>`}
        <span class="row end" style="gap:2px"><button class="btn quiet" aria-label="위로" disabled=${!i} onClick=${() => { const l = steps.slice(); [l[i - 1], l[i]] = [l[i], l[i - 1]]; setDraft(l); }}>↑</button><button class="btn quiet" onClick=${() => setDraft(steps.filter((_, k) => k !== i))}>빼기</button></span></div>`)}
      <div class="row wrap"><button class="btn" onClick=${() => setDraft([...steps, { t: 'key', code: 0, mods: 0 }])}>키 누르기 추가</button><button class="btn" onClick=${() => setDraft([...steps, { t: 'text', v: '' }])}>글자 입력 추가</button><button class="btn" onClick=${() => setDraft([...steps, { t: 'wait', ms: 100 }])}>기다리기 추가</button>
        <span class="row end"><button class="btn quiet" disabled=${!dirty} onClick=${() => setDraft(null)}>되돌리기</button><button class="btn main" disabled=${!dirty || !kb.unlocked || steps.some((s) => s.t === 'key' && !s.code)} onClick=${() => run('kbMacro', { n, steps: steps.filter((s) => s.t !== 'text' || s.v) }, '키보드에 저장했습니다').then((r) => r !== undefined && setDraft(null))}>키보드에 저장</button></span></div>
      <p class="sm dim">한글을 치려면 두벌식 자리의 영문으로 적으세요. 예를 들어 "안녕"은 dkssud입니다. 누르는 순간의 한/영 상태를 따릅니다.</p></section></div>`;
}

export function Keyboard(ctx) {
  const { kb, run } = ctx, [v, setV] = useState('keys');
  if (!kb || !kb.connected) return html`<div class="head"><h1>키보드</h1></div><div class="card up col" style="max-width:640px"><h2>${kb && kb.stock ? '순정 펌웨어 키보드입니다' : 'M75가 연결되어 있지 않습니다'}</h2><p class="dim">${(kb && kb.error) || '키보드를 찾는 중입니다'}</p></div>`;
  return html`<div class="head"><h1>키보드</h1><${Seg} label="키보드 화면" value=${v} items=${[['keys', '키 배열'], ['light', '조명'], ['apps', '앱 연동'], ['macro', '매크로']]} onPick=${setV}/>
      <span class="row end"><button class="btn quiet" onClick=${() => run('kbExport').then((ok) => ok && ctx.toast('설정을 파일로 저장했습니다'))}>설정 내보내기</button><button class="btn quiet" onClick=${() => run('kbImport').then((r) => r && ctx.toast(r.macros ? '설정을 불러왔습니다' : '매크로를 뺀 설정을 불러왔습니다. 매크로는 잠금을 풀고 다시 불러오세요', !r.macros))}>가져오기</button></span></div>
    ${v === 'keys' ? html`<${Keys} ...${ctx}/>` : v === 'light' ? html`<${Lights} ...${ctx}/>` : v === 'apps' ? html`<${Apps} ...${ctx}/>` : html`<${Macros} ...${ctx}/>`}`;
}

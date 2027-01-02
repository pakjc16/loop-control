/* VXE R1 SE 마우스 화면: 감도, 버튼, 성능, 앱 연동, 매크로, 측정 */
import { html, useState, useEffect, useRef } from './vendor/preact.js';
import { keyName, keyOf, MODN } from './keyboard.js';
import { TOP, UNDER, HIT } from './mouse-hit.js';
import { uid, Seg, Check, Text, Num } from './ui.js';

const NAMES = ['왼쪽', '오른쪽', '휠', '뒤쪽 옆', '앞쪽 옆', '바닥'];
const FN = { left: '왼쪽 클릭', right: '오른쪽 클릭', middle: '휠 클릭', back: '뒤로', forward: '앞으로', wheelUp: '휠 위로', wheelDown: '휠 아래로', tiltLeft: '왼쪽 스크롤', tiltRight: '오른쪽 스크롤', dpiNext: 'DPI 차례로', dpiUp: 'DPI 올리기', dpiDown: 'DPI 내리기', rateNext: '폴링레이트 차례로', off: '동작 안 함', other: '다른 프로그램의 설정' };
const DEF = ['left', 'right', 'middle', 'back', 'forward', 'dpiNext'];
const MEDIA = [[0xe9, '음량 +'], [0xea, '음량 −'], [0xe2, '음소거'], [0xcd, '재생'], [0xb5, '다음 곡'], [0xb6, '이전 곡'], [0xb7, '정지'], [0x192, '계산기'], [0x194, '내 PC'], [0x221, '검색'], [0x223, '홈페이지'], [0x227, '새로 고침'], [0x18a, '메일']];
const MODE = [['once', '한 번'], ['hold', '누르는 동안 반복'], ['toggle', '다시 누를 때까지'], ['count', '횟수만큼']];
const modText = (m) => MODN.filter((_, i) => (m >> i) & 1).map(([t]) => t);
function fnName(f) {
  if (f.t === 'key') return [...modText(f.mods), ...(f.code ? [keyName(f.code)] : [])].join('+');
  if (f.t === 'media') return (MEDIA.find(([c]) => c === f.code) || [0, '미디어 키'])[1];
  if (f.t === 'fire') return `${f.count}번 연타`;
  if (f.t === 'macro') return `매크로 ${f.n + 1}`;
  return FN[f.t] || FN.other;
}

/* ---------- 감도 ---------- */
const LO = Math.log(200), HI = Math.log(18000), toPos = (d) => ((Math.log(d) - LO) / (HI - LO)) * 1000, toDpi = (p) => { const d = Math.exp(LO + (p / 1000) * (HI - LO)); const s = d > 10000 ? 100 : d > 3000 ? 100 : 50; return Math.round(d / s) * s; };
function Dpi({ ms, run, cfg }) {
  const [d, setD] = useState(ms.dpi), timer = useRef(), busy = useRef(0);
  useEffect(() => { if (Date.now() - busy.current > 900) setD(ms.dpi); }, [JSON.stringify(ms.dpi)]);
  const put = (i, v, now) => { const n = d.map((x, k) => (k === i ? v : x)); setD(n); busy.current = Date.now(); clearTimeout(timer.current); timer.current = setTimeout(() => run('msSet', { dpi: n }), now ? 0 : 250); };
  return html`<div class="dwrap"><div class="dnow"><img src=${`art/mouse-${cfg.ms.look}.webp`} alt="" draggable=${false}/><div class="big">${ms.dpi[ms.stage]}<small>DPI</small></div><span class="dim">${ms.stage + 1}단계${ms.rate ? `, ${ms.rate}Hz` : ''}</span></div><div>
    <div class="row wrap" style="margin-bottom:8px"><span class="b">단계 수</span><${Seg} label="DPI 단계 수" value=${ms.count} items=${[1, 2, 3, 4, 5, 6, 7, 8].map((n) => [n, String(n)])} onPick=${(count) => run('msSet', { count })}/><span class="dim">마우스 바닥의 DPI 버튼을 누르면 차례로 바뀝니다</span></div>
    <div class="dpis">${d.slice(0, ms.count).map((v, i) => html`<div class=${'dpi' + (ms.stage === i ? ' on' : '')} key=${i}>
      <button class="use" aria-label=${`${i + 1}단계 쓰기`} aria-pressed=${ms.stage === i} onClick=${() => run('msSet', { stage: i })}>${i + 1}단계</button>
      <input type="color" aria-label=${`${i + 1}단계 표시등 색`} value=${ms.colors[i]} onChange=${(e) => run('msSet', { colors: ms.colors.map((c, k) => (k === i ? e.target.value : c)) })}/>
      <input type="range" min="0" max="1000" aria-label=${`${i + 1}단계 DPI`} aria-valuetext=${v} value=${toPos(v)} style=${`--p:${toPos(v) / 10}%`} onInput=${(e) => put(i, toDpi(Number(e.target.value)))}/>
      <${Num} label=${`${i + 1}단계 DPI 숫자`} min=${200} max=${18000} width=${110} value=${v} onSet=${(x) => put(i, x, true)}/></div>`)}</div>
    <p class="sm dim" style="margin-top:14px">200부터 18000까지, 10000 이하는 50씩, 그 위는 100씩 저장됩니다. 마우스 안에 저장되어 다른 PC에서도 그대로입니다.</p></div></div>`;
}

/* ---------- 버튼 ---------- */
const LOOKS = [['black', '검정'], ['white', '흰색']];
/* 렌더한 마우스 사진. 고른 버튼은 밝은 재질로 따로 렌더한 그림에 강조색을 입혀 겹친다 */
function Part({ src, size, width, list, ms, sel, onPick, near, setNear }) {
  const key = (i) => (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(i); } };
  return html`<div class="mpic" style=${`width:${width}`}><img src=${src} alt="" width=${size[0]} height=${size[1]} style="height:auto" draggable=${false}/>${list.map((i) => html`<img class=${'lit' + (sel === i ? ' on' : near === i ? ' near' : '')} src=${`art/lit-${i}.webp`} alt="" draggable=${false}/>`)}
    <svg viewBox=${`0 0 ${size[0]} ${size[1]}`} role="group" aria-label="마우스 그림">${list.map((i) => html`<path d=${HIT[i]} role="button" tabindex="0" aria-pressed=${sel === i} aria-label=${`${NAMES[i]} 버튼: ${fnName(ms.buttons[i])}`} onClick=${() => onPick(i)} onKeyDown=${key(i)} onPointerEnter=${() => setNear(i)} onPointerLeave=${() => setNear(null)}/>`)}</svg></div>`;
}
function Body({ ms, sel, onPick, cfg, set }) {
  const [near, setNear] = useState(null), look = cfg.ms.look, p = { ms, sel, onPick, near, setNear };
  return html`<div class="col" style="align-items:center;gap:20px"><svg width="0" height="0" style="position:absolute" aria-hidden="true"><filter id="tint" color-interpolation-filters="sRGB"><feFlood/><feComposite operator="in" in2="SourceAlpha"/><feBlend mode="multiply" in2="SourceGraphic"/></filter></svg>
    <div class="mpics"><${Part} ...${p} src=${`art/mouse-${look}.webp`} size=${TOP} width="62%" list=${[0, 1, 2, 3, 4]}/><${Part} ...${p} src=${`art/under-${look}.webp`} size=${UNDER} width="32%" list=${[5]}/></div>
    <${Seg} label="마우스 그림 색" value=${look} items=${LOOKS} onPick=${(v) => set({ ms: { ...cfg.ms, look: v } })}/></div>`;
}
const CAT = [['mouse', '마우스'], ['key', '키보드'], ['media', '미디어'], ['fire', '연타'], ['macro', '매크로']];
const catOf = (f) => (['key', 'media', 'fire', 'macro'].includes(f.t) ? f.t : 'mouse');
function Buttons({ ms, run, cfg, set }) {
  const [sel, setSel] = useState(3), cur = ms.buttons[sel], [cat, setCat] = useState(catOf(cur)), [key, setKey] = useState({ code: 0, mods: 0 }), [fire, setFire] = useState({ gap: 50, count: 3 }), [mac, setMac] = useState({ n: 0, mode: 'once', count: 2 });
  useEffect(() => { setCat(catOf(cur)); if (cur.t === 'key') setKey({ code: cur.code, mods: cur.mods }); else setKey({ code: 0, mods: 0 }); if (cur.t === 'fire') setFire({ gap: cur.gap, count: cur.count }); if (cur.t === 'macro') setMac({ n: cur.n, mode: cur.mode, count: cur.count }); }, [sel, JSON.stringify(cur)]);
  const put = (f) => run('msButton', { i: sel, f }, `${NAMES[sel]} 버튼을 ${fnName(f)}(으)로 바꿨습니다`), changed = ms.buttons.some((b, i) => b.t !== DEF[i]);
  return html`<div class="mwrap"><${Body} ms=${ms} sel=${sel} onPick=${setSel} cfg=${cfg} set=${set}/>
    <div class="col" style="gap:18px"><div class="btnlist" role="group" aria-label="버튼 고르기">${NAMES.map((n, i) => html`<button class="slot" aria-pressed=${sel === i} onClick=${() => setSel(i)}><span class="grow">${n} 버튼</span><span class=${ms.buttons[i].t === DEF[i] ? 'dim' : 'own'}>${fnName(ms.buttons[i])}</span></button>`)}</div>
      <section class="col" style="gap:14px;border-top:1px solid var(--line);padding-top:18px"><div class="row wrap"><h2>${NAMES[sel]} 버튼</h2>${cur.t !== DEF[sel] && html`<button class="btn quiet" onClick=${() => put({ t: DEF[sel] })}>기본값(${FN[DEF[sel]]})으로</button>`}<span class="row end"><button class="btn quiet" disabled=${!changed} onClick=${() => run('msButtonsReset', null, '버튼을 모두 기본값으로 되돌렸습니다')}>모든 버튼 기본값으로</button></span></div>
        <${Seg} label="기능 종류" value=${cat} items=${CAT} onPick=${setCat}/>
        ${cat === 'mouse' && html`<div class="funcs">${Object.entries(FN).filter(([k]) => k !== 'other').map(([t, n]) => html`<button class="chipbtn" key=${t} aria-pressed=${cur.t === t} onClick=${() => put({ t })}>${n}</button>`)}</div>`}
        ${cat === 'key' && html`<div class="row wrap"><input type="text" readonly class="num" style="width:190px" aria-label="누를 키" placeholder="여기서 키 누르기" value=${key.code ? keyName(key.code) : ''} onKeyDown=${(e) => { const c = keyOf(e); if (!c || c === 144 || c === 145) return; e.preventDefault(); setKey({ code: c, mods: (e.ctrlKey ? 1 : 0) | (e.shiftKey ? 2 : 0) | (e.altKey ? 4 : 0) | (e.metaKey ? 8 : 0) }); }}/>${MODN.map(([t], b) => html`<button class="chipbtn" aria-pressed=${!!((key.mods >> b) & 1)} onClick=${() => setKey({ ...key, mods: key.mods ^ (1 << b) })}>${t}</button>`)}<button class="btn main" disabled=${!key.code && !key.mods} onClick=${() => put({ t: 'key', ...key })}>버튼에 넣기</button></div><p class="sm dim">보조 키는 두 개까지 함께 넣을 수 있습니다. 누르면 키를 한 번 쳤다 뗍니다.</p>`}
        ${cat === 'media' && html`<div class="funcs">${MEDIA.map(([c, n]) => html`<button class="chipbtn" key=${c} aria-pressed=${cur.t === 'media' && cur.code === c} onClick=${() => put({ t: 'media', code: c })}>${n}</button>`)}</div>`}
        ${cat === 'fire' && html`<div class="row wrap"><label class="row" style="gap:8px">왼쪽 클릭<${Num} label="연타 횟수" min=${1} max=${255} width=${84} value=${fire.count} onSet=${(v) => setFire({ ...fire, count: Math.round(v) })}/>번</label><label class="row" style="gap:8px">간격<${Num} label="연타 간격" min=${10} max=${255} width=${84} value=${fire.gap} onSet=${(v) => setFire({ ...fire, gap: Math.round(v) })}/>ms</label><button class="btn main" onClick=${() => put({ t: 'fire', ...fire })}>버튼에 넣기</button></div><p class="sm dim">연타와 매크로는 게임에 따라 제재를 받을 수 있습니다. 랭크 게임에서는 쓰지 마세요.</p>`}
        ${cat === 'macro' && html`<div class="row wrap"><select aria-label="매크로" value=${mac.n} onChange=${(e) => setMac({ ...mac, n: Number(e.target.value) })}>${ms.macros.map((m, i) => html`<option value=${i}>매크로 ${i + 1}${m.steps.length ? '' : ' (비어 있음)'}</option>`)}</select><${Seg} label="실행 방식" value=${mac.mode} items=${MODE} onPick=${(mode) => setMac({ ...mac, mode })}/>${mac.mode === 'count' && html`<label class="row" style="gap:8px"><${Num} label="반복 횟수" min=${2} max=${250} width=${84} value=${mac.count} onSet=${(v) => setMac({ ...mac, count: Math.round(v) })}/>번</label>`}<button class="btn main" disabled=${!ms.macros[mac.n].steps.length} onClick=${() => put({ t: 'macro', ...mac })}>버튼에 넣기</button></div><p class="sm dim">연타와 매크로는 게임에 따라 제재를 받을 수 있습니다. 랭크 게임에서는 쓰지 마세요.</p>`}
      </section></div></div>`;
}

/* ---------- 성능 ---------- */
const hz = (v) => (v >= 2000 ? v / 1000 + 'K' : String(v));
function Perf({ ms, run }) {
  const [win, setWin] = useState(null), [ask, setAsk] = useState(false), set = (p) => run('msSet', p), rates = [125, 250, 500, 1000, 2000, 4000, 8000].filter((v) => v <= ms.top || v === ms.rate);
  useEffect(() => { run('pointer').then((p) => p && setWin(p)); }, []);
  const pt = (p) => run('pointerSet', p).then((r) => r && setWin(r)), L = (t, note, body) => html`<div class="col" style="gap:8px"><div><span class="b">${t}</span>${note && html`<span class="sm dim" style="display:block">${note}</span>`}</div>${body}</div>`;
  return html`<div class="two"><section class="card col" style="gap:22px"><h2>반응 속도</h2>
      ${L('폴링레이트', `1초에 위치를 보내는 횟수입니다. 지금 연결에서는 ${ms.top}Hz까지 됩니다`, html`<${Seg} label="폴링레이트" value=${ms.rate} items=${rates.map((v) => [v, hz(v)])} onPick=${(rate) => set({ rate })}/>`)}
      ${L('디바운스', '짧을수록 클릭이 빠르고, 너무 짧으면 한 번에 두 번 눌릴 수 있습니다', html`<${Seg} label="디바운스" value=${ms.debounce} items=${[0, 1, 2, 4, 8, 15, 20].map((v) => [v, v + 'ms'])} onPick=${(debounce) => set({ debounce })}/>`)}
      ${ms.debounce != null && ms.debounce < 4 && html`<p class="sm" style="color:#ffb46b">4ms보다 짧습니다. 클릭이 두 번씩 들어가면 측정 화면에서 확인하고 4ms로 올리세요.</p>`}
      ${L('센서 성능', '높일수록 센서를 더 자주 읽고 배터리를 더 씁니다', html`<${Seg} label="센서 성능" value=${ms.power} items=${[[0, '절약'], [1, '고성능'], ...(ms.max || ms.power === 2 ? [[2, '최고']] : [])]} onPick=${(power) => set({ power })}/>`)}</section>
    <section class="card col" style="gap:22px"><h2>움직임</h2>
      ${L('LOD', '마우스를 들었을 때 멈추는 높이입니다', html`<${Seg} label="LOD" value=${ms.lod} items=${[[1, '1mm'], [2, '2mm']]} onPick=${(lod) => set({ lod })}/>`)}
      <${Check} label="모션 싱크" note="센서 읽기와 전송 시점을 맞춰 움직임을 고르게 합니다. 지연이 아주 조금 늘어납니다" value=${ms.sync} onSet=${(sync) => set({ sync })}/>
      <${Check} label="직선 보정" note="흔들리는 선을 곧게 폅니다. 게임에서는 끄는 편이 정확합니다" value=${ms.angle} onSet=${(angle) => set({ angle })}/>
      <${Check} label="리플 제어" note="높은 DPI의 떨림을 줄입니다. 낮은 DPI에서는 꺼도 됩니다" value=${ms.ripple} onSet=${(ripple) => set({ ripple })}/></section>
    <section class="card col" style="gap:22px"><h2>Windows 포인터</h2>${win ? html`<${Check} label="포인터 정확도 향상" note="Windows의 마우스 가속입니다. 끄면 손이 움직인 만큼만 움직입니다" value=${win.accel} onSet=${(accel) => pt({ accel })}/>
      ${L('포인터 속도', '10이 기본값이며 입력이 그대로 전달됩니다', html`<div class="row"><input type="range" min="1" max="20" aria-label="포인터 속도" value=${win.speed} style=${`--p:${((win.speed - 1) / 19) * 100}%`} onInput=${(e) => setWin({ ...win, speed: Number(e.target.value) })} onChange=${(e) => pt({ speed: Number(e.target.value) })}/><span class="num" style="width:28px;text-align:right">${win.speed}</span>${win.speed !== 10 && html`<button class="btn quiet" onClick=${() => pt({ speed: 10 })}>10으로</button>`}</div>`)}` : html`<p class="dim">Windows 포인터 설정을 읽지 못했습니다.</p>`}</section>
    <section class="card col" style="gap:22px"><h2>표시등과 절전</h2>
      ${L('DPI 표시등', null, html`<div class="row wrap"><${Seg} label="DPI 표시등" value=${ms.led.mode} items=${[['on', '켬'], ['breath', '숨쉬기'], ['off', '끔']]} onPick=${(mode) => set({ led: { mode } })}/>${ms.led.mode !== 'off' && html`<${Seg} label="표시등 밝기" value=${ms.led.bright} items=${[[0, '어둡게'], [1, '보통'], [2, '밝게']]} onPick=${(bright) => set({ led: { bright } })}/>`}${ms.led.mode === 'breath' && html`<${Seg} label="숨쉬기 속도" value=${ms.led.speed} items=${[[0, '느리게'], [1, '보통'], [2, '빠르게']]} onPick=${(speed) => set({ led: { speed } })}/>`}</div>`)}
      <label class="f">움직이지 않으면 절전<select value=${ms.sleep} onChange=${(e) => set({ sleep: Number(e.target.value) })}>${[30, 60, 120, 180, 300, 1200, 1500, 1800].map((s) => html`<option value=${s}>${s < 60 ? s + '초 뒤' : s / 60 + '분 뒤'}</option>`)}</select></label>
      <div class="row wrap" style="border-top:1px solid var(--s3);padding-top:16px">${ask ? html`<span class="grow">LOOP가 처음 읽은 설정으로 모두 되돌립니다.</span><button class="btn main" onClick=${() => { setAsk(false); run('msRestoreFirst', null, '처음 상태로 되돌렸습니다'); }}>되돌리기</button><button class="btn quiet" onClick=${() => setAsk(false)}>취소</button>` : html`<span class="grow dim">설정을 바꾸기 전 상태가 저장되어 있습니다</span><button class="btn" onClick=${() => setAsk(true)}>처음 상태로</button>`}</div></section></div>`;
}

/* ---------- 앱 연동 ---------- */
function Apps({ ms, cfg, set }) {
  const k = cfg.ms, save = (p) => set({ ms: { ...k, ...p } }), edit = (id, p) => save({ rules: k.rules.map((r) => (r.id === id ? { ...r, ...p } : r)) }), rates = [125, 250, 500, 1000, 2000, 4000, 8000].filter((v) => v <= ms.top);
  return html`<div class="card row wrap" style="border:0;padding-top:0"><div class="grow"><p class="b">${ms.applied ? `지금 적용 중: ${ms.applied}` : '지금은 평소 설정입니다'}</p><p class="dim">프로그램이 켜지면 바뀌고, 끄면 원래 값으로 돌아갑니다. 트레이로만 떠 있어도 됩니다.</p></div></div>
    <div class="card col" style="gap:16px"><${Check} label="프로그램에 따라 마우스 바꾸기" note="위에 있는 규칙을 먼저 씁니다" value=${k.on} onSet=${(on) => save({ on })}/>
      ${k.rules.map((r) => html`<div class="col" key=${r.id} style="border-top:1px solid var(--s3);padding-top:14px"><div class="row wrap"><${Text} label="실행 파일" value=${r.exe} width=${280} placeholder="예: LeagueClient.exe" onSet=${(v) => edit(r.id, { exe: v })}/>
        <label class="row" style="gap:8px">DPI<select value=${r.stage ?? ''} onChange=${(e) => edit(r.id, { stage: e.target.value === '' ? null : Number(e.target.value) })}><option value="">그대로</option>${ms.dpi.slice(0, ms.count).map((d, i) => html`<option value=${i}>${i + 1}단계 (${d})</option>`)}</select></label>
        <label class="row" style="gap:8px">폴링레이트<select value=${r.rate ?? ''} onChange=${(e) => edit(r.id, { rate: e.target.value === '' ? null : Number(e.target.value) })}><option value="">그대로</option>${rates.map((v) => html`<option value=${v}>${v}Hz</option>`)}</select></label>
        <button class="btn quiet end" onClick=${() => save({ rules: k.rules.filter((x) => x.id !== r.id) })}>삭제</button></div>${!r.exe && html`<p class="sm dim">실행 파일 이름을 적어야 이 규칙이 켜집니다</p>`}</div>`)}
      <button class="btn main" style="align-self:flex-start" onClick=${() => save({ on: true, rules: [...k.rules, { id: uid(), exe: '', stage: ms.stage, rate: null }] })}>프로그램 추가</button></div>`;
}

/* ---------- 매크로 ---------- */
const STEP = { key: '키 누르기', click: '클릭', wait: '기다리기' }, CLICK = [['left', '왼쪽'], ['right', '오른쪽'], ['middle', '휠'], ['back', '뒤로'], ['forward', '앞으로']];
function Macros({ ms, run, toast }) {
  const [n, setN] = useState(0), [draft, setDraft] = useState(null), cur = ms.macros[n], steps = draft || cur.steps, dirty = !!draft && JSON.stringify(draft) !== JSON.stringify(cur.steps), on = ms.buttons.findIndex((b) => b.t === 'macro' && b.n === n);
  const edit = (i, p) => setDraft(steps.map((s, k) => (k === i ? { ...s, ...p } : s))), pick = (i) => { if (dirty) return toast('저장하지 않은 내용이 있습니다. 먼저 저장하거나 되돌리세요', true); setN(i); setDraft(null); return undefined; };
  return html`<div class="macro"><div class="col" style="gap:4px" role="group" aria-label="매크로 고르기">${ms.macros.map((m, i) => html`<button class="slot" aria-pressed=${n === i} onClick=${() => pick(i)}><span class="grow">매크로 ${i + 1}</span><span class="sm dim">${m.steps.length ? `${m.steps.length}단계` : '비어 있음'}</span></button>`)}</div>
    <section class="col" style="gap:16px"><div class="row wrap"><h2>매크로 ${n + 1}</h2><span class="dim">${on < 0 ? '아직 넣은 버튼이 없습니다. 버튼 화면에서 고르세요' : `${NAMES[on]} 버튼에 들어 있습니다`}</span></div>
      ${cur.odd && html`<p style="color:#ffb46b">다른 프로그램에서 만든 동작이 섞여 있습니다. 여기서 저장하면 그 부분은 바뀝니다.</p>`}
      ${steps.map((s, i) => html`<div class="row" key=${i}><span class="dim" style="width:86px;flex:none">${STEP[s.t]}</span>
        ${s.t === 'key' && html`<input type="text" readonly class="num" style="width:170px" aria-label="누를 키" placeholder="여기서 키 누르기" value=${s.code ? keyName(s.code) : ''} onKeyDown=${(e) => { const c = keyOf(e); if (!c) return; e.preventDefault(); edit(i, { code: c, mods: (e.ctrlKey ? 1 : 0) | (e.shiftKey ? 2 : 0) | (e.altKey ? 4 : 0) | (e.metaKey ? 8 : 0) }); }}/>${MODN.map(([t], b) => html`<button class="chipbtn" aria-pressed=${!!((s.mods >> b) & 1)} onClick=${() => edit(i, { mods: s.mods ^ (1 << b) })}>${t}</button>`)}`}
        ${s.t === 'click' && html`<${Seg} label="클릭할 버튼" value=${s.v} items=${CLICK} onPick=${(v) => edit(i, { v })}/>`}
        ${s.t === 'wait' && html`<${Num} label="기다리는 시간" min=${1} max=${60000} width=${110} value=${s.ms} onSet=${(v) => edit(i, { ms: Math.round(v) })}/><span>ms</span>`}
        <span class="row end" style="gap:2px"><button class="btn quiet" aria-label="위로" disabled=${!i} onClick=${() => { const l = steps.slice(); [l[i - 1], l[i]] = [l[i], l[i - 1]]; setDraft(l); }}>↑</button><button class="btn quiet" onClick=${() => setDraft(steps.filter((_, k) => k !== i))}>빼기</button></span></div>`)}
      <div class="row wrap"><button class="btn" onClick=${() => setDraft([...steps, { t: 'key', code: 0, mods: 0 }])}>키 누르기 추가</button><button class="btn" onClick=${() => setDraft([...steps, { t: 'click', v: 'left' }])}>클릭 추가</button><button class="btn" disabled=${!steps.length} onClick=${() => setDraft([...steps, { t: 'wait', ms: 100 }])}>기다리기 추가</button>
        <span class="row end"><button class="btn quiet" disabled=${!dirty} onClick=${() => setDraft(null)}>되돌리기</button><button class="btn main" disabled=${!dirty || steps.some((s) => s.t === 'key' && !s.code && !s.mods)} onClick=${() => run('msMacro', { n, steps }, '마우스에 저장했습니다').then((r) => r !== undefined && setDraft(null))}>마우스에 저장</button></span></div></section></div>`;
}

/* ---------- 측정 ---------- */
const DOWNS = ['왼쪽', '휠', '오른쪽', '뒤로', '앞으로'];
function Measure({ ms }) {
  const box = useRef(), pad = useRef(), st = useRef({ t: [], last: 0, top: 0, clicks: 0, twice: 0, at: {}, min: null }), [v, setV] = useState({ now: 0, top: 0 }), [c, setC] = useState({ clicks: 0, twice: 0, min: null, name: '' }), [hist, setHist] = useState([]);
  useEffect(() => {
    const el = box.current, s = st.current;
    const move = (e) => { const l = e.getCoalescedEvents ? e.getCoalescedEvents() : []; for (const x of l.length ? l : [e]) s.t.push(x.timeStamp); };
    el.addEventListener('pointerrawupdate', move);
    const id = setInterval(() => {
      const t = s.t; s.t = t.slice(-1); let sum = 0, n = 0; for (let i = 1; i < t.length; i++) { const g = t[i] - t[i - 1]; if (g >= 0 && g < 20) { sum += g; n++; } } // 멈춘 구간은 뺀다
      if (n > 8 && sum > 0) { const now = (n / sum) * 1000; s.top = Math.max(s.top, now); setV({ now, top: s.top }); setHist((h) => [...h.slice(-59), now]); }
    }, 250);
    return () => { clearInterval(id); el.removeEventListener('pointerrawupdate', move); };
  }, []);
  const down = (e) => { e.preventDefault(); const s = st.current, g = e.timeStamp - (s.at[e.button] ?? -1e9); s.at[e.button] = e.timeStamp; s.clicks++; if (g < 60) s.twice++; if (g < 1000) s.min = Math.min(s.min ?? 1e9, g); setC({ clicks: s.clicks, twice: s.twice, min: s.min, name: DOWNS[e.button] || '' }); };
  const hi = Math.max(ms.rate || 1000, ...hist) * 1.1;
  return html`<div class="two"><section class="col" style="gap:14px"><h2>실제 폴링레이트</h2><div class="probe" ref=${box}><div class="big">${v.now ? Math.round(v.now) : '–'}<small>Hz</small></div><p class="dim">${v.now ? `가장 높았던 값 ${Math.round(v.top)}Hz, 설정 ${ms.rate}Hz` : '이 칸 안에서 마우스를 빠르게 원을 그리며 움직이세요'}</p>
      <svg viewBox="0 0 600 120" preserveAspectRatio="none" aria-hidden="true">${ms.rate && html`<line x1="0" x2="600" y1=${120 - (ms.rate / hi) * 120} y2=${120 - (ms.rate / hi) * 120} stroke="var(--line2)" stroke-dasharray="4 6" vector-effect="non-scaling-stroke"/>`}<path d=${hist.map((h, i) => `${i ? 'L' : 'M'}${((i + 60 - hist.length) / 59) * 600} ${120 - (h / hi) * 120}`).join('')} fill="none" stroke="var(--accent)" stroke-width="2" vector-effect="non-scaling-stroke"/></svg></div>
      <p class="sm dim">Windows가 LOOP에 전달한 움직임을 셉니다. PC가 바쁘면 실제보다 낮게 나올 수 있습니다.</p></section>
    <section class="col" style="gap:14px"><h2>이중 클릭 확인</h2><div class="probe click" ref=${pad} onPointerDown=${down} onMouseUp=${(e) => e.preventDefault()} onContextMenu=${(e) => e.preventDefault()} onAuxClick=${(e) => e.preventDefault()}><div class="big" style=${c.twice ? 'color:#ff8a75' : ''}>${c.twice}<small>번 의심</small></div><p class="dim">${c.clicks ? `${c.clicks}번 눌렀고${c.min != null ? ` 가장 짧은 간격은 ${Math.round(c.min)}ms입니다` : ' 마지막 버튼은 ' + c.name + '입니다'}` : '이 칸을 평소처럼 한 번씩 여러 번 누르세요'}</p></div>
      <div class="row"><p class="sm dim grow">60ms 안에 같은 버튼이 두 번 들어오면 셉니다. 한 번씩 눌렀는데 늘어나면 디바운스를 올리세요.</p><button class="btn quiet" onClick=${() => { Object.assign(st.current, { clicks: 0, twice: 0, at: {}, min: null, top: 0 }); setC({ clicks: 0, twice: 0, min: null, name: '' }); setHist([]); setV({ now: 0, top: 0 }); }}>다시 재기</button></div></section></div>`;
}

const VIEWS = [['dpi', '감도'], ['btn', '버튼'], ['perf', '성능'], ['apps', '앱 연동'], ['macro', '매크로'], ['test', '측정']];
export function Mouse(ctx) {
  const { ms, run } = ctx, [v, setV] = useState('dpi');
  if (!ms || !ms.connected) return html`<div class="head"><h1>마우스</h1></div><div class="card up col" style="max-width:640px"><h2>마우스가 연결되어 있지 않습니다</h2><p class="dim">${(ms && ms.error) || '마우스를 찾는 중입니다'}</p><p class="dim">VXE R1 SE와 SE+를 2.4GHz 수신기나 케이블로 연결하면 설정할 수 있습니다. 블루투스로는 설정할 수 없습니다.</p></div>`;
  const b = ms.battery, View = { dpi: Dpi, btn: Buttons, perf: Perf, apps: Apps, macro: Macros, test: Measure }[v];
  return html`<div class="head"><h1>마우스</h1><${Seg} label="마우스 화면" value=${v} items=${VIEWS} onPick=${setV}/>
      <span class="row end"><button class="btn quiet" onClick=${() => run('msExport').then((ok) => ok && ctx.toast('설정을 파일로 저장했습니다'))}>설정 내보내기</button><button class="btn quiet" onClick=${() => run('msImport').then((ok) => ok && ctx.toast('설정을 불러왔습니다'))}>가져오기</button></span></div>
    <div class="mline"><span class="b">${ms.model}</span><span class="dim">${ms.cable ? '케이블' : '2.4GHz 무선'}</span>${b && html`<span class=${'cell' + (b.level <= 15 && !b.charging ? ' low' : '')}><i style=${`width:${b.level}%`}></i></span><span class="num">${b.level}%</span>${b.charging && html`<span class="dim">충전 중</span>`}`}<span class="dim">펌웨어 ${ms.version}</span>${ms.asleep && html`<span style="color:#ffb46b">잠들어 있습니다. 움직이면 설정할 수 있습니다</span>`}</div>
    <${View} ...${ctx}/>`;
}

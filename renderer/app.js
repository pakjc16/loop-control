import { html, render, useState, useEffect, useRef } from './vendor/preact.js';
import { call, clone, same, uid, fmt, num, FanIcon, Num, Text, Seg, Slide, Check, SensorPick, Chart, COLORS, Spark, spark, feed, seed, Picker, sensorGroups, isLimit } from './ui.js';
import { CurveEditor, interp } from './curve.js';
import { Keyboard } from './keyboard.js';

const TABS = [['home', '장치'], ['cool', '냉각'], ['sensor', '센서'], ['log', '기록'], ['light', '조명'], ['kbd', '키보드'], ['profile', '프로필'], ['widget', '위젯'], ['alarm', '알림'], ['look', '꾸미기'], ['set', '설정']];
const ICON = {
  home: 'M3 11L12 4L21 11V20H14V14H10V20H3Z', cool: 'M3 20V4M3 20H21M6 16C11 16 11 8 20 7', sensor: 'M10 14V5A2 2 0 0 1 14 5V14A4.5 4.5 0 1 1 10 14ZM17 6H21M17 10H20', log: 'M3 13H7L10 5L14 19L17 11H21',
  light: 'M9 21H15M8 14A6.5 6.5 0 1 1 16 14C15 15 15 16 15 17H9C9 16 9 15 8 14Z', profile: 'M4 7H13M17 7H20M4 17H7M11 17H20M15 5V9M9 15V19', widget: 'M3 4H11V11H3ZM15 4H21V11H15ZM3 15H9V20H3ZM13 15H21V20H13Z',
  kbd: 'M3 6H21V18H3ZM7 10H7.1M11 10H11.1M15 10H15.1M17 10H17.1M8 14H16', alarm: 'M5 17H19L17 14V10A5 5 0 0 0 7 10V14ZM10 20H14', look: 'M4 20C8 20 9 18 9 15L18 4L21 7L10 16', set: 'M12 9A3 3 0 1 0 12 15A3 3 0 1 0 12 9M12 2V6M12 18V22M2 12H6M18 12H22M5 5L8 8M16 16L19 19M19 5L16 8M8 16L5 19'
};
const srcValue = (snap, s) => { if (!s || !snap.status) return null; const n = Number(s.slice(4)) - 1; return s.startsWith('temp') ? snap.status.temps[n] : snap.status.soft[n]; };
const srcName = (cfg, s) => { if (!s) return '장치에 저장된 센서'; const n = Number(s.slice(4)); if (s.startsWith('temp')) return cfg.tempNames[n - 1]; const m = cfg.mixers.find((x) => x.slot === n); return m ? m.name : '소프트 센서 ' + n; };

function App() {
  const [cfg, setCfg] = useState(null), [snap, setSnap] = useState(null), [dev, setDev] = useState(null), [draft, setDraft] = useState(null);
  const [tab, setTab] = useState('home'), [sel, setSel] = useState(0), [busy, setBusy] = useState(false), [toasts, setToasts] = useState([]), [kb, setKb] = useState(null), [up, setUp] = useState({ status: 'none' });
  const refs = useRef({});
  refs.current = { dev, draft };
  const toast = (t, bad) => { const id = uid(); setToasts((l) => [...l.slice(-3), { id, t, bad }]); setTimeout(() => setToasts((l) => l.filter((x) => x.id !== id)), bad ? 8000 : 4000); };
  const pick = (s) => (s ? { fans: s.fans, offsets: s.offsets, flowPulses: s.flowPulses, light: s.light } : null);
  const takeDev = (s) => {
    const { dev: old, draft: d } = refs.current;
    setDev(s);
    if (!d || !old || same(d, pick(old))) setDraft(clone(pick(s))); // 편집 중인 내용은 덮어쓰지 않는다
  };
  useEffect(() => {
    call('init').then((r) => { setUp({ ...r.update }); setCfg(r.config); setKb(r.kb); seed().then(() => setSnap(r.snap)); takeDev(r.settings); if (TABS.some((t) => t[0] === r.config.startTab)) setTab(r.config.startTab); });
    window.loop.on('tick', (x) => { feed(x.readings); setSnap(x); }); window.loop.on('update', (u) => setUp({ ...u })); window.loop.on('config', setCfg); window.loop.on('kb', setKb); window.loop.on('settings', takeDev);
    window.loop.on('toast', (t) => toast(t.title + ': ' + t.body, /실패|확인|알림/.test(t.title)));
  }, []);
  useEffect(() => { if (cfg) document.documentElement.style.setProperty('--accent', cfg.accent); if (cfg) { const own = !['wide', 'plain'].includes(cfg.titleFont), font = cfg.titleFont === 'file' ? 'LoopUser' + (cfg.fontFile ? cfg.fontFile.at : '') : cfg.titleFont === 'retro' ? 'Retrosans' : cfg.titleFont, d = document.documentElement.style; d.setProperty('--title', own ? `"${font}", Pretendard` : cfg.titleFont === 'wide' ? 'LoopWide, Pretendard' : 'Pretendard'); d.setProperty('--bignum', own ? `"${font}", LoopNum, Pretendard` : cfg.titleFont === 'wide' ? 'LoopNum, Pretendard' : 'Chakra, Pretendard'); }
    if (cfg) Object.assign(document.documentElement.dataset, { font: ['plain', 'wide'].includes(cfg.titleFont) ? cfg.titleFont : 'own', tone: cfg.tone, glow: cfg.glow ? 'on' : 'off' }); }, [cfg && cfg.accent, cfg && cfg.tone, cfg && cfg.glow, cfg && cfg.titleFont, cfg && cfg.fontFile && cfg.fontFile.at]);
  useEffect(() => { if (cfg && cfg.titleFont === 'file' && cfg.fontFile) call('fontData').then((b) => new FontFace('LoopUser' + cfg.fontFile.at, b).load()).then((f) => document.fonts.add(f)).catch(() => toast('글꼴 파일을 읽지 못해 기본 글꼴로 보여줍니다', true)); }, [cfg && cfg.titleFont, cfg && cfg.fontFile && cfg.fontFile.at]);
  if (!cfg || !snap) return null;

  const run = async (name, arg, ok) => { try { const r = await call(name, arg); if (ok) toast(ok); return r; } catch (e) { toast(e.message, true); return undefined; } };
  const set = (patch) => run('config', patch);
  const setFan = (i, f) => setDraft((d) => ({ ...d, fans: d.fans.map((x, k) => (k === i ? f(clone(x)) : x)) }));
  const base = pick(dev), dirty = !!(draft && base && !same(draft, base));
  const changed = dirty ? draft.fans.filter((f, i) => !same(f, base.fans[i])).length : 0;
  const save = async () => {
    setBusy(true);
    const fans = Object.fromEntries(draft.fans.map((f, i) => [i, f]).filter(([i, f]) => !same(f, base.fans[i])));
    const p = { fans }; for (const k of ['offsets', 'flowPulses', 'light']) if (!same(draft[k], base[k])) p[k] = draft[k];
    try { const r = await call('save', p); const s = (await call('init')).settings; setDev(s); setDraft(clone(pick(s))); toast(r.same ? '바뀐 값이 없습니다' : 'Quadro에 저장했습니다'); } catch (e) { toast(e.message, true); }
    setBusy(false);
  };
  const ctx = { cfg, snap, dev, draft, setDraft, setFan, set, run, toast, sel, setSel, setTab, up, kb };
  const Page = { home: Home, cool: Cooling, sensor: SensorHome, light: Light, kbd: Keyboard, profile: Profiles, widget: Widgets, log: Log, alarm: Alarms, look: Look, set: Settings }[tab];
  const free = ['kbd', 'widget', 'log', 'alarm', 'set', 'profile', 'home', 'look', 'sensor'].includes(tab);
  const note = snap.sim ? '가상 장치로 실행 중입니다. 표시되는 값은 실제 온도가 아닙니다.' : snap.vendor ? 'aquasuite가 실행 중이라 읽기만 합니다. 저장하려면 aquasuite와 Aquacomputer Service를 종료하세요.' : !snap.connected ? snap.error || 'QUADRO에 연결하는 중입니다' : snap.feedError ? snap.feedError + '. 이 센서를 쓰는 팬은 폴백 출력으로 돕니다.' : '';
  return html`<header class="top"><div class="logo">${cfg.appName}</div><span class=${'state' + (snap.live ? ' on' : '')}>${snap.live ? '실시간' : '연결 안 됨'}</span>
      ${['available', 'downloading', 'installing'].includes(up.status) && html`<button class="btn main upd" disabled=${up.status !== 'available'} onClick=${() => run('updateInstall')}>${up.status === 'available' ? `${up.version}으로 업데이트` : up.status === 'downloading' ? `받는 중 ${up.percent}%` : '설치하고 다시 켜는 중'}</button>`}</header>
    <div class="shell"><nav class="tabs" aria-label="화면">${TABS.map(([id, t]) => html`<button class=${id === 'look' ? 'push' : ''} aria-pressed=${tab === id} onClick=${() => setTab(id)}><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d=${ICON[id]} fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/></svg>${t}</button>`)}</nav>
    <div class="body">${note && html`<div class="note">${note}</div>`}
    <main class=${tab === 'home' ? 'full' : tab === 'cool' ? 'fit' : ''}>${free || draft ? html`<${Page} ...${ctx}/>` : html`<h1>QUADRO를 연결하면 설정할 수 있습니다</h1>`}</main>
    ${dirty && html`<div class="bar"><span class="b">${changed ? `팬 ${changed}개 변경됨` : '설정 변경됨'}</span><span class="dim">저장해야 실제 팬에 적용됩니다.</span>
      <button class="btn end" disabled=${busy} onClick=${() => setDraft(clone(base))}>되돌리기</button><button class="btn main" disabled=${busy || snap.vendor || !snap.connected} onClick=${save}>${busy ? (snap.calibrating ? '처음 한 번 확인 중 (15초쯤)' : '저장하는 중') : 'Quadro에 저장'}</button></div>`}</div></div>
    ${snap.connected && !cfg.pumpAsked && html`<${PumpAsk} ...${ctx}/>`}
    <div class="toasts" role="status">${toasts.map((t) => html`<div class=${'toast' + (t.bad ? ' bad' : '')} key=${t.id}>${t.t}</div>`)}</div>`;
}

function PumpAsk({ cfg, set, snap }) {
  const [p, setP] = useState([false, false, false, false]);
  return html`<div class="shade"><div class="dialog" role="dialog" aria-modal="true" aria-label="펌프 채널 확인">
    <h1>펌프가 어디에 꽂혀 있나요?</h1><p class="dim">펌프로 표시한 채널은 폴백 60%, 최소 30% 아래로 내려가지 않게 막습니다. RPM이 유독 높은 채널이 보통 펌프입니다.</p>
    ${p.map((v, i) => html`<${Check} label=${`${i + 1}번 단자`} note=${snap.status ? `지금 ${snap.status.fans[i].rpm} RPM` : ''} value=${v} onSet=${(x) => setP(p.map((q, k) => (k === i ? x : q)))}/>`)}
    <button class="btn main" onClick=${() => set({ pumps: p, pumpAsked: true, fanNames: cfg.fanNames.map((n, i) => (p[i] && /^팬 \d$/.test(n) ? '펌프' : n)), fanKinds: cfg.fanKinds.map((k, i) => (p[i] ? 'pump' : k)) })}>${p.some(Boolean) ? '이대로 확인' : 'Quadro에 펌프 없음'}</button></div></div>`;
}

/* 화면 위쪽을 가로지르는 최근 2분 온도 흐름 */
function Stream({ ids, R, cfg }) {
  const ref = useRef(), [box, setBox] = useState([900, 200]);
  useEffect(() => { const o = new ResizeObserver(([e]) => setBox([Math.max(200, e.contentRect.width), Math.max(60, e.contentRect.height)])); o.observe(ref.current); return () => o.disconnect(); }, []);
  const [w, h] = box, temps = ids.filter((id) => R[id] && R[id].unit === '°C');
  const vals = temps.flatMap((id) => spark.raw(id)).filter((v) => v != null);
  const lo = Math.floor((Math.min(30, ...vals) - 3) / 10) * 10, hi = Math.max(70, Math.ceil((Math.max(...vals, 0) + 5) / 10) * 10), Y = (v) => 2 + (1 - (v - lo) / (hi - lo)) * (h - 4), marks = [];
  for (let v = lo + 10; v < hi; v += hi - lo > 60 ? 20 : 10) marks.push(v);
  return html`<div class="stream" ref=${ref}><svg width=${w} height=${h} role="img" aria-label="최근 2분 온도">
    ${marks.map((v) => html`<path d=${`M0 ${Y(v)}H${w}`} stroke="var(--s3)"/><text x="0" y=${Y(v) - 5} fill="#7d877f" font-family="Chakra" font-weight="500" font-size="13">${v}°</text>`)}
    ${[...temps].reverse().map((id) => { const k = temps.indexOf(id), s = spark(id, w, h, 120, 1, [lo, hi]), c = k ? COLORS[k] : cfg.accent; return s && html`<g key=${id}>${!k && html`<path d=${`${s.d}L${s.last[0]} ${h}L${s.first} ${h}Z`} fill=${c} opacity="0.1"/>`}<path d=${s.d} fill="none" stroke=${c} stroke-width=${k ? 2 : 3} stroke-linejoin="round"/><circle cx=${s.last[0] - 4} cy=${s.last[1]} r="4.5" fill=${c}/></g>`; })}</svg></div>`;
}
function Home({ cfg, snap, draft, setSel, setTab, set, run }) {
  const st = snap.status, R = snap.readings, [edit, setEdit] = useState(false);
  const auto = ['temp1', ...['sim.cpu', ...Object.keys(R).filter((k) => /^lhm:.*(tctl|package|cpu)/i.test(k + R[k].name) && R[k].unit === '°C')].filter((k) => R[k]).slice(0, 1), 'gpu0.temp', 'gpu0.power', 'flow'].filter((k) => R[k]);
  const tiles = cfg.tiles.length ? cfg.tiles : auto, temps = tiles.filter((id) => R[id] && R[id].unit === '°C');
  return html`<div class="home"><section class="readout">
      ${tiles.map((id) => { const x = R[id], k = temps.indexOf(id); return html`<div class="read" key=${id}><span class="nm2">${k >= 0 && html`<i style=${`background:${k ? COLORS[k] : cfg.accent}`}></i>`}${x ? x.name : '신호 없음'}</span><span class="num big">${fmt(x)}<small>${x ? x.unit : ''}</small></span>
        ${edit && html`<button class="btn quiet" aria-label=${'빼기: ' + (x ? x.name : id)} onClick=${() => set({ tiles: tiles.filter((t) => t !== id) })}>빼기</button>`}</div>`; })}
      <div class="end row">${edit && html`<${SensorPick} readings=${R} placeholder="센서 추가" label="타일 추가" onPick=${(id) => !tiles.includes(id) && set({ tiles: [...tiles, id] })}/>`}<button class="btn quiet" onClick=${() => setEdit(!edit)}>${edit ? '완료' : '바꾸기'}</button></div></section>
    <${Stream} ids=${tiles} R=${R} cfg=${cfg}/>
    ${cfg.profiles.length > 0 && html`<div class="modes" role="group" aria-label="프로필">${cfg.profiles.slice(0, 6).map((p) => html`<button aria-pressed=${cfg.activeProfile === p.id} onClick=${() => run('profileApply', p.id, `${p.name} 프로필을 적용했습니다`)}>${p.name}</button>`)}</div>`}
    <section class="rotors" style=${`--n:${cfg.fanOff.filter((x) => !x).length || 1}`}>${[0, 1, 2, 3].map((i) => { if (cfg.fanOff[i]) return null; const f = st && st.fans[i], d = draft && draft.fans[i], t = d && srcValue(snap, d.source), blind = cfg.pumps[i] && f && f.rpm < 30;
      const how = !d ? '' : d.mode === 'fixed' ? `고정 ${Math.round(d.power)}%` : d.mode === 'follow' ? `${cfg.fanNames[d.follow]} 따라가기` : t == null ? '온도 신호 없음' : `${srcName(cfg, d.source)} ${t.toFixed(0)}°`;
      return html`<button key=${i} onClick=${() => { setSel(i); setTab('cool'); }}><div class="spin"><${FanIcon} size="100%" label rpm=${f ? f.rpm : 0} out=${f ? f.out : 0} kind=${cfg.fanKinds[i] === 'fan' && cfg.pumps[i] ? 'pump' : cfg.fanKinds[i]} color=${cfg.fanColors[i]}/></div>
        <span class="who"><span class="wide">${cfg.fanNames[i]}</span><span class="num">${f ? Math.round(f.out) : '–'}%</span></span><span class=${'how' + (d && d.mode !== 'fixed' && d.mode !== 'follow' && t == null ? ' warn' : '')}>${blind ? 'RPM 신호 없음, ' : ''}${how}</span></button>`; })}</section></div>`;
}

const direct = (m) => m.slot && m.inputs.length === 1 && ['max', 'min', 'avg'].includes(m.fn) && !m.offset;
function SourcePick({ cfg, fan, onPick, snap, draft, dev, toast }) {
  const [busy, setBusy] = useState(false), R = snap.readings;
  const mine = cfg.mixers.find((m) => 'soft' + m.slot === fan.source), single = mine && direct(mine);
  const joined = cfg.mixers.filter((m) => m.slot && !direct(m) && m.inputs.length);
  const value = !fan.source ? '' : single ? 's:' + mine.inputs[0] : fan.source;
  const T = snap.status ? snap.status.temps : [], deg = (v) => (v == null ? '신호 없음' : v.toFixed(1) + ' °C');
  const groups = [{ name: 'Quadro에 꽂힌 센서', items: cfg.tempNames.map((n, i) => ({ id: 'temp' + (i + 1), name: n, right: deg(T[i]) })).filter((x, i) => T[i] != null || fan.source === x.id) },
    { name: '합친 온도', items: joined.map((m) => ({ id: 'soft' + m.slot, name: m.name, right: deg(R[m.id] && R[m.id].value) })) },
    ...sensorGroups(R, (id, x) => x.unit === '°C' && !['QUADRO', '계산 센서'].includes(x.group) && (!isLimit(x) || value === 's:' + id)).map((g) => ({ name: g.name, items: g.items.map((x) => ({ ...x, id: 's:' + x.id })) }))];
  const choose = async (v) => {
    if (!v) return;
    if (!v.startsWith('s:')) return onPick(v);
    const id = v.slice(2), have = cfg.mixers.find((m) => direct(m) && m.inputs[0] === id);
    if (have) return onPick('soft' + have.slot);
    const used = new Set([...(draft ? draft.fans : []), ...(dev ? dev.fans : []), ...cfg.profiles.flatMap((p) => p.fans)].map((f) => f.source));
    let list = cfg.mixers.filter((m) => m.inputs.length || used.has('soft' + m.slot)); // 입력 없는 빈 항목은 정리
    const free = () => Array.from({ length: 16 }, (_, k) => k + 1).find((n) => !list.some((m) => m.slot === n) && !used.has('soft' + n));
    if (!free()) list = list.filter((m) => !(m.auto && !used.has('soft' + m.slot)));
    const slot = free();
    if (!slot) return toast('Quadro로 보낼 수 있는 16칸을 모두 쓰고 있습니다', true);
    setBusy(true);
    try { await call('config', { mixers: [...list, { id: 'mix.' + uid(), auto: true, name: R[id].name, inputs: [id], fn: 'max', formula: '', offset: 0, smooth: 5, unit: '°C', slot }] }); onPick('soft' + slot); } catch (e) { toast(e.message, true); }
    setBusy(false);
  };
  const lost = fan.source && fan.source.startsWith('soft') && !mine;
  return html`<div class="f"><span>기준 온도</span><${Picker} label="기준 온도" value=${value} groups=${groups} onPick=${choose} placeholder=${busy ? '연결하는 중' : 'aquasuite에서 쓰던 센서'} empty=${lost ? 'aquasuite에서 쓰던 센서 (값 없음)' : (mine ? mine.name : '') + ' (신호 없음)'}/>
    ${lost && html`<span class="sm">이 센서로는 온도가 오지 않아 지금 폴백 ${fan.limits.fallback}%로 돕니다. 새 온도를 골라주세요.</span>`}</div>`;
}

/* 데이지체인: 한 단자에 묶인 팬이 모두 다시 출발하는 가장 낮은 출력을 사람 눈으로 찾는다 */
function SpinFinder({ fan, name, run, onClose, onFound }) {
  const [level, setLevel] = useState(null), [busy, setBusy] = useState(false);
  const go = async (v) => { setBusy(true); setLevel(v); const r = await run('spinTest', { fan, level: v }); setBusy(false); if (r === undefined) onClose(); };
  const end = async (v) => { setBusy(true); await run('spinEnd'); if (v) onFound(v); onClose(); };
  return html`<div class="shade"><div class="dialog" role="dialog" aria-modal="true" aria-label="최저 속도 찾기"><h1>${name}: 최저 속도 찾기</h1>
    ${level === null ? html`<p>한 단자에 여러 팬을 묶었을 때 하나만 멈추는 걸 막습니다. 팬을 잠깐 멈췄다가 낮은 속도로 다시 켤 테니, 모두 도는지 직접 봐주세요.</p><p class="dim">작업이 끝나면 원래 설정으로 돌아갑니다. 게임이나 무거운 작업은 잠시 꺼두세요.</p><div class="row"><button class="btn main" onClick=${() => go(20)}>20%부터 시작</button><button class="btn quiet" onClick=${onClose}>닫기</button></div>`
    : busy ? html`<p>멈췄다가 <b class="num">${level}%</b>로 다시 켜는 중입니다. 10초쯤 걸립니다.</p>`
    : html`<p style="font-size:18px" class="b"><span class="num">${level}%</span>에서 묶인 팬이 모두 돌고 있나요?</p><div class="row"><button class="btn main" onClick=${() => end(Math.min(100, level + 3))}>모두 돕니다</button>${level < 60 ? html`<button class="btn" onClick=${() => go(level + 5)}>안 도는 팬이 있습니다</button>` : html`<span>60%에서도 안 돌면 배선이나 팬을 확인해 주세요.</span>`}<button class="btn quiet end" onClick=${() => end()}>그만두기</button></div>`}</div></div>`;
}

function Cooling({ setDraft, cfg, snap, draft, setFan, set, sel, setSel, dev, run, toast }) {
  const [spin, setSpin] = useState(false);
  const f = draft.fans[sel], up = (fn) => setFan(sel, (x) => { fn(x); return x; }), pump = cfg.pumps[sel], live = snap.status && snap.status.fans[sel];
  const now = srcValue(snap, f.source);
  const [view, setView] = useState('run');
  return html`<div class="picks" role="group" aria-label="팬 선택">${draft.fans.map((x, i) => !cfg.fanOff[i] && html`<button class="pick" aria-pressed=${sel === i} onClick=${() => setSel(i)}><${FanIcon} size="54" rpm=${snap.status ? snap.status.fans[i].rpm : 0} out=${snap.status ? snap.status.fans[i].out : 0} kind=${cfg.fanKinds[i]} color=${cfg.fanColors[i]}/><span class="grow"><span class="wide">${cfg.fanNames[i]}</span><span class="sm dim" style="display:block">${dev && !same(x, dev.fans[i]) ? '저장 안 됨' : snap.status && snap.status.fans[i].rpm > 30 ? snap.status.fans[i].rpm + ' RPM' : 'RPM 신호 없음'}</span></span><span class="num">${snap.status ? Math.round(snap.status.fans[i].out) : '–'}%</span></button>`)}</div>
    <div class="row" style="margin:18px 0 14px"><${Seg} label="냉각 화면" value=${view} items=${[['run', '평소'], ['boot', '부팅할 때']]} onPick=${setView}/></div>
    ${view === 'boot' ? html`<${Boot} ...${{ dev, toast, cfg, snap, draft, setFan, setDraft, sel, setSel }}/>` : html`<div class="cool">
    <section class="stage col" style="gap:18px"><div class="row wrap"><${Text} label="팬 이름" value=${cfg.fanNames[sel]} width=${150} onSet=${(v) => v && set({ fanNames: cfg.fanNames.map((n, i) => (i === sel ? v.slice(0, 16) : n)) })}/>
      <${Seg} label="제어 방식" value=${f.mode} items=${[['curve', '곡선'], ['target', '목표 온도'], ['fixed', '고정'], ['follow', '다른 팬 따라가기']]} onPick=${(m) => up((x) => { x.mode = m; })}/>
      ${live && html`<span class="end num dim">${live.rpm} RPM · ${live.volt.toFixed(1)}V · ${live.watt.toFixed(1)}W</span>`}</div>
      ${(f.mode === 'curve' || f.mode === 'target') && html`<${SourcePick} cfg=${cfg} snap=${snap} draft=${draft} dev=${dev} toast=${toast} fan=${f} onPick=${(s) => up((x) => { x.source = s; })}/>`}
      ${f.mode === 'curve' && /^soft/.test(f.source || '') && now != null && f.points[f.points.length - 1][0] < 65 && html`<div class="row" style="background:#3a2412;color:#ffd9bd;border-radius:8px;padding:10px 14px"><span class="grow">지금 곡선은 수온처럼 낮은 온도에 맞춰져 있어, CPU나 GPU 온도에 쓰면 거의 항상 빠르게 돕니다.</span><button class="btn" onClick=${() => up((x) => { x.points = [[40, 25], [51.5, 35], [62.5, 52], [74, 75], [85, 100]]; })}>CPU·GPU용 곡선으로</button></div>`}
      ${f.mode === 'curve' && html`<${CurveEditor} key=${sel} fan=${f} now=${now} onPoints=${(p) => up((x) => { x.points = p; })}/>`}
      ${f.mode === 'target' && html`<div class="col" style="padding:20px 0"><${Slide} label="이 온도를 유지" unit="°C" min=${20} max=${90} step=${0.5} value=${f.pid.set} note=${now != null ? `지금 ${now.toFixed(1)}°C` : '온도 신호 없음'} onSet=${(v) => up((x) => { x.pid.set = v; })}/>
        <div class="row wrap"><span class="b">반응 세기</span>${[['p', 'P'], ['i', 'I'], ['d', 'D']].map(([k, t]) => html`<label class="row num" style="gap:6px">${t}<${Num} label=${t} max=${32767} width=${100} value=${f.pid[k]} onSet=${(v) => up((x) => { x.pid[k] = Math.round(v); })}/></label>`)}</div>
        <p class="sm dim">aquasuite에서 쓰던 P·I·D 값을 그대로 읽어 옵니다. 모두 0이면 팬이 반응하지 않습니다.</p></div>`}
      ${f.mode === 'fixed' && html`<div style="padding:40px 0"><${Slide} label="항상 이 출력으로" min=${pump ? 30 : 0} value=${f.power} onSet=${(v) => up((x) => { x.power = v; })}/></div>`}
      ${f.mode === 'follow' && html`<label class="f" style="padding:30px 0">따라갈 팬<select value=${f.follow} onChange=${(e) => up((x) => { x.follow = Number(e.target.value); })}>${cfg.fanNames.map((n, i) => i !== sel && html`<option value=${i}>${n}</option>`)}</select></label>`}
      ${f.mode === 'other' && html`<p>이 프로그램이 모르는 방식입니다. 다른 방식을 고르기 전에는 저장할 수 없습니다.</p>`}
    </section>
    <section class="side col" style="gap:18px"><h2>출력 한계</h2>
      <${Slide} label="최소 출력" min=${pump ? 30 : 0} max=${f.limits.max} value=${f.limits.min} onSet=${(v) => up((x) => { x.limits.min = v; })}/>
      <${Slide} label="최대 출력" min=${pump ? 60 : Math.max(5, f.limits.min)} value=${f.limits.max} onSet=${(v) => up((x) => { x.limits.max = Math.max(v, x.limits.min); })}/>
      <${Slide} label="폴백 출력" note="온도 신호가 없을 때" min=${pump ? 60 : 0} value=${f.limits.fallback} onSet=${(v) => up((x) => { x.limits.fallback = v; })}/>
      <${Check} label="완전히 멈추지 않기" note="최소 출력을 항상 유지합니다" value=${f.limits.holdMin} disabled=${pump} onSet=${(v) => up((x) => { x.limits.holdMin = v; })}/>
      ${!pump && html`<button class="btn" onClick=${() => setSpin(true)}>팬이 다 도는 최저 속도 찾기</button>`}
      ${spin && html`<${SpinFinder} fan=${sel} name=${cfg.fanNames[sel]} run=${run} onClose=${() => setSpin(false)} onFound=${(v) => { up((x) => { x.limits.min = v; x.limits.max = Math.max(v, x.limits.max); x.limits.holdMin = true; x.limits.fallback = Math.max(v, x.limits.fallback); if (x.mode === 'fixed') x.power = Math.max(v, x.power); }); toast(`최소 출력을 ${v}%로 맞췄습니다. 아래에서 저장하세요`); }}/>`}
      <${Check} label="시동 부스트" note="돌기 시작할 때 2초간 100%" value=${f.limits.boost} onSet=${(v) => up((x) => { x.limits.boost = v; })}/>
      <div class="row wrap"><span class="b">설정 복사</span>${cfg.fanNames.map((n, i) => i !== sel && !cfg.pumps[i] && !pump && html`<button class="btn" onClick=${() => setFan(i, (x) => ({ ...clone(f), follow: x.follow === i ? sel : f.follow === i ? sel : f.follow }))}>${n}</button>`)}</div>
    </section></div>`}`;
}

const FN = [['max', '최댓값'], ['min', '최솟값'], ['avg', '평균'], ['diff', '첫째 − 둘째'], ['formula', '직접 계산식']];
function Mixers({ cfg, snap, set, run }) {
  const R = snap.readings;
  const save = (list) => set({ mixers: list }), edit = (id, p) => save(cfg.mixers.map((m) => (m.id === id ? { ...m, ...p } : m)));
  const slots = Array.from({ length: 16 }, (_, i) => i + 1), used = cfg.mixers.map((m) => m.slot);
  const add = (name, inputs, fn = 'max', extra = {}) => save([...cfg.mixers, { id: 'mix.' + uid(), name, inputs, fn, formula: 'max(a, b)', offset: 0, smooth: 5, unit: '°C', slot: slots.find((s) => !used.includes(s)) || 0, ...extra }]);
  const cpu = Object.keys(R).find((k) => k === 'sim.cpu' || (/^lhm:.*(tctl|cpu package|core max)/i.test(k + R[k].name) && R[k].unit === '°C'));
  return html`<div class="row" style="margin-bottom:16px"><p class="dim grow">여러 온도를 하나로 합쳐 팬 기준으로 씁니다. 예를 들어 CPU와 GPU 중 더 뜨거운 쪽에 팬을 맞출 수 있습니다.</p>
      <div class="row end">${cpu && R['gpu0.temp'] && !cfg.mixers.length && html`<button class="btn" onClick=${() => add('CPU·GPU 최고 온도', [cpu, 'gpu0.temp'])}>CPU·GPU 중 높은 쪽으로 만들기</button>`}<button class="btn main" onClick=${() => add('새 센서', [])}>새로 만들기</button></div></div>
    <div class="col">${cfg.mixers.map((m) => html`<div class="card col" key=${m.id}><div class="row wrap"><${Text} label="센서 이름" value=${m.name} width=${210} onSet=${(v) => edit(m.id, { name: v || '이름 없음' })}/>
        <select aria-label="계산 방식" value=${m.fn} onChange=${(e) => edit(m.id, { fn: e.target.value })}>${FN.map(([v, t]) => html`<option value=${v}>${t}</option>`)}</select>
        ${m.fn === 'formula' && html`<${Text} label="계산식" value=${m.formula} width=${230} placeholder="max(a, b) + 2" onSet=${(v) => run('checkFormula', v).then((ok) => ok && edit(m.id, { formula: v }))}/>`}
        <label class="row" style="gap:6px">부드럽게 <${Num} label="평균 시간" min=${1} max=${120} width=${72} value=${m.smooth} onSet=${(v) => edit(m.id, { smooth: Math.round(v) })}/>초</label>
        <label class="row" style="gap:6px">보정 <${Num} label="보정" min=${-50} max=${50} step=${0.5} width=${76} value=${m.offset} onSet=${(v) => edit(m.id, { offset: v })}/></label>
        <select aria-label="보낼 칸" value=${m.slot} onChange=${(e) => edit(m.id, { slot: Number(e.target.value) })}><option value="0">보내지 않음</option>${slots.map((s) => html`<option value=${s} disabled=${s !== m.slot && used.includes(s)}>Quadro ${s}번 칸</option>`)}</select>
        <span class="num end" style="font-size:30px;line-height:1">${fmt(R[m.id])}<span class="dim" style="font-size:16px"> ${m.unit}</span></span><button class="btn quiet" onClick=${() => save(cfg.mixers.filter((x) => x.id !== m.id))}>삭제</button></div>
      <div class="chips">${m.inputs.map((id, i) => html`<span class="chip">${m.fn === 'formula' && html`<span class="num dim">${String.fromCharCode(97 + i)}</span>`}${R[id] ? `${R[id].name} ` : '신호 없음 '}<span class="num">${fmt(R[id])}</span><button aria-label="입력 빼기" onClick=${() => edit(m.id, { inputs: m.inputs.filter((_, k) => k !== i) })}>×</button></span>`)}
        ${m.inputs.length < 8 && html`<${SensorPick} readings=${Object.fromEntries(Object.entries(R).filter(([k]) => !k.startsWith('mix.')))} placeholder="입력 추가" label="입력 추가" onPick=${(id) => id && edit(m.id, { inputs: [...m.inputs, id] })}/>`}</div></div>`)}
    ${!cfg.mixers.length && html`<div class="card dim">아직 만든 것이 없습니다.</div>`}</div>`;
}

function QuadroSensors({ cfg, snap, draft, setDraft, set }) {
  const st = snap.status;
  return draft ? html`<section class="card"><h2 style="margin-bottom:14px">Quadro에 꽂힌 센서</h2><table class="table"><thead><tr><th>이름</th><th>보정</th><th class="r">온도</th></tr></thead><tbody>
      ${cfg.tempNames.map((n, i) => html`<tr><td><${Text} label="센서 이름" value=${n} width=${150} onSet=${(v) => v && set({ tempNames: cfg.tempNames.map((x, k) => (k === i ? v.slice(0, 16) : x)) })}/></td><td><${Num} label="온도 보정" min=${-15} max=${15} step=${0.1} value=${draft.offsets[i]} onSet=${(v) => setDraft((d) => ({ ...d, offsets: d.offsets.map((x, k) => (k === i ? v : x)) }))}/></td><td class="r num" style="font-size:20px">${st && st.temps[i] != null ? st.temps[i].toFixed(1) + '°' : '–'}</td></tr>`)}
      <tr><td>유량계 보정 (펄스/리터)</td><td><${Num} label="유량계 보정" min=${10} max=${1000} value=${draft.flowPulses} onSet=${(v) => setDraft((d) => ({ ...d, flowPulses: Math.round(v) }))}/></td><td class="r num" style="font-size:20px">${st && st.flow ? Math.round(st.flow) + ' L/h' : '–'}</td></tr></tbody></table></section>` : html`<div class="card dim">Quadro를 연결하면 보입니다.</div>`;
}

/* CPU 온도 켜기: 프로그램을 따로 받지 않고 내장 도우미를 한 번 설치한다 */
function HelperCard({ snap, run }) {
  const [busy, setBusy] = useState(false);
  if (snap.sim || (snap.host.helper && !snap.host.old)) return null;
  return html`<div class="card up row" style="margin-bottom:18px;gap:20px"><div class="grow"><h2>${snap.host.old ? '센서 도우미를 새 버전으로 바꿔주세요' : 'CPU와 메인보드 센서가 꺼져 있습니다'}</h2>
    <p class="dim">버튼을 누르고 Windows 권한 창에서 허용하면 켜집니다. 처음 한 번만 하면 되고, 센서용 드라이버(PawnIO) 설치 창이 나오면 설치를 눌러주세요.</p></div>
    <button class="btn main" disabled=${busy} onClick=${async () => { setBusy(true); await run('helperOn', null, '이제 모든 센서를 읽습니다'); setBusy(false); }}>${busy ? '켜는 중' : snap.host.old ? '바꾸기' : '모든 센서 켜기'}</button></div>`;
}

const KIND = { Temperature: '온도', Fan: '팬 속도', Control: '팬 출력', Power: '전력', Voltage: '전압', Current: '전류', Clock: '클럭', Load: '사용률', Level: '수명·잔량', Data: '용량', SmallData: '용량', Throughput: '전송 속도', Factor: '배수', Flow: '유량', TimeSpan: '시간', Energy: '에너지', Timing: '메모리 타이밍', Frequency: '주파수', Humidity: '습도', Noise: '소음', Conductivity: '전도도' };
const BY_UNIT = { '°C': 'Temperature', RPM: 'Fan', '%': 'Load', W: 'Power', V: 'Voltage', 'L/h': 'Flow', MHz: 'Clock', A: 'Current' };
const KINDS_F = [['', '전체'], ['Temperature', '온도'], ['Fan', '팬'], ['Power', '전력'], ['Voltage', '전압'], ['Clock', '클럭'], ['Load', '사용률']];
function AllSensors({ cfg, snap, set, run }) {
  const R = snap.readings, [q, setQ] = useState(''), [kind, setKind] = useState(''), [shut, setShut] = useState({}), [stat, setStat] = useState({});
  useEffect(() => { let on = true; const go = () => call('stats').then((s) => on && setStat(s)).catch(() => {}); go(); const t = setInterval(go, 1000); return () => { on = false; clearInterval(t); }; }, []);
  const tree = new Map(), words = q.trim().toLowerCase(); let count = 0;
  for (const [id, r] of Object.entries(R)) {
    const k = r.kind || BY_UNIT[r.unit] || 'Factor', g = r.group || 'PC';
    if ((kind && k !== kind) || (words && !(r.name + ' ' + (r.orig || '') + ' ' + g + ' ' + (KIND[k] || k)).toLowerCase().includes(words))) continue;
    if (!tree.has(g)) tree.set(g, new Map());
    if (!tree.get(g).has(k)) tree.get(g).set(k, []);
    tree.get(g).get(k).push([id, r]); count++;
  }
  const order = Object.keys(KIND), rename = (id, r, v) => { const n = { ...cfg.sensorNames }; if (!v || v === (r.orig || r.name)) delete n[id]; else n[id] = v.slice(0, 60); set({ sensorNames: n }); };
  return html`<${HelperCard} snap=${snap} run=${run}/><div class="row wrap" style="margin-bottom:14px"><input type="text" aria-label="센서 찾기" placeholder="센서 찾기" style="width:240px" value=${q} onInput=${(e) => setQ(e.target.value)}/><${Seg} label="종류" value=${kind} items=${KINDS_F} onPick=${setKind}/><span class="dim">${count}개</span><button class="btn end" onClick=${() => { setStat({}); run('resetStats', null, '최소·최대·평균을 다시 재기 시작했습니다'); }}>최소·최대 초기화</button></div>
    <div style="overflow:clip"><table class="sens"><colgroup><col style="width:32%"/><col/><col style="width:135px"/><col style="width:100px"/><col style="width:100px"/><col style="width:100px"/><col style="width:54px"/></colgroup>
      <thead><tr><th>센서</th><th>최근 1분</th><th>현재</th><th>최소</th><th>최대</th><th>평균</th><th></th></tr></thead><tbody>
      ${[...tree].map(([g, ks]) => html`<tr class="hw" key=${'g' + g}><td colspan="7"><button aria-expanded=${!shut[g]} onClick=${() => setShut({ ...shut, [g]: !shut[g] })}><span class="dim" style="display:inline-block;width:20px">${shut[g] ? '▸' : '▾'}</span>${g}</button></td></tr>
        ${!shut[g] && [...ks].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0])).map(([k, l]) => html`<tr class="kd" key=${g + k}><td colspan="7">${KIND[k] || k}</td></tr>
          ${l.map(([id, r]) => { const s = stat[id] || [], own = id.startsWith('temp') || id.startsWith('fan') || id.startsWith('mix.') || id === 'flow' || id === 'volt', pin = cfg.tiles.includes(id); return html`<tr class="s" key=${id}><td>${own ? html`<span style="padding-left:17px">${r.name}</span>` : html`<${Text} cls="nm" width="94%" label=${'이름 바꾸기: ' + r.name} value=${r.name} onSet=${(v) => rename(id, r, v)}/>`}</td>
            <td><${Spark} id=${id} unit=${r.unit}/></td><td class="num" style="font-size:17px">${num(r.value, r.unit)} <span class="dim" style="font-size:14px">${r.unit}</span></td>${[0, 1, 2].map((i) => html`<td class="num dim">${num(s[i], r.unit)}</td>`)}
            <td><button class="pin" aria-pressed=${pin} aria-label=${(pin ? '장치 화면에서 빼기: ' : '장치 화면에 고정: ') + r.name} title=${pin ? '장치 화면에서 빼기' : '장치 화면에 고정'} onClick=${() => set({ tiles: pin ? cfg.tiles.filter((x) => x !== id) : [...cfg.tiles, id] })}>${pin ? '★' : '☆'}</button></td></tr>`; })}`)}`)}
      </tbody></table>${!count && html`<p class="dim" style="padding:22px">맞는 센서가 없습니다.</p>`}</div>
    <p class="sm dim" style="margin-top:12px">이름을 누르면 바꿀 수 있고, 별을 누르면 장치 화면에 고정됩니다.</p>`;
}
function SensorHome(ctx) {
  const [v, setV] = useState('all');
  return html`<div class="head"><h1>센서</h1><${Seg} label="센서 화면" value=${v} items=${[['all', '전체 센서'], ['mix', '온도 합치기'], ['quadro', 'Quadro에 꽂힌 센서']]} onPick=${setV}/></div>
    ${v === 'all' ? html`<${AllSensors} ...${ctx}/>` : v === 'mix' ? html`<${Mixers} ...${ctx}/>` : html`<${QuadroSensors} ...${ctx}/>`}`;
}

function Boot({ dev, toast, cfg, snap, draft, setFan, setDraft, sel, setSel }) {
  const f = draft.fans[sel], pump = cfg.pumps[sel], up = (fn) => setFan(sel, (x) => { fn(x); return x; });
  const soft = f.mode !== 'fixed' && f.mode !== 'follow' && !(f.source || '').startsWith('temp'), t = srcValue(snap, f.source);
  const L = f.limits, scaled = (p) => L.min + (p / 100) * (L.max - L.min);
  const run = f.mode === 'fixed' ? f.power : f.mode === 'curve' && t != null ? scaled(interp(f.points, t)) : snap.status ? snap.status.fans[sel].out : 50;
  const Y = (p) => 280 - p * 2.5, early = soft ? L.fallback : run;
  const quiet = () => setDraft((d) => ({ ...d, fans: d.fans.map((x, i) => (cfg.pumps[i] ? x : { ...x, limits: { ...x.limits, fallback: Math.max(35, x.limits.min), max: Math.max(35, x.limits.max), boost: false } })) }));
  return html`<div class="row" style="margin-bottom:16px"><p class="dim grow">Quadro에 저장되어 Windows가 뜨기 전에도 적용됩니다.</p><button class="btn main" onClick=${quiet}>팬 전체 조용하게 (폴백 35%, 부스트 끔)</button></div>
    <div class="cool boot"><section class="stage"><div class="row wrap b" style="gap:22px"><span class="row"><span style="width:24px;height:4px;background:var(--accent)"></span>${cfg.fanNames[sel]} 설정값</span><span class="row dim"><span style="width:24px;border-top:3px dashed #7d8490"></span>폴백 100%일 때</span></div>
      <svg class="curve" viewBox="0 0 760 330" style="margin-top:12px" role="img" aria-label="부팅 단계별 팬 출력">${[0, 50, 100].map((p) => html`<path d=${`M50 ${Y(p)}H740`} stroke="#2a2d33"/><text x="42" y=${Y(p) + 5} text-anchor="end">${p}%</text>`)}<path d="M222 30V280M395 30V280M567 30V280" stroke="#2a2d33"/>
        <path d=${`M50 30H567V${Y(run)}H740`} fill="none" stroke="#7d8490" stroke-width="3" stroke-dasharray="8 7"/><path d=${(L.boost ? `M50 30H86V${Y(early)}` : `M50 ${Y(early)}`) + `H567V${Y(run)}H740`} fill="none" stroke="var(--accent)" stroke-width="5" stroke-linejoin="round"/>
        ${['전원 켜짐', 'Windows 부팅', '로그인', 'LOOP 연결'].map((n, i) => html`<text x=${[136, 308, 481, 653][i]} y="314" text-anchor="middle" style="fill:#eceef1;font-size:15px">${n}</text>`)}</svg></section>
      <section class="side col" style="gap:18px"><h2>${cfg.fanNames[sel]}</h2>
        <${SourcePick} cfg=${cfg} snap=${snap} draft=${draft} dev=${dev} toast=${toast} fan=${f} onPick=${(s) => up((x) => { x.source = s; })}/><p class="sm dim" style="margin-top:-10px">${soft ? 'LOOP가 온도를 보내기 전까지 폴백으로 돕니다.' : '켜자마자 곡선대로 돕니다. 센서가 빠졌을 때만 폴백을 씁니다.'}</p>
        <${Slide} label="폴백 출력" min=${pump ? 60 : 0} step=${5} value=${L.fallback} onSet=${(v) => up((x) => { x.limits.fallback = v; })}/>
        <${Check} label="시동 부스트" note="돌기 시작할 때 2초간 100%" value=${L.boost} onSet=${(v) => up((x) => { x.limits.boost = v; })}/>
        ${pump && html`<p class="sm">펌프 채널이라 폴백을 60% 아래로 내릴 수 없습니다.</p>`}</section></div>`;
}

function Light({ cfg, draft, setDraft, run }) {
  const [name, setName] = useState('');
  return html`<div class="head"><div><h1>조명</h1><p class="dim">RGBpx 밝기와 저장해 둔 조명 설정을 바꿉니다.</p></div></div>
    <div class="two"><section class="card col" style="gap:20px"><${Check} label="조명 켜기" value=${!draft.light.off} onSet=${(v) => setDraft((d) => ({ ...d, light: { ...d.light, off: !v } }))}/>
      <${Slide} label="밝기" value=${Math.min(100, draft.light.brightness)} onSet=${(v) => setDraft((d) => ({ ...d, light: { ...d.light, brightness: v } }))}/></section>
      <section class="card col"><h2>조명 프리셋</h2><p class="dim">지금 Quadro에 들어 있는 효과와 색을 통째로 저장합니다. 효과를 새로 만드는 건 아직 aquasuite에서만 됩니다.</p>
        <div class="row"><input type="text" class="grow" aria-label="프리셋 이름" placeholder="프리셋 이름" value=${name} onInput=${(e) => setName(e.target.value)}/><button class="btn main" onClick=${() => run('lightCapture', name, '지금 조명을 저장했습니다').then(() => setName(''))}>지금 조명 저장</button></div>
        ${cfg.lights.map((l) => html`<div class="row"><span class="b grow">${l.name}</span><button class="btn" onClick=${() => run('lightApply', l.id, '조명을 적용했습니다')}>적용</button><button class="btn quiet" onClick=${() => run('lightDelete', l.id)}>삭제</button></div>`)}</section></div>`;
}

function Profiles({ cfg, set, run, dev }) {
  const [name, setName] = useState(''), P = cfg.profiles;
  const sel = (v, on, empty) => html`<select aria-label="프로필" value=${v || ''} onChange=${(e) => on(e.target.value || null)}><option value="">${empty}</option>${P.map((p) => html`<option value=${p.id}>${p.name}</option>`)}</select>`;
  const keyOf = (e) => { e.preventDefault(); if (e.key === 'Backspace') return ''; if (!/^(F\d+|[A-Za-z0-9])$/.test(e.key) || !(e.ctrlKey || e.altKey)) return null; return [e.ctrlKey && 'Control', e.altKey && 'Alt', e.shiftKey && 'Shift', e.key.toUpperCase()].filter(Boolean).join('+'); };
  return html`<div class="head"><div><h1>프로필</h1><p class="dim">팬 네 개의 설정을 한 묶음으로 저장합니다.</p></div><div class="row end"><button class="btn" onClick=${() => run('profileImport').then((n) => n)}>가져오기</button><button class="btn" disabled=${!P.length} onClick=${() => run('profileExport')}>내보내기</button></div></div>
    <div class="two"><section class="card col"><div class="row"><input type="text" class="grow" aria-label="새 프로필 이름" placeholder="새 프로필 이름" value=${name} onInput=${(e) => setName(e.target.value)}/><button class="btn main" disabled=${!dev} onClick=${() => run('profileSave', { name }, '프로필을 저장했습니다').then(() => setName(''))}>현재 설정으로 만들기</button></div>
      ${P.map((p) => html`<div class="row wrap" key=${p.id} style="border-top:1px solid #24272c;padding-top:12px"><${Text} label="프로필 이름" value=${p.name} width=${150} onSet=${(v) => v && run('profileEdit', { pid: p.id, name: v })}/>
        <input type="text" class="num" readonly style="width:150px" aria-label="단축키" title="Ctrl 또는 Alt와 함께 누르세요. Backspace로 지웁니다" placeholder="단축키 누르기" value=${p.hotkey} onKeyDown=${(e) => { if (e.key === 'Tab') return; const k = keyOf(e); if (k !== null) run('profileEdit', { pid: p.id, hotkey: k }); }}/>
        <span class="row end" style="gap:6px"><button class="btn" disabled=${cfg.activeProfile === p.id} onClick=${() => run('profileApply', p.id, '프로필을 적용했습니다')}>${cfg.activeProfile === p.id ? '사용 중' : '적용'}</button><button class="btn quiet" onClick=${() => run('profileSave', { pid: p.id }, '현재 설정으로 덮어썼습니다')}>덮어쓰기</button><button class="btn quiet" onClick=${() => run('profileDelete', p.id)}>삭제</button></span></div>`)}
      ${!P.length && html`<p class="dim">저장된 프로필이 없습니다.</p>`}</section>
    <section class="card col" style="gap:16px"><${Check} label="프로그램에 따라 자동 전환" note="실행 중인 프로그램을 5초마다 확인합니다. 전환은 최소 1분 간격입니다." value=${cfg.autoOn} onSet=${(v) => set({ autoOn: v })}/>
      ${cfg.autoRules.map((r, i) => html`<div class="row"><${Text} label="실행 파일" value=${r.exe} width="100%" placeholder="Cyberpunk2077.exe" onSet=${(v) => set({ autoRules: cfg.autoRules.map((x, k) => (k === i ? { ...x, exe: v } : x)) })}/>${sel(r.profile, (v) => set({ autoRules: cfg.autoRules.map((x, k) => (k === i ? { ...x, profile: v } : x)) }), '프로필 고르기')}<button class="btn quiet" onClick=${() => set({ autoRules: cfg.autoRules.filter((_, k) => k !== i) })}>삭제</button></div>`)}
      <div class="row"><button class="btn" onClick=${() => set({ autoRules: [...cfg.autoRules, { exe: '', profile: null }] })}>규칙 추가</button><label class="row end">평소에는 ${sel(cfg.defaultProfile, (v) => set({ defaultProfile: v }), '바꾸지 않음')}</label></div></section></div>`;
}

const WT = [['number', '숫자'], ['gauge', '게이지'], ['graph', '그래프'], ['fan', '팬'], ['list', '목록']];
function Widgets({ cfg, snap, set, run }) {
  const [type, setType] = useState('gauge'), [ids, setIds] = useState([]), R = snap.readings, multi = type === 'graph' || type === 'list';
  const choose = (id) => id && setIds(multi ? [...new Set([...ids, id])].slice(0, 8) : [id]);
  const only = type === 'fan' ? Object.fromEntries(Object.entries(R).filter(([k]) => /^fan\d\.rpm$/.test(k))) : R;
  const edit = (id, p) => set({ widgets: cfg.widgets.map((w) => (w.id === id ? { ...w, ...p } : w)) });
  return html`<div class="head"><div><h1>바탕화면 위젯</h1><p class="dim">끌어서 옮기고 모서리로 크기를 바꿉니다. 오른쪽 클릭하면 메뉴가 나옵니다.</p></div></div>
    <div class="two"><section class="card col" style="gap:16px"><h2>새 위젯</h2><${Seg} label="위젯 종류" value=${type} items=${WT} onPick=${(t) => { setType(t); setIds([]); }}/>
      <${SensorPick} readings=${only} value=${multi ? '' : ids[0]} placeholder=${multi ? '센서 추가 (최대 8개)' : '센서 고르기'} onPick=${choose}/>
      ${multi && html`<div class="chips">${ids.map((id) => html`<span class="chip">${R[id] ? R[id].name : id}<button aria-label="빼기" onClick=${() => setIds(ids.filter((x) => x !== id))}>×</button></span>`)}</div>`}
      <button class="btn main" style="align-self:flex-start" disabled=${!ids.length} onClick=${() => run('widgetAdd', { type, sensors: ids }, '바탕화면에 추가했습니다').then(() => setIds([]))}>바탕화면에 추가</button></section>
    <section class="card col"><h2>사용 중인 위젯</h2>${cfg.widgets.map((w) => html`<div class="col" key=${w.id} style="border-top:1px solid #24272c;padding-top:12px"><div class="row"><span class="b">${WT.find((t) => t[0] === w.type)[1]}</span><span class="dim grow" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${w.sensors.map((id) => (R[id] ? R[id].name : '신호 없음')).join(', ')}</span><button class="btn quiet" onClick=${() => set({ widgets: cfg.widgets.filter((x) => x.id !== w.id) })}>삭제</button></div>
        <div class="row wrap" style="gap:20px"><label class="row sm"><input type="checkbox" checked=${w.top} onChange=${(e) => edit(w.id, { top: e.target.checked })}/>항상 위</label><label class="row sm"><input type="checkbox" checked=${w.locked} onChange=${(e) => edit(w.id, { locked: e.target.checked })}/>잠금 (클릭 통과)</label><label class="row sm grow" style="white-space:nowrap">배경<input type="range" style=${`min-width:60px;--p:${w.opacity * 100}%`} min="0" max="1" step="0.05" value=${w.opacity} onChange=${(e) => edit(w.id, { opacity: Number(e.target.value) })}/></label></div></div>`)}
      ${!cfg.widgets.length && html`<p class="dim">아직 위젯이 없습니다.</p>`}</section></div>`;
}

function Log({ cfg, snap, set, run }) {
  const R = snap.readings, [ids, setIds] = useState(() => ['temp1', 'sim.cpu', 'gpu0.temp'].filter((k) => R[k])), [min, setMin] = useState(10);
  return html`<div class="head"><div><h1>기록</h1><p class="dim">최근 24시간을 볼 수 있습니다. LOOP를 끄면 그래프는 지워집니다.</p></div><div class="end"><${Seg} label="기간" value=${min} items=${[[10, '10분'], [60, '1시간'], [360, '6시간'], [1440, '24시간']]} onPick=${setMin}/></div></div>
    <section class="card col"><div class="chips">${ids.map((id, i) => html`<span class="chip"><span style=${`color:${i ? COLORS[i] : cfg.accent}`}>●</span>${R[id] ? R[id].name : '신호 없음'} <span class="num">${fmt(R[id])}${R[id] ? R[id].unit : ''}</span><button aria-label="빼기" onClick=${() => setIds(ids.filter((x) => x !== id))}>×</button></span>`)}${ids.length < 8 && html`<${SensorPick} readings=${R} placeholder="센서 추가" onPick=${(id) => id && !ids.includes(id) && setIds([...ids, id])}/>`}</div>
      ${ids.length ? html`<${Chart} ids=${ids} minutes=${min} axis=${true} accent=${cfg.accent}/>` : html`<p class="dim">볼 센서를 추가하세요.</p>`}</section>
    <section class="card row" style="margin-top:20px"><div class="grow"><${Check} label="CSV 파일로 남기기" note="10초마다 모든 센서를 날짜별 파일에 적습니다" value=${cfg.logCsv} onSet=${(v) => set({ logCsv: v })}/></div><button class="btn" onClick=${() => run('openFolder')}>폴더 열기</button></section>`;
}

function Alarms({ cfg, snap, set }) {
  const R = snap.readings, edit = (id, p) => set({ alarms: cfg.alarms.map((a) => (a.id === id ? { ...a, ...p } : a)) });
  return html`<div class="head"><div><h1>알림</h1><p class="dim">조건이 이어지면 Windows 알림을 띄우고, 원하면 프로필도 바꿉니다. 펌프 멈춤은 항상 감시합니다.</p></div>
      <button class="btn main end" onClick=${() => set({ alarms: [...cfg.alarms, { id: uid(), name: '수온 높음', sensor: R.temp1 ? 'temp1' : '', op: '>', value: 45, delay: 10, on: true, profile: null }] })}>알림 추가</button></div>
    <div class="col">${cfg.alarms.map((a) => html`<div class="card row wrap" key=${a.id} style=${snap.alarms.includes(a.id) ? 'outline:2px solid var(--accent)' : ''}><input type="checkbox" aria-label="사용" checked=${a.on} onChange=${(e) => edit(a.id, { on: e.target.checked })}/><${Text} label="알림 이름" value=${a.name} width=${150} onSet=${(v) => edit(a.id, { name: v || '알림' })}/>
      <${SensorPick} readings=${R} value=${a.sensor} onPick=${(s) => edit(a.id, { sensor: s })}/><select aria-label="조건" value=${a.op} onChange=${(e) => edit(a.id, { op: e.target.value })}><option value=">">보다 높음</option><option value="<">보다 낮음</option></select>
      <${Num} label="기준값" min=${-50} max=${10000} step=${0.5} value=${a.value} onSet=${(v) => edit(a.id, { value: v })}/><span>${R[a.sensor] ? R[a.sensor].unit : ''}</span><label class="row" style="gap:6px"><${Num} label="지속 시간" max=${3600} width=${76} value=${a.delay} onSet=${(v) => edit(a.id, { delay: Math.round(v) })}/>초 이어지면</label>
      <select aria-label="바꿀 프로필" value=${a.profile || ''} onChange=${(e) => edit(a.id, { profile: e.target.value || null })}><option value="">알림만</option>${cfg.profiles.map((p) => html`<option value=${p.id}>${p.name}(으)로 전환</option>`)}</select>
      <button class="btn quiet end" onClick=${() => set({ alarms: cfg.alarms.filter((x) => x.id !== a.id) })}>삭제</button></div>`)}${!cfg.alarms.length && html`<div class="card dim">추가한 알림이 없습니다.</div>`}</div>`;
}

const TONES = [['green', '그린 블랙'], ['neutral', '그래파이트'], ['blue', '딥 블루'], ['black', '완전 검정']];
const KINDS = [['fan', '팬'], ['rad', '라디에이터 팬'], ['pump', '펌프']];
/* 색상 창을 끄는 동안 매번 저장하지 않고 고른 뒤 한 번만 저장한다 */
const Color = ({ value, onSet, label }) => { const ref = useRef(); useEffect(() => { const el = ref.current, f = () => onSet(el.value); el.addEventListener('change', f); return () => el.removeEventListener('change', f); }); return html`<input type="color" ref=${ref} aria-label=${label} title=${label} value=${value}/>`; };
function Look({ cfg, snap, set, run, setTab }) {
  const put = (k, i, v) => set({ [k]: cfg[k].map((x, n) => (n === i ? v : x)) }), st = snap.status, R = snap.readings;
  const shift = (i, d) => { const t = [...cfg.tiles]; [t[i], t[i + d]] = [t[i + d], t[i]]; set({ tiles: t }); };
  return html`<div class="head"><div><h1>꾸미기</h1><p class="dim">바꾸면 바로 적용됩니다. 팬 속도에는 영향이 없습니다.</p></div></div>
    <section class="card"><h2 style="margin-bottom:12px">팬</h2>${cfg.fanNames.map((n, i) => html`<div class="row wrap" key=${i} style="border-top:1px solid #24272c;padding:12px 0;gap:18px"><span class="num dim" style="width:16px">${i + 1}</span>
      <${Text} label=${`${i + 1}번 팬 이름`} value=${n} width=${190} onSet=${(v) => put('fanNames', i, v)}/>
      <div class="row" role="group" aria-label="아이콘" style="gap:6px">${KINDS.map(([k, t]) => html`<button class="kind" title=${t} aria-label=${t} aria-pressed=${cfg.fanKinds[i] === k} onClick=${() => put('fanKinds', i, k)}><${FanIcon} size="46" kind=${k} color=${cfg.fanColors[i]} rpm=${st ? st.fans[i].rpm : 0} out=${st ? st.fans[i].out : 0}/></button>`)}</div>
      <div class="row" style="gap:8px"><${Color} label=${`${i + 1}번 팬 색`} value=${cfg.fanColors[i] || cfg.accent} onSet=${(v) => put('fanColors', i, v)}/><button class="btn quiet" disabled=${!cfg.fanColors[i]} onClick=${() => put('fanColors', i, null)}>강조색 따르기</button></div>
      <label class="row end"><span>${cfg.pumps[i] ? '펌프는 숨길 수 없음' : '화면에 표시'}</span><input type="checkbox" aria-label=${`${i + 1}번 화면에 표시`} checked=${!cfg.fanOff[i]} disabled=${cfg.pumps[i]} onChange=${(e) => put('fanOff', i, !e.target.checked)}/></label></div>`)}
      <p class="sm dim">숨겨도 Quadro에 저장된 속도대로 계속 돕니다. 온도 센서 이름은 <button class="btn quiet" style="min-height:0;padding:0;text-decoration:underline" onClick=${() => setTab('sensor')}>센서 화면</button>에서 바꿉니다.</p></section>
    <div class="two" style="margin-top:20px"><section class="card col" style="gap:20px"><h2>색과 분위기</h2>
      <div class="row wrap"><span class="b grow">강조색</span>${COLORS.slice(0, 6).map((c) => html`<button class="sw" aria-label=${'강조색 ' + c} aria-pressed=${cfg.accent === c} onClick=${() => set({ accent: c })} style=${`background:${c}`}></button>`)}<${Color} label="강조색 직접 고르기" value=${cfg.accent} onSet=${(v) => set({ accent: v })}/></div>
      <div class="row wrap"><span class="b grow">배경</span><${Seg} label="배경" value=${cfg.tone} items=${TONES} onPick=${(t) => set({ tone: t })}/></div>
      <${Check} label="네온 빛 번짐" value=${cfg.glow} onSet=${(v) => set({ glow: v })}/></section>
    <section class="card col" style="gap:20px"><h2>화면</h2>
      <div class="row"><span class="b grow">왼쪽 위 이름</span><${Text} label="프로그램 이름" value=${cfg.appName} width=${170} onSet=${(v) => set({ appName: v })}/></div>
      <div class="row wrap"><span class="b grow">제목 글꼴</span><${Seg} label="제목 글꼴" value=${['retro', 'wide', 'plain', 'file'].includes(cfg.titleFont) ? cfg.titleFont : 'own'} items=${[['retro', '레트로'], ['wide', '넓게'], ['plain', '기본'], ['file', '글꼴 파일'], ['own', '설치된 글꼴']]} onPick=${(v) => (v === 'file' && !cfg.fontFile ? run('fontPick') : set({ titleFont: v === 'own' ? 'DS스테레오 Mild' : v }))}/></div>
      ${cfg.titleFont === 'file' && html`<div class="row"><span class="grow">${cfg.fontFile ? cfg.fontFile.name : '고른 파일 없음'}</span><button class="btn" onClick=${() => run('fontPick')}>다른 파일 고르기</button></div>`}
      ${!['retro', 'wide', 'plain', 'file'].includes(cfg.titleFont) && html`<div class="f"><div class="row"><span class="grow">Windows에 설치된 글꼴 이름</span><${Text} label="글꼴 이름" value=${cfg.titleFont} width=${220} onSet=${(v) => v && set({ titleFont: v })}/></div><span class="sm dim">설정 > 개인 설정 > 글꼴에 나오는 이름 그대로 적으세요. 없는 이름이면 기본 글꼴로 보입니다.</span></div>`}
      <div class="row"><span class="b grow">글자와 화면 크기</span><${Seg} label="크기" value=${cfg.scale} items=${[[0.9, '작게'], [1, '보통'], [1.1, '크게'], [1.25, '더 크게']]} onPick=${(v) => set({ scale: v })}/></div>
      <label class="row"><span class="b grow">열 때 첫 화면</span><select value=${cfg.startTab} onChange=${(e) => set({ startTab: e.target.value })}>${TABS.map(([k, t]) => html`<option value=${k}>${t}</option>`)}</select></label></section></div>
    <section class="card col" style="margin-top:20px"><div class="row"><h2 class="grow">장치 화면 타일</h2>${cfg.tiles.length > 0 && html`<button class="btn quiet" onClick=${() => set({ tiles: [] })}>기본값으로</button>`}</div>
      ${cfg.tiles.map((id, i) => html`<div class="row" key=${id}><span class="grow">${R[id] ? R[id].name : '신호 없음'}</span><button class="btn" aria-label="위로" disabled=${!i} onClick=${() => shift(i, -1)}>↑</button><button class="btn" aria-label="아래로" disabled=${i === cfg.tiles.length - 1} onClick=${() => shift(i, 1)}>↓</button><button class="btn quiet" onClick=${() => set({ tiles: cfg.tiles.filter((x) => x !== id) })}>빼기</button></div>`)}
      ${!cfg.tiles.length && html`<p class="dim">지금은 자동으로 고른 센서를 보여줍니다. 추가하면 직접 고른 것만 나옵니다.</p>`}
      <div><${SensorPick} readings=${R} placeholder="타일 추가" label="장치 화면 타일 추가" onPick=${(id) => id && !cfg.tiles.includes(id) && set({ tiles: [...cfg.tiles, id] })}/></div></section>`;
}

const WHY = { save: '저장 전', profile: '프로필 전환 전', light: '조명 적용 전', 'before-restore': '복원 전', 'before-calibrate': '센서 번호 확인 전', 'before-spin': '최저 속도 찾기 전' };
function Settings({ cfg, snap, set, run, up }) {
  const [ask, setAsk] = useState(null);
  return html`<div class="head"><h1>설정</h1></div><div class="two"><div class="col" style="gap:20px">
    <section class="card col" style="gap:16px"><h2>실행</h2><${Check} label="Windows 시작할 때 실행" note=${cfg.packaged ? '' : '설치판에서만 켤 수 있습니다'} disabled=${!cfg.packaged} value=${cfg.autostart} onSet=${(v) => run('autostart', v)}/><${Check} label="트레이로 조용히 시작" value=${cfg.startHidden} onSet=${(v) => set({ startHidden: v })}/></section>
    <section class="card col" style="gap:14px"><h2>PC 센서</h2><div class="row"><span class="grow">${snap.host.helper ? '모든 센서를 읽고 있습니다' : snap.host.lhm ? 'LibreHardwareMonitor에서 읽고 있습니다' : 'CPU와 메인보드 센서가 꺼져 있습니다'}${snap.host.gpu ? ' · NVIDIA 연결됨' : ''}</span>
      ${snap.host.helper ? (ask === 'helper' ? html`<button class="btn main" onClick=${() => { setAsk(null); run('helperOff', null, '센서 도우미를 지웠습니다'); }}>정말 끄기</button>` : html`<button class="btn" onClick=${() => setAsk('helper')}>끄기</button>`) : html`<button class="btn main" disabled=${snap.sim} onClick=${() => run('helperOn', null, '이제 모든 센서를 읽습니다')}>모든 센서 켜기</button>`}</div>
      <p class="sm dim">LOOP를 지우기 전에 여기서 끄면 센서 도우미까지 깨끗하게 지워집니다.</p></section></div>
    <div class="col" style="gap:20px"><section class="card col" style="gap:12px"><h2>펌프 채널</h2><p class="dim">실제로 펌프가 꽂힌 번호만 켜세요. 켠 채널은 폴백 60%, 최소 30% 아래로 내려가지 않습니다.</p>${cfg.pumps.map((p, i) => html`<${Check} label=${`${i + 1}번: ${cfg.fanNames[i]}`} value=${p} onSet=${(v) => set({ pumps: cfg.pumps.map((x, k) => (k === i ? v : x)) })}/>`)}</section>
    <section class="card col"><h2>설정 백업</h2><p class="dim">Quadro에 쓰기 직전마다 원래 설정을 남깁니다. 맨 아래가 LOOP를 쓰기 전 설정입니다.</p><div style="max-height:300px;overflow:auto"><table class="table"><tbody>${cfg.backups.map((b) => { const m = /^(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)-(\d+)Z_(.+)\.bin$/.exec(b); return html`<tr><td class="num">${m ? new Date(`${m[1]}T${m[2]}:${m[3]}:${m[4]}Z`).toLocaleString('ko-KR') : b}</td><td class="dim">${m ? WHY[m[6]] || m[6] : ''}</td><td class="r">${ask === b ? html`<button class="btn main" onClick=${() => { setAsk(null); run('restore', b, '설정을 되돌렸습니다'); }}>되돌리기 확인</button>` : html`<button class="btn" onClick=${() => setAsk(b)}>되돌리기</button>`}</td></tr>`; })}</tbody></table>${!cfg.backups.length && html`<p class="dim">아직 백업이 없습니다.</p>`}</div></section>
    <section class="card col"><h2>업데이트</h2><div class="row"><span class="grow">지금 버전 ${cfg.version}${up.status === 'latest' ? ', 최신입니다' : up.status === 'available' ? `, 새 버전 ${up.version}이 있습니다` : ''}</span>
      ${up.status === 'available' ? html`<button class="btn main" onClick=${() => run('updateInstall')}>업데이트</button>` : html`<button class="btn" disabled=${up.status === 'downloading' || up.status === 'installing'} onClick=${() => run('updateCheck')}>${up.status === 'downloading' ? `받는 중 ${up.percent}%` : '새 버전 확인'}</button>`}</div>
      <p class="sm dim">업데이트하는 동안 LOOP가 잠깐 꺼집니다. PC 온도를 쓰는 팬은 그사이 폴백 출력으로 돌 수 있습니다.</p></section>
    <p class="sm dim">Aquacomputer와 관련 없는 비공식 프로그램입니다.</p></div></div>`;
}
render(html`<${App}/>`, document.getElementById('app'));

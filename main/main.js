'use strict';
const { app, nativeTheme, BrowserWindow, Tray, Menu, ipcMain, dialog, Notification, nativeImage, screen, shell, globalShortcut } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const P = require('./protocol');
const { Store } = require('./store');
const { HostSensors, pointer, setPointer } = require('./host');
const { Service } = require('./service');
const { compile } = require('./formula');
const { Updater } = require('./updater');
const { Keyboard, HidLink, SimLink, checkScene } = require('./keyboard');
const M = require('./mouse');

const SIM = process.argv.includes('--sim');
const HIDDEN = process.argv.includes('--hidden');
if (process.env.LOOP_DATA) app.setPath('userData', process.env.LOOP_DATA);
if (!app.requestSingleInstanceLock()) app.quit();
app.setAppUserModelId('local.loop.control');

let win, tray, store, host, service, updater, keyboard, mouse, quitting = false;
const widgets = new Map(), simPointer = { accel: true, speed: 10 };
const ICON = path.join(__dirname, '..', 'build', 'icon.png'), TRAY = path.join(__dirname, '..', 'build', 'tray.png');
const SENSOR_DIR = app.isPackaged ? path.join(process.resourcesPath, 'sensor') : path.join(__dirname, '..', 'sensor');
const web = { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true };
const id = () => crypto.randomBytes(5).toString('hex');

function lockDown(w) {
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.webContents.on('will-navigate', (e) => e.preventDefault());
}
/* 문제를 나중에 찾을 수 있게 남기는 짧은 기록 (loop.log, 200KB까지) */
function log(text) {
  try { const f = path.join(store.dir, 'loop.log'); if (fs.existsSync(f) && fs.statSync(f).size > 2e5) fs.renameSync(f, f + '.old'); fs.appendFileSync(f, new Date().toLocaleString('sv') + ' ' + text + '\n'); } catch (_) { /* 기록은 없어도 된다 */ }
}
function send(ch, data) {
  for (const w of [win, ...widgets.values()]) if (w && !w.isDestroyed() && (w.isVisible() || ch !== 'tick')) w.webContents.send(ch, data);
}
/* 창 제목 표시줄을 없애고 최소화/닫기 버튼만 앱 상단 바 색으로 올린다 */
const TONE = { green: '#121513', neutral: '#15171a', blue: '#10151e', black: '#0c0c0c' };
const overlay = () => ({ color: TONE[store.data.tone] || TONE.green, symbolColor: '#c9ced6', height: Math.round(43 * store.data.scale) });
function openMain() {
  if (win && !win.isDestroyed()) { win.show(); win.focus(); return; }
  win = new BrowserWindow({ width: 1360, height: 860, minWidth: 760, minHeight: 560, backgroundColor: '#0d0e10', icon: ICON, title: 'LOOP', autoHideMenuBar: true,
    titleBarStyle: 'hidden', titleBarOverlay: overlay(), show: false, webPreferences: web });
  lockDown(win);
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.webContents.on('did-finish-load', () => { win.webContents.setZoomFactor(store.data.scale); win.setTitle(store.data.appName); });
  win.on('page-title-updated', (e) => e.preventDefault());
  win.once('ready-to-show', () => win.show());
  win.on('close', (e) => { if (!quitting) { e.preventDefault(); win.hide(); } });
}

/* ---------- 바탕화면 위젯 ---------- */
const SIZE = { number: [220, 120], gauge: [200, 210], graph: [360, 190], fan: [200, 220], list: [260, 240] };
function openWidget(w) {
  const area = screen.getDisplayMatching({ x: w.x, y: w.y, width: w.w, height: w.h }).workArea;
  const x = Math.min(Math.max(w.x, area.x), area.x + area.width - 60), y = Math.min(Math.max(w.y, area.y), area.y + area.height - 40);
  const b = new BrowserWindow({ x, y, width: w.w, height: w.h, minWidth: 140, minHeight: 90, frame: false, transparent: true, resizable: !w.locked, movable: !w.locked,
    skipTaskbar: true, alwaysOnTop: !!w.top, focusable: !w.locked, hasShadow: false, maximizable: false, fullscreenable: false, show: false, webPreferences: web });
  lockDown(b);
  b.loadFile(path.join(__dirname, '..', 'renderer', 'widget.html'), { query: { id: w.id } });
  b.once('ready-to-show', () => { b.showInactive(); if (w.locked) b.setIgnoreMouseEvents(true); });
  const save = () => {
    const cur = store.data.widgets.find((q) => q.id === w.id);
    if (!cur || b.isDestroyed()) return;
    const r = b.getBounds();
    Object.assign(cur, { x: r.x, y: r.y, w: r.width, h: r.height });
    clearTimeout(b.saveTimer);
    b.saveTimer = setTimeout(() => store.save(), 400);
  };
  b.on('moved', save); b.on('move', save); b.on('resize', save);
  b.on('closed', () => { if (widgets.get(w.id) === b) widgets.delete(w.id); });
  widgets.set(w.id, b);
}
function syncWidgets() {
  for (const [k, b] of widgets) if (!store.data.widgets.some((w) => w.id === k)) { widgets.delete(k); b.destroy(); }
  for (const w of store.data.widgets) {
    const b = widgets.get(w.id);
    if (!b) { openWidget(w); continue; }
    b.setAlwaysOnTop(!!w.top); b.setIgnoreMouseEvents(!!w.locked); b.setResizable(!w.locked); b.setMovable(!w.locked); b.setFocusable(!w.locked);
  }
}

function publicConfig() { return { ...store.data, version: app.getVersion(), autostart: app.isPackaged ? app.getLoginItemSettings({ args: ['--hidden'] }).openAtLogin : false, packaged: app.isPackaged, backups: store.backups() }; }
function pushConfig() { if (win && !win.isDestroyed()) { win.webContents.setZoomFactor(store.data.scale); win.setTitle(store.data.appName); if (win.setTitleBarOverlay) win.setTitleBarOverlay(overlay()); } send('config', publicConfig()); buildTray(); syncWidgets(); hotkeys(); }
function hotkeys() {
  globalShortcut.unregisterAll();
  for (const p of store.data.profiles) if (p.hotkey) try { globalShortcut.register(p.hotkey, () => service.applyProfile(p.id).then(() => notify('프로필 전환', p.name)).catch((e) => notify('전환 실패', e.message))); } catch (_) { /* 잘못된 단축키 */ }
}
function notify(title, body) { if (Notification.isSupported()) new Notification({ title, body, icon: ICON }).show(); send('toast', { title, body }); }
function buildTray() {
  if (!tray) return;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'LOOP 열기', click: openMain }, { type: 'separator' },
    ...store.data.profiles.map((p) => ({ label: p.name, type: 'radio', checked: store.data.activeProfile === p.id, click: () => service.applyProfile(p.id).catch((e) => notify('전환 실패', e.message)) })),
    { type: 'separator' },
    { label: '위젯 잠금 모두 풀기', click: () => { store.data.widgets.forEach((w) => { w.locked = false; }); store.save(); pushConfig(); } },
    { label: '끝내기 (팬은 폴백으로 전환)', click: () => { quitting = true; app.quit(); } }
  ]));
}

/* ---------- 화면에서 오는 요청 ---------- */
const str = (v, n = 60) => String(v == null ? '' : v).slice(0, n);
const api = {
  init: () => ({ config: publicConfig(), settings: service.settings, snap: service.snapshot(), update: updater.state, kb: keyboard.state(), mouse: mouse.state() }),
  save: (p) => service.prepare(p.fans).then(() => service.write({ fans: p.fans, offsets: p.offsets, flowPulses: p.flowPulses, light: p.light }, 'save')).then((r) => { if (p.fans && !r.same) { store.set({ activeProfile: null }); pushConfig(); } return r; }),
  config: (patch) => {
    const allow = ['fanNames', 'tempNames', 'pumps', 'pumpAsked', 'mixers', 'autoRules', 'autoOn', 'defaultProfile', 'alarms', 'widgets', 'tiles', 'lhmUrl', 'lhmPath', 'startHidden', 'logCsv', 'accent', 'fanKinds', 'fanColors', 'fanOff', 'appName', 'tone', 'scale', 'glow', 'startTab', 'sensorNames', 'titleFont', 'fontAll', 'kb', 'ms'];
    const p = Object.fromEntries(Object.entries(patch).filter(([k]) => allow.includes(k)));
    if (p.lhmUrl && !/^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?\//.test(p.lhmUrl)) throw new Error('이 PC의 주소(127.0.0.1)만 쓸 수 있습니다');
    if (p.accent && !/^#[0-9a-f]{6}$/i.test(p.accent)) throw new Error('색상 형식이 다릅니다');
    if (p.fanNames) p.fanNames = [0, 1, 2, 3].map((i) => str(p.fanNames[i], 16).trim() || '팬 ' + (i + 1));
    if (p.fanColors && !p.fanColors.every((c) => c === null || /^#[0-9a-f]{6}$/i.test(c))) throw new Error('색상 형식이 다릅니다');
    if (p.fanKinds && !p.fanKinds.every((k) => ['fan', 'rad', 'pump'].includes(k))) throw new Error('알 수 없는 아이콘입니다');
    if (p.fanOff) p.fanOff = p.fanOff.map((v, i) => !!v && !(p.pumps || store.data.pumps)[i]); // 펌프는 숨길 수 없다
    if (p.pumps) p.fanOff = (p.fanOff || store.data.fanOff).map((v, i) => v && !p.pumps[i]);
    if (p.titleFont != null && !/^[\p{L}\p{N} _.()-]{1,50}$/u.test(p.titleFont)) throw new Error('글꼴 이름에 쓸 수 없는 글자가 있습니다');
    if (p.fontAll != null) p.fontAll = !!p.fontAll;
    if (p.kb) p.kb = { on: !!p.kb.on, alarm: !!p.kb.alarm, idle: checkScene(p.kb.idle), rules: (Array.isArray(p.kb.rules) ? p.kb.rules : []).slice(0, 50).map((r) => ({ id: str(r.id, 20), exe: str(r.exe, 100).trim(), scene: checkScene(r.scene) })).filter((r) => r.scene) };
    if (p.ms) p.ms = M.checkRules(p.ms, store.data.ms);
    if (p.appName != null) p.appName = str(p.appName, 14).trim() || 'LOOP';
    if (p.scale != null) p.scale = Math.min(1.3, Math.max(0.8, Number(p.scale) || 1));
    if (p.mixers) {
      const slots = p.mixers.map((m) => m.slot).filter(Boolean);
      if (new Set(slots).size !== slots.length) throw new Error('같은 칸을 두 센서가 쓰고 있습니다');
      p.mixers.forEach((m) => { if (m.fn === 'formula') compile(m.formula); });
    }
    store.set(p); pushConfig();
  },
  checkFormula: (t) => { compile(t); return true; },
  profileSave: ({ name, pid }) => {
    if (!service.settings) throw new Error('QUADRO가 연결되어 있지 않습니다');
    const fans = structuredClone(service.settings.fans);
    if (fans.some((f) => f.mode === 'other')) throw new Error('이 프로그램이 모르는 제어 방식이 있어 프로필로 저장할 수 없습니다');
    const list = store.data.profiles, old = list.find((x) => x.id === pid);
    const np = old ? Object.assign(old, { fans }) : { id: id(), name: str(name, 24) || '새 프로필', fans, hotkey: '' };
    if (!old) list.push(np);
    store.set({ profiles: list, activeProfile: np.id }); pushConfig(); return np.id;
  },
  profileEdit: ({ pid, name, hotkey }) => {
    const p = store.data.profiles.find((x) => x.id === pid); if (!p) return;
    if (name != null) p.name = str(name, 24); if (hotkey != null) p.hotkey = str(hotkey, 40);
    store.save(); pushConfig();
  },
  profileDelete: (pid) => {
    const d = store.data;
    store.set({ profiles: d.profiles.filter((p) => p.id !== pid), autoRules: d.autoRules.filter((r) => r.profile !== pid), defaultProfile: d.defaultProfile === pid ? null : d.defaultProfile,
      activeProfile: d.activeProfile === pid ? null : d.activeProfile, alarms: d.alarms.map((a) => (a.profile === pid ? { ...a, profile: null } : a)) });
    pushConfig();
  },
  profileApply: (pid) => service.applyProfile(pid),
  profileExport: async () => {
    const r = await dialog.showSaveDialog(win, { defaultPath: 'loop-profiles.json', filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (!r.canceled) fs.writeFileSync(r.filePath, JSON.stringify({ loop: 1, profiles: store.data.profiles }, null, 1));
    return !r.canceled;
  },
  profileImport: async () => {
    const r = await dialog.showOpenDialog(win, { filters: [{ name: 'JSON', extensions: ['json'] }], properties: ['openFile'] });
    if (r.canceled) return 0;
    const j = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8'));
    if (j.loop !== 1 || !Array.isArray(j.profiles)) throw new Error('LOOP 프로필 파일이 아닙니다');
    const add = j.profiles.map((p) => { if (!Array.isArray(p.fans) || p.fans.length !== 4) throw new Error('프로필 내용이 잘못되었습니다'); p.fans.forEach((f, i) => P.validateFan(f, i)); return { id: id(), name: str(p.name, 24), fans: p.fans, hotkey: '' }; });
    store.set({ profiles: [...store.data.profiles, ...add] }); pushConfig(); return add.length;
  },
  widgetAdd: ({ type, sensors }) => {
    if (!SIZE[type]) throw new Error('알 수 없는 위젯');
    const n = store.data.widgets.length, a = screen.getPrimaryDisplay().workArea;
    store.data.widgets.push({ id: id(), type, sensors: (sensors || []).slice(0, 8).map((s) => str(s, 200)), x: a.x + a.width - SIZE[type][0] - 24 - (n % 3) * 30, y: a.y + 24 + (n % 6) * 60, w: SIZE[type][0], h: SIZE[type][1], opacity: 0.85, top: true, locked: false });
    store.save(); pushConfig();
  },
  widgetMenu: (_, e) => {
    const w = [...widgets].find(([, b]) => !b.isDestroyed() && b.webContents === e.sender); if (!w) return;
    const cur = store.data.widgets.find((q) => q.id === w[0]);
    const flip = (k) => () => { cur[k] = !cur[k]; store.save(); pushConfig(); };
    Menu.buildFromTemplate([
      { label: '항상 위에 두기', type: 'checkbox', checked: !!cur.top, click: flip('top') },
      { label: '잠그기 (클릭 통과, 해제는 LOOP에서)', click: flip('locked') },
      { label: '투명도', submenu: [1, 0.85, 0.6, 0.35, 0].map((o) => ({ label: o ? Math.round(o * 100) + '%' : '배경 없음', type: 'radio', checked: cur.opacity === o, click: () => { cur.opacity = o; store.save(); pushConfig(); } })) },
      { type: 'separator' }, { label: 'LOOP 열기', click: openMain },
      { label: '위젯 지우기', click: () => { store.set({ widgets: store.data.widgets.filter((q) => q.id !== cur.id) }); pushConfig(); } }
    ]).popup({ window: w[1] });
  },
  lightCapture: (name) => { if (!service.raw) throw new Error('QUADRO가 연결되어 있지 않습니다'); store.data.lights.push({ id: id(), name: str(name, 24) || '조명', firmware: service.status && service.status.firmware, data: P.lightBlock(service.raw).toString('base64') }); store.save(); pushConfig(); },
  lightApply: (lid) => {
    const l = store.data.lights.find((x) => x.id === lid); if (!l) throw new Error('조명 프리셋이 없습니다');
    if (!service.status || l.firmware !== service.status.firmware) throw new Error('저장할 때와 펌웨어 버전이 달라 적용하지 않았습니다');
    return service.write({ lightBlock: Buffer.from(l.data, 'base64') }, 'light');
  },
  lightDelete: (lid) => { store.set({ lights: store.data.lights.filter((l) => l.id !== lid) }); pushConfig(); },
  series: ({ ids, minutes }) => service.series(ids.slice(0, 8), Math.min(1440, minutes)),
  calibrate: (fan) => service.calibrate(fan),
  restore: (name) => service.restore(name).then(pushConfig),
  kbKey: ({ i, code }) => keyboard.setKey(i, code),
  kbReset: () => keyboard.resetKeys(),
  kbLight: (l) => keyboard.setLight(l),
  kbOptions: (v) => keyboard.setOptions(v),
  kbUnlock: () => keyboard.startUnlock(),
  kbMacro: async ({ n, steps }) => { if (!Array.isArray(steps)) throw new Error('잘못된 매크로입니다'); await keyboard.saveMacro(n, steps); return true; },
  kbPreview: (scene) => { if (!keyboard.connected) throw new Error('키보드가 연결되어 있지 않습니다'); keyboard.preview = { scene: { ...checkScene(scene), name: '미리보기' }, until: Date.now() + 5000 }; },
  kbExport: async () => {
    const data = keyboard.backup(), r = await dialog.showSaveDialog(win, { defaultPath: 'm75-settings.json', filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (!r.canceled) fs.writeFileSync(r.filePath, JSON.stringify(data));
    return !r.canceled;
  },
  kbImport: async () => {
    const r = await dialog.showOpenDialog(win, { filters: [{ name: 'JSON', extensions: ['json'] }], properties: ['openFile'] });
    return r.canceled ? null : keyboard.restore(JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8')));
  },
  msSet: (p) => mouse.set(p || {}),
  msButton: ({ i, f }) => mouse.setButton(i, f),
  msButtonsReset: () => mouse.resetButtons(),
  msMacro: async ({ n, steps }) => { if (!Array.isArray(steps)) throw new Error('잘못된 매크로입니다'); await mouse.saveMacro(n, steps); return true; },
  msRestoreFirst: () => mouse.restoreFirst(),
  msExport: async () => {
    if (!mouse.connected) throw new Error('마우스가 연결되어 있지 않습니다');
    const data = mouse.backup(), r = await dialog.showSaveDialog(win, { defaultPath: 'mouse-settings.json', filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (!r.canceled) fs.writeFileSync(r.filePath, JSON.stringify(data));
    return !r.canceled;
  },
  msImport: async () => {
    const r = await dialog.showOpenDialog(win, { filters: [{ name: 'JSON', extensions: ['json'] }], properties: ['openFile'] });
    if (r.canceled) return false;
    await mouse.restore(JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8'))); return true;
  },
  pointer: () => (SIM ? simPointer : pointer()),
  pointerSet: (p) => (SIM ? Object.assign(simPointer, p) : setPointer(p || {})),
  /* 글꼴 파일은 이 PC의 LOOP 폴더로만 복사한다. 재배포를 막은 글꼴도 쓸 수 있게 앱에는 넣지 않는다 */
  fontPick: async () => {
    const r = await dialog.showOpenDialog(win, { title: '글꼴 파일 고르기', filters: [{ name: '글꼴', extensions: ['otf', 'ttf', 'woff2'] }], properties: ['openFile'] });
    if (r.canceled) return false;
    const src = r.filePaths[0], data = fs.readFileSync(src);
    if (data.length > 30e6 || !['OTTO', 'true', 'wOF2', '\0\x01\0\0'].includes(data.subarray(0, 4).toString('latin1'))) throw new Error('쓸 수 있는 글꼴 파일이 아닙니다');
    fs.writeFileSync(path.join(store.dir, 'title-font'), data);
    store.set({ titleFont: 'file', fontFile: { name: str(path.parse(src).name, 60), at: Date.now() } }); pushConfig(); return true;
  },
  fontData: () => fs.readFileSync(path.join(store.dir, 'title-font')),
  openFolder: () => shell.openPath(store.dir),
  updateCheck: async () => { await updater.check(); return updater.state; },
  updateInstall: () => updater.install(),
  stats: () => service.stats(),
  recent: () => service.recent(),
  resetStats: () => service.resetStats(),
  spinTest: ({ fan, level }) => service.spinTest(fan, level),
  spinEnd: () => service.spinEnd(),
  helperOn: () => { if (process.platform !== 'win32') throw new Error('Windows에서만 켤 수 있습니다'); return host.installHelper(SENSOR_DIR, process.execPath); },
  helperOff: () => host.removeHelper(SENSOR_DIR),
  autostart: (on) => { if (!app.isPackaged) throw new Error('설치판에서만 쓸 수 있습니다'); app.setLoginItemSettings({ openAtLogin: !!on, args: ['--hidden'] }); pushConfig(); },
  pickLhm: async () => { const r = await dialog.showOpenDialog(win, { filters: [{ name: 'LibreHardwareMonitor', extensions: ['exe'] }], properties: ['openFile'] }); if (!r.canceled) { store.set({ lhmPath: r.filePaths[0] }); host.startLhm(); pushConfig(); } }
};
ipcMain.handle('api', async (e, name, arg) => {
  if (!e.senderFrame || !e.senderFrame.url.startsWith('file:') || !Object.hasOwn(api, name)) return { error: '허용되지 않은 요청' };
  try { return { ok: await api[name](arg, e) }; } catch (err) { return { error: err.message }; }
});

app.on('second-instance', openMain);
app.on('window-all-closed', () => {});
app.on('before-quit', (e) => {
  quitting = true;
  if (service && service.spin) { e.preventDefault(); const t = service.spin; service.spinEnd().catch(() => { service.spin = null; }).finally(() => { if (service.spin === t) service.spin = null; app.quit(); }); }
});
app.on('will-quit', () => { globalShortcut.unregisterAll(); if (keyboard) keyboard.stop(); if (mouse) mouse.stop(); if (service) service.stop(); if (store) store.save(); });
app.whenReady().then(async () => {
  nativeTheme.themeSource = 'dark';
  store = new Store(app.getPath('userData'));
  host = new HostSensors(() => store.data);
  const { SimDevice } = require('./sim'), { QuadroDevice } = require('./device');
  const simDev = SIM && new SimDevice();
  service = new Service({ store, host, sim: SIM, makeDevice: () => (SIM ? simDev : new QuadroDevice()) });
  const simKb = SIM && new SimLink();
  keyboard = new Keyboard({ store, makeLink: () => (SIM ? simKb : new HidLink()) });
  if (process.argv.includes('--sim-stuck')) simDev.readRaw = () => new Promise(() => {}); // 시험용: Quadro가 답하지 않는 상황
  const simMs = SIM && new M.SimLink();
  mouse = new M.Mouse({ store, list: () => (SIM ? [simMs] : M.HidLink.list().map((d) => new M.HidLink(d))) });
  service.extra = () => mouse.readings();
  if (SIM) global.loopTest = { keyboard, service, link: simKb, mouse, mouseLink: simMs };
  log(`LOOP ${app.getVersion()} 시작${HIDDEN ? ' (트레이)' : ''}`);
  let seen = ''; const note = () => { const s = (keyboard.connected ? '키보드 연결' : '키보드 없음: ' + (keyboard.error || '여는 중')) + ', 장면: ' + ((keyboard.scene && keyboard.scene.name) || '원래 효과'); if (s !== seen) { seen = s; log(s); } };
  keyboard.on('state', () => { note(); send('kb', keyboard.state()); });
  keyboard.on('trouble', (m) => log('키보드 오류: ' + m));
  let last = ''; mouse.on('state', () => { const s = mouse.connected ? `마우스 연결: ${mouse.info.model} ${mouse.info.version}, 장면: ${(mouse.applied && mouse.applied.name) || '평소 설정'}` : '마우스 없음: ' + mouse.error; if (s !== last) { last = s; log(s); } send('mouse', mouse.state()); });
  mouse.on('trouble', (m) => log('마우스 오류: ' + m));
  mouse.on('low', (v) => notify('마우스 배터리 ' + v + '%', '케이블을 꽂아 충전하세요'));
  service.on('tick', () => send('tick', service.snapshot()));
  keyboard.start(() => ({ readings: service.readings, alarms: service.activeAlarms(), procs: service.procs }));
  mouse.start(() => ({ procs: service.procs }));
  service.on('settings', () => send('settings', service.settings));
  service.on('config', pushConfig);
  service.on('alarm', (a, detail) => notify(a.builtin ? '펌프 확인 필요' : '알림: ' + a.name, detail));
  service.on('notice', (m) => notify('LOOP', m));
  tray = new Tray(nativeImage.createFromPath(TRAY));
  tray.setToolTip('LOOP'); tray.on('click', openMain);
  if (!SIM) host.startLhm();
  updater = new Updater({ packaged: app.isPackaged && !SIM, version: app.getVersion(), beforeInstall: () => service.spinEnd() });
  updater.on('change', (s) => { send('update', s); if (s.status === 'available' && s.version !== updater.told) { updater.told = s.version; if (!win || !win.isVisible()) notify('새 버전 ' + s.version, 'LOOP를 열고 업데이트 버튼을 누르세요'); } });
  setTimeout(() => updater.check(true), 8000);
  setInterval(() => updater.check(true), 6 * 3600 * 1000);
  await Promise.race([new Promise((r) => setTimeout(r, 3000)), service.start().catch((e) => log('Quadro 오류: ' + e.message))]); // 여기서 막혀도 메뉴와 창은 떠야 한다
  buildTray(); syncWidgets(); hotkeys();
  if (!(HIDDEN && store.data.startHidden)) openMain();
});

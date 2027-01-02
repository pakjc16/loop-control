'use strict';
const fs = require('fs');
const path = require('path');
const DEFAULTS = {
  v: 3,
  fanNames: ['팬 1', '팬 2', '팬 3', '팬 4'], tempNames: ['수온', '온도 2', '온도 3', '온도 4'],
  pumps: [false, false, false, false], pumpAsked: false, softBase: null,
  mixers: [], profiles: [], autoRules: [], autoOn: false, defaultProfile: null, activeProfile: null,
  alarms: [], widgets: [], lights: [], tiles: [],
  lhmUrl: 'http://127.0.0.1:8085/data.json', lhmPath: '', startHidden: true, logCsv: false,
  fanKinds: ['fan', 'fan', 'fan', 'fan'], fanColors: [null, null, null, null], fanOff: [false, false, false, false],
  appName: 'LOOP', tone: 'green', scale: 1, glow: true, startTab: 'home', titleFont: 'retro', fontFile: null, fontAll: false, sensorNames: {}, kb: { on: false, rules: [], idle: null, alarm: true }, ms: { on: false, rules: [], base: null, look: 'black' }, pumpSeen: [false, false, false, false], accent: '#3dff6e'
};
class Store {
  constructor(dir) { this.dir = dir; this.file = path.join(dir, 'config.json'); fs.mkdirSync(path.join(dir, 'backups'), { recursive: true }); this.load(); }
  load() {
    this.data = structuredClone(DEFAULTS);
    if (!fs.existsSync(this.file)) return;
    try { Object.assign(this.data, JSON.parse(fs.readFileSync(this.file, 'utf8')));
      if (this.data.v < 2) { if (this.data.accent === '#ff7a2b') this.data.accent = DEFAULTS.accent; this.data.v = 2; } // 옛 기본색(주황) 교체
      if (this.data.v < 3) { if (this.data.titleFont === 'wide') this.data.titleFont = DEFAULTS.titleFont; this.data.v = 3; } // 옛 기본 제목 글꼴 교체
    }
    catch (_) { fs.copyFileSync(this.file, this.file + '.broken'); }
  }
  save() {
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 1));
    fs.renameSync(tmp, this.file);
  }
  set(patch) { for (const k of Object.keys(patch)) if (k in DEFAULTS) this.data[k] = patch[k]; this.save(); }
  backup(raw, why) {
    const name = new Date().toISOString().replace(/[:.]/g, '-') + '_' + why + '.bin';
    fs.writeFileSync(path.join(this.dir, 'backups', name), raw);
    const all = this.backups();
    // 맨 처음 백업(원래 aquasuite 설정)은 항상 남긴다
    for (const b of all.slice(60, -1)) fs.unlinkSync(path.join(this.dir, 'backups', b));
  }
  backups() { return fs.readdirSync(path.join(this.dir, 'backups')).filter((f) => f.endsWith('.bin')).sort().reverse(); }
  readBackup(name) {
    if (!this.backups().includes(name)) throw new Error('없는 백업입니다');
    return fs.readFileSync(path.join(this.dir, 'backups', name));
  }
}
module.exports = { Store, DEFAULTS };

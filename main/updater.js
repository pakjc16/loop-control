'use strict';
/* GitHub 릴리스에서 새 버전을 찾고, 사용자가 버튼을 누르면 받아서 설치하고 다시 켠다 */
const { EventEmitter } = require('events');
class Updater extends EventEmitter {
  constructor({ packaged, version, lib, beforeInstall }) {
    super();
    this.state = { status: 'none', version: null, percent: 0, error: null, current: version };
    this.packaged = packaged; this.beforeInstall = beforeInstall || (async () => {});
    if (!packaged) return;
    const u = (this.u = lib || require('electron-updater').autoUpdater);
    u.autoDownload = false; u.autoInstallOnAppQuit = false; u.allowDowngrade = false; u.logger = null;
    u.on('update-available', (i) => this.set({ status: 'available', version: i.version, error: null }));
    u.on('update-not-available', () => this.set({ status: 'latest', error: null }));
    u.on('download-progress', (p) => this.set({ status: 'downloading', percent: Math.round(p.percent) }));
    u.on('error', () => {}); // 호출한 쪽에서 처리한다
  }
  set(p) { Object.assign(this.state, p); this.emit('change', this.state); }
  async check(quiet) {
    if (!this.packaged) { if (quiet) return; throw new Error('설치판에서만 업데이트할 수 있습니다'); }
    if (this.state.status === 'downloading' || this.state.status === 'installing') return;
    try { await this.u.checkForUpdates(); }
    catch (e) { if (quiet) return; throw new Error('업데이트를 확인하지 못했습니다. 인터넷 연결을 확인하세요'); }
  }
  async install() {
    if (!this.packaged || this.state.status !== 'available') throw new Error('받을 새 버전이 없습니다');
    this.set({ status: 'downloading', percent: 0 });
    try { await this.u.downloadUpdate(); await this.beforeInstall(); }
    catch (e) { this.set({ status: 'available' }); throw new Error('새 버전을 받지 못했습니다. 잠시 뒤 다시 눌러주세요'); }
    this.set({ status: 'installing' });
    this.u.quitAndInstall(true, true); // 창 없이 설치하고 다시 실행
  }
}
module.exports = { Updater };

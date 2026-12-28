'use strict';
/* 실제 QUADRO 연결: 상태/설정은 HID(node-hid), 소프트 센서 전송은 WinUSB(koffi로 Windows API 호출). */
const P = require('./protocol');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class WinUsbPipe {
  constructor() { this.file = null; this.usb = null; }

  static api() {
    if (WinUsbPipe._api) return WinUsbPipe._api;
    const koffi = require('koffi');
    const setup = koffi.load('setupapi.dll');
    const k32 = koffi.load('kernel32.dll');
    const wu = koffi.load('winusb.dll');
    koffi.struct('LOOP_IFDATA', { cbSize: 'uint32', guid: koffi.array('uint8', 16), flags: 'uint32', reserved: 'uintptr' });
    WinUsbPipe._api = {
      size: koffi.sizeof('LOOP_IFDATA'),
      getClassDevs: setup.func('intptr __stdcall SetupDiGetClassDevsW(uint8 *guid, str16 e, intptr hwnd, uint32 flags)'),
      enumIf: setup.func('int __stdcall SetupDiEnumDeviceInterfaces(intptr set, void *info, uint8 *guid, uint32 index, _Inout_ LOOP_IFDATA *data)'),
      detail: setup.func('int __stdcall SetupDiGetDeviceInterfaceDetailW(intptr set, LOOP_IFDATA *data, uint8 *detail, uint32 size, _Out_ uint32 *need, void *info)'),
      destroy: setup.func('int __stdcall SetupDiDestroyDeviceInfoList(intptr set)'),
      create: k32.func('intptr __stdcall CreateFileW(str16 name, uint32 access, uint32 share, void *sec, uint32 disp, uint32 flags, intptr tmpl)'),
      close: k32.func('int __stdcall CloseHandle(intptr h)'),
      lastError: k32.func('uint32 __stdcall GetLastError()'),
      init: wu.func('int __stdcall WinUsb_Initialize(intptr file, _Out_ intptr *usb)'),
      free: wu.func('int __stdcall WinUsb_Free(intptr usb)'),
      desc: wu.func('int __stdcall WinUsb_GetDescriptor(intptr usb, uint8 type, uint8 index, uint16 lang, uint8 *buf, uint32 len, _Out_ uint32 *got)'),
      policy: wu.func('int __stdcall WinUsb_SetPipePolicy(intptr usb, uint8 pipe, uint32 type, uint32 len, uint32 *value)'),
      write: wu.func('int __stdcall WinUsb_WritePipe(intptr usb, uint8 pipe, uint8 *buf, uint32 len, _Out_ uint32 *done, void *ov)')
    };
    return WinUsbPipe._api;
  }

  open() {
    const a = WinUsbPipe.api();
    // {dee824ef-729b-4a0e-9c14-b7117d33a817}: 표준 WinUSB 장치 인터페이스
    const guid = Buffer.from('ef24e8de9b720e4a9c14b7117d33a817', 'hex');
    const set = a.getClassDevs(guid, null, 0, 0x12);
    if (Number(set) === -1) throw new Error('USB 장치 목록을 읽지 못했습니다');
    try {
      for (let i = 0; i < 128; i++) {
        const data = { cbSize: a.size, guid: new Array(16).fill(0), flags: 0, reserved: 0 };
        if (!a.enumIf(set, null, guid, i, data)) break;
        data.cbSize = a.size;
        const need = [0];
        a.detail(set, data, null, 0, need, null);
        if (!need[0]) continue;
        const buf = Buffer.alloc(need[0]);
        buf.writeUInt32LE(8, 0);
        if (!a.detail(set, data, buf, buf.length, need, null)) continue;
        const path = buf.subarray(4).toString('utf16le').replace(/\0.*$/s, '');
        if (!/vid_0c70&pid_f00d/i.test(path)) continue;
        const file = a.create(path, 0xc0000000, 3, null, 3, 0x40000000, 0);
        if (Number(file) === -1) continue;
        const usb = [0];
        if (!a.init(file, usb)) { a.close(file); continue; }
        a.policy(usb[0], 0x02, 0x03, 4, new Uint32Array([1500]));
        this.file = file; this.usb = usb[0];
        return;
      }
    } finally { a.destroy(set); }
    throw new Error('소프트 센서 통로(WinUSB)를 열지 못했습니다. aquasuite 서비스가 쓰고 있을 수 있습니다');
  }

  write(buf) {
    const a = WinUsbPipe.api();
    if (this.usb == null) this.open();
    const done = [0];
    if (!a.write(this.usb, 0x02, buf, buf.length, done, null) || done[0] !== buf.length) {
      const code = a.lastError();
      this.close();
      throw new Error('소프트 센서 전송 실패 (오류 ' + code + ')');
    }
  }

  close() {
    if (this.usb == null) return;
    const a = WinUsbPipe.api();
    a.free(this.usb); a.close(this.file);
    this.usb = this.file = null;
  }
}

class QuadroDevice {
  constructor() {
    this.kind = 'usb';
    this.hid = null; this.pipe = new WinUsbPipe(); this.status = null; this.statusAt = 0; this.error = null;
  }

  open() {
    const HID = require('node-hid');
    const found = HID.devices(P.VID, P.PID);
    if (!found.length) throw new Error('QUADRO를 찾지 못했습니다. USB 연결을 확인하세요');
    let last = null;
    for (const d of found) {
      let h = null;
      try {
        h = new HID.HID(d.path);
        P.checkSettings(Buffer.from(h.getFeatureReport(0x03, P.SETTINGS_LEN)));
        this.hid = h;
        break;
      } catch (e) { last = e; try { h && h.close(); } catch (_) { /* 이미 닫힘 */ } }
    }
    if (!this.hid) throw new Error('QUADRO를 열지 못했습니다: ' + (last && last.message));
    this.hid.on('data', (b) => {
      try { this.status = P.parseStatus(Buffer.from(b)); this.statusAt = Date.now(); } catch (_) { /* 다른 보고서 */ }
    });
    this.hid.on('error', (e) => { this.error = e; });
  }

  get connected() { return !!this.hid && !this.error; }
  getStatus() { return this.status && Date.now() - this.statusAt < 5000 ? this.status : null; }

  async readRaw() {
    const buf = Buffer.from(this.hid.getFeatureReport(0x03, P.SETTINGS_LEN)).subarray(0, P.SETTINGS_LEN);
    P.checkSettings(buf);
    return Buffer.from(buf);
  }

  /* 쓰기 -> 저장 확정 -> 다시 읽어서 한 바이트라도 다르면 실패로 처리 */
  async writeRaw(buf) {
    P.checkSettings(buf);
    await sleep(200);
    this.hid.sendFeatureReport([...buf]);
    await sleep(200);
    this.hid.write([...P.COMMIT]);
    await sleep(400);
    const back = await this.readRaw();
    if (!back.equals(buf)) throw new Error('저장 후 다시 읽은 값이 다릅니다. 백업에서 되돌려 주세요');
  }

  feed(values) { this.pipe.write(P.buildSoft(values)); }

  close() {
    try { this.pipe.close(); } catch (_) { /* 무시 */ }
    try { this.hid && this.hid.close(); } catch (_) { /* 무시 */ }
    this.hid = null;
  }
}
module.exports = { QuadroDevice, sleep };

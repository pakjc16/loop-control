/* M75 펌웨어의 조명 계산을 그대로 옮긴 미리보기. 펌웨어(indicators.c)를 바꾸면 여기도 같이 바꾼다 */
const hex = (s) => Uint8Array.from(s.match(/../g), (x) => parseInt(x, 16));
const T = Object.fromEntries(Object.entries({
  wheel: 'ff0100ff0300ff0500ff0700ff0a00ff0e00ff1200ff1600ff1a00ff2000ff2600ff2c00ff3200ff3900ff4100ff4900ff5100ff5900ff6300ff6d00ff7700ff8100ff8c00ff9800ffa400ffb000ffbc00ffc800ffd500ffe300fff100ffff00f8ff00eaff00dcff00ceff00c2ff00b6ff00aaff009eff0092ff0086ff007cff0072ff0068ff005eff0055ff004dff0045ff003dff0035ff002fff0029ff0023ff001dff0018ff0014ff0010ff000cff0008ff0006ff0004ff0002ff0000ff0000ff0100ff0300ff0500ff0700ff0a00ff0e00ff1200ff1600ff1a00ff2000ff2600ff2c00ff3200ff3900ff4100ff4900ff5100ff5900ff6300ff6d00ff7700ff8100ff8c00ff9800ffa400ffb000ffbc00ffc800ffd500ffe300fff100ffff00f8ff00eaff00dcff00ceff00c2ff00b6ff00aaff009eff0092ff0086ff007cff0072ff0068ff005eff0055ff004dff0045ff003dff0035ff002fff0029ff0023ff001dff0018ff0014ff0010ff000cff0008ff0006ff0004ff0002ff0000ff0100ff0300ff0500ff0700ff0a00ff0e00ff1200ff1600ff1a00ff2000ff2600ff2c00ff3200ff3900ff4100ff4900ff5100ff5900ff6300ff6d00ff7700ff8100ff8c00ff9800ffa400ffb000ffbc00ffc800ffd500ffe300fff100ffff00ffff00f8ff00eaff00dcff00ceff00c2ff00b6ff00aaff009eff0092ff0086ff007cff0072ff0068ff005eff0055ff004dff0045ff003dff0035ff002fff0029ff0023ff001dff0018ff0014ff0010ff000cff0008ff0006ff0004ff0002ff0000',
  keyId: '000102030405ff090a0b140d101112131c1518191a1b24ff202122232cff28292a2b342d303132333cff38393a3b44ff404142434c4548494a4b544d505152535c5558595a5b64ff606162630c6568696a6b6c6d707172737475',
  gaming: '01080c080000000000000000203020',
  shimW: '010101bfbfbf060606bebebe0b0b0bbcbcbc101010b9b9b9151515b4b4b41a1a1aafafaf1f1f1faaaaaa242424a5a5a5292929a0a0a02e2e2e9b9b9b3333339696963838389191913d3d3d8c8c8c424242878787474747828282',
  shimF: '0000005454540707074d4d4d0e0e0e4646461515153f3f3f1c1c1c3838382323233131312a2a2a2a2a2a3131312323233838381c1c1c3f3f3f1515154646460e0e0e4d4d4d0707075454545f5f5f5b5b5b5b5b5b5f5f5f545454',
  breath: '16181b1e2124272a2d3135393d4145494d5155595e63686d72777c81868c92989ea4aab0b6bcc2c8ced5dce3eaf1f8fffff8f1eae3dcd5cec8c2bcb6b0aaa49e98928c86817c77726d68635e5955514d4945413d3935312d2a2724211e1b1816',
  radial: 'ffecc8a37f6d5b5b5b6d7fa3c8ecffffdab6916d5b3636365b6d91b6daffffdab6916d48241224486d91b6daffffdab6916d48241224486d91b6daffffdab6916d5b3636365b6d91b6daffffecc8a37f6d5b5b5b6d7fa3c8ecff',
  axisX: '00112233445566778899aabbccddee',
  axisY: '002a5580aad5'
}).map(([k, v]) => [k, hex(v)]));
const COLS = 15, ROWS = 6, SWEEP = 38, NONE = 255, DROPS = 4, RING_MAX = 19, GLOW_FLOOR = 36;
export const GAIN = [0, 25, 51, 76, 102, 127, 159, 191, 223, 255];
export const NAMES = ['radial', 'hwave', 'vwave', 'solid', 'reactive', 'rain', 'twinkle', 'glow', 'ripple', 'lake', 'still', 'aurora', 'gaming', 'shimmer', 'off'];
const PERIOD = [[10, 10, 10, 10, 10], [45, 35, 25, 15, 5], [30, 24, 18, 12, 6], [45, 35, 25, 15, 6], [32, 24, 18, 16, 6], [120, 100, 80, 50, 20], [20, 15, 10, 5, 1], [32, 24, 18, 16, 6], [90, 57, 38, 57, 38], [90, 57, 38, 57, 38], [32, 24, 16, 8, 1], [76, 38, 38, 38, 38], [45, 35, 25, 15, 6], [20, 15, 10, 5, 1]];
const SPEED = [1, 2, 4, 8, 16], DECAY = [3, 5, 8, 14, 24];
const u8 = (x) => x & 255, sc = (v, g) => (v * g) >> 8, tri = (x) => (x & 128 ? u8((255 - x) << 1) : u8(x << 1));
const at = (c, r) => c * ROWS + r, renderCol = (c, r) => { const id = T.keyId[at(c, r)]; return id === NONE ? c : id >> 3; };
export const isKey = (c, r) => T.keyId[at(c, r)] !== NONE;

export class Effects {
  constructor(name, { auto = true, color = [255, 255, 255], speed = 1, gain = 256, seed = 0xa5 } = {}) {
    Object.assign(this, { fx: NAMES.indexOf(name), auto, color, speed, gain, rnd: seed, phase: 0, p192: 0, acc: 0, due: false });
    this.val = new Uint8Array(90); this.hue = new Uint8Array(90); this.rainRow = new Uint8Array(COLS).fill(NONE); this.drops = Array.from({ length: DROPS }, () => ({ age: 0, c: 0, r: 0, hue: 0 })); this.out = new Uint8Array(270);
  }
  rand() { let s = this.rnd; s ^= u8(s << 1); s ^= s >> 1; s ^= u8(s << 2); this.rnd = u8(s); return this.rnd; }
  wheel(i) { const k = (u8(i) % 192) * 3; return [T.wheel[k], T.wheel[k + 1], T.wheel[k + 2]]; }
  paint(i) { return this.auto ? this.wheel(i) : this.color; }
  still() { return this.auto ? [255, 150, 70] : this.color; }
  seed(c, r, hue) { if (c < COLS && r < ROWS && isKey(c, r)) { this.val[at(c, r)] = 255; this.hue[at(c, r)] = hue; } }
  drop(c, r, hue) { const d = this.drops; let p = d.findIndex((x) => !x.age); if (p < 0) { p = 0; d.forEach((x, i) => { if (x.age > d[p].age) p = i; }); } d[p] = { age: 1, c, r, hue }; }
  press(c, r) {
    if (this.fx === 9) this.drop(renderCol(c, r), r, this.rand());
    else if (this.fx === 7) { const s = (a, b, v) => { if (a >= 0 && a < COLS && b >= 0 && b < ROWS && this.val[at(a, b)] < v) this.val[at(a, b)] = v; }; s(c, r, 255); s(c - 1, r, 120); s(c + 1, r, 120); s(c, r - 1, 120); s(c, r + 1, 120); } else if (this.fx === 4) { this.val[at(c, r)] = 255; this.hue[at(c, r)] = this.p192; }
  }
  cell(c, r, bar) {
    const g = this.gain, k3 = (v, k) => v.map((x) => sc(x, k)), i = at(c, r), f = this.fx;
    if (f >= 14 || f < 0) return [0, 0, 0];
    if (f >= 4 && f <= 7) {
      const v = this.val[i], d = DECAY[this.speed];
      const rgb = f === 7 ? k3(this.still(), sc(u8(GLOW_FLOOR + sc(v, 255 - GLOW_FLOOR)), g)) : v ? k3(this.paint(this.hue[i]), sc(v, g)) : [0, 0, 0];
      if (this.due && v && !bar) this.val[i] = Math.max(0, v - d);
      return rgb;
    }
    if (f === 8 || f === 9) {
      const x = renderCol(c, r); let best = 0, hue = 0;
      for (const d of this.drops) { if (!d.age) continue; const a = Math.abs(x - d.c), b = Math.abs(r - d.r), e = Math.abs((a > b ? a + (b >> 1) : b + (a >> 1)) - (d.age - 1)); if (e > 1) continue; const v = sc(e ? 70 : 255, u8(255 - u8(d.age << 3))); if (v > best) { best = v; hue = d.hue; } }
      return k3(k3(this.paint(hue), best), g);
    }
    if (f === 11) { const a = tri(u8(c * 9 + r * 14 + this.phase)), b = tri(u8(c * 5 - r * 20 - this.phase)), m = u8((a >> 1) + (b >> 1)), k = u8(85 + sc(b, 170)); return k3(k3(this.auto ? [sc(m, 120), u8(190 - sc(m, 160)), u8(110 + sc(m, 110))] : this.color, k), g); }
    if (f === 10) return k3(this.still(), g);
    if (f === 12) return bar || (T.gaming[c] >> r) & 1 ? k3(this.paint(this.p192), g) : [0, 0, 0];
    if (f === 13) return this.auto ? k3(this.wheel((T.shimW[i] + this.p192) % 192), g) : k3(k3(this.color, T.breath[(T.shimF[i] + this.p192) % 96]), g);
    const x = f === 3 ? this.phase : u8((f === 1 ? T.axisX[renderCol(c, r)] : f === 2 ? T.axisY[r] : T.radial[r * COLS + renderCol(c, r)]) + this.phase);
    return k3(this.paint((x * 192) >> 8), this.auto ? g : sc(u8(14 + sc(tri(x), 240)), g));
  }
  /* 한 장(38ms)을 그리고 다음 장으로 넘어간다. out[(열*6+행)*3] */
  frame() {
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) { const b = r === 5 ? [3, 4, 6, 7, 10].indexOf(c) : -1; this.out.set(b >= 0 ? this.cell(2, b, true) : isKey(c, r) ? this.cell(c, r, false) : [0, 0, 0], at(c, r) * 3); }
    if (this.fx < 14) this.due = this.advance();
    return this.out;
  }
  advance() {
    const p = PERIOD[this.fx][this.speed]; this.acc = u8(this.acc + SWEEP);
    if (this.acc < p) return false;
    this.acc -= p; if (this.acc >= p) this.acc = 0;
    this.phase = u8(this.phase + SPEED[this.speed]); this.p192 = (this.p192 + SPEED[this.speed]) % 192;
    if (this.fx === 5) { const s = this.rand() % COLS; if (this.rainRow[s] === NONE) this.rainRow[s] = 0; for (let c = 0; c < COLS; c++) { const r = this.rainRow[c]; if (r < ROWS) { this.seed(c, r, u8(this.p192 + c)); this.rainRow[c] = r + 1; } else this.rainRow[c] = NONE; } } else if (this.fx === 6) for (let n = 0; n < 2; n++) { const r = this.rand(); this.seed(r % COLS, (r >> 4) % ROWS, this.p192); } else if (this.fx === 8 || this.fx === 9) {
      let live = 0;
      for (const d of this.drops) { if (d.age) { d.age += this.speed >= 3 ? 2 : 1; if (d.age > RING_MAX) d.age = 0; } live |= d.age; }
      if (!live) { let i = this.rand(); if (this.fx === 8 || !(i & 15)) { i = this.rand(); this.drop(i % COLS, (i >> 4) % ROWS, this.rand()); } }
    }
    return true;
  }
}

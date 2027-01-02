const { contextBridge, ipcRenderer } = require('electron');
const channels = ['tick', 'settings', 'config', 'toast', 'update', 'kb', 'mouse'];
contextBridge.exposeInMainWorld('loop', {
  call: async (name, arg) => { const r = await ipcRenderer.invoke('api', name, arg); if (r.error) throw new Error(r.error); return r.ok; },
  on: (ch, fn) => { if (channels.includes(ch)) ipcRenderer.on(ch, (_, d) => fn(d)); }
});

const { ipcRenderer, contextBridge } = require('electron')
contextBridge.exposeInMainWorld('panel', {
  call: (method, ...args) => ipcRenderer.invoke('tray-action', method, ...args),
  onSummary: (handler) => ipcRenderer.on('summary', (_e, data) => handler(data)),
})

const { ipcRenderer, contextBridge } = require('electron')
contextBridge.exposeInMainWorld('stack', {
  call: (action, ...args) => ipcRenderer.invoke('desktop', action, ...args),
  onRequest: (handler) => ipcRenderer.on('request', (_, data) => handler(data)),
  onChange: (handler) => ipcRenderer.on('change', () => handler()),
  onNavigate: (handler) => ipcRenderer.on('navigate', (_, target) => handler(target)),
  onVisibility: (handler) => ipcRenderer.on('visibility', (_, visible) => handler(visible)),
  onNotice: (handler) => ipcRenderer.on('notice', (_, message) => handler(message)),
})

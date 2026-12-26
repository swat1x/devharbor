const { ipcRenderer, contextBridge } = require('electron')
contextBridge.exposeInMainWorld('stack', {
  call: (action, ...args) => ipcRenderer.invoke('desktop', action, ...args),
  onRequest: (handler) => ipcRenderer.on('request', (_, data) => handler(data)),
  onChange: (handler) => ipcRenderer.on('change', () => handler()),
})

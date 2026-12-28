const { contextBridge, ipcRenderer } = require('electron')

const serverArgument = process.argv.find(arg => arg.startsWith('--camera-server='))
if (serverArgument) contextBridge.exposeInMainWorld('cameraServerOrigin', serverArgument.slice('--camera-server='.length))

contextBridge.exposeInMainWorld('cameraSession', {
  read: () => ipcRenderer.invoke('camera-session:read'),
  local: process.argv.includes('--local-admin'),
  needsSetup: () => ipcRenderer.invoke('camera-session:setup'),
  login: (username, password, setup) => ipcRenderer.invoke('camera-session:login', username, password, setup),
  write: (token, remember) => ipcRenderer.invoke('camera-session:write', token, remember),
  clear: () => ipcRenderer.invoke('camera-session:clear'),
})

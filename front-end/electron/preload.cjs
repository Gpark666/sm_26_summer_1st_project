const { contextBridge, ipcRenderer } = require('electron')

const serverArgument = process.argv.find(arg => arg.startsWith('--camera-server='))
if (serverArgument) contextBridge.exposeInMainWorld('cameraServerOrigin', serverArgument.slice('--camera-server='.length))

contextBridge.exposeInMainWorld('cameraSession', {
  read: () => ipcRenderer.invoke('camera-session:read'),
  write: token => ipcRenderer.invoke('camera-session:write', token),
  clear: () => ipcRenderer.invoke('camera-session:clear'),
})

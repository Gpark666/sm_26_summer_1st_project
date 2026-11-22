const electron = require('electron')
const { app, BrowserWindow } = electron
const { registerSessionStore } = require('./session.cjs')
const path = require('node:path')
const { createHash } = require('node:crypto')

if (require('electron-squirrel-startup')) {
  app.quit()
} else {
  app.whenReady().then(async () => {
    const entry = path.join(__dirname, '../dist/index.html')
    const localServer = 'http://127.0.0.1:8000'
    const server = new URL(process.env.CCTV_SERVER_URL || localServer)
    if (!['http:', 'https:'].includes(server.protocol) || server.username || server.password ||
        server.pathname !== '/' || server.search || server.hash) {
      throw new Error('CCTV_SERVER_URL에는 서버의 HTTP 또는 HTTPS 주소와 포트만 입력하세요.')
    }
    const sessionFile = server.origin === localServer ? 'camera-session.bin'
      : 'camera-session-' + createHash('sha256').update(server.origin).digest('hex') + '.bin'
    registerSessionStore(electron, entry, sessionFile)
    const window = new BrowserWindow({
      width: 1440,
      height: 900,
      title: 'CCTV 접근성 AI',
      webPreferences: {
        preload: path.join(__dirname, 'preload.cjs'),
        additionalArguments: ['--camera-server=' + server.origin],
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
      },
    })

    window.webContents.on('will-navigate', event => event.preventDefault())
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    await window.loadFile(entry)
  })

  app.on('window-all-closed', () => app.quit())
}

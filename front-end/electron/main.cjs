const electron = require('electron')
const { app, BrowserWindow, safeStorage, dialog, Menu, shell } = electron
const { startLocalBackend } = require('./local-backend.cjs')
let localBackend
let quitting = false
let closeSession
const { registerSessionStore } = require('./session.cjs')
const path = require('node:path')
const { createHash } = require('node:crypto')

if (require('electron-squirrel-startup')) {
  app.quit()
} else if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.whenReady().then(async () => {
    const entry = path.join(__dirname, '../dist/index.html')
    const localServer = 'http://127.0.0.1:8000'
    if (!process.env.CCTV_SERVER_URL) localBackend = await startLocalBackend(app, safeStorage)
    const server = new URL(process.env.CCTV_SERVER_URL || localBackend.origin)
    if (!['http:', 'https:'].includes(server.protocol) || server.username || server.password ||
        server.pathname !== '/' || server.search || server.hash) {
      throw new Error('CCTV_SERVER_URL에는 서버의 HTTP 또는 HTTPS 주소와 포트만 입력하세요.')
    }
    const sessionFile = localBackend ? "desktop-admin-session.bin" : server.origin === localServer ? 'camera-session.bin'
      : 'camera-session-' + createHash('sha256').update(server.origin).digest('hex') + '.bin'
    const session = registerSessionStore(electron, entry, sessionFile, localBackend)
    const { currentToken } = session
    closeSession = () => session.close(server.origin)
    const window = new BrowserWindow({
      width: 1440,
      height: 900,
      title: 'CCTV 접근성 AI',
      webPreferences: {
        preload: path.join(__dirname, 'preload.cjs'),
        additionalArguments: ['--camera-server=' + server.origin, ...(localBackend ? ['--local-admin'] : [])],
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
      },
    })

    window.webContents.on('will-navigate', event => event.preventDefault())
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    if (localBackend) Menu.setApplicationMenu(Menu.buildFromTemplate([{ label: '카메라 관리', submenu: [
      { label: 'USB 카메라 탐색', click: async () => {
        try {
          const token = currentToken()
          if (!token) throw new Error('먼저 로그인하세요.')
          const response = await fetch(server.origin + '/video/cameras/scan', { method: 'POST', headers: { Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(60000) })
          if (!response.ok) throw new Error('카메라 탐색에 실패했습니다.')
          window.reload()
        } catch (error) { dialog.showErrorBox('탐색 실패', error.message) }
      } },
      { label: '카메라 설정 폴더 열기', click: () => currentToken() && shell.openPath(path.join(app.getPath('userData'), 'local-backend')) },
      { label: '종료', role: 'quit' }
    ] }]))
    await window.loadFile(entry)
  }).catch(error => { dialog.showErrorBox('CCTV 실행 오류', error.message); app.quit() })

  app.on('before-quit', event => {
    if ((localBackend || closeSession) && !quitting) {
      event.preventDefault()
      quitting = true
      void Promise.resolve(closeSession?.()).finally(() => localBackend?.stop()).finally(() => app.quit())
    }
  })

  app.on('window-all-closed', () => app.quit())
}

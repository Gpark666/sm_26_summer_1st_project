const fs = require('node:fs/promises')
const path = require('node:path')
const { randomBytes } = require('node:crypto')
const { createAdminLogin } = require('./admin-login.cjs')
const { spawn } = require('node:child_process')

async function startLocalBackend(app, safeStorage) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows 보안 저장소를 열 수 없습니다.')
  const data = path.join(app.getPath('userData'), 'local-backend')
  await fs.mkdir(data, { recursive: true })
  const setupKey = randomBytes(32).toString('hex')
  const root = path.resolve(__dirname, '../..')
  const python = path.join(root, '.venv', 'Scripts', 'python.exe')
  const dev = !app.isPackaged && require('node:fs').existsSync(python)
  const executable = app.isPackaged
    ? path.join(process.resourcesPath, 'cctv-backend', 'cctv-backend.exe')
    : path.join(__dirname, '../build/backend/cctv-backend/cctv-backend.exe')
  const child = spawn(dev ? python : executable, dev ? ['-m', 'backend.desktop_entry'] : [], {
    cwd: dev ? root : undefined, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, AI_SERVER_URL: process.env.AI_SERVER_URL || 'http://127.0.0.1:8001' },
  })
  let failure = false
  child.on('error', () => { failure = true })
  child.on('exit', () => { failure = true })
  child.stdin.on('error', () => {})
  child.stderr.on('data', () => {}) // Do not persist camera addresses or credentials in logs.
  const portPromise = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('내장 서버 시작 시간이 초과되었습니다.')), 60000)
    let output = ''
    child.stdout.on('data', chunk => {
      output += chunk.toString()
      const line = output.split(/\r?\n/)[0]
      try {
        const { port, needsAdmin } = JSON.parse(line)
        if (Number.isInteger(port) && port > 0 && port < 65536) { clearTimeout(timer); resolve({ port, needsAdmin }) }
      } catch {}
    })
    child.once('error', () => { clearTimeout(timer); reject(new Error('내장 서버를 시작하지 못했습니다.')) })
    child.once('exit', () => { clearTimeout(timer); reject(new Error('내장 서버가 종료되었습니다.')) })
  })
  child.stdin.write(JSON.stringify({ setupKey, CCTV_CAMERA_FILE: path.join(data, 'cameras.json') }) + '\n')
  async function stop() {
    if (child.exitCode !== null || child.signalCode !== null) return
    child.stdin.end()
    await new Promise(resolve => {
      const timer = setTimeout(() => { child.kill(); resolve() }, 5000)
      child.once('exit', () => { clearTimeout(timer); resolve() })
    })
  }
  try {
    const { port, needsAdmin } = await portPromise
    const origin = 'http://127.0.0.1:' + port
    let ready = false
    for (let i = 0; i < 150; i++) {
      if (failure) throw new Error('내장 서버가 종료되었습니다.')
      try { const response = await fetch(origin, { signal: AbortSignal.timeout(1000) }); if (response.ok) { ready = true; break } } catch {}
      await new Promise(resolve => setTimeout(resolve, 200))
    }
    if (!ready) throw new Error('내장 서버에 연결할 수 없습니다.')
    const admin = await createAdminLogin({ needsAdmin, data, safeStorage, setupKey, origin })
    return { origin, stop, ...admin }
  } catch (error) { await stop(); throw error }
}
module.exports = { startLocalBackend }

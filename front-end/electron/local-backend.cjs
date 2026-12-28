const fs = require('node:fs/promises')
const path = require('node:path')
const { randomBytes, scrypt, timingSafeEqual } = require('node:crypto')
const derive = require('node:util').promisify(scrypt)
const { spawn } = require('node:child_process')

async function startLocalBackend(app, safeStorage) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows 보안 저장소를 열 수 없습니다.')
  const data = path.join(app.getPath('userData'), 'local-backend')
  await fs.mkdir(data, { recursive: true })
  const file = path.join(data, 'admin.bin')
  let account
  try {
    account = JSON.parse(safeStorage.decryptString(await fs.readFile(file)))
    if (!account?.salt || !account.digest || !account.secret) throw new Error()
  } catch (error) {
    if (error.code !== 'ENOENT') throw new Error('관리자 계정 정보를 열 수 없습니다.')
  }
  // The server accepts only a per-launch secret sent over the parent pipe.
  const credentials = {
    JWT_SECRET_KEY: account?.secret || randomBytes(48).toString('hex'),
    AUTH_USERNAME: 'admin', AUTH_PASSWORD: randomBytes(32).toString('hex'),
  }
  const root = path.resolve(__dirname, '../..')
  const python = path.join(root, '.venv', 'Scripts', 'python.exe')
  const dev = !app.isPackaged && require('node:fs').existsSync(python)
  const executable = app.isPackaged
    ? path.join(process.resourcesPath, 'cctv-backend', 'cctv-backend.exe')
    : path.join(__dirname, '../build/backend/cctv-backend/cctv-backend.exe')
  const child = spawn(dev ? python : executable, dev ? ['-m', 'backend.desktop_entry'] : [], {
    cwd: dev ? root : undefined, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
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
        const { port } = JSON.parse(line)
        if (Number.isInteger(port) && port > 0 && port < 65536) { clearTimeout(timer); resolve(port) }
      } catch {}
    })
    child.once('error', () => { clearTimeout(timer); reject(new Error('내장 서버를 시작하지 못했습니다.')) })
    child.once('exit', () => { clearTimeout(timer); reject(new Error('내장 서버가 종료되었습니다.')) })
  })
  child.stdin.write(JSON.stringify({ ...credentials, CCTV_CAMERA_FILE: path.join(data, 'cameras.json') }) + '\n')
  async function stop() {
    if (child.exitCode !== null || child.signalCode !== null) return
    child.stdin.end()
    await new Promise(resolve => {
      const timer = setTimeout(() => { child.kill(); resolve() }, 5000)
      child.once('exit', () => { clearTimeout(timer); resolve() })
    })
  }
  try {
    const port = await portPromise
    const origin = 'http://127.0.0.1:' + port
    let ready = false
    for (let i = 0; i < 150; i++) {
      if (failure) throw new Error('내장 서버가 종료되었습니다.')
      try { const response = await fetch(origin, { signal: AbortSignal.timeout(1000) }); if (response.ok) { ready = true; break } } catch {}
      await new Promise(resolve => setTimeout(resolve, 200))
    }
    if (!ready) throw new Error('내장 서버에 연결할 수 없습니다.')
    async function login(username, password, setup) {
      if (username !== 'admin' || typeof password !== 'string' || password.length < 12 ||
          password.length > 256 || !password.trim() || setup !== !account) return null
      const salt = account?.salt || randomBytes(16).toString('hex')
      const digest = await derive(password, salt, 64, { N: 131072, maxmem: 256 * 1024 * 1024 })
      if (!account) {
        const record = { salt, digest: digest.toString('hex'), secret: credentials.JWT_SECRET_KEY }
        await fs.writeFile(file, safeStorage.encryptString(JSON.stringify(record)), { flag: 'wx' })
        account = record
      } else if (!timingSafeEqual(digest, Buffer.from(account.digest, 'hex'))) return null
      const response = await fetch(origin + '/auth/token', {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password: credentials.AUTH_PASSWORD }),
      })
      if (!response.ok) throw new Error('서버 인증에 실패했습니다.')
      return (await response.json()).access_token
    }
    return { origin, stop, login, needsSetup: () => !account }
  } catch (error) { await stop(); throw error }
}
module.exports = { startLocalBackend }

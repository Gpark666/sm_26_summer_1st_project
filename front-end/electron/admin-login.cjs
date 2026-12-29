const fs = require('node:fs/promises')
const path = require('node:path')
const { scrypt, timingSafeEqual } = require('node:crypto')
const derive = require('node:util').promisify(scrypt)
const { adminUsername, minPasswordLength, maxPasswordLength, requestTimeoutMs } = require('./login-settings.json')

async function createAdminLogin({ needsAdmin, data, safeStorage, setupKey, origin }) {
  let initializing = needsAdmin
  let legacy
  if (initializing) {
    try {
      const encrypted = await fs.readFile(path.join(data, 'admin.bin'))
      legacy = JSON.parse(safeStorage.decryptString(encrypted))
      if (!legacy?.salt || !legacy.digest) throw new Error()
    } catch (error) {
      if (error.code !== 'ENOENT') throw new Error('기존 관리자 정보를 열 수 없습니다.')
    }
  }

  const needsSetup = () => initializing && !legacy
  async function login(username, password, setup) {
    if (username !== adminUsername || typeof password !== 'string' || password.length < minPasswordLength ||
        password.length > maxPasswordLength || !password.trim() || setup !== needsSetup()) return null

    const post = (route, headers = {}) => fetch(origin + route, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(requestTimeoutMs),
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({ username, password }),
    })
    if (initializing) {
      if (legacy) {
        const digest = await derive(password, legacy.salt, 64, { N: 131072, maxmem: 256 * 1024 * 1024 })
        if (!timingSafeEqual(digest, Buffer.from(legacy.digest, 'hex'))) return null
      }
      const created = await post('/desktop/setup', { 'X-Setup-Key': setupKey })
      if (!created.ok) throw new Error('관리자 계정을 등록하지 못했습니다.')
      initializing = false
      legacy = null
    }
    const response = await post('/auth/token')
    if ([400, 401, 403].includes(response.status)) return null
    if (!response.ok) throw new Error('서버 인증에 실패했습니다.')
    return (await response.json()).access_token
  }
  return { login, needsSetup }
}

module.exports = { createAdminLogin }

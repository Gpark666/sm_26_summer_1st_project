const fs = require('node:fs/promises')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

function registerSessionStore({ app, ipcMain, safeStorage }, entry, filename = 'camera-session.bin', backend) {
  const file = path.join(app.getPath('userData'), filename)
  const trusted = pathToFileURL(entry).href
  let pending = Promise.resolve()

  function handle(channel, action) {
    ipcMain.handle(channel, (event, ...args) => {
      const frame = event.senderFrame
      if (!frame || frame !== event.sender.mainFrame || frame.url.split(/[?#]/)[0] !== trusted)
        throw new Error('허용되지 않은 화면입니다.')
      const result = pending.then(() => action(...args))
      pending = result.catch(() => {})
      return result
    })
  }
  let active = null
  let temporary = false
  handle('camera-session:setup', () => backend?.needsSetup() ?? false)
  handle('camera-session:login', (username, password, setup) => backend.login(username, password, setup))
  handle('camera-session:read', async () => {
    if (active) return active
    if (backend?.needsSetup()) return null
    let encrypted
    try { encrypted = await fs.readFile(file) }
    catch (err) { if (err.code === 'ENOENT') return null; throw err }
    if (!safeStorage.isEncryptionAvailable()) throw new Error('보안 저장소를 사용할 수 없습니다.')
    try { active = safeStorage.decryptString(encrypted); return active }
    catch { return null }
  })
  handle('camera-session:write', async (token, remember) => {
    if (typeof token !== 'string' || !token || token.length > 16384 || !safeStorage.isEncryptionAvailable())
      throw new Error('보안 저장소에 인증 정보를 저장할 수 없습니다.')
    if (!remember) {
      await fs.rm(file, { force: true })
      active = token
      temporary = true
      return
    }
    await fs.writeFile(file + '.tmp', safeStorage.encryptString(token), { mode: 0o600 })
    await fs.rename(file + '.tmp', file)
    active = token
    temporary = false
  })
  handle('camera-session:clear', () => {
    active = null
    temporary = false
    return fs.rm(file, { force: true })
  })
  return {
    currentToken: () => active,
    async close(origin) {
      await pending
      if (!temporary || !active) return
      // Database sessions have no automatic expiry. End memory-only sessions on normal exit.
      await fetch(origin + '/auth/logout', {
        method: 'POST', headers: { Authorization: 'Bearer ' + active },
        redirect: 'error', signal: AbortSignal.timeout(3000),
      }).catch(() => {})
    },
  }
}

module.exports = { registerSessionStore }

const electron = require('electron')
const { app, BrowserWindow, safeStorage } = electron
const fs = require('node:fs/promises')
const path = require('node:path')
const assert = require('node:assert/strict')
const { randomBytes } = require('node:crypto')
const { startLocalBackend } = require('../front-end/electron/local-backend.cjs')
const { registerSessionStore } = require('../front-end/electron/session.cjs')
const data = process.env.CCTV_TEST_DIR
const stage = process.env.SMOKE_STAGE
if (!data || !['setup','restore','manual','legacy'].includes(stage)) throw Error('Use isolated smoke profile')
require('node:fs').mkdirSync(data, { recursive: true })
app.setPath('userData', data)
let backend, win
const run = script => win.webContents.executeJavaScript(script)
async function until(script) {
  for (let i = 0; i < 120; i++) {
    if (await run(script)) return
    await new Promise(resolve => setTimeout(resolve, 150))
  }
  throw Error('Timeout: ' + script)
}
const input = name => 'document.querySelector("[name=' + name + ']")'
async function submit(password) {
  await run(input('password') + '.value=' + JSON.stringify(password))
  await run('document.querySelector("form").requestSubmit()')
}
async function test() {
  const previous = randomBytes(24).toString('hex')
  if (stage === 'legacy') {
    const salt = randomBytes(16).toString('hex')
    const digest = require('node:crypto').scryptSync(previous,salt,64,{N:131072,maxmem:256*1024*1024}).toString('hex')
    const directory = path.join(data,'local-backend')
    await fs.mkdir(directory, { recursive:true })
    await fs.writeFile(path.join(directory,'admin.bin'),safeStorage.encryptString(JSON.stringify({salt,digest})),{flag:'wx'})
  }
  backend = await startLocalBackend(app, safeStorage)
  const request = (url, init) => fetch(backend.origin + url, init)
  assert.equal((await request('/video/cameras')).status,401)
  assert.equal((await request('/video/cameras/scan',{method:'POST'})).status,401)
  assert.equal((await request('/video/cameras',{method:'POST'})).status,401)
  assert.equal((await request('/video/offer',{method:'POST'})).status,401)
  const entry = path.resolve(__dirname,'../front-end/dist/index.html')
  const {currentToken:current,close} = registerSessionStore(electron,entry,'test.bin',backend)
  assert.equal((await request('/auth/session')).status,401)
  win = new BrowserWindow({ show:false, webPreferences:{
    preload:path.resolve(__dirname,'../front-end/electron/preload.cjs'),
    additionalArguments:['--camera-server='+backend.origin,'--local-admin'],contextIsolation:true,sandbox:true,
  }})
  await win.loadFile(entry)
  const ready = '!!document.querySelector(".server-access button")'
  const login = '!!document.querySelector(".login-page form button:enabled")'
  const secret = path.join(data,'test-only.bin')
  if (stage === 'legacy') {
    await until(login)
    assert.equal(await run('!!document.querySelector("[name=confirm]")'),false)
    await run(input('username')+'.value="admin"')
    await submit(randomBytes(20).toString('hex'))
    await until('!!document.querySelector("[role=alert]")')
    assert.equal(current(),null)
    await submit(previous)
    await until(ready)
    const headers = {Authorization:'Bearer '+current()}
    assert.equal((await request('/auth/session',{headers})).status,200)
    await close(backend.origin)
    assert.equal((await request('/auth/session',{headers})).status,401)
  } else if (stage === 'setup') {
    assert.equal((await request('/desktop/setup',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({username:'admin',password:previous})})).status,403)
    await until(login)
    assert.ok(!(await run(ready)))
    const password = randomBytes(24).toString('hex')
    await fs.writeFile(secret,safeStorage.encryptString(password))
    await run(input('saveId')+'.click();'+input('automatic')+'.click();'+input('confirm')+'.value='+JSON.stringify(password))
    await submit(password)
    await until(ready)
    await run('window.setTimeout = ((original) => (fn,ms,...args) => original(fn,ms===1800000 ? 50 : ms,...args))(window.setTimeout.bind(window));window.dispatchEvent(new Event("pointerdown"))')
    await until('document.querySelector(".server-access span")?.textContent.includes("대기 중")')
    await run('window.dispatchEvent(new Event("keydown"))')
    assert.equal(await run('document.querySelector(".server-access span").textContent'),'사용 중')
    const created = await request('/video/cameras',{ method:'POST',headers:{
      Authorization:'Bearer '+current(),'Content-Type':'application/json'},
      body:JSON.stringify({name:'Test video',type:'network',camera_url:path.resolve(__dirname,'../front-end/build/test-video.avi')}) })
    assert.ok(created.ok)
    assert.ok(!(await fs.readFile(path.join(data,'test.bin'))).includes(current()))
  } else if (stage === 'restore') {
    await until(ready)
    await until('Array.from(document.querySelectorAll("video")).some(v=>v.videoWidth===160 && v.currentTime>1)')
    const token = current()
    await run('document.querySelector(".server-access button").click()')
    await until(login)
    assert.equal((await request('/video/cameras',{headers:{Authorization:'Bearer '+token}})).status,401)
    assert.equal(current(),null)
    assert.equal(await run(input('username')+'.value'),'admin')
    assert.equal(await run(input('automatic')+'.checked'),false)
    await submit(randomBytes(24).toString('hex'))
    await until('!!document.querySelector("[role=alert]")')
    assert.equal(current(),null)
    await submit(safeStorage.decryptString(await fs.readFile(secret)))
    await until(ready)
    await run('document.querySelector(".server-access button").click()')
    await until(login)
  } else {
    await until(login)
    assert.equal(await run(input('username')+'.value'),'admin')
    await run(input('saveId')+'.click()')
    await submit(safeStorage.decryptString(await fs.readFile(secret)))
    await until(ready)
    assert.ok(!require('node:fs').existsSync(path.join(data,'test.bin')))
    await run('document.querySelector(".server-access button").click()')
    await until(login)
    assert.equal(await run(input('username')+'.value'),'')
    await backend.stop()
    await win.loadFile(entry)
    await until('!!document.querySelector(".login-page [role=alert]")')
    assert.ok(!(await run(ready)))
    assert.ok(await run('!!document.querySelector(".login-page button")'))
  }
  console.log(stage + ' PASS')
}
app.whenReady().then(async () => {
  let code = 0
  try { await test() } catch (error) { console.error(error.message); code = 1 }
  if (backend) await backend.stop()
  if (win) win.destroy()
  app.exit(code)
})

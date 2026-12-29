import { cameraServer } from '../server/cameraServerConfig'
import { ServerError } from '../server/serverRequest'
import { login, revokeSession } from './sessionApi'

const idKey = 'login.id.' + (window.cameraSession?.local ? 'desktop' : cameraServer)

export function savedUsername() {
  return localStorage.getItem(idKey) || ''
}

export async function signIn(data: FormData, setup: boolean, signal: AbortSignal) {
  const username = String(data.get('username')).trim()
  const password = String(data.get('password'))
  const store = window.cameraSession
  if (setup && (password !== data.get('confirm') || !password.trim())) {
    throw new ServerError(400, '비밀번호와 확인 입력을 다시 확인해 주세요.')
  }
  if (window.location.protocol === 'file:' && !store) throw new Error('보안 저장소를 열 수 없습니다.')

  const token = store?.local
    ? await store.login(username, password, setup)
    : await login(username, password, signal)
  if (!token) throw new ServerError(401, '사용자명과 비밀번호를 확인해 주세요.')

  const savedId = data.has('saveId') ? username : ''
  try {
    signal.throwIfAborted()
    if (savedId) localStorage.setItem(idKey, savedId)
    else localStorage.removeItem(idKey)
    await store?.write(token, data.has('automatic'))
    return { token, savedId }
  } catch (error) {
    await revokeSession(token).catch(() => {})
    throw error
  }
}

export async function signOut(token: string | null): Promise<string> {
  const [local, remote] = await Promise.allSettled([
    window.cameraSession?.clear(),
    token && revokeSession(token),
  ])
  if (local.status === 'rejected') return '저장된 자동 로그인 정보를 삭제하지 못했습니다.'
  if (remote.status === 'rejected' && remote.reason?.status !== 401)
    return '이 PC에서 로그아웃했습니다. 서버의 토큰 폐기는 확인하지 못했습니다.'
  return ''
}

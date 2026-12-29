import { listRegisteredCameras } from '../camera-list/registeredCameraApi'
import { requestTimeoutMs, serverPaths } from '../server/cameraServerConfig'
import { bearerHeaders, serverRequest, ServerError } from '../server/serverRequest'

// 세션 조회 API가 없는 서버는 인증이 필요한 카메라 목록으로 확인합니다.
let useCameraListForSession = false

export async function checkSession(token: string, signal: AbortSignal) {
  if (!useCameraListForSession) {
    try {
      await serverRequest(serverPaths.session, { headers: bearerHeaders(token), signal })
      return
    } catch (error) {
      if (!(error instanceof ServerError) || error.status !== 404) throw error
      useCameraListForSession = true
    }
  }
  await listRegisteredCameras(signal, token)
}

export async function login(username: string, password: string, signal: AbortSignal): Promise<string> {
  const body = await serverRequest(serverPaths.token, { method: 'POST', signal,
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }) })
  if (!body?.access_token) throw new Error('로그인 토큰을 받지 못했습니다.')
  return body.access_token
}

export function checkServer(signal: AbortSignal) {
  return serverRequest(serverPaths.health, { signal })
}

export function revokeSession(token: string) {
  return serverRequest(serverPaths.logout, {
    method: 'POST',
    headers: bearerHeaders(token),
    signal: AbortSignal.timeout(requestTimeoutMs),
  })
}

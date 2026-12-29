import { cameraServer, sessionInvalidEvent } from './cameraServerConfig'

export function bearerHeaders(token: string) {
  return { Authorization: 'Bearer ' + token }
}

export class ServerError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export async function serverRequest(path: string, init: RequestInit) {
  const response = await fetch(cameraServer + path, { ...init, cache: 'no-store', redirect: 'error' })
  if (response.status === 204) return null
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    if (response.status === 401 && !init.signal?.aborted && path.startsWith('/video/')) {
      window.dispatchEvent(new Event(sessionInvalidEvent))
    }
    throw new ServerError(response.status, body?.message || '서버 요청 실패 (' + response.status + ')')
  }
  return response.json()
}

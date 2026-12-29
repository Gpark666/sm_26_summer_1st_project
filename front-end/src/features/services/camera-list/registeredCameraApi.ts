import type { RegisteredCamera } from '../../../types/api/camera'
import { requestTimeoutMs, serverPaths } from '../server/cameraServerConfig'
import { bearerHeaders, serverRequest } from '../server/serverRequest'

export async function listRegisteredCameras(signal: AbortSignal, token: string): Promise<RegisteredCamera[]> {
  const body = await serverRequest(serverPaths.cameras, { headers: bearerHeaders(token), signal: AbortSignal.any([signal, AbortSignal.timeout(requestTimeoutMs)]) })
  if (!Array.isArray(body?.cameras) || !body.cameras.every((row: RegisteredCamera) =>
    row && typeof row.id === 'string' && typeof row.name === 'string')) {
    throw new Error('카메라 목록 형식을 확인하세요.')
  }
  return body.cameras
}

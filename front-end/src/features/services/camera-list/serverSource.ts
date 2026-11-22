import { requestTimeoutMs, serverPaths } from './connection'
import type { CameraSource } from '../../../types/api/camera'
import { api, listRegisteredCameras } from './serverVideo'

export function serverSource(token: string): CameraSource {
  return {
    demo: false, token,
    async list(signal) {
      const cameras = await listRegisteredCameras(signal)
      return cameras.map(row => ({
        cameraId: row.id, name: row.name, location: '위치 미등록',
        status: 'unknown', lastSeenAt: null,
      }))
    },
    async remove(id) {
      await api(serverPaths.cameras + '/' + encodeURIComponent(id), {
        method: 'DELETE', headers: { Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(requestTimeoutMs),
      })
    },
  }
}

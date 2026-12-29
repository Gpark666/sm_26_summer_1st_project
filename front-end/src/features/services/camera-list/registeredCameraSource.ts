import type { CameraSource } from '../../../types/api/camera'
import { listRegisteredCameras } from './registeredCameraApi'

export function serverSource(token: string): CameraSource {
  return {
    demo: false, token,
    async list(signal) {
      const cameras = await listRegisteredCameras(signal, token)
      return cameras.map(row => ({
        cameraId: row.id, name: row.name, location: row.location || '위치 미등록',
        status: 'unknown', lastSeenAt: null,
      }))
    },
  }
}

import type { Camera } from '../../../types/api/camera'

export const cameraStatusLabels: Record<Camera['status'], string> = {
  unknown: '등록됨', online: '온라인', offline: '오프라인',
}

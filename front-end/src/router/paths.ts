export const paths = {
  live: '/live',
  camera: '/live/:cameraId',
  cameras: '/cameras',
  addCamera: '/cameras/new',
  settings: '/settings',
} as const

export const cameraPath = (id: string) => paths.live + '/' + encodeURIComponent(id)

export const menuItems = [
  { to: paths.live, label: '라이브 관제' },
  { to: paths.cameras, label: '카메라 목록' },
  { to: paths.settings, label: '관제 설정' },
]

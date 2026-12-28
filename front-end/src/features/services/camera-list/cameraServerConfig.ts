export const cameraServer = window.cameraServerOrigin || 'http://127.0.0.1:8000'
export const requestTimeoutMs = 8000
export const firstFrameTimeoutMs = 30000
export const sessionCheckIntervalMs = 10000

export const defaultUsername = 'admin'
export const serverPaths = {
  health: '/', logout: '/auth/logout', session: '/auth/session', token: '/auth/token',
  cameras: '/video/cameras', offer: '/video/offer',
} as const

export type Camera = {
  cameraId: string
  name: string
  location: string
  status: 'online' | 'offline' | 'unknown'
  lastSeenAt: string | null
}

export type CameraSource = {
  token?: string
  remove?: (cameraId: string) => Promise<void>
  demo: boolean
  list: (signal: AbortSignal, attempt: number) => Promise<Camera[]>
  playback?: (camera: Camera, signal: AbortSignal) => Promise<unknown>
}

export type RegisteredCamera = { id: string; name: string; type: string; location?: string | null }

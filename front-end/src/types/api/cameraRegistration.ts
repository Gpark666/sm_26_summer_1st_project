import type { Camera } from './camera'

export type CameraDraft = {
  name: string; location: string; memo: string
  kind: 'rtsp' | 'usb'; addressMode: 'parts' | 'url'
  host: string; port: string; path: string; url: string
  username: string; password: string; transport: 'tcp' | 'udp'
  cameraIndex: string; analysis: boolean
}
export type DraftErrors = Partial<Record<keyof CameraDraft, string>>
export type CameraRegistration = {
  name: string; location: string; memo: string; analysisEnabled: boolean
  connection: { type: 'local'; cameraIndex: number } |
    { type: 'network'; url: string; username: string; password: string; transport: 'tcp' | 'udp' }
}

export type DemoScenario = 'success' | 'test-failure' | 'save-failure'
export type TestReceipt = { id: string; expiresAt: number; demo: boolean }
export type CameraAddGateway = {
  demo: boolean
  test: (payload: CameraRegistration, scenario: DemoScenario, signal: AbortSignal) => Promise<TestReceipt>
  save: (payload: CameraRegistration, receipt: TestReceipt, signal: AbortSignal) => Promise<Camera>
  release: (receipt: TestReceipt) => void
}

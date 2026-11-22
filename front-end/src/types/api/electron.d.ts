export {}

declare global {
  interface Window {
    cameraServerOrigin?: string
    cameraSession?: {
      read(): Promise<string | null>
      write(token: string): Promise<void>
      clear(): Promise<void>
    }
  }
}

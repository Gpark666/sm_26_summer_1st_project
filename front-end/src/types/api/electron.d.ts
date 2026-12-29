export {}

declare global {
  interface Window {
    cameraServerOrigin?: string
    cameraSession?: {
      read(): Promise<string | null>
      local: boolean
      needsSetup(): Promise<boolean>
      login(username: string, password: string, setup: boolean): Promise<string | null>
      write(token: string, remember: boolean): Promise<void>
      clear(): Promise<void>
    }
  }
}

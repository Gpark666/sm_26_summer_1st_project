import { createDemoCameraAddGateway, createUnavailableCameraAddGateway, withRegisteredDemoCameras } from '../../features/services/camera-list/cameraRegistration'
import { demoSource, disconnectedSource, realSource } from '../../features/services/camera-list/cameraSources'

const demo = import.meta.env.MODE === 'desktop-demo' || import.meta.env.VITE_CAMERA_MODE === 'demo'
const legacyApi = import.meta.env.VITE_CAMERA_MODE === 'api'
export const initialSource = demo
  ? withRegisteredDemoCameras(demoSource(new URLSearchParams(window.location.search).get('scenario') ?? ''))
  : legacyApi ? realSource(import.meta.env.VITE_CAMERA_API_BASE || '/api/v1') : disconnectedSource

export const cameraAddGateway = demo ? createDemoCameraAddGateway() : createUnavailableCameraAddGateway()

// 인증 연결 후에는 실제 로그인 사용자 ID를 scope에 포함한다.
export const scope = demo ? 'demo' : 'browser'

export const usesServerSession = !demo && !legacyApi

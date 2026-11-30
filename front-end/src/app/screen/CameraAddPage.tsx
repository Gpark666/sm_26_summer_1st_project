import { useState } from 'react'
import RegisteredCameraVideoPreview from '../../component/RegisteredCameraVideoPreview'
import CameraRegistrationForm from './CameraRegistrationForm'
import type { CameraAddPageProps } from '../../hook/useCameraRegistrationForm'

export default function CameraAddPage(props: CameraAddPageProps) {
  const [preview, setPreview] = useState(false)
  if (preview) return <RegisteredCameraVideoPreview onBack={() => setPreview(false)} />
  return <CameraRegistrationForm {...props} onPreview={() => setPreview(true)} />
}

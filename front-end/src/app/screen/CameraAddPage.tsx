import { useState } from 'react'
import RegisteredCameraVideoPreview from '../../component/RegisteredCameraVideoPreview'
import CameraRegistrationForm from '../../component/CameraRegistrationForm'
import type { CameraAddPageProps } from '../../hook/useCameraRegistrationForm'

export default function CameraAddPage(props: CameraAddPageProps & { token?: string }) {
  const [preview, setPreview] = useState(false)
  if (preview) return <RegisteredCameraVideoPreview token={props.token} onBack={() => setPreview(false)} />
  return <CameraRegistrationForm {...props} onPreview={() => setPreview(true)} />
}

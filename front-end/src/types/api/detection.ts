export type Detection = {
  cameraId: string
  frameId: number
  imageWidth: number
  imageHeight: number
  objects: { className: string; confidence: number; bbox: [number, number, number, number] }[]
}

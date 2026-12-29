import type { Detection } from '../types/api/detection'

export default function DetectionOverlay({ detection }: { detection: Detection }) {
  return <svg className="vp-detections" viewBox={`0 0 ${detection.imageWidth} ${detection.imageHeight}`}
    preserveAspectRatio="xMidYMid meet" aria-label="객체 탐지 결과">
    {detection.objects.map((object, index) => {
      const [x1, y1, x2, y2] = object.bbox
      const color = object.className === 'person' ? '#40e296' : '#ffc857'
      return <g key={index}>
        <rect x={x1} y={y1} width={x2 - x1} height={y2 - y1} fill="none" stroke={color} strokeWidth={2} vectorEffect="non-scaling-stroke" />
        <text x={x1} y={Math.max(26, y1 - 8)} fill={color} fontSize={26} stroke="#111" strokeWidth={1} paintOrder="stroke">
          {object.className}
        </text>
      </g>
    })}
  </svg>
}

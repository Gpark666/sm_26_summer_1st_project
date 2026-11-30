import { useEffect, useRef, useState } from 'react'
import type { Camera } from '../types/api/camera'
import { filterCameras } from '../features/services/camera-list/cameraSources'
import type { Layout } from '../features/services/live-monitoring/monitoringGridLayout'
import { positionOf } from '../features/services/live-monitoring/cameraGridOrder'

export type CameraSlotSelectionDialogProps = {
  // 카메라를 넣을 전체 칸 번호(0부터)와 지금 그리드·위치의 칸 배치
  slot: number
  layout: Layout
  slots: readonly (Camera | null)[]
  onPick: (camera: Camera) => void
  onClose: () => void
}

// 카메라가 많아 그리드에 없는 카메라도 이 칸으로 바로 가져올 수 있게 고르는 창

export function useCameraSlotSelection({ slot, layout, slots }: CameraSlotSelectionDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  useEffect(() => {
    dialog.current?.showModal()
    search.current?.focus()
  }, [])

  const close = () => dialog.current?.close()
  const target = positionOf(slot, layout)
  const placed = slots.flatMap((row, index) => row ? [{ row, index }] : [])
  const matches = new Set(filterCameras(placed.map(item => item.row), query, '', ''))
  const shown = placed.filter(item => matches.has(item.row))

  return {
    dialog, search, query, setQuery, close, target, shown
  }
}

import type { ToiletSummary } from '../types/toilet'

export type ToiletStatusTone = 'open' | 'closed' | 'unknown'

export interface ToiletStatusInfo {
  tone: ToiletStatusTone
  label: string
  markerColor: string
}

// 실제 API 응답 필드(isOpenNow)만을 기준으로 목록 배지와 지도 마커 상태를 통일한다.
export function getToiletStatusInfo(toilet: Pick<ToiletSummary, 'isOpenNow'>): ToiletStatusInfo {
  if (toilet.isOpenNow === true) {
    return {
      tone: 'open',
      label: '이용 가능',
      markerColor: '#16865b',
    }
  }
  if (toilet.isOpenNow === false) {
    return {
      tone: 'closed',
      label: '운영 중지',
      markerColor: '#758397',
    }
  }
  return {
    tone: 'unknown',
    label: '운영 정보 없음',
    markerColor: '#7e8b99',
  }
}

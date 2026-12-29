import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { findNearbyToilets, getToiletDetail, searchToilets } from '../api/toilets'
import { AppHeader } from '../components/AppHeader'
import { Icon } from '../components/Icon'
import { hasNaverMapClientId, NaverMap } from '../components/NaverMap'
import { demoToilets } from '../data/demoFixtures'
import { useCurrentLocation } from '../hooks/useCurrentLocation'
import type { Coordinates, DataSource, ToiletDetail, ToiletSummary } from '../types/toilet'
import { getToiletStatusInfo } from '../utils/toiletStatus'

function dataSourceLabel(source: DataSource | undefined | null) {
  return source === 'user_registered' ? '사용자 등록' : '공공데이터'
}

const demoMode = import.meta.env.VITE_DEMO_MODE === 'true'
function coordinatesFor(item: ToiletSummary): Coordinates | null {
  const latitude = typeof item.latitude === 'string' ? Number(item.latitude) : item.latitude
  const longitude = typeof item.longitude === 'string' ? Number(item.longitude) : item.longitude
  if (typeof latitude !== 'number' || !Number.isFinite(latitude) || latitude < 33 || latitude > 39.7
    || typeof longitude !== 'number' || !Number.isFinite(longitude) || longitude < 124 || longitude > 132) return null
  return { latitude, longitude }
}

function coordinateQuality(item: ToiletSummary): 'valid' | 'missing' | 'invalid' {
  const latitude: unknown = item.latitude
  const longitude: unknown = item.longitude
  const isMissing = latitude === null || latitude === undefined || latitude === ''
    || longitude === null || longitude === undefined || longitude === ''
  return isMissing ? 'missing' : coordinatesFor(item) ? 'valid' : 'invalid'
}

function haversineMeters(from: Coordinates, to: Coordinates) {
  const radians = (degrees: number) => degrees * Math.PI / 180
  const latitudeDelta = radians(to.latitude - from.latitude)
  const longitudeDelta = radians(to.longitude - from.longitude)
  const value = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(radians(from.latitude)) * Math.cos(radians(to.latitude)) * Math.sin(longitudeDelta / 2) ** 2
  return Math.round(6_371_000 * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value)))
}

function sortByDistance(items: ToiletSummary[], origin: Coordinates) {
  return items.map((item, index) => {
    const coordinates = coordinatesFor(item)
    return { item: coordinates ? { ...item, distanceMeter: haversineMeters(origin, coordinates) } : { ...item, distanceMeter: null }, index, distance: coordinates ? haversineMeters(origin, coordinates) : null }
  }).sort((a, b) => {
    if (a.distance === null && b.distance !== null) return 1
    if (a.distance !== null && b.distance === null) return -1
    return a.distance === null || b.distance === null ? a.index - b.index : a.distance - b.distance
  }).map(({ item }) => item)
}

function sortNearbyByStatus(items: ToiletSummary[]) {
  const priority = (item: ToiletSummary) => item.isOpenNow === true ? 0 : item.isOpenNow === null ? 1 : 2
  return [...items].sort((a, b) => priority(a) - priority(b)
    || (a.distanceMeter ?? Number.POSITIVE_INFINITY) - (b.distanceMeter ?? Number.POSITIVE_INFINITY))
}

function validCoordinateCount(items: ToiletSummary[]) {
  return items.filter((item) => coordinatesFor(item) !== null).length
}

const REGION_ALIASES = new Map<string, string>([
  ['서울', '서울특별시'], ['서울특별시', '서울특별시'],
  ['부산', '부산광역시'], ['부산광역시', '부산광역시'],
  ['대구', '대구광역시'], ['대구광역시', '대구광역시'],
  ['인천', '인천광역시'], ['인천광역시', '인천광역시'],
  ['광주', '광주광역시'], ['광주광역시', '광주광역시'],
  ['대전', '대전광역시'], ['대전광역시', '대전광역시'],
  ['울산', '울산광역시'], ['울산광역시', '울산광역시'],
  ['세종', '세종특별자치시'], ['세종특별자치시', '세종특별자치시'],
  ['아산', '아산시'], ['아산시', '아산시'],
  ['천안', '천안시'], ['천안시', '천안시'],
  ['평택', '평택시'], ['평택시', '평택시'],
  ['수원', '수원시'], ['수원시', '수원시'],
  ['용인', '용인시'], ['용인시', '용인시'],
  ['성남', '성남시'], ['성남시', '성남시'],
  ['고양', '고양시'], ['고양시', '고양시'],
  ['화성', '화성시'], ['화성시', '화성시'],
  ['청주', '청주시'], ['청주시', '청주시'],
  ['전주', '전주시'], ['전주시', '전주시'],
  ['포항', '포항시'], ['포항시', '포항시'],
  ['창원', '창원시'], ['창원시', '창원시'],
  ['제주', '제주시'], ['제주시', '제주시'],
])

function addressCity(address: string | null | undefined) {
  const parts = (address ?? '').trim().replace(/\s+/g, ' ').split(' ')
  if (parts.length < 1 || !parts[0]) return null
  const first = parts[0]
  const firstIsProvince = /(?:특별자치도|특별자치시|특별시|광역시|도)$/.test(first) && !/^(?:서울특별시|부산광역시|대구광역시|인천광역시|광주광역시|대전광역시|울산광역시|세종특별자치시)$/.test(first)
  const candidate = firstIsProvince ? parts[1] : first
  if (!candidate) return null
  if (candidate === '충남') return '충청남도'
  if (candidate === '충북') return '충청북도'
  if (candidate === '경남') return '경상남도'
  if (candidate === '경북') return '경상북도'
  if (candidate === '전남') return '전라남도'
  if (candidate === '전북') return '전북특별자치도'
  if (candidate === '강원') return '강원특별자치도'
  if (candidate === '경기') return '경기도'
  return candidate
}

function filterRegionResults(keyword: string, items: ToiletSummary[]) {
  const normalized = keyword.trim().replace(/\s+/g, '')
  const region = REGION_ALIASES.get(normalized)
  if (!region) return items
  return items.filter((item) => {
    const road = addressCity(item.address)
    const lot = addressCity(item.lotAddress)
    if (road && lot && road !== lot) return false
    return road === region || lot === region
  })
}

function SchematicMap({ toilets, selected, currentLocation, onSelect }: { toilets: ToiletSummary[]; selected: number | null; currentLocation: Coordinates | null; onSelect: (id: number) => void }) {
  const locatedToilets = useMemo(() => toilets.filter((item) => coordinatesFor(item) !== null), [toilets])
  const points = useMemo(() => {
    if (!locatedToilets.length) return []
    const positions = locatedToilets.flatMap((item) => { const coordinates = coordinatesFor(item); return coordinates ? [{ item, coordinates }] : [] })
    const lats = [...positions.map(({ coordinates }) => coordinates.latitude), ...(currentLocation ? [currentLocation.latitude] : [])]
    const lngs = [...positions.map(({ coordinates }) => coordinates.longitude), ...(currentLocation ? [currentLocation.longitude] : [])]
    const minLat = Math.min(...lats) - 0.003, maxLat = Math.max(...lats) + 0.003
    const minLng = Math.min(...lngs) - 0.003, maxLng = Math.max(...lngs) + 0.003
    return positions.map(({ item, coordinates }) => ({ item, x: 12 + ((coordinates.longitude - minLng) / (maxLng - minLng || 1)) * 76, y: 12 + (1 - (coordinates.latitude - minLat) / (maxLat - minLat || 1)) * 76 }))
  }, [locatedToilets, currentLocation])
  const currentPoint = useMemo(() => {
    if (!currentLocation) return null
    const positions = locatedToilets.flatMap((item) => { const coordinates = coordinatesFor(item); return coordinates ? [coordinates] : [] })
    const lats = [...positions.map((coordinates) => coordinates.latitude), currentLocation.latitude]
    const lngs = [...positions.map((coordinates) => coordinates.longitude), currentLocation.longitude]
    const minLat = Math.min(...lats) - 0.003, maxLat = Math.max(...lats) + 0.003
    const minLng = Math.min(...lngs) - 0.003, maxLng = Math.max(...lngs) + 0.003
    return { x: 12 + ((currentLocation.longitude - minLng) / (maxLng - minLng || 1)) * 76, y: 12 + (1 - (currentLocation.latitude - minLat) / (maxLat - minLat || 1)) * 76 }
  }, [locatedToilets, currentLocation])
  return <div className="map-stage" role="region" aria-label="화장실 위치 도식 지도">
    <svg className="map-drawing" viewBox="0 0 800 700" preserveAspectRatio="none" aria-hidden="true">
      <rect width="800" height="700" fill="#edf2ec" />
      <path d="M-40 125 C140 175 245 115 420 158 S690 205 850 130 L850 235 C650 285 550 210 390 222 S130 280 -30 225Z" fill="#d8e8f0" />
      <g fill="none" stroke="#fff" strokeWidth="18" strokeLinecap="round">
        <path d="M-20 350 L850 420"/><path d="M55 -20 L150 730"/><path d="M340 -20 L305 730"/><path d="M620 -20 L565 730"/><path d="M-30 565 L850 490"/><path d="M-10 275 L850 310"/>
      </g>
      <g fill="none" stroke="#d8ded8" strokeWidth="2"><path d="M-20 350 L850 420"/><path d="M55 -20 L150 730"/><path d="M340 -20 L305 730"/><path d="M620 -20 L565 730"/><path d="M-30 565 L850 490"/><path d="M-10 275 L850 310"/></g>
      <g fill="#dde8d9"><rect x="190" y="365" width="92" height="110" rx="12"/><rect x="400" y="300" width="105" height="92" rx="12"/><rect x="618" y="365" width="112" height="105" rx="12"/><rect x="160" y="70" width="128" height="78" rx="12"/><rect x="435" y="520" width="95" height="88" rx="12"/></g>
      <g fill="#7d8a82" fontSize="18" fontFamily="sans-serif"><text x="345" y="275">중구청</text><text x="514" y="180">을지로</text><text x="218" y="520">서울광장</text></g>
    </svg>
    {points.map(({ item, x, y }) => <button key={item.id} className={`map-marker ${selected === item.id ? 'is-selected' : ''}`} style={{ left: `${x}%`, top: `${y}%` }} onClick={() => onSelect(item.id)} aria-label={`${item.name} 선택`} title={item.name}><Icon name="toilet" size={17}/></button>)}
    {currentPoint && <span className="current-location-marker" style={{ left: `${currentPoint.x}%`, top: `${currentPoint.y}%` }} role="img" aria-label="현재 위치" title="현재 위치"/>}
    <div className="map-caption">위치 미리보기 · 실제 지도와 다를 수 있습니다.</div>
    <div className="map-zoom"><button type="button" aria-label="확대">＋</button><button type="button" aria-label="축소">−</button></div>
  </div>
}

export function HomePage() {
  const [keyword, setKeyword] = useState('화장실')
  const [toilets, setToilets] = useState<ToiletSummary[]>(demoMode ? demoToilets : [])
  const [selected, setSelected] = useState<ToiletSummary | null>(demoMode ? demoToilets[0] : null)
  const [detail, setDetail] = useState<ToiletDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [filterAccessible, setFilterAccessible] = useState(false)
  const [filterDiaper, setFilterDiaper] = useState(false)
  const [filterOpen, setFilterOpen] = useState(false)
  const [filterHours, setFilterHours] = useState(false)
  const [filterUnisex, setFilterUnisex] = useState(false)
  const [hasSearched, setHasSearched] = useState(false)
  const [currentLocation, setCurrentLocation] = useState<Coordinates | null>(null)
  const [distanceCenter, setDistanceCenter] = useState<Coordinates | null>(null)
  const [nearestFirst, setNearestFirst] = useState(false)
  const [mapError, setMapError] = useState<string | null>(null)
  const { getCurrentLocation, isLoading: locating, error: locationError } = useCurrentLocation()
  const navigate = useNavigate()
  const searchRequestId = useRef(0)
  const searchDebounceTimer = useRef<number | null>(null)
  const hasFilters = filterAccessible || filterDiaper || filterOpen || filterHours || filterUnisex
  const shown = useMemo(() => {
    const filtered = toilets.filter((item) => (!filterAccessible || item.hasDisabledToilet)
    && (!filterDiaper || item.hasDiaperTable)
    && (!filterUnisex || item.isUnisex === true)
    && (!filterOpen || item.isOpenNow === true)
    && (!filterHours || item.openTimeInfo != null))
    return nearestFirst && distanceCenter ? sortByDistance(filtered, distanceCenter) : filtered
  }, [toilets, filterAccessible, filterDiaper, filterOpen, filterHours, filterUnisex, nearestFirst, distanceCenter])

  useEffect(() => {
    if (selected && !shown.some((item) => item.id === selected.id)) setSelected(null)
  }, [selected, shown])

  useEffect(() => {
    if (!selected || demoMode) { setDetail(null); return }
    let active = true
    getToiletDetail(String(selected.id)).then((value) => { if (active) setDetail(value) }).catch(() => { if (active) setDetail(null) })
    return () => { active = false }
  }, [selected])

  async function runSearch(event?: FormEvent, nearby = false) {
    event?.preventDefault()
    if (searchDebounceTimer.current !== null) {
      window.clearTimeout(searchDebounceTimer.current)
      searchDebounceTimer.current = null
    }
    const requestId = ++searchRequestId.current
    setLoading(true); setError(null)
    try {
      if (nearby) { setCurrentLocation(null); setDistanceCenter(null) }
      const coordinates = nearby ? await getCurrentLocation() : null
      if (requestId !== searchRequestId.current) return
      if (nearby) { setCurrentLocation(coordinates); setDistanceCenter(coordinates) }
      const result = nearby && coordinates ? await findNearbyToilets(coordinates) : await searchToilets(keyword.trim())
      if (requestId !== searchRequestId.current) return
      if (import.meta.env.DEV) {
        const coordinateCount = validCoordinateCount(result)
        console.info('[OpenToilet] 검색 API 응답', {
          responseCount: result.length,
          validCoordinateCount: coordinateCount,
          missingCoordinateCount: result.filter((item) => coordinateQuality(item) === 'missing').length,
          invalidCoordinateCount: result.filter((item) => coordinateQuality(item) === 'invalid').length,
          latitudeType: result[0] ? typeof result[0].latitude : 'no-results',
          longitudeType: result[0] ? typeof result[0].longitude : 'no-results',
          firstResult: result[0] ? { id: result[0].id, latitude: result[0].latitude, longitude: result[0].longitude } : null,
        })
      }
      // API 응답은 실제 DB 결과이므로 시설명에 DEVTEST 문자열이 있다는 이유만으로
      // 화면에서 제거하지 않는다. 데모 데이터는 demoMode일 때만 별도 fixture로 표시한다.
      // 지역 검색 분류와 조건은 백엔드가 소유한다. 프런트엔드의 부분 문자열 지역
      // 필터는 '아산리' 같은 일반 검색어까지 '아산' 지역 검색으로 오인할 수 있다.
      const userResults = filterRegionResults(keyword, result)
      if (import.meta.env.DEV) console.info('[OpenToilet] 화면 표시 결과', { apiCount: result.length, visibleCount: userResults.length })
      const distanceOrigin = coordinates ?? (nearestFirst ? distanceCenter ?? currentLocation : null)
      if (distanceOrigin) setDistanceCenter(distanceOrigin)
      const orderedResults = nearby && coordinates
        ? sortNearbyByStatus(userResults)
        : distanceOrigin ? sortByDistance(userResults, distanceOrigin) : userResults
      if (nearby && coordinates) setNearestFirst(false)
      setToilets(orderedResults); setSelected(orderedResults[0] ?? null); setHasSearched(true)
    } catch (cause) {
      if (requestId === searchRequestId.current) {
        setError(cause instanceof Error ? cause.message : '화장실 정보를 불러오지 못했습니다.')
        if (!demoMode) { setToilets([]); setSelected(null) }
      }
    } finally {
      if (requestId === searchRequestId.current) setLoading(false)
    }
  }

  async function searchAtMapCenter(center: Coordinates) {
    if (searchDebounceTimer.current !== null) {
      window.clearTimeout(searchDebounceTimer.current)
      searchDebounceTimer.current = null
    }
    const requestId = ++searchRequestId.current
    setLoading(true); setError(null); setNearestFirst(false)
    try {
      const result = await findNearbyToilets(center)
      if (requestId !== searchRequestId.current) return
      const userResults = result
      setDistanceCenter(center)
      const orderedResults = sortNearbyByStatus(userResults)
      if (import.meta.env.DEV) console.info('[OpenToilet] 지도 중심 주변 검색', {
        resultCount: orderedResults.length,
        center,
      })
      setToilets(orderedResults); setSelected(orderedResults[0] ?? null); setHasSearched(true)
    } catch (cause) {
      if (requestId === searchRequestId.current) {
        setError(cause instanceof Error ? cause.message : '지도 주변 화장실을 불러오지 못했습니다.')
        setToilets([]); setSelected(null); setHasSearched(true)
      }
    } finally {
      if (requestId === searchRequestId.current) setLoading(false)
    }
  }

  function updateKeyword(value: string) {
    setKeyword(value)
    // 입력 변경 즉시 진행 중인 검색 응답을 무효화하여 이전 결과가 새 검색을 덮지 않게 한다.
    searchRequestId.current += 1
    if (searchDebounceTimer.current !== null) window.clearTimeout(searchDebounceTimer.current)
    setError(null)
    setSelected(null)
    setToilets([])
    if (!value.trim()) {
      searchDebounceTimer.current = null
      setLoading(false)
      setHasSearched(true)
      return
    }
    setLoading(true)
    searchDebounceTimer.current = window.setTimeout(() => {
      searchDebounceTimer.current = null
      void runSearch()
    }, 350)
  }

  useEffect(() => {
    // 검색어가 비어 있으면 백엔드 계약상 빈 배열이므로, 진입 시 기본 검색어로
    // 실제 API 데이터를 먼저 보여 주고 사용자가 검색어를 바꿀 수 있게 한다.
    void runSearch()
  }, [])

  useEffect(() => () => {
    searchRequestId.current += 1
    if (searchDebounceTimer.current !== null) window.clearTimeout(searchDebounceTimer.current)
  }, [])

  const activeDetail = detail && selected?.id === detail.id ? detail : null
  const markerNumbers = new Map<number, number>()
  let markerNumber = 0
  shown.forEach((item) => { if (coordinatesFor(item)) markerNumbers.set(item.id, ++markerNumber) })
  return <div className="app-shell"><AppHeader />
    {demoMode && <div className="demo-banner">시연용 예시 정보입니다. 실제 운영 정보와 다를 수 있습니다.</div>}
    <main className="nearby-layout">
      <aside className="nearby-sidebar">
        <div className="sidebar-heading"><div><span className="eyebrow">OPEN TOILET FINDER</span><h1>주변 화장실</h1></div><span className="tiny-counter">{shown.length}곳</span></div>
        <form className="area-search" onSubmit={(event) => void runSearch(event)}><Icon name="search" size={18}/><input value={keyword} onChange={(event) => updateKeyword(event.target.value)} placeholder="지역, 주소 또는 화장실 검색" aria-label="지역, 주소 또는 화장실 검색"/><button type="submit">검색</button></form>
        <button className="location-action" type="button" disabled={locating || loading} onClick={() => void runSearch(undefined, true)}><Icon name="pin" size={17}/>{locating ? '현재 위치 확인 중' : '현재 위치에서 찾기'}</button>
        {locationError && <p className="inline-error" role="alert">{locationError}</p>}
        <div className="filter-line"><strong>필터</strong><div className="filter-actions"><button type="button" className="nearest-sort" disabled={!distanceCenter} aria-pressed={nearestFirst} title={distanceCenter ? '검색 기준 위치에서 가까운 순으로 정렬' : '현재 위치 또는 지도 주변 검색 후 사용할 수 있습니다'} onClick={() => setNearestFirst((value) => !value)}>가까운 순{nearestFirst ? ' ✓' : ''}</button></div></div>
        <div className="filter-chips" aria-label="화장실 필터">
          <button type="button" className={!hasFilters ? 'active' : ''} onClick={() => { setFilterAccessible(false); setFilterDiaper(false); setFilterOpen(false); setFilterHours(false); setFilterUnisex(false) }}>전체</button>
          <button type="button" className={filterAccessible ? 'active' : ''} onClick={() => setFilterAccessible((value) => !value)}>장애인 이용 가능</button>
          <button type="button" className={filterDiaper ? 'active' : ''} onClick={() => setFilterDiaper((value) => !value)}>기저귀 교환대</button>
          <button type="button" className={filterUnisex ? 'active' : ''} onClick={() => setFilterUnisex((value) => !value)}>남녀 공용</button>
          <button type="button" className={filterOpen ? 'active' : ''} onClick={() => setFilterOpen((value) => !value)}>이용 가능</button>
          <button type="button" className={filterHours ? 'active' : ''} onClick={() => setFilterHours((value) => !value)}>운영시간 확인</button>
        </div>
        <div className="nearby-list" aria-live="polite">
          {loading && <div className="list-message"><span className="spinner"/> 화장실 정보를 찾고 있습니다.</div>}
          {!loading && error && <div className="list-message error-copy">{error}<button onClick={() => void runSearch()}>다시 시도</button></div>}
          {!loading && !error && shown.length === 0 && <div className="list-message">{hasSearched ? '검색 결과가 없습니다. 다른 지역이나 검색어를 입력해 보세요.' : '지역이나 화장실 이름을 검색하거나 현재 위치를 확인해 보세요.'}</div>}
          {!loading && shown.map((toilet) => {
            const statusInfo = getToiletStatusInfo(toilet)
            return <button key={toilet.id} className={`nearby-item ${selected?.id === toilet.id ? 'active' : ''}`} onClick={() => { if (import.meta.env.DEV) console.info('[OpenToilet] 검색 목록 클릭', { selectedId: toilet.id, latitude: toilet.latitude, longitude: toilet.longitude, eventFired: true }); setSelected(toilet) }}>
            <span className="nearby-item-top"><span className={`status-pill is-${statusInfo.tone}`}><i className={toilet.isOpenNow ? 'dot-open' : 'dot-closed'}/>{statusInfo.label}</span><span className={`data-source data-source-source-${toilet.dataSource === 'user_registered' ? 'user' : 'public'}`}>{dataSourceLabel(toilet.dataSource)}</span><small>{toilet.distanceMeter == null ? '거리 정보 없음' : `${toilet.distanceMeter}m · 도보 약 ${Math.max(1, Math.round(toilet.distanceMeter / 80))}분`}</small></span>
            <span className="nearby-item-main"><span className="nearby-item-copy"><strong>{toilet.name}</strong><span className="nearby-address">{toilet.address}</span><span className="nearby-time"><Icon name="clock" size={14}/>{toilet.openTimeInfo || '운영시간 정보 없음'}</span></span><span className="toilet-thumb" aria-label="등록된 사진 없음"><Icon name="toilet" size={20}/><small>사진 없음</small>{markerNumbers.has(toilet.id) && <i className="toilet-number">{markerNumbers.get(toilet.id)}</i>}</span></span>
          </button>
          })}
        </div>
        <div className="sidebar-foot">정보는 공공데이터 및 사용자 제보를 바탕으로 제공됩니다.</div>
      </aside>
      <section className="map-column" aria-label="주변 화장실 지도"><div className="map-topbar"><strong>지도에서 찾기</strong><span>주변 화장실 위치</span><button type="button" onClick={() => void runSearch(undefined, true)}><Icon name="pin" size={15}/>{locating ? '현재 위치 확인 중' : '현재 위치'}</button></div>{hasNaverMapClientId() && !mapError ? <NaverMap toilets={shown} selectedId={selected?.id ?? null} currentLocation={currentLocation} searching={loading} onSearchHere={searchAtMapCenter} onSelect={(id) => { const item = toilets.find((toilet) => toilet.id === id) ?? null; if (import.meta.env.DEV) console.info('[OpenToilet] 지도 선택 전달', { markerId: id, selectedId: item?.id ?? null, idMatched: item?.id === id }); setSelected(item) }} onError={setMapError}/> : <SchematicMap toilets={shown} selected={selected?.id ?? null} currentLocation={currentLocation} onSelect={(id) => setSelected(toilets.find((item) => item.id === id) ?? null)}/>}{mapError && <div className="map-load-error" role="status">네이버 지도를 불러오지 못해 위치 미리보기를 표시합니다. {mapError}</div>}{!hasNaverMapClientId() && <div className="map-load-error" role="status">네이버 지도 Client ID를 설정하면 실제 지도를 표시합니다.</div>}</section>
      <aside className="toilet-detail-panel">
        {!selected ? <div className="detail-placeholder"><span>⌖</span><strong>화장실을 선택해 주세요</strong><p>목록이나 지도 마커를 선택하면 상세 정보가 표시됩니다.</p></div> : <>
          <div className="panel-photo"><div className="panel-photo-empty-content"><span className="photo-pin"><Icon name="toilet" size={28}/></span><span>등록된 시설 사진이 없습니다.</span></div><button type="button" aria-label="즐겨찾기">♡</button></div>
          <div className="panel-content"><span className={`status-label ${selected.isOpenNow === null ? '' : selected.isOpenNow ? 'open' : 'closed'}`}>● {selected.isOpenNow === null ? '운영 정보 없음' : selected.isOpenNow ? '현재 이용 가능' : '현재 운영 종료'}</span><h2>{selected.name}</h2><p className="panel-address"><Icon name="pin" size={14}/>{selected.address}</p>
            <div className="panel-section"><h3>운영 정보</h3><div className="panel-row"><span>운영 시간</span><strong>{selected.openTimeInfo || '정보 없음'}</strong></div></div>
            <div className="panel-section"><h3>화장실 및 편의시설</h3><div className="facility-chips"><span>{selected.hasDisabledToilet ? '장애인 화장실' : '장애인 정보 없음'}</span><span>{selected.hasDiaperTable ? '기저귀 교환대' : '기저귀 정보 없음'}</span><span>{selected.hasTissue ? '휴지 비치' : '휴지 정보 없음'}</span><span>{activeDetail?.isUnisex == null ? '남녀공용 정보 없음' : activeDetail.isUnisex ? '남녀 공용' : '남녀 구분'}</span></div><div className="panel-row"><span>남성 대변기</span><strong>{activeDetail?.maleWaterClosetCount == null ? '정보 없음' : `${activeDetail.maleWaterClosetCount}개`}</strong></div><div className="panel-row"><span>남성 소변기</span><strong>{activeDetail?.maleUrinalCount == null ? '정보 없음' : `${activeDetail.maleUrinalCount}개`}</strong></div><div className="panel-row"><span>여성 대변기</span><strong>{activeDetail?.femaleWaterClosetCount == null ? '정보 없음' : `${activeDetail.femaleWaterClosetCount}개`}</strong></div><div className="panel-row"><span>출입 정보</span><strong>{activeDetail?.doorLockCode || '현장 확인 필요'}</strong></div></div>
            <div className="panel-section recent-mini"><h3>최근 제보</h3>{activeDetail?.recentReports?.length ? <p>{activeDetail.recentReports[0].comment || activeDetail.recentReports[0].hygieneStatus}</p> : <p>{demoMode ? '최근 제보 예시 없음' : '최근 제보 정보가 없습니다.'}</p>}</div>
            <div className="panel-actions"><a className="button button-primary directions-button" href={`https://map.naver.com/p/search/${encodeURIComponent(`${selected.name} ${selected.address}`)}`} target="_blank" rel="noreferrer">네이버 지도 <span>↗</span></a><Link className="button button-outline" to={`/toilets/${selected.id}`}>상세 정보</Link></div><button className="report-error-link" type="button" onClick={() => navigate(`/report?toiletId=${selected.id}`)}>정보 오류 신고</button>
          </div>
        </>}
      </aside>
    </main>
  </div>
}

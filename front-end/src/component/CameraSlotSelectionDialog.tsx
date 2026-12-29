import { cameraStatusLabels } from '../features/services/camera-list/cameraStatus'
import { positionOf } from '../features/services/live-monitoring/cameraGridOrder'
import { useCameraSlotSelection, type CameraSlotSelectionDialogProps } from '../hook/useCameraSlotSelection'

export default function CameraSlotSelectionDialog(props: CameraSlotSelectionDialogProps) {
  const { slot, layout, slots, onPick, onClose } = props
  const {
    dialog, search, query, setQuery, close, target, shown
  } = useCameraSlotSelection(props)
  return <dialog ref={dialog} className="w01-picker" aria-labelledby="w01-picker-title" onClose={onClose}
    onClick={event => { if (event.target === event.currentTarget) close() }}>
    <div className="w01-picker-body">
      <header>
        <h2 id="w01-picker-title">{target.cell}번째 {slots[slot] ? '칸에 볼 카메라' : '빈 칸에 넣을 카메라'}</h2>
        <button className="w01-picker-close" aria-label="닫기" onClick={close}>×</button>
      </header>
      <input ref={search} type="search" aria-label="카메라 검색" placeholder="카메라명 또는 위치 검색"
        value={query} onChange={event => setQuery(event.target.value)} />
      {shown.length ? <ul>
        {shown.map(({ row, index }) => {
          const at = positionOf(index, layout)
          return <li key={row.cameraId}>
            <button disabled={index === slot} onClick={() => onPick(row)}>
              <span className={'w01-picker-dot ' + row.status} aria-hidden="true" />
              <strong>{row.name}</strong>
              <span>{row.location} · {cameraStatusLabels[row.status]}</span>
              <small>{index === slot ? '이 칸' : `${at.page}쪽 ${at.cell}번째 칸`}</small>
            </button>
          </li>
        })}
      </ul> : <p className="w01-picker-empty">검색 조건에 맞는 카메라가 없습니다.</p>}
      <p className="w01-picker-note">고른 카메라와 이 칸의 카메라가 자리를 바꿉니다.</p>
    </div>
  </dialog>
}

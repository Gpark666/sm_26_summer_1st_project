# YOLO MVP 실행

명령은 AI-server 폴더에서 실행합니다. 이번 범위는 객체 탐지뿐입니다.

주 사용 방식: 스트림 서버가 인코딩한 프레임을 POST /detect로 보내고,
반환된 JSON을 프론트에 전달합니다. AI 서버가 프론트에 직접 접속하지 않습니다.
router는 HTTP 처리, services는 유스케이스 조합, app은 추론·디코딩과 앱 초기화를 담당합니다.
아래 WebRTC 워커는 이전 pull 경로의 독립 검증 도구이며 주 서비스 경로는 아닙니다.

## 설치와 API

```powershell
python -m venv .venv
.venv/Scripts/python.exe -m pip install -r requirements.txt
$env:AI_MODEL = "models/yolo11n.pt"
.venv/Scripts/python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8001
```

가중치를 위 경로에 준비하거나 AI_MODEL을 지정하지 않으면 기본 yolo11n.pt를
Ultralytics가 처음 실행 시 다운로드합니다. AI_DEVICE=cpu,
AI_CONFIDENCE=0.25, AI_IMAGE_SIZE=640을 환경변수로 조절할 수 있습니다.

GET /health는 모델 로딩 후 준비 상태를 반환합니다.
POST /detect?camera_id=cam-001&frame_id=1의 본문은 JPEG/PNG 바이너리(최대 10 MiB)입니다.
선택 쿼리 captured_at은 타임존을 포함한 ISO 8601 촬영 시각입니다.
전달하면 결과의 capturedAt으로 보존하며, receivedAt과 구분됩니다.
스트림 서버는 결과의 cameraId/frameId와 원본 크기를 기준으로 영상·박스를 동기화해야 합니다.
메인 push 경로에서 AI 서버는 백엔드 로그인 토큰을 취득할 필요가 없습니다.
서버 간 호출 인증은 아직 연결하지 않았으므로 현재는 루프백 검증만 지원합니다.
이 API는 인증이 없는 로컬 검증용이므로 루프백 주소에서 실행합니다.

```powershell
curl.exe --fail-with-body -X POST "http://127.0.0.1:8001/detect?camera_id=cam-001&frame_id=1" -H "Content-Type: image/jpeg" --data-binary "@sample.jpg"
```

## 파일 및 백엔드 스트림

```powershell
.venv/Scripts/python.exe -m app.worker --file "data/sample.mp4" --camera-id test-01 --model models/yolo11n.pt --fps 2 --max-frames 10
$env:AI_BACKEND_USERNAME = "테스트 계정"
$env:AI_BACKEND_PASSWORD = "비밀번호"
.venv/Scripts/python.exe -m app.worker --backend http://127.0.0.1:8000 --camera-id "등록된 ID" --model models/yolo11n.pt --fps 2
```

백엔드 워커는 /auth/token 로그인 → /video/cameras 인증 조회 →
/video/offer?camera_id=... 협상 → WebRTC 수신 → 추론 → 표준출력 JSONL 순서입니다.
대기열에는 최신 프레임 하나만 보관하며 30초 수신 중단/연결 종료 시 기본 3회 재접속합니다.

현재 backend-test 630507b(backend2 061cb31)의 토큰은 JWT가 아닌 DB 세션 토큰입니다.
시간 만료/refresh API는 없고 로그아웃으로 폐기됩니다. 워커는 토큰을 메모리에 저장하고
401에 한 번 재로그인합니다. 서비스 전용 인증 API가 없어 현재 사용자 로그인 API를 사용합니다.
기존 세션을 공유하지 말고 AI 테스트용 계정을 환경변수로 지정하세요.

STUN/TURN은 별도 구성하지 않아 동일 호스트/연결 가능한 내부망 기준입니다.
백엔드가 같은 USB 카메라를 연결마다 다시 열기 때문에 관제와 동시 연결 시 장치 점유가
발생할 수 있습니다. 다중 구독은 백엔드에서 추가 확인이 필요합니다.

## 결과 계약

```json
{
  "cameraId": "cam-001", "frameId": 120,
  "receivedAt": "2026-11-29T03:00:00+00:00",
  "imageWidth": 1920, "imageHeight": 1080,
  "coordinateFormat": "xyxy_pixels", "modelVersion": "models/yolo11n.pt",
  "objects": [
    {"classId": 0, "className": "person", "category": "person", "confidence": 0.94, "bbox": [120,80,300,600]}
  ]
}
```

좌표는 원본 영상 좌측 상단 기준 [x1,y1,x2,y2] 픽셀입니다.
사람 외 모델 지원 클래스는 category=other이며 className을 보존합니다.
미지의 모든 물체를 탐지한다는 뜻은 아닙니다. 객체가 없으면 objects=[]입니다.
receivedAt은 수신/처리 시각이며 카메라 촬영 시각이 아닙니다.
파일은 sourceTimeMs가 추가됩니다. 재연결 시 frameId는 초기화됩니다.
백엔드 결과 수신 API가 아직 정의되지 않아 결과는 JSONL로 출력합니다.

## 테스트

```powershell
.venv/Scripts/python.exe -m unittest discover -s tests -v
```

모델 대역으로 좌표 변환·이미지 API·세션 재발급을 확인합니다.
실제 모델 추론과 실제 백엔드 연결은 별도 smoke test가 필요합니다.

탐지 이력 영구 저장, 일별 아카이빙, 스트림 서버의 POST 호출 및 프론트 시각화 연동은
아직 구현되어 있지 않습니다.

로컬 검증 결과: 단위/합성 WebRTC 테스트 5개 통과.
WILDTRACK cam1.mp4의 0, 30번 프레임에 실제 YOLO11n CPU 추론을 실행해
각 프레임에서 사람 14개와 배낭 1개의 탐지 결과 및 1920x1080 기준 좌표 출력을 확인했습니다.
이는 정확도 평가 결과가 아닙니다. 실제 백엔드 DB/계정/물리 카메라 통합은 미검증입니다.

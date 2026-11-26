"""
카메라 소스(목록/설정)를 JSON 파일로 관리하는 저장소 모듈입니다.

[배경 - 왜 DB가 아니라 JSON 파일인가]
- CCTV 관제 특성상 DB를 경유해 카메라를 다루는 방식은 번거롭고 관제 흐름에 맞지 않아
  DB 사용을 폐기했습니다.
- 대신 카메라 목록과 설정 정보는 JSON 파일 시스템으로 관리합니다.

[전체 흐름 - 프론트엔드 / 백엔드 / 카메라]
1) 백엔드가 서버(노트북)에 연결된 카메라를 리스트업하고 JSON 파일로 저장합니다.
2) 프론트엔드가 카메라 목록을 요청하면 JSON 파일 내용을 읽어 그대로 전달합니다.
3) 프론트엔드가 특정 카메라의 id 로 연결을 요청하면,
   JSON 파일에서 소스를 찾아 백엔드가 카메라와 직접 연결해 스트림을 생성합니다.
4) 생성한 스트림 정보를 프론트엔드에 반환합니다.

[설계 원칙]
- 프론트엔드는 카메라 "인덱스"를 직접 다루지 않습니다. (인덱스 직접 호출 금지)
  반드시 JSON 파일에 기록된 camera id 를 통해서만 카메라를 지정합니다.
- 카메라 접근은 외부 웹을 거치지 않고 백엔드가 카메라와 직접 통신합니다.
- 현재는 단일 스트림 기준이며, 추후 다중 스트림으로 확장할 수 있도록 list/dict 구조를 유지합니다.

[담당 범위]
- 이 모듈 : JSON 파일 입출력 + 카메라 소스 해석(인덱스 파싱/URL 생성) + 스트림 생성/반환
- 기존 services/video_services.py 의 VideoService : 실제 WebRTC SDP 협상(offer/answer) 등 통신
"""

import json
import logging
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Literal
from uuid import uuid4

import cv2

# 카메라 소스/트랙 클래스는 기존 서비스 코드를 그대로 재사용합니다. (중복 구현 방지)
from backend.services.video_services import (
    CameraSource,
    CameraVideoTrack,
    LocalCameraSource,
    NetworkCameraSource,
)
from backend.units.error_handler import (
    CameraNotFoundException,
    InvalidCameraRequestException,
)

logger = logging.getLogger(__name__)

# 카메라 정보를 저장할 JSON 파일 경로 (backend/config/cameras.json)
CAMERA_FILE_PATH = Path(__file__).resolve().parents[1] / "config" / "cameras.json"

# 카메라 종류 : local(로컬 웹캠/USB) | network(RTSP/HTTP)
CameraType = Literal["local", "network"]


@dataclass
class Camera:
    """JSON 파일에 한 건씩 저장되는 카메라 정보입니다."""

    id: str                          # 카메라 고유 키 (프론트엔드에는 이 값만 노출)
    name: str                        # 표시용 이름
    type: CameraType                 # local(웹캠/USB) | network(RTSP/HTTP)
    camera_index: int | None = None  # local 카메라의 OpenCV 인덱스 (JSON 에만 저장)
    camera_url: str | None = None    # network 카메라의 주소(rtsp/http)


@dataclass
class CameraStream:
    """create_stream 으로 생성된 카메라 스트림과 그 정보를 담는 값 객체입니다."""

    camera: Camera
    source: CameraSource
    track: CameraVideoTrack

    def to_response(self) -> dict:
        """프론트엔드로 반환할 스트림 정보(dict)를 만듭니다."""
        # 민감 정보(인덱스/URL)는 빼고 id/name/type 만 전달합니다.
        return {
            "status": 200,
            "message": "카메라 스트림이 생성되었습니다.",
            "camera": {
                "id": self.camera.id,
                "name": self.camera.name,
                "type": self.camera.type,
            },
        }

    def close(self) -> None:
        """생성한 스트림이 사용한 카메라 연결을 정리합니다."""
        self.source.close()


class JsonCameraRepository:
    """카메라 목록을 JSON 파일로 저장하고 조회하는 저장소입니다."""

    def __init__(self, file_path: Path | str = CAMERA_FILE_PATH) -> None:
        # 저장에 사용할 JSON 파일 경로 (테스트 시 다른 경로를 주입할 수 있습니다.)
        self.file_path = Path(file_path)

    # ------------------------------------------------------------------
    # (내부) JSON 파일 읽기 / 쓰기
    # ------------------------------------------------------------------
    def _read_all(self) -> list[Camera]:
        """JSON 파일을 읽어 Camera 목록으로 반환합니다. 파일이 없으면 빈 목록입니다."""
        if not self.file_path.exists():
            return []

        try:
            data = json.loads(self.file_path.read_text(encoding="utf-8"))
        except (json.JSONDecodeError, OSError) as exc:
            logger.warning("카메라 JSON 파일을 읽지 못했습니다: %s", exc)
            return []

        # {"cameras": [...]} 형태와 [...] 형태를 모두 허용합니다.
        items = data.get("cameras", []) if isinstance(data, dict) else data
        return [Camera(**item) for item in items]

    def _write_all(self, cameras: list[Camera]) -> None:
        """Camera 목록을 JSON 파일로 저장합니다."""
        self.file_path.parent.mkdir(parents=True, exist_ok=True)
        payload = {"cameras": [asdict(camera) for camera in cameras]}
        self.file_path.write_text(
            json.dumps(payload, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )

    # ------------------------------------------------------------------
    # (기능 1) 로컬 카메라 리스트업 -> JSON 파일 생성
    # ------------------------------------------------------------------
    def scan_local_cameras(self, max_index: int = 5) -> list[Camera]:
        """
        서버(노트북)에 연결된 로컬 카메라(노트북 웹캠, USB 웹캠 등)를 탐색합니다.
        인덱스 0 ~ max_index-1 을 열어 실제로 영상이 읽히는 카메라만 골라 JSON 파일로 저장합니다.
        """
        cameras: list[Camera] = []

        for index in range(max_index):
            capture = cv2.VideoCapture(index)
            try:
                # 실제로 열리고 프레임까지 읽히는 카메라만 사용합니다.
                if not capture.isOpened():
                    continue
                readable, _ = capture.read()
                if not readable:
                    continue
            finally:
                capture.release()

            cameras.append(
                Camera(
                    id=str(uuid4()),          # 프론트엔드가 사용할 고유 키
                    name=f"local-camera-{index}",
                    type="local",
                    camera_index=index,       # 실제 연결에 쓸 인덱스는 JSON 에만 저장
                )
            )

        self._write_all(cameras)
        logger.info(
            "로컬 카메라 %d대를 JSON 파일로 저장했습니다: %s",
            len(cameras),
            self.file_path,
        )
        return cameras

    # ------------------------------------------------------------------
    # (기능 2) JSON 파일 -> 프론트엔드 전달용 목록
    # ------------------------------------------------------------------
    def list(self) -> list[Camera]:
        """JSON 파일에 저장된 카메라 목록(원본)을 반환합니다."""
        return self._read_all()

    def list_for_frontend(self) -> list[dict]:
        """
        프론트엔드로 넘길 형태(dict)로 카메라 목록을 가공합니다.
        민감 정보(카메라 인덱스, URL 등)는 노출하지 않고 id/name/type 만 전달합니다.
        """
        return [
            {"id": camera.id, "name": camera.name, "type": camera.type}
            for camera in self._read_all()
        ]

    def get(self, camera_id: str) -> Camera | None:
        """camera id 로 단일 카메라 정보를 조회합니다. (인덱스 직접 호출 대신 id 사용)"""
        return next(
            (camera for camera in self._read_all() if camera.id == camera_id),
            None,
        )

    # ------------------------------------------------------------------
    # (기능 3) 프론트엔드 연결 요청 -> 스트림 생성
    # ------------------------------------------------------------------
    def _build_source(self, camera: Camera) -> int | str:
        """
        카메라 정보를 OpenCV 가 사용할 소스 값으로 변환합니다.
        = "카메라 인덱스 파싱 / URL 생성" 단계
        - local  : camera_index(int) 를 그대로 사용
        - network: camera_url(str, rtsp/http) 을 그대로 사용
        """
        if camera.type == "local":
            if camera.camera_index is None:
                raise InvalidCameraRequestException(
                    "local 카메라에 camera_index 정보가 없습니다."
                )
            return camera.camera_index

        if camera.type == "network":
            if not camera.camera_url:
                raise InvalidCameraRequestException(
                    "network 카메라에 camera_url 정보가 없습니다."
                )
            return camera.camera_url

        raise InvalidCameraRequestException(
            f"지원하지 않는 카메라 타입입니다: {camera.type}"
        )

    def create_stream(self, camera_id: str) -> CameraStream:
        """
        프론트엔드의 연결 요청(camera id)을 받아 실제 카메라 스트림을 생성합니다.
        1) JSON 파일에서 camera id 로 카메라 정보를 찾습니다.
        2) 카메라 정보를 OpenCV 소스(인덱스/URL)로 변환합니다.
        3) 백엔드가 카메라와 직접 연결해 프레임을 읽는 소스를 만듭니다.
        4) WebRTC 로 송출 가능한 영상 트랙(스트림)으로 감쌉니다.
        """
        camera = self.get(camera_id)
        if camera is None:
            raise CameraNotFoundException(f"camera id={camera_id} 를 찾을 수 없습니다.")

        if camera.type == "local":
            source: CameraSource = LocalCameraSource(int(self._build_source(camera)))
        else:
            source = NetworkCameraSource(str(self._build_source(camera)))

        track = CameraVideoTrack(source)
        logger.info(
            "카메라 스트림 생성 완료: camera_id=%s, type=%s",
            camera.id,
            camera.type,
        )
        return CameraStream(camera=camera, source=source, track=track)

    # ------------------------------------------------------------------
    # (기능 4) 생성한 스트림 정보 반환
    # ------------------------------------------------------------------
    def create_stream_response(self, camera_id: str) -> dict:
        """
        연결 요청을 받아 스트림을 생성하고, 프론트엔드에 반환할 정보(dict)를 만듭니다.
        (스트림 객체 자체는 WebRTC 협상에서 사용하고, 프론트엔드에는 요약 정보를 반환합니다.)
        """
        stream = self.create_stream(camera_id)
        return stream.to_response()


# 애플리케이션 전역에서 재사용하는 저장소 인스턴스
camera_repository = JsonCameraRepository()


def get_camera_list_response() -> dict:
    """
    프론트엔드의 카메라 목록 요청에 그대로 반환할 응답(dict)을 만듭니다.
    기존 라우터의 GET /video/cameras 응답 형식({"cameras": [...]})과 동일합니다.
    """
    return {"cameras": camera_repository.list_for_frontend()}

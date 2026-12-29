"""
카메라 소스(목록/설정)를 JSON 파일로 관리하는 저장소 모듈입니다.

[배경 - 왜 DB가 아니라 JSON 파일인가]
- CCTV 관제 특성상 DB를 경유해 카메라를 다루는 방식은 번거롭고 관제 흐름에 맞지 않아
  DB 사용을 폐기했습니다.
- 대신 카메라 목록과 설정 정보는 JSON 파일 시스템으로 관리합니다.

[전체 흐름 - 프론트엔드 / 백엔드 / 카메라]
1) 백엔드가 서버에 연결된 로컬 카메라를 탐색(scan)하거나, 네트워크 카메라를 API 로 등록해
   JSON 파일에 기록합니다.
2) 프론트엔드가 카메라 목록을 요청하면 JSON 파일 내용을 읽어 공개용 목록만 전달합니다.
3) 프론트엔드가 특정 카메라의 id 로 연결을 요청하면,
   JSON 파일에서 소스를 찾아 백엔드가 카메라와 직접 연결합니다.
4) 연결 상태(on/off/error)를 JSON 에 기록합니다.

[설계 원칙]
- 프론트엔드는 카메라 "인덱스"를 직접 다루지 않습니다. (인덱스 직접 호출 금지)
  반드시 JSON 파일에 기록된 camera id 를 통해서만 카메라를 지정합니다.
- 카메라 접근은 외부 웹을 거치지 않고 백엔드가 카메라와 직접 통신합니다.
- 현재는 단일 스트림 기준이며, 추후 다중 스트림으로 확장할 수 있도록 list/dict 구조를 유지합니다.

[역할 분리]
- 이 모듈(저장소) : JSON 파일 입출력 + 카메라 id 조회 + 카메라 상태 기록
- services/video_services.py 의 VideoService : 실제 카메라 소스 생성과 WebRTC SDP 협상

[카메라 등록 방식 - 두 가지 병행]
1) 탐색(scan)  : 서버에 붙은 로컬 카메라(웹캠/USB)를 자동 탐색해 JSON 에 기록
2) API 등록    : 네트워크 카메라(RTSP/HTTP) 등을 POST /video/cameras 로 JSON 에 기록
"""

from __future__ import annotations

import os
import json
import logging
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Literal
from uuid import uuid4

import cv2

logger = logging.getLogger(__name__)

# 카메라 정보를 저장할 JSON 파일 경로 (backend/config/cameras.json)
CAMERA_FILE_PATH = Path(os.environ["CCTV_CAMERA_FILE"]) if os.environ.get("CCTV_CAMERA_FILE") else Path(__file__).resolve().parents[1] / "config" / "cameras.json"

# 카메라 종류 : local(로컬 웹캠/USB) | network(RTSP/HTTP) | webrtc(휴대폰/브라우저)
CameraType = Literal["local", "network", "webrtc"]

# 카메라 연결 상태 : on(연결 중) | off(미연결) | error(오류)
CameraStatus = Literal["on", "off", "error"]


@dataclass
class Camera:
    """JSON 파일에 한 건씩 저장되는 카메라 정보입니다."""

    id: str                          # 카메라 고유 키 (프론트엔드에는 이 값만 노출)
    name: str                        # 표시용 이름
    type: CameraType                 # local(웹캠/USB) | network(RTSP/HTTP) | webrtc
    location: str | None = None      # 카메라 등록 장소(설치 위치 라벨)
    camera_index: int | None = None  # local 카메라의 OpenCV 인덱스 (JSON 에만 저장)
    camera_url: str | None = None    # network 카메라의 주소(rtsp/http) (JSON 에만 저장)
    status: CameraStatus = "off"     # 카메라 연결 상태 (on/off/error)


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
    # (등록 방식 1) 로컬 카메라 탐색 -> JSON 파일 기록
    # ------------------------------------------------------------------
    def scan_local_cameras(self, max_index: int = 5) -> list[Camera]:
        """
        서버(노트북)에 연결된 로컬 카메라(노트북 웹캠, USB 웹캠 등)를 탐색합니다.
        인덱스 0 ~ max_index-1 을 열어 실제로 영상이 읽히는 카메라만 JSON 에 반영합니다.

        [병합 규칙]
        - 기존에 등록된 네트워크 카메라는 그대로 유지합니다.
        - 기존 로컬 카메라는 camera_index 가 같으면 id/이름/장소/상태를 보존합니다.
        """
        found_indexes: list[int] = []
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

            found_indexes.append(index)

        existing = self._read_all()

        # 기존 로컬 카메라를 camera_index 로 찾아 재사용합니다. (id/상태 보존)
        local_by_index = {
            camera.camera_index: camera
            for camera in existing
            if camera.type == "local" and camera.camera_index is not None
        }
        # 네트워크(API 등록) 카메라는 그대로 유지합니다.
        kept = [camera for camera in existing if camera.type != "local"]

        scanned: list[Camera] = []
        for index in found_indexes:
            previous = local_by_index.get(index)
            if previous is not None:
                scanned.append(previous)
                continue

            scanned.append(
                Camera(
                    id=str(uuid4()),          # 프론트엔드가 사용할 고유 키
                    name=f"local-camera-{index}",
                    type="local",
                    camera_index=index,       # 실제 연결에 쓸 인덱스는 JSON 에만 저장
                    status="off",
                )
            )

        merged = kept + scanned
        self._write_all(merged)
        logger.info(
            "로컬 카메라 탐색 완료: 발견 %d대, 저장 위치=%s",
            len(scanned),
            self.file_path,
        )
        return merged

    # ------------------------------------------------------------------
    # (등록 방식 2) API 등록 -> JSON 파일 기록
    # ------------------------------------------------------------------
    def create(
        self,
        name: str,
        camera_type: CameraType,
        camera_index: int | None = None,
        camera_url: str | None = None,
        location: str | None = None,
    ) -> Camera:
        """
        카메라를 JSON 파일에 새로 등록합니다.
        주로 탐색이 불가능한 네트워크 카메라(RTSP/HTTP) 등록에 사용합니다.
        """
        camera = Camera(
            id=str(uuid4()),
            name=name,
            type=camera_type,
            location=location,
            camera_index=camera_index,
            camera_url=camera_url,
            status="off",
        )

        cameras = self._read_all()
        cameras.append(camera)
        self._write_all(cameras)
        logger.info("카메라 등록 완료: id=%s, name=%s, type=%s", camera.id, name, camera_type)
        return camera

    # ------------------------------------------------------------------
    # (조회) 목록 / 단일 / 프론트 전달용
    # ------------------------------------------------------------------
    def list(self) -> list[Camera]:
        """JSON 파일에 저장된 카메라 목록(원본)을 반환합니다."""
        return self._read_all()

    def get(self, camera_id: str) -> Camera | None:
        """camera id 로 단일 카메라 정보를 조회합니다. (인덱스 직접 호출 대신 id 사용)"""
        return next(
            (camera for camera in self._read_all() if camera.id == camera_id),
            None,
        )

    def list_for_frontend(self) -> list[dict]:
        """
        프론트엔드로 넘길 형태(dict)로 카메라 목록을 가공합니다.
        민감 정보(카메라 인덱스, URL 등)는 노출하지 않고
        id / name / type / location(등록 장소) / status(상태) 만 전달합니다.
        """
        return [
            {
                "id": camera.id,
                "name": camera.name,
                "type": camera.type,
                "location": camera.location,
                "status": camera.status,
            }
            for camera in self._read_all()
        ]

    # ------------------------------------------------------------------
    # (상태) 카메라 연결 상태 기록
    # ------------------------------------------------------------------
    def update_status(self, camera_id: str, status: CameraStatus) -> Camera | None:
        """
        camera id 의 연결 상태(on/off/error)를 JSON 에 기록합니다.
        JSON 에 없는 id(예: 휴대폰 카메라)는 아무 것도 하지 않습니다.
        """
        cameras = self._read_all()
        target: Camera | None = None
        for camera in cameras:
            if camera.id == camera_id:
                camera.status = status
                target = camera

        if target is not None:
            self._write_all(cameras)
            logger.info("카메라 상태 변경: id=%s -> %s", camera_id, status)
        return target


# 애플리케이션 전역에서 재사용하는 저장소 인스턴스
camera_repository = JsonCameraRepository()


def get_camera_list_response() -> dict:
    """
    프론트엔드의 카메라 목록 요청에 그대로 반환할 응답(dict)을 만듭니다.
    기존 라우터의 GET /video/cameras 응답 형식({"cameras": [...]})과 동일합니다.
    """
    return {"cameras": camera_repository.list_for_frontend()}

from fastapi import APIRouter, Depends

from backend.routers.auth_dependencies import get_current_user
from backend.services.camera_repository import camera_repository
from backend.services.detection_services import detection_service
from backend.units.error_handler import CameraNotFoundException

router = APIRouter(prefix='/video', tags=['detection'])


@router.get('/cameras/{camera_id}/detections')
async def latest_detection(camera_id: str, _user=Depends(get_current_user)):
    if camera_repository.get(camera_id) is None:
        raise CameraNotFoundException('등록된 카메라가 없습니다.')
    return detection_service.latest(camera_id)

import asyncio
import os
import logging
from contextlib import asynccontextmanager
from functools import partial

from fastapi import FastAPI

from .inference.detector import Detector
from router.detection_router import router
from services.detection_service import DetectionService


def create_app(detector=None):
    class DetectionAccessFilter(logging.Filter):
        def filter(self, record):
            args = record.args
            if os.getenv('VERBOSE_HTTP_LOGS') == '1' or not isinstance(args, tuple) or len(args) != 5:
                return True
            return not (str(args[2]).split('?', 1)[0] == '/detect' and 200 <= int(args[4]) < 400)

    access_logger = logging.getLogger('uvicorn.access')
    if not any(getattr(item, '_ai_detection_filter', False) for item in access_logger.filters):
        access_filter = DetectionAccessFilter()
        access_filter._ai_detection_filter = True
        access_logger.addFilter(access_filter)
    @asynccontextmanager
    async def lifespan(app):
        model = detector or await asyncio.to_thread(partial(
            Detector, weights=os.getenv("AI_MODEL", "yolo11n.pt"),
            confidence=float(os.getenv("AI_CONFIDENCE", "0.25")),
            image_size=int(os.getenv("AI_IMAGE_SIZE", "640")),
            device=os.getenv("AI_DEVICE", "cpu")))
        app.state.detection_service = DetectionService(model)
        yield

    app = FastAPI(title="Camera Object Detection MVP", lifespan=lifespan)

    app.include_router(router)
    return app


app = create_app()

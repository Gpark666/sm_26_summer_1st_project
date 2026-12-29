"""Local ASGI integration: stream frame -> real YOLO -> authenticated result API."""
import asyncio
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

import cv2
import httpx
from av import VideoFrame
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'AI-server'))

from app.main import create_app
from app.inference.detector import Detector
from backend.main import app
from backend.db.database import Base, get_db
from backend.services.auth_services import create_initial_user
from backend.services.detection_services import detection_service
from backend.services.video_services import CameraSource, CameraVideoTrack


class DetectionIntegrationTests(unittest.IsolatedAsyncioTestCase):
    async def test_stream_frame_real_model_and_session(self):
        video = ROOT / 'AI-server/data/datasets/WILDTRACK/videos/cam1.mp4'
        weights = ROOT / 'AI-server/models/yolo11n.pt'
        if not video.exists() or not weights.exists():
            self.skipTest('Local video and model weights required')
        capture = cv2.VideoCapture(str(video))
        ok, image = capture.read()
        capture.release()
        self.assertTrue(ok)
        detector = Detector(weights=str(weights))
        ai = create_app(detector)
        engine = create_engine('sqlite://', connect_args={'check_same_thread': False}, poolclass=StaticPool)
        Base.metadata.create_all(engine)
        with Session(engine) as db:
            create_initial_user(db, 'integration', 'local-test-password')

        def database():
            with Session(engine) as db:
                yield db

        class Source(CameraSource):
            async def read(self):
                return VideoFrame.from_ndarray(image, format='bgr24')
            def close(self):
                pass

        app.dependency_overrides[get_db] = database
        old_url = detection_service.url
        try:
            async with ai.router.lifespan_context(ai):
                detection_service.url = 'http://ai'
                detection_service.client = httpx.AsyncClient(transport=httpx.ASGITransport(app=ai), timeout=10)
                async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url='http://backend') as client:
                    with patch('backend.routers.detection_router.camera_repository.get', return_value=object()):
                        path = '/video/cameras/integration-cam/detections'
                        self.assertEqual((await client.get(path)).status_code, 401)
                        token = (await client.post('/auth/token', json={'username': 'integration', 'password': 'local-test-password'})).json()['access_token']
                        headers = {'Authorization': 'Bearer ' + token}
                        track = CameraVideoTrack(Source(), 'integration-cam')
                        try:
                            frame = await track.recv()
                            self.assertEqual(frame.width, 1920)
                            await detection_service.tasks['integration-cam']
                        finally:
                            track.stop()
                        response = await client.get(path, headers=headers)
                        data = response.json()
                        self.assertEqual(response.status_code, 200)
                        self.assertEqual(data['status'], 'ready')
                        self.assertTrue(any(row['className'] == 'person' for row in data['detection']['objects']))
                        self.assertEqual(data['detection']['imageWidth'], 1920)
                        await client.post('/auth/logout', headers=headers)
                        self.assertEqual((await client.get(path, headers=headers)).status_code, 401)
        finally:
            await detection_service.close()
            detection_service.url = old_url
            app.dependency_overrides.clear()
            engine.dispose()

    async def test_inflight_bound_and_failure_does_not_block_video(self):
        old_url = detection_service.url
        detection_service.url = 'http://ai'
        gate = asyncio.Event()
        async def handler(request):
            await gate.wait()
            return httpx.Response(503)
        detection_service.client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
        import numpy as np
        frame = VideoFrame.from_ndarray(np.zeros((40, 40, 3), dtype=np.uint8), format='bgr24')
        try:
            detection_service.submit('test', 0, frame)
            first = detection_service.tasks['test']
            detection_service.submit('test', 1, frame)
            self.assertIs(detection_service.tasks['test'], first)
            gate.set()
            await first
            self.assertEqual(detection_service.latest('test')['status'], 'unavailable')
        finally:
            await detection_service.close()
            detection_service.url = old_url

"""Bounded, best-effort AI calls; inference never blocks video delivery."""
import asyncio
import logging
import os
import time
from datetime import datetime, timezone

import cv2
import httpx

logger = logging.getLogger(__name__)


class DetectionService:
    def __init__(self):
        self.url = os.getenv("AI_SERVER_URL", "").rstrip("/")
        self.interval = 1 / max(0.1, float(os.getenv("AI_DETECTION_FPS", "2")))
        self.tasks = {}
        self.last_sent = {}
        self.results = {}
        self.updated = {}
        self.client = None

    def submit(self, camera_id, frame_id, frame):
        if not self.url:
            return
        now = time.monotonic()
        task = self.tasks.get(camera_id)
        if (task and not task.done()) or now - self.last_sent.get(camera_id, 0) < self.interval:
            return
        self.last_sent[camera_id] = now
        self.tasks[camera_id] = asyncio.create_task(self._analyze(camera_id, frame_id, frame))

    async def _analyze(self, camera_id, frame_id, frame):
        captured_at = datetime.now(timezone.utc).isoformat()
        try:
            def encode():
                ok, encoded = cv2.imencode('.jpg', frame.to_ndarray(format='bgr24'))
                if not ok:
                    raise ValueError("JPEG encoding failed")
                return encoded.tobytes()
            image = await asyncio.to_thread(encode)
            if self.client is None:
                self.client = httpx.AsyncClient(timeout=5, follow_redirects=False)
            response = await self.client.post(self.url + '/detect', params={
                'camera_id': camera_id, 'frame_id': frame_id, 'captured_at': captured_at},
                content=image, headers={'Content-Type': 'image/jpeg'})
            response.raise_for_status()
            data = response.json()
            if (data.get('cameraId') != camera_id or data.get('frameId') != frame_id
                    or not isinstance(data.get('objects'), list)
                    or not isinstance(data.get('imageWidth'), int) or data['imageWidth'] <= 0
                    or not isinstance(data.get('imageHeight'), int) or data['imageHeight'] <= 0):
                raise ValueError("Unexpected detection response")
            self.results[camera_id] = {'status': 'ready', 'detection': data}
            self.updated[camera_id] = time.monotonic()
        except Exception as exc:
            logger.warning('AI request failed: camera=%s type=%s', camera_id, type(exc).__name__)
            self.results[camera_id] = {'status': 'unavailable', 'detection': None}
            self.updated[camera_id] = time.monotonic()

    def latest(self, camera_id):
        if not self.url:
            return {'status': 'disabled', 'detection': None}
        if time.monotonic() - self.updated.get(camera_id, 0) > 5:
            return {'status': 'pending', 'detection': None}
        return self.results.get(camera_id, {'status': 'pending', 'detection': None})

    async def close(self):
        for task in self.tasks.values():
            task.cancel()
        await asyncio.gather(*self.tasks.values(), return_exceptions=True)
        self.tasks.clear()
        if self.client:
            await self.client.aclose()
            self.client = None
        self.results.clear()
        self.updated.clear()
        self.last_sent.clear()


detection_service = DetectionService()

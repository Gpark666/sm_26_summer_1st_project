import unittest
import asyncio
from unittest.mock import patch
from types import SimpleNamespace
import cv2
import httpx
import numpy as np
from fastapi.testclient import TestClient
from app.backend import BackendClient
from app.inference.detector import Detector
from app.main import create_app
from app.worker import stream_once


def fake_detector(rows):
    class Data:
        def cpu(self): return self
        def tolist(self): return rows
    class Model:
        def predict(self, **kwargs):
            return [SimpleNamespace(boxes=SimpleNamespace(data=Data()), names={0: 'person', 1: 'bicycle'})]
    return Detector(model=Model())


class DetectionTests(unittest.TestCase):
    def test_coordinates_and_categories(self):
        detector = fake_detector([[-10, 2, 250, 90, .9, 0], [4, 5, 40, 60, .8, 1], [1, 1, 1, 5, .8, 0]])
        event = detector.detect(np.zeros((100, 200, 3), dtype=np.uint8), 'a', 7)
        self.assertEqual(event['frameId'], 7)
        self.assertEqual(len(event['objects']), 2)
        self.assertEqual(event['objects'][0]['bbox'], [0., 2., 200., 90.])
        self.assertEqual(event['objects'][0]['category'], 'person')
        self.assertEqual(event['objects'][1]['category'], 'other')

    def test_image_api_and_empty_result(self):
        with TestClient(create_app(fake_detector([]))) as client:
            _, image = cv2.imencode('.jpg', np.zeros((60, 80, 3), dtype=np.uint8))
            response = client.post('/detect?camera_id=cam-1', content=image.tobytes())
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.json()['objects'], [])
            self.assertEqual(response.json()['imageWidth'], 80)
            self.assertEqual(client.post('/detect?camera_id=x', content=b'bad').status_code, 400)
            self.assertEqual(client.post('/detect?camera_id=x', content=b'').status_code, 400)
            self.assertEqual(client.post('/detect', content=image.tobytes()).status_code, 422)
            response = client.post('/detect?camera_id=cam-1&frame_id=8&captured_at=2026-11-29T03:00:00Z', content=image.tobytes())
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.json()['capturedAt'], '2026-11-29T03:00:00+00:00')
            self.assertEqual(response.json()['frameId'], 8)
            self.assertEqual(client.post('/detect?camera_id=x&captured_at=2026-11-29T03:00:00', content=image.tobytes()).status_code, 422)


class AuthTests(unittest.IsolatedAsyncioTestCase):
    async def test_401_reauthenticates_once(self):
        calls = []
        logins = []
        def handler(request):
            if request.url.path == '/auth/token':
                logins.append(1)
                return httpx.Response(200, json={'access_token': f'token-{len(logins)}'})
            calls.append(request.headers.get('Authorization'))
            return httpx.Response(401 if len(calls) == 1 else 200, json={'cameras': []})
        client = BackendClient('http://backend', 'service', 'secret', transport=httpx.MockTransport(handler))
        try:
            self.assertEqual(await client.request('GET', '/video/cameras'), {'cameras': []})
            self.assertEqual(calls, ['Bearer token-1', 'Bearer token-2'])
            self.assertEqual(len(logins), 2)
        finally:
            await client.close()


class StreamTests(unittest.IsolatedAsyncioTestCase):
    async def test_webrtc_frame_to_detection(self):
        from aiortc import RTCPeerConnection, RTCSessionDescription, VideoStreamTrack
        remote = RTCPeerConnection()
        class Client:
            async def request(self, method, path, **kwargs):
                if path == '/video/cameras':
                    return {'cameras': [{'id': 'cam-1'}]}
                await remote.setRemoteDescription(RTCSessionDescription(**kwargs['json']))
                remote.addTrack(VideoStreamTrack())
                await remote.setLocalDescription(await remote.createAnswer())
                return {'sdp': remote.localDescription.sdp, 'type': 'answer'}
        args = SimpleNamespace(camera_id='cam-1', fps=2, max_frames=1)
        try:
            with patch('app.worker.emit') as output:
                await asyncio.wait_for(stream_once(args, fake_detector([]), Client()), 30)
                event = output.call_args.args[0]
                self.assertEqual(event['cameraId'], 'cam-1')
                self.assertEqual(event['imageWidth'], 640)
                self.assertEqual(event['objects'], [])
        finally:
            await remote.close()

    async def test_persistent_401_does_not_loop(self):
        def handler(request):
            if request.url.path == '/auth/token':
                return httpx.Response(200, json={'access_token': 'token'})
            return httpx.Response(401, json={})
        client = BackendClient('http://backend', 'service', 'secret', transport=httpx.MockTransport(handler))
        try:
            with self.assertRaises(httpx.HTTPStatusError):
                await client.request('GET', '/video/cameras')
        finally:
            await client.close()

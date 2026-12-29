"""File smoke tests or authenticated backend WebRTC -> detection JSONL."""
import argparse
import asyncio
import json
import os
import sys
import time
from datetime import datetime, timezone

from .backend import BackendClient
from .inference.detector import Detector


def emit(event):
    print(json.dumps(event, ensure_ascii=False), flush=True)


def run_file(args, detector):
    import cv2
    capture = cv2.VideoCapture(args.file)
    try:
        if not capture.isOpened():
            raise RuntimeError("Cannot open input video")
        fps = capture.get(cv2.CAP_PROP_FPS) or 30
        stride = max(1, round(fps / args.fps))
        index = 0
        count = 0
        while True:
            ok, frame = capture.read()
            if not ok:
                break
            if index % stride == 0:
                event = detector.detect(frame, args.camera_id, index)
                event["sourceTimeMs"] = capture.get(cv2.CAP_PROP_POS_MSEC)
                emit(event)
                count += 1
                if args.max_frames and count >= args.max_frames:
                    break
            index += 1
    finally:
        capture.release()


async def stream_once(args, detector, client):
    from aiortc import RTCPeerConnection, RTCSessionDescription
    from aiortc.mediastreams import MediaStreamError

    cameras = await client.request("GET", "/video/cameras")
    if not any(c.get("id") == args.camera_id for c in cameras.get("cameras", [])):
        raise ValueError("Requested cameraId is not registered on backend")
    pc = RTCPeerConnection()
    queue = asyncio.Queue(maxsize=1)
    tasks = set()

    async def receive(track):
        index = 0
        try:
            while True:
                frame = await track.recv()
                item = (index, datetime.now(timezone.utc).isoformat(), frame)
                if queue.full():
                    queue.get_nowait()
                queue.put_nowait(item)
                index += 1
        except MediaStreamError:
            if queue.full():
                queue.get_nowait()
            queue.put_nowait(None)

    @pc.on("track")
    def on_track(track):
        if track.kind == "video":
            task = asyncio.create_task(receive(track))
            tasks.add(task)

    try:
        pc.addTransceiver("video", direction="recvonly")
        await asyncio.wait_for(pc.setLocalDescription(await pc.createOffer()), 30)
        answer = await client.request("POST", "/video/offer", params={"camera_id": args.camera_id},
                                      json={"sdp": pc.localDescription.sdp, "type": "offer"})
        await pc.setRemoteDescription(RTCSessionDescription(sdp=answer["sdp"], type=answer["type"]))
        last = 0.
        count = 0
        while True:
            item = await asyncio.wait_for(queue.get(), timeout=30)
            if item is None:
                raise ConnectionError("Backend video track ended")
            index, received, frame = item
            now = time.monotonic()
            if now - last < 1 / args.fps:
                continue
            last = now
            event = await asyncio.to_thread(detector.detect, frame.to_ndarray(format="bgr24"),
                                            args.camera_id, index, received)
            emit(event)
            count += 1
            if args.max_frames and count >= args.max_frames:
                return
    finally:
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        await pc.close()


async def run_backend(args, detector):
    username, password = os.getenv("AI_BACKEND_USERNAME"), os.getenv("AI_BACKEND_PASSWORD")
    if not username or not password:
        raise ValueError("Set AI_BACKEND_USERNAME and AI_BACKEND_PASSWORD")
    client = BackendClient(args.backend, username, password)
    try:
        for attempt in range(args.retries + 1):
            try:
                await stream_once(args, detector, client)
                return
            except (ValueError,):
                raise
            except Exception as exc:
                # Avoid printing HTTP URLs, SDP, credentials or tokens.
                print(f"Stream attempt {attempt + 1} failed ({type(exc).__name__})", file=sys.stderr)
                if attempt == args.retries:
                    raise RuntimeError("Backend stream failed; check server/auth/network") from None
                await asyncio.sleep(min(2 ** attempt, 10))
    finally:
        await client.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--file", help="Local video path")
    source.add_argument("--backend", help="Backend origin, e.g. http://127.0.0.1:8000")
    parser.add_argument("--camera-id", required=True)
    parser.add_argument("--model", default=os.getenv("AI_MODEL", "yolo11n.pt"))
    parser.add_argument("--device", default=os.getenv("AI_DEVICE", "cpu"))
    parser.add_argument("--fps", type=float, default=2)
    parser.add_argument("--max-frames", type=int, default=0)
    parser.add_argument("--retries", type=int, default=3)
    args = parser.parse_args()
    if args.fps <= 0 or args.max_frames < 0 or args.retries < 0:
        parser.error("fps must be positive; max-frames and retries must be nonnegative")
    detector = Detector(weights=args.model, device=args.device)
    if args.file:
        run_file(args, detector)
    else:
        asyncio.run(run_backend(args, detector))


if __name__ == "__main__":
    main()

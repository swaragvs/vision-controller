import asyncio
import json
import math
import os
import threading
import time
from pathlib import Path

import cv2
import mediapipe as mp
from websockets.asyncio.server import serve
from websockets.exceptions import ConnectionClosed


clients = set()
data_lock = threading.Lock()
host = os.environ.get("HAND_STREAM_HOST", "localhost")
port = int(os.environ.get("HAND_STREAM_PORT", "8765"))
PINCH_START_THRESHOLD = 0.060
PINCH_RELEASE_THRESHOLD = 0.085


def update_pinch_state(pinching, pinch_distance):
    if not pinching and pinch_distance < PINCH_START_THRESHOLD:
        return True
    if pinching and pinch_distance > PINCH_RELEASE_THRESHOLD:
        return False
    return pinching


latest_data = {
    "x": 0.5,
    "y": 0.5,
    "z": 0.0,
    "pinching": False,
    "pinch_distance": None,
    "hand_detected": False,
    "landmarks": [],
    "frame_width": 0,
    "frame_height": 0,
    "frame_id": 0,
    "captured_at_ms": 0,
    "inference_ms": 0.0,
}


async def handler(websocket):
    clients.add(websocket)
    print("Browser connected", flush=True)
    try:
        await websocket.wait_closed()
    finally:
        clients.discard(websocket)
        print("Browser disconnected", flush=True)


async def broadcast_loop(stop_event):
    while not stop_event.is_set():
        with data_lock:
            message = json.dumps(latest_data.copy())

        for websocket in tuple(clients):
            try:
                await websocket.send(message)
            except ConnectionClosed:
                clients.discard(websocket)

        await asyncio.sleep(1 / 30)


def camera_loop(stop_event):
    model_path = Path(__file__).resolve().parents[1] / "hand_landmarker.task"
    options = mp.tasks.vision.HandLandmarkerOptions(
        base_options=mp.tasks.BaseOptions(model_asset_path=str(model_path)),
        running_mode=mp.tasks.vision.RunningMode.VIDEO,
        num_hands=1,
    )

    cap = cv2.VideoCapture(0)

    try:
        if not cap.isOpened():
            raise RuntimeError("Could not open webcam 0")

        with mp.tasks.vision.HandLandmarker.create_from_options(options) as landmarker:
            stats_started = time.perf_counter()
            camera_frames = 0
            inference_frames = 0
            inference_time_ms = 0.0
            frame_id = 0
            pinching = False

            while cap.isOpened() and not stop_event.is_set():
                success, frame = cap.read()

                if not success:
                    print("Could not read a frame from webcam 0", flush=True)
                    break

                captured_at_ms = time.time_ns() / 1_000_000
                camera_frames += 1
                frame = cv2.flip(frame, 1)
                height, width, _ = frame.shape
                rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
                image = mp.Image(
                    image_format=mp.ImageFormat.SRGB,
                    data=rgb,
                )
                timestamp = time.monotonic_ns() // 1_000_000
                inference_started = time.perf_counter()
                result = landmarker.detect_for_video(image, timestamp)
                inference_ms = (time.perf_counter() - inference_started) * 1000
                inference_frames += 1
                inference_time_ms += inference_ms
                frame_id += 1

                with data_lock:
                    latest_data.update({
                        "frame_id": frame_id,
                        "captured_at_ms": captured_at_ms,
                        "inference_ms": inference_ms,
                        "frame_width": width,
                        "frame_height": height,
                    })

                    if result.hand_landmarks:
                        landmarks = result.hand_landmarks[0]
                        index_tip = landmarks[8]
                        thumb_tip = landmarks[4]
                        pinch_distance = math.dist(
                            (thumb_tip.x, thumb_tip.y, thumb_tip.z),
                            (index_tip.x, index_tip.y, index_tip.z),
                        )
                        pinching = update_pinch_state(pinching, pinch_distance)

                        latest_data.update({
                            "x": index_tip.x,
                            "y": index_tip.y,
                            "z": index_tip.z,
                            "pinching": pinching,
                            "pinch_distance": pinch_distance,
                            "hand_detected": True,
                            "landmarks": [
                                {"x": point.x, "y": point.y, "z": point.z}
                                for point in landmarks
                            ],
                        })

                        for point in landmarks:
                            px = int(point.x * width)
                            py = int(point.y * height)

                            cv2.circle(
                                frame,
                                (px, py),
                                5,
                                (0, 255, 0),
                                -1,
                            )
                    else:
                        pinching = False
                        latest_data.update({
                            "pinching": pinching,
                            "pinch_distance": None,
                            "hand_detected": False,
                            "landmarks": [],
                        })

                stats_now = time.perf_counter()
                stats_elapsed = stats_now - stats_started
                if stats_elapsed >= 1:
                    print(
                        "Performance: "
                        f"camera_fps={camera_frames / stats_elapsed:.1f}, "
                        f"inference_fps={inference_frames / stats_elapsed:.1f}, "
                        f"inference_ms_avg="
                        f"{inference_time_ms / inference_frames:.1f}",
                        flush=True,
                    )
                    stats_started = stats_now
                    camera_frames = 0
                    inference_frames = 0
                    inference_time_ms = 0.0

                cv2.imshow("MediaPipe Hand Tracking", frame)

                if cv2.waitKey(1) & 0xFF == ord("q"):
                    break
    finally:
        stop_event.set()
        cap.release()
        cv2.destroyAllWindows()


async def main():
    stop_event = threading.Event()

    async with serve(handler, host, port):
        print(f"Hand stream server running on ws://{host}:{port}", flush=True)
        camera_task = asyncio.create_task(asyncio.to_thread(camera_loop, stop_event))
        broadcast_task = asyncio.create_task(broadcast_loop(stop_event))

        try:
            await asyncio.gather(camera_task, broadcast_task)
        finally:
            stop_event.set()
            broadcast_task.cancel()
            await asyncio.gather(broadcast_task, return_exceptions=True)


if __name__ == "__main__":
    asyncio.run(main())

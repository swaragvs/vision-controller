# Vision Controller

A browser-based 3D interaction system that lets users select, grab, drag and release virtual objects using hand gestures captured through a webcam.

## Overview

Vision Controller uses MediaPipe Hand Landmarker to detect and track hand movements in real time. The detected landmarks are processed to identify pinch gestures and control object interactions inside a Three.js environment.

The project explores webcam-based interaction with 3D environments, focusing on responsive object manipulation, cursor stability and reliable gesture recognition.

## Features

- Real-time hand landmark detection using MediaPipe Hand Landmarker.
- 21-point hand landmark tracking.
- Pinch gesture detection using separate grab and release thresholds.
- Cursor smoothing using a One Euro filter.
- Raycasting-based object selection in Three.js.
- Grab, drag and release interactions with 3D objects.
- Person segmentation and background compositing for the AR view.

## How It Works

The system follows a modular processing pipeline:

```text
Webcam Input
    ↓
MediaPipe Hand Landmarker
    ↓
Hand Landmark Processing
    ↓
Pinch Gesture Detection
    ↓
Cursor Smoothing and Interaction Logic
    ↓
Object Selection and Dragging
    ↓
Three.js Rendering
```

Each stage handles a specific part of the interaction process, allowing individual components to be tested and improved independently.

## Technology Stack

| Area | Technology |
|---|---|
| Hand Tracking | MediaPipe Tasks Vision |
| 3D Rendering | Three.js |
| Gesture Recognition | JavaScript |
| Cursor Smoothing | One Euro Filter |
| Build Tool | Vite |
| Runtime | Browser / Web APIs |

## Getting Started

### Requirements

- Node.js
- A modern Chromium-based browser
- Webcam
- Camera access through HTTPS or localhost

### Installation

```bash
git clone https://github.com/swaragvs/vision-controller.git
cd vision-controller
npm install
npm run dev
```

Open the local URL displayed by Vite and grant webcam access when prompted.

## Controls

| Action | Gesture |
|---|---|
| Move cursor | Move index finger |
| Grab object | Pinch thumb and index finger |
| Drag object | Maintain pinch and move hand |
| Release object | Release pinch |

## Development Focus

The project also explores improvements to the reliability and responsiveness of webcam-based interaction:

- Reducing cursor jitter and unintended movement.
- Improving pinch detection and gesture stability.
- Preventing accidental object selection and dropped interactions.
- Handling temporary hand-tracking loss.
- Improving responsiveness through better frame processing.
- Evaluating filtering and gesture-recognition approaches.

## Known Limitations

- Monocular webcam tracking does not provide reliable physical depth estimation.
- Object dragging is constrained to a defined interaction plane.
- Tracking quality depends on lighting, background conditions and camera quality.
- Fast hand movements and partial hand occlusion can affect tracking stability.

## Future Improvements

- Worker-based inference and timestamp-aware frame processing.
- Stable cursor anchoring during pinch interactions.
- Calibrated gesture classification.
- More robust interaction-state management.
- Recording and replay for testing.
- Automated interaction and performance testing.
- Quantitative evaluation of latency, jitter and gesture accuracy.

## References

- [MediaPipe](https://developers.google.com/mediapipe)
- [Three.js](https://threejs.org/)
- Casiez, Roussel and Vogel, *1€ Filter: A Simple Speed-based Low-pass Filter for Noisy Input in Interactive Systems*, CHI 2012.

import './style.css';
import handLandmarkerModel from '../../hand_landmarker.task?url';
import Stats from 'stats.js';

import { createScene } from './scene/createScene.js';
import { createCamera } from './scene/createCamera.js';
import { createRenderer } from './scene/createRenderer.js';
import { addLighting } from './scene/lighting.js';
import { createCube } from './objects/cube.js';
import { createHandPipeline } from './interaction/handPipeline.js';
import { createCoordinateTransform } from './interaction/coordinateTransform.js';
import { createFrameClock } from './interaction/frameClock.js';
import { isHandObservation } from './interaction/handObservation.js';
import {
  CONFIG,
  loadCursorTuning,
  saveCursorTuning
} from './config.js';
import {
  calculateMetrics,
  LandmarkRecorder,
  parseJsonLines,
  serializeJsonLines
} from './recording/recording.js';
import { replayRecordings } from './recording/replay.js';

const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17]
];

const scene = createScene();
const camera = createCamera();
const renderer = createRenderer();
addLighting(scene);

let tuningLoad;
try {
  tuningLoad = loadCursorTuning(window.localStorage);
} catch (error) {
  console.error('Could not access saved cursor tuning:', error);
  tuningLoad = {
    ...loadCursorTuning(null),
    warning: `Could not access saved cursor tuning: ${error.message}`
  };
}
const cursorTuning = tuningLoad.settings;
const cube = createCube(scene);
const video = document.querySelector('#camera-background');
const coordinateTransform = createCoordinateTransform(
  camera,
  video,
  cursorTuning
);
const handPipeline = createHandPipeline(
  camera,
  cube,
  coordinateTransform,
  cursorTuning
);
const recorder = new LandmarkRecorder(
  import.meta.hot ? import.meta.hot.data.recorderState : null
);
const cameraStatus = document.querySelector('#camera-status');
const handOverlay = document.querySelector('#hand-overlay');
const handOverlayContext = handOverlay.getContext('2d');
const interactionCursor = document.querySelector('#interaction-cursor');
const recordingCondition = document.querySelector('#recording-condition');
const recordingButton = document.querySelector('#recording-toggle');
const tuningButton = document.querySelector('#cursor-tuning-toggle');
const pinchLabelButton = document.querySelector('#pinch-label-toggle');
const handLabelButton = document.querySelector('#hand-label-toggle');
const downloadButton = document.querySelector('#recording-download');
const replayInput = document.querySelector('#replay-file');
const recordingStatus = document.querySelector('#recording-status');
const metricsOutput = document.querySelector('#metrics-output');
const stats = new Stats();
const frameTimePanelIndex = stats.dom.children.length;
const videoFrameTimePanel = stats.addPanel(
  new Stats.Panel('VIDEO MS', '#0ff', '#002')
);
const droppedFramesPanel = stats.addPanel(
  new Stats.Panel('DROPPED', '#f08', '#201')
);
stats.showPanel(frameTimePanelIndex);
document.body.appendChild(stats.dom);

let trackingWorker = null;
let trackingWorkerReady = false;
let trackingWorkerFailed = false;
let inferenceInFlight = false;
let activeFrameId = null;
let inferenceRequestStartedAt = null;
let cameraStream = null;
let videoFrameRequestId = null;
let animationFrameId = null;
let lastVideoTime = -1;
let lastPresentedFrames = null;
let lastVideoCaptureTimestamp = null;
let droppedFrameCount = 0;
let lastFrameId = 0;
let lastAnimationTimestamp = null;
let tuningGui = null;
let disposed = false;
const frameClock = createFrameClock();

const performanceWindow = {
  startedAt: performance.now(),
  frames: 0,
  videoFrameMs: [],
  inferenceMs: [],
  roundTripMs: [],
  endToEndMs: [],
  droppedFrames: 0,
  skippedBusy: 0
};

function setCameraStatus(message) {
  const isHidden = !message;
  if (cameraStatus.textContent === message && cameraStatus.hidden === isHidden) {
    return;
  }
  cameraStatus.textContent = message;
  cameraStatus.hidden = isHidden;
}

function resizeHandOverlay() {
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 1);
  handOverlay.width = Math.round(window.innerWidth * pixelRatio);
  handOverlay.height = Math.round(window.innerHeight * pixelRatio);
  handOverlayContext.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
}

function drawHandLandmarks(landmarks) {
  handOverlayContext.clearRect(0, 0, window.innerWidth, window.innerHeight);
  if (landmarks.length !== 21) return;

  handOverlayContext.lineWidth = 2;
  handOverlayContext.strokeStyle = '#00ff88';
  handOverlayContext.beginPath();
  for (const [start, end] of HAND_CONNECTIONS) {
    handOverlayContext.moveTo(
      landmarks[start].x * window.innerWidth,
      landmarks[start].y * window.innerHeight
    );
    handOverlayContext.lineTo(
      landmarks[end].x * window.innerWidth,
      landmarks[end].y * window.innerHeight
    );
  }
  handOverlayContext.stroke();

  handOverlayContext.fillStyle = '#00ff88';
  for (const landmark of landmarks) {
    handOverlayContext.beginPath();
    handOverlayContext.arc(
      landmark.x * window.innerWidth,
      landmark.y * window.innerHeight,
      4,
      0,
      2 * Math.PI
    );
    handOverlayContext.fill();
  }
}

function drawInteractionCursor(position, targetValid) {
  if (!position) {
    interactionCursor.hidden = true;
    return;
  }

  interactionCursor.hidden = false;
  interactionCursor.style.left = `${position.x * window.innerWidth}px`;
  interactionCursor.style.top = `${position.y * window.innerHeight}px`;
  interactionCursor.dataset.targetValid = String(targetValid);
}

function percentile(samples, ratio) {
  if (samples.length === 0) return null;
  const sorted = [...samples].sort((first, second) => first - second);
  return Number(sorted[Math.ceil(ratio * sorted.length) - 1].toFixed(1));
}

function recordDroppedFrames(count = 1) {
  if (count <= 0) return;
  droppedFrameCount += count;
  performanceWindow.droppedFrames += count;
  droppedFramesPanel.update(
    droppedFrameCount,
    Math.max(1, droppedFrameCount)
  );
}

function recordPerformance(observation, roundTripMs, endToEndMs) {
  if (!import.meta.env.DEV) return;

  const now = performance.now();
  performanceWindow.frames += 1;
  performanceWindow.inferenceMs.push(observation.inferenceMs);
  performanceWindow.roundTripMs.push(roundTripMs);
  performanceWindow.endToEndMs.push(endToEndMs);
  if (
    now - performanceWindow.startedAt
    < CONFIG.handTracking.performanceLogIntervalMs
  ) return;

  const elapsedMs = now - performanceWindow.startedAt;
  console.info('Hand tracking performance', {
    inferenceResultsPerSecond: Number(
      (performanceWindow.frames * 1000 / elapsedMs).toFixed(1)
    ),
    videoFrameMs: {
      p50: percentile(performanceWindow.videoFrameMs, 0.5),
      p95: percentile(performanceWindow.videoFrameMs, 0.95)
    },
    workerInferenceMs: {
      p50: percentile(performanceWindow.inferenceMs, 0.5),
      p95: percentile(performanceWindow.inferenceMs, 0.95),
      p99: percentile(performanceWindow.inferenceMs, 0.99)
    },
    requestRoundTripMs: {
      p50: percentile(performanceWindow.roundTripMs, 0.5),
      p95: percentile(performanceWindow.roundTripMs, 0.95)
    },
    endToEndMs: {
      p95: percentile(performanceWindow.endToEndMs, 0.95)
    },
    droppedFrames: performanceWindow.droppedFrames,
    skippedBusyFrames: performanceWindow.skippedBusy
  });

  performanceWindow.startedAt = now;
  performanceWindow.frames = 0;
  performanceWindow.videoFrameMs = [];
  performanceWindow.inferenceMs = [];
  performanceWindow.roundTripMs = [];
  performanceWindow.endToEndMs = [];
  performanceWindow.droppedFrames = 0;
  performanceWindow.skippedBusy = 0;
}

function scheduleVideoFrame() {
  if (disposed || trackingWorkerFailed) return;
  if (typeof video.requestVideoFrameCallback === 'function') {
    videoFrameRequestId = video.requestVideoFrameCallback(handleVideoFrame);
  } else {
    videoFrameRequestId = requestAnimationFrame(handleVideoFrame);
  }
}

function handleVideoFrame(timestamp, metadata = {}) {
  if (
    disposed
    || trackingWorkerFailed
    || !trackingWorkerReady
    || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA
  ) {
    scheduleVideoFrame();
    return;
  }

  if (
    typeof video.requestVideoFrameCallback !== 'function'
    && video.currentTime === lastVideoTime
  ) {
    scheduleVideoFrame();
    return;
  }
  lastVideoTime = video.currentTime;

  const tCapture = frameClock(timestamp, metadata);
  if (tCapture === null) {
    recordDroppedFrames();
    scheduleVideoFrame();
    return;
  }

  if (Number.isFinite(metadata.presentedFrames)) {
    if (
      lastPresentedFrames !== null
      && metadata.presentedFrames > lastPresentedFrames
    ) {
      recordDroppedFrames(
        metadata.presentedFrames - lastPresentedFrames - 1
      );
    }
    lastPresentedFrames = metadata.presentedFrames;
  }

  if (lastVideoCaptureTimestamp !== null) {
    const videoFrameMs = tCapture - lastVideoCaptureTimestamp;
    if (videoFrameMs > 0) {
      performanceWindow.videoFrameMs.push(videoFrameMs);
      videoFrameTimePanel.update(
        videoFrameMs,
        CONFIG.stats.videoFrameTimeMaxMs
      );
    }
  }
  lastVideoCaptureTimestamp = tCapture;

  if (inferenceInFlight) {
    performanceWindow.skippedBusy += 1;
    recordDroppedFrames();
    scheduleVideoFrame();
    return;
  }

  inferenceInFlight = true;
  activeFrameId = ++lastFrameId;
  inferenceRequestStartedAt = performance.now();
  const frameId = activeFrameId;
  const frameWidth = video.videoWidth;
  const frameHeight = video.videoHeight;

  createImageBitmap(video).then((bitmap) => {
    if (disposed || trackingWorkerFailed || !trackingWorker) {
      bitmap.close();
      if (activeFrameId === frameId) {
        inferenceInFlight = false;
        activeFrameId = null;
      }
      return;
    }

    trackingWorker.postMessage({
      type: 'frame',
      frameId,
      tCapture,
      frameWidth,
      frameHeight,
      bitmap
    }, [bitmap]);
  }).catch((error) => {
    if (activeFrameId !== frameId) return;
    console.error('Could not prepare a camera frame for hand tracking:', error);
    inferenceInFlight = false;
    activeFrameId = null;
    failTrackingWorker('Could not process camera frames. Reload the page to try again.');
  });

  scheduleVideoFrame();
}

function handleTrackingWorkerMessage({ data }) {
  if (disposed) return;

  if (data.type === 'ready') {
    trackingWorkerReady = true;
    performanceWindow.startedAt = performance.now();
    setCameraStatus('');
    return;
  }

  if (data.type === 'error') {
    console.error('Browser hand tracking worker failed:', data.message);
    failTrackingWorker(
      'Hand tracking stopped unexpectedly. Check your connection and reload.'
    );
    return;
  }

  const observations = Array.isArray(data.observations)
    ? data.observations
    : [data.observation];
  const lockedHandId = handPipeline.getLockedHandId();
  const observation = lockedHandId === null
    ? observations[0] || data.observation
    : observations.find((hand) => hand.handId === lockedHandId) || {
      ...data.observation,
      handId: lockedHandId,
      handedness: null,
      score: null,
      landmarks: [],
      worldLandmarks: []
    };
  if (
    data.type !== 'result'
    || !inferenceInFlight
    || !Array.isArray(observations)
    || observations.some((hand) => !isHandObservation(hand))
    || !isHandObservation(observation)
    || observation.frameId !== activeFrameId
  ) {
    failTrackingWorker('Hand tracking returned an invalid frame. Reload the page to try again.');
    return;
  }

  const resultTimestamp = performance.now();
  const roundTripMs = resultTimestamp - inferenceRequestStartedAt;
  const endToEndMs = resultTimestamp - observation.tCapture;
  inferenceInFlight = false;
  activeFrameId = null;
  recordPerformance(observation, roundTripMs, endToEndMs);

  const viewport = {
    width: window.innerWidth,
    height: window.innerHeight
  };
  const prepared = handPipeline.prepareObservation({
    ...observation,
    receivedAt: resultTimestamp
  }, viewport);

  drawHandLandmarks(prepared.landmarks);
  const interactionTimestamp = observation.tCapture;
  const processed = handPipeline.updateInteraction(
    prepared,
    viewport,
    interactionTimestamp
  );
  drawInteractionCursor(prepared.cursorAnchor, processed.targetValid);
  if (!processed.handDetected) {
    setCameraStatus('Show a hand in view to control the cube.');
  } else if (processed.state === 'ARMING') {
    setCameraStatus(processed.targetValid
      ? 'Pinch detected over the cube. Hold briefly to grab.'
      : 'Pinch detected. Move the orange ring onto the cube to grab.');
  } else if (
    processed.state === 'GRABBED'
    || processed.state === 'DRAGGING'
  ) {
    setCameraStatus('Cube grabbed. Move your hand, then release to drop.');
  } else if (processed.state === 'RECOVERING') {
    setCameraStatus('Tracking is recovering. Hold your hand steady.');
  } else if (prepared.pinching) {
    setCameraStatus('Pinch detected. Move the orange ring onto the cube to grab.');
  } else {
    setCameraStatus('Move the orange ring over the cube, then pinch to grab.');
  }

  recorder.addFrame({
    frameId: observation.frameId,
    timestamp: observation.tCapture,
    tCapture: observation.tCapture,
    tInferDone: observation.tInferDone,
    handId: observation.handId,
    handedness: observation.handedness,
    landmarks: observation.landmarks,
    worldLandmarks: observation.worldLandmarks,
    score: observation.score,
    interactionTimestamp,
    frameWidth: observation.frameWidth,
    frameHeight: observation.frameHeight,
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
    inferenceMs: observation.inferenceMs,
    endToEndMs,
    pinching: processed.pinching,
    handDetected: processed.handDetected,
    cursor: processed.cursor,
    cursorVelocity: processed.cursorVelocity
  });
}

function failTrackingWorker(message) {
  trackingWorkerFailed = true;
  trackingWorkerReady = false;
  inferenceInFlight = false;
  activeFrameId = null;
  if (trackingWorker) {
    trackingWorker.terminate();
    trackingWorker = null;
  }
  setCameraStatus(message);
}

function startTrackingWorker() {
  try {
    trackingWorker = new Worker(
      new URL('./workers/handTrackingWorker.js', import.meta.url),
      { type: 'module' }
    );
  } catch (error) {
    console.error('Could not create the hand tracking worker:', error);
    failTrackingWorker('Could not start hand tracking. Reload the page to try again.');
    return;
  }

  trackingWorker.addEventListener('message', handleTrackingWorkerMessage);
  trackingWorker.addEventListener('error', (event) => {
    console.error('Hand tracking worker crashed:', event.error || event.message);
    failTrackingWorker('Hand tracking stopped unexpectedly. Reload the page to try again.');
  });
  trackingWorker.addEventListener('messageerror', () => {
    failTrackingWorker('Could not read a hand tracking result. Reload the page to try again.');
  });
  try {
    trackingWorker.postMessage({
      type: 'initialize',
      modelAssetPath: handLandmarkerModel,
      pageTimeOrigin: performance.timeOrigin
    });
  } catch (error) {
    console.error('Could not initialize the hand tracking worker:', error);
    failTrackingWorker('Could not load hand tracking. Check your connection and reload.');
  }
}

async function startCameraAndTracking() {
  setCameraStatus('Starting camera and hand tracking...');

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: CONFIG.camera.facingMode,
        width: {
          ideal: CONFIG.camera.width,
          max: CONFIG.camera.width
        },
        height: {
          ideal: CONFIG.camera.height,
          max: CONFIG.camera.height
        }
      },
      audio: false
    });
    if (disposed) {
      for (const track of stream.getTracks()) track.stop();
      return;
    }
    cameraStream = stream;
  } catch (error) {
    console.error('Could not start the camera:', error);
    const message = error && error.name === 'NotReadableError'
      ? 'Camera is busy. Close other camera apps or tabs and reload.'
      : 'Camera unavailable. Allow camera access and reload.';
    setCameraStatus(message);
    return;
  }

  video.srcObject = cameraStream;
  try {
    await video.play();
  } catch (error) {
    console.error('Could not play the camera stream:', error);
    for (const track of cameraStream.getTracks()) track.stop();
    cameraStream = null;
    video.srcObject = null;
    setCameraStatus('Could not start camera playback. Reload the page to try again.');
    return;
  }

  if (disposed) {
    for (const track of cameraStream.getTracks()) track.stop();
    return;
  }

  startTrackingWorker();
  scheduleVideoFrame();
}

function animate(timestamp = performance.now()) {
  if (disposed) return;
  animationFrameId = requestAnimationFrame(animate);
  const deltaSeconds = lastAnimationTimestamp === null
    ? 0
    : Math.max(0, (timestamp - lastAnimationTimestamp) / 1000);
  lastAnimationTimestamp = timestamp;
  stats.begin();
  handPipeline.tick(timestamp);
  handPipeline.dampDisplay(deltaSeconds);
  renderer.render(scene, camera);
  stats.end();
}

function updateRecordingControls() {
  recordingButton.textContent = recorder.recording
    ? 'Stop recording (R)'
    : 'Start recording (R)';
  pinchLabelButton.disabled = !recorder.recording;
  pinchLabelButton.textContent = recorder.expectedPinching
    ? 'Pinch: closed (P)'
    : 'Pinch: open (P)';
  pinchLabelButton.setAttribute(
    'aria-pressed',
    String(recorder.expectedPinching)
  );
  handLabelButton.disabled = !recorder.recording;
  handLabelButton.textContent = recorder.expectedHandPresent
    ? 'Expected hand: visible (H)'
    : 'Expected hand: away (H)';
  handLabelButton.setAttribute(
    'aria-pressed',
    String(recorder.expectedHandPresent)
  );
  recordingCondition.disabled = recorder.recording;
  downloadButton.disabled = recorder.recording || recorder.rows.length === 0;
  recordingStatus.textContent = recorder.recording
    ? `Recording ${recorder.sessionType}; expected hand: ${
      recorder.expectedHandPresent ? 'visible' : 'away'
    }; expected pinch: ${recorder.expectedPinching ? 'closed' : 'open'}`
    : recorder.rows.length > 0
      ? `${recorder.rows.length} frames captured. Download or replay the JSONL file.`
      : 'Ready. R starts/stops; P labels pinch; H labels hand visibility; D downloads.';
}

async function toggleCursorTuning() {
  if (tuningGui) {
    tuningGui.destroy();
    tuningGui = null;
    tuningButton.textContent = 'Cursor tuning';
    return;
  }

  tuningButton.disabled = true;
  try {
    const { createCursorTuningGui } = await import(
      './interaction/cursorTuningGui.js'
    );
    tuningGui = createCursorTuningGui(cursorTuning, () => {
      try {
        saveCursorTuning(cursorTuning, window.localStorage);
        if (tuningLoad.warning) tuningLoad.warning = null;
        recordingStatus.textContent = 'Cursor tuning saved in this browser.';
      } catch (error) {
        console.error('Could not persist cursor tuning:', error);
        recordingStatus.textContent = `Could not save cursor tuning: ${error.message}`;
      }
    });
    tuningButton.textContent = 'Hide cursor tuning';
  } catch (error) {
    console.error('Could not load cursor tuning controls:', error);
    recordingStatus.textContent = `Could not load cursor tuning: ${error.message}`;
  } finally {
    tuningButton.disabled = false;
  }
}

function showMetrics(title, metrics) {
  metricsOutput.textContent = `${title}\n${JSON.stringify(metrics, null, 2)}`;
}

function toggleRecording() {
  try {
    if (recorder.recording) {
      const rows = recorder.stop();
      showMetrics('Live recording metrics', calculateMetrics(rows));
    } else {
      recorder.start(recordingCondition.value);
      metricsOutput.textContent = 'Recording in progress. Stop to calculate metrics.';
    }
    updateRecordingControls();
  } catch (error) {
    console.error('Could not change recording state:', error);
    recordingStatus.textContent = error.message;
  }
}

function downloadRecording() {
  if (recorder.recording) {
    recordingStatus.textContent = 'Stop recording before downloading the JSONL file.';
    return;
  }

  try {
    const contents = serializeJsonLines(recorder.rows);
    const blob = new Blob([contents], { type: 'application/x-ndjson' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const safeCondition = (recorder.sessionType || 'session')
      .replace(/[^a-z0-9-]+/gi, '-');
    link.href = url;
    link.download = `hand-tracking-${safeCondition}-${new Date()
      .toISOString()
      .replace(/[:.]/g, '-')}.jsonl`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  } catch (error) {
    console.error('Could not download the recording:', error);
    recordingStatus.textContent = error.message;
  }
}

function toggleExpectedPinching() {
  if (!recorder.recording) return;
  recorder.toggleExpectedPinching();
  updateRecordingControls();
}

function toggleExpectedHandPresence() {
  if (!recorder.recording) return;
  recorder.toggleExpectedHandPresent();
  updateRecordingControls();
}

async function replaySelectedFile() {
  const files = Array.from(replayInput.files);
  if (files.length === 0) return;

  try {
    const recordings = await Promise.all(files.map(async (file) => ({
      name: file.name,
      rows: parseJsonLines(await file.text())
    })));
    const result = replayRecordings(recordings, cursorTuning);
    showMetrics(
      `Replay metrics (${result.files.length} files; repeat verified per file)`,
      {
        capturedBaseline: result.sessions,
        replayRuns: result.files.map((file) => ({
          name: file.name,
          frameCount: file.frameCount,
          metrics: file.replayMetrics
        }))
      }
    );
    const frameCount = result.files.reduce(
      (total, file) => total + file.frameCount,
      0
    );
    recordingStatus.textContent = `Replayed ${frameCount} frames from ${
      result.files.length
    } file(s); repeated metrics match.`;
  } catch (error) {
    console.error('Could not replay the selected recording:', error);
    recordingStatus.textContent = `Replay failed: ${error.message}`;
  } finally {
    replayInput.value = '';
  }
}

function handleRecorderHotkeys(event) {
  if (
    event.altKey
    || event.ctrlKey
    || event.metaKey
    || event.target instanceof HTMLInputElement
    || event.target instanceof HTMLSelectElement
    || event.target instanceof HTMLTextAreaElement
  ) {
    return;
  }

  const key = event.key.toLowerCase();
  if (key === CONFIG.recorder.recordKey) {
    event.preventDefault();
    toggleRecording();
  } else if (key === CONFIG.recorder.downloadKey) {
    event.preventDefault();
    downloadRecording();
  } else if (recorder.recording && key === CONFIG.recorder.pinchLabelKey) {
    event.preventDefault();
    toggleExpectedPinching();
  } else if (recorder.recording && key === CONFIG.recorder.handPresenceKey) {
    event.preventDefault();
    toggleExpectedHandPresence();
  }
}

recordingButton.addEventListener('click', toggleRecording);
tuningButton.addEventListener('click', toggleCursorTuning);
pinchLabelButton.addEventListener('click', toggleExpectedPinching);
handLabelButton.addEventListener('click', toggleExpectedHandPresence);
downloadButton.addEventListener('click', downloadRecording);
replayInput.addEventListener('change', replaySelectedFile);
window.addEventListener('keydown', handleRecorderHotkeys);
updateRecordingControls();
if (tuningLoad.warning) {
  console.warn(tuningLoad.warning);
  recordingStatus.textContent = tuningLoad.warning;
}

startCameraAndTracking();
resizeHandOverlay();
animate();

function cleanup() {
  if (disposed) return;
  disposed = true;
  window.removeEventListener('beforeunload', cleanup);
  window.removeEventListener('resize', handleResize);
  window.removeEventListener('keydown', handleRecorderHotkeys);
  if (videoFrameRequestId !== null) {
    if (typeof video.cancelVideoFrameCallback === 'function') {
      video.cancelVideoFrameCallback(videoFrameRequestId);
    } else {
      cancelAnimationFrame(videoFrameRequestId);
    }
  }
  if (animationFrameId !== null) cancelAnimationFrame(animationFrameId);
  if (trackingWorker) trackingWorker.terminate();
  trackingWorker = null;
  handPipeline.destroy();
  if (tuningGui) tuningGui.destroy();
  stats.dom.remove();
  if (cameraStream) {
    for (const track of cameraStream.getTracks()) track.stop();
  }
  video.pause();
  video.srcObject = null;
}

window.addEventListener('beforeunload', cleanup, { once: true });
if (import.meta.hot) {
  import.meta.hot.dispose((data) => {
    data.recorderState = recorder.exportState();
    cleanup();
  });
}

function handleResize() {
  resizeHandOverlay();
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
}

window.addEventListener('resize', handleResize);

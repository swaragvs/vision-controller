import assert from 'node:assert/strict';
import test from 'node:test';

import {
  calculateMetrics,
  LandmarkRecorder,
  parseJsonLines,
  serializeJsonLines
} from '../src/recording/recording.js';
import {
  replayRecording,
  replayRecordings
} from '../src/recording/replay.js';

function frame(overrides = {}) {
  return {
    frameId: 1,
    timestamp: 1000,
    tCapture: 1000,
    tInferDone: 1008,
    handId: null,
    interactionTimestamp: 1001,
    handedness: null,
    landmarks: [],
    worldLandmarks: [],
    score: null,
    frameWidth: 640,
    frameHeight: 480,
    viewportWidth: 800,
    viewportHeight: 600,
    inferenceMs: 8,
    endToEndMs: 14,
    expectedPinching: false,
    expectedHandPresent: true,
    pinching: false,
    handDetected: false,
    cursor: null,
    cursorVelocity: { x: 12, y: -3 },
    sessionType: 'stationary-hand',
    ...overrides
  };
}

test('recorder stores required landmarks and explicit evaluation labels as JSONL', () => {
  const recorder = new LandmarkRecorder();
  recorder.start('repeated-pinch-release');
  recorder.toggleExpectedPinching();
  recorder.addFrame(frame({
    landmarks: Array.from({ length: 21 }, (_, index) => ({
      x: index / 21,
      y: 0.2,
      z: 0.3
    })),
    worldLandmarks: Array.from({ length: 21 }, (_, index) => ({
      x: index / 21,
      y: 0.5,
      z: 0.6
    }))
  }));
  const rows = recorder.stop();
  const decoded = parseJsonLines(serializeJsonLines(rows));

  assert.equal(decoded.length, 1);
  assert.equal(decoded[0].tCapture, 1000);
  assert.equal(decoded[0].tInferDone, 1008);
  assert.equal(decoded[0].handId, null);
  assert.deepEqual(decoded[0].landmarks, rows[0].landmarks);
  assert.deepEqual(decoded[0].worldLandmarks, rows[0].worldLandmarks);
  assert.equal(decoded[0].expectedPinching, true);
  assert.equal(decoded[0].expectedHandPresent, true);
  assert.deepEqual(decoded[0].cursorVelocity, { x: 12, y: -3 });
});

test('recorder state can be restored across a development hot reload', () => {
  const recorder = new LandmarkRecorder();
  recorder.start('stationary-hand');
  recorder.toggleExpectedPinching();
  recorder.addFrame(frame());

  const restored = new LandmarkRecorder(recorder.exportState());

  assert.equal(restored.recording, true);
  assert.equal(restored.sessionType, 'stationary-hand');
  assert.equal(restored.expectedPinching, true);
  assert.equal(restored.rows.length, 1);
});

test('JSONL parser reports malformed rows and empty recordings', () => {
  assert.throws(() => parseJsonLines(''), /empty/);
  assert.throws(() => parseJsonLines('{"frameId":'), /Invalid JSON on line 1/);
  assert.throws(
    () => parseJsonLines(JSON.stringify({ frameId: 1, timestamp: 2 })),
    /invalid frame shape/
  );
});

test('baseline metrics calculate labelled gesture, tracking, jitter and latency values', () => {
  const rows = [
    frame({
      frameId: 1,
      expectedPinching: false,
      pinching: false,
      handDetected: true,
      cursor: { x: 0.5, y: 0.5 },
      inferenceMs: 1,
      endToEndMs: 10
    }),
    frame({
      frameId: 2,
      expectedPinching: true,
      pinching: true,
      handDetected: true,
      cursor: { x: 0.51, y: 0.5 },
      inferenceMs: 2,
      endToEndMs: 20
    }),
    frame({
      frameId: 3,
      expectedPinching: true,
      pinching: false,
      handDetected: false,
      cursor: null,
      inferenceMs: 3,
      endToEndMs: 30
    }),
    frame({
      frameId: 4,
      expectedPinching: false,
      pinching: true,
      handDetected: true,
      cursor: { x: 0.5, y: 0.5 },
      inferenceMs: 4,
      endToEndMs: 40
    })
  ];

  assert.deepEqual(calculateMetrics(rows), {
    frameCount: 4,
    rmsJitterPx: 3.77,
    pinchPrecision: 0.5,
    pinchRecall: 0.5,
    pinchF1: 0.5,
    labelledPinchFrameCount: 4,
    expectedPinchFrameCount: 2,
    detectedPinchFrameCount: 2,
    pinchOnsetCursorDisplacementPx: {
      windowMsEachSide: 150,
      onsetCount: 1,
      measuredOnsetCount: 0,
      medianPx: null,
      p95Px: null,
      maxPx: null
    },
    trackingLossRatio: 0.25,
    expectedHandFrameCount: 4,
    expectedHandAwayFrameCount: 0,
    inferenceMs: { p50: 2, p95: 4, p99: 4 },
    endToEndMs: { p95: 40 }
  });
});

test('pinch onset cursor displacement measures peak movement in the configured time window', () => {
  const metrics = calculateMetrics([
    frame({
      frameId: 1,
      timestamp: 1000,
      tCapture: 1000,
      expectedPinching: false,
      cursor: { x: 0.5, y: 0.5 }
    }),
    frame({
      frameId: 2,
      timestamp: 1100,
      tCapture: 1100,
      expectedPinching: true,
      cursor: { x: 0.51, y: 0.5 }
    }),
    frame({
      frameId: 3,
      timestamp: 1200,
      tCapture: 1200,
      expectedPinching: true,
      cursor: { x: 0.52, y: 0.5 }
    })
  ]);

  assert.deepEqual(metrics.pinchOnsetCursorDisplacementPx, {
    windowMsEachSide: 150,
    onsetCount: 1,
    measuredOnsetCount: 1,
    medianPx: 16,
    p95Px: 16,
    maxPx: 16
  });
});

test('pinch metrics report zero when ground-truth pinches are missed', () => {
  const metrics = calculateMetrics([
    frame({ expectedPinching: true, pinching: false })
  ]);

  assert.equal(metrics.pinchPrecision, 0);
  assert.equal(metrics.pinchRecall, 0);
  assert.equal(metrics.pinchF1, 0);
});

test('pinch metrics are unavailable when a session contains no pinch examples', () => {
  const metrics = calculateMetrics([
    frame({ expectedPinching: false, pinching: false })
  ]);

  assert.equal(metrics.pinchPrecision, null);
  assert.equal(metrics.pinchRecall, null);
  assert.equal(metrics.pinchF1, null);
});

test('replaying the same JSONL frames produces identical metrics and actions', () => {
  const rows = [
    frame({ frameId: 1, timestamp: 1000, interactionTimestamp: 1001 }),
    frame({ frameId: 2, timestamp: 1033, interactionTimestamp: 1034 }),
    frame({ frameId: 3, timestamp: 1066, interactionTimestamp: 1067 })
  ];

  const first = replayRecording(rows);
  const second = replayRecording(rows);

  assert.deepEqual(first.metrics, second.metrics);
  assert.deepEqual(
    first.rows.map(({ action, state, pinching, cursor }) => ({
      action,
      state,
      pinching,
      cursor
    })),
    second.rows.map(({ action, state, pinching, cursor }) => ({
      action,
      state,
      pinching,
      cursor
    }))
  );
});

test('multiple recording files aggregate metrics by baseline condition', () => {
  const result = replayRecordings([
    {
      name: 'stationary-a.jsonl',
      rows: [frame({ frameId: 1, timestamp: 1000 })]
    },
    {
      name: 'stationary-b.jsonl',
      rows: [frame({ frameId: 1, timestamp: 2000 })]
    }
  ]);

  assert.equal(result.files.length, 2);
  assert.equal(result.sessions['stationary-hand'].captured.frameCount, 2);
  assert.equal(result.sessions['stationary-hand'].replayed.frameCount, 2);
});

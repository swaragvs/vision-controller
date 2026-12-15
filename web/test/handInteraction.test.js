import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { CONFIG } from '../src/config.js';
import { createHandController } from '../src/interaction/handController.js';
import { createHandPipeline } from '../src/interaction/handPipeline.js';
import { createCoordinateTransform } from '../src/interaction/coordinateTransform.js';
import { OneEuroFilter } from '../src/interaction/oneEuroFilter.js';
import { createManualClock } from '../src/interaction/manualClock.js';
import {
  calculatePinchDistance,
  calculateNormalizedPinchDistance,
  createPinchDetector
} from '../src/interaction/pinchDetector.js';

function createSceneController(clock = null) {
  const camera = new THREE.PerspectiveCamera(60, 4 / 3, 0.1, 100);
  camera.position.set(0, 0, 5);
  camera.lookAt(0, 0, 0);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);

  const cube = new THREE.Mesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshBasicMaterial({ color: 0x2583ff })
  );
  cube.updateMatrixWorld(true);

  return {
    camera,
    cube,
    controller: createHandController(
      camera,
      cube,
      undefined,
      CONFIG.cursor.anchorMode,
      CONFIG,
      clock
    )
  };
}

function handFrame(
  frameId,
  pinching,
  cursorX = 0.5,
  handDetected = true,
  overrides = {}
) {
  const landmarks = Array.from({ length: 21 }, () => ({
    x: cursorX,
    y: 0.5,
    z: 0
  }));
  landmarks[4].x = cursorX - 0.01;
  landmarks[8].x = cursorX + 0.01;

  return {
    frame_id: frameId,
    hand_id: 0,
    frame_width: 640,
    frame_height: 480,
    hand_detected: handDetected,
    pinching,
    cursor: { x: cursorX, y: 0.5 },
    landmarks,
    ...overrides
  };
}

test('controller maps the hysteretic pinch signal to pick and select', () => {
  const clock = createManualClock();
  const { controller } = createSceneController(clock);

  assert.equal(controller.update(handFrame(1, false), 0).state, 'HOVER');
  const arming = controller.update(handFrame(2, true), 1);
  assert.equal(arming.state, 'ARMING');
  assert.equal(arming.targetValid, true);
  assert.equal(controller.tick(80).state, 'ARMING');
  assert.equal(controller.tick(81).state, 'GRABBED');
  const held = controller.update(handFrame(3, true), 82);
  assert.equal(held.state, 'GRABBED');
  assert.equal(held.action, 'HOLD');

  const released = controller.update(handFrame(4, false), 100);
  assert.equal(released.state, 'RECOVERING');
  assert.equal(controller.tick(179).state, 'RECOVERING');
  const finished = controller.tick(180);
  assert.equal(finished.state, 'IDLE');
  assert.equal(finished.action, 'SELECT');
});

test('pinching only selects the cube when the cursor ray intersects it', () => {
  const clock = createManualClock();
  const { controller } = createSceneController(clock);

  controller.update(handFrame(1, false), 0);
  const arming = controller.update(handFrame(2, true, 0.95), 1);
  assert.equal(arming.state, 'ARMING');
  assert.equal(arming.targetValid, false);
  assert.equal(controller.tick(81).state, 'HOVER');
  assert.equal(controller.getLockedHandId(), null);
});

test('drag starts after cursor movement and releases when pinch opens', () => {
  const clock = createManualClock();
  const { cube, controller } = createSceneController(clock);
  const originalX = cube.position.x;

  controller.update(handFrame(1, false), 0);
  controller.update(handFrame(2, true), 1);
  controller.tick(81);
  const drag = controller.update(handFrame(3, true, 0.6), 82);
  assert.equal(drag.action, 'DRAG_START');
  controller.dampDisplay(1 / 60);
  assert.notEqual(cube.position.x, originalX);

  const drop = controller.update(handFrame(4, false, 0.6), 100);
  assert.equal(drop.state, 'RECOVERING');
  assert.equal(controller.tick(180).action, 'DROP_RELEASE');
  assert.equal(controller.tick(180).state, 'IDLE');
});

test('display damping is independent of render frame rate', () => {
  const runFrames = (deltaSeconds, frameCount) => {
    const clock = createManualClock();
    const { cube, controller } = createSceneController(clock);
    controller.update(handFrame(1, false), 0);
    controller.update(handFrame(2, true), 1);
    controller.tick(81);
    controller.update(handFrame(3, true, 0.6), 82);
    for (let frame = 0; frame < frameCount; frame += 1) {
      controller.dampDisplay(deltaSeconds);
    }
    return cube.position.x;
  };

  const at60Fps = runFrames(1 / 60, 6);
  const at30Fps = runFrames(1 / 30, 3);
  assert.ok(Math.abs(at60Fps - at30Fps) < 1e-10);
});

test('prediction is capped by the configured pixel displacement', () => {
  const runCursor = (predictionEnabled, maxDisplacementPx) => {
    const { camera, cube } = createSceneController();
    const tuning = {
      cursorFilter: {
        estimator: 'alphaBeta',
        alphaBetaAlpha: 1,
        alphaBetaBeta: 0.15
      },
      cursorOutlier: { ...CONFIG.cursorOutlier },
      cursorGain: { ...CONFIG.cursorGain },
      display: { ...CONFIG.display },
      prediction: {
        enabled: predictionEnabled,
        horizonMs: 100,
        maxDisplacementPx
      }
    };
    const controller = createHandController(
      camera,
      cube,
      undefined,
      CONFIG.cursor.anchorMode,
      tuning
    );
    controller.update(handFrame(1, false, 0.5), 0);
    return controller.update(handFrame(2, false, 0.8), 100).cursor.x;
  };

  const withoutPrediction = runCursor(false, 0);
  const cappedPrediction = runCursor(true, 5);

  assert.ok(Math.abs(cappedPrediction - withoutPrediction - 5 / 640) < 1e-10);
  assert.equal(CONFIG.prediction.enabled, false);
});

test('tracking loss releases a held pinch after the grace period', () => {
  const clock = createManualClock();
  const { controller } = createSceneController(clock);

  controller.update(handFrame(1, false), 0);
  controller.update(handFrame(2, true), 1);
  controller.tick(81);
  const lost = controller.update(handFrame(3, false, 0.5, false), 90);
  assert.equal(lost.state, 'RECOVERING');
  assert.equal(controller.tick(189).state, 'RECOVERING');
  assert.equal(controller.tick(190).action, 'HAND_LOST');
});

test('locked drag freezes through occlusion and never raycasts a new target', () => {
  const clock = createManualClock();
  const camera = new THREE.PerspectiveCamera(60, 4 / 3, 0.1, 100);
  camera.position.set(0, 0, 5);
  camera.lookAt(0, 0, 0);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
  const cube = new THREE.Mesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshBasicMaterial({ color: 0x2583ff })
  );
  cube.updateMatrixWorld(true);
  const baseCoordinates = createCoordinateTransform(camera);
  let objectRaycasts = 0;
  const coordinates = {
    ...baseCoordinates,
    intersectObject(...args) {
      objectRaycasts += 1;
      return baseCoordinates.intersectObject(...args);
    }
  };
  const controller = createHandController(
    camera,
    cube,
    coordinates,
    CONFIG.cursor.anchorMode,
    CONFIG,
    clock
  );

  controller.update(handFrame(1, false), 0);
  controller.update(handFrame(2, true), 1);
  controller.tick(81);
  controller.update(handFrame(3, true, 0.7), 82);
  assert.equal(controller.getLockedHandId(), 0);
  assert.equal(objectRaycasts, 2);
  controller.dampDisplay(1 / 60);
  const frozenPosition = cube.position.clone();

  const staleFrame = controller.update(
    handFrame(4, true, 0.9, true, {
      t_capture: 83,
      received_at: 400
    }),
    400
  );
  assert.equal(staleFrame.state, 'RECOVERING');
  const otherHand = controller.update(
    handFrame(5, true, 0.9, true, { hand_id: 1 }),
    410
  );
  controller.dampDisplay(1 / 60);

  assert.equal(otherHand.state, 'RECOVERING');
  assert.equal(controller.getLockedHandId(), 0);
  assert.equal(objectRaycasts, 2);
  assert.ok(cube.position.distanceTo(frozenPosition) < 1e-12);
});

test('One-Euro filtering smooths slow changes more than fast movement', () => {
  const slowFilter = new OneEuroFilter();
  const fastFilter = new OneEuroFilter();

  slowFilter.filter(0, 0);
  fastFilter.filter(0, 0);
  const slowOutput = slowFilter.filter(10, 100);
  const fastOutput = fastFilter.filter(640, 100);

  assert.ok(slowOutput > 0 && slowOutput < 10);
  assert.ok(fastOutput > slowOutput * 20);
  assert.ok(fastOutput < 640);
  assert.ok(fastFilter.velocity > slowFilter.velocity);
});

test('normalized pinch distance is invariant to hand scale', () => {
  const landmarks = Array.from({ length: 21 }, () => ({
    x: 0,
    y: 0,
    z: 0
  }));
  landmarks[4] = { x: 0.2, y: 0.1, z: 0 };
  landmarks[8] = { x: 0.3, y: 0.1, z: 0 };
  landmarks[5] = { x: 0, y: 0, z: 0 };
  landmarks[17] = { x: 1, y: 0, z: 0 };

  const originalDistance = calculateNormalizedPinchDistance(landmarks);
  const scaledDistance = calculateNormalizedPinchDistance(
    landmarks.map((point) => ({
      x: point.x * 3,
      y: point.y * 3,
      z: point.z * 3
    }))
  );

  assert.ok(Math.abs(originalDistance - 0.1) < 1e-12);
  assert.ok(Math.abs(scaledDistance - originalDistance) < 1e-12);
});

test('world-space pinch distance is preferred and image ratio is the fallback', () => {
  const imageLandmarks = Array.from({ length: 21 }, () => ({
    x: 0,
    y: 0,
    z: 0
  }));
  imageLandmarks[4] = { x: 0.2, y: 0.1, z: 0 };
  imageLandmarks[8] = { x: 0.3, y: 0.1, z: 0 };
  imageLandmarks[5] = { x: 0, y: 0, z: 0 };
  imageLandmarks[17] = { x: 1, y: 0, z: 0 };
  const worldLandmarks = Array.from({ length: 21 }, () => ({
    x: 0,
    y: 0,
    z: 0
  }));
  worldLandmarks[8] = { x: 0.04, y: 0, z: 0 };

  assert.deepEqual(
    calculatePinchDistance(worldLandmarks, imageLandmarks),
    { distance: 0.04, unit: 'world-meters' }
  );
  const fallbackDistance = calculatePinchDistance([], imageLandmarks);
  assert.equal(fallbackDistance.unit, 'palm-ratio');
  assert.ok(Math.abs(fallbackDistance.distance - 0.1) < 1e-12);
});

test('pinch state requires sustained evidence and uses hysteresis', () => {
  const detector = createPinchDetector();

  assert.equal(detector.update(0.17, 0), false);
  assert.equal(detector.update(0.17, 79), false);
  assert.equal(detector.update(0.17, 80), true);
  assert.equal(detector.update(0.21, 100), true);
  assert.equal(detector.update(0.25, 120), true);
  assert.equal(detector.update(0.25, 199), true);
  assert.equal(detector.update(0.25, 200), false);
});

test('pinch detector uses meter thresholds for world-space measurements', () => {
  const detector = createPinchDetector();

  assert.equal(detector.update(0.04, 0, 'world-meters'), false);
  assert.equal(detector.update(0.04, 80, 'world-meters'), true);
  assert.equal(detector.update(0.061, 100, 'world-meters'), true);
  assert.equal(detector.update(0.061, 180, 'world-meters'), false);
});

test('freeze-at-pinch-onset keeps the cursor fixed until release', () => {
  const { camera, cube } = createSceneController();
  const controller = createHandController(
    camera,
    cube,
    undefined,
    'freezeAtPinchOnset'
  );

  controller.update({ ...handFrame(1, false), cursor: { x: 0.5, y: 0.5 } }, 0);
  const onset = controller.update({
    ...handFrame(2, true),
    cursor: { x: 0.5, y: 0.5 }
  }, 100);
  const onsetCursor = { ...onset.cursor };
  const held = controller.update({
    ...handFrame(3, true),
    cursor: { x: 0.8, y: 0.8 }
  }, 150);
  const heldCursor = { ...held.cursor };
  const released = controller.update({
    ...handFrame(4, false),
    cursor: { x: 0.8, y: 0.8 }
  }, 200);

  assert.equal(heldCursor.x, onsetCursor.x);
  assert.equal(heldCursor.y, onsetCursor.y);
  assert.ok(released.cursor.x > heldCursor.x);
});

test('pipeline uses capture timestamps for pinch debounce', () => {
  const { camera, cube } = createSceneController();
  const pipeline = createHandPipeline(camera, cube);
  const landmarks = Array.from({ length: 21 }, () => ({
    x: 0.5,
    y: 0.5,
    z: 0
  }));
  landmarks[4] = { x: 0.5, y: 0.5, z: 0 };
  landmarks[8] = { x: 0.55, y: 0.5, z: 0 };
  landmarks[5] = { x: 0.1, y: 0.5, z: 0 };
  landmarks[17] = { x: 1, y: 0.5, z: 0 };

  const prepare = (frameId, tCapture) => pipeline.prepareObservation({
    frameId,
    tCapture,
    timestamp: 5000,
    frameWidth: 640,
    frameHeight: 480,
    landmarks,
    worldLandmarks: []
  }, { width: 640, height: 480 });

  assert.equal(prepare(1, 0).pinching, false);
  assert.equal(prepare(2, 79).pinching, true);
  assert.equal(prepare(3, 80).pinching, true);
});

test('a brief pinch signal does not engage the pinch state', () => {
  const detector = createPinchDetector();

  assert.equal(detector.update(0.17, 0), false);
  assert.equal(detector.update(0.17, 40), false);
  assert.equal(detector.update(0.3, 50), false);
  assert.equal(detector.update(0.17, 60), false);
  assert.equal(detector.update(0.17, 130), false);
});

test('invalid palm geometry cannot produce a pinch measurement', () => {
  const landmarks = Array.from({ length: 21 }, () => ({
    x: 0.5,
    y: 0.5,
    z: 0
  }));

  assert.equal(calculateNormalizedPinchDistance(landmarks), null);
  landmarks[17].x = Number.NaN;
  assert.equal(calculateNormalizedPinchDistance(landmarks), null);
});

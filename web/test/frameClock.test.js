import assert from 'node:assert/strict';
import test from 'node:test';

import { createFrameClock } from '../src/interaction/frameClock.js';
import {
  createHandObservation,
  isHandObservation
} from '../src/interaction/handObservation.js';

test('frame clock prefers captureTime when available', () => {
  const frameTimestamp = createFrameClock();

  assert.equal(frameTimestamp(50, { captureTime: 48, mediaTime: 2 }), 48);
  assert.equal(frameTimestamp(83, { captureTime: 81, mediaTime: 2.03 }), 81);
});

test('frame clock aligns mediaTime with the callback clock and rejects duplicates', () => {
  const frameTimestamp = createFrameClock();

  assert.equal(frameTimestamp(5000, { mediaTime: 2 }), 5000);
  assert.equal(frameTimestamp(5033, { mediaTime: 2.033 }), 5033);
  assert.equal(frameTimestamp(5033, { mediaTime: 2.033 }), null);
});

test('frame clock falls back to callback timestamps', () => {
  const frameTimestamp = createFrameClock();

  assert.equal(frameTimestamp(100), 100);
  assert.equal(frameTimestamp(116), 116);
  assert.equal(frameTimestamp(110), null);
});

test('hand observation validates the complete shared worker contract', () => {
  const observation = createHandObservation({
    frameId: 7,
    tCapture: 100,
    tInferDone: 108,
    handId: 0,
    handedness: {
      categoryName: 'Left',
      displayName: 'Left',
      score: 0.9
    },
    score: 0.9,
    landmarks: Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5, z: 0 })),
    worldLandmarks: Array.from(
      { length: 21 },
      () => ({ x: 0, y: 0, z: 0 })
    ),
    frameWidth: 640,
    frameHeight: 480,
    inferenceMs: 8
  });

  assert.equal(isHandObservation(observation), true);
  assert.equal(isHandObservation({ ...observation, tInferDone: NaN }), false);
  assert.equal(isHandObservation({ ...observation, handId: 2 }), true);
  assert.equal(isHandObservation({ ...observation, handId: -1 }), false);
});

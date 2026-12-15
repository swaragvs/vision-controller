import {
  FilesetResolver,
  HandLandmarker
} from '@mediapipe/tasks-vision';
import { CONFIG } from '../config.js';
import { createHandObservation } from '../interaction/handObservation.js';
import {
  associateHandIds,
  retainRecentHandTracks
} from '../interaction/handIdentity.js';

let handLandmarker = null;
let initialization = null;
let pageTimeOrigin = null;
let previousHands = [];
let nextHandId = 0;

function pageTimeNow() {
  return performance.timeOrigin + performance.now() - pageTimeOrigin;
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

function postError(error, frameId) {
  self.postMessage({
    type: 'error',
    frameId,
    message: errorMessage(error)
  });
}

async function initialize(data) {
  if (!initialization) {
    initialization = (async () => {
      if (!Number.isFinite(data.pageTimeOrigin)) {
        throw new Error('The page performance time origin is unavailable');
      }
      pageTimeOrigin = data.pageTimeOrigin;
      const visionFileset = await FilesetResolver.forVisionTasks(
        CONFIG.handTracking.wasmRoot,
        true
      );
      handLandmarker = await HandLandmarker.createFromOptions(visionFileset, {
        baseOptions: {
          modelAssetPath: data.modelAssetPath
        },
        runningMode: 'VIDEO',
        numHands: CONFIG.handTracking.maxHands,
        minHandDetectionConfidence: CONFIG.handTracking.minDetectionConfidence,
        minHandPresenceConfidence: CONFIG.handTracking.minPresenceConfidence,
        minTrackingConfidence: CONFIG.handTracking.minTrackingConfidence
      });
    })();
  }

  await initialization;
}

function processFrame(data) {
  const { bitmap, frameId, tCapture, frameWidth, frameHeight } = data;
  if (!handLandmarker) {
    bitmap.close();
    postError(new Error('Hand tracking worker is not initialized'), frameId);
    return;
  }

  const startedAt = pageTimeNow();
  try {
    const result = handLandmarker.detectForVideo(bitmap, tCapture);
    const tInferDone = pageTimeNow();
    const detections = result.landmarks.map((detectedLandmarks, index) => {
      const classification = result.handedness
        && result.handedness[index]
        && result.handedness[index][0];
      return {
        handedness: classification
          ? {
            categoryName: classification.categoryName,
            displayName: classification.displayName || classification.categoryName,
            score: classification.score
          }
          : null,
        landmarks: detectedLandmarks.map(({ x, y, z }) => ({ x, y, z })),
        worldLandmarks: result.worldLandmarks[index]
          ? result.worldLandmarks[index].map(({ x, y, z }) => ({ x, y, z }))
          : [],
        score: classification ? classification.score : null
      };
    });
    const recentHands = previousHands.filter((hand) => (
      Number.isFinite(hand.lastSeen)
      && tCapture >= hand.lastSeen
      && tCapture - hand.lastSeen <= CONFIG.interaction.handLossGraceMs
    ));
    const identity = associateHandIds(
      detections,
      recentHands,
      nextHandId,
      CONFIG.interaction.wristMatchMaxDistance
    );
    previousHands = retainRecentHandTracks(
      recentHands,
      identity.hands,
      tCapture,
      CONFIG.interaction.handLossGraceMs
    );
    nextHandId = identity.nextHandId;
    const observations = identity.hands.map((hand) => createHandObservation({
      frameId,
      tCapture,
      tInferDone,
      handId: hand.handId,
      handedness: hand.handedness,
      score: hand.score,
      landmarks: hand.landmarks,
      worldLandmarks: hand.worldLandmarks,
      frameWidth,
      frameHeight,
      inferenceMs: tInferDone - startedAt
    }));
    const observation = observations[0] || createHandObservation({
      frameId,
      tCapture,
      tInferDone,
      handId: null,
      handedness: null,
      score: null,
      landmarks: [],
      worldLandmarks: [],
      frameWidth,
      frameHeight,
      inferenceMs: tInferDone - startedAt
    });
    self.postMessage({
      type: 'result',
      observation,
      observations
    });
  } catch (error) {
    postError(error, frameId);
  } finally {
    bitmap.close();
  }
}

self.addEventListener('message', async ({ data }) => {
  if (data.type === 'initialize') {
    try {
      await initialize(data);
      self.postMessage({ type: 'ready' });
    } catch (error) {
      postError(error);
    }
    return;
  }

  if (data.type === 'frame') {
    processFrame(data);
    return;
  }

  if (data.type === 'close') {
    if (handLandmarker) handLandmarker.close();
    self.close();
  }
});

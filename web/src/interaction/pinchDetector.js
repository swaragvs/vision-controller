import { CONFIG } from '../config.js';

function distance3d(first, second) {
  return Math.hypot(
    first.x - second.x,
    first.y - second.y,
    first.z - second.z
  );
}

export function calculateNormalizedPinchDistance(landmarks) {
  if (!Array.isArray(landmarks) || landmarks.length !== 21) return null;

  const thumb = landmarks[4];
  const index = landmarks[8];
  const indexMcp = landmarks[5];
  const pinkyMcp = landmarks[17];
  const points = [thumb, index, indexMcp, pinkyMcp];
  if (points.some((point) => (
    !point
    || ![point.x, point.y, point.z].every(Number.isFinite)
  ))) {
    return null;
  }

  const palmWidth = distance3d(indexMcp, pinkyMcp);
  if (palmWidth < CONFIG.pinch.minPalmWidth) return null;

  return distance3d(thumb, index) / palmWidth;
}

export function calculateWorldPinchDistance(worldLandmarks) {
  if (!Array.isArray(worldLandmarks) || worldLandmarks.length !== 21) {
    return null;
  }

  const thumb = worldLandmarks[4];
  const index = worldLandmarks[8];
  if ([thumb, index].some((point) => (
    !point || ![point.x, point.y, point.z].every(Number.isFinite)
  ))) {
    return null;
  }

  return distance3d(thumb, index);
}

export function calculatePinchDistance(worldLandmarks, imageLandmarks) {
  const worldDistance = calculateWorldPinchDistance(worldLandmarks);
  if (worldDistance !== null) {
    return { distance: worldDistance, unit: 'world-meters' };
  }

  const normalizedDistance = calculateNormalizedPinchDistance(imageLandmarks);
  return normalizedDistance === null
    ? null
    : { distance: normalizedDistance, unit: 'palm-ratio' };
}

export function createPinchDetector({
  startRatio = CONFIG.pinch.startRatio,
  releaseRatio = CONFIG.pinch.releaseRatio,
  worldStartDistanceM = CONFIG.pinch.worldStartDistanceM,
  worldReleaseDistanceM = CONFIG.pinch.worldReleaseDistanceM,
  startConfirmationMs = CONFIG.pinch.startConfirmationMs,
  releaseConfirmationMs = CONFIG.pinch.releaseConfirmationMs
} = {}) {
  let pinching = false;
  let candidateState = null;
  let candidateSince = null;

  function update(distance, timestampMs, unit = 'palm-ratio') {
    if (!Number.isFinite(distance) || !Number.isFinite(timestampMs)) {
      return pinching;
    }
    if (unit !== 'world-meters' && unit !== 'palm-ratio') {
      throw new RangeError(`Unsupported pinch distance unit: ${unit}`);
    }

    const startThreshold = unit === 'world-meters'
      ? worldStartDistanceM
      : startRatio;
    const releaseThreshold = unit === 'world-meters'
      ? worldReleaseDistanceM
      : releaseRatio;

    const nextState = pinching
      ? distance > releaseThreshold ? false : null
      : distance < startThreshold ? true : null;

    if (nextState === null) {
      candidateState = null;
      candidateSince = null;
      return pinching;
    }

    if (candidateState !== nextState || timestampMs < candidateSince) {
      candidateState = nextState;
      candidateSince = timestampMs;
      return pinching;
    }

    const confirmationMs = nextState
      ? startConfirmationMs
      : releaseConfirmationMs;
    if (timestampMs - candidateSince >= confirmationMs) {
      pinching = nextState;
      candidateState = null;
      candidateSince = null;
    }

    return pinching;
  }

  function reset() {
    pinching = false;
    candidateState = null;
    candidateSince = null;
  }

  return { update, reset };
}

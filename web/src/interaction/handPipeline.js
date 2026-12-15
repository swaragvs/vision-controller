import { CONFIG } from '../config.js';
import { createHandController } from './handController.js';
import { createCoordinateTransform } from './coordinateTransform.js';
import {
  calculatePinchDistance,
  createPinchDetector
} from './pinchDetector.js';

function isValidLandmarks(landmarks) {
  return Array.isArray(landmarks)
    && landmarks.length === 21
    && landmarks.every((point) => (
      point
      && Number.isFinite(point.x)
      && Number.isFinite(point.y)
      && Number.isFinite(point.z)
    ));
}

export function createHandPipeline(
  camera,
  cube,
  coordinateTransform = null,
  tuning = CONFIG,
  clock = null
) {
  const coordinates = coordinateTransform
    || createCoordinateTransform(camera, null, tuning);
  const handController = createHandController(
    camera,
    cube,
    coordinates,
    CONFIG.cursor.anchorMode,
    tuning,
    clock
  );
  const pinchDetector = createPinchDetector({
    startConfirmationMs: tuning.interaction?.pinchEvidenceDebounceMs
      ?? CONFIG.interaction.pinchEvidenceDebounceMs,
    releaseConfirmationMs: tuning.interaction?.pinchEvidenceDebounceMs
      ?? CONFIG.interaction.pinchEvidenceDebounceMs
  });
  let pinching = false;

  function prepareObservation(observation, viewport) {
    const tCapture = Number.isFinite(observation.tCapture)
      ? observation.tCapture
      : observation.timestamp;
    const rawLandmarks = isValidLandmarks(observation.landmarks)
      ? observation.landmarks
      : [];
    const landmarks = coordinates.mapLandmarks(
      rawLandmarks,
      observation.frameWidth,
      observation.frameHeight,
      viewport
    );
    const anchor = coordinates.getCursorAnchor(
      landmarks,
      CONFIG.cursor.anchorMode
    );
    const cursorAnchor = anchor
      ? coordinates.remapCursorToInteractionZone(anchor)
      : null;

    const pinchDistance = rawLandmarks.length === 21
      ? calculatePinchDistance(observation.worldLandmarks, rawLandmarks)
      : null;
    if (pinchDistance === null) {
      pinchDetector.reset();
      pinching = false;
    } else {
      pinching = pinchDetector.update(
        pinchDistance.distance,
        tCapture,
        pinchDistance.unit
      );
    }

    return {
      frameId: observation.frameId,
      handId: observation.handId,
      receivedAt: observation.receivedAt,
      tCapture,
      handDetected: landmarks.length === 21,
      landmarks,
      cursorAnchor,
      pinching
    };
  }

  function updateInteraction(
    prepared,
    viewport,
    interactionTimestamp = prepared.tCapture
  ) {
    const interaction = handController.update({
      frame_id: prepared.frameId,
      hand_id: prepared.handId,
      t_capture: prepared.tCapture,
      received_at: prepared.receivedAt,
      frame_width: viewport.width,
      frame_height: viewport.height,
      hand_detected: prepared.handDetected,
      pinching: prepared.pinching,
      landmarks: prepared.landmarks,
      cursor: prepared.cursorAnchor
    }, interactionTimestamp);

    return {
      ...prepared,
      cursor: interaction.cursor
        ? { x: interaction.cursor.x, y: interaction.cursor.y }
        : null,
      cursorVelocity: interaction.velocity
        ? { x: interaction.velocity.x, y: interaction.velocity.y }
        : null,
      state: interaction.state,
      action: interaction.action
    };
  }

  function processObservation(
    observation,
    viewport,
    interactionTimestamp = Number.isFinite(observation.tCapture)
      ? observation.tCapture
      : observation.timestamp
  ) {
    return updateInteraction(
      prepareObservation(observation, viewport),
      viewport,
      interactionTimestamp
    );
  }

  return {
    prepareObservation,
    updateInteraction,
    processObservation,
    tick: (timestamp) => handController.tick(timestamp),
    dampDisplay: (deltaSeconds) => handController.dampDisplay(deltaSeconds),
    getLockedHandId: () => handController.getLockedHandId(),
    destroy: () => handController.destroy()
  };
}

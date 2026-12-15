/**
 * @typedef {{x: number, y: number, z: number}} Landmark
 * @typedef {{categoryName: string, displayName: string, score: number}} Handedness
 * @typedef {object} HandObservation
 * @property {number} frameId
 * @property {number} tCapture Capture timestamp in the page performance time origin, in ms.
 * @property {number} tInferDone Inference completion timestamp in the same time origin, in ms.
 * @property {number|null} handId Stable identity for a matched hand, or null when no hand is detected.
 * @property {Handedness|null} handedness MediaPipe handedness category and score.
 * @property {number|null} score MediaPipe handedness-category score.
 * @property {Landmark[]} landmarks Image-normalised landmarks.
 * @property {Landmark[]} worldLandmarks Hand-centred world landmarks in metres.
 * @property {number} frameWidth Source video width in pixels.
 * @property {number} frameHeight Source video height in pixels.
 * @property {number} inferenceMs Worker inference duration in ms.
 */

/**
 * @param {HandObservation} observation
 * @returns {HandObservation}
 */
export function createHandObservation(observation) {
  return observation;
}

/**
 * @param {unknown} value
 * @returns {value is HandObservation}
 */
export function isHandObservation(value) {
  if (!value || typeof value !== 'object') return false;
  const observation = /** @type {HandObservation} */ (value);
  const validLandmarks = (landmarks) => (
    Array.isArray(landmarks)
    && (landmarks.length === 0 || landmarks.length === 21)
    && landmarks.every((point) => (
      point
      && [point.x, point.y, point.z].every(Number.isFinite)
    ))
  );
  const validHandedness = observation.handedness === null
    || (
      typeof observation.handedness === 'object'
      && typeof observation.handedness.categoryName === 'string'
      && typeof observation.handedness.displayName === 'string'
      && Number.isFinite(observation.handedness.score)
    );

  return Number.isFinite(observation.frameId)
    && Number.isFinite(observation.tCapture)
    && Number.isFinite(observation.tInferDone)
    && (
      observation.handId === null
      || (Number.isInteger(observation.handId) && observation.handId >= 0)
    )
    && validHandedness
    && (observation.score === null || Number.isFinite(observation.score))
    && validLandmarks(observation.landmarks)
    && validLandmarks(observation.worldLandmarks)
    && Number.isFinite(observation.frameWidth)
    && observation.frameWidth > 0
    && Number.isFinite(observation.frameHeight)
    && observation.frameHeight > 0
    && Number.isFinite(observation.inferenceMs)
    && observation.inferenceMs >= 0;
}

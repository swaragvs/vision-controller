import { CONFIG } from '../config.js';

function isLandmarkArray(value) {
  return Array.isArray(value)
    && (value.length === 0 || value.length === 21)
    && value.every((point) => (
      point
      && Number.isFinite(point.x)
      && Number.isFinite(point.y)
      && Number.isFinite(point.z)
    ));
}

export function parseJsonLines(text) {
  if (typeof text !== 'string') {
    throw new TypeError('Recording content must be text.');
  }

  const rows = text.split(/\r?\n/).filter((line) => line.trim() !== '');
  if (rows.length === 0) throw new Error('The recording is empty.');

  return rows.map((line, index) => {
    let row;
    try {
      row = JSON.parse(line);
    } catch (error) {
      throw new Error(`Invalid JSON on line ${index + 1}: ${error.message}`);
    }

    if (
      !row
      || !Number.isFinite(row.frameId)
      || !Number.isFinite(row.timestamp)
      || !Number.isFinite(row.frameWidth)
      || row.frameWidth <= 0
      || !Number.isFinite(row.frameHeight)
      || row.frameHeight <= 0
      || !isLandmarkArray(row.landmarks)
      || !isLandmarkArray(row.worldLandmarks)
    ) {
      throw new Error(`Recording line ${index + 1} has an invalid frame shape.`);
    }
    return row;
  });
}

export function serializeJsonLines(rows) {
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new Error('There are no recorded frames to download.');
  }
  return `${rows.map((row) => JSON.stringify(row)).join('\n')}\n`;
}

export class LandmarkRecorder {
  constructor(savedState = null) {
    if (
      savedState
      && (
        !Array.isArray(savedState.rows)
        || typeof savedState.recording !== 'boolean'
        || typeof savedState.expectedPinching !== 'boolean'
        || typeof savedState.expectedHandPresent !== 'boolean'
      )
    ) {
      throw new TypeError('Saved recorder state is invalid.');
    }

    this.rows = savedState ? savedState.rows : [];
    this.recording = savedState ? savedState.recording : false;
    this.sessionType = savedState ? savedState.sessionType : null;
    this.expectedPinching = savedState ? savedState.expectedPinching : false;
    this.expectedHandPresent = savedState
      ? savedState.expectedHandPresent
      : true;
  }

  exportState() {
    return {
      rows: this.rows,
      recording: this.recording,
      sessionType: this.sessionType,
      expectedPinching: this.expectedPinching,
      expectedHandPresent: this.expectedHandPresent
    };
  }

  start(sessionType) {
    if (this.recording) throw new Error('A recording is already in progress.');
    if (typeof sessionType !== 'string' || sessionType.trim() === '') {
      throw new Error('Choose a recording condition before starting.');
    }
    this.rows = [];
    this.sessionType = sessionType;
    this.expectedPinching = false;
    this.expectedHandPresent = true;
    this.recording = true;
  }

  stop() {
    this.recording = false;
    return this.rows;
  }

  toggleExpectedPinching() {
    this.expectedPinching = !this.expectedPinching;
    return this.expectedPinching;
  }

  toggleExpectedHandPresent() {
    this.expectedHandPresent = !this.expectedHandPresent;
    return this.expectedHandPresent;
  }

  addFrame(frame) {
    if (!this.recording) return false;
    this.rows.push({
      frameId: frame.frameId,
      timestamp: Number.isFinite(frame.tCapture)
        ? frame.tCapture
        : frame.timestamp,
      tCapture: Number.isFinite(frame.tCapture)
        ? frame.tCapture
        : frame.timestamp,
      tInferDone: Number.isFinite(frame.tInferDone)
        ? frame.tInferDone
        : null,
      handId: Number.isFinite(frame.handId) ? frame.handId : null,
      handedness: frame.handedness,
      landmarks: frame.landmarks,
      worldLandmarks: frame.worldLandmarks,
      score: frame.score,
      sessionType: this.sessionType,
      interactionTimestamp: frame.interactionTimestamp,
      frameWidth: frame.frameWidth,
      frameHeight: frame.frameHeight,
      viewportWidth: frame.viewportWidth,
      viewportHeight: frame.viewportHeight,
      inferenceMs: frame.inferenceMs,
      endToEndMs: frame.endToEndMs,
      expectedPinching: this.expectedPinching,
      expectedHandPresent: this.expectedHandPresent,
      pinching: frame.pinching,
      handDetected: frame.handDetected,
      cursor: frame.cursor,
      cursorVelocity: frame.cursorVelocity
    });
    return true;
  }
}

function percentile(values, ratio) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((first, second) => first - second);
  return Number(sorted[Math.ceil(ratio * sorted.length) - 1].toFixed(2));
}

function finiteValues(rows, key) {
  return rows
    .map((row) => row[key])
    .filter((value) => Number.isFinite(value));
}

function calculateRmsJitter(rows) {
  const stationaryRows = rows.filter((row) => (
    (row.sessionType === 'stationary-hand'
      || row.sessionType === 'stationary-pinch')
    && row.cursor
    && Number.isFinite(row.cursor.x)
    && Number.isFinite(row.cursor.y)
    && Number.isFinite(row.viewportWidth)
    && Number.isFinite(row.viewportHeight)
  ));
  if (stationaryRows.length === 0) return null;

  const pixels = stationaryRows.map((row) => ({
    x: row.cursor.x * row.viewportWidth,
    y: row.cursor.y * row.viewportHeight
  }));
  const meanX = pixels.reduce((sum, point) => sum + point.x, 0) / pixels.length;
  const meanY = pixels.reduce((sum, point) => sum + point.y, 0) / pixels.length;
  const meanSquaredRadius = pixels.reduce((sum, point) => (
    sum + (point.x - meanX) ** 2 + (point.y - meanY) ** 2
  ), 0) / pixels.length;

  return Number(Math.sqrt(meanSquaredRadius).toFixed(2));
}

function cursorPixels(row) {
  if (
    !row.cursor
    || !Number.isFinite(row.cursor.x)
    || !Number.isFinite(row.cursor.y)
    || !Number.isFinite(row.viewportWidth)
    || row.viewportWidth <= 0
    || !Number.isFinite(row.viewportHeight)
    || row.viewportHeight <= 0
  ) {
    return null;
  }

  return {
    x: row.cursor.x * row.viewportWidth,
    y: row.cursor.y * row.viewportHeight
  };
}

function calculatePinchOnsetCursorDisplacement(rows) {
  const orderedRows = [...rows].sort((first, second) => (
    (Number.isFinite(first.tCapture) ? first.tCapture : first.timestamp)
    - (Number.isFinite(second.tCapture) ? second.tCapture : second.timestamp)
  ));
  const windowMs = CONFIG.metrics.pinchOnsetWindowHalfMs;
  const displacements = [];
  let onsetCount = 0;

  for (let index = 1; index < orderedRows.length; index += 1) {
    const previous = orderedRows[index - 1];
    const onset = orderedRows[index];
    if (previous.expectedPinching !== false || onset.expectedPinching !== true) {
      continue;
    }

    onsetCount += 1;
    const onsetTime = Number.isFinite(onset.tCapture)
      ? onset.tCapture
      : onset.timestamp;
    const baselineRow = orderedRows.slice(0, index).reverse().find((row) => {
      const timestamp = Number.isFinite(row.tCapture) ? row.tCapture : row.timestamp;
      return timestamp < onsetTime
        && onsetTime - timestamp <= windowMs
        && cursorPixels(row) !== null;
    });
    const baseline = baselineRow ? cursorPixels(baselineRow) : null;
    if (!baseline) continue;

    const windowRows = orderedRows.filter((row) => {
      const timestamp = Number.isFinite(row.tCapture) ? row.tCapture : row.timestamp;
      return Math.abs(timestamp - onsetTime) <= windowMs;
    });
    const pixels = windowRows.map(cursorPixels).filter(Boolean);
    if (pixels.length === 0) continue;

    const maximumDisplacement = Math.max(...pixels.map((point) => (
      Math.hypot(point.x - baseline.x, point.y - baseline.y)
    )));
    displacements.push(maximumDisplacement);
  }

  return {
    windowMsEachSide: windowMs,
    onsetCount,
    measuredOnsetCount: displacements.length,
    medianPx: percentile(displacements, 0.5),
    p95Px: percentile(displacements, 0.95),
    maxPx: displacements.length > 0
      ? Number(Math.max(...displacements).toFixed(2))
      : null
  };
}

export function calculateMetrics(rows) {
  if (!Array.isArray(rows)) throw new TypeError('Metrics require a frame array.');

  const labelledPinchFrames = rows.filter((row) => (
    typeof row.expectedPinching === 'boolean'
    && typeof row.pinching === 'boolean'
  ));
  const truePositives = labelledPinchFrames.filter((row) => (
    row.expectedPinching && row.pinching
  )).length;
  const falsePositives = labelledPinchFrames.filter((row) => (
    !row.expectedPinching && row.pinching
  )).length;
  const falseNegatives = labelledPinchFrames.filter((row) => (
    row.expectedPinching && !row.pinching
  )).length;
  const precisionDenominator = truePositives + falsePositives;
  const recallDenominator = truePositives + falseNegatives;
  const precision = precisionDenominator > 0
    ? truePositives / precisionDenominator
    : recallDenominator > 0
      ? 0
      : null;
  const recall = recallDenominator > 0
    ? truePositives / recallDenominator
    : null;

  const expectedHandFrames = rows.filter((row) => row.expectedHandPresent === true);
  const expectedHandAwayFrames = rows.filter((row) => row.expectedHandPresent === false);
  const lostHandFrames = expectedHandFrames.filter((row) => row.handDetected !== true);
  const inferenceMs = finiteValues(rows, 'inferenceMs');
  const endToEndMs = finiteValues(rows, 'endToEndMs');

  return {
    frameCount: rows.length,
    rmsJitterPx: calculateRmsJitter(rows),
    pinchPrecision: precision === null ? null : Number(precision.toFixed(4)),
    pinchRecall: recall === null ? null : Number(recall.toFixed(4)),
    pinchF1: precision === null || recall === null
      ? null
      : precision + recall === 0
        ? 0
        : Number((2 * precision * recall / (precision + recall)).toFixed(4)),
    labelledPinchFrameCount: labelledPinchFrames.length,
    expectedPinchFrameCount: labelledPinchFrames.filter(
      (row) => row.expectedPinching
    ).length,
    detectedPinchFrameCount: labelledPinchFrames.filter(
      (row) => row.pinching
    ).length,
    pinchOnsetCursorDisplacementPx: calculatePinchOnsetCursorDisplacement(rows),
    trackingLossRatio: expectedHandFrames.length === 0
      ? null
      : Number((lostHandFrames.length / expectedHandFrames.length).toFixed(4)),
    expectedHandFrameCount: expectedHandFrames.length,
    expectedHandAwayFrameCount: expectedHandAwayFrames.length,
    inferenceMs: {
      p50: percentile(inferenceMs, 0.5),
      p95: percentile(inferenceMs, 0.95),
      p99: percentile(inferenceMs, 0.99)
    },
    endToEndMs: {
      p95: percentile(endToEndMs, 0.95)
    }
  };
}

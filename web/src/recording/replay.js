import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { createCoordinateTransform } from '../interaction/coordinateTransform.js';
import { createHandPipeline } from '../interaction/handPipeline.js';
import { createManualClock } from '../interaction/manualClock.js';
import { createCube } from '../objects/cube.js';
import { calculateMetrics } from './recording.js';

export function replayRecording(rows, tuning = CONFIG) {
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new Error('Replay requires at least one recorded frame.');
  }

  const firstFrame = rows[0];
  const viewportWidth = Number.isFinite(firstFrame.viewportWidth)
    ? firstFrame.viewportWidth
    : firstFrame.frameWidth;
  const viewportHeight = Number.isFinite(firstFrame.viewportHeight)
    ? firstFrame.viewportHeight
    : firstFrame.frameHeight;
  const camera = new THREE.PerspectiveCamera(
    CONFIG.cameraScene.fieldOfView,
    viewportWidth / viewportHeight,
    CONFIG.cameraScene.near,
    CONFIG.cameraScene.far
  );
  camera.position.set(
    CONFIG.cameraScene.x,
    CONFIG.cameraScene.y,
    CONFIG.cameraScene.z
  );
  camera.lookAt(0, 0, 0);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);

  const scene = new THREE.Scene();
  const cube = createCube(scene);
  cube.updateMatrixWorld(true);
  const firstCaptureTime = Number.isFinite(firstFrame.tCapture)
    ? firstFrame.tCapture
    : firstFrame.timestamp;
  const replayClock = createManualClock(firstCaptureTime);
  const coordinateTransform = createCoordinateTransform(
    camera,
    null,
    tuning
  );
  const pipeline = createHandPipeline(
    camera,
    cube,
    coordinateTransform,
    tuning,
    replayClock
  );

  const replayedRows = rows.map((row) => {
    const rowViewportWidth = Number.isFinite(row.viewportWidth)
      ? row.viewportWidth
      : viewportWidth;
    const rowViewportHeight = Number.isFinite(row.viewportHeight)
      ? row.viewportHeight
      : viewportHeight;
    camera.aspect = rowViewportWidth / rowViewportHeight;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
    const tCapture = Number.isFinite(row.tCapture)
      ? row.tCapture
      : row.timestamp;
    pipeline.tick(tCapture);
    const result = pipeline.processObservation({
      frameId: row.frameId,
      tCapture,
      timestamp: row.timestamp,
      frameWidth: row.frameWidth,
      frameHeight: row.frameHeight,
      landmarks: row.landmarks,
      worldLandmarks: row.worldLandmarks
    }, {
      width: rowViewportWidth,
      height: rowViewportHeight
    }, tCapture);

    return {
      ...row,
      pinching: result.pinching,
      handDetected: result.handDetected,
      cursor: result.cursor,
      cursorVelocity: result.cursorVelocity,
      state: result.state,
      action: result.action
    };
  });

  pipeline.destroy();
  return {
    rows: replayedRows,
    metrics: calculateMetrics(replayedRows)
  };
}

export function replayRecordings(recordings, tuning = CONFIG) {
  if (!Array.isArray(recordings) || recordings.length === 0) {
    throw new Error('Choose at least one recording to replay.');
  }

  const capturedRowsBySession = new Map();
  const replayedRowsBySession = new Map();
  const files = recordings.map(({ name, rows }) => {
    const firstReplay = replayRecording(rows, tuning);
    const secondReplay = replayRecording(rows, tuning);
    if (JSON.stringify(firstReplay.metrics) !== JSON.stringify(secondReplay.metrics)) {
      throw new Error(`Replay metrics were not deterministic for ${name}.`);
    }

    for (const [sourceRows, groupedRows] of [
      [rows, capturedRowsBySession],
      [firstReplay.rows, replayedRowsBySession]
    ]) {
      for (const row of sourceRows) {
        const sessionType = row.sessionType || name;
        if (!groupedRows.has(sessionType)) groupedRows.set(sessionType, []);
        groupedRows.get(sessionType).push(row);
      }
    }

    return {
      name,
      frameCount: firstReplay.rows.length,
      capturedMetrics: calculateMetrics(rows),
      replayMetrics: firstReplay.metrics
    };
  });

  return {
    files,
    sessions: Object.fromEntries(
      [...capturedRowsBySession.entries()]
        .sort(([first], [second]) => first.localeCompare(second))
        .map(([sessionType, capturedRows]) => [
          sessionType,
          {
            captured: calculateMetrics(capturedRows),
            replayed: calculateMetrics(replayedRowsBySession.get(sessionType) || [])
          }
        ])
    )
  };
}

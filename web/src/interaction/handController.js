import * as THREE from 'three';
import { createActor } from 'xstate';
import { CONFIG } from '../config.js';
import { createCoordinateTransform } from './coordinateTransform.js';
import { createCursorEstimator } from './cursorEstimator.js';
import { createHandStateMachine } from './handStateMachine.js';

export function createHandController(
  camera,
  cube,
  coordinateTransform = null,
  cursorAnchorMode = CONFIG.cursor.anchorMode,
  tuning = CONFIG,
  clock = null
) {
  const coordinates = coordinateTransform
    || createCoordinateTransform(camera, null, tuning);
  const interaction = tuning.interaction || CONFIG.interaction;
  const stateMachine = createHandStateMachine(interaction);
  const actor = createActor(
    stateMachine,
    clock ? { clock } : undefined
  ).start();
  const targetPosition = cube.position.clone();
  const cameraDirection = new THREE.Vector3();
  const intersection = new THREE.Vector3();
  const cursorEstimator = createCursorEstimator(tuning);
  const cursor = { x: 0, y: 0 };
  const cursorVelocity = { x: 0, y: 0 };
  const result = {
    cursor: null,
    velocity: null,
    state: 'IDLE',
    action: 'HOVER',
    targetValid: false
  };

  let hasCursor = false;
  let frozenCursor = null;
  let hasTargetPosition = false;
  let activeLock = null;
  let lastObservedState = 'IDLE';
  let lastFrameId = null;
  let lastCaptureTime = null;
  let lastValidFrameAt = null;
  let trackingInvalidated = false;

  function getSnapshot() {
    return actor.getSnapshot();
  }

  function buildGrabCandidate(position, handId) {
    if (coordinates.intersectObject(position, cube).length === 0) return null;

    camera.getWorldDirection(cameraDirection);
    const grabPlane = new THREE.Plane().setFromNormalAndCoplanarPoint(
      cameraDirection,
      cube.position
    );
    if (!coordinates.intersectPlane(position, grabPlane, intersection)) {
      return null;
    }

    return {
      handId,
      objectId: cube.uuid,
      grabOffset: cube.position.clone().sub(intersection),
      grabPlane,
      initialTransform: {
        position: cube.position.clone(),
        quaternion: cube.quaternion.clone(),
        scale: cube.scale.clone()
      }
    };
  }

  function applyCursorGainAndPrediction(position, velocity, frameWidth) {
    const gainConfig = tuning.cursorGain || CONFIG.cursorGain;
    const speed = Math.hypot(velocity.x, velocity.y);
    const speedRange = Math.max(
      1,
      gainConfig.highSpeedPxPerSecond - gainConfig.lowSpeedPxPerSecond
    );
    const gainRatio = THREE.MathUtils.clamp(
      (speed - gainConfig.lowSpeedPxPerSecond) / speedRange,
      0,
      1
    );
    const gain = gainConfig.lowSpeed
      + (gainConfig.highSpeed - gainConfig.lowSpeed) * gainRatio;
    const gained = {
      x: THREE.MathUtils.clamp(0.5 + (position.x - 0.5) * gain, 0, 1),
      y: THREE.MathUtils.clamp(0.5 + (position.y - 0.5) * gain, 0, 1)
    };
    const prediction = tuning.prediction || CONFIG.prediction;
    if (!prediction.enabled) return gained;

    let deltaX = velocity.x * gain * prediction.horizonMs / 1000;
    let deltaY = velocity.y * gain * prediction.horizonMs / 1000;
    const distance = Math.hypot(deltaX, deltaY);
    if (distance > prediction.maxDisplacementPx) {
      const ratio = prediction.maxDisplacementPx / distance;
      deltaX *= ratio;
      deltaY *= ratio;
    }

    return {
      x: THREE.MathUtils.clamp(gained.x + deltaX / frameWidth, 0, 1),
      y: THREE.MathUtils.clamp(gained.y + deltaY / frameWidth, 0, 1)
    };
  }

  function synchronizeState() {
    const snapshot = getSnapshot();
    const state = snapshot.value;
    const context = snapshot.context;
    const transitioned = state !== lastObservedState;

    if (context.lock && context.lock !== activeLock) {
      activeLock = context.lock;
      targetPosition.copy(activeLock.initialTransform.position);
      hasTargetPosition = true;
    }

    if (transitioned && state === 'RECOVERING') {
      targetPosition.copy(cube.position);
      hasTargetPosition = true;
    } else if (transitioned && state === 'IDLE' && !context.lock) {
      activeLock = null;
      cube.material.color.set(0x2583ff);
    }

    if (state === 'GRABBED') {
      cube.material.color.set(0xffc857);
      if (transitioned) {
        result.action = lastObservedState !== 'RECOVERING' ? 'PICK' : 'HOLD';
      }
    } else if (state === 'DRAGGING') {
      cube.material.color.set(0x00ff88);
      if (transitioned) result.action = 'DRAG_START';
    } else if (state === 'RECOVERING') {
      if (transitioned) result.action = 'RECOVERING';
    } else if (state === 'ARMING') {
      if (transitioned) {
        result.action = context.frame?.candidate ? 'PICK' : 'PINCH';
      }
    } else if (state === 'HOVER') {
      if (transitioned) result.action = 'HOVER';
    } else if (state === 'IDLE') {
      if (transitioned) result.action = context.exitAction || 'HOVER';
    }

    lastObservedState = state;
    result.state = state;
  }

  function moveLockedObject(position, handId) {
    if (
      !activeLock
      || activeLock.objectId !== cube.uuid
      || activeLock.handId !== handId
    ) {
      return;
    }

    if (coordinates.intersectPlane(
      position,
      activeLock.grabPlane,
      intersection
    )) {
      targetPosition.copy(intersection).add(activeLock.grabOffset);
      hasTargetPosition = true;
    }
  }

  function advanceClock(now) {
    if (clock && typeof clock.advanceTo === 'function') {
      clock.advanceTo(now);
    }
  }

  function snapshot() {
    synchronizeState();
    result.cursor = hasCursor ? cursor : null;
    result.velocity = hasCursor
      ? { x: cursorVelocity.x, y: cursorVelocity.y }
      : null;
    return result;
  }

  function dampDisplay(deltaSeconds) {
    if (!hasTargetPosition || !Number.isFinite(deltaSeconds) || deltaSeconds <= 0) {
      return;
    }
    const display = tuning.display || CONFIG.display;
    const delta = Math.min(deltaSeconds, display.maxDeltaSeconds);
    const lambda = display.dampingLambda;
    cube.position.set(
      THREE.MathUtils.damp(cube.position.x, targetPosition.x, lambda, delta),
      THREE.MathUtils.damp(cube.position.y, targetPosition.y, lambda, delta),
      THREE.MathUtils.damp(cube.position.z, targetPosition.z, lambda, delta)
    );
    if (cube.position.distanceToSquared(targetPosition) < 1e-8) {
      cube.position.copy(targetPosition);
    }
  }

  function update(data, now = performance.now()) {
    advanceClock(now);
    if (
      Number.isFinite(data.frame_id)
      && data.frame_id === lastFrameId
    ) {
      return snapshot();
    }

    const tCapture = Number.isFinite(data.t_capture)
      ? data.t_capture
      : now;
    if (
      !Number.isFinite(tCapture)
      || (lastCaptureTime !== null && tCapture <= lastCaptureTime)
    ) {
      return snapshot();
    }
    lastCaptureTime = tCapture;
    if (Number.isFinite(data.frame_id)) lastFrameId = data.frame_id;

    const landmarks = data.landmarks;
    const frameWidth = Number.isFinite(data.frame_width) && data.frame_width > 0
      ? data.frame_width
      : 1;
    const frameHeight = Number.isFinite(data.frame_height) && data.frame_height > 0
      ? data.frame_height
      : 1;
    const rawCursorX = data.cursor && data.cursor.x;
    const rawCursorY = data.cursor && data.cursor.y;
    const receivedAt = Number.isFinite(data.received_at)
      ? data.received_at
      : now;
    const frameAge = receivedAt - tCapture;
    const quality = data.hand_detected === true
      && Array.isArray(landmarks)
      && landmarks.length === 21
      && [rawCursorX, rawCursorY].every(Number.isFinite)
      && frameAge >= -interaction.maxFutureFrameSkewMs
      && frameAge <= interaction.maxFrameAgeMs;
    const handId = Number.isInteger(data.hand_id) && data.hand_id >= 0
      ? data.hand_id
      : 0;
    const frame = {
      quality,
      pinching: quality && data.pinching === true,
      handId,
      cursor: quality ? { x: rawCursorX, y: rawCursorY } : null,
      frameWidth,
      frameHeight,
      candidate: quality
        && ['IDLE', 'HOVER', 'ARMING'].includes(getSnapshot().value)
        ? buildGrabCandidate({ x: rawCursorX, y: rawCursorY }, handId)
        : null
    };
    result.targetValid = Boolean(frame.candidate);

    if (quality) {
      lastValidFrameAt = now;
      trackingInvalidated = false;
      if (cursorAnchorMode === 'freezeAtPinchOnset' && frame.pinching) {
        if (frozenCursor === null) {
          frozenCursor = hasCursor
            ? { x: cursor.x, y: cursor.y }
            : { ...frame.cursor };
        }
        cursor.x = frozenCursor.x;
        cursor.y = frozenCursor.y;
        cursorVelocity.x = 0;
        cursorVelocity.y = 0;
      } else {
        frozenCursor = null;
        const estimate = cursorEstimator.update({
          x: rawCursorX * frameWidth,
          y: rawCursorY * frameWidth
        }, tCapture);
        cursorVelocity.x = estimate.velocity.x;
        cursorVelocity.y = estimate.velocity.y;
        const mappedCursor = applyCursorGainAndPrediction({
          x: estimate.position.x / frameWidth,
          y: estimate.position.y / frameWidth
        }, estimate.velocity, frameWidth);
        cursor.x = mappedCursor.x;
        cursor.y = mappedCursor.y;
      }
      hasCursor = true;
    }

    const stateBeforeFrame = getSnapshot().value;
    actor.send({ type: 'FRAME', frame });
    synchronizeState();
    if (quality && frame.pinching && getSnapshot().value === 'DRAGGING') {
      moveLockedObject(frame.cursor, frame.handId);
      result.action = stateBeforeFrame === 'DRAGGING'
        ? 'DRAG_MOVE'
        : 'DRAG_START';
    } else if (getSnapshot().value === 'GRABBED') {
      result.action = 'HOLD';
    }
    return snapshot();
  }

  function tick(now = performance.now()) {
    advanceClock(now);
    synchronizeState();
    const state = getSnapshot().value;
    if (
      !trackingInvalidated
      && (state === 'GRABBED' || state === 'DRAGGING')
      && lastValidFrameAt !== null
      && now - lastValidFrameAt > interaction.maxFrameAgeMs
    ) {
      trackingInvalidated = true;
      actor.send({
        type: 'FRAME',
        frame: {
          quality: false,
          pinching: false,
          handId: activeLock ? activeLock.handId : 0,
          cursor: null,
          frameWidth: 1,
          frameHeight: 1,
          candidate: null
        }
      });
    }
    return snapshot();
  }

  function getLockedHandId() {
    const snapshot = getSnapshot();
    return snapshot.context.lock
      && ['GRABBED', 'DRAGGING', 'RECOVERING'].includes(snapshot.value)
      ? snapshot.context.lock.handId
      : null;
  }

  return {
    update,
    tick,
    dampDisplay,
    getLockedHandId,
    destroy: () => actor.stop()
  };
}

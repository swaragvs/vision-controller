import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { createCoordinateTransform } from '../src/interaction/coordinateTransform.js';

function createCamera(aspectRatio) {
  const camera = new THREE.PerspectiveCamera(60, aspectRatio, 0.1, 100);
  camera.position.set(0, 0, 5);
  camera.lookAt(0, 0, 0);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
  return camera;
}

test('resizing a viewport without changing its aspect ratio preserves the interaction point', () => {
  const camera = createCamera(4 / 3);
  const coordinates = createCoordinateTransform(camera);
  const sourceLandmark = { x: 0.25, y: 0.65, z: 0 };
  const smallViewport = { width: 640, height: 480 };
  const largeViewport = { width: 1280, height: 960 };
  const smallPoint = coordinates.mapLandmarks(
    [sourceLandmark],
    640,
    480,
    smallViewport
  )[0];
  const largePoint = coordinates.mapLandmarks(
    [sourceLandmark],
    640,
    480,
    largeViewport
  )[0];
  const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  const smallIntersection = coordinates.intersectPlane(
    smallPoint,
    plane,
    new THREE.Vector3()
  );

  camera.aspect = largeViewport.width / largeViewport.height;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
  const largeIntersection = coordinates.intersectPlane(
    largePoint,
    plane,
    new THREE.Vector3()
  );

  assert.ok(Math.abs(smallPoint.x - largePoint.x) < 1e-12);
  assert.ok(Math.abs(smallPoint.y - largePoint.y) < 1e-12);
  assert.ok(smallIntersection.distanceTo(largeIntersection) < 1e-10);
});

test('resizing to a different aspect ratio preserves the projected world interaction point', () => {
  const camera = createCamera(4 / 3);
  const coordinates = createCoordinateTransform(camera);
  const worldPoint = new THREE.Vector3(0.35, 0.2, 0);
  const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  const screenPosition = () => {
    const projected = worldPoint.clone().project(camera);
    return {
      x: (projected.x + 1) / 2,
      y: (1 - projected.y) / 2
    };
  };
  const initialIntersection = coordinates.intersectPlane(
    screenPosition(),
    plane,
    new THREE.Vector3()
  );

  camera.aspect = 16 / 9;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
  const resizedIntersection = coordinates.intersectPlane(
    screenPosition(),
    plane,
    new THREE.Vector3()
  );

  assert.ok(initialIntersection.distanceTo(worldPoint) < 1e-10);
  assert.ok(resizedIntersection.distanceTo(worldPoint) < 1e-10);
});

test('coordinate transform owns mirroring and the configurable cursor anchors', () => {
  const coordinates = createCoordinateTransform(createCamera(4 / 3));
  const landmarks = Array.from({ length: 21 }, () => ({
    x: 0.2,
    y: 0.3,
    z: 0
  }));
  landmarks[5] = { x: 0.4, y: 0.4, z: 0 };
  const mapped = coordinates.mapLandmarks(
    landmarks,
    640,
    480,
    { width: 640, height: 480 }
  );

  assert.deepEqual(coordinates.getCursorAnchor(mapped, 'indexMcp'), {
    x: 0.6,
    y: 0.4
  });
  const rayAnchor = coordinates.getCursorAnchor(mapped, 'wristIndexMcpRay');
  assert.ok(Math.abs(rayAnchor.x - 0.5) < 1e-12);
  assert.ok(Math.abs(rayAnchor.y - 0.45) < 1e-12);
  assert.deepEqual(
    coordinates.getCursorAnchor(mapped, 'freezeAtPinchOnset'),
    { x: 0.6, y: 0.4 }
  );
});

test('interaction zone remaps its edges to the cursor range and clamps outside points', () => {
  const tuning = {
    interactionZone: {
      centerX: 0.5,
      centerY: 0.5,
      width: 0.5,
      height: 0.5
    }
  };
  const coordinates = createCoordinateTransform(createCamera(4 / 3), null, tuning);

  assert.deepEqual(
    coordinates.remapCursorToInteractionZone({ x: 0.25, y: 0.25 }),
    { x: 0, y: 0 }
  );
  assert.deepEqual(
    coordinates.remapCursorToInteractionZone({ x: 0.75, y: 0.75 }),
    { x: 1, y: 1 }
  );
  assert.deepEqual(
    coordinates.remapCursorToInteractionZone({ x: 0.1, y: 0.9 }),
    { x: 0, y: 1 }
  );
});

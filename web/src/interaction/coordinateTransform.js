import * as THREE from 'three';
import { CONFIG } from '../config.js';

function mapToViewport(x, y, frameWidth, frameHeight, viewportWidth, viewportHeight) {
  const sourceAspect = frameWidth / frameHeight;
  const viewportAspect = viewportWidth / viewportHeight;

  if (viewportAspect > sourceAspect) {
    const visibleHeight = sourceAspect / viewportAspect;
    return {
      x,
      y: (y - (1 - visibleHeight) / 2) / visibleHeight
    };
  }

  const visibleWidth = viewportAspect / sourceAspect;
  return {
    x: (x - (1 - visibleWidth) / 2) / visibleWidth,
    y
  };
}

export function createCoordinateTransform(
  camera,
  videoElement = null,
  tuning = CONFIG
) {
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();

  if (videoElement) {
    videoElement.style.transform = CONFIG.coordinates.mirrorX
      ? 'scaleX(-1)'
      : '';
  }

  function mapLandmarks(landmarks, frameWidth, frameHeight, viewport) {
    if (
      !Array.isArray(landmarks)
      || !Number.isFinite(frameWidth)
      || frameWidth <= 0
      || !Number.isFinite(frameHeight)
      || frameHeight <= 0
      || !Number.isFinite(viewport.width)
      || viewport.width <= 0
      || !Number.isFinite(viewport.height)
      || viewport.height <= 0
    ) {
      throw new RangeError('Coordinate conversion requires valid frame and viewport dimensions.');
    }

    return landmarks.map((landmark) => {
      const x = CONFIG.coordinates.mirrorX
        ? 1 - landmark.x
        : landmark.x;
      return {
        ...landmark,
        ...mapToViewport(
          x,
          landmark.y,
          frameWidth,
          frameHeight,
          viewport.width,
          viewport.height
        )
      };
    });
  }

  function getCursorAnchor(landmarks, mode = CONFIG.cursor.anchorMode) {
    if (!Array.isArray(landmarks) || landmarks.length !== 21) return null;

    const wrist = landmarks[0];
    const indexMcp = landmarks[5];
    if (mode === 'indexMcp' || mode === 'freezeAtPinchOnset') {
      return { x: indexMcp.x, y: indexMcp.y };
    }
    if (mode === 'wristIndexMcpRay') {
      return {
        x: indexMcp.x + (indexMcp.x - wrist.x) * CONFIG.cursor.wristRayExtension,
        y: indexMcp.y + (indexMcp.y - wrist.y) * CONFIG.cursor.wristRayExtension
      };
    }

    throw new RangeError(`Unsupported cursor anchor mode: ${mode}`);
  }

  function remapCursorToInteractionZone(position) {
    const zone = tuning.interactionZone || CONFIG.interactionZone;
    const left = zone.centerX - zone.width / 2;
    const top = zone.centerY - zone.height / 2;
    return {
      x: THREE.MathUtils.clamp((position.x - left) / zone.width, 0, 1),
      y: THREE.MathUtils.clamp((position.y - top) / zone.height, 0, 1)
    };
  }

  function setFromCamera(position) {
    pointer.set(
      position.x * 2 - 1,
      1 - position.y * 2
    );
    raycaster.setFromCamera(pointer, camera);
    const unprojectedPoint = new THREE.Vector3(
      pointer.x,
      pointer.y,
      0.5
    ).unproject(camera);
    raycaster.ray.direction
      .copy(unprojectedPoint.sub(raycaster.ray.origin).normalize());
    return raycaster;
  }

  function intersectObject(position, object) {
    return setFromCamera(position).intersectObject(object);
  }

  function intersectPlane(position, plane, target) {
    return setFromCamera(position).ray.intersectPlane(plane, target);
  }

  return {
    getCursorAnchor,
    intersectObject,
    intersectPlane,
    mapLandmarks,
    remapCursorToInteractionZone
  };
}

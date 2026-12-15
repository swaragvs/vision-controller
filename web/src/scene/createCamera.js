import * as THREE from 'three';
import { CONFIG } from '../config.js';

export function createCamera() {
  const camera = new THREE.PerspectiveCamera(
    CONFIG.cameraScene.fieldOfView,
    window.innerWidth / window.innerHeight,
    CONFIG.cameraScene.near,
    CONFIG.cameraScene.far
  );

  camera.position.set(
    CONFIG.cameraScene.x,
    CONFIG.cameraScene.y,
    CONFIG.cameraScene.z
  );
  camera.lookAt(0, 0, 0);

  return camera;
}

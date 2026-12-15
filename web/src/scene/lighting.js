import * as THREE from 'three';

export function addLighting(scene) {
  scene.add(
    new THREE.AmbientLight(0xffffff, 1.5),
    new THREE.DirectionalLight(0xffffff, 2)
  );
}

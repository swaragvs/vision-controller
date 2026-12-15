import * as THREE from 'three';

export function createCube(scene) {
  const geometry = new THREE.BoxGeometry(1, 1, 1);

  const material = new THREE.MeshStandardMaterial({
    color: 0x2583ff,
    roughness: 0.4,
    metalness: 0.2
  });

  const cube = new THREE.Mesh(geometry, material);

  scene.add(cube);

  return cube;
}

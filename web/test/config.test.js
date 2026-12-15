import assert from 'node:assert/strict';
import test from 'node:test';

import {
  CONFIG,
  loadCursorTuning,
  saveCursorTuning
} from '../src/config.js';

function createStorage(initialValue = null) {
  let value = initialValue;
  return {
    getItem: () => value,
    setItem: (key, nextValue) => {
      assert.equal(key, CONFIG.tuning.storageKey);
      value = nextValue;
    },
    read: () => value
  };
}

test('cursor tuning persists validated values and reloads them', () => {
  const storage = createStorage();
  const { settings } = loadCursorTuning(storage);
  settings.cursorFilter.estimator = 'alphaBeta';
  settings.interactionZone.width = 0.7;
  saveCursorTuning(settings, storage);

  const restored = loadCursorTuning(storage);
  assert.equal(restored.warning, null);
  assert.equal(restored.settings.cursorFilter.estimator, 'alphaBeta');
  assert.equal(restored.settings.interactionZone.width, 0.7);
});

test('invalid saved cursor tuning is reported and defaults are used', () => {
  const storage = createStorage(JSON.stringify({
    cursorFilter: { minCutoff: -1 }
  }));
  const restored = loadCursorTuning(storage);

  assert.match(restored.warning, /out of range/);
  assert.equal(restored.settings.cursorFilter.minCutoff, CONFIG.cursorFilter.minCutoff);
});

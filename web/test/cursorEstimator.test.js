import assert from 'node:assert/strict';
import test from 'node:test';

import { CONFIG } from '../src/config.js';
import { AlphaBetaFilter } from '../src/interaction/alphaBetaFilter.js';
import { createCursorEstimator } from '../src/interaction/cursorEstimator.js';

function createTuning(overrides = {}) {
  return {
    cursorFilter: { ...CONFIG.cursorFilter, ...overrides.cursorFilter },
    cursorOutlier: { ...CONFIG.cursorOutlier, ...overrides.cursorOutlier }
  };
}

test('alpha-beta estimator exposes the constant-velocity state', () => {
  const filter = new AlphaBetaFilter({
    alphaBetaAlpha: 1,
    alphaBetaBeta: 0.2
  });

  filter.filter(0, 0);
  filter.filter(10, 100);
  filter.filter(20, 200);

  assert.ok(filter.velocity > 0);
  assert.ok(Math.abs(filter.position - 20) < 1e-12);
});

test('estimator mode can be switched without stacking filters', () => {
  const tuning = createTuning();
  const estimator = createCursorEstimator(tuning);
  const first = estimator.update({ x: 0, y: 0 }, 0);
  tuning.cursorFilter.estimator = 'alphaBeta';
  const second = estimator.update({ x: 20, y: 10 }, 100);

  assert.equal(first.estimator, 'oneEuro');
  assert.equal(second.estimator, 'alphaBeta');
  assert.equal(second.position.x, 20);
  assert.equal(second.velocity.x, 0);
});

test('velocity clamp limits implausible input without capping plausible fast motion', () => {
  const tuning = createTuning({
    cursorFilter: {
      estimator: 'alphaBeta',
      alphaBetaAlpha: 1,
      alphaBetaBeta: 0.15
    },
    cursorOutlier: { maxVelocityPxPerSecond: 500 }
  });
  const estimator = createCursorEstimator(tuning);
  estimator.update({ x: 0, y: 0 }, 0);
  estimator.update({ x: 0, y: 0 }, 100);
  estimator.update({ x: 0, y: 0 }, 200);

  const plausible = estimator.update({ x: 100, y: 0 }, 300);
  assert.equal(plausible.position.x, 50);

  const fastTuning = createTuning({
    cursorFilter: {
      estimator: 'alphaBeta',
      alphaBetaAlpha: 1,
      alphaBetaBeta: 0.15
    }
  });
  const fastEstimator = createCursorEstimator(fastTuning);
  fastEstimator.update({ x: 0, y: 0 }, 0);
  fastEstimator.update({ x: 0, y: 0 }, 100);
  fastEstimator.update({ x: 0, y: 0 }, 200);
  const fast = fastEstimator.update({ x: 100, y: 0 }, 300);

  assert.equal(fast.position.x, 100);
});

test('Hampel gate replaces a slow isolated cursor spike with the recent median', () => {
  const tuning = createTuning({
    cursorFilter: {
      estimator: 'alphaBeta',
      alphaBetaAlpha: 1,
      alphaBetaBeta: 0.15
    }
  });
  const estimator = createCursorEstimator(tuning);
  estimator.update({ x: 0, y: 0 }, 0);
  estimator.update({ x: 0, y: 0 }, 100);
  estimator.update({ x: 0, y: 0 }, 200);
  estimator.update({ x: 1, y: 0 }, 300);
  estimator.update({ x: 2, y: 0 }, 400);

  const spike = estimator.update({ x: 14, y: 0 }, 500);

  assert.equal(spike.position.x, 0);
});

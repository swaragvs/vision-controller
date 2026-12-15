import assert from 'node:assert/strict';
import test from 'node:test';

import {
  associateHandIds,
  retainRecentHandTracks
} from '../src/interaction/handIdentity.js';

function hand(handedness, x, handId = null) {
  return {
    handedness: { categoryName: handedness },
    landmarks: [{ x, y: 0.5 }],
    handId
  };
}

test('greedy wrist matching preserves identities when detection order changes', () => {
  const previous = [hand('Left', 0.2, 4), hand('Right', 0.8, 9)];
  const result = associateHandIds(
    [hand('Right', 0.81), hand('Left', 0.19)],
    previous,
    10,
    0.25
  );

  assert.deepEqual(result.hands.map(({ handId }) => handId), [9, 4]);
  assert.equal(result.nextHandId, 10);
});

test('wrist association does not match across handedness or excessive distance', () => {
  const previous = [hand('Left', 0.2, 3)];
  const result = associateHandIds(
    [hand('Right', 0.21), hand('Left', 0.7)],
    previous,
    4,
    0.25
  );

  assert.deepEqual(result.hands.map(({ handId }) => handId), [4, 5]);
  assert.equal(result.nextHandId, 6);
});

test('identity survives a brief missed frame but expires after the recovery window', () => {
  const initial = associateHandIds(
    [hand('Left', 0.2)],
    [],
    0,
    0.25
  );
  const tracksAtStart = retainRecentHandTracks(
    [],
    initial.hands,
    0,
    100
  );
  const tracksAfterGap = retainRecentHandTracks(
    tracksAtStart,
    [],
    50,
    100
  );
  const reacquired = associateHandIds(
    [hand('Left', 0.21)],
    tracksAfterGap,
    initial.nextHandId,
    0.25
  );
  const expired = retainRecentHandTracks(
    tracksAfterGap,
    [],
    151,
    100
  );

  assert.equal(reacquired.hands[0].handId, initial.hands[0].handId);
  assert.deepEqual(expired, []);
});

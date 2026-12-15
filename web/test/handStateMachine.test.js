import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createActor } from 'xstate';

import { CONFIG } from '../src/config.js';
import { createManualClock } from '../src/interaction/manualClock.js';
import { createHandStateMachine } from '../src/interaction/handStateMachine.js';

function createHarness() {
  const clock = createManualClock();
  const actor = createActor(
    createHandStateMachine(CONFIG.interaction),
    { clock }
  ).start();
  actor.send({
    type: 'FRAME',
    frame: frame({ pinching: false })
  });
  return { actor, clock };
}

function frame(overrides = {}) {
  const handId = overrides.handId ?? 1;
  return {
    quality: true,
    pinching: false,
    handId,
    cursor: { x: 0.5, y: 0.5 },
    frameWidth: 640,
    frameHeight: 480,
    candidate: {
      handId,
      objectId: 'cube'
    },
    ...overrides
  };
}

function sendFrame(actor, overrides = {}) {
  actor.send({ type: 'FRAME', frame: frame(overrides) });
}

test('model path cancels grab confirmation when pinch flickers', () => {
  const { actor, clock } = createHarness();

  sendFrame(actor, { pinching: true });
  assert.equal(actor.getSnapshot().value, 'ARMING');
  clock.advanceTo(40);
  sendFrame(actor, { pinching: false });
  clock.advanceTo(120);

  assert.equal(actor.getSnapshot().value, 'HOVER');
  assert.equal(actor.getSnapshot().context.lock, null);
});

test('model path reacquires the same hand after a brief occlusion', () => {
  const { actor, clock } = createHarness();

  sendFrame(actor, { pinching: true });
  clock.advanceTo(CONFIG.interaction.grabConfirmationMs);
  assert.equal(actor.getSnapshot().value, 'GRABBED');
  sendFrame(actor, { quality: false, pinching: false, cursor: null });
  assert.equal(actor.getSnapshot().value, 'RECOVERING');

  clock.advanceTo(120);
  sendFrame(actor, { pinching: true });

  assert.equal(actor.getSnapshot().value, 'GRABBED');
  assert.equal(actor.getSnapshot().context.lock.handId, 1);
});

test('model path releases safely when the hand leaves during a drag', () => {
  const { actor, clock } = createHarness();

  sendFrame(actor, { pinching: true });
  clock.advanceTo(CONFIG.interaction.grabConfirmationMs);
  sendFrame(actor, {
    pinching: true,
    cursor: { x: 0.7, y: 0.5 }
  });
  assert.equal(actor.getSnapshot().value, 'DRAGGING');
  sendFrame(actor, { quality: false, pinching: false, cursor: null });
  assert.equal(actor.getSnapshot().value, 'RECOVERING');

  clock.advanceTo(180);
  assert.equal(actor.getSnapshot().value, 'IDLE');
  assert.equal(actor.getSnapshot().context.lock, null);
  assert.equal(actor.getSnapshot().context.exitAction, 'DROP_RELEASE');
});

test('model path never transfers a locked drag to the other hand', () => {
  const { actor, clock } = createHarness();

  sendFrame(actor, { pinching: true, handId: 7 });
  clock.advanceTo(CONFIG.interaction.grabConfirmationMs);
  assert.equal(actor.getSnapshot().context.lock.handId, 7);
  sendFrame(actor, {
    pinching: true,
    handId: 8,
    cursor: { x: 0.8, y: 0.5 }
  });
  assert.equal(actor.getSnapshot().value, 'RECOVERING');

  sendFrame(actor, { pinching: true, handId: 8 });
  assert.equal(actor.getSnapshot().value, 'RECOVERING');
  sendFrame(actor, { pinching: true, handId: 7 });

  assert.equal(actor.getSnapshot().value, 'GRABBED');
  assert.equal(actor.getSnapshot().context.lock.handId, 7);
});

test('Stately Studio JSON exports all interaction states and timed transitions', () => {
  const exportedMachine = JSON.parse(readFileSync(
    new URL('../src/interaction/handInteraction.stately.json', import.meta.url),
    'utf8'
  ));

  assert.deepEqual(Object.keys(exportedMachine.states), [
    'IDLE',
    'HOVER',
    'ARMING',
    'GRABBED',
    'DRAGGING',
    'RECOVERING'
  ]);
  assert.ok(exportedMachine.states.ARMING.after['80']);
  assert.ok(exportedMachine.states.RECOVERING.after['80']);
  assert.ok(exportedMachine.states.RECOVERING.after['100']);
});

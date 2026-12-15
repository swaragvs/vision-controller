import { assign, setup } from 'xstate';
import { CONFIG } from '../config.js';

export function createHandStateMachine(
  interactionConfig = CONFIG.interaction
) {
  return setup({
    delays: {
      grabConfirmation: interactionConfig.grabConfirmationMs,
      releaseDebounce: interactionConfig.releaseDebounceMs,
      handLossGrace: interactionConfig.handLossGraceMs
    },
    guards: {
      eventIsTracked: ({ event }) => event.frame.quality,
      eventIsPinching: ({ event }) => (
        event.frame.quality && event.frame.pinching
      ),
      contextCanGrab: ({ context }) => (
        context.frame
        && context.frame.quality
        && context.frame.pinching
        && context.frame.candidate
        && context.frame.candidate.objectId
      ),
      eventIsUntracked: ({ event }) => !event.frame.quality,
      eventReleasedPinch: ({ event }) => (
        event.frame.quality && !event.frame.pinching
      ),
      eventBreaksGrabLock: ({ context, event }) => (
        !event.frame.quality
        || !context.lock
        || event.frame.handId !== context.lock.handId
      ),
      eventStartsDragging: ({ context, event }) => {
        if (!event.frame.quality || !event.frame.pinching || !context.pinchStart) {
          return false;
        }
        const aspectRatio = event.frame.frameWidth / event.frame.frameHeight;
        return Math.hypot(
          (event.frame.cursor.x - context.pinchStart.x) * aspectRatio,
          event.frame.cursor.y - context.pinchStart.y
        ) > interactionConfig.dragStartDistance;
      },
      releaseRecovery: ({ context }) => context.recoveryReason === 'release',
      trackingRecovery: ({ context }) => context.recoveryReason === 'tracking',
      sameLockedHandReleased: ({ context, event }) => (
        event.frame.quality
        && !event.frame.pinching
        && context.lock
        && event.frame.handId === context.lock.handId
      ),
      resumeGrabbed: ({ context, event }) => (
        context.resumeState === 'GRABBED'
        && event.frame.quality
        && event.frame.pinching
        && context.lock
        && event.frame.handId === context.lock.handId
      ),
      resumeDragging: ({ context, event }) => (
        context.resumeState === 'DRAGGING'
        && event.frame.quality
        && event.frame.pinching
        && context.lock
        && event.frame.handId === context.lock.handId
      )
    },
    actions: {
      updateFrame: assign(({ event }) => ({ frame: event.frame })),
      arm: assign(({ event }) => ({
        frame: event.frame,
        pinchStart: { ...event.frame.cursor }
      })),
      lockTarget: assign(({ context }) => ({
        lock: context.lock || context.frame?.candidate || null,
        resumeState: 'GRABBED',
        recoveryReason: null,
        exitAction: null
      })),
      markDragging: assign(({ event }) => ({
        frame: event.frame,
        resumeState: 'DRAGGING'
      })),
      recoverFromGrabbed: assign(({ event }) => ({
        frame: event.frame,
        recoveryReason: 'tracking',
        resumeState: 'GRABBED',
        exitAction: 'HAND_LOST'
      })),
      recoverFromDragging: assign(({ event }) => ({
        frame: event.frame,
        recoveryReason: 'tracking',
        resumeState: 'DRAGGING',
        exitAction: 'DROP_RELEASE'
      })),
      releaseFromGrabbed: assign(({ event }) => ({
        frame: event.frame,
        recoveryReason: 'release',
        resumeState: 'GRABBED',
        exitAction: 'SELECT'
      })),
      releaseFromDragging: assign(({ event }) => ({
        frame: event.frame,
        recoveryReason: 'release',
        resumeState: 'DRAGGING',
        exitAction: 'DROP_RELEASE'
      })),
      releaseFromRecovery: assign(({ context, event }) => ({
        frame: event.frame,
        recoveryReason: 'release',
        exitAction: context.resumeState === 'DRAGGING'
          ? 'DROP_RELEASE'
          : 'SELECT'
      })),
      finishRecovery: assign(({ context }) => ({
        lock: null,
        recoveryReason: null,
        resumeState: 'GRABBED',
        pinchStart: null,
        frame: null,
        exitAction: context.exitAction || 'HAND_LOST'
      }))
    }
  }).createMachine({
    id: 'handInteraction',
    initial: 'IDLE',
    context: {
      frame: null,
      lock: null,
      pinchStart: null,
      resumeState: 'GRABBED',
      recoveryReason: null,
      exitAction: null
    },
    states: {
      IDLE: {
        on: {
          FRAME: [
            { guard: 'eventIsTracked', target: 'HOVER', actions: 'updateFrame' },
            { actions: 'updateFrame' }
          ]
        }
      },
      HOVER: {
        on: {
          FRAME: [
            { guard: 'eventIsPinching', target: 'ARMING', actions: 'arm' },
            { guard: 'eventIsUntracked', target: 'IDLE', actions: 'updateFrame' },
            { actions: 'updateFrame' }
          ]
        }
      },
      ARMING: {
        after: {
          grabConfirmation: [
            { guard: 'contextCanGrab', target: 'GRABBED', actions: 'lockTarget' },
            { target: 'HOVER' }
          ]
        },
        on: {
          FRAME: [
            {
              guard: 'eventIsUntracked',
              target: 'HOVER',
              actions: 'updateFrame'
            },
            {
              guard: 'eventReleasedPinch',
              target: 'HOVER',
              actions: 'updateFrame'
            },
            { actions: 'updateFrame' }
          ]
        }
      },
      GRABBED: {
        entry: 'lockTarget',
        on: {
          FRAME: [
            {
              guard: 'eventBreaksGrabLock',
              target: 'RECOVERING',
              actions: 'recoverFromGrabbed'
            },
            {
              guard: 'eventReleasedPinch',
              target: 'RECOVERING',
              actions: 'releaseFromGrabbed'
            },
            {
              guard: 'eventStartsDragging',
              target: 'DRAGGING',
              actions: 'markDragging'
            },
            { actions: 'updateFrame' }
          ]
        }
      },
      DRAGGING: {
        on: {
          FRAME: [
            {
              guard: 'eventBreaksGrabLock',
              target: 'RECOVERING',
              actions: 'recoverFromDragging'
            },
            {
              guard: 'eventReleasedPinch',
              target: 'RECOVERING',
              actions: 'releaseFromDragging'
            },
            { actions: 'updateFrame' }
          ]
        }
      },
      RECOVERING: {
        after: {
          releaseDebounce: {
            guard: 'releaseRecovery',
            target: 'IDLE',
            actions: 'finishRecovery'
          },
          handLossGrace: {
            guard: 'trackingRecovery',
            target: 'IDLE',
            actions: 'finishRecovery'
          }
        },
        on: {
          FRAME: [
            {
              guard: 'resumeDragging',
              target: 'DRAGGING',
              actions: 'updateFrame'
            },
            {
              guard: 'resumeGrabbed',
              target: 'GRABBED',
              actions: 'updateFrame'
            },
            {
              guard: 'sameLockedHandReleased',
              target: 'RECOVERING',
              reenter: true,
              actions: 'releaseFromRecovery'
            },
            { actions: 'updateFrame' }
          ]
        }
      }
    }
  });
}

export const handInteractionMachine = createHandStateMachine();

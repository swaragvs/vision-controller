export function createManualClock(initialTime = 0) {
  if (!Number.isFinite(initialTime)) {
    throw new TypeError('Manual clock initial time must be finite.');
  }

  let now = initialTime;
  let nextTimerId = 0;
  const timers = new Map();

  function setTimeout(callback, delay = 0) {
    const timerId = ++nextTimerId;
    timers.set(timerId, {
      callback,
      dueAt: now + Math.max(0, delay)
    });
    return timerId;
  }

  function clearTimeout(timerId) {
    timers.delete(timerId);
  }

  function advanceTo(timestamp) {
    if (!Number.isFinite(timestamp) || timestamp < now) {
      throw new RangeError('Manual clock cannot move backwards.');
    }

    while (true) {
      let nextId = null;
      let nextTimer = null;
      for (const [timerId, timer] of timers) {
        if (
          timer.dueAt <= timestamp
          && (!nextTimer || timer.dueAt < nextTimer.dueAt)
        ) {
          nextId = timerId;
          nextTimer = timer;
        }
      }
      if (!nextTimer) break;

      now = nextTimer.dueAt;
      timers.delete(nextId);
      nextTimer.callback();
    }

    now = timestamp;
  }

  return { setTimeout, clearTimeout, advanceTo };
}

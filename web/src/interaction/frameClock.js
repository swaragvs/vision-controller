export function createFrameClock() {
  let timestampSource = null;
  let mediaTimeOffset = null;
  let lastTimestamp = null;

  return function frameTimestamp(callbackTimestamp, metadata = {}) {
    const callbackTime = Number.isFinite(callbackTimestamp)
      ? callbackTimestamp
      : performance.now();

    if (timestampSource === null) {
      timestampSource = Number.isFinite(metadata.captureTime)
        ? 'captureTime'
        : Number.isFinite(metadata.mediaTime)
          ? 'mediaTime'
          : 'callback';
      if (timestampSource === 'mediaTime') {
        mediaTimeOffset = callbackTime - metadata.mediaTime * 1000;
      }
    }

    let timestamp;
    if (timestampSource === 'captureTime') {
      timestamp = Number.isFinite(metadata.captureTime)
        ? metadata.captureTime
        : callbackTime;
    } else if (timestampSource === 'mediaTime') {
      timestamp = Number.isFinite(metadata.mediaTime)
        ? metadata.mediaTime * 1000 + mediaTimeOffset
        : callbackTime;
    } else {
      timestamp = callbackTime;
    }

    if (!Number.isFinite(timestamp) || (
      lastTimestamp !== null && timestamp <= lastTimestamp
    )) {
      return null;
    }

    lastTimestamp = timestamp;
    return timestamp;
  };
}

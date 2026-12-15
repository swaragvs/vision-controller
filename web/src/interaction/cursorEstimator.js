import { CONFIG } from '../config.js';
import { AlphaBetaFilter } from './alphaBetaFilter.js';
import { OneEuroFilter } from './oneEuroFilter.js';

function median(values) {
  const sorted = [...values].sort((first, second) => first - second);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1] + sorted[middle]) / 2
    : sorted[middle];
}

function createRobustGate(settings) {
  let history = [];
  let previous = null;

  function reset() {
    history = [];
    previous = null;
  }

  function filter(point, timestampMs) {
    if (![point.x, point.y, timestampMs].every(Number.isFinite)) {
      return previous ? { x: previous.x, y: previous.y } : point;
    }

    if (!previous) {
      previous = { ...point, timestampMs };
      history.push({ x: point.x, y: point.y });
      return point;
    }

    const deltaSeconds = (timestampMs - previous.timestampMs) / 1000;
    if (deltaSeconds <= 0) return { x: previous.x, y: previous.y };

    const dx = point.x - previous.x;
    const dy = point.y - previous.y;
    const speed = Math.hypot(dx, dy) / deltaSeconds;
    const recent = history.slice(-settings.historyFrames);
    let accepted = { ...point };

    if (recent.length >= 3) {
      const medianX = median(recent.map((sample) => sample.x));
      const medianY = median(recent.map((sample) => sample.y));
      const deviationX = median(recent.map((sample) => (
        Math.abs(sample.x - medianX)
      )));
      const deviationY = median(recent.map((sample) => (
        Math.abs(sample.y - medianY)
      )));
      const thresholdX = Math.max(
        settings.minDeviationPx,
        settings.thresholdSigma * 1.4826 * deviationX
      );
      const thresholdY = Math.max(
        settings.minDeviationPx,
        settings.thresholdSigma * 1.4826 * deviationY
      );
      const isOutlier = Math.abs(point.x - medianX) > thresholdX
        || Math.abs(point.y - medianY) > thresholdY;

      if (isOutlier && speed <= settings.fastMotionThresholdPxPerSecond) {
        accepted = { x: medianX, y: medianY };
      }
    }

    const acceptedDx = accepted.x - previous.x;
    const acceptedDy = accepted.y - previous.y;
    const acceptedDistance = Math.hypot(acceptedDx, acceptedDy);
    const maxDistance = settings.maxVelocityPxPerSecond * deltaSeconds;
    if (acceptedDistance > maxDistance) {
      const ratio = maxDistance / acceptedDistance;
      accepted = {
        x: previous.x + acceptedDx * ratio,
        y: previous.y + acceptedDy * ratio
      };
    }

    previous = { ...accepted, timestampMs };
    history.push(accepted);
    if (history.length > settings.historyFrames) history.shift();
    return accepted;
  }

  return { filter, reset };
}

export function createCursorEstimator(tuning = CONFIG) {
  const robustGate = createRobustGate(tuning.cursorOutlier || CONFIG.cursorOutlier);
  let activeMode = null;
  let filterX = null;
  let filterY = null;

  function initialize(mode) {
    const parameters = tuning.cursorFilter || CONFIG.cursorFilter;
    if (mode === 'oneEuro') {
      filterX = new OneEuroFilter(parameters);
      filterY = new OneEuroFilter(parameters);
    } else if (mode === 'alphaBeta') {
      filterX = new AlphaBetaFilter(parameters);
      filterY = new AlphaBetaFilter(parameters);
    } else {
      throw new RangeError(`Unsupported cursor estimator: ${mode}`);
    }
    activeMode = mode;
    robustGate.reset();
  }

  function update(point, timestampMs) {
    const mode = (tuning.cursorFilter || CONFIG.cursorFilter).estimator;
    if (mode !== activeMode) initialize(mode);

    const gated = robustGate.filter(point, timestampMs);
    const x = filterX.filter(gated.x, timestampMs);
    const y = filterY.filter(gated.y, timestampMs);

    return {
      position: { x, y },
      velocity: { x: filterX.velocity, y: filterY.velocity },
      estimator: activeMode
    };
  }

  function reset() {
    if (filterX) filterX.reset();
    if (filterY) filterY.reset();
    robustGate.reset();
    activeMode = null;
  }

  return { update, reset };
}

export const CONFIG = Object.freeze({
  camera: Object.freeze({
    facingMode: 'user',
    width: 640,
    height: 480
  }),
  handTracking: Object.freeze({
    performanceLogIntervalMs: 1000,
    wasmRoot: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm',
    maxHands: 1,
    minDetectionConfidence: 0.6,
    minPresenceConfidence: 0.6,
    minTrackingConfidence: 0.6
  }),
  stats: Object.freeze({
    videoFrameTimeMaxMs: 100
  }),
  pinch: Object.freeze({
    startRatio: 0.18,
    releaseRatio: 0.24,
    worldStartDistanceM: 0.043,
    worldReleaseDistanceM: 0.06,
    startConfirmationMs: 80,
    releaseConfirmationMs: 80,
    minPalmWidth: 1e-4
  }),
  cursor: Object.freeze({
    anchorMode: 'indexMcp',
    wristRayExtension: 0.5
  }),
  interactionZone: Object.freeze({
    centerX: 0.5,
    centerY: 0.5,
    width: 1,
    height: 1
  }),
  cursorGain: Object.freeze({
    lowSpeedPxPerSecond: 120,
    highSpeedPxPerSecond: 800,
    lowSpeed: 1,
    highSpeed: 1.2
  }),
  coordinates: Object.freeze({
    mirrorX: true
  }),
  metrics: Object.freeze({
    pinchOnsetWindowHalfMs: 150
  }),
  cursorFilter: Object.freeze({
    estimator: 'oneEuro',
    minCutoff: 1,
    beta: 0.007,
    derivativeCutoff: 1,
    alphaBetaAlpha: 0.85,
    alphaBetaBeta: 0.15
  }),
  cursorOutlier: Object.freeze({
    historyFrames: 5,
    thresholdSigma: 3,
    minDeviationPx: 12,
    fastMotionThresholdPxPerSecond: 120,
    maxVelocityPxPerSecond: 1500
  }),
  display: Object.freeze({
    dampingLambda: 18,
    maxDeltaSeconds: 0.1
  }),
  prediction: Object.freeze({
    enabled: false,
    horizonMs: 50,
    maxDisplacementPx: 20
  }),
  cursorOptimization: Object.freeze({
    trials: 60,
    seed: 42,
    fastSpeedQuantile: 0.8,
    minimumFastSamples: 20,
    jitterWeight: 1,
    fastLagWeight: 1
  }),
  tuning: Object.freeze({
    storageKey: 'vision-controller.cursor-tuning.v1'
  }),
  interaction: Object.freeze({
    dragStartDistance: 0.02,
    grabConfirmationMs: 80,
    releaseDebounceMs: 80,
    handLossGraceMs: 100,
    pinchEvidenceDebounceMs: 0,
    maxFrameAgeMs: 250,
    maxFutureFrameSkewMs: 20,
    wristMatchMaxDistance: 0.25
  }),
  cameraScene: Object.freeze({
    fieldOfView: 60,
    near: 0.1,
    far: 100,
    x: 4,
    y: 3,
    z: 6
  }),
  recorder: Object.freeze({
    recordKey: 'r',
    downloadKey: 'd',
    pinchLabelKey: 'p',
    handPresenceKey: 'h'
  })
});

const TUNING_GROUPS = Object.freeze([
  'cursorFilter',
  'cursorOutlier',
  'interactionZone',
  'cursorGain',
  'display',
  'prediction'
]);

export const TUNING_RANGES = Object.freeze({
  cursorFilter: Object.freeze({
    minCutoff: [0.1, 10],
    beta: [0, 0.1],
    derivativeCutoff: [0.1, 10],
    alphaBetaAlpha: [0.05, 1],
    alphaBetaBeta: [0.005, 1]
  }),
  cursorOutlier: Object.freeze({
    historyFrames: [3, 9],
    thresholdSigma: [1, 8],
    minDeviationPx: [1, 100],
    fastMotionThresholdPxPerSecond: [1, 3000],
    maxVelocityPxPerSecond: [100, 10000]
  }),
  interactionZone: Object.freeze({
    centerX: [0, 1],
    centerY: [0, 1],
    width: [0.1, 1],
    height: [0.1, 1]
  }),
  cursorGain: Object.freeze({
    lowSpeedPxPerSecond: [0, 5000],
    highSpeedPxPerSecond: [1, 5000],
    lowSpeed: [0.1, 3],
    highSpeed: [0.1, 3]
  }),
  display: Object.freeze({
    dampingLambda: [0, 50],
    maxDeltaSeconds: [0.01, 0.1]
  }),
  prediction: Object.freeze({
    horizonMs: [0, 100],
    maxDisplacementPx: [0, 100]
  })
});

function createTuningDefaults() {
  return Object.fromEntries(TUNING_GROUPS.map((group) => [
    group,
    { ...CONFIG[group] }
  ]));
}

function applyTuningOverrides(settings, overrides) {
  if (!overrides || typeof overrides !== 'object' || Array.isArray(overrides)) {
    throw new TypeError('Saved cursor tuning must be an object.');
  }

  for (const [group, values] of Object.entries(overrides)) {
    if (!TUNING_GROUPS.includes(group)) {
      throw new TypeError(`Unknown saved cursor tuning group: ${group}`);
    }
    if (!values || typeof values !== 'object' || Array.isArray(values)) {
      throw new TypeError(`Saved cursor tuning group "${group}" must be an object.`);
    }

    for (const [key, value] of Object.entries(values)) {
      if (!Object.hasOwn(settings[group], key)) {
        throw new TypeError(`Unknown saved cursor tuning value: ${group}.${key}`);
      }

      if (group === 'cursorFilter' && key === 'estimator') {
        if (value !== 'oneEuro' && value !== 'alphaBeta') {
          throw new RangeError('Saved cursor estimator is not supported.');
        }
      } else if (group === 'prediction' && key === 'enabled') {
        if (typeof value !== 'boolean') {
          throw new TypeError('Saved prediction enabled value must be boolean.');
        }
      } else {
        const range = TUNING_RANGES[group][key];
        if (
          !range
          || !Number.isFinite(value)
          || value < range[0]
          || value > range[1]
          || (group === 'cursorOutlier' && key === 'historyFrames' && !Number.isInteger(value))
        ) {
          throw new RangeError(`Saved cursor tuning value ${group}.${key} is out of range.`);
        }
      }

      settings[group][key] = value;
    }
  }

  if (settings.cursorGain.highSpeedPxPerSecond <= settings.cursorGain.lowSpeedPxPerSecond) {
    throw new RangeError('High-speed gain threshold must exceed low-speed threshold.');
  }
}

export function loadCursorTuning(storage) {
  const settings = createTuningDefaults();
  if (!storage) return { settings, warning: null };

  let serialized;
  try {
    serialized = storage.getItem(CONFIG.tuning.storageKey);
  } catch (error) {
    return {
      settings,
      warning: `Could not read saved cursor tuning: ${error.message}`
    };
  }
  if (serialized === null) return { settings, warning: null };

  let overrides;
  try {
    overrides = JSON.parse(serialized);
    applyTuningOverrides(settings, overrides);
  } catch (error) {
    return {
      settings: createTuningDefaults(),
      warning: `Saved cursor tuning was ignored: ${error.message}`
    };
  }

  return { settings, warning: null };
}

export function saveCursorTuning(settings, storage) {
  const validated = createTuningDefaults();
  applyTuningOverrides(validated, settings);
  storage.setItem(CONFIG.tuning.storageKey, JSON.stringify(validated));
}

import GUI from 'lil-gui';
import { TUNING_RANGES } from '../config.js';

function addSlider(folder, object, property, range, label, step = 0.01) {
  folder.add(object, property, range[0], range[1], step).name(label);
}

export function createCursorTuningGui(tuning, onChange) {
  const gui = new GUI({ title: 'Cursor tuning' });
  const estimator = gui.addFolder('Estimator');
  estimator.add(
    tuning.cursorFilter,
    'estimator',
    { 'One Euro': 'oneEuro', 'Alpha-beta': 'alphaBeta' }
  ).name('Active estimator');

  const oneEuro = estimator.addFolder('One Euro');
  addSlider(
    oneEuro,
    tuning.cursorFilter,
    'minCutoff',
    TUNING_RANGES.cursorFilter.minCutoff,
    'Minimum cutoff'
  );
  addSlider(
    oneEuro,
    tuning.cursorFilter,
    'beta',
    TUNING_RANGES.cursorFilter.beta,
    'Beta',
    0.001
  );
  addSlider(
    oneEuro,
    tuning.cursorFilter,
    'derivativeCutoff',
    TUNING_RANGES.cursorFilter.derivativeCutoff,
    'Derivative cutoff'
  );

  const alphaBeta = estimator.addFolder('Alpha-beta');
  addSlider(
    alphaBeta,
    tuning.cursorFilter,
    'alphaBetaAlpha',
    TUNING_RANGES.cursorFilter.alphaBetaAlpha,
    'Alpha'
  );
  addSlider(
    alphaBeta,
    tuning.cursorFilter,
    'alphaBetaBeta',
    TUNING_RANGES.cursorFilter.alphaBetaBeta,
    'Beta'
  );

  const outliers = gui.addFolder('Outlier gate');
  addSlider(
    outliers,
    tuning.cursorOutlier,
    'historyFrames',
    TUNING_RANGES.cursorOutlier.historyFrames,
    'History frames',
    1
  );
  addSlider(
    outliers,
    tuning.cursorOutlier,
    'thresholdSigma',
    TUNING_RANGES.cursorOutlier.thresholdSigma,
    'Hampel threshold'
  );
  addSlider(
    outliers,
    tuning.cursorOutlier,
    'minDeviationPx',
    TUNING_RANGES.cursorOutlier.minDeviationPx,
    'Minimum deviation (px)',
    1
  );
  addSlider(
    outliers,
    tuning.cursorOutlier,
    'fastMotionThresholdPxPerSecond',
    TUNING_RANGES.cursorOutlier.fastMotionThresholdPxPerSecond,
    'Fast-motion threshold (px/s)',
    10
  );
  addSlider(
    outliers,
    tuning.cursorOutlier,
    'maxVelocityPxPerSecond',
    TUNING_RANGES.cursorOutlier.maxVelocityPxPerSecond,
    'Maximum speed (px/s)',
    50
  );

  const zone = gui.addFolder('Interaction zone');
  addSlider(
    zone,
    tuning.interactionZone,
    'centerX',
    TUNING_RANGES.interactionZone.centerX,
    'Center X'
  );
  addSlider(
    zone,
    tuning.interactionZone,
    'centerY',
    TUNING_RANGES.interactionZone.centerY,
    'Center Y'
  );
  addSlider(
    zone,
    tuning.interactionZone,
    'width',
    TUNING_RANGES.interactionZone.width,
    'Width'
  );
  addSlider(
    zone,
    tuning.interactionZone,
    'height',
    TUNING_RANGES.interactionZone.height,
    'Height'
  );

  const gain = gui.addFolder('Speed-dependent gain');
  addSlider(
    gain,
    tuning.cursorGain,
    'lowSpeedPxPerSecond',
    TUNING_RANGES.cursorGain.lowSpeedPxPerSecond,
    'Low speed (px/s)',
    10
  );
  addSlider(
    gain,
    tuning.cursorGain,
    'highSpeedPxPerSecond',
    TUNING_RANGES.cursorGain.highSpeedPxPerSecond,
    'High speed (px/s)',
    10
  );
  addSlider(
    gain,
    tuning.cursorGain,
    'lowSpeed',
    TUNING_RANGES.cursorGain.lowSpeed,
    'Low-speed gain'
  );
  addSlider(
    gain,
    tuning.cursorGain,
    'highSpeed',
    TUNING_RANGES.cursorGain.highSpeed,
    'High-speed gain'
  );

  const display = gui.addFolder('Display and prediction');
  addSlider(
    display,
    tuning.display,
    'dampingLambda',
    TUNING_RANGES.display.dampingLambda,
    'Damping'
  );
  display.add(tuning.prediction, 'enabled').name('Prediction enabled');
  addSlider(
    display,
    tuning.prediction,
    'horizonMs',
    TUNING_RANGES.prediction.horizonMs,
    'Prediction horizon (ms)',
    1
  );
  addSlider(
    display,
    tuning.prediction,
    'maxDisplacementPx',
    TUNING_RANGES.prediction.maxDisplacementPx,
    'Prediction cap (px)',
    1
  );

  gui.onChange(onChange);
  return gui;
}

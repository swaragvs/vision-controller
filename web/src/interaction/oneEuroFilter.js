import { CONFIG } from '../config.js';

const alpha = (cutoff, deltaSeconds) => {
  const tau = 1 / (2 * Math.PI * cutoff);
  return 1 / (1 + tau / deltaSeconds);
};

export class OneEuroFilter {
  constructor(parameters = CONFIG.cursorFilter) {
    this.parameters = parameters;
    this.reset();
  }

  filter(value, timestampMs) {
    if (!Number.isFinite(value) || !Number.isFinite(timestampMs)) {
      return this.value;
    }
    if (this.timestampMs === null) {
      this.reset(value, timestampMs);
      return value;
    }

    const deltaSeconds = (timestampMs - this.timestampMs) / 1000;
    if (deltaSeconds <= 0) return this.value;
    const derivative = (value - this.rawValue) / deltaSeconds;
    const derivativeAlpha = alpha(
      this.parameters.derivativeCutoff,
      deltaSeconds
    );
    this.filteredDerivative = derivativeAlpha * derivative
      + (1 - derivativeAlpha) * this.filteredDerivative;
    const cutoff = this.parameters.minCutoff
      + this.parameters.beta * Math.abs(this.filteredDerivative);
    const valueAlpha = alpha(cutoff, deltaSeconds);
    this.filteredValue = valueAlpha * value
      + (1 - valueAlpha) * this.filteredValue;
    this.rawValue = value;
    this.timestampMs = timestampMs;
    return this.filteredValue;
  }

  get velocity() {
    return this.filteredDerivative;
  }

  reset(value = null, timestampMs = null) {
    this.rawValue = value;
    this.filteredValue = value;
    this.filteredDerivative = 0;
    this.timestampMs = timestampMs;
  }
}

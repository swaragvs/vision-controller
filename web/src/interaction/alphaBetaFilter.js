import { CONFIG } from '../config.js';

export class AlphaBetaFilter {
  constructor(parameters = CONFIG.cursorFilter) {
    this.parameters = parameters;
    this.reset();
  }

  filter(value, timestampMs) {
    if (!Number.isFinite(value) || !Number.isFinite(timestampMs)) {
      return this.position;
    }

    if (this.lastTimeMs === null) {
      this.reset(value, timestampMs);
      return value;
    }

    const deltaSeconds = (timestampMs - this.lastTimeMs) / 1000;
    if (deltaSeconds <= 0) return this.position;

    const prediction = this.position + this.velocity * deltaSeconds;
    const innovation = value - prediction;
    this.position = prediction + this.parameters.alphaBetaAlpha * innovation;
    this.velocity += (
      this.parameters.alphaBetaBeta * innovation / deltaSeconds
    );
    this.lastTimeMs = timestampMs;

    return this.position;
  }

  reset(value = null, timestampMs = null) {
    this.position = value;
    this.velocity = 0;
    this.lastTimeMs = timestampMs;
  }
}

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Runs beside the page of Axiboard Remote while its microphone is open
// (src/dictation/microphone.web.ts), and hands the page a tenth of a second of
// it at a time, as 16-bit numbers.

const TENTH = 1600;

class Microphone extends AudioWorkletProcessor {
  constructor() {
    super();
    this.samples = new Int16Array(TENTH);
    this.length = 0;
  }

  process([input]) {
    for (const value of input[0] ?? []) {
      this.samples[this.length] = Math.max(-1, Math.min(1, value)) * 32767;
      this.length += 1;
      if (this.length === TENTH) {
        this.port.postMessage(this.samples.slice());
        this.length = 0;
      }
    }
    return true;
  }
}

registerProcessor('microphone', Microphone);

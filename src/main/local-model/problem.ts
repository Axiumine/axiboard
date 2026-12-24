// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Why the local model did not answer, as a code the voice and Settings have
// words for. The message is for the log: it holds nothing that was said.

/**
 * offline: Ollama does not answer. elsewhere: its address is not this computer.
 * cloud: the model runs on somebody's servers. missing: it was not downloaded.
 * no-tools: it cannot call any. bad-call: it wrote a call nobody can read.
 * too-long, too-slow: past a limit of ours. failed: anything else it says.
 */
export type ProblemCode = 'offline' | 'elsewhere' | 'cloud' | 'missing' | 'no-tools' | 'bad-call' | 'too-long' | 'too-slow' | 'cancelled' | 'failed';

export class ModelProblem extends Error {
  readonly code: ProblemCode;

  constructor(code: ProblemCode, message: string, cause?: unknown) {
    super(message, { cause });
    this.name = 'ModelProblem';
    this.code = code;
  }
}

export const problem = (code: ProblemCode, message: string, cause?: unknown): never => {
  throw new ModelProblem(code, message, cause);
};

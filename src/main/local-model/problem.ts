// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Why the local model did not answer, as a code the voice and Settings have
// words for. The message is for the log: it holds nothing that was said.

/**
 * offline: Ollama does not answer. elsewhere: its address is not this computer.
 * cloud: the model runs on somebody's servers. missing: it was not downloaded.
 * on-disk: Ollama would write what it is asked to the disk.
 * no-tools: it cannot call any. bad-call: it wrote a call nobody can read.
 * too-long, too-slow: past a limit of ours. failed: anything else it says.
 */
export type ProblemCode = 'offline' | 'elsewhere' | 'cloud' | 'on-disk' | 'missing' | 'no-tools' | 'bad-call' | 'too-long' | 'too-slow' | 'cancelled' | 'failed';

/** For the user, who may do something about it. */
const FOR_USER: Readonly<Record<ProblemCode, string>> = {
  offline: 'Ollama does not answer. Open it, or install it from ollama.com.',
  elsewhere: 'The address of Ollama is not on this computer, so nothing was sent to it.',
  cloud: 'This model runs on a server, and the voice only uses models of this computer. Choose another one in Settings › Voice.',
  'on-disk': 'With this model, Ollama could keep what you say on the disk. Choose another one in Settings › Voice.',
  missing: 'The model is not on this computer. Download it in Settings › Voice.',
  'no-tools': 'This model cannot use tools. Choose another one in Settings › Voice.',
  'bad-call': 'I did not understand.',
  'too-long': 'The model went on for too long, and was stopped.',
  'too-slow': 'The model took too long, and was stopped.',
  cancelled: 'Cancelled.',
  failed: 'The model could not answer.',
};

export class ModelProblem extends Error {
  readonly code: ProblemCode;

  /** In a sentence that can be shown. */
  get forUser(): string {
    return FOR_USER[this.code];
  }

  constructor(code: ProblemCode, message: string, cause?: unknown) {
    super(message, { cause });
    this.name = 'ModelProblem';
    this.code = code;
  }
}

export const problem = (code: ProblemCode, message: string, cause?: unknown): never => {
  throw new ModelProblem(code, message, cause);
};

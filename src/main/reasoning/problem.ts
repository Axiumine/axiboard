// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Why there is no plan, in a sentence for the user.

export class ReasoningProblem extends Error {
  constructor(forUser: string, cause?: unknown) {
    super(forUser, { cause });
    this.name = 'ReasoningProblem';
  }
}

export const stopHere = (forUser: string): never => {
  throw new ReasoningProblem(forUser);
};

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the merge queue, the factory, the starts of sessions and Later ask of the reviews and the roles of a project,
// without knowing who answers: app/agent-quality-wiring.ts connects it. Before that, and in the tests of the others,
// nothing is asked of anybody.

export interface LandingAsked {
  projectId: string;
  /** The folder of the repository or worktree the commit is in. */
  folder: string;
  commit: string;
  /** The branch it lands on, when it is known. */
  target?: string | undefined;
}

export interface QualityHooks {
  /** Why the commit must not land yet, in words; null when it may. */
  landingRefusal(asked: LandingAsked): Promise<string | null>;
  /** The agent with a role in a project, when it can start a session. */
  projectAgent(projectId: string, role: string): { id: string; cli: string } | null;
  /** What a factory reviewer is told of the agent bound to its role; '' with none. */
  factoryText(projectId: string, role: string): string;
  /** A session was started with a condition to meet. */
  goalSet(sessionId: string, doneWhen: string): void;
  /** What is said of a session with a goal; null for one without. */
  goalReport(sessionId: string): Promise<object | null>;
  /** A session set aside came back. */
  backFromLater(sessionId: string, note: string): void;
}

const NOBODY: QualityHooks = {
  landingRefusal: () => Promise.resolve(null),
  projectAgent: () => null,
  factoryText: () => '',
  goalSet: () => {},
  goalReport: () => Promise.resolve(null),
  backFromLater: () => {},
};

export const qualityHooks: QualityHooks = { ...NOBODY };

export function connectQuality(hooks: QualityHooks): void {
  Object.assign(qualityHooks, hooks);
}

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// answers.ts — what the computer answers about a board: to its windows, and to the devices that are paired with it.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { Author, BoardElement, BoardInfo } from './types';

interface BoardAnswer {
  board: BoardInfo;
  elements: BoardElement[];
}
/** What came after a revision: what there is now of each element that changed, and the ids of those that are gone. */
interface BoardDelta extends BoardAnswer {
  gone: string[];
}
/**
 * `stale`: what somebody else changed meanwhile, and was left as it is. `changeId`: what a batch of an agent is taken back
 * with. `filesLeft`: the files that were not put back when it was, as they have changed since.
 */
type ChangeAnswer = { ok: true; rev: number; changed: string[]; elements?: BoardElement[]; gone: string[]; stale: string[]; changeId?: string; filesLeft?: string[] } | { ok: false; error: string; stale?: string[] };

interface DeletedElement {
  element: BoardElement;
  deletedAt: string;
}
/** A batch of an agent, as the list of what agents changed shows it. */
interface AgentChange {
  id: string;
  by: Author;
  at: string;
  summary: string;
  ids: string[];
  /** The files it wrote over. */
  files: string[];
  isReverted: boolean;
}
/** The event `workboard-changed`. With no board, the list of them changed. */
interface WorkboardChanged {
  projectId: string;
  boardId: string | null;
  rev: number;
}

export type { AgentChange, BoardAnswer, BoardDelta, ChangeAnswer, DeletedElement, WorkboardChanged };

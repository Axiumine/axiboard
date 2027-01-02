// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// host.ts — the only way the views of a board reach what is outside them. The computer gives one (desktop-host.ts); the
// page of a paired device gives its own, and shows the same views.
import type { AgentChange, BoardAnswer, BoardDelta, ChangeAnswer, DeletedElement, WorkboardChanged } from '../../../../shared/src/workboard/answers';
import type { BoardOp } from '../../../../shared/src/workboard/ops';
import type { BoardInfo, Paper } from '../../../../shared/src/workboard/types';
import type { WidgetAnswer, WidgetRequest } from '../../../../shared/src/workboard/widgets/requests';

export type Failed = { error: string };
export type ManageRequest = { do: 'create'; name?: string } | { do: 'update'; boardId: string; name?: string; paper?: Paper } | { do: 'duplicate' | 'remove' | 'restore'; boardId: string } | { do: 'removed' };
export type ManageAnswer = { boards: BoardInfo[]; board?: BoardInfo; removed?: { id: string; name: string; deletedAt: string }[] } | Failed;

/** Something of the project that is opened from a board: a file, by its path from a folder of the project. */
export interface OpenTarget {
  path: string;
  root?: string;
}

export interface WorkboardHost {
  boards(projectId: string): Promise<{ boards: BoardInfo[] } | Failed>;
  manage(projectId: string, request: ManageRequest): Promise<ManageAnswer>;
  read(projectId: string, boardId: string, since?: number): Promise<BoardAnswer | BoardDelta | Failed>;
  change(projectId: string, boardId: string, ops: readonly BoardOp[]): Promise<ChangeAnswer>;
  history(projectId: string, boardId: string): Promise<{ deleted: DeletedElement[]; changes: AgentChange[] } | Failed>;
  revert(projectId: string, changeId: string): Promise<ChangeAnswer>;
  widget(projectId: string, request: WidgetRequest): Promise<WidgetAnswer>;
  addAsset(projectId: string, name: string, bytes: Uint8Array): Promise<{ path: string } | Failed>;
  readAsset(projectId: string, path: string): Promise<{ mimeType: string; base64: string } | Failed>;
  /** Told of every change of a board, by anyone; the answer stops it. */
  subscribe(listener: (change: WorkboardChanged) => void): () => void;
  open(projectId: string, target: OpenTarget): void;
  /** Puts words on the clipboard, for a command of a menu; the keys use the clipboard events of the page. */
  copyText(text: string): void;
  /** Gives the user a file to keep. */
  saveFile(name: string, content: Blob): void;
  /** Whether a press is a shortcut of the app, which the board leaves alone. */
  isAppShortcut(event: KeyboardEvent): boolean;
}

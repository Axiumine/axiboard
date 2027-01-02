// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Workboard tab of a project reads and asks (src/main/workboard/ipc.ts).
import type { AgentChange, BoardAnswer, BoardDelta, ChangeAnswer, DeletedElement, WorkboardChanged } from '../../../shared/src/workboard/answers';
import type { BoardOp } from '../../../shared/src/workboard/ops';
import type { BoardInfo, Paper } from '../../../shared/src/workboard/types';
import type { WidgetAnswer, WidgetRequest } from '../../../shared/src/workboard/widgets/requests';
import type { WorkboardTablesApi } from './workboard-tables-api';

interface Failed {
  error: string;
}

export type WorkboardsRequest = { do: 'create'; name?: string } | { do: 'update'; boardId: string; name?: string; paper?: Paper } | { do: 'duplicate' | 'remove' | 'restore'; boardId: string } | { do: 'removed' };
export type WorkboardsAnswer = { boards: BoardInfo[]; board?: BoardInfo; removed?: { id: string; name: string; deletedAt: string }[] } | Failed;

export interface WorkboardApi extends WorkboardTablesApi {
  getWorkboards(projectId: string): Promise<{ boards: BoardInfo[] } | Failed>;
  manageWorkboards(projectId: string, request: WorkboardsRequest): Promise<WorkboardsAnswer>;
  /** With `since`, what changed after that revision, the elements that are gone among it. */
  getWorkboard(projectId: string, boardId: string, since?: number): Promise<BoardAnswer | BoardDelta | Failed>;
  changeWorkboard(projectId: string, boardId: string, ops: readonly BoardOp[]): Promise<ChangeAnswer>;
  getWorkboardHistory(projectId: string, boardId: string): Promise<{ deleted: DeletedElement[]; changes: AgentChange[] } | Failed>;
  revertWorkboardChange(projectId: string, changeId: string): Promise<ChangeAnswer>;
  workboardWidget(projectId: string, request: WidgetRequest): Promise<WidgetAnswer>;
  /** Keeps a picture in the project's folder; its path from there. */
  addWorkboardAsset(projectId: string, name: string, bytes: Uint8Array): Promise<{ path: string } | Failed>;
  readWorkboardAsset(projectId: string, path: string): Promise<{ mimeType: string; base64: string } | Failed>;
  onWorkboardChanged(callback: (change: WorkboardChanged) => void): () => void;
}

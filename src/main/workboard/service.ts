// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What can be asked of the Workboard of a project, the same for its tab, a paired device and an agent: who asks says who it
// is, and the rest is here. The boards are in store.ts, the files in files.ts, and each widget does its own (widgets/).
import type { WorkboardsAnswer, WorkboardsRequest } from '../../common/ipc/workboard-api';
import type { ChangeAnswer } from '../../../shared/src/workboard/answers';
import { LIMITS } from '../../../shared/src/workboard/limits';
import type { BoardOp } from '../../../shared/src/workboard/ops';
import type { Author, BoardInfo } from '../../../shared/src/workboard/types';
import { isWidgetId } from '../../../shared/src/workboard/widgets/registry';
import type { WidgetAnswer, WidgetRequest } from '../../../shared/src/workboard/widgets/requests';
import type { FolderFiles } from '../quick-open';
import { createFile, readFile } from './files';
import { workboard } from './current';
import { WorkboardError } from './error';
import { putFilesBack } from './file-changes';
import { TABLE_CHANGE } from './tables/history';
import { USER, type WorkboardStore } from './store';
import type { WidgetPart, WidgetPlace } from './widgets/part';
import { WIDGET_PARTS } from './widgets/registry';

export interface WorkboardDeps {
  store: WorkboardStore;
  projects: {
    getProject(id: string): { id: string; root: string } | null | undefined;
    listProjects(): { id: string; name: string }[];
    listProjectFolders(projectId: string): { path: string }[];
  };
  listFiles: (folders: string[]) => Promise<FolderFiles[]>;
}

const PICTURES: Readonly<Record<string, string>> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.avif': 'image/avif' };
const extOf = (name: string): string => /\.[a-z0-9]+$/i.exec(name)?.[0].toLowerCase() ?? '';
const fail = (message: string): never => {
  throw new WorkboardError(message);
};

/** A change of a table, which the list of what agents changed takes back by the same way as one of a board. */
function revertTable(projectId: string, changeId: string, options: { asAuthor?: boolean } | undefined): ChangeAnswer {
  const answer = (workboard.tables ?? fail('Axiboard cannot reach the Workboard now.')).revert(projectId, changeId, options);
  return answer.ok ? { ok: true, rev: answer.rev, changed: [], gone: [], stale: answer.stale } : { ok: false, error: answer.error };
}

export class WorkboardService {
  readonly store: WorkboardStore;
  readonly #deps: WorkboardDeps;

  constructor(deps: WorkboardDeps) {
    this.store = deps.store;
    this.#deps = deps;
  }

  manage(projectId: string, request: WorkboardsRequest): WorkboardsAnswer {
    const board = this.#managed(projectId, request);
    const removed = request.do === 'removed' ? this.store.removedBoards(projectId) : undefined;
    return { boards: this.store.boards(projectId), ...(board && { board }), ...(removed && { removed }) };
  }

  /** What the user changed. What others touched meanwhile is left as it is, and named. */
  change(projectId: string, boardId: string, ops: readonly BoardOp[], by: Author = USER): ChangeAnswer {
    return this.store.change({ projectId, boardId, ops, by, stale: 'skip' });
  }

  /** Takes back what an agent changed, its files too, but for what was changed again since. */
  revert(projectId: string, changeId: string, options?: { asAuthor?: boolean }): ChangeAnswer {
    if (changeId.startsWith(TABLE_CHANGE)) return revertTable(projectId, changeId, options);
    const { answer, files } = this.store.revert(projectId, changeId, options);
    if (!answer.ok) return answer;
    workboard.log?.reverted(changeId);
    const filesLeft = putFilesBack(this.placeOf(projectId, USER), files);
    return { ...answer, ...(filesLeft.length > 0 && { filesLeft }) };
  }

  async widget(projectId: string, request: WidgetRequest, by: Author = USER): Promise<WidgetAnswer> {
    const { widget } = request;
    const part = isWidgetId(widget) ? WIDGET_PARTS[widget] : fail(`There is no widget ${widget}.`);
    return part ? this.#ask(part, this.placeOf(projectId, by), request) : { ok: false, error: `${widget} has nothing to read.` };
  }

  placeOf(projectId: string, by: Author): WidgetPlace {
    const project = this.#deps.projects.getProject(projectId) ?? fail('There is no such project.');
    const folders = this.#deps.projects.listProjectFolders(projectId).map(({ path }) => path);
    return { project: { id: project.id, root: project.root }, folders, by, listFiles: this.#deps.listFiles };
  }

  /** The id of the project an agent named, by id or by name; null when there is none. */
  projectNamed(given: string): string | null {
    const rows = this.#deps.projects.listProjects();
    return (rows.find(({ id }) => id === given) ?? rows.find(({ name }) => name.toLowerCase() === given.toLowerCase()))?.id ?? null;
  }

  /** Keeps a picture in the project's folder, and gives its path from there. */
  addAsset(projectId: string, name: string, bytes: Uint8Array): { path: string } {
    const ext = extOf(name);
    if (!Object.hasOwn(PICTURES, ext)) return fail(`A board shows pictures of these kinds: ${Object.keys(PICTURES).join(', ')}.`);
    if (bytes.byteLength > LIMITS.imageBytes) return fail('This picture is too large: at most 20 MB.');
    const { project } = this.placeOf(projectId, USER);
    return { path: createFile(project.root, { folder: 'assets', name: name.slice(0, -ext.length), ext, bytes: Buffer.from(bytes) }) };
  }

  readAsset(projectId: string, path: string): { mimeType: string; base64: string } {
    const mimeType = PICTURES[extOf(path)] ?? fail('This is not a picture.');
    const { project } = this.placeOf(projectId, USER);
    return { mimeType, base64: readFile(project.root, path, LIMITS.imageBytes).bytes.toString('base64') };
  }

  async #ask(part: WidgetPart, place: WidgetPlace, request: WidgetRequest): Promise<WidgetAnswer> {
    switch (request.do) {
      case 'read':
        return { ok: true, value: part.read?.(place, request.data) };
      case 'act':
        return { ok: true, value: part.act?.(place, request.data, request.action) };
      case 'list':
        return { ok: true, choices: (await part.list?.(place, request.query)) ?? [] };
      case 'make':
        return { ok: true, data: (part.make ?? fail('This widget is not made from here.'))(place, request.fields).data };
    }
  }

  #managed(projectId: string, request: WorkboardsRequest): BoardInfo | undefined {
    switch (request.do) {
      case 'create':
        return this.store.create(projectId, request.name);
      case 'update':
        return this.store.update(projectId, request.boardId, request);
      case 'duplicate':
        return this.#duplicate(projectId, request.boardId);
      case 'restore':
        return this.store.restore(projectId, request.boardId);
      case 'remove':
        this.store.remove(projectId, request.boardId);
        return undefined;
      case 'removed':
        return undefined;
    }
  }

  /** A board like another one. The ids are of a board, so they can be the same. */
  #duplicate(projectId: string, boardId: string): BoardInfo {
    const { board, elements } = this.store.read(projectId, boardId);
    const made = this.store.create(projectId, `${board.name} copy`);
    this.store.update(projectId, made.id, { paper: board.paper });
    for (let from = 0; from < elements.length; from += LIMITS.ops) {
      const ops = elements.slice(from, from + LIMITS.ops).map((element): BoardOp => ({ op: 'put', element }));
      const answer = this.change(projectId, made.id, ops);
      if (!answer.ok) fail(answer.error);
    }
    return this.store.existing(projectId).find(({ id }) => id === made.id) ?? made;
  }
}

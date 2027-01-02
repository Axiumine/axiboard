// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// update_workboard: the ops become one batch of changes to a board, all or none. Taking much away waits for the user's yes.
import { LIMITS } from '../../../shared/src/workboard/limits';
import type { BoardOp, Kept } from '../../../shared/src/workboard/ops';
import type { Author, BoardInfo } from '../../../shared/src/workboard/types';
import { quoted, visible } from '../manage/confirm-text';
import type { Outcome } from '../manage/confirmations';
import { workboard } from './current';
import { boardAmong, mayWrite, type Where } from './tools-access';
import { fail, only, type Args } from './tools-args';
import { Draft } from './tools-draft';
import { translate } from './tools-ops';
import { summaryOf } from './tools-summary';

/** The time in which what a session takes away adds up. */
const DELETE_WINDOW_MS = 10 * 60 * 1000;

const NOT_DONE: Record<Exclude<Outcome, 'yes'>, string> = {
  no: 'The user said no, so nothing was done.',
  timeout: 'The user did not answer in time, so nothing was done.',
  cancelled: 'The call was cancelled, so nothing was done.',
  closed: 'The question was closed without an answer, so nothing was done.',
};

interface Call extends Where {
  board: BoardInfo;
  by: Author;
  ops: readonly unknown[];
}

function keptOf({ service, projectId, board }: Call): Kept[] {
  const live = service.store.read(projectId, board.id).elements.map((element): Kept => ({ element, isDeleted: false }));
  const gone = service.store.deleted(projectId, board.id).map(({ element }): Kept => ({ element, isDeleted: true }));
  return [...live, ...gone];
}

/** The board with the ops read on it. Nothing is kept yet, but for the files the ops made. */
function drafted(call: Call): Draft {
  const { service, projectId, by } = call;
  const draft = new Draft(keptOf(call), { by, newId: () => `e${crypto.randomUUID().slice(0, 8)}`, place: service.placeOf(projectId, by) });
  translate(draft, call.ops);
  return draft;
}

const deletedIds = (ops: readonly BoardOp[]): string[] => ops.flatMap((op) => (op.op === 'delete' ? [op.id] : []));

/** Whether what others made would all be gone: a board of theirs, not a thing or two. */
function isWholeBoard(call: Call, draft: Draft, gone: readonly string[]): boolean {
  if (draft.live().some((element) => draft.before(element.id))) return false;
  const others = gone.filter((id) => draft.before(id)?.element.by.session !== call.callerId);
  return others.length > 1;
}

/** What the user is asked before the call goes on; null when it needs no yes. */
function question(call: Call, draft: Draft): { title: string; what: string } | null {
  const gone = deletedIds(draft.net());
  if (gone.length === 0) return null;
  const { service, board, callerId } = call;
  const earlier = service.store.deletedBy(board.id, callerId, new Date(Date.now() - DELETE_WINDOW_MS));
  const isWhole = isWholeBoard(call, draft, gone);
  if (!isWhole && earlier + gone.length <= LIMITS.freeDeletes) return null;
  const title = isWhole ? 'Clear a whole Workboard board?' : `Delete ${gone.length} elements from the Workboard?`;
  const also = earlier > 0 ? `, after ${earlier} in the last ten minutes` : '';
  return { title, what: `${gone.length} elements${also}. They can be had back for 30 days.` };
}

async function ask(call: Call, { title, what }: { title: string; what: string }, signal?: AbortSignal): Promise<void> {
  const { host, callerId, board } = call;
  const asked = host.confirmations().request(
    {
      sessionId: callerId,
      from: quoted(call.by.name),
      tool: 'update_workboard',
      title,
      details: [
        { label: 'Board', value: visible(board.name) },
        { label: 'What goes', value: what },
      ],
    },
    signal ? { signal } : {},
  );
  const outcome = await (asked?.answer ?? fail('A question of yours already waits for the user: call again once it is answered.'));
  if (outcome !== 'yes') fail(NOT_DONE[outcome]);
}

/** Puts the change among those the session made, where the user sees them and undoes them too. */
function logged({ callerId, projectId }: Call, changeId: string, summary: string): void {
  workboard.log?.record({ sessionId: callerId, projectId, tool: 'update_workboard', op: 'change_workboard', targetType: 'workboard', targetId: changeId, targetProjectId: projectId, before: {}, after: { done: summary } });
}

function kept(call: Call, draft: Draft) {
  const { service, projectId, board, by } = call;
  const ops = draft.net();
  if (ops.length > LIMITS.ops) fail(`This call changes ${ops.length} elements, more than ${LIMITS.ops} at once: split it.`);
  const summary = summaryOf(ops, (id) => draft.before(id), draft.rewritten.length);
  const answer = service.store.change({ projectId, boardId: board.id, ops, by, stale: 'refuse', summary, files: draft.rewritten });
  if (!answer.ok) return fail(answer.error);
  if (answer.changeId !== undefined) logged(call, answer.changeId, summary);
  return {
    board: board.name,
    ...(summary && { done: summary }),
    ...(draft.refs.size > 0 && { refs: Object.fromEntries(draft.refs) }),
    ...(draft.added.length > 0 && { added: draft.added }),
    ...(draft.notes.length > 0 && { notes: draft.notes }),
  };
}

function applied(call: Call, draft: Draft) {
  try {
    return kept(call, draft);
  } catch (error) {
    draft.undo();
    throw error;
  }
}

function opsOf(value: unknown): unknown[] {
  return Array.isArray(value) && value.length > 0 && value.length <= LIMITS.ops ? (value as unknown[]) : fail(`"ops" must be a list of 1 to ${LIMITS.ops} ops.`);
}

export async function updateBoard(where: Where, args: Args, signal?: AbortSignal) {
  only(args, ['board', 'ops'], 'update_workboard, which changes your own project only,');
  mayWrite(where);
  const ops = opsOf(args['ops']);
  const { service, host, projectId, callerId } = where;
  // Asked for the first time, a project gets its first board here.
  const board = boardAmong(service.store.boards(projectId), args['board']) ?? fail('This project has no board.');
  const call: Call = { ...where, board, ops, by: { session: callerId, name: host.nameOf(callerId) } };
  const draft = drafted(call);
  const needs = question(call, draft);
  if (!needs) return applied(call, draft);
  // The files go while the user reads, and the ops are read again on the board as it is then.
  draft.undo();
  await ask(call, needs, signal);
  return applied(call, drafted(call));
}

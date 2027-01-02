// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The ops of update_workboard, each read on the draft in turn. One that cannot be done stops the call, and says which it is
// and what to write instead.
import { removalOps } from '../../../shared/src/workboard/removal';
import { BOARD_EXT } from '../../../shared/src/workboard/paths';
import { isWidgetId, WIDGET_IDS } from '../../../shared/src/workboard/widgets/registry';
import { addDrawing, connect, DRAWINGS } from './tools-add';
import { fail, idList, only, record, word, type Args } from './tools-args';
import { arrange, group, reorder } from './tools-arrange';
import { bare, type Draft } from './tools-draft';
import { patchOp } from './tools-patch';
import { contentsOf, rewire } from './tools-place';
import { addWidget, fromOrigin, made } from './tools-widget';
import { WorkboardError } from './error';

const HINTS: Readonly<Record<string, string>> = {
  connector: 'Lines are {connect:[fromId,toId]}.',
  line: 'Lines are {connect:[fromId,toId]}.',
  arrow: 'Lines are {connect:[fromId,toId]}.',
  note: 'A note is {add:"sticky"}.',
  rect: 'A box is {add:"shape", shape:"rect"}.',
  group: 'A group is {group:[ids]}.',
};

const kinds = (): string => `Drawing kinds: ${Object.keys(DRAWINGS).join(', ')}. Widgets: ${WIDGET_IDS.join(', ')}.`;

function add(draft: Draft, op: Args): void {
  const kind = word(op['add'], '"add", the kind to make,');
  const drawing = Object.hasOwn(DRAWINGS, kind) ? DRAWINGS[kind] : undefined;
  if (drawing) addDrawing(draft, drawing, op);
  else if (isWidgetId(kind)) addWidget(draft, kind, op);
  else fail(`There is no kind "${kind}". ${HINTS[kind] ?? kinds()}`);
}

function remove(draft: Draft, op: Args): void {
  only(op, ['delete'], 'delete');
  const ids = idList(op['delete'], '"delete"').map((id) => draft.idOf(id));
  draft.run(removalOps(draft.live(), ids));
}

function restore(draft: Draft, op: Args): void {
  only(op, ['restore'], 'restore');
  for (const id of idList(op['restore'], '"restore"').map((given) => draft.idOf(given))) {
    const { element, isDeleted } = draft.kept(id);
    if (!isDeleted) fail(`"${id}" is not deleted.`);
    draft.run([{ op: 'restore', id }]);
    // A group comes back with what was in it.
    if (element.kind === 'group') draft.run(draft.deletedIn(id).map((member) => ({ op: 'restore', id: member })));
  }
}

/** A frame and what is in it, as a layout file; nothing on the board changes. */
function save(draft: Draft, op: Args): void {
  only(op, ['save', 'name'], 'save');
  const frame = draft.element(op['save']);
  if (frame.kind !== 'frame') fail(`"save" takes the id of a frame; "${frame.id}" is a ${frame.kind}.`);
  const name = word(op['name'], 'save needs "name", which').replace(BOARD_EXT, '');
  const elements = fromOrigin([frame, ...contentsOf(draft, frame.id)].map(bare));
  made(draft, 'layout', { name, elements });
}

const OPS: Readonly<Record<string, (draft: Draft, op: Args) => void>> = { add, connect, patch: patchOp, delete: remove, restore, arrange, group, z: reorder, save };

function one(draft: Draft, value: unknown): void {
  const op = record(value, 'each op');
  const [name, other] = Object.keys(OPS).filter((key) => op[key] !== undefined && op[key] !== null);
  if (!name || other) fail(`an op has exactly one of: ${Object.keys(OPS).join(', ')}.`);
  else OPS[name]?.(draft, op);
}

/** Reads the ops on the draft. The files they made are taken away again when one is refused. */
export function translate(draft: Draft, ops: readonly unknown[]): void {
  let at = 0;
  try {
    for (; at < ops.length; at++) one(draft, ops[at]);
    rewire(draft);
  } catch (error) {
    draft.undo();
    if (!(error instanceof WorkboardError)) throw error;
    const shown = JSON.stringify(ops[at] ?? null).slice(0, 120);
    throw new WorkboardError(`ops[${at}] ${shown}: ${error.message} Nothing was applied: correct it and send the whole call again.`);
  }
}

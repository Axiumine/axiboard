// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's Overview for a paired phone: reading its layout, saving it (null for the common one) and going back to the
// common one. The Overview's own handlers answer (overview/ipc.ts), which check the project and the layout; this file
// checks the shape of each parameter first. Phones hear 'overview-layout-changed' with the project's id, or null for
// the common layout, and read it again.
//
// They read a source of its widgets too, by its name: one this computer does not know is answered, not refused, so a
// newer phone can say what to do. They hear 'overview-source-changed' with the project's id, or null for every project,
// and the names of the sources to read again.
//
// They say when a project is on their screen, as the windows do: the last visit is one for every device. So is the remote
// chosen for a repository: a phone chooses one for the computer too, and hears when another is chosen.
import type { UnreadItem, WaitingItem } from '../../shared/src/overview/sources-sessions';
import { COLUMNS, MAX_ITEMS, MAX_ROWS } from '../../shared/src/overview/layout';
import { fieldsOf, isList } from '../common/unknown-values';
import { getHandler } from './ipc-registry';
import { MAX_SOURCE_NAME } from './overview/ipc';
import { agentWordsStayHere } from './remote-agent-words';
import { allow, allowEvent } from './remote-api';
import { arrayOf, fields, isBool, isInt, isPath, isString, oneOf, optional, type Check } from './remote-checks';

const isId = isString(200);
const isProjectOrCommon: Check = v => v === null || isId(v);
const isPlaced = fields({
  id: isId, x: isInt(0, COLUMNS - 1), y: isInt(0, MAX_ROWS), w: isInt(1, COLUMNS), h: isInt(1, MAX_ROWS),
}, ['id', 'x', 'y', 'w', 'h']);
const isLayout = fields({ version: oneOf(1), items: arrayOf(isPlaced, MAX_ITEMS) }, ['version', 'items']);

allow('get-overview-layout', [isId]);
allow('save-overview-layout', [isProjectOrCommon, isLayout, isInt(0, Number.MAX_SAFE_INTEGER)]);
allow('reset-overview-layout', [isId]);
allowEvent('overview-layout-changed');

const NOT_RUNNING = { state: 'error', message: 'The Overview is not running on this computer.' };

/** By source, what it answers without the words of the agents: those of their questions, and of their last messages. */
const WITHOUT_WORDS: Readonly<Record<string, (value: unknown) => unknown>> = {
  waiting: value => {
    const { items } = fieldsOf(value);
    return isList(items) ? { ...fieldsOf(value), items: (items as WaitingItem[]).map(item => (item.kind === 'question' ? { ...item, text: null } : item)) } : value;
  },
  marks: value => {
    const { unread } = fieldsOf(value);
    return isList(unread) ? { ...fieldsOf(value), unread: (unread as UnreadItem[]).map(item => ({ ...item, said: null })) } : value;
  },
};

/** The window's answer; the agents' words stay here where the user keeps them off the phones, the last value's too. */
async function readSource(_client: unknown, projectId: string, source: string, opts: unknown): Promise<unknown> {
  const answer = await getHandler('read-overview-source')?.fn(null, projectId, source, opts) ?? NOT_RUNNING;
  const withoutWords = Object.hasOwn(WITHOUT_WORDS, source) ? WITHOUT_WORDS[source] : undefined;
  if (!withoutWords || !await agentWordsStayHere()) return answer;
  const { value, last, ...rest } = fieldsOf(answer);
  return { ...rest, ...(value ? { value: withoutWords(value) } : {}), ...(last ? { last: { ...fieldsOf(last), value: withoutWords(fieldsOf(last)['value']) } } : {}) };
}

allow('read-overview-source', [isId, isString(MAX_SOURCE_NAME), optional(fields({ force: optional(isBool) }))], { run: readSource });
allowEvent('overview-source-changed');
allow('see-project', [isId, isBool]);
allow('set-chosen-remote', [fields({ projectId: isId, service: oneOf('github', 'gitlab'), path: isPath, remote: isString(200) }, ['projectId', 'service', 'path', 'remote']), optional(isBool)]);
allowEvent('chosen-remote-changed');

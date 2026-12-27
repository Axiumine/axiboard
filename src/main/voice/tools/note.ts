// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// add_note: one more line at the end of the notes pad of a project, the user's
// own. Never a change to what is there, and never through a link, which could
// lead to any file of theirs.

import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import { asOneLine } from '../../../common/one-line';
import { fieldsOf } from '../../../common/unknown-values';
import { quoted, visible } from '../../manage/confirm-text';
import { NOTE_FILE } from '../../project-note';
import { refuse } from '../../session-control-messages';
import { CHANGES, schema, text, type Tool } from '../../tool-schema';
import { OwnWords } from '../answers';
import type { VoiceTool } from './kit';
import type { Named } from './named';
import { projectArgument } from './reads';
import type { NoteDone } from './record';

export interface NoteDeps {
  named: Named;
  rootOf: (projectId: string) => string;
  record: NoteDone;
}

const TOOL: Tool = {
  name: 'add_note',
  description: 'Add a line at the end of the notes pad of a project: for "note that", "write in the notes". For something to do, use update_plan with add_todo.',
  inputSchema: schema({ text: text("The note, in the user's words.", { minLength: 1, maxLength: 2000 }), project: projectArgument() }, ['text']),
  annotations: CHANGES,
};

const NOT_A_FILE = 'The notes pad of this project is not a file of its own: nothing was written.';
const NEW_LINE = 10;

async function isLink(file: string): Promise<boolean> {
  try {
    return !(await fs.lstat(file)).isFile();
  } catch (err) {
    if (fieldsOf(err).code === 'ENOENT') return false;
    throw err;
  }
}

/** A line of its own, whatever the last one ends with. */
async function appendLine(file: string, line: string): Promise<void> {
  if (await isLink(file)) refuse(NOT_A_FILE);
  const handle = await fs.open(file, constants.O_RDWR | constants.O_CREAT | constants.O_APPEND, 0o644);
  try {
    const { size } = await handle.stat();
    const { buffer } = await handle.read(Buffer.alloc(1, NEW_LINE), 0, 1, Math.max(0, size - 1));
    await handle.appendFile(`${buffer[0] === NEW_LINE ? '' : '\n'}${line}\n`, 'utf8');
  } finally {
    await handle.close();
  }
}

/** The words by which a user asks for it. */
const SAID = ['nota', 'note', 'annot', 'appunt', 'segna', 'scriv', 'ricord', 'jot', 'writ', 'remember'];

export function noteTool({ named, rootOf, record }: NoteDeps): VoiceTool {
  return {
    tool: TOOL,
    prepare: async (args: { text: string; project?: string }, conversation) => {
      const { id, name, isElsewhere } = await named.project({ given: args.project, conversation, withChosen: (project) => ({ ...args, project }) });
      const note = asOneLine(args.text);
      if (!note) refuse('There is nothing to write.');
      const isAskedFor = !isElsewhere && conversation.isAskedFor({ action: SAID, to: args.project, text: note });
      const asking = {
        title: 'Add a note',
        projectId: id,
        details: [
          { label: 'Project', value: quoted(name) },
          { label: 'Note', value: visible(note) },
        ],
      };
      return {
        action: 'add_note',
        shown: { action: 'Add a note to', name },
        isAskedFor,
        asking,
        act: async () => {
          await appendLine(path.join(rootOf(id), NOTE_FILE), `- ${note}`);
          record({ op: 'add_note', project: id });
          return { answer: OwnWords.of({ note: 'added' }), outcome: `At the end of its notes: "${note}"` };
        },
      };
    },
  };
}

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the review of a project's agent setup says in both apps.

import type { DeviceAgentSetupFile } from './remote/dto-agent-setup';

/** What stands for something that was left out of a line. */
const LEFT_OUT = /••••|…|\(hidden\)|\(runs a command\)|unfinished statement|too large to compare/;

const leavesOut = (files: readonly { lines: readonly { text: string }[] }[]): boolean => files.some((file) => file.lines.some((line) => LEFT_OUT.test(line.text)));

// nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_secret -- what the user is told, not a secret
const SECRET_NOTE = 'Secret values are hidden. Open the file on the computer to read it.';
const LEFT_OUT_NOTE = 'Some of this is hidden or left out, and it can hold code. Read the files before you mark them as reviewed.';
const NOTHING_CHANGED = 'Nothing has changed since you last reviewed it.';
/** When the setup changed between the reading and the yes. */
const CHANGED_AGAIN = { title: 'It changed again', text: 'Check the new list.' };

/** What is said of a file above its lines. */
function setupFileNotes({ readOnComputer, reordered }: Pick<DeviceAgentSetupFile, 'readOnComputer' | 'reordered'>): string[] {
  return [readOnComputer ? 'Its text is not sent here: read it on the computer.' : '', reordered ? 'Lines were reordered' : ''].filter(Boolean);
}

/** A line of a change: its sign, its number in the file and its text. */
function setupLineText({ sign, line, text }: DeviceAgentSetupFile['lines'][number]): string {
  const said = sign === '~' ? `${text} (value changed)` : text;
  return `${sign} ${line ?? ''}  ${said}`;
}

/** What is asked before a setup is marked as reviewed. */
function reviewQuestion(files: readonly Pick<DeviceAgentSetupFile, 'path' | 'readOnComputer'>[]): { title: string; text: string; yes: string } {
  const unseen = files.filter((file) => file.readOnComputer).map((file) => file.path);
  const text = unseen.length ? `You have not read ${unseen.join(', ')} here: it is read on the computer.` : 'Later warnings tell only what changes after this.';
  return { title: 'Mark as reviewed?', text, yes: 'Mark as reviewed' };
}

export { CHANGED_AGAIN, LEFT_OUT_NOTE, NOTHING_CHANGED, SECRET_NOTE, leavesOut, reviewQuestion, setupFileNotes, setupLineText };

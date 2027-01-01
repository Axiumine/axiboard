// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the editor does about its code: going to a symbol, renaming it, formatting, going through the problems
// (code-actions.ts names them for the editor's menu and keys).
import type { LanguageName } from '@axiboard/shared/code-languages';
import type { IndentationSetting } from '@axiboard/shared/editor-text';
import { lineStartsOf, offsetAt, positionAt } from '@axiboard/shared/text-edits';
import type { TextareaRenderable } from '@opentui/core';
import type { RefObject } from 'react';
import type { Link } from '../../link/link';
import type { Dialogs, Navigation, ViewTarget } from '../../ui/contract';
import { messageOf } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';
import { formatText } from './code-format';
import { goToDefinition, goToRelated, type Going } from './code-navigate';
import type { Asked, Place, Relation } from './code-places';
import { LETTERS, stepProblem, type Problem } from './code-problems';
import { renameSymbol } from './code-rename';
import type { LanguageServer } from './code-server';
import { applyDoc, cursorAt, docOf, withBox } from './editor-doc';
import { placeOf } from './preview/open-link';

interface CommandsOn {
  readonly link: Link;
  readonly dialogs: Dialogs;
  readonly navigation: Navigation;
  readonly area: RefObject<TextareaRenderable | null>;
  readonly path: string;
  /** What the editor was opened on: its project and folder. */
  readonly about: ViewTarget;
  /** The line endings of the file. */
  readonly eol: string;
  readonly indentation: IndentationSetting;
  /** The editor's language mode. */
  readonly language: LanguageName;
  readonly server: LanguageServer;
  readonly problems: readonly Problem[];
  readonly save: () => Promise<unknown>;
  /** Called before the cursor goes to another place of the code, so that Go Back comes here again. */
  readonly jumping: () => void;
}

export interface Commands {
  readonly definition: () => void;
  readonly related: (relation: Relation) => void;
  readonly rename: () => void;
  readonly format: (selectionOnly: boolean) => void;
  readonly step: (direction: 1 | -1) => void;
  readonly list: () => void;
  /** Puts the cursor at a place of this file. */
  readonly jump: (place: { line: number; character: number }) => void;
}

/** Opens another file at a place of it, as a link of a document does. */
function openAt({ about, navigation }: CommandsOn, { file, line, character }: Place): void {
  const found = { filePath: file, line: String(line + 1), column: String(character + 1), directory: false };
  // A file always has a view to open in: only a folder outside the project has none.
  for (const to of [placeOf(found, about, '')].filter((one) => one !== null)) navigation.open(to.viewId, to.target);
}

function jumpIn(box: TextareaRenderable, place: { line: number; character: number }): void {
  const text = box.plainText;
  applyDoc(box, cursorAt(text, offsetAt(text, lineStartsOf(text), place)));
}

/** A question about where the cursor is now, and what an answer does. */
function goingFrom(on: CommandsOn, box: TextareaRenderable): Going {
  const { link, dialogs, path, server } = on;
  const { text, to } = docOf(box);
  server.flush(text);
  const asked: Asked = { link, path, text, cursor: to, joined: server.joined };
  return {
    asked,
    dialogs,
    still: () => !box.isDestroyed && box.plainText === text && docOf(box).to === to,
    open: (place) => {
      // Go Back comes here again.
      on.jumping();
      if (place.file === path) jumpIn(box, place);
      else openAt(on, place);
    },
  };
}

function renaming(on: CommandsOn, box: TextareaRenderable): Promise<void> {
  const { link, dialogs, path, server, save } = on;
  const { joined } = server;
  if (!joined) {
    dialogs.notice('Renaming needs a language server');
    return Promise.resolve();
  }
  const { client, root } = joined;
  return renameSymbol({ link, dialogs, client, root, relativePath: path.slice(root.length + 1), cursor: docOf(box).to, text: () => box.plainText, save });
}

const titleOf = ({ severity, message }: Problem): string => plainText(`${LETTERS[severity]}  ${message.replaceAll('\n', ' ')}`);

function whereOf({ line, source }: Problem): string {
  const from = source ? ` · ${source}` : '';
  return plainText(`line ${line + 1}${from}`);
}

async function listProblems(on: CommandsOn, box: TextareaRenderable): Promise<void> {
  const { dialogs, problems } = on;
  if (!problems.length) {
    dialogs.notice('No problems');
    return;
  }
  const choices = problems.map((problem, at) => ({ id: String(at), title: titleOf(problem), detail: whereOf(problem) }));
  const picked = await dialogs.pick({ title: `Problems: ${problems.length}`, choices });
  const problem = picked === null ? undefined : problems[Number(picked)];
  if (problem) jumpIn(box, problem);
}

function stepThrough(on: CommandsOn, box: TextareaRenderable, direction: 1 | -1): void {
  const doc = docOf(box);
  const next = stepProblem(on.problems, positionAt(doc.text, doc.to), direction);
  if (next) jumpIn(box, next);
  else on.dialogs.notice('No problems');
}

export function codeCommands(on: CommandsOn): Commands {
  const { link, dialogs, path, eol, indentation, language, server } = on;
  const fail = (error: unknown): void => dialogs.notice(messageOf(error), 'error');
  const inArea = (run: (box: TextareaRenderable) => unknown): void => withBox(on.area.current, run);
  const later = (run: (box: TextareaRenderable) => Promise<unknown>): void => inArea((box) => run(box).catch(fail));
  return {
    definition: () => later((box) => goToDefinition(goingFrom(on, box))),
    related: (relation) => later((box) => goToRelated(goingFrom(on, box), relation)),
    rename: () => later((box) => renaming(on, box)),
    format: (selectionOnly) => later((box) => formatText({ link, dialogs, path, area: box, eol, indentation, language, joined: server.joined, flush: server.flush }, selectionOnly)),
    step: (direction) => inArea((box) => stepThrough(on, box, direction)),
    list: () => later((box) => listProblems(on, box)),
    jump: (place) => inArea((box) => jumpIn(box, place)),
  };
}

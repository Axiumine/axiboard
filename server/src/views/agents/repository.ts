// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the screens of the agents and squads in a repository share: the read, the way to each screen, and the texts that
// are read before a yes. What a repository says is shown as text, and every line of a file is set in by two columns, so
// that none of it passes for a line of the page.
//
//   shareInRepository(navigation, { what: 'agent', id, name });
import { removedLines } from '@axiboard/shared/agents-learn-package';
import { fileState, isChanged, lookItemLine, lookText, placeText, replaceNote, REPOSITORY_WORDS, writeText } from '@axiboard/shared/agents-repository';
import type { FileChange, RepositoryAgents, RepositoryItem, RepositoryItemKind, RepositoryLookItem, RepositoryWritePreview } from '@axiboard/shared/agents-repository';
import { lineDiff } from '@axiboard/shared/git-line-diff';
import type { RepositoryLook } from '../../../../src/common/ipc/agents-repository-api';
import type { Link } from '../../link/link';
import type { Navigation } from '../../ui/contract';
import { nameText, sourceText } from '../../ui/plain-text';
import { ask } from './data';

export const readRepositories = (link: Link): Promise<RepositoryAgents[]> => ask(link, 'get-repository-agents');

/** An agent of the user's or a squad, by its id here. */
export interface SharedOne {
  readonly what: RepositoryItemKind;
  readonly id: string;
  readonly name: string;
}

/** To write it in `repository`, or in the one the user picks there. */
export function shareInRepository(navigation: Navigation, { what, id, name }: SharedOne, repository?: string): void {
  navigation.open('agents.share', { focusOn: { what, id, name, ...(repository ? { repository } : {}) } });
}

/** To the texts an import would bring. `mine` is the name of the one here that has its name, which it may replace. */
export function lookAt(navigation: Navigation, { repository, name: from }: RepositoryAgents, { what, id, name, state, here }: RepositoryItem): void {
  const mine = state === 'another' && here ? here.name : '';
  navigation.open('agents.look', { focusOn: { repository, from, what, id, name, mine } });
}

const HIDDEN = 'The two differ only in line ends or in characters that are not drawn.';
const TOO_MANY = 'Too many changes to mark one by one: the new text, then the one that is there now.';
const NOW = 'As it is now:';

const setIn = (text: string): string[] =>
  sourceText(text)
    .split('\n')
    .map((line) => `  ${line}`);

/** A changed file whole, with what goes marked "-" and what comes marked "+"; any other one as it is. */
function bodyOf(file: FileChange): string[] {
  const { before, text } = file;
  if (before === null || !isChanged(file)) return setIn(text);
  const lines = lineDiff(sourceText(before), sourceText(text), Number.MAX_SAFE_INTEGER);
  if (!lines.length) return [HIDDEN, ...setIn(text)];
  if (lines.some((line) => line.kind === 'meta')) return [TOO_MANY, ...setIn(text), NOW, ...setIn(before)];
  return lines.filter((line) => line.kind !== 'hunk').map((line) => `${line.text.charAt(0)} ${line.text.slice(1)}`);
}

const fileLines = (file: FileChange): string[] => ['', `── ${nameText(file.path)} (${fileState(file)})`, ...bodyOf(file)];

const under = (title: string, lines: readonly string[]): string[] => (lines.length ? ['', title, ...lines.map((line) => `  ${nameText(line)}`)] : []);

function broughtLines(item: RepositoryLookItem): string[] {
  const here = new Map(item.before.map(({ path, text }) => [path, text]));
  const paths = new Set(item.files.map(({ path }) => path));
  return [
    '',
    nameText(`${item.name} · ${lookItemLine(item)}`),
    ...under(REPOSITORY_WORDS.lookAt, item.warnings),
    ...under(REPOSITORY_WORDS.notes, item.notes),
    ...item.files.flatMap(({ path, text }) => fileLines({ path, text, before: here.get(path) ?? null })),
    ...under(
      REPOSITORY_WORDS.onlyHere,
      [...here.keys()].filter((path) => !paths.has(path)),
    ),
  ];
}

interface Looking {
  readonly what: RepositoryItemKind;
  readonly mine: string;
  readonly replace: boolean;
}

/** Everything an import would bring, whole. */
export function lookPage(look: RepositoryLook, { what, mine, replace }: Looking): string {
  const box = replace ? '[x]' : '[ ]';
  const replacing = mine ? ['', `${box} ${REPOSITORY_WORDS.replace} (m)`, nameText(replaceNote(what, mine))] : [];
  const head = [nameText(placeText(look)), REPOSITORY_WORDS.author, ...replacing, '', lookText(look.items)];
  const approval = what === 'agent' ? REPOSITORY_WORDS.agentApproved : REPOSITORY_WORDS.squadImported;
  return [...head, ...look.items.flatMap(broughtLines), '', approval].join('\n');
}

/** Every file a write would change, and what stops it, before it is written. */
export function sharePage(repository: string, preview: RepositoryWritePreview): string {
  return [
    nameText(`${repository}: ${placeText(preview)}`),
    `${REPOSITORY_WORDS.readers} ${REPOSITORY_WORDS.git}`,
    '',
    writeText(preview),
    ...under(REPOSITORY_WORDS.stops, removedLines(preview.stops)),
    ...under(REPOSITORY_WORDS.lookAt, removedLines(preview.warnings)),
    ...under(REPOSITORY_WORDS.notes, preview.notes),
    ...preview.files.flatMap(fileLines),
    ...under(REPOSITORY_WORDS.removed, preview.removed),
  ].join('\n');
}

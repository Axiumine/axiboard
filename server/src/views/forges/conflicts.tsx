// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The conflicts of an open pull request (GitLab: merge request): every conflict in a list, the one under the cursor in
// full below, a choice for each (the target's lines, the request's, both, or a typed text; for a file taken whole, one
// side's), then the merge committed and pushed after a yes; or a session started to resolve them.
import { blockKey, choiceWords, choicesOf, commitStanding, moreFilesWords, noConflictWords, pushWords, READING_WORDS, sideWords } from '@axiboard/shared/pull-conflicts-model';
import type { BlockChoice, ConflictFile, Conflicts, ConflictsAnswer, ResolveAnswer } from '@axiboard/shared/remote/dto-conflicts';
import { useState, type ReactNode } from 'react';
import type { KeyBinding } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { List, Message, plainText, type ListRow } from '../../ui/kit';
import { useStore } from '../../ui/store';
import { askOf, keptOf, redraw, requestOf, startResolving, type Conflicted, type Kept } from './conflict-state';
import { ConflictText, type ConflictRow } from './conflict-text';
import { menu } from './dialogs';
import { ofRepo, useRepoDialogs, useRepoName } from './repo-name';
import { useChange } from './hooks';

/** One row for each conflict to choose for, and one for each file that has none. */
function rowsOf(files: readonly ConflictFile[]): ConflictRow[] {
  return files.flatMap((file) => (file.resolve === 'blocks' && file.blocks.length ? file.blocks.map((block, at) => ({ key: blockKey(file.path, at), file, blocks: [block] })) : [{ key: file.path, file, blocks: file.blocks }]));
}

const linesOf = (blocks: ConflictRow['blocks']): string => blocks.map((block) => block.line).join(', ');

function listRow({ key, file, blocks }: ConflictRow, base: string, drafts: ReadonlyMap<string, BlockChoice>): ListRow {
  const chosen = drafts.get(key);
  const title = file.resolve === 'blocks' ? `${plainText(file.path)} · line ${linesOf(blocks)}` : plainText(file.path);
  if (!file.resolve) return { mark: '!', tone: 'danger', title, detail: 'use an agent' };
  if (chosen === undefined) return { mark: '○', tone: 'warning', title, detail: 'not chosen' };
  return { mark: '✓', tone: 'ok', title, detail: choiceWords(chosen, base) };
}

interface Choosing {
  readonly row: ConflictRow;
  readonly base: string;
  /** The repository the request is of. */
  readonly folder: string;
  /** What is chosen already. */
  readonly chosen: BlockChoice | undefined;
  readonly choose: (choice: BlockChoice) => void;
}

interface Offered {
  readonly key: 't' | 'b' | 'a' | 'e';
  readonly title: string;
  readonly run: () => unknown;
}

/** What can be chosen for a row, with the key of each. */
function useChoices({ row, base, folder, chosen, choose }: Choosing): Offered[] {
  const dialogs = useRepoDialogs()(folder);
  const { file, blocks } = row;
  if (!file.resolve) return [];
  if (file.resolve === 'sides') {
    const words = sideWords(file, base);
    return [
      { key: 't', title: words.ours, run: () => choose('ours') },
      { key: 'b', title: words.theirs, run: () => choose('theirs') },
    ];
  }
  const edit = async (): Promise<void> => {
    // What was typed before is gone on with; else both sides, to cut from.
    const initial = typeof chosen === 'object' ? chosen.text : blocks.flatMap((block) => [...block.ours, ...block.theirs]).join('\n');
    const text = await dialogs.prompt({ title: `Text for the conflict at line ${linesOf(blocks)}`, label: 'The lines that take the place of both sides', verb: 'set', initial, multiline: true });
    if (text !== null) choose({ text });
  };
  return [{ key: 't', title: base, run: () => choose('ours') }, { key: 'b', title: 'This branch', run: () => choose('theirs') }, { key: 'a', title: 'Both', run: () => choose('both') }, ...(file.editable === true ? [{ key: 'e' as const, title: 'Edit', run: edit }] : [])];
}

const SHORT: Readonly<Record<Offered['key'], string>> = { t: 'target’s', b: 'branch’s', a: 'both', e: 'edit' };

const keysOf = (offered: readonly Offered[]): KeyBinding[] =>
  offered.map(({ key, run }) => ({
    key,
    label: SHORT[key],
    run: () => {
      run();
    },
  }));

interface ListingProps {
  readonly asked: Conflicted;
  readonly found: Conflicts;
  readonly kept: Kept;
  readonly focused: boolean;
  /** Draws the page again after a choice. */
  readonly changed: () => void;
}

/** Commits the merge with the choices made and pushes it, after a yes. */
function useCommit({ asked, found, kept, changed }: ListingProps) {
  const { link } = useShell();
  const dialogs = useRepoDialogs()(asked.ref.folder);
  const change = useChange();
  return async (): Promise<void> => {
    const files = choicesOf(found.files, kept.drafts);
    if (!files) {
      dialogs.notice('Choose for every conflict first', 'error');
      return;
    }
    if (!(await dialogs.confirm({ title: 'Commit and push', text: plainText(pushWords(asked.base, asked.branch)), yes: 'Commit and push', allows: true }))) return;
    const got: { sent?: ResolveAnswer } = {};
    const send = async (): Promise<ResolveAnswer> => {
      const answer = await link.computer('resolve-pull-conflicts', asked.ref.projectId, asked.ref.folder, { ...askOf(asked), commits: found.commits, files });
      got.sent = answer ?? { error: 'No answer from Axiboard.' };
      return got.sent;
    };
    kept.pushing = true;
    changed();
    await change.send(send, 'Pushed.', 'Nothing was pushed.');
    kept.pushing = false;
    if (got.sent) kept.sent = got.sent;
    changed();
  };
}

/** The line under the list: what came of a commit, why there can be none, or how far the choosing is. */
function Standing({ found, kept }: Readonly<{ found: Conflicts; kept: Kept }>): ReactNode {
  const standing = commitStanding(found, kept.sent, kept.pushing);
  if (standing !== null) return <Message text={plainText(standing)} tone={kept.sent && 'ok' in kept.sent ? 'ok' : 'warning'} />;
  const all = rowsOf(found.files);
  const chosen = all.filter((row) => kept.drafts.has(row.key)).length;
  return (
    <>
      {kept.sent && 'error' in kept.sent ? <Message text={plainText(kept.sent.error)} tone="danger" /> : null}
      <Message text={`${chosen} of ${all.length} chosen · c commits and pushes`} />
    </>
  );
}

interface PickedProps extends ListingProps {
  readonly row: ConflictRow;
  readonly reading: boolean;
}

/** The conflict under the cursor: its text, and the keys that choose for it. Enter offers the choices as a menu. */
function Picked({ asked, kept, focused, changed, row, reading }: PickedProps): ReactNode {
  const dialogs = useRepoDialogs()(asked.ref.folder);
  const choose = (choice: BlockChoice): void => {
    kept.drafts.set(row.key, choice);
    changed();
  };
  const offered = useChoices({ row, base: asked.base, folder: asked.ref.folder, chosen: kept.drafts.get(row.key), choose });
  const choosing = offered.length ? [{ key: 'return', label: 'choose', run: () => void menu(dialogs, plainText(row.file.path), offered) }] : [];
  useKeys(focused, [...keysOf(offered), ...(reading ? [] : choosing)]);
  return <ConflictText key={row.key} row={row} base={asked.base} focused={focused && reading} />;
}

function Listing(props: ListingProps): ReactNode {
  const { asked, found, kept, focused } = props;
  const rows = rowsOf(found.files);
  const [selected, setSelected] = useState<string>();
  // The keyboard is on the list, or on the text under it.
  const [reading, setReading] = useState(false);
  const commit = useCommit(props);
  const at = Math.max(
    0,
    rows.findIndex((row) => row.key === selected),
  );
  const committable = commitStanding(found, kept.sent, kept.pushing) === null;
  useKeys(focused, [{ key: 'tab', label: reading ? 'the list' : 'read', run: () => setReading((was) => !was) }, ...(committable ? [{ key: 'c', label: 'commit and push', run: () => void commit() }] : [])]);
  return (
    <>
      <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={3}>
        <List items={rows} keyOf={(row) => row.key} row={(row) => listRow(row, asked.base, kept.drafts)} focused={focused && !reading} onSelect={(row) => setSelected(row.key)} />
      </box>
      {found.more ? <Message text={moreFilesWords(found.more)} /> : null}
      <Standing found={found} kept={kept} />
      {rows.slice(at, at + 1).map((row) => (
        <Picked key="picked" {...props} row={row} reading={reading} />
      ))}
    </>
  );
}

/** What the read answered: why nothing can be done, that nothing is in conflict, or the conflicts to choose for. */
function Answered({ found, ...props }: Readonly<Omit<ListingProps, 'found'> & { found: ConflictsAnswer }>): ReactNode {
  if ('error' in found) return <Message text={plainText(found.error)} tone="danger" />;
  if (!found.files.length) return <Message text={plainText(noConflictWords(props.asked.base))} />;
  return <Listing {...props} found={found} />;
}

export function ConflictsPage({ asked, focused }: Readonly<{ asked: Conflicted; focused: boolean }>): ReactNode {
  const shell = useShell();
  const { link } = shell;
  const kept = keptOf(link, asked);
  useStore(kept.drawn);
  const changed = (): void => redraw(kept);
  const read = useLoaded(`conflicts ${requestOf(asked)} ${asked.head}`, async () => {
    kept.found ??= await link.request('get-pull-conflicts', asked.ref.projectId, asked.ref.folder, askOf(asked));
    return kept.found;
  });
  const again = (): void => {
    kept.found = null;
    kept.sent = null;
    kept.drafts.clear();
    read.reload();
  };
  const found = read.loading ? undefined : read.data;
  useKeys(focused, [
    { key: 'r', label: 'read again', run: again },
    { key: 's', label: 'resolve with an agent', run: () => startResolving(shell, asked) },
  ]);
  const sign = asked.forge === 'github' ? '#' : '!';
  const name = useRepoName()(asked.ref.folder);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={ofRepo(name, `Conflicts of ${sign}${asked.number} · ${plainText(asked.branch)} into ${plainText(asked.base)}`)} tone="text" />
      {read.loading ? <Message text={READING_WORDS} /> : null}
      {read.error ? <Message text={plainText(`Error: ${read.error}`)} tone="danger" /> : null}
      {found ? <Answered asked={asked} found={found} kept={kept} focused={focused} changed={changed} /> : null}
    </box>
  );
}

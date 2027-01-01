// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Compare: two indexed folders of the project side by side, such as a worktree and its main checkout.
import type { ReactNode } from 'react';
import { baseName } from '@axiboard/shared/overview/paths';
import type { Comparison } from '@axiboard/shared/knowledge-model';
import type { KnowledgeFolder } from '@axiboard/shared/remote/dto-review';
import { useKeys, useShell } from '../../ui/hooks';
import { Message } from '../../ui/state';
import { compareFolders } from './data';
import { SectionList, useSectionCursor, wrap } from './section-list';
import { compareSections } from './sections-graph';
import type { Compared } from './sections-graph';
import type { TabProps } from './tab-props';
import { createAsks, useAsked, useRun } from './use-actions';
import { useOpenRow } from './use-open';
import { createKept } from '../files/kept';

const ONE = 'Compare puts two indexed folders of this project side by side, such as a worktree and its main checkout. Index a second folder first; for what a branch changes, use Impact.';

type ComparingProps = TabProps & { readonly indexed: KnowledgeFolder[]; readonly first: KnowledgeFolder; readonly second: KnowledgeFolder };

interface Pair {
  readonly base: string;
  readonly target: string;
}

/** A comparison with the two folders it is of: the rows open in those, whatever was picked since. */
interface Found {
  readonly base: Compared;
  readonly target: Compared;
  readonly comparison: Comparison;
}

const useKeptPair = createKept<Pair>();
const useKeptFound = createAsks<Found>();

/** A folder of the comparison, as its lists name it. */
const sideOf = ({ path, name }: KnowledgeFolder): Compared => ({ path, label: baseName(path), name });

/** The two folders picked, among those that are indexed now, and never one beside itself. */
function pairOf(kept: Pair, { indexed, first, second }: ComparingProps): { base: KnowledgeFolder; target: KnowledgeFolder } {
  const base = indexed.find((f) => f.path === kept.base) ?? first;
  const fallback = base.path === first.path ? second : first;
  const target = indexed.find((f) => f.path === kept.target && f.path !== base.path) ?? fallback;
  return { base, target };
}

function useComparing(props: ComparingProps) {
  const { projectId, indexed, first, second } = props;
  const { link, dialogs } = useShell();
  const [kept, keep] = useKeptPair(projectId, () => ({ base: first.path, target: second.path }));
  const { base, target } = pairOf(kept, props);
  const setBase = (path: string): void => keep((was) => ({ ...was, base: path }));
  const setTarget = (path: string): void => keep((was) => ({ ...was, target: path }));
  const found = useAsked(useKeptFound(projectId));
  const run = useRun();
  const choose = (title: string, set: (path: string) => void): void =>
    run(async () => {
      const picked = await dialogs.pick({ title, choices: indexed.map((f) => ({ id: f.path, title: baseName(f.path), detail: f.path })) });
      if (picked !== null) set(picked);
    });
  const compare = (): void => found.ask(async () => ({ base: sideOf(base), target: sideOf(target), comparison: await compareFolders(link, projectId, { base: base.path, target: target.path }) }));
  return { base, target, found, compare, from: () => choose('From', setBase), to: () => choose('To', setTarget) };
}

function Comparing(props: ComparingProps): ReactNode {
  const { projectId, folder, focused } = props;
  const { base, target, found, compare, from, to } = useComparing(props);
  useKeys(focused, [
    { key: 'b', label: 'from', run: from },
    { key: 't', label: 'to', run: to },
    { key: 'r', label: 'compare', run: compare },
  ]);
  const { data } = found;
  const cursor = useSectionCursor(data ? compareSections(data.comparison, data.base, data.target) : [], `compare\n${projectId}`);
  const openRow = useOpenRow(projectId, folder.path);
  return (
    <>
      <Message text={found.loading ? 'Comparing…' : `From ${baseName(base.path)} to ${baseName(target.path)}`} tone="text" />
      {found.error ? <Message text={found.error} tone="danger" /> : null}
      <SectionList cursor={cursor} focused={focused} onOpen={openRow} />
    </>
  );
}

export function CompareTab(props: TabProps): ReactNode {
  const indexed = props.status.folders.filter((f) => f.indexed);
  const [first, second] = indexed;
  if (first && second) return <Comparing {...props} indexed={indexed} first={first} second={second} />;
  return (
    <>
      {wrap(ONE).map((line) => (
        <Message key={line} text={line} />
      ))}
    </>
  );
}

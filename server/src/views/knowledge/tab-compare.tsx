// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Compare: two indexed folders of the project side by side, such as a worktree and its main checkout.
import { useState, type ReactNode } from 'react';
import { baseName } from '@axiboard/shared/overview/paths';
import type { Comparison } from '@axiboard/shared/knowledge-model';
import type { KnowledgeFolder } from '@axiboard/shared/remote/dto-review';
import { useKeys, useShell } from '../../ui/hooks';
import { Message } from '../../ui/state';
import { compareFolders } from './data';
import { SectionList, useSectionCursor, wrap } from './section-list';
import { compareSections } from './sections-graph';
import type { TabProps } from './tab-props';
import { useAsked, useRun } from './use-actions';

const ONE = 'Compare puts two indexed folders of this project side by side, such as a worktree and its main checkout. Index a second folder first; for what a branch changes, use Impact.';

type ComparingProps = TabProps & { readonly indexed: KnowledgeFolder[]; readonly first: string; readonly second: string };

function Comparing({ projectId, focused, indexed, first, second }: ComparingProps): ReactNode {
  const { link, dialogs } = useShell();
  const [base, setBase] = useState(first);
  const [target, setTarget] = useState(second);
  const found = useAsked<Comparison>();
  const run = useRun();
  const choose = (title: string, set: (path: string) => void): void =>
    run(async () => {
      const picked = await dialogs.pick({ title, choices: indexed.map((f) => ({ id: f.path, title: baseName(f.path), detail: f.path })) });
      if (picked !== null) set(picked);
    });
  const compare = (): void => {
    if (base !== target) found.ask(() => compareFolders(link, projectId, { base, target }));
  };
  useKeys(focused, [
    { key: 'b', label: 'from', run: () => choose('From', setBase) },
    { key: 't', label: 'to', run: () => choose('To', setTarget) },
    { key: 'r', label: 'compare', run: compare },
  ]);
  const cursor = useSectionCursor(found.data ? compareSections(found.data, { base: baseName(base), target: baseName(target) }) : []);
  return (
    <>
      <Message text={found.loading ? 'Comparing…' : `From ${baseName(base)} to ${baseName(target)}`} tone="text" />
      {found.error ? <Message text={found.error} tone="danger" /> : null}
      <SectionList cursor={cursor} focused={focused} />
    </>
  );
}

export function CompareTab(props: TabProps): ReactNode {
  const indexed = props.status.folders.filter((f) => f.indexed);
  const [first, second] = indexed;
  if (first && second) return <Comparing {...props} indexed={indexed} first={first.path} second={second.path} />;
  return (
    <>
      {wrap(ONE).map((line) => (
        <Message key={line} text={line} />
      ))}
    </>
  );
}

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Impact: what a change reaches, against the uncommitted work, a base branch or a ref; or the tests to run.
import { useState, type ReactNode } from 'react';
import { IMPACT_AGAINST } from '@axiboard/shared/knowledge-view';
import type { ImpactAgainst } from '@axiboard/shared/knowledge-view';
import { useKeys, useShell } from '../../ui/hooks';
import { Message } from '../../ui/state';
import { analyse } from './data';
import type { Analysed } from './data';
import { FieldLine, useField } from './field';
import type { Section } from './rows';
import { SectionList, useSectionCursor } from './section-list';
import { impactSections, testSections } from './sections-graph';
import type { TabProps } from './tab-props';
import { useAsked, useRun } from './use-actions';
import { useAskAgent, useOpenSymbol } from './use-open';

function sectionsOf(result: Analysed | undefined): Section[] {
  if (!result) return [];
  return result.kind === 'tests' ? testSections(result.tests) : impactSections(result.impact);
}

const CHOICES = IMPACT_AGAINST.map((a) => ({ id: a.key, title: a.label }));
const LABELS = Object.fromEntries(IMPACT_AGAINST.map((a) => [a.key, a.label])) as Readonly<Record<ImpactAgainst, string>>;
const REF_HINT: Readonly<Record<ImpactAgainst, string>> = { uncommitted: '', branch: 'base branch (empty: main or master)', since: 'commit, tag or ref' };

function useImpact({ projectId, folder, focused }: TabProps) {
  const { link, dialogs } = useShell();
  const [against, setAgainst] = useState<ImpactAgainst>('uncommitted');
  const [tests, setTests] = useState(false);
  const result = useAsked<Analysed>();
  const field = useField(focused && against !== 'uncommitted', { label: 'write the ref' });
  const run = useRun();
  const pickAgainst = (): void =>
    run(async () => {
      const picked = await dialogs.pick({ title: 'Compare with', choices: CHOICES, initial: against });
      const found = IMPACT_AGAINST.find((a) => a.key === picked);
      if (found) setAgainst(found.key);
    });
  const start = (): void => result.ask(() => analyse(link, { projectId, folder: folder.path }, { against, ref: field.value, tests }));
  const ask = useAskAgent(projectId, folder.path);
  const review = (): void => ask({ change: against === 'uncommitted' ? 'the uncommitted changes' : field.value.trim() || 'this branch', baseBranch: against === 'branch' ? field.value.trim() : '' });
  const listing = focused && !field.writing;
  useKeys(listing, [
    { key: 'b', label: 'compare with', run: pickAgainst },
    { key: 't', label: tests ? 'impact' : 'tests to run', run: () => setTests((on) => !on) },
    { key: 'r', label: 'analyse', run: start },
    { key: 'a', label: 'ask an agent', run: review },
  ]);
  return { against, tests, result, field, listing };
}

export function ImpactTab(props: TabProps): ReactNode {
  const { against, tests, result, field, listing } = useImpact(props);
  const cursor = useSectionCursor(sectionsOf(result.data));
  const openSymbol = useOpenSymbol(props.projectId, props.folder.path);
  const asked = `Compare with: ${LABELS[against]} · ${tests ? 'Tests to run (experimental)' : 'What depends on the change'}`;
  return (
    <>
      <Message text={result.loading ? 'Analysing…' : asked} />
      {against === 'uncommitted' ? null : <FieldLine title="Reference" field={field} focused={props.focused} placeholder={REF_HINT[against]} />}
      {result.error ? <Message text={result.error} tone="danger" /> : null}
      <SectionList cursor={cursor} focused={listing} onOpen={(row) => (row.qn ? openSymbol(row.qn) : undefined)} />
    </>
  );
}

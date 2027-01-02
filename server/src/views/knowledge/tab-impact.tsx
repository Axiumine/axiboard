// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Impact: what a change reaches, against the uncommitted work, a base branch or a ref; or only its files, or the tests to
// run. Git, worktrees and other views open it with `focusOn`: { tab: 'impact', against, ref }.
import type { ReactNode } from 'react';
import { IMPACT_FROM, IMPACT_SCOPES } from '@axiboard/shared/knowledge-ask';
import type { Impact } from '@axiboard/shared/knowledge-model';
import { useKeys, useShell } from '../../ui/hooks';
import { Message } from '../../ui/state';
import { createKept } from '../files/kept';
import { analyse } from './data';
import type { Analysed, ImpactForm } from './data';
import { FieldLine, useField } from './field';
import { useRequest } from './kept';
import type { Row, Section } from './rows';
import { SectionList, useSectionCursor, wrap } from './section-list';
import { impactSections, testSections } from './sections-graph';
import type { TabProps } from './tab-props';
import { createAsks, useAsked, useRun } from './use-actions';
import { useAskAgent, useOpenRow } from './use-open';

const EMPTY: ImpactForm = { against: 'uncommitted', ref: '', scope: 'impact', depth: 2, fixpoint: false };
const START = 'See what a change touches before it lands: the symbols it edits, everything that calls them, step by step, and the modules they sit in. Pick what to compare with, then Analyse.';
const REF_HINT: Readonly<Record<string, string>> = { branch: "base branch (empty: main, master or origin's)", since: 'commit, tag or ref' };

const useKeptForm = createKept<ImpactForm>();
const useKeptResult = createAsks<Analysed>();

const choicesOf = (list: readonly [string, string][]) => list.map(([id, title]) => ({ id, title }));
const FROM = choicesOf(IMPACT_FROM);
const SCOPES = choicesOf(IMPACT_SCOPES);
const LABELS = Object.fromEntries([...IMPACT_FROM, ...IMPACT_SCOPES]);

function sectionsOf(result: Analysed): Section[] {
  return result.kind === 'tests' ? testSections(result.tests) : impactSections(result.impact);
}

function useImpact({ projectId, folder, focusOn }: TabProps) {
  const { link } = useShell();
  const key = `${projectId}\n${folder.path}`;
  const [form, keep] = useKeptForm(key, () => EMPTY);
  const result = useAsked(useKeptResult(key));
  const run = (asked: ImpactForm, prev: Impact | null): void => result.ask(() => analyse(link, { projectId, folder: folder.path }, asked, prev));
  const change = (patch: Partial<ImpactForm>): void => keep((was) => ({ ...was, ...patch }));
  /** Asks at once for what was picked, as another view does. */
  const restart = (patch: Partial<ImpactForm>): void => {
    const asked = { ...form, ...patch };
    change(patch);
    result.clear();
    run(asked, null);
  };
  useRequest(focusOn, 'impact', ({ against, ref = '' }) => {
    if (against) restart({ against, ref, scope: 'impact' });
  });
  return { key, form, change, restart, result, run };
}

type Analysing = ReturnType<typeof useImpact>;

function useImpactKeys({ projectId, folder }: TabProps, listing: boolean, { form, change, restart, run }: Analysing): void {
  const { dialogs } = useShell();
  const task = useRun();
  const ask = useAskAgent(projectId, folder.path);
  const pickFrom = (): void =>
    task(async () => {
      const against = await dialogs.pick({ title: 'Compare with', choices: FROM, initial: form.against });
      if (against !== null) change({ against });
    });
  const pickScope = (): void =>
    task(async () => {
      const scope = await dialogs.pick({ title: 'Show', choices: SCOPES, initial: form.scope });
      if (scope !== null) restart({ scope });
    });
  const steps = (): void =>
    task(async () => {
      const written = await dialogs.prompt({ title: 'Steps', label: '1 to 8', verb: 'set', initial: String(form.depth) });
      if (written !== null) change({ depth: Math.max(1, Math.min(8, Number(written) || 2)) });
    });
  const ref = form.ref.trim();
  const review = (): void => ask({ change: form.against === 'uncommitted' ? 'the uncommitted changes' : ref || 'this branch', baseBranch: form.against === 'branch' ? ref : '' });
  useKeys(listing, [
    { key: 'b', label: 'compare with', run: pickFrom },
    { key: 's', label: 'show', run: pickScope },
    { key: 'n', label: 'steps', run: steps },
    { key: 'e', label: 'to the end', run: () => change({ fixpoint: !form.fixpoint }) },
    { key: 'r', label: 'analyse', run: () => run(form, null) },
    { key: 'a', label: 'ask an agent', run: review },
  ]);
}

function howText({ against, scope, depth, fixpoint }: ImpactForm): string {
  const end = fixpoint ? ' · to the end' : '';
  return `Compare with: ${String(LABELS[against])} · ${String(LABELS[scope])} · ${depth} steps${end}`;
}

/** What failed, and, before anything was analysed, how to begin. */
function Outcome({ error, start }: Readonly<{ error: string | null; start: boolean }>): ReactNode {
  return (
    <>
      {error ? <Message text={error} tone="danger" /> : null}
      {start ? wrap(START).map((line) => <Message key={line} text={line} />) : null}
    </>
  );
}

export function ImpactTab(props: TabProps): ReactNode {
  const { projectId, folder, focused } = props;
  const analysing = useImpact(props);
  const { form, change, result, run, key } = analysing;
  const field = useField(focused && form.against !== 'uncommitted', { key: '/', label: 'write the ref', value: form.ref, change: (ref) => change({ ref }), done: () => run(form, null) });
  const listing = focused && !field.writing;
  useImpactKeys(props, listing, analysing);
  const cursor = useSectionCursor(result.data ? sectionsOf(result.data) : [], `impact\n${key}`);
  const openRow = useOpenRow(projectId, folder.path);
  const shown = result.data?.kind === 'impact' ? result.data : null;
  const open = (row: Row): void => {
    if (row.act === 'more' && shown) run(shown.asked, shown.impact);
    else openRow(row);
  };
  return (
    <>
      <Message text={result.loading ? 'Analysing…' : howText(form)} />
      {form.against === 'uncommitted' ? null : <FieldLine title="Reference" field={field} focused={focused} placeholder={String(REF_HINT[form.against])} />}
      <Outcome error={result.error} start={!result.data && !result.loading} />
      <SectionList cursor={cursor} focused={listing} onOpen={open} />
    </>
  );
}

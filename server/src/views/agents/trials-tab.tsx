// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Trials: the cases of an agent, the comparison of two versions of its instructions on them, with its yes and its no,
// and its calibration as a reviewer.
import { TRIAL_CASES_MAX, type TrialCaseDraft, type TrialOverview } from '@axiboard/shared/agent-trials';
import { BLANK_CASE, TRIAL_WORDS } from '@axiboard/shared/agents-away-trials';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { KeyBinding } from '../../ui/contract';
import { useKeys, useMayLeave, useShell } from '../../ui/hooks';
import { List, Message, plainText, State } from '../../ui/kit';
import { useLiveSessions } from '../../ui/live-sessions';
import { useStore } from '../../ui/store';
import { Preview } from '../away/preview';
import { useAgents } from './data';
import { Detail } from './detail';
import { useTrials } from './reads';
import type { TabProps } from './tab-props';
import { TrialForm } from './trial-form';
import { waitingTrial } from './trial-pending';
import { calibrationWords, runWords, trialDetail, trialItems, trialRow, type TrialItem } from './trial-rows';
import { askRun, calibrate, decideTrials, removeCase, startRun, stopTrials, type RunAsked, type TrialHost } from './trials-actions';

type Open = { readonly kind: 'form'; readonly start: TrialCaseDraft; readonly filled: boolean; readonly serial: number } | { readonly kind: 'read'; readonly id: string } | null;

/** What is open over the list, with a case that waits from elsewhere taken into the form. */
function useOpen(agentId: string) {
  const [open, setOpen] = useState<Open>(null);
  const serial = useRef(0);
  const form = (start: TrialCaseDraft, filled: boolean): void => {
    serial.current += 1;
    setOpen({ kind: 'form', start, filled, serial: serial.current });
  };
  const mayLeave = useMayLeave();
  const fill = (draft: TrialCaseDraft): void => mayLeave(() => form(draft, true));
  const take = useRef(fill);
  take.current = fill;
  const pending = useStore(waitingTrial);
  useEffect(() => {
    if (pending?.agentId !== agentId) return;
    waitingTrial.set(() => null);
    take.current(pending.draft);
  }, [pending, agentId]);
  return { open, form, read: (id: string) => setOpen({ kind: 'read', id }), close: () => setOpen(null) };
}

interface ListProps extends Pick<TabProps, 'agent' | 'focused' | 'go'> {
  readonly overview: TrialOverview;
  readonly host: TrialHost;
  /** Shows what a run will do, for its yes. */
  readonly ask: (run: RunAsked) => void;
  readonly form: (start: TrialCaseDraft, filled: boolean) => void;
  readonly read: (id: string) => void;
}

/** Of the row the cursor is on: read it, and for a case change or delete it. */
function currentKeys({ host, form, read }: ListProps, item: TrialItem | undefined): KeyBinding[] {
  if (!item || 'heading' in item) return [];
  const open: KeyBinding = { key: 'return', label: 'read', run: () => read(item.id) };
  if (!('one' in item)) return [open];
  const { one } = item;
  return [open, { key: 'e', label: 'edit', run: () => form(one, false) }, { key: 'delete', label: 'delete', run: () => void removeCase(host, one) }];
}

const binding = (on: boolean, key: KeyBinding): KeyBinding[] => (on ? [key] : []);

/** Run and calibrate while nothing goes on; Stop for what goes on of this agent. */
function goingKeys({ agent, overview, host, ask }: ListProps, place: () => void): KeyBinding[] {
  const { busyWith, cases } = overview;
  return [...binding(busyWith === null && cases.length > 0, { key: 'r', label: 'run…', run: () => void askRun(host, ask) }), ...binding(busyWith === agent.id, { key: 'x', label: 'stop', run: () => void stopTrials(host) }), ...binding(busyWith === null, { key: 'c', label: 'calibrate…', run: place })];
}

function decisionKeys({ overview, host }: ListProps): KeyBinding[] {
  const { run } = overview;
  if (run?.state !== 'done' || run.decided) return [];
  return [
    { key: 'a', label: 'adopt', run: () => void decideTrials(host, run, true) },
    { key: 'd', label: 'discard', run: () => void decideTrials(host, run, false) },
  ];
}

function useListKeys(props: ListProps, current: TrialItem | undefined): void {
  const { overview, focused, form, go, host } = props;
  const { projects } = useLiveSessions();
  const more = overview.cases.length < TRIAL_CASES_MAX;
  useKeys(focused, [
    ...binding(more, { key: 'n', label: 'new case', run: () => form(BLANK_CASE, false) }),
    ...currentKeys(props, current),
    ...goingKeys(props, () => void calibrate(host, projects)),
    ...decisionKeys(props),
    ...binding(!!overview.proposal, { key: 'i', label: 'the change that waits', run: () => go('instructions') }),
  ]);
}

/** What is said over the list: the comparison, the last run and the calibration. */
function Above({ agent, overview }: Readonly<Pick<ListProps, 'agent' | 'overview'>>): ReactNode {
  const { proposal, run, calibration, busyWith, cases } = overview;
  const against = proposal ? TRIAL_WORDS.againstProposal : TRIAL_WORDS.againstPrevious;
  return (
    <box flexDirection="column" flexShrink={0}>
      <Message text={`${TRIAL_WORDS.compare} · ${against}`} tone="accent" />
      {run ? <Message text={runWords(run)} tone="text" /> : null}
      {busyWith !== null && busyWith !== agent.id ? <Message text={TRIAL_WORDS.othersRun} tone="warning" /> : null}
      {cases.length ? null : <Message text={TRIAL_WORDS.noCases} />}
      <Message text={`${TRIAL_WORDS.calibrate} · ${calibration ? calibrationWords(calibration) : TRIAL_WORDS.calibrateMeta}`} tone="text" />
    </box>
  );
}

interface Place {
  readonly selected: string | null;
  readonly select: (id: string) => void;
}

function Cases({ selected, select, ...props }: ListProps & Place): ReactNode {
  const { overview, focused } = props;
  const items = trialItems(overview);
  const current = items.find((item) => item.id === selected) ?? items.find((item) => !('heading' in item));
  useListKeys(props, current);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Above agent={props.agent} overview={overview} />
      {/* Enter is one of the keys above. */}
      <List items={items} keyOf={(item) => item.id} row={trialRow} skips={(item) => 'heading' in item} focused={focused} selected={selected} onSelect={(item) => select(item.id)} />
    </box>
  );
}

/** One row read whole; the list when it is gone, as after another run. */
function Read({ overview, id, focused, close }: Readonly<{ overview: TrialOverview; id: string; focused: boolean; close: () => void }>): ReactNode {
  const agents = useAgents();
  const judge = (reviewerId: string): string => (agents.data ?? []).find((agent) => agent.id === reviewerId)?.name ?? TRIAL_WORDS.ownCli;
  const item = trialItems(overview).find((one) => one.id === id);
  const shown = item ? trialDetail(item, judge) : null;
  const { title, text } = shown ?? { title: 'Trials', text: '*That is no longer there.*' };
  return <Detail title={plainText(title)} text={text} focused={focused} close={close} />;
}

/** The run as it will be, with its own button. */
function RunPreview({ asked, host, focused, show }: Readonly<{ asked: RunAsked; host: TrialHost; focused: boolean; show: (next: RunAsked | null) => void }>): ReactNode {
  const yes = (): void => {
    show(null);
    void startRun(host, asked, show);
  };
  // What changed is another text: it starts on No again, from its top.
  return <Preview key={asked.text} title={asked.title} text={asked.text} yes="Run" focused={focused} onYes={yes} onNo={() => show(null)} />;
}

export function TrialsTab({ agent, focused, reload, go }: TabProps): ReactNode {
  const { link, dialogs } = useShell();
  const loaded = useTrials(agent.id);
  const { open, form, read, close } = useOpen(agent.id);
  const [run, setRun] = useState<RunAsked | null>(null);
  // Kept here: the list goes while a row is read, and comes back where it was.
  const [selected, select] = useState<string | null>(null);
  const host: TrialHost = {
    link,
    dialogs,
    agent,
    again: () => {
      loaded.reload();
      reload();
    },
  };
  if (open?.kind === 'form') return <TrialForm key={open.serial} agentId={agent.id} start={open.start} filled={open.filled} focused={focused} close={close} />;
  if (run) return <RunPreview asked={run} host={host} focused={focused} show={setRun} />;
  return <State of={loaded}>{(overview) => (open?.kind === 'read' ? <Read overview={overview} id={open.id} focused={focused} close={close} /> : <Cases selected={selected} select={select} agent={agent} focused={focused} go={go} overview={overview} host={host} form={form} read={read} ask={setRun} />)}</State>;
}

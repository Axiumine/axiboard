// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Hand over tonight: tick todos and plan items, choose the agent and the hours, then read what will run before the yes.
// Each starts in a worktree and a branch of its own; nothing is merged or pushed by Axiboard.
import type { AgentProfileRow } from '@axiboard/shared/agent-profile';
import { AWAY_WORDS, nightWindow } from '@axiboard/shared/agents-away-unattended';
import type { HandOverRequest, UnattendedSettings } from '@axiboard/shared/remote/dto-agents-unattended';
import { useState, type ReactNode } from 'react';
import { present } from '../../../../src/common/present';
import { accepted, attempt } from '../../ui/attempt';
import type { ViewProps, ViewTarget } from '../../ui/contract';
import { useKeys, useLoaded, useShell, type Loaded } from '../../ui/hooks';
import { List, Message, State } from '../../ui/kit';
import { useLiveSessions } from '../../ui/live-sessions';
import { useBusy } from '../attempt';
import { request, useAgents } from '../agents/data';
import { mayStartSessions } from '../agents/model';
import { editField } from './hand-over-fields';
import { chosenOf, handOverRow, handOverRows, MOST_ITEMS, toggled, type Draft, type HandOverRow, type Offered, type Shown } from './hand-over-model';
import { readPlan, useAskingMode } from './hand-over-plan';
import { previewText } from './hand-over-text';
import { Preview } from './preview';

const opened = (target: ViewTarget): { text: string; agent: string } => ({ text: target.focusOn?.['text'] ?? '', agent: target.focusOn?.['agent'] ?? '' });

/** What is chosen, and what the project picked can hand over. */
function useShown({ projects, agents, settings }: Offered, target: ViewTarget) {
  const [draft, setDraft] = useState<Draft>({ projectId: target.projectId ?? '', repository: '', profileId: opened(target).agent, from: settings.nightFrom, to: settings.nightTo, parallel: 2, picked: null });
  const change = (part: Partial<Draft>): void => setDraft((was) => ({ ...was, ...part }));
  const project = present(projects.find((one) => one.id === draft.projectId) ?? projects[0], 'a project');
  const agent = present(agents.find((one) => one.id === draft.profileId) ?? agents[0], 'an agent');
  const choices = useLoaded(`hand-over:${project.id}`, async (link) => accepted(await link.request('get-hand-over-choices', project.id)), ['project-plan-changed', 'unattended-changed']);
  const entries = choices.data ? choices.data.entries : [];
  const shown: Shown = {
    draft,
    project,
    agent,
    repositories: choices.data ? choices.data.repositories : [],
    entries,
    chosen: chosenOf(draft.picked, entries, opened(target).text),
    why: choices.error ?? (choices.loading ? 'Loading…' : ''),
  };
  return { shown, change };
}

interface Reviewed {
  readonly text: string;
  /** What the yes sends: as it was when the text was made, whatever changes behind it. */
  readonly handed: HandOverRequest;
}

interface Sending {
  /** What is read before the yes; null while the list is on screen. */
  readonly preview: Reviewed | null;
  readonly review: () => void;
  readonly send: (reviewed: Reviewed) => void;
  readonly back: () => void;
}

/** The preview of what is ticked, and the hand over once it was read and agreed to. */
function useSending({ draft, project, agent, chosen, repositories }: Shown): Sending {
  const { link, dialogs, navigation } = useShell();
  const busy = useBusy();
  const [preview, setPreview] = useState<Reviewed | null>(null);
  const review = async (): Promise<void> => {
    if (!chosen.length) dialogs.notice(AWAY_WORDS.chooseOne, 'error');
    else if (chosen.length > MOST_ITEMS) dialogs.notice(`Choose at most ${MOST_ITEMS} at once.`, 'error');
    else {
      await attempt(dialogs, async () => {
        const times = nightWindow(draft.from, draft.to, new Date());
        /** '' stands for the first; with an entry to tick there is one. */
        const repository = present(draft.repository || repositories.map((one) => one.path)[0], 'a repository');
        const plan = await readPlan(link, { project, agent, repository });
        const handed = { projectId: project.id, profileId: agent.id, repository, parallel: draft.parallel, ...times, entryIds: chosen.map((entry) => entry.id) };
        setPreview({ handed, text: previewText({ ...plan, agent, project: project.name, repository, entries: chosen, parallel: draft.parallel, ...times }) });
      });
    }
  };
  const send = async ({ handed }: Reviewed): Promise<void> => {
    const done = await attempt(dialogs, async () => {
      const { queued } = accepted(await link.request('hand-over-tonight', handed));
      dialogs.notice(`Handed over: ${queued}.`);
    });
    if (done) navigation.close();
    else setPreview(null);
  };
  return { preview, review: () => void busy.run(review), send: (reviewed) => void busy.run(() => send(reviewed)), back: () => setPreview(null) };
}

function HandOver({ offered, target, focused }: Readonly<{ offered: Offered; target: ViewTarget; focused: boolean }>): ReactNode {
  const { dialogs, navigation } = useShell();
  const { shown, change } = useShown(offered, target);
  const { preview, review, send, back } = useSending(shown);
  const [selected, setSelected] = useState<string | null>(null);
  const tick = ({ entry }: Extract<HandOverRow, { kind: 'entry' }>): void => {
    if (entry.taken) dialogs.notice(entry.taken, 'error');
    else change({ picked: toggled(shown.chosen, entry.id) });
  };
  const open = (row: HandOverRow): void => {
    if (row.kind === 'go') review();
    else if (row.kind === 'field') void editField(row.id, { dialogs, offered, shown, change });
    else if (row.kind === 'entry') tick(row);
  };
  const rows = handOverRows(shown);
  const row = present(rows.find((one) => one.id === selected) ?? rows[0], 'a row');
  const asking = useAskingMode(shown.project.root, shown.agent);
  useKeys(focused && !preview, [
    { key: 'space', label: 'tick or change', run: () => open(row) },
    { key: 'ctrl+s', label: AWAY_WORDS.handOverButton.toLowerCase(), run: review },
    { key: 'escape', label: 'cancel', run: () => navigation.close() },
  ]);
  if (preview) return <Preview title={`${AWAY_WORDS.handOver}?`} text={preview.text} yes={AWAY_WORDS.handOverButton} focused={focused} onYes={() => send(preview)} onNo={back} />;
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <List items={rows} keyOf={(one) => one.id} row={handOverRow} focused={focused} selected={row.id} skips={(one) => one.kind === 'heading'} onSelect={(one) => setSelected(one.id)} onOpen={open} />
      {asking.map((note) => (
        <Message key={note} text={note} tone="warning" />
      ))}
    </box>
  );
}

interface Read {
  readonly agents: Loaded<AgentProfileRow[]>;
  readonly settings: Loaded<UnattendedSettings>;
}

function Gate({ read, target, focused }: Readonly<{ read: Read; target: ViewTarget; focused: boolean }>): ReactNode {
  const store = useLiveSessions();
  const projects = store.projects.filter((project) => project.status !== 'done').toSorted((a, b) => a.name.localeCompare(b.name));
  if (store.loading) return <Message text="Loading…" />;
  if (!projects.length) return <Message text={AWAY_WORDS.noProject} />;
  return (
    <State of={read.agents}>
      {(rows) => {
        const agents = rows.filter(mayStartSessions);
        if (!agents.length) return <Message text={AWAY_WORDS.noAgent} />;
        return <State of={read.settings}>{(settings) => <HandOver offered={{ projects, agents, settings }} target={target} focused={focused} />}</State>;
      }}
    </State>
  );
}

export function HandOverView({ target, focused }: ViewProps): ReactNode {
  const agents = useAgents();
  const settings = useLoaded('unattended-settings', (link) => request(link, 'get-unattended-settings'));
  return <Gate key={JSON.stringify(target)} read={{ agents, settings }} target={target} focused={focused} />;
}

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Ask an agent": a question on a text or on a session, from the chat, a terminal, a file, or written by hand. The masked
// text is shown before it goes, and the agent's session starts read-only unless the user says otherwise.
import type { AgentProfileRow } from '@axiboard/shared/agent-profile';
import { destinationNote, maskedNote } from '@axiboard/shared/agents-ask-model';
import { experiencedFirst, experienceNote, type Experience } from '@axiboard/shared/agents-quality-checks';
import { useContext, useState, type ReactNode } from 'react';
import { fieldsOf } from '../../../../src/common/unknown-values';
import type { ViewProps } from '../../ui/contract';
import { useBranches } from '../../ui/branches';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { Form, Message, plainText, Scroll, State, type FormValues } from '../../ui/kit';
import { useLiveSessions } from '../../ui/live-sessions';
import { layoutsIn, splitBeside } from '../../ui/pane-layouts';
import { PreferencesContext } from '../../ui/preferences';
import { attempt, useBusy } from '../attempt';
import { mayStart, unusableAgent } from '../sessions/new-agent';
import type { Place } from '../sessions/new-model';
import { useEdits } from '../sessions/options-form';
import { launch, rememberStart } from '../sessions/start-again';
import { aboutSession, askSpec, previewAsk, type Preview, type Written } from './ask';
import { agentOf, fieldsOfAsk, filledOf, firstReady, nextReady, placeOf, readyId, UNREAD, type Asking, type Filled, type Reads } from './ask-form';
import { useAgents } from './data';
import { mayStartSessions } from './model';
import { permissionWords } from './permission-words';
import { useLogin } from './reads';

interface ShownProps {
  readonly preview: Preview;
  readonly readOnly: boolean;
  /** What the session may do without asking, where it may change files. */
  readonly may: string;
  readonly focused: boolean;
  readonly busy: boolean;
  readonly send: () => void;
  readonly edit: () => void;
}

const readingText = ({ from, mayRead, fromTitle }: Preview): string => {
  if (from === null) return '';
  const title = plainText(fromTitle);
  return mayRead ? `It can read this session: ${title}` : `About this session: ${title}. ${UNREAD}`;
};

/** What goes, as it goes. */
function Shown({ preview, readOnly, may, focused, busy, send, edit }: Readonly<ShownProps>): ReactNode {
  useKeys(focused, [
    { key: 'return', label: 'ask', run: send },
    { key: 'ctrl+s', run: send },
    { key: 'escape', label: 'edit', run: edit },
  ]);
  const mode = readOnly ? 'It starts read-only.' : `It may change files. Permissions: ${may}`;
  const reading = readingText(preview);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={busy ? 'Starting…' : `${destinationNote(preview.provider, preview.fromProvider)} ${mode}`} tone="accent" />
      <Message text={maskedNote(preview.masked)} tone="warning" />
      {reading ? <Message text={reading} /> : null}
      <Scroll focused={focused} wrap>
        <text>{`Question: ${plainText(preview.question)}`}</text>
        {preview.text ? <text>{`\nQuoted text:\n${plainText(preview.text)}`}</text> : null}
      </Scroll>
    </box>
  );
}

/** The account it runs with, and the branch of the folder it reads. */
function useGround(asking: Asking, values: FormValues): Pick<Reads, 'account' | 'branch'> {
  const { agent } = agentOf(asking, values);
  const folder = placeOf(asking, values).place?.projectPath ?? '';
  const branch = useBranches([folder])[folder] ?? '';
  return { account: useLogin(agent?.cli ?? '', agent?.claudeConfigDir ?? ''), branch };
}

function useReads(asking: Asking, values: FormValues): Reads {
  const { agent } = agentOf(asking, values);
  const id = agent?.id ?? '';
  const from = asking.target.focusOn?.['from'] ?? '';
  const actions = useLoaded(`ask-actions:${id}`, async (link) => (id ? (await link.computer('get-agent-actions', id)).filter((action) => action.opens === 'ask') : []));
  const about = useLoaded(`ask-about:${id}:${from}`, async (link) => (id && from ? await aboutSession(link, id, from) : undefined));
  return { actions: actions.data ?? [], about: about.data, ...useGround(asking, values) };
}

/** What was read before the yes goes to the agent and into the folder it was read for, whatever the lists say by then. */
interface Sending {
  readonly preview: Preview;
  readonly agent: AgentProfileRow;
  readonly place: Place;
  /** The launch settings of that folder, which the agent's go over. */
  readonly folder: Readonly<Record<string, unknown>>;
}

/** Starts the session, beside the one asked from where that was picked. */
function useSend(asking: Asking, { readOnly, beside }: Filled) {
  const { link, dialogs, navigation } = useShell();
  const preferences = useContext(PreferencesContext);
  return async ({ preview, agent, place }: Sending): Promise<void> => {
    if (!(await mayStart({ link, dialogs }, { agent, place, runtime: agent.cli, readOnly }))) return;
    await attempt(dialogs, async () => {
      const spec = await askSpec(link, preview, { place, readOnly });
      const sessionId = await launch(link, spec, 'Could not start the session');
      rememberStart(preferences, sessionId, spec);
      if (beside) splitBeside(layoutsIn(preferences), { beside, added: sessionId, direction: 'auto' });
      asking.store.reload();
      navigation.open('terminal.live', { sessionId });
    });
  };
}

/** With many agents left and right are too slow: their list, with its filter, as the desktop's "Change". */
function useAgentList(focused: boolean, { agents, experience }: Asking, pick: (id: string) => void): void {
  const { dialogs } = useShell();
  const choose = async (): Promise<void> => {
    const choices = agents.map(({ id, name }) => ({ id, title: name, detail: experienceNote(experience, id) }));
    const picked = await dialogs.pick({ title: 'Agent', choices });
    if (picked !== null) pick(picked);
  };
  useKeys(focused, agents.length > 1 ? [{ key: 'ctrl+o', label: 'agents', run: () => void choose() }] : []);
}

function Ask({ asking, focused }: Readonly<{ asking: Asking; focused: boolean }>): ReactNode {
  const { link, dialogs, navigation } = useShell();
  const busy = useBusy();
  const { values, keep } = useEdits({});
  const [ready, setReady] = useState(() => firstReady(asking.target));
  const [sending, setSending] = useState<Sending | null>(null);
  // A form keeps what was changed in it: after a pick from the list it is drawn anew.
  const [picks, setPicks] = useState(0);
  const reads = useReads(asking, values);
  const filled = filledOf(asking, values, { ready, reads });
  const send = useSend(asking, filled);
  const change = (all: FormValues, id: string): void => {
    keep(all, id);
    if (id === readyId(ready)) setReady(nextReady(ready, String(all[id]), filled.question.value));
    if (id === 'agent') setReady(nextReady(ready, '', filled.question.value));
  };
  useAgentList(focused && !sending, asking, (agent) => {
    change({ ...values, agent }, 'agent');
    setPicks((count) => count + 1);
  });
  const show = async (written: Written): Promise<void> => {
    const { agent, place } = filled;
    if (!agent) dialogs.notice(unusableAgent(asking.all, filled.wanted), 'error');
    else if (!written.question.trim()) dialogs.notice('Write your question.', 'error');
    else if (!place) dialogs.notice('Choose a folder', 'error');
    else await attempt(dialogs, async () => setSending({ preview: await previewAsk(link, written), agent, place, folder: fieldsOf(await link.request('get-effective-settings', place.projectPath)) }));
  };
  if (sending) {
    const may = permissionWords(sending.agent, sending.folder);
    return <Shown preview={sending.preview} readOnly={filled.readOnly} may={may} focused={focused} busy={busy.busy} send={() => void busy.run(() => send(sending))} edit={() => setSending(null)} />;
  }
  const { from } = filled.written;
  const unread = reads.about?.canRead === false ? `. ${UNREAD}` : '';
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      {from && reads.about ? <Message text={`About this session: ${plainText(reads.about.fromTitle)}${unread}`} /> : null}
      <Form key={picks} fields={fieldsOfAsk(asking, values, { ready, reads })} focused={focused} onChange={change} onSubmit={() => void busy.run(() => show(filled.written))} onCancel={() => navigation.close()} submitLabel="Preview" />
    </box>
  );
}

const NONE: Experience = {};

/** How many sessions of each agent changed the files of the session asked from; null while it is read. */
function useExperience(from: string): Experience | null {
  const loaded = useLoaded(`ask-experience:${from}`, async (link) => {
    if (!from || !link.has('get-agent-experience')) return NONE;
    const answer = await link.request('get-agent-experience', from);
    return 'error' in answer ? NONE : answer;
  });
  // What cannot be read leaves the agents in the user's order.
  return loaded.data ?? (loaded.error === null ? null : NONE);
}

export function AskView({ target, focused }: ViewProps): ReactNode {
  const loaded = useAgents();
  const store = useLiveSessions();
  const opened = target.focusOn ?? {};
  const experience = useExperience(opened['from'] ?? '');
  // Opened for something else, it starts over.
  const key = ['from', 'agent', 'text', 'question', 'action'].map((name) => opened[name]).join('\n');
  return (
    <State of={loaded}>
      {(rows) => {
        const agents = rows.filter(mayStartSessions);
        if (store.loading || !experience) return <Message text="Loading…" />;
        if (!agents.length) return <Message text="No agent can be asked yet: make one in Agents." />;
        return <Ask key={key} asking={{ agents: experiencedFirst(agents, experience), all: rows, store, target, experience }} focused={focused} />;
      }}
    </State>
  );
}

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Ask an agent": a question on a text, from the chat or written by hand. The masked text is shown before it goes, and
// the agent's session starts read-only unless the user says otherwise.
import type { AgentProfileRow } from '@axiboard/shared/agent-profile';
import { useState, type ReactNode } from 'react';
import type { ViewProps, ViewTarget } from '../../ui/contract';
import { useKeys, useShell } from '../../ui/hooks';
import { Form, Message, Scroll, State, type Field, type FormValues } from '../../ui/kit';
import { useLiveSessions, type LiveSessions } from '../../ui/live-sessions';
import { attempt, useBusy } from '../attempt';
import { mayStart, unusableAgent } from '../sessions/new-agent';
import { firstPlace, OTHER_PLACE, placeChoices, placesOf, type Place } from '../sessions/new-model';
import { useEdits } from '../sessions/options-form';
import { start, type Deps } from '../sessions/session-actions';
import { askSpec, destinationNote, maskedNote, previewAsk, type Preview, type Written } from './ask';
import { useAgents } from './data';

const textOf = (values: FormValues, id: string, otherwise = ''): string => {
  const value = values[id];
  return typeof value === 'string' ? value : otherwise;
};

interface Asking {
  readonly agents: readonly AgentProfileRow[];
  /** With the ones that cannot be asked, to say why. */
  readonly all: readonly AgentProfileRow[];
  readonly store: LiveSessions;
  readonly target: ViewTarget;
}

/** The folder of the session asked from, else the place picked in the form. */
function placeOf({ store, target }: Asking, values: FormValues): { place: Place | undefined; fields: Field[] } {
  const from = target.focusOn?.['from'];
  // An archived session is not in the lists: its folder is picked, as for a question from no session.
  const session = from ? store.folders.flatMap((folder) => folder.sessions).find((one) => one.sessionId === from) : undefined;
  if (session) {
    const { sessionId, projectPath, projectId, trackId } = session;
    return { place: { key: sessionId, label: '', hint: '', projectPath, ...(projectId ? { projectId } : {}), ...(trackId ? { trackId } : {}) }, fields: [] };
  }
  const places = placesOf(store.projects, store.folders, target);
  const key = textOf(values, 'place') || firstPlace(places, target);
  const place = places.find((one) => one.key === key);
  const folder = textOf(values, 'folder').trim();
  const typed: Field[] = key === OTHER_PLACE ? [{ kind: 'text', id: 'folder', label: 'Folder', value: folder, placeholder: '/path/to/folder' }] : [];
  const other = folder ? { key: OTHER_PLACE, label: '', hint: '', projectPath: folder } : undefined;
  return { place: place ?? other, fields: [{ kind: 'choice', id: 'place', label: 'Where', value: key, choices: placeChoices(places) }, ...typed] };
}

interface Filled {
  readonly agent: AgentProfileRow | undefined;
  /** The id of the agent meant, '' for the first. */
  readonly wanted: string;
  readonly written: Written;
  readonly readOnly: boolean;
}

/** What the user wrote, over what the view was opened with. */
function filledOf({ agents, target }: Asking, values: FormValues): Filled {
  const opened = target.focusOn ?? {};
  const wanted = textOf(values, 'agent', opened['agent']);
  // One asked for that cannot be asked is not replaced by another in silence.
  const agent = wanted ? agents.find((one) => one.id === wanted) : agents[0];
  const written = { profileId: agent?.id ?? '', question: textOf(values, 'question'), text: textOf(values, 'text', opened['text']), from: opened['from'] ?? null };
  return { agent, wanted, written, readOnly: values['readOnly'] !== false };
}

function fieldsOfAsk(agents: readonly AgentProfileRow[], { agent, written, readOnly }: Filled, where: readonly Field[]): Field[] {
  return [
    { kind: 'choice', id: 'agent', label: 'Agent', value: written.profileId, choices: agents.map((one) => ({ id: one.id, title: one.name })), help: agent?.role || undefined },
    { kind: 'text', id: 'question', label: 'Your question', value: written.question, multiline: true, placeholder: 'What can go wrong with this?' },
    { kind: 'text', id: 'text', label: 'Quoted text (optional)', value: written.text, multiline: true },
    ...where,
    { kind: 'switch', id: 'readOnly', label: 'Start it read-only', value: readOnly, help: 'With the CLI’s own mode: it helps, it is not a barrier.' },
  ];
}

function formOf(asking: Asking, values: FormValues) {
  const filled = filledOf(asking, values);
  const { place, fields: where } = placeOf(asking, values);
  return { ...filled, place, fields: fieldsOfAsk(asking.agents, filled, where) };
}

interface ShownProps {
  readonly preview: Preview;
  readonly readOnly: boolean;
  readonly focused: boolean;
  readonly busy: boolean;
  readonly send: () => void;
  readonly edit: () => void;
}

/** What goes, as it goes. */
function Shown({ preview, readOnly, focused, busy, send, edit }: Readonly<ShownProps>): ReactNode {
  useKeys(focused, [
    { key: 'return', label: 'ask', run: send },
    { key: 'ctrl+s', run: send },
    { key: 'escape', label: 'edit', run: edit },
  ]);
  const mode = readOnly ? 'It starts read-only.' : 'It may change files.';
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={busy ? 'Starting…' : `${destinationNote(preview)} ${mode}`} tone="accent" />
      <Message text={maskedNote(preview.masked)} tone="warning" />
      <Scroll focused={focused}>
        <text>{`Question: ${preview.question}`}</text>
        {preview.text ? <text>{`\nQuoted text:\n${preview.text}`}</text> : null}
      </Scroll>
    </box>
  );
}

function Ask({ asking, focused }: Readonly<{ asking: Asking; focused: boolean }>): ReactNode {
  const { link, dialogs, navigation } = useShell();
  const busy = useBusy();
  const { values, keep } = useEdits({});
  const [preview, setPreview] = useState<Preview | null>(null);
  const form = formOf(asking, values);
  const show = async (written: Written): Promise<void> => {
    if (!form.agent) dialogs.notice(unusableAgent(asking.all, form.wanted), 'error');
    else if (!written.question.trim()) dialogs.notice('Write your question.', 'error');
    else if (!form.place) dialogs.notice('Choose a folder', 'error');
    else await attempt(dialogs, async () => setPreview(await previewAsk(link, written)));
  };
  const send = async (): Promise<void> => {
    const { agent, place, readOnly } = form;
    if (!preview || !agent || !place || !(await mayStart({ link, dialogs }, { agent, place, runtime: agent.cli, readOnly }))) return;
    const deps: Deps = { link, dialogs, navigation, reload: () => undefined };
    await attempt(dialogs, async () => start(deps, await askSpec(link, preview, { place, readOnly }), 'Could not start the session'));
  };
  if (preview) return <Shown preview={preview} readOnly={form.readOnly} focused={focused} busy={busy.busy} send={() => void busy.run(send)} edit={() => setPreview(null)} />;
  return <Form fields={form.fields} focused={focused} onChange={keep} onSubmit={() => void busy.run(() => show(form.written))} onCancel={() => navigation.close()} submitLabel="Preview" />;
}

export function AskView({ target, focused }: ViewProps): ReactNode {
  const loaded = useAgents();
  const store = useLiveSessions();
  const key = `${target.focusOn?.['from'] ?? ''}\n${target.focusOn?.['agent'] ?? ''}\n${target.focusOn?.['text'] ?? ''}`;
  return (
    <State of={loaded}>
      {(rows) => {
        const agents = rows.filter((agent) => agent.status === 'active' && agent.approved);
        if (store.loading) return <Message text="Loading…" />;
        if (!agents.length) return <Message text="No agent can be asked yet: make one in Agents." />;
        return <Ask key={key} asking={{ agents, all: rows, store, target }} focused={focused} />;
      }}
    </State>
  );
}

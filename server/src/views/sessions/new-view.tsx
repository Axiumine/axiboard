// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "New session", and "Resume with options": where, with which CLI, its options and the first message.
import type { AgentProfileRow } from '@axiboard/shared/agent-profile';
import type { ClaudeAccount, Folder, Project } from '@axiboard/shared/remote/dto';
import type { Harness } from '@axiboard/shared/remote/dto-files';
import { sessionTitle, type Session } from '@axiboard/shared/session-rows';
import { useContext, type ReactNode } from 'react';
import { fieldsOf } from '../../../../src/common/unknown-values';
import type { ViewProps, ViewTarget } from '../../ui/contract';
import { useLoaded, useShell } from '../../ui/hooks';
import { Form, Message, State, type Field, type FormValues } from '../../ui/kit';
import { useLiveSessions } from '../../ui/live-sessions';
import { PreferencesContext } from '../../ui/preferences';
import { ask } from '../agents/data';
import { useBusy } from '../attempt';
import { afterStart, askedOptions } from '../terminal/after-start';
import { agentOptions, givenWith, mayStart, useAgentChoice, useStartNotes } from './new-agent';
import { firstPlace, newSpec, OTHER_PLACE, placeChoices, placesOf, type Place } from './new-model';
import { optionFields, optionsOf, scoped, unscoped, useEdits } from './options-form';
import { start, type Deps } from './session-actions';

interface Sources {
  readonly clis: readonly Harness[];
  readonly accounts: readonly ClaudeAccount[];
  readonly projects: readonly Project[];
  readonly folders: readonly Folder[];
  readonly agents: readonly AgentProfileRow[];
}

/** The CLIs that are on, and the accounts Claude can run with. */
function useSources() {
  return useLoaded('new-session', async (link) => {
    const [harnesses, accounts, agents] = await Promise.all([link.request('get-harnesses'), link.has('get-claude-accounts') ? link.request('get-claude-accounts') : null, link.has('get-agents') ? ask(link, 'get-agent-profiles') : []]);
    return { clis: harnesses.filter((one) => one.enabled), accounts: accounts?.accounts ?? [], agents };
  });
}

/** The folder's own defaults, for the options the form shows. */
function useDefaults(projectPath: string) {
  const loaded = useLoaded(`defaults:${projectPath}`, async (link) => (projectPath ? fieldsOf(await link.request('get-effective-settings', projectPath)) : {}));
  return loaded.data ?? {};
}

const textOf = (values: FormValues, id: string): string => String(values[id] ?? '');

/** The CLI the view was opened with. */
function askedFor({ focusOn }: ViewTarget): FormValues {
  const runtime = focusOn?.['runtime'];
  return runtime ? { runtime } : {};
}

/** The folder's defaults, with the Claude account and the options the view was opened for. */
function useGiven(projectPath: string, target: ViewTarget): Record<string, unknown> {
  const account = target.focusOn?.['account'];
  return { ...useDefaults(projectPath), ...askedOptions(target), ...(account ? { claudeConfigDir: account } : {}) };
}

function placeFields(sources: Sources, target: ViewTarget, values: FormValues): { fields: Field[]; place: Place; places: Place[] } {
  const places = placesOf(sources.projects, sources.folders, target);
  const key = textOf(values, 'place') || firstPlace(places, target);
  // A place that is gone from the lists, or another folder, is the one typed.
  const place = places.find((one) => one.key === key) ?? { key: OTHER_PLACE, label: '', hint: '', projectPath: textOf(values, 'folder').trim() };
  const fields: Field[] = [{ kind: 'choice', id: 'place', label: 'Where', value: key, choices: placeChoices(places) }];
  if (key === OTHER_PLACE) fields.push({ kind: 'text', id: 'folder', label: 'Folder', value: textOf(values, 'folder'), placeholder: '/path/to/folder' });
  return { fields, place, places };
}

/** An agent is not a plain terminal, and keeps its own CLI until the user picks another. */
function cliField(sources: Sources, runtime: string, agent: AgentProfileRow | undefined): Field {
  const terminal = agent ? [] : [{ id: 'terminal', title: 'Terminal' }];
  const choices = [...sources.clis.map(({ id, label }) => ({ id, title: label })), ...terminal];
  return { kind: 'choice', id: agent ? `runtime:${agent.id}` : 'runtime', label: 'With', value: runtime, choices };
}

/** The CLI picked for this agent, or for none; else the agent's own, else the first one. */
const runtimeOf = (sources: Sources, values: FormValues, agent: AgentProfileRow | undefined): string => textOf(values, agent ? `runtime:${agent.id}` : 'runtime') || (agent?.cli ?? sources.clis[0]?.id ?? 'terminal');

const promptOf = (values: FormValues, { focusOn }: ViewTarget): string => (typeof values['prompt'] === 'string' ? values['prompt'] : (focusOn?.['prompt'] ?? ''));

/** What the form holds: where, which agent, with which CLI, and that CLI's options. */
function useNewForm(target: ViewTarget, sources: Sources) {
  // Another view may ask for a CLI and a Claude account: Usage does, to sign an account in.
  const { values, keep } = useEdits(askedFor(target));
  const { fields: where, place } = placeFields(sources, target, values);
  const { field: agentField, agent, problem } = useAgentChoice(sources.agents, { values, focusOn: target.focusOn }, place);
  const runtime = runtimeOf(sources, values, agent);
  const given = givenWith(useGiven(place.projectPath, target), agent, runtime);
  const shape = { accounts: sources.accounts };
  // The options are of this CLI in this folder, for this agent: another has its own.
  const scope = `${runtime}:${textOf(values, 'place')}:${agent?.id ?? ''}`;
  const prompt = promptOf(values, target);
  const fields: Field[] = [...where, ...(agentField ? [agentField] : []), cliField(sources, runtime, agent)];
  if (runtime !== 'terminal') {
    fields.push({ kind: 'text', id: 'prompt', label: 'First message (optional)', value: prompt, multiline: true, placeholder: 'What should it work on?' });
    fields.push(...scoped(scope, optionFields(runtime, { ...given, ...unscoped(scope, values) }, shape)));
  }
  /** The options to launch with: of an agent, only it and what the user changed. */
  const optionsFor = (filled: FormValues): Record<string, unknown> => {
    const options = optionsOf(runtime, unscoped(scope, filled), given, shape);
    return agent ? agentOptions(agent.id, options, unscoped(scope, values)) : options;
  };
  return { fields, keep, place, runtime, agent, problem, prompt, optionsFor, account: unscoped(scope, values)['claudeConfigDir'] };
}

function NewForm({ target, focused, sources }: Readonly<ViewProps & { sources: Sources }>): ReactNode {
  const { link, dialogs, navigation } = useShell();
  const preferences = useContext(PreferencesContext);
  const starting = useBusy();
  const form = useNewForm(target, sources);
  const { place, runtime, agent, prompt } = form;
  const notes = useStartNotes(agent, place, runtime);
  const submit = async (filled: FormValues): Promise<void> => {
    if (form.problem) {
      dialogs.notice(form.problem, 'error');
      return;
    }
    if (!place.projectPath) {
      dialogs.notice('Choose a folder', 'error');
      return;
    }
    if (agent && !(await mayStart({ link, dialogs }, { agent, place, runtime, account: form.account }))) return;
    const file = target.focusOn?.['planFile'];
    const planItem = file ? { file, itemText: target.focusOn['planText'] ?? '' } : undefined;
    const deps: Deps = { link, dialogs, navigation: afterStart(navigation, preferences, target), reload: () => undefined };
    await start(deps, newSpec({ place, runtime, options: form.optionsFor(filled), prompt, planItem }), 'Could not start the session');
  };
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      {starting.busy ? <Message text="Starting…" tone="info" /> : null}
      {form.problem ? <Message text={form.problem} tone="danger" /> : null}
      {notes.text ? <Message text={notes.text} tone={notes.stopped ? 'danger' : 'muted'} /> : null}
      <Form fields={form.fields} focused={focused} onChange={form.keep} onSubmit={(filled) => void starting.run(() => submit(filled))} onCancel={() => navigation.close()} submitLabel="Start" />
    </box>
  );
}

/** "Resume with options": the options only, for the session's own CLI and folder. */
function ResumeForm({ target, focused, session, accounts }: Readonly<ViewProps & { session: Session; accounts: readonly ClaudeAccount[] }>): ReactNode {
  const { link, dialogs, navigation } = useShell();
  const preferences = useContext(PreferencesContext);
  const starting = useBusy();
  const { values, keep } = useEdits();
  const runtime = session.runtime || 'claude';
  const defaults = useDefaults(session.projectPath);
  const shape = { resume: true, accounts };
  const submit = async (filled: FormValues): Promise<void> => {
    const deps: Deps = { link, dialogs, navigation: afterStart(navigation, preferences, target), reload: () => undefined };
    await start(deps, { mode: 'resume', sessionId: session.sessionId, options: optionsOf(runtime, filled, defaults, shape) }, 'Could not start the session');
  };
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={`Resume with options: ${sessionTitle(session)}`} />
      {starting.busy ? <Message text="Starting…" tone="info" /> : null}
      <Form fields={optionFields(runtime, { ...defaults, ...values }, shape)} focused={focused} onChange={keep} onSubmit={(filled) => void starting.run(() => submit(filled))} onCancel={() => navigation.close()} submitLabel="Resume" />
    </box>
  );
}

export function NewSessionView(props: ViewProps): ReactNode {
  const loaded = useSources();
  const store = useLiveSessions();
  const resumed = props.target.focusOn?.['resume'];
  const session = store.folders.flatMap((folder) => folder.sessions).find((one) => one.sessionId === resumed);
  return (
    <State of={loaded}>
      {(sources) => {
        if (store.loading) return <Message text="Loading…" />;
        if (!resumed) return <NewForm {...props} sources={{ ...sources, projects: store.projects, folders: store.folders }} />;
        return session ? <ResumeForm {...props} session={session} accounts={sources.accounts} /> : <Message text="That session is no longer there" />;
      }}
    </State>
  );
}

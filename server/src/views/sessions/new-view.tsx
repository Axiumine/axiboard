// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "New session", and "Resume with options": where, with which CLI, its options and the first message. A CLI the user added
// is among them and takes the folder alone: Axiboard only starts it.
import type { AgentProfileRow } from '@axiboard/shared/agent-profile';
import type { OtherCli } from '@axiboard/shared/other-cli';
import type { ClaudeAccount, Folder, Project } from '@axiboard/shared/remote/dto';
import type { Harness } from '@axiboard/shared/remote/dto-files';
import { sessionTitle, shortProjectPath, type Session } from '@axiboard/shared/session-rows';
import { isAbsolute } from 'node:path';
import { useContext, useState, type ReactNode } from 'react';
import { START_ONLY, START_ONLY_MEANS, type SavedCli } from '../../../../src/common/other-clis';
import { fieldsOf } from '../../../../src/common/unknown-values';
import type { ViewProps, ViewTarget } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { Form, Message, State, type Field, type FormValues } from '../../ui/kit';
import { useLiveSessions } from '../../ui/live-sessions';
import { plainText } from '../../ui/plain-text';
import { PreferencesContext } from '../../ui/preferences';
import { ask } from '../agents/data';
import { useBusy } from '../attempt';
import { afterStart, askedOptions } from '../terminal/after-start';
import { CliProblem } from './cli-check';
import { useCodexModels } from './codex-models';
import { pickFolder } from './folder-picker';
import { useFirstMessage, type Writing } from './new-actions';
import { agentOptions, givenWith, mayStart, useAgentChoice, useStartNotes } from './new-agent';
import { firstPlace, newSpec, OTHER_PLACE, placeChoices, placesOf, type Place } from './new-model';
import { editedOptions, formFields, optionsOf, optionsProblem, scoped, unscoped, useEdits } from './options-form';
import { OTHER_EVENTS, readOtherClis } from './other-clis';
import { resume, start, startOtherCli, type Deps } from './session-actions';
import { useSession } from './session-front';

interface Sources {
  readonly clis: readonly Harness[];
  readonly accounts: readonly ClaudeAccount[];
  readonly projects: readonly Project[];
  readonly folders: readonly Folder[];
  readonly agents: readonly AgentProfileRow[];
  /** The CLIs the user added. */
  readonly others: readonly SavedCli[];
}

/** The CLIs that are on, and the accounts Claude can run with. */
function useSources() {
  return useLoaded(
    'new-session',
    async (link) => {
      const [harnesses, accounts, agents, others] = await Promise.all([link.request('get-harnesses'), link.has('get-claude-accounts') ? link.request('get-claude-accounts') : null, link.has('get-agents') ? ask(link, 'get-agent-profiles') : [], readOtherClis(link)]);
      return { clis: harnesses.filter((one) => one.enabled), accounts: accounts?.accounts ?? [], agents, others };
    },
    ['claude-accounts-changed', ...OTHER_EVENTS],
  );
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

/** "Another folder": the path written, or walked to. A walk gives the field a new id, so that it shows what was found. */
function useTypedFolder(values: FormValues) {
  const [walked, setWalked] = useState({ at: 0, path: '' });
  const id = `folder:${walked.at}`;
  const typed = values[id];
  const take = (path: string): void => setWalked((was) => ({ at: was.at + 1, path }));
  return { id, path: typeof typed === 'string' ? typed : walked.path, take };
}

type Typed = ReturnType<typeof useTypedFolder>;

function useBrowseKey(active: boolean, folder: Typed): void {
  const { link, dialogs } = useShell();
  const browse = async (): Promise<void> => {
    const picked = await pickFolder(link, dialogs, isAbsolute(folder.path) ? folder.path : undefined);
    if (picked !== null) folder.take(picked);
  };
  useKeys(active, [{ key: 'ctrl+o', label: 'browse folders', run: () => void browse() }]);
}

function placeFields(sources: Sources, target: ViewTarget, { values, folder }: { values: FormValues; folder: Typed }): { fields: Field[]; place: Place } {
  const places = placesOf(sources.projects, sources.folders, target);
  const key = textOf(values, 'place') || firstPlace(places, target);
  // A place that is gone from the lists, or another folder, is the one typed.
  const place = places.find((one) => one.key === key) ?? { key: OTHER_PLACE, label: '', hint: '', projectPath: folder.path.trim() };
  const fields: Field[] = [{ kind: 'choice', id: 'place', label: 'Where', value: key, choices: placeChoices(places) }];
  if (key === OTHER_PLACE) fields.push({ kind: 'text', id: folder.id, label: 'Folder', value: folder.path, placeholder: '/path/to/folder', help: 'ctrl+o walks the folders' });
  return { fields, place };
}

/** In the choice of what to start with, before the id of a CLI the user added. */
const OTHER = 'other:';

/** The CLI of the user's the form is on. One removed meanwhile is still asked for, and the computer says why not. */
function otherOf({ others }: Sources, runtime: string): OtherCli | null {
  if (!runtime.startsWith(OTHER)) return null;
  const id = runtime.slice(OTHER.length);
  return { id, name: others.find((one) => one.id === id)?.name ?? 'Removed CLI' };
}

/** The CLIs the user added, and the one the form is on, by its name, once it was removed. */
function otherChoices({ others }: Sources, on: OtherCli | null): { id: string; title: string }[] {
  const saved = others.map(({ id, name }) => ({ id: `${OTHER}${id}`, title: `${plainText(name)} (${START_ONLY})` }));
  if (!on || others.some(({ id }) => id === on.id)) return saved;
  return [...saved, { id: `${OTHER}${on.id}`, title: on.name }];
}

/** An agent is not a plain terminal nor a CLI the user added, and keeps its own CLI until the user picks another. */
function cliField(sources: Sources, runtime: string, { agent, other }: { agent: AgentProfileRow | undefined; other: OtherCli | null }): Field {
  const plain = agent ? [] : [...otherChoices(sources, other), { id: 'terminal', title: 'Terminal' }];
  const choices = [...sources.clis.map(({ id, label }) => ({ id, title: label })), ...plain];
  return { kind: 'choice', id: agent ? `runtime:${agent.id}` : 'runtime', label: 'With', value: runtime, choices };
}

/** The CLI picked for this agent, or for none; else the agent's own, else the first one. */
const runtimeOf = (sources: Sources, values: FormValues, agent: AgentProfileRow | undefined): string => textOf(values, agent ? `runtime:${agent.id}` : 'runtime') || (agent?.cli ?? sources.clis[0]?.id ?? 'terminal');

/** What was written for the action picked, else what it writes, else what the view was opened with. */
function promptOf(values: FormValues, { focusOn }: ViewTarget, { id, written }: Writing): string {
  const typed = values[id];
  if (typeof typed === 'string') return typed;
  return written ?? focusOn?.['prompt'] ?? '';
}

function messageFields(writing: Writing, prompt: string): Field[] {
  const message: Field = { kind: 'text', id: writing.id, label: 'First message (optional)', value: prompt, multiline: true, placeholder: 'What should it work on?' };
  return writing.field ? [writing.field, message] : [message];
}

/** What the form holds: where, which agent, with which CLI, and that CLI's options. */
function useNewForm(target: ViewTarget, sources: Sources) {
  // Another view may ask for a CLI and a Claude account: Usage does, to sign an account in.
  const { values, keep } = useEdits(askedFor(target));
  const folder = useTypedFolder(values);
  const { fields: where, place } = placeFields(sources, target, { values, folder });
  const { field: agentField, agent, problem } = useAgentChoice(sources.agents, { values, focusOn: target.focusOn }, place);
  const agentId = agent?.id ?? '';
  const runtime = runtimeOf(sources, values, agent);
  const other = otherOf(sources, runtime);
  const given = givenWith(useGiven(place.projectPath, target), agent, runtime);
  const shape = { accounts: sources.accounts, codex: useCodexModels() };
  // The options are of this CLI in this folder, for this agent: another has its own.
  const scope = `${runtime}:${textOf(values, 'place')}:${agentId}`;
  const writing = useFirstMessage({ agentId, picked: textOf(values, `action:${agentId}`), place, projects: sources.projects });
  const prompt = promptOf(values, target, writing);
  const fields: Field[] = [...where, ...(agentField ? [agentField] : []), cliField(sources, runtime, { agent, other })];
  if (runtime !== 'terminal' && !other) fields.push(...messageFields(writing, prompt), ...scoped(scope, formFields(runtime, { given, own: unscoped(scope, values), shape })));
  /** The options to launch with: of an agent, only it and what the user changed. */
  const optionsFor = (filled: FormValues): Record<string, unknown> => {
    const options = optionsOf(runtime, unscoped(scope, filled), given, shape);
    return agent ? agentOptions(agent.id, options, editedOptions(runtime, { given, own: unscoped(scope, values), codex: shape.codex })) : options;
  };
  return { fields, keep, folder, place, runtime, other, agent, problem, prompt, optionsFor, account: unscoped(scope, values)['claudeConfigDir'] };
}

type NewSession = ReturnType<typeof useNewForm>;

/** Why it does not start; '' when it does. */
function refusalOf({ problem, place, runtime }: NewSession, options: Record<string, unknown>): string {
  if (problem) return problem;
  return place.projectPath ? optionsProblem(runtime, options) : 'Choose a folder';
}

/** As the desktop's dialog heads it. */
function headingOf({ agent, runtime, other, place }: NewSession, clis: readonly Harness[]): string {
  const cli = other ? plainText(other.name) : (clis.find((one) => one.id === runtime)?.label ?? 'Terminal');
  return [agent ? 'New session' : `New ${cli} Session`, shortProjectPath(place.projectPath)].filter(Boolean).join(' — ');
}

/** The line of the plan or the todos it was asked for. A launch may not name a pull request to file under (remote-launch-checks.ts of src/main): it starts unfiled. */
function planItemOf({ focusOn }: ViewTarget) {
  const file = focusOn?.['planFile'];
  return file && file !== 'github-pulls' ? { file, itemText: focusOn['planText'] ?? '' } : undefined;
}

function useSubmit(target: ViewTarget, form: NewSession): (filled: FormValues) => Promise<void> {
  const { link, dialogs, navigation } = useShell();
  const preferences = useContext(PreferencesContext);
  return async (filled) => {
    const { place, runtime, other, agent, prompt } = form;
    // A CLI the user added takes no options, no first message and no line of the plan.
    const options = other ? {} : form.optionsFor(filled);
    const refused = refusalOf(form, options);
    if (refused) {
      dialogs.notice(refused, 'error');
      return;
    }
    if (agent && !(await mayStart({ link, dialogs }, { agent, place, runtime, account: form.account }))) return;
    const planItem = planItemOf(target);
    const deps: Deps = { link, dialogs, navigation: afterStart(navigation, preferences, target), reload: () => undefined, preferences };
    if (other) await startOtherCli(deps, other, place);
    else await start(deps, newSpec({ place, runtime, options, prompt, planItem }), 'Could not start the session');
  };
}

function NewForm({ target, focused, sources }: Readonly<ViewProps & { sources: Sources }>): ReactNode {
  const { navigation } = useShell();
  const starting = useBusy();
  const form = useNewForm(target, sources);
  const notes = useStartNotes(form.agent, form.place, form.runtime);
  const submit = useSubmit(target, form);
  useBrowseKey(focused && form.place.key === OTHER_PLACE, form.folder);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={headingOf(form, sources.clis)} tone="accent" />
      {starting.busy ? <Message text="Starting…" tone="info" /> : null}
      {form.problem ? <Message text={form.problem} tone="danger" /> : null}
      <CliProblem runtime={form.runtime} />
      {form.other ? <Message text={START_ONLY_MEANS} /> : null}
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
  const shape = { resume: true, accounts, codex: useCodexModels() };
  const submit = async (filled: FormValues): Promise<void> => {
    const options = optionsOf(runtime, filled, defaults, shape);
    const deps: Deps = { link, dialogs, navigation: afterStart(navigation, preferences, target), reload: () => undefined, preferences };
    await resume(deps, session, options);
  };
  const fields = formFields(runtime, { given: defaults, own: values, shape });
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={`Resume with options: ${sessionTitle(session)}`} />
      {starting.busy ? <Message text="Starting…" tone="info" /> : null}
      <Form fields={fields} focused={focused} onChange={keep} onSubmit={(filled) => void starting.run(() => submit(filled))} onCancel={() => navigation.close()} submitLabel={session.archived ? 'Unarchive & resume' : 'Resume'} />
    </box>
  );
}

export function NewSessionView(props: ViewProps): ReactNode {
  const loaded = useSources();
  const store = useLiveSessions();
  const resumed = props.target.focusOn?.['resume'] ?? '';
  // An archived one is in no list the shell reads.
  const { session, reading } = useSession(store, resumed);
  return (
    <State of={loaded}>
      {(sources) => {
        if (store.loading || reading) return <Message text="Loading…" />;
        if (!resumed) return <NewForm {...props} sources={{ ...sources, projects: store.projects, folders: store.folders }} />;
        return session ? <ResumeForm {...props} session={session} accounts={sources.accounts} /> : <Message text="That session is no longer there" />;
      }}
    </State>
  );
}

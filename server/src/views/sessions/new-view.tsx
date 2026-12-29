// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "New session", and "Resume with options": where, with which CLI, its options and the first message.
import type { ClaudeAccount, Folder, Project } from '@axiboard/shared/remote/dto';
import type { Harness } from '@axiboard/shared/remote/dto-files';
import { sessionTitle, type Session } from '@axiboard/shared/session-rows';
import type { ReactNode } from 'react';
import { fieldsOf } from '../../../../src/common/unknown-values';
import type { ViewProps, ViewTarget } from '../../ui/contract';
import { useLoaded, useShell } from '../../ui/hooks';
import { Form, Message, State, type Field, type FormValues } from '../../ui/kit';
import { useLiveSessions } from '../../ui/live-sessions';
import { useBusy } from '../attempt';
import { firstPlace, newSpec, OTHER_PLACE, placeChoices, placesOf, type Place } from './new-model';
import { optionFields, optionsOf, scoped, unscoped, useEdits } from './options-form';
import { start, type Deps } from './session-actions';

interface Sources {
  readonly clis: readonly Harness[];
  readonly accounts: readonly ClaudeAccount[];
  readonly projects: readonly Project[];
  readonly folders: readonly Folder[];
}

/** The CLIs that are on, and the accounts Claude can run with. */
function useSources() {
  return useLoaded('new-session', async (link) => {
    const [harnesses, accounts] = await Promise.all([link.request('get-harnesses'), link.has('get-claude-accounts') ? link.request('get-claude-accounts') : null]);
    return { clis: harnesses.filter((one) => one.enabled), accounts: accounts?.accounts ?? [] };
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

/** The folder's defaults, with the Claude account the view was opened for. */
function useGiven(projectPath: string, { focusOn }: ViewTarget): Record<string, unknown> {
  const account = focusOn?.['account'];
  return { ...useDefaults(projectPath), ...(account ? { claudeConfigDir: account } : {}) };
}

function placeFields(sources: Sources, target: ViewTarget, values: FormValues): { fields: Field[]; place: Place; places: Place[] } {
  const places = placesOf(sources.projects, sources.folders, target);
  const key = textOf(values, 'place') || firstPlace(places, target);
  const other = { key: OTHER_PLACE, label: '', hint: '', projectPath: textOf(values, 'folder').trim() };
  // A place that is gone from the lists, or another folder, is the one typed.
  const [place = other] = places.filter((one) => one.key === key);
  const fields: Field[] = [{ kind: 'choice', id: 'place', label: 'Where', value: key, choices: placeChoices(places) }];
  if (key === OTHER_PLACE) fields.push({ kind: 'text', id: 'folder', label: 'Folder', value: textOf(values, 'folder'), placeholder: '/path/to/folder' });
  return { fields, place, places };
}

function cliField(sources: Sources, runtime: string): Field {
  const choices = [...sources.clis.map(({ id, label }) => ({ id, title: label })), { id: 'terminal', title: 'Terminal' }];
  return { kind: 'choice', id: 'runtime', label: 'With', value: runtime, choices };
}

function NewForm({ target, focused, sources }: Readonly<ViewProps & { sources: Sources }>): ReactNode {
  const { link, dialogs, navigation } = useShell();
  const starting = useBusy();
  // Another view may ask for a CLI and a Claude account: Usage does, to sign an account in.
  const { values, keep } = useEdits(askedFor(target));
  const { fields: where, place } = placeFields(sources, target, values);
  const runtime = textOf(values, 'runtime') || (sources.clis[0]?.id ?? 'terminal');
  const given = useGiven(place.projectPath, target);
  const shape = { accounts: sources.accounts };
  // The options are of this CLI in this folder: another has its own.
  const scope = `${runtime}:${textOf(values, 'place')}`;
  const prompt = typeof values['prompt'] === 'string' ? values['prompt'] : (target.focusOn?.['prompt'] ?? '');
  const fields: Field[] = [...where, cliField(sources, runtime)];
  if (runtime !== 'terminal') {
    fields.push({ kind: 'text', id: 'prompt', label: 'First message (optional)', value: prompt, multiline: true, placeholder: 'What should it work on?' });
    fields.push(...scoped(scope, optionFields(runtime, { ...given, ...unscoped(scope, values) }, shape)));
  }
  const submit = async (filled: FormValues): Promise<void> => {
    if (!place.projectPath) {
      dialogs.notice('Choose a folder', 'error');
      return;
    }
    const file = target.focusOn?.['planFile'];
    const planItem = file ? { file, itemText: target.focusOn['planText'] ?? '' } : undefined;
    const deps: Deps = { link, dialogs, navigation, reload: () => undefined };
    await start(deps, newSpec({ place, runtime, options: optionsOf(runtime, unscoped(scope, filled), given, shape), prompt, planItem }), 'Could not start the session');
  };
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      {starting.busy ? <Message text="Starting…" tone="info" /> : null}
      <Form fields={fields} focused={focused} onChange={keep} onSubmit={(filled) => void starting.run(() => submit(filled))} onCancel={() => navigation.close()} submitLabel="Start" />
    </box>
  );
}

/** "Resume with options": the options only, for the session's own CLI and folder. */
function ResumeForm({ focused, session, accounts }: Readonly<{ focused: boolean; session: Session; accounts: readonly ClaudeAccount[] }>): ReactNode {
  const { link, dialogs, navigation } = useShell();
  const starting = useBusy();
  const { values, keep } = useEdits();
  const runtime = session.runtime || 'claude';
  const defaults = useDefaults(session.projectPath);
  const shape = { resume: true, accounts };
  const submit = async (filled: FormValues): Promise<void> => {
    const deps: Deps = { link, dialogs, navigation, reload: () => undefined };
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
        return session ? <ResumeForm focused={props.focused} session={session} accounts={sources.accounts} /> : <Message text="That session is no longer there" />;
      }}
    </State>
  );
}

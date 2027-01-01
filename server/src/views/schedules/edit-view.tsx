// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A new scheduled task for a project or a folder, or one to change, with what the desktop's dialog has.
import { useState, type ReactNode } from 'react';
import { TEMPLATES } from '@axiboard/shared/schedule-templates';
import type { KeyBinding, ViewProps } from '../../ui/contract';
import { useKeys, useLoaded, useShell, useUnsaved } from '../../ui/hooks';
import { Form, Message, State, type FormValues } from '../../ui/kit';
import { CliProblem } from '../sessions/cli-check';
import { useActionPrompts } from './action-prompts';
import { agentCli, agentField, agentToSave } from './agent';
import { draftFields } from './draft';
import { cliChoices, placeChoices, readEditor, type EditorData } from './editor-data';
import { saveSchedule, testCheck, type Place } from './save-schedule';
import { onceNote } from './schedules-data';
import { configsOf, readSession, sessionFields, type SessionContext } from './session-settings';
import { useDraft, type Draft } from './use-draft';
import { projectOf } from '../../ui/target';

/** The session settings of where the form's task would run: read again when that changes. */
function useSession(data: EditorData, { values }: Draft) {
  const { project, cwd } = data;
  const place = { ...(project ? { projectId: project.id, trackId: String(values.trackId || '') || null } : { cwd }), cli: String(values.cli || '') || agentCli(data, values) };
  const read = useLoaded(JSON.stringify(place), (link) => readSession(link, place));
  return { place, read };
}

function useTemplates(focused: boolean, draft: Draft): KeyBinding[] {
  const { dialogs } = useShell();
  const pick = async (): Promise<void> => {
    const id = await dialogs.pick({ title: 'Start from a template', choices: TEMPLATES.map((template) => ({ id: template.id, title: template.name })) });
    const template = TEMPLATES.find((one) => one.id === id);
    if (template) draft.fill(template);
  };
  return focused ? [{ key: 'ctrl+p', label: 'template', run: () => void pick() }] : [];
}

/** Save, then back to where the user came from. */
function useSave(data: EditorData, draft: Draft, session: SessionContext | undefined) {
  const { existing, project, cwd } = data;
  const { link, dialogs, navigation } = useShell();
  const saved = useUnsaved(draft.dirty ? 'the scheduled task you are writing' : null);
  return async (values: FormValues): Promise<void> => {
    const all = { ...draft.values, ...values };
    const place: Place = project ? { projectId: project.id } : { cwd };
    const configs = configsOf(session, existing?.sessionConfig ?? {}, all);
    const done = await saveSchedule({ link, dialogs }, { existing, values: all, timingChanged: draft.timingChanged, canTest: link.has('test-schedule-check'), configs, place, agent: agentToSave(data, all) });
    if (!done) return;
    saved();
    navigation.close();
  };
}

/** Test check: what the line under the title says, and the key that runs it. */
function useCheck({ existing }: EditorData, draft: Draft, place: Record<string, unknown>): { checked: string; keys: KeyBinding[] } {
  const { link, dialogs } = useShell();
  const [checked, setChecked] = useState('');
  const run = async (): Promise<void> => {
    setChecked('Checking…');
    const answer = await testCheck({ link, dialogs }, draft.values, { ...place, ...(existing ? { scheduleId: existing.id } : {}) });
    setChecked(answer ?? '');
  };
  const testable = link.has('test-schedule-check') && draft.values.conditional === 'changed' && draft.values.every !== 'once';
  return { checked, keys: testable ? [{ key: 'ctrl+t', label: 'test check', run: () => void run() }] : [] };
}

function titleOf({ existing, project, cwd }: EditorData): string {
  const what = existing ? 'Edit schedule' : 'New schedule';
  const where = project ? project.name : `In ${cwd ?? ''}`;
  return `${what} · ${where}`;
}

function EditForm({ data, focused }: Readonly<{ data: EditorData; focused: boolean }>): ReactNode {
  const { link, navigation } = useShell();
  const { existing } = data;
  const canTest = link.has('test-schedule-check');
  const draft = useDraft(existing, canTest, data.first);
  const { place, read } = useSession(data, draft);
  const save = useSave(data, draft, read.data);
  const check = useCheck(data, draft, place);
  const templates = useTemplates(focused && !existing, draft);
  const actions = useActionPrompts(focused, data, draft);
  useKeys(focused, [...templates, ...check.keys, ...actions]);
  const over = existing ? onceNote(existing) : null;
  const session = sessionFields(read.data, existing?.sessionConfig ?? {}, draft.values);
  const fields = draftFields(draft.values, { existing, canTest, places: placeChoices(data), clis: cliChoices(data), agent: agentField(data, draft.values), session });
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={titleOf(data)} tone="accent" />
      {over ? <Message text={over} tone="info" /> : null}
      {read.error ? <Message text={read.error} tone="warning" /> : null}
      <CliProblem runtime={place.cli ?? ''} />
      {check.checked ? <Message text={check.checked} tone="info" /> : null}
      <Form key={draft.version} fields={fields} focused={focused} onChange={draft.change} onSubmit={(values) => void save(values)} onCancel={() => navigation.close()} submitLabel="Save" />
    </box>
  );
}

export function EditScheduleView({ target, focused }: ViewProps): ReactNode {
  const key = `${projectOf(target)}\n${target.focusOn?.id ?? ''}\n${target.focusOn?.cwd ?? ''}\n${target.focusOn?.agent ?? ''}`;
  const data = useLoaded(key, (link) => readEditor(link, target));
  return <State of={data}>{(editor) => <EditForm key={key} data={editor} focused={focused} />}</State>;
}

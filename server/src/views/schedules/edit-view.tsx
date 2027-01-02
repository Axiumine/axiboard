// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A new scheduled task for a project or a folder, or one to change, with what the desktop's dialog has.
import { useRef, useState, type ReactNode } from 'react';
import { shortProjectPath } from '@axiboard/shared/session-rows';
import type { Schedule } from '@axiboard/shared/remote/dto';
import { askingModeNote, bypassNote } from '@axiboard/shared/start-permissions';
import { attempt } from '../../ui/attempt';
import type { KeyBinding, ViewProps } from '../../ui/contract';
import { useKeys, useLoaded, useShell, useUnsaved } from '../../ui/hooks';
import { act, Form, Message, plainText, State, type FormValues } from '../../ui/kit';
import { CliProblem } from '../sessions/cli-check';
import { useActionPrompts } from './action-prompts';
import { agentCli, agentField, agentToSave } from './agent';
import { conditionOf } from './condition';
import { draftFields, timingOf } from './draft';
import { cliChoices, placeChoices, readEditor, type EditorData } from './editor-data';
import { lastRunLabel, nextRunLabel } from './runs';
import { saveSchedule, testCheck, type Place } from './save-schedule';
import { askDelete, onceNote } from './schedules-data';
import { startAsked } from './start-asked';
import { configsOf, readSession, sessionFields, type SessionContext } from './session-settings';
import { useDraft, type Draft } from './use-draft';
import { useTemplates, type Templates } from './use-templates';
import { projectOf } from '../../ui/target';

/** Where another mode is chosen, when it is not the agent's. */
const MODE_HINT = 'Choose another mode for this task under Customize session settings.';

/** The session settings of where the form's task would run: read again when that changes. */
function useSession(data: EditorData, { values }: Draft) {
  const { project, cwd } = data;
  const place = { ...(project ? { projectId: project.id, trackId: String(values.trackId || '') || null } : { cwd }), cli: String(values.cli || '') || agentCli(data, values) };
  const read = useLoaded(JSON.stringify(place), (link) => readSession(link, place));
  return { place, read };
}

/** Save, then back to where the user came from. */
function useSave(data: EditorData, draft: Draft, session: SessionContext | undefined, checking: boolean) {
  const { existing, project, cwd } = data;
  const { link, dialogs } = useShell();
  const busy = useRef(false);
  return async (values: FormValues, leave: () => void): Promise<void> => {
    // As the desktop's button, which waits: a condition that cannot be read there would never start the task.
    if (checking) {
      dialogs.notice('Checking what can be watched here: save once it is done.');
      return;
    }
    // A second ctrl+s while the computer takes the task would make a second one.
    if (busy.current) return;
    busy.current = true;
    const all = { ...draft.values, ...values };
    const place: Place = project ? { projectId: project.id } : { cwd };
    const configs = configsOf(session, existing?.sessionConfig ?? {}, all);
    const canTest = link.has('test-schedule-check') && !data.conditionsOff;
    const done = await saveSchedule({ link, dialogs }, { existing, values: all, timingChanged: draft.timingChanged, canTest, configs, place, agent: agentToSave(data, all) });
    busy.current = false;
    if (done) leave();
  };
}

/** Test check: what it said last, gone as soon as what it tested changes, and the key that runs it. */
function useCheck({ existing, conditionsOff }: EditorData, draft: Draft, place: Record<string, unknown>): { checked: string; keys: KeyBinding[] } {
  const { link, dialogs } = useShell();
  const [checked, setChecked] = useState({ of: '', text: '' });
  const { conditional, commits, checks, pulls, command, every } = draft.values;
  const of = JSON.stringify([place, conditional, commits, checks, pulls, command]);
  const run = async (): Promise<void> => {
    setChecked({ of, text: 'Checking…' });
    const answer = await testCheck({ link, dialogs }, draft.values, { ...place, ...(existing ? { scheduleId: existing.id } : {}) });
    setChecked({ of, text: answer ?? '' });
  };
  const testable = link.has('test-schedule-check') && !conditionsOff && conditional === 'changed' && every !== 'once';
  return { checked: checked.of === of ? checked.text : '', keys: testable ? [{ key: 'ctrl+t', label: 'test check', run: () => void run() }] : [] };
}

/** Whether what starts the task, and its session then reads, can be written by others: a pull request, or what a command prints. */
function startsFromOthers(values: FormValues, canTest: boolean): boolean {
  // A computer that cannot test a condition takes none, and a task that starts once waits for its time alone.
  const wanted = canTest && values['every'] !== 'once' ? conditionOf(values).condition : null;
  return !!wanted && (wanted.pulls || !!wanted.command?.trim());
}

/** What the form says of how the task would start: when Claude would stop to ask, and when nothing would stop it. */
function permissionNotes(data: EditorData, values: FormValues, session: SessionContext | undefined, canTest: boolean): string[] {
  const start = startAsked(data, values, session, configsOf(session, data.existing?.sessionConfig ?? {}, values));
  if (!start) return [];
  return [askingModeNote(start, MODE_HINT), bypassNote(start, startsFromOthers(values, canTest))].flatMap((note) => note ?? []);
}

/** The dialog's Delete, of a task that is there. */
function useDelete(focused: boolean, existing: Schedule | undefined, leave: () => void): KeyBinding[] {
  const { link, dialogs } = useShell();
  if (!focused || !existing) return [];
  const remove = async (): Promise<void> => {
    if ((await askDelete(dialogs, existing)) && (await attempt(dialogs, () => act(link, 'delete-schedule', existing.id)))) leave();
  };
  return [{ key: 'ctrl+x', label: 'delete', run: () => void remove() }];
}

function titleOf({ existing, project, cwd }: EditorData): string {
  const what = existing ? 'Edit scheduled task' : 'New scheduled task';
  const where = plainText(project ? project.name : shortProjectPath(cwd ?? ''));
  return `${what} — ${where}`;
}

/** "Last run: 2h ago · Next run: tomorrow 9:00 AM", the next one by the timing as the fields say it now. */
function runsText(existing: Schedule, values: FormValues, now: number): string {
  const next = nextRunLabel({ ...(timingOf(existing, values) ?? existing), lastRunAt: existing.lastRunAt }, now);
  return `Last run: ${lastRunLabel(existing, now)} · Next run: ${next}`;
}

/** What stands over the form: what the task is, when it ran and runs, and what holds it. */
function Head({ data, values, note }: Readonly<{ data: EditorData; values: FormValues; note: Templates['note'] }>): ReactNode {
  const { existing, conditionsOff } = data;
  const over = existing ? onceNote(existing) : null;
  return (
    <>
      <Message text={titleOf(data)} tone="accent" />
      {over ? <Message text={over} tone="info" /> : null}
      {existing ? <Message text={runsText(existing, values, Date.now())} /> : null}
      {conditionsOff && existing?.condition ? <Message text="Conditions are off in Settings › Features, so this task does not start." tone="warning" /> : null}
      {note ? <Message text={note} tone="info" /> : null}
    </>
  );
}

/** "Start from", for a new task that was not opened filled in, as for an agent or for the review of the harness. */
function useStartFrom(data: EditorData, draft: Draft, focused: boolean): Templates {
  const { link } = useShell();
  const { existing, project, cwd, conditionsOff } = data;
  const place = (track: string): Record<string, unknown> => (project ? { projectId: project.id, trackId: track || null } : { cwd });
  const offered = data.templates && !existing && !data.first['name'];
  return useTemplates({ focused, offered, draft, canSet: link.has('test-schedule-check') && !conditionsOff, conditionsOff, place });
}

function EditForm({ data, focused }: Readonly<{ data: EditorData; focused: boolean }>): ReactNode {
  const { link, navigation } = useShell();
  const { existing, conditionsOff } = data;
  const canTest = link.has('test-schedule-check');
  const draft = useDraft(existing, data.first);
  const { place, read } = useSession(data, draft);
  const saved = useUnsaved(draft.dirty ? 'the scheduled task you are writing' : null);
  const leave = (): void => {
    saved();
    navigation.close();
  };
  const check = useCheck(data, draft, place);
  const templates = useStartFrom(data, draft, focused);
  const save = useSave(data, draft, read.data, templates.checking);
  const actions = useActionPrompts(focused, data, draft);
  const remove = useDelete(focused, existing, leave);
  useKeys(focused, [...templates.keys, ...check.keys, ...actions, ...remove]);
  const session = sessionFields(read.data, existing?.sessionConfig ?? {}, draft.values);
  const clis = cliChoices(data, !!agentToSave(data, draft.values));
  const notes = permissionNotes(data, draft.values, read.data, canTest && !conditionsOff);
  const fields = draftFields(draft.values, { existing, canTest, conditionsOff, places: placeChoices(data), clis, agent: agentField(data, draft.values), session });
  const change = (values: FormValues, id: string): void => {
    draft.change(values, id);
    if (id === 'trackId') templates.again(String(values.trackId));
  };
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Head data={data} values={draft.values} note={templates.note} />
      {read.error ? <Message text={read.error} tone="warning" /> : null}
      <CliProblem runtime={place.cli ?? ''} />
      {notes.map((note) => (
        <Message key={note} text={note} tone="warning" />
      ))}
      {check.checked ? <Message text={plainText(check.checked)} tone="info" /> : null}
      <Form key={draft.version} fields={fields} focused={focused} onChange={change} onSubmit={(values) => void save(values, leave)} onCancel={() => navigation.close()} submitLabel={existing ? 'Save' : 'Create'} />
    </box>
  );
}

export function EditScheduleView({ target, focused }: ViewProps): ReactNode {
  // What the editor was opened for: another one reads and fills the form anew.
  const key = `${projectOf(target)}\n${JSON.stringify(target.focusOn ?? {})}`;
  const data = useLoaded(key, (link) => readEditor(link, target));
  return <State of={data}>{(editor) => <EditForm key={key} data={editor} focused={focused} />}</State>;
}

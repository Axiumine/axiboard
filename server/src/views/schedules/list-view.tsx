// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Scheduled tasks: the list, with what the desktop's menu does to one, and the calendar.
import { useEffect, type ReactNode } from 'react';
import type { Schedule } from '@axiboard/shared/remote/dto';
import type { KeyBinding, ViewProps } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { List, Message, State } from '../../ui/kit';
import { createKept } from '../files/kept';
import { Calendar } from './calendar';
import { chooseAction, doAction, pickPlace, readSchedules, scheduleItems, scheduleRow, type ScheduleAction, type ScheduleItem, type Schedules } from './schedules-data';

interface Actions {
  readonly edit: (schedule: Schedule) => void;
  readonly add: () => void;
  readonly apply: (action: ScheduleAction, schedule: Schedule) => void;
  readonly choose: (schedule: Schedule) => void;
}

function useActions(data: Schedules, projectId: string | undefined, reload: () => void): Actions {
  const { link, dialogs, navigation } = useShell();
  const editor = projectId ? 'schedules.edit-project' : 'schedules.edit';
  const edit = (schedule: Schedule): void => navigation.open(editor, { ...(projectId ? { projectId } : {}), focusOn: { id: schedule.id } });
  const apply = (action: ScheduleAction, schedule: Schedule): void => {
    if (action === 'edit') edit(schedule);
    else void doAction({ link, dialogs }, action, schedule).then((done) => done && reload());
  };
  const add = async (): Promise<void> => {
    const place = projectId ? { projectId } : await pickPlace(dialogs, data.projects);
    if (place) navigation.open(editor, place);
  };
  return {
    edit,
    apply,
    add: () => void add(),
    choose: (schedule) => void chooseAction(dialogs, schedule).then((action) => action && apply(action, schedule)),
  };
}

function itemKeys(schedule: Schedule | undefined, { apply }: Actions): KeyBinding[] {
  if (!schedule) return [];
  const keys: KeyBinding[] = [
    { key: 'r', label: 'run now', run: () => apply('run', schedule) },
    { key: 'e', label: 'edit', run: () => apply('edit', schedule) },
    { key: 'p', label: schedule.enabled ? 'turn off' : 'turn on', run: () => apply('pause', schedule) },
    { key: 'delete', label: 'delete', run: () => apply('delete', schedule) },
  ];
  if (schedule.skips) keys.push({ key: 's', label: 'skipped starts', run: () => apply('skips', schedule) });
  return keys;
}

const useKeptRow = createKept<string | null>();
const useKeptCalendar = createKept<boolean>();

function Tasks({ items, actions, focused }: Readonly<{ items: ScheduleItem[]; actions: Actions; focused: boolean }>): ReactNode {
  const [selected, keep] = useKeptRow('schedules', () => null);
  const setSelected = (row: string): void => keep(() => row);
  const current = items.find((item) => item.key === selected) ?? items[0];
  useKeys(focused, itemKeys(current && 'schedule' in current ? current.schedule : undefined, actions));
  return (
    <List items={items} keyOf={(item) => item.key} row={(item) => scheduleRow(item)} selected={selected} onSelect={(item) => setSelected(item.key)} onOpen={(item) => 'schedule' in item && actions.choose(item.schedule)} focused={focused} skips={(item) => !('schedule' in item)} empty="No scheduled tasks." filterable />
  );
}

function Body({ data, projectId, focused, reload }: Readonly<{ data: Schedules; projectId: string | undefined; focused: boolean; reload: () => void }>): ReactNode {
  const { link } = useShell();
  const [calendar, keep] = useKeptCalendar('calendar', () => false);
  const setCalendar = (next: (was: boolean) => boolean): void => keep(next);
  const actions = useActions(data, projectId, reload);
  const open = (id: string): void => {
    const schedule = data.schedules.find((one) => one.id === id);
    if (schedule) actions.edit(schedule);
  };
  const keys: KeyBinding[] = [
    { key: 'n', label: 'new', run: actions.add },
    { key: 'shift+r', run: reload },
  ];
  if (link.has('get-schedule-calendar')) keys.push({ key: 'c', label: calendar ? 'list' : 'calendar', run: () => setCalendar((was) => !was) });
  useKeys(focused, keys);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text="Scheduled tasks" tone="accent" />
      {calendar ? <Calendar projectId={projectId} focused={focused} open={open} /> : <Tasks items={scheduleItems(data, projectId)} actions={actions} focused={focused} />}
    </box>
  );
}

export function SchedulesView({ target, focused }: ViewProps): ReactNode {
  const { projectId } = target;
  const data = useLoaded(projectId ?? '', readSchedules, ['projects-changed']);
  const { reload } = data;
  // A task made or changed in the editor shows when the list has the keyboard again.
  useEffect(() => {
    if (focused) reload();
  }, [focused, reload]);
  return <State of={data}>{(schedules) => <Body data={schedules} projectId={projectId} focused={focused} reload={reload} />}</State>;
}

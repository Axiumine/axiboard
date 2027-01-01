// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The calendar of the scheduled tasks: a month, and the runs of the day chosen.
import { useState, type ReactNode } from 'react';
import type { ScheduleCalendarDay } from '@axiboard/shared/remote/dto';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { act, Message, State, useTheme } from '../../ui/kit';
import { chosenDay, dayNames, dayText, dayTitle, firstDayOf, monthTitle, moveDay, runText, skippedText, stepMonth, weeksOf, type Month } from './calendar-data';

const CELL = 8;

interface MonthProps {
  readonly days: ScheduleCalendarDay[];
  readonly chosen: ScheduleCalendarDay | undefined;
  readonly choose: (key: string) => void;
}

function Grid({ days, chosen, choose }: MonthProps): ReactNode {
  const theme = useTheme();
  const colorOf = (day: ScheduleCalendarDay): string => {
    if (day === chosen) return theme.selectedText;
    if (day.today) return theme.accent;
    return day.inMonth ? theme.text : theme.muted;
  };
  return (
    <box flexDirection="column" flexShrink={0}>
      <box flexDirection="row">
        {dayNames(days).map((name) => (
          <text key={name} width={CELL} fg={theme.muted}>
            {name}
          </text>
        ))}
      </box>
      {weeksOf(days).map((week) => (
        <box key={String(week[0]?.key)} flexDirection="row">
          {week.map((day) => (
            <text key={day.key} width={CELL} fg={colorOf(day)} bg={day === chosen ? theme.selected : 'transparent'} onMouseDown={() => choose(day.key)}>
              {dayText(day)}
            </text>
          ))}
        </box>
      ))}
    </box>
  );
}

function useCalendarKeys(focused: boolean, { days, chosen, choose }: MonthProps, open: (scheduleId: string) => void): void {
  const { dialogs } = useShell();
  const move = (by: number) => (): void => {
    const next = moveDay(days, chosen?.key ?? null, by);
    if (next) choose(next);
  };
  const openRun = async (): Promise<void> => {
    const runs = chosen?.runs ?? [];
    let id = runs[0]?.scheduleId;
    if (runs.length > 1) {
      const choice = await dialogs.pick({ title: 'Runs of the day', choices: runs.map((run) => ({ id: `${run.scheduleId}\n${run.at}`, title: runText(run) })) });
      id = choice?.split('\n')[0];
    }
    if (id) open(id);
  };
  useKeys(focused, [
    { key: 'left', label: 'day', run: move(-1) },
    { key: 'right', label: 'day', run: move(1) },
    { key: 'up', run: move(-7) },
    { key: 'down', run: move(7) },
    { key: 'return', label: 'open', run: () => void openRun() },
  ]);
}

function Days({ days, skipped, focused, open }: Readonly<{ days: ScheduleCalendarDay[]; skipped: number; focused: boolean; open: (scheduleId: string) => void }>): ReactNode {
  const [chosen, choose] = useState<string | null>(null);
  const day = chosenDay(days, chosen);
  const month = { days, chosen: day, choose };
  useCalendarKeys(focused, month, open);
  return (
    <box flexDirection="column">
      <Grid {...month} />
      <Message text={day ? dayTitle(day) : ' '} tone="accent" />
      {day?.runs.length ? day.runs.map((run) => <Message key={`${run.scheduleId}-${run.at}`} text={runText(run)} tone="info" />) : <Message text="Nothing planned" />}
      {skipped ? <Message text={skippedText(skipped)} /> : null}
    </box>
  );
}

const thisMonth = (): Month => ({ year: new Date().getFullYear(), month: new Date().getMonth() });

export function Calendar({ projectId, focused, open }: Readonly<{ projectId: string | undefined; focused: boolean; open: (scheduleId: string) => void }>): ReactNode {
  const [month, setMonth] = useState<Month>(thisMonth);
  // Back to today, also where a day of this month was picked: the days are drawn anew.
  const [back, setBack] = useState(0);
  const firstDay = firstDayOf(Intl.DateTimeFormat().resolvedOptions().locale);
  const calendar = useLoaded(`${projectId ?? ''}\n${month.year}-${month.month}`, (link) => act(link, 'get-schedule-calendar', { ...month, firstDay, ...(projectId ? { projectId } : {}) }));
  useKeys(focused, [
    { key: '[', label: 'month', run: () => setMonth(stepMonth(month, -1)) },
    { key: ']', label: 'month', run: () => setMonth(stepMonth(month, 1)) },
    {
      key: 't',
      label: 'today',
      run: () => {
        setMonth(thisMonth());
        setBack((was) => was + 1);
      },
    },
  ]);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={monthTitle(month)} tone="accent" />
      <State of={calendar}>{(data) => <Days key={back} days={data.days} skipped={data.skipped} focused={focused} open={open} />}</State>
    </box>
  );
}

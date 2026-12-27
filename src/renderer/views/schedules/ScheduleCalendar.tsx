// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The calendar of scheduled tasks: a month grid with what is planned on each day (calendar-model.ts), and under it the
// runs of the day that is chosen, each one opening its task. It gets the tasks that are on and what to do with the one
// chosen (the caller opens its dialog), so it needs nothing of the schedules' own module.
import { present } from '../../../common/present';
import { useMemo, useState } from 'react';
import type { ReactElement } from 'react';
import { mountIsland, unmountIsland } from '../../app/mount';
import { appendToPageBody } from '../../ui/overlay-target';
import { useGlobalEvent } from '../sidebar/owner-document';
import { buildMonth, firstWeekday, startOfDay } from './calendar-model';
import type { CalendarDay, CalendarRun, CalendarSchedule, Month } from './calendar-model';

export interface ScheduleCalendarOptions<T extends CalendarSchedule> {
  schedules: T[];
  /** Where the tasks are: a project or a folder. */
  title: string;
  /** How many tasks are not shown because they are off or paused. */
  skipped?: number;
  /** A task was chosen: the calendar has closed. */
  onOpen: (schedule: T) => void;
  /** The clock, for tests. */
  now?: () => number;
}

type CalendarProps<T extends CalendarSchedule> = Readonly<Required<Omit<ScheduleCalendarOptions<T>, 'now'>> & { now: () => number; onClose: () => void }>;

const time = (ms: number): string => new Date(ms).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const runTime = (run: CalendarRun): string => (run.allDay ? run.text : time(run.at));
const monthName = ({ year, month }: Month): string => new Date(year, month, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
const monthOf = (ms: number): Month => ({ year: new Date(ms).getFullYear(), month: new Date(ms).getMonth() });
const sameMonth = (a: Month, b: Month): boolean => a.year === b.year && a.month === b.month;
const VISIBLE = 3;

function Weekdays({ firstDay }: Readonly<{ firstDay: number }>): ReactElement {
  // 7 January 2024 was a Sunday.
  const names = Array.from({ length: 7 }, (_, i) => new Date(2024, 0, 7 + ((firstDay + i) % 7)).toLocaleDateString(undefined, { weekday: 'short' }));
  return (
    <div className="sc-weekdays">
      {names.map((name) => (
        <span key={name}>{name}</span>
      ))}
    </div>
  );
}

function Head({ shown, go, onToday }: Readonly<{ shown: Month; go: (step: number) => void; onToday: () => void }>): ReactElement {
  return (
    <div className="sc-head">
      <button type="button" className="sc-nav" id="sc-prev" aria-label="Previous month" onClick={() => go(-1)}>
        ‹
      </button>
      <strong className="sc-month" id="sc-month">
        {monthName(shown)}
      </strong>
      <button type="button" className="sc-nav" id="sc-next" aria-label="Next month" onClick={() => go(1)}>
        ›
      </button>
      <span className="ws-flex"></span>
      <button type="button" className="sc-today" id="sc-today" onClick={onToday}>
        Today
      </button>
    </div>
  );
}

function Grid({ days, chosen, choose }: Readonly<{ days: CalendarDay[]; chosen: number; choose: (start: number) => void }>): ReactElement {
  return (
    <div className="sc-grid" id="sc-grid">
      {days.map((day) => (
        <button key={day.key} type="button" data-day={day.key} onClick={() => choose(day.start)} className={`sc-day${day.inMonth ? '' : ' sc-day--outside'}${day.today ? ' sc-day--today' : ''}${day.start === chosen ? ' sc-day--chosen' : ''}`}>
          <span className="sc-num">{day.day}</span>
          {day.runs.slice(0, VISIBLE).map((run) => (
            <span key={`${run.scheduleId}-${run.at}`} className={`sc-chip sc-chip--${run.state}`}>
              {run.name}
            </span>
          ))}
          {day.runs.length > VISIBLE && <span className="sc-more">+{day.runs.length - VISIBLE} more</span>}
        </button>
      ))}
    </div>
  );
}

/** The runs of the chosen day, each opening its task. */
function DayPanel({ chosen, runs, open }: Readonly<{ chosen: number; runs: CalendarRun[]; open: (id: string) => void }>): ReactElement {
  return (
    <div className="sc-day-panel" id="sc-day-panel">
      <div className="sc-day-title">{new Date(chosen).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</div>
      {runs.length > 0 ? (
        runs.map((run) => (
          <button key={`${run.scheduleId}-${run.at}`} type="button" className={`sc-row sc-row--${run.state}`} onClick={() => open(run.scheduleId)}>
            <span className="sc-row-time">{runTime(run)}</span>
            <span className="sc-row-name">{run.name}</span>
            <span className="sc-row-state">{run.state}</span>
          </button>
        ))
      ) : (
        <div className="sc-empty">Nothing planned</div>
      )}
    </div>
  );
}

function SkippedNote({ skipped }: Readonly<{ skipped: number }>): ReactElement {
  return (
    <div className="sc-note" id="sc-note">
      {skipped === 1 ? '1 task is' : `${skipped} tasks are`} off or paused, and not shown.
    </div>
  );
}

function ScheduleCalendar<T extends CalendarSchedule>({ schedules, title, skipped, onOpen, now, onClose }: CalendarProps<T>): ReactElement {
  const [shown, setShown] = useState(() => monthOf(now()));
  const [chosen, setChosen] = useState(() => startOfDay(now()));
  const firstDay = useMemo(() => firstWeekday(), []);
  const days = useMemo(() => buildMonth(schedules, shown, firstDay, now()), [schedules, shown, firstDay, now]);

  useGlobalEvent('document', 'keydown', (event: Event) => {
    if ('key' in event && event.key === 'Escape') {
      event.stopPropagation();
      onClose();
    }
  });

  /** To a month: the day chosen is today when it is the month of today, else its first day. */
  const show = (next: Month): void => {
    const today = startOfDay(now());
    setShown(next);
    setChosen(sameMonth(next, monthOf(today)) ? today : new Date(next.year, next.month, 1).getTime());
  };
  const open = (id: string): void => {
    onClose();
    onOpen(
      present(
        schedules.find((schedule) => schedule.id === id),
        'schedule',
      ),
    );
  };

  return (
    <div className="new-session-overlay">
      <div className="new-session-dialog schedule-calendar" role="dialog" aria-modal="true" aria-label="Scheduled tasks calendar">
        <h3>Scheduled tasks — {title}</h3>
        <Head shown={shown} go={(step) => show(monthOf(new Date(shown.year, shown.month + step, 1).getTime()))} onToday={() => show(monthOf(now()))} />
        <Weekdays firstDay={firstDay} />
        <Grid days={days} chosen={chosen} choose={setChosen} />
        <DayPanel chosen={chosen} runs={days.flatMap((day) => (day.start === chosen ? day.runs : []))} open={open} />
        {skipped > 0 && <SkippedNote skipped={skipped} />}
        <div className="new-session-actions">
          <span className="ws-flex"></span>
          <button type="button" className="new-session-cancel-btn" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

/** Open the calendar in the page's body; it removes itself when it closes. */
export function showScheduleCalendar<T extends CalendarSchedule>({ schedules, title, skipped = 0, onOpen, now = Date.now }: ScheduleCalendarOptions<T>): void {
  const container = document.createElement('div');
  appendToPageBody(container);
  const onClose = (): void => {
    unmountIsland(container);
    container.remove();
  };
  mountIsland(container, <ScheduleCalendar schedules={schedules} title={title} skipped={skipped} onOpen={onOpen} now={now} onClose={onClose} />, { sync: true });
}

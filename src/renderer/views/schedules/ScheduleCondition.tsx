// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The "Run" part of the scheduled task dialog: every time, or only when something
// changed, what to wait for, and "Test check". With Conditions off in Settings ›
// Features it is not offered, and a task that has a condition says why it waits.
import { useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import type { Schedule, ScheduleCheckAnswer, ScheduleCondition } from '../../../common/ipc/p3-answers';
import { fieldsOf, messageOf } from '../../../common/unknown-values';
import { FIRST } from '../../../../shared/src/schedule-templates';

const SIGNALS = [
  { key: 'commits', label: 'New commits', help: 'On any branch, on this computer or on the remote' },
  { key: 'checks', label: 'Failed checks', help: 'On GitHub or GitLab' },
  { key: 'pulls', label: 'Updated pull or merge requests', help: 'On GitHub or GitLab' },
] as const;

export { FIRST };
const NOTHING_TICKED = 'Tick what to wait for, or choose Every time.';

const isEmpty = (condition: ScheduleCondition): boolean => !condition.commits && !condition.checks && !condition.pulls && !condition.command?.trim();

/** The switches of Settings › Features that the dialog follows: `off` (Conditions) is null and `templates` false until they are read. */
function useSwitches(): { off: boolean | null; templates: boolean } {
  const [switches, setSwitches] = useState<{ off: boolean | null; templates: boolean }>({ off: null, templates: false });
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    // Both on when the setting cannot be read, as main takes it.
    const read = (global: unknown): void => {
      const { scheduleConditions, scheduleTemplates } = fieldsOf(global);
      setSwitches({ off: scheduleConditions === false, templates: scheduleTemplates !== false });
    };
    Promise.resolve()
      .then(() => window.api.getSetting('global'))
      .then(read, () => {
        read(null);
      });
  }, []);
  return switches;
}

const said = (answer: ScheduleCheckAnswer): string => answer.error ?? (answer.lines ?? []).join('\n');

/** "Test check": what it said last, gone as soon as what it tested changes. */
function useTest() {
  const [state, setState] = useState<{ busy: boolean; text: string }>({ busy: false, text: '' });
  const asked = useRef(0);
  const forget = (): void => {
    asked.current++;
    setState({ busy: false, text: '' });
  };
  const run = async (spec: Record<string, unknown>): Promise<void> => {
    const mine = ++asked.current;
    setState({ busy: true, text: 'Checking…' });
    let text: string;
    try {
      text = said(await window.api.testScheduleCheck(spec));
    } catch (err) {
      text = messageOf(err);
    }
    if (mine === asked.current) setState({ busy: false, text });
  };
  return {
    ...state,
    forget,
    run,
    say: (text: string) => {
      asked.current++;
      setState({ busy: false, text });
    },
  };
}

/** What the dialog holds of the condition. */
export function useScheduleCondition(schedule: Schedule | null) {
  const { off, templates } = useSwitches();
  const test = useTest();
  const [changed, setChanged] = useState(!!schedule?.condition);
  const [condition, setCondition] = useState<ScheduleCondition>(schedule?.condition ?? FIRST);
  return {
    off,
    templates,
    changed,
    condition,
    test,
    has: !!schedule?.condition,
    forget: test.forget,
    choose(next: boolean): void {
      test.forget();
      setChanged(next);
    },
    set(patch: Partial<ScheduleCondition>): void {
      test.forget();
      setCondition((before) => ({ ...before, ...patch }));
    },
    /** Both at once, as a template fills them. */
    put(next: boolean, wanted: ScheduleCondition): void {
      test.forget();
      setChanged(next);
      setCondition(wanted);
    },
    /** What saving sends: nothing when it is not offered, else the condition, or null for every time. */
    forSave(every: string): { error: string; patch?: undefined } | { error?: undefined; patch: { condition?: ScheduleCondition | null } } {
      if (every === 'once' || off !== false) return { patch: {} };
      if (!changed) return { patch: { condition: null } };
      return isEmpty(condition) ? { error: NOTHING_TICKED } : { patch: { condition } };
    },
  };
}

export type Run = ReturnType<typeof useScheduleCondition>;

/** Whether what starts the task, and its session then reads, can be written by others: a pull request, or what a command prints. */
export function startsFromOthers(run: Run, every: string): boolean {
  const wanted = run.forSave(every).patch?.condition;
  return !!wanted && (wanted.pulls || !!wanted.command?.trim());
}

function Choice({ run, changed, label }: Readonly<{ run: Run; changed: boolean; label: string }>): ReactElement {
  const selected = run.changed === changed;
  return (
    <button
      type="button"
      className={`permission-option sd-preset${selected ? ' selected' : ''}`}
      aria-pressed={selected}
      onClick={() => {
        run.choose(changed);
      }}
    >
      <span className="perm-name">{label}</span>
    </button>
  );
}

/** The command of the condition, for what the boxes above do not cover. */
function Advanced({ run }: Readonly<{ run: Run }>): ReactElement {
  const [open] = useState(!!run.condition.command);
  return (
    <details className="sd-advanced" open={open}>
      <summary>Advanced</summary>
      <label className="sd-command">
        <span>Command</span>
        <input
          type="text"
          className="settings-input"
          id="sd-command"
          spellCheck={false}
          placeholder="e.g. curl -s https://example.com/version"
          value={run.condition.command ?? ''}
          onChange={(e) => {
            run.set({ command: e.target.value || null });
          }}
        />
      </label>
      <div className="settings-description">Starts the task when what this command prints changes. It runs on this computer, in the task&apos;s folder, without asking.</div>
    </details>
  );
}

/** What to wait for, and the button that says what a check would do now. */
function Signals({ run, place }: Readonly<Omit<FieldProps, 'every'>>): ReactElement {
  const check = (): void => {
    if (isEmpty(run.condition)) run.test.say(NOTHING_TICKED);
    else void run.test.run({ ...place(), condition: run.condition });
  };
  return (
    <>
      {SIGNALS.map((signal) => (
        <label key={signal.key} className="sd-signal">
          <input
            type="checkbox"
            id={`sd-on-${signal.key}`}
            checked={run.condition[signal.key]}
            onChange={(e) => {
              run.set({ [signal.key]: e.target.checked });
            }}
          />
          <span>
            {signal.label}
            <small>{signal.help}</small>
          </span>
        </label>
      ))}
      <Advanced run={run} />
      <div className="sd-test">
        <button type="button" className="new-session-cancel-btn" id="sd-test" disabled={run.test.busy} onClick={check}>
          Test check
        </button>
        <span className="sd-test-result" id="sd-test-result" role="status">
          {run.test.text}
        </span>
      </div>
    </>
  );
}

/** The note of a task whose condition is switched off, else nothing. */
function OffNote({ has }: Readonly<{ has: boolean }>): ReactElement | null {
  if (!has) return null;
  return (
    <div className="settings-field">
      <div className="settings-field-info">
        <div className="settings-description" id="sd-run-off">
          Conditions are off in Settings › Features, so this task does not start.
        </div>
      </div>
    </div>
  );
}

interface FieldProps {
  run: Run;
  every: string;
  /** Where the task of the dialog would run now, and which one it is. */
  place: () => Record<string, unknown>;
}

/** A task that starts once waits for its time alone. */
export function ScheduleConditionField({ run, every, place }: Readonly<FieldProps>): ReactElement | null {
  if (every === 'once' || run.off === null) return null;
  if (run.off) return <OffNote has={run.has} />;
  return (
    <div className="settings-field settings-field-wide" id="sd-run">
      <div className="settings-field-info">
        <span className="settings-label">Run</span>
        <div className="settings-description">{run.changed ? 'At each of those times it checks first, and starts only if one of these is new since its last run. Starts at most 8 times a day.' : 'Starts a session at each of those times.'}</div>
      </div>
      <div className="settings-field-control sd-run">
        <div className="sd-presets">
          <Choice run={run} changed={false} label="Every time" />
          <Choice run={run} changed label="Only when something changed" />
        </div>
        {run.changed && <Signals run={run} place={place} />}
      </div>
    </div>
  );
}

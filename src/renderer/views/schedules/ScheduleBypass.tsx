// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The user's yes to a task that starts by itself from what others can write, in a mode that asks nothing. Until it is
// given the main process does not start the task (src/main/app/schedule-wiring.ts). It is for what the task waits for
// now: another command, or pull requests in its place, needs another.
import { useState } from 'react';
import type { ReactElement } from 'react';
import type { ScheduleCondition } from '../../../common/ipc/p3-answers';
import { asksNothing, writtenByOthers } from '../../../../shared/src/schedule-bypass';
import { alertOnTarget } from '../../ui/overlay-target';
import { startPermissions, type StartAsked } from '../unattended/start-permissions';
import type { Schedule } from './schedules-model';

export function useBypassYes(schedule: Schedule | null) {
  /** What the yes is for, as writtenByOthers says it; null while there is none. */
  const [yesFor, setYesFor] = useState(schedule?.bypassAllowed ? writtenByOthers(schedule.condition) : null);
  return { yesFor, setYesFor, isTakenBack: !!schedule?.bypassAllowed && yesFor === null };
}

type BypassYes = ReturnType<typeof useBypassYes>;

const isSilent = (start: StartAsked): boolean => asksNothing(start.cli, startPermissions(start));

interface FieldProps {
  yes: BypassYes;
  condition: ScheduleCondition | null | undefined;
  start: StartAsked;
}

export function ScheduleBypassField({ yes, condition, start }: Readonly<FieldProps>): ReactElement | null {
  const needed = writtenByOthers(condition);
  if (needed === null || !isSilent(start)) return null;
  return (
    <div className="settings-notice sd-bypass">
      <div id="sd-bypass-why">This task runs everything without asking for permission (Bypass), and others can write what it starts from: a ticket, a pull request. It does not start by itself until you allow it here. Run now always works.</div>
      <label className="sd-signal">
        <input
          type="checkbox"
          id="sd-bypass"
          aria-describedby="sd-bypass-why"
          checked={yes.yesFor === needed}
          onChange={(e) => {
            yes.setYesFor(e.target.checked ? needed : null);
          }}
        />
        <span>Let it start by itself in Bypass</span>
      </label>
    </div>
  );
}

/** Tells the main process what the user chose, once the task is saved: where it was asked, and where a yes was taken back. */
export async function sendBypassYes({ yes, condition, start }: FieldProps, id: string | undefined): Promise<void> {
  const needed = writtenByOthers(condition);
  if (needed === null || id === undefined || !(yes.isTakenBack || isSilent(start))) return;
  const answer = await window.api.allowScheduleBypass(id, condition, yes.yesFor === needed);
  if (answer?.error) alertOnTarget(answer.error);
}

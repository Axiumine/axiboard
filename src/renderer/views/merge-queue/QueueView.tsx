// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The merge queue of a project that has it on: what it does now, what waits for the user, the commits being checked,
// those waiting and those that landed, and the program's own dashboard.
import { ProjectRoleSelect } from '../agent-profiles/ProjectRoleSelect';
import type { ReactElement, ReactNode } from 'react';
import type { MergeQueueAction, MergeQueueState, QueueItem, QueueItemState } from '../../../common/ipc/merge-queue-api';
import { confirmOnTarget } from '../../ui/overlay-target';
import type { PProject } from '../projects/types';
import { useTabState } from '../factory/tab-state';
import { useNow } from '../factory/use-now';
import { pathBasename } from '../worktrees/worktrees-list';
import { Dashboard } from './Dashboard';
import { FailureCard } from './FailureCard';
import { QueueRows } from './QueueRows';
import { useQueueRequest } from './use-merge-queue';
import { WITHDRAW_QUESTION, approvalText, checkText, headline, isUnreadable, landingText, mainFolderText, pendingOf, waitText } from '../../../../shared/src/merge-queue-text';

const TURN_OFF = 'Turn off the merge queue of this project?';
const TAKEN_BACK = 'Its hooks and its .mq.toml are taken back, and sessions push again as before.';
const AUTO_FIXER = 'Start a fixer by itself when nobody deals with a rejected commit (one at a time, two at most for a commit)';

interface ViewProps {
  project: PProject;
  state: MergeQueueState;
  onChanged: () => void;
}

interface Acting {
  busy: boolean;
  act: (action: MergeQueueAction) => void;
}

const inState = (items: readonly QueueItem[], wanted: QueueItemState): QueueItem[] => items.filter((item) => item.state === wanted);

/** What turning it off means here: another project may keep the queue on, and commits may still wait. */
function turnOffQuestion({ sharedWith, items }: MergeQueueState): string {
  if (sharedWith.length) {
    return `${TURN_OFF} The queue stays on for ${sharedWith.join(', ')}, which has the same repository: its hooks and its .mq.toml stay, and direct pushes stay stopped.`;
  }
  const waiting = pendingOf(items).length;
  if (!waiting) return `${TURN_OFF} ${TAKEN_BACK}`;
  const lost = waiting === 1 ? '1 commit is waiting: it will not land. It stays in its worktree.' : `${waiting} commits are waiting: they will not land. They stay in their worktrees.`;
  return `${TURN_OFF} ${lost} ${TAKEN_BACK}`;
}

/** The push to approve, with the commits the yes is for. */
function Approval({ state, busy, act }: Readonly<{ state: MergeQueueState } & Acting>): ReactElement {
  const pending = pendingOf(state.items);
  return (
    <div>
      <p className="fx-note">{approvalText(pending)}</p>
      <button type="button" id="mq-approve" className="fx-btn fx-btn-primary" disabled={busy} onClick={() => act({ op: 'approve', entryIds: pending.map((item) => item.id) })}>
        Approve and land on {state.target}
      </button>
    </div>
  );
}

function Section({ title, children }: Readonly<{ title: string; children: ReactNode }>): ReactElement {
  return (
    <section aria-label={title}>
      <h4 className="fx-title">{title}</h4>
      {children}
    </section>
  );
}

/** The push to approve, why the queue does not move, and a main folder that is behind. */
function Notes({ state, busy, act }: Readonly<{ state: MergeQueueState } & Acting>): ReactElement {
  return (
    <>
      {state.drain === 'awaiting-approval' ? <Approval state={state} busy={busy} act={act} /> : null}
      {state.problem ? (
        <div className="fx-note fx-error" role="alert">
          {state.problem}
        </div>
      ) : null}
      {state.drain === 'stopped' ? (
        <div>
          <button type="button" id="mq-try-again" className="fx-btn" disabled={busy} onClick={() => act({ op: 'resume' })}>
            Try again
          </button>
        </div>
      ) : null}
      {state.mainFolder ? (
        <div className="fx-note" role="note">
          {mainFolderText(state.mainFolder)}
        </div>
      ) : null}
    </>
  );
}

function Warnings({ projectId }: Readonly<{ projectId: string }>): ReactElement | null {
  const [warnings, setWarnings] = useTabState<readonly string[] | null>(projectId, 'mq-warnings', null);
  if (!warnings?.length) return null;
  return (
    <div className="fx-note" role="note">
      {warnings.map((warning) => (
        <div key={warning}>{warning}</div>
      ))}
      <button type="button" className="fx-link-btn" onClick={() => setWarnings(null)}>
        Dismiss
      </button>
    </div>
  );
}

function Entries({ project, state, busy, act }: Readonly<{ project: PProject; state: MergeQueueState } & Acting>): ReactElement {
  const { items, check } = state;
  const rejected = items.flatMap((item) => (item.state === 'rejected' && item.failure ? [{ ...item, failure: item.failure }] : []));
  const verifying = inState(items, 'verifying');
  const queued = inState(items, 'queued');
  const landed = inState(items, 'landed').reverse();
  const waits = (item: QueueItem): string | null => waitText(item, items);
  const withdraw = (entryId: string): void => {
    if (confirmOnTarget(WITHDRAW_QUESTION)) act({ op: 'cancel', entryId });
  };
  return (
    <>
      {rejected.length ? (
        <Section title="Rejected">
          <ul className="mq-list">
            {rejected.map((item) => (
              <FailureCard key={item.id} item={item} project={project} projectId={project.id} folder={state.repository} busy={busy} act={(action) => (action.op === 'cancel' ? withdraw(action.entryId) : act(action))} />
            ))}
          </ul>
        </Section>
      ) : null}
      {check || verifying.length ? (
        <Section title="Being checked">
          {check
            ? checkText(check, items).map((line) => (
                <p key={line} className="fx-note">
                  {line}
                </p>
              ))
            : null}
          <QueueRows items={verifying} project={project} />
        </Section>
      ) : null}
      {queued.length ? (
        <Section title="Waiting">
          <QueueRows items={queued} project={project} note={waits} withdraw={withdraw} busy={busy} />
        </Section>
      ) : null}
      {landed.length ? (
        <Section title="Landed recently">
          <QueueRows items={landed} project={project} />
        </Section>
      ) : null}
    </>
  );
}

interface ToolbarProps extends Acting {
  state: MergeQueueState;
  dashboard: boolean;
  onDashboard: (shown: boolean) => void;
  onTurnOff: () => void;
}

/** The queue's name and its buttons: pause or resume, the program's own dashboard, turning it off. */
function QueueToolbar({ state, busy, act, dashboard, onDashboard, onTurnOff }: Readonly<ToolbarProps>): ReactElement {
  return (
    <div className="fx-toolbar">
      <h3 className="fx-title">Merge queue of {pathBasename(state.repository ?? '')}</h3>
      <div className="fx-run-buttons">
        {isUnreadable(state) ? null : (
          <button type="button" id="mq-pause" className="fx-btn" disabled={busy} onClick={() => act({ op: state.paused ? 'resume' : 'pause' })}>
            {state.paused ? 'Resume' : 'Pause'}
          </button>
        )}
        {state.ownEngine ? null : (
          <button type="button" id="mq-live" className="fx-btn" aria-pressed={dashboard} onClick={() => onDashboard(!dashboard)}>
            Live dashboard
          </button>
        )}
        <button type="button" id="mq-turn-off" className="fx-btn fx-btn-danger" disabled={busy} onClick={onTurnOff}>
          Turn off
        </button>
      </div>
    </div>
  );
}

export function QueueView({ project, state, onChanged }: Readonly<ViewProps>): ReactElement {
  const [dashboard, setDashboard] = useTabState(project.id, 'mq-dashboard', false);
  const { error, busy, run } = useQueueRequest(project.id);
  // "3m ago" moves on while nothing else changes.
  useNow(30_000);
  const take = (request: () => Promise<object>): void => {
    void run(request).then(() => onChanged());
  };
  const act = (action: MergeQueueAction): void => take(() => window.api.mergeQueueAction(project.id, action));
  const turnOff = (): void => {
    if (confirmOnTarget(turnOffQuestion(state))) take(() => window.api.deactivateMergeQueue(project.id));
  };
  const landing = landingText(state);
  return (
    <div className="fx-main">
      <QueueToolbar state={state} busy={busy} act={act} dashboard={dashboard} onDashboard={setDashboard} onTurnOff={turnOff} />
      <p className="fx-note" role="status">
        {headline(state)}
      </p>
      {landing === null ? null : <p className="fx-note">{landing}</p>}
      <label className="fx-check-field">
        <input type="checkbox" id="mq-auto-fixer" checked={state.autoFixer} disabled={busy} onChange={(event) => act({ op: 'auto-fixer', on: event.target.checked })} />
        {AUTO_FIXER}
      </label>
      <ProjectRoleSelect projectId={project.id} role="fixer" label="Fixer › Agent" none="A plain session" />
      {error ? (
        <div className="fx-error" role="alert">
          {error}
        </div>
      ) : null}
      <Warnings projectId={project.id} />
      <Notes state={state} busy={busy} act={act} />
      {dashboard && !state.ownEngine ? <Dashboard projectId={project.id} onClose={() => setDashboard(false)} /> : null}
      <Entries project={project} state={state} busy={busy} act={act} />
    </div>
  );
}

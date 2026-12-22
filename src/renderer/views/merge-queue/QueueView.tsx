// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The merge queue of a project that has it on: what it does now, what waits for the user, the commits being checked,
// those waiting and those that landed, and the program's own dashboard.
import type { ReactElement, ReactNode } from 'react';
import type { MergeQueueAction, MergeQueueState, QueueItem, QueueItemState } from '../../../common/ipc/merge-queue-api';
import { confirmOnTarget } from '../../ui/overlay-target';
import type { PProject } from '../projects/types';
import { useTabState } from '../factory/tab-state';
import { useFactoryRequest } from '../factory/use-request';
import { useNow } from '../factory/use-now';
import { pathBasename } from '../worktrees/worktrees-list';
import { Dashboard } from './Dashboard';
import { FailureCard } from './FailureCard';
import { QueueRows } from './QueueRows';
import { checkText, headline } from './queue-text';

const TURN_OFF = 'Turn off the merge queue of this project? Its hooks and its .mq.toml are taken back, and sessions push again as before.';
const WITHDRAW = 'Take this commit out of the queue? It stays in the worktree of its session.';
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

const inState = (items: readonly QueueItem[], wanted: QueueItemState): QueueItem[] => items.filter(item => item.state === wanted);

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
      {state.drain === 'awaiting-approval'
        ? <div><button type="button" className="fx-btn fx-btn-primary" disabled={busy} onClick={() => act({ op: 'approve' })}>Approve and land on {state.target}</button></div>
        : null}
      {state.problem ? <div className="fx-note fx-error" role="alert">{state.problem}</div> : null}
      {state.drain === 'stopped' ? <div><button type="button" className="fx-btn" disabled={busy} onClick={() => act({ op: 'resume' })}>Try again</button></div> : null}
      {state.mainFolder ? <div className="fx-note" role="note">{state.mainFolder} It is brought up by itself once that is solved.</div> : null}
    </>
  );
}

function Warnings({ projectId }: Readonly<{ projectId: string }>): ReactElement | null {
  const [warnings, setWarnings] = useTabState<readonly string[] | null>(projectId, 'mq-warnings', null);
  if (!warnings?.length) return null;
  return (
    <div className="fx-note" role="note">
      {warnings.map(warning => <div key={warning}>{warning}</div>)}
      <button type="button" className="fx-link-btn" onClick={() => setWarnings(null)}>Dismiss</button>
    </div>
  );
}

function Entries({ project, state, busy, act }: Readonly<{ project: PProject; state: MergeQueueState } & Acting>): ReactElement {
  const { items, check } = state;
  const rejected = items.flatMap(item => (item.state === 'rejected' && item.failure ? [{ ...item, failure: item.failure }] : []));
  const verifying = inState(items, 'verifying');
  const queued = inState(items, 'queued');
  const landed = inState(items, 'landed').reverse();
  const titleOf = (id: string): string => items.find(item => item.id === id)?.title ?? id;
  const waits = ({ blockedBy }: QueueItem): string | null => (blockedBy ? `Waits behind a rejected commit: ${titleOf(blockedBy)}.` : null);
  const withdraw = (entryId: string): void => { if (confirmOnTarget(WITHDRAW)) act({ op: 'cancel', entryId }); };
  return (
    <>
      {rejected.length ? (
        <Section title="Rejected">
          <ul className="mq-list">
            {rejected.map(item => <FailureCard key={item.id} item={item} project={project} projectId={project.id} busy={busy} act={action => (action.op === 'cancel' ? withdraw(action.entryId) : act(action))} />)}
          </ul>
        </Section>
      ) : null}
      {check || verifying.length ? (
        <Section title="Being checked">
          {check ? checkText(check, items).map(line => <p key={line} className="fx-note">{line}</p>) : null}
          <QueueRows items={verifying} project={project} />
        </Section>
      ) : null}
      {queued.length ? <Section title="Waiting"><QueueRows items={queued} project={project} note={waits} withdraw={withdraw} busy={busy} /></Section> : null}
      {landed.length ? <Section title="Landed recently"><QueueRows items={landed} project={project} /></Section> : null}
    </>
  );
}

export function QueueView({ project, state, onChanged }: Readonly<ViewProps>): ReactElement {
  const [dashboard, setDashboard] = useTabState(project.id, 'mq-dashboard', false);
  const { error, busy, run } = useFactoryRequest();
  // "3m ago" moves on while nothing else changes.
  useNow(30_000);
  const take = (request: () => Promise<object>): void => { void run(request).then(() => onChanged()); };
  const act = (action: MergeQueueAction): void => take(() => window.api.mergeQueueAction(project.id, action));
  const turnOff = (): void => { if (confirmOnTarget(TURN_OFF)) take(() => window.api.deactivateMergeQueue(project.id)); };
  return (
    <div className="fx-main">
      <div className="fx-toolbar">
        <h3 className="fx-title">Merge queue of {pathBasename(state.repository ?? '')}</h3>
        <div className="fx-run-buttons">
          <button type="button" className="fx-btn" disabled={busy} onClick={() => act({ op: state.paused ? 'resume' : 'pause' })}>{state.paused ? 'Resume' : 'Pause'}</button>
          {state.ownEngine ? null : <button type="button" className="fx-btn" aria-pressed={dashboard} onClick={() => setDashboard(!dashboard)}>Live dashboard</button>}
          <button type="button" className="fx-btn fx-btn-danger" disabled={busy} onClick={turnOff}>Turn off</button>
        </div>
      </div>
      <p className="fx-note" role="status">{headline(state)}</p>
      <label className="fx-check-field">
        <input type="checkbox" checked={state.autoFixer} disabled={busy} onChange={event => act({ op: 'auto-fixer', on: event.target.checked })} />
        {AUTO_FIXER}
      </label>
      {error ? <div className="fx-error" role="alert">{error}</div> : null}
      <Warnings projectId={project.id} />
      <Notes state={state} busy={busy} act={act} />
      {dashboard && !state.ownEngine ? <Dashboard projectId={project.id} onClose={() => setDashboard(false)} /> : null}
      <Entries project={project} state={state} busy={busy} act={act} />
    </div>
  );
}

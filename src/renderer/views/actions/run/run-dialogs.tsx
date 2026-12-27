// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The questions the run page asks before it changes something on GitHub, and
// what a yes does.
import * as React from 'react';
import { ConfirmDialog } from './ConfirmDialog';
import type { DialogHandle } from './ConfirmDialog';
import { actApi } from './act-api';
import type { CallOptions } from './run-reading';
import type { ConfirmRequest, PendingDeployment, RunInfo, RunViewProps } from './types';
import { present } from '../../../../common/present';

type DialogRequest = ConfirmRequest & { focusSelector?: string };
interface OpenDialog {
  key: number;
  request: DialogRequest;
}

export function cancelRequest(r: RunInfo): ConfirmRequest {
  return {
    title: `Cancel workflow run #${r.number}?`,
    body: (
      <>
        <p>{r.title}</p>
        <p className="act-subtle">
          Steps that run <code>always()</code> still run. If the run does not stop, Force cancel is in the "…" menu.
        </p>
      </>
    ),
    primaryLabel: 'Cancel workflow',
    cancelLabel: 'Keep running',
    danger: true,
    params: { kind: 'cancel', runId: r.id },
  };
}

export function forceCancelRequest(run: RunInfo): ConfirmRequest {
  return {
    title: 'Force cancel?',
    body: (
      <p>
        Force cancel stops the run even past steps that run <code>always()</code>. Use it when Cancel does not stop it.
      </p>
    ),
    primaryLabel: 'Force cancel',
    danger: true,
    params: { kind: 'force-cancel', runId: run.id },
  };
}

export function deleteLogsRequest(run: RunInfo): ConfirmRequest {
  return { title: 'Delete all logs?', body: <p>Every log of this run is deleted on GitHub. This cannot be undone.</p>, primaryLabel: 'Delete all logs', danger: true, params: { kind: 'delete-logs', runId: run.id } };
}

export function deleteRunRequest(run: RunInfo, after: () => void): ConfirmRequest {
  return { title: 'Delete workflow run?', body: <p>Are you sure you want to permanently delete this workflow run? This cannot be undone.</p>, primaryLabel: 'Yes, permanently delete this workflow run', danger: true, params: { kind: 'delete-run', runId: run.id }, after };
}

export function approveForkRequest(run: RunInfo): ConfirmRequest {
  return { title: 'Approve and run', body: <p>This pull request comes from a fork. Approving runs its workflows with this repository's settings: read its changes first.</p>, primaryLabel: 'Approve and run', params: { kind: 'approve-fork', runId: run.id } };
}

export function deleteArtifactRequest(name: string | undefined, id: number): ConfirmRequest {
  return { title: `Delete ${name}?`, body: <p>The artifact is deleted on GitHub. This cannot be undone.</p>, primaryLabel: 'Delete artifact', danger: true, params: { kind: 'delete-artifact', artifactId: id } };
}

/** What the dialog of the pending deployments sends: the environments ticked, the comment, and whether Reject was used. */
function reviewParams(el: HTMLElement, runId: number, rejected: boolean): Record<string, unknown> {
  const ids = [...el.querySelectorAll<HTMLInputElement>('[data-env]')].filter((x) => x.checked).map((x) => Number(x.dataset.env));
  if (!ids.length) throw new Error('Choose at least one environment.');
  const comment = present(el.querySelector<HTMLTextAreaElement>('#act-review-comment'), 'comment field').value;
  return { kind: 'review-deployments', runId, environmentIds: ids, state: rejected ? 'rejected' : 'approved', comment };
}

/** The review of the deployments that wait for this user; `submit` is the dialog's own, for its Reject button. */
function reviewRequest(r: RunInfo, mine: PendingDeployment[], submit: () => void): DialogRequest {
  let reject = false;
  return {
    title: 'Review pending deployments',
    body: (
      <div className="act-form">
        {mine.map((p) => (
          <label key={p.environment.id} className="act-check">
            <input type="checkbox" data-env={p.environment.id} defaultChecked /> <span>{p.environment.name}</span>
          </label>
        ))}
        <label className="act-field">
          <span>Leave a comment</span>
          <textarea id="act-review-comment" rows={3} maxLength={65536} />
        </label>
        <button
          type="button"
          className="ws-btn ws-btn--sm ws-btn--danger act-review-reject"
          data-reject="1"
          onClick={() => {
            reject = true;
            submit();
            setTimeout(() => {
              reject = false;
            }, 0);
          }}
        >
          Reject
        </button>
      </div>
    ),
    primaryLabel: 'Approve and deploy',
    focusSelector: '#act-review-comment',
    params: (el: HTMLElement) => reviewParams(el, r.id, reject),
  };
}

interface RunDialog {
  readonly dialog: OpenDialog | null;
  readonly handle: React.RefObject<DialogHandle | null>;
  readonly close: () => void;
  readonly ask: (request: DialogRequest) => void;
  readonly review: (run: RunInfo, pending: PendingDeployment[]) => void;
}

export function useRunDialog(latest: React.RefObject<{ props: RunViewProps }>): RunDialog {
  const [dialog, setDialog] = React.useState<OpenDialog | null>(null);
  const handle = React.useRef<DialogHandle>(null);

  // The tab holds back its polling while a dialog is open (actConfirm's state.dialogOpen).
  const dialogShown = !!dialog;
  const dialogWas = React.useRef(dialogShown);
  React.useEffect(() => {
    if (dialogWas.current === dialogShown) return;
    dialogWas.current = dialogShown;
    latest.current.props.host.dialog?.(dialogShown);
  }, [dialogShown, latest]);

  const close = React.useCallback(() => {
    setDialog(null);
  }, []);
  const ask = React.useCallback((request: DialogRequest) => {
    setDialog({ key: Date.now(), request });
  }, []);
  const review = (run: RunInfo, pending: PendingDeployment[]): void => {
    const mine = pending.filter((p) => p.canApprove);
    if (mine.length)
      ask(
        reviewRequest(run, mine, () => {
          handle.current?.submit();
        }),
      );
  };
  return { dialog, handle, close, ask, review };
}

/** Where a yes goes. */
interface Sending {
  readonly projectId: string;
  readonly repoPath: string;
  readonly opts: CallOptions;
  readonly host: RunViewProps['host'];
  readonly close: () => void;
}

async function submitDialog(d: DialogRequest, el: HTMLElement, { projectId, repoPath, opts, host, close }: Sending): Promise<void> {
  const values = typeof d.params === 'function' ? d.params(el) : d.params;
  const result = await actApi<{ message?: string }>('editActions', projectId, repoPath, opts(values));
  if (!result.ok) throw new Error(result.error || 'GitHub did not do it.');
  close();
  host.notice({ kind: 'ok', text: result.message || 'Done.' });
  d.after?.();
  host.refreshSoon?.();
}

export function ShownDialog({ dialog, handle, sending }: Readonly<{ dialog: OpenDialog; handle: RunDialog['handle']; sending: Sending }>): React.ReactElement {
  const { request } = dialog;
  return (
    <ConfirmDialog {...request} ref={handle} onCancel={sending.close} onSubmit={(el) => submitDialog(request, el, sending)}>
      {request.body}
    </ConfirmDialog>
  );
}

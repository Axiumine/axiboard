// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Checks tab: the last commit's checks by workflow. A finished job of GitHub Actions has a log and can run again.
import { useState, type ReactNode } from 'react';
import type { RepoRef } from '@axiboard/shared/issues-model';
import { checkDuration, checkFinishedJob, checkGroups, checksSummaryText } from '@axiboard/shared/pulls-detail-model';
import type { ChecksAnswer, PullRequestCheck } from '@axiboard/shared/remote/dto-review';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { List, Message, plainText, State, type ListRow, type Tone } from '../../ui/kit';
import { menu } from '../forges/dialogs';
import { useEvery } from '../forges/hooks';
import { ActionsLog } from '../forges/log-view';
import { withRemote } from '../forges/repo';
import { answered, joined } from '../forges/text';
import { copyAddress, type PullContext } from './pull-actions';
import { editPull } from './pulls-data';
import { CUT } from './run-job-rows';

const CHECKS_POLL_MS = 15_000;

const LOOKS: Record<PullRequestCheck['bucket'], { mark: string; tone: Tone }> = { pass: { mark: '✓', tone: 'ok' }, fail: { mark: '✕', tone: 'danger' }, pending: { mark: '●', tone: 'warning' }, skipped: { mark: '⊘', tone: 'muted' }, cancelled: { mark: '⊘', tone: 'muted' } };

type Row = { readonly check: PullRequestCheck; readonly group: string; readonly at: number };

const rowOf = ({ check, group }: Row): ListRow => ({ ...LOOKS[check.bucket], title: plainText(check.name), detail: joined(group, check.bucket, checkDuration(check.startedAt, check.completedAt), check.required && 'required', check.title) });

export interface ChecksProps {
  readonly context: PullContext;
  readonly number: number;
  readonly focused: boolean;
  readonly onLog: (jobId: number, name: string) => void;
}

function rerun({ change, link, ref }: PullContext, params: { kind: 'rerun'; runId: number; failedOnly: boolean } | { kind: 'rerun-job'; jobId: number }): Promise<boolean> {
  return change.send(() => editPull(link, ref, params), 'Started again.', 'GitHub did not start it again.');
}

interface CheckMenu {
  readonly check: PullRequestCheck;
  readonly failedRuns: readonly number[];
  readonly onLog: ChecksProps['onLog'];
  /** Opens the check's run in the Actions view; none for a check of another app. */
  readonly inActions: (() => void) | null;
}

function checkMenu(context: PullContext, { check, failedRuns, onLog, inActions }: CheckMenu): Promise<void> {
  const { id, runId } = check;
  return menu(context.dialogs, check.name, [
    checkFinishedJob(check) && id !== null && { title: 'Show log', run: () => onLog(id, check.name) },
    checkFinishedJob(check) && id !== null && { title: 'Re-run this job', run: () => rerun(context, { kind: 'rerun-job', jobId: id }) },
    runId !== null && failedRuns.includes(runId) && { title: 'Re-run failed jobs', run: () => rerun(context, { kind: 'rerun', runId, failedOnly: true }) },
    !!inActions && { title: 'Open in Actions', run: inActions },
    !!check.url && { title: 'Details: copy the address', run: () => copyAddress(context, check) },
  ]);
}

/** Opens the run of a check of GitHub Actions in the Actions view. */
function useInActions({ link, ref }: PullContext): (check: PullRequestCheck) => (() => void) | null {
  const { navigation } = useShell();
  return ({ actions, runId }) => {
    if (!actions || runId === null || !link.has('get-actions-runs')) return null;
    return () => navigation.open('github.actions', { projectId: ref.projectId, folder: ref.folder, focusOn: { run: String(runId) } });
  };
}

function Listed({ answer, context, focused, onLog }: Readonly<ChecksProps & { answer: ChecksAnswer }>): ReactNode {
  const groups = checkGroups(answer.checks ?? []);
  const rows = groups.flatMap((group) => group.checks.map((check, at) => ({ check, group: group.name, at })));
  const failed = groups.flatMap((group) => group.failedRuns);
  const [selected, setSelected] = useState<string>();
  const current = rows.find((row) => `${row.group} ${row.at}` === selected) ?? rows[0];
  const job = current?.check;
  const id = job && checkFinishedJob(job) ? job.id : null;
  const inActions = useInActions(context);
  const actions = job ? inActions(job) : null;
  useKeys(focused, [...(job && id !== null ? [{ key: 'l', label: 'log', run: () => onLog(id, job.name) }] : []), ...(actions ? [{ key: 'a', label: 'open in Actions', run: actions }] : [])]);
  return (
    <>
      <Message text={checksSummaryText(answer.summary)} />
      <List
        items={rows}
        keyOf={(row) => `${row.group} ${row.at}`}
        row={rowOf}
        focused={focused}
        onSelect={(row) => setSelected(`${row.group} ${row.at}`)}
        onOpen={(row) => void checkMenu(context, { check: row.check, failedRuns: failed, onLog, inActions: inActions(row.check) })}
        filterable
        empty="No checks on the last commit."
      />
    </>
  );
}

export function PullChecks(props: ChecksProps): ReactNode {
  const { context, number } = props;
  const { ref } = context;
  const checks = useLoaded(`checks ${number}`, async (link) => answered(await link.request('get-pull-request-checks', ref.projectId, ref.folder, withRemote(ref, { number })), 'The checks could not be read.'));
  useEvery(props.focused && checks.data?.checks?.some((check) => check.bucket === 'pending') ? CHECKS_POLL_MS : false, checks.reload, checks.loading);
  useKeys(props.focused, [{ key: 'r', label: 'read again', run: checks.reload }]);
  return <State of={checks}>{(answer) => <Listed {...props} answer={answer} />}</State>;
}

export function CheckLog({ repo, jobId, focused }: Readonly<{ repo: RepoRef; jobId: number; focused: boolean }>): ReactNode {
  const { link } = useShell();
  const log = useLoaded(`check-log ${jobId}`, async () => answered(await link.request('get-pull-request-job-log', repo.projectId, repo.folder, withRemote(repo, { jobId })), 'The log could not be read.'));
  // A job that goes on has no log yet: it is asked again here.
  useKeys(focused, [{ key: 'r', label: 'read again', run: log.reload }]);
  return (
    <State of={log}>
      {(answer) => (
        <>
          {answer.truncated ? <Message text={CUT} tone="warning" /> : null}
          <ActionsLog text={answer.text ?? ''} focused={focused} />
        </>
      )}
    </State>
  );
}

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The small pieces the Merge Requests view draws everywhere: the state of a merge request, the chips of its list row
// (draft, pipeline, approvals, what blocks the merge) and the tools of its address.
import type { ReactElement } from 'react';
import { PICONS } from '../../../ui/icons';
import { Icon, Svg } from '../../issues/parts';
import { MR_FILE } from './model';
import type { Mergeability, MrRow, PipelineMark } from './model';
import { pageDeps } from '../page-deps';

export type StateTone = 'open' | 'merged' | 'closed' | 'draft';

/** The state a merge request shows: open, merged, closed; a draft is told apart in the words. */
export function stateMark(mr: Pick<MrRow, 'state' | 'draft'>): { tone: StateTone; words: string } {
  if (mr.state === 'merged') return { tone: 'merged', words: 'Merged' };
  if (mr.state === 'closed') return { tone: 'closed', words: 'Closed' };
  return mr.draft ? { tone: 'draft', words: 'Draft' } : { tone: 'open', words: 'Open' };
}

export const StateIcon = ({ tone }: Readonly<{ tone: StateTone }>): ReactElement => <Svg className={`pr-state pr-state--${tone}`} html={tone === 'closed' ? PICONS.x(14) : PICONS.merge(14)} />;

/** The badge of the page's header. A closed merge request has no colour of its own in the style: it takes the grey one. */
export function StateBadge({ mr }: Readonly<{ mr: Pick<MrRow, 'state' | 'draft'> }>): ReactElement {
  const mark = stateMark(mr);
  return <span className={`iss-state iss-state--${mark.tone === 'closed' ? 'draft' : mark.tone}`}>{mark.words}</span>;
}

export type Kind = 'ok' | 'fail' | 'wait' | 'none';

const PIPELINES = new Map<string, [kind: Kind, words: string]>([
  ['success', ['ok', 'passed']],
  ['failed', ['fail', 'failed']],
  ['running', ['wait', 'running']],
  ['pending', ['wait', 'pending']],
  ['created', ['wait', 'pending']],
  ['preparing', ['wait', 'pending']],
  ['waiting_for_resource', ['wait', 'pending']],
  ['scheduled', ['wait', 'scheduled']],
  ['canceled', ['none', 'canceled']],
  ['canceling', ['none', 'canceling']],
  ['skipped', ['none', 'skipped']],
  ['manual', ['wait', 'waiting for a manual job']],
]);

/** What a pipeline's status is: its kind (for the colour) and its words. */
export function pipelineWords(status: string): { kind: Kind; words: string } {
  const known = PIPELINES.get(status);
  return known ? { kind: known[0], words: known[1] } : { kind: 'none', words: status.replace(/_/g, ' ') };
}

const BADGE_OF: Record<Kind, string> = { ok: 'checks-ok', fail: 'checks-fail', wait: 'checks-wait', none: 'none' };
const MERGE_BADGE: Record<Mergeability['tone'], string> = { ok: 'checks-ok', wait: 'checks-wait', blocked: 'conflict', none: 'none' };

const badge = (kind: string, text: string, title?: string): ReactElement => (
  <span key={kind + text} className={kind === 'none' ? 'pr-badge' : `pr-badge pr-badge--${kind}`} title={title ?? text}>
    {text}
  </span>
);

export const PipelineChip = ({ pipeline }: Readonly<{ pipeline: PipelineMark }>): ReactElement => {
  const { kind, words } = pipelineWords(pipeline.status);
  return badge(BADGE_OF[kind], `Pipeline ${words}`);
};

function ApprovalChip({ approval }: Readonly<{ approval: NonNullable<MrRow['approval']> }>): ReactElement | null {
  if (approval.approved) return badge('approved', 'Approved');
  const noun = approval.left === 1 ? 'approval' : 'approvals';
  return approval.left > 0 ? badge('changes', `${approval.left} ${noun} left`) : null;
}

/** The chips of a row of the list: draft, pipeline, approvals, and what stops the merge of an open one. */
export function Chips({ mr }: Readonly<{ mr: MrRow }>): ReactElement {
  const open = mr.state === 'opened';
  const blocked = open && !mr.draft && mr.mergeability.tone !== 'none';
  return (
    <>
      {mr.draft && open ? badge('none', 'Draft') : null}
      {mr.pipeline ? <PipelineChip pipeline={mr.pipeline} /> : null}
      {mr.approval ? <ApprovalChip approval={mr.approval} /> : null}
      {blocked ? badge(MERGE_BADGE[mr.mergeability.tone], mr.mergeability.text) : null}
    </>
  );
}

/** The tools of a merge request's address, and Start: on a row and on its page. */
export function Tools({ project, itemText, prompt, mr }: Readonly<{ project: { id: string }; itemText: string; prompt: string; mr: Pick<MrRow, 'iid' | 'title' | 'url'> }>): ReactElement {
  const title = `!${mr.iid} ${mr.title}`;
  const tool = (act: string, label: string, icon: ReactElement, run: () => void): ReactElement => (
    <button
      key={act}
      type="button"
      className="ws-btn ws-btn--sm ws-btn--icon"
      data-act={act}
      title={label}
      aria-label={`${label} (!${mr.iid})`}
      onClick={(event) => {
        event.stopPropagation();
        run();
      }}
    >
      {icon}
    </button>
  );
  const start = (event: { stopPropagation(): void; currentTarget: Element }): void => {
    event.stopPropagation();
    pageDeps.startMenu(project, MR_FILE, { itemText, prompt }, event.currentTarget);
  };
  return (
    <>
      <span className="pr-link-tools" role="group" aria-label={`Merge request !${mr.iid} on GitLab`}>
        {tool('copy', 'Copy the address', <Icon name="link" size={13} />, () => {
          void window.api.writeClipboard(mr.url);
        })}
        {tool('view', 'Open here', <Icon name="panel" size={13} />, () => {
          pageDeps.openHere(mr.url, title);
        })}
        {tool('window', 'Open in a window of its own', <Icon name="popOut" size={13} />, () => {
          void window.api.openWebWindow(mr.url, title);
        })}
        {tool('browser', 'Open in the browser', <Icon name="globe" size={13} />, () => {
          void window.api.openExternal(mr.url);
        })}
      </span>
      <button type="button" className="ws-item-start" title="Start a session on this merge request" aria-label={`Start a session on merge request !${mr.iid}`} onClick={start}>
        <Svg className="iss-icon" html={PICONS.play(10)} />
      </button>
    </>
  );
}

// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The status bar (#status-bar) in React (R22a; the old app.js wrote its text
// and built its nodes by hand). status-bar.ts keeps the logic (what to show,
// when, the timers and the window.api calls) and puts its result in a store;
// the component draws it with the same ids, classes, attributes and text as
// index.html's markup and the old app.js's nodes. It is mounted into its
// container at boot (status-bar.ts startStatusBar), replacing the container's
// static children with the same ones.
import { Fragment } from 'react';
import type { KeyboardEvent } from 'react';
import { ObservableValue } from '../../state/observable';
import { useValue } from '../../state/useStore';
import { svgElements } from '../../ui/Icon';
import { ICONS } from '../../ui/icons';
import { LimitOffer } from './limit-offer';
import { useStatusTip } from './StatusTip';
import type { StatusTip } from './StatusTip';

/** One limit window of a CLI's usage (the fields the gauge reads). */
export interface QuotaRow {
  kind?: string;
  label?: string;
  percent: number;
  reset?: string | undefined;
  runtime?: string;
  short?: string;
  model?: string;
}

/** One CLI's bars. */
export interface QuotaGroupView {
  runtime: string;
  rows: QuotaRow[];
  /** When they were read, as the clock shows it; not every answer says. */
  readAt?: string | null;
  /** Why there are no bars. */
  note?: string | undefined;
  /** The Claude account they are of, with more than one, and its folder. */
  account?: { label: string; dir: string };
}

export interface StatusBarView {
  /** #status-bar-info: the counts. */
  info: string;
  /** What the counts' numbers are, over them. */
  infoTip?: string;
  /** #status-bar-resources: RAM and disk, each with its level; null until the first measurement (the markup's title, no text). */
  resources: { parts: { text: string; level: string }[]; title: string } | null;
  /** #status-bar-quota: the bars of each CLI; null until a gauge had bars (index.html's empty track stays until then). */
  quota: QuotaGroupView[] | null;
  /** Whether the gauge shows (index.html starts it hidden). */
  quotaShown: boolean;
  /** #status-bar-activity: what main says it does; className undefined until main first spoke (no class attribute). */
  activity: { text: string; className?: string };
  /** #status-bar-updater: the auto-update status. */
  updater: string;
}

export const statusBarView = new ObservableValue<StatusBarView>({
  info: '',
  resources: null,
  quota: null,
  quotaShown: false,
  activity: { text: '' },
  updater: '',
});

/** Change some parts of the status bar. */
export function updateStatusBar(patch: Partial<StatusBarView>): void {
  statusBarView.set({ ...statusBarView.get(), ...patch });
}

// Full labels ("Week (all models)") are too long for a status bar; the tooltip
// carries them in full.
export function shortQuotaLabel(row: QuotaRow): string {
  // codex names its own windows by length, since it reports a duration in
  // seconds rather than a named bucket like Claude does.
  if (row.short) return row.short;
  if (row.kind === 'session') return '5h';
  if (row.kind === 'weekly_all') return 'Week';
  return row.model || 'Week';
}

/** The colour class of a bar: amber from 60%, red from 80%. */
function fillLevel(pct: number): string {
  if (pct >= 80) return ' quota-high';
  return pct >= 60 ? ' quota-mid' : '';
}

function QuotaBar({ row, readAt }: Readonly<{ row: QuotaRow; readAt: string | null | undefined }>) {
  const pct = row.percent;
  const who = row.runtime === 'codex' ? 'Codex' : 'Claude';
  const title = `${who} — ${row.label}: ${pct}%` + (row.reset ? ` — resets ${row.reset}` : '') + (readAt ? ` — read at ${readAt}` : '');
  return (
    <span className={row.runtime ? `quota-item quota-item-${row.runtime}` : 'quota-item'} data-tip={title}>
      <span className="quota-label">{shortQuotaLabel(row)}</span>
      <span className="quota-track">
        <span className={'quota-fill' + fillLevel(pct)} style={{ width: `${Math.min(Math.max(pct, 1), 100)}%` }} />
      </span>
      <span className="quota-pct">{`${pct}%`}</span>
    </span>
  );
}

/**
 * One CLI's bars behind its logo.
 *
 * The logo goes on the group rather than each bar: with two CLIs on the bar a
 * label like "Week" is ambiguous, but repeating the mark per bar is noise.
 */
function QuotaGroup({ group }: Readonly<{ group: QuotaGroupView }>) {
  const codex = group.runtime === 'codex';
  return (
    <span className={'quota-group quota-group-' + group.runtime}>
      <span className="quota-runtime-icon" data-tip={codex ? 'Codex' : 'Claude'}>
        {svgElements(codex ? ICONS.codex(12) : ICONS.claude(12))}
      </span>
      {group.account ? (
        <span className="quota-account" data-tip={`Claude account: ${group.account.dir}`}>
          {group.account.label}
        </span>
      ) : null}
      {group.note ? (
        <span className="quota-note" data-tip={group.note}>
          n/a
        </span>
      ) : null}
      {group.rows.map((row, i) => (
        <QuotaBar key={i} row={row} readAt={group.readAt} />
      ))}
    </span>
  );
}

export interface StatusBarProps {
  /** The resources' click and Enter/Space (the main window only). */
  onOpenResources?: (() => void) | undefined;
  /** The gauge's click. */
  onOpenQuota: () => void;
}

/** RAM and disk; a click, Enter or Space opens the Task Manager. */
function Resources({ resources, onOpen, tip }: Readonly<{ resources: StatusBarView['resources']; onOpen: (() => void) | undefined; tip: StatusTip }>) {
  const open =
    onOpen &&
    (() => {
      tip.hide();
      onOpen();
    });
  const onKeyDown =
    open &&
    ((event: KeyboardEvent<HTMLSpanElement>) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      open();
    });
  return (
    <span id="status-bar-resources" role="button" tabIndex={0} data-tip={resources ? resources.title : 'Open the Task Manager'} data-window="task-manager" onClick={open} onKeyDown={onKeyDown} onMouseOver={tip.over} onMouseLeave={tip.leave}>
      {/* Each part in amber or red when it gets close to its limit. */}
      {resources?.parts.map((part, i) => (
        <Fragment key={i}>
          {i ? ' · ' : '\u00a0· '}
          <span className={`ax-res ax-res-${part.level}`}>{part.text}</span>
        </Fragment>
      ))}
    </span>
  );
}

/** The bars of each CLI; a click opens Stats. */
function Quota({ view, onOpen, tip }: Readonly<{ view: StatusBarView; onOpen: () => void; tip: StatusTip }>) {
  return (
    <span
      id="status-bar-quota"
      data-window="stats"
      style={view.quotaShown ? undefined : { display: 'none' }}
      onClick={() => {
        tip.hide();
        onOpen();
      }}
      onMouseOver={tip.over}
      onMouseLeave={tip.leave}
    >
      {view.quota ? (
        view.quota.map((group) => <QuotaGroup key={group.runtime} group={group} />)
      ) : (
        <>
          <span className="quota-track">
            <span className="quota-fill" />
          </span>
          <span className="quota-pct" />
        </>
      )}
    </span>
  );
}

export function StatusBar({ onOpenResources, onOpenQuota }: Readonly<StatusBarProps>) {
  const view = useValue(statusBarView);
  const tip = useStatusTip();
  return (
    <>
      <span id="status-bar-info" data-tip={view.infoTip} onMouseOver={tip.over} onMouseLeave={tip.leave}>
        {view.info}
      </span>
      <Resources resources={view.resources} onOpen={onOpenResources} tip={tip} />
      <Quota view={view} onOpen={onOpenQuota} tip={tip} />
      {/* Outside the gauge, whose click opens Stats. */}
      <LimitOffer />
      <span id="status-bar-activity" className={view.activity.className}>
        {view.activity.text}
      </span>
      <span id="status-bar-updater">{view.updater}</span>
      {tip.tip}
    </>
  );
}

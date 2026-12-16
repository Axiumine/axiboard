// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The status bar (#status-bar) and the update toast (#update-toast) in React
// (R22a; the old app.js wrote their text and built their nodes by hand). status-bar.ts
// keeps the logic (what to show, when, the timers and the window.api calls)
// and puts its result in two stores; these components draw them with the same
// ids, classes, attributes and text as index.html's markup and the old app.js's nodes.
// Each is mounted into its container at boot (status-bar.ts startStatusBar),
// replacing the container's static children with the same ones.
import { Fragment, useLayoutEffect } from 'react';
import type { KeyboardEvent } from 'react';
import { ObservableValue } from '../../state/observable';
import { useValue } from '../../state/useStore';
import { svgElements } from '../../ui/Icon';
import { ICONS } from '../../ui/icons';
import { REPOSITORY_URL } from '../../../common/repository';

/** One limit window of the usage API (the fields the gauge reads). */
export interface QuotaRow {
  kind?: string;
  label?: string;
  percent: number;
  reset?: string;
  runtime?: string;
  short?: string;
  model?: string;
}

/** One CLI's bars. */
export interface QuotaGroupView {
  runtime: string;
  rows: QuotaRow[];
  /** The Claude account they are of, with more than one: its folder, and why there are no bars. */
  account?: { label: string; dir: string; note?: string };
}

export interface StatusBarView {
  /** #status-bar-info: the counts. */
  info: string;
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
  info: '', resources: null, quota: null, quotaShown: false, activity: { text: '' }, updater: '',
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


function QuotaBar({ row }: { row: QuotaRow }) {
  const pct = row.percent;
  const who = row.runtime === 'codex' ? 'Codex' : 'Claude';
  const title = `${who} — ${row.label}: ${pct}%` + (row.reset ? ` — resets ${row.reset}` : '');
  return (
    <span className={row.runtime ? `quota-item quota-item-${row.runtime}` : 'quota-item'} title={title}>
      <span className="quota-label">{shortQuotaLabel(row)}</span>
      <span className="quota-track">
        <span
          className={'quota-fill' + (pct >= 80 ? ' quota-high' : pct >= 60 ? ' quota-mid' : '')}
          style={{ width: Math.min(Math.max(pct, 1), 100) + '%' }}
        />
      </span>
      <span className="quota-pct">{pct + '%'}</span>
    </span>
  );
}

/**
 * One CLI's bars behind its logo.
 *
 * The logo goes on the group rather than each bar: with two CLIs on the bar a
 * label like "Week" is ambiguous, but repeating the mark per bar is noise.
 */
function QuotaGroup({ group }: { group: QuotaGroupView }) {
  const codex = group.runtime === 'codex';
  return (
    <span className={'quota-group quota-group-' + group.runtime}>
      <span className="quota-runtime-icon" title={codex ? 'Codex' : 'Claude'}>
        {svgElements(codex ? ICONS.codex(12) : ICONS.claude(12))}
      </span>
      {group.account ? <span className="quota-account" title={`Claude account: ${group.account.dir}`}>{group.account.label}</span> : null}
      {group.account?.note ? <span className="quota-note" title={group.account.note}>n/a</span> : null}
      {group.rows.map((row, i) => <QuotaBar key={i} row={row} />)}
    </span>
  );
}

export interface StatusBarProps {
  /** The resources' click and Enter/Space (the main window only). */
  onOpenResources?: () => void;
  /** The gauge's click. */
  onOpenQuota: () => void;
}

export function StatusBar({ onOpenResources, onOpenQuota }: StatusBarProps) {
  const view = useValue(statusBarView);
  const onKeyDown = onOpenResources
    ? (event: KeyboardEvent<HTMLSpanElement>) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      onOpenResources();
    }
    : undefined;
  return (
    <>
      <span id="status-bar-info">{view.info}</span>
      <span
        id="status-bar-resources"
        role="button"
        tabIndex={0}
        title={view.resources ? view.resources.title : 'Open the Task Manager'}
        onClick={onOpenResources}
        onKeyDown={onKeyDown}
      >
        {/* Each part in amber or red when it gets close to its limit. */}
        {view.resources?.parts.map((part, i) => (
          <Fragment key={i}>
            {i ? ' · ' : ' · '}
            <span className={`ax-res ax-res-${part.level}`}>{part.text}</span>
          </Fragment>
        ))}
      </span>
      <span id="status-bar-quota" style={view.quotaShown ? undefined : { display: 'none' }} onClick={onOpenQuota}>
        {view.quota
          ? view.quota.map((group) => <QuotaGroup key={group.runtime} group={group} />)
          : (
            <>
              <span className="quota-track"><span className="quota-fill" /></span>
              <span className="quota-pct" />
            </>
          )}
      </span>
      <span id="status-bar-activity" className={view.activity.className}>{view.activity.text}</span>
      <span id="status-bar-updater">{view.updater}</span>
    </>
  );
}

/** The update toast: null until an update was downloaded (index.html's own text, buttons that do nothing). */
export interface UpdateToastView {
  version: string;
  releaseName?: string;
  shown: boolean;
}

export const updateToastView = new ObservableValue<UpdateToastView | null>(null);

export interface UpdateToastProps {
  /** #update-toast itself: its `hidden` class follows the view (the container is index.html's). */
  host: HTMLElement;
  onRestart: () => void;
  onDismiss: (version: string) => void;
}

export function UpdateToast({ host, onRestart, onDismiss }: UpdateToastProps) {
  const view = useValue(updateToastView);
  useLayoutEffect(() => {
    if (view) host.classList.toggle('hidden', !view.shown);
  }, [host, view]);
  if (!view) {
    return (
      <>
        <span id="update-toast-msg">Update ready — restart to apply</span>
        <button id="update-restart-btn">Restart</button>
        <button id="update-dismiss-btn">Later</button>
      </>
    );
  }
  const name = view.releaseName;
  const notice = name && name !== `v${view.version}` && name !== view.version
    ? <span className="update-summary">{name}</span>
    : null;
  return (
    <>
      <span id="update-toast-msg">
        New Version Ready<br /><span className="update-version">{`v${view.version}`}</span>{' ('}
        <a href={`${REPOSITORY_URL}/releases`} target="_blank" className="update-notes-link">release notes</a>
        {')'}{notice}
      </span>
      <button id="update-restart-btn" onClick={onRestart}>Restart</button>
      <button id="update-dismiss-btn" onClick={() => onDismiss(view.version)}>Later</button>
    </>
  );
}
